// The driver is imported first, as in the author's file: the mock factory imports the model, which imports the driver,
// and a file whose first import reaches the driver another way waits on that loop for ever.
import { NeonDbError } from "@neondatabase/serverless";
import { fc } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NeonPlatformRateLimitStore } from "../src/neon-platform-rate-limit-store.js";
import { RateLimitStoreError } from "../src/rate-limit-store.js";
import type { RateLimitBucket } from "../src/rate-limit-store.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  failNextStatementWith,
  loseNextReplyWith,
  modelledCounters,
  resetModelledCounters,
} from "./support/modelled-platform-counters.js";
import { hourWindowContaining } from "./support/rate-limit-store-contract.js";

/**
 * Adversarial QA of M23 W3 S1, the repeat policy of ADR 0149 rule S2 and criterion 11. The author's tests hold one
 * lost reply each; this file sweeps what every attempt of a call may do, against an oracle written here from the
 * policy: a hit is repeated after the proxy's cold-start refusal and never after an empty reply or any other failure,
 * a prune or a read after either transient failure, at most three attempts in all. Whatever the sequence, the stored
 * count never falls below the count a caller was answered with, and never exceeds the statements sent.
 */
vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (
    await import("./support/modelled-platform-counters.js")
  ).withModelledPlatformCounters(await importOriginal<object>()),
);

const WINDOW = hourWindowContaining(Date.UTC(2004, 0, 1));
const KEY = "d".repeat(64);
const BUCKET: RateLimitBucket = { key: KEY, window: WINDOW };
const LONGER_THAN_EVERY_BACKOFF_MS = 5_000;
const ATTEMPTS_IN_THE_RETRY_BUDGET = 3;
const SEED = 20261223;

type Outcome =
  | "ok"
  | "cold-before"
  | "cold-after"
  | "empty-before"
  | "empty-after"
  | "fetch-after"
  | "plain-before"
  | "not-retryable-before"
  | "marker-on-a-plain-error-before";

const OUTCOMES: readonly Outcome[] = [
  "ok",
  "cold-before",
  "cold-after",
  "empty-before",
  "empty-after",
  "fetch-after",
  "plain-before",
  "not-retryable-before",
  "marker-on-a-plain-error-before",
];

const COLD_START_MESSAGE =
  'Server error (HTTP status 500): {"message":"Couldn\'t connect to compute node","neon:retryable":true}';

function errorOf(outcome: Outcome): unknown {
  switch (outcome) {
    case "cold-before":
    case "cold-after":
      return new NeonDbError(COLD_START_MESSAGE);
    case "empty-before":
    case "empty-after":
      return new SyntaxError("Unexpected end of JSON input");
    case "fetch-after":
      return new TypeError("fetch failed");
    case "plain-before":
      return Object.assign(new Error("permission denied"), { code: "42501" });
    case "not-retryable-before":
      return new NeonDbError(
        'Server error (HTTP status 500): {"message":"no","neon:retryable":false}',
      );
    case "marker-on-a-plain-error-before":
      return new Error(COLD_START_MESSAGE);
    case "ok":
      throw new Error("an attempt that succeeds has no error");
  }
}

/** Whether the statement ran before the caller heard of the failure. */
function hasLanded(outcome: Outcome): boolean {
  return outcome === "ok" || outcome.endsWith("-after");
}

type Policy = "cold-start-only" | "any-transient";

/** What the policy repeats: the cold start for a hit, the cold start and the empty reply for a delete or a read. */
function isRepeated(outcome: Outcome, policy: Policy): boolean {
  const isCold = outcome.startsWith("cold-");
  const isEmpty = outcome.startsWith("empty-");
  return policy === "cold-start-only" ? isCold : isCold || isEmpty;
}

function queueAttempts(outcomes: readonly Outcome[]): void {
  for (const outcome of outcomes) {
    if (outcome === "ok") return;
    const error = errorOf(outcome);
    if (hasLanded(outcome)) loseNextReplyWith(error);
    else failNextStatementWith(error);
  }
}

interface Simulated {
  readonly attempts: number;
  readonly landings: number;
  readonly isAnswered: boolean;
}

