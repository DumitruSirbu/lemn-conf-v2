-- ADR 0197 decisions 1, 2 and 10. One row per account and UTC day: how many new kitchens the account has started that
-- day against its organization's daily allowance. The store judges and counts in one upsert, which never raises `used`
-- past the figure it is given, so a row holds 1 or more. It never decides on a read.
-- The row is read and written through the organization's own executor, so the table is tenant data: row security
-- enabled and forced, with the canonical `organization_isolation` policy of 0054. `organization_id` has no default.
-- There is no foreign key to `accounts`: decision 10 leaves foreign keys from a shape-checked id undecided, because
-- they block deletes. The index on (organization_id, day) serves the nightly prune of ended days.
--
-- **APPLY THIS BEFORE THE CODE THAT READS IT SHIPS, AND BEFORE THE GRANT.** The grant to `app_designs` is a separate
-- step by the owner (docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md). Until the table and
-- the grant are both there, every spend, read and prune of an allowance fails as a store error, and the nightly prune
-- answers 503.
-- Not in the nightly export: the allowance reads only the current day's row.
--
-- Attended (ADR 0096 decision 5): it changes row security, which the unattended screen refuses. The first apply is the
-- migration runner's, listed in `ATTENDED_MIGRATIONS`.
-- Re-running it changes no row. It drops and creates the policy again, so the policy gets a new oid. A policy of
-- another name on the table stops the file, as in 0054.
-- Frozen once applied anywhere, comments included.
create table if not exists daily_allowance_usage (
  organization_id bigint not null references organizations (id),
  account_id text not null
    constraint daily_allowance_usage_account_id_shape check (account_id ~ '^[A-Za-z0-9_-]{21}$'),
  day date not null,
  used integer not null
    constraint daily_allowance_usage_used_is_positive check (used >= 1),
  primary key (organization_id, account_id, day)
);
create index if not exists daily_allowance_usage_organization_day on daily_allowance_usage (organization_id, day);
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'daily_allowance_usage'::regclass and polname <> 'organization_isolation') then
    raise exception '0061: daily_allowance_usage holds a policy other than organization_isolation';
  end if;
end $$;
alter table daily_allowance_usage enable row level security;
alter table daily_allowance_usage force row level security;
drop policy if exists organization_isolation on daily_allowance_usage;
create policy organization_isolation on daily_allowance_usage as permissive for all to public
  using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
  with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
