// Presets and rooms for the tests of what an adapted preset's refill takes into its last tile, and the one oracle they
// share: the adapted design WITH the absorb is the adapted design WITHOUT it, with exactly one change per wall, stated
// here from the absorb-off design and the preset alone. Nothing here reads the refill's own code to judge it.
//
// The absorb-off design is made by the caller with `withoutThePresetRefillAbsorb`, which needs the module mocked in the
// test file itself (`vi.mock` is hoisted per file, so this support cannot install it).
import { isDeepStrictEqual } from "node:util";

import {
  adaptPresetToRoom,
  buildKitchenLBodyCatalog,
  generateKitchen,
  presetRoomOf,
  cabinetDepthMmOf,
  type Design,
  type DesignPlacement,
  type DesignRoom,
  type DesignWall,
  type EmptyColumn,
  type PresetAdaptation,
  type PresetAdaptationChanges,
} from "../../src/index.js";
import {
  linearShellFloorRuns,
  lShellFloorRuns,
  uShellFloorRuns,
} from "../../src/generation/shell-design.js";
import {
  afterRemoving,
  inTheEditorsCanonicalForm,
  loadPresetWorld,
} from "../../src/preset/preset-world.js";
import { DOOR_BASE_BUILD_ID } from "../../src/generation/body-choice.js";
import { createFakeProbeFactory } from "./fake-probe.js";
import { bodiesOwedOneIn } from "./over-owed-body.js";
import { withoutThePresetRefillAbsorb } from "./preset-refill-absorb-switch.js";

export const ADAPTED_AT = "2026-12-05T10:00:00.000Z";
export const FILL_FLOOR_MM = 200;
export const STORAGE_WIDTH_MM = 600;

export type AdaptedOk = Extract<PresetAdaptation, { ok: true }>;

/** A kitchen generated for `room` at `cabinetDepthMm`, or undefined where the room does not compose. */
export function generatedKitchenOrUndefined(
  room: DesignRoom,
  cabinetDepthMm = 600,
): Design | undefined {
  const generated = generateKitchen({
    room,
    occurredAt: ADAPTED_AT,
    probeAt: createFakeProbeFactory(),
    newKitchenSettings: { cabinetDepthMm },
  });
  return generated.ok ? generated.design : undefined;
}

export function generatedKitchen(
  room: DesignRoom,
  cabinetDepthMm = 600,
): Design {
  const design = generatedKitchenOrUndefined(room, cabinetDepthMm);
  if (design === undefined) {
    throw new Error(`${JSON.stringify(room)} did not compose`);
  }
  return design;
}

export function adaptTo(preset: Design, room: DesignRoom): PresetAdaptation {
  return adaptPresetToRoom({
    preset: { id: "preset", ...presetRoomOf(preset), design: preset },
    room,
    occurredAt: ADAPTED_AT,
    probeAt: createFakeProbeFactory(),
  });
}

export function adaptedOrThrow(preset: Design, room: DesignRoom): AdaptedOk {
  const adapted = adaptTo(preset, room);
  if (!adapted.ok) throw new Error(`not offered: ${JSON.stringify(adapted)}`);
  return adapted;
}

/** The two adaptations the oracle compares. Needs the file's `vi.mock` of `preset/refill-tile-absorb.js`. */
export interface AdaptedBothWays {
  readonly live: PresetAdaptation;
  readonly off: PresetAdaptation;
}

export function adaptedBothWays(
  preset: Design,
  room: DesignRoom,
): AdaptedBothWays {
  return {
    live: adaptTo(preset, room),
    off: withoutThePresetRefillAbsorb(() => adaptTo(preset, room)),
  };
}

/** Each wall's floor run at the cabinet depth the design stands at: a deeper kitchen's wall B runs a whole 100 mm
 *  further than the shell's reference depth reads it, and the adapted design is returned at the preset's own depth. */
export function floorRunsAtDepth(
  room: DesignRoom,
  cabinetDepthMm: number,
): Partial<
  Record<DesignWall, { readonly startMm: number; readonly endMm: number }>
> {
  if (room.shape === "U") return uShellFloorRuns(room, cabinetDepthMm);
  if (room.shape === "L") return lShellFloorRuns(room, cabinetDepthMm);
  return { A: linearShellFloorRuns(room) };
}

