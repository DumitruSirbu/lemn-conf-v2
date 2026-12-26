import {
  askAvailability,
  availabilitySentence,
} from "./support/availability-answers";
import { postSubmission } from "./support/submit-answers";
import { signUpCopy } from "./support/copy";
import {
  capture,
  expect,
  expectCleanContext,
  openWatchedContext,
  test,
} from "./support/fixtures";
import {
  companyNameField,
  expectChallengeAnswered,
  emailField,
  fillForm,
  languageBoxes,
  openForm,
  submitButton,
  subdomainField,
} from "./support/form-page";
import { ownerQuery } from "./support/owner-database";
import { servedPolicyOf } from "./support/served-policy";
import { slugOfTheRun } from "./support/run-environment";
import { heldRowOf, plantSignUp, signUpRowCount } from "./support/sign-up-rows";
import { TENANT_APEX } from "./servers";

// W5-S6, the sign-up form, on a phone (390 x 844, touch), against the real server and the test database. At most 5
// submits for the whole run: this file sends 4 (one from the form, three from the page to the route).

const MINIMUM_TOUCH_TARGET_PX = 44;
const ONE_DAY_SECONDS = 24 * 60 * 60;

test("the form loads on the sign-up host with its fields, within the screen, under the policy as served", async ({
  page,
  watched,
}) => {
  const response = await page.goto("/ro/signup");

  expect(response?.status()).toBe(200);
  const policy = servedPolicyOf(response?.headers() ?? {});
  expect(policy, "the policy is the one served, with its upgrade").toContain(
    "upgrade-insecure-requests",
  );
  expect(policy, "the challenge's frame is allowed").toContain(
    "https://challenges.cloudflare.com",
  );
  expect(
    policy,
    "no report address: the host has no organization to store one",
  ).not.toContain("report-uri");
  await expect(
    page.getByRole("heading", { name: signUpCopy.title }),
  ).toBeVisible();
  await expect(companyNameField(page)).toBeVisible();
  await expect(subdomainField(page)).toBeVisible();
  await expect(emailField(page)).toBeVisible();
  await expect(page.getByText(`.${TENANT_APEX}`)).toBeVisible();
  await expect(page.getByText(signUpCopy.languages.legend)).toBeVisible();
  await expect(languageBoxes(page).first()).toBeChecked();
  await expect(page.getByText("Turnstile (test double)")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "ro");

  const layout = await page.evaluate(() => ({
    overflows: document.documentElement.scrollWidth > window.innerWidth,
    heights: [
      ...document.querySelectorAll<HTMLElement>(
        "input[type=text], input[type=email], button[type=submit]",
      ),
    ].map((element) => element.getBoundingClientRect().height),
  }));
  expect(layout.overflows, "no sideways scroll at 390 px").toBe(false);
  for (const height of layout.heights) {
    expect(height).toBeGreaterThanOrEqual(MINIMUM_TOUCH_TARGET_PX);
  }
  await expectChallengeAnswered(page);
  await capture(page, "form-empty-390");
  expect(watched.posts, "loading the page posts nothing").toEqual([]);
});

test("an address is told free, reserved, invalid or taken (a planted sign-up holds it), by the form and by the route", async ({
  page,
  watched,
}) => {
  const held = await plantSignUp({ slug: slugOfTheRun("held") });
  const free = slugOfTheRun("free");
  await openForm(page);

  await subdomainField(page).fill(free);
  await subdomainField(page).blur();
  await expect(page.getByText(availabilitySentence.available)).toBeVisible();
  await capture(page, "form-address-free-390");

  await subdomainField(page).fill(held.slug);
  await subdomainField(page).blur();
  await expect(page.getByText(availabilitySentence.taken)).toBeVisible();
  await capture(page, "form-address-taken-390");

  await subdomainField(page).fill("admin");
  await subdomainField(page).blur();
  await expect(
    page.getByText(availabilitySentence.reserved).first(),
  ).toBeVisible();
  await capture(page, "form-address-reserved-390");

  await subdomainField(page).fill("ab");
  await subdomainField(page).blur();
  await expect(
    page
      .getByText(signUpCopy.availability.invalid?.split("{")[0] ?? "")
      .first(),
  ).toBeVisible();
  expect(
    watched.posts.filter((path) => path.endsWith("/availability")),
    "a name the form refuses costs no question",
  ).toHaveLength(2);

  expect((await askAvailability(page, free)).body).toEqual({
    status: "available",
  });
  expect((await askAvailability(page, held.slug)).body).toEqual({
    status: "taken",
  });
  expect((await askAvailability(page, "admin")).body).toEqual({
    status: "reserved",
  });
  expect((await askAvailability(page, "ab")).body).toEqual({
    status: "invalid",
  });
  expect((await askAvailability(page, 12)).body).toEqual({ status: "invalid" });
  expect((await askAvailability(page, "x".repeat(41))).body).toEqual({
    status: "invalid",
  });
});

