// What a refused creation leaves a screen in. A creation is a mint and then the write of the design's document, and
// either can be refused for good. A leaf module on purpose: the compose band, the carousel and the hook all read it,
// and the carousel is also the staff area's, which must not be made to load the hook's router to learn a status.
import {
  ClientAccountRequiredError,
  DailyAllowanceReachedError,
  MintLimitReachedError,
  PremiumCabinetLockedError,
  SignInRequiredError,
} from "@/persistence/design-request-errors";

/**
 * What a mint the server refused for good leaves a run or a copy in. Every member is final for the visit: the account
 * or the day is refused, so the same request is refused again and nothing is offered again.
 */
export type AccountRefusalStatus =
  | "limited"
  | "allowance-spent"
  | "sign-in-required"
  | "client-account-required";

/**
 * What a creation the server refused for good leaves a composed kitchen's hand-off in: an account refusal, or
 * `premium-locked`, the refusal of the write that follows the mint, for a document that holds a cabinet type the
 * account may not use. A hand-off has one document, so for it `premium-locked` is final as the account's are. A preset
 * copy has as many documents as presets: there `premium-locked` belongs to the preset that was refused (`PresetCopy`).
 */
export type CreationRefusalStatus = AccountRefusalStatus | "premium-locked";

/** A `Record` over the union, so a member added to it must be placed here before it compiles. */
const ACCOUNT_REFUSAL_STATUSES = {
  limited: true,
  "allowance-spent": true,
  "sign-in-required": true,
  "client-account-required": true,
} as const satisfies Readonly<Record<AccountRefusalStatus, true>>;

/** Whether a status is a mint's final refusal, the account's or the day's, which no preset can get round. */
export function isAccountRefusalStatus(
  status: string,
): status is AccountRefusalStatus {
  return Object.hasOwn(ACCOUNT_REFUSAL_STATUSES, status);
}

/** Whether a status is a hand-off's final refusal: an account refusal, or the document's premium one. */
export function isCreationRefusalStatus(
  status: string,
): status is CreationRefusalStatus {
  return isAccountRefusalStatus(status) || status === "premium-locked";
}

/**
 * What a failed creation leaves the screen in. By the failure's class and never its status: the subtype is checked
 * before its parent, since the allowance's refusal is also a `MintLimitReachedError`. Anything else is `failed`, which
 * keeps its retry.
 */
export function creationFailureStatusOf(
  error: unknown,
): CreationRefusalStatus | "failed" {
  if (error instanceof DailyAllowanceReachedError) return "allowance-spent";
  if (error instanceof MintLimitReachedError) return "limited";
  if (error instanceof SignInRequiredError) return "sign-in-required";
  if (error instanceof ClientAccountRequiredError) {
    return "client-account-required";
  }
  if (error instanceof PremiumCabinetLockedError) return "premium-locked";
  return "failed";
}
