// How far each body's frame stands off its wall (M17 W0, plan §6 item 4; ADR 0195 decision 9): the catalogue's declared
// reach, read from the frame the engine derives, and the largest reach seen in the generated rooms (where a body carries
// the seat depth the probe measured, `seatDepthMm`, which the catalogue's declared depth does not know).
import { buildKitchenLBodyCatalog, cabinetDepthMmOf } from "../../src/index.ts";
import { derivePlacementRecords } from "../../src/void-engine.ts";
import { generate } from "./census-lib.mjs";

/** @typedef {import("../../src/void-engine.js").PlacementRecord} PlacementRecord */
/** @typedef {import("./grid.mjs").RoomInput} RoomInput */

const TEMPLATE_ROOM = /** @type {RoomInput} */ ({
  shape: "L",
  widthMm: 3600,
  depthMm: 2400,
  heightMm: 2600,
});
const PROBE_ALONG_MM = 3000;
const PROBE_WIDTH_MM = 600;
const PROBE_HEIGHT_MM = 720;

/**
 * The distance from its wall to a frame's far face, whichever wall it stands on (C's origin is `(W, 0, 0)`).
 * @param {PlacementRecord} record
 * @param {number} roomWidthM
 * @returns {number} millimetres, to a tenth
 */
export function offWallReachMm(record, roomWidthM) {
  const { frame } = record;
  const centreM =
    record.wall === "A"
      ? frame.z
      : record.wall === "B"
        ? frame.x
        : roomWidthM - frame.x;
  return Math.round((centreM + frame.d / 2) * 10000) / 10;
}

/**
 * Every catalogue entry placed flush on wall A of a generated template room, at the cabinet depth, its reach read off
 * the derived frame.
 * @param {number} depthMm
 * @returns {Record<string, unknown>[]}
 */
export function catalogueReach(depthMm) {
  const generated = generate(TEMPLATE_ROOM, depthMm);
  if ("thrown" in generated || !generated.ok)
    throw new Error("reach-table: the template room did not compose");
  const { design } = generated;
  const catalog = buildKitchenLBodyCatalog(cabinetDepthMmOf(design));
  return [...catalog].map(([buildId, definition], index) => {
    const placement = {
      id: `reach-${String(index)}`,
      wall: /** @type {const} */ ("A"),
      alongMm: PROBE_ALONG_MM,
      y0Mm: 0,
      body: {
        buildId,
        widthMm: PROBE_WIDTH_MM,
        heightMm: PROBE_HEIGHT_MM,
      },
    };
    const [record] = derivePlacementRecords(
      { ...design, placements: [placement] },
      catalog,
    );
    return {
      buildId,
      kind: definition.kind,
      band: definition.band,
      structural: definition.structuralReason ?? null,
      reachMm:
        record === undefined
          ? null
          : offWallReachMm(record, design.room.widthMm / 1000),
    };
  });
}
