// What `applyPositionAction` records as the confirmation's outcome. The jump is told from an ordinary move by the
// engine's verdict for the pressed side, read before the move: after it, the column stands on the other wall and
// nothing on the screen says which kind of move it was.
import {
  KITCHEN_L_DESIGN,
  positionActionsFor,
} from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applyPositionAction,
  clearPositionOutcome,
  usePositionOutcome,
} from "@/panel/position-actions";
import { useConfiguratorStore } from "@/store/configurator-store";

import { createFakeProbeFactory } from "../support/fake-body-probe";

/** The seeded L's sink base is 800 wide and the oven tower past the corner 600, so no jump is offered until the sink
 *  is made 600 wide: then the sink column and the tower column are the same width either side of the corner. */
const SINK_ID = "p0";
const SINK_WIDTH_MATCHING_THE_TOWER_MM = 600;
const MIDDLE_OF_THE_ROW_ID = "p1";

let openings = 0;

function holdTheSinkAsTheSameWidthAsTheTower(): void {
  const store = useConfiguratorStore.getState();
  store.hydrate({
    design: KITCHEN_L_DESIGN,
    designId: `position-outcome-verdict-${String(openings++)}`,
    revision: "1",
    canWrite: true,
  });
  store.attachBodyProbe(createFakeProbeFactory());
  store.select({ kind: "placement", id: SINK_ID });
  store.setWidth(SINK_WIDTH_MATCHING_THE_TOWER_MM);
}

/** The selected column's lower-side verdict as the design stands now: after the move, the column faces the corner. */
function jumpOnTheLowerSideNow(): boolean {
  const { design, catalog, recordedColumns, selection } =
    useConfiguratorStore.getState();
  if (!selection) throw new Error("expected a selected column");
  const verdict = positionActionsFor({
    design,
    catalog,
    columns: recordedColumns,
    target: selection,
  })?.move.lower;
  return verdict?.status === "available" && verdict.acrossCorner;
}

function recordedOutcome() {
  return usePositionOutcome.getState().outcome;
}

beforeEach(() => {
  // A command is a save, and this store's save is a real request: held open, never answered.
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
  holdTheSinkAsTheSameWidthAsTheTower();
});

afterEach(() => {
  clearPositionOutcome();
  useConfiguratorStore.getState().detachBodyProbe();
  useConfiguratorStore.getState().deselect();
});

describe("the outcome recorded for a move", () => {
  it("says the move jumped when the engine's verdict for that side was a jump", () => {
    applyPositionAction(
      { kind: "move", side: "lower" },
      { kind: "move", screenSide: "left" },
    );

    expect(recordedOutcome()).toEqual({
      kind: "move",
      screenSide: "left",
      acrossCorner: true,
    });
  });

  it("says the move did not jump when the verdict for that side was an ordinary move", () => {
    useConfiguratorStore
      .getState()
      .select({ kind: "placement", id: MIDDLE_OF_THE_ROW_ID });

    applyPositionAction(
      { kind: "move", side: "higher" },
      { kind: "move", screenSide: "right" },
    );

    expect(recordedOutcome()).toEqual({
      kind: "move",
      screenSide: "right",
      acrossCorner: false,
    });
  });

  it("reads the verdict before the move, not after: an ordinary move that ends beside the corner is no jump", () => {
    useConfiguratorStore
      .getState()
      .select({ kind: "placement", id: MIDDLE_OF_THE_ROW_ID });
    useConfiguratorStore.getState().moveSelected("lower"); // into the gap beside the sink

    applyPositionAction(
      { kind: "move", side: "lower" },
      { kind: "move", screenSide: "left" },
    );

    expect(jumpOnTheLowerSideNow()).toBe(true);
    expect(recordedOutcome()).toEqual({
      kind: "move",
      screenSide: "left",
      acrossCorner: false,
    });
  });

  it("does not take a jump from a caller that claims one the verdict does not offer", () => {
    useConfiguratorStore
      .getState()
      .select({ kind: "placement", id: MIDDLE_OF_THE_ROW_ID });

    applyPositionAction(
      { kind: "move", side: "higher" },
      {
        kind: "move",
        screenSide: "right",
        // The input type has no such field: tsc fails here if it ever comes back. A caller that gets one past the
        // compiler is still not believed.
        // @ts-expect-error `acrossCorner` is read off the engine's verdict, never named by a control.
        acrossCorner: true,
      },
    );

    expect(recordedOutcome()).toMatchObject({ acrossCorner: false });
  });

  it("leaves an extension's outcome as the caller named it", () => {
    applyPositionAction(
      { kind: "extend", side: "higher" },
      { kind: "extend", widthMm: 800 },
    );

    expect(recordedOutcome()).toEqual({ kind: "extend", widthMm: 800 });
  });
});
