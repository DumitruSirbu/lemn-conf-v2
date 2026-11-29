// @vitest-environment happy-dom
//
// *Salvează ca preset* on the staff 3D page when the scene replaces its own screen (M13 W8b, review round): the work of
// a save is held above the portal the dialog is drawn through, so a `<main>` replaced while a request is out neither
// drops the answer nor offers an enabled *Salvează* in the dialog drawn next; and with no WebGL (the scene draws its
// unavailable notice in the screen's place) the control is not offered at all.
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ADMINISTRATOR,
  CATALOGUES,
  FADE_MS,
  LOCALES,
  SAVED_NOTICE_MS,
  elementOf,
  has,
  heldPresetRequest,
  mountPage,
  pressSave,
  presetRequestsOf,
  resetAfterEach,
  serve,
  settle,
  startServer,
  statusLine,
  type MountedPage,
} from "../support/staff-3d-preset-harness";
import { click } from "../support/render-with-intl";
import type { StaffKitchensServer } from "../support/staff-kitchens-wire";

const OPEN = "staff-save-as-preset";
const DIALOG = "staff-preset-from-kitchen-dialog";

const sceneShape = vi.hoisted(() => ({
  isUnavailable: false,
  /** Redraws the stub alone (the page around it is not redrawn), with a new `<main>` element. */
  replaceMain: (): void => undefined,
}));

vi.mock("@/scene/capture-scene-image", () => ({
  captureSceneImage: vi.fn(),
}));

vi.mock("@/app/s/[token]/shared-design-view", async () => {
  const { createElement: element, useState: state } = await import("react");
  return {
    SharedDesignView: () => {
      const [generation, setGeneration] = state(0);
      sceneShape.replaceMain = () => {
        setGeneration((previous) => previous + 1);
      };
      if (sceneShape.isUnavailable) {
        return element(
          "main",
          {
            "data-testid": "webgl-unavailable",
            "data-scene-unavailable": "true",
          },
          "no 3D",
        );
      }
      return element(
        "main",
        { key: generation, "data-testid": "stub-shared-view" },
        element("p", { "data-testid": "stub-scene" }, "scene"),
      );
    },
  };
});

let server: StaffKitchensServer;
let page: MountedPage | undefined;

beforeEach(() => {
  sceneShape.isUnavailable = false;
  server = startServer();
});

afterEach(() => {
  resetAfterEach(page);
  page = undefined;
});

async function pressOpen(shown: MountedPage): Promise<void> {
  click(elementOf(shown, OPEN));
  await settle();
}

function replaceTheScreen(): void {
  act(() => {
    sceneShape.replaceMain();
  });
}

describe.each(LOCALES)(
  "a save while the scene replaces its screen, in %s",
  (locale) => {
    const words = CATALOGUES[locale].presetSave;

    it("keeps the answer of a request that was out, shows it saved in the next dialog, and leaves the control off", async () => {
      serve(server, "as-sent", "hold");
      page = await mountPage({ locale, context: ADMINISTRATOR });
      await pressOpen(page);
      await pressSave(page);

      replaceTheScreen();
      await settle();
      act(() => {
        heldPresetRequest(server).answer({ status: 201, body: { id: "p-1" } });
      });
      await settle();

      expect(statusLine(page)).toBe(words.saved);
      expect(elementOf(page, OPEN).getAttribute("aria-disabled")).toBe("true");
      expect(elementOf(page, OPEN).textContent).toBe(words.saved);
      expect(presetRequestsOf(server)).toHaveLength(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(SAVED_NOTICE_MS + FADE_MS);
      });
      expect(has(page, DIALOG)).toBe(false);
      expect(elementOf(page, OPEN).getAttribute("aria-disabled")).toBe("true");
    });

    it("offers no enabled confirm action in the dialog drawn after the replacement, while the request is still out", async () => {
      serve(server, "as-sent", "hold");
      page = await mountPage({ locale, context: ADMINISTRATOR });
      await pressOpen(page);
      await pressSave(page);

      replaceTheScreen();
      await settle();

      expect(has(page, DIALOG)).toBe(true);
      expect(statusLine(page)).toBe(words.saving);
      expect(
        elementOf(page, "staff-preset-from-kitchen-confirm").hasAttribute(
          "disabled",
        ),
      ).toBe(true);
      expect(presetRequestsOf(server)).toHaveLength(1);
    });
  },
);

describe.each(LOCALES)("a scene with no WebGL, in %s", (locale) => {
  it("offers no control when the scene draws its unavailable notice", async () => {
    sceneShape.isUnavailable = true;
    serve(server, "as-sent");

    page = await mountPage({ locale, context: ADMINISTRATOR });

    expect(has(page, "webgl-unavailable")).toBe(true);
    expect(has(page, OPEN)).toBe(false);
  });

  it("takes the control away when the scene falls back to the notice, and gives it back when the scene returns", async () => {
    serve(server, "as-sent");
    page = await mountPage({ locale, context: ADMINISTRATOR });
    expect(has(page, OPEN)).toBe(true);

    sceneShape.isUnavailable = true;
    replaceTheScreen();
    await settle();
    expect(has(page, OPEN)).toBe(false);

    sceneShape.isUnavailable = false;
    replaceTheScreen();
    await settle();
    expect(has(page, OPEN)).toBe(true);
  });
});
