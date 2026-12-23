// The driver is imported first, as in the author's file: the mock factory imports the model, which imports the driver,
// and a file whose first import reaches the driver another way waits on that loop for ever.
import { NeonDbError } from "@neondatabase/serverless";
import { fc } from "@fast-check/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { FakePlatformRateLimitStore } from "../src/fake-platform-rate-limit-store.js";
import { NeonPlatformRateLimitStore } from "../src/neon-platform-rate-limit-store.js";
import { RateLimitWindowConflictError } from "../src/rate-limit-store.js";
import type {
  RateLimitBucket,
  RateLimitStore,
} from "../src/rate-limit-store.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  modelledCounters,
  resetModelledCounters,
} from "./support/modelled-platform-counters.js";

/**
 * Adversarial QA of M23 W3 S1 (plan section 9, S1 rows). The author's tests run hand-picked sequences; this file runs
 * generated ones against three things that must agree: the fake, the Neon store over the modelled table, and an
 * oracle written here from ADR 0149 alone (so the fake and the model, which are near-identical code, cannot agree on a
 * shared mistake). The generator keeps conflicts, duplicates, empty requests and prunes at a window's end frequent.
 *
 * Only Postgres can prove: that the statement parses, that its check fires through `do update` under the constraint's
 * name, that the statement is atomic, the lock order and the absence of `40P01`, and concurrent counts.
 */
vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (
    await import("./support/modelled-platform-counters.js")
  ).withModelledPlatformCounters(await importOriginal<object>()),
);

const HOUR_MS = 3_600_000;
const BASE_MS = Date.UTC(2003, 5, 1);
const KEYS = ["a", "b", "c"].map((digit) => digit.repeat(64));
const NOT_A_DIGEST = "203.0.113.7";
const SEED = 20261223;
const RUNS = 400;

interface Hit {
  readonly keyIndex: number;
  readonly startHour: number;
  readonly isDay: boolean;
}

type Operation =
  | { readonly kind: "hits"; readonly hits: readonly Hit[] }
  | { readonly kind: "bad-key" }
  | { readonly kind: "empty-window" }
  | { readonly kind: "invalid-date-window" }
  | { readonly kind: "prune"; readonly atMs: number }
  | { readonly kind: "prune-invalid-date" }
  | {
      readonly kind: "totals";
      readonly startHour: number;
      readonly isDay: boolean;
      readonly figure: number;
    }
  | { readonly kind: "totals-bad-figure"; readonly figure: number };

const hitArbitrary: fc.Arbitrary<Hit> = fc.record({
  keyIndex: fc.integer({ min: 0, max: KEYS.length - 1 }),
  startHour: fc.integer({ min: 0, max: 2 }),
  isDay: fc.boolean(),
});

const pruneInstantArbitrary = fc
  .record({
    startHour: fc.integer({ min: 0, max: 2 }),
    isDay: fc.boolean(),
    offsetMs: fc.constantFrom(-1, 0, 1),
  })
  .map(({ startHour, isDay, offsetMs }) => endOf(startHour, isDay) + offsetMs);

const operationArbitrary: fc.Arbitrary<Operation> = fc.oneof(
  {
    weight: 8,
    arbitrary: fc
      .array(hitArbitrary, { minLength: 0, maxLength: 3 })
      .map((hits) => ({ kind: "hits" as const, hits })),
  },
  { weight: 1, arbitrary: fc.constant({ kind: "bad-key" as const }) },
  { weight: 1, arbitrary: fc.constant({ kind: "empty-window" as const }) },
  {
    weight: 1,
    arbitrary: fc.constant({ kind: "invalid-date-window" as const }),
  },
  {
    weight: 4,
    arbitrary: pruneInstantArbitrary.map((atMs) => ({
      kind: "prune" as const,
      atMs,
    })),
  },
  {
    weight: 1,
    arbitrary: fc.constant({ kind: "prune-invalid-date" as const }),
  },
  {
    weight: 4,
    arbitrary: fc
      .record({
        startHour: fc.integer({ min: 0, max: 2 }),
        isDay: fc.boolean(),
        figure: fc.integer({ min: 0, max: 4 }),
      })
      .map((totals) => ({ kind: "totals" as const, ...totals })),
  },
  {
    weight: 1,
    arbitrary: fc
      .constantFrom(-1, 1.5, Number.NaN)
      .map((figure) => ({ kind: "totals-bad-figure" as const, figure })),
  },
);

