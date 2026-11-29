import { fc } from "@fast-check/vitest";

/** The shape of a design id and a preset id, written out here and not imported: the oracle the stores are held to. */
export const ID_SHAPE = /^[A-Za-z0-9_-]{21}$/;

const ID_LENGTH = 21;
const ID_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-".split("");

/** One character that looks like, or sits next to, an id character and is not one. */
const IMPOSTER_CHARACTERS = [
  "+",
  "/",
  "=",
  ".",
  " ",
  "\n",
  "\r",
  "\t",
  "\0",
  "а", // Cyrillic a
  "е", // Cyrillic e
  "о", // Cyrillic o
  "Ａ", // fullwidth A
  "０", // fullwidth 0
  "‐", // hyphen
  "−", // minus sign
  "é", // e with acute
  "\u{1d5ba}", // mathematical sans-serif a (outside the BMP)
  "​", // zero-width space
  "%",
  "'",
  '"',
  "\\",
  ";",
];

/** An id as `generateDesignId` makes one. */
export const validId = fc
  .array(fc.constantFrom(...ID_ALPHABET), {
    minLength: ID_LENGTH,
    maxLength: ID_LENGTH,
  })
  .map((characters) => characters.join(""));

/** A valid id with one character swapped for an imposter. */
const withOneImposter = fc
  .tuple(
    validId,
    fc.integer({ min: 0, max: ID_LENGTH - 1 }),
    fc.constantFrom(...IMPOSTER_CHARACTERS),
  )
  .map(
    ([id, at, imposter]) => `${id.slice(0, at)}${imposter}${id.slice(at + 1)}`,
  );

const withTheWrongLength = fc
  .tuple(validId, fc.integer({ min: 0, max: 40 }))
  .map(([id, length]) => (id + id).slice(0, length));

const withATrailingImposter = fc
  .tuple(validId, fc.constantFrom(...IMPOSTER_CHARACTERS))
  .map(([id, imposter]) => `${id}${imposter}`);

const withALeadingImposter = fc
  .tuple(validId, fc.constantFrom(...IMPOSTER_CHARACTERS))
  .map(([id, imposter]) => `${imposter}${id}`);

/** Strings near the shape on every side, and the shape itself, so both answers are swept. Judge each by `ID_SHAPE`. */
export const idCandidate = fc.oneof(
  { weight: 2, arbitrary: validId },
  { weight: 3, arbitrary: withOneImposter },
  { weight: 3, arbitrary: withTheWrongLength },
  { weight: 2, arbitrary: withATrailingImposter },
  { weight: 2, arbitrary: withALeadingImposter },
  { weight: 1, arbitrary: fc.string({ unit: "binary", maxLength: 30 }) },
);

/** The cases the dispatch names, as examples, so a regression names itself. Each must fail the shape. */
export const NAMED_NOT_IDS: readonly (readonly [string, string])[] = [
  ["20 characters", "a".repeat(20)],
  ["22 characters", "a".repeat(22)],
  ["the empty string", ""],
  ["a plus", `${"a".repeat(10)}+${"a".repeat(10)}`],
  ["a slash", `${"a".repeat(10)}/${"a".repeat(10)}`],
  ["an equals sign", `${"a".repeat(10)}=${"a".repeat(10)}`],
  ["a dot", `${"a".repeat(10)}.${"a".repeat(10)}`],
  ["a Cyrillic a", `${"a".repeat(10)}а${"a".repeat(10)}`],
  ["a Cyrillic e", `${"a".repeat(10)}е${"a".repeat(10)}`],
  ["a Cyrillic o", `${"a".repeat(10)}о${"a".repeat(10)}`],
  ["a fullwidth letter", `${"a".repeat(10)}Ａ${"a".repeat(10)}`],
  ["a NUL", `${"a".repeat(10)}\0${"a".repeat(10)}`],
  ["a trailing newline", `${"a".repeat(21)}\n`],
  ["a trailing newline in place of the last character", `${"a".repeat(20)}\n`],
  ["a leading space", ` ${"a".repeat(20)}`],
  ["a trailing space", `${"a".repeat(20)} `],
  ["two ids joined", `${"a".repeat(21)}${"b".repeat(21)}`],
];

/** Values that are not strings at all. A string-coercing test would let some of them through. */
export const NOT_STRINGS: readonly (readonly [string, unknown])[] = [
  ["null", null],
  ["undefined", undefined],
  ["a number", 123_456_789],
  ["an array holding a valid id", ["a".repeat(21)]],
  [
    "an object whose toString is a valid id",
    { toString: () => "a".repeat(21) },
  ],
  ["a String object holding a valid id", new String("a".repeat(21))],
];
