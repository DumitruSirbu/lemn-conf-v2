// What a consumer organization's kitchen is as words: the room, the settings by the catalogue's names, every cabinet
// once with its size, and the hardware it carries. It is built from the design and the catalogue and from nothing
// else, so it names a tier the catalogue declares and says *unavailable* for one it does not.
import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  CONSUMER_WHOLE_KITCHEN_CATALOGUE,
  countHardwareMechanisms,
  KITCHEN_L_DESIGN,
  paletteFinish,
  projectDesignForDisplay,
  SAMPLE_PRICE_BOOK,
  type Design,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import {
  describeKitchenSpecification,
  type KitchenSpecification,
} from "@/review/kitchen-specification";

import { contentIn, type ContentLocale } from "../support/content-in-locale";
import { priceWordsIn } from "../support/price-words";

const LOCALES: readonly ContentLocale[] = ["ro", "ru"];

function specificationOf(
  design: Design,
  locale: ContentLocale = "ro",
): KitchenSpecification {
  const catalog = buildKitchenLBodyCatalog(cabinetDepthMmOf(design));
  return describeKitchenSpecification({
    content: contentIn(locale),
    design,
    groups: projectDesignForDisplay(design, catalog),
    catalog,
    catalogue: CONSUMER_WHOLE_KITCHEN_CATALOGUE,
  });
}

function settingValue(
  specification: KitchenSpecification,
  key: KitchenSpecification["settings"][number]["key"],
): string | undefined {
  return specification.settings.find((setting) => setting.key === key)?.value;
}

function withSettings(settings: NonNullable<Design["settings"]>): Design {
  return {
    ...KITCHEN_L_DESIGN,
    settings: { ...KITCHEN_L_DESIGN.settings, ...settings },
  };
}

function everyStringIn(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value !== "object" || value === null) return [];
  return Object.values(value).flatMap(everyStringIn);
}

describe("the settings", () => {
  const ro = contentIn("ro");

  it("lists material, colour, handle, hardware and depth once each, in that order", () => {
    const keys = specificationOf(KITCHEN_L_DESIGN).settings.map(
      (setting) => setting.key,
    );

    expect(keys).toEqual(["material", "colour", "handle", "hardware", "depth"]);
  });

  it("names the catalogue's declared defaults for a kitchen that stored no tier", () => {
    const specification = specificationOf({
      ...KITCHEN_L_DESIGN,
      settings: { cabinetDepthMm: 600 },
    });

    expect(settingValue(specification, "material")).toBe(
      ro.bookText(
        "priceBook.material.melamine.name",
        "priceBook.material.melamine.name",
      ),
    );
    expect(settingValue(specification, "hardware")).toBe(
      ro.bookText(
        "priceBook.hardware.standard.name",
        "priceBook.hardware.standard.name",
      ),
    );
  });

  it("names a stored material by its catalogue key, and a stored brand as typed", () => {
    const specification = specificationOf(
      withSettings({
        materialTierId: "material.veneer",
        hardwareTierId: "hardware.premium",
      }),
    );

    expect(settingValue(specification, "material")).toBe(
      ro.bookText(
        "priceBook.material.veneer.name",
        "priceBook.material.veneer.name",
      ),
    );
    expect(settingValue(specification, "hardware")).toBe("Blum");
  });

  it.each(LOCALES)(
    "calls a stored tier the catalogue does not declare unavailable in %s, never the default's name",
    (locale) => {
      const content = contentIn(locale);
      const specification = specificationOf(
        withSettings({
          materialTierId: "material.gone",
          hardwareTierId: "hardware.gone",
        }),
        locale,
      );
      const defaults = specificationOf(
        { ...KITCHEN_L_DESIGN, settings: { cabinetDepthMm: 600 } },
        locale,
      );

      expect(settingValue(specification, "material")).toBe(
        content.review.tierUnavailable,
      );
      expect(settingValue(specification, "hardware")).toBe(
        content.review.tierUnavailable,
      );
      expect(settingValue(specification, "material")).not.toBe(
        settingValue(defaults, "material"),
      );
      expect(settingValue(specification, "hardware")).not.toBe(
        settingValue(defaults, "hardware"),
      );
    },
  );

  it("states the kitchen's depth setting once, and no depth per cabinet", () => {
    const specification = specificationOf(
      withSettings({ cabinetDepthMm: 700 }),
    );
    const depths = specification.settings.filter(
      (setting) => setting.key === "depth",
    );

    expect(depths).toEqual([
      expect.objectContaining({ value: ro.globalSettings.depthOption(700) }),
    ]);
  });

  it("names the colour the kitchen stores, else its material's default", () => {
    const antracit = specificationOf(
      withSettings({ finish: paletteFinish("pal.antracit") }),
    );
    const fallback = specificationOf({
      ...KITCHEN_L_DESIGN,
      settings: { cabinetDepthMm: 600 },
    });

    expect(settingValue(antracit, "colour")).toBe(
      ro.finishName("pal.antracit"),
    );
    expect(settingValue(fallback, "colour")).toBe(ro.finishName("pal.alb"));
  });
});