function startOf(startHour: number): number {
  return BASE_MS + startHour * HOUR_MS;
}

function endOf(startHour: number, isDay: boolean): number {
  return startOf(startHour) + (isDay ? 24 : 1) * HOUR_MS;
}

function windowOf(startHour: number, isDay: boolean) {
  return {
    startsAt: new Date(startOf(startHour)),
    endsAt: new Date(endOf(startHour, isDay)),
  };
}

function bucketOf(hit: Hit): RateLimitBucket {
  return {
    key: KEYS[hit.keyIndex] ?? "",
    window: windowOf(hit.startHour, hit.isDay),
  };
}

/** A transcript entry: the answer, or the class of the refusal (and its text, for a validation refusal). */
type Answer =
  | { readonly answer: unknown }
  | { readonly refused: string; readonly message: string };

function refusalOf(error: unknown): Answer {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof RateLimitWindowConflictError) {
    return { refused: "conflict", message };
  }
  return { refused: "validation", message };
}

async function answerOf(run: () => Promise<unknown>): Promise<Answer> {
  try {
    return { answer: await run() };
  } catch (error) {
    return refusalOf(error);
  }
}

function runOn(store: RateLimitStore, operation: Operation): Promise<Answer> {
  switch (operation.kind) {
    case "hits":
      return answerOf(() => store.recordHits(operation.hits.map(bucketOf)));
    case "bad-key":
      return answerOf(() =>
        store.recordHits([
          { key: KEYS[0] ?? "", window: windowOf(0, false) },
          { key: NOT_A_DIGEST, window: windowOf(0, false) },
        ]),
      );
    case "empty-window":
      return answerOf(() =>
        store.recordHits([
          { key: KEYS[0] ?? "", window: windowOf(0, false) },
          {
            key: KEYS[1] ?? "",
            window: { startsAt: new Date(BASE_MS), endsAt: new Date(BASE_MS) },
          },
        ]),
      );
    case "invalid-date-window":
      return answerOf(() =>
        store.recordHits([
          { key: KEYS[0] ?? "", window: windowOf(0, false) },
          {
            key: KEYS[1] ?? "",
            window: {
              startsAt: new Date(Number.NaN),
              endsAt: new Date(BASE_MS),
            },
          },
        ]),
      );
    case "prune":
      return answerOf(() => store.pruneExpired(new Date(operation.atMs)));
    case "prune-invalid-date":
      return answerOf(() => store.pruneExpired(new Date(Number.NaN)));
    case "totals":
      return answerOf(() =>
        store.totalsOfWindow(
          windowOf(operation.startHour, operation.isDay),
          operation.figure,
        ),
      );
    case "totals-bad-figure":
      return answerOf(() =>
        store.totalsOfWindow(windowOf(0, false), operation.figure),
      );
  }
}

/** ADR 0149 as a few lines: a row per key and start, its end fixed by the first hit, a conflict counts nothing. */
class Oracle {
  readonly rows = new Map<string, { endMs: number; hits: number }>();
  conflicts = 0;
  removedRows = 0;
  duplicates = 0;
  empties = 0;
  invalid = 0;

  apply(operation: Operation): Answer {
    switch (operation.kind) {
      case "hits":
        return this.hit(operation.hits.map(bucketOf));
      case "bad-key":
      case "empty-window":
      case "invalid-date-window":
        this.invalid += 1;
        return { refused: "validation", message: "" };
      case "prune":
        return { answer: this.prune(operation.atMs) };
      case "prune-invalid-date":
        this.invalid += 1;
        return { refused: "validation", message: "" };
      case "totals":
        return {
          answer: this.totals(
            startOf(operation.startHour),
            endOf(operation.startHour, operation.isDay),
            operation.figure,
          ),
        };
      case "totals-bad-figure":
        this.invalid += 1;
        return { refused: "validation", message: "" };
    }
  }

