// A run end left bare under the fill floor is taken by the nearest body on the run that can widen, counted from the
// free end; the bodies between it and the free end move outward by the remainder (ADR 0167 Amendment C). A plan in,
// a plan out, after E6 and O10 and before the fill; what can widen is read from the catalogue (ADR 0102).

import {
  acceptsWidthMm,
  resolveCatalogEquivalent,
  resolveWidthRangesMm,
  toInsertableBody,
  type InsertableBody,
} from "../catalog.js";
import type { DesignWall } from "../design.js";
import type { BodyCatalog } from "../void-engine.js";
import {
  refuseARemainderThatIsNotTheRunsEnd,
  type FillablePlan,
  type FreeRunMm,
} from "./free-end-fill.js";
import { headroomBelowTheCeilingMm } from "./leftover-rule.js";
import {
  basesAlongWall,
  plannedBaseAt,
  type UPlannedGenerationBase,
} from "./run-layout.js";

const ABSORBING_WALLS: readonly DesignWall[] = ["A", "B", "C"];

/** Why a bare end stays bare: the one place a remainder under the floor is still left (ADR 0167 D2). */
export type BareRunEndCause =
  /** No planned body stands on the wall, so the remainder is the whole run past the corner. */
  | "NO_BODY_ON_THE_WALL"
  /** Nothing on the run can widen: every body is discrete or fixed. */
  | "NO_EXTENDABLE_BODY"
  /** Bodies that can widen stand on the run, and none has `remainderMm` of room left below its ceiling. */
  | "EVERY_CANDIDATE_AT_ITS_CEILING"
  /** A body counted from the corner ends the search before any body that can widen is reached. */
  | "BLOCKED_BY_A_COUNTED_BODY";

/** What happened to one wall's remainder `0 < r < F`, as the generation log records it. */
export type RunEndAbsorb =
  | {
      readonly wall: DesignWall;
      readonly remainderMm: number;
      readonly status: "absorbed";
      /** The planned body that widened by `remainderMm`. */
      readonly absorbedBy: string;
      /** The planned bodies between it and the free end, each moved outward by `remainderMm`. */
      readonly movedOutward: readonly string[];
    }
  | {
      readonly wall: DesignWall;
      readonly remainderMm: number;
      readonly status: "bare";
      readonly cause: BareRunEndCause;
    };

/** What a widening is judged against: the catalogue, and the bodies a column carries above its base, which only
 *  the generator's upper rules know (ADR 0110 E7, ADR 0183, ADR 0167 D7). */
export interface ColumnReading {
  readonly catalog: BodyCatalog;
  /** The build ids the column over `base` will carry above it: the wall cabinet where the upper rules owe one
   *  (the top cabinet is the same row), and the wall body its row declares. Not the hood, which keeps its width. */
  readonly carriedAbove: (base: UPlannedGenerationBase) => readonly string[];
}

export interface RunEndAbsorbRule extends ColumnReading {
  /** The fill floor `F` (D2): a remainder at or above it is the fill's, not this rule's. */
  readonly floorMm: number;
  readonly runs: Readonly<Partial<Record<DesignWall, FreeRunMm>>>;
  /** The bodies whose place is counted from the corner, which never move (D5). */
  readonly countedIds: ReadonlySet<string>;
}

export interface RunEndsAbsorbed<Plan extends FillablePlan> {
  readonly plan: Plan;
  /** One entry per wall whose remainder was under the floor, in wall order. */
  readonly absorbs: readonly RunEndAbsorb[];
}

/** The answer to widening one planned body by some growth. */
export type WideningVerdict =
  /** A discrete or fixed width (ADR 0035 d3), or a row the catalogue cannot rebuild: it never widens. */
  | "FIXED_WIDTH"
  /** It widens in principle, and the growth passes its ceiling or a member of its column's. */
  | "AT_ITS_CEILING"
  | "EXTENDABLE";

/** The plan with each wall's remainder under `rule.floorMm` taken by the nearest body that can widen, and the
 *  walls left bare named by cause. The plan is returned as it was where no wall has such a remainder or the plan
 *  met no minimum (a refused plan states its whole capacity as its remainder, which is not a bare end). */
export function withTheRunEndsAbsorbed<Plan extends FillablePlan>(
  plan: Plan,
  rule: RunEndAbsorbRule,
): RunEndsAbsorbed<Plan> {
  if (!plan.minimumMet) return { plan, absorbs: [] };
  return ABSORBING_WALLS.reduce<RunEndsAbsorbed<Plan>>(
    (absorbedSoFar, wall) => {
      const onThisWall = withOneWallsRunEndAbsorbed(
        absorbedSoFar.plan,
        wall,
        rule,
      );
      return {
        plan: onThisWall.plan,
        absorbs: [...absorbedSoFar.absorbs, ...onThisWall.absorbs],
      };
    },
    { plan, absorbs: [] },
  );
}

