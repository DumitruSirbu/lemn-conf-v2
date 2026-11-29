import { fc } from "@fast-check/vitest";
import {
  FREE_COLOUR_PATTERN,
  KITCHEN_L_DESIGN,
  PALETTE_ENTRY_IDS,
  isShowablePresetName,
  presetNameFactsOf,
} from "@lemnaria/configurator-domain";
import type { Design, Finish } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import { executableStatementsOf } from "../src/migration-safety.js";
import type { PresetShape } from "../src/preset-repository.js";
import { planReplacement } from "../src/staff-preset-store.js";
import type {
  ReplacePresetContentRequest,
  StaffPresetRefusal,
} from "../src/staff-preset-store.js";
import { newFakeStaffPresetWorld } from "./support/fake-staff-preset-world.js";
import type { DeadSessionKind } from "./support/qa-m13-w1b-attack-contract.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  A_PNG,
  PLANTED_HEIGHT_MM,
  WALLS_OF,
  createdAtOfRank,
  designInRoomOf,
} from "./support/staff-preset-fixtures.js";

/** Adversarial tests of `replaceContent` against the fake and the pure planning; the SQL is the statements file's. */
const SESSION = {
  sessionTokenHash: "a".repeat(64),
  idleLifetimeSeconds: { client: 1, operator: 1, administrator: 1 },
};
const PRESET_ID = "P".repeat(21);
const MAX_ACCEPTED_REVISION = 2_147_483_646;
const SHAPES: readonly PresetShape[] = ["linear", "L", "U"];

function aRequest(
  changes: Partial<ReplacePresetContentRequest> = {},
): ReplacePresetContentRequest {
  return {
    session: SESSION,
    presetId: PRESET_ID,
    expectedRevision: 1,
    design: designInRoomOf("L"),
    thumbnail: A_PNG,
    thumbnailType: "image/png",
    ...changes,
  };
}

function refusalOf(request: ReplacePresetContentRequest): unknown {
  try {
    planReplacement(request);
  } catch (failure) {
    return (failure as { refusal?: unknown }).refusal;
  }
  return undefined;
}

type Room = Design["room"];

/** A design in an arbitrary room: every wall and the height named, so a test can move any one of them. */
function designWithRoom(room: Room): Design {
  return { ...KITCHEN_L_DESIGN, room };
}

function roomOf(
  shape: PresetShape,
  moved: Partial<Record<"a" | "b" | "c" | "height" | "depth", number>> = {},
): Room {
  const { aMm, bMm, cMm } = WALLS_OF[shape];
  const depth = moved.depth ?? (bMm ?? 2400) + (moved.b ?? 0);
  return {
    shape,
    widthMm: aMm + (moved.a ?? 0),
    depthMm: shape === "linear" ? (moved.depth ?? 2400) : depth,
    heightMm: PLANTED_HEIGHT_MM + (moved.height ?? 0),
    ...(cMm === undefined ? {} : { wallCMm: cMm + (moved.c ?? 0) }),
  };
}

/** The walls of `shape` that exist, as the keys `roomOf` moves. */
const WALLS_OF_SHAPE: Readonly<
  Record<PresetShape, readonly ("a" | "b" | "c")[]>
> = {
  linear: ["a"],
  L: ["a", "b"],
  U: ["a", "b", "c"],
};

async function attempt(
  presetShape: PresetShape,
  design: Design,
  expectedRevision = 1,
) {
  const world = newFakeStaffPresetWorld();
  const staff = await world.aStaffMember();
  const presetId = await world.aPreset({ shape: presetShape });
  const before = await world.contentOf(presetId);
  const columnsBefore = await world.roomAndIdentityOf(presetId);
  const result = await world.store.replaceContent({
    session: staff.session,
    presetId,
    expectedRevision,
    design,
    typedName: "Noua",
    thumbnail: Uint8Array.of(9, 9),
    thumbnailType: "image/webp",
  });
  return {
    world,
    staff,
    presetId,
    result,
    before,
    columnsBefore,
  };
}

async function expectNothingWritten(
  outcome: Awaited<ReturnType<typeof attempt>>,
): Promise<void> {
  const { world, staff, presetId, before, columnsBefore } = outcome;
  expect(await world.contentOf(presetId)).toEqual(before);
  expect(await world.roomAndIdentityOf(presetId)).toBe(columnsBefore);
  expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
}

