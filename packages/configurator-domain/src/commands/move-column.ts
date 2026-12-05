// ADR 0191: a selected cabinet moves by swapping its whole column with the abutting one, in the direction
// asked. The command translates and rebuilds nothing: every member of the lower column moves by the higher
// column's width and every member of the higher one by minus the lower's, so the pair's union is conserved,
// each body keeps its build, width, height, finish and handle (so the price is unchanged), and each frozen
// column keeps its `regions`, `top`, `d` and `ry` under its new key. A hood travels with its column.
import type { Design, DesignPlacement } from "../design.js";
import { mergeAdjacentEmptyColumns } from "../merge-empty-columns.js";
import { toMetres } from "../millimetres.js";
import { alongWallPosition, deriveColumnKeyAt } from "../module-grid.js";
import {
  derivePlacementRecords,
  withCurrentFullHeightMembers,
  type BodyCatalog,
  type Column,
  type PlacementRecord,
} from "../void-engine.js";
import {
  isValidOccurredAt,
  refuse,
  succeedWith,
  withPlacements,
  type ColumnsMovedEffect,
  type CommandResult,
  type CommandTarget,
} from "./command-result.js";
import type { MoveContext } from "./move-context.js";
import {
  resolveSwapPair,
  spanWidthMm,
  type ColumnSpan,
  type SwapPair,
} from "./move-neighbour.js";
import {
  carriesAHoodOffTheWall,
  createsAHoodOverGap,
  createsAHoodOverlap,
} from "./move-hood-overlap.js";
import { looseCentreMm } from "./plan-width-funding.js";
import type { MoveSide, RejectionDetail } from "./rejection.js";
import { describeRecordLabel, isHood } from "./resolve-column-members.js";
import {
  bodiesUnderOpenings,
  opensAnOpeningOverABody,
  refuseColumnDrift,
} from "./validate-width-result.js";
import type { Resolved } from "./width-resize-model.js";

export interface MoveColumnInput {
  readonly design: Design;
  readonly catalog: BodyCatalog;
  /** ADR 0011 Gap D's frozen extents in their recorded face (ADR 0090 Amendment B), as `setWidth` takes them. */
  readonly columns: ReadonlyMap<string, Column>;
  readonly target: CommandTarget;
  readonly towards: MoveSide;
  readonly occurredAt: string;
}

export type MoveColumnResult = CommandResult<ColumnsMovedEffect>;

/** One column of the pair, with where its frozen extent is going. */
interface ColumnShift {
  readonly span: ColumnSpan;
  readonly column: Column;
  readonly deltaMm: number;
  readonly newCentreMm: number;
  readonly newKey: string;
}

/** The whole move, decided and checked for whole millimetres and key collisions, not yet written. */
interface Translation {
  readonly shifts: readonly [ColumnShift, ColumnShift];
  /** Every moved placement as it will be written, in the design's own order. */
  readonly movedPlacements: ReadonlyMap<string, DesignPlacement>;
}

interface MovedState {
  readonly context: MoveContext;
  readonly translation: Translation;
  /** The design as the move would write it, and its records. */
  readonly design: Design;
  readonly after: readonly PlacementRecord[];
  readonly columns: ReadonlyMap<string, Column>;
}

export function moveColumn(input: MoveColumnInput): MoveColumnResult {
  const context = openMoveContext(input);
  if (!context.ok) return refuse(input.design, context.detail);
  const pair = resolveSwapPair(context.value);
  if (!pair.ok) return refuse(input.design, pair.detail);
  const translation = planTranslation(context.value, pair.value);
  if (!translation.ok) return refuse(input.design, translation.detail);
  return applyTranslation(context.value, translation.value);
}

function openMoveContext(input: MoveColumnInput): Resolved<MoveContext> {
  const { design, catalog, target } = input;
  if (target.kind === "void") return failed("VOID_SELECTED");
  if (!isValidOccurredAt(input.occurredAt))
    return failed("INVALID_OCCURRED_AT");
  const records = derivePlacementRecords(design, catalog);
  const record = records.find((candidate) => candidate.id === target.id);
  if (!record) return failed("TARGET_NOT_FOUND");
  return {
    ok: true,
    value: {
      design,
      catalog,
      columns: input.columns,
      records,
      record,
      label: describeRecordLabel(catalog, record),
      towards: input.towards,
      occurredAt: input.occurredAt,
    },
  };
}

