// Every letter the document can print has a glyph in the embedded font (C-5). A letter the font lacks is drawn as a
// hollow box, silently, in a file the customer keeps.
//
// What the model can emit is gathered two ways, in both languages. The kitchens the generators compose are rendered
// through the model, which reaches every cabinet, finish, handle, tier and wall they use. Then every leaf of every
// catalogue namespace the model reads is taken whole, so a name no generated kitchen happens to carry is covered too.
// A leaf is taken as written, ICU syntax included: that is ASCII, so it can only make the check stricter.
//
// Not covered, because it is open-ended: the organization's own name (it reaches the file's title property only, never a
// page) and a translation the administrator publishes over a leaf at run time.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  CONSUMER_WHOLE_KITCHEN_CATALOGUE,
  type HardwareMechanismCounts,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { documentFileName } from "@/document/document-file-name";
import { describeKitchenDocument } from "@/document/kitchen-document-model";
import { describeKitchenSpecification } from "@/review/kitchen-specification";

import { CATALOGUES, catalogueLeaves } from "../support/catalogues";
import { contentIn, type ContentLocale } from "../support/content-in-locale";
import { ALL_VIEWS, everyStringIn } from "../support/kitchen-document-of";
import { readBmpCoverage } from "../support/true-type-cmap";
import { VARIED_ARMS, variedKitchensOf } from "../support/varied-kitchens";

const FONT = readBmpCoverage(
  readFileSync(
    join(import.meta.dirname, "../../public/fonts/NotoSans-Regular.ttf"),
  ),
);

const LOCALES: readonly ContentLocale[] = ["ro", "ru"];

/** The catalogue namespaces and leaves the model reads, each by its dotted path. */
const CATALOGUE_PATHS_THE_MODEL_READS = [
  "review.document",
  "review.hardwareCountHeading",
  "review.hardwareCounts",
  "review.tierUnavailable",
  "review.roomLine",
  "review.bodyCount",
  "finish",
  "priceBook.material",
  "priceBook.hardware",
  "catalog",
  "band",
  "priceBreakdown.bandHeadings",
  "priceBreakdown.groupHeading",
  "priceBreakdown.placementLabel",
  "priceBreakdown.wholeKitchenCategories",
  "panel.handleLabels",
  "panel.offerSize",
  "configure.cameraPresets",
  "room.shapes",
  "globalSettings.title",
  "globalSettings.colourHeading",
  "globalSettings.kitchenHandleHeading",
  "globalSettings.depthHeading",
  "globalSettings.depthOption",
  "globalSettings.pillColourValue",
] as const;

const HARDWARE_COUNTS_SWEPT = [
  0, 1, 2, 3, 4, 5, 10, 11, 19, 20, 21, 22, 100, 101,
];

function codePointsOf(text: string): number[] {
  return Array.from(text, (character) => character.codePointAt(0) ?? 0);
}

function missingFrom(strings: readonly string[]): string[] {
  return [
    ...new Set(
      strings.flatMap((text) =>
        codePointsOf(text)
          .filter((codePoint) => !FONT.has(codePoint))
          .map(
            (codePoint) =>
              `U+${codePoint.toString(16).toUpperCase().padStart(4, "0")} in "${text}"`,
          ),
      ),
    ),
  ];
}

function leavesAt(locale: ContentLocale, path: string): readonly string[] {
  const messages = CATALOGUES.find(([name]) => name === locale)?.[1];
  let node: unknown = messages;
  for (const segment of path.split(".")) {
    if (node === null || typeof node !== "object" || !(segment in node))
      throw new Error(`the ${locale} catalogue has nothing at ${path}`);
    node = (node as Readonly<Record<string, unknown>>)[segment];
  }
  if (typeof node === "string") return [node];
  return catalogueLeaves(node as Readonly<Record<string, unknown>>).map(
    ([, text]) => text,
  );
}

function documentStringsOfKitchens(locale: ContentLocale): readonly string[] {
  const content = contentIn(locale);
  return VARIED_ARMS.flatMap((arm) =>
    variedKitchensOf(arm).flatMap((kitchen) => {
      const specification = describeKitchenSpecification({
        content,
        design: kitchen.design,
        groups: kitchen.groups,
        catalog: buildKitchenLBodyCatalog(cabinetDepthMmOf(kitchen.design)),
        catalogue: CONSUMER_WHOLE_KITCHEN_CATALOGUE,
      });
      return [ALL_VIEWS, [], ALL_VIEWS.slice(0, 2)].flatMap((capturedViews) =>
        everyStringIn(
          describeKitchenDocument({
            content,
            specification,
            expectedViews: ALL_VIEWS,
            capturedViews,
            organizationName: "",
          }),
        ),
      );
    }),
  );
}

function hardwareLinesAtEveryCount(locale: ContentLocale): readonly string[] {
  const content = contentIn(locale);
  return HARDWARE_COUNTS_SWEPT.flatMap((count) => {
    const counts: HardwareMechanismCounts = {
      hinges: count,
      drawers: count,
      pushRunners: count,
      pushToOpen: count,
      lifts: count,
    };
    return content.hardwareCountLines(counts);
  });
}

describe("the font's character map reader", () => {
  it("finds the letters the document is written in, the comma-below forms among them", () => {
    const LETTERS_AND_SIGNS = {
      "A and z": [0x41, 0x7a],
      "a-breve, a-circumflex, i-circumflex": [0x103, 0xe2, 0xee],
      "s and t with a comma below": [0x219, 0x21b],
      "the same, capitals": [0x102, 0xc2, 0xce, 0x218, 0x21a],
      "× · – —": [0xd7, 0xb7, 0x2013, 0x2014],
      "Ё ё А я": [0x401, 0x451, 0x410, 0x44f],
      "no-break spaces": [0xa0, 0x202f],
    };

    for (const [name, codePoints] of Object.entries(LETTERS_AND_SIGNS))
      for (const codePoint of codePoints)
        expect(
          FONT.has(codePoint),
          `${name}: U+${codePoint.toString(16)}`,
        ).toBe(true);
  });

  it("finds exactly the code units an independent reading of the font's table counts, holes in its ranges included", () => {
    // 2,877 is what a second reader, written in another language straight from the table's specification, counted in
    // the pinned file (`font-file.test.ts`). A reader that mishandled the ranges that index a glyph array would
    // claim letters the font lacks.
    expect(FONT.size).toBe(2_877);
  });

  it("does not find a letter the font does not hold", () => {
    expect(FONT.has(0x4e2d)).toBe(false);
    expect(FONT.has(0x1f600)).toBe(false);
  });
});

describe.each(LOCALES)(
  "the embedded font, for the document in %s",
  (locale) => {
    it("draws every letter of every kitchen the generators compose", () => {
      const strings = documentStringsOfKitchens(locale);

      expect(strings.length).toBeGreaterThan(1_000);
      expect(missingFrom(strings)).toEqual([]);
    });

    it.each(CATALOGUE_PATHS_THE_MODEL_READS)(
      "draws every letter of the leaves under %s",
      (path) => {
        const leaves = leavesAt(locale, path);

        expect(leaves.length).toBeGreaterThan(0);
        expect(missingFrom(leaves)).toEqual([]);
      },
    );

    it("draws every letter of a hardware count line at the counts that change a plural form", () => {
      expect(missingFrom(hardwareLinesAtEveryCount(locale))).toEqual([]);
    });

    it("draws every letter of the file name and the title property's separator", () => {
      expect(
        missingFrom([documentFileName(locale, new Date(2026, 11, 27)), " · "]),
      ).toEqual([]);
    });
  },
);
