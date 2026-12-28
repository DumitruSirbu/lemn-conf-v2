// @vitest-environment happy-dom
//
// A consumer organization has no price book, and its settings sheet still offers what its catalogue declares: three
// materials and three hardware tiers, by name, with no amount, and *Aplică* sends the catalogue's ids so the choice
// is stored. The sheet is the same under a book of the same page, because a consumer takes nothing from it.
import {
  CONSUMER_WHOLE_KITCHEN_CATALOGUE,
  KITCHEN_L_BODY_CATALOG,
  KITCHEN_L_DESIGN,
  projectDesignForDisplay,
} from "@lemnaria/configurator-domain";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { offerFromCatalogue } from "@/price/catalogue-tier-offer";
import { NO_PRICE_BOOK, NO_TIER_OFFER } from "@/price/price-book-root";
import {
  describeGlobalSettings,
  type DescribeGlobalSettingsInput,
} from "@/settings/global-settings-model";
import { useConfiguratorStore } from "@/store/configurator-store";

import roMessages from "../../src/messages/ro.json";
import { createFakeProbeFactory } from "../support/fake-body-probe";
import { AN_AMOUNT, everythingSaidIn } from "../support/figures-in-text";
import {
  all,
  mountSettings,
  mountSettingsAsConsumer,
  one,
  openSheet,
  press,
  unmountScreen,
  within,
} from "../support/mounted-screen";
import { priceWordsIn } from "../support/price-words";
import {
  RENAMED_TIER_ROOT,
  THE_BOOKS_OWN_TIER_WORD,
} from "../support/renamed-tier-book-root";
import { ro } from "../support/romanian-content";
import { SAMPLE_PRICE_ROOT } from "../support/sample-price-root";

const MATERIAL_TIER_IDS = [
  "material.melamine",
  "material.painted-mdf",
  "material.veneer",
];
const HARDWARE_TIER_IDS = [
  "hardware.standard",
  "hardware.soft-close",
  "hardware.premium",
];

// `hydrate` keeps what it holds for a design id it already has, so each test mounts a design of its own.
let hydrations = 0;

beforeEach(() => {
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
  const store = useConfiguratorStore.getState();
  store.attachBodyProbe(createFakeProbeFactory());
  store.hydrate({
    design: { ...KITCHEN_L_DESIGN, settings: { cabinetDepthMm: 600 } },
    designId: `consumer-catalogue-settings-${String((hydrations += 1))}`,
    revision: "1",
    canWrite: true,
  });
});

