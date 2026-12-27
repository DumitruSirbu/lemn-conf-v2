// @vitest-environment happy-dom
//
// The settings sheet: under a consumer organization's hidden price display the sheet states no delta,
// no anchor, no figure, no flagged-total sentence and no depth percentage, and with no book it says the options cannot be
// shown, never the prices. Every case runs with an ACTIVE book and a "shown" control on the same state, so a sheet that
// drew nothing at all cannot pass; the no-book case is its own, against the line a manufacturer still reads.
//
// The model is asserted directly, and then the mounted sheet is swept for what a person could read.
import {
  DEEP_CABINET_DEPTH_MM,
  KITCHEN_L_BODY_CATALOG,
  KITCHEN_L_DESIGN,
  priceDesign,
  projectDesignForDisplay,
  SAMPLE_PRICE_BOOK,
  SAMPLE_PRICE_BOOK_VERSION,
  type PricingResult,
} from "@lemnaria/configurator-domain";
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PriceDisplay } from "@/price/price-book-provider";
import {
  NO_PRICE_BOOK,
  NO_TIER_OFFER,
  type PriceBookRoot,
} from "@/price/price-book-root";
import { GlobalSettings } from "@/settings/global-settings";
import {
  describeGlobalSettings,
  type DescribeGlobalSettingsInput,
  type GlobalSettingsView,
} from "@/settings/global-settings-model";
import { useConfiguratorStore } from "@/store/configurator-store";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { NOTHING_DISABLED } from "../support/availability";
import { MEASURED_DEEPENING_ROWS } from "../support/deepening-rows";
import { AN_AMOUNT, everythingSaidIn } from "../support/figures-in-text";
import { currencySuffixOf } from "../support/currency-suffix";
import {
  mountInCatalogue,
  type MountedScreen,
} from "../support/render-with-intl";
import { priceWordsIn } from "../support/price-words";
import { ro } from "../support/romanian-content";
import { SAMPLE_PRICE_ROOT } from "../support/sample-price-root";
import { offerThroughRoot } from "../support/tier-offer-world";

const PUBLISHED_PERCENT = 15;
const VISIBLE_SETTING_COUNT = 3;

const PRICED: PricingResult = priceDesign({
  deepeningRows: MEASURED_DEEPENING_ROWS,
  availability: NOTHING_DISABLED,
  design: KITCHEN_L_DESIGN,
  catalog: KITCHEN_L_BODY_CATALOG,
  book: SAMPLE_PRICE_BOOK,
  pricingVersion: SAMPLE_PRICE_BOOK_VERSION,
});

function inputUnderABook(display: PriceDisplay): DescribeGlobalSettingsInput {
  return {
    content: ro,
    pricing: PRICED,
    offer: offerThroughRoot(NOTHING_DISABLED),
    deepCabinetPercent: PUBLISHED_PERCENT,
    groups: projectDesignForDisplay(KITCHEN_L_DESIGN, KITCHEN_L_BODY_CATALOG),
    applied: {},
    pending: {},
    chosenColourCount: 0,
    display,
  };
}

function inputWithNoBook(display: PriceDisplay): DescribeGlobalSettingsInput {
  return {
    ...inputUnderABook(display),
    pricing: {
      ok: false,
      failure: {
        code: "INVALID_PRICE_BOOK",
        detail: "No price book is active",
      },
    },
    offer: NO_TIER_OFFER,
    deepCabinetPercent: undefined,
  };
}

function viewUnderABook(display: PriceDisplay): GlobalSettingsView {
  return describeGlobalSettings(inputUnderABook(display));
}

