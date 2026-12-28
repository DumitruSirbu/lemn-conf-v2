// @vitest-environment happy-dom
//
// M21 W7 adversarial QA, C-18: a consumer's chosen material, hardware, colour and handle, made through the store's own
// whole-kitchen apply with ONLY the consumer catalogue's ids (the sheet's path under no price book), survive being stored
// and read back through the real load seam (`migrateDesign` over the JSON a database holds), and the review's own screen
// and the PDF's document then name them. A material change over chosen colours is followed through the same way. Expected
// words are read from the message catalogue and the typed brands, not from the specification code under test.
import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  CONSUMER_WHOLE_KITCHEN_CATALOGUE,
  CURRENT_SCHEMA_VERSION,
  KITCHEN_L_DESIGN,
  migrateDesign,
  projectDesignForDisplay,
  type Design,
} from "@lemnaria/configurator-domain";
import { NextIntlClientProvider } from "next-intl";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/scene/webgl-support", () => ({
  useWebGLSupport: () => "unsupported",
}));
vi.mock("@/review/review-scene", () => ({ ReviewScene: () => null }));
vi.mock("@/app/configurator/configure/locale-menu", () => ({
  LocaleMenu: () => null,
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children?: ReactNode;
    [key: string]: unknown;
  }) =>
    createElement(
      "a",
      { href: typeof href === "string" ? href : "#", ...rest },
      children,
    ),
}));

import { DocumentReviewScreen } from "@/app/d/[id]/review/document-review-screen";
import {
  describeKitchenDocument,
  type KitchenDocument,
} from "@/document/kitchen-document-model";
import { PriceBookProvider } from "@/price/price-book-provider";
import { NO_PRICE_BOOK } from "@/price/price-book-root";
import { describeKitchenSpecification } from "@/review/kitchen-specification";
import { useConfiguratorStore } from "@/store/configurator-store";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { contentIn, type ContentLocale } from "../support/content-in-locale";
import { createFakeProbeFactory } from "../support/fake-body-probe";
import {
  FINISHES_RESOLVED_BY_VENEER,
  MDF_KITCHEN_WEARING_CHOSEN_COLOURS,
  VENEER_TIER_ID,
} from "../support/mdf-kitchen-wearing-chosen-colours";

const MESSAGES = { ro: roMessages, ru: ruMessages as typeof roMessages };
const MATERIAL_IDS = CONSUMER_WHOLE_KITCHEN_CATALOGUE.material.tiers.map(
  ({ tierId }) => tierId,
);
const HARDWARE_IDS = CONSUMER_WHOLE_KITCHEN_CATALOGUE.hardware.tiers.map(
  ({ tierId }) => tierId,
);

function materialWords(locale: ContentLocale): Record<string, string> {
  const words = MESSAGES[locale].priceBook.material;
  return {
    "material.melamine": words.melamine.name,
    "material.painted-mdf": words["painted-mdf"].name,
    "material.veneer": words.veneer.name,
  };
}

function hardwareWords(locale: ContentLocale): Record<string, string> {
  return {
    "hardware.standard": MESSAGES[locale].priceBook.hardware.standard.name,
    "hardware.soft-close": "Hettich",
    "hardware.premium": "Blum",
  };
}

let container: HTMLDivElement;
let root: Root;
let hydrations = 0;

function hydrate(design: Design): void {
  const store = useConfiguratorStore.getState();
  store.attachBodyProbe(createFakeProbeFactory());
  store.hydrate({
    design,
    designId: `qa-w7-choices-${String((hydrations += 1))}`,
    revision: "1",
    canWrite: true,
  });
}

/** What the database holds and the load seam hands back: the JSON of the design, migrated and validated. */
function storedAndReloaded(design: Design): Design {
  return migrateDesign(
    CURRENT_SCHEMA_VERSION,
    JSON.parse(JSON.stringify(design)),
  );
}

