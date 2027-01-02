-- ADR 0200; M22 plan section 12.2, D15 and D16. One row per movement of an account's credits in its organization: a
-- grant, a spend, or the reversal of a grant. The ledger is append-only by privilege: `app_designs` is granted no
-- `UPDATE` and no `DELETE`. The primary key makes an idempotency key one entry of one account, and the partial unique
-- index lets a grant be reversed at most once. `effect_ref` names what a spend bought and is not part of an entry's
-- identity. The checks repeat the domain's rules for a key, a kind and a credit amount.
-- The row is read and written through the organization's own executor, so the table is tenant data: row security
-- enabled and forced, with the canonical `organization_isolation` policy of 0054. `organization_id` has no default.
-- There is no foreign key to `accounts`: ADR 0197 decision 10 leaves foreign keys from a shape-checked id undecided,
-- because they block deletes.
--
-- **APPLY THIS BEFORE THE CODE THAT READS IT SHIPS, AND BEFORE THE GRANT.** The grant to `app_designs` is a separate
-- step by the owner (docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md). Until the table and
-- the grant are both there, every read and write of the ledger fails as a store error.
-- Not in the nightly export.
--
-- Attended (ADR 0096 decision 5): it changes row security, which the unattended screen refuses. The first apply is the
-- migration runner's, listed in `ATTENDED_MIGRATIONS`.
-- Re-running it changes no row. It drops and creates the policy again, so the policy gets a new oid. A policy of
-- another name on the table stops the file, as in 0054.
-- Frozen once applied anywhere, comments included.
create table if not exists credit_ledger_entries (
  organization_id bigint not null references organizations (id),
  account_id text not null
    constraint credit_ledger_entries_account_id_shape check (account_id ~ '^[A-Za-z0-9_-]{21}$'),
  idempotency_key text not null
    constraint credit_ledger_entries_idempotency_key_shape check (idempotency_key ~ '^[A-Za-z0-9:_-]{1,200}$'),
  kind text not null
    constraint credit_ledger_entries_kind_is_known check (kind in ('grant', 'spend', 'reversal')),
  credits integer not null
    constraint credit_ledger_entries_credits_in_range check (credits between 1 and 1000000),
  reverses_key text
    constraint credit_ledger_entries_reverses_key_shape check (reverses_key ~ '^[A-Za-z0-9:_-]{1,200}$'),
  effect_ref text
    constraint credit_ledger_entries_effect_ref_shape check (effect_ref ~ '^[A-Za-z0-9:_-]{1,200}$'),
  created_at timestamptz not null default now(),
  constraint credit_ledger_entries_reverses_key_on_reversals_only
    check ((reverses_key is not null) = (kind = 'reversal')),
  constraint credit_ledger_entries_effect_ref_on_spends_only check (effect_ref is null or kind = 'spend'),
  primary key (organization_id, account_id, idempotency_key)
);
create unique index if not exists credit_ledger_entries_one_reversal_per_grant
  on credit_ledger_entries (organization_id, account_id, reverses_key) where kind = 'reversal';
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'credit_ledger_entries'::regclass and polname <> 'organization_isolation') then
    raise exception '0064: credit_ledger_entries holds a policy other than organization_isolation';
  end if;
end $$;
alter table credit_ledger_entries enable row level security;
alter table credit_ledger_entries force row level security;
drop policy if exists organization_isolation on credit_ledger_entries;
create policy organization_isolation on credit_ledger_entries as permissive for all to public
  using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
  with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
