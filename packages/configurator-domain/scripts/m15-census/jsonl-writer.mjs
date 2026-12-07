// A buffered writer of one JSON value per line, for per-room census output too large to hold in memory.
import { closeSync, openSync, writeSync } from "node:fs";

const LINES_PER_WRITE = 2000;

/**
 * @typedef {object} JsonlWriter
 * @property {(value: unknown) => void} write
 * @property {() => void} close flushes what is buffered and closes the file
 */

/**
 * @param {string} path
 * @returns {JsonlWriter}
 */
export function openJsonlWriter(path) {
  const descriptor = openSync(path, "w");
  /** @type {string[]} */
  let pending = [];
  const flush = () => {
    if (pending.length === 0) return;
    writeSync(descriptor, `${pending.join("\n")}\n`);
    pending = [];
  };
  return {
    write(value) {
      pending.push(JSON.stringify(value));
      if (pending.length >= LINES_PER_WRITE) flush();
    },
    close() {
      flush();
      closeSync(descriptor);
    },
  };
}
