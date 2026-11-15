import { readPresetAuditEntry } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { STAFF_PRESET_LIST_CEILING } from "../src/staff-preset-store.js";
import { newFakeStaffPresetWorld } from "./support/fake-staff-preset-world.js";
import { rejectionOf } from "./support/rejection-of.js";
import { describeReplaceContentContract } from "./support/staff-preset-content-contract.js";
import { describeStaffPresetStoreContract } from "./support/staff-preset-store-contract.js";
import { describeWorkingCopyContract } from "./support/staff-working-copy-contract.js";

/** The fake as the contract's world. The same contract runs against `NeonStaffPresetStore` in the live file. */
describeStaffPresetStoreContract("FakeStaffPresetStore", () =>
  Promise.resolve(newFakeStaffPresetWorld()),
);

describeReplaceContentContract(
  "FakeStaffPresetStore",
  () => Promise.resolve(newFakeStaffPresetWorld()),
  { propertyRuns: 80, longestCommandSequence: 20, testTimeoutMs: 30_000 },
);

describeWorkingCopyContract(
  "FakeStaffPresetStore",
  () => Promise.resolve(newFakeStaffPresetWorld()),
  { testTimeoutMs: 30_000 },
);

describe("FakeStaffPresetStore, beyond the contract", () => {
  it("rolls a change back when its audit row is refused, and the next change goes through", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    const presetId = await world.aPreset();
    world.fake.refuseNextAuditRow();

    const failure = await rejectionOf(
      world.store.setVisibility({
        session: staff.session,
        presetId,
        status: "hidden",
      }),
    );

    expect(failure).toMatchObject({ failure: "database" });
    expect(await world.statusOf(presetId)).toBe("published");
    expect(world.fake.heldAuditEvents()).toEqual([]);
    expect(
      await world.store.setVisibility({
        session: staff.session,
        presetId,
        status: "hidden",
      }),
    ).toEqual({ kind: "changed" });
  });

  it("rolls a move back when its audit row is refused", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    const first = await world.aPreset({ ageRank: 1 });
    const second = await world.aPreset({ ageRank: 2 });
    const before = [second, first];
    world.fake.refuseNextAuditRow();

    const failure = await rejectionOf(
      world.store.moveTo({
        session: staff.session,
        presetId: first,
        toPosition: 1,
        expectedOrder: before,
      }),
    );

    expect(failure).toMatchObject({ failure: "database" });
    expect((await world.storedPositions()).get(first)).toBeNull();
    expect(world.fake.heldAuditEvents()).toEqual([]);
  });

  it("writes only audit entries the domain reads back", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    const first = await world.aPreset({ ageRank: 1 });
    const second = await world.aPreset({ ageRank: 2 });
    await world.store.setVisibility({
      session: staff.session,
      presetId: first,
      status: "hidden",
    });
    await world.store.moveTo({
      session: staff.session,
      presetId: first,
      toPosition: 1,
      expectedOrder: [second, first],
    });

    const events = world.fake.heldAuditEvents();

    expect(events).toHaveLength(2);
    for (const { entry } of events) {
      expect(readPresetAuditEntry(entry.action, entry.detail)).toEqual({
        ok: true,
        entry,
      });
    }
  });

  it("answers too-many instead of a part of a list past the ceiling", async () => {
    const world = newFakeStaffPresetWorld();
    for (let count = 0; count <= STAFF_PRESET_LIST_CEILING; count += 1) {
      await world.aPreset();
    }

    expect(await world.store.listLive()).toEqual({ kind: "too-many" });
  });

  it("refuses to plant a position that is not a whole number from 1, or one another row holds", async () => {
    const world = newFakeStaffPresetWorld();
    await world.aPreset({ sortPosition: 3 });

    expect(() => world.aPreset({ sortPosition: 3 })).toThrow();
    expect(() => world.aPreset({ sortPosition: 0 })).toThrow();
    expect(() => world.aPreset({ sortPosition: 1.5 })).toThrow();
  });
});
