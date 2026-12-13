import { fc } from "@fast-check/vitest";
import type { OrganizationId } from "@lemnaria/persistence";
import { describe, expect, expectTypeOf, it } from "vitest";

import {
  ALL_LIMIT_POLICIES,
  choosePolicy,
  E2E_RATE_LIMIT_POLICY_FLAG,
  effectiveFigureOf,
  isE2eTwin,
  MINT_POLICY,
  type LimitPolicy,
  type WindowRule,
} from "@/lib/server/rate-limit/limit-policy";

import {
  ACME_ORGANIZATION,
  LEMNARIA_ORGANIZATION,
} from "../../../support/test-organizations";

const SEED = 20_261_212;

describe("the effective-limit seam, default only (T-3)", () => {
  it("answers the policy's own figure for every organization and every policy", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.constantFrom(...ALL_LIMIT_POLICIES),
        (organization, policy) => {
          expect(
            effectiveFigureOf(policy, organization as OrganizationId),
          ).toBe(policy.figure);
        },
      ),
      { seed: SEED, numRuns: 300 },
    );
  });

  it("answers an e2e twin's figure when the policy was chosen under the flag, which is decided before the seam is asked", () => {
    const twins = ALL_LIMIT_POLICIES.filter(isE2eTwin);
    const chosen = choosePolicy({ [E2E_RATE_LIMIT_POLICY_FLAG]: "1" }, "mint");

    if (chosen.status !== "chosen") throw new Error("expected a policy");
    expect(twins.length).toBeGreaterThan(0);
    expect(isE2eTwin(chosen.policy)).toBe(true);
    expect(effectiveFigureOf(chosen.policy, LEMNARIA_ORGANIZATION)).toBe(
      chosen.policy.figure,
    );
    expect(effectiveFigureOf(chosen.policy, ACME_ORGANIZATION)).not.toBe(
      MINT_POLICY.figure,
    );
  });
});

describe("the seam's types (checked by `tsc`, which the typecheck gate runs; vitest only runs the lines)", () => {
  it("answers a number, which names no window, and takes an organization id and not a bare number", () => {
    expectTypeOf(effectiveFigureOf).returns.toEqualTypeOf<number>();
    expectTypeOf(effectiveFigureOf).parameter(0).toEqualTypeOf<LimitPolicy>();

    // @ts-expect-error a figure is not a window rule: another window is another policy, not an override
    const asWindow: WindowRule = effectiveFigureOf(
      MINT_POLICY,
      LEMNARIA_ORGANIZATION,
    );
    // @ts-expect-error a bare number is not an organization id
    effectiveFigureOf(MINT_POLICY, 2);

    expect(asWindow).toBe(MINT_POLICY.figure);
  });
});
