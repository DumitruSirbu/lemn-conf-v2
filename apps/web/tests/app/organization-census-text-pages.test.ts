import { OrganizationDirectoryError } from "@lemnaria/persistence";
import type { OrganizationDirectory } from "@lemnaria/persistence";
import { createTranslator } from "next-intl";
import type { AppLocale } from "@/i18n/routing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createI18nRequestConfig } from "@/i18n/request";
import { OrganizationSuspendedError } from "@/lib/server/organization/request-organization";
import roMessages from "@/messages/ro.json";

import ConfirmEmailPage from "../../src/app/[locale]/account/confirm-email/page";
import ForgotPasswordPage from "../../src/app/[locale]/account/forgot-password/page";
import LoginPage from "../../src/app/[locale]/account/login/page";
import RegisterPage from "../../src/app/[locale]/account/register/page";
import ResetPasswordPage from "../../src/app/[locale]/account/reset-password/page";
import RevertEmailPage from "../../src/app/[locale]/account/revert-email/page";
import VerifyEmailPage from "../../src/app/[locale]/account/verify-email/page";
import CallbackContactPage from "../../src/app/[locale]/configurator/contact/page";
import PrivacyNoticePage from "../../src/app/[locale]/privacy-notice/page";
import {
  ACME_HOST,
  SUSPENDED_HOST,
  countingDirectory,
  directoryWithoutFallback,
} from "../lib/server/organization/directory-for-tests";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../support/request-world";

/**
 * What each page that shows words and no organization's data answers, its function called directly, when the request's
 * organization is mapped, suspended, unmapped, unreadable, or the directory is down. No layout is in play: a layout
 * protects no page, so a page must end by itself. The seven account pages and the callback form ask through
 * `requireOrganizationOrOutage`; the privacy notice loads its messages in its body, and the request config it reaches
 * ends for the same cases (`getTranslations` is played by the request config, as next-intl runs it).
 */

vi.mock("next/root-params", () => ({ locale: vi.fn(() => "ro") }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: () => Promise.resolve(),
}));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
  cookies: () => Promise.resolve({ get: () => undefined, getAll: () => [] }),
}));
vi.mock("@/account/profile/email-change-enabled", () => ({
  EMAIL_CHANGE_ENABLED: true,
}));
vi.mock("next-intl/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next-intl/server")>()),
  getTranslations: async ({ locale }: { locale: AppLocale }) => {
    await createI18nRequestConfig(locale);
    return createTranslator({ locale, messages: roMessages });
  },
}));
vi.mock("@/lib/server/translations/effective-messages", async (original) => ({
  ...(await original<
    typeof import("@/lib/server/translations/effective-messages")
  >()),
  loadEffectiveMessagesForRequest: () => Promise.resolve(roMessages),
}));

const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404";
const UNMAPPED_HOST = "nobody-mapped-this.example";
const PARAMS = { params: Promise.resolve({ locale: "ro" }) };
const PAGE_PROPS = { ...PARAMS, searchParams: Promise.resolve({}) };

type Page = (props: typeof PAGE_PROPS) => Promise<unknown>;

const PAGES: readonly (readonly [string, Page])[] = [
  ["account/login", LoginPage as Page],
  ["account/register", RegisterPage as Page],
  ["account/forgot-password", ForgotPasswordPage as Page],
  ["account/reset-password", ResetPasswordPage as Page],
  ["account/revert-email", RevertEmailPage as Page],
  ["account/verify-email", VerifyEmailPage as Page],
  ["account/confirm-email", ConfirmEmailPage as Page],
  ["configurator/contact", CallbackContactPage as unknown as Page],
  ["privacy-notice", PrivacyNoticePage as Page],
];

function directoryFailingWith(failure: OrganizationDirectoryError) {
  return {
    resolveHost: () => Promise.reject(failure),
    listOrganizations: () => Promise.reject(failure),
  } as unknown as OrganizationDirectory;
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each(PAGES)("%s", (_name, page) => {
  it("renders for a host the directory maps, and has asked it", async () => {
    const directory = countingDirectory(directoryWithoutFallback());
    useOrganizationDirectory(directory);
    serveRequestsFrom(ACME_HOST);

    await expect(page(PAGE_PROPS)).resolves.toBeDefined();

    expect(directory.askedHosts).toContain(ACME_HOST);
  });

  it("ends with OrganizationSuspendedError for a suspended organization, and renders nothing", async () => {
    useOrganizationDirectory(directoryWithoutFallback());
    serveRequestsFrom(SUSPENDED_HOST);

    await expect(page(PAGE_PROPS)).rejects.toBeInstanceOf(
      OrganizationSuspendedError,
    );
  });

  it("ends in the framework's 404 for a host nobody mapped, with no fallback", async () => {
    useOrganizationDirectory(directoryWithoutFallback());
    serveRequestsFrom(UNMAPPED_HOST);

    await expect(page(PAGE_PROPS)).rejects.toMatchObject({
      digest: NOT_FOUND_DIGEST,
    });
  });

  it("ends for a row the directory cannot read, and shows no other organization's words", async () => {
    const failure = new OrganizationDirectoryError("unexpected-answer");
    useOrganizationDirectory(directoryFailingWith(failure));
    serveRequestsFrom(ACME_HOST);

    await expect(page(PAGE_PROPS)).rejects.toBe(failure);
  });

  it("ends for a host source that names no source", async () => {
    useOrganizationDirectory(directoryWithoutFallback());
    serveRequestsFrom(ACME_HOST);
    vi.stubEnv("TRUSTED_HOST_SOURCE", "not-a-source");

    await expect(page(PAGE_PROPS)).rejects.toMatchObject({
      name: "HostSourceMisconfiguredError",
    });
  });

  it.each(["unavailable", "database"] as const)(
    "still renders when the directory is down (%s), the deploy's words standing in",
    async (kind) => {
      useOrganizationDirectory(
        directoryFailingWith(new OrganizationDirectoryError(kind)),
      );
      serveRequestsFrom(ACME_HOST);

      await expect(page(PAGE_PROPS)).resolves.toBeDefined();
    },
  );
});

it("the contact page asks an unreachable directory once, so an outage costs one wait and not two", async () => {
  const directory = countingDirectory(
    directoryFailingWith(new OrganizationDirectoryError("unavailable")),
  );
  useOrganizationDirectory(directory);
  serveRequestsFrom(ACME_HOST);

  await (CallbackContactPage as unknown as Page)(PAGE_PROPS);

  expect(directory.askedHosts).toEqual([ACME_HOST]);
});
