import { judgePassword } from "@lemnaria/configurator-domain";

import type { AccountFieldIssue } from "@/i18n/content";

import type { Feedback, Resolution } from "./signup-confirmation-feedback";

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

/**
 * Puts the token back into the address and loads the page again, in one call, so that the new page takes it out again
 * on load, as it does the mail's link, and is rendered with the terms in force now. The typed password is not carried
 * over: nothing of it goes into an address.
 */
export function reloadWithToken(token: string): void {
  const { pathname, search } = window.location;
  window.history.replaceState(null, "", `${pathname}${search}#t=${token}`);
  window.location.reload();
}

export function contextOf(
  tenantApex: string,
  hasAttemptedRef: { readonly current: boolean },
) {
  return {
    tenantApex,
    hasAttempted: hasAttemptedRef.current,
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