test("empty, malformed and unchosen values are refused beside their fields and nothing is sent", async ({
  page,
  watched,
}) => {
  await openForm(page);

  await submitButton(page).click();
  await expect(
    page.getByText(signUpCopy.errors.companyNameRequired ?? ""),
  ).toBeVisible();
  await expect(
    page.getByText(signUpCopy.errors.subdomainRequired ?? "").first(),
  ).toBeVisible();
  await expect(emailField(page)).toHaveAttribute("aria-invalid", "true");
  await capture(page, "form-refusals-390");

  await fillForm(page, {
    companyName: "Mobila SRL",
    subdomain: slugOfTheRun("refusal"),
    email: "nu-este-o-adresa",
  });
  await submitButton(page).click();
  await expect(emailField(page)).toHaveAttribute("aria-invalid", "true");
  await expect(companyNameField(page)).not.toHaveAttribute(
    "aria-invalid",
    "true",
  );

  await emailField(page).fill("ana@example.test");
  for (const box of await languageBoxes(page).all()) {
    if (await box.isChecked()) await box.uncheck();
  }
  await submitButton(page).click();
  await expect(
    page.getByText(signUpCopy.errors.languagesNoneChosen ?? ""),
  ).toBeVisible();

  await languageBoxes(page).first().check();
  await companyNameField(page).fill("x".repeat(121));
  await submitButton(page).click();
  await expect(companyNameField(page)).toHaveAttribute("aria-invalid", "true");
  expect(
    watched.posts.filter((path) => path.endsWith("/submit")),
    "no refused form is sent",
  ).toEqual([]);
});

test("a real submit holds the name and answers the inbox state; a second one for the same name is told it is taken", async ({
  page,
  browser,
  watched,
}) => {
  const slug = slugOfTheRun("real");
  const email = `${slug}@example.test`;
  await openForm(page);
  await fillForm(page, {
    companyName: "Mobila Reala SRL",
    subdomain: slug,
    email,
  });
  await subdomainField(page).blur();
  await expect(page.getByText(availabilitySentence.available)).toBeVisible();

  await submitButton(page).click();

  await expect(page.locator("strong", { hasText: email })).toBeVisible();
  await expect(submitButton(page)).toHaveCount(0);
  await capture(page, "form-inbox-390");
  expect(watched.posts.filter((path) => path.endsWith("/submit"))).toHaveLength(
    1,
  );
  const held = await heldRowOf(slug);
  expect(held).toMatchObject({
    slug,
    display_name: "Mobila Reala SRL",
    email,
    email_normal_form: email,
    locales: ["ro"],
    default_locale: "ro",
    consumed_at: null,
    organization_id: null,
  });
  expect(String(held?.token_hash)).toMatch(/^[0-9a-f]{64}$/);
  const [lifetime] = await ownerQuery(
    "select extract(epoch from expires_at - created_at)::float8 as seconds from organization_signups where slug = $1::text",
    [slug],
  );
  expect(Number(lifetime?.seconds), "the link lives 24 hours").toBe(
    ONE_DAY_SECONDS,
  );
  expect(await signUpRowCount(slug)).toBe(1);

  const other = await openWatchedContext(browser);
  try {
    const second = await other.context.newPage();
    await openForm(second);
    await fillForm(second, {
      companyName: "Alta SRL",
      subdomain: slug,
      email: `alta-${email}`,
    });
    await subdomainField(second).blur();
    await expect(second.getByText(availabilitySentence.taken)).toBeVisible();
    await capture(second, "form-taken-before-submit-390");
    expect(
      await postSubmission(second, { subdomain: slug, email: `alta-${email}` }),
    ).toEqual({
      status: 409,
      body: { status: "taken" },
    });
    expectCleanContext(other.watched);
  } finally {
    await other.context.close();
  }
  expect(await signUpRowCount(slug), "the name is still held once").toBe(1);
  expect((await heldRowOf(slug))?.email).toBe(email);
});

test("the server refuses again what the form refuses: a reserved address, and a request with no challenge token", async ({
  page,
}) => {
  const slug = slugOfTheRun("again");
  await openForm(page);

  const reserved = await postSubmission(page, {
    subdomain: "admin",
    email: `${slug}@example.test`,
  });
  expect(reserved).toEqual({
    status: 400,
    body: {
      status: "invalid-input",
      issues: [{ field: "subdomain", code: "RESERVED" }],
    },
  });

  const unchallenged = await postSubmission(page, {
    subdomain: slug,
    email: `${slug}@example.test`,
    turnstileToken: "",
  });
  expect(unchallenged).toEqual({
    status: 403,
    body: { status: "challenge-failed" },
  });
  expect(await signUpRowCount(slug), "nothing was held by either").toBe(0);
});
