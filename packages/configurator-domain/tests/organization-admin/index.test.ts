import { describe, expect, it } from "vitest";

import * as domain from "../../src/index.js";
import * as organizationAdmin from "../../src/organization-admin/index.js";

describe("the organization-admin rules as the package publishes them", () => {
  it("re-exports every one of them from the package entry point, as the same functions", () => {
    for (const name of [
      "ADMIN_PAGES",
      "ADMIN_PAGE_CAPABILITY",
      "hasAdminPage",
      "showsPrices",
      "staffPagesFor",
      "INVITABLE_ROLES",
      "isInvitableRole",
      "STAFF_INVITATION_LIFETIME_MS",
      "staffInvitationStateAt",
      "judgeMemberRemoval",
      "judgeLanguageSelection",
      "staffKitchenSegmentsOf",
      "mayReadGettingStarted",
      "isEligibleForGettingStarted",
      "gettingStartedStepsOf",
    ] as const) {
      expect(domain[name]).toBe(organizationAdmin[name]);
    }
  });
});
