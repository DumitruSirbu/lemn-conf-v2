# Test audit, 2026-12-22: M18 at the milestone's close, part 3 (`packages/persistence`, files part 1 only pattern-searched)

**Files changed by this audit: this report only.** No test file, production file, migration or runbook is changed in the
result.

- **Probes.** Throwaway probes were written as `packages/persistence/tests/zz-m18audit3-*.test.ts` and deleted. After the
  deletion, `rtk proxy git status --short` printed only `?? docs/test-audits/2026-12-22-m18-close-persistence-remaining.md`.
- **Worktree.** `.claude/worktrees/agent-adcb012d1adfa8cb1`. The dispatch authorised `git checkout --detach 3021a3a8`,
  which printed `HEAD is now at 3021a3a8 Merge origin/main into m18-multi-tenant-foundation`; `git rev-parse HEAD` gave
  `3021a3a8d6786a15766ea579059a8d39bf2c4699`. No other checkout was run.
- **Setup.** `pnpm install --offline --frozen-lockfile`, then the domain `dist` (`pnpm run build`, exit 0), which
  `application-role-privileges.test.ts` needs to load.
- **Range.** `1c0bad70..3021a3a8`. Part 1 is `2026-12-22-m18-close-persistence-domain.md` (read in its worktree) and is
  not repeated here.
- **Method.** ADR 0152's procedure is still young, and this is one agent's sample.

## Gate number, stated plainly

**"Cannot fail" rows: 11, all measured, all clause-level.** Under ADR 0152 Amendment A every one is fixed before M18 is
marked Done. None needs a product decision.

- **7 rows have no offline witness**, meaning no file among those that import and exercise the code went red: C1 to C7.
- **4 rows are witnessed elsewhere**, meaning another test went red under the same mutation: W1 to W4, 10 tests in all.

| Row | What |
| --- | --- |
| C1, C2 | `later-migration-isolation.test.ts:253` and `:228`: two refusal fixtures that do not isolate their rule |
| C3, C4, C7 | `preset-statements.organization.test.ts:115`, `staff-preset-statements.organization.test.ts:258` and `qa-m18-w6b-preset-statements.adversarial.test.ts:252`. An insert that binds organization 2 in place of the executor's organization leaves them green. One cause: `organization-predicate-check.ts` reads an insert's column list, never its value |
| C5 | `qa-m18-w6b-preset-statements.adversarial.test.ts:222`, "differs … exactly where the organization stands". It checks one direction only |
| C6 | `m18-break-glass-runbook.test.ts:390`, "… before any cross-organization work". Moving the Stop paragraph to the end leaves it green |
| W1 | `translation-statements.organization.test.ts:188`: the same instrument limit as C3 |
| W2 | six migration text tests that assert only over the test's own expectation table |
| W3 | `account-kitchen-statements.test.ts:128`, "… and no other" (the duplicate row) |
| W4 | `m18-break-glass-runbook.test.ts:395` |

**Beside the gate: 34 isolation-titled fake tests are unsettled.** They stayed green both when their fake's
organization filter was dropped and when the fake's organization was replaced by constant 2. In the cases checked, a
second layer holds the behaviour; see *Candidates raised and not settled*. They are not findings.

Other findings, which may be deferred: **near-duplicates 2 (read)**, obsolete 0, useless 0.

## Coverage of this part

