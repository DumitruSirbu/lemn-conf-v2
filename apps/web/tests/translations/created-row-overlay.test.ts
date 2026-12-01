// M14 W6: the published words of a created row, laid into the catalogue a customer reads, and what each surface then draws.
// Covers A6-1 (a published Russian name shows in /ru through the server's resolver and the client's, a Romanian override
// in /ro, and the authored word with none), A6-2 (a row the book no longer holds is inert) and A6-3 (a text with `{`,
// `'` or `<` renders verbatim).
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import {
  KITCHEN_L_BODY_CATALOG,
  KITCHEN_L_DESIGN,
  SAMPLE_PRICE_BOOK,
  type PriceBook,
} from "@lemnaria/configurator-domain";

import { resolveBookText, resolveContent } from "@/i18n/content";
import ro from "@/messages/ro.json";
import ru from "@/messages/ru.json";
import {
  createdRowKeyOf,
  createdRowsOf,
  withCreatedRowKeys,
  type CreatedRow,
} from "@/translations/created-row-keys";
import { priceAgainstBook, type PriceBookRoot } from "@/price/price-book-root";
import { mergeCreatedRowTexts } from "@/translations/created-row-overlay";

import { NOTHING_DISABLED } from "../support/availability";

const TIER_ID = "ClassTier000000000001";
const ACCESSORY_ID = "Accessory000000000001";

const CLASS_ROW: CreatedRow = {
  id: TIER_ID,
  kind: "hardware",
  name: "Clasa GTV",
  description: "Mecanisme simple",
};
const ACCESSORY_ROW: CreatedRow = {
  id: ACCESSORY_ID,
  kind: "accessory",
  name: "Soclu luminos",
  description: "",
};

const NAME_KEY = createdRowKeyOf(TIER_ID, "name");

const BOOK_WITH_CREATED_ROWS = {
  ...SAMPLE_PRICE_BOOK,
  hardware: {
    ...SAMPLE_PRICE_BOOK.hardware,
    tiers: [
      ...SAMPLE_PRICE_BOOK.hardware.tiers,
      {
        ...(SAMPLE_PRICE_BOOK.hardware.tiers[0] ?? {}),
        tierId: TIER_ID,
        ruleId: TIER_ID,
        name: CLASS_ROW.name,
        description: CLASS_ROW.description,
        nameKey: undefined,
        descriptionKey: undefined,
      },
    ],
  },
  linkedAccessories: [
    {
      accessoryId: ACCESSORY_ID,
      ruleId: `accessory.${ACCESSORY_ID}`,
      linkedBuildId: "base-3drawer",
      perUnitMinor: 1_000,
      name: ACCESSORY_ROW.name,
    },
  ],
} as PriceBook;
const DESCRIPTION_KEY = createdRowKeyOf(TIER_ID, "description");

function entry(text: string, base: string | null) {
  return { text, base };
}

function mergedFor(
  locale: "ro" | "ru",
  storedTexts: unknown,
  rows: readonly CreatedRow[] = [CLASS_ROW, ACCESSORY_ROW],
) {
  const files = locale === "ro" ? ro : ru;
  return mergeCreatedRowTexts({ messages: files, storedTexts, locale, rows });
}

/** What a surface draws for the class's name: the server's resolver over the merged catalogue. */
function nameShown(
  locale: "ro" | "ru",
  storedTexts: unknown,
  rows?: readonly CreatedRow[],
) {
  const { messages } = mergedFor(locale, storedTexts, rows);
  const translate = createTranslator({
    locale,
    messages: messages as typeof ro,
  });
  return resolveBookText(translate, CLASS_ROW.name, NAME_KEY);
}

