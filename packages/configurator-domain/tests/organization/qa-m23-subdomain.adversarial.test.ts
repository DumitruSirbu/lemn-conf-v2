// M23 W5-0, adversarial. `subdomain.test.ts` names a few refused characters and takes its reserved words from the
// list under test, so a character class widened by one symbol, or a word deleted from the list, passed it.
import { describe, expect, it } from "vitest";

import {
  isSubdomainShape,
  judgeSubdomain,
  RESERVED_SUBDOMAINS,
} from "../../src/organization/index.js";

const RESERVED = { ok: false, code: "reserved" };

const CODE_UNIT_COUNT = 0x10000;
const LETTERS_AND_DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz";

/** Every UTF-16 code unit, lone surrogates included, that `labelWith` can hold and still be a subdomain shape. */
function acceptedCharacters(labelWith: (character: string) => string): string {
  return Array.from({ length: CODE_UNIT_COUNT }, (_, codeUnit) =>
    String.fromCharCode(codeUnit),
  )
    .filter((character) => isSubdomainShape(labelWith(character)))
    .join("");
}

describe("isSubdomainShape over every UTF-16 code unit", () => {
  it("starts with nothing but a lower-case ASCII letter or a digit", () => {
    expect(acceptedCharacters((character) => `${character}bcd`)).toBe(
      LETTERS_AND_DIGITS,
    );
  });

  it("holds nothing inside but a lower-case ASCII letter, a digit or a hyphen", () => {
    expect(acceptedCharacters((character) => `a${character}cd`)).toBe(
      `-${LETTERS_AND_DIGITS}`,
    );
  });

  it("ends with nothing but a lower-case ASCII letter or a digit", () => {
    expect(acceptedCharacters((character) => `abc${character}`)).toBe(
      LETTERS_AND_DIGITS,
    );
  });
});

describe("the reserved judgement", () => {
  it("reserves the app's own top-level route segment `configurator`", () => {
    expect(judgeSubdomain("configurator")).toEqual(RESERVED);
  });

  it("does not change when a caller empties a group of the exported list", () => {
    const brandWords = RESERVED_SUBDOMAINS.platformBrand as unknown as string[];
    const originalWords = [...brandWords];

    try {
      brandWords.length = 0;

      expect(judgeSubdomain("lemnaria")).toEqual(RESERVED);
    } finally {
      brandWords.splice(0, brandWords.length, ...originalWords);
    }
  });
});
