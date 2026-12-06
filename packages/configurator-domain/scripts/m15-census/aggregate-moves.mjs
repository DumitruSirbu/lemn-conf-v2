// Aggregates <outDir>/<slice>-<depth>.moves.json into the table of ordinary moves (plan §9, "Move").
// Usage: node aggregate-moves.mjs <outDir>
// Exits 1 when a refusal code outside the allow-list appears, when a sampled accepted move shows a new overlap or
// validator issue, or when moves were accepted yet none was sampled.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { argv, exit } from "node:process";
import { ceilingSuffix } from "./ceiling.mjs";
import { ALLOWED_REFUSAL_CODES } from "./move-allow-list.mjs";
import { EXAMPLE_LIMIT, newMovesAccumulator } from "./moves-accumulator.mjs";

/** @typedef {import("./moves-accumulator.mjs").MovesAccumulator} MovesAccumulator */
/** @typedef {import("./spans.mjs").Tally} Tally */

// Only this run's ceiling (`CEILING_MM`): another ceiling's files end `-c2900.moves.json` and are not read.
const MOVES_FILE = new RegExp(
  `^(.+)-(600|700)${ceilingSuffix()}\\.moves\\.json$`,
);
const GROUP_ORDER = [
  "L-left @600",
  "L-left @700",
  "L-right @600",
  "L-right @700",
  "linear @600",
  "linear @700",
  "U @600",
  "U @700",
];

const outDirectory = argv[2];
if (outDirectory === undefined)
  throw new Error("usage: node aggregate-moves.mjs <outDir>");

const groups = readGroups(outDirectory);
const keys = GROUP_ORDER.filter((key) => groups.has(key));
// L-right mirrors L-left room for room (the same placements, mirrored), so counting it would double the L figures.
const total = sumOf(keys.filter((key) => !key.startsWith("L-right")));
const isClean = report();
exit(isClean ? 0 : 1);

/**
 * @param {string} directory
 * @returns {Map<string, MovesAccumulator>}
 */
function readGroups(directory) {
  /** @type {Map<string, MovesAccumulator>} */
  const merged = new Map();
  for (const file of readdirSync(directory).filter((name) =>
    MOVES_FILE.test(name),
  )) {
    const [, slice = "", depth = ""] = MOVES_FILE.exec(file) ?? [];
    /** @type {MovesAccumulator} */
    const acc = JSON.parse(readFileSync(join(directory, file), "utf8"));
    const key = `${slice.startsWith("U") ? "U" : slice} @${depth}`;
    merged.set(key, merge(merged.get(key), acc));
  }
  if (merged.size === 0)
    throw new Error(`aggregate-moves: no *.moves.json in ${directory}`);
  return merged;
}

/**
 * @param {string[]} groupKeys
 * @returns {MovesAccumulator}
 */
function sumOf(groupKeys) {
  /** @type {MovesAccumulator | undefined} */
  let sum;
  for (const key of groupKeys) sum = merge(sum, groups.get(key));
  if (sum === undefined) throw new Error("aggregate-moves: nothing to sum");
  return sum;
}

/**
 * @param {MovesAccumulator | undefined} into
 * @param {MovesAccumulator | undefined} acc
 * @returns {MovesAccumulator}
 */
function merge(into, acc) {
  if (acc === undefined) throw new Error("aggregate-moves: missing group");
  const base = into ?? newMovesAccumulator();
  const seconds = (base.seconds ?? 0) + (acc.seconds ?? 0);
  const examples = { ...base.refusalExamples };
  for (const [code, list] of Object.entries(acc.refusalExamples)) {
    examples[code] = [...(examples[code] ?? []), ...list].slice(
      0,
      EXAMPLE_LIMIT,
    );
  }
  return {
    rooms: base.rooms + acc.rooms,
    composed: base.composed + acc.composed,
    attemptedByClass: addTallies(base.attemptedByClass, acc.attemptedByClass),
    acceptedByClass: addTallies(base.acceptedByClass, acc.acceptedByClass),
    refusedByClassAndCode: addTallies(
      base.refusedByClassAndCode,
      acc.refusedByClassAndCode,
    ),
    refusalExamples: examples,
    checked: base.checked + acc.checked,
    checkedWithNewPair: base.checkedWithNewPair + acc.checkedWithNewPair,
    checkedWithNewFatalIssue:
      base.checkedWithNewFatalIssue + acc.checkedWithNewFatalIssue,
    checkExamples: [...base.checkExamples, ...acc.checkExamples].slice(
      0,
      EXAMPLE_LIMIT,
    ),
    seconds,
  };
}

/**
 * @param {Tally} left
 * @param {Tally} right
 * @returns {Tally}
 */
