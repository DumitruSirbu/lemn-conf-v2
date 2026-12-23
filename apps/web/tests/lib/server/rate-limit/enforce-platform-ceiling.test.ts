import { fc } from "@fast-check/vitest";
import {
  FakePlatformRateLimitStore,
  FakeRateLimitStore,
  FakeRateLimitTables,
  type OrganizationId,
  type RateLimitStore,
} from "@lemnaria/persistence";
import { countedFormOfAddress } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  readDigester,
  type DigesterOutcome,
} from "@/lib/server/digest/digest-secret";
import {
  subjectOfAddress,
  subjectOfNetworkBlock,
  subjectOfWholePlatform,
  type BucketSubject,
} from "@/lib/server/rate-limit/bucket-subject";
import { chisinauDayOf } from "@/lib/server/rate-limit/chisinau-day";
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
  DIRECTORY_MISS_BY_BLOCK_CEILING,
  E2E_MAIL_SENT_CEILING,
  MAIL_SENT_CEILING,
  MINT_POLICY,
  PLATFORM_CEILINGS,
  READ_POLICY,
  SIGNUP_AVAILABILITY_BY_BLOCK_CEILING,
  SIGNUP_PAGE_BY_BLOCK_CEILING,
  SIGNUP_SUBMIT_BY_ADDRESS_CEILING,
  SIGNUP_SUBMIT_BY_BLOCK_CEILING,
  SIGNUP_VERIFY_BY_BLOCK_CEILING,
  type PlatformCeiling,
} from "@/lib/server/rate-limit/limit-policy";
import { utcWindowOf } from "@/lib/server/rate-limit/utc-window";

import { CountingStore } from "../../../support/counting-store";
import {
  ACME_ORGANIZATION,
  BETA_ORGANIZATION,
  LEMNARIA_ORGANIZATION,
} from "../../../support/test-organizations";
import { readSource } from "../server-source-support";

const FAKE_SECRET =
  "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
const DIGESTER = readDigester({ DIGEST_SECRET: FAKE_SECRET });
const NOON = new Date("2026-07-15T12:00:00Z");
const HOUR_SECONDS = 3600;
const SEED = 20_261_223;

const A_BLOCK = subjectOfNetworkBlock({
  kind: "ipv4-block",
  subject: "192.0.2",
});
const ANOTHER_BLOCK = subjectOfNetworkBlock({
  kind: "ipv4-block",
  subject: "198.51.100",
});
const UNAVAILABLE = (cause: string): RateLimitDecision =>
  ({ kind: "unavailable", cause }) as RateLimitDecision;

function requestOf(
  overrides: Partial<PlatformCeilingRequest> = {},
): PlatformCeilingRequest {
  return {
    subject: A_BLOCK,
    digester: DIGESTER,
    ceiling: SIGNUP_SUBMIT_BY_BLOCK_CEILING,
    store: new CountingStore(),
    instant: NOON,
    deadlineMs: RATE_LIMIT_DEADLINE_MS,
    ...overrides,
  };
}

/** The decisions of `times` hits on one bucket, one after another. */
async function decisionsOf(
  times: number,
  request: PlatformCeilingRequest,
): Promise<RateLimitDecision[]> {
  const decisions: RateLimitDecision[] = [];
  for (let hit = 0; hit < times; hit += 1) {
    decisions.push(await enforcePlatformCeiling(request));
  }
  return decisions;
}

function kindsOf(decisions: readonly RateLimitDecision[]): string[] {
  return decisions.map(({ kind }) => kind);
}

