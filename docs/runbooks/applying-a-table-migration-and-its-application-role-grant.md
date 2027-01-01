# Applying a table migration and its application-role grant

Applies to any migration that creates a table the application must read or write. The first worked case is
`0007_create_rate_limit_counters.sql` (wave 8E, [ADR 0149](../decisions/0149-the-rate-limit-store-keeps-one-row-per-bucket-per-window-refuses-a-broken-promise-and-may-count-high-but-never-low-between-prunes.md)).
~~Wave 8H's table needs the same steps.~~ **Corrected 2026-10-08:** wave 8H builds no table; the next table is wave 8I's
`contact_submissions` (migration `0008`), and it needs the same steps.

**Where the suite points by default (corrected 2026-10-08).** The repo-root `.env.local` now holds the preview database's
application role, so an ordinary persistence run reaches `lemn-conf-v2-preview` and not production
([environments-and-resources.md](../best-practices/environments-and-resources.md)). Production's grants are checked only by
a deliberate run of steps 5 to 7 with the production application role's URL as `DATABASE_URL` for that one invocation.

**Agents prepare these commands and never run them.** The owner runs them. Order of environments: **preview first,
then production.** Rules that apply throughout: environment variables and resources are add-only, and no secret or URL
is ever pasted ([environments-and-resources.md](../best-practices/environments-and-resources.md)).

The steps were written by the security reviewer of wave 8E and amended at its re-check [relayed by the coordinator;
none of them has been executed].

## Steps

1. **Apply with the migration credential**, through the migrate CLI with the declared environment
   (`pnpm --filter @lemnaria/persistence run migrate <environment>`; the credential, not the label, selects the
   database). Confirm the ledger (`migrate:status <environment>`) shows the migration's version (for 0007: **7**).
2. **Confirm the table is the one the migration describes.** `create table if not exists` passes over a table of the
   same name, so a pre-existing one would be accepted silently. For 0007: four columns, three named checks, the primary
   key `(bucket_key, window_start)`, the `window_end` index.
3. **Before the grant, run the privilege test** and expect the table's test **red with nothing held**. Anything held at
   this point came through `PUBLIC`, a default privilege or a role membership: **stop and report.**
4. **Issue exactly the grant.** For 0007:
   `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.rate_limit_counters TO app_designs;`
   Not `ALL TABLES IN SCHEMA`, not `ALL PRIVILEGES`, not `WITH GRANT OPTION`, nothing to `PUBLIC`.
5. **Run the privilege test file with `DATABASE_URL` set to the APPLICATION role's URL for that environment**, never
   the migration URL. The whole file may now be run; the earlier restriction to one test by name is withdrawn, because
   with an owner credential every test fails at the guard after one read.
6. **Read the run's own line** `reached database "…" as role "…"` and quote it with the result. Never paste a URL.
7. **The table's test passed, and was not skipped**, and the membership test is green. A skip means the table is not on
   the database reached.
8. **Confirm `designs` is unchanged.** On production, by `has_table_privilege`, not by attempting a delete.
9. **Order: the migration, then the grant, then the code that counts.** The limiter fails closed without either.

## For `0008_create_contact_submissions.sql` (wave 8I, added 2026-10-09)

The steps above stand; the table is `contact_submissions`, the version is **8**, and these are added by the security reader's
read of `0008` [relayed; none of it has been executed]. The decision and its reasons: [ADR 0153](../decisions/0153-a-contact-request-is-stored-once-apart-from-designs-the-application-role-reads-none-of-its-personal-columns-and-code-refuses-before-the-server-what-the-table-would-refuse.md)
decision 1. **The grant is narrower than the owner's Q14 (i) answer:** `UPDATE` on `notified_at` alone, not on the seven
non-personal columns.

- **Before step 4, on each database: read `pg_default_acl`.** A default privilege grants without anyone issuing it. Anything
  that would reach `contact_submissions` or its columns is a stop-and-report, as in step 3.
- **Step 1:** the ledger shows **8**.
- **Step 2, for `0008`:** confirm **18 columns and 8 named constraints** (the primary key, the reference's uniqueness
  `contact_submissions_reference_is_unique`, three column checks, three table checks), because `create table if not exists`
  passes over an older table of the same name.
- **Step 4, exactly these three statements** [doc plan, 8I R1]:

  ```sql
  GRANT INSERT ON TABLE public.contact_submissions TO app_designs;
  GRANT SELECT (
      reference, client_request_id, design_id, design_revision, payload_digest, created_at, notified_at
    ) ON TABLE public.contact_submissions TO app_designs;
  GRANT UPDATE (notified_at) ON TABLE public.contact_submissions TO app_designs;
  ```

  Not `ALL`, not `WITH GRANT OPTION`, nothing to `PUBLIC`, no table-wide `SELECT`, `UPDATE` or `DELETE`.
- **Steps 5 to 7:** the grant test's own line `reached database "…" as role "…"` is quoted as the evidence, with the test's
  outcome, never skipped. Until it has been quoted for an environment, the grant test's passing arm has never executed there.

## For `0009_create_csp_reports.sql` (wave 8Q2, added 2026-10-13)

The steps above stand; the tables are `csp_reports` and `csp_report_cursor`, the version is **9**, and these are added
by the security reader's read of `0009` [relayed; none of it has been executed]. The decision and its reasons:
[ADR 0162](../decisions/0162-csp-reports-are-kept-in-a-fixed-size-table-of-our-own-marked-by-the-server-that-wrote-them-and-written-best-effort-after-the-limiter-allows-them.md).
The plan: `docs/milestones/done/8Q2-csp-report-table.md`, *The grant, for review*. **Order of environments: preview first,
then production**, every step on one database before the next.

**The code merges before this runs and behaves as today until it does** (8Q2 criterion 14): a report still answers
`204` and still writes its `csp-violation` line; only the stored copy is missing. Nothing breaks if these steps wait.

- **Step 1:** `pnpm --filter @lemnaria/persistence run migrate <environment>`, then
  `pnpm --filter @lemnaria/persistence run migrate:status <environment>`. The ledger reads **9** (1 to 8 before).
- **Step 2, for `0009`:** `create table if not exists` passes over an older table of the same name, so confirm the
  tables are the ones `0009` describes. Read-only, in the database console, with the migration credential:

  ```sql
  -- Expect csp_report_cursor = 2 and csp_reports = 14.
  select table_name, count(*) as columns
  from information_schema.columns
  where table_schema = 'public' and table_name in ('csp_report_cursor', 'csp_reports')
  group by table_name order by table_name;

  -- Expect csp_report_cursor: c = 2, p = 1; csp_reports: c = 16, p = 1.
  select conrelid::regclass::text as table_name, contype, count(*) as constraints
  from pg_constraint
  where conrelid in ('public.csp_report_cursor'::regclass, 'public.csp_reports'::regclass)
    and contype in ('c', 'p')
  group by 1, 2 order by 1, 2;

  -- Expect one row holding a number (0 before any report has been stored).
  select last_number from csp_report_cursor;
  ```

  That is **2 tables, 2 + 14 columns, 3 + 17 named constraints (the primary keys included) and the seed row**. A missing
  seed row would leave the store's statement nothing to insert from, so no report would be stored, silently [inf: read
  from the statement in the plan]: stop and report.
- **Before step 4, on each database: read `pg_default_acl`.** A default privilege grants without anyone issuing it.
  Anything that would reach `csp_reports` or `csp_report_cursor` is a stop-and-report, as in step 3:

  ```sql
  select defaclrole::regrole as creator, defaclnamespace::regnamespace as schema, defaclobjtype, defaclacl
  from pg_default_acl;
  ```

  No rows is the expected answer. A row whose `defaclacl` names `app_designs` or `PUBLIC` for tables (`defaclobjtype =
  'r'`) is the finding.
- **Step 3:** with the tables present and nothing granted, the privilege test's `csp_reports` and `csp_report_cursor`
  tests are **red with nothing held**, not skipped (a skip, *"does not exist yet on this database"*, means `0009` is not
  on the database reached).
- **Step 4, exactly these two statements, preview first** [doc plan, *The grant, for review*]:

  ```sql
  GRANT SELECT, INSERT, UPDATE ON TABLE public.csp_reports TO app_designs;
  GRANT SELECT, UPDATE ON TABLE public.csp_report_cursor TO app_designs;
  ```

  Not `DELETE` on either, not `TRUNCATE`, not `ALL`, not `WITH GRANT OPTION`, nothing to `PUBLIC`, nothing on
  `ALL TABLES IN SCHEMA`. Rows leave only by being overwritten. `SELECT` is table-wide on purpose: nothing in the table
  is personal, and it settles whether `ON CONFLICT` wants it on the key column.
- **Steps 5 to 7, as `app_designs` on each database.** Run the privilege test file with `DATABASE_URL` set to that
  environment's application role URL for the one invocation (a shell variable set without echoing it; a variable
  already in the shell wins over `.env.local`), for example
  `pnpm --filter @lemnaria/persistence exec vitest run --config vitest.config.ts tests/application-role-privileges.test.ts`.
  Quote the run's own line `reached database "…" as role "…"`, which must name the database being checked and the role
  `app_designs`, with the outcome. Quote it for preview and again for production: a result without the line does not
  say which database it describes. The three `csp` tests must have **run, not skipped**:
  - *holds exactly the grant:* `SELECT, INSERT, UPDATE` on `csp_reports`, `SELECT, UPDATE` on `csp_report_cursor`, no
    `DELETE` or `TRUNCATE` on either.
  - *nothing through `PUBLIC`.*
  - *the planning test.* **Positive:** `explain` (never `explain analyze`, which would run it and advance the cursor) of
    the store's own statement is planned without error: the server finds the grant enough for the cursor update and the
    upsert. **Negative control:** `explain delete from public.csp_reports` and `explain delete from
    public.csp_report_cursor` are each refused with SQLSTATE **`42501`** (insufficient privilege). The negative control is
    what makes the positive mean something: if a delete were planned, `explain` would not be checking privileges, and
    a planned store statement would prove nothing.
- **Step 8:** `designs` is unchanged; on production read it by `has_table_privilege`, not by attempting a delete.

**Two standing facts the owner should know before granting.**

- **A stricter default isolation level loses reports.** The store's statement serialises writers on the cursor's row
  lock and is written for `read committed`. If `app_designs` or its database has `default_transaction_isolation` above
  `read committed` (`repeatable read` or `serializable`), concurrent report writes fail with `40001` (serialization
  failure) and **those reports are lost**: the answer to the browser is still `204`, the `csp-violation` line is still
  written, and the loss shows only as a `csp-report-unstored` line. Check, read-only, as the application role and in the
  console:

  ```sql
  show default_transaction_isolation;

  select r.rolname, d.datname, s.setconfig
  from pg_db_role_setting s
  left join pg_roles r on r.oid = s.setrole
  left join pg_database d on d.oid = s.setdatabase;
  ```

  Expect `read committed` and no `default_transaction_isolation` entry in `setconfig`.
- **The table is a ring with a cap, and it is not backed up.** At most **10,000** reports are held; the 10,001st
  overwrites the oldest, and there is **no `DELETE` grant** and no scheduler, so nothing else removes a row. The nightly
  export covers `designs` only (`BACKUP_BLOB_PREFIX = "backups/designs/"`), so **these rows are not in it** and a
  restore of `designs` does not bring them back. The log line is the other copy of each report on a host that keeps logs.
  How to read the rows: [reading-csp-reports.md](reading-csp-reports.md).

## For `0010_create_contact_submission_views.sql` (wave 8V, added 2026-10-17)

The steps above stand; the table is `contact_submission_views`, the version is **10**. It holds one row per view-only
link in the shop's notice: the token's hash, the request it was minted for, and a copy of the kitchen as sent. Nothing in
it is personal. The decision and its reasons: the 8V plan, `docs/milestones/done/8V-done-page-link-and-shop-email.md`, D3 and
D6; the decision record is [ADR 0165](../decisions/0165-the-shops-notice-is-a-branded-html-email-with-a-plain-text-fallback-led-by-a-frozen-view-only-link-to-the-kitchen-as-sent-and-the-done-page-shows-the-customers-own-design-link.md)
(accepted 2026-10-17). These steps were written by the S1 developer. ~~and have **not been executed anywhere**.~~
**Corrected 2026-10-17:** the owner steps below have **not been executed on preview or production**. The **test**
database is different: the live persistence suite applies `0010` there itself, through each live file's `beforeAll`
(`runMigrations`, e.g. `packages/persistence/tests/sent-kitchen-view-repository.live.test.ts:159-160` [src]) — see *The
test database* at the end of this section. **Order of environments: preview first, then production**, every step on one
database before the next.

**Unlike `0009`, the order against the code matters.** When a token names no share link, the share page's second lookup
reads this table. So if the code ships before the migration and the grant, **every unknown or revoked share token
answers 500** instead of the not-found page. The order is the migration, then the grant, then the code. The shop's
notice is unaffected: without the table it says the link is unavailable and is still sent.

- **Step 1:** `pnpm --filter @lemnaria/persistence run migrate <environment>`, then
  `pnpm --filter @lemnaria/persistence run migrate:status <environment>`. The ledger reads **10** (1 to 9 before). For
  preview, pass `PREVIEW_OWNER_DATABASE_URL` as `MIGRATION_DATABASE_URL` for that one invocation, with the label
  `preview` ([environments-and-resources.md](../best-practices/environments-and-resources.md)).
- **Step 2, for `0010`:** `create table if not exists` passes over an older table of the same name, so confirm the table
  is the one `0010` describes. Run these read-only, in the database console, with the migration credential:

  ```sql
  -- Expect 6.
  select count(*) as columns
  from information_schema.columns
  where table_schema = 'public' and table_name = 'contact_submission_views';

  -- Expect c = 2, f = 1, p = 1.
  select contype, count(*) as constraints
  from pg_constraint
  where conrelid = 'public.contact_submission_views'::regclass and contype in ('c', 'f', 'p')
  group by contype order by contype;

  -- Expect one row: contact_submissions, c (on delete cascade).
  select confrelid::regclass::text as referenced, confdeltype
  from pg_constraint
  where conrelid = 'public.contact_submission_views'::regclass and contype = 'f';
  ```

  That is **6 columns and 4 constraints**: the primary key on `token_hash`, the checks
  `contact_submission_views_token_hash_is_sha256` and `contact_submission_views_design_document_is_an_object`, and the
  cascading reference to `contact_submissions (client_request_id)`. Any other answer means stop and report.
- **Before step 4, on each database, read `pg_default_acl`** with the query in the `0009` section. Any row that would
  reach `contact_submission_views` for `app_designs` or `PUBLIC` means stop and report, as in step 3.
- **Step 3:** run this before the grant, with the table present. In the privilege test, the `contact_submission_views`
  tests for the exact grant, the planning and the reference probe must be **red with nothing held**, not skipped. A
  skip, *"does not exist yet on this database"*, means `0010` is not on the database reached.
- **Step 4: issue exactly this one statement, preview first:**

  ```sql
  GRANT INSERT, SELECT ON TABLE public.contact_submission_views TO app_designs;
  ```

  Do not grant `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER` or `ALL`. Do not add `WITH GRANT OPTION`. Grant
  nothing to `PUBLIC` and nothing on `ALL TABLES IN SCHEMA`.

  **Nothing on `contact_submissions` changes:** its three statements from `0008` stand as they are. The reference's
  check needs no new grant there. The application role already reads `client_request_id`. PostgreSQL runs that check
  as the table's owner [inf, from PostgreSQL's referential-integrity implementation; not measured here]. Step 7's
  probe shows that the grants as issued are enough. It cannot show that a grant is unneeded.
- **Steps 5 to 7, as `app_designs` on each database.** Run the privilege test file with `DATABASE_URL` set to that
  environment's application-role URL, for that one invocation. Use the command in the `0009` section. Quote the run's
  own line `reached database "…" as role "…"` with the outcome, for preview and again for production.

  The four `contact_submission_views` tests must have **run, not skipped**:
  - *Holds exactly the grant:* `INSERT, SELECT`, no column `UPDATE` or `REFERENCES`, nothing with grant option.
  - *Nothing through `PUBLIC`.*
  - *The planning test.* **Positive:** `explain` of the repository's two statements, the record and the load, is
    planned without error. **Negative control:** `explain delete from …` and `explain update … set revoked_at = now()`
    are each refused with SQLSTATE **`42501`**.
  - *The reference probe.* The test first confirms from the catalog that the cascading reference exists. Then it sends
    one insert naming a request id that `contact_submissions`' own check forbids, so it can store nothing. The insert
    must be refused with **`23503`** (the reference), not **`42501`** (privilege).

  The `contact_submissions` grant test must still be green. It shows the role still cannot read any personal column
  (8V criterion 13).
- **Step 8:** `designs` is unchanged. On production, read it with `has_table_privilege`, not by attempting a delete.

**The test database.** The live persistence suite applies `0010` to the test database on its next run, as it does
every migration: each live file's `beforeAll` runs the migrations with that database's owner credential, and CI's
persistence leg does the same. No grant is needed there. *(2026-10-17: whether a live run has already applied it there
was relayed, not read by the scribe; `migrate:status test` shows the ledger.)*

### Revoking one frozen kitchen link (owner, by hand; added 2026-10-17)

A link in a shop's notice ends only when its row is revoked or its contact request is deleted (cascade). The customer
never holds this link, so only the owner can withdraw it (ADR 0165 D6). **The application role cannot do this**: it holds
`INSERT, SELECT` only, and the privilege test proves `update … set revoked_at` is refused (`42501`). Use the **owner**
credential for that environment, in the database console.

1. **Take the token** from the link: the last path segment of `…/ro/s/<token>`, 12 letters and digits. Never paste a
   token into a shared channel; it opens the kitchen.
2. **Compute its hash** on your own machine: the stored value is the lowercase SHA-256 hex of the token
   (`apps/web/src/lib/server/share-token.ts:55` [src]), for example `printf '%s' '<token>' | shasum -a 256`.
3. **Revoke, read-back first:**

   ```sql
   -- Expect one row, revoked_at null.
   select created_at, revoked_at
   from contact_submission_views
   where token_hash = '<sha256 hex>';

   update contact_submission_views
   set revoked_at = now()
   where token_hash = '<sha256 hex>' and revoked_at is null;
   ```

   Expect `UPDATE 1`. `UPDATE 0` means the hash is wrong or the link is already revoked: stop and re-check step 2.
4. **Check:** the link now shows the same not-found page as an unknown token. Nothing in `design_share_links` changes,
   and the customer's own share link is unaffected (ADR 0165 D9).

A retried notice may have carried a **second** link for the same request (ADR 0165 D4). To find every link of one
request, read `select token_hash, created_at, revoked_at from contact_submission_views where client_request_id = '<id>'`
and revoke each row the same way. Do not delete rows: revocation is the operation (add-only spirit; ADR 0151 covers
test rows only).

## For `0011_create_presets.sql` (wave M8C P1, added 2026-10-18)

