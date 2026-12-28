// Whether a kitchen may be handed to its owner as a document. A consumer organization shows no price and takes no
// request, so the rule asks nothing of a price book and has no pricing refusal; it is not `judgeSubmissionEligibility`,
// which stays the one rule for a quote. Fit is passed in as the fit query's answer, never measured here.
import type { Design } from "../design.js";
import { boundedFailureReason } from "../failure-text.js";

export type DocumentRefusal =
  | {
      readonly code: "BODIES_PAST_WALL";
      /** Exactly the fit query's answer, in its order. */
      readonly placementIds: readonly string[];
    }
  | { readonly code: "NO_CABINET" };

export type DocumentEligibility =
  | { readonly kind: "allowed" }
  | { readonly kind: "refused"; readonly refusal: DocumentRefusal };

/** The fit list names a body the design does not hold: a defect in the caller, never a customer's refusal. */
export class DocumentFactsContradictionError extends Error {
  constructor(detail: string) {
    super(
      `The document facts contradict each other: ${boundedFailureReason(detail)}`,
    );
    this.name = "DocumentFactsContradictionError";
  }
}

/**
 * A body past its wall first, then no body at all. An appliance-only kitchen is allowed: the document describes it.
 * `overflowingPlacementIds` is `findOverflowingPlacementIds(design)`, asked by the caller.
 */
export function judgeDocumentEligibility(
  design: Pick<Design, "placements">,
  overflowingPlacementIds: readonly string[],
): DocumentEligibility {
  assertFitNamesOnlyHeldBodies(design, overflowingPlacementIds);
  if (overflowingPlacementIds.length > 0) {
    return refused({
      code: "BODIES_PAST_WALL",
      placementIds: overflowingPlacementIds,
    });
  }
  if (design.placements.length === 0) return refused({ code: "NO_CABINET" });
  return { kind: "allowed" };
}

function assertFitNamesOnlyHeldBodies(
  design: Pick<Design, "placements">,
  overflowingPlacementIds: readonly string[],
): void {
  const held = new Set(design.placements.map(({ id }) => id));
  const unheld = overflowingPlacementIds.filter((id) => !held.has(id));
  if (unheld.length > 0) {
    throw new DocumentFactsContradictionError(
      `the fit list names bodies the design does not hold: ${unheld.join(", ")}`,
    );
  }
}

function refused(refusal: DocumentRefusal): DocumentEligibility {
  return { kind: "refused", refusal };
}
