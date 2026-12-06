// Plain node, no vitest: reads digests only.
//   node digest-tool.mjs summary <digest>                 the hashes and counts of a digest (`.json` or `.json.gz`)
//   node digest-tool.mjs pack    <digest.json> <out.gz>   gzips a digest, byte for byte the same every time
//   node digest-tool.mjs compare <before> <after> [--limit N]
//        exit 1 if an offer, an offer order, a change of the adaptation or a placement the baseline held differs;
//        placements only `after` holds are listed apart and never fail (W1b's tops are expected there).
import { readFileSync, writeFileSync } from "node:fs";
import { argv, exit } from "node:process";
import { gzipSync } from "node:zlib";
import { compareDigests, failures } from "./compare-digests.mjs";
import {
  printSummary,
  readDigest,
  readDigestText,
  summaryOf,
} from "./digest-file.mjs";

const DEFAULT_LIMIT = 15;

function main() {
  const [command, first, second, ...options] = argv.slice(2);
  if (command === "summary" && first !== undefined) return summary(first);
  if (command === "pack" && first !== undefined && second !== undefined)
    return pack(first, second);
  if (command === "compare" && first !== undefined && second !== undefined)
    return compare(first, second, limitOf(options));
  throw new Error(
    "digest-tool: expected `summary <digest>`, `pack <digest.json> <out.gz>` or `compare <before> <after> [--limit N]`",
  );
}

function summary(path) {
  const text = readDigestText(path);
  printSummary(summaryOf(JSON.parse(text), text));
  return 0;
}

function pack(path, outPath) {
  writeFileSync(outPath, gzipSync(readFileSync(path), { level: 9 }));
  console.log(`wrote ${outPath}`);
  return 0;
}

function limitOf(options) {
  const at = options.indexOf("--limit");
  if (at < 0) return DEFAULT_LIMIT;
  const limit = Number(options[at + 1]);
  if (!Number.isInteger(limit) || limit < 0)
    throw new Error("digest-tool: --limit takes a whole number");
  return limit;
}

function compare(beforePath, afterPath, limit) {
  const report = compareDigests(readDigest(beforePath), readDigest(afterPath));
  printReport(report, limit);
  const failed = failures(report);
  console.log(
    failed.length === 0
      ? "RESULT: same offers, same order, every baseline placement kept"
      : `RESULT: DIFFERS in ${failed.join(", ")}`,
  );
  return failed.length === 0 ? 0 : 1;
}

const SECTIONS = [
  ["(a) offers lost (offered before, not after)", "offersLost"],
  ["(a) offers gained (not offered before, offered after)", "offersGained"],
  ["(a) offer order changed", "orderChanged"],
  ["(b) placements present before, missing after", "placementsMissing"],
  ["(b) placements present before, moved after", "placementsMoved"],
  ["(b) placements whose seat depth changed", "seatDepthChanged"],
  [
    "(d) adaptation changes that differ (isUnchanged, removed, added, droppedCornerPieceCount)",
    "changesDiffer",
  ],
  ["(info) not offered before and after, with another reason", "reasonChanged"],
  ["rooms only before", "roomsOnlyBefore"],
  ["rooms only after", "roomsOnlyAfter"],
  ["presets only before", "presetsOnlyBefore"],
  ["presets only after", "presetsOnlyAfter"],
  [
    "presets whose own design changed (the fixture, not the adaptation)",
    "presetInputChanged",
  ],
  [
    "(c) placements ADDED after (listed apart, never a failure)",
    "placementsAdded",
  ],
];

function printReport(report, limit) {
  console.log(
    `pairs offered in both and compared: ${String(report.pairsCompared)} (identical design: ${String(report.pairsWithIdenticalDesign)})`,
  );
  for (const [title, category] of SECTIONS) {
    const entries = report[category];
    console.log(`\n${title}: ${String(entries.length)}`);
    for (const entry of entries.slice(0, limit))
      console.log(`  ${JSON.stringify(entry)}`);
    if (entries.length > limit)
      console.log(`  ... ${String(entries.length - limit)} more (--limit)`);
  }
  console.log(
    `\n(c) added, by body: ${JSON.stringify(addedByBody(report.placementsAdded))}`,
  );
}

function addedByBody(added) {
  const counts = {};
  for (const { row } of added) {
    const label = `${String(row[3])} y0=${String(row[2])} w=${String(row[4])} h=${String(row[5])}`;
    counts[label] = (counts[label] ?? 0) + 1;
  }
  return Object.fromEntries(
    Object.entries(counts).sort(([left], [right]) => (left < right ? -1 : 1)),
  );
}

exit(main());
