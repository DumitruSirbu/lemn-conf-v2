// The review model: `describeReview` under a consumer organization's hidden price display answers a
// review with no figure, no amount on any row, no rounding note, no flagged-total sentence and no depth line (whose label
// states a percentage), and it decides eligibility exactly as the shown one does: hiding a price changes what is drawn,
// never whether a kitchen may be sent. Every case sets the hidden review against the shown one of the same priced kitchen.
import {
  DEEP_CABINET_DEPTH_MM,
  KITCHEN_L_DESIGN,
  type Design,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import {
  readSource,
  sourceFilesMatching,
} from "../lib/server/server-source-support";

import type { PriceDisplay } from "@/price/price-display";
import {
  describeReview,
  refusalSentenceOf,
  type PriceFreeReview,
  type ReviewView,
  type SubmitRefusalCode,
} from "@/review/review-model";

import roMessages from "../../src/messages/ro.json";
import {
  priceAndProject,
  type PricedKitchen,
} from "../support/generated-kitchens";
import { AN_AMOUNT } from "../support/figures-in-text";
import {
  emptied,
  pastTheWall,
  withAnUnofferedTier,
} from "../support/review-edits";
import { ro } from "../support/romanian-content";

function reviewOf(kitchen: PricedKitchen, display: PriceDisplay): ReviewView {
  return describeReview({
    content: ro,
    design: kitchen.design,
    pricing: kitchen.pricing,
    groups: kitchen.groups,
    display,
  });
}

function priceFreeOf(kitchen: PricedKitchen): PriceFreeReview {
  const view = reviewOf(kitchen, "hidden");
  if (view.kind !== "available-without-prices")
    throw new Error(`expected a review without prices, got ${view.kind}`);
  return view;
}

function deepKitchen(): PricedKitchen {
  return priceAndProject({
    ...KITCHEN_L_DESIGN,
    settings: {
      ...KITCHEN_L_DESIGN.settings,
      cabinetDepthMm: DEEP_CABINET_DEPTH_MM,
    },
  });
}

const SEEDED = priceAndProject(KITCHEN_L_DESIGN);

describe("a priced kitchen", () => {
  it("is a review with a figure, amounts and a rounding note when prices are shown, which is what the next case lacks", () => {
    const shown = reviewOf(SEEDED, "shown");

    expect(shown.kind).toBe("available");
    if (shown.kind !== "available") return;
    expect(shown.figure.amountText).toMatch(AN_AMOUNT);
    expect(shown.disclaimer.rounding).toBe(roMessages.review.roundedUpNote);
    expect(
      shown.groups
        .flatMap((group) => group.rows)
        .every((row) => row.amountText !== ""),
    ).toBe(true);
  });

  it("is a review of the same kind of name, with nothing that states a price, when prices are hidden", () => {
    const free = priceFreeOf(SEEDED);

    expect(free).not.toHaveProperty("figure");
    expect(free).not.toHaveProperty("overflowWarning");
    expect(free).not.toHaveProperty("depthLine");
    expect(free).not.toHaveProperty("disclaimer");
    expect(free).not.toHaveProperty("notIncluded");
    for (const row of [
      ...free.groups.flatMap((group) => group.rows),
      ...free.wholeKitchenRows,
    ]) {
      expect(row, row.key).not.toHaveProperty("amountText");
    }
    expect(JSON.stringify(free)).not.toMatch(AN_AMOUNT);
  });

  it("keeps every row, name, fact, the room line, the settings row and the way to contact", () => {
    const shown = reviewOf(SEEDED, "shown");
    const free = priceFreeOf(SEEDED);
    if (shown.kind !== "available") throw new Error("expected a review");

    expect(free.title).toBe(shown.title);
    expect(free.roomLine).toBe(shown.roomLine);
    expect(free.settingsRow).toEqual(shown.settingsRow);
    expect(free.rowDetails).toEqual(shown.rowDetails);
    expect(free.submit).toEqual(shown.submit);
    expect(
      free.groups.map(({ key, heading, rows }) => [
        key,
        heading,
        rows.map((row) => [row.key, row.label]),
      ]),
    ).toEqual(
      shown.groups.map(({ key, heading, rows }) => [
        key,
        heading,
        rows.map((row) => [row.key, row.label]),
      ]),
    );
    expect(free.wholeKitchenRows.map((row) => row.label)).toEqual(
      shown.wholeKitchenRows.map((row) => row.label),
    );
  });
});

describe("the depth line, whose label states a percentage", () => {
  it("is listed at 700 mm when prices are shown", () => {
    const shown = reviewOf(deepKitchen(), "shown");

    expect(shown.kind === "available" && shown.depthLine).toBeTruthy();
  });

  it("is not listed at 700 mm when prices are hidden, and no label carries a percent", () => {
    const free = priceFreeOf(deepKitchen());

    expect(free).not.toHaveProperty("depthLine");
    expect(free).not.toHaveProperty("depthLineAfterKey");
    expect(JSON.stringify(free)).not.toMatch(/\d\s*%/u);
  });
});

describe("eligibility, which hiding a price decides nothing about", () => {
  const PAST_THE_WALL: Design = pastTheWall(
    KITCHEN_L_DESIGN,
    new Set(KITCHEN_L_DESIGN.placements.slice(0, 1).map(({ id }) => id)),
  );
  const KITCHENS: readonly (readonly [string, Design])[] = [
    ["a kitchen with a body past its wall", PAST_THE_WALL],
    ["a kitchen with an empty design", emptied(KITCHEN_L_DESIGN)],
    ["a kitchen with an unoffered tier", withAnUnofferedTier(KITCHEN_L_DESIGN)],
  ];

  it.each(KITCHENS)(
    "refuses %s exactly as when prices are shown",
    (_name, design) => {
      const kitchen = priceAndProject(design);
      const shown = reviewOf(kitchen, "shown");
      const hidden = reviewOf(kitchen, "hidden");

      expect(shown.submit.kind).toBe("refused");
      expect(hidden.submit).toEqual(shown.submit);
      expect(hidden.kind === "unavailable").toBe(shown.kind === "unavailable");
    },
  );

  it("names the bodies past the wall under both displays, with no flagged-total sentence under the hidden one", () => {
    const kitchen = priceAndProject(PAST_THE_WALL);
    const shown = reviewOf(kitchen, "shown");
    const hidden = reviewOf(kitchen, "hidden");

    expect(shown.kind === "available" && shown.overflowWarning).toBe(
      ro.price.overflowingTotalWarning,
    );
    expect(hidden).not.toHaveProperty("overflowWarning");
    expect(hidden.submit).toEqual(shown.submit);
  });

  it("allows what is allowed when prices are shown", () => {
    expect(reviewOf(SEEDED, "shown").submit).toEqual({ kind: "allowed" });
    expect(reviewOf(SEEDED, "hidden").submit).toEqual({ kind: "allowed" });
  });
});

describe("no display named", () => {
  it("is the review a customer who is shown prices reads", () => {
    const withNone = describeReview({
      display: "shown",
      content: ro,
      design: SEEDED.design,
      pricing: SEEDED.pricing,
      groups: SEEDED.groups,
    });

    expect(withNone).toEqual(reviewOf(SEEDED, "shown"));
  });
});

describe("the production callers of describeReview", () => {
  const CALLS = /describeReview\(\{([\s\S]*?)\}\)[;,]/gu;
  const callers = sourceFilesMatching(/\bdescribeReview\(/u).filter(
    (path) => path !== "review/review-model.ts",
  );

  it("are the hook and the shop's notice, and no other module", () => {
    expect(callers.sort()).toEqual([
      "lib/server/mail/lead-notification.ts",
      "review/use-review.ts",
    ]);
  });

  it("each name the display in every call they make, so none can leave it to the default", () => {
    for (const path of callers) {
      const calls = [...readSource(path).matchAll(CALLS)];

      expect(calls.length, path).toBeGreaterThan(0);
      for (const call of calls) {
        expect(call[1], path).toMatch(/\bdisplay\b/u);
      }
    }
  });
});

describe("the sentence a refusal is told in", () => {
  it("is the shared one for every code under a shown display", () => {
    for (const code of Object.keys(
      ro.review.refusalReasons,
    ) as SubmitRefusalCode[]) {
      expect(refusalSentenceOf(ro, code, "shown")).toBe(
        ro.review.refusalReasons[code],
      );
    }
  });

  it("speaks of no price when the kitchen cannot be priced and the display is hidden, and changes no other code", () => {
    expect(refusalSentenceOf(ro, "PRICING_FAILED", "hidden")).toBe(
      ro.review.pricingFailedWithoutPrice,
    );
    expect(refusalSentenceOf(ro, "NO_CABINET", "hidden")).toBe(
      ro.review.refusalReasons.NO_CABINET,
    );
    expect(refusalSentenceOf(ro, "BODIES_PAST_WALL", "hidden")).toBe(
      ro.review.refusalReasons.BODIES_PAST_WALL,
    );
  });
});
