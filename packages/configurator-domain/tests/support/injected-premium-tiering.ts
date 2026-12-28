// Tierings for tests: the live tier record is private and every shipped row is basic, so a premium type has to be
// injected to make a tier assertion able to fail.
import {
  buildKitchenLBodyCatalog,
  cabinetTierOf,
  type BodyCatalog,
  type CabinetTiering,
} from "../../src/index.js";

/** A tiering whose `tierOf` answers `premium` for each injected id and defers to `cabinetTierOf` otherwise. */
export function tieringWithPremium(
  catalog: BodyCatalog,
  premiumTypeIds: readonly string[],
): CabinetTiering {
  return {
    catalog,
    tierOf: (buildId) =>
      premiumTypeIds.includes(buildId) ? "premium" : cabinetTierOf(buildId),
  };
}

export function liveTieringAt(cabinetDepthMm: number): CabinetTiering {
  return {
    catalog: buildKitchenLBodyCatalog(cabinetDepthMm),
    tierOf: cabinetTierOf,
  };
}