describe("enforcePlatformCeiling: the sixth sign-up from one network and the fourth for one address (W3-3)", () => {
  it("allows five submissions in a Chisinau day for a block and refuses the sixth, waiting until the day ends", async () => {
    const request = requestOf({ store: new FakePlatformRateLimitStore() });

    const decisions = await decisionsOf(6, request);

    expect(kindsOf(decisions)).toEqual([
      "allow",
      "allow",
      "allow",
      "allow",
      "allow",
      "refuse",
    ]);
    const day = chisinauDayOf(NOON);
    expect(decisions[5]).toEqual({
      kind: "refuse",
      retryAfterSeconds: Math.ceil(
        (day.endsAt.getTime() - NOON.getTime()) / 1000,
      ),
    });
  });

  it("counts another block apart, so a refused block does not refuse a neighbour", async () => {
    const store = new FakePlatformRateLimitStore();
    await decisionsOf(6, requestOf({ store }));

    expect(
      await enforcePlatformCeiling(
        requestOf({ store, subject: ANOTHER_BLOCK }),
      ),
    ).toEqual({ kind: "allow" });
  });

  it("allows three submissions for an address and refuses the fourth, whatever case the address was written in", async () => {
    const store = new FakePlatformRateLimitStore();
    const written = ["A@x.md", "a@x.md", "A@X.MD", "a@x.md"];
    const decisions: RateLimitDecision[] = [];

    for (const address of written) {
      decisions.push(
        await enforcePlatformCeiling(
          requestOf({
            store,
            ceiling: SIGNUP_SUBMIT_BY_ADDRESS_CEILING,
            subject: subjectOfAddress(countedFormOfAddress(address)),
          }),
        ),
      );
    }

    expect(kindsOf(decisions)).toEqual(["allow", "allow", "allow", "refuse"]);
  });

  it.each([
    ["availability checks", SIGNUP_AVAILABILITY_BY_BLOCK_CEILING, 60],
    ["verifications", SIGNUP_VERIFY_BY_BLOCK_CEILING, 20],
    ["sign-up pages", SIGNUP_PAGE_BY_BLOCK_CEILING, 300],
    ["directory misses", DIRECTORY_MISS_BY_BLOCK_CEILING, 60],
  ])(
    "allows the figure's worth of %s in an hour and refuses the next, waiting until the hour ends",
    async (_label, ceiling, figure) => {
      const request = requestOf({
        ceiling,
        store: new FakePlatformRateLimitStore(),
      });

      const decisions = await decisionsOf(figure + 1, request);

      expect(kindsOf(decisions.slice(0, figure))).not.toContain("refuse");
      const hour = utcWindowOf(NOON, 60);
      expect(decisions[figure]).toEqual({
        kind: "refuse",
        retryAfterSeconds: (hour.endsAt.getTime() - NOON.getTime()) / 1000,
      });
      expect(HOUR_SECONDS).toBeGreaterThanOrEqual(
        (decisions[figure] as { retryAfterSeconds: number }).retryAfterSeconds,
      );
    },
  );

  it("starts a new count in the next window", async () => {
    const store = new FakePlatformRateLimitStore();
    await decisionsOf(6, requestOf({ store }));
    const nextDay = new Date(NOON.getTime() + 24 * 3_600_000);

    expect(
      await enforcePlatformCeiling(requestOf({ store, instant: nextDay })),
    ).toEqual({ kind: "allow" });
  });
});

describe("enforcePlatformCeiling: one mail bucket for the whole platform (W3-4's count)", () => {
  it("allows 400 mails in a UTC day and refuses the 401st, however the mails were sent", async () => {
    const store = new FakePlatformRateLimitStore();
    const request = requestOf({
      store,
      ceiling: MAIL_SENT_CEILING,
      subject: subjectOfWholePlatform(),
    });

    const decisions = await decisionsOf(401, request);

    expect(kindsOf(decisions.slice(0, 400))).not.toContain("refuse");
    expect(decisions[400]?.kind).toBe("refuse");
  });

  it("allows the 401st under the e2e twin, whose figure is far above a whole run", async () => {
    const request = requestOf({
      store: new FakePlatformRateLimitStore(),
      ceiling: E2E_MAIL_SENT_CEILING,
      subject: subjectOfWholePlatform(),
    });

    expect(kindsOf(await decisionsOf(401, request)).at(-1)).toBe("allow");
  });
});

