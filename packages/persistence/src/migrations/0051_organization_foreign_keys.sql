-- M18 wave W8a, ADR 0197 decisions 10 and 11. Every tenant table gets a foreign key from `organization_id` to `organizations (id)`,
-- with no referential action, so removing an organization that still holds rows fails instead of erasing a tenant. Then the four
-- foreign keys that point at a tenant table's row by a bare id (a share link's and a thumbnail's design, a session's and an e-mail
-- token's account) are replaced by composite keys that carry the organization, because a foreign-key check ignores row security. Each
-- composite keeps the cascade of the key it replaces, and sits beside the old key before the old key is dropped. The targets are
-- the unique indexes of 0043 and 0044; the primary keys on `designs.id` and `accounts.id` stay global. No other foreign key is added
-- between tenant tables. Each key is added valid, so the file either checks every existing row or fails as a whole.
-- Attended (ADR 0096 decision 5): the unattended screen refuses it, and it is applied only by the migration runner, in the one
-- invocation that applies 0048 to 0053 together. Every add is guarded on the constraint's name and its table, so a re-run skips it.
-- Frozen once applied anywhere, comments included.
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'designs_organization_id_fkey'
                 and conrelid = 'designs'::regclass) then
    alter table designs add constraint designs_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'design_share_links_organization_id_fkey'
                 and conrelid = 'design_share_links'::regclass) then
    alter table design_share_links add constraint design_share_links_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'design_thumbnails_organization_id_fkey'
                 and conrelid = 'design_thumbnails'::regclass) then
    alter table design_thumbnails add constraint design_thumbnails_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'design_notes_organization_id_fkey'
                 and conrelid = 'design_notes'::regclass) then
    alter table design_notes add constraint design_notes_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'design_request_states_organization_id_fkey'
                 and conrelid = 'design_request_states'::regclass) then
    alter table design_request_states add constraint design_request_states_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'design_staff_seen_organization_id_fkey'
                 and conrelid = 'design_staff_seen'::regclass) then
    alter table design_staff_seen add constraint design_staff_seen_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'design_price_notices_organization_id_fkey'
                 and conrelid = 'design_price_notices'::regclass) then
    alter table design_price_notices add constraint design_price_notices_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'accounts_organization_id_fkey'
                 and conrelid = 'accounts'::regclass) then
    alter table accounts add constraint accounts_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'account_sessions_organization_id_fkey'
                 and conrelid = 'account_sessions'::regclass) then
    alter table account_sessions add constraint account_sessions_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'account_email_tokens_organization_id_fkey'
                 and conrelid = 'account_email_tokens'::regclass) then
    alter table account_email_tokens add constraint account_email_tokens_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'contact_submissions_organization_id_fkey'
                 and conrelid = 'contact_submissions'::regclass) then
    alter table contact_submissions add constraint contact_submissions_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'contact_submission_views_organization_id_fkey'
                 and conrelid = 'contact_submission_views'::regclass) then
    alter table contact_submission_views add constraint contact_submission_views_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'staff_audit_events_organization_id_fkey'
                 and conrelid = 'staff_audit_events'::regclass) then
    alter table staff_audit_events add constraint staff_audit_events_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'staff_change_digest_rounds_organization_id_fkey'
                 and conrelid = 'staff_change_digest_rounds'::regclass) then
    alter table staff_change_digest_rounds add constraint staff_change_digest_rounds_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'staff_change_digest_entries_organization_id_fkey'
                 and conrelid = 'staff_change_digest_entries'::regclass) then
    alter table staff_change_digest_entries add constraint staff_change_digest_entries_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'price_book_versions_organization_id_fkey'
                 and conrelid = 'price_book_versions'::regclass) then
    alter table price_book_versions add constraint price_book_versions_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'price_book_draft_organization_id_fkey'
                 and conrelid = 'price_book_draft'::regclass) then
    alter table price_book_draft add constraint price_book_draft_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'catalogue_availability_head_organization_id_fkey'
                 and conrelid = 'catalogue_availability_head'::regclass) then
    alter table catalogue_availability_head add constraint catalogue_availability_head_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'catalogue_availability_changes_organization_id_fkey'
                 and conrelid = 'catalogue_availability_changes'::regclass) then
    alter table catalogue_availability_changes add constraint catalogue_availability_changes_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'kitchen_defaults_organization_id_fkey'
                 and conrelid = 'kitchen_defaults'::regclass) then
    alter table kitchen_defaults add constraint kitchen_defaults_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'presets_organization_id_fkey'
                 and conrelid = 'presets'::regclass) then
    alter table presets add constraint presets_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'preset_working_copies_organization_id_fkey'
                 and conrelid = 'preset_working_copies'::regclass) then
    alter table preset_working_copies add constraint preset_working_copies_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'translation_versions_organization_id_fkey'
                 and conrelid = 'translation_versions'::regclass) then
    alter table translation_versions add constraint translation_versions_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'translation_draft_organization_id_fkey'
                 and conrelid = 'translation_draft'::regclass) then
    alter table translation_draft add constraint translation_draft_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'rate_limit_counters_organization_id_fkey'
                 and conrelid = 'rate_limit_counters'::regclass) then
    alter table rate_limit_counters add constraint rate_limit_counters_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'csp_reports_organization_id_fkey'
                 and conrelid = 'csp_reports'::regclass) then
    alter table csp_reports add constraint csp_reports_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'csp_report_cursor_organization_id_fkey'
                 and conrelid = 'csp_report_cursor'::regclass) then
    alter table csp_report_cursor add constraint csp_report_cursor_organization_id_fkey
      foreign key (organization_id) references organizations (id);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'design_share_links_organization_design_fkey'
                 and conrelid = 'design_share_links'::regclass) then
    alter table design_share_links add constraint design_share_links_organization_design_fkey
      foreign key (organization_id, design_id) references designs (organization_id, id) on delete cascade;
  end if;
end $$;
alter table design_share_links drop constraint if exists design_share_links_design_id_fkey;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'design_thumbnails_organization_design_fkey'
                 and conrelid = 'design_thumbnails'::regclass) then
    alter table design_thumbnails add constraint design_thumbnails_organization_design_fkey
      foreign key (organization_id, design_id) references designs (organization_id, id) on delete cascade;
  end if;
end $$;
alter table design_thumbnails drop constraint if exists design_thumbnails_design_id_fkey;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'account_sessions_organization_account_fkey'
                 and conrelid = 'account_sessions'::regclass) then
    alter table account_sessions add constraint account_sessions_organization_account_fkey
      foreign key (organization_id, account_id) references accounts (organization_id, id) on delete cascade;
  end if;
end $$;
alter table account_sessions drop constraint if exists account_sessions_account_id_fkey;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'account_email_tokens_organization_account_fkey'
                 and conrelid = 'account_email_tokens'::regclass) then
    alter table account_email_tokens add constraint account_email_tokens_organization_account_fkey
      foreign key (organization_id, account_id) references accounts (organization_id, id) on delete cascade;
  end if;
end $$;
alter table account_email_tokens drop constraint if exists account_email_tokens_account_id_fkey;
