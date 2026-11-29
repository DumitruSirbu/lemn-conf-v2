import { presetRoomOf } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { PresetLibraryFullError } from "../../src/preset-repository.js";
import type { PresetToRecord } from "../../src/preset-repository.js";
import { PRESET_LIBRARY_BOUND } from "../../src/preset-statements.js";
import type { StaffPresetRefusal } from "../../src/staff-preset-store.js";
import { rejectionOf } from "./rejection-of.js";
import { A_PNG, designInRoomOf } from "./staff-preset-fixtures.js";
import { failureOf, liveOrder } from "./staff-preset-store-contract.js";
import type { StaffMember } from "./staff-preset-store-contract.js";
import type { WorkingCopyWorld } from "./staff-working-copy-contract.js";

/** One audit row naming a kitchen, as stored: read around the store. */
export interface StoredKitchenAuditRow {
  readonly actorAccountId: string;
  readonly action: string;
  readonly subjectAccountId: string | null;
  readonly detail: unknown;
}

/**
 * What the kitchen-preset contract needs beyond a working-copy world: the audit rows that name a kitchen, and a way to
 * have a preset the store made removed with the world. A world owns what it makes: `dispose` removes it.
 */
export interface KitchenPresetWorld extends WorkingCopyWorld {
  kitchenAuditRowsOf(
    designId: string,
  ): Promise<readonly StoredKitchenAuditRow[]>;
  /** The store made this preset, so the world removes it on `dispose`. */
  keepForCleanup(presetId: string): void;
}

export interface KitchenPresetContractOptions {
  readonly testTimeoutMs: number;
}

const DEAD_SESSION_KINDS = [
  "expired",
  "idle",
  "predates-a-password-change",
] as const;
const NOT_AN_ID = "../not-an-id";

/** A preset a store would keep: a valid document in its own room, and no typed name. */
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

/**
 * The assertions the fake and the live test database both answer for `recordPresetFromKitchen` (ADR 0186 decision 13,
 * ADR 0173 P-L3-3): the preset and its audit row are one write under the live session's account, a session that is not
 * live writes nothing, and a full library writes nothing and says so.
 */
