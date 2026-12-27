import { describe, expect, it } from "vitest";

import * as limitPolicyModule from "@/lib/server/rate-limit/limit-policy";

import {
  ALL_LIMIT_POLICIES,
  choosePlatformCeiling,
  choosePolicy,
  DIRECTORY_MISS_BY_BLOCK_CEILING,
  E2E_MAIL_SENT_CEILING,
  E2E_PLATFORM_MAIL_PER_DAY_FIGURE,
  E2E_RATE_LIMIT_POLICY_FLAG,
  isOwnCeiling,
  isOwnPolicy,
  MAIL_SENT_CEILING,
  MINT_POLICY,
  PLATFORM_CEILINGS,
  platformCeilingFigureOf,
  PLATFORM_MAIL_PER_DAY_FIGURE,
  SIGNUP_AVAILABILITY_BY_BLOCK_CEILING,
  SIGNUP_PAGE_BY_BLOCK_CEILING,
  SIGNUP_SUBMIT_BY_ADDRESS_CEILING,
  SIGNUP_SUBMIT_BY_PLATFORM_CEILING,
  SIGNUP_SUBMIT_BY_BLOCK_CEILING,
  SIGNUP_VERIFY_BY_BLOCK_CEILING,
  type PlatformCeiling,
  type PlatformCeilingPurpose,
} from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

const E2E_ON = { [E2E_RATE_LIMIT_POLICY_FLAG]: "1" };

/** M23 W3 plan section 4.1: the ceiling, what it counts, its window and its figure. The figures are recommendations the
 *  owner has not ruled on, so a change of one is a change of this table and of the constant, and of nothing else. */
const FIGURES: readonly [PlatformCeiling, string, string, number][] = [
  [SIGNUP_SUBMIT_BY_BLOCK_CEILING, "network-block", "chisinau-day", 5],
  [SIGNUP_SUBMIT_BY_ADDRESS_CEILING, "address", "chisinau-day", 3],
  [SIGNUP_SUBMIT_BY_PLATFORM_CEILING, "whole-platform", "1440 minutes", 100],
  [SIGNUP_AVAILABILITY_BY_BLOCK_CEILING, "network-block", "60 minutes", 60],
  [SIGNUP_VERIFY_BY_BLOCK_CEILING, "network-block", "60 minutes", 20],
  [SIGNUP_PAGE_BY_BLOCK_CEILING, "network-block", "60 minutes", 300],
  [DIRECTORY_MISS_BY_BLOCK_CEILING, "network-block", "60 minutes", 60],
  [MAIL_SENT_CEILING, "whole-platform", "1440 minutes", 400],
  [E2E_MAIL_SENT_CEILING, "whole-platform", "1440 minutes", 10_000],
];

function windowLabelOf(ceiling: PlatformCeiling): string {
  return ceiling.window.kind === "chisinau-day"
    ? "chisinau-day"
    : `${String(ceiling.window.minutes)} minutes`;
}

describe("the platform ceilings' figures, their subjects and their windows (plan section 4.1)", () => {
  it.each(FIGURES)(
    "%j counts per %s over %s with the figure %s",
    (ceiling, countedPer, window, figure) => {
      expect(ceiling.countedPer).toBe(countedPer);
      expect(windowLabelOf(ceiling)).toBe(window);
      expect(platformCeilingFigureOf(ceiling)).toBe(figure);
    },
  );

  it("names every ceiling with its window, so a window of another length is another name", () => {
    expect(PLATFORM_CEILINGS.map(({ name }) => name).sort()).toEqual(
      [
        "platform-directory-miss-by-block-per-60-utc-minutes",
        "platform-mail-sent-e2e-per-1440-utc-minutes",
        "platform-mail-sent-per-1440-utc-minutes",
        "platform-signup-availability-by-block-per-60-utc-minutes",
        "platform-signup-page-by-block-per-60-utc-minutes",
        "platform-signup-submit-by-address-per-chisinau-day",
        "platform-signup-submit-by-block-per-chisinau-day",
        "platform-signup-submit-by-platform-per-1440-utc-minutes",
        "platform-signup-verify-by-block-per-60-utc-minutes",
      ].sort(),
    );
  });

  it("has the mail figure below the sender's own limit of about 500 recipients a day, and the e2e twin far above a run", () => {
    expect(PLATFORM_MAIL_PER_DAY_FIGURE).toBeLessThan(500);
    expect(E2E_PLATFORM_MAIL_PER_DAY_FIGURE).toBeGreaterThan(
      PLATFORM_MAIL_PER_DAY_FIGURE,
    );
  });

  it("freezes each ceiling and the set, so no caller can move a figure", () => {
    expect(Object.isFrozen(PLATFORM_CEILINGS)).toBe(true);
    for (const ceiling of PLATFORM_CEILINGS) {
      expect(Object.isFrozen(ceiling)).toBe(true);
    }
  });

  it("holds each ceiling once, with a figure that is a whole number of at least one", () => {
    expect(new Set(PLATFORM_CEILINGS).size).toBe(PLATFORM_CEILINGS.length);
    for (const ceiling of PLATFORM_CEILINGS) {
      expect(Number.isInteger(ceiling.figure) && ceiling.figure >= 1).toBe(
        true,
      );
    }
  });
});

