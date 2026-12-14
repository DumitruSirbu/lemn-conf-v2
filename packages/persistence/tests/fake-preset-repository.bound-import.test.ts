import { describe, expect, it, vi } from "vitest";

import { FakePresetRepository } from "../src/fake-preset-repository.js";
import { PresetLibraryFullError } from "../src/preset-repository.js";
import { PRESET_LIBRARY_BOUND } from "../src/preset-statements.js";
import { FAKE_ORGANIZATION_A } from "./support/fake-organizations.js";
import { aPresetToRecord } from "./support/preset-library-bound-support.js";
import { rejectionOf } from "./support/rejection-of.js";

const { MOCKED_BOUND } = vi.hoisted(() => ({ MOCKED_BOUND: 3 }));

// A bound other than 200, so a fake that wrote its own figure instead of importing the bound behaves differently.
vi.mock("../src/preset-statements.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  PRESET_LIBRARY_BOUND: MOCKED_BOUND,
}));

describe("the fake library takes its bound from the statements module", () => {
  it("refuses the save after the exported bound, whatever the bound is", async () => {
    const presets = new FakePresetRepository(FAKE_ORGANIZATION_A);
    for (let held = 0; held < PRESET_LIBRARY_BOUND; held += 1) {
      await presets.record(aPresetToRecord());
    }

    const refusal = await rejectionOf(presets.record(aPresetToRecord()));

    expect(PRESET_LIBRARY_BOUND).toBe(MOCKED_BOUND);
    expect(refusal).toBeInstanceOf(PresetLibraryFullError);
    expect(presets.heldPresets()).toHaveLength(MOCKED_BOUND);
  });
});
