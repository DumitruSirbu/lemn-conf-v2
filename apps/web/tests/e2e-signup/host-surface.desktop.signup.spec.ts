import {
  chooseAndAccept,
  expectReadyForm,
  FIRST_PASSWORD,
  openLink,
  pressConfirm,
} from "./support/confirmation-page";
import { expect, standInForLoginOf, test } from "./support/fixtures";
import { expectOneOrganizationOf } from "./support/organization-facts";
import { rawRequest, type RawAnswer } from "./support/raw-https";
import { servedPolicyOf } from "./support/served-policy";
import { markerOfThisRun, slugOfTheRun } from "./support/run-environment";
import { plantSignUp } from "./support/sign-up-rows";
import {
  hostHeaderOfShop,
  loginUrlOfShop,
  SIGNUP_HOST_HEADER,
} from "./servers";

// W5-S6, what each host answers (plan 4.4, A2, A4, SU-1, SU-6, SU-9), asked of the real server through the https front
// with a `Host` of the spec's choosing. The requests are the browser's `GET`s sent from Node, so nothing about them is
// forged: no `Sec-Fetch-Site` is sent, and none is needed to read a page. The shop is one this run made, by confirming a
// planted sign-up in the browser (two of the run's 20 verify posts), so the paths asked of its host have a real tenant
// to be refused by.

const EMPTY_404 = { status: 404, body: "" } as const;

function expectEmpty404(answer: RawAnswer, what: string): void {
  expect({ status: answer.status, body: answer.body }, what).toEqual(EMPTY_404);
}

async function onSignUpHost(path: string): Promise<RawAnswer> {
  return rawRequest({ hostHeader: SIGNUP_HOST_HEADER, path });
}

test.describe("the sign-up host", () => {
  test("serves its two pages with the policy as served and no report address", async () => {
    for (const [path, isVerify] of [
      ["/ro/signup", false],
      ["/ro/signup/verify", true],
    ] as const) {
      const answer = await onSignUpHost(path);
      expect(answer.status, path).toBe(200);
      const policy = servedPolicyOf(answer.headers);
      expect(policy, path).toContain("upgrade-insecure-requests");
      expect(policy, path).not.toContain("report-uri");
      if (isVerify) {
        expect(answer.headers["referrer-policy"], path).toBe("no-referrer");
      }
    }
  });

  test("answers an empty 404 to every path that is not one of its two pages", async () => {
    for (const path of [
      "/",
      "/ro",
      "/ro/signup/x",
      "/ro/signup/verify/x",
      "/RO/signup",
      "/en/signup",
      "/ro/account/login",
      "/ro/configure",
      "/ro/d/anything",
      "/ro/s/anything",
      "/ro/staff",
      "/api/csp-reports",
      "/api/signup/unknown",
    ]) {
      expectEmpty404(await onSignUpHost(path), path);
    }
  });

  test("sends /ru/signup and /ru/signup/verify to the Romanian page with the same query, and any other /ru path nowhere", async () => {
    for (const [from, to] of [
      ["/ru/signup", "/ro/signup"],
      ["/ru/signup/verify", "/ro/signup/verify"],
      ["/ru/signup?utm=a&x=%C8%99", "/ro/signup?utm=a&x=%C8%99"],
    ] as const) {
      const answer = await onSignUpHost(from);
      expect(answer.status, from).toBe(307);
      const location = new URL(
        String(answer.headers.location),
        "https://signup.invalid",
      );
      const expected = new URL(to, "https://signup.invalid");
      expect(location.pathname, from).toBe(expected.pathname);
      expect([...location.searchParams], from).toEqual([
        ...expected.searchParams,
      ]);
    }
    for (const path of ["/ru", "/ru/signup/x", "/ru/account/login"]) {
      expectEmpty404(await onSignUpHost(path), path);
    }
  });

  test("answers a handler's wrong method as the unmatched route does, with no body", async () => {
    for (const path of [
      "/api/signup/availability",
      "/api/signup/submit",
      "/api/signup/verify/read",
      "/api/signup/verify/confirm",
    ]) {
      const answer = await rawRequest({ hostHeader: SIGNUP_HOST_HEADER, path });
      expect(answer.status, path).toBe(404);
      expect(answer.body, path).toBe("");
    }
  });
});

test.describe("a shop's host and other hosts", () => {
  test("a shop made by this run serves its own pages and never the sign-up pages", async ({
    page,
    context,
    watched,
  }) => {
    const planted = await plantSignUp({ slug: slugOfTheRun("shop") });
    await standInForLoginOf(context, planted.slug, watched);
    await openLink(page, planted.token);
    await expectReadyForm(page);
    await chooseAndAccept(page, FIRST_PASSWORD);
    await pressConfirm(page);
    await page.waitForURL(loginUrlOfShop(planted.slug));
    await expectOneOrganizationOf(planted);
    const shop = hostHeaderOfShop(planted.slug);

    const login = await rawRequest({
      hostHeader: shop,
      path: "/ro/account/login",
    });
    expect(login.status, "the new shop answers on its first request").toBe(200);
    expect(login.body).not.toContain('name="companyName"');

    for (const path of ["/ro/signup", "/ro/signup/verify", "/ro/signup/x"]) {
      const answer = await rawRequest({ hostHeader: shop, path });
      expect(answer.status, `${path} on the shop's host`).toBe(404);
      expect(
        answer.body,
        `${path} is the tenant's page, not a sign-up page`,
      ).not.toContain("companyName");
      expect(answer.body).not.toContain("Turnstile");
    }
    // A Romanian-only shop sends /ru/... to /ro/... as it did before the sign-up pages existed; the page it lands on is
    // the tenant's 404, not the sign-up form.
    const russian = await rawRequest({ hostHeader: shop, path: "/ru/signup" });
    expect(russian.status).toBe(307);
    expect(
      new URL(String(russian.headers.location), "https://shop.invalid")
        .pathname,
    ).toBe("/ro/signup");
    for (const path of [
      "/api/signup/availability",
      "/api/signup/submit",
      "/api/signup/verify/read",
    ]) {
      const answer = await rawRequest({ hostHeader: shop, path });
      expect(answer.status, `${path} on the shop's host`).toBe(404);
      expect(answer.body).toBe("");
    }
  });

  test("a host under the apex that no organization has is a 404, never another shop's page", async () => {
    const unknown = hostHeaderOfShop(`${markerOfThisRun()}-nobody`);
    for (const path of [
      "/ro/account/login",
      "/ro/signup",
      "/api/signup/submit",
    ]) {
      const answer = await rawRequest({ hostHeader: unknown, path });
      expect(answer.status, path).toBe(404);
      expect(answer.body, path).not.toContain("companyName");
    }
  });
});
