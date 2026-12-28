// What a save adds that an account may not be allowed to add. A design that already holds a premium type keeps
// saving after its pass ends, so only a count that rises above the stored revision is judged.

import type { Design } from "../design.js";
import { canUseTier, type Entitlements } from "./entitlements.js";
import { placementTierOf, type CabinetTiering } from "./placement-tier.js";

export interface DesignRevisions {
  readonly stored: Design;
  readonly candidate: Design;
}

export interface TypeAddition {
  readonly typeId: string;
  readonly count: number;
}

/** `unresolved` holds bodies the catalogue cannot place, by raw id: no entitlement ever allows them. */
export interface GatedAdditions {
  readonly premium: readonly TypeAddition[];
  readonly unresolved: readonly TypeAddition[];
}

type CountsByKey = ReadonlyMap<string, number>;

interface GatedCounts {
  readonly premium: CountsByKey;
  readonly unresolved: CountsByKey;
}

/** Counts bodies by the type `placementTierOf` resolves them to. Each list is sorted by `typeId`. Only `placements[].body` is read: the depth provenance on columns names a body,
 *  it does not place one. */
export function addedGatedPlacements(
  revisions: DesignRevisions,
  tiering: CabinetTiering,
): GatedAdditions {
  const stored = gatedCountsOf(revisions.stored, tiering);
  const candidate = gatedCountsOf(revisions.candidate, tiering);
  return {
    premium: countsAbove(stored.premium, candidate.premium),
    unresolved: countsAbove(stored.unresolved, candidate.unresolved),
  };
}

/** The additions the entitlements do not allow, sorted by `typeId`: premium ones unless premium is unlocked, and
 *  every unresolved one. */
export function lockedAdditionsOf(
  additions: GatedAdditions,
  entitlements: Entitlements,
): readonly TypeAddition[] {
  const lockedPremium = canUseTier(entitlements, "premium")
    ? []
    : additions.premium;
  return [...lockedPremium, ...additions.unresolved].sort(byTypeId);
}

function gatedCountsOf(design: Design, tiering: CabinetTiering): GatedCounts {
  const premium = new Map<string, number>();
  const unresolved = new Map<string, number>();
  for (const { body } of design.placements) {
    const answer = placementTierOf(body.buildId, tiering);
    if (answer.kind === "unresolved") {
      increment(unresolved, answer.buildId);
    } else if (answer.tier === "premium") {
      increment(premium, answer.typeId);
    }
  }
  return { premium, unresolved };
}

function increment(counts: Map<string, number>, key: string): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

function countsAbove(
  stored: CountsByKey,
  candidate: CountsByKey,
): readonly TypeAddition[] {
  return [...candidate]
    .map(([typeId, count]) => ({
      typeId,
      count: count - (stored.get(typeId) ?? 0),
    }))
    .filter(({ count }) => count > 0)
    .sort(byTypeId);
}

// Code-unit order, not `localeCompare`: the same list must sort the same on every host.
function byTypeId(first: TypeAddition, second: TypeAddition): number {
  if (first.typeId === second.typeId) return 0;
  return first.typeId < second.typeId ? -1 : 1;
}
