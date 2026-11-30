import "server-only";

import type { PriceBookStore } from "@lemnaria/persistence";

import { parseStoredBook } from "@/lib/server/active-price-book";
import { getPriceStores } from "@/lib/server/price-stores";
import {
  createdRowsOf,
  type CreatedRow,
} from "@/translations/created-row-keys";

// **Which rows the dashboard created, in the book a customer is priced from** (M14 W6, security read N3). Only the active
// version's rows are injected into the catalogue, listed in the panel and writable, so a row a price publish deleted
// stops being any of them the moment the new version is active; its stored entry stays in the version it was written in.

/** The active book's created rows and the version of the book they were read from. */
export interface ActiveCreatedRows {
  /** The active price version; `NO_ACTIVE_BOOK` before any was published. */
  readonly bookVersionId: string;
  readonly rows: readonly CreatedRow[];
}

/** What a version id never is, for the memo key of "no book yet". */
const NO_ACTIVE_BOOK = "none";

const NO_ROWS: ActiveCreatedRows = Object.freeze({
  bookVersionId: NO_ACTIVE_BOOK,
  rows: [],
});

/**
 * The created rows of the active price version. Before any version is published there are none. A store that fails, and a
 * stored book that is not one, **throw**: a caller that writes must not read "the store was down" as "no such row", and the
 * loader, which must never fail a page, catches it.
 */
export async function readActiveCreatedRows(
  store?: Pick<PriceBookStore, "readActive">,
): Promise<ActiveCreatedRows> {
  const priceBook = store ?? (await getPriceStores()).priceBook;
  const active = await priceBook.readActive();
  if (active.kind !== "found") return NO_ROWS;
  const book = parseStoredBook(active.version.book);
  if (book?.version !== active.version.versionId) {
    throw new Error("The active price book is not readable.");
  }
  return {
    bookVersionId: active.version.versionId,
    rows: createdRowsOf(book),
  };
}
