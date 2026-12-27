import { describe, expect, it, vi } from "vitest";

import type { LocaleOffer } from "@/i18n/locale-offer";
import { localeMiddlewareOf } from "@/lib/server/organization/organization-locale-rule";

/**
 * A mutation hole of the W2 S3 sweep: keying the proxy's per-offer middleware by the language list alone, without the
 * default, left every test green. With the two languages the platform serves today it cannot be told apart, since the
 * only offer of both languages whose default is the platform's own is the platform's, and that never reaches the map.
 * The platform is built to gain a language (`describeLocaleMenu` reads the offered list "so a locale the platform adds
 * is a menu item here and no component is edited"), and with a third two offers can name the same languages and differ
 * in the default: one middleware shared between them would send a visitor of the second to the first's default. The
 * routing table is replaced here by one with a third language.
 */
vi.mock("@/i18n/routing", async () => {
  const { defineRouting } = await import("next-intl/routing");
  return {
    routing: defineRouting({
      locales: ["ro", "ru", "en"],
      defaultLocale: "ro",
      localePrefix: "always",
    }),
  };
});

function offerOf(
  locales: readonly string[],
  defaultLocale: string,
): LocaleOffer {
  return { locales, defaultLocale } as unknown as LocaleOffer;
}

describe("the locale middleware kept for an offer, with a third platform language", () => {
  it("is one per offer: the same languages with another default are another middleware", () => {
    const romanianFirst = localeMiddlewareOf(offerOf(["ro", "ru"], "ro"));
    const russianFirst = localeMiddlewareOf(offerOf(["ro", "ru"], "ru"));

    expect(russianFirst).not.toBe(romanianFirst);
  });

  it("is kept: the same offer asked twice is the same middleware", () => {
    const first = localeMiddlewareOf(offerOf(["ru", "en"], "en"));
    const again = localeMiddlewareOf(offerOf(["ru", "en"], "en"));

    expect(again).toBe(first);
  });

  it("is the platform's for the platform's whole list and default, and for no rule at all", () => {
    const platform = localeMiddlewareOf(undefined);

    expect(localeMiddlewareOf(offerOf(["ro", "ru", "en"], "ro"))).toBe(
      platform,
    );
  });

  it("is not the platform's for the platform's whole list with another default", () => {
    const platform = localeMiddlewareOf(undefined);

    expect(localeMiddlewareOf(offerOf(["ro", "ru", "en"], "en"))).not.toBe(
      platform,
    );
  });
});
