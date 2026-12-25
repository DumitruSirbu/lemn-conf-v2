// W2-6 and W2-8 attacked from outside: the day key against an independent oracle (`toISOString`) over every year the
// server clock can reach, around every year, month and leap boundary, under host zones with half-hour offsets and
// daylight saving; and the module graph of the new files read from their source.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { fc } from "@fast-check/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";

import { allowanceDayOf } from "../../src/index.js";

const MS_PER_DAY = 86_400_000;
const MAX_EPOCH_MS = 8.64e15;
const FIRST_YEAR = 1;
const LAST_YEAR = 9999;
const FIRST_MS_OF_YEAR_ONE = isoInstant(FIRST_YEAR, 0, 1);
const LAST_MS_OF_YEAR_9999 = isoInstant(LAST_YEAR + 1, 0, 1) - 1;

/** `Date.UTC` maps years 0 to 99 onto 1900 to 1999, so the year is set explicitly. */
function isoInstant(year: number, monthIndex: number, day: number): number {
  const date = new Date(0);
  date.setUTCFullYear(year, monthIndex, day);
  return date.getTime();
}

const utcDayOracle = (epochMs: number): string =>
  new Date(epochMs).toISOString().slice(0, 10);

describe("the allowance day key against toISOString", () => {
  it("agrees for any instant from year 1 to year 9999", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: FIRST_MS_OF_YEAR_ONE, max: LAST_MS_OF_YEAR_9999 }),
        (epochMs) => {
          expect(allowanceDayOf(epochMs)).toBe(utcDayOracle(epochMs));
        },
      ),
      { numRuns: 3000 },
    );
  });

  it("agrees on both sides of every year, every month and every February's end, year 1 to 9999", () => {
    for (let year = FIRST_YEAR; year <= LAST_YEAR; year += 1) {
      const edges = [
        isoInstant(year, 0, 1),
        isoInstant(year, 1, 28),
        isoInstant(year, 1, 29),
        isoInstant(year, 2, 1),
        isoInstant(year, 11, 31),
        isoInstant(year + 1, 0, 1),
      ];
      for (const edge of edges) {
        for (const epochMs of [edge - 1, edge, edge + MS_PER_DAY - 1]) {
          if (epochMs < FIRST_MS_OF_YEAR_ONE) continue;
          if (epochMs > LAST_MS_OF_YEAR_9999) continue;
          expect(allowanceDayOf(epochMs)).toBe(utcDayOracle(epochMs));
        }
      }
    }
  });

  it("changes exactly on the millisecond a UTC day ends, and the later day sorts after the earlier one", () => {
    fc.assert(
      fc.property(
        fc.integer({
          min: Math.ceil(FIRST_MS_OF_YEAR_ONE / MS_PER_DAY) + 1,
          max: Math.floor(LAST_MS_OF_YEAR_9999 / MS_PER_DAY) - 1,
        }),
        fc.integer({ min: 0, max: MS_PER_DAY - 1 }),
        (dayNumber, offsetMs) => {
          const midnight = dayNumber * MS_PER_DAY;

          expect(allowanceDayOf(midnight - 1)).not.toBe(
            allowanceDayOf(midnight),
          );
          expect(allowanceDayOf(midnight)).toBe(
            allowanceDayOf(midnight + offsetMs),
          );
          expect(allowanceDayOf(midnight - 1) < allowanceDayOf(midnight)).toBe(
            true,
          );
        },
      ),
      { numRuns: 2000 },
    );
  });

  it("is a ten character YYYY-MM-DD key for every instant of those years", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: FIRST_MS_OF_YEAR_ONE, max: LAST_MS_OF_YEAR_9999 }),
        (epochMs) => {
          expect(allowanceDayOf(epochMs)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        },
      ),
      { numRuns: 500 },
    );
  });

  it("answers the two extreme instants rather than refusing them, and refuses one millisecond past each", () => {
    expect(typeof allowanceDayOf(MAX_EPOCH_MS)).toBe("string");
    expect(typeof allowanceDayOf(-MAX_EPOCH_MS)).toBe("string");
    expect(() => allowanceDayOf(MAX_EPOCH_MS + 1)).toThrow(RangeError);
    expect(() => allowanceDayOf(-MAX_EPOCH_MS - 1)).toThrow(RangeError);
  });

  it.each([
    ["null", null],
    ["a numeric string", "0"],
    ["a BigInt", 0n],
    ["a boxed number", new Number(0)],
    ["undefined", undefined],
  ])("refuses %s rather than coercing it to the epoch", (_, value) => {
    expect(() => allowanceDayOf(value as number)).toThrow(RangeError);
  });

  it("reads negative zero as the epoch day", () => {
    expect(allowanceDayOf(-0)).toBe("1970-01-01");
  });
});

