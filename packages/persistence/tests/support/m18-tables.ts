/**
 * M18's tables, frozen. The 27 tenant tables of the M18 plan's section 3, by family, written out and not read from any
 * migration, and the three platform tables of ADR 0197 decision 9.
 *
 * A test that describes M18 itself (migration text up to `0055`, an M18 runbook block, a scratch schema stopped at
 * `0055` or earlier) reads these lists, so a table a later milestone adds never moves it. A test of a rule that must
 * cover every table, present and future, reads the live lists in `tenant-tables.ts`.
 */
export const M18_TENANT_TABLES_BY_FAMILY = {
  designs: [
    "designs",
    "design_share_links",
    "design_thumbnails",
    "design_notes",
    "design_request_states",
    "design_staff_seen",
    "design_price_notices",
  ],
  accounts: ["accounts", "account_sessions", "account_email_tokens"],
  contactAndStaff: [
    "contact_submissions",
    "contact_submission_views",
    "staff_audit_events",
    "staff_change_digest_rounds",
    "staff_change_digest_entries",
  ],
  priceDashboard: [
    "price_book_versions",
    "price_book_draft",
    "catalogue_availability_head",
    "catalogue_availability_changes",
    "kitchen_defaults",
  ],
  presetsAndTranslations: [
    "presets",
    "preset_working_copies",
    "translation_versions",
    "translation_draft",
  ],
  telemetry: ["rate_limit_counters", "csp_reports", "csp_report_cursor"],
} as const;

export const M18_TENANT_TABLES: readonly string[] = Object.values(
  M18_TENANT_TABLES_BY_FAMILY,
).flat();

/** The tables that carry no organization (ADR 0197 decision 9), as M18 left them. */
export const M18_PLATFORM_TABLES: readonly string[] = [
  "organizations",
  "organization_domains",
  "schema_migrations",
];
