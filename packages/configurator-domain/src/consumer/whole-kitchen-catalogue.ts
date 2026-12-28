// The whole-kitchen tiers a consumer organization offers, declared here because it has no price book to read them from.
//
// Not a book and not priced: no entry holds an amount, a rate or a percentage, so nothing here can reach a price. The
// tier ids are the sample book's (`material.*`, `hardware.*`), which keeps a later send to a manufacturer priceable.
// Words are catalogue keys, and a brand is the one thing typed: a proper noun renders as typed in every locale.
// Plain serializable data: it crosses the server/browser boundary as a prop.
import {
  DEFAULT_MATERIAL_ID,
  MATERIAL_IDS,
  type MaterialId,
} from "../materials.js";
import type { TierKind } from "../pricing/catalogue-availability.js";

/** A tier's name: a catalogue leaf, or a brand written as it is. */
export type CatalogueTierName =
  | { readonly nameKey: string }
  | { readonly brandName: string };

export interface WholeKitchenCatalogueTier {
  readonly tierId: string;
  readonly name: CatalogueTierName;
  readonly descriptionKey: string;
}

export interface WholeKitchenCatalogueGroup {
  /** The tier a kitchen that chose none is shown as. Always one of `tiers`. */
  readonly defaultTierId: string;
  readonly tiers: readonly WholeKitchenCatalogueTier[];
}

export interface WholeKitchenCatalogue {
  readonly material: WholeKitchenCatalogueGroup;
  readonly hardware: WholeKitchenCatalogueGroup;
}

type TierWords = Omit<WholeKitchenCatalogueTier, "tierId">;

const MATERIAL_WORDS: Readonly<Record<MaterialId, TierWords>> = {
  "material.melamine": {
    name: { nameKey: "priceBook.material.melamine.name" },
    descriptionKey: "priceBook.material.melamine.description",
  },
  "material.painted-mdf": {
    name: { nameKey: "priceBook.material.painted-mdf.name" },
    descriptionKey: "priceBook.material.painted-mdf.description",
  },
  "material.veneer": {
    name: { nameKey: "priceBook.material.veneer.name" },
    descriptionKey: "priceBook.material.veneer.description",
  },
};

const DEFAULT_HARDWARE_TIER_ID = "hardware.standard";

const HARDWARE_TIERS: readonly WholeKitchenCatalogueTier[] = [
  {
    tierId: DEFAULT_HARDWARE_TIER_ID,
    name: { nameKey: "priceBook.hardware.standard.name" },
    descriptionKey: "priceBook.hardware.standard.description",
  },
  {
    tierId: "hardware.soft-close",
    name: { brandName: "Hettich" },
    descriptionKey: "priceBook.hardware.soft-close.description",
  },
  {
    tierId: "hardware.premium",
    name: { brandName: "Blum" },
    descriptionKey: "priceBook.hardware.premium.description",
  },
];

/** Three materials and three hardware tiers, and no accessory: nothing else is offered in version one. */
export const CONSUMER_WHOLE_KITCHEN_CATALOGUE: WholeKitchenCatalogue = {
  material: {
    defaultTierId: DEFAULT_MATERIAL_ID,
    tiers: MATERIAL_IDS.map((tierId) => ({
      tierId,
      ...MATERIAL_WORDS[tierId],
    })),
  },
  hardware: {
    defaultTierId: DEFAULT_HARDWARE_TIER_ID,
    tiers: HARDWARE_TIERS,
  },
};

/** What a tier is called, or that the catalogue declares no such tier. */
export type TierNameLookup =
  | { readonly kind: "declared"; readonly name: CatalogueTierName }
  | { readonly kind: "undeclared" };

/**
 * The name of the tier a kitchen carries. An id the catalogue does not declare is `undeclared`, never the default's
 * name: naming the default would tell the customer they have a tier they were never offered.
 */
export function nameOfTier(
  catalogue: WholeKitchenCatalogue,
  kind: TierKind,
  tierId: string,
): TierNameLookup {
  const tier = catalogue[kind].tiers.find((one) => one.tierId === tierId);
  return tier === undefined
    ? { kind: "undeclared" }
    : { kind: "declared", name: tier.name };
}
