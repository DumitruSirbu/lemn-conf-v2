// M21 W5 S4: the store holds the page's list of cabinet types the visitor may not add. It is no part of the design, so
// loading a design (the editor's, or the review's and contact's, which hydrate this same store) never erases it.
import {
  buildKitchenLBodyCatalog,
  KITCHEN_L_DESIGN,
  type DesignId,
} from "@lemnaria/configurator-domain";
import { describe, expect, it, vi } from "vitest";

import { createConfiguratorStore } from "../../src/store/configurator-store";

const LOCKED = ["wall-lift", "tall-fridge-housing"];

function createStore() {
  return createConfiguratorStore({
    design: KITCHEN_L_DESIGN,
    catalogAt: buildKitchenLBodyCatalog,
    now: () => "2026-12-27T12:00:00.000Z",
  });
}

function loadedDesign(designId: string) {
  return {
    design: KITCHEN_L_DESIGN,
    designId,
    revision: "1",
    canWrite: true,
  } as const;
}

describe("lockedCabinetTypes", () => {
  it("starts empty, so a store nobody told locks nothing", () => {
    expect(createStore().getState().lockedCabinetTypes).toEqual([]);
  });

  it("holds the list it was given", () => {
    const store = createStore();

    store.getState().applyCabinetLocks(LOCKED);

    expect(store.getState().lockedCabinetTypes).toEqual(LOCKED);
  });

  it("holds a copy, so a caller changing its array later changes nothing here", () => {
    const store = createStore();
    const given = [...LOCKED];

    store.getState().applyCabinetLocks(given);
    given.length = 0;

    expect(store.getState().lockedCabinetTypes).toEqual(LOCKED);
  });

  it("notifies no subscriber when it is given an equal list again, and notifies for a different one", () => {
    const store = createStore();
    store.getState().applyCabinetLocks(LOCKED);
    const subscriber = vi.fn();
    store.subscribe(subscriber);

    store.getState().applyCabinetLocks([...LOCKED]);
    expect(subscriber).not.toHaveBeenCalled();

    store.getState().applyCabinetLocks(["wall-lift"]);
    expect(subscriber).toHaveBeenCalledTimes(1);
    expect(store.getState().lockedCabinetTypes).toEqual(["wall-lift"]);
  });

  it("can be emptied, which is the server saying a pass now unlocks everything", () => {
    const store = createStore();
    store.getState().applyCabinetLocks(LOCKED);

    store.getState().applyCabinetLocks([]);

    expect(store.getState().lockedCabinetTypes).toEqual([]);
  });

  it.each([
    ["the same design", "d-one"],
    ["another design", "d-two"],
  ])("survives hydrating %s", (_name, loadedId) => {
    const store = createStore();
    store.getState().hydrate(loadedDesign("d-one"));
    store.getState().applyCabinetLocks(LOCKED);

    store.getState().hydrate(loadedDesign(loadedId));

    expect(store.getState().lockedCabinetTypes).toEqual(LOCKED);
  });

  it("survives a write-access answer carrying a stored copy", () => {
    const store = createStore();
    store
      .getState()
      .hydrate({ ...loadedDesign("d-one"), canWrite: "checking" });
    store.getState().applyCabinetLocks(LOCKED);

    store.getState().applyWriteAccess({
      designId: "d-one" as DesignId,
      canWrite: true,
      stored: { design: KITCHEN_L_DESIGN, revision: "2" },
    });

    expect(store.getState().lockedCabinetTypes).toEqual(LOCKED);
  });
});
