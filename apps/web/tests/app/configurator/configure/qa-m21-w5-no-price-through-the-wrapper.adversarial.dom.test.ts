// @vitest-environment happy-dom
//
// M21 W5 QA (W5-3, the state sweep the plan leaves to QA). The S1 to S3 tests inject `display` by hand into the editor and
// read `container.textContent`. This sweep differs on four counts:
//   1. the display is not injected: a request arrives on the CONSUMER organization's host (or Lemnaria's) and the page's own
//      `withActivePriceBook` decides it, over an ACTIVE book, so a wrapper that answered "shown" for every kind goes red here
//      with the whole screen as the witness;
//   2. everything a person or a screen reader is told is scanned over `document.body` (portalled sheets and popovers
//      included), with the attributes that carry words (`aria-label`, `title`, `alt`) AND the markup's own test ids;
//   3. both catalogues, with the currency read by key from each, so the sweep is not a sweep for one hardcoded word;
//   4. states the chrome test does not reach together: the settings sheet open (with a deep kitchen's percentage), a body
//      selected so the panel's header is up, the price notice with prices moved and an accessory withdrawn, the replacement
//      sheet owed, the share view, and a consumer organization with no book at all.
//
// Every state is drawn first for the manufacturer's host, and must carry a price there: "absent" means nothing from a screen
// that drew nothing.
import {
  DEEP_CABINET_DEPTH_MM,
  KITCHEN_L_DESIGN,
  type Design,
} from "@lemnaria/configurator-domain";
import { NextIntlClientProvider } from "next-intl";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const readActivePriceBook = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  usePathname: () => "/ro/d/abcdefghijklmnopqrstu",
}));
vi.mock("@/scene/webgl-support", () => ({
  useWebGLSupport: () => "supported",
}));
vi.mock("@/scene/kitchen-canvas", () => ({ default: () => null }));
vi.mock("@/lib/server/active-price-book", () => ({ readActivePriceBook }));

import {
  ConfigureScreen,
  type ConfigureScreenVariant,
} from "@/app/configurator/configure/configure-screen";
import { NO_PRICE_BOOK, type PriceBookRoot } from "@/price/price-book-root";
import { useConfiguratorStore } from "@/store/configurator-store";

import roMessages from "../../../../src/messages/ro.json";
import ruMessages from "../../../../src/messages/ru.json";
import { currencySuffixOf } from "../../../support/currency-suffix";
import {
  readSource,
  sourceFilesMatching,
} from "../../../lib/server/server-source-support";
import {
  A_ZERO_WITH_A_UNIT,
  AN_AMOUNT,
  everythingSaidIn,
} from "../../../support/figures-in-text";
import {
  accessoryName,
  beginTest,
  carryingMdf,
  endTest,
  hydrate,
  notice,
  ROOT_WITH_MDF_OFF,
  serveWorld,
  settle,
} from "../../../support/replacement-sheet-world";
import {
  serveRequestsAsConsumerOrganization,
  serveRequestsFrom,
} from "../../../support/request-world";
import { priceWordsIn } from "../../../support/price-words";
import { SAMPLE_PRICE_ROOT } from "../../../support/sample-price-root";

const { withActivePriceBook } = await import(
  "@/lib/server/with-active-price-book"
);

const MESSAGES = { ro: roMessages, ru: ruMessages } as const;
type Locale = keyof typeof MESSAGES;
const LOCALES: readonly Locale[] = ["ro", "ru"];
const MANUFACTURER_HOST = "lemnaria.example";

/** The test ids a price surface draws, wherever in the page it sits. The panel's flag region is left out on purpose: it is a
 *  live region the panel always mounts so a later warning is announced, and holds nothing until one is. */
const PRICE_TEST_IDS = [
  "price-row",
  "price-bar",
  "price-bar-total",
  "price-bar-label",
  "price-bar-replacement-pending",
  "price-breakdown",
  "price-breakdown-trigger",
  "price-bar-empty",
  "price-bar-overflow",
  "price-bar-flag-region",
  "price-breakdown-surface",
  "global-settings-figure",
  "panel-price",
  "panel-price-total",
  "panel-price-overflow",
];

/** A percentage, as a deep kitchen's note or a tier's delta states it. */
const A_PERCENTAGE = /\d\s?%/u;

const OVERFLOWING: Design = {
  ...KITCHEN_L_DESIGN,
  placements: KITCHEN_L_DESIGN.placements.map((placement, at) =>
    at === 0
      ? { ...placement, alongMm: KITCHEN_L_DESIGN.room.widthMm + 500 }
      : placement,
  ),
};

interface State {
  readonly name: string;
  readonly design: Design;
  readonly root: PriceBookRoot;
  readonly answer?: Record<string, unknown>;
  readonly variant?: ConfigureScreenVariant;
  /** What a customer does next: opens the settings sheet, selects a body. */
  readonly act?: (page: HTMLElement) => void;
}

