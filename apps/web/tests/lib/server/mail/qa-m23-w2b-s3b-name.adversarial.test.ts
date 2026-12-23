import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { isUsableMailDisplayName } from "@/lib/server/mail/mail-identity";

/**
 * M23 W2b S3b, adversarial: what the name rule lets through that a reader may show as something it refuses (an encoded
 * word written as text), and what it refuses that an honest name needs (a joiner). Pure: no library, no transport.
 */

/**
 * An encoded-word decoder as lenient as CPython's `email.header.decode_header` (its `ecre` pattern): any charset text
 * (even empty or holding a space), a `q` or `b` in either case, and any text up to the first `?=`, a space or a `?`
 * included. Verified against CPython 3 on the forms below when this file was written; other readers are stricter or
 * looser, which is why the rule must not depend on which one a customer has.
 */
const LENIENT_ENCODED_WORD = /=\?([^?]*?)\?([qQbB])\?(.*?)\?=/gs;

function decodedByALenientReader(text: string): string {
  return text.replace(
    LENIENT_ENCODED_WORD,
    (_word, _charset: string, encoding: string, payload: string) =>
      encoding.toUpperCase() === "B"
        ? Buffer.from(
            payload.replace(/[^A-Za-z0-9+/]/g, ""),
            "base64",
          ).toString("utf8")
        : decodedQuotedPrintable(payload),
  );
}

function decodedQuotedPrintable(payload: string): string {
  const bytes: number[] = [];
  const text = payload.replace(/_/g, " ");
  for (let index = 0; index < text.length; index += 1) {
    const hex = text.slice(index + 1, index + 3);
    if (text.charAt(index) === "=" && /^[0-9A-F]{2}$/i.test(hex)) {
      bytes.push(Number.parseInt(hex, 16));
      index += 2;
    } else {
      bytes.push(...Buffer.from(text.charAt(index), "utf8"));
    }
  }
  return Buffer.from(bytes).toString("utf8");
}

const REFUSED_BY_THE_RULE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const base64Of = (text: string): string =>
  Buffer.from(text, "utf8").toString("base64");
const quotedPrintableOf = (text: string): string =>
  [...Buffer.from(text, "utf8")]
    .map((byte) => `=${byte.toString(16).toUpperCase().padStart(2, "0")}`)
    .join("");

const SMUGGLED = [
  "a\r\nBcc: v@x.md",
  "\u202eevil",
  "Acme\u200b",
  "\u2066x",
  "a\u2028b",
] as const;

describe("a decoder as lenient as CPython's reads these as the text they spell (the premise of the cases below)", () => {
  it("decodes the forms the rule has to be judged against", () => {
    expect(decodedByALenientReader("=?utf-8?Q?a b?=")).toBe("a b");
    expect(decodedByALenientReader("=?utf-8?Q?a?b?=")).toBe("a?b");
    expect(decodedByALenientReader("=??Q?abc?=")).toBe("abc");
    expect(decodedByALenientReader("=? ?Q?abc?=")).toBe("abc");
    expect(decodedByALenientReader("=?utf-8?B?4oCuZXZpbA==??=")).toBe(
      "\u202eevil",
    );
    expect(decodedByALenientReader("=?utf-8?q?abc?=")).toBe("abc");
    expect(decodedByALenientReader("=?utf-8?Q?abc")).toBe("=?utf-8?Q?abc");
  });
});

