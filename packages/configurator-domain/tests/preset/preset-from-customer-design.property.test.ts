// A8a-1 (M13 P-20, ADR 0186 decision 13): a preset made from a customer's kitchen holds no string the customer could
// have written. Asserted as a property over a closed string set, and each free-string field has a sabotage case that
// puts the customer's value back and must turn the property red.
import { fc, test as propertyTest } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { CurrentDesignSchema, type Design } from "../../src/design.js";
import {
  KITCHEN_L_BODY_CATALOG,
  KITCHEN_L_DESIGN,
} from "../../src/fixtures/kitchen-l-design.js";
import { PALETTE_ENTRY_IDS } from "../../src/materials.js";
import {
  presetFromCustomerDesign,
  type CustomerDesignProjectionContext,
} from "../../src/preset/preset-from-customer-design.js";

const HELD_MATERIAL_TIER_IDS = ["tier-held-material-1", "tier-held-material-2"];
const HELD_HARDWARE_TIER_IDS = ["tier-held-hardware-1"];
const NOW = "2030-01-02T03:04:05.678Z";
const FRESH_ID = /^fresh-\d+$/;
const PLANTED_MARKER = "PLANTED:";
const FREE_COLOUR = /^#[0-9a-f]{6}$/i;

const HELD_BUILD_IDS = [...KITCHEN_L_BODY_CATALOG.keys()];
const HELD_BUILD_ID = HELD_BUILD_IDS[0] ?? "";

