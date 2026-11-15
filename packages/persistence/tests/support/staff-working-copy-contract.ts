import { describe, expect, it } from "vitest";

import type { StaffPresetRefusal } from "../../src/staff-preset-store.js";
import { failureOf } from "./staff-preset-store-contract.js";
import type { AttackWorld } from "./qa-m13-w1b-attack-contract.js";
import type { StaffMember } from "./staff-preset-store-contract.js";

/** One row of the binding table, as stored: read around the store. */
export interface StoredBinding {
  readonly presetId: string;
  readonly createdByAccountId: string;
}

/**
 * What the working-copy contract needs beyond a presets world: a design id as a route mints one, the table's own rows,
 * and the removal of a preset the way the owner's console would. A world removes the bindings it made on `dispose`.
 */
export interface WorkingCopyWorld extends AttackWorld {
  /** A design id of the shape a mint gives. No design row exists: the table has no foreign key. */
  aDesignId(): string;
  /** Every row of `preset_working_copies` for the design. At most one, by the primary key. */
  bindingRowsOf(designId: string): Promise<readonly StoredBinding[]>;
  removePreset(presetId: string): Promise<void>;
}

export interface WorkingCopyContractOptions {
  readonly testTimeoutMs: number;
}

const NOT_AN_ID = "../not-an-id";
const NO_SUCH_PRESET_ID = "Z".repeat(21);
const DEAD_SESSION_KINDS = [
  "expired",
  "idle",
  "predates-a-password-change",
] as const;

/**
 * The assertions the fake and the live test database both answer for the working-copy binding (`0033`): the actor is the
 * live session's, a design is bound once, only to a live preset, and a binding outlives its preset without answering for it.
 */
