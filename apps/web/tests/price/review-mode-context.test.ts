// The review mode and the catalogue are two more contexts beside the book. A page must name both, so a provider that
// does not is a type error; a tree with no provider at all asks for a quote and offers no catalogue.
import { CONSUMER_WHOLE_KITCHEN_CATALOGUE } from "@lemnaria/configurator-domain";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  PriceBookProvider,
  useReviewMode,
  useWholeKitchenCatalogue,
} from "@/price/price-book-provider";
import { NO_PRICE_BOOK } from "@/price/price-book-root";

function Probe() {
  const catalogue = useWholeKitchenCatalogue();
  return createElement(
    "p",
    null,
    `${useReviewMode()}|${catalogue === undefined ? "no catalogue" : "catalogue"}`,
  );
}

describe("the review mode and the catalogue a provider hands down", () => {
  it("answers a quote and no catalogue with no provider at all, as a manufacturer's page does", () => {
    expect(renderToStaticMarkup(createElement(Probe))).toBe(
      "<p>quote|no catalogue</p>",
    );
  });

  it("answers what the provider names", () => {
    const markup = renderToStaticMarkup(
      createElement(PriceBookProvider, {
        root: NO_PRICE_BOOK,
        reviewMode: "pdf",
        catalogue: CONSUMER_WHOLE_KITCHEN_CATALOGUE,
        children: createElement(Probe),
      }),
    );

    expect(markup).toBe("<p>pdf|catalogue</p>");
  });

  it("refuses to compile where a page names neither", () => {
    // @ts-expect-error -- `reviewMode` and `catalogue` are required, so a wrapper that forgot them does not compile
    const forgotten = createElement(PriceBookProvider, {
      root: NO_PRICE_BOOK,
      children: createElement(Probe),
    });

    expect(forgotten.props).toMatchObject({ root: NO_PRICE_BOOK });
  });
});
