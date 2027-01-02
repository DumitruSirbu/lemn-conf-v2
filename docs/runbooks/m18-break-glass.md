# Runbook — break-glass: a deliberate cross-organization act, and the emergency disable of row security (M18 wave W8b)

Two procedures, both owner-run, both leaving a dated entry in the **Break-glass record** at the end of this file:

- **(a)** a deliberate read or repair of tenant rows (ADR 0197 decision 5);
- **(b)** the emergency disable of row security on every tenant table, and its re-enable (parent plan W8-5).

Row security (`0054`) is a backstop under the primary layer: every statement names its organization. Procedure (b)
returns M18 to that primary layer alone, the layer the F-1 cases proved. It is for a moment when the policies
themselves are what is failing, not for a bug in a store.

**Hygiene.** No URL or connection string appears here or in any record entry. `MIGRATION_DATABASE_URL` is set in your
shell and never printed.

## Preconditions (both procedures)

1. **A ticket.** Its identifier is `<ticket>` below. No ticket, no session.
2. **An operator.** Your name, for the record.
3. **The identity row**, run first in the session you will use:

   ```sql
   select current_user, r.rolbypassrls, (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relrowsecurity) as tables_with_row_security from pg_roles r where r.rolname = current_user
   ```

## The session wrapper: every session is one explicit transaction

Every session starts `begin;`, then `set local application_name = 'break-glass:<ticket>';` as its first statement, and ends
`commit;`. **`set local` takes effect only inside a transaction**: outside one it is silently a no-op (PostgreSQL warns
and changes nothing), so a session without the `begin;` leaves no mark in `pg_stat_activity` or the server log. Run the
whole wrapper as one script in one session. A statement sent on its own is its own transaction, and everything `local`
lapses at its end.

```sql
begin;
set local application_name = 'break-glass:<ticket>';
-- the session's statements, and nothing else
commit;
```

## Procedure (a): a deliberate cross-organization read or repair

Choose the narrowest branch that does the work.

### (a1) Work inside one organization

Act in that organization's context, set in the same transaction as the statements (ADR 0197 decision 5, its first path).
A role that does not bypass row security is then confined to that organization by the policy.

**With a `BYPASSRLS` credential, `set_config` confines nothing**: row security is not applied to that role at all, and
the owner on staging is one. Nothing but the statements themselves then keeps them inside the organization. So read the
identity row first, and **every (a1) statement names `organization_id = $org` in its `where`, or `organization_id` in
its insert column list**, whichever role runs it.

```sql
begin;
set local application_name = 'break-glass:<ticket>';
select set_config('app.org_id', '<organization id>', true);
-- each statement: organization_id = $org in its where, or organization_id in its insert column list
commit;
```

### (a2) Work that must cross organizations

Only for work that cannot be done one organization at a time. It runs as the **owner**, which holds `BYPASSRLS` on
staging and is **unmeasured on preview and production** (open gate S0.1). Creates no role.

Run the identity row first. **Stop** if `rolbypassrls` is false: the owner is then bound by `FORCE` like any other role,
every read would be empty and every write refused, and no result from it counts. Tell the owner.

`set local row_security = off;` follows the application name: PostgreSQL then raises an error, instead of filtering to
nothing, when the role does not bypass row security, so a read that would have come back silently empty fails loudly.

```sql
begin;
set local application_name = 'break-glass:<ticket>';
set local row_security = off;
-- the statements
commit;
```

`staff_audit_events` is a tenant table and is **not** used for the audit trail: a cross-organization act has no single
owning organization.

### (a) After the session

Append an entry to the **Break-glass record** below and commit it to git. The entry holds the ticket, date, operator,
reason and statements only: the statements with `$n` placeholders and no literal value, no row data, no personal data
and no URL.

## Procedure (b): the emergency disable

### The generator is read from the catalogue, and it stops on a surprise

The statements are not typed by hand. A read-only `select` lists every `public` table that has `relrowsecurity` or
`relforcerowsecurity`, together with whether it has an `organization_id` column, compares that set with the 27 tables of
`0054`'s literal list in **both directions**, and emits the statements only when the two sets are equal.

**Seven tables are allowed to be absent:** `organization_settings` (`0057`, M23), `daily_allowance_usage` (`0061`, M21),
`account_premium_passes` (`0062`, M21), `credit_ledger_entries` (`0064`, M22), `credit_balances` (`0065`, M22),
`payment_intents` (`0066`, M22) and `provider_events` (`0067`, M22). They have their own short list, `expected_later`,
beside `0054`'s. The generator reads the catalogue and not the ledger, so the same text serves a database at any ledger
level:

