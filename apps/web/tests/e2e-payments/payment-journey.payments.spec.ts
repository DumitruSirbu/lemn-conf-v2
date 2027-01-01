// M22 §13.4 W3b-12, the live half: sign in, start a checkout by `fetch`, complete it, land on the return page, and read
// what the database then holds. See `playwright.payments.config.ts` for what the run needs.
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test, type Page } from "@playwright/test";

import type RomanianCatalogue from "../../src/messages/ro.json";
import { sessionCookieOf } from "../e2e/support/staff-session";
import {
  CONSUMER_HOST,
  ledgerRowsOf,
  orderRowsOf,
  plantBuyer,
  plantConsumerHost,
  removeBuyer,
  removeConsumerHost,
  type Buyer,
  type PlantedHost,
} from "./support/consumer-world";
import { expectTheConsumerHostServed } from "./support/hosts";
import { signingSecretOfThisRun } from "./support/run-environment";
import { JOURNEY_PORT } from "./support/servers";
import { signedEventOf } from "./support/signed-event";

type Locale = "ro" | "ru";

const PACK_ID = "placeholder-10";
const PACK_CREDITS = 10;
const COPIES = 10;

function catalogueOf(locale: Locale): typeof RomanianCatalogue {
  const file = new URL(`../../src/messages/${locale}.json`, import.meta.url);
  return JSON.parse(readFileSync(file, "utf8")) as typeof RomanianCatalogue;
}

const ro = catalogueOf("ro");
const ru = catalogueOf("ru");

// What there is to take away: a `beforeAll` that failed partway has not planted everything.
const planted: { host?: PlantedHost; buyer?: Buyer } = {};
let buyer: Buyer;

test.beforeAll(async () => {
  planted.host = await plantConsumerHost();
  await expectTheConsumerHostServed(JOURNEY_PORT);
  buyer = await plantBuyer();
  planted.buyer = buyer;
});

// The host row goes whatever the buyer's removal does.
test.afterAll(async () => {
  try {
    if (planted.buyer) await removeBuyer(planted.buyer);
  } finally {
    if (planted.host) await removeConsumerHost(planted.host);
  }
});

test.beforeEach(async ({ context, page, baseURL }) => {
  await context.addCookies([
    sessionCookieOf(buyer.sessionValue, baseURL ?? ""),
  ]);
  await page.goto("/ro/account/profile");
  expect(new URL(page.url()).hostname).toBe(CONSUMER_HOST);
  expect(new URL(page.url()).pathname).toBe("/ro/account/profile");
});

async function picture(page: Page, name: string): Promise<void> {
  const directory = process.env.PAYMENT_CAPTURE_DIR?.trim();
  if (!directory) return;
  mkdirSync(directory, { recursive: true });
  const project = test.info().project.name;
  await page.screenshot({ path: join(directory, `${project}-${name}.png`) });
}

/** Starts a checkout as a client would, and answers the address it is sent to and the order's reference. */
async function startCheckout(page: Page, locale: Locale) {
  const answer = await page.evaluate(
    async (body) => {
      const response = await fetch("/api/payments/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      return {
        status: response.status,
        body: (await response.json()) as Record<string, string>,
      };
    },
    { packId: PACK_ID, locale },
  );
  expect(answer.status).toBe(201);
  expect(Object.keys(answer.body)).toEqual(["redirectUrl"]);
  const redirectUrl = answer.body.redirectUrl ?? "";
  const orderRef = new URL(redirectUrl, page.url()).searchParams.get("order");
  expect(redirectUrl).toBe(
    `/${locale}/account/test-payment?order=${orderRef ?? ""}`,
  );
  return { redirectUrl, orderRef: orderRef ?? "" };
}

async function expectHeading(page: Page, title: string): Promise<void> {
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
}

/** The planted pack costs 500 US cents: no form of it may be on a page (D28). */
async function expectNoAmount(page: Page): Promise<void> {
  const words = await page.locator("body").innerText();
  expect(words).not.toMatch(/500|USD|\$|amount/i);
}

async function statusesOfCopies(
  page: Page,
  event: { body: string; headers: Record<string, string> },
  copies: number,
): Promise<number[]> {
  return page.evaluate(
    async ({ body, headers, copies: count }) =>
      Promise.all(
        Array.from({ length: count }, async () => {
          const response = await fetch("/api/payments/callback/mock", {
            method: "POST",
            headers,
            body,
          });
          return response.status;
        }),
      ),
    { ...event, copies },
  );
}

async function signedEventOfOrder(
  orderRef: string,
  status: "succeeded" | "refunded",
) {
  const { providerPaymentId, money } = await orderRowsOf(buyer, orderRef);
  const { body, headers } = signedEventOf({
    secret: signingSecretOfThisRun(),
    payment: { providerPaymentId, orderRef, money },
    status,
  });
  return { body, headers: { ...headers } };
}

