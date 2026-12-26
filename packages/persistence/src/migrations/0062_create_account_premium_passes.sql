-- ADR 0197 decisions 1, 2 and 10. One row per account that holds a premium pass in its organization: the instant the
-- pass ends. No application code writes it when this file is added; the writer that comes later brings its own grant.
-- The row is read through the organization's own executor, so the table is tenant data: row security enabled and
-- forced, with the canonical `organization_isolation` policy of 0054. `organization_id` has no default.
-- There is no foreign key to `accounts`: decision 10 leaves foreign keys from a shape-checked id undecided, because
-- they block deletes. So a row outlives a deleted account until something removes it.
-- `expires_at` is held from the year 2000 to before the year 10000, which also refuses `infinity` and `-infinity`, so
-- every stored end is a finite instant.
--
-- **APPLY THIS BEFORE THE CODE THAT READS IT SHIPS, AND BEFORE THE GRANT.** The grant to `app_designs` is a separate
-- step by the owner (docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md). Until the table and
-- the grant are both there, every read of a pass fails as a store error.
-- Not in the nightly export.
--
-- Attended (ADR 0096 decision 5): it changes row security, which the unattended screen refuses. The first apply is the
-- migration runner's, listed in `ATTENDED_MIGRATIONS`.
-- Re-running it changes no row. It drops and creates the policy again, so the policy gets a new oid. A policy of
-- another name on the table stops the file, as in 0054.
-- Frozen once applied anywhere, comments included.
create table if not exists account_premium_passes (
  organization_id bigint not null references organizations (id),
  account_id text not null
    constraint account_premium_passes_account_id_shape check (account_id ~ '^[A-Za-z0-9_-]{21}$'),
  expires_at timestamptz not null
    constraint account_premium_passes_expires_at_in_range
      check (expires_at >= '2000-01-01 00:00:00+00' and expires_at < '10000-01-01 00:00:00+00'),
  updated_at timestamptz not null default now(),
  primary key (organization_id, account_id)
);
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'account_premium_passes'::regclass and polname <> 'organization_isolation') then
    raise exception '0062: account_premium_passes holds a policy other than organization_isolation';
  end if;
end $$;
alter table account_premium_passes enable row level security;
alter table account_premium_passes force row level security;
drop policy if exists organization_isolation on account_premium_passes;
create policy organization_isolation on account_premium_passes as permissive for all to public
  using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
  with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
