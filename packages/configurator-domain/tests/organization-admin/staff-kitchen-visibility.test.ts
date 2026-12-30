import { describe, expect, it } from "vitest";

import {
  includesUnsentKitchens,
  staffKitchenSegmentsOf,
  staffKitchenVisibilityOf,
  type StaffKitchenVisibility,
} from "../../src/organization-admin/index.js";
import {
  DEFAULT_STAFF_KITCHEN_SEGMENT,
  STAFF_KITCHEN_SEGMENTS,
} from "../../src/staff/staff-kitchen-query.js";

describe("staffKitchenVisibilityOf", () => {
  it("lets the consumer organization's staff see only sent kitchens", () => {
    expect(staffKitchenVisibilityOf("consumer")).toBe("sent-only");
  });

  it("fails closed for a kind it does not know", () => {
    expect(staffKitchenVisibilityOf("reseller" as "consumer")).toBe(
      "sent-only",
    );
  });

  it("leaves a manufacturer's staff with the sent and the owned kitchens", () => {
    expect(staffKitchenVisibilityOf("manufacturer")).toBe("sent-or-owned");
  });
});

describe("includesUnsentKitchens", () => {
  it("is true only for the visibility that is not sent-only", () => {
    expect(includesUnsentKitchens("sent-or-owned")).toBe(true);
    expect(includesUnsentKitchens("sent-only")).toBe(false);
  });
});

describe("staffKitchenSegmentsOf", () => {
  const VISIBILITIES: readonly StaffKitchenVisibility[] = [
    "sent-or-owned",
    "sent-only",
  ];

  it.each(VISIBILITIES)(
    "offers %s the list's own segments in their order, the default among them",
    (visibility) => {
      const offered = staffKitchenSegmentsOf(visibility);

      expect(offered).toEqual(
        STAFF_KITCHEN_SEGMENTS.filter((segment) => offered.includes(segment)),
      );
      expect(offered).toContain(DEFAULT_STAFF_KITCHEN_SEGMENT);
      expect(offered.includes("drafts")).toBe(
        includesUnsentKitchens(visibility),
      );
      expect(offered.includes("all")).toBe(includesUnsentKitchens(visibility));
    },
  );

  it("offers all three to a manufacturer's staff, and the sent ones alone to sent-only", () => {
    expect(staffKitchenSegmentsOf("sent-or-owned")).toEqual([
      "sent",
      "drafts",
      "all",
    ]);
    expect(staffKitchenSegmentsOf("sent-only")).toEqual(["sent"]);
  });
});
