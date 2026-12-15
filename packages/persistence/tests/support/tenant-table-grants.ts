import { openDatabase } from "../../src/open-database.js";

/**
 * What the connection's role may do on one tenant table, read from the catalogue (`has_*_privilege`, which counts
 * `PUBLIC` and inherited roles). A refusal of an operation the role is not granted is a missing grant and not a policy,
 * so a probe is sent only where the catalogue says the grant exists (W8b-6).
 */
export interface TableGrants {
  readonly table: string;
  /** `SELECT` on any column: what `count(*)` needs. */
  readonly canSelect: boolean;
  /** `SELECT` on `organization_id`: what a `where organization_id = …` needs. */
  readonly canSelectOrganization: boolean;
  /** `INSERT` on any column. */
  readonly canInsert: boolean;
  readonly canDelete: boolean;
  /** `UPDATE` on `organization_id`: what moving a row to another organization needs. */
  readonly canMoveBetweenOrganizations: boolean;
  /** A column other than `organization_id` the role may both read and update (`set c = c` reads it), or `undefined`. */
  readonly updatableColumn: string | undefined;
}

const GRANTS_SQL = `
  select t.table_name,
    has_any_column_privilege(current_user, qualified.name, 'SELECT') as can_select,
    has_column_privilege(current_user, qualified.name, 'organization_id', 'SELECT') as can_select_organization,
    has_any_column_privilege(current_user, qualified.name, 'INSERT') as can_insert,
    has_table_privilege(current_user, qualified.name, 'DELETE') as can_delete,
    has_column_privilege(current_user, qualified.name, 'organization_id', 'UPDATE') as can_move,
    (select a.attname::text
       from pg_attribute a
       where a.attrelid = qualified.name::regclass and a.attnum > 0 and not a.attisdropped
         and a.attname <> 'organization_id'
         and has_column_privilege(current_user, a.attrelid, a.attnum, 'UPDATE')
         and has_column_privilege(current_user, a.attrelid, a.attnum, 'SELECT')
       order by a.attnum
       limit 1) as updatable_column
  from unnest($1::text[]) as t (table_name)
  cross join lateral (select 'public.' || quote_ident(t.table_name) as name) as qualified
  order by t.table_name`;

/** One row per table, in the order of `tables`; a table the catalogue does not hold is an error, never a silent gap. */
export async function tableGrantsOf(
  connectionUrl: string,
  tables: readonly string[],
): Promise<TableGrants[]> {
  const rows = (await openDatabase(connectionUrl).query(GRANTS_SQL, [
    [...tables],
  ])) as {
    table_name: string;
    can_select: boolean;
    can_select_organization: boolean;
    can_insert: boolean;
    can_delete: boolean;
    can_move: boolean;
    updatable_column: string | null;
  }[];
  return tables.map((table) => {
    const row = rows.find((candidate) => candidate.table_name === table);
    if (row === undefined) throw new Error(`the catalogue has no ${table}`);
    return {
      table,
      canSelect: row.can_select,
      canSelectOrganization: row.can_select_organization,
      canInsert: row.can_insert,
      canDelete: row.can_delete,
      canMoveBetweenOrganizations: row.can_move,
      updatableColumn: row.updatable_column ?? undefined,
    };
  });
}
