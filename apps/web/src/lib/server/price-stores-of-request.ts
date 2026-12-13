import "server-only";

import type { OrganizationId } from "@lemnaria/persistence";

import { resolveRequestOrganization } from "@/lib/server/organization/request-organization";
import { getPriceStores, type PriceStores } from "@/lib/server/price-stores";

// What a page or a route handler asks when it enters a request holding no organization (ADR 0197 decision 6): the host
// names it, once, and it is passed down from there. Never for a cron or an `after()`, which never resolve by host.

/** The organization the request's host names. A host that names none is the framework's `404`, thrown. */
export async function requestOrganizationId(): Promise<OrganizationId> {
  const { id } = await resolveRequestOrganization();
  return id;
}

/** The price stores of the organization the request's host names. */
export async function priceStoresOfRequest(): Promise<PriceStores> {
  return getPriceStores(await requestOrganizationId());
}
