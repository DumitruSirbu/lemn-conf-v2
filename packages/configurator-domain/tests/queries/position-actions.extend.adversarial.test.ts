// Adversarial coverage of the *Extinde* half of `positionActionsFor` (ADR 0191 decisions 5 and 6, ADR 0192 decision 6,
// backlog 322). The oracle is always the command or the geometry of the applied design, never the query's own
// candidate list: a width the query never tries is found by sweeping every whole millimetre, a side that is mapped
// backwards is found by where the applied column's edges end up, and a "no offer" is only counted once a gap is
// shown to abut.
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { MoveSide } from "../../src/commands/rejection.js";
import { EXTRACTOR_HOOD_KIND } from "../../src/catalog.js";
import { columnWidthChoices } from "../../src/commands/set-width.js";
import type { DesignWall } from "../../src/design.js";
import type { Design } from "../../src/design.js";
import {
  positionActionsFor,
  type ExtendOffer,
} from "../../src/queries/position-actions.js";
import { validateDesignForCatalog } from "../../src/validate-design.js";
import {
  derivePlacementRecords,
  type PlacementRecord,
} from "../../src/void-engine.js";
import {
  columnExtentMm,
  extendWorldOf,
  FUND_FROM,
  gapBeside,
  growTo,
  MOVE_SIDES,
  offersFor,
  type ExtendWorld,
} from "../support/extend-offers.js";
import { createFakeProbe } from "../support/fake-probe.js";
import { pairsAddedBy } from "../support/frame-overlap-pairs.js";
import {
  clearing,
  fixtureWorld,
  hoodPlacement,
  type FixtureColumn,
} from "../support/move-fixtures.js";
import {
  applyEditorStep,
  editorStepArb,
  SAMPLE_KITCHENS,
} from "../support/move-sequences.js";
import {
  advancedBy,
  loadedWorld,
  type MoveWorld,
} from "../support/move-world.js";

const FIXTURE_START_MM = 300;

/** `X`, `widthMm` wide, with a cleared column of `gapMm` on `side` of it, on `wall`, and nothing else. */
function gapWorld(options: {
  readonly widthMm: number;
  readonly gapMm: number;
  readonly side: MoveSide;
  readonly wall?: DesignWall;
}): MoveWorld {
  const { widthMm, gapMm, side, wall = "A" } = options;
  const gapFirst = side === "lower";
  const xStart = FIXTURE_START_MM + (gapFirst ? gapMm : 0);
  const gapStart = gapFirst ? FIXTURE_START_MM : xStart + widthMm;
  const columns: FixtureColumn[] = [
    { id: "X", wall, alongMm: xStart + widthMm / 2, widthMm },
    { id: "G", wall, alongMm: gapStart + gapMm / 2, widthMm: gapMm },
  ];
  return clearing(fixtureWorld(columns), ["G-base", "G-wall"]);
}

function probeOf(world: ExtendWorld) {
  return createFakeProbe({ catalog: world.catalog });
}

describe("what the query publishes, exactly", () => {
  const world = extendWorldOf(
    gapWorld({ widthMm: 600, gapMm: 200, side: "higher" }),
  );
  const target = { kind: "placement", id: "X-base" } as const;

  it("carries no extend key at all without a probe, not even an undefined one", () => {
    const actions = positionActionsFor({ ...world, target });

    expect(actions).toBeDefined();
    expect(Object.keys(actions ?? {})).toStrictEqual(["move"]);
  });

  it("carries an extend key with a probe, an empty object where nothing abuts", () => {
    const lonely = extendWorldOf(
      loadedWorld(
        fixtureWorld([{ id: "X", alongMm: 600, widthMm: 600 }]).design,
      ),
    );

    const actions = positionActionsFor({
      ...lonely,
      target,
      probe: probeOf(lonely),
    });

    expect(actions?.extend).toStrictEqual({});
  });

  it("is undefined for a void and for an unknown placement, probe or not", () => {
    const probe = probeOf(world);

    expect(
      positionActionsFor({
        ...world,
        target: { kind: "void", id: "A|0.60|0" },
        probe,
      }),
    ).toBeUndefined();
    expect(
      positionActionsFor({
        ...world,
        target: { kind: "placement", id: "nowhere" },
        probe,
      }),
    ).toBeUndefined();
  });

  it("gives an offer exactly four keys, the funding side and three whole millimetre figures", () => {
    const offer = offersFor(world, "X-base").higher;

    expect(Object.keys(offer ?? {}).sort()).toStrictEqual([
      "fromMm",
      "fundFrom",
      "gapMm",
      "toMm",
    ]);
    const { fundFrom, ...millimetres } = offer ?? {};
    expect(fundFrom).toBe("right");
    for (const value of Object.values(millimetres)) {
      expect(Number.isInteger(value)).toBe(true);
    }
  });

  it("is deterministic and leaves its inputs untouched", () => {
    const designBefore = JSON.stringify(world.design);
    const columnsBefore = JSON.stringify([...world.columns.entries()]);

    const first = offersFor(world, "X-base");
    const second = offersFor(world, "X-base");

    expect(second).toStrictEqual(first);
    expect(JSON.stringify(world.design)).toBe(designBefore);
    expect(JSON.stringify([...world.columns.entries()])).toBe(columnsBefore);
  });
});