describe("replaceContent: the room, on every wall and the height", () => {
  const MOVES: readonly (readonly [PresetShape, "a" | "b" | "c" | "height"])[] =
    [
      ...SHAPES.flatMap((shape) =>
        WALLS_OF_SHAPE[shape].map((wall) => [shape, wall] as const),
      ),
      ...SHAPES.map((shape) => [shape, "height"] as const),
    ];

  it.each(MOVES)(
    "a %s preset is not replaced by a design whose wall or height %s is 1 mm off, in either direction",
    async (shape, moved) => {
      for (const millimetres of [-1, 1]) {
        const outcome = await attempt(
          shape,
          designWithRoom(roomOf(shape, { [moved]: millimetres })),
        );

        expect(outcome.result).toEqual({ kind: "room-differs" });
        await expectNothingWritten(outcome);
      }
    },
  );

  it.each(SHAPES)(
    "a %s preset is replaced by a design in exactly its room (the control for the cases above)",
    async (shape) => {
      const outcome = await attempt(shape, designWithRoom(roomOf(shape)));

      expect(outcome.result).toEqual({ kind: "replaced", revision: 2 });
    },
  );

  it("is not fooled by any single wall or height moved by any non-zero amount (property)", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...MOVES),
        fc
          .integer({ min: -500, max: 500 })
          .filter((millimetres) => millimetres !== 0),
        async ([shape, moved], millimetres) => {
          const outcome = await attempt(
            shape,
            designWithRoom(roomOf(shape, { [moved]: millimetres })),
          );

          expect(outcome.result).toEqual({ kind: "room-differs" });
          await expectNothingWritten(outcome);
        },
      ),
      { numRuns: 120 },
    );
  });

  const SHAPE_CHANGES = SHAPES.flatMap((preset) =>
    SHAPES.filter((design) => design !== preset).map(
      (design) => [preset, design] as const,
    ),
  );

  it.each(SHAPE_CHANGES)(
    "a %s preset is not replaced by a %s design, whatever walls it shares",
    async (presetShape, designShape) => {
      const outcome = await attempt(
        presetShape,
        designWithRoom(roomOf(designShape)),
      );

      expect(outcome.result).toEqual({ kind: "room-differs" });
      await expectNothingWritten(outcome);
    },
  );

  it("is not fooled by a shape change that keeps wall A and the height, and gives the new shape no extra walls (L to linear, U to L)", async () => {
    const linearDesign = designWithRoom({
      shape: "linear",
      widthMm: 3200,
      depthMm: 2400,
      heightMm: PLANTED_HEIGHT_MM,
    });
    const lDesignOfUsWalls = designWithRoom({
      shape: "L",
      widthMm: 3200,
      depthMm: 2400,
      heightMm: PLANTED_HEIGHT_MM,
    });

    expect((await attempt("L", linearDesign)).result).toEqual({
      kind: "room-differs",
    });
    expect((await attempt("U", lDesignOfUsWalls)).result).toEqual({
      kind: "room-differs",
    });
  });

  it("does not take a straight room's drawn floor depth for a wall: any depth is the same room (the preset has no wall B)", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1_500, max: 4_000 }),
        async (depth) => {
          const outcome = await attempt(
            "linear",
            designWithRoom(roomOf("linear", { depth })),
          );

          expect(outcome.result).toEqual({ kind: "replaced", revision: 2 });
        },
      ),
      { numRuns: 25 },
    );
  });

  it.each([
    [
      "a U design that names no wall C",
      "U" as const,
      { shape: "U", widthMm: 3200, depthMm: 2400, heightMm: PLANTED_HEIGHT_MM },
    ],
    [
      "an L design that names a wall C it cannot have",
      "L" as const,
      { ...roomOf("L"), wallCMm: 2800 },
    ],
  ] as const)(
    "refuses %s before any statement, as content that is not storable, and writes nothing",
    async (_name, presetShape, room) => {
      const world = newFakeStaffPresetWorld();
      const staff = await world.aStaffMember();
      const presetId = await world.aPreset({ shape: presetShape });
      const before = await world.contentOf(presetId);

      const failure = await rejectionOf(
        world.store.replaceContent(
          aRequest({
            session: staff.session,
            presetId,
            design: designWithRoom(room as Room),
          }),
        ),
      );

      expect(failure).toMatchObject({
        failure: "invalid-request",
        refusal: "CONTENT_NOT_STORABLE",
      });
      expect(await world.contentOf(presetId)).toEqual(before);
      expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
    },
  );

  it("leaves a corner direction to the caller: it is no column, so the store does not compare it (P-12a)", async () => {
    const flipped: Room = { ...roomOf("L"), cornerDirection: "right" };

    const outcome = await attempt("L", designWithRoom(flipped));

    // The whole-room comparison, cornerDirection included, is the update route's; the store compares columns only.
    expect(outcome.result.kind).toBe("replaced");
  });
});