/** The sheet's own press of *Aplică*: the catalogue's ids, and only what the customer changed. */
function applyFromTheSheet(
  design: Design,
  change: {
    materialTierId?: string;
    hardwareTierId?: string;
    handle?: "steel" | "black" | "push";
  },
): Design {
  hydrate(design);
  const outcome = useConfiguratorStore.getState().applyWholeKitchenSettings({
    ...change,
    availableMaterialTierIds: MATERIAL_IDS,
    availableHardwareTierIds: HARDWARE_IDS,
  });
  expect(outcome.committed).toBe(true);
  return useConfiguratorStore.getState().design;
}

function documentOf(design: Design, locale: ContentLocale): KitchenDocument {
  const catalog = buildKitchenLBodyCatalog(cabinetDepthMmOf(design));
  const content = contentIn(locale);
  return describeKitchenDocument({
    content,
    specification: describeKitchenSpecification({
      content,
      design,
      groups: projectDesignForDisplay(design, catalog),
      catalog,
      catalogue: CONSUMER_WHOLE_KITCHEN_CATALOGUE,
    }),
    expectedViews: ["overview", "wallA", "wallB"],
    capturedViews: [],
  });
}

function consumerPage(locale: ContentLocale): ReactNode {
  return createElement(PriceBookProvider, {
    root: NO_PRICE_BOOK,
    display: "hidden",
    reviewMode: "pdf",
    catalogue: CONSUMER_WHOLE_KITCHEN_CATALOGUE,
    children: createElement(NextIntlClientProvider, {
      locale,
      messages: MESSAGES[locale],
      timeZone: "Europe/Chisinau",
      children: createElement(DocumentReviewScreen, {
        designId: "design-under-review",
      }),
    }),
  });
}

function reviewedAs(design: Design, locale: ContentLocale): HTMLElement {
  act(() => {
    hydrate(design);
    root.render(consumerPage(locale));
  });
  return container;
}

function settingRow(page: HTMLElement, key: string): string {
  return (
    page.querySelector(`[data-setting="${key}"]`)?.textContent.trim() ??
    "no row"
  );
}

function settingOf(
  document: KitchenDocument,
  label: string,
): string | undefined {
  return document.settings.find((setting) => setting.label === label)?.value;
}

