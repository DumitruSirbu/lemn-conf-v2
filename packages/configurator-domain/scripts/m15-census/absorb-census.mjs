// What a run-end absorb check needs measured before and after a change to generation: per room and depth, the room's
// digest entry, every planned base with its extent, every wall-run end with a bare remainder `0 < r < F` (with the
// bodies from the free end to the nearest counted body or corner, and whether each is extendable by ADR 0191 d5's
// catalogue discriminator), and what the generator's own log says it did with each end. One JSON line per room, in
// grid order, so a run before and a run after line up row by row (`compare-absorb.mjs`).
import { columnWidthChoices } from "../../src/commands/set-width.ts";
import { countedBodyIdsOf } from "../../src/generation/free-end-fill.ts";
import {
  linearShellFloorRuns,
  lShellFloorRuns,
  uShellFloorRuns,
} from "../../src/generation/shell-design.ts";
import { generate } from "./census-lib.mjs";
import { viewOf } from "./census-room.mjs";
import { digestEntryOf } from "./digest.mjs";
import { roomKey } from "./grid.mjs";
import { yieldEvery } from "./harness-context.mjs";
import { bareEndsOf, fillFloorOf } from "./run-end-remainders.mjs";

/** @typedef {import("./grid.mjs").RoomInput} RoomInput */
/** @typedef {import("./extinde.mjs").DesignView} DesignView */
/** @typedef {import("./jsonl-writer.mjs").JsonlWriter} JsonlWriter */
/** @typedef {import("./run-end-remainders.mjs").BareEnd} BareEnd */
/** @typedef {import("../../src/generation/generate-kitchen.js").GenerationLog} GenerationLog */
/** @typedef {import("../../src/generation/run-layout.js").UPlannedGenerationBase} PlannedBase */
/** @typedef {import("../../src/void-engine.js").PlacementRecord} PlacementRecord */

/**
 * One planned body at a wall-run end, as the absorb would judge it.
 * @typedef {object} EndBody
 * @property {string} id
 * @property {string} buildId
 * @property {number} widthMm planned
 * @property {number} startMm planned, along the wall
 * @property {number} endMm
 * @property {boolean} extendable resizable and stepped, by `columnWidthChoices` (ADR 0191 d5)
 * @property {number} headroomMm the widest width its column accepts, less its current width
 * @property {boolean} acceptsRemainder the width plus the remainder is inside the column's ranges
 * @property {string} [whyNot] what makes it not extendable
 */

/**
 * @typedef {object} AbsorbEnd
 * @property {string} wall
 * @property {number} r the bare remainder, mm
 * @property {string} cause `run-end-remainders.mjs`'s cause
 * @property {string} availability whether an extendable body with headroom stood between the free end and the nearest counted body or corner
 * @property {string} [candidateId] the nearest such body to the free end
 * @property {EndBody[]} bodies from the free end inward, up to but not including the nearest counted body
 * @property {string} stoppedBy the counted body's id, or `corner`
 */

/**
 * @typedef {object} AbsorbRow
 * @property {string} room
 * @property {number} depth
 * @property {"composed" | "refused" | "thrown"} status
 * @property {string} digest the entry digest mode writes for this room
 * @property {Record<string, readonly [number, number]>} [runs] each wall's free run, plan along-wall mm
 * @property {Record<string, number>} [remainderMm] the plan's remainder per wall
 * @property {readonly (readonly [string, string, string, number, number, number, number])[]} [bases] `[id, buildId, wall, planned width, start, end, built width]`
 * @property {AbsorbEnd[]} [ends]
 * @property {GeneratorAbsorb[]} [generatorAbsorbs] what the generation log says it did with each bare end; empty
 *   where the generator keeps no such record
 */

/**
 * One entry of `log.runEndAbsorbs`, as the generator recorded it.
 * @typedef {object} GeneratorAbsorb
 * @property {string} wall
 * @property {number} r
 * @property {"absorbed" | "bare"} status
 * @property {string} [absorbedBy] the planned body that widened
 * @property {readonly string[]} [movedOutward]
 * @property {string} [cause] why a bare end stayed bare, in the generator's own words
 */

