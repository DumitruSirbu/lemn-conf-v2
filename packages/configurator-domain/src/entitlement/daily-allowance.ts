// The UTC day a free-allowance count belongs to.

import { dayKeyFormatterFor } from "../epoch-day-key.js";

/** `YYYY-MM-DD`, UTC. */
export type AllowanceDayKey = string;

const ALLOWANCE_TIME_ZONE = "UTC";

const readAllowanceDay = dayKeyFormatterFor(
  ALLOWANCE_TIME_ZONE,
  "allowanceDayOf",
);

/** Throws `RangeError` for an instant that is not finite or lies beyond ±8.64e15 ms. */
export function allowanceDayOf(epochMs: number): AllowanceDayKey {
  return readAllowanceDay(epochMs);
}