describe("a name that spells a refused character as an encoded word", () => {
  const FORMS: readonly (readonly [string, (payload: string) => string])[] = [
    ["the plain form", (payload) => `=?utf-8?Q?${payload}?=`],
    ["lower case", (payload) => `=?UTF-8?q?${payload}?=`],
    ["a language tag", (payload) => `=?utf-8*en?Q?${payload}?=`],
    [
      "the word between two honest words",
      (payload) => `Acme =?utf-8?Q?${payload}?= SRL`,
    ],
  ];
  const LENIENT_FORMS: readonly (readonly [
    string,
    (payload: string) => string,
  ])[] = [
    ["a space in the text", (payload) => `=?utf-8?Q?x ${payload}?=`],
    ["a question mark in the text", (payload) => `=?utf-8?Q?${payload}?x?=`],
    ["a doubled closing", (payload) => `=?utf-8?Q?${payload}??=`],
    ["an empty charset", (payload) => `=??Q?${payload}?=`],
    ["a charset that is a space", (payload) => `=? ?Q?${payload}?=`],
    ["a charset holding a space", (payload) => `=?utf 8?Q?${payload}?=`],
  ];

  describe.each(SMUGGLED)("spelling %j", (hidden) => {
    it.each(FORMS)("is refused when written as %s", (_label, form) => {
      const name = form(quotedPrintableOf(hidden));

      expect(REFUSED_BY_THE_RULE.test(decodedByALenientReader(name))).toBe(
        true,
      );
      expect(isUsableMailDisplayName(name)).toBe(false);
    });

    it.each(FORMS)(
      "is refused when written as %s with a base64 payload",
      (_label, form) => {
        const name = form(base64Of(hidden)).replace(/\?Q\?/i, "?B?");

        expect(REFUSED_BY_THE_RULE.test(decodedByALenientReader(name))).toBe(
          true,
        );
        expect(isUsableMailDisplayName(name)).toBe(false);
      },
    );
  });

  it.each(LENIENT_FORMS)(
    "is refused when written with %s, which a lenient reader still decodes",
    (_label, form) => {
      const leaking = SMUGGLED.map((hidden) => form(quotedPrintableOf(hidden)))
        .filter((name) =>
          REFUSED_BY_THE_RULE.test(decodedByALenientReader(name)),
        )
        .filter((name) => isUsableMailDisplayName(name));

      expect(leaking).toEqual([]);
    },
  );

  it("is refused whenever a lenient reader would show a refused character, over words built from the delimiters' variants", () => {
    const charset = fc.constantFrom(
      "utf-8",
      "UTF-8",
      "",
      " ",
      "utf-8*en",
      "x y",
      "iso-8859-1",
    );
    const encoding = fc.constantFrom("Q", "q", "B", "b");
    const hidden = fc.constantFrom(...SMUGGLED);
    const filler = fc.constantFrom("", " ", "?", "x", "= ", "??");
    const closing = fc.constantFrom("?=", "??=", "? ?=");
    const around = fc.constantFrom("", "Acme ", "Acme", "A\u00a0", "Д ");
    const tally = { leaked: 0, refused: 0 };

    fc.assert(
      fc.property(
        fc.tuple(charset, encoding, hidden, filler, closing, around, around),
        ([chosenCharset, chosenEncoding, text, extra, end, before, after]) => {
          const payload =
            chosenEncoding.toUpperCase() === "B"
              ? base64Of(text)
              : quotedPrintableOf(text);
          const name = `${before}=?${chosenCharset}?${chosenEncoding}?${extra}${payload}${end}${after}`;
          if (!REFUSED_BY_THE_RULE.test(decodedByALenientReader(name))) return;

          if (isUsableMailDisplayName(name)) tally.leaked += 1;
          else tally.refused += 1;
        },
      ),
      { seed: 23_081_301, numRuns: 400 },
    );

    expect(tally.leaked).toBe(0);
    expect(tally.refused).toBeGreaterThan(10);
  });

  it("is judged the same before and after the library's own quoting, for a name that holds quotes and backslashes", () => {
    const quoted = 'Acme "=?utf-8?Q?=0D=0A?=" \\ SRL';

    expect(isUsableMailDisplayName(quoted)).toBe(false);
  });
});

describe("what refusing the two characters `=?` anywhere in a name would cost", () => {
  const HONEST_NAMES_WITH_THE_OPENER: readonly string[] = [
    "Acme =? SRL",
    "Is it =? Maybe",
  ];

  it("costs only names that spell the opener of an encoded word, which no business name does", () => {
    for (const name of HONEST_NAMES_WITH_THE_OPENER) {
      expect(name.includes("=?")).toBe(true);
      expect(isUsableMailDisplayName(name)).toBe(false);
    }
  });

  it("is a rule no decoder gets round: every lenient form above starts with the opener", () => {
    const opener = /^[\s\S]*?=\?/;
    for (const hidden of SMUGGLED) {
      for (const form of [
        `=?utf-8?Q?x ${quotedPrintableOf(hidden)}?=`,
        `=??Q?${quotedPrintableOf(hidden)}?=`,
        `=?utf-8?Q?${quotedPrintableOf(hidden)}??=`,
      ]) {
        expect(opener.test(form)).toBe(true);
        expect(decodedByALenientReader(form)).not.toBe(form);
      }
    }
  });
});

