// QA of M13 W8a's projection (P-20, ADR 0186 decision 13), written against the schema and not against the
// implementation's list of members: every optional member of `CurrentDesignSchema` is present in at least one input here,
// so a member the projection forgets to carry turns a test red, and a member it copies by spread does too.
import { fc, test as propertyTest } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { CurrentDesignSchema, type Design } from "../../src/design.js";
import { KITCHEN_L_BODY_CATALOG } from "../../src/fixtures/kitchen-l-design.js";
import {
  presetFromCustomerDesign,
  type CustomerDesignProjectionContext,
} from "../../src/preset/preset-from-customer-design.js";

const HELD_MATERIAL_TIER_IDS = ["tier-material-1", "tier-material-2"];
const HELD_HARDWARE_TIER_IDS = ["tier-hardware-1"];
const NOW = "2031-02-03T04:05:06.007Z";
const HELD_BUILD_IDS = [...KITCHEN_L_BODY_CATALOG.keys()];
const HELD_BUILD_ID = HELD_BUILD_IDS[0] ?? "";
const SENTINEL = "SENTINEL-";

function contextWith(
  overrides: Partial<CustomerDesignProjectionContext> = {},
): CustomerDesignProjectionContext & { readonly minted: () => number } {
  let minted = 0;
  return {
    catalog: KITCHEN_L_BODY_CATALOG,
    heldMaterialTierIds: HELD_MATERIAL_TIER_IDS,
    heldHardwareTierIds: HELD_HARDWARE_TIER_IDS,
    freshPlacementId: () => `fresh-${String(minted++)}`,
    occurredAt: NOW,
    ...overrides,
    minted: () => minted,
  };
}

function projectionOf(
  design: Design,
  context: CustomerDesignProjectionContext = contextWith(),
): Design {
  const projection = presetFromCustomerDesign(design, context);
  if (!projection.ok) throw new Error("the projection was refused");
  return projection.design;
}

const COLUMN = {
  wall: "A",
  alongMm: 450,
  widthMm: 300,
  y0Mm: 0,
  topMm: 820,
  depthMm: 600,
} as const;

/** Every optional member of the schema, set: a U room, bodies with handle, seat depth and both finish kinds, columns and
 *  extents (more than one of each), and every settings key. Every reference it holds is held. */
function maximalUDocument(): Design {
  return {
    room: {
      shape: "U",
      widthMm: 4000,
      depthMm: 3000,
      heightMm: 2600,
      wallCMm: 2800,
    },
    presetId: "customer-preset",
    placements: [
      {
        id: "p-one",
        wall: "A",
        alongMm: 0,
        y0Mm: 0,
        body: {
          buildId: HELD_BUILD_ID,
          widthMm: 600,
          heightMm: 720,
          seatDepthMm: 560,
          finish: { kind: "palette-entry", entryId: "pal.alb" },
          handle: "black",
        },
      },
      {
        id: "p-two",
        wall: "C",
        alongMm: 600,
        y0Mm: 1400,
        body: {
          buildId: HELD_BUILD_ID,
          widthMm: 800,
          heightMm: 360,
          finish: { kind: "free-colour", value: "#A1b2C3" },
          handle: "push",
        },
      },
      {
        id: "p-three",
        wall: "B",
        alongMm: 1200,
        y0Mm: 0,
        body: { buildId: HELD_BUILD_ID, widthMm: 450, heightMm: 720 },
      },
    ],
    emptyColumns: [
      { ...COLUMN, depthFromBuildId: HELD_BUILD_ID },
      { ...COLUMN, wall: "B", alongMm: 900 },
    ],
    columnExtents: [
      { ...COLUMN, alongMm: 1500, depthFromBuildId: HELD_BUILD_ID },
      { ...COLUMN, wall: "C", alongMm: 300, widthMm: 500 },
    ],
    settings: {
      materialTierId: HELD_MATERIAL_TIER_IDS[0] ?? "",
      hardwareTierId: HELD_HARDWARE_TIER_IDS[0] ?? "",
      cabinetDepthMm: 600,
      finish: { kind: "free-colour", value: "#00ff7f" },
      handle: "steel",
      topRowHandle: "push",
    },
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
  };
}

