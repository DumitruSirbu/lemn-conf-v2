import type { Client } from "@neondatabase/serverless";

import { rowsOf } from "./rows-of.js";

/**
 * What the live files of migrations `0061`, `0062` and `0064` to `0067` read of the tables they applied to a scratch
 * schema.
 */
interface ScratchTable {
  readonly schema: string;
  readonly table: string;
}

interface ScratchTables {
  readonly schema: string;
  readonly tables: readonly string[];
}

export interface PolicyOid {
  readonly table_name: string;
  readonly oid: string;
}

/** Columns in order, as name, type, nullability and default. */
export async function columnsOf(
  client: Client,
  { schema, table }: ScratchTable,
): Promise<unknown[][]> {
  const rows = await rowsOf(
    client,
    `select column_name, data_type, is_nullable, column_default from information_schema.columns
     where table_schema = '${schema}' and table_name = '${table}' order by ordinal_position`,
  );
  return rows.map((row) => [
    row["column_name"],
    row["data_type"],
    row["is_nullable"],
    row["column_default"],
  ]);
}

/** The foreign, primary and unique keys, by name: the only keys a table may hold, and none of them to `accounts`. */
export async function keysOf(
  client: Client,
  { schema, table }: ScratchTable,
): Promise<unknown[]> {
  return rowsOf(
    client,
    `select conname::text as name, pg_get_constraintdef(oid) as definition from pg_constraint
     where conrelid = '${schema}.${table}'::regclass and contype in ('p', 'f', 'u') order by conname`,
  );
}

/** Every row of the tables, whole, as text. */
export async function storedRows(
  client: Client,
  { schema, tables }: ScratchTables,
): Promise<unknown[]> {
  const reads = tables.map(
    (table) => `select held::text as stored from ${schema}.${table} as held`,
  );
  return rowsOf(client, `${reads.join(" union all ")} order by 1`);
}

/** Each policy's oid beside its table's name, in the order of the names. */
export async function policyOids(
  client: Client,
  { schema, tables }: ScratchTables,
): Promise<PolicyOid[]> {
  const relations = tables.map((table) => `'${schema}.${table}'::regclass`);
  const rows = await rowsOf(
    client,
    `select c.relname::text as table_name, p.oid::text as oid from pg_policy p join pg_class c on c.oid = p.polrelid
     where p.polrelid in (${relations.join(", ")}) order by c.relname`,
  );
  return rows as unknown as PolicyOid[];
}