describe("the allowance day key under host zones with half-hour offsets and daylight saving", () => {
  const ZONES = [
    "America/St_Johns",
    "Asia/Calcutta",
    "Pacific/Chatham",
    "Australia/Lord_Howe",
    "America/New_York",
    "Europe/Chisinau",
    "Pacific/Kiritimati",
    "Pacific/Pago_Pago",
  ];
  const NEW_YORK_SPRING_FORWARD = Date.UTC(2026, 2, 8, 7);
  const LORD_HOWE_FALL_BACK = Date.UTC(2026, 3, 4, 15, 30);
  const INSTANTS = [
    Date.UTC(2026, 11, 25) - 1,
    Date.UTC(2026, 11, 25),
    Date.UTC(2028, 1, 29, 23, 59, 59, 999),
    Date.UTC(2028, 2, 1),
    NEW_YORK_SPRING_FORWARD - 1,
    NEW_YORK_SPRING_FORWARD,
    LORD_HOWE_FALL_BACK,
    Date.UTC(2026, 9, 25, 23, 30),
    0,
    -1,
  ];

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it.each(ZONES)(
    "answers the UTC day under TZ=%s, after proving the runtime moved to it",
    async (zone) => {
      vi.stubEnv("TZ", zone);
      expect(new Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zone);
      vi.resetModules();
      const { allowanceDayOf: freshDayOf } = await import(
        "../../src/entitlement/daily-allowance.js"
      );

      for (const epochMs of INSTANTS) {
        expect(freshDayOf(epochMs)).toBe(utcDayOracle(epochMs));
      }
    },
  );

  it("is not moved by a zone change after the module was imported", async () => {
    vi.resetModules();
    const { allowanceDayOf: importedFirst } = await import(
      "../../src/entitlement/daily-allowance.js"
    );
    const before = INSTANTS.map(importedFirst);

    vi.stubEnv("TZ", "Pacific/Kiritimati");
    expect(new Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(
      "Pacific/Kiritimati",
    );

    expect(INSTANTS.map(importedFirst)).toEqual(before);
    expect(before).toEqual(INSTANTS.map(utcDayOracle));
  });
});

describe("the source of the new entitlement files", () => {
  const entitlementDirectory = resolve(
    dirname(fileURLToPath(import.meta.url)),
    "../../src/entitlement",
  );
  const importSpecifiersOf = (fileName: string): readonly string[] =>
    [
      ...readFileSync(resolve(entitlementDirectory, fileName), "utf8").matchAll(
        /^(?:import|export)[^;]*?from\s+"([^"]+)"/gms,
      ),
    ].map(([, specifier]) => specifier ?? "");

  it.each([
    "entitlements.ts",
    "resolve-entitlements.ts",
    "placement-tier.ts",
    "added-gated-placements.ts",
    "daily-allowance.ts",
    "cabinet-tier.ts",
    "index.ts",
  ])(
    "%s imports only relative modules, never node:, a package or the network",
    (fileName) => {
      const specifiers = importSpecifiersOf(fileName);

      expect(
        specifiers.every(
          (specifier) =>
            specifier.startsWith("./") || specifier.startsWith("../"),
        ),
      ).toBe(true);
    },
  );

  it("reads the imports it is asked about, so an empty answer means none", () => {
    expect(importSpecifiersOf("entitlements.ts")).toEqual([
      "./cabinet-tier.js",
    ]);
    expect(importSpecifiersOf("resolve-entitlements.ts")).toContain(
      "../epoch-day-key.js",
    );
  });

  it("keeps daily-allowance.ts to the day-key module alone, which imports nothing", () => {
    expect(importSpecifiersOf("daily-allowance.ts")).toEqual([
      "../epoch-day-key.js",
    ]);
    expect(importSpecifiersOf("../epoch-day-key.ts")).toEqual([]);
  });

  it("keeps entitlements.ts from importing the resolver or the day rule that sit above it", () => {
    const specifiers = importSpecifiersOf("entitlements.ts");

    expect(specifiers).not.toContain("./resolve-entitlements.js");
    expect(specifiers).not.toContain("./daily-allowance.js");
    expect(specifiers).not.toContain("./placement-tier.js");
    expect(specifiers).not.toContain("./added-gated-placements.js");
  });

  it.each([
    "entitlements.ts",
    "resolve-entitlements.ts",
    "placement-tier.ts",
    "added-gated-placements.ts",
    "daily-allowance.ts",
  ])("%s reads no clock, random source or environment", (fileName) => {
    const code = readFileSync(resolve(entitlementDirectory, fileName), "utf8")
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("//"))
      .join("\n");

    expect(code).not.toMatch(
      /\bnew Date\b|\bDate\.now\b|Math\.random|process\.|performance\.now/,
    );
  });
});