describe("enforcePlatformCeiling counts beside each organization's own bucket and never in it (W3-2, the property on fakes)", () => {
  const ORGANIZATIONS: readonly OrganizationId[] = [
    LEMNARIA_ORGANIZATION,
    ACME_ORGANIZATION,
    BETA_ORGANIZATION,
  ];
  const CEILING = SIGNUP_AVAILABILITY_BY_BLOCK_CEILING;
  const HOUR = utcWindowOf(NOON, 60);

  it("holds the sum of every organization's hits from one network in the platform bucket, and each organization's own hits in its own", async () => {
    const hitsByOrganization = fc.array(
      fc.constantFrom(...ORGANIZATIONS.keys()),
      { minLength: 1, maxLength: 30 },
    );

    await fc.assert(
      fc.asyncProperty(hitsByOrganization, async (hits) => {
        const platform = new FakePlatformRateLimitStore();
        const tables = new FakeRateLimitTables();
        const members = ORGANIZATIONS.map((organization) => ({
          organization,
          store: new FakeRateLimitStore(organization, tables),
        }));
        for (const index of hits) {
          const member = members[index];
          if (member === undefined) throw new Error("no such organization");
          await enforceRateLimit({
            organization: member.organization,
            subject: A_BLOCK,
            digester: DIGESTER,
            policy: READ_POLICY,
            store: member.store,
            instant: NOON,
            deadlineMs: RATE_LIMIT_DEADLINE_MS,
          });
          await enforcePlatformCeiling(
            requestOf({ store: platform, ceiling: CEILING }),
          );
        }

        const platformCount = (await platform.totalsOfWindow(HOUR, 0))
          .largestCount;
        const ownCounts = await Promise.all(
          members.map(
            async ({ store }) =>
              (await store.totalsOfWindow(HOUR, 0)).largestCount,
          ),
        );
        expect(platformCount).toBe(hits.length);
        expect(ownCounts).toEqual(
          ORGANIZATIONS.map(
            (_organization, index) =>
              hits.filter((hit) => hit === index).length,
          ),
        );
      }),
      { seed: SEED, numRuns: 100 },
    );
  });

  it("counts organizations 3 and 4's hits from one network as one platform bucket of their sum", async () => {
    const platform = new FakePlatformRateLimitStore();
    const tables = new FakeRateLimitTables();
    const [third, fourth] = [ACME_ORGANIZATION, BETA_ORGANIZATION].map(
      (organization) => new FakeRateLimitStore(organization, tables),
    ) as [FakeRateLimitStore, FakeRateLimitStore];
    for (const [organization, store, times] of [
      [ACME_ORGANIZATION, third, 3],
      [BETA_ORGANIZATION, fourth, 2],
    ] as const) {
      for (let hit = 0; hit < times; hit += 1) {
        await enforceRateLimit({
          organization,
          subject: A_BLOCK,
          digester: DIGESTER,
          policy: READ_POLICY,
          store,
          instant: NOON,
          deadlineMs: RATE_LIMIT_DEADLINE_MS,
        });
        await enforcePlatformCeiling(
          requestOf({ store: platform, ceiling: CEILING }),
        );
      }
    }

    expect((await platform.totalsOfWindow(HOUR, 0)).largestCount).toBe(5);
    expect((await third.totalsOfWindow(HOUR, 0)).largestCount).toBe(3);
    expect((await fourth.totalsOfWindow(HOUR, 0)).largestCount).toBe(2);
  });
});

