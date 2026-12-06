// Presets the generator never saves, built from a generated kitchen by the editor's own commands (the loop the preset
// adaptation itself uses: `afterRemoving`, `afterInserting`). The generator places no `tall-fridge-housing` and puts
// no tall body on a large U's wall A (ADR 0193), yet W1b's acceptance criteria name both (AC-P1, AC-P8), so the baseline
// holds one witness of each. A witness the commands refuse is reported by name and left out; nothing is invented.
import { buildKitchenLBodyCatalog } from "../../src/index.ts";
import {
  afterInserting,
  afterRemoving,
  inTheEditorsCanonicalForm,
  loadPresetWorld,
} from "../../src/preset/preset-world.ts";
import { probeFactory } from "./harness-context.mjs";
import { OCCURRED_AT } from "./axes.mjs";

/** @typedef {import("../../src/index.ts").Design} Design */
/** @typedef {import("../../src/index.ts").DesignPlacement} DesignPlacement */
/** @typedef {{ design: Design } | { refusal: string }} Built */

/**
 * `design` with the column of the first body `isTarget` names cleared (every level of it) and `buildId` inserted in the
 * floor opening that leaves.
 * @param {Design} design
 * @param {{ isTarget: (placement: DesignPlacement) => boolean, buildId: string, depthMm: number }} spec
 * @returns {Built}
 */
export function withColumnReplacedBy(design, spec) {
  const catalog = buildKitchenLBodyCatalog(spec.depthMm);
  const target = design.placements.find(spec.isTarget);
  if (target === undefined) return { refusal: "no body to replace" };
  const world = loadPresetWorld({ design, catalog });
  const columnKey = world.records.find(
    (record) => record.id === target.id,
  )?.col;
  const cleared = clearedColumn(world, target);
  if (!("world" in cleared)) return cleared;
  return probeFactory(spec.depthMm).use((probe) =>
    insertedInTheFloorOpening(
      cleared.world,
      { target, columnKey, buildId: spec.buildId },
      probe,
    ),
  );
}

/**
 * @param {import("../../src/preset/preset-world.ts").PresetWorld} world
 * @param {DesignPlacement} target
 * @returns {{ world: import("../../src/preset/preset-world.ts").PresetWorld } | { refusal: string }}
 */
function clearedColumn(world, target) {
  let current = world;
  const column = world.design.placements
    .filter(
      (member) =>
        member.wall === target.wall &&
        member.alongMm === target.alongMm &&
        member.body.widthMm === target.body.widthMm,
    )
    .sort((upper, lower) => lower.y0Mm - upper.y0Mm);
  for (const member of column) {
    const step = afterRemoving(current, {
      placementId: member.id,
      occurredAt: OCCURRED_AT,
    });
    if (!step.ok)
      return { refusal: `remove ${member.body.buildId}: ${step.refusalCode}` };
    current = step.world;
  }
  return { world: current };
}

/**
 * @param {import("../../src/preset/preset-world.ts").PresetWorld} world
 * @param {{ target: DesignPlacement, columnKey: string | undefined, buildId: string }} insertion
 * @param {import("../../src/body-probe.ts").BodyProbe} probe
 * @returns {Built}
 */
function insertedInTheFloorOpening(world, insertion, probe) {
  const { target, columnKey, buildId } = insertion;
  const opening = world.voids.find(
    (candidate) =>
      candidate.wall === target.wall &&
      candidate.y0 === 0 &&
      candidate.col === columnKey,
  );
  if (opening === undefined)
    return { refusal: "no floor opening where the column stood" };
  const inserted = afterInserting(world, {
    voidId: opening.id,
    buildId,
    probe,
    occurredAt: OCCURRED_AT,
  });
  return inserted.ok
    ? { design: inTheEditorsCanonicalForm(inserted.world) }
    : { refusal: `insert ${buildId}: ${inserted.refusalCode}` };
}
