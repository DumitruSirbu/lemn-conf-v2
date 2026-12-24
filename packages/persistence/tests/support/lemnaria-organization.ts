import { parseOrganizationId } from "../../src/organization-directory.js";

/**
 * Lemnaria, organization 2: the organization the existing single-organization live contracts keep running as while the
 * singleton keys are global (M18 W6a plan section 5.9, the Lemnaria arm). A test that needs two organizations makes
 * them with `createTestOrganizations` and never names this one.
 */
export const LEMNARIA_ORGANIZATION = parseOrganizationId(2);
