import type { BodyProbe, BodyProbeFactory } from "../body-probe.js";
import {
  cabinetDepthMmOf,
  type Design,
  type DesignPlacement,
  type DesignWall,
} from "../design.js";
import { toMetres } from "../millimetres.js";
import { findOverflowingPlacementIds } from "../queries/overflowing-placements.js";
import { validateDesignForCatalog } from "../validate-design.js";
import {
  deriveColumns,
  derivePlacementRecords,
  deriveRecordedColumns,
  projectFrozenMap,
  recomputeVoids,
  withFrozenMap,
  type BodyCatalog,
  type BodyDefinition,
  type Column,
  type PlannedBoundariesMm,
  type VoidRecord,
} from "../void-engine.js";
import type { CommandResult } from "../commands/command-result.js";
import { reconcileSuccessfulCommandResult } from "../commands/reconcile-command-result.js";
import type { RejectionReason } from "../commands/rejection.js";
import { insertBody } from "../commands/insert-body.js";
import { setWidth } from "../commands/set-width.js";
import { TOP_ROW_Y0_MM } from "../push-to-open.js";
import {
  GENERATION_PRIORITIES,
  hobWithItsOwnOvenBuildId,
  planKitchenComposition,
  type GenerationBaseRole,
  type GenerationCoreRole,
  type GenerationRun,
  type KitchenCompositionPlan,
} from "./generation-priorities.js";
import { BOTTLE_CARGO_BUILD_ID, DOOR_BASE_BUILD_ID } from "./body-choice.js";
import {
  countedBodyIdsOf,
  isAFreeEndFill,
  withTheFreeEndsFilled,
  type FreeEndFillRule,
  type FreeRunMm,
} from "./free-end-fill.js";
import { declaredHeightMm } from "./declared-height.js";
import { COMPOSITION_WIDTH_LIMIT_MM } from "./leftover-rule.js";
import { withTheRunEndsAbsorbed, type RunEndAbsorb } from "./run-end-absorb.js";
import {
  floorOfTheWallBodyOverBody,
  isAWallBodyOwedOverBody,
  OVER_BODY_ROLE,
  overBodyStepId,
  type OverBodyRole,
} from "./over-body-policy.js";
import {
  copyOfNewKitchenSettings,
  stampedSettingsOf,
  type NewKitchenSettings,
  type StampedKitchenSettings,
} from "./new-kitchen-settings.js";
import type {
  TwoWallDispatch,
  UKitchenCompositionPlan,
  UPlannedGenerationBase,
} from "./run-layout.js";
import {
  buildLinearShellDesignStamped,
  buildLShellDesignStamped,
  buildUShellDesignStamped,
  catalogAtCabinetDepth,
  linearShellFloorRuns,
  lShellFloorRuns,
  uShellFloorRuns,
} from "./shell-design.js";
import {
  DOOR_COLUMN_BUILD_ID,
  OVEN_TOWER_BUILD_ID,
  type DeclaredColumnSizes,
  type WidthBoundMm,
} from "./tall-end-rule.js";
import { planUKitchenComposition } from "./u-composition.js";
import {
  hasRoomForATopRow,
  isAnUpperOwedOver,
  risesIntoWallRow,
  WALL_CABINET_BUILD_ID,
  upperBuildIdOver,
  TOP_ROLE,
  TOP_STEP_ID_PREFIX,
  upperRoleOver,
  WALL_ROW_Y0_MM,
  type TopRole,
  type UpperRole,
} from "./upper-policy.js";

/** What a generated kitchen was composed from: the L's or the straight room's two-wall plan, or the
 *  U's three-wall one. Every field `generateKitchen` reads is common to both. */
export type GenerationPlan = KitchenCompositionPlan | UKitchenCompositionPlan;

export type GenerationPlanningReason =
  | {
      readonly code: "NO_OPENING";
      readonly params: Readonly<Record<string, never>>;
    }
  | {
      readonly code: "DROPPED_FOR_FIT";
      readonly params: Readonly<Record<string, never>>;
    }
  | {
      readonly code: "MINIMUM_NOT_MET";
      readonly params: Readonly<Record<string, never>>;
    }
  | {
      readonly code: "BASE_NOT_PLACED";
      readonly params: Readonly<Record<string, never>>;
    };

export interface LoggedInsertBody {
  readonly type: "insert_body";
  readonly targetVoidId: string;
  readonly buildId: string;
  readonly occurredAt: string;
}

export interface LoggedSetWidth {
  readonly type: "set_width";
  readonly placementId: string;
  readonly widthMm: number;
  readonly occurredAt: string;
}

export type GenerationCommand = LoggedInsertBody | LoggedSetWidth;

/** Every role a log step carries: a planned base, the upper or hood over one, the wall body over a body that is owed
 *  one (ADR 0183), or the top cabinet over an upper. */
export type GenerationStepRole =
  | GenerationBaseRole
  | UpperRole
  | OverBodyRole
  | TopRole;

export type GenerationStep =
  | {
      readonly id: string;
      readonly role: GenerationStepRole;
      readonly buildId: string;
      readonly status: "placed";
      readonly placementId: string;
      readonly commands: readonly GenerationCommand[];
    }
  | {
      readonly id: string;
      readonly role: GenerationStepRole;
      readonly buildId: string;
      readonly status: "not_placed";
      readonly reason: RejectionReason | GenerationPlanningReason;
      readonly commands: readonly GenerationCommand[];
    };