**Dated note, 2026-11-15 (M13 wave W1a):** this section is the state at `0011`. From migration `0031` and its owner-run
grant (`UPDATE (status, sort_position)`, section *For `0031_add_preset_sort_position.sql`* below), the application may
hide, show and order presets, the table has 14 columns and 16 constraints, and the negative control "`explain update …
set status` is refused" is replaced there. `0011`'s own grant and checks are unchanged.

The steps above stand; the table is `presets`, the version is **11**. It holds the kitchens the owner saves as presets:
the room each was saved in, a copy of the design at the schema version it was written in, an optional typed name, one
image, a status and a time. It holds no design id and nothing personal. The decision and its reasons: [ADR 0112](../decisions/0112-the-preset-library-is-owner-authored-data-behind-a-server-side-gate.md)
decision 1 and its Amendment A; the plan: `docs/milestones/done/M8C-generation-fill-and-preset-authoring.md`, section 3.2. The
privilege-test arm is one of the four tests the owner's option C keeps ([ADR 0168](../decisions/0168-the-owners-no-new-tests-is-option-c-for-m8c-the-existing-suites-are-updated-and-four-places-keep-a-committed-test.md),
exception 1). These steps were written by the P1 developer and **have not been executed anywhere** [src: written from the
migration and the test; nothing was run against a database]. **Order of environments: preview first, then production**,
every step on one database before the next.

**On production, `0009` and `0010` are expected to be pending** [plan, section 3.2, which cites `docs/STATUS.md`; the
STATUS owner list itself names only `0010` and its grant as owed, and lists "production migration state of `0004` and
`0009`'s owner steps" as still to be read, so this is not established]. **Run `migrate:status production` first and
follow what the ledger says.** The migration runner applies every pending file in order, so a ledger at **8** means one
run applies all three, and **their grants are owed too**:

| Order on production | What | Section |
| --- | --- | --- |
| 1 | Run the migration: from a ledger at **8**, it reads **11** after, having applied `0009`, `0010` and `0011` | steps 1 and 2 of each section below |
| 2 | Grants for `csp_reports` and `csp_report_cursor` (two statements) | *For `0009`*, step 4 |
| 3 | Grant for `contact_submission_views` (one statement) | *For `0010`*, step 4 |
| 4 | Grant for `presets` (one statement) | this section, step 4 |
| 5 | The privilege test as `app_designs`, quoted per environment | each section's steps 5 to 7 |
| 6 | **Then** the deploy of the code that reads them | |

**The order against the code matters, as for `0010`.** The code of the later M8C waves reads and writes `presets`. Until the
table and the grant exist, a save answers with an error and Step 1's list fails open to composition (plan, section 3.5).
The code that reads `0010` answers 500 for an unknown share token until that table and its grant exist (the `0010`
section). So: the migration, then every grant, then the deploy.

**Do not use `.github/workflows/deploy.yml` for this rollout.** It migrates and then deploys in one run (ADR 0096
decision 2) and has no grant step, so the code would reach production before any grant exists. Migrate manually with the
steps below, issue the grants, prove them with the privilege test as `app_designs`, and only then merge or promote the
code.

**Presets are backed up only where wave P2's export has run, and the `designs` export never covers them.** The nightly
`designs` export is scoped to `designs` (`BACKUP_BLOB_PREFIX = "backups/designs/"`). Wave P2 added a second, separately
scoped export of `presets` under `backups/presets/` (cron `/api/cron/backup-presets`, 03:15 UTC daily, 14-day rotation),
and Neon's point-in-time history is only 6 hours. **Do not author presets on a database until all three hold there:**
the code containing P2 is deployed to that environment, the Cron Jobs tab of the Vercel dashboard lists
`/api/cron/backup-presets`, and `vercel blob list --prefix backups/presets/` shows at least one object (a run over an
empty table still writes one, a single newline). The export runs on **Production only**: it authenticates with
`CRON_SECRET`, which is deliberately not set for Preview, so presets authored on a preview database are never backed up
([ADR 0009](../decisions/0009-deployment-configuration-gaps.md) item 4). The restore recipe is *Restoring the `presets`
table* in [`design-db-restore.md`](design-db-restore.md)
([ADR 0112](../decisions/0112-the-preset-library-is-owner-authored-data-behind-a-server-side-gate.md), Amendment A,
*Consequences*). This has not been observed running anywhere [src: written from the code; nothing was deployed or run].

- **Step 1:** `pnpm --filter @lemnaria/persistence run migrate <environment>`, then
  `pnpm --filter @lemnaria/persistence run migrate:status <environment>`. The ledger reads **11** (1 to 10 before, or
  1 to 8 on a production that has not had `0009` and `0010`). For preview, pass `PREVIEW_OWNER_DATABASE_URL` as
  `MIGRATION_DATABASE_URL` for that one invocation, with the label `preview`
  ([environments-and-resources.md](../best-practices/environments-and-resources.md)).
- **Step 2, for `0011`:** `create table if not exists` passes over an older table of the same name, so confirm the table
  is the one `0011` describes. Run these read-only, in the database console, with the migration credential:

  ```sql
  -- Expect 13.
  select count(*) as columns
  from information_schema.columns
  where table_schema = 'public' and table_name = 'presets';

  -- Expect c = 14, p = 1.
  select contype, count(*) as constraints
  from pg_constraint
  where conrelid = 'public.presets'::regclass and contype in ('c', 'p')
  group by contype order by contype;

  -- Expect 0 before any preset has been saved.
  select count(*) as presets from presets;
  ```

  That is **13 columns and 15 constraints**: the primary key on `id`, thirteen column checks
  (`presets_id_is_a_design_id_shape`, `presets_shape_is_known`, `presets_wall_a_is_positive`,
  `presets_wall_b_is_positive`, `presets_wall_c_is_positive`, `presets_height_is_positive`,
  `presets_schema_version_is_positive`, `presets_design_document_is_an_object`, `presets_design_document_size`,
  `presets_typed_name_length`, `presets_thumbnail_size`, `presets_thumbnail_type_is_known`, `presets_status_is_known`)
  and the table check `presets_walls_match_shape`. Any other answer means stop and report.
- **Before step 4, on each database, read `pg_default_acl`** with the query in the `0009` section. Any row that would
  reach `presets` for `app_designs` or `PUBLIC` means stop and report, as in step 3.
- **Step 3:** run this before the grant, with the table present. In the privilege test, the two `public.presets`
  tests must be **red with nothing held**, not skipped. A skip, *"public.presets does not exist yet on this database"*, means
  `0011` is not on the database reached.
- **Step 4: issue exactly this one statement, preview first.** The insert is granted by column, not by table:

  ```sql
  GRANT SELECT, INSERT (
      id, shape, wall_a_mm, wall_b_mm, wall_c_mm, height_mm, schema_version, design_document, typed_name, thumbnail,
      thumbnail_type
    ) ON TABLE public.presets TO app_designs;
  ```

  `created_at` and `status` are left out on purpose. Their defaults (`now()` and `'published'`) are then the only values
  the application can give them, so a leaked credential can neither stamp a row with a far-future `created_at` to keep
  it first in every listing nor insert a row already hidden. Do not grant `INSERT` on the table, nor `UPDATE`, `DELETE`,
  `TRUNCATE`, `REFERENCES`, `TRIGGER` or `ALL`. Do not add `WITH GRANT OPTION`. Grant nothing to `PUBLIC` and nothing
  on `ALL TABLES IN SCHEMA`. The application never hides, shows or rewrites a preset: the owner does, by hand, below
  ([ADR 0008](../decisions/0008-least-privilege-database-role.md)). *(Superseded for `DELETE` on 2026-11-16: see
  "Granting DELETE on presets (M13 W6a; no migration)" below.)*
- **Steps 5 to 7, as `app_designs` on each database.** Run the privilege test file with `DATABASE_URL` set to that
  environment's application-role URL, for that one invocation. Use the command in the `0009` section. Quote the run's
  own line `reached database "…" as role "…"` with the outcome, for preview and again for production.

  The two `public.presets` tests must have **run, not skipped**. The first asserts, asked of the catalog (`PUBLIC` and
  inherited roles included):
  - *Holds exactly the grant:* table-level `SELECT` and no other table-level privilege (so table-level `INSERT` is
    false); column-level `INSERT` on exactly the eleven columns of step 4 and on neither `created_at` nor `status`; no
    column `UPDATE` or `REFERENCES`; nothing with grant option.
  - *Nothing through `PUBLIC`.*
  - *The negative controls.* `explain delete from public.presets` and `explain update public.presets set status =
    'hidden'` are each refused with SQLSTATE **`42501`**. The update is the owner's hiding statement, so its refusal is
    the proof that the application cannot hide, show or rewrite a preset. *(Superseded for `explain delete` on 2026-11-16:
    refused only while `DELETE` is not granted; see "Granting DELETE on presets (M13 W6a; no migration)" below.)*

  The second is the planning test. **Positive:** `explain` of the repository's own record statement and list statement
  is planned without error: the server finds the column grant enough. The test builds them with the repository's own
  statement functions, so they are the statements it sends. **Negative control:** `explain insert` naming `status`, and
  `explain insert` naming `created_at`, are each refused with SQLSTATE **`42501`**; that is what makes the grant's
  omission of the two columns checked and not assumed. Both tests send `explain`, which plans a statement and never
  runs it, and insert nothing.

  On production, the `csp_reports` and `contact_submission_views` tests have never run either; their passing arms are
  quoted from the same run (the `0009` and `0010` sections).
- **Step 8:** `designs` is unchanged. On production, read it with `has_table_privilege`, not by attempting a delete.

**The test database.** The live persistence suite applies `0011` to the test database on its next run, as it does every
migration: each live file's `beforeAll` runs the migrations with that database's owner credential, and CI's persistence
leg does the same. No grant is needed there.

### Hiding one preset (owner, by hand; added 2026-10-18)

A published preset is shown on Step 1 of every room whose walls are within 600 mm of its own, and no customer can
withdraw it. Only the owner can: the application role holds `SELECT` and `INSERT` on named columns only, and the
privilege test proves `update … set status` is refused (`42501`). A hidden row is never read by the application again:
every read adds `status = 'published'`, and the image route answers not-found for it. Use the **owner** credential for
that environment, in the database console. Never delete a row (add-only spirit; [ADR 0151](../decisions/0151-a-test-may-delete-the-rows-tests-added-and-never-a-row-a-production-user-added.md)
covers test rows only).

**Hiding is immediate only for requests that are not cached.** The plan serves a preset's image with `Cache-Control:
public, max-age=31536000, immutable` (plan, section 3.5), so a copy already held by a browser or by the CDN stays
available for up to a year after the row is hidden, to anyone who holds its address. The listing is cached for 60
seconds, after which the preset is no longer offered. Hiding therefore also needs a CDN purge: in the Vercel dashboard,
the project's caches, purge the CDN cache (or invalidate the image address) [inf: the exact control was not checked
here]. A copy in an individual browser cannot be purged and expires with its `max-age`. Until the image route's
`max-age` is shortened (a note for wave P6 in the plan), do not rely on a hidden image being gone.

1. **Find the preset.** Read the columns that identify it, never the image or the document:

   ```sql
   select id, shape, wall_a_mm, wall_b_mm, wall_c_mm, height_mm, typed_name, status, created_at
   from presets
   order by created_at desc;
   ```

   The `id` is the 21-character value the image route serves under (`/api/presets/<id>/image`).
2. **Hide it, read-back first:**

   ```sql
   -- Expect one row, status published.
   select id, typed_name, status
   from presets
   where id = '<id>';

   update presets
   set status = 'hidden'
   where id = '<id>' and status = 'published';
   ```

   Expect `UPDATE 1`. `UPDATE 0` means the id is wrong or the preset is already hidden: stop and re-check step 1.
3. **Check:** read the row again; `status` is `hidden`. Step 1 for a room near it no longer offers it (within the
   listing's 60 seconds), and its image address answers not-found to a request that is not cached. **Then purge the CDN
   cache** as above. A customer who already copied the preset into a private design keeps that design: using a preset
   copies it, and the copy does not depend on the row.
4. **To show it again,** the same statement with `set status = 'published' where id = '<id>' and status = 'hidden'`;
   expect `UPDATE 1`.

### If presets are flooding Step 1 (owner, by hand; added 2026-10-18)

Until the gate of ADR 0112 Amendment A is replaced, anyone who can reach an environment can publish a preset onto every
Step 1 screen of that environment's database: the accepted, time-boxed risk. If it happens, hide the rows by time, not
one by one. The application cannot set `created_at` (the grant leaves the column out), so the range below is the
server's clock and not the attacker's.

1. **Find the range.** Read the recent rows and choose `<from>` and `<to>` (timestamps with a zone) that cover the flood
   and none of the owner's own presets:

   ```sql
   select id, shape, typed_name, created_at
   from presets
   where status = 'published'
   order by created_at desc
   limit 100;
   ```
2. **Read the count back first.** Expect exactly the number of rows you mean to hide; if it is more, narrow the range
   before going on:

   ```sql
   select count(*) as to_hide
   from presets
   where status = 'published' and created_at >= '<from>' and created_at < '<to>';
   ```
3. **Hide them,** with the same range:

   ```sql
   update presets
   set status = 'hidden'
   where status = 'published' and created_at >= '<from>' and created_at < '<to>';
   ```

   Expect `UPDATE <count from step 2>`. Any other number means the table changed in between: stop and read again.
4. **Check and purge,** as in *Hiding one preset*, steps 3 and the CDN purge. The rows stay in the table as `hidden`
   (the owner's own presets inside the range can be shown again one by one, step 4 above).

## For `0012`–`0015`, the login and register tables (M8B wave L1, added 2026-10-17)

The steps above stand. The tables are `accounts`, `account_sessions` and `account_email_tokens`; `0015` adds the column
`designs.account_id`. The ledger goes from **11 to 15**. The decision and its reasons: [ADR 0172](../decisions/0172-a-client-account-is-an-e-mail-and-an-argon2id-password-a-session-is-a-hashed-host-only-cookie-a-role-is-a-named-set-of-capabilities-and-a-claimed-design-opens-on-any-device.md)
(**Proposed** at the time of writing) and the plan `docs/milestones/done/M8B-login-register-plan.md`, §4. **Nothing in this
section has been executed anywhere** [written in wave L1 by its developer; written, not run]. **Order of environments: preview first, then
production**, every step on one database before the next.

**Prerequisite.** Version **11** is M8C's `0011_create_presets.sql`, which `main` carries and this branch now contains
(merged 2026-10-19; `packages/persistence/src/migrations/` holds `0001` to `0015` with no gap and no duplicate number
[source-verified, directory listing, 2026-10-19]). The migration runner refuses a gap, so `0012` cannot be applied to a
database whose ledger reads fewer than 11, and `0012`-`0015` must not be applied anywhere before `0011` is on that
database. Production still needs `0009`, `0010` and `0011` first (sections above); apply them, then `0012`-`0015`.

**Ledger and `0012` as built (update 2026-10-18, developer report; not run by the scribe).** `0011` is M8C's, so the ledger reads **1-11 before** and **1-12 after** applying `0012` alone. In
`0012` the hash constraint is named `accounts_password_hash_is_phc` and checks only the generic PHC shape
`^[$][a-z0-9-]{1,32}([$]v=[0-9]+)?[$][^$]+[$][A-Za-z0-9+/]{16,}[$][A-Za-z0-9+/]{16,}$` (strict argon2id is enforced in code,
`password-hash-shape.ts`); the `locale` check is `^[a-z]{2}(-[a-z]{2})?$`. Any check that looks for the old name
`accounts_password_hash_is_argon2id` will not find it. The unattended screen function returned `[]` on `0012` alone, but the
CLI gate could not run until `0011` was present (it is now, after the merge; not re-run).

**The order against the code matters.** Every account route and every session read names these tables. If the code ships
before the migrations and the grants, those requests answer 500 (a failed session read reads as anonymous, which is less
access, so a visitor still works). The order is the migrations, then the grants, then the code.

**Production grants are blocked this round.** Steps 3 and 5 to 7 prove the grant with `application-role-privileges.test.ts`,
and that file has **no arms for these three tables yet** (owed, M8B plan §9; no tests are written this round). Until the arms
exist, use the read-only catalog checks in step 7 below on preview, and do not grant on production.

- **Step 1:** `pnpm --filter @lemnaria/persistence run migrate <environment>`, then
  `pnpm --filter @lemnaria/persistence run migrate:status <environment>`. The ledger reads **15** (1 to 11 before). For
  preview, pass `PREVIEW_OWNER_DATABASE_URL` as `MIGRATION_DATABASE_URL` for that one invocation, with the label `preview`
  ([environments-and-resources.md](../best-practices/environments-and-resources.md)).
- **Step 2, for `0012`–`0015`:** `create table if not exists` passes over an older table of the same name, so confirm the
  tables are the ones the files describe. Read-only, in the database console, with the migration credential:

  ```sql
  -- Expect account_email_tokens = 6, account_sessions = 6, accounts = 13.
  select table_name, count(*) as columns
  from information_schema.columns
  where table_schema = 'public'
    and table_name in ('accounts', 'account_sessions', 'account_email_tokens')
  group by table_name order by table_name;

  -- Expect account_email_tokens: c = 2, f = 1, p = 1; account_sessions: c = 1, f = 1, p = 1;
  -- accounts: c = 9, p = 1, u = 1. (PostgreSQL 18 also lists NOT NULL as 'n'; the filter leaves it out.)
  select conrelid::regclass::text as table_name, contype, count(*) as constraints
  from pg_constraint
  where conrelid in (
      'public.accounts'::regclass, 'public.account_sessions'::regclass, 'public.account_email_tokens'::regclass
    )
    and contype in ('c', 'f', 'p', 'u')
  group by 1, 2 order by 1, 2;

  -- Expect two rows, both on accounts (id), both cascading ('c'): account_email_tokens and account_sessions.
  select conrelid::regclass::text as referencing, confrelid::regclass::text as referenced, confdeltype
  from pg_constraint
  where contype = 'f'
    and conrelid in ('public.account_sessions'::regclass, 'public.account_email_tokens'::regclass)
  order by 1;

  -- Expect one row: account_id, text, YES (nullable).
  select column_name, data_type, is_nullable
  from information_schema.columns
  where table_schema = 'public' and table_name = 'designs' and column_name = 'account_id';

  -- Expect designs_account_id_shape (c), and no foreign key from designs to accounts.
  select conname, contype from pg_constraint
  where conrelid = 'public.designs'::regclass and conname = 'designs_account_id_shape';

  -- Expect: account_email_tokens_newest_unused_idx, account_sessions_live_by_account_idx, designs_account_id_updated_at_idx.
  select indexname from pg_indexes
  where schemaname = 'public'
    and indexname in (
      'account_email_tokens_newest_unused_idx', 'account_sessions_live_by_account_idx',
      'designs_account_id_updated_at_idx'
    )
  order by indexname;
  ```

  That is **3 tables, 13 + 6 + 6 columns, 11 + 3 + 4 named constraints (the primary keys and the one unique included)**, the
  new `designs` column, constraint and index. Any other answer means stop and report.
- **Before step 4, on each database: read `pg_default_acl`** with the query in the `0009` section. A row that would reach
  `accounts`, `account_sessions` or `account_email_tokens` for `app_designs` or `PUBLIC` is a stop-and-report, as in step 3.
- **Before step 4, on each database: the pre-grant probes.** Read-only, with the migration credential. They prove that
  nothing the grant will withhold is held already, through `PUBLIC`, a default privilege or a role membership. **Expect
  `held = false` on every row.** One `true` is a stop-and-report; do not grant. The same query runs again after step 4 and
  must still answer false on every row (the grant adds `SELECT`, `INSERT` and `UPDATE` on the named columns only):

  ```sql
  -- Pre-grant probes: expect false on all ten rows, before step 4 and again after it.
  select 'accounts delete' as probe, has_table_privilege('app_designs', 'public.accounts', 'DELETE') as held
  union all select 'accounts truncate', has_table_privilege('app_designs', 'public.accounts', 'TRUNCATE')
  union all select 'account_sessions delete', has_table_privilege('app_designs', 'public.account_sessions', 'DELETE')
  union all select 'account_sessions truncate', has_table_privilege('app_designs', 'public.account_sessions', 'TRUNCATE')
  union all select 'account_email_tokens delete',
    has_table_privilege('app_designs', 'public.account_email_tokens', 'DELETE')
  union all select 'account_email_tokens truncate',
    has_table_privilege('app_designs', 'public.account_email_tokens', 'TRUNCATE')
  union all select 'accounts.created_at insert', has_column_privilege('app_designs', 'public.accounts', 'created_at', 'INSERT')
  union all select 'accounts.email_verified_at insert',
    has_column_privilege('app_designs', 'public.accounts', 'email_verified_at', 'INSERT')
  union all select 'account_sessions.absolute_expires_at update',
    has_column_privilege('app_designs', 'public.account_sessions', 'absolute_expires_at', 'UPDATE')
  union all select 'account_sessions.account_id update',
    has_column_privilege('app_designs', 'public.account_sessions', 'account_id', 'UPDATE');
  ```

  Before the grant they are false because nothing has been granted; after it, because the grant does not reach them. Either
  way a `true` is a stop-and-report.
- **Step 4, exactly these seven statements, preview first** (column-scoped, so that the application cannot write a role,
  and every account it creates is a client. This does not make an SQL injection harmless: it could still insert an
  `account_sessions` row for an administrator, update `password_hash`, or null `revoked_at` or `used_at`, and no grant can
  prevent that. That risk is accepted, [ADR 0172](../decisions/0172-a-client-account-is-an-e-mail-and-an-argon2id-password-a-session-is-a-hashed-host-only-cookie-a-role-is-a-named-set-of-capabilities-and-a-claimed-design-opens-on-any-device.md) decision 7):

  ```sql
  GRANT SELECT ON TABLE public.accounts TO app_designs;
  GRANT INSERT (id, email, email_normal_form, password_hash, locale, phone, phone_normal_form, privacy_notice_version)
    ON TABLE public.accounts TO app_designs;
  GRANT UPDATE (email_verified_at, password_hash, password_changed_at, updated_at, locale, phone, phone_normal_form,
                privacy_notice_version)
    ON TABLE public.accounts TO app_designs;

  GRANT SELECT, INSERT ON TABLE public.account_sessions TO app_designs;
  GRANT UPDATE (last_seen_at, revoked_at) ON TABLE public.account_sessions TO app_designs;

  GRANT SELECT, INSERT ON TABLE public.account_email_tokens TO app_designs;
  GRANT UPDATE (used_at) ON TABLE public.account_email_tokens TO app_designs;
  ```

  **No `DELETE`, no `TRUNCATE`, no `ALL`, no `WITH GRANT OPTION`, nothing to `PUBLIC`, nothing on
  `ALL TABLES IN SCHEMA`.** On `accounts`, `role` and `created_at` get no `INSERT` or `UPDATE`; `id`, `email` and
  `email_normal_form` get `INSERT` and never `UPDATE`. `SELECT` is table-wide, so `role` is readable (every request
  reads it). Nothing on
  `designs` changes: `app_designs` already holds table-level `UPDATE` there (ADR 0019 decision 11), which covers
  `account_id`. That also means an SQL injection can reassign `account_id` on any design, which is an access-control column;
  the risk is accepted and recorded in ADR 0019's note of 2026-10-18.
- **Steps 5 to 7, until the test arms exist: read-only catalog checks with the migration credential.** These replace the
  privilege test for these tables and prove less: they show what was granted, not that the application role's connection
  behaves. Run them on preview after step 4.

  ```sql
  -- Table-level privileges. Expect: accounts SELECT; account_sessions INSERT, SELECT; account_email_tokens INSERT, SELECT.
  -- No row for PUBLIC, no DELETE, TRUNCATE, REFERENCES or TRIGGER for app_designs, nothing with is_grantable = YES.
  select table_name, grantee, privilege_type, is_grantable
  from information_schema.role_table_grants
  where table_schema = 'public'
    and table_name in ('accounts', 'account_sessions', 'account_email_tokens')
    and grantee in ('app_designs', 'PUBLIC')
  order by table_name, grantee, privilege_type;

  -- Column-level writes on accounts. Expect INSERT on exactly the 8 columns named in step 4 and UPDATE on exactly the 8
  -- named in step 4; none of them role, id (UPDATE), email (UPDATE), email_normal_form (UPDATE), created_at.
  select column_name, privilege_type
  from information_schema.column_privileges
  where table_schema = 'public' and table_name = 'accounts'
    and grantee = 'app_designs' and privilege_type in ('INSERT', 'UPDATE')
  order by privilege_type, column_name;

  -- Expect: the only UPDATE columns are last_seen_at and revoked_at (sessions) and used_at (tokens).
  select table_name, column_name, privilege_type
  from information_schema.column_privileges
  where table_schema = 'public' and table_name in ('account_sessions', 'account_email_tokens')
    and grantee = 'app_designs' and privilege_type = 'UPDATE'
  order by table_name, column_name;

  -- Expect false on every row.
  select 'role insert' as probe, has_column_privilege('app_designs', 'public.accounts', 'role', 'INSERT') as held
  union all select 'role update', has_column_privilege('app_designs', 'public.accounts', 'role', 'UPDATE')
  union all select 'id update', has_column_privilege('app_designs', 'public.accounts', 'id', 'UPDATE')
  union all select 'email update', has_column_privilege('app_designs', 'public.accounts', 'email', 'UPDATE')
  union all select 'email_normal_form update',
    has_column_privilege('app_designs', 'public.accounts', 'email_normal_form', 'UPDATE')
  union all select 'created_at update', has_column_privilege('app_designs', 'public.accounts', 'created_at', 'UPDATE');
  ```

  Any `DELETE`, any row for `PUBLIC`, any `true` in the last query, or any column outside the lists is a stop-and-report.
  **Run the pre-grant probes above again here** and quote them: every row must still read false.
- **Step 8:** `designs` is unchanged apart from the new column. On production, read it with `has_table_privilege`, not by
  attempting a delete.

### Making the first administrator (owner, by hand, console)

The application cannot write `role`, so a staff account exists only by this step (ADR 0172 decision 7). No staff wave is
built yet, so it is optional this round. **It needs the owner credential and cannot be done by the application role.**

1. **Register and confirm the address in the application as an ordinary client**, so that the row carries a real argon2id
   hash from the application. Do not insert an account by hand: nothing outside the application should make a password hash.
2. **Read the row first, with the address in lower case** (the stored `email_normal_form`):

   ```sql
   -- Expect one row, role = client, email_verified_at set.
   select id, role, email_verified_at from accounts where email_normal_form = '<lower-case address>';
   ```

   Not verified, or more than one row, or none: stop.
3. **Promote, then end every session of that account in the same transaction**, because a role change takes effect at the
   next request but a session that was already open should not outlive the decision (ADR 0172 decision 3):

   ```sql
   begin;
   update accounts set role = 'administrator', updated_at = now() where id = '<id from step 2>' and role = 'client';
   update account_sessions set revoked_at = now() where account_id = '<id from step 2>' and revoked_at is null;
   commit;
   ```

   Expect `UPDATE 1` for the first statement. `UPDATE 0` means the id is wrong or the role is not the one the guard names: roll back and
   re-check step 2. The second statement may be `UPDATE 0` if the account holds no live session.
4. **Demoting or any later role change is the same two statements** with the new role, in the same transaction, **and the
   first statement's guard names the account's current role, not `client`**: read the role in step 2, then write
   `... where id = '<id>' and role = '<the role step 2 read>'`. Copied unchanged, `and role = 'client'` matches nothing for a
   staff account and the statement answers `UPDATE 0`, which looks like a wrong id. The role column accepts only `client`,
   `operator` and `administrator` (`accounts_role_is_known`).
5. **Check:** the account signs in again and holds the new role's capabilities; the old session is refused.

### Revoking one account's sessions by hand (owner)

For a suspected compromise, with the owner credential: `update account_sessions set revoked_at = now() where account_id =
'<id>' and revoked_at is null;`, then read it back with the same predicate on `select count(*)`. Do not delete rows:
revocation is the operation.

### The account tables are not in the nightly export

The nightly export covers `designs` only (`BACKUP_BLOB_PREFIX = "backups/designs/"`). `accounts`, `account_sessions` and
`account_email_tokens` are **not** in it, and **a restore of `designs` loses `account_id`**: the export's row type and both
of its selects in `packages/persistence/src/design-row-source.ts` list `write_token_hash` and `visitor_hash` and omit
`account_id` [source-verified, 2026-10-18]. Every restored design comes back unclaimed (`account_id` null), so the
claim is lost and the design opens on other devices no longer (ADR 0172 decision 8) [inference from the column's meaning]. Adding `account_id`
to the export is owed to a later wave; it must come with an accounts backup, or the restored values would name accounts a
restore will not recreate. Sessions and tokens are never backed up on purpose, so a restore cannot revive one (ADR 0172
decision 10). The accounts backup is a later wave.

**The test database.** The live persistence suite applies every migration to the test database through each live file's
`beforeAll`; no grant is needed there.

## For `0016`–`0019`, the client dashboard columns and the reservation index (M8B Lot 2 wave S1, added 2026-10-19; `0019` added 2026-10-20)

The steps above stand. No table is created: `0016` adds four columns to `designs`, `0017` adds two to `accounts`, and
`0018` adds two to `account_email_tokens`, and `0019` adds one partial index to the same table (the lookup of a reserved
address, security review finding F3 of wave S13b; **no grant**, an index is not a privilege). The ledger goes from **15 to 19**. The decision and its reasons: ADR 0172
Amendment F (P6, P8, P12) and the plan `docs/milestones/done/M8B-account-screens-lot2-plan.md`, section 2.4 step 2.
**Nothing in this section has been executed anywhere** [written in wave S1 by its developer; the SQL and the grants
below have not been run against any database, and the privilege test has no arms for them: no tests this round,
ADR 0172 D12]. **The numbers `0016`–`0019` are provisional** until the M8C merge settles which migration numbers the
base holds (ADR 0172, Remaining items 1 and 9); if a number changes, the file names, the ledger readings below and the
headers' ledger sentences change with it, **before** any of them is applied. **Order of environments: preview first,
then production**, every step on one database before the next.

**Apply order.** `0016`–`0019` come **after `0015`** and the runner refuses a gap, so a database whose ledger reads
fewer than 15 takes `0012`–`0015` first (section above), including their own grants. Then, in this order: the
migrations (step 1), the checks (step 2), the grants (step 4), the code. The migrations are additive, so applying them
before the code is harmless; the code naming a column the database lacks answers 500. `0016`–`0018` pass the
unattended screen [executed in wave S1: `pnpm --filter @lemnaria/persistence run migrate:unattended-check` printed
"every migration file is additive and idempotent" and exited 0; executed again on 2026-10-20 with `0019` present, same
answer], but applying them stays the owner's step. `0019` can be applied before or after the code that reads the
reservation: the queries are the same with or without the index.

**The nightly `designs` backup names `0016`'s columns.** Its select reads `sent_at`, `hidden_by_client_at` and
`deleted_by_client_at`, so `0016` (and `0015` before it, which the runner requires) must be applied in each
environment **before** the web code that contains that export ships. Until then the cron `/api/cron/backup-designs` answers `503` with status `export-failed`
and no recovery point is written that night (`docs/runbooks/design-db-restore.md`, Path 2).

**What is new to grant, and what is not.**

| Table | Grant | Why | When |
| --- | --- | --- | --- |
| `accounts` | `UPDATE (name, address)` | The profile save (E6, wave S7) writes both; the phone it also writes is already granted by `0012` | With the S7 code |
| `accounts` | `UPDATE (email, email_normal_form)` | The e-mail change confirm (E9, P12 point 2) rewrites the address. **This is the grant ADR 0172 D7 reserves for its own review**: until now `email` and `email_normal_form` were INSERT-only, so an injection could not change which address an account answers to | **Not before wave S9 ships and the security reviewer has accepted it**; see the risk note below |
| `account_email_tokens` | `INSERT (new_email, new_email_normal_form)` | The request (E8) stores the new address on the token row | Step 4. Redundant beside `0014`'s table-level `INSERT`, which already covers a new column; granted by name so the privilege checks list each column |
| `designs` | none | `app_designs` holds table-level `UPDATE` (ADR 0019 decision 11), which covers all four new columns | — |

- **Step 1:** `pnpm --filter @lemnaria/persistence run migrate <environment>`, then
  `pnpm --filter @lemnaria/persistence run migrate:status <environment>`. The ledger reads **19** (1 to 15 before). For
  preview, pass `PREVIEW_OWNER_DATABASE_URL` as `MIGRATION_DATABASE_URL` for that one invocation, with the label `preview`
  ([environments-and-resources.md](../best-practices/environments-and-resources.md)).
- **Step 2, for `0019`:** `create index if not exists` passes over an older index of the same name, so confirm it is the one
  the file describes. Read-only, with the migration credential:

  ```sql
  -- Expect 1 row: the index on account_email_tokens (new_email_normal_form), partial on purpose and used_at.
  select indexname, indexdef from pg_indexes
  where schemaname = 'public' and tablename = 'account_email_tokens'
    and indexname = 'account_email_tokens_live_reservation_idx';
  ```

  `indexdef` must read `… USING btree (new_email_normal_form) WHERE ((purpose = 'email-change-revert'::text) AND (used_at IS NULL))`
  [inference from the SQL, never run]. Any other answer means stop and report.
- **Step 2, for `0016`–`0018`:** `add column if not exists` passes over an older column of the same name, so confirm the
  columns and checks are the ones the files describe. Read-only, with the migration credential:

  ```sql
  -- Expect 8 rows: designs.name text, designs.sent_at / hidden_by_client_at / deleted_by_client_at timestamptz,
  -- accounts.name / accounts.address text, account_email_tokens.new_email / new_email_normal_form text; all YES (nullable).
  select table_name, column_name, data_type, is_nullable
  from information_schema.columns
  where table_schema = 'public'
    and ((table_name = 'designs' and column_name in ('name', 'sent_at', 'hidden_by_client_at', 'deleted_by_client_at'))
      or (table_name = 'accounts' and column_name in ('name', 'address'))
      or (table_name = 'account_email_tokens' and column_name in ('new_email', 'new_email_normal_form')))
  order by table_name, column_name;

  -- Expect these 6 check constraints, contype c, each present once.
  select conrelid::regclass::text as table_name, conname
  from pg_constraint
  where contype = 'c'
    and conname in (
      'designs_name_length', 'accounts_name_length', 'accounts_address_length',
      'account_email_tokens_new_email_length', 'account_email_tokens_new_email_normal_form_length',
      'account_email_tokens_new_email_is_set_with_its_normal_form'
    )
  order by 1, 2;

  -- Expect: accounts = 15 columns (it was 13); account_email_tokens = 8 columns (it was 6).
  select table_name, count(*) as columns
  from information_schema.columns
  where table_schema = 'public' and table_name in ('accounts', 'account_email_tokens')
  group by table_name order by table_name;

  -- Expect: accounts = 11 constraints of kind c (it was 9); account_email_tokens = 5 (it was 2). Other kinds unchanged.
  select conrelid::regclass::text as table_name, count(*) as check_constraints
  from pg_constraint
  where contype = 'c'
    and conrelid in ('public.accounts'::regclass, 'public.account_email_tokens'::regclass)
  group by 1 order by 1;
  ```

  Any other answer means stop and report. **Behaviour of the checks, to confirm on preview once and not assume** [inference
  from the SQL, never run]: an empty string is refused in `name` and `address`, a 121-character `name` is refused, a lone
  `new_email` without its normal form is refused, and `NULL` passes every check.
- **The probes for these grants**, read-only, in their own query and not appended to the older section's "false on every
  row" block (whose expectation they would break). Run it before step 4, after step 4 and after step 4b:

  ```sql
  select 'accounts.name update' as probe, has_column_privilege('app_designs', 'public.accounts', 'name', 'UPDATE') as held
  union all select 'accounts.address update', has_column_privilege('app_designs', 'public.accounts', 'address', 'UPDATE')
  union all select 'account_email_tokens.new_email update',
    has_column_privilege('app_designs', 'public.account_email_tokens', 'new_email', 'UPDATE');
  ```

  | When | `accounts.name update` | `accounts.address update` | `account_email_tokens.new_email update` |
  | --- | --- | --- | --- |
  | Before step 4 | false | false | false |
  | After step 4 | **true** | **true** | false |
  | After step 4b | true (unchanged) | true (unchanged) | false (unchanged) |

  Step 4b changes none of these three: it grants `UPDATE` on `email` and `email_normal_form`, which the older section's
  probes `email update` and `email_normal_form update` report. Any other reading means stop and report.
- **Step 4 (profile), preview first.** Exactly these statements:

  ```sql
  GRANT UPDATE (name, address) ON TABLE public.accounts TO app_designs;
  GRANT INSERT (new_email, new_email_normal_form) ON TABLE public.account_email_tokens TO app_designs;
  ```

  No `DELETE`, no `TRUNCATE`, no `ALL`, no `WITH GRANT OPTION`, nothing to `PUBLIC`. No `INSERT` on `accounts.name` or
  `address`: registration writes neither.
- **Step 4b (e-mail change), separately and later.** Run only when wave S9 is built and reviewed:

  ```sql
  GRANT UPDATE (email, email_normal_form) ON TABLE public.accounts TO app_designs;
  ```

  **Gate: do not run this statement before both of these hold.** (a) The S9 security-review findings F1 (the owner's
  ruling on the notice and undo path for an address change), F2 (the `email-change` tokens retired on every request, so
  the token table does not depend on whether the address exists) and F3 (the token bound to the password hash that was
  checked) are closed. (b) The confirm page for the link exists. Until then the e-mail-change request (E8) and
  confirmation (E9) routes should stay unreachable from the product. Without the grant E9 answers `503`, so an early
  deploy fails safe; running the grant early would make a half-built flow live.

  **Gate (a), rewritten 2026-10-20 (ADR 0172 Amendment H, plan §14.3.5).** The gate above is superseded on (a). Do not
  run this statement before all of these hold: (1) waves S13-0 through U16 of the M8B Lot 2 plan (§14.4) are committed,
  with green QA and a security review that closes F1; the recovery path they build is the request-time notice to the old
  address and the revert link (`email-change-revert`, 24 hours); (2) F2 and F3 stay closed; (3) the confirm page and the
  revert page exist; (4) the owner runs this step, **preview first**. Only after that, **a separate commit** flips
  `EMAIL_CHANGE_ENABLED` to `true` (the owner's call; nothing ships mid-milestone). The revert needs no grant beyond this
  step. Running 4b earlier exposes nothing while the flag is off, but it widens the injection surface described below.
  Gate (b) is unchanged.

  *Note 2026-10-19 (later), source-verified by the scribe, nothing run:* the confirm page now exists (U11), and E8 and E9
  answer an empty `404` while the constant `EMAIL_CHANGE_ENABLED` (`apps/web/src/account/profile/email-change-enabled.ts`)
  is `false` (`lib/server/account/email-change-gate.ts`). Condition (b) holds and the routes are unreachable; condition (a)
  is still open on F1 (owner question O19). Turning the constant on is a code change, not part of this step.

  After it, the older section's probes `email update` and `email_normal_form update` read **true** and its expectation
  "none of them id (UPDATE), email (UPDATE), email_normal_form (UPDATE)" no longer holds: the `accounts` UPDATE columns are
  then the 8 of the older step 4, plus `name`, `address`, `email`, `email_normal_form` (12). `role`, `id` and `created_at`
  stay false.
- **Step 5 to 7 for this section, read-only catalog checks with the migration credential**, after step 4 (and again after 4b):

  ```sql
  -- Expect UPDATE on accounts: the 8 columns of the older step 4, plus name and address (10); plus email and
  -- email_normal_form (12) only after step 4b. Never role, id, created_at.
  select column_name from information_schema.column_privileges
  where table_schema = 'public' and table_name = 'accounts' and grantee = 'app_designs' and privilege_type = 'UPDATE'
  order by column_name;

  -- Expect: account_email_tokens UPDATE is still used_at alone.
  select column_name from information_schema.column_privileges
  where table_schema = 'public' and table_name = 'account_email_tokens' and grantee = 'app_designs'
    and privilege_type = 'UPDATE'
  order by column_name;
  ```

**Accepted risk, scope grown (ADR 0019 decision 11).** `app_designs` holds table-level `UPDATE` on `designs`, so an SQL
injection can already reassign `write_token_hash` and `account_id` on any design. `0016` adds `hidden_by_client_at` and
`deleted_by_client_at` (setting or clearing them makes any design unopenable or openable again once the gate, wave S4,
honours them) and `sent_at` (marking any design sent). **That is two more access-control columns and one more flag under
a risk accepted in 2026-08 for `write_token_hash`; the owner has not re-accepted it for these.** Narrowing the `designs`
grant to column-level is the real fix and is not part of this round. An injection can already take over an account
today, by the `UPDATE` on `password_hash` and the table-level `INSERT` on `account_sessions` and `account_email_tokens`
(accepted under ADR 0172 D7). What step 4b adds is not a new route to takeover but a **silent, persistent rewrite of the
recovery e-mail channel**: the address an account answers to, and where its reset links go, changed without the password
changing and surviving a later password reset. That is why 4b waits for its own review.

**`sent_at` is not backfilled.** Every design that existed before the contact flow writes it (wave S5) has `sent_at`
NULL and so reads as an unsent draft, even if a request for it was stored earlier. The backfill is open question O11;
`0016` does not guess. *Update 2026-10-20: the owner ruled O11 as no backfill; older kitchens stay unmarked and no
backfill statement is to be run.*

**Rollback.** None by command: the migrations are additive and nothing here drops a column. A wrong column is fixed by a
new migration, never by editing a file that has been applied.

## For `0020`–`0022`, the staff audit log, the kitchen notes and the request states (M8B Lot 3 wave L3-S1, added 2026-10-21)

The steps above stand. Three tables are created, in this order: `staff_audit_events` (`0020`), `design_notes` (`0021`) and
`design_request_states` (`0022`). The ledger goes from **19 to 22**. The decision and its reasons: the plan
`docs/milestones/done/M8B-account-screens-lot3-plan.md`, section 2.3, and ADR 0173 (**Proposed**, not Accepted) and ADR 0174
(Accepted, decision 4 for the notes). **Nothing in this section has been executed anywhere** [written in wave L3-S1 by its
implementer; no SQL and no grant below has been run against any database, and no agent applies a migration or a grant].
**The numbers `0020`–`0022` are provisional until Lot 3 merges**: they were re-listed on 2026-10-21 [run: `ls
packages/persistence/src/migrations/` in the `feat/login-register` worktree ended at `0019`; `git ls-tree` of `origin/main`
after `git fetch` ended at `0011`], and if `origin/main` gains a migration before the merge, the file names, the ledger
readings below and the headers' ledger sentences change with it **before** any of them is applied. **Order of
environments: preview first, then production**, every step on one database before the next. The test database is the
coordinator's.

**Apply order.** `0020`–`0022` come **after `0019`** and the runner refuses a gap, so a database whose ledger reads fewer than
19 takes `0012`–`0019` first (the sections above), including their grants. Then, in this order: the migrations (step 1),
the table checks (step 2), the pre-grant probes (step 3), the grants (step 4), the catalog checks (step 5), the privilege
test (step 6), the code. The migrations are additive and create empty tables, so applying them before the code is harmless.
The staff routes **fail closed**: against a database without a table they answer `503`, which is the intended behaviour
(ADR 0173 P-L3-3). All three files pass the unattended screen [executed in wave L3-S1: `pnpm --filter @lemnaria/persistence
run migrate:unattended-check` printed "every migration file is additive and idempotent; safe to apply unattended." and
exited 0], but applying them stays the owner's step.

**What is new to grant, and what is not.** Every grant is to `app_designs`, and none is table-level beyond `SELECT`.

| Table | Grant | Why | When |
| --- | --- | --- | --- |
| `staff_audit_events` | `SELECT` | The audit page reads it | With the L3-S3 code |
| `staff_audit_events` | `INSERT (id, actor_account_id, action, design_id, subject_account_id, detail)` | Every staff read of a kitchen and every staff write adds a row. **No `INSERT (occurred_at)`**: a credential cannot backdate or forward-date a row (`0011`'s `created_at` reasoning) | With the L3-S3 code |
| `design_notes` | `SELECT` | The kitchen page and the client's data export read the notes | Before the first staff route (L3-S6) ships |
| `design_notes` | `INSERT (id, design_id, author_account_id, body)` | A staff member adds a note. **No `UPDATE`, no `DELETE`**: a note cannot be edited or deleted (the designer's answer 4; P-L3-5). No `INSERT (created_at)` | Before the first staff route (L3-S6) ships |
| `design_request_states` | `SELECT` | The kitchen page and the list read the status. **The S4 list left-joins this table, so a missing grant makes EVERY staff list answer 503** | Before the first staff route (L3-S6) ships |
| `design_request_states` | `INSERT (design_id, status, changed_by_account_id)` and `UPDATE (status, changed_by_account_id, changed_at)` | The status is one row per design, upserted. No `INSERT (changed_at)`; no `UPDATE (design_id)` | Before the first staff route (L3-S6) ships |
| `accounts` | **none in this section** | The staff-invitation grant `INSERT (role)` is `0024` and a later wave (O-L3-4; a decision record and a security review first). The runbook's `role insert` probe stays **false** | — |
| `presets` | **none in this section** | The preset visibility and position grant is `0031` (M13 wave W1a; ADR 0186; section *For `0031_add_preset_sort_position.sql`* below), not `0023`, which is `price_book_versions`. The `presets` probes stay as the older section has them until that grant is issued | — |
| `designs` | none | `app_designs` already holds table-level `UPDATE` (ADR 0019 decision 11); unhide clears `hidden_by_client_at` under it and the scope does not grow again (plan section 2.3) | — |

**Grants the staff routes need, before the first staff route (L3-S6) ships** [added 2026-10-21 from the coordinator's brief and
the `0020`-`0022` headers, read by the scribe; nothing was run]. Missing any one makes the staff routes answer `503`; a
missing `design_request_states` grant makes **every** staff list fail, because the list left-joins it.

- [ ] `designs`: `SELECT`; `UPDATE` (`hidden_by_client_at`) already holds via the table-level `UPDATE`.
- [ ] `accounts`: `SELECT`, table-wide.
- [ ] `contact_submissions`: `SELECT` on `reference`, `client_request_id`, `design_id`, `created_at`.
- [ ] `contact_submission_views`: `SELECT`.
- [ ] `design_notes`: `SELECT` and `INSERT (id, design_id, author_account_id, body)` (the `0021` header's columns).
- [ ] `design_request_states`: `SELECT`, `INSERT (design_id, status, changed_by_account_id)` and
  `UPDATE (status, changed_by_account_id, changed_at)` (the `0022` header).
- [ ] `staff_audit_events`: `SELECT` and `INSERT (id, actor_account_id, action, design_id, subject_account_id, detail)`.
- [ ] `account_sessions`: `SELECT (token_hash, account_id, revoked_at, absolute_expires_at, created_at, last_seen_at)`. The
  audit statement takes the actor from the live session the cookie names, by this read, and every staff route reads the
  session first; a missing grant makes every staff route answer `503`, before any staff table is touched.

**Owner re-acceptance before production** [added 2026-10-21 from the L3-S7 security review; nothing was run]: ADR 0019 d11's
scope growth (`hidden_by_client_at`, `deleted_by_client_at`, `sent_at`) must be re-accepted for hide, delete **and staff
unhide** together before `0020` reaches production. Staff unhide (`/api/staff/kitchens/[id]/unhide`) is a second
production writer of `designs.hidden_by_client_at` under the table-level `UPDATE`; no new grant is needed (ADR 0172
Amendment G item 3, dated note 2026-10-21).

**Owner to confirm first:** the grants of `0008`, `0010` and `0012`/`0017` are recorded in other documents as **not applied**
on preview and production. Confirm them before L3-S6 is deployed; the staff reader depends on them.

- **Step 1:** `pnpm --filter @lemnaria/persistence run migrate <environment>`, then
  `pnpm --filter @lemnaria/persistence run migrate:status <environment>`. The ledger reads **22** (1 to 19 before). For
  preview, pass `PREVIEW_OWNER_DATABASE_URL` as `MIGRATION_DATABASE_URL` for that one invocation, with the label `preview`
  ([environments-and-resources.md](../best-practices/environments-and-resources.md)).
- **Step 2, confirm the tables are the ones the files describe**, because `create table if not exists` passes over an older
  table of the same name. Read-only, with the migration credential:

  ```sql
  -- Expect 3 rows: design_notes 5 columns, design_request_states 4, staff_audit_events 7.
  select table_name, count(*) as columns
  from information_schema.columns
  where table_schema = 'public'
    and table_name in ('staff_audit_events', 'design_notes', 'design_request_states')
  group by table_name order by table_name;

  -- Expect 13 check constraints (contype c) and 3 primary keys (contype p), each present once.
  select conrelid::regclass::text as table_name, conname, contype
  from pg_constraint
  where conrelid in ('public.staff_audit_events'::regclass, 'public.design_notes'::regclass,
                     'public.design_request_states'::regclass)
    and contype in ('c', 'p')
  order by 1, 3, 2;

  -- Expect these 2 secondary indexes, and the 3 primary-key indexes.
  select tablename, indexname, indexdef from pg_indexes
  where schemaname = 'public'
    and tablename in ('staff_audit_events', 'design_notes', 'design_request_states')
  order by tablename, indexname;
  ```

  The 13 checks are `staff_audit_events_id_shape`, `…_actor_account_id_shape`, `…_action_shape`, `…_design_id_shape`,
  `…_subject_account_id_shape`, `…_detail_is_an_object` (6); `design_notes_id_shape`, `…_design_id_shape`,
  `…_author_account_id_shape`, `…_body_length` (4); `design_request_states_design_id_shape`, `…_status_shape`,
  `…_changed_by_account_id_shape` (3). The two secondary indexes must read `… USING btree (occurred_at DESC, id DESC)` for
  `staff_audit_events_newest_first_idx` and `… USING btree (design_id, created_at DESC)` for
  `design_notes_by_design_newest_idx` [verified on the test database by the L3-S1 QA run (5781729b), read-only]. Any other
  answer means stop and report. **Behaviour of the checks:** an `id` of 20 or 22 characters is refused, a `body` of 0 or
  2001 characters is refused, a non-object `detail` is refused, and `NULL` passes every nullable column's check [verified
  on the test database by the L3-S1 QA run (5781729b), read-only]. Preview and production are not yet confirmed.
- **Step 3, before the grants: read `pg_default_acl` with the query in the `0009` section, then run the probes.** A default
  privilege grants without anyone issuing it; anything that would reach one of the three tables is a stop-and-report, as in
  the older step 3. Then, read-only
  and in its own query (not appended to an older section's block, whose expectation it would break), **before step 4**:

  ```sql
  select p.probe,
         case p.kind
           when 'table' then has_table_privilege('app_designs', p.relation, p.privilege)
           else has_column_privilege('app_designs', p.relation, p.column_name, p.privilege)
         end as held
  from (values
    ('audit select',            'table',  'public.staff_audit_events',    null,                 'SELECT'),
    ('audit insert id',         'column', 'public.staff_audit_events',    'id',                 'INSERT'),
    ('audit insert detail',     'column', 'public.staff_audit_events',    'detail',             'INSERT'),
    ('audit insert occurred_at','column', 'public.staff_audit_events',    'occurred_at',        'INSERT'),
    ('audit update action',     'column', 'public.staff_audit_events',    'action',             'UPDATE'),
    ('audit delete',            'table',  'public.staff_audit_events',    null,                 'DELETE'),
    ('notes select',            'table',  'public.design_notes',          null,                 'SELECT'),
    ('notes insert body',       'column', 'public.design_notes',          'body',               'INSERT'),
    ('notes insert created_at', 'column', 'public.design_notes',          'created_at',         'INSERT'),
    ('notes update body',       'column', 'public.design_notes',          'body',               'UPDATE'),
    ('notes delete',            'table',  'public.design_notes',          null,                 'DELETE'),
    ('states select',           'table',  'public.design_request_states', null,                 'SELECT'),
    ('states insert status',    'column', 'public.design_request_states', 'status',             'INSERT'),
    ('states insert changed_at','column', 'public.design_request_states', 'changed_at',         'INSERT'),
    ('states update status',    'column', 'public.design_request_states', 'status',             'UPDATE'),
    ('states update changed_at','column', 'public.design_request_states', 'changed_at',         'UPDATE'),
    ('states update design_id', 'column', 'public.design_request_states', 'design_id',          'UPDATE'),
    ('states delete',           'table',  'public.design_request_states', null,                 'DELETE')
  ) as p(probe, kind, relation, column_name, privilege);

  -- Further pre-grant probes (security review L3-S1), expect false on all of them, before and after step 4:
  select t.relation, t.privilege, has_table_privilege('app_designs', t.relation, t.privilege) as held
  from (values
    ('public.staff_audit_events', 'TRUNCATE'), ('public.staff_audit_events', 'TRIGGER'),
    ('public.design_notes', 'TRUNCATE'), ('public.design_notes', 'TRIGGER'),
    ('public.design_request_states', 'TRUNCATE'), ('public.design_request_states', 'TRIGGER')
  ) as t(relation, privilege);

  select r.relation, has_any_column_privilege('app_designs', r.relation, 'UPDATE') as held
  from (values ('public.staff_audit_events'), ('public.design_notes')) as r(relation);
  ```

  `has_any_column_privilege(…, 'UPDATE')` is expected **false** on the audit and notes tables, before and after step 4. On
  `design_request_states` it is false before step 4 and **true** after (the column `UPDATE` grant is intended there).
  `TRUNCATE` and `TRIGGER` are false on all three tables at every point [doc-quoted from the security review, relayed; not run
  by the author of this edit].

  | Probe | Before step 4 | After step 4 |
  | --- | --- | --- |
  | `audit select`, `notes select`, `states select` | false | **true** |
  | `audit insert id`, `audit insert detail`, `notes insert body`, `states insert status` | false | **true** |
  | `states update status`, `states update changed_at` | false | **true** |
  | `audit insert occurred_at`, `notes insert created_at`, `states insert changed_at` | false | false |
  | `audit update action`, `notes update body`, `states update design_id` | false | false |
  | the three `delete` probes | false | false |

  **Any `true` before step 4, or any reading after step 4 that differs from the table, means stop and report.** Anything
  held before the grant came through `PUBLIC`, a default privilege or a role membership.
- **Step 3 (continued), the privilege test, red with nothing held.** With the tables created and nothing granted, run the
  three new arms of `packages/persistence/tests/application-role-privileges.test.ts` (their titles begin "the staff table")
  with `DATABASE_URL` set to the application role's URL for that environment, never the migration URL. Expect the first arm
  of each table **red at the table-level assertion, with received `[]`** (nothing held). "Red" alone is not enough: if a
  default ACL or a `PUBLIC` `SELECT` were present, arm 1 would fail later, on the `INSERT` column list, and still be a
  privilege held before the grant. Read where it failed and what it received. **Arm 2 is also red with nothing granted**
  (verified by catalog emulation on the test database by the L3-S1 QA run, relayed [doc-quoted]); the earlier sentence that
  only the first arm is red understated it. A table that does not exist yet makes the arm **skip**, never pass. If an arm
  is green before step 4, or arm 1 fails anywhere but at the table-level assertion with `[]`, something other than the owner's
  grant gave the role a privilege: stop and report.
- **Step 4 (the grants), preview first.** Exactly these statements, one table at a time:

  ```sql
  GRANT SELECT ON TABLE public.staff_audit_events TO app_designs;
  GRANT INSERT (id, actor_account_id, action, design_id, subject_account_id, detail)
    ON TABLE public.staff_audit_events TO app_designs;

  GRANT SELECT ON TABLE public.design_notes TO app_designs;
  GRANT INSERT (id, design_id, author_account_id, body) ON TABLE public.design_notes TO app_designs;

  GRANT SELECT ON TABLE public.design_request_states TO app_designs;
  GRANT INSERT (design_id, status, changed_by_account_id) ON TABLE public.design_request_states TO app_designs;
  GRANT UPDATE (status, changed_by_account_id, changed_at) ON TABLE public.design_request_states TO app_designs;
  ```

  No `DELETE`, no `TRUNCATE`, no `ALL`, no `WITH GRANT OPTION`, nothing to `PUBLIC`. No `INSERT` on `occurred_at`,
  `created_at` or `changed_at`; no `UPDATE` on `staff_audit_events` or `design_notes`; no `UPDATE` of `design_id`.
  Run the step 3 probes again and compare with the "After step 4" column.
- **Step 5 to 7, read-only catalog checks with the migration credential**, after step 4:

  ```sql
  -- Expect, for each table, SELECT alone at table level (the role_table_grants list), and nothing for PUBLIC.
  select table_name, privilege_type from information_schema.role_table_grants
  where grantee = 'app_designs'
    and table_name in ('staff_audit_events', 'design_notes', 'design_request_states')
  order by table_name, privilege_type;

  -- Expect INSERT: staff_audit_events 6 columns (all but occurred_at); design_notes 4 (all but created_at);
  -- design_request_states 3 (all but changed_at). Expect UPDATE: design_request_states 3 (status,
  -- changed_by_account_id, changed_at) and nothing on the other two.
  select table_name, privilege_type, column_name from information_schema.column_privileges
  where grantee = 'app_designs'
    and table_name in ('staff_audit_events', 'design_notes', 'design_request_states')
    and privilege_type in ('INSERT', 'UPDATE')
  order by table_name, privilege_type, column_name;

  -- Expect 0 rows: no grant with the right to grant it on, and no grant to PUBLIC (grantee 0). This reads the table-level
  -- access list only; the privilege test asks the server per column.
  select c.relname, a.privilege_type, a.is_grantable
  from pg_class c, lateral aclexplode(c.relacl) a
  where c.oid in ('public.staff_audit_events'::regclass, 'public.design_notes'::regclass,
                  'public.design_request_states'::regclass)
    and (a.grantee = 0 or a.is_grantable);
  ```

  `information_schema.column_privileges` also lists a column a table-level privilege covers, so a table-level `INSERT` or
  `UPDATE` would show every column and fail the expectations above [inference from the view's definition, never run].
- **Step 6 for this section: the privilege test, green with the exact grants.** Run the whole file with `DATABASE_URL` set to
  the application role's URL, read the run's own line `reached database "…" as role "…"` and quote it with the result, as
  in the older step 6. All six new arms (two per table) must be green and **not skipped**; a skip means the table is not on
  the database reached. The second arm of each table also shows, by `explain`, that the store's insert is planned under
  the grant, and that a delete, an insert naming the stamped column and an update of an ungranted column are refused with
  `42501`. For `design_request_states` the planned insert is the upsert the status route sends. The same file's arms for
  the older tables stay green.
- **Step 8, `designs` is unchanged:** no statement in this section touches it; confirm with `has_table_privilege` that it
  still holds `SELECT`, `INSERT` and `UPDATE` and not `DELETE`, as the older step 8.

**Two properties to weigh before step 4, not defects** [inference from the grants; never run].

- `UPDATE (changed_at)` on `design_request_states` (plan section 2.3) lets a leaked credential write any time into a row's
  `changed_at`. The audit row of the same change carries the true time, and the credential cannot backdate that row.
- Neither `staff_audit_events` nor `design_notes` has a size bound on its free-form column beyond `body`'s 2000
  characters: `detail` is an object with no ceiling, which `0011`'s `design_document` has and this plan has not ruled.

**Conditions on the store (security review L3-S1)** [doc-quoted, relayed from the security review; not run here]. The grants
are safe only if the store code keeps these:

- The status upsert writes the literal `changed_at = now()` in SQL and never binds it as a parameter.
- `changed_by_account_id` and the audit `actor_account_id` come from the session **in the same statement**, with an
  exactly-one-row check.
- The audit row is written in the same transaction as the change.
- A dispute is settled from the audit row, not from the status row.
- The store logs the SQLSTATE and the constraint name only: a `23514` error `DETAIL` contains the failing row, including note
  text.

**Not in the nightly export.** The export covers `designs` only. A restore of `designs` does not restore the audit log,
the notes or the request states, and nothing here adds them to a backup. Notes are the client's personal data and join the
client's own data download (ADR 0174 decision 4, wave L3-S9); the audit log holds ids and codes and no personal data.

**Rollback.** None by command: the migrations create tables and an index and nothing here drops anything. A wrong table is
fixed by a new migration, never by editing a file that has been applied.

**The test database.** The live persistence suite applies every migration to the test database through its `beforeAll`
hooks; the coordinator applies `0020`–`0022` there, and no grant is needed there for the live suite.

## For the M10 price-book and availability tables (wave S2, added 2026-10-27; **exact grant text pending**)

**Status: relayed by the coordinator from wave S2's developer; the scribe ran nothing, and these migrations are unapplied
anywhere.** The grant text below is **as written in S2's migration headers at branch `m10/s2`; re-check it against the
merged files** before applying. Apply order: `0023_create_price_book_versions`, `0024_create_price_book_draft`,
`0025_create_catalogue_availability_changes` (which also creates `catalogue_availability_head`). The ledger reads 1–22
before and 1–25 after. Every apply is asked of the owner first (M10 plan §6.3). Applying puts the shared ledger ahead
of every other checkout (`ledgerAheadOfCheckoutError`).

```sql
GRANT SELECT ON TABLE public.price_book_versions TO app_designs;
GRANT INSERT (id, sequence_number, label, note, book, change_summary, change_count, published_by_account_id) ON TABLE public.price_book_versions TO app_designs;
GRANT SELECT ON TABLE public.price_book_draft TO app_designs;
GRANT UPDATE (revision, changes, base_version_id, updated_at, updated_by_account_id) ON TABLE public.price_book_draft TO app_designs;
GRANT SELECT ON TABLE public.catalogue_availability_head TO app_designs;
GRANT UPDATE (revision) ON TABLE public.catalogue_availability_head TO app_designs;
GRANT SELECT ON TABLE public.catalogue_availability_changes TO app_designs;
GRANT INSERT (revision, item_kind, item_id, active, changed_by_account_id) ON TABLE public.catalogue_availability_changes TO app_designs;
```

Eight lines. **None** of `DELETE`, `TRUNCATE`, `ALL`, `PUBLIC` or a grant option. **No `INSERT`** on the singleton tables
(`price_book_draft` and `catalogue_availability_head` are seeded rows). `sequence_number` is the column name in S2's
`0023_create_price_book_versions.sql` (the S2 developer's report); re-check it against the merged file.

**Wave S4, `0026` and `0027` (relayed 2026-10-27; as written in S4's migration headers at branch `m10/s4`; re-check
against the merged files).**

```sql
GRANT SELECT ON TABLE public.design_staff_seen TO app_designs;
GRANT INSERT (design_id, seen_revision, seen_by_account_id) ON TABLE public.design_staff_seen TO app_designs;
GRANT UPDATE (seen_revision, seen_by_account_id, seen_at) ON TABLE public.design_staff_seen TO app_designs;
GRANT SELECT (priced) ON TABLE public.contact_submissions TO app_designs;
GRANT SELECT ON TABLE public.staff_change_digest_rounds TO app_designs;
GRANT INSERT (day_key) ON TABLE public.staff_change_digest_rounds TO app_designs;
GRANT UPDATE (sent_count) ON TABLE public.staff_change_digest_rounds TO app_designs;
GRANT SELECT ON TABLE public.staff_change_digest_entries TO app_designs;
GRANT INSERT (day_key, design_id, revision) ON TABLE public.staff_change_digest_entries TO app_designs;
```

The ledger reads 1–25 before and 1–27 after. **Deploy order:** apply `0023`–`0027` and issue **all** their grants **before the
code deploys**. The existing staff kitchens list and kitchen page read `design_staff_seen` and `contact_submissions.priced`,
so they answer 503 from deploy until `0026` and its grants are in place.

**After applying, cross-check (owner, by hand).** The application credential could insert an availability-log row and move
the head, and a planted newest version makes prices live with no audit row. Compare:
- every availability-log revision against a matching `catalogue-item-active-changed` audit row;
- every price-book version with `sequence_number > 1` against a matching `price-published` audit row whose
  `detail.sequenceNumber` is the same.
A log revision or version with no matching audit row is the sign of a write that bypassed the application.

**Seeding.** Run `seed-price-book <environment> <owner-account-id>` **only after wave P3** has landed (the seed converts the
sample book to its final form). It refuses when any version already exists. It never prints a secret.

**Wave S5, `0028_create_design_price_notices` (added 2026-11-04; as written in the migration's header at branch
`m10/s5`; re-check against the merged file). Unapplied anywhere.** Applying it, to any database, is asked of the owner
first, every time: the owner's approval of `0023`–`0027` on 2026-11-04 does not cover it.

```sql
GRANT SELECT ON TABLE public.design_price_notices TO app_designs;
GRANT INSERT (design_id, acknowledged_version_id, acknowledged_availability_revision) ON TABLE public.design_price_notices TO app_designs;
GRANT UPDATE (acknowledged_version_id, acknowledged_availability_revision, acknowledged_at) ON TABLE public.design_price_notices TO app_designs;
```

Three lines. **None** of `DELETE`, `TRUNCATE`, `ALL`, `PUBLIC` or a grant option; no `INSERT` of `acknowledged_at` and no
`UPDATE` of `design_id`. Nothing is granted on `price_book_versions` or `catalogue_availability_head`: the store's
acknowledgement statement only reads them, under `0023`'s and `0025`'s `SELECT`. The ledger reads 1–27 before and 1–28
after. **Deploy order:** nothing reads this table until the price-notice routes ship, so apply `0028` and issue the three
grants **before those routes deploy**; until then they answer 503.

**After applying, cross-check (owner, by hand).** The application credential can write any pair for any design, so a
marker can hide a notice from a customer or show one to them; it changes no price. A marker whose `acknowledged_version_id`
is not an `id` in `price_book_versions`, or whose `acknowledged_availability_revision` is greater than the head's
`revision`, did not come from the application: an acknowledgement is refused for either, and a first open records the
server's own current pair.

**Wave S3, `0029_create_kitchen_defaults` (added 2026-11-04; as written in the migration's header at branch `m10/s3`;
re-check against the merged file). Unapplied anywhere.** Applying it, to any database, is asked of the owner first, every
time: no earlier approval, of `0023`–`0027` or of `0028`, covers it.

```sql
GRANT SELECT ON TABLE public.kitchen_defaults TO app_designs;
GRANT UPDATE (revision, defaults, saved_at, saved_by_account_id) ON TABLE public.kitchen_defaults TO app_designs;
```

Two lines. **None** of `INSERT`, `DELETE`, `TRUNCATE`, `ALL`, `PUBLIC` or a grant option, and no `UPDATE` of `singleton`.
`kitchen_defaults` is a seeded singleton (`0009`'s pattern): the migration inserts its one row at revision 0 with
`on conflict do nothing`, so the application never inserts. Nothing is granted on `designs` or on
`catalogue_availability_head` for this wave: the usage reader reads `designs` under the `SELECT` it already holds (it reads
`document`, `schema_version`, `id` and `deleted_by_client_at`, all inside that grant), and a defaults save moves the head
under `0025`'s `UPDATE (revision)`. The ledger reads 1–28 before and 1–29 after. **Deploy order:** apply `0029` and issue the
two grants **before the defaults routes or the dashboard's disable and delete judgements deploy**: until then they answer
503.

**The privilege test is the check.** Its arm for `public.kitchen_defaults` is written to be red with nothing granted and green
with exactly the two lines above, and its statement-planning arm plans the store's save and read and the reader's three
counts as the application role. Neither arm has run against any database in this wave (the worktree has no database); run
the test against the target before trusting the grants.

**After applying, cross-check (owner, by hand).** The application credential can write any defaults into the one row, so
whoever holds it can change what every new kitchen starts with; it changes no saved kitchen and no price. Every save moves
`revision` by exactly one, from 0, and writes one `kitchen-defaults-saved` row in `staff_audit_events` in the same
statement. So `kitchen_defaults.revision` must equal the number of `kitchen-defaults-saved` rows in `staff_audit_events`. A
revision that differs, higher or lower, means the row was written, or the audit rows were removed, by something other than the
application's save.

**Not in the nightly export.** A restore leaves new kitchens at the fixed fallbacks until the defaults are saved again.

## For `0030_create_design_thumbnails.sql` (M11 wave W4a, added 2026-11-13)

The steps above stand; the table is `design_thumbnails`, the version is **30**. It holds the picture on a kitchen's card:
one row per design, the revision the picture depicts, the image bytes and their type. Nothing in it is personal beyond what
the kitchen already is, and the application reads it for the owning account alone. The decision and its reasons: [ADR 0181](../decisions/0181-a-kitchen-card-thumbnail-is-captured-in-the-editor-after-a-save-stored-in-its-own-table-for-the-current-revision-and-served-privately-to-its-owner.md)
d3, d4 and d9 (accepted 2026-11-13). **Executed on preview and on production on 2026-11-14; the record is under "Recorded result, 2026-11-14" below** [it was
written in wave W4a by its developer as written, not run; the dated record supersedes that]. The **test** database is
different: the live persistence suite applies `0030` there itself, through each live file's `beforeAll`
(`runMigrations`), and no grant is needed there.
**Order of environments: preview first, then production**, every step on one database before the next. Applying it, to any
database, is asked of the owner first.

**This one is not like `0010` or `0029`: the order against the code breaks a route that exists today.** The client's delete
of a kitchen (`NeonAccountKitchenStore.markDeleted`) names `design_thumbnails` in the same statement that marks the
kitchen. **A push of a branch containing W4a is a preview deploy, and a merge to `main` is a production deploy** (Vercel's
Git integration, `.github/workflows/deploy.yml` header; preview deploys and local development share the preview database,
ADR 0054) [inference: the Vercel project settings were not checked]. So the migration and the grant are owed on preview
before the push and on production before the merge. Against a database without the table, or without the `DELETE` grant below, **every client delete of a kitchen
fails**, whatever W4b and W4c have shipped. The order is the migration, then the grants, then the privilege test as
`app_designs`, then the deploy of any code that contains W4a. Do not use `.github/workflows/deploy.yml` for this rollout: it
migrates and deploys in one run and has no grant step.

- **Step 1:** `pnpm --filter @lemnaria/persistence run migrate <environment>`, then
  `pnpm --filter @lemnaria/persistence run migrate:status <environment>`. The ledger reads **30** (1 to 29 before). For
  preview, pass `PREVIEW_OWNER_DATABASE_URL` as `MIGRATION_DATABASE_URL` for that one invocation, with the label `preview`
  ([environments-and-resources.md](../best-practices/environments-and-resources.md)).
- **Step 2, for `0030`:** `create table if not exists` passes over an older table of the same name, so confirm the table is
  the one `0030` describes. Read-only, in the database console, with the migration credential:

  ```sql
  -- Expect 5.
  select count(*) as columns
  from information_schema.columns
  where table_schema = 'public' and table_name = 'design_thumbnails';

  -- Expect c = 3, f = 1, p = 1. (PostgreSQL 18 also lists NOT NULL as 'n'; the filter leaves it out.)
  select contype, count(*) as constraints
  from pg_constraint
  where conrelid = 'public.design_thumbnails'::regclass and contype in ('c', 'f', 'p')
  group by contype order by contype;

  -- Expect one row: designs, c (on delete cascade).
  select confrelid::regclass::text as referenced, confdeltype
  from pg_constraint
  where conrelid = 'public.design_thumbnails'::regclass and contype = 'f';
  ```

  That is **5 columns and 5 constraints**: the primary key on `design_id`, the cascading reference to `designs (id)`
  (`design_thumbnails_design_id_fkey`), and the checks `design_thumbnails_revision_is_positive`,
  `design_thumbnails_image_size` and `design_thumbnails_image_type_is_known`. Any other answer means stop and report.
- **Before step 4, on each database, read `pg_default_acl`** with the query in the `0009` section. Any row that would reach
  `design_thumbnails` for `app_designs` or `PUBLIC` means stop and report, as in step 3.
- **Before step 4, on each database: the pre-grant probes.** Read-only, with the migration credential. **Expect `held =
  false` on every row before step 4**; a `true` there came through `PUBLIC`, a default privilege or a role membership, and
  is a stop-and-report:

  ```sql
  select 'select' as probe, has_table_privilege('app_designs', 'public.design_thumbnails', 'SELECT') as held
  union all select 'insert', has_table_privilege('app_designs', 'public.design_thumbnails', 'INSERT')
  union all select 'delete', has_table_privilege('app_designs', 'public.design_thumbnails', 'DELETE')
  union all select 'update revision', has_column_privilege('app_designs', 'public.design_thumbnails', 'revision', 'UPDATE')
  union all select 'update image', has_column_privilege('app_designs', 'public.design_thumbnails', 'image', 'UPDATE')
  union all select 'update image_type', has_column_privilege('app_designs', 'public.design_thumbnails', 'image_type', 'UPDATE')
  union all select 'update captured_at', has_column_privilege('app_designs', 'public.design_thumbnails', 'captured_at', 'UPDATE')
  union all select 'update design_id', has_column_privilege('app_designs', 'public.design_thumbnails', 'design_id', 'UPDATE')
  union all select 'truncate', has_table_privilege('app_designs', 'public.design_thumbnails', 'TRUNCATE')
  union all select 'references', has_table_privilege('app_designs', 'public.design_thumbnails', 'REFERENCES')
  union all select 'trigger', has_table_privilege('app_designs', 'public.design_thumbnails', 'TRIGGER');
  ```

  Run the same query again after step 4. The rows `select`, `insert`, `delete` and the four `update` rows other than
  `update design_id` then read true (the column `UPDATE` is granted by column), and `update design_id`, `truncate`,
  `references` and `trigger` must still read false; any other `true` is a stop-and-report.
- **Step 3:** with the table present and nothing granted, the privilege test's `public.design_thumbnails` tests are **red
  with nothing held**, not skipped. A skip, *"public.design_thumbnails does not exist yet on this database"*, means `0030`
  is not on the database reached.
- **Step 4: issue exactly these two statements, preview first:**

  ```sql
  GRANT SELECT, INSERT, DELETE ON TABLE public.design_thumbnails TO app_designs;
  GRANT UPDATE (revision, image, image_type, captured_at) ON TABLE public.design_thumbnails TO app_designs;
  ```

  `DELETE` is the grant the client's delete needs and the only one on this table that removes a row. Do not grant
  `TRUNCATE`, `REFERENCES`, `TRIGGER` or `ALL`, nor `UPDATE` of `design_id` (a picture can never be moved to another
  design). Do not add `WITH GRANT OPTION`. Grant nothing to `PUBLIC` and nothing on `ALL TABLES IN SCHEMA`. **Nothing on
  `designs` changes**: the write and the read use the `SELECT` and the table-level `UPDATE` (a row lock needs it) that
  `app_designs` already holds there.
- **Steps 5 to 7, as `app_designs` on each database.** Run the privilege test file with `DATABASE_URL` set to that
  environment's application-role URL, for that one invocation. Use the command in the `0009` section. Quote the run's own
  line `reached database "…" as role "…"` with the outcome, for preview and again for production. The tests named
  `public.design_thumbnails` must have **run, not skipped**:
  - *Holds exactly the grant:* table-level `DELETE`, `INSERT` and `SELECT` and no other table-level privilege; column
    `UPDATE` on exactly `captured_at`, `image`, `image_type` and `revision`; no `REFERENCES`; nothing with grant option;
    nothing through `PUBLIC`.
  - *The planning test.* **Positive:** `explain` of the store's own write statement (both credential arms) and read
    statement, and of the delete of one row, is planned without error. **Negative control:** `explain update
    public.design_thumbnails set design_id = design_id` is refused with SQLSTATE **`42501`**, which is what makes the
    grant's omission of `UPDATE (design_id)` checked and not assumed.
- **Step 8:** `designs` is unchanged. On production, read it with `has_table_privilege`, not by attempting a delete.

**After applying, cross-check (owner, by hand).** The application credential can write a picture to any claimed kitchen it
can name and delete any picture, so a planted or removed picture changes only what a card shows: no price, no design and no
request. A row whose `revision` is higher than its design's `revision` did not come from the application's write, which
stores only a design's current revision.

**Not in the nightly export.** Thumbnails are not in the export of `designs`, so a restore leaves every card on its placeholder
until the kitchen is saved again.

**The test database.** The live persistence suite applies `0030` to the test database on its next run, as it does every
migration. No grant is needed there. The privilege test needs the application role, which the test database does not hold,
so its passing arm for this table runs only where steps 5 to 7 are run.

**Recorded result, 2026-11-14 [coordinator-run, at the owner's instruction; relayed to the scribe, who ran nothing].**

- **Test database (`lemn-conf-v2-staging`):** `migrate:status` already level at 30; the live suite applied `0030` there.
- **Preview (`lemn-conf-v2-preview`):**
  - Step 1: `migrate:status` read "behind by 1 (0030)". `migrate preview` printed "applied 0030_create_design_thumbnails.sql
    against lemn-conf-v2-preview (29 already applied)". `migrate:status` then read "level".
  - Step 2: 5 columns; constraints c = 3, f = 1, p = 1; the foreign key references `designs` with `confdeltype` c.
  - `pg_default_acl`: only `cloud_admin` to `neon_superuser` rows (tables and sequences); nothing reaching `app_designs` or
    `PUBLIC`. Pre-grant probes: all false.
  - Step 4: exactly the two statements above were issued. Post-grant probes: select, insert, delete and the four column
    updates true; update `design_id`, truncate, references and trigger false.
  - Steps 5 to 7, as `app_designs`: `reached database "lemn-conf-v2-preview" as role "app_designs"`, 55 passed, 0 skipped,
    including "effectively holds select, insert and delete and update of four columns on design_thumbnails…".
- **Production (`lemn-conf-v2`):** identical. `migrate:status` behind by 1, `0030` applied ("29 already applied"), then
  level; same table shape, same default ACL, pre-grant probes all false, the same two grants, the same post-grant
  pattern. Privilege test: `reached database "lemn-conf-v2" as role "app_designs"`, 55 passed, 0 skipped.
- **Step 8:** nothing on `designs` changed; no statement touched it.

## For `0031_add_preset_sort_position.sql` (M13 wave W1a, added 2026-11-15)

The steps above stand; the table is `presets`, the version is **31**. It adds one column, `sort_position`: the place the
administrator gives a preset, which is the order Step 1 shows presets in. The decision and its reasons: [ADR 0186](../decisions/0186-the-administrator-orders-hides-edits-and-deletes-presets-from-the-staff-screen-and-step-1-follows-that-order.md)
decisions 1 to 3, and the plan, `docs/milestones/done/M13-staff-presets-screen.md`, section 3. This section was written by the
W1a developer **and has not been executed anywhere** [src: written from the migration and the privilege test; nothing was
run against a database]. **Order of environments: preview first, then production**, every step on one database before the
next. Applying it, to any database, is asked of the owner first.

**Superseded by this section:** the `0011` section above says the application never hides, shows or rewrites a preset
and that the privilege test proves `update … set status` is refused. From this grant on the application role may update
`status` and `sort_position` and nothing else; the `0011` section's own grant and its hand-run hide and show recipes stay
as they are, and the owner's console route keeps working.

**The order against the code matters, as for `0030`.** Step 1's listing orders by `sort_position`, so against a database
without the column **every Step 1 listing fails** (and falls open to composition, as for any preset read error), **and the
nightly presets export fails too**, because it selects `sort_position` (a failed export leaves fewer recovery points).
A push of
a branch containing W1a is a preview deploy and a merge to `main` is a production deploy [inference: the Vercel project
settings were not checked], so the migration and the grant are owed on preview before the push and on production before
the merge. The order is the migration, then the grant, then the privilege test as `app_designs`, then the deploy of any code
that contains W1a. **Do not use `.github/workflows/deploy.yml` for this rollout**: it migrates and deploys in one run and
has no grant step. **The grant is an owner-run runbook statement and never an executable line of a migration file**: the
unattended screen refuses a `GRANT`, and `0031` carries none.

- **Step 1:** `pnpm --filter @lemnaria/persistence run migrate <environment>`, then
  `pnpm --filter @lemnaria/persistence run migrate:status <environment>`. The ledger reads **31** (1 to 30 before). For
  preview, pass `PREVIEW_OWNER_DATABASE_URL` as `MIGRATION_DATABASE_URL` for that one invocation, with the label `preview`
  ([environments-and-resources.md](../best-practices/environments-and-resources.md)).
- **Step 2, for `0031`:** `add column if not exists` passes over a column of the same name, so confirm the column is the
  one `0031` describes. Read-only, in the database console, with the migration credential:

  ```sql
  -- Expect 14 (the 13 of 0011, and sort_position).
  select count(*) as columns
  from information_schema.columns
  where table_schema = 'public' and table_name = 'presets';

  -- Expect c = 15, p = 1. (PostgreSQL 18 also lists NOT NULL as 'n'; the filter leaves it out.)
  select contype, count(*) as constraints
  from pg_constraint
  where conrelid = 'public.presets'::regclass and contype in ('c', 'p')
  group by contype order by contype;

  -- Expect one row: presets_sort_position_is_positive.
  select conname
  from pg_constraint
  where conrelid = 'public.presets'::regclass and conname = 'presets_sort_position_is_positive';

  -- Expect one row: a unique index, where sort_position IS NOT NULL.
  select indexdef
  from pg_indexes
  where schemaname = 'public' and tablename = 'presets' and indexname = 'presets_sort_position_unique';

  -- Expect 0 before the administrator has placed a preset: nothing is backfilled.
  select count(*) as placed from presets where sort_position is not null;
  ```

  That is **14 columns and 16 constraints**: the 15 of `0011` and `presets_sort_position_is_positive`. Any other answer
  means stop and report.
- **Before step 4, on each database, read `pg_default_acl`** with the query in the `0009` section. Any row that would reach
  `presets` for `app_designs` or `PUBLIC` means stop and report, as in step 3.
- **Before step 4, on each database: the pre-grant probes.** Read-only, with the migration credential. **Expect `held =
  false` on every row before step 4**; a `true` there came through `PUBLIC`, a default privilege or a role membership, and
  is a stop-and-report:

  ```sql
  select 'update status' as probe, has_column_privilege('app_designs', 'public.presets', 'status', 'UPDATE') as held
  union all select 'update sort_position', has_column_privilege('app_designs', 'public.presets', 'sort_position', 'UPDATE')
  union all select 'update id', has_column_privilege('app_designs', 'public.presets', 'id', 'UPDATE')
  union all select 'update created_at', has_column_privilege('app_designs', 'public.presets', 'created_at', 'UPDATE')
  union all select 'update shape', has_column_privilege('app_designs', 'public.presets', 'shape', 'UPDATE')
  union all select 'update wall_a_mm', has_column_privilege('app_designs', 'public.presets', 'wall_a_mm', 'UPDATE')
  union all select 'update wall_b_mm', has_column_privilege('app_designs', 'public.presets', 'wall_b_mm', 'UPDATE')
  union all select 'update wall_c_mm', has_column_privilege('app_designs', 'public.presets', 'wall_c_mm', 'UPDATE')
  union all select 'update height_mm', has_column_privilege('app_designs', 'public.presets', 'height_mm', 'UPDATE')
  union all select 'insert sort_position', has_column_privilege('app_designs', 'public.presets', 'sort_position', 'INSERT')
  union all select 'insert status', has_column_privilege('app_designs', 'public.presets', 'status', 'INSERT')
  union all select 'delete', has_table_privilege('app_designs', 'public.presets', 'DELETE')
  union all select 'truncate', has_table_privilege('app_designs', 'public.presets', 'TRUNCATE');
  ```

  Run the same query again after step 4. Exactly `update status` and `update sort_position` then read true, and every
  other row must still read false; any other `true` is a stop-and-report. *(Superseded for the `delete` row on 2026-11-16:
  it reads true once the grant in "Granting DELETE on presets (M13 W6a; no migration)" is issued.)*

  **Then the column-level `PUBLIC` check**, which `has_column_privilege` above would also show but which names the
  cause. Read-only, with the migration credential. **Expect no rows**, before and after step 4; a row is a column
  granted to `PUBLIC` and is a stop-and-report:

  ```sql
  select a.attname as column_granted_to_public
  from pg_attribute a
  cross join lateral aclexplode(a.attacl) as entry
  where a.attrelid = 'public.presets'::regclass and a.attnum > 0 and not a.attisdropped and entry.grantee = 0;
  ```
- **Step 3:** with the column present and the grant not yet issued, the privilege test's `public.presets` arms are **red**,
  not skipped: the first test fails on the exact column `UPDATE` set (expected `sort_position` and `status`, held none),
  and the test *may update status and sort_position on public.presets and no other column* fails on the same set. A skip,
  *"public.presets.sort_position does not exist yet on this database (migration 0031)"*, means `0031` is not on the
  database reached.
- **Step 4: issue exactly this one statement, preview first, as the owner (migration) role of that environment** (its
  connection value supplied for that one invocation and never printed or written into a file):

  ```sql
  GRANT UPDATE (status, sort_position) ON TABLE public.presets TO app_designs;
  ```

  Never grant `UPDATE` of `id`, `created_at`, `shape`, `wall_a_mm`, `wall_b_mm`, `wall_c_mm` or `height_mm` (a preset is
  defined by its room and by when it was made), and never `INSERT (status)` or `INSERT (sort_position)` (a preset is born
  published and unplaced, so a leaked credential cannot insert a row already hidden or already first). Do not grant
  `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER` or `ALL`. Do not add `WITH GRANT OPTION`. Grant nothing to `PUBLIC` and
  nothing on `ALL TABLES IN SCHEMA`. `0011`'s grant, `SELECT` and `INSERT` on eleven named columns, is unchanged.
  *(Superseded for `DELETE` on 2026-11-16: see "Granting DELETE on presets (M13 W6a; no migration)" below.)*
- **Steps 5 to 7, as `app_designs` on each database.** Run the privilege test file with `DATABASE_URL` set to that
  environment's application-role URL, for that one invocation. Use the command in the `0009` section. Quote the run's own
  line `reached database "…" as role "…"` with the outcome, for preview and again for production. The two
  `public.presets` tests of `0011` and the test named *may update status and sort_position on public.presets and no other
  column* must have **run, not skipped**:
  - *Holds exactly the grant:* table-level `SELECT` and nothing else; column `INSERT` on the eleven columns of `0011`'s
    step 4; column `UPDATE` on exactly `sort_position` and `status`; no `REFERENCES`; nothing with grant option; nothing
    through `PUBLIC`.
  - *The `0031` arm.* **Positive:** `explain update public.presets set status = status` and `set sort_position =
    sort_position` are planned without error. **Negative controls**, each refused with SQLSTATE **`42501`**: `explain
    update` of `id`, `created_at`, `shape`, `wall_a_mm`, `wall_b_mm`, `wall_c_mm` and `height_mm`; `explain insert` naming
    `status`, and naming `sort_position`; `explain delete` *(superseded 2026-11-16: it moved to the two-state arm of
    "Granting DELETE on presets (M13 W6a; no migration)" below)*. They replace the `0011` section's old negative control,
    `explain update public.presets set status = 'hidden'` refused, which stopped being true when the owner's hiding became
    the staff screen's. `TRUNCATE` is shown absent from the catalog (the table-level privileges are exactly `SELECT`), and
    no statement that would empty the table is ever sent.
  - *The planning test.* **Positive:** `explain` of the repository's record statement, and of the listing statement (which
    names `sort_position`, and so is planned only where the column exists).
  - *The staff preset store's six planned arms.* **Positive**, each `can have the staff preset store's <name> planned, once
    0031 is applied`, and each must have **run and passed, not skipped**: `list of live presets`, `image of a live
    preset`, `lock on every live preset`, `visibility change with its audit row`, `first pass of a move with its audit
    row`, `second pass of a move`. They plan the store's own statements as the application role, so a grant a statement
    needs (`UPDATE (status, sort_position)` for the two updates and for `select ... for update`; `INSERT` on the six audit
    columns) and the role lacks fails its own arm.
- **Step 8:** `designs` is unchanged. On production, read it with `has_table_privilege`, not by attempting a delete.

**What `0031` does not bound, and what the renumber must therefore do.** The migration is frozen (it is applied to the
test database, and its checksum covers its comments), so these are recorded here, not fixed there:
- The check admits **any positive integer**, up to the column's maximum, not only 1 to 250. A position written by hand
  or restored from an export can be anything.
- The migration's header describes the two-pass renumber with a fixed offset of 1000. The staff store's renumber (M13
  W1b) **scopes both passes to the move's own id list** and takes no offset: the first pass sets the listed rows'
  `sort_position` to null (the index ignores null; the check admits it) and the second writes 1..n, so a stray position
  anywhere, up to the column's maximum, is healed by the next move. The index covers every row, so a row outside the
  list holding a position at most n would still make the second pass raise 23505. **Corrected 2026-11-16 (M13 W6a, owner
  ruling O-11 (b)):** an earlier version of this note said such a row could be "a deleted one". It cannot: a deleted preset
  is **removed** (there is no `deleted_at`), and the delete batch clears and renumbers every remaining row in the same
  transaction, so no row of a delete is left behind holding a position. The two-pass renumber is unchanged, and a stray
  position the owner or a restore leaves is still healed by the next move or delete.

**Placing a preset by hand is not a step.** `sort_position` is written by the staff presets screen (M13). Until it ships
nothing writes it, every preset reads as unplaced, and Step 1 shows the order it always did, newest first.

**The nightly presets export carries the column** (`design-db-restore.md`, *Restoring the `presets` table*). A restore of an
export taken before `0031` reads `sort_position` as null. A restored position that another live preset now holds is refused
by the unique index, so that row is skipped and counted; the restore section says how to put it back unplaced.

**The test database.** The live persistence suite applies `0031` to the test database on its next run, as it does every
migration. No grant is needed there. The privilege test needs the application role, which the test database does not hold,
so its passing arms for this column run only where steps 5 to 7 are run.

## For `0032_add_preset_content_revision.sql` (M13 wave W5a, added 2026-11-15)

The steps above stand; the table is `presets`, the version is **32**. It adds two columns: `content_revision`, the whole
number an update must still hold (it starts at 1 and moves up by one with each content update, so two administrators cannot
silently overwrite each other), and `finish`, the colour the preset's generated name carries (`jsonb`, null for no finish),
which lets the staff list render the same name as Step 1 without reading the document. The decision and its reasons:
[ADR 0186](../decisions/0186-the-administrator-orders-hides-edits-and-deletes-presets-from-the-staff-screen-and-step-1-follows-that-order.md)
decisions 2 and 7, and the plan, `docs/milestones/done/M13-staff-presets-screen.md`, section 3 and owner ruling F5-1. This
section was written by the W5a developer **and has not been executed anywhere** [src: written from the migration and the
privilege test; nothing was run against a database]. **Order of environments: preview first, then production**, every step
on one database before the next. Applying it, to any database, is asked of the owner first.

**Superseded by this section:** the `0031` section above says the application role may update `status` and `sort_position`
and nothing else. From this grant on it may update nine columns: those two and the seven content columns below. `0011`'s
`INSERT` on eleven named columns gains one, `finish`. The privilege test's exact `UPDATE` set and `INSERT` set read the
catalog, so they are three states (before `0031`, after `0031`, after `0032`) and only the matching one is green on a
database.

**The order against the code matters, as for `0031`.** Five places in the code name the columns: the store's content
replacement (`replaceContent`, W5a; it has no caller in the application until the update route of W5e), and, from W5b,
the preset save (writes `finish`), the public listing and single-preset read (select `content_revision`), the staff list
(selects `finish`) and the nightly presets export (selects both). Once the code of W5b and W5e runs against a database
without the columns, preset edits, preset saves and the listings fail; the code of W5a alone
adds no caller that does [src: no `replaceContent` in `apps/web/src`]. The order below is nonetheless kept for the push of
W5a, as a precaution and the owner's call. A push of a branch is a preview deploy and a merge to `main` is a production
deploy [inference: the Vercel project settings were not checked], so the migration and the grants are owed on preview
before the push and on production before the merge. The order is the migration, then the grant, then the privilege test as
`app_designs`, then the deploy of any code that contains W5a. **Do not use `.github/workflows/deploy.yml` for this rollout**: it migrates and deploys in one run and has
no grant step. **The grants are owner-run runbook statements and never executable lines of a migration file**: the
unattended screen refuses a `GRANT`, and `0032` carries none.

- **Step 1:** `pnpm --filter @lemnaria/persistence run migrate <environment>`, then
  `pnpm --filter @lemnaria/persistence run migrate:status <environment>`. The ledger reads **32** (1 to 31 before). For
  preview, pass `PREVIEW_OWNER_DATABASE_URL` as `MIGRATION_DATABASE_URL` for that one invocation, with the label `preview`
  ([environments-and-resources.md](../best-practices/environments-and-resources.md)).
- **Step 2, for `0032`:** `add column if not exists` passes over a column of the same name, so confirm the columns are the
  ones `0032` describes. Read-only, in the database console, with the migration credential:

  ```sql
  -- Expect 16 (the 14 of 0031, content_revision and finish).
  select count(*) as columns
  from information_schema.columns
  where table_schema = 'public' and table_name = 'presets';

  -- Expect content_revision: integer, NO, default 1; finish: jsonb, YES, no default.
  select column_name, data_type, is_nullable, column_default
  from information_schema.columns
  where table_schema = 'public' and table_name = 'presets' and column_name in ('content_revision', 'finish')
  order by column_name;

  -- Expect c = 17, p = 1. (PostgreSQL 18 also lists NOT NULL as 'n'; the filter leaves it out.)
  select contype, count(*) as constraints
  from pg_constraint
  where conrelid = 'public.presets'::regclass and contype in ('c', 'p')
  group by contype order by contype;

  -- Expect two rows: presets_content_revision_is_positive and presets_finish_is_a_small_object.
  select conname
  from pg_constraint
  where conrelid = 'public.presets'::regclass
    and conname in ('presets_content_revision_is_positive', 'presets_finish_is_a_small_object')
  order by conname;

  -- Expect revisions = total and no_finish = total: every existing preset reads revision 1, and nothing is backfilled.
  select count(*) as total,
    count(*) filter (where content_revision = 1) as revisions,
    count(*) filter (where finish is null) as no_finish
  from presets;
  ```

  That is **16 columns and 18 constraints**: the 16 of `0031` and the two checks of `0032`. Any other answer means stop and
  report. [inference: the counts are derived from the migration files by adding; no database was read.]
- **Before step 4, on each database, read `pg_default_acl`** with the query in the `0009` section. Any row that would reach
  `presets` for `app_designs` or `PUBLIC` means stop and report, as in step 3.
- **Before step 4, on each database: the pre-grant probes.** Read-only, with the migration credential. **Expect `held =
  false` on every row before step 4**; a `true` there came through `PUBLIC`, a default privilege or a role membership, and
  is a stop-and-report. (`update status` and `update sort_position` read true once `0031`'s grant is in, and are not
  probed here.)

  ```sql
  select 'update design_document' as probe, has_column_privilege('app_designs', 'public.presets', 'design_document', 'UPDATE') as held
  union all select 'update schema_version', has_column_privilege('app_designs', 'public.presets', 'schema_version', 'UPDATE')
  union all select 'update typed_name', has_column_privilege('app_designs', 'public.presets', 'typed_name', 'UPDATE')
  union all select 'update thumbnail', has_column_privilege('app_designs', 'public.presets', 'thumbnail', 'UPDATE')
  union all select 'update thumbnail_type', has_column_privilege('app_designs', 'public.presets', 'thumbnail_type', 'UPDATE')
  union all select 'update content_revision', has_column_privilege('app_designs', 'public.presets', 'content_revision', 'UPDATE')
  union all select 'update finish', has_column_privilege('app_designs', 'public.presets', 'finish', 'UPDATE')
  union all select 'insert finish', has_column_privilege('app_designs', 'public.presets', 'finish', 'INSERT')
  union all select 'insert content_revision', has_column_privilege('app_designs', 'public.presets', 'content_revision', 'INSERT')
  union all select 'update id', has_column_privilege('app_designs', 'public.presets', 'id', 'UPDATE')
  union all select 'update created_at', has_column_privilege('app_designs', 'public.presets', 'created_at', 'UPDATE')
  union all select 'update shape', has_column_privilege('app_designs', 'public.presets', 'shape', 'UPDATE')
  union all select 'update wall_a_mm', has_column_privilege('app_designs', 'public.presets', 'wall_a_mm', 'UPDATE')
  union all select 'update wall_b_mm', has_column_privilege('app_designs', 'public.presets', 'wall_b_mm', 'UPDATE')
  union all select 'update wall_c_mm', has_column_privilege('app_designs', 'public.presets', 'wall_c_mm', 'UPDATE')
  union all select 'update height_mm', has_column_privilege('app_designs', 'public.presets', 'height_mm', 'UPDATE')
  union all select 'delete', has_table_privilege('app_designs', 'public.presets', 'DELETE')
  union all select 'truncate', has_table_privilege('app_designs', 'public.presets', 'TRUNCATE');
  ```

  Run the same query again after step 4. Exactly the seven `update` rows of the content columns and `insert finish` then
  read true, and every other row must still read false; any other `true` (above all `insert content_revision` and any
  room column, `id` or `created_at`) is a stop-and-report. Then run `0031`'s column-level `PUBLIC` check again: **expect no
  rows**, before and after step 4. *(Superseded for the `delete` row on 2026-11-16: it reads true once the grant in
  "Granting DELETE on presets (M13 W6a; no migration)" is issued.)*
- **Step 3:** with the columns present and the grants not yet issued, the privilege test's `public.presets` arms are
  **red**, not skipped: the first test fails on the exact column `UPDATE` set (expected the nine columns, held the two of
  `0031`) and on the exact `INSERT` set (expected twelve, held eleven), and the arms named in step 5 below fail on their
  own columns. A skip, *"public.presets.content_revision does not exist yet on this database (migration 0032)"*, means
  `0032` is not on the database reached.
- **Step 4: issue exactly these two statements, preview first, as the owner (migration) role of that environment** (its
  connection value supplied for that one invocation and never printed or written into a file):

  ```sql
  GRANT UPDATE (design_document, schema_version, typed_name, thumbnail, thumbnail_type, content_revision, finish) ON TABLE public.presets TO app_designs;
  GRANT INSERT (finish) ON TABLE public.presets TO app_designs;
  ```

  Never grant `UPDATE` of `id`, `created_at`, `shape`, `wall_a_mm`, `wall_b_mm`, `wall_c_mm` or `height_mm` (a preset is
  defined by its room, owner ruling O-10: the update's `WHERE` names the room, and a room that differs changes no row), and
  never `INSERT (content_revision)` (a preset is born at revision 1, so a leaked credential cannot insert a row whose
  revision no editor holds). Do not grant `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER` or `ALL`. Do not add `WITH GRANT
  OPTION`. Grant nothing to `PUBLIC` and nothing on `ALL TABLES IN SCHEMA`. `0011`'s grant (`SELECT` and `INSERT` on eleven
  named columns) and `0031`'s (`UPDATE (status, sort_position)`) are unchanged. *(Superseded for `DELETE` on 2026-11-16:
  see "Granting DELETE on presets (M13 W6a; no migration)" below.)*
- **Steps 5 to 7, as `app_designs` on each database.** Run the privilege test file with `DATABASE_URL` set to that
  environment's application-role URL, for that one invocation. Use the command in the `0009` section. Quote the run's own
  line `reached database "…" as role "…"` with the outcome, for preview and again for production. These tests must have
  **run and passed, not skipped**:
  - *Holds exactly the grant* (the first `public.presets` test): table-level `SELECT` and nothing else; every column
    readable; column `INSERT` on the eleven columns of `0011` and `finish`; column `UPDATE` on exactly `content_revision`,
    `design_document`, `finish`, `schema_version`, `sort_position`, `status`, `thumbnail`, `thumbnail_type` and `typed_name`;
    no `REFERENCES`; nothing with grant option; nothing through `PUBLIC`.
  - *The `0032` arm*, named *may update the content columns and the revision on public.presets and no other column, and may
    insert finish but not content_revision, once 0032 is applied*. **Positive:** `explain update public.presets set <column>
    = <column>` for each of the seven columns, and `explain insert into public.presets (id, finish) values (…, null)`, are
    planned without error. **Negative controls**, each refused with SQLSTATE **`42501`**: `explain update` of `id`,
    `created_at`, `shape`, `wall_a_mm`, `wall_b_mm`, `wall_c_mm` and `height_mm`; `explain insert` naming `content_revision`;
    `explain delete` *(superseded 2026-11-16: it moved to the two-state arm of "Granting DELETE on presets (M13 W6a; no
    migration)" below)*. It skips only while a `0032` column is absent, so it is red on a database that has `0032` but not
    the grants.
  - *The staff preset store's seventh planned arm.* **Positive**, named *can have the staff preset store's content
    replacement with its audit row planned, once 0032 is applied*: it plans the store's own update statement as the
    application role, so a grant the statement needs (`UPDATE` of the seven columns, `INSERT` on the six audit columns) and
    the role lacks fails it.
  - *The `0031` arms* (`may update status and sort_position on public.presets and no other column…` and the six planned
    arms of the store) are unchanged and still must pass: they assert only that those two columns are updatable and that
    the room columns, `id`, `created_at`, `delete` and an insert of `status` or `sort_position` are refused. *(Superseded
    for `delete` on 2026-11-16: see "Granting DELETE on presets (M13 W6a; no migration)" below.)*
- **Step 8:** `designs` is unchanged. On production, read it with `has_table_privilege`, not by attempting a delete.

**What `0032` does not bound.**
- `content_revision` has no upper bound: the check admits any positive integer. The store refuses an expected revision above
  2,147,483,646 before any statement, so the `+ 1` of an update cannot overflow the column.
- `finish` is bounded in **size and shape, not in meaning**: null, or one object of at most 202 characters with no nested
  object (`presets_finish_is_a_small_object`). Whether it is a `Finish` of the domain is the application's reading, on write
  (`FinishSchema`) and again on read. A credential holding `INSERT (finish)` or `UPDATE (finish)` can therefore write a
  small object that is no finish; the reader refuses it, and the preset's name then carries no finish. The stored finish
  is frozen at save: if a later build changes a material's default finish, the staff card and Step 1 disagree until the
  next edit.
- A leaked application credential holding this grant can also rewrite curated presets in place; write a document whose room
  disagrees with the room columns (only the application's `WHERE` enforces the agreement); and set `content_revision` to
  2,147,483,647, after which every edit of that preset is refused until a console fix (ADR 0186 d2, dated note of
  2026-11-15).
- **Nothing is backfilled.** Every preset written before this migration reads revision 1 and no finish, and its generated
  name shows without the finish until its next save or edit (owner ruling F5-1).

**The nightly presets export** carries `content_revision` and `finish` from M13 wave W5b, and the restore recipe in
`design-db-restore.md` writes them back; an export taken before reads revision 1 and no finish when restored.

**Release order, from W5b (added 2026-11-15).** Of the five places in the code that name the columns of `0032` (above),
W5b adds four, so **`0032` and both of its grants (`UPDATE` of the seven content columns, `INSERT (finish)`) must be on a
database before the build that contains W5b runs against it**: the public listing and the single-preset read select `content_revision` (a database
without it answers every Step 1 listing with an error, and Step 1 goes on without presets); the preset save inserts
`finish` (without the column it fails, and without `INSERT (finish)` it is refused with 42501); the staff list selects
`finish`; and the nightly export selects both columns (without them the cron fails and the newest recovery point stops
advancing). Preview before the push, production before the merge, as for the rest of this section.

**The test database.** The live persistence suite applies `0032` to the test database on its next run, as it does every
migration. No grant is needed there. The privilege test needs the application role, which the test database does not hold,
so its passing arms for these columns run only where steps 5 to 7 are run.

## For `0033_create_preset_working_copies.sql` (M13 wave W5c, added 2026-11-15)

The steps at the top stand; the table is `preset_working_copies`, the version is **33**. It records, for a working copy the
server mints so an administrator can edit a preset in 3D, which preset the copy was made from: one row per design, written
once. The decision and its reasons: [ADR 0186](../decisions/0186-the-administrator-orders-hides-edits-and-deletes-presets-from-the-staff-screen-and-step-1-follows-that-order.md)
decisions 2 and 7, and the plan, `docs/milestones/done/M13-staff-presets-screen.md`, section 3 and wave W5c. This section was
written by the W5c developer **and has not been executed anywhere** [src: written from the migration and the privilege test;
nothing was run against a database]. **Order of environments: preview first, then production**, every step on one database
before the next. Applying it, to any database, is asked of the owner first.

**The order against the code matters.** The store's `bindWorkingCopy` and `bindingOf` name the table and its grant. W5c adds
no caller of either in the application [src: no `bindWorkingCopy` or `bindingOf` in `apps/web/src` at W5c], so the code of
W5c alone fails nothing; the working-copy route (W5d) and the update decision (W5e) are the callers, and against a database
without the table or the grant they answer 503 (`bindingOf` fails closed: `unavailable`, never "no binding"). The order below is
nonetheless kept for the push of W5c, as a precaution and the owner's call. A push of a branch is a preview deploy and a merge
to `main` is a production deploy [inference: the Vercel project settings were not checked], so the migration and the grant are
owed on preview before the push and on production before the merge. The order is the migration, then the grant, then the
privilege test as `app_designs`, then the deploy of any code that contains W5c. **Do not use
`.github/workflows/deploy.yml` for this rollout**: it migrates and deploys in one run and has no grant step. **The grant is an
owner-run runbook statement and never an executable line of a migration file**: the unattended screen refuses a `GRANT`, and
`0033` carries none.

- **Step 1:** `pnpm --filter @lemnaria/persistence run migrate <environment>`, then
  `pnpm --filter @lemnaria/persistence run migrate:status <environment>`. The ledger reads **33** (1 to 32 before). For
  preview, pass `PREVIEW_OWNER_DATABASE_URL` as `MIGRATION_DATABASE_URL` for that one invocation, with the label `preview`
  ([environments-and-resources.md](../best-practices/environments-and-resources.md)).
- **Step 2, for `0033`:** `create table if not exists` passes over a table of the same name, so confirm it is the one `0033`
  describes. Read-only, in the database console, with the migration credential:

  ```sql
  -- Expect 4 rows: design_id text NO, preset_id text NO, created_by_account_id text NO, created_at timestamp with time zone NO (default now()).
  select column_name, data_type, is_nullable, column_default
  from information_schema.columns
  where table_schema = 'public' and table_name = 'preset_working_copies'
  order by ordinal_position;

  -- Expect c = 3, p = 1. (PostgreSQL 18 also lists NOT NULL as 'n'; the filter leaves it out.)
  select contype, count(*) as constraints
  from pg_constraint
  where conrelid = 'public.preset_working_copies'::regclass and contype in ('c', 'p')
  group by contype order by contype;

  -- Expect exactly three rows, all contype 'c': preset_working_copies_created_by_account_id_shape,
  -- preset_working_copies_design_id_shape and preset_working_copies_preset_id_shape. No row of type 'f': there is no foreign key.
  select conname, contype
  from pg_constraint
  where conrelid = 'public.preset_working_copies'::regclass and contype in ('c', 'f')
  order by conname;

  -- Expect 0 rows, on a database that has not had the working-copy route yet.
  select count(*) as bindings from public.preset_working_copies;
  ```

  That is **4 columns and 4 constraints** (the primary key and one shape check per id). Any other answer means stop and
  report. [inference: the counts are derived from the migration file by adding; no database was read.]
- **Before step 4, on each database, read `pg_default_acl`** with the query in the `0009` section. Any row that would reach
  `preset_working_copies` for `app_designs` or `PUBLIC` means stop and report, as in step 3.
- **Before step 4, on each database: the pre-grant probes.** Read-only, with the migration credential. **Expect `held =
  false` on every row before step 4**; a `true` there came through `PUBLIC`, a default privilege or a role membership, and is
  a stop-and-report.

  ```sql
  select 'select' as probe, has_table_privilege('app_designs', 'public.preset_working_copies', 'SELECT') as held
  union all select 'insert design_id', has_column_privilege('app_designs', 'public.preset_working_copies', 'design_id', 'INSERT')
  union all select 'insert preset_id', has_column_privilege('app_designs', 'public.preset_working_copies', 'preset_id', 'INSERT')
  union all select 'insert created_by_account_id', has_column_privilege('app_designs', 'public.preset_working_copies', 'created_by_account_id', 'INSERT')
  union all select 'insert created_at', has_column_privilege('app_designs', 'public.preset_working_copies', 'created_at', 'INSERT')
  union all select 'update preset_id', has_column_privilege('app_designs', 'public.preset_working_copies', 'preset_id', 'UPDATE')
  union all select 'delete', has_table_privilege('app_designs', 'public.preset_working_copies', 'DELETE')
  union all select 'truncate', has_table_privilege('app_designs', 'public.preset_working_copies', 'TRUNCATE')
  union all select 'references', has_table_privilege('app_designs', 'public.preset_working_copies', 'REFERENCES')
  union all select 'trigger', has_table_privilege('app_designs', 'public.preset_working_copies', 'TRIGGER');
  ```

  Run the same query again after step 4. Exactly `select` and the three `insert` rows of `design_id`, `preset_id` and
  `created_by_account_id` then read true, and every other row must still read false; any other `true` (above all `insert
  created_at`, `update preset_id`, `delete`, `references` and `trigger`) is a stop-and-report. Then run `0031`'s column-level `PUBLIC` check with
  `public.preset_working_copies` in place of `public.presets`: **expect no rows**, before and after step 4.
- **Step 3:** with the table present and the grant not yet issued, the privilege test's `public.preset_working_copies` arms
  are **red**, not skipped: `SELECT` is not held, so the first of them fails on the table's privileges, and the arms named in
  step 5 below fail on their own. A skip, *"public.preset_working_copies does not exist yet on this database"*, means `0033`
  is not on the database reached.
- **Step 4: issue exactly this statement, preview first, as the owner (migration) role of that environment** (its connection
  value supplied for that one invocation and never printed or written into a file):

  ```sql
  GRANT SELECT, INSERT (design_id, preset_id, created_by_account_id) ON TABLE public.preset_working_copies TO app_designs;
  ```

  Never grant `INSERT (created_at)` (the table stamps it, so a leaked credential cannot backdate a binding), `UPDATE` (a
  binding is never moved to another preset), `DELETE` or `TRUNCATE`, `REFERENCES`, `TRIGGER` or `ALL`. Do not add `WITH GRANT
  OPTION`. Grant nothing to `PUBLIC` and nothing on `ALL TABLES IN SCHEMA`.
- **Steps 5 to 7, as `app_designs` on each database.** Run the privilege test file with `DATABASE_URL` set to that
  environment's application-role URL, for that one invocation. Use the command in the `0009` section. Quote the run's own line
  `reached database "…" as role "…"` with the outcome, for preview and again for production. These tests must have **run and
  passed, not skipped**:
  - *The first arm of the staff table loop*, named *the staff table public.preset_working_copies effectively holds select,
    insert and update on exactly its named columns, nothing through PUBLIC and no grant option, once it exists*: table-level
    `SELECT` and nothing else; every column readable; column `INSERT` on exactly the three columns; no column `UPDATE`; no
    `REFERENCES`; nothing with grant option; nothing through `PUBLIC` on the table.
  - *Its second arm*, named *the staff table public.preset_working_copies can have the store's write planned, and cannot have a
    delete, an insert or an update the grant leaves out planned, once it exists*. **Positive:** `explain insert … on conflict
    (design_id) do nothing` naming the three columns is planned. **Negative controls**, each refused with SQLSTATE
    **`42501`**: `explain delete`, `explain insert` of `created_at`, and `explain update` of `preset_id`.
  - *The dedicated arm*, named *holds exactly select and insert of design_id, preset_id and created_by_account_id on
    public.preset_working_copies, and no update, delete, truncate, column privilege to PUBLIC or grant option, once 0033 is
    applied*. It adds what the loop cannot see: **no column on which `PUBLIC` holds a privilege of its own** (the column's
    ACL, not the table's), and the three refusals again.
  - *The store arm*, named *can have the staff preset store's working-copy binding and its read planned, once 0033 is applied*:
    it plans the store's own two statements as the application role, so a grant a statement needs (`INSERT` on the three
    columns, `SELECT` on the table, the session and account columns the actor is read from) and the role lacks fails it.
- **Step 8:** `designs` and `presets` are unchanged. On production, read them with `has_table_privilege`, not by attempting a
  delete.

**What `0033` does not bound.**
- **Rows accumulate.** A working copy has no account and no client deletes it (ADR 0186, residual N7), and the application
  role holds no `DELETE` here. The working-copy route's rate bucket bounds how fast they are written. **Retention is a later
  owner call:** the trigger named for it is 1,000 bindings or the designs retention job, whichever comes first. Removing
  rows needs an owner console job or a runbook-only `DELETE` grant, written and approved when that call is made; until
  then nothing removes a row but the owner in the console.
- **The attribution is the statement's, not the table's.** `created_by_account_id` is in the `INSERT` grant, so a leaked
  application credential can bind **any** design id to **any** live preset under **any** account id. The store takes the
  account from the live session in SQL and its input has no account member; the table cannot enforce that. A binding
  alone makes nothing writable: the update route also requires the design's write token, `preset.manage` on a confirmed
  address, and a room equal to the preset's (ADR 0186 decision 7).
- **The store does not check the design.** `bindWorkingCopy` binds the design id it is given. The route (W5d) must pass only the
  design it has just minted; a binding of a design that does not exist is inert (no one holds its write token).
- **A binding outlives its preset and its design.** There is no foreign key (`0015`'s precedent). `bindingOf` joins `presets`
  and answers none for a deleted preset; a deleted design leaves an inert row.
- **Nothing is backfilled.** The table starts empty, and a kitchen started from a preset in Step 1 is never bound, so it
  always offers "Salvează ca preset".

**The nightly presets export** does not carry this table [src: `preset-row-source.ts` reads `from presets` alone]: it is not
preset content. A restore of the presets export does not touch `preset_working_copies`, so a preset restored under its old
id (after a hard delete, say) is joined again by its earlier working copies, which return to update mode, still gated by
`preset.manage`, the revision and the room.

**The test database.** The live persistence suite applies `0033` to the test database on its next run, as it does every
migration. No grant is needed there. The privilege test needs the application role, which the test database does not hold, so
its passing arms for this table run only where steps 5 to 7 are run.

## For `0034_create_translation_versions.sql` and `0035_create_translation_draft.sql` (M14 wave W2, added 2026-11-30)

The steps at the top stand; the tables are `translation_versions` (migration **34**) and `translation_draft` (migration
**35**), applied in that order. They hold the translations the administrator publishes from the panel: every published
version, append-only, with the newest live, and the one draft of pending changes. The decision and its reasons: [ADR 0188](../decisions/0188-translations-are-edited-for-every-language-in-the-administration-panel-and-go-live-on-publish-as-an-overlay-over-the-deployed-files.md)
(D2, R4, and the security read of 2026-11-30) and the plan, `docs/milestones/done/M14-translations-management.md`, section 8 wave
W2. This section was written by the W2 developer **and has not been executed anywhere** [src: written from the two migrations
and the privilege test; nothing was run against a database]. **Order of environments: the test database, then preview, then
production**, every step on one database before the next. Applying any of it, to any database, is asked of the owner first.

**The order against the code matters, and W2 itself is the first code that reads both tables.** The loader (W3) and the
panel's server (W4) come later, but the nightly price-dashboard export (03:45, a Vercel cron, which runs on the production
deployment) reads `translation_draft`, `translation_versions` and the audit log from W2 on. Against a database without the
tables **or without their `SELECT` grants** that read throws, and the whole export answers `export-failed` (HTTP 503): the
price-book versions, the availability log and the defaults then stop being backed up as well, not only these two tables.
That is kept on purpose (a backup that skips a table without saying so is the failure to avoid), so the migrations and the
grants are a **prerequisite of merging W2**, not of W3. The order is: the migrations, then the grants, then the privilege proof
as `app_designs`, then the deploy of any code that contains W2. A push of a branch is a preview deploy and a merge to `main`
is a production deploy [inference: the Vercel project settings were not checked], so the migrations and the grants are owed on
**preview before any push** and on **production before the merge**. **Do not use `.github/workflows/deploy.yml` for this rollout**: it migrates and
deploys in one run and has no grant step. **The grants are owner-run runbook statements and never executable lines of a
migration file**: the unattended screen refuses a `GRANT`, and neither file carries one.

- **The shared test database first.** The owner approves, then runs `migrate` for the test database, and issues the four grants
  of step 4 there. The store's live contract suite (`neon-translation-store.live.test.ts`) **never migrates**: a database
  without `0034` and `0035` fails its `beforeAll` and says so. It runs over the test database's owner credential, so it proves
  what the statements do with rows and **nothing about grants**. (Other live suites apply every migration to the test database
  on their next run, as the note under `0033` says; ask before anyone runs a live suite against it.)
- **Step 1:** `pnpm --filter @lemnaria/persistence run migrate <environment>`, then
  `pnpm --filter @lemnaria/persistence run migrate:status <environment>`. The ledger reads **34** after the first file and
  **35** after the second (1 to 33 before). For preview, pass `PREVIEW_OWNER_DATABASE_URL` as `MIGRATION_DATABASE_URL` for that
  one invocation, with the label `preview`
  ([environments-and-resources.md](../best-practices/environments-and-resources.md)). A second `migrate` changes nothing: both
  files are `create table if not exists`, and each seed is `insert … on conflict do nothing`.
- **Step 2, for `0034` and `0035`:** `create table if not exists` passes over a table of the same name, so confirm they are the
  ones the files describe. Read-only, in the database console, with the migration credential:

  ```sql
  -- Expect 7 rows: id text NO, sequence_number bigint NO, texts jsonb NO, reviews jsonb NO, change_count integer NO,
  -- published_at timestamp with time zone NO (default now()), published_by_account_id text YES.
  select column_name, data_type, is_nullable, column_default
  from information_schema.columns
  where table_schema = 'public' and table_name = 'translation_versions'
  order by ordinal_position;

  -- Expect 6 rows: singleton boolean NO (default true), revision bigint NO, changes jsonb NO, base_sequence_number bigint YES,
  -- updated_at timestamp with time zone NO (default now()), updated_by_account_id text YES.
  select column_name, data_type, is_nullable, column_default
  from information_schema.columns
  where table_schema = 'public' and table_name = 'translation_draft'
  order by ordinal_position;

  -- Expect translation_versions: c = 10, p = 1, u = 1; translation_draft: c = 6, p = 1. No row of type 'f': neither has a
  -- foreign key. (PostgreSQL 18 also lists NOT NULL as 'n'; the filter leaves it out.)
  select conrelid::regclass as table_name, contype, count(*) as constraints
  from pg_constraint
  where conrelid in ('public.translation_versions'::regclass, 'public.translation_draft'::regclass)
    and contype in ('c', 'p', 'u', 'f')
  group by conrelid, contype order by conrelid::text, contype;

  -- Expect exactly the ten checks translation_versions_change_count_is_a_count, _id_shape, _published_by_account_id_shape,
  -- _publisher_is_set_after_version_1, _reviews_is_an_object, _reviews_size, _sequence_number_is_positive,
  -- _sequence_number_upper_bound, _texts_is_an_object and _texts_size, plus the unique constraint
  -- translation_versions_sequence_number_is_unique (every name starts with translation_versions).
  select conname, contype from pg_constraint
  where conrelid = 'public.translation_versions'::regclass and contype in ('c', 'u') order by conname;

  -- Expect exactly ONE row each, the seeds. translation_versions: translationVersion001, 1, {}, {}, 0, null.
  -- translation_draft: true, 0, {}, null, and a null updated_by_account_id.
  select id, sequence_number, texts, reviews, change_count, published_by_account_id
  from public.translation_versions order by sequence_number;
  select singleton, revision, changes, base_sequence_number, updated_by_account_id from public.translation_draft;
  ```

  That is **7 + 6 columns, 12 + 7 constraints (the primary keys and the one unique constraint included) and two seed rows**. A
  missing seed row means the migration did not finish: stop and report. Any other answer means stop and report.
  [inference: the counts are derived from the two files by adding; no database was read.]
- **Before step 4, on each database, read `pg_default_acl`** with the query in the `0009` section. Any row that would reach
  `translation_versions` or `translation_draft` for `app_designs` or `PUBLIC` means stop and report, as in step 3.
- **Before step 4, on each database: the pre-grant probes.** Read-only, with the migration credential. **Expect `held = false`
  on every row before step 4**; a `true` there came through `PUBLIC`, a default privilege or a role membership, and is a
  stop-and-report.

  ```sql
  select 'versions select' as probe, has_table_privilege('app_designs', 'public.translation_versions', 'SELECT') as held
  union all select 'versions insert id', has_column_privilege('app_designs', 'public.translation_versions', 'id', 'INSERT')
  union all select 'versions insert sequence_number', has_column_privilege('app_designs', 'public.translation_versions', 'sequence_number', 'INSERT')
  union all select 'versions insert texts', has_column_privilege('app_designs', 'public.translation_versions', 'texts', 'INSERT')
  union all select 'versions insert reviews', has_column_privilege('app_designs', 'public.translation_versions', 'reviews', 'INSERT')
  union all select 'versions insert change_count', has_column_privilege('app_designs', 'public.translation_versions', 'change_count', 'INSERT')
  union all select 'versions insert published_by_account_id', has_column_privilege('app_designs', 'public.translation_versions', 'published_by_account_id', 'INSERT')
  union all select 'versions insert published_at', has_column_privilege('app_designs', 'public.translation_versions', 'published_at', 'INSERT')
  union all select 'versions update texts', has_column_privilege('app_designs', 'public.translation_versions', 'texts', 'UPDATE')
  union all select 'versions delete', has_table_privilege('app_designs', 'public.translation_versions', 'DELETE')
  union all select 'versions truncate', has_table_privilege('app_designs', 'public.translation_versions', 'TRUNCATE')
  union all select 'draft select', has_table_privilege('app_designs', 'public.translation_draft', 'SELECT')
  union all select 'draft update revision', has_column_privilege('app_designs', 'public.translation_draft', 'revision', 'UPDATE')
  union all select 'draft update changes', has_column_privilege('app_designs', 'public.translation_draft', 'changes', 'UPDATE')
  union all select 'draft update base_sequence_number', has_column_privilege('app_designs', 'public.translation_draft', 'base_sequence_number', 'UPDATE')
  union all select 'draft update updated_at', has_column_privilege('app_designs', 'public.translation_draft', 'updated_at', 'UPDATE')
  union all select 'draft update updated_by_account_id', has_column_privilege('app_designs', 'public.translation_draft', 'updated_by_account_id', 'UPDATE')
  union all select 'draft update singleton', has_column_privilege('app_designs', 'public.translation_draft', 'singleton', 'UPDATE')
  union all select 'draft insert revision', has_column_privilege('app_designs', 'public.translation_draft', 'revision', 'INSERT')
  union all select 'draft delete', has_table_privilege('app_designs', 'public.translation_draft', 'DELETE')
  union all select 'draft truncate', has_table_privilege('app_designs', 'public.translation_draft', 'TRUNCATE');
  ```

  Run the same query again after step 4. Exactly the rows `versions select`, the six `versions insert` rows other than
  `published_at`, `draft select` and the five `draft update` rows other than `singleton` then read true, and every other row
  must still read false; any other `true` (above all `versions insert published_at`, `versions update texts`, `versions
  delete`, `draft update singleton`, `draft insert revision` and `draft delete`) is a stop-and-report. Then run `0031`'s
  column-level `PUBLIC` check with each table in place of `public.presets`: **expect no rows**, before and after step 4.
- **Step 3:** with the tables present and the grants not yet issued, the privilege test's `public.translation_versions` and
  `public.translation_draft` arms, and the arm that plans the translation store's statements, are **red**, not skipped:
  `SELECT` is not held, so the first of them fails on the table's privileges. A skip, *"public.translation_versions does not
  exist yet on this database"*, means the migration is not on the database reached.
- **Step 4: issue exactly these four statements, the test database first, then preview, as the owner (migration) role of that
  environment** (its connection value supplied for that one invocation and never printed or written into a file):

  ```sql
  GRANT SELECT ON TABLE public.translation_versions TO app_designs;
  GRANT INSERT (id, sequence_number, texts, reviews, change_count, published_by_account_id) ON TABLE public.translation_versions TO app_designs;
  GRANT SELECT ON TABLE public.translation_draft TO app_designs;
  GRANT UPDATE (revision, changes, base_sequence_number, updated_at, updated_by_account_id) ON TABLE public.translation_draft TO app_designs;
  ```

  Never grant `INSERT (published_at)` (the table stamps it, so a leaked credential cannot back-date a version), `UPDATE` on
  `translation_versions` (a published version is never edited), `DELETE` or `TRUNCATE` on either table, `INSERT` on
  `translation_draft` (the one row is seeded by `0035`), `UPDATE (singleton)`, `REFERENCES`, `TRIGGER` or `ALL`. Do not add
  `WITH GRANT OPTION`. Grant nothing to `PUBLIC` and nothing on `ALL TABLES IN SCHEMA`.
- **Steps 5 to 7, as `app_designs`, on preview, before any push** [security note S7]. Run the privilege test file with
  `DATABASE_URL` set to the preview application-role URL, for that one invocation. Use the command in the `0009` section. Quote
  the run's own line `reached database "…" as role "…"` with the outcome. Production follows, before the merge, in the same
  way. The shared test database runs only the store's contract suite. These tests must have **run and passed, not skipped**:
  - *The first arm of the staff table loop*, for each of the two tables, named *the staff table public.translation_versions
    effectively holds select, insert and update on exactly its named columns, nothing through PUBLIC and no grant option, once
    it exists* (and the same for `public.translation_draft`): table-level `SELECT` and nothing else; every column readable;
    column `INSERT` on exactly the six columns of the grant for the versions and none for the draft; column `UPDATE` on none
    for the versions and on exactly the five columns for the draft; no `REFERENCES`; nothing with grant option; nothing through
    `PUBLIC`.
  - *Its second arm*, named *the staff table public.translation_versions can have the store's write planned, and cannot have a
    delete, an insert or an update the grant leaves out planned, once it exists* (and the same for the draft). **Positive:**
    `explain insert` of the six columns (versions) and `explain update` of the five (draft) are planned. **Negative controls**,
    each refused with SQLSTATE **`42501`**: `explain delete` on both; `explain insert` of `published_at` (versions) and of
    `revision` (draft); `explain update` of `texts` (versions) and of `singleton` (draft).
  - *The store arm*, named *can have the translation store's statements planned, and the export's translation reads run, once
    the tables exist*: it plans the store's own nine statements as the application role, so a grant a statement needs (the
    columns above, the session and account columns the actor is read from, the audit row's columns) and the role lacks fails it,
    and it runs the export's three read-only reads.
- **Step 8:** `designs`, `price_book_versions` and `presets` are unchanged. On production, read them with
  `has_table_privilege`, not by attempting a delete.

**What `0034` does not bound, and what detects it.**
- **A forged version.** The application credential holds `INSERT` on `translation_versions`, so whoever holds it can insert a
  newest version, and its texts go live with **no** `translation-published` audit row (the audit row is written by the
  application's own publish and not by the table). **The cross-check:** every version **after the first** has a
  `translation-published` row in `staff_audit_events` whose `sequenceNumber` is its own and whose `changeCount` equals the
  version's `change_count`; version 1 (seeded, no publisher) is exempt. The nightly export (03:45, the price-dashboard job) runs
  it and reports `TRANSLATION_AUDIT_MISMATCH` apart from the export (see `design-db-restore.md`). By hand, with the migration
  credential; **expect no rows**:

  ```sql
  select v.sequence_number, v.id, v.change_count, v.published_by_account_id, v.published_at
  from public.translation_versions v
  where v.sequence_number > 1
    and not exists (
      select 1 from public.staff_audit_events e
      where e.action = 'translation-published'
        and e.detail ->> 'sequenceNumber' = v.sequence_number::text
        and e.detail ->> 'changeCount' = v.change_count::text
    )
  order by v.sequence_number;
  ```

- **The owner's recovery path** [security note S4], when a row appears there that nobody published, or the live texts must be
  taken back at once. With the owner credential, one step after the other, never skipping the first:
  1. **End every staff session**, so no stolen session can publish again meanwhile: `update account_sessions s set revoked_at =
     now() from accounts a where a.id = s.account_id and a.role in ('administrator', 'operator') and s.revoked_at is null;`,
     then read it back with the same predicate on `select count(*)`. Do not delete rows: ending the session is the operation.
  2. **Append a version that puts the right texts live**, with a stated publisher (the owner's own account id): an **empty**
     version puts the files live (`'{}'` and `'{}'`), a **known-good** one copies `texts` and `reviews` from an earlier
     version you have read. The new `sequence_number` is the newest plus one, and the version is the newest, so it is what
     customers read from the next request on:

     ```sql
     insert into public.translation_versions (id, sequence_number, texts, reviews, change_count, published_by_account_id)
     select '<21 characters of A-Za-z0-9_->', max(sequence_number) + 1, '{}'::jsonb, '{}'::jsonb, 0, '<the owner''s account id>'
     from public.translation_versions;
     ```

  3. **Record the gap this leaves.** The version you appended has no audit row either, so the cross-check will name it, and
     that is expected: write its sequence number, the date and the reason in the incident record, and treat a mismatch on
     **that** number as known. A mismatch on any other number is a new finding.
  4. **A forged row at the bound.** A row at sequence number 1000000 (the table's upper bound, security note N4) blocks every
     later append, because the next number would be above it. The application role has no `DELETE`, so only the owner
     credential can remove that one row, after the owner has read it and copied it into the incident record:
     `delete from public.translation_versions where sequence_number = 1000000 and id = '<the id you read>';`. Never delete any
     other row, and never version 1.
- **The seeded version 1 has no publisher and no audit row**, by design (`0034`'s check allows a null publisher at sequence 1
  alone). Restoring it puts every text and every reference back to the files.
- **Rows accumulate.** Every publish and every restore-then-publish stores one complete version (at most 4 MiB of `texts` and
  4 MiB of `reviews`); the publish bucket (10 an hour) bounds it, and the application role cannot delete. Retention is a later
  owner call.

**The nightly price-dashboard export carries both tables** (see `design-db-restore.md`), so a restore drill on a throwaway
target can bring them back with the sequence numbers intact.

**The test database.** The store's live contract suite runs there once the owner has applied both files and issued the grants.
Each publish it makes leaves a version no test can remove; the suite ends by appending an **empty** version so the files are
what a later reader renders, and by emptying the draft through the store's own write. Version 1 is never touched.

## Granting DELETE on presets (M13 W6a; no migration)

The steps at the top stand, except that **there is no migration**: steps 1 and 2 do not apply. The table is `presets`
(created by `0011`, with `sort_position` from `0031`), and the one privilege is table-level `DELETE`. The decision and its
reasons: [ADR 0186](../decisions/0186-the-administrator-orders-hides-edits-and-deletes-presets-from-the-staff-screen-and-step-1-follows-that-order.md)
decision 11 and the owner's ruling O-11 (b), hard delete; the plan, `docs/milestones/done/M13-staff-presets-screen.md`, section
7.6 and wave W6a. This section was written by the W6a developer **and has not been executed anywhere** [src: written
from the statements and the privilege test; nothing was run against a database]. **Order of environments: preview first,
then production**, every step on one database before the next. Issuing it, on any database, is asked of the owner first.

**Why there is no migration.** The unattended screen refuses an executable `GRANT` [sec F10], so the grant is an owner-run
statement here and never a line of a migration file. There is no `0034` and no `deleted_at`: a deleted preset is gone, and
the application cannot restore it.

**The order against the code matters.**
- **After** W6a's privilege-test change is in the tree that steps 5 to 7 run from. Until then five arms assert that a
  delete is refused, and go red on a database that holds the grant.
- **Immediately before** W6d deploys on that environment, and **not earlier** (least privilege, ADR 0008: a privilege held
  with no caller is exposure with no use). W6d is the server route that calls the store's delete. Without the grant the
  delete fails closed: SQLSTATE 42501 becomes `unavailable`, the route answers 503, and nothing is deleted. W6a alone adds
  no caller, so its code fails nothing, and the grant waits. Issue it on each environment in turn, preview first.
- **Do not use `.github/workflows/deploy.yml` for this rollout**: it has no grant step, and the grant is never a line of
  a migration.

**What this section supersedes.** Where the sections below say that the application never deletes a preset, they are
superseded from the day the grant is issued on that database, and not before:
- the `0011` section's "Do not grant `INSERT` on the table, nor `UPDATE`, `DELETE`, …" and its *negative controls* line
  that names `explain delete from public.presets`;
- the `0031` section's "Do not grant `DELETE`, `TRUNCATE`, …", its pre-grant probe row `delete` and its sentence that every
  other row must still read false after step 4, and the `explain delete` in its list of negative controls;
- the `0032` section's "Do not grant `DELETE`, `TRUNCATE`, …", its probe row `delete`, and its list of refusals that names
  `delete`;
- the `0031` section's note at the end of *What `0031` does not bound*, which said a deleted row holding a position would
  make the second pass raise 23505. It is corrected in place: the delete removes the row.

The `TRUNCATE`, column-`UPDATE` and column-`INSERT` lines of those sections stand. The privilege test's arms for `0031` and
`0032` keep them, and the `DELETE` assertion moved into the two-state arms named below.

- **Before step 4, read `pg_default_acl` for what a table created later would inherit; it is no evidence about
  `presets`.** A default privilege applies only to objects created after it, and `presets` exists already, so a clean
  result proves nothing here. Use the query in the `0009` section: a row for `app_designs` or `PUBLIC` means stop and
  report. The evidence about this table is its own access list, read by the probes below.
- **Before step 4, on each database: the pre-grant probes.** Read-only, with the migration credential. **Expect `held =
  false` on every row before step 4**; a `true` there came through `PUBLIC`, a role membership or a grant made earlier by
  hand, and is a stop-and-report:

  ```sql
  select 'delete on presets' as probe, has_table_privilege('app_designs', 'public.presets', 'DELETE') as held
  union all select 'delete with grant option on presets', has_table_privilege('app_designs', 'public.presets', 'DELETE WITH GRANT OPTION')
  union all select 'truncate on presets', has_table_privilege('app_designs', 'public.presets', 'TRUNCATE')
  union all select 'delete on preset_working_copies', has_table_privilege('app_designs', 'public.preset_working_copies', 'DELETE');
  ```

  Then the table-level `PUBLIC` probe. **Expect 0**, before and after step 4:

  ```sql
  select count(*) as granted_to_public
  from pg_class c cross join lateral aclexplode(c.relacl) a
  where c.oid = 'public.presets'::regclass and a.grantee = 0;
  ```

  Run **the first query again after step 4: only `delete on presets` reads true**, and `delete with grant option on
  presets`, `truncate on presets` and `delete on preset_working_copies` still read false. Any other `true` is a
  stop-and-report. Then run `0031`'s column-level `PUBLIC` check: **expect no rows**, before and after step 4.
- **Step 3:** with the grant not issued the privilege test is **not red**, because the role holds `SELECT` on the table and
  the test reads the grant state from the catalog. It accepts two states and nothing else: exactly `SELECT` (not granted),
  and exactly `DELETE, SELECT` (granted). In the not-granted state the two-state arm below is green and the batch arm
  **skips**, with the reason *"DELETE on public.presets is not granted on this database (runbook: Granting DELETE on
  presets)"*. Any other set of table privileges (nothing held, `DELETE` without `SELECT`, any `TRUNCATE`) is red: stop and
  report.
- **Step 4: issue exactly this one statement, preview first, as the owner (migration) role of that environment** (its
  connection value supplied for that one invocation and never printed or written into a file):

  ```sql
  GRANT DELETE ON TABLE public.presets TO app_designs;
  ```

  `DELETE` has no column form: the grant is table-wide, so it covers every row. Nothing scopes it to one row, because
  row-level security is not used.
- **Never granted:** `TRUNCATE`, `ALL`, a grant option (`WITH GRANT OPTION`), anything to `PUBLIC`, and anything on
  `preset_working_copies`. A binding outlives its preset on purpose.
- **Steps 5 to 7, as `app_designs` on each database.** Run the privilege test file with `DATABASE_URL` set to that
  environment's application-role URL, for that one invocation. Use the command in the `0009` section. Quote the run's own
  line `reached database "…" as role "…"` with the outcome, for preview and again for production. These tests must have
  **run and passed, not skipped**:
  - *The two-state arm*, named *holds exactly select on public.presets or exactly delete and select, never truncate, and has
    the server agree with the catalog about a delete, once it exists*. It reads the table privileges from the catalog and
    accepts exactly `DELETE, SELECT` now; `TRUNCATE` is never held; nothing is held with grant option or through `PUBLIC`;
    `DELETE` on `preset_working_copies` is refused with 42501; and `explain delete from public.presets where id = '…'` is
    **planned**, so the catalog and the server agree. An `explain delete` that the catalog allows and the server refuses,
    or the reverse, is red.
  - *The batch arm*, named *can have the staff preset store's delete of a preset with its audit row planned, once DELETE on
    presets is granted*. **It must have run and passed. A skip, with the reason quoted in step 3, means the grant is not
    issued on the database reached**, and the delete is not proven. It plans the store's own delete statement as the
    application role, so a privilege it needs (`DELETE` on `presets`, `UPDATE (sort_position)`, the six audit columns) and
    the role lacks fails here and not at the first delete.
  - *The `0011` arm*, named *effectively holds select on public.presets, insert on exactly eleven named columns and not on
    created_at or status, update on exactly the columns the applied migrations grant, nothing through PUBLIC, and has a
    delete planned only where the owner has granted it, once it exists*. It holds the exact column `INSERT` and `UPDATE`
    sets in both states.
  - *The staff preset store's other planned arms* (`lock on every live preset`, `first pass of a move with its audit row`,
    `second pass of a move`) are unchanged: the delete reuses the lock and the settle.
- **The rollback.** To take the privilege away again, as the same owner role:

  ```sql
  REVOKE DELETE ON TABLE public.presets FROM app_designs;
  ```

  The delete then answers 503 and **nothing else changes**: hide, show, move, edit, save and Step 1 are untouched. The
  privilege test returns to its not-granted state: green, with the batch arm skipping. **Run every probe above again after
  the revoke: all read false, and the `PUBLIC` count reads 0.** A `true` or a count above 0 is a stop-and-report.
- **Step 8:** `designs`, `presets` and `preset_working_copies` hold no other privilege than they did. On production, read
  them with `has_table_privilege`, not by attempting a delete.

**What this grant does not bound.**
- **A leaked application credential can empty the library** with one `delete from presets`. The privilege is table-wide and
  nothing scopes it to a row (plan W6-R2). The owner accepted it with O-11 (b). Recovery is the owner's alone: an export at
  most 14 days old (`design-db-restore.md`, *Restoring the `presets` table*), or Neon's 6-hour point-in-time restore. A
  preview database has no export.
- **A library past 250 live presets cannot be listed, so the screen cannot delete from it.** `expectedOrder` holds at most
  250 ids. The console recipe, as the owner, for one row, in two steps. First:

  ```sql
  begin;
  delete from presets where id = '<the preset id>' returning id;
  ```

  Check that **exactly one row** came back. Only then run `commit;`. Any other count (none, or more than one) means run
  `rollback;` and stop.

  It writes **no audit row** and leaves a **gap** in the positions, which the next move heals (a move writes 1..n over
  every live preset).
- **A binding to a deleted preset stays,** inert: `preset_working_copies` is never deleted from, and `bindingOf` answers
  none for it.
- **A restore of an export re-inserts what was deleted since it** (`design-db-restore.md`, *After a restore*).

**The test database.** The live persistence suite runs as the database owner, which holds `DELETE`, so no grant is needed
there. The privilege test needs the application role, which the test database does not hold, so its arms for this grant
run only where steps 5 to 7 are run.

## For `0036_create_organizations.sql` (M18 wave W1, added 2026-12-11)

The steps at the top stand; the tables are `organizations` and `organization_domains`, the version is **36**. They are the two
platform tables of [ADR 0197](../decisions/0197-the-platform-is-one-shared-schema-of-organizations-isolated-by-row-level-security-org-1-is-the-consumer-platform-and-lemnaria-is-its-own-organization.md)
decision 9: they carry no organization and no policy, because they are read before any organization is known. The plan is
`docs/milestones/done/M18-multi-tenant-foundation.md`, section 5.1 and wave W1. This section was written by the W1 developer
**and has been executed only on M18's own test database, as `app_m18`** [src: W1's report quotes the run]. **Nothing of M18
reaches preview, staging or production before the merge-time sequence of that plan's section 5.4**: apply `0036` to those
databases only as part of that sequence, never on its own, and never from this section alone.

**On M18's branch the test database is `lemn_conf_m18_test`**; the shared test database (`lemn-conf-v2-staging`) receives
`0036` only in section 5.4's sequence. **On M18's own databases** (`lemn_conf_m18_test`, `lemn_conf_m18_dev`, inside the
`lemn-conf-v2-staging` branch) the application
role is **`app_m18`**, not `app_designs`: read `app_designs` below as `app_m18` there. The label the migrate CLI takes for
`lemn_conf_m18_test` is **`test`** (on M18's branch the guard's allowlist is narrowed to it, so it is the one listed test database), and
`MIGRATION_DATABASE_URL` is the owner string for that database. `lemn_conf_m18_dev` is not listed and is its own label.

**The unattended screen accepts `0036`** [src: `migrate:unattended-check`; asserted by `qa-m18-w1-directory.adversarial.test.ts`]. The
grant below is still the owner's separate step, because a `GRANT` is not a shape the screen recognises. `0037` to `0042` add
a column and two indexes and need no grant.

- **Step 1:** `pnpm --filter @lemnaria/persistence run migrate <environment>`, then
  `pnpm --filter @lemnaria/persistence run migrate:status <environment>`. The ledger reads **36** after `0036` (1 to 35
  before) and **42** after `0042`.
- **Step 2, for `0036`:** `create table if not exists` passes over a table of the same name, so confirm they are the ones
  `0036` describes. Read-only, in the database console, with the migration credential:

  ```sql
  -- Expect organizations = 7 and organization_domains = 5.
  select table_name, count(*) as columns
  from information_schema.columns
  where table_schema = 'public' and table_name in ('organizations', 'organization_domains')
  group by table_name order by table_name;

  -- Expect, after 0036 and before 0056: organization_domains: c = 5, f = 1, p = 1; organizations: c = 4, p = 1, u = 1.
  -- Expect, once 0056 is applied (it adds organization_domains_host_alphabet and organizations_id_is_positive, one
  -- check each): organization_domains: c = 6, f = 1, p = 1; organizations: c = 5, p = 1, u = 1. Its unique index
  -- organization_domains_one_canonical is an index, not a pg_constraint row, so no 'u' row is added.
  select conrelid::regclass::text as table_name, contype, count(*) as constraints
  from pg_constraint
  where conrelid in ('public.organizations'::regclass, 'public.organization_domains'::regclass)
    and contype in ('c', 'f', 'p', 'u')
  group by 1, 2 order by 1, 2;

  -- Expect exactly two rows: 1 / platform / consumer / false and 2 / lemnaria / manufacturer / true.
  select id, slug, kind, is_fallback_for_unmapped_hosts from public.organizations order by id;

  -- Expect 0 rows: no host is mapped until P2.
  select host from public.organization_domains;
  ```

  Any other answer means stop and report. [src: these four queries were run as the owner on `lemn_conf_m18_test` on 2026-12-11 and
  returned exactly these counts and rows; on the other databases they are not yet run.]
- **Before step 4, on each database, read `pg_default_acl`** with the query in the `0009` section. Any row that would reach
  either table for `app_designs` or `PUBLIC` means stop and report, as in step 3.
- **Before step 4, on each database: the pre-grant probes.** Read-only, with the migration credential. **Expect `held =
  false` on every row before step 4**; a `true` there came through `PUBLIC`, a default privilege or a role membership, and is
  a stop-and-report.

  ```sql
  select 'organizations select' as probe, has_column_privilege('app_designs', 'public.organizations', 'slug', 'SELECT') as held
  union all select 'organizations insert', has_any_column_privilege('app_designs', 'public.organizations', 'INSERT')
  union all select 'organizations update', has_any_column_privilege('app_designs', 'public.organizations', 'UPDATE')
  union all select 'organizations delete', has_table_privilege('app_designs', 'public.organizations', 'DELETE')
  union all select 'organization_domains select', has_column_privilege('app_designs', 'public.organization_domains', 'host', 'SELECT')
  union all select 'organization_domains insert', has_any_column_privilege('app_designs', 'public.organization_domains', 'INSERT')
  union all select 'organization_domains update', has_any_column_privilege('app_designs', 'public.organization_domains', 'UPDATE')
  union all select 'organization_domains delete', has_table_privilege('app_designs', 'public.organization_domains', 'DELETE');
  ```

  Run the same query again after step 4. Exactly the two `select` rows then read true and every other row still reads false;
  any other `true` is a stop-and-report. Then run `0031`'s column-level `PUBLIC` check with each table in place of
  `public.presets`: **expect no rows**, before and after step 4.
- **Step 3:** with the tables present and the grant not yet issued, the privilege test's arms for `public.organizations` and
  `public.organization_domains` are **red**, not skipped. A skip, *"public.organizations does not exist yet on this
  database"*, means `0036` is not on the database reached.
- **Step 4: issue exactly these two statements, preview first, as the owner (migration) role of that environment** (its
  connection value supplied for that one invocation and never printed or written into a file):

  ```sql
  GRANT SELECT (id, slug, kind, display_name, status, is_fallback_for_unmapped_hosts, created_at) ON TABLE public.organizations TO app_designs;
  GRANT SELECT (host, organization_id, kind, verified_at, is_canonical) ON TABLE public.organization_domains TO app_designs;
  ```

  The grant is by column and lists every column the table has today, so a column added later (a billing address, say) is not
  readable until a migration's grant names it. Never grant `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`,
  `TRIGGER` or `ALL`. Do not add `WITH GRANT OPTION`. Grant nothing to `PUBLIC` and nothing on `ALL TABLES IN SCHEMA`. Writes
  to these tables go through the platform's own path, which P2 builds.
- **Steps 5 to 7, as `app_designs` on each database** (`app_m18` on M18's). Run the privilege test file with `DATABASE_URL`
  set to that environment's application-role URL, for that one invocation. Quote the run's own line `reached database "…" as
  role "…"` with the outcome. These tests must have **run and passed, not skipped**:
  - *The grant arm*, named *holds exactly select on the granted columns of public.organizations and public.organization_domains,
    and no insert, update, delete, truncate, references, column privilege to PUBLIC or grant option, once 0036 is applied*: no
    table-level privilege on either table; column `SELECT` on exactly the columns above; no column `INSERT`, `UPDATE` or
    `REFERENCES`; nothing with grant option; nothing through `PUBLIC`, at table or column level; and an `explain insert`,
    `explain update` and `explain delete` on each table refused with SQLSTATE **`42501`**.
  - *The directory arm*, named *resolves the fallback organization through the directory's own statement as the application
    role, once 0036 is applied*: it runs `NeonOrganizationDirectory.resolveHost`, so a column the statement reads and the role
    lacks fails it.
- **Step 8:** `designs` is unchanged. On production, read it with `has_table_privilege`, not by attempting a delete.

**What `0036` does not bound.**
- **Nothing writes these tables yet.** The application role cannot insert an organization or map a host, and nothing else in
  M18 does: organization 2 is the only organization a request can reach, through the fallback flag.
- **A mistyped host row cannot be corrected by the application.** The owner corrects it in the console, with the migration
  role; the table's checks refuse upper case, a port and a trailing dot.
- **`0037` to `0042` reach every tenant table.** They add `organization_id bigint not null default 2`, which assigns every
  existing row to Lemnaria. They change no grant, but `organization_id` is readable wherever `SELECT` is granted on the whole
  table and writable wherever `INSERT` or `UPDATE` is, until the family waves narrow it; a column-granted table such as
  `contact_submissions` does not expose it. The privilege test's per-table column lists name it for that reason.

**The test database.** The live persistence suite runs as the database owner and applies `0036` to the test database on its next
run, as it does every migration. The privilege test needs the application role, which the shared test database does not hold,
so its arms for these tables run only where steps 5 to 7 are run.

## For M18 wave W6b: the presets' organization column (added 2026-12-13)

No migration: `0037` to `0042` already added `organization_id bigint not null default 2` to `presets` and
`preset_working_copies`. What W6b's code adds is an `insert` that **names the column**, and `presets` and
`preset_working_copies` have their `INSERT` granted by column (`0011`, `0032`, `0033`), so the new statements are refused with
SQLSTATE **`42501`** until the role holds `INSERT (organization_id)` on each of them [src: parent plan section 7, *Column
grants*; plan `M18-W6b-presets-and-translations.md` section 8.2]. This section is the **owner-run step 1b of the parent plan's
section 5.4**: after the expand (step 1) has put `organization_id` on the tables, and **before the merge deploys** (step 2). It
is an additive widening of `app_designs`, so the code on `main` before the merge works with it applied.

**The translations half follows.** `public.translation_versions` takes the same statement when W6b's translations half lands;
it is not issued from this section, which is not edited then: that half appends a section of its own.

**Role names.** `app_designs` on the shared test database, preview and production; **`app_m18` on M18's own databases**
(`lemn_conf_m18_test`, `lemn_conf_m18_dev`): read `app_designs` below as `app_m18` there. The statements are issued as the
owner (migration) role of that environment, its connection value supplied for that one invocation and never printed or written
into a file.

- **Pre-check, on each database.** Run `0031`'s column-level `PUBLIC` check with `public.presets` and with
  `public.preset_working_copies`: **expect no rows**, before and after the grant. A row is a stop-and-report.
- **Step 4 equivalent: issue exactly these two statements, preview first, then production, as the owner role:**

  ```sql
  GRANT INSERT (organization_id) ON TABLE public.presets TO app_designs;
  GRANT INSERT (organization_id) ON TABLE public.preset_working_copies TO app_designs;
  ```

  **Never:** `UPDATE (organization_id)` (a row's organization is written once, by the statement that makes it), a table-wide
  `INSERT`, `WITH GRANT OPTION`, anything to `PUBLIC`, anything on `ALL TABLES IN SCHEMA`. **No `SELECT (organization_id)` is
  needed**: both tables hold table-level `SELECT` (`0011` and `0033`), which covers a column added later. `staff_audit_events`'
  `INSERT (organization_id)`, which the preset statements that write an audit row also need, is W5's grant, issued with W5's own
  statements.
- **Idempotent.** A `GRANT` of a privilege already held changes nothing and raises nothing, so the statements are safe to run
  again and need no guard. They are **add-only**: nothing is revoked, and no other privilege changes.
- **Verify, as `app_designs` (`app_m18` on M18's databases).** Run the privilege test file with `DATABASE_URL` set to that
  environment's application-role URL, for that one invocation. Quote the run's own line `reached database "…" as role "…"`
  with the outcome. These arms must have **run and passed, not skipped**:
  - *holds insert of organization_id on public.presets and public.preset_working_copies, and no update of it, once the W6b
    grants are issued*: column `INSERT` on `organization_id` of each table, no column `UPDATE` of it, and `explain update` of it
    refused with **`42501`**.
  - *can have every converted preset and staff preset statement that writes no audit row planned under one organization as the
    application role*: the public record and list statements, the binding and its read, and the staff reads and locks, built
    through an executor and planned by `explain`. It needs these two grants only, and must not skip.
  - *can have every converted staff preset statement that writes an audit row planned under one organization as the
    application role*: the preset-from-a-kitchen insert, the visibility change, both passes of a move and the content
    replacement, and the delete where `DELETE` on `presets` is granted (the owner's own option, never required here). It also
    needs `INSERT (organization_id)` on `staff_audit_events`, which is **W5's grant**, issued with W5's own statements; until
    then it **skips**, naming that reason. **A skip here is not a pass**: it says the audit-row statements are unproven, so
    quote the skip and the arm that follows once W5's grant is in.
  - The arms of the `0011`, `0032` and `0033` sections that plan the record, the preset-from-a-kitchen insert and the binding
    plan the same statements one by one [inf: PostgreSQL refuses an insert naming a column the role cannot insert, so they are
    expected to fail on a database without these two grants; not observed, because on `app_m18` the grants were issued before
    these arms were first run].
- **Before the grant, on a database that has the expand,** the arms above that plan an insert are expected to be **red**
  (`42501`), not skipped [inf, as above]. After it they are green.

## For M18 W4b: `INSERT (organization_id)` on `accounts` (M18 wave W4b, added 2026-12-13)

The steps at the top stand, with no migration of its own: **this is one grant, owner-run, at step 1b of M18's section 5.4**
(`docs/milestones/done/M18-multi-tenant-foundation.md`), **after** step 1 has applied `0044_accounts_keys_expand.sql` and
**before** step 2, the merge that deploys M18's code. Its place in the plan is section 7, *Column grants*. It only widens
`app_designs`, so pre-M18 code is unaffected by it, and M18's code needs it: the account store's insert (A7,
`createUnverifiedStatement`) names `organization_id` in its column list, and `accounts` is granted `INSERT` by column
(the `0012`-`0015` section above), so without this grant that statement answers `42501`. **Run it on each database in
section 5.4's order, never on its own and never from this section alone.** On M18's databases the application role is
**`app_m18`**: read `app_designs` below as `app_m18` there, as in the `0036` section.

**Which other tables need no grant, and why.** `account_sessions` and `account_email_tokens` hold `INSERT` on the whole
table (`GRANT SELECT, INSERT ON TABLE …`, the `0012`-`0015` section), and so does `designs`; a table-level privilege covers a
column added later, so the sessions' and tokens' inserts (S1, A9, E1, E3's undo link) and the kitchen duplicate (K8) name
`organization_id` with no further grant. The privilege test confirms each, below.

- **Before the grant, on each database: read `pg_default_acl`** with the query in the `0009` section. Any row that would
  reach `accounts` for `app_designs` or `PUBLIC` means stop and report, as in step 3.
- **Before the grant, on each database: the pre-grant probes.** Read-only, with the migration credential. **Expect
  `insert_held = false`, `update_held = false` and `table_insert_held = false`.** A `true` came through `PUBLIC`, a default
  privilege or a role membership: stop and report; do not grant.

  ```sql
  select has_column_privilege('app_designs', 'public.accounts', 'organization_id', 'INSERT') as insert_held,
         has_column_privilege('app_designs', 'public.accounts', 'organization_id', 'UPDATE') as update_held,
         has_table_privilege('app_designs', 'public.accounts', 'INSERT') as table_insert_held;

  -- The columns of accounts the role may insert. Expect exactly eight rows: email, email_normal_form, id, locale,
  -- password_hash, phone, phone_normal_form, privacy_notice_version.
  select a.attname::text as column_name
  from pg_attribute a
  where a.attrelid = 'public.accounts'::regclass and a.attnum > 0 and not a.attisdropped
    and has_column_privilege('app_designs', a.attrelid, a.attnum, 'INSERT')
  order by 1;

  -- Expect true on all three rows, before the grant and after it: these three tables are granted by table.
  select 'account_sessions' as probe, has_table_privilege('app_designs', 'public.account_sessions', 'INSERT') as held
  union all select 'account_email_tokens', has_table_privilege('app_designs', 'public.account_email_tokens', 'INSERT')
  union all select 'designs', has_table_privilege('app_designs', 'public.designs', 'INSERT');
  ```

- **Step 4: issue exactly this one statement, preview first, as the owner (migration) role of that environment** (its
  connection value supplied for that one invocation and never printed or written into a file). It is **idempotent**: a
  grant that is already held is a no-op, so repeating it after a partial session changes nothing, and it is **add-only**,
  so it has no `REVOKE` to undo it:

  ```sql
  GRANT INSERT (organization_id) ON TABLE public.accounts TO app_designs;
  ```

  Not `INSERT` on the whole table, not `UPDATE (organization_id)`, not `ALL`, not `WITH GRANT OPTION`, nothing to `PUBLIC`.
  No account's organization is ever changed after it is inserted, so the column is never updatable.
- **After step 4, run the same probes again.** Expect `insert_held = true`, `update_held = false` and `table_insert_held =
  false` (the grant is by column); the column list reads **nine** rows, the eight above and `organization_id`; the last query
  still reads true on all three rows. Any other reading means stop and report.
- **Steps 5 to 7, as `app_designs` on each database** (`app_m18` on M18's). Run the privilege test file with `DATABASE_URL`
  set to that environment's application-role URL, for that one invocation. Quote the run's own line `reached database "…" as
  role "…"` with the outcome. These tests must have **run and passed, not skipped**; the file's tests for the account
  tables of M18 W4b are:
  - *The grant arm*, named *holds INSERT on exactly the eight columns of accounts and organization_id, no UPDATE of
    organization_id, and table-level INSERT on the sessions and tokens tables, once 0044 is applied*. Before the grant it is
    **red**: the column set lacks `organization_id`.
  - *The account store arm*, named *can have every statement of the account store planned, A7 included, once 0044 is
    applied*. Before the grant it is **red** with SQLSTATE **`42501`** on A7.
  - *The e-mail change, session and account kitchen arms*, which plan the other converted statements as the application
    role, and, for the kitchens, confirm `INSERT` on `designs` is the table-level grant K8 relies on. These need no new grant
    and stay green before and after.
  - *The export's notes arm*, named *can have the export's notes statement planned, once the notes table exists*, builds the
    statement under an organization, as the store now sends it.
- **Step 8:** `designs` is unchanged. On production, read it with `has_table_privilege`, not by attempting a delete.

**Recorded run.** [src: the W4b close-out slice S4, 2026-12-13, as the owner of `lemn_conf_m18_test`] The pre-grant probe read
`insert_held` false and `update_held` false for `app_m18`. The statement run was `GRANT INSERT (organization_id) ON TABLE
public.accounts TO app_m18`, and the post-grant probe read `insert_held` true and `update_held` false. The section's probe,
re-run read-only as the owner after the grant (2026-12-13), also read `table_insert_held` false for `app_m18`: the grant
is by column, not by table. The privilege test as `app_m18` was red on the grant arm and on A7 (`42501`) before it and
green on both after it. **No other database has run this section.** The stores keep `READ COMMITTED` by naming it
through `ExecutionOptions.isolation`, a ruling of the M18 coordinator, so this section carries no isolation query.

**What this grant does not bound.** Until `0055` removes the default, a statement that omits `organization_id` still inserts
organization 2; the column grant lets M18's code name the column, and does not make a pre-M18 insert fail. The statement
rule (every insert names its organization) is held by the statement tests, not by the grant.

The grant bounds the column, not the value. Until W8b's policy the application role may name any organization, and the
statement tests and the scoped executor hold that.

## Why step 5 names the application role

The file is safe on any credential (criterion 13): it refuses to run past its guard as an owner. It is also only
meaningful as the role that serves traffic. Until step 7 has been quoted for an environment, the grant half of
criterion 7 is **written and never executed** there.

## Recording the result

Quote the line from step 6 and the test's outcome in the wave's close-out. A result without the line does not say which
database it describes.

## M18 W5 column grants (§5.4 step 1b)

The seven statements below are the column grants of M18 wave W5 (contact and staff), after `0045`
(`0045_contact_and_digest_keys_expand.sql`) and before the merge deploys. The plan is
`docs/milestones/done/M18-W5-contact-and-staff.md`, section 4.2; the sequence they belong to is section 5.4 step 1b of
`docs/milestones/done/M18-multi-tenant-foundation.md`. No migration carries them: a `GRANT` is not a shape the unattended screen
recognises, so the owner issues them by hand, after the expand and before the merge deploys. The converted statements name
`organization_id` (a filter, a join, an insert column, a conflict target), and the role holds no grant on that column of
these tables until now. The grant is **by column and add-only**; nothing is revoked, and none of the seven is `UPDATE`.

**Who runs it, and as which role.** The owner (migration) role of the environment, its connection value supplied for the one
invocation and never printed or written into a file. The grantee is **`app_designs`** on the shared environments (preview,
staging, production) and **`app_m18`** on M18's own databases (`lemn_conf_m18_test`, `lemn_conf_m18_dev`): read `app_designs`
below as `app_m18` there. **Executed only on `lemn_conf_m18_test`, as `app_m18`** (the output is quoted below); nothing here has been
run on preview, staging or production, which receive the statements only in the merge-time sequence.

**Idempotent.** Granting a privilege the role already holds is a no-op. `staff_audit_events` was granted early on
`lemn_conf_m18_test` (wave W6a's coordinator ruling), so its statement is a no-op there and is still listed: the statement
set is the contract, not the delta.

**Step 1: the pre-grant probe** (read-only, owner; `app_m18` on M18's databases). Expect `sel` false on
`contact_submissions` and `ins` false on the other six, except `staff_audit_events` where the early grant already holds:

```sql
select t.tbl, 'organization_id' as column_name,
  has_column_privilege('app_designs', 'public.' || t.tbl, 'organization_id', 'SELECT') as sel,
  has_column_privilege('app_designs', 'public.' || t.tbl, 'organization_id', 'INSERT') as ins,
  has_column_privilege('app_designs', 'public.' || t.tbl, 'organization_id', 'UPDATE') as upd