export const AVAILABILITY = {
  absorbable: "an extendable body with headroom stands on the run",
  atCeiling: "every extendable body is at its ceiling for r",
  noneExtendable: "no extendable body on the run",
  blockedByCounted: "blocked by a counted body",
  noBody: "no body on the wall",
};

/**
 * @param {Iterable<RoomInput>} rooms
 * @param {number} depthMm
 * @param {JsonlWriter} writer
 * @returns {Promise<void>}
 */
export async function runAbsorbSlice(rooms, depthMm, writer) {
  let roomsDone = 0;
  for (const room of rooms) {
    writer.write(absorbRowOf(room, depthMm));
    roomsDone += 1;
    await yieldEvery(roomsDone);
  }
}

/**
 * @param {RoomInput} room
 * @param {number} depthMm
 * @returns {AbsorbRow}
 */
function absorbRowOf(room, depthMm) {
  const generated = generate(room, depthMm);
  const head = {
    room: roomKey(room),
    depth: depthMm,
    digest: digestEntryOf(generated),
  };
  if ("thrown" in generated) return { ...head, status: "thrown" };
  if (!generated.ok) return { ...head, status: "refused" };
  const view = viewOf(generated.design);
  const { log } = generated;
  return {
    ...head,
    status: "composed",
    runs: floorRunsOf(room, depthMm),
    remainderMm: { ...log.plan.remainderMm },
    bases: basesOf(log, view),
    ends: endsOf(log, view),
    generatorAbsorbs: generatorAbsorbsOf(log),
  };
}

/**
 * @param {GenerationLog} log
 * @returns {GeneratorAbsorb[]}
 */
function generatorAbsorbsOf(log) {
  return (log.runEndAbsorbs ?? []).map((entry) =>
    entry.status === "absorbed"
      ? {
          wall: entry.wall,
          r: entry.remainderMm,
          status: "absorbed",
          absorbedBy: entry.absorbedBy,
          movedOutward: entry.movedOutward,
        }
      : {
          wall: entry.wall,
          r: entry.remainderMm,
          status: "bare",
          cause: entry.cause,
        },
  );
}

/**
 * Every wall's free run, as the plan is composed against it (`planComposition`).
 * @param {RoomInput} room
 * @param {number} depthMm
 * @returns {Record<string, readonly [number, number]>}
 */
function floorRunsOf(room, depthMm) {
  const runs =
    room.shape === "U"
      ? uShellFloorRuns(room, depthMm)
      : room.shape === "linear"
        ? { A: linearShellFloorRuns(room) }
        : lShellFloorRuns(room, depthMm);
  return Object.fromEntries(
    Object.entries(runs).map(([wall, run]) => [wall, [run.startMm, run.endMm]]),
  );
}

/**
 * The built placement of each planned base, by the log's own step ids.
 * @param {GenerationLog} log
 * @param {DesignView} view
 * @returns {Map<string, PlacementRecord>}
 */
function builtRecordsByBaseId(log, view) {
  const recordsById = new Map(
    view.records.map((record) => [record.id, record]),
  );
  /** @type {Map<string, PlacementRecord>} */
  const built = new Map();
  for (const step of log.steps) {
    if (step.status !== "placed") continue;
    const record = recordsById.get(step.placementId);
    if (record !== undefined) built.set(step.id, record);
  }
  return built;
}

/**
 * @param {GenerationLog} log
 * @param {DesignView} view
 * @returns {NonNullable<AbsorbRow["bases"]>}
 */
function basesOf(log, view) {
  const built = builtRecordsByBaseId(log, view);
  return log.plan.bases.map((base) => [
    base.id,
    base.buildId,
    base.wall,
    base.widthMm,
    base.startMm,
    base.endMm,
    Math.round(built.get(base.id)?.widthMm ?? Number.NaN),
  ]);
}

/**
 * @param {GenerationLog} log
 * @param {DesignView} view
 * @returns {AbsorbEnd[]}
 */