describe("the settings model under a book", () => {
  it("states deltas, anchors, a figure and the depth percentage when prices are shown, which is what the next case lacks", () => {
    const view = viewUnderABook("shown");

    expect(view.groups.flatMap((group) => group.options)).toSatisfy(
      (options: readonly { deltaText?: string }[]) =>
        options.some((option) => option.deltaText !== undefined),
    );
    expect(view.groups.every((group) => group.anchor !== undefined)).toBe(true);
    expect(view.figure).toBeDefined();
    expect(view.depthGroup.note).toBe(
      ro.globalSettings.depthNotePriced(
        DEEP_CABINET_DEPTH_MM,
        PUBLISHED_PERCENT,
      ),
    );
  });

  it("states no delta, no anchor, no figure, no flagged total and no depth percentage when prices are hidden", () => {
    const view = viewUnderABook("hidden");

    expect(view.groups.flatMap((group) => group.options)).not.toHaveLength(0);
    for (const group of view.groups) {
      expect(group.anchor).toBeUndefined();
      for (const option of group.options) {
        expect(option.deltaText).toBeUndefined();
      }
    }
    expect(view.figure).toBeUndefined();
    expect(view.overflowWarning).toBeUndefined();
    expect(view.depthGroup.note).toBe("");
  });

  it("keeps every option, the depth choices and the apply controls when prices are hidden", () => {
    const shown = viewUnderABook("shown");
    const hidden = viewUnderABook("hidden");

    expect(hidden.groups.map((group) => group.tierIds)).toEqual(
      shown.groups.map((group) => group.tierIds),
    );
    expect(
      hidden.groups.map((group) => group.options.map((one) => one.name)),
    ).toEqual(
      shown.groups.map((group) => group.options.map((one) => one.name)),
    );
    expect(hidden.depthGroup.options).toEqual(shown.depthGroup.options);
    expect(hidden.applyLabel).toBe(shown.applyLabel);
  });
});

describe("the settings model with no book", () => {
  it("says the options cannot be shown to a consumer, in place of the line about prices", () => {
    const view = describeGlobalSettings(inputWithNoBook("hidden"));

    for (const group of view.groups) {
      expect(group.unavailableText).toBe(ro.globalSettings.optionsUnavailable);
    }
    expect(view.depthGroup.note).toBe("");
    expect(JSON.stringify(view)).not.toContain(
      ro.globalSettings.pricesUnavailable,
    );
  });

  it("still says the prices cannot be shown to a manufacturer's customer", () => {
    const view = describeGlobalSettings(inputWithNoBook("shown"));

    for (const group of view.groups) {
      expect(group.unavailableText).toBe(ro.globalSettings.pricesUnavailable);
    }
    expect(view.depthGroup.note).toBe(ro.globalSettings.pricesUnavailable);
  });
});

