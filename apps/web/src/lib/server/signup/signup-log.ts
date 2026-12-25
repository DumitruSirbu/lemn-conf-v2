import type { AttemptFailureFact, AttemptStage } from "@lemnaria/persistence";

import { claimFirstLine } from "@/lib/server/organization/first-line-claim";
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

/** Which call of the store rejected: the read of a link, or the provisioning itself. */
export type ProvisioningOperation = "read-link" | "provision";

/** `readLink` or `provisionOrganization` rejected, so the visitor could not be told what happened. */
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
  | AvailabilityUnanswerableLine;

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
  const name: unknown = thrown instanceof Error ? thrown.name : typeof thrown;
  return typeof name === "string" && ERROR_TYPE_PATTERN.test(name)
    ? name
    : UNKNOWN_ERROR_TYPE;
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