describe("the target is the widest width the command accepts, found by trying every whole millimetre", () => {
  const COLUMN_WIDTHS_MM = [200, 250, 300, 450, 600, 700, 730, 750, 790, 800];
  const GAPS_MM = [
    10, 20, 30, 40, 50, 60, 100, 130, 150, 200, 230, 250, 300, 400, 600, 1000,
  ];
  const SWEEP_CEILING_MM = 900;
  const SIDES: readonly MoveSide[] = ["lower", "higher"];

  function widestAcceptedMm(
    world: ExtendWorld,
    side: MoveSide,
    fromMm: number,
    gapMm: number,
  ): number | undefined {
    let widest: number | undefined;
    const lastMm = Math.min(fromMm + gapMm, SWEEP_CEILING_MM);
    for (let widthMm = fromMm + 1; widthMm <= lastMm; widthMm += 1) {
      if (growTo(world, "X-base", widthMm, FUND_FROM[side]).ok) {
        widest = widthMm;
      }
    }
    return widest;
  }

  it.each(COLUMN_WIDTHS_MM)(
    "offers on a %i mm column, on both sides, the widest accepted millimetre of every gap",
    (widthMm) => {
      let offered = 0;
      for (const side of SIDES) {
        for (const gapMm of GAPS_MM) {
          const world = extendWorldOf(gapWorld({ widthMm, gapMm, side }));
          expect(
            gapBeside(world, "X-base", side),
            `${side} ${String(gapMm)}`,
          ).toBeDefined();

          const offer = offersFor(world, "X-base")[side];

          const expectedMm = widestAcceptedMm(world, side, widthMm, gapMm);
          expect(offer?.toMm, `${side} gap ${String(gapMm)}`).toBe(expectedMm);
          if (offer) {
            offered += 1;
            expect(offer).toStrictEqual({
              fundFrom: FUND_FROM[side],
              fromMm: widthMm,
              toMm: offer.toMm,
              gapMm,
            });
          }
        }
      }
      // A column already at the ceiling must offer nothing, and every narrower one something.
      expect(offered > 0).toBe(widthMm < 800);
    },
  );

  it("never offers the other side's width: a gap on one side leaves the opposite side empty-handed", () => {
    for (const side of SIDES) {
      const world = extendWorldOf(gapWorld({ widthMm: 600, gapMm: 200, side }));
      const opposite = side === "lower" ? "higher" : "lower";

      const offers = offersFor(world, "X-base");

      expect(gapBeside(world, "X-base", opposite)).toBeUndefined();
      expect(offers[opposite]).toBeUndefined();
      expect(offers[side]).toStrictEqual({
        fundFrom: FUND_FROM[side],
        fromMm: 600,
        toMm: 800,
        gapMm: 200,
      });
    }
  });
});

