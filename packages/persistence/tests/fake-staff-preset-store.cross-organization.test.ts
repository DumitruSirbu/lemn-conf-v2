import { vi } from "vitest";

import { newFakeStaffPresetWorld } from "./support/fake-staff-preset-world.js";
import { describeStaffPresetCrossOrganizationContract } from "./support/staff-preset-cross-organization-contract.js";

vi.mock("nanoid", async (importOriginal) =>
  (await import("./support/forced-event-id.js")).passingThrough(
    await importOriginal<typeof import("nanoid")>(),
  ),
);

/**
 * `FakeStaffPresetStore` for two organizations over one set of tables (M18 W6b-1 for the staff store, W6b-2, W6b-3, W6b-4
 * for record-from-kitchen and bind, W6b-6). The same contract runs against `NeonStaffPresetStore` in
 * `neon-staff-preset-store.cross-organization.live.test.ts`.
 */
describeStaffPresetCrossOrganizationContract(
  "FakeStaffPresetStore",
  () => Promise.resolve(newFakeStaffPresetWorld()),
  { testTimeoutMs: 30_000 },
);
