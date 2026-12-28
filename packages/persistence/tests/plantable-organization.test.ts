import { describe, expect, it } from "vitest";

import {
  FIRST_TEST_ORGANIZATION_ID,
  assertPlantableOrganization,
} from "./support/plantable-organization.js";

describe("FIRST_TEST_ORGANIZATION_ID", () => {
  it("is 3, the first id above the platform and Lemnaria", () => {
    expect(FIRST_TEST_ORGANIZATION_ID).toBe(3);
  });
});

describe("assertPlantableOrganization", () => {
  it.each([
    ["the consumer platform", 1],
    ["Lemnaria", 2],
    ["no organization", 0],
    ["a negative id", -3],
    ["a fraction", 3.5],
    ["NaN", Number.NaN],
    ["infinity", Number.POSITIVE_INFINITY],
  ])("refuses %s before any planter opens a connection", (_label, id) => {
    expect(() => {
      assertPlantableOrganization(id);
    }).toThrow(/test organization/);
  });

  it.each([3, 4, 1_000_000])("accepts the test organization %i", (id) => {
    expect(() => {
      assertPlantableOrganization(id);
    }).not.toThrow();
  });
});
