// @vitest-environment happy-dom
//
// The editor's update chrome in the browser: the hint draws it, and `presetToUpdate` decides only the button.
// Asserted by test id.
import {
  KITCHEN_L_DESIGN,
  type Design,
  type DesignId,
} from "@lemnaria/configurator-domain";
import { NextIntlClientProvider } from "next-intl";
import { RouterContext } from "next/dist/shared/lib/router-context.shared-runtime";
import type { NextRouter } from "next/router";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  PresetUpdateCandidateProvider,
  usePresetAuthoring,
} from "@/preset/preset-authoring-store";

import roMessages from "../../src/messages/ro.json";
import {
  QUOTE_CHROME_TEST_IDS as QUOTE_BAND_TEST_IDS,
  UPDATE_CHROME_TEST_IDS,
} from "../support/update-chrome-test-ids";
import ruMessages from "../../src/messages/ru.json";
import { presetTargetFor } from "../support/design-page-first-frame";

const DESIGN_ID = "design-under-update" as DesignId;
const TARGET = presetTargetFor("preset-under-update", 5);

const store = vi.hoisted(() => ({
  design: undefined as Design | undefined,
  designId: "design-under-update",
}));

vi.mock("@/store/configurator-store", () => ({
  useConfiguratorStore: (selector: (state: unknown) => unknown) =>
    selector({
      design: store.design,
      designId: store.designId,
      canWrite: true,
    }),
}));
vi.mock("@/app/configurator/configure/use-top-bar-fit", () => ({
  useTopBarFit: () => ({
    spacingMetrics: {},
    isWordmarkDrawn: true,
    pill: { settings: [] },
    visibleCount: 0,
    settingsTrackRef: { current: null },
    wordmarkProbeRef: { current: null },
    onPillMeasured: () => undefined,
  }),
}));
vi.mock("@/settings/global-settings-model", () => ({
  widestCounterFor: () => 0,
}));
vi.mock("@/scene/camera-preset-store", () => ({
  useCameraPreset: (selector: (state: unknown) => unknown) =>
    selector({ presetId: "overview", standAt: () => undefined }),
}));
vi.mock("@/panel/use-panel-view", () => ({
  usePanelView: () => ({ kind: "closed" }),
}));
vi.mock("@/app/configurator/configure/locale-menu", () => ({
  LocaleMenu: () => null,
}));
// happy-dom has no WebGL, which would swap in the fallback screen; the canvas is not under test.
vi.mock("@/scene/webgl-support", () => ({
  useWebGLSupport: () => "supported",
}));
vi.mock("@/scene/kitchen-canvas", () => ({ default: () => null }));
vi.mock("@/panel/editor-panel", () => ({ EditorPanel: () => null }));
vi.mock("@/price/price-bar", () => ({ PriceBar: () => null }));
vi.mock("@/price/price-breakdown", () => ({ PriceBreakdown: () => null }));
// A stand-in that names itself, so its absence can be asserted by test id.
vi.mock("@/price/flagged-total-warning", async () => {
  const { createElement } = await import("react");
  return {
    FlaggedTotalWarning: () =>
      createElement("span", { "data-testid": "flagged-total-warning" }),
  };
});
vi.mock("@/scene/overflow-warning", () => ({ OverflowWarning: () => null }));
vi.mock("@/settings/global-settings", () => ({ GlobalSettings: () => null }));
vi.mock("@/settings/settings-pill-measurement", () => ({
  SettingsPillMeasurement: () => null,
}));
vi.mock("@/app/configurator/configure/selection-debug", () => ({
  SelectionDebug: () => null,
}));

const { ConfigureScreen } = await import(
  "@/app/configurator/configure/configure-screen"
);

const QUOTE_CHROME_TEST_IDS = [
  ...QUOTE_BAND_TEST_IDS,
  "flagged-total-warning",
] as const;

// Only what a `Link` press calls. `next/link` resolves to its pages-router build under vitest, which asks this context.
const ROUTER_THAT_TAKES_PRESSES_OVER = {
  push: () => Promise.resolve(true),
  replace: () => Promise.resolve(true),
  prefetch: () => Promise.resolve(),
} as unknown as NextRouter;

let container: HTMLDivElement;
let root: Root;