export function endMmOf(member: { alongMm: number; widthMm: number }): number {
  return member.alongMm + member.widthMm / 2;
}

export function startMmOf(member: {
  alongMm: number;
  widthMm: number;
}): number {
  return member.alongMm - member.widthMm / 2;
}

function floorMembersOn(
  design: Design,
  wall: DesignWall,
): readonly DesignPlacement[] {
  return design.placements.filter(
    (member) => member.wall === wall && member.y0Mm === 0,
  );
}

function asSpan(member: DesignPlacement) {
  return { alongMm: member.alongMm, widthMm: member.body.widthMm };
}

/** What the absorb takes on one wall, read from the absorb-off design: its bare trailing floor column under the fill
 *  floor, the refill tile beside it (a body the preset does not hold as it stands), and the rest of that tile's column. */
interface TakenEnd {
  readonly wall: DesignWall;
  readonly bare: EmptyColumn;
  readonly takenByMm: number;
  readonly column: readonly DesignPlacement[];
}

function isTheRunsBareTrailingEnd(
  entry: EmptyColumn,
  wall: DesignWall,
  runEndMm: number,
): boolean {
  return (
    entry.wall === wall &&
    entry.y0Mm === 0 &&
    entry.widthMm < FILL_FLOOR_MM &&
    endMmOf(entry) >= runEndMm - 1 &&
    endMmOf(entry) <= runEndMm
  );
}

function isHeldByThePreset(member: DesignPlacement, preset: Design): boolean {
  return preset.placements.some((held) => isDeepStrictEqual(held, member));
}

/** The refill plans whole 600 mm storage tiles of the door base cabinet; the preset holds nothing like one as it
 *  stands, so a body that is one and is not the preset's was planned by the refill. */
function isARefillTile(member: DesignPlacement, preset: Design): boolean {
  return (
    member.body.buildId === DOOR_BASE_BUILD_ID &&
    member.body.widthMm === STORAGE_WIDTH_MM &&
    !isHeldByThePreset(member, preset)
  );
}

function takenEndsOf(
  preset: Design,
  room: DesignRoom,
  off: Design,
): readonly TakenEnd[] {
  const runs = floorRunsAtDepth(room, cabinetDepthMmOf(off));
  return (["A", "B", "C"] as const).flatMap((wall) => {
    const runEndMm = runs[wall]?.endMm;
    if (runEndMm === undefined) return [];
    const bare = (off.emptyColumns ?? []).find((entry) =>
      isTheRunsBareTrailingEnd(entry, wall, runEndMm),
    );
    if (bare === undefined) return [];
    const beside = floorMembersOn(off, wall).find(
      (member) => endMmOf(asSpan(member)) === startMmOf(bare),
    );
    if (beside === undefined || !isARefillTile(beside, preset)) return [];
    return [
      {
        wall,
        bare,
        takenByMm: bare.widthMm,
        column: off.placements.filter(
          (member) =>
            member.wall === wall &&
            member.alongMm === beside.alongMm &&
            member.body.widthMm === beside.body.widthMm,
        ),
      },
    ];
  });
}

function isInColumn(member: DesignPlacement, end: TakenEnd): boolean {
  return end.column.includes(member);
}

function widenedBy(member: DesignPlacement, growthMm: number): DesignPlacement {
  return {
    ...member,
    alongMm: member.alongMm + growthMm / 2,
    body: { ...member.body, widthMm: member.body.widthMm + growthMm },
  };
}

function withTheEndsTaken(
  placements: readonly DesignPlacement[],
  ends: readonly TakenEnd[],
) {
  return placements.map((member) => {
    const end = ends.find((candidate) => isInColumn(member, candidate));
    return end === undefined ? member : widenedBy(member, end.takenByMm);
  });
}

function withTheAdditionsWidened(
  added: PresetAdaptationChanges["added"],
  ends: readonly TakenEnd[],
): PresetAdaptationChanges["added"] {
  const widened = [...added];
  for (const end of ends) {
    for (const member of end.column) {
      const index = widened
        .map(
          (entry) =>
            entry.wall === end.wall &&
            entry.y0Mm === member.y0Mm &&
            entry.widthMm === member.body.widthMm,
        )
        .lastIndexOf(true);
      const entry = widened[index];
      if (entry !== undefined) {
        widened[index] = { ...entry, widthMm: entry.widthMm + end.takenByMm };
      }
    }
  }
  return widened;
}

