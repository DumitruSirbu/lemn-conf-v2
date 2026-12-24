import "server-only";

import type {
  DashboardStoreFailure,
  DashboardStoreOperation,
} from "@lemnaria/persistence";

import type { LineOrganization } from "@/lib/server/organization/log-organization";

/** Why a request was handed no price book. A closed list, so a line can only say one of these. */
export const NO_PRICE_BOOK_CAUSES = [
  "store-unavailable",
  "store-failed",
  "book-unparseable",
  "version-mismatch",
  "availability-unreadable",
  "availability-too-large",
  "unexpected",
] as const;

export type NoPriceBookCause = (typeof NO_PRICE_BOOK_CAUSES)[number];

/** What a store said went wrong: the operation and kind of its own closed lists, never a message or a value. */
export interface StoreFailureFacts {
  readonly operation: DashboardStoreOperation;
  readonly kind: DashboardStoreFailure;
}

const LABEL = "[price-book]";
const EVENT = "no-price-book";

/** One request's failure to be handed a book: the organization it was priced for, the cause, and a store's facts. */
export interface NoPriceBookReport extends LineOrganization {
  readonly cause: NoPriceBookCause;
  readonly store?: StoreFailureFacts;
}

/**
 * One line for one request that was handed no book: the organization, the cause, and for a store's failure its operation
 * and kind. The line is built from these alone, so nothing of a book, a version or a thrown message can be written. A
 * version that was never published is not a failure and writes no line.
 *
 * The write may not throw: a diagnostic that can fail would replace the answer it exists to explain.
 */
export function reportNoPriceBook({
  organizationId,
  cause,
  store,
}: NoPriceBookReport): void {
  const line =
    store === undefined
      ? { event: EVENT, organizationId, cause }
      : {
          event: EVENT,
          organizationId,
          cause,
          operation: store.operation,
          kind: store.kind,
        };
  try {
    console.error(LABEL, line);
  } catch {
    // Nothing to fall back to, and nothing may escape.
  }
}
