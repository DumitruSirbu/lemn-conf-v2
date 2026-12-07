// What one growth attempt looks like in the verdict file, built from `setWidth`'s result. Pure: no I/O.
import { createHash } from "node:crypto";
import {
  fatalDesignValidationIssues,
  validateDesignForCatalog,
} from "../../src/validate-design.ts";
import { reconcileSuccessfulCommandResult } from "../../src/commands/reconcile-command-result.ts";
import { derivePlacementRecords } from "../../src/void-engine.ts";
import { overlappingFramePairs } from "./frame-overlap.mjs";

/** @typedef {import("../../src/design.js").Design} Design */
/** @typedef {import("../../src/void-engine.js").PlacementRecord} PlacementRecord */
/** @typedef {import("../../src/void-engine.js").BodyCatalog} BodyCatalog */
/** @typedef {import("./extinde.mjs").DesignView} DesignView */

/**
 * @typedef {object} AttemptVerdict
 * @property {string} room the room key
 * @property {number} depth the cabinet depth, mm
 * @property {string} id the placement the growth targets
 * @property {string} label the target's `buildId`
 * @property {"+50" | "extinde"} src which sweep asked for this width; a width both ask for is two lines
 * @property {number} from the column's current width, mm
 * @property {number} to the width asked for, mm
 * @property {string} verdict `accepted` or `refused:<code>`
 * @property {string} [sides] a refusal's per-side answers, `right=absent,left=absent`
 * @property {string} [detail] a refusal's code and params, hashed, so a changed detail shows
 * @property {string} [fundedKey] the empty column that funded an accepted growth
 * @property {"left" | "right"} [fundedSide] the side that column was on
 * @property {readonly (readonly [string, number, number])[]} [moved] `[placement id, width mm, along-wall centre mm]` of every placement the growth moved or resized
 * @property {number} [pairsAdded] same-wall frame pairs overlapping in the result that did not in the start
 * @property {number} [fatalAdded] refusal-severity validator issues in the result absent from the start
 * @property {string} [designSha] the result design, hashed, so a redirect differs from an identical accept
 */

const ALONG_ROUND_MM = 10;

/** @type {WeakMap<DesignView, Set<string>>} */
const fatalIssuesAtStart = new WeakMap();

/**
 * @param {string} text
 * @returns {string} twelve hex characters
 */
function shortSha(text) {
  return createHash("sha256").update(text).digest("hex").slice(0, 12);
}

/**
 * @param {number} value
 * @returns {number}
 */
function roundedMm(value) {
  return Math.round(value * ALONG_ROUND_MM) / ALONG_ROUND_MM;
}

/**
 * @param {PlacementRecord} record
 * @returns {number} the frame's centre along its wall, mm
 */
function alongMmOf(record) {
  return (record.wall === "A" ? record.frame.x : record.frame.z) * 1000;
}

/**
 * @param {DesignView} view
 * @param {Design} design
 * @returns {string[]} `code path` of every refusal-severity issue
 */
function fatalIssueKeys(view, design) {
  return fatalDesignValidationIssues(
    validateDesignForCatalog(design, view.catalog),
  ).map((issue) => `${issue.code} ${issue.path}`);
}

/**
 * @param {DesignView} view
 * @returns {Set<string>}
 */
function fatalIssuesIn(view) {
  let issues = fatalIssuesAtStart.get(view);
  if (issues === undefined) {
    issues = new Set(fatalIssueKeys(view, view.design));
    fatalIssuesAtStart.set(view, issues);
  }
  return issues;
}

/**
 * The design the editor would save after the command: the raw result, reconciled as every holder of one owes (ADR
 * 0090 Amendment B). The raw result's frozen extents are mid-way, and validating them reports issues the editor never
 * stores.
 * @param {DesignView} view
 * @param {import("../../src/commands/command-result.js").CommandSuccess} result
 * @returns {Design}
 */
function savedDesignOf(view, result) {
  return reconcileSuccessfulCommandResult({
    result,
    catalog: view.catalog,
    previousRecordedColumns: view.recorded,
  }).design;
}

/**
 * How many refusal-severity validator issues a command's result carries that its start did not, on the design the
 * editor would save.
 * @param {DesignView} view
 * @param {import("../../src/commands/command-result.js").CommandSuccess} result
 * @returns {number}
 */
