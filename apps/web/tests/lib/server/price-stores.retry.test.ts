import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getPriceStores, type PriceStores } from "@/lib/server/price-stores";

import { forgetHeldPriceStores } from "../../support/held-price-stores";
import { LEMNARIA_ORGANIZATION_ID } from "../../support/lemnaria-organization";

// A seeding that fails is not kept on `globalThis`: the next request tries again (development and test, where the fakes
// are seeded). Only the request that met the failure is told of it.

const seeding = vi.hoisted(() => ({ seed: vi.fn() }));

vi.mock("@/lib/server/price-book-test-seed", () => ({
  seedFakePriceStores: seeding.seed,
}));

const A_WORLD = { priceBook: {}, availability: {} } as unknown as PriceStores;

beforeEach(() => {
  seeding.seed.mockReset();
  forgetHeldPriceStores();
});

afterEach(forgetHeldPriceStores);

describe("a failed seeding", () => {
  it("is told to the request that met it and tried again by the next", async () => {
    seeding.seed
      .mockRejectedValueOnce(new Error("the seed failed"))
      .mockResolvedValueOnce(A_WORLD);

    await expect(getPriceStores(LEMNARIA_ORGANIZATION_ID)).rejects.toThrow(
      "the seed failed",
    );
    const next = await getPriceStores(LEMNARIA_ORGANIZATION_ID);

    expect(next).toBe(A_WORLD);
    expect(seeding.seed).toHaveBeenCalledTimes(2);
  });

  it("is one failure for the requests that were awaiting it, and one fresh try for the one after", async () => {
    seeding.seed
      .mockRejectedValueOnce(new Error("the seed failed"))
      .mockResolvedValueOnce(A_WORLD);

    const waiting = await Promise.allSettled([
      getPriceStores(LEMNARIA_ORGANIZATION_ID),
      getPriceStores(LEMNARIA_ORGANIZATION_ID),
    ]);
    const afterwards = await getPriceStores(LEMNARIA_ORGANIZATION_ID);

    expect(waiting.map(({ status }) => status)).toEqual([
      "rejected",
      "rejected",
    ]);
    expect(seeding.seed).toHaveBeenCalledTimes(2);
    expect(afterwards).toBe(A_WORLD);
  });

  it("keeps a world that was seeded, for every later request", async () => {
    seeding.seed.mockResolvedValue(A_WORLD);

    await getPriceStores(LEMNARIA_ORGANIZATION_ID);
    await getPriceStores(LEMNARIA_ORGANIZATION_ID);

    expect(seeding.seed).toHaveBeenCalledTimes(1);
  });
});
