// M15 §9's properties for the move (AC-M1 to AC-M5, AC-M8, AC-M9, AC-M14, AC-M15), swept two ways: over every
// placement and both sides of a fixed sample of generated rooms, and over random editor sessions started from
// those rooms. A generated room alone never holds an offset member, a hood over a neighbour or a gap on both
// sides (M15 §11), and its sessions never reach the hood, third-column and footprint refusals either (measured,
// ADR 0152 decision 1.5), so the hand-built runs swept in front of the sessions are what falsify those claims.
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { priceDesign } from "../../src/pricing/price-design.js";
import { SAMPLE_PRICE_BOOK } from "../../src/pricing/sample-price-book.js";
import { validateDesignForCatalog } from "../../src/validate-design.js";
import { NOTHING_DISABLED } from "../support/availability.js";
import { MEASURED_DEEPENING_ROWS } from "../support/deepening-rows.js";
import {
  clearing,
  fixtureWorld,
  hoodBesideBareBases,
} from "../support/move-fixtures.js";
import { classifyMove, REFUSAL_OF_CLASS } from "../support/move-oracle.js";
import {
  expectAcceptedMoveSound,
  moveOf,
  Tally,
} from "../support/move-properties.js";
import {
  applyEditorStep,
  chosen,
  editorStepArb,
  SAMPLE_KITCHENS,
} from "../support/move-sequences.js";
import { advancedBy, type MoveWorld } from "../support/move-world.js";
import type { PlacementRecord } from "../../src/void-engine.js";

const SIDES = ["lower", "higher"] as const;
const SEQUENCE_SEED = 20_261_204;
const SEQUENCE_RUNS = 150;
const SEQUENCE_LENGTH = 16;
const CHECKS_PER_STATE = 6;

describe("over a fixed sample of generated rooms, every placement and both sides", () => {
  const tally = new Tally();
  const unexpected: string[] = [];

  it("accepts every ordinary move and refuses every other for the reason the document gives (AC-M14, AC-M5, AC-M6)", () => {
    for (const { label, world } of SAMPLE_KITCHENS) {
      for (const record of world.records) {
        for (const towards of SIDES) {
          const result = moveOf(world, record.id, towards);
          const verdict = classifyMove(world, record, towards);
          const expectedRefusal = REFUSAL_OF_CLASS[verdict.kind];
          const name = `${label}: ${record.id} ${towards} (${verdict.kind})`;
          if (result.ok) {
            expect(expectedRefusal, name).toBeUndefined();
            expectAcceptedMoveSound(world, record, towards, result, tally);
            continue;
          }
          expect(result.design, name).toBe(world.design);
          if (expectedRefusal !== undefined) {
            expect(result.reason.code, name).toBe(expectedRefusal);
            tally.hit(result.reason.code);
          } else {
            unexpected.push(`${name} -> ${result.reason.code}`);
          }
        }
      }
    }

    expect(unexpected, "refusals of an ordinary move, by code").toEqual([]);
  });

  it("reaches every arm it claims to sweep, with a floor per arm", () => {
    const floors: Readonly<Record<string, number>> = {
      "occupied-neighbour": 100,
      "gap-neighbour": 20,
      "gap-facts-checked": 10,
      "equal-widths": 100,
      "unequal-widths": 100,
      "hood-travelled": 50,
      "no-merge": 100,
      "moved-back": 100,
      MOVE_NO_NEIGHBOUR: 20,
      jump: 100,
      MOVE_ACROSS_CORNER_WIDTH_DIFFERS: 30,
      MOVE_CORNER_IS_STRUCTURAL: 100,
      ...Object.fromEntries(
        ["A", "B", "C"].flatMap((wall) =>
          ["600", "700"].map((depth) => [`wall-${wall}@${depth}`, 20]),
        ),
      ),
    };
    for (const [arm, floor] of Object.entries(floors)) {
      expect(
        tally.count(arm),
        `${arm}: ${tally.report()}`,
      ).toBeGreaterThanOrEqual(floor);
    }
  });

  it("changes no price line, by placement, on any accepted move (AC-M4)", () => {
    let priced = 0;
    for (const { world } of SAMPLE_KITCHENS) {
      const before = pricesOf(world);
      for (const record of world.records) {
        for (const towards of SIDES) {
          const result = moveOf(world, record.id, towards);
          if (!result.ok || before === undefined) continue;
          expect(
            pricesOf(advancedBy(world, result)),
            `${record.id} ${towards}`,
          ).toEqual(before);
          priced += 1;
        }
      }
    }
    expect(priced).toBeGreaterThan(100);
  });
});