function failed(
  code: "VOID_SELECTED" | "INVALID_OCCURRED_AT" | "TARGET_NOT_FOUND",
): Resolved<never> {
  return { ok: false, detail: { code, params: {} } };
}

/** Whole millimetres first, then collisions: a fractional centre means the move was never well formed. */
function planTranslation(
  context: MoveContext,
  pair: SwapPair,
): Resolved<Translation> {
  const lower = shiftOf(pair.lower, spanWidthMm(pair.higher));
  const higher = shiftOf(pair.higher, -spanWidthMm(pair.lower));
  if (!lower || !higher) {
    return {
      ok: false,
      detail: { code: "COLUMN_MISMATCH", params: { label: context.label } },
    };
  }
  const shifts = [lower, higher] as const;
  const movedPlacements = translatedPlacements(context.design, shifts);
  const fractional = firstFractional(movedPlacements, shifts);
  if (fractional) return { ok: false, detail: fractional };
  if (hasCollidingKey(context, shifts)) {
    return {
      ok: false,
      detail: { code: "MOVE_KEY_COLLISION", params: { label: context.label } },
    };
  }
  return { ok: true, value: { shifts, movedPlacements } };
}

/** Where a column's frozen extent goes: the same distance its members go. `undefined` for a body filed
 *  under a key the frozen map does not hold. */
function shiftOf(span: ColumnSpan, deltaMm: number): ColumnShift | undefined {
  const { column } = span;
  if (!column) return undefined;
  const newCentreMm = looseCentreMm(column) + deltaMm;
  return {
    span,
    column,
    deltaMm,
    newCentreMm,
    newKey: deriveColumnKeyAt(column.wall, toMetres(newCentreMm)),
  };
}

function translatedPlacements(
  design: Design,
  shifts: readonly ColumnShift[],
): ReadonlyMap<string, DesignPlacement> {
  const deltaMmById = new Map(
    shifts.flatMap((shift) =>
      shift.span.members.map((member) => [member.id, shift.deltaMm] as const),
    ),
  );
  return new Map(
    design.placements.flatMap((placement) => {
      const deltaMm = deltaMmById.get(placement.id);
      if (deltaMm === undefined) return [];
      const moved = { ...placement, alongMm: placement.alongMm + deltaMm };
      return [[placement.id, moved] as const];
    }),
  );
}

/** Every coordinate this move writes must be a whole millimetre; none is ever rounded (§2). */
function firstFractional(
  movedPlacements: ReadonlyMap<string, DesignPlacement>,
  shifts: readonly ColumnShift[],
): RejectionDetail | undefined {
  const written = [
    ...[...movedPlacements.values()].map((placement) => ({
      field: "alongMm",
      valueMm: placement.alongMm,
    })),
    ...shifts.map((shift) => ({
      field: "centreMm",
      valueMm: shift.newCentreMm,
    })),
  ];
  const fractional = written.find(({ valueMm }) => !Number.isInteger(valueMm));
  return fractional && { code: "NON_INTEGER_MILLIMETRES", params: fractional };
}

function applyTranslation(
  context: MoveContext,
  translation: Translation,
): MoveColumnResult {
  const design = writeTranslation(context, translation);
  const after = derivePlacementRecords(design, context.catalog);
  const columns = columnsAfterTheMove(context, translation, after);
  const state: MovedState = { context, translation, design, after, columns };
  const refusal = refuseAnUnsoundMove(state);
  if (refusal) return refuse(context.design, refusal);
  return succeedWith(design, movedEffect(state));
}

function writeTranslation(
  context: MoveContext,
  translation: Translation,
): Design {
  return withPlacements(
    context.design,
    context.design.placements.map(
      (placement) => translation.movedPlacements.get(placement.id) ?? placement,
    ),
    context.occurredAt,
  );
}

/** §3.2's keys are positions: a new key on a column the move does not touch would overwrite its frozen
 *  extent. Both old keys are vacated first, so two equal columns may exchange keys. */
function hasCollidingKey(
  context: MoveContext,
  shifts: readonly ColumnShift[],
): boolean {
  const vacated = new Set(shifts.map((shift) => shift.span.key));
  const standing = new Set([
    ...context.columns.keys(),
    ...context.records.map((record) => record.col),
  ]);
  const newKeys = shifts.map((shift) => shift.newKey);
  const isTaken = newKeys.some((key) => standing.has(key) && !vacated.has(key));
  return isTaken || new Set(newKeys).size < newKeys.length;
}

