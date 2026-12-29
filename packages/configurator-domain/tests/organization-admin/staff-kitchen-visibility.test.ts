import { describe, expect, it } from "vitest";

import {
  includesUnsentKitchens,
  staffKitchenVisibilityOf,
} from "../../src/organization-admin/index.js";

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
