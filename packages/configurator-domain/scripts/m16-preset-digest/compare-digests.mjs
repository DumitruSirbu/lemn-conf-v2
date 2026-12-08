// Compares two preset digests: what W1b's QA reads (AC-P2, AC-P4, AC-P5). Plain node, no `.ts` import.
//
//   fixtures    the presets themselves: each carries a hash of its own design, so a changed fixture is not
//               mistaken for a changed adaptation;
//   offers      per room, the presets offered before and not after (or the reverse), and any change of offer order;
//   kept        for every (preset, room) offered in both, the placements present before and missing or moved after:
//               AC-P2 is "none";
//   changes     isUnchanged, removed, added and droppedCornerPieceCount that differ (AC-P5 is "none");
//   added       placements present after and not before. Listed apart and never a failure: W1b's tops are expected here.
//
// A placement is compared on its row [wall, alongMm, y0Mm, buildId, widthMm, heightMm, seatDepthMm]. The six fields
// AC-P2 names are matched first as a multiset; a leftover that differs only in the seat depth is reported as that;
// leftovers on the same wall, build id and width are paired as "moved"; the rest are missing (before) or added (after).
import { canonicalJson } from "./canonical-json.mjs";
import { changesOf, reasonLabel } from "./digest-file.mjs";

const SEAT = 6;

/**
 * @param {ReturnType<import("./digest-file.mjs").readDigest>} before
 * @param {ReturnType<import("./digest-file.mjs").readDigest>} after
 */
export function compareDigests(before, after) {
  const report = emptyReport();
  const afterRooms = new Map(after.rooms.map((room) => [room.key, room]));
  const beforeKeys = new Set(before.rooms.map(({ key }) => key));
  for (const room of before.rooms) {
    const counterpart = afterRooms.get(room.key);
    if (counterpart === undefined) report.roomsOnlyBefore.push(room.key);
    else compareRoom(room, counterpart, { before, after }, report);
  }
  for (const { key } of after.rooms)
    if (!beforeKeys.has(key)) report.roomsOnlyAfter.push(key);
  comparePresetLists(before, after, report);
  return report;
}

function emptyReport() {
  return {
    roomsOnlyBefore: [],
    roomsOnlyAfter: [],
    presetsOnlyBefore: [],
    presetsOnlyAfter: [],
    presetInputChanged: [],
    offersLost: [],
    offersGained: [],
    orderChanged: [],
    reasonChanged: [],
    changesDiffer: [],
    placementsMissing: [],
    placementsMoved: [],
    seatDepthChanged: [],
    placementsAdded: [],
    pairsCompared: 0,
    pairsWithIdenticalDesign: 0,
  };
}

function comparePresetLists(before, after, report) {
  const was = new Set(before.presets.map(({ name }) => name));
  const now = new Set(after.presets.map(({ name }) => name));
  report.presetsOnlyBefore = [...was].filter((name) => !now.has(name));
  report.presetsOnlyAfter = [...now].filter((name) => !was.has(name));
  const inputsNow = new Map(
    after.presets.map((preset) => [preset.name, preset.designSha256]),
  );
  for (const { name, designSha256 } of before.presets) {
    const input = inputsNow.get(name);
    if (input !== undefined && input !== designSha256)
      report.presetInputChanged.push({
        name,
        before: designSha256,
        after: input,
      });
  }
}

function compareRoom(room, counterpart, digests, report) {
  const names = new Set([
    ...Object.keys(room.results),
    ...Object.keys(counterpart.results),
  ]);
  for (const name of [...names].sort()) {
    comparePair(
      { key: room.key, name },
      [room.results[name], counterpart.results[name]],
      digests,
      report,
    );
  }
  if (room.offerOrder.join("\n") !== counterpart.offerOrder.join("\n")) {
    const sameSet =
      [...room.offerOrder].sort().join("\n") ===
      [...counterpart.offerOrder].sort().join("\n");
    if (sameSet)
      report.orderChanged.push({
        room: room.key,
        before: room.offerOrder,
        after: counterpart.offerOrder,
      });
  }
}

