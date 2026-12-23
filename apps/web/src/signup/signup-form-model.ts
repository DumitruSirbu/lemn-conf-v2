import {
  judgeAccountEmail,
  judgePassword,
  judgeSubdomain,
  ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
  ORGANIZATION_DISPLAY_NAME_MIN_LENGTH,
} from "@lemnaria/configurator-domain";

import type { AccountFieldIssue } from "@/i18n/content";
import { routing } from "@/i18n/routing";
import { isUsableMailDisplayName } from "@/lib/server/mail/mail-identity";

// What the sign-up form checks before it sends. Pure, and made of the rules that already exist, called as they are: the
// subdomain's (`judgeSubdomain`), the display name's (the mail's `isUsableMailDisplayName`, so a name the form accepts is
// one a mail can carry), the address's (`judgeAccountEmail`), the password's (`judgePassword`) and the languages the
// platform serves (`routing.locales`). The server stays the authority, and the breach check exists only there. A refusal
// is a field and one reason from a closed list, never the value.

/** What the visitor typed or chose. Nothing here is trimmed or changed: `showSubdomainAsTyped` is the one place a value
 *  is lower-cased, and it is applied where the visitor sees the field, so that what is judged is what they see. */
export interface SignUpFields {
  readonly companyName: string;
  readonly subdomain: string;
  readonly email: string;
  readonly password: string;
  readonly languages: readonly string[];
  readonly defaultLanguage: string;
  readonly hasConsented: boolean;
}

/**
 * The values a submit may use, when every field passed. The consent is carried as given or not, and not here: it is
 * accepted only when given, and these values hold no consent version. The server adds the version when the submit is
 * built. What the placeholder version is stays open for the owner.
 */
export interface AcceptedSignUp {
  readonly companyName: string;
  readonly subdomain: string;
  readonly email: string;
  readonly password: string;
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
    }
  | { readonly field: "consent"; readonly reason: "NOT_GIVEN" };

/**
 * The address and the password refuse with the account forms' own issue, so the existing message for each is the one
 * shown; the other fields refuse with a reason of their own.
 */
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
 * Every field is judged and each refused one gives one issue, in the order of the form. Each member is read once, into a
 * local, and the value judged is the value accepted. A member of the wrong type or a missing one is told with its own
 * field's reason and never thrown on, so a submit may hand over what a request carried.
 */
export function judgeSignUp(fields: SignUpFields): SignUpJudgement {
  const typed = readMembersOnce(fields);
  const company = judgeCompanyName(typed.companyName);
  const subdomain = judgeSubdomainField(typed.subdomain);
  const email = judgeAccountEmail(typed.email);
  const password = judgePasswordField(
    typed.password,
    email.ok ? email.email : textOrEmpty(typed.email),
  );
  const languages = judgeLanguages(typed.languages);
  const defaultLanguage = judgeDefaultLanguage(
    typed.defaultLanguage,
    languages.chosen,
  );
  const issues: SignUpIssue[] = [
    ...own(company.issue),
    ...own(subdomain.issue),
    ...(email.ok ? [] : [account({ field: "email", code: email.issue.code })]),
    ...password.issues,
    ...own(languages.issue),
    ...own(defaultLanguage.issue),
    ...own(typed.hasConsented === true ? undefined : consentRefusal),
  ];
  if (
    issues.length > 0 ||
    !email.ok ||
    company.value === undefined ||
    subdomain.value === undefined ||
    password.value === undefined ||
    languages.chosen === undefined ||
    defaultLanguage.value === undefined
  ) {
    return { kind: "refused", issues };
  }
  return {
    kind: "accepted",
    signUp: {
      companyName: company.value,
      subdomain: subdomain.value,
      email: email.email,
      password: password.value,
      languages: languages.chosen,
      defaultLanguage: defaultLanguage.value,
    },
  };
}

const consentRefusal: OwnFieldReason = {
  field: "consent",
  reason: "NOT_GIVEN",
};

type Members = { readonly [Name in keyof SignUpFields]: unknown };

/** Each member once. What is not an object has no members, so every one of them is missing. */
function readMembersOnce(fields: unknown): Members {
  const source = typeof fields === "object" && fields !== null ? fields : {};
  const {
    companyName,
    subdomain,
    email,
    password,
    languages,
    defaultLanguage,
    hasConsented,
  } = source as Partial<Members>;
  return {
    companyName,
    subdomain,
    email,
    password,
    languages,
    defaultLanguage,
    hasConsented,
  };
}

function isMissing(member: unknown): boolean {
  return member === undefined || member === null;
}

function textOrEmpty(member: unknown): string {
  return typeof member === "string" ? member : "";
}

function own(reason: OwnFieldReason | undefined): readonly SignUpIssue[] {
  return reason === undefined ? [] : [{ kind: "own", ...reason }];
}

function account(issue: AccountFieldIssue): SignUpIssue {
  return { kind: "account", issue };
}

