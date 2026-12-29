// @vitest-environment happy-dom
//
// The menu a person is really given (A3-1). The menu tests of the dashboard hand the frame a list
// they wrote by hand, so a regression in the server's order cannot reach them, and they compare words with catalogue keys,
// so a wrong word under the right key passes them. Here the list is the one `staffNavigationOf` gives each role, and the
// words are written out where the plan prints them (the catalogue pages, Russian throughout), and the two Romanian entries the plan does not spell are read from `ro.json` by key.
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { staffNavigationOf } from "@/lib/server/staff/staff-page";
import roMessages from "@/messages/ro.json";
import { staffPathOf } from "@/staff/staff-paths";

import {
  click,
  allIn,
  requireIn,
  type MountedScreen,
  type TestLocale,
} from "../support/render-with-intl";
import {
  contextOf,
  leaveTheStaffServer,
  mountInStaffFrame,
  stubTheStaffServer,
} from "../price-dashboard/staff-frame-harness";

const DESKTOP_NAV = '[data-testid="staff-nav"]';
const SHEET = '[data-testid="staff-menu-sheet"]';
const MENU_BUTTON = '[data-testid="staff-menu-button"]';

const WORDS = {
  ro: {
    catalog: "Catalog",
    catalogPages: [
      "Dulapuri",
      "Feronerie",
      "Materiale",
      "Accesorii",
      roMessages.priceDashboard.nav.defaults,
      "Presete",
    ],
    kitchens: roMessages.staffShell.navKitchens,
  },
  ru: {
    catalog: "Каталог",
    catalogPages: [
      "Шкафы",
      "Фурнитура",
      "Материалы",
      "Аксессуары",
      "Настройки по умолчанию",
      "Пресеты",
    ],
    kitchens: "Кухни клиентов",
  },
} as const;

const ADMINISTRATOR = { role: "administrator", isEmailVerified: true } as const;
const OPERATOR = { role: "operator", isEmailVerified: true } as const;
const LOCALES: readonly TestLocale[] = ["ro", "ru"];

let screen: MountedScreen | undefined;

beforeEach(() => {
  stubTheStaffServer();
});

afterEach(() => {
  screen?.unmount();
  screen = undefined;
  leaveTheStaffServer();
});

async function mountFor(
  role: "administrator" | "operator",
  locale: TestLocale,
  page: "kitchens" | "presets" = "kitchens",
): Promise<HTMLElement> {
  const holder = role === "administrator" ? ADMINISTRATOR : OPERATOR;
  screen = await mountInStaffFrame({
    locale,
    page,
    context: contextOf(
      role,
      staffNavigationOf(holder, { kind: "manufacturer" }),
    ),
    children: null,
  });
  return screen.container;
}

function sheetOf(container: HTMLElement): HTMLElement {
  click(requireIn<HTMLButtonElement>(container, MENU_BUTTON));
  return requireIn(container, SHEET);
}

/** What a navigation says, group by group: the heading (empty for a group with none) and the names of its links. */
function groupsIn(nav: HTMLElement, groupSelector: string) {
  return allIn(nav, groupSelector).map((group) => ({
    heading:
      document.getElementById(group.getAttribute("aria-labelledby") ?? "")
        ?.textContent ??
      allIn(group, "p")[0]?.textContent ??
      "",
    links: allIn<HTMLAnchorElement>(group, "a").map((link) => ({
      href: link.getAttribute("href"),
      name: link.querySelector("span")?.textContent ?? link.textContent,
    })),
  }));
}

describe.each(LOCALES)(
  "the administrator's menu, built from the server's own list (%s)",
  (locale) => {
    const words = WORDS[locale];

    it("holds the Catalog group in the plan's order, Presete last, on the desktop", async () => {
      const container = await mountFor("administrator", locale);

      const catalog = groupsIn(
        requireIn(container, DESKTOP_NAV),
        ":scope > div",
      ).find((group) => group.heading === words.catalog);

      expect(catalog?.links.map((link) => link.name)).toEqual([
        ...words.catalogPages,
      ]);
      expect(catalog?.links.at(-1)?.href).toBe(staffPathOf(locale, "presets"));
    });

    it("holds the same Catalog group, in the same order, in the phone's sheet", async () => {
      const container = await mountFor("administrator", locale);
      const sheet = sheetOf(container);

      const catalog = groupsIn(sheet, 'nav [role="group"]').find(
        (group) => group.heading === words.catalog,
      );

      expect(catalog?.links.map((link) => link.name)).toEqual([
        ...words.catalogPages,
      ]);
    });

    it("stands Presete under the Catalog heading and under no other, on both surfaces", async () => {
      const container = await mountFor("administrator", locale);
      const surfaces = [
        groupsIn(requireIn(container, DESKTOP_NAV), ":scope > div"),
        groupsIn(sheetOf(container), 'nav [role="group"]'),
      ];

      for (const groups of surfaces) {
        const holders = groups.filter((group) =>
          group.links.some(
            (link) => link.href === staffPathOf(locale, "presets"),
          ),
        );
        expect(holders.map((group) => group.heading)).toEqual([words.catalog]);
      }
    });

    it("marks Presete as the current page when it is the page, and no other link", async () => {
      const container = await mountFor("administrator", locale, "presets");

      expect(
        allIn(container, `${DESKTOP_NAV} a[aria-current="page"]`).map((link) =>
          link.getAttribute("href"),
        ),
      ).toEqual([staffPathOf(locale, "presets")]);
    });

    it("marks Presete as current on no other page", async () => {
      const container = await mountFor("administrator", locale, "kitchens");

      expect(
        allIn(container, `${DESKTOP_NAV} a[aria-current="page"]`).map((link) =>
          link.getAttribute("href"),
        ),
      ).toEqual([staffPathOf(locale, "kitchens")]);
    });
  },
);

describe.each(LOCALES)(
  "the operator's menu, built from the server's own list (%s)",
  (locale) => {
    const words = WORDS[locale];

    it("is one link, to the kitchens, on the desktop", async () => {
      const container = await mountFor("operator", locale);

      expect(
        allIn<HTMLAnchorElement>(requireIn(container, DESKTOP_NAV), "a").map(
          (link) => [link.getAttribute("href"), link.textContent],
        ),
      ).toEqual([[staffPathOf(locale, "kitchens"), words.kitchens]]);
    });

    it("is the same one link in the phone's sheet", async () => {
      const container = await mountFor("operator", locale);

      expect(
        allIn<HTMLAnchorElement>(sheetOf(container), "nav a").map((link) =>
          link.getAttribute("href"),
        ),
      ).toEqual([staffPathOf(locale, "kitchens")]);
    });

    it("holds no word of the Catalog, of the presets or of the prices anywhere on the page", async () => {
      const container = await mountFor("operator", locale);
      sheetOf(container);

      for (const word of [words.catalog, ...words.catalogPages]) {
        expect(container.textContent).not.toContain(word);
      }
      expect(container.querySelector('a[href*="/presets"]')).toBeNull();
    });
  },
);