function render(isCandidate: boolean, locale: "ro" | "ru" = "ro"): void {
  const messages = (
    locale === "ro" ? roMessages : ruMessages
  ) as typeof roMessages;
  act(() => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale,
        messages,
        timeZone: "Europe/Chisinau",
        // Without a router in context `Link` leaves presses alone, which would blind the full-page test to a `Link`.
        children: createElement(RouterContext.Provider, {
          value: ROUTER_THAT_TAKES_PRESSES_OVER,
          children: createElement(PresetUpdateCandidateProvider, {
            value: isCandidate,
            children: createElement(ConfigureScreen),
          }),
        }),
      }),
    );
  });
}

function answer(presetToUpdate: typeof TARGET | null): void {
  act(() => {
    usePresetAuthoring.getState().record({
      designId: DESIGN_ID,
      canAuthorPresets: true,
      presetToUpdate,
    });
  });
}

function isDrawn(testId: string): boolean {
  return container.querySelector(`[data-testid="${testId}"]`) !== null;
}

function expectUpdateChrome(): void {
  for (const testId of QUOTE_CHROME_TEST_IDS)
    expect(isDrawn(testId)).toBe(false);
  for (const testId of UPDATE_CHROME_TEST_IDS)
    expect(isDrawn(testId)).toBe(true);
}

function expectQuoteChrome(): void {
  for (const testId of QUOTE_CHROME_TEST_IDS)
    expect(isDrawn(testId)).toBe(true);
  for (const testId of UPDATE_CHROME_TEST_IDS)
    expect(isDrawn(testId)).toBe(false);
}

function buttonLabel(): string | undefined {
  return (
    container.querySelector('[data-testid="save-as-preset"]')?.textContent ??
    undefined
  );
}

beforeEach(() => {
  // The price notice's `GET` is not under test, so it never answers.
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
  usePresetAuthoring.setState(usePresetAuthoring.getInitialState());
  store.design = KITCHEN_L_DESIGN;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  vi.unstubAllGlobals();
});

describe("the update chrome follows the binding, and the button follows the target", () => {
  it("is drawn from the hint alone, before the server has answered", () => {
    render(true);

    expectUpdateChrome();
  });

  it("stays when presetToUpdate names the target, and the button then updates", () => {
    render(true);

    answer(TARGET);

    expectUpdateChrome();
    expect(buttonLabel()).toBe(roMessages.presetUpdate.open);
  });

  it("stays when the answer is no target (a room that differs, no write token), and the button falls back to the save label", () => {
    render(true);

    answer(null);

    expectUpdateChrome();
    expect(buttonLabel()).toBe(roMessages.presetSave.open);
  });

  it("stops waiting when the read failed and recorded no control: the button is not drawn, and the chrome stays", () => {
    render(true);

    act(() => {
      usePresetAuthoring.getState().record({
        designId: DESIGN_ID,
        canAuthorPresets: false,
        presetToUpdate: null,
      });
    });

    expectUpdateChrome();
    expect(isDrawn("save-as-preset")).toBe(false);
  });

  it("is drawn for a target the hint did not announce", () => {
    render(false);
    expectQuoteChrome();

    answer(TARGET);

    expectUpdateChrome();
  });

  it("is never drawn for a design nothing hinted and nothing answered for", () => {
    render(false);
    answer(null);

    expectQuoteChrome();
  });

  it("takes no target from an answer that was given for another design", () => {
    render(false);

    act(() => {
      usePresetAuthoring.getState().record({
        designId: "another-design" as DesignId,
        canAuthorPresets: true,
        presetToUpdate: TARGET,
      });
    });

    expectQuoteChrome();
  });
});

describe("‹ Presete", () => {
  it.each([
    ["ro", "/ro/staff/presets"],
    ["ru", "/ru/staff/presets"],
  ] as const)("is a plain anchor to %s's presets screen", (locale, path) => {
    render(true, locale);

    const link = container.querySelector('[data-testid="presets-back"]');

    expect(link?.tagName).toBe("A");
    expect(link?.getAttribute("href")).toBe(path);
    expect(link?.textContent).toBe(
      `‹${(locale === "ro" ? roMessages : ruMessages).presetUpdate.presetsBack}`,
    );
  });

  it("is a full-page link: the press is left to the browser, not taken over by the app's router", () => {
    render(true);
    const link = container.querySelector('[data-testid="presets-back"]');
    // Read once every handler on the way up has run, then cancelled so that happy-dom does not follow the link.
    let wasPreventedByTheApp = true;
    document.addEventListener(
      "click",
      (event) => {
        wasPreventedByTheApp = event.defaultPrevented;
        event.preventDefault();
      },
      { once: true },
    );

    act(() => {
      link?.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      );
    });

    expect(wasPreventedByTheApp).toBe(false);
  });
});
