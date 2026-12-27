import type { SignUpAvailability } from "./signup-availability-answer";
import type { ConfirmationOwnReason } from "./signup-confirmation-model";
import type { OwnFieldReason } from "./signup-form-model";

// Which message tells each refusal and each availability answer: keys only, the proposed words are in
// `signup-message-proposals.json`. The address, and the password of the confirmation page, use the account forms'
// `accountFieldErrors.*`.

/** The key of the message each field's reason is told by. Exhaustive: a reason added to the model does not compile here. */
export const SIGN_UP_ERROR_KEYS: Readonly<{
  readonly [Reason in OwnFieldReason as `${Reason["field"]}.${Reason["reason"]}`]: string;
}> = {
  "companyName.REQUIRED": "signUp.errors.companyNameRequired",
  "companyName.NOT_USABLE": "signUp.errors.companyNameNotUsable",
  "companyName.TOO_LONG": "signUp.errors.companyNameTooLong",
  "subdomain.REQUIRED": "signUp.errors.subdomainRequired",
  "subdomain.RESERVED": "signUp.errors.subdomainReserved",
  "subdomain.INVALID": "signUp.errors.subdomainInvalid",
  "languages.NONE_CHOSEN": "signUp.errors.languagesNoneChosen",
  "languages.NOT_SERVED": "signUp.errors.languagesNotServed",
  "defaultLanguage.NOT_AMONG_LANGUAGES":
    "signUp.errors.defaultLanguageNotAmongLanguages",
};

/** The key of the message the confirmation page tells its own refusal by. */
export const SIGN_UP_CONFIRMATION_ERROR_KEYS: Readonly<{
  readonly [Reason in ConfirmationOwnReason as `${Reason["field"]}.${Reason["reason"]}`]: string;
}> = {
  "consent.NOT_GIVEN": "signUp.confirmation.errors.consentNotGiven",
};

/** The key of the message each answer of the availability check is told by. */
export const SIGN_UP_AVAILABILITY_KEYS: Readonly<
  Record<SignUpAvailability["kind"], string>
> = {
  available: "signUp.availability.available",
  taken: "signUp.availability.taken",
  reserved: "signUp.availability.reserved",
  invalid: "signUp.availability.invalid",
  unanswerable: "signUp.availability.unanswerable",
};
