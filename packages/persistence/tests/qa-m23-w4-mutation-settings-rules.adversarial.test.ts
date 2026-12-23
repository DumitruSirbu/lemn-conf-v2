import { describe, expect, it } from "vitest";

import {
  readableSettingsOf,
  requireValidOrganizationSettings,
} from "../src/organization-settings.js";
import type { UncheckedOrganizationSettings } from "../src/organization-settings.js";
import { LEMNARIA_STYLE_SETTINGS } from "./support/organization-settings-store-contract.js";

/**
 * Mutation holes of the W4 early sweep, in the rules a settings row is held to. A locale that is not text but prints
 * as two letters, the length of an address counted in UTF-16 units, and the words of the refusal were not tested.
 */
const VALID: UncheckedOrganizationSettings = LEMNARIA_STYLE_SETTINGS;
const EMOJI = "\u{1F600}";

describe("a locale that is not text is no locale, even when it prints as one", () => {
  it("refuses an object whose text is two letters", () => {
    const looksLikeALocale = { toString: () => "ru" };

    expect(
      readableSettingsOf({
        ...VALID,
        locales: ["ro", looksLikeALocale],
        defaultLocale: "ro",
      }),
    ).toBe("unreadable");
    expect(() =>
      requireValidOrganizationSettings({
        ...VALID,
        locales: ["ro", looksLikeALocale],
        defaultLocale: "ro",
      }),
    ).toThrow(/locales/);
  });
});

describe("the notification address is counted in characters", () => {
  it("accepts 254 characters that are 508 UTF-16 units, and refuses 255", () => {
    expect(
      readableSettingsOf({ ...VALID, notificationAddress: EMOJI.repeat(254) }),
    ).not.toBe("unreadable");
    expect(
      readableSettingsOf({ ...VALID, notificationAddress: EMOJI.repeat(255) }),
    ).toBe("unreadable");
  });

  it("refuses two characters that are four units, since the least is three", () => {
    expect(
      readableSettingsOf({ ...VALID, notificationAddress: EMOJI.repeat(2) }),
    ).toBe("unreadable");
    expect(
      readableSettingsOf({ ...VALID, notificationAddress: EMOJI.repeat(3) }),
    ).not.toBe("unreadable");
  });
});

describe("a refusal names the field and the rule, and never the value", () => {
  it("says what the locales must be", () => {
    expect(() =>
      requireValidOrganizationSettings({ ...VALID, locales: [] }),
    ).toThrow(
      "Refusing to hold organization settings: their locales must be 1 to 8 distinct two-letter lower-case codes. The table would refuse the row.",
    );
  });

  it("says what the display name must be, in the figures of the table", () => {
    expect(() =>
      requireValidOrganizationSettings({ ...VALID, displayName: "" }),
    ).toThrow(
      "Refusing to hold organization settings: their display name must be 1 to 120 characters. The table would refuse the row.",
    );
  });

  it("says what the notification address must be", () => {
    const secret = "x".repeat(300);

    expect(() =>
      requireValidOrganizationSettings({
        ...VALID,
        notificationAddress: secret,
      }),
    ).toThrow(
      "Refusing to hold organization settings: their notification address must be absent or 3 to 254 characters. The table would refuse the row.",
    );
  });
});
