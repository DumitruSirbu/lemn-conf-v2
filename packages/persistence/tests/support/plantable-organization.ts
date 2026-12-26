import { LEMNARIA_ORGANIZATION } from "./lemnaria-organization.js";

/**
 * The first id a test may write rows for: organizations 1 and 2 are the consumer platform and Lemnaria (ADR 0151). The
 * one definition, in a module with no connection, so an offline test can import it; `test-organizations.ts` re-exports it.
 */
export const FIRST_TEST_ORGANIZATION_ID = LEMNARIA_ORGANIZATION + 1;

/**
 * Refuses any organization a test did not create, before a planter opens a connection. A module of its own, with no
 * connection in it, so an offline test can read the refusal.
 */
export function assertPlantableOrganization(organizationId: number): void {
  if (
    Number.isInteger(organizationId) &&
    organizationId >= FIRST_TEST_ORGANIZATION_ID
  ) {
    return;
  }
  throw new Error(
    `a test plants rows for a test organization (id ${String(FIRST_TEST_ORGANIZATION_ID)} or more), not ${String(organizationId)}`,
  );
}
