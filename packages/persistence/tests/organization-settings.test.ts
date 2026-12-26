import { describe, expect, it } from "vitest";

import {
  OrganizationSettingsStoreError,
  readableSettingsOf,
  requireValidOrganizationSettings,
} from "../src/organization-settings.js";
import type { UncheckedOrganizationSettings } from "../src/organization-settings.js";
import { LEMNARIA_STYLE_SETTINGS } from "./support/organization-settings-store-contract.js";

/**
 * The shape rules of `organization_settings` (M23 W2 section 5), refused in code first (ADR 0153): each case names what
 * the table's checks say, and the one rule it cannot hold, a locale named twice. The Neon store reads a row through
 * `readableSettingsOf` and the fake refuses a seed through `requireValidOrganizationSettings`: one rule, so both are
 * run on every case.
 */
const VALID: UncheckedOrganizationSettings = LEMNARIA_STYLE_SETTINGS;

function with_(
  overrides: Partial<UncheckedOrganizationSettings>,
): UncheckedOrganizationSettings {
  return { ...VALID, ...overrides };
}

const astral = (count: number): string => "\u{1F600}".repeat(count);

const ACCEPTED: readonly [string, UncheckedOrganizationSettings][] = [
  ["one locale", with_({ locales: ["ru"], defaultLocale: "ru" })],
  [
    "eight locales",
    with_({ locales: ["ro", "ru", "en", "de", "fr", "it", "es", "pl"] }),
  ],
  [
    "a well-formed two-letter code the platform does not serve",
    with_({ locales: ["ro", "xx"] }),
  ],
  [
    "a default that is the last of several locales",
    with_({ defaultLocale: "ru" }),
  ],
  ["a display name of one character", with_({ displayName: "A" })],
  ["a display name of 120 characters", with_({ displayName: "ж".repeat(120) })],
  [
    "a display name of 120 characters outside the basic plane",
    with_({ displayName: astral(120) }),
  ],
  ["an address of 3 characters", with_({ notificationAddress: "a@b" })],
  [
    "an address of 254 characters",
    with_({ notificationAddress: "a".repeat(254) }),
  ],
  [
    "a name holding braces, an apostrophe and markup",
    with_({ displayName: "A{b}c <b>It's</b> #1" }),
  ],
];

const REFUSED: readonly [string, UncheckedOrganizationSettings, string][] = [
  ["no locale", with_({ locales: [] }), "locales"],
  ["a null locale", with_({ locales: [null] }), "locales"],
  ["a null beside a locale", with_({ locales: ["ro", null] }), "locales"],
  ["a locale named twice", with_({ locales: ["ro", "ro"] }), "locales"],
  [
    "an upper-case locale",
    with_({ locales: ["RO"], defaultLocale: "RO" }),
    "locales",
  ],
  [
    "one locale holding a comma, which the table's joined pattern would pass",
    with_({ locales: ["ro,ru"], defaultLocale: "ro,ru" }),
    "locales",
  ],
  ["a one-letter locale", with_({ locales: ["r"] }), "locales"],
  ["a three-letter locale", with_({ locales: ["ron"] }), "locales"],
  ["a locale with a region", with_({ locales: ["ro-md"] }), "locales"],
  [
    "a locale with a trailing newline",
    with_({ locales: ["ro\n"], defaultLocale: "ro\n" }),
    "locales",
  ],
  [
    "nine locales",
    with_({ locales: ["ro", "ru", "en", "de", "fr", "it", "es", "pl", "nl"] }),
    "locales",
  ],
  ["locales that are one text", with_({ locales: "ro,ru" }), "locales"],
  ["locales that are absent", with_({ locales: undefined }), "locales"],
  [
    "a default outside the locales",
    with_({ locales: ["ro"], defaultLocale: "ru" }),
    "default locale",
  ],
  ["a default that is null", with_({ defaultLocale: null }), "default locale"],
  ["a default that is a number", with_({ defaultLocale: 1 }), "default locale"],
  ["an empty display name", with_({ displayName: "" }), "display name"],
  [
    "a display name of 121 characters",
    with_({ displayName: "a".repeat(121) }),
    "display name",
  ],
  [
    "a display name of 121 characters outside the basic plane",
    with_({ displayName: astral(121) }),
    "display name",
  ],
  ["a display name that is null", with_({ displayName: null }), "display name"],
  [
    "an address of 2 characters",
    with_({ notificationAddress: "ab" }),
    "notification address",
  ],
  [
    "an address of 255 characters",
    with_({ notificationAddress: "a".repeat(255) }),
    "notification address",
  ],
  [
    "an empty address",
    with_({ notificationAddress: "" }),
    "notification address",
  ],
  [
    "an address that is absent",
    with_({ notificationAddress: undefined }),
    "notification address",
  ],
  [
    "a notification flag that is text",
    with_({ usesDeploymentNotificationAddress: "true" }),
    "deployment notification address flag",
  ],
  [
    "a phone flag that is null",
    with_({ usesDeploymentShopPhone: null }),
    "deployment shop phone flag",
  ],
  [
    "an origin flag that is a number",
    with_({ usesDeploymentOrigin: 1 }),
    "deployment origin flag",
  ],
];