describe("replaceContent: the expected revision over its range", () => {
  it("is accepted for every whole number from 1 to the largest whose successor fits an integer column, and for nothing else (property)", () => {
    const outsideTheRange = fc.oneof(
      fc.integer({ min: -2_147_483_648, max: 0 }),
      fc.integer({ min: MAX_ACCEPTED_REVISION + 1, max: 2 ** 31 + 10 }),
      fc.double({ noNaN: false }).filter((value) => !Number.isInteger(value)),
      fc.constantFrom(
        Number.NaN,
        Infinity,
        -Infinity,
        -0,
        Number.MAX_SAFE_INTEGER,
        Number.MIN_SAFE_INTEGER,
        2 ** 53,
      ),
    );

    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: MAX_ACCEPTED_REVISION }),
        (expectedRevision) => {
          expect(planReplacement(aRequest({ expectedRevision }))).toMatchObject(
            {
              expectedRevision,
            },
          );
        },
      ),
      { numRuns: 300 },
    );
    fc.assert(
      fc.property(outsideTheRange, (expectedRevision) => {
        expect(refusalOf(aRequest({ expectedRevision }))).toBe(
          "REVISION_NOT_WELL_FORMED" satisfies StaffPresetRefusal,
        );
      }),
      { numRuns: 300 },
    );
  });

  it.each([
    ["a text", "2"],
    ["a bigint", 2n],
    ["null", null],
    ["undefined", undefined],
    ["an object", { valueOf: () => 2 }],
    ["a boxed number", Object(2) as unknown],
    ["a list", [2]],
  ])("refuses %s, which is not a number", (_name, expectedRevision) => {
    expect(
      refusalOf(aRequest({ expectedRevision: expectedRevision as never })),
    ).toBe("REVISION_NOT_WELL_FORMED");
  });

  it("refuses the revision before the name, so a request that is wrong twice is refused for the revision", () => {
    expect(refusalOf(aRequest({ expectedRevision: 0, typedName: "" }))).toBe(
      "REVISION_NOT_WELL_FORMED",
    );
  });

  it("takes a preset at the last revision whose successor fits, and leaves it at the largest an integer column holds", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    const id = "L".repeat(21);
    world.fake.plant({
      id,
      shape: "L",
      walls: WALLS_OF.L,
      heightMm: PLANTED_HEIGHT_MM,
      thumbnail: A_PNG,
      thumbnailType: "image/png",
      status: "published",
      sortPosition: null,
      createdAt: createdAtOfRank(1),
      contentRevision: MAX_ACCEPTED_REVISION,
    });

    const result = await world.store.replaceContent(
      aRequest({
        session: staff.session,
        presetId: id,
        expectedRevision: MAX_ACCEPTED_REVISION,
      }),
    );

    expect(result).toEqual({ kind: "replaced", revision: 2_147_483_647 });
  });

  it("answers a stale or a future revision with revision-changed, writes nothing, and takes the current one: any revision a preset can hold (property)", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 6 }),
        fc.integer({ min: 1, max: 12 }),
        async (heldRevision, expectedRevision) => {
          const world = newFakeStaffPresetWorld();
          const staff = await world.aStaffMember();
          const presetId = "R".repeat(21);
          world.fake.plant({
            id: presetId,
            shape: "L",
            walls: WALLS_OF.L,
            heightMm: PLANTED_HEIGHT_MM,
            typedName: "Veche",
            thumbnail: A_PNG,
            thumbnailType: "image/png",
            status: "published",
            sortPosition: null,
            createdAt: createdAtOfRank(1),
            contentRevision: heldRevision,
          });
          const before = await world.contentOf(presetId);

          const result = await world.store.replaceContent(
            aRequest({
              session: staff.session,
              presetId,
              expectedRevision,
              typedName: "Noua",
            }),
          );

          if (expectedRevision === heldRevision) {
            expect(result).toEqual({
              kind: "replaced",
              revision: heldRevision + 1,
            });
          } else {
            expect(result).toEqual({ kind: "revision-changed" });
            expect(await world.contentOf(presetId)).toEqual(before);
            expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
          }
        },
      ),
      { numRuns: 80 },
    );
  });

  it("refuses to plant a preset at revision 0 or below, as the table's check does", () => {
    const world = newFakeStaffPresetWorld();

    for (const contentRevision of [0, -1]) {
      expect(() => {
        world.fake.plant({
          id: "Z".repeat(21),
          shape: "L",
          walls: WALLS_OF.L,
          heightMm: PLANTED_HEIGHT_MM,
          thumbnail: A_PNG,
          thumbnailType: "image/png",
          status: "published",
          sortPosition: null,
          createdAt: createdAtOfRank(1),
          contentRevision,
        });
      }).toThrow();
    }
  });
});

