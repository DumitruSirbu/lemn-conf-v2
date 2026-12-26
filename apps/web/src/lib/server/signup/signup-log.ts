import type { AttemptFailureFact, AttemptStage } from "@lemnaria/persistence";

import { claimFirstLine } from "@/lib/server/organization/first-line-claim";
import { isSqlState } from "@/lib/server/signup/sql-state";
import type {
  AvailabilityQuestion,
  QuestionFailure,
} from "@/lib/server/organization/signup-availability";
import type { UnavailableCause } from "@/lib/server/rate-limit/enforce-rate-limit";
import type { PlatformCeilingPurpose } from "@/lib/server/rate-limit/limit-policy";

/** Grepped for in a platform log view, so it is one literal and not assembled. */
export const SIGNUP_LOG_LABEL = "[signup]";

/** The prune's one line: the night could not remove the sign-up table's expired rows. `removedAtLeast` is a count. */
export interface SignUpPruneFailedLine {
  readonly event: "signup-prune-failed";
  readonly removedAtLeast: number;
}

/** An attempt to make an organization failed and the visitor was told "try again", or its settlement rejected: where
 *  it stopped, the error's type name and its SQLSTATE, and nothing of the error. */
export interface ProvisioningAttemptFailedLine {
  readonly event: "provisioning-attempt-failed";
  readonly stage: AttemptStage;
  readonly errorType: string;
  readonly sqlState: string | undefined;
}

/** Which step of a confirmation failed: the read of a link, the hash of the password, the provisioning itself, or any
 *  failure no step named: the guards, the network's ceiling, the breach check, or an answer that could not be made. */
export type ProvisioningOperation =
  | "read-link"
  | "hash"
  | "provision"
  | "other";

/** A step of a confirmation failed (`readLink` or `provisionOrganization` rejected, or the password could not be
 *  hashed), so the visitor could not be told what happened. */
export interface ProvisioningUnsettledLine {
  readonly event: "provisioning-unsettled";
  readonly operation: ProvisioningOperation;
  readonly errorType: string;
}

/** A live link for the platform's own host reached provisioning, which the hold should have refused. No field: there is
 *  nothing of the link to leak. */
export interface PlatformHostLinkReachedProvisioningLine {
  readonly event: "platform-host-link-reached-provisioning";
}

/**
 * What a malformed or mismatched setting is called in a line. The three host variables are named as they are. The
 * connection variables are named as a pair, since a mismatch is a fact about both, and the provisioning variable's own
 * name may not be written in this app: a census of the persistence package lets only its opener name it.
 */
export type SurfaceVariable =
  | "TRUSTED_HOST_SOURCE"
  | "PLATFORM_SIGNUP_HOST"
  | "TENANT_APEX"
  | "PROVISIONING_DATABASE_URL and DATABASE_URL";

/** The sign-up surface is configured but malformed, or the two database variables do not name one database. */
export interface SurfaceMisconfiguredLine {
  readonly event: "surface-misconfigured";
  readonly variable: SurfaceVariable;
}

/** A sign-up ceiling that could not be judged, so the request was answered `503`: which ceiling and why, both closed. */
export interface SignUpCeilingUnavailableLine {
  readonly event: "signup-ceiling-unavailable";
  readonly purpose: PlatformCeilingPurpose;
  readonly cause: UnavailableCause;
}

/** The availability answer was `unanswerable`: which question failed, and the error's clamped type name or `late` for a
 *  question that did not answer in time. */
export interface AvailabilityUnanswerableLine {
  readonly event: "availability-unanswerable";
  readonly question: AvailabilityQuestion;
  readonly errorType: string;
}

/** Why a verification mail did not go out, a closed word and never a message: no sender could be made, the mail could
 *  not be built, it could not be queued after the response, or the send was refused or failed. */
export type VerificationMailFailure =
  | "no-sender"
  | "not-built"
  | "not-queued"
  | "send-failed";

/** The submit's mail did not go out. The visitor was told "check your inbox" (or, for the first two, that the service is
 *  unavailable): the line is how an operator learns of it. */
export interface VerificationMailNotSentLine {
  readonly event: "verification-mail-not-sent";
  readonly reason: VerificationMailFailure;
}

/** A name was held and the answer to the hold never arrived, so the row may or may not be stored. The visitor is told
 *  "check your inbox" and the mail is sent (plan D17). No field: nothing of the row is the line's to carry. */
export interface HoldReplyLostLine {
  readonly event: "hold-reply-lost";
}

/** The platform's share of sign-up mails for the day is spent, so every sign-up is answered `503` until it renews. */
export interface PlatformCeilingReachedLine {
  readonly event: "signup-platform-ceiling-reached";
}