test("a completed checkout grants once, however often its event comes, and a refund shows as one", async ({
  page,
}) => {
  const before = await ledgerRowsOf(buyer);
  const { redirectUrl, orderRef } = await startCheckout(page, "ro");
  await page.goto(`/ro/account/credits?order=${orderRef}`);
  await expectHeading(page, ro.accountCredits.confirmingTitle);
  await picture(page, "ro-confirming");

  await page.goto(redirectUrl);
  await expectHeading(page, ro.accountTestPayment.title);
  await expectNoAmount(page);
  await picture(page, "ro-test-payment");
  await page
    .getByRole("button", { name: ro.accountTestPayment.complete })
    .click();

  await page.waitForURL(`**/ro/account/credits?order=${orderRef}`);
  await expectHeading(page, ro.accountCredits.addedTitle);
  await expect(page.getByRole("main")).toContainText(String(PACK_CREDITS));
  await expectNoAmount(page);
  await picture(page, "ro-added");
  const granted = {
    kinds: [...before.kinds, "grant"].sort(),
    balance: before.balance + PACK_CREDITS,
  };
  expect(await ledgerRowsOf(buyer)).toEqual(granted);
  expect(await orderRowsOf(buyer, orderRef)).toMatchObject({
    status: "succeeded",
    credits: PACK_CREDITS,
    eventStatuses: ["succeeded"],
  });

  const again = await signedEventOfOrder(orderRef, "succeeded");
  expect(await statusesOfCopies(page, again, COPIES)).toEqual(
    Array.from({ length: COPIES }, () => 200),
  );
  expect(await ledgerRowsOf(buyer)).toEqual(granted);
  expect((await orderRowsOf(buyer, orderRef)).eventStatuses).toEqual([
    "succeeded",
  ]);

  const refund = await signedEventOfOrder(orderRef, "refunded");
  expect(await statusesOfCopies(page, refund, 1)).toEqual([200]);
  await page.reload();
  await expectHeading(page, ro.accountCredits.refundedTitle);
  await picture(page, "ro-refunded");
  expect(await ledgerRowsOf(buyer)).toEqual({
    kinds: [...granted.kinds, "reversal"].sort(),
    balance: before.balance,
  });
});

test("a declined checkout grants nothing", async ({ page }) => {
  const before = await ledgerRowsOf(buyer);
  const { redirectUrl, orderRef } = await startCheckout(page, "ru");
  await page.goto(redirectUrl);
  await expectHeading(page, ru.accountTestPayment.title);
  await picture(page, "ru-test-payment");

  await page
    .getByRole("button", { name: ru.accountTestPayment.decline })
    .click();

  await page.waitForURL(`**/ru/account/credits?order=${orderRef}`);
  await expectHeading(page, ru.accountCredits.notCompletedTitle);
  await expectNoAmount(page);
  await picture(page, "ru-not-completed");
  expect(await ledgerRowsOf(buyer)).toEqual(before);
  expect((await orderRowsOf(buyer, orderRef)).status).toBe("declined");
});

test("the other states in the other language, for the pictures", async ({
  page,
}) => {
  const pending = await startCheckout(page, "ru");
  await page.goto(`/ru/account/credits?order=${pending.orderRef}`);
  await expectHeading(page, ru.accountCredits.confirmingTitle);
  await picture(page, "ru-confirming");

  await page.goto(pending.redirectUrl);
  await page
    .getByRole("button", { name: ru.accountTestPayment.complete })
    .click();
  await page.waitForURL(`**/ru/account/credits?order=${pending.orderRef}`);
  await expectHeading(page, ru.accountCredits.addedTitle);
  await picture(page, "ru-added");

  const refund = await signedEventOfOrder(pending.orderRef, "refunded");
  expect(await statusesOfCopies(page, refund, 1)).toEqual([200]);
  await page.reload();
  await expectHeading(page, ru.accountCredits.refundedTitle);
  await picture(page, "ru-refunded");

  const declined = await startCheckout(page, "ro");
  await page.goto(declined.redirectUrl);
  await page
    .getByRole("button", { name: ro.accountTestPayment.decline })
    .click();
  await page.waitForURL(`**/ro/account/credits?order=${declined.orderRef}`);
  await expectHeading(page, ro.accountCredits.notCompletedTitle);
  await picture(page, "ro-not-completed");
});

test("an order that is not the buyer's is a 404 on both pages", async ({
  page,
}) => {
  for (const path of ["credits", "test-payment"]) {
    const response = await page.goto(
      `/ro/account/${path}?order=nobody-drew-this-ref1`,
    );

    expect(response?.status()).toBe(404);
    expect(response?.headers()["cache-control"]).toContain("no-store");
    expect(response?.headers()["x-robots-tag"]).toContain("noindex");
  }
});
