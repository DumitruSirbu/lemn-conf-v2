-- M23 wave W2 (ADR 0197 decisions 2 and 7). One row per organization of what it chooses for itself: the languages it offers,
-- the one a visitor is sent to, its display name, an optional notification address, and three flags that say whether the
-- deployment's own notification address, shop phone and public origin are the organization's too.
-- The row is read through the organization's own executor, so the table is tenant data: row security enabled and forced,
-- with the canonical `organization_isolation` policy of 0054.
--
-- The two seeds name the two organizations 0036 created, by the slugs 0036 gave them, so no numeric id appears here. Each is
-- run under that organization's context: the migration runner forgets and re-applies every file from 0036 in its test, and
-- by then this table is forced, so a seed without its own context would be refused by the policy's check before `on
-- conflict` can make it a no-op. The context is set for the transaction only and is emptied before the switches.
--
-- The table accepts a language named twice, because a check cannot hold a subquery. The store and the reader refuse it.
--
-- **APPLY THIS BEFORE THE CODE THAT READS IT SHIPS, AND BEFORE THE GRANT.** The one grant, `select` to `app_designs`, is a
-- separate step by the owner (docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md). Before the grant
-- every read is unreadable, which hides the shop's phone.
--
-- Attended (ADR 0096 decision 5): it changes row security, which the unattended screen refuses. The first apply is the
-- migration runner's, listed in `ATTENDED_MIGRATIONS`. Re-running it changes nothing.
-- Frozen once applied anywhere, comments included.
create table if not exists organization_settings (
  organization_id bigint not null primary key references organizations (id),
  locales text[] not null
    constraint organization_settings_locales_shape check (
      cardinality(locales) between 1 and 8
      and array_ndims(locales) = 1
      and array_position(locales, null) is null
      and array_to_string(locales, ',') ~ '^[a-z]{2}(,[a-z]{2})*$'
      and char_length(array_to_string(locales, ',')) = 3 * cardinality(locales) - 1),
  default_locale text not null,
  display_name text not null
    constraint organization_settings_display_name_length check (char_length(display_name) between 1 and 120),
  notification_address text
    constraint organization_settings_notification_address_length check (char_length(notification_address) between 3 and 254),
  uses_deployment_notification_address boolean not null default false,
  uses_deployment_shop_phone boolean not null default false,
  uses_deployment_origin boolean not null default false,
  constraint organization_settings_default_is_offered check (default_locale = any (locales))
);
select set_config('app.org_id', id::text, true) from organizations where slug = 'lemnaria';
insert into organization_settings (organization_id, locales, default_locale, display_name,
  uses_deployment_notification_address, uses_deployment_shop_phone, uses_deployment_origin)
select id, array['ro', 'ru'], 'ro', display_name, true, true, true from organizations where slug = 'lemnaria'
on conflict (organization_id) do nothing;
select set_config('app.org_id', id::text, true) from organizations where slug = 'platform';
insert into organization_settings (organization_id, locales, default_locale, display_name)
select id, array['ro', 'ru'], 'ro', display_name from organizations where slug = 'platform'
on conflict (organization_id) do nothing;
select set_config('app.org_id', '', true);
alter table organization_settings enable row level security;
alter table organization_settings force row level security;
drop policy if exists organization_isolation on organization_settings;
create policy organization_isolation on organization_settings as permissive for all to public
  using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
  with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
