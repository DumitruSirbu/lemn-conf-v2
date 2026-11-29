import {
  FinishSchema,
  KITCHEN_L_DESIGN,
  MATERIAL_IDS,
  PALETTE_ENTRY_IDS,
  presetNameFactsOf,
  presetRoomOf,
} from "@lemnaria/configurator-domain";
import type { Design, Finish } from "@lemnaria/configurator-domain";
import type { StaffPreset } from "@lemnaria/persistence";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { staffPresetWireOf } from "@/lib/server/staff/staff-preset-wire-of";

/**
 * M13 W5b, adversarial: the staff wire's `nameFacts` are the facts Step 1 names a preset from, for any design, and the
 * wire is named member by member: no document, thumbnail or raw finish member of the row reaches it, and nothing the
 * finish carries beyond its two members.
 */
const SHAPE_ORDER = ["linear", "L", "U"] as const;

function designOf(
  materialTierId: string,
  finish: Finish | undefined,
  shape: (typeof SHAPE_ORDER)[number],
): Design {
  const settings = Object.fromEntries(
    Object.entries(KITCHEN_L_DESIGN.settings ?? {}).filter(
      ([key]) => key !== "finish",
    ),
  ) as NonNullable<Design["settings"]>;
  const room: Design["room"] =
    shape === "linear"
      ? { ...KITCHEN_L_DESIGN.room, shape }
      : shape === "L"
        ? KITCHEN_L_DESIGN.room
        : { ...KITCHEN_L_DESIGN.room, shape, wallCMm: 2700 };
  return {
    ...KITCHEN_L_DESIGN,
    room,
    settings: {
      ...settings,
      materialTierId,
      ...(finish === undefined ? {} : { finish }),
    },
  };
}

function staffPresetOf(
  design: Design,
  finish: Finish | undefined,
): StaffPreset {
  const { shape, walls, heightMm } = presetRoomOf(design);
  return {
    id: "P".padEnd(21, "0"),
    position: 1,
    status: "published",
    shape,
    walls,
    heightMm,
    thumbnailType: "image/png",
    ...(finish === undefined ? {} : { finish }),
  };
}

const aFinish: fc.Arbitrary<Finish> = fc.oneof(
  fc
    .constantFrom(...PALETTE_ENTRY_IDS)
    .map((entryId): Finish => ({ kind: "palette-entry", entryId })),
  fc
    .stringMatching(/^#[0-9a-fA-F]{6}$/)
    .map((value): Finish => ({ kind: "free-colour", value })),
);

describe("the staff wire's nameFacts against Step 1's (property)", () => {
  it("are deep-equal to the facts of the design, when the row carries the finish the save stores for it", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...MATERIAL_IDS, "material.undeclared-by-this-build"),
        fc.option(aFinish, { nil: undefined }),
        fc.constantFrom(...SHAPE_ORDER),
        (materialTierId, chosen, shape) => {
          const design = designOf(materialTierId, chosen, shape);
          const stored = presetNameFactsOf(design).finish;

          const wire = staffPresetWireOf(staffPresetOf(design, stored));

          expect(JSON.parse(JSON.stringify(wire.nameFacts))).toEqual(
            JSON.parse(JSON.stringify(presetNameFactsOf(design))),
          );
        },
      ),
      { seed: 20261124, numRuns: 400 },
    );
  });

  it("carry a finish of exactly its schema's members, even when the row's finish carries more (property)", () => {
    fc.assert(
      fc.property(
        aFinish,
        fc.dictionary(
          fc
            .string({ minLength: 1, maxLength: 8 })
            .filter((key) => !["kind", "value", "entryId"].includes(key)),
          fc.string(),
          { minKeys: 1, maxKeys: 4 },
        ),
        (finish, extras) => {
          const row = staffPresetOf(
            designOf("material.melamine", undefined, "L"),
            {
              ...extras,
              ...finish,
            } as Finish,
          );

          const wire = staffPresetWireOf(row);

          expect(wire.nameFacts.finish).toEqual(finish);
          expect(Object.keys(wire.nameFacts.finish ?? {}).sort()).toEqual(
            Object.keys(finish).sort(),
          );
          expect(FinishSchema.safeParse(wire.nameFacts.finish).success).toBe(
            true,
          );
        },
      ),
      { seed: 20261125, numRuns: 300 },
    );
  });

  it("names exactly shape, wallsMm and, when there is one, finish, in the serialised body", () => {
    const withFinish = staffPresetWireOf(
      staffPresetOf(KITCHEN_L_DESIGN, {
        kind: "free-colour",
        value: "#102030",
      }),
    );
    const withoutFinish = staffPresetWireOf(
      staffPresetOf(KITCHEN_L_DESIGN, undefined),
    );

    expect(Object.keys(withFinish.nameFacts).sort()).toEqual([
      "finish",
      "shape",
      "wallsMm",
    ]);
    const serialised = JSON.parse(JSON.stringify(withoutFinish)) as {
      nameFacts: Record<string, unknown>;
    };
    expect(Object.keys(serialised.nameFacts).sort()).toEqual([
      "shape",
      "wallsMm",
    ]);
  });
});

describe("the staff wire carries no member the row has and the wire does not name (property)", () => {
  const LEAKS = {
    design: { room: { widthMm: 1 } },
    design_document: { secret: "DOCUMENT-LEAK" },
    document: "DOCUMENT-LEAK",
    thumbnail: Uint8Array.of(1, 2, 3),
    thumbnail_hex: "010203",
    thumbnailType: "image/png",
    contentRevision: 9,
    sortPosition: 3,
    createdAt: new Date(0),
    heightMm: 2600,
    rawFinish: { kind: "free-colour", value: "#102030", leak: "FINISH-LEAK" },
  };

  it("serialises to the named members only, whatever extras the row is given", () => {
    fc.assert(
      fc.property(
        fc.subarray(Object.keys(LEAKS), { minLength: 1 }),
        aFinish,
        (leaked, finish) => {
          const extras = Object.fromEntries(
            leaked.map((key) => [key, LEAKS[key as keyof typeof LEAKS]]),
          );
          const row = {
            ...staffPresetOf(KITCHEN_L_DESIGN, finish),
            ...extras,
          } as StaffPreset;

          const body = JSON.stringify(staffPresetWireOf(row));

          expect(Object.keys(JSON.parse(body) as object).sort()).toEqual([
            "id",
            "imageUrl",
            "nameFacts",
            "position",
            "shape",
            "status",
            "walls",
          ]);
          expect(body).not.toMatch(/LEAK|010203|contentRevision|sortPosition/);
        },
      ),
      { seed: 20261126, numRuns: 200 },
    );
  });
});
