import { readPresetAuditEntry } from "@lemnaria/configurator-domain";
import type { Design } from "@lemnaria/configurator-domain";
import { nanoid } from "nanoid";
import { describe, expect, it, vi } from "vitest";

import type { HeldStaffPreset } from "../src/fake-staff-preset-store.js";
import { STAFF_PRESET_LIST_CEILING } from "../src/staff-preset-store.js";
import { newFakeStaffPresetWorld } from "./support/fake-staff-preset-world.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  A_PNG,
  WALLS_OF,
  createdAtOfRank,
  designInRoomOf,
} from "./support/staff-preset-fixtures.js";
import { describeReplaceContentContract } from "./support/staff-preset-content-contract.js";
import { describeKitchenPresetContract } from "./support/staff-kitchen-preset-contract.js";
import { describeStaffPresetStoreContract } from "./support/staff-preset-store-contract.js";
import { describeWorkingCopyContract } from "./support/staff-working-copy-contract.js";

function aHeldPreset(
  change: Pick<HeldStaffPreset, "finish"> & { readonly ageRank: number },
): HeldStaffPreset {
  return {
    id: nanoid(),
    shape: "L",
    walls: WALLS_OF.L,
    heightMm: 2600,
    thumbnail: A_PNG,
    thumbnailType: "image/png",
    status: "published",
    sortPosition: null,
    createdAt: createdAtOfRank(change.ageRank),
    ...(change.finish === undefined ? {} : { finish: change.finish }),
  };
}

