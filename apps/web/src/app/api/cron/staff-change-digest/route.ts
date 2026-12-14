import type { OrganizationId } from "@lemnaria/persistence";
import { NextResponse, type NextRequest } from "next/server";

import { isAuthorizedCronRequest } from "@/lib/server/cron-auth";
import { createMailSender } from "@/lib/server/mail/create-mail-sender";
import { staffChangeDigestCopy } from "@/lib/server/mail/staff-change-digest";
import { getOrganizationDirectory } from "@/lib/server/organization/organization-directory-instance";
import { readPublicOrigin } from "@/lib/server/public-origin";
import { getKitchenChangeStore } from "@/lib/server/staff/kitchen-change-store-instance";
import type { StaffChangeDigestPorts } from "@/lib/server/staff/run-staff-change-digest";
import {
  runStaffChangeDigestForEveryManufacturer,
  type EveryManufacturerDigestOutcome,
} from "@/lib/server/staff/run-staff-change-digest-for-manufacturers";

// Talks to Postgres through the persistence package's driver; must not run on the Edge runtime.
export const runtime = "nodejs";
// Reads `request.headers` on every call and must never serve a cached/stale response.
export const dynamic = "force-dynamic";

const DIGEST_FAILED_STATUS = 503;

/** Grepped for in a platform log view, so it is one literal and not assembled. */
const DIGEST_LOG_LABEL = "[staff-change-digest]";

/**
 * The daily e-mail to the shop about kitchens a client changed after staff saw them, triggered by the cron declared in
 * `vercel.json`, once for every manufacturer the directory lists, each over its own store and with its own result. It
 * reads nothing from the request but the authorization header: the day, the instant, the organizations, the kitchens
 * and the address of the one recipient all come from the server, and the host is never asked. A failure in any
 * organization is `503` with stable codes, never a cause, and the other organizations still run; a day that lists no
 * manufacturer is `503` too.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!isAuthorizedCronRequest(request.headers)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const instant = new Date();
  const outcome = await runStaffChangeDigestForEveryManufacturer({
    directory: {
      listOrganizations: (filter) =>
        getOrganizationDirectory().listOrganizations(filter),
    },
    portsOf: (organization) => portsOfOrganization(organization, instant),
  });
  return answerOf(outcome);
}

/** One instant for every organization, so none of them can name a different day than the others. */
function portsOfOrganization(
  organization: OrganizationId,
  instant: Date,
): StaffChangeDigestPorts {
  return {
    organizationId: organization,
    openStore: () => getKitchenChangeStore(organization),
    now: () => instant,
    createSender: () => createMailSender(process.env),
    readPublicOrigin: () => readPublicOrigin(process.env),
    copy: () => staffChangeDigestCopy(organization),
  };
}

function answerOf(outcome: EveryManufacturerDigestOutcome): NextResponse {
  if (outcome.status === "done") return NextResponse.json(outcome);
  reportFailures(outcome);
  return NextResponse.json(outcome, { status: DIGEST_FAILED_STATUS });
}

/** One line for each organization that failed, or one for the day when there was none to run for. */
function reportFailures(outcome: EveryManufacturerDigestOutcome): void {
  if (outcome.errorCode !== undefined) {
    writeLine({ status: outcome.status, errorCode: outcome.errorCode });
  }
  for (const organization of outcome.organizations) {
    if (organization.status === "failed") writeLine(organization);
  }
}

/** A diagnostic that can fail must not replace what it reports, so a transport that throws is silent. */
function writeLine(line: object): void {
  try {
    console.error(DIGEST_LOG_LABEL, line);
  } catch {
    // Nothing is left to report a failed report with.
  }
}
