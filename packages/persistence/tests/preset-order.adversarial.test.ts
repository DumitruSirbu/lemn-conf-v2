import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { FakePresetRepository } from "../src/fake-preset-repository.js";
import { readMigrationFiles } from "../src/migration-files.js";
import type { MigrationFile } from "../src/migration-files.js";
import { unattendedMigrationRefusals } from "../src/migration-safety.js";
import { FAKE_ORGANIZATION_A } from "./support/fake-organizations.js";
import { aPresetIn, neighbourhoodOf } from "./support/preset-order-model.js";
import type { Room } from "./support/preset-order-model.js";

/**
 * With no database: what the fake's `place` must refuse because the table refuses it, what a hidden or unknown preset
 * does to the order, and that the unattended screen's clearing of `0031` is not vacuous, by showing it refuses each way
 * the file could have been written instead.
 */
const AN_L_ROOM: Room = { shape: "L", walls: { aMm: 3560, bMm: 2600 } };
const STEP_ONE_LIMIT = 8;
const POSTGRES_INTEGER_MAX = 2_147_483_647;

async function listedIds(presets: FakePresetRepository): Promise<string[]> {
  const { presets: listed } = await presets.listPublishedNear(
    neighbourhoodOf(AN_L_ROOM, 0, STEP_ONE_LIMIT),
  );
  return listed.map((preset) => preset.id);
}

describe("the fake's place refuses what the table refuses", () => {
  it("refuses a preset it does not hold", () => {
    expect(() => {
      new FakePresetRepository(FAKE_ORGANIZATION_A).place(
        "a-preset-nobody-recorded",
        1,
      );
    }).toThrow(/no preset/);
  });

  it("refuses a position that is not a finite whole number", async () => {
    const presets = new FakePresetRepository(FAKE_ORGANIZATION_A);
    const { id } = await presets.record(aPresetIn(AN_L_ROOM));

    for (const position of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      0.5,
      -1,
      0,
    ]) {
      expect(() => {
        presets.place(id, position);
      }, String(position)).toThrow(/not above 0/);
    }
  });

  it("refuses a position past the largest integer, as the integer column does (22003)", async () => {
    const presets = new FakePresetRepository(FAKE_ORGANIZATION_A);
    const { id } = await presets.record(aPresetIn(AN_L_ROOM));

    expect(() => {
      presets.place(id, POSTGRES_INTEGER_MAX);
    }).not.toThrow();
    expect(() => {
      presets.place(id, POSTGRES_INTEGER_MAX + 1);
    }).toThrow();
  });

  it("holds a position for a hidden preset too, as the index covers every status", async () => {
    const presets = new FakePresetRepository(FAKE_ORGANIZATION_A);
    const hidden = await presets.record(aPresetIn(AN_L_ROOM));
    const published = await presets.record(aPresetIn(AN_L_ROOM));
    presets.place(hidden.id, 3);
    presets.hide(hidden.id);

    expect(() => {
      presets.place(published.id, 3);
    }).toThrow(/already held/);
  });

  it("frees a position when its preset is unplaced", async () => {
    const presets = new FakePresetRepository(FAKE_ORGANIZATION_A);
    const first = await presets.record(aPresetIn(AN_L_ROOM));
    const second = await presets.record(aPresetIn(AN_L_ROOM));
    presets.place(first.id, 4);
    presets.place(first.id, null);
    presets.place(second.id, 4);

    expect(await listedIds(presets)).toEqual([second.id, first.id]);
  });

  it("does not list a hidden preset however early its position, and lists it again unchanged when its place stays", async () => {
    const presets = new FakePresetRepository(FAKE_ORGANIZATION_A);
    const early = await presets.record(aPresetIn(AN_L_ROOM));
    const late = await presets.record(aPresetIn(AN_L_ROOM));
    presets.place(early.id, 1);
    presets.place(late.id, 2);

    presets.hide(early.id);

    expect(await listedIds(presets)).toEqual([late.id]);
    expect(
      presets.heldPresets().find((held) => held.id === early.id)?.sortPosition,
    ).toBe(1);
  });

  it("loads a placed preset by id whatever its place in the order", async () => {
    const presets = new FakePresetRepository(FAKE_ORGANIZATION_A);
    const ids: string[] = [];
    for (let count = 0; count < 12; count += 1) {
      ids.push((await presets.record(aPresetIn(AN_L_ROOM))).id);
    }
    for (const [index, id] of ids.entries()) presets.place(id, 12 - index);

    for (const id of ids) {
      expect((await presets.loadPublished(id)).kind).toBe("found");
    }
  });

  it("lists the same ids for any order of placing the same positions", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.shuffledSubarray([...Array(10).keys()], { minLength: 10 }),
        async (placingOrder) => {
          const presets = new FakePresetRepository(FAKE_ORGANIZATION_A);
          const ids: string[] = [];
          for (let count = 0; count < 10; count += 1) {
            ids.push((await presets.record(aPresetIn(AN_L_ROOM))).id);
          }

          for (const index of placingOrder) {
            presets.place(ids[index] ?? "", index + 1);
          }

          expect(await listedIds(presets)).toEqual(ids.slice(0, 8));
        },
      ),
      { numRuns: 50 },
    );
  });
});

describe("the unattended screen clears 0031 because of its shape, not by looking away (A1-6)", () => {
  const migration = readMigrationFiles().find((file) => file.version === 31);
  if (migration === undefined) throw new Error("no migration 0031");

  function refusalsOf(sql: string): string[] {
    const mutated: MigrationFile = { ...migration, sql } as MigrationFile;
    return unattendedMigrationRefusals([mutated]);
  }

  it("clears the file as written", () => {
    expect(refusalsOf(migration.sql)).toEqual([]);
  });

  it.each([
    [
      "an inline check on the added column",
      "alter table presets add column if not exists sort_position integer check (sort_position > 0);",
    ],
    [
      "a backfill of every row's position",
      "alter table presets add column if not exists sort_position integer;\nupdate presets set sort_position = 1;",
    ],
    [
      "an unguarded second add of the column",
      "alter table presets add column sort_position integer;",
    ],
    [
      "a grant written as a line of the migration",
      "alter table presets add column if not exists sort_position integer;\ngrant update (sort_position) on table presets to app_designs;",
    ],
    [
      "dropping the index to rebuild it",
      "drop index if exists presets_sort_position_unique;",
    ],
  ])("refuses %s", (_name, sql) => {
    expect(refusalsOf(sql).length).toBeGreaterThan(0);
  });
});
