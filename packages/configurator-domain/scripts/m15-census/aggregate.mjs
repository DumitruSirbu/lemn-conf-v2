// Aggregates <outDir>/<slice>-<depth>.json into the M15 census tables. Usage: node aggregate.mjs <outDir>
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { argv } from "node:process";
import { ceilingSuffix } from "./ceiling.mjs";

/** @typedef {import("./census-acc.mjs").CensusAccumulator} Acc */
/** @typedef {import("./spans.mjs").Tally} Tally */

// Only this run's ceiling (`CEILING_MM`): another ceiling's files end `-c2900.json` and are not read.
const SLICE_FILE = new RegExp(`^(.+)-(600|700)${ceilingSuffix()}\\.json$`);
const EXAMPLE_LIMIT = 8;
const SHAPE_ORDER = [
  "L-left @600",
  "L-left @700",
  "L-right @600",
  "L-right @700",
  "linear @600",
  "linear @700",
  "U @600",
  "U @700",
];
const MOVE_CLASSES = [
  "wall end",
  "corner",
  "empty column",
  "occupied and aligned",
  "blocked by overlap",
  "self structural (corner)",
  "hole (unmapped gap)",
];

const outDirectory = argv[2];
if (outDirectory === undefined)
  throw new Error("usage: node aggregate.mjs <outDir>");

const { groups, lFingerprints } = readGroups(outDirectory);
const keys = SHAPE_ORDER.filter((key) => groups.has(key));
const totalExcludingRight = totalOf(
  keys.filter((key) => !key.startsWith("L-right")),
);

printGrid();
printFingerprints();
printMoveTable();
printColumnAlignment();
printExtinde();
printExtindeUnderside();
printWidthGrowth();
printRunEndRemainders();

/**
 * @param {string} directory
 * @returns {{ groups: Map<string, Acc>, lFingerprints: Record<string, Record<string, string>> }}
 */
function readGroups(directory) {
  /** @type {Map<string, Acc>} */
  const merged = new Map();
  /** @type {Record<string, Record<string, string>>} */
  const fingerprints = {};
  for (const file of readdirSync(directory).filter((name) =>
    SLICE_FILE.test(name),
  )) {
    const [, slice = "", depth = ""] = SLICE_FILE.exec(file) ?? [];
    /** @type {Acc} */
    const acc = JSON.parse(readFileSync(join(directory, file), "utf8"));
    if (slice.startsWith("L-"))
      fingerprints[`${slice}-${depth}`] = acc.fingerprints;
    const key = `${slice.startsWith("U") ? "U" : slice} @${depth}`;
    merged.set(key, mergeInto(merged.get(key), acc));
  }
  return { groups: merged, lFingerprints: fingerprints };
}

/**
 * Adds `acc` to `into`: numbers sum, string lists concatenate up to the example limit, tallies add per key.
 * @param {Acc | undefined} into
 * @param {Acc} acc
 * @returns {Acc}
 */
function mergeInto(into, acc) {
  if (into === undefined) return { ...structuredCopy(acc), fingerprints: {} };
  /** @type {Record<string, unknown>} */
  const target = into;
  for (const [name, addition] of Object.entries(acc)) {
    if (name !== "fingerprints") target[name] = merged(target[name], addition);
  }
  return into;
}

/**
 * @param {unknown} existing
 * @param {unknown} addition
 * @returns {unknown}
 */
function merged(existing, addition) {
  if (typeof addition === "number") {
    return (typeof existing === "number" ? existing : 0) + addition;
  }
  if (Array.isArray(addition)) {
    const earlier = Array.isArray(existing) ? existing : [];
    return [...earlier, ...addition].slice(0, EXAMPLE_LIMIT);
  }
  if (addition !== null && typeof addition === "object") {
    return addedTallies(existing, /** @type {Tally} */ (addition));
  }
  return existing ?? addition;
}

