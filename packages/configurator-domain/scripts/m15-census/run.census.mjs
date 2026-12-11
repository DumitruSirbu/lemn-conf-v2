// The census driver, run by `run.sh` under vitest. SLICE = L-left | L-right | linear | U<fromA>-<toA>;
// DEPTH = 600 | 700; CENSUS_MODE = census (default) | digest | verdicts | moves | absorb | over-tall | corner | move-verdicts;
// CEILING_MM = the room height (default 2600; another value is in every file name, see `ceiling.mjs`).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "vitest";
import { ceilingSuffix } from "./ceiling.mjs";
import { runSlice } from "./census-lib.mjs";
import { cornerRoomsOfSlice, runCornerSlice } from "./corner-census.mjs";
import { runAbsorbSlice } from "./absorb-census.mjs";
import { openJsonlWriter } from "./jsonl-writer.mjs";
import { runMoveVerdictsSlice } from "./move-verdicts-census.mjs";
import { runMovesSlice } from "./moves-census.mjs";
import { digestSlice } from "./digest.mjs";
import { roomsOfSlice } from "./grid.mjs";
import { runOverTallSlice } from "./over-tall-census.mjs";
import { outputDirectory } from "./paths.mjs";
import { closeVerdictSink, openVerdictSink } from "./verdict-sink.mjs";

const slice = process.env["SLICE"] ?? "";
const depthMm = Number(process.env["DEPTH"]);
const mode = process.env["CENSUS_MODE"] ?? "census";
const outDirectory = outputDirectory();
const suffix = ceilingSuffix();
const stem = `${slice}-${String(depthMm)}${suffix}`;

it(`${mode} ${slice} @ ${String(depthMm)}`, async () => {
  mkdirSync(outDirectory, { recursive: true });
  const started = Date.now();
  if (mode === "corner") {
    await writeCorner(started);
    return;
  }
  const rooms = roomsOfSlice(slice);
  if (mode === "move-verdicts") {
    await writeMoveVerdicts(rooms, started);
    return;
  }
  if (mode === "digest") {
    const digest = await digestSlice(rooms, depthMm);
    writeFileSync(
      join(outDirectory, `digest-${stem}.json`),
      JSON.stringify(digest, null, 2),
    );
    return;
  }
  if (mode === "absorb") {
    const writer = openJsonlWriter(join(outDirectory, `absorb-${stem}.jsonl`));
    try {
      await runAbsorbSlice(rooms, depthMm, writer);
    } finally {
      writer.close();
    }
    return;
  }
  if (mode === "moves") {
    const moves = await runMovesSlice(rooms, depthMm, {
      checkEvery: checkEveryFromEnvironment(),
    });
    moves.seconds = (Date.now() - started) / 1000;
    writeFileSync(
      join(outDirectory, `${stem}.moves.json`),
      JSON.stringify(moves, null, 1),
    );
    return;
  }
  if (mode === "over-tall") {
    await writeOverTall(rooms, started);
    return;
  }
  if (mode !== "census" && mode !== "verdicts")
    throw new Error(
      `m15-census: unknown CENSUS_MODE "${mode}"; expected census, digest, verdicts, moves, absorb, over-tall, corner or move-verdicts`,
    );
  if (mode === "verdicts") {
    openVerdictSink(join(outDirectory, `verdicts-${stem}.jsonl`));
  }
  const acc = await runSlice(rooms, depthMm, {
    fingerprint: slice.startsWith("L-"),
  });
  closeVerdictSink();
  acc.seconds = (Date.now() - started) / 1000;
  writeFileSync(
    join(outDirectory, `${stem}.json`),
    JSON.stringify(acc, null, 1),
  );
});

/**
 * `OVER_TALL_RECORDS=1` also writes every composed room's record, one line each, to `over-tall-<stem>.jsonl`.
 * @param {ReturnType<typeof roomsOfSlice>} rooms
 * @param {number} started
 */
async function writeOverTall(rooms, started) {
  const writer =
    process.env["OVER_TALL_RECORDS"] === "1"
      ? openJsonlWriter(join(outDirectory, `over-tall-${stem}.jsonl`))
      : undefined;
  try {
    const overTall = await runOverTallSlice(rooms, depthMm, writer);
    writeFileSync(
      join(outDirectory, `${stem}.over-tall.json`),
      JSON.stringify(
        { ...overTall, seconds: (Date.now() - started) / 1000 },
        null,
        1,
      ),
    );
  } finally {
    writer?.close();
  }
}

/**
 * One row per placement and direction, in `move-verdicts-<stem>.jsonl`, and the counts beside it.
 * @param {ReturnType<typeof roomsOfSlice>} rooms
 * @param {number} started
 */
async function writeMoveVerdicts(rooms, started) {
  const writer = openJsonlWriter(
    join(outDirectory, `move-verdicts-${stem}.jsonl`),
  );
  try {
    const counts = await runMoveVerdictsSlice(rooms, depthMm, writer);
    counts.seconds = (Date.now() - started) / 1000;
    writeFileSync(
      join(outDirectory, `${stem}.move-verdicts.json`),
      JSON.stringify(counts, null, 1),
    );
  } finally {
    writer.close();
  }
}

/**
 * The `witness` slice is the named rooms ADR 0196 cites, not a slice of the grid, so it is not read through `roomsOfSlice`.
 * @param {number} started
 */
async function writeCorner(started) {
  const rooms = cornerRoomsOfSlice(slice, roomsOfSlice);
  const corner = await runCornerSlice(rooms, depthMm, {
    isWitness: slice === "witness",
  });
  corner.seconds = (Date.now() - started) / 1000;
  writeFileSync(
    join(outDirectory, `${stem}.corner.json`),
    JSON.stringify(corner, null, 1),
  );
}

const DEFAULT_CHECK_EVERY = 20;

/**
 * How often `CENSUS_MODE=moves` samples an accepted move. A value that is not a positive whole number would sample
 * nothing, or everything, without saying so, so it stops the run.
 * @returns {number}
 */
function checkEveryFromEnvironment() {
  const text = process.env["MOVES_CHECK_EVERY"] ?? String(DEFAULT_CHECK_EVERY);
  const every = Number(text);
  if (!Number.isInteger(every) || every < 1) {
    throw new Error(
      `m15-census: MOVES_CHECK_EVERY must be a positive whole number, got "${text}"`,
    );
  }
  return every;
}
