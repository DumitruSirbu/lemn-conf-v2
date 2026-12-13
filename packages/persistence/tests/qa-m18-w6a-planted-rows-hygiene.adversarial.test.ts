import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * M18 W6a plan section 5.9, "never adjacent, and no append for organization 2 while B's versions are planted": a live file
 * plants a second organization's versions at least 10^9 above Lemnaria's newest, because `appendPriceVersionForTests`
 * takes the whole-table `max(sequence_number) + 1` while the old key is global, and a version cannot be removed from
 * Lemnaria. The plant is removed by the suite's `afterAll`, which a killed run does not reach; what such a run leaves is
 * removed by the NEXT run, by `removeMarkedOrganizations` in the planting describe's own `beforeAll`.
 *
 * So the order of the source is the order of the danger: if a file appends a version for Lemnaria in a describe that runs
 * BEFORE that cleanup, a run that follows a killed one appends at about 10^9 and organization 2's numbers are moved there
 * for good. This reads each such file's source and asks for the cleanup of the planted versions to come first.
 */
const TESTS_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const FILES_THAT_PLANT_VERSIONS = [
  "neon-price-book-store.live.test.ts",
  "price-dashboard-row-source.test.ts",
];

function sourceOf(file: string): string {
  return readFileSync(join(TESTS_DIRECTORY, file), "utf8");
}

describe("a live file that plants versions of a second organization", () => {
  it.each(FILES_THAT_PLANT_VERSIONS.map((file) => [file] as const))(
    "%s removes what an interrupted run planted before it appends any version for Lemnaria",
    (file) => {
      const source = sourceOf(file);
      const firstAppend = source.indexOf("appendPriceVersionForTests(");
      const firstCleanup = source.indexOf("removeMarkedOrganizations(");

      expect(source).toContain("plantVersions(");
      expect(firstCleanup).toBeGreaterThan(-1);
      if (firstAppend === -1) return;
      expect(firstCleanup).toBeLessThan(firstAppend);
    },
  );
});