export interface GenerationLog {
  /** The shell and commands share this timestamp, making the log replayable on its own. */
  readonly occurredAt: string;
  /** A copy of the request's defaults, so the log replays on its own at the same depth. Absent, not undefined, when
   *  the request named none. */
  readonly newKitchenSettings?: NewKitchenSettings;
  readonly plan: GenerationPlan;
  /** What became of each wall's run-end remainder under the fill floor: taken by the nearest body that can widen,
   *  or left bare with its cause (ADR 0167 Amendment C). Absent, not empty, where no wall had one, so a log that
   *  never met such a remainder is the log it always was. */
  readonly runEndAbsorbs?: readonly RunEndAbsorb[];
  readonly steps: readonly GenerationStep[];
  readonly commands: readonly GenerationCommand[];
}

export type GenerateKitchenResult =
  | { readonly ok: true; readonly design: Design; readonly log: GenerationLog }
  | {
      readonly ok: false;
      readonly reason: Extract<
        GenerationPlanningReason,
        { readonly code: "MINIMUM_NOT_MET" }
      >;
      readonly log: GenerationLog;
    };

export interface GenerateKitchenInput {
  readonly room: Design["room"];
  readonly occurredAt: string;
  readonly probeAt: BodyProbeFactory;
  /** The new-kitchen defaults, stamped explicitly into the design's settings. Without them the settings are the
   *  reference kitchen's. */
  readonly newKitchenSettings?: NewKitchenSettings | undefined;
}

interface GenerationWorld {
  readonly design: Design;
  readonly catalog: BodyCatalog;
  readonly recordedColumns: ReadonlyMap<string, Column>;
  readonly columns: ReadonlyMap<string, Column>;
  readonly voids: readonly VoidRecord[];
  /** The edges the plan's tiles share, which composition's merge never joins across (ADR 0167 D6). Fixed for the
   *  whole composition and its replay, both read from the one plan. */
  readonly plannedBoundaries: PlannedBoundariesMm;
}

const EMPTY_PARAMS = {} as const;

/** The two bodies a generated kitchen may carry an oven in; exactly one oven is carried (ADR 0110 E4). */
const OVEN_BEARING_BUILD_IDS: ReadonlySet<string> = new Set([
  hobWithItsOwnOvenBuildId(),
  OVEN_TOWER_BUILD_ID,
]);

/** A straight room's one wall is handed over beside an empty, zero-capacity wall B, so
 *  `planKitchenComposition` never branches on the shape: zero capacity cuts the reading order at 0
 *  (ADR 0137 decision 7). */
function twoWallRunsOf(
  room: Design["room"],
  cabinetDepthMm: number,
): Readonly<Record<TwoWallDispatch, GenerationRun>> {
  if (room.shape === "linear") {
    return {
      A: linearShellFloorRuns(room),
      B: { wall: "B", startMm: 0, endMm: 0 },
    };
  }
  return lShellFloorRuns(room, cabinetDepthMm);
}

/** Every wall's free run the plan is composed against, at the depth the kitchen stands at: a U's three walls or the
 *  other shapes' two. The one dispatch by shape. */
function runsOf(
  room: Design["room"],
  cabinetDepthMm: number,
): FreeEndFillRule["runs"] {
  return room.shape === "U"
    ? uShellFloorRuns(room, cabinetDepthMm)
    : twoWallRunsOf(room, cabinetDepthMm);
}

/** The shell dispatch by room shape, kept to one place. */
function buildShellFor(args: {
  readonly room: Design["room"];
  readonly occurredAt: string;
  readonly plan: GenerationPlan;
  readonly settings: StampedKitchenSettings;
}): Design {
  const { room, occurredAt, plan, settings } = args;
  const plannedBoundariesMm = plannedBoundariesOf(plan);
  if (isUKitchenPlan(plan)) {
    return buildUShellDesignStamped(
      {
        room,
        occurredAt,
        compositionPlan: {
          floorWidthsMm: plan.floorWidthsMm,
          plannedBoundariesMm,
        },
      },
      settings,
    );
  }
  if (room.shape === "linear") {
    return buildLinearShellDesignStamped(
      {
        room,
        occurredAt,
        compositionPlan: {
          floorWidthsMm: plan.floorWidthsMm.A,
          plannedBoundariesMm,
        },
      },
      settings,
    );
  }
  return buildLShellDesignStamped(
    {
      room,
      occurredAt,
      compositionPlan: {
        floorWidthsMm: plan.floorWidthsMm,
        plannedBoundariesMm,
      },
    },
    settings,
  );
}

/** Whether `plan` is a U's three-wall plan, and so may carry bases on wall C. */
export function isUKitchenPlan(
  plan: GenerationPlan,
): plan is UKitchenCompositionPlan {
  return plan.room.shape === "U";
}

/** Composes one deterministic kitchen — an L, a straight run (ADR 0130) or a U — through the editor's own
 *  commands and frozen-map funnel, with one difference: until the last command, member-less columns split and
 *  merge at `COMPOSITION_WIDTH_LIMIT_MM`, not the editor's limit, so the planned tiles stay apart. The design
 *  returned is then re-derived by the editor's own rule (see ADR 0110 decision 2). One probe lease brackets the
 *  entire attempt, including a minimum refusal or a throw. */
export function generateKitchen(
  input: GenerateKitchenInput,
): GenerateKitchenResult {
  const settings = stampedSettingsOf(input.newKitchenSettings);
  const catalog = catalogAtCabinetDepth(settings.cabinetDepthMm);
  const { plan, runEndAbsorbs } = planComposition(input.room, {
    catalog,
    cabinetDepthMm: settings.cabinetDepthMm,
  });
  const shell = buildShellFor({
    room: input.room,
    occurredAt: input.occurredAt,
    plan,
    settings,
  });
  const lease = input.probeAt(settings.cabinetDepthMm);

  return lease.use((probe) =>
    compose({ shell, catalog, plan, runEndAbsorbs, probe, input }),
  );
}

