import { presetRoomOf } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import type { OrganizationId } from "../../src/organization-directory.js";
import { PresetLibraryFullError } from "../../src/preset-repository.js";
import type { PresetToRecord } from "../../src/preset-repository.js";
import { PRESET_LIBRARY_BOUND } from "../../src/preset-statements.js";
import type { StaffPresetStore } from "../../src/staff-preset-store.js";
import { rejectionOf } from "./rejection-of.js";
import type { KitchenPresetWorld } from "./staff-kitchen-preset-contract.js";
import { A_PNG, designInRoomOf } from "./staff-preset-fixtures.js";
import { failureOf, liveOrder } from "./staff-preset-store-contract.js";
import type { StaffMember } from "./staff-preset-store-contract.js";

/**
 * What the cross-organization contract needs of a world beyond the kitchen-preset one: the other organization's world
 * over the same tables, and readings around the store (whole rows, the organization a row names), so a test can show a
 * row of the other organization was left byte for byte as it was.
 */
export interface CrossOrganizationWorld extends KitchenPresetWorld {
  readonly organizationId: OrganizationId;
  /** The other organization over the same tables (F-1's organization B). */
  rival(): CrossOrganizationWorld;
  /** Every column of the preset row under `id`, whichever organization holds it; equal exactly when nothing wrote it. */
  rawPresetRow(presetId: string): Promise<unknown>;
  /** The organization the preset row under `id` names, whoever asks; `undefined` when no row holds the id. */
  organizationOfPreset(presetId: string): Promise<number | undefined>;
  /** Every column of the binding row of `designId`, whichever organization holds it. */
  rawBindingRow(designId: string): Promise<unknown>;
  organizationOfBinding(designId: string): Promise<number | undefined>;
  /** The organization of every audit row whose actor is the account. */
  auditOrganizationsOf(actorAccountId: string): Promise<readonly number[]>;
  /** How many live (published or hidden) presets this organization holds. */
  liveCount(): Promise<number>;
  /** Plants live presets of this organization at no position, the first `hidden` of them hidden; answers their ids. */
  plant(
    count: number,
    options?: { readonly hidden?: number },
  ): Promise<string[]>;
  /** The id the next `nanoid()` of any organization's store answers instead of a fresh one. */
  forceNextId(id: string): void;
  /** How many live presets Lemnaria (organization 2) holds at a position: the still-global key makes any a collision. */
  lemnariaPositionedLiveCount(): Promise<number>;
}

export interface CrossOrganizationContractOptions {
  /** A case that plants a whole library, or reads one, is given this long. */
  readonly testTimeoutMs: number;
}

/** In the band 900-999 of the plan's D3 (b): far above 1..n, which the other organization's moves settle to. */
const RIVAL_PLACED_AT = [941, 942];

function aKitchenPreset(): PresetToRecord {
  const design = designInRoomOf("L");
  const { shape, walls, heightMm } = presetRoomOf(design);
  return {
    shape,
    walls,
    heightMm,
    design,
    thumbnail: A_PNG,
    thumbnailType: "image/png",
  };
}

async function recordedBy(
  world: CrossOrganizationWorld,
  staff: StaffMember,
  designId = world.aDesignId(),
): Promise<string> {
  const { id } = await world.store.recordPresetFromKitchen({
    session: staff.session,
    preset: aKitchenPreset(),
    kitchen: { designId, subjectAccountId: null },
  });
  world.keepForCleanup(id);
  return id;
}

async function recordedSeveral(
  world: CrossOrganizationWorld,
  staff: StaffMember,
  count: number,
): Promise<string[]> {
  const ids: string[] = [];
  for (let made = 0; made < count; made += 1) {
    ids.push(await recordedBy(world, staff));
  }
  return ids;
}

/** Every column of each preset row, as text: what a write of the other organization must leave as it was. */
async function rowsOf(
  world: CrossOrganizationWorld,
  ids: readonly string[],
): Promise<string[]> {
  const rows = await Promise.all(ids.map((id) => world.rawPresetRow(id)));
  expect(rows.every((row) => row !== undefined)).toBe(true);
  return rows.map((row) => JSON.stringify(row));
}

