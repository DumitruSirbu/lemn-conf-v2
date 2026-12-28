import {
  SAMPLE_PRICE_BOOK,
  tierRef,
  type TierGroup,
  type TierIdentity,
} from "@lemnaria/configurator-domain";

import type { ActivePriceBook } from "@/price/price-book-root";

/** The word every tier of the book below is named by: a catalogue name can never equal it, so a name that reaches a
 *  consumer from this book is found by its text alone. */
export const THE_BOOKS_OWN_TIER_WORD = "BookOwnTierWord";

function renamed<Tier extends TierIdentity>(
  group: TierGroup<Tier>,
): TierGroup<Tier> {
  return {
    ...group,
    tiers: group.tiers.map((tier, position) => ({
      ...tier,
      name: `${THE_BOOKS_OWN_TIER_WORD} ${String(position)}`,
      description: `${THE_BOOKS_OWN_TIER_WORD} description ${String(position)}`,
      nameKey: undefined,
      descriptionKey: undefined,
    })),
  };
}

/**
 * An active book whose tiers are all named differently from the catalogue's, with one material and one hardware tier
 * switched off. Any tier name, id list or availability that a consumer reads from it is visible against the catalogue.
 */
export const RENAMED_TIER_ROOT: ActivePriceBook = Object.freeze({
  kind: "active",
  versionId: "renamed-tier-version",
  book: {
    ...SAMPLE_PRICE_BOOK,
    material: renamed(SAMPLE_PRICE_BOOK.material),
    hardware: renamed(SAMPLE_PRICE_BOOK.hardware),
  },
  availability: Object.freeze({
    revision: "1",
    disabled: [
      tierRef("material", "material.veneer"),
      tierRef("hardware", "hardware.premium"),
    ],
  }),
});