/** The fake as the contract's world. The same contract runs against `NeonStaffPresetStore` in the live file. */
describeStaffPresetStoreContract(
  "FakeStaffPresetStore",
  () => Promise.resolve(newFakeStaffPresetWorld()),
  { propertyRuns: 150, testTimeoutMs: 30_000 },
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

describeKitchenPresetContract(
  "FakeStaffPresetStore",
  () => Promise.resolve(newFakeStaffPresetWorld()),
  { testTimeoutMs: 30_000 },
);

describe("FakeStaffPresetStore.loadLiveContent", () => {
  it("answers the planted document, revision, #n and name of a live preset, hidden ones included", async () => {
    const world = newFakeStaffPresetWorld();
    const design = designInRoomOf("L");
    world.fake.plant({
      ...aHeldPreset({ ageRank: 1 }),
      id: "a".repeat(21),
      status: "hidden",
      sortPosition: 2,
      typedName: "Hidden one",
      contentRevision: 4,
      design,
    });
    world.fake.plant({
      ...aHeldPreset({ ageRank: 2 }),
      id: "b".repeat(21),
      sortPosition: 1,
    });

    const lookup = await world.fake.loadLiveContent("a".repeat(21));

    expect(lookup).toEqual({
      kind: "found",
      content: {
        position: 2,
        typedName: "Hidden one",
        contentRevision: 4,
        design,
      },
    });
  });

  it("answers none for an unknown id, a malformed id and a row that holds no document", async () => {
    const world = newFakeStaffPresetWorld();
    const held = { ...aHeldPreset({ ageRank: 1 }), id: "c".repeat(21) };
    world.fake.plant(held);

    expect(await world.fake.loadLiveContent("d".repeat(21))).toEqual({
      kind: "none",
    });
    expect(await world.fake.loadLiveContent("../x")).toEqual({ kind: "none" });
    expect(await world.fake.loadLiveContent(held.id)).toEqual({ kind: "none" });
  });

  /**
   * Fake-only: the shared contract cannot plant an invalid document on the database (`replaceContent` validates what it
   * writes), so this pins the fake's mirror of `NeonStaffPresetStore`'s `readableDesignOrUndefined` by planting one.
   */
  it("answers none for a stored document the domain refuses, as the database's read does", async () => {
    const world = newFakeStaffPresetWorld();
    const id = "f".repeat(21);
    const withoutSettings = Object.fromEntries(
      Object.entries(designInRoomOf("L")).filter(([key]) => key !== "settings"),
    ) as unknown as Design;
    world.fake.plant({
      ...aHeldPreset({ ageRank: 1 }),
      id,
      design: withoutSettings,
    });

    expect(await world.fake.loadLiveContent(id)).toEqual({ kind: "none" });
  });

  it("hands out a copy, so a caller's change to the design is not the store's", async () => {
    const world = newFakeStaffPresetWorld();
    const id = "e".repeat(21);
    const design = designInRoomOf("L");
    world.fake.plant({ ...aHeldPreset({ ageRank: 1 }), id, design });

    const first = await world.fake.loadLiveContent(id);
    if (first.kind === "found") first.content.design.room.heightMm = 1;
    const second = await world.fake.loadLiveContent(id);

    expect(second.kind === "found" && second.content.design.room.heightMm).toBe(
      design.room.heightMm,
    );
  });
});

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

  it("rolls a delete and its renumbering back when its audit row is refused: the row is still there, at its old position", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    const first = await world.aPreset({ ageRank: 1, sortPosition: 1 });
    const second = await world.aPreset({ ageRank: 2, sortPosition: 2 });
    const third = await world.aPreset({ ageRank: 3, sortPosition: 3 });
    world.fake.refuseNextAuditRow();

    const failure = await rejectionOf(
      world.store.deletePreset({
        session: staff.session,
        presetId: first,
        expectedOrder: [first, second, third],
      }),
    );

    expect(failure).toMatchObject({ failure: "database" });
    expect(await world.storedPositions()).toEqual(
      new Map([
        [first, 1],
        [second, 2],
        [third, 3],
      ]),
    );
    expect(world.fake.heldAuditEvents()).toEqual([]);
  });

  it("keeps no preset made from a kitchen when its audit row is refused, in the store or in the log, and the next one goes through", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    const designId = nanoid();
    const request = {
      session: staff.session,
      preset: {
        shape: "L" as const,
        walls: WALLS_OF.L,
        heightMm: 2600,
        design: designInRoomOf("L"),
        thumbnail: A_PNG,
        thumbnailType: "image/png" as const,
      },
      kitchen: { designId, subjectAccountId: null },
    };
    world.fake.refuseNextAuditRow();

    const failure = await rejectionOf(
      world.store.recordPresetFromKitchen(request),
    );

    expect(failure).toMatchObject({ failure: "database" });
    expect(world.fake.heldPresets()).toEqual([]);
    expect(world.audit.heldEvents()).toEqual([]);
    expect(world.fake.heldAuditEvents()).toEqual([]);
    const { id } = await world.store.recordPresetFromKitchen(request);
    expect(world.fake.heldPresets().map((held) => held.id)).toEqual([id]);
    expect(world.audit.heldEvents()).toHaveLength(1);
  });

  it("deletes the only preset: an empty list, nothing to renumber, and one audit row", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    const only = await world.aPreset({ sortPosition: 5 });

    const result = await world.store.deletePreset({
      session: staff.session,
      presetId: only,
      expectedOrder: [only],
    });

    expect(result).toEqual({ kind: "deleted", order: [] });
    expect(await world.store.listLive()).toEqual({
      kind: "listed",
      presets: [],
    });
    expect(world.fake.heldAuditEvents()).toHaveLength(1);
  });

  it("keeps every binding when a delete removes the preset: bindingOf answers none, and the row is still held", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    const presetId = await world.aPreset();
    const designId = world.aDesignId();
    await world.store.bindWorkingCopy({
      session: staff.session,
      designId,
      presetId,
    });

    await world.store.deletePreset({
      session: staff.session,
      presetId,
      expectedOrder: [presetId],
    });

    expect(world.fake.heldWorkingCopies()).toHaveLength(1);
    expect(await world.store.bindingOf(designId)).toEqual({ kind: "none" });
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

  it("lists the finish a preset holds, and none for one whose held finish is not a finish, as the database's list does", async () => {
    const world = newFakeStaffPresetWorld();
    const stored = { kind: "free-colour", value: "#b8c4a1" } as const;
    world.fake.plant(aHeldPreset({ ageRank: 2, finish: stored }));
    world.fake.plant(
      aHeldPreset({
        ageRank: 1,
        finish: { kind: "free-colour", value: "red" } as never,
      }),
    );

    const listing = await world.store.listLive();

    const presets = listing.kind === "listed" ? listing.presets : [];
    expect(presets.map((preset) => preset.finish)).toEqual([stored, undefined]);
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

describe("FakeStaffPresetStore's audit rows in the fake audit log (M13 W2d)", () => {
  const FIRST_PAGE = {
    actorAccountId: null,
    action: null,
    occurredFrom: null,
    occurredBefore: null,
    page: 1,
  } as const;

  it("commits a change's audit row to the audit log, where the page names the preset it is about", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    const presetId = await world.aPreset({ typedName: "Compact" });

    await world.store.setVisibility({
      session: staff.session,
      presetId,
      status: "hidden",
    });

    const page = await world.audit.page(FIRST_PAGE, "sent-or-owned");
    expect(page.total).toBe(1);
    expect(page.events[0]?.actor.id).toBe(staff.accountId);
    expect(page.events[0]?.preset).toEqual({
      id: presetId,
      name: "Compact",
      nameFacts: null,
    });
    expect(page.events[0]?.reading).toMatchObject({
      kind: "recognised",
      entry: { action: "preset-hidden", detail: { presetId } },
    });
  });

  it("reads a deleted preset's row, and an earlier row about it, with no name", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    const presetId = await world.aPreset({ typedName: "Compact" });
    await world.store.setVisibility({
      session: staff.session,
      presetId,
      status: "hidden",
    });

    await world.store.deletePreset({
      session: staff.session,
      presetId,
      expectedOrder: [presetId],
    });

    const page = await world.audit.page(FIRST_PAGE, "sent-or-owned");
    expect(page.events.map((event) => event.preset)).toEqual([
      { id: presetId, name: null, nameFacts: null },
      { id: presetId, name: null, nameFacts: null },
    ]);
  });

  it("writes nothing to the audit log for a change that changes nothing, or whose audit row is refused", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    const presetId = await world.aPreset();
    await world.store.setVisibility({
      session: staff.session,
      presetId,
      status: "published",
    });
    world.fake.refuseNextAuditRow();
    await rejectionOf(
      world.store.setVisibility({
        session: staff.session,
        presetId,
        status: "hidden",
      }),
    );

    expect((await world.audit.page(FIRST_PAGE, "sent-or-owned")).total).toBe(0);
  });
});

describe("FakeStaffPresetStore when the audit log would refuse its row (M13 W2d)", () => {
  it("makes no change and writes no row: the row is checked before the change is made", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    const presetId = await world.aPreset();
    vi.spyOn(world.audit, "checkedForPlanting").mockImplementation(() => {
      throw new Error("The table would refuse this planted audit row.");
    });

    await expect(
      world.store.setVisibility({
        session: staff.session,
        presetId,
        status: "hidden",
      }),
    ).rejects.toThrow("refuse");

    expect(await world.statusOf(presetId)).toBe("published");
    expect(world.fake.heldAuditEvents()).toEqual([]);
    expect(world.audit.heldEvents()).toEqual([]);
  });
});
