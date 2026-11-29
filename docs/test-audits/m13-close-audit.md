# Test audit, 2026-11-17: M13 close (the staff "Presete" screen)

Files changed by this audit: **this report only.** No test and no production file was edited.

Every mutant was applied in the auditor's own worktree (`.claude/worktrees/agent-a9dc2bd4a2109538a`, its branch moved to `0f9b605c`).
Each was made from a byte copy of the one file it changed and checked with `cmp` after the restore. A hand mutant was restored as a
separate command; the matrix driver restored inside its own script (Appendix B).
Two domain mutants that a web test had to see were rebuilt into `dist`; after the restore, `dist` was rebuilt again and `cmp`-checked
against its own byte copy. Two throwaway probe copies of test files (`zz-audit-probe-*`) were run and then deleted. Before this report
was added, `git status --porcelain` was empty and no `*.auditbak` or `zz-audit*` file remained.

## Gate number, stated plainly

**"Cannot fail" findings: 3 rows, all measured: C1, C2 and C3.** By ADR 0152 Amendment A they are fixed before M13 is marked Done.

- **C1** is a title that claims a default its fixture never exercises:
  - `staff-kitchen-preset-route.adversarial.test.ts:459` says "from the sent copy **by default**", but it sends `version: "sent"`.
  - With the default changed to `"current"`, it stays green.
  - The witness is `staff-kitchen-preset-route.test.ts:261`, which goes red.
- **C2** and **C3** are the shape the fix-up added to the six: a property whose arm runs zero times because its generator rarely
  produces the population, with no floor per arm (ADR 0152 decision 1.5).
  - Both are in `packages/configurator-domain/tests/staff/qa-m13-w2c-preset-audit-reading.adversarial.test.ts`.
  - Under a mutant that breaks one action's arm, C2 stayed green in 2 of 10 runs and C3 in 3 of 10.
  - Both are witnessed by `qa-m13-w1b-preset-audit-action.adversarial.test.ts` (which has a floor). C2 is also witnessed by
    `preset-audit-action.test.ts`.
  - **As in M10's C1, the witness proves the mutant landed. It does not clear the test.** Each fix is a stated floor per arm (or a
    generator that always yields an accepted detail per action), so the coordinator may weigh how cheap it is.

Other findings: near-duplicate 5 rows (4 measured, 1 read). No obsolete and no useless test was proven. These may be deferred.

## Range and population

