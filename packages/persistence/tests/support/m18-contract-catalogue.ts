import type { Client } from "@neondatabase/serverless";

/**
 * What the M18 contract (migrations 0048 to 0053) leaves in the catalogue of one schema, read as data and judged
 * against lists written out by hand. Parameterised by schema, so the rehearsal reads a scratch schema and the live
 * apply (S2b) reads `public` with the same functions.
 *
 * Every expected list below is written here and read from no migration: a check whose expectation comes from the file
 * it checks cannot fail (engineering-conventions, *Three guards that look thorough and cannot fail*).
 */

export interface ConstraintRow {
  readonly table: string;
  readonly name: string;
  readonly type: string;
  readonly columns: string | null;
  readonly referencedTable: string | null;
  readonly referencedColumns: string | null;
  readonly onDelete: string;
  readonly isValidated: boolean;
  readonly supportingIndex: string | null;
}

export interface IndexRow {
  readonly table: string;
  readonly name: string;
  readonly isPrimary: boolean;
  readonly isUnique: boolean;
  readonly isValid: boolean;
  readonly columns: string;
  readonly predicate: string | null;
}

export interface NotNullRow {
  readonly table: string;
  readonly column: string;
  readonly isNotNull: boolean;
}

export interface CatalogueSnapshot {
  readonly constraints: readonly ConstraintRow[];
  readonly indexes: readonly IndexRow[];
  readonly notNullColumns: readonly NotNullRow[];
  readonly tablesWithOrganizationId: readonly string[];
}

/** The tables the contract leaves with an `organization_id` and no tenant rows: a platform host map (0036). */
const ORGANIZATION_DOMAINS = "organization_domains";

/** `confdeltype` as the catalogue spells it. */
const CASCADE = "c";
const NO_ACTION = "a";

const ORGANIZATION_COLUMN = "organization_id";

const COLUMN_NAMES_OF_KEY = (
  keyColumn: string,
  ownerColumn: string,
): string => `
  (select string_agg(att.attname, ',' order by key.ordinal)
     from unnest(${keyColumn}) with ordinality as key(attnum, ordinal)
     join pg_attribute att on att.attrelid = ${ownerColumn} and att.attnum = key.attnum)`;

const CONSTRAINTS_SQL = `
  select rel.relname as table_name, con.conname as name, con.contype::text as type,
    ${COLUMN_NAMES_OF_KEY("con.conkey", "con.conrelid")} as columns,
    parent.relname as referenced_table,
    ${COLUMN_NAMES_OF_KEY("con.confkey", "con.confrelid")} as referenced_columns,
    con.confdeltype::text as on_delete, con.convalidated as is_validated, supporting.relname as supporting_index
  from pg_constraint con
  join pg_class rel on rel.oid = con.conrelid
  left join pg_class parent on parent.oid = con.confrelid
  left join pg_class supporting on supporting.oid = con.conindid
  where con.connamespace = $1::regnamespace
  order by rel.relname, con.conname`;

const INDEXES_SQL = `
  select tbl.relname as table_name, idx.relname as name, i.indisprimary as is_primary, i.indisunique as is_unique,
    i.indisvalid as is_valid,
    ${COLUMN_NAMES_OF_KEY("i.indkey::int2[]", "i.indrelid")} as columns,
    pg_get_expr(i.indpred, i.indrelid) as predicate
  from pg_index i
  join pg_class idx on idx.oid = i.indexrelid
  join pg_class tbl on tbl.oid = i.indrelid
  where tbl.relnamespace = $1::regnamespace
  order by tbl.relname, idx.relname`;

const NOT_NULL_SQL = `
  select c.relname as table_name, a.attname as column_name, a.attnotnull as is_not_null
  from pg_attribute a join pg_class c on c.oid = a.attrelid
  where c.relnamespace = $1::regnamespace and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
  order by c.relname, a.attname`;

const TABLES_WITH_ORGANIZATION_ID_SQL = `
  select c.relname as table_name
  from pg_attribute a join pg_class c on c.oid = a.attrelid
  where c.relnamespace = $1::regnamespace and c.relkind = 'r' and a.attname = '${ORGANIZATION_COLUMN}'
    and not a.attisdropped
  order by c.relname`;

