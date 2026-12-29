# M21 W3 — The two tables: dispatch plan

> **Closed 2026-12-28, archived. Do not read this to act.** M21 is merged (PR #42, `b5eaa554`) and live on preview and
> production. Live knowledge: ADR 0204, ADR 0207, ADR 0197 (dated notes of 2026-12-27) and [`STATUS.md`](../../STATUS.md).

> **STATUS: W3 DONE ON THE BRANCH, NOT MERGED — 2026-12-26.** Wave W3 of
> [`M21-consumer-organization-free-limits-and-premium-cabinet-types.md`](M21-consumer-organization-free-limits-and-premium-cabinet-types.md)
> (the parent plan). Branch `claude/m21-free-limits-aef6a8`, nothing pushed. This plan was written against `9ab7f1a0`,
> the merge of `main` that brought M23's migrations `0056` to `0060` (PR #39).
>
> **Slices, all closed with no blockers:** S1a, S1b, S3 `6ef37d5b`; S0 `8278e1a6`; S2a, S2b, S2c, S2d, S4a `828084b6`
> (QA, then the logic, clean-code and security reviews).
>
> **`0061` and `0062` are applied on `lemn_conf_m21_test` (2026-12-26), so their bytes are frozen from `828084b6` on.**
> That commit is the runbook's `<tested commit>`. They are applied nowhere else. Results: §7, *Results*.
>
> **Not run:** `migration-0060.provisioning-role.live` (no provisioning URL here), `pnpm check`, `pnpm ci:local`, e2e, CI.
> **Owed at M21's close:** the owner's apply and grants on preview and production before the merge (D7), and the S0
> undo as the last commit before it (D3; how: parent plan §11, not a plain `git revert`).

**Evidence tiers.**
- **[src]** read in this tree at `9ab7f1a0`, with file:line. The citations in D1, D2, D7 and D9 to D12 were re-read on
  2026-12-26. Those in D3 were re-read with `git show 9ab7f1a0:<path>` the same day. S0 is editing
  `migration-target.ts`, `test-database-url.ts`, `live-suite-census.test.ts` and `support/live-suite-census-scanner.ts`
  now, so their line numbers move: those files are cited at `9ab7f1a0` or by symbol. D4, D5, D6 and D8 describe code
  built in `6ef37d5b`; their file:line citations were re-read where shown, and the rest are as the S1 and S3 reviews
  left them.
- **[m23]** read through git from `claude/m23-organization-sign-up-1e51ff` at `0d4e7a18` (unmerged; never its
  worktree). Used only in D3, which is S0's text.
- **[doc]** a repository document, quoted by section or line.
- **[relayed]** told to this planner by the coordinator and not re-checked.
- **[inf]** reasoning, with what would falsify it.
- **[pg]** PostgreSQL behaviour stated from memory and **not re-fetched**. Each [pg] claim has a live criterion that
  falsifies it.

## 1. Goal and what W3 is not

W3 builds two tenant tables and what reads and writes them for organization 1 (the consumer platform):

- `daily_allowance_usage`: the per-account daily count of new kitchens (parent plan §6.5).
- `account_premium_passes`: the expiry of an account's premium pass (§6.2, §6.7).

For each table W3 builds:
- the migration;
- the port, the statements, the Neon store under the scoped executor, the fake and the contract;
- the grants (applied by the owner);
- the prune of old usage rows;
- the live proofs.

**W3 wires nothing into a route a user reaches.** The mint and copy checks are W4. Nothing in `apps/web/src` changes
except the prune runner, its cron route and one `vercel.json` entry. **Organization 2 (Lemnaria) sees no change:** no
statement of W3 runs under a manufacturer organization in production code.

**Must not happen in W3.** These are in addition to the parent plan's §2.

- **Shared databases.** No live run, migration or CI job of this branch reaches any of these:
  - `lemn-conf-v2-staging`, `lemnaria_test`;
  - any `lemn_conf_m18_*` database, `lemn_conf_m23_test`;
  - preview or production.
- **Order.** No file numbered `0061` or later exists in a commit that does not already contain S0 (D3).
- **Table shape.** A tenant table is created without `ENABLE` and `FORCE ROW LEVEL SECURITY` and the canonical policy in
  the same file. The same ban covers:
  - a default on `organization_id`;
  - a foreign key to `accounts`;
  - any `GRANT` inside a migration.
- **The count.** A spend is admitted beyond the figure. With figure 0 that includes the day's first spend.
- **Lemnaria's prune.** Any edit to `apps/web/src/lib/server/rate-limit/prune-rate-limits.ts` or to
  `app/api/cron/prune-rate-limits/route.ts`, comments included. Those are Lemnaria's job, and M23 edits both.
- **Rows.** A test deletes a row it did not add, or touches organization 1's or organization 2's rows (ADR 0151).
- **Grants.** The application role is granted more than D7 lists, or any `UPDATE` of a key column.
- **Frozen lists.** `tests/support/m18-tables.ts` is edited. It is M18's frozen list (`m18-tables.ts:1-8`).
- **Merge before apply.** M21 merges to `main` before preview and production hold `0061`, `0062` and their grants (D7).

## 2. Decisions, with evidence

### D1 — Migration numbers: resolved, `0061` and `0062`

**`main` holds `0056` to `0060`.** They are M23's, merged as PR #39 and merged into this branch at `9ab7f1a0` [src:
`git log`]. Two further facts:
- M23's branch tip (`d46fccd0`) holds the same five files and the same `attended-migrations.ts`, byte for byte [src:
  `git diff --stat claude/m23-organization-sign-up-1e51ff HEAD -- packages/persistence/src/migrations
  packages/persistence/src/attended-migrations.ts` is empty, 2026-12-26];
- ADR 0203 decision 3 freezes them: *"`0061` is written on top of them, and M23 changes none of them"* [doc].

**M21's files** are:
- `0061_create_daily_allowance_usage.sql`;
- `0062_create_account_premium_passes.sql`.

**No ref holds a migration numbered `0061` or later** [src: `git ls-tree` of `packages/persistence/src/migrations/`
over every local and remote-tracking ref, 2026-12-26; relayed for the same date].

**The runner refuses a gap and a rewrite** [src]:
- `assertVersionsAreContiguous` (`migration-files.ts:73`);
- a renamed applied file is refused (`migration-plan.ts:95-109`);
- a changed checksum is refused (`:115-116`).

So once `0061` is applied anywhere, these numbers are final. **M23 and any other branch take `0063` or later.** The
coordinator tells the M23 session so.

**`lemn_conf_m21_test` is safe to build now.** The database is empty. It is migrated once, from a tree holding `0001` to
`0062`, after S0 and S2a are committed (§7).

### D2 — How the merged template looks (`0057`, on this tree)

**The table** (`0057_create_organization_settings.sql:31-49` [src]):
- `create table if not exists`;
- `organization_id bigint not null primary key references organizations (id)`, with no default;
- named checks.

**Row security** (`0057:60-70`):
- a `do $$` block that raises `'0057: … holds a policy other than organization_isolation'` if any other policy is on
  the table;
- then `enable` and `force row level security`;
- then `drop policy if exists organization_isolation`;
- then `create policy organization_isolation … as permissive for all to public using (…) with check (…)`, with the
  inline expression of ADR 0197 decision 2.

**The header** (`0057:1-30`):
- what the table is, and why it is tenant data;
- **APPLY THIS BEFORE THE CODE THAT READS IT SHIPS, AND BEFORE THE GRANT**, with the grant named as *"a separate step by
  the owner"* and the grants runbook's path;
- what breaks while the table or the grant is missing;
- *Attended (ADR 0096 decision 5)*, listed in `ATTENDED_MIGRATIONS`;
- what a re-run does;
- *"Frozen once applied anywhere, comments included."*

**What the screen says to such a file** [src]:
- Only six shapes run unattended (`migration-safety.ts:43-65`). None is `alter table … enable/force row level security`
  or `create policy`.
- `drop policy` is diagnosed as *"drops a schema object"* (`:73-79`).
- A refused file that is not listed fails `migrate:unattended-check` (`attended-migrations.ts:7-10`).
- `0057` is listed (`attended-migrations.ts:21`).

**So `0061` and `0062` are attended, and are appended to `ATTENDED_MIGRATIONS` in the commit that adds them.**

**The later-migration rule fixes the shape** [src]:
- `laterMigrationIsolationFindings` holds every file after version 55 (`later-migration-isolation.ts:7`).
- A new table that is not a platform table must be enabled, forced and given the canonical policy **in the same file**
  (`:233-257`).
- The policy is matched by `CREATE_POLICY` (`:42-46`) against the expression `0054` writes (`:263-278`).

So: **one file per table, with row security inside it.**

**What attended means at deploy** [doc: grants runbook `:2801`, *"Nothing blocks a deploy that lacks them"*]:
- `migrate:attended-pending-check` runs only in `deploy.yml` (`workflow_dispatch`);
- Vercel's Git integration runs no migration check.

So the order is the owner's written step (D7).

**`0060`'s provisioning guard does not cover the new tables, and must not.**
- `0060`'s header (`0060:8-13` [src]) guards *"the ten tables the role may insert into"*. It adds: *"A later table that a
  new organization needs a row in is added to the seed, the grant, the guard and the privilege test together"*.
- A new organization needs neither a pass nor a usage row, and `app_provisioning` gets nothing on either table.
- `migration-0060-text.test.ts:28-39` pins the ten by hand. It does not change.
- W3-7 asserts that `app_provisioning` holds nothing on either table, wherever the role exists.

### D3 — S0: protect the shared databases, committed before `0061` exists

**S0 is being built by another developer (2026-12-26). It must be committed before any file numbered `0061` exists**
(W3-0 checks the order). This section is S0's dispatch text and is kept as written; only this sentence and the
evidence labels changed on 2026-12-26. Findings of the security and logic reviews, folded into S0's scope:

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
  (This worktree's root holds `.env.m21.local` and `.env.example`, and none of the files `load-env.ts:13` reads [src:
  file names listed, no contents read, 2026-12-26].)

