import { judgePassword } from "@lemnaria/configurator-domain";

import type { AccountFieldIssue } from "@/i18n/content";

import type {
  AnswerContext,
  Feedback,
  Resolution,
} from "./signup-confirmation-feedback";

// What the confirmation hook asks of plain functions: no state and no React, so each is read and tested alone.

export function ignoreFragment(): void {
  // Replaced by the page's own handler once it is mounted.
}

export function isHoldingToken(
  tokenRef: { readonly current: string | undefined },
  heldTokenRef: { readonly current: string | undefined },
): boolean {
  return tokenRef.current !== undefined || heldTokenRef.current !== undefined;
}

/** What an answer is read against. An attempt counts only for the link it was sent for. */
export function contextOf(
  tenantApex: string,
  attemptedTokenRef: { readonly current: string | undefined },
  tokenRef: { readonly current: string | undefined },
): AnswerContext {
  return {
    tenantApex,
    hasAttempted:
      tokenRef.current !== undefined &&
      attemptedTokenRef.current === tokenRef.current,
    nowMs: Date.now(),
  };
}

/**
 * What the page can say without asking: nothing typed, a length the rule can never accept, or the terms not accepted.
 * The server judges again and alone judges the rest (the address, the breach check), so a password is never refused
 * locally for being the address, which the page does not hold. A refusal sends nothing, so the link is untouched.
 */
export function localRefusalOf(
  password: string,
  hasConsented: boolean,
): Feedback | undefined {
  const issue = passwordIssueOf(password);
  if (issue !== undefined) return { kind: "password-refused", issue };
  return hasConsented ? undefined : { kind: "consent-not-given" };
}

export function passwordIssueOf(
  password: string,
): AccountFieldIssue | undefined {
  if (password === "") return { field: "password", code: "PASSWORD_REQUIRED" };
  const judgement = judgePassword({ password, email: "" });
  if (judgement.ok || judgement.code === "PASSWORD_IS_EMAIL") return undefined;
  return { field: "password", code: judgement.code };
}

/** A password is not kept past an answer that ends the link or sends the person to the login: nothing is left to send. */
export function isPasswordSpentBy(resolution: Resolution): boolean {
  return resolution.kind === "go-to-login" || resolution.kind === "ended";
}
