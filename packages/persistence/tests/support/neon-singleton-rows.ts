import { neon } from "@neondatabase/serverless";
import { nanoid } from "nanoid";

import type { OrganizationId } from "../../src/organization-directory.js";
import { LEMNARIA_ORGANIZATION } from "./lemnaria-organization.js";

/**
 * Owner-credential reads and plantings for the live suites of the price dashboard's stores (the singleton rows, the
 * versions and the designs the usage reader walks). Since `0049` a test organization holds its own draft, head and
 * defaults, which `plantSingletonRows` plants as P2's onboarding will; a suite that leaves an organization without
 * them shows what a store answers for a missing row. Every table name here is a constant of this file.
 */

const FREE_REVISIONS_WANTED = 2;

type RowsTable =
  | "catalogue_availability_head"
  | "catalogue_availability_changes"
  | "kitchen_defaults"
  | "staff_audit_events"
  | "price_book_draft"
  | "price_book_versions"
  | "designs";

const ORDER_OF: Readonly<Record<RowsTable, string>> = {
  catalogue_availability_head: "t.organization_id",
  catalogue_availability_changes: "t.revision",
  kitchen_defaults: "t.organization_id",
  staff_audit_events: "t.id",
  price_book_draft: "t.organization_id",
  price_book_versions: "t.sequence_number",
  designs: "t.id",
};

/** The organization's rows of one table as `row_to_json` writes them, one text, equal exactly when nothing changed. */
export async function rowsOfOrganizationAsJson(
  connectionUrl: string,
  table: RowsTable,
  organizationId: OrganizationId,
): Promise<string> {
  const rows = (await neon(connectionUrl).query(
    `select coalesce(json_agg(row_to_json(t) order by ${ORDER_OF[table]}), '[]'::json)::text as rows
     from ${table} t where t.organization_id = $1::bigint`,
    [organizationId],
  )) as { rows: string }[];
  return rows[0]?.rows ?? "";
}

/** How many rows the organization holds in the table: the figure a read-back asserts is above zero before it
 * compares. */
export async function rowCountOfOrganization(
  connectionUrl: string,
  table: RowsTable,
  organizationId: OrganizationId,
): Promise<number> {
  const rows = (await neon(connectionUrl).query(
    `select count(*)::int as n from ${table} where organization_id = $1::bigint`,
    [organizationId],
  )) as { n: number }[];
  return rows[0]?.n ?? 0;
}

/** Lemnaria's availability head, as text: the revision Lemnaria's statements compare against. */
export async function lemnariaHeadRevision(
  connectionUrl: string,
): Promise<string> {
  const rows = (await neon(connectionUrl)`
    select revision::text as revision from catalogue_availability_head
    where organization_id = ${LEMNARIA_ORGANIZATION}::bigint
  `) as { revision: string }[];
  const [row] = rows;
  if (row === undefined)
    throw new Error("Lemnaria's availability head is absent");
  return row.revision;
}

/** Lemnaria's kitchen defaults revision, as text. */
export async function lemnariaDefaultsRevision(
  connectionUrl: string,
): Promise<string> {
  const rows = (await neon(connectionUrl)`
    select revision::text as revision from kitchen_defaults
    where organization_id = ${LEMNARIA_ORGANIZATION}::bigint
  `) as { revision: string }[];
  const [row] = rows;
  if (row === undefined) throw new Error("Lemnaria's defaults row is absent");
  return row.revision;
}

/**
 * Revisions at or below Lemnaria's head that no log row holds (a defaults save and a publish that creates no item
 * move the head without writing one), found by asking the database and never by guessing. Since `0049` the log's key
 * is `(organization_id, revision)`, so any revision could be planted under another organization; a free one is chosen
 * so that a planted row is told from Lemnaria's own by its organization alone, never by a number Lemnaria holds.
 */
export async function freeRevisionsBelowLemnariasHead(
  connectionUrl: string,
): Promise<string[]> {
  const rows = (await neon(connectionUrl)`
    select g::text as revision
    from generate_series(1, (select revision from catalogue_availability_head
      where organization_id = ${LEMNARIA_ORGANIZATION}::bigint)) g
    where not exists (select 1 from catalogue_availability_changes c where c.revision = g)
    order by g desc
    limit ${FREE_REVISIONS_WANTED}
  `) as { revision: string }[];
  return rows.map((row) => row.revision);
}

/**
 * One switched-off material of `organizationId` per revision, planted as the owner at those revisions. Each item id is
 * minted here, so an unscoped read of Lemnaria's log would show it as switched off.
 */
export async function plantSwitchedOffMaterials(
  connectionUrl: string,
  organizationId: OrganizationId,
  revisions: readonly string[],
): Promise<string[]> {
  const itemIds: string[] = [];
  for (const revision of revisions) {
    const itemId = `item-${nanoid(10)}`;
    itemIds.push(itemId);
    await neon(connectionUrl)`
      insert into catalogue_availability_changes
        (organization_id, revision, item_kind, item_id, active, changed_by_account_id)
      values (${organizationId}::bigint, ${revision}::bigint, 'material', ${itemId}, false, ${nanoid()})
    `;
  }
  return itemIds;
}

/** What an organization's three singleton rows are at the start, as `0009`, `0024`, `0025` and `0029` seeded them. */
const SINGLETON_ROWS_AT_START = [
  {
    table: "price_book_draft",
    plant: (url: string, organizationId: OrganizationId) =>
      neon(url)`
        insert into price_book_draft (organization_id, singleton, revision, changes)
        values (${organizationId}::bigint, true, 0, '[]'::jsonb)
      `,
  },
  {
    table: "catalogue_availability_head",
    plant: (url: string, organizationId: OrganizationId) =>
      neon(url)`
        insert into catalogue_availability_head (organization_id, singleton, revision)
        values (${organizationId}::bigint, true, 0)
      `,
  },
  {
    table: "kitchen_defaults",
    plant: (url: string, organizationId: OrganizationId) =>
      neon(url)`
        insert into kitchen_defaults (organization_id, singleton, revision, defaults)
        values (${organizationId}::bigint, true, 0, '{}'::jsonb)
      `,
  },
] as const;

/**
 * Plants the organization's draft, head and defaults as the owner, the rows P2's onboarding will seed, and asserts
 * that each table now holds exactly one of them for it: a test that reads a singleton back never reads an empty plant.
 */
export async function plantSingletonRows(
  connectionUrl: string,
  organizationId: OrganizationId,
): Promise<void> {
  for (const { table, plant } of SINGLETON_ROWS_AT_START) {
    await plant(connectionUrl, organizationId);
    const planted = await rowCountOfOrganization(
      connectionUrl,
      table,
      organizationId,
    );
    if (planted !== 1) {
      throw new Error(
        `plantSingletonRows left ${String(planted)} rows in ${table}, not 1.`,
      );
    }
  }
}