/**
 * @param {unknown} existing
 * @param {Tally} counts
 * @returns {Tally}
 */
function addedTallies(existing, counts) {
  /** @type {Tally} */
  const sum =
    existing !== null && typeof existing === "object" ? { ...existing } : {};
  for (const [key, count] of Object.entries(counts))
    sum[key] = (sum[key] ?? 0) + count;
  return sum;
}

/**
 * @param {Acc} acc
 * @returns {Acc}
 */
function structuredCopy(acc) {
  return JSON.parse(JSON.stringify(acc));
}

/**
 * @param {string[]} groupKeys
 * @returns {Acc}
 */
function totalOf(groupKeys) {
  /** @type {Acc | undefined} */
  let total;
  for (const key of groupKeys) {
    const group = groups.get(key);
    if (group !== undefined) total = mergeInto(total, group);
  }
  if (total === undefined) throw new Error("aggregate: no slice files found");
  return total;
}

/**
 * @param {number} count
 * @param {number} whole
 * @returns {string}
 */
function percent(count, whole) {
  return whole === 0 ? "-" : `${((100 * count) / whole).toFixed(1)}%`;
}

/**
 * @param {Tally} counts
 * @returns {number}
 */
function sumOf(counts) {
  return Object.values(counts).reduce((sum, count) => sum + count, 0);
}

/** @param {string} key @returns {Acc} */
function groupAt(key) {
  const group = groups.get(key);
  if (group === undefined) throw new Error(`aggregate: no group ${key}`);
  return group;
}

function printGrid() {
  console.log("## Grid");
  for (const key of keys) {
    const group = groupAt(key);
    console.log(
      `${key}: rooms ${String(group.rooms)}, composed ${String(group.composed)}, refused ${String(group.refused)}, thrown ${String(group.thrown)}, placements ${String(group.placements)}, ${(group.seconds ?? 0).toFixed(0)} s (summed over slices)`,
    );
  }
}

function printFingerprints() {
  console.log("\n## L left vs right: placement fingerprints per room");
  for (const depth of ["600", "700"]) {
    const left = lFingerprints[`L-left-${depth}`] ?? {};
    const right = lFingerprints[`L-right-${depth}`] ?? {};
    const rooms = Object.keys(left);
    const same = rooms.filter((room) => right[room] === left[room]).length;
    console.log(
      `@${depth}: ${String(same)} of ${String(rooms.length)} composed rooms identical (right has ${String(Object.keys(right).length)})`,
    );
  }
}

function printMoveTable() {
  console.log(
    "\n## 1. Move neighbour class (placement x direction; % of placement-directions)",
  );
  console.log(`| shape @depth | n | ${MOVE_CLASSES.join(" | ")} |`);
  console.log(`|---|---|${MOVE_CLASSES.map(() => "---").join("|")}|`);
  for (const key of keys) printMoveRow(key, groupAt(key));
  printMoveRow("TOTAL excl. L-right", totalExcludingRight);
  const total = totalOf(keys);
  const unlisted = Object.keys(total.moveClass).filter(
    (cls) => !MOVE_CLASSES.includes(cls),
  );
  if (unlisted.length > 0) console.log("unlisted classes:", unlisted);
  console.log(
    "\nPer direction (total excl. L-right):",
    JSON.stringify(totalExcludingRight.moveClassByDir),
  );
  console.log(
    "Blocked sub-reasons (total excl. L-right):",
    JSON.stringify(totalExcludingRight.blockedSub),
  );
  console.log(
    "Overlap test true but masked by a corner class (total excl. L-right):",
    JSON.stringify(totalExcludingRight.overlapMaskedByCorner),
  );
  for (const key of keys) {
    const group = groupAt(key);
    if (Object.keys(group.overlapMaskedByCorner).length > 0)
      console.log(`  ${key}: ${JSON.stringify(group.overlapMaskedByCorner)}`);
  }
  console.log("Blocked examples:", totalExcludingRight.blockedExamples);
  console.log("Hole examples:", totalExcludingRight.holeExamples);
}