describe("the cabinets", () => {
  const catalog = buildKitchenLBodyCatalog(cabinetDepthMmOf(KITCHEN_L_DESIGN));
  const groups = projectDesignForDisplay(KITCHEN_L_DESIGN, catalog);
  const entries = groups.flatMap((group) => group.entries);
  const ro = contentIn("ro");

  it("lists every placement once, by wall and row, in the projection's order", () => {
    const rows = specificationOf(KITCHEN_L_DESIGN).groups.flatMap(
      (group) => group.rows,
    );

    expect(rows.map((row) => row.placementId)).toEqual(
      entries.map((entry) => entry.placementId),
    );
    expect(new Set(rows.map((row) => row.placementId)).size).toBe(
      KITCHEN_L_DESIGN.placements.length,
    );
  });

  it("gives each cabinet its width and height as W × H mm", () => {
    const rows = specificationOf(KITCHEN_L_DESIGN).groups.flatMap(
      (group) => group.rows,
    );

    for (const [position, entry] of entries.entries())
      expect(rows[position]?.size).toBe(
        ro.panel.offerSize(entry.widthMm, entry.heightMm),
      );
  });

  it("names a finish and a handle on a row exactly where the projection carries one", () => {
    const first = KITCHEN_L_DESIGN.placements[0];
    if (first === undefined) throw new Error("the sample kitchen holds a body");
    const design: Design = {
      ...KITCHEN_L_DESIGN,
      placements: [
        {
          ...first,
          body: { ...first.body, finish: paletteFinish("pal.antracit") },
        },
        ...KITCHEN_L_DESIGN.placements.slice(1),
      ],
    };
    const projected = projectDesignForDisplay(design, catalog).flatMap(
      (group) => group.entries,
    );
    const rows = specificationOf(design).groups.flatMap((group) => group.rows);

    expect(projected.some((entry) => entry.finish !== undefined)).toBe(true);
    for (const [position, entry] of projected.entries()) {
      expect(rows[position]?.finish).toBe(
        entry.finish === undefined ? undefined : ro.finishName("pal.antracit"),
      );
      expect(rows[position]?.handle).toBe(
        entry.wornHandle === undefined
          ? undefined
          : ro.panel.handleLabels[entry.wornHandle],
      );
    }
  });

  it("counts the hardware as the domain counts it from the same bodies", () => {
    expect(specificationOf(KITCHEN_L_DESIGN).hardware).toEqual(
      countHardwareMechanisms(entries, catalog),
    );
  });
});

describe.each(LOCALES)("the words, in %s", (locale) => {
  const accessoryWords = [
    SAMPLE_PRICE_BOOK.accessories.sinkProtectiveCover.name,
    SAMPLE_PRICE_BOOK.accessories.dishDryingRack.name,
  ];

  it("hold no word of a price, an amount or an accessory", () => {
    const said = everyStringIn(specificationOf(KITCHEN_L_DESIGN, locale));

    expect(said.length).toBeGreaterThan(10);
    for (const sentence of said) {
      expect(priceWordsIn(sentence, locale)).toEqual([]);
      expect(sentence).not.toMatch(/[₽€$]|\d\s*(MDL|lei)\b/u);
    }
    for (const accessory of accessoryWords)
      expect(said.join("\n")).not.toContain(accessory);
  });
});