/** Whether `base` can be built `growthMm` wider with every body its column will carry: ADR 0191 decision 5's
 *  discriminator (a stepped width, resizable) and the result inside the ceiling and each member's range.
 *  Read from the catalogue for any build id, so no list of kinds stands beside it. Exported for the preset refill
 *  (`preset/refill-tile-absorb.ts`), which asks it of a tile it plans, and as a test seam. */
export function wideningVerdict(
  base: UPlannedGenerationBase,
  growthMm: number,
  reading: ColumnReading,
): WideningVerdict {
  const body = rebuildBodyOf(reading.catalog, base.buildId);
  if (body === undefined || !isASteppedResizableBody(body)) {
    return "FIXED_WIDTH";
  }
  const isInsideTheCeiling =
    headroomBelowTheCeilingMm(base.widthMm) >= growthMm;
  return isInsideTheCeiling &&
    isAcceptedByTheColumn(body, base, base.widthMm + growthMm, reading)
    ? "EXTENDABLE"
    : "AT_ITS_CEILING";
}

function isAcceptedByTheColumn(
  body: InsertableBody,
  base: UPlannedGenerationBase,
  widthMm: number,
  reading: ColumnReading,
): boolean {
  const carried = reading
    .carriedAbove(base)
    .map((buildId) => declaredBody(reading.catalog, buildId));
  return [body, ...carried].every((member) => acceptsWidthMm(member, widthMm));
}

function withOneWallsRunEndAbsorbed<Plan extends FillablePlan>(
  plan: Plan,
  wall: DesignWall,
  rule: RunEndAbsorbRule,
): RunEndsAbsorbed<Plan> {
  const run = rule.runs[wall];
  const remainderMm = plan.remainderMm[wall];
  if (run === undefined || remainderMm === undefined) {
    return { plan, absorbs: [] };
  }
  if (remainderMm <= 0 || remainderMm >= rule.floorMm) {
    return { plan, absorbs: [] };
  }

  const alongTheWall = basesAlongWall(plan.bases, wall);
  refuseARemainderThatIsNotTheRunsEnd(wall, run, alongTheWall, remainderMm);
  const search = searchFromTheFreeEnd({ alongTheWall, remainderMm, rule });
  if (search.status === "bare") {
    return { plan, absorbs: [bareEnd(wall, remainderMm, search.cause)] };
  }
  return withTheBodyWidened(plan, { wall, remainderMm }, search);
}

type Search =
  | {
      readonly status: "found";
      readonly absorbing: UPlannedGenerationBase;
      /** Every body between `absorbing` and the free end, which moves outward. */
      readonly outboard: readonly UPlannedGenerationBase[];
    }
  | { readonly status: "bare"; readonly cause: BareRunEndCause };

/** The nearest body to the free end that can widen by the remainder, going inward until a counted body ends the
 *  search. A ceiling-bound body is passed over, since a body further in may still take the remainder. */
function searchFromTheFreeEnd(args: {
  readonly alongTheWall: readonly UPlannedGenerationBase[];
  readonly remainderMm: number;
  readonly rule: RunEndAbsorbRule;
}): Search {
  const { alongTheWall, remainderMm, rule } = args;
  let hasSeenACeiling = false;
  for (const { base, index } of fromTheFreeEnd(alongTheWall)) {
    const verdict = verdictOfWalkingOnto(base, remainderMm, rule);
    if (verdict === "COUNTED") {
      return bareSearch(hasSeenACeiling, "BLOCKED_BY_A_COUNTED_BODY");
    }
    if (verdict === "EXTENDABLE") return foundAt(alongTheWall, index);
    hasSeenACeiling ||= verdict === "AT_ITS_CEILING";
  }
  return bareSearch(
    hasSeenACeiling,
    alongTheWall.length === 0 ? "NO_BODY_ON_THE_WALL" : "NO_EXTENDABLE_BODY",
  );
}

function fromTheFreeEnd(
  alongTheWall: readonly UPlannedGenerationBase[],
): { base: UPlannedGenerationBase; index: number }[] {
  return alongTheWall.map((base, index) => ({ base, index })).reverse();
}