describe("a row the table would hold", () => {
  it.each(ACCEPTED)("is readable and held with %s", (_name, fields) => {
    expect(() => {
      requireValidOrganizationSettings(fields);
    }).not.toThrow();
    expect(readableSettingsOf(fields)).toEqual(fields);
  });
});

describe("a row the table, or the duplicate rule, would refuse", () => {
  it.each(REFUSED)(
    "is unreadable and refused with %s, naming its %s",
    (_name, fields, field) => {
      expect(readableSettingsOf(fields)).toBe("unreadable");
      expect(() => {
        requireValidOrganizationSettings(fields);
      }).toThrow(
        `Refusing to hold organization settings: their ${field} must be`,
      );
    },
  );

  it("names the field and never the value it was given", () => {
    const secret = "SECRET-DISPLAY-NAME-".repeat(7);

    expect(() => {
      requireValidOrganizationSettings(with_({ displayName: secret }));
    }).toThrow(/their display name must be 1 to 120 characters/);
    try {
      requireValidOrganizationSettings(with_({ displayName: secret }));
    } catch (refusal) {
      expect((refusal as Error).message).not.toContain("SECRET");
    }
  });

  it("reports the first rule broken, in the table's order, when several are", () => {
    expect(() => {
      requireValidOrganizationSettings(with_({ locales: [], displayName: "" }));
    }).toThrow("their locales must be");
  });
});

describe("readableSettingsOf", () => {
  it("answers a copy: the locales list is not the caller's", () => {
    const locales = ["ro", "ru"];

    const settings = readableSettingsOf(with_({ locales }));

    expect(settings).not.toBe("unreadable");
    expect((settings as { locales: readonly string[] }).locales).not.toBe(
      locales,
    );
  });

  it("answers plain data with exactly the seven fields", () => {
    const settings = readableSettingsOf(with_({ extra: "kept?" } as never));

    expect(Object.keys(settings as object).sort()).toEqual(
      [
        "defaultLocale",
        "displayName",
        "locales",
        "notificationAddress",
        "usesDeploymentNotificationAddress",
        "usesDeploymentOrigin",
        "usesDeploymentShopPhone",
      ].sort(),
    );
  });
});

describe("OrganizationSettingsStoreError", () => {
  it.each(["no-row", "unreadable"] as const)(
    "names %s and holds no row, organization or driver text",
    (failure) => {
      const error = new OrganizationSettingsStoreError(failure);

      expect(error.failure).toBe(failure);
      expect(error.name).toBe("OrganizationSettingsStoreError");
      expect(error.message).toBe(
        `The organization settings store could not read the settings: ${failure}.`,
      );
    },
  );
});
