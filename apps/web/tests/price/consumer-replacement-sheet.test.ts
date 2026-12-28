// The replacement sheet: under a consumer organization's hidden price display the sheet is worded with
// no price in it: the body names no updated price, a chooser says nothing of when the price appears, and the confirmation
// closes no line with "the price was updated" and merges no "prices also moved". The sheet itself stays: it is about a
// withdrawn option, not a price. Each case is read against the same kitchen under "shown", so a sheet that said nothing
// cannot pass; the sentences are read by key from the catalogues.
import {
  KITCHEN_L_BODY_CATALOG,
  KITCHEN_L_DESIGN,
} from "@lemnaria/configurator-domain";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import type { PriceDisplay } from "@/price/price-display";
import {
  describeConfirmationLines,
  describeReplacementSheet,
  describeRowChooser,
  pendingReplacements,
  resolveReplacementSheetCopy,
  type ChooserView,
  type SheetVocabulary,
} from "@/price/replacement-sheet-model";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { ro } from "../support/romanian-content";
import { SAMPLE_PRICE_ROOT } from "../support/sample-price-root";
import {
  kitchenCarrying,
  offerThroughRoot,
  switchedOffTiers,
} from "../support/tier-offer-world";

const CATALOGUES = { ro: roMessages, ru: ruMessages } as const;
const SWITCHED_OFF_MATERIAL = "material.painted-mdf";
const SWITCHED_OFF_HARDWARE = "hardware.premium";
const ITEMS = "Material · MDF";

function copyOf(locale: keyof typeof CATALOGUES) {
  return resolveReplacementSheetCopy(
    createTranslator({
      locale,
      messages: CATALOGUES[locale] as typeof roMessages,
    }),
  );
}

function worldWith(
  off: Parameters<typeof switchedOffTiers>[0],
  carried: Parameters<typeof kitchenCarrying>[0],
  display: PriceDisplay,
) {
  const design = kitchenCarrying(carried);
  const availability = switchedOffTiers(off);
  const root = { ...SAMPLE_PRICE_ROOT, availability };
  const live = pendingReplacements(root, design, KITCHEN_L_BODY_CATALOG);
  const vocabulary: SheetVocabulary = {
    content: ro,
    copy: copyOf("ro"),
    offer: offerThroughRoot(availability, design),
    display,
  };
  return { design, live, vocabulary };
}

function oneMaterialOwed(display: PriceDisplay) {
  return worldWith(
    { material: [SWITCHED_OFF_MATERIAL] },
    { materialTierId: SWITCHED_OFF_MATERIAL },
    display,
  );
}

function twoOwed(display: PriceDisplay) {
  return worldWith(
    { material: [SWITCHED_OFF_MATERIAL], hardware: [SWITCHED_OFF_HARDWARE] },
    {
      materialTierId: SWITCHED_OFF_MATERIAL,
      hardwareTierId: SWITCHED_OFF_HARDWARE,
    },
    display,
  );
}

function sheetOf({
  design,
  live,
  vocabulary,
}: ReturnType<typeof oneMaterialOwed>) {
  return describeReplacementSheet({
    seen: live,
    live,
    design,
    accessoryNames: [],
    vocabulary,
  });
}

function chooserOf(world: ReturnType<typeof oneMaterialOwed>): ChooserView {
  const [row] = world.live;
  if (row === undefined) throw new Error("no row is owed");
  const chooser = describeRowChooser({
    row,
    design: world.design,
    catalog: KITCHEN_L_BODY_CATALOG,
    vocabulary: world.vocabulary,
  });
  if (chooser === undefined || !("appliesTo" in chooser))
    throw new Error("the row opens no tier chooser");
  return chooser;
}