function maximalRightLDocument(): Design {
  const base = maximalUDocument();
  return {
    ...base,
    room: {
      shape: "L",
      widthMm: 4200,
      depthMm: 3100,
      heightMm: 2500,
      cornerDirection: "right",
    },
    placements: base.placements.map(({ wall, ...placement }) => ({
      ...placement,
      wall: wall === "C" ? "B" : wall,
    })),
  };
}

/** What the projection must return for a document whose every reference is held: the customer's document with the
 *  placements' identifiers, `presetId` and both timestamps replaced, and nothing else changed. */
function expectedOf(input: Design): Design {
  const expected = structuredClone(input);
  expected.presetId = null;
  expected.createdAt = NOW;
  expected.updatedAt = NOW;
  expected.placements.forEach((placement, index) => {
    placement.id = `fresh-${String(index)}`;
  });
  return expected;
}

describe("a member the schema allows is carried, and carried exactly (A8a-1 geometry)", () => {
  it.each([
    ["a U room with every optional member", maximalUDocument],
    ["a right-hand L room with every optional member", maximalRightLDocument],
  ])(
    "%s: the output is the input with only the owned fields replaced",
    (_name, make) => {
      const input = make();
      expect(CurrentDesignSchema.safeParse(input).success).toBe(true);

      const output = projectionOf(input);

      expect(output).toStrictEqual(expectedOf(input));
      expect(CurrentDesignSchema.safeParse(output).success).toBe(true);
    },
  );

  it("keeps an empty collection as an empty collection and an absent one absent", () => {
    const withEmpty: Design = {
      ...maximalUDocument(),
      emptyColumns: [],
      columnExtents: [],
    };
    const withoutAny = maximalUDocument() as {
      -readonly [K in keyof Design]?: Design[K];
    };
    delete withoutAny.emptyColumns;
    delete withoutAny.columnExtents;

    const emptied = projectionOf(withEmpty);
    const absent = projectionOf(withoutAny as Design);

    expect(emptied.emptyColumns).toStrictEqual([]);
    expect(emptied.columnExtents).toStrictEqual([]);
    expect(Object.keys(absent)).not.toContain("emptyColumns");
    expect(Object.keys(absent)).not.toContain("columnExtents");
  });

  it("states no member as undefined anywhere: a document never states an absent setting", () => {
    const output = projectionOf(maximalUDocument());

    const statedAsUndefined: string[] = [];
    JSON.stringify(output, function (key, value: unknown) {
      if (value === undefined) statedAsUndefined.push(key);
      return value;
    });
    const hasUndefinedMember = (value: unknown): boolean =>
      typeof value === "object" && value !== null
        ? Object.values(value).some(
            (member) => member === undefined || hasUndefinedMember(member),
          )
        : false;
    expect(hasUndefinedMember(output)).toBe(false);
    expect(statedAsUndefined).toEqual([]);
  });

  it("a document with no placements projects to no placements and mints no identifier", () => {
    const context = contextWith();

    const output = projectionOf(
      { ...maximalUDocument(), placements: [] },
      context,
    );

    expect(output.placements).toEqual([]);
    expect(context.minted()).toBe(0);
  });
});

