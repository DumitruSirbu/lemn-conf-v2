import type { Page } from "@playwright/test";

import { PLATFORM_NAME } from "../../../src/signup/platform-name";
import {
  chooseAndAccept,
  expectReadyForm,
  pressConfirm,
} from "../../e2e-signup/support/confirmation-page";
import { expect } from "../../e2e-signup/support/fixtures";
import {
  fillForm,
  openForm,
  subdomainField,
  submitButton,
} from "../../e2e-signup/support/form-page";
import { expectOneOrganizationOf } from "../../e2e-signup/support/organization-facts";
import { FIRST_PASSWORD } from "../../e2e-signup/support/confirmation-page";
import { signUpRowOfToken } from "../../e2e-signup/support/sign-up-rows";
import {
  hostOfShop,
  INVENTED_GOOGLE_EMAIL,
  originOfShop,
  SIGNUP_HOST,
  SIGNUP_ORIGIN,
} from "../servers";
import {
  senderOf,
  verifyLinkOf,
  waitForMessages,
  type VerifyLink,
} from "./mail";
import { withoutSecrets } from "./redaction";

// Steps 1 and 2 of the journey, as a person takes them: the form, the mail, the link out of the mail, the password, and
// the first sign-in. The assertions are the facts the plan names (the mail's sender, its one recipient, its link), each
// as a boolean or a count so that a failure quotes no link.

export interface SignUpAsked {
  readonly slug: string;
  readonly companyName: string;
  readonly email: string;
}

/** Submits the form on the sign-up host and waits for the inbox state. */
export async function submitSignUpForm(
  page: Page,
  asked: SignUpAsked,
): Promise<void> {
  await openForm(page);
  await fillForm(page, {
    companyName: asked.companyName,
    subdomain: asked.slug,
    email: asked.email,
  });
  await subdomainField(page).blur();
  await submitButton(page).click();
  await expect(page.locator("strong", { hasText: asked.email })).toBeVisible();
  await expect(submitButton(page)).toHaveCount(0);
}

/**
 * The mail the sign-up sent, proved to be what the plan says: the real adapter's login and envelope, the platform's name
 * on the mailbox, one recipient who is the person who asked, and exactly one link, on the sign-up host, whose token is the
 * one the sign-up's own row holds. `mailsSentSoFar` is how many the double holds in all, this one included, so that a mail
 * that was sent twice, or one that went to someone else, is found.
 */
export async function readTheSignUpMail(
  asked: SignUpAsked,
  mailsSentSoFar: number,
): Promise<VerifyLink> {
  const messages = await waitForMessages(mailsSentSoFar);
  expect(messages.length, "no mail was sent but the sign-ups'").toBe(
    mailsSentSoFar,
  );
  const mine = messages.filter((candidate) =>
    candidate.recipients.includes(asked.email),
  );
  expect(mine.length, "one mail to the person who asked").toBe(1);
  const [message] = mine;
  if (message === undefined) throw new Error("no mail was sent");
  const sender = senderOf(message.headers.from?.[0]);
  expect(sender?.name, "the platform's name on the sender").toBe(PLATFORM_NAME);
  expect(sender?.address, "the one mailbox").toBe(INVENTED_GOOGLE_EMAIL);
  expect(message.login, "the adapter logged in as the invented mailbox").toBe(
    INVENTED_GOOGLE_EMAIL,
  );
  expect(message.envelopeFrom).toBe(INVENTED_GOOGLE_EMAIL);
  expect(message.recipients, "one recipient, the person who asked").toEqual([
    asked.email,
  ]);
  expect(message.headers.to).toEqual([asked.email]);
  expect(message.headers.cc, "no copy").toBeUndefined();
  expect(message.headers.bcc, "no blind copy").toBeUndefined();
  expect(message.headers["reply-to"], "nobody answers it").toBeUndefined();
  const link = verifyLinkOf(message);
  expect(link, "the mail holds exactly one link with a token").toBeDefined();
  if (link === undefined) throw new Error("the mail holds no usable link");
  const url = new URL(link.url);
  expect(url.origin, "the link is on the sign-up host").toBe(SIGNUP_ORIGIN);
  expect(url.hostname).toBe(SIGNUP_HOST);
  expect(url.pathname).toBe("/ro/signup/verify");
  const row = await signUpRowOfToken(link.token);
  expect(row?.slug, "the link's token is the held sign-up's").toBe(asked.slug);
  expect(row?.consumed_at ?? null, "not yet confirmed").toBeNull();
  return link;
}

/** Opens the mail's own link, as the mail wrote it, and waits for the confirmation form. */
export async function openTheMailsLink(
  page: Page,
  link: VerifyLink,
): Promise<void> {
  await withoutSecrets([link.url, link.token.value], async () => {
    await page.goto(link.url);
    await expectReadyForm(page);
    expect(
      page.url() === `${SIGNUP_ORIGIN}/ro/signup/verify`,
      "the token left the address at once",
    ).toBe(true);
  });
}

/** Chooses the password, accepts the terms and confirms; the browser is sent to the new organization's own login. */
export async function confirmWithPassword(
  page: Page,
  password: string,
  loginUrl: string,
): Promise<void> {
  await withoutSecrets([password], async () => {
    await chooseAndAccept(page, password);
    await pressConfirm(page);
    await page.waitForURL(loginUrl);
  });
}

export interface SignedUp {
  readonly link: VerifyLink;
  readonly organizationId: number;
}

/**
 * One organization through the real pages: the form, the mail and its link, the confirmation, and what the confirmation
 * must have made. `mailsSentSoFar` counts this sign-up's mail.
 */
export async function signUpThroughThePages(
  page: Page,
  asked: SignUpAsked,
  mailsSentSoFar: number,
): Promise<SignedUp> {
  const loginUrl = `${originOfShop(asked.slug)}/ro/account/login`;
  await submitSignUpForm(page, asked);
  const link = await readTheSignUpMail(asked, mailsSentSoFar);
  await openTheMailsLink(page, link);
  await confirmWithPassword(page, FIRST_PASSWORD, loginUrl);
  expect(page.url() === loginUrl, "the browser was sent to the new login").toBe(
    true,
  );
  const facts = await expectOneOrganizationOf({
    ...asked,
    displayName: asked.companyName,
    token: link.token,
  });
  expect(facts.domains).toEqual([hostOfShop(asked.slug)]);
  const organizationId = facts.organizationId ?? 0;
  expect(organizationId, "an organization of its own").toBeGreaterThan(2);
  return { link, organizationId };
}