/** The kitchen's plan: the shape's composer, then a run end left bare under the fill floor taken by the body
 *  beside it (ADR 0167 Amendment C), then the free ends still bare filled (D1). E6 and O10 run inside the
 *  composer, so the absorb and the fill read only the remainder they leave (D4). */
function planComposition(
  room: Design["room"],
  at: { readonly catalog: BodyCatalog; readonly cabinetDepthMm: number },
): {
  readonly plan: GenerationPlan;
  readonly runEndAbsorbs: readonly RunEndAbsorb[];
} {
  const { catalog, cabinetDepthMm } = at;
  const columns = declaredColumnSizes(catalog);
  const composed =
    room.shape === "U"
      ? planUKitchenComposition({
          room,
          runs: uShellFloorRuns(room, cabinetDepthMm),
          columns,
        })
      : planKitchenComposition({
          room,
          runs: twoWallRunsOf(room, cabinetDepthMm),
          columns,
        });
  const free = {
    ...declaredFreeEndFill(catalog),
    runs: runsOf(room, cabinetDepthMm),
    countedIds: countedBodyIdsOf(composed),
  };
  const absorbed = withTheRunEndsAbsorbed(composed, {
    floorMm: free.floorMm,
    runs: free.runs,
    countedIds: free.countedIds,
    catalog,
    carriedAbove: (base) => buildIdsOverAPlannedBase(base, { room, catalog }),
  });
  return {
    plan: withTheFreeEndsFilled(absorbed.plan, free),
    runEndAbsorbs: absorbed.absorbs,
  };
}

/** The bodies a planned base's column will carry above it, by the rules that place them: the wall cabinet where an
 *  upper is owed (a hood is never one: it keeps its own width, ADR 0035 d6), and the wall body owed over it by its
 *  row's declaration and the back-wall exception (ADR 0183, ADR 0193), read through the one shared owing rule. */
export function buildIdsOverAPlannedBase(
  base: UPlannedGenerationBase,
  context: { readonly room: Design["room"]; readonly catalog: BodyCatalog },
): readonly string[] {
  const owed: string[] = [];
  if (isAnUpperOwedOver(base, context) && upperRoleOver(base) === "upper") {
    owed.push(upperBuildIdOver(base));
  }
  if (isAWallBodyOwedOverBody(base, context)) {
    owed.push(WALL_CABINET_BUILD_ID);
  }
  return owed;
}

/** The two bodies a filled column carries, a base cabinet under a wall cabinet (and the top cabinet is the
 *  same wall cabinet), so the fill is as wide as the narrower of the two permits (ADR 0167 D2). */
const FILLED_COLUMN_BUILD_IDS: readonly string[] = [
  DOOR_BASE_BUILD_ID,
  WALL_CABINET_BUILD_ID,
];

/** The floor and the full-height test the fill reads, from the catalogue: a generation-side copy of either
 *  would be a second authority (ADR 0102). */
function declaredFreeEndFill(
  catalog: BodyCatalog,
): Pick<FreeEndFillRule, "floorMm" | "isFullHeight"> {
  return {
    floorMm: Math.max(
      ...FILLED_COLUMN_BUILD_IDS.map((buildId) =>
        declaredMinWidthMm(catalog, buildId),
      ),
    ),
    isFullHeight: (buildId) => risesIntoWallRow(catalog, buildId),
  };
}

/** The block's 600 mm and 2200 mm are the catalogue's, read here and threaded into the rule: a
 *  generation-side copy would be a second authority (ADR 0102). */
export function declaredColumnSizes(catalog: BodyCatalog): DeclaredColumnSizes {
  return {
    columnWidthMm: soleDeclaredWidthMm(catalog, OVEN_TOWER_BUILD_ID),
    doorColumnWidthMm: declaredWidthBoundMm(catalog, DOOR_COLUMN_BUILD_ID),
    columnHeightMm: declaredHeightMm(catalog, OVEN_TOWER_BUILD_ID),
    bottleWidthMm: widestDeclaredWidthMm(catalog, BOTTLE_CARGO_BUILD_ID),
  };
}

function declaredEntry(catalog: BodyCatalog, buildId: string): BodyDefinition {
  const definition = catalog.get(buildId);
  if (!definition) {
    throw new Error(`generateKitchen: the catalogue holds no ${buildId}`);
  }
  return definition;
}

function declaredWidthBoundMm(
  catalog: BodyCatalog,
  buildId: string,
): WidthBoundMm {
  const bound = declaredEntry(catalog, buildId).widthRangesMm?.[0];
  if (!bound) {
    throw new Error(`generateKitchen: ${buildId} declares no width bound`);
  }
  return { minMm: bound.minMm, maxMm: bound.maxMm };
}

function widestDeclaredWidthMm(catalog: BodyCatalog, buildId: string): number {
  const ranges = declaredEntry(catalog, buildId).widthRangesMm;
  if (!ranges || ranges.length === 0) {
    throw new Error(`generateKitchen: ${buildId} declares no width bound`);
  }
  return Math.max(...ranges.map((range) => range.maxMm));
}

function soleDeclaredWidthMm(catalog: BodyCatalog, buildId: string): number {
  const bound = declaredWidthBoundMm(catalog, buildId);
  if (bound.minMm !== bound.maxMm) {
    throw new Error(
      `generateKitchen: ${buildId} declares a width range and not the one width a fixed column has`,
    );
  }
  return bound.minMm;
}