- where a table does not exist, nothing is expected of it and nothing is emitted for it, and no `STOP:` line appears;
- where it exists, it must have row security, or the generator prints a `STOP:` line;
- it is disabled with the others, and it is left out of the third statement, which gives the default `2` back to the
  tenant columns: none of the seven ever had one.

**At each ledger level** (counted from the text, not measured on a database). The before-`0055` form is for ledger 54
alone and emits two lines for each table it disables. The after-`0055` form is for every ledger from 55 on and emits
three for each of the 27 tables of `0054`'s list and two for each later table, which is 81 plus two for each later table
that exists. Each row gives the lines of the form its ledger uses:

| Ledger | Later tables that exist | Tables disabled | Lines emitted |
| --- | --- | --- | --- |
| 54, before-`0055` form | none | 27 | 54 |
| 55 or 56, after-`0055` form | none | 27 | 81 |
| 57 to 60 (M23 without M21), after-`0055` form | `organization_settings` | 28 | 83 |
| 61 (a failed apply of `0062`), after-`0055` form | and `daily_allowance_usage` | 29 | 85 |
| 62 (M21 applied), after-`0055` form | all three | 30 | 87 |
| 64 (a failed apply of `0065`), after-`0055` form | and `credit_ledger_entries` | 31 | 89 |
| 65 (a failed apply of `0066`), after-`0055` form | and `credit_balances` | 32 | 91 |
| 66 (a failed apply of `0067`), after-`0055` form | and `payment_intents` | 33 | 93 |
| 67 or later (M22 W2-D applied), after-`0055` form | all seven | 34 | 95 |

At ledger 60 neither M21 table exists, so the generator emits for 28 tables and mentions neither. At ledger 62 it
emits for 30, and so it does at 63 (`0063` adds no table, so the table above has no row for it). At 64 it emits for 31,
at 65 for 32, at 66 for 33 and from 67 on for 34. A statement is never emitted for a table that does not exist, so the
disable cannot fail on a missing one.
Nothing is emitted at all while any `STOP:` line exists, so a table left without row security by an earlier re-enable
blocks the whole disable until it is put right.

**Stop** if the generator emits any line beginning `STOP:`. A table with row security that `0054` does not list, or a
listed table without it, means this runbook is out of date or the catalogue was changed by hand. Run nothing it emitted,
and tell the owner. One line has a known cause: `STOP: <table> exists, is in the later list and has no row security`,
where `<table>` is `organization_settings`, `daily_allowance_usage`, `account_premium_passes`, `credit_ledger_entries`,
`credit_balances`, `payment_intents` or `provider_events`. It means an earlier
re-enable stopped after its first transaction. Until that table's own transaction (*The later tables*, below) has run,
row security is off on it, so a session that row security would bind, the application role among them, sees **every**
organization's rows of it. What the role can do beyond reading depends on the table:

- `organization_settings`: notification addresses can be read. Before the `0063` grant is applied the role holds
  `select` only, so it changes nothing. Once that grant is applied it also holds `update` of `locales`,
  `default_locale`, `display_name`, `notification_address`, `shop_phone_e164` and `revision`, so it could change those
  for **every** organization. Check which state the database is in before relying on either.
- `account_premium_passes`: it holds `select` only, so it changes nothing.
- `daily_allowance_usage`: it holds `select`, `delete`, `insert` and `update` of `used`. Every statement the application
  sends names its organization, so only a bug or a leaked credential could reach another organization's rows. Treat it
  as urgent all the same.
- `credit_ledger_entries`: before its grant the role holds nothing on it. Once granted it holds `select` and `insert` of
  seven columns, so it could read every organization's entries and add one naming **any** organization. It can change and
  delete none.
- `credit_balances`: before its grant the role holds nothing on it. Once granted it holds `select`, `insert` of three
  columns and `update` of `balance` and `updated_at`, so it could change **every** organization's balances. Treat it as
  urgent.
- `payment_intents`: before its grant the role holds nothing on it. Once granted it holds `select`, `insert` of nine
  columns and `update` of `status`, `provider_payment_id` and `updated_at`, so it could read every organization's
  intents, add one naming **any** organization, and mark **any** organization's intent succeeded or change its payment
  id. A grant takes its credits and account from the intent. Treat it as urgent.
