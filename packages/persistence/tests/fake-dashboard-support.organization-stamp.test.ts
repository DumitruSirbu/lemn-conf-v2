import { describe, expect, it } from "vitest";

import { FakeDashboardAuditLedger } from "../src/fake-dashboard-support.js";
import { DashboardStoreError } from "../src/m10-ports.js";
import {
  DRAFT_CHANGED,
  activationEntryFor,
  aNewItem,
  auditRecordOf,
} from "./support/dashboard-contract-support.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
  newFakeDashboardWorld,
} from "./support/fake-dashboard-world.js";

// The ledger is one audit table for every organization, so it is not bound to one: each write names its own.

describe("FakeDashboardAuditLedger, additively stamping the organization", () => {
  it("stamps a committed row with the organization the write names, for staff of that organization", async () => {
    const world = newFakeDashboardWorld();
    const staff = await world.secondOrganization().aStaffMember();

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

describe("the ledger's actor belongs to the organization of the write (W6a-12)", () => {
  const SAVED_BY_B = {
    action: "kitchen-defaults-saved",
    detail: { changedFields: ["handle"] },
  } as const;

  async function expectNotRecorded(call: Promise<unknown>): Promise<void> {
    const rejection = await rejectionOf(call);
    expect(rejection).toBeInstanceOf(DashboardStoreError);
    expect((rejection as DashboardStoreError).failure).toBe("not-recorded");
  }

  it("refuses to stage a row for an administrator of another organization, and holds no row", async () => {
    const worldA = newFakeDashboardWorld();
    const administratorOfB = await worldA.secondOrganization().aStaffMember();

    await expectNotRecorded(
      worldA.ledger.stage({
        operation: "write the price draft",
        record: auditRecordOf(administratorOfB, DRAFT_CHANGED),
        accepts: ["price-draft-changed"],
        onlyAdministrators: true,
        organizationId: FAKE_ORGANIZATION_A,
      }),
    );

    expect(worldA.ledger.heldEvents()).toEqual([]);
  });

  it("does not let B's live administrator write through A's availability, defaults or price book, and leaves each as it was", async () => {
    const worldA = newFakeDashboardWorld();
    const administratorOfB = await worldA.secondOrganization().aStaffMember();
    const item = aNewItem("material");
    const availabilityBefore = await worldA.availability.readCurrent();
    const defaultsBefore = await worldA.defaults.read();
    const draftBefore = await worldA.priceBook.readDraft();

    await expectNotRecorded(
      worldA.availability.setActive({
        item,
        active: false,
        expectedRevision: availabilityBefore.revision,
        audit: auditRecordOf(administratorOfB, activationEntryFor(item, false)),
      }),
    );
    await expectNotRecorded(
      worldA.defaults.save({
        expectedRevision: "0",
        expectedAvailabilityRevision: availabilityBefore.revision,
        defaults: { handle: "steel" },
        audit: auditRecordOf(administratorOfB, SAVED_BY_B),
      }),
    );
    await expectNotRecorded(
      worldA.priceBook.writeDraft({
        expectedDraftRevision: draftBefore.draftRevision,
        changes: [{ address: { kind: "depth-rule" }, value: 40 }],
        audit: auditRecordOf(administratorOfB, DRAFT_CHANGED),
      }),
    );

    expect(await worldA.availability.readCurrent()).toEqual(availabilityBefore);
    expect(await worldA.defaults.read()).toEqual(defaultsBefore);
    expect(await worldA.priceBook.readDraft()).toEqual(draftBefore);
    expect(worldA.ledger.heldEvents()).toEqual([]);
  });

  it("fails closed: a ledger with no account lookup refuses every write that names an organization, and judges one that names none on the session alone", async () => {
    const world = newFakeDashboardWorld();
    const staff = await world.aStaffMember();
    const ledgerWithNoLookup = new FakeDashboardAuditLedger({
      sessions: world.sessions,
    });

    await expectNotRecorded(
      ledgerWithNoLookup.stage({
        operation: "write the price draft",
        record: auditRecordOf(staff, DRAFT_CHANGED),
        accepts: ["price-draft-changed"],
        organizationId: FAKE_ORGANIZATION_A,
      }),
    );
    const staged = await ledgerWithNoLookup.stage({
      operation: "write the price draft",
      record: auditRecordOf(staff, DRAFT_CHANGED),
      accepts: ["price-draft-changed"],
    });
    expect(staged.actorAccountId).toBe(staff.accountId);
  });

  it("still lets A's own administrator write through A's availability, so the refusal is the organization and not the session", async () => {
    const worldA = newFakeDashboardWorld();
    const administratorOfA = await worldA.aStaffMember();
    const item = aNewItem("material");

    const result = await worldA.availability.setActive({
      item,
      active: false,
      expectedRevision: (await worldA.availability.readCurrent()).revision,
      audit: auditRecordOf(administratorOfA, activationEntryFor(item, false)),
    });

    expect(result.kind).toBe("ok");
  });
});
