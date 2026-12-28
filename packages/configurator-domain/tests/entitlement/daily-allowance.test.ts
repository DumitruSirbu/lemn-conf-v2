import { afterEach, describe, expect, it, vi } from "vitest";

import { allowanceDayOf } from "../../src/index.js";

const MS_PER_DAY = 86_400_000;
const LAST_MS_OF_A_DAY = MS_PER_DAY - 1;
const MAX_EPOCH_MS = 8.64e15;
const CHRISTMAS_2026_MS = Date.UTC(2026, 11, 25);
const ZONES_FAR_FROM_UTC = ["Pacific/Kiritimati", "Pacific/Pago_Pago"];

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("the allowance day key", () => {
  it("is one date from the first to the last millisecond of a UTC day", () => {
    expect(allowanceDayOf(CHRISTMAS_2026_MS)).toBe("2026-12-25");
    expect(allowanceDayOf(CHRISTMAS_2026_MS + LAST_MS_OF_A_DAY)).toBe(
      "2026-12-25",
    );
  });

  it("changes on the millisecond after the day ends", () => {
    expect(allowanceDayOf(CHRISTMAS_2026_MS + MS_PER_DAY)).toBe("2026-12-26");
  });

  it.each([
    ["the epoch", 0, "1970-01-01"],
    ["the millisecond before the epoch", -1, "1969-12-31"],
    ["a leap day", Date.UTC(2028, 1, 29, 12), "2028-02-29"],
    ["the day after a leap day", Date.UTC(2028, 2, 1), "2028-03-01"],
    ["a year's last millisecond", Date.UTC(2027, 0, 1) - 1, "2026-12-31"],
    ["a year's first millisecond", Date.UTC(2027, 0, 1), "2027-01-01"],
  ])("reads %s as %s", (_, epochMs, expected) => {
    expect(allowanceDayOf(epochMs)).toBe(expected);
  });

  it.each([
    ["NaN", Number.NaN],
    ["positive infinity", Number.POSITIVE_INFINITY],
    ["negative infinity", Number.NEGATIVE_INFINITY],
    ["beyond the latest instant", MAX_EPOCH_MS + 1],
    ["before the earliest instant", -MAX_EPOCH_MS - 1],
  ])("throws RangeError for %s", (_, epochMs) => {
    expect(() => allowanceDayOf(epochMs)).toThrow(RangeError);
  });
});

describe("the allowance day key under another host time zone", () => {
  async function allowanceDayOfFreshlyImported(): Promise<
    typeof allowanceDayOf
  > {
    vi.resetModules();
    return (await import("../../src/entitlement/daily-allowance.js"))
      .allowanceDayOf;
  }

  it.each(ZONES_FAR_FROM_UTC)(
    "answers the UTC day under TZ=%s, after proving the runtime moved to it",
    async (zone) => {
      vi.stubEnv("TZ", zone);
      expect(new Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zone);

      const dayOf = await allowanceDayOfFreshlyImported();

      expect(dayOf(CHRISTMAS_2026_MS)).toBe("2026-12-25");
      expect(dayOf(CHRISTMAS_2026_MS + LAST_MS_OF_A_DAY)).toBe("2026-12-25");
      expect(dayOf(CHRISTMAS_2026_MS + MS_PER_DAY)).toBe("2026-12-26");
      expect(dayOf(0)).toBe("1970-01-01");
      expect(dayOf(-1)).toBe("1969-12-31");
    },
  );
});
