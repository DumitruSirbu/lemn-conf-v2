// Adversarial pass over ADR 0193, the editor's side: what the commands do with a kitchen that was generated with a
// cabinet over each column. The generator's own cases are in `over-the-tall-columns.test.ts` and
// `over-the-tall-columns.adversarial.test.ts`. Here a customer changes the kitchen: the cabinet depth, the column's
// width, the column, the cabinet.
//
// The cabinet depth is the one the rule fixes at the cabinet-depth line (ADR 0193 decision 4): at the 600 mm setting a
// column's cabinet is built 600 deep and the fridge's 700, never the other way round.
import { describe, expect, it } from "vitest";

import { insertBody } from "../../src/commands/insert-body.js";
import { positionActionsFor } from "../../src/queries/position-actions.js";
import { removePlacement } from "../../src/commands/remove-placement.js";
import { columnWidthChoices, setWidth } from "../../src/commands/set-width.js";
import { setCabinetDepth } from "../../src/commands/set-cabinet-depth.js";
import { columnBuildDepthMm } from "../../src/cabinet-depth-rule.js";
import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  derivePlacementRecords,
  generateKitchen,
  isPushToOpen,
  priceDesign,
  validateDesignForCatalog,
  type Design,
  type DesignPlacement,
  type DesignRoom,
  type PlacementRecord,
} from "../../src/index.js";
import { SAMPLE_PRICE_BOOK } from "../../src/pricing/sample-price-book.js";
import { WALL_FRONT_ASSEMBLY_MM } from "../../src/worktop-depth.js";
import { NOTHING_DISABLED } from "../support/availability.js";
import { MEASURED_DEEPENING_ROWS } from "../support/deepening-rows.js";
import {
  createFakeProbe,
  createFakeProbeFactory,
} from "../support/fake-probe.js";
import { overlappingFramePairs } from "../support/frame-overlap-pairs.js";
import {
  advance,
  createWorld,
  type KitchenWorld,
} from "../support/kitchen-world.js";

const COLUMN_BUILD_IDS: readonly string[] = ["tall-pantry", "tall-oven-tower"];
const FRIDGE_BUILD_ID = "fridge-free";
const COLUMN_TOP_MM = 2200;
const MM_PER_M = 1000;
const DEPTHS_MM = [600, 700] as const;
const GENERATED_AT = "2026-12-06T12:00:00.000Z";
/** After the generation, as a customer's edit is, so the document's timestamps stay in order. */
const EDITED_AT = "2026-12-07T09:00:00.000Z";

const L_WITH_COLUMNS: DesignRoom = {
  shape: "L",
  widthMm: 5200,
  depthMm: 3000,
  heightMm: 2900,
};
const U_WITH_COLUMNS_ON_B_AND_C: DesignRoom = {
  shape: "U",
  widthMm: 3600,
  depthMm: 3000,
  wallCMm: 3000,
  heightMm: 2900,
};

function generated(room: DesignRoom, cabinetDepthMm: number): Design {
  const result = generateKitchen({
    room,
    occurredAt: GENERATED_AT,
    probeAt: createFakeProbeFactory(),
    newKitchenSettings: { cabinetDepthMm },
  });
  if (!result.ok) throw new Error(`${JSON.stringify(room)} did not compose`);
  return result.design;
}

function worldOf(design: Design): KitchenWorld {
  return createWorld(
    design,
    buildKitchenLBodyCatalog(cabinetDepthMmOf(design)),
  );
}

function columnsOf(design: Design): readonly DesignPlacement[] {
  return design.placements.filter(({ body }) =>
    COLUMN_BUILD_IDS.includes(body.buildId),
  );
}