function declaredMinWidthMm(catalog: BodyCatalog, buildId: string): number {
  const minWidthMm = declaredEntry(catalog, buildId).minWidthMm;
  if (minWidthMm === undefined) {
    throw new Error(`generateKitchen: ${buildId} declares no width floor`);
  }
  return minWidthMm;
}

function compose(args: {
  readonly shell: Design;
  readonly catalog: BodyCatalog;
  readonly plan: GenerationPlan;
  readonly runEndAbsorbs: readonly RunEndAbsorb[];
  readonly probe: BodyProbe;
  readonly input: GenerateKitchenInput;
}): GenerateKitchenResult {
  let world = loadWorld(
    args.shell,
    args.catalog,
    plannedBoundariesOf(args.plan),
  );
  const steps: GenerationStep[] = [];
  const commands: GenerationCommand[] = [];

  if (!args.plan.minimumMet) {
    for (const priority of GENERATION_PRIORITIES) {
      steps.push(
        notPlaced(
          priority.role,
          priority.role,
          priority.buildId,
          minimumReason(),
          [],
        ),
      );
    }
    return refused(logOf(args, steps, commands));
  }

  const plannedBases: readonly UPlannedGenerationBase[] = args.plan.bases;
  const plannedByRole = new Map<GenerationCoreRole, UPlannedGenerationBase>(
    plannedBases
      .filter(
        (
          base,
        ): base is UPlannedGenerationBase & {
          readonly role: GenerationCoreRole;
        } => base.role !== "storage",
      )
      .map((base) => [base.role, base]),
  );
  const placedBaseIds = new Map<string, string>();
  const pendingResizes: {
    readonly stepIndex: number;
    readonly command: LoggedSetWidth;
  }[] = [];

  // Core priorities are logged and attempted in their ruled reading order, even though their
  // columns live on two differently-oriented walls.
  for (const priority of GENERATION_PRIORITIES) {
    const planned = plannedByRole.get(priority.role);
    if (!planned) {
      steps.push(
        notPlaced(
          priority.role,
          priority.role,
          priority.buildId,
          droppedReason(),
          [],
        ),
      );
      continue;
    }
    const applied = insertPlannedBase(
      world,
      planned,
      args.probe,
      args.input.occurredAt,
    );
    world = applied.world;
    commands.push(...applied.commands);
    steps.push(applied.step);
    if (applied.step.status === "placed") {
      placedBaseIds.set(planned.id, applied.step.placementId);
      if (applied.pendingResize) {
        pendingResizes.push({
          stepIndex: steps.length - 1,
          command: applied.pendingResize,
        });
      }
    }
  }

  // Storage is the leftover rule, after all four priority items, and each physical body has one
  // deterministic log row rather than hiding a repeated insertion behind a count.
  for (const planned of plannedBases.filter(
    (base) => base.role === "storage" && !isAFreeEndFill(base),
  )) {
    const applied = insertPlannedBase(
      world,
      planned,
      args.probe,
      args.input.occurredAt,
    );
    world = applied.world;
    commands.push(...applied.commands);
    steps.push(applied.step);
    if (applied.step.status === "placed") {
      placedBaseIds.set(planned.id, applied.step.placementId);
      if (applied.pendingResize) {
        pendingResizes.push({
          stepIndex: steps.length - 1,
          command: applied.pendingResize,
        });
      }
    }
  }

  // All base inserts precede the possible free-end resizes (revised D4). On wall B this also keeps
  // a still-empty planned neighbour from absorbing the width that belongs at the free end.
  for (const pending of pendingResizes) {
    const resized = runCommand(world, pending.command, args.probe);
    if (!resized.result.ok) {
      throw new Error(
        `generateKitchen: free-end resize refused (${resized.result.reason.code})`,
      );
    }
    world = resized.world;
    commands.push(pending.command);
    const previous = steps[pending.stepIndex];
    if (!previous || previous.status !== "placed") {
      throw new Error("generateKitchen: pending resize has no placed log step");
    }
    steps[pending.stepIndex] = {
      ...previous,
      commands: [...previous.commands, pending.command],
    };
  }

  // The free-end fills follow the resizes, so each opens onto a neighbour already at its planned width (ADR 0167).
  for (const planned of plannedBases.filter(isAFreeEndFill)) {
    const applied = insertPlannedBase(
      world,
      planned,
      args.probe,
      args.input.occurredAt,
    );
    if (applied.pendingResize) {
      throw new Error(
        `generateKitchen: the fill ${planned.id} received a width other than its planned ${String(planned.widthMm)} mm, so its tile was joined to a neighbour`,
      );
    }
    world = applied.world;
    commands.push(...applied.commands);
    steps.push(applied.step);
    if (applied.step.status === "placed") {
      placedBaseIds.set(planned.id, applied.step.placementId);
    }
  }

  // Every base is settled before any upper is attempted. A refusal is atomic in `insertBody`, so it
  // is logged and the base beneath it remains byte-identical.
  for (const planned of plannedBases) {
    if (
      !isAnUpperOwedOver(planned, {
        room: args.input.room,
        catalog: args.catalog,
      })
    )
      continue;
    const baseId = placedBaseIds.get(planned.id);
    const upperBuildId = upperBuildIdOver(planned);
    const upperRole = upperRoleOver(planned);
    const upperId = `${upperRole}:${planned.id}`;
    if (!baseId) {
      steps.push(
        notPlaced(upperId, upperRole, upperBuildId, baseAbsentReason(), []),
      );
      continue;
    }
    const base = placementById(world.design, baseId);
    const applied = insertOver(
      world,
      {
        id: upperId,
        role: upperRole,
        buildId: upperBuildId,
        floorMm: WALL_ROW_Y0_MM,
        over: base,
      },
      { probe: args.probe, occurredAt: args.input.occurredAt },
    );
    world = applied.world;
    commands.push(...applied.commands);
    steps.push(applied.step);
  }

  const overBodies = insertWhatIsOwedOverTheBodies(world, {
    plannedBases,
    placedBaseIds,
    room: args.input.room,
    probe: args.probe,
    occurredAt: args.input.occurredAt,
  });
  world = overBodies.world;
  commands.push(...overBodies.commands);
  steps.push(...overBodies.steps);

  const topRow = insertTopRow(world, steps, {
    room: args.input.room,
    occurredAt: args.input.occurredAt,
    probe: args.probe,
  });
  world = topRow.world;
  commands.push(...topRow.commands);
  steps.push(...topRow.steps);

  const hasMinimum = ["sink", "hob"].every((role) =>
    steps.some((step) => step.id === role && step.status === "placed"),
  );
  if (!hasMinimum) return refused(logOf(args, steps, commands));

  if (args.input.room.shape === "U") assertAHoodStandsOverTheHob(steps);
  const design = inTheEditorsCanonicalForm(world);
  assertExactlyOneOven(design);
  assertGeneratedDesign(design, args.catalog);
  return {
    ok: true,
    design,
    log: logOf(args, steps, commands),
  };
}