- `provider_events`: before its grant the role holds nothing on it. Once granted it holds `select` and `insert` of four
  columns, so it could read every organization's events and add one naming **any** organization, whose key would make a
  later real event read as a repeat. It can change and delete none.

Run that table's transaction, check it, and only then the generator again.

#### After `0055`: the current form, for a database whose ledger holds `0055`

This is the current form: after the merge, the ledger on every M18 database holds `0055`. `0055` leaves the tenant
columns with no default, so disabling row security alone would leave inserts that name no organization failing
`not null`. This form emits the third statement per table, which restores the default `2`. It is identical to the
form below in everything but that statement.

After the disable, the default `2` is what lets two kinds of statement both work: M18 code, which names its
organization, and pre-M18-era statements, which do not and land in Lemnaria. What keeps M18 code inside its own
organization then is application scoping alone, the layer procedure (b) returns M18 to.

```sql
-- begin break-glass-generator after-0055
with expected(table_name) as (
  values
    ('designs'),
    ('design_share_links'),
    ('design_thumbnails'),
    ('design_notes'),
    ('design_request_states'),
    ('design_staff_seen'),
    ('design_price_notices'),
    ('accounts'),
    ('account_sessions'),
    ('account_email_tokens'),
    ('contact_submissions'),
    ('contact_submission_views'),
    ('staff_audit_events'),
    ('staff_change_digest_rounds'),
    ('staff_change_digest_entries'),
    ('price_book_versions'),
    ('price_book_draft'),
    ('catalogue_availability_head'),
    ('catalogue_availability_changes'),
    ('kitchen_defaults'),
    ('presets'),
    ('preset_working_copies'),
    ('translation_versions'),
    ('translation_draft'),
    ('rate_limit_counters'),
    ('csp_reports'),
    ('csp_report_cursor')
),
expected_later(table_name) as (
  values
    ('organization_settings'),
    ('daily_allowance_usage'),
    ('account_premium_passes'),
    ('credit_ledger_entries'),
    ('credit_balances'),
    ('payment_intents'),
    ('provider_events')
),
actual as (
  select
    c.relname::text as table_name,
    exists (
      select 1 from pg_attribute a
      where a.attrelid = c.oid and a.attname = 'organization_id' and a.attnum > 0 and not a.attisdropped
    ) as has_organization_id
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and (c.relrowsecurity or c.relforcerowsecurity)
),
mismatch as (
  select 'STOP: ' || a.table_name || ' has row security and is not in 0054''s list' as line, a.table_name
  from actual a
  where a.table_name not in (select table_name from expected)
    and a.table_name not in (select table_name from expected_later)
  union all
  select 'STOP: ' || e.table_name || ' is in 0054''s list and has no row security' as line, e.table_name
  from expected e
  where e.table_name not in (select table_name from actual)
  union all
  select 'STOP: ' || l.table_name || ' exists, is in the later list and has no row security' as line, l.table_name
  from expected_later l
  where to_regclass('public.' || l.table_name) is not null
    and l.table_name not in (select table_name from actual)
  union all
  select 'STOP: ' || a.table_name || ' has no organization_id column' as line, a.table_name
  from actual a
  where not a.has_organization_id
)
select line
from (
  select 0 as sort_group, m.table_name, m.line from mismatch m
  union all
  select 1, a.table_name, format('alter table public.%I no force row level security;', a.table_name)
  from actual a where not exists (select 1 from mismatch)
  union all
  select 2, a.table_name, format('alter table public.%I disable row level security;', a.table_name)
  from actual a where not exists (select 1 from mismatch)
  union all
  select 3, a.table_name, format('alter table public.%I alter column organization_id set default 2;', a.table_name)
  from actual a where not exists (select 1 from mismatch)
    and a.table_name not in (select table_name from expected_later)
) as emitted
order by table_name, sort_group
-- end break-glass-generator after-0055
```

#### Before `0055`: only for a database whose ledger ends at `0054`

