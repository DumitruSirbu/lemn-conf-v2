import { NeonStaffPresetStore } from "../../src/neon-staff-preset-store.js";
import type { OrganizationId } from "../../src/organization-directory.js";
import { openScopedExecutor } from "../../src/scoped-executor.js";
import { FAKE_ORGANIZATION_A } from "./fake-organizations.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./leaked-connection-markers.js";

/**
 * A `NeonStaffPresetStore` for organization A over an unreachable address: a test file that mocks
 * `@neondatabase/serverless` with the query driver reads what the store sends and plays the replies. The executor sends
 * the context statement (`set_config('app.org_id', …)`) first in every transaction, so a reply has one result more.
 */
export function staffStoreOnMockedDriver(
  organization: OrganizationId = FAKE_ORGANIZATION_A,
): NeonStaffPresetStore {
  return new NeonStaffPresetStore(
    openScopedExecutor(organization, WELL_FORMED_UNREACHABLE_VALUE),
  );
}
