import { fc } from "@fast-check/vitest";
import {
  FinishSchema,
  MATERIAL_IDS,
  PALETTE_ENTRY_IDS,
  presetNameFactsOf,
  presetRoomOf,
} from "@lemnaria/configurator-domain";
import type { Design, Finish } from "@lemnaria/configurator-domain";
import { nanoid } from "nanoid";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakePresetRepository } from "../src/fake-preset-repository.js";
import type { HeldStaffPreset } from "../src/fake-staff-preset-store.js";
import { NeonPresetRepository } from "../src/neon-preset-repository.js";
import { NeonStaffPresetStore } from "../src/neon-staff-preset-store.js";
import type { PresetShape } from "../src/preset-repository.js";
import type { PresetToRecord } from "../src/preset-repository.js";
import { storedFinishJsonOf } from "../src/preset-validation.js";
import { planReplacement } from "../src/staff-preset-store.js";
import { newFakeStaffPresetWorld } from "./support/fake-staff-preset-world.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  answerQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import type { SentQuery } from "./support/mocked-neon-query-driver.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  A_PNG,
  WALLS_OF,
  createdAtOfRank,
  designInRoomOf,
} from "./support/staff-preset-fixtures.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * M13 W5b, adversarial. The finish a save writes beside the document is the finish an update writes for the same
 * design, byte for byte, whatever the design's finish, material and key order; a finish no schema reads is refused
 * before any statement on either path; and a stored value that is no finish never takes the staff list away, in the
 * database's reading or the fake's.
 */
const SESSION = {
  sessionTokenHash: "a".repeat(64),
  idleLifetimeSeconds: { client: 1, operator: 1, administrator: 1 },
};
const SHAPES: readonly PresetShape[] = ["linear", "L", "U"];
const SWEEP = { seed: 20261116, numRuns: 400 };

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

function settingsOfL(): NonNullable<Design["settings"]> {
  return Object.fromEntries(
    Object.entries(designInRoomOf("L").settings ?? {}).filter(
      ([key]) => key !== "finish",
    ),
  ) as NonNullable<Design["settings"]>;
}

interface DesignChoice {
  readonly shape: PresetShape;
  readonly materialTierId: string;
  readonly finish: Finish | undefined;
  readonly keysReversed: boolean;
}

function designOf(choice: DesignChoice): Design {
  const finish =
    choice.finish === undefined
      ? undefined
      : choice.keysReversed
        ? (Object.fromEntries(
            Object.entries(choice.finish).reverse(),
          ) as unknown as Finish)
        : choice.finish;
  return {
    ...designInRoomOf(choice.shape),
    settings: {
      ...settingsOfL(),
      materialTierId: choice.materialTierId,
      ...(finish === undefined ? {} : { finish }),
    },
  };
}

const aPaletteFinish: fc.Arbitrary<Finish> = fc
  .constantFrom(...PALETTE_ENTRY_IDS)
  .map((entryId) => ({ kind: "palette-entry", entryId }));
