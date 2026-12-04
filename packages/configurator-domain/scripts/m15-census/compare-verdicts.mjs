// Compares two per-attempt verdict files (plan §9, AC-C4): one from the base commit, one from after the fix. Plain
// node, no vitest. Every attempt lands in exactly one partition; the run exits 1 when a partition that must be empty
// is not.
//   node compare-verdicts.mjs <base> <after>      each a verdicts-<slice>-<depth>.jsonl file, or a census output
//                                                 directory holding them (the same set of files in both)
// The two files hold the same attempts in the same order, because the attempts do not depend on what `setWidth`
// accepts; a row that does not line up is an error, not a partition.
import { createReadStream, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { argv, exit } from "node:process";
import { createInterface } from "node:readline";

/** @typedef {import("./attempt-verdict.mjs").AttemptVerdict} AttemptVerdict */
/** @typedef {{ count: number, examples: string[] }} PartitionTally */

const EXAMPLE_LIMIT = 10;
const VERDICT_FILE = /^verdicts-.+\.jsonl$/;

/** Partition name to whether the plan requires it to be empty (plan §9, AC-C4's table). */
const PARTITIONS = {
  unchanged: false,
  "colliding, now refused": false,
  "colliding, now redirected": false,
  "colliding, still accepted": true,
  "not colliding, accepted, now refused or different": true,
  "refused, now accepted": true,
  "refused, now refused with a different detail": true,
};

/**
 * @param {AttemptVerdict} base
 * @param {AttemptVerdict} after
 * @returns {keyof typeof PARTITIONS}
 */
export function partitionOf(base, after) {
  if (base.verdict === "accepted" && (base.pairsAdded ?? 0) > 0) {
    return collidingPartition(base, after);
  }
  if (base.verdict === "accepted") {
    const isSame =
      after.verdict === "accepted" &&
      after.designSha === base.designSha &&
      after.fundedKey === base.fundedKey;
    return isSame
      ? "unchanged"
      : "not colliding, accepted, now refused or different";
  }
  if (after.verdict === "accepted") return "refused, now accepted";
  const isSame = after.verdict === base.verdict && after.detail === base.detail;
  return isSame ? "unchanged" : "refused, now refused with a different detail";
}

/**
 * @param {AttemptVerdict} base an accepted growth that adds a frame pair
 * @param {AttemptVerdict} after
 * @returns {keyof typeof PARTITIONS}
 */
function collidingPartition(base, after) {
  if (after.verdict !== "accepted") return "colliding, now refused";
  const isRedirected =
    (after.pairsAdded ?? 0) === 0 && after.fundedKey !== base.fundedKey;
  return isRedirected
    ? "colliding, now redirected"
    : "colliding, still accepted";
}

/**
 * @param {AttemptVerdict} row
 * @returns {string}
 */
function keyOf(row) {
  return `${row.room} @${String(row.depth)} ${row.id} ${row.src} ${String(row.to)}`;
}

/**
 * @param {AttemptVerdict} base
 * @param {AttemptVerdict} after
 * @returns {string}
 */
function describePair(base, after) {
  const side = (/** @type {AttemptVerdict} */ row) =>
    row.verdict === "accepted"
      ? `accepted via ${row.fundedKey ?? "?"} (${row.fundedSide ?? "?"}), +${String(row.pairsAdded ?? 0)} pairs, moved ${JSON.stringify(row.moved)}`
      : `${row.verdict} [${row.sides ?? ""}]`;
  return `${keyOf(base)} ${base.label}: base ${side(base)} -> after ${side(after)}`;
}

/**
 * @param {string} path
 * @returns {AsyncIterator<AttemptVerdict>}
 */
function rowsOf(path) {
  const lines = createInterface({ input: createReadStream(path) });
  return (async function* parsed() {
    for await (const line of lines) yield JSON.parse(line);
  })();
}

/**
 * @typedef {object} Totals
 * @property {Record<string, PartitionTally>} partitions
 * @property {Record<string, number>} attemptsBySrc
 * @property {{ base: number, after: number }} growthOverlaps accepted +50 growths that add a pair
 * @property {{ base: number, after: number }} acceptedWithNewFatalIssues AC-C6
 * @property {number} attempts
 */

/** @returns {Totals} */
function emptyTotals() {
  return {
    partitions: Object.fromEntries(
      Object.keys(PARTITIONS).map((name) => [name, { count: 0, examples: [] }]),
    ),
    attemptsBySrc: {},
    growthOverlaps: { base: 0, after: 0 },
    acceptedWithNewFatalIssues: { base: 0, after: 0 },
    attempts: 0,
  };
}

/**
 * @param {Totals} totals
 * @param {AttemptVerdict} base
 * @param {AttemptVerdict} after
 */
function addPair(totals, base, after) {
  const name = partitionOf(base, after);
  const partition = totals.partitions[name];
  if (partition === undefined) throw new Error(`unknown partition ${name}`);
  partition.count += 1;
  if (partition.examples.length < EXAMPLE_LIMIT && name !== "unchanged") {
    partition.examples.push(describePair(base, after));
  }
  totals.attempts += 1;
  totals.attemptsBySrc[base.src] = (totals.attemptsBySrc[base.src] ?? 0) + 1;
  for (const [side, row] of /** @type {const} */ ([
    ["base", base],
    ["after", after],
  ])) {
    if (row.src === "+50" && (row.pairsAdded ?? 0) > 0) {
      totals.growthOverlaps[side] += 1;
    }
    if ((row.fatalAdded ?? 0) > 0) totals.acceptedWithNewFatalIssues[side] += 1;
  }
}

/**
 * @param {string} basePath
 * @param {string} afterPath
 * @param {Totals} totals
 */
async function compareFiles(basePath, afterPath, totals) {
  const baseRows = rowsOf(basePath);
  const afterRows = rowsOf(afterPath);
  for (;;) {
    const [base, after] = await Promise.all([
      baseRows.next(),
      afterRows.next(),
    ]);
    if (base.done === true && after.done === true) return;
    if (base.done === true || after.done === true) {
      throw new Error(
        `${basePath} and ${afterPath} hold different numbers of attempts`,
      );
    }
    if (keyOf(base.value) !== keyOf(after.value)) {
      throw new Error(
        `attempts do not line up: base ${keyOf(base.value)} against after ${keyOf(after.value)}`,
      );
    }
    addPair(totals, base.value, after.value);
  }
}

/**
 * @param {string} base a file or a directory
 * @param {string} after a file or a directory
 * @returns {[string, string][]}
 */
function filePairs(base, after) {
  if (!statSync(base).isDirectory()) return [[base, after]];
  const names = readdirSync(base)
    .filter((name) => VERDICT_FILE.test(name))
    .sort();
  const afterNames = readdirSync(after)
    .filter((name) => VERDICT_FILE.test(name))
    .sort();
  if (names.length === 0) throw new Error(`no verdicts-*.jsonl in ${base}`);
  if (names.join() !== afterNames.join()) {
    throw new Error(`${base} and ${after} do not hold the same verdict files`);
  }
  return names.map((name) => [join(base, name), join(after, name)]);
}

/**
 * @param {Totals} totals
 * @returns {boolean} whether every partition that must be empty is
 */
function report(totals) {
  console.log(
    `compared ${String(totals.attempts)} attempts (by source: ${JSON.stringify(totals.attemptsBySrc)})`,
  );
  let isClean = true;
  for (const [name, mustBeEmpty] of Object.entries(PARTITIONS)) {
    const partition = totals.partitions[name];
    if (partition === undefined) continue;
    const flag = mustBeEmpty && partition.count > 0 ? "  <-- MUST BE 0" : "";
    if (flag !== "") isClean = false;
    console.log(`${name}: ${String(partition.count)}${flag}`);
    for (const example of partition.examples) console.log(`    ${example}`);
  }
  const { growthOverlaps, acceptedWithNewFatalIssues } = totals;
  console.log(
    `G-Q5 (accepted +50 growths adding a frame pair): base ${String(growthOverlaps.base)}, after ${String(growthOverlaps.after)}`,
  );
  console.log(
    `AC-C6 (accepted growths adding a refusal-severity validator issue): base ${String(acceptedWithNewFatalIssues.base)}, after ${String(acceptedWithNewFatalIssues.after)}`,
  );
  const partitions = totals.partitions;
  const nowRefusedPlusRedirected =
    (partitions["colliding, now refused"]?.count ?? 0) +
    (partitions["colliding, now redirected"]?.count ?? 0);
  console.log(
    `colliding in the base run: ${String(nowRefusedPlusRedirected + (partitions["colliding, still accepted"]?.count ?? 0))} (now refused + now redirected + still accepted)`,
  );
  return isClean;
}

const [basePath, afterPath] = argv.slice(2);
if (basePath === undefined || afterPath === undefined) {
  throw new Error("usage: node compare-verdicts.mjs <base> <after>");
}
const totals = emptyTotals();
for (const [baseFile, afterFile] of filePairs(basePath, afterPath)) {
  await compareFiles(baseFile, afterFile, totals);
}
exit(report(totals) ? 0 : 1);
