// What a move should do, worked out from the document alone: the stored placements and the stored empty
// columns, never the command's own helpers. A second reading of the same rule, so a test that holds the command
// to it can fail when the command is wrong.
import type { DesignWall } from "../../src/design.js";
import { EXTRACTOR_HOOD_KIND } from "../../src/catalog.js";
import type { MoveSide } from "../../src/commands/rejection.js";
import type { PlacementRecord } from "../../src/void-engine.js";
import type { MoveWorld } from "./move-world.js";

const TOLERANCE_MM = 1e-6;

export interface OracleSpan {
  readonly leftMm: number;
  readonly rightMm: number;
  /** Placement ids filed under the column; empty for a gap. */
  readonly ids: readonly string[];
  readonly hasACorner: boolean;
}

export type MoveClass =
  | "selected-is-corner"
  | "wall-end"
  | "toward-corner"
  | "overlap"
  | "occupied"
  | "empty";

export interface OracleClassification {
  readonly kind: MoveClass;
  readonly selected: OracleSpan;
  readonly neighbour?: OracleSpan;
}

/** The refusal each class stands for; the two classes that are accepted stand for none. */
export const REFUSAL_OF_CLASS: Readonly<Record<MoveClass, string | undefined>> =
  {
    "selected-is-corner": "MOVE_CORNER_IS_STRUCTURAL",
    "wall-end": "MOVE_NO_NEIGHBOUR",
    "toward-corner": "MOVE_TOWARD_CORNER",
    overlap: "MOVE_COLUMNS_NOT_ALIGNED",
    occupied: undefined,
    empty: undefined,
  };

export function classifyMove(
  world: MoveWorld,
  record: PlacementRecord,
  towards: MoveSide,
): OracleClassification {
  const spans = spansOnWall(world, record.wall);
  const selected = spans.find((span) => span.ids.includes(record.id));
  if (!selected) throw new Error(`${record.id} stands in no column`);
  if (selected.hasACorner) return { kind: "selected-is-corner", selected };

  const abutting = spans.filter(
    (span) => span !== selected && abuts(span, selected, towards),
  );
  const neighbour = [...abutting].sort(
    (left, right) =>
      right.rightMm - right.leftMm - (left.rightMm - left.leftMm),
  )[0];
  if (!neighbour) return { kind: "wall-end", selected };
  if (abutting.some((span) => span.hasACorner)) {
    return { kind: "toward-corner", selected, neighbour };
  }
  const left = Math.min(selected.leftMm, neighbour.leftMm);
  const right = Math.max(selected.rightMm, neighbour.rightMm);
  const isAcross = spans.some(
    (span) =>
      span !== selected &&
      span !== neighbour &&
      Math.min(span.rightMm, right) - Math.max(span.leftMm, left) >
        TOLERANCE_MM,
  );
  if (isAcross) return { kind: "overlap", selected, neighbour };
  return {
    kind: neighbour.ids.length === 0 ? "empty" : "occupied",
    selected,
    neighbour,
  };
}

export function widthOf(span: OracleSpan): number {
  return span.rightMm - span.leftMm;
}

function abuts(
  span: OracleSpan,
  selected: OracleSpan,
  towards: MoveSide,
): boolean {
  const gap =
    towards === "higher"
      ? span.leftMm - selected.rightMm
      : selected.leftMm - span.rightMm;
  return Math.abs(gap) < TOLERANCE_MM;
}

/** Occupied columns from the stored placements grouped by the key each stands under, and gaps from the stored
 *  empty columns. A hood measures a column only when it is all the column holds. */
function spansOnWall(
  world: MoveWorld,
  wall: DesignWall,
): readonly OracleSpan[] {
  const keys = [
    ...new Set(
      world.records
        .filter((record) => record.wall === wall)
        .map((record) => record.col),
    ),
  ];
  const occupied = keys.map((key) => occupiedSpan(world, key));
  const gaps = (world.design.emptyColumns ?? [])
    .filter((entry) => entry.wall === wall)
    .map(
      (entry): OracleSpan => ({
        leftMm: entry.alongMm - entry.widthMm / 2,
        rightMm: entry.alongMm + entry.widthMm / 2,
        ids: [],
        hasACorner: false,
      }),
    );
  return [...occupied, ...gaps];
}

function occupiedSpan(world: MoveWorld, key: string): OracleSpan {
  const members = world.records.filter((record) => record.col === key);
  const bodies = members.filter(
    (member) => member.kind !== EXTRACTOR_HOOD_KIND,
  );
  const measured = (bodies.length > 0 ? bodies : members).map((member) => {
    const placement = world.design.placements.find(
      ({ id }) => id === member.id,
    );
    if (!placement) throw new Error(`no placement ${member.id}`);
    return placement;
  });
  return {
    leftMm: Math.min(...measured.map((p) => p.alongMm - p.body.widthMm / 2)),
    rightMm: Math.max(...measured.map((p) => p.alongMm + p.body.widthMm / 2)),
    ids: members.map((member) => member.id),
    hasACorner: members.some(
      (member) =>
        world.catalog.get(member.buildId)?.structuralReason === "corner",
    ),
  };
}
