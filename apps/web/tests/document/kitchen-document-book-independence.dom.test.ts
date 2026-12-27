// @vitest-environment happy-dom
//
// The consumer's document is the same whatever price book the page holds (C-3): none, the sample book, and a book that
// renames and switches off its tiers. The kitchens are the generators' composed ones, each carrying a tier pair, so a
// tier name, an availability or a row read from the book on any of them would show.
import {
  CONSUMER_WHOLE_KITCHEN_CATALOGUE,
  type Design,
} from "@lemnaria/configurator-domain";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/i18n/use-content", async () => {
  const { ro } = await import("../support/romanian-content");
  return { useContent: () => ro };
});

import { describeKitchenDocument } from "@/document/kitchen-document-model";
import { NO_PRICE_BOOK } from "@/price/price-book-root";
import { useDocumentReview } from "@/review/use-document-review";
import { useConfiguratorStore } from "@/store/configurator-store";

import { createFakeProbeFactory } from "../support/fake-body-probe";
import { ALL_VIEWS } from "../support/kitchen-document-of";
import { renderHook } from "../support/render-hook";
import { RENAMED_TIER_ROOT } from "../support/renamed-tier-book-root";
import { ro } from "../support/romanian-content";
import { SAMPLE_PRICE_ROOT } from "../support/sample-price-root";
import { VARIED_ARMS, variedKitchensOf } from "../support/varied-kitchens";

const EVERY_FIFTH_KITCHEN = 5;
const KITCHENS_FLOOR = 20;

const BOOKS = [NO_PRICE_BOOK, SAMPLE_PRICE_ROOT, RENAMED_TIER_ROOT];

/** The kitchen as generated, carrying its tier pair, and again with no tier stored, so the catalogue's defaults speak. */
function withAndWithoutItsTiers(design: Design): readonly Design[] {
  const { materialTierId, hardwareTierId, ...otherSettings } =
    design.settings ?? {};
  void materialTierId;
  void hardwareTierId;
  return [design, { ...design, settings: otherSettings }];
}

const designs = VARIED_ARMS.flatMap((arm) =>
  variedKitchensOf(arm)
    .filter((_, index) => index % EVERY_FIFTH_KITCHEN === 0)
    .flatMap((kitchen) => withAndWithoutItsTiers(kitchen.design)),
);

let hydrations = 0;

afterEach(() => {
  document.body.replaceChildren();
});

function documentUnder(book: (typeof BOOKS)[number], design: Design) {
  const store = useConfiguratorStore.getState();
  store.attachBodyProbe(createFakeProbeFactory());
  store.hydrate({
    design,
    designId: `document-book-${String((hydrations += 1))}`,
    revision: "1",
    canWrite: true,
  });
  const rendered = renderHook(
    useDocumentReview,
    (children) => children,
    book,
    CONSUMER_WHOLE_KITCHEN_CATALOGUE,
  );
  const review = rendered.result.current;
  rendered.unmount();
  if (review.kind !== "available")
    throw new Error(
      "a composed kitchen has bodies, so its review is available",
    );
  return describeKitchenDocument({
    content: ro,
    specification: review.specification,
    expectedViews: ALL_VIEWS,
    capturedViews: ALL_VIEWS,
    organizationName: "Lemnaria",
  });
}

describe("the consumer's document, over generated kitchens", () => {
  it("is swept over enough kitchens that a missing sweep would show", () => {
    expect(designs.length).toBeGreaterThanOrEqual(KITCHENS_FLOOR);
  });

  it("is deep-equal with no book, with the sample book and with a book that renames its tiers", () => {
    for (const design of designs) {
      const [none, sample, renamed] = BOOKS.map((book) =>
        documentUnder(book, design),
      );

      expect(sample).toEqual(none);
      expect(renamed).toEqual(none);
    }
  });
});
