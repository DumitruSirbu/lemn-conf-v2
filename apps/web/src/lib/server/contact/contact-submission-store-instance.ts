import "server-only";

import type {
  ContactSubmissionStore,
  OrganizationId,
  SentReferenceReader,
} from "@lemnaria/persistence";
import {
  NeonContactSubmissionStore,
  openScopedExecutor,
} from "@lemnaria/persistence";

/** What an organization's instance does: the route's writes and lookups, and the confirmation page's read, on their own
 *  two interfaces so each caller takes only what it uses. */
type ContactSubmissionDatabase = ContactSubmissionStore & SentReferenceReader;

/**
 * One store per organization, each over its own scoped executor; the ids are the
 * directory's (M18 plan §5.3, Caches).
 */
const storesByOrganization = new Map<
  OrganizationId,
  ContactSubmissionDatabase
>();

/**
 * The contact request store of an organization, made on first use and never at import or build, so no connection is
 * opened where no request is stored. A request that reaches it with no `DATABASE_URL` is refused by the store, which
 * the caller answers. It is a module of its own, as the limiter's counter store is: what a test fakes is the database,
 * and the files that mock `repository.ts` whole must not take this store with it.
 */
export function getContactSubmissionStore(
  organization: OrganizationId,
): ContactSubmissionDatabase {
  const existing = storesByOrganization.get(organization);
  if (existing !== undefined) return existing;
  const created = new NeonContactSubmissionStore(
    openScopedExecutor(organization),
  );
  storesByOrganization.set(organization, created);
  return created;
}
