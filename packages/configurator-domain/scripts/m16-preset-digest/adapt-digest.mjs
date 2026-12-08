// Adapts every preset to every room by the path Step 1 takes (`matchPresets`, then `adaptPresetToRoom`, then
// `orderPresetOffers`: the three steps of `evaluatePresetOffers`, opened up because that function drops the reason a
// preset is not offered), and records what came back. `evaluatePresetOffers` itself is run in every room a preset
// matches and must answer the same presets in the same order, each with the same design and the same changes.
import { createHash } from "node:crypto";
import {
  adaptPresetToRoom,
  cabinetDepthMmOf,
  evaluatePresetOffers,
  matchPresets,
  orderPresetOffers,
  presetRoomOf,
} from "../../src/index.ts";
import { OCCURRED_AT } from "./axes.mjs";
import { canonicalJson } from "./canonical-json.mjs";
import { changesOf } from "./digest-file.mjs";
import { probeFactory, yieldEvery } from "./harness-context.mjs";
import { roomKey } from "./rooms.mjs";

/** @typedef {import("../../src/index.ts").Design} Design */
/** @typedef {import("../../src/index.ts").DesignRoom} DesignRoom */
/** @typedef {import("./fixtures.mjs").PresetFixture} PresetFixture */

const DESIGN_HASH_LENGTH = 16;

/**
 * @param {readonly PresetFixture[]} fixtures in name order, which breaks ties the way "newest first" would
 * @param {readonly DesignRoom[]} rooms
 * @returns {Promise<{ rooms: object[], designs: Record<string, object>, crossChecked: number, roomsInNoWindow: number }>}
 */
export async function adaptEverywhere(fixtures, rooms) {
  const stored = fixtures.map((fixture) => ({
    id: fixture.name,
    ...presetRoomOf(fixture.design),
    design: fixture.design,
  }));
  /** @type {Record<string, object>} */
  const designs = {};
  const records = [];
  let crossChecked = 0;
  for (const [index, room] of rooms.entries()) {
    const record = recordOf(room, stored, designs);
    if (Object.keys(record.results).length > 0) {
      records.push(record);
      assertEvaluatePresetOffersAgrees(room, stored, record);
      crossChecked += 1;
    }
    await yieldEvery(index + 1);
  }
  return {
    rooms: records,
    designs,
    crossChecked,
    roomsInNoWindow: rooms.length - records.length,
  };
}

function recordOf(room, stored, designs) {
  const matched = matchPresets(presetRoomOf({ room }), stored);
  const attempts = matched.map((preset) => ({
    preset,
    adaptation: adaptPresetToRoom({
      preset,
      room,
      occurredAt: OCCURRED_AT,
      probeAt: probeFactory,
    }),
  }));
  const offers = attempts.flatMap(({ preset, adaptation }) =>
    adaptation.ok
      ? [{ preset, design: adaptation.design, changes: adaptation.changes }]
      : [],
  );
  return {
    key: roomKey(room),
    room,
    offerOrder: orderPresetOffers(offers).map(({ preset }) => preset.id),
    results: Object.fromEntries(
      attempts.map(({ preset, adaptation }) => [
        preset.id,
        resultOf(adaptation, designs),
      ]),
    ),
  };
}

function resultOf(adaptation, designs) {
  if (!adaptation.ok) return { offered: false, reason: adaptation.reason };
  const { changes } = adaptation;
  return {
    offered: true,
    design: storeDesign(adaptation.design, designs),
    isUnchanged: changes.isUnchanged,
    removed: changes.removed,
    added: changes.added,
    droppedCornerPieceCount: changes.droppedCornerPieceCount,
  };
}

/** The design's placements as sorted tuples, filed under a hash of them, which is what the result refers to. */
function storeDesign(design, designs) {
  const { hash, entry } = designEntryOf(design);
  designs[hash] = entry;
  return hash;
}

/**
 * The hash a design is filed under: of its cabinet depth and its sorted placement rows. Every preset fixture carries
 * it too (`designSha256`), so `compare` can tell a changed fixture from a changed adaptation.
 * @param {Design} design
 */
export function designHashOf(design) {
  return designEntryOf(design).hash;
}

function designEntryOf(design) {
  const entry = {
    cabinetDepthMm: cabinetDepthMmOf(design),
    placements: design.placements.map(placementRow).sort(compareRows),
  };
  const hash = createHash("sha256")
    .update(canonicalJson(entry))
    .digest("hex")
    .slice(0, DESIGN_HASH_LENGTH);
  return { hash, entry };
}

/** wall, alongMm, y0Mm, buildId, widthMm, heightMm, seatDepthMm (null where the body has none: the "depth"). */
function placementRow(placement) {
  const { body } = placement;
  return [
    placement.wall,
    placement.alongMm,
    placement.y0Mm,
    body.buildId,
    body.widthMm,
    body.heightMm,
    body.seatDepthMm ?? null,
  ];
}

function compareRows(left, right) {
  return canonicalJson(left) < canonicalJson(right) ? -1 : 1;
}

function assertEvaluatePresetOffersAgrees(room, stored, record) {
  const offers = evaluatePresetOffers({
    room,
    presets: stored,
    occurredAt: OCCURRED_AT,
    probeAt: probeFactory,
  });
  const ids = offers.map(({ preset }) => preset.id);
  if (JSON.stringify(ids) !== JSON.stringify(record.offerOrder)) {
    throw new Error(
      `m16-preset-digest: evaluatePresetOffers offered [${ids.join(", ")}] in ${record.key}, the digest has [${record.offerOrder.join(", ")}]`,
    );
  }
  for (const offer of offers) {
    const recorded = record.results[offer.preset.id];
    const isTheSame =
      designHashOf(offer.design) === recorded.design &&
      canonicalJson(changesOf(offer.changes)) ===
        canonicalJson(changesOf(recorded));
    if (!isTheSame) {
      throw new Error(
        `m16-preset-digest: evaluatePresetOffers' ${offer.preset.id} differs from the digest's in ${record.key}`,
      );
    }
  }
}
