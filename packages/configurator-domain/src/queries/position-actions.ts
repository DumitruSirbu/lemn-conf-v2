// What the *Poziție* row may offer for one selected body (ADR 0191, DEVELOPMENT-SPEC §9). Each half asks
// a command once per domain side and discards the design, as `width-steps.ts` does, so "offered" and
// "accepted" cannot drift apart: no rule here decides what a move or a growth may do. The move half runs
// `moveColumn`; the *Extinde* half runs `setWidth` at the one width ADR 0191 decision 5 computes. It applies no
// band or collision test of its own, because the command refuses a colliding growth (ADR 0192 decision 6), and
// it decides no width by a list of kinds. The one exception is membership: a selected hood is not offered
// *Extinde*, since a hood is outside its column's width (ADR 0035 decision 6). The screen's left and right are
// the app's to map onto `lower` and `higher`.
import type { BodyProbe } from "../body-probe.js";
import type { CommandTarget } from "../commands/command-result.js";
import { moveColumn } from "../commands/move-column.js";
import { facesACorner } from "../commands/move-neighbour.js";
import {
  emptyColumnExtent,
  findAdjacentEmptyColumn,
} from "../commands/plan-width-funding.js";
import type { MoveSide, RejectionDetail } from "../commands/rejection.js";
import {
  isHood,
  resolveColumnPlan,
} from "../commands/resolve-column-members.js";
import { intersectColumnWidths } from "../commands/resolve-column-width.js";
import { columnWidthChoices, setWidth } from "../commands/set-width.js";
import type { ColumnPlan, Side } from "../commands/width-resize-model.js";
import type { Design } from "../design.js";
import {
  derivePlacementRecords,
  type BodyCatalog,
  type Column,
  type PlacementRecord,
} from "../void-engine.js";
import { DISCARDED_OCCURRED_AT } from "./width-options.js";

export interface PositionActionsInput {
  readonly design: Design;
  readonly catalog: BodyCatalog;
  /** ADR 0011 Gap D's frozen extents in their recorded face, as `moveColumn` takes them. */
  readonly columns: ReadonlyMap<string, Column>;
  readonly target: CommandTarget;
  /** Needed by *Extinde* alone, as by `widthOptionsFor`: a resize rebuilds every member through the real
   *  builders and re-checks the measurement. Without one `extend` is absent, so nothing is offered that the
   *  tap might refuse. The move half never reads it. */
  readonly probe?: BodyProbe;
}

/** The engine's answer for one side: accepted, or the refusal carried whole so a surface resolves its
 *  sentence through the one resolver every refusal goes through. `acrossCorner` says the accepted move stands
 *  the column on another wall (ADR 0195 decision 11), and `towardCorner` that the command judged a refused side
 *  to face a corner, whatever the refusal's code, so the app never reads the corner off a code. */
export type MoveVerdict =
  | { readonly status: "available"; readonly acrossCorner: boolean }
  | {
      readonly status: "refused";
      readonly reason: RejectionDetail;
      readonly towardCorner: boolean;
    };

/** One *Extinde*: the column grows from `fromMm` to `toMm` by spending part of the `gapMm` beside it. */
export interface ExtendOffer {
  /** The side to send to `setWidth` as `fundFrom` to apply this offer: the one the offer was judged with, so a
   *  tap cannot spend the other gap (ADR 0191 decisions 4 and 6). The app does not map a domain side to it. */
  readonly fundFrom: Side;
  /** The column's extent, not the selected member's width (backlog 322): the two differ in a mixed column. */
  readonly fromMm: number;
  readonly toMm: number;
  /** The whole empty column the offer spends from; `toMm - fromMm` of it is used. */
  readonly gapMm: number;
}

/** At most one offer per domain side, present only where the command accepts the growth. */
export type ExtendOffers = Readonly<Partial<Record<MoveSide, ExtendOffer>>>;

export interface PositionActions {
  /** Keyed by the wall's own direction, never by screen side. */
  readonly move: Readonly<Record<MoveSide, MoveVerdict>>;
  /** Zero, one or two *Extinde* offers, one per abutting gap and keyed by the same domain side as `move`.
   *  Absent when the input carried no probe. */
  readonly extend?: ExtendOffers;
}

/** Both domain sides, in the order a surface lists them. */
export const MOVE_SIDES: readonly MoveSide[] = ["lower", "higher"];

/** The `setWidth` side that funds a growth towards each domain side: `higher` is +along, which
 *  `plan-width-funding.ts` calls `right`. */
const FUND_FROM_BY_SIDE: Readonly<Record<MoveSide, Side>> = {
  lower: "left",
  higher: "right",
};

/** `undefined` where there is nothing to say: a void, or a target that no longer resolves. Every other
 *  selection gets a verdict on both sides, including a corner (refused, with its reason), because the
 *  panel owes the customer why a button is disabled. */
export function positionActionsFor(
  input: PositionActionsInput,
): PositionActions | undefined {
  if (input.target.kind === "void") return undefined;
  const records = derivePlacementRecords(input.design, input.catalog);
  const record = records.find(({ id }) => id === targetIdOf(input));
  if (!record) return undefined;
  const selection = { records, record };
  const lower = judgeMove({ ...input, ...selection }, "lower");
  const higher = judgeMove({ ...input, ...selection }, "higher");
  if (isAMissingTarget(lower) || isAMissingTarget(higher)) return undefined;
  const move = { lower, higher };
  const { probe } = input;
  if (!probe) return { move };
  return { move, extend: extendOffersFor({ ...input, probe }, selection) };
}

