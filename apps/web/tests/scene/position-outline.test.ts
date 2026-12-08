// The outline the stage draws for a predicted or just-applied position, with the store's prediction stubbed: what is
// asserted is only which outline stands, and for how long, as hovers and applied actions take turns.
import {
  KITCHEN_L_BODY_CATALOG,
  KITCHEN_L_DESIGN,
  derivePlacementRecords,
} from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  APPLIED_OUTLINE_MS,
  clearPositionOutline,
  clearPositionPreview,
  showAppliedOutline,
  showPositionPreview,
  usePositionOutline,
} from "../../src/scene/position-outline";
import {
  useConfiguratorStore,
  type PositionAction,
} from "../../src/store/configurator-store";

const RECORDS = derivePlacementRecords(
  KITCHEN_L_DESIGN,
  KITCHEN_L_BODY_CATALOG,
);
const APPLIED_RECORDS = RECORDS.slice(0, 1);
const PREDICTED_RECORDS = RECORDS.slice(1, 2);
const HOVERED_ACTION: PositionAction = { kind: "move", side: "higher" };
const HANDLE = "move-higher";

const untouchedStore = useConfiguratorStore.getState();

function outlineNow() {
  return usePositionOutline.getState().outline;
}

function advance(ms: number): void {
  vi.advanceTimersByTime(ms);
}

beforeEach(() => {
  vi.useFakeTimers();
  useConfiguratorStore.setState({
    design: KITCHEN_L_DESIGN,
    positionPreview: () => PREDICTED_RECORDS,
  });
});

afterEach(() => {
  clearPositionOutline();
  useConfiguratorStore.setState(untouchedStore, true);
  vi.useRealTimers();
});

describe("a hover's preview over an applied outline", () => {
  it("shows its own prediction while it is held", () => {
    showAppliedOutline(APPLIED_RECORDS);

    showPositionPreview(HOVERED_ACTION, HANDLE);

    expect(outlineNow()).toMatchObject({
      source: "preview",
      records: PREDICTED_RECORDS,
    });
  });

  it("gives the applied outline back for the time it has left when it is cleared early", () => {
    showAppliedOutline(APPLIED_RECORDS);
    advance(200);
    showPositionPreview(HOVERED_ACTION, HANDLE);
    advance(300);

    clearPositionPreview(HANDLE);

    expect(outlineNow()).toMatchObject({
      source: "applied",
      records: APPLIED_RECORDS,
    });
    advance(APPLIED_OUTLINE_MS - 500 - 1);
    expect(outlineNow()?.source).toBe("applied");
    advance(1);
    expect(outlineNow()).toBeNull();
  });

  it("leaves nothing when it is cleared after the applied outline's time has run out", () => {
    showAppliedOutline(APPLIED_RECORDS);
    showPositionPreview(HOVERED_ACTION, HANDLE);
    advance(APPLIED_OUTLINE_MS + 100);
    expect(outlineNow()?.source).toBe("preview");

    clearPositionPreview(HANDLE);

    expect(outlineNow()).toBeNull();
  });

  it("gives the applied outline back after a hover that moved from one handle to another", () => {
    showAppliedOutline(APPLIED_RECORDS);
    showPositionPreview(HOVERED_ACTION, HANDLE);
    showPositionPreview({ kind: "extend", side: "higher" }, "extend-higher");
    advance(100);

    clearPositionPreview("extend-higher");

    expect(outlineNow()?.source).toBe("applied");
  });

  it("is not cleared by a control that does not hold the preview", () => {
    showAppliedOutline(APPLIED_RECORDS);
    showPositionPreview(HOVERED_ACTION, HANDLE);

    clearPositionPreview("another-control");

    expect(outlineNow()?.source).toBe("preview");
  });

  it("is dropped together with the applied outline by a design change under the hover", () => {
    showAppliedOutline(APPLIED_RECORDS);
    showPositionPreview(HOVERED_ACTION, HANDLE);

    useConfiguratorStore.setState({ design: { ...KITCHEN_L_DESIGN } });
    expect(outlineNow()).toBeNull();

    clearPositionPreview(HANDLE);
    expect(outlineNow()).toBeNull();
    showPositionPreview(HOVERED_ACTION, HANDLE);
    clearPositionPreview(HANDLE);
    expect(outlineNow()).toBeNull();
    advance(APPLIED_OUTLINE_MS);
    expect(outlineNow()).toBeNull();
  });

  it("is forgotten by a new applied outline, which then runs its own full time", () => {
    showAppliedOutline(APPLIED_RECORDS);
    showPositionPreview(HOVERED_ACTION, HANDLE);
    advance(800);
    showAppliedOutline(PREDICTED_RECORDS);
    clearPositionPreview(HANDLE);

    advance(APPLIED_OUTLINE_MS - 1);

    expect(outlineNow()).toMatchObject({
      source: "applied",
      records: PREDICTED_RECORDS,
    });
    advance(1);
    expect(outlineNow()).toBeNull();
    showPositionPreview(HOVERED_ACTION, HANDLE);
    clearPositionPreview(HANDLE);
    expect(outlineNow()).toBeNull();
  });
});

describe("a preview over nothing", () => {
  it("leaves nothing when it is cleared", () => {
    showPositionPreview(HOVERED_ACTION, HANDLE);

    clearPositionPreview(HANDLE);

    expect(outlineNow()).toBeNull();
  });
});