from (values ('contact_submissions'), ('staff_audit_events'), ('design_notes'), ('design_request_states'),
  ('design_staff_seen'), ('staff_change_digest_rounds'), ('staff_change_digest_entries')) t(tbl)
order by t.tbl;
```

**Step 2: issue exactly these seven statements** (preview first), as the owner:

```sql
GRANT SELECT (organization_id) ON TABLE public.contact_submissions TO app_designs;
GRANT INSERT (organization_id) ON TABLE public.staff_audit_events TO app_designs;
GRANT INSERT (organization_id) ON TABLE public.design_notes TO app_designs;
GRANT INSERT (organization_id) ON TABLE public.design_request_states TO app_designs;
GRANT INSERT (organization_id) ON TABLE public.design_staff_seen TO app_designs;
GRANT INSERT (organization_id) ON TABLE public.staff_change_digest_rounds TO app_designs;
GRANT INSERT (organization_id) ON TABLE public.staff_change_digest_entries TO app_designs;
```

Never grant `UPDATE (organization_id)`, a table-wide privilege, `WITH GRANT OPTION`, or anything to `PUBLIC`. The other
tables W5's statements touch need nothing: `contact_submission_views` holds `INSERT, SELECT` at table level (W4a's store writes
it), `designs`, `accounts`, `account_sessions` and `presets` are covered at table level, and `accounts` `INSERT (organization_id)`
is wave W4b's.

**Step 3: the post-grant probe.** Run step 1's query again. Exactly these cells change from false to true (a cell the role
held already stays true): `contact_submissions` `sel`, and `ins` on `design_notes`, `design_request_states`, `design_staff_seen`,
`staff_change_digest_rounds` and `staff_change_digest_entries`. Every `upd` stays false. Any other change is a
stop-and-report.

**Step 4: the privilege test, as the application role.** Run `application-role-privileges.test.ts` with `DATABASE_URL` set to
that environment's application-role URL, for that one invocation. Quote its line `reached database "…" as role "…"`. These
arms must have **run and passed, not skipped**, and each is red without the grants above (the staff audit page arm only reads, and passes
without them):
- the contact arm: `SELECT` is exactly the seven readable columns, `priced` and `organization_id`; `INSERT` is table-level;
  `UPDATE` is `notified_at` alone; every personal column is still refused;
- the six staff-table arms: `INSERT` is today's columns plus `organization_id`, exactly, and `UPDATE` is unchanged;
- the planning arms for the contact store (C1 to C4), the staff kitchen reader (R1 to R4), the staff kitchen actions and the
  audit insert (A1 to A5), the staff audit page (S2) and the kitchen change store (K1 to K4): each statement is built by its
  own builder under a probe organization and `explain`ed as the role, and a refusal is listed by the statement's name with its
  SQLSTATE (42501 when a grant is missing).

**Executed on `lemn_conf_m18_test` as `app_m18`, 2026-12-13.** Pre-grant probe (the script's own output, one JSON row per table):

```
{"tbl":"contact_submissions","column_name":"organization_id","sel":false,"ins":true,"upd":false}
{"tbl":"design_notes","column_name":"organization_id","sel":true,"ins":false,"upd":false}
{"tbl":"design_request_states","column_name":"organization_id","sel":true,"ins":false,"upd":false}
{"tbl":"design_staff_seen","column_name":"organization_id","sel":true,"ins":false,"upd":false}
{"tbl":"staff_audit_events","column_name":"organization_id","sel":true,"ins":true,"upd":false}
{"tbl":"staff_change_digest_entries","column_name":"organization_id","sel":true,"ins":false,"upd":false}
{"tbl":"staff_change_digest_rounds","column_name":"organization_id","sel":true,"ins":false,"upd":false}
```

(`staff_audit_events` `ins` was already true: the early grant.) Post-grant probe, after the seven statements ran without
error:

```
{"tbl":"contact_submissions","column_name":"organization_id","sel":true,"ins":true,"upd":false}
{"tbl":"design_notes","column_name":"organization_id","sel":true,"ins":true,"upd":false}
{"tbl":"design_request_states","column_name":"organization_id","sel":true,"ins":true,"upd":false}
{"tbl":"design_staff_seen","column_name":"organization_id","sel":true,"ins":true,"upd":false}
{"tbl":"staff_audit_events","column_name":"organization_id","sel":true,"ins":true,"upd":false}
{"tbl":"staff_change_digest_entries","column_name":"organization_id","sel":true,"ins":true,"upd":false}
{"tbl":"staff_change_digest_rounds","column_name":"organization_id","sel":true,"ins":true,"upd":false}
```

## For the price dashboard's `INSERT (organization_id)` grants (M18 wave W6a, added 2026-12-13)

No migration. `0046` already put `organization_id` on these tables; this section is the owner-run **step 1b of `docs/milestones/done/M18-multi-tenant-foundation.md`
section 5.4** (after the expand, before the merge deploys). The three tables are granted `INSERT` **by column** (`0023`, `0025`, `0028`),
so a statement that lists `organization_id` in its column list, as every W6a `insert` now does first, is a 42501 until the column is
granted. The plan is `docs/milestones/done/M18-W6a-plan.md` section 7. This section was written by the W6a S4 developer **and has been executed
only on M18's own test database, as `app_m18`** [src: S4's report quotes the run]. Apply it to preview, staging and production only as part of
that sequence, never on its own.

**On M18's own databases the application role is `app_m18`**, not `app_designs`: read `app_designs` below as `app_m18` there.

- **Before the grant, on each database: the pre-grant probe.** Read-only, with the migration credential. **Expect `held = false` on every
  row**; a `true` there came through `PUBLIC`, a default privilege or a role membership, and is a stop-and-report.

  ```sql
  select 'price_book_versions' as probe, has_column_privilege('app_designs', 'public.price_book_versions', 'organization_id', 'INSERT') as held
  union all select 'catalogue_availability_changes', has_column_privilege('app_designs', 'public.catalogue_availability_changes', 'organization_id', 'INSERT')
  union all select 'design_price_notices', has_column_privilege('app_designs', 'public.design_price_notices', 'organization_id', 'INSERT');
  ```

- **Issue exactly these three statements, as the owner (migration) role of that environment** (its connection value supplied for that one
  invocation and never printed or written into a file):

  ```sql
  GRANT INSERT (organization_id) ON TABLE public.price_book_versions TO app_designs;
  GRANT INSERT (organization_id) ON TABLE public.catalogue_availability_changes TO app_designs;
  GRANT INSERT (organization_id) ON TABLE public.design_price_notices TO app_designs;
  ```

  **No other grant.** No `UPDATE (organization_id)`, no table-wide `INSERT`, no `WITH GRANT OPTION`, nothing to `PUBLIC`. Run the probe
  above again: all three rows now read `true`.
- **Dependency.** Planning W6a's audited writes as the application role also needs W5's `INSERT (organization_id)` on
  `public.staff_audit_events` (M18 plan section 7, *Column grants*). W5's own section issues it; this one does not repeat it.
- **As `app_designs` on each database** (`app_m18` on M18's), run the privilege test file with `DATABASE_URL` set to that environment's
  application-role URL, for that one invocation, and quote its `reached database "…" as role "…"` line with the outcome. These arms must
  have **run and passed, not skipped**: the exact `INSERT` column sets of the three tables (each now begins with `organization_id`), the
  arm that asserts no `UPDATE (organization_id)` and no table-level privilege beyond `SELECT` on them, and the arms that plan the price
  book, availability, defaults, usage, notice, dashboard-export and test-append statements as the application role (a column missing from
  a grant is a 42501 there, not at the first write).

**What this does not bound.** `organization_id` stays unwritable by `UPDATE`, so a row cannot be moved between organizations by the
application. A statement that omits the column still lands in organization 2 through the column's default until W8a's contract migrations; the
statement text census in the persistence tests is what catches such an insert.

## For M18 wave W6b: the translations' organization column (added 2026-12-14)

No migration: `0037` to `0042` already added `organization_id bigint not null default 2` to `translation_versions`. W6b's
publish now **names the column** in its insert, and `translation_versions` has its `INSERT` granted by column (`0034`), so the
publish is refused with SQLSTATE **`42501`** until the role holds `INSERT (organization_id)` there. Like the presets section
above, this is the **owner-run step 1b of the parent plan's section 5.4**, before the merge deploys; it only widens
`app_designs` (`app_m18` on M18's own databases), so the code on `main` before the merge works with it applied.
`translation_draft` needs nothing: the application updates its row and never inserts one.

- **Pre-check, on each database.** Run `0031`'s column-level `PUBLIC` check with `public.translation_versions`: **expect no
  rows**, before and after the grant. A row is a stop-and-report.
- **Issue exactly this statement, preview first, then production, as the owner role:**

  ```sql
  GRANT INSERT (organization_id) ON TABLE public.translation_versions TO app_designs;
  ```

  **Never:** `UPDATE (organization_id)`, a table-wide `INSERT`, `WITH GRANT OPTION`, anything to `PUBLIC`. Idempotent and
  add-only, as above.
- **Verify, as `app_designs` (`app_m18` on M18's databases),** with the privilege test file, quoting its `reached database "…"
  as role "…"` line. These arms must have **run and passed, not skipped**: *holds insert of organization_id on
  public.translation_versions, and no update of it, once the W6b translations grant is issued*; *the staff table
  'public.translation_versions' > effectively holds select, insert and update on exactly its named columns*; and *can have the
  translation store's statements planned, and the export's translation reads run, once the tables exist*. Before the grant the
  last of these is **red** with `42501` on `translation_versions` (observed on `lemn_conf_m18_test`, 2026-12-14).

## M18 §5.4 step 1: what pre-M18 code does on the expand schema (M18 wave W7, added 2026-12-14)

W7-5 ran main's pre-M18 shared live suites against a database migrated to `0047` and found no store or statement of
main's refusing the expand schema (W7 plan, amendment to D8 and C6). One behaviour of main's code matters while
production sits between steps 1 and 2. **The nightly price-dashboard export omits `organization_id`.** Main's six
export statements name their columns, and the new column is not among them. That is acceptable: every row in that
window is organization 2's (the column's default), and the designs and price-dashboard restore read a file without the
field as organization 2 (D4, D5 of the W7 plan). Do not treat a price-dashboard export file from that window as
missing data. Its rows belong to organization 2, and once the M18 code deploys, exports carry the field.

## `0056` to `0060`, merged ahead of M23: the order for this merge (added 2026-12-25)

**Applied on preview and production on 2026-12-26**, after the merge of pull request 39 (`b36547b3`), on the owner's word
[relayed by the session that ran it; not re-checked here]: both ledgers level at 60, the grants of `0057` and `0059` issued
and read back, the ten guard triggers of `0060` enabled, no `app_provisioning` role. The privilege test gave
104 passed and 1 failed on each: the e-mail-change confirm, whose `UPDATE (email, email_normal_form)` on `accounts` is
withheld on purpose (step 4b, ADR 0172; ADR 0197's note of 2026-12-24 names the same failure).
**The steps below are kept as the record; do not run them again.** The five files reached `main` before the M23 code that uses them
([ADR 0203](../decisions/0203-m23s-five-migrations-land-on-main-before-the-code-that-reads-them-and-the-merge-comes-before-the-apply.md)).
No code on `main` reads the new tables, so **the merge comes first and the apply after it**, which reverses the order the
four sections below were written for. Where they differ, this section wins until M23's code is merged:

- the *named commit* is the merge commit on `main`, for both environments;
- one `migrate` run applies all five files and ends at version **60**, 60 rows;
- skip *The merge* of the `0057` section, and **skip the whole `app_provisioning` section**: that role is not created on
  preview or production, so no `regrole` read-back of it is run;
- in *If a step fails between the apply and the merge*, ignore every line about the merge: it has already happened, and no
  code reads the tables, so no mail is lost meanwhile. A read-back that disagrees still stops the session, and production
  is not started;
- `0056` makes every host lookup wait while it holds its locks, and `0060` makes writers of ten tables wait: choose a quiet
  moment, and end every open transaction first.

For each environment, **preview first, then production**, in one attended session, from a checkout of the merge commit,
with `MIGRATION_DATABASE_URL` set in the shell for that environment and never printed. Shown here for preview; on
production write `production` in its place.

1. Before: expect `behind` by five files, `0056` to `0060`, and exit 1; then exit 1 naming `0057` and `0060`.

   ```bash
   pnpm --filter @lemnaria/persistence run migrate:status preview
   ```

   ```bash
   pnpm --filter @lemnaria/persistence run migrate:attended-pending-check preview
   ```

2. As the owner in the SQL editor, the preflight queries of step 0 of the `0057` section, and these. Then `rollback;`.

   ```sql
   -- Expect null, null and 0: nothing of 0059 or 0060 exists, and no user trigger does.
   select to_regclass('public.organization_signups') as sign_ups,
     to_regprocedure('public.refuse_provisioning_insert_for_an_existing_organization()') as guard,
     (select count(*) from pg_trigger where not tgisinternal) as user_triggers;
   ```

3. Apply. Expect, command by command: exit 0 with the five files named as applied; `level` at 60 with exit 0; exit 0.

   ```bash
   pnpm --filter @lemnaria/persistence run migrate preview
   ```

   ```bash
   pnpm --filter @lemnaria/persistence run migrate:status preview
   ```

   ```bash
   pnpm --filter @lemnaria/persistence run migrate:attended-pending-check preview
   ```

4. Read `pg_default_acl` (step 1b of the `0057` section), then issue the grants of the `0057` section (two statements) and
   of the `0059` section (three), exactly as written there. No code needs them yet; without them the privilege tests, which
   read `DATABASE_URL`, fail on an environment that has the tables. **`0060` has no grant.**
5. Read back what the `0057` and `0059` sections list, and from the `0060` section **only the SQL block under
   "Quote the read-back, as the owner, after the apply"** (the ten triggers, the function, 60 and 60). Expect no
   `app_provisioning` role:

   ```sql
   select count(*) from pg_roles where rolname = 'app_provisioning'; -- expect 0
   ```

   Leave out everything the sections below ask for as `app_provisioning`. Without the role
   `migration-0060.provisioning-role.live.test.ts` **skips, and that is the expected result here**, and the
   `pg_auth_members` query fails because the role does not exist. The privilege tests of this merge hold three new cases,
   one for each table's exact grants. These land with M23, so leave them out too:
   - the cases named below that plan statements or read the host directory;
   - any test file named below that is not on `main`;
   - the settings restore step in `design-db-restore.md`.
6. Load a Lemnaria page: it is unchanged, the shop's phone included.

If a file fails, it is rolled back alone and the files before it stay applied. Drop nothing; write down the output.

## For `0057_create_organization_settings.sql` and `0058_create_platform_rate_limit_counters.sql` (M23 waves W2 and W3, added 2026-12-23)

**Applied on preview and production on 2026-12-26 by the section above, which replaces steps 0 to 3 there** (relayed).
Run first on the test database `lemn_conf_m23_test` (2026-12-23). The migrations,
both grants and the live files (the list at the end) ran there; the results are in
`docs/milestones/M23-owed-database-checks.md`.
Every statement here is for the owner, in one attended session per environment, **preview first, then production**:
steps 0 to 3 below are run on each. **The merge is not one of those steps**: it is made once, after steps 0 to 3 have
been run and quoted on preview **and** on production (*The merge*, below). The environment is named `preview` or
`production` in every command and is never a URL; `MIGRATION_DATABASE_URL` is set in your shell for that environment and
is never printed, pasted or written into the session record. The decisions are ADR 0197 decisions 2, 7, 9 and 13 and ADR
0096 decision 5. The plans are `docs/milestones/M23-W2-settings-and-languages-plan.md` (sections 5, 6.3 item 12 and 12)
and `docs/milestones/M23-W3-platform-ceiling-plan.md` (sections 5 and 12).

**What the files are.** `0057` is **attended**: it creates `organization_settings`, seeds two rows and turns row
security on, which the unattended screen refuses (it is in `ATTENDED_MIGRATIONS`). `0058` is unattended: it creates
`platform_rate_limit_counters`, `0007`'s shape under new names, with no organization and no row security. Neither file
is a `GRANT`; the two grants below are separate owner steps. `0056` (the host and id checks of M23's first wave) is
applied by the same run, because the runner applies every file the ledger lacks; step 0 checks what it will refuse.

**Nothing blocks a deploy that lacks them.** Read this before anything else. `migrate:attended-pending-check` runs only
in `.github/workflows/deploy.yml`, which is `workflow_dispatch` only. A merge to `main` is deployed by Vercel's Git
integration, which runs no migration check at all. So **no check anywhere refuses a merge that arrives before `0057`
and `0058` are applied.** The order below is the owner's written step, and it is the only protection. Code that reads
`organization_settings` on a database without it answers every read as unreadable, which hides the shop's phone; code
that counts with `platform_rate_limit_counters` on a database without it sends every mail uncounted with an error line
each, and the nightly prune answers 503 [src: the two migrations' own headers]. **Once wave W2b is in the merge,
unreadable settings also stop every organization's mail, Lemnaria's included**: a sender that cannot read whose mail it
is sends nothing (ADR 0202, W2b plan D5).

### The named commit

Every command below is run from **one checkout of one named commit of this branch**: the merge candidate, which the
coordinator tags. Write its name in the session record, check it out **before step 0**, and stay on it until step 3 is
quoted. Use the same commit on preview and on production. It is the `<applied commit>` of *The merge*, below. The commit
decides which files `migrate` applies and what `migrate:status` expects, so a command run from another checkout answers
about another schema.

### What each statement locks

Read this before step 0: it is why step 0 looks at open transactions. The levels are read from PostgreSQL's
documentation (`sql-altertable`, `sql-createindex`, `explicit-locking`, the current manual, fetched 2026-12-23), not
measured on a database. Quoted:

- *"An ACCESS EXCLUSIVE lock is acquired unless explicitly noted."* (ALTER TABLE)
- *"Although most forms of ADD table_constraint require an ACCESS EXCLUSIVE lock, ADD FOREIGN KEY requires only a SHARE
  ROW EXCLUSIVE lock. Note that ADD FOREIGN KEY also acquires a SHARE ROW EXCLUSIVE lock on the referenced table, in
  addition to the lock on the table on which the constraint is declared."* (ALTER TABLE)
- *"a standard index build locks out writes (but not reads) on the table until it's done."* (CREATE INDEX)
- *"ACCESS SHARE ... Conflicts with the ACCESS EXCLUSIVE lock mode only."* and *"SHARE ROW EXCLUSIVE ... Conflicts with
  the ROW EXCLUSIVE, SHARE UPDATE EXCLUSIVE, SHARE, SHARE ROW EXCLUSIVE, EXCLUSIVE, and ACCESS EXCLUSIVE lock modes."*
  (explicit locking)

| File | Statement | Table | Lock | Blocks while held |
| --- | --- | --- | --- | --- |
| `0056` | add check `..._host_alphabet` | `organization_domains` | ACCESS EXCLUSIVE | reads and writes |
| `0056` | add check `..._id_is_positive` | `organizations` | ACCESS EXCLUSIVE | reads and writes |
| `0056` | create unique index `..._one_canonical` | `organization_domains` | SHARE | writes, not reads |
| `0057` | `create table`, `references organizations` | `organizations` | SHARE ROW EXCLUSIVE (1) | writes, not reads |
| `0057` | the two seeds | `organizations`; the new table | ACCESS SHARE; ROW EXCLUSIVE | nothing that can run |
| `0057` | `enable`, `force`, `drop policy`, `create policy` | the new table | ACCESS EXCLUSIVE (2) | nothing at first apply (2) |
| `0058` | `create table`, `create index` | the new counter | none another session can see | nothing |

1. [inf] The manual states this level for ADD FOREIGN KEY and none for a `REFERENCES` inside `CREATE TABLE`; treat it as
   the same.
2. [inf] The manual states ACCESS EXCLUSIVE for ALTER TABLE unless noted, and no level for the two policy statements;
   treat them as the same. At the first apply the table is created in the same transaction, so no other session can see
   it. On a **re-run** (break-glass) it exists, and these statements block its readers until the transaction ends.

So **`0056` blocks reads of `organizations` and `organization_domains`**, and the host directory reads both tables on
every ask [src: both of `neon-organization-directory.ts`'s statements join `organization_domains` to `organizations`]:
while `0056`'s transaction holds them, every host lookup waits. The tables hold a handful of rows, so the transaction
itself is short [inf]. The danger is the wait for the lock. An `ACCESS EXCLUSIVE` request conflicts with every lock
mode, so it waits for every open transaction that has touched the table, a read included, and a request that arrives
while it waits queues behind it [inf: the manual's lock-conflict table, and the way a lock queue works; not measured
here]. That is why step 0 lists the open transactions and asks you to end your own. **The runner sets no `lock_timeout`
and no `statement_timeout`** [src: `grep` of `packages/persistence/src` for both finds only the CSP report statements],
so a blocked apply waits as long as the blocker lives, and the host lookups behind it wait too. `0057`'s foreign key
blocks writes to `organizations`, and nothing writes it in normal running.

### The order, per environment

**0. Preflight. Stop unless every line holds.** Run these as the owner role of the environment, in the SQL editor
session you use for owner steps, from the checkout of the named commit. **`0056` is M23's, not M18's**: M18 ends at
`0055`, and `0056` (the host and id checks) has been applied nowhere [src: `git ls-tree` of `fa02e61e` ends at `0055`;
`0056` is in the log only as `fd4b10eb`, "not applied anywhere"]. So a database that is ready for this section holds
`0001` to `0055`, and the runner in step 1 applies **three** files: `0056`, `0057` and `0058`.
(A checkout that also holds `0059` applies **four** and ends at version **59**: read the numbers of this section that
way, and read the `0059` section below first.)
`0057` carries a foreign
key to `organizations` (`0036`) and the canonical policy of `0054`, so M18 must be finished.

```bash
pnpm --filter @lemnaria/persistence run migrate:status <environment>
```

**Expect** the outcome `behind`, the sentence *"This database is behind by 3 migration(s):
0056_organization_host_and_id_checks.sql, 0057_create_organization_settings.sql,
0058_create_platform_rate_limit_counters.sql."*, and **exit 1** (a pending list is not level). A longer list means M18's
files are still pending, and the runner would apply them too (`docs/runbooks/m18-deploy-order.md` has its own order and
its own preflight).

The **organizations query**, the **tables query** and the **ledger query**:

```sql
-- Expect exactly two rows: 1 / platform / Consumer platform and 2 / lemnaria / Lemnaria, exactly. Expect count = 2.
select id, slug, display_name from public.organizations order by id;
select count(*) from public.organizations;
-- Expect both columns null: neither table exists yet.
select to_regclass('public.organization_settings') as settings_table, to_regclass('public.platform_rate_limit_counters') as platform_counter_table;
-- Expect highest = 55 and applied = 55: M18's migrations are in the ledger and 0056 is not.
select max(version) as highest, count(*) as applied from public.schema_migrations;
```

The **two `0056` queries**, which are what `0056` refuses a row for:

```sql
-- A host outside 0056's alphabet: expect no rows.
select organization_id, host from public.organization_domains where host !~ '^[a-z0-9_.-]+$';
-- More than one canonical host for one organization: expect no rows.
select organization_id, count(*) as canonical_hosts from public.organization_domains where is_canonical group by organization_id having count(*) > 1;
```

The **open-transactions query**:

```sql
-- Open transactions on this database, the oldest first. Expect no row with xact_start older than a minute, and none
-- whose state is 'idle in transaction'. A row with an empty state is one this role may not inspect: see below.
-- The query text is left out on purpose: it may hold a person's data.
select pid, usename, application_name, state, xact_start, now() - xact_start as open_for
from pg_stat_activity
where datname = current_database() and pid <> pg_backend_pid()
  and (xact_start is not null or state is null)
