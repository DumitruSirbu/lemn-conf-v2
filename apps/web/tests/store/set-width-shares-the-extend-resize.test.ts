// `setWidth` and *Extinde* share one resize. This pins what `setWidth` still hands the domain (a width and nothing
// that steers the funding side), that its refusals are the domain's own, byte for byte, and that its edge cases
// (no probe, no selection) answer as they did before the resize was shared.
import {
  cabinetDepthMmOf,
  setWidth,
  type CommandResult,
} from "@lemnaria/configurator-domain";
import { describe, expect, it, vi } from "vitest";

vi.mock("@lemnaria/configurator-domain", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@lemnaria/configurator-domain")>();
  return { ...original, setWidth: vi.fn(original.setWidth) };
});

import {
  clearedStripRig,
  OCCURRED_AT,
  selectPlacement,
  type RigStore,
} from "../support/position-action-rig";

const WIDTHS_MM = [
  100, 250, 300, 400, 450, 500, 600, 650, 700, 800, 850, 900, 1000, 1200, 2000,
];

function domainAnswerFor(
  store: RigStore,
  id: string,
  widthMm: number,
): CommandResult | undefined {
  const state = store.getState();
  return state.probeAt?.(cabinetDepthMmOf(state.design)).use((probe) =>
    setWidth({
      design: state.design,
      catalog: state.catalog,
      columns: state.recordedColumns,
      target: { kind: "placement", id },
      widthMm,
      probe,
      occurredAt: OCCURRED_AT,
    }),
  );
}

describe("setWidth through the shared resize", () => {
  it("hands the domain a width and no funding side, not even an undefined one", () => {
    const { store } = clearedStripRig();
    selectPlacement(store, "p10");
    vi.mocked(setWidth).mockClear();

    store.getState().setWidth(500);

    expect(setWidth).toHaveBeenCalledTimes(1);
    const handed = vi.mocked(setWidth).mock.calls[0]?.[0];
    expect(handed?.widthMm).toBe(500);
    expect(Object.hasOwn(handed ?? {}, "fundFrom")).toBe(false);
  });

  it("applies and refuses exactly as the domain does, over every body and a sweep of widths", () => {
    const { store } = clearedStripRig();
    const ids = store.getState().records.map(({ id }) => id);
    let applied = 0;
    let refused = 0;

    for (const id of ids) {
      for (const widthMm of WIDTHS_MM) {
        const fresh = clearedStripRig();
        selectPlacement(fresh.store, id);
        const expected = domainAnswerFor(fresh.store, id, widthMm);
        if (!expected) throw new Error("the rig has no probe");

        fresh.store.getState().setWidth(widthMm);

        const after = fresh.store.getState();
        if (expected.ok) {
          applied += 1;
          expect(after.design.placements).toEqual(expected.design.placements);
          expect(after.lastRejection).toBeNull();
          expect(fresh.onDesignChanged).toHaveBeenCalledTimes(1);
        } else {
          refused += 1;
          expect(after.lastRejection).toEqual(expected.reason);
          expect(fresh.onDesignChanged).not.toHaveBeenCalled();
        }
      }
    }
    expect(applied).toBeGreaterThan(0);
    expect(refused).toBeGreaterThan(0);
  });

  it("refuses BODY_PROBE_UNAVAILABLE with no params while the scene has attached no probe", () => {
    const { store, onDesignChanged } = clearedStripRig();
    selectPlacement(store, "p10");
    store.getState().detachBodyProbe();

    store.getState().setWidth(500);

    expect(store.getState().lastRejection).toEqual({
      code: "BODY_PROBE_UNAVAILABLE",
      params: {},
    });
    expect(onDesignChanged).not.toHaveBeenCalled();
  });

  it("refuses TARGET_NOT_FOUND with no selection, and reaches no domain command", () => {
    const { store } = clearedStripRig();
    vi.mocked(setWidth).mockClear();

    store.getState().setWidth(500);

    expect(store.getState().lastRejection?.code).toBe("TARGET_NOT_FOUND");
    expect(setWidth).not.toHaveBeenCalled();
  });

  it("leaves the design and the catalogue as they were after a refused width", () => {
    const { store } = clearedStripRig();
    selectPlacement(store, "p10");
    const before = store.getState();

    store.getState().setWidth(2000);

    expect(store.getState().design).toBe(before.design);
    expect(store.getState().catalog).toBe(before.catalog);
    expect(store.getState().lastRejection).not.toBeNull();
  });
});
