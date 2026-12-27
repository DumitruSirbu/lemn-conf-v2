// A press of *Aplică* whose committed result would add a cabinet type the page's list locks is refused by the store's guard
// like any other command, and the press says so: it is not reported as committed, the design is as it was, and the sheet
// is told which setting it kept the customer on and why.
import {
  buildKitchenLBodyCatalog,
  KITCHEN_L_DESIGN,
  type CommandSuccess,
} from "@lemnaria/configurator-domain";
import { describe, expect, it, vi } from "vitest";

const heldBack = vi.hoisted(() => ({
  ready: undefined as unknown,
}));

vi.mock("../../src/store/whole-kitchen-apply", () => ({
  preflightWholeKitchenSettings: () => heldBack.ready,
}));

import { createConfiguratorStore } from "../../src/store/configurator-store";
import { createFakeProbeFactory } from "../support/fake-body-probe";
import {
  PREMIUM_TYPE_ID,
  kitchenHoldingPremium,
} from "../support/premium-candidates";

const OCCURRED_AT = "2026-12-27T12:00:00.000Z";
const NO_SETTINGS_REQUEST = {
  availableMaterialTierIds: [],
  availableHardwareTierIds: [],
};

function createStore() {
  const onDesignChanged = vi.fn();
  const store = createConfiguratorStore({
    design: KITCHEN_L_DESIGN,
    catalogAt: buildKitchenLBodyCatalog,
    now: () => OCCURRED_AT,
    probeAt: createFakeProbeFactory(),
    onDesignChanged,
  });
  return { store, onDesignChanged };
}

function aReadyPressThatAddsThePremiumType(): void {
  const result: CommandSuccess = {
    ok: true,
    design: kitchenHoldingPremium(),
    effect: { kind: "none" } as unknown as CommandSuccess["effect"],
  };
  heldBack.ready = { outcome: "ready", result, setting: "cabinetDepth" };
}

describe("a whole-kitchen press the lock guard refuses", () => {
  it("reports that it did not commit, names the setting and the reason, and leaves the design and the save alone", () => {
    aReadyPressThatAddsThePremiumType();
    const { store, onDesignChanged } = createStore();
    store.getState().applyCabinetLocks([PREMIUM_TYPE_ID]);
    const designBefore = store.getState().design;

    const outcome = store
      .getState()
      .applyWholeKitchenSettings(NO_SETTINGS_REQUEST);

    expect(outcome).toMatchObject({
      committed: false,
      setting: "cabinetDepth",
      reason: { code: "CABINET_TYPE_LOCKED" },
    });
    expect(store.getState().design).toBe(designBefore);
    expect(onDesignChanged).not.toHaveBeenCalled();
  });

  it("still commits the same press when nothing is locked", () => {
    aReadyPressThatAddsThePremiumType();
    const { store, onDesignChanged } = createStore();

    const outcome = store
      .getState()
      .applyWholeKitchenSettings(NO_SETTINGS_REQUEST);

    expect(outcome).toEqual({ committed: true });
    expect(onDesignChanged).toHaveBeenCalledTimes(1);
  });
});