/** Where a submission's `503` of ours came from: the hold of the name, or any other step past the guards. */
export type SubmissionStage = "hold" | "other";

/**
 * The submit route met a failure of ours past its guards and answered `503`: where it stopped, the error's type name
 * and its SQLSTATE when it has one by its shape (`null` otherwise). Never a message, a constraint name or a value.
 */
export interface SubmissionFailedLine {
  readonly event: "submission-failed";
  readonly stage: SubmissionStage;
  readonly errorType: string;
  readonly sqlState: string | null;
}

/**
 * Every line written about the platform's sign-up, a closed set so that nothing a visitor typed or the process derived
 * can be written: no address, slug, company name, token, host or error text, only an event, a closed word, a type name
 * or a count. Each new line is a new member, which the writer must then be taught.
 */
export type SignUpLine =
  | SignUpPruneFailedLine
  | ProvisioningAttemptFailedLine
  | ProvisioningUnsettledLine
  | PlatformHostLinkReachedProvisioningLine
  | SurfaceMisconfiguredLine
  | SignUpCeilingUnavailableLine
  | AvailabilityUnanswerableLine
  | VerificationMailNotSentLine
  | HoldReplyLostLine
  | SubmissionFailedLine
  | PlatformCeilingReachedLine;

/**
 * Writes a sign-up line, field by field, so a value that a cast smuggled onto the object is never written. These lines
 * belong to no organization, so they have a writer of their own. A transport that throws is silent, as a diagnostic must
 * not replace what it reports; so is a line that cannot be read, which is then not written at all.
 */
export function writeSignUpLine(line: SignUpLine): void {
  quietly(() => {
    console.error(SIGNUP_LOG_LABEL, fieldsOf(line));
  });
}

/** Names the one scope of the lines below: they are about the platform, whichever visitor caused them. */
const PLATFORM_SCOPE = "the platform";
const announcedCeilingFailures = new Set<string>();
const announcedAvailabilityFailures = new Set<string>();
const announcedSubmissionFailures = new Set<string>();
const announcedUnsettledFailures = new Set<string>();

/**
 * Writes that a sign-up ceiling could not be judged, once for the process and for each ceiling and cause, so that
 * traffic cannot flood the log with what an outage already said. Never throws.
 */
export function reportCeilingUnavailable(
  purpose: PlatformCeilingPurpose,
  cause: UnavailableCause,
): void {
  quietly(() => {
    const key = `${purpose}/${cause}`;
    if (claimFirstLine(announcedCeilingFailures, PLATFORM_SCOPE, key)) {
      writeSignUpLine({ event: "signup-ceiling-unavailable", purpose, cause });
    }
  });
}

const PLATFORM_CEILING_REACHED_KEY = "signup-submit-by-platform/reached";

/**
 * Writes that the platform's share of sign-up mails is spent, once for the process, so that the operator knows why every
 * sign-up is answered `503`. It shares the set of the ceilings' faults under a key no cause can take. Never throws.
 */
export function reportPlatformCeilingReached(): void {
  quietly(() => {
    if (
      claimFirstLine(
        announcedCeilingFailures,
        PLATFORM_SCOPE,
        PLATFORM_CEILING_REACHED_KEY,
      )
    ) {
      writeSignUpLine({ event: "signup-platform-ceiling-reached" });
    }
  });
}

/**
 * Writes why an availability answer was `unanswerable`, once for the process and for each question and error type. The
 * error's message is never read: only its type name, clamped to a short identifier. Never throws.
 */
export function reportAvailabilityUnanswerable(failure: QuestionFailure): void {
  quietly(() => {
    const errorType =
      failure.kind === "late" ? LATE : clampedErrorTypeOf(failure.thrown);
    const key = `${failure.question}/${errorType}`;
    if (claimFirstLine(announcedAvailabilityFailures, PLATFORM_SCOPE, key)) {
      writeSignUpLine({
        event: "availability-unanswerable",
        question: failure.question,
        errorType,
      });
    }
  });
}

const LATE = "late";
const ERROR_TYPE_PATTERN = /^[A-Za-z][A-Za-z0-9]{0,63}$/;
const UNKNOWN_ERROR_TYPE = "UnknownError";

/** The type name of what was thrown, or `UnknownError`: the name is free text on an error a dependency made, and a
 *  line must not carry text a stranger could choose. The same rule as the backup stages' error names. */
function clampedErrorTypeOf(thrown: unknown): string {
  return clampedTypeName(thrown instanceof Error ? thrown.name : typeof thrown);
}