function addTallies(left, right) {
  const sum = { ...left };
  for (const [key, count] of Object.entries(right))
    sum[key] = (sum[key] ?? 0) + count;
  return sum;
}

/**
 * @param {Tally} tally
 * @returns {number}
 */
function totalOf(tally) {
  return Object.values(tally).reduce((sum, count) => sum + count, 0);
}

/**
 * @param {MovesAccumulator} group
 * @returns {Record<string, number>} refusals by code, over both classes
 */
function refusalsByCode(group) {
  /** @type {Record<string, number>} */
  const byCode = {};
  for (const [key, count] of Object.entries(group.refusedByClassAndCode)) {
    const code = key.split(" | ")[1] ?? key;
    byCode[code] = (byCode[code] ?? 0) + count;
  }
  return byCode;
}

/**
 * @param {Record<string, number>} byCode
 * @returns {string[]} the refusal codes an ordinary move may not meet
 */
function disallowedCodes(byCode) {
  return Object.keys(byCode).filter(
    (code) => !ALLOWED_REFUSAL_CODES.includes(code),
  );
}

/** @returns {boolean} whether every ordinary move was accepted and the sampled results are clean */
function report() {
  console.log(
    "## Ordinary moves (occupied and aligned, empty column) through moveColumn",
  );
  console.log(
    "| shape @depth | rooms composed | attempted | accepted | refused (by code) | sampled: checked / new overlap / new validator issue | seconds |",
  );
  console.log("|---|---|---|---|---|---|---|");
  for (const key of keys) printRow(key, groups.get(key));
  printRow("TOTAL excl. L-right", total);
  console.log(
    `By class (total excl. L-right): attempted ${JSON.stringify(total.attemptedByClass)}, accepted ${JSON.stringify(total.acceptedByClass)}`,
  );
  console.log(
    `Refusals by class and code (total excl. L-right): ${JSON.stringify(total.refusedByClassAndCode)}`,
  );
  const disallowed = disallowedCodes(refusalsByCode(total));
  printExamples(disallowed);
  const isSampleClean = isSampleCleanOf(total);
  console.log(verdictLine(disallowed, isSampleClean));
  return disallowed.length === 0 && isSampleClean;
}

/** @param {string[]} disallowed */
function printExamples(disallowed) {
  for (const [code, examples] of Object.entries(total.refusalExamples)) {
    const flag = disallowed.includes(code) ? "  <-- NOT ALLOWED" : "";
    console.log(`Examples of ${code}${flag}:`);
    for (const example of examples) console.log(`    ${example}`);
  }
  for (const example of total.checkExamples)
    console.log(`Sampled move failure: ${example}`);
}

/**
 * A sample that never ran proves nothing, so accepted moves with no sampled one fail too.
 * @param {MovesAccumulator} group
 * @returns {boolean}
 */
function isSampleCleanOf(group) {
  const hasUnsampledMoves =
    totalOf(group.acceptedByClass) > 0 && group.checked === 0;
  return (
    !hasUnsampledMoves &&
    group.checkedWithNewPair === 0 &&
    group.checkedWithNewFatalIssue === 0
  );
}

/**
 * @param {string[]} disallowed
 * @param {boolean} isSampleClean
 * @returns {string}
 */
function verdictLine(disallowed, isSampleClean) {
  const moves =
    disallowed.length === 0
      ? "every ordinary move accepted (or refused only for an allowed reason)"
      : `ordinary moves refused for ${disallowed.join(", ")}`;
  const sample = isSampleClean
    ? "sample: no new overlap or validator issue"
    : `sample FAILED: ${String(total.checkedWithNewPair)} new overlap, ${String(total.checkedWithNewFatalIssue)} new validator issue, ${String(total.checked)} checked`;
  return `${moves}; ${sample}`;
}

/**
 * @param {string} label
 * @param {MovesAccumulator | undefined} group
 */
function printRow(label, group) {
  if (group === undefined) return;
  const attempted = totalOf(group.attemptedByClass);
  const accepted = totalOf(group.acceptedByClass);
  const refused = totalOf(group.refusedByClassAndCode);
  const mismatch =
    attempted === accepted + refused
      ? ""
      : ` !! ${String(attempted)} != ${String(accepted + refused)}`;
  console.log(
    `| ${label} | ${String(group.composed)} | ${String(attempted)} | ${String(accepted)} | ${String(refused)} ${JSON.stringify(refusalsByCode(group))}${mismatch} | ${String(group.checked)} / ${String(group.checkedWithNewPair)} / ${String(group.checkedWithNewFatalIssue)} | ${(group.seconds ?? 0).toFixed(0)} |`,
  );
}
