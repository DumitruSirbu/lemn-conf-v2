-- M18 wave W9, ADR 0197 decision 2. Every tenant table's `organization_id` loses the default `2` that 0037 to 0042 gave it, and
-- no default replaces it (the M18 plan's section 5.1, row 0055): a statement that does not name its organization no longer
-- lands in Lemnaria. It fails instead: for a role that row security binds, the policy's `with check` refuses it first
-- (42501); for a role that bypasses row security, `not null` does (23502).
-- The 27 tables are 0051's and 0054's, in their order. `organization_domains` is a platform table and never had a default.
-- Attended (ADR 0096 decision 5): the unattended screen refuses it. The first apply is always the migration runner, in the
-- one invocation of the M18 plan's section 5.4, steps 3 to 5. Executing this text directly is only break-glass re-enable,
-- after 0054's text, in the same transaction (docs/runbooks/m18-break-glass.md). Dropping a default that is absent is a
-- no-op, so the file is re-runnable (ADR 0042 decision 4).
-- Frozen once applied anywhere, comments included.
alter table designs alter column organization_id drop default;
alter table design_share_links alter column organization_id drop default;
alter table design_thumbnails alter column organization_id drop default;
alter table design_notes alter column organization_id drop default;
alter table design_request_states alter column organization_id drop default;
alter table design_staff_seen alter column organization_id drop default;
alter table design_price_notices alter column organization_id drop default;
alter table accounts alter column organization_id drop default;
alter table account_sessions alter column organization_id drop default;
alter table account_email_tokens alter column organization_id drop default;
alter table contact_submissions alter column organization_id drop default;
alter table contact_submission_views alter column organization_id drop default;
alter table staff_audit_events alter column organization_id drop default;
alter table staff_change_digest_rounds alter column organization_id drop default;
alter table staff_change_digest_entries alter column organization_id drop default;
alter table price_book_versions alter column organization_id drop default;
alter table price_book_draft alter column organization_id drop default;
alter table catalogue_availability_head alter column organization_id drop default;
alter table catalogue_availability_changes alter column organization_id drop default;
alter table kitchen_defaults alter column organization_id drop default;
alter table presets alter column organization_id drop default;
alter table preset_working_copies alter column organization_id drop default;
alter table translation_versions alter column organization_id drop default;
alter table translation_draft alter column organization_id drop default;
alter table rate_limit_counters alter column organization_id drop default;
alter table csp_reports alter column organization_id drop default;
alter table csp_report_cursor alter column organization_id drop default;
