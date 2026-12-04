// The baseline digest (M15 AC-P3 and AC-G5): one entry per grid room and depth over what `generateKitchen` made,
// its placements, steps and commands, serialised with plain `JSON.stringify` so key order counts ("byte-identical").
// A refused room is `refused:<reason code>:<hash of its reason with params, steps and commands>`, so a change of
// reason shows in the entry; a room that throws is `thrown:<message>`, so a room that starts or stops throwing
// changes the digest too.
import { createHash } from "node:crypto";
import { generate } from "./census-lib.mjs";
import { roomKey } from "./grid.mjs";
import { yieldEvery } from "./harness-context.mjs";

/** @typedef {import("./grid.mjs").RoomInput} RoomInput */

const REFUSED_PREFIX = "refused:";
const THROWN_PREFIX = "thrown:";

/**
 * @param {Iterable<RoomInput>} rooms
 * @param {number} depthMm
 * @returns {Promise<Record<string, string>>} room key to its entry: a hash, `refused:<code>:<hash>` or `thrown:<message>`
 */
export async function digestSlice(rooms, depthMm) {
  /** @type {Record<string, string>} */
  const entries = {};
  let roomsDone = 0;
  for (const room of rooms) {
    entries[roomKey(room)] = digestEntryOf(generate(room, depthMm));
    roomsDone += 1;
    await yieldEvery(roomsDone);
  }
  return entries;
}

/**
 * @param {ReturnType<typeof generate>} generated
 * @returns {string}
 */
function digestEntryOf(generated) {
  if ("thrown" in generated) return `${THROWN_PREFIX}${generated.thrown}`;
  if (!generated.ok) {
    const { reason, log } = generated;
    const hash = sha256Of({ reason, steps: log.steps, commands: log.commands });
    return `${REFUSED_PREFIX}${reason.code}:${hash}`;
  }
  const { design, log } = generated;
  return sha256Of({
    placements: design.placements,
    steps: log.steps,
    commands: log.commands,
  });
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function sha256Of(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