async function inTwoOrganizations(
  newWorld: () => Promise<CrossOrganizationWorld>,
  run: (
    ownWorld: CrossOrganizationWorld,
    rivalWorld: CrossOrganizationWorld,
  ) => Promise<void>,
): Promise<void> {
  const ownWorld = await newWorld();
  const rivalWorld = ownWorld.rival();
  try {
    await run(ownWorld, rivalWorld);
  } finally {
    await rivalWorld.dispose();
    await ownWorld.dispose();
  }
}

/**
 * What two organizations sharing the `presets`, `preset_working_copies` and audit tables promise the staff preset
 * store (M18 W6b-1 for the staff reads and writes, W6b-2, W6b-3, W6b-4 for record-from-kitchen and bind, W6b-6), asked of
 * the fake and of the Neon store alike. Every comparison first asserts that the rows it compares are there: a comparison
 * with nothing planted proves nothing.
 */
export function describeStaffPresetCrossOrganizationContract(
  arm: string,
  newWorld: () => Promise<CrossOrganizationWorld>,
  { testTimeoutMs }: CrossOrganizationContractOptions,
): void {
  describeReads(arm, newWorld, testTimeoutMs);
  describeWrites(arm, newWorld, testTimeoutMs);
  describeSessionsOfAnotherOrganization(arm, newWorld, testTimeoutMs);
  describeExpandWindow(arm, newWorld, testTimeoutMs);
  describeGlobalKeys(arm, newWorld, testTimeoutMs);
  describeLibraryBound(arm, newWorld, testTimeoutMs);
}

function describeReads(
  arm: string,
  newWorld: () => Promise<CrossOrganizationWorld>,
  timeout: number,
): void {
  describe(`${arm}: reads under another organization's rows`, () => {
    it(
      "lists, ranks, reads and answers the image of its own presets only, and finds none of the other organization's",
      async () => {
        await inTwoOrganizations(newWorld, async (own, rival) => {
          const ownStaff = await own.aStaffMember();
          const rivalStaff = await rival.aStaffMember();
          const ownIds = await recordedSeveral(own, ownStaff, 2);
          const rivalDesignId = rival.aDesignId();
          const rivalIds = await recordedSeveral(rival, rivalStaff, 3);
          const [rivalId] = rivalIds;
          expect(rivalIds).toHaveLength(3);
          await rival.store.bindWorkingCopy({
            session: rivalStaff.session,
            designId: rivalDesignId,
            presetId: rivalId ?? "",
          });
          expect(await rival.rawBindingRow(rivalDesignId)).toBeDefined();

          const ownOrder = await liveOrder(own.store);
          const rivalOrder = await liveOrder(rival.store);

          expect([...ownOrder].sort()).toEqual([...ownIds].sort());
          expect([...rivalOrder].sort()).toEqual([...rivalIds].sort());
          expect(await own.store.loadLiveContent(rivalId ?? "")).toEqual({
            kind: "none",
          });
          expect(await own.store.loadImage(rivalId ?? "")).toEqual({
            kind: "none",
          });
          expect(await own.store.bindingOf(rivalDesignId)).toEqual({
            kind: "none",
          });
          for (const [index, id] of ownOrder.entries()) {
            const content = await own.store.loadLiveContent(id);
            expect(content.kind).toBe("found");
            expect(
              content.kind === "found" ? content.content.position : undefined,
            ).toBe(index + 1);
            expect((await own.store.loadImage(id)).kind).toBe("found");
          }
          expect(await rival.store.bindingOf(rivalDesignId)).toEqual({
            kind: "bound",
            presetId: rivalId,
          });
        });
      },
      timeout,
    );
  });
}