describe("replaceContent: what planning takes for content that is not storable", () => {
  function designWhoseRoomThrows(failure: unknown): Design {
    return {
      ...KITCHEN_L_DESIGN,
      get room(): Design["room"] {
        throw failure;
      },
    };
  }

  it("refuses a design whose room cannot be read when the read throws an Error, and carries that error as the cause", () => {
    const unreadable = new TypeError("no room");
    let refused: unknown;

    try {
      planReplacement(aRequest({ design: designWhoseRoomThrows(unreadable) }));
    } catch (failure) {
      refused = failure;
    }

    expect(refused).toMatchObject({
      failure: "invalid-request",
      refusal: "CONTENT_NOT_STORABLE",
    });
    expect((refused as Error).cause).toBe(unreadable);
  });

  it("lets a throw that is no Error out as it is, so a fault in the plan is not taken for bad content", () => {
    const fault = "not an Error";

    expect(() =>
      planReplacement(aRequest({ design: designWhoseRoomThrows(fault) })),
    ).toThrow(fault);
  });
});

describe("replaceContent: the typed name", () => {
  const COMBINING_E = "e\u0301";
  const ASTRAL = "\u{1D49C}";

  it.each([
    ["a blank name", " "],
    ["a name with a leading space", " Mea"],
    ["a name with a trailing space", "Mea "],
    ["a non-breaking space only", "\u00a0"],
    ["a name with a trailing tab", "Mea\t"],
    ["a name not in NFC", `Caf${COMBINING_E}`],
    ["a name with a zero-width space", "Me\u200ba"],
    ["a name with a right-to-left override", "Mea\u202e"],
    ["a name with a soft hyphen", "Me\u00ada"],
    ["a name with a line separator", "Me\u2028a"],
    ["a name with a NUL", "Me\u0000a"],
    ["a name with a lone surrogate", "Me\ud800a"],
    ["a name of 81 characters", "a".repeat(81)],
    ["a name of 81 astral characters", ASTRAL.repeat(81)],
  ])(
    "refuses %s as content that is not storable, with no value named",
    (_name, typedName) => {
      expect(refusalOf(aRequest({ typedName }))).toBe("CONTENT_NOT_STORABLE");
    },
  );

  it("accepts 80 characters, counted as the column counts them: 80 astral characters are 80, not 160", () => {
    expect(
      planReplacement(aRequest({ typedName: "a".repeat(80) })).typedName,
    ).toBe("a".repeat(80));
    expect(
      planReplacement(aRequest({ typedName: ASTRAL.repeat(80) })).typedName,
    ).toBe(ASTRAL.repeat(80));
  });

  it("is accepted exactly when the domain's rule shows the name, and then holds text a database can store (property)", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.string({ unit: "binary", maxLength: 90 }),
          fc.string({ unit: "grapheme", maxLength: 90 }),
          fc.constantFrom(" ", "", "\u00a0 ", "x ", " x"),
        ),
        (typedName) => {
          const refusal = refusalOf(aRequest({ typedName }));

          if (isShowablePresetName(typedName)) {
            expect(refusal).toBeUndefined();
            expect(planReplacement(aRequest({ typedName })).typedName).toBe(
              typedName,
            );
            expect(Buffer.from(typedName, "utf8").toString("utf8")).toBe(
              typedName,
            );
            expect(typedName).not.toContain("\u0000");
          } else {
            expect(refusal).toBe("CONTENT_NOT_STORABLE");
          }
        },
      ),
      { numRuns: 400 },
    );
  });

  it("stores an absent name and an explicitly undefined name as null, both a cleared name", () => {
    const absent = planReplacement(aRequest());
    const undefinedName = planReplacement(
      aRequest({ typedName: undefined as never }),
    );

    expect(absent.typedName).toBeNull();
    expect(undefinedName.typedName).toBeNull();
  });

  it("answers a null typed name as a refusal and never as a cleared name: null is the column's, not the request's", () => {
    // A TypeScript caller cannot send null; a route that parses JSON might. Pinned so a change is a decision.
    expect(refusalOf(aRequest({ typedName: null as never }))).toBe(
      "CONTENT_NOT_STORABLE",
    );
  });

  it("stores a name with quotes, a comment marker and a semicolon verbatim", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    const presetId = await world.aPreset({ typedName: "Veche" });
    const verbatim = `L'bucatarie "mea" -- ; drop table presets`;

    await world.store.replaceContent(
      aRequest({ session: staff.session, presetId, typedName: verbatim }),
    );

    expect((await world.contentOf(presetId))?.typedName).toBe(verbatim);
  });

  it("writes nothing for a name that is not storable, even where the room and revision are right", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    const presetId = await world.aPreset({ typedName: "Veche" });
    const before = await world.contentOf(presetId);

    const failure = await rejectionOf(
      world.store.replaceContent(
        aRequest({ session: staff.session, presetId, typedName: " Mea" }),
      ),
    );

    expect(failure).toMatchObject({
      failure: "invalid-request",
      refusal: "CONTENT_NOT_STORABLE",
    });
    expect(await world.contentOf(presetId)).toEqual(before);
    expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
  });
});

