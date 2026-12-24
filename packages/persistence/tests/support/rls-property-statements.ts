// The statements W9-1's session sends that depend on a table's grants, as pure text builders (M18 W9, D9): an unscoped
// write names no organization, and the digest of another organization's rows covers only the columns the role may read
// (a whole-row reference needs `SELECT` on every column). Kept apart from the session so an offline test can pin them
// without importing anything that opens a connection.

import type { WriteVerb } from "./rls-property-model.js";

/** What the session needs to know of a table, read from the catalogue before any run. */
export interface TableAccess {
  readonly table: string;
  /** Every column the role may read, in column order: the digest covers these and no others. */
  readonly readableColumns: readonly string[];
  readonly updatableColumn: string | undefined;
}

function quoted(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

export function unscopedStatementFor(
  access: TableAccess,
  verb: WriteVerb,
): string {
  if (verb === "delete") return `delete from ${access.table}`;
  const column = access.updatableColumn;
  if (column === undefined) {
    throw new Error(`${access.table} has no column the role may update`);
  }
  return `update ${access.table} set ${quoted(column)} = ${quoted(column)}`;
}

/** A's own rows pointed at another organization: the policy's `WITH CHECK` must refuse the new row. */
export function moveStatementFor(
  table: string,
  fromOrganization: number,
  toOrganization: number,
): string {
  return `update ${table} set organization_id = ${String(toOrganization)} where organization_id = ${String(fromOrganization)}`;
}

/** The count and an md5 over the text of every visible row's readable columns, in the order of that text. */
export function digestStatementFor(access: TableAccess): string {
  if (access.readableColumns.length === 0) {
    throw new Error(`the role may read no column of ${access.table}`);
  }
  const columns = access.readableColumns.map(quoted).join(", ");
  return `select count(*)::int as n, coalesce(md5(string_agg(r, chr(10) order by r)), '') as digest
    from (select row(${columns})::text as r from ${access.table}) as readable_rows`;
}
