import {
  SUBDOMAIN_MAX_LENGTH,
  SUBDOMAIN_MIN_LENGTH,
  ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
} from "@lemnaria/configurator-domain";

import type {
  AccountFieldIssue,
  AccountKitCopy,
  SignUpCopy,
} from "@/i18n/content";

import type { OwnFieldReason, SignUpIssue } from "./signup-form-model";
import { memberOf } from "./signup-wire";

// The refusals a field can stand under, where each comes from (the form's own rules or an answer of the server) and the
// sentence each is told in. No React here.

/** The address is taken, which the form's own rules cannot say: the server did. */
export interface SubdomainTaken {
  readonly field: "subdomain";
  readonly reason: "TAKEN";
}

export type Refusal =
  | OwnFieldReason
  | SubdomainTaken
  | { readonly field: "email"; readonly issue: AccountFieldIssue };

export type FieldName = Refusal["field"];

/** The order the form draws its fields in, which is the order its rules judge them in, so the first refusal found is the
 *  first one the person sees. */
export const FIELD_ORDER: readonly FieldName[] = [
  "companyName",
  "subdomain",
  "email",
  "languages",
  "defaultLanguage",
];

export const OWN_REASONS: Readonly<
  Record<OwnFieldReason["field"], readonly string[]>
> = {
  companyName: ["REQUIRED", "NOT_USABLE", "TOO_LONG"],
  subdomain: ["REQUIRED", "RESERVED", "INVALID"],
  languages: ["NONE_CHOSEN", "NOT_SERVED"],
  defaultLanguage: ["NOT_AMONG_LANGUAGES"],
};

/** The codes the account's e-mail sentences know (`resolveEmailError`); any other is not placed beside the field. */
const EMAIL_CODES: readonly string[] = [
  "REQUIRED",
  "MALFORMED",
  "TOO_LONG",
  "FORBIDDEN_CHARACTER",
  "NOT_TEXT",
];

export function refusalOfIssue(issue: SignUpIssue): Refusal {
  return issue.kind === "account"
    ? { field: "email", issue: issue.issue }
    : ({ field: issue.field, reason: issue.reason } as OwnFieldReason);
}

/** One issue of a `400`: a field and a code. A field or a code this form does not know cannot be put beside a field. */
export function refusalOfWire(raw: unknown): Refusal | undefined {
  const field = memberOf(raw, "field");
  const code = memberOf(raw, "code");
  if (typeof field !== "string" || typeof code !== "string") return undefined;
  if (field === "email") {
    return EMAIL_CODES.includes(code)
      ? { field, issue: { field, code: code as AccountFieldIssue["code"] } }
      : undefined;
  }
  const reasons = Object.hasOwn(OWN_REASONS, field)
    ? OWN_REASONS[field as OwnFieldReason["field"]]
    : undefined;
  return reasons?.includes(code) === true
    ? ({ field, reason: code } as OwnFieldReason)
    : undefined;
}

export function textOfRefusal(
  copy: SignUpCopy,
  kit: AccountKitCopy,
  refusal: Refusal,
): string {
  if (refusal.field === "email") return kit.fieldError(refusal.issue);
  if (refusal.field === "subdomain")
    return textOfSubdomainRefusal(copy, refusal);
  if (refusal.field === "companyName")
    return textOfCompanyRefusal(copy, refusal);
  return refusal.field === "languages"
    ? textOfLanguagesRefusal(copy, refusal)
    : copy.errors.defaultLanguageNotAmongLanguages;
}

function textOfSubdomainRefusal(
  copy: SignUpCopy,
  refusal: Extract<Refusal, { field: "subdomain" }>,
): string {
  switch (refusal.reason) {
    case "REQUIRED":
      return copy.errors.subdomainRequired;
    case "RESERVED":
      return copy.errors.subdomainReserved;
    case "INVALID":
      return copy.errors.subdomainInvalid(
        SUBDOMAIN_MIN_LENGTH,
        SUBDOMAIN_MAX_LENGTH,
      );
    case "TAKEN":
      return copy.availability.taken;
  }
}

function textOfCompanyRefusal(
  copy: SignUpCopy,
  refusal: Extract<Refusal, { field: "companyName" }>,
): string {
  switch (refusal.reason) {
    case "REQUIRED":
      return copy.errors.companyNameRequired;
    case "NOT_USABLE":
      return copy.errors.companyNameNotUsable;
    case "TOO_LONG":
      return copy.errors.companyNameTooLong(
        ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
      );
  }
}

function textOfLanguagesRefusal(
  copy: SignUpCopy,
  refusal: Extract<Refusal, { field: "languages" }>,
): string {
  return refusal.reason === "NONE_CHOSEN"
    ? copy.errors.languagesNoneChosen
    : copy.errors.languagesNotServed;
}