function describeWrites(
  arm: string,
  newWorld: () => Promise<CrossOrganizationWorld>,
  timeout: number,
): void {
  describe(`${arm}: writes under another organization's rows`, () => {
    it(
      "writes rows that name its own organization, and leaves every row of the other organization as it was",
      async () => {
        await inTwoOrganizations(newWorld, async (own, rival) => {
          const ownStaff = await own.aStaffMember();
          const rivalStaff = await rival.aStaffMember();
          const rivalPlanted = await rival.plant(3, { hidden: 1 });
          const rivalRecorded = await recordedBy(rival, rivalStaff);
          const rivalDesignId = rival.aDesignId();
          await rival.store.bindWorkingCopy({
            session: rivalStaff.session,
            designId: rivalDesignId,
            presetId: rivalRecorded,
          });
          const rivalIds = [...rivalPlanted, rivalRecorded];
          const before = await rowsOf(own, rivalIds);
          const bindingBefore = await own.rawBindingRow(rivalDesignId);
          expect(bindingBefore).toBeDefined();
          const rivalAuditBefore = await rival.auditOrganizationsOf(
            rivalStaff.accountId,
          );
          expect(rivalAuditBefore).toHaveLength(1);

          const [first, second, third] = await recordedSeveral(
            own,
            ownStaff,
            3,
          );
          const ownDesignId = own.aDesignId();
          await own.store.bindWorkingCopy({
            session: ownStaff.session,
            designId: ownDesignId,
            presetId: first ?? "",
          });
          await own.store.setVisibility({
            session: ownStaff.session,
            presetId: second ?? "",
            status: "hidden",
          });
          const seen = await liveOrder(own.store);
          // Where the new preset already stands first, moving it to first would change nothing and write no audit row.
          const moved = await own.store.moveTo({
            session: ownStaff.session,
            presetId: third ?? "",
            toPosition: seen.indexOf(third ?? "") === 0 ? seen.length : 1,
            expectedOrder: seen,
          });
          expect(moved.kind).toBe("moved");
          const afterTheMove = await liveOrder(own.store);
          await own.store.deletePreset({
            session: ownStaff.session,
            presetId: second ?? "",
            expectedOrder: afterTheMove,
          });
          const replaced = await own.store.replaceContent({
            session: ownStaff.session,
            presetId: first ?? "",
            expectedRevision: 1,
            design: designInRoomOf("L"),
            typedName: "Noua",
            thumbnail: A_PNG,
            thumbnailType: "image/png",
          });
          expect(replaced.kind).toBe("replaced");

          expect(await rowsOf(own, rivalIds)).toEqual(before);
          expect(await own.rawBindingRow(rivalDesignId)).toEqual(bindingBefore);
          expect(
            await rival.auditOrganizationsOf(rivalStaff.accountId),
          ).toEqual(rivalAuditBefore);
          for (const id of [first, third]) {
            expect(await own.organizationOfPreset(id ?? "")).toBe(
              own.organizationId,
            );
          }
          expect(await own.organizationOfBinding(ownDesignId)).toBe(
            own.organizationId,
          );
          const ownAuditOrganizations = await own.auditOrganizationsOf(
            ownStaff.accountId,
          );
          // Three records, a visibility change, a move, a delete and a replacement; the bind writes no audit row.
          expect(ownAuditOrganizations).toHaveLength(7);
          expect(new Set(ownAuditOrganizations)).toEqual(
            new Set([own.organizationId]),
          );
          for (const id of rivalIds) {
            expect(await own.organizationOfPreset(id)).toBe(
              rival.organizationId,
            );
          }
        });
      },
      timeout,
    );

    it(
      "answers not-found, or an order that changed, for a preset of the other organization, and writes nothing for it",
      async () => {
        await inTwoOrganizations(newWorld, async (own, rival) => {
          const ownStaff = await own.aStaffMember();
          const rivalStaff = await rival.aStaffMember();
          const [rivalId] = await recordedSeveral(rival, rivalStaff, 1);
          const ownIds = await recordedSeveral(own, ownStaff, 2);
          const presetId = rivalId ?? "";
          const before = await rowsOf(own, [presetId, ...ownIds]);
          const rivalAuditBefore = await rival.auditOrganizationsOf(
            rivalStaff.accountId,
          );
          const ownAuditBefore = await own.auditOrganizationsOf(
            ownStaff.accountId,
          );
          const ownOrder = await liveOrder(own.store);
          const claimedOrder = [...ownOrder, presetId];
          const designId = own.aDesignId();

          expect(
            await own.store.setVisibility({
              session: ownStaff.session,
              presetId,
              status: "hidden",
            }),
          ).toEqual({ kind: "preset-not-found" });
          expect(
            await own.store.replaceContent({
              session: ownStaff.session,
              presetId,
              expectedRevision: 1,
              design: designInRoomOf("L"),
              thumbnail: A_PNG,
              thumbnailType: "image/png",
            }),
          ).toEqual({ kind: "preset-not-found" });
          expect(
            await own.store.deletePreset({
              session: ownStaff.session,
              presetId,
              expectedOrder: claimedOrder,
            }),
          ).toEqual({ kind: "preset-not-found" });
          expect(
            await own.store.moveTo({
              session: ownStaff.session,
              presetId,
              toPosition: 1,
              expectedOrder: claimedOrder,
            }),
          ).toEqual({ kind: "order-changed" });
          expect(
            await own.store.bindWorkingCopy({
              session: ownStaff.session,
              designId,
              presetId,
            }),
          ).toEqual({ kind: "preset-not-found" });

          expect(await rowsOf(own, [presetId, ...ownIds])).toEqual(before);
          expect(await own.rawBindingRow(designId)).toBeUndefined();
          expect(await liveOrder(own.store)).toEqual(ownOrder);
          expect(
            await rival.auditOrganizationsOf(rivalStaff.accountId),
          ).toEqual(rivalAuditBefore);
          expect(await own.auditOrganizationsOf(ownStaff.accountId)).toEqual(
            ownAuditBefore,
          );
        });
      },
      timeout,
    );
  });
}

