import "server-only";

import {
  type CatalogueAvailability,
  type PriceBook,
} from "@lemnaria/configurator-domain";
import {
  DashboardStoreError,
  type ActivePriceVersion,
  type CatalogueAvailabilityStore,
  type OrganizationId,
  type PriceBookStore,
} from "@lemnaria/persistence";

import { requestOrganizationId } from "@/lib/server/price-stores-of-request";
import {
  reportNoPriceBook,
  type StoreFailureFacts,
} from "@/lib/server/price-book-log";
import { getPriceStores, type PriceStores } from "@/lib/server/price-stores";
import {
  MAX_DISABLED_ITEMS,
  projectAvailability,
} from "@/lib/server/project-availability";
import { parseStoredBook } from "@/lib/server/stored-price-book";
import { NO_PRICE_BOOK, type PriceBookRoot } from "@/price/price-book-root";

export { MAX_DISABLED_ITEMS };

type BookStores = Pick<PriceStores, "priceBook" | "availability">;

/**
 * The application's one price-book root on the server (ADR 0062 seam 1): the active version, parsed once and projected onto
 * the declared book, with the availability current when it was read (A-17). A request calls this once and hands the answer
 * to everything that prices it, so it holds the one `versionId` it is priced and digested under. A publish between two
 * requests is seen by the second alone.
 *
 * Every way of having no book is `NO_PRICE_BOOK` and nothing else, so no surface can tell them apart or fall back to a book
 * of its own (A-10). Each failure writes one line of its cause (`price-book-log.ts`); a version that was never published
 * writes none. A stored book whose `version` is not its version's id is refused: pricing asks for the book's own version,
 * and the contact request digests the id, so the two must name one identity. Only a defect propagates, after its line.
 *
 * The stores are an argument, with the stores of the request's organization as the default, so a test of a surface hands
 * in stores it counts. Stores handed in come with the organization they belong to, which every line this read writes
 * carries. The default is for a page or a route handler alone: the organization is told from the request's host, before
 * any `try`, so the framework's `404` for an unmapped host is not written down as a defect. A job never resolves by host
 * and so hands in the stores of the organization it holds.
 */
export function readActivePriceBook(): Promise<PriceBookRoot>;
export function readActivePriceBook(
  stores: BookStores,
  organization: OrganizationId,
): Promise<PriceBookRoot>;
export async function readActivePriceBook(
  stores?: BookStores,
  heldOrganization?: OrganizationId,
): Promise<PriceBookRoot> {
  if (stores !== undefined) {
    if (heldOrganization === undefined)
      throw new StoresWithoutOrganizationError();
    return readRootFrom(heldOrganization, () => Promise.resolve(stores));
  }
  const organization = await requestOrganizationId();
  return readRootFrom(organization, () => getPriceStores(organization));
}

/** Stores handed in with no organization: reading them as the request's organization's would be another tenant's book. */
class StoresWithoutOrganizationError extends Error {
  constructor() {
    super("readActivePriceBook was handed stores and no organization.");
    this.name = "StoresWithoutOrganizationError";
  }
}

async function readRootFrom(
  organization: OrganizationId,
  obtainStores: () => Promise<BookStores>,
): Promise<PriceBookRoot> {
  try {
    const { priceBook, availability } = await obtainStores();
    const version = await readActiveVersion(priceBook, organization);
    if (version === undefined) return NO_PRICE_BOOK;
    const book = readBookOf(version, organization);
    if (book === undefined) return NO_PRICE_BOOK;
    const current = await readCurrentAvailability(availability, organization);
    if (current === undefined) return NO_PRICE_BOOK;
    return {
      kind: "active",
      versionId: version.versionId,
      book,
      availability: current,
    };
  } catch (failure) {
    reportNoPriceBook({ organizationId: organization, cause: "unexpected" });
    throw failure;
  }
}

async function readActiveVersion(
  store: PriceBookStore,
  organization: OrganizationId,
): Promise<ActivePriceVersion | undefined> {
  try {
    const active = await store.readActive();
    return active.kind === "found" ? active.version : undefined;
  } catch (failure) {
    if (!(failure instanceof DashboardStoreError)) throw failure;
    reportNoPriceBook({
      organizationId: organization,
      cause:
        failure.failure === "unavailable"
          ? "store-unavailable"
          : "store-failed",
      store: factsOf(failure),
    });
    return undefined;
  }
}

/** The stored version's book, parsed, checked against its version's id and projected; the cause is logged when it is not. */
export function readBookOf(
  version: ActivePriceVersion,
  organization: OrganizationId,
): PriceBook | undefined {
  const book = parseStoredBook(version.book);
  if (book === undefined) {
    reportNoPriceBook({
      organizationId: organization,
      cause: "book-unparseable",
    });
    return undefined;
  }
  if (book.version !== version.versionId) {
    reportNoPriceBook({
      organizationId: organization,
      cause: "version-mismatch",
    });
    return undefined;
  }
  return book;
}

async function readCurrentAvailability(
  store: CatalogueAvailabilityStore,
  organization: OrganizationId,
): Promise<CatalogueAvailability | undefined> {
  try {
    const projected = projectAvailability(await store.readCurrent());
    if (projected.ok) return projected.availability;
    reportNoPriceBook({
      organizationId: organization,
      cause:
        projected.refusal === "too-large"
          ? "availability-too-large"
          : "availability-unreadable",
    });
    return undefined;
  } catch (failure) {
    if (!(failure instanceof DashboardStoreError)) throw failure;
    reportNoPriceBook({
      organizationId: organization,
      cause: "availability-unreadable",
      store: factsOf(failure),
    });
    return undefined;
  }
}

function factsOf(failure: DashboardStoreError): StoreFailureFacts {
  return { operation: failure.operation, kind: failure.failure };
}