/** Cabinet lines by placement (display order follows position, which a move changes), the rest in order, and the
 *  total; `undefined` where the sample book cannot price the kitchen. */
function pricesOf(world: MoveWorld) {
  const result = priceDesign({
    deepeningRows: MEASURED_DEEPENING_ROWS,
    availability: NOTHING_DISABLED,
    design: world.design,
    catalog: world.catalog,
    book: SAMPLE_PRICE_BOOK,
    pricingVersion: SAMPLE_PRICE_BOOK.version,
  });
  if (!result.ok) return undefined;
  const lines = result.priced.lines;
  return {
    totalMinor: result.priced.totalMinor,
    cabinet: Object.fromEntries(
      lines.flatMap((line) =>
        line.kind === "cabinet" ? [[line.placementId, line]] : [],
      ),
    ),
    rest: lines.filter((line) => line.kind !== "cabinet"),
  };
}

interface ShapeStart {
  readonly label: string;
  readonly world: MoveWorld;
  /** The answer to every placement moved towards each side, counted by outcome. */
  readonly outcomes: Readonly<Record<string, number>>;
}

/** Backlog 4: an 800 mm base under two 400 mm uppers, so a third column stands across any pair that includes it. */
function aBaseUnderTwoNarrowerUppers(): MoveWorld {
  return fixtureWorld([
    { id: "N", alongMm: 500, widthMm: 600 },
    { id: "A800", alongMm: 1200, widthMm: 800, levels: { wall: undefined } },
    { id: "U1", alongMm: 1000, widthMm: 400, levels: { base: undefined } },
    { id: "U2", alongMm: 1400, widthMm: 400, levels: { base: undefined } },
    { id: "M", alongMm: 1900, widthMm: 600 },
  ]);
}

/** X keeps a wall-row opening and its frozen footprint is 1.2 m against 0.6 m of members. The validator refuses
 *  such a map in a saved document (it overlaps its neighbours' extents), so it is built through the command's
 *  `columns` input and no session reaches it. */
function aFootprintWiderThanItsMembers(): MoveWorld {
  const world = clearing(
    fixtureWorld([
      { id: "O", alongMm: 300, widthMm: 600 },
      { id: "X", alongMm: 1200, widthMm: 600 },
      { id: "Y", alongMm: 1800, widthMm: 600 },
      { id: "Z", alongMm: 2400, widthMm: 600 },
    ]),
    ["X-wall"],
  );
  const keyX = world.records.find((record) => record.id === "X-base")?.col;
  const footprint = keyX && world.recordedColumns.get(keyX);
  if (!keyX || !footprint) throw new Error("fixture: X holds no frozen extent");
  const recordedColumns = new Map(world.recordedColumns).set(keyX, {
    ...footprint,
    w: 1.2,
  });
  return { ...world, recordedColumns };
}

/** The runs whose answers a generated room never decides: a hood carried over a frame or a gap, a third column
 *  across the pair, an opening a wider footprint would carry over a body. Each is swept whole before any step. */
const SESSION_SHAPE_STARTS: readonly ShapeStart[] = [
  {
    label: "a hood between bare bases, beside a cabinet and a gap",
    world: hoodBesideBareBases(),
    outcomes: { MOVE_NO_NEIGHBOUR: 2, MOVE_HOOD_OVERLAPS: 10 },
  },
  {
    label: "an 800 mm base under two 400 mm uppers",
    world: aBaseUnderTwoNarrowerUppers(),
    outcomes: { MOVE_NO_NEIGHBOUR: 4, MOVE_COLUMNS_NOT_ALIGNED: 10 },
  },
];

