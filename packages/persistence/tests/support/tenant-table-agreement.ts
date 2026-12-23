import { PLATFORM_TABLES, TENANT_TABLES } from "./tenant-tables.js";

/** The `public` table of ADR 0197 decision 9, Q7 that has a not-null `organization_id` column and is not a tenant table. */
export const ORGANIZATION_COLUMN_EXCLUSION = "organization_domains";

/** The sign-up table: its `organization_id` is nullable and names an organization only once the row is consumed. */
export const SIGN_UP_COLUMN_EXCLUSION = "organization_signups";

/** Every `public` table that has an `organization_id` column and is not a tenant table, named and not read. */
export const ORGANIZATION_COLUMN_EXCLUSIONS: readonly string[] = [
  ORGANIZATION_COLUMN_EXCLUSION,
  SIGN_UP_COLUMN_EXCLUSION,
];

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
 * Every disagreement between the catalogue and the table lists, both ways (M18 W8b-3, ADR 0197 decision 1). Empty when
 * every `public` base table is a listed tenant table or a platform table, every table other than the named exclusions
 * with an `organization_id` column is a listed tenant table, and every listed tenant table has
 * `organization_id bigint not null`. Both lists are hand-written, never read from the catalogue.
 */
export function tenantTableDisagreements(
  rows: readonly CatalogueTableRow[],
  listedTables: readonly string[] = TENANT_TABLES,
  platformTables: readonly string[] = PLATFORM_TABLES,
): string[] {
  return [
    ...unlistedTablesWithOrganizationColumn(rows, listedTables),
    ...unclassifiedTablesWithoutOrganizationColumn(
      rows,
      listedTables,
      platformTables,
    ),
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
    .filter((row) => !ORGANIZATION_COLUMN_EXCLUSIONS.includes(row.tableName))
    .map(
      (row) =>
        `${row.tableName} has an organization_id column and is not a listed tenant table`,
    );
}

function unclassifiedTablesWithoutOrganizationColumn(
  rows: readonly CatalogueTableRow[],
  listedTables: readonly string[],
  platformTables: readonly string[],
): string[] {
  return rows
    .filter((row) => row.organizationId === null)
    .filter((row) => !listedTables.includes(row.tableName))
    .filter((row) => !platformTables.includes(row.tableName))
    .map(
      (row) =>
        `${row.tableName} is a base table in neither the tenant list nor the platform list`,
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