```sql
-- begin break-glass-generator before-0055
with expected(table_name) as (
  values
    ('designs'),
    ('design_share_links'),
    ('design_thumbnails'),
    ('design_notes'),
    ('design_request_states'),
    ('design_staff_seen'),
    ('design_price_notices'),
    ('accounts'),
    ('account_sessions'),
    ('account_email_tokens'),
    ('contact_submissions'),
    ('contact_submission_views'),
    ('staff_audit_events'),
    ('staff_change_digest_rounds'),
    ('staff_change_digest_entries'),
    ('price_book_versions'),
    ('price_book_draft'),
    ('catalogue_availability_head'),
    ('catalogue_availability_changes'),
    ('kitchen_defaults'),
    ('presets'),
    ('preset_working_copies'),
    ('translation_versions'),
    ('translation_draft'),
    ('rate_limit_counters'),
    ('csp_reports'),
    ('csp_report_cursor')
),
expected_later(table_name) as (
  values
    ('organization_settings'),
    ('daily_allowance_usage'),
    ('account_premium_passes'),
    ('credit_ledger_entries'),
    ('credit_balances'),
    ('payment_intents'),
    ('provider_events')
),
actual as (
  select
    c.relname::text as table_name,
    exists (
      select 1 from pg_attribute a
      where a.attrelid = c.oid and a.attname = 'organization_id' and a.attnum > 0 and not a.attisdropped
    ) as has_organization_id
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and (c.relrowsecurity or c.relforcerowsecurity)
),
mismatch as (
  select 'STOP: ' || a.table_name || ' has row security and is not in 0054''s list' as line, a.table_name
  from actual a
  where a.table_name not in (select table_name from expected)
    and a.table_name not in (select table_name from expected_later)
  union all
  select 'STOP: ' || e.table_name || ' is in 0054''s list and has no row security' as line, e.table_name
  from expected e
  where e.table_name not in (select table_name from actual)
  union all
  select 'STOP: ' || l.table_name || ' exists, is in the later list and has no row security' as line, l.table_name
  from expected_later l
  where to_regclass('public.' || l.table_name) is not null
    and l.table_name not in (select table_name from actual)
  union all
  select 'STOP: ' || a.table_name || ' has no organization_id column' as line, a.table_name
  from actual a
  where not a.has_organization_id
)
select line
from (
  select 0 as sort_group, m.table_name, m.line from mismatch m
  union all
  select 1, a.table_name, format('alter table public.%I no force row level security;', a.table_name)
  from actual a where not exists (select 1 from mismatch)
  union all
  select 2, a.table_name, format('alter table public.%I disable row level security;', a.table_name)
  from actual a where not exists (select 1 from mismatch)
) as emitted
order by table_name, sort_group
-- end break-glass-generator before-0055
```

This form is for a database that has not yet applied `0055`: its ledger ends at `0054` (read `migrate:status` first).
There the column default is still `2` (`0037` to `0042`), so nothing needs restoring: the generator emits two statements
per table and the default is left alone. On a database whose ledger holds `0055`, use the form above instead, because
with no default and row security off an insert that names no organization fails `not null`.

#### Measured output of the generator

Measured on `lemn_conf_m18_w8a` on 2026-12-15 by the W8b coordinator session, as the role `staging-boss`
(`rolbypassrls` true), read-only, with the form before `0055` [coordinator-run, relayed]: it emitted 54 lines (27
`no force`, 27 `disable`) and no `STOP:` line. The live proof `qa-m18-w8b-guard-drift-and-break-glass.live.test.ts`
passed 21 of 21: it runs the generator in both forms against a planted extra table, a half-forced table, and the full
disable then re-enable, all rolled back [coordinator-run, relayed].

### Run the emitted statements, in one timed transaction

With the after-`0055` form, first take the read-only Lemnaria count in "After the after-`0055` form: what landed in
Lemnaria during the window" below, and keep its rows for the comparison after the re-enable.

1. Note the clock (or turn on `\timing` in `psql`). The time from the first statement to `commit;` goes in the record.
2. Paste every emitted line, unedited and in the order emitted, between the wrapper's `set local` and `commit;`:

   ```sql
   begin;
   set local application_name = 'break-glass:<ticket>';
   -- the generator's output, every line
   commit;
   ```

3. Policies are **left in place**. With row security disabled they are inert, and keeping them is what makes the
   re-enable one step.

### Post-check: nothing left enabled or forced

Run this read-only. It must return **no rows**:

```sql
select c.relname, c.relrowsecurity, c.relforcerowsecurity
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p') and (c.relrowsecurity or c.relforcerowsecurity)
```

Run this one too when you used the after-`0055` form. It must return **no rows**: every tenant column named
`organization_id` holds the default `2`. (`organization_domains` and `organization_signups` are platform tables and are excluded.)

