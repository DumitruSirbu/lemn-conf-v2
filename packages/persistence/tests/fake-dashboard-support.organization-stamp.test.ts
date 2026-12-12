import { describe, expect, it } from "vitest";

import {
  DRAFT_CHANGED,
  auditRecordOf,
} from "./support/dashboard-contract-support.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
  newFakeDashboardWorld,
} from "./support/fake-dashboard-world.js";

// The ledger is one audit table for every organization, so it is not bound to one: each write names its own.

describe("FakeDashboardAuditLedger, additively stamping the organization", () => {
  it("stamps a committed row with the organization the write names", async () => {
    const world = newFakeDashboardWorld();
    const staff = await world.aStaffMember();

    const staged = await world.ledger.stage({
      operation: "write the price draft",
      record: auditRecordOf(staff, DRAFT_CHANGED),
      accepts: ["price-draft-changed"],
      organizationId: FAKE_ORGANIZATION_B,
    });
    staged.commit();

    expect(world.ledger.heldEvents()).toHaveLength(1);
    expect(world.ledger.heldEvents()[0]?.organizationId).toBe(
      FAKE_ORGANIZATION_B,
    );
  });

  it("holds a row of a write that names no organization exactly as before, with no organization member", async () => {
    const world = newFakeDashboardWorld();
    const staff = await world.aStaffMember();

    const staged = await world.ledger.stage({
      operation: "write the price draft",
      record: auditRecordOf(staff, DRAFT_CHANGED),
      accepts: ["price-draft-changed"],
    });
    staged.commit();

    expect(Object.keys(world.ledger.heldEvents()[0] ?? {})).not.toContain(
      "organizationId",
    );
  });
});

describe("the price fakes, writing one shared audit log for two organizations", () => {
  it("stamps each audit row of a draft write with the organization of the store that made it", async () => {
    const worldA = newFakeDashboardWorld();
    const worldB = worldA.secondOrganization();
    const draft = {
      address: { kind: "depth-rule" },
      value: 40,
    } as const;

    for (const world of [worldA, worldB]) {
      await world.priceBook.writeDraft({
        expectedDraftRevision: (await world.priceBook.readDraft())
          .draftRevision,
        changes: [draft],
        audit: auditRecordOf(await world.aStaffMember(), DRAFT_CHANGED),
      });
    }

    expect(
      worldA.ledger.heldEvents().map((event) => event.organizationId),
    ).toEqual([FAKE_ORGANIZATION_A, FAKE_ORGANIZATION_B]);
  });
});
