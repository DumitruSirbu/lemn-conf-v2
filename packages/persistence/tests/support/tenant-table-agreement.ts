import { TENANT_TABLES } from "./tenant-tables.js";

/** The one `public` table that has an `organization_id` column and is not a tenant table (ADR 0197 decision 9, Q7). */
export const ORGANIZATION_COLUMN_EXCLUSION = "organization_domains";

const EXPECTED_ORGANIZATION_ID_TYPE = "bigint";

/**
 * One `public` base table as the catalogue reports it: `organizationId` is null when the table has no `organization_id`
 * column. A live caller builds the rows from `information_schema.columns` and `information_schema.tables`; this module
 * reads no database, so the comparison can be shown to fail offline.
 */
export interface CatalogueTableRow {
  readonly tableName: string;
  readonly organizationId: {
    readonly dataType: string;
    readonly isNullable: boolean;
  } | null;
}

/**
 * Every disagreement between the catalogue and the tenant table list, both ways (M18 W8b-3). Empty when every
 * `public` table with an `organization_id` column is listed or is the named exclusion, and every listed table has
 * `organization_id bigint not null`. The list is `TENANT_TABLES`, hand-written, never read from the catalogue.
 */
export function tenantTableDisagreements(
  rows: readonly CatalogueTableRow[],
  listedTables: readonly string[] = TENANT_TABLES,
): string[] {
  return [
    ...unlistedTablesWithOrganizationColumn(rows, listedTables),
    ...listedTables.flatMap((table) => problemsOfListedTable(table, rows)),
  ];
}

function unlistedTablesWithOrganizationColumn(
  rows: readonly CatalogueTableRow[],
  listedTables: readonly string[],
): string[] {
  return rows
    .filter((row) => row.organizationId !== null)
    .filter((row) => !listedTables.includes(row.tableName))
    .filter((row) => row.tableName !== ORGANIZATION_COLUMN_EXCLUSION)
    .map(
      (row) =>
        `${row.tableName} has an organization_id column and is not a listed tenant table`,
    );
}

function problemsOfListedTable(
  table: string,
  rows: readonly CatalogueTableRow[],
): string[] {
  const row = rows.find((candidate) => candidate.tableName === table);
  if (row === undefined)
    return [`${table} is listed and is not in the catalogue`];
  if (row.organizationId === null) {
    return [`${table} is listed and has no organization_id column`];
  }
  return [
    ...(row.organizationId.dataType === EXPECTED_ORGANIZATION_ID_TYPE
      ? []
      : [
          `${table}.organization_id is ${row.organizationId.dataType}, expected ${EXPECTED_ORGANIZATION_ID_TYPE}`,
        ]),
    ...(row.organizationId.isNullable
      ? [`${table}.organization_id is nullable, expected not null`]
      : []),
  ];
}
