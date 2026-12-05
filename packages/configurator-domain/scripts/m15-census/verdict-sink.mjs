// The per-attempt verdict file (plan §9, "Width growth never collides"): one JSON line per `setWidth` growth attempt,
// written beside the other census output and never committed. Recording is on only in `CENSUS_MODE=verdicts`;
// elsewhere `writeVerdict` is a no-op, so the plain census pays nothing for it.
import { openJsonlWriter } from "./jsonl-writer.mjs";

/** @typedef {import("./attempt-verdict.mjs").AttemptVerdict} AttemptVerdict */
/** @typedef {import("./jsonl-writer.mjs").JsonlWriter} JsonlWriter */

/** @type {JsonlWriter | undefined} */
let writer;

/** @param {string} path */
export function openVerdictSink(path) {
  writer = openJsonlWriter(path);
}

/** @returns {boolean} */
export function isRecordingVerdicts() {
  return writer !== undefined;
}

/** @param {AttemptVerdict} verdict */
export function writeVerdict(verdict) {
  writer?.write(verdict);
}

export function closeVerdictSink() {
  writer?.close();
  writer = undefined;
}
