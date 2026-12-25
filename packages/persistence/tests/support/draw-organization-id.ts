import { openProvisioningDatabase } from "../../src/open-provisioning-database.js";
import { parseOrganizationId } from "../../src/organization-directory.js";
import type { OrganizationId } from "../../src/organization-directory.js";
import { allocateOrganizationIdStatement } from "../../src/provisioning-link-statements.js";
import { requireProvisioningRole } from "../../src/provisioning-role.js";

/**
 * The next organization id, drawn as the store draws it (the store's statement, on the provisioning role's connection,
 * and refusing any connection whose current user or session user is not the role), for a live test that opens a batch
 * of its own. The store offers no way to mint an id.
 */
export async function drawOrganizationId(
  provisioningUrl: string,
): Promise<OrganizationId> {
  const sql = openProvisioningDatabase(provisioningUrl);
  const rows = (await allocateOrganizationIdStatement((strings, ...values) =>
    sql(strings, ...values),
  )) as Record<string, unknown>[];
  requireProvisioningRole(rows[0]?.["connected_role"]);
  requireProvisioningRole(rows[0]?.["session_role"]);
  return parseOrganizationId(rows[0]?.["organization_id"]);
}
