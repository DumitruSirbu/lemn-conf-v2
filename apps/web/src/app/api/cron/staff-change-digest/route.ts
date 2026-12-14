import {
  jobFailureCauseOf,
  NeonKitchenChangeStore,
  openJobScopedExecutor,
} from "@lemnaria/persistence";
import type {
  JobFailureCause,
  KitchenChangeStore,
  OrganizationId,
} from "@lemnaria/persistence";
import { NextResponse, type NextRequest } from "next/server";

import { isAuthorizedCronRequest } from "@/lib/server/cron-auth";
import { createMailSender } from "@/lib/server/mail/create-mail-sender";
import { staffChangeDigestCopy } from "@/lib/server/mail/staff-change-digest";
import type { DirectoryFailureFields } from "@/lib/server/organization/directory-failure-fields";
import { presentDirectoryFailureFields } from "@/lib/server/organization/directory-failure-fields";
import { UNRESOLVED_ORGANIZATION } from "@/lib/server/organization/log-organization";
import type { LineOrganization } from "@/lib/server/organization/log-organization";
import { getOrganizationDirectory } from "@/lib/server/organization/organization-directory-instance";
import { loadEffectiveMessagesOverJobExecutor } from "@/lib/server/translations/effective-messages";
import { readPublicOrigin } from "@/lib/server/public-origin";
import type { StaffChangeDigestPorts } from "@/lib/server/staff/run-staff-change-digest";
import {
  runStaffChangeDigestForEveryManufacturer,
  type DigestOrganizationsFailureCode,
  type EveryManufacturerDigestOutcome,
  type OrganizationDigestOutcome,
} from "@/lib/server/staff/run-staff-change-digest-for-manufacturers";

// Talks to Postgres through the persistence package's driver; must not run on the Edge runtime.
export const runtime = "nodejs";
// Reads `request.headers` on every call and must never serve a cached/stale response.
export const dynamic = "force-dynamic";

const DIGEST_FAILED_STATUS = 503;

const CONTEXT_MISMATCH: JobFailureCause = "context-mismatch";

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
  const refusals = refusedOrganizationsOfOneRun();
  const outcome = await runStaffChangeDigestForEveryManufacturer({
    directory: {
      listOrganizations: (filter) =>
        getOrganizationDirectory().listOrganizations(filter),
    },
    portsOf: (organization) =>
      portsOfOrganization(organization, instant, refusals.watchedStoreOf),
  });
  return answerOf(namingRefusals(outcome, refusals.organizations()));
}

/**
 * The organizations whose job transaction did not read back their id, noted as their store is used. Kept in this call
 * and never in the module: the next day's organizations are listed afresh. The run's own outcome names a step's code
 * and never why it failed, so the route is where this cause is still known.
 */
function refusedOrganizationsOfOneRun(): {
  readonly watchedStoreOf: (organization: OrganizationId) => KitchenChangeStore;
  readonly organizations: () => ReadonlySet<OrganizationId>;
} {
  const refused = new Set<OrganizationId>();
  return {
    watchedStoreOf: (organization) =>
      watched(
        new NeonKitchenChangeStore(openJobScopedExecutor(organization)),
        () => refused.add(organization),
      ),
    organizations: () => refused,
  };
}

/** The digest lists and claims through the store and never marks a kitchen seen, so the store it is handed refuses to. */
class DigestMarkedAKitchenSeenError extends Error {
  constructor() {
    super("The staff-change digest never marks a kitchen seen.");
    this.name = "DigestMarkedAKitchenSeenError";
  }
}

/** The store, with each call's refusal of the job's context noted before the failure goes on to the run. */
function watched(
  store: KitchenChangeStore,
  noteRefused: () => void,
): KitchenChangeStore {
  return {
    markSeen: () => Promise.reject(new DigestMarkedAKitchenSeenError()),
    claimDigestDay: (dayKey) =>
      noteRefusal(store.claimDigestDay(dayKey), noteRefused),
    listDigestEligible: (now) =>
      noteRefusal(store.listDigestEligible(now), noteRefused),
    recordDigested: (roundId, entries) =>
      noteRefusal(store.recordDigested(roundId, entries), noteRefused),
  };
}

async function noteRefusal<Answer>(
  call: Promise<Answer>,
  noteRefused: () => void,
): Promise<Answer> {
  try {
    return await call;
  } catch (failure) {
    if (jobFailureCauseOf(failure) !== undefined) noteRefused();
    throw failure;
  }
}

/** One instant for every organization, so none of them can name a different day than the others. */
function portsOfOrganization(
  organization: OrganizationId,
  instant: Date,
  storeOf: (organization: OrganizationId) => KitchenChangeStore,
): StaffChangeDigestPorts {
  return {
    organizationId: organization,
    openStore: () => storeOf(organization),
    now: () => instant,
    createSender: () => createMailSender(process.env),
    readPublicOrigin: () => readPublicOrigin(process.env),
    copy: () =>
      staffChangeDigestCopy(organization, loadEffectiveMessagesOverJobExecutor),
  };
}

/** What the answer and the failure lines say of an organization the job refused: the cause, beside its own code. */
type OrganizationAnswer = OrganizationDigestOutcome & {
  readonly failureCause?: JobFailureCause;
};

interface AnsweredOutcome extends DirectoryFailureFields {
  readonly status: EveryManufacturerDigestOutcome["status"];
  readonly errorCode?: EveryManufacturerDigestOutcome["errorCode"];
  readonly organizations: readonly OrganizationAnswer[];
}

function namingRefusals(
  outcome: EveryManufacturerDigestOutcome,
  refused: ReadonlySet<OrganizationId>,
): AnsweredOutcome {
  return {
    ...outcome,
    organizations: outcome.organizations.map((organization) =>
      refused.has(organization.organizationId)
        ? { ...organization, failureCause: CONTEXT_MISMATCH }
        : organization,
    ),
  };
}

function answerOf(outcome: AnsweredOutcome): NextResponse {
  if (outcome.status === "done") return NextResponse.json(outcome);
  reportFailures(outcome);
  return NextResponse.json(outcome, { status: DIGEST_FAILED_STATUS });
}

/** The run's own line, written when no manufacturer could be run for: it belongs to no organization, so it carries
 *  `UNRESOLVED_ORGANIZATION`, as the backup jobs' listing lines do. */
interface DigestRunLine extends LineOrganization, DirectoryFailureFields {
  readonly status: AnsweredOutcome["status"];
  readonly errorCode: DigestOrganizationsFailureCode;
}

type DigestLine = DigestRunLine | OrganizationAnswer;

/** One line for each organization that failed, or one for the day when there was none to run for. */
function reportFailures(outcome: AnsweredOutcome): void {
  if (outcome.errorCode !== undefined) {
    writeLine({
      organizationId: UNRESOLVED_ORGANIZATION,
      status: outcome.status,
      errorCode: outcome.errorCode,
      ...presentDirectoryFailureFields(outcome),
    });
  }
  for (const organization of outcome.organizations) {
    if (organization.status === "failed") writeLine(organization);
  }
}

/** A diagnostic that can fail must not replace what it reports, so a transport that throws is silent. */
function writeLine(line: DigestLine): void {
  try {
    console.error(DIGEST_LOG_LABEL, line);
  } catch {
    // Nothing is left to report a failed report with.
  }
}
