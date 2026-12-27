import { NeonDbError } from "@neondatabase/serverless";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakePlatformRateLimitStore } from "../src/fake-platform-rate-limit-store.js";
import { NeonPlatformRateLimitStore } from "../src/neon-platform-rate-limit-store.js";
import { PLATFORM_WINDOW_CHECK_NAME } from "../src/platform-rate-limit-statements.js";
import {
  RateLimitStoreError,
  RateLimitWindowConflictError,
} from "../src/rate-limit-store.js";
import type {
  RateLimitBucket,
  RateLimitStore,
} from "../src/rate-limit-store.js";
import {
  FAKE_HOST,
  FAKE_PASSWORD,
  REFUSED_VALUES,
  WELL_FORMED_UNREACHABLE_VALUE,
  markersFoundOn,
} from "./support/leaked-connection-markers.js";
import {
  answerNextStatementWith,
  checkViolation,
  failNextStatementWith,
  loseNextReplyWith,
  modelledCounters,
  resetModelledCounters,
} from "./support/modelled-platform-counters.js";
import {
  describeSingleStoreRateLimitContract,
  hourWindowContaining,
} from "./support/rate-limit-store-contract.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (
    await import("./support/modelled-platform-counters.js")
  ).withModelledPlatformCounters(await importOriginal<object>()),
);

const FIRST_BACKOFF_MS = 500;
const SEED_ERA_MS = Date.UTC(2001, 0, 1);
const WINDOW = hourWindowContaining(SEED_ERA_MS + 40 * 3_600_000);
const FIRST_KEY = "a".repeat(64);
const SECOND_KEY = "b".repeat(64);
const FIRST_BUCKET: RateLimitBucket = { key: FIRST_KEY, window: WINDOW };
const SECOND_BUCKET: RateLimitBucket = { key: SECOND_KEY, window: WINDOW };
const BUCKETS: readonly RateLimitBucket[] = [FIRST_BUCKET, SECOND_BUCKET];

let keyCounter = 0;
function newKey(): string {
  keyCounter += 1;
  return keyCounter.toString(16).padStart(64, "0");
}

function newStore(): NeonPlatformRateLimitStore {
  return new NeonPlatformRateLimitStore(WELL_FORMED_UNREACHABLE_VALUE);
}

function emptyReply(): SyntaxError {
  return new SyntaxError("Unexpected end of JSON input");
}

function coldStartRefusal(): NeonDbError {
  return new NeonDbError(
    'Server error (HTTP status 500): {"message":"Couldn\'t connect to compute node","neon:retryable":true}',
  );
}

