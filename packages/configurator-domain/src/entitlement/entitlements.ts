// The one "may this account do X?" check (backlog 382). The domain stays I/O-free: callers pass in entitlements
// they have already loaded.

import {
  CABINET_TIERS,
  cabinetTierOf,
  type CabinetTier,
} from "./cabinet-tier.js";

/** How many new kitchens an account may start in a day: a whole number, or no limit. */
export type NewKitchenAllowance = number | "unlimited";

export interface Entitlements {
  readonly unlockedTiers: readonly CabinetTier[];
  readonly newKitchensPerDay: NewKitchenAllowance;
}

/** What may be done with one thing. The union grows with the gated actions (renders). */
export interface CabinetTypeSubject {
  readonly kind: "cabinet-type";
  readonly buildId: string;
}

/** Starting one more kitchen today, after `usedToday` already started. */
export interface NewKitchenSubject {
  readonly kind: "new-kitchen";
  readonly usedToday: number;
}

export type EntitlementSubject = CabinetTypeSubject | NewKitchenSubject;

const BASIC_TIER: CabinetTier = "basic";
const UNLIMITED_ALLOWANCE = "unlimited";

/** Every tier unlocked and no daily limit. Every manufacturer organization, Lemnaria included, holds this, so
 *  nothing changes for it. */
export const UNRESTRICTED_ENTITLEMENTS: Entitlements = freezeEntitlements(
  CABINET_TIERS,
  UNLIMITED_ALLOWANCE,
);

/** Basic cabinet types only and a configured number of new kitchens a day: the free consumer account of
 *  organization 1. */
export function freeConsumerEntitlements(
  newKitchensPerDay: number,
): Entitlements {
  return createConsumerEntitlements([BASIC_TIER], newKitchensPerDay);
}

/** Entitlements for the given tiers with a daily limit. The figure must be a whole number, never `"unlimited"`,
 *  whatever the caller's types say. Not part of the package's public surface. */
export function createConsumerEntitlements(
  tiers: readonly CabinetTier[],
  newKitchensPerDay: number,
): Entitlements {
  assertKitchenCount(newKitchensPerDay, "newKitchensPerDay");
  return freezeEntitlements(tiers, newKitchensPerDay);
}

/** Frozen arrays all the way down: a `Set` stays writable through `Set.prototype`, however it is frozen. */
function freezeEntitlements(
  tiers: readonly CabinetTier[],
  newKitchensPerDay: NewKitchenAllowance,
): Entitlements {
  return Object.freeze({
    unlockedTiers: Object.freeze([...tiers]),
    newKitchensPerDay,
  });
}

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
 *  does not tier, and `RangeError` for a count or figure that is not a whole number of kitchens. */
export function canUse(
  entitlements: Entitlements,
  subject: EntitlementSubject,
): boolean {
  switch (subject.kind) {
    case "cabinet-type":
      return canUseTier(entitlements, cabinetTierOf(subject.buildId));
    case "new-kitchen":
      return canStartAnotherKitchen(entitlements, subject.usedToday);
    default:
      return assertNever(subject);
  }
}

function canStartAnotherKitchen(
  entitlements: Entitlements,
  usedToday: number,
): boolean {
  assertKitchenCount(usedToday, "usedToday");
  const allowance = entitlements.newKitchensPerDay;
  assertNewKitchenAllowance(allowance);
  return allowance === UNLIMITED_ALLOWANCE || usedToday < allowance;
}

function assertNewKitchenAllowance(allowance: NewKitchenAllowance): void {
  if (allowance !== UNLIMITED_ALLOWANCE) {
    assertKitchenCount(allowance, "newKitchensPerDay");
  }
}

function assertKitchenCount(count: unknown, name: string): void {
  if (typeof count !== "number" || !isWholeSafeCount(count)) {
    throw new RangeError(
      `${name} must be a non-negative safe integer, got ${String(count)}`,
    );
  }
}

function isWholeSafeCount(count: number): boolean {
  return Number.isSafeInteger(count) && count >= 0;
}

function assertNever(subject: never): never {
  const { kind } = subject as { readonly kind: string };
  throw new Error(`Unhandled entitlement subject kind: ${kind}`);
}
