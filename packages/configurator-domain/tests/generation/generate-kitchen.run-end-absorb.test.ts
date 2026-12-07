// Named rooms through `generateKitchen`: a run end under the fill floor is taken by the nearest body that can widen,
// or stays bare and the log names why (ADR 0167 Amendment C). The grid-wide claims are in the `.property` file.
import { describe, expect, it } from "vitest";

import {
  cabinetDepthMmOf,
  fatalDesignValidationIssues,
  lShellFloorRuns,
  priceDesign,
  replayGenerationLog,
  validateDesignForCatalog,
  type BodyCatalog,
  type Design,
  type DesignPlacement,
  type DesignRoom,
  type RunEndAbsorb,
} from "../../src/index.js";
import {
  migrateDesign,
  CURRENT_SCHEMA_VERSION,
} from "../../src/migrate-design.js";
import { SAMPLE_PRICE_BOOK } from "../../src/pricing/sample-price-book.js";
import { NOTHING_DISABLED } from "../support/availability.js";
import { MEASURED_DEEPENING_ROWS } from "../support/deepening-rows.js";
import { createFakeProbeFactory } from "../support/fake-probe.js";
import { overlappingFramePairs } from "../support/frame-overlap-pairs.js";
import {
  generateU,
  spanMismatchesOf,
  uPlanOf,
} from "../support/generated-u.js";
import { expectReloadEqualsHeld } from "../support/move-room-worlds.js";
import { loadedWorld } from "../support/move-world.js";
import {
  absorbedEndsOf,
  catalogAt,
  endsOf,
  kitchenAt,
  lastPlannedEndMm,
  plannedOn,
  slideReserveMm,
  requiredPlacementOfStep,
  spanOfPlacement,
  type Kitchen,
  type Wall,
} from "../support/run-end-absorb-kitchens.js";
import { uRoom } from "../support/u-plan-fixtures.js";
import { openingsOverBodies } from "../support/move-room-worlds.js";

const SHALLOW_DEPTH_MM = 600;
/** The door base's width after the fridge-gap rule alone, which grows it in whole 50 mm steps. */
const FRIDGE_GAP_STEPS_MM = 650;

function compose(room: DesignRoom, cabinetDepthMm = 600): Kitchen {
  return kitchenAt({ room, cabinetDepthMm });
}

function catalogOf(design: Design): BodyCatalog {
  return catalogAt(cabinetDepthMmOf(design));
}

function plannedSpansOn(result: Kitchen, wall: Wall) {
  return Object.fromEntries(
    plannedOn(result, wall).map((base) => [
      base.id,
      [base.startMm, base.endMm],
    ]),
  );
}

function absorbOn(result: Kitchen, wall: Wall): RunEndAbsorb | undefined {
  return endsOf(result).find((entry) => entry.wall === wall);
}

/** What stands in the same column as `base` above it: same wall, same centre, a higher floor. */
function columnAbove(result: Kitchen, base: DesignPlacement) {
  return result.design.placements.filter(
    (placement) =>
      placement.wall === base.wall &&
      placement.alongMm === base.alongMm &&
      placement.y0Mm > base.y0Mm,
  );
}

interface Witness {
  readonly name: string;
  readonly room: DesignRoom;
  readonly wall: "A" | "B" | "C";
  readonly absorbedBy: string;
  readonly movedOutward: readonly string[];
  /** Planned spans of the wall's bodies before the absorb, and after it (start and end, in mm). */
  readonly before: Readonly<Record<string, readonly [number, number]>>;
  readonly after: Readonly<Record<string, readonly [number, number]>>;
}

