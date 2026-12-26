# Test audit, 2026-12-26: M23 at the milestone's close, persistence and domain half (criterion W6-3)

Files changed by this audit: **this report only.** No test file and no production file is changed in the result.

- Every plant and every mutation was made in the auditor's own worktree, from a byte copy.
- Each was restored as its own command and checked with `cmp`.
- After each restore, `git status --short --untracked-files=all` printed nothing.
- Planted files were removed with `rm`, and `ls` and `git status` confirmed that they were gone.

The web half (`apps/web`) is audited by another agent.

The worktree is `.claude/worktrees/agent-a714f3b510897af1e`. `git rev-parse --show-toplevel` named that worktree before
the switch. The dispatch ordered `git switch --detach 9bafc123`. `git log -1` then printed
`9bafc123f405e9046cd15e881cf4bd0371bdfd5d test(web): M23 W6, the whole journey from the sign-up form to a priced kitchen
and a suspension`.

- Dependencies were installed with `pnpm install --offline --frozen-lockfile`.
- The domain `dist` was built with `pnpm run build`, which exited 0.
- The worktree holds no env file, and none was read.
- Every run set `TEST_DATABASE_URL`, `DATABASE_URL`, `MIGRATION_DATABASE_URL` and `PROVISIONING_DATABASE_URL` to empty.
- Every run capped vitest at `--maxWorkers=3`.

**Baseline: the whole offline persistence suite at `9bafc123`.**

- Result: `Test Files 400 passed | 111 skipped (511)`, `Tests 14237 passed | 3266 skipped (17503)`, exit 0, 236 s.
- Every live, application-role and provisioning-role file skipped.

## Gate number, stated plainly

**"Cannot fail" findings: 2 rows, both measured.** Under ADR 0152 Amendment A they are fixed before M23 is marked Done.
Neither needs a product decision.

| # | File and line | Mutation that it survived | Proposed fix |
| --- | --- | --- | --- |
| C1 | `packages/persistence/tests/qa-m23-w4-provisioning-store.adversarial.test.ts:1208-1212` | O8: `openProvisioningDatabase` treats `""` as absent. In `src/open-provisioning-database.ts:83`, `connectionUrl === undefined` was changed to `!connectionUrl`. The whole offline suite stayed green | Stub `DATABASE_URL` to name the same place as `PROVISIONING_DATABASE_URL`, so that reading the environment would succeed. Then assert `InvalidConnectionUrlError` with `variableName` undefined, as `open-provisioning-database.test.ts:137` does. `openDatabase("")` throws that error, from `assertConnectionUrlShape` (`new URL("")` throws), `src/open-database.ts:64,134-135` [source-verified] |
| C5 | `packages/persistence/tests/fake-platform-rate-limit-store.test.ts:29-36`, the clause "nothing is stamped on a count" | F1: the fake stamps `organizationId: 2` on every counted window (`src/fake-platform-rate-limit-store.ts:82-86`). Over the whole offline suite, only the source scan `qa-m23-w3-s1-statements-and-sources.adversarial.test.ts:217` went red | Assert on what the store holds per window, for example the keys of every stored window. `JSON.stringify(Object.values(store))` prints `[{}]` for the private `Map`, so the assertion never sees a window. The other way is to cut the clause from the title |

An earlier draft of this report filed **three more rows (C2 to C4)**: 56 deadline tests that went red only by timeout when
the deadline never fires. **They are withdrawn.** Eight further mutations were run on the deadline and the store, one at a
time, and **every one of the 56 went red by assertion under at least one of them**, so none can fail *only* by timing out
(rule (c)).

- The mutations are listed as DA to DI in the table under *How it was measured*.
- That a deadline never fires is still caught mostly by timeout. This is filed as the non-blocking row T1, with the fix
  the draft proposed.

## Range and population

- **Audited range `3021a3a8..9bafc123`.** `3021a3a8` is the audited commit recorded by both
  `2026-12-22-m18-close-persistence-*.md` reports. `git merge-base --is-ancestor 3021a3a8 HEAD` succeeded.
  - Population: `git diff --name-status 3021a3a8..HEAD -- packages/`, filtered to `/tests/`. That gives **208 paths**.
- **Sorted with `git log`.** Every commit in the range that touches package tests is M23's, except `db620d30` and
  `c94e1649`, which are the M18 audit fix-ups.
  - Nine paths were touched only by those two commits and are out of scope: `account-kitchen-statements`,
    `migration-0043-0047-text`, `organization-bound-positions`, `qa-m18-w6b-preset-statements`, `scoped-executor.types`,
    and four support modules.
- **Skipped on the dispatch's instruction:** `platform-organization*.test.ts` (four files) and `platform-org-cli.test.ts`.
  No `qa-m23-w6-*` file exists under `packages/` at `9bafc123`.
- **In scope: 148 test files**, 5 in the domain package and 143 in persistence. There are also 46 support modules, read
  only where a test led to them.
  - 27 of the 148 are live, application-role or provisioning-role files, and they skip here.
  - The other 121 are offline.

### Files read: 29 of 148 (4 in full, 22 in part, 3 titles only)