/** The log of one attempt. Carries the request's defaults, and the run-end absorbs, only when there are some, so a
 *  request with neither logs the four fields it always did. */
function logOf(
  args: {
    readonly plan: GenerationPlan;
    readonly runEndAbsorbs: readonly RunEndAbsorb[];
    readonly input: GenerateKitchenInput;
  },
  steps: readonly GenerationStep[],
  commands: readonly GenerationCommand[],
): GenerationLog {
  const { plan, runEndAbsorbs, input } = args;
  return {
    occurredAt: input.occurredAt,
    ...(input.newKitchenSettings === undefined
      ? {}
      : {
          newKitchenSettings: copyOfNewKitchenSettings(
            input.newKitchenSettings,
          ),
        }),
    plan,
    ...(runEndAbsorbs.length === 0 ? {} : { runEndAbsorbs }),
    steps,
    commands,
  };
}

function insertPlannedBase(
  world: GenerationWorld,
  planned: UPlannedGenerationBase,
  probe: BodyProbe,
  occurredAt: string,
): {
  readonly world: GenerationWorld;
  readonly step: GenerationStep;
  readonly commands: readonly GenerationCommand[];
  readonly pendingResize?: LoggedSetWidth;
} {
  const target = plannedVoid(
    world.voids,
    planned.wall,
    0,
    planned.startMm,
    planned.endMm,
  );
  const insert: LoggedInsertBody = {
    type: "insert_body",
    targetVoidId: target.id,
    buildId: planned.buildId,
    occurredAt,
  };
  const inserted = runCommand(world, insert, probe);
  if (!inserted.result.ok) {
    return {
      world,
      step: notPlaced(
        planned.id,
        planned.role,
        planned.buildId,
        inserted.result.reason,
        [insert],
      ),
      commands: [insert],
    };
  }
  if (inserted.result.effect.type !== "body_inserted") {
    throw new Error("generateKitchen: insertBody returned a non-insert effect");
  }

  const next = inserted.world;
  const placementId = inserted.result.effect.placementId;
  const placement = placementById(next.design, placementId);
  const logged: GenerationCommand[] = [insert];
  let pendingResize: LoggedSetWidth | undefined;
  // Unreachable for a remainder under the fill floor since the absorb (ADR 0167 Amendment C) plans that width and the
  // insert builds it; kept as ADR 0110 D4's guard for any free-end body that still comes back at a different width.
  if (placement.body.widthMm !== planned.widthMm) {
    const definition = world.catalog.get(planned.buildId);
    if (definition?.widthFlex !== "fit" || !isFreeEndBody(planned, world)) {
      throw new Error(
        `generateKitchen: ${planned.id} received ${String(placement.body.widthMm)} instead of ${String(planned.widthMm)} outside the permitted final fit-body resize`,
      );
    }
    pendingResize = {
      type: "set_width",
      placementId,
      widthMm: planned.widthMm,
      occurredAt,
    };
  }
  return {
    world: next,
    step: placed(
      planned.id,
      planned.role,
      planned.buildId,
      placementId,
      logged,
    ),
    commands: logged,
    ...(pendingResize === undefined ? {} : { pendingResize }),
  };
}

/** One insert into the opening over `over`: the same span, a row's floor, the body that row takes. */
interface InsertOverSpec {
  readonly id: string;
  readonly role: UpperRole | OverBodyRole | TopRole;
  readonly buildId: string;
  readonly floorMm: number;
  readonly over: DesignPlacement;
}

function insertOver(
  world: GenerationWorld,
  spec: InsertOverSpec,
  when: { readonly probe: BodyProbe; readonly occurredAt: string },
): {
  readonly world: GenerationWorld;
  readonly step: GenerationStep;
  readonly commands: readonly GenerationCommand[];
} {
  const target = plannedVoid(world.voids, ...openingOver(spec));
  return insertInto(world, { spec, target }, when);
}

/** `insertOver` for a body whose opening may not exist: where no void has the span, nothing is attempted and the
 *  step is logged as not placed, the way a refusal is (ADR 0183 decision 2). */