describe("a reference is kept only when it is held (A8a-1 closed set)", () => {
  const settingsOf = (settings: Design["settings"]): Design => ({
    ...maximalUDocument(),
    settings,
  });

  it("drops a hardware tier id placed in the material field, and a material id placed in the hardware field", () => {
    const output = projectionOf(
      settingsOf({
        cabinetDepthMm: 600,
        materialTierId: HELD_HARDWARE_TIER_IDS[0] ?? "",
        hardwareTierId: HELD_MATERIAL_TIER_IDS[0] ?? "",
      }),
    );

    expect(output.settings).toStrictEqual({ cabinetDepthMm: 600 });
  });

  it.each([
    ["a held id with a trailing space", `${HELD_MATERIAL_TIER_IDS[0] ?? ""} `],
    [
      "a held id in another case",
      (HELD_MATERIAL_TIER_IDS[0] ?? "").toUpperCase(),
    ],
    ["a prefix of a held id", (HELD_MATERIAL_TIER_IDS[0] ?? "").slice(0, -1)],
    ["a held build id", HELD_BUILD_ID],
    ["an object-prototype name", "constructor"],
    ["the empty string", ""],
  ])("drops %s from the tier fields", (_name, planted) => {
    const output = projectionOf(
      settingsOf({
        cabinetDepthMm: 600,
        materialTierId: planted,
        hardwareTierId: planted,
      }),
    );

    expect(output.settings).toStrictEqual({ cabinetDepthMm: 600 });
  });

  it.each([
    ["a tier id of the customer's", `${SENTINEL}tier`],
    ["a tier id held by the other group", HELD_HARDWARE_TIER_IDS[0] ?? ""],
  ])(
    "with no held tiers at all, %s is dropped from both fields",
    (_name, planted) => {
      const output = projectionOf(
        settingsOf({
          cabinetDepthMm: 600,
          materialTierId: planted,
          hardwareTierId: planted,
        }),
        contextWith({ heldMaterialTierIds: [], heldHardwareTierIds: [] }),
      );

      expect(output.settings).toStrictEqual({ cabinetDepthMm: 600 });
    },
  );

  it.each([
    ["a tier id", `${SENTINEL}ion@example.test`],
    ["a build id outside the catalogue's keys", "constructor"],
    ["the empty string", ""],
  ])(
    "drops %s from `depthFromBuildId` on a column and on an extent, and from nothing else",
    (_name, planted) => {
      const input: Design = {
        ...maximalUDocument(),
        emptyColumns: [{ ...COLUMN, depthFromBuildId: planted }],
        columnExtents: [{ ...COLUMN, depthFromBuildId: planted }],
      };

      const output = projectionOf(input);

      expect(output.emptyColumns).toStrictEqual([COLUMN]);
      expect(output.columnExtents).toStrictEqual([COLUMN]);
    },
  );
});

describe("a member the projection does not name cannot reach the output (A8a-2)", () => {
  /** The document as a customer's database row could have held it if a column were added to it: every object level
   *  carries members the schema does not know, set to text of the customer's. */
  function documentWithForeignMembers(): Design {
    const plant = (value: object): object => ({
      ...value,
      name: `${SENTINEL}name`,
      accountId: `${SENTINEL}account`,
      visitorId: `${SENTINEL}visitor`,
      token: `${SENTINEL}token`,
      notes: `${SENTINEL}notes`,
      phone: `${SENTINEL}0722`,
    });
    const input = maximalUDocument();
    return plant({
      ...input,
      room: plant(input.room),
      placements: input.placements.map((placement) =>
        plant({
          ...placement,
          body: plant({
            ...placement.body,
            finish:
              placement.body.finish === undefined
                ? undefined
                : plant(placement.body.finish),
          }),
        }),
      ),
      emptyColumns: (input.emptyColumns ?? []).map(plant),
      columnExtents: (input.columnExtents ?? []).map(plant),
      settings: plant({
        ...input.settings,
        finish: plant(input.settings?.finish ?? {}),
      }),
    }) as Design;
  }

  it("copies none of them, at any depth", () => {
    const output = projectionOf(documentWithForeignMembers());

    expect(JSON.stringify(output)).not.toContain(SENTINEL);
    expect(output).toStrictEqual(expectedOf(maximalUDocument()));
  });

  it("is not moved by a `__proto__` member read from JSON", () => {
    const poisoned = JSON.parse(
      JSON.stringify(maximalUDocument()).replace(
        '"presetId"',
        `"__proto__":{"name":"${SENTINEL}proto"},"presetId"`,
      ),
    ) as Design;

    const output = projectionOf(poisoned);

    expect(JSON.stringify(output)).not.toContain(SENTINEL);
    expect(Object.getPrototypeOf(output)).toBe(Object.prototype);
    expect(({} as { name?: string }).name).toBeUndefined();
  });
});

