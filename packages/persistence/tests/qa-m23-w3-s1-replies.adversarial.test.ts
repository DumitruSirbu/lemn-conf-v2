// The driver is imported first, as in the author's file: the mock factory imports the model, which imports the driver,
// and a file whose first import reaches the driver another way waits on that loop for ever.
import "@neondatabase/serverless";
import { fc } from "@fast-check/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { NeonPlatformRateLimitStore } from "../src/neon-platform-rate-limit-store.js";
import {
  RateLimitStoreError,
  RateLimitWindowConflictError,
} from "../src/rate-limit-store.js";
import type { RateLimitBucket } from "../src/rate-limit-store.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  answerNextStatementWith,
  resetModelledCounters,
} from "./support/modelled-platform-counters.js";
import { hourWindowContaining } from "./support/rate-limit-store-contract.js";

/**
 * Adversarial QA of M23 W3 S1: no reply a driver can hand back for the platform store's three statements leaves it as
 * anything but a count or `RateLimitStoreError`, and a reply holding one row that is not a row is no reply at all. (That
 * moving the readers to `rate-limit-replies.ts` changed nothing was shown once, by running the pre-extraction bodies
 * against the moved ones, and is reported with the QA run rather than kept as a frozen copy of old code.)
 */
vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (
    await import("./support/modelled-platform-counters.js")
  ).withModelledPlatformCounters(await importOriginal<object>()),
);

const WINDOW = hourWindowContaining(Date.UTC(2006, 0, 1));
const FIRST_KEY = "7".repeat(64);
const SECOND_KEY = "8".repeat(64);
const BUCKETS: readonly RateLimitBucket[] = [
  { key: FIRST_KEY, window: WINDOW },
  { key: SECOND_KEY, window: WINDOW },
];
const SEED = 20261223;
const RUNS = 1_500;

const keyOrNot = fc.constantFrom<unknown>(
  FIRST_KEY,
  SECOND_KEY,
  "9".repeat(64),
  FIRST_KEY.toUpperCase(),
  5,
  null,
  undefined,
);
const startOrNot = fc.constantFrom<unknown>(
  WINDOW.startsAt,
  WINDOW.startsAt.toISOString(),
  WINDOW.startsAt.getTime(),
  new Date(WINDOW.startsAt.getTime() + 1),
  "garbage",
  null,
  undefined,
);
const countOrNot = fc.constantFrom<unknown>(
  1,
  2,
  3,
  0,
  -1,
  1.5,
  "3",
  null,
  undefined,
  Number.NaN,
  Number.POSITIVE_INFINITY,
  2 ** 31 - 1,
  2 ** 31,
  Number.MAX_SAFE_INTEGER + 2,
  true,
  [1],
  { valueOf: () => 1 },
);

/** Mostly well-formed on purpose: a corpus of nothing but garbage would compare two refusals and nothing else. */
const mostlyACount = fc.oneof(
  { weight: 6, arbitrary: fc.integer({ min: 0, max: 5 }) },
  { weight: 3, arbitrary: countOrNot },
);
const perturbedHitRow = fc.record({
  bucket_key: keyOrNot,
  window_start: startOrNot,
  hits: countOrNot,
});
const hitRowFor = (key: string): fc.Arbitrary<unknown> =>
  fc.oneof(
    {
      weight: 5,
      arbitrary: fc.record({
        bucket_key: fc.constant(key),
        window_start: fc.constantFrom(
          WINDOW.startsAt,
          WINDOW.startsAt.toISOString(),
        ),
        hits: fc.integer({ min: 1, max: 50 }),
      }),
    },
    { weight: 2, arbitrary: perturbedHitRow },
    { weight: 1, arbitrary: fc.constant(undefined) },
  );
const hitRows = fc
  .tuple(
    hitRowFor(FIRST_KEY),
    hitRowFor(SECOND_KEY),
    fc.array(perturbedHitRow, { maxLength: 2 }),
  )
  .map(([first, second, extra]) =>
    [first, second, ...extra].filter((row) => row !== undefined),
  ) as fc.Arbitrary<Record<string, unknown>[]>;
const removedRows = fc.array(fc.record({ removed: mostlyACount }), {
  maxLength: 2,
});
const totalsRows = fc.array(
  fc.record({
    buckets: mostlyACount,
    above_figure: mostlyACount,
    largest_count: mostlyACount,
  }),
  { maxLength: 2 },
);

type Outcome =
  | { readonly value: unknown }
  | { readonly refusal: string; readonly message: string };

