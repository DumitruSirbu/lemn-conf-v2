import { describe, expect, it } from "vitest";

import {
  FakeHeldDesignTables,
  FakeHeldDesigns,
} from "../src/fake-held-designs.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./support/fake-dashboard-world.js";

const MATERIAL = { kind: "material", tierId: "material.veneer" } as const;
const SHARED_DESIGN_ID = "design-held-by-one-organization";

function twoOrganizationsOfOneDatabase() {
  const tables = new FakeHeldDesignTables();
  return {
    tables,
    ofA: new FakeHeldDesigns(FAKE_ORGANIZATION_A, tables),
    ofB: new FakeHeldDesigns(FAKE_ORGANIZATION_B, tables),
  };
}

describe("FakeHeldDesigns, over a table two organizations share", () => {
  it("stamps each planted design with the organization that planted it", () => {
    const { ofA, ofB } = twoOrganizationsOfOneDatabase();

    ofA.plant({
      designId: "design-of-a",
      uses: [MATERIAL],
      isDeletedByClient: false,
    });
    ofB.plant({
      designId: "design-of-b",
      uses: [MATERIAL],
      isDeletedByClient: false,
    });

    expect(ofA.organizationOf("design-of-a")).toBe(FAKE_ORGANIZATION_A);
    expect(ofA.organizationOf("design-of-b")).toBe(FAKE_ORGANIZATION_B);
    expect(ofA.organizationOf("design-nobody-planted")).toBeUndefined();
  });

  it("counts the designs of its own organization using an item and none of the other's", () => {
    const { ofA, ofB } = twoOrganizationsOfOneDatabase();
    ofA.plant({
      designId: "design-of-a",
      uses: [MATERIAL],
      isDeletedByClient: false,
    });
    ofB.plant({
      designId: "first-of-b",
      uses: [MATERIAL],
      isDeletedByClient: false,
    });
    ofB.plant({
      designId: "second-of-b",
      uses: [MATERIAL],
      isDeletedByClient: false,
    });

    expect(ofA.countUsing(MATERIAL)).toBe(1);
    expect(ofB.countUsing(MATERIAL)).toBe(2);
  });

  it("counts only its own organization's unreadable designs", () => {
    const { ofA, ofB } = twoOrganizationsOfOneDatabase();
    ofB.plant({
      designId: "unreadable-of-b",
      uses: [],
      isDeletedByClient: false,
      isUnreadable: true,
    });

    expect(ofA.countUnreadable()).toBe(0);
    expect(ofB.countUnreadable()).toBe(1);
  });

  it("refuses a design id another organization holds and leaves that design as it was", () => {
    const { ofA, ofB } = twoOrganizationsOfOneDatabase();
    ofB.plant({
      designId: SHARED_DESIGN_ID,
      uses: [MATERIAL],
      isDeletedByClient: false,
    });

    expect(() => {
      ofA.plant({
        designId: SHARED_DESIGN_ID,
        uses: [],
        isDeletedByClient: true,
      });
    }).toThrow("Another organization holds a design under that id.");
    expect(ofB.organizationOf(SHARED_DESIGN_ID)).toBe(FAKE_ORGANIZATION_B);
    expect(ofB.countUsing(MATERIAL)).toBe(1);
  });

  it("lets the organization that holds a design plant it again, as a save replaces the row", () => {
    const { ofB } = twoOrganizationsOfOneDatabase();
    ofB.plant({
      designId: SHARED_DESIGN_ID,
      uses: [MATERIAL],
      isDeletedByClient: false,
    });

    ofB.plant({
      designId: SHARED_DESIGN_ID,
      uses: [MATERIAL],
      isDeletedByClient: true,
    });

    expect(ofB.countUsing(MATERIAL)).toBe(0);
  });
});
