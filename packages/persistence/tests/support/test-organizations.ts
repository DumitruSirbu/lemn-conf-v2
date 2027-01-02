import { randomBytes } from "node:crypto";

import { neon } from "@neondatabase/serverless";

import { parseOrganizationId } from "../../src/organization-directory.js";
import type { OrganizationId } from "../../src/organization-directory.js";
import { FIRST_TEST_ORGANIZATION_ID } from "./plantable-organization.js";
import {
  assertSafeSlugMarker,
  assertSafeTableIdentifier,
} from "./slug-marker-guard.js";

/** Two organizations a live suite makes for itself (ADR 0151): `kind = 'manufacturer'`, a slug of its own marker, ids from 3. */
export interface TestOrganizationPair {
  readonly a: OrganizationId;
  readonly b: OrganizationId;
}

const SLUG_RANDOM_BYTES = 5;
const TEST_ORGANIZATION_DISPLAY_NAME = "M18 live test";
/** A statement that removes test organizations cannot reach an id below `FIRST_TEST_ORGANIZATION_ID`, so organization 2 is never touched. */
export { FIRST_TEST_ORGANIZATION_ID };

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
  const slugBase = `${slugMarker}${randomSlugSuffix()}`;
  // One after the other, so `a` always holds the lower id: the files that read two rows `order by organization_id`
  // expect organization a first, and two concurrent inserts promise no order.
  const a = await insertOrganization(connectionUrl, `${slugBase}-a`);
  const b = await insertOrganization(connectionUrl, `${slugBase}-b`);
  return { a, b };
}

/** The random part of a test organization's slug, after its marker: ten hex characters, so two runs never collide. */
export function randomSlugSuffix(): string {
  return randomBytes(SLUG_RANDOM_BYTES).toString("hex");
}

/** Runs one parameterised statement and returns its rows: a pooled query, or a session's, as the caller has one. */
export type RunRowsQuery = (
  statement: string,
  values: unknown[],
) => Promise<readonly Record<string, unknown>[]>;

const INSERT_ORGANIZATION_SQL = `insert into organizations (slug, kind, display_name)
  values ($1, 'manufacturer', $2) returning id::text as id`;

/** Inserts one `manufacturer` organization through `run` and returns its id; a missing returned row throws. */
export async function insertOrganizationVia(
  run: RunRowsQuery,
  slug: string,
  displayName: string,
): Promise<OrganizationId> {
  const [row] = await run(INSERT_ORGANIZATION_SQL, [slug, displayName]);
  if (row === undefined) {
    throw new Error(
      `the organization ${slug} was inserted but returned no row`,
    );
  }
  return parseOrganizationId(row["id"]);
}

/** Inserts one test organization of `slug` (the caller's marker is already in it) and returns its id. */
export function insertOrganization(
  connectionUrl: string,
  slug: string,
): Promise<OrganizationId> {
  const sql = neon(connectionUrl);
  return insertOrganizationVia(
    async (statement, values) =>
      (await sql.query(statement, values)) as Record<string, unknown>[],
    slug,
    TEST_ORGANIZATION_DISPLAY_NAME,
  );
}

/**
 * Every table that can hold a row of an organization, children before parents, written out by hand. Each of these has
 * a foreign key to `organizations`, so an organization deleted before its rows fails with 23503.
 * `test-organization-cleanup.live.test.ts` compares this list with the catalogue in both directions, so a tenant table
 * added without a line here turns that test red. `organization_domains` is the platform host map: it
 * names an organization without stamping a tenant row. `organization_signups` is the platform sign-up table: a consumed
 * row names the organization it became, by a foreign key with no `on delete`, so the row goes before the organization.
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
  "daily_allowance_usage",
  "account_premium_passes",
  "credit_ledger_entries",
  "credit_balances",
  "payment_intents",
  "provider_events",
  "organization_settings",
  "organization_signups",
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
  extraTables.forEach(assertSafeTableIdentifier);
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
