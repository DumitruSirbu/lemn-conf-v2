import { rateLimitNoticeOf, waitFrom } from "@/account/account-answer";
import type { AccountFieldIssue } from "@/i18n/content";

import { STATUS_WORDS } from "./signup-confirmation-answer";
import type {
  AnswerContext,
  Feedback,
  Resolution,
} from "./signup-confirmation-feedback";
import { memberOf, wordOf, type Answer } from "./signup-wire";

// The refusals the two confirmation routes can make, as the page places them: a limit, a service that was not there, terms
// that moved, a password or the terms refused.

const INVALID_INPUT_STATUS = 400;
const CONFLICT_STATUS = 409;
const RATE_LIMITED_STATUS = 429;
const UNAVAILABLE_STATUS = 503;

/** The refusals either route can make. Statuses and words this page has no place for are `undefined`. */
export function resolutionOfRefusal(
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
    return termsChangedOf(answer.body);
  }
  if (
    answer.status === INVALID_INPUT_STATUS &&
    word === STATUS_WORDS.invalidInput
  ) {
    return refusedFieldOf(answer.body);
  }
  return undefined;
}

const LONGEST_VERSION = 32;

/** The server names the version now in force; a body that names none the page can send back is not understood. */
function termsChangedOf(body: unknown): Resolution | undefined {
  const consentVersion = memberOf(body, "consentVersion");
  return typeof consentVersion === "string" &&
    consentVersion !== "" &&
    consentVersion.length <= LONGEST_VERSION
    ? { kind: "feedback", feedback: { kind: "terms-changed", consentVersion } }
    : undefined;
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
