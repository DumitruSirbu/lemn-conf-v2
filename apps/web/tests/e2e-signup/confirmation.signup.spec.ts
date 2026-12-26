import {
  chooseAndAccept,
  confirmButton,
  consentBox,
  expectReadyForm,
  FIRST_PASSWORD,
  openLink,
  passwordField,
  pressConfirm,
  SECOND_PASSWORD,
} from "./support/confirmation-page";
import { linkGoneTitle, signUpCopy } from "./support/copy";
import {
  capture,
  expect,
  expectCleanContext,
  openWatchedContext,
  standInForLoginOf,
  test,
} from "./support/fixtures";
import {
  administratorHashIsOf,
  expectNothingMadeFor,
  expectOneOrganizationOf,
  expectSignUpConsumedInto,
  expectTokenInNoRequest,
} from "./support/organization-facts";
import { slugOfTheRun } from "./support/run-environment";
import {
  drawToken,
  plantSignUp,
  type PlantedSignUp,
} from "./support/sign-up-rows";
import { loginUrlOfShop, SIGNUP_ORIGIN, TENANT_APEX } from "./servers";

// W5-S6, the confirmation, on a phone (390 x 844, touch). Every spec plants a sign-up row as the owner with the hash of a
// token it drew, opens the mail's link, and looks at what the page did and at what the database holds afterwards. The
// browser is sent to the login address of the new organization and is not allowed to follow it: the address has no port,
// so a stand-in answers it. At most 20 verify posts for the whole run: this file sends 14 and the desktop file 2.

test.describe.configure({ mode: "serial" });

let confirmed: PlantedSignUp;

test("confirming a live link makes the organization once and sends the browser to its https login", async ({
  page,
  context,
  watched,
}) => {
  confirmed = await plantSignUp({ slug: slugOfTheRun("happy") });
  const login = loginUrlOfShop(confirmed.slug);
  await standInForLoginOf(context, confirmed.slug, watched);

  await openLink(page, confirmed.token);
  await expectReadyForm(page);
  const summary = page.locator("dl");
  await expect(summary).toContainText(confirmed.displayName);
  await expect(summary).toContainText(confirmed.email);
  await expect(summary).toContainText(`${confirmed.slug}.${TENANT_APEX}`);
  expect(page.url(), "the token left the address at once").toBe(
    `${SIGNUP_ORIGIN}/ro/signup/verify`,
  );
  await capture(page, "confirmation-ready-390");

  await chooseAndAccept(page, FIRST_PASSWORD);
  await pressConfirm(page);
  await page.waitForURL(login);

  // What the browser asked for, which only the server's answer names: the page builds no address of its own. The answer's
  // body cannot be read here, because the browser drops it as it leaves the page.
  expect(watched.loginHits).toEqual([
    `https://${confirmed.slug}.${TENANT_APEX}/ro/account/login`,
  ]);
  expect(watched.verifyPosts).toEqual(["read", "confirm"]);
  const facts = await expectOneOrganizationOf(confirmed);
  await expectSignUpConsumedInto(confirmed, facts.organizationId);
  expect(await administratorHashIsOf(facts, FIRST_PASSWORD)).toBe(true);
  expect(await administratorHashIsOf(facts, SECOND_PASSWORD)).toBe(false);
  expectTokenInNoRequest(confirmed.token, watched);
});

test("the same link opened again goes to the login and makes nothing more", async ({
  page,
  context,
  watched,
}) => {
  const login = loginUrlOfShop(confirmed.slug);
  await standInForLoginOf(context, confirmed.slug, watched);
  const before = await expectOneOrganizationOf(confirmed);

  await openLink(page, confirmed.token);
  await page.waitForURL(login);

  expect(watched.verifyPosts, "one read, no confirmation").toEqual(["read"]);
  const after = await expectOneOrganizationOf(confirmed);
  expect(after.administrators).toEqual(before.administrators);
  expect(
    await administratorHashIsOf(after, FIRST_PASSWORD),
    "the first password still stands",
  ).toBe(true);
  expectTokenInNoRequest(confirmed.token, watched);
});

test("an expired link says so, offers to begin again and makes nothing", async ({
  page,
  watched,
}) => {
  const expired = await plantSignUp({
    slug: slugOfTheRun("expired"),
    ageHours: 25,
  });

  await openLink(page, expired.token);

  await expect(
    page.getByRole("heading", { name: linkGoneTitle }),
  ).toBeVisible();
  await expect(
    page.getByText(signUpCopy.confirmation.expiredBody),
  ).toBeVisible();
  await expect(passwordField(page)).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: signUpCopy.startAgain }),
  ).toHaveAttribute("href", "/ro/signup");
  await capture(page, "confirmation-expired-390");
  expect(watched.verifyPosts).toEqual(["read"]);
  await expectNothingMadeFor(expired);
  expectTokenInNoRequest(expired.token, watched);
});

test("a link no one made is answered as an expired link, an address with no token asks for the mail's link to be opened again, and a damaged one is told as not complete", async ({
  page,
  watched,
}) => {
  await openLink(page, drawToken());
  await expect(
    page.getByText(signUpCopy.confirmation.expiredBody),
  ).toBeVisible();
  expect(watched.verifyPosts, "a well-formed token is read once").toEqual([
    "read",
  ]);

  const { title, reopenBody, expiredBody } = signUpCopy.confirmation;
  for (const { address, heading, shown, absent } of [
    {
      address: "/ro/signup/verify",
      heading: title,
      shown: reopenBody,
      absent: expiredBody,
    },
    {
      address: "/ro/signup/verify#t=abc",
      heading: linkGoneTitle,
      shown: expiredBody,
      absent: reopenBody,
    },
    {
      address: "/ro/signup/verify#t=",
      heading: linkGoneTitle,
      shown: expiredBody,
      absent: reopenBody,
    },
  ]) {
    await page.goto(address);
    await expect(
      page.getByRole("heading", { name: heading, exact: true }),
    ).toBeVisible();
    await expect(page.getByText(shown)).toBeVisible();
    await expect(page.getByText(absent)).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: signUpCopy.startAgain }),
    ).toHaveAttribute("href", "/ro/signup");
  }
  expect(
    watched.verifyPosts,
    "nothing was asked for an address with no good token",
  ).toEqual(["read"]);
});