type RawRow = Record<string, unknown>;

export async function catalogueSnapshotOf(
  client: Client,
  schema: string,
): Promise<CatalogueSnapshot> {
  const read = async (sql: string): Promise<RawRow[]> =>
    (await client.query(sql, [schema])).rows as RawRow[];
  const [constraints, indexes, notNull, organizationTables] = [
    await read(CONSTRAINTS_SQL),
    await read(INDEXES_SQL),
    await read(NOT_NULL_SQL),
    await read(TABLES_WITH_ORGANIZATION_ID_SQL),
  ];
  return {
    constraints: constraints.map(asConstraintRow),
    indexes: indexes.map(asIndexRow),
    notNullColumns: notNull.map(asNotNullRow),
    tablesWithOrganizationId: organizationTables.map((row) =>
      String(row["table_name"]),
    ),
  };
}

function asConstraintRow(row: RawRow): ConstraintRow {
  return {
    table: String(row["table_name"]),
    name: String(row["name"]),
    type: String(row["type"]),
    columns: textOrNull(row["columns"]),
    referencedTable: textOrNull(row["referenced_table"]),
    referencedColumns: textOrNull(row["referenced_columns"]),
    onDelete: String(row["on_delete"]),
    isValidated: row["is_validated"] === true,
    supportingIndex: textOrNull(row["supporting_index"]),
  };
}

function asIndexRow(row: RawRow): IndexRow {
  return {
    table: String(row["table_name"]),
    name: String(row["name"]),
    isPrimary: row["is_primary"] === true,
    isUnique: row["is_unique"] === true,
    isValid: row["is_valid"] === true,
    columns: String(row["columns"]),
    predicate: textOrNull(row["predicate"]),
  };
}

