import type { OrganizationId } from "@lemnaria/persistence";
import { unstable_rethrow } from "next/navigation";
import { NextResponse, type NextRequest } from "next/server";

import { readCurrentSession } from "@/lib/server/account/current-session";
import { causeOf } from "@/lib/server/contact/contact-failure";
import { reportContactUnavailable } from "@/lib/server/contact/contact-log";
import { admitContactRequest } from "@/lib/server/contact/contact-production-ports";
import { refuseWithLineOfRequest } from "@/lib/server/contact/contact-refusal";
import {
  submitContact,
  type SubmitContactPorts,
} from "@/lib/server/contact/submit-contact";
import { isCrossSiteRequest } from "@/lib/server/cross-site-request";
import {
  UNRESOLVED_ORGANIZATION,
  type LoggedOrganization,
} from "@/lib/server/organization/log-organization";
import {
  OrganizationSuspendedError,
  resolveRequestOrganization,
} from "@/lib/server/organization/request-organization";
import { contactUnavailableResponse } from "@/lib/server/rate-limit/rate-limited-response";
import {
  readUtf8BodyWithLimit,
  type BoundedBodyFailure,
} from "@/lib/server/read-body-with-limit";
import { readVisitorHash } from "@/lib/server/visitor";

/** The body's bound, in bytes counted as they are read: a form's request is a few hundred, and the largest honeypot
 *  or name the schema admits is far under this. */
const CONTACT_BODY_MAX_BYTES = 8 * 1024;

const JSON_MEDIA_TYPE = "application/json";

// Pinned, not defaulted: nodemailer's raw TLS socket and the Postgres driver cannot run on Edge.
export const runtime = "nodejs";

/** What the route has made for one request: the ports the orchestration is handed, or the answer for a request that
 *  could not be given them. */
type MadePorts =
  | {
      readonly kind: "ports";
      readonly organization: OrganizationId;
      readonly ports: SubmitContactPorts;
    }
  | { readonly kind: "answer"; readonly answer: NextResponse };

/**
 * A contact request: the guard, the content type and the body to its bound come first and count nothing. Then the
 * request is admitted (`admitContactRequest`: the every-request bucket first, the price store only after it) and its
 * ports are made inside the request. The body's text goes to the orchestration with a reader of the request's session,
 * asked only once the request is stored. This route parses nothing and asks no judgement itself, so the order of what
 * is read and counted is held in the ports module. No answer sets, clears or refreshes a cookie.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const refusal = await refusalBeforeTheBody(request);
  if (refusal !== undefined) return refusal;
  const body = await readUtf8BodyWithLimit(
    request.body,
    CONTACT_BODY_MAX_BYTES,
  );
  if (!body.ok) return await refusalOfUnreadableBody(body.failure);
  const made = await madeProductionPorts(request, body.value);
  if (made.kind === "answer") return made.answer;
  return submitContact(
    {
      organization: made.organization,
      text: body.value,
      visitorHash: readVisitorHash(request.cookies),
      readSession: () => readCurrentSession(made.organization, request.cookies),
    },
    made.ports,
  );
}

async function refusalBeforeTheBody(
  request: NextRequest,
): Promise<NextResponse | undefined> {
  if (isCrossSiteRequest(request)) {
    return refuseWithLineOfRequest({ code: "CONTACT_CROSS_SITE" });
  }
  if (!isJsonRequest(request)) {
    return refuseWithLineOfRequest({ code: "CONTACT_NOT_JSON" });
  }
  return undefined;
}

/** The media type alone decides, whatever parameters follow it and in whatever case it is written. */
function isJsonRequest(request: NextRequest): boolean {
  const [mediaType = ""] = (request.headers.get("content-type") ?? "").split(
    ";",
  );
  return mediaType.trim().toLowerCase() === JSON_MEDIA_TYPE;
}

/** Past the bound is the caller's payload; a stream that broke is a transport failure with no payload to refuse. */
function refusalOfUnreadableBody(
  failure: BoundedBodyFailure,
): Promise<NextResponse> {
  return failure === "too-large"
    ? refuseWithLineOfRequest({ code: "CONTACT_BODY_TOO_LARGE" })
    : refuseWithLineOfRequest({ code: "CONTACT_INVALID", issues: [] });
}

/** Nothing is held at module level. A request the every-request bucket refuses is that answer, before the price store is
 *  read; one that cannot be given its ports is answered as unavailable; and no later request inherits what failed. The
 *  framework's own answer for a host that resolves to nothing (`404`) is let through, not made one more unavailable. A
 *  suspended organization is answered with the same `503` and no outage line, because nothing failed. */
async function madeProductionPorts(
  request: NextRequest,
  text: string,
): Promise<MadePorts> {
  let organizationId: LoggedOrganization = UNRESOLVED_ORGANIZATION;
  try {
    const { id: organization } = await resolveRequestOrganization();
    organizationId = organization;
    const admitted = await admitContactRequest(request.headers, text);
    return admitted.kind === "limited"
      ? { kind: "answer", answer: admitted.answer }
      : { ...admitted, organization };
  } catch (thrown) {
    rethrowTheFrameworksOwn(thrown);
    if (!isSuspension(thrown)) {
      reportContactUnavailable({ organizationId, cause: causeOf(thrown) });
    }
    return { kind: "answer", answer: contactUnavailableResponse() };
  }
}

/**
 * The framework's own signals (a redirect, a not-found) are let through. The framework asks the value what it is to
 * tell, and a value that refuses to be asked (a proxy whose traps throw) is not one of its signals: that failure is
 * dropped, and the value is answered as any other failure is.
 */
function rethrowTheFrameworksOwn(thrown: unknown): void {
  try {
    unstable_rethrow(thrown);
  } catch (rethrown) {
    if (rethrown === thrown) throw rethrown;
  }
}

/** A suspended organization is no failure; a value that cannot be asked what it is, is not one. */
function isSuspension(thrown: unknown): boolean {
  try {
    return thrown instanceof OrganizationSuspendedError;
  } catch {
    return false;
  }
}
