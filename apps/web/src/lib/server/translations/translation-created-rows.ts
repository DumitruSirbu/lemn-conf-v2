import "server-only";

import type { OrganizationId, PriceBookStore } from "@lemnaria/persistence";

import { parseStoredBook } from "@/lib/server/stored-price-book";
import { getPriceStores } from "@/lib/server/price-stores";
import {
  createdRowsOf,
  type CreatedRow,
} from "@/translations/created-row-keys";

// **Which rows the dashboard created, in the book a customer is priced from**. Only the active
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

/** The active book and the one a request that read its id just before a price publish still needs, per organization. */
const MEMOISED_BOOK_COUNT = 2;

/** What this module asks of an organization's price stores: the book it reads the active version from. */
type PriceBookReader = (
  organization: OrganizationId,
) => Promise<{ readonly priceBook: Pick<PriceBookStore, "readActive"> }>;

const readPriceBookOfProcess: PriceBookReader = (organization) =>
  getPriceStores(organization);

/**
 * The rows parsed out of each organization's books, per price version id, oldest first. A version's book is immutable, so
 * a memoised parse never goes stale, and the whole book is parsed once per version and not once per page. Keyed by
 * organization first, because two organizations' books may carry one version id and hold different rows: an entry is
 * never read or evicted across organizations. At most one entry per organization the directory issued (I4).
 */
const rowsByOrganization = new Map<
  OrganizationId,
  Map<string, ActiveCreatedRows>
>();

/**
 * The created rows of the active price version of `organization`. Before any version is published there are none. A store
 * that fails, and a stored book that is not one, **throw**: a caller that writes must not read "the store was down" as "no
 * such row", and the loader, which must never fail a page, catches it.
 */
export async function readActiveCreatedRows(
  organization: OrganizationId,
  priceBookOf: PriceBookReader = readPriceBookOfProcess,
): Promise<ActiveCreatedRows> {
  const { priceBook } = await priceBookOf(organization);
  const active = await priceBook.readActive();
  if (active.kind !== "found") return NO_ROWS;
  const memoised = memoOf(organization).get(active.version.versionId);
  return memoised ?? parsedRowsOf(organization, active.version);
}

function memoOf(organization: OrganizationId): Map<string, ActiveCreatedRows> {
  const existing = rowsByOrganization.get(organization);
  if (existing !== undefined) return existing;
  const created = new Map<string, ActiveCreatedRows>();
  rowsByOrganization.set(organization, created);
  return created;
}

function parsedRowsOf(
  organization: OrganizationId,
  version: { readonly versionId: string; readonly book: unknown },
): ActiveCreatedRows {
  const book = parseStoredBook(version.book);
  if (book?.version !== version.versionId) {
    throw new Error("The active price book is not readable.");
  }
  const parsed: ActiveCreatedRows = {
    bookVersionId: version.versionId,
    rows: createdRowsOf(book),
  };
  const memo = memoOf(organization);
  memo.set(version.versionId, parsed);
  evictOldestBooks(memo);
  return parsed;
}

function evictOldestBooks(memo: Map<string, ActiveCreatedRows>): void {
  while (memo.size > MEMOISED_BOOK_COUNT) {
    const [oldest] = memo.keys();
    if (oldest === undefined) return;
    memo.delete(oldest);
  }
}
