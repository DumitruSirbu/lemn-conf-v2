// A move, an extend and a move back, taken through the store one after the other: what each step saves, what stays
// selected, and what a refusal, a preview or a no-op leaves behind. Each case is a sequence, because a transition is
// where a state slot left over from the step before shows. There is no undo in this store (source-verified:
// `configurator-store.ts` has no history), and the opposite move is not an inverse once the columns merge (ADR 0191
// decision 4's note on *Anulează*), so "back" is asserted for what it saves and selects, never for the old layout.
import type { Design } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import {
  actionsOf,
  clearedStripRig,
  fridgeStripRig,
  PANTRY_ID,
  selectPlacement,
  type RigStore,
} from "../support/position-action-rig";

function placementOf(design: Design, id: string) {
  const found = design.placements.find((placement) => placement.id === id);
  if (!found) throw new Error(`no placement ${id}`);
  return found;
}

/** Every action a surface could preview, asked of the current selection. */
function previewEveryAction(store: RigStore): void {
  for (const kind of ["move", "extend"] as const) {
    for (const side of ["lower", "higher"] as const) {
      store.getState().positionPreview({ kind, side });
    }
  }
  store.getState().positionPreview(null);
}

describe("a move, an extend, then a move back", () => {
  it("saves the design current at each step, exactly once each, and keeps the same body selected", () => {
    const { store, onDesignChanged } = fridgeStripRig();
    selectPlacement(store, PANTRY_ID);
    const savedByStep: Design[] = [];

    for (const step of [
      () => {
        store.getState().moveSelected("higher");
      },
      () => {
        store.getState().extendSelected("lower");
      },
      () => {
        store.getState().moveSelected("lower");
      },
    ]) {
      const savesBefore = onDesignChanged.mock.calls.length;
      previewEveryAction(store);
      step();
      previewEveryAction(store);

      expect(onDesignChanged).toHaveBeenCalledTimes(savesBefore + 1);
      expect(onDesignChanged).toHaveBeenLastCalledWith(store.getState().design);
      savedByStep.push(store.getState().design);
      expect(store.getState().selection).toEqual({
        kind: "placement",
        id: PANTRY_ID,
      });
      expect(store.getState().lastRejection).toBeNull();
    }

    expect(onDesignChanged).toHaveBeenCalledTimes(3);
    expect(new Set(savedByStep).size).toBe(3);
  });

  it("moves the body into the gap and back towards its old neighbour without losing it", () => {
    const { store } = fridgeStripRig();
    selectPlacement(store, PANTRY_ID);
    const start = placementOf(store.getState().design, PANTRY_ID).alongMm;

    store.getState().moveSelected("higher");
    const moved = placementOf(store.getState().design, PANTRY_ID).alongMm;
    store.getState().moveSelected("lower");
    const back = placementOf(store.getState().design, PANTRY_ID).alongMm;

    expect(moved).toBeGreaterThan(start);
    expect(back).toBeLessThan(moved);
    expect(
      store.getState().records.filter(({ id }) => id === PANTRY_ID),
    ).toHaveLength(1);
  });

  it("previews the step after a move from the new layout, not the one the move left", () => {
    const { store } = fridgeStripRig();
    selectPlacement(store, PANTRY_ID);

    store.getState().moveSelected("higher");
    const offeredNow = actionsOf(store, PANTRY_ID);
    const previewed = store
      .getState()
      .positionPreview({ kind: "move", side: "lower" });

    expect(offeredNow?.move.lower.status === "available").toBe(
      previewed !== undefined,
    );
  });
});

describe("a refusal and what follows it", () => {
  function rigWithARefusal() {
    const rig = clearedStripRig();
    selectPlacement(rig.store, "p10");
    rig.store.getState().moveSelected("lower");
    return rig;
  }

  it("records the engine's reason and changes nothing else", () => {
    const rig = rigWithARefusal();

    expect(rig.store.getState().lastRejection?.code).toBe(
      "MOVE_COLUMNS_NOT_ALIGNED",
    );
    expect(rig.onDesignChanged).not.toHaveBeenCalled();
    expect(rig.store.getState().selection).toEqual({
      kind: "placement",
      id: "p10",
    });
  });

  it("is not cleared by a preview, which is a query and sets nothing", () => {
    const rig = rigWithARefusal();
    const held = rig.store.getState();

    const preview = rig.store
      .getState()
      .positionPreview({ kind: "extend", side: "lower" });

    expect(preview).toBeDefined();
    expect(rig.store.getState()).toBe(held);
    expect(rig.store.getState().lastRejection?.code).toBe(
      "MOVE_COLUMNS_NOT_ALIGNED",
    );
  });

  it("is not cleared by an extend nobody offered, which says nothing and leaves the earlier sentence", () => {
    const rig = rigWithARefusal();
    const held = rig.store.getState();

    rig.store.getState().extendSelected("higher");

    expect(rig.store.getState()).toBe(held);
    expect(rig.store.getState().lastRejection?.code).toBe(
      "MOVE_COLUMNS_NOT_ALIGNED",
    );
  });

  it("is cleared by the next applied action", () => {
    const rig = rigWithARefusal();

    rig.store.getState().extendSelected("lower");

    expect(rig.store.getState().lastRejection).toBeNull();
    expect(rig.onDesignChanged).toHaveBeenCalledTimes(1);
  });
});