/** A field's judgement: the reason it is refused for, or the value it is accepted as. One of them, never both. */
interface Judged<Value> {
  readonly issue: OwnFieldReason | undefined;
  readonly value: Value | undefined;
}

function refusedAs<Value>(issue: OwnFieldReason): Judged<Value> {
  return { issue, value: undefined };
}

function acceptedAs<Value>(value: Value): Judged<Value> {
  return { issue: undefined, value };
}

/**
 * Required, usable as the name a mail says it is from, and within the length the tables allow, counted in code points as
 * Postgres's `char_length` counts them. A name too short is an empty one: the shortest length is the one character that
 * `isUsableMailDisplayName` already demands, and an empty name is told as `REQUIRED`. A member that is not text is
 * `REQUIRED` when missing and `NOT_USABLE` otherwise.
 */
function judgeCompanyName(name: unknown): Judged<string> {
  if (typeof name !== "string") {
    return refusedAs({
      field: "companyName",
      reason: isMissing(name) ? "REQUIRED" : "NOT_USABLE",
    });
  }
  const length = Array.from(name).length;
  if (length < ORGANIZATION_DISPLAY_NAME_MIN_LENGTH) {
    return refusedAs({ field: "companyName", reason: "REQUIRED" });
  }
  if (!isUsableMailDisplayName(name)) {
    return refusedAs({ field: "companyName", reason: "NOT_USABLE" });
  }
  return length > ORGANIZATION_DISPLAY_NAME_MAX_LENGTH
    ? refusedAs({ field: "companyName", reason: "TOO_LONG" })
    : acceptedAs(name);
}

/** The subdomain exactly as typed: `judgeSubdomain` normalises nothing, so `Acme` is invalid until it is shown as `acme`. */
function judgeSubdomainField(subdomain: unknown): Judged<string> {
  if (isMissing(subdomain) || subdomain === "") {
    return refusedAs({ field: "subdomain", reason: "REQUIRED" });
  }
  const judgement = judgeSubdomain(subdomain);
  if (judgement.ok) return acceptedAs(judgement.slug);
  return refusedAs({
    field: "subdomain",
    reason: judgement.code === "reserved" ? "RESERVED" : "INVALID",
  });
}

/**
 * Judged against the address the account will hold (`addressOfTheAccount`: the one `judgeAccountEmail` returns, trimmed
 * and composed), as the server judges it, so a password equal to the address cannot pass by padding the address. When
 * the address is itself refused the typed text stands in, so the field still gets its own reason. On acceptance the
 * value is `judgePassword`'s: the NFKC form, which is the one that is hashed and later verified.
 */
function judgePasswordField(
  password: unknown,
  addressOfTheAccount: string,
): {
  readonly issues: readonly SignUpIssue[];
  readonly value: string | undefined;
} {
  if (typeof password !== "string" || password === "") {
    const code =
      isMissing(password) || password === ""
        ? "PASSWORD_REQUIRED"
        : "PASSWORD_NOT_TEXT";
    return { issues: [account({ field: "password", code })], value: undefined };
  }
  const judgement = judgePassword({ password, email: addressOfTheAccount });
  return judgement.ok
    ? { issues: [], value: judgement.password }
    : {
        issues: [account({ field: "password", code: judgement.code })],
        value: undefined,
      };
}

interface LanguagesJudgement {
  readonly issue: OwnFieldReason | undefined;
  /** The served languages that were chosen; undefined when the field is refused. */
  readonly chosen: readonly string[] | undefined;
}

/** Not a list, or an empty one, is none chosen; a member that is not a served language is `NOT_SERVED`. */
function judgeLanguages(languages: unknown): LanguagesJudgement {
  const typed: readonly unknown[] = Array.isArray(languages)
    ? Array.from(languages as readonly unknown[])
    : [];
  if (typed.length === 0) {
    return {
      issue: { field: "languages", reason: "NONE_CHOSEN" },
      chosen: undefined,
    };
  }
  const served: readonly string[] = routing.locales;
  if (
    typed.some((language) => !served.some((offered) => offered === language))
  ) {
    return {
      issue: { field: "languages", reason: "NOT_SERVED" },
      chosen: undefined,
    };
  }
  return {
    issue: undefined,
    chosen: served.filter((offered) =>
      typed.some((language) => language === offered),
    ),
  };
}

/** Judged only against languages that were themselves accepted, so one wrong choice is not reported twice. */
function judgeDefaultLanguage(
  defaultLanguage: unknown,
  chosen: readonly string[] | undefined,
): Judged<string> {
  if (chosen === undefined) return { issue: undefined, value: undefined };
  const isAmongThem =
    typeof defaultLanguage === "string" && chosen.includes(defaultLanguage);
  return isAmongThem
    ? acceptedAs(defaultLanguage)
    : refusedAs({ field: "defaultLanguage", reason: "NOT_AMONG_LANGUAGES" });
}