order by xact_start;
```

**Stop** if any of these holds:

- the ledger query's highest version is not 55;
- the tables query shows either table already existing (`create table if not exists` passes over a table of the same
  name, so a stray one would be accepted silently);
- the organizations query shows anything but those two organizations, or a display name other than the two above: `0057`
  copies each name into its seed with `on conflict do nothing`, so a wrong name has to be caught **before** the apply,
  and `{brand}` reads organization 2's afterwards, and step 3 expects both;
- the identity row of `m18-deploy-order.md` shows `rolbypassrls` false: the seeds set each organization's context
  themselves, so the apply does not depend on bypass, but the read-back in step 3 does not run honestly from a bound
  role;
- either of the two `0056` queries returns a row: `0056` would fail and roll back over it, and the runner would stop
  before `0057` and `0058`. The row is the owner's to correct. (`0056`'s third rule, an id of at least 1, is covered by
  the organizations query);
- the open-transactions query shows a transaction open for more than a minute, or any session `idle in transaction`:
  step 1 asks for locks that wait for it (see *What each statement locks*), and everything that asks for those tables
  queues behind the waiting statement;
- the open-transactions query shows a row whose `state` is empty and whose `usename` is `app_designs` or any role of
  ours: Postgres hides `state` and `xact_start` of a session this role may not inspect, so an open transaction there
  cannot be ruled out [inf: from the documentation of `pg_stat_activity`; not observed]. Ask again as a role that may
  read it. A row of the provider's own roles or with no `usename` is normal and stops nothing; write it down.

**End your own SQL editor session's transaction** (`rollback;`) before step 1 and leave none open while it runs: a
`begin;` left standing after a read holds a lock on the table it read.

**1. Apply, from the named commit, through the attended path.** From the checkout of *The named commit*, run:

```bash
pnpm --filter @lemnaria/persistence run migrate <environment>
pnpm --filter @lemnaria/persistence run migrate:status <environment>
```

The runner has no "up to" flag, so one run applies `0056`, `0057` and `0058` in that order, each in its own
transaction with its ledger row: each is either applied and recorded or neither. (`0057` is attended and `0056`,
`0058` are not; the runner applies all of them, the attended list only gates the pipeline.) `migrate:status` must then
show the ledger **level** at this checkout (version 58) and exit 0. Quote both outputs.

If the apply seems stuck, run the open-transactions query again from another session. Ending the runner (Ctrl-C) ends
its session, and the open transaction is rolled back with nothing recorded [inf]. Then find and end the blocker, and run
`migrate` again.

**1b. Before the grants, read `pg_default_acl`**, with the query of the `0009` section above. A default privilege grants
without anyone issuing it:

```sql
select defaclrole::regrole as creator, defaclnamespace::regnamespace as schema, defaclobjtype, defaclacl
from pg_default_acl;
```

No row is the expected answer. A row whose `defaclacl` names `app_designs` or `PUBLIC` for tables (`defaclobjtype =
'r'`) would reach both new tables without a grant: **stop**, and report it. (On Neon the rows of `cloud_admin` to
`neon_superuser`, for tables and sequences, are known and reach neither [src: the `0030` section of this runbook].)

**2. Both grants, as the owner role, exactly these two statements** (idempotent: a `GRANT` of a privilege already held
changes nothing and raises nothing):

```sql
GRANT SELECT ON TABLE public.organization_settings TO app_designs;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.platform_rate_limit_counters TO app_designs;
```

`organization_settings` takes **select only**: the application reads it, and no code the application role runs writes it
yet (provisioning and the settings editor get their own grants in their own waves). `platform_rate_limit_counters` takes
the four, because the prune deletes and a hit inserts and updates. **Never:** `TRUNCATE`, `REFERENCES`, `TRIGGER`,
`ALL`, `WITH GRANT OPTION`, anything to `PUBLIC`, anything on `ALL TABLES IN SCHEMA`. Add-only: nothing is revoked.

**3. Read back, as the owner. Quote every answer.** Each expectation below is the file's own text, so a different answer
means **stop**, delete nothing, and ask the owner.

```sql
-- Both tables exist: expect one row, with both columns true.
select to_regclass('public.organization_settings') is not null as settings_table, to_regclass('public.platform_rate_limit_counters') is not null as platform_counter_table;