function insertOverWhereAnOpeningMayBeMissing(
  world: GenerationWorld,
  spec: InsertOverSpec,
  when: { readonly probe: BodyProbe; readonly occurredAt: string },
): {
  readonly world: GenerationWorld;
  readonly step: GenerationStep;
  readonly commands: readonly GenerationCommand[];
} {
  const target = findVoid(world.voids, ...openingOver(spec));
  if (target === undefined) {
    return {
      world,
      step: notPlaced(spec.id, spec.role, spec.buildId, noOpeningReason(), []),
      commands: [],
    };
  }
  return insertInto(world, { spec, target }, when);
}

function openingOver(
  spec: InsertOverSpec,
): [DesignWall, number, number, number] {
  const { over, floorMm } = spec;
  return [
    over.wall,
    floorMm,
    over.alongMm - over.body.widthMm / 2,
    over.alongMm + over.body.widthMm / 2,
  ];
}

function insertInto(
  world: GenerationWorld,
  opening: { readonly spec: InsertOverSpec; readonly target: VoidRecord },
  when: { readonly probe: BodyProbe; readonly occurredAt: string },
): {
  readonly world: GenerationWorld;
  readonly step: GenerationStep;
  readonly commands: readonly GenerationCommand[];
} {
  const { id, role, buildId } = opening.spec;
  const { target } = opening;
  const command: LoggedInsertBody = {
    type: "insert_body",
    targetVoidId: target.id,
    buildId,
    occurredAt: when.occurredAt,
  };
  const applied = runCommand(world, command, when.probe);
  if (!applied.result.ok) {
    return {
      world,
      step: notPlaced(id, role, buildId, applied.result.reason, [command]),
      commands: [command],
    };
  }
  if (applied.result.effect.type !== "body_inserted") {
    throw new Error("generateKitchen: insertBody returned a non-insert effect");
  }
  return {
    world: applied.world,
    step: placed(id, role, buildId, applied.result.effect.placementId, [
      command,
    ]),
    commands: [command],
  };
}

/** One wall cabinet on every placed body whose catalogue row declares one owed (ADR 0183 decisions 1 and 2, ADR 0193
 *  decision 2), except a body on a large U's back wall (ADR 0193 decision 5): on its declared top, as wide as the body
 *  stands after every resize and fill, as tall as the opening the room leaves. It is placed wherever the insert
 *  succeeds, so the freestanding fridge, whose opening starts at 1850, gets a shortened one from a 2501 mm ceiling up
 *  (the owner's ask is "always place it"). A column's opening starts at 2200, so a ceiling of 2201 to 2599 mm is
 *  refused `OPENING_TOO_SHORT` and a column's cabinet is placed from 2600 mm; at 2200 mm or below no opening exists.
 *  Either way the step is logged as not placed, and a missing opening is logged rather than thrown. A planned body
 *  that was not placed gets no step. */
function insertWhatIsOwedOverTheBodies(
  world: GenerationWorld,
  input: {
    readonly plannedBases: readonly UPlannedGenerationBase[];
    readonly placedBaseIds: ReadonlyMap<string, string>;
    readonly room: Design["room"];
    readonly probe: BodyProbe;
    readonly occurredAt: string;
  },
): {
  readonly world: GenerationWorld;
  readonly steps: readonly GenerationStep[];
  readonly commands: readonly GenerationCommand[];
} {
  const steps: GenerationStep[] = [];
  const commands: GenerationCommand[] = [];
  let current = world;
  for (const planned of input.plannedBases) {
    const body = placedBodyOwedOneFor(current, planned, {
      placedBaseIds: input.placedBaseIds,
      room: input.room,
    });
    if (body === undefined) continue;
    const applied = insertOverWhereAnOpeningMayBeMissing(
      current,
      overBodySpec({ catalog: current.catalog, planned, body }),
      { probe: input.probe, occurredAt: input.occurredAt },
    );
    current = applied.world;
    commands.push(...applied.commands);
    steps.push(applied.step);
  }
  return { world: current, steps, commands };
}

/** The placement of a planned base that was placed and is owed a wall body over it. */
function placedBodyOwedOneFor(
  world: GenerationWorld,
  planned: UPlannedGenerationBase,
  context: {
    readonly placedBaseIds: ReadonlyMap<string, string>;
    readonly room: Design["room"];
  },
): DesignPlacement | undefined {
  const placementId = context.placedBaseIds.get(planned.id);
  if (
    placementId === undefined ||
    !isAWallBodyOwedOverBody(planned, {
      room: context.room,
      catalog: world.catalog,
    })
  ) {
    return undefined;
  }
  return placementById(world.design, placementId);
}

/** The cabinet over `body`: the declared top is its floor, and its own span is the opening's. */
function overBodySpec(input: {
  readonly catalog: BodyCatalog;
  readonly planned: UPlannedGenerationBase;
  readonly body: DesignPlacement;
}): InsertOverSpec {
  const { catalog, planned, body } = input;
  return {
    id: overBodyStepId(planned.id),
    role: OVER_BODY_ROLE,
    buildId: WALL_CABINET_BUILD_ID,
    floorMm: floorOfTheWallBodyOverBody(
      { y0Mm: body.y0Mm, buildId: planned.buildId },
      catalog,
    ),
    over: body,
  };
}

/** One top-row cabinet over every upper placed in the wall row (the hood included), in a room tall
 *  enough to hold it. It stands over the upper, so a full-height body has none from this step; the wall body owed
 *  over a column is `insertWhatIsOwedOverTheBodies`' (ADR 0110 Amendment O9, ADR 0193). */
