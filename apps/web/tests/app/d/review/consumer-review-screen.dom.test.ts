// @vitest-environment happy-dom
//
// The review screen: the screen as a request renders it, under a hidden price display and an ACTIVE book,
// draws no figure, no row amount, no rounding note, no flagged-total sentence and no depth line, in every state that has a
// price: a kitchen priced, past its wall, and built at 700 mm. The names, facts, the way to the editor and the call to
// action stay. Each state is first drawn under "shown" and must carry the price, so a screen that drew nothing cannot pass.
// What the page says is read by key from both catalogues.
import {
  DEEP_CABINET_DEPTH_MM,
  KITCHEN_L_DESIGN,
  type Design,
} from "@lemnaria/configurator-domain";
import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/scene/webgl-support", () => ({
  useWebGLSupport: () => "supported",
}));
vi.mock("@/review/review-scene", () => ({
  ReviewScene: () => createElement("div", { "data-testid": "scene-stub" }),
}));
vi.mock("@/app/configurator/configure/locale-menu", () => ({
  LocaleMenu: () => createElement("div", { "data-testid": "locale-menu" }),
}));
vi.mock("@/components/webgl-unavailable", () => ({
  WebGLUnavailable: () =>
    createElement("main", { "data-testid": "webgl-unavailable" }),
}));

import { ReviewScreen } from "@/app/d/[id]/review/review-screen";
import {
  PriceBookProvider,
  type PriceDisplay,
} from "@/price/price-book-provider";
import { ConfiguratorSnapshotProvider } from "@/store/configurator-snapshot";

import roMessages from "../../../../src/messages/ro.json";
import ruMessages from "../../../../src/messages/ru.json";
import { AN_AMOUNT, everythingSaidIn } from "../../../support/figures-in-text";
import { currencySuffixOf } from "../../../support/currency-suffix";
import { pastTheWall } from "../../../support/review-edits";
import { SAMPLE_PRICE_ROOT } from "../../../support/sample-price-root";

const DESIGN_ID = "design-under-review";
const MESSAGES = { ro: roMessages, ru: ruMessages } as const;
type Locale = keyof typeof MESSAGES;

const FIRST_BODY_ID = KITCHEN_L_DESIGN.placements[0]?.id ?? "";

interface ReviewState {
  readonly name: string;
  readonly design: Design;
  /** What the shown screen says that the hidden one must not, by key. */
  readonly shownSays: (locale: Locale) => readonly string[];
  readonly isRefused: boolean;
  /** Whether the shown review lists the depth line, whose label states a percentage and which the hidden one leaves out. */
  readonly hasADepthLine: boolean;
}

const STATES: readonly ReviewState[] = [
  {
    name: "a priced kitchen",
    design: KITCHEN_L_DESIGN,
    shownSays: (locale) => [MESSAGES[locale].review.roundedUpNote],
    isRefused: false,
    hasADepthLine: false,
  },
  {
    name: "a kitchen past its wall, whose total is flagged",
    design: pastTheWall(KITCHEN_L_DESIGN, new Set([FIRST_BODY_ID])),
    shownSays: (locale) => [
      MESSAGES[locale].review.roundedUpNote,
      MESSAGES[locale].price.overflowingTotalWarning,
    ],
    isRefused: true,
    hasADepthLine: false,
  },
  {
    name: "a kitchen built at 700 mm",
    design: {
      ...KITCHEN_L_DESIGN,
      settings: {
        ...KITCHEN_L_DESIGN.settings,
        cabinetDepthMm: DEEP_CABINET_DEPTH_MM,
      },
    },
    shownSays: (locale) => [MESSAGES[locale].review.roundedUpNote],
    isRefused: false,
    hasADepthLine: true,
  },
];

function render(
  design: Design,
  locale: Locale,
  display: PriceDisplay,
): HTMLElement {
  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(
    createElement(PriceBookProvider, {
      reviewMode: "quote",
      catalogue: undefined,
      root: SAMPLE_PRICE_ROOT,
      display,
      children: createElement(NextIntlClientProvider, {
        locale,
        messages: MESSAGES[locale] as typeof roMessages,
        timeZone: "Europe/Chisinau",
        children: createElement(ConfiguratorSnapshotProvider, {
          loaded: {
            design,
            designId: DESIGN_ID,
            revision: "1",
            canWrite: false,
          },
          children: createElement(ReviewScreen, { designId: DESIGN_ID }),
        }),
      }),
    }),
  );
  return container;
}

function allByTestId(page: HTMLElement, testId: string): Element[] {
  return [...page.querySelectorAll(`[data-testid="${testId}"]`)];
}

beforeEach(() => {
  document.body.replaceChildren();
});

describe.each(STATES)("$name", (state) => {
  describe.each(["ro", "ru"] as const)("in %s", (locale) => {
    it("draws a figure, row amounts and its price sentences when prices are shown, which is what the next case lacks", () => {
      const page = render(state.design, locale, "shown");

      expect(page.querySelector('[data-section="figure"]')).not.toBeNull();
      expect(allByTestId(page, "review-row-amount").length).toBeGreaterThan(0);
      for (const sentence of state.shownSays(locale)) {
        expect(page.textContent).toContain(sentence);
      }
    });

    it("draws no figure, no row amount, no rounding note, no flagged total and no currency when prices are hidden", () => {
      const page = render(state.design, locale, "hidden");

      expect(page.querySelector('[data-section="figure"]')).toBeNull();
      expect(allByTestId(page, "review-row-amount")).toHaveLength(0);
      for (const sentence of state.shownSays(locale)) {
        expect(page.textContent).not.toContain(sentence);
      }
      expect(everythingSaidIn(page)).not.toMatch(AN_AMOUNT);
      expect(everythingSaidIn(page)).not.toContain(currencySuffixOf(locale));
      expect(everythingSaidIn(page)).not.toMatch(/\d\s*%/u);
    });

    it("keeps the rows, their names, the way to the editor and the same call to action when prices are hidden", () => {
      const shown = render(state.design, locale, "shown");
      const hidden = render(state.design, locale, "hidden");
      const droppedRows = state.hasADepthLine ? 1 : 0;

      expect(allByTestId(hidden, "review-row")).toHaveLength(
        allByTestId(shown, "review-row").length - droppedRows,
      );
      const namesOf = (page: HTMLElement) =>
        allByTestId(page, "review-row-name").map((name) => name.textContent);
      expect(namesOf(shown)).toEqual(expect.arrayContaining(namesOf(hidden)));
      expect(allByTestId(hidden, "review-group-edit")).toHaveLength(
        allByTestId(shown, "review-group-edit").length,
      );
      const ctaOf = (page: HTMLElement) => {
        const cta = allByTestId(page, "review-cta")[0];
        return [cta?.tagName, cta?.getAttribute("aria-disabled")];
      };
      expect(ctaOf(hidden)).toEqual(ctaOf(shown));
      expect(ctaOf(hidden)[0]).toBe(state.isRefused ? "BUTTON" : "A");
    });
  });
});
