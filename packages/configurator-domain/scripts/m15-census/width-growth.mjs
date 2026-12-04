// M15 plan §12 and §13, G-Q5: of the `setWidth` growths of +50 mm the command accepts, how many leave two placement frames
// overlapping in a shared band that did not overlap before. In `CENSUS_MODE=verdicts` every attempt, at +50 and at
// each *Extinde* candidate width, is also written to the per-attempt verdict file (plan §9, AC-C4).
import { columnWidthChoices, setWidth } from "../../src/commands/set-width.ts";
import { derivePlacementRecords } from "../../src/void-engine.ts";
import { verdictOf } from "./attempt-verdict.mjs";
import { overlappingFramePairs } from "./frame-overlap.mjs";
import { OCCURRED_AT, probeAt } from "./harness-context.mjs";
import { tally } from "./spans.mjs";
import { isRecordingVerdicts, writeVerdict } from "./verdict-sink.mjs";

/** @typedef {import("../../src/void-engine.js").PlacementRecord} PlacementRecord */
/** @typedef {import("./extinde.mjs").DesignView} DesignView */
/** @typedef {import("./census-acc.mjs").CensusAccumulator} CensusAccumulator */
/** @typedef {{ roomKey: string, depthMm: number }} RoomContext */

export const GROWTH_STEP_MM = 50;

/**
 * @param {DesignView} view
 * @param {PlacementRecord} record
 * @param {number} widthMm
 */
function attemptGrowth(view, record, widthMm) {
  return probeAt(view.depthMm).use((probe) =>
    setWidth({
      design: view.design,
      catalog: view.catalog,
      columns: view.recorded,
      probe,
      target: { kind: "placement", id: record.id },
      widthMm,
      occurredAt: OCCURRED_AT,
    }),
  );
}

/**
 * Tries `record`'s +50 mm growth where it is a legal width, and counts the overlap it creates.
 * @param {DesignView} view
 * @param {PlacementRecord} record
 * @param {Set<string>} pairsBefore
 * @param {CensusAccumulator} acc
 * @param {RoomContext} context
 */
export function measureWidthGrowth(view, record, pairsBefore, acc, context) {
  const choices = columnWidthChoices({
    design: view.design,
    catalog: view.catalog,
    target: { kind: "placement", id: record.id },
  });
  const fromMm = choices?.currentWidthMm ?? Number.NaN;
  const widthMm = fromMm + GROWTH_STEP_MM;
  if (!choices?.sizesMm.includes(widthMm)) {
    acc.growthNotOffered += 1;
    return;
  }
  acc.growthAttempted += 1;
  const result = attemptGrowth(view, record, widthMm);
  if (isRecordingVerdicts()) {
    writeVerdict(
      verdictOf({
        view,
        record,
        fromMm,
        widthMm,
        src: "+50",
        context,
        result,
        pairsBefore,
      }),
    );
  }
  if (!result.ok) {
    acc.growthRefused += 1;
    tally(acc.growthRefusedByCode, result.reason.code);
    return;
  }
  acc.growthAccepted += 1;
  const created = [
    ...overlappingFramePairs(
      derivePlacementRecords(result.design, view.catalog),
    ),
  ].filter((pair) => !pairsBefore.has(pair));
  if (created.length === 0) return;
  acc.growthOverlapping += 1;
  tally(acc.growthOverlappingByLabel, record.buildId);
  if (acc.growthOverlapExamples.length < 8) {
    acc.growthOverlapExamples.push(
      `${context.roomKey} @${String(context.depthMm)} ${record.buildId} ${record.id} ${String(fromMm)}->${String(widthMm)}: ${created.join(", ")}`,
    );
  }
}

/**
 * Writes a verdict for every width *Extinde* considers for `record`: all the column's chips that fit the gap, not only
 * the one offered, so the set of attempts does not depend on what `setWidth` accepts and two runs line up row by row.
 * A no-op unless the verdict file is open.
 * @param {DesignView} view
 * @param {PlacementRecord} record
 * @param {{ fromMm: number, widthsMm: readonly number[] }} candidates
 * @param {Set<string>} pairsBefore
 * @param {RoomContext} context
 */
export function recordExtindeTargets(
  view,
  record,
  candidates,
  pairsBefore,
  context,
) {
  if (!isRecordingVerdicts()) return;
  for (const widthMm of candidates.widthsMm) {
    writeVerdict(
      verdictOf({
        view,
        record,
        fromMm: candidates.fromMm,
        widthMm,
        src: "extinde",
        context,
        result: attemptGrowth(view, record, widthMm),
        pairsBefore,
      }),
    );
  }
}
