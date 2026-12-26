import {
  judgeAccountEmail,
  judgeSubdomain,
  ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
} from "@lemnaria/configurator-domain";
import type { SubdomainRefusalCode } from "@lemnaria/configurator-domain";

import type { AccountFieldIssue } from "@/i18n/content";
import { routing } from "@/i18n/routing";
import { isUsableMailDisplayName } from "@/mail/usable-mail-display-name";

// The sign-up form's checks, made of the rules that already exist and called as they are. A refusal is a field and one
// reason from a closed list, never the value; the server stays the authority. The password and the terms are not here:
// they are chosen and accepted on the confirmation page (`signup-confirmation-model.ts`).

/** What the visitor typed or chose, unchanged. The subdomain is lower-cased only by `showSubdomainAsTyped`, where it is shown. */
export interface SignUpFields {
  readonly companyName: string;
  readonly subdomain: string;
  readonly email: string;
  readonly languages: readonly string[];
  readonly defaultLanguage: string;
}

/** The values a submit may use once every field passed. */
export interface AcceptedSignUp {
  readonly companyName: string;
  readonly subdomain: string;
  readonly email: string;
  /** Served locales only, each once, in the platform's own order. */
  readonly languages: readonly string[];
  readonly defaultLanguage: string;
}

export type OwnFieldReason =
  | {
      readonly field: "companyName";
      readonly reason: "REQUIRED" | "NOT_USABLE" | "TOO_LONG";
    }
  | {
      readonly field: "subdomain";
      readonly reason: "REQUIRED" | "RESERVED" | "INVALID";
    }
  | {
      readonly field: "languages";
      readonly reason: "NONE_CHOSEN" | "NOT_SERVED";
    }
  | {
      readonly field: "defaultLanguage";
      readonly reason: "NOT_AMONG_LANGUAGES";
    };

/** The address refuses with the account forms' own issue, so its existing messages are shown. */
export type SignUpIssue =
  | { readonly kind: "account"; readonly issue: AccountFieldIssue }
  | ({ readonly kind: "own" } & OwnFieldReason);

export type SignUpJudgement =
  | { readonly kind: "accepted"; readonly signUp: AcceptedSignUp }
  | { readonly kind: "refused"; readonly issues: readonly SignUpIssue[] };

/** The one lower-casing: the subdomain as the visitor sees it in its field, before it is judged. */
export function showSubdomainAsTyped(typed: string): string {
  return typed.toLowerCase();
}

/**
 * Each member is read once and the value judged is the value accepted. A wrong-typed or missing member is refused with
 * its own field's reason and never thrown on. Issues come one per refused field, in the form's order.
 */
export function judgeSignUp(fields: SignUpFields): SignUpJudgement {
  const typed = readMembersOnce(fields);
  const companyName = judgeCompanyName(typed.companyName);
  const subdomain = judgeSubdomainField(typed.subdomain);
  const email = judgeEmailField(typed.email);
  const languages = judgeLanguages(typed.languages);
  const defaultLanguage = judgeDefaultLanguage(
    typed.defaultLanguage,
    languages,
  );

  if (
    companyName.kind === "accepted" &&
    subdomain.kind === "accepted" &&
    email.kind === "accepted" &&
    languages.kind === "accepted" &&
    defaultLanguage.kind === "accepted"
  ) {
    return {
      kind: "accepted",
      signUp: {
        companyName: companyName.value,
        subdomain: subdomain.value,
        email: email.value,
        languages: languages.value,
        defaultLanguage: defaultLanguage.value,
      },
    };
  }
  const issues = [
    companyName,
    subdomain,
    email,
    languages,
    defaultLanguage,
  ].flatMap((judged) => (judged.kind === "refused" ? judged.issues : []));
  return { kind: "refused", issues };
}

/** A field's judgement: the value it is accepted as, or the issues it is refused with (none when another field's refusal already says it). */
type Judged<Value> =
  | { readonly kind: "accepted"; readonly value: Value }
  | { readonly kind: "refused"; readonly issues: readonly SignUpIssue[] };

