import { fc } from "@fast-check/vitest";
import type { OrganizationId } from "@lemnaria/persistence";
import { describe, expect, it } from "vitest";

import { readDigester } from "@/lib/server/digest/digest-secret";
import { keyedDigest } from "@/lib/server/digest/keyed-digest";
import {
  subjectOfAccountId,
  subjectOfNetworkBlock,
  subjectOfWriteCredentialHash,
  type BucketSubject,
} from "@/lib/server/rate-limit/bucket-subject";
import { chisinauDayOf } from "@/lib/server/rate-limit/chisinau-day";
import {
  enforceRateLimit,
  RATE_LIMIT_DEADLINE_MS,
  type RateLimitRequest,
} from "@/lib/server/rate-limit/enforce-rate-limit";
import {
  ALL_LIMIT_POLICIES,
  effectiveFigureOf,
  longestWaitSecondsOf,
  MINT_POLICY,
  type LimitPolicy,
} from "@/lib/server/rate-limit/limit-policy";
import { utcWindowOf } from "@/lib/server/rate-limit/utc-window";

import { CountingStore } from "../../../support/counting-store";
import { LEMNARIA_ORGANIZATION } from "../../../support/test-organizations";

const FAKE_SECRET =
  "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
const FAKE_KEY = Uint8Array.from({ length: 32 }, (_, i) => i);
const DIGESTER = readDigester({ DIGEST_SECRET: FAKE_SECRET });
const NOON = new Date("2026-07-15T12:00:00Z");
const SEED = 20_261_211;
const SHA256_HEX_LENGTH = 64;

const A_BLOCK = subjectOfNetworkBlock({
  kind: "ipv4-block",
  subject: "192.0.2",
});

const SUBJECTS: readonly BucketSubject[] = [
  A_BLOCK,
  subjectOfNetworkBlock({ kind: "ipv6-block", subject: "2001:0db8:0000:0042" }),
  subjectOfNetworkBlock({ kind: "shared", subject: "" }),
  subjectOfWriteCredentialHash("ab".repeat(32)),
  subjectOfAccountId("A".repeat(21)),
];

const organizationIds = fc
  .integer({ min: 1, max: 1_000_000 })
  .map((id) => id as OrganizationId);
const twoDistinctOrganizations = fc
  .tuple(organizationIds, organizationIds)
  .filter(([first, second]) => first !== second);
const policies = fc.constantFrom(...ALL_LIMIT_POLICIES);
const subjects = fc.constantFrom(...SUBJECTS);

function requestOf(
  overrides: Partial<RateLimitRequest> & { store: CountingStore },
): RateLimitRequest {
  return {
    organization: LEMNARIA_ORGANIZATION,
    subject: A_BLOCK,
    digester: DIGESTER,
    policy: MINT_POLICY,
    instant: NOON,
    deadlineMs: RATE_LIMIT_DEADLINE_MS,
    ...overrides,
  };
}

/** The key one hit is counted under: what the store was asked for, which is all a key is. */
async function keyOfHit(
  organization: OrganizationId,
  policy: LimitPolicy,
  subject: BucketSubject,
): Promise<string> {
  const store = new CountingStore();
  await enforceRateLimit(requestOf({ store, organization, policy, subject }));
  const [first] = store.asked;
  if (first === undefined) throw new Error("the store was not asked");
  return first.key;
}

describe("the bucket key digests the organization (T-1, key half)", () => {
  it("gives the same subject under the same policy two distinct keys in two distinct organizations", async () => {
    await fc.assert(
      fc.asyncProperty(
        twoDistinctOrganizations,
        policies,
        subjects,
        async ([first, second], policy, subject) => {
          const inFirst = await keyOfHit(first, policy, subject);
          const inSecond = await keyOfHit(second, policy, subject);

          expect(inFirst).not.toBe(inSecond);
        },
      ),
      { seed: SEED, numRuns: 150 },
    );
  });

  it("keeps one organization's key for the same fields, as the digest of exactly the fields, in the same 64-character shape", async () => {
    await fc.assert(
      fc.asyncProperty(
        organizationIds,
        policies,
        subjects,
        async (organization, policy, subject) => {
          const key = await keyOfHit(organization, policy, subject);

          expect(key).toBe(await keyOfHit(organization, policy, subject));
          expect(key).toBe(
            keyedDigest(FAKE_KEY, {
              purpose: "rate-limit-bucket",
              fields: {
                organizationId: String(organization),
                policyName: policy.name,
                subjectKind: subject.kind,
                subject: subject.subject,
              },
            }),
          );
          expect(key).toMatch(/^[0-9a-f]{64}$/);
          expect(key).toHaveLength(SHA256_HEX_LENGTH);
        },
      ),
      { seed: SEED, numRuns: 150 },
    );
  });

  it("still tells two policies and two subjects of one organization apart", async () => {
    await fc.assert(
      fc.asyncProperty(
        organizationIds,
        fc.tuple(policies, subjects),
        fc.tuple(policies, subjects),
        async (
          organization,
          [onePolicy, oneSubject],
          [other, otherSubject],
        ) => {
          fc.pre(onePolicy.name !== other.name || oneSubject !== otherSubject);

          expect(await keyOfHit(organization, onePolicy, oneSubject)).not.toBe(
            await keyOfHit(organization, other, otherSubject),
          );
        },
      ),
      { seed: SEED, numRuns: 150 },
    );
  });

  it.each([
    ["no organization", undefined],
    ["zero", 0],
    ["a negative", -1],
    ["a fraction", 1.5],
    ["text", "2"],
    ["not a number", Number.NaN],
    ["an unsafe integer", Number.MAX_SAFE_INTEGER + 1],
  ])(
    "counts nothing and is unavailable when the organization is %s, so no caller's omission shares a bucket",
    async (_label, organization) => {
      const store = new CountingStore();

      const decision = await enforceRateLimit(
        requestOf({
          store,
          organization: organization as unknown as OrganizationId,
        }),
      );

      expect(decision).toEqual({
        kind: "unavailable",
        cause: "judgement-failed",
      });
      expect(store.asked).toEqual([]);
    },
  );
});

describe("under organization 2 nothing about a limit changes (T-2)", () => {
  it.each(ALL_LIMIT_POLICIES.map((policy) => [policy.name, policy] as const))(
    "%s: its figure is its own, it allows the hit at the figure and refuses the next, in its own window",
    async (_name, policy) => {
      const figure = effectiveFigureOf(policy, LEMNARIA_ORGANIZATION);
      const subject = A_BLOCK;
      const atFigure = new CountingStore(figure - 1);
      const pastFigure = new CountingStore(figure);

      const allowed = await enforceRateLimit(
        requestOf({ store: atFigure, policy, subject }),
      );
      const refused = await enforceRateLimit(
        requestOf({ store: pastFigure, policy, subject }),
      );

      expect(figure).toBe(policy.figure);
      expect(allowed).toEqual({ kind: "allow" });
      expect(refused.kind).toBe("refuse");
      expect(atFigure.asked[0]?.window).toEqual(
        policy.window.kind === "chisinau-day"
          ? chisinauDayOf(NOON)
          : utcWindowOf(NOON, policy.window.minutes),
      );
      expect(refusalWait(refused)).toBeLessThanOrEqual(
        longestWaitSecondsOf(policy.window),
      );
    },
  );
});

function refusalWait(decision: { kind: string }): number {
  if (!("retryAfterSeconds" in decision)) throw new Error("not a refusal");
  return decision.retryAfterSeconds as number;
}