/** Both old keys are deleted before either new one is written, then the map is re-merged (ADR 0166): a gap
 *  swapped beside another gap is one space. `hasFullHeightUnder` is re-answered last, over the new
 *  records, because it is a fact about where bodies stand. */
function columnsAfterTheMove(
  context: MoveContext,
  translation: Translation,
  after: readonly PlacementRecord[],
): ReadonlyMap<string, Column> {
  const moved = new Map<string, Column>(context.columns);
  for (const { span } of translation.shifts) moved.delete(span.key);
  for (const shift of translation.shifts) {
    moved.set(shift.newKey, {
      ...shift.column,
      key: shift.newKey,
      ...alongWallPosition(shift.column.wall, toMetres(shift.newCentreMm)),
    });
  }
  return withCurrentFullHeightMembers(
    mergeAdjacentEmptyColumns(moved, after),
    after,
  );
}

function movedEffect(state: MovedState): ColumnsMovedEffect {
  const { context, translation, columns } = state;
  return {
    type: "columns_moved",
    placementId: context.record.id,
    towards: context.towards,
    movedPlacementIds: [...translation.movedPlacements.keys()],
    columns,
  };
}

/** What the written result must still satisfy (ADR 0191 decision 3): a column's bodies stay under one key
 *  and every moved body under a key the map holds, no hood stands over a frame it did not stand over or off
 *  its wall, and no opening lies over a body. Nothing is written unless all of it holds. */
function refuseAnUnsoundMove(state: MovedState): RejectionDetail | undefined {
  return (
    refuseAColumnAcrossAKeyBoundary(state) ??
    refuseColumnDriftIn(state) ??
    refuseAHoodOverlap(state) ??
    refuseAnOpeningOverABody(state)
  );
}

/** A column's bodies may sit a few millimetres apart inside one 10 mm key. A translation can carry them
 *  across a key boundary, and each key would then hold a frozen entry whose free bands lie over the other's
 *  bodies: an opening over a body (ADR 0191 decision 3). */
function refuseAColumnAcrossAKeyBoundary(
  state: MovedState,
): RejectionDetail | undefined {
  const { context, translation, after } = state;
  const isAcrossAKey = translation.shifts.some(({ span }) => {
    const memberIds = new Set(span.members.map((member) => member.id));
    const keys = after.filter((record) => memberIds.has(record.id));
    return new Set(keys.map((record) => record.col)).size > 1;
  });
  return isAcrossAKey
    ? { code: "MOVE_COLUMNS_NOT_ALIGNED", params: { label: context.label } }
    : undefined;
}

/** Every moved body must land under a key the map holds: a frozen centre that has drifted from its bodies
 *  is a map this command cannot trust. */
function refuseColumnDriftIn(state: MovedState): RejectionDetail | undefined {
  const { context, translation, after, columns } = state;
  return refuseColumnDrift(
    columns,
    after,
    translation.movedPlacements,
    context.label,
  );
}

function refuseAHoodOverlap(state: MovedState): RejectionDetail | undefined {
  const { context, design, after, columns } = state;
  const isOverGap = createsAHoodOverGap(
    { records: context.records, columns: context.columns },
    { records: after, columns },
  );
  const isOffTheWall = carriesAHoodOffTheWall(
    { before: context.design, after: design },
    after,
  );
  return createsAHoodOverlap(context.records, after) ||
    isOverGap ||
    isOffTheWall
    ? { code: "MOVE_HOOD_OVERLAPS", params: { label: context.label } }
    : undefined;
}

function refuseAnOpeningOverABody(
  state: MovedState,
): RejectionDetail | undefined {
  const { context, translation, after, columns } = state;
  const exemptHoods = new Set(
    after
      .filter(
        (candidate) =>
          translation.movedPlacements.has(candidate.id) && isHood(candidate),
      )
      .map((hood) => hood.id),
  );
  const covered = bodiesUnderOpenings(
    context.records,
    context.columns,
    exemptHoods,
  );
  return opensAnOpeningOverABody(covered, after, columns, exemptHoods)
    ? { code: "MOVE_COLUMNS_NOT_ALIGNED", params: { label: context.label } }
    : undefined;
}
