// What the *Poziție* row may offer for one selected body (ADR 0191, DEVELOPMENT-SPEC §9). The move half
// asks `moveColumn` once per domain side and discards the design, as `width-steps.ts` does, so "offered"
// and "accepted" cannot drift apart: no rule here decides what a move may do. The screen's left and right
// are the app's to map onto `lower` and `higher`. Move half only; the width half is not built here.
import type { CommandTarget } from "../commands/command-result.js";
import { moveColumn } from "../commands/move-column.js";
import type { MoveSide, RejectionDetail } from "../commands/rejection.js";
import type { Design } from "../design.js";
import type { BodyCatalog, Column } from "../void-engine.js";
import { DISCARDED_OCCURRED_AT } from "./width-options.js";

export interface PositionActionsInput {
  readonly design: Design;
  readonly catalog: BodyCatalog;
  /** ADR 0011 Gap D's frozen extents in their recorded face, as `moveColumn` takes them. */
  readonly columns: ReadonlyMap<string, Column>;
  readonly target: CommandTarget;
}

/** The engine's answer for one side: accepted, or the refusal carried whole so a surface resolves its
 *  sentence through the one resolver every refusal goes through. */
export type MoveVerdict =
  | { readonly status: "available" }
  | { readonly status: "refused"; readonly reason: RejectionDetail };

export interface PositionActions {
  /** Keyed by the wall's own direction, never by screen side. */
  readonly move: Readonly<Record<MoveSide, MoveVerdict>>;
}

/** `undefined` where there is nothing to say: a void, or a target that no longer resolves. Every other
 *  selection gets a verdict on both sides, including a corner (refused, with its reason), because the
 *  panel owes the customer why a button is disabled. */
export function positionActionsFor(
  input: PositionActionsInput,
): PositionActions | undefined {
  if (input.target.kind === "void") return undefined;
  const lower = judgeMove(input, "lower");
  const higher = judgeMove(input, "higher");
  if (isAMissingTarget(lower) || isAMissingTarget(higher)) return undefined;
  return { move: { lower, higher } };
}

/** One side, by running the command. The design it returns is dropped; only the verdict survives. */
function judgeMove(
  input: PositionActionsInput,
  towards: MoveSide,
): MoveVerdict {
  const result = moveColumn({
    ...input,
    towards,
    occurredAt: DISCARDED_OCCURRED_AT,
  });
  if (result.ok) return { status: "available" };
  return { status: "refused", reason: result.reason };
}

function isAMissingTarget(verdict: MoveVerdict): boolean {
  return (
    verdict.status === "refused" && verdict.reason.code === "TARGET_NOT_FOUND"
  );
}
