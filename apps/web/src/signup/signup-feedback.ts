import { rateLimitNoticeOf, waitFrom } from "@/account/account-answer";
import type { AccountRateLimitNotice } from "@/i18n/content";

import {
  refusalOfWire,
  type FieldName,
  type Refusal,
  FIELD_ORDER,
} from "./signup-refusals";
import type { FormValues } from "./signup-values";
import { GAVE_UP_STATUS, memberOf, wordOf, type Answer } from "./signup-wire";

// What the last attempt left on the page, which feedback an answer is, and what editing takes back. No React here.

const ACCEPTED_STATUS = 202;
const FORBIDDEN_STATUS = 403;
const CONFLICT_STATUS = 409;
const INVALID_INPUT_STATUS = 400;
const RATE_LIMITED_STATUS = 429;
const UNAVAILABLE_STATUS = 503;
const FIRST_SUCCESS_STATUS = 200;
const LAST_SUCCESS_STATUS = 299;
const FIRST_SERVER_ERROR_STATUS = 500;

/** Everything stays until the next submit, a refused challenge included. Only `check-inbox` replaces the form. */
export type SubmitFeedback =
  | { readonly kind: "none" }
  | { readonly kind: "fields-refused"; readonly refusals: readonly Refusal[] }
  | { readonly kind: "challenge-failed" }
  | { readonly kind: "rate-limited"; readonly notice: AccountRateLimitNotice }
  | { readonly kind: "unavailable" }
  | { readonly kind: "unanswered" }
  | { readonly kind: "outcome-unknown" }
  | { readonly kind: "request-failed" }
  | { readonly kind: "check-inbox"; readonly address: string };

export const NO_FEEDBACK: SubmitFeedback = { kind: "none" };
export const REQUEST_FAILED: SubmitFeedback = { kind: "request-failed" };

/**
 * Which feedback a submit's answer is. Every answer is a status and a code, and only an exact `503` `unavailable`
 * says the service was not there. An answer the form cannot place is a failed request when it is a refusal (a `4xx`) and
 * an unknown outcome when the sign-up may have been taken: given up on, a server error, or a success nobody can read. An
 * `undefined` answer is one that never came.
 */
export function feedbackOfSubmit(
  answer: Answer | undefined,
  address: string,
  nowMs: number,
): SubmitFeedback {
  if (answer === undefined) return { kind: "unanswered" };
  const word = wordOf(answer.body);
  if (answer.status === ACCEPTED_STATUS && word === "check-inbox") {
    return { kind: "check-inbox", address };
  }
  if (answer.status === CONFLICT_STATUS && word === "taken") {
    return {
      kind: "fields-refused",
      refusals: [{ field: "subdomain", reason: "TAKEN" }],
    };
  }
  if (answer.status === INVALID_INPUT_STATUS && word === "invalid-input") {
    return refusedFieldsOf(answer.body);
  }
  if (answer.status === FORBIDDEN_STATUS && word === "challenge-failed") {
    return { kind: "challenge-failed" };
  }
  if (answer.status === RATE_LIMITED_STATUS && word === "rate-limited") {
    return {
      kind: "rate-limited",
      notice: rateLimitNoticeOf(waitFrom(answer.retryAfter), nowMs),
    };
  }
  if (answer.status === UNAVAILABLE_STATUS && word === "unavailable") {
    return { kind: "unavailable" };
  }
  return mayHaveBeenTaken(answer.status)
    ? { kind: "outcome-unknown" }
    : REQUEST_FAILED;
}

function mayHaveBeenTaken(status: number): boolean {
  const isSuccess =
    status >= FIRST_SUCCESS_STATUS && status <= LAST_SUCCESS_STATUS;
  return (
    status === GAVE_UP_STATUS ||
    isSuccess ||
    status >= FIRST_SERVER_ERROR_STATUS
  );
}

function refusedFieldsOf(body: unknown): SubmitFeedback {
  const issues = memberOf(body, "issues");
  if (!Array.isArray(issues) || issues.length === 0) return REQUEST_FAILED;
  const placed = (issues as readonly unknown[]).map(refusalOfWire);
  return placed.every((refusal) => refusal !== undefined)
    ? { kind: "fields-refused", refusals: placed }
    : REQUEST_FAILED;
}

export function withoutRefusalOf(
  feedback: SubmitFeedback,
  field: FieldName,
): SubmitFeedback {
  if (feedback.kind !== "fields-refused") return feedback;
  const remaining = feedback.refusals.filter(
    (refusal) => refusal.field !== field,
  );
  return remaining.length === 0
    ? NO_FEEDBACK
    : { kind: "fields-refused", refusals: remaining };
}

/**
 * The fields stay editable while a submit is out, so a refusal is told only against a field that still holds what was
 * sent: an answer about `acme` is no answer about `acme2`. A refusal with no field left standing says nothing about the form as it is now, so it is told as a failed request: the
 * person asked and is owed an answer, and the one that came cannot be placed.
 */
export function withoutStaleRefusals(
  feedback: SubmitFeedback,
  sent: FormValues,
  now: FormValues,
): SubmitFeedback {
  if (feedback.kind !== "fields-refused") return feedback;
  const standing = feedback.refusals.filter(
    (refusal) => !hasChangedSince(sent, now, refusal.field),
  );
  return standing.length === 0
    ? REQUEST_FAILED
    : { kind: "fields-refused", refusals: standing };
}

function hasChangedSince(
  sent: FormValues,
  now: FormValues,
  field: FieldName,
): boolean {
  return field === "languages"
    ? sent.languages.join() !== now.languages.join()
    : sent[field] !== now[field];
}

export function isNameTaken(feedback: SubmitFeedback): boolean {
  return (
    feedback.kind === "fields-refused" &&
    feedback.refusals.some(
      (refusal) =>
        refusal.field === "subdomain" &&
        "reason" in refusal &&
        refusal.reason === "TAKEN",
    )
  );
}

/** The first refused field in the order the form draws them; a limit, an outage or a lost request is said in the notice,
 *  and a refused challenge beside the challenge. */
export function focusTargetOf(feedback: SubmitFeedback): FocusName | "nowhere" {
  switch (feedback.kind) {
    case "fields-refused":
      return (
        FIELD_ORDER.find((field) =>
          feedback.refusals.some((refusal) => refusal.field === field),
        ) ?? "notice"
      );
    case "rate-limited":
    case "unavailable":
    case "unanswered":
    case "outcome-unknown":
    case "request-failed":
      return "notice";
    case "challenge-failed":
      return "challenge";
    default:
      return "nowhere";
  }
}

/** The refusal standing against a field, if any: the first one the field has. */
export function refusalOf(
  feedback: SubmitFeedback,
  field: FieldName,
): Refusal | undefined {
  return feedback.kind === "fields-refused"
    ? feedback.refusals.find((refusal) => refusal.field === field)
    : undefined;
}

/** Where focus goes after an answer: the first refused field, or the notice that now heads the form. */
export type FocusName = FieldName | "notice" | "challenge";

export interface FocusRequest {
  readonly target: FocusName | "nowhere";
}