| Priority | Scope | Coverage |
| --- | --- | --- |
| 1 | migration text tests `0036` to `0055` (6 files) | All read in full and run (163 passed). Measured with an in-memory reader probe (R1 to R6); no migration file was edited |
| 1 | `application-role-privileges.test.ts` (4,025 lines) | **102 skipped, 0 offline.** Read: `:392-640` (skip helpers), `:1020-1052`, `:1960-2012`, `:2201-2250`. Triage greps for the rest. Not mutation-proved, live |
| 1 | `later-migration-isolation` refusal arms | `tests/support/later-migration-isolation.ts` mutated 25 ways (L1 to L24, L16+L23). Refusal fixtures read (`:127-322`) |
| 2 | `qa-m18-*` files part 1 did not cover | 20 offline files baselined singly (table below). Mutated through their production code: `w5-fake-interleaving`, `w6a-fake-isolation`, `w6b-preset-statements`, `w6b-translation-statements`, `w4b-executor-contract`, `w8b-runbook-sql-shape`. Read: `w8b-runbook-sql-shape` in full; `w6b-preset-statements` `:1-60` and `:190-298` |
| 3 | `fake-*` isolation tests | **23 of the 24 fakes mutated.** `fake-organization-directory` was not. Drop the organization filter in 18 (FR, FRP), plus the actor check and the wiring check in `fake-dashboard-support`. Collapse the partition in contact-submission, csp-report, kitchen-defaults and kitchen-change. Constant 2 in 22 (`this.organizationId = 2`) |
| 3 | `*-statements` isolation tests | Builder probe in three modes (below) over 19 statement modules and their offline test files. Four checker modules read in full |
| 4 | runbook text tests | `m18-break-glass-runbook`: titles and `:361-500` read, two runbook mutations (BG1, BG2). `qa-m18-w8b-runbook-sql-shape`: read in full. `m18-deploy-order-runbook`: `:100-200` and its ordering titles. `qa-m18-w7-runbook-preset-insert` and `migration-0029-runbook.adversarial`: run only (18 and 5 passed) |

`qa-m18` offline baselines, one process each:

| File | Result |
| --- | --- |
| `w1-organization-tables` | 27 skipped (live) |
| `w1b-repeat-sequences` | 3 |
| `w3-census-evasion` | 15 |
| `w3-thumbnail-cross-stamp` | 5 |
| `w4b-privilege-plan-coverage` | 77 |
| `w4b-statement-scoping` | 14 |
| `w5-fake-interleaving` | 4 |
| `w5-statement-organization-rule` | 11 |
| `w6a-fake-isolation` | 6 |
| `w6a-planted-rows-hygiene` | 12 |
| `w6a-statement-scope` | 19 |
| `w6b-preset-statements` | 72 |
| `w6b-translation-error-mapping` | 616 |
| `w6b-translation-statements` | 14 |
| `w7-runbook-preset-insert` | 18 |
| `w8a-catalogue-checks` | 50 |
| `w8a-source-guards` | 14 |
| `w8b-application-role-harness` | 8 |
| `w8b-guarded-openers` | 10 |
| `w8b-runbook-sql-shape` | 7 |

Every number except the first is tests passed.

## Verdict table

| Category | Rows | Measured | Read |
| --- | --- | --- | --- |
| **Cannot fail** | **11** (7 with no offline witness, 4 witnessed) | 11 | 0 |
| Near-duplicate | 2 | 0 | 2 |
| Obsolete | 0 | 0 | 0 |
| Useless | 0 | 0 | 0 |

## Cannot fail

"Exercised" means the probe counted at least one substitution (`AUDIT_HITS > 0`) while that file ran. A file with 0 hits
was not exercised and is not counted as green evidence.