-- Row security: expect t / t for organization_settings and f / f for platform_rate_limit_counters.
select relname, relrowsecurity, relforcerowsecurity from pg_class
where oid in ('public.organization_settings'::regclass, 'public.platform_rate_limit_counters'::regclass) order by relname;

-- Policy: expect exactly one row, organization_isolation, on organization_settings, and none on the platform counter.
select tablename, policyname, cmd, roles from pg_policies
where schemaname = 'public' and tablename in ('organization_settings', 'platform_rate_limit_counters');

-- The two rows, each read in its own organization's context, because the table is forced. The where clause is there
-- because a role that bypasses row security would otherwise answer both rows to both selects:
begin;
select set_config('app.org_id', '2', true);
select organization_id, locales, default_locale, display_name,
  uses_deployment_notification_address, uses_deployment_shop_phone, uses_deployment_origin
from public.organization_settings where organization_id = 2;
select set_config('app.org_id', '1', true);
select organization_id, display_name, uses_deployment_notification_address, uses_deployment_shop_phone, uses_deployment_origin
from public.organization_settings where organization_id = 1;
rollback;
```

Expect for organization 2: `{ro,ru}`, `ro`, display name **exactly `Lemnaria`**, and **all three** `uses_deployment_*`
flags **true**. Expect for organization 1: display name `Consumer platform` and all three flags false. If the role is
refused or shows no row, it is bound by row security and is not the owner the plan assumes: say so, and do not change a
policy to see a row.

```sql
-- Exactly two rows in total, from a role that bypasses row security (the identity row first): expect 2.
select count(*) from public.organization_settings;
select count(*) from public.organizations;

