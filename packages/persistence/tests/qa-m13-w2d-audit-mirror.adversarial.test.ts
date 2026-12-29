// The fake preset store commits each audit row to the fake audit log it is given (M13 W2d). What is under attack is the
// "exactly once per real change, never on a refusal" half of that: over an arbitrary sequence of every operation, in
// every outcome the contract names (a dead session, an unknown preset, a stale order or revision, a room that is not the
// preset's, a refused audit row, a request the store refuses), the audit log the page reads must equal the audit rows the
// preset store holds, and must grow by one row for a change and by none for anything else.
import { fc } from "@fast-check/vitest";
import {
  PRESET_AUDIT_ACTIONS,
  isPresetAuditAction,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import type { PresetShape } from "../src/preset-repository.js";
import { newFakeStaffPresetWorld } from "./support/fake-staff-preset-world.js";
import type { FakeStaffPresetWorld } from "./support/fake-staff-preset-world.js";
import type { StaffMember } from "./support/staff-preset-store-contract.js";
import { A_PNG, designInRoomOf } from "./support/staff-preset-fixtures.js";

const FIRST_PAGE = {
  actorAccountId: null,
  action: null,
  occurredFrom: null,
  occurredBefore: null,
  page: 1,
} as const;

const SHAPES: readonly PresetShape[] = ["linear", "L", "U"];
const CHANGE_KINDS = new Set(["changed", "moved", "deleted", "replaced"]);

type Operation =
  | {
      readonly kind: "visibility";
      readonly target: number;
      readonly hide: boolean;
    }
  | {
      readonly kind: "move";
      readonly target: number;
      readonly toPosition: number;
      readonly isOrderStale: boolean;
    }
  | {
      readonly kind: "delete";
      readonly target: number;
      readonly isOrderStale: boolean;
    }
  | {
      readonly kind: "replace";
      readonly target: number;
      readonly isRevisionStale: boolean;
      readonly isRoomOther: boolean;
    }
  | { readonly kind: "bind"; readonly target: number };

interface Modifiers {
  readonly isSessionDead: boolean;
  readonly isAuditRowRefused: boolean;
}

const arbitraryOperation: fc.Arbitrary<Operation & Modifiers> = fc
  .oneof(
    fc.record({
      kind: fc.constant("visibility" as const),
      target: fc.nat(5),
      hide: fc.boolean(),
    }),
    fc.record({
      kind: fc.constant("move" as const),
      target: fc.nat(5),
      toPosition: fc.integer({ min: 0, max: 6 }),
      isOrderStale: fc.boolean(),
    }),
    fc.record({
      kind: fc.constant("delete" as const),
      target: fc.nat(5),
      isOrderStale: fc.boolean(),
    }),
    fc.record({
      kind: fc.constant("replace" as const),
      target: fc.nat(5),
      isRevisionStale: fc.boolean(),
      isRoomOther: fc.boolean(),
    }),
    fc.record({ kind: fc.constant("bind" as const), target: fc.nat(5) }),
  )
  .chain((operation) =>
    fc
      .record({
        isSessionDead: fc.boolean(),
        isAuditRowRefused: fc.boolean(),
      })
      .map((modifiers) => ({ ...operation, ...modifiers })),
  );

interface Scene {
  readonly world: FakeStaffPresetWorld;
  readonly staff: StaffMember;
  readonly deadStaff: StaffMember;
}

async function aScene(presetCount: number): Promise<Scene> {
  const world = newFakeStaffPresetWorld();
  const staff = await world.aStaffMember();
  const deadStaff = await world.aStaffMemberWhoseSessionIsRevoked();
  for (let index = 0; index < presetCount; index += 1) {
    await world.aPreset({
      shape: SHAPES[index % SHAPES.length] ?? "L",
      ...(index % 2 === 0 ? { typedName: `Preset ${String(index)}` } : {}),
      sortPosition: index + 1,
    });
  }
  return { world, staff, deadStaff };
}

async function liveOrderOf(world: FakeStaffPresetWorld): Promise<string[]> {
  const listing = await world.store.listLive();
  if (listing.kind !== "listed")
    throw new Error("the scene has too many presets");
  return listing.presets.map(({ id }) => id);
}

/** The outcome of one operation: the kind the store answered, or "threw" for a refusal it throws. */
async function perform(
  scene: Scene,
  operation: Operation & Modifiers,
): Promise<string> {
  const { world } = scene;
  const session = (operation.isSessionDead ? scene.deadStaff : scene.staff)
    .session;
  const order = await liveOrderOf(world);
  const presetId = order[operation.target] ?? "N".repeat(21);
  const stale = [...order].reverse();
  if (operation.isAuditRowRefused) world.fake.refuseNextAuditRow();
  try {
    switch (operation.kind) {
      case "visibility":
        return (
          await world.store.setVisibility({
            session,
            presetId,
            status: operation.hide ? "hidden" : "published",
          })
        ).kind;
      case "move":
        return (
          await world.store.moveTo({
            session,
            presetId,
            toPosition: operation.toPosition,
            expectedOrder: operation.isOrderStale ? stale : order,
          })
        ).kind;
      case "delete":
        return (
          await world.store.deletePreset({
            session,
            presetId,
            expectedOrder: operation.isOrderStale ? stale : order,
          })
        ).kind;
      case "replace": {
        const held = world.fake.heldPresets().find(({ id }) => id === presetId);
        const shape = held?.shape ?? "L";
        const otherShape = SHAPES.find((candidate) => candidate !== shape);
        return (
          await world.store.replaceContent({
            session,
            presetId,
            expectedRevision:
              (held?.contentRevision ?? 1) +
              (operation.isRevisionStale ? 1 : 0),
            design: designInRoomOf(
              operation.isRoomOther ? (otherShape ?? "L") : shape,
            ),
            thumbnail: A_PNG,
            thumbnailType: "image/png",
          })
        ).kind;
      }
      case "bind":
        return (
          await world.store.bindWorkingCopy({
            session,
            designId: world.aDesignId(),
            presetId,
          })
        ).kind;
    }
  } catch {
    return "threw";
  }
}

function auditLogRows(world: FakeStaffPresetWorld) {
  return world.audit.heldEvents().map(({ actorAccountId, action, detail }) => ({
    actorAccountId,
    action,
    detail,
  }));
}

function storeAuditRows(world: FakeStaffPresetWorld) {
  return world.fake.heldAuditEvents().map(({ actorAccountId, entry }) => ({
    actorAccountId,
    action: entry.action,
    detail: { ...entry.detail },
  }));
}

describe("the fake audit log mirrors the fake preset store's own audit rows", () => {
  it("holds, after every operation of an arbitrary sequence, exactly the rows the store holds, one more per change and none per refusal", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 4 }),
        fc.array(arbitraryOperation, { minLength: 1, maxLength: 12 }),
        async (presetCount, operations) => {
          const scene = await aScene(presetCount);
          for (const operation of operations) {
            const rowsBefore = scene.world.audit.heldEvents().length;

            const outcome = await perform(scene, operation);

            const rowsAfter = scene.world.audit.heldEvents().length;
            expect(
              rowsAfter - rowsBefore,
              JSON.stringify([operation, outcome]),
            ).toBe(CHANGE_KINDS.has(outcome) ? 1 : 0);
            expect(auditLogRows(scene.world)).toEqual(
              storeAuditRows(scene.world),
            );
          }
        },
      ),
      { numRuns: 150 },
    );
  });

  it("writes only preset actions to the log, each as a row the page can name", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(arbitraryOperation, { minLength: 1, maxLength: 10 }),
        async (operations) => {
          const scene = await aScene(4);
          for (const operation of operations) await perform(scene, operation);

          const page = await scene.world.audit.page(
            FIRST_PAGE,
            "sent-or-owned",
          );

          expect(page.total).toBe(scene.world.audit.heldEvents().length);
          for (const event of page.events) {
            expect(event.reading.kind).toBe("recognised");
            expect(event.design).toBeNull();
            expect(event.subject).toBeNull();
            expect(event.preset).not.toBeNull();
          }
          for (const held of scene.world.audit.heldEvents()) {
            expect(isPresetAuditAction(held.action)).toBe(true);
          }
        },
      ),
      { numRuns: 60 },
    );
  });

  it("answers a filter on an action with the rows of that action only, and every action's rows when asked in turn", async () => {
    const scene = await aScene(3);
    const { world, staff } = scene;
    const [first, second, third] = await liveOrderOf(world);
    const order = await liveOrderOf(world);
    await world.store.setVisibility({
      session: staff.session,
      presetId: first ?? "",
      status: "hidden",
    });
    await world.store.setVisibility({
      session: staff.session,
      presetId: first ?? "",
      status: "published",
    });
    await world.store.moveTo({
      session: staff.session,
      presetId: third ?? "",
      toPosition: 1,
      expectedOrder: order,
    });
    await world.store.replaceContent({
      session: staff.session,
      presetId: second ?? "",
      expectedRevision: 1,
      design: designInRoomOf("L"),
      thumbnail: A_PNG,
      thumbnailType: "image/png",
    });
    const afterMove = await liveOrderOf(world);
    await world.store.deletePreset({
      session: staff.session,
      presetId: first ?? "",
      expectedOrder: afterMove,
    });
    const expectedCounts = new Map<string, number>([
      ["preset-hidden", 1],
      ["preset-shown", 1],
      ["preset-moved", 1],
      ["preset-edited", 1],
      ["preset-deleted", 1],
      ["preset-made-from-kitchen", 0],
    ]);

    for (const action of PRESET_AUDIT_ACTIONS) {
      const page = await world.audit.page(
        { ...FIRST_PAGE, action },
        "sent-or-owned",
      );

      expect(page.total, action).toBe(expectedCounts.get(action));
      expect(
        page.events.map(({ reading }) =>
          reading.kind === "recognised" ? reading.entry.action : reading.action,
        ),
        action,
      ).toEqual(Array.from({ length: page.total }, () => action));
    }
  });
});