  private hit(buckets: readonly RateLimitBucket[]): Answer {
    if (buckets.length === 0) {
      this.empties += 1;
      return { refused: "validation", message: "" };
    }
    const identities = buckets.map(
      (bucket) => `${bucket.key}@${String(bucket.window.startsAt.getTime())}`,
    );
    if (new Set(identities).size !== identities.length) {
      this.duplicates += 1;
      return { refused: "validation", message: "" };
    }
    const disagrees = buckets.some((bucket, index) => {
      const stored = this.rows.get(identities[index] ?? "");
      return (
        stored !== undefined && stored.endMs !== bucket.window.endsAt.getTime()
      );
    });
    if (disagrees) {
      this.conflicts += 1;
      return { refused: "conflict", message: "" };
    }
    return {
      answer: buckets.map((bucket, index) => {
        const identity = identities[index] ?? "";
        const row = this.rows.get(identity) ?? {
          endMs: bucket.window.endsAt.getTime(),
          hits: 0,
        };
        row.hits += 1;
        this.rows.set(identity, row);
        return row.hits;
      }),
    };
  }

  private prune(atMs: number): number {
    let removed = 0;
    for (const [identity, row] of [...this.rows]) {
      if (row.endMs <= atMs) {
        this.rows.delete(identity);
        removed += 1;
      }
    }
    this.removedRows += removed;
    return removed;
  }

  private totals(startMs: number, endMs: number, figure: number) {
    const held = [...this.rows]
      .filter(
        ([identity, row]) =>
          identity.endsWith(`@${String(startMs)}`) && row.endMs === endMs,
      )
      .map(([, row]) => row.hits);
    return {
      buckets: held.length,
      aboveFigure: held.filter((hits) => hits > figure).length,
      largestCount: Math.max(0, ...held),
    };
  }
}

/** Validation refusals say only that they refused; the oracle does not reproduce their wording. */
function classOnly(answers: readonly Answer[]): unknown[] {
  return answers.map((answer) =>
    "refused" in answer ? answer.refused : answer.answer,
  );
}

const coverage = {
  conflicts: 0,
  removedRows: 0,
  duplicates: 0,
  invalid: 0,
  empties: 0,
};

/** A table as comparable rows, in key order: the model inserts in key order and the oracle in request order. */
function tableOf<Row>(
  rows: ReadonlyMap<string, Row>,
  read: (row: Row) => { endMs: number; hits: number },
): [string, number, number][] {
  return [...rows]
    .map(([identity, row]): [string, number, number] => {
      const { endMs, hits } = read(row);
      return [identity, endMs, hits];
    })
    .sort(([left], [right]) => left.localeCompare(right));
}

function newModelStore(): NeonPlatformRateLimitStore {
  return new NeonPlatformRateLimitStore(WELL_FORMED_UNREACHABLE_VALUE);
}

