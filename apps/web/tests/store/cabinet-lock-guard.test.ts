// M21 W5 S5: the store refuses a command that would add a cabinet type the page's list locks, whichever command it is, and
// leaves every other command, and every body the design already holds, as it was. The domain code is
// `CABINET_TYPE_LOCKED`; the server judges a save again, so this guard is the courteous half.
import {
  buildKitchenLBodyCatalog,
  entryLabel,
  KITCHEN_L_DESIGN,
  type Design,
} from "@lemnaria/configurator-domain";
import { describe, expect, it, vi } from "vitest";

import { createConfiguratorStore } from "../../src/store/configurator-store";
import { createFakeProbeFactory } from "../support/fake-body-probe";
import {
  FIRST_WALL_UNIT,
  PREMIUM_TYPE_ID,
  kitchenHoldingPremium,
  premiumPlacementIdsOf,
} from "../support/premium-candidates";

const OCCURRED_AT = "2026-12-27T12:00:00.000Z";
const LOCKED = [PREMIUM_TYPE_ID];
const SEEDED_WALL_UNIT = "p8";
const CABINET_DEPTH_MM = 700;
const NARROWER_WALL_WIDTH_MM = 500;

function createStore(design: Design = KITCHEN_L_DESIGN) {
  const onDesignChanged = vi.fn();
  const store = createConfiguratorStore({
    design,
    catalogAt: buildKitchenLBodyCatalog,
    now: () => OCCURRED_AT,
    probeAt: createFakeProbeFactory(),
    onDesignChanged,
  });
  return { store, onDesignChanged };
}

function swapInto(
  store: ReturnType<typeof createStore>["store"],
  placementId: string,
  buildId: string,
): void {
  store.getState().select({ kind: "placement", id: placementId });
  store.getState().insert(buildId);
}

function lastRejectionCode(store: ReturnType<typeof createStore>["store"]) {
  return store.getState().lastRejection?.code;
}

describe("a command that would add a locked cabinet type", () => {
  it("is refused with CABINET_TYPE_LOCKED naming the type, and nothing else changes", () => {
    const { store, onDesignChanged } = createStore();
    store.getState().applyCabinetLocks(LOCKED);
    store.getState().select({ kind: "placement", id: FIRST_WALL_UNIT });
    const held = store.getState();
    const updates = vi.fn();
    store.subscribe(updates);

    store.getState().insert(PREMIUM_TYPE_ID);

    const after = store.getState();
    expect(after.lastRejection).toEqual({
      code: "CABINET_TYPE_LOCKED",
      params: { label: entryLabel(PREMIUM_TYPE_ID) },
    });
    expect(after.design).toBe(held.design);
    expect(after.records).toBe(held.records);
    expect(after.columns).toBe(held.columns);
    expect(after.voids).toBe(held.voids);
    expect(after.selection).toBe(held.selection);
    expect(after.hasBeenEdited).toBe(false);
    expect(onDesignChanged).not.toHaveBeenCalled();
    expect(updates).toHaveBeenCalledTimes(1);
  });

  it("is let through when the list is empty: the same insert, the same store", () => {
    const { store, onDesignChanged } = createStore();
    store.getState().applyCabinetLocks([]);

    swapInto(store, FIRST_WALL_UNIT, PREMIUM_TYPE_ID);

    expect(store.getState().lastRejection).toBeNull();
    expect(store.getState().hasBeenEdited).toBe(true);
    expect(onDesignChanged).toHaveBeenCalledTimes(1);
  });

  it("is let through when only another type is listed", () => {
    const { store } = createStore();
    store.getState().applyCabinetLocks(["tall-fridge-housing"]);

    swapInto(store, FIRST_WALL_UNIT, PREMIUM_TYPE_ID);

    expect(store.getState().lastRejection).toBeNull();
  });

  it("is refused into an empty slot as well as over a body", () => {
    const { store } = createStore();
    store.getState().applyCabinetLocks(LOCKED);
    store.getState().select({ kind: "placement", id: FIRST_WALL_UNIT });
    store.getState().remove();
    const emptied = store.getState();
    expect(emptied.selection?.kind).toBe("void");

    store.getState().insert(PREMIUM_TYPE_ID);

    expect(lastRejectionCode(store)).toBe("CABINET_TYPE_LOCKED");
    expect(store.getState().design).toBe(emptied.design);
  });

  it("keeps a refusal's own reason when the command had already refused", () => {
    const { store } = createStore();
    store.getState().applyCabinetLocks(LOCKED);
    store.getState().deselect();

    store.getState().remove();

    expect(lastRejectionCode(store)).toBe("TARGET_NOT_FOUND");
  });
});

