// @vitest-environment happy-dom
//
// A consumer organization's tier offer comes from its catalogue and from nothing else: the same offer with no book,
// with the sample book, and with a book that names and switches off its tiers differently. A manufacturer's offer is
// the book's, as it was.
import {
  CONSUMER_WHOLE_KITCHEN_CATALOGUE,
  KITCHEN_L_DESIGN,
  type WholeKitchenCatalogue,
} from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { offerFromCatalogue } from "@/price/catalogue-tier-offer";
import { NO_PRICE_BOOK, NO_TIER_OFFER } from "@/price/price-book-root";
import type { PriceBookRoot } from "@/price/price-book-root";
import { useWholeKitchenTierOffer } from "@/price/use-priced-design";
import { isTierOffered } from "@/price/whole-kitchen-tiers";
import type { TierOfferAnswer } from "@/price/whole-kitchen-tiers";
import { useConfiguratorStore } from "@/store/configurator-store";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { createFakeProbeFactory } from "../support/fake-body-probe";
import { renderHook } from "../support/render-hook";
import {
  RENAMED_TIER_ROOT,
  THE_BOOKS_OWN_TIER_WORD,
} from "../support/renamed-tier-book-root";
import { ro } from "../support/romanian-content";
import { SAMPLE_PRICE_ROOT } from "../support/sample-price-root";

let hydrations = 0;

beforeEach(() => {
  const store = useConfiguratorStore.getState();
  store.attachBodyProbe(createFakeProbeFactory());
  store.hydrate({
    design: KITCHEN_L_DESIGN,
    designId: `catalogue-tier-offer-${String((hydrations += 1))}`,
    revision: "1",
    canWrite: true,
  });
});

afterEach(() => {
  document.body.replaceChildren();
});

function offerUnder(
  priceBook: PriceBookRoot,
  catalogue: WholeKitchenCatalogue | undefined,
): TierOfferAnswer {
  const rendered = renderHook(
    useWholeKitchenTierOffer,
    (children) => children,
    priceBook,
    catalogue,
  );
  const offer = rendered.result.current;
  rendered.unmount();
  return offer;
}

describe("offerFromCatalogue", () => {
  const offer = offerFromCatalogue(CONSUMER_WHOLE_KITCHEN_CATALOGUE);

  it("offers every declared tier of each group, in the catalogue's order, with its declared default", () => {
    expect(offer.material.tierIds).toEqual([
      "material.melamine",
      "material.painted-mdf",
      "material.veneer",
    ]);
    expect(offer.hardware.tierIds).toEqual([
      "hardware.standard",
      "hardware.soft-close",
      "hardware.premium",
    ]);
    expect(offer.material.defaultTierId).toBe("material.melamine");
    expect(offer.hardware.defaultTierId).toBe("hardware.standard");
  });

  it("states no delta on any tier, not even an undefined one", () => {
    for (const group of [offer.material, offer.hardware])
      for (const tier of group.tiers)
        expect(tier).not.toHaveProperty("deltaMinor");
  });

  it("switches nothing off", () => {
    expect(offer.material.switchedOffTiers).toEqual([]);
    expect(offer.hardware.switchedOffTiers).toEqual([]);
  });

  it("carries a keyed name with its key, and a brand as typed with none", () => {
    expect(offer.material.tiers[0]).toMatchObject({
      nameKey: "priceBook.material.melamine.name",
    });
    expect(offer.hardware.tiers[1]).toMatchObject({ name: "Hettich" });
    expect(offer.hardware.tiers[1]).not.toHaveProperty("nameKey");
  });

  const everyTier = [...offer.material.tiers, ...offer.hardware.tiers];
  const everyKey = everyTier.flatMap((tier) =>
    [tier.nameKey, tier.descriptionKey].filter((key) => key !== undefined),
  );

  it.each([
    ["ro", roMessages],
    ["ru", ruMessages],
  ] as const)(
    "has a written leaf in %s for every key it carries, so a key is never what a customer reads",
    (_locale, messages) => {
      // Four keyed names (three materials and Standard) and six descriptions: the sweep below is not over nothing.
      expect(everyKey).toHaveLength(10);
      for (const key of everyKey)
        expect(leafAt(messages, key), key).toEqual(
          expect.stringMatching(/\S/u),
        );
    },
  );

  it("resolves every keyed name and description to a sentence that is not its key", () => {
    for (const tier of everyTier) {
      expect(ro.bookText(tier.description, tier.descriptionKey)).not.toBe(
        tier.descriptionKey,
      );
      expect(ro.bookText(tier.name, tier.nameKey)).not.toBe(tier.nameKey);
    }
  });
});

function leafAt(messages: object, key: string): unknown {
  return key
    .split(".")
    .reduce<unknown>(
      (found, part) =>
        typeof found === "object" && found !== null
          ? (found as Record<string, unknown>)[part]
          : undefined,
      messages,
    );
}

describe("useWholeKitchenTierOffer under a consumer organization", () => {
  const CATALOGUE_OFFER = offerFromCatalogue(CONSUMER_WHOLE_KITCHEN_CATALOGUE);

  it("offers the catalogue with no book at all, where it used to offer nothing", () => {
    const offer = offerUnder(NO_PRICE_BOOK, CONSUMER_WHOLE_KITCHEN_CATALOGUE);

    expect(offer).toEqual(CATALOGUE_OFFER);
    expect(isTierOffered(offer)).toBe(true);
  });

  it.each([
    ["the sample book", SAMPLE_PRICE_ROOT],
    ["a book that renames and switches off its tiers", RENAMED_TIER_ROOT],
  ] as const)(
    "offers the same catalogue under %s, with no tier name, id, availability or delta of the book",
    (_name, book) => {
      const offer = offerUnder(book, CONSUMER_WHOLE_KITCHEN_CATALOGUE);

      expect(offer).toEqual(CATALOGUE_OFFER);
      expect(JSON.stringify(offer)).not.toContain(THE_BOOKS_OWN_TIER_WORD);
    },
  );
});

describe("useWholeKitchenTierOffer under a manufacturer organization", () => {
  it("offers nothing with no book, as it did", () => {
    expect(offerUnder(NO_PRICE_BOOK, undefined)).toBe(NO_TIER_OFFER);
  });

  it("offers the book's own tiers, named and measured by the book, and its switched-off ones apart", () => {
    const offer = offerUnder(RENAMED_TIER_ROOT, undefined);

    if (!isTierOffered(offer)) throw new Error("the book offers its tiers");
    expect(offer.material.tiers.map((tier) => tier.name)).toEqual([
      `${THE_BOOKS_OWN_TIER_WORD} 0`,
      `${THE_BOOKS_OWN_TIER_WORD} 1`,
    ]);
    expect(offer.material.switchedOffTiers.map((tier) => tier.tierId)).toEqual([
      "material.veneer",
    ]);
    expect(
      offer.material.tiers.every((tier) => tier.deltaMinor !== undefined),
    ).toBe(true);
  });
});
