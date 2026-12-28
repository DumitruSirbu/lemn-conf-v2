// Calendar-day keys for an instant in one named time zone, read from the time-zone database. An instant is epoch
// milliseconds: the domain holds no clock object.

/** The widest instant ECMAScript can represent, in epoch milliseconds. */
const MAX_EPOCH_MS = 8.64e15;
const YEAR_DIGITS = 4;

/** Throws `RangeError` naming `name` unless the value is a finite instant ECMAScript can represent. */
export function assertEpochMilliseconds(epochMs: number, name: string): void {
  if (!Number.isFinite(epochMs) || Math.abs(epochMs) > MAX_EPOCH_MS) {
    throw new RangeError(
      `${name}: ${String(epochMs)} is not an instant in epoch milliseconds`,
    );
  }
}

/** A `YYYY-MM-DD` reader for `timeZone`, which also refuses a bad instant, naming `operation`. The zone is fixed here
 *  so the answer never follows the host's `TZ`. Built once by the caller: constructing the formatter is the
 *  expensive part of each call. */
export function dayKeyFormatterFor(
  timeZone: string,
  operation: string,
): (epochMs: number) => string {
  const dayParts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return (epochMs) => {
    assertEpochMilliseconds(epochMs, operation);
    const parts = dayParts.formatToParts(epochMs);
    const year = partValue(parts, "year", operation).padStart(YEAR_DIGITS, "0");
    return `${year}-${partValue(parts, "month", operation)}-${partValue(parts, "day", operation)}`;
  };
}

function partValue(
  parts: readonly Intl.DateTimeFormatPart[],
  type: Intl.DateTimeFormatPartTypes,
  operation: string,
): string {
  const part = parts.find((candidate) => candidate.type === type);
  if (part === undefined) {
    throw new Error(`${operation}: the formatter produced no "${type}" part`);
  }
  return part.value;
}