/** What Postgres prints for a flat `jsonb` object: keys by length, then bytes, `": "` and `", "` between. */
function jsonbTextOf(value: Readonly<Record<string, string>>): string {
  const members = Object.entries(value)
    .sort(
      ([left], [right]) =>
        left.length - right.length || (left < right ? -1 : 1),
    )
    .map(
      ([key, member]) => `${JSON.stringify(key)}: ${JSON.stringify(member)}`,
    );
  return `{${members.join(", ")}}`;
}

function finishCheckPattern(): RegExp {
  const migration = readMigrationFiles().find((file) =>
    file.fileName.startsWith("0032_"),
  );
  const checkStatement = executableStatementsOf(migration?.sql ?? "")[3] ?? "";
  const source = /finish::text ~ '(.*)'\); end if/.exec(checkStatement)?.[1];
  if (source === undefined) throw new Error("the finish check has no pattern");
  return new RegExp(source);
}

function settingsWithoutFinish(): Design["settings"] {
  return Object.fromEntries(
    Object.entries(KITCHEN_L_DESIGN.settings ?? {}).filter(
      ([key]) => key !== "finish",
    ),
  ) as Design["settings"];
}

function designWithFinish(finish: Finish | undefined): Design {
  const settings = settingsWithoutFinish();
  return {
    ...designInRoomOf("L"),
    settings: finish === undefined ? settings : { ...settings, finish },
  };
}

function designWithNoMaterialDefault(): Design {
  return {
    ...designInRoomOf("L"),
    settings: {
      ...settingsWithoutFinish(),
      materialTierId: "material.undeclared-by-this-build",
    },
  };
}

