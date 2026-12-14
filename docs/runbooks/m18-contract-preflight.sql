-- Pre-flight for migrations 0048 to 0053 (M18 wave W8a, ADR 0197 decisions 10 and 11). Read-only: two select statements and nothing
-- else, to be pasted into the SQL editor of the database about to be migrated, and read BEFORE the migration runner is invoked.
--
-- Statement 1, the name check. One row per constraint or index that 0048 to 0053 drop, promote, or point a foreign key at.
-- is_present must be true on every row. A false row means a name in the files is not the one the database holds, so a drop
-- would be skipped silently or a promotion would fail: stop, and do not apply.
--
-- Statement 2, the violation counts. One row per foreign key the files add (27 to the organizations, six composites), each the
-- number of existing rows that would fail it: an organization_id with no row in organizations, or a child whose organization and
-- key have no parent in that organization. violation_count must be 0 on every row. A non-zero row aborts the runner partway
-- through its one invocation, so do not delete a row to make it pass: report the counts and let the owner decide.
--
-- A table or column missing from the database makes statement 2 fail loudly, which is also a reason not to apply.
select
  checked.migration_file,
  checked.kind,
  checked.table_name,
  checked.name,
  case checked.kind
    when 'constraint' then exists (
      select 1 from pg_constraint
      where conname = checked.name and conrelid = to_regclass(checked.table_name)
    )
    else to_regclass(checked.name) is not null
  end as is_present
from (
  values
    ('0048', 'constraint', 'accounts', 'accounts_email_normal_form_is_unique'),
    ('0048', 'index', 'accounts', 'accounts_organization_email_normal_form_unique'),
    ('0049', 'constraint', 'price_book_draft', 'price_book_draft_pkey'),
    ('0049', 'index', 'price_book_draft', 'price_book_draft_organization_unique'),
    ('0049', 'constraint', 'catalogue_availability_head', 'catalogue_availability_head_pkey'),
    ('0049', 'index', 'catalogue_availability_head', 'catalogue_availability_head_organization_unique'),
    ('0049', 'constraint', 'kitchen_defaults', 'kitchen_defaults_pkey'),
    ('0049', 'index', 'kitchen_defaults', 'kitchen_defaults_organization_unique'),
    ('0049', 'constraint', 'price_book_versions', 'price_book_versions_sequence_number_is_unique'),
    ('0049', 'index', 'price_book_versions', 'price_book_versions_organization_sequence_number_unique'),
    ('0049', 'constraint', 'catalogue_availability_changes', 'catalogue_availability_changes_pkey'),
    ('0049', 'index', 'catalogue_availability_changes', 'catalogue_availability_changes_organization_revision_unique'),
    ('0050', 'index', 'presets', 'presets_sort_position_unique'),
    ('0050', 'index', 'presets', 'presets_organization_sort_position_unique'),
    ('0050', 'constraint', 'translation_versions', 'translation_versions_sequence_number_is_unique'),
    ('0050', 'index', 'translation_versions', 'translation_versions_organization_sequence_number_unique'),
    ('0050', 'constraint', 'translation_versions', 'translation_versions_pkey'),
    ('0050', 'index', 'translation_versions', 'translation_versions_organization_id_unique'),
    ('0050', 'constraint', 'translation_draft', 'translation_draft_pkey'),
    ('0050', 'index', 'translation_draft', 'translation_draft_organization_unique'),
    ('0051', 'index', 'designs', 'designs_organization_id_unique'),
    ('0051', 'index', 'accounts', 'accounts_organization_id_unique'),
    ('0051', 'constraint', 'design_share_links', 'design_share_links_design_id_fkey'),
    ('0051', 'constraint', 'design_thumbnails', 'design_thumbnails_design_id_fkey'),
    ('0051', 'constraint', 'account_sessions', 'account_sessions_account_id_fkey'),
    ('0051', 'constraint', 'account_email_tokens', 'account_email_tokens_account_id_fkey'),
    ('0052', 'constraint', 'contact_submission_views', 'contact_submission_views_client_request_id_fkey'),
    ('0052', 'constraint', 'contact_submissions', 'contact_submissions_pkey'),
    ('0052', 'constraint', 'contact_submissions', 'contact_submissions_reference_is_unique'),
    ('0052', 'index', 'contact_submissions', 'contact_submissions_organization_client_request_id_unique'),
    ('0052', 'index', 'contact_submissions', 'contact_submissions_organization_reference_unique'),
    ('0052', 'constraint', 'staff_change_digest_entries', 'staff_change_digest_entries_day_key_fkey'),
    ('0052', 'constraint', 'staff_change_digest_entries', 'staff_change_digest_entries_pkey'),
    ('0052', 'index', 'staff_change_digest_entries', 'staff_change_digest_entries_organization_day_design_unique'),
    ('0052', 'constraint', 'staff_change_digest_rounds', 'staff_change_digest_rounds_pkey'),
    ('0052', 'index', 'staff_change_digest_rounds', 'staff_change_digest_rounds_organization_day_key_unique'),
    ('0053', 'constraint', 'csp_reports', 'csp_reports_pkey'),
    ('0053', 'index', 'csp_reports', 'csp_reports_organization_slot_unique'),
    ('0053', 'constraint', 'csp_report_cursor', 'csp_report_cursor_pkey'),
    ('0053', 'index', 'csp_report_cursor', 'csp_report_cursor_organization_unique')
) as checked(migration_file, kind, table_name, name)
order by checked.migration_file, checked.kind, checked.name;

