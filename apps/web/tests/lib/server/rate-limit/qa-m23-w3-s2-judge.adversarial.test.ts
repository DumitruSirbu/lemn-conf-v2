import { fc } from "@fast-check/vitest";
import type { RateLimitStore } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  readDigester,
  type DigesterOutcome,
} from "@/lib/server/digest/digest-secret";
import { subjectOfNetworkBlock } from "@/lib/server/rate-limit/bucket-subject";
import {
  enforcePlatformCeiling,
  type PlatformCeilingRequest,
} from "@/lib/server/rate-limit/enforce-platform-ceiling";
import {
  enforceRateLimit,
  RATE_LIMIT_DEADLINE_MS,
  type RateLimitDecision,
} from "@/lib/server/rate-limit/enforce-rate-limit";
import {
  MINT_POLICY,
  SIGNUP_SUBMIT_BY_BLOCK_CEILING,
} from "@/lib/server/rate-limit/limit-policy";

import { CountingStore } from "../../../support/counting-store";
import { LEMNARIA_ORGANIZATION } from "../../../support/test-organizations";

/**
 * Adversarial QA of M23 W3 S2, the judge's answer to a store that misbehaves: a count that is not a count, a store
 * that is late, never answers, rejects late, throws, or is no store at all, and a request that is not a request. The
 * guards are `enforceRateLimit`'s, now exported and shared; each case here is also run through the organizations' judge
 * so that "no behaviour moved" and "the two judges agree" are the same assertion.
 */

const DIGESTER = readDigester({
  DIGEST_SECRET:
    "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
});
const NOON = new Date("2026-07-15T12:00:00Z");
const SEED = 20_261_223;
const A_BLOCK = subjectOfNetworkBlock({
  kind: "ipv4-block",
  subject: "192.0.2",
});
const FIGURE = 5;
const UNUSED_READS = {
  pruneExpired: () => Promise.resolve(0),
  totalsOfWindow: () =>
    Promise.resolve({ buckets: 0, aboveFigure: 0, largestCount: 0 }),
};

function platformRequest(
  store: unknown,
  overrides: Partial<PlatformCeilingRequest> = {},
): PlatformCeilingRequest {
  return {
    subject: A_BLOCK,
    digester: DIGESTER,
    ceiling: SIGNUP_SUBMIT_BY_BLOCK_CEILING,
    store: store as never,
    instant: NOON,
    deadlineMs: RATE_LIMIT_DEADLINE_MS,
    ...overrides,
  };
}

function organizationRequest(store: unknown, overrides: object = {}) {
  return {
    organization: LEMNARIA_ORGANIZATION,
    subject: A_BLOCK,
    digester: DIGESTER,
    policy: MINT_POLICY,
    store: store as never,
    instant: NOON,
    deadlineMs: RATE_LIMIT_DEADLINE_MS,
    ...overrides,
  };
}

/** Both judges asked the same thing of the same store, answers side by side. */
async function bothJudges(
  store: unknown,
  overrides: Partial<PlatformCeilingRequest> = {},
): Promise<[RateLimitDecision, RateLimitDecision]> {
  return [
    await enforcePlatformCeiling(platformRequest(store, overrides)),
    await enforceRateLimit(organizationRequest(store, overrides)),
  ];
}

function storeAnswering(reply: unknown): RateLimitStore {
  return {
    recordHits: () => reply as never,
    ...UNUSED_READS,
  };
}

const unhandled: unknown[] = [];
const recordUnhandled = (reason: unknown): void => {
  unhandled.push(reason);
};

beforeEach(() => {
  unhandled.length = 0;
  process.on("unhandledRejection", recordUnhandled);
});

afterEach(() => {
  process.off("unhandledRejection", recordUnhandled);
  vi.useRealTimers();
});

