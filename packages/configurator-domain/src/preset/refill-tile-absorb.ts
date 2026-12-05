// Whether a refill tile the preset plans itself can take the remainder of its free end (ADR 0167 Amendment C): the
// shared widening verdict, read for the tile's real carried members. A separate leaf so tests can switch the absorb
// off.

import {
  wideningVerdict,
  type ColumnReading,
} from "../generation/run-end-absorb.js";
import type { UPlannedGenerationBase } from "../generation/run-layout.js";

/** Whether `tile`, as the planned base of its column, can be built `remainderMm` wider with every body the column
 *  carries (`reading.carriedAbove`), inside the cabinet ceiling. */
export function canTheRefillTileTake(
  tile: UPlannedGenerationBase,
  remainderMm: number,
  reading: ColumnReading,
): boolean {
  return wideningVerdict(tile, remainderMm, reading) === "EXTENDABLE";
}
