import type { BrowserContext, Page } from "@playwright/test";

import {
  contactDocumentPath,
  expectDoneShown,
  fillTheWholeForm,
  openContactPage,
  pressTheCallToAction,
  waitForTheLeastFormTime,
} from "../../e2e/support/contact-page";
import { FIRST_PASSWORD } from "../../e2e-signup/support/confirmation-page";
import { expect } from "../../e2e-signup/support/fixtures";
import {
  expectChallengeAnswered,
  fillForm,
  openForm,
  subdomainField,
  submitButton,
} from "../../e2e-signup/support/form-page";
import { expectOneOrganizationOf } from "../../e2e-signup/support/organization-facts";
import {
  linksIn,
  messagesInTheDouble,
  type DoubleMessage,
} from "../../e2e-signup-journey/support/mail";
import { withoutSecrets } from "../../e2e-signup-journey/support/redaction";
import {
  confirmWithPassword,
  openTheMailsLink,
  readTheSignUpMail,
  type SignUpAsked,
} from "../../e2e-signup-journey/support/sign-up-steps";
import { originOfShop } from "../../e2e-signup-journey/servers";
import { roMessages } from "../../support/romanian-content.e2e";

// The lifecycle of the M20 W3 plan's section 5, as the people of a new organization take it. Nothing here answers a
// request for the server: the preset is saved by the real route.

const PRESET_NAME = "First run preset";
const CLIENT_PASSWORD = "first-run-client-password-7431";
const CUSTOMER = {
  name: "Ion Testul",
  phone: "069123456",
  locality: "Chisinau",
};
const CREATED = 201;
const DESIGN_ADDRESS = /\/ro\/d\/[^/?]+$/;
const PRESET_SAVE_PATH = /^\/api\/designs\/[^/]+\/preset$/;
const SAVE_WAIT_MS = 30_000;
const MAIL_WAIT_MS = 30_000;
const PANEL_STEP = '[data-testid="getting-started-panel"] li';

export type PanelStep = "prices" | "preset" | "share";

type PresetIdWindow = Window & { firstRunPresetId?: string };

/**
 * The sign-up through the real pages, offering both languages: the form arrives with Romanian alone, and the census
 * visits every page in Russian too.
 */
export async function signUpInBothLanguages(
  page: Page,
  asked: SignUpAsked,
): Promise<number> {
  await openForm(page);
  await fillForm(page, {
    companyName: asked.companyName,
    subdomain: asked.slug,
    email: asked.email,
  });
  await page.locator("input[name=languages][value=ru]").check();
  await subdomainField(page).blur();
  await submitButton(page).click();
  await expect(page.locator("strong", { hasText: asked.email })).toBeVisible();
  const link = await readTheSignUpMail(asked, 1);
  await openTheMailsLink(page, link);
  await confirmWithPassword(
    page,
    FIRST_PASSWORD,
    `${originOfShop(asked.slug)}/ro/account/login`,
  );
  const facts = await expectOneOrganizationOf({
    ...asked,
    displayName: asked.companyName,
    token: link.token,
  });
  return facts.organizationId ?? 0;
}

/** Waits for the list's own answer first: until then no step is drawn, and "gone" would pass for nothing. */
export async function expectPanelSteps(
  page: Page,
  steps: readonly PanelStep[],
): Promise<void> {
  await expect(
    page
      .getByTestId("staff-kitchens-empty")
      .or(page.getByTestId("staff-kitchen-row"))
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  await expect
    .poll(() =>
      page
        .locator(PANEL_STEP)
        .evaluateAll((items) =>
          items.map((item) => item.getAttribute("data-testid")),
        ),
    )
    .toEqual(steps.map((step) => `getting-started-${step}`));
}

/** The administrator presses the preset step's link, composes the kitchen of `roomQuery` and saves it as a preset. */
export async function saveAPresetFromThePanel(
  page: Page,
  shop: string,
  roomQuery: string,
): Promise<string> {
  await page.goto(`${shop}/ro/staff/kitchens`);
  await page.getByTestId("getting-started-preset").getByRole("link").click();
  await page.waitForURL(`${shop}/ro/configurator/room`);
  await composeFrom(page, roomQuery);
  await page.waitForURL(DESIGN_ADDRESS);
  await page.getByTestId("save-as-preset").click();
  await page.getByTestId("save-as-preset-name").fill(PRESET_NAME);
  const confirm = page.getByTestId("save-as-preset-confirm");
  await expect(confirm).toBeEnabled();
  await keepThePresetIdInThePage(page);
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      PRESET_SAVE_PATH.test(new URL(response.url()).pathname),
    { timeout: SAVE_WAIT_MS },
  );
  await confirm.click();
  const answer = await saved;
  expect(answer.status(), "the preset is saved by the real route").toBe(
    CREATED,
  );
  const id = await presetIdKeptByThePage(page);
  await expect(page.getByTestId("save-as-preset-dialog")).toBeHidden();
  return id;
}

/**
 * The application never reads the body of a successful save, and Chromium then never hands it to Playwright: its
 * `response.json()` waits for ever. So the page reads a copy of the answer itself; the real route still answers.
 */