function verdictOfWalkingOnto(
  base: UPlannedGenerationBase,
  remainderMm: number,
  rule: RunEndAbsorbRule,
): WideningVerdict | "COUNTED" {
  return rule.countedIds.has(base.id)
    ? "COUNTED"
    : wideningVerdict(base, remainderMm, rule);
}

function foundAt(
  alongTheWall: readonly UPlannedGenerationBase[],
  index: number,
): Search {
  const absorbing = alongTheWall[index];
  if (absorbing === undefined) {
    throw new Error(
      `withTheRunEndsAbsorbed: no body at index ${String(index)}`,
    );
  }
  return {
    status: "found",
    absorbing,
    outboard: alongTheWall.slice(index + 1),
  };
}

/** The cause of a bare end, by precedence: a ceiling met on the way names the end even when a counted body then
 *  stopped the walk (EVERY_CANDIDATE_AT_ITS_CEILING, then BLOCKED_BY_A_COUNTED_BODY, then the two causes that
 *  say no body could ever widen). */
function bareSearch(
  hasSeenACeiling: boolean,
  otherwise: BareRunEndCause,
): Search {
  return {
    status: "bare",
    cause: hasSeenACeiling ? "EVERY_CANDIDATE_AT_ITS_CEILING" : otherwise,
  };
}

function bareEnd(
  wall: DesignWall,
  remainderMm: number,
  cause: BareRunEndCause,
): RunEndAbsorb {
  return { wall, remainderMm, status: "bare", cause };
}

/** The found body grown by the remainder, every body outboard of it moved out by the same, and the wall's
 *  remainder spent. The plan's array keeps its order; only the wall's own bases change. */
function withTheBodyWidened<Plan extends FillablePlan>(
  plan: Plan,
  end: { readonly wall: DesignWall; readonly remainderMm: number },
  found: Extract<Search, { readonly status: "found" }>,
): RunEndsAbsorbed<Plan> {
  const { wall, remainderMm } = end;
  const bases = plan.bases.map((base) =>
    withTheEndApplied(base, { ...found, remainderMm }),
  );
  const widened: Plan = {
    ...plan,
    bases,
    floorWidthsMm: {
      ...plan.floorWidthsMm,
      [wall]: basesAlongWall(bases, wall).map((base) => base.widthMm),
    },
    remainderMm: { ...plan.remainderMm, [wall]: 0 },
  };
  return { plan: widened, absorbs: [absorbedEnd(end, found)] };
}

function absorbedEnd(
  end: { readonly wall: DesignWall; readonly remainderMm: number },
  found: Extract<Search, { readonly status: "found" }>,
): RunEndAbsorb {
  return {
    wall: end.wall,
    remainderMm: end.remainderMm,
    status: "absorbed",
    absorbedBy: found.absorbing.id,
    movedOutward: found.outboard.map((base) => base.id),
  };
}

function withTheEndApplied(
  base: UPlannedGenerationBase,
  end: {
    readonly absorbing: UPlannedGenerationBase;
    readonly outboard: readonly UPlannedGenerationBase[];
    readonly remainderMm: number;
  },
): UPlannedGenerationBase {
  if (base.id === end.absorbing.id) {
    return plannedBaseAt({
      ...base,
      widthMm: base.widthMm + end.remainderMm,
    });
  }
  if (end.outboard.some((moved) => moved.id === base.id)) {
    return plannedBaseAt({
      ...base,
      startMm: base.startMm + end.remainderMm,
    });
  }
  return base;
}

function rebuildBodyOf(
  catalog: BodyCatalog,
  buildId: string,
): InsertableBody | undefined {
  const equivalent = resolveCatalogEquivalent(catalog, buildId);
  if (equivalent === undefined) return undefined;
  return toInsertableBody(equivalent.buildId, equivalent.definition);
}

/** ADR 0035 decision 3: a row whose bound holds a range with `minMm < maxMm` gets the stepper; one whose every
 *  range is a single width is a discrete choice, whatever its `fixedWidth` flag says. A row flagged
 *  `fixedWidth` is not resizable (ADR 0049). */
function isASteppedResizableBody(body: InsertableBody): boolean {
  return (
    !body.definition.fixedWidth &&
    resolveWidthRangesMm(body).some((range) => range.minMm < range.maxMm)
  );
}

function declaredBody(catalog: BodyCatalog, buildId: string): InsertableBody {
  const body = rebuildBodyOf(catalog, buildId);
  if (body === undefined) {
    throw new Error(
      `withTheRunEndsAbsorbed: the catalogue holds no insertable ${buildId}`,
    );
  }
  return body;
}