```sql
select c.relname, pg_get_expr(d.adbin, d.adrelid) as column_default
from pg_attribute a
join pg_class c on c.oid = a.attrelid
join pg_namespace n on n.oid = c.relnamespace
left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
where n.nspname = 'public' and c.relkind in ('r', 'p') and a.attname = 'organization_id' and not a.attisdropped
  and c.relname not in ('organization_domains', 'organization_settings', 'organization_signups', 'daily_allowance_usage', 'account_premium_passes', 'credit_ledger_entries', 'credit_balances', 'payment_intents', 'provider_events')
  and pg_get_expr(d.adbin, d.adrelid) is distinct from '2'
```

`organization_settings` (`0057`), `daily_allowance_usage` (`0061`), `account_premium_passes` (`0062`),
`credit_ledger_entries` (`0064`), `credit_balances` (`0065`), `payment_intents` (`0066`) and `provider_events` (`0067`)
are excluded because none of them ever had a default, so none can hold `2`. A table that does not exist at this ledger
level is not in the answer either way.

### Re-enable: execute the file texts, and the ledger stays untouched

**Direct execution is only for re-enabling once the ledger already holds `0054`.** The first apply of `0054` is always the
migration runner, in one invocation, never this. The ledger holds `0054`, so the runner would apply nothing now, and the
file is frozen (ADR 0042: no edit, no checksum change). The same holds for `0055`: the ledger holds it after the merge.

**Wrap the file text as `begin;` then the text then `commit;`, in one session, with the default `search_path`** (set no
`search_path`, and use no pooled or per-statement connection). The file has no transaction of its own: a guard that
raises at table N would otherwise leave tables 1 to N-1 forced and the rest not. Inside the wrapper the raise rolls the
whole file back. Run it as the owner, with the session wrapper's `set local` line first, and paste each file's text
(named below), unedited, where its comment stands.

#### The later tables, when the ledger holds their files: one more transaction for each, after the form that matches the ledger

`0054`'s text and `0055`'s touch only M18's 27 tables. Each later table is forced by its own file: `organization_settings`
by `0057`, `daily_allowance_usage` by `0061`, `account_premium_passes` by `0062`, `credit_ledger_entries` by `0064`,
`credit_balances` by `0065`, `payment_intents` by `0066` and `provider_events` by `0067`. The generator disabled every one
that exists, so each stays without row security until its own transaction has run.

Run these **after** the transaction of the matching form below has committed. Run one transaction for each file the
ledger holds, in this order, and for no other file (read `migrate:status` first):

| Ledger | Files to run |
| --- | --- |
| 55 or 56 | none |
| 57 to 60 (M23 without M21) | `0057` |
| 61 | `0057`, then `0061` |
| 62 or 63 (M21 applied; `0063` adds no table, nothing to run for it) | `0057`, then `0061`, then `0062` |
| 64 (a failed apply of `0065`) | `0057`, then `0061`, then `0062`, then `0064` |
| 65 (a failed apply of `0066`) | `0057`, then `0061`, then `0062`, then `0064`, then `0065` |
| 66 (a failed apply of `0067`) | `0057`, then `0061`, then `0062`, then `0064`, then `0065`, then `0066` |
| 67 or later (M22 W2-D applied) | `0057`, then `0061`, then `0062`, then `0064`, then `0065`, then `0066`, then `0067` |

**Never run a file the ledger does not hold.** The file would then create its table, and that first apply is the
migration runner's (attended), never this. A table that does not exist has nothing to re-enable, and the generator
emitted nothing for it. Never insert into `schema_migrations`.

Each file is its own transaction, so a failure is contained. A file that raises is rolled back alone, and **row security
is then still off on its table only**: the tables of the other files, and M18's 27, are not touched by it. Run the
remaining files anyway, so that as few tables as possible stay open. Then tell the owner, who decides about the cause
(usually a policy of another name on that table), and run the failed file again as soon as the cause is gone. Until it
has run, the generator prints the `STOP:` line of the known cause above.

Run each as the owner, in one session with the default `search_path`, as above. Of each file's statements only the last
four write what this step is for: `enable`, `force`, and the policy dropped and created again, which restore row
security. The statement before them reads the catalogue and raises, rolling the whole transaction back, when a policy of
another name is on the table. The table statement is a no-op here, because the table exists, and so are `0061`'s and
`0064`'s indexes.
Two consequences of running the whole file: **the policy gets a new oid** (nothing in this repository refers to the
oid), and, for `0057` only, **a settings row that was deleted in the meantime is seeded again**, Lemnaria's with its
three `uses_deployment_*` flags true and the platform's with none. A row the owner edited is left as edited. `0057`'s two
seeds run each under its own organization's context and do nothing on `on conflict`. `0061`, `0062` and `0064` to `0067`
hold no seed and write no row.

