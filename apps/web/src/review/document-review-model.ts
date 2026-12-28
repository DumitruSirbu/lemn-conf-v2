// The consumer organization's review as a value: the kitchen's specification, and why the document cannot be made yet.
// It runs no pricing and reads no book (`kitchen-specification.ts`), and none of its sentences speaks of a price, an
// offer or a quote.
import {
  findOverflowingPlacementIds,
  judgeDocumentEligibility,
  type BodyCatalog,
  type Design,
  type DisplayGroup,
  type DocumentRefusal,
  type WholeKitchenCatalogue,
} from "@lemnaria/configurator-domain";

import type { Content } from "@/i18n/content";
import { describePlacementLabel } from "@/price/price-breakdown-model";
import type { SaveStatus } from "@/persistence/save-coalescer";

import {
  describeKitchenSpecification,
  type KitchenSpecification,
} from "./kitchen-specification";
import type { NamedBody } from "./review-model";

/** Why the document is off: the code, its sentence, and the bodies it names in display order. */
export interface DocumentRefusalView {
  readonly code: DocumentRefusal["code"];
  readonly sentence: string;
  readonly bodies: readonly NamedBody[];
}

/** A kitchen with no body has nothing to list: only why, and the way back. */
export interface UnavailableDocumentReview {
  readonly kind: "unavailable";
  readonly refusal: DocumentRefusalView;
}

/** A kitchen with a body lists it even when a body is past its wall, so the customer sees what to mend. */
export interface AvailableDocumentReview {
  readonly kind: "available";
  readonly specification: KitchenSpecification;
  readonly refusal?: DocumentRefusalView;
}

export type DocumentReview =
  | UnavailableDocumentReview
  | AvailableDocumentReview;

export interface DescribeDocumentReviewInput {
  readonly content: Content;
  readonly design: Design;
  /** `projectDesignForDisplay`'s answer for `design`, verbatim. */
  readonly groups: readonly DisplayGroup[];
  readonly catalog: BodyCatalog;
  readonly catalogue: WholeKitchenCatalogue;
}

export function describeDocumentReview(
  input: DescribeDocumentReviewInput,
): DocumentReview {
  const { design } = input;
  const eligibility = judgeDocumentEligibility(
    design,
    findOverflowingPlacementIds(design),
  );
  const refusal =
    eligibility.kind === "refused"
      ? describeRefusal(eligibility.refusal, input)
      : undefined;
  if (refusal?.code === "NO_CABINET") return { kind: "unavailable", refusal };
  return {
    kind: "available",
    specification: describeKitchenSpecification(input),
    ...(refusal === undefined ? {} : { refusal }),
  };
}

function describeRefusal(
  refusal: DocumentRefusal,
  input: DescribeDocumentReviewInput,
): DocumentRefusalView {
  return {
    code: refusal.code,
    sentence: input.content.review.documentRefusalReasons[refusal.code],
    bodies:
      refusal.code === "BODIES_PAST_WALL"
        ? namePastTheWall(refusal.placementIds, input)
        : [],
  };
}

function namePastTheWall(
  placementIds: readonly string[],
  { groups, content }: DescribeDocumentReviewInput,
): readonly NamedBody[] {
  const overflowing = new Set(placementIds);
  return groups
    .flatMap((group) => group.entries)
    .filter((entry) => overflowing.has(entry.placementId))
    .map((entry) => ({
      placementId: entry.placementId,
      label: describePlacementLabel(entry, content),
    }));
}

/**
 * The sentence for a design the server refused because it holds a premium cabinet the account may not add. Every other
 * save status leaves the document on: it prints what the screen shows, and a PDF is not an edit.
 */
export function describeSaveRefusal(
  saveStatus: SaveStatus,
  content: Content,
): string | undefined {
  return saveStatus === "premium-locked"
    ? content.panel.premiumLockedNotice
    : undefined;
}
