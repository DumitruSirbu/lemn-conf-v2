import { createTranslator } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { currentPrivacyNoticeVersion } from "@/account/privacy-notice-version";

import roMessages from "../../src/messages/ro.json";
import {
  APPLICATION_DATABASE_PLACEHOLDER,
  PROVISIONING_DATABASE_PLACEHOLDER,
  SIGNUP_HOST_VALUE,
  TENANT_APEX_VALUE,
} from "../support/signup-surface-baseline";

/**
 * M23 W5-S5, adversarial pass over the verify page's own checks (plan D4, SU-2): the language is exactly `ro`, the host is
 * the sign-up host in the resolver's form, and any other value is the framework's 404 before a word is read.
 */

const requestHeaders = vi.hoisted(() => ({ current: new Headers() }));
const asked = vi.hoisted(() => ({ translations: 0, resolver: 0 }));

vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(requestHeaders.current),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: () => Promise.resolve(),
}));
vi.mock("next-intl/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next-intl/server")>()),
  getTranslations: ({ locale }: { locale: "ro" | "ru" }) => {
    asked.translations += 1;
    return Promise.resolve(createTranslator({ locale, messages: roMessages }));
  },
}));
vi.mock("@/lib/server/organization/request-organization", () => ({
  resolveRequestOrganization: () => {
    asked.resolver += 1;
    return Promise.reject(new Error("resolver"));
  },
  organizationOfHeaders: () => {
    asked.resolver += 1;
    return Promise.reject(new Error("resolver"));
  },
}));

const { default: VerifyPage, generateMetadata } = await import(
  "../../src/app/(platform)/[locale]/signup/verify/page"
);

const NOT_FOUND = "NEXT_HTTP_ERROR_FALLBACK;404";
const paramsOf = (locale: string) => ({ params: Promise.resolve({ locale }) });

async function digestOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
    return undefined;
  } catch (failure) {
    return (failure as { digest?: unknown }).digest;
  }
}

beforeEach(() => {
  asked.translations = 0;
  asked.resolver = 0;
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubEnv("TRUSTED_HOST_SOURCE", "host");
  vi.stubEnv("PLATFORM_SIGNUP_HOST", SIGNUP_HOST_VALUE);
  vi.stubEnv("TENANT_APEX", TENANT_APEX_VALUE);
  vi.stubEnv("DATABASE_URL", APPLICATION_DATABASE_PLACEHOLDER);
  vi.stubEnv("PROVISIONING_DATABASE_URL", PROVISIONING_DATABASE_PLACEHOLDER);
  requestHeaders.current = new Headers({ host: SIGNUP_HOST_VALUE });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the language the page is asked for", () => {
  it.each([
    "RO",
    "Ro",
    "rO",
    "ru",
    "RU",
    "en",
    "",
    " ro",
    "ro ",
    "ro/",
    "ro\u0000",
    "%72o",
    "r\u043e",
    "ro.",
    "ro%20",
    "_unmatched",
    "signup",
  ])(
    "%j is the framework's 404 for the page and its title, with no word read and no organization asked",
    async (locale) => {
      expect(await digestOf(VerifyPage(paramsOf(locale)))).toBe(NOT_FOUND);
      expect(await digestOf(generateMetadata(paramsOf(locale)))).toBe(
        NOT_FOUND,
      );
      expect(asked).toEqual({ translations: 0, resolver: 0 });
    },
  );

  it("serves exactly ro", async () => {
    const element = await VerifyPage(paramsOf("ro"));
    expect(element.props).toEqual({
      termsVersion: currentPrivacyNoticeVersion(),
      tenantApex: TENANT_APEX_VALUE,
    });
    expect(asked.resolver).toBe(0);
  });
});

describe("the host the page is asked on", () => {
  it.each([
    [`acme.${TENANT_APEX_VALUE}`, false],
    [TENANT_APEX_VALUE, false],
    [`${SIGNUP_HOST_VALUE}.evil.example`, false],
    [`x.${SIGNUP_HOST_VALUE}`, false],
    ["", false],
    [SIGNUP_HOST_VALUE.toUpperCase(), true],
    [`${SIGNUP_HOST_VALUE}.`, true],
    [`${SIGNUP_HOST_VALUE}:4330`, true],
  ])("a Host of %j is served: %s", async (host, isServed) => {
    requestHeaders.current = new Headers({ host });
    requestHeaders.current.set("x-forwarded-host", SIGNUP_HOST_VALUE);

    const digest = await digestOf(VerifyPage(paramsOf("ro")));

    expect(digest === undefined).toBe(isServed);
    if (!isServed) expect(digest).toBe(NOT_FOUND);
  });

  it("is 404 when the request names no host at all", async () => {
    requestHeaders.current = new Headers();
    expect(await digestOf(VerifyPage(paramsOf("ro")))).toBe(NOT_FOUND);
  });
});
