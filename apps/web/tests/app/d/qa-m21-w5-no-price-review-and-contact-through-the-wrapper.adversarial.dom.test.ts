// @vitest-environment happy-dom
//
// M21 W5 QA (W5-3, the review and the contact page, through the page's own wrapper). The S3 tests inject `display` into the
// review model, the review screen and the contact card by hand. Here a request arrives on the consumer organization's host
// (or the manufacturer's), `withActivePriceBook` decides, and the whole mounted screen is swept: text, `aria-label`, `title`
// and `alt`, both catalogues, the priced sentences by key, and the review's and the card's own test ids. Each state is
// drawn first for the manufacturer, which must carry a price, so "absent" is not the absence of a screen.
import {
  KITCHEN_L_DESIGN,
  DEEP_CABINET_DEPTH_MM,
  type Design,
} from "@lemnaria/configurator-domain";
import { NextIntlClientProvider } from "next-intl";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const readActivePriceBook = vi.hoisted(() => vi.fn());

vi.mock("@/lib/server/active-price-book", () => ({ readActivePriceBook }));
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

import { ContactScreen } from "@/contact/contact-screen";
import { ReviewScreen } from "@/app/d/[id]/review/review-screen";
import { NO_PRICE_BOOK, type PriceBookRoot } from "@/price/price-book-root";
import { useConfiguratorStore } from "@/store/configurator-store";

import roMessages from "../../../src/messages/ro.json";
import ruMessages from "../../../src/messages/ru.json";
import { currencySuffixOf } from "../../support/currency-suffix";
import { AN_AMOUNT, everythingSaidIn } from "../../support/figures-in-text";
import { priceWordsIn } from "../../support/price-words";
import { pastTheWall } from "../../support/review-edits";
import {
  serveRequestsAsConsumerOrganization,
  serveRequestsFrom,
} from "../../support/request-world";
import { SAMPLE_PRICE_ROOT } from "../../support/sample-price-root";

const { withActivePriceBook } = await import(
  "@/lib/server/with-active-price-book"
);

const MESSAGES = { ro: roMessages, ru: ruMessages } as const;
type Locale = keyof typeof MESSAGES;
const LOCALES: readonly Locale[] = ["ro", "ru"];
const DESIGN_ID = "qa-w5-review-design";
const REVISION = "3";
const MANUFACTURER_HOST = "lemnaria.example";
const FIRST_BODY_ID = KITCHEN_L_DESIGN.placements[0]?.id ?? "";

/** What a figure, a row amount or the review's price sections are drawn as. */
const PRICE_SELECTORS = [
  '[data-section="figure"]',
  '[data-testid="review-row-amount"]',
  '[data-testid="price-bar"]',
  '[data-testid="price-breakdown"]',
];

/** Prose that speaks of a price and states none, by key: the estimate notices of the review among them. */
const PRICED_TAIL_KEYS = [
  (text: (typeof MESSAGES)[Locale]) => text.review.roundedUpNote,
  (text: (typeof MESSAGES)[Locale]) => text.price.overflowingTotalWarning,
  (text: (typeof MESSAGES)[Locale]) => text.priceBreakdown.disclaimer,
  (text: (typeof MESSAGES)[Locale]) => text.priceBreakdown.note,
  (text: (typeof MESSAGES)[Locale]) => text.priceBreakdown.notIncluded,
  (text: (typeof MESSAGES)[Locale]) =>
    text.review.refusalReasons.PRICING_FAILED,
  (text: (typeof MESSAGES)[Locale]) => text.contact.subheading,
];

interface State {
  readonly name: string;
  readonly design: Design;
  readonly root: PriceBookRoot;
}

const STATES: readonly State[] = [
  {
    name: "a priced kitchen",
    design: KITCHEN_L_DESIGN,
    root: SAMPLE_PRICE_ROOT,
  },
  {
    name: "a kitchen past its wall, whose total is flagged",
    design: pastTheWall(KITCHEN_L_DESIGN, new Set([FIRST_BODY_ID])),
    root: SAMPLE_PRICE_ROOT,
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
    root: SAMPLE_PRICE_ROOT,
  },
  {
    name: "an empty kitchen",
    design: { ...KITCHEN_L_DESIGN, placements: [] },
    root: SAMPLE_PRICE_ROOT,
  },
  {
    name: "an organization with no book",
    design: KITCHEN_L_DESIGN,
    root: NO_PRICE_BOOK,
  },
];

