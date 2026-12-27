// What a refused creation leaves a screen in. A creation is a mint and then the write of the design's document, and either
// can be refused for good. A leaf module on purpose: the compose band, the carousel and the hook all read it, and the
// carousel is also the staff area's, which must not be made to load the hook's router to learn a status.
import {
  ClientAccountRequiredError,
  DailyAllowanceReachedError,
  MintLimitReachedError,
  PremiumCabinetLockedError,
  SignInRequiredError,
} from "@/persistence/design-request-errors";

/**
 * What a creation the server refused for good leaves a run or a copy in. Every member is final for the visit: the same
 * request is refused again, so nothing is offered again. `limited`, `allowance-spent`, `sign-in-required` and
 * `client-account-required` are the mint's refusals; `premium-locked` is the refusal of the write that follows it, for a
 * document that holds a cabinet type the account may not use.
 */
export type CreationRefusalStatus =
  | "limited"
  | "allowance-spent"
  | "sign-in-required"
  | "client-account-required"
  | "premium-locked";

/** A `Record` over the union, so a member added to it must be placed here before it compiles. */
const CREATION_REFUSAL_STATUSES = {
  limited: true,
  "allowance-spent": true,
  "sign-in-required": true,
  "client-account-required": true,
  "premium-locked": true,
} as const satisfies Readonly<Record<CreationRefusalStatus, true>>;

/** Whether a status is a creation's final refusal. */
export function isCreationRefusalStatus(
  status: string,
): status is CreationRefusalStatus {
  return Object.hasOwn(CREATION_REFUSAL_STATUSES, status);
}

/**
 * What a failed creation leaves the screen in. By the failure's class and never its status: the subtype is checked before
 * its parent, since the allowance's refusal is also a `MintLimitReachedError`. Anything else is `failed`, which keeps
 * its retry.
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