describe("a value outside a closed vocabulary does not survive (A8a-1: every string is of the closed set)", () => {
  // The reader's parse refuses these before the projection ever sees them, so this is defence in depth: the projection's
  // own contract is "no free text a customer could have written may survive", and a document that arrives by any other
  // path must not be the one that proves the contract was borrowed from a parser.
  const PLANTED_BY_PATH: readonly (readonly [
    string,
    (design: Design) => void,
  ])[] = [
    [
      "a body finish `value` that is not #rrggbb",
      (design) => {
        const [first] = design.placements;
        if (first === undefined) throw new Error("no body");
        first.body.finish = {
          kind: "free-colour",
          value: `${SENTINEL}Ion 0722 123 456`,
        };
      },
    ],
    [
      "a body finish `entryId` that is not a palette entry",
      (design) => {
        const [first] = design.placements;
        if (first === undefined) throw new Error("no body");
        first.body.finish = {
          kind: "palette-entry",
          entryId: `${SENTINEL}ion@example.test`,
        } as never;
      },
    ],
    [
      "a settings finish `value` that is not #rrggbb",
      (design) => {
        design.settings = {
          ...design.settings,
          finish: { kind: "free-colour", value: `${SENTINEL}Str. Florilor 4` },
        };
      },
    ],
    [
      "a settings finish `entryId` that is not a palette entry",
      (design) => {
        design.settings = {
          ...design.settings,
          finish: { kind: "palette-entry", entryId: `${SENTINEL}x` as never },
        };
      },
    ],
    [
      "a wall that is not A, B or C",
      (design) => {
        const [first] = design.placements;
        if (first === undefined) throw new Error("no body");
        (first as { wall: string }).wall = `${SENTINEL}wall`;
      },
    ],
    [
      "a handle that is not steel, black or push",
      (design) => {
        const [first] = design.placements;
        if (first === undefined) throw new Error("no body");
        (first.body as { handle?: string }).handle = `${SENTINEL}handle`;
      },
    ],
    [
      "a room shape that is not L, linear or U",
      (design) => {
        (design.room as { shape: string }).shape = `${SENTINEL}shape`;
      },
    ],
  ];

  it.each(PLANTED_BY_PATH)("%s", (_name, plant) => {
    const input = maximalUDocument();
    plant(input);

    const projection = presetFromCustomerDesign(input, contextWith());

    const survivingText = projection.ok
      ? JSON.stringify(projection.design)
      : "";
    expect(survivingText).not.toContain(SENTINEL);
  });
});