function insertTopRow(
  world: GenerationWorld,
  steps: readonly GenerationStep[],
  input: {
    readonly room: Design["room"];
    readonly occurredAt: string;
    readonly probe: BodyProbe;
  },
): {
  readonly world: GenerationWorld;
  readonly steps: readonly GenerationStep[];
  readonly commands: readonly GenerationCommand[];
} {
  const topSteps: GenerationStep[] = [];
  const commands: GenerationCommand[] = [];
  let current = world;
  if (!hasRoomForATopRow(input.room)) {
    return { world, steps: topSteps, commands };
  }
  for (const upper of steps.filter(isAPlacedUpper)) {
    const applied = insertOver(
      current,
      {
        id: `${TOP_STEP_ID_PREFIX}${upper.id}`,
        role: TOP_ROLE,
        buildId: WALL_CABINET_BUILD_ID,
        floorMm: TOP_ROW_Y0_MM,
        over: placementById(current.design, upper.placementId),
      },
      { probe: input.probe, occurredAt: input.occurredAt },
    );
    current = applied.world;
    commands.push(...applied.commands);
    topSteps.push(applied.step);
  }
  return { world: current, steps: topSteps, commands };
}

function isAPlacedUpper(
  step: GenerationStep,
): step is Extract<GenerationStep, { readonly status: "placed" }> {
  return (
    step.status === "placed" && (step.role === "upper" || step.role === "hood")
  );
}

function runCommand(
  world: GenerationWorld,
  command: GenerationCommand,
  probe: BodyProbe,
): { readonly world: GenerationWorld; readonly result: CommandResult } {
  const result =
    command.type === "insert_body"
      ? insertBody({
          design: world.design,
          catalog: world.catalog,
          columns: world.recordedColumns,
          voids: world.voids,
          target: { kind: "void", id: command.targetVoidId },
          buildId: command.buildId,
          probe,
          occurredAt: command.occurredAt,
        })
      : setWidth({
          design: world.design,
          catalog: world.catalog,
          columns: world.recordedColumns,
          target: { kind: "placement", id: command.placementId },
          widthMm: command.widthMm,
          probe,
          occurredAt: command.occurredAt,
        });
  return {
    world: result.ok ? applySuccessfulResult(world, result) : world,
    result,
  };
}

function loadWorld(
  design: Design,
  catalog: BodyCatalog,
  plannedBoundaries: PlannedBoundariesMm,
): GenerationWorld {
  const records = derivePlacementRecords(design, catalog);
  const recordedColumns = deriveRecordedColumns(
    records,
    design,
    toMetres(design.room.widthMm),
    COMPOSITION_WIDTH_LIMIT_MM,
    plannedBoundaries,
  );
  const columns = deriveColumns(
    records,
    design,
    design.room,
    COMPOSITION_WIDTH_LIMIT_MM,
    plannedBoundaries,
  );
  return {
    design,
    catalog,
    recordedColumns,
    columns,
    voids: recomputeVoids(records, columns),
    plannedBoundaries,
  };
}

/** The edge two consecutive planned bases share, wall by wall: where one planned tile ends and the next begins.
 *  A free-end fill is a planned base, so both its edges are here. Not the first base's near edge nor the last
 *  one's far edge: the leftover beyond a run's last base is not a planned tile, and composition merges it into
 *  that base (ADR 0166 criterion 15). */
function plannedBoundariesOf(plan: GenerationPlan): PlannedBoundariesMm {
  const walls = new Set(plan.bases.map((base) => base.wall));
  return new Map(
    [...walls].map((wall) => [wall, boundariesBetweenBasesOn(plan, wall)]),
  );
}

function boundariesBetweenBasesOn(
  plan: GenerationPlan,
  wall: DesignWall,
): readonly number[] {
  const onWall = plan.bases
    .filter((base) => base.wall === wall)
    .sort((first, second) => first.startMm - second.startMm);
  return onWall.slice(1).flatMap((base, index) => {
    const previous = onWall[index];
    return previous?.endMm === base.startMm ? [base.startMm] : [];
  });
}

function applySuccessfulResult(
  world: GenerationWorld,
  result: Extract<CommandResult, { readonly ok: true }>,
): GenerationWorld {
  const reconciled = reconcileSuccessfulCommandResult({
    result,
    catalog: world.catalog,
    previousRecordedColumns: world.recordedColumns,
    emptyColumnWidthLimitMm: COMPOSITION_WIDTH_LIMIT_MM,
    plannedBoundaries: world.plannedBoundaries,
  });
  return {
    design: reconciled.design,
    catalog: world.catalog,
    recordedColumns: reconciled.recordedColumns,
    columns: reconciled.columns,
    voids: reconciled.voids,
    plannedBoundaries: world.plannedBoundaries,
  };
}

/** The composed design's frozen map as the editor's own load derives it, with the editor's merge limit: the only
 *  map a customer sees. It moves no placement. */
function inTheEditorsCanonicalForm(world: GenerationWorld): Design {
  const records = derivePlacementRecords(world.design, world.catalog);
  const recordedColumns = deriveRecordedColumns(
    records,
    world.design,
    toMetres(world.design.room.widthMm),
  );
  return withFrozenMap(
    world.design,
    projectFrozenMap(recordedColumns, records),
  );
}

function plannedVoid(
  voids: readonly VoidRecord[],
  wall: DesignWall,
  y0Mm: number,
  startMm: number,
  endMm: number,
): VoidRecord {
  const found = findVoid(voids, wall, y0Mm, startMm, endMm);
  if (!found) {
    throw new Error(
      `generateKitchen: no ${wall} opening covers [${String(startMm)}, ${String(endMm)}] at ${String(y0Mm)}`,
    );
  }
  return found;
}