const WITNESSES: readonly Witness[] = [
  {
    name: "an L's wall B: the sink takes 100 mm and the hob moves out",
    room: { shape: "L", widthMm: 870, depthMm: 2300, heightMm: 2600 },
    wall: "B",
    absorbedBy: "sink",
    movedOutward: ["hob"],
    before: { sink: [900, 1500], hob: [1500, 2100] },
    after: { sink: [900, 1600], hob: [1600, 2200] },
  },
  {
    name: "an L's wall A: the sink is the run's last body, so nothing moves",
    room: { shape: "L", widthMm: 1600, depthMm: 1700, heightMm: 2600 },
    wall: "A",
    absorbedBy: "sink",
    movedOutward: [],
    before: { sink: [900, 1500] },
    after: { sink: [900, 1600] },
  },
  {
    name: "a straight run: the sink takes 100 mm and the hob moves out",
    room: { shape: "linear", widthMm: 1300, depthMm: 3400, heightMm: 2600 },
    wall: "A",
    absorbedBy: "sink",
    movedOutward: ["hob"],
    before: { sink: [0, 600], hob: [600, 1200] },
    after: { sink: [0, 700], hob: [700, 1300] },
  },
  {
    name: "a U's wall A: the sink takes 100 mm, the hob and the bottle cargo move out",
    room: uRoom(3400, 1000, 1000),
    wall: "A",
    absorbedBy: "sink",
    movedOutward: ["hob", "bottle"],
    before: { sink: [900, 1500], hob: [1500, 2100], bottle: [2100, 2400] },
    after: { sink: [900, 1600], hob: [1600, 2200], bottle: [2200, 2500] },
  },
  {
    name: "a U's wall C: the preparation drawers take 100 mm, the hob and the oven tower move out",
    room: uRoom(3300, 3800, 2900),
    wall: "C",
    absorbedBy: "preparation",
    movedOutward: ["hob", "column:C:0"],
    before: {
      preparation: [900, 1500],
      hob: [1500, 2100],
      "column:C:0": [2100, 2700],
    },
    after: {
      preparation: [900, 1600],
      hob: [1600, 2200],
      "column:C:0": [2200, 2800],
    },
  },
  {
    name: "a large U's wall B: the last door base takes 100 mm and nothing moves",
    room: uRoom(3600, 5600, 5700),
    wall: "B",
    absorbedBy: "far-tail:B:0",
    movedOutward: [],
    before: { "far-tail:B:0": [4800, 5400] },
    after: { "far-tail:B:0": [4800, 5500] },
  },
];

describe("the nearest body that can widen takes a run end under the fill floor, and what stands beyond it moves out", () => {
  it.each(WITNESSES)("$name", (witness) => {
    const result = compose(witness.room);
    const planned = plannedSpansOn(result, witness.wall);

    expect(absorbOn(result, witness.wall)).toStrictEqual({
      wall: witness.wall,
      remainderMm: 100,
      status: "absorbed",
      absorbedBy: witness.absorbedBy,
      movedOutward: witness.movedOutward,
    });
    for (const [id, span] of Object.entries(witness.after)) {
      expect(planned[id], `${id} as planned`).toStrictEqual(span);
      expect(
        spanOfPlacement(requiredPlacementOfStep(result, id)),
        `${id} as built`,
      ).toStrictEqual(span);
    }
    const remainders: Partial<Record<string, number>> =
      result.log.plan.remainderMm;
    expect(remainders[witness.wall]).toBe(0);
  });

  it.each(WITNESSES)(
    "$name: no other body of the wall moves, and the widened one grows by the remainder and no more",
    (witness) => {
      const result = compose(witness.room);
      const plan = result.log.plan.bases.filter(
        (base) => base.wall === witness.wall,
      );
      const moved = new Set([witness.absorbedBy, ...witness.movedOutward]);

      for (const base of plan) {
        if (moved.has(base.id)) continue;
        // A body the witness does not name stands where the composer put it.
        expect(
          witness.before[base.id] ?? [base.startMm, base.endMm],
          base.id,
        ).toStrictEqual([base.startMm, base.endMm]);
      }
      const absorbing = witness.before[witness.absorbedBy];
      const widened = witness.after[witness.absorbedBy];
      expect(absorbing && widened && widened[1] - widened[0]).toBe(
        absorbing && absorbing[1] - absorbing[0] + 100,
      );
    },
  );
});