- Branch `claude/presets-admin-panel-54e212`, **HEAD `0f9b605c`** ("W8b, the administrator's 'Salvează ca preset' on a customer's
  kitchen"). Range **`c48992e8..0f9b605c`**, as the dispatch named it. `c48992e8` is the merge of PR #17. The range is 86 commits.
- Population: `git diff --name-only --diff-filter=AM c48992e8..0f9b605c -- '*test*' '*spec*'` gives **350 files**, with 72,685
  lines added and 2,029 removed:

  | Package | Test files | Support modules | Added / modified |
  | --- | --- | --- | --- |
  | `apps/web` | 226 | 40 | 165 / 101 |
  | `packages/configurator-domain` | 16 | 0 | 9 / 7 |
  | `packages/persistence` | 50 (7 of them `*.live.test.ts`) | 18 | 58 / 10 |

  One test file was deleted in the range and cannot be audited: `apps/web/tests/app/api/staff/qa-l3-s7-buckets-and-concurrency.adversarial.test.ts`.
  No e2e spec changed. Two e2e support modules did.
- **Coverage gap, carried forward.** M10's report named `d3cb086b` as the next baseline. `d3cb086b` is the merge-base of itself and
  `c48992e8`, so it is an ancestor. The **148 files (127 of them test or spec files) changed in `d3cb086b..c48992e8`** (M11 and M12) are
  covered by no report. **The next audit's baseline is `0f9b605c`.**
- **Baselines, run unmutated in the worktree after `pnpm install --frozen-lockfile --prefer-offline` and a build of `dist` for the
  domain, three-adapter and persistence packages:**
  - web: 1,404 files, 35,762 tests passed and 2 skipped, green, in 4 min 20 s;
  - domain: 481 files, 14,202 tests, green;
  - domain without `tests/dist-module-graph.test.ts`: 480 files, 14,200 tests. This is the baseline of every domain witness run,
    because that file goes red under any mutant.

## How it was run

1. **Canary.** The worktree's `apps/web/node_modules/@lemnaria/*` links resolve to the worktree's own packages; `import.meta.resolve`
   gave `…/agent-a9dc2bd4a2109538a/packages/configurator-domain/dist/index.js`. The domain mutant `PRESET_THUMBNAIL_WIDTH_PX` 1280 to
   1281 was rebuilt into `dist` and turned 53 web tests red in `tests/app/api/designs` and `tests/lib/server/preset`.
2. **Static triage by script** over every case in scope. It flags no assertion, weak matchers only, a source read, a loop, an early
   return, and `it.fails`/`skip`/`only`.
   - Hits: 27 no-assert, 11 weak-only, 20 source-read, 21 early-return and 458 loop.
   - Scope has no `it.fails`, `skip`, `todo` or `only`. The only conditional skips are the live-database guards and two `it.skipIf`
     arms (Appendix A).
   - Every no-assert hit read in an M13 file asserted through a helper (`expectRefusedAsNotFound`, `expectNotFoundAndNothingWritten`,
     the kept-cap proofs). The hits in older files and in persistence were not all read.
   - A second script found every case whose assertions are all negative (193). Those in M13 files were read.
   - A third script found identical titles and bodies across the scope (Appendix A).
3. **A kill matrix of line-level mutants.** The operators were:
   - comparison flips, `&&`/`||`, `??` to `||`, `some`/`every`;
   - `true`/`false`, `!` removal, `+ 1`/`- 1`;
   - an integer + 1 in an upper-case constant.

   Each module's mutants were run against a feature set of test files:
   - `staffserver`: 40 files, the staff preset routes and every `qa-m13-w2*`, `w5d`, `w6d` and `w7*` route file;
   - `exempt`: 79 files;
   - `presetsave`: 79 files;
   - `staffclient`: 32 files, every `tests/staff/*preset*` and `qa-m13-*`;
   - `audit`: 40 files;
   - `room`: 10 files;
   - `proxy`: 17 files;
   - `domain`: 32 files.

   In all, **839 mutants over 41 modules** ran: 713 web and 126 domain (Appendix B). A survivor was a lead, and it became a row only
   where a test's **title** names the behaviour the mutant breaks.
4. **Title-directed mutants by hand**, each re-run in its own copy, restore and `cmp` cycle, and quoted in the rows: C1's default,
   C2's and C3's arms, every duplicate's shared code, the exemption deadline at 249 and at 251, and a lapsed deadline read as exempt.
5. **Probes.** Two throwaway copies of test files were run and deleted:
   - one logged which row of `qa-m13-w7h-no-wait-ui` returns early;
   - one counted the accepted details each arm of `qa-m13-w2c` sees.
6. **Whole-suite runs:**
   - domain, under C2's mutant and under C3's mutant;
   - web, under the dialog-open-on-mount mutant (Appendix A, *Unguarded*).

Not run, by constraint:
- the persistence package: no suite and no file, so its 50 test files and 18 support modules were read, and only in part (see
  *Limits*);
- the 7 live files, by the dispatch;
- Playwright, a dev server and `ci:local`;
- the three-adapter package, which has no file in scope.

Nothing that writes to a database was mutated.

## Verdict table

| Category | Rows | Measured | Read |
| --- | --- | --- | --- |
| **Cannot fail** | **3** | 3 | 0 |
| Near-duplicate | 5 | 4 | 1 |
| Obsolete | 0 | | |
| Useless | 0 | | |

## Cannot fail (3), fix before M13 is Done

| # | File:line | Title | Cases | Proof (measured) | Why | Status |
| --- | --- | --- | --- | --- | --- | --- |
| C1 | `apps/web/tests/app/api/staff/staff-kitchen-preset-route.adversarial.test.ts:459` | "makes the preset from the sent copy by default, and from the current one only when it is asked for" | 1 | **Mutant:** `apps/web/src/lib/server/staff/staff-kitchen-preset.ts:98`, `DEFAULT_VERSION` changed from `"sent"` to `"current"`. Run with the three `staff-kitchen-preset-route*` files: 1 of 100 red, and it is the **witness**, `staff-kitchen-preset-route.test.ts:261` ("makes the preset from the copy the shop was sent when the request names no version, and from the current one when it says so"). `:459` stays green. So do the never-sent rows at `:430` and the revoked-copy test at `:449`, whose titles do not name the default. | The first request sends `fields: { version: "sent" }`, so the default branch (`version ?? DEFAULT_VERSION`, `:153`) is never taken: the fixture does not isolate the rule. **No dated decision found records the default.** ADR 0180 decision 3 admits an absent `version` on the 3D read and leaves the copy to `shownDesignOf`; the W8a and W8b rulings (`M13-staff-presets-screen.md`) say which copy the page sends, not what the route assumes when none is sent. The default's only statements are `DEFAULT_VERSION = "sent"` (`:98`), `test.ts:261` and this title (searched: `docs/decisions/0180*`, `0186*`, the M13 plan). The coordinator may weigh that, as the M8 report did for its C1 and C3. Fix: send no `version` in the first request, or retitle it as the explicit `"sent"` case and leave the default to `:261`. | |
| C2 | `packages/configurator-domain/tests/staff/qa-m13-w2c-preset-audit-reading.adversarial.test.ts:195` (`it.each` at `:194`) | "%s keeps of an accepted detail its own keys and nothing else, and what it keeps is frozen" | 6 | **Population probe:** five runs counted 0 to 3 accepted details per action out of 800 generated, and in three of the five runs at least one action got **0**, so that arm asserted nothing. **Mutant:** `src/staff/preset-audit-action.ts:122`, the detail of `preset-made-from-kitchen` alone left unfrozen (`action === "preset-made-from-kitchen" ? { presetId } : Object.freeze({ presetId })`). Over 10 runs of the file, the `preset-made-from-kitchen` case went red in 8 and **stayed green in 2**. In the whole domain run (480 files, 14,200 tests) it stayed green. The **witnesses** went red there: `preset-audit-action.test.ts` "reads preset-made-from-kitchen with its own detail, frozen, and nothing else", and `qa-m13-w1b-preset-audit-action.adversarial.test.ts` "reads an accepted entry back as itself, frozen, with the keys of its action and no others". | The property returns early (`if (!reading.ok) return;`, `:200`) for every detail the reader refuses. `arbitraryDetail` (`:130`) yields 0 to 3 accepted details per action in 800 draws, and the test has no floor per arm. So on a seed that draws none, the arm cannot fail. This is the shape "a loop or arm that runs zero times because its fixture never produces the population" (skill, *What to look for*), and ADR 0152 decision 1.5 requires a floor per arm. Fix: count accepted details per action and assert a floor, as the w1b test does for its total (`acceptedCount > 50`), or generate a valid detail per action. | |
| C3 | the same file, `:213` (`it.each` at `:212`) | "%s reading its own output again gives the same entry (the write path reads what the read path returns)" | 6 | **Population probe:** out of 500 generated, in **every one** of five runs one to four of the six actions got 0 accepted details. **Mutant:** in `readNamedEntry` (`src/staff/preset-audit-action.ts:117`), add `if (action === "preset-shown" && Object.isFrozen(detail)) return refused("INVALID_DETAIL");`, so a shown entry read back from its own frozen output is refused. Over 10 runs the `preset-shown` case went red in 7 and **stayed green in 3**. The **witness** is `qa-m13-w1b…` "reads an accepted entry back as itself…", red in the whole domain run, where C3 happened to be red as well. | Same shape and same early return (`:218`), over 500 runs. Same fix. | |

## Near-duplicate (5), may be deferred

| # | File:line | Title | Cases | Proof | Keep | Status |
| --- | --- | --- | --- | --- | --- | --- |
| D1 | `apps/web/tests/app/api/staff/staff-kitchen-preset-route.test.ts:475` | "answers 503, never 201, when the audit row cannot be committed" | 1 | **Measured.** The same input and call as `staff-kitchen-preset-route.adversarial.test.ts:936`: `plantCustomerKitchen()`, `auditBehaviour = "reject"`, `version: "current"`. Its two assertions (503, no audit row) are a subset of `:936`'s. **Mutant:** `staff-kitchen-preset.ts`, `recordPreset`'s catch answers `{ kind: "recorded" }` for any error other than a full library. Both go red, with 5 other adversarial tests. | **Keep** `adversarial:936`, which went red and also checks that the answer carries no preset id or driver text and that no `succeeded` line is logged. Implied by its twin over identical input (rule d). | |
| D2 | `apps/web/tests/qa-m13-w2a-proxy-staff-image.adversarial.test.ts:134` | "leaves %s on the page policy" | 6 of its 7 rows | **Measured.** Six rows send the same path through the same `policyOf` as rows of `proxy-staff-preset-image.test.ts:30` "is not set on %s": the staff list, a preset's own address, its `/visibility`, a kitchen's `/image`, `/image/x`, and `/ro/…/image`. **Mutant 1:** `src/proxy.ts:444`, `image === "image"` changed to `image !== undefined`. It reddens the plain "a staff preset's other action" row and the adversarial "a staff action on a preset" row. **Mutant 2:** `rest.length === 0` changed to `rest.length <= 1`. It reddens the plain "the staff image with a segment after it" row and the adversarial "an image with a segment after it" row. | **Keep** the plain table: it has 11 rows, and its rows went red. Keep the adversarial file's seventh row, "a staff page", which the plain file lacks. ADR 0152 decision 1.2: an adversarial file adds cases and does not restate them. | |
| D3 | `packages/configurator-domain/tests/account/capabilities.test.ts:119`, `:123`, `:127`; `qa-m13-w7a-rate-limit-exempt.adversarial.test.ts:20`, `:28` | "is a listed capability"; "%s holds it" (operator, administrator); "the client never holds it"; "the client's set is exactly what it was…"; "is held by exactly the roles that are not the client" | 6 | **Measured with three mutants** of `src/account/capabilities.ts`: the operator loses `rate-limit.exempt`; the client gains it; it is dropped from `CAPABILITIES`. Each goes red with a whole-set pin in the same file: `:73` "operator", `:67` "client", and `:73` with `:87` "administrator gains only rate-limit.exempt…". Each assertion here asks the same `hasCapability(role, "rate-limit.exempt")`, or reads the same `ROLES`, that the pins enumerate. | **Keep** the whole-set pins `capabilities.test.ts:67`, `:73`, `:87` and `:107`. They went red under all three mutants and are the "whole set pinned" guard. Also keep the odd-name rows (`:131`, `w7a:71`, `w7a:75`), which no pin covers. `w7a:35` and `w7a:42` partly restate `:28` and `:107`, but add a check of their own, so they are not listed. | |
| D4 | `packages/configurator-domain/tests/staff/qa-x2-staff-audit-fold-in.adversarial.test.ts:65`; `dashboard-audit-action.test.ts:103` | "lists the kitchen actions first, then the dashboard's, then the presets', each once"; "follow the kitchen actions in the staff audit list, before the preset actions, each once" | 2 | **Measured.** Mutant: `src/staff/staff-audit-action.ts:53-54`, the dashboard and preset spreads swapped. Six tests go red: these two; `staff-audit-action.test.ts:32`; `preset-audit-action.test.ts:45`; `contract-surface.test.ts:215`; and `qa-x2…:99`. Both rows' slice assertions are implied by `staff-audit-action.test.ts:32`'s exact `toEqual` of the whole list. Their uniqueness lines (`new Set(…).size`) are identical to each other. | **Keep** `staff-audit-action.test.ts:32` (red) and one of the two identical uniqueness assertions. Keep `contract-surface.test.ts:215`: it reads the **barrel**, and no other test asserts the barrel exports these two lists. Keep `preset-audit-action.test.ts:45`, which also reads every preset action through the staff reader. | |
| D5 | `packages/persistence/tests/presets-delete-grant-state.test.ts:9` | "names what was held, so a red privilege test says which grant is wrong" | 1 | **Read** (persistence not run). The input `["DELETE", "SELECT", "TRUNCATE"]` is one of the 256 subsets that `qa-m13-w6a-grant-state-and-runbook.adversarial.test.ts:99` sweeps through the same `presetsDeleteGrantStateOf`, with the same `toThrow("[DELETE, SELECT, TRUNCATE]")`. | **Keep** the adversarial sweep, `:99`. Not measured: both are self-tests of a test-support instrument (rule a), and the persistence suite was not run. Rule (d) applies by reading. | |

## Appendix A: candidates raised and cleared, so they are not raised again

**Measured and cleared:**
- `apps/web/tests/app/configurator/configure/save-as-preset-library-full-and-gone.dom.test.ts:208`, "…never end in an ellipsis".
  - With "…" appended to `presetSave.refusal.libraryFull` in `ro.json`, the Romanian row goes red, so the clause can fail by copy.
  - A CSS truncation is not this test's to see. It is guarded by the sheet scan
    `staff/staff-kitchen-3d-screen.preset-answers.dom.test.ts:219`, which reads `save-as-preset.module.css`.
- `qa-m13-w7h-no-wait-ui.adversarial.dom.test.ts:289` and `:343`, `if (stillThere.length === 0) return;`. The probe logged that all
  13 status rows and all 7 note rows assert; the early return never fired.
- `qa-m13-w2b-buckets.adversarial.test.ts:125` and `:169`, `it.skipIf`: each arm runs on 2 of the 3 routes (`staff-preset-write-routes.ts:106-139`).
- **The exemption deadline, `LIMIT_EXEMPTION_DEADLINE_MS`:**
  - **At 251:** red by assertion in `limit-exemption.test.ts:281` (the literal pin, `expected 251 to be 250`), in the w7a sweep
    "a lookup answering live after 250 ms: exempt is false", and in the mint edge row "…after 250 ms…: 429" (`expected 201 to be 429`).
  - **At 249:** red by assertion in the same pin, in the sweep's 249 ms row, and in the mint edge's 249 ms row.
  - **Under 251, ten tests fail only by a 30 s timeout:**
    - the 8 rows of `qa-m13-w7b-design-routes-exemption` "a 429 after a lookup that hangs past its deadline is the visitor's 429
      byte for byte";
    - `qa-m13-w7a-mint-exemption` "a staff 429 after a failed exemption lookup, thrown or hung, is the visitor's 429 byte for byte";
    - `qa-m13-w7a-mint-exemption` "the ownership read is given no signal…".

    They advance the clock by exactly 250 and then await. They are not rule (c) rows. Under the mutant "a lapsed deadline reads as
    exempt" (`limitExemptionOf`'s catch returning `true` for `LimitExemptionDeadlineError`), the 9 hang-titled tests go red **by
    assertion**, and the deadline's value has assertion guards above. Each costs 30 s under a deadline-value mutant, and asserting
    before awaiting would remove that cost.
- **`presetFromCustomerDesign`'s `UNKNOWN_BUILD_ID` check (domain `:68`) disabled, `dist` rebuilt:**
  - 3 domain tests went red;
  - the three `staff-kitchen-preset-route*` files stayed green, 100 of 100. Their row "a kitchen with a body the catalogue does not
    hold" is still refused 422 by a later check;
  - no web title names this refusal, so the domain tests own it.
- `qa-m13-w2a-proxy-staff-image.adversarial.test.ts` "is set on exactly the two image shapes over every path made of these segments".
  It went red under D2's mutant 1, but stayed green under mutant 2 because its 500 random paths missed `/api/staff/presets/<id>/image/x`.
  It is a sampling property; the table rows cover that path.
- `staff-kitchen-preset-route.adversarial.test.ts:961` has the comment "These stay red until the two are one write". It is stale: the
  tests are green and go red under D1's mutant. This is a comment, not a test finding.

**Read and cleared:**
- **Source scans, checked against rule (b).** Each is an absence claim with a behaviour test beside it:
  - `qa-m13-w7d-write-sources-name-no-limiter`: its behaviour guard, `qa-m13-w7d-four-routes-never-limit`, is named in its doc comment;
  - `qa-m13-w7e-scan-gaps`, `route-limiter-exemption-scan`, `own-account-exemption-scan`: ADR 0187 says every route "asks through
    the one shared, cross-site-guarded helper";
  - `qa-m13-w5h-working-copy.adversarial.dom.test.ts:417`: the lock is asserted by behaviour at `:400`;
  - `qa-m13-w4b-writes.adversarial.dom.test.ts:1147` and `qa-m13-w4a-cards.adversarial.dom.test.ts:595`/`:822`;
  - `staff-presets-working-copy-route.test.ts:295`;
  - `staff-kitchen-3d-screen.preset-answers.dom.test.ts:219`;
  - the migration and runbook text tests in persistence.
- **Self-tests of instruments (rule a):**
  - `apps/web/tests/support/staff-preset-store-registry.test.ts`: feeds one method it must run and one it must refuse. Note: it is
    not titled as a control, as rule (a) asks;
  - `qa-m13-w6a-grant-state-and-runbook:50` "sweeps all 256 sets…" is the sweep's stated floor;
  - `presets-delete-grant-state.test.ts:24` is a literal pin of the runbook's skip wording, which `presets-delete-grant-runbook.test.ts:108`
    reads.
- **Inseparable overlap, kept by rule (d):** `staff-write-limits.test.ts` and `qa-m13-w7d-four-routes-never-limit` both assert that
  the note, status and unhide writes count nothing. Their inputs differ (`MANY_WRITES` against preloaded counters and failing stores).
- **Identical titles across files:** 58 titles (script). All but D1 to D4 are parallel tests of different routes or pages.
- `qa-m13-w7a-kept-caps.adversarial.test.ts`: 25 literal pins of kept figures (ADR 0152 decision 1.4). Two figures have a second
  literal pin elsewhere (`STAFF_PRICE_USAGE…` 120, `CONTACT_NEW_PER_BLOCK_HOUR…` 3). They were not filed.
- `qa-m13-w3-screen.adversarial.dom.test.ts:451` "makes React complain of no duplicate key": it can fail if the reader stops
  refusing the doubled list, so it is cleared.

**Unguarded behaviour: matrix survivors that no title names.** These are not findings; they are recorded for the coordinator.
- **`staff/staff-preset-from-kitchen-dialog.tsx:85`, `useState(false)` changed to `true`.** **Measured:** the mutant survived the whole web
  suite. **Read from the code, not observed:** the W8b dialog would then open on its own when the 3D page loads for an
  administrator, and mark the scene inert.
  - **The whole web suite stayed green** (1,404 files, 35,762 tests).
  - No test asserts the dialog is closed at an administrator's first draw. `preset.dom.test.ts:197` checks an operator, and
    `preset-screen:114` checks after a role switch.
  - Playwright was not run.
- The same file:
  - `:164` and `:166`: the focus-return guard;
  - `:253`: `aria-modal`;
  - `:245`, `:262` and `:307`: `aria-hidden` on decorative marks;
  - `:147`: the observer's `subtree`, equivalent while `<main>` is a direct child.
- `staff/use-preset-from-kitchen.ts:74`: `forgetRefusal` inverted, so a refusal line survives reopening.
- `staff/use-staff-preset-delete.ts`:
  - `:81`, the initial `hasFailed`: equivalent, because `open` resets it;
  - `:145`, a failure line shown while the delete is out;
  - `:156`, `:311`.
- `staff/use-preset-drag.ts:35-38`: whether a pointer exactly on a card's edge is inside it.
- `staff/use-staff-presets.ts`:
  - `:116` and `:174`;
  - `:213`, `TOAST_VISIBLE_MS`: the plan calls 6 s "a figure of the implementer's own", and both toast tests read the constant;
  - `:493`: equivalent, given the 1..n check.
- `lib/server/preset/preset-authoring-policy.ts:58`: `mayAuthorPresetsAs` failing open when the policy throws. No test makes it throw.
- `preset/preset-authoring-store.ts:50` and `:175`: the default `canAuthorPresets` and the context default.
- `lib/server/preset/preset-save-body.ts`:
  - `:72`, the envelope allowance. `preset-save-route.test.ts:323` sends 800,000 bytes against a bound of about 707,000;
  - `:87`, the name pre-bound;
  - six type-only lines, which are equivalent.
- `persistence/preset-save-client.ts:192`.
- `staff/staff-preset-order-wire.ts:24`.
- `staff/staff-audit-rows.tsx:70`, `:173`, `:195`, `:354`.
- Equivalent, or not M13 lines:
  - `staff-kitchen-preset.ts:296`, `staff-preset-writes.ts:287`, `judge-account-request.ts:293`, `use-focus-after-delete.ts:77`,
    `staff-preset-card.tsx:231`, `staff-presets-screen.tsx:281`, `proxy.ts:340`;
  - in `room/preset-listing.ts`, 14 survivors, all on lines older than M13. The `room` set missed their tests; the M13 lines 219-227
    have no survivor;
  - domain `preset-limits.ts`, 13 survivors on pre-M13 constants. The web canary witnesses the width.

## Appendix B: the matrix

Restores were done inside the driver script, by copying the byte copy back and running `filecmp`, not as a separate shell command.
Every row the report cites was re-proved by hand.

**Domain (126 mutants):**

| Module | Mutants | Survived |
| --- | --- | --- |
| `preset/preset-from-customer-design` | 23 | 2 (type-only) |
| `preset/preset-limits` | 19 | 13 (pre-M13 lines) |
| `preset/preset-name-facts` | 1 | 0 |
| `staff/preset-audit-action` | 23 | 1 (type-only) |
| `staff/staff-audit-action` | 54 | 1 (type-only) |
| `account/capabilities` | 6 | 0 |

**Web (713 mutants; 648 killed, 64 survived, 1 timeout):**

| Module | Set | Mutants | Survived | Timeout |
| --- | --- | --- | --- | --- |
| `lib/server/rate-limit/limit-exemption` | exempt | 5 | 0 | 1 (the 251 mutant; also red by assertion, Appendix A) |
| `lib/server/rate-limit/limits-unless-exempt` | exempt | 2 | 0 | 0 |
| `lib/server/rate-limit/judge-account-request` | exempt | 5 | 1 | 0 |
| `lib/server/preset/preset-update-target` | presetsave | 9 | 0 | 0 |
| `lib/server/preset/preset-save-body` | presetsave | 49 | 13 | 0 |
| `lib/server/preset/preset-save-responses` | presetsave | 5 | 0 | 0 |
| `lib/server/preset/preset-authoring-policy` | presetsave | 3 | 1 | 0 |
| `lib/server/preset/preset-update-candidate` | presetsave | 4 | 0 | 0 |
| `persistence/preset-save-client` | presetsave | 14 | 1 | 0 |
| `persistence/fetch-configuration-repository` | presetsave | 44 | 0 | 0 |
| `preset/preset-authoring-store` | presetsave | 28 | 2 | 0 |
| `staff/staff-preset-order-wire` | staffclient | 7 | 1 | 0 |
| `staff/staff-preset-write` | staffclient | 9 | 0 | 0 |
| `staff/staff-preset-from-kitchen-client` | staffclient | 11 | 0 | 0 |
| `staff/use-staff-preset-delete` | staffclient | 23 | 4 | 0 |
| `staff/use-staff-preset-order` | staffclient | 29 | 0 | 0 |
| `staff/use-preset-drag` | staffclient | 27 | 4 | 0 |
| `staff/use-preset-working-copy` | staffclient | 9 | 0 | 0 |
| `staff/use-preset-from-kitchen` | staffclient | 6 | 1 | 0 |
| `staff/use-focus-after-delete` | staffclient | 11 | 1 | 0 |
| `staff/staff-preset-card` | staffclient | 14 | 1 | 0 |
| `staff/staff-presets-screen` | staffclient | 31 | 1 | 0 |
| `staff/staff-preset-from-kitchen-dialog` | staffclient | 25 | 8 | 0 |
| `staff/use-staff-presets` | staffclient | 77 | 4 | 0 |
| `lib/server/staff/staff-preset-writes` | staffserver | 29 | 1 | 0 |
| `lib/server/staff/staff-presets` | staffserver | 9 | 0 | 0 |
| `lib/server/staff/staff-preset-working-copy` | staffserver | 5 | 0 | 0 |
| `lib/server/staff/staff-kitchen-preset` | staffserver | 30 | 1 | 0 |
| `lib/server/staff/staff-preset-store-failures` | staffserver | 3 | 0 | 0 |
| `lib/server/staff/staff-preset-wire-of` | staffserver | 4 | 0 | 0 |
| `lib/server/staff/staff-body-judgement` | staffserver | 3 | 0 | 0 |
| `staff/staff-audit-wire-reading` | audit | 57 | 0 | 0 |
| `staff/staff-audit-rows` | audit | 21 | 4 | 0 |
| `room/preset-listing` | room | 28 | 14 | 0 |
| `proxy` | proxy | 77 | 1 | 0 |

**Not reached by the matrix:**
- the staff routes' own files under `app/api/staff/presets/**` and `kitchens/[id]/preset`;
- `staff-preset-wire.ts` and `staff-presets-grid.tsx`;
- `staff-unavailable-screen.tsx`, `staff-kitchen-3d-screen.tsx` and `staff-kitchen-view.tsx`;
- `save-as-preset.tsx`, `use-save-as-preset.ts`, `update-mode-chrome.tsx` and `hydrate-and-configure.tsx`;
- `preset-carousel-dialog.tsx`, `limit-policy.ts`, `price-dashboard-service.ts` and `staff-audit-log.ts`;
- the account services, `content.ts`;
- everything in `packages/persistence/src`, which is never mutated where it writes, and not run here.

## Limits

- **A file with no row is not proven clean.** The matrix reached the modules in Appendix B through their feature sets. The modified
  files outside those sets were covered by static triage and reading of their changed hunks only:
  - the account routes;
  - the price-dashboard routes, whose M13 change is mostly deleted limiter cases;
  - `i18n/*`, `staff-audit-screen`, `staff-notes`, `staff-status-control`, `unhide-banner`;
  - the `qa-l3-*` files.
- **Persistence, by reading only.** The 50 test files and 18 support modules were triaged by script. Read in part:
  - the grant-state, fake-delete and small files.

  Read by title only:
  - the statement tests;
  - the shared contracts;
  - the 7 live files.

  Rows that need a persistence run are for the coordinator to settle in the main checkout.
- **Not run:** Playwright and the two e2e support modules; the persistence suite; a dev server; `ci:local`.
- **The unaudited range `d3cb086b..c48992e8`**: 148 files, 127 of them tests. See *Range and population*.
- **The driver, as run.** The matrix script had three defects. Each was found and repaired, and its rows were rerun:
  - Two set files were written through a size-printing `ls` and held `path  6.2K` lines. Vitest then found no test file, and the
    first pass "killed" all 83 `staffserver` mutants in about 1 s with no failing file. Those 83 rows were discarded; the second pass
    is the one counted. A guard now marks a run that names no test file as invalid.
  - An edit to the driver left an indentation error, which skipped two domain modules (`staff-audit-action`, `capabilities`). They
    were rerun.
  - Restores ran inside the driver (Appendix B).
- **Shared scratchpad.** Before the audit's own folder (`…/scratchpad/m13audit/`) existed, these were written at the root of the
  scratchpad the parent session shares: `scope.txt`, `scope-lines.txt`, `added.txt`, `modified.txt`, `triage.py`, `triage.tsv`,
  `matrix.py`, `domain-baseline.log`, `web-baseline.log`. Whether files of those names already existed there is not known.
- The domain matrix and two whole-domain runs overlapped the web matrix. They changed the domain's `src`, never its `dist`, and no
  web test in a matrix set reads the domain's `src` (`grep`), so the web results are unaffected.