-- Privileges. Expect held = true on exactly five rows (settings select; platform select, insert, update and delete)
-- and false on the other five.
select 'settings select' as probe, has_table_privilege('app_designs', 'public.organization_settings', 'SELECT') as held
union all select 'settings insert', has_any_column_privilege('app_designs', 'public.organization_settings', 'INSERT')
union all select 'settings update', has_any_column_privilege('app_designs', 'public.organization_settings', 'UPDATE')
union all select 'settings delete', has_table_privilege('app_designs', 'public.organization_settings', 'DELETE')
union all select 'settings truncate', has_table_privilege('app_designs', 'public.organization_settings', 'TRUNCATE')
union all select 'platform select', has_table_privilege('app_designs', 'public.platform_rate_limit_counters', 'SELECT')
union all select 'platform insert', has_table_privilege('app_designs', 'public.platform_rate_limit_counters', 'INSERT')
union all select 'platform update', has_table_privilege('app_designs', 'public.platform_rate_limit_counters', 'UPDATE')
union all select 'platform delete', has_table_privilege('app_designs', 'public.platform_rate_limit_counters', 'DELETE')
union all select 'platform truncate', has_table_privilege('app_designs', 'public.platform_rate_limit_counters', 'TRUNCATE');
```

**Note, 2026-12-31:** once the grant of the `0063` section is issued, `settings update` reads `true`, so this block then
answers `held = true` on six rows and `false` on four.

Run `0031`'s column-level `PUBLIC` check with each table in place of `public.presets`: **expect no rows**. Then run the
privilege test file with `DATABASE_URL` set to the environment's application-role URL for that one invocation (from
`packages/persistence`, after `pnpm run build:deps`: `pnpm exec vitest run tests/application-role-privileges.test.ts`),
and quote its line `reached database "…" as role "…"`. These arms must have **run and passed, not skipped**:
*effectively holds no table privilege but select on public.organization_settings, and no insert or references column,
column privilege to PUBLIC or grant option, once it exists* (renamed 2026-12-31, see the `0063` section); *effectively
holds exactly select, insert, update and delete on public.platform_rate_limit_counters, and no truncate, column
privilege to PUBLIC or grant option, once it exists*; *can have the platform counter's upsert, prune and totals planned,
once the table exists*; and *reads the whole host directory with is_canonical, as the application role*. A skip means
the table is not on the database reached. Confirm
`designs` is unchanged by `has_table_privilege`, not by attempting a delete.

### The merge: once, after steps 0 to 3 are quoted on preview and on production

**This is not a step of a per-environment order.** A merge to `main` deploys production, whatever was done on preview
alone. Make it **once**, and only after steps 0 to 3 have been run **and quoted** on preview **and** on production.
Then, before it:

```bash
git diff <applied commit> <merge commit> -- packages/persistence/src/migrations
```

where `<applied commit>` is the commit of *The named commit*, which step 1 applied from (the same on both environments,
written in both session records) and `<merge commit>` is the one you are about to merge. **The answer must be empty.** A
changed byte in an applied file, a comment included, changes its checksum, and `migrate:status` then reads `diverged` on
both databases [src: `src/migration-plan.ts` refuses a changed checksum]. A new migration in that range is also not
empty: it is not applied anywhere yet, so stop and ask the owner. **Stop** on any output.

Then merge through the Git integration as `m18-deploy-order.md` step 2 does. Read back **production's** deployed
commit (Pre-check B there) and compare it with the merge commit. A merge deploys production only, so this cannot be
asked of preview: there, compare the branch's own preview deployment with the branch's last commit. After the deploy,
load a Lemnaria page and check that it still shows the shop's phone: an unreadable settings row hides it, so a missing
phone is the sign that the grant or the seed is wrong [inf: from the migration header; not observed].

### What an older checkout says once the ledger holds the two files

From the code (`src/migration-plan.ts`, `src/migrate.ts`, `src/migrate-status.ts`, `src/attended-pending-check.ts`) and
**not observed against a database**, because nothing was applied. The older checkout carries migrations up to `0055`
(`main` before the merge, and M18's last). The planner sees ledger versions 56, 57 and 58 with no file and refuses with
`MigrationSequenceError`, whose sentence is (the dash is the code's own):

> This checkout is older than the database. It carries migrations up to 55, and the database has already applied
> migration 56 ("0056_organization_host_and_id_checks.sql"), migration 57 ("0057_create_organization_settings.sql"),
> migration 58 ("0058_create_platform_rate_limit_counters.sql"). Nothing has been deleted and nothing is wrong with the
> database — this revision simply does not know about the newer migration. Migrate from the revision that matches the
> database, or roll the database forward deliberately.

A checkout from an earlier commit of this branch names the highest file it has instead of 55. Then:

- **`migrate:status`** prints the outcome `diverged`, then `MigrationSequenceError: ` and that sentence, and **exits
  1**. Only `level` exits 0, so an older checkout's status is red until the merge lands. That is expected, not damage.
- **`migrate:attended-pending-check`** (what `deploy.yml` runs) prints the same sentence after
  `[migrate:attended-pending] ` and **exits 1**: a ledger that is ahead is never read as "nothing pending". So **a
  `workflow_dispatch` deploy of the older commit refuses before `Migrate`**; that is the one gate that does hold, and it
  is a gate against redeploying old code, not against the merge.
- **`migrate`** from the older checkout applies **no migration**: its fast path (every file already applied) answers
  false because the plan throws, and the locked path then throws the same error on the first file, inside that file's
  transaction. That transaction has already taken the advisory lock and run `create table if not exists
  schema_migrations`, which is a no-op here; no migration statement runs. It prints `[migrate] MigrationSequenceError:
  …` and exits 1.
- **Any live test file of the older checkout** whose `beforeAll` runs the migrator fails the same way against a database
  that holds the files. Live suites reach the database `TEST_DATABASE_URL` names, or the one derived from `DATABASE_URL`
  (`tests/support/live-test-database.ts`); where that is the shared test database (`lemn-conf-v2-staging` in this
  runbook's own words), applying the files to it makes every older worktree's live suite refuse until it is rebased. Say
  so before applying there, and do it when no other branch is running live tests. Applying to preview or production
  alone does not touch a live suite that points at the test database.
- **Older application code is unaffected at run time.** `main`'s code names neither table [src: M18's code at `fa02e61e`
  contains neither name], so it keeps serving with the tables present. (It does not name `0056`'s constraints either.)

### A writer refuses a language named twice

The table's checks cannot hold a subquery, so **`organization_settings` accepts a language named twice** (`{ro,ro}`);
the store does not read such a row (it answers `unreadable` for that organization) and the settings validator in
`packages/persistence/src/organization-settings.ts`, which any writer goes through, refuses to accept one. Never insert
a settings row by hand in the console: a duplicate would pass the database and hide the shop's phone.

### If a step fails between the apply and the merge

Nothing is rolled back and nothing is dropped: **add-only**. Write down what you saw and stop; the owner decides.

- **The apply fails** (`migrate` exits 1 with `Migration "…" failed and was rolled back`): the failed file is not
  recorded and the database is unchanged by it. Read the message, fix nothing by hand, and report. Re-running is safe.
- **Some of the three applied and the rest did not**: `migrate:status` reads `behind` and lists what remains. Re-run
  `migrate` from the same commit.
- **A grant was missed or mistyped**: re-issue exactly the statement above (idempotent); never widen it to make a test
  pass. An extra privilege that was granted is revoked only by the owner, deliberately.
- **A read-back disagrees** (a flag false, a display name other than `Lemnaria`, a count other than 2): **do not
  merge.** The row is the owner's to correct, in an owner transaction that sets `app.org_id` first; record the before
  and after.
- **The merge was made first by mistake**: the symptoms are the ones in *Nothing blocks a deploy*. Decide with the owner
  between applying steps 0 to 3 at once on the environment that was merged and returning the deployment to the previous
  build. No row is written wrongly meanwhile, but **mail not sent in that window is not sent later by itself** (account
  mails, lead notices, that day's digest): list the contact requests and registrations of the window and handle them by
  hand.
- **Restoring**: the settings row has a restore step in `docs/runbooks/design-db-restore.md`, **never run** until its
  drill is.

### The live files

The files are `migration-0057.live.test.ts`, `neon-organization-settings-store.live.test.ts`,
`organization-settings-backup.live.test.ts`, `migration-0058.live.test.ts`,
`neon-platform-rate-limit-store.live.test.ts` and `platform-rate-limit-prune.live.test.ts` in
`packages/persistence/tests`, with the four guarded arms of step 3 in `application-role-privileges.test.ts`. Each is
**run on `lemn_conf_m23_test`, and passed**; the commands, in order, are in
`docs/milestones/M23-owed-database-checks.md`.

## For `0059_create_organization_signups.sql` (M23 wave W4, added 2026-12-23)

**Applied on preview and production on 2026-12-26 with its three grants** (relayed; section *`0056` to `0060`, merged ahead
of M23*). Run first on the test database `lemn_conf_m23_test` (2026-12-24). The migration, its
three grants and the tests that check it ran there; the results are in `docs/milestones/M23-owed-database-checks.md`.
The decision is ADR 0201
decisions 2, 4 and 6 with its note that the password is chosen at confirmation, and the owner's ruling that the terms
are accepted there too; the table is a further platform table of ADR 0197 decision 9.

**What the file is.** Unattended (the screen clears it, and it is not in `ATTENDED_MIGRATIONS`):
`organization_signups`, a platform table with no row security and no policy, a nullable `organization_id` that
references `organizations (id)` with no `on delete`, a check that a row expires within 168 hours of `created_at` (the
application role may write `expires_at` and not `created_at`, so a leaked credential cannot hold a name for ever; the
code's own rule stays 24 hours), and a partial unique index on the slug of unconsumed rows. It holds **no password, no
version of the terms and no column that could hold either**. A consumed row holds no address, which the table's own
two-way check enforces. Unlike `organization_settings` (*A writer refuses a language named twice*, above), it refuses
a language named twice, and a list that does not start at position 1, by a check of its own,
`organization_signups_locales_are_distinct`. It is a `create` and nothing else: no grant, no seed. Reserved names are
not refused by the table (the header says why): the sign-up form refuses them, and nothing in the database backs that.

**The apply is the one of the `0057` and `0058` section above, and it is not separate.** The runner has no "up to"
flag, so a checkout that holds `0059` applies the pending files through `0059` in one run, and `migrate:status` then
reads **level, version 59**. Only a database at `0055` has exactly four pending (`0056` to `0059`): a database further
behind has more, and the count is read from `migrate:status` before the run. Where that section says three files and
version 58, read the files through `0059` and 59 from a checkout that holds this file. Steps 0 and 1 of that section,
the named commit and *The merge* apply unchanged, with one line added to step 0:
`select to_regclass('public.organization_signups')` answers **null**. `create table if not exists` passes over a
table of the same name without a word, so a table that is already there is stopped for and reported, not applied
over. `0059` is unattended: it is not one of the files the attended-pending check waits for.

**Nothing blocks a deploy that lacks it.** As for `0057` and `0058`, no check anywhere refuses a merge that arrives
before `0059` is applied. **So apply it, with its grants, before the code that prunes sign-ups is deployed (M23 W4b-S4,
2026-12-25):** without them the nightly `/api/cron/prune-rate-limits` answers `503` with `SIGNUP_PRUNE_FAILED` and
writes `[signup] signup-prune-failed`, every night, though every counter is still pruned. The code that holds a sign-up
is not wired yet; once it is, every request of the sign-up form fails there too [inf: from the statements, which are
the only code that names the table]. Every live test suite that removes test organizations deletes from the table, so those need
it applied.

**The foreign key and its lock.** The key to `organizations` makes the table's creation take a lock on `organizations`
for the moment the table is made [inf: PostgreSQL takes SHARE ROW EXCLUSIVE on the referenced table when a key is
added, as the `0057` and `0058` section quotes; not measured here]. The table is new and empty, so the moment is
short, and step 0 of that section's open-transactions check already covers it.

**Deleting an organization.** The key has no `on delete`, so an organization with a consumed sign-up row cannot be
deleted until that row is: the prune is to delete a consumed row once its retention has passed (nothing calls it yet),
and an owner purge deletes the row first (`delete from public.organization_signups where organization_id = <id>`). A
purge written without that line fails with `23503` on `organization_signups_organization_id_fkey`.

### The grants, as the owner role, after the apply and before the code runs

Only `app_designs` (read `app_designs` as `app_m18` on M18's and M23's own test databases, as the section for `0036`
says of M18's), and exactly ADR 0201 decision 6 **without `password_hash` and `consent_version`**, which the table
does not have (a grant that named either would fail). `app_provisioning`'s grants on this table (decision 2: `SELECT`
of eleven columns, `UPDATE` of `consumed_at`, `organization_id`, `email` and `email_normal_form`) are **a separate,
later step**: the owner is asked before the role is created on any environment (ADR 0201, *Status*), and its grants are
in the `app_provisioning` section below. Nothing here grants it anything.

```sql
GRANT INSERT (id, token_hash, slug, display_name, email, email_normal_form, locales, default_locale, expires_at) ON TABLE public.organization_signups TO app_designs;
GRANT SELECT (slug, expires_at, consumed_at) ON TABLE public.organization_signups TO app_designs;
GRANT DELETE ON TABLE public.organization_signups TO app_designs;
```

The form can write a sign-up, read back whether a name is taken and whether a row is expired or consumed, and delete.
It **cannot** read an address, a token hash or an id, write `consumed_at`, `organization_id` or `created_at`, or
update a row. **Never:** `UPDATE` (any column), `TRUNCATE`, `REFERENCES`, `TRIGGER`, `ALL`, `WITH GRANT OPTION`,
`SELECT` of `email`, `email_normal_form`, `token_hash`, `id` or `organization_id`, anything to `PUBLIC`, anything on
`ALL TABLES IN SCHEMA`. Add-only: nothing is revoked. A `DELETE` grant cannot be limited by column or by age (a row
security policy could, and this table has none), so a leaked credential could delete pending sign-ups; the harm is a
repeated form (ADR 0201 decision 6).

Before them, read `pg_default_acl` with the query of step 1b of the `0057` and `0058` section: no row is the expected
answer, and a row naming `app_designs` or `PUBLIC` for tables would reach this table without a grant (**stop**,
report).

### Read back, as the owner. Quote every answer; a different one means stop and ask the owner

```sql
-- The table exists, with no row security and no policy: expect organization_signups, f, f, and no policy row.
select relname, relrowsecurity, relforcerowsecurity from pg_class where oid = 'public.organization_signups'::regclass;
select policyname from pg_policies where schemaname = 'public' and tablename = 'organization_signups';

-- Twelve columns, none called anything with "password" or "consent"; email, email_normal_form, consumed_at and
-- organization_id are the nullable ones; created_at alone has a default. Expect 12 rows and zero such rows.
select a.attname, format_type(a.atttypid, a.atttypmod) as type, not a.attnotnull as is_nullable, d.adbin is not null as has_default
from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
where a.attrelid = 'public.organization_signups'::regclass and a.attnum > 0 and not a.attisdropped order by a.attnum;

-- Sixteen constraints (thirteen checks, the primary key, the unique token hash and the key to organizations), the key with
-- no action on delete (confdeltype a), and three indexes: the primary key, the token hash and the partial slug index.
select conname, contype, confdeltype from pg_constraint
where conrelid = 'public.organization_signups'::regclass and contype in ('c', 'f', 'p', 'u') order by conname;
select indexname, indexdef from pg_indexes where schemaname = 'public' and tablename = 'organization_signups' order by indexname;

-- app_designs, column by column. Expect can_select true on slug, expires_at and consumed_at only; can_insert true on the
-- nine columns of the INSERT grant and false on created_at, consumed_at and organization_id; can_update false on all.
select a.attname,
  has_column_privilege('app_designs', 'public.organization_signups', a.attname, 'SELECT') as can_select,
  has_column_privilege('app_designs', 'public.organization_signups', a.attname, 'INSERT') as can_insert,
  has_column_privilege('app_designs', 'public.organization_signups', a.attname, 'UPDATE') as can_update
from pg_attribute a
where a.attrelid = 'public.organization_signups'::regclass and a.attnum > 0 and not a.attisdropped order by a.attnum;

