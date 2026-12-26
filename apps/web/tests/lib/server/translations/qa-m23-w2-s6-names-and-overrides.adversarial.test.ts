import { parse, TYPE } from "@formatjs/icu-messageformat-parser";
import type { MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import type { OrganizationId } from "@lemnaria/persistence";
import { createTranslator } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getTranslationStore, readActiveCreatedRows } = vi.hoisted(() => ({
  getTranslationStore: vi.fn(),
  readActiveCreatedRows: vi.fn(),
}));

vi.mock("@/lib/server/translations/translation-stores", () => ({
  getTranslationStore,
}));
vi.mock("@/lib/server/translations/translation-created-rows", () => ({
  readActiveCreatedRows,
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: () => Promise.resolve(),
}));

import {
  loadEffectiveMessages,
  loadEffectiveMessagesForRequest,
  withOrganizationBrand,
  type DeployedMessages,
} from "@/lib/server/translations/effective-messages";
import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";

import { shopCatalogueOf } from "../../../support/catalogues";

// M23 W2 S6, adversarial. What the author's `organization-brand.test.ts` and `request-brand.test.ts` lack:
//  - the 13 keys that already took `{brand}`, and every sentence of the 16, are asked through `translate`, `rich` and
//    `markup` with names the plan's six and the property do not hold (backslash, newline, RTL, emoji, a lone surrogate,
//    an empty name, quotes in front of braces), against an oracle that is not the code's escaping: the same sentence
//    rendered with the name handed straight in as `{brand}`;
//  - an override of `brand` that is inert, equal to the name, stale, or for one language only;
//  - interleaved requests, and a frozen shared catalogue, which an in-place write would break.

const LEMNARIA = "Lemnaria";
const FILES = { ro: roMessages, ru: ruMessages as DeployedMessages };
const LOCALES = ["ro", "ru"] as const;
type Locale = (typeof LOCALES)[number];

/** Every key of a catalogue whose text holds `{brand}`, by dotted path. */
function keysTakingBrand(messages: unknown, prefix = ""): string[] {
  return Object.entries(messages as Record<string, unknown>).flatMap(
    ([name, value]) => {
      const path = `${prefix}${name}`;
      if (typeof value === "string") {
        return value.includes("{brand}") ? [path] : [];
      }
      return keysTakingBrand(value, `${path}.`);
    },
  );
}

function textAt(messages: unknown, path: string): string {
  return path
    .split(".")
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown>)[part],
      messages,
    ) as string;
}

function nestedAt(path: string, text: string): Record<string, unknown> {
  return path
    .split(".")
    .reduceRight<unknown>((inner, part) => ({ [part]: inner }), text) as Record<
    string,
    unknown
  >;
}

type Chunks = unknown;
const KEEP_CHUNKS = (chunks: Chunks) => chunks;

/** What a sentence needs besides `brand`: a text for each argument and a tag renderer for each tag. */
function valuesOf(message: string): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  const walk = (elements: readonly MessageFormatElement[]): void => {
    for (const element of elements) {
      if (element.type === TYPE.argument) values[element.value] = "ARG";
      if (element.type === TYPE.tag) {
        values[element.value] = KEEP_CHUNKS;
        walk(element.children);
      }
    }
  };
  walk(parse(message));
  return values;
}

// The shop's sentences: the sign-up mail takes the platform's name, which is not an organization's.
const KEYS_TAKING_BRAND = keysTakingBrand(shopCatalogueOf(roMessages));

