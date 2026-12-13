import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getPriceStores, type PriceStores } from "@/lib/server/price-stores";
import {
  UNAVAILABLE_CATALOGUE_AVAILABILITY_STORE,
  UNAVAILABLE_KITCHEN_DEFAULTS_STORE,
  UNAVAILABLE_KITCHEN_USAGE_READER,
  UNAVAILABLE_PRICE_BOOK_STORE,
  UNAVAILABLE_PRICE_NOTICE_STORE,
} from "@/lib/server/unavailable-price-stores";

import { forgetHeldPriceStores } from "../../support/held-price-stores";
import { LEMNARIA_ORGANIZATION_ID } from "../../support/lemnaria-organization";
import { ACME } from "./organization/directory-for-tests";

// The stores of each organization in a process that is production's: each is built over that organization's own scoped
// executor, which the test reads through the seam it injects for `openScopedExecutor`, so no driver is reached. With no
// database every organization holds the stores that answer "unavailable". A failed seeding is kept for no organization.

const seam = vi.hoisted(() => ({
  executors: [] as { organization: unknown }[],
  seed: vi.fn(),
}));

interface BuiltOverAnExecutor {
  executor: { organization: unknown };
}

vi.mock("@lemnaria/persistence", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@lemnaria/persistence")>();
  const storeOver = () =>
    vi.fn(function Store(
      this: BuiltOverAnExecutor,
      executor: { organization: unknown },
    ) {
      this.executor = executor;
    });
  return {
    ...original,
    openScopedExecutor: vi.fn((organization: unknown) => {
      const executor = { organization };
      seam.executors.push(executor);
      return executor;
    }),
    NeonPriceBookStore: storeOver(),
    NeonCatalogueAvailabilityStore: storeOver(),
    NeonKitchenDefaultsStore: storeOver(),
    NeonKitchenUsageReader: storeOver(),
    NeonPriceNoticeStore: storeOver(),
  };
});
vi.mock("@/lib/server/price-book-test-seed", () => ({
  seedFakePriceStores: seam.seed,
}));

const LEMNARIA = LEMNARIA_ORGANIZATION_ID;
const ACME_ID = ACME.id;

function executorsOf(
  stores: PriceStores,
): readonly { organization: unknown }[] {
  return Object.values(stores).map(
    (store) => (store as BuiltOverAnExecutor).executor,
  );
}

beforeEach(() => {
  seam.executors.length = 0;
  seam.seed.mockReset();
  forgetHeldPriceStores();
});

afterEach(() => {
  forgetHeldPriceStores();
  vi.unstubAllEnvs();
});

describe("production, with a database", () => {
  beforeEach(() => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("DATABASE_URL", "postgres://user:pass@database.invalid/db");
  });

  it("builds each store over an executor bound to the organization asked for, one executor shared by its five", async () => {
    const acme = await getPriceStores(ACME_ID);

    const executors = executorsOf(acme);
    expect(executors).toHaveLength(5);
    expect(new Set(executors).size).toBe(1);
    expect(executors[0]?.organization).toBe(ACME_ID);
    expect(seam.executors).toHaveLength(1);
  });

  it("builds another organization's stores over an executor of its own", async () => {
    const lemnaria = await getPriceStores(LEMNARIA);
    const acme = await getPriceStores(ACME_ID);

    expect(executorsOf(lemnaria)[0]?.organization).toBe(LEMNARIA);
    expect(executorsOf(acme)[0]?.organization).toBe(ACME_ID);
    expect(executorsOf(acme)[0]).not.toBe(executorsOf(lemnaria)[0]);
  });
});

describe("production, with no database", () => {
  beforeEach(() => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("DATABASE_URL", undefined);
  });

  it.each([LEMNARIA, ACME_ID])(
    "gives organization %s the stores that answer every call unavailable, and opens no executor",
    async (organization) => {
      const stores = await getPriceStores(organization);

      expect(stores.priceBook).toBe(UNAVAILABLE_PRICE_BOOK_STORE);
      expect(stores.availability).toBe(
        UNAVAILABLE_CATALOGUE_AVAILABILITY_STORE,
      );
      expect(stores.defaults).toBe(UNAVAILABLE_KITCHEN_DEFAULTS_STORE);
      expect(stores.usage).toBe(UNAVAILABLE_KITCHEN_USAGE_READER);
      expect(stores.notices).toBe(UNAVAILABLE_PRICE_NOTICE_STORE);
      expect(seam.executors).toHaveLength(0);
    },
  );
});

describe("a failed seeding, in a process that seeds", () => {
  const A_WORLD_OF_ACME = { priceBook: {} } as unknown as PriceStores;
  const A_WORLD_OF_LEMNARIA = { availability: {} } as unknown as PriceStores;

  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("VERCEL_ENV", undefined);
  });

  it("is not kept for its organization, leaves another organization's entry, and is tried again by the next call", async () => {
    seam.seed.mockImplementation((organization: unknown) =>
      organization === ACME_ID
        ? Promise.resolve(A_WORLD_OF_ACME)
        : Promise.reject(new Error("the seed failed")),
    );
    const acme = await getPriceStores(ACME_ID);

    await expect(getPriceStores(LEMNARIA)).rejects.toThrow("the seed failed");
    seam.seed.mockImplementation(() => Promise.resolve(A_WORLD_OF_LEMNARIA));

    expect(await getPriceStores(ACME_ID)).toBe(acme);
    expect(await getPriceStores(LEMNARIA)).toBe(A_WORLD_OF_LEMNARIA);
    expect(seam.seed.mock.calls.map((call: unknown[]) => call[0])).toEqual([
      ACME_ID,
      LEMNARIA,
      LEMNARIA,
    ]);
  });
});