function describeSessionsOfAnotherOrganization(
  arm: string,
  newWorld: () => Promise<CrossOrganizationWorld>,
  timeout: number,
): void {
  describe(`${arm}: a live session of the other organization`, () => {
    it(
      "is not a session here: every write answers not-recorded and writes nothing",
      async () => {
        await inTwoOrganizations(newWorld, async (own, rival) => {
          const ownStaff = await own.aStaffMember();
          const rivalStaff = await rival.aStaffMember();
          const ownIds = await recordedSeveral(own, ownStaff, 2);
          const order = await liveOrder(own.store);
          const before = await rowsOf(own, ownIds);
          const designId = own.aDesignId();
          const session = rivalStaff.session;
          const store: StaffPresetStore = own.store;
          const attempts: readonly (readonly [
            string,
            () => Promise<unknown>,
          ])[] = [
            [
              "setVisibility",
              () =>
                store.setVisibility({
                  session,
                  presetId: ownIds[0] ?? "",
                  status: "hidden",
                }),
            ],
            [
              "moveTo",
              () =>
                store.moveTo({
                  session,
                  presetId: order[1] ?? "",
                  toPosition: 1,
                  expectedOrder: order,
                }),
            ],
            [
              "deletePreset",
              () =>
                store.deletePreset({
                  session,
                  presetId: order[0] ?? "",
                  expectedOrder: order,
                }),
            ],
            [
              "replaceContent",
              () =>
                store.replaceContent({
                  session,
                  presetId: ownIds[0] ?? "",
                  expectedRevision: 1,
                  design: designInRoomOf("L"),
                  thumbnail: A_PNG,
                  thumbnailType: "image/png",
                }),
            ],
            [
              "recordPresetFromKitchen",
              () =>
                store.recordPresetFromKitchen({
                  session,
                  preset: aKitchenPreset(),
                  kitchen: { designId, subjectAccountId: null },
                }),
            ],
            [
              "bindWorkingCopy",
              () =>
                store.bindWorkingCopy({
                  session,
                  designId,
                  presetId: ownIds[0] ?? "",
                }),
            ],
          ];

          for (const [name, attempt] of attempts) {
            const failure = await failureOf(attempt());
            expect(failure.failure, name).toBe("not-recorded");
          }

          expect(await rowsOf(own, ownIds)).toEqual(before);
          expect(await liveOrder(own.store)).toEqual(order);
          expect(await own.rawBindingRow(designId)).toBeUndefined();
          expect(await own.liveCount()).toBe(ownIds.length);
          expect(
            await rival.auditOrganizationsOf(rivalStaff.accountId),
          ).toEqual([]);
          expect(await own.auditOrganizationsOf(rivalStaff.accountId)).toEqual(
            [],
          );
        });
      },
      timeout,
    );
  });
}

