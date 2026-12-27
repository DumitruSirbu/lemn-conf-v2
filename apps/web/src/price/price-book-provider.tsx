"use client";

import type { WholeKitchenCatalogue } from "@lemnaria/configurator-domain";
import { createContext, useContext, type ReactNode } from "react";

import type { PriceDisplay } from "./price-display";
import { NO_PRICE_BOOK, type PriceBookRoot } from "./price-book-root";
import type { ReviewMode } from "./review-mode";

// Fail closed: a surface rendered where no page supplied a book prices nothing, and shows no figure. The default is
// never a book, so an unwrapped tree cannot quietly price from a book of its own (A-10).
const PriceBookContext = createContext<PriceBookRoot>(NO_PRICE_BOOK);

export type { PriceDisplay };

// Defaults to `"shown"`, and that is not a leak: with no provider there is no book either (above), so no figure can be
// drawn. Only the page's wrapper ever supplies `"hidden"`, so a tree mounted without one behaves as it always did.
const PriceDisplayContext = createContext<PriceDisplay>("shown");

// The defaults are what a manufacturer's page supplies: a tree mounted without a wrapper asks for a quote and offers no
// catalogue, so it can neither print a PDF nor take tiers from anywhere but a book.
const ReviewModeContext = createContext<ReviewMode>("quote");
const CatalogueContext = createContext<WholeKitchenCatalogue | undefined>(
  undefined,
);

/**
 * Hands the page's price-book root, read once on the server for this request, to every price surface beneath it. It is
 * context and not the configurator store on purpose: the store is a module singleton that no server render may write
 * (ADR 0133 decision 2), and a book is a fact about a request, not about a design. It hands down, beside the book,
 * whether the request's customer is shown a price (`PriceDisplay`), what the review's call to action does
 * (`ReviewMode`) and the whole-kitchen catalogue a consumer organization offers in place of a book. The last two are
 * required, so a wrapper that forgot to decide them does not compile.
 */
export function PriceBookProvider({
  root,
  display = "shown",
  reviewMode,
  catalogue,
  children,
}: {
  readonly root: PriceBookRoot;
  readonly display?: PriceDisplay;
  readonly reviewMode: ReviewMode;
  readonly catalogue: WholeKitchenCatalogue | undefined;
  readonly children: ReactNode;
}) {
  return (
    <PriceBookContext value={root}>
      <PriceDisplayContext value={display}>
        <ReviewModeContext value={reviewMode}>
          <CatalogueContext value={catalogue}>{children}</CatalogueContext>
        </ReviewModeContext>
      </PriceDisplayContext>
    </PriceBookContext>
  );
}

export function usePriceBookRoot(): PriceBookRoot {
  return useContext(PriceBookContext);
}

export function usePriceDisplay(): PriceDisplay {
  return useContext(PriceDisplayContext);
}

export function useReviewMode(): ReviewMode {
  return useContext(ReviewModeContext);
}

/** A consumer organization's page was mounted without the catalogue its wrapper hands down: a defect, never a state. */
export class MissingConsumerCatalogueError extends Error {
  constructor() {
    super(
      "A review in PDF mode needs the consumer catalogue, and the page's wrapper supplied none",
    );
    this.name = "MissingConsumerCatalogueError";
  }
}

/** The catalogue a consumer organization offers, or nothing under a manufacturer: its tiers come from the book. */
export function useWholeKitchenCatalogue(): WholeKitchenCatalogue | undefined {
  return useContext(CatalogueContext);
}
