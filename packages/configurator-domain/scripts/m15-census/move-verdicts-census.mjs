// The base for M17's AC-J16 (plan §6 W0 item 2, §7): every placement of every composed room handed to the real
// `moveColumn` in both directions, with the code of the answer and a hash of the design and of the frozen map it would
// write. Read-only. Two runs (the base commit, and a commit after the jump exists) are compared by
// `compare-move-verdicts.mjs`. Unlike the `moves` mode this takes every placement-direction, corner pieces and corner
// sides included, because AC-J16 holds every one that is not a corner side to the same answer.
//
// A row is an array, to keep the file small: [room, depth, placement id, direction, isCornerSide (0 | 1),
// code (`accepted` or the refusal's), design hash, frozen-map hash]. The hashes are the first 16 hex digits of a
// SHA-256, empty for a refusal. `isCornerSide` is ADR 0195 decision 3's test, restated in `corner-geometry.mjs`.
import { createHash } from "node:crypto";
import { moveColumn } from "../../src/commands/move-column.ts";
import { generate } from "./census-lib.mjs";
import { viewOf } from "./census-room.mjs";
import {
  assemblyOf,
  cornerEnd,
  cornerWalls,
  isCornerSide,
} from "./corner-geometry.mjs";
import { roomKey } from "./grid.mjs";
import { OCCURRED_AT, yieldEvery } from "./harness-context.mjs";
import { DIRECTIONS, spansOf, tally } from "./spans.mjs";

/** @typedef {import("./grid.mjs").RoomInput} RoomInput */
/** @typedef {import("./extinde.mjs").DesignView} DesignView */
/** @typedef {import("./jsonl-writer.mjs").JsonlWriter} JsonlWriter */
/** @typedef {import("./spans.mjs").Span} Span */
/** @typedef {import("./spans.mjs").Tally} Tally */

const HASH_DIGITS = 16;

/**
 * @typedef {object} MoveVerdictCounts
 * @property {number} rooms
 * @property {number} composed
 * @property {number} rows
 * @property {Tally} byCode `<non-corner | corner side> | <code>`
 * @property {number} [seconds]
 */

/**
 * @param {Iterable<RoomInput>} rooms
 * @param {number} depthMm
 * @param {JsonlWriter} writer
 * @returns {Promise<MoveVerdictCounts>}
 */
export async function runMoveVerdictsSlice(rooms, depthMm, writer) {
  /** @type {MoveVerdictCounts} */
  const counts = { rooms: 0, composed: 0, rows: 0, byCode: {} };
  for (const room of rooms) {
    counts.rooms += 1;
    await yieldEvery(counts.rooms);
    const generated = generate(room, depthMm);
    if ("thrown" in generated || !generated.ok) continue;
    counts.composed += 1;
    writeRoomRows(
      viewOf(generated.design),
      { roomKey: roomKey(room), depthMm },
      writer,
      counts,
    );
  }
  return counts;
}

/**
 * @param {DesignView} view
 * @param {{ roomKey: string, depthMm: number }} where
 * @param {JsonlWriter} writer
 * @param {MoveVerdictCounts} counts
 */
function writeRoomRows(view, where, writer, counts) {
  const spans = spansOf(view.records, view.columns, view.catalog);
  const wallSpans = [...spans.values()];
  const assemblies = assembliesByWall(view, wallSpans);
  for (const record of view.records) {
    const selected = spans.get(record.col);
    for (const towards of DIRECTIONS) {
      const isCorner =
        selected !== undefined &&
        isCornerSide(
          {
            selected,
            towards,
            wallSpans: wallSpans.filter((span) => span.wall === record.wall),
          },
          assemblies.get(record.wall) ?? [],
        );
      const answer = answerOf(view, record.id, towards);
      writer.write([
        where.roomKey,
        where.depthMm,
        record.id,
        towards,
        isCorner ? 1 : 0,
        ...answer,
      ]);
      counts.rows += 1;
      tally(
        counts.byCode,
        `${isCorner ? "corner side" : "non-corner"} | ${answer[0]}`,
      );
    }
  }
}

/**
 * @param {DesignView} view
 * @param {readonly Span[]} wallSpans
 * @returns {Map<string, { end: "lower" | "higher", all: Span[] }[]>}
 */
function assembliesByWall(view, wallSpans) {
  /** @type {Map<string, { end: "lower" | "higher", all: Span[] }[]>} */
  const byWall = new Map();
  for (const [corner, walls] of cornerWalls(view.records)) {
    for (const wall of walls) {
      const assembly = assemblyOf(
        wallSpans.filter((span) => span.wall === wall),
        corner,
      );
      const onWall = byWall.get(wall) ?? [];
      onWall.push({ end: cornerEnd(wall, corner), all: assembly.all });
      byWall.set(wall, onWall);
    }
  }
  return byWall;
}

/**
 * @param {DesignView} view
 * @param {string} id
 * @param {"lower" | "higher"} towards
 * @returns {[string, string, string]} the code, then the design and frozen-map hashes (empty on a refusal)
 */
function answerOf(view, id, towards) {
  const result = moveColumn({
    design: view.design,
    catalog: view.catalog,
    columns: view.recorded,
    target: { kind: "placement", id },
    towards,
    occurredAt: OCCURRED_AT,
  });
  if (!result.ok) return [result.reason.code, "", ""];
  return [
    "accepted",
    shortHash(result.design),
    shortHash(
      [...result.effect.columns].sort(([a], [b]) => a.localeCompare(b)),
    ),
  ];
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function shortHash(value) {
  return createHash("sha256")
    .update(JSON.stringify(value))
    .digest("hex")
    .slice(0, HASH_DIGITS);
}