| # | File and line | Claim (title) | Cases | Proof | Why | Status |
| --- | --- | --- | --- | --- | --- | --- |
| C1 | `packages/persistence/tests/later-migration-isolation.test.ts:253` (the row; asserted at `:322`) | "refuses an update whose organization_id is only inside a string" | 1 `it.each` row | **Measured.** L16+L23: no single-quoted string blanked, in either `dmlSegmentsOf` or `topLevelWhereOf`. 109/109 green across both later-migration files, and `ledger-forget-floor.test.ts`, the module's third importer, stayed green. Probe at baseline: `update designs set note = 'x' where id = 'organization_id = 3'` → `["update-without-organization"]`; under the mutation → `[]`. L16 alone and L23 alone each survived too, so the two blankings are redundant with each other | The fixture puts the string **before** the real `where`. `topLevelWhereOf` keeps the last top-level `where`, so the string never reaches the predicate whether blanked or not. Shape: a fixture that does not isolate the rule. **Fix:** put the string after the `where`, as the probe input does. The row does go red under L10 (the update rule switched off), so only its string clause is unguarded | |
| C2 | same file `:228` (asserted at `:322`) | "refuses an insert … (select …) with no column list" | 1 row | **Measured.** L17: drop the look-ahead `(?!\s*(?:select\|with\|values)\b)` in `namesOrganizationColumn`, so a parenthesised select reads as a column list. 109/109 green; `ledger-forget-floor` green. Probe: `insert into designs (select organization_id, id from staging)` → `["insert-without-organization"]` at baseline, `[]` under L17 | The fixture `(select * from staging)` names no `organization_id`, so reading it as a column list still refuses it. Same shape. **Fix:** use the probe input. The row goes red under L9 | |
| C3 | `packages/persistence/tests/preset-statements.organization.test.ts:115`, arm `insertUnlessHeldStatement` (`:51`) | "names the executor's organization on every tenant table it reads or writes, for any input and any organization" | 120 property runs | **Measured with the builder probe; no source edited.** `insert-slot`: the insert's `organization_id` value bound to 2 instead of the executor's, `AUDIT_HITS 120`, 14/14 green. `all` (every organization value set to 2): 5 red. **Exercised and green** (no witness): `neon-staff-preset-store.statements` (1 hit), `preset-library-bound.adversarial` (22), `preset-library-bound` (20), `qa-m18-w6b-preset-statements.adversarial` (6), `neon-preset-repository.executor` (9). **Not exercised:** `fake-preset-repository.bound-import`, where the mock did not load, and `preset-order` (0 hits) | `organization-predicate-check.ts:98-99` accepts an insert once `organization_id` is in its column list, and never reads the value bound there. `expect(statement.values).toContain(organization)` is met by the statement's own reads. So the "writes" half of the title cannot fail. **Fix:** check the value in the insert's column slot, as `statement-organization-rule.ts:106-120` already does. Live: `0054`'s `with check` probably refuses such a row. Not mutation-proved, live | |
| C4 | `packages/persistence/tests/staff-preset-statements.organization.test.ts:258`: every arm with an insert (`recordFromKitchenStatement` `:220`, `bindWorkingCopyStatement` `:245`, and each arm that writes a `staff_audit_events` row) | same title | 120 runs per arm | **Measured, builder probe.** `insert-slot` (inserts that list `organization_id` first): 240 hits, 18/18 green. `non-predicate` (every organization value not directly after `organization_id =`, which takes in the audit inserts): 847 hits, 18/18 green. `all`: 17 red. **Exercised and green** in `non-predicate` (no witness): `neon-staff-preset-store.executor` (91 hits), `neon-staff-preset-store.statements` (234), `qa-m18-w6b-preset-statements.adversarial` (42). **Not exercised** (0 hits): `qa-m13-w5a-replace-content-statements`, `qa-m13-w6a-delete-statements`, `preset-library-bound` | Same instrument limit as C3, and the same fix | |
| C5 | `packages/persistence/tests/qa-m18-w6b-preset-statements.adversarial.test.ts:222` | "differs in parameters exactly where the organization stands" | 12 builders | **Measured, builder probe.** Under the `preset-statements` mock (6 hits) and the `staff-preset-statements` mock (`insert-slot` 12 hits, `non-predicate` 42): 72/72 green each time | It asserts that every differing position holds the organization, but not that every organization position differs. So a position bound to a constant is invisible. **Fix:** also require the number of differing positions to equal the predicates plus inserted organization columns that `mutantsOf` already finds | |
| C6 | `packages/persistence/tests/m18-break-glass-runbook.test.ts:390` | "stops when the owner does not bypass row security, **before any cross-organization work**" | 1 | **Measured.** BG1 moved the paragraph from "Run the identity row first. **Stop** if `rolbypassrls` is false" to "Tell the owner." out of (a2) to the end of `docs/runbooks/m18-break-glass.md`. `m18-break-glass-runbook` stayed 51/51 green, `qa-m18-w8b-runbook-sql-shape` 7/7. The two other readers (`grep -rl m18-break-glass`) are live: `qa-m18-w8b-guard-drift-and-break-glass.live` reads only the generator SQL, and `neon-translation-store.live` cites the runbook in a comment. **By reading, no live witness** | Both assertions are `toContain`, so the "before" clause is never checked. Shape: an assertion too loose to notice. **Fix:** assert the sentence's position before (a2)'s fenced block with `expectAscending`, as `m18-deploy-order-runbook.test.ts:115-160` does | |
| C7 | `packages/persistence/tests/qa-m18-w6b-preset-statements.adversarial.test.ts:252` | "ties every tenant table to the organization in the statement as built" | 12 builders | **Measured** in the C3/C4 probe runs above: 72/72 green with 6, 12 and 42 hits | It calls `tenantTablesWithoutOrganization` only, the instrument from C3. The same fix covers it | |
| W1 | `packages/persistence/tests/translation-statements.organization.test.ts:188` | same title as C3 | 120 runs per builder | **Measured, builder probe.** `insert-slot`: 490 hits, 19/19 green. **Witness:** `qa-m18-w6b-translation-statements.adversarial.test.ts` went 4 red. Three were "…puts the executor's organization in the value of the organization_id column…", one per audit insert; the fourth was "the version insert of a publish … aligns every column with its own value" | Same instrument limit as C3 | |
| W2 | `packages/persistence/tests/migration-0043-0047-text.test.ts:259, :264, :273, :303, :310`; `migration-0048-0053-text.test.ts:702` | `:259` "is 16 in all, each on a different name"; `:264` "leads with organization_id…"; `:273` "is named within Postgres's 63-character limit…"; `:303` "is, for the presets, the same predicate as the old index…"; `:310` "is, for each singleton, unique on organization_id alone…"; `:702` "drops the one global sort-position index that 0031 created, with the predicate 0047's partial index repeats" | 6 | **Measured with the reader probe**, which edits `readMigrationFiles()`'s in-memory text. Each edit left the listed test green: R1, 0047's predicate changed (`:303`); R2, 0043's index renamed to 68 characters (`:273`); R3, 0043's columns reordered (`:264`); R4, a singleton index widened (`:310`); R6, one 0047 index removed (`:259`); R5, 0050 drops another name (`0048-0053:702`). **Each time the only red was the exact-statement test**, `0043-0047:243` or `0048-0053:370` | These read `ALL_EXPANDS`, which the test declares itself; `:702` only checks that `0031` created the index. `:303`'s second clause, `oldKey.text.endsWith(PRESETS_PREDICATE)`, is true by construction, because the text is a template that ends in that constant. Each does fire on an edit of its own expectation table, so the choice for QA is **delete, or retitle as a check of the plan table**. Shape: values the test declared itself | |
| W3 | `packages/persistence/tests/account-kitchen-statements.test.ts:128`, row "the duplicate" (`:86`) | "%s binds the organization it was built under, **and no other**" | 1 row | **Measured, builder probe.** `insert-slot` and `non-predicate`: the copy's `select ${organizationId}::bigint` bound to 2, 2 hits, 14/14 green. **Witness:** `neon-account-kitchen-store.statements.test.ts` went 3 red, among them "duplicate > gives the copy the executor's organization, not the source…". Not exercised: `qa-m18-w4b-executor-contract` (3 hits, green, makes no such claim) | It checks only `not.toContain(ORGANIZATION_TWO)`, so any third value passes "no other". **Fix:** assert that every `::bigint` value is the organization, as `neon-staff-kitchen-actions-store.statements.test.ts:1405-1420` does | |
| W4 | `packages/persistence/tests/m18-break-glass-runbook.test.ts:395` | "stops when the generator emits a STOP line, **and never emits a statement then**" | 1 | **Measured.** BG2 removed the `where not exists (select 1 from mismatch)` guard from the first emitted statement of the after-`0055` generator. `:395` stayed green. **Witnesses:** the same file's "after 0055: no statement is emitted while any STOP line exists" (1 red), and `qa-m18-w8b-runbook-sql-shape` (2 red) | It checks one prose sentence, which says nothing of what the generator emits. **Fix:** retitle it to the sentence, or delete it as covered by `:154`/`:165` | |

