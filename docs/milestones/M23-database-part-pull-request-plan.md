# M23's database part on `main` ahead of M23: the plan for one pull request

Written 2026-12-25 by the architect. **Nothing here has been built, run or pushed.** It plans a pull request that takes
migrations `0056` to `0060` from M23's branch onto `main`, so that M21 can add `0061` (the runner refuses a gap). The
rest of M23 (the site, the stores, the sign-up) stays on M23's branch.

Inputs: M23's branch `claude/m23-organization-sign-up-1e51ff` at `0d4e7a18` (called **HEAD** below), `origin/main` at
`7ff63691` (called **main**), their merge base `fa02e61e` (called **base**). Main was read only through `git show` and
`git diff`. M23's working tree holds another developer's uncommitted edits in `apps/web/src/lib/server/organization` and in
the three organization-directory files of `packages/persistence`; this plan judges committed content only and takes none
of those files.

Evidence tiers: **[src]** read in the tree at the commit named, with file:line; **[doc]** a record read, with its
line or section; **[git]** a `git` command run for this plan; **[inf]** reasoning, not observed. No database, migration,
live test or `.env` file was touched for this plan.

## 0. The answers that decide the pull request (questions 3 and 4 first)

### 0.1 Deploy: merging with `0056` to `0060` pending neither blocks nor breaks a deploy, and applies nothing unattended

- **Vercel builds and never migrates.** The deploy path is Vercel's Git integration; `apps/web`'s build is
  `pnpm run build:deps && next build` [src: main `apps/web/package.json:7-8`]. `apps/web/vercel.json` has crons only,
  no `buildCommand` [src: main `apps/web/vercel.json`]. CI's `build` job "mirrors what Vercel runs on deploy" with no
  `DATABASE_URL` [src: main `.github/workflows/ci.yml:866-870`]. The persistence build copies `src/migrations` into
  `dist` and counts the files; it opens nothing [src: main `packages/persistence/package.json:16`]. (Vercel's dashboard
  build setting was not read; see section 11.)
- **The only pipeline that migrates is manual.** `deploy.yml` runs on `workflow_dispatch` only [src: main
  `.github/workflows/deploy.yml:28-31`]. If someone dispatches it while files are pending, the steps in order are:
  `migrate:unattended-check` (static), which passes because `0057` and `0060` are listed; `migrate:status`
  (continue-on-error); `migrate:attended-pending-check`, which **exits 1 while `0057` or `0060` is pending and stops the
  run before `Migrate`** [src: main deploy.yml:114, 133, 140; main `packages/persistence/src/attended-pending-check.ts:50-58, 88-90`]. So
  nothing is applied unattended. The same check refuses a dispatch of an **older** commit against a database at 60
  (ledger ahead) [doc: HEAD grants runbook, *What an older checkout says*, 2992-3020].
- **No code in this cut reads the new tables** (section 2), so the order of merge and apply is free. **Recommended:
  merge first, then the owner applies from `main`, preview then production** (section 7). Applying first is allowed
  too (ADR 0096 decision 8: "the database is allowed to be ahead of the code" [doc: main ADR 0096:333-336]), but until
  the merge it makes `migrate:status` from `main` read `diverged` and stops `main`'s break-glass generator (section 3).

