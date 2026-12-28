// One press of *Aplică* is one commit, or it is nothing: a side-effect-free preflight, then one commit. Every
// requested change runs against the previous command's design rather than the store, so a refusal partway
// leaves the store untouched. Three independent store actions left a design half changed, the sheet shut and
// `lastRejection` describing only the half that failed, while `global-settings.tsx` states that a partial apply
// is not a state this product has. A refusal is reachable: `setCabinetDepth` refuses `BODY_PROBE_UNAVAILABLE`
// with no probe attached, and the sheet offers every declared depth.
import {
  setCabinetDepth as setCabinetDepthOnDesign,
  setGlobalFinish as setGlobalFinishOnDesign,
  setHardwareTier as setHardwareTierOnDesign,
  setKitchenHandle as setKitchenHandleOnDesign,
  replaceColour as replaceColourOnDesign,
  replaceHandle as replaceHandleOnDesign,
  setMaterialTier as setMaterialTierOnDesign,
  cabinetDepthMmOf,
  refuse,
  sameFinish,
  type BodyCatalog,
  type BodyProbeFactory,
  type CommandResult,
  type CommandSuccess,
  type Design,
  type Finish,
  type Handle,
  type RejectionReason,
  type WholeKitchenTierInput,
} from "@lemnaria/configurator-domain";

/** Which of the whole-kitchen settings a refusal was about, published so the sheet can name which control to
 *  put back. */
export type WholeKitchenSetting =
  | "material"
  | "finish"
  | "hardware"
  | "handle"
  | "cabinetDepth";

/** A colour or handle replaced at every level the design stores it. A press carries at most one. A material change in
 *  the same press runs first and resets colours (ADR 0057), so a caller that means to replace a colour sends it in a
 *  press of its own. */
export type AppearanceReplacement =
  | { readonly kind: "finish"; readonly from: Finish; readonly to: Finish }
  | { readonly kind: "handle"; readonly from: Handle; readonly to: Handle };

/**
 * What one press asks for: the settings a customer chose and the ids on offer (the book's, or a consumer organization's
 * catalogue). An absent
 * field means "leave this setting alone", never "reset it to the default" (`global-settings.tsx`: apply writes
 * only what changed). A field naming what the design already carries is dropped too, so an untouched sheet
 * runs no command.
 */
export interface WholeKitchenSettingsRequest {
  readonly materialTierId?: string | undefined;
  /** ADR 0099's whole-kitchen colour. Absent means "leave it alone", which stops an untouched sheet stamping a
   *  global colour into a document that deliberately carries none (`resolveOpeningChoice`). */
  readonly finish?: Finish | undefined;
  readonly hardwareTierId?: string | undefined;
  /** The kitchen's handle. Absent means "leave it alone", like the colour: an untouched sheet must not stamp the
   *  slot's default into a document that chose none. Availability is the sheet's offer, not this request's. */
  readonly handle?: Handle | undefined;
  readonly cabinetDepthMm?: number | undefined;
  /** The replacement sheet's colour or handle choice. A replacement that would change nothing is dropped, so an
   *  unowed one runs no command and schedules no save. */
  readonly replacement?: AppearanceReplacement | undefined;
  /** `setMaterialTier` refuses an id its caller did not offer, so the offered list travels with the choice:
   *  one answer to "what is on offer" (ADR 0062 seam 1, `OfferedTierGroup.tierIds`). */
  readonly availableMaterialTierIds: readonly string[];
  readonly availableHardwareTierIds: readonly string[];
}

/** What the preflight needs from the store to run the chain without touching it. */
export interface WholeKitchenPreflightContext {
  readonly design: Design;
  /** A factory, never a built catalogue (see `SetCabinetDepthInput`): a caller that could pair one depth with
   *  another's map is a call site that is wrong rather than impossible. */
  readonly catalogAt: (cabinetDepthMm: number) => BodyCatalog;
  /** `undefined` until the scene attaches one, which is the state `BODY_PROBE_UNAVAILABLE` is the
   *  answer to. */
  readonly probeAt: BodyProbeFactory | undefined;
  readonly occurredAt: string;
}

/**
 * The preflight's three answers. `"unchanged"` is its own case rather than a success carrying the design back:
 * the store must not schedule a save, and a caller should read an answer rather than compare designs to learn
 * whether anything happened.
 */