/** What a name could hold that a message reader or a consumer of its text would trip on. */
const AWKWARD_NAMES: readonly (readonly [string, string])[] = [
  ["one letter", "A"],
  ["quote before a brace", "A'{b}c"],
  ["doubled quote", "O''Neil"],
  ["quote at the end", "Rock'"],
  ["quote then hash", "It's #1"],
  ["quote then bar", "a'|b"],
  ["braces only", "{}"],
  ["lone open brace", "{"],
  ["lone close brace", "}"],
  ["a greater-than alone, which needs no quotation", "A > B"],
  ["a hash and a bar alone", "#1 | 2"],
  ["a closing brace in the middle", "x}y"],
  ["a quote and a greater-than", "It's > B"],
  ["a quote before a closing brace, which the reader quotes", "a'}b"],
  ["a quote before a hash and then a greater-than", "'#'>"],
  ["a quote before a bar and then a greater-than", "'|'>"],
  ["tag", "<strong>x</strong>"],
  ["unclosed tag", "<b>x"],
  ["tag-like with slash", "<br/>"],
  ["plural in a name", "{n, plural, one {#} other {# x}}"],
  ["select in a name", "{g, select, other {x}}"],
  ["backslash", String.raw`C:\Kitchens\Pro`],
  ["backslash n as two characters", String.raw`a\nb`],
  ["newline", "Line one\nLine two"],
  ["carriage return and newline", "a\r\nb"],
  ["right to left", "مطبخ الأحلام"],
  ["hebrew with latin", "מטבח Pro"],
  ["emoji", "Кухня 🍳🪵"],
  ["120 emoji", "🍳".repeat(120)],
  ["120 cyrillic", "Я".repeat(120)],
  ["lone high surrogate", "a\ud800b"],
  ["lone low surrogate", "\udc00"],
  ["percent and ampersand", "50% & more #"],
  ["leading and trailing spaces", "  Acme  "],
  ["a space", " "],
  ["the files' own word with a mark", "Lemnaria™"],
];

function renderSentence(
  translate: ReturnType<typeof createTranslator>,
  mode: "markup" | "rich" | "plain",
  key: string,
  values: Record<string, unknown>,
): string {
  const reader = translate as unknown as {
    (key: string, values: Record<string, unknown>): string;
    markup(key: string, values: Record<string, unknown>): string;
    rich(key: string, values: Record<string, unknown>): unknown;
  };
  if (mode === "markup") return reader.markup(key, values);
  if (mode === "rich") {
    const rich = reader.rich(key, values);
    return Array.isArray(rich) ? rich.join("") : String(rich);
  }
  return reader(key, values);
}

describe("every sentence that takes {brand}, under awkward names", () => {
  it("is 34 keys, of which S6 changed three and W2b S7a eighteen, and they are the same 34 in the Russian file", () => {
    expect(KEYS_TAKING_BRAND).toHaveLength(34);
    expect(
      keysTakingBrand(shopCatalogueOf(ruMessages as typeof roMessages)),
    ).toEqual(KEYS_TAKING_BRAND);
  });

  describe.each(LOCALES)("in %s", (locale) => {
    it.each(AWKWARD_NAMES)(
      '%s: translate("brand") is the name, and every sentence is what handing the name in directly gives, by rich and markup alike',
      (_label, name) => {
        const messages = withOrganizationBrand({
          messages: FILES[locale],
          fileBrand: FILES[locale].brand,
          displayName: name,
        });
        const translate = createTranslator({ locale, messages });
        expect(translate("brand")).toBe(name);

        for (const key of KEYS_TAKING_BRAND) {
          const sentence = textAt(FILES[locale], key);
          const others = valuesOf(sentence);
          const plain = createTranslator({ locale, messages: FILES[locale] });
          for (const mode of ["markup", "rich"] as const) {
            const viaTheCatalogue = renderSentence(translate, mode, key, {
              ...others,
              brand: translate("brand"),
            });
            const withTheNameHandedIn = renderSentence(plain, mode, key, {
              ...others,
              brand: name,
            });

            expect(viaTheCatalogue, `${key} by ${mode}`).toBe(
              withTheNameHandedIn,
            );
          }
        }
      },
    );

    it("reads the empty name the table forbids but the directory's reader accepts as the empty text, not as a key or an error", () => {
      const errors: unknown[] = [];
      const messages = withOrganizationBrand({
        messages: FILES[locale],
        fileBrand: FILES[locale].brand,
        displayName: "",
      });
      const translate = createTranslator({
        locale,
        messages,
        onError: (error) => errors.push(error),
      });

      expect(translate("brand")).toBe("");
      expect(errors).toEqual([]);
    });
  });
});

