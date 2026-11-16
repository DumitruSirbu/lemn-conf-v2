// @vitest-environment happy-dom
//
// While a preset is updated the price notice, its sheet and the Step 1 Back question are off, as in the share view.
// The editor is mounted over a recording `fetch`, so 'asks nothing' is observed.
import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import { NextIntlClientProvider } from "next-intl";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const guardCalls = vi.hoisted(
  () => [] as { isOwner: boolean; isLinkQuestionOpen: boolean }[],
);

vi.mock("@/scene/webgl-support", () => ({
  useWebGLSupport: () => "supported",
}));
vi.mock("@/scene/kitchen-canvas", () => ({ default: () => null }));
vi.mock("@/panel/editor-panel", () => ({ EditorPanel: () => null }));
vi.mock("@/price/price-breakdown", () => ({ PriceBreakdown: () => null }));
vi.mock("@/settings/global-settings", () => ({ GlobalSettings: () => null }));
vi.mock("@/app/configurator/configure/selection-debug", () => ({
  SelectionDebug: () => null,
}));
vi.mock("@/panel/use-panel-view", () => ({
  usePanelView: () => ({ kind: "closed" }),
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  usePathname: () => "/ro/d/abcdefghijklmnopqrstu",
}));
vi.mock("@/app/configurator/configure/use-back-guard", async (original) => {
  const actual =
    await original<
      typeof import("@/app/configurator/configure/use-back-guard")
    >();
  return {
    ...actual,
    useBackGuard: (arguments_: Parameters<typeof actual.useBackGuard>[0]) => {
      guardCalls.push(arguments_);
      return actual.useBackGuard(arguments_);
    },
  };
});

import { ConfigureScreen } from "@/app/configurator/configure/configure-screen";
import { PresetUpdateCandidateProvider } from "@/preset/preset-authoring-store";
import { useCameraPreset } from "@/scene/camera-preset-store";
import { useConfiguratorStore } from "@/store/configurator-store";

import roMessages from "../../src/messages/ro.json";
import {
  SAMPLE_PRICE_ROOT,
  underSamplePriceBook,
} from "../support/sample-price-root";

const DESIGN_ID = "abcdefghijklmnopqrstu";
const SENT_NOTE = "sent-kitchen-note";
const PRICE_NOTICE = "price-notice";

let container: HTMLDivElement;
let root: Root;
let requests: string[];

function answerPriceNotice(): void {
  vi.stubGlobal(
    "fetch",
    vi.fn((address: string) => {
      requests.push(address);
      return Promise.resolve(
        new Response(
          JSON.stringify({
            kind: "active-version",
            isSent: true,
            current: {
              versionId: SAMPLE_PRICE_ROOT.versionId,
              availabilityRevision: SAMPLE_PRICE_ROOT.availability.revision,
            },
            pricesChanged: true,
            replacementsRequired: [],
            removedAccessories: [],
          }),
          { status: 200 },
        ),
      );
    }),
  );
}

async function settle(): Promise<void> {
  await act(async () => {
    for (let turn = 0; turn < 5; turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  });
}

async function mountEditor(isCandidate: boolean): Promise<void> {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root.render(
      underSamplePriceBook(
        createElement(NextIntlClientProvider, {
          locale: "ro",
          messages: roMessages,
          timeZone: "Europe/Chisinau",
          children: createElement(PresetUpdateCandidateProvider, {
            value: isCandidate,
            children: createElement(ConfigureScreen),
          }),
        }),
      ),
    );
  });
  await settle();
}

/** The price notice is the one reader of `GET /api/designs/{id}` here. */
function designRequests(): string[] {
  return requests.filter((address) => address.startsWith("/api/designs/"));
}

function isDrawn(testId: string): boolean {
  return container.querySelector(`[data-testid="${testId}"]`) !== null;
}

beforeEach(() => {
  requests = [];
  guardCalls.length = 0;
  answerPriceNotice();
  useCameraPreset.setState({ presetId: "overview" });
  useConfiguratorStore.getState().hydrate({
    design: KITCHEN_L_DESIGN,
    designId: DESIGN_ID,
    revision: "1",
    canWrite: true,
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("the editor of a preset's working copy", () => {
  it("asks for no price notice, so no sent-kitchen note, no changed-prices banner and no replacement sheet can open", async () => {
    await mountEditor(true);

    expect(designRequests()).toEqual([]);
    expect(isDrawn(SENT_NOTE)).toBe(false);
    expect(isDrawn(PRICE_NOTICE)).toBe(false);
  });

  it("is not asked the browser Back question of Step 1", async () => {
    await mountEditor(true);

    expect(guardCalls.length).toBeGreaterThan(0);
    expect(guardCalls.every((call) => !call.isOwner)).toBe(true);
  });
});

describe("the same editor for a design that is not a working copy", () => {
  it("still asks, and still draws the note and the banner", async () => {
    await mountEditor(false);

    expect(designRequests().length).toBeGreaterThan(0);
    expect(isDrawn(SENT_NOTE)).toBe(true);
    expect(isDrawn(PRICE_NOTICE)).toBe(true);
  });

  it("still has the browser Back question", async () => {
    await mountEditor(false);

    expect(guardCalls.every((call) => call.isOwner)).toBe(true);
  });
});
