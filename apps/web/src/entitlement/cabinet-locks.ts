import {
  addedGatedPlacements,
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  freeConsumerEntitlements,
  lockedAdditionsOf,
  placementTierOf,
} from "@lemnaria/configurator-domain";
import type {
  BodyCatalog,
  CabinetTier,
  Design,
} from "@lemnaria/configurator-domain";

/** The page's list when it locks nothing: one frozen-by-convention value, so a hook or a memo that compares lists by
 *  identity sees the same list every time. */
export const NOTHING_LOCKED: readonly string[] = [];

/** Two states of one kitchen: the one a visitor has, and the one a change would give them. */
export interface DesignChange {
  readonly before: Design;
  readonly after: Design;
}

/** Entitlements with no premium tier: what the list says the visitor is held to. The figure is no part of the question
 *  and is never read. */
const BASIC_ONLY = freeConsumerEntitlements(0);

/**
 * The cabinet type a change adds that the visitor may not, or `undefined` when it adds none. Only a count that rises
 * above `before`'s is judged, so a body the design already holds may be moved, resized and removed; a body that cannot
 * be placed in the catalogue at all counts as added too, as the server's save counts it.
 *
 * It is the domain's own judge (`addedGatedPlacements`) with one difference: which types are premium is the page's
 * list, and the client never reads the tier map. With an empty list it answers without judging, so a design holding a
 * body the catalogue cannot place never locks anything for an organization that locks nothing.
 */
export function lockedTypeAddedBy(
  { before, after }: DesignChange,
  lockedTypes: readonly string[],
  catalog: BodyCatalog,
): string | undefined {
  if (lockedTypes.length === 0) return undefined;
  const additions = addedGatedPlacements(
    { stored: before, candidate: after },
    { catalog, tierOf: tierWhereListedIsPremium(lockedTypes) },
  );
  return lockedAdditionsOf(additions, BASIC_ONLY)[0]?.typeId;
}

function tierWhereListedIsPremium(
  lockedTypes: readonly string[],
): (buildId: string) => CabinetTier {
  const locked = new Set(lockedTypes);
  return (buildId) => (locked.has(buildId) ? "premium" : "basic");
}

/** Whether a body already placed is of a type the list locks, by the type its id resolves to in the catalogue (a seeded
 *  `wall-2door-600` is a `wall-cabinet`), the same reading the judge counts by. An id the catalogue cannot place is not
 *  of a locked type: it is the judge's `unresolved`, which refuses an addition and has no type to name. */
export function isBodyOfLockedType(
  buildId: string,
  lockedTypes: readonly string[],
  catalog: BodyCatalog,
): boolean {
  if (lockedTypes.length === 0) return false;
  const answer = placementTierOf(buildId, {
    catalog,
    tierOf: tierWhereListedIsPremium(lockedTypes),
  });
  return answer.kind === "tiered" && answer.tier === "premium";
}

/**
 * The locked type a whole design holds, or `undefined`: what a preset's adapted design would add to a kitchen that
 * starts empty. Presets are judged on that design, since it is exactly what Select writes (ADR 0109 decision 4).
 */
export function lockedTypeHeldBy(
  design: Design,
  lockedTypes: readonly string[],
): string | undefined {
  if (lockedTypes.length === 0) return undefined;
  return lockedTypeAddedBy(
    { before: { ...design, placements: [] }, after: design },
    lockedTypes,
    buildKitchenLBodyCatalog(cabinetDepthMmOf(design)),
  );
}