/**
 * @param {string} label
 * @param {Acc} group
 */
function printMoveRow(label, group) {
  const directions = group.placements * 2;
  const classified = sumOf(group.moveClass);
  if (classified !== directions)
    console.log(
      `!! ${label}: classes sum ${String(classified)} != ${String(directions)}`,
    );
  const cells = MOVE_CLASSES.map(
    (cls) =>
      `${String(group.moveClass[cls] ?? 0)} (${percent(group.moveClass[cls] ?? 0, directions)})`,
  );
  console.log(`| ${label} | ${String(directions)} | ${cells.join(" | ")} |`);
}

function printColumnAlignment() {
  console.log(
    "\n## 2. Occupied columns whose non-hood members do not share one along-wall extent, per wall",
  );
  console.log("| shape @depth | A | B | C | hood-only differences (A/B/C) |");
  console.log("|---|---|---|---|---|");
  for (const key of keys) {
    const group = groupAt(key);
    const cell = (/** @type {string} */ wall) =>
      group.occupiedColumns[wall]
        ? `${String(group.misalignedColumns[wall] ?? 0)} / ${String(group.occupiedColumns[wall])}`
        : "-";
    const hood = ["A", "B", "C"]
      .map((wall) => String(group.hoodOnlyMisaligned[wall] ?? 0))
      .join("/");
    console.log(
      `| ${key} | ${cell("A")} | ${cell("B")} | ${cell("C")} | ${hood} |`,
    );
  }
  console.log("Misaligned examples:", totalExcludingRight.misalignedExamples);
  console.log(
    "Coordinate mismatches (frame along vs alongMm):",
    JSON.stringify(totalExcludingRight.coordinateMismatch),
  );
  console.log(
    "Recorded/published map size differs in rooms:",
    totalExcludingRight.recordedPublishedSizeDiffers,
  );
}

function printExtinde() {
  console.log("\n## 3. Extinde");
  console.log(
    "| shape @depth | placements | touching an empty column | >=1 offer | offers: added mm distribution | capped at ceiling | stepped down by setWidth |",
  );
  console.log("|---|---|---|---|---|---|---|");
  for (const key of [...keys, "TOTAL excl. L-right"]) {
    const group = key.startsWith("TOTAL") ? totalExcludingRight : groupAt(key);
    const touching = sumOf(group.touchingGapByBuildId);
    const distribution = Object.entries(group.addedMm)
      .sort((left, right) => Number(left[0]) - Number(right[0]))
      .map(([mm, count]) => `+${mm}: ${String(count)}`)
      .join(", ");
    console.log(
      `| ${key} | ${String(group.placements)} | ${String(touching)} | ${String(group.withOffer)} (${percent(group.withOffer, group.placements)}) | ${distribution || "-"} | ${String(group.cappedOffers)} | ${String(group.steppedDownOffers)} |`,
    );
  }
  console.log(
    "Offers per placement (total excl. L-right):",
    JSON.stringify(totalExcludingRight.offerCount),
  );
  console.log(
    "Offers with gaps on both sides (fund-side caveat):",
    totalExcludingRight.offersWithGapsBothSides,
  );
  console.log(
    "Offer by buildId:",
    JSON.stringify(totalExcludingRight.offerByBuildId),
  );
  console.log(
    "Touching a gap, by buildId:",
    JSON.stringify(totalExcludingRight.touchingGapByBuildId),
  );
  console.log(
    "Touching a gap but no offer (buildId | reason):",
    JSON.stringify(totalExcludingRight.touchingGapNoStep),
  );
  console.log("Gate by buildId (columnWidthChoices discriminator):");
  for (const [key, count] of Object.entries(
    totalExcludingRight.extindeGateByBuildId,
  ).sort())
    console.log(`  ${key}: ${String(count)}`);
}