describe("enforcePlatformCeiling: what is not a ceiling's, a policy's or a made subject is not counted (W3-8)", () => {
  it("answers judgement-failed for a ceiling handed to enforceRateLimit, and counts nothing", async () => {
    const store = new CountingStore();

    const decision = await enforceRateLimit({
      organization: LEMNARIA_ORGANIZATION,
      subject: A_BLOCK,
      digester: DIGESTER,
      policy: SIGNUP_SUBMIT_BY_BLOCK_CEILING as never,
      store,
      instant: NOON,
      deadlineMs: RATE_LIMIT_DEADLINE_MS,
    });

    expect(decision).toEqual(UNAVAILABLE("judgement-failed"));
    expect(store.asked).toEqual([]);
  });

  it("answers judgement-failed for a policy handed to enforcePlatformCeiling, and counts nothing", async () => {
    const store = new CountingStore();

    const decision = await enforcePlatformCeiling(
      requestOf({ store, ceiling: MINT_POLICY as never }),
    );

    expect(decision).toEqual(UNAVAILABLE("judgement-failed"));
    expect(store.asked).toEqual([]);
  });

  it.each([
    ["a copy of a ceiling with its name and figure", { ...MAIL_SENT_CEILING }],
    ["no ceiling", undefined],
    ["a ceiling's name", MAIL_SENT_CEILING.name],
  ])(
    "answers judgement-failed for %s, counting nothing",
    async (_label, ceiling) => {
      const store = new CountingStore();

      const decision = await enforcePlatformCeiling(
        requestOf({
          store,
          ceiling: ceiling as never,
          subject: subjectOfWholePlatform(),
        }),
      );

      expect(decision).toEqual(UNAVAILABLE("judgement-failed"));
      expect(store.asked).toEqual([]);
    },
  );

  it.each([
    ["a look-alike object", { kind: "ipv4-block", subject: "192.0.2" }],
    ["a copy of a made subject", { ...A_BLOCK }],
    ["no subject", undefined],
  ])(
    "answers judgement-failed for %s as the subject, counting nothing",
    async (_label, subject) => {
      const store = new CountingStore();

      const decision = await enforcePlatformCeiling(
        requestOf({ store, subject: subject as never }),
      );

      expect(decision).toEqual(UNAVAILABLE("judgement-failed"));
      expect(store.asked).toEqual([]);
    },
  );

  it.each(
    PLATFORM_CEILINGS.flatMap((ceiling) =>
      (
        [
          ["a network block", A_BLOCK],
          [
            "the shared block",
            subjectOfNetworkBlock({ kind: "shared", subject: "" }),
          ],
          ["an address", subjectOfAddress("a@x.md")],
          ["the whole platform", subjectOfWholePlatform()],
        ] as const
      )
        .filter(([, subject]) => !isOfCeiling(ceiling, subject))
        .map(
          ([label, subject]) =>
            [ceiling.name, label, ceiling, subject] as const,
        ),
    ),
  )(
    "answers judgement-failed for %s counted under %s, which it does not count",
    async (_name, _label, ceiling, subject) => {
      const store = new CountingStore();

      const decision = await enforcePlatformCeiling(
        requestOf({ store, ceiling, subject }),
      );

      expect(decision).toEqual(UNAVAILABLE("judgement-failed"));
      expect(store.asked).toEqual([]);
    },
  );

  it.each([
    ["nought", 0],
    ["a negative", -1],
    ["a fraction", 2.5],
    ["not a number", Number.NaN],
    ["longer than a timer can wait", 2_147_483_648],
  ])(
    "answers a deadline of %s as judgement-failed without a call to the store",
    async (_label, deadlineMs) => {
      const store = new CountingStore();

      const decision = await enforcePlatformCeiling(
        requestOf({ store, deadlineMs }),
      );

      expect(decision).toEqual(UNAVAILABLE("judgement-failed"));
      expect(store.asked).toEqual([]);
    },
  );

  it("answers an unusable digester as digester-unusable, without a call to the store", async () => {
    const store = new CountingStore();
    const unusable: DigesterOutcome = readDigester({});

    expect(
      await enforcePlatformCeiling(requestOf({ store, digester: unusable })),
    ).toEqual(UNAVAILABLE("digester-unusable"));
    expect(store.asked).toEqual([]);
  });

  it("answers a digester that throws as digester-unusable, keeping nothing of the throw", async () => {
    const store = new CountingStore();
    const throwing: DigesterOutcome = {
      status: "usable",
      digest: () => {
        throw new Error("DIGESTER-MARKER-9917");
      },
    };

    const decision = await enforcePlatformCeiling(
      requestOf({ store, digester: throwing }),
    );

    expect(decision).toEqual(UNAVAILABLE("digester-unusable"));
    expect(JSON.stringify(decision)).not.toContain("MARKER");
    expect(store.asked).toEqual([]);
  });
});