const aFreeColour: fc.Arbitrary<Finish> = fc
  .stringMatching(/^#[0-9a-fA-F]{6}$/)
  .map((value) => ({ kind: "free-colour", value }));
const aDesignChoice: fc.Arbitrary<DesignChoice> = fc.record({
  shape: fc.constantFrom(...SHAPES),
  materialTierId: fc.constantFrom(
    ...MATERIAL_IDS,
    "material.undeclared-by-this-build",
  ),
  finish: fc.option(fc.oneof(aPaletteFinish, aFreeColour), { nil: undefined }),
  keysReversed: fc.boolean(),
});

function presetOf(design: Design): PresetToRecord {
  const { shape, walls, heightMm } = presetRoomOf(design);
  return {
    shape,
    walls,
    heightMm,
    design,
    thumbnail: A_PNG,
    thumbnailType: "image/png",
  };
}

function finishJsonOfTheUpdate(design: Design): string | null {
  return planReplacement({
    session: SESSION,
    presetId: "P".padEnd(21, "0"),
    expectedRevision: 1,
    design,
    thumbnail: A_PNG,
    thumbnailType: "image/png",
  }).finishJson;
}

/** The insert's own values end where its `on conflict` begins, and `finish` is the last column it names. */
function valueBoundToTheInsertsLastColumn(
  sent: SentQuery | undefined,
): unknown {
  const insertText =
    sent?.text.slice(0, sent.text.indexOf("on conflict")) ?? "";
  const placeholderCount = insertText.split("?").length - 1;
  return sent?.values[placeholderCount - 1];
}

async function finishJsonTheNeonSaveBinds(design: Design): Promise<unknown> {
  resetQueryDriver();
  answerQueryWith([{ is_recorded: true, is_library_full: false }]);
  await new NeonPresetRepository(WELL_FORMED_UNREACHABLE_VALUE).record(
    presetOf(design),
  );
  return valueBoundToTheInsertsLastColumn(queryDriver.statements[0]);
}

async function finishJsonTheFakeSaveHolds(design: Design): Promise<unknown> {
  const presets = new FakePresetRepository();
  await presets.record(presetOf(design));
  const held = presets.heldPresets()[0]?.finish;
  return held === undefined ? null : JSON.stringify(held);
}

describe("the save and the update store one finish for one design (property)", () => {
  it("the Neon save binds, the fake save holds and the update plans the same text, for any finish, material, shape and key order", async () => {
    await fc.assert(
      fc.asyncProperty(aDesignChoice, async (choice) => {
        const design = designOf(choice);

        const planned = finishJsonOfTheUpdate(design);
        const boundByNeon = await finishJsonTheNeonSaveBinds(design);
        const heldByFake = await finishJsonTheFakeSaveHolds(design);

        expect(boundByNeon).toBe(planned);
        expect(heldByFake).toBe(planned);
        expect(storedFinishJsonOf(design)).toBe(planned);
      }),
      SWEEP,
    );
  });

  it("stores the finish its name carries, as the schema's own parse with the kind first, and nothing for a design with none (property)", async () => {
    await fc.assert(
      fc.asyncProperty(aDesignChoice, async (choice) => {
        const design = designOf(choice);
        const nameFinish = presetNameFactsOf(design).finish;

        const stored = await finishJsonTheNeonSaveBinds(design);

        if (nameFinish === undefined) {
          expect(stored).toBeNull();
        } else {
          expect(stored).toBe(JSON.stringify(FinishSchema.parse(nameFinish)));
          expect((stored as string).startsWith('{"kind":')).toBe(true);
        }
      }),
      SWEEP,
    );
  });
});

describe("a design whose finish is no finish is refused before any statement (property)", () => {
  const notAFinish = fc
    .jsonValue()
    .filter((value) => !FinishSchema.safeParse(value).success)
    .filter((value) => value !== null);

  function designCarrying(finish: unknown): Design {
    return {
      ...designInRoomOf("L"),
      settings: { ...settingsOfL(), finish } as Design["settings"],
    };
  }

  it("on the save, in both repositories, whatever the value, with no query sent and nothing held", async () => {
    await fc.assert(
      fc.asyncProperty(notAFinish, async (finish) => {
        resetQueryDriver();
        const preset = presetOf(designCarrying(finish));
        const fake = new FakePresetRepository();
        const neon = new NeonPresetRepository(WELL_FORMED_UNREACHABLE_VALUE);

        const refusedByFake = await rejectionOf(fake.record(preset));
        const refusedByNeon = await rejectionOf(neon.record(preset));

        expect(refusedByFake).toBeInstanceOf(Error);
        expect(refusedByNeon).toBeInstanceOf(Error);
        expect(queryDriver.statements).toEqual([]);
        expect(fake.heldPresets()).toEqual([]);
      }),
      { seed: 20261120, numRuns: 150 },
    );
  });

  it("on the update, with the replace refusal and never a plan", () => {
    fc.assert(
      fc.property(notAFinish, (finish) => {
        const thrown = (() => {
          try {
            finishJsonOfTheUpdate(designCarrying(finish));
            return undefined;
          } catch (failure) {
            return failure;
          }
        })();

        expect(thrown).toBeInstanceOf(Error);
        expect((thrown as { refusal?: unknown }).refusal).toBe(
          "CONTENT_NOT_STORABLE",
        );
      }),
      { seed: 20261121, numRuns: 150 },
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The staff list degrades a malformed stored finish per row.

const ROW = {
  id: "R".padEnd(21, "0"),
  shape: "L",
  wall_a_mm: 3200,
  wall_b_mm: 2400,
  wall_c_mm: null,
  height_mm: 2600,
  typed_name: null,
  thumbnail_type: "image/png",
  status: "published",
  finish: null,
};
const A_GOOD_FINISH = { kind: "free-colour", value: "#102030" };

function nested(depth: number): unknown {
  let value: unknown = { kind: "free-colour", value: "#102030" };
  for (let level = 0; level < depth; level += 1) value = { kind: value };
  return value;
}

const NASTY_STORED_FINISHES: readonly (readonly [string, unknown])[] = [
  ["a nested kind", nested(5)],
  ["a very deeply nested value", nested(5_000)],
  ["a list of finishes", [A_GOOD_FINISH, A_GOOD_FINISH]],
  ["a huge list", Array.from({ length: 100_000 }, () => A_GOOD_FINISH)],
  ["an unknown kind", { kind: "gradient", value: "#102030" }],
  ["a kind that is not text", { kind: 1, value: "#102030" }],
  ["an extra key", { ...A_GOOD_FINISH, extra: 1 }],
  ["a huge extra value", { ...A_GOOD_FINISH, extra: "x".repeat(1_000_000) }],
  [
    "a megabyte colour",
    { kind: "free-colour", value: `#${"a".repeat(1_000_000)}` },
  ],
  [
    "a megabyte palette entry",
    { kind: "palette-entry", entryId: "p".repeat(1_000_000) },
  ],
  ["a palette entry that is not a text", { kind: "palette-entry", entryId: 7 }],
  [
    "an own __proto__ member",
    JSON.parse(
      '{"__proto__":{"polluted":1},"kind":"free-colour","value":"#102030"}',
    ),
  ],
  ["a number", 0],
  ["a boolean", false],
  ["an empty text", ""],
  ["an empty object", {}],
];

function plantedHeld(finish: unknown, ageRank: number): HeldStaffPreset {
  return {
    id: nanoid(),
    shape: "L",
    walls: WALLS_OF.L,
    heightMm: 2600,
    thumbnail: A_PNG,
    thumbnailType: "image/png",
    status: "published",
    sortPosition: null,
    createdAt: createdAtOfRank(ageRank),
    ...(finish === undefined ? {} : { finish: finish as Finish }),
  };
}

function isAFinishOrAbsent(finish: unknown): boolean {
  return finish === undefined || FinishSchema.safeParse(finish).success;
}

describe("a stored finish that is no finish degrades its row, in the database's list", () => {
  async function listedBeside(finish: unknown) {
    answerQueryWith([
      { ...ROW, finish },
      { ...ROW, id: "S".padEnd(21, "0"), finish: A_GOOD_FINISH },
    ]);
    const listing = await new NeonStaffPresetStore(
      WELL_FORMED_UNREACHABLE_VALUE,
    ).listLive();
    expect(listing.kind).toBe("listed");
    return listing.kind === "listed" ? listing.presets : [];
  }

  it.each(NASTY_STORED_FINISHES)(
    "for %s: the row is listed without a finish and the row beside it keeps its own",
    async (_name, finish) => {
      const presets = await listedBeside(finish);

      expect(presets).toHaveLength(2);
      expect(presets[0]).not.toHaveProperty("finish");
      expect(presets[1]?.finish).toEqual(A_GOOD_FINISH);
      expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
    },
  );

  it("for any stored JSON value: listed, the row count kept, and each finish a finish or absent (property)", async () => {
    await fc.assert(
      fc.asyncProperty(fc.jsonValue(), async (finish) => {
        resetQueryDriver();

        const presets = await listedBeside(finish);

        expect(presets).toHaveLength(2);
        expect(isAFinishOrAbsent(presets[0]?.finish)).toBe(true);
        expect(presets[0]?.finish !== undefined).toBe(
          finish !== null && FinishSchema.safeParse(finish).success,
        );
        expect(presets[1]?.finish).toEqual(A_GOOD_FINISH);
      }),
      { seed: 20261122, numRuns: 300 },
    );
  });
});

describe("a held finish that is no finish degrades its row, in the fake's list", () => {
  it.each(NASTY_STORED_FINISHES)(
    "for %s: the same degrade as the database's",
    async (_name, finish) => {
      const world = newFakeStaffPresetWorld();
      world.fake.plant(plantedHeld(finish, 1));
      world.fake.plant(plantedHeld(A_GOOD_FINISH, 2));

      const listing = await world.store.listLive();

      const presets = listing.kind === "listed" ? listing.presets : [];
      expect(presets).toHaveLength(2);
      expect(presets.map((preset) => preset.finish)).toEqual([
        A_GOOD_FINISH,
        undefined,
      ]);
    },
  );

  it("for any held value: the list is kept and each finish is a finish or absent (property)", async () => {
    await fc.assert(
      fc.asyncProperty(fc.jsonValue(), async (finish) => {
        const world = newFakeStaffPresetWorld();
        world.fake.plant(plantedHeld(finish ?? undefined, 1));

        const listing = await world.store.listLive();

        const presets = listing.kind === "listed" ? listing.presets : [];
        expect(presets).toHaveLength(1);
        expect(presets[0]?.finish !== undefined).toBe(
          finish !== null && FinishSchema.safeParse(finish).success,
        );
      }),
      { seed: 20261123, numRuns: 300 },
    );
  });
});
