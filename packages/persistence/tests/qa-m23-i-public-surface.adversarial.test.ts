import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import * as persistence from "../src/index.js";

/**
 * Slice I replaced two `export *` lines of the package's index with explicit lists. Run once with the TypeScript API
 * over the package's entry (the report quotes it): 591 names before, 592 after, `OrganizationSettingsBackupRow` the only
 * addition and nothing removed. The count is not pinned here, because it would fail on every legitimate export; what is
 * pinned is what that change could silently lose or reintroduce.
 */
const SOURCE = new URL("../src/", import.meta.url);
const index = readFileSync(new URL("index.ts", SOURCE), "utf8");

describe("the package index after slice I", () => {
  it("re-exports nothing with a star, so no file can widen the public surface by adding an export", () => {
    expect(index).not.toMatch(/^export \* from /m);
  });

  it("still exports the six classes of the two stores, as values", () => {
    for (const name of [
      "FakeOrganizationSettingsStore",
      "FakeOrganizationSettingsTables",
      "NeonOrganizationSettingsStore",
      "OrganizationSettingsStoreError",
      "FakePlatformRateLimitStore",
      "NeonPlatformRateLimitStore",
    ] as const) {
      expect(typeof persistence[name], name).toBe("function");
    }
  });
});