describe("S1 counter store on generated sequences: fake, Neon store over the modelled table, and an oracle agree", () => {
  beforeEach(resetModelledCounters);

  it("answers every operation of a swept sequence the same on all three, and keeps the table equal to the oracle's", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(operationArbitrary, { minLength: 1, maxLength: 25 }),
        async (operations) => {
          resetModelledCounters();
          const fake = new FakePlatformRateLimitStore();
          const neon = newModelStore();
          const oracle = new Oracle();

          for (const operation of operations) {
            const rowsBefore = structuredClone([...modelledCounters.rows]);
            const [onFake, onModel] = [
              await runOn(fake, operation),
              await runOn(neon, operation),
            ];
            const expected = oracle.apply(operation);

            expect(onModel).toEqual(onFake);
            expect(classOnly([onFake])).toEqual(classOnly([expected]));
            if ("refused" in onModel) {
              expect([...modelledCounters.rows]).toEqual(rowsBefore);
            }
          }

          expect(
            tableOf(modelledCounters.rows, (row) => ({
              endMs: row.endsAtMs,
              hits: row.hits,
            })),
          ).toEqual(tableOf(oracle.rows, (row) => row));
          coverage.conflicts += oracle.conflicts;
          coverage.removedRows += oracle.removedRows;
          coverage.duplicates += oracle.duplicates;
          coverage.invalid += oracle.invalid;
          coverage.empties += oracle.empties;
        },
      ),
      { seed: SEED, numRuns: RUNS },
    );

    expect(coverage.conflicts).toBeGreaterThan(20);
    expect(coverage.removedRows).toBeGreaterThan(20);
    expect(coverage.duplicates).toBeGreaterThan(20);
    expect(coverage.invalid).toBeGreaterThan(20);
    expect(coverage.empties).toBeGreaterThan(5);
  });

  it("is deterministic: one sequence on two fresh fakes and two fresh modelled stores gives one transcript", async () => {
    const sequence: Operation[] = [
      { kind: "hits", hits: [{ keyIndex: 0, startHour: 0, isDay: false }] },
      { kind: "hits", hits: [{ keyIndex: 0, startHour: 0, isDay: true }] },
      { kind: "prune", atMs: endOf(0, false) },
      { kind: "hits", hits: [{ keyIndex: 0, startHour: 0, isDay: true }] },
      { kind: "totals", startHour: 0, isDay: true, figure: 0 },
    ];
    const transcriptOn = async (store: RateLimitStore): Promise<Answer[]> => {
      const answers: Answer[] = [];
      for (const operation of sequence) {
        answers.push(await runOn(store, operation));
      }
      return answers;
    };

    const first = await transcriptOn(new FakePlatformRateLimitStore());
    const second = await transcriptOn(new FakePlatformRateLimitStore());
    resetModelledCounters();
    const third = await transcriptOn(newModelStore());
    resetModelledCounters();
    const fourth = await transcriptOn(newModelStore());

    expect(second).toEqual(first);
    expect(third).toEqual(first);
    expect(fourth).toEqual(first);
    expect(classOnly(first)).toEqual([
      [1],
      "conflict",
      1,
      [1],
      { buckets: 1, aboveFigure: 1, largestCount: 1 },
    ]);
  });
});

describe("S1 the fake is a counter of its own, not of its process", () => {
  it("keeps two stores apart: a hit on one is no hit on the other", async () => {
    const [left, right] = [
      new FakePlatformRateLimitStore(),
      new FakePlatformRateLimitStore(),
    ];
    const bucket = bucketOf({ keyIndex: 0, startHour: 0, isDay: false });

    await left.recordHits([bucket]);
    await left.recordHits([bucket]);

    expect(await right.recordHits([bucket])).toEqual([1]);
    expect(await left.recordHits([bucket])).toEqual([3]);
  });

  it("counts by the instant it was given, not by the Date object a caller later changes", async () => {
    const store = new FakePlatformRateLimitStore();
    const window = windowOf(0, false);
    const bucket = { key: KEYS[0] ?? "", window };
    await store.recordHits([bucket]);

    window.startsAt.setTime(window.startsAt.getTime() + HOUR_MS);
    window.endsAt.setTime(window.endsAt.getTime() + HOUR_MS);

    expect(
      await store.recordHits([
        { key: KEYS[0] ?? "", window: windowOf(0, false) },
      ]),
    ).toEqual([2]);
  });

  it("refuses a request whose first bucket is valid and whose second is not, counting neither", async () => {
    const store = new FakePlatformRateLimitStore();
    const good = bucketOf({ keyIndex: 0, startHour: 0, isDay: false });

    await expect(
      store.recordHits([good, { key: NOT_A_DIGEST, window: good.window }]),
    ).rejects.toThrow(/digest/);

    expect(await store.recordHits([good])).toEqual([1]);
  });

  it("refuses a hit whose end differs from a stored row's even when the only difference is one millisecond", async () => {
    const store = new FakePlatformRateLimitStore();
    const stored = bucketOf({ keyIndex: 0, startHour: 0, isDay: false });
    await store.recordHits([stored]);
    const oneMillisecondLonger = {
      key: stored.key,
      window: {
        startsAt: stored.window.startsAt,
        endsAt: new Date(stored.window.endsAt.getTime() + 1),
      },
    };

    const refusal = await store
      .recordHits([oneMillisecondLonger])
      .catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(RateLimitWindowConflictError);
    expect(refusal).not.toBeInstanceOf(NeonDbError);
  });
});