## Near-duplicates

| # | File and line | Twin (keep) | Proof | Keep note | Status |
| --- | --- | --- | --- | --- | --- |
| D1 | `qa-m18-w8b-runbook-sql-shape.adversarial.test.ts:85`, "emits a STOP line for every mismatch row…" (a `toContain` of `select 0 as sort_group, m.table_name, m.line from mismatch m union all`) | `:72`, "%s: is exactly the reviewed text…" (`toBe(expectedTail)`, whose `EMITTED_HEAD` holds that substring) | **Read.** Same input (`generatorOf(form)`). The exact equality implies the substring (rule d) | **By reading.** The keep did go red under BG2, which touches a different clause, so that is not proof for the shared substring | |
| D2 | same file `:124`, "reads from the literal list through a full join…" (two `toContain`s) | `:120`, "is exactly the reviewed text: it starts from the literal list…" (`toBe(CATALOGUE_QUERY_TAIL)`, which holds both substrings) | **Read.** Rule (d), as D1 | By reading; not mutated | |

## Measured gaps and instrument limits (not rows; no title claims them)

- **L7.** In `tests/support/later-migration-isolation.ts`, `isIsolatedIn` was mutated by dropping
  `nameOf(switched) === table`. Nothing reddened in either file, so an `enable` or `force` on **another** table counts.
