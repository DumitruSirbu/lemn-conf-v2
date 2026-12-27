"use client";

import { createContext, useContext, type ReactNode } from "react";

import { NO_PRICE_BOOK, type PriceBookRoot } from "./price-book-root";

// Fail closed: a surface rendered where no page supplied a book prices nothing, and shows no figure. The default is
// never a book, so an unwrapped tree cannot quietly price from a book of its own (A-10).
const PriceBookContext = createContext<PriceBookRoot>(NO_PRICE_BOOK);

/** Whether this request's customer is shown prices. Decided on the server from the organization's kind
 *  (`withActivePriceBook`), never by anything the browser sends. Hiding is render-only: pricing, the review and the
 *  contact request still run on the book. */
export type PriceDisplay = "shown" | "hidden";

// Defaults to `"shown"`, and that is not a leak: with no provider there is no book either (above), so no figure can be
// drawn. Only the page's wrapper ever supplies `"hidden"`, so a tree mounted without one behaves as it always did.
const PriceDisplayContext = createContext<PriceDisplay>("shown");

/**
 * Hands the page's price-book root, read once on the server for this request, to every price surface beneath it. It is
 * context and not the configurator store on purpose: the store is a module singleton that no server render may write
 * (ADR 0133 decision 2), and a book is a fact about a request, not about a design. It hands down, beside the book, whether
 * the request's customer is shown a price (`PriceDisplay`).
 */
export function PriceBookProvider({
  root,
  display = "shown",
  children,
}: {
  readonly root: PriceBookRoot;
  readonly display?: PriceDisplay;
  readonly children: ReactNode;
}) {
  return (
    <PriceBookContext value={root}>
      <PriceDisplayContext value={display}>{children}</PriceDisplayContext>
    </PriceBookContext>
  );
}

export function usePriceBookRoot(): PriceBookRoot {
  return useContext(PriceBookContext);
}

export function usePriceDisplay(): PriceDisplay {
  return useContext(PriceDisplayContext);
}
