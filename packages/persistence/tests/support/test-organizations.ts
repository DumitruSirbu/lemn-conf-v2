import { randomBytes } from "node:crypto";

import { neon } from "@neondatabase/serverless";

import { parseOrganizationId } from "../../src/organization-directory.js";
import type { OrganizationId } from "../../src/organization-directory.js";
import { assertSafeSlugMarker } from "./slug-marker-guard.js";

/** Two organizations a live suite makes for itself (ADR 0151): `kind = 'manufacturer'`, a slug of its own marker, ids from 3. */
export interface TestOrganizationPair {
  readonly a: OrganizationId;
  readonly b: OrganizationId;
}

const SLUG_RANDOM_BYTES = 5;
/** A statement that removes test organizations cannot reach an id below this one, so organization 2 is never touched. */
export const FIRST_TEST_ORGANIZATION_ID = 3;

/**
 * Makes the pair after removing what an earlier, interrupted run of the same `slugMarker` left: a marker names one
 * suite, so a suite never sweeps another's rows. Organization 2 is never named, and a statement here cannot reach an id
 * below 3.
 */
export async function createTestOrganizations(
  connectionUrl: string,
  slugMarker: string,
): Promise<TestOrganizationPair> {
  assertSafeSlugMarker(slugMarker);
  await removeMarkedOrganizations(connectionUrl, slugMarker);
  const slugBase = `${slugMarker}${randomBytes(SLUG_RANDOM_BYTES).toString("hex")}`;
  const [a, b] = await Promise.all(
    ["a", "b"].map((suffix) =>
      insertOrganization(connectionUrl, `${slugBase}-${suffix}`),
    ),
  );
  if (a === undefined || b === undefined) {
    throw new Error("the test organizations were not created");
  }
  return { a, b };
}

async function insertOrganization(
  connectionUrl: string,
  slug: string,
): Promise<OrganizationId> {
  const rows = (await neon(connectionUrl)`
    insert into organizations (slug, kind, display_name)
    values (${slug}, 'manufacturer', 'M18 live test')
    returning id::text as id
  `) as { id: string }[];
  return parseOrganizationId(rows[0]?.id);
}

/**
 * Every table that can hold a row of an organization, children before parents, written out by hand. Each of these has
 * a foreign key to `organizations`, so an organization deleted before its rows fails with 23503.
 * `test-organization-cleanup.live.test.ts` compares this list with the catalogue in both directions, so a tenant table
 * added without a line here turns that test red. `organization_domains` is the platform host map: it
 * names an organization without stamping a tenant row.
 *
 * The one real dependency is `staff_change_digest_entries` before `staff_change_digest_rounds` (`no action`); the
 * other composite foreign keys cascade, and their children are still listed before their parents.
 */
export const ORGANIZATION_CLEANUP_TABLES: readonly string[] = [
  "staff_change_digest_entries",
  "staff_change_digest_rounds",
  "contact_submission_views",
  "contact_submissions",
  "design_price_notices",
  "design_staff_seen",
  "design_request_states",
  "design_notes",
  "design_share_links",
  "design_thumbnails",
  "designs",
  "account_email_tokens",
  "account_sessions",
  "accounts",
  "staff_audit_events",
  "price_book_versions",
  "price_book_draft",
  "catalogue_availability_head",
  "catalogue_availability_changes",
  "kitchen_defaults",
  "preset_working_copies",
  "presets",
  "translation_versions",
  "translation_draft",
  "rate_limit_counters",
  "csp_reports",
  "csp_report_cursor",
  "organization_domains",
];

/**
 * Removes every row the marked organizations hold in any tenant table, then the organizations themselves, in one
 * transaction. A statement here names only organizations whose slug starts with the marker and whose id is 3 or more,
 * so it cannot reach organization 2 or any row of a production user (ADR 0151).
 *
 * `ORGANIZATION_CLEANUP_TABLES` is always cleared in full, so a caller's partial list can no longer leave orphans.
 * A table in `extraTables` that the list does not name is cleared after it. A marker that is empty, shorter than five
 * characters or holds a `like` wildcard or backslash is refused before any query (`slug-marker-guard.ts`).
 */
export async function removeMarkedOrganizations(
  connectionUrl: string,
  slugMarker: string,
  extraTables: readonly string[] = [],
): Promise<void> {
  assertSafeSlugMarker(slugMarker);
  const pattern = `${slugMarker}%`;
  const tables = [
    ...ORGANIZATION_CLEANUP_TABLES,
    ...extraTables.filter(
      (table) => !ORGANIZATION_CLEANUP_TABLES.includes(table),
    ),
  ];
  const markedOrganizationIds = `select id from organizations where slug like $1 and id >= ${String(FIRST_TEST_ORGANIZATION_ID)}`;
  await neon(connectionUrl).transaction((transaction) => [
    ...tables.map((table) =>
      transaction.query(
        `delete from ${table} where organization_id in (${markedOrganizationIds})`,
        [pattern],
      ),
    ),
    transaction.query(
      `delete from organizations where slug like $1 and id >= ${String(FIRST_TEST_ORGANIZATION_ID)}`,
      [pattern],
    ),
  ]);
}
