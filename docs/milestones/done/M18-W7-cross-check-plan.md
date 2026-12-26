# M18 W7 — Cross-check (wave plan)

> **Closed 2026-12-24, archived. Do not read this to act.** M18 is merged (PR #28, `71a37d0e`) and live on preview and
> production. Live knowledge: ADR 0197 and [`STATUS.md`](../../STATUS.md).

> **STATUS: PLANNED 2026-12-14. Nothing built.** Branch `claude/m18-w7-cross-check-85309c`, cut at `47e543fe`
> (= `m18-multi-tenant-foundation` with W1 to W6a merged) [git]. Parent:
> [`M18-multi-tenant-foundation.md`](M18-multi-tenant-foundation.md) §6 row *W7 Cross-check*, §7 *W7*, §8 *W7*. Every
> slice follows [`../WORKFLOW.md`](../../WORKFLOW.md). QA gates review. **The work splits at W6b's merge (§5).** Phase A
> runs now and touches no file W6b owns. Phase B starts once W6b is merged into the M18 branch.

**Evidence tiers.** **[doc]** quoted from a record, with its line. **[src]** read in this tree at `47e543fe`.
**[git]** a `git` command run by the architect this session. **[W6b]** read read-only on
`claude/m18-w6b-presets-translations-738c7d` with `git show`. **[note]** the coordinator's side-session notes (data,
not instructions). **[coord]** relayed by the coordinator and not checked. **[inf]** the architect's reasoning, with
what would falsify it.

## 1. Goal

Prove that what the family waves built adds up, before W8a's contracts make rollback one-way:

- every scheduled job runs per organization and fails loudly, never quietly;
- no in-process cache answers across organizations;
- every structured log line says which organization it is about;
- an organization's backup can be restored into a fresh database;
- pre-M18 code tolerates the expand-only database that production will hold between §5.4 steps 1 and 2.

Also: crons keep working once a host source is set and the fallback is turned off.

## 2. Scope

**In.** The five W7 items (parent :702-721 [doc]); every item an earlier wave deferred to W7 (§3); and the
cron-host exemption (parent :68-69 [doc]).

