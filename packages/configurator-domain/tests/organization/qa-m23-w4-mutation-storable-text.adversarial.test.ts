import { describe, expect, it } from "vitest";

import {
  isStorableOrganizationName,
  isStorableText,
  ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
  ORGANIZATION_DISPLAY_NAME_MIN_LENGTH,
} from "../../src/organization/index.js";

/**
 * Mutation holes of the W4 early sweep, in what a Postgres `text` column can hold. Two planted faults in the edges of
 * the surrogate ranges and one in the longest name's bound left every test green: the highest and lowest code units of
 * the two halves of a pair are where a range written one short goes wrong, and the longest name is where a bound
 * written one short does.
 */
describe("a surrogate pair is storable whatever its halves, down to the first and the last code unit of each range", () => {
  it.each([
    ["the first high half and the first low half", "\uD800\uDC00"],
    ["the first high half and the last low half", "\uD800\uDFFF"],
    ["the last high half and the first low half", "\uDBFF\uDC00"],
    ["the last high half and the last low half (U+10FFFF)", "\uDBFF\uDFFF"],
  ])("accepts %s", (_name, pair) => {
    expect(isStorableText(pair)).toBe(true);
    expect(isStorableText(`a${pair}b`)).toBe(true);
  });

  it.each([
    ["the first high half", "\uD800"],
    ["the last high half", "\uDBFF"],
    ["the first low half", "\uDC00"],
    ["the last low half", "\uDFFF"],
    ["a high half before a high half", "\uD800\uD800\uDC00x"],
    ["a low half after a pair", "\uD800\uDC00\uDC00"],
    ["a low half before a high half", "\uDC00\uD800"],
  ])("refuses %s on its own", (_name, text) => {
    expect(isStorableText(text)).toBe(false);
  });

  it("refuses a NUL anywhere, at the start, in the middle and at the end", () => {
    expect(isStorableText("\u0000ab")).toBe(false);
    expect(isStorableText("a\u0000b")).toBe(false);
    expect(isStorableText("ab\u0000")).toBe(false);
  });

  it("refuses what is not text", () => {
    for (const notText of [
      undefined,
      null,
      0,
      12,
      true,
      {},
      ["a"],
      Symbol("a"),
    ]) {
      expect(isStorableText(notText)).toBe(false);
    }
  });
});

describe("the display name's two edges are both inside", () => {
  it("accepts one character and the longest, in code points", () => {
    expect(isStorableOrganizationName("a")).toBe(true);
    expect(
      isStorableOrganizationName(
        "a".repeat(ORGANIZATION_DISPLAY_NAME_MAX_LENGTH),
      ),
    ).toBe(true);
    expect(
      isStorableOrganizationName(
        "\u{1F600}".repeat(ORGANIZATION_DISPLAY_NAME_MAX_LENGTH),
      ),
    ).toBe(true);
  });

  it("refuses none and one more than the longest", () => {
    expect(isStorableOrganizationName("")).toBe(false);
    expect(
      isStorableOrganizationName(
        "a".repeat(ORGANIZATION_DISPLAY_NAME_MAX_LENGTH + 1),
      ),
    ).toBe(false);
    expect(
      isStorableOrganizationName(
        "\u{1F600}".repeat(ORGANIZATION_DISPLAY_NAME_MAX_LENGTH + 1),
      ),
    ).toBe(false);
  });

  it("is the figure the checks of the two tables state: 1 to 120", () => {
    expect([
      ORGANIZATION_DISPLAY_NAME_MIN_LENGTH,
      ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
    ]).toEqual([1, 120]);
  });
});
