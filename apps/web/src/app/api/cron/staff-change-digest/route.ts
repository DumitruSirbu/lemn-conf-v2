import {
  jobFailureCauseOf,
  NeonKitchenChangeStore,
  NeonOrganizationSettingsStore,
  openJobScopedExecutor,
} from "@lemnaria/persistence";
import type {
  JobFailureCause,
  KitchenChangeStore,
  NeonStatement,
  OrganizationId,
  OrganizationSettingsStore,
  ScopedExecutor,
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
import type { MailIdentityOutcome } from "@/lib/server/organization/organization-mail-identity";
import {
  isWordingTimeout,
  loadJobMailMessages,
} from "@/lib/server/translations/effective-messages";
import { readDigestMailIdentity } from "@/lib/server/staff/staff-change-digest-identity";
import type {
  DigestWordsRequest,
  StaffChangeDigestPorts,
} from "@/lib/server/staff/run-staff-change-digest";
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
// Seconds, as a literal because Next reads it from the source. A run is bounded per organization (45 s each,
// `DIGEST_ORGANIZATION_BUDGET_MS`), so the night's manufacturers that fit are about this over 45 s. 300 is the default of
// every plan with Fluid compute, which is on unless the project turns it off: stated so that a change of either is seen.
export const maxDuration = 300;

const DIGEST_FAILED_STATUS = 503;

const WORDING_TIMEOUT = "wording-timeout";

/** Why an organization's digest failed beyond the step's own code: a closed list, never an exception's message. The job
 *  refused its context, or its words' read did not answer within `JOB_WORDS_READ_DEADLINE_MS`. */
type DigestFailureCause = JobFailureCause | typeof WORDING_TIMEOUT;

/** Grepped for in a platform log view, so it is one literal and not assembled. */
const DIGEST_LOG_LABEL = "[staff-change-digest]";

/**
 * The daily e-mail to the shop about kitchens a client changed after staff saw them, triggered by the cron declared in
 * `vercel.json`, once for every manufacturer the directory lists, each over its own store and with its own result. It
 * reads nothing from the request but the authorization header: the day, the instant, the organizations and the kitchens
 * come from the server, and the host is never asked. Each organization is mailed from its own row (its address, its
 * origin, its language and its name), read over its own job executor before its day is claimed; one that has none of
 * them to be mailed at is `unaddressed`, which is no failure. A failure in any organization is `503` with stable codes,
 * never a cause, and the other organizations still run; a day that lists no manufacturer is `503` too.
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
      portsOfOrganization(organization, instant, refusals),
  });
  return answerOf(namingRefusals(outcome, refusals.organizations()));
}

/** What one run holds of its organizations: their executors, and which of them refused the job's context. */
interface RunOfOrganizations {
  readonly watchedStoreOf: (organization: OrganizationId) => KitchenChangeStore;
  readonly identityOf: (
    organization: OrganizationId,
  ) => Promise<MailIdentityOutcome>;
  readonly wordsOf: (
    organization: OrganizationId,
    request: DigestWordsRequest,
  ) => ReturnType<typeof staffChangeDigestCopy>;
  readonly organizations: () => ReadonlyMap<OrganizationId, DigestFailureCause>;
}

/**
 * One job executor for each organization, shared by its kitchen-change store and its words' reads, so a refusal of the
 * context at any step latches every later step of that organization. The organizations whose job transaction did not read
 * back their id are noted as their store or their words are used. Kept in this call and never in the module: the next
 * day's organizations are listed afresh. The run's own outcome names a step's code and never why it failed, so the route
 * is where this cause is still known.
 */
function refusedOrganizationsOfOneRun(): RunOfOrganizations {
  const refused = new Map<OrganizationId, DigestFailureCause>();
  const executors = new Map<OrganizationId, ScopedExecutor<NeonStatement>>();
  const executorOf = (organization: OrganizationId) => {
    const held = executors.get(organization);
    if (held !== undefined) return held;
    const opened = openJobScopedExecutor(organization);
    executors.set(organization, opened);
    return opened;
  };
  const noteRefused =
    (organization: OrganizationId) => (cause: DigestFailureCause) => {
      if (!refused.has(organization)) refused.set(organization, cause);
    };
  return {
    watchedStoreOf: (organization) =>
      watched(
        new NeonKitchenChangeStore(executorOf(organization)),
        noteRefused(organization),
      ),
    identityOf: (organization) =>
      readDigestMailIdentity({
        organization,
        openSettingsStore: () =>
          watchedSettingsOf(
            new NeonOrganizationSettingsStore(executorOf(organization)),
            noteRefused(organization),
          ),
        environment: process.env,
      }),
    wordsOf: (organization, { locale, displayName }) =>
      noteRefusal(
        staffChangeDigestCopy(
          organization,
          locale,
          (overlayOrganization, wordsLocale) =>
            loadJobMailMessages({
              overlayOrganization,
              locale: wordsLocale,
              displayName,
              executor: executorOf(organization),
            }),
        ),
        noteRefused(organization),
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
  noteRefused: (cause: DigestFailureCause) => void,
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

/** The organization's settings, with a refusal of the job's context noted before the failure goes on to the read. */
function watchedSettingsOf(
  store: OrganizationSettingsStore,
  noteRefused: (cause: DigestFailureCause) => void,
): OrganizationSettingsStore {
  return { read: () => noteRefusal(store.read(), noteRefused) };
}

async function noteRefusal<Answer>(
  call: Promise<Answer>,
  noteRefused: (cause: DigestFailureCause) => void,
): Promise<Answer> {
  try {
    return await call;
  } catch (failure) {
    const cause = failureCauseOf(failure);
    if (cause !== undefined) noteRefused(cause);
    throw failure;
  }
}

function failureCauseOf(failure: unknown): DigestFailureCause | undefined {
  if (isWordingTimeout(failure)) return WORDING_TIMEOUT;
  return jobFailureCauseOf(failure);
}

/** One instant for every organization, so none of them can name a different day than the others. */
function portsOfOrganization(
  organization: OrganizationId,
  instant: Date,
  run: RunOfOrganizations,
): StaffChangeDigestPorts {
  return {
    organizationId: organization,
    openStore: () => run.watchedStoreOf(organization),
    now: () => instant,
    clockMs: () => Date.now(),
    readIdentity: () => run.identityOf(organization),
    createSender: (addressing) => createMailSender(process.env, addressing),
    copy: (request) => run.wordsOf(organization, request),
  };
}

/** What the answer and the failure lines say of an organization the job refused: the cause, beside its own code. */
type OrganizationAnswer = OrganizationDigestOutcome & {
  readonly failureCause?: DigestFailureCause;
};

interface AnsweredOutcome extends DirectoryFailureFields {
  readonly status: EveryManufacturerDigestOutcome["status"];
  readonly errorCode?: EveryManufacturerDigestOutcome["errorCode"];
  readonly organizations: readonly OrganizationAnswer[];
}

function namingRefusals(
  outcome: EveryManufacturerDigestOutcome,
  refused: ReadonlyMap<OrganizationId, DigestFailureCause>,
): AnsweredOutcome {
  return {
    ...outcome,
    organizations: outcome.organizations.map((organization) => {
      const failureCause = refused.get(organization.organizationId);
      return failureCause === undefined
        ? organization
        : { ...organization, failureCause };
    }),
  };
}

function answerOf(outcome: AnsweredOutcome): NextResponse {
  reportLines(outcome);
  if (outcome.status === "done") return NextResponse.json(outcome);
  return NextResponse.json(outcome, { status: DIGEST_FAILED_STATUS });
}

/** The run's own line, written when no manufacturer could be run for: it belongs to no organization, so it carries
 *  `UNRESOLVED_ORGANIZATION`, as the backup jobs' listing lines do. */
interface DigestRunLine extends LineOrganization, DirectoryFailureFields {
  readonly status: AnsweredOutcome["status"];
  readonly errorCode: DigestOrganizationsFailureCode;
}

type DigestLine = DigestRunLine | OrganizationAnswer;

/**
 * One line for each organization that failed, one for each that was not mailed at all (that is no failure, and a `done`
 * night writes it too, so a shop that never gets its digest can be found), or one for the day when there was none to run
 * for. A line is the organization's id and the code or reason, never an address, a host or a name.
 */
function reportLines(outcome: AnsweredOutcome): void {
  if (outcome.errorCode !== undefined) {
    writeLine({
      organizationId: UNRESOLVED_ORGANIZATION,
      status: outcome.status,
      errorCode: outcome.errorCode,
      ...presentDirectoryFailureFields(outcome),
    });
  }
  for (const organization of outcome.organizations) {
    if (
      organization.status === "failed" ||
      organization.status === "unaddressed"
    ) {
      writeLine(organization);
    }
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
