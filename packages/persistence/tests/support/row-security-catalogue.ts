import type { Client } from "@neondatabase/serverless";

import { rowsOf } from "./rows-of.js";
import type { CatalogueTableRow } from "./tenant-table-agreement.js";

/** The schema every tenant table lives in. The readers take the schema as an argument so a plant can be read in `pg_temp`. */
export const PUBLIC_SCHEMA = "public";

/** The policy's name on every tenant table (ADR 0197 decision 2). */
export const POLICY_NAME = "organization_isolation";

/**
 * What `pg_policies.qual` and `with_check` show on PostgreSQL 18 for the policy, measured on `lemn_conf_m18_w8a`
 * (W8b plan section 3.3). Written out here by hand: it is compared character for character, never read from `0054`.
 */
export const MEASURED_POLICY_TEXT = `(organization_id = ( SELECT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::bigint AS "nullif"))`;

/** A `public` table's row-security flags, from `pg_class`. */
export interface RowSecurityTableRow {
  readonly tableName: string;
  readonly isEnabled: boolean;
  readonly isForced: boolean;
}

/** A policy as `pg_policies` reports it. */
export interface PolicyRow {
  readonly tableName: string;
  readonly policyName: string;
  readonly command: string;
  readonly permissive: string;
  readonly roles: readonly string[];
  readonly qual: string | null;
  readonly withCheck: string | null;
}

/** A policy with its object id and its text as `pg_get_expr` deparses it, for comparing two reads of one database. */
export interface PolicyIdentity {
  readonly tableName: string;
  readonly policyName: string;
  readonly oid: string;
  readonly qual: string | null;
  readonly withCheck: string | null;
}

/** One table's `organization_id` column as `pg_attribute` and `pg_attrdef` report it. Absent from the rows when the table has none. */
export interface OrganizationIdColumnRow {
  readonly tableName: string;
  readonly isNullable: boolean;
  /** `pg_get_expr` of the column's default, or null when it has none. */
  readonly defaultExpression: string | null;
}

export interface RowSecurityCatalogue {
  readonly tables: readonly RowSecurityTableRow[];
  readonly policies: readonly PolicyRow[];
}

const TABLES_SQL = `
  select c.relname as table_name, c.relrowsecurity as is_enabled, c.relforcerowsecurity as is_forced
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = $1 and c.relkind in ('r', 'p')
  order by c.relname`;

const POLICIES_SQL = `
  select tablename as table_name, policyname as policy_name, cmd as command, permissive,
    roles::text[] as roles, qual, with_check
  from pg_policies
  where schemaname = $1
  order by tablename, policyname`;

const POLICY_IDENTITIES_SQL = `
  select c.relname as table_name, p.polname::text as policy_name, p.oid::text as oid,
    pg_get_expr(p.polqual, p.polrelid) as qual, pg_get_expr(p.polwithcheck, p.polrelid) as with_check
  from pg_policy p
  join pg_class c on c.oid = p.polrelid
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = $1
  order by c.relname, p.polname`;

/**
 * Every base table of a schema with its `organization_id` column, if any: W8b-3's rows, built from the live catalogue.
 * A temporary table is `LOCAL TEMPORARY` there, so it is admitted for the `pg_temp` plants; `public` holds none.
 */
const ORGANIZATION_TABLES_SQL = `
  select t.table_name, c.data_type, c.is_nullable
  from information_schema.tables t
  left join information_schema.columns c
    on c.table_schema = t.table_schema and c.table_name = t.table_name and c.column_name = 'organization_id'
  where t.table_schema = $1 and t.table_type in ('BASE TABLE', 'LOCAL TEMPORARY')
  order by t.table_name`;

/**
 * Every table of a schema that has an `organization_id` column, with its nullability and default (W9-3). Read from
 * `pg_attribute` and `pg_attrdef` rather than `information_schema`, which hides a column the role has no privilege on.
 */
const ORGANIZATION_ID_COLUMNS_SQL = `
  select c.relname as table_name, not a.attnotnull as is_nullable,
    pg_get_expr(d.adbin, d.adrelid) as default_expression
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  join pg_attribute a on a.attrelid = c.oid and a.attname = 'organization_id' and a.attnum > 0 and not a.attisdropped
  left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  where n.nspname = $1 and c.relkind in ('r', 'p')
  order by c.relname`;

export async function readRowSecurityCatalogue(
  client: Client,
  schema: string = PUBLIC_SCHEMA,
): Promise<RowSecurityCatalogue> {
  const tables = await rowsOf(client, TABLES_SQL, [schema]);
  const policies = await rowsOf(client, POLICIES_SQL, [schema]);
  return {
    tables: tables.map((row) => ({
      tableName: String(row["table_name"]),
      isEnabled: row["is_enabled"] === true,
      isForced: row["is_forced"] === true,
    })),
    policies: policies.map((row) => ({
      tableName: String(row["table_name"]),
      policyName: String(row["policy_name"]),
      command: String(row["command"]),
      permissive: String(row["permissive"]),
      roles: (row["roles"] as string[] | null) ?? [],
      qual: textOrNull(row["qual"]),
      withCheck: textOrNull(row["with_check"]),
    })),
  };
}

