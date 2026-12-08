// Aggregates <outDir>/<slice>-<depth>[-c<ceiling>].over-tall.json into one table per ceiling and depth, summing the
// slices of each shape. Usage: node aggregate-over-tall.mjs <outDir>
// Reads every ceiling it finds in the directory (the files name theirs), unlike the other aggregators, which read the
// one `CEILING_MM` names: a table per ceiling is the point of this one.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { argv } from "node:process";
import { DEFAULT_CEILING_MM } from "./ceiling.mjs";
import { EXAMPLE_LIMIT, VOID_RULES } from "./over-tall-vocabulary.mjs";

/** @typedef {import("./over-tall-census.mjs").OverTallAccumulator} Acc */
/** @typedef {import("./over-tall-census.mjs").Largest} Largest */
/** @typedef {import("./spans.mjs").Tally} Tally */

const OVER_TALL_FILE = /^(.+)-(600|700)(?:-c(\d+))?\.over-tall\.json$/;
/** The columns of a table: every shape's slices summed, then the total. L right mirrors L left room for room, so the
 *  total leaves it out, as `aggregate-moves.mjs` does. */
const SHAPES = ["L-left", "L-right", "linear", "U"];
const TOTAL_COLUMN = "total";
const MIRRORED_SHAPE = "L-right";
const LABEL_WIDTH = 46;
const CELL_WIDTH = 12;
const EXAMPLES_PER_SHAPE = 4;

const outDirectory = argv[2];
if (outDirectory === undefined)
  throw new Error("usage: node aggregate-over-tall.mjs <outDir>");

const runs = readRuns(outDirectory);
for (const [runKey, byShape] of runs) printRun(runKey, byShape);

/**
 * @param {string} directory
 * @returns {Map<string, Map<string, Acc>>} `<ceiling> mm @<depth>` to each shape's accumulator, in key order
 */
function readRuns(directory) {
  /** @type {Map<string, Map<string, Acc>>} */
  const runsByKey = new Map();
  for (const file of readdirSync(directory).sort()) {
    const [, slice = "", depth = "", ceiling = String(DEFAULT_CEILING_MM)] =
      OVER_TALL_FILE.exec(file) ?? [];
    if (slice === "") continue;
    /** @type {Acc} */
    const acc = JSON.parse(readFileSync(join(directory, file), "utf8"));
    const runKey = `ceiling ${ceiling} mm, depth ${depth} mm`;
    const byShape = runsByKey.get(runKey) ?? new Map();
    const shape = slice.startsWith("U") ? "U" : slice;
    byShape.set(shape, mergeInto(byShape.get(shape), acc));
    runsByKey.set(runKey, byShape);
  }
  if (runsByKey.size === 0)
    throw new Error(`aggregate-over-tall: no *.over-tall.json in ${directory}`);
  return new Map(
    [...runsByKey].sort(([left], [right]) => compareRuns(left, right)),
  );
}

/**
 * @param {string} left
 * @param {string} right
 * @returns {number} the lower ceiling first, then the lower depth
 */
function compareRuns(left, right) {
  const [leftCeiling = 0, leftDepth = 0] =
    left.match(/\d+/g)?.map(Number) ?? [];
  const [rightCeiling = 0, rightDepth = 0] =
    right.match(/\d+/g)?.map(Number) ?? [];
  return leftCeiling - rightCeiling || leftDepth - rightDepth;
}

/**
 * Adds `acc` to `into`: numbers sum, a `{max, room}` keeps the larger, example lists concatenate up to the limit,
 * tallies and other records add key by key.
 * @template T
 * @param {T | undefined} into
 * @param {T} acc
 * @returns {T}
 */
function mergeInto(into, acc) {
  return /** @type {T} */ (mergeValues(into, acc));
}

/**
 * @param {unknown} into
 * @param {unknown} acc
 * @returns {unknown}
 */
