// What the *Poziție* actions do with the scene's probe: every lease they take is released on every path (ADR 0076
// decision 1), and attaching or detaching the probe changes only what needs a measurement. A move is judged without
// one; an *Extinde* needs one, and with none the preview is empty and the tap is refused as a resize is.
import { describe, expect, it } from "vitest";

import {
  createFakeProbeFactory,
  createLeaseLedger,
} from "../support/fake-body-probe";
import {
  clearedStripRig,
  fridgeStripRig,
  PANTRY_ID,
  selectPlacement,
} from "../support/position-action-rig";

function rigWithALedger() {
  const ledger = createLeaseLedger();
  const rig = clearedStripRig(createFakeProbeFactory(ledger));
  return { ...rig, ledger };
}

describe("the leases the position actions take", () => {
  it("are all released after a preview of every action on every body", () => {
    const { store, ledger } = rigWithALedger();

    for (const { id } of store.getState().records) {
      selectPlacement(store, id);
      for (const kind of ["move", "extend"] as const) {
        for (const side of ["lower", "higher"] as const) {
          store.getState().positionPreview({ kind, side });
        }
      }
    }

    expect(ledger.taken).toBeGreaterThan(0);
    expect(ledger.released).toBe(ledger.taken);
  });

  it("are all released after an extend that applies, one nobody offered, and a move", () => {
    const { store, ledger } = rigWithALedger();
    selectPlacement(store, "p10");

    store.getState().extendSelected("lower");
    store.getState().extendSelected("lower");
    store.getState().extendSelected("higher");
    store.getState().moveSelected("lower");
    store.getState().setWidth(400);

    expect(ledger.taken).toBeGreaterThan(0);
    expect(ledger.released).toBe(ledger.taken);
  });

  it("are all released when the command refuses what the preview found", () => {
    const { store, ledger } = rigWithALedger();
    selectPlacement(store, "p10");

    store.getState().setWidth(2000);
    store.getState().positionPreview({ kind: "extend", side: "higher" });

    expect(store.getState().lastRejection).not.toBeNull();
    expect(ledger.released).toBe(ledger.taken);
  });
});

describe("detaching and attaching the probe", () => {
  it("empties an extend preview and keeps a move preview, then restores the extend on attach", () => {
    const rig = fridgeStripRig();
    selectPlacement(rig.store, PANTRY_ID);
    const extend = { kind: "extend", side: "higher" } as const;
    const move = { kind: "move", side: "lower" } as const;
    expect(rig.store.getState().positionPreview(extend)).toBeDefined();

    rig.store.getState().detachBodyProbe();
    expect(rig.store.getState().positionPreview(extend)).toBeUndefined();
    expect(rig.store.getState().positionPreview(move)).toBeDefined();

    rig.store.getState().attachBodyProbe(createFakeProbeFactory());
    expect(rig.store.getState().positionPreview(extend)).toBeDefined();
  });

  it("still moves with no probe, and refuses an extend with BODY_PROBE_UNAVAILABLE", () => {
    const rig = fridgeStripRig();
    selectPlacement(rig.store, PANTRY_ID);
    rig.store.getState().detachBodyProbe();

    rig.store.getState().moveSelected("lower");
    expect(rig.store.getState().lastRejection).toBeNull();
    expect(rig.onDesignChanged).toHaveBeenCalledTimes(1);

    rig.store.getState().extendSelected("higher");
    expect(rig.store.getState().lastRejection?.code).toBe(
      "BODY_PROBE_UNAVAILABLE",
    );
    expect(rig.onDesignChanged).toHaveBeenCalledTimes(1);
  });

  it("refuses with no probe even where a probe would have found no offer", () => {
    const rig = fridgeStripRig();
    selectPlacement(rig.store, PANTRY_ID);
    rig.store.getState().detachBodyProbe();

    rig.store.getState().extendSelected("lower");

    expect(rig.store.getState().lastRejection?.code).toBe(
      "BODY_PROBE_UNAVAILABLE",
    );
  });
});
