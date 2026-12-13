import { neon } from "@neondatabase/serverless";
import { nanoid } from "nanoid";

import type { OrganizationId } from "../../src/organization-directory.js";
import { LEMNARIA_ORGANIZATION } from "./lemnaria-organization.js";

/**
 * Owner-credential reads and plantings for the live suites of the price dashboard's stores (the singleton rows, the
 * versions and the designs the usage reader walks), in the expand window of M18: a test organization cannot hold a
 * singleton before `0049`, so what such a suite shows of the isolation is what a **test organization's** statements
 * do against Lemnaria's rows and against log rows a second test organization holds. Every table name here is a
 * constant of this file.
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
 * move the head without writing one), found by asking the database and never by guessing: the log's revision is still
 * a global key, so only a free one can be planted under another organization.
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