export type WholeKitchenPreflight =
  | { readonly outcome: "unchanged" }
  | {
      readonly outcome: "ready";
      readonly result: CommandSuccess;
      /** The setting whose change produced `result`, the press's last: what a refusal of the commit names. */
      readonly setting: WholeKitchenSetting;
    }
  | {
      readonly outcome: "refused";
      readonly setting: WholeKitchenSetting;
      readonly reason: RejectionReason;
    };

/** One requested change, as the chain runs it: which setting it is about, and the command that
 *  carries it out over whatever design the previous link produced. */
interface PlannedChange {
  readonly setting: WholeKitchenSetting;
  readonly run: (design: Design) => CommandResult;
}

/**
 * Every requested change run in order, stopping at the first refusal. Nothing here writes: the domain's commands are
 * pure, so the whole press is evaluated before any of it is held, making the commit atomic without a rollback.
 * The order (material, colour, hardware, handle, replacement, depth) is load-bearing: a depth change rebuilds every body
 * so it must see the same press's material; the store applies the last result, whose effect `applyCommandResult` reads
 * the column map from, so depth stays last or a replacement result would drop the depth's frozen map; and colour runs
 * after material because a material change re-resolves `settings.finish` to the new default (ADR 0099
 * decision 6), which would discard a colour picked in the same press.
 */
export function preflightWholeKitchenSettings(
  request: WholeKitchenSettingsRequest,
  context: WholeKitchenPreflightContext,
): WholeKitchenPreflight {
  const planned = planChanges(request, context);
  let design = context.design;
  let last:
    | { result: CommandSuccess; setting: WholeKitchenSetting }
    | undefined;
  for (const change of planned) {
    const result = change.run(design);
    if (!result.ok)
      return {
        outcome: "refused",
        setting: change.setting,
        reason: result.reason,
      };
    design = result.design;
    last = { result, setting: change.setting };
  }
  return last === undefined
    ? { outcome: "unchanged" }
    : { outcome: "ready", ...last };
}

/** The changes this press asks for: an unnamed setting and one already stored are both dropped, so *apply
 *  writes only what changed* is decided in one place. */
function planChanges(
  request: WholeKitchenSettingsRequest,
  context: WholeKitchenPreflightContext,
): readonly PlannedChange[] {
  const applied = context.design.settings ?? {};
  const planned: PlannedChange[] = [];
  if (isTierChange(request.materialTierId, applied.materialTierId))
    planned.push(
      tierChange({
        setting: "material",
        command: setMaterialTierOnDesign,
        tierId: request.materialTierId,
        availableTierIds: request.availableMaterialTierIds,
        occurredAt: context.occurredAt,
      }),
    );
  if (isFinishChange(request.finish, applied.finish))
    planned.push(finishChange(request.finish, context.occurredAt));
  if (isTierChange(request.hardwareTierId, applied.hardwareTierId))
    planned.push(
      tierChange({
        setting: "hardware",
        command: setHardwareTierOnDesign,
        tierId: request.hardwareTierId,
        availableTierIds: request.availableHardwareTierIds,
        occurredAt: context.occurredAt,
      }),
    );
  if (isHandleChange(request.handle, applied.handle))
    planned.push(handleChange(request.handle, context.occurredAt));
  if (isOwedReplacement(request.replacement, context.design))
    planned.push(replacementChange(request.replacement, context.occurredAt));
  if (isDepthChange(request.cabinetDepthMm, context.design))
    planned.push(depthChange(request.cabinetDepthMm, context));
  return planned;
}

function isTierChange(
  requested: string | undefined,
  applied: string | undefined,
): requested is string {
  return requested !== undefined && requested !== applied;
}

/** `sameFinish`, not `===`: a finish is a value the document carries, so two structurally equal colours are
 *  one colour (ADR 0081). Re-applying the stored colour runs no command. */
function isFinishChange(
  requested: Finish | undefined,
  applied: Finish | undefined,
): requested is Finish {
  if (requested === undefined) return false;
  return applied === undefined || !sameFinish(requested, applied);
}

function isHandleChange(
  requested: Handle | undefined,
  applied: Handle | undefined,
): requested is Handle {
  return requested !== undefined && requested !== applied;
}