/** What the absorb-on adaptation must be, from the absorb-off one: each taken end's tile column `r` wider and `r/2`
 *  further out, its bare floor column gone, the changes' widths for it widened, and not one other field different. */
export interface ExpectedAbsorb {
  readonly design: Design;
  readonly changes: PresetAdaptationChanges;
  readonly takenWalls: readonly DesignWall[];
}

/** A document with nothing recorded carries no list at all, not an empty one. */
function withoutAnEmptyList<Key extends string>(
  key: Key,
  list: readonly EmptyColumn[] | undefined,
): Partial<Record<Key, EmptyColumn[]>> {
  return list === undefined || list.length === 0
    ? {}
    : ({ [key]: [...list] } as Record<Key, EmptyColumn[]>);
}

export function expectedAbsorbFrom(
  preset: Design,
  room: DesignRoom,
  off: AdaptedOk,
): ExpectedAbsorb {
  const ends = takenEndsOf(preset, room, off.design);
  const isTaken = (entry: EmptyColumn) =>
    ends.some((end) => end.bare === entry);
  const isExtentOfAColumn = (extent: {
    wall: DesignWall;
    alongMm: number;
    widthMm: number;
  }) =>
    ends.some((end) =>
      end.column.some(
        (member) =>
          member.wall === extent.wall &&
          member.alongMm === extent.alongMm &&
          member.body.widthMm === extent.widthMm,
      ),
    );
  const offWithoutEmptyColumns = { ...off.design };
  delete offWithoutEmptyColumns.emptyColumns;
  const extents = off.design.columnExtents;
  return {
    design: {
      ...offWithoutEmptyColumns,
      placements: withTheEndsTaken(off.design.placements, ends),
      ...withoutAnEmptyList(
        "emptyColumns",
        off.design.emptyColumns?.filter((entry) => !isTaken(entry)),
      ),
      ...(extents === undefined
        ? {}
        : {
            columnExtents: extents.map((extent) => {
              const end = ends.find(
                (candidate) =>
                  candidate.wall === extent.wall && isExtentOfAColumn(extent),
              );
              return end === undefined
                ? extent
                : {
                    ...extent,
                    alongMm: extent.alongMm + end.takenByMm / 2,
                    widthMm: extent.widthMm + end.takenByMm,
                  };
            }),
          }),
    },
    changes: {
      ...off.changes,
      added: withTheAdditionsWidened(off.changes.added, ends),
    },
    takenWalls: ends.map(({ wall }) => wall),
  };
}

/** `design` as a customer who deleted every body `isDeleted` names would have saved it: the columns stay as recorded
 *  empty space, in the editor's canonical form. */
export function designWithout(
  design: Design,
  isDeleted: (placement: DesignPlacement) => boolean,
): Design {
  let world = loadPresetWorld({
    design,
    catalog: buildKitchenLBodyCatalog(cabinetDepthMmOf(design)),
  });
  for (const { id } of design.placements.filter(isDeleted)) {
    const step = afterRemoving(world, {
      placementId: id,
      occurredAt: ADAPTED_AT,
    });
    if (!step.ok)
      throw new Error(`could not remove ${id}: ${step.refusalCode}`);
    world = step.world;
  }
  return inTheEditorsCanonicalForm(world);
}

/** `design` with every body of the named build ids cleared, and the cabinet the generator hung over each of them
 *  (ADR 0193), so the free end the customer cleared is clear at every level, as a preset saved before that rule is. */
export function designWithoutBodies(
  design: Design,
  buildIds: readonly string[],
): Design {
  const clearedTops = bodiesOwedOneIn(design).filter(({ body }) =>
    buildIds.includes(body.body.buildId),
  );
  const isACabinetOverACleared = (placement: DesignPlacement) =>
    clearedTops.some(
      ({ body, topMm }) =>
        body.wall === placement.wall &&
        body.alongMm === placement.alongMm &&
        body.body.widthMm === placement.body.widthMm &&
        topMm === placement.y0Mm,
    );
  return designWithout(
    design,
    (placement) =>
      buildIds.includes(placement.body.buildId) ||
      isACabinetOverACleared(placement),
  );
}