Each post-check is read-only and must return **exactly one row**, with `relrowsecurity` true, `relforcerowsecurity` true
and `policy_count` 1. Anything else: **stop** and tell the owner.

##### `0057`: `organization_settings`

The file is `packages/persistence/src/migrations/0057_create_organization_settings.sql`. Paste its text, unedited:

```sql
begin;
set local application_name = 'break-glass:<ticket>';
-- 0057's file text, unedited
commit;
```

```sql
select c.relname, c.relrowsecurity, c.relforcerowsecurity, count(p.polname) as policy_count
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
left join pg_policy p on p.polrelid = c.oid
where n.nspname = 'public' and c.relname = 'organization_settings'
group by c.relname, c.relrowsecurity, c.relforcerowsecurity
```

##### `0061`: `daily_allowance_usage`

The file is `packages/persistence/src/migrations/0061_create_daily_allowance_usage.sql`. Paste its text, unedited:

```sql
begin;
set local application_name = 'break-glass:<ticket>';
-- 0061's file text, unedited
commit;
```

```sql
select c.relname, c.relrowsecurity, c.relforcerowsecurity, count(p.polname) as policy_count
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
left join pg_policy p on p.polrelid = c.oid
where n.nspname = 'public' and c.relname = 'daily_allowance_usage'
group by c.relname, c.relrowsecurity, c.relforcerowsecurity
```

##### `0062`: `account_premium_passes`

The file is `packages/persistence/src/migrations/0062_create_account_premium_passes.sql`. Paste its text, unedited:

```sql
begin;
set local application_name = 'break-glass:<ticket>';
-- 0062's file text, unedited
commit;
```

```sql
select c.relname, c.relrowsecurity, c.relforcerowsecurity, count(p.polname) as policy_count
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
left join pg_policy p on p.polrelid = c.oid
where n.nspname = 'public' and c.relname = 'account_premium_passes'
group by c.relname, c.relrowsecurity, c.relforcerowsecurity
```

##### `0064`: `credit_ledger_entries`

The file is `packages/persistence/src/migrations/0064_create_credit_ledger_entries.sql`. Paste its text, unedited:

```sql
begin;
set local application_name = 'break-glass:<ticket>';
-- 0064's file text, unedited
commit;
```

```sql
select c.relname, c.relrowsecurity, c.relforcerowsecurity, count(p.polname) as policy_count
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
left join pg_policy p on p.polrelid = c.oid
where n.nspname = 'public' and c.relname = 'credit_ledger_entries'
group by c.relname, c.relrowsecurity, c.relforcerowsecurity
```

##### `0065`: `credit_balances`

The file is `packages/persistence/src/migrations/0065_create_credit_balances.sql`. Paste its text, unedited:

```sql
begin;
set local application_name = 'break-glass:<ticket>';
-- 0065's file text, unedited
commit;
```

```sql
select c.relname, c.relrowsecurity, c.relforcerowsecurity, count(p.polname) as policy_count
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
left join pg_policy p on p.polrelid = c.oid
where n.nspname = 'public' and c.relname = 'credit_balances'
group by c.relname, c.relrowsecurity, c.relforcerowsecurity
```

##### `0066`: `payment_intents`

The file is `packages/persistence/src/migrations/0066_create_payment_intents.sql`. Paste its text, unedited:

```sql
begin;
set local application_name = 'break-glass:<ticket>';
-- 0066's file text, unedited
commit;
```

```sql
select c.relname, c.relrowsecurity, c.relforcerowsecurity, count(p.polname) as policy_count
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
left join pg_policy p on p.polrelid = c.oid
where n.nspname = 'public' and c.relname = 'payment_intents'
group by c.relname, c.relrowsecurity, c.relforcerowsecurity
```

##### `0067`: `provider_events`

The file is `packages/persistence/src/migrations/0067_create_provider_events.sql`. Paste its text, unedited:

```sql
begin;
set local application_name = 'break-glass:<ticket>';
-- 0067's file text, unedited
commit;
```

```sql
select c.relname, c.relrowsecurity, c.relforcerowsecurity, count(p.polname) as policy_count
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
left join pg_policy p on p.polrelid = c.oid
where n.nspname = 'public' and c.relname = 'provider_events'
group by c.relname, c.relrowsecurity, c.relforcerowsecurity
```

