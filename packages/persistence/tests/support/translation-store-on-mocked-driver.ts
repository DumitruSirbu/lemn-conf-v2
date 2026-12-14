import { NeonTranslationStore } from "../../src/neon-translation-store.js";
import type { OrganizationId } from "../../src/organization-directory.js";
import { ScopedExecutor } from "../../src/scoped-executor.js";
import { FAKE_ORGANIZATION_A } from "./fake-organizations.js";
import { mockedScopedDriver } from "./mocked-neon-query-driver.js";
import { asNeonExecutor } from "./recording-scoped-executor.js";

/**
 * A `NeonTranslationStore` for organization A over the recording driver, handed to the executor directly so no
 * connection is opened: a test file reads what the store sends and plays the replies. The executor sends the context
 * statement (`set_config('app.org_id', …)`) first in every transaction, so a reply has one result more.
 */
export function translationStoreOnMockedDriver(
  organization: OrganizationId = FAKE_ORGANIZATION_A,
): NeonTranslationStore {
  return new NeonTranslationStore(
    asNeonExecutor(new ScopedExecutor(organization, mockedScopedDriver)),
  );
}