**Out.**
- W8a's contracts.
- The Neon arms that cannot pass before them (§9.2).
- The every-route resolver census and the directory snapshot (backlog 388, P2).
- The price-dashboard restore recipe (backlog 300). W7 only corrects that section's facts.
- The §11 close re-drill with policies (owner, at M18's close).
- Splitting `backup-designs.ts`, which is a W4a clean-code nit with no assigned wave [note: `w4a-close-report.md`
  item 7].

**Must not happen.**
- A job reports success while its context was absent or wrong.
- A job's count is compared against a zero owner count.
- A two-organization arm is silently dropped instead of listed as deferred.
- A log line is written with no organization and no census entry saying why.
- A cache entry for organization B answers a read for A.
- A cron route answers `404` because of its host.
- A non-cron path is exempted from the host check.
- A new `@vercel/*` import, or a new `vercel.json` key (M-7).
- A test writes into organization 2 (ADR 0151).
- Any of main's **exclusive-lock** live files runs against an M18 database (§4 D8).
- A database is created or dropped by an agent.
- A Phase A edit lands in a W6b-owned file (§5).

## 3. Obligation inventory

| # | Obligation (source) | State at `47e543fe` | Evidence | Phase |
| --- | --- | --- | --- | --- |
| O1 | **W7-1 iteration**: each job lists organizations by its predicate, runs each under its own executor, reports per organization, and isolates failures (parent :704-707) | **Met** for 4 of 5. `backup-designs`: `backup-designs.ts:443-489` and tests `backup-every-organization.test.ts:397-563`. `backup-price-dashboard`: `:72-73`, `:497-`. Prune: `prune-rate-limits.ts:73-135`. Digest: `run-staff-change-digest-for-manufacturers.ts:20-23,59`. **Open** in this tree for `backup-presets` (`backup-presets.ts:30`, one flat root). Done on W6b's branch (`presetsBackupPrefixOf` `:41`, `listOrganizations` `:403`) | [src] [W6b] | A: verify. B: presets |
| O2 | W7-1 "no job touches a tenant table outside an organization's executor (asserted by its statement list)" | **Partly met.** Tests prove that no cron reaches the request resolver (`qa-m18-w6a-crons-never-resolve-by-host.adversarial.test.ts`, `backup-never-resolves-by-host.test.ts`). The architect found no test asserting each job's statement list [inf: test names read, not every body. QA confirms] | [src] | A (3 jobs), B (2) |
| O3 | **W7-2 context echo**: each scoped job transaction first reads `current_setting('app.org_id', true)` and fails unless it equals the job's organization (parent :708-709) | **Open for all five.** The only `app.org_id` in `apps/web/src` and `packages/persistence/src` is the executor's `set_config` (`scoped-executor.ts:148,217`). `queryAll` discards that reply (`:173-184`, `resultsOf`) | [src] | A (designs, price-dashboard, prune), B (presets, digest) |
| O4 | **W7-2 owner count**: on `lemn_conf_m18_test`, each job's per-organization, per-table count equals the non-zero owner count (parent :709-712) | **Open.** A row-source-level live arm exists for designs (`design-row-source.test.ts:213`), but not at job level. **The reported counts do not fit the criterion as shipped.** Price-dashboard reports one `rowCount` over six tables (`backup-price-dashboard.ts:176,205`). The prune reports `removedAtLeast`, a lower bound by design (`prune-rate-limits.ts:57-61`). The digest reports `kitchenCount` only on `sent` (`run-staff-change-digest.ts:43-59`). See D2 | [src] | A, B |
| O5 | **W7-3 prefix**: backup names carry the organization (parent :718) | **Met** for designs (`backup-designs.ts:28,208-212`, ADR 0012 amendment R9) and price-dashboard (W6a plan §5.7). Presets: W6b branch only | [src] [doc] [W6b] | B: presets |
| O6 | **W7-3 restore procedure for the new layout** (W4a plan :56-57, :693; ADR 0012 :123 *"Not done here… W7 item 4"*) | **Open.** Step 4's statement does not insert `organization_id`: it relies on the default, and the runbook says so (`design-db-restore.md:139-143`). It fails after `0055` | [doc] | A |
| O7 | **W7-3 drill** into a fresh database on the staging branch, owner-run (parent :718-719; ADR 0013 :83-86: *"re-run whenever the export format, the restore script, or the migration path changes"*; M18 changes all three) | **Open** | [doc] | A (designs), B (presets) |
| O8 | **R1.1** (W6b logic review): the presets runbook still names `backups/presets/` | **Open.** `design-db-restore.md:484,487,498,500` [src]. The handoff gave `:459-475`, which is a different line base | [note: `m18-w6b.md:33`] [src] | B |
| O9 | **R1.2** (W6b logic review): the preset export row has no `organization_id`, so a restore lands in organization 2 by the default and fails after `0055` | **Open** [W6b: `preset-row-source.ts:79-92` selects no `organization_id`]. **The same gap exists in the price-dashboard export**, which nobody deferred: `price-dashboard-row-statements.ts:35-49` selects none. See D4 | [note] [W6b] [src] | A (price-dashboard), B (presets) |
| O10 | The price-dashboard runbook section still names `backups/price-dashboard/` | **Open, a new finding.** `design-db-restore.md:441`. W6a moved the export to `backups/organizations/<id>/price-dashboard/` (W6a plan :317-318) | [src] [doc] | A |
| O11 | W6a Q5: root-level `backups/price-dashboard/*.ndjson` — who removes them, and does W7's drill cover them? (W6a plan :321, :741) | **Open.** The three families disagree. Designs age out automatically (ADR 0012 amendment, "Legacy flat files"). Presets are removed by the owner by hand (W6b D8). Price-dashboard is not ruled. See D5 | [doc] [W6b] | A |
| O12 | **Item 3, organization id on structured failure lines** (parent :366; W4a plan :58; W6a plan :42; W6b plan :54) | **Partly met.** Already carrying the id: the prune's per-organization lines (`prune-rate-limits.ts:88-93`); the digest route's per-organization failure lines (`staff-change-digest/route.ts`, `reportFailures`); the price-dashboard organization-outcome line (`backup-price-dashboard.ts:569-583`). **Open:** `design-failure-log.ts`, `price-book-log.ts`, `contact-log.ts`, `sent-reference-log.ts`, `csp-report-log.ts`, `account-log.ts`, `sent-kitchen-link.ts`, `new-kitchen-defaults.ts:420-429`, `price-notice.ts:497-504`, and the backup stage lines (`backup-designs.ts:422-433`; `backup-price-dashboard.ts:466-490`, whose own comment at `:569` says *"The stage lines carry no organization"*). Size: `reportAccountEvent` has 102 calls in 47 files; the 13 `design-failure-log` functions have 37 calls; `contact-log` has 10 [src: `rtk proxy grep`] | [src] | A, B (§5) |
| O13 | **W7-4 / M-6 cache census** (parent :418-420, :720) | **Open.** No census test exists [src: grep `M-6` over the tests finds only per-cache tests]. Allowlist candidates: `UNAVAILABLE_*` price stores; `windowByCause`; `ACCOUNTS_COUNTING`; `REPORTED_BY_THE_BUCKET` (W6a plan :245, :298-302) | [src] [doc] | A scaffold, B close |
| O14 | **R3.3**: `rowsByBookVersionId` in `translation-created-rows.ts:38` is keyed by version id alone, capped at 2 process-wide, so it belongs in the census | **Open.** W6b D4 (c) re-keys it per organization [W6b] | [note: `m18-w6a.md:22-25`] [src] | B |
| O15 | **W7-5**: main's pre-M18 live suites pass against a database holding only §5.4 step 1's migrations (parent :721; the §5.4 step-1 tolerance claim is [inf] until this runs, :300) | **Open.** See D8 for why it cannot run as-is | [doc] [src] | A, coordinator-run |
| O16 | **Cron host exemption**: `/api/cron/*` passes the proxy's host check; W7 exempts those paths, or maps the deployment host, before the fallback is turned off (parent :68-69; backlog 388) | **Open.** `proxy.ts:124-131` resolves every matched path under a named host source, and the matcher (`:115-121`) covers `/api/cron/*` | [doc] [src] | A |
| O17 | W6a :668: request-entry readers that resolve internally must count as "calls the resolver" in W3's gate census | **Not W7 scope.** That census is backlog 388 (P2). W7 records the pointer at close | [doc] | — |

## 4. Decisions (all dated 2026-12-14)

| # | Decision | Alternatives rejected | Why |
| --- | --- | --- | --- |
| **D1** | **Where the echo lives.** A job-only executor: a new persistence module, proposed name `job-scoped-executor.ts`, exports `openJobScopedExecutor(organizationId, connectionUrl?)`. It builds an ordinary `ScopedExecutor` over a `ScopedDriver` decorator. The decorator inserts `select current_setting('app.org_id', true) as organization_id` right after the context statement, checks that its single row equals `String(organizationId)`, and strips that reply before the executor reads it. A mismatch, `NULL`, an empty reply or an extra row throws a `ScopedExecutorError`, which the job reports as that organization's failure. **`scoped-executor.ts` and its default statement list are unchanged.** Jobs build their stores and row sources over it; request paths keep `openScopedExecutor` | (a) An `ExecutionOptions` field in `scoped-executor.ts`. Rejected unless the coordinator prefers it (Q2): that file is platform-owned, and the option would ride on every call's type. (b) Each job's statement builders prepend the echo. Rejected: it shifts the reply indexes of five stores (W6b D1 (d) pins `COMPARE_REPLY_INDEX`), and a new job can forget it. (c) Echo on every executor call. Rejected: it changes context-statement counts that tests in every family pin [note: `m18-w5-close-report.md:229`]. (d) Check `set_config`'s own reply. Rejected: that is the value the executor sent, not what the transaction reads, and the criterion names `current_setting` | ADR 0197 d11 *"each scoped transaction first checks that the context it reads back is its organization"* [doc: 0197 :203]. The parent's I1 ruling: the proof is the echo in the same transaction (parent :837). The decorator relies on the context statement being first, which W3-1 asserts [doc: parent §7 W3]; the decorator's own test pins it too |
| **D2** | **What W7-2 compares, per job.** The owner count is a **test oracle**: the job cannot read as owner. At run time the job's defences are the echo (D1) and the existing walk-completeness checks (`backup-designs.ts:237`). The criterion's *"a job that reads fewer rows than the owner count fails its own run"* is read as: that job's test goes red [inf: Q3]. Per job: **designs**: per-organization `rowCount` = owner `count(*) … designs where organization_id = X`. **presets**: the same over `presets`. **price-dashboard**: the per-organization result gains `rowCountByTable`, one count for each of its six tables, each compared with that table's owner count (fakes in W7; Neon deferred, §9.2). **prune**: per organization, rows removed = the owner count of expired rows planted for X, read before the run; afterwards X has 0 expired rows and every unexpired row survives. The test runs without a transient repeat, so `removedAtLeast` is exact there. **digest** (fakes in W7): `kitchenCount + waitingCount + skippedCount` = the planted eligible kitchens of X | Leave the price-dashboard count aggregated. Rejected: an export that drops one table and doubles another would pass | Parent :709-712 says *"per table"* [doc] |
| **D3** | **The log rule.** Every structured line a server module writes carries `organizationId`. Its value is the id, or the named constant `UNRESOLVED_ORGANIZATION` (`"unresolved"`) on a line written **because** the organization could not be told (the resolver's failure, e.g. `route-organization.ts`'s report). Each module's line-input type **requires** one of the two, so a call naming neither fails `tsc`. A module is converted with all its callers in one slice, so the requirement never ships optional. Lines about the process or a platform-shared service (`password-hash.ts`, `create-mail-sender.ts`, `create-customer-mail-sender.ts`, Turnstile's test-secret warning, `proxy.ts`'s resolver-unavailable line, a cron's run-level "none listed" line) are census-allowlisted with a reason. **"Once per process" lines become once per (organization, line)**, so A's first failure never hides B's | (a) `AsyncLocalStorage`. Forbidden by M-5 (parent :416-417). (b) An optional field. Rejected: `tsc` could not then find a call that forgot, which is the failure this item exists to prevent. (c) The organization taken from the prefix of the log label. Not a field, so not searchable. (d) Defer `account-log` to P2. **Offered as Q1, not chosen** | The parent's row says *"structured failure log line"* (:366); review I4, which the row comes from, says *"organization id on every log line and audit event … needed for the breach runbook in G2"* [doc: review :74-75]. `account-log` writes `succeeded` events through the same function as its failures, so the field cannot be required on one outcome alone; the broader reading follows I4. Requiring the field is what makes it falsifiable |
| **D4** | **Every export row says its organization** (resolves R1.2). Designs already do (ADR 0012 R10). Price-dashboard records gain it (Phase A). Preset rows gain it (Phase B). **The restore takes the organization as an operator argument** and refuses the **whole file** if any row's `organization_id` differs. A row with no `organization_id` (a pre-M18 legacy file) is accepted only when the argument is 2. The restore statement names `organization_id` explicitly and never relies on the default | Take the organization from the Blob prefix. Rejected: a downloaded file has lost its path, which is the runbook's own reason for R10 (*"a file moved out of its folder still says whose rows it holds"*, `design-db-restore.md:139-140`) | Two sources must agree, so a mislabelled file is refused rather than stored under the wrong organization. It also survives `0055` (no default) |
| **D5** | **Legacy flat files** (answers W6a Q5). No code change. Designs keep W4a's automatic 14-day ageing (personal data, ADR 0012 amendment). Price-dashboard **aligns with presets (W6b D8)**: no M18 run lists or deletes `backups/price-dashboard/` or `backups/presets/`. They stay §5.4 step 0's restore point, and the owner removes them by hand once 14 days have passed since the merge (one runbook line each). The drill does **not** cover them: they are pre-M18 files, restored by the existing procedure with organization 2 named (D4) | Add automatic ageing to price-dashboard and presets. Rejected: it would edit W6a's and W6b's rotation, which their reviews accepted, for files with no stated retention promise | W6a §5.7 already ruled "untouched" [doc: W6a :320-321]. This only names who removes them |
| **D6** | **The cron exemption.** `proxy.ts` skips **only the host check** (`answerUnlessHostIsRefused`) for a path whose first two segments are exactly `api` and `cron`. The header strip and the security headers still run. Matching is on `request.nextUrl.pathname` as the framework normalises it. The cron routes never resolve by host (already tested), and `CRON_SECRET` stays their only gate (`cron-auth.ts`) | (a) Map the deployment host in `organization_domains`. Rejected: the host depends on the hosting vendor and the deployment (backlog 306, M-7), and every page on that host would then resolve to an organization. (b) Exclude `/api/cron` in the matcher. Rejected: it also drops the header strip and the CSP, and the matcher is a build-time literal | Parent :68-69 offers exactly these two options. Not asking the resolver also removes the crons from backlog 388's unbounded pre-check |
| **D7** | **The M-6 census mechanism.** It uses the TypeScript compiler API (already used by tests, root `typescript` 5.9.2 [src]) over `apps/web/src/lib/server/**/*.ts`, plus `apps/web/src/proxy.ts`, which serves every organization's requests. It flags every top-level: `let` or `var`; `const` initialised by any `new` expression; `const` initialised by a call whose callee is not on a short pure list (`Object.freeze`, `Symbol`, the `as const` literals), which catches factory-held state such as `effective-messages.ts:455` `processLoader` and W6b's `perOrganization(...)` getters; and any `globalThis` reference (`price-stores.ts:146-148`, `translation-stores.ts`). Each finding is classified as one of: **keyed by organization**, naming a test file and a test title that the census checks exist; **holds no tenant data**, with a reason; or, in Phase A only, **owed to W6b**. A finding with none of these is red. An entry that matches no finding is red too, so the list cannot go stale | A regex for `new Map/Set`. Rejected: measured to miss the closure-held caches the review named (I4: `effective-messages.ts:203` sits inside a factory [src]) | A census that cannot see a cache cannot fail on it (R5). Planted fixtures prove each form is detected (R6) |
| **D8** | **W7-5: which code, which files, and the runner.** **Code:** `origin/main` at the moment of the run, its hash quoted. Today that is `544f3108` [git]. It is **not** an ancestor of HEAD and carries no migration after `0035` [git: `ls-tree`]. It runs from a scratch worktree with two **uncommitted** setup edits, never committed, and the worktree is removed afterwards. **(a)** The database name is added to `ALLOWED_TEST_DATABASE_NAMES`, which on main lists only `lemnaria_test` and `lemn-conf-v2-staging` [git: `origin/main:packages/persistence/src/test-database-url.ts:20-28`]. **(b)** `0036`–`0047` are copied byte-for-byte from W7's HEAD into main's `src/migrations/`. Main's shared live files call `runMigrations` in their setup [git: e.g. `origin/main:…/design-row-source.test.ts:8`, `count-csp-reports-for-tests.live.test.ts:8`]. Without the copies, each would meet main's "checkout is older than the database" refusal (`origin/main:migration-plan.ts:65-75`), so every file would go red for a reason unrelated to the expand. With them, the runner sees parity and applies nothing. The runner checks each applied file's checksum (`origin/main:migration-plan.ts:115-116`), so a copy that is not byte-exact is refused loudly. Main's store and statement code is untouched, and that code is the subject. **Files:** only those main's live-suite census classes `gate: "live test database"` with `lock: "shared"`, run **by name** and listed in the run's report. **Never run:** the 21 exclusive files, which drop columns, forget ledger rows and re-apply migrations, and would corrupt an M18 database [git: `origin/main:…/live-suite-census.test.ts`]; the application-role and application-database files; and the offline migration-file and text tests, which the copied files may turn red for setup reasons. **Verdict:** a red expected in advance is named by file and assertion **before** the run. Any other red falsifies §5.4 step 1 and returns to planning | (i) Main's whole non-exclusive partition. Rejected: it includes the offline migration tests, which the copies disturb. (ii) No copies, with the ledger refusal treated as an "expected" class of red. Rejected: every shared file calls the runner first, so the run could be all red and still read as passing. (iii) `lemn_conf_m18_test` as the database. Rejected as the default: W6b's live suites share it now (backlog 320 class), and its test-organization residue disturbs whole-table reads. It stays the coordinator's fallback, under a freeze, with organization-2 counts quoted before and after | The subject is pre-M18 **code** on an expand-only **schema**, which is production's state between §5.4 steps 1 and 2. Production's ledger will be at `0047` while main's code runs, and only the code's tolerance matters. The runner's refusal is a property of the checkout, not of the code [inf: falsified if main's application code calls the runner at runtime; it does not, since migrations are attended (ADR 0096)] |
| **D9** | **One fresh database serves the W7-3 drill, then W7-5** (Q4, owner-approved, add-only). Proposed name `lemn_conf_m18_drill`, inside `lemn-conf-v2-staging`. Steps: (1) migrate it from W7's HEAD (highest file `0047` [src]) with `pnpm migrate lemn_conf_m18_drill`. The ad-hoc label passes as the database's own unclaimed name, with no code change [src: `migration-target.ts:113-123`]. **Grants:** none of §5.4 step 1b's column grants are applied ("only step 1's migrations", parent :721). The drill restores as the owner credential, as the runbook requires, and W7-5 runs only owner-credential files (D8), so no grant is needed. If the coordinator adds main's privilege test to W7-5, the owner first applies **main's** pre-M18 grant set for the application role, taken from main's runbook, and nothing of 1b. (2) **Drill (W7-3):** export organization 2's designs read-only from `lemn_conf_m18_dev` through the production row source. That database is M-1's dev/e2e database and holds organization-2 rows; the count is asserted non-zero first. Restore with organization 2 named; verify. Then an adversarial arm: a copy of the file edited to say `organization_id` 3 is refused whole. **Stated deviation, as ADR 0013 stated its own (:35-40):** the export is produced locally from the code the cron runs, not downloaded from Blob. No per-organization Blob file exists before M18 deploys, so the download half (Path 2, steps 1–2) stays undrilled until the §11 close re-drill or the first production run. (3) **W7-5** runs against the same database, which now holds real-shaped organization-2 rows, as production will at step 1. The drilled counts must be unchanged afterwards | Two databases. Acceptable if the owner prefers; one is enough, and every database is add-only | The add-only rule (`environments-and-resources.md`). It also matches production at step 1 more closely than an empty database |

**Amendment to D1, 2026-12-14 (coordinator ruling after A1's review): prevention, not detection.** D1 as first written
sent the echo as the second statement and checked its reply once the batch had returned. The batch is one
`sql.transaction` call, so by then every later statement had already run and committed: a job's `delete` (the prune)
could not be stopped by a mismatch seen afterwards. The decorator therefore sends **two** statements behind `set_config`:
the **guard** second, which aborts the transaction in Postgres unless `current_setting('app.org_id', true)` is not
distinct from the job's organization (`NULL` and `''` included), and the **echo** third, whose reply is still checked as a
second layer for a driver that never ran the guard. No statement after the guard takes effect on a mismatch.
- The guard is `select (case when current_setting('app.org_id', true) is not distinct from $1::text then '1' else
  'context-mismatch' end)::int`. A failing integer cast (SQLSTATE `22P02`, message naming `context-mismatch`) is used, not
  `1/0`, so no other failure reads as a mismatch, and a `case` over `current_setting` (a stable function) cannot be
  folded by the planner into an error raised whatever the context is. The decorator maps that error to
  `JobContextMismatchError`; `jobFailureCauseOf` answers `"context-mismatch"`. The latch and "never repeated" are unchanged.
- C1.3 reads: the **second** statement is the guard and the **third** is the echo. Its **[N]** arm proves two things on
  Neon: a matching context passes (so the guard is not folded into an unconditional error), and a mismatched one raises and
  leaves no row from a write placed after the guard. A fake cannot show the second, so the unit and wire tests model the
  database and the live arm is the proof.
- The statement-count pins of the request path are unchanged: only job executors carry the two extra statements.


**Amendment to D9 and C5.3, 2026-12-14 (drill executed): the export source was `lemn_conf_m18_test`, not
`lemn_conf_m18_dev`.** The coordinator ran the drill on the owner's instruction from this branch at `eab4b35b`.
`lemn_conf_m18_dev` has never been migrated: `migrate:status` reported it "outside-the-ledger … ledger ABSENT (no
schema_migrations table); designs columns []", and the first export failed with 42P01. Organization 2's designs were
therefore exported read-only from `lemn_conf_m18_test` through `withm18.sh app` (the `app_m18` role, the production row
source, the job executor). What C5.3 proves is unchanged: the rows came through the code the cron runs, under
organization 2's context. That database is shared with other waves' live suites, so its organization-2 rows are test
rows, not M-1's dev data. **Result: passed.** N = 84 exported, all stamped organization 2; the migrate applied nothing
(47 already applied); `Restored 84 rows into organization 2, skipped 0.`; counts one row, organization 2 with 84, total
84; the file edited to say organization 3 and the mixed file (1 of 2 foreign) were each refused whole with exit status 1
and the counts unchanged. The drill database now holds those 84 rows, the baseline W7-5 (C6) must find unchanged.
**Consequence for A6's e2e plan:** the two CSP e2e specs were to run through `withm18.sh dev`, against a database with
no tables. That plan is reopened with the coordinator before the close.
## 5. The Phase boundary (W6b)

**Amendment to D8 and C6, 2026-12-14 (W7-5 executed; coordinator ruling): passed, with every red named.** The run used
`origin/main` at **`8df73a02`**, not D8's `544f3108`, because main had moved by then. It ran from a scratch worktree with
D8's two uncommitted edits: `lemn_conf_m18_drill` was added to `ALLOWED_TEST_DATABASE_NAMES`, and `0036` to `0047` were
copied in from W7's HEAD (`cmp` showed all 12 identical). Main's `migrate:status` read "test (lemn_conf_m18_drill) —
level", with ledger [1…47]. The files were the 39 that main's live-suite census classes `gate: "live test database"`,
`lock: "shared"`, run by name:
`neon-configuration-repository.test.ts`, `design-row-source.test.ts`, `price-dashboard-row-source.test.ts`, `backup-restore-round-trip.adversarial.test.ts`, `test-database-schema-status.test.ts`, `share-link-repository.test.ts`, `neon-contact-submission-store.test.ts`, `sent-kitchen-view-repository.live.test.ts`, `delete-csp-reports-for-tests.live.test.ts`, `count-csp-reports-for-tests.live.test.ts`, `neon-rate-limit-store.test.ts`, `qa-8e-rate-limit-live.adversarial.test.ts`, `qa-8i-contact-submission-live.adversarial.test.ts`, `qa-l3-s1-staff-tables.adversarial.test.ts`, `qa-l3-s3-statements-on-postgres.adversarial.test.ts`, `qa-l3-s3-contract-parity.adversarial.test.ts`, `qa-m12-w6d-sent-lines-on-postgres.adversarial.test.ts`, `qa-m10-s4-seen-and-digest-on-postgres.adversarial.test.ts`, `qa-m10-k3-seen-at.live.adversarial.test.ts`, `neon-configuration-repository.editable.live.test.ts`, `neon-staff-audit-store.live.test.ts`, `neon-account-store.fill-profile.live.test.ts`, `qa-w2a-fill-profile-concurrency.adversarial.test.ts`, `neon-design-thumbnail-store.live.test.ts`, `neon-preset-order.live.test.ts`, `neon-preset-order.adversarial.live.test.ts`, `neon-account-kitchen-store.thumbnail-delete.live.test.ts`, `qa-m11-w4a-design-thumbnails.live.adversarial.test.ts`, `neon-account-kitchen-store.notes.live.test.ts`, `neon-staff-kitchen-actions-store.live.test.ts`, `qa-l3-s5-actions-sweep.adversarial.test.ts`, `retried-writes-leave-no-trace.test.ts`, `qa-ce-s4-retry.adversarial.test.ts`, `delete-rate-limit-counters-for-tests.live.test.ts`, `neon-rate-limit-totals.live.test.ts`, `delete-contact-submissions-for-tests.live.test.ts`, `count-contact-submissions-for-tests.live.test.ts`, `find-write-token-hashes-for-tests.live.test.ts`, `staff-fixtures-for-tests.live.test.ts`.
No exclusive, application-role or application-database file ran. Result: **"Test Files 4 failed | 35 passed (39) / Tests 60
failed | 1087 passed | 1 skipped (1148)"**. The skip is "targets a database that is not the application's own", which
needs `DATABASE_URL`, unset in drill mode. The per-organization counts of all 30 tables carrying `organization_id` were
byte-identical before and after (`designs` organization 2 = 84, the drill's baseline). An earlier attempt is void: an
unbuilt workspace package failed 33 files at import, before any of them reached its store. The reds were not named
before the run. The coordinator ruled them as follows, so C6 records a pass and does not return to planning. The
question C6 answers is whether pre-M18 production code works against the expand schema, and no red shows production
code refusing it:
- **A, test fidelity (18 tests).** These tests compare exact column sets or whole rows: `price-dashboard-row-source.test.ts`
  "the export of … carries every deployed column" ×4, `qa-8e-rate-limit-live.adversarial.test.ts` "has exactly the four
  columns of a counter" ×1, and `qa-8i-contact-submission-live.adversarial.test.ts` ×13 (whole-row `to_jsonb` equality and
  the owner's column lists). A pure expand adds a column, and these tests reject it. **The one production fact:** main's
  price-dashboard export omits `organization_id` during the expand window. That is acceptable, because every row is
  organization 2 and the restore reads a file without the field as organization 2 (D4, D5). It is recorded in the
  table-migration runbook's notes for §5.4 step 1.
- **B, UNVERIFIED, not passed (7 tests).** `price-dashboard-row-source.test.ts`'s paging walks "… with 5 rows above the
  bound and page size 2/5/6" ×6 (versions and log), and "returns every bigint as the decimal text of its digits". They
  depend on rows in `price_book_versions` and `catalogue_availability_changes`, which the fresh database lacks, so C6
  did not exercise them.
- **C, test-only (33 tests).** In `qa-l3-s1-staff-tables.adversarial.test.ts`, the sweep inserts through
  `insert … select * from jsonb_populate_record(…)`. That sends an explicit NULL for `organization_id`, which is
  `not null default 2`. The probe catches only `check_violation`, so the transaction aborts, and every later test of
  the file reads 25P02. The coordinator confirmed on `origin/main`: `jsonb_populate_record` appears only in that test,
  and main's `packages/*/src` and `apps/web/src` contain no `select * from` and no `insert … select *`.
The scratch worktree is kept until W7 closes, then removed.

**W6b-owned, Phase A must not edit** [W6b: plan §2, §8.1; branch diff]:
- The preset and translation stores and statements, `preset-row-source.ts`, and `scoped-failure-facts.ts`.
- `backup-presets.ts` and its cron route.
- `preset-repository-instance.ts` and `staff-preset-store-instance.ts`.
- `organization/per-organization.ts`.
- `repository.ts`.
- `app/api/presets/**`, `app/api/designs/[id]/route.ts` and `app/api/designs/[id]/preset/route.ts`.
- `preset/preset-update-*.ts`.
- `staff/staff-preset*.ts` and `staff/staff-kitchen-preset.ts`.
- `translations/*` (`translation-stores.ts`, `effective-messages.ts`, `translation-created-rows.ts`,
  `translation-handlers.ts`).
- S7's chains: `i18n/request.ts`, `contact/contact-production-ports.ts`, `mail/staff-change-digest.ts` and its job's
  call (so `run-staff-change-digest.ts` and the digest route), `account/queue-account-mail.ts`,
  `price-dashboard/romanian-cabinet-names.ts`, and *"their callers as merged"*. That covers `contact/submit-contact.ts`,
  `contact/deliver-notice.ts`, `mail/account-mail-messages.ts` and `price-dashboard/accessory-source.ts` [src:
  `rtk proxy grep` for the loader functions].

The shared files are the coordinator's at merge: `index.ts`, the census tests, the privilege test and the grants
runbook. W6b does **not** edit `design-db-restore.md` [git: W6b's docs diff].

So the following are **Phase B**:
- `account-log` (its callers include S4b's and S7's files);
- `contact-log` and `sent-kitchen-link` (their callers are in S7's chain);
- `reportDesignFailure`, `reportDesignRefusal` and the preset lines of `design-failure-log` (their callers include
  W6b's routes);
- every digest and presets change.

**Phase A touches only:**
- `packages/persistence/src/job-scoped-executor.ts` (new), plus an `index.ts` append, which is shared and declared;
- `backup-designs.ts`, `backup-price-dashboard.ts` and `price-dashboard-row-statements.ts` (W6a's, merged);
- `app/api/cron/prune-rate-limits/route.ts` and `proxy.ts`;
- the log modules of slices A5 to A7 and their callers;
- `docs/runbooks/design-db-restore.md` (the designs and price-dashboard sections only);
- test files.

**Risk:** `active-price-book.ts`, a price-book-log caller, may sit in S7's *"callers as merged"* [inf]. The edit there
is one line. If W6b edits that file, that line moves to B.

## 6. Acceptance criteria

Each criterion holds in the fake and, where marked **[N]**, on `lemn_conf_m18_test` through the coordinator's live
wrapper. Test organizations have ids ≥ 3. A directory in a test lists only that test's organizations, in a fixed order.

**C1 Jobs (W7-1, W7-2)**
- **C1.1** For each of the five jobs: with organizations A and B listed, A's injected failure (store, row source, export
  or echo) leaves B done, makes the run answer failure (route `503`), and names A by id in the body and on its line.
  Listing none, or a listing that throws, answers failure. **Must not:** any `ok`, `pruned` or `done` after a failure.
- **C1.2** For each job, a recording executor shows every tenant statement sent through an executor whose organization
  is a listed one, with the statement naming `organization_id`. No statement is sent with no executor (a raw opener
  fails the existing census).
- **C1.3 (echo)** For every transaction a job sends, the second statement is the echo and the job proceeds only if the
  echo returns its organization. A driver whose echo answers `NULL`, B's id, an empty set or two rows makes that
  organization fail and sends none of its later statements. A mismatch is **not repeated**: it is not a transient
  failure under `repeat-policy.ts`. The job's line and result name it by a stable code (for example `context-mismatch`),
  not the generic `database` that the executor's `failureFrom` would make of it. **[N]** On Neon the echo returns the organization for two
  interleaved organizations. A sabotage that drops the `set_config` from the driver turns the job red (R6).
- **C1.4 (counts, D2) [N for designs, prune; presets in B]** The owner count is asserted non-zero before any comparison.
  Each job's per-organization (per-table for price-dashboard) count equals the owner count. A row source sabotaged to
  skip one page or one table turns the test red. Moving a planted row from A to B changes both counts and stays green.
- **C1.5** No request-path getter instance is used by a job (jobs build over `openJobScopedExecutor`). The request path
  still uses `openScopedExecutor`, and its context-statement counts are unchanged (the existing pins stay green,
  unedited).

**C2 Cron exemption (D6)**
- Under `TRUSTED_HOST_SOURCE=host`, with an unmapped host and no fallback, `GET` on each of the five `/api/cron/<name>`
  answers `401` without the secret and reaches the route. The directory is never asked (the spy count is 0). The
  inbound `x-lemnaria-organization*` headers are still stripped and the security headers are still set.
- **Must not:** exempt `/api/cronx`, `/api/cron-x`, `/api/crons/x`, `/ro/api/cron/x`, `/API/cron/x` or
  `/api/%63ron/x`. Each still answers the unmapped host's `404`. `/api/designs` on the same host answers `404`.
- No new `vercel.json` key and no `@vercel/*` import (M-7).

**C3 Log lines (D3)**
- **C3.1** A census test lists every module under `apps/web/src` (`lib/server`, `app/**/route.ts`, pages and
  `proxy.ts`) that calls `console.*`. Each is classified **carries the organization**, with its test named, or
  **allowlisted**, with a reason, or (Phase A only) **owed to Phase B**. An unclassified module is red. A planted
  fixture module proves the census sees it (R6). Client modules (`"use client"` or outside server paths) are listed as
  out of scope by rule, not by name.
- **C3.2** For each converted module: a line written for A carries `organizationId: A`. A line from the resolver-failure
  path carries `"unresolved"` and nothing else does. A call naming neither does not compile; QA proves this with a
  `@ts-expect-error` fixture.
  **Amendment to C3.2, 2026-12-14 (after adversarial QA).** "Nothing else" is narrower than it reads. A job's
  **run-level** line also carries `"unresolved"`: a line that belongs to no single organization, such as a listing of
  organizations that failed or the designs backup's rotation of pre-M18 flat files. Those files are organization 2's by D5,
  but the run that rotates them writes for no organization, and a literal 2 is what `qa-m18-w7-no-default-organization`
  forbids. Every job writes its run-level lines this way, so the five crons agree. `qa-m18-w7-line-writer-types` pins by
  name the lines that still carry no organization.
- **C3.3** For each "once" line: A's line does not suppress B's first line of the same kind; A's second line is still
  suppressed.
- **C3.4** No line gains a value it did not carry before except `organizationId`. A key, token, e-mail or error message
  is never added.
  **Amendment to C3.4, 2026-12-14 (coordinator ruling on the DATABASE_URL fix).** The crons' organization-listing
  failure lines also gain `directoryFailure` (a closed kind) and, only for `misconfigured`, `variable: "DATABASE_URL"`. Both
  are fixed text from `directory-failure-fields.ts`. Never a value, a message or a cause.
- **C3.5 (close, B)** The census has no *owed* entry left.

**C4 Cache census (W7-4, D7)**
- **C4.1** The census flags every form in D7 on planted fixtures (`let`, `new Map`, `new WeakSet`, a factory call, a
  `globalThis` read) and names nothing for a fixture of pure constants.
- **C4.2** Every flagged binding in scope is classified. Each *keyed* entry's named test exists and contains a case
  where B's entry never answers A's read (the census checks the file and title; QA reads the body). Each *allowlisted*
  entry carries a reason. Each stale entry is red.
- **C4.3 (close, B)** No *owed* entry remains; `rowsByBookVersionId` (R3.3) is keyed per organization or allowlisted
  with the bound W6b D4 (d) states.

**C5 Restore and drill (W7-3, D4, D9)**
- **C5.1** The runbook's designs restore names `organization_id` in its insert, takes the organization as an argument,
  and refuses a whole file with any foreign row. The pinned copies of the statement are updated in the same slice
  (`backup-restore-round-trip.adversarial.test.ts:95-122`, `design-row-source.statements.test.ts`). **[N]** The round
  trip restores A's file only as A, and a B-stamped row in A's file refuses the file.
- **C5.2** Price-dashboard records carry `organization_id` (D4). The runbook's price-dashboard prefix is
  `backups/organizations/<id>/price-dashboard/`. The D5 legacy table and the owner's removal lines are present.
- **C5.3 (owner-run, quoted; with D9's stated deviation: the export is local, not from Blob)** In `lemn_conf_m18_drill`,
  after the restore: organization 2's `designs` count equals the
  source's non-zero count (read under organization 2's context); every other organization's count is 0; the edited file
  naming 3 is refused, with 0 rows written.
- **C5.4 (B)** The same for presets (R1.1, R1.2).
  **Amendment to C5.4, 2026-12-14 (coordinator ruling).** The source is `lemn_conf_m18_dev`, not `lemn_conf_m18_test`:
  rows planted in the shared test database collide with other lanes' preset live files. Dev was migrated to `0047` by
  the supported adoption path ("applied 0001 … 0047 against lemn_conf_m18_dev (0 already applied)"), and organization 2
  was seeded with **3 published presets** through the production `NeonPresetRepository.record`. The drill runs with
  published presets only, and no hand update is made on dev. **The hidden-status round trip is covered by
  `packages/persistence/tests/qa-m18-w7-presets-restore-round-trip.live.test.ts`**, not by the drill. P2 exports as dev's
  application role. That needs the `app_m18` privilege set mirrored onto dev, which the coordinator does with the owner's
  approval. No agent applies a grant.
  **C5.4 passed (2026-12-14, run by the coordinator at `d0c8af6e`).**
  - Dev's application-role grants were mirrored from `lemn_conf_m18_test` with the owner's approval: "source 198, target
    198, missing 0, extra 0".
  - P2: "Exported 3 presets of organization 2."
  - P4 and P5 refused the whole file: "3 of 3 rows do not belong to organization 2 (lines 1, 2, 3)" and "1 of 2 rows do
    not belong to organization 2 (lines 2)". The total stayed 0 after each.
  - P6: "Restored 3 rows into organization 2, restored unplaced 0, already present 0, skipped 0."
  - P7: organization 2 = 3, total 3. The re-run gave "already present 3", with counts unchanged.
  - P8: "no script left in the tree".

**C6 W7-5 (D8)**
- From `origin/main` at a quoted hash, with only D8's two setup edits, main's shared-lock live files run by name
  against the expand-only database. Before the run, the coordinator records the file list and the ledger read (highest
  `0047`, checksums equal to W7's files).
- Every file is green, except reds named in advance by file and assertion, each with its reason. Any other red
  falsifies §5.4 step 1.
- **The run is a measurement only if** each file reached its store code: QA checks each file's quoted test count is
  non-zero and none is "skipped".
- No exclusive file, application-role file or application-database file runs.
- Organization-2 row counts per tenant table, and the drill's counts, are equal before and after.

## 7. Slices

*Reading* lists what each agent reads (`WORKFLOW.md`, *Scope discipline*). Every slice reads this plan's §2 to §6.

| Slice | Phase | Items (at most 5) | Production files | Tests | Reading |
| --- | --- | --- | --- | --- | --- |
| **A1 Job executor and echo** | A | (1) `openJobScopedExecutor` and the decorator (D1); (2) designs backup wired to it, and its stage line carries the organization; (3) price-dashboard backup wired to it, with `rowCountByTable` and the stage lines carrying the organization; (4) the prune route's `storeOf` over it; (5) the mismatch arms (C1.3) | `job-scoped-executor.ts` (new), `index.ts` (append, shared), `backup-designs.ts`, `backup-price-dashboard.ts`, `api/cron/prune-rate-limits/route.ts` | persistence: decorator unit tests; **[N]** echo. Web: per-job mismatch, failure isolation, C1.5 | D1, D2, D3; parent §5.3 *Jobs*, §7 W7, *The expand window*; ADR 0197 d7, d11; ADR 0012 (with the 2026-12-13 amendment); ADR 0149 (the prune); `scoped-executor.ts`, `repeat-policy.ts`, `backup-designs.ts:420-520,600-669`, `backup-price-dashboard.ts:160-300,460-630`, `prune-rate-limits.ts`, `rate-limit-store-instance.ts`, `tests/support/recording-scoped-executor.ts`, `tests/support/test-organizations.ts` |
| **A2 Job arms** | A | (1) C1.2 statement lists for designs, price-dashboard and prune; (2) C1.4 **[N]** designs; (3) C1.4 **[N]** prune; (4) C1.4 fakes for price-dashboard, per table; (5) C1.1 sweep over the three jobs | none expected (tests only; a defect found goes back to A1's implementer) | web and persistence, new files named `qa-m18-w7-*` | D2; parent §7 W7-1, W7-2, §8 W7; ADR 0151; `design-row-source.test.ts:80-260` (the live pattern); `prune-every-organization.test.ts`; `backup-every-organization.test.ts`; `backup-price-dashboard-per-manufacturer.test.ts`; live-suite census rules (`live-suite-census.test.ts`, the coordinator's file: new entries appended) |
| **A3 Cron exemption** | A | (1) D6 in `proxy.ts`; (2) C2's positive arm for all five routes; (3) C2's must-not paths; (4) the header strip and security headers kept; (5) no directory call | `proxy.ts` | `proxy` tests, plus a new `qa-m18-w7-cron-host-exemption` file | D6; parent §2 (amendment 2026-12-12), §5.3; backlog 388; ADR 0155; ADR 0009 §4 (`CRON_SECRET`); `proxy.ts:100-240`; `cron-auth.ts`; `organization/organization-of-request.ts`; `tests/e2e/unmatched-addresses.e2e.spec.ts` (read only) |
| **A4 Cache census scaffold** | A | (1) the D7 scanner (test support); (2) the census with every merged binding classified; (3) planted fixtures (C4.1); (4) the missing two-organization tests for *keyed* entries that have none; (5) W6b's bindings as *owed* | none | `apps/web/tests/lib/server/module-state-census.test.ts` (new), support scanner, fixtures | D7; parent M-5, M-6, §5.3 *Caches (I4)*; W6a plan §5.6 (allowlist candidates); W6b plan D4, D5; `engineering-conventions.md`, *Three guards that look thorough and cannot fail*; `tests/support/source-import-closure.ts` (the AST pattern); `rate-limit/policy-figure-read-census.test.ts` |
| **A5 Log rule and first modules** | A | (1) the C3.1 census, with every module classified and Phase B's owed; (2) `UNRESOLVED_ORGANIZATION` and the line type (D3); (3) `price-book-log` and its 2 callers; (4) `new-kitchen-defaults` line; (5) `price-notice` line | new constant module (proposed `organization/log-organization.ts`), `price-book-log.ts`, `active-price-book.ts`, `price-dashboard/admitted-failure.ts`, `price-dashboard/new-kitchen-defaults.ts`, `price-notice.ts`. **Excess, declared: 1; mini-review** | log census (new); each module's line tests | D3; review I4 (`research/2026-12-platform/review-2026-12-11-adr-0197-0198-m18.md:70-75`); parent M-5; ADR 0146 (no driver text in lines); the six files |
| **A6 Log: CSP, sent reference, backups** | A | (1) `csp-report-log` and its 2 callers; (2) `sent-reference-log` and `sent-reference.ts`; (3) C3.3 for their once-sets; (4) C3.4; (5) census entries flipped | `csp/csp-report-log.ts`, `app/api/csp-reports/route.ts`, `csp/judge-csp-report.ts`, `contact/sent-reference-log.ts`, `contact/sent-reference.ts` | their line tests | D3; ADR 0162 (CSP ring), 0197 d13; the five files |
| **A7 Log: design limit lines** | A | (1) `reportMintLimit`, `reportShareWriteLimit`, `reportSaveLimit`, `reportPresetSaveLimit`, `reportReadLimitOnce`; (2) `reportUnreadableDesign`, `reportRejectedBody`; (3) `reportE2ePolicyInUse` allowlisted (process-level); (4) C3.3 for `announcedReadLines` and the policy sets; (5) census entries | `design-failure-log.ts`, `api/designs/route.ts`, `design-errors.ts`, `rate-limit/judge-share-write.ts`, `judge-save-request.ts`, `judge-preset-creation.ts`, `judge-read-request.ts`. **Excess, declared: 2; mini-review** | their line tests | D3; ADR 0156, 0187 (limits); `design-failure-log.ts:130-300,371-420`; the six callers |
| **A8 Runbook and price-dashboard rows** | A | (1) designs restore per D4 and C5.1; (2) price-dashboard records carry `organization_id`; (3) runbook prefix fix (O10) and the D5 legacy table; (4) the drill script and steps for C5.3 (written, not run); (5) the pinned-statement tests updated | `price-dashboard-row-statements.ts`, `backup-price-dashboard.ts` (record shape, if the record is built there), `docs/runbooks/design-db-restore.md` | `backup-restore-round-trip.adversarial.test.ts`, `design-row-source.statements.test.ts`, the price-dashboard row-source statement and export tests | D4, D5, D9; ADR 0012 (with its amendment), 0013; `design-db-restore.md:114-440`; `price-dashboard-row-statements.ts`; `migration-target.ts:85-123`; `environments-and-resources.md` |
| **B1 Presets and digest jobs** | B | (1) the presets backup over the job executor; (2) the digest's `openStore` over it; (3) C1.2 and C1.3 for both; (4) C1.4 **[N]** presets; (5) C1.4 digest on the fakes | `backup-presets.ts`, `api/cron/staff-change-digest/route.ts` (or `kitchen-change-store-instance.ts`, whichever builds the job's store) | as A1 and A2 | as A1 and A2, plus W6b plan D8; W5 plan S9 (`:231`); parent *The expand window* (digest) |
| **B2 R1.1 and R1.2** | B | (1) preset rows carry `organization_id`; (2) the presets runbook section's prefix, organization-named restore and refusal; (3) the pinned preset statement tests; (4) the drill steps for presets; (5) the legacy line (D5) | `preset-row-source.ts`, runbook | `preset-row-source.statements.test.ts`, the presets round-trip tests | D4, D5; W6b D8; `design-db-restore.md` *Restoring the `presets` table* |
| **B3 Census close** | B | (1) W6b's bindings classified (`effective-messages` loader, `translation-created-rows`, `translation-stores`, the preset instances, `perOrganization`); (2) R3.3; (3) the missing two-organization tests; (4) no *owed* entry left; (5) re-run C4 | none expected | census, cache tests | D7; W6b plan D4 (a)–(d), D5 |
| **B4a, B4b Account lines** (declared excess: call sites; mini-review each) | B | `reportAccountEvent` and `reportUnreadableDesigns` take the organization. B4a: `account/*` callers. B4b: `staff/*`, `price-dashboard/*`, `preset/*`, `translations/*`, `rate-limit/*`, routes. The resolver-failure report (`route-organization.ts`) writes `"unresolved"` | `account-log.ts` plus 47 caller files (about 24 per slice) | account-log tests; census | D3; ADR 0172 d5 (what a line may hold); the callers |
| **B5a, B5b Contact and the remaining design lines** (declared excess; mini-review each) | B | B5a: `contact-log` (7 callers) and `sent-kitchen-link`. B5b: `reportDesignFailure`, `reportDesignRefusal`, the preset read and list lines, and their callers. Then the census has no *owed* left (C3.5) | `contact-log.ts`, `sent-kitchen-link.ts` and callers; `design-failure-log.ts` and callers | line tests; census | D3; ADR 0153, 0173 (contact); the callers |
| **B6 Close** | B | owner drill for presets (C5.4); ADR amendments (§10); STATUS (scribe) | none | — | §8, §10 |

**Order.** A1 → A2 (A2 tests A1's wiring) → A8 (A8 and A1 both edit `backup-price-dashboard.ts`). A3, A4 and A5 run in
any order beside them, in separate worktrees, one writer per worktree. A6 and A7 follow A5, because they use its constant and census. Then the owner drill (C5.3) and
W7-5 (C6). B1 to B5 follow W6b's merge; B4 and B5 can run in parallel worktrees.

**QA reading (every slice).**
- This plan §2, §4, §6 and §9.
- Parent §2 *Must not happen*, §5.3, §7 W7 and §8 W7.
- ADR 0197 d6, d7, d11, d12; ADR 0151; ADR 0006.
- `engineering-conventions.md`, *Coverage an adversarial pass owes* and *Three guards that look thorough and cannot
  fail*.
- The slice's files.

**Logic reviewer.** This plan §3, §4, §6; parent §5.3, §7 W7; ADR 0197 d11; ADR 0012 (amendment), 0013; the diff.

**Clean-code reviewer.** `engineering-conventions.md`; D1, D3, D7; the diff.

**Security reviewer, added for A1, A3, A8, B2 and the log slices' C3.4.**
- D1, D3, D4, D6.
- ADR 0197 d6, d7.
- ADR 0155.
- ADR 0146.
- ADR 0019.
- Backlog 388.
- Parent §7 W3 rulings.
- `proxy.ts` and `cron-auth.ts`.
- The runbook's restore script, which runs as the owner credential.

## 8. Approvals needed (nothing below is done by an agent)

1. **Owner: provision `lemn_conf_m18_drill` in `lemn-conf-v2-staging`** (D9). It is add-only; the owner creates it, and
   it is never dropped by an agent. No grants are applied to it, and none of step 1b's (D9). The owner runs the drill, and its output is quoted: the migrate, the export, the
   restore, the counts and the refused file. The owner keeps or removes it.
2. **Coordinator: go-ahead for W7-5** (D8).
   - Run it from a scratch worktree at `origin/main` (hash quoted), after `pnpm install` in that worktree.
   - Make the two uncommitted setup edits: the allowlist line, and the byte-exact copies of `0036`–`0047`. Commit
     neither, and remove the worktree afterwards.
   - Point the live wrapper at `lemn_conf_m18_drill`.
   - Run only the named shared-lock live files.
   - The alternative database is `lemn_conf_m18_test`, under a freeze of every M18 live suite, with organization-2
     counts quoted before and after.
3. **Coordinator: the tier for B4 and B5** (§10).
4. **Coordinator: the shared files.** A1 appends to `index.ts`; A2, A4 and A5 append entries to
   `live-suite-census.test.ts` where they add live files.

## 9. QA

### 9.1 Adversarial cases

- **A job silently reading fewer rows than exist.**
  - A row source that skips its last page or one of the six tables.
  - An echo that answers `NULL`.
  - A store built over the request-path executor (no echo).
  - An owner count read under no context, which equals 0, so the comparison must assert non-zero first.
  - A test directory that lists organization 2.
- **A prune that removes fewer rows** because a repeat lost a reply. `removedAtLeast` must not be read as exact on a
  repeated run.
- **Ordering.** For a property over a random order of 2 to 4 test organizations, with one random failure injected
  (fast-check, seeded): every non-failed organization is done, the failed one is named, and the run answers failure.
- **Cron exemption.** The path variants in C2; a request that sets `x-lemnaria-organization` on a cron path; a cron path
  under `TRUSTED_HOST_SOURCE=bogus`, which must still answer `503` misconfigured, because only the host check is
  skipped.
- **Log lines.**
  - A once-set keyed without the organization (C3.3).
  - `"unresolved"` reachable from a path that had resolved.
  - A cast that slips the requirement.
  - A line that now carries the error message.
- **Census.**
  - A cache inside a factory.
  - A `globalThis` map.
  - A `WeakMap` keyed by a request object that holds tenant rows.
  - An allowlist entry whose reason is false (read the module).
- **Restore.**
  - A file mixing A and B rows.
  - A row with `organization_id` `"2 "` or `"02"`.
  - A legacy row (no field) restored as 3.
  - An empty file.

### 9.2 Two-organization Neon arms deferred, each named so QA reports it as deferred, not dropped

| Arm | Deferred to | Reason |
| --- | --- | --- |
| `staff-change-digest`: W7-1 and W7-2 with two test manufacturers on Neon | W8a item (5) after `0052`; again at the W8b dry run | One `day_key` per run, so the second manufacturer's claim fails on the still-global key until `0052` (parent :713-717; §7 *The expand window*) [doc] |
| `backup-price-dashboard`: W7-1 and W7-2 on Neon | W8a after `0049`; again at the W8b dry run | No test organization can hold the singletons before `0049`, and the job throws on any count but one (parent :714-716; W6a plan :328-330, :605) [doc] |
| Every job's W7-2 "after `0054`" arm (parent :711) | The W8b dry run | Policies do not exist until `0054` [doc] |
| The restore drill with policies and no default | M18 close (§11), owner | `0054` and `0055` are not written in W7 [doc: parent :821-823] |
| The two runbook restore scripts setting `app.org_id` (logic review N4) | The drill with policies and no default (above) | Both scripts send each statement as its own transaction through the tagged `sql`. After `0054`, with FORCE, they need `set_config('app.org_id', …, true)` inside a `sql.transaction` with the insert [src: `design-db-restore.md`] |

QA lists the first four in its report, by name. The fifth was added after review.

## 10. Review tier and ADR amendments

**Tier: Full** (parent §6) for A1 to A8, B1 to B3 and B6: logic and clean-code review in parallel. **A security
reviewer is warranted** for:
- A3, because the proxy's host check gates every route;
- A1, because a job context check is a backstop that must fail closed;
- A8 and B2, because the restore script runs as the owner credential, and the export layout now holds
  `organization_id`;
- C3.4, because log lines must not gain secrets.

**Recommended, for the coordinator to rule:** B4 and B5 are call-site threading against the rule A5 settles. Give them
adversarial QA and **one** combined reviewer (Light), recorded as a choice, with a mini-review per declared excess.

**ADR amendments owed at W7's close (scribe):**
- **0012, dated amendment.** The restore procedure for the per-organization layout (D4). Every export row carries the
  organization. The price-dashboard and presets legacy files (D5). The drill result. The per-table count for
  price-dashboard (D2).
- **0013, dated note.** The drill was re-run on `lemn_conf_m18_drill`: what was restored, what was refused, and what it
  broke.
- **0197, dated note.** D1 (the job executor and the echo); D3 (the log rule); D6 (the cron exemption, closing parent
  :68-69); D7 (what M-6 counts as a cache).
- **0009, dated note.** Cron paths are exempt from the host check; `CRON_SECRET` remains their only gate.
- **0172, dated note on d5.** An account line may also carry `organizationId`, or `"unresolved"` (B4).
- **Backlog 388, note.** The cron half is closed; the O17 pointer is carried.
- **Backlog 300, note.** The prefix and the `organization_id` field are corrected; the recipe is still owed.

## 11. Risks

| Risk | Mitigation |
| --- | --- |
| W7 is on W8a's critical path, and item 3 is most of W7 (about 9 of 15 slices) | Q5: let W8a start once A1 to A4, A8, C5.3 and C6 are green, with B4 and B5 running beside W8a. They share no files [inf: W8a touches migrations and statements] |
| The decorator's "context statement is first" coupling breaks silently if the executor changes | The decorator's unit test pins the order, and W3-1's test pins the executor's side |
| A Phase A edit collides with W6b's S7 (`active-price-book.ts`) | A one-line edit; if W6b touches it, the line moves to B (§5) |
| W7-5 reds caused by residue or contention are read as intolerance | A fresh database (D9); the expected-red class is named in advance (D8) |
| The export format change breaks a restore of an older per-organization file | D4 accepts a missing field only as organization 2; C5.1 covers a pre-change file |
| The census's call-expression rule produces many allowlist entries | Measure the count in A4 and quote it; the pure list stays short and each entry carries a reason |
| Main moves again before the merge | Re-run C6 at merge time if `origin/main` changed `packages/persistence` or any store's statements (§5.4 merge coordination) |

## 12. Verification method

The implementer runs each command for the files it changed; QA runs the same; the coordinator re-runs before accepting.
Outputs are quoted, with `rtk proxy` used when an output is cited.

- **Offline web, per file:** `cd apps/web && TEST_DATABASE_URL= DATABASE_URL= MIGRATION_DATABASE_URL= rtk proxy pnpm
  exec vitest run <files>`.
- **Persistence, per file (non-live):** `cd packages/persistence && rtk proxy pnpm exec vitest run <files>`. **Never**
  the whole persistence suite, and never live `migrate.test.ts` (coordinator only).
- **Live [N] files:** only through the coordinator's wrapper, against `lemn_conf_m18_test`, one file at a time.
- **Types:** `rtk proxy pnpm --filter @lemnaria/web typecheck` and `rtk proxy pnpm --filter @lemnaria/persistence exec
  tsc --noEmit`. These are the C3.2 proof.
- **Lint and format:** `eslint` on touched files; `rtk proxy pnpm format:check` whole-tree, last. Prettier ignores
  `docs/`, so the runbook is reviewed by reading it (R5).
- **R6:** each census and each echo arm is sabotaged in both directions, and the two results are quoted.
- **Owner and coordinator runs:** C5.3 and C6, quoted by the person who ran them.
- **The full `pnpm ci:local`:** at M18's end (the 2026-12-11 narrowing), not at W7.

## 13. Open questions

| # | For | Question | Recommendation |
| --- | --- | --- | --- |
| Q1 | Owner, coordinator | Item 3 covers about 170 call sites in about 70 files, most of them `account-log`. Keep the full rule in M18 (parent §6 says "every"), or move `account-log` to a P2 backlog item due before gate G2? | **Keep the full rule**. The lines are mechanical once A5 settles the rule, and auth events are what a breach review reads first. Accept the B4/B5 tier in §10 |
| Q2 | Coordinator | The echo as a job-only driver decorator (D1), or as an option in `scoped-executor.ts`? | The decorator, which edits no platform file |
| Q3 | Coordinator | W7-2's *"fails its own run"*: is it read as "the job's test goes red", with the echo and the walk checks as the run-time guard (D2)? | Yes. The job cannot read as owner |
| Q4 | Owner | Approve `lemn_conf_m18_drill` (D9), used first for the drill and then for W7-5? | Yes, one database |
| Q5 | Coordinator | May W8a start before W7's Phase B log slices close? | Yes, once A1 to A4, A8, C5.3 and C6 are green (§11) |
| Q6 | Owner | D5: the owner removes the legacy `backups/presets/` and `backups/price-dashboard/` by hand, once 14 days have passed since the merge? | Yes, matching W6b D8 |
