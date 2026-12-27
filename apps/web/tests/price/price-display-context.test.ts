// The price display is a second context beside the book. With no provider, or a provider that names none, a
// tree draws prices as it always did; only an explicit "hidden" from the page's wrapper changes it.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  PriceBookProvider,
  usePriceDisplay,
  type PriceDisplay,
} from "@/price/price-book-provider";

import { SAMPLE_PRICE_ROOT } from "../support/sample-price-root";

function Probe() {
  return createElement("p", null, usePriceDisplay());
}

function displayUnder(
  display: PriceDisplay | undefined,
): string | null | undefined {
  const markup = renderToStaticMarkup(
    createElement(PriceBookProvider, {
      reviewMode: "quote",
      catalogue: undefined,
      root: SAMPLE_PRICE_ROOT,
      ...(display === undefined ? {} : { display }),
      children: createElement(Probe),
    }),
  );
  return /<p>([^<]*)<\/p>/.exec(markup)?.[1];
}

describe("usePriceDisplay", () => {
  it("answers shown with no provider at all, where there is no book to draw a figure from either", () => {
    expect(renderToStaticMarkup(createElement(Probe))).toBe("<p>shown</p>");
  });

  it("answers shown under a provider that names no display", () => {
    expect(displayUnder(undefined)).toBe("shown");
  });

  it("answers what the provider names", () => {
    expect(displayUnder("shown")).toBe("shown");
    expect(displayUnder("hidden")).toBe("hidden");
  });

  it("answers the nearest provider's display", () => {
    const markup = renderToStaticMarkup(
      createElement(PriceBookProvider, {
        reviewMode: "quote",
        catalogue: undefined,
        root: SAMPLE_PRICE_ROOT,
        display: "hidden",
        children: createElement(PriceBookProvider, {
          reviewMode: "quote",
          catalogue: undefined,
          root: SAMPLE_PRICE_ROOT,
          display: "shown",
          children: createElement(Probe),
        }),
      }),
    );

    expect(markup).toBe("<p>shown</p>");
  });
});