describe("a half-millimetre edge never produces a fractional centre", () => {
  // `X` 701 mm wide at centre 650 stands on 299.5 to 1000.5, and its 99 mm gap on 1000.5 to 1099.5. A ladder width
  // grown from a half-millimetre edge lands the centre on a half millimetre, which the document cannot store.
  const oddWorld = (widthMm: number, gapMm: number): ExtendWorld => {
    const centreMm = FIXTURE_START_MM + Math.floor(widthMm / 2);
    const gapCentreMm = centreMm + widthMm / 2 + gapMm / 2;
    return extendWorldOf(
      clearing(
        fixtureWorld([
          { id: "X", alongMm: centreMm, widthMm },
          { id: "G", alongMm: gapCentreMm, widthMm: gapMm },
        ]),
        ["G-base", "G-wall"],
      ),
    );
  };

  it.each([
    [701, 99],
    [735, 65],
    [615, 185],
  ])(
    "offers nothing beside %i + %i mm, because the command refuses every width the gap could fund",
    (widthMm, gapMm) => {
      const world = oddWorld(widthMm, gapMm);
      expect(gapBeside(world, "X-base", "higher")).toBeDefined();

      let accepted = 0;
      for (let target = widthMm + 1; target <= widthMm + gapMm; target += 1) {
        if (growTo(world, "X-base", target, "right").ok) accepted += 1;
      }

      expect(accepted).toBe(0);
      expect(offersFor(world, "X-base")).toStrictEqual({});
    },
  );
});

describe("the offer reads the column's extent, not the selected member's width (backlog 322)", () => {
  // `C`'s base is 300 under a 500 wall cabinet: the column's extent is 500 and the gap beside it 400. The same
  // column reached by any of its members must say the same thing.
  const mixedColumn = (): ExtendWorld =>
    extendWorldOf(
      clearing(
        fixtureWorld([
          {
            id: "C",
            alongMm: 550,
            widthMm: 500,
            overrides: { base: { widthMm: 300 } },
          },
          { id: "G", alongMm: 1000, widthMm: 400 },
        ]),
        ["G-base", "G-wall"],
      ),
    );

  it("gives the base member and the wall member the same offer, from the extent", () => {
    const world = mixedColumn();

    expect(columnExtentMm(world, "C-base")).toBe(500);
    expect(offersFor(world, "C-base")).toStrictEqual(
      offersFor(world, "C-wall"),
    );
    expect(offersFor(world, "C-base").higher).toStrictEqual({
      fundFrom: "right",
      fromMm: 500,
      toMm: 800,
      gapMm: 400,
    });
  });

  it("spends the gap by the extent: the applied column ends flush at the target, with 100 mm of the gap left", () => {
    const world = mixedColumn();
    const toMm = offersFor(world, "C-base").higher?.toMm ?? 0;

    const result = growTo(world, "C-base", toMm, "right");

    expect(result.ok && result.effect).toMatchObject({
      emptyColumnWidthMm: 100,
    });
  });

  it("measures the extent of a mixed column that is wide where the base is narrow, from either member", () => {
    // The reverse: a 500 base under a 300 wall cabinet, the gap 120 mm. Extent 500, so 550 is the only reach.
    const world = extendWorldOf(
      clearing(
        fixtureWorld([
          {
            id: "C",
            alongMm: 550,
            widthMm: 500,
            overrides: { wall: { widthMm: 300 } },
          },
          { id: "G", alongMm: 860, widthMm: 120 },
        ]),
        ["G-base", "G-wall"],
      ),
    );

    expect(offersFor(world, "C-wall")).toStrictEqual(
      offersFor(world, "C-base"),
    );
    expect(offersFor(world, "C-base").higher).toStrictEqual({
      fundFrom: "right",
      fromMm: 500,
      toMm: 600,
      gapMm: 120,
    });
  });
});

describe("a hood column", () => {
  // A hood the width of its run, over a base with nothing else above it: the hood overhang case is not reached,
  // because an overhanging hood takes the neighbouring gap's column out of the frozen map (it is not empty).
  const hoodWorld = (): ExtendWorld =>
    extendWorldOf(
      clearing(
        fixtureWorld(
          [
            {
              id: "X",
              alongMm: 600,
              widthMm: 600,
              levels: { wall: undefined },
            },
            { id: "G", alongMm: 1150, widthMm: 500 },
          ],
          [hoodPlacement("X-hood", 600, 600)],
        ),
        ["G-base", "G-wall"],
      ),
    );

  it("offers the base the growth and the hood nothing: a hood is outside its column's width membership (ADR 0035 decision 6)", () => {
    const world = hoodWorld();

    expect(offersFor(world, "X-hood")).toStrictEqual({});
    expect(offersFor(world, "X-base").higher).toStrictEqual({
      fundFrom: "right",
      fromMm: 600,
      toMm: 800,
      gapMm: 500,
    });
  });

  it("re-centres the hood over the grown run, from the base's offer, without changing its width", () => {
    const world = hoodWorld();
    const offer = offersFor(world, "X-base").higher;

    const result = growTo(world, "X-base", offer?.toMm ?? 0, "right");

    const hood = result.ok
      ? result.design.placements.find(({ id }) => id === "X-hood")
      : undefined;
    expect(hood).toMatchObject({ alongMm: 700, body: { widthMm: 600 } });
  });
});

