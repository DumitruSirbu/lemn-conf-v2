import {
  SAMPLE_PRICE_BOOK,
  parsePriceBook,
} from "@lemnaria/configurator-domain";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { provisioningStatements } from "../src/provisioning-batch.js";
import {
  TEMPLATE_VERSION_LABEL,
  templatePriceBookVersion,
} from "../src/provisioning-template-price-book.js";
import {
  NEW_ORGANIZATION,
  VALID_INPUT,
} from "./support/qa-m23-w4-early-support.js";
import { statementsBuiltUnder } from "./support/recording-scoped-executor.js";

/**
 * M23 W4 early statements, adversarial: the template price book a new organization starts from (plan Q5, owner not
 * yet ruled). Held to the domain's own reader, to what a `jsonb` column keeps, to being the same book for every
 * organization but for its id, to leaving the shared constant alone, and to naming no shop.
 */
const ID_ALPHABET = Array.from(
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-",
);
const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

interface StoredBook {
  version: string;
  amountsProvisional?: boolean;
  status?: string;
  [member: string]: unknown;
}
const FOUR_MEBIBYTES = 4_194_304;

const idArbitrary = fc
  .array(fc.constantFrom(...ID_ALPHABET), { minLength: 21, maxLength: 21 })
  .map((characters) => characters.join(""));

function parsedBook(versionId: string): StoredBook {
  return JSON.parse(templatePriceBookVersion(versionId).bookJson) as StoredBook;
}

/** Every string anywhere in a JSON value, keys included. */
function stringsIn(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(stringsIn);
  if (typeof value === "object" && value !== null) {
    return Object.entries(value).flatMap(([key, member]) => [
      key,
      ...stringsIn(member),
    ]);
  }
  return [];
}

function numbersIn(value: unknown): number[] {
  if (typeof value === "number") return [value];
  if (Array.isArray(value)) return value.flatMap(numbersIn);
  if (typeof value === "object" && value !== null) {
    return Object.values(value).flatMap(numbersIn);
  }
  return [];
}

describe("the book is valid by the domain's own reader, whatever id it is stamped with", () => {
  it("reads back as a price book, as the same book in every field but `version`, for any 21-character id", () => {
    fc.assert(
      fc.property(idArbitrary, (id) => {
        const parsed = parsePriceBook(parsedBook(id));

        expect(parsed.ok).toBe(true);
        expect({
          ...parsedBook(id),
          version: SAMPLE_PRICE_BOOK.version,
        }).toEqual(JSON.parse(JSON.stringify(SAMPLE_PRICE_BOOK)));
        expect(parsedBook(id).version).toBe(id);
      }),
      { numRuns: 300 },
    );
  });

  it("is not the template's own version: a stored version satisfies book.version === id, and the template's would not", () => {
    const id = "A".repeat(21);

    expect(SAMPLE_PRICE_BOOK.version).not.toBe(id);
    expect(parsedBook(id).version).toBe(id);
    expect(SAMPLE_PRICE_BOOK.version).toBe("sample-2026-10");
  });

  it("has a version member of exactly the row's id even when the id looks like a template's version or a path", () => {
    for (const id of [
      "sample-2026-10".padEnd(21, "_"),
      "-".repeat(21),
      "_".repeat(21),
      "0".repeat(21),
    ]) {
      expect(parsedBook(id).version).toBe(id);
      expect(parsePriceBook(parsedBook(id)).ok).toBe(true);
    }
  });
});