- **L20, L21.** Dropping `(?:only )?` from `UPDATE` and `DELETE` reddened nothing.
- **`organization-predicate-check.ts`, insert branch.** It reads only the column list (C3, C4, C7, W1). This is a third
  limit, beside the `set`-only and `using` limits part 1 recorded.
- **CSP report statements.** `csp-report-statements.test.ts:11` builds under `parseOrganizationId(2)`, so constant 2
  cannot be told apart from it. Under `all`, both tests stayed green (4 hits). No offline title claims organization
  scoping for this family. Its organization arms are in `neon-csp-report-store.test.ts`, which runs only against a live
  database: not mutation-proved, live.

## Candidates raised and cleared (measured unless marked)

Mutations under `mutate2.sh` worked from a byte copy and refused when the text did not match. The restore was a `trap` on
exit, followed by `cmp`, and every run logged `RESTORED-IDENTICAL`. The L series used an earlier script; see *How it was
measured*.

| Id | Mutation | Files run | Result |
| --- | --- | --- | --- |
| L1, L2 | `isIsolatedIn` without `enable` / without `force` | both later-migration files | 2 red each |
| L3 | without the canonical policy | same | 8 red |
| L4, L5 | without the `with check` / `using` equality | same | 1 red each |
| L6 | policy on any table | same | 2 red |
| L8 | switch verb ignored | same | 4 red |
| L9 / L10 / L11 | insert / update / delete rule always satisfied | same | 21 / 14 / 18 red |
| L12 | platform allowlist off | same | 3 red |
| L13 | tables the file creates are not tenant tables | same | 2 red |
| L14 | a subquery's `where` counts as top level | same | 7 red |
| L15 | `withoutSubqueries` is the identity | same | 5 red |
| L18 | only the first DML segment read | same | 1 red |
| L19 | `create unlogged table` not read | same | 1 red |
| L22 | `returning` not a boundary | same | 3 red |
| L24 | DML read only at the start of a statement | same | 10 red |
| FR | each fake: `X.organizationId === this.organizationId` → `X.organizationId !== undefined` | own test files, one process each | **Red in all 16 fakes run:** account 14+6, session 6, account-kitchen 3+3, configuration 3, design-claim 4, thumbnail 4, held-designs 2, kitchen-change 4 (+1 `w5-fake-interleaving`), preset-repository 9, price-notice 4, rate-limit 3, sent-kitchen-view 6, staff-audit 2, staff-kitchen-actions 3, staff-kitchen-reader 5, staff-preset 9 |
| FRP | the `=== organizationId` filters of the catalogue-availability and price-book fakes | own tests | 2, 4 red |
| P | partition collapsed to organization 2: contact-submission `rowsOf`, csp `heldBy` prefix, kitchen-defaults `rowOf`, kitchen-change `rounds`/`entries` | own tests (+ `w5-fake-interleaving` for contact and kitchen-change) | 7+1, 2, 2, 4+1 red |
| K | `this.organizationId = organizationId` → `= 2`, per fake | own tests | **Red in 21 of 22:** account 16+6, session 6, account-kitchen 6, catalogue 30, configuration 3, csp 38, design-claim 5, thumbnail 4, held-designs 4, kitchen-change 6, kitchen-defaults 15, preset-repository 9, price-book 114, price-notice 6, rate-limit 3, sent-kitchen-view 6, staff-audit 2, staff-kitchen-actions 4, staff-kitchen-reader 6, staff-preset 9, translation 7. **Contact-submission: 0 red**, but `this.organizationId` is never read in `fake-contact-submission-store.ts` (only `:121` assigns it), so the mutation was equivalent; its partition is P |
| C-dsa2 | `fake-dashboard-support` `isAccountOf` ignores the organization | `organization-stamp`, `w6a-fake-isolation` | 2, 4 red |
| C-dsw | `requireSameOrganization` off | composite fake files | price-book 1, price-notice 1, kitchen-defaults 1 red |
| Builder `all` | every organization value → 2 | `session`, `account-kitchen`, `sent-kitchen-view`, `share-link`, `kitchen-change`, `price-notice`, `kitchen-defaults`, `catalogue-availability`, `design-row`, `price-dashboard-row`, `staff-kitchen` (reader), and the preset, staff-preset and translation `.organization` files | each red (1 to 30) |
| Builder `insert-slot` / `non-predicate` | as C3 / C4 | `account-statements` (15 hits), `configuration-statements` (9), `neon-price-book-store.organization.statements` (51), `session-statements` (6), `sent-kitchen-view-statements` (3), `neon-kitchen-change-store.statements` (82), `neon-price-notice-store.statements` (29), `neon-kitchen-defaults-store.statements` (27), `neon-catalogue-availability-store.statements` (44) | 3, 5, 1, 1, 2, 4, 4, 2, 2 red. The census (`organization-predicate-census.ts:66-69`), the scoping check (`organization-scoping.ts:114-122`) and `statement-organization-rule.ts` read bound values |
| BG2 | after-`0055` generator: one `not exists (select 1 from mismatch)` guard removed | both runbook files | 1 + 2 red (see W4) |