describe("a merged gap wider than 800 mm (ADR 0166)", () => {
  // Two adjacent cleared columns merge into one empty column, and 800 caps the cabinet, not the space.
  const mergedGapWorld = (): MoveWorld =>
    clearing(
      fixtureWorld([
        { id: "X", alongMm: 600, widthMm: 600 },
        { id: "G1", alongMm: 1100, widthMm: 400 },
        { id: "G2", alongMm: 1500, widthMm: 400 },
        { id: "G3", alongMm: 1900, widthMm: 400 },
      ]),
      ["G1-base", "G1-wall", "G2-base", "G2-wall", "G3-base", "G3-wall"],
    );

  it("shows one gap of 1 200 mm to the scan, and offers 800 with the whole width as the gap", () => {
    const world = extendWorldOf(mergedGapWorld());

    expect(gapBeside(world, "X-base", "higher")?.w).toBeCloseTo(1.2, 9);
    expect(offersFor(world, "X-base")).toStrictEqual({
      higher: { fundFrom: "right", fromMm: 600, toMm: 800, gapMm: 1200 },
    });
  });

  it("leaves a gap that is still a single column after the growth, and offers nothing more", () => {
    const before = mergedGapWorld();

    const result = growTo(extendWorldOf(before), "X-base", 800, "right");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const after = advancedBy(before, result);

    // The command splits the remainder at 800 mm; the reconcile the store runs re-merges it (ADR 0166), so the
    // 1 000 mm that is left is one gap again, and the column is at its ceiling.
    expect(gapBeside(extendWorldOf(after), "X-base", "higher")?.w).toBeCloseTo(
      1.0,
      9,
    );
    expect(offersFor(extendWorldOf(after), "X-base")).toStrictEqual({});
  });
});

describe("the offer lands on the side it names, on every wall, and spends only its own gap", () => {
  const WALLS: readonly DesignWall[] = ["A", "B", "C"];

  /** The along-wall span of the members of `X`, from the applied design's own placements. */
  function spanOfX(design: Design): { startMm: number; endMm: number } {
    const members = design.placements.filter(({ id }) => id.startsWith("X-"));
    return {
      startMm: Math.min(...members.map((p) => p.alongMm - p.body.widthMm / 2)),
      endMm: Math.max(...members.map((p) => p.alongMm + p.body.widthMm / 2)),
    };
  }

  describe.each(WALLS)("wall %s, with a gap on each side of X", (wall) => {
    // Left gap 200, X 600, right gap 300: the two offers have different gaps and different remainders.
    const build = (): MoveWorld =>
      clearing(
        fixtureWorld([
          { id: "L", wall, alongMm: 700, widthMm: 200 },
          { id: "X", wall, alongMm: 1100, widthMm: 600 },
          { id: "R", wall, alongMm: 1550, widthMm: 300 },
        ]),
        ["L-base", "L-wall", "R-base", "R-wall"],
      );

    it("offers each side its own gap", () => {
      expect(offersFor(extendWorldOf(build()), "X-base")).toStrictEqual({
        lower: { fundFrom: "left", fromMm: 600, toMm: 800, gapMm: 200 },
        higher: { fundFrom: "right", fromMm: 600, toMm: 800, gapMm: 300 },
      });
    });

    it.each(MOVE_SIDES)(
      "applying the %s offer moves that edge only and spends that gap only",
      (side) => {
        const before = build();
        const world = extendWorldOf(before);
        const offer = offersFor(world, "X-base")[side];
        const own = gapBeside(world, "X-base", side);
        const other = gapBeside(
          world,
          "X-base",
          side === "lower" ? "higher" : "lower",
        );
        const startedAt = spanOfX(world.design);

        const result = growTo(
          world,
          "X-base",
          offer?.toMm ?? 0,
          FUND_FROM[side],
        );

        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const grownBy = (offer?.toMm ?? 0) - (offer?.fromMm ?? 0);
        const endedAt = spanOfX(result.design);
        expect(endedAt).toStrictEqual(
          side === "lower"
            ? { startMm: startedAt.startMm - grownBy, endMm: startedAt.endMm }
            : { startMm: startedAt.startMm, endMm: startedAt.endMm + grownBy },
        );
        expect(result.effect).toMatchObject({ emptyColumnKey: own?.key });
        const after = advancedBy(before, result);
        const otherAfter = after.recordedColumns.get(other?.key ?? "");
        expect(otherAfter?.w).toBe(other?.w);
      },
    );
  });
});

