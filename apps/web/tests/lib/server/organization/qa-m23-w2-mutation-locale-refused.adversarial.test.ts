import { describe, expect, it } from "vitest";

import {
  isLocaleRefused,
  type PresentationReading,
} from "@/lib/server/organization/organization-presentation-of-request";

/**
 * A mutation hole of the W2 S4 sweep: `isLocaleRefused` without its `areSettingsRead` condition left every test green,
 * because the one reading with unread settings offers every platform language, so no supported locale is ever outside
 * it. The function's own contract (its doc comment) is "a locale the organization does not offer, and only when its
 * settings were read", and the callers (the layout, its metadata, the resume route) rely on it for any reading they are
 * handed, not on what today's fallback happens to hold.
 */

function readingOf(
  areSettingsRead: boolean,
  offeredLocales: PresentationReading["presentation"]["offeredLocales"],
): PresentationReading {
  return {
    areSettingsRead,
    presentation: {
      offeredLocales,
      defaultLocale: "ro",
      isShopPhoneShown: false,
    },
  };
}

describe("isLocaleRefused", () => {
  it("refuses a locale outside what read settings offer", () => {
    expect(isLocaleRefused(readingOf(true, ["ro"]), "ru")).toBe(true);
  });

  it("does not refuse a locale that read settings offer", () => {
    expect(isLocaleRefused(readingOf(true, ["ro"]), "ro")).toBe(false);
  });

  it("refuses nothing on settings that were not read, whatever list the reading carries", () => {
    expect(isLocaleRefused(readingOf(false, ["ro"]), "ru")).toBe(false);
    expect(isLocaleRefused(readingOf(false, []), "ro")).toBe(false);
  });
});
