import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  cabinetTierOf,
} from "@lemnaria/configurator-domain";
import type { CabinetTiering, Design } from "@lemnaria/configurator-domain";

/**
 * The tiers a design's bodies are judged by: the catalogue at the design's own cabinet depth, and the domain's tier map.
 * The one seam a route test replaces to make a type premium; it takes no parameter, flag or variable.
 */
export function cabinetTieringOf(design: Design): CabinetTiering {
  return {
    catalog: buildKitchenLBodyCatalog(cabinetDepthMmOf(design)),
    tierOf: cabinetTierOf,
  };
}