describe("applying an offer, over every gap a generated room reaches once one column is cleared", () => {
  interface Tally {
    offered: number;
    byWall: Record<string, number>;
    bySide: Record<string, number>;
    byKitchenWall: Set<string>;
  }

  function shapeOf(kitchen: string): string {
    if (kitchen.includes('"shape":"U"')) return "U";
    if (kitchen.includes('"shape":"linear"')) return "linear";
    return kitchen.includes('"cornerDirection":"right"') ? "L-right" : "L";
  }

  function issueKeys(design: Design, world: MoveWorld): string[] {
    return validateDesignForCatalog(design, world.catalog).map(
      ({ code, path }) => `${code} ${path}`,
    );
  }

  /** The run's own end that is not growing stays where the stored millimetres had it: read from `alongMm` and
   *  `widthMm` alone, so it does not share `alongWallM` with the production scan. A hood overhangs and is left out. */
  function expectTheFarEdgeHolds(
    before: MoveWorld,
    after: MoveWorld,
    record: PlacementRecord,
    side: MoveSide,
    label: string,
  ): void {
    const memberIds = membersOf(before, record);
    const edgesBefore = storedEdgesOf(before, memberIds);
    const edgesAfter = storedEdgesOf(after, memberIds);
    if (side === "lower") {
      expect(edgesAfter.endMm, label).toBe(edgesBefore.endMm);
      expect(edgesAfter.startMm, label).toBeLessThan(edgesBefore.startMm);
    } else {
      expect(edgesAfter.startMm, label).toBe(edgesBefore.startMm);
      expect(edgesAfter.endMm, label).toBeGreaterThan(edgesBefore.endMm);
    }
  }

  /** The column's width members as they stood before: a resize re-keys the column, so they are found once. */
  function membersOf(world: MoveWorld, record: PlacementRecord): Set<string> {
    return new Set(
      world.records
        .filter(
          ({ col, kind }) => col === record.col && kind !== EXTRACTOR_HOOD_KIND,
        )
        .map(({ id }) => id),
    );
  }

  function storedEdgesOf(
    world: MoveWorld,
    memberIds: ReadonlySet<string>,
  ): { startMm: number; endMm: number } {
    const members = world.design.placements.filter(({ id }) =>
      memberIds.has(id),
    );
    return {
      startMm: Math.min(...members.map((p) => p.alongMm - p.body.widthMm / 2)),
      endMm: Math.max(...members.map((p) => p.alongMm + p.body.widthMm / 2)),
    };
  }

  /** AC-E4: a hood keeps its own width. */
  function expectEveryHoodKeepsItsWidth(
    before: MoveWorld,
    after: MoveWorld,
    record: PlacementRecord,
    label: string,
  ): void {
    const hoods = before.records.filter(
      ({ col, kind }) => col === record.col && kind === EXTRACTOR_HOOD_KIND,
    );
    for (const hood of hoods) {
      const grown = after.design.placements.find(({ id }) => id === hood.id);
      expect(grown?.body.widthMm, `${label} hood ${hood.id}`).toBe(
        hood.widthMm,
      );
    }
  }

  function checkOffer(
    before: MoveWorld,
    placementId: string,
    side: MoveSide,
    offer: ExtendOffer,
    tally: Tally,
  ): void {
    const label = `${placementId} ${side}`;
    const world = extendWorldOf(before);
    const gap = gapBeside(world, placementId, side);
    const record = before.records.find(({ id }) => id === placementId);
    const result = growTo(world, placementId, offer.toMm, offer.fundFrom);
    if (!result.ok || !gap || !record)
      throw new Error(`${label} not applicable`);
    const after = advancedBy(before, result);

    expectTheFarEdgeHolds(before, after, record, side, label);
    expectEveryHoodKeepsItsWidth(before, after, record, label);
    expect(result.effect, label).toMatchObject({
      emptyColumnKey: gap.key,
      emptyColumnWidthMm: offer.gapMm - (offer.toMm - offer.fromMm),
    });
    expect(columnExtentMm(extendWorldOf(after), placementId), label).toBe(
      offer.toMm,
    );
    expect(pairsAddedBy(before.records, after.records), label).toStrictEqual(
      [],
    );
    for (const placement of after.design.placements) {
      expect(
        Number.isInteger(placement.alongMm),
        `${label} ${placement.id}`,
      ).toBe(true);
    }
    const introduced = issueKeys(after.design, after).filter(
      (key) => !issueKeys(before.design, before).includes(key),
    );
    expect(introduced, label).toStrictEqual([]);
    expect(derivePlacementRecords(after.design, after.catalog).length).toBe(
      before.records.length,
    );

    const next = positionActionsFor({
      ...extendWorldOf(after),
      target: { kind: "placement", id: placementId },
      probe: probeOf(extendWorldOf(after)),
    })?.extend?.[side];
    // Idempotence: the offer taken, the widest accepted width was reached, so the same side offers nothing more.
    expect(next, label).toBeUndefined();
    tally.offered += 1;
    tally.byWall[record.wall] = (tally.byWall[record.wall] ?? 0) + 1;
    tally.bySide[side] = (tally.bySide[side] ?? 0) + 1;
  }

  it("lands on the named side, spends its own gap, adds no frame overlap and no validation issue, and is not offered twice", () => {
    const tally: Tally = {
      offered: 0,
      byWall: {},
      bySide: {},
      byKitchenWall: new Set(),
    };
    for (const { world: room, label: kitchen } of SAMPLE_KITCHENS) {
      for (let index = 0; index < room.records.length; index += 1) {
        const cleared = applyEditorStep(room, {
          kind: "clearColumn",
          pick: index,
          aux: 0,
        });
        if (cleared === room) continue;
        const world = extendWorldOf(cleared);
        for (const record of cleared.records) {
          const sides = MOVE_SIDES.filter((side) =>
            gapBeside(world, record.id, side),
          );
          if (sides.length === 0) continue;
          const extend = positionActionsFor({
            ...world,
            target: { kind: "placement", id: record.id },
            probe: probeOf(world),
          })?.extend;
          for (const side of sides) {
            const offer = extend?.[side];
            if (!offer) continue;
            checkOffer(cleared, record.id, side, offer, tally);
            tally.byKitchenWall.add(`${shapeOf(kitchen)} ${record.wall}`);
          }
        }
      }
    }

    // Floors: the sweep must reach several walls and both sides, or it proves nothing about them.
    expect(tally.offered).toBeGreaterThan(30);
    expect(Object.keys(tally.byWall).sort()).toStrictEqual(["A", "B", "C"]);
    expect(tally.bySide["lower"]).toBeGreaterThan(5);
    expect(tally.bySide["higher"]).toBeGreaterThan(5);
    // Each wall of each room shape the product draws, the right-hand L included: on those the domain's +along is
    // the screen's other way, which is where a mapped-backwards side would hide.
    for (const reached of [
      "L A",
      "L B",
      "L-right A",
      "L-right B",
      "U A",
      "U B",
      "U C",
    ]) {
      expect(tally.byKitchenWall.has(reached), reached).toBe(true);
    }
  });
});