let container: HTMLDivElement | undefined;
let root: Root | undefined;

beforeEach(() => {
  readActivePriceBook.mockReset();
  document.body.replaceChildren();
});

afterEach(() => {
  if (root !== undefined) {
    const mounted = root;
    act(() => {
      mounted.unmount();
    });
  }
  root = undefined;
  container?.remove();
  container = undefined;
});

type Screen = "review" | "contact";

async function mountThroughTheWrapper(
  screen: Screen,
  state: State,
  kind: "consumer" | "manufacturer",
  locale: Locale,
): Promise<HTMLElement> {
  if (kind === "consumer") serveRequestsAsConsumerOrganization();
  else serveRequestsFrom(MANUFACTURER_HOST);
  readActivePriceBook.mockResolvedValue(state.root);
  useConfiguratorStore.setState(useConfiguratorStore.getInitialState());
  useConfiguratorStore.getState().hydrate({
    design: state.design,
    designId: DESIGN_ID,
    revision: REVISION,
    canWrite: true,
  });
  const child: ReactElement =
    screen === "review"
      ? createElement(ReviewScreen, { designId: DESIGN_ID })
      : createElement(ContactScreen, {
          designId: DESIGN_ID,
          loadedRevision: REVISION,
          isSendable: true,
          sentReference: { kind: "none" },
        });
  const page = await withActivePriceBook(
    createElement(NextIntlClientProvider, {
      locale,
      messages: MESSAGES[locale] as typeof roMessages,
      timeZone: "Europe/Chisinau",
      children: child,
    }),
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const mounted = root;
  act(() => {
    mounted.render(page);
  });
  return document.body;
}

function pricedSentencesIn(page: HTMLElement, locale: Locale): string[] {
  const said = everythingSaidIn(page);
  return PRICED_TAIL_KEYS.map((read) => read(MESSAGES[locale])).filter(
    (sentence) => said.includes(sentence),
  );
}

function priceSurfacesIn(page: HTMLElement): string[] {
  return PRICE_SELECTORS.filter(
    (selector) => page.querySelector(selector) !== null,
  );
}

function figuresIn(page: HTMLElement, locale: Locale): string[] {
  const said = everythingSaidIn(page);
  return [
    AN_AMOUNT.exec(said)?.[0],
    /\d\s?%/u.exec(said)?.[0],
    said.includes(currencySuffixOf(locale))
      ? currencySuffixOf(locale)
      : undefined,
  ].filter((found): found is string => found !== undefined);
}

describe.each(["review", "contact"] as const)("the %s page", (screen) => {
  describe.each(LOCALES)("in %s", (locale) => {
    describe.each(STATES)("$name", (state) => {
      const hasABook = state.root.kind === "active";
      const holdsABody = state.design.placements.length > 0;
      // A flagged kitchen is refused on the contact page: its card carries no figure even for the manufacturer.
      const carriesAFigureWhenShown = !(
        screen === "contact" && state.name.startsWith("a kitchen past")
      );

      if (hasABook && holdsABody && carriesAFigureWhenShown)
        it("carries a price on the manufacturer's host, which is what the consumer's page lacks", async () => {
          const page = await mountThroughTheWrapper(
            screen,
            state,
            "manufacturer",
            locale,
          );

          expect(
            figuresIn(page, locale).length > 0 ||
              priceSurfacesIn(page).length > 0,
          ).toBe(true);
          expect(priceWordsIn(everythingSaidIn(page), locale)).not.toEqual([]);
        });

      it("carries no price surface, no figure, no currency and no price sentence on the consumer organization's host", async () => {
        const page = await mountThroughTheWrapper(
          screen,
          state,
          "consumer",
          locale,
        );

        expect(priceSurfacesIn(page)).toEqual([]);
        expect(figuresIn(page, locale)).toEqual([]);
        expect(pricedSentencesIn(page, locale)).toEqual([]);
        expect(priceWordsIn(everythingSaidIn(page), locale)).toEqual([]);
        expect(page.innerHTML).not.toContain(currencySuffixOf(locale).trim());
        expect(page.textContent.length).toBeGreaterThan(0);
      });
    });
  });
});