describe("replaceContent: the finish is the design's, and the migration's check admits every one the product can write", () => {
  const HEX_DIGIT = fc.constantFrom(..."0123456789abcdefABCDEF".split(""));
  const anyFreeColour = fc.array(HEX_DIGIT, { minLength: 6, maxLength: 6 }).map(
    (digits): Finish => ({
      kind: "free-colour",
      value: `#${digits.join("")}`,
    }),
  );
  const anyPaletteFinish = fc
    .constantFrom(...PALETTE_ENTRY_IDS)
    .map((entryId): Finish => ({ kind: "palette-entry", entryId }));

  it("is admitted by the check's pattern, as the database prints it, for every palette entry the domain declares and for any free colour (property)", () => {
    const pattern = finishCheckPattern();

    fc.assert(
      fc.property(fc.oneof(anyPaletteFinish, anyFreeColour), (finish) => {
        const plan = planReplacement(
          aRequest({ design: designWithFinish(finish) }),
        );
        const stored = JSON.parse(plan.finishJson ?? "null") as Record<
          string,
          string
        >;

        expect(stored).toEqual(finish);
        expect(jsonbTextOf(stored)).toMatch(pattern);
      }),
      { numRuns: 300 },
    );
    for (const entryId of PALETTE_ENTRY_IDS) {
      expect(jsonbTextOf({ kind: "palette-entry", entryId }), entryId).toMatch(
        pattern,
      );
    }
  });

  it("is refused before any statement when it is not a finish, so the check's pattern is never the only guard (property)", () => {
    const pattern = finishCheckPattern();

    fc.assert(
      fc.property(fc.string({ maxLength: 260 }), (value) => {
        const design = designWithFinish({ kind: "free-colour", value });
        const refusal = refusalOf(aRequest({ design }));

        if (FREE_COLOUR_PATTERN.test(value)) {
          expect(refusal).toBeUndefined();
        } else {
          expect(refusal).toBe("CONTENT_NOT_STORABLE");
        }
        if (refusal === undefined) {
          expect(jsonbTextOf({ kind: "free-colour", value })).toMatch(pattern);
        }
      }),
      { numRuns: 300 },
    );
  });

  it.each([
    [
      "an entry no material offers",
      { kind: "palette-entry", entryId: "pal.inexistent" },
    ],
    ["a free colour with braces", { kind: "free-colour", value: "{#b8c4a1}" }],
    [
      "a free colour of 300 characters",
      { kind: "free-colour", value: `#${"a".repeat(299)}` },
    ],
    [
      "a finish with an extra key",
      { kind: "free-colour", value: "#b8c4a1", extra: "x" },
    ],
    ["a finish of no kind", { value: "#b8c4a1" }],
    ["a finish that is a text", "pal.alb"],
    ["a finish that is a list", [{ kind: "free-colour", value: "#b8c4a1" }]],
  ])("refuses a design whose kitchen finish is %s", (_name, finish) => {
    expect(
      refusalOf(aRequest({ design: designWithFinish(finish as never) })),
    ).toBe("CONTENT_NOT_STORABLE");
  });

  it("has no way for the caller to name it: stray finish, status, revision, position, room and id members of the request change nothing", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    const presetId = await world.aPreset({
      shape: "U",
      status: "hidden",
      sortPosition: 900_033,
    });
    const strayMembers = {
      finish: { kind: "free-colour", value: "#ffffff" },
      finishJson: '{"kind": "free-colour", "value": "#ffffff"}',
      status: "published",
      sortPosition: 1,
      contentRevision: 99,
      shape: "linear",
      walls: { aMm: 1 },
      heightMm: 1,
      id: "Q".repeat(21),
    };
    const roomColumns = await world.roomAndIdentityOf(presetId);

    const result = await world.store.replaceContent({
      ...aRequest({
        session: staff.session,
        presetId,
        design: designWithRoom(roomOf("U")),
      }),
      ...strayMembers,
    } as ReplacePresetContentRequest);

    expect(result).toEqual({ kind: "replaced", revision: 2 });
    expect((await world.contentOf(presetId))?.finish).toEqual(
      presetNameFactsOf(designWithRoom(roomOf("U"))).finish ?? null,
    );
    expect(await world.statusOf(presetId)).toBe("hidden");
    expect((await world.storedPositions()).get(presetId)).toBe(900_033);
    expect(await world.roomAndIdentityOf(presetId)).toBe(roomColumns);
  });

  it("plans only the closed list of members, whatever else the request carries", () => {
    const plan = planReplacement({
      ...aRequest(),
      finish: { kind: "free-colour", value: "#ffffff" },
      status: "hidden",
    } as ReplacePresetContentRequest);

    expect(Object.keys(plan).sort()).toEqual(
      [
        "session",
        "presetId",
        "expectedRevision",
        "room",
        "documentJson",
        "typedName",
        "thumbnailHex",
        "thumbnailType",
        "finishJson",
      ].sort(),
    );
  });

  it("stores the finish the design resolves to, a free colour as chosen, and null for a design with no finish: an old finish is not kept", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    const presetId = await world.aPreset();
    const FREE: Finish = { kind: "free-colour", value: "#b8c4a1" };
    const replace = (design: Design, expectedRevision: number) =>
      world.store.replaceContent(
        aRequest({
          session: staff.session,
          presetId,
          expectedRevision,
          design,
        }),
      );

    await replace(designWithFinish(FREE), 1);
    const afterFree = (await world.contentOf(presetId))?.finish;
    const noDefault = designWithNoMaterialDefault();
    expect(presetNameFactsOf(noDefault).finish).toBeUndefined();
    const second = await replace(noDefault, 2);

    expect(afterFree).toEqual(FREE);
    expect(second).toEqual({ kind: "replaced", revision: 3 });
    expect((await world.contentOf(presetId))?.finish).toBeNull();
  });
});