describe("enforcePlatformCeiling: a store that cannot answer is unavailable", () => {
  const UNUSED_READS = {
    pruneExpired: () => Promise.resolve(0),
    totalsOfWindow: () =>
      Promise.resolve({ buckets: 0, aboveFigure: 0, largestCount: 0 }),
  };

  it("answers a rejected store as store-failed and a store that throws at once the same", async () => {
    const rejecting: RateLimitStore = {
      recordHits: () => Promise.reject(new Error("STORE-MARKER-7741")),
      ...UNUSED_READS,
    };
    const throwing: RateLimitStore = {
      recordHits: () => {
        throw new Error("STORE-MARKER-7741");
      },
      ...UNUSED_READS,
    };

    const decisions = [
      await enforcePlatformCeiling(requestOf({ store: rejecting })),
      await enforcePlatformCeiling(requestOf({ store: throwing })),
    ];

    expect(decisions).toEqual([
      UNAVAILABLE("store-failed"),
      UNAVAILABLE("store-failed"),
    ]);
    expect(JSON.stringify(decisions)).not.toContain("MARKER");
  });

  it.each([[[0]], [[1.5]], [[-1]], [[]], [["2"]]])(
    "answers the count %j as store-failed",
    async (counts) => {
      const store: RateLimitStore = {
        recordHits: () => Promise.resolve(counts as readonly number[]),
        ...UNUSED_READS,
      };

      expect(await enforcePlatformCeiling(requestOf({ store }))).toEqual(
        UNAVAILABLE("store-failed"),
      );
    },
  );

  describe("that never answers", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("answers deadline-passed at the deadline and not a millisecond before", async () => {
      const store: RateLimitStore = {
        recordHits: () => new Promise<readonly number[]>(() => undefined),
        ...UNUSED_READS,
      };
      let decision: RateLimitDecision | undefined;
      const pending = enforcePlatformCeiling(
        requestOf({ store, deadlineMs: 1000 }),
      ).then((value) => {
        decision = value;
      });

      await vi.advanceTimersByTimeAsync(999);
      expect(decision).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      await pending;

      expect(decision).toEqual(UNAVAILABLE("deadline-passed"));
    });
  });
});

describe("enforcePlatformCeiling's key holds no organization", () => {
  it("asks the store for one bucket whose key is the platform digest of the ceiling's name and the subject, and no other", async () => {
    const store = new CountingStore();
    if (DIGESTER.status !== "usable") throw new Error("digester unusable");

    await enforcePlatformCeiling(requestOf({ store }));

    expect(store.asked.map(({ key }) => key)).toEqual([
      DIGESTER.digest({
        purpose: "platform-rate-limit-bucket",
        fields: {
          policyName: SIGNUP_SUBMIT_BY_BLOCK_CEILING.name,
          subjectKind: "ipv4-block",
          subject: "192.0.2",
        },
      }),
    ]);
  });

  it("gives one ceiling the same key whichever organization's request led to the hit, and two ceilings two keys", async () => {
    const store = new CountingStore();

    await enforcePlatformCeiling(requestOf({ store }));
    await enforcePlatformCeiling(requestOf({ store }));
    await enforcePlatformCeiling(
      requestOf({ store, ceiling: SIGNUP_VERIFY_BY_BLOCK_CEILING }),
    );

    const [first, second, third] = store.asked.map(({ key }) => key);
    expect(first).toBe(second);
    expect(third).not.toBe(first);
  });

  it("is not the key an organization's own bucket takes, so the two never share a row", async () => {
    const platformStore = new CountingStore();
    const organizationStore = new CountingStore();

    await enforcePlatformCeiling(requestOf({ store: platformStore }));
    await enforceRateLimit({
      organization: LEMNARIA_ORGANIZATION,
      subject: A_BLOCK,
      digester: DIGESTER,
      policy: MINT_POLICY,
      store: organizationStore,
      instant: NOON,
      deadlineMs: RATE_LIMIT_DEADLINE_MS,
    });

    expect(platformStore.asked[0]?.key).not.toBe(
      organizationStore.asked[0]?.key,
    );
  });
});

describe("enforce-platform-ceiling.ts, read as source", () => {
  const code = readSource(
    "lib/server/rate-limit/enforce-platform-ceiling.ts",
  ).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");

  it("reads source: reads the figure through the ceiling's own reader and no policy's, and names no organization in its code", () => {
    expect(code).toContain("platformCeilingFigureOf(");
    expect(code).not.toMatch(/effectiveFigureOf|isOwnPolicy|organization/i);
    expect(code).not.toMatch(/\.figure\b|_FIGURE\b/);
  });
});

function isOfCeiling(
  ceiling: PlatformCeiling,
  subject: BucketSubject,
): boolean {
  const kindsByCeiling = {
    "network-block": ["ipv4-block", "ipv6-block", "shared"],
    address: ["address"],
    "whole-platform": ["whole-platform"],
  } as const;
  return (kindsByCeiling[ceiling.countedPer] as readonly string[]).includes(
    subject.kind,
  );
}
