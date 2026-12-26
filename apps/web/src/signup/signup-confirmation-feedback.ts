import { rateLimitNoticeOf, waitFrom } from "@/account/account-answer";
import type { AccountFieldIssue, AccountRateLimitNotice } from "@/i18n/content";

import {
  OUTCOME_WORDS,
  STATUS_WORDS,
  type LinkSummary,
} from "./signup-confirmation-answer";
import { followableLoginUrl } from "./signup-login-address";
import { GAVE_UP_STATUS, memberOf, wordOf, type Answer } from "./signup-wire";

// What the confirmation page makes of an answer, and which answers leave the outcome unknown. No React here, so every
// decision is a plain function a test calls.

export { followableLoginUrl };

const OK_STATUS = 200;
const INVALID_INPUT_STATUS = 400;
const CONFLICT_STATUS = 409;
const RATE_LIMITED_STATUS = 429;
const UNAVAILABLE_STATUS = 503;
const FIRST_SERVER_ERROR_STATUS = 500;

/** How long the page waits for the read: above the route's worst case (the network's ceiling 3 s and the link's read
 *  5 s). Provisional. */
export const READ_TIMEOUT_MS = 15_000;

/** How long the page waits for the confirmation: above the route's `maxDuration` of 30 s, so a request that is merely
 *  slow is never abandoned. Provisional. */
export const CONFIRM_TIMEOUT_MS = 35_000;

/** What stays beside the form after an answer that left the link usable: the person mends it or presses again. */
export type Feedback =
  | { readonly kind: "none" }
  | { readonly kind: "password-refused"; readonly issue: AccountFieldIssue }
  | { readonly kind: "consent-not-given" }
  | { readonly kind: "terms-changed" }
  | { readonly kind: "rate-limited"; readonly notice: AccountRateLimitNotice }
  | { readonly kind: "unavailable" }
  | { readonly kind: "unanswered" }
  | { readonly kind: "request-failed" }
  | { readonly kind: "try-again" };

export const NO_FEEDBACK: Feedback = { kind: "none" };

/** What ends the page: the link is no longer good, its address went to someone else, or nobody can say what happened. */
export type Ending = "link-expired" | "address-taken" | "unsettled";

/** What an answer comes to. `go-to-login` carries an address already checked. */
export type Resolution =
  | { readonly kind: "ready"; readonly summary: LinkSummary }
  | { readonly kind: "go-to-login"; readonly loginUrl: string }
  | { readonly kind: "ended"; readonly ending: Ending }
  | { readonly kind: "feedback"; readonly feedback: Feedback };

/** What the page knows that an answer is read against. */
export interface AnswerContext {
  /** The apex every login address is under: an address anywhere else is never followed. */
  readonly tenantApex: string;
  /** A confirmation was sent and answered `try-again`: the first batch may still commit, so "nothing changed" is false. */
  readonly hasAttempted: boolean;
  readonly nowMs: number;
}

const UNSETTLED: Resolution = { kind: "ended", ending: "unsettled" };
const LINK_EXPIRED: Resolution = { kind: "ended", ending: "link-expired" };
const ADDRESS_TAKEN: Resolution = { kind: "ended", ending: "address-taken" };
const REQUEST_FAILED: Resolution = {
  kind: "feedback",
  feedback: { kind: "request-failed" },
};

/**
 * What the read of the link says. A read changes nothing, so every answer it cannot place is a failed request the person
 * may repeat, never an end; only a login address that cannot be followed is told as unsettled, since an organization
 * exists behind it. A read given up on is not "no answer": the connection is not known to be down.
 */
export function resolutionOfRead(
  answer: Answer | undefined,
  context: AnswerContext,
): Resolution {
  if (answer === undefined) {
    return { kind: "feedback", feedback: { kind: "unanswered" } };
  }
  if (answer.status === GAVE_UP_STATUS) return REQUEST_FAILED;
  if (answer.status === OK_STATUS) {
    return resolutionOfOutcome(answer.body, context) ?? REQUEST_FAILED;
  }
  return resolutionOfRefusal(answer, context) ?? REQUEST_FAILED;
}

/**
 * What the confirmation's answer says. Only an exact `503` `unavailable` says nothing was tried, and not even that after
 * a `try-again`. A request that got no answer, was given up on, or was answered by a server error nobody explains may have
 * committed, so it ends in `unsettled`, never in a message that says nothing was made.
 */
export function resolutionOfConfirmation(
  answer: Answer | undefined,
  context: AnswerContext,
): Resolution {
  if (answer === undefined || answer.status === GAVE_UP_STATUS)
    return UNSETTLED;
  if (answer.status === OK_STATUS)
    return resolutionOfConfirmedOutcome(answer.body, context);
  if (isUnsettledWord(answer)) return UNSETTLED;
  if (
    answer.status === UNAVAILABLE_STATUS &&
    wordOf(answer.body) === STATUS_WORDS.unavailable
  ) {
    return context.hasAttempted
      ? UNSETTLED
      : { kind: "feedback", feedback: { kind: "unavailable" } };
  }
  if (answer.status >= FIRST_SERVER_ERROR_STATUS) return UNSETTLED;
  return resolutionOfRefusal(answer, context) ?? REQUEST_FAILED;
}