const CRAFTED_SHAPE_START: ShapeStart = {
  label: "a frozen footprint wider than its members",
  world: aFootprintWiderThanItsMembers(),
  outcomes: { MOVE_NO_NEIGHBOUR: 7, MOVE_COLUMNS_NOT_ALIGNED: 7 },
};

describe("over random editor sessions from those rooms", () => {
  it("keeps every claim true of every accepted move, in any state a session reaches (AC-M1 to AC-M9, AC-M15)", () => {
    const tally = new Tally();
    for (const { label, world } of SESSION_SHAPE_STARTS) {
      expect(
        validateDesignForCatalog(world.design, world.catalog),
        label,
      ).toEqual([]);
    }
    for (const start of [...SESSION_SHAPE_STARTS, CRAFTED_SHAPE_START]) {
      sweepEveryMove(start, tally);
    }
    fc.assert(
      fc.property(
        fc.constantFrom(...SAMPLE_KITCHENS, ...SESSION_SHAPE_STARTS),
        fc.array(editorStepArb, { maxLength: SEQUENCE_LENGTH }),
        fc.array(fc.tuple(fc.nat(10_000), fc.boolean()), {
          minLength: 1,
          maxLength: CHECKS_PER_STATE,
        }),
        (kitchen, steps, probes) => {
          let world = kitchen.world;
          for (const step of steps) {
            world = applyEditorStep(world, step);
            checkSomeMoves(world, probes, tally);
          }
        },
      ),
      { seed: SEQUENCE_SEED, numRuns: SEQUENCE_RUNS },
    );

    for (const arm of [
      "gap-neighbour",
      "gap-facts-checked",
      "occupied-neighbour",
      "equal-widths",
      "unequal-widths",
      "merge-fired",
      "no-merge",
      "moved-back",
      "hood-travelled",
    ]) {
      expect(tally.count(arm), `${arm}: ${tally.report()}`).toBeGreaterThan(0);
    }
  });
});

/** Every placement towards each side: an accepted move owes every claim, and the refusals are exactly the ones the
 *  run was built to decide, so a refusal switched off turns an outcome count red. */
function sweepEveryMove(start: ShapeStart, tally: Tally): void {
  const outcomes: Record<string, number> = {};
  for (const record of start.world.records) {
    for (const towards of SIDES) {
      const result = moveOf(start.world, record.id, towards);
      const outcome = result.ok ? "accepted" : result.reason.code;
      outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
      if (result.ok) {
        expectAcceptedMoveSound(start.world, record, towards, result, tally);
      }
    }
  }
  expect(outcomes, start.label).toEqual(start.outcomes);
}

function checkSomeMoves(
  world: MoveWorld,
  probes: readonly (readonly [number, boolean])[],
  tally: Tally,
): void {
  for (const [pick, isHigher] of probes) {
    const record = chosen(world.records, pick);
    if (!record) continue;
    const towards = isHigher ? "higher" : "lower";
    const result = moveOf(world, record.id, towards);
    if (result.ok) {
      expectAcceptedMoveSound(world, record, towards, result, tally);
    } else {
      expect(result.design).toBe(world.design);
      expectRefusalIsTheDocumentsReason(
        world,
        record,
        towards,
        result.reason.code,
      );
      tally.hit(result.reason.code);
    }
  }
}

/** What a session may refuse that a document's geometry alone does not: a hood the move would carry over a
 *  frame, a half millimetre, a key that is taken. Anything else refused is a classed refusal and must name it. */
const REFUSALS_BEYOND_THE_DOCUMENTS_CLASS = [
  "MOVE_HOOD_OVERLAPS",
  "NON_INTEGER_MILLIMETRES",
  "MOVE_KEY_COLLISION",
];

function expectRefusalIsTheDocumentsReason(
  world: MoveWorld,
  record: PlacementRecord,
  towards: "lower" | "higher",
  code: string,
): void {
  const expected = REFUSAL_OF_CLASS[classifyMove(world, record, towards).kind];
  const name = `${record.id} ${towards} refused ${code}`;
  if (expected === undefined) {
    expect(REFUSALS_BEYOND_THE_DOCUMENTS_CLASS, name).toContain(code);
  } else {
    expect(code, name).toBe(expected);
  }
}
