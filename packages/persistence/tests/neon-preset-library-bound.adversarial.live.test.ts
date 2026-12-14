import { nanoid } from "nanoid";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { runMigrations } from "../src/migrate.js";
import { PresetLibraryFullError } from "../src/preset-repository.js";
import {
  PRESET_LIBRARY_BOUND,
  insertUnlessHeldStatement,
} from "../src/preset-statements.js";
import {
  requireValidPresetToRecord,
  storedFinishJsonOf,
} from "../src/preset-validation.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { LIBRARY_MIXES } from "./support/preset-library-bound-support.js";
import {
  lemnariaPresetExecutor,
  livePresetLibrary,
} from "./support/preset-library-live-library.js";
import { aPresetIn } from "./support/preset-order-model.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Exclusive: the bound counts organization 2's live presets, which the planted fillers share with every other
// pre-M18 preset file, so no other file may write one of its presets while this one runs.
holdExclusiveTestSchemaLock();

const SUITE_NAME =
  "NeonPresetRepository library bound, counterexamples (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

const TEST_TIMEOUT_MS = 180_000;
const FILLER_WALL_MM = 4311;
const A_ROOM = { shape: "linear", walls: { aMm: FILLER_WALL_MM } } as const;
const PAST_THE_BOUND = PRESET_LIBRARY_BOUND + 1;

type Outcome = "recorded" | "full";

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  const { sql, repository, madeIds, deleteMade, liveCount, fillLibraryTo } =
    livePresetLibrary(FILLER_WALL_MM);

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
  }, TEST_TIMEOUT_MS);

  afterEach(async () => {
    await deleteMade();
  }, TEST_TIMEOUT_MS);

  afterAll(async () => {
    await deleteMade();
    expect(await rowsOfThisFile()).toBe(0);
  }, TEST_TIMEOUT_MS);

  async function figure(query: string): Promise<number> {
    const [row] = await sql().query(query);
    return row?.["figure"] as number;
  }

  const totalCount = () =>
    figure("select count(*)::int as figure from presets");
  const rowsOfThisFile = () =>
    figure(
      `select count(*)::int as figure from presets where shape = 'linear' and wall_a_mm = ${String(FILLER_WALL_MM)}`,
    );

  async function saveAndSay(): Promise<Outcome> {
    try {
      const { id } = await repository().record(aPresetIn(A_ROOM));
      madeIds.push(id);
      return "recorded";
    } catch (refusal) {
      if (refusal instanceof PresetLibraryFullError) return "full";
      throw refusal;
    }
  }

  async function deleteRow(id: string | undefined): Promise<void> {
    await sql()`delete from presets where id = ${id ?? ""}`;
  }

  it.each(LIBRARY_MIXES)(
    "refuses a save at the bound, %s alike, and leaves the whole table as it was",
    async (mix) => {
      await fillLibraryTo(PRESET_LIBRARY_BOUND, mix);
      const totalBefore = await totalCount();

      const outcome = await saveAndSay();

      expect(outcome).toBe("full");
      expect(await totalCount()).toBe(totalBefore);
      expect(await liveCount()).toBe(PRESET_LIBRARY_BOUND);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "stays full as the count comes down from one past the bound, and records only at one below it",
    async () => {
      const fillerIds = await fillLibraryTo(PAST_THE_BOUND, "alternating");

      expect(await saveAndSay()).toBe("full");
      await deleteRow(fillerIds[0]);
      expect(await liveCount()).toBe(PRESET_LIBRARY_BOUND);
      expect(await saveAndSay()).toBe("full");
      await deleteRow(fillerIds[1]);
      expect(await liveCount()).toBe(PRESET_LIBRARY_BOUND - 1);
      expect(await saveAndSay()).toBe("recorded");
      expect(await liveCount()).toBe(PRESET_LIBRARY_BOUND);
      expect(await saveAndSay()).toBe("full");
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "refuses a save in a library the console filled well past the bound, and writes nothing",
    async () => {
      await fillLibraryTo(PRESET_LIBRARY_BOUND + 25, "published");
      const totalBefore = await totalCount();

      expect(await saveAndSay()).toBe("full");
      expect(await totalCount()).toBe(totalBefore);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "answers a held id as recorded when the row is the same preset, and as neither recorded nor full when it is another",
    async () => {
      await fillLibraryTo(PRESET_LIBRARY_BOUND - 1, "alternating");
      const preset = aPresetIn(A_ROOM);
      const documentJson = requireValidPresetToRecord(preset);
      const input = {
        id: nanoid(),
        preset,
        documentJson,
        finishJson: storedFinishJsonOf(preset.design),
      };
      madeIds.push(input.id);

      const executor = lemnariaPresetExecutor();
      const insertReplyTo = (sent: typeof input) =>
        executor.queryOne((scope) => insertUnlessHeldStatement(scope, sent));
      const first = await insertReplyTo(input);
      const filledTheLibrary = await liveCount();
      const retriedInAFullLibrary = await insertReplyTo(input);
      const anotherPresetUnderTheSameId = await insertReplyTo({
        ...input,
        documentJson: JSON.stringify({ another: "document" }),
      });

      expect(first).toEqual([{ is_recorded: true, is_library_full: false }]);
      expect(filledTheLibrary).toBe(PRESET_LIBRARY_BOUND);
      expect(retriedInAFullLibrary).toEqual([
        { is_recorded: true, is_library_full: false },
      ]);
      expect(anotherPresetUnderTheSameId).toEqual([
        { is_recorded: false, is_library_full: false },
      ]);
      expect(await liveCount()).toBe(PRESET_LIBRARY_BOUND);
    },
    TEST_TIMEOUT_MS,
  );
});