function clampedTypeName(name: unknown): string {
  return typeof name === "string" && ERROR_TYPE_PATTERN.test(name)
    ? name
    : UNKNOWN_ERROR_TYPE;
}

/**
 * Writes why the submit route answered `503`, once for the process and for each stage, type name and SQLSTATE, so that
 * traffic cannot flood the log with what an outage already said. A store's error keeps only a reduced cause (a type name
 * and a code), which is read in place of the error's own name; nothing else of it is read, so a message, a constraint
 * name or a value never reaches the line. Never throws.
 */
export function reportSubmissionFailure(
  stage: SubmissionStage,
  failure: unknown,
): void {
  quietly(() => {
    const { errorType, sqlState } = reducedFactsOf(failure);
    const key = `${stage}/${errorType}/${sqlState ?? "none"}`;
    if (claimFirstLine(announcedSubmissionFailures, PLATFORM_SCOPE, key)) {
      writeSignUpLine({
        event: "submission-failed",
        stage,
        errorType,
        sqlState,
      });
    }
  });
}

/**
 * Writes which step of a confirmation failed, once for the process and for each step and type name, so that traffic
 * cannot flood the log with what an outage already said. Only the failure's type name is kept, from the store's reduced
 * cause when it has one; a message, a code or a value is never read into the line. Never throws.
 */
export function reportProvisioningUnsettled(
  operation: ProvisioningOperation,
  failure: unknown,
): void {
  quietly(() => {
    const { errorType } = reducedFactsOf(failure);
    const key = `${operation}/${errorType}`;
    if (claimFirstLine(announcedUnsettledFailures, PLATFORM_SCOPE, key)) {
      writeSignUpLine({
        event: "provisioning-unsettled",
        operation,
        errorType,
      });
    }
  });
}

function reducedFactsOf(failure: unknown): {
  errorType: string;
  sqlState: string | null;
} {
  const cause = failure instanceof Error ? failure.cause : undefined;
  const source = isObject(cause) ? cause : failure;
  const name = isObject(source) ? source.name : undefined;
  const code = isObject(source) ? source.code : undefined;
  return {
    errorType:
      typeof name === "string"
        ? clampedTypeName(name)
        : clampedErrorTypeOf(failure),
    sqlState: isSqlState(code) ? code : null,
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** The store's hook for a failed attempt: it never throws, whatever it is handed or the transport does. */
export function writeProvisioningAttemptFailure(
  fact: AttemptFailureFact,
): void {
  quietly(() => {
    writeSignUpLine({
      event: "provisioning-attempt-failed",
      stage: fact.stage,
      errorType: fact.errorType,
      sqlState: fact.sqlState,
    });
  });
}

/** The store's hook for a platform-host link that reached provisioning: it never throws. */
export function writePlatformHostLinkReachedProvisioning(): void {
  writeSignUpLine({ event: "platform-host-link-reached-provisioning" });
}

function fieldsOf(line: SignUpLine): Record<string, unknown> {
  switch (line.event) {
    case "signup-prune-failed":
      return { event: line.event, removedAtLeast: line.removedAtLeast };
    case "provisioning-attempt-failed":
      return {
        event: line.event,
        stage: line.stage,
        errorType: line.errorType,
        sqlState: line.sqlState,
      };
    case "provisioning-unsettled":
      return {
        event: line.event,
        operation: line.operation,
        errorType: line.errorType,
      };
    case "platform-host-link-reached-provisioning":
      return { event: line.event };
    case "surface-misconfigured":
      return { event: line.event, variable: line.variable };
    case "signup-ceiling-unavailable":
      return { event: line.event, purpose: line.purpose, cause: line.cause };
    case "availability-unanswerable":
      return {
        event: line.event,
        question: line.question,
        errorType: line.errorType,
      };
    case "verification-mail-not-sent":
      return { event: line.event, reason: line.reason };
    case "hold-reply-lost":
      return { event: line.event };
    case "signup-platform-ceiling-reached":
      return { event: line.event };
    case "submission-failed":
      return {
        event: line.event,
        stage: line.stage,
        errorType: line.errorType,
        sqlState: line.sqlState,
      };
    default:
      return unreadable(line);
  }
}

/** A line of no member's shape has no fields to copy, so it is not written (the writer's `quietly` drops the throw). */
function unreadable(line: never): never {
  throw new TypeError(
    `A sign-up line of an unknown event is not written: ${typeof line}.`,
  );
}

function quietly(write: () => void): void {
  try {
    write();
  } catch {
    // Nothing is left to report a failed report with.
  }
}
