// @vitest-environment happy-dom
//
// The editor's server frame and its hydrated frame, through the real `HydrateAndConfigure` and `ConfigureScreen`.
// The hydrated frame must be the markup the server sent.
import { KITCHEN_L_DESIGN, type DesignId } from "@lemnaria/configurator-domain";
import { NextIntlClientProvider } from "next-intl";
import { RouterContext } from "next/dist/shared/lib/router-context.shared-runtime";
import type { NextRouter } from "next/router";
import { act, createElement, type ReactElement } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/configurator/configure/use-top-bar-fit", () => ({
  useTopBarFit: () => ({
    spacingMetrics: {},
    isWordmarkDrawn: true,
    pill: { settings: [] },
    visibleCount: 0,
    settingsTrackRef: { current: null },
    wordmarkProbeRef: { current: null },
    titleProbeRef: { current: null },
    accountProbeRefs: {},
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
vi.mock("@/account/session/account-control", () => ({
  AccountControl: () => null,
  AccountFormProbes: () => null,
}));
vi.mock("@/scene/webgl-support", () => ({
  useWebGLSupport: () => "supported",
}));
vi.mock("@/scene/kitchen-canvas", () => ({ default: () => null }));
vi.mock("@/panel/editor-panel", () => ({ EditorPanel: () => null }));
vi.mock("@/price/price-bar", () => ({ PriceBar: () => null }));
vi.mock("@/price/price-breakdown", () => ({ PriceBreakdown: () => null }));
vi.mock("@/price/flagged-total-warning", () => ({
  FlaggedTotalWarning: () => null,
}));
vi.mock("@/scene/overflow-warning", () => ({ OverflowWarning: () => null }));
vi.mock("@/settings/global-settings", () => ({ GlobalSettings: () => null }));
vi.mock("@/settings/settings-pill-measurement", () => ({
  SettingsPillMeasurement: () => null,
}));
vi.mock("@/app/configurator/configure/selection-debug", () => ({
  SelectionDebug: () => null,
}));

import { HydrateAndConfigure } from "@/app/d/[id]/hydrate-and-configure";
import { usePresetAuthoring } from "@/preset/preset-authoring-store";
import { useConfiguratorStore } from "@/store/configurator-store";

import roMessages from "../../src/messages/ro.json";
import {
  QUOTE_CHROME_TEST_IDS,
  UPDATE_CHROME_TEST_IDS,
} from "../support/update-chrome-test-ids";
import { presetTargetFor } from "../support/design-page-first-frame";

const DESIGN_ID = "design-under-update" as DesignId;
const TARGET = presetTargetFor("preset-under-update", 5);

const ROUTER = {
  push: () => Promise.resolve(true),
  replace: () => Promise.resolve(true),
  prefetch: () => Promise.resolve(),
} as unknown as NextRouter;

let container: HTMLDivElement;
let root: Root | undefined;
let consoleError: ReturnType<typeof vi.spyOn>;
let recoverableErrors: unknown[];
let reads: ((answer: unknown) => void)[];

function pageOf(isCandidate: boolean): ReactElement {
  return createElement(NextIntlClientProvider, {
    locale: "ro",
    messages: roMessages,
    timeZone: "Europe/Chisinau",
    children: createElement(RouterContext.Provider, {
      value: ROUTER,
      children: createElement(HydrateAndConfigure, {
        design: KITCHEN_L_DESIGN,
        designId: DESIGN_ID,
        revision: "1",
        presetUpdateCandidate: isCandidate,
      }),
    }),
  });
}

/** The server's render: `window` is undefined, as in Node, so no store is written (ADR 0133 decision 4). */
function serverFrameOf(isCandidate: boolean): string {
  const browserWindow: unknown = globalThis.window;
  vi.stubGlobal("window", undefined);
  try {
    return renderToString(pageOf(isCandidate));
  } finally {
    vi.stubGlobal("window", browserWindow);
  }
}

async function hydrate(isCandidate: boolean): Promise<void> {
  await act(async () => {
    root = hydrateRoot(container, pageOf(isCandidate), {
      onRecoverableError: (error) => recoverableErrors.push(error),
    });
    await Promise.resolve();
  });
}

/** The canvas's loading line belongs to `next/dynamic`'s own timing, which the test's stand-in canvas does not share. */
function withoutLoadingLine(markup: string): string {
  return markup.replace(/<div class="_loading_[^"]*">[^<]*<\/div>/g, "");
}

/** The server writes a void element as `<img />`, the DOM serialises it as `<img>`: the room card's thumbnail is the
 *  first void element on this screen, so the server's markup is read back through the DOM before it is compared. */
function asTheDomSerialisesIt(markup: string): string {
  return frameFrom(markup).innerHTML;
}

function isDrawn(testId: string, within: ParentNode = container): boolean {
  return within.querySelector(`[data-testid="${testId}"]`) !== null;
}

function frameFrom(markup: string): HTMLElement {
  const frame = document.createElement("div");
  frame.innerHTML = markup;
  return frame;
}

beforeEach(() => {
  useConfiguratorStore.setState(useConfiguratorStore.getInitialState());
  usePresetAuthoring.setState(usePresetAuthoring.getInitialState());
  reads = [];
  vi.stubGlobal(
    "fetch",
    () =>
      new Promise<Response>((resolve) => {
        reads.push((answer) => {
          resolve(Response.json(answer));
        });
      }),
  );
  container = document.createElement("div");
  document.body.append(container);
  consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
  recoverableErrors = [];
});

afterEach(() => {
  if (root !== undefined) {
    const mounted = root;
    act(() => {
      mounted.unmount();
    });
  }
  root = undefined;
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a bound working copy's first frame, on the server and as hydrated", () => {
  it("is the same markup before and after hydration, with no mismatch, and draws update chrome in both", async () => {
    const serverMarkup = serverFrameOf(true);
    const serverFrame = frameFrom(serverMarkup);
    for (const testId of QUOTE_CHROME_TEST_IDS) {
      expect(isDrawn(testId, serverFrame)).toBe(false);
    }
    for (const testId of UPDATE_CHROME_TEST_IDS) {
      expect(isDrawn(testId, serverFrame)).toBe(true);
    }
    container.innerHTML = serverMarkup;

    await hydrate(true);

    expect(withoutLoadingLine(container.innerHTML)).toBe(
      withoutLoadingLine(asTheDomSerialisesIt(serverMarkup)),
    );
    expect(recoverableErrors).toEqual([]);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("draws the update button pending in both frames, and live only once the server names the target", async () => {
    const serverMarkup = serverFrameOf(true);
    container.innerHTML = serverMarkup;
    await hydrate(true);

    const pending = container.querySelector('[data-testid="save-as-preset"]');
    expect(pending?.textContent).toBe(roMessages.presetUpdate.open);
    expect(pending?.getAttribute("aria-disabled")).toBe("true");

    await act(async () => {
      for (const answer of reads) {
        answer({
          id: DESIGN_ID,
          design: KITCHEN_L_DESIGN,
          revision: "1",
          canWrite: true,
          canAuthorPresets: true,
          presetToUpdate: TARGET,
        });
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    const live = container.querySelector('[data-testid="save-as-preset"]');
    expect(live?.textContent).toBe(roMessages.presetUpdate.open);
    expect(live?.getAttribute("aria-disabled")).toBeNull();
    for (const testId of QUOTE_CHROME_TEST_IDS) {
      expect(isDrawn(testId)).toBe(false);
    }
  });
});

describe("a design nobody hinted about, on the server and as hydrated", () => {
  it("is the same markup before and after hydration, with the quote chrome and no update chrome and no button", async () => {
    const serverMarkup = serverFrameOf(false);
    const serverFrame = frameFrom(serverMarkup);
    for (const testId of QUOTE_CHROME_TEST_IDS) {
      expect(isDrawn(testId, serverFrame)).toBe(true);
    }
    for (const testId of [...UPDATE_CHROME_TEST_IDS, "save-as-preset"]) {
      expect(isDrawn(testId, serverFrame)).toBe(false);
    }
    container.innerHTML = serverMarkup;

    await hydrate(false);

    expect(withoutLoadingLine(container.innerHTML)).toBe(
      withoutLoadingLine(asTheDomSerialisesIt(serverMarkup)),
    );
    expect(recoverableErrors).toEqual([]);
    expect(consoleError).not.toHaveBeenCalled();
  });
});
