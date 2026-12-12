import { parseOrganizationId } from "../../src/organization-directory.js";

/** Two organizations a fake-backed test binds its stores to: ids from 3, so neither is organization 2. */
export const FAKE_ORGANIZATION_A = parseOrganizationId(3);
export const FAKE_ORGANIZATION_B = parseOrganizationId(4);
