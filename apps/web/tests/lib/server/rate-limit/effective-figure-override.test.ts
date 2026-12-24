import type { OrganizationId } from "@lemnaria/persistence";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { readDigester } from "@/lib/server/digest/digest-secret";
import { subjectOfNetworkBlock } from "@/lib/server/rate-limit/bucket-subject";
import {
  enforceRateLimit,
  RATE_LIMIT_DEADLINE_MS,
  type RateLimitDecision,
} from "@/lib/server/rate-limit/enforce-rate-limit";
import {
  MINT_POLICY,
  READ_POLICY,
  type LimitPolicy,
} from "@/lib/server/rate-limit/limit-policy";

import { CountingStore } from "../../../support/counting-store";
import {
  ACME_ORGANIZATION,
  BETA_ORGANIZATION,
} from "../../../support/test-organizations";

/** What the double answers: for one organization and one policy, a figure. Everything else is asked of the real seam. */
const doubleAnswers = vi.hoisted(() => ({
  organization: undefined as number | undefined,
  policyName: undefined as string | undefined,
  figure: 0,
}));

vi.mock("@/lib/server/rate-limit/limit-policy", async (importOriginal) => {
  const original =
    await importOriginal<
      typeof import("@/lib/server/rate-limit/limit-policy")
    >();
  return {
    ...original,
    effectiveFigureOf: (policy: LimitPolicy, organization: OrganizationId) =>
      organization === doubleAnswers.organization &&
      policy.name === doubleAnswers.policyName
        ? doubleAnswers.figure
        : original.effectiveFigureOf(policy, organization),
  };
});

const FAKE_SECRET =
  "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
const DIGESTER = readDigester({ DIGEST_SECRET: FAKE_SECRET });
const BLOCK = subjectOfNetworkBlock({ kind: "ipv4-block", subject: "192.0.2" });
const NOON = new Date("2026-07-15T12:00:00Z");
const DOUBLE_FIGURE = 3;

beforeEach(() => {
  doubleAnswers.organization = ACME_ORGANIZATION;
  doubleAnswers.policyName = MINT_POLICY.name;
  doubleAnswers.figure = DOUBLE_FIGURE;
});

function hitsOf(
  store: CountingStore,
  organization: OrganizationId,
  policy: LimitPolicy,
): () => Promise<RateLimitDecision> {
  return () =>
    enforceRateLimit({
      organization,
      subject: BLOCK,
      digester: DIGESTER,
      policy,
      store,
      instant: NOON,
      deadlineMs: RATE_LIMIT_DEADLINE_MS,
    });
}

async function kindsOfHits(
  hit: () => Promise<RateLimitDecision>,
  count: number,
): Promise<string[]> {
  const kinds: string[] = [];
  for (let made = 0; made < count; made += 1) {
    kinds.push((await hit()).kind);
  }
  return kinds;
}

describe("a figure answered for one organization's one policy (T-3, the double)", () => {
  it("refuses A's mint at hit F + 1 and allows the hits up to F", async () => {
    const store = new CountingStore();

    const kinds = await kindsOfHits(
      hitsOf(store, ACME_ORGANIZATION, MINT_POLICY),
      DOUBLE_FIGURE + 1,
    );

    expect(kinds).toEqual(["allow", "allow", "allow", "refuse"]);
  });

  it("keeps B's mint at the default, so B's hit F + 1 is still allowed", async () => {
    const store = new CountingStore();

    const kinds = await kindsOfHits(
      hitsOf(store, BETA_ORGANIZATION, MINT_POLICY),
      DOUBLE_FIGURE + 1,
    );

    expect(kinds).toEqual(["allow", "allow", "allow", "allow"]);
    expect(DOUBLE_FIGURE + 1).toBeLessThan(MINT_POLICY.figure);
  });

  it("keeps A's other policy at the default, so A's read at hit F + 1 is still allowed", async () => {
    const store = new CountingStore();

    const kinds = await kindsOfHits(
      hitsOf(store, ACME_ORGANIZATION, READ_POLICY),
      DOUBLE_FIGURE + 1,
    );

    expect(kinds).toEqual(["allow", "allow", "allow", "allow"]);
    expect(DOUBLE_FIGURE + 1).toBeLessThan(READ_POLICY.figure);
  });

  it("holds A's override apart from B's counting: B's hits never spend A's figure", async () => {
    const store = new CountingStore();
    const asB = hitsOf(store, BETA_ORGANIZATION, MINT_POLICY);
    const asA = hitsOf(store, ACME_ORGANIZATION, MINT_POLICY);

    await kindsOfHits(asB, DOUBLE_FIGURE + 1);
    const kinds = await kindsOfHits(asA, DOUBLE_FIGURE + 1);

    expect(kinds).toEqual(["allow", "allow", "allow", "refuse"]);
  });
});
