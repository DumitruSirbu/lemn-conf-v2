// M14 C1 (adversarial QA): what the sweeps of `text-admission.test.ts` and `text-overlay.test.ts` do not do.
//
// Those files rewrite the words of a leaf by its word slots and sweep fixed mutation families. This file mutates the
// **raw characters** of real leaves at random (so it meets the syntax a word-slot editor never produces), and judges what
// admission and the merge let through against an oracle written here from the parser alone: an admitted or rendered text
// must format without throwing, with exactly the arguments, tags and branches of the file text, and never as an empty
// string, a key path, a control character or a link the file text did not hold (M-3, A1-3, A1-12, A1-13). It also pins the
// link counterexamples the plan's three examples do not name.
import { parse, TYPE } from "@formatjs/icu-messageformat-parser";
import type { MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import fc from "fast-check";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import type { AppLocale } from "@/i18n/routing";
import ro from "@/messages/ro.json";
import ru from "@/messages/ru.json";
import { admitText, DEPLOYED_KEYS } from "@/translations/text-admission";
import { mergeTexts } from "@/translations/text-overlay";

import { catalogueLeaves } from "../support/catalogues";

const RUNS = 1500;
const PROPERTY_TIMEOUT_MS = 120_000;

interface Leaf {
  readonly locale: AppLocale;
  readonly key: string;
  readonly text: string;
}

const FILES: readonly (readonly [AppLocale, Record<string, unknown>])[] = [
  ["ro", ro],
  ["ru", ru as Record<string, unknown>],
];

const LEAVES: readonly Leaf[] = FILES.flatMap(([locale, messages]) =>
  catalogueLeaves(messages as typeof ro).map(([key, text]) => ({
    locale,
    key,
    text,
  })),
);

function requireLeaf(locale: AppLocale, key: string): Leaf {
  const found = LEAVES.find(
    (leaf) => leaf.locale === locale && leaf.key === key,
  );
  if (found === undefined) throw new Error(`no ${locale} leaf at ${key}`);
  return found;
}

/** The characters a person pasting or typing into a raw field can bring, ICU's syntax first. */
const NASTY_PIECES: readonly string[] = [
  "{",
  "}",
  "<",
  ">",
  "</",
  "'",
  "''",
  "'{",
  "#",
  "|",
  ",",
  "=",
  "{x}",
  "{n, plural, other {#}}",
  "<b>",
  "</b>",
  "a",
  "b",
  " ",
  " ",
  "\n",
  "\t",
  "\u0000",
  "\u007f",
  "\u0085",
  "\u2028",
  "\u2029",
  "\u202e",
  "\u2066",
  "\u200b",
  "\u0301",
  "@",
  "x@y.md",
  "www.x.example",
  "https://x.example",
  "HTTP://x.example",
  "é",
  "ж",
  "\u{1f600}",
];

type Mutation =
  | { readonly kind: "insert"; readonly at: number; readonly piece: string }
  | { readonly kind: "delete"; readonly at: number; readonly length: number }
  | {
      readonly kind: "replace";
      readonly at: number;
      readonly length: number;
      readonly piece: string;
    };

const mutationArbitrary: fc.Arbitrary<Mutation> = fc.oneof(
  fc.record({
    kind: fc.constant("insert" as const),
    at: fc.nat(1000),
    piece: fc.constantFrom(...NASTY_PIECES),
  }),
  fc.record({
    kind: fc.constant("delete" as const),
    at: fc.nat(1000),
    length: fc.integer({ min: 1, max: 6 }),
  }),
  fc.record({
    kind: fc.constant("replace" as const),
    at: fc.nat(1000),
    length: fc.integer({ min: 1, max: 4 }),
    piece: fc.constantFrom(...NASTY_PIECES),
  }),
);

function mutated(text: string, mutations: readonly Mutation[]): string {
  return mutations.reduce((current, mutation) => {
    const at = current.length === 0 ? 0 : mutation.at % (current.length + 1);
    if (mutation.kind === "insert") {
      return current.slice(0, at) + mutation.piece + current.slice(at);
    }
    const after = current.slice(at + mutation.length);
    return (
      current.slice(0, at) +
      (mutation.kind === "replace" ? mutation.piece : "") +
      after
    );
  }, text);
}

// ---- The oracle: what a message says besides its words, read straight from the parser. -------------------------------

function shapeEntriesOf(
  elements: readonly MessageFormatElement[],
  path: string,
): string[] {
  // Words are not structure, so they take no place in the path: a word typed before a plural moves nothing.
  const structure = elements.filter(({ type }) => type !== TYPE.literal);
  return structure.flatMap((element, index): string[] => {
    const here = `${path}/${String(index)}`;
    switch (element.type) {
      case TYPE.literal:
        return [];
      case TYPE.argument:
        return [`arg ${element.value}`];
      case TYPE.number:
      case TYPE.date:
      case TYPE.time:
        return [
          `${String(element.type)} ${element.value} ${JSON.stringify(element.style ?? null)}`,
        ];
      case TYPE.pound:
        return [`pound@${path}`];
      case TYPE.tag:
        return [
          `tag ${element.value}`,
          ...shapeEntriesOf(element.children, `${here}<${element.value}>`),
        ];
      case TYPE.select:
      case TYPE.plural:
        return [
          `${String(element.type)} ${element.value} ${"pluralType" in element ? String(element.pluralType) : ""} ${"offset" in element ? String(element.offset) : ""}`,
          ...Object.keys(element.options)
            .sort()
            .flatMap((branch) => [
              `branch ${here}:${branch}`,
              ...shapeEntriesOf(
                element.options[branch]?.value ?? [],
                `${here}:${branch}`,
              ),
            ]),
        ];
    }
  });
}

function shapeOf(text: string, locale: AppLocale): string {
  return shapeEntriesOf(parse(text, { locale: new Intl.Locale(locale) }), "")
    .sort()
    .join("\n");
}

/** Values for every argument a message names, so formatting it is a real render and not a skipped one. */
function valuesFor(
  elements: readonly MessageFormatElement[],
  into: Record<string, unknown> = {},
): Record<string, unknown> {
  for (const element of elements) {
    if (element.type === TYPE.literal || element.type === TYPE.pound) continue;
    if (element.type === TYPE.tag) {
      into[element.value] = (chunks: unknown) => chunks;
      valuesFor(element.children, into);
    } else if (element.type === TYPE.select) {
      into[element.value] = "other";
      for (const option of Object.values(element.options)) {
        valuesFor(option.value, into);
      }
    } else if (element.type === TYPE.plural) {
      into[element.value] = 3;
      for (const option of Object.values(element.options)) {
        valuesFor(option.value, into);
      }
    } else {
      into[element.value] = 1;
    }
  }
  return into;
}

function formatsLike(
  text: string,
  locale: AppLocale,
  baseText: string,
): string {
  const values = valuesFor(
    parse(baseText, { locale: new Intl.Locale(locale) }),
  );
  const translator = createTranslator({
    locale,
    messages: { m: text },
    onError: (error) => {
      throw error;
    },
  });
  const rendered = translator.rich("m", values as never);
  return Array.isArray(rendered) ? rendered.join("") : (rendered as string);
}

const REFUSED_CHARACTERS =
  /[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069\u200e\u200f\u061c]/u;
const LINKS =
  /[a-z][a-z0-9+.-]*:\/\/\S+|www\.\S+|[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/giu;

function linksOf(text: string): readonly string[] {
  return (text.match(LINKS) ?? []).map((link) => link.toLowerCase());
}

/** What must be true of any text a reader may be shown in place of the file's, whoever vouched for it. */
function expectRenderableInPlaceOf(
  text: string,
  leaf: Leaf,
  label: string,
): void {
  expect(text, `${label}: not empty`).not.toBe("");
  expect(text.trim(), `${label}: not blank`).not.toBe("");
  expect(text, `${label}: not its own key`).not.toBe(leaf.key);
  expect(REFUSED_CHARACTERS.test(text), `${label}: no control or bidi`).toBe(
    false,
  );
  expect(text, `${label}: NFC`).toBe(text.normalize("NFC"));
  expect(Array.from(text).length, `${label}: bounded`).toBeLessThanOrEqual(
    2000,
  );
  expect(shapeOf(text, leaf.locale), `${label}: the file's shape`).toBe(
    shapeOf(leaf.text, leaf.locale),
  );
  expect(() => formatsLike(text, leaf.locale, leaf.text), label).not.toThrow();
  const fileLinks = new Set(linksOf(leaf.text));
  for (const link of linksOf(text)) {
    expect(fileLinks.has(link), `${label}: link ${link} is the file's`).toBe(
      true,
    );
  }
}

describe("a text admission lets through, however its characters were mangled (A1-3, A1-4, A1-12, A1-13)", () => {
  it("may hold a new word before the file text's plural", () => {
    const leaf = LEAVES.find(
      ({ locale, key }) =>
        locale === "ro" && key === "priceDashboard.cabinet.liftCount",
    );
    if (leaf === undefined) throw new Error("the plural leaf is gone");
    const text = `Total: ${leaf.text}`;

    expect(
      admitText({
        locale: leaf.locale,
        key: leaf.key,
        text,
        baseText: leaf.text,
      }),
    ).toEqual({ ok: true, text });
    expectRenderableInPlaceOf(text, leaf, "a word before a plural");
  });

  it(
    "formats with the file text's own arguments and shape, and holds no control character, empty run or new link",
    () => {
      let admittedCount = 0;
      fc.assert(
        fc.property(
          fc.constantFrom(...LEAVES),
          fc.array(mutationArbitrary, { minLength: 1, maxLength: 4 }),
          (leaf, mutations) => {
            const text = mutated(leaf.text, mutations);
            const result = admitText({
              locale: leaf.locale,
              key: leaf.key,
              text,
              baseText: leaf.text,
            });
            if (!result.ok) return;
            admittedCount += 1;
            expect(result.text, "never escaped or normalised").toBe(text);
            expectRenderableInPlaceOf(text, leaf, `${leaf.locale} ${leaf.key}`);
          },
        ),
        { numRuns: RUNS },
      );
      // A property that admitted nothing would pass over nothing.
      expect(admittedCount).toBeGreaterThan(RUNS / 20);
    },
    PROPERTY_TIMEOUT_MS,
  );
});

describe("a stored document, however corrupt, never changes what a key renders into something unsafe (M-3, A1-6)", () => {
  const HOSTILE_NAMES = [
    "__proto__",
    "constructor",
    "prototype",
    "toString",
    "hasOwnProperty",
    "a..b",
    "",
    ".",
    "room",
    "room.",
    ".title",
  ];
  const keyArbitrary = fc.oneof(
    fc.constantFrom(...HOSTILE_NAMES),
    fc.constantFrom(...LEAVES.map((leaf) => leaf.key)),
  );
  it(
    "renders, at every deployed key, the file text or an entry that is non-empty, not a key path, of the file's shape and formattable",
    () => {
      for (const [locale, files] of FILES) {
        const leaves = LEAVES.filter((leaf) => leaf.locale === locale);
        fc.assert(
          fc.property(
            fc.array(
              fc.tuple(
                fc.constantFrom(...leaves),
                fc.nat(2),
                fc.nat(2),
                fc.array(mutationArbitrary, { minLength: 1, maxLength: 3 }),
                keyArbitrary,
              ),
              { minLength: 1, maxLength: 12 },
            ),
            fc.constantFrom("ro", "ru", "xx", "__proto__", "constructor"),
            (entries, documentLocale) => {
              const stored: Record<string, Record<string, unknown>> = {};
              for (const [
                leaf,
                textPick,
                basePick,
                mutations,
                storedKey,
              ] of entries) {
                const underKey = textPick === 0 ? leaf.key : storedKey;
                const text =
                  textPick === 2 ? "" : mutated(leaf.text, mutations);
                const base =
                  basePick === 0 ? leaf.text : basePick === 1 ? null : 7;
                const own = (stored[locale] ??= Object.create(null) as Record<
                  string,
                  unknown
                >);
                own[underKey] = { text, base };
              }
              const document = JSON.parse(
                JSON.stringify({
                  ...stored,
                  [documentLocale]: stored[locale] ?? {},
                }),
              ) as unknown;

              const { messages } = mergeTexts(files, document, locale);

              expect(Object.keys(messages)).toEqual(Object.keys(files));
              for (const leaf of leaves) {
                const shown = leafOf(messages, leaf.key);
                expect(typeof shown, leaf.key).toBe("string");
                if (shown === leaf.text) continue;
                expectRenderableInPlaceOf(
                  shown as string,
                  leaf,
                  `${locale} ${leaf.key}`,
                );
              }
              expect(Object.hasOwn(Object.prototype, "polluted")).toBe(false);
            },
          ),
          { numRuns: 400 },
        );
      }
      // The hostile-name list is a closed one; it must not have drifted out of the deployed set by accident.
      for (const name of HOSTILE_NAMES)
        expect(DEPLOYED_KEYS.has(name)).toBe(false);
    },
    PROPERTY_TIMEOUT_MS,
  );

  it("is the file for any JSON document at all, and an entry whose text or base is not a string never renders", () => {
    fc.assert(
      fc.property(fc.jsonValue(), (document) => {
        for (const [locale, files] of FILES) {
          const { messages } = mergeTexts(files, document, locale);
          expect(messages).toEqual(files);
        }
      }),
      { numRuns: 2000 },
    );
  });
});

function leafOf(
  messages: Readonly<Record<string, unknown>>,
  key: string,
): unknown {
  let cursor: unknown = messages;
  for (const segment of key.split(".")) {
    cursor = (cursor as Record<string, unknown>)[segment];
  }
  return cursor;
}

describe("links and addresses: a replaced token is a new token (A1-13, security read S5)", () => {
  const EMAIL_LEAF = requireLeaf("ro", "contact.emailPlaceholder");

  function admits(leaf: Leaf, text: string): boolean {
    return admitText({
      locale: leaf.locale,
      key: leaf.key,
      text,
      baseText: leaf.text,
    }).ok;
  }

  it("has the file's own address to start from", () => {
    expect(linksOf(EMAIL_LEAF.text).length).toBeGreaterThan(0);
    expect(admits(EMAIL_LEAF, EMAIL_LEAF.text)).toBe(true);
  });

  it("refuses a different address put where the file's stood, though the count of addresses is unchanged", () => {
    const [original] = linksOf(EMAIL_LEAF.text);
    expect(
      admits(
        EMAIL_LEAF,
        EMAIL_LEAF.text.replace(original ?? "", "someone@elsewhere.example"),
      ),
    ).toBe(false);
  });

  it.each([
    ["an upper-case scheme", "HTTPS://x.example"],
    ["a plain http scheme", "http://x.example"],
    ["a file transfer scheme", "ftp://x.example"],
    ["a mail scheme", ["mail", "to:a@b.md"].join("")],
    ["a Cyrillic domain after a scheme", "https://пример.рф"],
    ["an internationalised address", "иван@пример.рф"],
    ["a www host with a path", "www.x.example/login?next=1"],
    ["a scheme glued to words without a space", "vezi:https://x.example"],
  ])("refuses %s added to a plain text, in both locales", (_name, token) => {
    for (const locale of ["ro", "ru"] as const) {
      const plain = requireLeaf(locale, "accountLogin.forgot");
      expect(admits(plain, `${plain.text} ${token}`), locale).toBe(false);
    }
  });

  it("refuses a file token with more attached to it, since the token is then a different one", () => {
    const [original] = linksOf(EMAIL_LEAF.text);
    expect(admits(EMAIL_LEAF, `${EMAIL_LEAF.text}${original ?? ""}.evil`)).toBe(
      false,
    );
  });

  // CANDIDATE FINDING, left red for the coordinator (C1). Not among the plan's three examples (A1-13) and not refused today.
  // Security read S5 says "a URL-like token"; a mail client turns a bare domain into a link as readily as an address with a
  // scheme. If the owner accepts the cheap pattern as it stands, delete this block; otherwise the pattern is
  // `LINK_OR_ADDRESS_TOKEN` in text-admission.ts.
  it.each([
    ["a bare domain", "evil.example"],
    ["a bare domain with a path", "evil.example/login"],
    ["a short-link domain", "bit.ly/3xYz"],
    ["a Cyrillic bare domain", "пример.рф"],
  ])(
    "refuses %s added to a plain text (S5: a URL-like token absent from the file text)",
    (_name, token) => {
      const plain = requireLeaf("ro", "accountLogin.forgot");
      expect(admits(plain, `${plain.text} ${token}`)).toBe(false);
    },
  );
});
