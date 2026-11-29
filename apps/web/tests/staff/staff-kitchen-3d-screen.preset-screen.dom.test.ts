// @vitest-environment happy-dom
//
// *Salvează ca preset* on the staff 3D page, attacked at who sees it and where it is drawn (M13 W8b, ADR 0186 decision 13,
// ADR 0180 decision 4): an operator never gets the control, not on first draw and not when the role changes under a
// mounted page; and the control is drawn into the share view's `<main>` whether that exists yet, is replaced, or is
// absent. The scene is a stub whose `<main>` a test can take away, put back and replace.
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ADMINISTRATOR,
  CATALOGUES,
  LOCALES,
  OPERATOR,
  elementOf,
  has,
  mountPage,
  pressChip,
  presetRequestsOf,
  resetAfterEach,
  serve,
  settle,
  startServer,
  type MountedPage,
} from "../support/staff-3d-preset-harness";
import type { StaffKitchensServer } from "../support/staff-kitchens-wire";

const sceneShape = vi.hoisted(() => ({
  hasMain: true,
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
      if (!sceneShape.hasMain) {
        return element("div", { "data-testid": "stub-no-main" }, "no screen");
      }
      return element(
        "main",
        { key: generation, "data-testid": "stub-shared-view" },
        element(
          "p",
          { "data-testid": "stub-scene" },
          `scene ${String(generation)}`,
        ),
      );
    },
  };
});

let server: StaffKitchensServer;
let page: MountedPage | undefined;

beforeEach(() => {
  sceneShape.hasMain = true;
  server = startServer();
  serve(server, "as-sent");
});

afterEach(() => {
  resetAfterEach(page);
  page = undefined;
});

const CONTROL_IDS = [
  "staff-save-as-preset",
  "staff-preset-from-kitchen-dialog",
  "staff-session-sheet",
] as const;

describe.each(LOCALES)("who is offered the preset control in %s", (locale) => {
  const words = CATALOGUES[locale].presetSave;

  it("offers an operator none of the control's parts, on a page reached directly", async () => {
    page = await mountPage({ locale, context: OPERATOR });

    expect(has(page, "stub-shared-view")).toBe(true);
    for (const testId of CONTROL_IDS) expect(has(page, testId)).toBe(false);
    expect(page.container.textContent).not.toContain(words.open);
    expect(presetRequestsOf(server)).toEqual([]);
  });

  it("takes the control away, and every request with it, when the same page is drawn for an operator", async () => {
    page = await mountPage({ locale, context: ADMINISTRATOR });
    expect(has(page, "staff-save-as-preset")).toBe(true);

    page.rerenderAs(OPERATOR);
    await settle();

    expect(has(page, "stub-shared-view")).toBe(true);
    for (const testId of CONTROL_IDS) expect(has(page, testId)).toBe(false);
    expect(page.container.querySelector("[inert]")).toBeNull();
  });

  it("takes an open dialog away when the page is drawn for an operator, and leaves nothing inert", async () => {
    page = await mountPage({ locale, context: ADMINISTRATOR });
    await pressChip(page);
    expect(has(page, "staff-preset-from-kitchen-dialog")).toBe(true);

    page.rerenderAs(OPERATOR);
    await settle();

    expect(has(page, "staff-preset-from-kitchen-dialog")).toBe(false);
    expect(page.container.querySelector("[inert]")).toBeNull();
    expect(presetRequestsOf(server)).toEqual([]);
  });

  it("offers the control when the same page is drawn for an administrator after an operator", async () => {
    page = await mountPage({ locale, context: OPERATOR });

    page.rerenderAs(ADMINISTRATOR);
    await settle();

    expect(elementOf(page, "staff-save-as-preset").textContent).toBe(
      words.open,
    );
  });
});

describe.each(LOCALES)("where the preset control is drawn in %s", (locale) => {
  it("draws the control nowhere, and nothing stray into the page, when the scene has no screen", async () => {
    sceneShape.hasMain = false;

    page = await mountPage({ locale, context: ADMINISTRATOR });

    expect(has(page, "stub-no-main")).toBe(true);
    for (const testId of CONTROL_IDS) expect(has(page, testId)).toBe(false);
    expect(
      document.body.querySelector('[data-testid="staff-save-as-preset"]'),
    ).toBeNull();
  });

  it("draws the control into the new screen when the page is drawn again after the screen was replaced", async () => {
    page = await mountPage({ locale, context: ADMINISTRATOR });
    const firstScreen = elementOf(page, "staff-save-as-preset").closest("main");

    act(() => {
      sceneShape.replaceMain();
    });
    page.rerenderAs(ADMINISTRATOR);
    await settle();

    const chip = elementOf(page, "staff-save-as-preset");
    expect(chip.closest("main")).toBe(elementOf(page, "stub-shared-view"));
    expect(chip.closest("main")).not.toBe(firstScreen);
    expect(chip.isConnected).toBe(true);
  });

  it("keeps the control in the screen that is on the page when the scene replaces its screen on its own", async () => {
    page = await mountPage({ locale, context: ADMINISTRATOR });

    act(() => {
      sceneShape.replaceMain();
    });
    await settle();

    const screen = elementOf(page, "stub-shared-view");
    const chip = elementOf(page, "staff-save-as-preset");
    expect(chip.closest("main")).toBe(screen);
    expect(screen.isConnected).toBe(true);
  });

  it("opens the dialog inside the screen that is on the page, inert background and all, after the screen was replaced", async () => {
    page = await mountPage({ locale, context: ADMINISTRATOR });
    act(() => {
      sceneShape.replaceMain();
    });
    await settle();

    await pressChip(page);

    const host = elementOf(page, "staff-preset-from-kitchen-host");
    expect(host.closest("main")).toBe(elementOf(page, "stub-shared-view"));
    expect(elementOf(page, "stub-scene").closest("[inert]")).not.toBeNull();
    expect(host.closest("[inert]")).toBeNull();
  });
});