function describeExpandWindow(
  arm: string,
  newWorld: () => Promise<CrossOrganizationWorld>,
  timeout: number,
): void {
  describe(`${arm}: moves and deletes while the sort position is still a global key`, () => {
    it(
      "settles its own rows to 1..n beside the other organization's unplaced and 900-999 positions, which stay as they are",
      async () => {
        await inTwoOrganizations(newWorld, async (own, rival) => {
          // The precondition is asserted, not assumed: Lemnaria's positions would collide with 1..n.
          expect(await own.lemnariaPositionedLiveCount()).toBe(0);
          const ownStaff = await own.aStaffMember();
          const rivalIds = [
            await rival.aPreset({ sortPosition: null }),
            await rival.aPreset({ sortPosition: RIVAL_PLACED_AT[0] ?? 0 }),
            await rival.aPreset({ sortPosition: RIVAL_PLACED_AT[1] ?? 0 }),
          ];
          const rivalPositions = await rival.storedPositions();
          expect(rivalPositions.size).toBe(3);
          const ownIds = [
            await own.aPreset({ ageRank: 1 }),
            await own.aPreset({ ageRank: 2 }),
            await own.aPreset({ ageRank: 3 }),
            await own.aPreset({ ageRank: 4 }),
          ];
          const seen = await liveOrder(own.store);
          expect(seen).toHaveLength(ownIds.length);

          const moved = await own.store.moveTo({
            session: ownStaff.session,
            presetId: seen[3] ?? "",
            toPosition: 1,
            expectedOrder: seen,
          });
          expect(moved.kind).toBe("moved");
          expect([...(await own.storedPositions()).values()].sort()).toEqual([
            1, 2, 3, 4,
          ]);

          const afterMove = await liveOrder(own.store);
          const deleted = await own.store.deletePreset({
            session: ownStaff.session,
            presetId: afterMove[1] ?? "",
            expectedOrder: afterMove,
          });
          expect(deleted.kind).toBe("deleted");

          expect([...(await own.storedPositions()).values()].sort()).toEqual([
            1, 2, 3,
          ]);
          expect(await rival.storedPositions()).toEqual(rivalPositions);
          for (const id of rivalIds) {
            expect(await own.organizationOfPreset(id)).toBe(
              rival.organizationId,
            );
          }
        });
      },
      timeout,
    );
  });
}

function describeGlobalKeys(
  arm: string,
  newWorld: () => Promise<CrossOrganizationWorld>,
  timeout: number,
): void {
  describe(`${arm}: a key both organizations still share`, () => {
    it(
      "answers an unexpected answer, and writes nothing, when the id a kitchen preset would take is the other organization's",
      async () => {
        await inTwoOrganizations(newWorld, async (own, rival) => {
          const ownStaff = await own.aStaffMember();
          const rivalStaff = await rival.aStaffMember();
          const takenId = "T".repeat(21);
          const rivalDesignId = rival.aDesignId();
          const designId = own.aDesignId();
          rival.forceNextId(takenId);
          expect(await recordedBy(rival, rivalStaff, rivalDesignId)).toBe(
            takenId,
          );
          const rivalRow = await own.rawPresetRow(takenId);
          expect(rivalRow).toBeDefined();

          own.forceNextId(takenId);
          const failure = await failureOf(
            own.store.recordPresetFromKitchen({
              session: ownStaff.session,
              preset: aKitchenPreset(),
              kitchen: { designId, subjectAccountId: null },
            }),
          );

          expect(failure.failure).toBe("unexpected-answer");
          expect(await own.rawPresetRow(takenId)).toEqual(rivalRow);
          expect(await own.organizationOfPreset(takenId)).toBe(
            rival.organizationId,
          );
          expect(await own.liveCount()).toBe(0);
          expect(await own.auditOrganizationsOf(ownStaff.accountId)).toEqual(
            [],
          );
        });
      },
      timeout,
    );

    it(
      "binds nothing when the other organization already bound the design, and reads no binding for it",
      async () => {
        await inTwoOrganizations(newWorld, async (own, rival) => {
          const ownStaff = await own.aStaffMember();
          const rivalStaff = await rival.aStaffMember();
          const rivalPreset = await recordedBy(rival, rivalStaff);
          const [ownPreset] = await recordedSeveral(own, ownStaff, 1);
          const designId = rival.aDesignId();
          await rival.store.bindWorkingCopy({
            session: rivalStaff.session,
            designId,
            presetId: rivalPreset,
          });
          const rivalBinding = await own.rawBindingRow(designId);
          expect(rivalBinding).toBeDefined();

          const answer = await own.store.bindWorkingCopy({
            session: ownStaff.session,
            designId,
            presetId: ownPreset ?? "",
          });

          expect(answer).toEqual({ kind: "already-bound" });
          expect(await own.rawBindingRow(designId)).toEqual(rivalBinding);
          expect(await own.organizationOfBinding(designId)).toBe(
            rival.organizationId,
          );
          expect(await own.store.bindingOf(designId)).toEqual({ kind: "none" });
          expect(await rival.store.bindingOf(designId)).toEqual({
            kind: "bound",
            presetId: rivalPreset,
          });
        });
      },
      timeout,
    );

    it(
      "is the unknown preset it is for the other organization's preset id, never a binding to it",
      async () => {
        await inTwoOrganizations(newWorld, async (own, rival) => {
          const ownStaff = await own.aStaffMember();
          const rivalStaff = await rival.aStaffMember();
          const rivalPreset = await recordedBy(rival, rivalStaff);
          const designId = own.aDesignId();

          const answer = await own.store.bindWorkingCopy({
            session: ownStaff.session,
            designId,
            presetId: rivalPreset,
          });

          expect(answer).toEqual({ kind: "preset-not-found" });
          expect(await own.rawBindingRow(designId)).toBeUndefined();
          expect(await rival.store.bindingOf(designId)).toEqual({
            kind: "none",
          });
        });
      },
      timeout,
    );
  });
}

