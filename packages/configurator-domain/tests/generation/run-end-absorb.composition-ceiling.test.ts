// ADR 0167 Amendment C: a body widens only to the composition ceiling, 800 mm, even where the catalogue would let its
// row (or the row of a body over it) go wider. With the shipped catalogue the ceiling and every row's own maximum are
// the same 800 mm, so the ceiling is a second guard that never decides anything, and a test that stays on the shipped
// rows cannot tell it present from absent. These cases widen a row's declared range past 800 mm to make the ceiling
// the only thing in the way.
import { describe, expect, it } from "vitest";

import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  KITCHEN_L_DESIGN,
  type BodyCatalog,
  type BodyDefinition,
} from "../../src/index.js";
import { CABINETRY_MAX_WIDTH_MM } from "../../src/catalog.js";
import {
  wideningVerdict,
  type ColumnReading,
} from "../../src/generation/run-end-absorb.js";
import { plannedBaseAt } from "../../src/generation/run-layout.js";

const CATALOG = buildKitchenLBodyCatalog(cabinetDepthMmOf(KITCHEN_L_DESIGN));
const DOOR = "base-cabinet";
const WIDER_THAN_THE_CEILING_MM = 1000;

function catalogWithRow(
  buildId: string,
  change: Partial<BodyDefinition>,
): BodyCatalog {
  const definition = CATALOG.get(buildId);
  if (definition === undefined)
    throw new Error(`no ${buildId} in the catalogue`);
  return new Map([...CATALOG, [buildId, { ...definition, ...change }]]);
}

function baseOf(widthMm: number) {
  return plannedBaseAt({
    id: "candidate",
    role: "storage",
    buildId: DOOR,
    widthMm,
    wall: "A",
    startMm: 900,
  });
}

function readingOver(catalog: BodyCatalog): ColumnReading {
  return { catalog, carriedAbove: () => [] };
}

describe("the composition ceiling is its own limit, not a restatement of a row's maximum", () => {
  const reachesPastTheCeiling = catalogWithRow(DOOR, {
    widthRangesMm: [{ minMm: 200, maxMm: WIDER_THAN_THE_CEILING_MM }],
  });

  it("the shipped rows end where the ceiling does, so the case below is the only way to tell the guard", () => {
    expect(CATALOG.get(DOOR)?.widthRangesMm).toStrictEqual([
      { minMm: 200, maxMm: CABINETRY_MAX_WIDTH_MM },
    ]);
  });

  it.each([
    [750, 50, "EXTENDABLE"],
    [750, 51, "AT_ITS_CEILING"],
    [750, 100, "AT_ITS_CEILING"],
    [800, 2, "AT_ITS_CEILING"],
    [799, 1, "EXTENDABLE"],
  ])(
    "a %i mm body widened by %i mm is %s even though its row would accept the width",
    (widthMm, growthMm, verdict) => {
      expect(
        wideningVerdict(
          baseOf(widthMm),
          growthMm,
          readingOver(reachesPastTheCeiling),
        ),
      ).toBe(verdict);
    },
  );

  it("the width a growth lands on is read against the row's range as well, so a row narrower than the ceiling still wins", () => {
    const narrowerThanTheCeiling = catalogWithRow(DOOR, {
      widthRangesMm: [{ minMm: 200, maxMm: 700 }],
    });

    expect(
      wideningVerdict(baseOf(650), 100, readingOver(narrowerThanTheCeiling)),
    ).toBe("AT_ITS_CEILING");
    expect(
      wideningVerdict(baseOf(650), 50, readingOver(narrowerThanTheCeiling)),
    ).toBe("EXTENDABLE");
  });
});
