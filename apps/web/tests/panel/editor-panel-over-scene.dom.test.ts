// @vitest-environment happy-dom
//
// The editor panel draws over the scene on the phone (the sheet over its lower part), so it carries the marker the
// selected cabinet's width label stays clear of. It is the panel's own `<aside>`, which stands beside the scene's cell.
import { KITCHEN_L_DESIGN, type DesignId } from "@lemnaria/configurator-domain";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/i18n/use-content", async () => {
  const { ro } = await import("../support/romanian-content");
  return { useContent: () => ro };
});

import { EditorPanel } from "@/panel/editor-panel";
import { usePanelView } from "@/panel/use-panel-view";
import { useConfiguratorStore } from "@/store/configurator-store";

import { createFakeProbeFactory } from "../support/fake-body-probe";

let container: HTMLDivElement;
let root: Root;

function PanelAsTheScreenMountsIt() {
  return createElement(EditorPanel, { view: usePanelView() });
}

function mountWithSelection(isSelected: boolean): void {
  useConfiguratorStore.getState().hydrate({
    design: KITCHEN_L_DESIGN,
    designId: "panel-over-scene" as DesignId,
    revision: "1",
    canWrite: true,
  });
  useConfiguratorStore.getState().attachBodyProbe(createFakeProbeFactory());
  if (isSelected)
    useConfiguratorStore.getState().select({ kind: "placement", id: "p0" });
  act(() => {
    root.render(createElement(PanelAsTheScreenMountsIt));
  });
}

beforeEach(() => {
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  useConfiguratorStore.getState().detachBodyProbe();
  useConfiguratorStore.getState().deselect();
  vi.unstubAllGlobals();
});

describe("the editor panel", () => {
  it("is marked as chrome drawing over the scene", () => {
    mountWithSelection(true);

    const panel = container.querySelector('[data-testid="editor-panel"]');

    expect(panel?.getAttribute("data-over-scene")).toBe("true");
  });

  it("draws nothing, and so no marker, with nothing selected", () => {
    mountWithSelection(false);

    expect(container.querySelector("[data-over-scene]")).toBeNull();
  });
});
