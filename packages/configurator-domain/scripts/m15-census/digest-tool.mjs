// Turns the per-slice digest files a `CENSUS_MODE=digest` run wrote into the two outputs, and compares a summary
// against a baseline. Plain node, no vitest: it reads JSON only.
//   node digest-tool.mjs merge   <outDir> <summaryFile>    writes the summary (committable) and, beside the
//                                                          slice files, per-room-digest.json (not committed)
//   node digest-tool.mjs compare <outDir> <baselineFile>   exit 1, naming the slices that differ from the baseline
//
// The summary holds one SHA-256 per slice and depth, taken over that slice's per-room entries in grid order, and the
// slice's room count. The per-room file is what localises a mismatch: diff the one from each commit.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { argv, exit } from "node:process";
import { ceilingMm, ceilingSuffix, DEFAULT_CEILING_MM } from "./ceiling.mjs";

/** @typedef {Record<string, string>} RoomEntries room key to entry, in grid order */
/** @typedef {{ rooms: number, sha256: string }} SliceSummary */
/** @typedef {{ version: number, ceilingMm?: number, slices: Record<string, SliceSummary> }} SummaryFile */

const SUMMARY_VERSION = 2;
const PER_ROOM_FILE = `per-room-digest${ceilingSuffix()}.json`;
// The partials of this run's ceiling only: `-c2900` follows the depth, so the default ceiling's pattern, which ends at
// the depth, never matches another ceiling's file in a shared directory.
const SLICE_PARTIAL = new RegExp(
  `^digest-(.+)-(600|700)${ceilingSuffix()}\\.json$`,
);

/**
 * @param {string} outDirectory
 * @returns {{ name: string, key: string, depth: string }[]} the partial files, by slice key
 */
function partialsIn(outDirectory) {
  const partials = readdirSync(outDirectory).flatMap((name) => {
    const [, slice, depth] = SLICE_PARTIAL.exec(name) ?? [];
    return slice === undefined || depth === undefined
      ? []
      : [{ name, key: `${slice}@${depth}`, depth }];
  });
  if (partials.length === 0)
    throw new Error(
      `digest-tool: no digest-<slice>-<depth>.json in ${outDirectory}`,
    );
  return partials.sort((left, right) => (left.key < right.key ? -1 : 1));
}

/**
 * @param {string} outDirectory
 * @param {string} name
 * @returns {RoomEntries}
 */
function readPartial(outDirectory, name) {
  return JSON.parse(readFileSync(join(outDirectory, name), "utf8"));
}

/**
 * One SHA-256 over the slice's entries in the order the grid generated them (a JSON object keeps that order).
 * @param {RoomEntries} entries
 * @returns {SliceSummary}
 */
export function summaryOfSlice(entries) {
  const hash = createHash("sha256");
  for (const [room, entry] of Object.entries(entries))
    hash.update(`${room}\t${entry}\n`);
  return { rooms: Object.keys(entries).length, sha256: hash.digest("hex") };
}

/**
 * @param {string} outDirectory
 * @returns {SummaryFile}
 */
export function summarise(outDirectory) {
  /** @type {Record<string, SliceSummary>} */
  const slices = {};
  for (const { name, key } of partialsIn(outDirectory)) {
    slices[key] = summaryOfSlice(readPartial(outDirectory, name));
  }
  const ceiling = ceilingMm();
  return ceiling === DEFAULT_CEILING_MM
    ? { version: SUMMARY_VERSION, slices }
    : { version: SUMMARY_VERSION, ceilingMm: ceiling, slices };
}

/**
 * The per-room file: every room's entry by depth, which a person diffs between two commits.
 * @param {string} outDirectory
 * @returns {{ version: number, entries: Record<string, RoomEntries> }}
 */
function perRoomEntries(outDirectory) {
  /** @type {Record<string, RoomEntries>} */
  const entries = {};
  for (const { name, key, depth } of partialsIn(outDirectory)) {
    const atDepth = (entries[depth] ??= {});
    for (const [room, entry] of Object.entries(
      readPartial(outDirectory, name),
    )) {
      if (room in atDepth)
        throw new Error(
          `digest-tool: room "${room}" at ${depth} appears twice (slice ${key})`,
        );
      atDepth[room] = entry;
    }
  }
  return { version: 1, entries };
}

/**
 * @param {SummaryFile} actual
 * @param {SummaryFile} baseline
 * @returns {string[]} one line per slice whose room count or hash differs, or that is missing or new
 */
export function slicesDiffering(actual, baseline) {
  /** @type {string[]} */
  const lines = [];
  const ceilingWas = baseline.ceilingMm ?? DEFAULT_CEILING_MM;
  const ceilingNow = actual.ceilingMm ?? DEFAULT_CEILING_MM;
  if (ceilingWas !== ceilingNow)
    lines.push(
      `ceiling: baseline ${String(ceilingWas)} mm, now ${String(ceilingNow)} mm`,
    );
  for (const key of new Set([
    ...Object.keys(actual.slices),
    ...Object.keys(baseline.slices),
  ])) {
    const now = actual.slices[key];
    const was = baseline.slices[key];
    if (now === undefined)
      lines.push(`${key}: in the baseline, not in this run`);
    else if (was === undefined)
      lines.push(`${key}: in this run, not in the baseline`);
    else if (now.sha256 !== was.sha256 || now.rooms !== was.rooms) {
      lines.push(
        `${key}: baseline ${String(was.rooms)} rooms ${was.sha256}, now ${String(now.rooms)} rooms ${now.sha256}`,
      );
    }
  }
  return lines;
}

/**
 * @param {string} outDirectory
 * @param {string} baselinePath
 * @returns {boolean} whether every slice matches
 */
function compare(outDirectory, baselinePath) {
  const actual = summarise(outDirectory);
  /** @type {SummaryFile} */
  const baseline = JSON.parse(readFileSync(baselinePath, "utf8"));
  const differing = slicesDiffering(actual, baseline);
  console.log(
    `compared ${String(Object.keys(actual.slices).length)} slice-depth entries against ${baselinePath}: ${String(differing.length)} differ`,
  );
  for (const line of differing) console.log(`  ${line}`);
  return differing.length === 0;
}

/**
 * @param {string} outDirectory
 * @param {string} summaryPath
 */
function merge(outDirectory, summaryPath) {
  const summary = summarise(outDirectory);
  writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`);
  const perRoomPath = join(outDirectory, PER_ROOM_FILE);
  writeFileSync(
    perRoomPath,
    `${JSON.stringify(perRoomEntries(outDirectory), null, 2)}\n`,
  );
  console.log(
    `wrote ${String(Object.keys(summary.slices).length)} slice-depth entries to ${summaryPath}`,
  );
  console.log(`wrote the per-room entries (not for commit) to ${perRoomPath}`);
}

const [command, outDirectory, filePath] = argv.slice(2);
if (
  command !== undefined &&
  outDirectory !== undefined &&
  filePath !== undefined
) {
  if (command === "merge") merge(outDirectory, filePath);
  else if (command === "compare") exit(compare(outDirectory, filePath) ? 0 : 1);
  else
    throw new Error(
      `digest-tool: unknown command "${command}"; expected merge or compare`,
    );
}
