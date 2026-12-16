// What W9-1 reads from the catalogue before any run (M18 W9, D9), as the application role: which tables have forced row
// security, which columns the role may read (the digest of another organization's rows covers those and no more, since
// a whole-row reference needs `SELECT` on every column), and which foreign keys delete a parent's children with it.
// None of it is the behaviour under test: the catalogue and the policy are different sources.
import { openDatabase } from "../../src/open-database.js";
import type { CascadeEdges } from "./rls-property-model.js";
import type { TableAccess } from "./rls-property-statements.js";
import type { TableGrants } from "./tenant-table-grants.js";

/** The tables of `public` with row security enabled and forced, sorted as JavaScript sorts them. */
export async function tablesWithForcedRowSecurity(
  connectionUrl: string,
): Promise<string[]> {
  const rows = (await openDatabase(connectionUrl).query(`
    select c.relname::text as table_name
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relrowsecurity and c.relforcerowsecurity
    order by 1`)) as { table_name: string }[];
  return rows.map((row) => row.table_name).sort();
}

const READABLE_COLUMNS_SQL = `
  select c.relname::text as table_name, a.attname::text as column_name
  from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid
  where n.nspname = 'public' and c.relname = any($1::text[])
    and a.attnum > 0 and not a.attisdropped
    and has_column_privilege(current_user, c.oid, a.attnum, 'SELECT')
  order by c.relname, a.attnum`;

/** Each table's readable columns and updatable column, in the order of `grants`; a table without any is kept, empty. */
export async function tableAccessOf(
  connectionUrl: string,
  grants: readonly TableGrants[],
): Promise<Map<string, TableAccess>> {
  const rows = (await openDatabase(connectionUrl).query(READABLE_COLUMNS_SQL, [
    grants.map(({ table }) => table),
  ])) as { table_name: string; column_name: string }[];
  return new Map(
    grants.map(({ table, updatableColumn }) => [
      table,
      {
        table,
        updatableColumn,
        readableColumns: rows
          .filter((row) => row.table_name === table)
          .map((row) => row.column_name),
      },
    ]),
  );
}

const CASCADE_KEYS_SQL = `
  select child.relname::text as child_table, parent.relname::text as parent_table
  from pg_constraint k
    join pg_class child on child.oid = k.conrelid
    join pg_class parent on parent.oid = k.confrelid
    join pg_namespace n on n.oid = child.relnamespace
  where k.contype = 'f' and k.confdeltype = 'c' and n.nspname = 'public'
  order by 1, 2`;

/** For each parent among `tables`, its children among `tables` whose rows a delete of the parent's removes in turn. */
export async function cascadeEdgesAmong(
  connectionUrl: string,
  tables: readonly string[],
): Promise<CascadeEdges> {
  const rows = (await openDatabase(connectionUrl).query(CASCADE_KEYS_SQL)) as {
    child_table: string;
    parent_table: string;
  }[];
  const edges = new Map<string, string[]>();
  for (const { child_table, parent_table } of rows) {
    if (tables.includes(child_table) && tables.includes(parent_table)) {
      edges.set(parent_table, [
        ...(edges.get(parent_table) ?? []),
        child_table,
      ]);
    }
  }
  return edges;
}