describe("a name with nothing to see", () => {
  const SIGNS = {
    letterOrNumberOrPunctuationOrSymbol: /[\p{L}\p{N}\p{P}\p{S}]/u,
  } as const;
  const BLANK_LETTERS_AND_SYMBOLS = [
    "\u115f",
    "\u1160",
    "\u2800",
    "\u3164",
    "\uffa0",
  ];

  function everyScalarValue(): string[] {
    const characters: string[] = [];
    for (let code = 0; code <= 0x10ffff; code += 1) {
      if (code >= 0xd800 && code <= 0xdfff) continue;
      characters.push(String.fromCodePoint(code));
    }
    return characters;
  }

  const ALL = everyScalarValue();

  it("never lets a space, mark, control, format, line or paragraph separator stand alone, over every code point", () => {
    const standingAlone = ALL.filter(
      (character) =>
        /[\p{Z}\p{M}\p{Cc}\p{Cf}]/u.test(character) &&
        isUsableMailDisplayName(character),
    ).map((character) => `U+${(character.codePointAt(0) ?? 0).toString(16)}`);

    expect(standingAlone).toEqual([]);
  });

  it("refuses, among letters, numbers, punctuation and symbols, exactly the five that draw nothing", () => {
    const refusedWithASign = ALL.filter(
      (character) =>
        SIGNS.letterOrNumberOrPunctuationOrSymbol.test(character) &&
        !isUsableMailDisplayName(character),
    );

    expect(refusedWithASign).toEqual(BLANK_LETTERS_AND_SYMBOLS);
  });

  it("refuses every default-ignorable code point alone, over every code point", () => {
    const ignorableButUsable = ALL.filter(
      (character) =>
        /\p{Default_Ignorable_Code_Point}/u.test(character) &&
        isUsableMailDisplayName(character),
    );

    expect(ignorableButUsable).toEqual([]);
  });

  it("lets through, alone, the unassigned code points: nothing the rule's own list names (documented)", () => {
    const usableUnassigned = ALL.filter(
      (character) =>
        /^\p{Cn}$/u.test(character) && isUsableMailDisplayName(character),
    );

    expect(usableUnassigned.length).toBeGreaterThan(700_000);
    expect(isUsableMailDisplayName("\u0378")).toBe(true);
    expect(isUsableMailDisplayName("\u{10ffff}")).toBe(true);
    expect(isUsableMailDisplayName("\ufdd0")).toBe(true);
  });

  it("refuses every private-use code point alone, in the basic plane and in planes 15 and 16 (ruling D)", () => {
    const privateUse = ALL.filter((character) => /^\p{Co}$/u.test(character));

    expect(privateUse).toHaveLength(6_400 + 2 * 65_534);
    expect(
      privateUse.filter((character) => isUsableMailDisplayName(character)),
    ).toEqual([]);
    expect(isUsableMailDisplayName("Ac\ue000me")).toBe(false);
  });

  it("answers for a whole name as for its characters: usable exactly when one character of it would stand alone, and none is refused", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 0x2fff }), {
          minLength: 1,
          maxLength: 6,
        }),
        (codes) => {
          const name = codes.map((code) => String.fromCodePoint(code)).join("");
          const characters = Array.from(name);
          const anyRefused = characters.some((character) =>
            REFUSED_BY_THE_RULE.test(character),
          );
          const anyVisible = characters.some((character) =>
            isUsableMailDisplayName(character),
          );

          expect(isUsableMailDisplayName(name)).toBe(!anyRefused && anyVisible);
        },
      ),
      { seed: 23_081_302, numRuns: 2000 },
    );
  });
});

describe("honest names, in the scripts a customer of the first organizations writes", () => {
  const USABLE: readonly (readonly [string, string])[] = [
    // eslint-disable-next-line no-restricted-syntax -- an honest Romanian business name is the case under test: diacritics must pass the mail rule
    ["Latin with diacritics", "Mobilă Ștefan & Fiii SRL"],
    ["Cyrillic", "Мебель Плюс"],
    ["Arabic", "مصنع الأثاث الحديث"],
    ["Hebrew", "רהיטי הצפון"],
    ["Hindi with marks and a virama", "फ़र्नीचर घर"],
    ["Greek", "Έπιπλα Παπαδόπουλος"],
    ["Chinese", "家具有限公司"],
    ["Thai with stacked marks", "เฟอร์นิเจอร์ไทย"],
    ["an emoji", "Acme \u{1fa91}"],
    ["an emoji with a variation selector", "Acme \u2764\ufe0f"],
    ["a flag", "Moldova \u{1f1f2}\u{1f1e9}"],
    ["a skin-tone emoji", "Acme \u{1f44d}\u{1f3fd}"],
    ["a keycap", "Acme 1\ufe0f\u20e3"],
    ["a name with a no-break space", "Acme\u00a0SRL"],
    ["a name with an ampersand and a quote", 'O\'Neil & "Sons"'],
  ];
  const REFUSED_BY_THE_JOINER_RULE: readonly (readonly [string, string])[] = [
    [
      "a family emoji, joined by U+200D",
      "Acme \u{1f468}\u200d\u{1f469}\u200d\u{1f467}",
    ],
    ["a Persian word, which writes U+200C inside it", "می\u200cخواهم"],
    ["a Hindi conjunct written with U+200D", "क्\u200dष"],
    [
      "a Latin name with a right-to-left mark after an Arabic word",
      "مصنع\u200f Acme",
    ],
    ["a woman technologist emoji, joined", "Acme \u{1f469}\u200d\u{1f4bb}"],
  ];

  it.each(USABLE)("accepts %s", (_label, name) => {
    expect(isUsableMailDisplayName(name)).toBe(true);
  });

  it.each(REFUSED_BY_THE_JOINER_RULE)(
    "refuses %s: the format class holds the joiners, as D7 decided (the plan does not weigh these names; see the report)",
    (_label, name) => {
      expect(isUsableMailDisplayName(name)).toBe(false);
    },
  );
});