type Members = { readonly [Name in keyof SignUpFields]: unknown };

function accepted<Value>(value: Value): Judged<Value> {
  return { kind: "accepted", value };
}

function refusedOwn(reason: OwnFieldReason): Judged<never> {
  return { kind: "refused", issues: [{ kind: "own", ...reason }] };
}

function refusedAccount(issue: AccountFieldIssue): Judged<never> {
  return { kind: "refused", issues: [{ kind: "account", issue }] };
}

/** What is not an object has no members, so each of them is missing. */
function readMembersOnce(fields: unknown): Members {
  const source = typeof fields === "object" && fields !== null ? fields : {};
  const { companyName, subdomain, email, languages, defaultLanguage } =
    source as Partial<Members>;
  return {
    companyName,
    subdomain,
    email,
    languages,
    defaultLanguage,
  };
}

function isMissing(member: unknown): boolean {
  return member === undefined || member === null;
}

/** Empty is `REQUIRED`; usable and length are judged in code points, as the table counts them. Not text: missing is `REQUIRED`, else `NOT_USABLE`. */
function judgeCompanyName(name: unknown): Judged<string> {
  if (typeof name !== "string") {
    return refusedOwn({
      field: "companyName",
      reason: isMissing(name) ? "REQUIRED" : "NOT_USABLE",
    });
  }
  if (name === "")
    return refusedOwn({ field: "companyName", reason: "REQUIRED" });
  if (!isUsableMailDisplayName(name)) {
    return refusedOwn({ field: "companyName", reason: "NOT_USABLE" });
  }
  return Array.from(name).length > ORGANIZATION_DISPLAY_NAME_MAX_LENGTH
    ? refusedOwn({ field: "companyName", reason: "TOO_LONG" })
    : accepted(name);
}

/** Judged exactly as typed: `judgeSubdomain` changes nothing, so `Acme` is invalid until it is shown as `acme`. */
function judgeSubdomainField(subdomain: unknown): Judged<string> {
  if (isMissing(subdomain) || subdomain === "") {
    return refusedOwn({ field: "subdomain", reason: "REQUIRED" });
  }
  const judgement = judgeSubdomain(subdomain);
  return judgement.ok
    ? accepted(judgement.slug)
    : refusedOwn({
        field: "subdomain",
        reason: subdomainReasonOf(judgement.code),
      });
}

function subdomainReasonOf(code: SubdomainRefusalCode): "RESERVED" | "INVALID" {
  switch (code) {
    case "reserved":
      return "RESERVED";
    case "invalid":
      return "INVALID";
  }
}

function judgeEmailField(email: unknown): Judged<string> {
  const judgement = judgeAccountEmail(email);
  return judgement.ok
    ? accepted(judgement.email)
    : refusedAccount({ field: "email", code: judgement.issue.code });
}

/** Not a list, or an empty one, is none chosen. Accepted as the served languages chosen, each once, in the platform's order. */
function judgeLanguages(languages: unknown): Judged<readonly string[]> {
  const typed: readonly unknown[] = Array.isArray(languages)
    ? Array.from(languages as readonly unknown[])
    : [];
  if (typed.length === 0) {
    return refusedOwn({ field: "languages", reason: "NONE_CHOSEN" });
  }
  const served: readonly string[] = routing.locales;
  const isServed = (language: unknown) =>
    served.some((offered) => offered === language);
  if (!typed.every(isServed)) {
    return refusedOwn({ field: "languages", reason: "NOT_SERVED" });
  }
  return accepted(served.filter((offered) => typed.includes(offered)));
}

/** Judged only against accepted languages, so one wrong choice is not told twice. */
function judgeDefaultLanguage(
  defaultLanguage: unknown,
  languages: Judged<readonly string[]>,
): Judged<string> {
  if (languages.kind === "refused") return { kind: "refused", issues: [] };
  return typeof defaultLanguage === "string" &&
    languages.value.includes(defaultLanguage)
    ? accepted(defaultLanguage)
    : refusedOwn({ field: "defaultLanguage", reason: "NOT_AMONG_LANGUAGES" });
}
