import {
  KITCHEN_L_BODY_CATALOG,
  KITCHEN_L_DESIGN,
  cabinetDepthMmOf,
  deriveColumns,
  derivePlacementRecords,
  insertBody,
  recomputeVoids,
  type CommandTarget,
  type Design,
} from "@lemnaria/configurator-domain";

import { createFakeBodyProbe } from "./fake-body-probe";

/**
 * Designs for the save tests, made with the domain's own insert command, so a candidate is one the editor could have
 * produced and `validateDesignForCatalog` accepts. `wall-lift` is the premium type a route test injects: the live tier
 * map holds it as basic, the seeded kitchen holds none, and the seeded wall cabinets are the placements it replaces.
 */

export const PREMIUM_TYPE_ID = "wall-lift";
export const BASIC_WALL_TYPE_ID = "wall-cabinet";

/** The seeded kitchen's two wall units a test swaps, and the columns frozen from the seeded kitchen at load. */
export const FIRST_WALL_UNIT = "p11";
export const SECOND_WALL_UNIT = "p12";

const OCCURRED_AT = "2026-12-26T12:00:00.000Z";

/** ADR 0011 Gap D: columns are frozen at load, as the editor's store freezes them. */
const SEEDED_COLUMNS = deriveColumns(
  derivePlacementRecords(KITCHEN_L_DESIGN, KITCHEN_L_BODY_CATALOG),
  {},
  KITCHEN_L_DESIGN.room,
);

export const SEEDED_KITCHEN: Design = KITCHEN_L_DESIGN;

/** `buildId` put in the placement `placementId` stands in: a swap. Throws if the command refuses, so a fixture that
 *  cannot be built never reads as a passing test. */
export function swappedInto(
  design: Design,
  placementId: string,
  buildId: string,
): Design {
  const records = derivePlacementRecords(design, KITCHEN_L_BODY_CATALOG);
  const target: CommandTarget = { kind: "placement", id: placementId };
  const result = insertBody({
    design,
    catalog: KITCHEN_L_BODY_CATALOG,
    columns: SEEDED_COLUMNS,
    voids: recomputeVoids(records, SEEDED_COLUMNS),
    target,
    buildId,
    probe: createFakeBodyProbe({ cabinetDepthMm: cabinetDepthMmOf(design) }),
    occurredAt: OCCURRED_AT,
  });
  if (!result.ok) {
    throw new Error(
      `The fixture could not put ${buildId} in ${placementId}: ${result.reason.code}`,
    );
  }
  return result.design;
}

/** The seeded kitchen with the premium type in its first wall unit. */
export function kitchenHoldingPremium(): Design {
  return swappedInto(SEEDED_KITCHEN, FIRST_WALL_UNIT, PREMIUM_TYPE_ID);
}

/** The seeded kitchen with the premium type in both wall units: two of it. */
export function kitchenHoldingTwoPremium(): Design {
  return swappedInto(
    kitchenHoldingPremium(),
    SECOND_WALL_UNIT,
    PREMIUM_TYPE_ID,
  );
}

/** The ids of the placements that hold the premium type, in placement order. */
export function premiumPlacementIdsOf(design: Design): string[] {
  return design.placements
    .filter(({ body }) => body.buildId === PREMIUM_TYPE_ID)
    .map(({ id }) => id);
}
