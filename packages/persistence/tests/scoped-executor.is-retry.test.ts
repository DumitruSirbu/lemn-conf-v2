import { NeonDbError } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";

import { parseOrganizationId } from "../src/organization-directory.js";
import type { RepeatPolicy } from "../src/repeat-policy.js";
import { ScopedExecutor } from "../src/scoped-executor.js";
import type { ScopedDriver } from "../src/scoped-executor.js";
import { recordedStatement } from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";

/**
 * R1 (M18 W4a plan, criterion A-1): a statement builder is told whether its build is a repeat of a send that failed, so
 * a refusal the first attempt made (a landed write read as a conflict) can be dropped on a repeat and never on a first
 * attempt (ADR 0145). Unit only: the driver is a stub that fails as the proxy does and sends nothing.
 */
const ORGANIZATION = parseOrganizationId(3);
const COLD_START = new NeonDbError(
  '{"message":"endpoint is suspended","neon:retryable":true}',
);
const EMPTY_REPLY = new SyntaxError("Unexpected end of JSON input");

/** A driver that fails once with `failure`, if given, and answers every later send. */
function driverFailingOnceWith(
  failure?: Error,
): ScopedDriver<RecordedStatement> {
  const failures = failure === undefined ? [] : [failure];
  return {
    sql: recordedStatement,
    transaction(statements) {
      const next = failures.shift();
      return next === undefined
        ? Promise.resolve(statements.map(() => []))
        : Promise.reject(next);
    },
  };
}

/** What each build of one `queryOne` saw as `scope.isRetry`, in order, and how the call ended. */
async function attemptsSeenAfter(
  failure: Error | undefined,
  repeat: RepeatPolicy,
): Promise<{ builds: boolean[]; hasRejected: boolean }> {
  const builds: boolean[] = [];
  const executor = new ScopedExecutor(
    ORGANIZATION,
    driverFailingOnceWith(failure),
  );

  const hasRejected = await executor
    .queryOne(
      (scope) => {
        builds.push(scope.isRetry);
        return scope.sql`select 1`;
      },
      { repeat },
    )
    .then(
      () => false,
      () => true,
    );

  return { builds, hasRejected };
}

describe("the scope a builder is handed, as to repeats (R1)", () => {
  it.each([
    ["an empty reply", EMPTY_REPLY],
    ["a cold start", COLD_START],
  ])(
    "says the first build is not a repeat and the build after %s is, under any-transient",
    async (_name, failure) => {
      const seen = await attemptsSeenAfter(failure, "any-transient");

      expect(seen).toEqual({ builds: [false, true], hasRejected: false });
    },
  );

  it("says the repeat after a cold start is one under cold-start-only", async () => {
    const seen = await attemptsSeenAfter(COLD_START, "cold-start-only");

    expect(seen).toEqual({ builds: [false, true], hasRejected: false });
  });

  it("builds once and says it is not a repeat under never, after the failure that any-transient repeats", async () => {
    const seen = await attemptsSeenAfter(EMPTY_REPLY, "never");

    expect(seen).toEqual({ builds: [false], hasRejected: true });
  });

  it.each(["any-transient", "cold-start-only", "never"] as const)(
    "says a build that needed no repeat is not one, under %s",
    async (repeat) => {
      const seen = await attemptsSeenAfter(undefined, repeat);

      expect(seen).toEqual({ builds: [false], hasRejected: false });
    },
  );
});