#### Ledger holds `0055` (the current form): `0054`'s text, then `0055`'s, in one transaction

`0054`'s file is `packages/persistence/src/migrations/0054_enable_row_level_security.sql` and `0055`'s is
`packages/persistence/src/migrations/0055_organization_has_no_default.sql`. Paste `0054`'s text, then `0055`'s, between
the same `begin;` and `commit;`, so that row security is enforced again and the defaults are dropped again in one
transaction:

```sql
begin;
set local application_name = 'break-glass:<ticket>';
-- 0054's file text, unedited
-- 0055's file text, unedited
commit;
```

The file's guard finds each policy still in place and unchanged, so the policy half does nothing and only `enable` and
`force` act. `0055`'s `drop default` then acts on the columns the after-`0055` disable gave the default `2` back to.
Never insert into `schema_migrations`, and never run the runner for this.

#### Ledger ends at `0054` (the form before `0055`)

Only for a database whose ledger ends at `0054`: paste `0054`'s file text alone, because the column default was never
touched and `0055` is not applied there.

```sql
begin;
set local application_name = 'break-glass:<ticket>';
-- 0054's file text, unedited
commit;
```

The guard behaves as above. Never insert into `schema_migrations`, and never run the runner for this.

#### Post-checks

Run the W8-2 post-check: the catalogue query in the **After** section of `docs/runbooks/m18-deploy-order.md`. Expect 27
rows, all `is_as_expected` true. **Stop** and tell the owner if any table is left unforced. The query returns one more
row for each later table the database holds, each with `is_listed` false: a 28th for `organization_settings` (ledger 57
or later), a 29th for `daily_allowance_usage` (61 or later), a 30th for `account_premium_passes` (62 or later; `0063`
adds no table), a 31st for `credit_ledger_entries` (64 or later), a 32nd for `credit_balances` (65 or later), a 33rd
for `payment_intents` (66 or later) and a 34th for `provider_events` (67 or later). At
ledger 60 that is 28 rows, and at ledger 62 it is 30. At ledger 67 it is 34. By that query's own rule an unlisted table with row security is not as
expected, so each of these rows reads `is_as_expected` false whether its table is protected or open: that column says
nothing about them. **The re-enable is not finished until the post-check of every later table the ledger holds has
returned `true`, `true` and 1.** Any other unlisted row still means **stop**.

When the ledger holds `0055`, also run this read-only post-check. It must return **no rows**: every tenant
`organization_id` default is null again, so no column has a default. A row means the paste of `0055`'s
text did not take effect, so **stop** and tell the owner.

```sql
select c.relname, pg_get_expr(d.adbin, d.adrelid) as column_default
from pg_attribute a
join pg_class c on c.oid = a.attrelid
join pg_namespace n on n.oid = c.relnamespace
left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
where n.nspname = 'public' and c.relkind in ('r', 'p') and a.attname = 'organization_id' and not a.attisdropped
  and c.relname <> 'organization_domains' and pg_get_expr(d.adbin, d.adrelid) is not null
```

#### After the after-`0055` form: what landed in Lemnaria during the window

While the default `2` stood, any insert that named no organization landed in Lemnaria instead of failing. Re-enable
does not move those rows. Run this read-only count as the owner **twice**: just before the disable and again after the
re-enable post-checks pass. It gives Lemnaria's row count per tenant table.

```sql
select c.relname,
  (xpath('/row/n/text()', query_to_xml(
    format('select count(*) as n from public.%I where organization_id = 2', c.relname), false, true, '')))[1]::text::bigint
    as lemnaria_rows
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
join pg_attribute a on a.attrelid = c.oid and a.attname = 'organization_id' and not a.attisdropped
where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relname <> 'organization_domains'
order by c.relname
```

A table whose count grew gained Lemnaria rows during the window. Name each such table and its increase in the
record's reason, never the rows, and tell the owner. Which of those rows belong elsewhere is the owner's call.

## Break-glass record

One dated entry per session, appended below and committed to git, whichever procedure ran. Copy the template.

Fields, and nothing else: the ticket, the date, the operator, the reason, and the statements. **Never put row data,
personal data, a URL or a connection string in an entry.** The statements hold `$n` placeholders and **no literal
value**: an id is named only by its kind and count, for example 1 accounts row by id, because an id can be personal data
and git history cannot be edited. The timing of a procedure (b) session goes in the reason.

### Entry template