describe("the catalogue's own rows, not only the 'fit' fixtures", () => {
  const GAPS_MM = [20, 30, 50, 100, 130, 200, 250, 300, 400, 700];

  function widestAcceptedMm(
    world: ExtendWorld,
    id: string,
    fromMm: number,
    gapMm: number,
  ): number | undefined {
    let widest: number | undefined;
    for (let widthMm = fromMm + 1; widthMm <= fromMm + gapMm; widthMm += 1) {
      if (growTo(world, id, widthMm, "right").ok) widest = widthMm;
    }
    return widest;
  }

  function sinkWorld(gapMm: number): ExtendWorld {
    return extendWorldOf(
      clearing(
        fixtureWorld([
          {
            id: "X",
            alongMm: 600,
            widthMm: 600,
            levels: { base: "base-sink" },
          },
          { id: "G", alongMm: 900 + gapMm / 2, widthMm: gapMm },
        ]),
        ["G-base", "G-wall"],
      ),
    );
  }

  function pantryWorld(gapMm: number): ExtendWorld {
    const pantry = {
      id: "T",
      wall: "A" as const,
      alongMm: 600,
      y0Mm: 0,
      body: { buildId: "tall-pantry", widthMm: 600, heightMm: 2200 },
    };
    return extendWorldOf(
      clearing(
        fixtureWorld(
          [{ id: "G", alongMm: 900 + gapMm / 2, widthMm: gapMm }],
          [pantry],
        ),
        ["G-base", "G-wall"],
      ),
    );
  }

  it.each([
    ["a sink base", sinkWorld, "X-base"],
    ["a pantry column", pantryWorld, "T"],
  ] as const)(
    "%s is offered the widest millimetre its command accepts, over a spread of gaps",
    (_label, build, id) => {
      let offered = 0;
      for (const gapMm of GAPS_MM) {
        const world = build(gapMm);
        expect(
          gapBeside(world, id, "higher"),
          `gap ${String(gapMm)}`,
        ).toBeDefined();

        const offer = offersFor(world, id).higher;

        expect(offer?.toMm, `gap ${String(gapMm)}`).toBe(
          widestAcceptedMm(world, id, 600, gapMm),
        );
        if (offer) offered += 1;
      }
      expect(offered).toBeGreaterThanOrEqual(7);
    },
  );
});

