# Runbook — the M18 deploy order, per environment (M18 wave W8b)

This is the owner's checklist for putting M18 onto **preview** and **production**: parent plan §5.4 steps 0 to 5, with
its 2026-12-15 amendment (`docs/milestones/done/M18-multi-tenant-foundation.md`), and W8-3's pre-checks. The decisions behind
it are ADR 0197 decision 11 (the order of a deploy is part of the design) and ADR 0096 decision 5 (an attended file is
applied by hand, never by the pipeline). Preview and production receive nothing of M18 until this runs.

**Who and when.** The owner, in one attended sitting that covers both environments, with no soak between the steps
(parent Q6). An agent never runs this against preview or production.

**Hygiene.** The environment is named `preview` or `production` in every command and is never a URL.
`MIGRATION_DATABASE_URL` is set in your shell for that environment and is never printed, pasted or written into the
session record. Delete nothing and overwrite nothing to make a check pass: report what you saw and let the owner decide.

**Executed 2026-12-24 on both environments** (production last, 19:01:39 UTC). The record is ADR 0197's note of that date.
This page is kept as the procedure that ran; do not run it again.

**Sent here by `migrate:attended-pending-check` for `0057` or `0060`? (2026-12-25)** Their order is in
[the grants runbook](applying-a-table-migration-and-its-application-role-grant.md), section *`0056` to `0060`, merged ahead
of M23*, not here.

**Sent here by `migrate:attended-pending-check` for `0061` or `0062`? (2026-12-26)** Their order is in the same runbook,
section *For `0061_create_daily_allowance_usage.sql` and `0062_create_account_premium_passes.sql` (M21 wave W3)*, not
here. It is apply, then grant, then merge.

**Sent here by `migrate:attended-pending-check` for `0064` to `0067`? (2027-01-01)** Their order is in the same runbook,
section *For `0064_create_credit_ledger_entries.sql`, `0065_create_credit_balances.sql` and the two payment tables (M22
wave W2)*, not here. It is merge, then apply, then grant, and that section is not ready to run until wave W2-E.

## How to read this runbook

- Every refusal is a sentence that begins **Stop**. Where one applies and its condition is not met, do not run the next
  step. Write down what you saw and ask the owner.
- The **session record** is your own note, one for each environment. It holds the restore instant, the export names and
  counts, the before-counts, the commit read back, and the output you quote. It holds no connection string.
- `migrate:status` and `migrate:attended-pending-check` read the ledger and change nothing. `migrate` applies files.

## The order across the two environments: merge once

There is one merge, and it deploys **production** at once, whichever environment you are working on. So the steps are
not "all of preview, then all of production":

1. Pre-check A, step 0, step 1 and step 1b on **preview**, then the same four on **production**.
2. Step 2, the merge, **once**.
3. Pre-check C, steps 3 to 5 and **After** on **preview**, then the same on **production**, in the same sitting.

**Stop** before step 2 unless both environments' session records hold step 1's level read-back and every read-back of
step 1b. Merging with production not expanded puts M18 code on a database that lacks its columns.

After steps 3 to 5 on preview, the preview deployments of branches that do not contain M18 stop working until they are
rebased, because preview deployments share that database (ADR 0054).

## The open gate: S0.1 (owner-run, met 2026-12-24)