describe("the constant is left as it was", () => {
  it("is not changed by any number of stampings, and a later stamping does not see an earlier one", () => {
    const before = structuredClone(SAMPLE_PRICE_BOOK);

    fc.assert(
      fc.property(idArbitrary, idArbitrary, (first, second) => {
        const one = templatePriceBookVersion(first).bookJson;
        const two = templatePriceBookVersion(second).bookJson;

        expect(SAMPLE_PRICE_BOOK).toEqual(before);
        expect((JSON.parse(one) as StoredBook).version).toBe(first);
        expect((JSON.parse(two) as StoredBook).version).toBe(second);
        expect(templatePriceBookVersion(first).bookJson).toBe(one);
      }),
      { numRuns: 200 },
    );
  });

  it("does not hand out a book that shares structure with the constant: nothing returned is the constant or a part of it", () => {
    const { bookJson } = templatePriceBookVersion("B".repeat(21));

    expect(typeof bookJson).toBe("string");
    const parsed = JSON.parse(bookJson) as { cabinetRules: unknown };
    expect(parsed.cabinetRules).not.toBe(SAMPLE_PRICE_BOOK.cabinetRules);
  });

  it("holds when the shared object is frozen, as a module that exports it read-only would make it", () => {
    const copy = structuredClone(SAMPLE_PRICE_BOOK);
    const freeze = (value: unknown): void => {
      if (typeof value === "object" && value !== null) {
        Object.freeze(value);
        Object.values(value).forEach(freeze);
      }
    };
    freeze(SAMPLE_PRICE_BOOK);

    expect(() => templatePriceBookVersion("C".repeat(21))).not.toThrow();
    expect(SAMPLE_PRICE_BOOK).toEqual(copy);
  });
});

describe("two organizations get one book but for the id", () => {
  it("writes bound books that are equal after the version member is set aside, and different only there", async () => {
    const books = await Promise.all(
      ["D".repeat(21), "E".repeat(21)].map(async (versionId) => {
        const statements = await statementsBuiltUnder(
          NEW_ORGANIZATION,
          (scope) => [
            ...provisioningStatements(scope, { ...VALID_INPUT, versionId }),
          ],
        );
        const row = statements.find(({ text }) =>
          text.includes("insert into price_book_versions"),
        );
        return JSON.parse(String(row?.values[4])) as StoredBook;
      }),
    );

    const [first, second] = books;
    expect(first?.version).toBe("D".repeat(21));
    expect(second?.version).toBe("E".repeat(21));
    expect({ ...first, version: "" }).toEqual({ ...second, version: "" });
  });
});

describe("what a jsonb column and the table's checks keep of it", () => {
  const { bookJson } = templatePriceBookVersion("F".repeat(21));
  const book: unknown = JSON.parse(bookJson);

  it("survives a JSON round trip unchanged: nothing in the template is undefined, NaN, infinite, negative zero or a date, which JSON would change quietly", () => {
    const original = JSON.parse(JSON.stringify(SAMPLE_PRICE_BOOK)) as unknown;
    const walk = (value: unknown, path: string): void => {
      if (typeof value === "number") {
        expect(Number.isFinite(value), path).toBe(true);
        expect(Object.is(value, -0), path).toBe(false);
      }
      if (value === undefined) throw new Error(`undefined at ${path}`);
      if (typeof value === "object" && value !== null) {
        for (const [key, member] of Object.entries(value))
          walk(member, `${path}.${key}`);
      }
    };
    walk(SAMPLE_PRICE_BOOK, "book");

    expect(original).toEqual({
      ...(book as object),
      version: SAMPLE_PRICE_BOOK.version,
    });
  });

  it("holds no NUL and no lone surrogate, which jsonb refuses, in any string or key", () => {
    for (const text of stringsIn(book)) {
      expect(text).not.toContain("\u0000");
      expect(LONE_SURROGATE.test(text)).toBe(false);
    }
    expect(bookJson).not.toContain("\\u0000");
  });

  it("holds only integers that a bigint-safe numeric keeps exactly, so a jsonb numeric and the parser agree", () => {
    for (const number of numbersIn(book)) {
      if (Number.isInteger(number))
        expect(Math.abs(number)).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER);
    }
  });

  it("is far under the table's four-mebibyte bound even as jsonb writes it, with a space after every colon and comma", () => {
    const separators = (bookJson.match(/[:,]/g) ?? []).length;
    const asJsonbWritesIt = Buffer.byteLength(bookJson) + separators;

    expect(asJsonbWritesIt).toBeLessThan(FOUR_MEBIBYTES / 4);
  });

  it("is a JSON object, not an array, as the table's check says", () => {
    expect(Array.isArray(book)).toBe(false);
    expect(typeof book).toBe("object");
  });
});