describe("Lemnaria's own words, for every key that carries brand (M-1)", () => {
  describe.each(LOCALES)("in %s", (locale) => {
    it.each(KEYS_TAKING_BRAND)(
      "%s renders byte for byte what the file's sentence with the word `Lemnaria` written in rendered, by markup and rich",
      (key) => {
        const messages = withOrganizationBrand({
          messages: FILES[locale],
          fileBrand: FILES[locale].brand,
          displayName: LEMNARIA,
        });
        const translate = createTranslator({ locale, messages });
        const sentenceBeforeTheKey = nestedAt(
          key,
          textAt(FILES[locale], key).replaceAll("{brand}", LEMNARIA),
        );
        const others = valuesOf(textAt(FILES[locale], key));

        for (const mode of ["markup", "rich"] as const) {
          const literal = createTranslator({
            locale,
            messages: sentenceBeforeTheKey,
          });
          expect(
            renderSentence(translate, mode, key, {
              ...others,
              brand: translate("brand"),
            }),
          ).toBe(renderSentence(literal, mode, key, others));
        }
      },
    );

    it("hands Lemnaria the files' own object, so nothing of it was copied or changed", () => {
      expect(
        withOrganizationBrand({
          messages: FILES[locale],
          fileBrand: FILES[locale].brand,
          displayName: LEMNARIA,
        }),
      ).toBe(FILES[locale]);
    });

    it("does not make a name that only looks like the file's the file's: `Lemnaria ` and `lemnaria` are names", () => {
      for (const lookalike of [
        "Lemnaria ",
        "lemnaria",
        "LEMNARIA",
        "Lemnaria™",
      ]) {
        const brand = withOrganizationBrand({
          messages: FILES[locale],
          fileBrand: FILES[locale].brand,
          displayName: lookalike,
        }).brand;

        expect(brand).toBe(lookalike);
      }
    });
  });
});