*Measured by the owner on 2026-12-24 on preview and production (ADR 0197's note of that date). The text below is the gate
as it stood before that.*

S0.1 is the role attributes on preview and production: whether each environment's migration role holds `BYPASSRLS`, and
the attributes of its application role (ADR 0197, W0 note, S0.1). It was measured on staging only. **It is an open M18
gate, owed before this runbook runs on preview or production**, and W8b closes with it open (plan D15). No agent has
measured or recorded it. Until the owner has measured it, the identity row below is how you find out, at the moment it
matters.

## The identity row (run it first, in the SQL editor session you use for the owner steps)

Before `0054`, any role that can `select` sees every row. After `0054`, only a role that bypasses row security does.
This row makes an answer from the wrong role visibly invalid instead of quietly clean:

```sql
select current_user, r.rolbypassrls, (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relrowsecurity) as tables_with_row_security from pg_roles r where r.rolname = current_user
```

**The validity rule: an answer to the pre-flight or to a count counts only from a role whose `rolbypassrls` is true.** A
role whose `rolbypassrls` is false reads 0 rows from every table that has row security (`tables_with_row_security`
above 0), so a zero-violation answer from it proves nothing.

**Stop** if `rolbypassrls` is false: do not run the pre-flight or take counts with that role. Use the owner role, or
tell the owner.

## The two variables (once per environment, by name; never open a value)

In Vercel's environment variables, for the environment this session deploys:

- `LEMNARIA_E2E_RATE_LIMIT_POLICY` must be **absent**. It is test instrumentation that replaces the rate limits' figures.
- `DIGEST_SECRET` must be **present**. The rate limits' keys are computed with it.

**Stop** before step 2 if either is not so. Write down which name it was: changing a variable is the owner's own decision,
never an agent's (`docs/best-practices/environments-and-resources.md`).

## The unfinished sessions (before step 1, and again before steps 3 to 5)

A migration that alters a table waits for every open transaction that has read it, and every later query waits behind
the migration. One forgotten session can therefore make the whole site wait. In the environment's SQL editor:

```sql
select pid, usename, state, now() - xact_start as open_for from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() and coalesce(backend_type, 'client backend') = 'client backend' and (xact_start < now() - interval '1 minute' or state is null)
```

**Stop** if an unfinished session is listed: close it where it was opened, if it is yours, and run the query again. A row
whose `state` is empty belongs to a role you cannot inspect; ask before going on. End no session by its `pid` from here.

## Pre-check A: before step 0

Run from a checkout of the tag `m18-expand` (commit `fcd49ed0`; its highest migration is `0047`):

```bash
pnpm --filter @lemnaria/persistence run migrate:status <environment>
```

**`migrate:status` exits 1 here because files are pending** (`0036` to `0047` are ahead of the ledger). The **Stop**
condition is the ledger and the pending list it prints, not the exit code. Only step 1's read-back and the **After**
section expect it to be level.

**Stop** before step 1 unless the ledger ends at `0035`, or at the cut's last pre-M18 file. STATUS records `0034` and
`0035` applied on preview and production in M13 and M14, so the cut is `0035_create_translation_draft.sql`.

## Step 0: the restore point

1. Record the instant for Neon's instant restore (UTC): `docs/runbooks/design-db-restore.md`, Path 1.
2. Run the three backup exports (ADR 0012) and quote their names and counts.
3. Take M-3's before-counts, in this session, as a role whose `rolbypassrls` is true (the identity row first), by the
   rule in **M-3: what the counts must show** below. Write T0 and every count in the session record.

**Stop** before step 1 unless step 0's instant, the three exports' names and counts, and the before-counts with T0 are
written in the session record. The backup is what makes steps 3 to 5 recoverable in data.

### M-3: what the counts must show

**Amendment of the parent plan's M-3 rule: coordinator ruling 2026-12-15; the equality rule cannot hold on a live site.**
M-3 asked that every after-count equal its before-count. A live site takes new rows between step 0 and the After
section, and the application deletes some rows on a normal path, so the rule is now: **nothing that existed at step 0
was lost or moved**, except where the application itself deletes. New rows are expected and are never a stop condition.

**Three classes, from the code.** Each of the 27 tenant tables is in exactly one. A table is **pruned** when the code in
`packages/persistence/src` or `apps/web/src` runs a `delete from` that table on a normal path (a test-only helper is
not one, and a soft delete such as `deleted_by_client_at` or `revoked_at` is not a row delete); else it is **exact** if
it has a creation timestamp written once, else **weaker**. The table below is the classification, with the file and line
of each delete. This table is M18's 27 and is frozen. A tenant table a later milestone adds (`organization_settings`,
`0057`; `daily_allowance_usage`, `0061`; `account_premium_passes`, `0062`; `credit_ledger_entries`, `0064`;
`credit_balances`, `0065`; `payment_intents`, `0066`; `provider_events`, `0067`) is not classified here and no test fails for it; a new delete on one of the 27 is still read against this table.

<!-- begin m3-classes -->