**Read and cleared:**

- **Migration text tests: the rest of `0036`, `0037-0042`, `0043-0047`, `0048-0053`, `0054`, `0055`.**
  - Exact-statement equalities pin every statement.
  - The absence regexes run over lower-cased `executableStatementsOf` text and match the banned words.
  - `0054` and `0055` sabotage their own checks, and the controls are self-tests under rule (a).
  - `0043-0047:279` reads the earlier migrations' text, so it can fail.
  - The W8a-1 bans and the on-delete tests in `0048-0053` restate the exact pin, but they fire on a coordinated edit of
    a file together with its expectation.
- **`application-role-privileges.test.ts`** (read, not mutation-proved, live). Two kinds of check:
  - **Grant-conditional skips.** `skipUnlessAuditRowsMayNameTheOrganization` (`:613`) skips, rather than fails, while
    `staff_audit_events.organization_id` lacks an `INSERT` grant. An arm that holds unconditionally backs it: from
    `:2201`, `describe.each(STAFF_TABLE_GRANTS)`, "effectively holds select, insert and update on exactly its named
    columns…". That arm asserts the `INSERT` columns equal `insertable`, which includes `organization_id` (`:1040-1048`),
    and it skips only for the table's absence. The presets `DELETE` skip (`:603`) is backed in the same way by `:1966`,
    which reads either state and asserts the store fails closed without the grant.
  - **`resolves.toBeDefined()` arms.** These await an `explain` as the application role, so a missing grant rejects with
    42501.