describe("replaceContent: a session that is not live, at every rung of the gate", () => {
  const DEAD: readonly DeadSessionKind[] = [
    "expired",
    "idle",
    "predates-a-password-change",
  ];
  const RUNGS: readonly [
    string,
    (presetId: string) => Partial<ReplacePresetContentRequest>,
  ][] = [
    ["the right revision and room", () => ({})],
    ["a stale revision", () => ({ expectedRevision: 7 })],
    ["a different room", () => ({ design: designInRoomOf("U") })],
    ["a preset no row has", () => ({ presetId: "N".repeat(21) })],
  ];

  it.each(
    DEAD.flatMap((kind) => RUNGS.map((rung) => [kind, ...rung] as const)),
  )(
    "a %s session gets not-recorded, never preset-not-found, revision-changed or room-differs, for %s",
    async (kind, _rung, changes) => {
      const world = newFakeStaffPresetWorld();
      const staff = await world.aStaffMemberWhoseSessionIs(kind);
      const presetId = await world.aPreset({ typedName: "Veche" });
      const before = await world.contentOf(presetId);

      const failure = await rejectionOf(
        world.store.replaceContent(
          aRequest({
            session: staff.session,
            presetId,
            ...changes(presetId),
          }),
        ),
      );

      expect(failure).toMatchObject({ failure: "not-recorded" });
      expect(await world.contentOf(presetId)).toEqual(before);
      expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
    },
  );

  it("takes the actor from the session and from nothing the request says: each editor's row names that editor", async () => {
    const world = newFakeStaffPresetWorld();
    const first = await world.aStaffMember();
    const second = await world.aStaffMember();
    const presetId = await world.aPreset();
    await world.store.replaceContent(
      aRequest({ session: first.session, presetId, expectedRevision: 1 }),
    );
    await world.store.replaceContent(
      aRequest({ session: second.session, presetId, expectedRevision: 2 }),
    );

    expect(await world.auditEventsOf(first.accountId)).toHaveLength(1);
    expect(await world.auditEventsOf(second.accountId)).toHaveLength(1);
  });
});

describe("replaceContent: a refused audit row takes the change with it", () => {
  it("leaves the content, the revision and the log as they were, and the same edit then goes through at the same revision", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    const presetId = await world.aPreset({ typedName: "Veche" });
    const before = await world.contentOf(presetId);
    world.fake.refuseNextAuditRow();

    const failure = await rejectionOf(
      world.store.replaceContent(
        aRequest({ session: staff.session, presetId, typedName: "Noua" }),
      ),
    );

    expect(failure).toMatchObject({ failure: "database" });
    expect(await world.contentOf(presetId)).toEqual(before);
    expect(world.fake.heldAuditEvents()).toEqual([]);
    expect(
      await world.store.replaceContent(
        aRequest({ session: staff.session, presetId, typedName: "Noua" }),
      ),
    ).toEqual({ kind: "replaced", revision: 2 });
    expect(world.fake.heldAuditEvents()).toHaveLength(1);
  });

  it("is spent by the one change it was meant for: a refused edit does not leave the next change to fail", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    const presetId = await world.aPreset();
    world.fake.refuseNextAuditRow();
    await rejectionOf(
      world.store.replaceContent(
        aRequest({ session: staff.session, presetId }),
      ),
    );

    const hidden = await world.store.setVisibility({
      session: staff.session,
      presetId,
      status: "hidden",
    });

    expect(hidden).toEqual({ kind: "changed" });
  });
});

