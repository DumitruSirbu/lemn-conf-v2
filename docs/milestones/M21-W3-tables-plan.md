# M21 W3 — The two tables: dispatch plan

> **STATUS: OFFLINE PART DONE, REST WAITING — 2026-12-25.** Wave W3 of
> [`M21-consumer-organization-free-limits-and-premium-cabinet-types.md`](M21-consumer-organization-free-limits-and-premium-cabinet-types.md)
> (the parent plan). Branch `claude/m21-free-limits-aef6a8`, written at `7ff63691` (main after M18's close). Every
> slice follows [`../WORKFLOW.md`](../WORKFLOW.md); QA gates review.
>
> **Slice states.** **S1a, S1b and S3 (without the cron schedule): done**, commit `6ef37d5b`; QA and the logic,
> clean-code and security reviews closed, no blockers. Coordinator's run: persistence 14 files / 251 passed, web 14
> files / 459 passed, both `tsc --noEmit` exit 0; lint and format passed by the commit hook (relayed). **S0, S2a, S2b,
> the `vercel.json` entry and every live test: not started**, waiting on M23's `0056` to `0060` (D1). **Not run:** any
> SQL on a real Postgres, any live test, the whole persistence suite, `pnpm check`, `pnpm ci:local`, e2e, CI.
> `lemn_conf_m21_test` exists since 2026-12-25, empty (§7).

**Evidence tiers.** **[src]** read in this tree at `7ff63691`, with file:line. **[m23]** read through git from
`claude/m23-organization-sign-up-1e51ff` at `0d4e7a18` (unmerged; never its worktree). **[doc]** a repository document,
quoted by section. **[inf]** reasoning, with what would falsify it. **[pg]** PostgreSQL behaviour stated from memory and
**not re-fetched**: no documentation tool was available to this planner. Each [pg] claim has a live criterion that
falsifies it.

## 1. Goal and what W3 is not

W3 builds two tenant tables and what reads and writes them for organization 1 (the consumer platform):

- `daily_allowance_usage`: the per-account daily count of new kitchens (parent plan §6.5).
- `account_premium_passes`: the expiry of an account's premium pass (§6.2, §6.7).

For each table W3 builds the migration, the port, the statements, the Neon store under the scoped executor, the fake and
the contract. It also builds the grants (applied by the owner), the prune of old usage rows, and the live proofs.

**W3 wires nothing into a route a user reaches.** The mint and copy checks are W4. Nothing in `apps/web/src` changes
except the new prune runner, its cron route and one `vercel.json` entry (S3). **Organization 2 (Lemnaria) sees no
change:** no statement of W3 runs under a manufacturer organization in production code.

**Must not happen in W3.** These are in addition to the parent plan's §2.

- Any live run, migration or CI job of this branch reaches `lemn-conf-v2-staging`, `lemnaria_test`, any `lemn_conf_m18_*`
  database, `lemn_conf_m23_test`, preview or production.
- A file numbered `0061` or later exists in any commit that does not already contain S0 (D3).
- A tenant table is created without `ENABLE` and `FORCE ROW LEVEL SECURITY` and the canonical policy in the same file.
  The same applies to a table with a default on `organization_id`, a foreign key to `accounts`, or any `GRANT` inside a
  migration.
- A count is admitted beyond the figure. With figure 0 that includes the first spend of the day.
- Any edit to `apps/web/src/lib/server/rate-limit/prune-rate-limits.ts` or to `app/api/cron/prune-rate-limits/route.ts`.
  The edit ban covers comments too: Lemnaria's job, and M23 edits both files ([m23]).
- A test deletes a row it did not add, or touches organization 1's or organization 2's rows (ADR 0151).
- The application role is granted more than §4 D7 lists, or any `UPDATE` of a key column.

## 2. Decisions, with evidence

### D1 — Migration numbers: the runner refuses a gap, so S2 waits for M23's files

- **The runner refuses a missing version** [src]. `readMigrationFiles` requires versions consecutive from 1
  (`packages/persistence/src/migration-files.ts:73-93`). A directory holding `0055` and then `0061` throws
  `MigrationSequenceError` (*"expected version 56 … but found 0061…"*) before any database is read. The same function
  feeds:
  - the runner (`migrate.ts:58,61`);
  - the unattended screen (`migration-safety.ts:15`);
  - `attended-pending-check.ts:18`;
  - every offline test that reads the directory.

  So **a `0061` written on today's tree turns red everything that reads migrations.** Temporary numbers (`0056`, `0057`)
  are no way out either. Once applied to `lemn_conf_m21_test` they collide with M23's files:
  - a rename is refused (`migration-plan.ts:98-109`);
  - a changed checksum is refused (`:111-117`).
- **Files arriving after a later one was applied** [src]. Suppose `0056`–`0060` arrived on a database where `0061` was
  already applied. `assertNothingEarlierIsStillPending` (`migration-plan.ts:123-135`) refuses: *"the database skipped a
  migration"*. This state cannot be reached through the runner, because the contiguity check fires first. It could only
  come from hand edits to the ledger, which agents never make.
- **Decision.**
  - S2 (the migrations and every list that names a table) is dispatched only on a tree that holds M23's `0056`–`0060`
    byte-identical to what M23 merges.
  - **Ruled 2026-12-25 by the session coordinating the milestones: wait for M23's merge to `main`, then merge `main`
    into this branch. Do not merge M23's branch here.** Merging it is the owner's decision, not made yet.
  - **Fallback**, only if the owner decides so: merge M23's branch tip into this branch after S0. This brings M23's
    unmerged later commits, its own S0 (allowlist `lemn_conf_m23_test`) and the conflict set in D3.
  - **M21's files are `0061_create_daily_allowance_usage.sql` and `0062_create_account_premium_passes.sql`**, assigned
    now because M23's last is `0060` [m23: `git ls-tree`]. If M23 adds a migration before it merges, M21 renumbers
    **before anything of M21 is applied anywhere**.
  - No M20 or M22 branch holds a migration today [src: `git branch -a`; the only other L4/L5 branch,
    `claude/payments-premium-l4-l5-775efe`, ends at `0042`].
- **Does `lemn_conf_m21_test` survive M23's merge?**
  - Built from `main` (`0001`–`0055`) and then from a tree holding M23's merged files: yes. The runner applies `0056` to
    `0062` in order, and nothing of M23's was applied there earlier.
  - Built under the fallback (M23's branch merged early): it survives only if M23's `0056`–`0060` bytes are unchanged at
    M23's merge and M23 adds no `0061`. M23's own records freeze them:
    - `0059` from `37942d45`;
    - `0060` from `3fe0445c`;
    - `0056`–`0058` once applied on `lemn_conf_m23_test` [m23: `M23-owed-database-checks.md`].
  - **If either condition breaks**, the ledger disagrees (checksum or rename refusal) and the database is unusable. The
    remedy is the owner's: a new database (resources are add-only). Agents never edit ledger rows.

### D2 — How M23's tables were born (the template)

- **`0057_create_organization_settings.sql`** [m23: file `:31-70`] is the template.
  - **Table:** `create table if not exists`, `organization_id bigint not null primary key references organizations (id)`,
    no default, named checks.
  - **Seeds:** under `set_config('app.org_id', …, true)`.
  - **Row security:**
    - a `do $$` block that raises if any policy other than `organization_isolation` exists;
    - `enable` and `force row level security`;
    - `drop policy if exists`, then `create policy organization_isolation … for all to public using (organization_id =
      (select nullif(current_setting('app.org_id', true), '')::bigint)) with check (…same…)`.
  - **Grants:** none in the file. Its header says the grant is *"a separate step by the owner"* and names the grants
    runbook.
  - **Attended:** yes, *"it changes row security, which the unattended screen refuses"*. It is listed in
    `ATTENDED_MIGRATIONS` [m23: `attended-migrations.ts` diff].
- **What the screen says to such a file** [src]. Only six shapes run unattended (`migration-safety.ts:43-64`). None of
  them is `alter table … enable/force row level security` or `create policy`, and `drop policy if exists` is diagnosed
  as *"drops a schema object"* (`:71-76`). A refused file that is not listed fails `migrate:unattended-check`
  (`attended-migrations.ts:6-9`). **So `0061` and `0062` are attended and must be appended to `ATTENDED_MIGRATIONS` in
  the commit that adds them.**
- **The later-migration rule fixes the shape** [src]. `laterMigrationIsolationFindings` holds every file after `0055`
  (`tests/support/later-migration-isolation.ts:7`) to this: a new non-platform table must be enabled, forced and given
  the canonical policy *in the same file* (`:53-56`). So: **one file per table, row security inside it.** A separate
  unattended `create table` followed by an attended file is refused.
- **What attended means at deploy** [m23: grants runbook, *"Nothing blocks a deploy that lacks them"*]:
  - `migrate:attended-pending-check` runs only in `deploy.yml`, which is `workflow_dispatch`;
  - Vercel's Git integration runs no migration check.

  So the order (migration, grant, then code) is the owner's written step and nothing else. W3's stores have no runtime
  caller until W4, so W3 alone cannot fail a request [inf]. The S3 cron route is the exception, since it runs nightly:
  see D8.
- **Does M23's `0060` (provisioning guard) cover the new tables? No.**
  - Its header (`0060:8-13` [m23]) puts a trigger only on the ten tables *"the role may insert into"*: the tables a new
    organization needs a row in. It adds that *"a later table that a new organization needs a row in is added to the
    seed, the grant, the guard and the privilege test together"*.
  - A new organization needs neither a pass nor a usage row, and `app_provisioning` gets no grant on either table, so no
    trigger is owed.
  - **Criterion W3-7 asserts `app_provisioning` holds nothing on either table**, where the role exists.

### D3 — S0: protect the shared databases, committed before `0061` exists

**S0 is deferred with S2, but it must be committed before any file numbered `0061` exists** (W3-0 checks the order).
Findings of the security and logic reviews, folded into S0's scope:

- **S0 produces a listed sweep** of every path that reaches a database: each reader of `TEST_DATABASE_URL`,
  `DATABASE_URL` and `MIGRATION_DATABASE_URL`, in code, scripts and CI, each shown to pass the guard or to be inert.
- **`load-env.ts` refills "unset" variables.** It sets each variable from the root env files with `??=`
  (`packages/persistence/src/load-env.ts:43`), so a variable that is merely unset comes back. So: run only in the
  worktree; set each excluded variable to `""`; and make every live file pass its test URL explicitly, enforced by a
  test. `readDatabaseUrl` and `readMigrationDatabaseUrl` already treat `""` as absent (`read-database-url.ts:16,50`,
  `!value`); S0 pins that in a test, and checks that `openApplicationDatabase` (`open-application-database.ts:14-16`),
  which skips that reader when handed a URL, is never handed `""`. The test readers treat `""` as absent too
  (`readTestDatabaseOverride`), but then `resolveTestDatabaseUrl` derives a URL from `DATABASE_URL` with
  `TEST_DATABASE_NAME` swapped in. So S0 also points that derived name at the wave's own database.

- **Today** [src]:
  - `ALLOWED_TEST_DATABASE_NAMES` is `["lemnaria_test", "lemn-conf-v2-staging"]` (`test-database-url.ts:20-28`).
  - Every live suite migrates the database it reaches: 30+ files call `runMigrations` in `beforeAll`, and
    `liveTestDatabaseUrl` passes that guard (`tests/support/live-test-database.ts:21,43-46`).
  - `load-env.ts:13` reads `.env.test.local` from the repository root. The main checkout holds one that points at
    `lemn-conf-v2-staging` ([doc] `environments-and-resources.md`, *Which file holds what*). This worktree holds none
    (checked by file name only; no contents read).
  - CI sets `TEST_DATABASE_URL` from the shared secret at job level (`.github/workflows/ci.yml:254,304,572,665,820`).
  - So once `0061` exists, any live run, local or CI, would apply it to the shared database. Its ledger would then be
    ahead of every other branch (M23's plan: *"turns every other branch red"*).
- **What M23 did** [m23]. M23's S0 (commit `3f06f390`; plan `M23-W1-host-gate-plan.md` §6 S0):
  1. narrowed the allowlist to its own database;
  2. kept a refusal of the shared names in `migration-target.ts`, and widened it to the `lemn_conf_m18_` prefix;
  3. made CI hand M23's branches an empty `TEST_DATABASE_URL`;
  4. updated the tests that pin the names.

  All of it is *"reverted in M23's last commit before its merge"*.
- **What `74052341` undid at M18's close** [src: `git show 74052341`]:
  - deleted `.github/actions/m18-test-database/action.yml` and its five callers;
  - restored job-level `TEST_DATABASE_URL` in `ci.yml`;
  - removed `lemn_conf_m18_test` from the allowlist;
  - deleted `scripts/gates/assert-m18-test-database.mjs` and its test, and the `gate:boundary` addition;
  - re-pinned `migration-target.test.ts`, `qa-8b-test-database-guard.adversarial.test.ts` and
    `apps/web/tests/e2e/support/e2e-server-database-url.test.ts`.

  `74052341` did **not** touch `migration-target.ts`. The shared-name refusal was undone one step earlier, on M18's
  branch, by **`eb4eb104`** (*"the shared test databases are listed again before the merge"*) [src: `git log
  --full-history -S SHARED_TEST_DATABASE_NAMES`, `git show --stat eb4eb104`]. That commit:
  - removed the refusal from `migration-target.ts` (−23 lines);
  - restored the two names in `test-database-url.ts`;
  - re-pinned `migration-target.test.ts`, `migration-target-cli.test.ts`, `qa-8b-test-database-guard.adversarial.test.ts`,
    `test-database-connection-errors.test.ts`, `test-database-url.test.ts` and
    `apps/web/tests/e2e/support/e2e-server-database-url.test.ts`;
  - noted it in `STATUS.md`, `environments-and-resources.md` and the M18 plan.

  **`eb4eb104`, read backwards, is S0's file list.** `eb4eb104` followed by `74052341` is the shape of M21's close
  revert.
- **Decision: the smallest S0 here**, four parts:
  1. `ALLOWED_TEST_DATABASE_NAMES = ["lemn_conf_m21_test"]`.
  2. In `migration-target.ts`, a refusal of shared names as ad-hoc labels. It is needed because, once off the allowlist,
     `migrate lemn-conf-v2-staging` would pass as *"the exact, unclaimed name"* (`migration-target.ts:101-108` [src]).
     The refused names are `lemnaria_test`, `lemn-conf-v2-staging`, and every name starting `lemn_conf_m18_` or
     `lemn_conf_m23_`.
  3. Re-pin the tests that name the databases. These are the six test files of `eb4eb104`, plus whatever the full
     offline persistence suite turns red. The other candidates are the grep hits for the names:
     `qa-8b-same-comparisons`, `qa-8b-connection-leaks`, `migration-cli-refusals`, `open-database.test.ts`,
     `open-database.session-reading`, `connection-value-display`, `qa-7t-s3-schema-status`, and support
     `listed-test-database.ts`, `two-role-connections.ts`, `qa-8b-swept-values.ts`.
  4. A dated *M21 database* note in `docs/best-practices/environments-and-resources.md` (names only).
- **No CI change.**
  - The allowlist alone makes CI refuse the shared secret. The refusal comes at import in every live persistence file
    (`live-test-database.ts:21`) and in Playwright's config (`apps/web/playwright.config.ts:167`). It never skips.
  - So on M21 pull requests the live persistence jobs and the e2e jobs go **red by refusal** until the close. That is
    the same outcome M23 chose with its empty value, at the cost of zero CI files.
  - The live suites run locally against `lemn_conf_m21_test` and are quoted.
  - **The claim that no other CI path reaches a database is [inf].** S0's QA sweeps every reader of `TEST_DATABASE_URL`
    (grep at dispatch) and shows each passes the guard.
- **Merge-conflict shape with M23** [src: `git merge-tree --write-tree HEAD claude/m23-…`, read-only, run before S0].
  M23 already conflicts with this tree in:
  - `test-database-url.ts`, `migration-target.ts`, `migration-target.test.ts`, `qa-8b-test-database-guard`,
    `e2e-server-database-url.test.ts`;
  - `.github/actions/m18-test-database/action.yml` (modify/delete);
  - `STATUS.md`, ADR 0156, ADR 0197.

  The cause is that M23 forked before `74052341`, and those conflicts are M23's to resolve. S0 edits the same five code
  and test files. If M23 resolves them to main's text, merging `main` into M21 afterwards conflicts only on S0's own
  lines, and the resolution is always *"keep M21's narrowed version"* [inf].
- **Close obligation (named commit "REVERT BEFORE M21's MERGE")**, to be listed in the parent plan's §11 at close:
  - revert S0 (allowlist back to the two names, the refusal removed, pins restored), as `eb4eb104` did for M18.
    **Order:** the revert is the last commit, made once preview and production hold `0061` and `0062` and the numbers
    are final. Reverted earlier, it re-lists `lemn-conf-v2-staging` while the two files exist, and CI would migrate
    that database. An earlier revert needs the owner's recorded acceptance first;
  - add a dated note that `lemn_conf_m21_test` is off the allowlist, the database kept, and retiring it the owner's call;
  - no CI file to restore, because S0 touches none.

### D4 — The usage table and its statements (`0061`)

**Table** [inf; checks follow `0012`'s id shape and `account-id-shape.ts:3`]:

```sql
create table if not exists daily_allowance_usage (
  organization_id bigint not null references organizations (id),
  account_id text not null
    constraint daily_allowance_usage_account_id_shape check (account_id ~ '^[A-Za-z0-9_-]{21}$'),
  day date not null,
  used integer not null
    constraint daily_allowance_usage_used_is_positive check (used >= 1),
  primary key (organization_id, account_id, day)
);
create index if not exists daily_allowance_usage_organization_day on daily_allowance_usage (organization_id, day);
```

- **After the table:** this is followed by the row-security block (D11). There is no
  foreign key to `accounts`, because ADR 0197 d10 leaves that undecided.
- **Judge and count, one statement.** The parent plan's §6.5 form is wrong at figure 0: its `where used < $figure`
  guards only the `do update` branch, so the first insert of the day always lands. Corrected form (organization from
  the scope, and `organization_id` first in the insert list, per M18 §5.2 and `organization-predicate-census.ts`):

  ```sql
  insert into daily_allowance_usage as allowance (organization_id, account_id, day, used)
  select $org::bigint, $account::text, $day::date, 1
  where $figure::int >= 1
  on conflict (organization_id, account_id, day)
  do update set used = allowance.used + 1
  where allowance.used < $figure::int and allowance.organization_id = excluded.organization_id
  returning allowance.used
  ```

  - **One row returned:** spent, `usedToday = used`.
  - **No row:** refused, and nothing written.
  - **The organization guard** is redundant with a key led by `organization_id`. It is kept because it costs nothing and
    the statement census reads it [inf].
  - **[pg] behaviour, falsified by W3-4 and W3-5:**
    - `insert … select … where false` inserts nothing;
    - a `do update … where false` returns no row and raises nothing;
    - under READ COMMITTED a concurrent conflict is re-evaluated against the committed row, so 2F concurrent calls give
      exactly F rows.
  - **Isolation:** sent with `isolation: "ReadCommitted"` named, as the mint does (ADR 0197 note of 2026-12-13, R1).
    Under REPEATABLE READ or SERIALIZABLE a concurrent conflict raises a serialization failure [pg].
- **`day`:**
  - bound as `'YYYY-MM-DD'` text with `::date`;
  - **never selected back**, so the driver never turns it into a JavaScript `Date`.
  - The port validates the text before any statement: four-digit year, a real calendar date (`2024-02-29` accepted,
    `2025-02-29` refused), and the same text after a UTC round trip.
  - W2's `allowanceDayOf` is not committed at `7ff63691` [src: `src/entitlement/` holds W1's three files]. An
    untracked W2 draft (`daily-allowance.ts`) appeared in the worktree on 2026-12-25 while this plan was written [git
    status]. Either way W3 does not import it, so W3 does not wait on W2. W4 passes `allowanceDayOf(now)`, and a W4 test pins that the two agree.
- **Repeat policy: `cold-start-only`**, as `recordHits` uses (`neon-rate-limit-store.ts:61-65`, ADR 0149 S2). The
  statement is not idempotent. An empty reply is not repeated: it surfaces as a store error, and W4 refuses the mint
  (fails closed).
- **What a lost reply costs, stated plainly** [inf, ADR 0149 §3]. Suppose a send landed and its reply was lost, either
  after a cold-start refusal or as an empty reply. Then the count is one higher than the answers the caller saw. **At
  figure 1 that costs the account its whole day: no kitchen, and every later attempt refused until the next UTC day.**
  It errs high, never low, the same accepted class as the parent plan's §10 *count-before-mint*. A per-request
  idempotency key (for example the design id W4 is about to mint) would remove it. That is W4's call, and is recorded
  as risk R4.
- **Validation of the reply:** exactly zero or one row, and `used` an integer in `[1, figure]`. Anything else raises
  `DailyAllowanceStoreError("spend an allowance")`, the unexpected answer.
- **The read** `usedOn({ accountId, day })`, built now because W2's `new-kitchen` subject needs `usedToday` for W5's
  locked offer:
  - statement: `select used from daily_allowance_usage where organization_id = $org and account_id = $a and day = $d::date`;
  - answers `0` when there is no row;
  - **display only, never a judge.** W4 decides only with the upsert. A read-then-write check would race [inf].
- **The prune:**
  - statement: `delete from daily_allowance_usage where organization_id = $org and day < $firstKeptDay::date`;
  - answers the count;
  - repeat `any-transient`, since a delete repeats harmlessly and the count is then a lower bound;
  - no `for update` CTE: unlike `rate_limit_counters` there is no lock-order cycle to prevent, because a spend touches
    one row of today and the prune touches only days before the cutoff [inf].

### D5 — The pass table (`0062`)

**Table:**

```sql
create table if not exists account_premium_passes (
  organization_id bigint not null references organizations (id),
  account_id text not null
    constraint account_premium_passes_account_id_shape check (account_id ~ '^[A-Za-z0-9_-]{21}$'),
  expires_at timestamptz not null
    constraint account_premium_passes_expires_at_in_range
      check (expires_at >= '2000-01-01 00:00:00+00' and expires_at < '10000-01-01 00:00:00+00'),
  updated_at timestamptz not null default now(),
  primary key (organization_id, account_id)
);
```

- **After the table:** this is followed by the same row-security block (D11).
- **The range check replaces an `isfinite`-only bound** (security review). `'infinity'` or `'-infinity'` would make the
  driver's `Date` invalid [inf]. The check `expires_at >= '2000-01-01' and expires_at < '10000-01-01'`, with UTC-explicit
  literals, excludes both infinities and any date the driver's `Date` cannot hold sensibly. The name
  `account_premium_passes_expires_at_in_range` is proposed here; W3-2 tests both ends. The `[pg]` claim that a
  timestamp literal with a five-digit year parses is falsified by W3-2's live arm.
- **Read:** `expiryOf(accountId)` answers `NO_PREMIUM_PASS` (a frozen special-case value, never `null`) or
  `{ kind: "expires", expiresAt: Date }`.
  - It parses `expires_at` as `neon-rate-limit-store.ts:157` does (`Date | string`) and refuses an invalid date as an
    unexpected answer.
  - Repeat `any-transient`.
- **No production writer.** The writer is M22 W5's purchase, so M22 designs its statement (extend from
  `greatest(now, expires_at)`).
- **The test-only writer lives in `tests/support/plant-premium-pass.ts`, not `src/*-for-tests.ts`.**
  - Nothing outside `packages/persistence` needs it: `apps/web` has no live harness (`qa-m18-w7-prune-job-counts.live.test.ts`
    header [src]), and W4 tests on fakes.
  - Keeping it in `tests/` means no index export, no `requireTestRunner` entry (`require-test-runner.test.ts:44` lists
    each `src` test-only function), and no tenant-store or raw-opener census entry: those scan `src/`
    (`tenant-store-census.test.ts:15-18`).
  - Shape: the owner credential (`liveTestDatabaseUrl`) and one `sql.transaction([set_config('app.org_id', $org, true),
    insert … on conflict (organization_id, account_id) do update set expires_at = excluded.expires_at, updated_at =
    now()])`. The context is set in the transaction, so it works whether or not the owner bypasses row security.
  - **Re-created with the live tests** (it is not in `6ef37d5b`), usable from both credentials (owner and application
    role), and it refuses organizations 1 and 2.
  - The live-suite census classifies every file that imports it (`live-suite-census-scanner.ts:58-59`).
- **Rows outlive the account.** The parent plan's §6.7 says pass rows *"expire with the prune"*. That is false: only
  usage is pruned, and the application role gets no `DELETE` on passes. Removing a deleted account's pass is owed to the
  account-deletion path (backlog 335) and to M22. Recorded as R6.

### D6 — Ports, stores, fakes, contracts

| File (`packages/persistence/src/`) | Exports |
| --- | --- |
| `daily-allowance-store.ts` | `DailyAllowanceStore { spendOne({ accountId, day, figure }): Promise<AllowanceSpend>; usedOn({ accountId, day }): Promise<number>; pruneDaysBefore(firstKeptDay: string): Promise<number> }`; `AllowanceSpend = { kind: "spent"; usedToday: number } \| { kind: "refused" }`; `DailyAllowanceStoreError(operation, options)` (operations `"spend an allowance" \| "read the day's use" \| "prune ended days"`; message fixed, cause a `ReducedCause`, ADR 0146); `requireAllowanceDay`, `requireAllowanceFigure` (safe integer ≥ 0) |
| `daily-allowance-statements.ts` | `spendOneStatement`, `usedOnStatement`, `pruneDaysBeforeStatement`, each `(scope, …)` |
| `neon-daily-allowance-store.ts` | `NeonDailyAllowanceStore(executor: ScopedExecutor<NeonStatement>)` |
| `fake-daily-allowance-store.ts` | `FakeDailyAllowanceTables`, `FakeDailyAllowanceStore(organizationId, tables?)`, partitioned by organization the way `fake-rate-limit-store.ts:27-46` is |
| `premium-pass-store.ts` | `PremiumPassStore { expiryOf(accountId): Promise<PremiumPassReading> }`; `NO_PREMIUM_PASS`; `PremiumPassStoreError("read a premium pass", options)` |
| `premium-pass-statements.ts` | `expiryOfStatement` |
| `neon-premium-pass-store.ts`, `fake-premium-pass-store.ts` | the Neon store; the fake (`FakePremiumPassTables` with a test-side `plant(organizationId, accountId, expiresAt)`) |
| `index.ts` | the exports above |

- **Validation:**
  - each store validates `accountId` with `requireAccountIdShape` (`account-id-shape.ts:8`) before any statement;
  - an invalid input throws a plain `Error` with no value in the message, as `requireAccountIdShape` does.
- **`spendOne` both changes state and answers.** The atomic judge-and-count needs that, as `recordHits` does. The doc
  comment says so, for the clean-code reviewer.
- **Contracts** (`tests/support/daily-allowance-store-contract.ts`, `premium-pass-store-contract.ts`) run on the fake
  and on Neon, in the shape of `rate-limit-store-contract.ts:20-30`:
  - `createStore`, `createRivalStore` (another organization of the same database), `newAccountId`, `propertyRuns`, and
    for passes a `plant`;
  - the two-organization cases are in W3-3.

### D7 — Grants (applied by the owner, never in the migration)

| Table | Grant to `app_designs` (`app_m18` on the test database) | Why |
| --- | --- | --- |
| `daily_allowance_usage` | `GRANT SELECT, DELETE ON TABLE public.daily_allowance_usage`; `GRANT INSERT (organization_id, account_id, day, used), UPDATE (used) ON TABLE public.daily_allowance_usage` | `SELECT` on the whole table covers what S0.4 found: a conflict target listing `organization_id` needs `SELECT (organization_id)` (ADR 0197 W0 note, *Grants (S0.4)*). It also covers `returning used` and the prune's `where` [pg]. `UPDATE (used)` only, so no key column moves. `DELETE` for the prune alone |
| `account_premium_passes` | `GRANT SELECT ON TABLE public.account_premium_passes` | Read only until M22 W5, which adds `INSERT` and `UPDATE (expires_at, updated_at)` in its own runbook section |

- **Never:** `TRUNCATE`, `REFERENCES`, `TRIGGER`, `ALL`, `WITH GRANT OPTION`, anything to `PUBLIC`, any grant to
  `app_provisioning`.
- **A source guard keeps the code inside these grants:** `packages/persistence/tests/qa-m21-w3-write-sites-source-guard.test.ts`
  (in `6ef37d5b`) reads statement text in `src/` and flags a write the grants would refuse. **Its limit:** it reads
  template-literal text in the files directly in `src/`, so a table name interpolated into a statement is not seen.
- **The runbook's preflight also reads `pg_default_acl`** (the runbook's existing step, `applying-a-table-migration-and-its-application-role-grant.md:49`), so a default privilege
  cannot grant more than listed here unseen.
- **Where:** a new section of `docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md`, *For `0061`
  and `0062`*, in the form of M23's `0057`/`0058` section [m23 `:2706-…`]:
  - the named commit;
  - preflight;
  - `migrate <environment>`;
  - read-back;
  - privilege test red before the grant;
  - the grant;
  - privilege test green as the application role;
  - preview first, then production;
  - *nothing blocks a deploy that lacks them*.
- **By whom:**
  - On `lemn_conf_m21_test`: the coordinator, on the owner's direct word for that database (§9).
  - On preview and production: the owner, at M21's close, before the merge.
- **Privilege test shape.** Two `guardedTest` cases in `application-role-privileges.test.ts`, in the shape of the
  `rate_limit_counters` case (`:1625-1650` [src]) and of M23's SELECT-only `organization_settings` case [m23]:
  - **usage:** effectively held table privileges are exactly `DELETE, SELECT`. Column `INSERT` covers exactly the four
    columns and column `UPDATE` exactly `used`, via `columnsHolding`. No `REFERENCES` and no grant option. Each refused
    column probe is refused.
  - **passes:** exactly `SELECT`, and no column `INSERT` or `UPDATE`.

  Both skip with a reason when the table does not exist.

### D8 — The prune: where it lives, what it iterates

- **Retention: 35 days, keyed on `day`.** `firstKeptDay` is the UTC day of the server's instant minus 35 days, and rows
  with `day < firstKeptDay` go. The constant is `DAILY_ALLOWANCE_RETENTION_DAYS = 35`, beside the runner.
  - Why 35: a support question about the last month's refusals can still be answered. The allowance itself needs only
    today's row.
- **Lives in `apps/web`**, as the rate-limit night does (`prune-rate-limits.ts:121-140` [src]). Persistence holds the
  store and its live proof; job orchestration and log lines are the application's. The file is
  `apps/web/src/lib/server/entitlement/prune-daily-allowance.ts`, and nothing in `rate-limit/` is imported or edited.
- **Iterates `{ kinds: ["consumer"], statuses: EVERY }`**, as ADR 0197 d11 asks: an explicit predicate on kind and
  status.
  - Only consumer organizations hold rows: W4 writes them for organization 1 only.
  - Every status, because a suspended organization's rows still age.
  - Lemnaria's organization gets no nightly transaction, which keeps *"no change for a manufacturer"*.
  - Each organization runs over `openJobScopedExecutor` (`job-scoped-executor.ts:50-64`), one store per organization
    per run.
- **Failure rules,** M18 W1b T-4 shape:
  - one organization's failure does not skip the others, and makes the night `failed`;
  - an empty list answers `failed` with a line whose `organizationId` is `"unresolved"` (ADR 0197 note of 2026-12-14,
    D3);
  - a listing failure answers `failed` with `directoryFailureFieldsOf`.
- **An environment with no host mapped to organization 1** [src]:
  - `0036:45` seeds organization 1 as `consumer` everywhere, and `listOrganizations` reads rows, not hosts;
  - so such an environment lists organization 1, prunes 0 rows and answers `pruned`;
  - `organizations_one_consumer` (`0036:31`) allows at most one consumer row, so the list never holds more than one
    today. The runner is written for N.
- **The failure rule is now in three places:** `pruneEveryOrganization` (`prune-rate-limits.ts:121`), the staff digest
  (`runStaffChangeDigestForEveryManufacturer`, `staff/run-staff-change-digest-for-manufacturers.ts:61`) and the new helper
  `apps/web/src/lib/server/organization/run-for-listed-organizations.ts`, used only by the new runner. Folding the two
  older copies into the helper is **backlog 440**, for after M23 merges, because it would edit Lemnaria's job and M23's
  diff.
- **Cron route** `apps/web/src/app/api/cron/prune-daily-allowance/route.ts` (built, `6ef37d5b`) and a sixth
  `vercel.json` entry (`"50 3 * * *"`):
  - the route exists; `apps/web/vercel.json` still lists five crons [src: read 2026-12-25];
  - **the `vercel.json` entry and the matching edit in `prune-rate-limits/route.test.ts` (the test that pins the whole
    list) land with the migrations (S2).** Earlier, the job would fail every night on a database without `0061` and the
    grant. *Nothing ships mid-milestone* (WORKFLOW), and M21 deploys whole after the owner applies `0061`, `0062` and
    the grants;
  - its own `503` and code (`DAILY_ALLOWANCE_PRUNE_FAILED`), so its failure never changes the rate-limit route's answer;
  - CRON_SECRET auth; the clock read in the route.
- **The cron count is settled** [doc: Vercel's docs, checked by the coordinator and relayed; not re-read by the scribe]: Vercel allows 100 cron jobs per project
  on every plan, so a sixth is fine. The earlier doubt (ADR 0188 `:414`) is closed.

### D9 — Live falsifiers: where, as whom, with what

| Criterion | File (new unless named) | Role | Variables (names only) | Organizations | Lock |
| --- | --- | --- | --- | --- | --- |
| W3-1b, W3-2 | `migration-0061-0062.live.test.ts` (M23's scratch-schema pattern, `scratch-schema-migrations.ts` [m23]) | owner | `TEST_DATABASE_URL` | none in `public` | exclusive |
| W3-3 Neon arm, W3-4 | `neon-daily-allowance-store.live.test.ts`, `neon-premium-pass-store.live.test.ts` | owner over `openScopedExecutor(org, liveTestDatabaseUrl)` | `TEST_DATABASE_URL` | two `manufacturer` test organizations per file, ids ≥ 3 (`test-organizations.ts:56-57`, `createTestOrganizations`) | shared |
| W3-5 | `daily-allowance-concurrency.live.test.ts` | owner via the executor | `TEST_DATABASE_URL` | the same | shared |
| W3-7 | `application-role-privileges.test.ts` (named); `daily-allowance-store.application-role.test.ts` (the spend and the prune as the application role under row security) | application role (and owner to plant) | `DATABASE_URL`, `MIGRATION_DATABASE_URL`, with `TEST_DATABASE_URL` set to `""` (`two-role-connections.ts:24-27,44-47`; §7 item 3) | two test organizations | none / shared |
| W3-8 | `daily-allowance-prune.live.test.ts` (in the shape of `qa-m18-w7-prune-job-counts.live.test.ts`) | owner, store over `openJobScopedExecutor` | `TEST_DATABASE_URL` | two | shared |

- **Kind does not matter at these tests' level.** Test organizations are `manufacturer` by the helper and must be: one
  consumer row is allowed (`0036:31`). The stores do not read kind; the kind filter is tested on fakes (W3-9).
- **Cleanup:** each file deletes its own rows by its organizations' ids, then its organizations
  (`removeMarkedOrganizations`). It never deletes by table-wide predicate, and never touches organization 1 or 2.
- **Concurrency of W3-5:** 2F calls via `Promise.all`, each on its own executor instance, so each is a separate HTTP
  transaction. The figures are F ∈ {1, 3} and F = 0.

## 3. Slices

S0 → S1a → S1b → **mini-review** (logic and clean-code, on S1's statements and stores) → **[gate: M23's migrations in
the tree]** → S2a → S2b → S3 (may follow S1a in parallel with S2; it needs only the port) → wave QA → reviews → the live
run (§9) → commit. One owner per file.

| Slice | Items | Production files | Paired tests (written or changed) | Reading |
| --- | --- | --- | --- | --- |
| **S0 Guard** (Light; security reviewer reads it) | (1) narrow the allowlist; (2) the shared-name refusal in `migration-target.ts`; (3) re-pin the tests; (4) the env-doc note | `packages/persistence/src/test-database-url.ts`, `migration-target.ts`; `docs/best-practices/environments-and-resources.md` | `migration-target.test.ts`, `qa-8b-test-database-guard.adversarial.test.ts`, `apps/web/tests/e2e/support/e2e-server-database-url.test.ts`, `test-database-url.test.ts`, and any other file the offline suite turns red (D3 list); new `qa-m21-w3-s0-guard.adversarial.test.ts` (registered in `live-suite-census.test.ts` as `gate: none`) | This plan D3; `test-database-url.ts:13-31`; `migration-target.ts:23-115`; `git show 74052341`; M23 S0 via `git show claude/m23-organization-sign-up-1e51ff:docs/milestones/M23-W1-host-gate-plan.md` (§6 S0); ADR 0006; `environments-and-resources.md` *M18 databases*, *Test-database isolation* |
| **S1a Usage store** (Full) | (1) port, errors, validators; (2) the three statements; (3) the Neon store (repeat policies, isolation, reply validation); (4) the fake; (5) the contract | `daily-allowance-store.ts`, `daily-allowance-statements.ts`, `neon-daily-allowance-store.ts`, `fake-daily-allowance-store.ts`, `index.ts` | `daily-allowance-statements.test.ts` (text pinned by hand, values, organization first; the census assertion waits for S2a, since `organization-predicate-census.ts:5` reads `TENANT_TABLES`); `neon-daily-allowance-store.test.ts` (mocked driver: `lose-the-first-reply.ts`, `recording-scoped-executor.ts`); `fake-daily-allowance-store.test.ts` (contract on fake); `tests/support/daily-allowance-store-contract.ts` | This plan D4, D6, §5 W3-3 to W3-6; parent §6.5; `rate-limit-statements.ts`; `neon-rate-limit-store.ts`; `fake-rate-limit-store.ts`; `rate-limit-store.ts`; `repeat-policy.ts`; `scoped-executor.ts:122-219`; `account-id-shape.ts`; ADR 0149 §3; ADR 0145; ADR 0146; M18 §5.2 |
| **S1b Pass store** (Full) | (1) port, `NO_PREMIUM_PASS`, error; (2) the statement; (3) the Neon store; (4) the fake with `plant`; (5) the contract | `premium-pass-store.ts`, `premium-pass-statements.ts`, `neon-premium-pass-store.ts`, `fake-premium-pass-store.ts`, `index.ts` | `premium-pass-statements.test.ts`, `neon-premium-pass-store.test.ts`, `fake-premium-pass-store.test.ts`, `tests/support/premium-pass-store-contract.ts`, `tests/support/plant-premium-pass.ts` (owner writer, D5) | This plan D5, D6; parent §6.2, §6.7; S1a's files as merged; ADR 0146; the `Never return null` rule (`engineering-conventions.md`) |
| **S2a Migrations and lists** (Full; after the gate) | (1) `0061`; (2) `0062`; (3) the attended list; (4) every tenant list and census (D10); (5) the migration text tests | `migrations/0061_create_daily_allowance_usage.sql`, `migrations/0062_create_account_premium_passes.sql`, `attended-migrations.ts` | new `migration-0061-0062-text.test.ts`; the D10 files | This plan D1, D2, D4, D5, D10; `0057` and its text test via `git show` (or the merged tree); `migration-safety.ts:17-140`; `later-migration-isolation.ts`; `tenant-tables.ts` and `m18-tables.ts` (merged tree); ADR 0197 d1, d2, d10, d11; ADR 0096 d5 |
| **S2b Runbooks and privilege test** (Full) | (1) the grants-runbook section; (2) break-glass: both tables in both `expected_later` lists, in the default-`2` exclusion, and in the re-enable transaction; (3) the privilege-test cases; (4) the runbook text tests | `docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md`, `docs/runbooks/m18-break-glass.md` (docs; no code) | `application-role-privileges.test.ts`, `m18-break-glass-runbook.test.ts`, `qa-m18-w8b-runbook-sql-shape.adversarial.test.ts`, `qa-m18-w8b-guard-drift-and-break-glass.live.test.ts` (merged-tree names) | This plan D7; the runbook's *Steps* and M23's `0057`/`0058` section; `m18-break-glass.md` on the merged tree (M23's `organization_settings` handling is the model); ADR 0197 W0 note (S0.4), W8b note; ADR 0008 |
| **S3 Prune runner and route** (Full) | (1) the one-place failure rule; (2) the runner (predicate, cutoff, lines); (3) the route; (4) the `vercel.json` entry | `apps/web/src/lib/server/organization/run-for-listed-organizations.ts`, `apps/web/src/lib/server/entitlement/prune-daily-allowance.ts`, `apps/web/src/app/api/cron/prune-daily-allowance/route.ts`, `apps/web/vercel.json` | `apps/web/tests/lib/server/entitlement/prune-daily-allowance.test.ts`, `…/organization/run-for-listed-organizations.test.ts`, `apps/web/tests/app/api/cron/prune-daily-allowance/route.test.ts`. **Changed:** `apps/web/tests/app/api/cron/prune-rate-limits/route.test.ts:373-392` pins the whole `crons` list (`toEqual` of five entries), so it gains the sixth. That is the one permitted edit to a rate-limit file, and it is a test. Check `staff-change-digest/route.test.ts:167-171` and `qa-s6b-route-and-wiring.adversarial.test.ts:405-414` (filters and `toContainEqual`, expected green). Route censuses: `apps/web/tests/app/api/qa-m18-w1b-route-census.adversarial.test.ts` here, and M23's `apps/web/tests/app/organization-census*.test.ts` with `organization-census-allowlist.ts` once M23 is in. A cron route that lands before M23 arrives must be added to M23's allowlist at that merge, or the census goes red. Also `log-organization-census`, `module-state-census` | This plan D8, W3-9, W3-10; `prune-rate-limits.ts` (read only); `app/api/cron/prune-rate-limits/route.ts` (read only); `job-scoped-executor.ts`; `organization-directory.ts:83-121`; `log-organization.ts`; `directory-failure-fields.ts`; ADR 0197 d11 and its 2026-12-14 note (D1, D3, D6) |

- **Excess, declared.** S2a counts three production files, but its list edits run to about 20 test files, each a
  mechanical one-line addition to a hand-written list. S2b is two runbooks. Both stay under five production files.
  Splitting S2a further would leave a tree where the migrations exist and the lists disagree, which is red by
  construction.

### D10 — Every list, census and catalogue that must learn the two tables (S2a)

Grepped for `rate_limit_counters` and `TENANT_TABLES` at `7ff63691` [src]; the M23 column is [m23]. **Re-grep on the
merged tree at dispatch**, because M23 restructures several of these:

| File | What it needs | Count literal? |
| --- | --- | --- |
| `tests/support/tenant-tables.ts` | a family `entitlements: ["daily_allowance_usage", "account_premium_passes"]`, last (M23 adds `settings` and `TENANT_TABLES_ADDED_AFTER_M18`) | — |
| `tests/support/test-organizations.ts:124` `ORGANIZATION_CLEANUP_TABLES` | both, before `organization_domains` | `test-organization-cleanup.live.test.ts` and its census reason (*"30 listed tables"* on M23 becomes 32) |
| `tests/support/tenant-insert-probes.ts` | `INSERT_STATEMENTS` entry for usage (`:131-135` is the model); passes into `TABLES_THE_ROLE_CANNOT_INSERT_INTO` (the role holds no `INSERT`) | `rls-organization-isolation` message *"one of the six"* becomes seven |
| `tests/support/no-default-inserts.ts` (+ `.test.ts`) | usage from the probe; passes hand-written | `toHaveLength(28)` |
| plants: `planted-organization-pair.ts`, `property-organization-pool.ts`, `w9-survivor.ts` | hand-written plants for both. Cloning organization 2's row is impossible, because it has none. Keep them **out of** `m18-rehearsal-plants.ts`'s `plantStatementsFor` if that also serves the frozen M18 rehearsal (check on the merged tree) | — |
| `tests/support/tenant-table-agreement.ts` / `tenant-table-agreement.test.ts:44` | both | yes |
| `row-security-catalogue.test.ts` | counts | *"28"* becomes 30 |
| `no-default.live.test.ts`, `rls-isolation-property.application-role.test.ts`, `rls-organization-isolation.application-role.test.ts` | read lists; check messages and counts | yes |
| `qa-m18-w1-organization-tables.adversarial.test.ts` | the index list: `daily_allowance_usage_pkey`, `daily_allowance_usage_organization_day`, `account_premium_passes_pkey` (M23 added `INDEXES_OF_0057`) | — |
| `migrate.test.ts` | `ALL_MIGRATION_FILE_NAMES` and the *"followed only by 0056 to 0060"* list | yes |
| `migration-files.test.ts`, `migration-safety.test.ts`, `attended-pending-check.test.ts` | the new names and the attended list | — |
| `later-migration-isolation.test.ts` | stays `[]` over the real files | — |
| `live-suite-census.test.ts` | one entry per new live or application-role file (D9); `live-suite-census-scanner.ts` `CONNECTION_OPENERS` gains `NeonDailyAllowanceStore`, `NeonPremiumPassStore` if constructed directly (M23 added its stores there) | — |
| `seed-reapply.ts` | nothing: a later table never had the default (M23's comment) | — |
| `tenant-store-census.test.ts` | nothing: the new stores open no connection | — |
| `rls-property-model.test.ts` | nothing (unit samples) | — |
| `migration-0051-0052-foreign-keys.live.test.ts` (+ `.application-role`) | expected none: on M23 its count is `TENANT_TABLES.length + composites + 2` [m23], so one foreign key per new table keeps it true. Verify by run | derived |
| `migration-0054-catalogue.live.test.ts` | none: reads `TENANT_TABLES_ADDED_AFTER_M18` on M23 [m23] | derived |
| `support/ledger-forget-floor.ts` | none expected: its comment classifies later files by tenant DML, and `0061`/`0062` hold none. Extend the comment if it enumerates files | — |
| frozen-M18 readers on M23: `migration-ledger-probe.test.ts`, `qa-m18-w8a-catalogue-checks`, `m18-deploy-order-runbook.test.ts`, `m18-contract-preflight-text.test.ts`, `migration-0037-0042-text`, `migration-0048-0053-*`, `migration-0054-text`, `migration-0055-text`, `m18-contract-catalogue.ts`, `m18-rehearsal-plants.ts` snapshots | none: each reads `M18_TENANT_TABLES` after M23 [m23 diff]. If a file still reads `TENANT_TABLES` on the merged tree, it is an edit | — |
| statement-rule suites: `qa-m18-w5-statement-organization-rule`, `qa-m18-w6b-preset-statements`, `support/organization-predicate-check.ts`, `support/qa-m18-w4b-block-scoping.ts`, `support/qa-m18-w6a-scope-census.ts`, `neon-session-store.two-organizations.live` | none: they read the list to recognise tenant tables in their own families' statements | — |
| M23's own: `tenant-tables.test.ts`, `tenant-table-readers.test.ts`, `qa-m23-w2-s1-*` | check on the merged tree: they may pin the families or `TENANT_TABLES_ADDED_AFTER_M18` to `["organization_settings"]` | likely |

### D11 — Full SQL text of `0061` and `0062`, for review

**Text for review, not a migration file, never run.** The tables are D4's and D5's. The row-security block takes the
form of `0054_enable_row_level_security.sql` (guard, conditional re-create, `enable`, `force`; read in full). The scribe
did not read M23's `0057` (unmerged), so D2's description of it is the only warrant for the file shape; the final files
follow `0057` on the merged tree. The headers (attended, frozen once applied) are written at S2a.

`0061_create_daily_allowance_usage.sql`:

```sql
create table if not exists daily_allowance_usage (
  organization_id bigint not null references organizations (id),
  account_id text not null
    constraint daily_allowance_usage_account_id_shape check (account_id ~ '^[A-Za-z0-9_-]{21}$'),
  day date not null,
  used integer not null
    constraint daily_allowance_usage_used_is_positive check (used >= 1),
  primary key (organization_id, account_id, day)
);
create index if not exists daily_allowance_usage_organization_day on daily_allowance_usage (organization_id, day);
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'daily_allowance_usage'::regclass and polname <> 'organization_isolation') then
    raise exception '0061: daily_allowance_usage holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'daily_allowance_usage'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on daily_allowance_usage;
    create policy organization_isolation on daily_allowance_usage as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table daily_allowance_usage enable row level security;
alter table daily_allowance_usage force row level security;
```

`0062_create_account_premium_passes.sql`:

```sql
create table if not exists account_premium_passes (
  organization_id bigint not null references organizations (id),
  account_id text not null
    constraint account_premium_passes_account_id_shape check (account_id ~ '^[A-Za-z0-9_-]{21}$'),
  expires_at timestamptz not null
    constraint account_premium_passes_expires_at_in_range
      check (expires_at >= '2000-01-01 00:00:00+00' and expires_at < '10000-01-01 00:00:00+00'),
  updated_at timestamptz not null default now(),
  primary key (organization_id, account_id)
);
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'account_premium_passes'::regclass and polname <> 'organization_isolation') then
    raise exception '0062: account_premium_passes holds a policy other than organization_isolation';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'account_premium_passes'::regclass and polname = 'organization_isolation'
                 and polcmd = '*' and polpermissive and polroles = '{0}'::oid[]
                 and pg_get_expr(polqual, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))'
                 and pg_get_expr(polwithcheck, polrelid) =
                     '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS "nullif"))') then
    drop policy if exists organization_isolation on account_premium_passes;
    create policy organization_isolation on account_premium_passes as permissive for all to public
      using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
      with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
  end if;
end $$;
alter table account_premium_passes enable row level security;
alter table account_premium_passes force row level security;
```

## 4. What can be done with no database, and what cannot

- **Without a database:**
  - S0, S1a, S1b, S2a, S2b, S3 in full;
  - every offline test;
  - the contracts on fakes;
  - the mocked-driver store tests;
  - the migration text tests;
  - the runbook text tests;
  - the S3 runner and route on fakes.
- **Only with `lemn_conf_m21_test`, migrated to `0062` and granted:**
  - W3-1b, W3-2 (live arm), W3-3 (Neon arm), W3-5, W3-7, W3-8;
  - the catalogue arms of the D10 files (`no-default.live`, `test-organization-cleanup.live`, the two `rls-*` files,
    `qa-m18-w1-organization-tables`, `migration-0054-catalogue.live`).
- **Only after M23 is in the tree:** S2a and S2b, and so every live arm.

## 5. Acceptance criteria (W3-1 … W3-11)

"Offline" means no database. Every sabotage pair is run both ways (WORKFLOW R6).

- **W3-0 (guard, S0).**
  - `ALLOWED_TEST_DATABASE_NAMES` is exactly `["lemn_conf_m21_test"]`.
  - `assertSafeTestDatabaseUrl` refuses URLs naming `lemnaria_test`, `lemn-conf-v2-staging`, `lemn_conf_m18_test`,
    `lemn_conf_m23_test`, `lemn_conf_m21_test2`, `lemn_conf_m21_test/`.
  - `resolveTestDatabaseUrl` derived from a `DATABASE_URL` alone is refused.
  - `assertDeclaredEnvironmentReaches({ environment: X, databaseName: X })` refuses X ∈ {`lemnaria_test`,
    `lemn-conf-v2-staging`, `lemn_conf_m18_test`, `lemn_conf_m18_drill2`, `lemn_conf_m23_test`}, and accepts `test`
    with `lemn_conf_m21_test`.
  - **Order:** the commit adding `0061` has the S0 commit as an ancestor (`git merge-base --is-ancestor`).
  - **Sabotage:** adding `lemn-conf-v2-staging` back turns the S0 QA file red.
- **W3-1 (born scoped, offline text).** For each of `0061` and `0062`:
  - exactly one `create table if not exists`;
  - `organization_id bigint not null references organizations (id)`, with no `default` on that column;
  - a primary key whose first column is `organization_id`;
  - no `references accounts`;
  - `0057`'s guard block, `enable`, `force`, `drop policy if exists organization_isolation` and `create policy
    organization_isolation` with ADR 0197 d2's expression in both `using` and `with check`;
  - no `grant`, no `insert`/`update`/`delete`, no function or trigger.

  `laterMigrationIsolationFindings(readMigrationFiles())` is `[]`. `migrate:unattended-check` passes with both in
  `ATTENDED_MIGRATIONS` and fails if either is removed.
  - **Sabotage:** deleting `force` from `0062` turns the isolation finding red.
- **W3-1b (born scoped, live catalogue, owner).** After `migrate test` on `lemn_conf_m21_test`:
  - both tables have `relrowsecurity` and `relforcerowsecurity` true;
  - exactly one policy each, `organization_isolation`, permissive, for all, to public, with the d2 expression;
  - `organization_id` not null, with no default;
  - one foreign key to `organizations`, none to `accounts`.

  The live catalogue files list every tenant table both ways (30 after M23's 28). An insert omitting `organization_id`
  fails 23502 as the owner and 42501 as the application role (ADR 0197 note of 2026-12-16, W9-2).
- **W3-2 (checks, live scratch schema).** Each named check refuses a row that breaks only it, asserted by constraint
  name:
  - `daily_allowance_usage_used_is_positive` (`used = 0`);
  - both account-id shape checks;
  - `account_premium_passes_expires_at_in_range`: refuses `'1999-12-31 23:59:59+00'`, `'10000-01-01 00:00:00+00'`,
    `'infinity'` and `'-infinity'`; accepts `'2000-01-01 00:00:00+00'` and `'9999-12-31 23:59:59+00'`.

  Nothing is written to `public`.
- **W3-3 (contracts; fake and Neon; two organizations).**
  - **Usage:**
    - A's spend leaves `usedOn` in B zero for the same account id and day;
    - A at its figure is refused while B's first spend for the same account id and day is admitted;
    - A's `pruneDaysBefore` leaves B's old rows;
    - the property: for any interleaving of A and B spends (fast-check, seeded, recorded), each organization's admitted
      count is `min(attempts, figure)`.
  - **Passes:**
    - a pass planted in A answers `NO_PREMIUM_PASS` in B;
    - `expiryOf` answers the planted instant to the millisecond;
    - an account with no row answers `NO_PREMIUM_PASS`, never `null` or `undefined`.
  - **Invalid input** (account id, day, figure) throws before any statement: the fake and a recording executor both see
    zero sends.
- **W3-4 (judge and count).**
  - **Offline:** the statement text is pinned by hand. It lists `organization_id` first; `organization_id` is bound once
    per tenant reference (the census, after S2a); `day` is bound as text with `::date` and appears in no `select` list
    or `returning`; it carries the `where $figure >= 1` guard.
  - **On the fake and Neon:**
    - figure 0 refuses the first spend of a day and writes no row;
    - for F ∈ 0..5 and N sequential spends, admitted = `min(N, F)`;
    - the k-th admitted spend answers `usedToday = k`;
    - refused spends write nothing;
    - `usedOn` equals `min(N, F)`;
    - a new UTC day starts at 0.
  - **Day validation:** `2024-02-29` accepted, `2025-02-29`, `2025-1-01`, `20250101` and `''` refused.
  - A reply of two rows, or `used` ∉ [1, F], raises `DailyAllowanceStoreError`.
- **W3-5 (concurrency, live, falsifies §6.5's [inf]).** With F ∈ {1, 3}, 2F concurrent `spendOne` calls for one
  (organization A, account, day):
  - exactly F spent, with `usedToday` values exactly {1..F}, and F refused;
  - the stored `used` is F;
  - another account in A, and the same account id in B, read 0;
  - with F = 0, two concurrent calls: none spent, no row.
  - The calls name `isolation: "ReadCommitted"` (recording-executor assertion offline).
  - **Extra live cases (reviews):** concurrent spends from a row already at figure − 1 (exactly one is admitted); the
    upsert as the application role holding only `UPDATE (used)`; counts arriving from the driver as JS numbers, not
    strings.
- **W3-6 (repeat policy, offline).**
  - `spendOne` is sent with `cold-start-only`; `usedOn`, `expiryOf` and `pruneDaysBefore` with the default.
  - An empty reply on a spend is not repeated, and surfaces as `DailyAllowanceStoreError` with a `ReducedCause`.
  - **Property** over the seeded lost-reply sequences of `lose-the-first-reply.ts` (ADR 0149's form): answered spends ≤
    stored `used` ≤ attempts. It never counts low.
- **W3-7 (grants, application role).**
  - **Usage:** effective table privileges are exactly `DELETE, SELECT`; column `INSERT` on exactly the four columns;
    column `UPDATE` on exactly `used`; nothing with grant option; nothing to `PUBLIC`.
  - **Passes:** exactly `SELECT`.
  - Where `app_provisioning` exists, it holds nothing on either table.
  - **As the application role under row security:** the spend's upsert and the prune succeed in A's context. Without a
    context the spend is refused 42501, and B's rows are neither seen nor changed.
  - **Runbook step 3:** before the grant, the two cases are red with nothing held.
- **W3-8 (prune store, live).** For two test organizations, rows are planted on days `cutoff-40`, `cutoff-1`,
  `cutoff` and `cutoff+1`. `pruneDaysBefore(cutoff)` over `openJobScopedExecutor` in A:
  - removes exactly A's rows with `day < cutoff`, a count equal to the owner's count read before (> 0);
  - keeps `day = cutoff`;
  - leaves B's rows unchanged;
  - a second run removes 0.
- **W3-9 (prune runner and route, fakes).**
  - The directory is asked exactly once with `{ kinds: ["consumer"], statuses: EVERY }`.
  - A manufacturer is never handed to `storeOf` (the fake fails on the call).
  - Two listed consumers (fake directory): one failing leaves the other pruned, and the night is `failed`.
  - An empty list is `failed` with a `none-listed` line whose `organizationId` is `"unresolved"`. A throwing directory
    is `failed`, `list-failed`.
  - `firstKeptDay` is the UTC date 35 days before the instant: equal for `T00:00:00.000Z` and `T23:59:59.999Z`,
    changing one millisecond later, identical under two `TZ` values (property).
  - **Route:** `401` without cron authorization, and nothing listed. A failed night is `503` with
    `DAILY_ALLOWANCE_PRUNE_FAILED`. No header, query or body changes the cutoff or the organizations (property). A
    context mismatch writes its line and is never repeated.
- **W3-10 (no change for Lemnaria).**
  - Over **W3's own commits** (not the merge that brings M23, which edits both prune files [m23]),
    `git diff --name-only <each W3 commit>^ <commit> -- apps/web` lists only S3's three new files, `apps/web/vercel.json`
    and S3's tests.
  - `prune-rate-limits.ts` and its route are byte-identical to the merged-in parent (`git diff <merge commit> HEAD --
    apps/web/src/lib/server/rate-limit apps/web/src/app/api/cron/prune-rate-limits` is empty).
  - The rate-limit prune route's suite passes unchanged.
  - No W3 production code path passes a manufacturer organization to either store.
- **W3-11 (rows tests own, ADR 0151).** Every live file:
  - creates its organizations with ids ≥ 3 under its own slug marker;
  - deletes only rows of those ids, and then the organizations;
  - reads organization 1's and 2's row counts in both tables before and after, and finds them equal (0).

## 6. Reading lines for QA and reviewers

- **QA (every slice; the security-sensitive criteria first):** this plan §1 *Must not happen*, D1–D10, §5. Parent
  plan §2 *Must not happen*. `best-practices/engineering-conventions.md`, *Coverage an adversarial pass owes*. ADR 0006,
  ADR 0151, ADR 0149 §3. M18 plan §5.2 (`milestones/done/M18-multi-tenant-foundation.md`). The slice's files and their
  paired tests. For S2, `tests/support/later-migration-isolation.ts` and the D10 table.
- **Logic reviewer (S1, S2a, S3):**
  - this plan D4, D5, D8, §5;
  - parent §6.5, §6.7, §9 Q1–Q3;
  - ADR 0197 d2, d10, d11 and the 2026-12-14 note (D1, D3);
  - ADR 0149 §3;
  - `rate-limit-statements.ts`, `prune-rate-limits.ts` (read only);
  - the slice diff.
- **Clean-code reviewer (S1, S3):**
  - `best-practices/engineering-conventions.md`;
  - the user-level rules on special cases instead of `null`, ≤ 2 arguments, and command-query separation (the
    `spendOne` exception, D6);
  - the slice diff, beside `neon-rate-limit-store.ts` and `fake-rate-limit-store.ts` for shape.
- **Security reviewer (S0, S2a, S2b, S3 route):**
  - ADR 0197 d2, d6–d8, d13 and its W0 (S0.4), W8b and 2026-12-24 notes;
  - ADR 0006; ADR 0096 d5; ADR 0008;
  - this plan D3, D7, D9;
  - the grants runbook *Steps*;
  - `m18-break-glass.md` (merged tree);
  - `test-database-url.ts`, `migration-target.ts`;
  - `apps/web/src/lib/server/cron-auth.ts`.

## 7. The one-time request to the owner (modelled on M23's Q1 and its database steps)

**Granted 2026-12-25, in the owner's words to this session:** *"You have now MCP, so everything that you need for testing
you can create by yourself, grunt by yourself, and I approve this."* Done the same day: items 1 and 2, and item 3 with
the file in this worktree instead of the main checkout. Both roles were seen to connect; the database holds no table.
The optional `REVOKE` was not run. The database stays unused until S0 and the migrations are committed. The request as
it was sent:

1. **Create** an empty database `lemn_conf_m21_test` in the `lemn-conf-v2-staging` branch, as you created
   `lemn_conf_m23_test`, owned by that branch's owner role.
2. **`GRANT CONNECT ON DATABASE lemn_conf_m21_test TO app_m18;`** This reuses the SQL-created role that has no
   `BYPASSRLS`, as M23 did. Nothing new is created beyond the database.
3. **Credentials go in a gitignored file, never in chat.** Use the main checkout's `.env.m21.local`, covered by
   `.env*.local`, beside `.env.m18.local`:
   - `M21_TEST_DATABASE_URL`: the owner role;
   - `M21_TEST_APPLICATION_DATABASE_URL`: `app_m18`.

   The coordinator sets them in the shell of each run and never prints them, quoting only the guard's *reached database
   … as role …* line. There are **two run shapes**, because `assertSafeTestDatabaseUrl` refuses a `TEST_DATABASE_URL`
   naming the same database as `DATABASE_URL` (`two-role-connections.ts:44-47` [src]):
   - **migrate and owner-run live files:** `TEST_DATABASE_URL` = owner, plus `MIGRATION_DATABASE_URL` = owner for
     `migrate test`; `DATABASE_URL` **set to `""`** (merely unset, `load-env.ts` refills it, D3);
   - **application-role files** (`*.application-role.test.ts`, `application-role-privileges.test.ts`): `DATABASE_URL` =
     `app_m18`, plus `MIGRATION_DATABASE_URL` = owner; `TEST_DATABASE_URL` **set to `""`**.
   - **Optional, the owner's call:** `REVOKE CONNECT, TEMPORARY ON DATABASE lemn_conf_m21_test FROM PUBLIC;`
4. **Your direct word**, for this database only, that the coordinator may:
   - run `migrate test` and the live suites there;
   - issue there, to `app_m18`, every grant statement of the grants runbook, including the new *For `0061` and `0062`*
     section;
   - delete rows the tests created there (ADR 0151).
5. **Not now:** no GitHub secret (CI on M21's branch stays red by refusal until the close), no Vercel variable, nothing
   on preview or production.
   - **At M21's close you apply `0061`, `0062` and their grants** on preview, then production, by the runbook, before
     the merge.
   - Retiring the database is yours.

## 8. Risks

- **R1 — M23 does not merge soon.** S2 waits. The fallback (D1) imports M23's unmerged later commits and its whole
  conflict set.
- **R2 — M23 adds a migration after `0060`.** M21 renumbers. Harmless only if nothing of M21 was applied yet.
- **R3 — Attended migrations are not enforced at deploy** (Vercel Git integration). The nightly route (S3) would answer
  `503` on a database without `0061` or the grant. It errs safe and is loud. The runbook's order is the only guard.
- **R4 — A lost reply spends a day's allowance at figure 1** (D4). W4 decides on an idempotency key.
- **R5 — Day-format drift** between W2's `allowanceDayOf` and `requireAllowanceDay`. A W4 test pins them.
- **R6 — Pass rows outlive the account.** No prune, and no `DELETE` grant. Owed to backlog 335 and M22.
- **R7 — No nightly backup covers either table.** Usage is disposable. Passes are purchases from M22 on, so M22 owes
  their backup.
- **R8 — CI on M21's pull requests is red by design** until the close revert. A reader may mistake it for a defect;
  STATUS must say so.
- **R9 — The failure rule's third copy** (D8). It is contained in one helper; the older two copies wait for backlog 440.
- **R10 — Closed:** the cron count is not a limit (D8).

## 9. What the parent plan's W3 text gets wrong today

All [src] unless marked.

1. §5 and the §7 W3 row: *"Waits on M18 W3, W4b; M18's migrations through 0055"*. M18 is merged and live (`7ff63691`;
   ADR 0197 note of 2026-12-24). **W3 now waits on M23's `0056`–`0060`** (D1).
2. §6.7 *"Migration numbers are assigned at dispatch"*: they are **`0061` and `0062`** (D1).
3. §6.5's upsert does not refuse at figure 0 (D4). *"No row returned means spent"* holds only with the `where $figure
   >= 1` guard.
4. §6.7 *"expire with the prune"*: false for passes (D5, R6).
5. §6.7 *"the column grants M18 W0 S0.4 found an upsert needs"*: the pass table has no upsert in W3. The exact grants
   are D7.
6. §6.7 does not say the migrations are **attended**, nor that nothing enforces them at deploy (D2).
7. W3-1: *"An insert that omits organization_id fails not null"* is true only for a role row security does not bind.
   The application role gets 42501 (W9-2 refinement).
8. W3-3 and §11: *"on M18's test database"*: M18's database is off the allowlist (`74052341`). It is
   **`lemn_conf_m21_test`** (D3, §7).
9. W3-5: *"two test organizations"* cannot be consumer organizations (`0036:31`), so the kind filter cannot be shown
   live. The live part is the store (W3-8); the iteration is on fakes (W3-9).
10. The §7 W3 row's *"2 Neon stores, 2 statement modules, the prune module"* understates the scope. Counting ports,
    fakes, the index, the attended list, two runbooks, the route and `vercel.json`, it is about 17 production files and
    about 20 list edits. Hence six slices and a mini-review (§3).
11. The §7 W3 reading points at M18 §5.2, W1b T-4, W8b and W9 without their location. They are in
    `milestones/done/M18-multi-tenant-foundation.md`.
12. The §7 W3 reading omits the break-glass runbook, which must learn both tables (S2b).
13. §6.5: the read of `used` that W2's `new-kitchen` subject needs is not in the W3 row. It is built here, display
    only (D4).
14. W3-4: *"no DELETE beyond what the prune needs"* is too loose. W3-7 states the exact set.

## 10. Open, and for whom

- **Coordinator (blocks S2 only):** wait for M23's merge to `main`, then merge `main` here (ruled, D1). Merging M23's
  branch instead is the owner's decision, not made.
- **Owner:** nothing open for the live run; the database request was granted and done (§7).
- **Not settled here:** whether W4 adds an idempotency key to the spend (R4).
- **After M23 merges:** add the prune route to M23's `organization-census-allowlist.ts` (S3 row, §3).
- **S0 timing:** commit S0 before `0061` exists.