function comparePair(at, [was, now], digests, report) {
  const wasOffered = was?.offered === true;
  const isOffered = now?.offered === true;
  if (wasOffered && !isOffered)
    report.offersLost.push({
      ...at,
      now: now === undefined ? "no longer matched" : reasonLabel(now.reason),
    });
  else if (!wasOffered && isOffered)
    report.offersGained.push({
      ...at,
      was: was === undefined ? "not matched" : reasonLabel(was.reason),
    });
  else if (!wasOffered && !isOffered) noteReasonChange(at, was, now, report);
  else comparePlacementsAndChanges(at, [was, now], digests, report);
}

function noteReasonChange(at, was, now, report) {
  const reasonWas = was === undefined ? "not matched" : reasonLabel(was.reason);
  const reasonNow = now === undefined ? "not matched" : reasonLabel(now.reason);
  if (reasonWas !== reasonNow)
    report.reasonChanged.push({ ...at, was: reasonWas, now: reasonNow });
}

function comparePlacementsAndChanges(at, [was, now], digests, report) {
  report.pairsCompared += 1;
  if (canonicalJson(changesOf(was)) !== canonicalJson(changesOf(now))) {
    report.changesDiffer.push({
      ...at,
      before: changesOf(was),
      after: changesOf(now),
    });
  }
  if (was.design === now.design) {
    report.pairsWithIdenticalDesign += 1;
    return;
  }
  const rows = [
    digests.before.designs[was.design],
    digests.after.designs[now.design],
  ];
  const diff = diffPlacements(rows[0].placements, rows[1].placements);
  const tag = (row) => ({ ...at, row });
  report.placementsMissing.push(...diff.missing.map(tag));
  report.placementsMoved.push(
    ...diff.moved.map(([from, to]) => ({ ...at, from, to })),
  );
  report.seatDepthChanged.push(
    ...diff.seatChanged.map(([from, to]) => ({ ...at, from, to })),
  );
  report.placementsAdded.push(...diff.added.map(tag));
  if (rows[0].cabinetDepthMm !== rows[1].cabinetDepthMm) {
    report.changesDiffer.push({
      ...at,
      before: { cabinetDepthMm: rows[0].cabinetDepthMm },
      after: { cabinetDepthMm: rows[1].cabinetDepthMm },
    });
  }
}

/**
 * @param {unknown[][]} before placement rows
 * @param {unknown[][]} after placement rows
 */
export function diffPlacements(before, after) {
  const leftBefore = [...before];
  const leftAfter = [...after];
  takeMatches(leftBefore, leftAfter, (row) => canonicalJson(row));
  const seatChanged = pairOff(leftBefore, leftAfter, (row) =>
    canonicalJson(row.slice(0, SEAT)),
  );
  const moved = pairOff(
    leftBefore,
    leftAfter,
    (row) => `${String(row[0])}|${String(row[3])}|${String(row[4])}`,
  );
  return { missing: leftBefore, added: leftAfter, seatChanged, moved };
}

/** Removes from both lists every row that has an equal on the other side (a multiset match). */
function takeMatches(left, right, keyOf) {
  pairOff(left, right, keyOf);
}

/** Pairs rows of the two lists with equal keys, in order, removes them from both, and returns the pairs. */
function pairOff(left, right, keyOf) {
  const pairs = [];
  const byKey = new Map();
  for (const row of right) {
    const key = keyOf(row);
    byKey.set(key, [...(byKey.get(key) ?? []), row]);
  }
  for (let index = left.length - 1; index >= 0; index -= 1) {
    const candidates = byKey.get(keyOf(left[index]));
    const match = candidates?.shift();
    if (match === undefined) continue;
    pairs.unshift([left[index], match]);
    left.splice(index, 1);
    right.splice(right.indexOf(match), 1);
  }
  return pairs;
}

/** What makes `compare` fail: everything but the added placements and the informational reason changes. */
export function failures(report) {
  return [
    "roomsOnlyBefore",
    "roomsOnlyAfter",
    "presetsOnlyBefore",
    "presetsOnlyAfter",
    "presetInputChanged",
    "offersLost",
    "offersGained",
    "orderChanged",
    "changesDiffer",
    "placementsMissing",
    "placementsMoved",
    "seatDepthChanged",
  ].filter((category) => report[category].length > 0);
}