-- Table level: expect true on DELETE alone (a column grant makes SELECT, INSERT and UPDATE false here), and false on
-- TRUNCATE and REFERENCES.
select 'delete' as probe, has_table_privilege('app_designs', 'public.organization_signups', 'DELETE') as held
union all select 'select', has_table_privilege('app_designs', 'public.organization_signups', 'SELECT')
union all select 'insert', has_table_privilege('app_designs', 'public.organization_signups', 'INSERT')
union all select 'update', has_table_privilege('app_designs', 'public.organization_signups', 'UPDATE')
union all select 'truncate', has_table_privilege('app_designs', 'public.organization_signups', 'TRUNCATE')
union all select 'references', has_table_privilege('app_designs', 'public.organization_signups', 'REFERENCES');
```

Run `0031`'s column-level `PUBLIC` check with this table in place of `public.presets`: **expect no rows**. Then run
`application-role-privileges.test.ts` as the `0057` and `0058` section says (the application-role URL, from
`packages/persistence`), and quote its line `reached database "…" as role "…"`. The arm *effectively holds exactly
delete, insert of the nine sign-up columns and select of slug, expires_at and consumed_at on
public.organization_signups, and no update, truncate, references, column privilege to PUBLIC or grant option, once it
exists* must have **run and passed, not skipped**: a skip means the table is not on the database reached. So must the
arm *can have the sign-up form's statements planned, once the table exists*, which plans the form's real statements
(the hold's delete and insert, the name's check and the prune) as the role, and shows the three grants are enough for
them.

### If a step fails

Nothing is rolled back and nothing is dropped: **add-only**. A mistyped or missed grant is re-issued exactly as
written above (idempotent), never widened to make a test pass; an extra privilege that was granted is revoked only by
the owner, deliberately. If the apply fails, the failed file is not recorded and the database is unchanged by it: read
the message, fix nothing by hand and report; running `migrate` again is safe.

## For `app_provisioning`, the role that creates new organizations, and its exact grants (M23 wave W4, added 2026-12-24)

**Created on the branch of the staging project that holds `lemn_conf_m23_test` (2026-12-24), with grants on that database
only, and not on preview or production.** A Neon role belongs to a branch, so it exists beside every database there and holds no grant of its own on the others, only what `PUBLIC` holds there (by default `CONNECT` and `TEMP`). ** The owner is
asked before it is created on either** (ADR 0201, *Status*: the acceptance of the record does not cover creating the role
or `PROVISIONING_DATABASE_URL`). The decision is ADR 0201 decisions 1 and 2, with the dated notes that take `password_hash`
and `consent_version` off `organization_signups`, and the one of 2026-12-24 that adds **`SELECT (xmin)` on
`organizations`**, which the guard of `0060` reads. The role is **add-only**
like every statement here: nothing below revokes, drops or alters a role that exists.

**What the role is.** A login with `NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT`, no membership in any role
and no object of its own. It inserts a new organization and that organization's first rows, in one transaction, and reads
and updates the pending sign-up it consumes. It holds **no `SELECT`, `UPDATE` or `DELETE` on any tenant table**. It does
not bypass row security, but it chooses its own `app.org_id`, so row security alone does not keep it out of an organization
that exists: the trigger of `0060` does (next section). **The owner's order is the one of the `0060` section: `0060`
first, then this role and its grants, then the hosts, then the variable.** The guard itself needs neither the role nor
the grants, because it names the role by a literal, so a database that has the role before it has `0060` is not wrong,
only unguarded until `0060` is applied.

### The role and its grants, as the owner role

The password is generated by you, held in your shell for the session, never printed, pasted or written into the session
record, and never shown here: `<generated>` stands for it. It becomes the one value of the connection string that is set as
`PROVISIONING_DATABASE_URL` (add-only, per environment) and is read by one module, the provisioning store.

```sql
CREATE ROLE app_provisioning LOGIN PASSWORD '<generated>' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT USAGE ON SCHEMA public TO app_provisioning;
GRANT USAGE ON SEQUENCE public.organizations_id_seq TO app_provisioning;
GRANT INSERT (id, slug, kind, display_name), SELECT (id, created_at, xmin) ON public.organizations TO app_provisioning;
GRANT INSERT (host, organization_id, kind, verified_at, is_canonical) ON public.organization_domains TO app_provisioning;
GRANT INSERT (organization_id, id, email, email_normal_form, email_verified_at, password_hash, role, locale, privacy_notice_version) ON public.accounts TO app_provisioning;
GRANT INSERT (organization_id, locales, default_locale, display_name, notification_address) ON public.organization_settings TO app_provisioning;
GRANT INSERT (organization_id, singleton, last_number) ON public.csp_report_cursor TO app_provisioning;
GRANT INSERT (organization_id, singleton, revision) ON public.catalogue_availability_head TO app_provisioning;
GRANT INSERT (organization_id, singleton, revision, defaults) ON public.kitchen_defaults TO app_provisioning;
GRANT INSERT (organization_id, id, sequence_number, texts, reviews, change_count) ON public.translation_versions TO app_provisioning;
GRANT INSERT (organization_id, singleton, revision, changes) ON public.translation_draft TO app_provisioning;
GRANT INSERT (organization_id, id, sequence_number, label, note, book, change_summary, change_count, published_by_account_id) ON public.price_book_versions TO app_provisioning;
GRANT INSERT (organization_id, singleton, revision, changes, base_version_id) ON public.price_book_draft TO app_provisioning;
GRANT SELECT (id, token_hash, slug, display_name, email, email_normal_form, locales, default_locale, expires_at, consumed_at, organization_id), UPDATE (consumed_at, organization_id, email, email_normal_form) ON public.organization_signups TO app_provisioning;
```

The last statement needs `organization_signups` (`0059`), and the settings statement needs `organization_settings`
(`0057`): both files are applied first. **`created_at` is read and never written, and `status`,
`is_fallback_for_unmapped_hosts` and the three `uses_deployment_` flags are left out of the grants on purpose**: their
defaults are then the only values the role can store, which is what makes an organization it creates active, not the
fallback and without the deployment's inbox, phone or links. **Never:** `SELECT`,
`UPDATE` or `DELETE` on a tenant table, `TRUNCATE`, `REFERENCES`, `TRIGGER`, `ALL`, `WITH GRANT OPTION`, `INSERT` on
`created_at`, `status`, `is_fallback_for_unmapped_hosts` or an `uses_deployment_` column, membership in any role, anything
to `PUBLIC`, anything on `ALL TABLES IN SCHEMA`. A grant on the sign-up table by column, as above, makes the table-level
`SELECT` and `UPDATE` false, which the read-back below expects.

Before them, read `pg_default_acl` with the query of step 1b of the `0057` and `0058` section: no row naming
`app_provisioning` or `PUBLIC` for tables or sequences is the expected answer, and a row that names either reaches the
tables without a grant (**stop**, report).

### Read back, as the owner. Quote every answer; a different one means stop and ask the owner

```sql
-- The role: expect rolcanlogin t; rolsuper, rolcreaterole, rolcreatedb, rolbypassrls, rolinherit all f.
select rolcanlogin, rolsuper, rolcreaterole, rolcreatedb, rolbypassrls, rolinherit from pg_roles where rolname = 'app_provisioning';
-- Expect one row at most, and none with the role as the member: it belongs to no role. (A PostgreSQL 16 or later server
-- also records the creating role as a member of the new one: that row, whose role is app_provisioning and whose member
-- is the creating role, with admin_option t, inherit_option f and set_option f, is expected, and is no membership of the
-- role's own. Measured so on lemn_conf_m23_test, 2026-12-24.)
select roleid::regrole as role, member::regrole as member, admin_option, inherit_option, set_option from pg_auth_members
where member = 'app_provisioning'::regrole or roleid = 'app_provisioning'::regrole;
-- Owns nothing: expect 0.
select (select count(*) from pg_class where relowner = 'app_provisioning'::regrole)
     + (select count(*) from pg_proc where proowner = 'app_provisioning'::regrole)
     + (select count(*) from pg_namespace where nspowner = 'app_provisioning'::regrole) as owned;

-- Every column privilege the role holds on a table of public, system columns included, as the server answers it. Expect
-- exactly 75 rows: 4 INSERT and 3 SELECT on organizations, 53 INSERT on the ten tenant and host tables
-- (5, 9, 5, 3, 3, 4, 6, 4, 9 and 5), 11 SELECT and 4 UPDATE on organization_signups; and no row for any other table.
select c.relname, a.attname, p.privilege
from pg_class c
join pg_attribute a on a.attrelid = c.oid and a.attnum <> 0 and not a.attisdropped
cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('REFERENCES')) as p (privilege)
where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
  and has_column_privilege('app_provisioning', c.oid, a.attnum, p.privilege)
order by c.relname, p.privilege, a.attnum;

-- The same, with the grant option: expect no row.
select c.relname, a.attname, p.privilege
from pg_class c
join pg_attribute a on a.attrelid = c.oid and a.attnum <> 0 and not a.attisdropped
cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('REFERENCES')) as p (privilege)
where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
  and has_column_privilege('app_provisioning', c.oid, a.attnum, p.privilege || ' WITH GRANT OPTION');

-- Whole-table privileges: expect no row (a column grant makes every one of these false).
select c.relname, p.privilege
from pg_class c
cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) as p (privilege)
where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
  and has_table_privilege('app_provisioning', c.oid, p.privilege);

-- Sequences and the schema: expect organizations_id_seq / USAGE and nothing else; then can_use t, can_create f,
-- can_create_in_database f.
select c.relname, p.privilege from pg_class c
cross join (values ('USAGE'), ('SELECT'), ('UPDATE')) as p (privilege)
where c.relnamespace = 'public'::regnamespace and c.relkind = 'S' and has_sequence_privilege('app_provisioning', c.oid, p.privilege);
select has_schema_privilege('app_provisioning', 'public', 'USAGE') as can_use,
       has_schema_privilege('app_provisioning', 'public', 'CREATE') as can_create,
       has_database_privilege('app_provisioning', current_database(), 'CREATE') as can_create_in_database;