describe("the run ends flush, and the slide reserve of a side wall is never spent", () => {
  it.each(WITNESSES)(
    "$name: its last body ends at the run's end",
    (witness) => {
      const result = compose(witness.room);
      expect(lastPlannedEndMm(result, witness.wall)).toBe(
        runEndOf(witness.room, witness.wall),
      );
    },
  );

  it.each([600, 700])(
    "an L's wall B at a cabinet depth of %i mm ends exactly at the free run the shell keeps, never past it",
    (cabinetDepthMm) => {
      const room: DesignRoom = {
        shape: "L",
        widthMm: 870,
        depthMm: 2300,
        heightMm: 2600,
      };
      const result = compose(room, cabinetDepthMm);
      const lastEndMm = lastPlannedEndMm(result, "B");

      expect(lastEndMm).toBe(lShellFloorRuns(room, cabinetDepthMm).B.endMm);
      expect(lastEndMm).toBeLessThanOrEqual(room.depthMm);
    },
  );

  it("an L's wall B at the shallow depth ends 100 mm short of the wall", () => {
    const room: DesignRoom = {
      shape: "L",
      widthMm: 870,
      depthMm: 2300,
      heightMm: 2600,
    };
    expect(lastPlannedEndMm(compose(room, SHALLOW_DEPTH_MM), "B")).toBe(
      room.depthMm - slideReserveMm(SHALLOW_DEPTH_MM),
    );
  });

  it("a U's wall C keeps its 100 mm reserve too", () => {
    const room = uRoom(3300, 3800, 2900);
    const result = compose(room);
    expect(lastPlannedEndMm(result, "C")).toBe(
      (room.wallCMm ?? 0) - slideReserveMm(SHALLOW_DEPTH_MM),
    );
  });
});

/** The free run's end on `wall`, from the wall's entered length: a side wall stops 100 mm short (ADR 0110 Amendment
 *  C, F7), the back wall at the corner's reach, and a whole-millimetre end takes an even span. */
function runEndOf(room: DesignRoom, wall: "A" | "B" | "C"): number {
  if (room.shape === "linear") return room.widthMm;
  if (wall === "A" && room.shape === "L") return evenSpanEnd(room.widthMm);
  if (wall === "A") return room.widthMm - 900;
  const wallLengthMm = wall === "B" ? room.depthMm : (room.wallCMm ?? 0);
  return wallLengthMm - slideReserveMm(SHALLOW_DEPTH_MM);
}

function evenSpanEnd(wallMm: number): number {
  return wallMm - ((wallMm - 900) % 2);
}

describe("the wall and top cabinets over the widened body take its width, and a hood keeps its own (ADR 0035 d6)", () => {
  it("an L's wall B: the sink's column is 700 mm at every level and the hob's hood stays 600 mm, centred over the hob", () => {
    const result = compose({
      shape: "L",
      widthMm: 870,
      depthMm: 2300,
      heightMm: 2600,
    });
    const sink = requiredPlacementOfStep(result, "sink");
    const hob = requiredPlacementOfStep(result, "hob");
    const hood = requiredPlacementOfStep(result, "hood:hob");

    const above = columnAbove(result, sink);
    expect(above.length).toBeGreaterThanOrEqual(2);
    expect(above.map((placement) => placement.body.widthMm)).toStrictEqual(
      above.map(() => sink.body.widthMm),
    );
    expect(sink.body.widthMm).toBe(700);
    expect(hood.body.widthMm).toBe(hob.body.widthMm);
    expect(hood.alongMm).toBe(hob.alongMm);
  });

  it("a large U's wall A carries the widened base alone: no wall or top body stands over it (ADR 0167 D7)", () => {
    const result = compose(uRoom(3400, 1000, 5600));
    const sink = requiredPlacementOfStep(result, "sink");

    expect(sink.body.widthMm).toBe(700);
    expect(columnAbove(result, sink)).toStrictEqual([]);
  });
});

