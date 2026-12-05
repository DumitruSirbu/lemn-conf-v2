// @vitest-environment happy-dom
//
// The hook that hands the panel what the *Poziție* row may offer: the engine's answer for the selection, and nothing
// at all until the scene has attached the probe, as for the width chips (`use-panel-view.ts`).
import { KITCHEN_L_DESIGN, type DesignId } from "@lemnaria/configurator-domain";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useSelectionPositionActions } from "@/panel/use-panel-view";
import { useConfiguratorStore } from "@/store/configurator-store";

import { createFakeProbeFactory } from "../support/fake-body-probe";
import { renderHook } from "../support/render-hook";

/** `p10` stands beside the strip `p8` and `p15` leave empty, so it is offered an extension once they are gone. */
const BESIDE_THE_EMPTY_STRIP = "p10";

function openTheKitchenWithTheStripCleared(): void {
  const store = useConfiguratorStore.getState();
  store.hydrate({
    design: KITCHEN_L_DESIGN,
    designId: "position-actions-hook" as DesignId,
    revision: "1",
    canWrite: true,
  });
  store.attachBodyProbe(createFakeProbeFactory());
  for (const id of ["p8", "p15"]) {
    useConfiguratorStore.getState().select({ kind: "placement", id });
    useConfiguratorStore.getState().remove();
  }
  useConfiguratorStore
    .getState()
    .select({ kind: "placement", id: BESIDE_THE_EMPTY_STRIP });
}

beforeEach(() => {
  // A command is a save, and this store's save is a real request: held open, never answered.
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
});

afterEach(() => {
  useConfiguratorStore.getState().detachBodyProbe();
  useConfiguratorStore.getState().deselect();
});

describe("the position actions the panel is handed", () => {
  it("offers a move verdict per domain side and the extension beside the empty strip, once a probe is attached", () => {
    openTheKitchenWithTheStripCleared();

    const hook = renderHook(useSelectionPositionActions);

    expect(hook.result.current?.move.lower.status).toBeDefined();
    expect(hook.result.current?.move.higher.status).toBeDefined();
    expect(hook.result.current?.extend?.lower).toMatchObject({
      fundFrom: "left",
      toMm: 800,
    });
    hook.unmount();
  });

  it("offers nothing without a probe, though a move could be judged without one", () => {
    openTheKitchenWithTheStripCleared();
    act(() => {
      useConfiguratorStore.getState().detachBodyProbe();
    });

    const hook = renderHook(useSelectionPositionActions);

    expect(hook.result.current).toBeUndefined();
    hook.unmount();
  });

  it("offers nothing with no selection", () => {
    openTheKitchenWithTheStripCleared();
    act(() => {
      useConfiguratorStore.getState().deselect();
    });

    const hook = renderHook(useSelectionPositionActions);

    expect(hook.result.current).toBeUndefined();
    hook.unmount();
  });

  it("starts offering when the scene attaches its probe", () => {
    openTheKitchenWithTheStripCleared();
    act(() => {
      useConfiguratorStore.getState().detachBodyProbe();
    });
    const hook = renderHook(useSelectionPositionActions);
    expect(hook.result.current).toBeUndefined();

    act(() => {
      useConfiguratorStore.getState().attachBodyProbe(createFakeProbeFactory());
    });

    expect(hook.result.current?.extend?.lower).toBeDefined();
    hook.unmount();
  });
});
