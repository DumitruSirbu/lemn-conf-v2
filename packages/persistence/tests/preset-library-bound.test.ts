import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  PresetLibraryFullError,
  PresetRepositoryError,
} from "../src/preset-repository.js";
import {
  PRESET_LIBRARY_BOUND,
  insertUnlessHeldStatement,
  selectPublishedImageStatement,
  selectPublishedNearStatement,
  selectPublishedStatement,
} from "../src/preset-statements.js";
import { PRESET_IS_LIVE_SQL } from "../src/staff-preset-statements.js";
import { STAFF_PRESET_LIST_CEILING } from "../src/staff-preset-store.js";
import {
  answerQueryWith,
  failQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import {
  LIBRARY_MIXES,
  aPresetToRecord,
  fakeLibraryOf,
  neonRepository,
  normalised,
  recorder,
} from "./support/preset-library-bound-support.js";
import type { Recorded } from "./support/preset-library-bound-support.js";
import { rejectionOf } from "./support/rejection-of.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

function insertStatement(): Recorded {
  return insertUnlessHeldStatement(recorder, {
    id: "I".repeat(21),
    preset: aPresetToRecord(),
    documentJson: "{}",
    finishJson: null,
  });
}

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

describe("the insert statement's bound", () => {
  it("is 200, below the staff list's ceiling", () => {
    expect(PRESET_LIBRARY_BOUND).toBe(200);
    expect(PRESET_LIBRARY_BOUND).toBeLessThan(STAFF_PRESET_LIST_CEILING);
  });

  it("counts the live rows with the words of PRESET_IS_LIVE_SQL, written out in its own text", () => {
    expect(normalised(insertStatement().text)).toContain(
      `with room as ( select count(*) < ?::integer as has_room from presets where ${PRESET_IS_LIVE_SQL} )`,
    );
  });

  it("inserts only from a room that has space, and still does nothing on a held id", () => {
    expect(normalised(insertStatement().text)).toContain(
      "from room where room.has_room on conflict (id) do nothing returning id",
    );
  });

  it("answers is_recorded and is_library_full, full only when nothing is recorded, there is no room and no row holds the id", () => {
    expect(normalised(insertStatement().text)).toContain(
      "select recorded.is_recorded, ( not recorded.is_recorded and not room.has_room " +
        "and not exists (select 1 from presets where id = ?) ) as is_library_full from recorded, room",
    );
  });

  it("counts and inserts in one statement: the repository sends exactly one for a save", async () => {
    answerQueryWith([{ is_recorded: true, is_library_full: false }]);

    await neonRepository().record(aPresetToRecord());

    const text = normalised(queryDriver.statements[0]?.text ?? "");
    expect(queryDriver.statements).toHaveLength(1);
    expect(queryDriver.transactions).toEqual([]);
    expect(text).toContain("count(*)");
    expect(text).toContain("insert into presets");
  });
});

describe("the statements a visitor's reads send", () => {
  const BASELINE_LISTING = `
    select id, shape, wall_a_mm, wall_b_mm, wall_c_mm, height_mm, schema_version, design_document,
      typed_name, thumbnail_type, content_revision
    from presets
    where status = 'published'
      and schema_version <= ?::integer
      and shape = ?
      and abs(wall_a_mm - ?::integer) <= ?::integer
      and (
        (wall_b_mm is null and ?::integer is null)
        or abs(wall_b_mm - ?::integer) <= ?::integer
      )
      and (
        (wall_c_mm is null and ?::integer is null)
        or abs(wall_c_mm - ?::integer) <= ?::integer
      )
    order by sort_position asc nulls last, created_at desc, id
    limit ?::integer
  `;
  const BASELINE_LOAD = `
    select id, shape, wall_a_mm, wall_b_mm, wall_c_mm, height_mm, schema_version, design_document,
      typed_name, thumbnail_type, content_revision
    from presets
    where id = ? and status = 'published' and schema_version <= ?::integer
  `;
  const BASELINE_IMAGE = `
    select encode(thumbnail, 'hex') as thumbnail_hex, thumbnail_type
    from presets
    where id = ? and status = 'published' and schema_version <= ?::integer
  `;

  it("are byte for byte what they were before the bound: the listing, the load and the image", () => {
    const listing = selectPublishedNearStatement(recorder, {
      shape: "L",
      walls: { aMm: 3000, bMm: 2600 },
      windowMm: 600,
      limit: 8,
    });

    expect(listing.text).toBe(BASELINE_LISTING);
    expect(selectPublishedStatement(recorder, "x").text).toBe(BASELINE_LOAD);
    expect(selectPublishedImageStatement(recorder, "x").text).toBe(
      BASELINE_IMAGE,
    );
  });
});

describe.each(LIBRARY_MIXES)("the fake library, %s", (mix) => {
  it("refuses a save at the bound with the typed refusal and leaves the held rows as they were", async () => {
    const presets = await fakeLibraryOf(PRESET_LIBRARY_BOUND, mix);
    const before = presets.heldPresets();

    const refusal = await rejectionOf(presets.record(aPresetToRecord()));

    expect(refusal).toBeInstanceOf(PresetLibraryFullError);
    expect(presets.heldPresets()).toEqual(before);
  });

  it("records the save that takes it to the bound", async () => {
    const presets = await fakeLibraryOf(PRESET_LIBRARY_BOUND - 1, mix);

    const { id } = await presets.record(aPresetToRecord());

    expect(presets.heldPresets()).toHaveLength(PRESET_LIBRARY_BOUND);
    expect(presets.heldPresets().at(-1)?.id).toBe(id);
  });

  it("takes a save again once a row is removed", async () => {
    const presets = await fakeLibraryOf(PRESET_LIBRARY_BOUND, mix);
    presets.remove(presets.heldPresets()[0]?.id ?? "");

    await presets.record(aPresetToRecord());

    expect(presets.heldPresets()).toHaveLength(PRESET_LIBRARY_BOUND);
  });
});

describe("the Neon repository's reading of the insert's reply", () => {
  it.each([
    ["recorded, not full", { is_recorded: true, is_library_full: false }],
    [
      "recorded and full: a retried save whose first attempt filled the library",
      { is_recorded: true, is_library_full: true },
    ],
  ])("answers the new id for a reply that is %s", async (_name, row) => {
    answerQueryWith([row]);

    const recorded = await neonRepository().record(aPresetToRecord());

    expect(recorded.id).toBe(queryDriver.statements[0]?.values[1]);
  });

  it("refuses a full library with the typed refusal, which is no repository error", async () => {
    answerQueryWith([{ is_recorded: false, is_library_full: true }]);

    const refusal = await rejectionOf(
      neonRepository().record(aPresetToRecord()),
    );

    expect(refusal).toBeInstanceOf(PresetLibraryFullError);
    expect(refusal).not.toBeInstanceOf(PresetRepositoryError);
  });

  it("answers a retried save recorded when the first attempt's reply was lost and the row filled the library", async () => {
    const lostReply = new SyntaxError("Unexpected end of JSON input");
    failQueryWith(lostReply);
    answerQueryWith([{ is_recorded: true, is_library_full: true }]);

    const recorded = await neonRepository().record(aPresetToRecord());

    expect(queryDriver.statements).toHaveLength(2);
    expect(queryDriver.statements[1]?.values).toEqual(
      queryDriver.statements[0]?.values,
    );
    expect(recorded.id).toBe(queryDriver.statements[0]?.values[1]);
  });

  it.each([
    [
      "not recorded and not full: an id held by another preset",
      [{ is_recorded: false, is_library_full: false }],
    ],
    ["no row", []],
    [
      "two rows",
      [
        { is_recorded: false, is_library_full: true },
        { is_recorded: false, is_library_full: true },
      ],
    ],
    ["a row without the full flag", [{ is_recorded: false }]],
    ["a row without the recorded flag", [{ is_library_full: true }]],
    [
      "a row with another key",
      [{ is_recorded: false, is_library_full: true, id: "x" }],
    ],
    [
      "a full flag that is text",
      [{ is_recorded: false, is_library_full: "true" }],
    ],
    [
      "a full flag that is null",
      [{ is_recorded: false, is_library_full: null }],
    ],
    [
      "a recorded flag that is text",
      [{ is_recorded: "false", is_library_full: true }],
    ],
    ["a reply that is no list", { is_recorded: false, is_library_full: true }],
  ])(
    "is the generic repository error, never full, for %s",
    async (_name, reply) => {
      answerQueryWith(reply);

      const failure = await rejectionOf(
        neonRepository().record(aPresetToRecord()),
      );

      expect(failure).toBeInstanceOf(PresetRepositoryError);
      expect(failure).not.toBeInstanceOf(PresetLibraryFullError);
    },
  );

  it("is the generic repository error, never full, when the database rejects the statement", async () => {
    failQueryWith(new Error("the database refused"));

    const failure = await rejectionOf(
      neonRepository().record(aPresetToRecord()),
    );

    expect(failure).toBeInstanceOf(PresetRepositoryError);
    expect(failure).not.toBeInstanceOf(PresetLibraryFullError);
  });

  it("refuses a preset the table would refuse before any statement, and not as full", async () => {
    const invalidHeight = { ...aPresetToRecord(), heightMm: -1 };

    const failure = await rejectionOf(neonRepository().record(invalidHeight));

    expect(failure).not.toBeInstanceOf(PresetLibraryFullError);
    expect(queryDriver.statements).toEqual([]);
  });
});