function printExtindeUnderside() {
  console.log(
    "\n## 4. Extinde offers: the funded gap column's regions, and what stands under the grown strip (M15 §13, addition 1)",
  );
  for (const key of [...keys, "TOTAL excl. L-right"]) {
    const group = key.startsWith("TOTAL") ? totalExcludingRight : groupAt(key);
    console.log(`${key}: ${String(sumOf(group.extindeGapRegions))} offers`);
    console.log(
      `  gap regions (mm): ${JSON.stringify(group.extindeGapRegions)}`,
    );
    console.log(
      `  body band | gap reach | base frame under strip | same-band frame under strip: ${JSON.stringify(group.extindeUnderStrip)}`,
    );
  }
  console.log(
    "Offers of +200 mm or more whose gap reaches the floor (examples):",
    totalExcludingRight.floorGapExamples,
  );
}

function printWidthGrowth() {
  console.log(
    "\n## 5. G-Q5: accepted +50 mm setWidth growths that leave two frames overlapping (M15 §13, addition 2)",
  );
  console.log(
    "| shape @depth | placements | +50 not offered | attempted | refused | accepted | accepted and overlapping |",
  );
  console.log("|---|---|---|---|---|---|---|");
  for (const key of [...keys, "TOTAL excl. L-right"]) {
    const group = key.startsWith("TOTAL") ? totalExcludingRight : groupAt(key);
    console.log(
      `| ${key} | ${String(group.placements)} | ${String(group.growthNotOffered)} | ${String(group.growthAttempted)} | ${String(group.growthRefused)} | ${String(group.growthAccepted)} | ${String(group.growthOverlapping)} |`,
    );
  }
  console.log(
    "Refusals by code (total excl. L-right):",
    JSON.stringify(totalExcludingRight.growthRefusedByCode),
  );
  console.log(
    "Overlapping growths by body (total excl. L-right):",
    JSON.stringify(totalExcludingRight.growthOverlappingByLabel),
  );
  console.log(
    "Overlapping frame pairs in the generated designs before any growth:",
    totalExcludingRight.pairsOverlappingBeforeAnyGrowth,
  );
  console.log(
    "Witnesses (room, depth, label, width: pairs created):",
    totalExcludingRight.growthOverlapExamples,
  );
}

function printRunEndRemainders() {
  console.log(
    "\n## 6. Bare run-end remainders 0 < r < 200 mm, by cause (M15 §13, addition 3)",
  );
  for (const key of [...keys, "TOTAL excl. L-right"]) {
    const group = key.startsWith("TOTAL") ? totalExcludingRight : groupAt(key);
    const byCause = sumOf(group.bareRemainderByCause);
    const flag =
      byCause === group.bareRemainders
        ? ""
        : `  !! causes sum ${String(byCause)}`;
    console.log(
      `${key}: ${String(group.bareRemainders)} bare ends in ${String(group.composed)} composed rooms${flag}`,
    );
    console.log(`  by cause: ${JSON.stringify(group.bareRemainderByCause)}`);
    console.log(
      `  by end body: ${JSON.stringify(group.bareRemainderByEndBody)}`,
    );
    console.log(
      `  by wall: ${JSON.stringify(group.bareRemainderByWall)}; by width (mm): ${JSON.stringify(group.bareRemainderMm)}`,
    );
  }
  const total = totalExcludingRight;
  console.log("Fill floor F (mm) seen:", JSON.stringify(total.fillFloorSeen));
  console.log(
    "Remainders >= F left bare in a composed plan (expected 0):",
    total.remainderAtOrAboveFloor,
  );
  console.log(
    "Bare ends of 0 < r < 200 with no matching empty column in the built design (expected 0):",
    total.remainderNotInBuiltDesign,
  );
  console.log("Examples:", total.bareRemainderExamples);
}
