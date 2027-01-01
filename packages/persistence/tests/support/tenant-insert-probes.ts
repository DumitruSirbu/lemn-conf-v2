import { SINGLETON_TABLES } from "./m18-contract-catalogue.js";
import { PNG_BYTES } from "./png-probe-bytes.js";

export const PROBE_ID = "0".repeat(21);
const PROBE_HASH = "a".repeat(64);
export const PROBE_REQUEST_ID = "w8a-role-probe-request";
/** The privileges test plans a round for 2000-01-01, so the entry's day is another one. */
const PROBE_ROUND_DAY = "2000-01-01";
export const PROBE_ENTRY_DAY = "2000-01-02";

/**
 * The tables the role cannot insert into: the five singletons, four seeded and only updated and the CSP cursor, which
 * is only advanced, `organization_settings`, which the role reads and never writes (M23 W2 section 5), and
 * `account_premium_passes`, which the role reads and whose only writer is a purchase of M22. A statement
 * here would be refused 42501 and not by a key, so no case asserts one; a live arm reads the role's grants and fails
 * if one of these gains an `INSERT`.
 */
export const TABLES_THE_ROLE_CANNOT_INSERT_INTO: readonly string[] = [
  ...SINGLETON_TABLES.map(({ table }) => table),
  "organization_settings",
  "account_premium_passes",
];

/**
 * One insert per table the role can insert into, naming only columns its grants hold (the columns each store sends,
 * `application-role-privileges.test.ts`) and shaped to pass every check, so that only a foreign key can refuse it. The
 * privileges test keeps its tails inside non-exported tables per family and cannot be imported without registering its
 * whole suite, so the two application-role files that import this list pin it to `TENANT_TABLES` offline and to the
 * role's grants live. Written in the order of `TENANT_TABLES`.
 */
