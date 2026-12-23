import { judgePassword } from "@lemnaria/configurator-domain";

import type { AccountFieldIssue } from "@/i18n/content";

// The confirmation page's checks: the password the visitor chooses there and the terms they accept there, not on the
// sign-up form. A refusal is a field and one reason, never the value; the server stays the authority.

/** What the visitor typed or chose on the confirmation page, unchanged. */
export interface ConfirmationFields {
  readonly password: string;
  readonly hasConsented: boolean;
}

/** The value a confirmation may use once every field passed: the password as the NFKC form, which is the one hashed. */
export interface AcceptedConfirmation {
  readonly password: string;
}

export interface ConfirmationOwnReason {
  readonly field: "consent";
  readonly reason: "NOT_GIVEN";
}

/** The password refuses with the account forms' own issue, so their existing messages are shown. */
export type ConfirmationIssue =
  | { readonly kind: "account"; readonly issue: AccountFieldIssue }
  | ({ readonly kind: "own" } & ConfirmationOwnReason);

export type ConfirmationJudgement =
  | { readonly kind: "accepted"; readonly confirmation: AcceptedConfirmation }
  | { readonly kind: "refused"; readonly issues: readonly ConfirmationIssue[] };

/**
 * Each member is read once and the value judged is the value accepted. The password is judged against the address the
 * link was sent to, which the server read from the sign-up row, so that a password equal to it is refused. A
 * wrong-typed or missing member is refused with its own field's reason and never thrown on. Issues come in the page's
 * order: the password, then the terms.
 */
export function judgeConfirmation(
  fields: ConfirmationFields,
  linkEmail: string,
): ConfirmationJudgement {
  const { password: typedPassword, hasConsented: typedConsent } =
    readMembersOnce(fields);
  const issues: ConfirmationIssue[] = [];
  const password = judgePasswordField(typedPassword, linkEmail, issues);
  const hasConsented = typedConsent === true;
  if (!hasConsented) {
    issues.push({ kind: "own", field: "consent", reason: "NOT_GIVEN" });
  }
  return password !== undefined && issues.length === 0
    ? { kind: "accepted", confirmation: { password } }
    : { kind: "refused", issues };
}

/** What is not an object has no members, so each of them is missing. */
function readMembersOnce(fields: unknown): {
  readonly password: unknown;
  readonly hasConsented: unknown;
} {
  const source = typeof fields === "object" && fields !== null ? fields : {};
  const { password, hasConsented } = source as {
    readonly password?: unknown;
    readonly hasConsented?: unknown;
  };
  return { password, hasConsented };
}

function isMissing(member: unknown): boolean {
  return member === undefined || member === null;
}

/** Accepted as the NFKC form; a refusal is pushed onto `issues` and the answer is `undefined`. */
function judgePasswordField(
  password: unknown,
  linkEmail: string,
  issues: ConfirmationIssue[],
): string | undefined {
  if (typeof password !== "string") {
    issues.push(
      accountIssue(
        isMissing(password) ? "PASSWORD_REQUIRED" : "PASSWORD_NOT_TEXT",
      ),
    );
    return undefined;
  }
  if (password === "") {
    issues.push(accountIssue("PASSWORD_REQUIRED"));
    return undefined;
  }
  const judgement = judgePassword({ password, email: linkEmail });
  if (!judgement.ok) {
    issues.push(accountIssue(judgement.code));
    return undefined;
  }
  return judgement.password;
}

function accountIssue(code: AccountFieldIssue["code"]): ConfirmationIssue {
  return { kind: "account", issue: { field: "password", code } };
}