function simulate(outcomes: readonly Outcome[], policy: Policy): Simulated {
  let landings = 0;
  for (const [index, outcome] of outcomes.entries()) {
    const attempts = index + 1;
    if (hasLanded(outcome)) landings += 1;
    if (outcome === "ok") return { attempts, landings, isAnswered: true };
    const isLast = attempts === ATTEMPTS_IN_THE_RETRY_BUDGET;
    if (!isRepeated(outcome, policy) || isLast) {
      return { attempts, landings, isAnswered: false };
    }
  }
  throw new Error("a call has three attempts, and the third ends it");
}

async function settled<Result>(
  run: () => Promise<Result>,
): Promise<{ readonly value: Result } | { readonly error: unknown }> {
  const pending = run().then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  );
  await vi.advanceTimersByTimeAsync(LONGER_THAN_EVERY_BACKOFF_MS);
  return pending;
}

function newStore(): NeonPlatformRateLimitStore {
  return new NeonPlatformRateLimitStore(WELL_FORMED_UNREACHABLE_VALUE);
}

function storedHits(): number {
  return [...modelledCounters.rows.values()][0]?.hits ?? 0;
}

const outcomeArbitrary = fc.constantFrom(...OUTCOMES);
const callArbitrary = fc.array(outcomeArbitrary, {
  minLength: ATTEMPTS_IN_THE_RETRY_BUDGET,
  maxLength: ATTEMPTS_IN_THE_RETRY_BUDGET,
});

