// The one "may this account do X?" check (backlog 382). The domain stays I/O-free: callers pass in entitlements
// they have already loaded.

import {
  CABINET_TIERS,
  cabinetTierOf,
  type CabinetTier,
} from "./cabinet-tier.js";

export interface Entitlements {
  readonly unlockedTiers: readonly CabinetTier[];
}

/** What may be done with one thing. The union grows with the gated actions (generations, renders). */
export interface CabinetTypeSubject {
  readonly kind: "cabinet-type";
  readonly buildId: string;
}

export type EntitlementSubject = CabinetTypeSubject;

const BASIC_TIER: CabinetTier = "basic";

/** Frozen arrays all the way down: a `Set` stays writable through `Set.prototype`, however it is frozen. */
function createEntitlements(tiers: readonly CabinetTier[]): Entitlements {
  return Object.freeze({ unlockedTiers: Object.freeze([...tiers]) });
}

/** Every tier unlocked. Every manufacturer organization, Lemnaria included, holds this, so nothing changes for it. */
export const UNRESTRICTED_ENTITLEMENTS: Entitlements =
  createEntitlements(CABINET_TIERS);

/** Basic cabinet types only: the free consumer account of organization 1. */
export const FREE_CONSUMER_ENTITLEMENTS: Entitlements = createEntitlements([
  BASIC_TIER,
]);

/** Whether the tier is unlocked. Exported apart from `canUse` so a test can supply a premium tier while the live
 *  catalogue has none. */
export function canUseTier(
  entitlements: Entitlements,
  tier: CabinetTier,
): boolean {
  // No Entitlements value can lock basic; suspending an account is a different mechanism.
  return tier === BASIC_TIER || entitlements.unlockedTiers.includes(tier);
}

/** Whether the entitlements allow the subject. Throws `UnknownCabinetTypeError` for a cabinet type the catalogue
 *  does not tier. */
export function canUse(
  entitlements: Entitlements,
  subject: EntitlementSubject,
): boolean {
  switch (subject.kind) {
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- one member today; the switch fails the build when a later member lacks a case
    case "cabinet-type":
      return canUseTier(entitlements, cabinetTierOf(subject.buildId));
    default:
      return assertNever(subject.kind);
  }
}

function assertNever(kind: never): never {
  throw new Error(`Unhandled entitlement subject kind: ${String(kind)}`);
}