beforeEach(() => {
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

describe.each(["ro", "ru"] as const)(
  "a consumer's choice from the catalogue, stored and read back, in %s (C-18)",
  (locale) => {
    const pairs = MATERIAL_IDS.flatMap((material) =>
      HARDWARE_IDS.map((hardware) => ({ material, hardware })),
    );

    it.each(pairs)(
      "$material with $hardware is stored by the apply, read back unchanged, and named by the screen and by the document",
      ({ material, hardware }) => {
        const applied = applyFromTheSheet(KITCHEN_L_DESIGN, {
          materialTierId: material,
          hardwareTierId: hardware,
        });
        const reloaded = storedAndReloaded(applied);

        expect(reloaded.settings?.hardwareTierId).toBe(hardware);
        expect(reloaded.settings?.materialTierId).toBe(material);
        const page = reviewedAs(reloaded, locale);
        const document = documentOf(reloaded, locale);
        const categories =
          contentIn(locale).priceBreakdown.wholeKitchenCategories;

        expect(settingRow(page, "material")).toContain(
          materialWords(locale)[material],
        );
        expect(settingRow(page, "hardware")).toContain(
          hardwareWords(locale)[hardware],
        );
        expect(settingOf(document, categories.material)).toBe(
          materialWords(locale)[material],
        );
        expect(settingOf(document, categories.hardware)).toBe(
          hardwareWords(locale)[hardware],
        );
      },
    );

    it("what the review and the document say after a reload is what they said before the save", () => {
      const applied = applyFromTheSheet(KITCHEN_L_DESIGN, {
        materialTierId: "material.veneer",
        hardwareTierId: "hardware.premium",
        handle: "black",
      });

      expect(documentOf(storedAndReloaded(applied), locale)).toEqual(
        documentOf(applied, locale),
      );
    });

    it("names the catalogue's declared defaults for a kitchen that chose neither, never a book's wording", () => {
      const untouched: Design = {
        ...KITCHEN_L_DESIGN,
        settings: { cabinetDepthMm: 600 },
      };
      const document = documentOf(storedAndReloaded(untouched), locale);
      const categories =
        contentIn(locale).priceBreakdown.wholeKitchenCategories;

      expect(settingOf(document, categories.material)).toBe(
        materialWords(locale)["material.melamine"],
      );
      expect(settingOf(document, categories.hardware)).toBe(
        hardwareWords(locale)["hardware.standard"],
      );
    });

    it.each([
      [
        "a material the catalogue does not declare",
        { materialTierId: "material.legacy-oak" },
      ],
      [
        "a hardware tier the catalogue does not declare",
        { hardwareTierId: "hardware.titanium" },
      ],
      [
        "a tier id that is only a space",
        { materialTierId: " ", hardwareTierId: " " },
      ],
    ])(
      "%s is stored as it was and printed as unavailable, never as the default's name",
      (_name, settings) => {
        const stored = storedAndReloaded({
          ...KITCHEN_L_DESIGN,
          settings: { ...KITCHEN_L_DESIGN.settings, ...settings },
        });
        const unavailable = contentIn(locale).review.tierUnavailable;
        const categories =
          contentIn(locale).priceBreakdown.wholeKitchenCategories;
        const document = documentOf(stored, locale);

        if ("materialTierId" in settings) {
          expect(settingOf(document, categories.material)).toBe(unavailable);
          expect(settingOf(document, categories.material)).not.toBe(
            materialWords(locale)["material.melamine"],
          );
        }
        if ("hardwareTierId" in settings) {
          expect(settingOf(document, categories.hardware)).toBe(unavailable);
          expect(settingOf(document, categories.hardware)).not.toBe(
            hardwareWords(locale)["hardware.standard"],
          );
        }
      },
    );
  },
);

describe("a material change over colours the customer chose (C-18, ADR 0057)", () => {
  it.each(["ro", "ru"] as const)(
    "moves exactly the colours the new material does not offer, and the review and the document print the colours that remain, in %s",
    (locale) => {
      const before = MDF_KITCHEN_WEARING_CHOSEN_COLOURS;
      const after = applyFromTheSheet(before, {
        materialTierId: VENEER_TIER_ID,
      });
      const moved = after.placements.filter(
        (placement, at) =>
          JSON.stringify(placement.body.finish) !==
          JSON.stringify(before.placements[at]?.body.finish),
      );
      const reloaded = storedAndReloaded(after);
      const page = reviewedAs(reloaded, locale);
      const document = documentOf(reloaded, locale);
      const content = contentIn(locale);

      expect(moved).toHaveLength(FINISHES_RESOLVED_BY_VENEER);
      expect(reloaded.placements.map(({ body }) => body.finish)).toEqual(
        after.placements.map(({ body }) => body.finish),
      );
      const wornFinishes = reloaded.placements
        .map(({ body }) => body.finish)
        .filter((finish) => finish !== undefined);
      const printedDetails = document.groups.flatMap(({ rows }) =>
        rows.flatMap(({ finish }) => (finish === undefined ? [] : [finish])),
      );
      expect(printedDetails).toHaveLength(wornFinishes.length);
      for (const finish of wornFinishes) {
        const name =
          finish.kind === "palette-entry"
            ? content.finishName(finish.entryId)
            : content.globalSettings.pillColourValue(finish.value);
        expect(printedDetails).toContain(name);
        expect(page.textContent).toContain(name);
      }
      expect(settingRow(page, "material")).toContain(
        materialWords(locale)[VENEER_TIER_ID],
      );
    },
  );
});
