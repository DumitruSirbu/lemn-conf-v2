import "server-only";

import {
  addedGatedPlacements,
  isDesignId,
  lockedAdditionsOf,
} from "@lemnaria/configurator-domain";
import type {
  CabinetTiering,
  Design,
  Entitlements,
  GatedAdditions,
} from "@lemnaria/configurator-domain";
import type {
  DesignRevision,
  OrganizationId,
  SaveCredential,
} from "@lemnaria/persistence";
import type { NextRequest, NextResponse } from "next/server";

import { readCurrentSessionOrThrow } from "@/lib/server/account/current-session";
import { isCapabilityHeld } from "@/lib/server/account/require-capability";
import { isCrossSiteRequest } from "@/lib/server/cross-site-request";
import {
  writeConflictResponse,
  writeForbiddenResponse,
} from "@/lib/server/design-errors";
import {
  reportDesignFailure,
  reportDesignRefusal,
  type DesignRefusal,
} from "@/lib/server/design-failure-log";
import { cabinetTieringOf } from "@/lib/server/entitlement/cabinet-tiering";
import {
  ALLOWANCE_FIGURE_MISCONFIGURED,
  PREMIUM_CABINET_LOCKED_CODE,
  PREMIUM_CABINET_LOCKED_STATUS,
  premiumCabinetLockedResponse,
} from "@/lib/server/entitlement/entitlement-responses";
import { freeNewKitchensPerDayOf } from "@/lib/server/entitlement/free-allowance-figure";
import {
  consumerEntitlementsOf,
  passExpiryOf,
} from "@/lib/server/entitlement/request-entitlements";
import { saveUnavailableResponse } from "@/lib/server/rate-limit/rate-limited-response";
import { getEditableDesignRepository } from "@/lib/server/repository";

const PREMIUM_CABINET_LOCKED: DesignRefusal = {
  code: PREMIUM_CABINET_LOCKED_CODE,
  status: PREMIUM_CABINET_LOCKED_STATUS,
};

/** What a consumer organization's save is judged on. `credential` is the one `saveAuthorized` will be given. */
export interface PremiumSave {
  readonly organization: OrganizationId;
  readonly request: NextRequest;
  readonly id: string;
  readonly candidate: Design;
  readonly credential: SaveCredential;
  readonly expectedRevision: DesignRevision;
}

/**
 * The refusal of a consumer organization's save that adds cabinet types its saver may not use, or `undefined` to let
 * `saveAuthorized` go on. Four steps, each read only when the one before leaves a question open:
 *
 * 1. a candidate that holds nothing gated is saved as it always was: no read, no session, no pass;
 * 2. the stored row is read under the save's own credential. An id that cannot name a row, or a row that credential
 *    could not write, answers the save's own 403, and a revision other than the one the caller named answers its 409,
 *    so nothing is judged against a row the caller may not see or has not read, and the 422 below tells no one else
 *    anything;
 * 3. the additions are the candidate's gated bodies above that row's; one that resolves to no cabinet type is refused;
 * 4. only when premium is added, the saver's pass is read, and the answer follows from what it unlocks.
 *
 * It only ever refuses: the write itself is still authorised by `saveAuthorized`'s own predicate (ADR 0019 decision 1,
 * ADR 0114 Amendment H2).
 */
export async function refusalOfLockedAdditions(
  save: PremiumSave,
): Promise<NextResponse | undefined> {
  const tiering = cabinetTieringOf(save.candidate);
  if (!holdsAnythingGated(save.candidate, tiering)) return undefined;
  if (!isDesignId(save.id)) return writeForbiddenResponse(save.organization);
  const stored = await storedRowOf(save);
  if (stored.kind === "refused") return stored.response;
  const additions = addedGatedPlacements(
    { stored: stored.design, candidate: save.candidate },
    tiering,
  );
  if (additions.unresolved.length > 0) return lockedResponse(save);
  if (additions.premium.length === 0) return undefined;
  return await refusalOfAdditionsAgainstPass(save, additions);
}