/** The design's records, derived once, and the selected body's record among them. */
interface SelectedBody {
  readonly records: readonly PlacementRecord[];
  readonly record: PlacementRecord;
}

type MoveJudgementInput = PositionActionsInput & SelectedBody;

/** One side, by running the command. The design it returns is dropped; only the verdict survives. */
function judgeMove(input: MoveJudgementInput, towards: MoveSide): MoveVerdict {
  const result = moveColumn({
    ...input,
    towards,
    occurredAt: DISCARDED_OCCURRED_AT,
  });
  if (!result.ok) {
    return {
      status: "refused",
      reason: result.reason,
      towardCorner: faces(input, towards),
    };
  }
  return {
    status: "available",
    acrossCorner: standsOnAnotherWall(input.design, result.design),
  };
}

/** Whether the command's own corner predicate holds on this side, as the move branched on it. */
function faces(input: MoveJudgementInput, towards: MoveSide): boolean {
  return facesACorner({ ...input, towards });
}

/** Whether any placement the move wrote stands on a wall it did not stand on before. */
function standsOnAnotherWall(before: Design, after: Design): boolean {
  const wallBefore = new Map(
    before.placements.map((placement) => [placement.id, placement.wall]),
  );
  return after.placements.some(
    (placement) => wallBefore.get(placement.id) !== placement.wall,
  );
}

function isAMissingTarget(verdict: MoveVerdict): boolean {
  return (
    verdict.status === "refused" && verdict.reason.code === "TARGET_NOT_FOUND"
  );
}

type ExtendInput = PositionActionsInput & { readonly probe: BodyProbe };

function extendOffersFor(
  input: ExtendInput,
  { records, record }: SelectedBody,
): ExtendOffers {
  if (!canStep(input)) return {};
  // ADR 0035 decision 6: a hood is outside its column's width membership, so *Extinde*, a column-width action,
  // is never offered from it; `setWidth` on a selected hood would widen the hood itself. Its own width is the
  // stepper's business. Selected from the base, the same column extends and the hood keeps its width.
  if (isHood(record)) return {};
  const plan = resolveColumnPlan(input, records, record);
  if (!plan.ok) return {};

  const offers: Partial<Record<MoveSide, ExtendOffer>> = {};
  for (const side of MOVE_SIDES) {
    const offer = offerOnSide(input, records, plan.value, side);
    if (offer) offers[side] = offer;
  }
  return offers;
}

/** ADR 0035 decision 3's discriminator, read from `columnWidthChoices` as `widthStepsFor` reads it, so the
 *  stepper and the offer cannot disagree: no section, a `notResizable` answer, or no range with
 *  `minMm < maxMm` (a discrete choice) never extends. Not `fixedWidth` and not a list of kinds. */
function canStep(input: ExtendInput): boolean {
  const choices = columnWidthChoices(input);
  if (!choices || choices.notResizable) return false;
  return choices.widthRangesMm.some((range) => range.minMm < range.maxMm);
}

function targetIdOf(input: PositionActionsInput): string | undefined {
  return input.target.kind === "placement" ? input.target.id : undefined;
}

function offerOnSide(
  input: ExtendInput,
  records: readonly PlacementRecord[],
  plan: ColumnPlan,
  side: MoveSide,
): ExtendOffer | undefined {
  const fundFrom = FUND_FROM_BY_SIDE[side];
  const neighbour = findAdjacentEmptyColumn(
    input.columns,
    records,
    plan,
    fundFrom,
  );
  const gap = neighbour ? emptyColumnExtent(neighbour) : undefined;
  if (!gap) return undefined;

  const toMm = widestAcceptedWidth(input, plan, fundFrom, gap.widthMm);
  if (toMm === undefined) return undefined;
  return { fundFrom, fromMm: plan.extent.widthMm, toMm, gapMm: gap.widthMm };
}

/** `min(ceiling, current + gap)` stepped down to the widest width the command accepts (ADR 0191 decision 5).
 *  The column's buildable sizes stop at its ceiling. Candidates are the sizes above the extent, widest first; a
 *  refusal falls through to the next one down, and none left means no offer (never a fractional centre).
 *
 *  The `gapMm` filter is a cost bound and nothing else: the command refuses what the gap cannot fund, so every
 *  candidate it removes would be refused anyway and offered-iff-accepted does not depend on it. Without it a
 *  selection beside two gaps runs `setWidth` for every size on both sides (up to 24), each reaching the funding
 *  check before it is refused. */
function widestAcceptedWidth(
  input: ExtendInput,
  plan: ColumnPlan,
  fundFrom: Side,
  gapMm: number,
): number | undefined {
  const candidates = intersectColumnWidths(input.catalog, plan)
    .filter(
      (widthMm) =>
        widthMm > plan.extent.widthMm && widthMm - plan.extent.widthMm <= gapMm,
    )
    .reverse();
  return candidates.find(
    (widthMm) =>
      setWidth({
        ...input,
        widthMm,
        fundFrom,
        occurredAt: DISCARDED_OCCURRED_AT,
      }).ok,
  );
}
