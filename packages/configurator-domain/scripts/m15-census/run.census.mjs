// The census driver, run by `run.sh` under vitest. SLICE = L-left | L-right | linear | U<fromA>-<toA>;
// DEPTH = 600 | 700; CENSUS_MODE = census (default) | digest | verdicts.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "vitest";
import { runSlice } from "./census-lib.mjs";
import { digestSlice } from "./digest.mjs";
import { roomsOfSlice } from "./grid.mjs";
import { outputDirectory } from "./paths.mjs";
import { closeVerdictSink, openVerdictSink } from "./verdict-sink.mjs";

const slice = process.env["SLICE"] ?? "";
const depthMm = Number(process.env["DEPTH"]);
const mode = process.env["CENSUS_MODE"] ?? "census";
const outDirectory = outputDirectory();

it(`${mode} ${slice} @ ${String(depthMm)}`, async () => {
  mkdirSync(outDirectory, { recursive: true });
  const started = Date.now();
  const rooms = roomsOfSlice(slice);
  if (mode === "digest") {
    const digest = await digestSlice(rooms, depthMm);
    writeFileSync(
      join(outDirectory, `digest-${slice}-${String(depthMm)}.json`),
      JSON.stringify(digest, null, 2),
    );
    return;
  }
  if (mode !== "census" && mode !== "verdicts")
    throw new Error(
      `m15-census: unknown CENSUS_MODE "${mode}"; expected census, digest or verdicts`,
    );
  if (mode === "verdicts") {
    openVerdictSink(
      join(outDirectory, `verdicts-${slice}-${String(depthMm)}.jsonl`),
    );
  }
  const acc = await runSlice(rooms, depthMm, {
    fingerprint: slice.startsWith("L-"),
  });
  closeVerdictSink();
  acc.seconds = (Date.now() - started) / 1000;
  writeFileSync(
    join(outDirectory, `${slice}-${String(depthMm)}.json`),
    JSON.stringify(acc, null, 1),
  );
});
