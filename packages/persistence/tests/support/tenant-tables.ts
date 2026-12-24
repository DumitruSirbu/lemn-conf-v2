/** The 27 tenant tables of the M18 plan's section 3, by family, written out and not read from any migration. */
export const TENANT_TABLES_BY_FAMILY = {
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

export const TENANT_TABLES: readonly string[] = Object.values(
  TENANT_TABLES_BY_FAMILY,
).flat();

/** The tables that carry no organization (ADR 0197 decision 9). */
export const PLATFORM_TABLES: readonly string[] = [
  "organizations",
  "organization_domains",
  "schema_migrations",
];
