import type { Page } from "@playwright/test";

import { expect } from "../../e2e-signup/support/fixtures";
import { expectChallengeAnswered } from "../../e2e-signup/support/form-page";
import { roMessages } from "../../support/romanian-content.e2e";
import { withoutSecrets } from "./redaction";

// What the organization's administrator does on its own host: signing in with the password chosen at the confirmation.

const SESSION_ROUTE = "/api/account/session";

/** The capability that opens the staff area: the session answer names capabilities and never a role. */
export const STAFF_AREA_CAPABILITY = "design.read.any";

/** Types the address and the password on the login page, presses the button, and waits to be taken away from it. */
export async function signInOnLoginPage(
  page: Page,
  { loginUrl, email, password }: SignInAsked,
): Promise<void> {
  await withoutSecrets([password], async () => {
    await page.goto(loginUrl);
    await expect(
      page.getByRole("heading", { name: roMessages.accountLogin.title }),
    ).toBeVisible();
    await page.locator("input[name=email]").fill(email);
    await page.locator("input[name=password]").fill(password);
    await expectChallengeAnswered(page);
    const submit = page.getByRole("button", {
      name: roMessages.accountLogin.submit,
      exact: true,
    });
    await expect(submit).toBeEnabled();
    await submit.click();
    await page.waitForURL((url) => !url.pathname.endsWith("/account/login"));
  });
}

export interface SignInAsked {
  readonly loginUrl: string;
  readonly email: string;
  readonly password: string;
}

export interface SessionOfThePage {
  readonly status: number;
  readonly state: unknown;
  readonly email: unknown;
  readonly capabilities: unknown;
}

/** What the session route says of the browser, asked from the page itself (Node's own client does not reach these hosts). */
export async function sessionOfThePage(page: Page): Promise<SessionOfThePage> {
  return page.evaluate(async (route) => {
    const answer = await fetch(route);
    const body = (await answer.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    return {
      status: answer.status,
      state: body.state,
      email: body.email,
      capabilities: body.capabilities,
    };
  }, SESSION_ROUTE);
}