/** What a driver can hand back for a statement: a JSON value, a date, or nothing at all. */
const driverReply: fc.Arbitrary<unknown> = fc.oneof(
  fc.jsonValue(),
  fc.constant(undefined),
  fc.date(),
  hitRows,
  removedRows,
  totalsRows,
  fc.array(fc.jsonValue(), { maxLength: 3 }),
);

function newStore(): NeonPlatformRateLimitStore {
  return new NeonPlatformRateLimitStore(WELL_FORMED_UNREACHABLE_VALUE);
}

async function outcomeOfCall(call: () => Promise<unknown>): Promise<Outcome> {
  try {
    return { value: await call() };
  } catch (error) {
    if (error instanceof RateLimitWindowConflictError) {
      return { refusal: "conflict", message: error.message };
    }
    if (error instanceof RateLimitStoreError) {
      return { refusal: error.operation, message: error.message };
    }
    return { refusal: "raw", message: String(error) };
  }
}

describe("S1 the platform store, whatever a driver hands back for any of its three statements", () => {
  beforeEach(resetModelledCounters);

  it.each([
    ["recordHits", "record hits"],
    ["pruneExpired", "prune expired windows"],
    ["totalsOfWindow", "total a window"],
  ] as const)(
    "answers a %s reply that is not a count with RateLimitStoreError of its own operation, and any other with a count",
    async (call, operation) => {
      const calls = {
        recordHits: () => newStore().recordHits(BUCKETS),
        pruneExpired: () => newStore().pruneExpired(WINDOW.endsAt),
        totalsOfWindow: () => newStore().totalsOfWindow(WINDOW, 1),
      };
      let answered = 0;
      let refused = 0;

      await fc.assert(
        fc.asyncProperty(driverReply, async (reply) => {
          resetModelledCounters();
          answerNextStatementWith(reply);

          const outcome = await outcomeOfCall(calls[call]);

          if ("value" in outcome) {
            answered += 1;
            const counts = Array.isArray(outcome.value)
              ? (outcome.value as unknown[])
              : Object.values(outcome.value as object).concat(
                  typeof outcome.value === "number" ? [outcome.value] : [],
                );
            for (const count of counts) {
              expect(Number.isInteger(count)).toBe(true);
              expect(count as number).toBeGreaterThanOrEqual(
                call === "recordHits" ? 1 : 0,
              );
            }
          } else {
            refused += 1;
            expect(outcome.refusal).toBe(operation);
          }
        }),
        { seed: SEED, numRuns: RUNS },
      );

      expect(refused).toBeGreaterThan(50);
      if (call !== "recordHits") expect(answered).toBeGreaterThan(0);
    },
  );

  it("never answers a hit with a count the reply did not give for that bucket and window", async () => {
    await fc.assert(
      fc.asyncProperty(hitRows, async (rows) => {
        resetModelledCounters();
        answerNextStatementWith(rows);

        const outcome = await outcomeOfCall(() =>
          newStore().recordHits(BUCKETS),
        );

        if ("value" in outcome) {
          const counts = outcome.value as number[];
          counts.forEach((count, index) => {
            const key = BUCKETS[index]?.key;
            const given = rows
              .filter(
                (row) =>
                  row["bucket_key"] === key &&
                  new Date(row["window_start"] as Date).getTime() ===
                    WINDOW.startsAt.getTime(),
              )
              .map((row) => row["hits"]);
            expect(given).toContain(count);
          });
        }
      }),
      { seed: SEED, numRuns: RUNS },
    );
  });
});

describe("S1 a reply with one row that is not a row is no reply at all", () => {
  beforeEach(resetModelledCounters);

  const goodHits = BUCKETS.map((bucket, index) => ({
    bucket_key: bucket.key,
    window_start: WINDOW.startsAt,
    hits: index + 1,
  }));

  it.each([
    ["null", null],
    ["a number", 5],
    ["a text", "3"],
    ["a list", [3]],
  ])(
    "refuses counts for every bucket when one more row of the reply is %s, since the reply is not a list of rows",
    async (_label, garbage) => {
      answerNextStatementWith([...goodHits, garbage]);

      expect(await outcomeOfCall(() => newStore().recordHits(BUCKETS))).toEqual(
        {
          refusal: "record hits",
          message: expect.stringContaining("no trustworthy answer") as string,
        },
      );
    },
  );

  it("refuses a prune count when a second row of the reply is null", async () => {
    answerNextStatementWith([{ removed: 2 }, null]);

    expect(
      await outcomeOfCall(() => newStore().pruneExpired(WINDOW.endsAt)),
    ).toMatchObject({ refusal: "prune expired windows" });
  });
});
