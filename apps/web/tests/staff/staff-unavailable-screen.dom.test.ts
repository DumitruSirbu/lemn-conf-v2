// @vitest-environment happy-dom
//
// The page the three staff areas draw when the server gate could not read the session store (M13 W9-c1): kitchens, the
// audit log and presets each wore their own copy of it; one shared screen now draws all three, and only the title is
// the area's own. The expected markup below was captured from the three copies before they were replaced, so a class,
// a heading level, a role or a word that moved fails here.
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StaffAuditUnavailableScreen } from "@/staff/staff-audit-page";
import { StaffKitchensUnavailableScreen } from "@/staff/staff-kitchens-states";
import { StaffPresetsUnavailableScreen } from "@/staff/staff-presets-screen";
import { StaffUnavailableScreen } from "@/staff/staff-unavailable-screen";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import {
  byWords,
  click,
  mountInCatalogue,
  requireIn,
  type MountedScreen,
  type TestLocale,
} from "../support/render-with-intl";

interface ScreenWords {
  readonly back: string;
  readonly noticeTitle: string;
  readonly noticeBody: string;
  readonly retry: string;
}

interface AreaTitles {
  readonly kitchens: string;
  readonly audit: string;
  readonly presets: string;
}

const LOCALES: readonly TestLocale[] = ["ro", "ru"];

const CATALOGUES = { ro: roMessages, ru: ruMessages } as const;

function wordsOf(locale: TestLocale): ScreenWords {
  const catalogue = CATALOGUES[locale];
  return {
    back: catalogue.accountShell.backToConfigurator,
    noticeTitle: catalogue.accountForm.unavailableTitle,
    noticeBody: catalogue.accountForm.unavailableBody,
    retry: catalogue.accountForm.retry,
  };
}

function titlesOf(locale: TestLocale): AreaTitles {
  const catalogue = CATALOGUES[locale];
  return {
    kitchens: catalogue.staffKitchens.title,
    audit: catalogue.staffAudit.title,
    presets: catalogue.staffPresets.title,
  };
}

let screen: MountedScreen | null = null;

afterEach(() => {
  screen?.unmount();
  screen = null;
  vi.unstubAllGlobals();
});

function markupOf(
  element: Parameters<typeof mountInCatalogue>[0],
  locale: TestLocale,
): string {
  screen = mountInCatalogue(element, locale);
  return withoutClassHashes(screen.container.innerHTML);
}

// A CSS-module class reads `_name_<hash>`; the hash follows the stylesheet's path, which is not what is under test.
function withoutClassHashes(markup: string): string {
  return markup.replace(/_([A-Za-z0-9]+)_[0-9a-f]{6}\b/g, "$1");
}

function expectedMarkup(locale: TestLocale, title: string): string {
  const words = wordsOf(locale);
  return [
    `<div class="screen">`,
    `<header class="nav">`,
    `<a class="back" href="/${locale}">`,
    `<span class="backMark" aria-hidden="true">‹</span>`,
    `<span class="backText">${words.back}</span>`,
    `</a>`,
    `<span class="wordmark">Lemnaria</span>`,
    `</header>`,
    `<main class="stageWide"><div class="cardWide">`,
    `<div class="pane">`,
    `<div class="head"><h1 class="heading">${title}</h1></div>`,
    `<div class="notice" data-tone="error" role="alert" tabindex="-1">`,
    `<span class="noticeMark" aria-hidden="true"></span>`,
    `<div class="noticeText">`,
    `<span class="noticeTitle">${words.noticeTitle}</span>`,
    `<span class="noticeBody">${words.noticeBody}</span>`,
    `</div></div></div>`,
    `<div class="actions">`,
    `<button type="button" class="submit">${words.retry}</button>`,
    `</div></div></main></div>`,
  ].join("");
}

describe.each(LOCALES)(
  "the unavailable page of each staff area, in %s",
  (locale) => {
    it("kitchens draws the pre-extraction markup under its own title", () => {
      const markup = markupOf(
        createElement(StaffKitchensUnavailableScreen, { locale }),
        locale,
      );

      expect(markup).toBe(expectedMarkup(locale, titlesOf(locale).kitchens));
    });

    it("the audit log draws the pre-extraction markup under its own title", () => {
      const markup = markupOf(
        createElement(StaffAuditUnavailableScreen, { locale }),
        locale,
      );

      expect(markup).toBe(expectedMarkup(locale, titlesOf(locale).audit));
    });

    it("presets draws the pre-extraction markup under its own title", () => {
      const markup = markupOf(
        createElement(StaffPresetsUnavailableScreen, { locale }),
        locale,
      );

      expect(markup).toBe(expectedMarkup(locale, titlesOf(locale).presets));
    });
  },
);

describe.each(LOCALES)("the shared unavailable screen, in %s", (locale) => {
  const title = "A title the caller lends";
  const sharedScreen = createElement(StaffUnavailableScreen, { locale, title });

  it("is headed by the title it is lent, and nothing else of the page changes", () => {
    expect(markupOf(sharedScreen, locale)).toBe(expectedMarkup(locale, title));
  });

  it("tells the service is not there, as an alert", () => {
    markupOf(sharedScreen, locale);

    expect(
      requireIn(mountedContainer(), '[role="alert"]').textContent,
    ).toContain(wordsOf(locale).noticeTitle);
  });

  it("asks for the page itself again when the one button is pressed", () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { assign: () => undefined, reload });
    markupOf(sharedScreen, locale);

    click(byWords(mountedContainer(), "button", wordsOf(locale).retry));

    expect(reload).toHaveBeenCalledTimes(1);
  });
});

function mountedContainer(): HTMLElement {
  if (screen === null) throw new Error("no screen is mounted");
  return screen.container;
}
