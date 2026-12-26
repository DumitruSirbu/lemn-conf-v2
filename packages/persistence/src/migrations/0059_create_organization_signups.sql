-- ADR 0201 decisions 2, 4 and 6, with its note on where the password is chosen, and ADR 0197 decision 9. One row per
-- sign-up that is not yet an organization, or has just become one: the name asked for, the languages, the address to
-- confirm and the hash of the link's token. It is a platform table, so there is no row security and no policy: a link
-- is read by its token hash and a name by its slug, before any organization exists, and `organization_id` names one
-- only once the row is consumed. The column is therefore nullable, and the table is no tenant table; the catalogue
-- tests set it aside by name, as they do `organization_domains`.
--
-- The table holds no password, no hash of one and no version of the terms: both are chosen at the confirmation page,
-- not on the sign-up form (ADR 0201's note on where the password is chosen, and the owner's ruling that the terms
-- are accepted there too), so the row that waits for a link has nothing to keep. They reach `accounts` as values
-- bound by the provisioning call, and the first call to commit decides both. A consumed row holds no address either.
-- `organization_signups_consumption_is_two_way` makes both the database's rule and not only the code's: an
-- unconsumed row has both addresses and no organization; a consumed row has an organization, a `consumed_at` and
-- neither address. The check uses only `is null` and `is not null`, so it is never unknown and cannot pass a row by
-- being null.
--
-- Each value the provisioning batch copies into another table meets a check here at least as strict as that table's,
-- so a value that the target table's own check would refuse is refused when it is held and not when it is confirmed:
-- the display name as `organizations` and `organization_settings` have it, the two addresses as `accounts` has them
-- (the first also becomes the notification address, with the same bounds), the default language as
-- `accounts.locale`, and the languages and the default among them as `organization_settings` has them, with one more
-- check on the languages, below. Lengths are in characters, as `char_length` counts them. The slug is a DNS label of
-- 3 to 40 characters and has no hyphen pair in its third and fourth places: the product's own limits, inside the 63
-- `organizations` allows. That is all this table can say: a name that already belongs to an organization passes
-- here, and is refused at confirmation by `organizations_slug_is_unique`.
--
-- **A sign-up cannot be held for longer than a week.** `organization_signups_expires_within_a_week` bounds
-- `expires_at` by `created_at` plus 168 hours. The application role may write `expires_at` and not `created_at`, so
-- without the check a leaked credential could hold a name, and a working link, for ever. A week and not the ruled 24
-- hours, so that a change of the lifetime in code needs no migration; the 24 hours stay the code's rule
-- (`SIGN_UP_LIFETIME_HOURS`).
--
-- **A language named twice is refused here, which `organization_settings` does not.** A check cannot hold a subquery,
-- so the settings table takes `{ro,ro}` and leaves it to its reader and writer to refuse. Here
-- `organization_signups_locales_are_distinct` says it as one check of its own, which leaves
-- `organization_signups_locales_shape` word for word the settings table's: each position is compared with the ones
-- after it, as far as the eight languages `organization_signups_locales_shape` allows. A range of positions past the
-- end of the list is empty and matches nothing, so a shorter list passes. The subscripts assume the list starts at 1,
-- so the check says so, and a list that starts elsewhere, which the settings table accepts, is refused here. Without
-- the check a row that repeats a language would be held, provisioned, and then unreadable as settings.
--
-- **Reserved names are not refused here.** The list is the domain's (`RESERVED_SUBDOMAINS`, read case-insensitively by
-- `judgeSubdomain`), and `holdNameStatements` refuses a name on it before any statement is sent. A copy in SQL would
-- drift from that list, and this file is frozen once applied, so each change to the list would need another migration.
-- Nothing in the database backs the rule: a reserved name that reached the table by another way would become an
-- organization, unless one of that name already exists, which `organizations_slug_is_unique` refuses.
--
-- At most one unconsumed row holds a slug (a partial unique index). The index cannot test the clock, so an expired,
-- unconsumed row still holds its name until it is deleted, and the next sign-up for that name deletes it first, in the
-- same batch. `expires_at` is not null, so an unconsumed row is always either live or deletable.
--
-- `organization_id` references `organizations (id)` with no `on delete`, as every other organization key does. An
-- organization with a consumed sign-up row cannot be deleted until that row is: the prune is to delete a consumed
-- row once its retention has passed (nothing calls it yet), and a purge deletes it first. `on delete set null` would
-- be refused by the two-way check, and `cascade` would delete a row nobody asked to lose. No index is made on
-- `organization_id`.
--
-- **APPLY THIS BEFORE THE CODE THAT HOLDS A SIGN-UP RUNS, AND BEFORE ANY GRANT.** The grants on this table are a
-- separate step by the owner (docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md) and are not
-- in this file. Until the application role holds them, the application cannot hold a sign-up. The provisioning role's
-- grants on it are a later step of their own.
--
-- Unattended: the screen clears it, so it is not an attended migration. The foreign key locks `organizations` for the
-- moment the table is created. It follows `0058` in number order. Once applied anywhere, this file's bytes are frozen,
-- comments included: the ledger checksums the whole file. A change is a new migration.
create table if not exists organization_signups (
  id text primary key,
  token_hash text not null
    constraint organization_signups_token_hash_is_unique unique
    constraint organization_signups_token_hash_is_sha256 check (token_hash ~ '^[0-9a-f]{64}$'),
  slug text not null
    constraint organization_signups_slug_is_a_dns_label check (slug ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$')
    constraint organization_signups_slug_length check (char_length(slug) between 3 and 40)
    constraint organization_signups_slug_has_no_label_marker check (slug !~ '^.{2}-{2}'),
  display_name text not null
    constraint organization_signups_display_name_length check (char_length(display_name) between 1 and 120),
  email text
    constraint organization_signups_email_length check (char_length(email) between 3 and 254),
  email_normal_form text
    constraint organization_signups_email_normal_form_length check (char_length(email_normal_form) between 3 and 254),
  locales text[] not null
    constraint organization_signups_locales_shape check (
      cardinality(locales) between 1 and 8
      and array_ndims(locales) = 1
      and array_position(locales, null) is null
      and array_to_string(locales, ',') ~ '^[a-z]{2}(,[a-z]{2})*$'
      and char_length(array_to_string(locales, ',')) = 3 * cardinality(locales) - 1)
    constraint organization_signups_locales_are_distinct check (
      array_lower(locales, 1) = 1
      and not (locales[1] = any (locales[2:8]))
      and not (locales[2] = any (locales[3:8]))
      and not (locales[3] = any (locales[4:8]))
      and not (locales[4] = any (locales[5:8]))
      and not (locales[5] = any (locales[6:8]))
      and not (locales[6] = any (locales[7:8]))
      and not (locales[7] = any (locales[8:8]))),
  default_locale text not null
    constraint organization_signups_default_locale_shape check (default_locale ~ '^[a-z]{2}(-[a-z]{2})?$'),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  consumed_at timestamptz,
  organization_id bigint references organizations (id),
  constraint organization_signups_default_is_offered check (default_locale = any (locales)),
  constraint organization_signups_expires_within_a_week check (expires_at <= created_at + interval '168 hours'),
  constraint organization_signups_consumption_is_two_way check (
    (consumed_at is null and organization_id is null and email is not null and email_normal_form is not null)
    or (consumed_at is not null and organization_id is not null and email is null and email_normal_form is null))
);
create unique index if not exists organization_signups_one_unconsumed_per_slug
  on organization_signups (slug) where consumed_at is null;