describe("an offer that no longer holds when it is tapped", () => {
  it("is a silent no-op once an earlier extend has used the gap up", () => {
    const { store, onDesignChanged } = clearedStripRig();
    selectPlacement(store, "p10");
    expect(actionsOf(store, "p10")?.extend?.lower).toBeDefined();
    store.getState().extendSelected("lower");
    expect(actionsOf(store, "p10")?.extend?.lower).toBeUndefined();
    const held = store.getState();

    store.getState().extendSelected("lower");

    expect(store.getState()).toBe(held);
    expect(onDesignChanged).toHaveBeenCalledTimes(1);
  });

  it("applies what is offered at the tap, not what the panel last drew", () => {
    const { store } = clearedStripRig();
    selectPlacement(store, "p10");
    const drawn = actionsOf(store, "p10")?.extend?.lower;
    if (!drawn) throw new Error("the fixture offers nothing to draw");

    // The design changes behind the panel's back, but not on the side that was drawn: the tap re-derives the same offer.
    store.getState().select({ kind: "placement", id: "p11" });
    store.getState().remove();
    selectPlacement(store, "p10");
    store.getState().extendSelected("lower");

    const widthAfter = store
      .getState()
      .records.find(({ id }) => id === "p10")?.widthMm;
    expect(widthAfter).toBe(drawn.toMm);
  });

  it("answers a tap on the side whose gap appeared since the panel was drawn with the new offer", () => {
    const { store } = fridgeStripRig();
    selectPlacement(store, PANTRY_ID);
    expect(actionsOf(store, PANTRY_ID)?.extend?.lower).toBeUndefined();
    for (const id of ["p5", "p22"]) {
      store.getState().select({ kind: "placement", id });
      store.getState().remove();
    }
    selectPlacement(store, PANTRY_ID);
    const nowOffered = actionsOf(store, PANTRY_ID)?.extend?.lower;
    if (!nowOffered) throw new Error("the deleted neighbour left no gap");

    store.getState().extendSelected("lower");

    expect(
      store.getState().records.find(({ id }) => id === PANTRY_ID)?.widthMm,
    ).toBe(nowOffered.toMm);
  });
});

describe("selections the position row does not apply to", () => {
  it("refuses a move on a void without throwing, and saves nothing", () => {
    const { store, onDesignChanged } = clearedStripRig();
    const opening = store.getState().voids[0];
    if (!opening) throw new Error("the cleared strip left no opening");
    store.getState().select({ kind: "void", id: opening.id });
    const designBefore = store.getState().design;

    expect(() => {
      store.getState().moveSelected("lower");
    }).not.toThrow();

    expect(store.getState().design).toBe(designBefore);
    expect(onDesignChanged).not.toHaveBeenCalled();
    expect(store.getState().selection).toEqual({
      kind: "void",
      id: opening.id,
    });
  });

  it("does nothing on an extend for a void, and a preview of either action draws nothing", () => {
    const { store, onDesignChanged } = clearedStripRig();
    const opening = store.getState().voids[0];
    if (!opening) throw new Error("the cleared strip left no opening");
    store.getState().select({ kind: "void", id: opening.id });
    const held = store.getState();

    store.getState().extendSelected("lower");
    store.getState().extendSelected("higher");

    expect(store.getState()).toBe(held);
    expect(onDesignChanged).not.toHaveBeenCalled();
    for (const kind of ["move", "extend"] as const) {
      for (const side of ["lower", "higher"] as const) {
        expect(
          store.getState().positionPreview({ kind, side }),
        ).toBeUndefined();
      }
    }
  });

  it("offers a hood no extension on either side, and the same column extends from its base", () => {
    const { store, onDesignChanged } = clearedStripRig();
    selectPlacement(store, "p13");
    const held = store.getState();

    store.getState().extendSelected("lower");
    store.getState().extendSelected("higher");

    expect(store.getState()).toBe(held);
    expect(onDesignChanged).not.toHaveBeenCalled();
    expect(
      store.getState().positionPreview({ kind: "extend", side: "lower" }),
    ).toBeUndefined();
  });

  it("refuses a move with TARGET_NOT_FOUND once nothing is selected", () => {
    const { store, onDesignChanged } = clearedStripRig();
    selectPlacement(store, "p10");
    store.getState().deselect();

    store.getState().moveSelected("lower");

    expect(store.getState().lastRejection?.code).toBe("TARGET_NOT_FOUND");
    expect(onDesignChanged).not.toHaveBeenCalled();
  });

  // The store's doc comment on `extendSelected`: with no selected body it refuses as `setWidth` does.
  it("refuses an extend with TARGET_NOT_FOUND once nothing is selected, as setWidth does", () => {
    const { store, onDesignChanged } = clearedStripRig();
    selectPlacement(store, "p10");
    store.getState().deselect();

    store.getState().extendSelected("lower");

    expect(store.getState().lastRejection?.code).toBe("TARGET_NOT_FOUND");
    expect(onDesignChanged).not.toHaveBeenCalled();
  });
});
