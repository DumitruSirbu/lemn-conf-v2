import "server-only";

import type { NextRequest, NextResponse } from "next/server";

import {
  staffKitchenVisibilityOf,
  type StaffAuditEntry,
  type StaffKitchenVisibility,
} from "@lemnaria/configurator-domain";
import type {
  OrganizationId,
  StaffAuditPage,
  StaffAuditPageRequest,
} from "@lemnaria/persistence";

import { reportAccountEvent } from "@/lib/server/account/account-log";
import { answerOfJudgement } from "@/lib/server/account/account-responses";
import { judgeAccountSubject } from "@/lib/server/rate-limit/judge-account-request";
import { refusalOfNetworkReadBlockUnlessExempt } from "@/lib/server/rate-limit/limits-unless-exempt";
import { admitStaff } from "@/lib/server/staff/staff-admission";
import { commitAuditRow } from "@/lib/server/staff/staff-audit-commit";
import { readStaffAuditQuery } from "@/lib/server/staff/staff-audit-query";
import { getStaffAuditStore } from "@/lib/server/staff/staff-audit-store-instance";
import {
  staffAuditInvalidQueryResponse,
  staffAuditPageResponse,
} from "@/lib/server/staff/staff-responses";

// What an administrator reads of the staff audit log (ADR 0173). Reading it is itself audited, like every staff read
// of clients' data: the page is read and its body shaped, then an `audit-viewed` row is written and awaited, and only
// then is the body returned. It fails closed: a row that cannot be committed is a `503` with no page, and a request
// that is refused or fails before the page is read writes none. The row holds the page number, the rows returned and
// which filters were set, never the actor id, the action or the dates. An administrator reading the log therefore adds
// rows to it, at most as many as the account's page bucket allows; the action filter can leave them out.
//
// The actor filter takes an account id, because looking an address up would read `accounts` for a filter. The page
// learns the ids from the actors of the rows it shows.
//
// Everything here runs inside the route's `answerUnavailableOnFailure`, so anything thrown is a `503` with no cause.

export interface StaffAuditReadRequest {
  readonly organization: OrganizationId;
  readonly request: NextRequest;
  readonly searchParams: URLSearchParams;
}

const AUDIT_EVENT = "staff-audit" as const;

/**
 * One page of the log, newest first. The network's read limit comes first (it fails open, and an exempt session skips
 * it), then the session and `audit.read`, which only an administrator with a confirmed address holds, then the query,
 * then the account's own page bucket, which **fails closed**; only then is the store asked, and the page is served
 * after its audit row commits.
 */
export async function readAuditLogForStaff(
  readRequest: StaffAuditReadRequest,
): Promise<NextResponse> {
  const { organization, request, searchParams } = readRequest;
  const limited = await refusalOfNetworkReadBlockUnlessExempt(
    organization,
    request,
  );
  if (limited !== undefined) return limited;
  const admission = await admitStaff({
    cookies: request.cookies,
    event: AUDIT_EVENT,
    capability: "audit.read",
  });
  if (admission.kind === "refused") return admission.response;
  const reading = readStaffAuditQuery(searchParams);
  if (!reading.ok) return refusedQuery(organization, reading.issues);
  const refusal = answerOfJudgement(
    await judgeAccountSubject({
      organization,
      purpose: "staff-audit-page",
      headers: request.headers,
      accountId: admission.session.accountId,
    }),
  );
  if (refusal !== undefined) return refusal;
  return servePage(
    readRequest,
    reading.request,
    staffKitchenVisibilityOf(admission.organizationKind),
  );
}

async function servePage(
  { organization, request }: StaffAuditReadRequest,
  pageRequest: StaffAuditPageRequest,
  visibility: StaffKitchenVisibility,
): Promise<NextResponse> {
  const page = await getStaffAuditStore(organization).page(
    pageRequest,
    visibility,
  );
  const response = staffAuditPageResponse(page);
  await commitAuditRow(organization, request.cookies, {
    entry: auditViewedEntryOf(pageRequest, page),
    designId: null,
    subjectAccountId: null,
  });
  reportAccountEvent({
    organizationId: organization,
    event: AUDIT_EVENT,
    outcome: "succeeded",
  });
  return response;
}

function auditViewedEntryOf(
  request: StaffAuditPageRequest,
  page: StaffAuditPage,
): StaffAuditEntry {
  return {
    action: "audit-viewed" as const,
    detail: {
      page: request.page,
      rowCount: page.events.length,
      hasActorFilter: request.actorAccountId !== null,
      hasActionFilter: request.action !== null,
      hasDateFilter:
        request.occurredFrom !== null || request.occurredBefore !== null,
    },
  };
}

function refusedQuery(
  organization: OrganizationId,
  issues: Parameters<typeof staffAuditInvalidQueryResponse>[0],
): NextResponse {
  reportAccountEvent({
    organizationId: organization,
    event: AUDIT_EVENT,
    outcome: "refused",
  });
  return staffAuditInvalidQueryResponse(issues);
}
