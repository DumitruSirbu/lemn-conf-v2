import { NextIntlClientProvider } from "next-intl";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { SIGN_UP_NAMESPACE } from "../../src/translations/text-admission";

/**
 * M23 W5-S4b: the sign-up group's root layout (parent 5.1, plan A1 and A4). It resolves no organization and calls no
 * request configuration, whatever the environment says (the "layout under no host source" of plan section 14): every
 * value its provider needs is handed to it, and the words it hands the browser are the sign-up words and the account
 * sentences they reuse, with no `brand` and nothing of a shop.
 */

const resolverCalls = vi.hoisted(() => ({ count: 0 }));
const requestConfigCalls = vi.hoisted(() => ({ count: 0 }));

vi.mock("next/headers", () => ({
  headers: () => {
    resolverCalls.count += 1;
    return Promise.resolve(new Headers());
  },
}));
vi.mock("@/lib/server/organization/request-organization", () => ({
  resolveRequestOrganization: () => {
    resolverCalls.count += 1;
    return Promise.reject(new Error("the layout asked for an organization"));
  },
}));
vi.mock("next-intl/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next-intl/server")>()),
  getTranslations: () => {
    requestConfigCalls.count += 1;
    return Promise.reject(new Error("the layout asked for the request config"));
  },
  getMessages: () => {
    requestConfigCalls.count += 1;
    return Promise.reject(new Error("the layout asked for the request config"));
  },
}));

const { default: SignUpLayout } = await import(
  "../../src/app/(platform)/[locale]/signup/layout"
);

const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404";

beforeEach(() => {
  resolverCalls.count = 0;
  requestConfigCalls.count = 0;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function providerOf(
  document: ReactElement,
): ReactElement<Record<string, unknown>> {
  const body = (document.props as { children: ReactElement }).children;
  return (body.props as { children: ReactElement<Record<string, unknown>> })
    .children;
}

const render = (locale: string) =>
  SignUpLayout({
    children: "page" as never,
    params: Promise.resolve({ locale }),
  });

describe.each([
  ["no host source named", undefined],
  ["host source `host`", "host"],
  ["a misconfigured host source", "forwarded"],
])("with %s", (_label, source) => {
  beforeEach(() => {
    vi.stubEnv("TRUSTED_HOST_SOURCE", source);
    vi.stubEnv("PLATFORM_SIGNUP_HOST", "signup.tenants.example");
  });

  it("draws the document in the request's language and asks no organization and no request configuration", async () => {
    const document = await render("ro");

    expect(document.type).toBe("html");
    expect((document.props as { lang: string }).lang).toBe("ro");
    expect(providerOf(document).type).toBe(NextIntlClientProvider);
    expect(resolverCalls.count).toBe(0);
    expect(requestConfigCalls.count).toBe(0);
  });

  it("hands the provider all five values itself, so next-intl never asks the request configuration for one", async () => {
    const { props } = providerOf(await render("ro"));

    expect(props.locale).toBe("ro");
    expect(props.timeZone).toEqual(expect.any(String));
    expect(props.now).toBeInstanceOf(Date);
    expect(props.formats).toBeNull();
    expect(props.messages).toEqual(expect.any(Object));
  });
});

describe("the words it hands the browser", () => {
  const LOCALES = [
    ["ro", roMessages],
    ["ru", ruMessages],
  ] as const;

  it.each(LOCALES)(
    "are the %s sign-up namespace whole and the account sentences it reuses, and no other namespace",
    async (locale, files) => {
      const { props } = providerOf(await render(locale));
      const messages = props.messages as Record<string, unknown>;

      expect(Object.keys(messages).sort()).toEqual(
        [
          "accountCheckInbox",
          "accountFieldErrors",
          "accountForm",
          "accountNotFound",
          "accountReset",
          SIGN_UP_NAMESPACE,
        ].sort(),
      );
      expect(messages[SIGN_UP_NAMESPACE]).toEqual(files.signUp);
      expect(messages.accountForm).toEqual(files.accountForm);
      expect(messages.accountNotFound).toEqual({
        title: files.accountNotFound.title,
      });
    },
  );

  it.each(LOCALES)("say nothing of the shop, in %s", async (locale) => {
    const { props } = providerOf(await render(locale));

    expect(Object.keys(props.messages as object)).not.toContain("brand");
    expect(JSON.stringify(props.messages)).not.toMatch(/lemnaria/i);
  });
});

describe("a locale the platform does not know", () => {
  it("is the framework's 404", async () => {
    await expect(render("xx")).rejects.toMatchObject({
      digest: NOT_FOUND_DIGEST,
    });
    expect(resolverCalls.count).toBe(0);
  });
});