```

Then run the live file as the role, from `packages/persistence`, with `TEST_DATABASE_URL` (the owner of the test database),
`DATABASE_URL` (the application role) and `PROVISIONING_DATABASE_URL` (this role) set in the shell for **one** test
database that this repository lists, and none of them printed:

```bash
pnpm exec vitest run tests/migration-0060.provisioning-role.live.test.ts
```

Quote the file's result line. Its first five tests, all sent **as the role itself** (the connection is exactly
`app_provisioning`; the exact column grants, system columns and the grant option included; no whole-table privilege, the
sequence and the schema; the tables it may insert into; and `42501` "permission denied" for every read, update and delete
of every tenant table, under no context and under Lemnaria's own, told apart from a row security refusal and from the
guard's `P0001` by code and message) **need no `0060`**: they run on a database with the role and its grants, and they
must have **run and passed, not skipped**. The other ten skip with the reason that `0060` is not applied.

### If a step fails

Nothing is rolled back and nothing is dropped: **add-only**. A mistyped or missed grant is re-issued exactly as written
above (idempotent), never widened to make a test pass; an extra privilege that was granted is revoked only by the owner,
deliberately, and the role is never made to bypass row security. A role that exists with another attribute, or another
grant, is **stopped for and reported**: `CREATE ROLE` fails on an existing name, and nothing here alters one.

## For `0060_guard_provisioning_inserts.sql` (M23 wave W4, added 2026-12-24)

**Applied on `lemn_conf_m23_test` only (2026-12-24, at `3fe0445c`, which freezes its bytes)**; the results are in
`docs/milestones/M23-owed-database-checks.md`. **Preview and production are the owner's, later.** The decision is ADR 0201 decision 5 with its dated note on the transaction id; the file's own header says
what it does and, in its own paragraph, what it does not protect.

**What the file is.** **Attended**: the repository's first function and first trigger, which the unattended screen does
not recognise (it is in `ATTENDED_MIGRATIONS`, so `migrate:attended-pending-check` holds the pipeline while it is pending
and the owner applies it in the one attended session). One function,
`public.refuse_provisioning_insert_for_an_existing_organization`, `SECURITY INVOKER` with an empty `search_path`, and a
`before insert for each row` trigger named `provisioning_insert_guard` on each of ten tables: `organization_domains`,
`accounts`, `organization_settings`, `csp_report_cursor`, `catalogue_availability_head`, `kitchen_defaults`,
`translation_versions`, `translation_draft`, `price_book_versions` and `price_book_draft`. When `current_user` is exactly
`app_provisioning` it refuses (`P0001`) a row unless the row's organization was created by this very transaction; for every
other role it returns the row at once. It grants nothing to any role by name (PostgreSQL gives `PUBLIC` `EXECUTE` on a new function; a trigger function cannot be called directly) and creates no role, and it applies on a database where the role
does not exist. It is re-runnable (`create or replace`, nothing dropped).

**The order, and why it is not negotiable.** `0060` is applied **before `PROVISIONING_DATABASE_URL` is set on any
deployment, and every host Lemnaria serves is mapped before that variable is set, too**:

1. Apply `0060` (below).
2. Create the role and issue its grants, if the owner has said yes (the section above), and read them back.
3. Map every host. The guard cannot stop the role from mapping a host that nobody has mapped yet to an organization it has
   just created (ADR 0201 decision 5, *What remains*), and the primary key of `organization_domains` is what protects a
   host that is mapped. So every host that serves Lemnaria on that deployment (the production domain or domains, the
   preview hosts, the tenant apex's own host if it serves a page) is in `organization_domains` **first**:
   `select host, organization_id, kind, is_canonical from public.organization_domains order by host;` is read, and each
   host the deployment answers is there.
4. Only then set `PROVISIONING_DATABASE_URL` (add-only, per environment).

**The apply is the one of the `0057` and `0058` section, and it is not separate.** The runner has no "up to" flag, so a
checkout that holds `0060` applies every file the ledger lacks through `0060`, in one run, and `migrate:status` then reads
**level, version 60**. A database at `0059` has exactly one pending file; a database further behind has more, and the count
is read from `migrate:status` before the run. Steps 0 and 1 of that section and its named commit apply unchanged, with these
lines added to step 0, **all expected as written**:

```sql
-- Expect null: no function of this name exists (create or replace would replace one silently).
select to_regprocedure('public.refuse_provisioning_insert_for_an_existing_organization()');
-- Expect 0: the repository has no trigger before this file, and a stray one is stopped for and reported.
select count(*) from pg_trigger where not tgisinternal;
-- Expect 59 and 59 on a database at 0059.
select max(version) as highest, count(*) as applied from public.schema_migrations;
```

**What it locks.** Creating a trigger takes a `SHARE ROW EXCLUSIVE` lock on its table. Measured on `lemn_conf_m23_test`
(PostgreSQL 18.7, 2026-12-24, in a transaction rolled back): after the file's statements, the session held
`ShareRowExclusiveLock` on `accounts`, `organization_domains` and `price_book_draft`, and on `organizations` nothing, because
the function reads that table only when it runs. That level **blocks every writer of the table and no reader** [inf: the
manual's lock-conflict table, quoted in the `0057` and `0058` section], and it is held on all ten tables until the one
transaction ends. The application writes `accounts` (registration) and, for staff, the price-book and translation tables
and the singletons, so a write to one of the ten waits while the apply runs; the apply is eleven statements and short. The danger is the wait to *get* the lock: it waits for every open transaction that
has written one of the ten tables, and a request that arrives while it waits queues behind it [inf: the manual's
lock-conflict table]. That is why the open-transactions query of step 0 is run, and none open for more than a minute is the
condition. **The runner sets no `lock_timeout`.**

**Quote the read-back, as the owner, after the apply:**

```sql
-- Ten rows, one per table: provisioning_insert_guard, enabled O, type 7 (row, before, insert), the function named above.
select c.relname, t.tgname, t.tgenabled, t.tgtype::int as type, t.tgfoid::regproc as function
from pg_trigger t join pg_class c on c.oid = t.tgrelid where not t.tgisinternal order by c.relname;
-- One row: prosecdef f (security invoker), proconfig {"search_path=\"\""}, returns trigger.
select prosecdef, proconfig, prorettype::regtype from pg_proc
where proname = 'refuse_provisioning_insert_for_an_existing_organization' and pronamespace = 'public'::regnamespace;
-- Expect 60 and 60.
select max(version) as highest, count(*) as applied from public.schema_migrations;
```

Then run `migration-0060.provisioning-role.live.test.ts` as the section above says, and **its ten guard arms must have run
and passed, not skipped**: the refusal of every guarded table for an existing organization (a planted one and Lemnaria's
own) and for a null `organization_id`, with `P0001`; the ten seeds of an organization the role has just made, accepted;
nine of them refused by row security (`42501`, "row-level security") under a foreign context and under none, and the host
map, which has no row security, accepting; the organization the owner commits with exactly the role's transaction instant
(`created_at = now()` true, written by this transaction false), refused with `P0001` — **a guard that compared only
`created_at` with `now()` would let it through**; and the owner and the application role unaffected. The census tests that
count migrations and attended files, and `application-role-privileges.test.ts`, are run as the sections above say. Two
more files must have **run and passed, not skipped**: `qa-m23-w4-0060.provisioning-role.live.test.ts` (savepoints, an old
`created_at`, attempts to disable the guard, a second apply) and, on its own,
`neon-provisioning-store.provisioning-role.live.test.ts`, which sends the real batch with the guard on.

**No role may be a member of `app_provisioning` that inherits its grants.** The guard compares `current_user`, so such a
role inserts under its own name, unguarded. Read back, now and after any later `GRANT ... TO`, expecting no row:
`select member::regrole from pg_auth_members where roleid = 'app_provisioning'::regrole and inherit_option;`

### If a step fails

Nothing is rolled back and nothing is dropped: **add-only**. If the apply fails, the failed file is not recorded and the
database is unchanged by it: read the message, fix nothing by hand and report; running `migrate` again is safe. **A guard
that refuses a legitimate provisioning batch fails that batch whole, and no organization is made**; the fix is a new
migration that replaces the function, never `ALTER TABLE … DISABLE TRIGGER`, a drop, or a grant to the role to get round it.
A trigger that is found disabled (`tgenabled` not `O`) is the owner's to report: while it is disabled the role can insert
into any organization its credential names. Look before the file is ever run again by hand: a
second run enables the trigger again without saying so. If sign-ups fail for no visible reason, look also at the role's own
defaults (`select rolconfig from pg_roles where rolname = 'app_provisioning'`, expected null) and at whether its password still works: the role can change both itself, and only the owner can put them back.

## For `0063_organization_settings_revision_and_shop_phone.sql` (M20 wave W4, added 2026-12-31)

**Nothing in this section has been run.** The statements are for the owner, in one attended session per environment,
**preview first, then production**. Name the environment `preview` or `production` in each command, never a URL.
`MIGRATION_DATABASE_URL` is set in your shell for that environment and is never printed, pasted or written into the
session record. The decisions are in ADR 0209 (Proposed), ADR 0203's order and ADR 0096 decision 5.

**What the file is.** It adds two columns to `organization_settings`: `revision` (`bigint not null default 1`, at least
1) and `shop_phone_e164` (`text`, nullable; `+`, then 7 to 15 digits that do not start with 0, and never
`+37300000000`). It is **attended** (it is in `ATTENDED_MIGRATIONS`): the unattended screen reads its inline `check (`
as a function call. The file is not a `GRANT`. It changes no row's existing value and no policy.

### The order

1. The schema-only pull request (the file, its tests and this section, with no code that reads either column) merges.
   Its checks migrate the shared test databases, so from its first run the file is frozen, and a checkout without it is
   refused by those databases ("checkout is older than the database"). Merge it the day its checks run.
2. Steps 0 to 4 below, on preview and then on production.
3. Only after the answers of both are quoted does the code that reads or writes either column merge. Code that reads a
   column the database lacks reads every organization's settings as unreadable, which hides the shop's phone and stops
   all mail, Lemnaria's included.

**Run steps 0 to 4 from the merge commit** of the schema pull request (ADR 0203 decision 2), the same one on preview and
on production, and write its name in the session record. An apply before the merge would make `migrate:status` read
`diverged` from every checkout of `main`. Between the merge and the apply, `migrate:attended-pending-check` refuses a
`workflow_dispatch` deploy. The deploy that Vercel makes of the merge runs no migration check, and needs none: that
commit holds no code that reads either column.

### 0. Preflight. Stop unless every line holds

The checkout is the merge commit, with nothing edited (`migrate` applies the files on disk, not the commit). The first
command must print the merge commit's name, and the second must print nothing:

```bash
git rev-parse HEAD
```

```bash
git status --porcelain
```

```bash
pnpm --filter @lemnaria/persistence run migrate:status <environment>
```

**Expect** the outcome `behind` by the one file `0063_organization_settings_revision_and_shop_phone.sql`, and exit 1.

```sql
-- Expect highest = 62 and applied = 62.
select max(version) as highest, count(*) as applied from public.schema_migrations;
-- Expect no row: `add column if not exists` passes over a column of the same name without a word.
select column_name from information_schema.columns
where table_schema = 'public' and table_name = 'organization_settings' and column_name in ('revision', 'shop_phone_e164');
-- Expect false: the application role updates nothing on this table yet.
select has_any_column_privilege('app_designs', 'public.organization_settings', 'UPDATE') as can_update;
```

Run the open-transactions query of the `0057` section, and end your own session's transaction (`rollback;`). `ALTER
TABLE` takes `ACCESS EXCLUSIVE` unless its documentation says otherwise (quoted in the `0057` section, *What each
statement locks*), the request path reads this table, and the runner sets no `lock_timeout`. So an open transaction that
has read the table delays the apply, and every later read waits behind it [inf: not measured, and the documentation was
not re-read for this section].

### 1. Apply

```bash
pnpm --filter @lemnaria/persistence run migrate <environment>
pnpm --filter @lemnaria/persistence run migrate:status <environment>
```

**Expect** the status `level` at version 63 and exit 0. Quote both outputs.

### 2. Read back the columns, as the owner. Quote every answer; a different one means stop

```sql
-- Two rows: revision | bigint | NO | 1, and shop_phone_e164 | text | YES | null.
select column_name, data_type, is_nullable, column_default from information_schema.columns
where table_schema = 'public' and table_name = 'organization_settings' and column_name in ('revision', 'shop_phone_e164')
order by column_name;
-- Two rows: the positive-revision check, and the phone's shape check naming '+37300000000'.
select conname, pg_get_constraintdef(oid) from pg_constraint
where conrelid = 'public.organization_settings'::regclass
  and conname in ('organization_settings_revision_positive', 'organization_settings_shop_phone_e164_shape')
order by conname;
-- From a role that bypasses row security. Expect both numbers equal, and at least 2.
select count(*) as all_rows, count(*) filter (where revision = 1 and shop_phone_e164 is null) as untouched_rows
from public.organization_settings;
```

### 3. The grant, as the owner role, exactly this statement

Read `pg_default_acl` first, as step 1b of the `0057` section says. The statement is idempotent.

Then read row security, read-only, just before the grant. A half-finished break-glass re-enable would otherwise make
the grant a cross-organization write. **Stop, and do not grant,** unless the first query returns `t` / `t` and the
second returns exactly one row, `organization_isolation`:

```sql
select relname, relrowsecurity, relforcerowsecurity from pg_class
where oid = 'public.organization_settings'::regclass;
select tablename, policyname, cmd, roles from pg_policies
where schemaname = 'public' and tablename = 'organization_settings';
```

```sql
GRANT UPDATE (locales, default_locale, display_name, notification_address, shop_phone_e164, revision) ON public.organization_settings TO app_designs;
```

`app_provisioning` gets nothing. No policy changes: `organization_isolation` already holds an update to the
organization's own row. **Never:** a table-level `UPDATE` (it would reach the three `uses_deployment_` flags, which are
the owner's alone), `organization_id`, a flag, `WITH GRANT OPTION`, or anything to `PUBLIC`. Add-only: nothing is
revoked.

### 4. Read back the grant. Quote every answer; a different one means stop

```sql
-- Exactly six rows: default_locale, display_name, locales, notification_address, revision, shop_phone_e164.
select attname from pg_attribute
where attrelid = 'public.organization_settings'::regclass and attnum > 0 and not attisdropped
  and has_column_privilege('app_designs', attrelid, attnum, 'UPDATE')
order by attname;
-- Expect true on the first row and false on the other four. The first is the `settings update` probe of the 0057
-- section, which read false until this grant.
select 'settings update, any column' as probe, has_any_column_privilege('app_designs', 'public.organization_settings', 'UPDATE') as held
union all select 'settings update, whole table', has_table_privilege('app_designs', 'public.organization_settings', 'UPDATE')
union all select 'settings update, grant option', has_any_column_privilege('app_designs', 'public.organization_settings', 'UPDATE WITH GRANT OPTION')
union all select 'settings insert', has_any_column_privilege('app_designs', 'public.organization_settings', 'INSERT')
union all select 'settings delete', has_table_privilege('app_designs', 'public.organization_settings', 'DELETE');
-- No row (the database has no such role), or one row with held = false.
select rolname, has_any_column_privilege(oid, 'public.organization_settings', 'UPDATE') as held
from pg_roles where rolname = 'app_provisioning';
```

The column-level `PUBLIC` check of the `0031` section, with `public.organization_settings` in place of `public.presets`,
expects no rows. The 75 rows of the `app_provisioning` read-back are unchanged: its grants name neither new column.

Then run the privilege test file with `DATABASE_URL` set to the environment's application-role URL for that one
invocation (from `packages/persistence`, after `pnpm run build:deps`:
`pnpm exec vitest run tests/application-role-privileges.test.ts`). These arms must have **run and passed, not skipped**:
*effectively holds no table privilege but select on public.organization_settings, and no insert or references column,
column privilege to PUBLIC or grant option, once it exists* and *may update exactly the six columns of
public.organization_settings that the settings editor writes, once 0063 has added them*. A third,
*leaves app_provisioning no update on public.organization_settings, whole table or column*, skips where the database has
no such role.

### The live file, on a listed test database only

`packages/persistence/tests/organization-settings-update.application-role.test.ts` proves which rows the application
role reaches, which columns it may name and what the table refuses. It needs `DATABASE_URL` (the application role) and
`MIGRATION_DATABASE_URL` (the owner) for one listed test database that holds `0063` and the grant, and it refuses any
other database. **Not run yet**: which database it runs on is the owner's to name.

### If a step fails

Nothing is rolled back and nothing is dropped: **add-only**. Write down what you saw and stop. A failed apply records
nothing and is safe to run again. A missed or mistyped grant is re-issued exactly as written, never widened to make a
test pass. A privilege that should not be there is revoked only by the owner, deliberately. A read-back that disagrees
means the code that reads these columns does not merge. Neither column is in the nightly export yet, and no code writes
either one until the settings editor ships.

## For `0064_create_credit_ledger_entries.sql`, `0065_create_credit_balances.sql` and the two payment tables (M22 wave W2, added 2027-01-01)

**Not ready to run.** Step 4 does not yet name the planning cases of the intent and event statements, which wave W2-E
writes and completes that step with. Until then, and until all four files are on `main`, do not run this section. Nothing
here has been run on any database.

Four tables, one grant step each, and one apply. The owner runs these statements, in one session for each environment,
**preview first, then production**.

**The order is merge, then apply, then grant, then read back** (M22 plan, D18). W2 merges as its own pull request, which
holds the migrations, the registries, the tests and the persistence stores, and no importer in `apps/web`. So `main` runs
the same whether the tables exist or not, and a test in `apps/web/tests` holds that. This is the order of the `0056` to
`0060` section, and not the order of the M21 section below.

**No later M22 merge that carries a caller (waves W3b, W4 and W5) is made until the four tables and their grants are
applied and read back on preview and on production** (the invariant of
[ADR 0204](../decisions/0204-m21s-two-migrations-are-applied-and-granted-on-preview-and-production-before-its-code-is-merged.md)).
A cron schedule in `apps/web/vercel.json` is a reader too.

**What the files are.** All are **attended**: each creates one table, turns row security on and forced, and creates the
policy `organization_isolation`. The unattended screen refuses those statements, so the files are in
`ATTENDED_MIGRATIONS`. No file holds a `GRANT`.

- `0064` creates `credit_ledger_entries`: one row for each grant, spend or reversal of an account's credits. The
  application role may add rows and read them, and never change or delete one.
- `0065` creates `credit_balances`: one row for each account that has a ledger entry.
- `0066` creates `payment_intents`: one row for each checkout, which a grant takes its credits and account from.
- `0067` creates `provider_events`: one row for each payment provider event, so that a repeat is recorded once.

Between the merge and the apply, `migrate:attended-pending-check` refuses a `workflow_dispatch` deploy of `main`, and
`migrate:status` reads `behind`. Vercel's Git deploys run no migration check and are unaffected.

### The named commit

Every command is run from **one checkout of the merge commit on `main`**. Write its name in the session record, and use
the same commit on preview and on production.

### The order, per environment

The commands are shown for preview. On production write `production` in their place. Name the environment in each
command, never a URL. Set `MIGRATION_DATABASE_URL` in your shell, and never print it, paste it or record it.

**0. Preconditions. Stop unless every line holds.**

- **The bytes were tested.** The coordinator names `<tested commit>`, a commit from which **all four** files of this
  section, `0064` to `0067`, were applied to the test database and tested there (M22 plan, D17). The coordinator quotes
  those results and the versions that database's `schema_migrations` records. **Stop** if any of the four is not among
  them: a file no database has run is not tested. This command prints nothing:

  ```bash
  git diff <tested commit> <named commit> -- :/packages/persistence/src/migrations
  ```

  Stop on any output. The `:/` matters: it reads the path from the top of the repository. Without it, the command prints
  nothing from any other folder, whatever changed.
- The checkout is the named commit with nothing edited: `git rev-parse HEAD` prints it and `git status --porcelain`
  prints nothing. `migrate` applies the files on disk, not the commit.
- The ledger is at 63. The runner has no "up to" flag: a pending earlier file would be applied in the same run, without
  its own section's preflight. **If the ledger is at 62, stop.** `0063` is pending. Run the `0063` section above from its
  own merge commit, `8cd53f3e`, never from this checkout: a run from here would apply this section's files too. Then come
  back to the named commit and start step 0 again.

  ```bash
  pnpm --filter @lemnaria/persistence run migrate:status preview
  ```

  Expect the database `behind` by exactly `0064_create_credit_ledger_entries.sql`, `0065_create_credit_balances.sql`,
  `0066_create_payment_intents.sql` and `0067_create_provider_events.sql`, and exit 1. **Stop** if any other file is
  named. A later file of another milestone on `main` is also applied by this run: ask the coordinator first.

  ```bash
  pnpm --filter @lemnaria/persistence run migrate:attended-pending-check preview
  ```

  Expect exit 1, naming the same files.

- **`0063`'s grant is issued.** The ledger shows that `0063` was applied, not that its grant was made. As the owner:

  ```sql
  -- Expect exactly six rows: default_locale, display_name, locales, notification_address, revision, shop_phone_e164.
  select attname from pg_attribute
  where attrelid = 'public.organization_settings'::regclass and attnum > 0 and not attisdropped
    and has_column_privilege('app_designs', attrelid, attnum, 'UPDATE')
  order by attname;
  ```

  **Stop** on any other answer, and finish steps 3 and 4 of the `0063` section first.

**1. Preflight, as the owner role.** First the identity row:

```sql
select current_user, r.rolbypassrls from pg_roles r where r.rolname = current_user;
```

**Stop** unless `rolbypassrls` is true. The new tables force row security, so a role that bypasses nothing reads 0 rows
from them and every count below would prove nothing.

```sql
-- Expect highest = 63 and applied = 63.
select max(version) as highest, count(*) as applied from public.schema_migrations;
-- Expect all four columns null: none of the tables exists yet.
select to_regclass('public.credit_ledger_entries') as ledger_table, to_regclass('public.credit_balances') as balance_table,
  to_regclass('public.payment_intents') as intent_table, to_regclass('public.provider_events') as event_table;
```

Then run the **open-transactions query** of step 1 of the M21 section below, and its five `designs` probes. Write the
five answers down. **Stop** if a table already exists (`create table if not exists` passes over a table of the same name,
so a stray one would be accepted silently), or if that query shows what its section says to stop on. End your own
transaction (`rollback;`) before step 2.

**2. Apply, from the named commit.**

```bash
pnpm --filter @lemnaria/persistence run migrate preview
```

Expect exit 0, naming the files of step 0 as applied. Then `migrate:status preview` must read **level** and exit 0, and
`migrate:attended-pending-check preview` must exit 0. Quote all three outputs. Each file is in its own transaction with
its ledger row, so each is applied and recorded, or neither.

**3. Read the default privileges for tables,** before any grant. A default privilege grants without anyone issuing it.

```sql
select d.defaclrole::regrole as creator, d.defaclnamespace::regnamespace as schema,
  case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end as grantee, a.privilege_type, a.is_grantable
from pg_default_acl d
cross join lateral aclexplode(d.defaclacl) as a
where d.defaclobjtype = 'r'
order by 1, 2, 3, 4;
```

No row is expected, except Neon's known rows, whose `creator` is `cloud_admin` and whose `grantee` is `neon_superuser`.
**Stop** on any other row, whoever it names.

**4. Run the privilege test before the grants.** From `packages/persistence`, after `pnpm run build:deps`, with
`DATABASE_URL` set to the environment's **application-role** URL for that one invocation:

```bash
pnpm exec vitest run tests/application-role-privileges.test.ts
```

Quote the line `reached database "…" as role "…"`. Never paste a URL. Write down which cases skipped. Expect these red,
with nothing held:

- *effectively holds exactly select and insert of seven columns on public.credit_ledger_entries, and no update, delete,
  truncate, references, column privilege to PUBLIC or grant option, once it exists*;
- *effectively holds exactly select, insert of three columns and update of balance and updated_at on
  public.credit_balances, and no delete, truncate, references, column privilege to PUBLIC or grant option, once it
  exists*;
- *effectively holds exactly select, insert of nine columns and update of status, provider_payment_id and updated_at on
  public.payment_intents, and no delete, truncate, references, column privilege to PUBLIC or grant option, once it
  exists*;
- *effectively holds exactly select and insert of four columns on public.provider_events, and no update, delete,
  truncate, references, column privilege to PUBLIC or grant option, once it exists*;
- the planning cases of W2's statements, refused `42501` (the ledger's from W2-C; the intent's and event's from W2-E).

*gives the provisioning role no privilege, table or column, on public.credit_ledger_entries or public.credit_balances,
where the role exists* and *gives the provisioning role no privilege, table or column, on public.payment_intents or
public.provider_events, where the role exists* are green, or skip where `app_provisioning` does not exist. The
e-mail-change case is red for the known reason stated in the M21 section. **Stop** if any other case is red, or an
exact-grant case shows anything held.

**4b. Read row security and the policy, as the owner, directly before the grants.** A grant on a table whose row
security is off, or whose policy is wider, reaches every organization's rows. Repeat this step before any grant that is
issued again.

```sql
select relname, relrowsecurity, relforcerowsecurity from pg_class
where oid in ('public.credit_ledger_entries'::regclass, 'public.credit_balances'::regclass,
  'public.payment_intents'::regclass, 'public.provider_events'::regclass)
order by relname;
select tablename, policyname, permissive, roles, cmd, qual, with_check from pg_policies
where schemaname = 'public'
  and tablename in ('credit_ledger_entries', 'credit_balances', 'payment_intents', 'provider_events')
order by tablename, policyname;
```

Expect `t` / `t` for all four tables, and exactly four policy rows, one for each table: `organization_isolation`,
`PERMISSIVE`, roles `{public}`, cmd `ALL`, and in both `qual` and `with_check` exactly this text:

```text
(organization_id = ( SELECT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::bigint AS "nullif"))
```

**Stop, and do not grant,** on any other answer.

**5. The grants, as the owner role, exactly these statements.** A `GRANT` of a privilege already held changes nothing.

```sql
GRANT SELECT ON TABLE public.credit_ledger_entries TO app_designs;
GRANT INSERT (organization_id, account_id, idempotency_key, kind, credits, reverses_key, effect_ref) ON TABLE public.credit_ledger_entries TO app_designs;
GRANT SELECT ON TABLE public.credit_balances TO app_designs;
GRANT INSERT (organization_id, account_id, balance), UPDATE (balance, updated_at) ON TABLE public.credit_balances TO app_designs;
GRANT SELECT ON TABLE public.payment_intents TO app_designs;
GRANT INSERT (organization_id, account_id, order_ref, provider, pack_id, credits, amount_minor, currency, status), UPDATE (status, provider_payment_id, updated_at) ON TABLE public.payment_intents TO app_designs;
GRANT SELECT ON TABLE public.provider_events TO app_designs;
GRANT INSERT (organization_id, provider, dedupe_key, event_status) ON TABLE public.provider_events TO app_designs;
```

- The ledger is append-only by privilege: no `UPDATE` and no `DELETE`.
- A spend locks its balance row, which needs an `UPDATE` privilege on the table; no key column is among the columns.
- An intent's `status`, `provider_payment_id` and `updated_at` move, and no column of its primary key. The payment id is
  part of the unique key, and the privilege does not stop a second change of it: only the code does.
- Provider events are added and read, and never changed or deleted.

**Never:** `DELETE` on any of the four, `TRUNCATE`, `REFERENCES`, `TRIGGER`, `ALL`, `WITH GRANT OPTION`, anything to
`PUBLIC`, anything on `ALL TABLES IN SCHEMA`, and **nothing to `app_provisioning`**: a new organization needs no row in
any of them. Add-only: nothing is revoked.

**6. Read back, as the owner. Quote every answer. A different answer means stop**: delete nothing and tell the
coordinator. Run the identity row of step 1 first.

```sql
-- Expect one row with all four columns true. The ledger is level with the checkout, as step 2 showed.
select to_regclass('public.credit_ledger_entries') is not null as ledger_table,
  to_regclass('public.credit_balances') is not null as balance_table,
  to_regclass('public.payment_intents') is not null as intent_table,
  to_regclass('public.provider_events') is not null as event_table;

-- Row security: expect t / t for all four tables.
select relname, relrowsecurity, relforcerowsecurity from pg_class
where oid in ('public.credit_ledger_entries'::regclass, 'public.credit_balances'::regclass,
  'public.payment_intents'::regclass, 'public.provider_events'::regclass)
order by relname;

-- Policy: expect the four rows of step 4b, with the same permissive, roles, cmd, qual and with_check.
select tablename, policyname, permissive, roles, cmd, qual, with_check from pg_policies
where schemaname = 'public'
  and tablename in ('credit_ledger_entries', 'credit_balances', 'payment_intents', 'provider_events')
order by tablename, policyname;

-- Indexes: expect exactly six, credit_balances_pkey, credit_ledger_entries_one_reversal_per_grant (unique, on
-- (organization_id, account_id, reverses_key), where kind = 'reversal'), credit_ledger_entries_pkey,
-- payment_intents_pkey, payment_intents_provider_payment_id_is_unique (unique, on (provider, provider_payment_id)) and
-- provider_events_pkey (unique, on (provider, dedupe_key)).
select tablename, indexname, indexdef from pg_indexes
where schemaname = 'public'
  and tablename in ('credit_ledger_entries', 'credit_balances', 'payment_intents', 'provider_events')
order by indexname;

-- Columns: expect twenty-nine rows. credit_balances: organization_id bigint | account_id text | balance bigint |
-- updated_at timestamp with time zone, default now(). credit_ledger_entries: organization_id bigint | account_id text |
-- idempotency_key text | kind text | credits integer | reverses_key text | effect_ref text |
-- created_at timestamp with time zone, default now(). payment_intents: organization_id bigint | account_id text |
-- order_ref text | provider text | pack_id text | credits integer | amount_minor bigint | currency text |
-- status text | provider_payment_id text | created_at timestamp with time zone, default now() |
-- updated_at timestamp with time zone, default now(). provider_events: organization_id bigint | provider text |
-- dedupe_key text | event_status text | received_at timestamp with time zone, default now().
-- not_null is false on reverses_key, effect_ref and provider_payment_id alone.
select c.relname as table_name, a.attname as column_name, format_type(a.atttypid, a.atttypmod) as column_type,
  a.attnotnull as not_null, pg_get_expr(d.adbin, d.adrelid) as column_default
from pg_attribute a
join pg_class c on c.oid = a.attrelid
left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
where a.attrelid in ('public.credit_ledger_entries'::regclass, 'public.credit_balances'::regclass,
    'public.payment_intents'::regclass, 'public.provider_events'::regclass)
  and a.attnum > 0 and not a.attisdropped
order by c.relname, a.attnum;

-- Check, primary, unique and foreign keys: expect exactly these thirty-one names, and no key to accounts. Read each
-- definition against its migration file.
--   credit_balances_account_id_shape, credit_balances_balance_is_safe, credit_balances_organization_id_fkey,
--   credit_balances_pkey, credit_ledger_entries_account_id_shape, credit_ledger_entries_credits_in_range,
--   credit_ledger_entries_effect_ref_on_spends_only, credit_ledger_entries_effect_ref_shape,
--   credit_ledger_entries_idempotency_key_shape, credit_ledger_entries_kind_is_known,
--   credit_ledger_entries_organization_id_fkey, credit_ledger_entries_pkey,
--   credit_ledger_entries_reverses_key_on_reversals_only, credit_ledger_entries_reverses_key_shape,
--   payment_intents_account_id_shape, payment_intents_amount_minor_in_range, payment_intents_credits_in_range,
--   payment_intents_currency_shape, payment_intents_order_ref_shape, payment_intents_organization_id_fkey,
--   payment_intents_pack_id_shape, payment_intents_pkey, payment_intents_provider_payment_id_is_unique,
--   payment_intents_provider_payment_id_shape, payment_intents_provider_shape, payment_intents_status_is_known,
--   provider_events_dedupe_key_shape, provider_events_event_status_is_known,
--   provider_events_organization_id_fkey, provider_events_pkey, provider_events_provider_shape
select conrelid::regclass as table_name, conname, contype, pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid in ('public.credit_ledger_entries'::regclass, 'public.credit_balances'::regclass,
    'public.payment_intents'::regclass, 'public.provider_events'::regclass)
  and contype in ('c', 'f', 'p', 'u')
order by conrelid::regclass::text, conname;

-- No rows yet: expect 0, 0, 0 and 0.
select (select count(*) from public.credit_ledger_entries) as ledger_rows,
  (select count(*) from public.credit_balances) as balance_rows,
  (select count(*) from public.payment_intents) as intent_rows,
  (select count(*) from public.provider_events) as event_rows;
```

The privilege probes. A column grant does not make `has_table_privilege(…, 'INSERT')` or `'UPDATE'` true. Expect
`held = true` on exactly **ten** rows (ledger select, ledger insert any column, balance select, balance insert any
column, balance update any column, intent select, intent insert any column, intent update any column, event select,
event insert any column), and false on the other twenty-four:

```sql
select 'ledger select' as probe, has_table_privilege('app_designs', 'public.credit_ledger_entries', 'SELECT') as held
union all select 'ledger insert (table)', has_table_privilege('app_designs', 'public.credit_ledger_entries', 'INSERT')
union all select 'ledger insert (any column)', has_any_column_privilege('app_designs', 'public.credit_ledger_entries', 'INSERT')
union all select 'ledger update (any column)', has_any_column_privilege('app_designs', 'public.credit_ledger_entries', 'UPDATE')
union all select 'ledger delete', has_table_privilege('app_designs', 'public.credit_ledger_entries', 'DELETE')
union all select 'ledger truncate', has_table_privilege('app_designs', 'public.credit_ledger_entries', 'TRUNCATE')
union all select 'ledger references (any column)', has_any_column_privilege('app_designs', 'public.credit_ledger_entries', 'REFERENCES')
union all select 'ledger trigger', has_table_privilege('app_designs', 'public.credit_ledger_entries', 'TRIGGER')
union all select 'balance select', has_table_privilege('app_designs', 'public.credit_balances', 'SELECT')
union all select 'balance insert (table)', has_table_privilege('app_designs', 'public.credit_balances', 'INSERT')
union all select 'balance insert (any column)', has_any_column_privilege('app_designs', 'public.credit_balances', 'INSERT')
union all select 'balance update (table)', has_table_privilege('app_designs', 'public.credit_balances', 'UPDATE')
union all select 'balance update (any column)', has_any_column_privilege('app_designs', 'public.credit_balances', 'UPDATE')
union all select 'balance delete', has_table_privilege('app_designs', 'public.credit_balances', 'DELETE')
union all select 'balance truncate', has_table_privilege('app_designs', 'public.credit_balances', 'TRUNCATE')
union all select 'balance references (any column)', has_any_column_privilege('app_designs', 'public.credit_balances', 'REFERENCES')
union all select 'balance trigger', has_table_privilege('app_designs', 'public.credit_balances', 'TRIGGER')
union all select 'intent select', has_table_privilege('app_designs', 'public.payment_intents', 'SELECT')
union all select 'intent insert (table)', has_table_privilege('app_designs', 'public.payment_intents', 'INSERT')
union all select 'intent insert (any column)', has_any_column_privilege('app_designs', 'public.payment_intents', 'INSERT')
union all select 'intent update (table)', has_table_privilege('app_designs', 'public.payment_intents', 'UPDATE')
union all select 'intent update (any column)', has_any_column_privilege('app_designs', 'public.payment_intents', 'UPDATE')
union all select 'intent delete', has_table_privilege('app_designs', 'public.payment_intents', 'DELETE')
union all select 'intent truncate', has_table_privilege('app_designs', 'public.payment_intents', 'TRUNCATE')
union all select 'intent references (any column)', has_any_column_privilege('app_designs', 'public.payment_intents', 'REFERENCES')
union all select 'intent trigger', has_table_privilege('app_designs', 'public.payment_intents', 'TRIGGER')
union all select 'event select', has_table_privilege('app_designs', 'public.provider_events', 'SELECT')
union all select 'event insert (table)', has_table_privilege('app_designs', 'public.provider_events', 'INSERT')
union all select 'event insert (any column)', has_any_column_privilege('app_designs', 'public.provider_events', 'INSERT')
union all select 'event update (any column)', has_any_column_privilege('app_designs', 'public.provider_events', 'UPDATE')
union all select 'event delete', has_table_privilege('app_designs', 'public.provider_events', 'DELETE')
union all select 'event truncate', has_table_privilege('app_designs', 'public.provider_events', 'TRUNCATE')
union all select 'event references (any column)', has_any_column_privilege('app_designs', 'public.provider_events', 'REFERENCES')
union all select 'event trigger', has_table_privilege('app_designs', 'public.provider_events', 'TRIGGER');
```

The columns, one by one. Expect exactly **twenty-eight rows**: balance `INSERT` on `account_id`, `balance` and
`organization_id`; balance `UPDATE` on `balance` and `updated_at`; ledger `INSERT` on `account_id`, `credits`,
`effect_ref`, `idempotency_key`, `kind`, `organization_id` and `reverses_key`; intent `INSERT` on `account_id`,
`amount_minor`, `credits`, `currency`, `order_ref`, `organization_id`, `pack_id`, `provider` and `status`; intent
`UPDATE` on `provider_payment_id`, `status` and `updated_at`; event `INSERT` on `dedupe_key`, `event_status`,
`organization_id` and `provider`:

```sql
select c.relname, a.attname, p.privilege
from pg_attribute a
join pg_class c on c.oid = a.attrelid
cross join (values ('INSERT'), ('UPDATE')) as p (privilege)
where a.attrelid in ('public.credit_ledger_entries'::regclass, 'public.credit_balances'::regclass,
    'public.payment_intents'::regclass, 'public.provider_events'::regclass)
  and a.attnum > 0 and not a.attisdropped
  and has_column_privilege('app_designs', a.attrelid, a.attnum, p.privilege)
order by c.relname, p.privilege, a.attname;
```

Every grantee the four tables hold, by table and by column. Neither query filters a grantee out, so a role that nobody
meant to grant to shows up. The only grantees are the table's owner and `app_designs`, and no row of either query has
`is_grantable` true.

By table. The owner's rows have `is_owner` true, and their number depends on the server version. Besides them expect
exactly **four** rows: `app_designs`, `SELECT`, on each table.

```sql
select c.relname, case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end as grantee,
  a.grantee = c.relowner as is_owner, a.privilege_type, a.is_grantable
from pg_class c
cross join lateral aclexplode(c.relacl) as a
where c.oid in ('public.credit_ledger_entries'::regclass, 'public.credit_balances'::regclass,
    'public.payment_intents'::regclass, 'public.provider_events'::regclass)
order by c.relname, grantee, a.privilege_type;
```

By column. Expect exactly **twenty-eight** rows, the columns and privileges that the `has_column_privilege` query lists,
each with the grantee `app_designs`.

```sql
select c.relname, att.attname, case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end as grantee,
  a.privilege_type, a.is_grantable
from pg_attribute att
join pg_class c on c.oid = att.attrelid
cross join lateral aclexplode(att.attacl) as a
where att.attrelid in ('public.credit_ledger_entries'::regclass, 'public.credit_balances'::regclass,
    'public.payment_intents'::regclass, 'public.provider_events'::regclass)
order by c.relname, grantee, a.privilege_type, att.attname;
```

`app_provisioning` holds nothing. Expect **no row** where the role does not exist, and four rows with `holds_something`
false where it does:

```sql
select r.rolname, t.relation,
  has_table_privilege(r.rolname, t.relation, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
  or has_any_column_privilege(r.rolname, t.relation, 'SELECT, INSERT, UPDATE, REFERENCES') as holds_something
from pg_roles r
cross join (values ('public.credit_ledger_entries'), ('public.credit_balances'), ('public.payment_intents'),
  ('public.provider_events')) as t (relation)
where r.rolname = 'app_provisioning';
```

**7. Run the privilege test again**, as in step 4. The red cases of step 4 must now have **run and passed, not skipped**.
**Stop** on any red but the known e-mail-change case. Then run the five `designs` probes again, expect the same five
answers, and load a Lemnaria page.

### If a step fails

Nothing is rolled back by hand and nothing is dropped: **add-only**. Write down what you saw, stop and tell the
coordinator. A missed or mistyped grant is re-issued exactly as written, never widened to make a test pass, and only
after step 4b has been repeated and matches. A privilege that should not be there is revoked only by the owner,
deliberately. While a read-back disagrees, no caller of these tables merges.

**A failed apply.** Each file commits alone, with its own ledger row. The file that failed leaves nothing. The files
applied before it in the same run **stay applied and recorded**. To resume, once the cause is understood:

1. Run `migrate:status` from the same named commit. It names only the files still pending.
2. Run steps 0 and 1 again with that answer: the ledger is at the last recorded version, each recorded file's table
   exists, and no table of a pending file does. **Stop** on anything else.
3. Run `migrate` again, from the same named commit. Issue no grant until the status reads **level**.

### Not in the nightly export

None of the four tables is in the nightly export (M22 plan, D19): during L5 the credits come from the mock provider and
carry no money. The tables join a backup before a real provider takes money.

## For `0061_create_daily_allowance_usage.sql` and `0062_create_account_premium_passes.sql` (M21 wave W3, added 2026-12-26)

**Done on preview and production, 2026-12-28** [relayed by the session that ran it; not re-checked here]: both ledgers at
62, the three grants issued and read back, the privilege test 111 passed, 1 skipped (no `app_provisioning` role) and 1
failed (the known e-mail-change case) on both. The code is merged as `b5eaa554`. The steps below are kept as the record.

**First run on the test database.** On 2026-12-26 the coordinator ran the apply, the grants and the read-backs on
`lemn_conf_m21_test`, with the role `app_m18`, and every answer matched (section 7 of
`docs/milestones/done/M21-W3-tables-plan.md`).

You run these statements yourself, in one session for each environment, **preview first, then production**. Steps 0 to 7
are run on each. **The merge is not one of those steps.** It is made once, after steps 0 to 7 are quoted on both
environments (*The merge*, below).

Name the environment `preview` or `production` in each command. Never use a URL. Set `MIGRATION_DATABASE_URL` in your
shell for that environment, and never print it, paste it or write it into the session record.

**The order is apply, then grant, then merge.** This is the order of the `0057` section above. It is **not** the order of
the `0056` to `0060` section. That section merges first, because no code on `main` reads M23's tables. M21's merge
carries two readers: the nightly prune route, whose schedule is in `apps/web/vercel.json`, and from wave W4 the mint of
organization 1. So the tables must exist, and the grants must be held, before the merge
([ADR 0204](../decisions/0204-m21s-two-migrations-are-applied-and-granted-on-preview-and-production-before-its-code-is-merged.md)).

**No branch may carry the `vercel.json` entry, or any reader of either table, onto `main` before the apply.** That
includes an early pull request that holds only the schema.

**What the files are.** Both are **attended**. Each creates one table, turns row security on and forced, and creates the
policy `organization_isolation`. The unattended screen refuses those statements, so both files are in
`ATTENDED_MIGRATIONS`. Neither file holds a `GRANT`. The three grants below are separate steps by you.

- `0061` creates `daily_allowance_usage`: one row for each account and UTC day. It counts the new kitchens the account
  started that day.
- `0062` creates `account_premium_passes`: one row for each account that holds a premium pass. No code writes it yet.

**Nothing blocks a deploy that lacks them.** Read this before anything else.

- `migrate:attended-pending-check` runs only in `.github/workflows/deploy.yml`, which is `workflow_dispatch` only.
- A merge to `main` is deployed by Vercel's Git integration. It runs no migration check.
- So no check anywhere refuses a merge that comes before the apply. The order below is the only protection.
- Without the tables or the grants, the nightly prune answers `503` with `DAILY_ALLOWANCE_PRUNE_FAILED` every night. Once
  wave W4 is in the merge, every spend is a store error, and the mint of organization 1 refuses. Consumers then get no
  new kitchen. Lemnaria is unaffected.

### The named commit

Every command below is run from **one checkout of one named commit**: the merge candidate, which the coordinator names.
Write its name in the session record. Check it out **before step 0**. Stay on it until step 7 is quoted. Use the same
commit on preview and on production. It is the `<applied commit>` of *The merge*, below.

The commit decides which files `migrate` applies and what `migrate:status` expects. A command run from another checkout
answers about another schema.

### What each statement locks

Read this before step 0. It is why step 1 looks at open transactions. The levels are read from PostgreSQL's
documentation, not measured on a database. The `0057` section quotes the manual.

| File | Statement | Table | Lock | Blocks while held |
| --- | --- | --- | --- | --- |
| `0061` | `create table`, `references organizations` | `organizations` | SHARE ROW EXCLUSIVE (1) | writes, not reads |
| `0061` | `create index` | the new table | none another session can see | nothing |
| `0061` | `enable`, `force`, `drop policy`, `create policy` | the new table | ACCESS EXCLUSIVE (2) | nothing at the first apply |
| `0062` | `create table`, `references organizations` | `organizations` | SHARE ROW EXCLUSIVE (1) | writes, not reads |
| `0062` | `enable`, `force`, `drop policy`, `create policy` | the new table | ACCESS EXCLUSIVE (2) | nothing at the first apply |

1. [inf] The manual states this level for ADD FOREIGN KEY and none for a `REFERENCES` inside `CREATE TABLE`. Treat it as
   the same. Nothing writes `organizations` in normal running, so the wait is short.
2. [inf] The manual states ACCESS EXCLUSIVE for ALTER TABLE unless noted, and no level for the two policy statements.
   Treat them as the same. At the first apply the table is created in the same transaction, so no other session can see
   it. On a re-run (break-glass) the table exists, and these statements block its readers until the transaction ends.

The runner sets no `lock_timeout` and no `statement_timeout`. A blocked apply waits as long as the blocker lives. So
end every open transaction first, and choose a quiet moment.

### The order, per environment

The commands are shown for preview. On production write `production` in their place.

**0. Preconditions. Stop unless every line holds.**

- **The bytes were tested.** Section 7 of the plan is green on `lemn_conf_m21_test`, and its results are quoted. This
  command prints nothing:

  ```bash
  git diff <tested commit> <named commit> -- :/packages/persistence/src/migrations
  ```

  The coordinator gives you `<tested commit>`. Stop on any output. The `:/` matters: it reads the path from the top of
  the repository. Without it, the command prints nothing from any other folder, whatever changed.

- **The checkout is the named commit, with nothing edited.** `migrate` applies the files on disk, not the commit. The
  first command must print the named commit, and the second must print nothing:

  ```bash
  git rev-parse HEAD
  ```

  ```bash
  git status --porcelain
  ```

- **The milestone's local gates** (`pnpm check` and `pnpm ci:local`) are quoted on the named commit.
- **The ledger is at 60.** Migrations `0056` to `0060` must already be applied, by the section *`0056` to `0060`, merged
  ahead of M23*, above. The status command must read `behind` by exactly two files:

  ```bash
  pnpm --filter @lemnaria/persistence run migrate:status preview
  ```

  Expect: *"This database is behind by 2 migration(s): 0061_create_daily_allowance_usage.sql,
  0062_create_account_premium_passes.sql."* and **exit 1**. If it reads 55 instead, **stop** and run that section first.
  The runner has no "up to" flag. One run would apply all seven files under the wrong section's preflight.

  ```bash
  pnpm --filter @lemnaria/persistence run migrate:attended-pending-check preview
  ```

  Expect **exit 1**, naming `0061` and `0062`.

**1. Preflight, as the owner role,** in the SQL editor session you use for owner steps. First the identity row:

```sql
select current_user, r.rolbypassrls from pg_roles r where r.rolname = current_user;
```

**Stop** unless `rolbypassrls` is true. Both new tables force row security. A role that bypasses nothing reads 0 rows
from them, so every count below would prove nothing.

```sql
-- Expect highest = 60 and applied = 60.
select max(version) as highest, count(*) as applied from public.schema_migrations;
-- What the application role holds on designs. Write down these five answers. Step 7 expects the same five.
select 'designs select' as probe, has_table_privilege('app_designs', 'public.designs', 'SELECT') as held
union all select 'designs insert', has_table_privilege('app_designs', 'public.designs', 'INSERT')
union all select 'designs update', has_table_privilege('app_designs', 'public.designs', 'UPDATE')
union all select 'designs delete', has_table_privilege('app_designs', 'public.designs', 'DELETE')
union all select 'designs truncate', has_table_privilege('app_designs', 'public.designs', 'TRUNCATE');
-- Expect both columns null: neither table exists yet.
select to_regclass('public.daily_allowance_usage') as usage_table, to_regclass('public.account_premium_passes') as pass_table;
```

The **open-transactions query**:

```sql
-- Open transactions on this database, the oldest first. Expect no row with xact_start older than a minute, and none
-- whose state is 'idle in transaction'. A row with an empty state is one this role may not inspect: see below.
-- The query text is left out on purpose: it may hold a person's data.
select pid, usename, application_name, state, xact_start, now() - xact_start as open_for
from pg_stat_activity
where datname = current_database() and pid <> pg_backend_pid()
  and (xact_start is not null or state is null)
order by xact_start;
```

**Stop** if any of these holds:

- the ledger query's highest version is not 60;
- either table already exists (`create table if not exists` passes over a table of the same name, so a stray one would be
  accepted silently);
- the open-transactions query shows a transaction open for more than a minute, or any session `idle in transaction`;
- a row has an empty `state` and a `usename` of `app_designs` or any role of ours. Postgres hides the state of a session
  this role may not inspect, so an open transaction there cannot be ruled out. Ask again as a role that may read it. A
  row of the provider's own roles, or with no `usename`, is normal. Write it down.

End your own SQL editor session's transaction (`rollback;`) before step 2. A `begin;` left standing after a read holds a
lock on the table it read.

**2. Apply, from the named commit.** The runner applies `0061` and `0062` in that order. Each is in its own transaction
with its ledger row, so each is applied and recorded, or neither.

```bash
pnpm --filter @lemnaria/persistence run migrate preview
```

Expect exit 0, with `0061` and `0062` named as applied.

```bash
pnpm --filter @lemnaria/persistence run migrate:status preview
```

Expect the ledger **level**, at version 62, and exit 0.

```bash
pnpm --filter @lemnaria/persistence run migrate:attended-pending-check preview
```

Expect exit 0. Quote all three outputs.

If the apply seems stuck, run the open-transactions query again from another session. Ending the runner (Ctrl-C) rolls
back its open transaction and records nothing. Then find and end the blocker, and run `migrate` again.

**3. Read `pg_default_acl`** before any grant. A default privilege grants without anyone issuing it.

```sql
select defaclrole::regrole as creator, defaclnamespace::regnamespace as schema, defaclobjtype, defaclacl
from pg_default_acl;
```

No row is the expected answer. A row whose `defaclacl` names `app_designs` or `PUBLIC` for tables (`defaclobjtype = 'r'`)
would reach both new tables without a grant: **stop** and report it. On Neon, the rows of `cloud_admin` to
`neon_superuser`, for tables and sequences, are known and reach neither.

**4. Run the privilege test before the grants.** From `packages/persistence`, after `pnpm run build:deps`, with
`DATABASE_URL` set to the environment's **application-role** URL for that one invocation:

```bash
pnpm exec vitest run tests/application-role-privileges.test.ts
```

Quote the line `reached database "…" as role "…"`. Never paste a URL. Write down which cases skipped: step 7 compares.
Expect **exactly three red cases** from these two files:

- *effectively holds exactly delete and select, insert of four columns and update of used on public.daily_allowance_usage,
  and no truncate, references, column privilege to PUBLIC or grant option, once it exists*: red with nothing held.
- *effectively holds exactly select on public.account_premium_passes, and no insert, update, delete, truncate,
  references, column privilege to PUBLIC or grant option, once it exists*: red with nothing held.
- *can have the daily allowance's spend, read and prune and the premium pass's read planned, once both tables exist*:
  red, refused with SQLSTATE `42501`.

The case *gives the provisioning role no privilege, table or column, on public.daily_allowance_usage or
public.account_premium_passes, where the role exists* is not one of the three. It is green, or it **skips** because the
role `app_provisioning` does not exist on this database. On 2026-12-25 the role did not exist on preview or on production (the `0056` to `0060` section above says so), so the
skip is expected there. If M23 has created the role since, the case runs, and it must be green.

**One older case is red for a known reason:** *can have every statement of the e-mail change store planned, once 0044 is
applied*, refused `42501` on `accounts`. The grant it needs, `UPDATE (email, email_normal_form)`, is withheld on purpose
(step 4b of the `0016` to `0019` section). ADR 0197 records this red on preview and on production. It is not a stop, here
or in step 7, and this section does not issue that grant. If the grant has been issued since, the case is green.

**Stop** if any other case is red, or if either exact-grant case shows anything held. Anything held before the grant came
through `PUBLIC`, a default privilege or a role membership. Report it to the coordinator.

**5. The three grants, as the owner role, exactly these statements.** A `GRANT` of a privilege already held changes
nothing and raises nothing.

```sql
GRANT SELECT, DELETE ON TABLE public.daily_allowance_usage TO app_designs;
GRANT INSERT (organization_id, account_id, day, used), UPDATE (used) ON TABLE public.daily_allowance_usage TO app_designs;
GRANT SELECT ON TABLE public.account_premium_passes TO app_designs;
```

- `SELECT` is on the whole usage table, because a conflict target that names `organization_id` needs `SELECT` on that
  column, and the spend's `returning` and the prune's `where` read the table too.
- `UPDATE (used)` only, so no key column can move.
- `DELETE` is for the nightly prune alone.
- The pass table is read only until M22 wave W5.

**Never:** `TRUNCATE`, `REFERENCES`, `TRIGGER`, `ALL`, `WITH GRANT OPTION`, anything to `PUBLIC`, anything on `ALL TABLES
IN SCHEMA`, and **nothing to `app_provisioning`**. A new organization needs neither a pass nor a usage row. Add-only:
nothing is revoked.

**6. Read back, as the owner. Quote every answer.** A different answer means **stop**. Delete nothing and tell the coordinator.
Run the identity row of step 1 first, and read on only if `rolbypassrls` is true.

```sql
-- Both tables exist, and the ledger is at 62: expect one row, with both columns true, then 62 and 62.
select to_regclass('public.daily_allowance_usage') is not null as usage_table, to_regclass('public.account_premium_passes') is not null as pass_table;
select max(version) as highest, count(*) as applied from public.schema_migrations;

-- Row security: expect t / t for both tables.
select relname, relrowsecurity, relforcerowsecurity from pg_class
where oid in ('public.daily_allowance_usage'::regclass, 'public.account_premium_passes'::regclass) order by relname;

-- Policy: expect exactly two rows, one for each table, both named organization_isolation.
select tablename, policyname, cmd, roles from pg_policies
where schemaname = 'public' and tablename in ('daily_allowance_usage', 'account_premium_passes') order by tablename;

-- Indexes: expect exactly these three names: account_premium_passes_pkey, daily_allowance_usage_organization_day,
-- daily_allowance_usage_pkey.
select tablename, indexname from pg_indexes
where schemaname = 'public' and tablename in ('daily_allowance_usage', 'account_premium_passes') order by indexname;

-- Columns: expect exactly these eight rows, in this order, with not_null true on every one and a default on
-- updated_at alone.
--   account_premium_passes: organization_id bigint | account_id text | expires_at timestamp with time zone |
--                           updated_at timestamp with time zone, default now()
--   daily_allowance_usage:  organization_id bigint | account_id text | day date | used integer
select c.relname as table_name, a.attname as column_name, format_type(a.atttypid, a.atttypmod) as column_type,
  a.attnotnull as not_null, pg_get_expr(d.adbin, d.adrelid) as column_default
from pg_attribute a
join pg_class c on c.oid = a.attrelid
left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
where a.attrelid in ('public.daily_allowance_usage'::regclass, 'public.account_premium_passes'::regclass)
  and a.attnum > 0 and not a.attisdropped
order by c.relname, a.attnum;

-- Check, primary and foreign keys: expect exactly these eight rows, and no key to accounts.
--   account_premium_passes_account_id_shape       c  CHECK on account_id against '^[A-Za-z0-9_-]{21}$'
--   account_premium_passes_expires_at_in_range    c  CHECK of expires_at >= 2000-01-01 00:00:00+00 and < 10000-01-01 00:00:00+00
--   account_premium_passes_organization_id_fkey   f  FOREIGN KEY (organization_id) REFERENCES organizations(id)
--   account_premium_passes_pkey                   p  PRIMARY KEY (organization_id, account_id)
--   daily_allowance_usage_account_id_shape        c  CHECK on account_id against '^[A-Za-z0-9_-]{21}$'
--   daily_allowance_usage_organization_id_fkey    f  FOREIGN KEY (organization_id) REFERENCES organizations(id)
--   daily_allowance_usage_pkey                    p  PRIMARY KEY (organization_id, account_id, day)
--   daily_allowance_usage_used_is_positive        c  CHECK ((used >= 1))
-- The range check prints its two bounds in the session's time zone, so `set timezone = 'UTC';` first. Read the
-- definition against the migration file, which this answer must agree with.
select conrelid::regclass as table_name, conname, contype, pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid in ('public.daily_allowance_usage'::regclass, 'public.account_premium_passes'::regclass)
  and contype in ('c', 'f', 'p')
order by conrelid::regclass::text, conname;

-- No rows yet: expect 0 and 0.
select (select count(*) from public.daily_allowance_usage) as usage_rows, (select count(*) from public.account_premium_passes) as pass_rows;
```

The privilege probes. A column grant does not make `has_table_privilege(…, 'INSERT')` or `'UPDATE'` true. So on the usage
table the two table-level rows read **false**, and the two any-column rows read **true**. Expect `held = true` on exactly
**five** rows (usage select, usage delete, usage insert any column, usage update any column, pass select), and false on
the other ten:

```sql
select 'usage select' as probe, has_table_privilege('app_designs', 'public.daily_allowance_usage', 'SELECT') as held
union all select 'usage delete', has_table_privilege('app_designs', 'public.daily_allowance_usage', 'DELETE')
union all select 'usage insert (table)', has_table_privilege('app_designs', 'public.daily_allowance_usage', 'INSERT')
union all select 'usage update (table)', has_table_privilege('app_designs', 'public.daily_allowance_usage', 'UPDATE')
union all select 'usage truncate', has_table_privilege('app_designs', 'public.daily_allowance_usage', 'TRUNCATE')
union all select 'usage references', has_table_privilege('app_designs', 'public.daily_allowance_usage', 'REFERENCES')
union all select 'usage insert (any column)', has_any_column_privilege('app_designs', 'public.daily_allowance_usage', 'INSERT')
union all select 'usage update (any column)', has_any_column_privilege('app_designs', 'public.daily_allowance_usage', 'UPDATE')
union all select 'usage references (any column)', has_any_column_privilege('app_designs', 'public.daily_allowance_usage', 'REFERENCES')
union all select 'pass select', has_table_privilege('app_designs', 'public.account_premium_passes', 'SELECT')
union all select 'pass insert (any column)', has_any_column_privilege('app_designs', 'public.account_premium_passes', 'INSERT')
union all select 'pass update (any column)', has_any_column_privilege('app_designs', 'public.account_premium_passes', 'UPDATE')
union all select 'pass delete', has_table_privilege('app_designs', 'public.account_premium_passes', 'DELETE')
union all select 'pass truncate', has_table_privilege('app_designs', 'public.account_premium_passes', 'TRUNCATE')
union all select 'pass references', has_table_privilege('app_designs', 'public.account_premium_passes', 'REFERENCES');
```

The columns, one by one. Expect exactly **five rows**: usage `INSERT` on `account_id`, `day`, `organization_id` and `used`,
and usage `UPDATE` on `used`. Expect no row for the pass table:

```sql
select c.relname, a.attname, p.privilege
from pg_attribute a
join pg_class c on c.oid = a.attrelid
cross join (values ('INSERT'), ('UPDATE')) as p (privilege)
where a.attrelid in ('public.daily_allowance_usage'::regclass, 'public.account_premium_passes'::regclass)
  and a.attnum > 0 and not a.attisdropped
  and has_column_privilege('app_designs', a.attrelid, a.attnum, p.privilege)
order by c.relname, p.privilege, a.attname;
```

`0031`'s column-level `PUBLIC` check, with both tables. Expect **no rows**. A row is a column granted to `PUBLIC` or with
the right to grant it on: stop and report.

```sql
select a.attrelid::regclass as table_name, a.attname as column_name, entry.grantee, entry.privilege_type, entry.is_grantable
from pg_attribute a
cross join lateral aclexplode(a.attacl) as entry
where a.attrelid in ('public.daily_allowance_usage'::regclass, 'public.account_premium_passes'::regclass)
  and a.attnum > 0 and not a.attisdropped and (entry.grantee = 0 or entry.is_grantable);
```

The same for the tables' own access lists. Expect **no rows**:

```sql
select c.relname, a.privilege_type, a.is_grantable
from pg_class c, lateral aclexplode(c.relacl) a
where c.oid in ('public.daily_allowance_usage'::regclass, 'public.account_premium_passes'::regclass)
  and (a.grantee = 0 or a.is_grantable);
```

`app_provisioning` holds nothing on either table. Expect **no row** where the role does not exist (preview and
production on 2026-12-25), and two rows with `holds_something` false where it does. The query reads `pg_roles`, so a missing role gives
no row and no error:

```sql
select r.rolname, t.relation,
  has_table_privilege(r.rolname, t.relation, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
  or has_any_column_privilege(r.rolname, t.relation, 'SELECT, INSERT, UPDATE, REFERENCES') as holds_something
from pg_roles r
cross join (values ('public.daily_allowance_usage'), ('public.account_premium_passes')) as t (relation)
where r.rolname = 'app_provisioning';
```

**7. Run the privilege test again**, exactly as in step 4, with the application-role URL. Quote its line
`reached database "…" as role "…"`. Now the three cases of step 4 must have **run and passed, not skipped**. A skip of one
of them means the table is not on the database reached. The case about the provisioning role is green or skipped, as in
step 4. **Stop** on any red but the known e-mail-change case of step 4, or on a skip of one of the three cases. An older case that also skipped in step 4 is not a
stop: write it down.

Then **confirm `designs` is unchanged.** Run the five `designs` probes of step 1 again. Expect the same five answers. Do
not try a delete. Then load a Lemnaria page: it is unchanged.

### The merge: once, after steps 0 to 7 are quoted on preview and on production

**This is not a step of the per-environment order.** A merge to `main` deploys production, whatever was done on preview
alone. Do these in order:

1. The coordinator makes the revert commit of the test-database guard. It touches no migration.
2. The pull request's checks run. With the allowlist restored, CI migrates the shared test database to 62. Every other
   branch's live suite then refuses until it is rebased. On a shared database still at 60, the coordinator runs one
   migrating file alone first. A live file that runs no migration would commit a test organization's rows and then fail
   on the missing table.
3. Before the merge, run this. **It must print nothing.**

   ```bash
   git diff <applied commit> <merge commit> -- :/packages/persistence/src/migrations
   ```

   `<applied commit>` is the named commit that step 2 applied from, written in both session records. `<merge commit>` is
   the one you are about to merge. The revert in item 1 makes the two commits differ, but not in this folder. A changed
   byte in an applied file, a comment included, changes its checksum, and `migrate:status` then reads `diverged` on both
   databases. A new migration in the range is also not empty: it is applied nowhere. **Stop** on any output.

4. **Merge the same day,** through the Git integration, as `m18-deploy-order.md` step 2 does. Read back production's
   deployed commit and compare it with the merge commit. After the deploy, load a Lemnaria page.

### What an older checkout says between the apply and the merge

From the code, not observed against a database. `main` carries migrations up to `0060`. The planner sees ledger versions
61 and 62 with no file, and refuses with `MigrationSequenceError`:

> This checkout is older than the database. It carries migrations up to 60, and the database has already applied
> migration 61 ("0061_create_daily_allowance_usage.sql"), migration 62 ("0062_create_account_premium_passes.sql").
> Nothing has been deleted and nothing is wrong with the database — this revision simply does not know about the newer
> migration. Migrate from the revision that matches the database, or roll the database forward deliberately.

- `migrate:status` from `main` prints `diverged` and exits 1. That is expected, not damage.
- `migrate:attended-pending-check` prints the same sentence and exits 1. So a `workflow_dispatch` deploy of `main`
  refuses before `Migrate`.
- `migrate` from `main` applies nothing, prints `MigrationSequenceError`, and exits 1.
- A live test file of an older checkout fails the same way against a database that holds the files. Say so before you
  apply to the shared test database, and do it when no other branch is running live tests.
- Vercel's Git deploys are unaffected, and `main`'s code names neither table.

So keep the window short. Merge the same day as the apply.

### If a step fails

Nothing is rolled back and nothing is dropped: **add-only**. Write down what you saw and stop. Tell the coordinator.

- **The apply fails** (`migrate` exits 1 with `Migration "…" failed and was rolled back`): the failed file is not recorded
  and the database is unchanged by it. Read the message, fix nothing by hand, and report. Running `migrate` again is safe.
- **`0061` applied and `0062` did not:** `migrate:status` reads `behind` and lists `0062`. Run `migrate` again from the same
  commit.
- **A grant was missed or mistyped:** issue exactly the statement above again. It is idempotent. Never widen it to make a
  test pass.
- **A privilege was granted that is not in step 5:** revoke nothing on the spot. Write it down and tell the coordinator.
  Taking it back is your own separate decision.
- **A read-back disagrees:** do not merge. Write down the answer and tell the coordinator.
- **The merge was made first by mistake:** the nightly prune answers `503` every night until the apply. With wave W4 in
  the merge, every spend is a store error and consumers get no new kitchen. Lemnaria is unaffected. The remedy is to run
  steps 0 to 7 at once. Nothing is dropped.

### Not in the nightly export

Neither table is in the nightly export. This is on purpose.

- **Usage:** the allowance reads only today's row. Neon's point-in-time restore covers the rest
  (`docs/runbooks/design-db-restore.md`, Path 1).
- **Passes:** they hold nothing a user paid for until M22 wave W5. M22 owes their backup.

### The live files

These run on `lemn_conf_m21_test`, by the coordinator, in section 7 of the plan. **All ran and passed on 2026-12-26.** They are in
`packages/persistence/tests`: `migration-0061-0062.live.test.ts`, `neon-daily-allowance-store.live.test.ts`,
`neon-premium-pass-store.live.test.ts`, `daily-allowance-concurrency.live.test.ts`,
`daily-allowance-prune.live.test.ts` and `daily-allowance-store.application-role.test.ts`. The four guarded cases of
step 4 are in `application-role-privileges.test.ts`.
