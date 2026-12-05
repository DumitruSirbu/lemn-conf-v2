// `positionPreview` answers what an action would leave behind by running the command and discarding it. The claim
// worth attacking is the one the panel and the scene rely on: the frames drawn are the frames the tap then
// produces, for every body, kind and side, and the preview never reaches the store or the save.
import { describe, expect, it } from "vitest";

import {
  clearedStripRig,
  everyPositionCase,
  runPositionCase,
  selectPlacement,
  type PositionCase,
} from "../support/position-action-rig";

const DEEPER_CABINET_MM = 700;

function deeperRig() {
  const rig = clearedStripRig();
  rig.store.getState().setCabinetDepth(DEEPER_CABINET_MM);
  rig.onDesignChanged.mockClear();
  return rig;
}

const SEEDED = clearedStripRig();
const CASES = everyPositionCase(SEEDED.store);

function describeCase({ id, kind, side }: PositionCase): string {
  return `${kind} ${side} on ${id}`;
}

describe("the preview is the result the tap produces", () => {
  it("has cases to sweep: both kinds, both sides, every body", () => {
    expect(CASES.length).toBeGreaterThan(40);
  });

  it.each(CASES.map((each) => [describeCase(each), each] as const))(
    "%s: previewed records equal the applied records, and nothing outside the preview changed",
    (_name, action) => {
      const { store, onDesignChanged } = clearedStripRig();
      selectPlacement(store, action.id);
      const before = store.getState();

      const preview = store
        .getState()
        .positionPreview({ kind: action.kind, side: action.side });
      expect(store.getState()).toBe(before);
      expect(onDesignChanged).not.toHaveBeenCalled();

      runPositionCase(store, action);
      const after = store.getState();

      if (!preview) {
        // Nothing to draw means nothing happens: a refusal or an extension nobody offered.
        expect(after.design).toBe(before.design);
        expect(onDesignChanged).not.toHaveBeenCalled();
        return;
      }
      expect(onDesignChanged).toHaveBeenCalledTimes(1);
      for (const drawn of preview) {
        expect(after.records.find(({ id }) => id === drawn.id)).toEqual(drawn);
      }
      const previewedIds = new Set(preview.map(({ id }) => id));
      const changedIds = after.records
        .filter(
          (record) =>
            JSON.stringify(record) !==
            JSON.stringify(before.records.find(({ id }) => id === record.id)),
        )
        .map(({ id }) => id);
      expect(changedIds.filter((id) => !previewedIds.has(id))).toEqual([]);
      expect(previewedIds.has(action.id)).toBe(true);
    },
  );

  it("is the same answer asked twice, and asking changes no reference the store holds", () => {
    const { store } = clearedStripRig();
    selectPlacement(store, "p10");
    const before = store.getState();

    const first = store
      .getState()
      .positionPreview({ kind: "extend", side: "lower" });
    const second = store
      .getState()
      .positionPreview({ kind: "extend", side: "lower" });

    expect(first).toBeDefined();
    expect(second).toEqual(first);
    expect(store.getState()).toBe(before);
    expect(store.getState().records).toBe(before.records);
  });
});

describe("the preview at a deeper cabinet depth", () => {
  it("is the result the tap produces for every body, kind and side, with the probe leased at the held depth", () => {
    expect(deeperRig().store.getState().design.settings?.cabinetDepthMm).toBe(
      DEEPER_CABINET_MM,
    );
    let previewed = 0;

    for (const action of everyPositionCase(deeperRig().store)) {
      const { store } = deeperRig();
      selectPlacement(store, action.id);
      const preview = store
        .getState()
        .positionPreview({ kind: action.kind, side: action.side });

      runPositionCase(store, action);

      if (!preview) continue;
      previewed += 1;
      for (const drawn of preview) {
        expect(
          store.getState().records.find(({ id }) => id === drawn.id),
        ).toEqual(drawn);
      }
    }
    expect(previewed).toBeGreaterThan(0);
  });
});
