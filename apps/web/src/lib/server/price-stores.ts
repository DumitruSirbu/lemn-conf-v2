import "server-only";

import {
  NeonCatalogueAvailabilityStore,
  NeonKitchenDefaultsStore,
  NeonKitchenUsageReader,
  NeonPriceBookStore,
  NeonPriceNoticeStore,
  openScopedExecutor,
  type CatalogueAvailabilityStore,
  type KitchenDefaultsStore,
  type KitchenUsageReader,
  type OrganizationId,
  type PriceBookStore,
  type PriceNoticeStore,
} from "@lemnaria/persistence";

import {
  FAKE_PRICE_BOOK_FLAG,
  FAKE_PRICE_BOOK_FLAG_ENABLED,
} from "@/lib/server/fake-price-book-flag";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";
import {
  UNAVAILABLE_CATALOGUE_AVAILABILITY_STORE,
  UNAVAILABLE_KITCHEN_DEFAULTS_STORE,
  UNAVAILABLE_KITCHEN_USAGE_READER,
  UNAVAILABLE_PRICE_BOOK_STORE,
  UNAVAILABLE_PRICE_NOTICE_STORE,
} from "@/lib/server/unavailable-price-stores";

/** The stores a price reader or a dashboard write needs, whichever environment made them. */
export interface PriceStores {
  readonly priceBook: PriceBookStore;
  readonly availability: CatalogueAvailabilityStore;
  readonly defaults: KitchenDefaultsStore;
  readonly usage: KitchenUsageReader;
  readonly notices: PriceNoticeStore;
}

/** What `selectPriceStores` reads of the environment, and nothing else. */
export interface PriceStoreEnvironment {
  readonly NODE_ENV?: string | undefined;
  readonly [FAKE_PRICE_BOOK_FLAG]?: string | undefined;
  readonly VERCEL_ENV?: string | undefined;
  readonly [CLIENT_NETWORK_SOURCE_VARIABLE]?: string | undefined;
}

export type PriceStoreSelection = "seeded-fakes" | "production";

const DEVELOPMENT_AND_TEST_MODES: readonly string[] = ["development", "test"];

/**
 * Which stores the environment asks for, as a value. The seeded fakes serve a development server, a test run and the e2e
 * server (a production build, so by its flag alone). Anything else, including an unset `NODE_ENV`, is production: the
 * choice fails toward the real stores, never toward a book that ships with the code.
 *
 * `VERCEL_ENV` vetoes every request for the fakes, the flag included: production is the choice that refuses to price
 * rather than prices from a sample. `CLIENT_NETWORK_SOURCE`, the owner's own marker of a deployment, vetoes a
 * development or test mode but not the flag, because the e2e harness's second servers name a network source to prove the
 * figures of a production deployment and still have to read the sample book to render a page. That differs from
 * `choosePolicy`, which refuses its e2e policy beside either variable.
 */
export function selectPriceStores(
  environment: PriceStoreEnvironment,
): PriceStoreSelection {
  if (isNamed(environment, "VERCEL_ENV")) return "production";
  if (isFlagged(environment)) return "seeded-fakes";
  const isDevelopmentOrTest =
    environment.NODE_ENV !== undefined &&
    DEVELOPMENT_AND_TEST_MODES.includes(environment.NODE_ENV);
  const isNamingNetworkSource = isNamed(
    environment,
    CLIENT_NETWORK_SOURCE_VARIABLE,
  );
  return isDevelopmentOrTest && !isNamingNetworkSource
    ? "seeded-fakes"
    : "production";
}

function isFlagged(environment: PriceStoreEnvironment): boolean {
  return (
    Object.hasOwn(environment, FAKE_PRICE_BOOK_FLAG) &&
    environment[FAKE_PRICE_BOOK_FLAG] === FAKE_PRICE_BOOK_FLAG_ENABLED
  );
}

/** Named at all, whatever it holds: an own member, never one the environment merely inherits. */
function isNamed(
  environment: PriceStoreEnvironment,
  name: "VERCEL_ENV" | typeof CLIENT_NETWORK_SOURCE_VARIABLE,
): boolean {
  return Object.hasOwn(environment, name);
}