describe("A6-1 a created row's published words are what a customer reads", () => {
  const PUBLISHED = {
    ro: { [NAME_KEY]: entry("Clasa GTV Premium", CLASS_ROW.name) },
    ru: { [NAME_KEY]: entry("Класс GTV", null) },
  };

  it("shows a published Russian name in /ru, the Romanian override in /ro, and in each the other language's alone", () => {
    expect(nameShown("ru", PUBLISHED)).toBe("Класс GTV");
    expect(nameShown("ro", PUBLISHED)).toBe("Clasa GTV Premium");
  });

  it("shows the authored word where nothing is published, in both languages", () => {
    expect(nameShown("ro", {})).toBe(CLASS_ROW.name);
    expect(nameShown("ru", {})).toBe(CLASS_ROW.name);
  });

  it("shows the authored Romanian in /ru while only Romanian is published (missing Russian)", () => {
    expect(nameShown("ru", { ro: PUBLISHED.ro })).toBe(CLASS_ROW.name);
    expect(nameShown("ro", { ru: PUBLISHED.ru })).toBe(CLASS_ROW.name);
  });

  it("does the same through the client's resolver (`content.bookText`), so the kitchen defaults rows draw it too", () => {
    const { messages } = mergedFor("ru", PUBLISHED);
    const content = resolveContent(
      createTranslator({ locale: "ru", messages: messages as typeof ro }),
    );

    expect(content.bookText(CLASS_ROW.name, NAME_KEY)).toBe("Класс GTV");
    expect(content.bookText(CLASS_ROW.name, undefined)).toBe(CLASS_ROW.name);
  });

  it("reaches the customer's price lines: a created tier and a created accessory are billed under their keys, and the resolver draws the published words", () => {
    const root: PriceBookRoot = {
      kind: "active",
      versionId: BOOK_WITH_CREATED_ROWS.version,
      book: withCreatedRowKeys(BOOK_WITH_CREATED_ROWS),
      availability: NOTHING_DISABLED,
    };

    const priced = priceAgainstBook(
      root,
      { ...KITCHEN_L_DESIGN, settings: { hardwareTierId: TIER_ID } },
      KITCHEN_L_BODY_CATALOG,
    );

    if (!priced.ok) {
      throw new Error(`the design prices: ${JSON.stringify(priced.failure)}`);
    }
    const { lines } = priced.priced;
    const tierLine = lines.find(
      (line) => line.kind === "hardware" && line.tierId === TIER_ID,
    );
    const accessoryLine = lines.find(
      (line) => line.kind === "accessory" && line.accessoryId === ACCESSORY_ID,
    );
    expect(tierLine).toMatchObject({ nameKey: NAME_KEY });
    expect(accessoryLine).toMatchObject({
      nameKey: createdRowKeyOf(ACCESSORY_ID, "name"),
    });
    const { messages } = mergedFor("ru", {
      ru: {
        [NAME_KEY]: entry("Класс GTV", null),
        [createdRowKeyOf(ACCESSORY_ID, "name")]: entry(
          "Светящийся цоколь",
          null,
        ),
      },
    });
    const content = resolveContent(
      createTranslator({ locale: "ru", messages: messages as typeof ro }),
    );
    for (const [line, expected] of [
      [tierLine, "Класс GTV"],
      [accessoryLine, "Светящийся цоколь"],
    ] as const) {
      const { name, nameKey } = line as { name: string; nameKey?: string };
      expect(content.bookText(name, nameKey)).toBe(expected);
    }
  });

  it("is a line with no key, and the book unchanged, where nothing was created", () => {
    const root: PriceBookRoot = {
      kind: "active",
      versionId: SAMPLE_PRICE_BOOK.version,
      book: SAMPLE_PRICE_BOOK,
      availability: NOTHING_DISABLED,
    };

    const priced = priceAgainstBook(
      root,
      KITCHEN_L_DESIGN,
      KITCHEN_L_BODY_CATALOG,
    );

    if (!priced.ok) throw new Error("the sample design prices");
    expect(JSON.stringify(priced.priced.lines)).not.toContain("createdRow");
  });
});

describe("A6-2 a row the book no longer holds leaves an inert entry", () => {
  const STORED = {
    ro: { [NAME_KEY]: entry("Clasa GTV Premium", CLASS_ROW.name) },
    ru: { [NAME_KEY]: entry("Класс GTV", null) },
  };

  it("injects nothing and throws nothing for an entry whose row is gone from the active book", () => {
    const merged = mergedFor("ru", STORED, [ACCESSORY_ROW]);

    expect(merged.messages).toBe(ru);
    expect(merged.stateByKey.size).toBe(0);
    expect(nameShown("ru", STORED, [ACCESSORY_ROW])).toBe(CLASS_ROW.name);
  });

  it("reads the book's rows and never the stored keys, so a hostile stored key reaches nothing", () => {
    const hostile = {
      ru: {
        "createdRow.__proto__.name": entry("x", null),
        "createdRow.constructor.name": entry("x", null),
        [`createdRow.${"a".repeat(21)}.name`]: entry("x", null),
      },
    };

    const merged = mergedFor("ru", hostile);

    expect(merged.messages).toBe(ru);
    expect(merged.stateByKey.size).toBe(0);
  });
});