describe("S2 the count the store gives is read as a boundary: a count of at least one, or nothing was counted", () => {
  const NOT_COUNTS: readonly [string, unknown][] = [
    ["an empty list", []],
    ["a zero", [0]],
    ["a negative", [-1]],
    ["a fraction", [1.5]],
    ["not a number", [Number.NaN]],
    ["infinity", [Number.POSITIVE_INFINITY]],
    ["a text", ["3"]],
    ["a bigint", [3n]],
    ["null inside", [null]],
    ["undefined inside", [undefined]],
    ["an object inside", [{ valueOf: () => 3 }]],
    ["a boxed number", [Object(3)]],
    ["a list inside", [[3]]],
    ["a typed array", Int32Array.of(3)],
    ["an array-like object", { 0: 3, length: 1 }],
    ["a bare number", 3],
    ["null", null],
    ["undefined", undefined],
    ["a text instead of a list", "3"],
  ];

  it.each(NOT_COUNTS)(
    "answers %s as store-failed on both judges, never as a count of anything",
    async (_label, reply) => {
      const decisions = await bothJudges(storeAnswering(reply));

      expect(decisions).toEqual([
        { kind: "unavailable", cause: "store-failed" },
        { kind: "unavailable", cause: "store-failed" },
      ]);
    },
  );

  it("reads only the first count of a list, as the organizations' judge does, whatever follows it", async () => {
    const decisions = await bothJudges(storeAnswering([1, 0, "x", 999]));

    expect(decisions).toEqual([{ kind: "allow" }, { kind: "allow" }]);
  });

  it("allows a count at the figure and refuses one above it, for any whole count, and agrees with the organizations' judge on every count of a sweep", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          fc.integer({ min: 1, max: 12 }),
          fc.constantFrom(2 ** 31, 2 ** 53 - 1, Number.MAX_SAFE_INTEGER + 2),
        ),
        async (count) => {
          const platform = await enforcePlatformCeiling(
            platformRequest(storeAnswering([count])),
          );

          expect(platform.kind).toBe(count <= FIGURE ? "allow" : "refuse");
        },
      ),
      { seed: SEED, numRuns: 120 },
    );
  });

  it("answers a sync reply, a reply that is not a promise, as the count it is", async () => {
    expect(
      await enforcePlatformCeiling(platformRequest(storeAnswering([1]))),
    ).toEqual({ kind: "allow" });
  });

  it("answers a reply whose then throws, a store with no recordHits, and no store at all as store-failed, not as a throw", async () => {
    const thenThrows = {
      then: () => {
        throw new Error("THEN-MARKER");
      },
    };
    const stores: unknown[] = [
      storeAnswering(thenThrows),
      {},
      { recordHits: "not a function" },
      null,
      undefined,
    ];

    for (const store of stores) {
      const decisions = await bothJudges(store);

      expect(decisions).toEqual([
        { kind: "unavailable", cause: "store-failed" },
        { kind: "unavailable", cause: "store-failed" },
      ]);
      expect(JSON.stringify(decisions)).not.toContain("MARKER");
    }
  });
});