describe("the request's catalogue against what is published", () => {
  const ORGANIZATION_ACME = 31 as OrganizationId;
  const ORGANIZATION_BETA = 32 as OrganizationId;
  const ORGANIZATION_LEMNARIA = 33 as OrganizationId;
  let versionNumber = 9_000;
  let texts: unknown = {};

  function publishing(published: unknown): void {
    texts = published;
    versionNumber += 1;
  }

  beforeEach(() => {
    vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", "");
    texts = {};
    getTranslationStore.mockImplementation(() => ({
      readNewestVersionId: vi.fn(() =>
        Promise.resolve({
          versionId: `translationVersion${String(versionNumber)}`,
          sequenceNumber: versionNumber,
        }),
      ),
      readTexts: vi.fn(() => Promise.resolve({ kind: "found", texts })),
    }));
    readActiveCreatedRows.mockResolvedValue({ bookVersionId: "b", rows: [] });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    getTranslationStore.mockReset();
    readActiveCreatedRows.mockReset();
  });

  async function brandOfRequest(
    organization: OrganizationId,
    locale: Locale,
    displayName: string,
  ): Promise<string> {
    return (
      await loadEffectiveMessagesForRequest(organization, locale, displayName)
    ).brand;
  }

  it("shows an override of brand that is equal to the organization's name as that name, once", async () => {
    publishing({ ro: { brand: { text: "Acme", base: LEMNARIA } } });

    expect(await brandOfRequest(ORGANIZATION_ACME, "ro", "Acme")).toBe("Acme");
  });

  it("shows the name, never `Lemnaria`, for an override equal to the file's text (an inert one), whoever's name it is", async () => {
    publishing({ ro: { brand: { text: LEMNARIA, base: LEMNARIA } } });

    expect(await brandOfRequest(ORGANIZATION_ACME, "ro", "Acme")).toBe("Acme");
    expect(await brandOfRequest(ORGANIZATION_LEMNARIA, "ro", LEMNARIA)).toBe(
      LEMNARIA,
    );
  });

  it("shows the name for a stale override of brand (a base that is not the file's text), never the stale text and never `Lemnaria`", async () => {
    publishing({ ro: { brand: { text: "Old Plus", base: "Old" } } });

    expect(await brandOfRequest(ORGANIZATION_ACME, "ro", "Acme")).toBe("Acme");
  });

  it("shows the name for an override of brand that the files' own rules would refuse (an argument the file's brand does not have)", async () => {
    publishing({ ro: { brand: { text: "Acme {extra}", base: LEMNARIA } } });

    const brand = await brandOfRequest(ORGANIZATION_ACME, "ro", "Acme");

    expect(brand).not.toContain("{extra}");
    expect(brand).not.toBe(LEMNARIA);
  });

  it("applies an override of brand for the language it was written in, and the name for the other", async () => {
    publishing({ ru: { brand: { text: "Акме Плюс", base: LEMNARIA } } });

    expect(await brandOfRequest(ORGANIZATION_ACME, "ru", "Acme")).toBe(
      "Акме Плюс",
    );
    expect(await brandOfRequest(ORGANIZATION_ACME, "ro", "Acme")).toBe("Acme");
  });

  it("reads a published override of brand into the three sentences the commit changed: `Lemnaria`'s own words change when its brand is overridden (§12 item 1 lists only the three keys)", async () => {
    publishing({ ro: { brand: { text: "Lemnaria Plus", base: LEMNARIA } } });
    const messages = await loadEffectiveMessagesForRequest(
      ORGANIZATION_LEMNARIA,
      "ro",
      LEMNARIA,
    );
    const translate = createTranslator({ locale: "ro", messages });

    const sentence = translate.markup("accountRegister.legal", {
      brand: translate("brand"),
      notice: KEEP_CHUNKS as never,
    });

    expect(sentence).toContain("Personalul Lemnaria Plus poate");
  });

  it("keeps two organizations' requests apart when they interleave, over one published version", async () => {
    publishing({ ro: {}, ru: {} });
    const asks = Array.from({ length: 60 }, (_, index) => ({
      organization: index % 2 === 0 ? ORGANIZATION_ACME : ORGANIZATION_BETA,
      locale: LOCALES[index % 4 < 2 ? 0 : 1],
      name:
        index % 2 === 0 ? `Acme ${String(index)}` : `Beta {${String(index)}}`,
    }));

    const answers = await Promise.all(
      asks.map(async ({ organization, locale, name }) => ({
        locale,
        name,
        messages: await loadEffectiveMessagesForRequest(
          organization,
          locale,
          name,
        ),
      })),
    );

    for (const { locale, name, messages } of answers) {
      expect(createTranslator({ locale, messages })("brand")).toBe(name);
    }
  });

  it("serves one organization two names at once, each its own, and leaves the catalogue the mail path reads alone and unfrozen-safe", async () => {
    publishing({ ro: {} });
    const sharedForMail = await loadEffectiveMessages(ORGANIZATION_ACME, "ro");
    Object.freeze(sharedForMail);

    const [first, second, third] = await Promise.all([
      loadEffectiveMessagesForRequest(ORGANIZATION_ACME, "ro", "First"),
      loadEffectiveMessagesForRequest(ORGANIZATION_ACME, "ro", "Second"),
      loadEffectiveMessagesForRequest(ORGANIZATION_ACME, "ro", LEMNARIA),
    ]);

    expect([first.brand, second.brand, third.brand]).toEqual([
      "First",
      "Second",
      LEMNARIA,
    ]);
    expect(sharedForMail.brand).toBe(LEMNARIA);
    expect((await loadEffectiveMessages(ORGANIZATION_ACME, "ro")).brand).toBe(
      LEMNARIA,
    );
  });

  it("does not touch the files' own catalogue however many names pass through", async () => {
    const before = JSON.stringify(roMessages) + JSON.stringify(ruMessages);

    for (const [, name] of AWKWARD_NAMES) {
      await brandOfRequest(ORGANIZATION_BETA, "ro", name);
      await brandOfRequest(ORGANIZATION_BETA, "ru", name);
    }

    expect(JSON.stringify(roMessages) + JSON.stringify(ruMessages)).toBe(
      before,
    );
  });

  it("changes nothing but `brand` in what an organization reads over the files", async () => {
    publishing({
      ro: {
        "meta.title": {
          text: "{brand} — nou",
          base: textAt(roMessages, "meta.title"),
        },
      },
    });

    const messages = await loadEffectiveMessagesForRequest(
      ORGANIZATION_BETA,
      "ro",
      "Beta",
    );
    const unbranded = await loadEffectiveMessages(ORGANIZATION_BETA, "ro");

    expect({ ...messages, brand: unbranded.brand }).toEqual(unbranded);
    expect(messages.meta.title).toBe("{brand} — nou");
  });

  it("names each organization over a merge that carries created rows' words, the memoised one included, and the rows survive", async () => {
    const ROW = {
      id: "ClassTier000000000001",
      kind: "hardware" as const,
      name: "Clasa GTV",
      description: "",
    };
    readActiveCreatedRows.mockResolvedValue({
      bookVersionId: "book-1",
      rows: [ROW],
    });
    publishing({
      ro: {
        [`createdRow.${ROW.id}.name`]: {
          text: "Clasa GTV Premium",
          base: ROW.name,
        },
      },
    });

    const first = await loadEffectiveMessagesForRequest(
      ORGANIZATION_ACME,
      "ro",
      "First",
    );
    const second = await loadEffectiveMessagesForRequest(
      ORGANIZATION_ACME,
      "ro",
      "Second {x}",
    );

    expect(
      [first, second].map((messages) =>
        createTranslator({ locale: "ro", messages })("brand"),
      ),
    ).toEqual(["First", "Second {x}"]);
    for (const messages of [first, second]) {
      expect(
        (messages as unknown as Record<string, Record<string, unknown>>)
          .createdRow,
      ).toEqual({ [ROW.id]: { name: "Clasa GTV Premium" } });
    }
  });

  it("applies an override of `accountRegister.legal` that was written over the new file text, with the name inside it", async () => {
    const written = `${roMessages.accountRegister.legal} Mai mult.`;
    publishing({
      ro: {
        "accountRegister.legal": {
          text: written,
          base: roMessages.accountRegister.legal,
        },
      },
    });

    const messages = await loadEffectiveMessagesForRequest(
      ORGANIZATION_ACME,
      "ro",
      "Acme",
    );

    expect(messages.accountRegister.legal).toBe(written);
    const translate = createTranslator({ locale: "ro", messages });
    expect(
      translate.markup("accountRegister.legal", {
        brand: translate("brand"),
        notice: KEEP_CHUNKS as never,
      }),
    ).toContain("Personalul Acme poate");
  });

  it("does not let an override of `accountKitchens.hideBody` that drops `{brand}` name Lemnaria for another organization", async () => {
    publishing({
      ru: {
        "accountKitchens.hideBody": {
          text: "Команда Lemnaria видит её.",
          base: ruMessages.accountKitchens.hideBody,
        },
      },
    });

    const messages = await loadEffectiveMessagesForRequest(
      ORGANIZATION_ACME,
      "ru",
      "Acme",
    );

    expect(messages.accountKitchens.hideBody).toBe(
      ruMessages.accountKitchens.hideBody,
    );
  });
});
