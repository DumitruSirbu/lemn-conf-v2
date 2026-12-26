import { describe, expect, it } from "vitest";

import { ORGANIZATION_SETTINGS_SNAPSHOT_KEY } from "@/lib/server/organization/organization-settings-reader";

import { SETTINGS_SLOT } from "../../../support/organization-settings-world";

// The tests clear and fill the reader's shared slot by a key spelled in `organization-settings-world.ts`, because
// they must not import the reader to do it. A key that drifted from the reader's would leave every such test writing to
// a slot nothing reads, and passing.

describe("the key the tests hold the settings slot under", () => {
  it("is the key the reader holds its readings under", () => {
    expect(SETTINGS_SLOT).toBe(ORGANIZATION_SETTINGS_SNAPSHOT_KEY);
  });
});
