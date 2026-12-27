import "server-only";

import {
  CONSUMER_WHOLE_KITCHEN_CATALOGUE,
  type WholeKitchenCatalogue,
} from "@lemnaria/configurator-domain";
import type { OrganizationKind } from "@lemnaria/persistence";
import type { ReactElement, ReactNode } from "react";

import { readActivePriceBook } from "@/lib/server/active-price-book";
import { resolveRequestOrganization } from "@/lib/server/organization/request-organization";
import {
  PriceBookProvider,
  type PriceDisplay,
} from "@/price/price-book-provider";
import { NO_PRICE_BOOK, type PriceBookRoot } from "@/price/price-book-root";
import type { ReviewMode } from "@/price/review-mode";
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
 * (ADR 0197 decision 3: the consumer platform serves end users without prices), what the review's call to action does,
 * and which whole-kitchen catalogue is offered in place of the book's tiers. The book still ships: hiding is a
 * rendering decision, and pricing, the review and the contact request keep running on it.
 */
export async function withActivePriceBook(
  screen: ReactNode,
): Promise<ReactElement> {
  const organization = await resolveRequestOrganization();
  const { display, reviewMode, catalogue } = presentationOf(organization.kind);
  return (
    <PriceBookProvider
      root={renderedRootOf(await readActivePriceBook())}
      display={display}
      reviewMode={reviewMode}
      catalogue={catalogue}
    >
      {screen}
    </PriceBookProvider>
  );
}

/**
 * A page's screen, told only whether the request's customer is shown a price. For a page that holds no figure and so
 * needs no book, but has prose that must not speak of one: the book is not read and nothing of it is sent to the
 * browser, so the screen is handed the book a tree without one has (`NO_PRICE_BOOK`).
 */
export async function withPriceDisplay(
  screen: ReactNode,
): Promise<ReactElement> {
  const organization = await resolveRequestOrganization();
  const { display, reviewMode, catalogue } = presentationOf(organization.kind);
  return (
    <PriceBookProvider
      root={NO_PRICE_BOOK}
      display={display}
      reviewMode={reviewMode}
      catalogue={catalogue}
    >
      {screen}
    </PriceBookProvider>
  );
}

/** What an organization's kind decides about the pages it serves, all in one place so no wrapper can decide one of the
 *  three and forget the others. */
interface OrganizationPresentation {
  readonly display: PriceDisplay;
  readonly reviewMode: ReviewMode;
  readonly catalogue: WholeKitchenCatalogue | undefined;
}

const MANUFACTURER_PRESENTATION: OrganizationPresentation = {
  display: "shown",
  reviewMode: "quote",
  catalogue: undefined,
};

const CONSUMER_PRESENTATION: OrganizationPresentation = {
  display: "hidden",
  reviewMode: "pdf",
  catalogue: CONSUMER_WHOLE_KITCHEN_CATALOGUE,
};

function presentationOf(kind: OrganizationKind): OrganizationPresentation {
  switch (kind) {
    case "manufacturer":
      return MANUFACTURER_PRESENTATION;
    case "consumer":
      return CONSUMER_PRESENTATION;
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
