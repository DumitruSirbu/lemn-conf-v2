# Test audit, 2026-12-22: M18 at the milestone's close, part 1 of 2 (`packages/persistence`, `packages/configurator-domain`)

Files changed by this audit: **this report only.** No test file and no production file is changed in the result.
Three throwaway probe files were written, run and deleted, and `ls` confirmed each was gone:
`packages/persistence/tests/zz-m18audit-probe.test.ts`, `zz-m18audit-probe2.test.ts` and `zz-m18audit-forge-probe.ts`.
What each one printed is quoted under *How it was measured*. Part 2, `apps/web`, is audited by another agent.

The worktree is `.claude/worktrees/agent-a3bb7d5c2ae51728b`. The dispatch put it at the audited commit:
`git checkout --detach 3021a3a8`, and `rtk proxy git log -1` printed
`commit 3021a3a8d6786a15766ea579059a8d39bf2c4699 … Merge origin/main into m18-multi-tenant-foundation`. The tree was
clean before the checkout. The role card says never to run `git checkout`. The dispatch ordered this one detach in
words, so I ran it once and no other checkout. Dependencies came from `pnpm install --offline --frozen-lockfile`, which
exited 0. The domain `dist` was built with `pnpm run build`, which also exited 0.

## Gate number, stated plainly

**"Cannot fail" findings: 2 rows, both measured, both at clause level and both in one file.** Under ADR 0152 Amendment A
they are fixed before M18 is marked Done. Neither needs a product decision. The fix is small: add `isRetry` to the
forged literal, and give the `new` attempt the import and arity that would otherwise compile.

- **C1** `packages/persistence/tests/scoped-executor.types.test.ts:44-45`, the compile-time claim *"a scope is made by
  an executor: a literal holding another id is not one"*. The forged literal `{ organizationId: other, sql:
  recordedStatement }` omits `isRetry`, so it fails to compile for that reason alone. Mutation Y2 turned
  `StatementScope` into a plain structural type with no `#` fields, so any literal with all three fields is a scope.
  `tsc --noEmit` over the package (which includes `tests/**`) still **exited 0**. The `@ts-expect-error` stayed
  satisfied, because the missing property remained an error. A probe that forged all three fields compiled under Y2
  (exit 0). At baseline the same probe was refused (exit 2, `TS2739 … missing … #organizationId, #sql, #isRetry`). So the
  guarantee was really lost, and this line did not notice.
