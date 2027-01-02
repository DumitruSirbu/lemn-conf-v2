-- ADR 0200; M22 plan section 12.2, D11 to D13, D15 and D16. One row per checkout, written before the provider is
-- called: which pack an account buys in its organization, for how many credits and what money. A grant takes its
-- credits and its account from this row and never from a provider's event. `order_ref` is the platform's own reference.
-- `provider_payment_id` is null until the provider names the payment. The key on `(provider, provider_payment_id)`
-- leads with no organization, because one provider payment is one intent whichever organization holds it: an id held
-- by another organization's row is refused although that row is invisible. `status` is one of the domain's intent
-- statuses; which moves between them are allowed is the code's rule and not the table's.
-- The row is read and written through the organization's own executor, so the table is tenant data: row security
-- enabled and forced, with the canonical `organization_isolation` policy of 0054. `organization_id` has no default.
-- There is no foreign key to `accounts`: ADR 0197 decision 10 leaves foreign keys from a shape-checked id undecided,
-- because they block deletes.
--
-- **APPLY THIS BEFORE THE CODE THAT READS IT SHIPS, AND BEFORE THE GRANT.** The grant to `app_designs` is a separate
-- step by the owner (docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md). Until the table and
-- the grant are both there, every read and write of an intent fails as a store error.
-- Not in the nightly export.
--
-- Attended (ADR 0096 decision 5): it changes row security, which the unattended screen refuses. The first apply is the
-- migration runner's, listed in `ATTENDED_MIGRATIONS`.
-- Re-running it changes no row. It drops and creates the policy again, so the policy gets a new oid. A policy of
-- another name on the table stops the file, as in 0054.
-- Frozen once applied anywhere, comments included.
create table if not exists payment_intents (
  organization_id bigint not null references organizations (id),
  account_id text not null
    constraint payment_intents_account_id_shape check (account_id ~ '^[A-Za-z0-9_-]{21}$'),
  order_ref text not null
    constraint payment_intents_order_ref_shape check (order_ref ~ '^[A-Za-z0-9_-]{21}$'),
  provider text not null
    constraint payment_intents_provider_shape check (provider ~ '^[a-z][a-z0-9-]{0,39}$'),
  pack_id text not null
    constraint payment_intents_pack_id_shape check (pack_id ~ '^[a-z0-9-]{1,40}$'),
  credits integer not null
    constraint payment_intents_credits_in_range check (credits between 1 and 1000000),
  amount_minor bigint not null
    constraint payment_intents_amount_minor_in_range check (amount_minor between 1 and 9007199254740991),
  currency text not null
    constraint payment_intents_currency_shape check (currency ~ '^[A-Z]{3}$'),
  status text not null
    constraint payment_intents_status_is_known
      check (status in ('pending', 'succeeded', 'declined', 'unknown', 'refunded')),
  provider_payment_id text
    constraint payment_intents_provider_payment_id_shape check (provider_payment_id ~ '^[A-Za-z0-9:_-]{1,150}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organization_id, order_ref),
  constraint payment_intents_provider_payment_id_is_unique unique (provider, provider_payment_id)
);
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'payment_intents'::regclass and polname <> 'organization_isolation') then
    raise exception '0066: payment_intents holds a policy other than organization_isolation';
  end if;
end $$;
alter table payment_intents enable row level security;
alter table payment_intents force row level security;
drop policy if exists organization_isolation on payment_intents;
create policy organization_isolation on payment_intents as permissive for all to public
  using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
  with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