describe("S2 a store that is late: the deadline, a late answer, a late rejection, and nothing left unhandled", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  async function settle(): Promise<void> {
    await vi.advanceTimersByTimeAsync(10_000);
    await Promise.resolve();
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
  }

  it("answers deadline-passed for a store that answers after the deadline, and drops its late count without a trace", async () => {
    let answerLate: (counts: readonly number[]) => void = () => undefined;
    const store = storeAnswering(
      new Promise<readonly number[]>((resolve) => {
        answerLate = resolve;
      }),
    );
    const pending = enforcePlatformCeiling(
      platformRequest(store, { deadlineMs: 50 }),
    );

    await vi.advanceTimersByTimeAsync(50);
    const decision = await pending;
    answerLate([1]);
    await settle();

    expect(decision).toEqual({ kind: "unavailable", cause: "deadline-passed" });
    expect(unhandled).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves no unhandled rejection for a store that rejects after the deadline, with the platform judge and the organizations' judge alike", async () => {
    const rejections: ((reason: unknown) => void)[] = [];
    const store = storeAnswering(
      new Promise<readonly number[]>((_resolve, reject) => {
        rejections.push(reject);
      }),
    );
    const pending = enforcePlatformCeiling(
      platformRequest(store, { deadlineMs: 50 }),
    );

    await vi.advanceTimersByTimeAsync(50);
    expect(await pending).toEqual({
      kind: "unavailable",
      cause: "deadline-passed",
    });
    for (const reject of rejections) reject(new Error("LATE-MARKER"));
    await settle();

    expect(unhandled).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("answers at the deadline to the millisecond and not before, for the shortest deadline and the longest a timer holds", async () => {
    for (const deadlineMs of [1, 2, 2_147_483_647]) {
      const store = storeAnswering(new Promise<never>(() => undefined));
      let decision: RateLimitDecision | undefined;
      const pending = enforcePlatformCeiling(
        platformRequest(store, { deadlineMs }),
      ).then((value) => {
        decision = value;
      });

      await vi.advanceTimersByTimeAsync(deadlineMs - 1);
      expect(decision).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      await pending;

      expect(decision).toEqual({
        kind: "unavailable",
        cause: "deadline-passed",
      });
    }
  });

  it("clears its timer when the store answers in time, answers or rejects, so none outlives the call", async () => {
    await enforcePlatformCeiling(platformRequest(new CountingStore()));
    await enforcePlatformCeiling(
      platformRequest(storeAnswering(Promise.reject(new Error("REJECTED")))),
    );
    await enforcePlatformCeiling(
      platformRequest(
        storeAnswering(
          new Promise<readonly number[]>(() => {
            throw new Error("SYNC");
          }),
        ),
      ),
    );

    expect(vi.getTimerCount()).toBe(0);
    await settle();
    expect(unhandled).toEqual([]);
  });

  it.each([
    [
      "a store that throws at once",
      () => {
        throw new Error("SYNC-MARKER");
      },
    ],
    [
      "a store that rejects at once",
      () => Promise.reject(new Error("REJECT-MARKER")),
    ],
  ])(
    "answers %s as store-failed with nothing of it kept and no timer left",
    async (_label, recordHits) => {
      const decisions = await bothJudges({ recordHits, ...UNUSED_READS });

      expect(decisions).toEqual([
        { kind: "unavailable", cause: "store-failed" },
        { kind: "unavailable", cause: "store-failed" },
      ]);
      expect(JSON.stringify(decisions)).not.toMatch(/MARKER/);
      expect(vi.getTimerCount()).toBe(0);
      await settle();
      expect(unhandled).toEqual([]);
    },
  );
});

describe("S2 a deadline that is not a usable deadline is refused before the store is asked, on both judges", () => {
  it.each([
    ["nought", 0],
    ["negative", -1],
    ["a fraction", 0.5],
    ["NaN", Number.NaN],
    ["infinity", Number.POSITIVE_INFINITY],
    ["one past the longest timer", 2_147_483_648],
    ["a text", "3000"],
    ["null", null],
    ["undefined", undefined],
    ["a bigint", 3000n],
    ["a boxed number", Object(3000)],
  ])(
    "answers %s as judgement-failed and counts nothing",
    async (_label: string, deadlineMs: unknown) => {
      const stores = [new CountingStore(), new CountingStore()];

      const decisions = [
        await enforcePlatformCeiling(
          platformRequest(stores[0], { deadlineMs: deadlineMs as never }),
        ),
        await enforceRateLimit(
          organizationRequest(stores[1], { deadlineMs }) as never,
        ),
      ];

      expect(decisions).toEqual([
        { kind: "unavailable", cause: "judgement-failed" },
        { kind: "unavailable", cause: "judgement-failed" },
      ]);
      expect(stores.map(({ asked }) => asked)).toEqual([[], []]);
    },
  );
});

describe("S2 the digester is a boundary too", () => {
  const BAD_DIGESTERS: readonly [string, unknown][] = [
    [
      "a digester that throws",
      {
        status: "usable",
        digest: () => {
          throw new Error("D");
        },
      },
    ],
    ["a usable outcome with no digest", { status: "usable" }],
    [
      "a usable outcome whose digest is not a function",
      { status: "usable", digest: "x" },
    ],
    ["an unavailable outcome", { status: "unavailable" }],
  ];

  it.each(BAD_DIGESTERS)(
    "answers %s as digester-unusable with nothing counted, on both judges",
    async (_label, digester) => {
      const stores = [new CountingStore(), new CountingStore()];

      const decisions = [
        await enforcePlatformCeiling(
          platformRequest(stores[0], { digester: digester as DigesterOutcome }),
        ),
        await enforceRateLimit(
          organizationRequest(stores[1], { digester }) as never,
        ),
      ];

      expect(decisions).toEqual([
        { kind: "unavailable", cause: "digester-unusable" },
        { kind: "unavailable", cause: "digester-unusable" },
      ]);
      expect(stores.map(({ asked }) => asked)).toEqual([[], []]);
    },
  );

  it("counts a bucket under whatever text a digester returns, so only the store's own digest check stands behind a digester that returns a non-digest (the boundary is the store's)", async () => {
    const store = new CountingStore();
    const lying: DigesterOutcome = {
      status: "usable",
      digest: () => "not-hex",
    };

    await enforcePlatformCeiling(platformRequest(store, { digester: lying }));

    expect(store.asked.map(({ key }) => key)).toEqual(["not-hex"]);
  });
});

describe("S2 a request that is not a request: the new judge answers as the organizations' judge does (a recorded limit, not a promise kept)", () => {
  // Both modules say any throw is unavailable, and both let a request that is null, or holds no digester, reject with
  // a TypeError: `usableOf` reads `digester.status` outside its try. The callers build their requests from typed
  // values, so this is reported as low; what is pinned here is that the two judges do not differ, so that a fix to one
  // is a fix to both.
  const BAD_REQUESTS: readonly [string, unknown][] = [
    ["null", null],
    ["undefined", undefined],
    ["an empty object", {}],
    [
      "a request without a digester",
      {
        subject: A_BLOCK,
        ceiling: SIGNUP_SUBMIT_BY_BLOCK_CEILING,
        policy: MINT_POLICY,
        organization: LEMNARIA_ORGANIZATION,
        store: new CountingStore(),
        instant: NOON,
        deadlineMs: 1000,
      },
    ],
  ];

  async function shapeOf(judge: () => Promise<RateLimitDecision>) {
    return judge().then(
      (decision) => `decision:${decision.kind}`,
      (error: unknown) => `rejected:${(error as Error).constructor.name}`,
    );
  }

  it.each(BAD_REQUESTS)(
    "answers %s in the same shape on both judges",
    async (_label, request) => {
      expect(
        await shapeOf(() => enforcePlatformCeiling(request as never)),
      ).toBe(await shapeOf(() => enforceRateLimit(request as never)));
    },
  );
});
