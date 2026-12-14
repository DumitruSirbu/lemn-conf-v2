import { newFakeTranslationOrganizationWorld } from "./support/fake-translation-organization-world.js";
import { describeTranslationCrossOrganizationContract } from "./support/translation-cross-organization-contract.js";

/**
 * `FakeTranslationStore` for two organizations over one set of tables (M18 W6b-7, and W6b-2 for the three writes). The same
 * contract runs against `NeonTranslationStore` in `neon-translation-store.cross-organization.live.test.ts`.
 */
describeTranslationCrossOrganizationContract("FakeTranslationStore", () =>
  Promise.resolve(newFakeTranslationOrganizationWorld()),
);