function describeLibraryBound(
  arm: string,
  newWorld: () => Promise<CrossOrganizationWorld>,
  timeout: number,
): void {
  describe(`${arm}: the library bound is each organization's own`, () => {
    it(
      "takes the 200th live preset of its own and refuses the next while the other organization is full, and changes no count",
      async () => {
        await inTwoOrganizations(newWorld, async (own, rival) => {
          const staff = await own.aStaffMember();
          await rival.plant(PRESET_LIBRARY_BOUND, { hidden: 50 });
          await own.plant(PRESET_LIBRARY_BOUND - 1);
          expect(await rival.liveCount()).toBe(PRESET_LIBRARY_BOUND);
          expect(await own.liveCount()).toBe(PRESET_LIBRARY_BOUND - 1);

          const id = await recordedBy(own, staff);
          expect(await own.organizationOfPreset(id)).toBe(own.organizationId);
          expect(await own.liveCount()).toBe(PRESET_LIBRARY_BOUND);
          expect(await rival.liveCount()).toBe(PRESET_LIBRARY_BOUND);

          const refusal = await rejectionOf(
            own.store.recordPresetFromKitchen({
              session: staff.session,
              preset: aKitchenPreset(),
              kitchen: { designId: own.aDesignId(), subjectAccountId: null },
            }),
          );

          expect(refusal).toBeInstanceOf(PresetLibraryFullError);
          expect(await own.liveCount()).toBe(PRESET_LIBRARY_BOUND);
          expect(await rival.liveCount()).toBe(PRESET_LIBRARY_BOUND);
        });
      },
      timeout,
    );

    it(
      "takes a save while the other organization is full, and counts a hidden preset toward its own organization only",
      async () => {
        await inTwoOrganizations(newWorld, async (own, rival) => {
          const staff = await own.aStaffMember();
          await rival.plant(PRESET_LIBRARY_BOUND, { hidden: 50 });
          expect(await rival.liveCount()).toBe(PRESET_LIBRARY_BOUND);
          expect(await own.liveCount()).toBe(0);

          await recordedBy(own, staff);

          expect(await own.liveCount()).toBe(1);
          expect(await rival.liveCount()).toBe(PRESET_LIBRARY_BOUND);
        });
      },
      timeout,
    );

    it(
      "counts its own hidden presets toward its own bound",
      async () => {
        await inTwoOrganizations(newWorld, async (own) => {
          const staff = await own.aStaffMember();
          await own.plant(PRESET_LIBRARY_BOUND, {
            hidden: PRESET_LIBRARY_BOUND / 2,
          });
          expect(await own.liveCount()).toBe(PRESET_LIBRARY_BOUND);

          const refusal = await rejectionOf(
            own.store.recordPresetFromKitchen({
              session: staff.session,
              preset: aKitchenPreset(),
              kitchen: { designId: own.aDesignId(), subjectAccountId: null },
            }),
          );

          expect(refusal).toBeInstanceOf(PresetLibraryFullError);
        });
      },
      timeout,
    );
  });
}
