// @vitest-environment happy-dom
//
// The WebGL-unavailable screen carries the mark the staff 3D page's preset control reads to know that the scene drew no
// screen of its own (M13 W8b): with no scene there is nothing to capture, so the control is not offered.
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { WebGLUnavailable } from "@/components/webgl-unavailable";

import {
  mountInCatalogue,
  type MountedScreen,
  type TestLocale,
} from "../support/render-with-intl";

let screen: MountedScreen | undefined;

afterEach(() => {
  screen?.unmount();
  screen = undefined;
});

describe.each(["ro", "ru"] as const satisfies readonly TestLocale[])(
  "the WebGL-unavailable screen in %s",
  (locale) => {
    it("is a <main> marked as a scene that is unavailable", () => {
      screen = mountInCatalogue(createElement(WebGLUnavailable), locale);

      const main = screen.container.querySelector("main");

      expect(main?.getAttribute("data-scene-unavailable")).toBe("true");
    });
  },
);
