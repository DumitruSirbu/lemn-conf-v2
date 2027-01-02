// @vitest-environment happy-dom
//
// Adversarial QA of M20 W3 S4: a visitor row of the census is proved only by the live pass, so a wrong state there would
// fail it, or pass it on the wrong screen. The anonymous pages are mounted here with no session and no token, in both of
// the organization's languages, and each must draw the words its row names.
import { createTranslator } from "next-intl";
import type { ReactElement, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ForgotPasswordPage from "@/app/[locale]/account/forgot-password/page";
import LoginPage from "@/app/[locale]/account/login/page";
import RegisterPage from "@/app/[locale]/account/register/page";
import ResetPasswordPage from "@/app/[locale]/account/reset-password/page";
import RevertEmailPage from "@/app/[locale]/account/revert-email/page";
import VerifyEmailPage from "@/app/[locale]/account/verify-email/page";
import PrivacyNoticePage from "@/app/[locale]/privacy-notice/page";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { flushPromises } from "../support/render-hook";
import {
  mountInCatalogue,
  type MountedScreen,
  type TestLocale,
} from "../support/render-with-intl";
import { PAGE_CENSUS, isVisited, type VisitedPage } from "./page-census-table";

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  connection: () => Promise.resolve(),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: ({ locale }: { locale: TestLocale }) =>
    Promise.resolve(
      createTranslator({
        locale,
        messages: (locale === "ru"
          ? ruMessages
          : roMessages) as typeof roMessages,
      }),
    ),
}));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
  cookies: () => Promise.resolve({ get: () => undefined }),
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  usePathname: () => "/ro/account",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    refresh: vi.fn(),
  }),
}));

type PageComponent = (props: {
  params: Promise<{ locale: TestLocale }>;
  searchParams: Promise<Record<string, never>>;
}) => Promise<ReactNode> | ReactNode;

const PAGES: Readonly<Record<string, unknown>> = {
  "[locale]/account/login/page.tsx": LoginPage,
  "[locale]/account/register/page.tsx": RegisterPage,
  "[locale]/account/forgot-password/page.tsx": ForgotPasswordPage,
  "[locale]/account/reset-password/page.tsx": ResetPasswordPage,
  "[locale]/account/verify-email/page.tsx": VerifyEmailPage,
  "[locale]/account/revert-email/page.tsx": RevertEmailPage,
  "[locale]/privacy-notice/page.tsx": PrivacyNoticePage,
};

const ROWS = PAGE_CENSUS.filter(isVisited).filter(
  (row) =>
    row.audience === "account-anonymous" ||
    row.page === "[locale]/privacy-notice/page.tsx",
);

const CATALOGUES: Readonly<Record<TestLocale, object>> = {
  ro: roMessages,
  ru: ruMessages,
};

function wordsOf(locale: TestLocale, messageKey: string): string {
  let node: unknown = CATALOGUES[locale];
  for (const part of messageKey.split(".")) {
    node = (node as Record<string, unknown>)[part];
  }
  return String(node).replace(/<\/?[a-zA-Z]+>/g, "");
}

function namedWordsOf(row: VisitedPage, locale: TestLocale): string[] {
  return row.states.map((state) => {
    if (state.by !== "message") throw new Error(`${row.page}: not words`);
    return wordsOf(locale, state.messageKey);
  });
}

let screen: MountedScreen | undefined;

beforeEach(() => {
  vi.stubGlobal("fetch", () =>
    Promise.resolve(Response.json({ signedIn: false })),
  );
});

afterEach(() => {
  screen?.unmount();
  screen = undefined;
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

async function mount(row: VisitedPage, locale: TestLocale): Promise<string> {
  const page = PAGES[row.page] as PageComponent;
  const element = await page({
    params: Promise.resolve({ locale }),
    searchParams: Promise.resolve({}),
  });
  screen = mountInCatalogue(element as ReactElement, locale);
  await flushPromises(5);
  return document.body.textContent;
}

describe("an anonymous page of the census, with no session and no token", () => {
  it("is one of the pages mounted here", () => {
    expect(ROWS.map((row) => row.page).sort()).toEqual(
      Object.keys(PAGES).sort(),
    );
  });

  it.each(
    (["ro", "ru"] as const).flatMap((locale) =>
      ROWS.map((row) => [row.page, locale, row] as const),
    ),
  )("%s draws the words its row names, in %s", async (_page, locale, row) => {
    const drawn = await mount(row, locale);

    for (const words of namedWordsOf(row, locale)) {
      expect(drawn).toContain(words);
    }
  });
});