const DEEP: Design = {
  ...KITCHEN_L_DESIGN,
  settings: {
    ...KITCHEN_L_DESIGN.settings,
    cabinetDepthMm: DEEP_CABINET_DEPTH_MM,
  },
};

function press(page: HTMLElement, testId: string): void {
  const control = page.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  if (control === null) throw new Error(`nothing is drawn as ${testId}`);
  act(() => {
    control.click();
  });
}

function selectFirstBody(): void {
  const first = useConfiguratorStore.getState().records[0];
  if (first === undefined) throw new Error("the design holds no body");
  act(() => {
    useConfiguratorStore.getState().select({ kind: "placement", id: first.id });
  });
}

const PRICES_MOVED_AND_AN_ACCESSORY_WITHDRAWN: State = {
  name: "prices moved and an accessory withdrawn",
  design: KITCHEN_L_DESIGN,
  // The notice answers at the pair `ROOT_WITH_MDF_OFF` carries; under another the page would draw no banner at all.
  root: ROOT_WITH_MDF_OFF,
  answer: {
    pricesChanged: true,
    removedAccessories: [{ accessoryId: "dishDryingRack" }],
  },
};

const STATES: readonly State[] = [
  {
    name: "a priced kitchen",
    design: KITCHEN_L_DESIGN,
    root: SAMPLE_PRICE_ROOT,
  },
  {
    name: "a priced kitchen, shared",
    design: KITCHEN_L_DESIGN,
    root: SAMPLE_PRICE_ROOT,
    variant: "shared",
  },
  {
    name: "an empty kitchen",
    design: { ...KITCHEN_L_DESIGN, placements: [] },
    root: SAMPLE_PRICE_ROOT,
  },
  {
    name: "a kitchen with a flagged total",
    design: OVERFLOWING,
    root: SAMPLE_PRICE_ROOT,
  },
  {
    name: "a priced kitchen with the settings sheet open",
    design: KITCHEN_L_DESIGN,
    root: SAMPLE_PRICE_ROOT,
    act: (page) => {
      press(page, "global-settings-trigger");
    },
  },
  {
    name: "a deep kitchen with the settings sheet open",
    design: DEEP,
    root: SAMPLE_PRICE_ROOT,
    act: (page) => {
      press(page, "global-settings-trigger");
    },
  },
  {
    name: "a priced kitchen with a body selected",
    design: KITCHEN_L_DESIGN,
    root: SAMPLE_PRICE_ROOT,
    act: selectFirstBody,
  },
  PRICES_MOVED_AND_AN_ACCESSORY_WITHDRAWN,
  {
    name: "a replacement owed",
    design: carryingMdf(),
    root: ROOT_WITH_MDF_OFF,
  },
  {
    name: "a replacement owed, with its chooser open",
    design: carryingMdf(),
    root: ROOT_WITH_MDF_OFF,
    act: (page) => {
      press(page, "replacement-choose");
    },
  },
];

let container: HTMLDivElement | undefined;
let root: Root | undefined;

beforeEach(() => {
  beginTest();
  readActivePriceBook.mockReset();
});

afterEach(async () => {
  if (root !== undefined) {
    const mounted = root;
    act(() => {
      mounted.unmount();
    });
  }
  root = undefined;
  container?.remove();
  container = undefined;
  await endTest();
});

function serveAs(kind: "consumer" | "manufacturer"): void {
  if (kind === "consumer") serveRequestsAsConsumerOrganization();
  else serveRequestsFrom(MANUFACTURER_HOST);
}

