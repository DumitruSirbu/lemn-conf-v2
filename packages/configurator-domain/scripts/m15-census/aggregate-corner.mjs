// Aggregates <outDir>/<slice>-<depth>.corner.json into the corner census tables (M17 W0, plan §6 item 3 and §11).
// Usage: node aggregate-corner.mjs <outDir>
// One column per shape and depth (the U's six slices summed). L-right is checked against L-left, which it must mirror,
// and is not printed again. The `witness` slice holds the three rooms ADR 0195 names and the catalogue's reach.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { argv } from "node:process";
import { ceilingSuffix } from "./ceiling.mjs";
import { EXAMPLE_LIMIT, newCornerAccumulator } from "./corner-accumulator.mjs";

/** @typedef {import("./corner-accumulator.mjs").CornerAccumulator} CornerAccumulator */
/** @typedef {import("./spans.mjs").Tally} Tally */

const CORNER_FILE = new RegExp(
  `^(.+)-(600|700)${ceilingSuffix()}\\.corner\\.json$`,
);
const GROUP_ORDER = ["L-left @600", "L-left @700", "U @600", "U @700"];
const MAX_ROWS = 24;
/**
 * The tallies the matrices print, in order, with what each counts.
 * @type {readonly (readonly [string, string])[]}
 */
const MATRICES = [
  ["sides", "sides seen (a room's corner, from one wall)"],
  ["firstColumn", "the column nearest the assembly on the wall"],
  [
    "classes",
    "adjacency class of an occupied first column (flags joined by +)",
  ],
  ["verdicts", "today's moveColumn verdict toward the corner, per class"],
  [
    "separationMm",
    "distance from the occupied first column to the nearest corner piece",
  ],
  ["partner", "the first column past the other wall's assembly"],
  ["widths", "selected and partner widths"],
  ["widthDelta", "the width difference, by size"],
  ["alignment", "alignment of same-width pairs"],
  ["hood", "predicted hood outcome of same-width aligned pairs"],
  [
    "hoodWiderThanColumn",
    "same-width aligned pairs with a hood wider than its column",
  ],
  ["offered", "sides where a jump would be offered"],
  ["anomalies", "corners not on exactly two walls"],
];

const outDirectory = argv[2];
if (outDirectory === undefined)
  throw new Error("usage: node aggregate-corner.mjs <outDir>");

const groups = readGroups(outDirectory);
report();

/**
 * @param {string} directory
 * @returns {Map<string, CornerAccumulator>}
 */
function readGroups(directory) {
  /** @type {Map<string, CornerAccumulator>} */
  const merged = new Map();
  for (const file of readdirSync(directory).filter((name) =>
    CORNER_FILE.test(name),
  )) {
    const [, slice = "", depth = ""] = CORNER_FILE.exec(file) ?? [];
    /** @type {CornerAccumulator} */
    const acc = JSON.parse(readFileSync(join(directory, file), "utf8"));
    const key = `${slice.startsWith("U") ? "U" : slice} @${depth}`;
    merged.set(key, merge(merged.get(key), acc));
  }
  if (merged.size === 0)
    throw new Error(`aggregate-corner: no *.corner.json in ${directory}`);
  return merged;
}

/**
 * @param {CornerAccumulator | undefined} into
 * @param {CornerAccumulator} acc
 * @returns {CornerAccumulator}
 */
