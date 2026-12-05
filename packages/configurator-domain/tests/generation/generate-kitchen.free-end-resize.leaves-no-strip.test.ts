// The free-end resize, reached by the generator with the run-end absorb off (ADR 0167 Amendment C takes the bare ends
// that used to need it): the built row stands where its plan says and no strip of floor is left unrecorded (ADR 0037,
// ADR 0043), over every wall-A length where such a strip was once found.
import { describe, expect, it, vi } from "vitest";

import {
  buildKitchenLBodyCatalog,
  deriveColumns,
  derivePlacementRecords,
  generateKitchen,
  type Design,
  type DesignRoom,
} from "../../src/index.js";
import { withoutTheRunEndAbsorb } from "../support/before-adr-0167-free-end-fill.js";
import { createFakeProbeFactory } from "../support/fake-probe.js";
import { unrecordedFloorStripsMm } from "../support/floor-coverage.js";
import { GENERATED_AT } from "../support/run-end-absorb-kitchens.js";

vi.mock("../../src/generation/run-end-absorb.js", async (importOriginal) => {
  const { withTheRunEndAbsorbSwitchable } = await import(
    "../support/before-adr-0167-free-end-fill.js"
  );
  return withTheRunEndAbsorbSwitchable(await importOriginal());
});

const CATALOG = buildKitchenLBodyCatalog(600);
const WITNESS: DesignRoom = {
  shape: "L",
  widthMm: 1550,
  depthMm: 1600,
  heightMm: 2600,
};

function composedBeforeTheAbsorb(room: DesignRoom) {
  return withoutTheRunEndAbsorb(() =>
    generateKitchen({
      room,
      occurredAt: GENERATED_AT,
      probeAt: createFakeProbeFactory(),
    }),
  );
}

function stripsOf(design: Design): readonly string[] {
  const columns = deriveColumns(
    derivePlacementRecords(design, CATALOG),
    design,
    design.room,
  );
  return [
    ...unrecordedFloorStripsMm(columns, "A"),
    ...unrecordedFloorStripsMm(columns, "B"),
  ];
}

function floorRowOnWallA(design: Design): readonly string[] {
  return design.placements
    .filter((placement) => placement.wall === "A" && placement.y0Mm === 0)
    .sort((left, right) => left.alongMm - right.alongMm)
    .map((placement) => {
      const halfMm = placement.body.widthMm / 2;
      return `${placement.body.buildId}[${String(placement.alongMm - halfMm)},${String(placement.alongMm + halfMm)}]`;
    });
}

describe("the free-end resize, reached by the generator without the absorb", () => {
  it("builds the witness's sink at its planned 900-1500 and runs the resize that gets it there", () => {
    const result = composedBeforeTheAbsorb(WITNESS);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(floorRowOnWallA(result.design)).toStrictEqual([
      "base-corner-x-900[0,900]",
      "base-sink[900,1500]",
    ]);
    expect(
      result.log.commands.filter((command) => command.type === "set_width"),
    ).toHaveLength(1);
    expect(stripsOf(result.design)).toStrictEqual([]);
  });

  it("leaves no unrecorded strip of floor over every wall-A length from 1500 to 1720 mm", () => {
    const offenders: string[] = [];
    let resized = 0;

    for (const depthMm of [1600, 2300, 3000]) {
      for (let widthMm = 1500; widthMm <= 1720; widthMm += 1) {
        const room: DesignRoom = {
          shape: "L",
          widthMm,
          depthMm,
          heightMm: 2600,
        };
        const result = composedBeforeTheAbsorb(room);
        if (!result.ok) continue;
        if (
          result.log.commands.some((command) => command.type === "set_width")
        ) {
          resized += 1;
        }
        const strips = stripsOf(result.design);
        if (strips.length > 0) {
          offenders.push(
            `${String(widthMm)}x${String(depthMm)} ${strips.join(",")}`,
          );
        }
      }
    }

    expect(resized).toBeGreaterThan(30);
    expect(offenders).toStrictEqual([]);
  });
});