/** The one body on the column's wall that stands on its top and overlaps its span; fails the test if there is not one. */
function cabinetOver(design: Design, body: DesignPlacement): DesignPlacement {
  const topMm = body.y0Mm + body.body.heightMm;
  const over = design.placements.filter(
    (other) =>
      other.wall === body.wall &&
      other.y0Mm >= topMm - 1 &&
      other.alongMm - other.body.widthMm / 2 <
        body.alongMm + body.body.widthMm / 2 &&
      other.alongMm + other.body.widthMm / 2 >
        body.alongMm - body.body.widthMm / 2,
  );
  expect(over, `${body.id} on ${body.wall}`).toHaveLength(1);
  const [cabinet] = over;
  if (cabinet === undefined) throw new Error("unreachable");
  return cabinet;
}

function builtDepthMmOf(
  records: readonly PlacementRecord[],
  placementId: string,
): number {
  const record = records.find(({ id }) => id === placementId);
  if (record === undefined) throw new Error(`no record for ${placementId}`);
  return Math.round(record.frame.d * MM_PER_M) + WALL_FRONT_ASSEMBLY_MM;
}

function setDepth(design: Design, cabinetDepthMm: number): Design {
  const result = setCabinetDepth({
    design,
    catalogAt: buildKitchenLBodyCatalog,
    cabinetDepthMm,
    probeAt: createFakeProbeFactory(),
    occurredAt: EDITED_AT,
  });
  if (!result.ok) {
    throw new Error(
      `setting ${String(cabinetDepthMm)} refused: ${result.reason.code}`,
    );
  }
  return result.design;
}

describe("changing the cabinet depth of a generated kitchen keeps the cabinets over the columns at the cabinet-depth line", () => {
  const ROOMS: readonly [string, DesignRoom][] = [
    ["an L", L_WITH_COLUMNS],
    ["a U", U_WITH_COLUMNS_ON_B_AND_C],
  ];

  it.each(
    ROOMS.flatMap(([name, room]) =>
      DEPTHS_MM.map((from) => [name, from, room] as const),
    ),
  )(
    "builds %s, generated at %i mm, to the line at both settings after a round trip, and the fridge's to 700 at both",
    (_name, generatedAt, room) => {
      const other = generatedAt === 600 ? 700 : 600;
      const there = setDepth(generated(room, generatedAt), other);
      const back = setDepth(there, generatedAt);

      for (const [design, setting] of [
        [there, other],
        [back, generatedAt],
      ] as const) {
        const records = derivePlacementRecords(
          design,
          buildKitchenLBodyCatalog(setting),
        );
        const columns = columnsOf(design);
        expect(columns.length).toBeGreaterThan(0);
        for (const column of columns) {
          expect(
            builtDepthMmOf(records, cabinetOver(design, column).id),
            `${column.id} at ${String(setting)}`,
          ).toBe(
            columnBuildDepthMm({
              cabinetDepthMm: setting,
              hasFullHeightUnder: true,
              hasDeepWallBodyUnder: false,
            }),
          );
        }
        const fridge = design.placements.find(
          ({ body }) => body.buildId === FRIDGE_BUILD_ID,
        );
        if (fridge !== undefined) {
          expect(
            builtDepthMmOf(records, cabinetOver(design, fridge).id),
            `the fridge's at ${String(setting)}`,
          ).toBe(700);
        }
        expect(
          validateDesignForCatalog(design, buildKitchenLBodyCatalog(setting)),
        ).toEqual([]);
      }
    },
  );

  it("is the kitchen generated at the other setting, cabinet for cabinet, after a round trip through both", () => {
    for (const [, room] of ROOMS) {
      for (const generatedAt of DEPTHS_MM) {
        const other = generatedAt === 600 ? 700 : 600;
        const back = setDepth(
          setDepth(generated(room, generatedAt), other),
          generatedAt,
        );
        const geometry = (design: Design) =>
          design.placements
            .filter(
              ({ y0Mm, body }) =>
                y0Mm >= COLUMN_TOP_MM && body.buildId === "wall-cabinet",
            )
            .map(({ wall, alongMm, y0Mm, body }) =>
              JSON.stringify([
                wall,
                alongMm,
                y0Mm,
                body.widthMm,
                body.heightMm,
              ]),
            )
            .sort();

        expect(geometry(back)).toEqual(geometry(generated(room, generatedAt)));
      }
    }
  });
});

