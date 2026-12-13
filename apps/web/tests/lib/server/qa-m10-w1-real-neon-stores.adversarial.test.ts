import {
  NeonCatalogueAvailabilityStore,
  NeonPriceBookStore,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readActivePriceBook } from "@/lib/server/active-price-book";
import { getPriceStores } from "@/lib/server/price-stores";

import {
  AN_UNREACHABLE_DATABASE_URL,
  forgetHeldPriceStores,
} from "../../support/held-price-stores";
import { LEMNARIA_ORGANIZATION_ID } from "../../support/lemnaria-organization";

// Adversarial QA with the persistence package's own Neon stores, never replaced: what making them costs, and what a
// connection string the driver refuses does to a request. No request reaches a network.

const SECRET_WORD = "w1-qa-secret-7f3a";
const SECRET_BEARING_REFUSAL = `${SECRET_WORD} is not a connection string`;

let network: ReturnType<typeof vi.fn>;
let written: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  forgetHeldPriceStores();
  network = vi.fn(() => Promise.reject(new Error("no network in this test")));
  vi.stubGlobal("fetch", network);
  vi.stubEnv("VERCEL_ENV", "production");
  written = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  forgetHeldPriceStores();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("production's stores made by the persistence package", () => {
  it("are its two Neon stores, made without a request to the network", async () => {
    vi.stubEnv("DATABASE_URL", AN_UNREACHABLE_DATABASE_URL);

    const { priceBook, availability } = await getPriceStores(
      LEMNARIA_ORGANIZATION_ID,
    );

    expect(priceBook).toBeInstanceOf(NeonPriceBookStore);
    expect(availability).toBeInstanceOf(NeonCatalogueAvailabilityStore);
    expect(network).not.toHaveBeenCalled();
  });

  it.each([
    [
      "a value that is no connection string",
      SECRET_BEARING_REFUSAL,
      SECRET_WORD,
    ],
    ["a value of only blanks", "   ", "DATABASE_URL=   "],
  ])(
    "are refused to the request that met %s, with nothing of the value in the refusal, and are made by the next request once the value is mended",
    async (_, value, leak) => {
      vi.stubEnv("DATABASE_URL", value);

      const refusal = await getPriceStores(LEMNARIA_ORGANIZATION_ID).then(
        () => undefined,
        (failure: unknown) => failure,
      );

      expect(refusal).toBeInstanceOf(Error);
      expect((refusal as Error).message).not.toContain(leak);
      vi.stubEnv("DATABASE_URL", AN_UNREACHABLE_DATABASE_URL);
      const mended = await getPriceStores(LEMNARIA_ORGANIZATION_ID);
      expect(mended.priceBook).toBeInstanceOf(NeonPriceBookStore);
      expect(await getPriceStores(LEMNARIA_ORGANIZATION_ID)).toBe(mended);
    },
  );

  it("make a price root that is refused, not one of no book, when the driver refuses the value, and the line carries no word of it", async () => {
    vi.stubEnv("DATABASE_URL", SECRET_BEARING_REFUSAL);

    await expect(readActivePriceBook()).rejects.toThrow();

    const lines = JSON.stringify(written.mock.calls);
    expect(lines).toContain("unexpected");
    expect(lines).not.toContain(SECRET_WORD);
  });
});