async function keepThePresetIdInThePage(page: Page): Promise<void> {
  await page.evaluate((savePath) => {
    const send = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const response = await send(input, init);
      const address = input instanceof Request ? input.url : input;
      const { pathname } = new URL(address, location.href);
      if (init?.method === "POST" && new RegExp(savePath).test(pathname)) {
        void response
          .clone()
          .json()
          .then(({ id }: { id: string }) => {
            (window as PresetIdWindow).firstRunPresetId = id;
          })
          // A refusal that is no JSON is told by its status; unhandled here, it would read as a fault of the page.
          .catch(() => undefined);
      }
      return response;
    };
  }, PRESET_SAVE_PATH.source);
}

async function presetIdKeptByThePage(page: Page): Promise<string> {
  const read = () =>
    page.evaluate(() => (window as PresetIdWindow).firstRunPresetId ?? "");
  await expect.poll(read, { message: "the saved preset's id" }).not.toBe("");
  return read();
}

/** The link exactly as the panel shows it, opened by a browser with no session: Step 1 there offers the preset. */
export async function expectTheSharedLinkToOfferThePreset(
  page: Page,
  asShown: string,
  {
    shop,
    roomQuery,
    presetId,
  }: { shop: string; roomQuery: string; presetId: string },
): Promise<void> {
  await page.goto(asShown);
  await expect(page.getByTestId("room-continue")).toBeVisible();
  const landed = new URL(page.url());
  expect(landed.origin, "on the organization's host").toBe(shop);
  expect(landed.pathname, "on Step 1").toBe("/ro/configurator/room");
  await composeFrom(page, roomQuery);
  await expect(
    page.locator(
      `[data-testid="room-preset-card"][data-preset-id="${presetId}"]`,
    ),
  ).toBeVisible();
}

export async function sendTheKitchen(
  page: Page,
  shop: string,
  designId: string,
): Promise<void> {
  const { drawnAtMs } = await openContactPage(
    page,
    `${shop}${contactDocumentPath("ro", designId)}`,
  );
  await waitForTheLeastFormTime(drawnAtMs);
  await fillTheWholeForm(page, CUSTOMER);
  await pressTheCallToAction(page);
  await expectDoneShown(page, "ro", designId);
}

/** The token of the view-only link in the notice the shop was sent, or nothing where no notice carries one. */
export async function sentKitchenTokenMailedTo(
  address: string,
): Promise<string | undefined> {
  const link = await mailedLinkTo(address, (url) =>
    url.pathname.startsWith("/ro/s/"),
  );
  return link?.pathname.split("/").at(-1);
}

/** A client registers, opens the link out of the mail and confirms with the password; the context is then signed in. */
export async function registerAClient(
  page: Page,
  context: BrowserContext,
  { shop, email }: { shop: string; email: string },
): Promise<Awaited<ReturnType<BrowserContext["storageState"]>>> {
  await page.goto(`${shop}/ro/account/register`);
  await withoutSecrets([CLIENT_PASSWORD], async () => {
    await page.locator("input[name=email]").fill(email);
    await page.locator("input[name=password]").fill(CLIENT_PASSWORD);
    await expectChallengeAnswered(page);
    await press(page, roMessages.accountRegister.submit);
  });
  const link = await mailedLinkTo(email, (url) =>
    url.pathname.endsWith("/account/verify-email"),
  );
  if (link === undefined) {
    throw new Error("first run: no verification mail reached the client");
  }
  await withoutSecrets([link.href, link.hash, CLIENT_PASSWORD], async () => {
    await page.goto(link.href);
    await page.locator("input[name=password]").fill(CLIENT_PASSWORD);
    await expectChallengeAnswered(page);
    await press(page, roMessages.accountVerify.submit);
    await expect(
      page.getByRole("heading", {
        name: roMessages.accountVerify.confirmedTitle,
      }),
    ).toBeVisible();
  });
  return context.storageState();
}

/** Fills Step 1 from the address, on the host the page is already on, and presses Continue. */
async function composeFrom(page: Page, roomQuery: string): Promise<void> {
  const address = new URL(page.url());
  address.search = roomQuery;
  await page.goto(address.href);
  await page.getByTestId("room-continue").click();
}

async function press(page: Page, name: string): Promise<void> {
  const button = page.getByRole("button", { name, exact: true });
  await expect(button).toBeEnabled();
  await button.click();
}

async function mailedLinkTo(
  address: string,
  isTheOne: (url: URL) => boolean,
): Promise<URL | undefined> {
  const deadline = Date.now() + MAIL_WAIT_MS;
  for (;;) {
    const link = linksOfMailsTo(address, await messagesInTheDouble()).find(
      isTheOne,
    );
    if (link !== undefined || Date.now() > deadline) return link;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

function linksOfMailsTo(
  address: string,
  messages: readonly DoubleMessage[],
): URL[] {
  return messages
    .filter((message) => message.recipients.includes(address))
    .flatMap(linksIn);
}
