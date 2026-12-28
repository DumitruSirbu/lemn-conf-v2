// The consumer organization's review as a value: a kitchen with a body opens, a body past its wall names the bodies and
// takes the sentence, a kitchen with none is unavailable, and only a premium-locked save refuses the document. No
// sentence of it speaks of a price, an offer or a quote.
import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  CONSUMER_WHOLE_KITCHEN_CATALOGUE,
  KITCHEN_L_DESIGN,
  projectDesignForDisplay,
  type Design,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import {
  describeDocumentReview,
  describeSaveRefusal,
  type DocumentReview,
} from "@/review/document-review-model";
import { describePlacementLabel } from "@/price/price-breakdown-model";
import type { SaveStatus } from "@/persistence/save-coalescer";

import { contentIn, type ContentLocale } from "../support/content-in-locale";
import { priceWordsIn } from "../support/price-words";
import { emptied, pastTheWall } from "../support/review-edits";

const LOCALES: readonly ContentLocale[] = ["ro", "ru"];
const EVERY_SAVE_STATUS: readonly SaveStatus[] = [
  "idle",
  "saving",
  "error",
  "stopped",
  "unauthorized",
  "premium-locked",
  "conflict",
];
/** An offer or a quote, in either language, matched at a word's start. */
const A_WORD_OF_AN_OFFER = /(^|[^\p{L}])(ofert|предложени|коммерческ)/iu;

function reviewOf(
  design: Design,
  locale: ContentLocale = "ro",
): DocumentReview {
  const catalog = buildKitchenLBodyCatalog(cabinetDepthMmOf(design));
  return describeDocumentReview({
    content: contentIn(locale),
    design,
    groups: projectDesignForDisplay(design, catalog),
    catalog,
    catalogue: CONSUMER_WHOLE_KITCHEN_CATALOGUE,
  });
}

describe("describeDocumentReview", () => {
  it("opens a kitchen with a body and refuses nothing", () => {
    const review = reviewOf(KITCHEN_L_DESIGN);

    expect(review.kind).toBe("available");
    expect(review.refusal).toBeUndefined();
  });

  it("makes a kitchen with no body unavailable, with the no-cabinet sentence and no bodies to name", () => {
    const review = reviewOf(emptied(KITCHEN_L_DESIGN));

    expect(review).toEqual({
      kind: "unavailable",
      refusal: {
        code: "NO_CABINET",
        sentence: contentIn("ro").review.documentRefusalReasons.NO_CABINET,
        bodies: [],
      },
    });
  });

  it("still lists a kitchen past its wall, and names the body that is, as the review words it", () => {
    const first = KITCHEN_L_DESIGN.placements[0];
    if (first === undefined) throw new Error("the sample kitchen holds a body");
    const design = pastTheWall(KITCHEN_L_DESIGN, new Set([first.id]));
    const catalog = buildKitchenLBodyCatalog(cabinetDepthMmOf(design));
    const named = projectDesignForDisplay(design, catalog)
      .flatMap((group) => group.entries)
      .filter((entry) => entry.placementId === first.id);

    const review = reviewOf(design);

    expect(review.kind).toBe("available");
    expect(review.refusal).toEqual({
      code: "BODIES_PAST_WALL",
      sentence: contentIn("ro").review.documentRefusalReasons.BODIES_PAST_WALL,
      bodies: named.map((entry) => ({
        placementId: entry.placementId,
        label: describePlacementLabel(entry, contentIn("ro")),
      })),
    });
  });

  it("lists every placement of a kitchen past its wall, so the customer sees what to mend", () => {
    const first = KITCHEN_L_DESIGN.placements[0];
    if (first === undefined) throw new Error("the sample kitchen holds a body");
    const review = reviewOf(pastTheWall(KITCHEN_L_DESIGN, new Set([first.id])));

    if (review.kind !== "available") throw new Error("the review must open");
    expect(
      review.specification.groups.flatMap((group) => group.rows),
    ).toHaveLength(KITCHEN_L_DESIGN.placements.length);
  });
});

describe.each(LOCALES)("the sentences, in %s", (locale) => {
  const content = contentIn(locale);
  const sentences = [
    content.review.documentRefusalReasons.NO_CABINET,
    content.review.documentRefusalReasons.BODIES_PAST_WALL,
    content.panel.premiumLockedNotice,
    content.review.tierUnavailable,
  ];

  it("name no price, no amount and no offer or quote", () => {
    for (const sentence of sentences) {
      expect(sentence.trim(), sentence).not.toBe("");
      expect(priceWordsIn(sentence, locale), sentence).toEqual([]);
      expect(sentence, sentence).not.toMatch(A_WORD_OF_AN_OFFER);
      expect(sentence, sentence).not.toMatch(/[₽€$]|\d/u);
    }
  });

  it("are not the quote review's sentences, which end by asking for an offer", () => {
    expect(content.review.documentRefusalReasons.NO_CABINET).not.toBe(
      content.review.refusalReasons.NO_CABINET,
    );
    expect(content.review.documentRefusalReasons.BODIES_PAST_WALL).not.toBe(
      content.review.refusalReasons.BODIES_PAST_WALL,
    );
  });
});

describe("describeSaveRefusal", () => {
  const ro = contentIn("ro");

  it("refuses a premium-locked design with its own sentence", () => {
    expect(describeSaveRefusal("premium-locked", ro)).toBe(
      ro.panel.premiumLockedNotice,
    );
  });

  it.each(EVERY_SAVE_STATUS.filter((status) => status !== "premium-locked"))(
    "leaves the document on under the save status %s",
    (status) => {
      expect(describeSaveRefusal(status, ro)).toBeUndefined();
    },
  );
});