- **Read in full (4):**
  - `provisioning-variable-census.test.ts`, `fake-platform-rate-limit-store.test.ts`, `migration-0056-text.test.ts`,
    `migration-0058-text.test.ts`.
  - Also read in full: the support module `variable-census-scanner.ts` and these sources:
    - `src/open-provisioning-database.ts`, `src/neon-provisioning-store.ts`, `src/neon-public-sign-up-store.ts`
    - `src/neon-platform-rate-limit-store.ts`, `src/fake-platform-rate-limit-store.ts`, `src/organization-settings.ts`
    - `src/neon-live-name-directory.ts`
    - the domain's `subdomain.ts`, `storable-text.ts` and `display-name.ts`
  - Read in part: `src/organization-directory.ts` (`:111-340`), `src/sign-up-row-rules.ts` (the rules) and
    `src/provisioning-deadline.ts` (the runner).
- **Read in part (22):**
  - Census and guard files:
    - `tenant-store-census` (`:1-190`, `:210-321`)
    - the M23 diffs of `live-suite-census` and `live-suite-census-scanner`
    - `qa-m23-w1-s0-guard` (`:1-110`)
  - Opener and store:
    - `open-provisioning-database` (`:1-90`, `:136-300`, `:379-451`)
    - `neon-provisioning-store` (`:80-130`, `:1040-1110`)
    - `neon-provisioning-store.deadlines` (`:94-135`)
    - `provisioning-deadline` (`:1-80`)
    - `qa-m23-w4-provisioning-store.adversarial` (`:800-835`, `:1195-1225`)
  - Batch, fakes and builder checks:
    - `provisioning-batch` (`:300-371`)
    - `provisioning-fakes-contract` (`:1-112`)
    - `qa-m23-w4-early-binding-and-guard` (`:180-285`)
    - `qa-m23-w4-mutation-bound-values` (`:95-120`, `:185-216`)
    - `qa-m23-w4-early3-rules-and-options` (`:685-708`)
  - Sign-up and rate limit:
    - `neon-public-sign-up-store` (`:1-120` and the titles of its checks and faults)
    - `sign-up-row-rules` (`:1-130`, `:180-367`)
    - `qa-m23-w2-s2-store-and-fake` (`:395-425`)
    - `qa-m23-w3-s1-statements-and-sources` (`:215-245`)
  - Migration text and live:
    - `migration-0057-text` (`:300-316` and all titles)
    - `migration-0059-text` (all titles)
    - `migration-0060-text` (`:95-145`, `:280-295` and all titles)
    - `application-role-privileges` (the M23 diff and `:1455-1500`; a live file)
- **Titles only (3):** `sign-up-table-agreement`, `qa-m23-w2-s2-shape-rule`, `sign-up-store-error`.
- **Run under a targeted mutation, not read (57):** the rest of the 80 offline files listed under steps 2 to 5 below.
- **Live, triaged only (26):** the other live files, checked for their skip gates and early `return`s (step 7).
- **Not reached (36):** listed under step 8.

### Where I stopped, in the dispatch's order

1. **Census tests (M-4): done, measured.** See *M-4: result*.
   - `connection-opening-census.test.ts` is **unchanged in the range** and was not audited.
2. **Provisioning stores, statements and the fake: sampled by mutation.** The 36 offline files of this step were run
   together under 14 mutations: O1, V1 to V4, T1, S1 to S8.
   - 5 opener files were run under O2 to O8.
   - The 3 deadline files were run under D1 and DA to DI.
3. **Sign-up store and platform rate limit: sampled by mutation.**
   - 23 files were run under P1, P2, R1, RL1 and RL2. Six of them are neighbours outside the scope:
     `delete-rate-limit-counters-for-tests`, `fake-rate-limit-store`, `neon-rate-limit-store`,
     `qa-8e-fake-rate-limit-store`, `qa-8e-rate-limit-driver-failures` and `rate-limit-store`.
   - F1 was run on 3 files, then on the whole suite.
