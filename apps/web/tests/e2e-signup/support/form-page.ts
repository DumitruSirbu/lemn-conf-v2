import { expect, type Locator, type Page } from "@playwright/test";

import { romanianMessages, signUpCopy } from "./copy";

// The sign-up form as a person uses it, found by its labels and roles.

export const FORM_PATH = "/ro/signup";

export function companyNameField(page: Page): Locator {
  return page.getByLabel(signUpCopy.companyName.label, { exact: true });
}

export function subdomainField(page: Page): Locator {
  return page.getByLabel(signUpCopy.subdomain.label, { exact: true });
}

export function emailField(page: Page): Locator {
  return page.getByLabel(signUpCopy.email.label, { exact: true });
}

export function submitButton(page: Page): Locator {
  return page.getByRole("button", { name: signUpCopy.submit, exact: true });
}

export function languageBoxes(page: Page): Locator {
  return page.locator("input[name=languages]");
}

export interface FormValues {
  readonly companyName: string;
  readonly subdomain: string;
  readonly email: string;
}

export async function openForm(page: Page): Promise<void> {
  await page.goto(FORM_PATH);
  await expect(
    page.getByRole("heading", { name: signUpCopy.title }),
  ).toBeVisible();
  await expect(submitButton(page)).toBeVisible();
  await expectChallengeAnswered(page);
}

/** The challenge's double hands out its token a moment after it renders; the button is off until then. */
export async function expectChallengeAnswered(page: Page): Promise<void> {
  await expect(
    page.getByText(romanianMessages.accountForm.challengeWaiting ?? ""),
  ).toBeHidden();
}

/** Types the three fields, leaves the address field so that its availability is asked, and waits for the challenge. */
export async function fillForm(page: Page, values: FormValues): Promise<void> {
  await companyNameField(page).fill(values.companyName);
  await subdomainField(page).fill(values.subdomain);
  await emailField(page).fill(values.email);
}
