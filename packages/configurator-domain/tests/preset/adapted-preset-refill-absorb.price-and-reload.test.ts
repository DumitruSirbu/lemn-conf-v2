// ADR 0175 (price at the delivered width) and the save seam, for a preset whose refill tile took a remainder. The tile
// is delivered at an off-grid width (698 mm) and prices at the 50 mm step above it, as a generated kitchen's does; the
// wall cabinet and top over it follow; no other line of the adapted preset moves; and the saved document loads back to
// the same design and the same lines. No price rule is new, and the presets stand on a straight wall, an L and a U.
import { describe, expect, it, vi } from "vitest";

import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  priceDesign,
  type Design,
  type DesignPlacement,
  type DesignRoom,
} from "../../src/index.js";
import {
  CURRENT_SCHEMA_VERSION,
  migrateDesign,
} from "../../src/migrate-design.js";
import { SAMPLE_PRICE_BOOK } from "../../src/pricing/sample-price-book.js";
import {
  adaptedBothWays,
  generatedKitchen,
} from "../support/adapted-preset-kitchens.js";
import { NOTHING_DISABLED } from "../support/availability.js";
import { MEASURED_DEEPENING_ROWS } from "../support/deepening-rows.js";

vi.mock("../../src/preset/refill-tile-absorb.js", async (importOriginal) => {
  const { withTheRefillTileAbsorbSwitchable } = await import(
    "../support/preset-refill-absorb-switch.js"
  );
  return withTheRefillTileAbsorbSwitchable(await importOriginal());
});

const PRICE_STEP_MM = 50;

function priceLinesOf(design: Design) {
  const result = priceDesign({
    deepeningRows: MEASURED_DEEPENING_ROWS,
    availability: NOTHING_DISABLED,
    design,
    catalog: buildKitchenLBodyCatalog(cabinetDepthMmOf(design)),
    book: SAMPLE_PRICE_BOOK,
    pricingVersion: SAMPLE_PRICE_BOOK.version,
    selections: design.settings,
  });
  if (!result.ok) throw new Error("the adapted design did not price");
  return result.priced.lines;
}

type Line = ReturnType<typeof priceLinesOf>[number];
type CabinetLine = Extract<Line, { kind: "cabinet" }>;

function cabinetLinesOf(
  lines: readonly Line[],
): ReadonlyMap<string, CabinetLine> {
  return new Map(
    lines
      .filter((line): line is CabinetLine => line.kind === "cabinet")
      .map((line) => [line.placementId, line]),
  );
}

function totalOf(lines: readonly Line[]): number {
  return lines.reduce((sum, line) => sum + line.amountMinor, 0);
}

function atTheStepAbove(
  design: Design,
  members: readonly DesignPlacement[],
): Design {
  const ids = new Set(members.map(({ id }) => id));
  return {
    ...design,
    placements: design.placements.map((member) => {
      if (!ids.has(member.id)) return member;
      const widthMm =
        Math.ceil(member.body.widthMm / PRICE_STEP_MM) * PRICE_STEP_MM;
      return { ...member, body: { ...member.body, widthMm } };
    }),
  };
}

interface Witness {
  readonly name: string;
  readonly presetRoom: DesignRoom;
  readonly cabinetDepthMm: number;
  readonly room: DesignRoom;
}

const WITNESSES: readonly Witness[] = [
  {
    name: "a straight wall, 98 mm taken into the last tile",
    presetRoom: {
      shape: "linear",
      widthMm: 4200,
      depthMm: 3400,
      heightMm: 2600,
    },
    cabinetDepthMm: 600,
    room: { shape: "linear", widthMm: 4098, depthMm: 3400, heightMm: 2600 },
  },
  {
    name: "an L at 700 mm depth, 98 mm taken on wall A",
    presetRoom: { shape: "L", widthMm: 4400, depthMm: 3200, heightMm: 2600 },
    cabinetDepthMm: 700,
    room: { shape: "L", widthMm: 4298, depthMm: 3200, heightMm: 2600 },
  },
  {
    name: "a small U, 98 mm taken on wall A",
    presetRoom: {
      shape: "U",
      widthMm: 5200,
      depthMm: 2200,
      wallCMm: 2200,
      heightMm: 2600,
    },
    cabinetDepthMm: 600,
    room: {
      shape: "U",
      widthMm: 5198,
      depthMm: 2200,
      wallCMm: 2200,
      heightMm: 2600,
    },
  },
];

function adaptedPair(witness: Witness) {
  const preset = generatedKitchen(witness.presetRoom, witness.cabinetDepthMm);
  const { live, off } = adaptedBothWays(preset, witness.room);
  if (!live.ok || !off.ok) throw new Error(`${witness.name} is not offered`);
  const widened = live.design.placements.filter(
    (member, index) =>
      member.body.widthMm !== off.design.placements[index]?.body.widthMm,
  );
  return { live: live.design, off: off.design, widened };
}

describe.each(WITNESSES.map((witness) => [witness.name, witness] as const))(
  "%s",
  (_name, witness) => {
    const { live, off, widened } = adaptedPair(witness);
    const liveLines = priceLinesOf(live);
    const offLines = priceLinesOf(off);

    it("widens a column of off-grid width, rows included, which this witness is about", () => {
      expect(widened.length).toBeGreaterThanOrEqual(2);
      expect(new Set(widened.map(({ body }) => body.widthMm))).toStrictEqual(
        new Set([698]),
      );
    });

    it("states the delivered width on each widened line and costs what the 50 mm step above it costs", () => {
      const stepAbove = cabinetLinesOf(
        priceLinesOf(atTheStepAbove(live, widened)),
      );
      const lines = cabinetLinesOf(liveLines);

      expect(widened.length).toBeGreaterThanOrEqual(2);
      for (const member of widened) {
        const line = lines.get(member.id);
        expect(line?.widthMm, member.id).toBe(698);
        expect(line?.amountMinor, member.id).toBe(
          stepAbove.get(member.id)?.amountMinor,
        );
      }
    });

    it("leaves every cabinet line outside the widened column as the absorb-off adaptation priced it", () => {
      const offCabinets = cabinetLinesOf(offLines);
      const widenedIds = new Set(widened.map(({ id }) => id));
      const others = [...cabinetLinesOf(liveLines)].filter(
        ([id]) => !widenedIds.has(id),
      );

      expect(others.length).toBeGreaterThan(5);
      for (const [id, line] of others) {
        expect(line, id).toStrictEqual(offCabinets.get(id));
      }
    });

    it("never charges less than the adaptation without the absorb", () => {
      expect(totalOf(liveLines)).toBeGreaterThanOrEqual(totalOf(offLines));
    });

    it("saves and loads back to the same design and the same price lines", () => {
      const reloaded = migrateDesign(
        CURRENT_SCHEMA_VERSION,
        JSON.parse(JSON.stringify(live)),
        buildKitchenLBodyCatalog(cabinetDepthMmOf(live)),
      );

      expect(reloaded).toStrictEqual(live);
      expect(priceLinesOf(reloaded)).toStrictEqual(liveLines);
    });
  },
);