4. **Organization directory and settings: sampled by mutation.** 24 files were run under OS1, OS3, DIR1, DIR2 and LN1.
5. **Migration-target and test-database guards: sampled by mutation.** G1 was run on 4 files.
6. **Migration text tests 0056 to 0060: read, never mutated.**
   - 0056 and 0058 were read in full. 0057, 0059 and 0060 were read in part, with all their titles.
   - Every sweep has a floor (`toHaveLength`, or a literal count beside it). The self-controls ("still finds … when the
     policy statement is removed", "would be seen to lose a condition") are kept under rule (a). No row.
7. **Live files (27): triaged only, not mutation-proved.**
   - The early `return`s are in `afterAll` cleanups, or in a `beforeAll` that sets a flag.
   - The tests skip on that flag through `context.skip` (`migration-0060.provisioning-role.live.test.ts:211`,
     `qa-m23-w4-0060.provisioning-role.live.test.ts:101`). No row.
8. **The rest: not reached.** These 36 files ran only inside the whole-suite runs and are not audited:
   - Domain: `index.test.ts`.
   - Persistence, M18-era files: `attended-pending-check`, `later-migration-isolation`, `m18-break-glass-runbook`,
     `m18-contract-preflight-text`, `m18-deploy-order-runbook`, `migrate`.
   - Persistence, migrations: `migration-0037-0042-text`, `migration-0048-0053-text`, `migration-0054-ledger-guard`,
     `migration-0054-text`, `migration-0055-text`, `migration-errors`, `migration-files`, `migration-ledger-probe`,
     `migration-safety`.
   - Persistence, other: `no-default-inserts`, `open-database`, `price-dashboard-restore-runbook`,
     `price-dashboard-row-source.adversarial`, `price-dashboard-row-source.statements`, `privacy-notice-version-shape`,
     `row-security-catalogue`.
   - Persistence, adversarial: `qa-8b-opener-sweep`, `qa-m18-w1-organization-tables`, `qa-m18-w8a-catalogue-checks`,
     `qa-m18-w8a-source-guards`, `qa-m18-w8b-runbook-sql-shape`, `qa-m23-i-migration-text-and-model`,
     `qa-m23-i-owner-steps`, `qa-m23-i-public-surface`, `qa-m23-w4-0059`, `qa-m23-w4-0060`.
   - Persistence, tenant tables: `tenant-table-agreement`, `tenant-table-readers`, `tenant-tables`.
   - The bare `toThrow()` at `m18-contract-preflight-text.test.ts:443` is in this set, and **it was not cleared**.

## Verdict table

**No systematic sweep for duplicates or obsolete tests was made.** The zeros and the one row below are what turned up
along the way, not the result of a search.

| Category | Rows | Measured | Read |
| --- | --- | --- | --- |
| **Cannot fail** | **2** | 2 | 0 |
| Near-duplicate | 1 | 1 | 0 |
| Obsolete | 0 (not swept) | | |
| Useless | 2 | 0 | 2 |
| Timeout-heavy, non-blocking | 1 | 1 | 0 |

## Cannot fail

| # | File and line | Test title | Cases | Proof | Why | Status |
| --- | --- | --- | --- | --- | --- | --- |
| C1 | `packages/persistence/tests/qa-m23-w4-provisioning-store.adversarial.test.ts:1208-1212` | "an injected empty string is refused, and is not mistaken for 'absent' and read from the environment" | 1 | **Measured.** Under O8, the 5 opener files stayed green (611 tests). The whole offline suite then gave `400 passed \| 111 skipped` and `14237 passed`. **Survived, no witness** | The assertion is a bare `toThrow()`. Under O8 the `""` is read as absent and the environment is read. `requireTheApplicationsDatabase` then throws `ProvisioningDatabaseMismatchError`, because `DATABASE_URL` is unset in the test (or names another place in CI), and the bare matcher accepts that throw. Shape: a fixture that does not isolate the rule, and an assertion too loose to notice | **Fixed** in `61a7c9e1`; red under O8 |
| C5 | `packages/persistence/tests/fake-platform-rate-limit-store.test.ts:29-36` | "holds no organization: a store is the whole platform's counter and nothing is stamped on a count" | 1 (the clause) | **Measured.** Under F1 this file stayed green. The whole offline suite gave `1 failed \| 14236 passed`. The one red was the source scan `qa-m23-w3-s1-statements-and-sources.adversarial.test.ts:217` "lets no platform file name an organization …" | `Reflect.ownKeys(store)` sees only the store's own keys, and `JSON.stringify(Object.values(store))` prints `[{}]` for a private `Map`. The scan is licensed under rule (b) as an absence claim, but it must not be the sole guard. It would also miss a stamp under another name, such as `tenant: 2` [inference; not run]. Shape: an assertion too loose to notice | **Fixed** in `61a7c9e1`; red under F1 |

## Near-duplicate

| # | File and line | Test title | Cases | Proof | Keep | Status |
| --- | --- | --- | --- | --- | --- | --- |
| N1 | `packages/persistence/tests/qa-m23-w4-provisioning-store.adversarial.test.ts:811-819`; `qa-m23-w4b-s1-roles-and-reach.adversarial.test.ts:173-174` (the "an id of 2" and "an id of 1" rows only) | "advisory: refuses the draw %s, which names an organization that already exists, and sends no batch under it"; "sends no batch for a draw with an id of 2/1, and tells the visitor to try again" | 2 + 2 | **Measured.** Under S3 (the floor `id < FIRST_NEW_ORGANIZATION_ID` changed to `id < 1`), all three files went red, 6 tests in all | **Keep `neon-provisioning-store.test.ts:1054-1080`** ("names the stage when a drawn id of 1/2 … fails and the visitor is told try-again"). It went red under S3, and it asserts the outcome, the reduced fact and zero transactions, which is more than either twin asserts. Also keep the roles-and-reach "an id of 0" row, which S3 does not reach. The inputs differ (a scripted world against scripted replies), so the implication under rule (d) is not exact. Delete only on the mutation | **Kept**: the inputs differ, so the implication is not exact |

## Useless

| # | File and line | What | Proof | Status |
| --- | --- | --- | --- | --- |
| U1 | `packages/persistence/tests/provisioning-variable-census.test.ts:47-51`, `:173-177` | `SIGN_UP_CLASSES_THE_WIRING_MODULE_NAMES_TODAY` equals `SIGN_UP_CLASSES_NAMED_BY_THE_WIRING_MODULE_ALONE`, so the `: []` arm of the expected value never runs. It is a dead branch kept for a wiring order that is finished (W5-S3) | **Read.** | **Fixed** in `61a7c9e1` |
| U2 | `packages/persistence/tests/qa-m23-w4-provisioning-store.adversarial.test.ts:811` | The title says "advisory", but the file's own comment says it is now a plain test ("The store now refuses it, so this is a plain test"). If N1 is deferred, rename it | **Read.** | **Renamed** in `61a7c9e1` |

## Timeout-heavy, non-blocking

| # | Files | What | Proof | Proposed fix | Status |
| --- | --- | --- | --- | --- | --- |
| T1 | `neon-provisioning-store.deadlines.test.ts` (helpers `:96-104`, `:107-119` and `:121-128`), `provisioning-deadline.test.ts`, `qa-m23-w4b-s1-deadlines.adversarial.test.ts` | The awaited call comes after the clock is moved, so a deadline that never fires hangs these tests. Every one of them fails by assertion under some other fault, and four tests do catch D1 by assertion, so this is not a "cannot fail" row. At the suite's `testTimeout: 30_000`, D1 would cost about 28 minutes | **Measured.** D1, run at `--testTimeout=3000` and classified from the JSON report, failed 60 tests, **56 of them by timeout** (26, 6 and 24 by file), and 4 by assertion. DA to DI then turned all 56 red by assertion (classified by script; property titles matched without their seed). The two "answers go-to-login, and reports nothing …" tests were red by assertion under S8 | Check that the call has settled before awaiting it. `provisionedEndingAt` already makes a `hasEnded` spy and never checks it after the last advance. `provisionedAfter`, `rejectedAfter` and the `await pending` lines in `provisioning-deadline.test.ts` need the same check | Open |

## M-4 (provisioning confined): result

**The census goes red on a planted second reader in `src`, and on a second importer of the opener. Measured.** Each
plant was a new file. It was run, then deleted.

| Plant | Where | Result |
| --- | --- | --- |
| 1 | `apps/web/src/lib/server/zz-audit-planted-reader.ts`: `return process.env.PROVISIONING_DATABASE_URL;` | **Red.** `provisioning-variable-census.test.ts` "finds one reader in all of them …" failed: `AssertionError: expected [ …(2) ] to deeply equal [ Array(1) ]` at `:78`. 59 tests, 1 failed |
| 2 and 3 | `packages/persistence/src/zz-audit-planted-importer.ts`, which imports `openProvisioningDatabase`; and `apps/web/src/app/zz-audit-planted-reader.tsx`, which holds `const { PROVISIONING_DATABASE_URL: url } = process.env;` inside JSX | **Red, 2 tests.** Run through `rtk proxy`, unfiltered. The received lists held `"apps/web/src/app/zz-audit-planted-reader.tsx: the identifier PROVISIONING_DATABASE_URL"` (at `:78`) and `"packages/persistence/src/zz-audit-planted-importer.ts"` (at `:93`) |
| 4 | `packages/persistence/src/neon-zz-audit-planted-store.ts`, which calls `openProvisioningDatabase()` | **Red, 2 tests:** `tenant-store-census.test.ts` "finds no file opening a raw connection that is not on the allowlist", and the provisioning census "finds the provisioning store, and no other file, importing the opener" |
| 5 | `apps/web/scripts/zz-audit-planted-reader.ts`, outside any `src` | The census file stays green, since it scans `src` only, as its comment says. **The whole offline suite was red in 2 tests:** `qa-m23-w4-provisioning-store.adversarial.test.ts` "finds the variable nowhere outside `src` in the web app's own files, its scripts, the repository's scripts and the workflows", and `qa-m23-w4b-s1-roles-and-reach.adversarial.test.ts` "finds PROVISIONING_DATABASE_URL named in no script outside a src …". Totals: `Test Files 2 failed \| 398 passed` |
| 6 | `apps/web/src/lib/server/zz-audit-computed-reader.ts`: ``process.env[`${PREFIX}DATABASE_URL`]`` | **Survived, no witness**: the whole offline suite stayed green, in the same run as plant 5. This is the scanner's documented limit (`variable-census-scanner.ts:17-18`: "A name built at run time … cannot be found"). It is not a finding, because the census does not claim to see it |

**The opener's connection, as the live-suite scanner sees it.** I removed `NeonProvisioningStore` from
`CONNECTION_OPENERS` in `tests/support/live-suite-census-scanner.ts`, a support module, and then restored it. Under that
change, 2 tests of `live-suite-census-scanner.test.ts` went red. `live-suite-census.test.ts` stayed green: no live file
names that store alone.

**The second half of M-4** ("`app_designs`' grant set includes no `role`") is `application-role-privileges.test.ts:1467-1468`
"is not the database owner and inherits no other role" (`pg_auth_members`, expected `[]`).

- **Read only.** The file is live and skipped here, and M23 did not change this test.
- The M-5 attributes of `app_provisioning` were not audited.

## How it was measured

- Each targeted mutation was applied with `perl -0pi` to one file, from a byte copy.
- A run was refused if `cmp` showed no change.
- The related files then ran with `--maxWorkers=3`.
- Afterwards the file was restored by `cp`, checked with `cmp`, and followed by `git status`.
- Run outputs are not filed.

| Label | File and change | Files run | Red |
| --- | --- | --- | --- |
| O1 | `open-provisioning-database.ts`: drop `"host"` from `PARAMETERS_THAT_MOVE_A_CONNECTION` | 36 | 7 |
| O2 | drop the endpoint-in-password check | 5 opener files | 5, all in `qa-m23-w4b-s1-one-database` |
| O3 | `.has(name.toLowerCase())` changed to `.has(name)` | 5 | 3 |
| O4 | never strip `-pooler` | 5 | 4 |
| O5 | no default port | 5 | 3 |
| O6 | keep the trailing dot | 5 | 2 |
| O7 | fall back to `DATABASE_URL` | 5 | 9 |
| **O8** | `""` read as absent | 5, then the whole suite | **0 (C1)** |
| V1 | `account-id-shape.ts` accepts any string | 36 | 24 |
| V2 | `provisioning-template-price-book.ts` `requireVersionIdShape` accepts any string | 36 | 21 |
| V3 | `privacy-notice-version-shape.ts` accepts any string | 36 | 18 |
| V4 | `password-hash-shape.ts` accepts any string | 36 | 72 |
| T1m | `tenant-apex-shape.ts` allows one more character | 36 | 6 |
| S1 | `neon-provisioning-store.ts`: drop the `connected_role` check | 36 | 24 |
| S2 | drop the `session_role` check | 36 | 25 |
| S3 | the floor `< 3` changed to `< 1` | 36 | 6 (N1) |
| S4 | the attempt ignores the platform host (`:258-261`) | 36 | 16 |
| S5 | the settlement's directory ignores the platform host (`:397`) | 36 | 16 |
| S6 | expired is tested before consumed (`stateOf`) | 36 | **0, cleared as an equivalent mutant.** `signUpRowOfLinkStatement` computes `is_expired` only when `consumed_at is null` (`provisioning-link-statements.ts:43`) |
| S7 | no report when the settlement rejects (`:299`) | 36 | 11 |
| S8 | a report for any outcome, not only `try-again` (`:302`) | 36 | 8 |
| D1 | `provisioning-deadline.ts`: the deadline never fires | 3 deadline files, `--testTimeout=3000` | 60, of them **56 by timeout** (T1) |
| DA | it rejects with a plain `Error`, not the deadline's | 3 | 30 by assertion, 0 by timeout |
| DB | it rejects but does not abort the signal | 3 | 22 / 0 |
| DC | it fires at half the limit | 3 | 18 / 0 |
| DD | `clearTimeout` dropped | 3 | 29 / 0 |
| DE | `neon-provisioning-store.ts`: the three `throwIfAborted()` calls of the attempt dropped | 3 | 6 / 0 |
| DF | each hook is called twice | 3 | 29 / 0 |
| DG | `callHookSafely` contains nothing (a bare call) | 3 | 3 / 0 |
| DH | the send stage reported as `draw` | 3 | 3 / 0 |
| DI | `provisioning-deadline.ts`: a side chain on the work leaves a late rejection unhandled | 3 | 35 / 0 |
| P1 | `neon-public-sign-up-store.ts`: a unique violation is `already-held` without asking | 23 | 16 |
| P2 | `stored === 0` answered `held` | 23 | 3 |
| R1 | `sign-up-row-rules.ts`: the notification-address rule is always met | 23 | 3, all in `qa-m23-w4-mutation-rules-and-hosts` |
| RL1 | `neon-platform-rate-limit-store.ts`: recorded hits are repeated on any transient failure | 23 | 4 |
| RL2 | any `23514` is a window conflict | 23 | 5 |
| F1 | `fake-platform-rate-limit-store.ts`: stamp `organizationId` on each window | 3, then the whole suite | 1, the source scan only (C5) |
| OS1 | `organization-settings.ts`: a repeated locale is accepted | 24 | 8 |
| OS3 | the answer keeps the caller's locales array | 24 | 10 |
| DIR1 | `organization-directory.ts`: the canonical host need not be among the hosts | 24 | 2 |
| DIR2 | a stored host may end in a dot | 24 | 12 |
| LN1 | `neon-live-name-directory.ts`: two rows accepted | 60 (steps 2 and 4) | 1 |
| G1 | `test-database-url.ts`: re-admit `lemn_conf_m18_test` | 4 guard files | 13 |
| DM2 | the domain's `subdomain.ts`: reserved words matched case-sensitively | `configurator-domain/tests/organization` (4 files) | 131 |

**Not mutated, by rule:**

- any migration;
- any statement builder's SQL, DML text or `select` text;
- any call of a validator from inside a builder.

The Neon stores were mutated only in logic that decides what is sent and what the caller is told: roles, the floor, the
platform host, reports, the repeat policy, reply parsing and abort checks. None of these changes what a statement writes,
and no database was reachable.

## Candidates raised and cleared (do not raise again)

- **A bare `toThrow()` that went red under a mutation of the rule its title names:**
  - `provisioning-batch.test.ts:369` (V1 to V4, every case)
  - `qa-m23-w4-early-binding-and-guard:203/217/231/279` (V1, V2)
  - `qa-m23-w4-mutation-bound-values:116/202/213` (V1, V2)
  - `qa-m23-w4-early3-rules-and-options:704` (T1m)
  - `qa-m23-w1-s0-guard:67`: 5 of its rows went red under G1.
  - Not cleared: `m18-contract-preflight-text.test.ts:443`, which is in step 8.
- **`provisioning-fakes-contract.test.ts:107`:** a self-test of the contract instrument, kept under rule (a).
- **`qa-m23-w1-s0-guard` rows "a trailing slash", "an encoded name" and "upper case", which survived G1.** **By reading:**
  the guard matches names exactly, so those spellings are refused whether or not M18's name is listed. A looser match
  (prefix, or case-folding together with re-admission) would turn them red. That was not run. They are kept as the
  guard's exact-match pins.
- **`it.fails.each` at `qa-m23-w2-s2-store-and-fake.adversarial.test.ts:408`:** a declared marker of open backlog 416
  ("The organization executor does not check that the context statement answered"). Kept.
- **The repeated argon2id corpus** in `provisioning-password-hash`, `provisioning-batch` (5 cases),
  `qa-m23-w4-early3-rules-and-options` and `qa-m23-w4-q15-password`. All went red under V4.
  - The batch cases test the builder's entrance, and no permitted mutation separates them from the others, so both are
    kept under rule (d).
- **S6 (consumed before expired):** an equivalent mutant (see the table).
- **The 56 deadline tests of the earlier draft:** cleared as "cannot fail" by DA to DI. They are kept as T1.
- **Each of these was red by assertion in the test that names it:**
  - O1 to O7
  - S1 to S5, S7 and S8
  - P1 and P2
  - R1
  - RL1 and RL2
  - OS1 and OS3
  - DIR1, DIR2 and LN1
  - DM2
  - G1
- **The triage greps were counted, not cleared one by one.** Over the 121 offline files they found:
  - `toBeDefined()`: 15 hits
  - `toBeGreaterThan(0)`: 40
  - `not.toThrow()`: 28
  - `readFileSync(`: 43
  - These were cleared only where a file above was read or run under a mutation.

## Forward note, not a row

`ALLOWED_TEST_DATABASE_NAMES` is `["lemn_conf_m23_test"]`, and the comment beside it says "Widened back before M23
merges" (`src/test-database-url.ts:21-23`). When it is widened, these go red and must change in the same commit:

- `qa-m23-w1-s0-guard.adversarial.test.ts` "admits M23's database and only that one";
- `migration-target.test.ts:198` "lists only M23's test database on this branch …";
- the `OTHER_DATABASES` rows for the names that return.

## Limits

- **A file with no row is not proven clean.**
  - 57 files were run under a mutation but not read.
  - 26 live files were only triaged.
  - 36 files were not reached.
  - No sweep for duplicates or obsolete tests was made.
- **Not run:**
  - the persistence live suites;
  - the application-role and provisioning-role files (all of them skip when no URL is set);
  - Playwright, a dev server, `pnpm ci:local`, the web suite and `tsc`.

  The web app's census tests that name `PROVISIONING_DATABASE_URL` (under `apps/web/tests/`) belong to the other half.
- **The deadline runs used `--testTimeout=3000`, not the suite's 30,000.** A test that waits for a deadline under fake
  timers ends at the same point either way.
- **Some rows would need a mutation that is not permitted:** of a migration, of statement SQL, of DML, or of a validator
  call inside a builder. Such rows are absent rather than cleared.
- The skill says it was unproven as of 2026-10-08. This is at least the sixth report written with it. Steps 6 to 8 of the
  dispatch were done as described above (6 by reading, 7 by triage only, 8 not reached).

---

## Addendum, same day: the coordinator's second dispatch (live files, files not reached, and ADR 0201/0202 rules)

The worktree and commit are unchanged (`9bafc123`). The limits are unchanged: no database, no migration, and no statement
SQL was mutated. C1 and C5 are being fixed by the coordinator and were not touched.

After the last restore, `git status --short --untracked-files=all` printed nothing.

### Result

**New "cannot fail" findings: 0.** The gate number stays at **2** (C1, C5).

New non-blocking rows: **1 useless (U3, read)**. Six more candidates were cleared, listed below.

### What was done, by part

**(a) The 26 live files (no database: every file skipped, so everything here is by reading).**

- **Read in full:** `migration-0060.provisioning-role.live.test.ts` (803 lines).
  - It is ADR 0201's guard and the role's exact grants. It also holds the M-5 attributes: `rolbypassrls`, `rolsuper`,
    `rolcreaterole`, `rolinherit` and ownership, asserted at `:325-352`.
  - Every refusal is pinned by SQLSTATE and message. `P0001` with the guard's message is kept apart from `42501` with
    row security's message.
  - Every sweep has a floor (`:412`, `:414`, `:508`, `:692`).
  - No row.
- **Read in part:**
  - `qa-m23-w4-0060.provisioning-role.live` (`:250-370`, `:570-705`, and every `expect` line)
  - `organization-settings-backup.live` (`:330-386`)
  - `migration-0057.live` (`:605-661`)
  - `migration-0059.live` (`:355-380`)
  - `migration-0054-catalogue.live` (`:300-335` and the M23 diff)
  - `no-default.live` (`:120-140` and the M23 diff)
- **Skip gates, all 26:** each file sits under `describe.skipIf` on its variables.
  - The provisioning-role files also print `[live-suite skipped] … Nothing here was asserted.`
    (`migration-0060.provisioning-role.live.test.ts:49-57`, `neon-provisioning-store.provisioning-role.live.test.ts:115-121`).
  - The early `return`s are in `afterAll`, or in a `beforeAll` that sets a flag. The tests then skip by
    `context.skip(flag, reason)`, which reports them as skipped and does not pass them.
  - **No skip hides that a test never ran.**
- **Not a test finding, but the coordinator should know:**
  - `.github/workflows/` never sets `PROVISIONING_DATABASE_URL` (`grep` over `.github/` returns nothing), so the four
    provisioning-role files never run in CI.
  - Their runs are owed by hand in `docs/milestones/M23-owed-database-checks.md:119-121`.
- **Pattern scan over all 26** (bare `toThrow`, `toBeDefined`, `toBeGreaterThan(0)`, `not.toBe(ACCEPTED)`, swallowing
  `catch`): every hit was read in context. The two worth recording are cleared below.

**(b) The 36 files not reached.**

- **Read in full (3):** `tenant-tables.test.ts`, `tenant-table-readers.test.ts`, `qa-m23-i-public-surface.adversarial.test.ts`.
- **M23 diff read (6):** `attended-pending-check`, `migrate`, `migration-errors`, `migration-files`,
  `migration-ledger-probe`, `migration-safety`. These diffs are list extensions (0056 to 0060, 27 to 28 tables) plus one
  new `describeErrorType` block.
- **Mutated:**
  - ME1: `src/migration-errors.ts` `typeNameOf` lost its `try`/`catch`. Run on `migration-errors.test.ts`: **2 red**, the
    two new proxy tests.
  - V3b: the privacy-notice shape accepts any string. Run on `privacy-notice-version-shape.test.ts`: **7 red of 14**.
- **Triage by pattern, with the hits read in context (5):** `qa-m23-w4-0060.adversarial` (`:120-185` read),
  `qa-m23-w4-0059.adversarial` (`:960-1050` read), `qa-m23-i-migration-text-and-model`, `qa-m23-i-owner-steps`,
  `price-dashboard-restore-runbook`.

**(c) Of the 57 files that ran under a mutation but were not read, those that name ADR 0201, ADR 0202 or 0056 to 0060.**

- A `grep` for `0201|0202|0056…0060|app_provisioning|organization_signups|organization_settings|platform_rate_limit`
  ranked them. These 13 were triaged by pattern, with every hit read in context:
  - `qa-m23-w2-s1-cleanup-readers-and-runbook`, `qa-m23-w2-s8-columns-and-restore-step`,
    `qa-m23-w2-s1-frozen-and-live-lists`
  - `qa-m23-w4-early-grants`, `qa-m23-w4-early-keys-and-guard-function`, `qa-m23-w4-early2-fakes-against-the-table`,
    `qa-m23-w4-mutation-rules-and-hosts`, `qa-m23-w4-early2-statements`, `qa-m23-w4-early-migration-reader`
  - `provisioning-store-statements`, `provisioning-statements` (`:210-260` read), `platform-rate-limit-statements`,
    `organization-settings-statements`
- **Not mutated, by rule:** these are statement-text tests over the builders, and the builders' SQL may not be mutated.

### New row

| # | File and line | What | Proof | Status |
| --- | --- | --- | --- | --- |
| U3 | `packages/persistence/tests/qa-m23-w4-0059.adversarial.test.ts:1028-1050` "is closed: accepts no row whose settings the reader refuses …" | A sweep with no floor on the arm that matters: it `return`s on every refused row and counts no accepted one (ADR 0152 rule 1.5). The sibling at `:991-1004`, over the same `rows` arbitrary, measures `accepted > 150` in its own run, so this sweep is not empty in practice. Fix: count accepted rows and floor them, as `:1001` does | **Read.** Not run alone | Open |

### Cleared (do not raise again)

- **`organization-settings-backup.live.test.ts:362`, a bare `rejects.toThrow()`** ("stops with an error … the where clause
  reads the context").
  - **By reading:** it goes red if the step's context read stops raising (for example `current_setting(…, true)`), and
    `:368` then checks that nothing was written.
  - It is loose, though: a syntax error from the `replace` would also pass `:362`. `:361` asserts only that `set_config`
    is gone. Asserting the error's message would tighten it. Not a row.
- **`qa-m23-w4-0060.provisioning-role.live.test.ts:689`, `not.toBe(ACCEPTED)`:** tightened at `:692-697` to
  `REFUSED_BY_PRIVILEGE_OR_POLICY` for every attack but the two role switches. Cleared.
- **`qa-m23-w4-0060.provisioning-role.live.test.ts:639-643`, a `catch` that skips:** it skips only when the owner may not
  grant itself `SET ROLE`, and says so. Cleared.
- **`qa-m23-w4-early-keys-and-guard-function.adversarial.test.ts:163-167`:** "every table that references it" is implied
  by `order[0] === "organizations"` for every table in the batch. Cleared, by reading.
- **`provisioning-statements.test.ts:233-235`:** its early `return` follows two `toBeDefined` assertions that already
  failed, so it hides nothing. Cleared.
- **The literal `27` pins in `no-default.live` and `migration-0054-catalogue.live` became `TENANT_TABLES.length`:** each
  sits beside a `toEqual` against the hand-written list, and `tenant-tables.test.ts` keeps the literal `27`/`28` pins
  (rule 1.4). Cleared.

### Files still unread, by name

The scope is 148 test files. **Read in full or in part, over both passes: 50.** That is 29 from the first pass plus these
21 (the five diff-only files besides `attended-pending-check` are named in the list below):

- 7 live files: `migration-0060.provisioning-role`, `qa-m23-w4-0060.provisioning-role`, `organization-settings-backup`,
  `migration-0057`, `migration-0059`, `migration-0054-catalogue`, `no-default`
- 4 of the files not reached, read in full or by diff: `tenant-tables`, `tenant-table-readers`, `qa-m23-i-public-surface`,
  `attended-pending-check` (diff)
- 2 more of the files not reached, read in the parts named: `qa-m23-w4-0059.adversarial`, `qa-m23-w4-0060.adversarial`
- 8 of the ADR subset, read in the parts named: `provisioning-statements`, `qa-m23-w4-early-keys-and-guard-function`,
  `qa-m23-w2-s1-cleanup-readers-and-runbook`, `qa-m23-w2-s1-frozen-and-live-lists`, `qa-m23-w4-early-grants`,
  `qa-m23-w4-early2-statements`, `qa-m23-w4-mutation-rules-and-hosts`, `qa-m23-w4-early-migration-reader` (hits in context)

**Not read beyond a pattern scan and their skip gate (19 live files):**

- `migration-0048-0053-rehearsal.live`, `migration-0051-0052-foreign-keys.application-role`,
  `migration-0051-0052-foreign-keys.live`, `migration-0056.live`, `migration-0058.live`
- `neon-organization-directory.live`, `neon-organization-settings-store.live`, `neon-platform-rate-limit-store.live`
- `neon-provisioning-store.provisioning-role.live`, `neon-public-sign-up-store.application-role`,
  `neon-public-sign-up-store.live`
- `platform-rate-limit-prune.live`
- `qa-m18-w8a-price-dashboard-job-counts.live`, `qa-m18-w8b-guard-drift-and-break-glass.live`
- `qa-m23-w4-provisioning-store.provisioning-role.live`, `qa-m23-w4-signup-store.live`
- `rls-isolation-property.application-role`, `rls-organization-isolation.application-role`
- `test-organization-cleanup.live`

**Not read beyond a pattern scan, or not read at all (files not reached):**

- `index.test.ts` (domain)
- `later-migration-isolation`, `m18-break-glass-runbook`, `m18-contract-preflight-text` (its bare `toThrow()` at `:443`
  is still not cleared), `m18-deploy-order-runbook`
- `migration-0037-0042-text`, `migration-0048-0053-text`, `migration-0054-ledger-guard`, `migration-0054-text`,
  `migration-0055-text`
- `migrate`, `migration-errors`, `migration-files`, `migration-ledger-probe`, `migration-safety` (diff only)
- `no-default-inserts`, `open-database`, `price-dashboard-restore-runbook`, `price-dashboard-row-source.adversarial`,
  `price-dashboard-row-source.statements`
- `privacy-notice-version-shape` (mutated only)
- `qa-8b-opener-sweep`, `qa-m18-w1-organization-tables`, `qa-m18-w8a-catalogue-checks`, `qa-m18-w8a-source-guards`,
  `qa-m18-w8b-runbook-sql-shape`
- `qa-m23-i-migration-text-and-model`, `qa-m23-i-owner-steps`
- `row-security-catalogue`, `tenant-table-agreement`

**Ran under a mutation, not read (the rest of the 57):**

- The 5 ADR-subset files triaged by pattern only: `qa-m23-w2-s8-columns-and-restore-step`,
  `qa-m23-w4-early2-fakes-against-the-table`, `provisioning-store-statements`, `platform-rate-limit-statements`,
  `organization-settings-statements`
- These 40:
  - `qa-m23-w4b-s1-one-database`, `qa-m23-w4-signup-store.driver`, `qa-m23-w4-mutation-fakes`,
    `qa-m23-w3-s1-real-driver`, `qa-m23-w1-host-directory`
  - `provisioning-fake-rows`, `neon-platform-rate-limit-store`, `qa-m23-w4-q15-password`,
    `qa-m23-w4-early2-settlement-and-holds`, `qa-m23-w2b-s1-canonical-host`
  - `provisioning-migration-reader`, `organization-settings`, `organization-display-name-bound`, `organization-directory`,
    `neon-organization-directory`
  - `qa-m23-w4b-s2-host-entry`, `qa-m23-w4b-s1-roles-and-reach`, `qa-m23-w4b-s1-deadlines`,
    `qa-m23-w4-signup-store.mocked`, `qa-m23-w4-mutation-settings-rules`
  - `qa-m23-w4-early3-settlement`, `qa-m23-w4-early2-contract-faults`, `qa-m23-w4-early-template-book`,
    `qa-m23-w3-s1-sequences`, `qa-m23-w3-s1-replies`
  - `qa-m23-w3-s1-repeat-policy`, `qa-m23-w1-entry`, `qa-8b-test-database-guard`, `provisioning-tenant-apex`,
    `provisioning-template-price-book`
  - `provisioning-store-hosts`, `provisioning-settlement-order`, `provisioning-password-hash`,
    `neon-organization-settings-store`, `neon-live-name-directory`
  - `migration-target`, `host-entry-signal`, `host-directory-entry-predicate`, `host-directory-agreement`,
    `fake-organization-settings-store`
- The 4 domain files: `display-name`, `subdomain`, `qa-m23-subdomain.adversarial`,
  `qa-m23-w4-mutation-storable-text.adversarial`

A file in these lists is not proven clean.
