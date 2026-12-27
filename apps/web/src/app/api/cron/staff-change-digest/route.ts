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
// `DIGEST_ORGANIZATION_BUDGET_MS`), and an organization is started only while its budget and the margin remain of this,
// counted from the start of the invocation; the ones after that are named in the answer and not started. 300 is the
// default of every tier of the platform with Fluid compute, which is on unless the project turns it off: stated so that
// a change of either is seen.
export const maxDuration = 300;

const INVOCATION_BUDGET_MS = maxDuration * 1_000;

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
 * them to be mailed at is `unaddressed`, which is no failure. A failure in any organization, or an organization whose
 * job context was refused, is `503` with stable codes, never a cause, and the other organizations still run; a day that
 * lists no manufacturer is `503` too. Each organization's line is written as its outcome lands, so a night the platform
 * cuts short has still written what it had; an organization that the invocation had no room left to start is
 * `DIGEST_NOT_REACHED`.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const startedAtMs = Date.now();
  if (!isAuthorizedCronRequest(request.headers)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const instant = new Date();
  const refusals = refusedOrganizationsOfOneRun();
  const landing = organizationsAsTheyLand(refusals);
  const outcome = await runStaffChangeDigestForEveryManufacturer({
    directory: {
      listOrganizations: (filter) =>
        getOrganizationDirectory().listOrganizations(filter),
    },
    portsOf: (organization) =>
      portsOfOrganization(organization, instant, refusals),
    msLeft: () => INVOCATION_BUDGET_MS - (Date.now() - startedAtMs),
    onOutcome: landing.land,
  });
  return answerOf(outcome, landing.landed);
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
 * context at any step latches every later step of that organization. The organizations whose job transaction did not
 * read back their id are noted as their store or their words are used. Kept in this call and never in the module: the
 * next day's organizations are listed afresh. The run's own outcome names a step's code and never why it failed, so the
 * route is where this cause is still known.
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

/**
 * The organizations' answers, kept as each one lands with the cause its job refused it for at that moment, and its line
 * written then. The answer is built from these and not from the refusals at the end: a run that went over its budget
 * goes on in the background and may still note a refusal, and the line and the answer would then say different things.
 */
function organizationsAsTheyLand(refusals: RunOfOrganizations): {
  readonly landed: OrganizationAnswer[];
  readonly land: (outcome: OrganizationDigestOutcome) => void;
} {
  const landed: OrganizationAnswer[] = [];
  return {
    landed,
    land: (outcome) => {
      const failureCause = refusals.organizations().get(outcome.organizationId);
      const answer =
        failureCause === undefined ? outcome : { ...outcome, failureCause };
      landed.push(answer);
      reportOrganizationLine(answer);
    },
  };
}

/** `failed` when the run says so, and also when any organization's job refused its context, whatever its own status. */
function nightStatusOf(
  runStatus: EveryManufacturerDigestOutcome["status"],
  organizations: readonly OrganizationAnswer[],
): AnsweredOutcome["status"] {
  const hasRefusedContext = organizations.some(
    ({ failureCause }) => failureCause !== undefined,
  );
  return runStatus === "failed" || hasRefusedContext ? "failed" : "done";
}

function answerOf(
  outcome: EveryManufacturerDigestOutcome,
  organizations: readonly OrganizationAnswer[],
): NextResponse {
  const answered: AnsweredOutcome = {
    ...outcome,
    status: nightStatusOf(outcome.status, organizations),
    organizations,
  };
  reportRunLine(answered);
  if (answered.status === "done") return NextResponse.json(answered);
  return NextResponse.json(answered, { status: DIGEST_FAILED_STATUS });
}

/** The run's own line, written when no manufacturer could be run for: it belongs to no organization, so it carries
 *  `UNRESOLVED_ORGANIZATION`, as the backup jobs' listing lines do. */
interface DigestRunLine extends LineOrganization, DirectoryFailureFields {
  readonly status: AnsweredOutcome["status"];
  readonly errorCode: DigestOrganizationsFailureCode;
}

type DigestLine = DigestRunLine | OrganizationAnswer;

/** The day's line, when there was no manufacturer to run for. */
function reportRunLine(outcome: AnsweredOutcome): void {
  if (outcome.errorCode === undefined) return;
  writeLine({
    organizationId: UNRESOLVED_ORGANIZATION,
    status: outcome.status,
    errorCode: outcome.errorCode,
    ...presentDirectoryFailureFields(outcome),
  });
}

/**
 * One line for an organization that failed, that was not mailed at all (that is no failure, and a `done` night writes
 * it too, so a shop that never gets its digest can be found), or whose job refused its context. A line is the
 * organization's id and the code or reason, never an address, a host or a name.
 */
function reportOrganizationLine(organization: OrganizationAnswer): void {
  if (
    organization.status === "failed" ||
    organization.status === "unaddressed" ||
    organization.failureCause !== undefined
  ) {
    writeLine(organization);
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