- **Today** [src at `9ab7f1a0`; `ci.yml` at `7ff63691`]:
  - `ALLOWED_TEST_DATABASE_NAMES` is `["lemnaria_test", "lemn-conf-v2-staging"]` (`test-database-url.ts:20-28`).
  - Every live suite migrates the database it reaches: 30+ files call `runMigrations` in `beforeAll`, and
    `liveTestDatabaseUrl` passes that guard (`tests/support/live-test-database.ts:21,43-46`).
  - `load-env.ts:13` reads `.env.test.local` from the repository root. The main checkout holds one that points at
    `lemn-conf-v2-staging` ([doc] `environments-and-resources.md`, *Which file holds what*). This worktree holds none.
  - CI sets `TEST_DATABASE_URL` from the shared secret at job level (`.github/workflows/ci.yml:254,304,572,665,820`).
  - So once `0061` exists, any live run, local or CI, would apply it to the shared database. Its ledger would then be
    ahead of every other branch (M23's plan: *"turns every other branch red"*).
- **What M23 did** [m23]. M23's S0 (commit `3f06f390`; plan `M23-W1-host-gate-plan.md` §6 S0):
  1. narrowed the allowlist to its own database;
  2. kept a refusal of the shared names in `migration-target.ts`, and widened it to the `lemn_conf_m18_` prefix;
  3. made CI hand M23's branches an empty `TEST_DATABASE_URL`;
  4. updated the tests that pin the names.

  All of it is *"reverted in M23's last commit before its merge"*.
- **What `74052341` undid at M18's close** [src: `git show --stat 74052341`]:
  - deleted `.github/actions/m18-test-database/action.yml` and its five callers;
  - restored job-level `TEST_DATABASE_URL` in `ci.yml`;
  - removed `lemn_conf_m18_test` from the allowlist;
  - deleted `scripts/gates/assert-m18-test-database.mjs` and its test, and the `gate:boundary` addition;
  - re-pinned `migration-target.test.ts`, `qa-8b-test-database-guard.adversarial.test.ts` and
    `apps/web/tests/e2e/support/e2e-server-database-url.test.ts`.

  `74052341` did **not** touch `migration-target.ts`. The shared-name refusal was undone one step earlier, on M18's
  branch, by **`eb4eb104`** (*"the shared test databases are listed again before the merge"*) [src: `git show --stat
  eb4eb104`]. That commit:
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
     `migrate lemn-conf-v2-staging` would pass as *"the exact, unclaimed name"* (`reachesItsOwnUnclaimedName`,
     `migration-target.ts:101-108` at `9ab7f1a0`). The refused names are `lemnaria_test`, `lemn-conf-v2-staging`, and
     every name starting `lemn_conf_m18_` or `lemn_conf_m23_`.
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
- **Merge-conflict shape with M23's code** [m23, read before PR #39]. M23's branch conflicts with this tree in
  `test-database-url.ts`, `migration-target.ts`, `migration-target.test.ts`, `qa-8b-test-database-guard`,
  `e2e-server-database-url.test.ts`, `.github/actions/m18-test-database/action.yml` (modify/delete), `STATUS.md`, ADR
  0156 and ADR 0197. S0 edits the same five code and test files. If M23 resolves them to `main`'s text, merging `main`
  into M21 afterwards conflicts only on S0's own lines, and the resolution is always *"keep M21's narrowed version"*
  [inf].
- **Close obligation (named commit "REVERT BEFORE M21's MERGE")**, to be listed in the parent plan's §11 at close:
  - revert S0 (allowlist back to the two names, the refusal removed, pins restored), as `eb4eb104` did for M18.
    **Order:** the revert is the last commit, made once preview and production hold `0061` and `0062` and the numbers
    are final (D7). Reverted earlier, it re-lists `lemn-conf-v2-staging` while the two files exist, and CI would migrate
    that database. **An earlier revert needs the owner's recorded acceptance first.** The revert touches no migration,
    so D7's pre-merge `git diff` stays empty;
  - add a dated note that `lemn_conf_m21_test` is off the allowlist, the database kept, and retiring it the owner's call;
  - no CI file to restore, because S0 touches none.

### D4 — The usage table and its statements (`0061`)

**Table:** the final text is D11's. Its shape [inf at planning; checks follow `0012`'s id shape and
`account-id-shape.ts:3` [src]]:
- `account_id` with the named check `daily_allowance_usage_account_id_shape` (`/^[A-Za-z0-9_-]{21}$/`);
- `day date not null`;
- `used integer not null` with `daily_allowance_usage_used_is_positive` (`used >= 1`);
- `primary key (organization_id, account_id, day)`, and the index `daily_allowance_usage_organization_day` on
  `(organization_id, day)` for the prune.

There is no foreign key to `accounts`. ADR 0197 decision 10 calls a foreign key from a shape-checked id to `designs` or
`accounts` *"a new behaviour (it blocks deletes) … not decided here"* [doc].

- **Judge and count, one statement** (built: `src/daily-allowance-statements.ts:16-30` [src]). The parent plan's §6.5
  form is wrong at figure 0: its `where used < $figure` guards only the `do update` branch, so the first insert of the
  day always lands. The built form has the organization from the scope, and `organization_id` first in the insert list,
  per M18 §5.2 and `organization-predicate-census.ts`:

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
  - W2's `allowanceDayOf` is committed (`5dae195a`), at `packages/configurator-domain/src/entitlement/daily-allowance.ts:16`
    [src]. W3 does not import it. W4 passes `allowanceDayOf(now)`, and a W4 test pins that the two agree.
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
- **The read** `usedOn({ accountId, day })` (`:33-42`), built because W2's `new-kitchen` subject needs `usedToday` for
  W5's locked offer:
  - statement: `select used from daily_allowance_usage where organization_id = $org and account_id = $a and day = $d::date`;
  - answers `0` when there is no row;
  - **display only, never a judge.** W4 decides only with the upsert. A read-then-write check would race [inf].
- **The prune** (`:45-58`):
  - statement: a `delete from daily_allowance_usage where organization_id = $org and day < $firstKeptDay::date`, counted
    in one statement;
  - answers the count;
  - repeat `any-transient`, since a delete repeats harmlessly and the count is then a lower bound;
  - no `for update` CTE: unlike `rate_limit_counters` there is no lock-order cycle to prevent, because a spend touches
    one row of today and the prune touches only days before the cutoff [inf].

### D5 — The pass table (`0062`)

**Table:** the final text is D11's. Its shape:
- `account_id` with `account_premium_passes_account_id_shape`;
- `expires_at timestamptz not null` with `account_premium_passes_expires_at_in_range`;
- `updated_at timestamptz not null default now()`;
- `primary key (organization_id, account_id)`;
- no foreign key to `accounts` (D4).

- **The range check replaces an `isfinite`-only bound** (security review). `'infinity'` or `'-infinity'` would make the
  driver's `Date` invalid [inf]. The check `expires_at >= '2000-01-01' and expires_at < '10000-01-01'`, with UTC-explicit
  literals, excludes both infinities and any date the driver's `Date` cannot hold sensibly. W3-2 tests both ends. The
  [pg] claim that a timestamp literal with a five-digit year parses is falsified by W3-2's live arm.
- **Read:** `expiryOf(accountId)` (`src/premium-pass-statements.ts:7-16` [src]) answers `NO_PREMIUM_PASS` (a frozen
  special-case value, never `null`) or `{ kind: "expires", expiresAt: Date }`.
  - It parses `expires_at` as `neon-rate-limit-store.ts:157` does (`Date | string`) and refuses an invalid date as an
    unexpected answer.
  - Repeat `any-transient`.
- **No production writer.** The writer is M22 W5's purchase, so M22 designs its statement (extend from
  `greatest(now, expires_at)`) and adds its own grant.
- **The test-only writer is `tests/support/plant-premium-pass.ts`** (new, S4a), not `src/*-for-tests.ts`.
  - Nothing outside `packages/persistence` needs it: `apps/web` has no live harness, and W4 tests on fakes.
  - Keeping it in `tests/` means no index export, no `requireTestRunner` entry, and no tenant-store or raw-opener census
    entry: those scan `src/`.
  - **It takes the owner's URL as an argument and must not import `tests/support/live-test-database.ts`.** In the
    application-role run shape (`TEST_DATABASE_URL=""`, `DATABASE_URL` naming the same database), that module resolves
    at import and is refused (`two-role-connections.ts:44-45` [src]). An application-role file hands it
    `requireTwoRoleConnections(…).ownerUrl`; an owner file hands it `liveTestDatabaseUrl`.
  - Shape: one transaction, `set_config('app.org_id', $org, true)` then `insert … on conflict (organization_id,
    account_id) do update set expires_at = excluded.expires_at, updated_at = now()`. The context is set in the
    transaction, so it works whether or not the owner bypasses row security.
  - It refuses organizations 1 and 2 before any statement.
  - The live-suite census classifies every file that imports it.
- **Rows outlive the account.** The parent plan's §6.7 says pass rows *"expire with the prune"*. That is false: only
  usage is pruned, and the application role gets no `DELETE` on passes. Removing a deleted account's pass is owed to the
  account-deletion path (backlog 335) and to M22. Recorded as R6.

### D6 — Ports, stores, fakes, contracts

Built in `6ef37d5b` (S1a, S1b). The remaining slices change none of these files. They add only the statement-census
assertions S1a deferred (D10 row 21) and the contracts' live arms (S4a).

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
  - each store validates `accountId` with `requireAccountIdShape` (`account-id-shape.ts:7-11` [src]) before any
    statement;
  - an invalid input throws a plain `Error` with no value in the message, as `requireAccountIdShape` does.
- **`spendOne` both changes state and answers.** The atomic judge-and-count needs that, as `recordHits` does. The doc
  comment says so, for the clean-code reviewer.
- **Contracts** (`tests/support/daily-allowance-store-contract.ts`, `premium-pass-store-contract.ts` [src]) run on the
  fake and on Neon, in the shape of `rate-limit-store-contract.ts`:
  - `createStore`, `createRivalStore` (another organization of the same database), `newAccountId`, `propertyRuns`, and
    for passes a `plant`;
  - the two-organization cases are in W3-3.

### D7 — Grants, and the order of the apply, the grants and the merge

**The grants** (applied by the owner, never in a migration):

```sql
GRANT SELECT, DELETE ON TABLE public.daily_allowance_usage TO app_designs;
GRANT INSERT (organization_id, account_id, day, used), UPDATE (used) ON TABLE public.daily_allowance_usage TO app_designs;
GRANT SELECT ON TABLE public.account_premium_passes TO app_designs;
```

- **Why `SELECT` on the whole usage table.** A conflict target that lists `organization_id` needs `SELECT
  (organization_id)` (ADR 0197 W0 note, *Grants (S0.4)*). `SELECT` also covers `returning used`, the `do update`'s
  `where` and the prune's `where` [pg].
- **`UPDATE (used)` only,** so no key column moves.
- **`DELETE`** is for the prune alone.
- **The pass table is read only** until M22 W5.
- **Never:**
  - `TRUNCATE`, `REFERENCES`, `TRIGGER`, `ALL`;
  - `WITH GRANT OPTION`;
  - anything to `PUBLIC`;
  - any grant to `app_provisioning`.
- **Source guard.** `tests/qa-m21-w3-write-sites-source-guard.test.ts` [src] flags a statement in `src/` that the grants
  would refuse. **Its limit:** it reads template-literal text in the files directly in `src/`, so a table name
  interpolated into a statement is not seen.
- **Default privileges.** Step 3 below reads `pg_default_acl`, so a default privilege cannot grant more than listed
  here unseen.
- **The privilege cases skip with a reason while a table does not exist** (`skipUnlessTheTableExists`,
  `application-role-privileges.test.ts:1395-1410` [src]), and fail once it exists without its grant.
- **Live falsifier.** W3-7's plan arm sends `explain` of the four statements as the role. It falsifies the [pg] claim
  above.

