import "server-only";

import {
  canUseTier,
  resolveEntitlements,
  tieredBuildIds,
} from "@lemnaria/configurator-domain";
import type {
  CabinetTiering,
  Entitlements,
} from "@lemnaria/configurator-domain";
import type { Organization, OrganizationId } from "@lemnaria/persistence";

import { readCurrentSession } from "@/lib/server/account/current-session";
import { isCapabilityHeld } from "@/lib/server/account/require-capability";
import type { SessionCookieReader } from "@/lib/server/account/session-cookie";
import { reportDesignFailure } from "@/lib/server/design-failure-log";
import { passExpiryOf } from "@/lib/server/entitlement/request-entitlements";

/** Tiers do not depend on the daily figure, so no figure is read here: a misconfigured figure must not stop a design
 *  from opening. */
const NEW_KITCHENS_UNUSED_FOR_TIERS = 0;

export interface PageCabinetLocksRequest {
  readonly organization: Organization;
  /** Asked for the request's cookies only when a session is to be read: a manufacturer's page never touches them. The
   *  account comes from the session cookie alone. */
  readonly readCookies: () => Promise<SessionCookieReader>;
  readonly nowMs: number;
  readonly tiering: CabinetTiering;
}

/**
 * The cabinet types the page's visitor may not add, as ids (ADR 0197 d3, d6). It judges by the rule `refusalOfLockedAdditions`
 * applies to a save, at the moment of the load: the page's list is a courtesy the editor refuses against, and the save
 * decides again (a pass that ends in an open editor is the server's to notice).
 *
 * Nothing here can stop a page from opening: a failed read locks every premium type instead.
 * 1. a manufacturer organization locks nothing and reads no cookie, session, pass or figure;
 * 2. a consumer organization with no premium type reads no cookie, session or pass;
 * 3. otherwise the session cookie names the account, whose pass (if it may edit its own designs) unlocks premium.
 */
export async function cabinetLocksOf({
  organization,
  readCookies,
  nowMs,
  tiering,
}: PageCabinetLocksRequest): Promise<readonly string[]> {
  switch (organization.kind) {
    case "manufacturer":
      return [];
    case "consumer":
      return await consumerLocksOf({
        organization,
        readCookies,
        nowMs,
        tiering,
      });
    default:
      throw new Error(
        `No cabinet locks are defined for organization kind "${String(organization.kind)}".`,
      );
  }
}

async function consumerLocksOf({
  organization,
  readCookies,
  nowMs,
  tiering,
}: PageCabinetLocksRequest): Promise<readonly string[]> {
  const premiumTypes = premiumTypesOf(tiering);
  if (premiumTypes.length === 0) return [];
  const entitlements = await tierEntitlementsOf({
    organization: organization.id,
    readCookies,
    nowMs,
  });
  return premiumTypes.filter(
    (buildId) => !canUseTier(entitlements, tiering.tierOf(buildId)),
  );
}

function premiumTypesOf(tiering: CabinetTiering): readonly string[] {
  return tieredBuildIds().filter(
    (buildId) => tiering.tierOf(buildId) === "premium",
  );
}

/** Who is asking, by the organization's id alone: the kind has been decided by now. */
interface ConsumerVisitor {
  readonly organization: OrganizationId;
  readonly readCookies: PageCabinetLocksRequest["readCookies"];
  readonly nowMs: number;
}

/** What the visitor's pass unlocks. A pass that cannot be read, or whose end cannot be used, is read as no pass. */
async function tierEntitlementsOf({
  organization,
  readCookies,
  nowMs,
}: ConsumerVisitor): Promise<Entitlements> {
  try {
    return tierEntitlementsAt(
      nowMs,
      await passExpiryOfVisitor({ organization, readCookies }),
    );
  } catch (failure) {
    reportDesignFailure({
      organizationId: organization,
      operation: "load",
      error: failure,
    });
    return tierEntitlementsAt(nowMs, undefined);
  }
}

function tierEntitlementsAt(
  nowMs: number,
  passExpiresAtMs: number | undefined,
): Entitlements {
  return resolveEntitlements({
    organizationKind: "consumer",
    nowMs,
    premiumPassExpiresAtMs: passExpiresAtMs,
    freeNewKitchensPerDay: NEW_KITCHENS_UNUSED_FOR_TIERS,
  });
}

/** The end of the signed-in client's pass, or `undefined` for a visitor with none or who may not edit a design. The
 *  session read itself never throws: a failure reads as anonymous. */
async function passExpiryOfVisitor({
  organization,
  readCookies,
}: Omit<ConsumerVisitor, "nowMs">): Promise<number | undefined> {
  const session = await readCurrentSession(organization, await readCookies());
  if (
    session.kind !== "signed-in" ||
    !isCapabilityHeld(session, "design.edit.own")
  ) {
    return undefined;
  }
  return passExpiryOf({ organization, accountId: session.accountId });
}