async function mountThroughTheWrapper(
  state: State,
  kind: "consumer" | "manufacturer",
  locale: Locale,
): Promise<HTMLElement> {
  serveAs(kind);
  readActivePriceBook.mockResolvedValue(state.root);
  hydrate(state.design);
  serveWorld({ notices: [notice(state.answer)] });
  const page: ReactElement = await withActivePriceBook(
    createElement(NextIntlClientProvider, {
      locale,
      messages: MESSAGES[locale] as typeof roMessages,
      timeZone: "Europe/Chisinau",
      children: createElement(ConfigureScreen, {
        variant: state.variant ?? "owner",
      }),
    }),
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const mounted = root;
  act(() => {
    mounted.render(page);
  });
  await settle();
  state.act?.(container);
  await settle();
  return document.body;
}

function priceTestIdsDrawnIn(page: HTMLElement): string[] {
  return PRICE_TEST_IDS.filter(
    (testId) => page.querySelector(`[data-testid="${testId}"]`) !== null,
  );
}

/** What the end of a priced sentence says that its unpriced twin does not: the part a consumer's sheet leaves out. */
function pricedTailOf(priced: string, unpriced: string): string {
  let common = 0;
  while (priced[common] === unpriced[common]) common += 1;
  return priced.slice(common).trim();
}

/** The sentences of the catalogue that speak of a price, by key, in one locale. */
function pricedSentencesOf(locale: Locale): string[] {
  const text = MESSAGES[locale];
  return [
    text.price.overflowingTotalWarning,
    text.price.emptyKitchenPrompt,
    text.replacementSheet.priceAfterChoosing,
    text.replacementSheet.priceAfterApplying,
    text.customerPriceNotice.body,
    text.customerPriceNotice.alsoUpdated,
    text.globalSettings.pricesUnavailable,
    pricedTailOf(
      text.replacementSheet.bodyOne,
      text.replacementSheet.bodyOneUnpriced,
    ),
    pricedTailOf(
      text.replacementSheet.bodyMany,
      text.replacementSheet.bodyManyUnpriced,
    ),
  ];
}

function pricedSentencesIn(page: HTMLElement, locale: Locale): string[] {
  const said = everythingSaidIn(page);
  return pricedSentencesOf(locale).filter((sentence) =>
    said.includes(sentence),
  );
}

function figuresIn(page: HTMLElement, locale: Locale): string[] {
  const said = everythingSaidIn(page);
  return [
    AN_AMOUNT.exec(said)?.[0],
    A_ZERO_WITH_A_UNIT.exec(said)?.[0],
    A_PERCENTAGE.exec(said)?.[0],
    said.includes(currencySuffixOf(locale))
      ? currencySuffixOf(locale)
      : undefined,
  ].filter((found): found is string => found !== undefined);
}

describe.each(LOCALES)("in %s", (locale) => {
  describe.each(STATES)("$name", (state) => {
    it("is drawn with a price on the manufacturer's host, which is what the consumer's page lacks", async () => {
      const page = await mountThroughTheWrapper(state, "manufacturer", locale);

      const hasAPrice =
        figuresIn(page, locale).length > 0 ||
        priceTestIdsDrawnIn(page).length > 0;
      expect(hasAPrice).toBe(true);
      expect(priceWordsIn(everythingSaidIn(page), locale)).not.toEqual([]);
    });

    it("is drawn with no price, no price element and no price sentence on the consumer organization's host", async () => {
      const page = await mountThroughTheWrapper(state, "consumer", locale);

      expect(priceTestIdsDrawnIn(page)).toEqual([]);
      expect(figuresIn(page, locale)).toEqual([]);
      expect(pricedSentencesIn(page, locale)).toEqual([]);
      expect(priceWordsIn(everythingSaidIn(page), locale)).toEqual([]);
      expect(page.innerHTML).not.toContain(currencySuffixOf(locale).trim());
    });
  });
});

describe("the sweep's own instruments", () => {
  it("lists only test ids that the source draws, so none of them is a name that can never match", () => {
    const missing = PRICE_TEST_IDS.filter(
      (testId) =>
        sourceFilesMatching(new RegExp(`["'\`]${testId}["'\`]`, "u")).length ===
        0,
    );

    expect(missing).toEqual([]);
    expect(readSource("price/price-bar.tsx")).toContain("price-bar-total");
  });

  it.each(LOCALES)(
    "reads the priced tails in %s as sentences long enough to be one, and never as the unpriced twin's own words",
    (locale) => {
      for (const sentence of pricedSentencesOf(locale)) {
        expect(sentence.length).toBeGreaterThan(8);
      }
      expect(MESSAGES[locale].replacementSheet.bodyOneUnpriced).not.toContain(
        pricedTailOf(
          MESSAGES[locale].replacementSheet.bodyOne,
          MESSAGES[locale].replacementSheet.bodyOneUnpriced,
        ),
      );
    },
  );
});

describe("what the consumer's page keeps", () => {
  it("still says an accessory was withdrawn, and not that prices moved", async () => {
    const page = await mountThroughTheWrapper(
      PRICES_MOVED_AND_AN_ACCESSORY_WITHDRAWN,
      "consumer",
      "ro",
    );

    expect(page.textContent).toContain(
      roMessages.replacementSheet.accessoryRemoved.replace(
        "{name}",
        accessoryName("dishDryingRack"),
      ),
    );
    expect(page.textContent).not.toContain(roMessages.customerPriceNotice.body);
  });
});

const CONSUMER_TIER_COUNT = 6;

describe("a consumer organization with no book at all", () => {
  it.each(LOCALES)(
    "opens its settings sheet in %s with the catalogue's tiers and neither unavailable line",
    async (locale) => {
      const state: State = {
        name: "no book",
        design: KITCHEN_L_DESIGN,
        root: NO_PRICE_BOOK,
        act: (page) => {
          press(page, "global-settings-trigger");
        },
      };

      const page = await mountThroughTheWrapper(state, "consumer", locale);

      expect(page.textContent).not.toContain(
        MESSAGES[locale].globalSettings.optionsUnavailable,
      );
      expect(page.textContent).not.toContain(
        MESSAGES[locale].globalSettings.pricesUnavailable,
      );
      expect(
        page.querySelectorAll('[data-testid="global-settings-option"]'),
      ).toHaveLength(CONSUMER_TIER_COUNT);
      expect(priceTestIdsDrawnIn(page)).toEqual([]);
    },
  );
});
