import "server-only";

import type { OrganizationId, SentMarkStore } from "@lemnaria/persistence";
import { NeonSentMarkStore, openScopedExecutor } from "@lemnaria/persistence";

/** One store per organization, each over its own scoped executor. The ids are the directory's, so the map holds no
 *  more entries than there are organizations (I4). */
const storesByOrganization = new Map<OrganizationId, SentMarkStore>();

/**
 * The sent mark of an organization, made on first use and never at import or build, so no connection is opened where no
 * request is stored. The organization is required and has no default. A module of its own beside the contact store's,
 * for the same reason: what a test fakes is the database, and the files that mock `repository.ts` whole must not take
 * this store with it.
 */
export function getSentMarkStore(organization: OrganizationId): SentMarkStore {
  const existing = storesByOrganization.get(organization);
  if (existing !== undefined) return existing;
  const created = new NeonSentMarkStore(openScopedExecutor(organization));
  storesByOrganization.set(organization, created);
  return created;
}