| Table | Class | Age column | Ordered id | Delete at |
| --- | --- | --- | --- | --- |
| `designs` | exact | `created_at` | none | none |
| `design_share_links` | exact | `created_at` | none | none |
| `design_notes` | exact | `created_at` | none | none |
| `accounts` | exact | `created_at` | none | none |
| `account_sessions` | exact | `created_at` | none | none |
| `account_email_tokens` | exact | `created_at` | none | none |
| `contact_submissions` | exact | `created_at` | none | none |
| `contact_submission_views` | exact | `created_at` | none | none |
| `staff_audit_events` | exact | `occurred_at` | none | none |
| `staff_change_digest_rounds` | exact | `claimed_at` | none | none |
| `price_book_versions` | exact | `published_at` | `sequence_number` | none |
| `catalogue_availability_changes` | exact | `changed_at` | `revision` | none |
| `preset_working_copies` | exact | `created_at` | none | none |
| `translation_versions` | exact | `published_at` | `sequence_number` | none |
| `design_request_states` | weaker | none | none | none |
| `design_staff_seen` | weaker | none | none | none |
| `design_price_notices` | weaker | none | none | none |
| `price_book_draft` | weaker | none | none | none |
| `catalogue_availability_head` | weaker | none | none | none |
| `kitchen_defaults` | weaker | none | none | none |
| `translation_draft` | weaker | none | none | none |
| `staff_change_digest_entries` | weaker | none | none | none |
| `csp_reports` | weaker | none | none | none |
| `csp_report_cursor` | weaker | none | none | none |
| `presets` | pruned | `created_at` | none | `packages/persistence/src/staff-preset-statements.ts:592` |
| `design_thumbnails` | pruned | `captured_at` | none | `packages/persistence/src/account-kitchen-statements.ts:270` |
| `rate_limit_counters` | pruned | none | none | `packages/persistence/src/rate-limit-statements.ts:57` |

<!-- end m3-classes -->

Why each **pruned** table is one:

- `presets`: the owner's console deletes a preset (`staff-preset-statements.ts`).
- `design_thumbnails`: a client removing their own kitchen deletes its picture, while the `designs` row is only marked
  deleted (`account-kitchen-statements.ts`). `designs` itself is never hard-deleted by the application, so it stays exact.
- `rate_limit_counters`: the nightly prune removes expired windows (`rate-limit-statements.ts`).

The code deletes from no other tenant table. In particular it never deletes a session, an e-mail token or a share link
(each is marked with `revoked_at` or `used_at`), and the CSP report ring (`csp_reports`) overwrites a slot by upsert, so
its count only rises to the ring's capacity: it stays weaker. A **weaker** table has no creation timestamp written once
(its timestamps, `changed_at`, `seen_at`, `acknowledged_at`, `updated_at`, `saved_at`, `received_at`, are rewritten with
the row) and no ordered id to pin. The age column of a pruned table only dates a row (`captured_at` is rewritten on
each capture, so a row it dates at or before T0 certainly existed at T0; a later row is simply not examined).

**Cascades.** A delete of a pruned table's row must not delete rows of an exact table: `m18-deploy-order-runbook.test.ts` reads every `on delete cascade` key from the migrations and fails if any child of a pruned table is classed exact. Today none is.

**At step 0**, run one `begin read only;` ... `commit;` script, so that `now()` is one value for every table. That value
is **T0**, the database's own `now()`: write it in the session record, in UTC and at full precision, and confirm every row
of the script shows the same T0. Per tenant table, in the same statement as the count, record:

- the count of rows created at or before T0, by the table's own creation timestamp column;
- where the table has an ordered id, the max of it over those same rows.

The column `organization_id` does not exist at step 0 (the ledger ends at `0035`), so "per organization" is one group
here: every row that exists now becomes organization `2` at `0037` to `0042`.

For a table with an age column (every exact and two pruned tables), with the table, column and ordered id (only where
the table has one) taken from the list above:

```sql
select now() as t0, count(*) as rows_at_or_before_t0, max(<ordered id>) as max_id
from <table> where <age column> <= now()
```

For a weaker table, and for `rate_limit_counters`, which has no age column: `select now() as t0, count(*) as row_count from <table>`.

## Step 1: expand, from the tag, before the merge lands (merging deploys production)

From the checkout of `m18-expand`, with `MIGRATION_DATABASE_URL` set for the environment:

```bash
pnpm --filter @lemnaria/persistence run migrate <environment>
pnpm --filter @lemnaria/persistence run migrate:status <environment>
```

`migrate:status` must show the ledger ending at `0047`, and level. Quote both outputs and the duration.

