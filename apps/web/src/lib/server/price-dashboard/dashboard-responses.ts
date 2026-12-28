import "server-only";

import { NextResponse } from "next/server";

import type { DraftChange, ItemRef } from "@lemnaria/configurator-domain";

import { ACCOUNT_RESPONSE_HEADERS } from "@/lib/server/account/account-responses";
import type {
  BulkChangedWire,
  CandidateRefusalWire,
  DashboardCandidateRefusedWire,
  DashboardConflict,
  DashboardConflictWire,
  DashboardDraftUnreadableWire,
  DashboardDraftWire,
  DashboardInvalidInputWire,
  DashboardIssue,
  DashboardItemInUseWire,
  DashboardItemIsDefaultWire,
  DashboardStateWire,
  DraftChangeCreatedWire,
  PriceVersionListWire,
  PriceVersionNotFoundWire,
  PriceVersionWire,
  PublishedWire,
  RestoredWire,
} from "@/price-dashboard/price-dashboard-wire-contract";

// The answers of the dashboard's read and draft routes. The refusals that are not the dashboard's own (401, 403, 429, 503,
// and the guards' 400, 403, 413, 415) are `account-responses.ts`'s. Every body is shaped member by member from what the
// service holds, never spread.

type DashboardBody =
  | DashboardStateWire
  | DashboardDraftWire
  | DraftChangeCreatedWire
  | BulkChangedWire
  | DashboardConflictWire
  | DashboardCandidateRefusedWire
  | DashboardDraftUnreadableWire
  | DashboardInvalidInputWire<string>
  | DashboardItemInUseWire
  | DashboardItemIsDefaultWire
  | PublishedWire
  | PriceVersionListWire
  | PriceVersionWire
  | RestoredWire
  | PriceVersionNotFoundWire;

function jsonResponse(body: DashboardBody, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: ACCOUNT_RESPONSE_HEADERS });
}

/** `200`: the active version, and the draft beside it. */
export function dashboardStateResponse(
  state: DashboardStateWire,
): NextResponse {
  return jsonResponse(state, 200);
}

/** `200`: the draft as it is now. */
export function draftChangedResponse(draft: DashboardDraftWire): NextResponse {
  return jsonResponse(draft, 200);
}

/** `200`: the draft after a creation, and the row the server minted an id for. */
export function draftChangeCreatedResponse(
  wire: DraftChangeCreatedWire,
): NextResponse {
  return jsonResponse({ draft: wire.draft, created: { ...wire.created } }, 200);
}

/** `200`: the draft after a bulk action, and how many cabinets and prices the action touched. */
export function bulkChangedResponse(wire: BulkChangedWire): NextResponse {
  return jsonResponse(wire, 200);
}

/** `200`: the version that went live, and the availability head after it. */
export function publishedResponse(wire: PublishedWire): NextResponse {
  return jsonResponse(
    {
      versionId: wire.versionId,
      sequenceNumber: wire.sequenceNumber,
      availabilityRevision: wire.availabilityRevision,
    },
    200,
  );
}

/** `200`: one page of the history, newest first. */
export function versionListResponse(wire: PriceVersionListWire): NextResponse {
  return jsonResponse(wire, 200);
}

/** `200`: one version, read-only. */
export function versionResponse(wire: PriceVersionWire): NextResponse {
  return jsonResponse(wire, 200);
}

/** `200`: the draft after a restore, and how many changes the restore added. */
export function restoredResponse(wire: RestoredWire): NextResponse {
  return jsonResponse(wire, 200);
}

/**
 * `404`: the organization's kind has no price dashboard (the consumer organization, M20 Q5). It is the empty `404` that
 * `api/[...unmatched]` gives an address that does not exist, and it is given before the session is read. The routes'
 * own guards (cross-site, media type, body size, `HEAD`) answer first, as they do for every organization.
 */
export function noPriceDashboardResponse(): NextResponse {
  return new NextResponse(null, {
    status: 404,
    headers: { "Cache-Control": "no-store" },
  });
}

/** `404`: the id names no version, or no id this store holds. Nothing of the id is echoed. */
export function versionNotFoundResponse(): NextResponse {
  return jsonResponse({ status: "version-not-found" }, 404);
}

/** `409`: a state of the data, never a failure to answer. Nothing was written. */
export function dashboardConflictResponse(
  word: Exclude<DashboardConflict, "draft-unreadable">,
): NextResponse {
  return jsonResponse({ status: word }, 409);
}

/** `409`: a deleted item that a saved kitchen names refused the whole publish, and these are the items. Nothing was written. */
export function itemInUseResponse(items: readonly ItemRef[]): NextResponse {
  const body: DashboardItemInUseWire = {
    status: "item-in-use",
    items: items.map((item) => ({ ...item })),
  };
  return jsonResponse(body, 409);
}

/** `409`: the draft deletes the item a kitchen starts from by default, and a deletion cannot release it. Nothing was written. */
export function itemIsDefaultResponse(item: ItemRef): NextResponse {
  const body: DashboardItemIsDefaultWire = {
    status: "item-is-default",
    item: { ...item },
  };
  return jsonResponse(body, 409);
}

/** `409`: the book a publish would store was refused, and why. Nothing was written. */
export function candidateRefusedResponse(
  refusals: readonly CandidateRefusalWire[],
): NextResponse {
  const body: DashboardCandidateRefusedWire = {
    status: "candidate-refused",
    refusals,
  };
  return jsonResponse(body, 409);
}

/** `409`: the stored draft cannot be read. It names the revision a discard-all is made against, and nothing it holds. */
export function draftUnreadableResponse(draftRevision: string): NextResponse {
  return jsonResponse({ status: "draft-unreadable", draftRevision }, 409);
}

/** `400`: the members the person can correct, as the member and a closed code. Never the value that was refused. */
export function dashboardInvalidInputResponse<Code extends string>(
  issues: readonly DashboardIssue<Code>[],
): NextResponse {
  const body: DashboardInvalidInputWire<Code> = {
    status: "invalid-input",
    issues: issues.map(({ field, code }) => ({ field, code })),
  };
  return jsonResponse(body, 400);
}

export function draftWireOf(
  draftRevision: string,
  changes: readonly DraftChange[],
): DashboardDraftWire {
  return { draftRevision, changes };
}
