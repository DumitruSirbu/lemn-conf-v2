-- M18 wave W8a, ADR 0197 decisions 10 and 11. Contract step of the contact and digest keys. A contact request's primary key
-- becomes `(organization_id, client_request_id)` and its global reference key goes. A view's foreign key to its request becomes a
-- composite one that carries the organization and keeps the cascade. A digest round's primary key becomes `(organization_id, day_key)`,
-- an entry's becomes `(organization_id, day_key, design_id)`, and an entry's foreign key to its round becomes a composite one with no
-- referential action, as before. Every promotion uses a unique index that 0045 prepared and keeps its name. The new foreign keys are
-- added valid and before the old ones go. `contact_submissions_organization_reference_unique` stays a unique index and is now the
-- only reference key.
-- Attended (ADR 0096 decision 5): the unattended screen refuses it, and it is applied only by the migration runner, in the one
-- invocation that applies 0048 to 0053 together. Pre-M18 code does not tolerate it: it relies on the keys this file drops. Every
-- statement is re-runnable: a drop is `if exists`, and an add or a promotion is guarded on the constraint's name and its table.
-- Frozen once applied anywhere, comments included.
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'contact_submission_views_organization_request_fkey'
                 and conrelid = 'contact_submission_views'::regclass) then
    alter table contact_submission_views add constraint contact_submission_views_organization_request_fkey
      foreign key (organization_id, client_request_id) references contact_submissions (organization_id, client_request_id) on delete cascade;
  end if;
end $$;
alter table contact_submission_views drop constraint if exists contact_submission_views_client_request_id_fkey;
alter table contact_submissions drop constraint if exists contact_submissions_pkey;
alter table contact_submissions drop constraint if exists contact_submissions_reference_is_unique;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'contact_submissions_organization_client_request_id_unique'
                 and conrelid = 'contact_submissions'::regclass) then
    alter table contact_submissions add primary key using index contact_submissions_organization_client_request_id_unique;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'staff_change_digest_entries_organization_day_fkey'
                 and conrelid = 'staff_change_digest_entries'::regclass) then
    alter table staff_change_digest_entries add constraint staff_change_digest_entries_organization_day_fkey
      foreign key (organization_id, day_key) references staff_change_digest_rounds (organization_id, day_key);
  end if;
end $$;
alter table staff_change_digest_entries drop constraint if exists staff_change_digest_entries_day_key_fkey;
alter table staff_change_digest_entries drop constraint if exists staff_change_digest_entries_pkey;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'staff_change_digest_entries_organization_day_design_unique'
                 and conrelid = 'staff_change_digest_entries'::regclass) then
    alter table staff_change_digest_entries add primary key using index staff_change_digest_entries_organization_day_design_unique;
  end if;
end $$;
alter table staff_change_digest_rounds drop constraint if exists staff_change_digest_rounds_pkey;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'staff_change_digest_rounds_organization_day_key_unique'
                 and conrelid = 'staff_change_digest_rounds'::regclass) then
    alter table staff_change_digest_rounds add primary key using index staff_change_digest_rounds_organization_day_key_unique;
  end if;
end $$;
