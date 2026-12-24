import type { OrganizationId } from "@lemnaria/persistence";

import {
  PRICE_STORES_BY_ORGANIZATION_KEY,
  type PriceStores,
  type PriceStoresByOrganization,
} from "@/lib/server/price-stores";

import { LEMNARIA_ORGANIZATION_ID } from "./lemnaria-organization";

// The process's price stores as a test sets and clears them: held under the key the module reads, so no environment is
// asked to choose them and none can reach a database. Not for a test that mocks `@/lib/server/price-stores` whole: it has
// no key to hold them under.

/** A connection string that parses and names a host no resolver answers, so that a store can be made and none can connect. */
export const AN_UNREACHABLE_DATABASE_URL =
  "postgres://user:pass@database.invalid/db";

/** Holds `stores` as the organization's: no other organization's entry is read, written or cleared. */
export function holdPriceStores(
  stores: PriceStores,
  organization: OrganizationId,
): void {
  const held = globalThis as Record<symbol, unknown>;
  const byOrganization: PriceStoresByOrganization =
    (held[PRICE_STORES_BY_ORGANIZATION_KEY] as
      | PriceStoresByOrganization
      | undefined) ?? new Map<OrganizationId, Promise<PriceStores>>();
  byOrganization.set(organization, Promise.resolve(stores));
  held[PRICE_STORES_BY_ORGANIZATION_KEY] = byOrganization;
}

/** Holds `stores` as Lemnaria's, for a test about one organization that asks no other. */
export function holdLemnariaPriceStores(stores: PriceStores): void {
  holdPriceStores(stores, LEMNARIA_ORGANIZATION_ID);
}

export function forgetHeldPriceStores(): void {
  Reflect.deleteProperty(globalThis, PRICE_STORES_BY_ORGANIZATION_KEY);
}
