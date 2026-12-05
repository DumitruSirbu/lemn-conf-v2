// @vitest-environment happy-dom
//
// The *Poziție* answer through a live store: it is recomputed after each action (an extension spent is no longer
// offered, the selection stays on the body), every lease it takes is released before the memo returns, and it asks the
// engine the very question the store's own tap asks, so what the row shows is what the tap does.
import {
  KITCHEN_L_DESIGN,
  positionActionsFor,
  type DesignId,
} from "@lemnaria/configurator-domain";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useSelectionPositionActions } from "@/panel/use-panel-view";
import { useConfiguratorStore } from "@/store/configurator-store";

import {
  createFakeProbeFactory,
  createLeaseLedger,
} from "../support/fake-body-probe";
import { renderHook } from "../support/render-hook";

const BESIDE_THE_EMPTY_STRIP = "p10";

function openTheKitchenWithTheStripCleared(
  ledger?: ReturnType<typeof createLeaseLedger>,
): void {
  const store = useConfiguratorStore.getState();
  store.hydrate({
    design: KITCHEN_L_DESIGN,
    designId: "position-actions-after-an-action" as DesignId,
    revision: "1",
    canWrite: true,
  });
  store.attachBodyProbe(createFakeProbeFactory(ledger));
  for (const id of ["p8", "p15"]) {
    useConfiguratorStore.getState().select({ kind: "placement", id });
    useConfiguratorStore.getState().remove();
  }
  useConfiguratorStore
    .getState()
    .select({ kind: "placement", id: BESIDE_THE_EMPTY_STRIP });
}

beforeEach(() => {
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
});

afterEach(() => {
  useConfiguratorStore.getState().detachBodyProbe();
  useConfiguratorStore.getState().deselect();
});

describe("the position actions the panel is handed, across an action", () => {
  it("stops offering the extension the tap spent, and keeps answering for the same body", () => {
    openTheKitchenWithTheStripCleared();
    const hook = renderHook(useSelectionPositionActions);
    expect(hook.result.current?.extend?.lower).toBeDefined();

    act(() => {
      useConfiguratorStore.getState().extendSelected("lower");
    });

    expect(useConfiguratorStore.getState().selection).toEqual({
      kind: "placement",
      id: BESIDE_THE_EMPTY_STRIP,
    });
    expect(hook.result.current).toBeDefined();
    expect(hook.result.current?.extend?.lower).toBeUndefined();
    hook.unmount();
  });

  it("answers what the engine answers for the store's own slices", () => {
    openTheKitchenWithTheStripCleared();
    const hook = renderHook(useSelectionPositionActions);
    const state = useConfiguratorStore.getState();

    const direct = state.probeAt?.(600).use((probe) =>
      positionActionsFor({
        design: state.design,
        catalog: state.catalog,
        columns: state.recordedColumns,
        target: { kind: "placement", id: BESIDE_THE_EMPTY_STRIP },
        probe,
      }),
    );

    expect(hook.result.current).toEqual(direct);
    hook.unmount();
  });

  it("releases every lease it takes, across a probe attach, a selection and an action", () => {
    const ledger = createLeaseLedger();
    openTheKitchenWithTheStripCleared(ledger);
    const hook = renderHook(useSelectionPositionActions);
    const takenBeforeTheAction = ledger.taken;

    act(() => {
      useConfiguratorStore.getState().extendSelected("lower");
    });

    expect(takenBeforeTheAction).toBeGreaterThan(0);
    expect(ledger.taken).toBeGreaterThan(takenBeforeTheAction);
    expect(ledger.released).toBe(ledger.taken);
    hook.unmount();
  });

  it("offers nothing for a selected opening", () => {
    openTheKitchenWithTheStripCleared();
    const opening = useConfiguratorStore.getState().voids[0];
    if (!opening) throw new Error("the cleared strip left no opening");
    act(() => {
      useConfiguratorStore.getState().select({ kind: "void", id: opening.id });
    });

    const hook = renderHook(useSelectionPositionActions);

    expect(hook.result.current).toBeUndefined();
    hook.unmount();
  });
});
