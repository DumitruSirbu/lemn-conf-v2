import { removeMarkedOrganizations } from "./test-organizations.js";
import { W6A_VERSION_PLANTING_MARKERS } from "./w6a-planting-markers.js";

/** What a marked organization's removal clears, child tables before the accounts they name. */
export const W6A_PLANTED_TABLES: readonly string[] = [
  "price_book_versions",
  "catalogue_availability_changes",
  "designs",
  "staff_audit_events",
  "account_sessions",
  "accounts",
];

/**
 * Removes what an interrupted run of any W6a planting file left, under every marker of `w6a-planting-markers.ts`. It
 * deletes only marked test organizations (ids from 3) and their rows, and never organization 2's (ADR 0151).
 */
export async function removeEveryW6aVersionPlant(
  connectionUrl: string,
): Promise<void> {
  for (const marker of W6A_VERSION_PLANTING_MARKERS) {
    await removeMarkedOrganizations(connectionUrl, marker, W6A_PLANTED_TABLES);
  }
}