async function rejectionOf(pending: Promise<unknown>): Promise<unknown> {
  try {
    await pending;
  } catch (error) {
    return error;
  }
  throw new Error("the call resolved");
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("NeonPlatformRateLimitStore, the contract of one counter, on the modelled table", () => {
  // The model is the database of the whole file: each contract case counts under keys no other case used.
  beforeEach(resetModelledCounters);

  describeSingleStoreRateLimitContract({ createStore: newStore, newKey });
});

describe("NeonPlatformRateLimitStore beside the fake", () => {
  beforeEach(resetModelledCounters);

  it("answers one sequence of hits, a refused end, a prune at exactly a window's end and totals as the fake does", async () => {
    const day = {
      startsAt: WINDOW.startsAt,
      endsAt: new Date(WINDOW.startsAt.getTime() + 24 * 3_600_000),
    };
    const next = hourWindowContaining(WINDOW.endsAt.getTime());
    const stored = { key: FIRST_KEY, window: day };
    const sequence = [
      (store: RateLimitStore) => store.recordHits([stored]),
      (store: RateLimitStore) => store.recordHits([stored, SECOND_BUCKET]),
      (store: RateLimitStore) =>
        store.recordHits([
          { key: SECOND_KEY, window: next },
          { key: FIRST_KEY, window: WINDOW },
        ]),
      (store: RateLimitStore) =>
        store.recordHits([{ key: SECOND_KEY, window: next }]),
      (store: RateLimitStore) => store.totalsOfWindow(WINDOW, 1),
      (store: RateLimitStore) => store.totalsOfWindow(day, 1),
      (store: RateLimitStore) =>
        store.pruneExpired(new Date(WINDOW.endsAt.getTime() - 1)),
      (store: RateLimitStore) => store.pruneExpired(WINDOW.endsAt),
      (store: RateLimitStore) => store.recordHits([stored, SECOND_BUCKET]),
      (store: RateLimitStore) => store.pruneExpired(WINDOW.endsAt),
      (store: RateLimitStore) => store.totalsOfWindow(next, 0),
    ];
    const answersOf = async (store: RateLimitStore): Promise<unknown[]> => {
      const answers: unknown[] = [];
      for (const step of sequence) {
        answers.push(
          await step(store).catch((error: unknown) =>
            error instanceof Error ? error.constructor.name : error,
          ),
        );
      }
      return answers;
    };

    const onTheFake = await answersOf(new FakePlatformRateLimitStore());
    const onTheModel = await answersOf(newStore());

    expect(onTheModel).toEqual(onTheFake);
    expect(onTheFake).toContain("RateLimitWindowConflictError");
  });
});

describe("NeonPlatformRateLimitStore sends", () => {
  beforeEach(resetModelledCounters);

  it("one lone statement per call, with the request's columns in key order as its only values, and no transaction", async () => {
    await newStore().recordHits(BUCKETS);
    await newStore().pruneExpired(WINDOW.endsAt);
    await newStore().totalsOfWindow(WINDOW, 7);

    expect(modelledCounters.calls.map(({ values }) => values)).toEqual([
      [
        [FIRST_KEY, SECOND_KEY],
        [WINDOW.startsAt.toISOString(), WINDOW.startsAt.toISOString()],
        [WINDOW.endsAt.toISOString(), WINDOW.endsAt.toISOString()],
      ],
      [WINDOW.endsAt.toISOString()],
      [7, WINDOW.startsAt.toISOString(), WINDOW.endsAt.toISOString()],
    ]);
    expect(modelledCounters.unexpectedUses).toEqual([]);
  });

  it("nothing at all for a request the port refuses", async () => {
    const store = newStore();

    await expect(store.recordHits([])).rejects.toThrow(/Refusing/);
    await expect(store.pruneExpired(new Date(NaN))).rejects.toThrow(/Refusing/);
    await expect(store.totalsOfWindow(WINDOW, -1)).rejects.toThrow(/Refusing/);

    expect(modelledCounters.calls).toEqual([]);
  });

  it("the counts in the request's order whatever order the database answers in", async () => {
    answerNextStatementWith([
      { bucket_key: SECOND_KEY, window_start: WINDOW.startsAt, hits: 1 },
      {
        bucket_key: FIRST_KEY,
        window_start: WINDOW.startsAt.toISOString(),
        hits: 4,
      },
    ]);

    expect(await newStore().recordHits(BUCKETS)).toEqual([4, 1]);
  });
});

describe("NeonPlatformRateLimitStore when the database fails", () => {
  beforeEach(resetModelledCounters);

  it("reads the table's window check as its own named error, naming no key, and counts nothing of the request", async () => {
    const store = newStore();
    await store.recordHits([{ key: FIRST_KEY, window: WINDOW }]);
    const longer = {
      startsAt: WINDOW.startsAt,
      endsAt: new Date(WINDOW.endsAt.getTime() + 3_600_000),
    };

    const refusal = await rejectionOf(
      store.recordHits([
        { key: SECOND_KEY, window: WINDOW },
        { key: FIRST_KEY, window: longer },
      ]),
    );

    expect(refusal).toBeInstanceOf(RateLimitWindowConflictError);
    expect((refusal as Error).cause).toBeUndefined();
    expect(markersFoundOn(refusal, [FIRST_KEY, SECOND_KEY])).toEqual([]);
    expect(await store.recordHits(BUCKETS)).toEqual([2, 1]);
  });

  it.each([
    [
      "the organizations' table's check of the same shape",
      "rate_limit_counters_window_is_not_empty",
    ],
    ["the key check", "platform_rate_limit_counters_bucket_key_is_sha256"],
    ["the count check", "platform_rate_limit_counters_hits_is_positive"],
  ])(
    "reads %s as no trustworthy answer and never as a window conflict",
    async (_label, constraint) => {
      failNextStatementWith(checkViolation(constraint));

      const error = await rejectionOf(newStore().recordHits(BUCKETS));

      expect(error).toBeInstanceOf(RateLimitStoreError);
      expect(error).not.toBeInstanceOf(RateLimitWindowConflictError);
      expect((error as RateLimitStoreError).operation).toBe("record hits");
    },
  );

  it("reads the window check's name under another SQLSTATE as no trustworthy answer", async () => {
    failNextStatementWith(
      Object.assign(new NeonDbError("duplicate"), {
        code: "23505",
        constraint: PLATFORM_WINDOW_CHECK_NAME,
      }),
    );

    expect(await rejectionOf(newStore().recordHits(BUCKETS))).toBeInstanceOf(
      RateLimitStoreError,
    );
  });

  it("rejects with the typed error naming the operation and a built cause, for each of the three calls", async () => {
    const store = newStore();
    const failure = () =>
      Object.assign(new Error("permission denied"), { code: "42501" });
    failNextStatementWith(failure());
    failNextStatementWith(failure());
    failNextStatementWith(failure());

    const errors = [
      await rejectionOf(store.recordHits(BUCKETS)),
      await rejectionOf(store.pruneExpired(WINDOW.endsAt)),
      await rejectionOf(store.totalsOfWindow(WINDOW, 1)),
    ] as RateLimitStoreError[];

    expect(errors.map((error) => error.operation)).toEqual([
      "record hits",
      "prune expired windows",
      "total a window",
    ]);
    for (const error of errors) {
      expect(error).toBeInstanceOf(RateLimitStoreError);
      expect(error.cause).toEqual({ name: "Error", code: "42501" });
    }
  });

  it("keeps nothing of a failure that shows the host or the password", async () => {
    failNextStatementWith(
      new Error(`fetch failed for https://${FAKE_HOST} with ${FAKE_PASSWORD}`),
    );

    const error = await rejectionOf(newStore().recordHits(BUCKETS));

    expect(error).toBeInstanceOf(RateLimitStoreError);
    expect(markersFoundOn(error)).toEqual([]);
  });

  it.each([
    [
      "a bucket missing from the reply",
      [{ bucket_key: FIRST_KEY, window_start: WINDOW.startsAt, hits: 1 }],
    ],
    [
      "a count of zero",
      BUCKETS.map((bucket) => ({
        bucket_key: bucket.key,
        window_start: WINDOW.startsAt,
        hits: 0,
      })),
    ],
    [
      "a count that is text",
      BUCKETS.map((bucket) => ({
        bucket_key: bucket.key,
        window_start: WINDOW.startsAt,
        hits: "3",
      })),
    ],
    ["no rows at all", []],
    [
      "a row that is null",
      [
        null,
        { bucket_key: SECOND_KEY, window_start: WINDOW.startsAt, hits: 1 },
      ],
    ],
    ["a reply that is not a list of rows", { rows: [] }],
  ])("rejects hits with the typed error on %s", async (_label, reply) => {
    answerNextStatementWith(reply);

    expect(await rejectionOf(newStore().recordHits(BUCKETS))).toBeInstanceOf(
      RateLimitStoreError,
    );
  });

  it.each([
    ["a count that is text", [{ removed: "many" }]],
    ["no rows", []],
    ["a null row", [null]],
  ])("rejects a prune with the typed error on %s", async (_label, reply) => {
    answerNextStatementWith(reply);

    const error = await rejectionOf(newStore().pruneExpired(WINDOW.endsAt));

    expect(error).toBeInstanceOf(RateLimitStoreError);
    expect((error as RateLimitStoreError).operation).toBe(
      "prune expired windows",
    );
  });

  it.each([
    ["no row", []],
    [
      "two rows",
      [
        { buckets: 1, above_figure: 0, largest_count: 1 },
        { buckets: 1, above_figure: 0, largest_count: 1 },
      ],
    ],
    [
      "more above the figure than buckets",
      [{ buckets: 1, above_figure: 2, largest_count: 3 }],
    ],
    [
      "a fractional count",
      [{ buckets: 1.5, above_figure: 0, largest_count: 1 }],
    ],
  ])("rejects totals with the typed error on %s", async (_label, reply) => {
    answerNextStatementWith(reply);

    const error = await rejectionOf(newStore().totalsOfWindow(WINDOW, 1));

    expect(error).toBeInstanceOf(RateLimitStoreError);
    expect((error as RateLimitStoreError).operation).toBe("total a window");
  });
});

describe("NeonPlatformRateLimitStore repeats", () => {
  beforeEach(resetModelledCounters);

  it("a hit the proxy refused for a suspended compute, so the first request after a sleep is not refused", async () => {
    vi.useFakeTimers();
    failNextStatementWith(coldStartRefusal());

    const pending = newStore().recordHits(BUCKETS);
    await vi.advanceTimersByTimeAsync(FIRST_BACKOFF_MS);

    expect(await pending).toEqual([1, 1]);
    expect(modelledCounters.calls).toHaveLength(2);
  });

  it("no hit after an empty reply, which may follow a hit that landed: the count errs high and never low", async () => {
    loseNextReplyWith(emptyReply());

    const error = await rejectionOf(newStore().recordHits(BUCKETS));
    const [next] = await newStore().recordHits([FIRST_BUCKET]);

    expect(error).toBeInstanceOf(RateLimitStoreError);
    expect(modelledCounters.calls).toHaveLength(2);
    expect(next).toBe(2);
  });

  it("a prune after an empty reply, because a delete run twice ends the same", async () => {
    vi.useFakeTimers();
    await newStore().recordHits([{ key: FIRST_KEY, window: WINDOW }]);
    loseNextReplyWith(emptyReply());

    const pending = newStore().pruneExpired(WINDOW.endsAt);
    await vi.advanceTimersByTimeAsync(FIRST_BACKOFF_MS);

    expect(await pending).toBe(0);
    expect(modelledCounters.calls).toHaveLength(3);
  });

  it("totals after an empty reply, which is a read", async () => {
    vi.useFakeTimers();
    failNextStatementWith(emptyReply());

    const pending = newStore().totalsOfWindow(WINDOW, 1);
    await vi.advanceTimersByTimeAsync(FIRST_BACKOFF_MS);

    expect(await pending).toEqual({
      buckets: 0,
      aboveFigure: 0,
      largestCount: 0,
    });
  });
});

describe("NeonPlatformRateLimitStore without a usable connection", () => {
  beforeEach(resetModelledCounters);

  it("is made with no DATABASE_URL, and the first call is the typed error with no statement sent", async () => {
    vi.stubEnv("DATABASE_URL", "");

    const store = new NeonPlatformRateLimitStore();
    const error = await rejectionOf(store.recordHits(BUCKETS));

    expect(error).toBeInstanceOf(RateLimitStoreError);
    expect((error as Error).cause).toEqual({ name: "Error" });
    expect(modelledCounters.calls).toEqual([]);
  });

  it("opens the connection again on the next call, once the variable is there", async () => {
    vi.stubEnv("DATABASE_URL", "");
    const store = new NeonPlatformRateLimitStore();
    await rejectionOf(store.pruneExpired(WINDOW.endsAt));

    vi.stubEnv("DATABASE_URL", WELL_FORMED_UNREACHABLE_VALUE);

    expect(await store.pruneExpired(WINDOW.endsAt)).toBe(0);
  });

  it.each(REFUSED_VALUES)(
    "refuses a connection string handed in that is a $label, naming none of it",
    async ({ value }) => {
      const error = await rejectionOf(
        new NeonPlatformRateLimitStore(value).totalsOfWindow(WINDOW, 1),
      );

      expect(error).toBeInstanceOf(RateLimitStoreError);
      expect(markersFoundOn(error)).toEqual([]);
      expect(modelledCounters.calls).toEqual([]);
    },
  );
});
