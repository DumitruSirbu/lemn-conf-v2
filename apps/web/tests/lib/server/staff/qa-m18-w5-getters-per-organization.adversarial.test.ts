import type { OrganizationId } from "@lemnaria/persistence";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Tests of the modules themselves, over the real persistence package: they reach the real getters, not a world's.
vi.unmock("@/lib/server/staff/staff-kitchen-reader-instance");
vi.unmock("@/lib/server/staff/staff-kitchen-actions-store-instance");
vi.unmock("@/lib/server/staff/kitchen-change-store-instance");
vi.unmock("@/lib/server/staff/staff-audit-store-instance");
vi.unmock("@/lib/server/contact/contact-submission-store-instance");

const { getStaffKitchenReader } = await import(
  "@/lib/server/staff/staff-kitchen-reader-instance"
);
const { getStaffKitchenActionsStore } = await import(
  "@/lib/server/staff/staff-kitchen-actions-store-instance"
);
const { getKitchenChangeStore } = await import(
  "@/lib/server/staff/kitchen-change-store-instance"
);
const { getStaffAuditStore } = await import(
  "@/lib/server/staff/staff-audit-store-instance"
);
const { getContactSubmissionStore } = await import(
  "@/lib/server/contact/contact-submission-store-instance"
);

/**
 * M18 W5, QA (plan F-2): the five getters hand out one store for one organization and another for another, whatever
 * the order of the calls, and refuse a value that is no organization without keeping anything of the refusal. The
 * connection value is a well-formed one that nothing listens at: a store opens nothing until it is used.
 */

const UNREACHABLE_URL = "postgresql://qa:qa@qa-m18-w5.invalid/qa";
const FIRST_ORGANIZATION = 3;
const ORGANIZATIONS_IN_PLAY = 6;

type Getter = (organization: OrganizationId) => object;

const GETTERS: readonly (readonly [string, Getter])[] = [
  ["staff kitchen reader", getStaffKitchenReader],
  ["staff kitchen actions store", getStaffKitchenActionsStore],
  ["kitchen change store", getKitchenChangeStore],
  ["staff audit store", getStaffAuditStore],
  ["contact submission store", getContactSubmissionStore],
];

const NOT_ORGANIZATIONS: readonly unknown[] = [
  undefined,
  null,
  0,
  -1,
  1.5,
  Number.NaN,
  Number.POSITIVE_INFINITY,
  2 ** 53,
  "3",
  "",
  3n,
  {},
];

describe.each(GETTERS)("the %s getter", (_name, getter) => {
  beforeEach(() => {
    vi.stubEnv("DATABASE_URL", UNREACHABLE_URL);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(NOT_ORGANIZATIONS.map((value) => [String(value), value] as const))(
    "refuses %s as an organization, and a valid organization asked for afterwards still gets its one store",
    (_label, notAnOrganization) => {
      expect(() => getter(notAnOrganization as OrganizationId)).toThrow();

      const store = getter(FIRST_ORGANIZATION as OrganizationId);

      expect(getter(FIRST_ORGANIZATION as OrganizationId)).toBe(store);
    },
  );

  it("keeps nothing of a refusal for lack of a connection value: asked again with one, it answers a store, and the same one after", () => {
    const organization = (FIRST_ORGANIZATION + 40) as OrganizationId;
    vi.stubEnv("DATABASE_URL", "");

    expect(() => getter(organization)).toThrow();
    vi.stubEnv("DATABASE_URL", UNREACHABLE_URL);
    const store = getter(organization);

    expect(getter(organization)).toBe(store);
  });

  it("is the same object for the same organization and a different one for each other, over any order of calls", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.integer({
            min: FIRST_ORGANIZATION,
            max: FIRST_ORGANIZATION + ORGANIZATIONS_IN_PLAY - 1,
          }),
          { minLength: 1, maxLength: 30 },
        ),
        (calls) => {
          const seen = new Map<number, object>();
          for (const organization of calls) {
            const store = getter(organization as OrganizationId);
            const earlier = seen.get(organization);
            if (earlier !== undefined) expect(store).toBe(earlier);
            for (const [other, held] of seen) {
              if (other !== organization) expect(store).not.toBe(held);
            }
            seen.set(organization, store);
          }
        },
      ),
      { numRuns: 100, seed: 18_005 },
    );
  });
});

describe("the five getters over one organization", () => {
  it("make five different objects, so no store answers for another's interface", () => {
    vi.stubEnv("DATABASE_URL", UNREACHABLE_URL);
    const organization = (FIRST_ORGANIZATION + 20) as OrganizationId;

    const stores = GETTERS.map(([, getter]) => getter(organization));

    expect(new Set(stores).size).toBe(GETTERS.length);
    vi.unstubAllEnvs();
  });
});
