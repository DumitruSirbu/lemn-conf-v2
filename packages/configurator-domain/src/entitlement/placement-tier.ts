// The tier of a body that is already placed. A resize or a depth change rebuilds a seeded body through its catalogue
// equivalent, so a placement is tiered by the type it resolves to, never by the raw id it happens to carry.

import { resolveCatalogEquivalent } from "../catalog.js";
import type { BodyCatalog } from "../void-engine.js";
import type { CabinetTier } from "./cabinet-tier.js";

export interface CabinetTiering {
  readonly catalog: BodyCatalog;
  readonly tierOf: (buildId: string) => CabinetTier;
}

export type PlacementTier =
  | {
      readonly kind: "tiered";
      readonly tier: CabinetTier;
      readonly typeId: string;
    }
  | { readonly kind: "unresolved"; readonly buildId: string };

const STRUCTURAL_BODY_TIER: CabinetTier = "basic";

/** Never throws for an id the catalogue cannot place: that is `unresolved`, which callers refuse, never `basic`. A
 *  structural body (a room corner) stands under its own id and is `basic`, unless it declares an equivalent. */
export function placementTierOf(
  buildId: string,
  tiering: CabinetTiering,
): PlacementTier {
  const equivalent = resolveCatalogEquivalent(tiering.catalog, buildId);
  if (equivalent !== undefined) {
    return tiered(equivalent.buildId, tiering.tierOf(equivalent.buildId));
  }
  return isStructuralWithoutEquivalent(buildId, tiering.catalog)
    ? tiered(buildId, STRUCTURAL_BODY_TIER)
    : { kind: "unresolved", buildId };
}

function tiered(typeId: string, tier: CabinetTier): PlacementTier {
  return { kind: "tiered", tier, typeId };
}

function isStructuralWithoutEquivalent(
  buildId: string,
  catalog: BodyCatalog,
): boolean {
  const definition = catalog.get(buildId);
  return (
    definition?.structuralReason !== undefined &&
    definition.catalogEquivalentId === undefined
  );
}
