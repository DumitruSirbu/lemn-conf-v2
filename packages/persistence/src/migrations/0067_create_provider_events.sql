-- ADR 0200; M22 plan section 12.2, D15, D16 and D19. One row per payment provider event, so that a repeat is recorded
-- once. The primary key `(provider, dedupe_key)` leads with no organization: the same event sent to a second
-- organization records nothing, although the first row is invisible there. `event_status` is the status the event
-- reported, not what came of it. `app_designs` is granted no `DELETE`, so events are not pruned.
-- The row is read and written through the organization's own executor, so the table is tenant data: row security
-- enabled and forced, with the canonical `organization_isolation` policy of 0054. `organization_id` has no default.
--
-- **APPLY THIS BEFORE THE CODE THAT READS IT SHIPS, AND BEFORE THE GRANT.** The grant to `app_designs` is a separate
-- step by the owner (docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md). Until the table and
-- the grant are both there, every provider event fails as a store error.
-- Not in the nightly export.
--
-- Attended (ADR 0096 decision 5): it changes row security, which the unattended screen refuses. The first apply is the
-- migration runner's, listed in `ATTENDED_MIGRATIONS`.
-- Re-running it changes no row. It drops and creates the policy again, so the policy gets a new oid. A policy of
-- another name on the table stops the file, as in 0054.
-- Frozen once applied anywhere, comments included.
create table if not exists provider_events (
  organization_id bigint not null references organizations (id),
  provider text not null
    constraint provider_events_provider_shape check (provider ~ '^[a-z][a-z0-9-]{0,39}$'),
  dedupe_key text not null
    constraint provider_events_dedupe_key_shape check (dedupe_key ~ '^[!-~]{1,255}$'),
  event_status text not null
    constraint provider_events_event_status_is_known
      check (event_status in ('pending', 'succeeded', 'declined', 'refunded')),
  received_at timestamptz not null default now(),
  primary key (provider, dedupe_key)
);
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'provider_events'::regclass and polname <> 'organization_isolation') then
    raise exception '0067: provider_events holds a policy other than organization_isolation';
  end if;
end $$;
alter table provider_events enable row level security;
alter table provider_events force row level security;
drop policy if exists organization_isolation on provider_events;
create policy organization_isolation on provider_events as permissive for all to public
  using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
  with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
