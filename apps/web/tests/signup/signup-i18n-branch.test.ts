import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createI18nRequestConfig } from "../../src/i18n/request";
import ruMessages from "../../src/messages/ru.json";
import roMessages from "../../src/messages/ro.json";
import { SIGN_UP_NAMESPACE } from "../../src/translations/text-admission";
import {
  ACME_HOST,
  directoryWithFallback,
} from "../lib/server/organization/directory-for-tests";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../support/request-world";
import { SIGNUP_HOST_VALUE } from "../support/signup-surface-baseline";

/**
 * M23 W5-S4b, parent 5.1 and plan D3: the request configuration branches on the sign-up host before it asks for an
 * organization, in the environment first, and reads no header where the environment cannot name a sign-up host. On every
 * other request nothing of it changes: the shop's catalogue, with no sign-up namespace (SU-11).
 */

const requestHeaders = vi.hoisted(() => ({
  current: new Headers(),
  reads: 0,
}));
const resolverCalls = vi.hoisted(() => ({ count: 0 }));

vi.mock("next/root-params", () => ({ locale: vi.fn() }));
// `connection()` throws outside a request, which is what a unit test is.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: () => Promise.resolve(),
}));
vi.mock("next/headers", () => ({
  headers: () => {
    requestHeaders.reads += 1;
    return Promise.resolve(requestHeaders.current);
  },
}));
vi.mock(
  "@/lib/server/organization/organization-of-request",
  async (importOriginal) => {
    const original =
      await importOriginal<
        typeof import("@/lib/server/organization/organization-of-request")
      >();
    return {
      ...original,
      resolveOrganizationOfRequest: (
        ...args: Parameters<typeof original.resolveOrganizationOfRequest>
      ) => {
        resolverCalls.count += 1;
        return original.resolveOrganizationOfRequest(...args);
      },
    };
  },
);

function arriveOn(host: string): void {
  requestHeaders.current = new Headers({ host });
  serveRequestsFrom(host);
}

async function catalogueOf(
  locale: "ro" | "ru",
): Promise<Readonly<Record<string, unknown>>> {
  const config = await createI18nRequestConfig(locale);
  return config.messages as Readonly<Record<string, unknown>>;
}

beforeEach(() => {
  requestHeaders.reads = 0;
  resolverCalls.count = 0;
  useOrganizationDirectory(directoryWithFallback());
  vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", "1");
  vi.stubEnv("PLATFORM_SIGNUP_HOST", SIGNUP_HOST_VALUE);
  vi.stubEnv("TENANT_APEX", "tenants.example");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("on the sign-up host", () => {
  it.each([
    ["ro", roMessages],
    ["ru", ruMessages],
  ] as const)(
    "returns the deploy's own %s catalogue whole, sign-up words included, and never resolves an organization",
    async (locale, files) => {
      arriveOn(SIGNUP_HOST_VALUE);
      vi.stubEnv("TRUSTED_HOST_SOURCE", "host");

      const messages = await catalogueOf(locale);

      expect(messages).toEqual(files);
      expect(Object.keys(messages)).toContain(SIGN_UP_NAMESPACE);
      expect(resolverCalls.count).toBe(0);
      expect(requestHeaders.reads).toBe(1);
    },
  );

  it("reads the host as the proxy reads it", async () => {
    arriveOn("Signup.Tenants.Example.:4330");
    vi.stubEnv("TRUSTED_HOST_SOURCE", "host");

    const messages = await catalogueOf("ro");

    expect(Object.keys(messages)).toContain(SIGN_UP_NAMESPACE);
    expect(resolverCalls.count).toBe(0);
  });
});

describe("on every other request", () => {
  it("serves a shop's catalogue with no sign-up namespace, resolving its organization as before", async () => {
    arriveOn(ACME_HOST);
    vi.stubEnv("TRUSTED_HOST_SOURCE", "host");

    const messages = await catalogueOf("ro");

    expect(Object.keys(messages)).not.toContain(SIGN_UP_NAMESPACE);
    expect(resolverCalls.count).toBe(1);
    expect(requestHeaders.reads).toBe(1);
  });

  it.each([
    ["no host source is named", undefined, SIGNUP_HOST_VALUE],
    ["the host source is misconfigured", "forwarded", SIGNUP_HOST_VALUE],
  ])(
    "reads no header here when %s, though the request names the sign-up host",
    async (_label, source, host) => {
      arriveOn(host);
      vi.stubEnv("TRUSTED_HOST_SOURCE", source);

      await catalogueOf("ro").catch(() => undefined);

      expect(requestHeaders.reads).toBe(0);
    },
  );

  it("reads no header here when the sign-up host is not configured or is malformed", async () => {
    vi.stubEnv("TRUSTED_HOST_SOURCE", "host");
    for (const signUpHost of [undefined, "", "Signup.Tenants!"]) {
      vi.stubEnv("PLATFORM_SIGNUP_HOST", signUpHost);
      arriveOn(ACME_HOST);

      const messages = await catalogueOf("ro");

      expect(Object.keys(messages)).not.toContain(SIGN_UP_NAMESPACE);
    }
    expect(requestHeaders.reads).toBe(0);
  });

  it("does not hand the sign-up host's catalogue to a request that merely names the sign-up host in another header", async () => {
    arriveOn(ACME_HOST);
    requestHeaders.current = new Headers({
      host: ACME_HOST,
      "x-forwarded-host": SIGNUP_HOST_VALUE,
    });
    vi.stubEnv("TRUSTED_HOST_SOURCE", "host");

    const messages = await catalogueOf("ro");

    expect(Object.keys(messages)).not.toContain(SIGN_UP_NAMESPACE);
  });
});
