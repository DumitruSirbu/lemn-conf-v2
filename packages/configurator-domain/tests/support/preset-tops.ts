// What an adapted preset gains over its tall bodies (ADR 0193 decision 6), read from two designs alone: the adaptation
// with the tops and the same adaptation without them (`withoutThePresetTops`, which needs the file's own `vi.mock`).
import { isDeepStrictEqual } from "node:util";

import { expect } from "vitest";

import {
  type Design,
  type DesignPlacement,
  type DesignRoom,
  type PresetAdaptation,
} from "../../src/index.js";
import { designWithout } from "./adapted-preset-kitchens.js";
import { bodiesOwedOneIn, isOverABodyOwedOne } from "./over-owed-body.js";

export type AdaptedOk = Extract<PresetAdaptation, { ok: true }>;

const LARGE_U_ENTERED_TOTAL_MM = 10_000;

/** The placements of `design` that `other` does not hold as they stand, and the ones of `other` that `design` lacks:
 *  a multiset difference over the whole placement (id, wall, along, y0, body). */
export function placementsDifferingBetween(
  design: Design,
  other: Design,
): {
  readonly onlyInDesign: readonly DesignPlacement[];
  readonly onlyInOther: readonly DesignPlacement[];
} {
  const unmatched = [...other.placements];
  const onlyInDesign: DesignPlacement[] = [];
  for (const placement of design.placements) {
    const index = unmatched.findIndex((candidate) =>
      isDeepStrictEqual(candidate, placement),
    );
    if (index === -1) onlyInDesign.push(placement);
    else unmatched.splice(index, 1);
  }
  return { onlyInDesign, onlyInOther: unmatched };
}

/** Whether `room` is a U whose entered walls total 10 000 mm or more, written out here and not read from the
 *  generator's own predicate: the back wall of such a room keeps its exception. */
export function isALargeU(room: DesignRoom): boolean {
  return (
    room.shape === "U" &&
    room.widthMm + room.depthMm + (room.wallCMm ?? 0) >=
      LARGE_U_ENTERED_TOTAL_MM
  );
}

/** The bodies of `design` that a wall body is owed over, with the declared top it stands on, leaving out wall A of a
 *  large U. */
export function bodiesOwedATopIn(
  design: Design,
): readonly { readonly body: DesignPlacement; readonly topMm: number }[] {
  return bodiesOwedOneIn(design).filter(
    ({ body }) => !(isALargeU(design.room) && body.wall === "A"),
  );
}

/** What stands over `body`'s whole span from `topMm` up: any placement on its wall that overlaps the span and begins
 *  at or above the top. */
export function standingOver(
  design: Design,
  body: DesignPlacement,
  topMm: number,
): readonly DesignPlacement[] {
  return design.placements.filter(
    (other) =>
      other.wall === body.wall &&
      other.y0Mm >= topMm &&
      other.alongMm - other.body.widthMm / 2 <
        body.alongMm + body.body.widthMm / 2 &&
      other.alongMm + other.body.widthMm / 2 >
        body.alongMm - body.body.widthMm / 2,
  );
}

/** The cabinets standing exactly over `body`: its span and its declared top. */
export function cabinetsExactlyOver(
  design: Design,
  body: DesignPlacement,
  topMm: number,
): readonly DesignPlacement[] {
  return standingOver(design, body, topMm).filter(
    (other) =>
      other.alongMm === body.alongMm &&
      other.body.widthMm === body.body.widthMm &&
      other.y0Mm === topMm,
  );
}

/** The top of the module grid, where a column's recorded space stops in a room at or above it: §2's last line. Stated
 *  here once for every oracle of the tops, and deliberately not imported from `generation/shell-design.ts`: an oracle
 *  that read the production constant would move with it and never notice the rule had changed. */
export const MODULE_GRID_TOP_MM = 2600;

/** `live` is `earlier` and nothing more than the cabinets over its tall bodies: the same answer (offered or not, and
 *  why), the same changes, every earlier placement still there unmoved, and each new placement a `wall-cabinet` on the
 *  declared top of a body that is owed one. The document's other fields stay as they were, except that the recorded
 *  space of a column that was given its cabinet may have risen to the room's ceiling or the module grid's top, whichever
 *  is lower (the owner's ruling for a preset saved under a lower ceiling, ADR 0193 decision 6, 2026-12-06). */
export function expectOnlyTheTopsDiffer(
  live: PresetAdaptation,
  earlier: PresetAdaptation,
  label: string,
): void {
  if (!live.ok || !earlier.ok) {
    expect(live, label).toStrictEqual(earlier);
    return;
  }
  expect(live.changes, label).toStrictEqual(earlier.changes);
  const { onlyInDesign, onlyInOther } = placementsDifferingBetween(
    live.design,
    earlier.design,
  );
  expect(onlyInOther, label).toEqual([]);
  for (const added of onlyInDesign) {
    expect(added.body.buildId, label).toBe("wall-cabinet");
    expect(isOverABodyOwedOne(live.design, added), label).toBe(true);
  }
  expect(
    { ...live.design, placements: [], columnExtents: undefined },
    label,
  ).toStrictEqual({
    ...earlier.design,
    placements: [],
    columnExtents: undefined,
  });
  expectOnlyTheToppedColumnsRecordedHigher(live.design, earlier.design, {
    added: onlyInDesign,
    label,
  });
}

/** Every column of `earlier` is still recorded in `live`, as it was but for the top of a column that was given a
 *  cabinet, which is the room's ceiling or the module grid's top, whichever is lower. */
function expectOnlyTheToppedColumnsRecordedHigher(
  live: Design,
  earlier: Design,
  tops: { readonly added: readonly DesignPlacement[]; readonly label: string },
): void {
  const reachMm = Math.min(live.room.heightMm, MODULE_GRID_TOP_MM);
  const entriesLive = live.columnExtents ?? [];
  const entriesEarlier = earlier.columnExtents ?? [];
  expect(entriesLive.length, tops.label).toBe(entriesEarlier.length);
  entriesEarlier.forEach((was, index) => {
    const now = entriesLive[index];
    const isTopped = tops.added.some(
      (cabinet) =>
        cabinet.wall === was.wall &&
        cabinet.alongMm === was.alongMm &&
        cabinet.body.widthMm === was.widthMm,
    );
    const expected = isTopped
      ? { ...was, topMm: Math.max(was.topMm, reachMm) }
      : was;
    expect(now, tops.label).toStrictEqual(expected);
  });
}

/** A preset as it was saved before the tops: every cabinet over a tall body removed, the columns kept as recorded. */
export function savedWithoutAnyTop(design: Design): Design {
  return designWithout(design, (placement) =>
    isOverABodyOwedOne(design, placement),
  );
}

/** `value`, or a thrown error naming what the test needed and did not find: a test never casts its way past `undefined`. */
export function required<Value>(
  value: Value | undefined,
  description: string,
): Value {
  if (value === undefined) throw new Error(`expected ${description}`);
  return value;
}
