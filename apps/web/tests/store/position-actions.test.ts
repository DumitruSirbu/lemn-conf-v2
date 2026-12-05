// The store half of the *Poziție* row: `moveSelected`, `extendSelected` and `positionPreview` run the domain's own
// commands against the selection, by the domain's sides (ADR 0191 decision 4). No rule lives in the store, so the
// cases below pin the seam: what is applied, what is selected, what is saved, and what a preview leaves alone.
import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  KITCHEN_L_DESIGN,
  MOVE_SIDES,
  positionActionsFor,
  setWidth,
  type CommandTarget,
  type Design,
  type ExtendOffer,
  type MoveSide,
} from "@lemnaria/configurator-domain";
import { describe, expect, it, vi } from "vitest";

// Passes through: the spy only records what the store hands the domain's `setWidth`, since an equal design cannot
// tell a funding side that was threaded from one the command's own scan happened to pick.
vi.mock("@lemnaria/configurator-domain", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@lemnaria/configurator-domain")>();
  return { ...original, setWidth: vi.fn(original.setWidth) };
});

import { applyCommandResult } from "../../src/store/apply-command-result";
import {
  createConfiguratorStore,
  type ConfiguratorState,
} from "../../src/store/configurator-store";
import { createFakeProbeFactory } from "../support/fake-body-probe";

const OCCURRED_AT = "2026-12-05T12:00:00.000Z";

interface Rig {
  readonly store: ReturnType<typeof createStore>;
  readonly onDesignChanged: ReturnType<typeof vi.fn<(design: Design) => void>>;
}

function createStore(options: {
  readonly onDesignChanged: (design: Design) => void;
  readonly withProbe?: boolean;
}) {
  return createConfiguratorStore({
    design: KITCHEN_L_DESIGN,
    catalogAt: buildKitchenLBodyCatalog,
    now: () => OCCURRED_AT,
    onDesignChanged: options.onDesignChanged,
    ...(options.withProbe === false
      ? {}
      : { probeAt: createFakeProbeFactory() }),
  });
}

/** `A|0.30`, the wall-row-only strip over the corner base, emptied through the store's own delete: `p10` and `p16`
 *  then have a gap beside them to extend into. The save count is reset afterwards so a case counts only its own
 *  action. */
function rigWithAnEmptyColumn(withProbe = true): Rig {
  const onDesignChanged = vi.fn<(design: Design) => void>();
  const store = createStore({ onDesignChanged, withProbe });
  for (const id of ["p8", "p15"]) {
    store.getState().select({ kind: "placement", id });
    store.getState().remove();
  }
  store.getState().deselect();
  onDesignChanged.mockClear();
  return { store, onDesignChanged };
}

function actionsOf(store: Rig["store"], id: string) {
  const state = store.getState();
  const probeAt = state.probeAt;
  if (!probeAt) throw new Error("the fixture store has no probe factory");
  return probeAt(cabinetDepthMmOf(state.design)).use((probe) =>
    positionActionsFor({
      design: state.design,
      catalog: state.catalog,
      columns: state.recordedColumns,
      target: { kind: "placement", id },
      probe,
    }),
  );
}

interface Found<Verdict> {
  readonly id: string;
  readonly side: MoveSide;
  readonly verdict: Verdict;
}

function findMove(
  rig: Rig,
  status: "available" | "refused",
): Found<unknown> | undefined {
  for (const { id } of rig.store.getState().records) {
    const move = actionsOf(rig.store, id)?.move;
    const side = MOVE_SIDES.find((each) => move?.[each].status === status);
    if (side) return { id, side, verdict: move?.[side] };
  }
  return undefined;
}

function findExtend(rig: Rig): Found<ExtendOffer> | undefined {
  for (const { id } of rig.store.getState().records) {
    const extend = actionsOf(rig.store, id)?.extend;
    const side = MOVE_SIDES.find((each) => extend?.[each] !== undefined);
    const verdict = side ? extend?.[side] : undefined;
    if (side && verdict) return { id, side, verdict };
  }
  return undefined;
}

function selectPlacement(rig: Rig, id: string): void {
  rig.store.getState().select({ kind: "placement", id });
}

const UNTOUCHED_BY_A_REFUSAL = [
  "design",
  "records",
  "columns",
  "recordedColumns",
  "voids",
  "selection",
] as const;

function snapshotOf(state: ConfiguratorState) {
  return UNTOUCHED_BY_A_REFUSAL.map((key) => state[key]);
}

function alongOf(design: Design, id: string): number | undefined {
  return design.placements.find((placement) => placement.id === id)?.alongMm;
}

describe("moving the selected column", () => {
  it("applies the move, keeps the same body selected and saves once", () => {
    const rig = rigWithAnEmptyColumn();
    const move = findMove(rig, "available");
    if (!move) throw new Error("no available move in the fixture kitchen");
    selectPlacement(rig, move.id);
    const before = rig.store.getState();

    rig.store.getState().moveSelected(move.side);

    const after = rig.store.getState();
    expect(after.selection).toEqual({ kind: "placement", id: move.id });
    expect(alongOf(after.design, move.id)).not.toBe(
      alongOf(before.design, move.id),
    );
    expect(after.recordedColumns).not.toEqual(before.recordedColumns);
    expect(after.lastRejection).toBeNull();
    expect(rig.onDesignChanged).toHaveBeenCalledTimes(1);
    expect(rig.onDesignChanged).toHaveBeenCalledWith(after.design);
  });

  it("applies nothing and saves nothing when the engine refuses the move", () => {
    const rig = rigWithAnEmptyColumn();
    const move = findMove(rig, "refused");
    if (!move) throw new Error("no refused move in the fixture kitchen");
    selectPlacement(rig, move.id);
    const before = snapshotOf(rig.store.getState());

    rig.store.getState().moveSelected(move.side);

    expect(snapshotOf(rig.store.getState())).toEqual(before);
    snapshotOf(rig.store.getState()).forEach((held, index) => {
      expect(held).toBe(before[index]);
    });
    expect(rig.store.getState().lastRejection).not.toBeNull();
    expect(rig.onDesignChanged).not.toHaveBeenCalled();
  });

  it("refuses with no selection instead of reaching the command", () => {
    const rig = rigWithAnEmptyColumn();

    rig.store.getState().moveSelected("lower");

    expect(rig.store.getState().lastRejection?.code).toBe("TARGET_NOT_FOUND");
    expect(rig.onDesignChanged).not.toHaveBeenCalled();
  });
});

