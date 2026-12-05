// ADR 0167 Amendment C with ADR 0175 (price at the delivered width) and the save seam. A body widened to an off-grid
// width prices at the 50 mm step it rounds up to, every body the absorb only moved prices as it did, and the saved
// document loads back to the same design and the same price lines. No price rule is new, so the lines of every
// placement outside the widened column equal the absorb-off kitchen's. That the reloaded design equals the held one
// is `whole-millimetre-rooms`'s.
import { fc } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

import {
  priceDesign,
  type Design,
  type DesignPlacement,
} from "../../src/index.js";
import {
  CURRENT_SCHEMA_VERSION,
  migrateDesign,
} from "../../src/migrate-design.js";
import { SAMPLE_PRICE_BOOK } from "../../src/pricing/sample-price-book.js";
import { NOTHING_DISABLED } from "../support/availability.js";
import { withoutTheRunEndAbsorb } from "../support/before-adr-0167-free-end-fill.js";
import { ROOM_SHAPES_AT_DEPTH } from "../support/approved-room-arbitraries.js";
import { MEASURED_DEEPENING_ROWS } from "../support/deepening-rows.js";
import {
  absorbedEndsOf,
  catalogAt,
  generateAt,
  kitchenAt,
  placementOfStep,
  type Kitchen,
  type RoomAtDepth,
} from "../support/run-end-absorb-kitchens.js";

vi.mock("../../src/generation/run-end-absorb.js", async (importOriginal) => {
  const { withTheRunEndAbsorbSwitchable } = await import(
    "../support/before-adr-0167-free-end-fill.js"
  );
  return withTheRunEndAbsorbSwitchable(await importOriginal());
});

const PRICE_STEP_MM = 50;

function priceLinesOf(design: Design, cabinetDepthMm: number) {
  const result = priceDesign({
    deepeningRows: MEASURED_DEEPENING_ROWS,
    availability: NOTHING_DISABLED,
    design,
    catalog: catalogAt(cabinetDepthMm),
    book: SAMPLE_PRICE_BOOK,
    pricingVersion: SAMPLE_PRICE_BOOK.version,
    selections: design.settings,
  });
  if (!result.ok) throw new Error("the generated design did not price");
  return result.priced.lines;
}

type Line = ReturnType<typeof priceLinesOf>[number];

function cabinetLineOf(
  lines: readonly Line[],
  placementId: string,
): Extract<Line, { kind: "cabinet" }> {
  const line = lines.find(
    (candidate): candidate is Extract<Line, { kind: "cabinet" }> =>
      candidate.kind === "cabinet" && candidate.placementId === placementId,
  );
  if (line === undefined) throw new Error(`no cabinet line for ${placementId}`);
  return line;
}

function withWidth(
  design: Design,
  placement: DesignPlacement,
  widthMm: number,
): Design {
  return {
    ...design,
    placements: design.placements.map((candidate) =>
      candidate.id === placement.id
        ? { ...candidate, body: { ...candidate.body, widthMm } }
        : candidate,
    ),
  };
}

function reloaded(kitchen: Kitchen, cabinetDepthMm: number): Design {
  return migrateDesign(
    CURRENT_SCHEMA_VERSION,
    JSON.parse(JSON.stringify(kitchen.design)),
    catalogAt(cabinetDepthMm),
  );
}

const ODD_ROOMS: readonly RoomAtDepth[] = [
  {
    room: { shape: "L", widthMm: 1602, depthMm: 1700, heightMm: 2600 },
    cabinetDepthMm: 600,
  },
  {
    room: { shape: "L", widthMm: 3767, depthMm: 2806, heightMm: 3029 },
    cabinetDepthMm: 700,
  },
  {
    room: { shape: "linear", widthMm: 1291, depthMm: 3400, heightMm: 2600 },
    cabinetDepthMm: 600,
  },
  {
    room: {
      shape: "U",
      widthMm: 4300,
      depthMm: 4200,
      wallCMm: 4200,
      heightMm: 2600,
    },
    cabinetDepthMm: 600,
  },
];

