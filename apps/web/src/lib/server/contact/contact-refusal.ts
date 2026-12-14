import "server-only";

import type { NextResponse } from "next/server";

import {
  reportContactRefused,
  reportContactStoredRequestRefused,
} from "@/lib/server/contact/contact-log";
import type { LoggedOrganization } from "@/lib/server/organization/log-organization";
import { organizationOfFailedRequest } from "@/lib/server/organization/organization-of-failed-request";
import {
  refusalAnswer,
  type ContactRefusal,
  type DesignRefusal,
} from "@/lib/server/contact/contact-responses";

/**
 * Writes the refusal's line and answers it, both made from its one code, so a line and an answer that disagree cannot
 * be written. The line is once for a process, an organization and a code.
 */
export function refuseWithLine(
  organization: LoggedOrganization,
  refusal: ContactRefusal,
): NextResponse {
  reportContactRefused({ organizationId: organization, code: refusal.code });
  return refusalAnswer(refusal);
}

/**
 * `refuseWithLine` for a refusal made before the route holds an organization (the cross-site check, the media type,
 * the body's bound), where resolving one first would change the order of the route's steps. The organization is read
 * from the request only when the line is about to be written, and is `unresolved` when that fails.
 */
export async function refuseWithLineOfRequest(
  refusal: ContactRefusal,
): Promise<NextResponse> {
  return refuseWithLine(await organizationOfFailedRequest(), refusal);
}

/** A stored request, by the organization it is stored for and its reference. */
export interface StoredRequest {
  readonly organization: LoggedOrganization;
  readonly reference: string;
}

/**
 * The same for a stored request whose retry is refused for its design: its line names the stored request's reference
 * and is written each time, since the request is never notified unless the design returns.
 */
export function refuseStoredWithLine(
  refusal: DesignRefusal,
  { organization, reference }: StoredRequest,
): NextResponse {
  reportContactStoredRequestRefused({
    organizationId: organization,
    code: refusal.code,
    reference,
  });
  return refusalAnswer(refusal);
}