describe("the ceilings and the policies are two closed sets that never stand in for each other (D4)", () => {
  it("answers true for each of its own ceilings and false for every policy", () => {
    for (const ceiling of PLATFORM_CEILINGS) {
      expect(isOwnCeiling(ceiling)).toBe(true);
    }
    for (const policy of ALL_LIMIT_POLICIES) {
      expect(isOwnCeiling(policy)).toBe(false);
    }
  });

  it("lists every ceiling the module exports, and exports every ceiling it lists", () => {
    const exported = (Object.values(limitPolicyModule) as unknown[]).filter(
      (value): value is PlatformCeiling =>
        typeof value === "object" &&
        value !== null &&
        (value as { scope?: unknown }).scope === "platform",
    );

    expect(new Set(exported)).toEqual(new Set(PLATFORM_CEILINGS));
    expect(exported).toHaveLength(PLATFORM_CEILINGS.length);
  });

  it("answers false for every ceiling as a policy", () => {
    for (const ceiling of PLATFORM_CEILINGS) {
      expect(isOwnPolicy(ceiling)).toBe(false);
    }
  });

  it("answers false for a copy of a ceiling with the same name and figure, and for what is no ceiling", () => {
    expect(isOwnCeiling({ ...MAIL_SENT_CEILING })).toBe(false);
    expect(isOwnCeiling(undefined)).toBe(false);
    expect(isOwnCeiling("platform-mail-sent-per-1440-utc-minutes")).toBe(false);
    expect(isOwnPolicy({ ...MINT_POLICY })).toBe(false);
  });

  it("shares no name between a ceiling and a policy, so no key can read as the other's", () => {
    const policyNames = new Set(ALL_LIMIT_POLICIES.map(({ name }) => name));

    expect(
      PLATFORM_CEILINGS.filter(({ name }) => policyNames.has(name)),
    ).toEqual([]);
  });

  it("keeps a policy from being a ceiling at compile time as well as at run time", () => {
    // @ts-expect-error a `LimitPolicy` has no `scope` and no subject to count
    const asCeiling: PlatformCeiling = MINT_POLICY;
    // @ts-expect-error a `PlatformCeiling` is not a `LimitPolicy`, so `enforceRateLimit` cannot be handed one
    const asPolicy: import("@/lib/server/rate-limit/limit-policy").LimitPolicy =
      MAIL_SENT_CEILING;

    expect([asCeiling, asPolicy]).toHaveLength(2);
  });
});

describe("choosePlatformCeiling: the e2e twin is chosen as the mint's is (D5)", () => {
  const PURPOSES: readonly PlatformCeilingPurpose[] = [
    "signup-submit-by-block",
    "signup-submit-by-address",
    "signup-submit-by-platform",
    "signup-availability-by-block",
    "signup-verify-by-block",
    "signup-page-by-block",
    "directory-miss-by-block",
    "mail-sent",
  ];

  it("chooses the production ceiling of every purpose when no flag is set", () => {
    const chosen = PURPOSES.map((purpose) =>
      choosePlatformCeiling({}, purpose),
    );

    expect(chosen.every(({ status }) => status === "chosen")).toBe(true);
    expect(
      chosen.map((choice) =>
        choice.status === "chosen" ? choice.ceiling.name : "none",
      ),
    ).toEqual([
      SIGNUP_SUBMIT_BY_BLOCK_CEILING.name,
      SIGNUP_SUBMIT_BY_ADDRESS_CEILING.name,
      SIGNUP_SUBMIT_BY_PLATFORM_CEILING.name,
      SIGNUP_AVAILABILITY_BY_BLOCK_CEILING.name,
      SIGNUP_VERIFY_BY_BLOCK_CEILING.name,
      SIGNUP_PAGE_BY_BLOCK_CEILING.name,
      DIRECTORY_MISS_BY_BLOCK_CEILING.name,
      MAIL_SENT_CEILING.name,
    ]);
  });

  it("chooses the mail ceiling's twin under the flag, and the same ceiling for every purpose that has no twin", () => {
    expect(choosePlatformCeiling(E2E_ON, "mail-sent")).toEqual({
      status: "chosen",
      ceiling: E2E_MAIL_SENT_CEILING,
    });
    for (const purpose of PURPOSES.filter((each) => each !== "mail-sent")) {
      expect(choosePlatformCeiling(E2E_ON, purpose)).toEqual(
        choosePlatformCeiling({}, purpose),
      );
    }
  });

  it("answers unavailable for the flag beside CLIENT_NETWORK_SOURCE, whatever it holds, as choosePolicy does", () => {
    for (const source of ["vercel", "", "anything"]) {
      const environment = {
        ...E2E_ON,
        [CLIENT_NETWORK_SOURCE_VARIABLE]: source,
      };

      expect(choosePlatformCeiling(environment, "mail-sent")).toEqual({
        status: "unavailable",
        variable: E2E_RATE_LIMIT_POLICY_FLAG,
      });
      expect(choosePolicy(environment, "mint")).toEqual({
        status: "unavailable",
        variable: E2E_RATE_LIMIT_POLICY_FLAG,
      });
    }
  });

  it.each(["true", "01", "", " 1", "yes"])(
    "does not read the flag %j as set",
    (value) => {
      expect(
        choosePlatformCeiling(
          { [E2E_RATE_LIMIT_POLICY_FLAG]: value },
          "mail-sent",
        ),
      ).toEqual({ status: "chosen", ceiling: MAIL_SENT_CEILING });
    },
  );

  it.each(["toString", "__proto__", "mint", "not-a-purpose"])(
    "answers a purpose that is not a ceiling's, %j, as no choice and does not throw",
    (purpose) => {
      expect(
        choosePlatformCeiling({}, purpose as PlatformCeilingPurpose),
      ).toEqual({ status: "unavailable", variable: undefined });
    },
  );
});