**Each file** (screen and list as main's checks will read them once the cut lands):

| File | Pipeline class | Before the merge? | Locks while applying | Preflight (owner, read-only) | Grants it needs |
| --- | --- | --- | --- | --- | --- |
| `0056` host and id checks | Unattended: the screen clears it [doc: 0056 header line 5; HEAD `migration-safety.test.ts:311-337` expects 10 listed, `0056` not among them] | May; need not; need not wait | ACCESS EXCLUSIVE on `organization_domains` and `organizations` (two `add constraint`), SHARE for the unique index [doc: HEAD grants runbook table, 2760-2766, from the manual, not measured]. Blocks every host lookup while held | No host outside `^[a-z0-9_.-]+$`; no organization with two canonical hosts; no open transaction older than a minute [doc: runbook 2817-2840] | None |
| `0057` settings | **Attended** (row security) [src: HEAD `attended-migrations.ts:21`] | May; need not; need not wait | SHARE ROW EXCLUSIVE on `organizations` for the foreign key [doc: runbook 2763, inf] | `to_regclass('public.organization_settings')` null; organizations 1 `platform` and 2 `lemnaria` with exact display names [doc: runbook 2806-2815] | `SELECT` to `app_designs` (owner's choice, section 10, O2) |
| `0058` platform counters | Unattended [doc: 0058 header line 20] | May; need not; need not wait | None another session sees [doc: runbook 2766] | `to_regclass` null | `SELECT, INSERT, UPDATE, DELETE` to `app_designs` (O2) |
| `0059` sign-ups | Unattended [doc: 0059 header line 63] | May; need not; need not wait | SHARE ROW EXCLUSIVE on `organizations` for the key [doc: 0059 header 63-64, inf] | `to_regclass` null [doc: runbook 3091-3094] | `INSERT` of nine columns, `SELECT` of three, `DELETE`, to `app_designs` (O2) [doc: runbook 3117-3121] |
| `0060` provisioning guard | **Attended** (first function and trigger) [src: HEAD `attended-migrations.ts:22`] | May; need not; need not wait | SHARE ROW EXCLUSIVE on all ten guarded tables until commit; blocks their writers (registration, staff edits), not readers [doc: runbook 3367-3376, measured on `lemn_conf_m23_test`] | Function absent; `count(*) from pg_trigger where not tgisinternal` = 0 [doc: runbook 3358-3364] | **None.** It grants nothing and names `app_provisioning` only as a literal compared with `current_user` [src: HEAD `0060...sql:15-19, 70-74, 91`] |

- **It is one run, not a per-file choice.** The runner applies every pending file in order and has no "up to" flag
  [doc: runbook 2873-2876]. A database at `0055` gets all five in one `migrate`, each in its own transaction with its
  ledger row [src: main `packages/persistence/src/migrate.ts:124-178`].
- **`0060` where `app_provisioning` does not exist** (preview and production): it applies unchanged. The trigger compares
  `current_user` with a string, so for every existing role it returns the row at once and the guard is inert [src: HEAD
  `0060...sql:91-93`]. PostgreSQL gives `PUBLIC` `EXECUTE` on the new function by default [doc: runbook 3336]. The
  `app_provisioning` grant section of the runbook (`CREATE ROLE ... GRANT ... TO app_provisioning`) is **not** part of this
  pull request and is not run on preview or production. Running it there would create a role the owner has not approved
  [doc: ADR 0201 *Status*, HEAD line 3-9].

### 0.2 CI: yes, `main` goes red, broadly, from the moment one run applies the files to `lemn-conf-v2-staging`

The live persistence suites of every checkout migrate the database `TEST_DATABASE_URL` names before they assert. In CI
and locally that database is `lemn-conf-v2-staging` [doc: main `docs/best-practices/environments-and-resources.md:67,
134-135`; src: main `ci.yml:254, 304`]. The pull request's own tests apply `0056` to `0060` there, and **an older
checkout then refuses**.

**Class A: every live file that runs the migrator fails in `beforeAll`.** The runner's plan finds ledger versions 56 to
60 with no file and throws `MigrationSequenceError` ("This checkout is older than the database ...") [src: main
`packages/persistence/src/migration-plan.ts:48-76`]. The fast path catches it and answers false, and the locked path
throws it on the first file [src: main `migrate.ts:150-197`]. Nothing is written but the advisory lock and a no-op
`create table if not exists schema_migrations`. M23's runbook describes the same thing, written from code and "not
observed against a database" [doc: HEAD grants runbook 2992-3025]. The files, each at its first migrator line on main
[git: `grep -n -m1` over main's `tests/*.test.ts`]:

`backup-restore-round-trip.adversarial:189`, `count-contact-submissions-for-tests.live:59`,
`count-csp-reports-for-tests.live:49`, `delete-contact-submissions-for-tests.live:71`,
`delete-csp-reports-for-tests.live:60`, `delete-rate-limit-counters-for-tests.live:67`, `design-row-source:130`,
`find-write-token-hashes-for-tests.live:66`, `job-scoped-executor.live:59`, `migrate:224`,
`neon-account-kitchen-store.notes.live:63`, `neon-account-kitchen-store.thumbnail-delete.live:52`,
`neon-account-kitchen-store.two-organizations.live:58`, `neon-catalogue-availability-store.live:84`,
`neon-configuration-repository.adversarial:65`, `neon-configuration-repository.revision-migration:40`,
`neon-configuration-repository:67`, `neon-configuration-repository.two-organizations.live:68`,
`neon-contact-submission-store:147`, `neon-csp-report-store:197`, `neon-design-thumbnail-store.live:67`,
`neon-kitchen-change-store.live:116`, `neon-kitchen-defaults-store.live:89`, `neon-kitchen-usage-reader.live:82`,
`neon-organization-directory.live:45`, `neon-preset-library-bound.adversarial.live:48`,
`neon-preset-library-bound.live:46`, `neon-preset-order.adversarial.live:86`, `neon-preset-order.live:68`,
`neon-preset-repository.cross-organization.live:64`, `neon-price-book-store.live:142`,
`neon-price-notice-store.live:67`, `neon-rate-limit-store:75`, `neon-rate-limit-totals.live:89`,
`neon-staff-preset-delete.live:91`, `neon-staff-preset-store.cross-organization.live:69`,
`neon-staff-preset-store.live:69`, `price-dashboard-row-source:81`, `qa-8e-rate-limit-live.adversarial:342`,
`qa-8i-contact-submission-live.adversarial:254`, `qa-ce-s4-retry.adversarial:246`,
`qa-l3-s1-staff-tables.adversarial:804`, `qa-l3-s1-staff-tables.reapply.adversarial:54`,
`qa-m10-s2c-guard.live:65`, `qa-m11-w4a-design-thumbnails.live.adversarial:71`,
`qa-m13-w1b-neon-staff-preset-store.live:89`, `qa-m18-w1b-tenant-isolation.live.adversarial:109`,
`qa-m18-w3-thumbnail-cross-stamp.live.adversarial:37`, `qa-m18-w4a-mint-foreign-id.live.adversarial:66`,
`qa-m18-w4a-share-cross-stamp.live.adversarial:61`, `qa-m18-w4a-share-issue-over-foreign-link.live.adversarial:56`,
`qa-m18-w5-cross-linked-rows.live.adversarial:86`, `qa-m18-w7-designs-job-counts.live:102`,
`qa-m18-w7-presets-job-counts.live:119`, `qa-m18-w7-presets-restore-round-trip.live:196`,
`qa-m18-w7-prune-job-counts.live:132`, `qa-m18-w8a-digest-job-counts.live:106`,
`qa-m18-w8a-price-dashboard-job-counts.live:115`, `retried-writes-leave-no-trace:228`, `scoped-executor.live:53`,
`sent-kitchen-view-repository.live:242`, `share-link-repository:59`, `test-database-schema-status:66` (all
`packages/persistence/tests/<name>.test.ts`). Files whose runner call takes an unreachable or empty value
(`migrate.already-applied`, `migrate.driver-failure`, `migration-connection-errors`, `migration-target-cli`, the
`qa-8b-*` connection files) are offline and unaffected [src: the same grep].

**Class B: files that never run the migrator read the catalogue at 60 and fail on a frozen count.** Three of them pass
the `0054` ledger guard, which accepts any ledger at 54 or above [src: main `tests/support/migration-0054-ledger-guard.ts:22`].
Lines are main's (main did not change these files after base [git]):

| File (main) | Line | What it finds at 60 |
| --- | --- | --- |
| `qa-m18-w1-organization-tables.adversarial.test.ts` | 161 | "exactly the 27 tables ... and the three platform tables": now three more tables |
| same | 174-185 | only `organization_domains` may carry `organization_id`: `organization_signups` does too |
| same | 203-215 | only the indexes of `0042` to `0047` touch `organization_id`: `organization_domains_one_canonical` and `organization_settings_pkey` |
| same | 342 | "no function in public ... no user trigger": `0060`'s function and its trigger on `organization_domains` |
| `migration-0051-0052-foreign-keys.live.test.ts` | 102-103, 106-108 | foreign-key census and count: two new keys to `organizations` |
| `migration-0054-catalogue.live.test.ts` | 145, 148-149, 157-165 | `organization_settings` forced but not in `0054`'s list; 28 policies, not 27; a 28th tenant column |
| `no-default.live.test.ts` | 109-119 | 27 tenant `organization_id` columns, each not null: a 28th, and a nullable one on `organization_signups` |
| `qa-m18-w8b-guard-drift-and-break-glass.live.test.ts` | 164-165, 259-270 | 27 forced tables; the break-glass generator now prints `STOP` for `organization_settings` instead of 54 or 81 lines |
| `test-organization-cleanup.live.test.ts` | 565-566 | the cleanup list against the tables that carry `organization_id`, both ways: two tables missing from the list |

(Line ranges are the `-U0` old side of `git diff base HEAD` for each file, which is main's text [git].) No main fixture
was found that `0056` or `0060` refuses. The hosts main inserts are lowercase `.invalid`/`.example` names. The `é` and
upper-case probes run in a scratch schema built from `0036` alone [src: main
`qa-m18-w1-organization-tables.adversarial.test.ts:655-700`]. The `probe` host with organization 0 is an `EXPLAIN` only
[src: main `application-role-privileges.test.ts:1020`]. `0060` returns at once for the owner [src: HEAD `0060...sql:91`].

**Who is hit, and when.**

- **The point of no return comes before the pull request.** `pnpm test` reads `.env.test.local` first, and so do
  `pnpm check`, `pnpm ci:local` and the pre-push hook (which runs `scripts/local-ci.sh`)
  [src: main `packages/persistence/src/load-env.ts:13`; main `.githooks/pre-push`]. So the first full local gate with the
  developer's env files migrates staging, before any push. The pull request's own CI does it again (idempotently).
- **The applied file bytes freeze at that point.** They are already frozen on `lemn_conf_m23_test`: `0059` from
  `37942d45`, `0060` from `3fe0445c`; no migration file changed after `3fe0445c` [git: `git log` of each file;
  `git diff 3fe0445c HEAD -- packages/persistence/src/migrations` empty], and `migrate:status test` read level there
  [doc: `M23-owed-database-checks.md`, results of 2026-12-24/25].
- **From that point until the merge**, any run of a checkout at `0055` against staging is red: a push to `main` (its
  CI), another pull request, any developer's local live suite (M21's worktree included). **`gh pr list` showed no open
  pull request on 2026-12-25** [git], so today this is `main`'s own pushes and local runs only.
- **After the merge**, `main`'s push run is consistent with staging again, and every other branch is red on live files
  until it merges `main`.
- **If this pull request is abandoned**, `main` stays red until the files land or someone repairs staging by hand (drop
  three tables, the function and ten triggers, five ledger rows, two constraints and an index). That is destructive and
  the owner's alone. Hence: finish review before the point of no return, then merge promptly.

**Options.**

1. **Recommended: one pull request, a named point of no return, a freeze.** All offline gates, QA and review end
   first. The owner says go. Read `0056`'s preflight on staging (read-only). Run the full gate once (this migrates
   staging). Push, open, merge within the day. Freeze pushes to `main` and live runs elsewhere from the point of no
   return to the merge, then every branch takes `main` before its next live run.
2. **Run the pull request's CI on `lemn_conf_m23_test` instead** (already at 60). This needs a repository secret and an
   allowlist line on `main`'s guard, both undone afterwards. Undoing them makes `main`'s next push migrate staging
   anyway, so it moves the hazard by one push and adds two changes to a guard. Not recommended.
3. **Two steps** (for example `0056` to `0058`, then `0059` and `0060`) halves nothing. Each step has its own point of
   no return and its own red window. Not recommended.

**How to prove it (optional, owner's yes needed).** The only database known to be at 60 is `lemn_conf_m23_test`, and
`main`'s guard refuses it [src: main `packages/persistence/src/test-database-url.ts:20-28`]. A proof therefore needs a
throwaway worktree of `origin/main` with **one uncommitted line** adding `lemn_conf_m23_test` to
`ALLOWED_TEST_DATABASE_NAMES`, and `TEST_DATABASE_URL` naming that database. Run from `packages/persistence`:

- Class A, one file: `pnpm exec vitest run tests/count-csp-reports-for-tests.live.test.ts`. Expect `beforeAll` to fail
  with "This checkout is older than the database. It carries migrations up to 55".
- Class B, read-mostly: `pnpm exec vitest run tests/migration-0054-catalogue.live.test.ts tests/no-default.live.test.ts
  tests/migration-0051-0052-foreign-keys.live.test.ts tests/qa-m18-w1-organization-tables.adversarial.test.ts`. Expect
  the lines in the table.
- Control: `pnpm exec vitest run tests/neon-staff-audit-store.live.test.ts`, a live file that never runs the migrator
  and names none of the new tables [src: main file, no runner call], should stay green [inf].
- **Leave out** `qa-m18-w8b-guard-drift-and-break-glass.live` and `test-organization-cleanup.live`. The first executes
  generated statements and the second plants and deletes organizations. Their failure is shown by reading.

This is not needed to decide: the Class A mechanism is read in the source and quoted in M23's runbook. Discard the
worktree afterwards, and never commit the line.

## 1. Goal, scope, and what must not happen

**Goal.** `main` carries `0056` to `0060` byte for byte as applied on `lemn_conf_m23_test`, with the attended list and the
tests and runbooks that `main`'s gates need at version 60. No running code changes.

**In scope:** the five migration files, `attended-migrations.ts`, the persistence tests and test supports listed in
section 2, three runbooks, ADR 0201 (and 0202, O7), one STATUS entry, one owed decision record (section 9).

**Out of scope:** everything under `apps/`. Every persistence store, opener and statement module M23 adds. The domain
package. `package.json` and the lockfile. M23's site and mail work. The role `app_provisioning` on any environment.
`PROVISIONING_DATABASE_URL`. The settings export and its restore step.

**Must not happen:**

- No byte of `0056` to `0060` differs from HEAD (a changed byte makes `migrate:status` read `diverged` on every database
  that holds the file [src: main `migration-plan.ts:111-146`]).
- No file under `apps/` and no `src` file of any package changes, except the five SQL files and
  `packages/persistence/src/attended-migrations.ts`.
- `packages/persistence/src/index.ts` is unchanged. The package exports only `.` [src: main
  `packages/persistence/package.json:9-14`], so no M23 module becomes reachable from `apps/web`.
- Main's own later changes win: `migration-target.ts`, `test-database-url.ts`, `repeat-policy.ts` and
  `retry-on-transient-failure.ts` are identical to main. **Nothing of `3f06f390`** (the S0 commit, "REVERT BEFORE M23's
  MERGE" [git]) or of the `SHARED_TEST_DATABASE_NAMES` / `lemn_conf_m18_` refusal added in `3c602423` comes along. The
  deleted `.github/actions/m18-test-database/` and `scripts/gates/assert-m18-test-database.*` stay deleted [git: main's
  diff from base].
- No migration grants anything. No grant to, or creation of, `app_provisioning` appears in the pull request's steps.
- Sign-up is not reachable: no route, no store, no opener, no variable.

## 2. The cut (question 1)

**Rule.** Take a file byte-identical from HEAD (`git show 0d4e7a18:<path> > <path>`), or not at all. Where main changed
the same file after base, apply M23's hunks onto main's copy (`git diff fa02e61e 0d4e7a18 -- <path> | git apply -3`),
never the reverse. A file taken "in part" is a conflict M23 resolves later in its own favour (section 8), so there are as
few as possible. **No new `src` module comes along:** each one also drags entries into lists that `main` checks both
ways (`tenant-store-census`, `EXPECTED_CONFLICT_CLAUSES`, `live-suite-census`) and, for some, the domain package.

### 2.1 Migrations (whole, 5)

`packages/persistence/src/migrations/0056_organization_host_and_id_checks.sql`, `0057_create_organization_settings.sql`,
`0058_create_platform_rate_limit_counters.sql`, `0059_create_organization_signups.sql`,
`0060_guard_provisioning_inserts.sql`.

### 2.2 Attended list (whole, 1)

`packages/persistence/src/attended-migrations.ts`, which lists `0057` and `0060` [src: HEAD :21-22]. Without it,
`migrate:unattended-check` refuses the two attended files as unlisted, and `migration-safety.test.ts` is red.

### 2.3 Stores and other persistence sources: none

Every existing persistence source M23 changed is left as main has it:

| File | Decision | What it is on HEAD | If taken, at `0055` |
| --- | --- | --- | --- |
| `account-store.ts` | Leave | Moves `PRIVACY_NOTICE_VERSION_SHAPE` to a new file [git diff] | Nothing breaks (no SQL), but it needs a new `src` file |
| `attended-migrations.ts` | **Take** | Lists `0057`, `0060` | Nothing (static) |
| `fake-organization-directory.ts` | Leave | W1/W2b/W4b host directory; another developer is editing it | Needs HEAD's `organization-directory.ts`; drags site work |
| `index.ts` | Leave | Exports M23's modules | Would make provisioning and sign-up code importable from `apps/web` |
| `migration-errors.ts` | Leave | Proxy-safe `describeErrorType` [git diff] | Harmless; an unrelated hardening, worth its own pull request |
| `migration-target.ts` | Leave, **main wins** | S0's companion: refuses `lemn-conf-v2-staging` and `lemn_conf_m18_*` | `migrate test` would refuse the CI database by label |
| `neon-organization-directory.ts` | Leave | `readHostDirectory` / `readHostEntry` with `is_canonical` | Changes the resolver code production runs; another developer's file |
| `neon-rate-limit-store.ts` | Leave | Moves helpers to `rate-limit-replies.ts` | Needs a new `src` file |
| `open-database.ts` | Leave | Adds `PROVISIONING_DATABASE_URL` to the variable union | Nothing at run time; only the provisioning opener needs it; `migration-0060.provisioning-role.live` opens with no variable name [src: HEAD :188-189] |
| `organization-directory.ts` | Leave | Host-directory types and rules | Main already has every symbol the cut uses: `isStoredHostShape`, `parseOrganizationId`, `OrganizationDirectoryError`, `EVERY` [src: main :22, 92, 125, 162] |
| `password-hash-shape.ts` | Leave | Message wording only | Nothing |
| `price-dashboard-row-source.ts`, `price-dashboard-row-statements.ts` | Leave | Adds `organization_settings` to the nightly export | **Breaks at `0055` and before the grant:** the whole price-dashboard export fails for every organization (42P01 or 42501) [doc: 0057 header lines 22-23; HEAD `design-db-restore.md`, M23 W2 S8 paragraph]. It also adds a required interface method that `apps/web`'s implementations lack |
| `test-database-url.ts` | Leave, **main wins** | S0: allowlist narrowed to `lemn_conf_m23_test` | Every live suite would refuse staging |
| `repeat-policy.ts`, `retry-on-transient-failure.ts` | Not changed by M23; main's PR 35 stays | n/a | n/a |
| Every **new** M23 module (`provisioning-*`, `neon-*-store`, `open-provisioning-database`, `organization-settings*`, `platform-rate-limit-*`, `sign-up-*`, `fake-*`, `rate-limit-replies`, `tenant-apex-shape`, `privacy-notice-version-shape`, `organization-field-bounds`, `live-name-directory`, `neon-live-name-directory`) | Leave | Stores, rules and statements of M23's waves | Not reachable (index unchanged); each adds census entries |

**No new package dependency and no domain change come along.** `package.json`, `pnpm-lock.yaml` and every
package's `package.json` are identical between base and HEAD [git: empty diff]. The domain's new `organization`
module is needed only by `migration-0059-text` and by stores, all left out.

### 2.4 Scripts: none

No script M23 changed is needed. `.github/actions/m18-test-database/action.yml` (changed on HEAD, deleted on main) stays
deleted.

### 2.5 Tests

**Whole from HEAD** (no new `src` in the file's import closure [git: closure computed per file]):

- New: `migration-0056-text.test.ts`, `migration-0056.live.test.ts`, `migration-0057.live.test.ts` (see O3),
  `migration-0060-text.test.ts`, `migration-0060.provisioning-role.live.test.ts` (skips without
  `PROVISIONING_DATABASE_URL`).
- Changed because new files are on disk: `migration-files.test.ts`, `migration-safety.test.ts`,
  `attended-pending-check.test.ts`, `later-migration-isolation.test.ts`.
- Changed because the schema is at 60, or the 27-table lists split into M18's frozen 27 and the live list of 28:
  `migrate.test.ts`, `migration-ledger-probe.test.ts`, `migration-0037-0042-text.test.ts`,
  `migration-0048-0053-text.test.ts`, `migration-0048-0053-rehearsal.live.test.ts`,
  `migration-0051-0052-foreign-keys.live.test.ts`, `migration-0051-0052-foreign-keys.application-role.test.ts`,
  `migration-0054-catalogue.live.test.ts`, `migration-0054-text.test.ts`, `migration-0055-text.test.ts`,
  `no-default-inserts.test.ts`, `no-default.live.test.ts`, `qa-m18-w8a-catalogue-checks.adversarial.test.ts`,
  `qa-m18-w8b-guard-drift-and-break-glass.live.test.ts`, `qa-m18-w8b-runbook-sql-shape.adversarial.test.ts`,
  `m18-break-glass-runbook.test.ts`, `m18-contract-preflight-text.test.ts`, `row-security-catalogue.test.ts`,
  `tenant-table-agreement.test.ts`, `test-organization-cleanup.live.test.ts`,
  `rls-isolation-property.application-role.test.ts`, `rls-organization-isolation.application-role.test.ts`,
  `live-suite-census-scanner.test.ts`.
- New guard of the 27/28 split, no new `src` in its closure: `tenant-tables.test.ts` (imports
  `organization-predicate-census`, unchanged on main, and the two lists taken).

**M23's hunks applied onto main's copy:** `m18-deploy-order-runbook.test.ts`. Main's hunks are at its lines 59-275 and
M23's at 13, 311 and 559, so they do not overlap [git].

**In part (conflicts M23 resolves in its own favour later):**

- `application-role-privileges.test.ts`. Take the three catalogue arms (exactly `SELECT` on `organization_settings`;
  the four on `platform_rate_limit_counters`; `DELETE`, nine `INSERT` columns and three `SELECT` columns on
  `organization_signups`, each "once it exists"). Leave the two planning arms (the platform counter's statements and the sign-up form's statements, planned as the role),
  which import `platform-rate-limit-statements` and `provisioning-sign-up-store-statements`, and the W2b S1 arm, which calls
  `readHostDirectory` (not on main) [src: HEAD :2008-2020]. M23's diff to this file is additions only [git].
- `qa-m18-w1-organization-tables.adversarial.test.ts`. Take every change, but replace the import of
  `PROVISIONING_ROLE_NAME` from `src/provisioning-role.ts` with a local constant `"app_provisioning"`. (Alternative:
  take `provisioning-role.ts` whole. It is pure, unexported and 23 lines, but it is a new `src` file; reviewer's call.)
- `live-suite-census.test.ts`. Add the entries for the three live files taken (`migration-0056.live`,
  `migration-0057.live`, `migration-0060.provisioning-role.live`). Take the changed reasons for
  `test-organization-cleanup.live` (30 tables) and `no-default.live` (28). Leave M23's entries for files not taken, and
  its new reasons for `neon-organization-directory.live` and the price-dashboard job counts.

**Left out** (each needs a new `src` module or tests code that stays on M23):

- `migration-0057-text`: needs `organization-settings`, `organization-field-bounds`.
- `migration-0058-text`, `migration-0058.live`: need `platform-rate-limit-statements`. Taking them adds one `src` file
  and one line of `qa-m18-w8a-source-guards`.
- `migration-0059-text`, `migration-0059.live`: need the provisioning statements and the domain.
- `qa-m18-w8a-price-dashboard-job-counts.live`: tied to the export, which is left out. Main's version is right without
  the export.
- `tenant-store-census`, `qa-m18-w8a-source-guards`, `open-database`, `qa-8b-opener-sweep`, `raw-opener-scanner`
  support: lists of left-out files. HEAD's `tenant-store-census` asserts that each listed opener exists
  [src: HEAD :114].
- `migration-target`, `qa-8b-test-database-guard`, `migration-0054-ledger-guard`: S0.
- `migration-errors`, `neon-organization-directory*`, `organization-directory`, `price-dashboard-row-source*`: their
  source is left out.
- `tenant-table-readers.test.ts` (new): it lists 33 test files by name, several of them left out.
- Every `qa-m23-*` and store test.

**The pull request says so plainly:** `0057`'s text checks, and `0058` and `0059` live, are proved on
`lemn_conf_m23_test` only [doc: `M23-owed-database-checks.md`, version-59 table and the 0059 run], and land with M23.

### 2.6 Test supports (whole from HEAD)

New: `m18-tables.ts`, `scratch-schema-migrations.ts`, `provisioning-migration-text.ts`, `provisioning-guard-inserts.ts`,
`consumed-sign-up-row.ts`. Changed: `tenant-tables.ts`, `tenant-table-agreement.ts`, `m18-contract-catalogue.ts`,
`m18-rehearsal-plants.ts`, `m18-runbook-text.ts`, `m18-singleton-clone.ts`, `no-default-inserts.ts`,
`planted-organization-pair.ts`, `property-organization-pool.ts`, `seed-reapply.ts`, `tenant-insert-probes.ts`,
`test-organizations.ts` (adds `organization_settings` and `organization_signups` to the cleanup order),
`w9-survivor.ts`, `ledger-forget-floor.ts`, `live-suite-census-scanner.ts`. None imports a new `src` module
[git: per-file closure]. Not taken: `rate-limit-store-contract.ts` (only `0058.live` needs it),
`qa-m23-w4-early-support.ts`.

**One main-only file to watch:** `qa-8e-rate-limit-live.adversarial.test.ts` changed on main after base and imports
one of these supports [git]. It must stay green with HEAD's supports.

### 2.7 Docs

- `docs/runbooks/m18-break-glass.md`: **whole from HEAD** (main did not change it after base [git]). Without it,
  `main`'s generator prints `STOP: organization_settings has row security and is not in 0054's list` on any database at
  57 or above, so break-glass is unusable there [src: main runbook generator lacks `expected_later`; HEAD adds it].
- `docs/runbooks/m18-deploy-order.md`: M23's hunks onto main's copy (the frozen-27 classes note, the extra read-back row),
  plus one dated line at its head pointing to the new grants-runbook section. `migrate:attended-pending-check` sends the
  operator to this file [src: main `attended-pending-check.ts`, `DEPLOY_ORDER_RUNBOOK`], and main's copy says it was
  executed and must not be run again.
- `docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md`: M23's four sections (`0057`/`0058`,
  `0059`, `app_provisioning`, `0060`) onto main's copy, plus **one new short section before them**, dated, for this pull
  request: no code on `main` reads the tables; merge first; the `app_provisioning` section is not run on preview or
  production. Do not edit inside M23's sections.
- `docs/runbooks/design-db-restore.md`: **leave** (the settings export is not shipped). The pull request says
  `organization_settings` has no nightly backup until M23 lands. Its two rows are `0057`'s seeds, which a re-run of the
  file re-creates [doc: 0057 header 27-29].
- `docs/decisions/0201-...md` whole, and its line in `docs/decisions/README.md` (`0059` and `0060` cite it). ADR 0202:
  see O7.
- `docs/milestones/M23-owed-database-checks.md`: whole, as the evidence the pull request cites. Other M23 plans stay
  out. If a text test fails on a link to one of them, take the linked file whole; do not edit the link.
- `docs/STATUS.md`: one new entry (written fresh, not copied).

## 3. Does it run on `0055`, and does production's code run on `0060`? (question 2)

**The merged code on a database at `0055`: yes, unchanged.** Apart from the SQL files and the attended list, the cut has
no `src` change, so the running application is main's. `git grep -nE
'organization_settings|organization_signups|platform_rate_limit_counters|app_provisioning|PROVISIONING_DATABASE_URL'
origin/main -- apps packages scripts .github` returns nothing (exit 1) [git, run for this plan]. After the cut, the same
grep over `src` matches only `0057` to `0060` and `attended-migrations.ts`, whose list names
`0057_create_organization_settings.sql`; `0056` names none of them. Tests and docs may match too.

**Main's deployed code on a database at `0060`: yes.** The paths that differ:

| Path | Reads a new table? | At 60 | Evidence |
| --- | --- | --- | --- |
| Request handling, host resolution | No | Unchanged. `0056` adds checks main never violates (it inserts no host or organization) | [src: grep above] |
| Inserts into the ten guarded tables (registration, staff price, translation and singleton writes) | No | Each insert calls the trigger function, which returns at once for `app_designs` | [src: HEAD `0060...sql:91-93`]; the application role's suites passed at 60 on `lemn_conf_m23_test` (nine files and the platform store, 330 tests) [doc: owed checks, results of 2026-12-24/25]. The cost per insert is not measured [inf: small] |
| Nightly `prune-rate-limits` | No | Main's prune touches `rate_limit_counters` only; the platform prune is M23 code | [src: grep above; M23's prune changes are in `apps/web`, left out] |
| Nightly backups (designs, presets, price dashboard) | No | Main's export reads six tables; `organization_settings` is not backed up | [src: main `price-dashboard-row-source.ts`] |
| Staff change digest | No | Unchanged | [src: grep above] |
| Deleting an organization | Foreign keys | A purge must delete `organization_settings` and `organization_signups` rows first (23503 otherwise). Main has no organization delete outside test supports | [src: `grep 'delete from organizations'` over main `apps/web/src` and `packages/persistence/src` finds none] |
| `migrate:status`, `migrate`, `migrate:attended-pending-check` from a checkout at `0055` | Ledger | `diverged` / refused, exit 1 | [src: main `migration-plan.ts:48-76`; doc: HEAD runbook 2992-3025] |
| Break-glass from main's pre-merge runbook | Catalogue | Generator stops at 57+ | [src: main runbook; HEAD's diff adds `expected_later`] |
| `rolling-back-a-deploy.md` | Ledger | Its `migrate:status` check from an older checkout reads `diverged`. The rolled-back app still runs | [src: main runbook :46-50] |

## 4. CI, staging grants, and the provisioning role (question 5)

- **CI needs no application-role grant on staging.** CI never sets `DATABASE_URL` [src: main `ci.yml:243-246`], so
  every `*.application-role` file and the catalogue arms of `application-role-privileges` skip there [src: main
  `application-role-privileges.test.ts:262`; `rls-organization-isolation.application-role.test.ts:30`]. On staging,
  `app_designs` holds only `0036`'s two `SELECT` grants [doc: main environments guide :136-137].
- **`app_provisioning` files skip cleanly in CI.** `migration-0060.provisioning-role.live` needs both
  `TEST_DATABASE_URL` and `PROVISIONING_DATABASE_URL`, warns `[live-suite skipped]` and skips the whole describe
  [src: HEAD :44-58, 185]. No other file in the cut names the role except as a string in a filter or a text check
  [git: grep of the cut's tests for `regrole`/`app_provisioning`]. Whether the role is visible on the staging database
  does not matter to the cut. It may be: M23 recorded that every database of the staging project lists it
  [doc: `M23-blocked-and-owner-questions.md` A.5].
- **Locally it is different.** Repo-root `.env.local` holds `DATABASE_URL` for **preview's** `app_designs`, and the
  persistence suite reads it [doc: environments guide :64]. So the three new catalogue arms run against preview. They
  skip while the tables are absent ("once it exists"), and **fail once the owner has applied the files on preview and
  not issued the grants**. Hence O2 ties grants to the apply. The `rls-*` and `0051-0052 ... application-role` files
  are not affected by the order: they need `DATABASE_URL` and `MIGRATION_DATABASE_URL` to reach **one listed test
  database** and fail, never skip, otherwise [src: main `tests/support/two-role-connections.ts:36-42, 57-72`]. With
  preview and production in the two files they already fail locally today, with or without this cut.
- **CI never proves `0060`'s guard.** Its proof is the run on `lemn_conf_m23_test` (probes P6 to P8, 15 + 15 + 12 + 65
  tests as the role) [doc: owed checks, results at version 60]. The pull request says so.
- **`migration-0057.live` creates a role** inside a transaction it always rolls back, and skips that arm if the owner
  role may not create one [src: HEAD :617-630]. M23 asked the owner's yes each time on its own database [doc: owed
  checks, version-58 notes]. On staging in CI it would run on every push: see O3.

## 5. Build order, slices and gates (question 6)

Review tier: **Full** (persistence, migrations, a production schema). Adversarial QA, then logic and clean-code review
in parallel. Each slice is small in production files (six `src` files in all: five SQL files and the attended list), so one implementation dispatch covers S1
to S3. QA gates review.

| Slice | Work | Reading |
| --- | --- | --- |
| S1 Branch and migrations | New worktree from `origin/main` (`7ff63691`), new branch. Copy section 2.1 and 2.2 byte for byte from `0d4e7a18`. Check `git diff 0d4e7a18 -- packages/persistence/src/migrations` is empty | This plan §1, §2.1-2.3; ADR 0096 d5, d8; ADR 0169 d2; main `migrate.ts`, `migration-plan.ts`, `attended-pending-check.ts`, `migration-safety.ts` |
| S2 Tests and supports | Copy §2.5 "whole" and §2.6. Apply the deploy-order test hunks. Make the three "in part" edits. Run the persistence suite **offline** (S4) | This plan §2.5-2.6, §0.2 table; HEAD `M23-owed-database-checks.md` (version-60 section); main `tests/support/test-organizations.ts`, `tenant-tables.ts`, `live-suite-census.test.ts` |
| S3 Docs | §2.7. The new grants-runbook section and STATUS entry in this plan's words. The owed decision (§9) | This plan §2.7, §7, §9; HEAD grants runbook 2706-3420; HEAD `m18-break-glass.md`; ADR 0201 |
| S4 Offline gates | In the new worktree: `load-env.ts` reads only the worktree's own root (`packages/persistence/../..`) and never overwrites a variable already set (`??=`) [src: main `load-env.ts:5-6, 37-44`], and a new worktree has no untracked `.env*.local`. First confirm no connection variable is exported in the shell, by name only (`env \| grep -o '^[A-Z_]*DATABASE_URL'` prints nothing). Then `pnpm check`. Every live file must report `[live-suite skipped]`; quote two. `pnpm --filter @lemnaria/persistence run migrate:unattended-check` must print "10 attended files recognised by name" | `docs/best-practices/ci-and-local-gates.md`; `docs/WORKFLOW.md` R9 |
| S5 Point of no return (owner's go on O1 and O3; without an answer to O3, take `migration-0057.live` without its role arm) | 1. Owner reads `0056`'s two preflight queries on staging (read-only; no rows expected). 2. With `TEST_DATABASE_URL` naming staging, run **one runner file alone** first, from `packages/persistence`: `pnpm exec vitest run tests/count-csp-reports-for-tests.live.test.ts`. That applies `0056` to `0060` before any runner-less file runs: the cut's cleanup list deletes from `organization_signups`, so a runner-less live file that runs first on a database at 55 is red [doc: owed checks, step 5]. 3. `pnpm ci:local`. 4. Push, open the pull request, CI, merge the same day (after O6) | This plan §0.2, §4 |

**Reading, QA:** this plan §0-§3 and §6; main `migration-plan.ts`, `migrate.ts`, `attended-pending-check.ts`,
`.github/workflows/deploy.yml`; HEAD `0056` to `0060`; the §0.2 table; `docs/best-practices/browser-and-visual-qa.md`
is not needed (nothing visible changes).
**Reading, logic reviewer:** this plan §0-§3, §6; ADR 0096 d5 and d8; ADR 0201 decisions 2, 5, 6 and *Status*; the
diff of the pull request against `origin/main`.
**Reading, clean-code reviewer:** this plan §2; the diff; `docs/best-practices/engineering-conventions.md`.

**Gates.** `pnpm check` offline before S5; `pnpm ci:local` at S5 (it runs the e2e gate, which needs
`TEST_DATABASE_URL`). The e2e shard budget is unaffected: no spec changes [inf: the cut changes nothing under
`apps/`]. **The persistence exclusive legs gain two files** (`migration-0056.live`, `migration-0057.live`, both
exclusive [doc: HEAD `live-suite-census.test.ts` entries]). Read the three exclusive legs' durations on the pull
request's run against their 45-minute ceiling [src: main `ci.yml:212`]. Their durations were never measured.

## 6. Acceptance criteria (falsifiable)

1. `rtk proxy git diff 0d4e7a18 <pr-head> -- packages/persistence/src/migrations` prints nothing.
2. `rtk proxy git diff --stat origin/main <pr-head> -- apps packages/*/src package.json pnpm-lock.yaml` lists exactly the
   five SQL files and `packages/persistence/src/attended-migrations.ts`.
3. `rtk proxy git diff origin/main <pr-head> -- packages/persistence/src/{migration-target,test-database-url,repeat-policy,retry-on-transient-failure,index}.ts`
   prints nothing. `rtk proxy git grep -n 'lemn_conf_m23_test\|SHARED_TEST_DATABASE_NAMES' <pr-head> -- packages apps
   scripts .github` finds nothing.
4. The grep of §3, run at `<pr-head>` over `apps packages/*/src scripts .github`, matches only `0057` to `0060` and
   `attended-migrations.ts`.
5. `migrate:unattended-check` exits 0 and prints "10 attended files recognised by name". `attended-pending-check.test.ts`
   and `migration-safety.test.ts` pass.
6. Offline `pnpm check` exits 0, with live files skipped, not failed.
7. At S5 the runner file passes, and then every persistence live file passes against staging. If `migrate:status test` is
   run as well, `MIGRATION_DATABASE_URL` must be set in the shell to staging's owner string for that command: the file
   `.env.migration.local` names production, and ADR 0169's check would refuse the label `test` [doc: environments guide
   :66; ADR 0169 d1]. It then reads level, version 60.
8. The pull request's CI is green, and each exclusive leg finishes under 45 minutes.
9. **Must not:** no executable statement of `0056` to `0060` (as `executableStatementsOf` in `migration-safety.ts` splits
   them; the headers' prose says "before the grant") is a `CREATE ROLE`, `GRANT` or `REVOKE`; no file of `3f06f390`'s
   list differs from main; no `apps/` file changes.
10. After the owner's apply on each environment (§7): `migrate:status <env>` level at 60, exit 0;
    `migrate:attended-pending-check <env>` exit 0; ten `provisioning_insert_guard` triggers enabled; `select count(*)
    from pg_roles where rolname = 'app_provisioning'` answers 0.

## 7. What the pull request text must say, and the owner's commands (corrected for this cut)

**The text says:**

- **Safety at `0055`:** no running code changes; the grep and the stat of criteria 2 and 4, quoted.
- **Before the merge:** staging went to 60 at S5; every other branch must take `main` before its next live run.
- **After the merge:** nothing deploys a migration; Vercel builds as before. The owner applies in an attended session,
  preview then production. `deploy.yml`, if dispatched before that, stops at `migrate:attended-pending-check`.
- **Grants:** none are needed by any code in this pull request. O2 decides whether the `app_designs` grants are issued
  with the apply. `app_provisioning` is created nowhere.
- **Not proved in CI:** `0057`'s text checks, `0058` and `0059` live, and `0060`'s guard as the role. Proved on
  `lemn_conf_m23_test` [doc: owed checks].
- `organization_settings` is not in the nightly export until M23 lands.

**The owner's commands, per environment** (preview first, then production; one attended session each; from a checkout of
the merge commit; `MIGRATION_DATABASE_URL` set in the shell for that environment and never printed). From the runbook,
with these corrections: one run applies five files; the merge precedes the apply; the `app_provisioning` section and its
`regrole` read-back are not run.

1. `pnpm --filter @lemnaria/persistence run migrate:status <env>`. Expect behind by five files (`0056` to `0060`), exit
   1. `pnpm --filter @lemnaria/persistence run migrate:attended-pending-check <env>`. Expect exit 1 naming `0057` and
   `0060`.
2. As the owner in the SQL editor, read-only:
   - the organizations query (1 `platform`, 2 `lemnaria`, exact display names);
   - `to_regclass` of the three tables (all null);
   - `select to_regprocedure('public.refuse_provisioning_insert_for_an_existing_organization()')` (null);
   - `select count(*) from pg_trigger where not tgisinternal` (0);
   - `select max(version), count(*) from public.schema_migrations` (55 and 55);
   - `0056`'s two queries (no rows);
   - the open-transactions query (none older than a minute, none idle in transaction);
   - the identity row of `m18-deploy-order.md` (`rolbypassrls` true).

   Then `rollback;`.
3. `pnpm --filter @lemnaria/persistence run migrate <env>`, then `migrate:status <env>` (level, 60, exit 0), then
   `migrate:attended-pending-check <env>` (exit 0).
4. `pg_default_acl`: no row naming `app_designs` or `PUBLIC` for tables.
5. If O2 says now: the two statements of the `0057`/`0058` section and the three of the `0059` section, exactly as
   written there. Then their read-backs.
6. Read back: row security and the one policy on `organization_settings`, and its two seeded rows (`0057`/`0058` step
   3); the ten triggers and the function, and 60/60 (`0060` section). Also `select count(*) from pg_roles where rolname =
   'app_provisioning'`, expecting 0.
7. If O2 said now: run `application-role-privileges.test.ts` with `DATABASE_URL` for that environment's `app_designs`.
   Quote its `reached database` line; the three new arms must run and pass.
8. Load a Lemnaria page: unchanged (shop phone shown).

## 8. M23 takes `main` afterwards; what "final" means for M21 (question 7)

**For M23:**

- **Rule, from the cut until M23 has taken `main`: nobody edits a taken file on M23's branch, and M23 takes `main`
  straight after the merge.** The merge base stays `fa02e61e`, so a file added on both sides merges cleanly only while
  both copies are identical. A later M23 edit to one of them is an add/add conflict [inf: git's three-way merge].
- Under that rule, files taken whole merge cleanly. Files with M23's hunks applied onto main's copy
  (the deploy-order runbook and its test, the grants runbook) usually merge cleanly, because both sides carry the same
  M23 hunks [inf].
- Expect conflicts only in the "in part" files (`application-role-privileges`, `qa-m18-w1-organization-tables`,
  `live-suite-census`), the new grants-runbook section and STATUS. Resolve them by keeping M23's version plus main's
  non-M23 hunks.
- `migration-target.ts` and `test-database-url.ts` conflict as before. `M23-blocked-and-owner-questions.md` §D already
  rules: revert `3f06f390`, remove the list by hand, and the files end as main has them.
- After that, M23's live runs are refused on `lemn_conf_m23_test` unless it is allowlisted again (O5). Staging at 60 is
  now compatible with M23's files.
- The other developer's uncommitted edits are in files this cut leaves alone, so the merge does not touch them. They
  must be committed or set aside by their owner before M23 merges.

**"Final" for M21:**

- Once merged, `0056` to `0060` are frozen by checksum on `lemn_conf_m23_test`, staging and, after §7, preview and
  production. Any change is a new migration.
- M21's `0061` is written on a branch that has merged this `main`. It must not assume `app_provisioning` exists or
  holds grants.
- `ATTENDED_MIGRATIONS` has ten entries; M21 appends its own.
- `TENANT_TABLES` is now 28 (with `organization_settings`), and `M18_TENANT_TABLES` stays the frozen 27.
- `0060`'s function is replaced only by M20 W6's own migration (`create or replace`) [doc: 0060 header 66-68].
- ADR numbers 0201 (and 0202, if O7 takes it) are used.

## 9. Risks, and the owed record

- **Staging is a one-way door** (§0.2). Mitigation: S5 last, after review; merge the same day.
- **`0056` fails on staging, preview or production data.** Rolled back whole; no file changes (the row is the owner's to
  fix). The preflight queries catch it first.
- **`0056` and `0060` locks.** `0056` blocks host lookups and `0060` blocks writers of ten tables while waiting on an
  open transaction. The runner sets no `lock_timeout` [doc: runbook 2780]. The preflight's open-transactions query
  is the only protection.
- **Local application-role runs against preview** go red between the apply and the grants (§4).
- **Exclusive CI legs** may approach 45 minutes.
- **Owed decision record (not written here; this plan may write one file only).** A dated record that M23's
  migrations land on `main` ahead of M23 for M21, with the order "merge, then apply". It records the alternatives of
  §0.2 and the reading that a schema-only change does not breach the 2026-08-27 rule "nothing ships mid-milestone"
  [doc: `docs/WORKFLOW.md`, *Nothing ships mid-milestone*]. The rule is about user-visible surfaces; that reading is
  [inf], so see O6. S3 writes it.

## 10. Questions only the owner can answer

**O1 and O3 block S5. O6 blocks the merge. O2, O4, O5 and O7 block nothing**: each has a default here (O2 grants with
the apply, O4 merge first, O5 decided when M23 takes `main`, O7 take ADR 0202).

- **O1.** May staging (`lemn-conf-v2-staging`) be taken to 60 at S5? This includes the read-only `0056` preflight there,
  and a freeze on pushes to `main` and live runs elsewhere until the merge.
- **O2.** Issue the `app_designs` grants for `0057`, `0058` and `0059` on preview and production with the apply? No code
  needs them yet, but without them a local privilege run against preview is red. **Recommended: yes**, as ADR 0201
  decision 6 already set out for `0059`. Alternatively defer `0059`'s three until the sign-up code ships.
- **O3.** `migration-0057.live` creates a role, never committed, in each CI run on staging. Give a standing yes, or
  take the file without that arm (the default if there is no answer).
- **O4.** The order: merge then apply (recommended), or apply then merge (M23's runbook order, written for code that
  reads the tables).
- **O5.** After M23 takes `main`: should M23 keep `lemn_conf_m23_test` (an allowlist line on M23's branch) or move its
  live runs to staging?
- **O6.** Does landing schema alone sit within "nothing ships mid-milestone"?
- **O7.** Take ADR 0202 (built on, not ruled) now, because M23's runbook sections cite it, or leave its citation
  dangling until M23?

## 11. What was not checked

- **No database was read.** Not read: staging's current ledger and its rows against `0056`'s rules, whether staging's
  CI owner role may create a role, and preview's and production's state (the task says 55).
- **Vercel's dashboard build and install commands** were not read; only `vercel.json` and `package.json`.
- **The runtime of the new exclusive files** was not checked.
- **HEAD's changed tests were classified by imports and diff hunks, not read line by line.** A "whole" file might still
  test behaviour of a left-out module. S2's offline run and QA decide. The same goes for any docs link check.
- `apps/` imports no persistence test support: `git grep 'persistence/tests' origin/main -- apps` finds one comment
  only (`apps/web/tests/lib/server/backup-presets.test.ts:15`) [git]. Checked, not open.
- **Open pull requests** were checked once (`gh pr list`: none, 2026-12-25).