describe("the widened body prices at the width it was delivered at (ADR 0175)", () => {
  it.each(ODD_ROOMS.map((at) => [JSON.stringify(at.room), at] as const))(
    "%s: its cabinet line states the delivered width and costs what the 50 mm step above it costs",
    (_label, at) => {
      const live = kitchenAt(at);
      const [end] = absorbedEndsOf(live);
      const base = placementOfStep(live, end?.absorbedBy ?? "");
      if (base === undefined) throw new Error("the witness absorbed nothing");
      const lines = priceLinesOf(live.design, at.cabinetDepthMm);
      const roundedUpMm =
        Math.ceil(base.body.widthMm / PRICE_STEP_MM) * PRICE_STEP_MM;
      const atTheStepAbove = priceLinesOf(
        withWidth(live.design, base, roundedUpMm),
        at.cabinetDepthMm,
      );

      expect(cabinetLineOf(lines, base.id).widthMm).toBe(base.body.widthMm);
      expect(cabinetLineOf(lines, base.id).amountMinor).toBe(
        cabinetLineOf(atTheStepAbove, base.id).amountMinor,
      );
    },
  );

  it("never charges less for the widened kitchen than for the kitchen without the absorb", () => {
    for (const at of ODD_ROOMS) {
      const live = kitchenAt(at);
      const baseline = withoutTheRunEndAbsorb(() => kitchenAt(at));
      const total = (kitchen: Kitchen) =>
        priceLinesOf(kitchen.design, at.cabinetDepthMm).reduce(
          (sum, line) => sum + line.amountMinor,
          0,
        );

      expect(total(live), JSON.stringify(at.room)).toBeGreaterThanOrEqual(
        total(baseline),
      );
    }
  });
});

describe("a body the absorb only moved prices as it did, and no price rule is new", () => {
  it.each(ODD_ROOMS.map((at) => [JSON.stringify(at.room), at] as const))(
    "%s: every cabinet line outside the widened column equals the absorb-off kitchen's",
    (_label, at) => {
      const live = kitchenAt(at);
      const baseline = withoutTheRunEndAbsorb(() => kitchenAt(at));
      const widenedColumns = absorbedEndsOf(live).flatMap((end) => {
        const base = placementOfStep(live, end.absorbedBy);
        return base === undefined
          ? []
          : [`${base.wall}@${String(base.alongMm)}`];
      });
      const isInAWidenedColumn = (placementId: string) => {
        const placement = live.design.placements.find(
          (candidate) => candidate.id === placementId,
        );
        return widenedColumns.includes(
          `${placement?.wall ?? ""}@${String(placement?.alongMm)}`,
        );
      };
      const liveLines = priceLinesOf(live.design, at.cabinetDepthMm);
      const baselineLines = priceLinesOf(baseline.design, at.cabinetDepthMm);
      const outside = liveLines.filter(
        (line) =>
          line.kind === "cabinet" && !isInAWidenedColumn(line.placementId),
      );

      expect(outside.length).toBeGreaterThan(1);
      for (const line of outside) {
        if (line.kind !== "cabinet") continue;
        expect(line, line.placementId).toStrictEqual(
          cabinetLineOf(baselineLines, line.placementId),
        );
      }
    },
  );
});

describe("the saved document loads back to the price it was delivered with", () => {
  it.each(ROOM_SHAPES_AT_DEPTH)(
    "%s: a reloaded design re-prices to the same lines, over seeded whole-millimetre rooms",
    (_shape, rooms) => {
      let absorbedKitchens = 0;

      fc.assert(
        fc.property(rooms, (at) => {
          const live = generateAt(at);
          if (!live.ok) return;
          const back = reloaded(live, at.cabinetDepthMm);

          expect(priceLinesOf(back, at.cabinetDepthMm)).toStrictEqual(
            priceLinesOf(live.design, at.cabinetDepthMm),
          );
          if (absorbedEndsOf(live).length > 0) absorbedKitchens += 1;
        }),
        { seed: 20_261_208, numRuns: 200 },
      );

      expect(absorbedKitchens).toBeGreaterThan(5);
    },
  );
});