describe("deleting what a generated kitchen hangs over a column", () => {
  const world = worldOf(generated(L_WITH_COLUMNS, 600));
  const column = (() => {
    const [first] = columnsOf(world.design);
    if (first === undefined) throw new Error("the room has no column");
    return first;
  })();

  function removed(target: DesignPlacement) {
    const result = removePlacement({
      design: world.design,
      catalog: world.catalog,
      target: { kind: "placement", id: target.id },
      occurredAt: EDITED_AT,
    });
    if (!result.ok) throw new Error(`refused ${result.reason.code}`);
    return advance(world, result.design);
  }

  it("deletes the cabinet to exactly one opening of the column's own width, from 2200, never two stubs", () => {
    const cabinet = cabinetOver(world.design, column);

    const after = removed(cabinet);
    const openings = after.voids.filter(
      ({ col, y0 }) =>
        col === columnKeyOf(world, column) &&
        y0 >= COLUMN_TOP_MM / MM_PER_M - 0.01,
    );

    expect(openings).toHaveLength(1);
    expect(openings[0]?.y0).toBeCloseTo(COLUMN_TOP_MM / MM_PER_M, 6);
    expect(openings[0]?.h).toBeCloseTo(0.4, 6);
    expect(openings[0]?.w).toBeCloseTo(column.body.widthMm / MM_PER_M, 6);
  });

  it("puts a cabinet of the same span back into that opening, so a deleted top can be restored", () => {
    const cabinet = cabinetOver(world.design, column);
    const after = removed(cabinet);
    const opening = after.voids.find(
      ({ col, y0 }) =>
        col === columnKeyOf(world, column) &&
        y0 >= COLUMN_TOP_MM / MM_PER_M - 0.01,
    );
    if (opening === undefined) throw new Error("no opening");

    const inserted = insertBody({
      design: after.design,
      catalog: after.catalog,
      columns: after.columns,
      voids: after.voids,
      target: { kind: "void", id: opening.id },
      buildId: "wall-cabinet",
      probe: createFakeProbe({ catalog: after.catalog }),
      occurredAt: EDITED_AT,
    });

    expect(inserted.ok).toBe(true);
    if (!inserted.ok) return;
    const restored = cabinetOver(inserted.design, column);
    expect(restored.body.widthMm).toBe(cabinet.body.widthMm);
    expect(restored.alongMm).toBe(cabinet.alongMm);
    expect(restored.y0Mm).toBe(cabinet.y0Mm);
    expect(restored.body.heightMm).toBe(cabinet.body.heightMm);
  });

  it("deletes a column without throwing, leaves its cabinet where it was, and leaves a design the catalogue accepts", () => {
    for (const target of columnsOf(world.design)) {
      const cabinet = cabinetOver(world.design, target);

      const after = removed(target);

      expect(after.design.placements.some(({ id }) => id === target.id)).toBe(
        false,
      );
      expect(
        after.design.placements.find(({ id }) => id === cabinet.id),
      ).toEqual(cabinet);
      expect(validateDesignForCatalog(after.design, after.catalog)).toEqual([]);
    }
  });
});