export function newFatalIssueCount(view, result) {
  const atStart = fatalIssuesIn(view);
  return fatalIssueKeys(view, savedDesignOf(view, result)).filter(
    (issue) => !atStart.has(issue),
  ).length;
}

/**
 * The placements a growth moved or resized, by their result widths and centres.
 * @param {readonly PlacementRecord[]} before
 * @param {readonly PlacementRecord[]} after
 * @returns {[string, number, number][]}
 */
function movedPlacements(before, after) {
  const startById = new Map(before.map((record) => [record.id, record]));
  /** @type {[string, number, number][]} */
  const moved = [];
  for (const record of after) {
    const start = startById.get(record.id);
    const widthMm = roundedMm(record.frame.w * 1000);
    const alongMm = roundedMm(alongMmOf(record));
    const hasMoved =
      start === undefined ||
      roundedMm(start.frame.w * 1000) !== widthMm ||
      roundedMm(alongMmOf(start)) !== alongMm;
    if (hasMoved) moved.push([record.id, widthMm, alongMm]);
  }
  return moved;
}

/**
 * Which side the funding column was on: the run's low edge stays put when it grew toward higher along-wall coordinates.
 * @param {PlacementRecord} target
 * @param {PlacementRecord | undefined} resultTarget
 * @returns {"left" | "right"}
 */
function fundedSideOf(target, resultTarget) {
  const startLowMm = alongMmOf(target) - (target.frame.w * 1000) / 2;
  const resultLowMm = resultTarget
    ? alongMmOf(resultTarget) - (resultTarget.frame.w * 1000) / 2
    : startLowMm;
  return Math.abs(resultLowMm - startLowMm) < 0.5 ? "right" : "left";
}

/**
 * @param {{ params: unknown }} reason
 * @returns {string} `right=absent,left=absent`, or empty where the refusal carries no per-side scan
 */
function sidesOf(reason) {
  const { sides } =
    /** @type {{ sides?: { side: string, reason: string }[] }} */ (
      reason.params
    );
  return (sides ?? [])
    .map((entry) => `${entry.side}=${entry.reason}`)
    .join(",");
}

/**
 * @typedef {object} AttemptInput
 * @property {DesignView} view
 * @property {PlacementRecord} record the growth's target
 * @property {number} fromMm the column's current width
 * @property {number} widthMm the width asked for
 * @property {"+50" | "extinde"} src
 * @property {{ roomKey: string, depthMm: number }} context
 * @property {ReturnType<typeof import("../../src/commands/set-width.ts").setWidth>} result
 * @property {ReadonlySet<string>} pairsBefore
 */

/**
 * @param {import("../../src/commands/command-result.js").CommandSuccess} result
 * @returns {string} the empty column a resize spent, or empty for an effect that names none
 */
function fundingKeyOf(result) {
  return result.effect.type === "body_resized"
    ? result.effect.emptyColumnKey
    : "";
}

/**
 * @param {AttemptInput} input
 * @returns {AttemptVerdict}
 */
export function verdictOf(input) {
  const { record, fromMm, widthMm, src, context, result } = input;
  const head = {
    room: context.roomKey,
    depth: context.depthMm,
    id: record.id,
    label: record.buildId,
    src,
    from: fromMm,
    to: widthMm,
  };
  if (!result.ok) {
    return {
      ...head,
      verdict: `refused:${result.reason.code}`,
      sides: sidesOf(result.reason),
      detail: shortSha(JSON.stringify(result.reason)),
    };
  }
  return { ...head, ...acceptedParts(input, result) };
}

/**
 * @param {AttemptInput} input
 * @param {import("../../src/commands/command-result.js").CommandSuccess} result
 */
function acceptedParts(input, result) {
  const { view, record, pairsBefore } = input;
  const after = derivePlacementRecords(result.design, view.catalog);
  return {
    verdict: "accepted",
    fundedKey: fundingKeyOf(result),
    fundedSide: fundedSideOf(
      record,
      after.find((candidate) => candidate.id === record.id),
    ),
    moved: movedPlacements(view.records, after),
    pairsAdded: [...overlappingFramePairs(after)].filter(
      (pair) => !pairsBefore.has(pair),
    ).length,
    fatalAdded: newFatalIssueCount(view, result),
    designSha: shortSha(JSON.stringify(result.design)),
  };
}
