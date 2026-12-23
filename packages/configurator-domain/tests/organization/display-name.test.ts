import { describe, expect, it } from "vitest";

import {
  isStorableOrganizationName,
  isStorableText,
  ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
  ORGANIZATION_DISPLAY_NAME_MIN_LENGTH,
} from "../../src/organization/index.js";
import * as published from "../../src/index.js";

describe("the organization display name's length", () => {
  it("is a range of whole characters that holds at least one", () => {
    expect(Number.isInteger(ORGANIZATION_DISPLAY_NAME_MIN_LENGTH)).toBe(true);
    expect(Number.isInteger(ORGANIZATION_DISPLAY_NAME_MAX_LENGTH)).toBe(true);
    expect(ORGANIZATION_DISPLAY_NAME_MIN_LENGTH).toBeGreaterThanOrEqual(1);
    expect(ORGANIZATION_DISPLAY_NAME_MAX_LENGTH).toBeGreaterThanOrEqual(
      ORGANIZATION_DISPLAY_NAME_MIN_LENGTH,
    );
  });

  it("is published with the package's other organization rules", () => {
    expect(published.isStorableText).toBe(isStorableText);
    expect(published.isStorableOrganizationName).toBe(
      isStorableOrganizationName,
    );
    expect(published.ORGANIZATION_DISPLAY_NAME_MIN_LENGTH).toBe(
      ORGANIZATION_DISPLAY_NAME_MIN_LENGTH,
    );
    expect(published.ORGANIZATION_DISPLAY_NAME_MAX_LENGTH).toBe(
      ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
    );
  });
});

describe("a name that can be stored", () => {
  it.each([
    ["one character", "a"],
    ["the longest name", "a".repeat(ORGANIZATION_DISPLAY_NAME_MAX_LENGTH)],
    [
      "the longest name of characters outside the basic plane",
      "😀".repeat(ORGANIZATION_DISPLAY_NAME_MAX_LENGTH),
    ],
    ["a paired surrogate among other text", "ab😀cd"],
  ])("is %s", (_label, name) => {
    expect(isStorableOrganizationName(name)).toBe(true);
  });

  it.each([
    ["an empty name", ""],
    ["a name one character too long", "a".repeat(121)],
    [
      "a name one character too long, outside the basic plane",
      "😀".repeat(121),
    ],
    ["a NUL", "ab\u0000cd"],
    ["a high surrogate with no partner", "ab\uD83Dcd"],
    ["a low surrogate with no partner", "ab\uDE00cd"],
    ["a high surrogate at the end", "ab\uD83D"],
    ["a low surrogate then a high one", "\uDE00\uD83D"],
    ["a number", 5],
    ["nothing", undefined],
  ])("is not %s", (_label, name) => {
    expect(isStorableOrganizationName(name)).toBe(false);
  });
});

describe("text a text column can hold", () => {
  it.each([
    ["an empty text", ""],
    ["a paired surrogate", "a😀b"],
    ["a line break and a tab", "a\n\tb"],
  ])("is %s", (_label, text) => {
    expect(isStorableText(text)).toBe(true);
  });

  it.each([
    ["a NUL at the start", "\u0000a"],
    ["a NUL in the middle", "a\u0000b"],
    ["a NUL at the end", "a\u0000"],
    ["a high surrogate alone", "a\uD800b"],
    ["a low surrogate alone", "a\uDC00b"],
    ["a low surrogate before a high one", "\uDC00\uD800"],
    ["a number", 7],
    ["nothing", null],
  ])("is not %s", (_label, text) => {
    expect(isStorableText(text)).toBe(false);
  });
});