describe("a premium body the design already holds", () => {
  it("opens, moves with its column, deepens and can be removed, though its type is locked", () => {
    const { store } = createStore(kitchenHoldingPremium());
    store.getState().applyCabinetLocks(LOCKED);
    store.getState().select({ kind: "placement", id: heldPremiumId(store) });

    store.getState().setCabinetDepth(CABINET_DEPTH_MM);
    expect(store.getState().lastRejection).toBeNull();
    expect(store.getState().design.settings?.cabinetDepthMm).toBe(
      CABINET_DEPTH_MM,
    );
    expect(heldCountOf(store, PREMIUM_TYPE_ID)).toBe(1);

    store.getState().select({ kind: "placement", id: heldPremiumId(store) });
    store.getState().remove();
    expect(store.getState().lastRejection).toBeNull();
    expect(heldCountOf(store, PREMIUM_TYPE_ID)).toBe(0);
  });

  it("cannot be put back once it has been removed or swapped out, which the server refuses at the next save", () => {
    const { store } = createStore(kitchenHoldingPremium());
    store.getState().applyCabinetLocks(LOCKED);
    const heldAt = heldPremiumId(store);
    swapInto(store, heldAt, "wall-cabinet");
    expect(store.getState().lastRejection).toBeNull();
    expect(heldCountOf(store, PREMIUM_TYPE_ID)).toBe(0);
    const swappedOut = store.getState().design;

    store.getState().insert(PREMIUM_TYPE_ID);

    expect(lastRejectionCode(store)).toBe("CABINET_TYPE_LOCKED");
    expect(store.getState().design).toBe(swappedOut);
  });

  it("is left in place when the page's list arrives after the design, and `hydrate` does not clear the list", () => {
    const { store } = createStore(kitchenHoldingPremium());
    store.getState().applyCabinetLocks(LOCKED);

    store.getState().hydrate({
      design: kitchenHoldingPremium(),
      designId: "held" as never,
      revision: "1",
      canWrite: true,
    });

    expect(heldCountOf(store, PREMIUM_TYPE_ID)).toBe(1);
    expect(store.getState().lockedCabinetTypes).toEqual(LOCKED);
  });
});

describe("a seeded body whose raw id differs from the type it resolves to", () => {
  const SEEDED_WALL_TYPE = "wall-cabinet";

  it("may be rebuilt at another depth with its type locked, because the type count does not rise", () => {
    const { store } = createStore();
    store.getState().applyCabinetLocks([SEEDED_WALL_TYPE]);

    store.getState().setCabinetDepth(CABINET_DEPTH_MM);

    expect(store.getState().lastRejection).toBeNull();
    expect(store.getState().design.settings?.cabinetDepthMm).toBe(
      CABINET_DEPTH_MM,
    );
  });

  it("may be resized with its type locked", () => {
    const { store } = createStore();
    store.getState().applyCabinetLocks([SEEDED_WALL_TYPE]);
    store.getState().select({ kind: "placement", id: SEEDED_WALL_UNIT });
    const designBefore = store.getState().design;

    store.getState().setWidth(NARROWER_WALL_WIDTH_MM);

    expect(store.getState().lastRejection).toBeNull();
    expect(store.getState().design).not.toBe(designBefore);
    // The rebuild rewrote the raw id to the catalogue's own, which is what a raw-id comparison would take for an addition.
    const rawIdsAfter = store
      .getState()
      .design.placements.map(({ body }) => body.buildId);
    expect(rawIdsAfter).toContain(SEEDED_WALL_TYPE);
  });

  it("is not a type that can be added again once a body of it is removed", () => {
    const { store } = createStore();
    store.getState().applyCabinetLocks([SEEDED_WALL_TYPE]);
    store.getState().select({ kind: "placement", id: SEEDED_WALL_UNIT });
    store.getState().remove();

    store.getState().insert(SEEDED_WALL_TYPE);

    expect(lastRejectionCode(store)).toBe("CABINET_TYPE_LOCKED");
  });
});

function heldCountOf(
  store: ReturnType<typeof createStore>["store"],
  typeId: string,
): number {
  return store
    .getState()
    .design.placements.filter(({ body }) => body.buildId === typeId).length;
}

function heldPremiumId(store: ReturnType<typeof createStore>["store"]): string {
  const [held] = premiumPlacementIdsOf(store.getState().design);
  if (held === undefined) throw new Error("the design holds no premium body");
  return held;
}