function contextWithCounter(): CustomerDesignProjectionContext {
  let minted = 0;
  return {
    catalog: KITCHEN_L_BODY_CATALOG,
    heldMaterialTierIds: HELD_MATERIAL_TIER_IDS,
    heldHardwareTierIds: HELD_HARDWARE_TIER_IDS,
    freshPlacementId: () => `fresh-${String(minted++)}`,
    occurredAt: NOW,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// What a customer can plant: every free string of the document, taken from the held vocabulary or from text of their
// own, which is always marked so that it can be found.

const plantedTextArbitrary = fc
  .string({ minLength: 1, maxLength: 40 })
  .map((text) => `${PLANTED_MARKER}${text}`);

const hexDigitArbitrary = fc.constantFrom(
  ..."0123456789abcdefABCDEF".split(/(?:)/u),
);
const freeColourArbitrary = fc
  .array(hexDigitArbitrary, { minLength: 6, maxLength: 6 })
  .map((digits) => `#${digits.join("")}`);

function heldOrPlanted(held: readonly string[]): fc.Arbitrary<string> {
  return fc.oneof(fc.constantFrom(...held), plantedTextArbitrary);
}

const timestampArbitrary = fc
  .date({
    min: new Date("2000-01-01T00:00:00.000Z"),
    max: new Date("2090-01-01T00:00:00.000Z"),
    noInvalidDate: true,
  })
  .map((date) => date.toISOString());

interface PlantedFields {
  readonly placementIds: readonly string[];
  readonly emptyColumnDepthFrom: string;
  readonly extentDepthFrom: string;
  readonly materialTierId: string;
  readonly hardwareTierId: string;
  readonly presetId: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly freeColour: string;
  readonly paletteEntryId: string;
}

const plantedFieldsArbitrary: fc.Arbitrary<PlantedFields> = fc.record({
  placementIds: fc.array(plantedTextArbitrary, {
    minLength: KITCHEN_L_DESIGN.placements.length,
    maxLength: KITCHEN_L_DESIGN.placements.length,
  }),
  emptyColumnDepthFrom: heldOrPlanted(HELD_BUILD_IDS),
  extentDepthFrom: heldOrPlanted(HELD_BUILD_IDS),
  materialTierId: heldOrPlanted(HELD_MATERIAL_TIER_IDS),
  hardwareTierId: heldOrPlanted(HELD_HARDWARE_TIER_IDS),
  presetId: plantedTextArbitrary,
  createdAt: timestampArbitrary,
  updatedAt: timestampArbitrary,
  freeColour: freeColourArbitrary,
  paletteEntryId: fc.constantFrom(...PALETTE_ENTRY_IDS),
});

const A_COLUMN = {
  wall: "A",
  alongMm: 400,
  widthMm: 300,
  y0Mm: 0,
  topMm: 820,
  depthMm: 600,
} as const;

/** The seeded kitchen with every free string of the document set to what a customer planted, and with each optional
 *  collection present so that none can be skipped. */
function customerDesignOf(planted: PlantedFields): Design {
  const [first, ...rest] = KITCHEN_L_DESIGN.placements;
  if (first === undefined) throw new Error("The seeded kitchen has no body.");
  const placements = [
    { ...first, body: { ...first.body, finish: freeColourOf(planted) } },
    ...rest,
  ].map((placement, index) => ({
    ...placement,
    id: planted.placementIds[index] ?? "",
  }));
  return {
    ...KITCHEN_L_DESIGN,
    presetId: planted.presetId,
    placements,
    emptyColumns: [
      { ...A_COLUMN, depthFromBuildId: planted.emptyColumnDepthFrom },
    ],
    columnExtents: [
      { ...A_COLUMN, alongMm: 1200, depthFromBuildId: planted.extentDepthFrom },
    ],
    settings: {
      cabinetDepthMm: 600,
      materialTierId: planted.materialTierId,
      hardwareTierId: planted.hardwareTierId,
      finish: { kind: "palette-entry", entryId: planted.paletteEntryId },
      handle: "steel",
    },
    createdAt: planted.createdAt,
    updatedAt: planted.updatedAt,
  } as Design;
}

function freeColourOf(planted: PlantedFields) {
  return { kind: "free-colour", value: planted.freeColour } as const;
}

const SAMPLE_PLANTED: PlantedFields = {
  placementIds: KITCHEN_L_DESIGN.placements.map(
    (_placement, index) =>
      `${PLANTED_MARKER}Ion Popescu 0722 123 ${String(index)}`,
  ),
  emptyColumnDepthFrom: `${PLANTED_MARKER}ion@example.com`,
  extentDepthFrom: HELD_BUILD_ID,
  materialTierId: `${PLANTED_MARKER}Str. Florilor 4`,
  hardwareTierId: HELD_HARDWARE_TIER_IDS[0] ?? "",
  presetId: `${PLANTED_MARKER}note`,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
  freeColour: "#b8c4a1",
  paletteEntryId: "pal.alb",
};

function projectedOf(design: Design): Design {
  const projection = presetFromCustomerDesign(design, contextWithCounter());
  if (!projection.ok) throw new Error("The planted kitchen was refused.");
  return projection.design;
}

// ---------------------------------------------------------------------------------------------------------------
// The closed set: every string leaf of an output is checked by the name of its key, and a key with no rule is itself a
// violation, so a string this file has not thought of cannot pass.

type StringRule = (value: string) => boolean;

const IS_PALETTE_ENTRY_ID: StringRule = (value) =>
  PALETTE_ENTRY_IDS.some((id) => id === value);

const STRING_RULES: Readonly<Record<string, StringRule>> = {
  id: (value) => FRESH_ID.test(value),
  buildId: (value) => HELD_BUILD_IDS.includes(value),
  depthFromBuildId: (value) => HELD_BUILD_IDS.includes(value),
  materialTierId: (value) => HELD_MATERIAL_TIER_IDS.includes(value),
  hardwareTierId: (value) => HELD_HARDWARE_TIER_IDS.includes(value),
  entryId: IS_PALETTE_ENTRY_ID,
  value: (value) => FREE_COLOUR.test(value),
  kind: (value) => value === "palette-entry" || value === "free-colour",
  wall: (value) => ["A", "B", "C"].includes(value),
  shape: (value) => ["L", "linear", "U"].includes(value),
  handle: (value) => ["steel", "black", "push"].includes(value),
  topRowHandle: (value) => ["steel", "black", "push"].includes(value),
  cornerDirection: (value) => ["left", "right"].includes(value),
  createdAt: (value) => value === NOW,
  updatedAt: (value) => value === NOW,
};

function stringLeavesOf(
  value: unknown,
  key = "",
): readonly { readonly key: string; readonly text: string }[] {
  if (typeof value === "string") return [{ key, text: value }];
  if (Array.isArray(value)) {
    return value.flatMap((member: unknown) => stringLeavesOf(member, key));
  }
  if (typeof value === "object" && value !== null) {
    return Object.entries(value).flatMap(([name, member]) =>
      stringLeavesOf(member, name),
    );
  }
  return [];
}

function isEveryStringClosed(output: Design): boolean {
  return stringLeavesOf(output).every(
    ({ key, text }) => STRING_RULES[key]?.(text) === true,
  );
}

/** What stays the customer's: the document with each field the projection owns taken out, so equal geometry is
 *  equal. */
function geometryOf(design: Design): unknown {
  const text = JSON.stringify(design, (key, value: unknown) =>
    ["id", "depthFromBuildId", "materialTierId", "hardwareTierId"].includes(key)
      ? undefined
      : value,
  );
  const { presetId, createdAt, updatedAt, ...rest } = JSON.parse(
    text,
  ) as Record<string, unknown>;
  void [presetId, createdAt, updatedAt];
  return rest;
}

function holdsNoPlantedText(output: Design): boolean {
  return !JSON.stringify(output).includes(PLANTED_MARKER);
}

function holdsNoInputIdentifier(input: Design, output: Design): boolean {
  const outputIds = new Set(output.placements.map(({ id }) => id));
  return input.placements.every(({ id }) => !outputIds.has(id));
}

function isClosedProjection(input: Design, output: Design): boolean {
  return (
    isEveryStringClosed(output) &&
    holdsNoPlantedText(output) &&
    holdsNoInputIdentifier(input, output) &&
    output.presetId === null
  );
}

// ---------------------------------------------------------------------------------------------------------------

describe("A8a-1: a preset made from a customer's kitchen holds only strings of the closed set", () => {
  propertyTest.prop([plantedFieldsArbitrary], { numRuns: 200 })(
    "every string is a fresh id, a held build id, a held tier id, a palette id, #rrggbb or a closed word",
    (planted) => {
      const input = customerDesignOf(planted);

      const output = projectedOf(input);

      expect(isEveryStringClosed(output)).toBe(true);
      expect(holdsNoPlantedText(output)).toBe(true);
      expect(holdsNoInputIdentifier(input, output)).toBe(true);
      expect(output.presetId).toBeNull();
    },
  );

  propertyTest.prop([plantedFieldsArbitrary], { numRuns: 200 })(
    "the geometry is equal and the output parses as a current design",
    (planted) => {
      const input = customerDesignOf(planted);

      const output = projectedOf(input);

      expect(geometryOf(output)).toEqual(geometryOf(input));
      expect(CurrentDesignSchema.safeParse(output).success).toBe(true);
    },
  );

  propertyTest.prop([plantedFieldsArbitrary], { numRuns: 100 })(
    "a held reference is kept and a planted one is dropped, as a missing key and not an undefined one",
    (planted) => {
      const output = projectedOf(customerDesignOf(planted));

      const [column] = output.emptyColumns ?? [];
      const [extent] = output.columnExtents ?? [];
      expect("depthFromBuildId" in (column ?? {})).toBe(
        HELD_BUILD_IDS.includes(planted.emptyColumnDepthFrom),
      );
      expect("depthFromBuildId" in (extent ?? {})).toBe(
        HELD_BUILD_IDS.includes(planted.extentDepthFrom),
      );
      expect("materialTierId" in (output.settings ?? {})).toBe(
        HELD_MATERIAL_TIER_IDS.includes(planted.materialTierId),
      );
      expect("hardwareTierId" in (output.settings ?? {})).toBe(
        HELD_HARDWARE_TIER_IDS.includes(planted.hardwareTierId),
      );
    },
  );
});

// One case per free-string field: the customer's own value is put back into an otherwise correct output, and the
// property's own predicate has to find it. A predicate that cannot find a field protects nothing about that field.
describe("A8a-1 sabotage: keeping a field's input value turns the property red", () => {
  type Sabotage = (output: Design, input: Design) => Design;

  const SABOTAGES: readonly (readonly [string, Sabotage])[] = [
    [
      "placements[].id",
      (output, input) => ({
        ...output,
        placements: output.placements.map((placement, index) => ({
          ...placement,
          id: input.placements[index]?.id ?? "",
        })),
      }),
    ],
    [
      "emptyColumns[].depthFromBuildId",
      (output, input) => ({
        ...output,
        emptyColumns: (output.emptyColumns ?? []).map((column, index) => ({
          ...column,
          depthFromBuildId: input.emptyColumns?.[index]?.depthFromBuildId ?? "",
        })),
      }),
    ],
    [
      "columnExtents[].depthFromBuildId",
      (output, input) => ({
        ...output,
        columnExtents: (output.columnExtents ?? []).map((extent, index) => ({
          ...extent,
          depthFromBuildId:
            input.columnExtents?.[index]?.depthFromBuildId ?? "",
        })),
      }),
    ],
    [
      "settings.materialTierId",
      (output, input) => ({
        ...output,
        settings: {
          ...output.settings,
          materialTierId: input.settings?.materialTierId ?? "",
        },
      }),
    ],
    [
      "settings.hardwareTierId",
      (output, input) => ({
        ...output,
        settings: {
          ...output.settings,
          hardwareTierId: input.settings?.hardwareTierId ?? "",
        },
      }),
    ],
    ["presetId", (output, input) => ({ ...output, presetId: input.presetId })],
    [
      "createdAt",
      (output, input) => ({ ...output, createdAt: input.createdAt }),
    ],
    [
      "updatedAt",
      (output, input) => ({ ...output, updatedAt: input.updatedAt }),
    ],
  ];

  it.each(SABOTAGES)("%s", (_field, sabotage) => {
    const outcome = fc.check(
      fc.property(plantedFieldsArbitrary, (planted) => {
        const input = customerDesignOf(planted);
        return isClosedProjection(input, sabotage(projectedOf(input), input));
      }),
      { numRuns: 200 },
    );

    expect(outcome.failed).toBe(true);
  });

  it("the unsabotaged projection passes the same predicate on every run", () => {
    const outcome = fc.check(
      fc.property(plantedFieldsArbitrary, (planted) => {
        const input = customerDesignOf(planted);
        return isClosedProjection(input, projectedOf(input));
      }),
      { numRuns: 200 },
    );

    expect(outcome.failed).toBe(false);
  });
});

describe("the projection's own rules", () => {
  it("refuses a body whose build id the catalogue does not hold", () => {
    const [first, ...rest] = KITCHEN_L_DESIGN.placements;
    if (first === undefined) throw new Error("The seeded kitchen has no body.");
    const input: Design = {
      ...KITCHEN_L_DESIGN,
      placements: [
        { ...first, body: { ...first.body, buildId: "PLANTED:0722123456" } },
        ...rest,
      ],
    };

    expect(presetFromCustomerDesign(input, contextWithCounter())).toEqual({
      ok: false,
      code: "UNKNOWN_BUILD_ID",
    });
  });

  it("keeps a document without optional collections or settings without them", () => {
    const input: Design = { ...KITCHEN_L_DESIGN };
    delete (input as { settings?: unknown }).settings;

    const output = projectedOf(input);

    expect(output).not.toHaveProperty("emptyColumns");
    expect(output).not.toHaveProperty("columnExtents");
    expect(output).not.toHaveProperty("settings");
  });

  it("keeps the order of the placements and gives each its own fresh id", () => {
    const output = projectedOf(KITCHEN_L_DESIGN);

    expect(output.placements.map(({ body }) => body.buildId)).toEqual(
      KITCHEN_L_DESIGN.placements.map(({ body }) => body.buildId),
    );
    expect(new Set(output.placements.map(({ id }) => id)).size).toBe(
      KITCHEN_L_DESIGN.placements.length,
    );
  });

  it("takes a free colour and a palette entry through unchanged", () => {
    const input = customerDesignOf({
      ...SAMPLE_PLANTED,
      freeColour: "#B8c4A1",
      paletteEntryId: "veneer.nuc",
    });

    const output = projectedOf(input);

    expect(output.placements[0]?.body.finish).toEqual({
      kind: "free-colour",
      value: "#B8c4A1",
    });
    expect(output.settings?.finish).toEqual({
      kind: "palette-entry",
      entryId: "veneer.nuc",
    });
  });

  it("does not mutate the customer's document", () => {
    const input = customerDesignOf(SAMPLE_PLANTED);
    const before = JSON.stringify(input);

    projectedOf(input);

    expect(JSON.stringify(input)).toBe(before);
  });
});
