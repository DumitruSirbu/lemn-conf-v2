import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import * as plantingMarkers from "./support/w6a-planting-markers.js";

/**
 * M18 W6a plan section 5.9, "never adjacent, and no append for organization 2 while B's versions are planted": a live file
 * plants a second organization's versions at least 10^9 above Lemnaria's newest, because `appendPriceVersionForTests`
 * takes the whole-table `max(sequence_number) + 1` while the old key is global, and a version cannot be removed from
 * Lemnaria. The plant is removed by the suite's `afterAll`, which a killed run does not reach; what such a run leaves is
 * removed by the NEXT run, by `removeEveryW6aVersionPlant` in the first `beforeAll` of the file.
 *
 * Two orders are the danger. Within a file: if it appends a version for Lemnaria before that cleanup, a run that
 * follows a killed one appends at about 10^9 and organization 2's numbers are moved there for good. Across files: a
 * killed run of file X leaves X's plant, and the next run of file Y (which appends or publishes) sweeps only Y's own
 * marker unless every such file sweeps every marker that any W6a file plants versions under. This reads the sources
 * and asks for both.
 */
const TESTS_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const SHARED_SWEEP = "removeEveryW6aVersionPlant(";
const APPEND_CALL = "appendPriceVersionForTests(";
const PLANT_CALL = "plantVersions(";
/** A publish through the real store takes the same whole-table `max + 1` the appender does. */
const PUBLISHING_STORE_CALL = "new NeonPriceBookStore(";
const WRITE_CALLS = [APPEND_CALL, PLANT_CALL, PUBLISHING_STORE_CALL];

function sourceOf(file: string): string {
  return readFileSync(join(TESTS_DIRECTORY, file), "utf8");
}

function isLiveSuite(source: string): boolean {
  return source.includes("support/live-test-database.js");
}

const LIVE_FILES = readdirSync(TESTS_DIRECTORY)
  .filter((file) => file.endsWith(".test.ts"))
  .filter((file) => !file.startsWith("qa-m18-w6a-planted-rows-hygiene"))
  .filter((file) => isLiveSuite(sourceOf(file)));
const FILES_THAT_PLANT = LIVE_FILES.filter((file) =>
  sourceOf(file).includes(PLANT_CALL),
);
const FILES_THAT_APPEND = LIVE_FILES.filter((file) =>
  sourceOf(file).includes(APPEND_CALL),
);
const FILES_THAT_WRITE_VERSIONS = LIVE_FILES.filter((file) =>
  WRITE_CALLS.some((call) => sourceOf(file).includes(call)),
);

function markerConstantsNamedIn(source: string): string[] {
  return Object.entries(plantingMarkers)
    .filter(([name]) => name.endsWith("_MARKER"))
    .filter(([name]) => new RegExp(`\\b${name}\\b`).test(source))
    .map(([, value]) => String(value));
}

describe("a live file that plants, appends or publishes versions", () => {
  it("is found: the scan sees the three planting files, the appending one and the files that publish", () => {
    expect(FILES_THAT_PLANT.sort()).toEqual([
      "neon-price-book-store.live.test.ts",
      "price-dashboard-row-source.test.ts",
      "qa-m18-w8a-price-dashboard-job-counts.live.test.ts",
    ]);
    expect(FILES_THAT_APPEND).toContain("neon-price-book-store.live.test.ts");
    expect(FILES_THAT_WRITE_VERSIONS).toEqual(
      expect.arrayContaining([
        "neon-kitchen-defaults-store.live.test.ts",
        "neon-price-notice-store.live.test.ts",
        "qa-m10-s2c-guard.live.test.ts",
      ]),
    );
  });

  it.each(FILES_THAT_WRITE_VERSIONS.map((file) => [file] as const))(
    "%s sweeps every W6a planting marker before its first append, plant or publish",
    (file) => {
      const source = sourceOf(file);
      const firstWrite = Math.min(
        ...WRITE_CALLS.map((call) => source.indexOf(call)).filter(
          (index) => index !== -1,
        ),
      );
      const firstSweep = source.indexOf(SHARED_SWEEP);

      expect(firstSweep).toBeGreaterThan(-1);
      expect(firstSweep).toBeLessThan(firstWrite);
    },
  );

  it.each(FILES_THAT_PLANT.map((file) => [file] as const))(
    "%s plants under a marker the shared sweep covers, never a literal of its own",
    (file) => {
      const source = sourceOf(file);
      const markers = markerConstantsNamedIn(source);

      expect(source).not.toMatch(/SLUG_MARKER\s*=\s*["'`]/);
      expect(markers.length).toBeGreaterThan(0);
      for (const marker of markers) {
        expect(plantingMarkers.W6A_VERSION_PLANTING_MARKERS).toContain(marker);
      }
    },
  );

  it("the shared sweep covers a marker per planting file, each under the w6a- prefix", () => {
    const plantedUnder = FILES_THAT_PLANT.flatMap((file) =>
      markerConstantsNamedIn(sourceOf(file)),
    );

    expect(new Set(plantedUnder).size).toBe(FILES_THAT_PLANT.length);
    for (const marker of plantingMarkers.W6A_VERSION_PLANTING_MARKERS) {
      expect(marker.startsWith("w6a-")).toBe(true);
      expect(plantedUnder).toContain(marker);
    }
  });

  it("the sweep never names organization 2: only marked organizations of id 3 and above are removed", () => {
    const sweepSource = sourceOf("support/test-organizations.ts");

    expect(sweepSource).toContain(
      "id >= ${String(FIRST_TEST_ORGANIZATION_ID)}",
    );
    expect(sourceOf("support/w6a-version-plants.ts")).not.toMatch(
      /LEMNARIA_ORGANIZATION|organization_id\s*=\s*2/,
    );
  });
});
