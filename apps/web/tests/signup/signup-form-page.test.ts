import { createTranslator } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resolveSignUpCopy } from "@/i18n/content";
import { NONCE_HEADER } from "@/lib/security-headers";
import { SignUpForm } from "@/signup/signup-form";

import roMessages from "../../src/messages/ro.json";
import {
  APPLICATION_DATABASE_PLACEHOLDER,
  PROVISIONING_DATABASE_PLACEHOLDER,
  SIGNUP_HOST_VALUE,
  TENANT_APEX_VALUE,
} from "../support/signup-surface-baseline";

/**
 * M23 W5-S4b, plan D4 and SU-2's page half: the form page checks the surface and the request's own host itself, and a
 * request that fails any check is the framework's 404 before a word is read, a header is asked for in a deployment that
 * names no host source, or an organization is resolved. The words come through next-intl only after the checks, which is
 * what the request configuration's sign-up branch (`i18n-branch.test.ts`) serves.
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
    return Promise.reject(
      new Error("the sign-up page asked for an organization"),
    );
  },
  organizationOfHeaders: () => {
    resolverCalls.count += 1;
    return Promise.reject(
      new Error("the sign-up page asked for an organization"),
    );
  },
}));

const { default: SignUpPage, generateMetadata } = await import(
  "../../src/app/(platform)/[locale]/signup/page"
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
    TURNSTILE_SITE_KEY: "site-key",
    ...overrides,
  };
  for (const [name, value] of Object.entries(environment)) {
    vi.stubEnv(name, value);
  }
}

function arriveOn(host: string): void {
  requestHeaders.current = new Headers({ host, [NONCE_HEADER]: "a-nonce" });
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
  arriveOn(SIGNUP_HOST_VALUE);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the page, with the surface on and the request on the sign-up host", () => {
  it("hands the form its site key, the request's nonce and the apex, and nothing of an organization", async () => {
    useSurface();

    const element = await SignUpPage(paramsOf("ro"));

    expect(element.type).toBe(SignUpForm);
    expect(element.props).toEqual({
      siteKey: "site-key",
      nonce: "a-nonce",
      tenantApex: TENANT_APEX_VALUE,
    });
    expect(resolverCalls.count).toBe(0);
  });

  it("is titled with the approved heading, asked of the words after the checks", async () => {
    useSurface();

    const metadata = await generateMetadata(paramsOf("ro"));

    const translate = createTranslator({ locale: "ro", messages: roMessages });
    expect(metadata.title).toBe(resolveSignUpCopy(translate).title);
    expect(metadata.title).toBe(roMessages.signUp.title);
    expect(translationsAsked.locales).toEqual(["ro"]);
    expect(resolverCalls.count).toBe(0);
  });

  it("answers the Host header's other spellings as the proxy does", async () => {
    useSurface();
    arriveOn("SIGNUP.tenants.example:4330");

    const element = await SignUpPage(paramsOf("ro"));

    expect(element.type).toBe(SignUpForm);
  });
});

describe("the page, with any condition missing: the framework's 404 and nothing read", () => {
  it.each([
    [
      "the provisioning connection is not configured",
      { PROVISIONING_DATABASE_URL: undefined },
    ],
    ["the tenant apex is missing", { TENANT_APEX: undefined }],
    ["the tenant apex is one label", { TENANT_APEX: "tenants" }],
    ["the sign-up host is missing", { PLATFORM_SIGNUP_HOST: undefined }],
    [
      "the sign-up host is malformed",
      { PLATFORM_SIGNUP_HOST: "Signup.Tenants!" },
    ],
    ["the host source is missing", { TRUSTED_HOST_SOURCE: undefined }],
    ["the host source is misconfigured", { TRUSTED_HOST_SOURCE: "forwarded" }],
    [
      "the two database variables name different databases",
      {
        PROVISIONING_DATABASE_URL:
          "postgres://provisioning:placeholder@database.baseline.invalid/another",
      },
    ],
  ])("when %s", async (_label, overrides) => {
    useSurface(overrides);

    expect(await digestOf(SignUpPage(paramsOf("ro")))).toBe(NOT_FOUND_DIGEST);
    expect(await digestOf(generateMetadata(paramsOf("ro")))).toBe(
      NOT_FOUND_DIGEST,
    );
    expect(resolverCalls.count).toBe(0);
    expect(translationsAsked.locales).toEqual([]);
  });

  it("when the request is for another host, whose header is then the only one read", async () => {
    useSurface();
    arriveOn("acme.tenants.example");

    expect(await digestOf(SignUpPage(paramsOf("ro")))).toBe(NOT_FOUND_DIGEST);
    expect(await digestOf(generateMetadata(paramsOf("ro")))).toBe(
      NOT_FOUND_DIGEST,
    );
    expect(resolverCalls.count).toBe(0);
    expect(translationsAsked.locales).toEqual([]);
  });

  it("when the language is one the platform does not serve yet", async () => {
    useSurface();

    expect(await digestOf(SignUpPage(paramsOf("ru")))).toBe(NOT_FOUND_DIGEST);
    expect(await digestOf(generateMetadata(paramsOf("ru")))).toBe(
      NOT_FOUND_DIGEST,
    );
    expect(translationsAsked.locales).toEqual([]);
  });

  it("reads no header at all in a deployment that names no host source", async () => {
    useSurface({ TRUSTED_HOST_SOURCE: undefined });

    await digestOf(SignUpPage(paramsOf("ro")));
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

  it("turns the page on in exactly one of them, and answers the other 107 with the 404 and no word, header or organization read", async () => {
    expect(COMBINATIONS).toHaveLength(108);
    let servedCount = 0;

    for (const combination of COMBINATIONS) {
      vi.unstubAllEnvs();
      useSurface(combination);
      requestHeaders.reads = 0;
      const outcome = await digestOf(SignUpPage(paramsOf("ro")));

      if (outcome === undefined) servedCount += 1;
      else expect(outcome, JSON.stringify(combination)).toBe(NOT_FOUND_DIGEST);
      expect(resolverCalls.count).toBe(0);
    }

    expect(servedCount).toBe(1);
    expect(translationsAsked.locales).toEqual([]);
  });
});