describe("resizing a generated column carries the cabinet over it", () => {
  it("widens or narrows the cabinet with the column, to the same span, wherever the resize is accepted", () => {
    let accepted = 0;
    for (const room of [L_WITH_COLUMNS, U_WITH_COLUMNS_ON_B_AND_C]) {
      for (const depth of DEPTHS_MM) {
        const world = worldOf(generated(room, depth));
        const pairsBefore = overlappingFramePairs(world.records);
        for (const column of columnsOf(world.design)) {
          const choices = columnWidthChoices({
            design: world.design,
            catalog: world.catalog,
            target: { kind: "placement", id: column.id },
          });
          for (const widthMm of choices?.sizesMm ?? []) {
            if (widthMm === column.body.widthMm) continue;
            const result = setWidth({
              design: world.design,
              catalog: world.catalog,
              columns: world.columns,
              target: { kind: "placement", id: column.id },
              widthMm,
              probe: createFakeProbe({ catalog: world.catalog }),
              occurredAt: EDITED_AT,
            });
            if (!result.ok) {
              continue;
            }
            accepted += 1;
            const resized = result.design.placements.find(
              ({ id }) => id === column.id,
            );
            if (resized === undefined) throw new Error("the column vanished");
            const cabinet = cabinetOver(result.design, resized);
            const label = `${JSON.stringify(room)} ${column.id} to ${String(widthMm)}`;

            expect(cabinet.body.widthMm, label).toBe(resized.body.widthMm);
            expect(cabinet.alongMm, label).toBe(resized.alongMm);
            const pairsAfter = overlappingFramePairs(
              derivePlacementRecords(result.design, world.catalog),
            );
            expect(
              [...pairsAfter].filter((pair) => !pairsBefore.has(pair)),
              label,
            ).toEqual([]);
          }
        }
      }
    }
    expect(accepted).toBeGreaterThanOrEqual(5);
  });
});

describe("the price and the look of a cabinet over a column", () => {
  const design = generated(L_WITH_COLUMNS, 600);
  const cabinets = [
    ...columnsOf(design),
    ...design.placements.filter(({ body }) => body.buildId === FRIDGE_BUILD_ID),
  ].map((column) => cabinetOver(design, column));
  const withoutThem: Design = {
    ...design,
    placements: design.placements.filter(
      ({ id }) => !cabinets.some((cabinet) => cabinet.id === id),
    ),
  };

  function linesOf(of: Design) {
    const result = priceDesign({
      deepeningRows: MEASURED_DEEPENING_ROWS,
      availability: NOTHING_DISABLED,
      design: of,
      catalog: buildKitchenLBodyCatalog(cabinetDepthMmOf(of)),
      book: SAMPLE_PRICE_BOOK,
      pricingVersion: SAMPLE_PRICE_BOOK.version,
      selections: of.settings,
    });
    if (!result.ok) throw new Error("did not price");
    return result.priced.lines;
  }

  it("adds one wall-cabinet line per cabinet, at its width, and no other cabinet line", () => {
    const before = linesOf(withoutThem).filter(
      ({ kind }) => kind === "cabinet",
    );
    const after = linesOf(design).filter(({ kind }) => kind === "cabinet");
    const added = after.filter(
      (line) =>
        line.kind === "cabinet" &&
        cabinets.some(({ id }) => id === line.placementId),
    );

    expect(cabinets.length).toBeGreaterThan(3);
    expect(after.length - before.length).toBe(cabinets.length);
    expect(added).toHaveLength(cabinets.length);
    for (const line of added) {
      if (line.kind !== "cabinet") continue;
      const cabinet = cabinets.find(({ id }) => id === line.placementId);
      expect(line.buildId).toBe("wall-cabinet");
      expect(line.widthMm).toBeGreaterThanOrEqual(
        cabinet?.body.widthMm ?? Infinity,
      );
      expect(line.amountMinor).toBeGreaterThan(0);
    }
  });

  it("raises the kitchen's price, and moves no other cabinet line", () => {
    const amountsOf = (of: Design) =>
      new Map(
        linesOf(of).flatMap((line) =>
          line.kind === "cabinet"
            ? [[line.placementId, line.amountMinor] as const]
            : [],
        ),
      );
    const before = amountsOf(withoutThem);
    const after = amountsOf(design);

    for (const [placementId, amountMinor] of before) {
      expect(after.get(placementId), placementId).toBe(amountMinor);
    }
    const total = (of: Design) =>
      linesOf(of).reduce((sum, line) => sum + line.amountMinor, 0);
    expect(total(design)).toBeGreaterThan(total(withoutThem));
  });

  it("opens every cabinet by its slot, whatever handle the kitchen wears, so no handle bar is built or billed", () => {
    for (const handle of ["steel", "black", "push"] as const) {
      const dressed: Design = {
        ...design,
        settings: { ...design.settings, handle },
      };
      const records = derivePlacementRecords(
        dressed,
        buildKitchenLBodyCatalog(cabinetDepthMmOf(dressed)),
      );
      for (const cabinet of cabinets) {
        const record = records.find(({ id }) => id === cabinet.id);
        if (record === undefined || cabinet.y0Mm < COLUMN_TOP_MM) continue;
        expect(
          isPushToOpen({
            y0Mm: cabinet.y0Mm,
            recordedHandle: record.handleMode,
            kitchenSettings: record.kitchenSettings,
            canHandle: record.canHandle,
          }),
          `${cabinet.id} under ${handle}`,
        ).toBe(true);
      }
    }
  });
});