function endsOf(log, view) {
  const fillFloorMm = fillFloorOf(view.catalog);
  const counted = countedBodyIdsOf(log.plan);
  const built = builtRecordsByBaseId(log, view);
  return bareEndsOf(log, { belowMm: fillFloorMm, fillFloorMm }).map((end) =>
    absorbEndOf(end, counted, built, view),
  );
}

/**
 * @param {BareEnd} end
 * @param {ReadonlySet<string>} counted
 * @param {ReadonlyMap<string, PlacementRecord>} built
 * @param {DesignView} view
 * @returns {AbsorbEnd}
 */
function absorbEndOf(end, counted, built, view) {
  const { bodies, stoppedBy } = bodiesFromTheFreeEnd(end, counted);
  const judged = bodies.map((base) =>
    endBodyOf(base, built.get(base.id), end.remainderMm, view),
  );
  const candidate = judged.find(
    (body) =>
      body.extendable &&
      body.acceptsRemainder &&
      body.headroomMm >= end.remainderMm,
  );
  return {
    wall: end.wall,
    r: end.remainderMm,
    cause: end.cause,
    availability: availabilityOf(end, judged, candidate !== undefined),
    ...(candidate === undefined ? {} : { candidateId: candidate.id }),
    bodies: judged,
    stoppedBy,
  };
}

/**
 * @param {BareEnd} end
 * @param {ReadonlySet<string>} counted
 * @returns {{ bodies: PlannedBase[], stoppedBy: string }}
 */
function bodiesFromTheFreeEnd(end, counted) {
  /** @type {PlannedBase[]} */
  const bodies = [];
  for (const base of [...end.basesLowToHigh].reverse()) {
    if (counted.has(base.id)) return { bodies, stoppedBy: base.id };
    bodies.push(base);
  }
  return { bodies, stoppedBy: "corner" };
}

/**
 * @param {BareEnd} end
 * @param {readonly EndBody[]} judged
 * @param {boolean} hasCandidate
 * @returns {string}
 */
function availabilityOf(end, judged, hasCandidate) {
  if (end.basesLowToHigh.length === 0) return AVAILABILITY.noBody;
  if (hasCandidate) return AVAILABILITY.absorbable;
  if (judged.length === 0) return AVAILABILITY.blockedByCounted;
  return judged.some((body) => body.extendable)
    ? AVAILABILITY.atCeiling
    : AVAILABILITY.noneExtendable;
}

/**
 * ADR 0191 d5's discriminator, read from the catalogue through the same call the editor's width section uses: the
 * body resizes, its width is stepped, and every member of its column accepts the new width.
 * @param {PlannedBase} base
 * @param {PlacementRecord | undefined} record the base as built, absent where it was not placed
 * @param {number} remainderMm
 * @param {DesignView} view
 * @returns {EndBody}
 */
function endBodyOf(base, record, remainderMm, view) {
  const body = {
    id: base.id,
    buildId: base.buildId,
    widthMm: base.widthMm,
    startMm: base.startMm,
    endMm: base.endMm,
  };
  const notExtendable = (/** @type {string} */ whyNot) => ({
    ...body,
    extendable: false,
    headroomMm: 0,
    acceptsRemainder: false,
    whyNot,
  });
  if (record === undefined) return notExtendable("not placed");
  const choices = columnWidthChoices({
    design: view.design,
    catalog: view.catalog,
    target: { kind: "placement", id: record.id },
  });
  if (choices === undefined) return notExtendable("no width section");
  if (choices.notResizable !== undefined) return notExtendable("not resizable");
  if (choices.widthRangesMm.every((range) => range.minMm === range.maxMm)) {
    return notExtendable("discrete");
  }
  const wantedMm = choices.currentWidthMm + remainderMm;
  const ceilingMm = Math.max(
    ...choices.widthRangesMm.map((range) => range.maxMm),
  );
  return {
    ...body,
    extendable: true,
    headroomMm: ceilingMm - choices.currentWidthMm,
    acceptsRemainder: choices.widthRangesMm.some(
      (range) => wantedMm >= range.minMm && wantedMm <= range.maxMm,
    ),
  };
}
