// Compares two absorb runs (`CENSUS_MODE=absorb`), one before and one after the generation run-end absorb, room by
// room (plan §9, "Generation run-end absorb"). Plain node, no vitest.
//   node compare-absorb.mjs <base> <after>    each an absorb-<slice>-<depth>.jsonl file, or a census output directory
//                                             holding them (the same set of files in both)
// Checks, per room:
//  - a room with no bare `0 < r < F` end at the base has the same digest entry after;
//  - where an extendable body with headroom stood between a bare end and the nearest counted body or corner, the end is
//    gone, the nearest such body widened by exactly r, each body between it and the free end moved outward by exactly
//    r, and no other body moved;
//  - the run's last body then ends exactly at the run's end, and no wall's run (slide reserve included) changed;
//  - no room that composed at the base is refused or throws after, and the refused count does not rise.
// Where nothing could absorb, the wall must be unchanged. Exits 1 on any violation.
import { createReadStream, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { argv, exit } from "node:process";
import { createInterface } from "node:readline";

/** @typedef {import("./absorb-census.mjs").AbsorbRow} AbsorbRow */
/** @typedef {import("./absorb-census.mjs").AbsorbEnd} AbsorbEnd */
/** @typedef {import("./spans.mjs").Tally} Tally */
/** @typedef {readonly [string, string, string, number, number, number, number]} BaseRow */
/** @typedef {{ kind: string, detail: string }} Violation */

const EXAMPLE_LIMIT = 10;
const ABSORB_FILE = /^absorb-.+\.jsonl$/;

const KINDS = {
  digestChanged: "digest changed where no bare end stood at the base",
  endRemains: "bare end remains where an extendable body stood",
  notNearest: "absorbed by a body other than the nearest extendable one",
  wrongWidth: "the absorbing body did not widen by exactly r",
  interveningNotMoved:
    "a body between the absorbing one and the free end did not move outward by exactly r",
  otherMoved: "another body moved or changed width",
  wallChangedWithNothingToAbsorb: "a wall changed where nothing could absorb",
  notFlush: "the run's last body does not end at the run's end",
  runChanged: "a wall's free run changed",
  bodiesDiffer: "the set of planned bodies changed",
  nowRefused: "a room that composed at the base is now refused or throws",
};

/**
 * @typedef {object} Totals
 * @property {number} rooms
 * @property {number} bothComposed
 * @property {Record<"base" | "after", Record<string, number>>} statuses
 * @property {Tally} baseEndsByAvailability
 * @property {Tally} baseEndsByCause
 * @property {Tally} afterEndsByCause
 * @property {Record<string, Tally>} generatorLogByGroup what the generation log says it did with each end, by shape and depth
 * @property {Tally} causeCrossTab `<this harness's cause> | <the generator's cause>` for each bare end after
 * @property {Tally} possiblyGrownByFridgeAbsorb absorbs into a base the fridge-end absorb may have grown, by shape and depth
 * @property {number} absorbedEnds ends that were absorbed with every check passing
 * @property {Record<string, { count: number, examples: string[] }>} violations
 */

/** @returns {Totals} */
function emptyTotals() {
  return {
    rooms: 0,
    bothComposed: 0,
    statuses: { base: {}, after: {} },
    baseEndsByAvailability: {},
    baseEndsByCause: {},
    afterEndsByCause: {},
    generatorLogByGroup: {},
    causeCrossTab: {},
    possiblyGrownByFridgeAbsorb: {},
    absorbedEnds: 0,
    violations: Object.fromEntries(
      Object.values(KINDS).map((kind) => [kind, { count: 0, examples: [] }]),
    ),
  };
}

/**
 * @param {string} path
 * @returns {AsyncIterator<AbsorbRow>}
 */
function rowsOf(path) {
  const lines = createInterface({ input: createReadStream(path) });
  return (async function* parsed() {
    for await (const line of lines) yield JSON.parse(line);
  })();
}

/**
 * @param {Tally} counts
 * @param {string} key
 */
function count(counts, key) {
  counts[key] = (counts[key] ?? 0) + 1;
}

/**
 * @param {Totals} totals
 * @param {AbsorbRow} base
 * @param {string} kind
 * @param {string} detail
 */
function violate(totals, base, kind, detail) {
  const entry = totals.violations[kind];
  if (entry === undefined) throw new Error(`unknown violation kind ${kind}`);
  entry.count += 1;
  if (entry.examples.length < EXAMPLE_LIMIT) {
    entry.examples.push(`${base.room} @${String(base.depth)}: ${detail}`);
  }
}

/**
 * @param {AbsorbRow} row
 * @returns {string} the shape and depth the row's room belongs to
 */
function groupOf(row) {
  const shape = row.room.split(" ")[0] ?? "";
  return `${shape === "L" ? "L-left" : shape} @${String(row.depth)}`;
}

/**
 * Tallies what the generation log recorded for each bare end, beside this harness's own cause for it.
 * @param {Totals} totals
 * @param {AbsorbRow} base
 * @param {AbsorbRow} after
 */
function tallyGeneratorLog(totals, base, after) {
  const group = groupOf(after);
  const counts = (totals.generatorLogByGroup[group] ??= {});
  for (const entry of after.generatorAbsorbs ?? []) {
    if (entry.status === "absorbed") {
      count(counts, "absorbed");
      if (mayHaveBeenGrownByTheFridgeAbsorb(base, entry)) {
        count(totals.possiblyGrownByFridgeAbsorb, group);
      }
      continue;
    }
    count(counts, `bare ${entry.cause ?? "?"}`);
    const own = (after.ends ?? []).find((end) => end.wall === entry.wall);
    count(
      totals.causeCrossTab,
      `${own?.cause ?? "(no end recorded)"} | ${entry.cause ?? "?"}`,
    );
  }
}

/**
 * A heuristic upper bound on absorbs into a base the fridge-end absorb had already grown: the base stands directly
 * inboard of the fridge, and its width before this absorb is a multiple of 50 above 600. The harness cannot see
 * whether the fridge actually moved, so this over-counts rather than under-counts.
 * @param {AbsorbRow} base the room before the absorb
 * @param {import("./absorb-census.mjs").GeneratorAbsorb} entry
 * @returns {boolean}
 */
function mayHaveBeenGrownByTheFridgeAbsorb(base, entry) {
  const bases = base.bases ?? [];
  const absorber = bases.find((candidate) => candidate[0] === entry.absorbedBy);
  if (absorber === undefined) return false;
  const [, , wall, widthMm, , endMm] = absorber;
  const hasFridgeOutboard = bases.some(
    (other) =>
      other[2] === wall && other[4] === endMm && other[1].startsWith("fridge"),
  );
  return hasFridgeOutboard && widthMm > 600 && widthMm % 50 === 0;
}

/**
 * @param {AbsorbRow} row
 * @returns {Map<string, BaseRow>}
 */
function basesById(row) {
  return new Map((row.bases ?? []).map((base) => [base[0], base]));
}

/** @param {BaseRow} left @param {BaseRow} right @returns {boolean} */
function isSameBase(left, right) {
  return left.every((value, index) => Object.is(value, right[index]));
}

/**
 * Judges one room present in both runs.
 * @param {Totals} totals
 * @param {AbsorbRow} base
 * @param {AbsorbRow} after
 */
function compareComposedRoom(totals, base, after) {
  totals.bothComposed += 1;
  for (const end of base.ends ?? []) {
    count(totals.baseEndsByAvailability, end.availability);
    count(totals.baseEndsByCause, end.cause);
  }
  for (const end of after.ends ?? []) count(totals.afterEndsByCause, end.cause);
  tallyGeneratorLog(totals, base, after);
  const report = (/** @type {string} */ kind, /** @type {string} */ detail) =>
    violate(totals, base, kind, detail);
  if (JSON.stringify(base.runs) !== JSON.stringify(after.runs)) {
    report(
      KINDS.runChanged,
      `${JSON.stringify(base.runs)} -> ${JSON.stringify(after.runs)}`,
    );
  }
  if ((base.ends ?? []).length === 0) {
    if (base.digest !== after.digest)
      report(KINDS.digestChanged, "digest entries differ");
    return;
  }
  const before = basesById(base);
  const afterBases = basesById(after);
  if (
    before.size !== afterBases.size ||
    [...before.keys()].some((id) => !afterBases.has(id))
  ) {
    report(
      KINDS.bodiesDiffer,
      `${String(before.size)} planned bodies, ${String(afterBases.size)} after`,
    );
    return;
  }
  compareWalls(totals, { base, after, before, afterBases, report });
}

/**
 * @typedef {object} RoomPair
 * @property {AbsorbRow} base
 * @property {AbsorbRow} after
 * @property {Map<string, BaseRow>} before
 * @property {Map<string, BaseRow>} afterBases
 * @property {(kind: string, detail: string) => void} report
 */

/**
 * @param {Totals} totals
 * @param {RoomPair} pair
 */
function compareWalls(totals, pair) {
  const walls = new Set((pair.base.bases ?? []).map((base) => base[2]));
  for (const wall of walls) {
    const end = (pair.base.ends ?? []).find(
      (candidate) => candidate.wall === wall,
    );
    if (end?.candidateId === undefined) {
      checkUnchanged(pair, wall);
    } else if (isAbsorbedCorrectly(pair, wall, end)) {
      totals.absorbedEnds += 1;
    }
  }
}

/**
 * @param {RoomPair} pair
 * @param {string} wall
 */
function checkUnchanged(pair, wall) {
  const changed = [...pair.before.values()].filter(
    (base) =>
      base[2] === wall &&
      !isSameBase(base, pair.afterBases.get(base[0]) ?? base),
  );
  if (changed.length > 0) {
    pair.report(
      KINDS.wallChangedWithNothingToAbsorb,
      `wall ${wall}: ${changed.map((base) => base[0]).join(", ")}`,
    );
  }
}

/**
 * @param {RoomPair} pair
 * @param {string} wall
 * @param {AbsorbEnd} end an end with an extendable body standing on its run
 * @returns {boolean} whether the end was absorbed exactly as the plan says
 */
function isAbsorbedCorrectly(pair, wall, end) {
  const { before, afterBases, report } = pair;
  const r = end.r;
  const candidateIndex = end.bodies.findIndex(
    (body) => body.id === end.candidateId,
  );
  const absorbing = end.bodies[candidateIndex];
  const between = end.bodies.slice(0, candidateIndex);
  if (absorbing === undefined) return false;
  let isCorrect = true;
  const fail = (/** @type {string} */ kind, /** @type {string} */ detail) => {
    report(kind, `wall ${wall}: ${detail}`);
    isCorrect = false;
  };
  if ((pair.after.ends ?? []).some((candidate) => candidate.wall === wall)) {
    fail(
      KINDS.endRemains,
      `r=${String(r)}, nearest extendable body ${absorbing.id}`,
    );
    return false; // nothing was absorbed, so how it was absorbed has no answer
  }
  const widened = (/** @type {string} */ id) => {
    const was = before.get(id);
    const now = afterBases.get(id);
    return was !== undefined && now !== undefined ? now[3] - was[3] : 0;
  };
  if (widened(absorbing.id) !== r) {
    const widenedElsewhere = [...before.keys()].find(
      (id) => before.get(id)?.[2] === wall && widened(id) === r,
    );
    if (widenedElsewhere === undefined) {
      fail(
        KINDS.wrongWidth,
        `${absorbing.id} widened by ${String(widened(absorbing.id))}, r=${String(r)}`,
      );
    } else {
      fail(
        KINDS.notNearest,
        `${widenedElsewhere} widened, nearest extendable is ${absorbing.id}`,
      );
    }
  } else {
    checkBuiltWidth(before, afterBases, absorbing.id, r, fail);
  }
  checkEveryoneElse({
    pair,
    wall,
    r,
    absorbingId: absorbing.id,
    betweenIds: between.map((body) => body.id),
    fail,
  });
  checkFlush(pair, wall, fail);
  return isCorrect;
}

/**
 * @param {Map<string, BaseRow>} before
 * @param {Map<string, BaseRow>} afterBases
 * @param {string} id
 * @param {number} r
 * @param {(kind: string, detail: string) => void} fail
 */
function checkBuiltWidth(before, afterBases, id, r, fail) {
  const was = before.get(id)?.[6];
  const now = afterBases.get(id)?.[6];
  if (was === undefined || now === undefined || now - was !== r) {
    fail(
      KINDS.wrongWidth,
      `${id} built width ${String(was)} -> ${String(now)}, r=${String(r)}`,
    );
  }
}

/**
 * @param {object} input
 * @param {RoomPair} input.pair
 * @param {string} input.wall
 * @param {number} input.r
 * @param {string} input.absorbingId
 * @param {string[]} input.betweenIds bodies between the absorbing one and the free end
 * @param {(kind: string, detail: string) => void} input.fail
 */
function checkEveryoneElse({ pair, wall, r, absorbingId, betweenIds, fail }) {
  for (const [id, was] of pair.before) {
    const now = pair.afterBases.get(id);
    if (now === undefined || id === absorbingId) continue;
    const isBetween = betweenIds.includes(id);
    if (isBetween) {
      const isMovedOutward =
        now[3] === was[3] && now[4] === was[4] + r && now[5] === was[5] + r;
      if (!isMovedOutward)
        fail(
          KINDS.interveningNotMoved,
          `${id}: [${String(was[4])}, ${String(was[5])}] -> [${String(now[4])}, ${String(now[5])}]`,
        );
    } else if (was[2] === wall && !isSameBase(was, now)) {
      fail(
        KINDS.otherMoved,
        `${id}: ${JSON.stringify(was)} -> ${JSON.stringify(now)}`,
      );
    }
  }
}

/**
 * @param {RoomPair} pair
 * @param {string} wall
 * @param {(kind: string, detail: string) => void} fail
 */
function checkFlush(pair, wall, fail) {
  const run = pair.after.runs?.[wall];
  const lastEnd = Math.max(
    ...[...pair.afterBases.values()]
      .filter((base) => base[2] === wall)
      .map((base) => base[5]),
  );
  if (run !== undefined && lastEnd !== run[1]) {
    fail(
      KINDS.notFlush,
      `last body ends at ${String(lastEnd)}, run ends at ${String(run[1])}`,
    );
  }
}

/**
 * @param {Totals} totals
 * @param {AbsorbRow} base
 * @param {AbsorbRow} after
 */
function addPair(totals, base, after) {
  totals.rooms += 1;
  count(totals.statuses.base, base.status);
  count(totals.statuses.after, after.status);
  if (base.status === "composed" && after.status === "composed") {
    compareComposedRoom(totals, base, after);
  } else if (base.status === "composed") {
    violate(totals, base, KINDS.nowRefused, after.status);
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
        `${basePath} and ${afterPath} hold different numbers of rooms`,
      );
    }
    if (
      base.value.room !== after.value.room ||
      base.value.depth !== after.value.depth
    ) {
      throw new Error(
        `rooms do not line up: ${base.value.room} against ${after.value.room}`,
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
    .filter((name) => ABSORB_FILE.test(name))
    .sort();
  const afterNames = readdirSync(after)
    .filter((name) => ABSORB_FILE.test(name))
    .sort();
  if (names.length === 0) throw new Error(`no absorb-*.jsonl in ${base}`);
  if (names.join() !== afterNames.join()) {
    throw new Error(`${base} and ${after} do not hold the same absorb files`);
  }
  return names.map((name) => [join(base, name), join(after, name)]);
}

/** @param {Totals} totals */
function printGeneratorLog(totals) {
  console.log("generation log (log.runEndAbsorbs), by shape and depth:");
  for (const [group, counts] of Object.entries(
    totals.generatorLogByGroup,
  ).sort()) {
    console.log(`  ${group}: ${JSON.stringify(counts)}`);
  }
  console.log(
    `  this harness's cause | the generator's cause, for bare ends after: ${JSON.stringify(totals.causeCrossTab)}`,
  );
  console.log(
    `  absorbs into a base the fridge-end absorb may have grown (heuristic upper bound), by shape and depth: ${JSON.stringify(totals.possiblyGrownByFridgeAbsorb)}`,
  );
}

/**
 * @param {Totals} totals
 * @returns {boolean} whether there is no violation and the refused count did not rise
 */
function report(totals) {
  const { base, after } = totals.statuses;
  const notComposed = (/** @type {Record<string, number>} */ statuses) =>
    (statuses["refused"] ?? 0) + (statuses["thrown"] ?? 0);
  console.log(
    `compared ${String(totals.rooms)} rooms (${String(totals.bothComposed)} composed in both); refused or thrown: base ${String(notComposed(base))}, after ${String(notComposed(after))}`,
  );
  console.log(
    `base statuses ${JSON.stringify(base)}, after ${JSON.stringify(after)}`,
  );
  const baseEnds = Object.values(totals.baseEndsByAvailability).reduce(
    (sum, n) => sum + n,
    0,
  );
  console.log(`base bare ends 0<r<F: ${String(baseEnds)}`);
  console.log(
    `  by whether an extendable body was available: ${JSON.stringify(totals.baseEndsByAvailability)}`,
  );
  console.log(`  by cause: ${JSON.stringify(totals.baseEndsByCause)}`);
  const afterEnds = Object.values(totals.afterEndsByCause).reduce(
    (sum, n) => sum + n,
    0,
  );
  console.log(
    `after bare ends 0<r<F: ${String(afterEnds)}; by cause: ${JSON.stringify(totals.afterEndsByCause)}`,
  );
  printGeneratorLog(totals);
  console.log(
    `ends absorbed with every check passing: ${String(totals.absorbedEnds)}`,
  );
  let isClean = true;
  for (const [kind, entry] of Object.entries(totals.violations)) {
    if (entry.count > 0) isClean = false;
    console.log(
      `${kind}: ${String(entry.count)}${entry.count > 0 ? "  <-- VIOLATION" : ""}`,
    );
    for (const example of entry.examples) console.log(`    ${example}`);
  }
  const hasMoreRefused = notComposed(after) > notComposed(base);
  if (hasMoreRefused)
    console.log("refused or thrown rooms ROSE  <-- VIOLATION");
  return isClean && !hasMoreRefused;
}

const [basePath, afterPath] = argv.slice(2);
if (basePath === undefined || afterPath === undefined) {
  throw new Error("usage: node compare-absorb.mjs <base> <after>");
}
const totals = emptyTotals();
for (const [baseFile, afterFile] of filePairs(basePath, afterPath)) {
  await compareFiles(baseFile, afterFile, totals);
}
exit(report(totals) ? 0 : 1);