function mergeValues(into, acc) {
  if (typeof acc === "number") return Number(into ?? 0) + acc;
  if (Array.isArray(acc))
    return [...(Array.isArray(into) ? into : []), ...acc].slice(
      0,
      EXAMPLE_LIMIT,
    );
  if (typeof acc !== "object" || acc === null) return acc;
  if (isLargest(acc))
    return isLargest(into) && into.max >= acc.max ? into : acc;
  const merged = { ...(isRecord(into) ? into : {}) };
  for (const [key, value] of Object.entries(acc))
    merged[key] = mergeValues(merged[key], value);
  return merged;
}

/**
 * @param {unknown} value
 * @returns {value is Largest}
 */
function isLargest(value) {
  return (
    isRecord(value) &&
    typeof value["max"] === "number" &&
    typeof value["room"] === "string"
  );
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * @param {string} runKey
 * @param {Map<string, Acc>} byShape
 */
function printRun(runKey, byShape) {
  const columns = SHAPES.filter((shape) => byShape.has(shape));
  const accs = columns.map((shape) => /** @type {Acc} */ (byShape.get(shape)));
  const total = accs
    .filter((_, index) => columns[index] !== MIRRORED_SHAPE)
    .reduce(mergeAccumulators, undefined);
  const table = {
    columns: [...columns, TOTAL_COLUMN],
    accs: total === undefined ? accs : [...accs, total],
  };
  console.log(
    `\n=== ${runKey} (total leaves out ${MIRRORED_SHAPE}, the mirror of L-left) ===`,
  );
  printRooms(table);
  printFullHeightBodies(table);
  printVoids(table);
  printLargeU(table);
  printExamples(table);
}

/**
 * @param {Acc | undefined} into
 * @param {Acc} acc
 * @returns {Acc}
 */
function mergeAccumulators(into, acc) {
  return mergeInto(into, acc);
}

/** @typedef {{ columns: string[], accs: Acc[] }} Table */

/** @param {Table} table */
function printRooms(table) {
  section("rooms");
  row("rooms", table, (acc) => acc.rooms);
  row("composed", table, (acc) => acc.composed);
  row("refused", table, (acc) => acc.refused);
  row("thrown", table, (acc) => acc.thrown);
  largestRow("most placements in one room", table, (acc) => acc.maxPlacements);
}

/** @param {Table} table */
function printFullHeightBodies(table) {
  section("full-height bodies (band column), all walls");
  row("bodies", table, (acc) => acc.fullHeightBodies);
  row(
    "with nothing over them",
    table,
    (acc) => acc.fullHeightBodiesWithNothingOver,
  );
  for (const buildId of keysOf(table, (acc) => acc.fullHeightByBuildId)) {
    row(`  ${buildId}`, table, (acc) => acc.fullHeightByBuildId[buildId] ?? 0);
    row(
      `    with nothing over`,
      table,
      (acc) => acc.fullHeightWithNothingOverByBuildId[buildId] ?? 0,
    );
  }
  section("what stands over a full-height body (one line per body over)");
  for (const over of keysOf(table, (acc) => acc.standsOver))
    row(`  ${over}`, table, (acc) => acc.standsOver[over] ?? 0);
}

/** @param {Table} table */
function printVoids(table) {
  section(
    "wall-level and top-level voids of 200 mm or more, by rule (first that holds)",
  );
  row("voids", table, (acc) => acc.voids);
  for (const rule of VOID_RULES) {
    const countOf = (/** @type {Acc} */ acc) =>
      acc.voidsByRule[rule]?.count ?? 0;
    row(`  ${rule}`, table, countOf);
    for (const under of keysOf(
      table,
      (acc) => acc.voidsByRule[rule]?.byUnder ?? {},
    ))
      row(
        `    under ${under}`,
        table,
        (acc) => acc.voidsByRule[rule]?.byUnder[under] ?? 0,
      );
  }
}

/** @param {Table} table */
function printLargeU(table) {
  section("wall A of a large U (isBackWallBaseOnly)");
  row("large U rooms composed", table, (acc) => acc.largeUComposed);
  row(
    "with a full-height body on wall A",
    table,
    (acc) => acc.largeUWithFullHeightOnWallA,
  );
  row(
    "full-height bodies on wall A",
    table,
    (acc) => acc.largeUWallAFullHeightBodies,
  );
  largestRow(
    "most on wall A in one room",
    table,
    (acc) => acc.largeUWallAMostFullHeightBodies,
  );
  for (const buildId of keysOf(
    table,
    (acc) => acc.largeUWallAFullHeightByBuildId,
  ))
    row(
      `  ${buildId}`,
      table,
      (acc) => acc.largeUWallAFullHeightByBuildId[buildId] ?? 0,
    );
}

/**
 * A few examples a class from each shape, so the U's are not crowded out by the L's.
 * @param {Table} table
 */
function printExamples(table) {
  console.log("\nexamples: room, wall@along (mm), width, y0, h, under");
  for (const rule of VOID_RULES)
    printList(`void, ${rule}`, table, (acc) => acc.voidsByRule[rule]?.examples);
  printList(
    "full-height body with nothing over it",
    table,
    (acc) => acc.nothingOverExamples,
  );
  printList(
    "full-height body on wall A of a large U",
    table,
    (acc) => acc.largeUWallAExamples,
  );
}

/**
 * @param {string} title
 * @param {Table} table
 * @param {(acc: Acc) => readonly string[] | undefined} read
 */
function printList(title, table, read) {
  console.log(`  ${title}:`);
  let hasAny = false;
  for (const [index, acc] of table.accs.entries()) {
    if (table.columns[index] === TOTAL_COLUMN) continue;
    for (const example of (read(acc) ?? []).slice(0, EXAMPLES_PER_SHAPE)) {
      console.log(`    [${table.columns[index] ?? ""}] ${example}`);
      hasAny = true;
    }
  }
  if (!hasAny) console.log("    none");
}

/** @param {string} title */
function section(title) {
  console.log(`\n${title}`);
  console.log(`${"".padEnd(LABEL_WIDTH)}${SHAPES_HEADER()}`);
}

/** @returns {string} */
function SHAPES_HEADER() {
  return [...SHAPES, TOTAL_COLUMN]
    .map((name) => name.padStart(CELL_WIDTH))
    .join("");
}

/**
 * @param {string} label
 * @param {Table} table
 * @param {(acc: Acc) => number} read
 */
function row(label, table, read) {
  console.log(
    `${label.padEnd(LABEL_WIDTH)}${cells(table, (acc) => String(read(acc)))}`,
  );
}

/**
 * @param {string} label
 * @param {Table} table
 * @param {(acc: Acc) => Largest} read
 */
function largestRow(label, table, read) {
  console.log(
    `${label.padEnd(LABEL_WIDTH)}${cells(table, (acc) => String(read(acc).max))}`,
  );
  for (const [index, acc] of table.accs.entries()) {
    if (read(acc).max > 0)
      console.log(
        `  ${(table.columns[index] ?? "").padEnd(LABEL_WIDTH - 2)}${read(acc).room}`,
      );
  }
}

/**
 * A cell for every shape column in `SHAPES` order; a shape that was not run shows a dash.
 * @param {Table} table
 * @param {(acc: Acc) => string} read
 * @returns {string}
 */
function cells(table, read) {
  return [...SHAPES, TOTAL_COLUMN]
    .map((name) => {
      const acc = table.accs[table.columns.indexOf(name)];
      return (acc === undefined ? "-" : read(acc)).padStart(CELL_WIDTH);
    })
    .join("");
}

/**
 * The union of a tally's keys over the table's columns, ordered by the last column's counts, largest first.
 * @param {Table} table
 * @param {(acc: Acc) => Tally} read
 * @returns {string[]}
 */
function keysOf(table, read) {
  /** @type {Tally} */
  const sum = {};
  for (const acc of table.accs)
    for (const key of Object.keys(read(acc))) sum[key] ??= 0;
  for (const acc of table.accs.slice(-1))
    for (const [key, count] of Object.entries(read(acc))) sum[key] = count;
  return Object.keys(sum).sort(
    (left, right) =>
      (sum[right] ?? 0) - (sum[left] ?? 0) || (left < right ? -1 : 1),
  );
}
