// The digest's file: how it is written (one record per line, keys sorted, so a diff of two digests names the room),
// read back (plain or gzipped), and summarised by a few hashes. Plain node, no `.ts` import.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { canonicalJson } from "./canonical-json.mjs";

/**
 * @param {{ version: number, axes: object, presets: object[], rooms: object[], designs: Record<string, object>, meta: object }} digest
 * @returns {string} valid JSON, newline-terminated, with no timestamp and nothing that depends on the run
 */
export function serializeDigest(digest) {
  const designs = Object.keys(digest.designs)
    .sort()
    .map(
      (hash) =>
        `${JSON.stringify(hash)}:${canonicalJson(digest.designs[hash])}`,
    );
  return [
    "{",
    `"version":${String(digest.version)},`,
    `"axes":${canonicalJson(digest.axes)},`,
    section("presets", digest.presets.map(canonicalJson), ","),
    section("rooms", digest.rooms.map(canonicalJson), ","),
    section("designs", designs, ",", "{", "}"),
    `"meta":${canonicalJson(digest.meta)}`,
    "}",
    "",
  ].join("\n");
}

function section(name, items, trailer, open = "[", close = "]") {
  return [`"${name}":${open}`, items.join(",\n"), `${close}${trailer}`].join(
    "\n",
  );
}

/**
 * @param {string} path a `.json` or `.json.gz` digest
 * @returns {{ version: number, axes: any, presets: any[], rooms: any[], designs: Record<string, any>, meta: any }}
 */
export function readDigest(path) {
  return JSON.parse(readDigestText(path));
}

/**
 * @param {string} path a `.json` or `.json.gz` digest
 * @returns {string} the digest's text, which is what its `fileSha256` is of
 */
export function readDigestText(path) {
  const bytes = readFileSync(path);
  return (path.endsWith(".gz") ? gunzipSync(bytes) : bytes).toString("utf8");
}

/**
 * What a reader needs to decide "is this the same digest": the file's hash, the counts, and one hash each for the
 * offer set, the offer order and the placements, so a change in one is told from a change in another.
 * @param {ReturnType<typeof readDigest>} digest
 * @param {string} text the serialised digest
 */
export function summaryOf(digest, text) {
  const pairs = digest.rooms.flatMap((room) =>
    Object.entries(room.results).map(([name, result]) => ({
      room,
      name,
      result,
    })),
  );
  const offered = pairs.filter(({ result }) => result.offered);
  return {
    fileSha256: sha256(text),
    presets: digest.presets.length,
    rooms: digest.rooms.length,
    roomsWithAnOffer: digest.rooms.filter(
      ({ offerOrder }) => offerOrder.length > 0,
    ).length,
    matchedPairs: pairs.length,
    offeredPairs: offered.length,
    notOfferedByReason: tally(
      pairs
        .filter(({ result }) => !result.offered)
        .map(({ result }) => reasonLabel(result.reason)),
    ),
    unchangedOffers: offered.filter(({ result }) => result.isUnchanged).length,
    distinctDesigns: Object.keys(digest.designs).length,
    offerSetSha256: sha256(
      digest.rooms
        .map(
          ({ key, offerOrder }) =>
            `${key}\t${[...offerOrder].sort().join(",")}`,
        )
        .join("\n"),
    ),
    offerOrderSha256: sha256(
      digest.rooms
        .map(({ key, offerOrder }) => `${key}\t${offerOrder.join(",")}`)
        .join("\n"),
    ),
    changesSha256: sha256(
      offered
        .map(
          ({ room, name, result }) =>
            `${room.key}\t${name}\t${canonicalJson(changesOf(result))}`,
        )
        .join("\n"),
    ),
    placementsSha256: sha256(
      offered
        .map(
          ({ room, name, result }) => `${room.key}\t${name}\t${result.design}`,
        )
        .join("\n"),
    ),
    offeredPerPreset: tally(offered.map(({ name }) => name)),
  };
}

/** @param {{ isUnchanged: boolean, removed: unknown, added: unknown, droppedCornerPieceCount: number }} result */
export function changesOf(result) {
  const { isUnchanged, removed, added, droppedCornerPieceCount } = result;
  return { isUnchanged, removed, added, droppedCornerPieceCount };
}

/** @param {{ code: string, depthMm?: number, finding?: string }} reason */
export function reasonLabel(reason) {
  return reason.finding === undefined
    ? reason.code
    : `${reason.code}:${reason.finding}`;
}

/** @param {string[]} labels */
function tally(labels) {
  const counts = {};
  for (const label of [...labels].sort())
    counts[label] = (counts[label] ?? 0) + 1;
  return counts;
}

/** @param {string} text */
function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}

/** @param {ReturnType<typeof summaryOf>} summary */
export function printSummary(summary) {
  console.log(JSON.stringify(summary, null, 2));
}
