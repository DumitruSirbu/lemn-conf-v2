import "server-only";

import type { NextResponse } from "next/server";

import {
  staffKitchenVisibilityOf,
  type Capability,
  type StaffKitchenVisibility,
} from "@lemnaria/configurator-domain";
import type { OrganizationId, OrganizationKind } from "@lemnaria/persistence";

import {
  reportAccountEvent,
  type AccountEvent,
} from "@/lib/server/account/account-log";
import {
  forbiddenResponse,
  unauthenticatedResponse,
} from "@/lib/server/account/account-responses";
import {
  readSeenSessionOrThrow,
  touchCurrentSession,
  type SignedInSession,
} from "@/lib/server/account/current-session";
import { requireCapability } from "@/lib/server/account/require-capability";
import { readRouteOrganization } from "@/lib/server/account/route-organization";
import type { SessionCookieReader } from "@/lib/server/account/session-cookie";

export type StaffAdmission =
  | {
      readonly kind: "admitted";
      readonly session: SignedInSession;
      /** The organization the admission resolved, for the caller to pass down rather than resolve again. */
      readonly organization: OrganizationId;
      /** The kitchens this organization's staff may reach, decided once from the kind of the same resolution. */
      readonly kitchenVisibility: StaffKitchenVisibility;
    }
  | { readonly kind: "refused"; readonly response: NextResponse };

interface StaffAdmissionRequest {
  readonly cookies: SessionCookieReader;
  readonly event: AccountEvent;
  readonly capability: Capability;
}

/**
 * The admission every staff route makes: the session by the variant that throws (a store that is down is the caller's
 * `503`, never an anonymous reading), then the capability. `401` is no live session, `403` a live session without the
 * capability (a client, or a staff address not yet confirmed).
 *
 * The session is read under the organization the request's host resolves, which the admission asks for itself (ADR 0197
 * decision 6), so a staff cookie another organization issued is no live session here: `401`. A host that maps to
 * nothing is the framework's `404`; one whose source is misconfigured is refused with the route's `503`, with no
 * session read.
 *
 * An admitted session is marked seen before any bucket or store is asked, so staff who only read stay signed in for
 * their idle lifetime. The mark is best-effort and never changes the answer; a refused request marks nothing.
 */
export async function admitStaff(
  request: StaffAdmissionRequest,
): Promise<StaffAdmission> {
  const requested = await readRouteOrganization(request.event);
  if (requested.kind === "refused") {
    return { kind: "refused", response: requested.response };
  }
  return admitStaffUnder({
    organization: requested.organization,
    organizationKind: requested.organizationKind,
    request,
  });
}

/**
 * The same admission for a route that has already resolved the request's organization and holds it: nothing is
 * resolved again, so the route's one resolution is the only one.
 */
export async function admitStaffUnder({
  organization,
  organizationKind,
  request,
}: {
  readonly organization: OrganizationId;
  readonly organizationKind: OrganizationKind;
  readonly request: StaffAdmissionRequest;
}): Promise<StaffAdmission> {
  const { admission, lastSeenAt } = await admitSeenStaff(
    { organization, organizationKind },
    request,
  );
  if (admission.kind === "admitted") {
    await touchCurrentSession(organization, request.cookies, lastSeenAt);
  }
  return admission;
}

/**
 * The same admission for a request no person made, such as the menu counter's timer: it does not extend the session's
 * idle lifetime, so a tab left open does not keep a signed-in account alive.
 */
export async function admitStaffWithoutKeepAlive(
  request: StaffAdmissionRequest,
): Promise<StaffAdmission> {
  const requested = await readRouteOrganization(request.event);
  if (requested.kind === "refused") {
    return { kind: "refused", response: requested.response };
  }
  const { organization, organizationKind } = requested;
  return (await admitSeenStaff({ organization, organizationKind }, request))
    .admission;
}

interface ResolvedOrganization {
  readonly organization: OrganizationId;
  readonly organizationKind: OrganizationKind;
}

async function admitSeenStaff(
  { organization, organizationKind }: ResolvedOrganization,
  { cookies, event, capability }: StaffAdmissionRequest,
): Promise<{
  readonly admission: StaffAdmission;
  readonly lastSeenAt: Date | undefined;
}> {
  const { session, lastSeenAt } = await readSeenSessionOrThrow(
    organization,
    cookies,
  );
  const check = requireCapability(session, capability);
  if (check.kind === "allowed" && session.kind === "signed-in") {
    return {
      admission: {
        kind: "admitted",
        session,
        organization,
        kitchenVisibility: staffKitchenVisibilityOf(organizationKind),
      },
      lastSeenAt,
    };
  }
  reportAccountEvent({
    organizationId: organization,
    event,
    outcome: "refused",
  });
  const isForbidden = check.kind === "refused" && check.refusal === "forbidden";
  const response = isForbidden
    ? forbiddenResponse()
    : unauthenticatedResponse();
  return { admission: { kind: "refused", response }, lastSeenAt };
}