afterEach(() => {
  unmountScreen();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

function optionsOf(groupKey: "material" | "hardware"): HTMLElement[] {
  const group = all("global-settings-group")[groupKey === "material" ? 0 : 1];
  if (group === undefined) throw new Error(`no ${groupKey} group`);
  return [
    ...group.querySelectorAll<HTMLElement>(
      '[data-testid="global-settings-option"]',
    ),
  ];
}

function valuesOf(options: readonly HTMLElement[]): (string | undefined)[] {
  return options.map((option) => option.querySelector("input")?.value);
}

function choose(option: HTMLElement): void {
  const radio = option.querySelector("input");
  if (radio === null) throw new Error("the option has no radio");
  act(() => {
    radio.click();
  });
}

describe("the sheet of a consumer organization with no price book", () => {
  beforeEach(() => {
    mountSettingsAsConsumer(NO_PRICE_BOOK);
    openSheet();
  });

  it("offers the three materials and the three hardware tiers, in the catalogue's order", () => {
    expect(valuesOf(optionsOf("material"))).toEqual(MATERIAL_TIER_IDS);
    expect(valuesOf(optionsOf("hardware"))).toEqual(HARDWARE_TIER_IDS);
  });

  it("names them: keyed names as the catalogue's leaves, and the two brands as typed", () => {
    const names = [...optionsOf("material"), ...optionsOf("hardware")].map(
      (option) => option.textContent,
    );

    for (const [position, name] of [
      roMessages.priceBook.material.melamine.name,
      roMessages.priceBook.material["painted-mdf"].name,
      roMessages.priceBook.material.veneer.name,
      roMessages.priceBook.hardware.standard.name,
      "Hettich",
      "Blum",
    ].entries())
      expect(names[position]).toContain(name);
  });

  it("says no option cannot be shown, and no prices cannot be shown, because there is something to choose from", () => {
    expect(all("global-settings-prices-unavailable")).toHaveLength(0);
    expect(one("global-settings-surface").textContent).not.toContain(
      ro.globalSettings.optionsUnavailable,
    );
  });

  it("shows no delta, no anchor, no figure, no amount and no word about a price", () => {
    const said = everythingSaidIn(within());

    expect(all("global-settings-delta")).toHaveLength(0);
    expect(all("global-settings-anchor")).toHaveLength(0);
    expect(all("global-settings-figure")).toHaveLength(0);
    expect(said).not.toMatch(AN_AMOUNT);
    expect(priceWordsIn(said, "ro")).toEqual([]);
  });

  it("opens on the declared defaults, PAL and Standard, for a kitchen that chose neither", () => {
    const checked = (options: readonly HTMLElement[]) =>
      options
        .map((option) => option.querySelector("input"))
        .find((radio) => radio?.checked)?.value;

    expect(checked(optionsOf("material"))).toBe("material.melamine");
    expect(checked(optionsOf("hardware"))).toBe("hardware.standard");
  });

  it("stores the material and the hardware tier chosen, when apply is pressed", () => {
    const veneer = optionsOf("material")[2];
    const blum = optionsOf("hardware")[2];
    if (veneer === undefined || blum === undefined) throw new Error("no tier");

    choose(veneer);
    choose(blum);
    press("global-settings-apply");

    expect(all("global-settings-refusal")).toHaveLength(0);
    expect(useConfiguratorStore.getState().design.settings).toMatchObject({
      materialTierId: "material.veneer",
      hardwareTierId: "hardware.premium",
    });
  });
});

describe("the same sheet, with a book on the page", () => {
  function sheetTextWith(
    mount: () => void,
  ): readonly (readonly (string | null)[])[] {
    mount();
    openSheet();
    const text = [
      optionsOf("material").map((option) => option.textContent),
      optionsOf("hardware").map((option) => option.textContent),
    ];
    unmountScreen();
    return text;
  }

  it.each([
    ["the sample book", SAMPLE_PRICE_ROOT],
    ["a book that renames and switches off its tiers", RENAMED_TIER_ROOT],
  ] as const)("is exactly the sheet with no book, under %s", (_name, book) => {
    const withoutABook = sheetTextWith(() => {
      mountSettingsAsConsumer(NO_PRICE_BOOK);
    });

    const withABook = sheetTextWith(() => {
      mountSettingsAsConsumer(book);
    });

    expect(withABook).toEqual(withoutABook);
    expect(JSON.stringify(withABook)).not.toContain(THE_BOOKS_OWN_TIER_WORD);
  });

  it("sends the catalogue's ids, so a tier the book switched off is still stored when chosen", () => {
    mountSettingsAsConsumer(RENAMED_TIER_ROOT);
    openSheet();
    const veneer = optionsOf("material")[2];
    if (veneer === undefined) throw new Error("no veneer option");

    choose(veneer);
    press("global-settings-apply");

    expect(useConfiguratorStore.getState().design.settings).toMatchObject({
      materialTierId: "material.veneer",
    });
  });
});

describe("the sheet of a manufacturer organization with no price book", () => {
  it("still offers no tier to choose, because it has neither a book nor a catalogue", () => {
    mountSettings(NO_PRICE_BOOK);
    openSheet();

    expect(all("global-settings-option")).toHaveLength(0);
    expect(all("global-settings-prices-unavailable")).toHaveLength(2);
  });
});

describe("the options-cannot-be-shown line of a consumer's sheet", () => {
  function describedWith(
    offer: DescribeGlobalSettingsInput["offer"],
  ): ReturnType<typeof describeGlobalSettings> {
    return describeGlobalSettings({
      content: ro,
      pricing: {
        ok: false,
        failure: { code: "INVALID_PRICE_BOOK", detail: "none" },
      },
      offer,
      deepCabinetPercent: undefined,
      groups: projectDesignForDisplay(KITCHEN_L_DESIGN, KITCHEN_L_BODY_CATALOG),
      applied: {},
      pending: {},
      chosenColourCount: 0,
      display: "hidden",
    });
  }

  it("is said when there is neither a book nor a catalogue", () => {
    const view = describedWith(NO_TIER_OFFER);

    expect(view.groups.map((group) => group.unavailableText)).toEqual([
      ro.globalSettings.optionsUnavailable,
      ro.globalSettings.optionsUnavailable,
    ]);
  });

  it("is not said when the catalogue offers the tiers, and its ids are what apply sends", () => {
    const view = describedWith(
      offerFromCatalogue(CONSUMER_WHOLE_KITCHEN_CATALOGUE),
    );

    expect(view.groups.map((group) => group.unavailableText)).toEqual([
      undefined,
      undefined,
    ]);
    expect(view.groups.map((group) => group.tierIds)).toEqual([
      MATERIAL_TIER_IDS,
      HARDWARE_TIER_IDS,
    ]);
  });
});