/**
 * The stores production reads for one organization: the database's, each over that organization's scoped executor, made
 * here on first use and never at import or build, as `repository.ts` makes its own. With no `DATABASE_URL` there is no
 * connection to make, which is not a defect of a request: production then holds the stores that answer every call
 * "unavailable", so every price surface renders no figure and the contact route refuses (A-10), and each read writes its
 * own line of the cause. Those hold no data, so the same five serve every organization. A value the driver refuses is
 * not that case: it throws, to the request that met it, and is tried again by the next.
 */
function productionPriceStores(
  organization: OrganizationId,
  databaseUrl: string | undefined,
): PriceStores {
  if (!databaseUrl) {
    return {
      priceBook: UNAVAILABLE_PRICE_BOOK_STORE,
      availability: UNAVAILABLE_CATALOGUE_AVAILABILITY_STORE,
      defaults: UNAVAILABLE_KITCHEN_DEFAULTS_STORE,
      usage: UNAVAILABLE_KITCHEN_USAGE_READER,
      notices: UNAVAILABLE_PRICE_NOTICE_STORE,
    };
  }
  const executor = openScopedExecutor(organization);
  return {
    priceBook: new NeonPriceBookStore(executor),
    availability: new NeonCatalogueAvailabilityStore(executor),
    defaults: new NeonKitchenDefaultsStore(executor),
    usage: new NeonKitchenUsageReader(executor),
    notices: new NeonPriceNoticeStore(executor),
  };
}

/**
 * The key the process-wide stores are held under: a map from organization to its stores, on `globalThis`, not in module
 * scope. A development server can load this module more than once, and two seeded worlds of one organization would
 * publish two different version ids, so the editor and the contact route would price one request under two versions.
 * Not the key of the single promise this module once held: a stale bare promise under that name is never read as a map.
 * Exported for the tests that need a fresh world.
 */
export const PRICE_STORES_BY_ORGANIZATION_KEY: unique symbol = Symbol.for(
  "lemnaria.priceStoresByOrganization",
);

/** One entry per organization the directory has minted, so the map is bounded by their number (I4). */
export type PriceStoresByOrganization = Map<
  OrganizationId,
  Promise<PriceStores>
>;

interface HoldsPriceStores {
  [PRICE_STORES_BY_ORGANIZATION_KEY]: PriceStoresByOrganization | undefined;
}

/** Read from `globalThis` on every call, so a test that clears the key is not served a map it no longer holds. */
function priceStoresByOrganization(): PriceStoresByOrganization {
  const held = globalThis as unknown as HoldsPriceStores;
  const existing = held[PRICE_STORES_BY_ORGANIZATION_KEY];
  if (existing !== undefined) return existing;
  const created: PriceStoresByOrganization = new Map();
  held[PRICE_STORES_BY_ORGANIZATION_KEY] = created;
  return created;
}

/**
 * The price stores of an organization. The seeding is held as a promise, so two requests that arrive before it finishes
 * await one publish instead of racing two. A seeding that fails is not kept: the next request for that organization
 * tries again, and only the request that met the failure is told of it. Another organization's entry is untouched.
 */
export function getPriceStores(
  organization: OrganizationId,
): Promise<PriceStores> {
  const byOrganization = priceStoresByOrganization();
  const existing = byOrganization.get(organization);
  if (existing !== undefined) return existing;
  const made = makePriceStores(organization, process.env);
  byOrganization.set(organization, made);
  made.catch(() => {
    if (byOrganization.get(organization) === made) {
      byOrganization.delete(organization);
    }
  });
  return made;
}

/** The seeding helper is loaded only on the branch that seeds, so a production build's graph never reaches the sample. */
async function makePriceStores(
  organization: OrganizationId,
  environment: PriceStoreEnvironment,
): Promise<PriceStores> {
  if (selectPriceStores(environment) === "production") {
    return productionPriceStores(organization, process.env.DATABASE_URL);
  }
  const { seedFakePriceStores } = await import(
    "@/lib/server/price-book-test-seed"
  );
  return seedFakePriceStores(organization);
}
