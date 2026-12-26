// @vitest-environment happy-dom
//
// M23 W2 S4, adversarial QA (part B): the three language switchers where the author's subsets stop. A current language
// the organization does not offer, a menu of one item, the keys that move focus at every size, and the markup Lemnaria
// has with its own row set beside the markup the same screen has outside any provider (which is what it had before the
// provider existed). Fakes only.

import { fc } from "@fast-check/vitest";
import { createElement, act, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AccountShell } from "@/account/account-shell";
import { resetAccountSessionForTests } from "@/account/session/use-account-session";
import { LocaleMenu } from "@/app/configurator/configure/locale-menu";
import { describeLocaleMenu, focusIndexAfter } from "@/i18n/use-locale-menu";
import { routing, type AppLocale } from "@/i18n/routing";
import {
  OrganizationPresentationProvider,
  type OrganizationPresentation,
} from "@/organization/organization-presentation";
import { StaffShell } from "@/staff/staff-shell";

import { flushPromises } from "../support/render-hook";
import {
  allIn,
  mountInCatalogue,
  requireIn,
  type MountedScreen,
} from "../support/render-with-intl";

const browser = vi.hoisted(() => ({ pathname: "/ro/d/qa-design" }));

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  usePathname: () => browser.pathname,
}));

const STAFF_SESSION = {
  state: "signed-in",
  email: "mihai.rusu@lemnaria.md",
  capabilities: ["design.read.any", "account.manage.own"],
};

const LEMNARIA_PRESENTATION: OrganizationPresentation = {
  offeredLocales: ["ro", "ru"],
  defaultLocale: "ro",
  isShopPhoneShown: true,
};

let screen: MountedScreen | undefined;

