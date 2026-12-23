import type { SignUpAvailability } from "@/lib/server/organization/signup-availability";

import type { OwnFieldReason } from "./signup-form-model";

// Which message tells each refusal and each availability answer. Keys only: the proposed words are in
// `signup-message-proposals.json`, which nothing but a test reads, and which holds each as `unapproved` until the owner
// approves it and it moves into the message catalogue. The address and the password refuse with the account forms' own
// issues, so their messages are the existing `accountFieldErrors.*`.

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
  "consent.NOT_GIVEN": "signUp.errors.consentNotGiven",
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
