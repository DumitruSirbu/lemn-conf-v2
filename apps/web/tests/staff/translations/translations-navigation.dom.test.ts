// @vitest-environment happy-dom
//
// „Traduceri” in the staff navigation, and the refusal an operator is shown at the address (M14 W5, A5-6). The list the
// frame is given is the one the server's own `staffNavigationOf` makes for each role, so a regression in who is offered the
// page cannot hide behind a list the test wrote by hand.
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { staffNavigationOf } from "@/lib/server/staff/staff-page";
import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";
import { staffPathOf } from "@/staff/staff-paths";
import { TranslationsForbiddenScreen } from "@/staff/translations/translations-screen";

import {
  contextOf,
  leaveTheStaffServer,
  mountInStaffFrame,
  stubTheStaffServer,
} from "../../price-dashboard/staff-frame-harness";
import {
  allIn,
  mountInCatalogue,
  type MountedScreen,
  type TestLocale,
} from "../../support/render-with-intl";
import { flushPromises } from "../../support/render-hook";

const ADMINISTRATOR = { role: "administrator", isEmailVerified: true } as const;
const OPERATOR = { role: "operator", isEmailVerified: true } as const;
const DESKTOP_NAV = '[data-testid="staff-nav"]';
const LOCALES: readonly TestLocale[] = ["ro", "ru"];
const TITLE_OF = {
  ro: roMessages.staffTranslations.title,
  ru: ruMessages.staffTranslations.title,
} as const;

let screen: MountedScreen | undefined;

beforeEach(() => {
  stubTheStaffServer();
});

afterEach(() => {
  screen?.unmount();
  screen = undefined;
  leaveTheStaffServer();
});

function linksIn(container: HTMLElement): string[] {
  return allIn<HTMLAnchorElement>(container, `${DESKTOP_NAV} a`).map(
    (link) => link.getAttribute("href") ?? "",
  );
}

describe.each(LOCALES)("the navigation (%s)", (locale) => {
  it("offers an administrator the page, under the administration heading, with the page's own name", async () => {
    screen = await mountInStaffFrame({
      locale,
      page: "kitchens",
      context: contextOf(
        "administrator",
        staffNavigationOf(ADMINISTRATOR, { kind: "manufacturer" }),
      ),
      children: null,
    });

    const link = allIn<HTMLAnchorElement>(
      screen.container,
      `${DESKTOP_NAV} a[href="${staffPathOf(locale, "translations")}"]`,
    )[0];

    expect(link?.textContent).toBe(TITLE_OF[locale]);
  });

  it("offers an operator no such item", async () => {
    screen = await mountInStaffFrame({
      locale,
      page: "kitchens",
      context: contextOf(
        "operator",
        staffNavigationOf(OPERATOR, { kind: "manufacturer" }),
      ),
      children: null,
    });

    expect(linksIn(screen.container)).toEqual([
      staffPathOf(locale, "kitchens"),
    ]);
  });

  it("marks the page as the current one on the page itself, and no other link", async () => {
    screen = await mountInStaffFrame({
      locale,
      page: "translations",
      context: contextOf(
        "administrator",
        staffNavigationOf(ADMINISTRATOR, { kind: "manufacturer" }),
      ),
      children: null,
    });

    expect(
      allIn<HTMLAnchorElement>(
        screen.container,
        `${DESKTOP_NAV} a[aria-current="page"]`,
      ).map((link) => link.getAttribute("href")),
    ).toEqual([staffPathOf(locale, "translations")]);
  });
});

describe("the refusal at the address", () => {
  it("tells an operator in the page's own words, inside the frame, with the way back to the kitchens", async () => {
    screen = mountInCatalogue(
      createElement(TranslationsForbiddenScreen, {
        locale: "ro",
        context: contextOf(
          "operator",
          staffNavigationOf(OPERATOR, { kind: "manufacturer" }),
        ),
      }),
      "ro",
    );
    await flushPromises(5);

    const body = screen.container.querySelector(
      '[data-testid="staff-translations-forbidden"]',
    );

    expect(body?.textContent).toContain(
      roMessages.staffTranslations.forbiddenTitle,
    );
    expect(body?.textContent).toContain(
      roMessages.staffTranslations.forbiddenBody,
    );
    expect(body?.querySelector("a")?.getAttribute("href")).toBe(
      staffPathOf("ro", "kitchens"),
    );
    expect(linksIn(screen.container)).toEqual([staffPathOf("ro", "kitchens")]);
  });
});