describe("what a new organization is told about itself by the book", () => {
  it("names no shop: no string or key of the book says Lemnaria, whatever its case or spacing", () => {
    const strings = stringsIn(parsedBook("G".repeat(21)));

    expect(strings.length).toBeGreaterThan(50);
    expect(strings.filter((text) => /lemnaria/i.test(text))).toEqual([]);
    expect(
      strings.filter((text) => /l\W*e\W*m\W*n\W*a\W*r\W*i\W*a/i.test(text)),
    ).toEqual([]);
  });

  it("names no host, e-mail address or phone number of Lemnaria or of anyone else", () => {
    const strings = stringsIn(parsedBook("H".repeat(21)));

    expect(
      strings.filter((text) =>
        /@|https?:|www\.|\.md\b|\+?373\d{6,}/i.test(text),
      ),
    ).toEqual([]);
  });

  it("is labelled by the text the owner-run seed uses, in Romanian, for every organization whatever its language", () => {
    expect(TEMPLATE_VERSION_LABEL).toBe("Versiunea 1");
    expect(templatePriceBookVersion("I".repeat(21)).label).toBe("Versiunea 1");
  });

  it("says its amounts are provisional, so a competitor's first quotes are not mistaken for a priced offer", () => {
    const parsed = parsedBook("J".repeat(21));

    expect(parsed.amountsProvisional).toBe(true);
    expect(parsed.status).toBe("estimate");
  });
});

describe("the words behind the book's keys, in both languages", () => {
  const messagesDirectory = join(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "apps",
    "web",
    "src",
    "messages",
  );
  const messages = (language: "ro" | "ru"): unknown =>
    JSON.parse(
      readFileSync(join(messagesDirectory, `${language}.json`), "utf8"),
    );
  const lookup = (tree: unknown, key: string): unknown =>
    key
      .split(".")
      .reduce<unknown>(
        (node, part) =>
          typeof node === "object" && node !== null
            ? (node as Record<string, unknown>)[part]
            : undefined,
        tree,
      );
  const keysIn = (value: unknown): string[] => {
    if (Array.isArray(value)) return value.flatMap(keysIn);
    if (typeof value !== "object" || value === null) return [];
    return Object.entries(value).flatMap(([name, member]) =>
      name.endsWith("Key") && typeof member === "string"
        ? [member]
        : keysIn(member),
    );
  };

  it("finds a text for every nameKey and descriptionKey of the book, in Romanian and in Russian, and none names Lemnaria", () => {
    const keys = keysIn(parsedBook("K".repeat(21)));

    expect(keys.length).toBeGreaterThan(10);
    for (const language of ["ro", "ru"] as const) {
      const tree = messages(language);
      for (const key of keys) {
        const text = lookup(tree, key);
        expect(typeof text, `${language}: ${key}`).toBe("string");
        expect(String(text), `${language}: ${key}`).not.toMatch(/lemnaria/i);
      }
    }
  });

  it("names two hardware brands and no other supplier, in the book's own words: Hettich and Blum, as the tiers' names (the owner's Q5 confirmation covers them)", () => {
    const strings = stringsIn(parsedBook("L".repeat(21)));
    const brands = [
      "Hettich",
      "Blum",
      "Egger",
      "Kronospan",
      "Salice",
      "Grass",
      "Rehau",
      "Häfele",
    ];

    const present = brands.filter((brand) =>
      strings.some((text) => text.includes(brand)),
    );
    expect(present.sort()).toEqual(["Blum", "Hettich"]);
  });
});
