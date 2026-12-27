import "server-only";

import type { OrganizationKind } from "@lemnaria/persistence";
import type { ReactElement, ReactNode } from "react";

import { readActivePriceBook } from "@/lib/server/active-price-book";
import { resolveRequestOrganization } from "@/lib/server/organization/request-organization";
import {
  PriceBookProvider,
  type PriceDisplay,
} from "@/price/price-book-provider";
import type { PriceBookRoot } from "@/price/price-book-root";
import { withCreatedRowKeys } from "@/translations/created-row-keys";

/**
 * A page's screen, handed the price book of this request: read once, here, and supplied to every price surface beneath it
 * (ADR 0062 seam 1). The one place a page asks for the book, so no page can read it twice or hand the browser another.
 *
 * This is the book **as it is read for rendering**: a created row names the messages its published words are in
 * (`withCreatedRowKeys`). That copy goes to the browser and nowhere else; the book a price publish stores and the
 * one a contact request is priced under are read without it.
 *
 * It also decides, from the kind of the organization the request's host names, whether the customer is shown a price
 * (ADR 0197 decision 3: the consumer platform serves end users without prices). The book still ships: hiding is a
 * rendering decision, and pricing, the review and the contact request keep running on it.
 */
export async function withActivePriceBook(
  screen: ReactNode,
): Promise<ReactElement> {
  const organization = await resolveRequestOrganization();
  const display = priceDisplayOf(organization.kind);
  return (
    <PriceBookProvider
      root={renderedRootOf(await readActivePriceBook())}
      display={display}
    >
      {screen}
    </PriceBookProvider>
  );
}

function priceDisplayOf(kind: OrganizationKind): PriceDisplay {
  switch (kind) {
    case "manufacturer":
      return "shown";
    case "consumer":
      return "hidden";
    default:
      throw new Error(
        `No price display is defined for organization kind "${String(kind)}".`,
      );
  }
}

function renderedRootOf(root: PriceBookRoot): PriceBookRoot {
  return root.kind === "active"
    ? { ...root, book: withCreatedRowKeys(root.book) }
    : root;
}
