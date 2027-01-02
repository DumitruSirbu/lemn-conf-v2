-- ADR 0200; M22 plan section 12.2, D13, D15 and D16. One row per account that has a ledger entry in its organization:
-- the balance those entries add up to. A spend locks this row. Only a reversal takes it below zero, so it has no lower
-- limit at zero. The named range check keeps every stored balance a safe integer, and a write past it fails whole.
-- The row is read and written through the organization's own executor, so the table is tenant data: row security
-- enabled and forced, with the canonical `organization_isolation` policy of 0054. `organization_id` has no default.
-- There is no foreign key to `accounts`: ADR 0197 decision 10 leaves foreign keys from a shape-checked id undecided,
-- because they block deletes.
--
-- **APPLY THIS BEFORE THE CODE THAT READS IT SHIPS, AND BEFORE THE GRANT.** The grant to `app_designs` is a separate
-- step by the owner (docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md). Until the table and
-- the grant are both there, every read and write of a balance fails as a store error.
-- Not in the nightly export.
--
-- Attended (ADR 0096 decision 5): it changes row security, which the unattended screen refuses. The first apply is the
-- migration runner's, listed in `ATTENDED_MIGRATIONS`.
-- Re-running it changes no row. It drops and creates the policy again, so the policy gets a new oid. A policy of
-- another name on the table stops the file, as in 0054.
-- Frozen once applied anywhere, comments included.
create table if not exists credit_balances (
  organization_id bigint not null references organizations (id),
  account_id text not null
    constraint credit_balances_account_id_shape check (account_id ~ '^[A-Za-z0-9_-]{21}$'),
  balance bigint not null
    constraint credit_balances_balance_is_safe check (balance between -9007199254740991 and 9007199254740991),
  updated_at timestamptz not null default now(),
  primary key (organization_id, account_id)
);
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'credit_balances'::regclass and polname <> 'organization_isolation') then
    raise exception '0065: credit_balances holds a policy other than organization_isolation';
  end if;
end $$;
alter table credit_balances enable row level security;
alter table credit_balances force row level security;
drop policy if exists organization_isolation on credit_balances;
create policy organization_isolation on credit_balances as permissive for all to public
  using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
  with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
