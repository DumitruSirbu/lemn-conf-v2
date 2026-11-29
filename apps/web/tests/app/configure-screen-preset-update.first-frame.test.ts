// The editor's first server frame for a preset's working copy: the hint alone draws the update chrome.
// Quote chrome is asserted absent by test id.
import { KITCHEN_L_DESIGN, type Design } from "@lemnaria/configurator-domain";
import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { PresetUpdateCandidateProvider } from "@/preset/preset-authoring-store";

import roMessages from "../../src/messages/ro.json";
import {
  QUOTE_CHROME_TEST_IDS as QUOTE_BAND_TEST_IDS,
  UPDATE_CHROME_TEST_IDS,
} from "../support/update-chrome-test-ids";

const store = vi.hoisted(() => ({
  design: undefined as Design | undefined,
  designId: "design-under-update",
}));

vi.mock("@/store/configurator-store", () => ({
  useConfiguratorStore: (selector: (state: unknown) => unknown) =>
    selector({ design: store.design, designId: store.designId }),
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

function firstFrame(
  isCandidate: boolean,
  variant: "owner" | "shared" = "owner",
): string {
  store.design = KITCHEN_L_DESIGN;
  return renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale: "ro",
      messages: roMessages,
      timeZone: "Europe/Chisinau",
      children: createElement(PresetUpdateCandidateProvider, {
        value: isCandidate,
        children: createElement(ConfigureScreen, { variant }),
      }),
    }),
  );
}

function hasTestId(markup: string, testId: string): boolean {
  return markup.includes(`data-testid="${testId}"`);
}

describe("the editor's first server frame for a candidate", () => {
  it.each(QUOTE_CHROME_TEST_IDS)("draws no %s", (testId) => {
    expect(hasTestId(firstFrame(true), testId)).toBe(false);
  });

  it.each(UPDATE_CHROME_TEST_IDS)("draws %s", (testId) => {
    expect(hasTestId(firstFrame(true), testId)).toBe(true);
  });

  it("draws the button labelled as an update and not yet pressable", () => {
    const button = /<button[^>]*data-testid="save-as-preset"[^>]*>[^<]*/.exec(
      firstFrame(true),
    )?.[0];

    expect(button).toContain('aria-disabled="true"');
    expect(button).toContain(roMessages.presetUpdate.open);
    expect(button).not.toContain(roMessages.presetSave.open);
  });
});

describe("the editor's first server frame for anyone else", () => {
  it.each(QUOTE_CHROME_TEST_IDS)("keeps %s", (testId) => {
    expect(hasTestId(firstFrame(false), testId)).toBe(true);
  });

  it.each(UPDATE_CHROME_TEST_IDS)("draws no %s", (testId) => {
    expect(hasTestId(firstFrame(false), testId)).toBe(false);
  });

  it("draws no button, as before", () => {
    expect(hasTestId(firstFrame(false), "save-as-preset")).toBe(false);
  });
});

describe("the share view", () => {
  it("never takes the update chrome, whatever the hint says", () => {
    const markup = firstFrame(true, "shared");

    for (const testId of UPDATE_CHROME_TEST_IDS) {
      expect(hasTestId(markup, testId)).toBe(false);
    }
    expect(hasTestId(markup, "price-row")).toBe(true);
  });
});
