// A consumer organization's tier offer, made from its declared catalogue and from nothing else: no book is read, so no
// name, tier or amount of a book can reach a consumer, whether or not one exists (ADR 0062 seam 1).
import type {
  CatalogueTierName,
  WholeKitchenCatalogue,
  WholeKitchenCatalogueGroup,
  WholeKitchenCatalogueTier,
} from "@lemnaria/configurator-domain";

import type {
  OfferedTier,
  OfferedTierGroup,
  WholeKitchenTierOffer,
} from "./whole-kitchen-tiers";

/** Every tier the catalogue declares is on offer, none is switched off, and none carries a delta: a consumer sees no
 *  amount. */
export function offerFromCatalogue(
  catalogue: WholeKitchenCatalogue,
): WholeKitchenTierOffer {
  return {
    material: offeredGroupOf(catalogue.material),
    hardware: offeredGroupOf(catalogue.hardware),
  };
}

function offeredGroupOf(group: WholeKitchenCatalogueGroup): OfferedTierGroup {
  return {
    tierIds: group.tiers.map((tier) => tier.tierId),
    defaultTierId: group.defaultTierId,
    tiers: group.tiers.map(offeredTierOf),
    switchedOffTiers: [],
  };
}

// A catalogue holds keys and brands, never authored sentences, so a keyed word is its own fallback: it is drawn only if
// the key names no leaf, which `catalogue-tier-offer.test.ts` rules out for every key in both catalogues.
function offeredTierOf(tier: WholeKitchenCatalogueTier): OfferedTier {
  return {
    tierId: tier.tierId,
    ...nameWords(tier.name),
    description: tier.descriptionKey,
    descriptionKey: tier.descriptionKey,
  };
}

function nameWords(
  name: CatalogueTierName,
): Pick<OfferedTier, "name" | "nameKey"> {
  return "nameKey" in name
    ? { name: name.nameKey, nameKey: name.nameKey }
    : { name: name.brandName };
}