export function describeWorkingCopyContract(
  suiteName: string,
  newWorld: () => Promise<WorkingCopyWorld>,
  options: WorkingCopyContractOptions,
): void {
  async function inWorld(
    run: (world: WorkingCopyWorld) => Promise<void>,
  ): Promise<void> {
    const world = await newWorld();
    try {
      await run(world);
    } finally {
      await world.dispose();
    }
  }

  const timeout = options.testTimeoutMs;

  describe(`${suiteName}: bindWorkingCopy`, () => {
    it(
      "binds a design to a live preset under the account of the session, and answers the binding",
      async () => {
        await inWorld(async (world) => {
          const staff = await world.aStaffMember();
          const presetId = await world.aPreset();
          const designId = world.aDesignId();

          const result = await world.store.bindWorkingCopy({
            session: staff.session,
            designId,
            presetId,
          });

          expect(result).toEqual({ kind: "bound" });
          expect(await world.bindingRowsOf(designId)).toEqual([
            { presetId, createdByAccountId: staff.accountId },
          ]);
          expect(await world.store.bindingOf(designId)).toEqual({
            kind: "bound",
            presetId,
          });
        });
      },
      timeout,
    );

    it(
      "binds a hidden preset, which is live, and records each administrator's own account",
      async () => {
        await inWorld(async (world) => {
          const first = await world.aStaffMember();
          const second = await world.aStaffMember();
          const hidden = await world.aPreset({ status: "hidden" });
          const [firstDesign, secondDesign] = [
            world.aDesignId(),
            world.aDesignId(),
          ];

          const results = [
            await world.store.bindWorkingCopy({
              session: first.session,
              designId: firstDesign,
              presetId: hidden,
            }),
            await world.store.bindWorkingCopy({
              session: second.session,
              designId: secondDesign,
              presetId: hidden,
            }),
          ];

          expect(results).toEqual([{ kind: "bound" }, { kind: "bound" }]);
          expect(await world.bindingRowsOf(firstDesign)).toEqual([
            { presetId: hidden, createdByAccountId: first.accountId },
          ]);
          expect(await world.bindingRowsOf(secondDesign)).toEqual([
            { presetId: hidden, createdByAccountId: second.accountId },
          ]);
        });
      },
      timeout,
    );

    it(
      "refuses a second binding of a design, to the same preset or another, and keeps the first",
      async () => {
        await inWorld(async (world) => {
          const staff = await world.aStaffMember();
          const another = await world.aStaffMember();
          const first = await world.aPreset();
          const second = await world.aPreset();
          const designId = world.aDesignId();
          await world.store.bindWorkingCopy({
            session: staff.session,
            designId,
            presetId: first,
          });

          const toAnotherPreset = await world.store.bindWorkingCopy({
            session: another.session,
            designId,
            presetId: second,
          });
          const toTheSamePreset = await world.store.bindWorkingCopy({
            session: staff.session,
            designId,
            presetId: first,
          });

          expect([toAnotherPreset, toTheSamePreset]).toEqual([
            { kind: "already-bound" },
            { kind: "already-bound" },
          ]);
          expect(await world.bindingRowsOf(designId)).toEqual([
            { presetId: first, createdByAccountId: staff.accountId },
          ]);
        });
      },
      timeout,
    );

    it(
      "answers preset-not-found for a preset that is not there, writes nothing, and says so before already-bound",
      async () => {
        await inWorld(async (world) => {
          const staff = await world.aStaffMember();
          const presetId = await world.aPreset();
          const freeDesign = world.aDesignId();
          const boundDesign = world.aDesignId();
          await world.store.bindWorkingCopy({
            session: staff.session,
            designId: boundDesign,
            presetId,
          });

          const forFreeDesign = await world.store.bindWorkingCopy({
            session: staff.session,
            designId: freeDesign,
            presetId: NO_SUCH_PRESET_ID,
          });
          const forBoundDesign = await world.store.bindWorkingCopy({
            session: staff.session,
            designId: boundDesign,
            presetId: NO_SUCH_PRESET_ID,
          });

          expect([forFreeDesign, forBoundDesign]).toEqual([
            { kind: "preset-not-found" },
            { kind: "preset-not-found" },
          ]);
          expect(await world.bindingRowsOf(freeDesign)).toEqual([]);
          expect(await world.bindingRowsOf(boundDesign)).toEqual([
            { presetId, createdByAccountId: staff.accountId },
          ]);
        });
      },
      timeout,
    );

    it(
      "binds nothing and throws not-recorded when no live session stands behind the call",
      async () => {
        await inWorld(async (world) => {
          const presetId = await world.aPreset();
          // One at a time: the fake world moves its clock while it signs a member in.
          const dead: StaffMember[] = [
            await world.aStaffMemberWhoseSessionIsRevoked(),
          ];
          for (const kind of DEAD_SESSION_KINDS) {
            dead.push(await world.aStaffMemberWhoseSessionIs(kind));
          }

          for (const member of dead) {
            const designId = world.aDesignId();

            const failure = await failureOf(
              world.store.bindWorkingCopy({
                session: member.session,
                designId,
                presetId,
              }),
            );

            expect(failure.failure).toBe("not-recorded");
            expect(await world.bindingRowsOf(designId)).toEqual([]);
          }
        });
      },
      timeout,
    );

    it(
      "binds nothing and throws not-recorded for a session revoked after it was used",
      async () => {
        await inWorld(async (world) => {
          const staff = await world.aStaffMember();
          const presetId = await world.aPreset();
          const designId = world.aDesignId();
          await world.revoke(staff);

          const failure = await failureOf(
            world.store.bindWorkingCopy({
              session: staff.session,
              designId,
              presetId,
            }),
          );

          expect(failure.failure).toBe("not-recorded");
          expect(await world.bindingRowsOf(designId)).toEqual([]);
        });
      },
      timeout,
    );

    it.each([
      [
        "a design id of the wrong shape",
        "DESIGN_ID_NOT_WELL_FORMED",
        { designId: NOT_AN_ID },
      ],
      [
        "a preset id of the wrong shape",
        "PRESET_ID_NOT_WELL_FORMED",
        { presetId: NOT_AN_ID },
      ],
    ] satisfies [string, StaffPresetRefusal, object][])(
      "refuses %s before anything is written",
      async (_name, refusal, change) => {
        await inWorld(async (world) => {
          const staff = await world.aStaffMember();
          const presetId = await world.aPreset();
          const designId = world.aDesignId();

          const failure = await failureOf(
            world.store.bindWorkingCopy({
              session: staff.session,
              designId,
              presetId,
              ...change,
            }),
          );

          expect(failure).toMatchObject({
            failure: "invalid-request",
            refusal,
          });
          expect(await world.bindingRowsOf(designId)).toEqual([]);
        });
      },
      timeout,
    );

    it(
      "changes no preset and writes no audit row",
      async () => {
        await inWorld(async (world) => {
          const staff = await world.aStaffMember();
          const presetId = await world.aPreset({ sortPosition: 900_010 });
          const columnsBefore = await world.untouchedColumns();
          const contentBefore = await world.contentOf(presetId);
          const positionsBefore = await world.storedPositions();

          await world.store.bindWorkingCopy({
            session: staff.session,
            designId: world.aDesignId(),
            presetId,
          });

          expect(await world.untouchedColumns()).toEqual(columnsBefore);
          expect(await world.contentOf(presetId)).toEqual(contentBefore);
          expect(await world.storedPositions()).toEqual(positionsBefore);
          expect(await world.statusOf(presetId)).toBe("published");
          expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
        });
      },
      timeout,
    );

    it(
      "gives one of two concurrent bindings of the same design the row, and the other already-bound",
      async () => {
        await inWorld(async (world) => {
          const staff = await world.aStaffMember();
          const first = await world.aPreset();
          const second = await world.aPreset();
          const designId = world.aDesignId();

          const results = await Promise.all([
            world.store.bindWorkingCopy({
              session: staff.session,
              designId,
              presetId: first,
            }),
            world.anotherStore().bindWorkingCopy({
              session: staff.session,
              designId,
              presetId: second,
            }),
          ]);

          expect(results.map(({ kind }) => kind).sort()).toEqual([
            "already-bound",
            "bound",
          ]);
          const rows = await world.bindingRowsOf(designId);
          expect(rows).toHaveLength(1);
          const winner = results[0].kind === "bound" ? first : second;
          expect(rows[0]).toEqual({
            presetId: winner,
            createdByAccountId: staff.accountId,
          });
        });
      },
      timeout,
    );
  });

  describe(`${suiteName}: bindingOf`, () => {
    it(
      "answers none for a design that was never bound, and for ids of the wrong shape",
      async () => {
        await inWorld(async (world) => {
          expect(await world.store.bindingOf(world.aDesignId())).toEqual({
            kind: "none",
          });
          expect(await world.store.bindingOf(NOT_AN_ID)).toEqual({
            kind: "none",
          });
          expect(await world.store.bindingOf("")).toEqual({ kind: "none" });
        });
      },
      timeout,
    );

    it(
      "answers the preset while it is live, hidden or published, and asks no session",
      async () => {
        await inWorld(async (world) => {
          const staff = await world.aStaffMember();
          const presetId = await world.aPreset();
          const designId = world.aDesignId();
          await world.store.bindWorkingCopy({
            session: staff.session,
            designId,
            presetId,
          });
          await world.revoke(staff);
          const bound = { kind: "bound", presetId };

          expect(await world.store.bindingOf(designId)).toEqual(bound);
          await world.store.setVisibility({
            session: (await world.aStaffMember()).session,
            presetId,
            status: "hidden",
          });
          expect(await world.store.bindingOf(designId)).toEqual(bound);
        });
      },
      timeout,
    );

    it(
      "answers none once the preset is gone, though the binding row stays (no foreign key)",
      async () => {
        await inWorld(async (world) => {
          const staff = await world.aStaffMember();
          const presetId = await world.aPreset();
          const designId = world.aDesignId();
          await world.store.bindWorkingCopy({
            session: staff.session,
            designId,
            presetId,
          });

          await world.removePreset(presetId);

          expect(await world.store.bindingOf(designId)).toEqual({
            kind: "none",
          });
          expect(await world.bindingRowsOf(designId)).toEqual([
            { presetId, createdByAccountId: staff.accountId },
          ]);
        });
      },
      timeout,
    );

    it(
      "does not answer for another design's binding",
      async () => {
        await inWorld(async (world) => {
          const staff = await world.aStaffMember();
          const presetId = await world.aPreset();
          await world.store.bindWorkingCopy({
            session: staff.session,
            designId: world.aDesignId(),
            presetId,
          });

          expect(await world.store.bindingOf(world.aDesignId())).toEqual({
            kind: "none",
          });
        });
      },
      timeout,
    );
  });
}
