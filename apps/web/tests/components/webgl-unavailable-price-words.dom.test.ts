// @vitest-environment happy-dom
//
// The WebGL-unavailable screen's footnote says there is no preview and, for a customer who is shown a price, that so there
// is no price either. For one who is shown none it says the first half only.
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { WebGLUnavailable } from "@/components/webgl-unavailable";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { everythingSaidIn } from "../support/figures-in-text";
import { priceWordsIn } from "../support/price-words";
import {
  mountInCatalogue,
  type MountedScreen,
  type TestLocale,
} from "../support/render-with-intl";
import { SAMPLE_PRICE_ROOT } from "../support/sample-price-root";

const CATALOGUES = { ro: roMessages, ru: ruMessages } as const;

let screen: MountedScreen | undefined;

afterEach(() => {
  screen?.unmount();
  screen = undefined;
});

describe.each(["ro", "ru"] as const satisfies readonly TestLocale[])(
  "the WebGL-unavailable screen in %s",
  (locale) => {
    it("keeps its footnote as it was for a customer who is shown a price, which is the control", () => {
      screen = mountInCatalogue(
        createElement(WebGLUnavailable),
        locale,
        SAMPLE_PRICE_ROOT,
        "shown",
      );

      const said = everythingSaidIn(screen.container);

      expect(said).toContain(CATALOGUES[locale].webglUnavailable.noFakePreview);
      expect(priceWordsIn(said, locale)).not.toEqual([]);
    });

    it("says the price-free footnote and no price word for a customer who is shown none", () => {
      screen = mountInCatalogue(
        createElement(WebGLUnavailable),
        locale,
        SAMPLE_PRICE_ROOT,
        "hidden",
      );

      const said = everythingSaidIn(screen.container);

      expect(said).toContain(
        CATALOGUES[locale].webglUnavailable.noFakePreviewWithoutPrice,
      );
      expect(said).not.toContain(
        CATALOGUES[locale].webglUnavailable.noFakePreview,
      );
      expect(priceWordsIn(said, locale)).toEqual([]);
    });
  },
);