export function describeKitchenPresetContract(
  suiteName: string,
  newWorld: () => Promise<KitchenPresetWorld>,
  options: KitchenPresetContractOptions,
): void {
  async function inWorld(
    run: (world: KitchenPresetWorld) => Promise<void>,
  ): Promise<void> {
    const world = await newWorld();
    try {
      await run(world);
    } finally {
      await world.dispose();
    }
  }

  async function record(
    world: KitchenPresetWorld,
    staff: StaffMember,
    kitchen: { designId: string; subjectAccountId: string | null },
  ): Promise<{ readonly id: string }> {
    const recorded = await world.store.recordPresetFromKitchen({
      session: staff.session,
      preset: aKitchenPreset(),
      kitchen,
    });
    world.keepForCleanup(recorded.id);
    return recorded;
  }

  async function expectNothingWritten(
    world: KitchenPresetWorld,
    staff: StaffMember,
    designId: string,
    liveBefore: readonly string[],
  ): Promise<void> {
    expect(await liveOrder(world.store)).toEqual(liveBefore);
    expect(await world.kitchenAuditRowsOf(designId)).toEqual([]);
    expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
  }

  const timeout = options.testTimeoutMs;

  describe(`${suiteName}: recordPresetFromKitchen`, () => {
    it(
      "commits a published preset and its preset-made-from-kitchen row together, under the account of the live session",
      async () => {
        await inWorld(async (world) => {
          const staff = await world.aStaffMember();
          const designId = world.aDesignId();
          const clientId = world.aDesignId();

          const { id } = await record(world, staff, {
            designId,
            subjectAccountId: clientId,
          });

          expect(await world.statusOf(id)).toBe("published");
          expect(await world.contentOf(id)).toMatchObject({
            revision: 1,
            typedName: null,
            documentShape: "L",
          });
          expect(await liveOrder(world.store)).toContain(id);
          expect(await world.kitchenAuditRowsOf(designId)).toEqual([
            {
              actorAccountId: staff.accountId,
              action: "preset-made-from-kitchen",
              subjectAccountId: clientId,
              detail: { presetId: id },
            },
          ]);
          expect(await world.auditEventsOf(staff.accountId)).toHaveLength(1);
        });
      },
      timeout,
    );

    it(
      "names no client for a kitchen that has none, and never puts the kitchen in the detail",
      async () => {
        await inWorld(async (world) => {
          const staff = await world.aStaffMember();
          const designId = world.aDesignId();

          const { id } = await record(world, staff, {
            designId,
            subjectAccountId: null,
          });

          const [row, ...others] = await world.kitchenAuditRowsOf(designId);
          expect(others).toEqual([]);
          expect(row).toMatchObject({
            subjectAccountId: null,
            detail: { presetId: id },
          });
          expect(JSON.stringify(row?.detail)).not.toContain(designId);
        });
      },
      timeout,
    );

    it(
      "takes the actor from the session and from nothing the caller passes: two members make two presets, each audited as its own",
      async () => {
        await inWorld(async (world) => {
          const first = await world.aStaffMember();
          const second = await world.aStaffMember();
          const designId = world.aDesignId();

          await record(world, first, { designId, subjectAccountId: null });
          await record(world, second, { designId, subjectAccountId: null });

          const actors = (await world.kitchenAuditRowsOf(designId)).map(
            ({ actorAccountId }) => actorAccountId,
          );
          expect([...actors].sort()).toEqual(
            [first.accountId, second.accountId].sort(),
          );
        });
      },
      timeout,
    );

    it(
      "writes nothing, no preset and no audit row, for a session that was revoked, and says not-recorded",
      async () => {
        await inWorld(async (world) => {
          const staff = await world.aStaffMemberWhoseSessionIsRevoked();
          const designId = world.aDesignId();
          const liveBefore = await liveOrder(world.store);

          const failure = await failureOf(
            world.store.recordPresetFromKitchen({
              session: staff.session,
              preset: aKitchenPreset(),
              kitchen: { designId, subjectAccountId: null },
            }),
          );

          expect(failure.failure).toBe("not-recorded");
          await expectNothingWritten(world, staff, designId, liveBefore);
        });
      },
      timeout,
    );

    it(
      "writes nothing when the session is revoked after the member was admitted and before the batch",
      async () => {
        await inWorld(async (world) => {
          const staff = await world.aStaffMember();
          const designId = world.aDesignId();
          const liveBefore = await liveOrder(world.store);
          await world.revoke(staff);

          const failure = await failureOf(
            world.store.recordPresetFromKitchen({
              session: staff.session,
              preset: aKitchenPreset(),
              kitchen: { designId, subjectAccountId: null },
            }),
          );

          expect(failure.failure).toBe("not-recorded");
          await expectNothingWritten(world, staff, designId, liveBefore);
        });
      },
      timeout,
    );

    it.each(DEAD_SESSION_KINDS)(
      "writes nothing for a session that is %s",
      async (kind) => {
        await inWorld(async (world) => {
          const staff = await world.aStaffMemberWhoseSessionIs(kind);
          const designId = world.aDesignId();
          const liveBefore = await liveOrder(world.store);

          const failure = await failureOf(
            world.store.recordPresetFromKitchen({
              session: staff.session,
              preset: aKitchenPreset(),
              kitchen: { designId, subjectAccountId: null },
            }),
          );

          expect(failure.failure).toBe("not-recorded");
          await expectNothingWritten(world, staff, designId, liveBefore);
        });
      },
      timeout,
    );

    it(
      "refuses a full library with PresetLibraryFullError, writing no preset and no audit row, and says not-recorded to a dead session first",
      async () => {
        await inWorld(async (world) => {
          const staff = await world.aStaffMember();
          const dead = await world.aStaffMemberWhoseSessionIsRevoked();
          const designId = world.aDesignId();
          const present = (await liveOrder(world.store)).length;
          for (let held = present; held < PRESET_LIBRARY_BOUND; held += 1) {
            await world.aPreset();
          }
          const liveBefore = await liveOrder(world.store);

          const refusal = await rejectionOf(
            world.store.recordPresetFromKitchen({
              session: staff.session,
              preset: aKitchenPreset(),
              kitchen: { designId, subjectAccountId: null },
            }),
          );
          const toDead = await failureOf(
            world.store.recordPresetFromKitchen({
              session: dead.session,
              preset: aKitchenPreset(),
              kitchen: { designId, subjectAccountId: null },
            }),
          );

          expect(refusal).toBeInstanceOf(PresetLibraryFullError);
          expect(toDead.failure).toBe("not-recorded");
          await expectNothingWritten(world, staff, designId, liveBefore);
          expect(liveBefore).toHaveLength(PRESET_LIBRARY_BOUND);
        });
      },
      timeout,
    );

    it(
      "keeps a library one short of full open: the last slot is taken, and the next save is refused",
      async () => {
        await inWorld(async (world) => {
          const staff = await world.aStaffMember();
          const designId = world.aDesignId();
          const present = (await liveOrder(world.store)).length;
          for (let held = present; held < PRESET_LIBRARY_BOUND - 1; held += 1) {
            await world.aPreset();
          }

          const { id } = await record(world, staff, {
            designId,
            subjectAccountId: null,
          });
          const refusal = await rejectionOf(
            world.store.recordPresetFromKitchen({
              session: staff.session,
              preset: aKitchenPreset(),
              kitchen: { designId, subjectAccountId: null },
            }),
          );

          expect(await liveOrder(world.store)).toContain(id);
          expect(refusal).toBeInstanceOf(PresetLibraryFullError);
          expect(await world.kitchenAuditRowsOf(designId)).toHaveLength(1);
        });
      },
      timeout,
    );

    it.each<readonly [string, () => unknown, StaffPresetRefusal]>([
      [
        "a kitchen id that is not an id",
        () => ({ designId: NOT_AN_ID, subjectAccountId: null }),
        "DESIGN_ID_NOT_WELL_FORMED",
      ],
      [
        "a client account id that is not an id",
        () => ({ designId: "d".repeat(21), subjectAccountId: NOT_AN_ID }),
        "ACCOUNT_ID_NOT_WELL_FORMED",
      ],
    ])(
      "refuses %s before any statement, writing nothing",
      async (_what, kitchenOf, refusal) => {
        await inWorld(async (world) => {
          const staff = await world.aStaffMember();
          const liveBefore = await liveOrder(world.store);

          const failure = await failureOf(
            world.store.recordPresetFromKitchen({
              session: staff.session,
              preset: aKitchenPreset(),
              kitchen: kitchenOf() as Parameters<
                typeof world.store.recordPresetFromKitchen
              >[0]["kitchen"],
            }),
          );

          expect(failure).toMatchObject({
            failure: "invalid-request",
            refusal,
          });
          expect(await liveOrder(world.store)).toEqual(liveBefore);
          expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
        });
      },
      timeout,
    );

    it(
      "refuses a preset the save would refuse (a height of nought) as content that is not storable, writing nothing",
      async () => {
        await inWorld(async (world) => {
          const staff = await world.aStaffMember();
          const designId = world.aDesignId();
          const liveBefore = await liveOrder(world.store);

          const failure = await failureOf(
            world.store.recordPresetFromKitchen({
              session: staff.session,
              preset: { ...aKitchenPreset(), heightMm: 0 },
              kitchen: { designId, subjectAccountId: null },
            }),
          );

          expect(failure).toMatchObject({
            failure: "invalid-request",
            refusal: "CONTENT_NOT_STORABLE",
          });
          await expectNothingWritten(world, staff, designId, liveBefore);
        });
      },
      timeout,
    );
  });
}