- **C2** `scoped-executor.types.test.ts:47-48`, *"a scope is not constructible outside the executor: its class is a
  type here, not a value"*. The test imports `StatementScope` with `import type` and calls `new StatementScope(other,
  recordedStatement)` with 2 arguments, where the constructor takes 3. Mutation Y1 changed
  `export type { StatementScope };` to `export { StatementScope };`, which made the class a value any caller can import
  and construct. `tsc --noEmit` **exited 0**. The directive is satisfied by the test's own `import type` and by the
  arity, never by the export.
- **Witness for both:** none was found.
  - Y2 is type-level, so no runtime test can see it.
  - Y1 does add a runtime export. Re-applied (Y1r), it left the 10 executor files green: `Tests 276 passed (276)`.
  - `grep` found no test that enumerates the module's exports. The one `import * as persistence` (in
    `preset-library-bound.adversarial.test.ts`) reads named members only.
  - The package index re-exports `StatementScope` as `export type` (`src/index.ts:693-699`), so Y1 exposes the class
    inside the package only.
  - The whole persistence suite was not run (the dispatch forbids it): **survived, no witness in the typecheck or the
    executor family.**
- **The suggested fixes are untested.** Adding `isRetry` to the forged literal, and replacing the `new` attempt with a
  value import of correct arity, have not been run.
- **Control in the same file:** the claim at `:41` *does* fail. Mutation Y3 gave `StoreThumbnailInput` an optional
  `organizationId`, and tsc gave `tests/scoped-executor.types.test.ts(41,3): error TS2578: Unused '@ts-expect-error'
  directive.` (exit 2).

Other findings, which may be deferred: **near-duplicate 5 rows (4 measured, D4 in one direction only; 1 read)**,
**useless 1 row (read)**, **obsolete 1 row (read; `apps/web`, handed to part 2)**.

**The gate number stands on a small sample. Read it beside the coverage.** Of the 347 test files in range, 49 were run
(17 of them also read in full or in part) and 7 more were read without being run. 11 are M17's, audited at `32798061`.
**280 had triage greps only.** The coverage appendix lists every file. In the priority areas:
- **Mutated:** the scoped executor, including its context statement (X1 to X3); the job executor; the attended-pending
  check; the unattended screen; the organization id; and three test-support RLS checkers (`row-security-catalogue.ts`,
  `tenant-table-agreement.ts`, `rls-property-model.ts`). Every one of these mutations was caught.
- **Not mutated (open gaps):** `tests/support/rls-property-execution.ts`; the `later-migration-isolation.ts` refusal
  arms (only its cut-off was mutated); the migration text tests `0036` to `0055`, which were not read; and every live
  and application-role suite.

## Range and population

- **Audited range `1c0bad70..3021a3a8`**, as the dispatch set it. Population:
  `rtk proxy git diff --name-status 1c0bad70 3021a3a8 -- packages/persistence/tests packages/configurator-domain/tests`.
  - **488 paths** (254 A, 233 M, 1 D), with **84,776 lines added and 6,475 removed** (`--numstat`, summed).
  - Of these, 347 are test files and 141 are support modules.
  - The deleted path is `packages/persistence/tests/support/sent-kitchen-view-statements.ts`.
- **What the range holds besides M18.** It was not all M18 work:
  - **M17**, the corner jump: `move-across-corner.*`, `move-corner-side`, `catalogue-corner-reach`, the `corner-jump-*`
    support and the edits to `move-column*`, `qa-m15-w1-crafted-inputs`, `rejection-totality` and
    `queries/position-actions`. `32798061` is not an ancestor of `1c0bad70`, so M17 is inside the range. Its audit is
    `2026-12-09-m17-close.md`, at `32798061`, and its fix-up (`8e96deeb`) came after that audit. **This part does not
    re-audit M17.**
  - **M21/M22 W1** (`b5f2d9fc`): billing and entitlement.
  - The pricing-seams change (`fcd49ed0`) and a flaky-test fix (`9f1e96fa`).
- **Live suites.** No env file exists in the worktree, and no connection string was obtained. Every live arm skipped. The
  RLS/isolation baseline run below gave `Test Files 12 passed | 4 skipped`, `Tests 301 passed | 111 skipped`. Live and
  application-role files are judged by reading and labelled **"not mutation-proved, live"**.

### Files run (the first three rows and the domain row were baselined before mutation; the rest after restore)

| Set | Files | Result, unmutated |
| --- | --- | --- |
| Executor and attended-pending | `attended-pending-check`, `scoped-executor`, `.attempt`, `.is-retry`, `.types`, `job-scoped-executor`, `deploy-workflow-attended-order`, `migration-0054-ledger-guard` | 8 files, 107 passed |
| RLS and isolation (offline arms) | `rls-property-execution`, `rls-property-model`, `rls-property-seed`, `qa-m18-w9-{later-migration-isolation,reapply-census,rls-property-execution,rls-property-model}`, `row-security-catalogue`, `tenant-store-census`, `tenant-table-agreement`, `no-default-inserts`, `later-migration-isolation`; and four `*.application-role` files (all skipped) | 12 passed, 4 skipped; 301 passed, 111 skipped |
| Executor family (for mutations) | ten files: `scoped-executor`, `.attempt`, `.is-retry`, `qa-m18-w3-executor`, `qa-m18-w4b-executor-contract`, `qa-m18-w6a-executor-outcomes`, `qa-m18-w1b-constraint-name`, `scoped-failure-facts`, `job-scoped-executor`, `qa-m18-w3-executor-connection-leaks` | **post-restore baseline** (below) |
| Directory, fakes, screen | `organization-directory`, `qa-m18-w1-directory`, `qa-m18-w1b-invalid-organization`; `fake-translation-store`, `.cross-organization`, `qa-m18-w6b-fake-translation-store`; `migration-safety`, `.adversarial`, `.qa-7e3c.adversarial` | **Not baselined before mutation.** One post-restore run of these 9 plus the 10 executor files on the clean tree: `Test Files 19 passed (19)`, `Tests 605 passed (605)`, exit 0 |
| Domain | `tests/billing` (7), `tests/entitlement` (3), `pricing/pricing-seams`, `price-dashboard/item-usage` | **449 passed, 0 failed**. `pricing-seams` is green at `3021a3a8`; the W8a close's inherited red is gone |
| Typecheck | `tsc --project tsconfig.json --noEmit` in `packages/persistence` | exit 0, 15 s |

### Files read (in full or in the parts named)

- **In full:**
  - `attended-pending-check.test.ts` and `src/attended-pending-check.ts`;
  - `scoped-executor.types.test.ts`, `src/scoped-executor.ts` and `src/job-scoped-executor.ts`;
  - `qa-m18-w4b-census-evasion.adversarial.test.ts` and `deploy-workflow-attended-order.test.ts`;
  - `credit-ledger.property.test.ts`, `credit-rules.property.test.ts` and `cabinet-tier.test.ts`;
  - `src/billing/credit-ledger.ts`, `credit-rules.ts` and `judge-credit-entry.ts`;
  - `src/entitlement/entitlements.ts` and `cabinet-tier.ts`;
  - `tests/support/organization-predicate-check.ts`.
  - **Not opened:** `mock-payment-gateway.ts`, `payment-gateway.ts`, `mock-callback.ts` (only grepped) and
    `mock-payment-store.ts`.
- **In part:**
  - `entitlements.test.ts` (:20-96) and `entitlements.adversarial.test.ts` (:1-90, :260-319);
  - `later-migration-isolation.test.ts` (:18-44, :89-105, :240-320, :360-445);
  - `qa-m18-w9-later-migration-isolation.adversarial.test.ts` (:1-120, :295-340);
  - `qa-m18-w9-reapply-census.adversarial.test.ts` (:1-140);
  - `live-suite-census.test.ts` (:1-140, the preset rows);
  - `tests/support/test-organizations.ts` (:20-45) and `neon-staff-preset-world.ts` (:85-160);
  - `neon-staff-preset-store.cross-organization.live.test.ts` (:95-140, :185-205);
  - `neon-preset-order.adversarial.live.test.ts` (:383-440);
  - `qa-m18-w5-cross-linked-rows.live.adversarial.test.ts` (:355-376, :394-402, :462-510);
  - `rls-organization-isolation.application-role.test.ts` (:100-130, and grep hits elsewhere);
  - `tests/support/row-security-catalogue.ts` (:184-290), `tenant-table-agreement.ts` (:40-92) and
    `rls-property-model.ts` (:261-300, :413-433);
  - `rls-property-model.test.ts`, `tenant-store-census`, `s4-gate-predicate-census`, `tenant-table-agreement` and
    `no-default-inserts`: titles and floors only;
  - `statement-organization-rule.ts` (:1-46).
- **Not opened:** `row-security-catalogue.test.ts` and `qa-m18-w9-rls-property-model.adversarial.test.ts`. They were
  run, and they reddened under the R and K mutations below.
- **Triage greps over all 347 test files:** `it.fails`/`skip`/`only`, weak matchers, early returns and continues, and
  `f(x)` compared with `f(x)`.

## Verdict table

| Category | Rows | Measured | Read |
| --- | --- | --- | --- |
| **Cannot fail** | **2** | 2 | 0 |
| Near-duplicate | 5 | 4 (D4 one direction only) | 1 |
| Obsolete | 1 | 0 | 1 (`apps/web`, handed on) |
| Useless | 1 | 0 | 1 |

## Cannot fail

| # | File and line | Claim | Cases | Proof | Why | Status |
| --- | --- | --- | --- | --- | --- | --- |
| C1 | `packages/persistence/tests/scoped-executor.types.test.ts:44-45` | "a scope is made by an executor: a literal holding another id is not one" | 1 compile-time attempt | **Measured.** Y2 (scope made a structural type) gave tsc exit 0. A full-field forge compiled under Y2 and was refused at baseline (TS2739) | The literal omits `isRetry`, so it is refused whether or not a scope can be forged. Shape: a fixture that does not isolate the rule | |
| C2 | same file `:47-48` | "a scope is not constructible outside the executor: its class is a type here, not a value" | 1 compile-time attempt | **Measured.** Y1 (`export type {…}` to `export {…}`) gave tsc exit 0 | The error comes from the test's own `import type` and from a 2-argument call to a 3-argument constructor, not from the export. Same shape | |

## Near-duplicates

| # | File and line | Twin (keep) | Proof | Keep note | Status |
| --- | --- | --- | --- | --- | --- |
| D1 | `configurator-domain/tests/entitlement/cabinet-tier.test.ts:16` (each insertable id has a tier) and `:23` (no stray id) | `entitlements.adversarial.test.ts:265` "declares exactly the insertable catalogue rows, in both directions" | **Measured.** T1 (stray `"stray-row"`) reddened `:23` and the keep. T2 (drop `fridge-free`) reddened `:16` and the keep | The keep went red under both | |
| D2 | `entitlements.test.ts:31` and `:40` (each insertable row usable by free and unrestricted) | `entitlements.adversarial.test.ts:36` "%s opens every insertable catalogue row" | **Measured.** T2 reddened all four (two ids from `:31`/`:40`, two from `:36`). Same inputs and call; the keep's `refused == []` implies each case (rule d) | The keep went red | |
| D3 | `entitlements.test.ts:72` "allows a premium tier to the unrestricted organization", `:76` "…to entitlements that unlock it", `:89` (basic for nothing-unlocked); `entitlements.adversarial.test.ts:57`, `:61`, `:47`, `:51` | `entitlements.adversarial.test.ts:74` "agrees with the unlocked set for every tier and every subset" (subsets `[]`, `[basic]`, `[premium]`, all; every tier) | **Measured.** N3 (premium never granted) reddened `:72`, `:76`, `:82`, adversarial `:61` and the keep. N4 (basic not automatic) reddened `:89`, adversarial `:47`, `:51` and the keep. `:61` and `:76` are the same call apart from a frozen array | The keep went red under both | |
| D4 | `persistence/tests/qa-m18-w9-later-migration-isolation.adversarial.test.ts:332` "holds a file with version 56 to the rule but not one at 55 or below" | `later-migration-isolation.test.ts:407` and `:416` | **Measured, in one direction only.** C1′ (`LAST_UNCHECKED_VERSION` 55 to 56, in the support module) reddened `:416` and `:332`. The opposite direction (55 to 54) was not run | `:416` went red. `:407` not separately proved | |
| D5 | `qa-m18-w9-later-migration-isolation.adversarial.test.ts:56` "a CTE-prefixed delete with no organization in its where" | `later-migration-isolation.test.ts:278`, the same SQL byte for byte, asserting the exact finding | **Read.** The keep's exact `["delete-without-organization","designs"]` implies the twin's count > 0 over identical input (rule d). C1′ reddened both, but that mutation is not the shared rule | By reading | |

## Obsolete

| # | File and line | Proof | Why | Status |
| --- | --- | --- | --- | --- |
| O1 | `apps/web/tests/app/api/account/organization-gate-sign-in-register-reset-verify.test.ts:470`, `it.fails("sends no mail at all")` (the Q9 item), and its describe at `:439` | **Read; `apps/web` is part 2's scope.** | Q9 was ruled moot: `0048`'s per-organization e-mail key makes the premise (A's insert reads B's address as taken) unreachable. The describe reaches it only through a `vi.spyOn(...).mockResolvedValueOnce({kind:"address-taken"})`, so the `it.fails` keeps failing by construction (W8a-22 recorded that it still fails). By the Q9 ruling it protects nothing. **Handed to part 2** to settle by mutation and delete with the recorded reason | |

## Useless

| # | File and line | Proof | Why | Status |
| --- | --- | --- | --- | --- |
| U1 | `configurator-domain/tests/entitlement/entitlements.adversarial.test.ts:313` "answers the same tier on repeated calls for every insertable row" | **Read.** T2 reddened it, but only because `cabinetTierOf` threw at the first `expect` for the dropped id, not through determinism | `expect(cabinetTierOf(x)).toBe(cabinetTierOf(x))` compares one call with another over a frozen record. Only a stateful mutant could redden the clause its title names. Its "throws for a missing id" effect is implied by `entitlements.adversarial.test.ts:265`, and its "the tier is a declared tier" clause by `cabinet-tier.test.ts:33` | |

## Items M18 recorded for this audit

- **Clean-code 3, 7 and 10** (W8a plan §14): a per-table valid-row builder, one job-count support module, and splitting
  the rehearsal file. These are **structural, not findings in any category here.** None makes a test unable to fail. They
  may be deferred under Amendment A, and this report does not do them.
- **The Q9 `it.fails`**: it is in `apps/web`, so see O1 (handed to part 2).
- **The four census-evasion `it.fails`** (`qa-m18-w4b-census-evasion.adversarial.test.ts:42, :56, :70, :82`) and the
  five lexical-limit ones (`later-migration-isolation.test.ts:381, :392`;
  `qa-m18-w9-later-migration-isolation.adversarial.test.ts:308, :316, :324`). **Measured, cleared.** An `it.fails`
  passes on any throw. A probe ran each fixture through the same functions and printed:
  `{"e1":[],"e2":[],"e3":[],"e4":[],"l1":[],"l2":[],"w1":0,"w2":0,"w3":0}`. So each fails on its assertion, not on an
  error, and each would turn red the day its gap closes. Keep all nine.
- **Whether the two preset files' census lock can be `shared`** (`neon-staff-preset-store.cross-organization.live.test.ts`,
  `qa-m18-w6b-presets.live.adversarial.test.ts`). **By reading, not mutation-proved, live: yes, `shared` is enough**,
  on four conditions read at `3021a3a8`:
  - **(a) Rows.** Every row they write is under two organizations made by `createTestOrganizations`, with ids of 3 or
    more and a per-suite slug marker. `removeMarkedOrganizations` names only that marker and ids of 3 or more, so another
    suite's sweep cannot take their organizations.
  - **(b) Counts.** Their counts (`liveCount`, `staffRowsLeftOver`) filter on `organization_id`, and so do the row locks
    (`for update … where organization_id = $1`, at `:110`, `:128` and w6b `:380`).
  - **(c) Neighbours.** The other shared files that write presets (`neon-preset-order*.live`,
    `neon-preset-repository.cross-organization.live`, the W7 job files) cannot collide with them under the
    per-organization `presets_organization_sort_position_unique`. The files that count every preset in the table
    (`neon-preset-library-bound*`, `neon-staff-preset-store.live`, `qa-m13-w1b…`, `neon-staff-preset-delete.live`) stay
    `exclusive`, and an exclusive holder never runs beside a shared one.
  - **(d) Migrations.** `runMigrations` in `beforeAll` already appears in 10+ shared files.
  - **(e) The shared re-run of `0031` cannot reach them.** `neon-preset-order.adversarial.live.test.ts` (shared) does
    re-run `0031`, the migration that re-creates the global `presets_sort_position_unique` (W8a D3). But it does so at
    `:383-440`: in a scratch schema created inside one transaction that is always rolled back, with `search_path` set to
    that schema alone and asserted, on a `presets` table built from `0011`. Nothing reaches `public`. Its census reason,
    "re-runs migration 0031 (additive, idempotent)", undersells this and could be reworded. No other shared file applies
    `0031` (`grep "0031"` over shared files: the other two hits are comments). `migrate.test.ts`, which re-applies every
    file, is `exclusive`.
  - **(f) Locks and isolation.** The cross-organization file's lock holder and probe
    (`neon-staff-preset-store.cross-organization.live.test.ts:99-140`) lock only `organization_id = $1` rows of its own
    organization. Its isolation-level arm (`:185-205`) reads `current_setting('transaction_isolation')` inside its own
    executor's transaction. Neither depends on another file being absent.
  - **Two caveats.** First, a move or delete renumbers per organization only because production says so (W6b's
    statements, reviewed). If a statement renumbered the whole table, a shared run would expose it as a flake rather than
    a clean red. Second, the switch must land with the census rows' reasons rewritten, and the coordinator should run
    the two files in the non-exclusive partition once on a live database. That run is the measurement this audit cannot
    make.
- **Backlog 398** (e2e leftovers) and **401** (staff API census): `apps/web`/e2e, so handed to part 2.
- **Backlog 399(d)** (enrol opener-calling files as database-reaching): a census design change, not a test that cannot
  fail. Left in the backlog.
- **Backlog 400** (lines over 120 characters): style only, deferrable. Not counted here.
- **Backlog 402** (W9-4's lexical limits): confirmed by the probe above for do, merge, copy, `is not null` and
  `update … from`. The other listed limits (truncate, `create table` inside `do`, a second permissive policy) have no
  `it.fails` record. That is acceptable: W9-3's catalogue comparators are the stated net.
- **Backlog 403** (`prepareSeedReapplyOn` exported without a URL guard): its callers are offline drivers in
  `migration-ledger-probe.test.ts:361-499`, and the census at `:713-734` counts it. This is a hardening item, not a
  test-audit finding.
- **Backlog 404 to 406:** operational and process items. Nothing to audit.
- **Backlog 407** (W5 race test counted an organization-2 row). **By reading, not mutation-proved, live: the exposure is
  confirmed in the source. Where the organization-2 row came from was not identified.**
  - `qa-m18-w5-cross-linked-rows.live.adversarial.test.ts:491-497` selects `staff_change_digest_rounds where day_key =
    ${day}` and asserts `toHaveLength(2)`, with no `organization_id` filter.
  - Two more selects have the same shape: `:360-368` (`rounds … where day_key = ${day}`, `toEqual({[a]:2,[b]:1})` and
    `toHaveLength(2)`), and `:395-401` (`staff_change_digest_entries where day_key = ${day}`, `toEqual([` one entry `])`).
  - The file's own comment at `:42` says "no assertion is a whole-table figure". These are whole-day figures across every
    organization.
  - **Fix direction:** add `and organization_id in (a, b)` to all three selects. This is a false red, not a test that
    cannot fail, so it may be deferred.

## Measured instrument limits (not rows; recorded so they are not raised again)

These were found by probe, not by mutating production. `grep` over `src/*statements*.ts` for an
`organization_id = ${…}` line that is not a `where`/`and`/`on`/qualified predicate found none, and `grep` over
`src/*.ts` for `using <tenant table>` found none. Both greps are single-line, so a `set` list or a `using` split across
lines could escape them. On that evidence, and no more, no production statement has either shape today.

- `tests/support/organization-predicate-check.ts` (`tenantTablesWithoutOrganization`) accepts an update whose only
  `organization_id` equality is in its **`set`** clause. For `update designs set organization_id = $1 where id = $2`
  the probe printed `checkSetOnly: []`. `statement-organization-rule.ts` refuses the same statement:
  `ruleSetOnly.violations: ["designs (as designs) has no designs.organization_id = <the organization> predicate"]`.
  The module's own doc comment says a table read or updated needs the equality "inside the sub-select that names it",
  but the `set` clause is accepted all the same.
- Neither instrument counts a tenant table named after **`using`** in a delete. For
  `delete from designs d using presets p where d.organization_id = $1 and p.id = d.id` the probe printed
  `checkDelUsing: []` and `ruleDelUsing: {referenceCount: 1, violations: []}`.
- Suggested for the backlog: either a synthetic refusal for each shape, or a stated limit in each module.

## Candidates raised and cleared (measured unless marked)

Each mutation was applied in this worktree from a byte copy, run, and restored as its own command, and `cmp` reported
the copy identical each time.

| Id | File, mutation | Files run | Result |
| --- | --- | --- | --- |
| A1 | `src/attended-pending-check.ts`: absent ledger → `[]` | `attended-pending-check.test.ts` | 2 red ("returns every attended file … for an absent ledger", "refuses with every attended file named for an absent ledger") |
| E1 | `src/scoped-executor.ts`: drop `reply.length !== statementCount + 1` | executor family (10 files) | 2 red, in `qa-m18-w3-executor.adversarial` ("…a result short or a result long", "…a statement that was never sent") |
| E2 | constraint-name pattern → `true` | executor family | 15 red (`scoped-executor.test.ts` ×3, `qa-m18-w1b-constraint-name` ×12) |
| E3 | `unavailable` → `database` | executor family | 64 red |
| J1 | `src/job-scoped-executor.ts`: echo check ignores the value | `job-scoped-executor.test.ts` | 7 red |
| J2 | drop the sticky refusal | same | 2 red |
| J3 | guard failure recognised without its marker | same | 1 red ("does not read an integer cast of other text as a mismatch") |
| O1′ | `src/organization-directory.ts`: `value < 1` → `value < 0` | directory set and executor tests | 9 red |
| F1 | `src/fake-translation-store.ts`: versions filter not by organization | three translation fake files | 14 red |
| F2 | audit filter not by organization | same | 2 red |
| U1′ | `src/migration-safety.ts`: drop "listed file that clears" | screen set (4 files) | 1 red |
| U2′ | drop "listed name without a file" | same | 2 red |
| B1 | `judge-credit-entry.ts`: spend `>` → `>=` | `tests/billing`, `tests/entitlement` | 4 red |
| B2 | reversal `>` → `>=` | same | 5 red |
| B8 | drop `ALREADY_REVERSED` | same | 3 red |
| B9 | drop `INVALID_KIND` | same | 2 red |
| P1 | spend allowed past the balance by 1e9 | `credit-ledger.property.test.ts` | red (seed 1891074943) |
| P2 | `balanceAfter` = the balance before the append | same | red (seed 1102973378). The "balanceOf equals running balanceAfter" clause is not a same-source comparison |
| N1 | `entitlements.ts`: `canUseTier` ignores the unlocked set | `tests/entitlement` | 6 red |
| N2 | `canUse` ignores the build id's tier | same | 21 red, all on unknown-id throws. **Gap, not a row:** every catalogue row is `basic`, so no test can see `canUse` map a premium id, and none claims to |
| T1, T2 | `cabinet-tier.ts`: stray row; dropped row | same | 3 red; 9 red (see D1, D2) |
| S1 | `billing/mock-callback.ts`: `amountMinor: 4500` literal | `pricing-seams.test.ts` | 1 red ("assigns no minor-unit field a number anywhere under billing/") |
| C1′ | `tests/support/later-migration-isolation.ts`: cut-off 55 → 56 | both later-migration files | 66 red (see D4) |
| Y3 | `design-thumbnail-statements.ts`: optional `organizationId` on the input (type only) | package `tsc` | exit 2, TS2578 at `scoped-executor.types.test.ts(41,3)`: the `:41` claim is sound |
| X1 | `scoped-executor.ts`: `set_config(…, true)` → `false` (session-wide) | executor family | 5 red (`scoped-executor.test.ts` ×3, `job-scoped-executor` ×2) |
| X2 | context statement sent last | same | 7 red |
| X3 | context statement omitted when `isRetry` | same | 10 red (`scoped-executor`, `.is-retry`, `qa-m18-w3-executor`, `job-scoped-executor`) |
| A2 | `attended-pending-check.ts`: pending verdict exits 0 | `attended-pending-check.test.ts` | 3 red |
| R1 to R6 | `tests/support/row-security-catalogue.ts`: forced check off; second-policy check off; with-check expectation dropped; unlisted-with-RLS off; policy-on-unlisted off; default check off | `row-security-catalogue.test.ts`, `qa-m18-w9-later-migration-isolation.adversarial.test.ts` | each red: 3, 2, 2, 1, 1, 5 |
| G1 to G4 | `tests/support/tenant-table-agreement.ts`: exclusion filter drops all; platform filter drops all; nullable check off; type check off | `tenant-table-agreement.test.ts` | each red: 4, 2, 1, 1 |
| K1 to K3 | `tests/support/rls-property-model.ts`: bystander digest check off; foreign ids under A ignored; bystander viewpoint check off | `rls-property-model.test.ts`, `qa-m18-w9-rls-property-model.adversarial.test.ts` | each red: 2, 2, 1 |
| N3, N4 | `entitlements.ts`: premium never granted; basic not automatic | `tests/entitlement` | 7 red; 4 red (see D3) |
| Y1r | Y1 re-applied | executor family (runtime) | **0 red**, 276 passed (see C2) |

**Read and cleared:**

- `later-migration-isolation.test.ts:440`, "hold no hole after 0055". The population is empty today (the newest file is
  `0055`). It is a forward tripwire whose title says so, and the cut-off-0 sweep of the real files beside it proves the
  reader works.
- `deploy-workflow-attended-order.test.ts`: a text scan of `deploy.yml`, licensed by its stated reason (the workflow
  cannot run offline). Each ordering assertion is red when its step is absent.
- `rls-property-model.test.ts`, `qa-m18-w9-rls-property-model`, and the `tenant-table-agreement` and
  `row-security-catalogue` self-tests: rule (a) controls on test-support instruments. They are cleared by the K, G and R
  mutations above, not by reading: two of the four files were never opened. `rls-property-model.test.ts:711` states a
  floor per arm.
- `rls-organization-isolation.application-role.test.ts:100-125`: each "no context counts none" sits beside an owner
  control and a per-table `> 0` planted floor. **Not mutation-proved, live.**

## How it was measured

- Runner: `npx vitest run --reporter=verbose <files>`, one invocation per mutation, never the package suite. Logs are in
  the session scratchpad.
- Mutation discipline: a byte copy, then an exact-string replace that refuses unless the old text occurs exactly once,
  then the run, then a restore as its own command, then `cmp`. Only one file was mutated at a time.
- What was not mutated: no migration, no INSERT/UPDATE/DELETE text, no statement builder's SQL and no Neon store.
- What was: the executor's context `select set_config(…)` (X1 to X3), which is a `select`, run where no database is
  reachable. Y3, a type-only edit to a statement module, changed no emitted SQL. Test-support checkers were mutated as
  the instruments under test (R, G, K, C1′).
- Probe 1 (it.fails fixtures): quoted above. Probe 2 (instruments): quoted above. Probe 3 (forge): under Y2, `tsc` exit 0.
  At baseline, `tsc` exit 2 with `tests/zz-m18audit-forge-probe.ts(5,14): error TS2739: Type '{ organizationId:
  OrganizationId; sql: StatementTag<RecordedStatement>; isRetry: false; }' is missing the following properties from
  type 'StatementScope<RecordedStatement>': #organizationId, #sql, #isRetry`.

## Limits

- **A file with no row is not proven clean.** Of 347 test files, 49 were run and 7 more were read without running (appendix). **Not
  looked at beyond triage greps:**
  - most of the ~150 `neon-*`, `fake-*` and `*-statements` files that M18 edited for organization plumbing;
  - the `qa-m18-w1*`, `w3`, `w4a`, `w4b`, `w5`, `w6a`, `w6b` and `w8a/b` adversarial files not named above;
  - the migration text tests `0036` to `0055`, which read SQL that may not be mutated, so they are "by reading" at best
    and were not read;
  - the runbook text tests (`m18-*-runbook`, `qa-m18-w7-runbook-preset-insert`, `qa-m18-w8b-runbook-sql-shape`);
  - `application-role-privileges.test.ts` (4,000+ lines; its `resolves.toBeDefined()` arms are live);
  - `mock-payment-gateway*.test.ts` (1,394 lines);
  - the M17 domain files, which were audited at `32798061`.
- **Not run, by constraint:** any live or application-role arm, the persistence suite as a whole, Playwright, a dev
  server and `ci:local`. No survivor got a whole-suite witness. C1 and C2 are type-level, and the package typecheck,
  which covers all of `tests/**`, is their witness run.
- **Not mutated, by rule:** migrations, DML text, statement builders' SQL and the Neon stores.
- **Not mutated, for time (open gaps):** `tests/support/rls-property-execution.ts`, the `later-migration-isolation.ts`
  refusal arms, `raw-opener-scanner.ts`, `live-suite-census-scanner.ts` and `organization-predicate-check.ts` (probed,
  not mutated).
- The procedure (ADR 0152) is still young, and this is one agent's sample of a large range, not a census of it.
- **The next audit's baseline** for these two packages would be `3021a3a8`. Caveat: an incremental audit from there
  never revisits the 280 files that had triage greps only. Their audit is **owed**, either as a named follow-up scope or
  as a full pass of the M18 persistence tests that the coordinator asks for in words.

## Appendix: coverage by file (generated by script from the scope list)

"run" means the file was executed at least once in this worktree. "read" is as listed under *Files read*. "triage greps
only" means the file was searched by pattern and not opened.

| File | Coverage |
| --- | --- |

| `packages/configurator-domain/tests/billing/credit-ledger.adversarial.test.ts` | run |
| `packages/configurator-domain/tests/billing/credit-ledger.model.adversarial.test.ts` | run |
| `packages/configurator-domain/tests/billing/credit-ledger.property.test.ts` | run; read in full |
| `packages/configurator-domain/tests/billing/credit-ledger.test.ts` | run |
| `packages/configurator-domain/tests/billing/credit-rules.property.test.ts` | run; read in full |
| `packages/configurator-domain/tests/billing/mock-payment-gateway.adversarial.test.ts` | run |
| `packages/configurator-domain/tests/billing/mock-payment-gateway.test.ts` | run |
| `packages/configurator-domain/tests/catalogue-corner-reach.test.ts` | M17, audited at 32798061 |
| `packages/configurator-domain/tests/commands/move-across-corner.adversarial.test.ts` | M17, audited at 32798061 |
| `packages/configurator-domain/tests/commands/move-across-corner.checkers.test.ts` | M17, audited at 32798061 |
| `packages/configurator-domain/tests/commands/move-across-corner.property.test.ts` | M17, audited at 32798061 |
| `packages/configurator-domain/tests/commands/move-across-corner.resite.adversarial.test.ts` | M17, audited at 32798061 |
| `packages/configurator-domain/tests/commands/move-column.property.test.ts` | M17, audited at 32798061 |
| `packages/configurator-domain/tests/commands/move-column.test.ts` | M17, audited at 32798061 |
| `packages/configurator-domain/tests/commands/move-corner-side.test.ts` | M17, audited at 32798061 |
| `packages/configurator-domain/tests/commands/qa-m15-w1-crafted-inputs.test.ts` | M17, audited at 32798061 |
| `packages/configurator-domain/tests/commands/rejection-totality.test.ts` | M17, audited at 32798061 |
| `packages/configurator-domain/tests/entitlement/cabinet-tier.test.ts` | run; read in full |
| `packages/configurator-domain/tests/entitlement/entitlements.adversarial.test.ts` | run; read in part |
| `packages/configurator-domain/tests/entitlement/entitlements.test.ts` | run; read in part |
| `packages/configurator-domain/tests/price-dashboard/item-usage.test.ts` | run (baseline only) |
| `packages/configurator-domain/tests/pricing/pricing-seams.test.ts` | run; read in part |
| `packages/configurator-domain/tests/queries/position-actions.test.ts` | M17, audited at 32798061 |
| `packages/persistence/tests/account-email-change-statements.test.ts` | triage greps only |
| `packages/persistence/tests/account-kitchen-statements.test.ts` | triage greps only |
| `packages/persistence/tests/account-statements.test.ts` | triage greps only |
| `packages/persistence/tests/append-price-version-for-tests.test.ts` | triage greps only |
| `packages/persistence/tests/append-translation-version-for-tests.test.ts` | triage greps only |
| `packages/persistence/tests/application-role-privileges.test.ts` | triage greps only |
| `packages/persistence/tests/attended-pending-check.test.ts` | run; read in full |
| `packages/persistence/tests/backup-restore-round-trip.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/configuration-statements.test.ts` | triage greps only |
| `packages/persistence/tests/connection-facts.test.ts` | triage greps only |
| `packages/persistence/tests/connection-url-sites.test.ts` | triage greps only |
| `packages/persistence/tests/contact-submission-statements.test.ts` | triage greps only |
| `packages/persistence/tests/count-contact-submissions-for-tests.live.test.ts` | triage greps only |
| `packages/persistence/tests/count-contact-submissions-for-tests.test.ts` | triage greps only |
| `packages/persistence/tests/count-csp-reports-for-tests.live.test.ts` | triage greps only |
| `packages/persistence/tests/count-csp-reports-for-tests.test.ts` | triage greps only |
| `packages/persistence/tests/csp-report-statements.test.ts` | triage greps only |
| `packages/persistence/tests/dashboard-contract-support.rival-of.test.ts` | triage greps only |
| `packages/persistence/tests/dashboard-contracts-leave-the-catalogue.test.ts` | triage greps only |
| `packages/persistence/tests/delete-contact-submissions-for-tests.live.test.ts` | triage greps only |
| `packages/persistence/tests/delete-contact-submissions-for-tests.test.ts` | triage greps only |
| `packages/persistence/tests/delete-csp-reports-for-tests.live.test.ts` | triage greps only |
| `packages/persistence/tests/delete-csp-reports-for-tests.test.ts` | triage greps only |
| `packages/persistence/tests/delete-designs-for-tests.test.ts` | triage greps only |
| `packages/persistence/tests/delete-rate-limit-counters-for-tests.live.test.ts` | triage greps only |
| `packages/persistence/tests/delete-rate-limit-counters-for-tests.test.ts` | triage greps only |
| `packages/persistence/tests/deploy-workflow-attended-order.test.ts` | run; read in full |
| `packages/persistence/tests/design-export-names-designs-alone.test.ts` | triage greps only |
| `packages/persistence/tests/design-restore-file-refusal.test.ts` | triage greps only |
| `packages/persistence/tests/design-row-source.statements.test.ts` | triage greps only |
| `packages/persistence/tests/design-row-source.test.ts` | triage greps only |
| `packages/persistence/tests/fake-account-email-change.two-organizations.test.ts` | triage greps only |
| `packages/persistence/tests/fake-account-kitchen-store.notes.test.ts` | triage greps only |
| `packages/persistence/tests/fake-account-kitchen-store.test.ts` | triage greps only |
| `packages/persistence/tests/fake-account-store.test.ts` | triage greps only |
| `packages/persistence/tests/fake-account-store.two-organizations.test.ts` | triage greps only |
| `packages/persistence/tests/fake-catalogue-availability-store.test.ts` | triage greps only |
| `packages/persistence/tests/fake-configuration-repository.client-marks.test.ts` | triage greps only |
| `packages/persistence/tests/fake-configuration-repository.test.ts` | triage greps only |
| `packages/persistence/tests/fake-contact-submission-store.test.ts` | triage greps only |
| `packages/persistence/tests/fake-csp-report-store.test.ts` | triage greps only |
| `packages/persistence/tests/fake-dashboard-support.organization-stamp.test.ts` | triage greps only |
| `packages/persistence/tests/fake-design-claim-repository.test.ts` | triage greps only |
| `packages/persistence/tests/fake-design-thumbnail-store.test.ts` | triage greps only |
| `packages/persistence/tests/fake-held-designs.test.ts` | triage greps only |
| `packages/persistence/tests/fake-kitchen-change-store.test.ts` | triage greps only |
| `packages/persistence/tests/fake-kitchen-defaults-store.test.ts` | triage greps only |
| `packages/persistence/tests/fake-preset-repository.bound-import.test.ts` | triage greps only |
| `packages/persistence/tests/fake-preset-repository.cross-organization.test.ts` | triage greps only |
| `packages/persistence/tests/fake-price-book-store.test.ts` | triage greps only |
| `packages/persistence/tests/fake-price-notice-store.test.ts` | triage greps only |
| `packages/persistence/tests/fake-profile-fill.test.ts` | triage greps only |
| `packages/persistence/tests/fake-rate-limit-store.test.ts` | triage greps only |
| `packages/persistence/tests/fake-sent-kitchen-view-repository.test.ts` | triage greps only |
| `packages/persistence/tests/fake-session-store.find-live-without-retry.test.ts` | triage greps only |
| `packages/persistence/tests/fake-session-store.two-organizations.test.ts` | triage greps only |
| `packages/persistence/tests/fake-staff-audit-store.test.ts` | triage greps only |
| `packages/persistence/tests/fake-staff-kitchen-actions-store.test.ts` | triage greps only |
| `packages/persistence/tests/fake-staff-kitchen-reader.test.ts` | triage greps only |
| `packages/persistence/tests/fake-staff-preset-store.cross-organization.test.ts` | triage greps only |
| `packages/persistence/tests/fake-translation-store.cross-organization.test.ts` | run |
| `packages/persistence/tests/fake-translation-store.test.ts` | run |
| `packages/persistence/tests/find-write-token-hashes-for-tests.live.test.ts` | triage greps only |
| `packages/persistence/tests/find-write-token-hashes-for-tests.test.ts` | triage greps only |
| `packages/persistence/tests/job-scoped-executor.live.test.ts` | triage greps only |
| `packages/persistence/tests/job-scoped-executor.test.ts` | run |
| `packages/persistence/tests/later-migration-isolation.test.ts` | run; read in part |
| `packages/persistence/tests/ledger-forget-floor.test.ts` | triage greps only |
| `packages/persistence/tests/live-suite-census-scanner.test.ts` | triage greps only |
| `packages/persistence/tests/live-suite-census.test.ts` | read in part |
| `packages/persistence/tests/m18-break-glass-runbook.test.ts` | triage greps only |
| `packages/persistence/tests/m18-contract-preflight-text.test.ts` | triage greps only |
| `packages/persistence/tests/m18-deploy-order-runbook.test.ts` | triage greps only |
| `packages/persistence/tests/m18-rehearsal-plants.ordinals.test.ts` | triage greps only |
| `packages/persistence/tests/m18-rehearsal-statement-texts.test.ts` | triage greps only |
| `packages/persistence/tests/migrate.test.ts` | triage greps only |
| `packages/persistence/tests/migration-0008-text.test.ts` | triage greps only |
| `packages/persistence/tests/migration-0029-runbook.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/migration-0034-0035-text.test.ts` | triage greps only |
| `packages/persistence/tests/migration-0036-text.test.ts` | triage greps only |
| `packages/persistence/tests/migration-0037-0042-text.test.ts` | triage greps only |
| `packages/persistence/tests/migration-0043-0047-text.test.ts` | triage greps only |
| `packages/persistence/tests/migration-0048-0053-rehearsal.live.test.ts` | triage greps only |
| `packages/persistence/tests/migration-0048-0053-text.test.ts` | triage greps only |
| `packages/persistence/tests/migration-0051-0052-foreign-keys.application-role.test.ts` | triage greps only |
| `packages/persistence/tests/migration-0051-0052-foreign-keys.live.test.ts` | triage greps only |
| `packages/persistence/tests/migration-0054-catalogue.live.test.ts` | triage greps only |
| `packages/persistence/tests/migration-0054-ledger-guard.test.ts` | run |
| `packages/persistence/tests/migration-0054-text.test.ts` | triage greps only |
| `packages/persistence/tests/migration-0055-text.test.ts` | triage greps only |
| `packages/persistence/tests/migration-files.test.ts` | triage greps only |
| `packages/persistence/tests/migration-ledger-probe.test.ts` | triage greps only |
| `packages/persistence/tests/migration-safety.test.ts` | run |
| `packages/persistence/tests/migration-target-cli.test.ts` | triage greps only |
| `packages/persistence/tests/migration-target.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/migration-target.test.ts` | triage greps only |
| `packages/persistence/tests/neon-account-email-change.two-organizations.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-account-kitchen-store.notes.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-account-kitchen-store.statements.test.ts` | triage greps only |
| `packages/persistence/tests/neon-account-kitchen-store.thumbnail-delete.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-account-kitchen-store.two-organizations.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-account-store.fill-profile.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-account-store.statements.test.ts` | triage greps only |
| `packages/persistence/tests/neon-account-store.two-organizations.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-catalogue-availability-store.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-catalogue-availability-store.statements.test.ts` | triage greps only |
| `packages/persistence/tests/neon-configuration-repository.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/neon-configuration-repository.editable.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/neon-configuration-repository.editable.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-configuration-repository.editable.test.ts` | triage greps only |
| `packages/persistence/tests/neon-configuration-repository.repeat-policy.test.ts` | triage greps only |
| `packages/persistence/tests/neon-configuration-repository.revision-migration.test.ts` | triage greps only |
| `packages/persistence/tests/neon-configuration-repository.test.ts` | triage greps only |
| `packages/persistence/tests/neon-configuration-repository.two-organizations.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-contact-submission-store.driver.test.ts` | triage greps only |
| `packages/persistence/tests/neon-contact-submission-store.test.ts` | triage greps only |
| `packages/persistence/tests/neon-csp-report-store.driver.test.ts` | triage greps only |
| `packages/persistence/tests/neon-csp-report-store.test.ts` | triage greps only |
| `packages/persistence/tests/neon-design-thumbnail-store.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-design-thumbnail-store.statements.test.ts` | triage greps only |
| `packages/persistence/tests/neon-kitchen-change-store.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-kitchen-change-store.statements.test.ts` | triage greps only |
| `packages/persistence/tests/neon-kitchen-defaults-store.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/neon-kitchen-defaults-store.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-kitchen-defaults-store.statements.test.ts` | triage greps only |
| `packages/persistence/tests/neon-kitchen-usage-reader.abort-retry.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/neon-kitchen-usage-reader.abort.test.ts` | triage greps only |
| `packages/persistence/tests/neon-kitchen-usage-reader.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/neon-kitchen-usage-reader.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-kitchen-usage-reader.migration-failure.test.ts` | triage greps only |
| `packages/persistence/tests/neon-kitchen-usage-reader.parity.test.ts` | triage greps only |
| `packages/persistence/tests/neon-kitchen-usage-reader.statements.test.ts` | triage greps only |
| `packages/persistence/tests/neon-kitchen-usage-reader.walk.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/neon-organization-directory-misconfigured.test.ts` | triage greps only |
| `packages/persistence/tests/neon-organization-directory.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-organization-directory.test.ts` | triage greps only |
| `packages/persistence/tests/neon-preset-library-bound.adversarial.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-preset-library-bound.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-preset-order.adversarial.live.test.ts` | read in part |
| `packages/persistence/tests/neon-preset-order.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-preset-repository.cross-organization.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-preset-repository.executor.test.ts` | triage greps only |
| `packages/persistence/tests/neon-price-book-store.deletion-guard.statements.test.ts` | triage greps only |
| `packages/persistence/tests/neon-price-book-store.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-price-book-store.organization.statements.test.ts` | triage greps only |
| `packages/persistence/tests/neon-price-book-store.statements.test.ts` | triage greps only |
| `packages/persistence/tests/neon-price-notice-store.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/neon-price-notice-store.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-price-notice-store.statements.test.ts` | triage greps only |
| `packages/persistence/tests/neon-rate-limit-store.test.ts` | triage greps only |
| `packages/persistence/tests/neon-rate-limit-totals.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-session-store.find-live-without-retry.real-driver.test.ts` | triage greps only |
| `packages/persistence/tests/neon-session-store.find-live-without-retry.test.ts` | triage greps only |
| `packages/persistence/tests/neon-session-store.two-organizations.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-staff-audit-store.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-staff-audit-store.statements.test.ts` | triage greps only |
| `packages/persistence/tests/neon-staff-kitchen-actions-store.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-staff-kitchen-actions-store.statements.test.ts` | triage greps only |
| `packages/persistence/tests/neon-staff-kitchen-reader.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-staff-kitchen-reader.statements.test.ts` | triage greps only |
| `packages/persistence/tests/neon-staff-preset-delete.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-staff-preset-store.cross-organization.live.test.ts` | read in part |
| `packages/persistence/tests/neon-staff-preset-store.executor.test.ts` | triage greps only |
| `packages/persistence/tests/neon-staff-preset-store.live-content-migration.test.ts` | triage greps only |
| `packages/persistence/tests/neon-staff-preset-store.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-staff-preset-store.statements.test.ts` | triage greps only |
| `packages/persistence/tests/neon-translation-store.cross-organization.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-translation-store.executor.test.ts` | triage greps only |
| `packages/persistence/tests/neon-translation-store.live.test.ts` | triage greps only |
| `packages/persistence/tests/neon-translation-store.statements.test.ts` | triage greps only |
| `packages/persistence/tests/no-default-inserts.test.ts` | run; read in part |
| `packages/persistence/tests/no-default.application-role.test.ts` | run |
| `packages/persistence/tests/no-default.live.test.ts` | triage greps only |
| `packages/persistence/tests/organization-directory.test.ts` | run |
| `packages/persistence/tests/preset-finish.test.ts` | triage greps only |
| `packages/persistence/tests/preset-library-bound.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/preset-library-bound.test.ts` | triage greps only |
| `packages/persistence/tests/preset-order.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/preset-order.test.ts` | triage greps only |
| `packages/persistence/tests/preset-restore-file-refusal.test.ts` | triage greps only |
| `packages/persistence/tests/preset-revision.test.ts` | triage greps only |
| `packages/persistence/tests/preset-row-source.statements.test.ts` | triage greps only |
| `packages/persistence/tests/preset-statements.organization.test.ts` | triage greps only |
| `packages/persistence/tests/price-dashboard-row-source.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/price-dashboard-row-source.statements.test.ts` | triage greps only |
| `packages/persistence/tests/price-dashboard-row-source.test.ts` | triage greps only |
| `packages/persistence/tests/price-dashboard-row-source.walk.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/price-notice.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-8b-cli-exit.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-8b-connection-leaks.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-8b-opener-sweep.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-8b-test-database-guard.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-8e-fake-rate-limit-store.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-8e-rate-limit-driver-failures.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-8e-rate-limit-live.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-8g-test-runner-guard.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-8i-contact-submission-live.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-8i-neon-store-driver.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-8i-shared-check.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-8k-contact-test-only.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-8q2-csp-report-store.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-ce-s4-retry.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-l3-s1-staff-tables.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-l3-s1-staff-tables.reapply.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-l3-s3-contract-parity.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-l3-s3-statements-on-postgres.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-l3-s4-statement-inventory.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-l3-s4-statements-on-postgres.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-l3-s5-actions-sweep.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-l3-s5-atomicity-and-errors.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-l3-s5-statement-inventory.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m10-k3-seen-at.fake.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m10-k3-seen-at.live.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m10-s2-change-count.statements.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m10-s2-change-count.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m10-s2c-guard.live.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m10-s2c-sql-fragment.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m10-s4-bounds-and-opacity.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m10-s4-seen-and-digest-on-postgres.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m11-w4a-design-thumbnails.live.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m11-w4a-fake-thumbnail.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m12-w6a-request-without-reference.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m12-w6d-sent-lines-on-postgres.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m12-w6d-sent-lines.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m13-w1b-neon-staff-preset-store.live.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m13-w2c-audit-preset-ref.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m13-w5a-replace-content-statements.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m13-w5b-finish.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m13-w5c-binding-statements.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m13-w5c-working-copy-table.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m13-w6a-delete-statements.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m13-w7a-fake-find-live-without-retry.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w1-directory.adversarial.test.ts` | run |
| `packages/persistence/tests/qa-m18-w1-organization-tables.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w1b-constraint-name.adversarial.test.ts` | run |
| `packages/persistence/tests/qa-m18-w1b-invalid-organization.adversarial.test.ts` | run |
| `packages/persistence/tests/qa-m18-w1b-repeat-sequences.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w1b-tenant-isolation.live.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w3-census-evasion.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w3-executor-connection-leaks.adversarial.test.ts` | run |
| `packages/persistence/tests/qa-m18-w3-executor.adversarial.test.ts` | run |
| `packages/persistence/tests/qa-m18-w3-thumbnail-cross-stamp.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w3-thumbnail-cross-stamp.live.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w4a-mint-foreign-id.live.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w4a-share-cross-stamp.live.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w4a-share-issue-over-foreign-link.live.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w4b-census-evasion.adversarial.test.ts` | read in full |
| `packages/persistence/tests/qa-m18-w4b-executor-contract.adversarial.test.ts` | run |
| `packages/persistence/tests/qa-m18-w4b-global-key-collisions.live.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w4b-privilege-plan-coverage.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w4b-retry-arms.live.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w4b-statement-scoping.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w5-cross-linked-rows.live.adversarial.test.ts` | read in part |
| `packages/persistence/tests/qa-m18-w5-fake-interleaving.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w5-statement-organization-rule.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w6a-executor-outcomes.adversarial.test.ts` | run |
| `packages/persistence/tests/qa-m18-w6a-fake-isolation.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w6a-planted-rows-hygiene.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w6a-statement-scope.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w6b-fake-translation-store.adversarial.test.ts` | run |
| `packages/persistence/tests/qa-m18-w6b-preset-statements.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w6b-presets.live.adversarial.test.ts` | read in part |
| `packages/persistence/tests/qa-m18-w6b-translation-error-mapping.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w6b-translation-statements.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w7-designs-job-counts.live.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w7-presets-job-counts.live.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w7-presets-restore-round-trip.live.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w7-prune-job-counts.live.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w7-runbook-preset-insert.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w8a-catalogue-checks.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w8a-digest-job-counts.live.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w8a-price-dashboard-job-counts.live.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w8a-source-guards.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w8b-application-role-harness.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w8b-guard-drift-and-break-glass.live.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w8b-guarded-openers.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w8b-on-conflict-do-nothing.application-role.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w8b-runbook-sql-shape.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-m18-w9-later-migration-isolation.adversarial.test.ts` | run; read in part |
| `packages/persistence/tests/qa-m18-w9-reapply-census.adversarial.test.ts` | run; read in part |
| `packages/persistence/tests/qa-m18-w9-rls-property-execution.adversarial.test.ts` | run |
| `packages/persistence/tests/qa-m18-w9-rls-property-model.adversarial.test.ts` | run |
| `packages/persistence/tests/qa-s13-revert-link.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-w2a-fill-profile-concurrency.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-w2a-fill-profile-model.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/qa-x2-audit-action-shape.adversarial.test.ts` | triage greps only |
| `packages/persistence/tests/rate-limit-store.test.ts` | triage greps only |
| `packages/persistence/tests/require-test-runner.test.ts` | triage greps only |
| `packages/persistence/tests/restore-scripts-set-context.test.ts` | triage greps only |
| `packages/persistence/tests/retried-writes-leave-no-trace.test.ts` | triage greps only |
| `packages/persistence/tests/retry-on-transient-failure.test.ts` | triage greps only |
| `packages/persistence/tests/rls-isolation-property.application-role.test.ts` | run |
| `packages/persistence/tests/rls-on-conflict.application-role.test.ts` | run |
| `packages/persistence/tests/rls-organization-isolation.application-role.test.ts` | run; read in part |
| `packages/persistence/tests/rls-property-execution.test.ts` | run |
| `packages/persistence/tests/rls-property-model.test.ts` | run; read in part |
| `packages/persistence/tests/rls-property-seed.test.ts` | run |
| `packages/persistence/tests/row-security-catalogue.test.ts` | run |
| `packages/persistence/tests/s4-gate-predicate-census.test.ts` | read in part |
| `packages/persistence/tests/scoped-dashboard-rows.test.ts` | triage greps only |
| `packages/persistence/tests/scoped-executor.attempt.test.ts` | run |
| `packages/persistence/tests/scoped-executor.is-retry.test.ts` | run |
| `packages/persistence/tests/scoped-executor.live.test.ts` | triage greps only |
| `packages/persistence/tests/scoped-executor.test.ts` | run |
| `packages/persistence/tests/scoped-executor.types.test.ts` | run; read in full |
| `packages/persistence/tests/scoped-failure-facts.test.ts` | run |
| `packages/persistence/tests/seed-price-book.test.ts` | triage greps only |
| `packages/persistence/tests/sent-kitchen-view-repository.driver.test.ts` | triage greps only |
| `packages/persistence/tests/sent-kitchen-view-repository.live.test.ts` | triage greps only |
| `packages/persistence/tests/sent-kitchen-view-statements.test.ts` | triage greps only |
| `packages/persistence/tests/session-statements.test.ts` | triage greps only |
| `packages/persistence/tests/share-link-repository.repeat-policy.test.ts` | triage greps only |
| `packages/persistence/tests/share-link-repository.test.ts` | triage greps only |
| `packages/persistence/tests/share-link-statements.test.ts` | triage greps only |
| `packages/persistence/tests/slug-marker-guard.test.ts` | triage greps only |
| `packages/persistence/tests/staff-fixtures-for-tests.live.test.ts` | triage greps only |
| `packages/persistence/tests/staff-fixtures-for-tests.test.ts` | triage greps only |
| `packages/persistence/tests/staff-preset-statements.organization.test.ts` | triage greps only |
| `packages/persistence/tests/tenant-store-census.test.ts` | run; read in part |
| `packages/persistence/tests/tenant-table-agreement.test.ts` | run; read in part |
| `packages/persistence/tests/test-database-connection-errors.test.ts` | triage greps only |
| `packages/persistence/tests/test-database-url.test.ts` | triage greps only |
| `packages/persistence/tests/test-organization-cleanup.live.test.ts` | triage greps only |
| `packages/persistence/tests/translation-statements.organization.test.ts` | triage greps only |

## Resolution (added by the coordinator, 2026-12-23)

C1 and C2 are fixed in `packages/persistence/tests/scoped-executor.types.test.ts`: the forged literal now has every public member, and a run-time check says the module exports no `StatementScope` value. Each was shown red under its mutation (Y2, Y1) and green after.
