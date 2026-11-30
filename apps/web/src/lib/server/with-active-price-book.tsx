import "server-only";

import type { ReactElement, ReactNode } from "react";

import { readActivePriceBook } from "@/lib/server/active-price-book";
import { PriceBookProvider } from "@/price/price-book-provider";
import type { PriceBookRoot } from "@/price/price-book-root";
import { withCreatedRowKeys } from "@/translations/created-row-keys";

/**
 * A page's screen, handed the price book of this request: read once, here, and supplied to every price surface beneath it
 * (ADR 0062 seam 1). The one place a page asks for the book, so no page can read it twice or hand the browser another.
 *
 * This is the book **as it is read for rendering**: a created row names the messages its published words are in
 * (`withCreatedRowKeys`, M14 W6). That copy goes to the browser and nowhere else; the book a price publish stores and the
 * one a contact request is priced under are read without it.
 */
export async function withActivePriceBook(
  screen: ReactNode,
): Promise<ReactElement> {
  return (
    <PriceBookProvider root={renderedRootOf(await readActivePriceBook())}>
      {screen}
    </PriceBookProvider>
  );
}

function renderedRootOf(root: PriceBookRoot): PriceBookRoot {
  return root.kind === "active"
    ? { ...root, book: withCreatedRowKeys(root.book) }
    : root;
}