- **`m18-deploy-order-runbook.test.ts`.** Its ordering titles use `expectAscending` (`:115`, `:123`, `:147`, `:160`,
  `:190`).

## Candidates raised and not settled (for the next audit; not findings)

**34 isolation-titled tests** in the fake files stayed green under both FR and K for their own fake. The count is by a
title pattern and includes a few non-isolation sweeps, such as `fake-staff-kitchen-reader`'s "isolated world" pair.

- **Settled by a second mutation, and so excluded from the 34.** P-kc settled four kitchen-change rows, among them "gives
  each organization its own round for the same day": they are guarded by `tables.rounds.of(organizationId)`, a
  partition keyed by the constructor's parameter.
- **Measured for the staff stores' "does not take a session of the other organization as live"
  (`fake-staff-audit-store`, `fake-staff-kitchen-actions-store`, `fake-kitchen-change-store`).** Each layer was
  mutated alone, and each time these stayed green: the session fake's filter (C-sess), the account fake's filter
  (C-acct2), and `isAccountOf` (C-dsa).
  - That three layers each hold the behaviour is **inferred** from this, not proved: the rule is one file at a time, so
    no run broke all three together.
- **The rest:**
  - `fake-session-store.two-organizations` (`findLive`, `findLiveWithoutRetry`, the two `create` refusals, the joined
    factory);
  - `fake-account-store.two-organizations` and `fake-account-email-change.two-organizations`: global-key refusals and
    "is partitioned";
  - `fake-account-kitchen-store`: rename, duplicate, and "leaves the other organization's rows alone…";
  - `fake-held-designs`: re-plant;
  - `fake-preset-repository.cross-organization`: three rows;
  - `fake-price-notice-store`: three rows;
  - `fake-rate-limit-store`: two rows;
  - `fake-sent-kitchen-view-repository`: two rows;
  - `fake-staff-kitchen-actions-store`: "acts on a kitchen of its own organization…";
  - `fake-staff-kitchen-reader`: "keeps a kitchen changed after seen when only the other organization holds a mark";
  - `fake-staff-preset-store.cross-organization`: two rows.

  Why these survive (by reading, **inferred**): a global key's collision refusal (`!== this.organizationId`), a partition
  keyed by a parameter, or a lookup through another fake.
- **Builder-probe runs that did not reach the code** (not evidence either way):
  - `neon-staff-kitchen-actions-store.statements`: under `all`, 17 hits and 100/100 green. Its "binds the scope's
    organization, and no other value, for every ::bigint" arm (`:1405-1420`) builds its writes through builders the mock
    did not wrap.
  - `neon-staff-preset-store.executor`: under `all`, 675 hits, 130/130 green. It makes no organization claim.
  - `share-link-statements` under `non-predicate`: 0 hits, because its organization values all sit in predicates; it went
    red under `all`.

## How it was measured

- **Runner:** `npx vitest run --reporter=verbose`, never a package suite, at most one vitest process at a time.
- **Breaches of the dispatch's single-file rule, disclosed:**
  - The migration text baseline ran 6 files in one process.
  - L1 to L24 and the L16+L23 combination ran the two later-migration files in one process each.
  - The L-series probe runs (PL1623, PL17) ran the probe with `ledger-forget-floor` in one process.
  - Every run from the fakes onward was one file per process (`mutate2.sh`).