function findVoid(
  voids: readonly VoidRecord[],
  wall: DesignWall,
  y0Mm: number,
  startMm: number,
  endMm: number,
): VoidRecord | undefined {
  return voids.find((candidate) => {
    if (candidate.wall !== wall || Math.round(candidate.y0 * 1000) !== y0Mm)
      return false;
    const candidateStartMm = Math.round(
      (alongM(candidate, wall) - candidate.w / 2) * 1000,
    );
    const candidateEndMm = Math.round(
      (alongM(candidate, wall) + candidate.w / 2) * 1000,
    );
    return candidateStartMm === startMm && candidateEndMm >= endMm;
  });
}

function alongM(record: VoidRecord, wall: DesignWall): number {
  return wall === "A" ? record.x : record.z;
}

function isFreeEndBody(
  planned: UPlannedGenerationBase,
  world: GenerationWorld,
): boolean {
  const run = floorRunOf(world.design, planned.wall);
  return (
    run.endMm - planned.endMm <= declaredFreeEndFill(world.catalog).floorMm
  );
}

/** The floor run `wall` of `design`'s room was planned against, at the depth the design stands at: a U's three, or
 *  the L's and the straight room's two. Wall C exists in a U alone. */
function floorRunOf(design: Design, wall: DesignWall): FreeRunMm {
  const run = runsOf(design.room, cabinetDepthMmOf(design))[wall];
  if (run === undefined) {
    throw new Error(
      `generateKitchen: a ${design.room.shape} room has no wall ${wall}`,
    );
  }
  return run;
}

function placementById(design: Design, id: string): DesignPlacement {
  const placement = design.placements.find((candidate) => candidate.id === id);
  if (!placement)
    throw new Error(
      `generateKitchen: command reported missing placement ${id}`,
    );
  return placement;
}

/** Exactly one oven, never two and never zero (ADR 0110 Amendment E4). Zero means a planned column was
 *  refused after the hob gave its oven up: a programming error, so it throws rather than ships. */
function assertExactlyOneOven(design: Design): void {
  const ovenCount = design.placements.filter((placement) =>
    OVEN_BEARING_BUILD_IDS.has(placement.body.buildId),
  ).length;
  if (ovenCount === 1) return;
  throw new Error(
    `generateKitchen: a generated kitchen carries exactly one oven and this one carries ${String(ovenCount)}`,
  );
}

/** The hood over the hob is mandatory in every U (ADR 0110 *N3 revised* 11); a refused hood throws, as
 *  a missing oven does. */
function assertAHoodStandsOverTheHob(steps: readonly GenerationStep[]): void {
  const hood = steps.find((step) => step.role === "hood");
  if (hood?.status === "placed") return;
  throw new Error(
    "generateKitchen: a U's hob has no hood over it, and the hood is mandatory in every U",
  );
}

function assertGeneratedDesign(design: Design, catalog: BodyCatalog): void {
  const findings = validateDesignForCatalog(design, catalog);
  const overflowing = findOverflowingPlacementIds(design);
  if (findings.length > 0 || overflowing.length > 0) {
    throw new Error(
      `generateKitchen: generated invariant failed (${findings.map((finding) => finding.code).join(",")}; overflow ${overflowing.join(",")})`,
    );
  }
}

function placed(
  id: string,
  role: GenerationStep["role"],
  buildId: string,
  placementId: string,
  commands: readonly GenerationCommand[],
): GenerationStep {
  return { id, role, buildId, status: "placed", placementId, commands };
}

function notPlaced(
  id: string,
  role: GenerationStep["role"],
  buildId: string,
  reason: RejectionReason | GenerationPlanningReason,
  commands: readonly GenerationCommand[],
): GenerationStep {
  return { id, role, buildId, status: "not_placed", reason, commands };
}

function droppedReason(): GenerationPlanningReason {
  return { code: "DROPPED_FOR_FIT", params: EMPTY_PARAMS };
}

function minimumReason(): Extract<
  GenerationPlanningReason,
  { readonly code: "MINIMUM_NOT_MET" }
> {
  return { code: "MINIMUM_NOT_MET", params: EMPTY_PARAMS };
}

function noOpeningReason(): GenerationPlanningReason {
  return { code: "NO_OPENING", params: EMPTY_PARAMS };
}

function baseAbsentReason(): GenerationPlanningReason {
  return { code: "BASE_NOT_PLACED", params: EMPTY_PARAMS };
}

function refused(log: GenerationLog): GenerateKitchenResult {
  return { ok: false, reason: minimumReason(), log };
}

/** Replays the exact command sequence recorded by production through composition's funnel, at
 *  `COMPOSITION_WIDTH_LIMIT_MM`, and re-derives the result by the editor's own rule, as `generateKitchen` does.
 *  The only replay entry point: through the editor's funnel, a wider merge limit joins the planned tiles and the
 *  log no longer finds its openings (see ADR 0110 decision 2). */
export function replayGenerationLog(input: {
  readonly log: GenerationLog;
  readonly probeAt: BodyProbeFactory;
}): Design {
  const settings = stampedSettingsOf(input.log.newKitchenSettings);
  const shell = buildShellFor({
    room: input.log.plan.room,
    occurredAt: input.log.occurredAt,
    plan: input.log.plan,
    settings,
  });
  const catalog = catalogAtCabinetDepth(settings.cabinetDepthMm);
  const lease = input.probeAt(settings.cabinetDepthMm);
  return lease.use((probe) =>
    inTheEditorsCanonicalForm(
      input.log.commands.reduce(
        (world, command) => runCommand(world, command, probe).world,
        loadWorld(shell, catalog, plannedBoundariesOf(input.log.plan)),
      ),
    ),
  );
}