function asNotNullRow(row: RawRow): NotNullRow {
  return {
    table: String(row["table_name"]),
    column: String(row["column_name"]),
    isNotNull: row["is_not_null"] === true,
  };
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Hand-written expectations (plan M18-W8a §3, W8a-5, W8a-6, W8a-7, W8a-10)
// ---------------------------------------------------------------------------------------------------------------------

export interface ExpectedCompositeForeignKey {
  readonly name: string;
  readonly table: string;
  readonly columns: string;
  readonly parent: string;
  readonly parentColumns: string;
  readonly onDelete: string;
}

/** The six foreign keys the contract adds between tenant tables, each carrying the organization (ADR 0197 decision 10). */
export const EXPECTED_COMPOSITE_FOREIGN_KEYS: readonly ExpectedCompositeForeignKey[] =
  [
    {
      name: "design_share_links_organization_design_fkey",
      table: "design_share_links",
      columns: "organization_id,design_id",
      parent: "designs",
      parentColumns: "organization_id,id",
      onDelete: CASCADE,
    },
    {
      name: "design_thumbnails_organization_design_fkey",
      table: "design_thumbnails",
      columns: "organization_id,design_id",
      parent: "designs",
      parentColumns: "organization_id,id",
      onDelete: CASCADE,
    },
    {
      name: "account_sessions_organization_account_fkey",
      table: "account_sessions",
      columns: "organization_id,account_id",
      parent: "accounts",
      parentColumns: "organization_id,id",
      onDelete: CASCADE,
    },
    {
      name: "account_email_tokens_organization_account_fkey",
      table: "account_email_tokens",
      columns: "organization_id,account_id",
      parent: "accounts",
      parentColumns: "organization_id,id",
      onDelete: CASCADE,
    },
    {
      name: "contact_submission_views_organization_request_fkey",
      table: "contact_submission_views",
      columns: "organization_id,client_request_id",
      parent: "contact_submissions",
      parentColumns: "organization_id,client_request_id",
      onDelete: CASCADE,
    },
    {
      name: "staff_change_digest_entries_organization_day_fkey",
      table: "staff_change_digest_entries",
      columns: "organization_id,day_key",
      parent: "staff_change_digest_rounds",
      parentColumns: "organization_id,day_key",
      onDelete: NO_ACTION,
    },
  ];

/** The tables of ADR 0197 decision 10 that gain no foreign key but the one to `organizations`. */
export const SHAPE_CHECKED_TABLES: readonly string[] = [
  "design_notes",
  "design_request_states",
  "design_staff_seen",
  "design_price_notices",
  "preset_working_copies",
  "staff_audit_events",
];

export interface PromotedPrimaryKey {
  readonly table: string;
  readonly name: string;
  readonly columns: string;
}

/** The eleven primary keys the contract promotes from a unique index, each keeping the index's name (D2). */
export const PROMOTED_PRIMARY_KEYS: readonly PromotedPrimaryKey[] = [
  {
    table: "price_book_draft",
    name: "price_book_draft_organization_unique",
    columns: "organization_id",
  },
  {
    table: "catalogue_availability_head",
    name: "catalogue_availability_head_organization_unique",
    columns: "organization_id",
  },
  {
    table: "kitchen_defaults",
    name: "kitchen_defaults_organization_unique",
    columns: "organization_id",
  },
  {
    table: "catalogue_availability_changes",
    name: "catalogue_availability_changes_organization_revision_unique",
    columns: "organization_id,revision",
  },
  {
    table: "translation_versions",
    name: "translation_versions_organization_id_unique",
    columns: "organization_id,id",
  },
  {
    table: "translation_draft",
    name: "translation_draft_organization_unique",
    columns: "organization_id",
  },
  {
    table: "contact_submissions",
    name: "contact_submissions_organization_client_request_id_unique",
    columns: "organization_id,client_request_id",
  },
  {
    table: "staff_change_digest_entries",
    name: "staff_change_digest_entries_organization_day_design_unique",
    columns: "organization_id,day_key,design_id",
  },
  {
    table: "staff_change_digest_rounds",
    name: "staff_change_digest_rounds_organization_day_key_unique",
    columns: "organization_id,day_key",
  },
  {
    table: "csp_reports",
    name: "csp_reports_organization_slot_unique",
    columns: "organization_id,slot",
  },
  {
    table: "csp_report_cursor",
    name: "csp_report_cursor_organization_unique",
    columns: "organization_id",
  },
];

/** Constraints that exist before the contract and must not exist after it (W8a-5, and the six replaced foreign keys). */
export const DROPPED_CONSTRAINT_NAMES: readonly string[] = [
  "accounts_email_normal_form_is_unique",
  "price_book_draft_pkey",
  "catalogue_availability_head_pkey",
  "kitchen_defaults_pkey",
  "price_book_versions_sequence_number_is_unique",
  "catalogue_availability_changes_pkey",
  "translation_versions_sequence_number_is_unique",
  "translation_versions_pkey",
  "translation_draft_pkey",
  "contact_submissions_pkey",
  "contact_submissions_reference_is_unique",
  "staff_change_digest_rounds_pkey",
  "staff_change_digest_entries_pkey",
  "csp_reports_pkey",
  "csp_report_cursor_pkey",
  "design_share_links_design_id_fkey",
  "design_thumbnails_design_id_fkey",
  "account_sessions_account_id_fkey",
  "account_email_tokens_account_id_fkey",
  "contact_submission_views_client_request_id_fkey",
  "staff_change_digest_entries_day_key_fkey",
];

export const DROPPED_INDEX_NAMES: readonly string[] = [
  "presets_sort_position_unique",
];

/** Unique indexes the contract leaves as plain indexes: they are what a violation names, and they are not constraints. */
export const SURVIVING_UNIQUE_INDEXES: readonly {
  readonly table: string;
  readonly name: string;
}[] = [
  { table: "accounts", name: "accounts_organization_email_normal_form_unique" },
  { table: "accounts", name: "accounts_organization_id_unique" },
  { table: "designs", name: "designs_organization_id_unique" },
  {
    table: "price_book_versions",
    name: "price_book_versions_organization_sequence_number_unique",
  },
  {
    table: "translation_versions",
    name: "translation_versions_organization_sequence_number_unique",
  },
  {
    table: "contact_submissions",
    name: "contact_submissions_organization_reference_unique",
  },
  // Partial, so it cannot be promoted: it stays the per-organization preset sort key as an index.
  {
    table: "presets",
    name: "presets_organization_sort_position_unique",
  },
];

export interface SingletonTable {
  readonly table: string;
  readonly checkName: string;
}

/** The five tables whose `singleton` column must be `not null` with its `check (singleton)` once its primary key is gone. */
export const SINGLETON_TABLES: readonly SingletonTable[] = [
  {
    table: "price_book_draft",
    checkName: "price_book_draft_is_one_row",
  },
  {
    table: "catalogue_availability_head",
    checkName: "catalogue_availability_head_is_one_row",
  },
  { table: "kitchen_defaults", checkName: "kitchen_defaults_is_one_row" },
  { table: "translation_draft", checkName: "translation_draft_is_one_row" },
  { table: "csp_report_cursor", checkName: "csp_report_cursor_is_one_row" },
];

const SINGLETON_COLUMN = "singleton";

// ---------------------------------------------------------------------------------------------------------------------
// Findings: each function answers a list of what is wrong, and `[]` when nothing is
// ---------------------------------------------------------------------------------------------------------------------

/**
 * W8a-6 (W8-1), both directions: tenant tables, their organization foreign keys, and the six composites. The caller
 * names the tenant tables the snapshot is meant to hold: a scratch schema stopped at `0053` holds M18's 27, and `public`
 * holds the live list, so neither list alone is right for both.
 *
 * `platformTablesWithAKey` names the platform tables, besides the host map, that carry an `organization_id` and a plain
 * foreign key to `organizations` of their own (`organization_signups`, whose column is nullable). Each is held to the
 * tenant tables' key (its name, no `on delete`) and is the only other table allowed one. A scratch schema stopped at
 * `0053` names none.
 */
export function foreignKeyCensusFindings(
  snapshot: CatalogueSnapshot,
  tenantTables: readonly string[],
  platformTablesWithAKey: readonly string[] = [],
): string[] {
  const foreignKeys = snapshot.constraints.filter(({ type }) => type === "f");
  const keyedTables = [...tenantTables, ...platformTablesWithAKey];
  return [
    ...organizationColumnFindings(
      snapshot.tablesWithOrganizationId,
      keyedTables,
    ),
    ...organizationForeignKeyFindings(foreignKeys, keyedTables),
    ...compositeForeignKeyFindings(foreignKeys, tenantTables),
    ...organizationDomainsFindings(foreignKeys, keyedTables),
  ];
}

function organizationColumnFindings(
  tables: readonly string[],
  tenantTables: readonly string[],
): string[] {
  const expected = new Set([...tenantTables, ORGANIZATION_DOMAINS]);
  const found = new Set(tables);
  return [
    ...[...found]
      .filter((table) => !expected.has(table))
      .map((table) => `table ${table} has organization_id and is on no list`),
    ...[...expected]
      .filter((table) => !found.has(table))
      .map((table) => `table ${table} has no organization_id column`),
  ];
}

function isOrganizationForeignKey(foreignKey: ConstraintRow): boolean {
  return (
    foreignKey.columns === ORGANIZATION_COLUMN &&
    foreignKey.referencedTable === "organizations" &&
    foreignKey.referencedColumns === "id"
  );
}

function organizationForeignKeyFindings(
  foreignKeys: readonly ConstraintRow[],
  tenantTables: readonly string[],
): string[] {
  return tenantTables.flatMap((table) => {
    const own = foreignKeys.filter(
      (foreignKey) =>
        foreignKey.table === table && isOrganizationForeignKey(foreignKey),
    );
    if (own.length !== 1) {
      return [
        `missing organization foreign key: ${table} has ${String(own.length)}, expected exactly 1`,
      ];
    }
    const [only] = own;
    return [
      ...(only?.name === `${table}_organization_id_fkey`
        ? []
        : [
            `organization foreign key of ${table} is named ${String(only?.name)}`,
          ]),
      ...(only?.onDelete === NO_ACTION
        ? []
        : [
            `organization foreign key of ${table} has on delete ${String(only?.onDelete)}`,
          ]),
    ];
  });
}

function compositeForeignKeyFindings(
  foreignKeys: readonly ConstraintRow[],
  tenantTables: readonly string[],
): string[] {
  const tenant = new Set(tenantTables);
  const toTenantTables = foreignKeys.filter(
    ({ referencedTable }) =>
      referencedTable !== null && tenant.has(referencedTable),
  );
  const unexpected = toTenantTables.filter(
    (found) =>
      !EXPECTED_COMPOSITE_FOREIGN_KEYS.some((want) => matches(found, want)),
  );
  const missing = EXPECTED_COMPOSITE_FOREIGN_KEYS.filter(
    (want) => !toTenantTables.some((found) => matches(found, want)),
  );
  return [
    ...unexpected.map(
      (found) =>
        `unexpected foreign key to a tenant table: ${found.name} (${found.table} ${String(found.columns)} -> ${String(found.referencedTable)} ${String(found.referencedColumns)})`,
    ),
    ...missing.map((want) => `missing composite foreign key ${want.name}`),
    ...toTenantTables.flatMap(organizationPositionFindings),
  ];
}

function matches(
  found: ConstraintRow,
  want: ExpectedCompositeForeignKey,
): boolean {
  return (
    found.name === want.name &&
    found.table === want.table &&
    found.columns === want.columns &&
    found.referencedTable === want.parent &&
    found.referencedColumns === want.parentColumns &&
    found.onDelete === want.onDelete
  );
}

/** `organization_id` sits at the same position in the key and in the parent's key. */
function organizationPositionFindings(foreignKey: ConstraintRow): string[] {
  const here = (foreignKey.columns ?? "")
    .split(",")
    .indexOf(ORGANIZATION_COLUMN);
  const there = (foreignKey.referencedColumns ?? "")
    .split(",")
    .indexOf(ORGANIZATION_COLUMN);
  return here >= 0 && here === there
    ? []
    : [`${foreignKey.name} does not pair organization_id with itself`];
}

function organizationDomainsFindings(
  foreignKeys: readonly ConstraintRow[],
  tenantTables: readonly string[],
): string[] {
  const own = foreignKeys.filter(({ table }) => table === ORGANIZATION_DOMAINS);
  const tenant = new Set(tenantTables);
  const outsideTheTwentySeven = foreignKeys.filter(
    (foreignKey) =>
      foreignKey.referencedTable === "organizations" &&
      !tenant.has(foreignKey.table),
  );
  return [
    ...(own.length === 1 && own.every(isOrganizationForeignKey)
      ? []
      : [
          `${ORGANIZATION_DOMAINS} must have exactly one foreign key, to organizations (id)`,
        ]),
    ...(outsideTheTwentySeven.length === 1 &&
    outsideTheTwentySeven[0]?.table === ORGANIZATION_DOMAINS
      ? []
      : [
          `the foreign keys to organizations outside the tenant tables are ${outsideTheTwentySeven.map(({ name }) => name).join(",")}`,
        ]),
  ];
}

/** W8a-5: promoted keys keep their index's name, dropped names are gone, surviving unique indexes are indexes only. */
export function nameFindings(snapshot: CatalogueSnapshot): string[] {
  const constraintNames = new Set(snapshot.constraints.map(({ name }) => name));
  const indexNames = new Set(snapshot.indexes.map(({ name }) => name));
  return [
    ...PROMOTED_PRIMARY_KEYS.flatMap((key) =>
      promotedKeyFindings(snapshot, key),
    ),
    ...DROPPED_CONSTRAINT_NAMES.filter((name) => constraintNames.has(name)).map(
      (name) => `constraint ${name} still exists`,
    ),
    ...DROPPED_INDEX_NAMES.filter((name) => indexNames.has(name)).map(
      (name) => `index ${name} still exists`,
    ),
    ...SURVIVING_UNIQUE_INDEXES.flatMap((index) =>
      survivingIndexFindings(snapshot, index),
    ),
    ...globalKeyFindings(snapshot),
  ];
}

function promotedKeyFindings(
  snapshot: CatalogueSnapshot,
  key: PromotedPrimaryKey,
): string[] {
  const constraint = snapshot.constraints.find(
    ({ table, name, type }) =>
      table === key.table && name === key.name && type === "p",
  );
  const primaryOfTable = snapshot.constraints.filter(
    ({ table, type }) => table === key.table && type === "p",
  );
  return [
    ...(constraint === undefined
      ? [`${key.table} has no primary key named ${key.name}`]
      : []),
    ...(constraint !== undefined && constraint.columns !== key.columns
      ? [
          `${key.name} is over ${String(constraint.columns)}, expected ${key.columns}`,
        ]
      : []),
    ...(primaryOfTable.length === 1
      ? []
      : [`${key.table} has ${String(primaryOfTable.length)} primary keys`]),
  ];
}

function survivingIndexFindings(
  snapshot: CatalogueSnapshot,
  wanted: { readonly table: string; readonly name: string },
): string[] {
  const index = snapshot.indexes.find(
    ({ table, name }) => table === wanted.table && name === wanted.name,
  );
  const isConstraint = snapshot.constraints.some(
    ({ name }) => name === wanted.name,
  );
  return [
    ...(index?.isUnique === true && index.isValid
      ? []
      : [`${wanted.name} is not a valid unique index on ${wanted.table}`]),
    ...(isConstraint ? [`${wanted.name} became a constraint`] : []),
  ];
}

/** `designs.id` and `accounts.id` stay global keys (ADR 0197 decision 10; SEC S5). */
function globalKeyFindings(snapshot: CatalogueSnapshot): string[] {
  return [
    ["designs", "designs_pkey"],
    ["accounts", "accounts_pkey"],
  ].flatMap(([table, name]) => {
    const key = snapshot.constraints.find(
      (constraint) => constraint.table === table && constraint.name === name,
    );
    return key?.type === "p" && key.columns === "id"
      ? []
      : [`${String(name)} is not the primary key (id) of ${String(table)}`];
  });
}

/** W8a-7: validated foreign keys, the delete actions, the six shape-checked tables, and the unique-index census. */
export function contractedStateFindings(snapshot: CatalogueSnapshot): string[] {
  const foreignKeys = snapshot.constraints.filter(({ type }) => type === "f");
  return [
    ...foreignKeys
      .filter(({ isValidated }) => !isValidated)
      .map(({ name }) => `foreign key ${name} is not validated`),
    ...SHAPE_CHECKED_TABLES.flatMap((table) => {
      const own = foreignKeys.filter(
        (foreignKey) => foreignKey.table === table,
      );
      return own.length === 1 && own.every(isOrganizationForeignKey)
        ? []
        : [
            `${table} has foreign keys ${own.map(({ name }) => name).join(",")}`,
          ];
    }),
    ...uniqueIndexCensusFindings(snapshot),
  ];
}

function uniqueIndexCensusFindings(snapshot: CatalogueSnapshot): string[] {
  const uniqueOn = (table: string): string[] =>
    snapshot.indexes
      .filter((index) => index.table === table && index.isUnique)
      .map(({ name, columns }) => `${name}(${columns})`);
  return [
    ...sameMembers("unique indexes of designs", uniqueOn("designs"), [
      "designs_pkey(id)",
      "designs_organization_id_unique(organization_id,id)",
    ]),
    ...["account_sessions", "account_email_tokens"].flatMap((table) =>
      sameMembers(`unique indexes of ${table}`, uniqueOn(table), [
        `${table}_pkey(token_hash)`,
      ]),
    ),
  ];
}

function sameMembers(
  label: string,
  found: readonly string[],
  expected: readonly string[],
): string[] {
  const isSame =
    found.length === expected.length &&
    expected.every((member) => found.includes(member));
  return isSame
    ? []
    : [`${label}: found ${found.join(" ")} but expected ${expected.join(" ")}`];
}

/** W8a-10: the five `singleton` columns are `not null` and keep their `check (singleton)`. */
export function singletonFindings(snapshot: CatalogueSnapshot): string[] {
  return SINGLETON_TABLES.flatMap(({ table, checkName }) => {
    const column = snapshot.notNullColumns.find(
      (candidate) =>
        candidate.table === table && candidate.column === SINGLETON_COLUMN,
    );
    const hasCheck = snapshot.constraints.some(
      (constraint) =>
        constraint.table === table &&
        constraint.name === checkName &&
        constraint.type === "c",
    );
    return [
      ...(column?.isNotNull === true
        ? []
        : [`${table}.${SINGLETON_COLUMN} is nullable`]),
      ...(hasCheck ? [] : [`${table} lost its check ${checkName}`]),
    ];
  });
}