export const INSERT_STATEMENTS: readonly {
  readonly table: string;
  readonly statement: (organizationId: string) => string;
}[] = [
  {
    table: "designs",
    statement: (org) =>
      `insert into designs (id, schema_version, document, organization_id) values ('${PROBE_ID}', 1, '{}', ${org})`,
  },
  {
    table: "design_share_links",
    statement: (org) =>
      `insert into design_share_links (token_hash, design_id, organization_id) values ('${PROBE_HASH}', '${PROBE_ID}', ${org})`,
  },
  {
    table: "design_thumbnails",
    statement: (org) =>
      `insert into design_thumbnails (design_id, revision, image, image_type, organization_id) values ('${PROBE_ID}', 1, ${PNG_BYTES}, 'image/png', ${org})`,
  },
  {
    table: "design_notes",
    statement: (org) =>
      `insert into design_notes (id, design_id, author_account_id, body, organization_id) values ('${PROBE_ID}', '${PROBE_ID}', '${PROBE_ID}', 'a probe', ${org})`,
  },
  {
    table: "design_request_states",
    statement: (org) =>
      `insert into design_request_states (design_id, status, changed_by_account_id, organization_id) values ('${PROBE_ID}', 'new', '${PROBE_ID}', ${org})`,
  },
  {
    table: "design_staff_seen",
    statement: (org) =>
      `insert into design_staff_seen (design_id, seen_revision, seen_by_account_id, organization_id) values ('${PROBE_ID}', 1, '${PROBE_ID}', ${org})`,
  },
  {
    table: "design_price_notices",
    statement: (org) =>
      `insert into design_price_notices (design_id, acknowledged_version_id, acknowledged_availability_revision, organization_id) values ('${PROBE_ID}', '${PROBE_ID}', 0, ${org})`,
  },
  {
    table: "accounts",
    statement: (org) =>
      `insert into accounts (id, email, email_normal_form, password_hash, locale, privacy_notice_version, organization_id) values ('${PROBE_ID}', 'w8a-role-probe@example.test', 'w8a-role-probe@example.test', '$argon2id$v=19$m=19456,t=2,p=1$${"A".repeat(22)}$${"B".repeat(43)}', 'ro', '2026.1', ${org})`,
  },
  {
    table: "account_sessions",
    statement: (org) =>
      `insert into account_sessions (token_hash, account_id, absolute_expires_at, organization_id) values ('${PROBE_HASH}', '${PROBE_ID}', now() + interval '1 day', ${org})`,
  },
  {
    table: "account_email_tokens",
    statement: (org) =>
      `insert into account_email_tokens (token_hash, account_id, purpose, expires_at, organization_id) values ('${PROBE_HASH}', '${PROBE_ID}', 'verify', now() + interval '1 day', ${org})`,
  },
  {
    table: "contact_submissions",
    statement: (org) =>
      `insert into contact_submissions (client_request_id, reference, payload_digest, name, phone, phone_normal_form, locality, channel, consent_text_version, locale, intent, organization_id) values ('${PROBE_REQUEST_ID}', 'REH-00000', '${PROBE_HASH}', 'Name', '+37369000000', '37369000000', 'Chisinau', 'phone', '2026.1', 'ro', 'callback', ${org})`,
  },
  {
    table: "contact_submission_views",
    statement: (org) =>
      `insert into contact_submission_views (token_hash, client_request_id, schema_version, design_document, organization_id) values ('${PROBE_HASH}', '${PROBE_REQUEST_ID}', 1, '{}', ${org})`,
  },
  {
    table: "staff_audit_events",
    statement: (org) =>
      `insert into staff_audit_events (id, actor_account_id, action, organization_id) values ('${PROBE_ID}', '${PROBE_ID}', 'kitchen-opened', ${org})`,
  },
  {
    table: "staff_change_digest_rounds",
    statement: (org) =>
      `insert into staff_change_digest_rounds (day_key, organization_id) values ('${PROBE_ROUND_DAY}', ${org})`,
  },
  {
    table: "staff_change_digest_entries",
    statement: (org) =>
      `insert into staff_change_digest_entries (day_key, design_id, revision, organization_id) values ('${PROBE_ENTRY_DAY}', '${PROBE_ID}', 1, ${org})`,
  },
  {
    table: "price_book_versions",
    statement: (org) =>
      `insert into price_book_versions (id, sequence_number, label, note, book, change_summary, change_count, published_by_account_id, organization_id) values ('${PROBE_ID}', 1, 'a probe', '', '{}'::jsonb, '[]'::jsonb, 0, '${PROBE_ID}', ${org})`,
  },
  {
    table: "catalogue_availability_changes",
    statement: (org) =>
      `insert into catalogue_availability_changes (revision, item_kind, item_id, active, changed_by_account_id, organization_id) values (1, 'material', 'a-probe', false, '${PROBE_ID}', ${org})`,
  },
  {
    // Not `sort_position`: a preset is born unplaced and the role holds no INSERT on that column (0031).
    table: "presets",
    statement: (org) =>
      `insert into presets (id, shape, wall_a_mm, height_mm, schema_version, design_document, thumbnail, thumbnail_type, organization_id) values ('${PROBE_ID}', 'linear', 3000, 2400, 1, '{}', ${PNG_BYTES}, 'image/png', ${org})`,
  },
  {
    table: "preset_working_copies",
    statement: (org) =>
      `insert into preset_working_copies (design_id, preset_id, created_by_account_id, organization_id) values ('${PROBE_ID}', '${PROBE_ID}', '${PROBE_ID}', ${org})`,
  },
  {
    table: "translation_versions",
    statement: (org) =>
      `insert into translation_versions (id, sequence_number, texts, reviews, change_count, published_by_account_id, organization_id) values ('${PROBE_ID}', 1, '{}'::jsonb, '{}'::jsonb, 0, '${PROBE_ID}', ${org})`,
  },
  {
    table: "rate_limit_counters",
    statement: (org) =>
      `insert into rate_limit_counters (bucket_key, window_start, window_end, hits, organization_id) values ('${PROBE_HASH}', now(), now() + interval '1 hour', 1, ${org})`,
  },
  {
    table: "csp_reports",
    statement: (org) =>
      `insert into csp_reports (slot, report_number, received_at, writer_mark, directive, blocked, page, locale, origin, disposition, organization_id) values (1, 1, now(), '${PROBE_HASH}', 'img-src', 'self', 'other', 'none', 'none', 'enforce', ${org})`,
  },
  {
    table: "daily_allowance_usage",
    statement: (org) =>
      `insert into daily_allowance_usage (account_id, day, used, organization_id) values ('${PROBE_ID}', '${PROBE_ENTRY_DAY}', 1, ${org})`,
  },
  {
    table: "credit_ledger_entries",
    statement: (org) =>
      `insert into credit_ledger_entries (account_id, idempotency_key, kind, credits, organization_id) values ('${PROBE_ID}', 'spend:mint:w8a-role-probe', 'spend', 1, ${org})`,
  },
  {
    table: "credit_balances",
    statement: (org) =>
      `insert into credit_balances (account_id, balance, organization_id) values ('${PROBE_ID}', 0, ${org})`,
  },
  {
    // Not `provider_payment_id`: the role holds no INSERT on that column (D15 of the M22 plan).
    table: "payment_intents",
    statement: (org) =>
      `insert into payment_intents (account_id, order_ref, provider, pack_id, credits, amount_minor, currency, status, organization_id) values ('${PROBE_ID}', '${PROBE_ID}', 'mock', 'a-probe', 1, 1, 'MDL', 'pending', ${org})`,
  },
  {
    // The key is global and holds no organization, so it is one no plant takes.
    table: "provider_events",
    statement: (org) =>
      `insert into provider_events (provider, dedupe_key, event_status, organization_id) values ('mock', 'w8a-role-probe', 'pending', ${org})`,
  },
];

/**
 * How to ask whether the parent a composite child names is held, by the parent's table, with the key the probe
 * statements give it. Read as the role: a parent that is held would let the insert succeed and write a real row.
 */
export const PARENT_KEY_PREDICATES: Readonly<Record<string, string>> = {
  designs: `id = '${PROBE_ID}'`,
  accounts: `id = '${PROBE_ID}'`,
  contact_submissions: `client_request_id = '${PROBE_REQUEST_ID}'`,
  staff_change_digest_rounds: `day_key = '${PROBE_ENTRY_DAY}'`,
};

export function statementFor(table: string, organizationId: string): string {
  const entry = INSERT_STATEMENTS.find(
    (candidate) => candidate.table === table,
  );
  if (entry === undefined) {
    throw new Error(`no insert is written for ${table}`);
  }
  return entry.statement(organizationId);
}

export function parentKeyPredicateOf(parent: string): string {
  const predicate = PARENT_KEY_PREDICATES[parent];
  if (predicate === undefined) {
    throw new Error(`no probe is written for the parent ${parent}`);
  }
  return predicate;
}
