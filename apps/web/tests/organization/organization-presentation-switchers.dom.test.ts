// @vitest-environment happy-dom
//
// M23 W2 S4 (D4, D7; plan section 9, row S4): each of the three language switchers lists exactly the languages the
// organization offers, whatever non-empty subset of the platform's languages that is, and all of the platform's when the
// settings could not be read. Swept over every non-empty subset of `routing.locales`, so a locale added there is a
// case here with no edit.

import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AccountShell } from "@/account/account-shell";
import { resetAccountSessionForTests } from "@/account/session/use-account-session";
import { useLocaleMenu } from "@/i18n/use-locale-menu";
import { routing, type AppLocale } from "@/i18n/routing";
import {
  OrganizationPresentationProvider,
  useOrganizationPresentation,
  type OrganizationPresentation,
} from "@/organization/organization-presentation";
import { StaffShell } from "@/staff/staff-shell";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { ACME } from "../lib/server/organization/directory-for-tests";
import { presentationOfOrganization } from "@/lib/server/organization/organization-presentation-of-request";
import { flushPromises, renderHook } from "../support/render-hook";
import {
  allIn,
  mountInCatalogue,
  type MountedScreen,
} from "../support/render-with-intl";

vi.mock("@/i18n/navigation", () => ({ usePathname: () => "/d/qa-design" }));

const CATALOGUES = { ro: roMessages, ru: ruMessages as typeof roMessages };
const STAFF_SESSION = {
  state: "signed-in",
  email: "mihai.rusu@lemnaria.md",
  capabilities: ["design.read.any", "account.manage.own"],
};

/** Every non-empty subset of the platform's languages, each in the platform's own order. */
function nonEmptySubsetsOf(
  locales: readonly AppLocale[],
): readonly (readonly AppLocale[])[] {
  const count = 2 ** locales.length;
  return Array.from({ length: count - 1 }, (_, index) =>
    locales.filter((_locale, position) => ((index + 1) >> position) & 1),
  );
}

const SUBSETS = nonEmptySubsetsOf(routing.locales);
const CASES = SUBSETS.flatMap((offered) =>
  offered.map((current) => ({ offered, current })),
);

function presentationOffering(
  offeredLocales: readonly AppLocale[],
): OrganizationPresentation {
  const [defaultLocale = routing.defaultLocale] = offeredLocales;
  return { offeredLocales, defaultLocale, isShopPhoneShown: false };
}

function underPresentation(
  offered: readonly AppLocale[],
  children: ReactNode,
): ReactNode {
  return createElement(OrganizationPresentationProvider, {
    value: presentationOffering(offered),
    children,
  });
}

let screen: MountedScreen | undefined;

beforeEach(() => {
  resetAccountSessionForTests();
  vi.stubGlobal(
    "fetch",
    vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify(STAFF_SESSION), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    ),
  );
});

afterEach(() => {
  screen?.unmount();
  screen = undefined;
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

/** The languages a shell's language links lead to, in the order they are drawn. */
function languageLinksOf(container: HTMLElement): string[] {
  return allIn<HTMLAnchorElement>(container, "a[hreflang]").map(
    (link) => link.hreflang,
  );
}

function othersOf(
  offered: readonly AppLocale[],
  current: AppLocale,
): AppLocale[] {
  return offered.filter((locale) => locale !== current);
}

describe("the locale menu lists the organization's languages and no other (the design page's switcher)", () => {
  it.each(CASES)(
    "offers exactly $offered, with $current as the current one",
    ({ offered, current }) => {
      const menu = renderHook(useLocaleMenu, (children) =>
        createElement(NextIntlClientProvider, {
          locale: current,
          messages: CATALOGUES[current],
          children: underPresentation(offered, children),
        }),
      );

      const { choices, currentIndex } = menu.result.current;

      expect(choices.map((choice) => choice.locale)).toEqual(offered);
      expect(choices[currentIndex]?.locale).toBe(current);
      expect(choices.filter((choice) => choice.isCurrent)).toHaveLength(1);
      menu.unmount();
    },
  );

  it("offers every platform language outside the provider, as settings that cannot be read do", () => {
    const menu = renderHook(useLocaleMenu, (children) =>
      createElement(NextIntlClientProvider, {
        locale: "ro",
        messages: roMessages,
        children,
      }),
    );

    expect(menu.result.current.choices.map((choice) => choice.locale)).toEqual(
      routing.locales,
    );
    menu.unmount();
  });
});

describe("the account shell's language links lead to the organization's other languages and no other", () => {
  it.each(CASES)(
    "draws links to the others of $offered, on the page in $current",
    ({ offered, current }) => {
      screen = mountInCatalogue(
        underPresentation(
          offered,
          createElement(AccountShell, {
            locale: current,
            page: "login",
            children: "the page",
          }),
        ) as never,
        current,
      );

      expect(languageLinksOf(screen.container)).toEqual(
        othersOf(offered, current),
      );
    },
  );

  it.each(routing.locales)(
    "draws links to every other platform language outside the provider, on the page in %s",
    (current) => {
      screen = mountInCatalogue(
        createElement(AccountShell, {
          locale: current,
          page: "login",
          children: "the page",
        }),
        current,
      );

      expect(languageLinksOf(screen.container)).toEqual(
        othersOf(routing.locales, current),
      );
    },
  );
});

describe("the staff shell's language links lead to the organization's other languages and no other", () => {
  async function mountStaffShell(
    offered: readonly AppLocale[] | undefined,
    current: AppLocale,
  ): Promise<void> {
    const shell = createElement(StaffShell, {
      locale: current,
      page: "kitchens",
      context: {
        role: "operator",
        email: STAFF_SESSION.email,
        navigation: ["kitchens"],
      },
      children: createElement("h1", null, "the page"),
    });
    screen = mountInCatalogue(
      (offered === undefined
        ? shell
        : underPresentation(offered, shell)) as never,
      current,
    );
    await flushPromises(5);
  }

  it.each(CASES)(
    "draws links to the others of $offered, on the page in $current",
    async ({ offered, current }) => {
      await mountStaffShell(offered, current);

      expect(languageLinksOf(screen?.container as HTMLElement)).toEqual(
        othersOf(offered, current),
      );
    },
  );

  it.each(routing.locales)(
    "draws links to every other platform language outside the provider, on the page in %s",
    async (current) => {
      await mountStaffShell(undefined, current);

      expect(languageLinksOf(screen?.container as HTMLElement)).toEqual(
        othersOf(routing.locales, current),
      );
    },
  );
});

describe("the context a component outside the provider reads", () => {
  it("is what the server reads for settings that cannot be read: every platform language, the platform's default, no phone", async () => {
    const outside = renderHook(useOrganizationPresentation);
    const unreadable = await presentationOfOrganization(ACME.id);

    expect(unreadable.areSettingsRead).toBe(false);
    expect(outside.result.current).toEqual(unreadable.presentation);
    expect(outside.result.current).toEqual({
      offeredLocales: routing.locales,
      defaultLocale: routing.defaultLocale,
      isShopPhoneShown: false,
    });
    outside.unmount();
  });

  it("is what the provider was given, and the phone flag with it, for S7 to read", () => {
    const given: OrganizationPresentation = {
      offeredLocales: ["ru"],
      defaultLocale: "ru",
      isShopPhoneShown: true,
    };
    const inside = renderHook(useOrganizationPresentation, (children) =>
      createElement(OrganizationPresentationProvider, {
        value: given,
        children,
      }),
    );

    expect(inside.result.current).toBe(given);
    inside.unmount();
  });
});