describe("identifiers (A8a-1)", () => {
  it("gives every placement its own fresh id, in order, whatever ids the customer's document holds", () => {
    const sameId = maximalUDocument();
    sameId.placements.forEach((placement) => {
      placement.id = "duplicate";
    });
    const lookingFresh = maximalUDocument();
    lookingFresh.placements.forEach((placement, index) => {
      placement.id = `fresh-${String(2 - index)}`;
    });

    const fromSame = projectionOf(sameId);
    const fromLookingFresh = projectionOf(lookingFresh);

    const expectedIds = ["fresh-0", "fresh-1", "fresh-2"];
    expect(fromSame.placements.map(({ id }) => id)).toEqual(expectedIds);
    expect(fromLookingFresh.placements.map(({ id }) => id)).toEqual(
      expectedIds,
    );
  });

  it("asks the id source exactly once for each placement, and not at all for a refused document", () => {
    const accepted = contextWith();
    projectionOf(maximalUDocument(), accepted);
    const refused = contextWith();
    const input = maximalUDocument();
    const [first] = input.placements;
    if (first === undefined) throw new Error("no body");
    first.body = { ...first.body, buildId: `${SENTINEL}unknown` };

    const outcome = presetFromCustomerDesign(input, refused);

    expect(accepted.minted()).toBe(3);
    expect(outcome).toEqual({ ok: false, code: "UNKNOWN_BUILD_ID" });
    expect(refused.minted()).toBe(0);
  });

  it("takes the timestamp and the id source from the context and from nowhere else", () => {
    const output = projectionOf(
      maximalUDocument(),
      contextWith({
        occurredAt: "2040-12-31T23:59:59.999Z",
        freshPlacementId: () => "the-one-id",
      }),
    );

    expect(output.createdAt).toBe("2040-12-31T23:59:59.999Z");
    expect(output.updatedAt).toBe("2040-12-31T23:59:59.999Z");
    expect(output.placements.map(({ id }) => id)).toEqual([
      "the-one-id",
      "the-one-id",
      "the-one-id",
    ]);
  });
});

describe("determinism and purity", () => {
  it("is the same output for the same input and context, and leaves a deeply frozen input alone", () => {
    const frozen = deepFreeze(maximalUDocument());

    expect(projectionOf(frozen)).toStrictEqual(projectionOf(frozen));
  });

  it("shares no object with the customer's document, so a later edit of the preset cannot reach back", () => {
    const input = maximalUDocument();

    const output = projectionOf(input);

    const objectsOf = (value: unknown): object[] =>
      typeof value === "object" && value !== null
        ? [value, ...Object.values(value).flatMap(objectsOf)]
        : [];
    const inputObjects = new Set(objectsOf(input));
    expect(
      objectsOf(output).filter((shared) => inputObjects.has(shared)),
    ).toEqual([]);
  });
});

describe("over generated kitchens (A8a-1: the geometry is the customer's own)", () => {
  const wallArbitrary = fc.constantFrom<"A" | "B" | "C">("A", "B", "C");
  const placementArbitrary = fc.record({
    id: fc
      .string({ minLength: 1, maxLength: 12 })
      .map((text) => `${SENTINEL}${text}`),
    wall: wallArbitrary,
    alongMm: fc.integer({ min: 0, max: 20_000 }),
    y0Mm: fc.integer({ min: 0, max: 3_000 }),
    body: fc.record(
      {
        buildId: fc.constantFrom(...HELD_BUILD_IDS),
        widthMm: fc.integer({ min: 1, max: 3_000 }),
        heightMm: fc.integer({ min: 1, max: 3_000 }),
        seatDepthMm: fc.integer({ min: 1, max: 900 }),
        handle: fc.constantFrom("steel", "black", "push"),
      },
      {
        requiredKeys: ["buildId", "widthMm", "heightMm"],
        noNullPrototype: true,
      },
    ),
  });

  propertyTest.prop([fc.array(placementArbitrary, { maxLength: 40 })], {
    numRuns: 200,
  })(
    "keeps every number, wall, handle, build id and the order, and mints one distinct id per placement",
    (generated) => {
      const input: Design = { ...maximalUDocument(), placements: generated };

      const output = projectionOf(input);

      const withoutIds = (design: Design) =>
        design.placements.map((placement) => ({ ...placement, id: "" }));
      expect(withoutIds(output)).toStrictEqual(withoutIds(input));
      expect(new Set(output.placements.map(({ id }) => id)).size).toBe(
        generated.length,
      );
      expect(JSON.stringify(output)).not.toContain(SENTINEL);
    },
  );
});

function deepFreeze<Value>(value: Value): Value {
  if (typeof value === "object" && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}
