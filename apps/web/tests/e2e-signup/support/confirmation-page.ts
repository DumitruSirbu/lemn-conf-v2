import { expect, type Page } from "@playwright/test";

import { signUpCopy } from "./copy";
import type { DrawnToken } from "./sign-up-rows";

// The confirmation page as a person uses it: the mail's link opens it, the password is typed, the terms are ticked and
// the button is pressed. The helpers only drive; every assertion is the spec's.

/** A password that the domain's rule accepts and the breached-password range (answered empty here) does not list. */
export const FIRST_PASSWORD = "bucatarie-verde-2026";
export const SECOND_PASSWORD = "frigider-albastru-2027";

export function verifyPath(token: DrawnToken): string {
  return `/ro/signup/verify#t=${token.value}`;
}

export async function openLink(page: Page, token: DrawnToken): Promise<void> {
  await page.goto(verifyPath(token));
}

export function passwordField(page: Page) {
  return page.locator("input[name=password]");
}

export function consentBox(page: Page) {
  return page.locator("input[name=consent]");
}

export function confirmButton(page: Page) {
  return page.getByRole("button", { name: signUpCopy.confirmation.submit });
}

/** Waits for the link to have been read and the form to be there. */
export async function expectReadyForm(page: Page): Promise<void> {
  await expect(passwordField(page)).toBeVisible();
  await expect(confirmButton(page)).toBeVisible();
}

export async function chooseAndAccept(
  page: Page,
  password: string,
): Promise<void> {
  await passwordField(page).fill(password);
  await page.locator("label:has(input[name=consent])").click();
  await expect(consentBox(page)).toBeChecked();
}

export async function pressConfirm(page: Page): Promise<void> {
  await confirmButton(page).click();
}