describe("over random editor sessions, the offer is the widest accepted whole millimetre", () => {
  const SWEEP_CEILING_MM = 900;

  function judge(world: MoveWorld, tally: { checked: number }): void {
    const extendWorld = extendWorldOf(world);
    for (const record of world.records) {
      const target = { kind: "placement", id: record.id } as const;
      const choices = columnWidthChoices({ ...extendWorld, target });
      const isStepped =
        choices !== undefined &&
        choices.notResizable === undefined &&
        choices.widthRangesMm.some((range) => range.minMm < range.maxMm);
      const sides = MOVE_SIDES.filter((side) =>
        gapBeside(extendWorld, record.id, side),
      );
      if (sides.length === 0) continue;
      const extend = positionActionsFor({
        ...extendWorld,
        target,
        probe: probeOf(extendWorld),
      })?.extend;
      for (const side of sides) {
        const gap = gapBeside(extendWorld, record.id, side);
        const fromMm = columnExtentMm(extendWorld, record.id);
        const gapMm = Math.round((gap?.w ?? 0) * 1000);
        let widest: number | undefined;
        for (
          let widthMm = fromMm + 1;
          isStepped && widthMm <= Math.min(fromMm + gapMm, SWEEP_CEILING_MM);
          widthMm += 1
        ) {
          if (growTo(extendWorld, record.id, widthMm, FUND_FROM[side]).ok) {
            widest = widthMm;
          }
        }
        expect(extend?.[side]?.toMm, `${record.id} ${side}`).toBe(widest);
        tally.checked += 1;
      }
    }
  }

  it("holds in every state the sample rooms reach by deleting, clearing, inserting, resizing and moving", () => {
    const tally = { checked: 0 };
    fc.assert(
      fc.property(
        fc.constantFrom(...SAMPLE_KITCHENS),
        fc.array(editorStepArb, { minLength: 4, maxLength: 12 }),
        (kitchen, steps) => {
          let world = kitchen.world;
          for (const step of steps) world = applyEditorStep(world, step);
          judge(world, tally);
        },
      ),
      { seed: 20_261_205, numRuns: 25 },
    );

    expect(tally.checked).toBeGreaterThan(50);
  });
});
