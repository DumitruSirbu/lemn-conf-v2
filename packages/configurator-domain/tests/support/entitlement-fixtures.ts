// Builders shared by the entitlement suites: designs that differ only in the bodies they hold, a tiering over the
// 600 mm catalogue, and consumer facts.
import {
  KITCHEN_L_DESIGN,
  addedGatedPlacements,
  buildKitchenLBodyCatalog,
  type CabinetTiering,
  type Design,
  type EntitlementFacts,
  type GatedAdditions,
} from "../../src/index.js";
import { tieringWithPremium } from "./injected-premium-tiering.js";

const CATALOG_600 = buildKitchenLBodyCatalog(600);
const FACTS_NOW_MS = Date.UTC(2026, 11, 25);
const FACTS_FREE_FIGURE = 1;

export const tiering = (...premiumTypeIds: readonly string[]): CabinetTiering =>
  tieringWithPremium(CATALOG_600, premiumTypeIds);

/** A design holding one placement per id, in order: only the bodies matter to the rule. */
export function designHolding(buildIds: readonly string[]): Design {
  const [template] = KITCHEN_L_DESIGN.placements;
  if (template === undefined) throw new Error("the seeded design is empty");
  return {
    ...KITCHEN_L_DESIGN,
    placements: buildIds.map((buildId, index) => ({
      ...template,
      id: `x${String(index)}`,
      body: { ...template.body, buildId },
    })),
  };
}

/** `added(stored, candidate, using?)` judged by `using`, or by `defaultTiering` when none is given. */
export function addedUnder(defaultTiering: CabinetTiering) {
  return (
    storedIds: readonly string[],
    candidateIds: readonly string[],
    using: CabinetTiering = defaultTiering,
  ): GatedAdditions =>
    addedGatedPlacements(
      {
        stored: designHolding(storedIds),
        candidate: designHolding(candidateIds),
      },
      using,
    );
}

export function consumerFacts(
  overrides: Partial<EntitlementFacts>,
): EntitlementFacts {
  return {
    organizationKind: "consumer",
    nowMs: FACTS_NOW_MS,
    freeNewKitchensPerDay: FACTS_FREE_FIGURE,
    ...overrides,
  };
}
