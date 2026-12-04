// The M15 census: runs a slice of the grid through `generateKitchen` and measures every composed room.
// Read-only: it imports the package's `src` and writes nothing.
import { createHash } from "node:crypto";
import { generateKitchen } from "../../src/index.ts";
import { newAccumulator } from "./census-acc.mjs";
import { censusRoom, viewOf } from "./census-room.mjs";
import { roomKey } from "./grid.mjs";
import { OCCURRED_AT, probeAt, yieldEvery } from "./harness-context.mjs";
import { measureRunEndRemainders } from "./run-end-remainders.mjs";

/** @typedef {import("./grid.mjs").RoomInput} RoomInput */
/** @typedef {import("./census-acc.mjs").CensusAccumulator} CensusAccumulator */
/** @typedef {ReturnType<typeof generateKitchen> | { thrown: string }} Generated */

const THROWN_EXAMPLE_LIMIT = 5;

/**
 * Generates one kitchen the way the editor's new-kitchen flow does, naming the cabinet depth in the settings.
 * A throw is returned, not rethrown, so one bad room does not end a sweep over a hundred thousand.
 * @param {RoomInput} room
 * @param {number} cabinetDepthMm
 * @returns {Generated}
 */
export function generate(room, cabinetDepthMm) {
  try {
    return generateKitchen({
      room,
      occurredAt: OCCURRED_AT,
      probeAt,
      newKitchenSettings: { cabinetDepthMm },
    });
  } catch (error) {
    return { thrown: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * @param {Iterable<RoomInput>} rooms
 * @param {number} depthMm the cabinet depth every room is generated at
 * @param {{ fingerprint: boolean }} options `fingerprint` records each room's placements hash, for the L left/right comparison
 * @returns {Promise<CensusAccumulator>}
 */
export async function runSlice(rooms, depthMm, options) {
  const acc = newAccumulator();
  for (const room of rooms) {
    acc.rooms += 1;
    await yieldEvery(acc.rooms);
    const key = roomKey(room);
    const out = generate(room, depthMm);
    if ("thrown" in out) {
      acc.thrown += 1;
      if (acc.thrownExamples.length < THROWN_EXAMPLE_LIMIT)
        acc.thrownExamples.push(`${key}: ${out.thrown}`);
      continue;
    }
    if (!out.ok) {
      acc.refused += 1;
      continue;
    }
    acc.composed += 1;
    if (options.fingerprint) {
      acc.fingerprints[`${String(room.widthMm)}/${String(room.depthMm)}`] =
        createHash("sha1")
          .update(JSON.stringify(out.design.placements))
          .digest("hex");
    }
    const view = viewOf(out.design);
    const spans = censusRoom(view, acc, { roomKey: key, depthMm });
    measureRunEndRemainders(
      out.log,
      { roomKey: key, catalog: view.catalog, spans },
      acc,
    );
  }
  return acc;
}