describe("the mounted sheet, read as a person reads it", () => {
  let screen: MountedScreen | undefined;

  beforeEach(() => {
    vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
    useConfiguratorStore.getState().hydrate({
      design: KITCHEN_L_DESIGN,
      designId: "consumer-settings",
      revision: "1",
      canWrite: true,
    });
  });

  afterEach(() => {
    screen?.unmount();
    screen = undefined;
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  function openSheet(
    display: PriceDisplay,
    locale: "ro" | "ru",
    priceBook: PriceBookRoot = SAMPLE_PRICE_ROOT,
  ): string {
    screen = mountInCatalogue(
      createElement(
        "main",
        null,
        createElement(GlobalSettings, { visibleCount: VISIBLE_SETTING_COUNT }),
      ),
      locale,
      priceBook,
      display,
    );
    const trigger = screen.container.querySelector<HTMLElement>(
      '[data-testid="global-settings-trigger"]',
    );
    if (trigger === null) throw new Error("the sheet has no trigger");
    act(() => {
      trigger.click();
    });
    return everythingSaidIn(screen.container);
  }

  const CATALOGUES = { ro: roMessages, ru: ruMessages } as const;

  /** A tier delta as the catalogue words it: its sentence around a signed amount (the sheet states it with no currency). */
  function tierDeltaSentenceIn(locale: "ro" | "ru"): RegExp {
    const [before = "", after = ""] =
      CATALOGUES[locale].globalSettings.tierDelta.split("{addedAmount}");
    const escaped = (text: string) =>
      text.replace(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
    return new RegExp(
      `${escaped(before)}\\+\\d[\\d\\s]*${escaped(after)}`,
      "u",
    );
  }

  it.each(["ro", "ru"] as const)(
    "carries a currency, a tier delta and a depth percentage when prices are shown (%s)",
    (locale) => {
      const said = openSheet("shown", locale);

      expect(said).toMatch(AN_AMOUNT);
      expect(said).toMatch(tierDeltaSentenceIn(locale));
      expect(
        screen?.container.querySelector(
          '[data-testid="global-settings-depth-note"]',
        ),
      ).not.toBeNull();
    },
  );

  it.each(["ro", "ru"] as const)(
    "carries no currency, no tier delta and no depth percentage when prices are hidden (%s)",
    (locale) => {
      const said = openSheet("hidden", locale);

      expect(said).not.toMatch(AN_AMOUNT);
      expect(said).not.toContain(currencySuffixOf(locale));
      expect(said).not.toMatch(tierDeltaSentenceIn(locale));
      expect(said).not.toContain(
        CATALOGUES[locale].globalSettings.groupAnchors.material,
      );
      for (const testId of [
        "global-settings-delta",
        "global-settings-anchor",
        "global-settings-figure",
        "global-settings-depth-note",
        "global-settings-overflow",
      ]) {
        expect(
          screen?.container.querySelector(`[data-testid="${testId}"]`),
          testId,
        ).toBeNull();
      }
      expect(
        screen?.container.querySelectorAll(
          '[data-testid="global-settings-option"]',
        ).length,
      ).toBeGreaterThan(0);
    },
  );

  it("shows optionsUnavailable and never pricesUnavailable to a consumer with no book", () => {
    const said = openSheet("hidden", "ro", NO_PRICE_BOOK);

    expect(said).toContain(roMessages.globalSettings.optionsUnavailable);
    expect(said).not.toContain(roMessages.globalSettings.pricesUnavailable);
  });

  it("still shows pricesUnavailable to a manufacturer's customer with no book", () => {
    const said = openSheet("shown", "ro", NO_PRICE_BOOK);

    expect(said).toContain(roMessages.globalSettings.pricesUnavailable);
    expect(said).not.toContain(roMessages.globalSettings.optionsUnavailable);
  });
});

describe("the sheet's prose under a hidden display", () => {
  it("takes the price-free sentence for the material warning, the depth warning and the colour note", () => {
    const view = viewUnderABook("hidden");

    expect(view.warning).toBe(ro.globalSettings.materialWarningWithoutPrice);
    expect(view.depthGroup.warning).toBe(
      ro.globalSettings.depthWarningWithoutPrice,
    );
    expect(view.colourGroup?.note).toBe(
      ro.globalSettings.colourNoteWithoutPrice,
    );
  });

  it("keeps the sentences a manufacturer's customer reads as they were", () => {
    const view = viewUnderABook("shown");

    expect(view.warning).toBe(ro.globalSettings.materialWarning);
    expect(view.depthGroup.warning).toBe(ro.globalSettings.depthWarning);
    expect(view.colourGroup?.note).toBe(ro.globalSettings.colourNote);
  });

  it.each(["ro", "ru"] as const)(
    "has no price word in the price-free sentences in %s, and the shared ones do have one",
    (locale) => {
      const text = { ro: roMessages, ru: ruMessages }[locale].globalSettings;

      for (const sentence of [
        text.materialWarningWithoutPrice,
        text.depthWarningWithoutPrice,
        text.colourNoteWithoutPrice,
      ]) {
        expect(priceWordsIn(sentence, locale)).toEqual([]);
      }
      for (const sentence of [
        text.materialWarning,
        text.depthWarning,
        text.colourNote,
      ]) {
        expect(priceWordsIn(sentence, locale)).not.toEqual([]);
      }
    },
  );
});