/** A confirmation never answers `ready`: that word is the read's, so it is as unreadable as a word nobody knows. */
function resolutionOfConfirmedOutcome(
  body: unknown,
  context: AnswerContext,
): Resolution {
  const resolution = resolutionOfOutcome(body, context);
  return resolution === undefined || resolution.kind === "ready"
    ? UNSETTLED
    : resolution;
}

function isUnsettledWord(answer: Answer): boolean {
  return (
    answer.status === UNAVAILABLE_STATUS &&
    wordOf(answer.body) === STATUS_WORDS.unsettled
  );
}

/** A `200`: the link's state, in the words of the answer. Anything else is not one of ours. */
function resolutionOfOutcome(
  body: unknown,
  context: AnswerContext,
): Resolution | undefined {
  switch (memberOf(body, "outcome")) {
    case OUTCOME_WORDS.ready:
      return summaryOf(body);
    case OUTCOME_WORDS.goToLogin:
      return loginOf(body, context);
    case OUTCOME_WORDS.addressTaken:
      return ADDRESS_TAKEN;
    case OUTCOME_WORDS.linkExpired:
      return LINK_EXPIRED;
    case OUTCOME_WORDS.tryAgain:
      return { kind: "feedback", feedback: { kind: "try-again" } };
    default:
      return undefined;
  }
}

function summaryOf(body: unknown): Resolution | undefined {
  const displayName = memberOf(body, "displayName");
  const email = memberOf(body, "email");
  const host = memberOf(body, "host");
  return typeof displayName === "string" &&
    typeof email === "string" &&
    typeof host === "string"
    ? { kind: "ready", summary: { displayName, email, host } }
    : undefined;
}

function loginOf(body: unknown, context: AnswerContext): Resolution {
  const loginUrl = memberOf(body, "loginUrl");
  const followable =
    typeof loginUrl === "string"
      ? followableLoginUrl(loginUrl, context.tenantApex)
      : undefined;
  return followable === undefined
    ? UNSETTLED
    : { kind: "go-to-login", loginUrl: followable };
}

/** The refusals either route can make. Statuses and words this page has no place for are `undefined`. */
function resolutionOfRefusal(
  answer: Answer,
  context: AnswerContext,
): Resolution | undefined {
  const word = wordOf(answer.body);
  if (
    answer.status === RATE_LIMITED_STATUS &&
    word === STATUS_WORDS.rateLimited
  ) {
    return {
      kind: "feedback",
      feedback: {
        kind: "rate-limited",
        notice: rateLimitNoticeOf(waitFrom(answer.retryAfter), context.nowMs),
      },
    };
  }
  if (
    answer.status === UNAVAILABLE_STATUS &&
    word === STATUS_WORDS.unavailable
  ) {
    return { kind: "feedback", feedback: { kind: "unavailable" } };
  }
  if (answer.status === CONFLICT_STATUS && word === STATUS_WORDS.termsChanged) {
    return { kind: "feedback", feedback: { kind: "terms-changed" } };
  }
  if (
    answer.status === INVALID_INPUT_STATUS &&
    word === STATUS_WORDS.invalidInput
  ) {
    return refusedFieldOf(answer.body);
  }
  return undefined;
}

const PASSWORD_CODES: readonly AccountFieldIssue["code"][] = [
  "PASSWORD_REQUIRED",
  "PASSWORD_TOO_SHORT",
  "PASSWORD_TOO_LONG",
  "PASSWORD_IS_EMAIL",
  "PASSWORD_BREACHED",
  "PASSWORD_NOT_TEXT",
];
const CONSENT_NOT_GIVEN_CODE = "NOT_GIVEN";

/** The first issue the page can put beside a field; a body with none it can place is not understood. */
function refusedFieldOf(body: unknown): Resolution | undefined {
  const issues = memberOf(body, "issues");
  if (!Array.isArray(issues)) return undefined;
  for (const raw of issues as readonly unknown[]) {
    const feedback = feedbackOfIssue(
      memberOf(raw, "field"),
      memberOf(raw, "code"),
    );
    if (feedback !== undefined) return { kind: "feedback", feedback };
  }
  return undefined;
}

function feedbackOfIssue(field: unknown, code: unknown): Feedback | undefined {
  if (field === "consent" && code === CONSENT_NOT_GIVEN_CODE) {
    return { kind: "consent-not-given" };
  }
  const known = PASSWORD_CODES.find((candidate) => candidate === code);
  return field === "password" && known !== undefined
    ? { kind: "password-refused", issue: { field: "password", code: known } }
    : undefined;
}

/** Where focus goes after an answer: the field to mend, or the notice that now heads the form. */
export type FocusName = "password" | "consent" | "notice";

export function focusTargetOf(feedback: Feedback): FocusName | "nowhere" {
  switch (feedback.kind) {
    case "password-refused":
      return "password";
    case "consent-not-given":
    case "terms-changed":
      return "consent";
    case "none":
      return "nowhere";
    default:
      return "notice";
  }
}

/** A feedback the same button mends by pressing it again; for the terms, pressing it loads the page again. */
export function isRetryOffered(feedback: Feedback): boolean {
  return (
    feedback.kind === "terms-changed" ||
    feedback.kind === "unavailable" ||
    feedback.kind === "unanswered" ||
    feedback.kind === "try-again"
  );
}