/** Step 1: the candidate counted against a stored design with no placements, so every gated body is an addition. */
function holdsAnythingGated(
  candidate: Design,
  tiering: CabinetTiering,
): boolean {
  const additions = addedGatedPlacements(
    { stored: { ...candidate, placements: [] }, candidate },
    tiering,
  );
  return additions.premium.length > 0 || additions.unresolved.length > 0;
}

type StoredRow =
  | { readonly kind: "found"; readonly design: Design }
  | { readonly kind: "refused"; readonly response: NextResponse };

/** Step 2. A stored row that cannot be read throws, and the route answers as it does for any unreadable row. */
async function storedRowOf(save: PremiumSave): Promise<StoredRow> {
  const { organization, id, credential, expectedRevision } = save;
  const loaded = await getEditableDesignRepository(organization).loadEditable({
    id,
    credential,
  });
  if (loaded.kind === "none") {
    return { kind: "refused", response: writeForbiddenResponse(organization) };
  }
  if (loaded.revision !== expectedRevision) {
    return { kind: "refused", response: writeConflictResponse(organization) };
  }
  return { kind: "found", design: loaded.design };
}

/** Step 4. A pass, a session or a figure that cannot be read answers as unavailable and writes nothing. */
async function refusalOfAdditionsAgainstPass(
  save: PremiumSave,
  additions: GatedAdditions,
): Promise<NextResponse | undefined> {
  try {
    const saver = await entitlementsOfSaver(save);
    if (saver.kind === "figure-misconfigured") {
      return unavailableBecauseOfFigure(save);
    }
    return lockedAdditionsOf(additions, saver.entitlements).length > 0
      ? lockedResponse(save)
      : undefined;
  } catch (failure) {
    reportDesignFailure({
      organizationId: save.organization,
      operation: "save",
      error: failure,
    });
    return saveUnavailableResponse();
  }
}

type SaverEntitlements =
  | { readonly kind: "entitled"; readonly entitlements: Entitlements }
  | { readonly kind: "figure-misconfigured" };

async function entitlementsOfSaver(
  save: PremiumSave,
): Promise<SaverEntitlements> {
  const figure = freeNewKitchensPerDayOf(process.env);
  if (figure.kind === "misconfigured") return { kind: "figure-misconfigured" };
  const nowMs = Date.now();
  const accountId = await accountIdOfSaver(save);
  const passExpiresAtMs =
    accountId === undefined
      ? undefined
      : await passExpiryOf({ organization: save.organization, accountId });
  return {
    kind: "entitled",
    entitlements: consumerEntitlementsOf({
      nowMs,
      newKitchensPerDay: figure.newKitchensPerDay,
      passExpiresAtMs,
    }),
  };
}

/**
 * Whose pass counts: the account the save is made as, or on the write-token arm the signed-in client of a same-site
 * request. A cross-site request, a visitor and an account that may not edit its own designs have none, so they hold the
 * free entitlements, never the design owner's pass.
 */
async function accountIdOfSaver({
  organization,
  request,
  credential,
}: PremiumSave): Promise<string | undefined> {
  if (credential.kind === "account") return credential.accountId;
  if (isCrossSiteRequest(request)) return undefined;
  const session = await readCurrentSessionOrThrow(
    organization,
    request.cookies,
  );
  return session.kind === "signed-in" &&
    isCapabilityHeld(session, "design.edit.own")
    ? session.accountId
    : undefined;
}

function unavailableBecauseOfFigure({
  organization,
}: PremiumSave): NextResponse {
  reportDesignRefusal({
    organizationId: organization,
    operation: "save",
    refusal: ALLOWANCE_FIGURE_MISCONFIGURED,
  });
  return saveUnavailableResponse();
}

function lockedResponse({ organization }: PremiumSave): NextResponse {
  reportDesignRefusal({
    organizationId: organization,
    operation: "save",
    refusal: PREMIUM_CABINET_LOCKED,
  });
  return premiumCabinetLockedResponse();
}
