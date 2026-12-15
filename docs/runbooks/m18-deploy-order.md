# Runbook — the M18 deploy order, per environment (M18 wave W8b)

This is the owner's checklist for putting M18 onto **preview** and **production**: parent plan §5.4 steps 0 to 5, with
its 2026-12-15 amendment (`docs/milestones/M18-multi-tenant-foundation.md`), and W8-3's pre-checks. The decisions behind
it are ADR 0197 decision 11 (the order of a deploy is part of the design) and ADR 0096 decision 5 (an attended file is
applied by hand, never by the pipeline). Preview and production receive nothing of M18 until this runs.

**Who and when.** The owner, in one attended session per environment, with no soak between the steps (parent Q6).
An agent never runs this against preview or production.

**Hygiene.** The environment is named `preview` or `production` in every command and is never a URL.
`MIGRATION_DATABASE_URL` is set in your shell for that environment and is never printed, pasted or written into the
session record. Delete nothing and overwrite nothing to make a check pass: report what you saw and let the owner decide.

## How to read this runbook

- Every refusal is a sentence that begins **Stop**. Where one applies and its condition is not met, do not run the next
  step. Write down what you saw and ask the owner.
- The **session record** is your own note for this environment. It holds the restore instant, the export names and
  counts, the before-counts, the commit read back, and the output you quote. It holds no connection string.
- `migrate:status` and `migrate:attended-pending-check` read the ledger and change nothing. `migrate` applies files.

## The open gate: S0.1 (owner-run, **not met**)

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

## Pre-check A: before step 0

Run from a checkout of the tag `m18-expand` (the coordinator creates it at W7's close; its highest migration is `0047`):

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
3. Read M-3's before-counts: the row count of every tenant table, in this session, as a role whose `rolbypassrls` is true
   (the identity row first). Write them in the session record.

**Stop** before step 1 unless step 0's instant, the three exports' names and counts, and the before-counts are written in
the session record. The backup is what makes steps 3 to 5 recoverable in data.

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

- `## For M18 wave W6b: the presets' organization column (added 2026-12-13)`
- `## For M18 W4b: INSERT (organization_id) on accounts (M18 wave W4b, added 2026-12-13)`
- `## M18 W5 column grants (§5.4 step 1b)`
- `## For the price dashboard's INSERT (organization_id) grants (M18 wave W6a, added 2026-12-13)`
- `## For M18 wave W6b: the translations' organization column (added 2026-12-14)`

M18 code needs them: without them the contact upsert and every insert on a column-`INSERT` table answer 42501.

**Stop** before step 2 unless step 1 left the ledger at `0047` and every section above has been applied and its read-back
quoted in the session record.

## Step 2: merge, so that M18 code deploys

Merge and deploy **through the merge (Vercel's Git integration), not through `deploy.yml`**. At this point `0048` to
`0054` are pending and attended, so a `deploy.yml` run is expected to refuse before `Migrate`: the new step *Refuse a
pending migration that needs an operator* runs `migrate:attended-pending-check` and exits 1 naming them. The pipeline is
therefore not step 2's deploy path (ADR 0096 decision 5; plan D7).

**Pre-check B, the deployed commit read back.** Open the deployment Vercel reports as current for the environment and
read its Git commit SHA. Compare it with `git rev-parse <merge commit>` run in your checkout.

**Stop** before steps 3 to 5 if the SHA differs from the merge commit, or if the deployment is not *Ready*.

*This is the last point where rolling the code back to pre-M18 is safe.*

## Between step 2 and step 3: the window

The text below is W8a plan §5.2, carried here unchanged (`docs/milestones/M18-W8a-contract-plan.md`). It is a copy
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
   because `0048` to `0054` are pending: read the ledger and the pending list it prints, not the exit code.
   **Stop** before steps 3 to 5 unless the ledger ends at `0047` and the files pending are exactly `0048` to `0054`
   (`0048` to `0055` once W9 lands `0055`).
2. `pnpm --filter @lemnaria/persistence run migrate:attended-pending-check <environment>`, from the merge commit. It
   **refuses (exit 1) while an attended file is pending**, and must name exactly those same files. It is the
   pipeline's refusal, run by hand.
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

One invocation, from the merge commit, applies `0048` to `0054` (`0055` once W9 lands it), each file in its own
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

   Output: **NOT RUN — the coordinator session runs it at S3**, on `lemn_conf_m18_w8a`, read-only, and quotes it here.
3. M-3's after-counts: the row count of every tenant table `where organization_id = 2`, read by a role whose
   `rolbypassrls` is true (the identity row first). Each must equal step 0's before-count.

## If M18 code misbehaves under the policies

Go to `docs/runbooks/m18-break-glass.md`, procedure (b). It disables row security and restores the column default
(after `0055`), which returns M18 to application scoping alone, the layer the F-1 cases proved. A data loss goes to
step 0's restore point. **After step 3, a code rollback means re-deploying M18 code, never pre-M18 code.**

## Merge note, for the coordinator (not the owner)

Before applying `0054` to `lemn_conf_m18_test`, run the pipeline's refusal against it read-only, from the merge
candidate:

```bash
pnpm --filter @lemnaria/persistence run migrate:attended-pending-check test
```

Expect **exit 1 naming `0054` alone** (the ledger there was measured at 53 on 2026-12-15). If it names `0048` to `0054`
the ledger is at 47, and that is reported, not absorbed. It reads the ledger only. The `m18_test` drill of
`docs/runbooks/m18-break-glass.md` is the coordinator's too.
