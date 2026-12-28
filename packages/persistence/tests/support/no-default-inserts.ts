import { SINGLETON_TABLES } from "./m18-contract-catalogue.js";
import { INSERT_STATEMENTS, PROBE_ID } from "./tenant-insert-probes.js";
import { TENANT_TABLES } from "./tenant-tables.js";

/** One insert that names every column its table needs, except the organization. */
export interface InsertWithoutOrganization {
  readonly table: string;
  readonly statement: string;
}

const ORGANIZATION_COLUMN = "organization_id";
/** Stands where the probes put the organization's value, so that the position can be found and removed. */
const ORGANIZATION_VALUE_SENTINEL = "__ORGANIZATION_VALUE__";
const COLUMN_AT_THE_END = `, ${ORGANIZATION_COLUMN})`;
const VALUE_AT_THE_END = `, ${ORGANIZATION_VALUE_SENTINEL})`;

/**
 * The five singleton tables' seeds as `0009`, `0024`, `0025`, `0029` and `0035` wrote them before the tenant column
 * existed: the columns each table needs and no organization. No `on conflict`, so that nothing but the missing
 * organization can make one of them do nothing. The tables are the ones the application role cannot insert into, which
 * is why `tenant-insert-probes.ts` has no statement for them.
 */
const SINGLETON_INSERTS: Readonly<Record<string, string>> = {
  price_book_draft:
    "insert into price_book_draft (singleton, revision, changes) values (true, 0, '[]')",
  catalogue_availability_head:
    "insert into catalogue_availability_head (singleton, revision) values (true, 0)",
  kitchen_defaults:
    "insert into kitchen_defaults (singleton, revision, defaults) values (true, 0, '{}')",
  translation_draft:
    "insert into translation_draft (singleton, revision, changes) values (true, 0, '{}')",
  csp_report_cursor:
    "insert into csp_report_cursor (singleton, last_number) values (true, 0)",
};

/**
 * `organization_settings` (M23 W2 section 5): the columns its not-null columns and its shape checks need, and no
 * organization. The role holds only SELECT on it, so `tenant-insert-probes.ts` has no statement for it either.
 */
const ORGANIZATION_SETTINGS_INSERT =
  "insert into organization_settings (locales, default_locale, display_name) values (array['ro'], 'ro', 'A probe')";

/**
 * `account_premium_passes` (M21 W3): the account id and the expiry its checks need, and no organization. The role holds
 * only SELECT on it, so `tenant-insert-probes.ts` has no statement for it either.
 */
const ACCOUNT_PREMIUM_PASSES_INSERT = `insert into account_premium_passes (account_id, expires_at) values ('${PROBE_ID}', '2030-01-01 00:00:00+00')`;

/** The inserts written out here and not cut from a probe: the five singletons, the settings table and the pass table. */
const HAND_WRITTEN_INSERTS: Readonly<Record<string, string>> = {
  ...SINGLETON_INSERTS,
  organization_settings: ORGANIZATION_SETTINGS_INSERT,
  account_premium_passes: ACCOUNT_PREMIUM_PASSES_INSERT,
};

/**
 * For each tenant table, in `TENANT_TABLES` order, an insert that does not name `organization_id` and is shaped to pass
 * every other not-null and check, so that the organization is the only thing that can be missing. The 23 tables the
 * application role can insert into are the role's probe statements with the organization's column and value cut out;
 * the five singletons, `organization_settings` and `account_premium_passes` are written out above.
 */
export function insertsWithoutOrganization(): InsertWithoutOrganization[] {
  return TENANT_TABLES.map((table) => ({
    table,
    statement: statementWithoutOrganization(table),
  }));
}

/** The tables the singleton seeds are written for, from their own list and not from the statements. */
export function singletonTableNames(): string[] {
  return SINGLETON_TABLES.map(({ table }) => table);
}

function statementWithoutOrganization(table: string): string {
  const handWritten = HAND_WRITTEN_INSERTS[table];
  if (handWritten !== undefined) return handWritten;
  const probe = INSERT_STATEMENTS.find((entry) => entry.table === table);
  if (probe === undefined) {
    throw new Error(`no insert is written for ${table}`);
  }
  return withoutOrganization(
    table,
    probe.statement(ORGANIZATION_VALUE_SENTINEL),
  );
}

function withoutOrganization(table: string, probeStatement: string): string {
  const statement = probeStatement
    .replace(COLUMN_AT_THE_END, ")")
    .replace(VALUE_AT_THE_END, ")");
  if (
    statement.includes(ORGANIZATION_COLUMN) ||
    statement.includes(ORGANIZATION_VALUE_SENTINEL)
  ) {
    throw new Error(
      `${table}'s probe statement does not end its column list and its values with the organization, so it cannot be cut: ${probeStatement}`,
    );
  }
  return statement;
}
