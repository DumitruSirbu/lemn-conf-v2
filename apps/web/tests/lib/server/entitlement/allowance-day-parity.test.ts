import { requireAllowanceDay } from "@lemnaria/persistence";
import { fc } from "@fast-check/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";

const FIRST_MS_OF_YEAR_ONE = Date.parse("0001-01-01T00:00:00.000Z");
const LAST_MS_OF_YEAR_9999 = Date.parse("9999-12-31T23:59:59.999Z");
const FIRST_MS_OF_YEAR_10000 = LAST_MS_OF_YEAR_9999 + 1;
const PROPERTY_RUNS = 2000;

/** Zones whose civil day differs from the UTC day for part of every day, a half-hour and a quarter-hour offset among
 *  them, so a day key read from the host's zone cannot match the oracle by luck. */
const NON_UTC_ZONES = [
  "Pacific/Kiritimati",
  "America/Los_Angeles",
  "Asia/Calcutta",
  "Pacific/Chatham",
] as const;

const utcDayOracle = (epochMs: number): string =>
  new Date(epochMs).toISOString().slice(0, "YYYY-MM-DD".length);

/** The domain's day key as a fresh module graph reads it under the zone, after proving the runtime moved to it. */
async function allowanceDayOfUnder(zone: string) {
  vi.stubEnv("TZ", zone);
  expect(new Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zone);
  vi.resetModules();
  const { allowanceDayOf } = await import("@lemnaria/configurator-domain");
  return allowanceDayOf;
}

describe("the day key the server spends under, against the day the store accepts", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it.each(NON_UTC_ZONES)(
    "is a day requireAllowanceDay accepts and the UTC date toISOString gives, for any instant of years 1 to 9999, under TZ=%s",
    async (zone) => {
      const allowanceDayOf = await allowanceDayOfUnder(zone);

      fc.assert(
        fc.property(
          fc.integer({ min: FIRST_MS_OF_YEAR_ONE, max: LAST_MS_OF_YEAR_9999 }),
          (epochMs) => {
            const day = allowanceDayOf(epochMs);

            expect(() => {
              requireAllowanceDay(day, "spend an allowance");
            }).not.toThrow();
            expect(day).toBe(utcDayOracle(epochMs));
          },
        ),
        { numRuns: PROPERTY_RUNS },
      );
    },
  );

  it.each(NON_UTC_ZONES)(
    "agrees on the first and last millisecond of years 1 and 9999, and of the day either side of a boundary, under TZ=%s",
    async (zone) => {
      const allowanceDayOf = await allowanceDayOfUnder(zone);
      const edges = [
        FIRST_MS_OF_YEAR_ONE,
        FIRST_MS_OF_YEAR_ONE + 1,
        LAST_MS_OF_YEAR_9999 - 1,
        LAST_MS_OF_YEAR_9999,
        Date.UTC(2024, 1, 29),
        Date.UTC(2024, 1, 29) - 1,
        Date.UTC(2026, 11, 26, 23, 59, 59, 999),
        Date.UTC(2026, 11, 27),
      ];

      for (const epochMs of edges) {
        expect(allowanceDayOf(epochMs)).toBe(utcDayOracle(epochMs));
        expect(() => {
          requireAllowanceDay(allowanceDayOf(epochMs), "spend an allowance");
        }).not.toThrow();
      }
    },
  );

  it("names a day the store refuses for the first instant of year 10000, which is where the spend becomes a store error", async () => {
    const allowanceDayOf = await allowanceDayOfUnder("Asia/Calcutta");

    expect(() => {
      requireAllowanceDay(
        allowanceDayOf(FIRST_MS_OF_YEAR_10000),
        "spend an allowance",
      );
    }).toThrow(/Refusing/);
  });
});