/** Whether the replacement would rewrite anything: a swap of an item for itself, or of one the design does not store at
 *  any level, is dropped, never run as a no-op the store would still save. Every level is read, as the commands write.
 *  `from` is judged against the design as it stands before the press, while the command runs on the design the press's
 *  earlier changes left, so a replacement is only reliable on its own. */
function isOwedReplacement(
  requested: AppearanceReplacement | undefined,
  design: Design,
): requested is AppearanceReplacement {
  if (requested === undefined) return false;
  if (requested.kind === "finish") {
    return (
      !sameFinish(requested.from, requested.to) &&
      finishesStoredIn(design).some((stored) =>
        sameFinish(stored, requested.from),
      )
    );
  }
  return (
    requested.from !== requested.to &&
    handlesStoredIn(design).includes(requested.from)
  );
}

/** Every colour the design stores: the kitchen's and each cabinet's own. */
export function finishesStoredIn(design: Design): readonly Finish[] {
  const kitchen = design.settings?.finish;
  const bodies = design.placements.map((placement) => placement.body.finish);
  return [kitchen, ...bodies].filter((finish) => finish !== undefined);
}

/** Every handle the design stores: the kitchen's, the top row's and each cabinet's own. */
export function handlesStoredIn(design: Design): readonly Handle[] {
  const { handle, topRowHandle } = design.settings ?? {};
  const bodies = design.placements.map((placement) => placement.body.handle);
  return [handle, topRowHandle, ...bodies].filter(
    (stored) => stored !== undefined,
  );
}

/** Read through `cabinetDepthMmOf`, so a document naming no depth is compared against the declared default it
 *  is built at. A depth change rebuilds every body and redraws the scene (ADR 0074), so applying an unchanged
 *  one would be the most expensive no-op in the product. */
function isDepthChange(
  requested: number | undefined,
  design: Design,
): requested is number {
  return requested !== undefined && requested !== cabinetDepthMmOf(design);
}

/** One tier setting's plan. The two tier commands take the same input, so they differ only by the function and
 *  the name a refusal is reported under. */
interface TierChangePlan {
  readonly setting: "material" | "hardware";
  readonly command: (input: WholeKitchenTierInput) => CommandResult;
  readonly tierId: string;
  readonly availableTierIds: readonly string[];
  readonly occurredAt: string;
}

function tierChange(plan: TierChangePlan): PlannedChange {
  return {
    setting: plan.setting,
    run: (design) =>
      plan.command({
        design,
        tierId: plan.tierId,
        availableTierIds: plan.availableTierIds,
        occurredAt: plan.occurredAt,
      }),
  };
}

/** The whole-kitchen colour's plan. It carries no offered list: the offer is a function of the design's own
 *  material (ADR 0099 decision 4), which `setGlobalFinish` reads off the design it rewrites. */
function finishChange(finish: Finish, occurredAt: string): PlannedChange {
  return {
    setting: "finish",
    run: (design) => setGlobalFinishOnDesign({ design, finish, occurredAt }),
  };
}

function handleChange(handle: Handle, occurredAt: string): PlannedChange {
  return {
    setting: "handle",
    run: (design) => setKitchenHandleOnDesign({ design, handle, occurredAt }),
  };
}

function replacementChange(
  replacement: AppearanceReplacement,
  occurredAt: string,
): PlannedChange {
  if (replacement.kind === "finish") {
    const { from, to } = replacement;
    return {
      setting: "finish",
      run: (design) => replaceColourOnDesign({ design, from, to, occurredAt }),
    };
  }
  const { from, to } = replacement;
  return {
    setting: "handle",
    run: (design) => replaceHandleOnDesign({ design, from, to, occurredAt }),
  };
}

function depthChange(
  cabinetDepthMm: number,
  context: WholeKitchenPreflightContext,
): PlannedChange {
  const { probeAt } = context;
  return {
    setting: "cabinetDepth",
    run: (design) =>
      probeAt
        ? setCabinetDepthOnDesign({
            design,
            catalogAt: context.catalogAt,
            cabinetDepthMm,
            probeAt,
            occurredAt: context.occurredAt,
          })
        : // The same safety net as the store's own action: every body is rebuilt through the insert path, so
          // without a probe there is nothing to rebuild against.
          refuse(design, { code: "BODY_PROBE_UNAVAILABLE", params: {} }),
  };
}