```markdown
### <YYYY-MM-DD>: <ticket>

- **Ticket:** <ticket>
- **Date:** <YYYY-MM-DD>
- **Operator:** <name>
- **Reason:** <why, in a sentence or two; for procedure (b), the time from the first statement to commit>
- **Statements:**

  (the statements run, as text, with `$n` placeholders and no literal value; ids named by kind and count only, for
  example 1 accounts row by id; no result rows)
```

### Entries

### 2026-12-15: W8b-16-drill

- **Ticket:** W8b-16-drill
- **Date:** 2026-12-15
- **Operator:** M18 W8b coordinator session
- **Reason:** W8-5 drill on the W8b development database (`lemn_conf_m18_w8a`), as the role `staging-boss` with
  `rolbypassrls` true. Disable: 54 statements in one transaction, 211 ms; afterwards 0 tables had row security and 0
  were forced, and the application role with no context counted 1320 `price_book_versions` and 83
  `translation_versions` (0 before). The F-1 two-organization contract files run as the owner passed: 8 files, 94 of
  94. Re-enable: the text of `0054` in one transaction, 441 ms; afterwards 27 of 27 tables were enabled and forced and
  the policy oid digest was unchanged (821b91108848b98a); the catalogue test passed 9 of 9, the isolation test as the
  application role 86 of 86, and `migrate:status` reported level.
- **Statements:**

  Each inside the session wrapper of this runbook, with the ticket as the application name.

  1. The identity row of the preconditions, read-only.
  2. The generator, form before `0055`, read-only: it emitted 54 lines.
  3. In one transaction, every emitted line unedited and in order: 27 of
     `alter table public.<table> no force row level security;` then 27 of
     `alter table public.<table> disable row level security;`, one of each per table of the list of `0054`.
  4. As the application role with no organization context, before and after step 3, read-only:
     `select count(*) from price_book_versions;` and `select count(*) from translation_versions;`.
  5. In one transaction, the file text of `0054`, unedited.
  6. The W8-2 catalogue query of the deploy-order runbook, read-only.

### 2026-12-16: W9-7-drill

- **Ticket:** W9-7-drill
- **Date:** 2026-12-16
- **Operator:** M18 W9 coordinator session
- **Reason:** W8-5's repetition after `0055` (M18 W9 plan, D15), on `lemn_conf_m18_w8a` at ledger 55, as the role
  `staging-boss` with `rolbypassrls` true (identity row: 27 tables with row security). The generator, form after
  `0055`, emitted 81 lines and no `STOP:` line. Disable: 81 statements in one transaction, 4121 ms, sent one statement
  per round trip from a script over one WebSocket session (W8b's 211 ms was 54 statements). Afterwards the
  enabled-or-forced post-check returned 0 rows and all 27 tenant `organization_id` columns had the default `2`; the
  application role with no context counted 1436 `price_book_versions` and 96 `translation_versions` (0 before), and
  its insert into `designs` not naming the organization, in a transaction forced to fail, reached 22012 (the default
  was live; 42501 before). The F-1 two-organization contract files run as the owner passed: 5 files, 298 of 298.
  Re-enable: the text of `0054` then the text of `0055` in one transaction, 293 ms; afterwards the W8-2 catalogue
  query returned 27 rows, all `is_as_expected` true, the defaults post-check returned 0 rows, the policy oid digest
  was unchanged (ecaac46d0cfbc920), the application role with no context counted 0 again and its insert was refused
  42501. The catalogue, no-default and break-glass test files as the owner passed 61 of 61, the isolation and
  no-default files as the application role 89 of 89, and `migrate:status` reported level at 55.
- **Statements:**

  Each inside the session wrapper of this runbook, with the ticket as the application name.

  1. The identity row of the preconditions, read-only.
  2. The generator, form after `0055`, read-only: it emitted 81 lines.
  3. In one transaction, every emitted line unedited and in order: per table of the list of `0054`, one each of
     `alter table public.<table> no force row level security;`,
     `alter table public.<table> disable row level security;` and the form's default restore on
     `organization_id`, as the generator emits it.
  4. Both post-checks of the disable, read-only.
  5. As the application role with no organization context, before step 3, after it and after step 6, read-only:
     `select count(*) from price_book_versions;` and `select count(*) from translation_versions;`; and, in a
     transaction forced to fail, one insert into `designs` naming no organization.
  6. In one transaction, the file text of `0054`, then the file text of `0055`, unedited.
  7. The W8-2 catalogue query of the deploy-order runbook and the defaults post-check, read-only.
