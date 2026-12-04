// The per-attempt verdict file (plan §6, "Width growth never collides", and §9 AC-C4): one JSON line per `setWidth` growth attempt, written beside the other
// census output and never committed. Recording is on only in `CENSUS_MODE=verdicts`; elsewhere `writeVerdict` is a no-op,
// so the plain census pays nothing for it.
import { closeSync, openSync, writeSync } from "node:fs";

/** @typedef {import("./attempt-verdict.mjs").AttemptVerdict} AttemptVerdict */

const LINES_PER_WRITE = 2000;

/** @type {number | undefined} */
let descriptor;
/** @type {string[]} */
let pending = [];

/** @param {string} path */
export function openVerdictSink(path) {
  descriptor = openSync(path, "w");
  pending = [];
}

/** @returns {boolean} */
export function isRecordingVerdicts() {
  return descriptor !== undefined;
}

/** @param {AttemptVerdict} verdict */
export function writeVerdict(verdict) {
  if (descriptor === undefined) return;
  pending.push(JSON.stringify(verdict));
  if (pending.length >= LINES_PER_WRITE) flushPending();
}

export function closeVerdictSink() {
  if (descriptor === undefined) return;
  flushPending();
  closeSync(descriptor);
  descriptor = undefined;
}

function flushPending() {
  if (descriptor === undefined || pending.length === 0) return;
  writeSync(descriptor, `${pending.join("\n")}\n`);
  pending = [];
}
