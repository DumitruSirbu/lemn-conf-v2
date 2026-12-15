-- M18 wave W8b, ADR 0197 decisions 2 and 11. Every tenant table gets row-level security enabled and forced, and exactly one
-- permissive policy, `organization_isolation`, for all commands to public. Its `using` and `with check` both compare
-- `organization_id` with the `app.org_id` setting of the scoped transaction; with no setting, or an empty one, the expression
-- is null, so a read sees no row and a write fails its check. It is written inline: no schema, function or grant.
-- Each table's policy is guarded on its catalogue text: a policy of another name on a listed table aborts the file, and an
-- `organization_isolation` whose text differs from the quoted one is dropped and re-created (ADR 0042 decision 4).
-- Attended (ADR 0096 decision 5): the unattended screen refuses it. The first apply is always the migration runner, in the
-- one invocation of the W8b plan's section 5.4. Executing this text directly is only break-glass re-enable, once the ledger
-- already holds 0054, wrapped as `begin; ... commit;` in one session with the default `search_path`: the file has no
-- transaction of its own, and a guard raise mid-file would leave some tables forced and some not.
-- A role that bypasses row security is not bound by the policy.
-- Frozen once applied anywhere, comments included.
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'designs'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: designs holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'designs'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on designs;
    create policy organization_isolation on designs as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table designs enable row level security;
alter table designs force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'design_share_links'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: design_share_links holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'design_share_links'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on design_share_links;
    create policy organization_isolation on design_share_links as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table design_share_links enable row level security;
alter table design_share_links force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'design_thumbnails'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: design_thumbnails holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'design_thumbnails'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on design_thumbnails;
    create policy organization_isolation on design_thumbnails as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table design_thumbnails enable row level security;
alter table design_thumbnails force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'design_notes'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: design_notes holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'design_notes'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on design_notes;
    create policy organization_isolation on design_notes as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table design_notes enable row level security;
alter table design_notes force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'design_request_states'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: design_request_states holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'design_request_states'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on design_request_states;
    create policy organization_isolation on design_request_states as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table design_request_states enable row level security;
alter table design_request_states force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'design_staff_seen'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: design_staff_seen holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'design_staff_seen'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on design_staff_seen;
    create policy organization_isolation on design_staff_seen as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table design_staff_seen enable row level security;
alter table design_staff_seen force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'design_price_notices'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: design_price_notices holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'design_price_notices'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on design_price_notices;
    create policy organization_isolation on design_price_notices as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table design_price_notices enable row level security;
alter table design_price_notices force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'accounts'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: accounts holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'accounts'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on accounts;
    create policy organization_isolation on accounts as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table accounts enable row level security;
alter table accounts force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'account_sessions'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: account_sessions holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'account_sessions'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on account_sessions;
    create policy organization_isolation on account_sessions as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table account_sessions enable row level security;
alter table account_sessions force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'account_email_tokens'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: account_email_tokens holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'account_email_tokens'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on account_email_tokens;
    create policy organization_isolation on account_email_tokens as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table account_email_tokens enable row level security;
alter table account_email_tokens force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'contact_submissions'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: contact_submissions holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'contact_submissions'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on contact_submissions;
    create policy organization_isolation on contact_submissions as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table contact_submissions enable row level security;
alter table contact_submissions force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'contact_submission_views'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: contact_submission_views holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'contact_submission_views'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on contact_submission_views;
    create policy organization_isolation on contact_submission_views as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table contact_submission_views enable row level security;
alter table contact_submission_views force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'staff_audit_events'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: staff_audit_events holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'staff_audit_events'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on staff_audit_events;
    create policy organization_isolation on staff_audit_events as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table staff_audit_events enable row level security;
alter table staff_audit_events force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'staff_change_digest_rounds'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: staff_change_digest_rounds holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'staff_change_digest_rounds'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on staff_change_digest_rounds;
    create policy organization_isolation on staff_change_digest_rounds as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table staff_change_digest_rounds enable row level security;
alter table staff_change_digest_rounds force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'staff_change_digest_entries'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: staff_change_digest_entries holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'staff_change_digest_entries'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on staff_change_digest_entries;
    create policy organization_isolation on staff_change_digest_entries as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table staff_change_digest_entries enable row level security;
alter table staff_change_digest_entries force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'price_book_versions'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: price_book_versions holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'price_book_versions'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on price_book_versions;
    create policy organization_isolation on price_book_versions as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table price_book_versions enable row level security;
alter table price_book_versions force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'price_book_draft'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: price_book_draft holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'price_book_draft'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on price_book_draft;
    create policy organization_isolation on price_book_draft as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table price_book_draft enable row level security;
alter table price_book_draft force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'catalogue_availability_head'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: catalogue_availability_head holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'catalogue_availability_head'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on catalogue_availability_head;
    create policy organization_isolation on catalogue_availability_head as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table catalogue_availability_head enable row level security;
alter table catalogue_availability_head force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'catalogue_availability_changes'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: catalogue_availability_changes holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'catalogue_availability_changes'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on catalogue_availability_changes;
    create policy organization_isolation on catalogue_availability_changes as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table catalogue_availability_changes enable row level security;
alter table catalogue_availability_changes force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'kitchen_defaults'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: kitchen_defaults holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'kitchen_defaults'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on kitchen_defaults;
    create policy organization_isolation on kitchen_defaults as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table kitchen_defaults enable row level security;
alter table kitchen_defaults force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'presets'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: presets holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'presets'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on presets;
    create policy organization_isolation on presets as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table presets enable row level security;
alter table presets force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'preset_working_copies'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: preset_working_copies holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'preset_working_copies'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on preset_working_copies;
    create policy organization_isolation on preset_working_copies as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table preset_working_copies enable row level security;
alter table preset_working_copies force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'translation_versions'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: translation_versions holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'translation_versions'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on translation_versions;
    create policy organization_isolation on translation_versions as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table translation_versions enable row level security;
alter table translation_versions force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'translation_draft'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: translation_draft holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'translation_draft'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on translation_draft;
    create policy organization_isolation on translation_draft as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table translation_draft enable row level security;
alter table translation_draft force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'rate_limit_counters'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: rate_limit_counters holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'rate_limit_counters'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on rate_limit_counters;
    create policy organization_isolation on rate_limit_counters as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table rate_limit_counters enable row level security;
alter table rate_limit_counters force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'csp_reports'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: csp_reports holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'csp_reports'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on csp_reports;
    create policy organization_isolation on csp_reports as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table csp_reports enable row level security;
alter table csp_reports force row level security;
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'csp_report_cursor'::regclass and polname <> 'organization_isolation') then
    raise exception '0054: csp_report_cursor holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'csp_report_cursor'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on csp_report_cursor;
    create policy organization_isolation on csp_report_cursor as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table csp_report_cursor enable row level security;
alter table csp_report_cursor force row level security;