beforeEach(() => {
  resetModelledCounters();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("S1 a hit under every sequence of lost replies", () => {
  it("is never counted low and never more often than it was sent: answered <= stored <= attempts, three attempts at most", async () => {
    const seen = { answered: 0, refused: 0, countedTwice: 0, notRepeated: 0 };

    await fc.assert(
      fc.asyncProperty(
        fc.array(callArbitrary, { minLength: 1, maxLength: 5 }),
        async (calls) => {
          resetModelledCounters();
          const store = newStore();
          let answeredCalls = 0;
          let lastAnswer = 0;

          for (const outcomes of calls) {
            const expected = simulate(outcomes, "cold-start-only");
            const sentBefore = modelledCounters.calls.length;
            const storedBefore = storedHits();
            queueAttempts(outcomes);

            const result = await settled(() => store.recordHits([BUCKET]));
            modelledCounters.forcedReplies.length = 0;

            const attempts = modelledCounters.calls.length - sentBefore;
            expect(attempts).toBe(expected.attempts);
            expect(attempts).toBeLessThanOrEqual(ATTEMPTS_IN_THE_RETRY_BUDGET);
            expect(storedHits() - storedBefore).toBe(expected.landings);
            if ("value" in result) {
              answeredCalls += 1;
              expect(expected.isAnswered).toBe(true);
              expect(result.value).toEqual([storedHits()]);
              expect(result.value[0]).toBeGreaterThan(lastAnswer);
              lastAnswer = result.value[0] ?? 0;
              seen.answered += 1;
              if (expected.landings > 1) seen.countedTwice += 1;
            } else {
              expect(expected.isAnswered).toBe(false);
              expect(result.error).toBeInstanceOf(RateLimitStoreError);
              seen.refused += 1;
              if (attempts === 1 && hasLanded(outcomes[0] ?? "ok")) {
                seen.notRepeated += 1;
              }
            }
          }

          expect(storedHits()).toBeGreaterThanOrEqual(answeredCalls);
          expect(storedHits()).toBeGreaterThanOrEqual(lastAnswer);
          expect(storedHits()).toBeLessThanOrEqual(
            modelledCounters.calls.length,
          );
        },
      ),
      { seed: SEED, numRuns: 300 },
    );

    expect(seen.answered).toBeGreaterThan(100);
    expect(seen.refused).toBeGreaterThan(100);
    expect(seen.countedTwice).toBeGreaterThan(10);
    expect(seen.notRepeated).toBeGreaterThan(10);
  });

  it.each([
    ["an empty reply", "empty-after" as const],
    ["a fetch failure after the request left", "fetch-after" as const],
  ])(
    "sends %s of a landed hit once and counts it once, whatever else would have answered next",
    async (_label, outcome) => {
      queueAttempts([outcome]);

      const result = await settled(() => newStore().recordHits([BUCKET]));

      expect("error" in result).toBe(true);
      expect(modelledCounters.calls).toHaveLength(1);
      expect(storedHits()).toBe(1);
    },
  );

  it("waits 500 ms before the second attempt and 1500 ms more before the third, and refuses after the third", async () => {
    queueAttempts(["cold-before", "cold-before", "cold-before"]);

    const pending = newStore()
      .recordHits([BUCKET])
      .then(
        (value) => ({ value }),
        (error: unknown) => ({ error }),
      );
    await vi.advanceTimersByTimeAsync(499);
    expect(modelledCounters.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(modelledCounters.calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1_499);
    expect(modelledCounters.calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(modelledCounters.calls).toHaveLength(3);

    const result = await pending;
    expect("error" in result && result.error).toBeInstanceOf(
      RateLimitStoreError,
    );
    expect(storedHits()).toBe(0);
  });

  it("counts a hit twice when a cold start follows a landed hit, and says so as a high count: ADR 0149 rule S2, never low", async () => {
    queueAttempts(["cold-after", "ok"]);

    const result = await settled(() => newStore().recordHits([BUCKET]));

    expect(result).toEqual({ value: [2] });
    expect(storedHits()).toBe(2);
  });
});

describe("S1 a prune and a read under every sequence of transient failures", () => {
  const EXPIRED = [
    { key: "e".repeat(64), window: hourWindowContaining(Date.UTC(2004, 0, 2)) },
    { key: "f".repeat(64), window: hourWindowContaining(Date.UTC(2004, 0, 2)) },
  ];

  const LIVE: RateLimitBucket = {
    key: KEY,
    window: hourWindowContaining(Date.UTC(2004, 0, 3)),
  };

  async function plantRows(): Promise<void> {
    await newStore().recordHits([...EXPIRED, LIVE]);
    modelledCounters.calls.length = 0;
  }

  it("repeats a prune after a cold start or an empty reply, never after another failure, and ends with every expired row gone once any attempt landed", async () => {
    const seen = { repeated: 0, refused: 0 };

    await fc.assert(
      fc.asyncProperty(callArbitrary, async (outcomes) => {
        resetModelledCounters();
        await plantRows();
        const expected = simulate(outcomes, "any-transient");
        queueAttempts(outcomes);
        const pruneAt = EXPIRED[0]?.window.endsAt ?? new Date(0);

        const result = await settled(() => newStore().pruneExpired(pruneAt));
        modelledCounters.forcedReplies.length = 0;

        expect(modelledCounters.calls).toHaveLength(expected.attempts);
        const expiredRowsLeft = modelledCounters.rows.size - 1;
        expect(expiredRowsLeft).toBe(expected.landings > 0 ? 0 : 2);
        expect([...modelledCounters.rows.keys()]).toContainEqual(
          expect.stringContaining(KEY),
        );
        if ("value" in result) {
          expect(expected.isAnswered).toBe(true);
          const landedBeforeTheAnswer = expected.landings - 1;
          expect(result.value).toBe(landedBeforeTheAnswer > 0 ? 0 : 2);
          if (expected.attempts > 1) seen.repeated += 1;
        } else {
          expect(result.error).toBeInstanceOf(RateLimitStoreError);
          seen.refused += 1;
        }
      }),
      { seed: SEED, numRuns: 400 },
    );

    expect(seen.repeated).toBeGreaterThan(10);
    expect(seen.refused).toBeGreaterThan(10);
  });

  it("repeats a read after an empty reply and answers the same totals as a read that was not lost", async () => {
    await plantRows();
    const window = EXPIRED[0]?.window ?? WINDOW;
    const undisturbed = await newStore().totalsOfWindow(window, 0);
    queueAttempts(["empty-after", "cold-after", "ok"]);

    const result = await settled(() => newStore().totalsOfWindow(window, 0));

    expect(result).toEqual({ value: undisturbed });
  });
});