describe("extending the selected column", () => {
  it("applies exactly what setWidth does at the offer's width and funding side", () => {
    const rig = rigWithAnEmptyColumn();
    const extend = findExtend(rig);
    if (!extend) throw new Error("no extend offer in the fixture kitchen");
    selectPlacement(rig, extend.id);
    const before = rig.store.getState();
    const target: CommandTarget = { kind: "placement", id: extend.id };
    const expected = before.probeAt?.(600).use((probe) =>
      applyCommandResult({
        result: setWidth({
          design: before.design,
          catalog: before.catalog,
          columns: before.recordedColumns,
          target,
          widthMm: extend.verdict.toMm,
          fundFrom: extend.verdict.fundFrom,
          probe,
          occurredAt: OCCURRED_AT,
        }),
        catalog: before.catalog,
        columns: before.recordedColumns,
        selection: before.selection,
      }),
    );
    if (!expected?.applied) throw new Error("the offer was not accepted");
    vi.mocked(setWidth).mockClear();

    rig.store.getState().extendSelected(extend.side);

    const after = rig.store.getState();
    expect(setWidth).toHaveBeenCalledTimes(1);
    expect(setWidth).toHaveBeenCalledWith(
      expect.objectContaining({
        widthMm: extend.verdict.toMm,
        fundFrom: extend.verdict.fundFrom,
      }),
    );
    expect(after.design).not.toEqual(before.design);
    expect(after.design).toEqual(expected.state.design);
    expect(after.recordedColumns).toEqual(expected.state.recordedColumns);
    expect(after.selection).toEqual({ kind: "placement", id: extend.id });
    expect(rig.onDesignChanged).toHaveBeenCalledTimes(1);
  });

  it("does nothing on a side that offers no extension", () => {
    const rig = rigWithAnEmptyColumn();
    const extend = findExtend(rig);
    if (!extend) throw new Error("no extend offer in the fixture kitchen");
    const absentSide = MOVE_SIDES.find((side) => side !== extend.side);
    const offers = actionsOf(rig.store, extend.id)?.extend;
    if (!absentSide || offers?.[absentSide] !== undefined) {
      throw new Error("the fixture body is offered an extension on both sides");
    }
    selectPlacement(rig, extend.id);
    const before = rig.store.getState();

    rig.store.getState().extendSelected(absentSide);

    expect(rig.store.getState()).toBe(before);
    expect(rig.onDesignChanged).not.toHaveBeenCalled();
  });

  it("refuses as a resize does while the scene has attached no probe", () => {
    const rig = rigWithAnEmptyColumn(false);
    selectPlacement(rig, "p10");

    rig.store.getState().extendSelected("lower");

    expect(rig.store.getState().lastRejection?.code).toBe(
      "BODY_PROBE_UNAVAILABLE",
    );
    expect(rig.onDesignChanged).not.toHaveBeenCalled();
  });
});

describe("previewing a position action", () => {
  it("answers the placements a move would shift and leaves the store and the save alone", () => {
    const rig = rigWithAnEmptyColumn();
    const move = findMove(rig, "available");
    if (!move) throw new Error("no available move in the fixture kitchen");
    selectPlacement(rig, move.id);
    const before = rig.store.getState();

    const preview = rig.store
      .getState()
      .positionPreview({ kind: "move", side: move.side });

    expect(preview?.map((record) => record.id)).toContain(move.id);
    expect(rig.store.getState()).toBe(before);
    expect(rig.onDesignChanged).not.toHaveBeenCalled();
  });

  it("answers the column an extension would widen and leaves the store and the save alone", () => {
    const rig = rigWithAnEmptyColumn();
    const extend = findExtend(rig);
    if (!extend) throw new Error("no extend offer in the fixture kitchen");
    selectPlacement(rig, extend.id);
    const before = rig.store.getState();
    const frameBefore = before.records.find(({ id }) => id === extend.id);

    const preview = rig.store
      .getState()
      .positionPreview({ kind: "extend", side: extend.side });

    const frameAfter = preview?.find(({ id }) => id === extend.id);
    expect(frameAfter).toBeDefined();
    expect(frameAfter).not.toEqual(frameBefore);
    expect(rig.store.getState()).toBe(before);
    expect(rig.onDesignChanged).not.toHaveBeenCalled();
  });

  it("has nothing to draw for null, for a refusal and for no selection", () => {
    const rig = rigWithAnEmptyColumn();
    const refused = findMove(rig, "refused");
    if (!refused) throw new Error("no refused move in the fixture kitchen");

    expect(rig.store.getState().positionPreview(null)).toBeUndefined();
    expect(
      rig.store
        .getState()
        .positionPreview({ kind: "move", side: refused.side }),
    ).toBeUndefined();
    selectPlacement(rig, refused.id);
    const before = rig.store.getState();
    expect(
      rig.store
        .getState()
        .positionPreview({ kind: "move", side: refused.side }),
    ).toBeUndefined();
    expect(rig.store.getState()).toBe(before);
  });
});
