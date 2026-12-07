// *Extinde* beside an empty column that reaches past its wall. The recorded face keeps the width a delete freed
// and the published face caps it at the wall (ADR 0069, ADR 0090 Amendment B: "nothing past a wall's end is ever
// offered"). The offer and the tap read the recorded face, as the width stepper does, so the question is whether
// the extension an offer promises still ends inside the wall.
//
// Fixture: wall A is 700 mm; a 300 mm wall cabinet at 0 to 300 stands beside an 800 mm one, which is deleted. The
// freed 800 mm is recorded; the wall allows 400 mm of it.
import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  DEFAULT_CABINET_DEPTH_MM,
  fatalDesignValidationIssues,
  validateDesignForCatalog,
  wallLengthMm,
  widthOptionsFor,
  type Design,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import {
  actionsOf,
  createRigStore,
  removeThroughTheStore,
  selectPlacement,
} from "../support/position-action-rig";

const CREATED_AT = "2026-08-20T00:00:00.000Z";
const WALL_A_MM = 700;
const FREED_BY_THE_DELETE_MM = 800;

const DESIGN: Design = {
  room: { shape: "L", widthMm: WALL_A_MM, depthMm: 2830, heightMm: 2600 },
  presetId: null,
  placements: [
    {
      id: "p0",
      wall: "A",
      alongMm: 150,
      y0Mm: 1500,
      body: { buildId: "wall-1door-300", widthMm: 300, heightMm: 700 },
    },
    {
      id: "p1",
      wall: "A",
      alongMm: 700,
      y0Mm: 1500,
      body: { buildId: "wall-2door-800", widthMm: 800, heightMm: 700 },
    },
  ],
  createdAt: CREATED_AT,
  updatedAt: CREATED_AT,
};

function storeBesideTheCappedStrip() {
  const store = createRigStore({ design: DESIGN });
  removeThroughTheStore(store, ["p1"]);
  selectPlacement(store, "p0");
  return store;
}

function farEdgeMm(store: ReturnType<typeof createRigStore>, id: string) {
  const record = store.getState().records.find((each) => each.id === id);
  if (!record) throw new Error(`no record ${id}`);
  return (record.frame.x + record.frame.w / 2) * 1000;
}

// The two `it.fails` below are backlog 323: a pre-existing defect the width chips share, pinned until it is fixed in
// the domain. When one starts passing, make it a plain `it` and close the entry.
describe("extending towards an empty column the wall cuts short", () => {
  it("starts from a loadable design, so the red below is not a hand-forced state", () => {
    const issues = validateDesignForCatalog(
      DESIGN,
      buildKitchenLBodyCatalog(DEFAULT_CABINET_DEPTH_MM),
    );

    expect(fatalDesignValidationIssues(issues)).toEqual([]);
  });

  it("has the fixture the claim needs: the delete recorded more than the wall allows", () => {
    const store = storeBesideTheCappedStrip();

    const recorded = store.getState().design.emptyColumns?.[0]?.widthMm;
    const [, published] = [...store.getState().columns.values()];

    expect(recorded).toBe(FREED_BY_THE_DELETE_MM);
    expect(Math.round((published?.w ?? 0) * 1000)).toBe(400);
  });

  it.fails("offers no width that ends past the wall", () => {
    const store = storeBesideTheCappedStrip();

    const offer = actionsOf(store, "p0")?.extend?.higher;

    expect(offer).toBeDefined();
    expect(offer?.toMm).toBeLessThanOrEqual(WALL_A_MM);
  });

  it.fails("applies an extension whose far edge is inside the wall", () => {
    const store = storeBesideTheCappedStrip();

    store.getState().extendSelected("higher");

    expect(farEdgeMm(store, "p0")).toBeLessThanOrEqual(
      wallLengthMm("A", DESIGN.room),
    );
  });

  it("is the resize the width chips already run: setWidth reaches the same width on the same column", () => {
    const viaChip = storeBesideTheCappedStrip();
    viaChip.getState().setWidth(800);
    const viaExtend = storeBesideTheCappedStrip();
    viaExtend.getState().extendSelected("higher");

    expect(farEdgeMm(viaExtend, "p0")).toBe(farEdgeMm(viaChip, "p0"));
  });
});

describe("the width chips beside the same capped strip", () => {
  // Source of the behaviour: the chips already offer the width, from the same recorded map, so *Extinde* inherits it
  // rather than introducing it. Pinned as the current answer, not as a ruling that it is right.
  it("offer the 800 mm that ends past the wall as available", () => {
    const store = storeBesideTheCappedStrip();
    const state = store.getState();
    const offered = state
      .probeAt?.(cabinetDepthMmOf(state.design))
      .use((probe) =>
        widthOptionsFor({
          design: state.design,
          catalog: state.catalog,
          columns: state.recordedColumns,
          target: { kind: "placement", id: "p0" },
          probe,
        }),
      );

    expect(offered?.find((option) => option.widthMm === 800)?.verdict).toEqual({
      status: "available",
    });
  });
});