beforeEach(() => {
  resetAccountSessionForTests();
  browser.pathname = "/ro/d/qa-design";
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

/** The markup with the ids React generates numbered apart: a second mount counts on from the first, and no id names anything
 *  but another element beside it. */
function mounted(): MountedScreen {
  if (screen === undefined) throw new Error("the test mounted nothing");
  return screen;
}

function markupOf(container: HTMLElement): string {
  return container.innerHTML.replace(/_r_[a-z0-9]+_/g, "_r_#_");
}

function under(
  presentation: OrganizationPresentation | undefined,
  element: ReactNode,
): ReactNode {
  return presentation === undefined
    ? element
    : createElement(OrganizationPresentationProvider, {
        value: presentation,
        children: element,
      });
}

function offering(
  offeredLocales: readonly AppLocale[],
): OrganizationPresentation {
  const [defaultLocale = routing.defaultLocale] = offeredLocales;
  return { offeredLocales, defaultLocale, isShopPhoneShown: false };
}

describe("the menu model for a current language the organization does not offer", () => {
  const OFFERS: readonly (readonly AppLocale[])[] = [
    ["ro"],
    ["ru"],
    ["ro", "ru"],
  ];
  const CURRENTS = ["ro", "ru", "en", "", "RO", "ro-RO", "constructor"];

  it.each(OFFERS)(
    "lists exactly %j with an index that is always a place in the list, whatever the current language is called",
    (...offered) => {
      for (const current of CURRENTS) {
        const menu = describeLocaleMenu(current, "/d/x", offered);

        expect(menu.choices.map((choice) => choice.locale)).toEqual(offered);
        expect(menu.currentIndex).toBeGreaterThanOrEqual(0);
        expect(menu.currentIndex).toBeLessThan(offered.length);
        const isOffered = offered.some((locale) => locale === current);
        expect(menu.choices.filter((choice) => choice.isCurrent)).toHaveLength(
          isOffered ? 1 : 0,
        );
        if (!isOffered) expect(menu.currentIndex).toBe(0);
      }
    },
  );

  it("never names a language the list did not hold, in a choice's endonym or its address", () => {
    const menu = describeLocaleMenu("ro", "/d/x", ["ru"]);

    expect(menu.choices).toHaveLength(1);
    expect(menu.choices[0]).toMatchObject({ locale: "ru", isCurrent: false });
    expect(menu.pathname).toBe("/d/x");
  });
});

describe("the keys that move focus, at every size of menu", () => {
  const MOVES = ["ArrowDown", "ArrowUp", "Home", "End"];

  it("lands inside the menu for any size from 1 to 8 and any place in it, and ignores every other key", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 8 }),
        fc.nat(7),
        fc.constantFrom(...MOVES, "Tab", "Enter", "a", "ArrowLeft", " "),
        (count, place, key) => {
          const index = place % count;

          const moved = focusIndexAfter(key, { index, count });

          if (!MOVES.includes(key)) {
            expect(moved).toBeUndefined();
            return;
          }
          expect(moved).toBeGreaterThanOrEqual(0);
          expect(moved).toBeLessThan(count);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("walks the whole menu and back to where it began with ArrowDown, and with ArrowUp, at every size", () => {
    for (let count = 1; count <= 8; count += 1) {
      for (const key of ["ArrowDown", "ArrowUp"]) {
        let index = 0;
        const visited = new Set<number>();
        for (let step = 0; step < count; step += 1) {
          visited.add(index);
          index = focusIndexAfter(key, { index, count }) ?? -1;
        }

        expect(visited.size, `${key} ${String(count)}`).toBe(count);
        expect(index, `${key} ${String(count)}`).toBe(0);
      }
    }
  });

  it("stays on the one item of a one-item menu for every move", () => {
    for (const key of MOVES) {
      expect(focusIndexAfter(key, { index: 0, count: 1 }), key).toBe(0);
    }
  });
});

describe("the real menu, with one language and with a current language it does not list", () => {
  function mountMenu(
    presentation: OrganizationPresentation | undefined,
    current: "ro" | "ru",
  ): void {
    browser.pathname = `/${current}/d/qa-design`;
    screen = mountInCatalogue(
      under(presentation, createElement(LocaleMenu)) as never,
      current,
    );
  }

  function trigger(): HTMLButtonElement {
    return requireIn<HTMLButtonElement>(
      mounted().container,
      '[data-testid="top-bar-locale"]',
    );
  }

  function press(key: string): void {
    act(() => {
      (document.activeElement as HTMLElement).dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
    });
  }

  function options(): HTMLAnchorElement[] {
    return allIn<HTMLAnchorElement>(
      mounted().container,
      '[data-testid^="top-bar-locale-option-"]',
    );
  }

  it("opens a one-item menu with focus on its item, and every move keeps it there", () => {
    mountMenu(offering(["ru"]), "ru");

    act(() => {
      trigger().click();
    });

    expect(options().map((option) => option.lang)).toEqual(["ru"]);
    expect(document.activeElement).toBe(options()[0]);
    for (const key of ["ArrowDown", "ArrowUp", "Home", "End"]) {
      press(key);
      expect(document.activeElement, key).toBe(options()[0]);
    }
    press("Escape");
    expect(options()).toHaveLength(0);
    expect(document.activeElement).toBe(trigger());
  });

  it("opens the menu of a language it does not list at the first item, marks none as current, and links only to what it lists", () => {
    mountMenu(offering(["ru"]), "ro");

    act(() => {
      trigger().click();
    });

    expect(options().map((option) => option.lang)).toEqual(["ru"]);
    expect(document.activeElement).toBe(options()[0]);
    expect(
      options().filter(
        (option) => option.getAttribute("aria-current") !== null,
      ),
    ).toHaveLength(0);
  });

  it("opens a two-item menu at the language on show, and the arrow keys walk both and wrap", () => {
    mountMenu(offering(["ro", "ru"]), "ru");

    act(() => {
      trigger().click();
    });
    expect(document.activeElement).toBe(options()[1]);
    press("ArrowDown");
    expect(document.activeElement).toBe(options()[0]);
    press("ArrowUp");
    expect(document.activeElement).toBe(options()[1]);
  });
});

describe("a switcher that would draw nothing draws no landmark", () => {
  it("draws no empty navigation landmark on an account page of an organization that offers one language", () => {
    screen = mountInCatalogue(
      under(
        offering(["ru"]),
        createElement(AccountShell, {
          locale: "ru",
          page: "login",
          children: "the page",
        }),
      ) as never,
      "ru",
    );

    const landmarks = allIn(mounted().container, "nav[aria-label]");
    const emptyOnes = landmarks.filter(
      (landmark) => landmark.querySelector("a") === null,
    );

    expect(emptyOnes).toHaveLength(0);
  });

  it("draws no empty navigation landmark of languages on a staff page of an organization that offers one language", async () => {
    screen = mountInCatalogue(
      under(
        offering(["ru"]),
        createElement(StaffShell, {
          locale: "ru",
          page: "kitchens",
          context: {
            role: "operator",
            email: STAFF_SESSION.email,
            navigation: ["kitchens"],
          },
          children: createElement("h1", null, "the page"),
        }),
      ) as never,
      "ru",
    );
    await flushPromises(5);

    const languageLandmarks = allIn(
      mounted().container,
      "nav[aria-label]",
    ).filter((landmark) => landmark.className.includes("localeNav"));

    expect(
      languageLandmarks.filter(
        (landmark) => landmark.querySelector("a") === null,
      ),
    ).toHaveLength(0);
  });
});

describe("Lemnaria's own row draws what no provider drew, to the byte", () => {
  it.each(routing.locales)(
    "gives the account page the same markup under the row's presentation and under none, in %s",
    (locale) => {
      const page = createElement(AccountShell, {
        locale,
        page: "login",
        children: "the page",
      });
      screen = mountInCatalogue(page as never, locale);
      const withoutProvider = markupOf(screen.container);
      screen.unmount();

      screen = mountInCatalogue(
        under(LEMNARIA_PRESENTATION, page) as never,
        locale,
      );

      expect(markupOf(screen.container)).toBe(withoutProvider);
    },
  );

  it.each(routing.locales)(
    "gives the staff page the same markup under the row's presentation and under none, in %s",
    async (locale) => {
      const page = createElement(StaffShell, {
        locale,
        page: "kitchens",
        context: {
          role: "operator",
          email: STAFF_SESSION.email,
          navigation: ["kitchens"],
        },
        children: createElement("h1", null, "the page"),
      });
      screen = mountInCatalogue(page as never, locale);
      await flushPromises(5);
      const withoutProvider = markupOf(screen.container);
      screen.unmount();
      resetAccountSessionForTests();

      screen = mountInCatalogue(
        under(LEMNARIA_PRESENTATION, page) as never,
        locale,
      );
      await flushPromises(5);

      expect(markupOf(screen.container)).toBe(withoutProvider);
    },
  );

  it.each(routing.locales)(
    "gives the design page's open menu the same markup under the row's presentation and under none, in %s",
    (locale) => {
      browser.pathname = `/${locale}/d/qa-design`;
      const open = (): void => {
        act(() => {
          requireIn<HTMLButtonElement>(
            mounted().container,
            '[data-testid="top-bar-locale"]',
          ).click();
        });
      };
      screen = mountInCatalogue(createElement(LocaleMenu) as never, locale);
      open();
      const withoutProvider = markupOf(screen.container);
      screen.unmount();

      screen = mountInCatalogue(
        under(LEMNARIA_PRESENTATION, createElement(LocaleMenu)) as never,
        locale,
      );
      open();

      expect(markupOf(screen.container)).toBe(withoutProvider);
    },
  );
});
