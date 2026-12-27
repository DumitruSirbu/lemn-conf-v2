import {
  ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
  ORGANIZATION_DISPLAY_NAME_MIN_LENGTH,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { readableSettingsOf } from "../src/organization-settings.js";
import {
  numbersIn,
  shippedMigrationText,
} from "./support/provisioning-migration-text.js";

/**
 * The display name's bound has one home, in the domain package, and the tables' own checks state it again in SQL. The
 * figures are compared with the migrations' text, so a check that changes turns this red, and the settings reader holds
 * exactly the same bound by code points, as `char_length` counts.
 */
const CHECKS = [
  "organizations_display_name_length",
  "organization_settings_display_name_length",
];

describe("the display name's bound", () => {
  it.each(CHECKS)("is the bound %s states", (constraint) => {
    const expression = shippedMigrationText().checkExpression(constraint);

    expect(expression, constraint).toMatch(
      /^\s*char_length\(display_name\) between \d+ and \d+\s*$/i,
    );
    expect(numbersIn(expression ?? "")).toEqual([
      ORGANIZATION_DISPLAY_NAME_MIN_LENGTH,
      ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
    ]);
  });

  function settingsNamed(displayName: unknown) {
    return readableSettingsOf({
      locales: ["ro"],
      defaultLocale: "ro",
      displayName,
      notificationAddress: null,
      usesDeploymentNotificationAddress: false,
      usesDeploymentShopPhone: false,
      usesDeploymentOrigin: false,
    });
  }

  it("is the bound the settings reader holds, counted in code points and not in UTF-16 units", () => {
    const astral = "\u{1F600}";
    const longest = astral.repeat(ORGANIZATION_DISPLAY_NAME_MAX_LENGTH);

    expect(longest.length).toBe(2 * ORGANIZATION_DISPLAY_NAME_MAX_LENGTH);
    expect(settingsNamed(longest)).not.toBe("unreadable");
    expect(settingsNamed(`${longest}x`)).toBe("unreadable");
    expect(
      settingsNamed("x".repeat(ORGANIZATION_DISPLAY_NAME_MIN_LENGTH)),
    ).not.toBe("unreadable");
    expect(settingsNamed("")).toBe("unreadable");
  });
});