describe("the state of an entry against the row's authored word", () => {
  it("applies Romanian written over the authored word, and Russian written over no text", () => {
    const merged = mergedFor("ru", {
      ru: { [NAME_KEY]: entry("Класс GTV", null) },
    });

    expect(merged.stateByKey.get(NAME_KEY)).toBe("applies");
  });

  it("is stale for Romanian written over a word the row has since been renamed from, and renders the new authored word", () => {
    const stored = { ro: { [NAME_KEY]: entry("Clasa veche", "Alt nume") } };

    expect(mergedFor("ro", stored).stateByKey.get(NAME_KEY)).toBe("stale");
    expect(nameShown("ro", stored)).toBe(CLASS_ROW.name);
  });

  it("is inert for Romanian that says what the row says", () => {
    const stored = {
      ro: { [NAME_KEY]: entry(CLASS_ROW.name, CLASS_ROW.name) },
    };

    expect(mergedFor("ro", stored).stateByKey.get(NAME_KEY)).toBe("inert");
  });

  it("is stale for a blank text or one holding a control character, however it got stored", () => {
    for (const text of ["   ", "a\u0000b", "a‮b"]) {
      const stored = { ru: { [NAME_KEY]: entry(text, null) } };
      expect(
        mergedFor("ru", stored).stateByKey.get(NAME_KEY),
        JSON.stringify(text),
      ).toBe("stale");
      expect(nameShown("ru", stored)).toBe(CLASS_ROW.name);
    }
  });

  it("injects the description of a row that has one and never invents one for a row that has none", () => {
    const stored = {
      ru: {
        [DESCRIPTION_KEY]: entry("Простые механизмы", null),
        [createdRowKeyOf(ACCESSORY_ID, "description")]: entry("x", null),
      },
    };

    const merged = mergedFor("ru", stored);

    expect(merged.messages).toMatchObject({
      createdRow: { [TIER_ID]: { description: "Простые механизмы" } },
    });
    expect(JSON.stringify(merged.messages)).not.toContain(ACCESSORY_ID);
  });

  it("changes no message of the files", () => {
    const merged = mergedFor("ru", {
      ru: { [NAME_KEY]: entry("Класс GTV", null) },
    });
    const { createdRow, ...rest } = merged.messages;

    expect(createdRow).toBeDefined();
    expect(rest).toEqual(ru);
  });
});

describe("A6-3 a text with syntax in it renders as typed", () => {
  it.each([
    ["a brace", "Clasa {A}"],
    ["an apostrophe", "Clasa d'Or"],
    ["a quoted brace", "Clasa '{A}'"],
    ["an angle bracket", "Clasa <b>forte</b>"],
    ["a plural lookalike", "{count, plural, one {# piece} other {# pieces}}"],
    ["a hash", "Clasa #1"],
  ])(
    "renders %s verbatim, in the server's resolver and the client's",
    (_what, typed) => {
      const stored = { ru: { [NAME_KEY]: entry(typed, null) } };
      const { messages } = mergedFor("ru", stored);
      const translate = createTranslator({
        locale: "ru",
        messages: messages as typeof ro,
      });

      expect(resolveBookText(translate, CLASS_ROW.name, NAME_KEY)).toBe(typed);
      expect(resolveContent(translate).bookText(CLASS_ROW.name, NAME_KEY)).toBe(
        typed,
      );
    },
  );
});

describe("a key that is not a created row's falls back to the authored word", () => {
  it.each([
    ["a malformed key of the namespace", `createdRow.${TIER_ID}.price`],
    ["a rule-id key", "createdRow.accessory.plinth.name"],
    ["a key no file has", "no.such.key"],
  ])("for %s", (_what, key) => {
    const translate = createTranslator({
      locale: "ru",
      messages: mergedFor("ru", {}).messages as typeof ro,
    });

    expect(resolveBookText(translate, "authored", key)).toBe("authored");
  });

  it("is the book's own rows for the rendered keys: createdRowsOf agrees with withCreatedRowKeys", () => {
    const rendered = withCreatedRowKeys(SAMPLE_PRICE_BOOK);

    expect(createdRowsOf(rendered)).toEqual([]);
  });
});
