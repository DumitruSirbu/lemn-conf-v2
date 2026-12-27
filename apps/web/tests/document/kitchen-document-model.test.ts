// What the consumer's PDF says, as strings: built from the specification and the list of pictures, and from nothing
// else. The expected words are read from the catalogue by key, in both languages; no sentence is typed here.
import {
  KITCHEN_L_DESIGN,
  paletteFinish,
  type Design,
  type HardwareMechanismCounts,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import {
  describeKitchenDocument,
  type DocumentViewId,
} from "@/document/kitchen-document-model";

import { CATALOGUES, requireLeafAt } from "../support/catalogues";
import { contentIn, type ContentLocale } from "../support/content-in-locale";
import {
  ALL_VIEWS,
  documentOf,
  specificationOf,
} from "../support/kitchen-document-of";

const LOCALES: readonly ContentLocale[] = ["ro", "ru"];

const NO_HARDWARE: HardwareMechanismCounts = {
  hinges: 0,
  drawers: 0,
  pushRunners: 0,
  pushToOpen: 0,
  lifts: 0,
};

function withSettings(settings: NonNullable<Design["settings"]>): Design {
  return {
    ...KITCHEN_L_DESIGN,
    settings: { ...KITCHEN_L_DESIGN.settings, ...settings },
  };
}

describe.each(LOCALES)("the document's sections, in %s", (locale) => {
  const content = contentIn(locale);
  const specification = specificationOf(KITCHEN_L_DESIGN, locale);
  const document = documentOf(KITCHEN_L_DESIGN, locale);

  it("takes its title and headings from the catalogue", () => {
    expect(document.title).toBe(content.review.document.title);
    expect(document.settingsHeading).toBe(content.globalSettings.title);
    expect(document.hardwareHeading).toBe(content.review.hardwareCountHeading);
    expect(document.cabinetsHeading).toBe(
      content.review.document.cabinetsHeading,
    );
  });

  it("states the room as the review does", () => {
    expect(document.roomLine).toBe(specification.roomLine);
  });

  it("lists the settings in the review's order, each as its label and value", () => {
    expect(document.settings).toEqual(
      specification.settings.map(({ label, value }) => ({ label, value })),
    );
    expect(document.settings.map(({ label }) => label)).toHaveLength(5);
  });

  it("lists every cabinet once, by wall and row, with its name and its W × H mm", () => {
    const expected = specification.groups.map((group) => ({
      heading: group.heading,
      rows: group.rows.map((row) => [row.name, row.size]),
    }));

    expect(
      document.groups.map((group) => ({
        heading: group.heading,
        rows: group.rows.map((row) => [row.name, row.size]),
      })),
    ).toEqual(expected);
    expect(document.groups.flatMap((group) => group.rows)).toHaveLength(
      KITCHEN_L_DESIGN.placements.length,
    );
  });

  it("names a finish and a handle on a row exactly where the specification does", () => {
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
    const expectedRows = specificationOf(design, locale).groups.flatMap(
      (group) => group.rows,
    );
    const rows = documentOf(design, locale).groups.flatMap(
      (group) => group.rows,
    );

    expect(expectedRows.some((row) => row.finish !== undefined)).toBe(true);
    expect(rows.map((row) => [row.finish, row.handle])).toEqual(
      expectedRows.map((row) => [row.finish, row.handle]),
    );
  });
});

describe.each(LOCALES)("a stored tier nobody declares, in %s", (locale) => {
  it("is printed as the catalogue's unavailable wording, never as the default tier's name", () => {
    const content = contentIn(locale);
    const document = documentOf(
      withSettings({
        materialTierId: "material.gone",
        hardwareTierId: "hardware.gone",
      }),
      locale,
    );
    const said = document.settings.map(({ value }) => value);
    const defaultNames = [
      content.bookText(
        "priceBook.material.melamine.name",
        "priceBook.material.melamine.name",
      ),
      content.bookText(
        "priceBook.hardware.standard.name",
        "priceBook.hardware.standard.name",
      ),
    ];

    expect(
      said.filter((value) => value === content.review.tierUnavailable),
    ).toHaveLength(2);
    for (const name of defaultNames) expect(said).not.toContain(name);
  });
});

describe("the title property", () => {
  const content = contentIn("ro");
  const specification = specificationOf(KITCHEN_L_DESIGN, "ro");
  const metadataTitleFor = (organizationName: string) =>
    describeKitchenDocument({
      content,
      specification,
      expectedViews: ALL_VIEWS,
      capturedViews: ALL_VIEWS,
      organizationName,
    }).metadataTitle;

  it("is the title, then the organization's own name", () => {
    const title = content.review.document.title;

    expect(metadataTitleFor("Mobila Nord")).toBe(`${title} · Mobila Nord`);
  });

  it.each(["", "   "])(
    "is the title alone for an organization whose name is %j",
    (organizationName) => {
      expect(metadataTitleFor(organizationName)).toBe(
        content.review.document.title,
      );
    },
  );

  it("does not carry the name the way a stored name is padded", () => {
    expect(metadataTitleFor("  Mobila Nord  ")).toBe(
      metadataTitleFor("Mobila Nord"),
    );
  });
});

function messagesOf(locale: ContentLocale) {
  const found = CATALOGUES.find(([name]) => name === locale);
  if (found === undefined) throw new Error(`no catalogue for ${locale}`);
  return found[1];
}

/** The text of the arm `count` takes in a plural leaf, with its `#` made the count: the CLDR category picks the arm. */
function expectedLine(
  locale: ContentLocale,
  leafKey: string,
  count: number,
): string {
  const category = new Intl.PluralRules(locale).select(count);
  const arm = new RegExp(`${category} \\{([^}]*)\\}`, "u").exec(
    requireLeafAt(messagesOf(locale), leafKey),
  );
  if (arm?.[1] === undefined) throw new Error(`${leafKey} has no ${category}`);
  return arm[1].replace("#", String(count));
}

const MECHANISMS = [
  ["hinges", "review.hardwareCounts.hinges"],
  ["drawers", "review.hardwareCounts.drawers"],
  ["pushRunners", "review.hardwareCounts.pushRunners"],
  ["pushToOpen", "review.hardwareCounts.pushToOpen"],
  ["lifts", "review.hardwareCounts.lifts"],
] as const;

describe.each(LOCALES)("the hardware count lines, in %s", (locale) => {
  const content = contentIn(locale);

  it("has a line for each mechanism the kitchen carries, in a fixed order, and none for a zero", () => {
    const counts: HardwareMechanismCounts = {
      hinges: 7,
      drawers: 0,
      pushRunners: 3,
      pushToOpen: 0,
      lifts: 2,
    };

    expect(content.hardwareCountLines(counts)).toEqual([
      expectedLine(locale, "review.hardwareCounts.hinges", 7),
      expectedLine(locale, "review.hardwareCounts.pushRunners", 3),
      expectedLine(locale, "review.hardwareCounts.lifts", 2),
    ]);
  });

  it("has no line at all for a kitchen with no mechanism", () => {
    expect(content.hardwareCountLines(NO_HARDWARE)).toEqual([]);
  });

  it.each(MECHANISMS)("reads %s through its own leaf", (mechanism, leafKey) => {
    for (const count of [1, 2, 5, 20, 21, 22, 101]) {
      expect(
        content.hardwareCountLines({ ...NO_HARDWARE, [mechanism]: count }),
      ).toEqual([expectedLine(locale, leafKey, count)]);
    }
  });

  it("is what the document prints, line for line, for the kitchen's own counts", () => {
    const document = documentOf(KITCHEN_L_DESIGN, locale);
    const { hardware } = specificationOf(KITCHEN_L_DESIGN, locale);

    expect(document.hardwareLines).toEqual(
      content.hardwareCountLines(hardware),
    );
    expect(document.hardwareLines.length).toBeGreaterThan(0);
  });
});

describe("the plural form of a count, which is each language's own", () => {
  const CATEGORIES: readonly (readonly [ContentLocale, number, string])[] = [
    ["ro", 1, "one"],
    ["ro", 2, "few"],
    ["ro", 19, "few"],
    ["ro", 20, "other"],
    ["ro", 21, "other"],
    ["ro", 101, "few"],
    ["ru", 1, "one"],
    ["ru", 2, "few"],
    ["ru", 5, "many"],
    ["ru", 11, "many"],
    ["ru", 21, "one"],
    ["ru", 22, "few"],
    ["ru", 101, "one"],
  ];

  it.each(CATEGORIES)(
    "puts %s's %i in the %s arm, and the hinge line takes that arm",
    (locale, count, category) => {
      expect(new Intl.PluralRules(locale).select(count)).toBe(category);
      const line = contentIn(locale).hardwareCountLines({
        ...NO_HARDWARE,
        hinges: count,
      });

      expect(line).toEqual([
        expectedLine(locale, "review.hardwareCounts.hinges", count),
      ]);
    },
  );

  it("links a Romanian count of twenty to its noun with a word, and a count of two or a hundred and one without", () => {
    const hinges = (count: number) =>
      contentIn("ro").hardwareCountLines({ ...NO_HARDWARE, hinges: count })[0];

    expect(hinges(20)).toMatch(/^20 \S+ \S+$/u);
    expect(hinges(2)).toMatch(/^2 \S+$/u);
    expect(hinges(101)).toMatch(/^101 \S+$/u);
  });
});

describe.each(LOCALES)("the pictures, in %s", (locale) => {
  const content = contentIn(locale);
  const captions = content.configure.cameraPresets;
  const document = (
    expectedViews: readonly DocumentViewId[],
    capturedViews: readonly DocumentViewId[],
  ) =>
    describeKitchenDocument({
      content,
      specification: specificationOf(KITCHEN_L_DESIGN, locale),
      expectedViews,
      capturedViews,
      organizationName: "Lemnaria",
    });

  it("captions each picture that was made with its view's name, and says nothing more when none is missing", () => {
    const made = document(
      ["overview", "wallA", "wallB"],
      ["overview", "wallA", "wallB"],
    );

    expect(made.images).toEqual([
      { viewId: "overview", caption: captions.overview },
      { viewId: "wallA", caption: captions.wallA },
      { viewId: "wallB", caption: captions.wallB },
    ]);
    expect(made.imagesNotice).toBeUndefined();
  });

  it("keeps the room's order whatever order the pictures were made in", () => {
    const made = document(
      ["overview", "wallA", "wallB"],
      ["wallB", "overview", "wallA"],
    );

    expect(made.images.map(({ viewId }) => viewId)).toEqual([
      "overview",
      "wallA",
      "wallB",
    ]);
  });

  it("says the pictures could not be made when none was", () => {
    const made = document(["overview", "wallA", "wallB"], []);

    expect(made.images).toEqual([]);
    expect(made.imagesNotice).toBe(content.review.document.imagesNone);
  });

  it("says the same when no picture was asked for, as on a device with no 3D", () => {
    expect(document([], []).imagesNotice).toBe(
      content.review.document.imagesNone,
    );
  });

  it("says only some could not be made when a wall's picture is missing", () => {
    const made = document(
      ["overview", "wallA", "wallB"],
      ["overview", "wallB"],
    );

    expect(made.images.map(({ viewId }) => viewId)).toEqual([
      "overview",
      "wallB",
    ]);
    expect(made.imagesNotice).toBe(content.review.document.imagesSome);
    expect(content.review.document.imagesSome).not.toBe(
      content.review.document.imagesNone,
    );
  });

  it("does not caption a picture of a view the room does not have, nor one twice", () => {
    const made = document(
      ["overview", "wallA", "wallA"],
      ["wallC", "wallA", "wallA", "overview"],
    );

    expect(made.images.map(({ viewId }) => viewId)).toEqual([
      "overview",
      "wallA",
    ]);
    expect(made.imagesNotice).toBeUndefined();
  });
});
