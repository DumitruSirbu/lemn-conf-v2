/**
 * One insert for each of the ten tables the provisioning role may insert into that carry an `organization_id` (ADR 0201
 * decision 2, guarded by `0060`), in an order that a new organization's rows can be written in: the administrator
 * before the price-book version that names it as its publisher, and that version before the draft based on it. Each
 * names only the columns the role holds `INSERT` on and carries the values the provisioning batch seeds, so that a row
 * of a NEW organization passes every check and only the guard or row security can refuse it.
 *
 * `organizationId` is SQL text: the digits of an id, or `null`. It is built from nothing a user supplies. The module
 * holds strings only and imports nothing, so a script outside the tests may read it too.
 */
export interface GuardedInsert {
  readonly table: string;
  readonly statement: (organizationId: string) => string;
}

const ACCOUNT_ID = "0".repeat(21);
const VERSION_ID = "1".repeat(21);
/** Not a real hash: it has the shape `accounts` checks and verifies nothing. */
const PASSWORD_HASH = [
  "$argon2id$v=19$m=19456,t=2,p=1",
  "A".repeat(22),
  "B".repeat(43),
].join("$");

export const GUARDED_INSERTS: readonly GuardedInsert[] = [
  {
    table: "organization_domains",
    statement: (id) =>
      `insert into organization_domains (host, organization_id, kind, verified_at, is_canonical) ` +
      `values ('guard-${id}.guard.test', ${id}, 'subdomain', now(), true)`,
  },
  {
    table: "accounts",
    statement: (id) =>
      `insert into accounts (organization_id, id, email, email_normal_form, email_verified_at, password_hash, role, ` +
      `locale, privacy_notice_version) values (${id}, '${ACCOUNT_ID}', 'guard-${id}@example.test', ` +
      `'guard-${id}@example.test', now(), '${PASSWORD_HASH}', 'administrator', 'ro', '2026.1')`,
  },
  {
    table: "organization_settings",
    statement: (id) =>
      `insert into organization_settings (organization_id, locales, default_locale, display_name, ` +
      `notification_address) values (${id}, '{ro}', 'ro', 'Guard test', 'guard-${id}@example.test')`,
  },
  {
    table: "csp_report_cursor",
    statement: (id) =>
      `insert into csp_report_cursor (organization_id, singleton, last_number) values (${id}, true, 0)`,
  },
  {
    table: "catalogue_availability_head",
    statement: (id) =>
      `insert into catalogue_availability_head (organization_id, singleton, revision) values (${id}, true, 0)`,
  },
  {
    table: "kitchen_defaults",
    statement: (id) =>
      `insert into kitchen_defaults (organization_id, singleton, revision, defaults) values (${id}, true, 0, '{}')`,
  },
  {
    table: "translation_versions",
    statement: (id) =>
      `insert into translation_versions (organization_id, id, sequence_number, texts, reviews, change_count) ` +
      `values (${id}, 'translationVersion001', 1, '{}', '{}', 0)`,
  },
  {
    table: "translation_draft",
    statement: (id) =>
      `insert into translation_draft (organization_id, singleton, revision, changes) values (${id}, true, 0, '{}')`,
  },
  {
    table: "price_book_versions",
    statement: (id) =>
      `insert into price_book_versions (organization_id, id, sequence_number, label, note, book, change_summary, ` +
      `change_count, published_by_account_id) values (${id}, '${VERSION_ID}', 1, 'Guard test', '', '{}'::jsonb, ` +
      `'[]'::jsonb, 0, '${ACCOUNT_ID}')`,
  },
  {
    table: "price_book_draft",
    statement: (id) =>
      `insert into price_book_draft (organization_id, singleton, revision, changes, base_version_id) ` +
      `values (${id}, true, 0, '[]', '${VERSION_ID}')`,
  },
];

export const GUARDED_TABLES: readonly string[] = GUARDED_INSERTS.map(
  ({ table }) => table,
);

/** The statement for `table`, or an error that names it. */
export function guardedInsertFor(
  table: string,
  organizationId: string,
): string {
  const entry = GUARDED_INSERTS.find((candidate) => candidate.table === table);
  if (entry === undefined) {
    throw new Error(`no guarded insert is written for ${table}`);
  }
  return entry.statement(organizationId);
}
