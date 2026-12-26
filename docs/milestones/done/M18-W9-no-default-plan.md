# M18 W9 — No default, and the proof that row security isolates alone (wave plan)

> **Closed 2026-12-24, archived. Do not read this to act.** M18 is merged (PR #28, `71a37d0e`) and live on preview and
> production. Live knowledge: ADR 0197 and [`STATUS.md`](../../STATUS.md).

> **Planned 2026-12-16, nothing verified built.** Wave plan for M18 wave W9 (`docs/WORKFLOW.md` step 1). Parent:
> [`M18-multi-tenant-foundation.md`](M18-multi-tenant-foundation.md) §5.1 row `0055`, §5.4, §6 W9 row, §7 W8-5 and
> W9-1 to W9-6, §8 *W8a–W9*, and its 2026-12-15 amendments. Predecessor: [`M18-W8b-rls-and-deploy-plan.md`](M18-W8b-rls-and-deploy-plan.md)
> (§3.1, §3.2, D1–D18 and amendments, §7, §10 *"The reapply arm…"*). Hand-off: [`M18-W8a-contract-plan.md`](M18-W8a-contract-plan.md)
> R1.10. Governing records: ADR 0197 d2, d12; ADR 0042 d4 and its two 2026-12-15 notes; ADR 0096 d5 and its 2026-12-15
> note; ADR 0006; ADR 0151; ADR 0128.
>
> Branch `claude/m18-w9-no-default-55ed25`, cut from `m18-multi-tenant-foundation` at `85ff34b3` (W8b is merged there:
> `ad485a1d`), plus `3a1b8347` (W9-0: `lemn_conf_m18_w8a` back on the test allowlist, **revert at W9's merge**).
> **Tier: Full + security reviewer.** The parent wins where this file disagrees; a disagreement found while working
> goes back to the architect. §12 lists where this plan departs from a coordinator ruling or the parent.

**Evidence tiers.** **[src]** read by the architect in this worktree on 2026-12-16, with file and line. **[doc]**
quoted from a named record. **[pg-live]** measured by the coordinator on `lemn_conf_m18_w8a` on 2026-12-16 (owner
`staging-boss`, `rolbypassrls` true, ledger 54) and relayed; not re-run by the architect. **[scan]** the coordinator's
regex scan of tracked `.ts`/`.mts`, relayed (blind to `insert into ${table}`; misreads `insert into t as alias (`).
**[inf]** the architect's reasoning, with what would falsify it.

## 1. Goal

Drop the column default `2` from `organization_id` on all 27 tenant tables (`0055`, attended), so a statement that
does not name its organization fails instead of landing in Lemnaria. Then prove the backstop alone: row security
isolates random organizations under raw unscoped SQL as the application role (W9-1); a catalogue check in CI catches
a table left unforced or a default left behind (W9-3); a static check refuses a later migration that would open a hole
(W9-4); the web treats a foreign session, share token and staff session as absent on another host (W9-5); and no
cleanup deletes a non-test organization's rows (W9-6). **No failure of any test may strand a shared migration ledger.**

## 2. Scope

**In.** `0055` and its text test; the attended list and every list-pinning test; the fixture fallout (every test
insert that relied on default 2 names its organization); the four reapply sites (§3.4); W9-1 to W9-6; the after-`0055`
break-glass drill (W8-5's repetition); the two M18 runbooks' `0055` lines.

**Production files:** `0055_organization_has_no_default.sql`, `attended-migrations.ts` (both present uncommitted at
plan time, §3.9), and `staff-fixtures-for-tests.ts` (a `src` test helper, D8). **Excess, declared:** none beyond these
three; everything else is tests, `tests/support` and runbooks.

**Out.** Any grant, role or `BYPASSRLS`; any `apps/web/src` change; an organization predicate on
`deleteCspReportsForTests` (D14 records why); the inline `delete from` in 65 test files and 10 `tests/support` worlds
(W9-6 covers the shared cleanup entry points only; the rest goes to the M18 test audit); backlog 397 (the marker sweep
is not run-scoped); a W9-4 rule against a later `disable`/`no force`/`drop policy` (W9-3 catches the resulting state);
M-4's literal census (not found by a name grep [inf]; W9 must still add no literal `2` to `src`).
Anything on `lemn_conf_m18_test`, `_dev`, preview or production.

**Must not happen** (parent §8 *W8a–W9*, plus this wave's own):
- **A strandable ledger.** No test failure, at any statement, may leave a shared database whose next runner run fails
  forever. Every reapply that re-runs a seed file restores the defaults and forgets in **one transaction** (D5).
- **An owner-run result offered as RLS evidence** (W8b D4). The owner bypasses; only `w8a-app` runs count.
- **A table list compared with itself**: the catalogue, `TENANT_TABLES`, `0051`'s parsed foreign keys and `0054`'s parsed
  list are independent sources; `0055`'s list is never the reference it is checked against.
- **A break-glass that leaves one table forced, or one default absent** after its disable.
- **A 42501 from a missing grant counted as row security**: every refusal also asserts the row-security message.
- **A test organization with id 2**, or a write into organization 2 outside an existing Lemnaria arm or D2's exception.
- **Any live run reaching `lemn_conf_m18_test`** (still allowlisted). Every report quotes the guard line naming its
  database. **No push** (`.githooks/pre-push` runs the live suites wherever the env points).
- A plant in `public` by W9-3; a printed secret; a resource removed or overwritten.

## 3. Facts the wave rests on

**3.1 Row security's `WITH CHECK` runs before `NOT NULL` [pg-live].** As `app_m18`, on a temp table with forced RLS,
`0054`'s policy and a not-null `organization_id` with no default, an insert not naming the column fails **42501**
*"new row violates row-level security policy"* under no context, empty context and context 3; without RLS the same
table fails **23502**. As the bypassing owner, on `designs` with the default dropped in a rolled-back transaction, the
insert fails **23502** under no context and under context 3. **So W9-2's "fails `not null`, under any context or none"
is literally true only for a role row security does not bind** (a bypassing owner, or anyone after break-glass). D1.

**3.2 Today's defaults [pg-live].** `information_schema.columns`: `organization_id` has `column_default = '2'`, not
null, on exactly the 27 `TENANT_TABLES`; `organization_domains.organization_id` has no default.

**3.3 The screen refuses `0055` [src].** `migration-safety.ts` refuses by default: no `ADDITIVE_STATEMENT_SHAPES` entry
(`:43-63`) matches `alter … alter column … drop default`, and `DESTRUCTIVE_DIAGNOSES`' bare `\bdrop\b` (`:70-76`) names
it. So `0055` must be on `ATTENDED_MIGRATIONS`, whose screen check compares both directions (W8b D6).

**3.4 Who re-runs a seed file [src].** `0009`, `0024`, `0025`, `0029`, `0034`, `0035` insert into tenant tables without
`organization_id` [doc: ADR 0042 note, limit 2]; after `0055` a re-run fails 23502 at `0009` for any owner, and the
ledger stays at 1..8: every later run fails at `0009`. `0036`–`0054` hold no tenant DML (only `0036` seeds
`organizations`, a platform table) [coordinator, src]. Four live sites re-run seeds, all exclusive-lock:

| Site | Forgets | Re-runs a seed? |
| --- | --- | --- |
| `migrate.test.ts` bootstrap arm (`:208-243`) | the whole ledger; probe `designs` row without `organization_id` (`:219`) | yes |
| `migrate.test.ts` gap arm (`:284-302`) and concurrent arm (`:304-325`) | `[2]`, then 2..N | yes, today |
| `neon-configuration-repository.adversarial.test.ts:581-631` | 2..N (`:567-569`), drops `write_token_hash` | yes |
| `neon-configuration-repository.revision-migration.test.ts:59-100` | 4..N, drops `revision`, inserts a legacy `designs` row without `organization_id` (`:78`); its `finally` re-runs | yes |

The other runner callers are offline: `migrate.already-applied`, `migrate.driver-failure`, `qa-8b-thrown-cause` mock
the driver; `migration-connection-errors`, `qa-8b-connection-leaks`, `qa-8b-query-through` call `applyMigrations(value,
[])` on unreachable values [src]. The rehearsal `migration-0048-0053-rehearsal.live.test.ts` works in a scratch schema
and calls no runner [coordinator; S1 confirms]. **Also re-running `0031`** fails 23505 if two organizations share a
positioned `sort_position` (ADR 0042 note, limit 1); only the bootstrap arm and the two configuration-repository files
still re-run it after D4.

**3.5 Fixture fallout [scan].** About 60 executed test inserts omit `organization_id` and rely on default 2. Production
`src` statements all name it (the alias hits are false positives). The real ones include `staff-fixtures-for-tests.ts`
(`:111`, `:120`, `:182`, `:243`, `:263`, `:340`, `:376`, `:414`; the last four already take an *optional*
`organizationId` whose absence "lets the column's default apply" [src: `:209-211`]) and about 25 persistence test files
(the coordinator's list, carried into S3's dispatch). No `apps/web` insert outside a text test; 46 `plantStaff*ForTests`
call sites across web and persistence tests [src: grep]. The W1b precedent is a required `organizationId: OrganizationId`
parameter (`delete-rate-limit-counters-for-tests.ts:25`) [src].

**3.6 Plant ordinals: none is free under the ≤9 rule [src].** 1 Lemnaria (`m18-rehearsal-plants.ts:51`); 2, 3 the
rehearsal and `qa-m18-w8b-on-conflict-do-nothing.application-role.test.ts:63`; 4, 5 `rls-organization-isolation…:65`;
6, 9 `rls-on-conflict…:61` (9 also the FK file's stranger, `migration-0051-0052-foreign-keys.live.test.ts:417`); 7, 8
the cleanup census (`test-organization-cleanup.live.test.ts:150-151`). `planted-organization-pair.ts`' comment omits 2
and 3 (stale). The ≤9 limit comes from two single-digit formats: `2026-12-0${ordinal}` and `REH-0000${ordinal}`
(`m18-rehearsal-plants.ts`, `plantStatementsFor`). `plantPair` makes exactly two organizations. D10.

**3.7 CI [src: `.github/workflows/ci.yml:14-25, 193-300`].** Runs on `pull_request` to main and `push` to main;
persistence live files run in `persistence-exclusive-lock` then 5 shards with `TEST_DATABASE_URL` only, so the
`DATABASE_URL`-gated app-role files skip in CI. Triggers are not widened (every branch push would hit the shared test
database). App-role files register as gate `DATABASE_URL`, lock `none`, "run alone" (`live-suite-census.test.ts:568-620`).

**3.8 Existing proofs W9 builds on [src].** `rls-organization-isolation.application-role.test.ts` (W8b-6, fixed
examples); `two-role-connections.ts`; `tenant-insert-probes.ts` (`INSERT_STATEMENTS`, each naming its organization);
`tenant-table-grants.ts`; `row-security-catalogue.ts` (readers hard-code `'public'`, `:50-76`) with
`row-security-catalogue.test.ts` and `migration-0054-catalogue.live.test.ts` (owner, exclusive);
`test-organization-cleanup.live.test.ts` (catalogue vs cleanup list both ways; survivor is a *marked* organization,
`w8a-clean-keep-`); the break-glass runbook and its two tests, which already parse the `before-0055`/`after-0055` forms.
Web: `session-routes-organization.test.ts:128` (A's cookie on B's host answers as no cookie); `shared-design-page.test.ts:434,
:453` (another organization's share link or frozen copy renders as an unknown token); `staff-*-per-organization.test.ts`
(API only); `readStaffPage` (`apps/web/src/lib/server/staff/staff-page.ts:84`) gates 10 staff pages.

**3.9 Present in the worktree at plan time, uncommitted, author not recorded [src: `git status`].**
`0055_organization_has_no_default.sql` (27 `drop default` lines in `0051`'s order; header cites *"the M18 plan's section
5.1, row 0055"* and §5.4 steps 3–5) and `attended-migrations.ts` with `0055` appended. Any offline run is red until
`migrate.test.ts`'s `ALL_MIGRATION_FILE_NAMES` lists `0055`. The list's doc comment (*"drops a key, rewrites a constraint
or changes row security"*) does not cover dropping a default.

## 4. `0055_organization_has_no_default.sql`

27 literal `alter table <t> alter column organization_id drop default;`, in `0051`'s and `TENANT_TABLES`' order. No DML,
no `set default`, no other statement. Header: ADR 0197 d2; attended per ADR 0096 d5; frozen once applied anywhere; cites
the **parent** plan §5.1 (not this plan: W8b's R1.4 mistake); first apply is the runner (§5.4 steps 3–5); direct
execution only as break-glass re-enable after `0054`'s text. Re-runnable: dropping an absent default is a no-op.

## 5. Decisions (coordinator rulings and architect decisions, all dated 2026-12-16)

| # | Decision | Alternatives rejected | Why |
| --- | --- | --- | --- |
| **D1** | **W9-2 is refined (dated):** *after `0055` an insert not naming `organization_id` fails: 23502 on `organization_id` for a role row security does not bind, 42501 with the row-security message for one it binds.* Arms that discriminate: (a) owner, rolled back, every one of the 27 tables, no context and a test context: 23502 **and** the error's column is `organization_id`; (b) catalogue: all 27 `organization_id` have no default and are not null, both ways with `TENANT_TABLES`; (c) app role, context **2**, `designs` only, forced to fail (`select 1/0` last): 42501 + message, where the default would have let it succeed (22012). **An app-role arm under a test organization's context cannot fail for W9-2's reason**: it fails 42501 with or without the default, so it is not written as W9-2 evidence | (a) Assert "not null" as the app role. Impossible (§3.1). (b) Only the owner and catalogue arms. Rejected: the RLS-bound role is the one the product runs as | §3.1 measured. Arm (c)'s discrimination is proved by a run before `0055` (expected red: 22012) and after (green) on `w8a`, both quoted (W9-2.4) |
| **D2** | **D1(c)'s org-2 write is allowed, as a named exception to "no write into organization 2"**: one table, a fresh 21-character id of the shape `[A-Za-z0-9_-]{21}` with the prefix `w9nd` (so no `check` can refuse it first and the pre-`0055` run really reaches the default; `designs.id` has no shape check today [src: `0001:2`, grep], the shape guards a later one), the transaction ends in a forced error so it cannot commit, and the owner then asserts no `designs` row with that id exists | Use a test organization. Cannot discriminate (D1) | ADR 0151 governs which rows a test deletes; nothing commits here, so nothing is added or deleted. Recorded on ADR 0197's note |
| **D3** | **`0055` per §4 (ruling 2); the file present at plan time is adopted and verified, not rewritten.** Its text test (`migration-0055-text.test.ts`) compares the 27 names both ways with `TENANT_TABLES` and with `0051`'s parsed `<t>_organization_id_fkey` tables, never with `0055` itself; sabotage arms: 26 tables, `organization_domains` added, a `set default` added — each red. `0055` joins `ATTENDED_MIGRATIONS`, `ALL_MIGRATION_FILE_NAMES`, `migration-files.test.ts` and every other list pin; the list's doc comment gains "drops a column default" | Re-derive the list from the catalogue. Rejected (§2 *Must not happen*) | W8b D3's three-source rule |
| **D4** | **Gap and concurrent arms forget only the suffix from version 36 (ruling 1).** Gap: forget `[36]` with 37..N recorded, expect `MigrationSequenceError`, then forget 36..N and re-run; concurrent: forget 36..N, two runners. No seed re-runs, so neither needs a default nor a bypassing owner. After each: 27 defaults null and the summary re-applied `0055` | Keep 2..N with D5's helper. Rejected: needs both preconditions for no gain; the bootstrap arm already re-runs 1..N | Narrowest forget that still proves the refusal and the race |
| **D5** | **Extension of ruling 1: one helper for every seed re-run, atomic.** `tests/support/migration-ledger-probe.ts` gains one function used by the bootstrap arm and both configuration-repository files (§3.4). **Before** anything is written it asserts (i) the owner bypasses row security (`assertOwnerBypassesRowSecurity` moves here) and (ii) no two organizations share a positioned `presets.sort_position` (limit 1). Then, in **one** transaction: `alter table <t> alter column organization_id set default 2` on the 27 (break-glass's after-`0055` statement) **and** the ledger drop or the forget. Reachable states are only *defaults null, ledger complete* and *defaults 2, ledger short*; the next runner run heals the second (`0055` drops them again) | (a) Restore, then forget, as two calls. Rejected: a crash between them leaves *defaults 2, ledger complete*, which no run ever repairs. (b) Forget, then restore. Rejected: a crash leaves *defaults null, ledger short*: stranded at `0009`. (c) Retire the two configuration-repository arms. Rejected: they are the only proofs that `0004` and `0005`/`0006` re-execute against populated tables. (d) Bootstrap in a scratch schema. Rejected: the runner has no schema parameter; a new path is out of scope | "No failure can strand a shared ledger" is binding. The two preconditions are ADR 0042 d4's, stated: a seeded column with a default and a bypassing owner |
| **D6** | **`0037`–`0042`'s re-run must be shown not to restore the default, live.** One arm forgets 36..N, applies files `0001`–`0054` only (`applyMigrations` with the truncated list), asserts the 27 defaults are still null, then runs `runMigrations` and asserts it applied `["0055_…"]` alone | Assert defaults null after a full re-run. Rejected: `0055` re-runs last and would hide a restored default | Intermediate state (ledger 54, defaults null) is healthy: the next run applies `0055` as a no-op |
| **D7** | **The bootstrap probe row names a marked test organization ≥3** (`createTestOrganizations`, marker `w9-bootstrap-`), removed in `finally` by `removeMarkedOrganizations` | Lemnaria 2 via `LEMNARIA_ORGANIZATION`. Rejected: nothing in the arm needs organization 2 | Parent §7: test organizations are ≥3 |
| **D8** | **`staff-fixtures-for-tests.ts`: every plant function takes a required `organizationId: OrganizationId`** (the W1b precedent); the optional form and its "default applies" comment go. Callers that were single-organization arms name Lemnaria through `tests/support`'s constant (persistence `LEMNARIA_ORGANIZATION`, web `LEMNARIA_ORGANIZATION_ID`); two-organization arms use their test organizations. Every other test insert (§3.5) names its organization the same way. No literal `2` in `src` | (a) Default to Lemnaria inside the helper. Rejected: a literal in `src` (M-4). (b) Leave it optional. Fails 23502/42501 after `0055` | Compile errors list every caller; nothing is found by luck |
| **D9** | **W9-1 is `tests/rls-isolation-property.application-role.test.ts`.** fast-check, **seed chosen per run and printed** before the first assertion, `numRuns` fixed (backlog 331). As `app_m18`. Tables read from the catalogue (`relrowsecurity and relforcerowsecurity` in `public`), compared both ways with `TENANT_TABLES` and `tablesForcedBy0054()`. Pool of 3 organizations (ordinals 10–12, D10), planted once; each run draws a distinct ordered pair (A, B) plus the bystander C, and a command sequence executed in **one transaction, always rolled back**, against a model of expected visible counts asserted after every command. Commands, each only where `tenant-table-grants` shows the grant: select under A; update and delete under A (affected count = A's model count); insert naming B under A (42501 + message); no context and empty context (0 rows, insert refused). **B's and C's rows are checked under their own context inside the same transaction** (count and an `md5` of the rows); an owner count cannot see uncommitted changes. A refusal runs inside a savepoint (`rollback to savepoint` keeps the run alive; the context is set outside it). "No context" is only a run's opening commands, before any `set_config`; later, only the empty context. Gate `DATABASE_URL`, lock `none`, registered in `live-suite-census.test.ts`; skips in CI — its evidence is the `w8a-app` run | (a) Extend the W8b-6 fixed-example file. Rejected: W9-1 asks for random pairs and orders. (b) Verify B by an owner count. Rejected: invisible inside the transaction | Parent W9-1; ADR 0197 d2's "proved without the primary layer" |
| **D10** | **The plants accept ordinals up to 28.** `m18-rehearsal-plants.ts` zero-pads the day key and the reference to two digits; every value for ordinals 1–9 stays byte-identical, which an offline test asserts for every statement against the pre-change formula. W9-1 uses 10–12 and a pool helper built on `plantStatementsFor` with one marker (`w9-property-`). `planted-organization-pair.ts`' comment is corrected | Reuse 4–9 under "run alone". Rejected: collides with the isolation and on-conflict files and with any failed cleanup's residue | Ids (`rh${n}…`), e-mails and `sha256Of` already stay distinct across one and two digits [inf: the implementer re-checks every generated key] |
| **D11** | **W9-3 extends `migration-0054-catalogue.live.test.ts`** (owner, exclusive, in CI's persistence jobs, `pnpm ci:local` and pre-push; that is what "CI on every push" means here). (1) M-4's catalogue clause: no tenant `organization_id` has a default. (2) Plants on **one `Client` session** in `pg_temp`: a table with `organization_id`, enabled but not forced; one with a default; and a **control** enabled, forced, with the canonical policy and no default. The schema id is read from `pg_my_temp_schema()` **after** the first plant and asserted non-zero (it is 0 before any temp object). The readers take the schema, and the comparison takes the **expected list** too, so the `pg_temp` arm passes the plants as listed: the assertion is the specific finding (*not forced*, *has a default*) on each faulty plant and **no finding** on the control, never merely "the plant is reported" (an unlisted-table finding would pass without testing `force`). Never planted in `public`; the file's existing "catalogue as found" check still passes | Plant in `public` and drop. Rejected: a crash leaves a 28th table that fails every other file. HTTP queries. Rejected: each may be a different session, where the temp table is invisible | Parent W9-3 |
| **D12** | **W9-4 is a pure function in `tests/support/later-migration-isolation.ts` with an offline test**, over files with version > 55, statements from `executableStatementsOf` (lowercased: compare lowercase). Platform allowlist written by hand: `organizations`, `organization_domains`, `schema_migrations`. Refuses (a) `create table` of a non-allowlisted table unless the same file enables, forces and creates `organization_isolation` on it with the canonical expression (lowercased, whitespace-normalised); (b) `insert` without `organization_id` in its column list, or `update`/`delete` without `organization_id` in its `where`, on a `TENANT_TABLES` table or one the file makes tenant. The test feeds synthetic `0056` texts (each refusal, each clean case) and also runs the function over `0001`–`0055` with the cut-off lifted, pinning its findings to a hand-written list (the six seed files of §3.4 among them) | Allow any policy. Rejected: `using (true)` would pass | Non-vacuous today, when no file > 55 exists |
| **D13** | **W9-5: each case maps to a test through the real route or page with the request's host; only gaps are added.** Session: `session-routes-organization.test.ts:128` [inf: likely complete]. Share token: `shared-design-page.test.ts:434, :453` [inf]. Staff session: **pages**, not only APIs: every entry of `BUILT_STAFF_PAGES`, compared both ways with `src/app/[locale]/staff/**/page.tsx` on disk, answers B's staff session on A's host as it answers no cookie there (the login redirect), and never renders a staff screen | A test of `readStaffPage` alone. Rejected: a page that skipped the gate would pass | Parent W9-5 |
| **D14** | **W9-6 extends `test-organization-cleanup.live.test.ts`.** A census lists the cleanup entry points by hand: the five `src` helpers (`deleteContactSubmissionsForTests`, `deleteCspReportsForTests`, `deleteDesignsForTests`, `deleteRateLimitCountersForTests`, `removeStaffFixturesForTests`), `removeMarkedOrganizations`/`removePair`, compared both ways with a scan of `src/*-for-tests.ts` exports that delete and of the e2e teardown's persistence imports (`apps/web/tests/e2e/global-teardown.ts` and its support). A **survivor** organization ≥3, slug prefix `w9-survivor-` (no cleanup's marker), holds a row in every tenant table, with the same non-organization key each organization-scoped helper is handed wherever the schema allows; every helper runs; every survivor row remains (owner counts). Removed by id in `finally`; a leftover is reported and removed by id at the next run's start. **`deleteCspReportsForTests` stays keyed by writer mark**: the survivor's report carries another mark | An organization predicate on the CSP delete. Rejected: the e2e server writes reports under several hosts' organizations, so the teardown would leave rows; the mark is a writing server's, and no production writer holds a test run's [inf: QA checks `csp-reports/route.ts:105`'s `writer.mark`] | ADR 0151 and its 2026-10-09 standing rule |
| **D15** | **The drill after `0055` (ruling 6)** on `w8a`: the after-`0055` generator; all 27 unforced, disabled, default 2; as the app role with no context, Lemnaria's rows visible, and an insert not naming the organization succeeds in a forced-fail transaction (22012, so the default is live); re-enable runs `0054`'s then `0055`'s text in one transaction; W8-2 catalogue green and defaults null; timed. Entry in `m18-break-glass.md`'s Record | — | Parent W8-5's last sentence |
| **D16** | **Databases (ruling 7).** Live runs only on `lemn_conf_m18_w8a`, via `withm18.sh` modes `w8a` and `w8a-app`; one live runner at a time; `0055` is applied there by **one** runner invocation, only after S4 is committed and M1 has passed, and only after the red-before runs (§7). **Until that apply, no live file that calls the runner is run from this checkout on `w8a`** (every one would apply `0055` silently in its `beforeAll`). Both W9-2 files call no runner and assert the ledger's `max(version)` first: 54 for the red-before run, 55 after. `lemn_conf_m18_test` gets nothing; §11 is the merge note | — | ADR 0006; W8b D13 |

## 6. Acceptance criteria

*Live* means `w8a` (owner, **regression evidence only**) or `w8a-app` (the only RLS evidence). Test organizations
come from `createTestOrganizations` (ids ≥3). Owner plants are marked, asserted non-zero and removed by id or marker.

- **W9-0 (the migration and the fallout).**
  1. Exactly one new file, `0055`, contiguous after `0054`, per §4; its text test and its three sabotage arms (D3).
  2. The screen refuses `0055`, every refusal begins with its file name; refused set = `ATTENDED_MIGRATIONS` both ways.
  3. The offline persistence suite's red set is quoted before and after S1; every red is classified.
  4. After `0055` on `w8a`, the full owner persistence live suite and the web suites that import `staff-fixtures-for-tests`
     run green (regression evidence); every 23502/42501 they reveal is a fallout site fixed by naming the organization.
  5. **Must not:** a `src` statement or test helper relying on a default; a literal `2` added under `src`.
- **W9-0b (reapply, live, owner).**
  1. Gap and concurrent arms forget from 36 only (D4); each ends with 27 null defaults and `0055` in `applied`.
  2. The bootstrap arm and both configuration-repository files go through D5's helper; each ends with ledger level,
     27 null defaults and its probe rows gone.
  3. D6's arm: after the truncated apply the 27 defaults are null; `runMigrations` then applies `0055` alone.
  4. **Atomicity, live and rolled back:** the helper's statements followed by a forced error (`select 1/0`) in its one
     transaction leave the 27 defaults and the ledger exactly as before. Offline, a recording driver shows the helper
     sends the 27 restores and the ledger change as **one** transaction call; a sabotage copy that sends two calls turns
     that test red (never run against a database: ADR 0151's standing rule).
  5. **Must not:** any reapply that re-runs `0009`–`0035` without the helper (a grep census of
     `forgetAppliedMigrations`/`dropMigrationLedger` callers, compared with a hand-written list of four sites).
- **W9-1 (property, `w8a-app`).** D9 in full. Also: the seed is in the output; a fixed-seed replay reproduces a run.
  A live sabotage (a policy loosened to `using (true)`) cannot be shown to the app role without committing DDL on a
  shared table, which is refused; so falsifiability is shown offline: the model's checker, fed a synthetic trace in
  which A sees one of B's rows, or B's digest moves, reports it. **Must not:** a table skipped silently (coverage of
  not-granted operations is printed per table); a run where B or C is checked by the owner.
- **W9-2 (D1).**
  1. Owner arm, 27 tables, no context and a test context: 23502 naming `organization_id`; rolled back.
  2. Catalogue arm: 27 `organization_id` not null with no default (`pg_attrdef`), both ways with `TENANT_TABLES`;
     `organization_domains` excluded and has none.
  3. App-role arm, context 2, `designs`: 42501 + row-security message; the owner then finds no row with the arm's id.
  4. **Falsified once:** the file run on `w8a` at ledger 54 before the apply is red on 1, 2 and 3 (3 by 22012), quoted.
- **W9-3 (D11).** The catalogue check is green on `w8a` after `0055`. With the plants passed as the expected list, it
  reports exactly *not forced* on the unforced plant and *has a default* on the defaulted one, and nothing on the
  control; the offline comparison reports a synthetic default and a synthetic unforced table. **Must not:** a plant in
  `public`; a reader that ignores its schema argument; a pass that rests on an *unlisted table* finding.
- **W9-4 (D12).** Each synthetic refusal is reported with its file and statement; each clean synthetic file passes; the
  `0001`–`0055` run equals its hand-written findings list; the real tree (no file > 55) is clean.
- **W9-5 (D13).** Three cases each mapped to a named test (file and line) in the close report; the staff-pages census
  both ways; every gap test drives the real handler with `serveRequestsFrom(host)`.
- **W9-6 (D14).** The census both ways; the survivor keeps every row through every listed cleanup, counted by the
  owner before and after; Lemnaria's counts unchanged. **Must not:** a survivor with a test marker; a cleanup run with
  arguments its callers never pass.
- **W9-7 (drill, D15).** Timed; every post-check quoted; entry in the runbook's Record.
- **W9-8 (runbooks).** `m18-deploy-order.md`: files pending are exactly `0048`–`0055` (Pre-check C 1, steps 3–5, step 2's
  sentence); the merge note names `0055`. `m18-break-glass.md`: the after-`0055` form is the current one; the drill's
  entry. Both runbook tests green.

## 7. Slices

Every slice: no `git stash`/`checkout -- .`/`reset --hard`/`clean`; leads with its changed-file list; names the
database its live runs reached (the guard line quoted); never pushes. Live runs are the coordinator's or are named.

| Slice | Items | Files | Reading |
| --- | --- | --- | --- |
| **S1 `0055` (offline)** | (1) verify the present `0055` against §4 and D3; (2) `migration-0055-text.test.ts` with sabotage; (3) the attended list's comment; screen test; (4) every list pin (`migrate.test.ts`, `migration-files.test.ts`, `attended-pending-check.test.ts`, `migration-0008-text.test.ts`, `qa-m13-w5c-working-copy-table…`, any other the red set names); (5) red set quoted before/after; confirm the rehearsal calls no runner | `0055_…sql`, `attended-migrations.ts`; tests named | §3.3, §3.9, §4, D3, W9-0.1–0.3; parent §5.1 (`0055`); ADR 0096 d5 + 2026-12-15 note; `migration-safety.ts:1-120`; `0051`; `tests/migration-0054-text.test.ts` (pattern); `tests/support/tenant-tables.ts` |
| **S2 Staff fixtures (offline)** | (1) required `organizationId` on every plant function (D8); (2) persistence callers; (3) web callers (46 sites, both trees); (4) `staff-fixtures-for-tests.live.test.ts` `:99-124, :289`; (5) typecheck both packages | `staff-fixtures-for-tests.ts`; callers | D8, §3.5; ADR 0151 + 2026-12-12 note; `delete-rate-limit-counters-for-tests.ts` (precedent); both `lemnaria-organization.ts` |
| **S3 Test inserts (offline)** | (1)–(4) §3.5's persistence files by family (designs and staff; presets and translations; price dashboard; telemetry and harnesses); (5) classify each scan hit as executed or text-only, listed in the report | tests only | D8, §3.5; the coordinator's site list; `tests/support/test-organizations.ts` |
| **S4 Reapply (offline edits)** | (1) D5's helper; (2) bootstrap arm via the helper + D7; (3) gap and concurrent arms (D4) + D6's arm; (4) both configuration-repository files via the helper, `:78` naming Lemnaria (existing single-organization arm); (5) W9-0b.4 and .5's offline tests | tests only | §3.4, D4–D7, W9-0b; ADR 0042 d4 and both 2026-12-15 notes; W8a R1.10; W8b §10 row; `migrate.ts`; `migration-ledger-probe.ts` |
| **M1 mini-review** | Logic + security read S1 and S4 **before `0055` touches any database**: atomicity, the reachable states, the 27 names | — | This plan §3.4, D3–D7; the S1, S4 diffs |
| **S5 W9-2 and the apply (`w8a`)** | (1) the W9-2 file (D1, D2); (2) red-before run at 54 (W9-2.4; the files call no runner and assert ledger 54); (3) **one** runner invocation applies `0055` (output, duration); `migrate:attended-pending-check test` before (exit 1, `0055`) and after (exit 0); (4) W9-2 and S4 green; (5) W9-0.4's full owner suite and the web fixture suites | W9-2 file (`no-default.live.test.ts` owner + `no-default.application-role.test.ts`); census entries | §3.1, §3.2, D1, D2, D16, W9-0.4, W9-2; ADR 0197 d2, d12; `two-role-connections.ts`; `application-role-transactions.ts`; `tenant-insert-probes.ts` |
| **S6 W9-1 (`w8a-app`)** | (1) D10's ordinal widening + byte-identity test; (2) pool helper; (3) the property file (D9); (4) model-checker offline sabotage; (5) census entry; run quoted with seed | tests only | §3.6, D9, D10, W9-1; ADR 0197 d2; `rls-organization-isolation.application-role.test.ts`; `planted-organization-pair.ts`; `m18-rehearsal-plants.ts`; `tenant-table-grants.ts`; `engineering-conventions.md` *Three guards…*; fast-check docs (Context7) |
| **S7 W9-3, W9-4** | (1) schema parameter in the catalogue readers; (2) defaults clause + offline sabotage; (3) `pg_temp` plants (D11); (4) W9-4 function + offline test (D12); (5) live run on `w8a` | tests only | §3.7, §3.8, D11, D12; `row-security-catalogue.ts`; `migration-0054-catalogue.live.test.ts`; `migration-files.ts` (`executableStatementsOf`); `ci-and-local-gates.md` |
| **S8 W9-5, W9-6** | (1) map W9-5's three cases; (2) the staff-pages census and gap tests; (3) the cleanup census both ways; (4) the survivor arm; (5) live run on `w8a` | tests only | D13, D14, W9-5, W9-6; ADR 0151 + notes, 0006; `request-world.ts`; `directory-for-tests.ts`; `staff-page.ts`; `test-organization-cleanup.live.test.ts`; the five `src` helpers; `global-teardown.ts` |
| **S9 Runbooks and drill** | (1) `m18-deploy-order.md` (W9-8); (2) `m18-break-glass.md`; (3) runbook tests; (4) the drill (coordinator, D15); (5) Record entry (scribe) | the two runbooks | D15, W9-7, W9-8; parent §5.4, W8-5; W8b D10, §7; both runbooks |

**Dependencies.** S1 → S2 → S3 (S3 after S2: several files, such as `qa-l3-s*` and `qa-m10-s4`, hold both staff-fixture calls and raw inserts; S3's file list is assigned by grep after S2 lands, per `agent-coordination.md` per-file ownership); S4 ∥ S2/S3 (disjoint files) → M1 → S5 → S6 ∥ S7 ∥ S8 → S9 (drill after S5's apply). QA needs S1–S9 green.
The coordinator owns `live-suite-census.test.ts`, `tenant-store-census.test.ts` and persistence `index.ts`.

**QA reading.** This plan §2, §3, D1–D16, §6; parent §5.4, §7 W8-5, W9-1–W9-6, §8; ADR 0197 d2, d12; ADR 0042 d4 and
its notes; ADR 0151 and its notes; ADR 0006; `engineering-conventions.md` *Coverage an adversarial pass owes* and *Three
guards that look thorough and cannot fail*. **QA charge:** a strand window in D5's helper (kill between statements, a
mocked driver); a reapply site not in the census; an owner green offered as RLS evidence; a 42501 from a missing grant;
B checked by the owner inside W9-1; a W9-1 table skipped silently; an unprinted seed; a `pg_temp` reader that reads
`public`; W9-4 passing `using (true)`, an aliased `insert into t as x`, or an `update` whose only `organization_id` is in
`set`; a staff page outside `BUILT_STAFF_PAGES`; a survivor carrying a marker; any run reaching `m18_test`.

**Logic reviewer reading.** This plan §3–§6; ADR 0197 d2, d7, d11, d12 and its notes; ADR 0042 d4 and notes; ADR 0096
d5 and note; parent §5.1, §5.4, §7 W8-5, W9. **Clean-code reviewer reading.** `engineering-conventions.md`; the diff;
D5, D8, D10, D12 (the module shapes). **Security reviewer reading.** This plan §2, §3.1, §3.4, D1, D2, D5, D9, D11–D15;
ADR 0197 d2, d5–d8, d13; ADR 0151; parent §8; research 01 §2, §3.1, §3.3, §7; the diffs of S1, S4, S5, S6, S8.

## 8. Risks

| Risk | Mitigation |
| --- | --- |
| A reapply strands the shared ledger at 8 (or 30, limit 1) | D4, D5 (atomic, preconditions first), W9-0b.4–.5; M1 before any apply |
| `0055` reaches `m18_test` through a CI run of the M18 branch's PR before the coordinator's attended apply | §11: apply first, then push; W9 never pushes |
| While D5's window is open (defaults 2), a concurrent web test that omits the organization lands in Lemnaria silently | Exclusive lock covers persistence files; web live tests run separately; D8 removes every omission |
| The fixture fallout is bigger than the scan (template-literal inserts) | W9-0.4's full owner suite after `0055` is the net; D8 makes the staff helper a compile-time net |
| W9-1 is green because a command never ran (no grant, empty table) | Per-table coverage printed; plants asserted non-zero; model checker's offline sabotage |
| W9-1 runtime (27 tables × runs × commands) | `numRuns` and sequence length fixed in the file, quoted with the timing; run alone |
| The ordinal widening changes a 1–9 value and breaks the rehearsal | D10's byte-identity test over every statement |
| A break-glass after `0055` that forgets `set default 2` | The after-`0055` form is the current one; D15 drills it; its post-check |
| `pg_temp` plant on a pooled endpoint loses its session | One `Client` session (D11); `pg_my_temp_schema()` non-null asserted |

## 9. Verification (each slice runs its own; output quoted with `rtk proxy`)

```bash
# Offline (S1–S4, S6–S8 offline parts). Both must print nothing:
rtk proxy ls -a "$(git rev-parse --show-toplevel)" | rtk proxy grep -E '^\.env.*local$'
rtk proxy printenv | rtk proxy grep -E 'DATABASE_URL|M18_' | rtk proxy cut -d= -f1      # names only
cd packages/persistence && rtk proxy pnpm exec vitest run --config vitest.config.ts   # live files skip
rtk proxy pnpm --filter @lemnaria/persistence typecheck && rtk proxy pnpm --filter @lemnaria/persistence lint
rtk proxy pnpm --filter @lemnaria/persistence run migrate:unattended-check            # exit 0
rtk proxy pnpm --filter @lemnaria/web typecheck   # S2's callers

# S5 onward, w8a only, one runner at a time (W=/private/tmp/claude-501/s/867538150314/scratchpad/withm18.sh)
cd packages/persistence && $W w8a rtk proxy pnpm run migrate:attended-pending-check test   # exit 1, names 0055 alone
cd packages/persistence && $W w8a rtk proxy pnpm exec vitest run --config vitest.config.ts tests/no-default.live.test.ts
cd packages/persistence && $W w8a-app rtk proxy pnpm exec vitest run --config vitest.config.ts tests/no-default.application-role.test.ts
cd packages/persistence && $W w8a rtk proxy pnpm run migrate test        # applies 0055 once; quote output and time
cd packages/persistence && $W w8a rtk proxy pnpm run migrate:attended-pending-check test   # exit 0
cd packages/persistence && $W w8a rtk proxy pnpm exec vitest run --config vitest.config.ts   # W9-0.4, regression only
cd packages/persistence && $W w8a-app rtk proxy pnpm exec vitest run --config vitest.config.ts \
  tests/no-default.application-role.test.ts tests/rls-isolation-property.application-role.test.ts \
  tests/rls-organization-isolation.application-role.test.ts tests/application-role-privileges.test.ts
$W w8a rtk proxy pnpm exec vitest run --config apps/web/vitest.config.ts <files importing staff-fixtures-for-tests>

# Wave close
rtk proxy pnpm format:check
rtk proxy git diff --name-only 85ff34b3 | rtk proxy grep -E '^apps/web/src/|vercel\.json'   # must print nothing
rtk proxy git diff --name-only 85ff34b3 -- packages/persistence/src   # exactly the three production files
```

## 10. ADR notes and amendments owed (scribe, at W9's close)

- **ADR 0042, dated note (decision 4).** Adoption by re-run can no longer meet a database at `0055` by any production
  path: a database that ran `0055` ran it through the runner, so it has a ledger, and break-glass re-executes file text
  on a ledgered database. The invariant now holds under two stated preconditions, a default on the seeded columns and
  a bypassing owner: the bootstrap arm and the two configuration-repository files establish both atomically (D5), the
  gap and concurrent arms avoid them (D4), and D6 shows `0037`–`0042`'s re-run leaves no default. Closes the W8a
  limit-2 note and the W8b note; W8a's `[ ]` R1.10 item is discharged.
- **ADR 0197, dated note.** W9-2's refinement (D1, §3.1 measured); D2's org-2 exception; W9-1 as the "RLS alone" proof
  (d2), its evidence the `w8a-app` run, skipped in CI; W9-3's "every push" meaning (D11).
- **ADR 0096, dated note.** The attended list grows to eight with `0055` (a dropped default); the pending check names it.
- **ADR 0151, dated note.** W9-6 is the survivor proof its 2026-12-12 note deferred; D14's writer-mark ruling.
- **Parent plan, dated amendments.** W9-2's wording (D1); W8-5's repetition ran on `w8a` (D15); §6 W9 row: production
  files are three, `staff-fixtures-for-tests.ts` declared; §5.1 row `0055`'s "fails `not null`" carries D1's footnote.
- **STATUS (scribe).** W8b is merged into the M18 branch (`ad485a1d`); STATUS still calls it unmerged.

## 11. Merge note (the coordinator's, not W9's)

Revert `3a1b8347`. On `lemn_conf_m18_test`, from the merge candidate and **before any push** (a CI run of the M18 PR
would apply `0055` through the live suites' `runMigrations`): run `migrate:attended-pending-check test` read-only and
expect **exit 1 naming `0055` alone**. If it names `0054` and `0055`, `0054`'s apply there is still owed: report it, do
not absorb it. Then one runner invocation, the W9-2 and catalogue files as the owner, and the `m18_test` drill
(after-`0055` form).

## 12. Where this plan departs from a ruling or the parent

1. **Ruling 1 extended (D5):** the two configuration-repository files also re-run seeds and get the same mechanism; the
   default restore and the ledger change are one transaction (a crash between two calls leaves an unhealable state);
   the two preconditions are asserted before anything is written.
2. **Ruling 1 refined (D6):** a full re-run cannot show `0037`–`0042` leave the default absent, because `0055` re-runs
   after them; a truncated apply can.
3. **Ruling 3 (D9, D10):** no ordinal ≤9 is free (§3.6); the plants widen to 28 and W9-1 uses 10–12. "B unaffected" is
   checked under B's context in the transaction, not by an owner count, which cannot see uncommitted writes.
4. **Ruling 5 (D14):** the existing census's survivor is marked, so W9-6 adds an unmarked one; inline test deletes are Out.
5. **Parent W9-2** is refined by D1; **parent W9-6**'s "every cleanup" is scoped to the shared entry points.

## 13. W9 close (2026-12-16, scribe) — as shipped

**Status:** implemented, QA'd, reviewed. **Not merged**: the coordinator merges. Branch
`claude/m18-w9-no-default-55ed25`. Figures are the coordinator's runs, quoted from their output.
Commits, oldest first, from `git log --oneline 85ff34b3..HEAD`:
- `3a1b8347`: W9-0, `lemn_conf_m18_w8a` rejoins the allowlist. **Temporary: revert at the merge.**
- `1f55dbb8`, `a385c7ce`: the plan, and the architect's corrections.
- `2b376b30` (S2), `7705ea19` (S7), `3a0bb8d3` (S1, `0055`), `ed1ba983` (W9-5), `1a630997` (S3), `a8dc58c9` (S4).
- `259f55f9` (W9-2), `c4a33b40` (W9-6), `b6269417` and `f7392cca` (the M1 fix and re-check), `2955ec35` (W9-1).
- `349c0d2c` (W9-8, runbooks), `ae1fd691` (fresh session `""`), `49d00bf5` and `7fdb0109` (W9-7 drill).
- `1643f3e0`: QA fix round, with QA's four adversarial files.
- `cc9241ac`, `094692a3`, `8a655cb3`: the review fix round.
- The close commit: these docs.

**Migration apply, on `lemn_conf_m18_w8a` (ledger 54).**
- Before the apply, `migrate:attended-pending-check test` exited 1, naming only `0055`. Owner no-default file: 29 failed /
  11 passed. App role: "expected '22012' to be '42501'" (W9-2.4's falsification, as planned).
- The apply: "[migrate] applied 0055_organization_has_no_default.sql against lemn_conf_m18_w8a (54 already applied)", exit 0,
  14.1 s. The pending check then exited 0.
- After the apply: owner no-default plus catalogue 40/40; app-role no-default 3/3; app-role set (6 files) 248/248.
- Full owner persistence suite on `w8a`: "Test Files 1 failed | 393 passed | 7 skipped (401)", 3 failed / 13420 passed.
  The 3 reds were census registration, since fixed; the census then passed 8/8.
- Full offline persistence suite at `1643f3e0`: 312 passed, 95 skipped, 0 failed (10941 tests).

**W9-1 (property, `w8a-app`), after the organization-move command.** Seed 220366309: 8/8, 20 runs in 66 s, 2086
statements. Earlier seed 1011495086: 8/8.

**Drill W9-7 on `w8a`, after-`0055` form.**
- The generator emitted 81 lines, 0 STOP.
- Disable: one transaction, 4121 ms. Post-check: 0 RLS rows, 27 defaults = 2.
- While disabled: the app role read with no context (`price_book_versions` 1436); an insert omitting the organization got
  22012 in the probe; the F-1 contracts as owner passed 298/298.
- Re-enable, `0054` then `0055` in one transaction: 293 ms. Policy digest unchanged; defaults 0 rows; ledger 55; 42501 again.
- Post-drill: owner 61/61, app 89/89.

**QA.** Verdict RED only in W9-4 (CTE DML and subquery `organization_id`). Gaps found: the forget had no floor; no
organization-move command; `removeMarkedOrganizations` had no marker guard. All fixed in `1643f3e0`, with QA's four
adversarial files.

**Review.** Full tier plus security. No blockers. Should-fix items were addressed in a follow-up fix round
(`cc9241ac`, `094692a3`, `8a655cb3`). After it, live on `w8a`: the changed owner files
(cleanup, organization directory, staff-preset delete, `migrate`, the two configuration-repository reapply files,
`no-default.live`) 7 files, 145/145; W9-1 as the application role, seed 1006831925, 8/8, 20 runs in 62 s, 2026
statements. Offline persistence suite at `8a655cb3`: 312 passed, 95 skipped, 0 failed (10969 tests).

**Deviations, with rationale (adds to §12).**
1. **D13 / W9-5.** The answer for a foreign staff session on another host is the expired-session login redirect
   (`/ro/account/login?reason=session-expired`), equal to an unknown cookie, not "no cookie". The census covers 19 staff
   pages, not 10, checked both ways.
2. **D4.** The gap arm uses a synthetic pending version-0 file and writes nothing; it does not forget `[36]`. It now also
   matches `/skipped a migration/`.
3. **W9-0b.5.** `dropMigrationLedger` was removed; every seed re-run goes through `prepareSeedReapply`.
4. **D2.** The id prefix is `w9-nodefault-`, not `w9nd`. The W9-2 files print the ledger level rather than asserting it.
5. **D14.** The staff-fixture marked-row delete stays keyed by marker under ADR 0151's reading; D14 did not rule it.
6. The repair after the concurrent arm never forgets.
7. `0031`'s preset index is recreated inside the seed-reapply transaction.
8. A fresh Neon session reads `app.org_id` as `""` (measured); the checker accepts `""` or null.
9. W9-1 has a fixed sweep plus an organization-move command, added after QA.
10. The forget floor is 36, with a contiguous-suffix rule.
11. A slug-marker guard was added to `removeMarkedOrganizations`.
12. **W9-4's lexical limits:** `do`/`function` bodies, `merge`, `copy`, `truncate`, a `create table` inside `do`, a
    non-constraining predicate, a second permissive policy, and `update … from` (backlog 402).
13. **Not run:** e2e fixture paths. The coordinator runs e2e at M18's end.

**Documentation updated.** ADR notes dated 2026-12-16 on 0042, 0096, 0151 and 0197; the parent plan's dated amendments;
STATUS; backlog 401 to 406. Runbooks (`m18-deploy-order.md`, `m18-break-glass.md`) are the coordinator's and are not
edited by the scribe.

**Deferred.** Backlog 401 to 406 (above), for the M18 test audit unless the entry names another owner. The merge note is
§11: revert `3a1b8347`, then apply and drill on `m18_test` before any push.