function columnKeyOf(world: KitchenWorld, placement: DesignPlacement): string {
  const record = world.records.find(({ id }) => id === placement.id);
  if (record === undefined) throw new Error(`no record for ${placement.id}`);
  return record.col;
}

describe("extending a column that carries a cabinet into the space a neighbouring column left", () => {
  const ROOMS: readonly DesignRoom[] = [
    L_WITH_COLUMNS,
    U_WITH_COLUMNS_ON_B_AND_C,
    { shape: "linear", widthMm: 4400, depthMm: 3400, heightMm: 2600 },
  ];

  /** The world with a body and whatever the generator hung over it deleted, as a customer who clears a column does. */
  function withoutTheBodyAndItsCabinet(
    world: KitchenWorld,
    body: DesignPlacement,
  ): KitchenWorld {
    const cabinet = cabinetOver(world.design, body);
    return [body, cabinet].reduce((current, target) => {
      const result = removePlacement({
        design: current.design,
        catalog: current.catalog,
        target: { kind: "placement", id: target.id },
        occurredAt: EDITED_AT,
      });
      if (!result.ok) throw new Error(`refused ${result.reason.code}`);
      return advance(current, result.design);
    }, world);
  }

  it("applies every offer the editor makes, and the cabinet over the extended column widens with it to the same span", () => {
    let applied = 0;
    for (const room of ROOMS) {
      for (const depth of DEPTHS_MM) {
        const start = worldOf(generated(room, depth));
        for (const freed of columnsOf(start.design)) {
          const world = withoutTheBodyAndItsCabinet(start, freed);
          for (const neighbour of columnsOf(world.design)) {
            if (neighbour.id === freed.id) continue;
            const offers = positionActionsFor({
              design: world.design,
              catalog: world.catalog,
              columns: world.columns,
              target: { kind: "placement", id: neighbour.id },
              probe: createFakeProbe({ catalog: world.catalog }),
            })?.extend;
            for (const offer of Object.values(offers ?? {})) {
              const label = `${JSON.stringify(room)} at ${String(depth)}: ${neighbour.id} to ${String(offer.toMm)} from ${freed.id}`;
              const result = setWidth({
                design: world.design,
                catalog: world.catalog,
                columns: world.columns,
                target: { kind: "placement", id: neighbour.id },
                widthMm: offer.toMm,
                fundFrom: offer.fundFrom,
                probe: createFakeProbe({ catalog: world.catalog }),
                occurredAt: EDITED_AT,
              });

              expect(result.ok, label).toBe(true);
              if (!result.ok) continue;
              const widened = result.design.placements.find(
                ({ id }) => id === neighbour.id,
              );
              if (widened === undefined) throw new Error("the column vanished");
              const cabinet = cabinetOver(result.design, widened);
              expect(cabinet.body.widthMm, label).toBe(widened.body.widthMm);
              expect(cabinet.alongMm, label).toBe(widened.alongMm);
              applied += 1;
            }
          }
        }
      }
    }
    expect(applied).toBeGreaterThanOrEqual(5);
  });
});
