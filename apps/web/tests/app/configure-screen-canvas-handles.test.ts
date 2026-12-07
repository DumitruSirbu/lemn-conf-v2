// Who gets the canvas handles. The share view has no write credential and shows none (the panel's own row is the
// disabled, reasoned one there); the owner's screen draws them. The handles' own behaviour is
// `selection-handles.dom.test.ts`; this pins only where `ConfigureScreen` mounts them. The mocks are the shared-variant
// test's, plus a marker for the handles and a supported WebGL answer (the server render's is "probing", which draws
// no canvas either).
import { KITCHEN_L_DESIGN, type Design } from "@lemnaria/configurator-domain";
import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import roMessages from "../../src/messages/ro.json";

const store = vi.hoisted(() => ({
  design: undefined as Design | undefined,
}));

vi.mock("@/store/configurator-store", () => ({
  useConfiguratorStore: (selector: (state: unknown) => unknown) =>
    selector({ design: store.design }),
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
vi.mock("@/panel/editor-panel", () => ({ EditorPanel: () => null }));
vi.mock("@/price/price-bar", () => ({ PriceBar: () => null }));
vi.mock("@/price/price-breakdown", () => ({ PriceBreakdown: () => null }));
vi.mock("@/price/flagged-total-warning", () => ({
  FlaggedTotalWarning: () => null,
}));
vi.mock("@/scene/overflow-warning", () => ({ OverflowWarning: () => null }));
vi.mock("@/scene/webgl-support", () => ({
  useWebGLSupport: () => "supported",
}));
vi.mock("@/scene/selection-handles", () => ({
  SelectionHandles: () =>
    createElement("div", { "data-testid": "canvas-handles" }),
}));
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

function markupFor(variant?: "shared"): string {
  store.design = KITCHEN_L_DESIGN;
  return renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      children: createElement(
        ConfigureScreen,
        variant ? { variant } : undefined,
      ),
      locale: "ro",
      messages: roMessages,
      timeZone: "Europe/Chisinau",
    }),
  );
}

describe("the canvas handles on the configure screen", () => {
  it("are drawn for the owner", () => {
    expect(markupFor()).toContain('data-testid="canvas-handles"');
  });

  it("are not drawn in the share view", () => {
    expect(markupFor("shared")).not.toContain('data-testid="canvas-handles"');
  });
});