## Step 1b: the column grants, owner-run, after step 1 and before step 2

Apply the M18 grant sections of `docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md`, each as
its own section says, and quote each read-back:

- `## For 0036_create_organizations.sql (M18 wave W1, added 2026-12-11)`
- `## For M18 wave W6b: the presets' organization column (added 2026-12-13)`
- `## For M18 W4b: INSERT (organization_id) on accounts (M18 wave W4b, added 2026-12-13)`
- `## M18 W5 column grants (§5.4 step 1b)`
- `## For the price dashboard's INSERT (organization_id) grants (M18 wave W6a, added 2026-12-13)`
- `## For M18 wave W6b: the translations' organization column (added 2026-12-14)`

*The first section was added on 2026-12-24, during the go-live: this list had left it out. Without its two `GRANT SELECT`
statements the application role cannot read `organizations` or `organization_domains`, so no request resolves its
organization.*

M18 code needs them: without them the contact upsert and every insert on a column-`INSERT` table answer 42501.

**Stop** before step 2 unless step 1 left the ledger at `0047` and every section above has been applied and its read-back
quoted in the session record.

## Step 2: merge, so that M18 code deploys

Merge and deploy **through the merge (Vercel's Git integration), not through `deploy.yml`**. At this point `0048` to
`0055` (eight attended files) are pending, so a `deploy.yml` run is expected to refuse before `Migrate`: the new step
*Refuse a pending migration that needs an operator* runs `migrate:attended-pending-check` and exits 1 naming them.
The pipeline is therefore not step 2's deploy path (ADR 0096 decision 5; plan D7).

**Pre-check B, the deployed commit read back.** Open the deployment Vercel reports as current for production and read
its Git commit SHA. Compare it with `git rev-parse <merge commit>` run in your checkout. The merge does not deploy
preview: there, M18 code is the preview deployment of M18's own branch, so compare that one with the branch's last commit.

**Stop** before steps 3 to 5 if the SHA differs from the merge commit (on preview, from the branch's last commit), or if
the deployment is not *Ready*.

*This is the last point where rolling the code back to pre-M18 is safe.*

## Between step 2 and step 3: the window

The text below is W8a plan §5.2, carried here unchanged (`docs/milestones/done/M18-W8a-contract-plan.md`). It is a copy
that `packages/persistence/tests/m18-deploy-order-runbook.test.ts` compares with its own committed copy.

> **Between step 2 and step 3** (M18 code on the expand-only schema, minutes, attended), four same-organization
> **races** answer a store error instead of their normal answer, and so does one single-request case: a contact
> request whose freshly drawn reference is already held (fifth row) [live: QA1.2 probe].
>
> | Race | Normal answer | Answer in the window | Why |
> | --- | --- | --- | --- |
> | A confirmation or a revert of an e-mail change racing any write that takes the same address (another confirmation, a revert, a registration) | `invalid` | `AccountStoreError` (the route's store-failure answer) | `accounts_email_normal_form_is_unique` fires first, and the matcher accepts only `0044`'s name |
> | Two records of one contact request id | the replay | `ContactSubmissionStoreError` | the old PK `contact_submissions_pkey` is a non-arbiter, so 23505 |
> | Two digest claims of one day | `already-claimed` | the claim fails loudly (`DIGEST_CLAIM_FAILED`) | the old PK `staff_change_digest_rounds_pkey` is a non-arbiter, so 23505 |
> | Two publishes at one sequence number (price book or translations) | `changed-meanwhile` | `database` | the old global sequence constraint fires first, and the matcher accepts only the per-organization name |
> | A single contact request whose drawn reference is already held (40 random bits, so about one chance in 10¹² per stored request) | a new draw, then the recording | `ContactSubmissionStoreError` | `contact_submissions_reference_is_unique` (`0008`) fires first, and the matcher accepts only `0045`'s name |
>
> None writes a wrong row; each is a refused request. Run step 3 immediately after step 2 is verified, and do not
> treat a store error seen in that window as a defect without first checking whether it is one of these five.

## Pre-check C: before steps 3 to 5

1. `pnpm --filter @lemnaria/persistence run migrate:status <environment>`, from the merge commit. It exits 1 here
   because `0048` to `0055` are pending: read the ledger and the pending list it prints, not the exit code.
   **Stop** before steps 3 to 5 unless the ledger ends at `0047` and the files pending are exactly `0048` to `0055`
   (eight attended files).
2. `pnpm --filter @lemnaria/persistence run migrate:attended-pending-check <environment>`, from the merge commit. It
   **refuses (exit 1) while an attended file is pending**, and must name exactly those same eight files, `0048` to
   `0055`. It is the pipeline's refusal, run by hand.
   **Stop** if it names any other file, or none.
3. Run the identity row above, then open `docs/runbooks/m18-contract-preflight.sql` **from the merge commit** and run
   its two statements as the owner, in the same SQL editor session. The pre-flight is not pasted here: two copies
   drift. It is an owner step that comes **before `0054`**, and so before the runner invocation of steps 3 to 5.
   Every name row must be as expected and every violation count 0, from a role whose `rolbypassrls` is true.
   **Stop** on any other answer: delete nothing, and the owner decides.

The pre-flight's own header says *"Run it as the database owner, or another role that bypasses row security"*. Under
forced row security the owner is bound unless it holds `BYPASSRLS`, which is what the identity row decides.

## Steps 3 to 5: one runner invocation from the merge commit

```bash
pnpm --filter @lemnaria/persistence run migrate <environment>
```

One invocation, from the merge commit, applies `0048` to `0055` (eight attended files), each file in its own
transaction. Quote its output and its duration. Do not run it twice in parts.

## After

1. `pnpm --filter @lemnaria/persistence run migrate:status <environment>` is level.
2. The W8-2 catalogue query. Run it as the owner. Every row of the 27 listed tables must show `is_as_expected` true, and
   no row may show `is_listed` false:

   <!-- begin catalogue-check -->

   ```sql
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
   catalogue as (
     select c.oid, c.relname::text as table_name, c.relrowsecurity, c.relforcerowsecurity
     from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p')
   ),
   policies as (
     select polrelid, count(*) as policy_count,
       bool_and(polname = 'organization_isolation' and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
         and pg_get_expr(polqual, polrelid) = '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
         and pg_get_expr(polwithcheck, polrelid) = '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') as policy_is_expected
     from pg_policy
     group by polrelid
   )
   select
     coalesce(e.table_name, k.table_name) as table_name,
     e.table_name is not null as is_listed,
     k.relrowsecurity, k.relforcerowsecurity,
     coalesce(p.policy_count, 0) as policy_count,
     case
       when e.table_name is null then not k.relrowsecurity and not k.relforcerowsecurity and coalesce(p.policy_count, 0) = 0
       else coalesce(k.relrowsecurity and k.relforcerowsecurity and p.policy_count = 1 and p.policy_is_expected, false)
     end as is_as_expected
   from expected e
   full join catalogue k on k.table_name = e.table_name
   left join policies p on p.polrelid = k.oid
   where e.table_name is not null or k.relrowsecurity or k.relforcerowsecurity or p.policy_count > 0
   order by is_listed desc, table_name
   ```

   <!-- end catalogue-check -->

   Expect 27 rows, each with `is_listed`, `relrowsecurity`, `relforcerowsecurity` and `is_as_expected` all true and
   `policy_count` 1. Any other row is a table that has row security or a policy and is not in `0054`'s list.
   On a database that also holds a later file, the query returns one more row for each later table it holds, each with
   `is_listed` false: `organization_settings` (`0057`, M23), `daily_allowance_usage` (`0061`, M21) and
   `account_premium_passes` (`0062`, M21; `0063` adds no table), `credit_ledger_entries` (`0064`, M22),
   `credit_balances` (`0065`, M22), `payment_intents` (`0066`, M22) and `provider_events` (`0067`, M22). At ledger 60
   that is one more row, and at ledger 62 it is three more. At ledger 67 it is seven more. Each
   such table is forced by its own file and is judged by that file's own post-check
   (`docs/runbooks/m18-break-glass.md`, the later-tables section), not by this list.

   Output, measured on `lemn_conf_m18_w8a` on 2026-12-15 by the W8b coordinator session, as the role `staging-boss`
   (`rolbypassrls` true) [coordinator-run, relayed]: 27 rows, every one with `is_listed` true, `relrowsecurity` true,
   `relforcerowsecurity` true, `policy_count` 1 and `is_as_expected` true, and no unlisted row.
3. M-3's recount, by the amendment under step 0, as a role whose `rolbypassrls` is true (the identity row first),
   per table and per organization, by the class of the table. Three checks:

   1. **The class's recount.** With T0 as step 0 recorded it:
      - **Exact** (14 tables): **the recount of the rows created at or before T0 equals step 0's count.** Only those
        rows are recounted:

        ```sql
        select organization_id, count(*) as rows_at_or_before_t0, max(<ordered id>) as max_id
        from <table> where <age column> <= '<T0>' group by organization_id
        ```

        Expect one row per table, organization `2`, with step 0's count and, where the table has an ordered id, step 0's
        max id. A row grouped under any other organization is a row that moved.
      - **Weaker** (10 tables): `select count(*) from <table> where organization_id = 2` must be **at least** step 0's
        count.
      - **Pruned** (3 tables): **the count may drop**, and the exact-recount rule does not apply. The only check is that
        every surviving row created at or before T0 still has its step-0 `organization_id`, which is `2`:

        ```sql
        select count(*) as moved_rows from <table> where <age column> <= '<T0>' and organization_id <> 2
        ```

        It must be 0. `rate_limit_counters` has no age column, so it has only the orphan check below.
   2. **No row has an `organization_id` that is not in `organizations`.** For every tenant table, the count must be 0:

      ```sql
      select count(*) as orphan_rows from <table> t
      where not exists (select 1 from organizations o where o.id = t.organization_id)
      ```
   3. **The pre-flight's violation counts are still 0.** Run the second statement of
      `docs/runbooks/m18-contract-preflight.sql`, from the merge commit; every `violation_count` must be 0. Its first
      statement, the name check, describes the schema before `0048` to `0053` and is not asked again.

   **Stop** if any recount differs from step 0's count or max id, if a weaker table's count is below step 0's, if a
   pruned table has a surviving row of T0 or earlier outside organization `2`, if any orphan count is above 0, or if any
   violation count is above 0: delete nothing, write down what you saw, and the owner decides. A count above step 0's is
   not a stop: new rows are expected. A pruned table's count below step 0's is not a stop either.
4. **No tenant `organization_id` has a default.** `0055` dropped the default `2` that `0037` to `0042` gave each of the
   27 columns, so a statement that names no organization now fails instead of landing in Lemnaria. Run this read-only,
   as the owner (it is the catalogue clause of `migration-0054-catalogue.live.test.ts`, as a query). It must return
   **no rows**; `organization_domains` is a platform table and is excluded:

   ```sql
   select c.relname, pg_get_expr(d.adbin, d.adrelid) as column_default
   from pg_attribute a
   join pg_class c on c.oid = a.attrelid
   join pg_namespace n on n.oid = c.relnamespace
   left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
   where n.nspname = 'public' and c.relkind in ('r', 'p') and a.attname = 'organization_id' and not a.attisdropped
     and c.relname <> 'organization_domains' and pg_get_expr(d.adbin, d.adrelid) is not null
   ```

   **Stop** if it returns any row: a tenant column still has a default, so `0055` did not take effect on it. Delete
   nothing, and the owner decides.

## If M18 code misbehaves under the policies

Go to `docs/runbooks/m18-break-glass.md`, procedure (b). It disables row security and, in its after-`0055` form (the current
one), restores the column default, which returns M18 to application scoping alone, the layer the F-1 cases proved. A
data loss goes to step 0's restore point. **After step 3, a code rollback means re-deploying M18 code, never pre-M18 code.**

## Merge note, for the coordinator (not the owner)

On `lemn_conf_m18_test`, from the merge candidate and **before any push** (a CI run of the M18 pull request would apply
`0055` through the live suites' `runMigrations`), run the pipeline's refusal against it read-only:

```bash
pnpm --filter @lemnaria/persistence run migrate:attended-pending-check test
```

Expect **exit 1 naming `0055` alone**. It reads the ledger only. If it names `0054` too, `0054`'s apply there is still
owed: stop and report it, and do not absorb it. Then, in this order:

1. One runner invocation (`migrate test`), which applies `0055`.
2. The W9-2 and catalogue files, as the owner.
3. The `m18_test` drill of `docs/runbooks/m18-break-glass.md`, in its after-`0055` form (the current one).
