import { describeStaffPresetStoreAttacks } from "./support/qa-m13-w1b-attack-contract.js";
import { newFakeStaffPresetWorld } from "./support/fake-staff-preset-world.js";

/**
 * The fake under the attack contract. The same assertions run against `NeonStaffPresetStore` in
 * `qa-m13-w1b-neon-staff-preset-store.live.test.ts`: a case that passes there and fails here is a divergence of the fake.
 */
describeStaffPresetStoreAttacks(
  "FakeStaffPresetStore, attacks",
  () => Promise.resolve(newFakeStaffPresetWorld()),
  {
    propertyRuns: 100,
    largestPropertyLibrary: 30,
    longestCommandSequence: 14,
    testTimeoutMs: 30_000,
  },
);