describe("replaceContent: the revision under concurrent calls", () => {
  it("is 2 after an edit, a hide and a move at once, with the status and position those two wrote and one edit row", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    const presetId = await world.aPreset({ ageRank: 1 });
    const other = await world.aPreset({ ageRank: 2 });
    const order = [other, presetId];

    const [replaced, hidden, moved] = await Promise.all([
      world.store.replaceContent(
        aRequest({ session: staff.session, presetId, typedName: "Noua" }),
      ),
      world.store.setVisibility({
        session: staff.session,
        presetId,
        status: "hidden",
      }),
      world.store.moveTo({
        session: staff.session,
        presetId,
        toPosition: 1,
        expectedOrder: order,
      }),
    ]);

    expect(replaced).toEqual({ kind: "replaced", revision: 2 });
    expect(hidden).toEqual({ kind: "changed" });
    expect(moved.kind).toBe("moved");
    expect((await world.contentOf(presetId))?.revision).toBe(2);
    expect((await world.contentOf(presetId))?.typedName).toBe("Noua");
    expect(await world.statusOf(presetId)).toBe("hidden");
    expect((await world.storedPositions()).get(presetId)).toBe(1);
    expect(
      (await world.auditEventsOf(staff.accountId))
        .map(({ action }) => action)
        .sort(),
    ).toEqual(["preset-edited", "preset-hidden", "preset-moved"]);
  });

  it("gives one winner among several editors from one revision, and the winner's content stands (property)", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 2, max: 6 }), async (editors) => {
        const world = newFakeStaffPresetWorld();
        const staff = await world.aStaffMember();
        const presetId = await world.aPreset();

        const results = await Promise.all(
          Array.from({ length: editors }, (_n, index) =>
            world.store.replaceContent(
              aRequest({
                session: staff.session,
                presetId,
                typedName: `Editor ${String(index)}`,
              }),
            ),
          ),
        );

        const winners = results.flatMap((result, index) =>
          result.kind === "replaced" ? [index] : [],
        );
        expect(winners).toHaveLength(1);
        expect(
          results.filter(({ kind }) => kind === "revision-changed"),
        ).toHaveLength(editors - 1);
        expect((await world.contentOf(presetId))?.typedName).toBe(
          `Editor ${String(winners[0])}`,
        );
        expect((await world.contentOf(presetId))?.revision).toBe(2);
        expect(await world.auditEventsOf(staff.accountId)).toHaveLength(1);
      }),
      { numRuns: 25 },
    );
  });
});

describe("replaceContent: 0032 can be run again against a database that already has it", () => {
  const statements = executableStatementsOf(
    readMigrationFiles().find((file) => file.fileName.startsWith("0032_"))
      ?.sql ?? "",
  );
  const GUARDED_COLUMN = /^alter table presets add column if not exists \w+ /;
  const GUARDED_CONSTRAINT =
    /^do \$\$ begin if not exists \(\s*select 1 from pg_constraint where conname = '(\w+)' and conrelid = 'presets'::regclass\s*\) then alter table presets add constraint \1 check /;

  it("guards every statement: a column added only if it does not exist, a constraint added only inside a block that first finds it missing", () => {
    expect(statements.length).toBeGreaterThan(0);
    for (const statement of statements) {
      const isGuarded =
        GUARDED_COLUMN.test(statement) || GUARDED_CONSTRAINT.test(statement);

      expect(isGuarded, statement).toBe(true);
    }
  });

  it("names two different constraints, each added once, so a second run finds the first run's and adds nothing", () => {
    const names = statements.flatMap((statement) =>
      [...statement.matchAll(/add constraint (\w+)/g)].map(([, name]) => name),
    );

    expect(names).toHaveLength(2);
    expect(new Set(names).size).toBe(2);
  });
});