describe("an end no body can take stays bare, and the log says why", () => {
  it("a stub past the corner with no body on the wall", () => {
    const result = compose({
      shape: "L",
      widthMm: 1000,
      depthMm: 2200,
      heightMm: 2600,
    });

    expect(absorbOn(result, "A")).toStrictEqual({
      wall: "A",
      remainderMm: 100,
      status: "bare",
      cause: "NO_BODY_ON_THE_WALL",
    });
    expect(result.log.plan.remainderMm.A).toBe(100);
  });

  it("a run that ends in a fridge with a dishwasher inboard of it, which no body can widen", () => {
    const result = compose(uRoom(3300, 1700, 1800));

    expect(
      (result.log.runEndAbsorbs ?? []).map((entry) => [
        entry.wall,
        entry.status === "bare" ? entry.cause : entry.status,
      ]),
    ).toStrictEqual([
      ["B", "NO_EXTENDABLE_BODY"],
      ["C", "NO_EXTENDABLE_BODY"],
    ]);
    expect(result.log.plan.remainderMm).toMatchObject({ B: 100, C: 100 });
  });

  it("a counted fridge between the free end and the only body that could widen", () => {
    const result = compose(uRoom(3300, 3200, 3200));

    expect(absorbOn(result, "C")).toStrictEqual({
      wall: "C",
      remainderMm: 100,
      status: "bare",
      cause: "BLOCKED_BY_A_COUNTED_BODY",
    });
  });

  it("a room with no remainder under the floor carries no absorb record at all", () => {
    const result = compose(uRoom(3300, 2200, 2200));

    expect(result.log.runEndAbsorbs).toBeUndefined();
  });
});

describe("the door base beside the end fridge, grown by the fridge-gap rule and then by the absorb", () => {
  it("L 2852 x 2858: O10 grows it in 50 mm steps to 650, the absorb adds the remaining 2 mm, and the fridge moves out 2 mm", () => {
    const result = compose({
      shape: "L",
      widthMm: 2852,
      depthMm: 2858,
      heightMm: 2600,
    });
    const absorb = absorbedEndsOf(result).find((end) => end.wall === "A");
    const doorBase = plannedOn(result, "A").find(
      (base) => base.id === absorb?.absorbedBy,
    );

    expect(absorb).toMatchObject({
      status: "absorbed",
      remainderMm: 2,
      movedOutward: ["fridge"],
    });
    expect(doorBase?.buildId).toBe("base-cabinet");
    expect(doorBase && [doorBase.startMm, doorBase.endMm]).toStrictEqual([
      1500, 2152,
    ]);
    expect(doorBase?.widthMm).toBe(
      FRIDGE_GAP_STEPS_MM + (absorb?.remainderMm ?? 0),
    );
    expect(plannedSpansOn(result, "A")["fridge"]).toStrictEqual([2152, 2852]);
    expect(
      spanOfPlacement(requiredPlacementOfStep(result, "fridge")),
    ).toStrictEqual([2152, 2852]);
  });
});

const ABSORBED_ROOMS: readonly DesignRoom[] = [
  ...WITNESSES.map((witness) => witness.room),
  // An odd-millimetre end: the run's end is even, so the remainder is, and the widened body stands off the 50 mm grid.
  { shape: "L", widthMm: 1603, depthMm: 1700, heightMm: 2600 },
  { shape: "L", widthMm: 870, depthMm: 2337, heightMm: 2600 },
];

describe("a generated kitchen with an absorbed end is a sound design (ADR 0167 Amendment C)", () => {
  it.each(ABSORBED_ROOMS.map((room) => [JSON.stringify(room), room] as const))(
    "%s validates, overlaps nothing, opens nothing over a body and reloads identical",
    (_label, room) => {
      const result = compose(room);
      const world = loadedWorld(result.design);

      expect(
        fatalDesignValidationIssues(
          validateDesignForCatalog(result.design, catalogOf(result.design)),
        ),
      ).toStrictEqual([]);
      expect([...overlappingFramePairs(world.records)]).toStrictEqual([]);
      expect(openingsOverBodies(world)).toStrictEqual([]);
      expectReloadEqualsHeld(world, JSON.stringify(room));
      expect(
        migrateDesign(
          CURRENT_SCHEMA_VERSION,
          JSON.parse(JSON.stringify(result.design)),
          catalogOf(result.design),
        ),
      ).toStrictEqual(result.design);
      expect(
        replayGenerationLog({
          log: result.log,
          probeAt: createFakeProbeFactory(),
        }),
      ).toStrictEqual(result.design);
    },
  );

  it("a U's absorb leaves every planned body where the plan put it", () => {
    const result = generateU(uRoom(3400, 1000, 1000));

    expect(result.ok).toBe(true);
    expect(spanMismatchesOf(result)).toStrictEqual([]);
    expect(uPlanOf(result).remainderMm.A).toBe(0);
  });
});

