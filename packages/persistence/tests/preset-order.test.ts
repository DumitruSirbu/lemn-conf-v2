import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { FakePresetRepository } from "../src/fake-preset-repository.js";
import {
  PRESET_ORDER_SQL,
  selectPublishedNearStatement,
} from "../src/preset-statements.js";
import type { PresetNeighbourhood } from "../src/preset-repository.js";
import { FAKE_ORGANIZATION_A } from "./support/fake-organizations.js";
import { builtStatement } from "./support/preset-library-bound-support.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";
import {
  MAX_PRESETS,
  STEP_ONE_LIMIT,
  aPresetIn,
  anyHeldPresetOf,
  anyRoomOf,
  expectedListing,
  neighbourhoodOf,
  positionsGranted,
} from "./support/preset-order-model.js";
import type {
  HeldPresetSpec,
  ModelledPreset,
  Room,
} from "./support/preset-order-model.js";

/**
 * Step 1's order (ADR 0186 decision 3): the administrator's position first, a preset never placed after every placed
 * one and newest first among themselves, `id` last, and the first eight only after all of it. The statement is read as
 * text (what leaves for the database, with no database) and the fake is held to the same order over arbitrary
 * libraries and rooms. The same order against a database is `neon-preset-order.live.test.ts`.
 */
const PROPERTY_RUNS = 200;
const WALL_LENGTHS_MM = [2400, 2800, 3200, 3600];
const AN_L_ROOM: Room = { shape: "L", walls: { aMm: 3560, bMm: 2600 } };

function listingStatement(
  overrides: Partial<PresetNeighbourhood> = {},
): Promise<RecordedStatement> {
  return builtStatement((scope) =>
    selectPublishedNearStatement(scope, {
      shape: "L",
      walls: { aMm: 3000, bMm: 2600 },
      windowMm: 600,
      limit: STEP_ONE_LIMIT,
      ...overrides,
    }),
  );
}

function normalised(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

describe("the listing statement's order", () => {
  it("writes the exported order fragment, whole, in its own text: a template binds an interpolation as a value", async () => {
    expect(normalised((await listingStatement()).text)).toContain(
      `order by ${PRESET_ORDER_SQL} limit ?`,
    );
  });

  it("orders before it limits, and binds the limit as the last value", async () => {
    const { text, values } = await listingStatement();

    expect(text.indexOf("order by")).toBeLessThan(text.indexOf("limit"));
    expect(values.at(-1)).toBe(STEP_ONE_LIMIT);
  });

  it("keeps the filters it had: published only, a schema this build reads, the organization's rows and the room's window", async () => {
    const text = normalised((await listingStatement()).text);

    expect(text).toContain("where status = 'published'");
    expect(text).toContain("and schema_version <= ?::integer");
    expect(text).toContain("and organization_id = ?::bigint");
    expect(text).toContain("and shape = ?");
    expect(text).toContain("abs(wall_a_mm - ?::integer) <= ?::integer");
  });

  it("orders by sort_position without selecting it, and selects content_revision (0032) for the image address", async () => {
    const text = normalised((await listingStatement()).text);
    const selected = text.slice(
      "select ".length,
      text.indexOf(" from presets"),
    );

    expect(selected.split(",").map((column) => column.trim())).toEqual([
      "id",
      "shape",
      "wall_a_mm",
      "wall_b_mm",
      "wall_c_mm",
      "height_mm",
      "schema_version",
      "design_document",
      "typed_name",
      "thumbnail_type",
      "content_revision",
    ]);
  });
});

describe("the fake repository's listing", () => {
  it("gives a listed preset no position, and the revision its image address needs (0032)", async () => {
    const presets = new FakePresetRepository(FAKE_ORGANIZATION_A);
    const { id } = await presets.record(aPresetIn(AN_L_ROOM));
    presets.place(id, 1);

    const { presets: listed } = await presets.listPublishedNear(
      neighbourhoodOf(AN_L_ROOM, 0, STEP_ONE_LIMIT),
    );

    expect(listed.map((preset) => Object.keys(preset).sort())).toEqual([
      [
        "contentRevision",
        "design",
        "heightMm",
        "id",
        "shape",
        "thumbnailType",
        "walls",
      ],
    ]);
  });

  it("puts a placed preset before a newer unplaced one, and unplaced ones newest first", async () => {
    const presets = new FakePresetRepository(FAKE_ORGANIZATION_A);
    const oldest = await presets.record(aPresetIn(AN_L_ROOM));
    const middle = await presets.record(aPresetIn(AN_L_ROOM));
    const newest = await presets.record(aPresetIn(AN_L_ROOM));
    presets.place(oldest.id, 2);

    const { presets: listed } = await presets.listPublishedNear(
      neighbourhoodOf(AN_L_ROOM, 0, STEP_ONE_LIMIT),
    );

    expect(listed.map((preset) => preset.id)).toEqual([
      oldest.id,
      newest.id,
      middle.id,
    ]);
  });

  it("equals the order, then the published rows within the window, then the first limit, for any library and room", async () => {
    const rooms = anyRoomOf(WALL_LENGTHS_MM);
    await fc.assert(
      fc.asyncProperty(
        fc.array(anyHeldPresetOf(rooms), { maxLength: MAX_PRESETS }),
        rooms,
        fc.constantFrom(0, 200, 600, 100_000),
        fc.integer({ min: 1, max: 12 }),
        async (heldPresets, askedRoom, windowMm, limit) => {
          const presets = new FakePresetRepository(FAKE_ORGANIZATION_A);
          const library = await recordedLibrary(presets, heldPresets);

          const { presets: listed, unreadableCount } =
            await presets.listPublishedNear(
              neighbourhoodOf(askedRoom, windowMm, limit),
            );

          expect(unreadableCount).toBe(0);
          expect(listed.map((preset) => preset.id)).toEqual(
            expectedListing(library, askedRoom, windowMm, limit),
          );
        },
      ),
      { numRuns: PROPERTY_RUNS },
    );
  });
});

async function recordedLibrary(
  presets: FakePresetRepository,
  specs: readonly HeldPresetSpec[],
): Promise<ModelledPreset[]> {
  const positions = positionsGranted(specs);
  const library: ModelledPreset[] = [];
  for (const [ageRank, spec] of specs.entries()) {
    const { id } = await presets.record(aPresetIn(spec.room));
    const position = positions[ageRank] ?? null;
    if (position !== null) presets.place(id, position);
    if (spec.isHidden) presets.hide(id);
    library.push({
      id,
      room: spec.room,
      isPublished: !spec.isHidden,
      position,
      ageRank,
    });
  }
  return library;
}
