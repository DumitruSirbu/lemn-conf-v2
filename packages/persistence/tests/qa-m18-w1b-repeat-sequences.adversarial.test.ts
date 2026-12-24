import { NeonDbError } from "@neondatabase/serverless";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { parseOrganizationId } from "../src/organization-directory.js";
import { ScopedExecutor, ScopedExecutorError } from "../src/scoped-executor.js";
import type { ScopedDriver } from "../src/scoped-executor.js";
import type { RepeatPolicy } from "../src/repeat-policy.js";
import { recordedStatement } from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";

/**
 * M18 W1b, QA: the repeat policy over every sequence of failures up to the longest the executor would ride out (three
 * sends), against a one-line model of each policy. The sibling cases hold each failure alone; a write that must not land
 * twice is lost in the mix: a cold start, then an empty reply, then a refusal.
 */
const ORGANIZATION = parseOrganizationId(2);
const MOST_SENDS = 3;

const FAILURES = {
  coldStart: () =>
    new NeonDbError(
      '{"message":"endpoint is suspended","neon:retryable":true}',
    ),
  emptyReply: () => new SyntaxError("Unexpected end of JSON input"),
  refusal: () =>
    Object.assign(new NeonDbError("duplicate key"), { code: "23505" }),
} as const;
type FailureName = keyof typeof FAILURES;
const FAILURE_NAMES = Object.keys(FAILURES) as FailureName[];
const POLICIES: readonly RepeatPolicy[] = [
  "any-transient",
  "cold-start-only",
  "never",
];

function sequencesUpTo(length: number): FailureName[][] {
  if (length === 0) return [[]];
  return sequencesUpTo(length - 1).flatMap((shorter) => [
    shorter,
    ...FAILURE_NAMES.map((name) => [...shorter, name]),
  ]);
}

const ALL_SEQUENCES = [
  ...new Map(
    sequencesUpTo(MOST_SENDS).map((sequence) => [sequence.join(">"), sequence]),
  ).values(),
];

/** The sends a policy makes: it goes on after a failure only if the policy repeats that kind, up to three sends. */
function modelledSends(
  policy: RepeatPolicy,
  sequence: readonly FailureName[],
): number {
  const repeats = (name: FailureName): boolean =>
    policy === "any-transient"
      ? name !== "refusal"
      : policy === "cold-start-only"
        ? name === "coldStart"
        : false;
  let sends = 1;
  for (const name of sequence) {
    if (!repeats(name) || sends === MOST_SENDS) break;
    sends += 1;
  }
  return Math.min(sends, sequence.length + 1);
}

function driverFailing(failures: readonly Error[]) {
  let sent = 0;
  const driver: ScopedDriver<RecordedStatement> = {
    sql: recordedStatement,
    transaction(statements) {
      const failure = failures[sent];
      sent += 1;
      return failure === undefined
        ? Promise.resolve(statements.map(() => []))
        : Promise.reject(failure);
    },
  };
  return { driver, sends: () => sent };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the repeat policy over every sequence of failures", () => {
  it.each(POLICIES)(
    "sends as the %s model says for each of the sequences, and ends in the failure or the success the sequence gives",
    async (policy) => {
      for (const sequence of ALL_SEQUENCES) {
        const failures = sequence.map((name) => FAILURES[name]());
        const { driver, sends } = driverFailing(failures);

        const pending = new ScopedExecutor(ORGANIZATION, driver)
          .queryOne(() => recordedStatement`select 1`, { repeat: policy })
          .then(
            () => "answered",
            (error: unknown) => error,
          );
        await vi.advanceTimersByTimeAsync(10_000);
        const outcome = await pending;

        const label = `${policy} after ${sequence.join(">") || "no failure"}`;
        expect(sends(), label).toBe(modelledSends(policy, sequence));
        const endsInAnswer = modelledSends(policy, sequence) > sequence.length;
        if (endsInAnswer) {
          expect(outcome, label).toBe("answered");
        } else {
          expect(outcome, label).toBeInstanceOf(ScopedExecutorError);
        }
      }
    },
  );
});