describe("the widened width enters the plan and is built by the insert, never by a free-end setWidth", () => {
  const OFF_THE_GRID_ROOMS: readonly DesignRoom[] = [
    { shape: "L", widthMm: 1602, depthMm: 1700, heightMm: 2600 },
    { shape: "L", widthMm: 1698, depthMm: 1700, heightMm: 2600 },
    { shape: "L", widthMm: 870, depthMm: 2337, heightMm: 2600 },
  ];

  it.each(
    OFF_THE_GRID_ROOMS.map((room) => [JSON.stringify(room), room] as const),
  )(
    "%s: no command resizes a placement, and the absorbing body stands at its planned width",
    (_label, room) => {
      const result = compose(room);
      const absorbed = (result.log.runEndAbsorbs ?? []).filter(
        (entry) => entry.status === "absorbed",
      );

      expect(absorbed.length).toBeGreaterThan(0);
      expect(
        result.log.commands.filter((command) => command.type === "set_width"),
      ).toStrictEqual([]);
      for (const entry of absorbed) {
        const planned = result.log.plan.bases.find(
          (base) => base.id === entry.absorbedBy,
        );
        const built = requiredPlacementOfStep(result, entry.absorbedBy);
        expect(built.body.widthMm).toBe(planned?.widthMm);
        expect(built.body.widthMm % 50).not.toBe(0);
      }
    },
  );
});

describe("the price is the price rule at the delivered width (ADR 0175)", () => {
  const room: DesignRoom = {
    shape: "L",
    widthMm: 1602,
    depthMm: 1700,
    heightMm: 2600,
  };

  function linesOf(design: Design) {
    const result = priceDesign({
      deepeningRows: MEASURED_DEEPENING_ROWS,
      availability: NOTHING_DISABLED,
      design,
      catalog: catalogOf(design),
      book: SAMPLE_PRICE_BOOK,
      pricingVersion: SAMPLE_PRICE_BOOK.version,
      selections: design.settings,
    });
    if (!result.ok) throw new Error("the generated design did not price");
    return result.priced.lines;
  }

  function sinkLineAt(design: Design, widthMm: number): number {
    const sink = design.placements.find(
      (placement) => placement.id === sinkIdOf(design),
    );
    if (sink === undefined) throw new Error("no sink");
    const resized: Design = {
      ...design,
      placements: design.placements.map((placement) =>
        placement.id === sink.id
          ? { ...placement, body: { ...placement.body, widthMm } }
          : placement,
      ),
    };
    const line = linesOf(resized).find(
      (candidate) =>
        candidate.kind === "cabinet" && candidate.placementId === sink.id,
    );
    if (line === undefined) throw new Error("no sink line");
    return line.amountMinor;
  }

  function sinkIdOf(design: Design): string {
    const sink = design.placements.find(
      (placement) =>
        placement.wall === "A" &&
        placement.y0Mm === 0 &&
        placement.body.buildId === "base-sink",
    );
    if (sink === undefined) throw new Error("no sink");
    return sink.id;
  }

  it("prices the 702 mm sink as a 750 mm sink, more than a 700 mm one (widths round up to 50 mm)", () => {
    const { design } = compose(room);

    expect(requiredPlacementOfStep(compose(room), "sink").body.widthMm).toBe(
      702,
    );
    expect(sinkLineAt(design, 702)).toBe(sinkLineAt(design, 750));
    expect(sinkLineAt(design, 702)).toBeGreaterThan(sinkLineAt(design, 700));
  });

  it("gives the same lines after a save and a reload", () => {
    const { design } = compose(room);
    const reloaded = migrateDesign(
      CURRENT_SCHEMA_VERSION,
      JSON.parse(JSON.stringify(design)),
      catalogOf(design),
    );

    expect(linesOf(reloaded)).toStrictEqual(linesOf(design));
  });
});