function merge(into, acc) {
  const base = into ?? newCornerAccumulator();
  /** @type {Record<string, unknown>} */
  const sum = { ...base };
  for (const [name] of MATRICES)
    sum[name] = addTallies(tallyOf(base, name), tallyOf(acc, name));
  for (const name of [
    "roomsWithCorner",
    "roomsSameWidth",
    "roomsOffered",
    "farEdge",
  ])
    sum[name] = addTallies(tallyOf(base, name), tallyOf(acc, name));
  sum["rooms"] = base.rooms + acc.rooms;
  sum["composed"] = base.composed + acc.composed;
  sum["seconds"] = (base.seconds ?? 0) + (acc.seconds ?? 0);
  sum["reachMm"] = maxOf(base.reachMm, acc.reachMm);
  sum["farEdgeRoom"] = { ...acc.farEdgeRoom, ...base.farEdgeRoom };
  sum["details"] = [...base.details, ...acc.details];
  sum["examples"] = mergeExamples(base.examples, acc.examples);
  if (acc.catalogueReach !== undefined)
    sum["catalogueReach"] = acc.catalogueReach;
  return /** @type {CornerAccumulator} */ (sum);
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
 * @param {Record<string, number>} left
 * @param {Record<string, number>} right
 * @returns {Record<string, number>}
 */
function maxOf(left, right) {
  const maxima = { ...left };
  for (const [key, value] of Object.entries(right))
    maxima[key] = Math.max(maxima[key] ?? 0, value);
  return maxima;
}

/**
 * @param {Record<string, string[]>} left
 * @param {Record<string, string[]>} right
 * @returns {Record<string, string[]>}
 */
function mergeExamples(left, right) {
  const merged = { ...left };
  for (const [tag, list] of Object.entries(right))
    merged[tag] = [...(merged[tag] ?? []), ...list].slice(0, EXAMPLE_LIMIT);
  return merged;
}

function report() {
  const columns = GROUP_ORDER.filter((key) => groups.has(key));
  printHeadline(columns);
  for (const [name, title] of MATRICES) printMatrix(name, title, columns);
  printFarEdges(columns);
  printReach();
  printMirror();
  printExamples(columns);
  printWitnesses();
}

/** @param {string[]} columns */
function printHeadline(columns) {
  console.log("## Rooms where a jump would be offered (OQ-3 a)");
  console.log(
    "A room counts once per corner. Same width: the selected column and the partner share a width, on either wall. Offered: same width, aligned on both walls, no predicted hood refusal, from at least one wall.",
  );
  console.log(
    "| group | corner | composed rooms | rooms with the corner | same width | offered |",
  );
  console.log("|---|---|---|---|---|---|");
  for (const key of columns) {
    const group = groups.get(key);
    if (group === undefined) continue;
    for (const corner of Object.keys(group.roomsWithCorner).sort()) {
      const rooms = group.roomsWithCorner[corner] ?? 0;
      console.log(
        `| ${key} | ${corner} | ${String(group.composed)} | ${String(rooms)} | ${share(group.roomsSameWidth[corner], rooms)} | ${share(group.roomsOffered[corner], rooms)} |`,
      );
    }
  }
}

/**
 * @param {number | undefined} count
 * @param {number} of
 * @returns {string}
 */
function share(count, of) {
  return `${String(count ?? 0)} (${(((count ?? 0) / of) * 100).toFixed(2)}%)`;
}

/**
 * @param {string} name
 * @param {string} title
 * @param {string[]} columns
 */
function printMatrix(name, title, columns) {
  const tallies = columns.map((key) => tallyOf(groups.get(key), name));
  const rowKeys = [
    ...new Set(tallies.flatMap((tally) => Object.keys(tally))),
  ].sort();
  console.log(`\n## ${name}: ${title}`);
  if (rowKeys.length === 0) {
    console.log("(none)");
    return;
  }
  console.log(`| key | ${columns.join(" | ")} |`);
  console.log(`|---|${columns.map(() => "---").join("|")}|`);
  const shown = name === "separationMm" ? byTotal(rowKeys, tallies) : rowKeys;
  for (const row of shown.slice(0, MAX_ROWS))
    console.log(
      `| ${row} | ${tallies.map((tally) => String(tally[row] ?? 0)).join(" | ")} |`,
    );
  if (shown.length > MAX_ROWS)
    console.log(`(${String(shown.length - MAX_ROWS)} more keys not shown)`);
  if (name === "separationMm") printSeparationSummary(columns, tallies);
}

/**
 * @param {CornerAccumulator | undefined} group
 * @param {string} name
 * @returns {Tally}
 */
function tallyOf(group, name) {
  return /** @type {Tally} */ (
    /** @type {Record<string, unknown>} */ (group ?? {})[name] ?? {}
  );
}

/**
 * @param {string[]} rowKeys
 * @param {Tally[]} tallies
 * @returns {string[]}
 */
function byTotal(rowKeys, tallies) {
  const total = (/** @type {string} */ key) =>
    tallies.reduce((sum, tally) => sum + (tally[key] ?? 0), 0);
  return [...rowKeys].sort((left, right) => total(right) - total(left));
}

/**
 * ADR 0195 d3's falsifier: an unrecorded separation of 200 mm or more beside a corner.
 * @param {string[]} columns
 * @param {Tally[]} tallies
 */
function printSeparationSummary(columns, tallies) {
  columns.forEach((column, index) => {
    const entries = Object.entries(tallies[index] ?? {}).map(
      ([key, count]) => ({
        mm: Number(key.split(" | ")[1]),
        count,
      }),
    );
    const finite = entries.filter(({ mm }) => Number.isFinite(mm));
    const atLeast200 = finite
      .filter(({ mm }) => mm >= 200)
      .reduce((sum, { count }) => sum + count, 0);
    const largest = Math.max(...finite.map(({ mm }) => mm));
    const noPiece = entries.length - finite.length;
    console.log(
      `${column}: separation of 200 mm or more: ${String(atLeast200)} sides; largest ${String(largest)} mm; (corner wall, distance) keys ${String(finite.length)}; sides with no piece on the near side ${String(noPiece)}`,
    );
  });
}

/** @param {string[]} columns */
function printFarEdges(columns) {
  console.log(
    "\n## farEdge: the assembly's far edge from the corner, mm (plan §6 item 4)",
  );
  console.log(
    "| group | corner wall | rooms | narrowest, approved rooms | room | narrowest, all composed rooms | room | widest |",
  );
  console.log("|---|---|---|---|---|---|---|---|");
  for (const key of columns) {
    const group = groups.get(key);
    if (group === undefined) continue;
    for (const where of cornerWalls(group.farEdge)) {
      const approved = valuesOf(group.farEdge, where, ["approved"]);
      const all = valuesOf(group.farEdge, where, ["approved", "outside"]);
      console.log(
        `| ${key} | ${where} | ${String(count(all))} | ${minOf(approved)} | ${roomOf(group, where, "approved", minOf(approved))} | ${minOf(all)} | ${roomOf(group, where, undefined, minOf(all))} | ${maxLabel(all)} |`,
      );
    }
  }
}

/**
 * @param {Tally} farEdge
 * @returns {string[]}
 */
function cornerWalls(farEdge) {
  return [
    ...new Set(Object.keys(farEdge).map((key) => key.split(" | ")[0] ?? "")),
  ].sort();
}

/**
 * @param {Tally} farEdge
 * @param {string} where
 * @param {string[]} approvals
 * @returns {Map<number, number>} far edge in mm to rooms
 */
function valuesOf(farEdge, where, approvals) {
  /** @type {Map<number, number>} */
  const values = new Map();
  for (const [key, rooms] of Object.entries(farEdge)) {
    const [at = "", approval = "", mm = ""] = key.split(" | ");
    if (at !== where || !approvals.includes(approval)) continue;
    values.set(Number(mm), (values.get(Number(mm)) ?? 0) + rooms);
  }
  return values;
}

/**
 * @param {Map<number, number>} values
 * @returns {number}
 */
function count(values) {
  return [...values.values()].reduce((sum, rooms) => sum + rooms, 0);
}

/**
 * @param {Map<number, number>} values
 * @returns {string}
 */
function minOf(values) {
  return values.size === 0 ? "-" : String(Math.min(...values.keys()));
}

/**
 * @param {Map<number, number>} values
 * @returns {string}
 */
function maxLabel(values) {
  return values.size === 0 ? "-" : String(Math.max(...values.keys()));
}

/**
 * @param {CornerAccumulator} group
 * @param {string} where
 * @param {string | undefined} approval
 * @param {string} mm
 * @returns {string} the first room that held that far edge
 */
function roomOf(group, where, approval, mm) {
  const keys = ["approved", "outside"]
    .filter((candidate) => approval === undefined || candidate === approval)
    .map((candidate) => `${where} | ${candidate} | ${mm}`);
  return (
    keys
      .map((key) => group.farEdgeRoom[key])
      .find((room) => room !== undefined) ?? "-"
  );
}

function printReach() {
  console.log(
    "\n## reach: the frame's far face from its wall, mm (plan §6 item 4, ADR 0195 d9)",
  );
  for (const depth of ["600", "700"]) {
    const rows = groups.get(`witness @${depth}`)?.catalogueReach ?? [];
    console.log(
      `\nCatalogue at depth ${depth}: declared frame reach, derived through derivePlacementRecords (no probe seat)`,
    );
    console.log("| buildId | kind | band | structural | reach mm |");
    console.log("|---|---|---|---|---|");
    const sorted = [...rows].sort(
      (left, right) =>
        Number(right["reachMm"] ?? 0) - Number(left["reachMm"] ?? 0),
    );
    for (const row of sorted)
      console.log(
        `| ${String(row["buildId"])} | ${String(row["kind"])} | ${String(row["band"])} | ${String(row["structural"] ?? "")} | ${String(row["reachMm"])} |`,
      );
    const observed = ["L-left", "U"].map(
      (shape) => groups.get(`${shape} @${depth}`)?.reachMm ?? {},
    );
    const merged = observed.reduce(maxOf, {});
    console.log(
      `\nLargest reach seen in generated rooms (L-left and U) at depth ${depth}, by buildId (seat depth as the probe measured it):`,
    );
    for (const [buildId, reach] of Object.entries(merged).sort(
      (a, b) => b[1] - a[1],
    ))
      console.log(`  ${buildId}: ${String(reach)}`);
  }
}

function printMirror() {
  console.log("\n## L-right against L-left (the domain mirrors them)");
  for (const depth of ["600", "700"]) {
    const left = groups.get(`L-left @${depth}`);
    const right = groups.get(`L-right @${depth}`);
    if (left === undefined || right === undefined) continue;
    const differing = [
      ...MATRICES.map(([name]) => name),
      "roomsSameWidth",
      "roomsOffered",
      "roomsWithCorner",
      "farEdge",
    ].filter(
      (name) =>
        JSON.stringify(sortedEntries(tallyOf(left, name))) !==
        JSON.stringify(sortedEntries(tallyOf(right, name))),
    );
    console.log(
      `depth ${depth}: ${differing.length === 0 ? "every tally identical" : `DIFFERS in ${differing.join(", ")}`}`,
    );
  }
}

/**
 * @param {Tally} tally
 * @returns {[string, number][]}
 */
function sortedEntries(tally) {
  return Object.entries(tally).sort(([left], [right]) =>
    left.localeCompare(right),
  );
}

/** @param {string[]} columns */
function printExamples(columns) {
  console.log("\n## Examples");
  for (const key of columns) {
    const group = groups.get(key);
    if (group === undefined) continue;
    for (const [tag, list] of Object.entries(group.examples))
      for (const example of list) console.log(`${key} | ${tag}: ${example}`);
  }
}

function printWitnesses() {
  console.log("\n## Witness rooms (ADR 0195 AC-J1)");
  for (const depth of ["600", "700"]) {
    for (const detail of groups.get(`witness @${depth}`)?.details ?? [])
      console.log(`@${depth} ${JSON.stringify(detail)}`);
  }
}