test("an unticked box and a short password are refused beside their fields, and the link still works", async ({
  page,
  context,
  watched,
}) => {
  const planted = await plantSignUp({ slug: slugOfTheRun("refused") });
  await standInForLoginOf(context, planted.slug, watched);
  await openLink(page, planted.token);
  await expectReadyForm(page);

  await passwordField(page).fill(FIRST_PASSWORD);
  await pressConfirm(page);
  await expect(
    page.getByText(signUpCopy.confirmation.errors.consentNotGiven ?? ""),
  ).toBeVisible();
  await capture(page, "confirmation-no-consent-390");
  await expectNothingMadeFor(planted);

  await passwordField(page).fill("scurta");
  await page.locator("label:has(input[name=consent])").click();
  await expect(consentBox(page)).toBeChecked();
  await pressConfirm(page);
  await expect(page.locator("[aria-invalid=true]").first()).toBeVisible();
  await capture(page, "confirmation-short-password-390");
  await expectNothingMadeFor(planted);

  await passwordField(page).fill(FIRST_PASSWORD);
  await pressConfirm(page);
  await page.waitForURL(loginUrlOfShop(planted.slug));
  await expectOneOrganizationOf(planted);
  expect(watched.verifyPosts.filter((kind) => kind === "read")).toHaveLength(1);
  expectTokenInNoRequest(planted.token, watched);
});

test("two browsers confirming one link at once, with two passwords, make one organization", async ({
  browser,
}) => {
  const planted = await plantSignUp({ slug: slugOfTheRun("race") });
  const login = loginUrlOfShop(planted.slug);
  const first = await openWatchedContext(browser);
  const second = await openWatchedContext(browser);
  try {
    const pages = [
      await first.context.newPage(),
      await second.context.newPage(),
    ] as const;
    await standInForLoginOf(first.context, planted.slug, first.watched);
    await standInForLoginOf(second.context, planted.slug, second.watched);
    await Promise.all(pages.map((page) => openLink(page, planted.token)));
    await Promise.all(pages.map((page) => expectReadyForm(page)));
    await chooseAndAccept(pages[0], FIRST_PASSWORD);
    await chooseAndAccept(pages[1], SECOND_PASSWORD);

    await Promise.all(pages.map((page) => pressConfirm(page)));
    await Promise.all(pages.map((page) => page.waitForURL(login)));

    expect(first.watched.loginHits).toEqual([login]);
    expect(second.watched.loginHits).toEqual([login]);
    expect(first.watched.verifyPosts).toEqual(["read", "confirm"]);
    expect(second.watched.verifyPosts).toEqual(["read", "confirm"]);
    const facts = await expectOneOrganizationOf(planted);
    await expectSignUpConsumedInto(planted, facts.organizationId);
    const matches = [
      await administratorHashIsOf(facts, FIRST_PASSWORD),
      await administratorHashIsOf(facts, SECOND_PASSWORD),
    ];
    expect(
      matches.filter(Boolean),
      "the stored hash is of exactly one of the two passwords",
    ).toHaveLength(1);
    expectTokenInNoRequest(planted.token, first.watched);
    expectTokenInNoRequest(planted.token, second.watched);
    expectCleanContext(first.watched);
    expectCleanContext(second.watched);
  } finally {
    await first.context.close();
    await second.context.close();
  }
});

test("the link opened again in the tab that holds the page starts it over, and back and forward show no token", async ({
  page,
  watched,
}) => {
  const planted = await plantSignUp({ slug: slugOfTheRun("reopen") });
  await openLink(page, planted.token);
  await expectReadyForm(page);
  await passwordField(page).fill("ceva-scris-deja");
  await page.locator("label:has(input[name=consent])").click();
  await expect(consentBox(page)).toBeChecked();

  await page.evaluate((hash) => {
    window.location.hash = hash;
  }, `#t=${planted.token.value}`);

  await expect
    .poll(() => watched.verifyPosts.length, "a new read went out")
    .toBe(2);
  await expectReadyForm(page);
  await expect(passwordField(page), "what was typed is cleared").toHaveValue(
    "",
  );
  await expect(consentBox(page), "the terms are unticked").not.toBeChecked();
  await expect.poll(() => page.url()).toBe(`${SIGNUP_ORIGIN}/ro/signup/verify`);

  await page.goto("/ro/signup");
  await expect(confirmButton(page)).toHaveCount(0);
  for (const direction of ["back", "forward", "back"] as const) {
    await (direction === "back" ? page.goBack() : page.goForward());
    expect(page.url(), `after ${direction}`).not.toContain(planted.token.value);
    expect(page.url(), `after ${direction}`).not.toContain("#");
    expect(await page.content()).not.toContain(planted.token.value);
    expect(
      await page.evaluate(() => JSON.stringify(window.history.state)),
    ).not.toContain(planted.token.value);
  }
  expect(watched.verifyPosts).not.toContain("confirm");
  expectTokenInNoRequest(planted.token, watched);
  await expectNothingMadeFor(planted);
});
