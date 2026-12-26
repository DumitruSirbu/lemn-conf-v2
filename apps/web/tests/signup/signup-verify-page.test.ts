import { createTranslator } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { currentPrivacyNoticeVersion } from "@/account/privacy-notice-version";
import { resolveSignUpCopy } from "@/i18n/content";
import { SignUpConfirmation } from "@/signup/signup-confirmation";

import roMessages from "../../src/messages/ro.json";
import {
  APPLICATION_DATABASE_PLACEHOLDER,
  PROVISIONING_DATABASE_PLACEHOLDER,
  SIGNUP_HOST_VALUE,
  TENANT_APEX_VALUE,
} from "../support/signup-surface-baseline";

/**
 * M23 W5-S5, plan D4 and SU-2's page half: the confirmation page checks the surface and the request's own host itself,
 * and a request that fails any check is the framework's 404 before a word is read, a header is asked for in a deployment
 * that names no host source, or an organization is resolved. Served, it is a shell that hands one client screen the
 * version of the terms and the apex, and no token, address or name of anyone.
 */

const requestHeaders = vi.hoisted(() => ({
  current: new Headers(),
  reads: 0,
}));
const resolverCalls = vi.hoisted(() => ({ count: 0 }));
const translationsAsked = vi.hoisted(() => ({ locales: [] as string[] }));

vi.mock("next/headers", () => ({
  headers: () => {
    requestHeaders.reads += 1;
    return Promise.resolve(requestHeaders.current);
  },
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: () => Promise.resolve(),
}));
vi.mock("next-intl/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next-intl/server")>()),
  getTranslations: ({ locale }: { locale: "ro" | "ru" }) => {
    translationsAsked.locales.push(locale);
    return Promise.resolve(createTranslator({ locale, messages: roMessages }));
  },
}));
vi.mock("@/lib/server/organization/request-organization", () => ({
  resolveRequestOrganization: () => {
    resolverCalls.count += 1;
    return Promise.reject(new Error("the page asked for an organization"));
  },
  organizationOfHeaders: () => {
    resolverCalls.count += 1;
    return Promise.reject(new Error("the page asked for an organization"));
  },
}));

const { default: VerifyPage, generateMetadata } = await import(
  "../../src/app/(platform)/[locale]/signup/verify/page"
);

const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404";

function useSurface(
  overrides: Readonly<Record<string, string | undefined>> = {},
): void {
  const environment: Record<string, string | undefined> = {
    TRUSTED_HOST_SOURCE: "host",
    PLATFORM_SIGNUP_HOST: SIGNUP_HOST_VALUE,
    TENANT_APEX: TENANT_APEX_VALUE,
    DATABASE_URL: APPLICATION_DATABASE_PLACEHOLDER,
    PROVISIONING_DATABASE_URL: PROVISIONING_DATABASE_PLACEHOLDER,
    ...overrides,
  };
  for (const [name, value] of Object.entries(environment)) {
    vi.stubEnv(name, value);
  }
}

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
  requestHeaders.reads = 0;
  resolverCalls.count = 0;
  translationsAsked.locales = [];
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  requestHeaders.current = new Headers({ host: SIGNUP_HOST_VALUE });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the page, with the surface on and the request on the sign-up host", () => {
  it("hands the screen the version of the terms it shows and the apex, and nothing of an organization", async () => {
    useSurface();

    const element = await VerifyPage(paramsOf("ro"));

    expect(element.type).toBe(SignUpConfirmation);
    expect(element.props).toEqual({
      termsVersion: currentPrivacyNoticeVersion(),
      tenantApex: TENANT_APEX_VALUE,
    });
    expect(resolverCalls.count).toBe(0);
  });

  it("is titled with the approved heading, asked of the words after the checks", async () => {
    useSurface();

    const metadata = await generateMetadata(paramsOf("ro"));

    const translate = createTranslator({ locale: "ro", messages: roMessages });
    expect(metadata.title).toBe(
      resolveSignUpCopy(translate).confirmation.metaTitle,
    );
    expect(metadata.title).toBe(roMessages.signUp.confirmation.metaTitle);
    expect(translationsAsked.locales).toEqual(["ro"]);
    expect(resolverCalls.count).toBe(0);
  });
});

describe("the page, with any condition missing: the framework's 404 and nothing read", () => {
  it("when the request is for another host", async () => {
    useSurface();
    requestHeaders.current = new Headers({ host: "acme.tenants.example" });

    expect(await digestOf(VerifyPage(paramsOf("ro")))).toBe(NOT_FOUND_DIGEST);
    expect(await digestOf(generateMetadata(paramsOf("ro")))).toBe(
      NOT_FOUND_DIGEST,
    );
    expect(translationsAsked.locales).toEqual([]);
    expect(resolverCalls.count).toBe(0);
  });

  it("when the language is one the platform does not serve yet", async () => {
    useSurface();

    expect(await digestOf(VerifyPage(paramsOf("ru")))).toBe(NOT_FOUND_DIGEST);
    expect(await digestOf(generateMetadata(paramsOf("ru")))).toBe(
      NOT_FOUND_DIGEST,
    );
    expect(translationsAsked.locales).toEqual([]);
  });

  it("reads no header at all in a deployment that names no host source", async () => {
    useSurface({ TRUSTED_HOST_SOURCE: undefined });

    await digestOf(VerifyPage(paramsOf("ro")));
    await digestOf(generateMetadata(paramsOf("ro")));

    expect(requestHeaders.reads).toBe(0);
  });
});

describe("over the 108 combinations of plan section 4.4 (SU-2, at the page)", () => {
  const SOURCES = [undefined, "host", "forwarded"] as const;
  const SIGN_UP_HOSTS = [
    undefined,
    "",
    "Signup.Tenants!",
    SIGNUP_HOST_VALUE,
  ] as const;
  const APEXES = [undefined, "tenants", TENANT_APEX_VALUE] as const;
  const PROVISIONING = [
    PROVISIONING_DATABASE_PLACEHOLDER,
    undefined,
    "postgres://provisioning:placeholder@database.baseline.invalid/another",
  ] as const;

  const COMBINATIONS = SOURCES.flatMap((source) =>
    SIGN_UP_HOSTS.flatMap((signUpHost) =>
      APEXES.flatMap((apex) =>
        PROVISIONING.map((provisioning) => ({
          TRUSTED_HOST_SOURCE: source,
          PLATFORM_SIGNUP_HOST: signUpHost,
          TENANT_APEX: apex,
          PROVISIONING_DATABASE_URL: provisioning,
        })),
      ),
    ),
  );

  it("turns the page on in exactly one of them, and answers the other 107 with the 404 and no word or organization read", async () => {
    expect(COMBINATIONS).toHaveLength(108);
    let servedCount = 0;

    for (const combination of COMBINATIONS) {
      vi.unstubAllEnvs();
      useSurface(combination);
      const outcome = await digestOf(VerifyPage(paramsOf("ro")));

      if (outcome === undefined) servedCount += 1;
      else expect(outcome, JSON.stringify(combination)).toBe(NOT_FOUND_DIGEST);
      expect(resolverCalls.count).toBe(0);
    }

    expect(servedCount).toBe(1);
    expect(translationsAsked.locales).toEqual([]);
  });
});
