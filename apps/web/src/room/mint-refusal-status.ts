// What a mint's refusal leaves a screen in. A leaf module on purpose: the compose band, the carousel and the hook all read
// it, and the carousel is also the staff area's, which must not be made to load the hook's router to learn a status.
import {
  ClientAccountRequiredError,
  DailyAllowanceReachedError,
  MintLimitReachedError,
  SignInRequiredError,
} from "@/persistence/design-request-errors";

/** What a mint's refusal leaves a run or a copy in. Every member is final for the visit: a retry would be refused. */
export type MintRefusalStatus =
  | "limited"
  | "allowance-spent"
  | "sign-in-required"
  | "client-account-required";

/** A `Record` over the union, so a member added to it must be placed here before it compiles. */
const MINT_REFUSAL_STATUSES = {
  limited: true,
  "allowance-spent": true,
  "sign-in-required": true,
  "client-account-required": true,
} as const satisfies Readonly<Record<MintRefusalStatus, true>>;

/** Whether a status is a mint's final refusal. */
export function isMintRefusalStatus(
  status: string,
): status is MintRefusalStatus {
  return Object.hasOwn(MINT_REFUSAL_STATUSES, status);
}

/**
 * What a failed mint leaves the screen in. By the failure's class and never its status: the subtype is checked before
 * its parent, since the allowance's refusal is also a `MintLimitReachedError`. Anything else is `failed`, which keeps
 * its retry.
 */
export function mintFailureStatusOf(
  error: unknown,
): MintRefusalStatus | "failed" {
  if (error instanceof DailyAllowanceReachedError) return "allowance-spent";
  if (error instanceof MintLimitReachedError) return "limited";
  if (error instanceof SignInRequiredError) return "sign-in-required";
  if (error instanceof ClientAccountRequiredError) {
    return "client-account-required";
  }
  return "failed";
}