describe("the sheet's body", () => {
  it("promises an updated price when prices are shown, which is what the next case lacks", () => {
    expect(sheetOf(oneMaterialOwed("shown")).body).toBe(
      roMessages.replacementSheet.bodyOne.replace(
        "{items}",
        sheetOf(oneMaterialOwed("shown")).rows[0]?.itemPhrase ?? "",
      ),
    );
    const many = sheetOf(twoOwed("shown"));
    expect(many.body).toBe(
      roMessages.replacementSheet.bodyMany.replace(
        "{items}",
        many.rows
          .map((row) => row.itemPhrase)
          .join(roMessages.globalSettings.pillNameJoin),
      ),
    );
  });

  it("names no price for one owed item, with the key the plan words it by", () => {
    const view = sheetOf(oneMaterialOwed("hidden"));

    expect(view.body).toBe(
      roMessages.replacementSheet.bodyOneUnpriced.replace(
        "{items}",
        view.rows[0]?.itemPhrase ?? "",
      ),
    );
  });

  it("names no price for several owed items", () => {
    const view = sheetOf(twoOwed("hidden"));

    expect(view.rows).toHaveLength(2);
    expect(view.body).toBe(
      roMessages.replacementSheet.bodyManyUnpriced.replace(
        "{items}",
        view.rows
          .map((row) => row.itemPhrase)
          .join(roMessages.globalSettings.pillNameJoin),
      ),
    );
  });

  it("keeps the rows and the sheet itself, since a withdrawn option is not a price", () => {
    const shown = sheetOf(twoOwed("shown"));
    const hidden = sheetOf(twoOwed("hidden"));

    expect(hidden.rows).toEqual(shown.rows);
    expect(hidden.title).toBe(shown.title);
  });

  it.each(["ro", "ru"] as const)(
    "words the unpriced bodies in %s with no digit and no price word of the priced ones",
    (locale) => {
      const { replacementSheet } = CATALOGUES[locale];

      expect(replacementSheet.bodyOneUnpriced).toContain("{items}");
      expect(replacementSheet.bodyManyUnpriced).toContain("{items}");
      expect(replacementSheet.bodyOneUnpriced).not.toMatch(/\d/u);
      expect(replacementSheet.bodyManyUnpriced).not.toMatch(/\d/u);
      expect(copyOf(locale).bodyOneUnpriced(ITEMS)).toContain(ITEMS);
    },
  );
});

describe("the chooser's line about when the price appears", () => {
  it("is said when prices are shown", () => {
    expect(chooserOf(oneMaterialOwed("shown")).priceLine).toBe(
      roMessages.replacementSheet.priceAfterApplying,
    );
  });

  it("is not said when prices are hidden, and the options are the same", () => {
    const hidden = chooserOf(oneMaterialOwed("hidden"));

    expect(hidden.priceLine).toBeUndefined();
    expect(hidden.options).toEqual(chooserOf(oneMaterialOwed("shown")).options);
  });
});

describe("the confirmation after a choice", () => {
  const CHANGES = [
    { kind: "material", name: "MDF" },
    { kind: "hardware", name: "Blum" },
  ] as const;
  const copy = copyOf("ro");

  it("closes the last line with the price sentence and merges the moved prices when shown", () => {
    const lines = describeConfirmationLines({
      changes: CHANGES,
      alsoUpdated: true,
      copy,
      display: "shown",
    });

    expect(lines.at(-1)).toBe(roMessages.customerPriceNotice.alsoUpdated);
    expect(lines.at(-2)).toBe(copy.changed("hardware", "Blum"));
  });

  it("leaves the price sentence off every line and merges nothing when hidden", () => {
    const lines = describeConfirmationLines({
      changes: CHANGES,
      alsoUpdated: true,
      copy,
      display: "hidden",
    });

    expect(lines).toEqual([
      copy.changedWithoutPriceSentence("material", "MDF"),
      copy.changedWithoutPriceSentence("hardware", "Blum"),
    ]);
    expect(lines).not.toContain(copy.changed("hardware", "Blum"));
  });

  it("is the same with no display named, which is what a tree with no provider reads", () => {
    expect(
      describeConfirmationLines({
        display: "shown",
        changes: CHANGES,
        alsoUpdated: true,
        copy,
      }),
    ).toEqual(
      describeConfirmationLines({
        changes: CHANGES,
        alsoUpdated: true,
        copy,
        display: "shown",
      }),
    );
  });
});

describe("the hidden display and a kitchen with no withdrawn option", () => {
  it("has no row to word, so the display decides nothing there", () => {
    const design = KITCHEN_L_DESIGN;
    const availability = switchedOffTiers({});
    const root = { ...SAMPLE_PRICE_ROOT, availability };

    expect(pendingReplacements(root, design, KITCHEN_L_BODY_CATALOG)).toEqual(
      [],
    );
  });
});
