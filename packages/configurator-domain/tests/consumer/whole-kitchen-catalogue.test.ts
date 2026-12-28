// The catalogue a consumer organization offers instead of a price book: the book's tier ids and defaults, no amount, no
// accessory, and a name lookup that never answers with the default for a tier it does not declare.
import { describe, expect, it } from "vitest";

import {
  CONSUMER_WHOLE_KITCHEN_CATALOGUE,
  nameOfTier,
  type WholeKitchenCatalogueGroup,
} from "../../src/consumer/whole-kitchen-catalogue.js";
import { DEFAULT_MATERIAL_ID, MATERIAL_IDS } from "../../src/materials.js";
import { SAMPLE_PRICE_BOOK } from "../../src/pricing/sample-price-book.js";

const idsOf = (group: WholeKitchenCatalogueGroup): readonly string[] =>
  group.tiers.map((tier) => tier.tierId);

describe("CONSUMER_WHOLE_KITCHEN_CATALOGUE", () => {
  it("offers the three materials, in the order the domain declares them", () => {
    expect(idsOf(CONSUMER_WHOLE_KITCHEN_CATALOGUE.material)).toEqual([
      "material.melamine",
      "material.painted-mdf",
      "material.veneer",
    ]);
    expect(idsOf(CONSUMER_WHOLE_KITCHEN_CATALOGUE.material)).toEqual([
      ...MATERIAL_IDS,
    ]);
  });

  it("offers Standard, Hettich and Blum as the hardware tiers, under the ids a design stores", () => {
    expect(idsOf(CONSUMER_WHOLE_KITCHEN_CATALOGUE.hardware)).toEqual([
      "hardware.standard",
      "hardware.soft-close",
      "hardware.premium",
    ]);
  });

  it("declares the default material PAL, and the default hardware Standard", () => {
    expect(CONSUMER_WHOLE_KITCHEN_CATALOGUE.material.defaultTierId).toBe(
      DEFAULT_MATERIAL_ID,
    );
    expect(CONSUMER_WHOLE_KITCHEN_CATALOGUE.hardware.defaultTierId).toBe(
      "hardware.standard",
    );
  });

  it.each(["material", "hardware"] as const)(
    "names, for every %s tier, the id, default, name key and description key the sample book carries",
    (kind) => {
      const fromBook = SAMPLE_PRICE_BOOK[kind];
      const catalogue = CONSUMER_WHOLE_KITCHEN_CATALOGUE[kind];

      expect(catalogue.defaultTierId).toBe(fromBook.defaultTierId);
      expect(catalogue.tiers).toEqual(
        fromBook.tiers.map((tier) => ({
          tierId: tier.tierId,
          name:
            tier.nameKey === undefined
              ? { brandName: tier.name }
              : { nameKey: tier.nameKey },
          descriptionKey: tier.descriptionKey,
        })),
      );
    },
  );

  it("types the brands Hettich and Blum as written and gives them no name key", () => {
    const [, hettich, blum] = CONSUMER_WHOLE_KITCHEN_CATALOGUE.hardware.tiers;

    expect(hettich?.name).toEqual({ brandName: "Hettich" });
    expect(blum?.name).toEqual({ brandName: "Blum" });
  });

  it("holds no number anywhere, so no amount, rate or percentage can be read from it", () => {
    const numbers: unknown[] = [];
    JSON.stringify(CONSUMER_WHOLE_KITCHEN_CATALOGUE, (_key, value: unknown) => {
      if (typeof value === "number") numbers.push(value);
      return value;
    });

    expect(numbers).toEqual([]);
  });

  it("offers no accessory", () => {
    expect(Object.keys(CONSUMER_WHOLE_KITCHEN_CATALOGUE).sort()).toEqual([
      "hardware",
      "material",
    ]);
  });
});

describe("nameOfTier", () => {
  it("answers a keyed name with its key", () => {
    expect(
      nameOfTier(
        CONSUMER_WHOLE_KITCHEN_CATALOGUE,
        "material",
        "material.veneer",
      ),
    ).toEqual({
      kind: "declared",
      name: { nameKey: "priceBook.material.veneer.name" },
    });
  });

  it("answers a brand as typed, with no key", () => {
    expect(
      nameOfTier(
        CONSUMER_WHOLE_KITCHEN_CATALOGUE,
        "hardware",
        "hardware.soft-close",
      ),
    ).toEqual({ kind: "declared", name: { brandName: "Hettich" } });
  });

  it.each([
    ["material", "material.walnut"],
    ["hardware", "hardware.legacy"],
    ["material", ""],
  ] as const)(
    "says a stored %s id of %j is undeclared, never the default's name",
    (kind, storedId) => {
      expect(
        nameOfTier(CONSUMER_WHOLE_KITCHEN_CATALOGUE, kind, storedId),
      ).toEqual({ kind: "undeclared" });
    },
  );

  it("does not take a hardware id for a material, nor the reverse", () => {
    expect(
      nameOfTier(
        CONSUMER_WHOLE_KITCHEN_CATALOGUE,
        "material",
        "hardware.standard",
      ),
    ).toEqual({ kind: "undeclared" });
    expect(
      nameOfTier(
        CONSUMER_WHOLE_KITCHEN_CATALOGUE,
        "hardware",
        "material.melamine",
      ),
    ).toEqual({ kind: "undeclared" });
  });
});