export async function readPolicyIdentities(
  client: Client,
  schema: string = PUBLIC_SCHEMA,
): Promise<PolicyIdentity[]> {
  const rows = await rowsOf(client, POLICY_IDENTITIES_SQL, [schema]);
  return rows.map((row) => ({
    tableName: String(row["table_name"]),
    policyName: String(row["policy_name"]),
    oid: String(row["oid"]),
    qual: textOrNull(row["qual"]),
    withCheck: textOrNull(row["with_check"]),
  }));
}

export async function readOrganizationColumnRows(
  client: Client,
  schema: string = PUBLIC_SCHEMA,
): Promise<CatalogueTableRow[]> {
  const rows = await rowsOf(client, ORGANIZATION_TABLES_SQL, [schema]);
  return rows.map((row) => {
    const dataType = textOrNull(row["data_type"]);
    return {
      tableName: String(row["table_name"]),
      organizationId:
        dataType === null
          ? null
          : { dataType, isNullable: row["is_nullable"] === "YES" },
    };
  });
}

export async function readOrganizationIdColumns(
  client: Client,
  schema: string = PUBLIC_SCHEMA,
): Promise<OrganizationIdColumnRow[]> {
  const rows = await rowsOf(client, ORGANIZATION_ID_COLUMNS_SQL, [schema]);
  return rows.map((row) => ({
    tableName: String(row["table_name"]),
    isNullable: row["is_nullable"] === true,
    defaultExpression: textOrNull(row["default_expression"]),
  }));
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/**
 * Every way the catalogue differs from "each listed table has row security enabled and forced and exactly one policy
 * `organization_isolation`, permissive, for all commands to public, whose `using` and `with check` are the measured
 * text; and no other table has row security or a policy" (W8b-5, W8-2). Empty when nothing differs. Pure, so the
 * offline arms can show each difference is reported.
 */
export function rowSecurityDisagreements(
  catalogue: RowSecurityCatalogue,
  listedTables: readonly string[],
): string[] {
  return [
    ...listedTables.flatMap((table) => problemsOfListedTable(table, catalogue)),
    ...unlistedTablesWithRowSecurity(catalogue, listedTables),
    ...policiesOnUnlistedTables(catalogue, listedTables),
  ];
}

function problemsOfListedTable(
  table: string,
  { tables, policies }: RowSecurityCatalogue,
): string[] {
  const row = tables.find((candidate) => candidate.tableName === table);
  if (row === undefined)
    return [`${table} is listed and is not in the catalogue`];
  return [
    ...(row.isEnabled ? [] : [`${table} does not have row security enabled`]),
    ...(row.isForced ? [] : [`${table} does not have row security forced`]),
    ...problemsOfPoliciesOn(
      table,
      policies.filter((policy) => policy.tableName === table),
    ),
  ];
}

function problemsOfPoliciesOn(
  table: string,
  policies: readonly PolicyRow[],
): string[] {
  const [only, ...others] = policies;
  if (only === undefined) return [`${table} has no policy`];
  if (others.length > 0) {
    return [
      `${table} has ${String(policies.length)} policies, expected exactly one: ${policies.map((policy) => policy.policyName).join(", ")}`,
    ];
  }
  return problemsOfPolicy(table, only);
}

function problemsOfPolicy(table: string, policy: PolicyRow): string[] {
  const expectations: [string, string, string][] = [
    ["policy name", policy.policyName, POLICY_NAME],
    ["command", policy.command, "ALL"],
    ["permissiveness", policy.permissive, "PERMISSIVE"],
    ["roles", policy.roles.join(","), "public"],
    ["using text", String(policy.qual), MEASURED_POLICY_TEXT],
    ["with check text", String(policy.withCheck), MEASURED_POLICY_TEXT],
  ];
  return expectations
    .filter(([, found, expected]) => found !== expected)
    .map(
      ([what, found, expected]) =>
        `${table}'s ${what} is ${JSON.stringify(found)}, expected ${JSON.stringify(expected)}`,
    );
}

function unlistedTablesWithRowSecurity(
  { tables }: RowSecurityCatalogue,
  listedTables: readonly string[],
): string[] {
  return tables
    .filter((row) => !listedTables.includes(row.tableName))
    .filter((row) => row.isEnabled || row.isForced)
    .map((row) => `${row.tableName} is not listed and has row security`);
}

function policiesOnUnlistedTables(
  { policies }: RowSecurityCatalogue,
  listedTables: readonly string[],
): string[] {
  return policies
    .filter((policy) => !listedTables.includes(policy.tableName))
    .map(
      (policy) =>
        `${policy.tableName} is not listed and has the policy ${policy.policyName}`,
    );
}

/**
 * Every listed table whose `organization_id` is missing, nullable or has a default (M-4, W9-3, ADR 0197 decision 2): after
 * `0055` a statement that does not name its organization must fail rather than land in one. Empty when nothing differs.
 * A sibling of `rowSecurityDisagreements`, which other live files still call alone and whose meaning does not change.
 */
export function organizationIdColumnDisagreements(
  columns: readonly OrganizationIdColumnRow[],
  listedTables: readonly string[],
): string[] {
  return listedTables.flatMap((table) => {
    const column = columns.find((candidate) => candidate.tableName === table);
    if (column === undefined) {
      return [`${table} is listed and has no organization_id column`];
    }
    return [
      ...(column.isNullable
        ? [`${table}.organization_id is nullable, expected not null`]
        : []),
      ...(column.defaultExpression === null
        ? []
        : [
            `${table}.organization_id has a default (${column.defaultExpression}), expected none`,
          ]),
    ];
  });
}
