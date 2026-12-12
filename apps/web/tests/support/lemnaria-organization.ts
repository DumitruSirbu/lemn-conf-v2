import type { OrganizationId } from "@lemnaria/persistence";

/**
 * Organization 2, the one that resolves in P1, as a test names it. The only place a test makes an id by a type-only
 * cast: `parseOrganizationId` is not on the persistence index (W3 ruling h), so nothing else may mint one.
 */
export const LEMNARIA_ORGANIZATION_ID = 2 as OrganizationId;
