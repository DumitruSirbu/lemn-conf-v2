// The Europe/Chisinau calendar day that names a digest run (ADR 0178 A-13), read from the time-zone database so
// the 23-hour and 25-hour change days come out right. An instant is epoch milliseconds: the domain holds no `Date`.

import { dayKeyFormatterFor } from "../epoch-day-key.js";

/** `YYYY-MM-DD`. */
export type ChisinauDayKey = string;

const CHISINAU_TIME_ZONE = "Europe/Chisinau";

const readChisinauDay = dayKeyFormatterFor(
  CHISINAU_TIME_ZONE,
  "chisinauDayKey",
);

export function chisinauDayKey(epochMs: number): ChisinauDayKey {
  return readChisinauDay(epochMs);
}