- **The L series used an earlier script.** It had no `trap`: it ran `cp` and then `cmp` in sequence inside the script,
  and the script's output was piped through `cut`. Each run printed `RESTORED-IDENTICAL`, and `git status` was clean
  afterwards.
- **Reader probe** (`zz-m18audit3-reader-probe.test.ts`, deleted):
  - It calls `vi.mock("../src/migration-files.js")` and applies find/replace edits to `readMigrationFiles()`'s in-memory
    text, then runs `await import(<target test>)`. Each edit must occur exactly once.
  - With no edits it reproduced the direct run: 33 passed both ways.
- **Builder probe** (`zz-m18audit3-bp-<module>.test.ts`, generated from a scratchpad script, deleted):
  - It calls `vi.mock("../src/<module>.js")` and wraps every exported `*Statement(s)`. The scope's `sql` tag is reached
    through a `Proxy`, which replaces a value equal to the scope's organization with organization 2.
  - The three modes differ in which such value is replaced:
    - `insert-slot`: the value that fills an insert's select or values list when `organization_id` is the first column;
    - `non-predicate`: any such value not directly after `organization_id =`;
    - `all`: every such value.
  - `AUDIT_HITS` counts the substitutions.
- **Neither probe edits a migration, a statement module or DML text on disk.** No database was reachable.
- **Isolation-module probe** (`zz-m18audit3-probe.test.ts`, deleted): it ran five inputs through
  `laterMigrationIsolationFindings`. Its output is quoted in C1 and C2.
- **Runbook mutations BG1 and BG2** edited `docs/runbooks/m18-break-glass.md` in this worktree. Each was restored and
  checked with `cmp`. The runbook is not a migration and not DML.

## Limits

**A file with no row is not proven clean.**

**Not looked at beyond part 1's triage greps:**

- **`neon-*.statements` files whose organization arms were not targeted:**
  - `neon-account-store`, `neon-design-thumbnail-store` and `neon-staff-audit-store`, whose builders live in modules that
    were not mocked;
  - `neon-translation-store` (beyond the C3/W1 run);
  - `neon-kitchen-usage-reader.*`;
  - `account-email-change-statements` and `contact-submission-statements`, whose builders are in store modules.
- **`qa-m18` files baselined but not read or mutated:** `w1b-repeat-sequences`, `w3-census-evasion`,
  `w3-thumbnail-cross-stamp`, `w4b-privilege-plan-coverage`, `w4b-statement-scoping`, `w5-statement-organization-rule`,
  `w6a-planted-rows-hygiene`, `w6a-statement-scope`, `w6b-translation-error-mapping`, `w8a-catalogue-checks`,
  `w8a-source-guards`, `w8b-application-role-harness` and `w8b-guarded-openers`.
- **Other test files:** `qa-m10-s2`, `qa-l3-s3` and `qa-l3-s4`.
- **Runbook text tests:** `qa-m18-w7-runbook-preset-insert`, `migration-0029-runbook.adversarial`, the rest of
  `m18-deploy-order-runbook`, and `m18-break-glass-runbook` outside `:361-500`.
- **`application-role-privileges.test.ts`:** all but the line ranges listed above.

**Not run, by constraint:** every live and application-role arm, the persistence suite as a whole, Playwright, a dev
server and `ci:local`. "No offline witness" in C1 to C7 means none in the named importers, not none in the whole suite.

**Next baseline:** these files' next baseline remains `3021a3a8`. The files listed above are owed a named follow-up
scope.

## Resolution (added by the coordinator, 2026-12-23)

All 11 rows (C1 to C7, W1 to W4) are fixed in `c94e1649`, each shown red under its mutation *[relayed from the fixing agent; the coordinator re-ran only the new helper's test]*. No production statement failed the stricter checkers.
