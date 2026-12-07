// What the *Extinde* tests share: a world in the shape `setWidth` and `positionActionsFor` both take, the offers a
// selection gets, the command run at a width with an optional funding side, and the empty column a side abuts, read
// through the production lookup so a "no offer" witness can first prove a gap was there to be offered.
import type { CommandResult } from "../../src/commands/command-result.js";
import { alongWallM } from "../../src/commands/along-wall.js";
import type { MoveSide } from "../../src/commands/rejection.js";
import { setWidth } from "../../src/commands/set-width.js";
import type { Side } from "../../src/commands/width-resize-model.js";
import type { Design } from "../../src/design.js";
import {
  positionActionsFor,
  type ExtendOffers,
} from "../../src/queries/position-actions.js";
import {
  derivePlacementRecords,
  type BodyCatalog,
  type Column,
  type PlacementRecord,
} from "../../src/void-engine.js";
import { createFakeProbe } from "./fake-probe.js";
import { clearing, fixtureWorld, type FixtureColumn } from "./move-fixtures.js";
import { MOVE_OCCURRED_AT, type MoveWorld } from "./move-world.js";

export interface ExtendWorld {
  readonly design: Design;
  readonly catalog: BodyCatalog;
  readonly columns: ReadonlyMap<string, Column>;
}

/** The side `setWidth` funds from for each domain side the query is keyed by: `higher` is +along, `right`.
 *  Deliberately independent of the query, which publishes the side on each offer: it is the oracle an offer's
 *  `fundFrom` is checked against, and the side a test uses to ask the command about a width the query did not
 *  offer. A test that applies an offer reads `offer.fundFrom` instead. */
export const FUND_FROM: Readonly<Record<MoveSide, Side>> = {
  lower: "left",
  higher: "right",
};

export { MOVE_SIDES } from "../../src/queries/position-actions.js";

export function extendWorldOf(world: MoveWorld): ExtendWorld {
  return {
    design: world.design,
    catalog: world.catalog,
    columns: world.recordedColumns,
  };
}

/** The offers the panel would be given, with a probe: without one the query publishes none, and a test that forgot
 *  it would pass for the wrong reason. */
export function offersFor(
  world: ExtendWorld,
  placementId: string,
): ExtendOffers {
  const actions = positionActionsFor({
    ...world,
    target: { kind: "placement", id: placementId },
    probe: createFakeProbe({ catalog: world.catalog }),
  });
  if (!actions?.extend) throw new Error(`no extend half for ${placementId}`);
  return actions.extend;
}

export function growTo(
  world: ExtendWorld,
  placementId: string,
  widthMm: number,
  fundFrom?: Side,
): CommandResult {
  return setWidth({
    ...world,
    target: { kind: "placement", id: placementId },
    widthMm,
    ...(fundFrom === undefined ? {} : { fundFrom }),
    probe: createFakeProbe({ catalog: world.catalog }),
    occurredAt: MOVE_OCCURRED_AT,
  });
}

/** The empty column `setWidth`'s own scan would find beside the selection's column on `side`, restated: a column
 *  of the same wall that no placement is filed under, whose facing edge meets the run's edge. The run's extent is
 *  read off the stored placements (a hood overhangs and is left out), so this works for a body that is not
 *  resizable and has no column plan. The widest wins, as in the command. */
export function gapBeside(
  world: ExtendWorld,
  placementId: string,
  side: MoveSide,
): Column | undefined {
  const records = derivePlacementRecords(world.design, world.catalog);
  const record = records.find(({ id }) => id === placementId);
  if (!record) throw new Error(`no placement ${placementId}`);
  const extent = extentOf(world, records, record);
  const sharedEdgeM =
    (side === "higher" ? extent.rightMm : extent.leftMm) / MM_PER_M;
  const occupied = new Set(records.map(({ col }) => col));
  return [...world.columns.values()]
    .filter((column) => {
      const centreM = alongWallM(column.wall, column);
      const facingEdgeM =
        side === "higher" ? centreM - column.w / 2 : centreM + column.w / 2;
      return (
        column.wall === record.wall &&
        !occupied.has(column.key) &&
        Math.abs(facingEdgeM - sharedEdgeM) < EDGE_TOLERANCE_M
      );
    })
    .sort(
      (first, second) =>
        second.w - first.w || first.key.localeCompare(second.key),
    )[0];
}

/** The width of the column the selection stands in: its members' union, never the selected member's own. */
export function columnExtentMm(
  world: ExtendWorld,
  placementId: string,
): number {
  const records = derivePlacementRecords(world.design, world.catalog);
  const record = records.find(({ id }) => id === placementId);
  if (!record) throw new Error(`no placement ${placementId}`);
  const { leftMm, rightMm } = extentOf(world, records, record);
  return rightMm - leftMm;
}

function extentOf(
  world: ExtendWorld,
  records: readonly PlacementRecord[],
  record: PlacementRecord,
): { readonly leftMm: number; readonly rightMm: number } {
  const memberIds = new Set(
    records
      .filter(({ col, kind }) => col === record.col && kind !== HOOD_KIND)
      .map(({ id }) => id),
  );
  const members = world.design.placements.filter(({ id }) => memberIds.has(id));
  return {
    leftMm: Math.min(
      ...members.map(({ alongMm, body }) => alongMm - body.widthMm / 2),
    ),
    rightMm: Math.max(
      ...members.map(({ alongMm, body }) => alongMm + body.widthMm / 2),
    ),
  };
}

const HOOD_KIND = "extractor_hood";
const MM_PER_M = 1000;
const EDGE_TOLERANCE_M = 1e-6;

/** `X`, a column `widthMm` wide, with `gapMm` of cleared column on its +along side, on a wall that holds nothing
 *  else. Both bodies of `X` ('fit' rows) take any width the stepper asks. */
export function runBesideAGap(widthMm: number, gapMm: number): ExtendWorld {
  const columns: FixtureColumn[] = [
    { id: "X", alongMm: 300 + widthMm / 2, widthMm },
    { id: "G", alongMm: 300 + widthMm + gapMm / 2, widthMm: gapMm },
  ];
  return extendWorldOf(clearing(fixtureWorld(columns), ["G-base", "G-wall"]));
}
