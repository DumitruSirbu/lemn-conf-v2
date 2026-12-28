import "server-only";

import type { NextResponse } from "next/server";

import {
  isDesignId,
  staffKitchenVisibilityOf,
} from "@lemnaria/configurator-domain";
import type {
  DesignRevision,
  MarkKitchenSeenResult,
  OrganizationId,
} from "@lemnaria/persistence";

import {
  reportAccountEvent,
  type AccountEvent,
} from "@/lib/server/account/account-log";
import type { SessionCookieReader } from "@/lib/server/account/session-cookie";
import { designNotFoundResponse } from "@/lib/server/design-errors";
import { judgeDisplayedRevision } from "@/lib/server/staff/displayed-revision";
import { getKitchenChangeStore } from "@/lib/server/staff/kitchen-change-store-instance";
import { actingSessionOf } from "@/lib/server/staff/staff-acting-session";
import { admitStaff } from "@/lib/server/staff/staff-admission";
import {
  onlyMembersOf,
  type Judged,
} from "@/lib/server/staff/staff-body-judgement";
import {
  staffSeenConflictResponse,
  staffSeenInvalidResponse,
  staffSeenMarkedResponse,
} from "@/lib/server/staff/staff-responses";

// Anything the store throws, a missing audit row included, is the route's `503`: a mark is never written without its
// row (ADR 0178 A-12).

/** The log event of the seen mark: the route names its failure wrapper by it too. */
export const STAFF_SEEN_EVENT = "staff-seen" as const satisfies AccountEvent;

const SEEN_BODY_MEMBERS = ["displayedRevision"] as const;

export interface StaffSeenRequest {
  /** The organization of the host, resolved by the route before anything is read. */
  readonly organization: OrganizationId;
  readonly cookies: SessionCookieReader;
  /** The URL segment as it arrived: its shape is judged here. */
  readonly designId: string;
  /** The body's text, already read to its bound by the route. */
  readonly bodyText: string;
}

export async function markKitchenSeenAsStaff(
  request: StaffSeenRequest,
): Promise<NextResponse> {
  const { organization, cookies, designId, bodyText } = request;
  const admission = await admitStaff({
    cookies,
    event: STAFF_SEEN_EVENT,
    capability: "contact.read",
  });
  if (admission.kind === "refused") return admission.response;
  if (!isDesignId(designId))
    return refused(organization, designNotFoundResponse(designId));
  const judged = judgedDisplayedRevision(bodyText);
  if (judged.kind === "refused") return refused(organization, judged.response);
  const result = await getKitchenChangeStore(organization).markSeen({
    designId,
    displayedRevision: judged.value,
    audit: {
      session: actingSessionOf(cookies),
      entry: { action: "kitchen-seen", detail: {} },
    },
    visibility: staffKitchenVisibilityOf(admission.organizationKind),
  });
  return answerOfSeen(result, { organization, designId });
}

function judgedDisplayedRevision(bodyText: string): Judged<DesignRevision> {
  const members = onlyMembersOf(bodyText, SEEN_BODY_MEMBERS);
  if (members.kind === "refused") return members;
  const judgement = judgeDisplayedRevision(members.value.displayedRevision);
  if (judgement.ok) return { kind: "judged", value: judgement.revision };
  return {
    kind: "refused",
    response: staffSeenInvalidResponse(judgement.code),
  };
}

function answerOfSeen(
  result: MarkKitchenSeenResult,
  {
    organization,
    designId,
  }: { organization: OrganizationId; designId: string },
): NextResponse {
  switch (result.kind) {
    case "ok":
      reportAccountEvent({
        organizationId: organization,
        event: STAFF_SEEN_EVENT,
        outcome: "succeeded",
      });
      return staffSeenMarkedResponse(result.changedAfterSeen);
    case "not-found":
      return refused(organization, designNotFoundResponse(designId));
    case "displayed-revision-ahead":
      return refused(organization, staffSeenConflictResponse());
  }
}

function refused(
  organization: OrganizationId,
  response: NextResponse,
): NextResponse {
  reportAccountEvent({
    organizationId: organization,
    event: STAFF_SEEN_EVENT,
    outcome: "refused",
  });
  return response;
}
