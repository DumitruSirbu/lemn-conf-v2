import "server-only";

import {
  allowanceDayOf,
  resolveEntitlements,
} from "@lemnaria/configurator-domain";
import type { Entitlements } from "@lemnaria/configurator-domain";
import type { AllowanceSpend, OrganizationId } from "@lemnaria/persistence";

import { getDailyAllowanceStore } from "@/lib/server/entitlement/daily-allowance-store-instance";
import { getPremiumPassStore } from "@/lib/server/entitlement/premium-pass-store-instance";
import {
  MINUTES_PER_DAY,
  utcWindowOf,
} from "@/lib/server/rate-limit/utc-window";

const MS_PER_SECOND = 1000;

export interface ConsumerEntitlementFacts {
  readonly nowMs: number;
  readonly newKitchensPerDay: number;
  /** Absent: the account has no premium pass. */
  readonly passExpiresAtMs?: number | undefined;
}

/** What a consumer account may do now: the kind is fixed here, so no caller can ask for a manufacturer's answer. */
export function consumerEntitlementsOf({
  nowMs,
  newKitchensPerDay,
  passExpiresAtMs,
}: ConsumerEntitlementFacts): Entitlements {
  return resolveEntitlements({
    organizationKind: "consumer",
    nowMs,
    premiumPassExpiresAtMs: passExpiresAtMs,
    freeNewKitchensPerDay: newKitchensPerDay,
  });
}

export interface NewKitchenSpendRequest {
  readonly organization: OrganizationId;
  /** The signed-in session's account, never one a request names. */
  readonly accountId: string;
  readonly nowMs: number;
  readonly entitlements: Entitlements;
}

/** Counts one new kitchen against the UTC day `nowMs` falls in, at the figure the entitlements carry. */
export async function spendNewKitchen({
  organization,
  accountId,
  nowMs,
  entitlements,
}: NewKitchenSpendRequest): Promise<AllowanceSpend> {
  const dailyLimit = entitlements.newKitchensPerDay;
  if (dailyLimit === "unlimited") {
    throw new Error(
      "Refusing to spend an allowance against entitlements that carry no figure.",
    );
  }
  const store = getDailyAllowanceStore(organization);
  return await store.spendOne({
    accountId,
    day: allowanceDayOf(nowMs),
    figure: dailyLimit,
  });
}

export interface PassExpiryRequest {
  readonly organization: OrganizationId;
  /** The signed-in session's account, never one a request names. */
  readonly accountId: string;
}

/** When the account's premium pass ends, in epoch milliseconds, or `undefined` for an account with none. */
export async function passExpiryOf({
  organization,
  accountId,
}: PassExpiryRequest): Promise<number | undefined> {
  const reading = await getPremiumPassStore(organization).expiryOf(accountId);
  return reading.kind === "expires" ? reading.expiresAt.getTime() : undefined;
}

/** Whole seconds, 1 to 86,400, from `nowMs` to the next UTC midnight: what a refused spend tells the caller to wait. */
export function secondsToNextUtcDay(nowMs: number): number {
  const { endsAt } = utcWindowOf(new Date(nowMs), MINUTES_PER_DAY);
  return Math.ceil((endsAt.getTime() - nowMs) / MS_PER_SECOND);
}