**The order: apply, then grant, then merge.** This is the `0057` section's order. **ADR 0203's merge-first order does
not apply.**
- ADR 0203 decision 2 put the merge first for M23's five files because *"No code on `main` reads the new tables"*. Its
  own alternative names the other order as *"needed only when merged code reads the tables"* [doc].
- M21's merge carries readers:
  - the nightly prune route, through the `vercel.json` entry of this wave;
  - from W4 on, the mint of organization 1.
- So the order is the opposite of ADR 0203's, and no ADR is overturned (ADR 0203 is scoped to M23's files). M21
  deploys whole at its close [doc: WORKFLOW, *Nothing ships mid-milestone*]. Recorded as
  [ADR 0204](../../decisions/0204-m21s-two-migrations-are-applied-and-granted-on-preview-and-production-before-its-code-is-merged.md).
- **No branch may carry the `vercel.json` entry, or any reader of either table, onto `main` before the apply.** This
  includes an early schema-only pull request in the shape of ADR 0203.

**The order, per environment.** Preview first, then production, at M21's close, after W4 to W6, by the owner:

0. **Preconditions.**
   - **The bytes were tested.** §7 is green and quoted on `lemn_conf_m21_test`. `git diff <tested commit> <named
     commit> -- packages/persistence/src/migrations` is empty. The milestone's local gates (`pnpm check`, `pnpm
     ci:local`) are quoted on the named commit.
     - §7 is the only live proof before the bytes freeze on preview, because CI's live jobs refuse by design until the
       S0 revert (D3), and that revert comes after this apply.
   - **The ledger is at 60.** `0056` to `0060` must already be applied by the grants runbook's section *`0056` to
     `0060`, merged ahead of M23* (`:2706` [doc]).
     - `migrate:status` from the named commit then reads `behind` by exactly two files, `0061` and `0062`.
     - If it reads 55, the owner runs that section first. The runner has no "up to" flag, so a single run would apply all
       seven files under the wrong section's preflight.
1. Preflight:
   - ledger highest 60, applied 60;
   - both tables absent (`to_regclass` null);
   - the open-transactions query.
2. `migrate <environment>`: exit 0, `0061` and `0062` applied. Then:
   - `migrate:status`: level at 62;
   - `migrate:attended-pending-check`: exit 0.
3. Read `pg_default_acl`.
4. Run the privilege test with the application role's URL. The three M21 cases must be red: the two exact-grant cases
   **with nothing held**, and the plan case refused 42501 (the runbook's *Steps*, step 3).
5. Issue the three `GRANT`s.
6. Read back:
   - row security t/t on both tables;
   - exactly one policy each, `organization_isolation`;
   - the index names;
   - zero rows in each table;
   - the `has_table_privilege` and `has_any_column_privilege` probes;
   - `0031`'s column-level `PUBLIC` check.
7. Run the privilege test again. Its M21 arms must run and pass, not skip. Quote its `reached database … as role …`
   line.

**Then, once, after both environments are quoted:**
1. Make the S0 revert commit. It touches no migration.
2. Run the pull request's checks. With the allowlist restored, CI migrates the shared test database to 62.
   - Every other branch's live suite then refuses until it is rebased. The pattern is ADR 0203's Consequences.
   - **On a shared database still at 60, run one migrating file alone first.** `test-organization-cleanup.live.test.ts`
     runs no migration: at 60 it would commit a test organization's rows and then fail on the missing table, unable to
     clean up. ADR 0203 names `count-csp-reports-for-tests.live.test.ts` for this [doc].
3. Check `git diff <applied commit> <merge commit> -- packages/persistence/src/migrations`. **It must be empty.**
4. Merge the same day.

**Between the apply and the merge** [inf, from the runbook's *What an older checkout says*, `:3068` [doc]]:
- `main`'s checkouts see ledger rows 61 and 62 with no file. `migrate:status` reads `diverged`.
- `migrate:attended-pending-check` exits 1, so a `workflow_dispatch` deploy of `main` refuses before `Migrate`.
- Vercel's Git deploys are unaffected, and `main`'s code names neither table.
- So the window is kept short, and the merge is made the same day.

**If the merge is made first by mistake** [inf]:
- The nightly prune answers `503` `DAILY_ALLOWANCE_PRUNE_FAILED` every night until the apply.
- With W4 in the merge, every spend is a store error. Per D4, the mint of organization 1 then refuses: **no new kitchen
  for consumers**.
- Lemnaria is unaffected.
- The remedy is to apply steps 0 to 7 at once. Nothing is dropped.

**Where it is written: S2d writes the grants-runbook section *For `0061_create_daily_allowance_usage.sql` and
`0062_create_account_premium_passes.sql` (M21 wave W3)*.** It is modelled on the `0057` section (`:2782-3138` [doc]),
with:
- the named commit;
- *Nothing blocks a deploy that lacks them*;
- a lock table. `create table … references organizations` is SHARE ROW EXCLUSIVE on `organizations`, [inf] as `0057`'s
  note 1 says. Everything else is invisible at the first apply;
- steps 0 to 7 above;
- *The merge*, with the empty `git diff`;
- *What an older checkout says*;
- *If a step fails*, with the mistaken-merge paragraph above;
- *Not in the nightly export* (D12);
- *The live files*, naming D9's files and §7.

**`m18-deploy-order.md:18`** gains `0061` and `0062` beside `0057` and `0060` (*"Sent here by
`migrate:attended-pending-check` for …"*), pointing at the new section.

### D8 — The prune: where it lives, what it iterates

Built in `6ef37d5b` (S3), except the schedule, which is S2d's item 5.

- **Retention: 35 days, keyed on `day`.** `firstKeptDay` is the UTC day of the server's instant minus 35 days, and rows
  with `day < firstKeptDay` go. The constant is `DAILY_ALLOWANCE_RETENTION_DAYS = 35`, beside the runner.
  - Why 35: a support question about the last month's refusals can still be answered. The allowance itself needs only
    today's row.
- **Lives in `apps/web`**, as the rate-limit night does (`prune-rate-limits.ts:121-140`). Persistence holds the store
  and its live proof; job orchestration and log lines are the application's. The file is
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
- **An environment with no host mapped to organization 1:**
  - `0036:45` seeds organization 1 as `consumer` everywhere, and `listOrganizations` reads rows, not hosts;
  - so such an environment lists organization 1, prunes 0 rows and answers `pruned`;
  - `organizations_one_consumer` (`0036:31` [src]) allows at most one consumer row, so the list never holds more than
    one today. The runner is written for N.
- **The failure rule is now in three places:** `pruneEveryOrganization` (`prune-rate-limits.ts:121`), the staff digest
  (`runStaffChangeDigestForEveryManufacturer`, `staff/run-staff-change-digest-for-manufacturers.ts:61`) and the helper
  `apps/web/src/lib/server/organization/run-for-listed-organizations.ts`, used only by the new runner. Folding the two
  older copies into the helper is **backlog 440**, for after M23 merges, because it would edit Lemnaria's job and M23's
  diff.
- **Cron route** `apps/web/src/app/api/cron/prune-daily-allowance/route.ts` (built, `6ef37d5b`): CRON_SECRET auth; the
  clock read in the route; its own `503` and code (`DAILY_ALLOWANCE_PRUNE_FAILED`), so its failure never changes the
  rate-limit route's answer.
- **The schedule (S2d, item 5):** a sixth `apps/web/vercel.json` entry, `{ "path": "/api/cron/prune-daily-allowance",
  "schedule": "50 3 * * *" }`, after `backup-price-dashboard`'s `45 3` and before the staff digest's `0 5` [src:
  `vercel.json` holds five today].
  - `apps/web/tests/app/api/cron/prune-rate-limits/route.test.ts:381-389` pins the whole list with `toEqual`. Its name
    and list gain the entry. **That is the one permitted edit to a rate-limit file, and it is a test.**
  - `qa-s6b-route-and-wiring.adversarial.test.ts:420-426` requires a unique slot. `50 3` is unique.
  - `staff-change-digest/route.test.ts:167-171` filters, and is expected green.
  - The route's own test gains *"is scheduled once, at `50 3 * * *`"*.
  - Being on the branch deploys nothing. The order in D7 keeps it off `main` until the apply.
- **The cron count is settled** [relayed: Vercel allows 100 cron jobs per project on every plan, checked by the
  coordinator]. The earlier doubt (ADR 0188 `:414`) is closed.
- **M23's route census** (`organization-census-allowlist.ts`) is not on `main`. When M23 merges, the prune route is
  added there, or M23's census goes red (§10).

### D9 — Live falsifiers: where, as whom, with what

Variables are named, never printed. In the worktree's `.env.m21.local` [relayed; contents not read]:
- `M21_TEST_DATABASE_URL`: the owner, holds `BYPASSRLS`;
- `M21_TEST_APPLICATION_DATABASE_URL`: `app_m18`, holds only `CONNECT` today.

**Two run shapes** (§7):

| Shape | `TEST_DATABASE_URL` | `MIGRATION_DATABASE_URL` | `DATABASE_URL` |
| --- | --- | --- | --- |
| **Owner** | `M21_TEST_DATABASE_URL` | `M21_TEST_DATABASE_URL` | `""` |
| **Application** | `""` | `M21_TEST_DATABASE_URL` | `M21_TEST_APPLICATION_DATABASE_URL` |

The two shapes are needed because `assertSafeTestDatabaseUrl` refuses a test URL naming `DATABASE_URL`'s database
(`two-role-connections.ts:44-45` [src]). The `*.application-role` files need `MIGRATION_DATABASE_URL` beside
`DATABASE_URL` [doc: `M23-owed-database-checks.md:77`].

| Criterion | File (new unless named) | Shape | Organizations | Census gate / lock |
| --- | --- | --- | --- | --- |
| W3-1b, W3-2 | `migration-0061-0062.live.test.ts`. It uses `scratch-schema-migrations.ts` (`scratchSchemaRunner`, `refusalOf`, `migrationNamed`) as `migration-0057.live.test.ts` does, with `0036` and the file applied in a scratch schema, always rolled back | owner | none in `public` | live test database / **exclusive** |
| W3-3 Neon arm, W3-4 | `neon-daily-allowance-store.live.test.ts`, `neon-premium-pass-store.live.test.ts`, each running its contract over `openScopedExecutor(org, liveTestDatabaseUrl)` | owner | two `manufacturer` test organizations per file, ids ≥ 3 (`createTestOrganizations`) | live test database / exclusive if the file holds `count(*)`, else shared |
| W3-5 | `daily-allowance-concurrency.live.test.ts` | owner | the same | as above |
| W3-8, W3-11 | `daily-allowance-prune.live.test.ts`, in the shape of `qa-m18-w7-prune-job-counts.live.test.ts` | owner, store over `openJobScopedExecutor` | two | as above |
| W3-7 (grants) | `application-role-privileges.test.ts` (named; S2d) | application | none | `DATABASE_URL` / none |
| W3-7 (row security), W3-5 (the role's upsert) | `daily-allowance-store.application-role.test.ts`: the spend, the read and the prune as `app_m18` under row security; plants through `plant-premium-pass.ts` and an owner insert, both handed `ownerUrl` | application | two | `DATABASE_URL` / none |

- **The lock rule.** `destructiveFilesNotExclusive` in `support/live-suite-census-scanner.ts` (cited by name: S0 is editing that file, so its lines move) requires `exclusive` of any
  file not gated on `DATABASE_URL` whose text matches `alter table`, `drop `, `count(*)`, or one of the ledger helpers
  (`DESTRUCTIVE_PATTERN`). W3-8's and W3-11's counts read `count(*)`, so those files are `exclusive`.
- **Kind does not matter at these tests' level.** Test organizations are `manufacturer`. The database allows one
  consumer row (`0036:31`), and organization 1 holds it. The kind filter is tested on fakes (W3-9).
- **Cleanup.** Each file deletes its own rows by its organizations' ids, then its organizations
  (`removeMarkedOrganizations`). Once S2b lands, that function clears both new tables (`test-organizations.ts:100-130`).
- **Concurrency of W3-5.** 2F calls via `Promise.all`, each on its own executor instance, so each is a separate HTTP
  transaction. The figures are F ∈ {1, 3}, and F = 0.

### D10 — Every list, census, catalogue and text test that must learn the two tables

[src] at `9ab7f1a0`. The paths are `packages/persistence/tests/` unless named. Part of M23's restructuring of
`tenant-tables` is on `main`, and this list uses what is there:
- `m18-tables.ts`, frozen;
- `tenant-tables.ts`, with `TENANT_TABLES_BY_FAMILY`, `TENANT_TABLES_ADDED_AFTER_M18` and `PLATFORM_TABLES`;
- `tenant-tables.test.ts`.

**Rule:** a test that describes M18 reads `M18_*`; a rule over every table reads the live lists (`tenant-tables.test.ts:15-19`).

**S2a: the migration lists**

| # | File:line | Change |
| --- | --- | --- |
| 1 | `src/attended-migrations.ts:21-22` | append `0061_create_daily_allowance_usage.sql`, `0062_create_account_premium_passes.sql` |
| 2 | `migration-files.test.ts:22-27`, `:84-90` | versions `61, 62`; the two names |
| 3 | `migration-safety.test.ts:311-330`, `:337` | name and length `10` become **twelve**; `"0061"`, `"0062"`; `"12 attended files recognised by name"` |
| 4 | `attended-pending-check.test.ts:36-48`, `:50`, `:82-147`, `:149` | both names in `EXPECTED_ATTENDED_FILE_NAMES`; `LAST_ATTENDED_VERSION = 62`. Each expected list from `:82` gains both. The `[57, 58, 59]` case expects `0060, 0061, 0062`. Add a case: at 60, `0061, 0062`; at 61, `0062`. Rename *"at 0060"* to *"at 0062"*. `:272-274` (`toContain`) is unchanged |
| 5 | `migrate.test.ts:128-138`, `:164`, `:178-196`, `:471` | `ALL_MIGRATION_FILE_NAMES` gains both. The comment `(\`0060\` today)` becomes `0062`. The test name becomes *"… followed only by 0056 to 0062"*, and its list gains both. `SEEDLESS_FILE_NAMES.slice(-6)` becomes `.slice(-8)`. The `:471` comment changes |
| 6 | `later-migration-isolation.test.ts:440` | the name *"today that is 0056 to 0060"* becomes `0062`. Its assertion stays `[]` over the real files. `:604-625` read files ≤ 55 and `M18_TENANT_TABLES`: unchanged |
| 7 | `support/ledger-forget-floor.ts:5-7` | the comment gains *"`0060`, `0061` and `0062` hold no tenant DML"*. `FIRST_SEEDLESS_VERSION` stays 36 |
| 8 | new `migration-0061-0062-text.test.ts` | W3-1 offline, in the shape of `migration-0060-text.test.ts` (header read from `--` lines) |

**S2b: the tenant lists and what counts them**

| # | File:line | Change |
| --- | --- | --- |
| 9 | `support/tenant-tables.ts:12-15` | add `entitlements: ["daily_allowance_usage", "account_premium_passes"]` after `settings`. `TENANT_TABLES` becomes 30; `TENANT_TABLES_ADDED_AFTER_M18` becomes three |
| 10 | `tenant-tables.test.ts:45-52` | the expected list, `toHaveLength(30)`, `TENANT_TABLES_ADDED_AFTER_M18` equal to the three. Add one *"finds a read of daily_allowance_usage that names no organization"* case beside `:66-89` |
| 11 | `support/test-organizations.ts:100-130` | both, in `ORGANIZATION_CLEANUP_TABLES`, before `organization_settings` (`:128`). Neither has a child |
| 12 | new `support/entitlement-table-plants.ts`, `entitlementPlantStatements(organizationId)`: one row in each table, with the organization named, a 21-character account id of the checked shape, a valid `day`, `used >= 1`, and an `expires_at` in range. **Five callers:** `support/planted-organization-pair.ts:62-67`; `support/property-organization-pool.ts:56-61`; `support/w9-survivor.ts:77-96` (`survivorStatements`, and its comment's count); `test-organization-cleanup.live.test.ts:620-641` (`plantTablesThePlantsLeaveOut`, and its comment, *"22 of the 30 … other eight"*, which becomes 32 and ten); `migration-0051-0052-foreign-keys.live.test.ts:424-447` (`orphanRefusals` throws *"no insert is written for"* each new table) | **Not** into `plantStatementsFor` (`m18-rehearsal-plants.ts:111`, which serves the frozen rehearsal), and **not** into `TABLES_CLONED_FROM_ORGANIZATION_TWO` (`m18-singleton-clone.ts`): organization 2 holds no row of either table |
| 13 | `support/tenant-insert-probes.ts:11-20`, `:144` | `account_premium_passes` joins `TABLES_THE_ROLE_CANNOT_INSERT_INTO` (after `organization_settings`; the order is `TENANT_TABLES`'). A usage probe is appended after `csp_reports`: `insert into daily_allowance_usage (account_id, day, used, organization_id) values ('${PROBE_ID}', '${PROBE_ENTRY_DAY}', 1, ${org})`. **`organization_id` is the last column and the last value**, because `no-default-inserts.ts:14-15,80-92` cuts it there |
| 14 | `support/no-default-inserts.ts:36-54`; `no-default-inserts.test.ts:1`, `:16`, `:31`, `:42-61` | a hand-written `account_premium_passes` insert with no organization (`account_id`, `expires_at`). The test: 28 becomes **30**; *"22 tables"* becomes 23; `writtenByHand` (`:44`) and the filter at `:56` both name `account_premium_passes` |
| 15 | `migration-0051-0052-foreign-keys.application-role.test.ts:1`, `:58`, `:64`, `:95` | 22 becomes **23**, *six* becomes **seven**. The organization key is named `${table}_organization_id_fkey`; the inline `references` in D11 gives that name [pg, falsified by `:123-126`] |
| 16 | `rls-organization-isolation.application-role.test.ts:1`, `:143`, `:185` | header 28 becomes 30; *"one of the six"* becomes **seven**; `toHaveLength(22)` becomes **23** |
| 17 | `tenant-table-agreement.test.ts:30-49`, `:96`, `:99` | `CLEAN_TENANT_TABLES` gains both after `organization_settings`; the name 28 becomes 30; `toHaveLength(33)` becomes **35** |
| 18 | `migration-ledger-probe.test.ts:657`, `:671-672` | the names 28 become 30; `organizationDefaultFindings([])` `toHaveLength(28)` becomes **30** |
| 19 | `qa-m18-w1-organization-tables.adversarial.test.ts:67-70`, `:229`, `:240-247` | `INDEXES_OF_0061 = ["daily_allowance_usage_organization_day", "daily_allowance_usage_pkey"]` and `INDEXES_OF_0062 = ["account_premium_passes_pkey"]`, spread into the list. The name gains both |
| 20 | `m18-deploy-order-runbook.test.ts:607-610` | **Test-fidelity defect** (see the note after this table). `deletedTenantTables` filters by `M18_TENANT_TABLES`, not `TENANT_TABLES`. Drop the unused import (`:17`) if nothing else reads it |
| 21 | `daily-allowance-statements.test.ts`, `premium-pass-statements.test.ts` | the census assertions S1a deferred: `referencesWithoutAnOrganizationPredicate` (`support/organization-predicate-census.ts`) and `scopeProblemsIn` (`support/qa-m18-w6a-scope-census.ts`) answer `[]` for each of the four statements. Expected green [src]: both censuses read `insert into t as alias (` (`organization-predicate-census.ts:80-123`, `aliasAfterTable`; `qa-m18-w6a-scope-census.ts:69-86`, `referencesIn`), the W6a census accepts `select $k::bigint` as an insert's first value (`:187-188`), and `do update set` is not read as a reference. QA runs it |
| 22 | names only: `row-security-catalogue.test.ts:101`, `:216`, `:254` (28 becomes 30); `test-organization-cleanup.live.test.ts:392`, `:704` (28 becomes 30) | the assertions derive from the lists |

**The note on row 20.** Today `m18-deploy-order-runbook.test.ts:607-610` filters by the live `TENANT_TABLES`. Once
`daily_allowance_usage` is listed, `src/daily-allowance-statements.ts:52` (`delete from daily_allowance_usage`) becomes a
fourth "pruned" table, and the test goes red offline. The runbook already says the classification is M18's and frozen
(`m18-deploy-order.md:130`), so the test, not the runbook, is wrong.

**S4a: the live-suite census**

| # | File:line | Change |
| --- | --- | --- |
| 23 | `live-suite-census.test.ts` | an entry per new file of D9 (gate and lock as D9). The reasons of `test-organization-cleanup.live.test.ts` (*"30 listed tables (the 28 …"*) become 32 and 30, and of `no-default.live.test.ts` (*"each of the 28 tenant tables"*) becomes 30 (cited by text: S0 is editing this file). `support/live-suite-census-scanner.ts`, `CONNECTION_OPENERS`: no change, because the new stores take an executor, and `openScopedExecutor` and `DATABASE_URL_SOURCE` already classify the files |

**S2c (rows 24–27, 29) and S2d (row 28): runbooks, privileges and their tests**

| # | File:line | Change |
| --- | --- | --- |
| 24 | `docs/runbooks/m18-break-glass.md:98-110`, `:154-157`, `:240-243`, `:330-343`, `:357-400`, `:436-442` | both tables are added to `expected_later` in **both** generator forms, and to the default-`2` post-check's exclusion (`:340`) and its sentence (`:343`). A second-transaction re-enable is written per later file: `0061`, then `0062`, each pasted unedited, each with its own one-row post-check. The rows *"28th"* become 28th to 30th in *Post-checks*. The known-cause `STOP:` paragraph names all three |
| 25 | `qa-m18-w8b-runbook-sql-shape.adversarial.test.ts:45` | `POST_CHECK_DEFAULT_IS_2`'s `not in (…)` list gains both. `ACTUAL_AND_MISMATCH` and `EMITTED_SET_DEFAULT` (`:25-31`) are unchanged, because `expected_later` sits before `actual` |
| 26 | `m18-break-glass-runbook.test.ts:131-135` | expected unchanged (`valuesListOf` reads `expected`, which is still M18's 27); run to confirm |
| 27 | `qa-m18-w8b-guard-drift-and-break-glass.live.test.ts:46-47`, `:78-84`, `:153-193`, `:296-364`, `:440-620` | **real work, not a one-line edit.** Today one later table is built in (`LATER_TENANT_TABLE`, its file `MIGRATION_0057_PATH`, its post-check, `hasSettings`, the counts `28 : 27` at `:539` and `29 : 28` at `:571`). It becomes a list of `{ table, migrationPath, postCheck }` for `0057`, `0061` and `0062`, each with its own presence and re-enable. A database holding some and not others is covered: the generator with each absent |
| 28 | `application-role-privileges.test.ts`, beside `:1670-1700` (S2d) | three `guardedTest` cases: (a) the usage table's exact grants; (b) the pass table's exact `SELECT`; (c) the four statements planned with `explain` as the role, built by their own builders under `PROBE_ORGANIZATION`, in the shape of `rateLimitStatementsUnderProbe` (`:935-950`) and its arm (`:1913-1925`). The headers of both statement modules promise this (`daily-allowance-statements.ts:7-9`, `premium-pass-statements.ts:3-4`) |
| 29 | `docs/runbooks/m18-deploy-order.md:18`, `:372-374` | `0061` and `0062` in the *"Sent here by"* line; *"one more row"* becomes one per later table |

**Checked and unchanged** [src]:
- `support/m18-tables.ts`, `support/seed-reapply.ts` (restores M18's 27; `organizationDefaultFindings` derives), and
  `support/tenant-table-agreement.ts` (derives);
- `row-security-catalogue.test.ts:380` (M18), `migration-0054-catalogue.live.test.ts:128-181,265` (derives,
  `TENANT_TABLES_ADDED_AFTER_M18`), `no-default.live.test.ts:126-128` and `rls-isolation-property.application-role.test.ts:145-165,323`
  (derive; the plants come through row 12);
- `migration-0051-0052-foreign-keys.live.test.ts:107-115` (`TENANT_TABLES.length + …`: one key per new table keeps it
  true);
- `rls-on-conflict.application-role.test.ts` (a fixed set of upserts); `support/tenant-table-grants.ts` and
  `support/rls-property-*.ts` (read grants from the catalogue);
- `support/qa-m18-w4b-block-scoping.ts:7` and `qa-m18-w5-statement-organization-rule.adversarial.test.ts:54` (local,
  frozen lists);
- `migration-0060-text.test.ts:28-39` (D2);
- `m18-contract-preflight-text.test.ts` and `migration-0054-text.test.ts`, `migration-0055-text.test.ts`,
  `migration-0048-0053-text.test.ts`, `migration-0037-0042-text.test.ts` (M18 lists);
- read M18's frozen lists since PR #39 [src: `git diff a428cd75 b36547b3`]: `migration-0048-0053-rehearsal.live.test.ts`, `qa-m18-w8a-catalogue-checks.adversarial.test.ts`, `support/m18-contract-catalogue.ts`;
- `live-suite-census-scanner.test.ts` (pins `CONNECTION_OPENERS`, which does not change; S0 is editing it);
- `ledger-forget-floor.test.ts:70`; `qa-7t-s3-schema-status.adversarial.test.ts:55,178` (reads the last file);
- `apps/web`: no tenant-table list.

**Can S2a and S2b be committed apart?** Yes, offline [inf]. No offline test compares the tables the real files create
with `TENANT_TABLES`: `later-migration-isolation.test.ts:604-625` reads files ≤ 55, and the live catalogue tests are
live. QA runs the full offline persistence suite on each slice's tree. If QA finds a cross-dependency, the two land as
one commit. **The live arm needs both.**

### D11 — Final text of `0061` and `0062`

**The policy block follows `0057`'s drop-and-create, not `0054`'s conditional re-create.** The table is created in the
same file, so at the first apply there is no policy to keep. The conditional only spares a policy oid on a re-run,
which nothing reads (`m18-break-glass.md:380-381`). The drop-and-create needs no deparsed catalogue text and is the
merged template that W3-1, the break-glass re-enable and reviewers already know.

**Attended:** both files, appended to `ATTENDED_MIGRATIONS`.
- The screen refuses `alter table … enable row level security` (no shape, `migration-safety.ts:43-65`) and `drop policy`
  (`:73-79`).
- `migrate:unattended-check` therefore passes only with both listed, and fails with either removed (W3-1).

**The headers freeze at the first apply** (on `lemn_conf_m21_test`, §7).
- So they state only what this file and W3's code do, with no table counts, no plan paths and no W4 behaviour.
- The single-quoted regex and the `$'` in it are lexed as `0057`'s are (`0057:38`); the screen's scanner is quote-aware
  (`migration-safety.ts:301-303`).

`0061_create_daily_allowance_usage.sql`:

```sql
-- ADR 0197 decisions 1, 2 and 10. One row per account and UTC day: how many new kitchens the account has started that
-- day against its organization's daily allowance. The store judges and counts in one upsert, which never raises `used`
-- past the figure it is given, so a row holds 1 or more. It never decides on a read.
-- The row is read and written through the organization's own executor, so the table is tenant data: row security
-- enabled and forced, with the canonical `organization_isolation` policy of 0054. `organization_id` has no default.
-- There is no foreign key to `accounts`: decision 10 leaves foreign keys from a shape-checked id undecided, because
-- they block deletes. The index on (organization_id, day) serves the nightly prune of ended days.
--
-- **APPLY THIS BEFORE THE CODE THAT READS IT SHIPS, AND BEFORE THE GRANT.** The grant to `app_designs` is a separate
-- step by the owner (docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md). Until the table and
-- the grant are both there, every spend, read and prune of an allowance fails as a store error, and the nightly prune
-- answers 503.
-- Not in the nightly export: the allowance reads only the current day's row.
--
-- Attended (ADR 0096 decision 5): it changes row security, which the unattended screen refuses. The first apply is the
-- migration runner's, listed in `ATTENDED_MIGRATIONS`.
-- Re-running it changes no row. It drops and creates the policy again, so the policy gets a new oid. A policy of
-- another name on the table stops the file, as in 0054.
-- Frozen once applied anywhere, comments included.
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
end $$;
alter table daily_allowance_usage enable row level security;
alter table daily_allowance_usage force row level security;
drop policy if exists organization_isolation on daily_allowance_usage;
create policy organization_isolation on daily_allowance_usage as permissive for all to public
  using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
  with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
```

`0062_create_account_premium_passes.sql`:

```sql
-- ADR 0197 decisions 1, 2 and 10. One row per account that holds a premium pass in its organization: the instant the
-- pass ends. No application code writes it when this file is added; the writer that comes later brings its own grant.
-- The row is read through the organization's own executor, so the table is tenant data: row security enabled and
-- forced, with the canonical `organization_isolation` policy of 0054. `organization_id` has no default.
-- There is no foreign key to `accounts`: decision 10 leaves foreign keys from a shape-checked id undecided, because
-- they block deletes. So a row outlives a deleted account until something removes it.
-- `expires_at` is held from the year 2000 to before the year 10000, which also refuses `infinity` and `-infinity`, so
-- every stored end is a finite instant.
--
-- **APPLY THIS BEFORE THE CODE THAT READS IT SHIPS, AND BEFORE THE GRANT.** The grant to `app_designs` is a separate
-- step by the owner (docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md). Until the table and
-- the grant are both there, every read of a pass fails as a store error.
-- Not in the nightly export.
--
-- Attended (ADR 0096 decision 5): it changes row security, which the unattended screen refuses. The first apply is the
-- migration runner's, listed in `ATTENDED_MIGRATIONS`.
-- Re-running it changes no row. It drops and creates the policy again, so the policy gets a new oid. A policy of
-- another name on the table stops the file, as in 0054.
-- Frozen once applied anywhere, comments included.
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
end $$;
alter table account_premium_passes enable row level security;
alter table account_premium_passes force row level security;
drop policy if exists organization_isolation on account_premium_passes;
create policy organization_isolation on account_premium_passes as permissive for all to public
  using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
  with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
```

**Text against the checks** [src; QA re-runs each]:
- `later-migration-isolation.ts`:
  - `ROW_SECURITY_SWITCH` (`:39-41`) matches the two `alter table` lines;
  - `CREATE_POLICY` (`:42-46`) matches the top-level `create policy`;
  - the expression is `0057:69-70`'s, which `later-migration-isolation.test.ts:440` already accepts for `0057`.
- The guard block holds no `execute`, `perform`, `format(` or `||` (`migration-safety.ts:123-128`).
- Neither file holds a `grant`, an `insert`, an `update`, a `delete`, a function or a trigger.
- **Re-run safety.** `migrate.test.ts` forgets and re-applies every file from `0036` on the live database (`:467-500`, and the forget-and-reapply arms after it),
  so both files run twice there. Every statement is idempotent:
  - `create … if not exists`;
  - the guard reads;
  - `enable` and `force` are repeatable;
  - the drop-and-create replaces the policy.

### D12 — Backup and the nightly export

**Nothing lists tenant tables for backup, so nothing goes red** [src].
- The three nightly exports each read their own fixed tables through their own row source:
  - `apps/web/src/lib/server/backup-designs.ts`: `designs`;
  - `apps/web/src/lib/server/backup-presets.ts`: `presets`;
  - `apps/web/src/lib/server/backup-price-dashboard.ts`, over `packages/persistence/src/price-dashboard-row-source.ts:146-157`:
    six price-dashboard and translation tables.
- No test compares the exports with `TENANT_TABLES`.
- Exclusion is stated per table in prose. Precedents:
  - the `0029` and `0030` headers, pinned by `migration-0029-text.test.ts:222-223` and `migration-0030-text.test.ts:154-155`;
  - the grants runbook's *"Not in the nightly export"* paragraphs (`:732`, `:1179`, `:1294`, `:1402`).

**Decision: both tables are deliberately excluded.**
- It is stated in both headers (D11), pinned by `migration-0061-0062-text.test.ts`, and in the new runbook section.
- **Usage:** the allowance reads only today's row, and Neon's point-in-time restore covers the rest
  (`design-db-restore.md`, Path 1).
- **Passes:** they hold nothing a user paid for until M22 W5. **M22 owes their backup** (R7).

## 3. Slices

**Order.**
1. S0 (in progress, another developer).
2. **Round 1:** S2a ∥ S2b.
3. **Round 2:** S4a ∥ S2c.
4. **Round 3:** S2d, by whichever developer is free first. It shares no file with any other slice, so it may also start
   in round 1 or 2 if a third developer is available.
5. Wave QA → reviews → the live run (§7) → commit.

S0 must be committed before round 1: S2a adds `0061` (W3-0), and S0 is editing `live-suite-census.test.ts`,
`live-suite-census-scanner.test.ts` and `support/live-suite-census-scanner.ts` [src: `git status`, 2026-12-26].

**Two developers side by side: possible, with these rules.** File ownership is disjoint within each round, as the table
shows.
- `live-suite-census.test.ts` belongs to S4a alone. No other slice registers a file.
- `tests/support/entitlement-table-plants.ts` is S2b's. S4a imports it and does not edit it.
- In one worktree, each developer runs only their own slice's tests while the other is mid-edit, and commits only their
  own files (`best-practices/agent-coordination.md`, per-file ownership).
- The coordinator runs the whole offline persistence suite between rounds.
- S2a and S2b may be committed apart [inf, D10's last paragraph]. If QA finds a cross-dependency, they land as one
  commit.

**Review tiers** (WORKFLOW, *How much review a wave gets*; named in each dispatch). Step 4 of the WORKFLOW cycle adds the
security reviewer for persistence and customer data.

| Slice | Tier | Who |
| --- | --- | --- |
| S0 | **Light** (as first planned) | QA, then one combined reviewer: the security reviewer |
| S2a | **Full** (persistence) | QA, then logic and clean-code reviewers, plus the security reviewer on the SQL |
| S2b | **Light** (lists against a settled contract) | QA, then one combined reviewer reading for coverage: the logic reviewer |
| S4a | **Light** (tests against settled criteria) | QA, then one combined reviewer: the security reviewer, for the planter and the two run shapes |
| S2c | **Full** (break-glass procedure and a generalised live test) | QA, then logic and clean-code reviewers, plus the security reviewer |
| S2d | **Full** (grants) | QA, then logic and clean-code reviewers, plus the security reviewer. The cron entry inside it is config |

| Slice | Items | Production files | Paired tests (written or changed) | Reading |
| --- | --- | --- | --- | --- |
| **S0 Guard** (another developer; in progress) | (1) narrow the allowlist; (2) the shared-name refusal in `migration-target.ts`; (3) re-pin the tests; (4) the env-doc note | `packages/persistence/src/test-database-url.ts`, `migration-target.ts`; `docs/best-practices/environments-and-resources.md` | `migration-target.test.ts`, `qa-8b-test-database-guard.adversarial.test.ts`, `apps/web/tests/e2e/support/e2e-server-database-url.test.ts`, `test-database-url.test.ts`, and any other file the offline suite turns red (D3 list); new `qa-m21-w3-s0-guard.adversarial.test.ts` (registered in `live-suite-census.test.ts` as `gate: none`) | This plan D3, W3-0; `test-database-url.ts:13-31`; `migration-target.ts:23-115` (both at `9ab7f1a0`); `git show eb4eb104`, `git show 74052341`; M23 S0 via `git show claude/m23-organization-sign-up-1e51ff:docs/milestones/M23-W1-host-gate-plan.md` (§6 S0); ADR 0006; `environments-and-resources.md` *M18 databases*, *Test-database isolation* |
| **S2a Migrations** (Dev A, round 1) | (1) `0061` as D11; (2) `0062` as D11; (3) `ATTENDED_MIGRATIONS` and the `ledger-forget-floor.ts` comment; (4) the migration-name and attended tests, D10 rows 2–6; (5) new `migration-0061-0062-text.test.ts` (W3-1) | `src/migrations/0061_create_daily_allowance_usage.sql`, `src/migrations/0062_create_account_premium_passes.sql`, `src/attended-migrations.ts` | D10 rows 2–8 | This plan D1, D2, D11, D12, W3-1; `0057_create_organization_settings.sql`; `migration-0060-text.test.ts` (shape of a text test); `migration-safety.ts:43-140,263-303`; `tests/support/later-migration-isolation.ts`; `attended-migrations.ts`; ADR 0197 d1, d2, d10; ADR 0096 d5; ADR 0203 |
| **S2b Tenant lists** (Dev B, round 1) | (1) the `entitlements` family, rows 9–10; (2) the cleanup list and the plants helper with its five callers, rows 11–12; (3) probes and no-default inserts with their counted tests, rows 13–16; (4) catalogue literals, rows 17–19 and 22; (5) the M18 delete-classification fix and the statement census, rows 20–21 | none (tests only) | D10 rows 9–22 | This plan D10 (S2b part), D4, D5, W3-1b; `tests/support/tenant-tables.ts`, `m18-tables.ts` (read only), `m18-singleton-clone.ts`, `m18-rehearsal-plants.ts:111` (read only); `m18-deploy-order.md:125-135`; ADR 0197 d1, d9; ADR 0151 |
| **S4a Live files** (Dev A, round 2) | (1) `migration-0061-0062.live.test.ts` (W3-1b, W3-2); (2) the Neon contract arms, `neon-daily-allowance-store.live`, `neon-premium-pass-store.live`, and `support/plant-premium-pass.ts` (W3-3, W3-4); (3) `daily-allowance-concurrency.live` (W3-5); (4) `daily-allowance-prune.live` (W3-8, W3-11) and `daily-allowance-store.application-role.test.ts` (W3-7 row security, W3-5's role upsert); (5) `live-suite-census.test.ts`, D10 row 23 | none (tests only) | the files named in the items | This plan D5, D9, §5 W3-1b to W3-11, §7; `support/scratch-schema-migrations.ts`; `migration-0057.live.test.ts` (shape); `qa-m18-w7-prune-job-counts.live.test.ts` (shape); `support/two-role-connections.ts`; `support/live-test-database.ts`; `support/live-suite-census-scanner.ts` (`DATABASE_URL_SOURCE`, `CONNECTION_OPENERS`, `destructiveFilesNotExclusive`); the two contracts; ADR 0151; ADR 0006 |
| **S2c Break-glass and its tests** (Dev B, round 2) | (1) `m18-break-glass.md`: `expected_later` in both generator forms, the default-`2` exclusion and the per-file re-enables (row 24); (2) `m18-deploy-order.md:18`, `:372-374` (row 29); (3) the SQL-shape pin, row 25, and the break-glass text test, row 26; (4) `qa-m18-w8b-guard-drift-and-break-glass.live.test.ts`, the later-table list and its re-enables (row 27); (5) its offline sabotage: the generator with each later table absent | `docs/runbooks/m18-break-glass.md`, `docs/runbooks/m18-deploy-order.md` | D10 rows 25–27 | This plan D7, D10 rows 24–29, D11; `m18-break-glass.md:90-445`; `m18-deploy-order.md:1-30,120-140,360-380`; `0057` and the two new files; ADR 0197 W8b note; ADR 0203 |
| **S2d Grants and schedule** (round 3) | (1) the grants-runbook section, D7; (2) the usage table's exact-grant case; (3) the pass table's exact-grant case and the `app_provisioning` clause; (4) the four statements planned as the role (row 28); (5) the `vercel.json` entry and its pins (D8) | `docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md`, `apps/web/vercel.json` | `application-role-privileges.test.ts`; `apps/web/tests/app/api/cron/prune-rate-limits/route.test.ts:381-389`; `apps/web/tests/app/api/cron/prune-daily-allowance/route.test.ts` (the schedule case) | This plan D7, D8, D12, W3-7, W3-9; the grants runbook *Steps* (`:20-40`), its `0056`–`0060` section (`:2706-2780`) and `0057` section (`:2782-3138`); `application-role-privileges.test.ts:935-950,1670-1760,1913-1925`; ADR 0203; ADR 0197 W0 note (S0.4); ADR 0008 |

**Excess, declared.**
- S2b and S4a change no production file, but S2b edits about 18 test files. Each is a list or count edit, except row
  12's helper and row 20.
- S2c's item (4) is the largest single edit of the wave (R11). It has its own slice for that reason.
- All slices are within five items and five production files.

## 4. What can be done with no database, and what cannot

- **Without a database:**
  - S2a, S2b, S2c, S2d and S4a are written in full;
  - every offline test, the contracts on fakes, the mocked-driver store tests;
  - the migration and runbook text tests;
  - the S3 runner and route on fakes.
- **Only on `lemn_conf_m21_test`, migrated to `0062` and granted (§7):**
  - W3-1b, W3-2 (live arm), W3-3 (Neon arm), W3-5, W3-7, W3-8, W3-11;
  - the catalogue arms of the D10 files;
  - the guard-drift live file.

## 5. Acceptance criteria (W3-0 … W3-11)

"Offline" means no database. Every sabotage pair is run both ways (WORKFLOW R6).

- **W3-0 (guard, S0).**
  - `ALLOWED_TEST_DATABASE_NAMES` is exactly `["lemn_conf_m21_test"]`.
  - `assertSafeTestDatabaseUrl` refuses URLs naming `lemnaria_test`, `lemn-conf-v2-staging`, `lemn_conf_m18_test`,
    `lemn_conf_m23_test`, `lemn_conf_m21_test2` or `lemn_conf_m21_test/`.
  - `resolveTestDatabaseUrl` is refused when it derives from a `DATABASE_URL` alone.
  - `assertDeclaredEnvironmentReaches({ environment: X, databaseName: X })` refuses X ∈ {`lemnaria_test`,
    `lemn-conf-v2-staging`, `lemn_conf_m18_test`, `lemn_conf_m18_drill2`, `lemn_conf_m23_test`}. It accepts `test` with
    `lemn_conf_m21_test`.
  - **Order:** the commit adding `0061` has the S0 commit as an ancestor (`git merge-base --is-ancestor`).
  - **Sabotage:** adding `lemn-conf-v2-staging` back turns the S0 QA file red.
- **W3-1 (born scoped, offline text, S2a).** For each of `0061` and `0062`:
  - exactly one `create table if not exists`;
  - `organization_id bigint not null references organizations (id)`, with no `default` on that column;
  - a primary key whose first column is `organization_id`;
  - no `references accounts`;
  - `0057`'s guard block (raising with the file's own number), `enable`, `force`, `drop policy if exists
    organization_isolation`, and `create policy organization_isolation` with `0057:69-70`'s expression in both `using`
    and `with check`;
  - no `grant`, no `insert`, `update` or `delete`, no function or trigger;
  - the header states *APPLY THIS BEFORE THE CODE THAT READS IT SHIPS, AND BEFORE THE GRANT*, *Not in the nightly
    export*, *Attended (ADR 0096 decision 5)* and *Frozen once applied anywhere, comments included*.

  Further:
  - `laterMigrationIsolationFindings(readMigrationFiles())` is `[]`.
  - `migrate:unattended-check` passes with both in `ATTENDED_MIGRATIONS` and fails if either is removed.
  - `migrate:attended-pending-check` names both for a ledger at 60, and only `0062` at 61.
  - **Sabotage:** deleting `force` from `0062` turns the isolation finding red; deleting the guard block turns the text
    test red.
- **W3-1b (born scoped, live catalogue, owner).** After `migrate test` on `lemn_conf_m21_test`:
  - both tables have `relrowsecurity` and `relforcerowsecurity` true;
  - exactly one policy each, `organization_isolation`, permissive, for all, to public, with the d2 expression;
  - `organization_id` not null, with no default;
  - one foreign key, to `organizations`, named `<table>_organization_id_fkey`, and none to `accounts`;
  - the indexes are exactly D10 row 19's.

  Also:
  - Every live catalogue file lists the 30 tenant tables both ways.
  - The cleanup census plants and clears 32 tables.
  - An insert omitting `organization_id` fails 23502 as the owner and 42501 as the application role (ADR 0197 note of
    2026-12-16, W9-2).
  - **Offline:** `tenant-tables.test.ts` pins the 30, and `m18-deploy-order-runbook.test.ts` still finds exactly three
    pruned tables (D10 row 20). **Sabotage:** dropping `account_premium_passes` from `ORGANIZATION_CLEANUP_TABLES`
    turns `test-organization-cleanup.live.test.ts` red.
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
  - **Offline:**
    - the statement text is pinned by hand;
    - it lists `organization_id` first;
    - both statement censuses answer `[]` (D10 row 21);
    - `day` is bound as text with `::date` and appears in no `select` list or `returning`;
    - it carries the `where $figure >= 1` guard.
  - **On the fake and Neon:**
    - figure 0 refuses the first spend of a day and writes no row;
    - for F ∈ 0..5 and N sequential spends, admitted = `min(N, F)`;
    - the k-th admitted spend answers `usedToday = k`;
    - refused spends write nothing;
    - `usedOn` equals `min(N, F)`;
    - a new UTC day starts at 0.
  - **Day validation:** `2024-02-29` accepted; `2025-02-29`, `2025-1-01`, `20250101` and `''` refused.
  - A reply of two rows, or `used` ∉ [1, F], raises `DailyAllowanceStoreError`.
- **W3-5 (concurrency, live, falsifies §6.5's [inf]).** With F ∈ {1, 3}, 2F concurrent `spendOne` calls for one
  (organization A, account, day):
  - exactly F spent, with `usedToday` values exactly {1..F}, and F refused;
  - the stored `used` is F;
  - another account in A, and the same account id in B, read 0;
  - with F = 0, two concurrent calls: none spent, no row.
  - The calls name `isolation: "ReadCommitted"` (a recording-executor assertion, offline).
  - **Extra live cases:**
    - concurrent spends from a row already at figure − 1: exactly one is admitted;
    - the upsert as `app_m18`, holding only `UPDATE (used)`, succeeds (in `daily-allowance-store.application-role`);
    - counts arrive from the driver as JS numbers, not strings.
- **W3-6 (repeat policy, offline).**
  - `spendOne` is sent with `cold-start-only`; `usedOn`, `expiryOf` and `pruneDaysBefore` with the default.
  - An empty reply on a spend is not repeated, and surfaces as `DailyAllowanceStoreError` with a `ReducedCause`.
  - **Property** over the seeded lost-reply sequences of `lose-the-first-reply.ts` (ADR 0149's form): answered spends ≤
    stored `used` ≤ attempts. It never counts low.
- **W3-7 (grants, application role).**
  - **Usage:**
    - effectively held table privileges are exactly `DELETE, SELECT`;
    - column `INSERT` on exactly `account_id, day, organization_id, used`;
    - column `UPDATE` on exactly `used`;
    - no `REFERENCES` column;
    - nothing with grant option;
    - nothing to `PUBLIC`.
  - **Passes:** exactly `SELECT`; no column `INSERT`, `UPDATE` or `REFERENCES`; no grant option; nothing to `PUBLIC`.
  - **Planned as the role:** `explain` of `spendOneStatement`, `usedOnStatement`, `pruneDaysBeforeStatement` and
    `expiryOfStatement`, built by their builders under `PROBE_ORGANIZATION`, resolves (D10 row 28).
  - Where `app_provisioning` exists, it holds nothing on either table (`has_table_privilege` and
    `has_any_column_privilege`, false for every privilege). Where it does not exist, the case skips with that reason.
  - **As the application role under row security:**
    - the spend's upsert, the read and the prune succeed in A's context;
    - without a context, the spend is refused 42501 with a row-security message;
    - B's rows are neither seen nor changed.
  - **Runbook step 4 (D7):** before the M21 grants, the two exact-grant cases are red with nothing held, and the plan
    arm is refused 42501.
- **W3-8 (prune store, live).** For two test organizations, rows are planted on days `cutoff-40`, `cutoff-1`, `cutoff`
  and `cutoff+1`. `pruneDaysBefore(cutoff)` over `openJobScopedExecutor` in A:
  - removes exactly A's rows with `day < cutoff`, a count equal to the owner's count read before (> 0);
  - keeps `day = cutoff`;
  - leaves B's rows unchanged;
  - a second run removes 0.
- **W3-9 (prune runner and route, fakes).**
  - The directory is asked exactly once, with `{ kinds: ["consumer"], statuses: EVERY }`.
  - A manufacturer is never handed to `storeOf` (the fake fails on the call).
  - Two listed consumers (fake directory): one failing leaves the other pruned, and the night is `failed`.
  - An empty list is `failed`, with a `none-listed` line whose `organizationId` is `"unresolved"`. A throwing directory
    is `failed`, `list-failed`.
  - `firstKeptDay` is the UTC date 35 days before the instant: equal for `T00:00:00.000Z` and `T23:59:59.999Z`,
    changing one millisecond later, identical under two `TZ` values (property).
  - **Route:**
    - `401` without cron authorization, and nothing listed;
    - a failed night is `503` with `DAILY_ALLOWANCE_PRUNE_FAILED`;
    - no header, query or body changes the cutoff or the organizations (property);
    - a context mismatch writes its line and is never repeated.
  - **Schedule:** `vercel.json` holds the route exactly once, at `50 3 * * *`, and every slot is unique.
- **W3-10 (no change for Lemnaria).**
  - Over **W3's own commits** (not merges), `git diff --name-only <each W3 commit>^ <commit> -- apps/web` lists only
    S3's files, `apps/web/vercel.json`, and S3's and S2d's tests.
  - `prune-rate-limits.ts` and its route are byte-identical to the last merged-in `main` (`git diff 9ab7f1a0 HEAD --
    apps/web/src/lib/server/rate-limit apps/web/src/app/api/cron/prune-rate-limits` is empty).
  - The rate-limit prune route's suite passes with only `route.test.ts:381-389` changed.
  - No W3 production code path passes a manufacturer organization to either store.
- **W3-11 (rows tests own, ADR 0151).** Every new live file:
  - creates its organizations with ids ≥ 3 under its own slug marker;
  - deletes only rows of those ids, and then the organizations;
  - reads organization 1's and 2's row counts in both tables before and after, and finds them equal (0).

  After the whole §7 run, the database holds organizations 1 and 2 only, and both tables hold 0 rows.

## 6. Reading lines for QA and reviewers

- **QA (every slice; the security-sensitive criteria first):**
  - this plan: §1 *Must not happen*, D1, D2, D7, D9–D12, §5;
  - the parent plan's §2 *Must not happen*;
  - `best-practices/engineering-conventions.md`, *Coverage an adversarial pass owes*;
  - ADR 0006, ADR 0151, ADR 0149 §3;
  - the slice's files and their paired tests;
  - for S2a and S2b, `tests/support/later-migration-isolation.ts`, `tests/support/tenant-tables.ts` and the D10 table.

  QA runs the full offline persistence suite on the slice's tree, not only the slice's files.
- **Logic reviewer (S2a, S2b, S2c, S2d):**
  - this plan D4, D5, D7, D10, D11, §5;
  - parent §6.5, §6.7;
  - ADR 0197 d1, d2, d10 and the 2026-12-16 note (W9-2);
  - ADR 0203;
  - `m18-deploy-order.md:125-135`;
  - the slice diff.
- **Clean-code reviewer (S2a, S2c, S2d; the Full tiers):**
  - `best-practices/engineering-conventions.md`;
  - the slice diff, read beside the file it extends: `0057` for S2a, the current guard-drift file for S2c, and the
    `organization_settings` and rate-limit cases of `application-role-privileges.test.ts` for S2d.
- **Security reviewer (S0, S2a, S2c, S2d, and S4a as its combined reviewer):**
  - ADR 0197 d2, d6–d8 and its W0 (S0.4), W8b and 2026-12-24 notes;
  - ADR 0006, ADR 0008, ADR 0096 d5, ADR 0203;
  - this plan D3, D7, D9, D11;
  - the grants runbook *Steps* and its `0057` section;
  - `m18-break-glass.md`;
  - `test-database-url.ts`, `migration-target.ts`, `support/two-role-connections.ts`;
  - `apps/web/src/lib/server/cron-auth.ts`.

## 7. The live run on `lemn_conf_m21_test` (coordinator)

### The owner's word

**Granted 2026-12-25, in the owner's words to this session:** *"You have now MCP, so everything that you need for testing
you can create by yourself, grunt by yourself, and I approve this."* [relayed]. Done the same day:
- the database, created in the `lemn-conf-v2-staging` branch;
- `GRANT CONNECT ON DATABASE lemn_conf_m21_test TO app_m18`;
- the two variables, in the worktree's `.env.m21.local`.

The approval covers creating and granting whatever testing needs **on this database only**. Nothing goes to a GitHub
secret, a Vercel variable, preview or production.

### Before the run

**Prerequisites:**
- S0, S2a, S2b, S2c, S2d and S4a are committed;
- the offline persistence suite is green on that commit, quoted;
- `pnpm run build:deps` has been run in `packages/persistence`.

**Setting up the shell.** The variables are set in the shell from `.env.m21.local` and never printed. Only the guard's
*reached database … as role …* lines are quoted. Each command takes the D9 shape it names.

### Steps

1. **Preflight, read-only, as the owner.**
   - `current_database()` is `lemn_conf_m21_test` and `current_user` holds `rolbypassrls`.
   - `public` holds no table.
   - `app_m18` exists without `BYPASSRLS` and holds `CONNECT`.
   - Record `select count(*) from pg_roles where rolname = 'app_provisioning'`. Roles are cluster-wide, and M23 ran
     that role on a database of the same branch. **It exists** [read 2026-12-26 through the Neon MCP], so W3-7's clause
     about it runs.
   - Read `pg_default_acl`. Expect no row naming `app_m18` or `PUBLIC` for tables.
2. **Migrate, in the owner shape** (from `packages/persistence`):
   - `pnpm run migrate:status test`;
   - then `pnpm run migrate test`: expect all 62 files applied against `lemn_conf_m21_test`;
   - then `migrate:status test`: level, 62;
   - then `migrate:attended-pending-check test`: exit 0.

   An empty database took `0001`–`0060` in one run on `lemn_conf_m23_test` [doc: `M23-owed-database-checks.md:3`].
3. **Read back `0061` and `0062`:** the catalogue reads of the new runbook section's step 6 (tables, ledger, row
   security, policy, indexes, columns, keys, row counts). Its privilege probes wait for step 6 below: nothing is granted
   yet.
4. **The earlier grants to `app_m18`, as the owner.** Every `GRANT` the owner is told to issue to `app_designs`, in
   document order, with `app_m18` in its place. This is M23's step 3 [doc: `M23-owed-database-checks.md:52-54,99-100`]. M23 issued 78 statements at version 58,
   which included the two of the `0057` and `0058` section, and then the three of `0059`'s (`:33`). So expect about 81
   here. Explain any difference, statement by statement, before running the file.
   - **Sources:**
     - ADR 0008:39-40 (`USAGE` on schema `public`; `designs`);
     - `design-db-restore.md:32` (`design_share_links`);
     - the grants runbook from Steps step 4 (`:31`) through the `0059` section (`:3195-3197`). Its `GRANT` lines are at
       `:31, 58-62, 122-123, 226, 384, 627-638, 861-870, 1107-1116, 1199-1225, 1247-1249, 1269-1270, 1375-1376, 1532,
       1706-1707, 1860, 2035-2038, 2200, 2346-2347, 2404-2405, 2484, 2570-2576, 2650-2652, 2684, 2974-2975` [src: grep,
       2026-12-26].
   - **Read each section, not only the grep.** Take each statement the section tells the owner to issue, and skip text
     a section marks superseded.
   - **Include `:870`**, `UPDATE (email, email_normal_form)` on `accounts` (runbook step 4b), here only. It is withheld on
     preview and production (ADR 0197), where the privilege file's e-mail-change case is therefore red. That case plans
     the statement, so on this test database the grant is needed for a green file. With it the count is 82.
   - **Skip the `app_provisioning` section** (`:3267-3397`, its `GRANT`s at `:3294-3307`). Its role needs nothing here.
   - **How.**
     - Write the statements to a scratchpad SQL file, never to the repository. Check the list for `REVOKE`, `ALL`,
       `PUBLIC` or `WITH GRANT OPTION`, none of which may be present.
     - Run it as the owner, in one transaction that first refuses unless `current_database() = 'lemn_conf_m21_test'`.
       Use `psql` with `ON_ERROR_STOP` and the URL from the shell, or the Neon MCP's SQL tool on that database.
     - With the Neon MCP, first check that its `current_user` is the owner of `designs`
       (`select tableowner from pg_tables where tablename = 'designs'`). A grant issued by another role is not the
       owner's.
5. **The privilege file, in the application shape:** `pnpm exec vitest run tests/application-role-privileges.test.ts`.
   Expect only the three M21 cases red: nothing held, and the plan refused 42501. This is W3-7's step 4. Any other red
   is a missed earlier grant: fix it by step 4's sources, never by widening.
6. **The M21 grants:** D7's three statements, with `app_m18`, as the owner. Then the privilege probes of the runbook
   section's step 6, with `app_m18` where they say `app_designs`.
7. **The privilege file again:** green, with the M21 arms run and not skipped. Quote the *reached* line.
8. **Owner files, in the owner shape, in this order:**
   1. `tests/migration-0061-0062.live.test.ts`
   2. `tests/neon-daily-allowance-store.live.test.ts tests/neon-premium-pass-store.live.test.ts tests/daily-allowance-concurrency.live.test.ts tests/daily-allowance-prune.live.test.ts`
   3. `tests/no-default.live.test.ts tests/migration-0054-catalogue.live.test.ts tests/migrate.test.ts tests/migration-0051-0052-foreign-keys.live.test.ts tests/qa-m18-w1-organization-tables.adversarial.test.ts`
   4. `tests/test-organization-cleanup.live.test.ts tests/qa-m18-w8b-guard-drift-and-break-glass.live.test.ts`
   5. **Then every other file of the package in the owner shape**, `migration-0057.live.test.ts` included. The copy on
      `main` and here creates no role; the test that does is on M23's branch only [src] and needs the owner's yes.
      `neon-catalogue-availability-store.live` can fail once on a new database and pass on a rerun [doc: `:24-26`];
      record a rerun as a rerun.
9. **Application-role files, in the application shape:**
   `tests/application-role-privileges.test.ts tests/rls-isolation-property.application-role.test.ts
   tests/rls-organization-isolation.application-role.test.ts tests/no-default.application-role.test.ts
   tests/migration-0051-0052-foreign-keys.application-role.test.ts tests/rls-on-conflict.application-role.test.ts
   tests/qa-m18-w8b-on-conflict-do-nothing.application-role.test.ts tests/daily-allowance-store.application-role.test.ts`.
   `migration-0060.provisioning-role.live.test.ts` skips without `PROVISIONING_DATABASE_URL`, and that is expected.
10. **Afterwards:**
    - organizations 1 and 2 only;
    - both new tables at 0 rows;
    - no sign-up, account or host left.

    Quote each count and record the run in this plan's banner.

**If a step fails:** add-only. Drop nothing and edit no ledger row. A database left unusable is replaced by a new one
on the owner's word (resources are add-only).

### Results of 2026-12-26, at `828084b6` (coordinator)

[run] Preflight as step 1 expects; `pg_default_acl` holds only the provider's two rows (`cloud_admin` to
`neon_superuser`). `migrate test` applied `0001` to `0062` in one run, exit 0; `migrate:status test` level at 62;
`migrate:attended-pending-check test` exit 0. The catalogue read-back of `0061` and `0062` matched the runbook's step 6
row for row, the eight constraints included.

[run] The 82 earlier grants to `app_m18`. The privilege file then had **exactly the three M21 cases red, 106 passed**;
after D7's three grants, **109 passed**. The 15 probes, the five columns and `app_provisioning`'s two false rows are as
the runbook says.

[run] **112 files, 3,214 passed, 1 skipped, 0 failed after one rerun:**

| Files | Passed |
| --- | --- |
| `migration-0061-0062.live` | 31 |
| the two stores, concurrency and prune (4 files) | 74 |
| step 8.3's five files | 112 |
| cleanup and the break-glass drill (2 files) | 60 |
| the eight application-role files | 289 |
| 90 other files in the owner shape | 2,589, and 6 on the rerun |
| `neon-configuration-repository` / `write-token-schema` (application shape) | 50, 1 skipped / 3 |

The rerun is `neon-catalogue-availability-store.live`: 6 of 33 red on the first run, 33 passed unchanged on the next, as
step 8.5 foretold for a new database. The skip compares the test database with the application's own and needs
`DATABASE_URL`, which the owner shape leaves empty.

[run] **`migration-0057.live`, later the same day, at `80b2c229`: 36 passed, 0 failed.** It was left out above because
`M23-owed-database-checks.md` says that one of its tests creates a role. That test is not in this branch's copy of the
file, so no role was created and that test was not run here. The role list, the schemas and the two settings rows read
the same before and after.

[run] Afterwards: organizations 1 and 2 only; 0 usage rows, passes, sign-ups, accounts and designs; no other host; 30
tables with forced row security; ledger level.

## 8. Risks

- **R1 — Closed.** M23's migrations reached `main` (PR #39).
- **R2 — Another branch takes `0061` or `0062` first.** None holds one today (D1). M23 must be told to start at `0063`.
  Harmless only while nothing of M21 is applied. After §7, a renumber means a new test database.
- **R3 — Attended migrations are not enforced at deploy** (Vercel Git integration). The runbook's order (D7) is the only
  guard. A merge before the apply costs consumers their new kitchens once W4 is in.
- **R4 — A lost reply spends a day's allowance at figure 1** (D4). W4 decides on an idempotency key.
- **R5 — Day-format drift** between W2's `allowanceDayOf` and `requireAllowanceDay`. A W4 test pins them.
- **R6 — Pass rows outlive the account.** There is no prune and no `DELETE` grant. Recorded in backlog 335; M22 decides.
- **R7 — No nightly backup covers either table** (D12). Passes are purchases from M22 on, so M22 owes their backup.
- **R8 — CI on M21's pull requests is red by design** until the close revert. STATUS must say so.
- **R9 — The failure rule's third copy** (D8). It is contained in one helper; the older two copies wait for backlog 440.
- **R10 — Closed:** the cron count is not a limit (D8).
- **R11 — The guard-drift live file (D10 row 27) is the largest single edit**, and it runs only live. Its offline
  sabotage is the generator with each later table absent. It has S2c to itself, with the runbook it reads.
- **R12 — The window between the apply and the merge** (D7). `main`'s status reads `diverged` and a dispatched deploy of
  `main` refuses. Keep it to one day.
- **R13 — From S2b on, every live suite that removes test organizations deletes from both tables**, so it is red on any
  database without `0061` and `0062`. That is why the shared database needs its single migrating file first (D7).

## 9. What the parent plan's W3 text gets wrong today

All [src] unless marked.

1. §5 and the §7 W3 row: *"Waits on M18 W3, W4b; M18's migrations through 0055"*. M18 is live, and `0056`–`0060` are on
   `main` (PR #39). W3 now waits only on S0.
2. §6.7 *"Migration numbers are assigned at dispatch"*: they are **`0061` and `0062`** (D1).
3. §6.5's upsert does not refuse at figure 0 (D4). The built statement carries the `where $figure >= 1` guard.
4. §6.7 *"expire with the prune"*: false for passes (D5, R6).
5. §6.7 *"the column grants M18 W0 S0.4 found an upsert needs"*: the pass table has no upsert in W3. The exact grants
   are D7's.
6. §6.7 does not say the migrations are **attended**, nor the order of apply, grant and merge (D7).
7. W3-1: *"An insert that omits organization_id fails not null"* is true only for a role row security does not bind.
   The application role gets 42501 (W9-2 refinement).
8. W3-3 and §11: *"on M18's test database"*: it is **`lemn_conf_m21_test`** (D3, §7).
9. W3-5: *"two test organizations"* cannot be consumer organizations (`0036:31`). The live part is the store (W3-8); the
   iteration is on fakes (W3-9).
10. The §7 W3 row understates the scope. The remaining part alone holds about 18 list edits, two runbooks and a
    generalised live file (§3).
11. The §7 W3 reading points at M18 §5.2, W1b T-4, W8b and W9 without their location. They are in
    `milestones/done/M18-multi-tenant-foundation.md`.
12. The §7 W3 reading omits the break-glass runbook, which must learn both tables (S2c).
13. §6.5: the read of `used` that W2's `new-kitchen` subject needs is built here, for display only (D4).
14. W3-4: *"no DELETE beyond what the prune needs"* is too loose. W3-7 states the exact set.

## 10. Open, and for whom

- **Coordinator:**
  - dispatch round 1 once S0 is committed, then rounds 2 and 3 (§3);
  - tell the M23 session that M21 holds `0061` and `0062`, so M23 starts at `0063`;
  - run §7 after round 3.
- **Owner:**
  - nothing for the test database (§7);
  - at M21's close, the D7 order on preview and then production, before the merge, with `0056`–`0060` applied first.
- **Not settled here:** whether W4 adds an idempotency key to the spend (R4).
- **When M23 merges:** add the prune route to M23's `organization-census-allowlist.ts` (D8).
- **Owed to the close:** the S0 revert as the last commit (D3), and the shared-database first run (D7).
