-- ADR 0201 decision 5, with its dated note on the transaction id. The provisioning role, `app_provisioning`, chooses
-- the `app.org_id` it runs under, so row security accepts whatever organization it names: the policy stops an accident
-- and not a process that holds the credential. Without this file such a process could insert an administrator into any
-- organization, a higher price-book or translation version that replaces what an organization shows, or a host that
-- maps to an organization that already exists. This is the database's own refusal of that, for that role alone.
--
-- One trigger function, `refuse_provisioning_insert_for_an_existing_organization`, and a `before insert for each row`
-- trigger on each of the ten tables the role may insert into and that carry an `organization_id`:
-- `organization_domains`, `accounts`, `organization_settings`, `csp_report_cursor`, `catalogue_availability_head`,
-- `kitchen_defaults`, `translation_versions`, `translation_draft`, `price_book_versions` and `price_book_draft`. Not
-- `organizations`, which has no `organization_id` (the function reads it instead), and not `organization_signups`,
-- where the role may not insert. A later table that a new organization needs a row in is added to the seed, the grant,
-- the guard and the privilege test together, in a migration of its own.
--
-- The function returns the row at once unless `current_user` is exactly `app_provisioning`: the owner's seeds, the
-- application role's client registration and every other role behave as before. The role is named by a literal and
-- never by a `to app_provisioning` clause, so the file applies on a database where the role does not exist (a
-- developer's, or one before the owner has created it). The price of the literal is that a renamed role switches the
-- guard off; the privilege test asserts that the provisioning connection is exactly `app_provisioning`.
--
-- For that role it raises `P0001` unless the row's organization was created in this very transaction: an
-- `organizations` row with that id whose `xmin` is the current transaction's id and whose `created_at` is `now()`. A
-- null `organization_id` finds no such row and is refused too. `P0001` is not what a missing grant or a row security
-- refusal says (both `42501`), so a test tells the three apart. The message names the rule and no value of the row. A
-- `before` trigger runs ahead of the policy's check, so for an existing organization this answers first. A row of a
-- new organization that names another context is refused by the policy on the nine tables that have row security;
-- `organization_domains` has none and accepts it.
--
-- **Why `xmin` as well as `created_at`.** `created_at` defaults to `now()`, which is the transaction's start time, and
-- two transactions that start at one instant share it: `created_at = now()` alone says "created at this instant" and
-- not "created by this transaction". `xmin` names the transaction that wrote the row. The role holds no grant to write
-- either, so it cannot forge them. ADR 0201's list of rejected alternatives says that comparing `xmin` was rejected
-- because `created_at` says the same; its dated note of 2026-12-23 says that sentence was wrong, and this file follows
-- the note. The role is granted `select (xmin)` on `organizations` for this (the runbook has the grant). **Why
-- `created_at` as well as `xmin`.** An update rewrites `xmin`, so an old organization updated earlier in the same
-- transaction would look new; and transaction ids are reused after about four billion, so a very old row could carry
-- the current one. A later version of the function must keep both.
--
-- **An organization made inside a savepoint is not recognised.** A row inserted after a `savepoint` carries the
-- subtransaction's id in `xmin`, while `pg_current_xact_id()` is the top-level id, so an organization created inside a
-- savepoint, or inside a PL/pgSQL block with an exception handler, which is one, is not recognised and its rows are
-- refused. The provisioning batch is one flat transaction with no savepoint, so nothing legitimate is refused; the
-- refusal is in the safe direction.
--
-- The function is `SECURITY INVOKER`: it runs with the rights of the role that inserts and adds none. The only columns
-- of `organizations` that `app_provisioning` may read are `id`, `created_at` and `xmin`. Its `search_path` is empty
-- and every table, function and type in it is schema-qualified, so an object of the same name in another schema cannot
-- stand in for one it uses. The operators `=` and `<>` are not qualified: with an empty path they are found in the
-- system catalogue alone.
--
-- **What this does not protect** (ADR 0201 decision 5, *What remains*, and its dated note of 2026-12-24; the ADR's
-- status says what the owner was told of it). Whoever controls the public process can still create any number of new
-- organizations, each with its own administrator, and take names; read the id and the creation time of every
-- organization; read and alter every pending sign-up, and alter used ones, which can lose that person's way to the
-- login page and opens no organization; map a host that nobody has mapped yet to an organization it has just created,
-- so every host that serves Lemnaria must be in `organization_domains` before `PROVISIONING_DATABASE_URL` is set on
-- that deployment; and do everything `app_designs` can do, which includes forging a session for an existing
-- administrator. It can also stop sign-ups until the owner repairs them: by inserting organizations under ids ahead of
-- the sequence, so that a sign-up that draws one of them fails, or, as any login role can, by changing the role's own
-- password or session defaults. It guards only inserts: the role holds no `update`, `delete` or `truncate` on a tenant
-- table, and a trigger is not what keeps it from them. It does not bind the owner or any other role, which return at
-- once: a role that is given membership of `app_provisioning` and inherits its grants inserts under its own name,
-- unguarded, so no role is ever made a member that inherits. An owner can disable a trigger. It does not make a
-- compromised process safe.
--
-- **M20's invitations** insert an account into an organization that already exists, so this file refuses them. M20 W6
-- extends the function by one clause, a live invitation for the row's organization and address, in a migration of its
-- own that replaces the function (`create or replace`); this file is not edited.
--
-- **APPLY THIS BEFORE `PROVISIONING_DATABASE_URL` IS SET ON ANY DEPLOYMENT.** Every host Lemnaria serves is mapped
-- before that variable is set, too: the guard cannot stop the role from mapping a host that nobody has mapped yet. The
-- role and its grants are separate steps by the owner
-- (docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md) and are not in this file; it grants
-- nothing to any role by name.
--
-- Attended (ADR 0096 decision 5): these are the repository's first function and first trigger, which the unattended
-- screen does not recognise, so it is in `ATTENDED_MIGRATIONS`; on preview and production it is applied by the owner,
-- in the one attended session. Creating a trigger takes a `SHARE ROW EXCLUSIVE` lock on its table, and the runner
-- sends the file as one transaction, so the locks of all ten tables, which the application reads and writes, are held
-- until it commits; the apply is short, and the runbook says what to check first. Re-runnable: `create or replace` for
-- the function and for each trigger, nothing dropped, so a second run on an intact database changes nothing. A second
-- run also enables again a trigger that somebody had disabled, without saying so. Frozen once applied anywhere,
-- comments included: the ledger checksums the whole file. A change is a new migration.
create or replace function public.refuse_provisioning_insert_for_an_existing_organization()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user <> 'app_provisioning' then
    return new;
  end if;
  if not exists (
    select 1
    from public.organizations as organization_made_here
    where organization_made_here.id = new.organization_id
      and organization_made_here.xmin = pg_catalog.pg_current_xact_id()::pg_catalog.xid
      and organization_made_here.created_at = pg_catalog.now()
  ) then
    raise exception 'ADR 0201 decision 5: the provisioning role may add a row only for an organization '
      'created in this same transaction'
      using errcode = 'P0001';
  end if;
  return new;
end
$$;
create or replace trigger provisioning_insert_guard before insert on public.organization_domains
  for each row execute function public.refuse_provisioning_insert_for_an_existing_organization();
create or replace trigger provisioning_insert_guard before insert on public.accounts
  for each row execute function public.refuse_provisioning_insert_for_an_existing_organization();
create or replace trigger provisioning_insert_guard before insert on public.organization_settings
  for each row execute function public.refuse_provisioning_insert_for_an_existing_organization();
create or replace trigger provisioning_insert_guard before insert on public.csp_report_cursor
  for each row execute function public.refuse_provisioning_insert_for_an_existing_organization();
create or replace trigger provisioning_insert_guard before insert on public.catalogue_availability_head
  for each row execute function public.refuse_provisioning_insert_for_an_existing_organization();
create or replace trigger provisioning_insert_guard before insert on public.kitchen_defaults
  for each row execute function public.refuse_provisioning_insert_for_an_existing_organization();
create or replace trigger provisioning_insert_guard before insert on public.translation_versions
  for each row execute function public.refuse_provisioning_insert_for_an_existing_organization();
create or replace trigger provisioning_insert_guard before insert on public.translation_draft
  for each row execute function public.refuse_provisioning_insert_for_an_existing_organization();
create or replace trigger provisioning_insert_guard before insert on public.price_book_versions
  for each row execute function public.refuse_provisioning_insert_for_an_existing_organization();
create or replace trigger provisioning_insert_guard before insert on public.price_book_draft
  for each row execute function public.refuse_provisioning_insert_for_an_existing_organization();
