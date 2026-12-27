// What the confirmation routes say, as the words and shapes both ends hold: the routes build their answers from these
// and the page reads them back. No sentence travels, only a word (plan section 5, row verify, and D9).

/** The two paths the confirmation page posts to. */
export const VERIFY_READ_PATH = "/api/signup/verify/read";
export const VERIFY_CONFIRM_PATH = "/api/signup/verify/confirm";

/** The words of a `200`: what the link's state is, which a read and a confirmation answer alike. */
export const OUTCOME_WORDS = {
  ready: "ready",
  goToLogin: "go-to-login",
  addressTaken: "address-taken",
  linkExpired: "link-expired",
  tryAgain: "try-again",
} as const;

/** The words of a refusal: the form's own reasons, a terms version that moved, and an outcome nobody can tell. */
export const STATUS_WORDS = {
  invalidInput: "invalid-input",
  termsChanged: "terms-changed",
  unsettled: "unsettled",
  unavailable: "unavailable",
  rateLimited: "rate-limited",
} as const;

/** What a live link says to the person who holds it: the sign-up's own company name, address and the host it will have. */
export interface LinkSummary {
  readonly displayName: string;
  readonly email: string;
  readonly host: string;
}

/** The field a refusal is about, and a code from a closed list; never the value that was refused. */
export interface ConfirmationWireIssue {
  readonly field: "password" | "consent";
  readonly code: string;
}
