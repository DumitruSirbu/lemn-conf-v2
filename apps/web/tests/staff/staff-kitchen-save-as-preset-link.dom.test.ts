// @vitest-environment happy-dom
//
// The administrator's *Salvează ca preset* on a kitchen's own page (M13 W8b, ADR 0186 decision 13): a link to the
// kitchen's 3D view, drawn for an administrator alone.
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { SaveAsPresetLink } from "@/staff/staff-kitchen-view";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import {
  mountInCatalogue,
  type MountedScreen,
  type TestLocale,
} from "../support/render-with-intl";
import { STAFF_KITCHEN_ID } from "../support/staff-kitchen-wire";

const CATALOGUES = { ro: roMessages, ru: ruMessages } as const;
const LOCALES: readonly TestLocale[] = ["ro", "ru"];
let screen: MountedScreen | undefined;

afterEach(() => {
  screen?.unmount();
  screen = undefined;
});

function mount(
  locale: TestLocale,
  props: {
    role: "operator" | "administrator";
    version?: "sent" | "current";
  },
): HTMLAnchorElement | null {
  screen = mountInCatalogue(
    createElement(SaveAsPresetLink, {
      role: props.role,
      locale,
      kitchenId: STAFF_KITCHEN_ID,
      version: props.version,
    }),
    locale,
  );
  return screen.container.querySelector<HTMLAnchorElement>(
    '[data-testid="staff-kitchen-save-as-preset"]',
  );
}

describe.each(LOCALES)(
  "the kitchen page's save-as-preset link in %s",
  (locale) => {
    it("is drawn for an administrator, in the configurator's own words, leading to the 3D view in the same tab", () => {
      const link = mount(locale, { role: "administrator" });

      expect(link?.textContent).toBe(CATALOGUES[locale].presetSave.open);
      expect(link?.getAttribute("href")).toBe(
        `/${locale}/staff/kitchens/${STAFF_KITCHEN_ID}/3d`,
      );
      expect(link?.hasAttribute("target")).toBe(false);
    });

    it.each(["sent", "current"] as const)(
      "names the %s copy the page shows",
      (version) => {
        const link = mount(locale, { role: "administrator", version });

        expect(link?.getAttribute("href")).toBe(
          `/${locale}/staff/kitchens/${STAFF_KITCHEN_ID}/3d?version=${version}`,
        );
      },
    );

    it("is not drawn for an operator", () => {
      const link = mount(locale, { role: "operator" });

      expect(link).toBeNull();
      expect(screen?.container.innerHTML).toBe("");
    });
  },
);
