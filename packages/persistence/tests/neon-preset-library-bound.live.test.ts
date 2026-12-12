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
import { STAFF_PRESET_LIST_CEILING } from "../src/staff-preset-store.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { loseTheFirstReply } from "./support/lose-the-first-reply.js";
import {
  lemnariaPresetExecutor,
  livePresetLibrary,
} from "./support/preset-library-live-library.js";
import { aPresetIn } from "./support/preset-order-model.js";
import { rejectionOf } from "./support/rejection-of.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Exclusive: the bound counts organization 2's live presets, which the planted fillers share with every other
// pre-M18 preset file, so no other file may write one of its presets while this one runs.
holdExclusiveTestSchemaLock();

const SUITE_NAME = "NeonPresetRepository library bound (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

const TEST_TIMEOUT_MS = 180_000;
const FILLER_WALL_MM = 4309;
const A_ROOM = { shape: "linear", walls: { aMm: FILLER_WALL_MM } } as const;
const OVERSHOOT_UNDER_THE_STAFF_LIST = STAFF_PRESET_LIST_CEILING;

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
  }, TEST_TIMEOUT_MS);

  it(
    "records the save that takes the library to its bound, and refuses the next one with nothing written",
    async () => {
      await fillLibraryTo(PRESET_LIBRARY_BOUND - 1, "alternating");

      const { id } = await repository().record(aPresetIn(A_ROOM));
      madeIds.push(id);
      expect(await liveCount()).toBe(PRESET_LIBRARY_BOUND);

      const refusal = await rejectionOf(repository().record(aPresetIn(A_ROOM)));

      expect(refusal).toBeInstanceOf(PresetLibraryFullError);
      expect(await liveCount()).toBe(PRESET_LIBRARY_BOUND);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "takes a save again once a row is deleted, whatever its status",
    async () => {
      const fillerIds = await fillLibraryTo(
        PRESET_LIBRARY_BOUND,
        "alternating",
      );
      expect(
        await rejectionOf(repository().record(aPresetIn(A_ROOM))),
      ).toBeInstanceOf(PresetLibraryFullError);

      await sql()`delete from presets where id = ${fillerIds[0] ?? ""}`;
      const { id } = await repository().record(aPresetIn(A_ROOM));
      madeIds.push(id);

      expect(await liveCount()).toBe(PRESET_LIBRARY_BOUND);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "leaves at most one row past the bound when two saves meet at one below it, under the staff list's ceiling",
    async () => {
      await fillLibraryTo(PRESET_LIBRARY_BOUND - 1, "alternating");

      const outcomes = await Promise.allSettled([
        repository().record(aPresetIn(A_ROOM)),
        repository().record(aPresetIn(A_ROOM)),
      ]);
      for (const outcome of outcomes) {
        if (outcome.status === "fulfilled") madeIds.push(outcome.value.id);
      }

      const live = await liveCount();
      expect(live).toBeGreaterThanOrEqual(PRESET_LIBRARY_BOUND);
      expect(live).toBeLessThanOrEqual(PRESET_LIBRARY_BOUND + 1);
      expect(live).toBeLessThan(OVERSHOOT_UNDER_THE_STAFF_LIST);
      for (const outcome of outcomes) {
        if (outcome.status === "rejected") {
          expect(outcome.reason).toBeInstanceOf(PresetLibraryFullError);
        }
      }
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "answers a retried save recorded when its first attempt landed, filled the library and lost its reply",
    async () => {
      await fillLibraryTo(PRESET_LIBRARY_BOUND - 1, "alternating");
      const lost = loseTheFirstReply("empty-reply", "after-the-write-lands");

      try {
        const { id } = await repository().record(aPresetIn(A_ROOM));
        madeIds.push(id);

        expect(lost.requestsSent()).toBe(2);
        expect(await liveCount()).toBe(PRESET_LIBRARY_BOUND);
      } finally {
        lost.restore();
      }
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "keeps an id held by another preset an error in a full library, never full",
    async () => {
      const fillerIds = await fillLibraryTo(
        PRESET_LIBRARY_BOUND,
        "alternating",
      );
      const preset = aPresetIn(A_ROOM);

      const reply = await lemnariaPresetExecutor().queryOne((scope) =>
        insertUnlessHeldStatement(scope, {
          id: fillerIds[0] ?? "",
          preset,
          documentJson: requireValidPresetToRecord(preset),
          finishJson: storedFinishJsonOf(preset.design),
        }),
      );

      expect(reply).toEqual([{ is_recorded: false, is_library_full: false }]);
    },
    TEST_TIMEOUT_MS,
  );
});
