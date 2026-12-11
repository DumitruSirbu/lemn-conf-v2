// M17 AC-J16: compares two runs of `CENSUS_MODE=move-verdicts`, one from the base commit and one after the jump exists.
// Plain node, no vitest.
//   node compare-move-verdicts.mjs <outDir>             the totals of one run, by code, for non-corner and corner sides
//   node compare-move-verdicts.mjs <base> <after>       each a move-verdicts-<slice>-<depth>.jsonl file, or a census
//                                                       output directory holding them (the same set in both)
// Every placement-direction lands in one partition. A **non-corner** side must be `unchanged` (same code, and for an
// accepted move the same design and frozen-map hashes); anything else exits 1. A **corner** side may change, and is
// counted by `<base code> -> <after code>`, which is what the plan's AC-J16 asks to be reported. Whether a row is a corner
// side is the base's own flag (`isCornerSide`, set from the design alone). Rows must line up one to one.
import { createReadStream, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { argv, exit } from "node:process";
import { createInterface } from "node:readline";

/** @typedef {[string, number, string, string, number, string, string, string]} MoveVerdictRow */
/** @typedef {import("./move-verdicts-census.mjs").MoveVerdictCounts} MoveVerdictCounts */

const ROW_FILE = /^move-verdicts-.+\.jsonl$/;
const SUMMARY_FILE = /\.move-verdicts\.json$/;
const EXAMPLE_LIMIT = 10;

const [, , baseArgument, afterArgument] = argv;
if (baseArgument === undefined)
  throw new Error(
    "usage: node compare-move-verdicts.mjs <outDir> | <base> <after>",
  );
if (afterArgument === undefined) {
  printTotals(baseArgument);
} else {
  exit((await compare(baseArgument, afterArgument)) ? 0 : 1);
}

/** @param {string} directory */
function printTotals(directory) {
  /** @type {Record<string, number>} */
  const byCode = {};
  let rows = 0;
  let composed = 0;
  for (const name of readdirSync(directory).filter((file) =>
    SUMMARY_FILE.test(file),
  )) {
    /** @type {MoveVerdictCounts} */
    const counts = JSON.parse(readFileSync(join(directory, name), "utf8"));
    rows += counts.rows;
    composed += counts.composed;
    for (const [key, count] of Object.entries(counts.byCode))
      byCode[key] = (byCode[key] ?? 0) + count;
  }
  console.log(
    `## Move verdicts: ${String(rows)} placement-directions over ${String(composed)} composed rooms (L-right included)`,
  );
  console.log("| side | code | count |\n|---|---|---|");
  for (const key of Object.keys(byCode).sort()) {
    const [side = "", code = ""] = key.split(" | ");
    console.log(`| ${side} | ${code} | ${String(byCode[key])} |`);
  }
}

/**
 * @param {string} base
 * @param {string} after
 * @returns {Promise<boolean>} whether every non-corner side is unchanged
 */
async function compare(base, after) {
  /** @type {Record<string, number>} */
  const corner = {};
  /** @type {string[]} */
  const violations = [];
  let rows = 0;
  let nonCornerRows = 0;
  let violationCount = 0;
  for (const [basePath, afterPath] of filePairs(base, after)) {
    await walk(basePath, afterPath, (was, now) => {
      rows += 1;
      if (was[4] === 1) {
        const key = `${was[5]} -> ${now[5]}${was[5] === now[5] && was[6] !== now[6] ? " (a different design)" : ""}`;
        corner[key] = (corner[key] ?? 0) + 1;
        return;
      }
      nonCornerRows += 1;
      if (isUnchanged(was, now)) return;
      violationCount += 1;
      if (violations.length < EXAMPLE_LIMIT)
        violations.push(`${describe(was)} -> ${describe(now)}`);
    });
  }
  console.log(
    `${String(rows)} placement-directions: ${String(nonCornerRows)} non-corner, ${String(rows - nonCornerRows)} corner sides`,
  );
  console.log(
    `non-corner sides changed: ${String(violationCount)} (must be 0)`,
  );
  for (const example of violations) console.log(`  ${example}`);
  console.log("corner sides, base -> after:");
  for (const key of Object.keys(corner).sort())
    console.log(`  ${key}: ${String(corner[key])}`);
  return violationCount === 0;
}

/**
 * @param {MoveVerdictRow} was
 * @param {MoveVerdictRow} now
 * @returns {boolean}
 */
function isUnchanged(was, now) {
  return was[5] === now[5] && was[6] === now[6] && was[7] === now[7];
}

/**
 * @param {MoveVerdictRow} row
 * @returns {string}
 */
function describe(row) {
  return `${row[0]} @${String(row[1])} ${row[2]} ${row[3]}: ${row[5]}${row[6] === "" ? "" : ` ${row[6]}/${row[7]}`}`;
}

/**
 * @param {string} basePath
 * @param {string} afterPath
 * @param {(was: MoveVerdictRow, now: MoveVerdictRow) => void} visit
 */
async function walk(basePath, afterPath, visit) {
  const baseRows = rowsOf(basePath);
  const afterRows = rowsOf(afterPath);
  for (;;) {
    const [was, now] = await Promise.all([baseRows.next(), afterRows.next()]);
    if (was.done === true && now.done === true) return;
    if (was.done === true || now.done === true)
      throw new Error(
        `${basePath} and ${afterPath} hold different numbers of rows`,
      );
    if (!isSameMove(was.value, now.value))
      throw new Error(
        `rows do not line up: ${describe(was.value)} against ${describe(now.value)}`,
      );
    visit(was.value, now.value);
  }
}

/**
 * @param {MoveVerdictRow} left
 * @param {MoveVerdictRow} right
 * @returns {boolean}
 */
function isSameMove(left, right) {
  return left.slice(0, 4).join() === right.slice(0, 4).join();
}

/**
 * @param {string} path
 * @returns {AsyncGenerator<MoveVerdictRow>}
 */
function rowsOf(path) {
  const lines = createInterface({ input: createReadStream(path) });
  return (async function* parsed() {
    for await (const line of lines) yield JSON.parse(line);
  })();
}

/**
 * @param {string} base a file or a directory
 * @param {string} after a file or a directory
 * @returns {[string, string][]}
 */
function filePairs(base, after) {
  if (!statSync(base).isDirectory()) return [[base, after]];
  const names = readdirSync(base)
    .filter((name) => ROW_FILE.test(name))
    .sort();
  const afterNames = readdirSync(after)
    .filter((name) => ROW_FILE.test(name))
    .sort();
  if (names.length === 0)
    throw new Error(`no move-verdicts-*.jsonl in ${base}`);
  if (names.join() !== afterNames.join())
    throw new Error(`${base} and ${after} do not hold the same files`);
  return names.map((name) => [join(base, name), join(after, name)]);
}