select foreign_key, violation_count
from (
  select 'designs_organization_id_fkey' as foreign_key, count(*) as violation_count
  from designs as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'design_share_links_organization_id_fkey' as foreign_key, count(*) as violation_count
  from design_share_links as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'design_thumbnails_organization_id_fkey' as foreign_key, count(*) as violation_count
  from design_thumbnails as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'design_notes_organization_id_fkey' as foreign_key, count(*) as violation_count
  from design_notes as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'design_request_states_organization_id_fkey' as foreign_key, count(*) as violation_count
  from design_request_states as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'design_staff_seen_organization_id_fkey' as foreign_key, count(*) as violation_count
  from design_staff_seen as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'design_price_notices_organization_id_fkey' as foreign_key, count(*) as violation_count
  from design_price_notices as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'accounts_organization_id_fkey' as foreign_key, count(*) as violation_count
  from accounts as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'account_sessions_organization_id_fkey' as foreign_key, count(*) as violation_count
  from account_sessions as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'account_email_tokens_organization_id_fkey' as foreign_key, count(*) as violation_count
  from account_email_tokens as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'contact_submissions_organization_id_fkey' as foreign_key, count(*) as violation_count
  from contact_submissions as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'contact_submission_views_organization_id_fkey' as foreign_key, count(*) as violation_count
  from contact_submission_views as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'staff_audit_events_organization_id_fkey' as foreign_key, count(*) as violation_count
  from staff_audit_events as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'staff_change_digest_rounds_organization_id_fkey' as foreign_key, count(*) as violation_count
  from staff_change_digest_rounds as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'staff_change_digest_entries_organization_id_fkey' as foreign_key, count(*) as violation_count
  from staff_change_digest_entries as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'price_book_versions_organization_id_fkey' as foreign_key, count(*) as violation_count
  from price_book_versions as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'price_book_draft_organization_id_fkey' as foreign_key, count(*) as violation_count
  from price_book_draft as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'catalogue_availability_head_organization_id_fkey' as foreign_key, count(*) as violation_count
  from catalogue_availability_head as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'catalogue_availability_changes_organization_id_fkey' as foreign_key, count(*) as violation_count
  from catalogue_availability_changes as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'kitchen_defaults_organization_id_fkey' as foreign_key, count(*) as violation_count
  from kitchen_defaults as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'presets_organization_id_fkey' as foreign_key, count(*) as violation_count
  from presets as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'preset_working_copies_organization_id_fkey' as foreign_key, count(*) as violation_count
  from preset_working_copies as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'translation_versions_organization_id_fkey' as foreign_key, count(*) as violation_count
  from translation_versions as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'translation_draft_organization_id_fkey' as foreign_key, count(*) as violation_count
  from translation_draft as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'rate_limit_counters_organization_id_fkey' as foreign_key, count(*) as violation_count
  from rate_limit_counters as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'csp_reports_organization_id_fkey' as foreign_key, count(*) as violation_count
  from csp_reports as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'csp_report_cursor_organization_id_fkey' as foreign_key, count(*) as violation_count
  from csp_report_cursor as child
  where not exists (select 1 from organizations as o where o.id = child.organization_id)
  union all
  select 'design_share_links_organization_design_fkey' as foreign_key, count(*) as violation_count
  from design_share_links as child
  where not exists (select 1 from designs as p where p.organization_id = child.organization_id and p.id = child.design_id)
  union all
  select 'design_thumbnails_organization_design_fkey' as foreign_key, count(*) as violation_count
  from design_thumbnails as child
  where not exists (select 1 from designs as p where p.organization_id = child.organization_id and p.id = child.design_id)
  union all
  select 'account_sessions_organization_account_fkey' as foreign_key, count(*) as violation_count
  from account_sessions as child
  where not exists (select 1 from accounts as p where p.organization_id = child.organization_id and p.id = child.account_id)
  union all
  select 'account_email_tokens_organization_account_fkey' as foreign_key, count(*) as violation_count
  from account_email_tokens as child
  where not exists (select 1 from accounts as p where p.organization_id = child.organization_id and p.id = child.account_id)
  union all
  select 'contact_submission_views_organization_request_fkey' as foreign_key, count(*) as violation_count
  from contact_submission_views as child
  where not exists (select 1 from contact_submissions as p where p.organization_id = child.organization_id and p.client_request_id = child.client_request_id)
  union all
  select 'staff_change_digest_entries_organization_day_fkey' as foreign_key, count(*) as violation_count
  from staff_change_digest_entries as child
  where not exists (select 1 from staff_change_digest_rounds as p where p.organization_id = child.organization_id and p.day_key = child.day_key)
) as violations
order by foreign_key;
