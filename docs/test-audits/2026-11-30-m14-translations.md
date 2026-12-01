# Test audit, 2026-11-30: M14 close (Traduceri)

Files changed by this audit: **this report only.** No test and no production file was edited.

The audit ran from 2026-11-30 23:47 into 2026-12-01 (EET). Every mutant was applied in one of three scratch worktrees the auditor
made at `d5030531` (`git worktree add --detach`, in the session scratchpad, removed afterwards). Before each mutant the auditor took
a byte copy of the one file it changed. After the restore it checked the file with `cmp`, or `filecmp` inside a driver. Hand mutants
were restored as a separate command; the drivers restored inside their own scripts (Appendix B). Four throwaway probe files
(`zz-audit-probe-*`, five probe tests) were run in a scratch worktree only. Three were then moved out of the tree; the
admission probe was deleted with `rm`. At the end, `git status --porcelain` was
empty in all three scratch worktrees and no `*.auditbak` file remained. Nothing was written to the coordinator's checkout
except this file. Read-only `git` and `grep` commands ran in the coordinator's checkout. `git worktree add` and `remove`, and the
`prepare` hook of `pnpm install`, touched the shared `.git`. Nothing in the checkout was modified except this report.

## Gate number, stated plainly

**"Cannot fail" findings: 2 rows, both measured: C1 and C2.** By ADR 0152 Amendment A they are fixed before M14 is marked Done.

- **C1** `translations-draft-route.test.ts:312` says it "refuses a keep where there is nothing stale, and a confirm where nothing is
  flagged". It sends both commands into an empty world, with no entry and no reference. Two mutants survived the **whole web suite**:
  a keep is refused only where there is no entry, and a confirm only where there is no reference. Neither had a witness. Probes show
  that both mutants change what the route answers: 422 becomes 200.
- **C2** `translations-draft-route.test.ts:239` says it "stores a `reset` as a pending change only where a text is published". No text
  is published in its fixture, so only the "nothing where unpublished" half runs.
  - With a reset over a published text storing nothing, the file stays green.
  - The witnesses are `translations-publish-route.test.ts:373` and `qa-m14-c1-panel-sequences:208`. As in M13's C1, **a witness
    proves the mutant landed. It does not clear the test.**

Other findings: **useless 2 rows** (1 measured, 1 read). No near-duplicate and no obsolete test was proven. These may be deferred.

**Recorded for the coordinator, not counted in the gate (Appendix A, *Unguarded*, first item):**
- Measured: the draft compare-and-set (ADR 0188 A4-3, security item S9) can be reduced to comparing the key's **reference** alone, and
  all 46 translation test files stay green.
- With only the Russian comparison dropped, the whole web suite stays green.
- The two "changed-meanwhile" tests pass because the change they make between the read and the write also writes a reference.
- Their titles do not say "text", so the row is not filed as "cannot fail". The owner or architect may rule otherwise.

## Range and population

- **Audited range `99bb46b6..d5030531`** (`claude/m14-translations`, 9 commits: W1 to W6, C1 and C3), as the dispatch named it.
  **Audited commit: `d5030531`.**
- Population: `git diff --name-status 99bb46b6..d5030531 -- '*.test.ts' '*.test.tsx' '*.spec.ts' apps/web/tests/support
  packages/persistence/tests/support` gives **121 paths**: 47 added, 70 modified and 4 deleted.
  - The deleted paths are `romanian-copy-lock.test.ts`, `qa-m10-p6b-rename.adversarial.dom.test.ts`,
    `support/approved-romanian-messages.ts` and `support/icu-signature.ts`. Their subjects are retired by ADR 0188 D9 or were deleted
    in the same range (`use-created-row-name-editing.ts`).
  - In scope by package:
    - web unit and DOM: **83 files**, run;
    - web e2e: **10 specs**, read only;
    - domain: **6 files**, run where mutated;
    - persistence: **10 test files and 3 support modules**, read only;
    - web test support: **5 modules** (added or changed), read where a test in scope uses them.
- **Gap before this range:** the newest report (`m13-close-audit.md`) audited `0f9b605c`, an ancestor of `99bb46b6`.
  `0f9b605c..99bb46b6` (40 commits) changed **207 test or support files**, and no audit has covered them. See *Limits*.
- **Baseline:** the 83 web files ran green before any mutant: 2,436 passed and 1 skipped. The skip is U1. The whole web suite under a
  mutant that nothing caught ran 1,467 files and 37,193 tests: 37,190 passed, 0 failed, 3 skipped.

## How it was measured

1. **Static triage by script** of every case in the 109 non-deleted test and spec files. It flagged a case with no assertion, weak matchers
   only, a source read, an early return or `continue`, a skip flag, or a loop. A second script kept only the cases an M14 hunk
   touches: **121 hits** in total, with 44 not loops. Each of those was read (Appendix A). A third script compared identical titles
   across the 47 added files and found 3 pairs, all parallel tests of different routes or functions.
2. **Full read** of the added server, route and pure-rule test files against the production code their titles name. The added DOM
   files were read by title and in the hunks a survivor pointed at. Modified files were read in their M14 hunks only.
3. **A kill matrix of 740 line-level mutants over 32 M14 modules** (Appendix B):
   - every module of `src/translations/` (except `panel-wire.ts`, which has no operator, and `is-record.ts`, which was dropped with
     the aborted first run);
   - every module of `src/lib/server/translations/`;
   - the `.ts` modules of `src/staff/translations/`.

   Each module's mutants ran against the test files that reach it through imports, up to 14 files. 578 were killed and 162 survived.
   There were no timeouts and no invalid runs. **A survivor was a lead.** It became a row only where a test's title names the
   behaviour the mutant breaks.
4. **Survivor triage** over the **46 web test files that import anything of the translations code** (`set-tr`, about 20 s a run).
   16 survivors were re-run there. Two were killed by a file the capped set had missed: `translation-state:90` and
   `translation-requests:162`.
5. **Whole web suite** (1,467 files) under:
   - each C1 mutant;
   - the C2 mutant;
   - the compare-and-set mutant (*Unguarded*).
6. **Title-directed hand mutants** in the domain (`dashboard-audit-action.ts`, 3 mutants), and for every row's Keep or witness note.
7. **Probes.** Throwaway route tests showed that each finding's mutant changes what the route answers, so that a survivor is not an
   equivalent mutant. Another probe counted the population of the Russian `many` sweep.

Not run, by constraint:
- the persistence suite and its live files;
- Playwright (both configs), a dev server and `ci:local`;
- the three-adapter package, which has no file in scope.

Nothing that writes to a database was mutated. Neither were `neon-translation-store.ts`, `translation-statements.ts`, migrations
`0034`/`0035`, or the fake store.

## Verdict table

| Category | Rows | Measured | Read |
| --- | --- | --- | --- |
| **Cannot fail** | **2** | 2 | 0 |
| Near-duplicate | 0 | | |
| Obsolete | 0 | | |
| Useless | 2 | 1 | 1 |

## Cannot fail (2), fix before M14 is Done

| # | File:line | Title | Cases | Proof (measured) | Why | Status |
| --- | --- | --- | --- | --- | --- | --- |
| C1 | `apps/web/tests/app/api/staff/translations-draft-route.test.ts:312` | "refuses a keep where there is nothing stale, and a confirm where nothing is flagged" | 1 (two clauses) | **Keep clause.** Mutant in `src/lib/server/translations/translation-draft-plan.ts:129`: `entry === null \|\| !isStale` becomes `entry === null && !isStale`, so a keep is refused only where there is no entry. Whole web suite: 1,467 files, 37,193 tests, **0 failed**, 3 skipped (JSON reporter). **Survived, no witness.** Probe: publish a Romanian text through the routes, then send `keep` for it. Real code answers `422 {"status":"refused","code":"nothing-to-keep"}`. The mutant answers `200 {"status":"saved"}`. **Confirm clause.** Mutant in the same file at `:149`: `if (!isFlagged)` becomes `if (!isFlagged && before.reference === null)`, so a confirm is refused only where there is no reference. Whole web suite: **0 failed**. **Survived, no witness.** Probe: edit Romanian, which flags Russian, then confirm Romanian. Real code answers 422 `nothing-to-confirm`. The mutant answers 200 and the draft revision moves from 1 to 2. | Both commands go into the world `freshTranslationWorld()` leaves: no published entry, no draft entry, no reference. So each refusal is reached through its "nothing at all" arm. The rule the title names is the narrower one: a keep needs a **stale** entry, and a confirm needs **this language** to be flagged. The fixture does not isolate it, and that is a shape in `docs/archive/TESTS_REVIEW.md`. The rule is ADR 0188's A4-2 and section 4 rule 3. Fix: before the keep, plant an applying entry (a published text written over today's file text). Before the confirm, edit the language being confirmed, so that the **other** language is the flagged one. | |
| C2 | `apps/web/tests/app/api/staff/translations-draft-route.test.ts:239` | "stores a `reset` as a pending change only where a text is published" | 1 (two halves) | **"Stored where published" half.** Mutant in `translation-draft-plan.ts:214`: `existing?.kind === "reset"` becomes `!==`, so a reset over a published text with no draft change of its own stores nothing. This file and a probe: `:239` stays **green**. The probe publishes a text and resets it: real code moves the draft revision from 2 to 3 and stores `{"kind":"reset",…}`; the mutant leaves revision 2 and `{}`. Whole web suite: **2 red**. They are the **witnesses**, `translations-publish-route.test.ts:373` ("removes the key's entry from the next version when the reset to the file text is saved and published") and `qa-m14-c1-panel-sequences.adversarial.test.ts:208`. **"Only where" half.** The early return at `:213` (`if (publishedEntry === undefined) return undefined;`) was removed, and `:239` **goes red** (`expected '1' to be '0'`). | The fixture publishes nothing, so the half of the title that says a reset **is stored** where a text is published never runs. The witnesses prove the mutant landed. They do not make this title's first half able to fail; M13's C1 is the precedent. Fix: add the published case to `:239` (publish, reset, expect one stored `reset`), or retitle `:239` as the unpublished case and leave the stored case to `publish-route:373`. | |

## Useless (2), may be deferred

| # | File:line | Title | Cases | Proof | Why | Keep | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| U1 | `apps/web/tests/i18n/prerender-guard.test.ts:55` | "leaves no [locale] route in the prerender manifest of the last build" | 1 | **Measured, the skip:** the case is `it.skipIf(!existsSync(".next/prerender-manifest.json"))`. In a checkout with no build it is skipped: the verbose run shows `↓`, and it is the one skipped case of the 83-file baseline. **Read, the gates:** CI's `test-package (web)` leg checks out fresh, installs and runs `pnpm --filter @lemnaria/web run test`, with no `next build` before it (`.github/workflows/ci.yml:151-177`). `scripts/local-ci.sh:127` runs `test` before `build` (`:144`), so it reads the build of an **earlier** run. | The M14 plan's W3 item 3 asks for "a test fails if a **fresh** build's prerender manifest lists a `[locale]` route". This case never runs in CI. Locally it reads whatever build is on disk; the coordinator's checkout holds one from 2026-11-29 17:20, older than W4 to C3. So it guards no commit it runs on. The behaviour the guard exists for (the loader calls `connection()`) **is** guarded. Measured: with `await connection();` removed from `effective-messages.ts:477`, three tests go red. They are `request.test.ts` "opts the request out of prerendering before it reads anything…" and "calls connection() before the store is asked…", and `prerender-guard.test.ts:37`. | **Keep** `request.test.ts`'s two behaviour tests, which went red. For this case: either move it to a gate that builds first (the e2e leg already runs `next build`), or delete it and record that the manifest check is a manual step. | |
| U2 | `packages/persistence/tests/fake-translation-store.test.ts:65` | "selects id and sequence_number for the newest version, texts alone for the texts, and never reviews on the customer path" | 1 | **Read** (persistence not run). The test calls `readNewestVersionId`, `readTexts` and `readReviews` on the **fake**, and asserts that `fake.recordedReads()` lists `NEWEST_VERSION_COLUMNS`, `TEXTS_COLUMNS` and `REVIEWS_COLUMNS`. `rtk proxy grep -rln -e NEWEST_VERSION_COLUMNS -e TEXTS_COLUMNS -e REVIEWS_COLUMNS -e recordedReads packages apps/web/src apps/web/tests` returns `persistence/src/translation-store.ts`, `persistence/src/fake-translation-store.ts`, their two `dist` copies and this test. So the Neon store never reads the constants (its SQL is its own text), and no test other than this one reads `recordedReads()`. The test itself asserts the column names as literals. | It is a self-test of an instrument that serves no sweep: no other test reads `recordedReads()`, so rule (a) does not keep it. It pins constants that only the fake uses. Its "never reviews on the customer path" clause cannot fail here, because the test calls `readReviews` itself. Both claims are owned elsewhere. The real columns: `neon-translation-store.statements.test.ts:172` and `:186` (read: `selectedColumnsOf(sent)`). The customer path: `effective-messages.test.ts:202`, "reads a version's texts once per process, and never reads the reviews". **Measured:** with the loader made to call `readReviews` after `readTexts` (`effective-messages.ts:371`), `:202` goes red on its own `readReviews` assertion (`expected "spy" to not be called at all, but actually been called 1 times`), with 18 other loader tests. | **Keep** `statements:172`/`:186` (read) and `effective-messages.test.ts:202` (went red). Delete this case, or the recorder with it. | |

## Appendix A: candidates raised and cleared, so they are not raised again

**Measured and cleared:**
- `text-admission.test.ts:347` "refuses any of those mutations inside a Russian `many` arm". It skips with `continue` every plural that
  has no `#` chip in its `many` arm, and its floor counts plurals rather than plurals reached. A probe copy counted **18 reached and
  34 skipped**, so the arm asserts.
- `text-admission.test.ts:853` (title at `:854`) "refuses adding a link or an address to any text" skips leaves with no non-blank run: **14 of 3,940**
  (same probe).
- `qa-m14-c1-panel-sequences:208` and `qa-m14-c1-admission-and-merge:274`/`:323`. The early returns or `continue`s sit behind
  stated floors, which have teeth: `published > 5`, `restored > 0`, `saved > 50` and `admittedCount > RUNS / 20`. `:208` went red
  under C2's mutant.
- `translation-state.ts:90` (`isDraftEmpty`, Russian arm) survived its capped set. It was killed in `set-tr` by
  `translations-publish-route.test.ts:579` (`expected 200 to be 409`).
- `translation-requests.ts:162` survived its capped set. It was killed in `set-tr` by `qa-m14-c1-admission-and-merge`'s stored-document
  property.
- `translation-requests.ts:163` (the publish reader's newest-number check made `&&`) survives `set-tr`, including the table
  `publish-route:564` "refuses a publish naming %j as the newest number with a 400-class answer". The 400 is answered by a second
  check downstream, so this is an equivalent mutant at the route.
- The domain's three new audit actions (`dashboard-audit-action.ts`), with three hand mutants run over `tests/staff` (1,369 tests):
  - the published count check dropped (`:627`): 6 red;
  - the draft key's shape loosened to "any string" (`:609`): 6 red;
  - the restored detail left unfrozen (`:650`): 0 red, and no title names it (*Unguarded*).
- `prerender-guard.test.ts:37` "calls connection() in the request entry of the loader, and only there" is a source scan that went
  red under the `connection()` mutant. It sits beside the behaviour tests in `request.test.ts`.

**Read and cleared:**
- **Source scans, checked against rule (b).** Each states an absence that ADR 0188 records, and each has a behaviour test beside it:
  - `text-status.test.ts:458` (no stored `status`; D6 "Status is derived, never stored");
  - `qa-m14-c1-copy-lock-gone` (`:46`, `:73`, `:82`; D9 "The copy lock is retired"), which reads **tests**, not production;
  - `text-admission.test.ts:421` (the parity gate's cross-locale comparison stays separate; ADR 0188 `:614`);
  - `text-admission.test.ts:751` (one definition of `LINE_BREAKING_CHARACTER`; `:625`);
  - `translation-gates.test.ts:44` (client-safe imports; A1-10);
  - `created-row-keys.test.ts:269` (no dashboard module imports the key module; A6-4), beside the property at `:298`;
  - `page-limit-response-files-only.test.ts` "never imports the loader…", beside its behaviour rows;
  - `prerender-guard.test.ts:26` and `:46`;
  - `neon-translation-store.statements.test.ts:508`.
- **Freshness checks, not source scans:**
  - `translations-pull.test.ts:128` and `:183`, which regenerate the checked-in declaration and compare;
  - `request.test.ts:65`;
  - `translation-gates.test.ts:114` and `:129`, which read `package.json` and the resolved parser.
- **Self-tests of instruments (rule a):**
  - `created-row-keys.test.ts:151` "turns red for a scratch copy of ro.json with one leaf under it" is the reservation gate's control,
    beside the negative at `:144`.
  - `qa-m14-c1-copy-lock-gone:43` "reads at least the files it claims to" is the walk's floor.
- `created-row-keys.test.ts:162-176` reads `AUDIT_DETAIL_ID_SHAPE` out of the domain's **source** by regex. M14 exported the constant
  (`dashboard-audit-action.ts`), so it could be imported. A domain mutant of the shape still reaches the test, so this is not filed.
- **Weak matchers, each with a stronger assertion beside it:**
  - `panel-copy.test.ts:67` (`word?.trim()` truthy, which is a non-empty check);
  - `created-row-overlay.test.ts:283` (`toBeDefined` beside `toEqual(ru)`);
- `translations-overrides-on.overrides-on.spec.ts:244` has no assertion in its body. It asserts through `requestsUntil`'s
  `expect.poll`.
- The whole overrides-on spec runs in **no gate**: it is not in `pnpm test:e2e`, CI or `ci:local`. That is deliberate (ADR 0188
  S8: run on purpose, against the test database only). Its comment at `:206-211` says "RED AT C1, and meant to be". C3 changed
  `translation-stores.ts` and added `translation-stores.test.ts`, which describes the same defect as fixed. **Not run here**, so
  whether the spec is green now is for the coordinator to settle.
- `qa-x2-detail-completeness.adversarial.test.ts:128` has no runtime assertion. It is a compile-time check, and the file was touched
  by M14 only in its tables.
- **Duplicates looked for and not found:**
  - the three route files against `qa-m14-c1-route-edges` (413/415, a stale entry through a publish, 2 MiB, the audit property);
  - `text-admission` against `qa-m14-c1-admission-and-merge` (a sweep over the catalogue against a random-mutation property);
  - the identical-title pairs (`refuses a request with no session` for the draft and read routes; `answers` ×2 in the draft route,
    which are `it.each` stubs; `is written in the published romanian` for the account mail and the notice).
- **Obsolete:** `rtk proxy grep -rln` for `use-created-row-name-editing`, `useCreatedRowNameEditing`, `icu-signature`,
  `approved-romanian-messages`, `romanian-copy-lock` and `isRomanianCopyApproved` over `apps/web/{src,tests,scripts}` and `packages`.
  The one hit is `qa-m14-c1-copy-lock-gone`'s own `existsSync` check that the lock test is gone.

**Unguarded behaviour: survivors that no title names.** These are not findings. They are recorded for the coordinator, most
consequential first.
- **The draft compare-and-set ignores the key's texts (A4-3, security item S9).**
  - **Measured:** with `translation-key-state.ts:67-68` both made `true &&`, so that `isSameSnapshot` compares the reference alone,
    all **46** translation test files stay green (935 passed).
  - With only `:68` (Russian) made `||`, the **whole web suite** stays green (0 failed).
  - Probe: a second session edits Russian a **second** time, which leaves the reference unchanged, between this save's read and
    its write. Real code answers 409. The mutant answers **200**.
  - `draft-route:375` and `:401` pass because the change they make between the read and the write is the key's **first** edit, which
    also writes the reference.
  - Fix, if the coordinator wants one: make that change a second edit of an already-edited language.
- **The client's wire reader** (`staff/translations/translations-wire-reading.ts`): 54 of 82 mutants survive the 4 DOM files that
  reach it. No test imports it directly. An answer of the wrong shape is mostly accepted.
- **The client's request and list hooks:**
  - `translations-requests.ts` 11 of 20 survive. Among them: `:78`, the search query is never sent; `:266-290`, the mapping of 404,
    413, `nothing-to-publish` and `confirm-required`.
  - `use-translations-list.ts` 20 of 26 survive, among them the session-expired and forbidden branches (`:239-240`) and the stale-row
    refresh (`:253-262`).
  - `use-text-save.ts` 4 of 12 survive: the session-expired and forbidden branches (`:182-184`) and `:97`.
  - `row-model.ts` 17 of 31 survive: what is inline-editable (`:38-56`), the plain-field shortcut (`:91-92`) and `:121-124`.
  - The Playwright suites were not run and may cover some of these.
- `translation-requests.ts:79`: `known === kind` becomes `known !== kind`, so an unknown draft `kind` is admitted by the route reader.
  It survives `set-tr`. No test sends an unknown kind. The "A4-12 the closed sets" block covers keys, languages and members only.
- `translation-publish-service.ts:176` (`isTooLarge`): with `&&` made `||`, any store error is answered as 413 rather than 503. It
  survives `set-tr`. No publish title names a store failure; the draft route's `:502` does, for its own route.
- `translation-draft-plan.ts:248`: the confirmer's authorship kept through a later text change. It survives `set-tr`.
  `publish-route:485` "lists who made each change" has no confirm in its fixture.
- `translation-draft-plan.ts:181` (`isRevert` `&&` made `||`) survives `set-tr`. Not probed, so it may be equivalent.
- `translation-key-state.ts:113`/`:115`: which row shows a standalone confirm. It survives `set-tr`.
- `translation-review-replay.ts:110`/`:111`: tie order of the replay. It survives `set-tr`.
- `translation-draft-service.ts:74`: `attempt < ATTEMPTS` made `<=`, so a second retry is allowed. `draft-route:340` needs only one
  retry.
- `effective-messages.ts`:
  - `:383`, `.some` made `.every`: a version whose created-row texts are in one language only reads no book. Every loader fixture
    publishes both languages;
  - `:397`, the cause code of a store error that is neither `unavailable` nor `unexpected-answer`;
  - `:186` and `:230`, boundaries.
- `created-row-keys.ts:87` and `:195`: a whitespace-only description, read as absent. Fixtures use `""`.
- Domain `dashboard-audit-action.ts:650`: the `translation-restored-to-draft` detail left unfrozen. Only `translation-draft-changed`
  has a "frozen" title.
- Equivalent or type-only: `text-admission.ts:230` (both counts shifted) and `:256`; `translation-snapshot.ts:89` (a type
  parameter); `icu-shape.ts:161` (the label in an error message) and `:262`; `translation-deployed.ts:61`/`:62`;
  `translation-mail-preview.ts:66`/`:140`; `field-check.ts:120`; `field-model.ts:228`; `editor-fields.ts:172`/`:237`;
  `translation-panel-read.ts:315`; `translation-state.ts:174-217` (tolerance of malformed stored drafts, which no title claims).

## Appendix B: the matrix

**Operators:**
- comparison flips; `&&` and `||` swapped;
- `true`/`false`; `!` removed;
- `.some`/`.every` swapped; `.filter` made `.map`; `.trim()` dropped; `+ 1`/`- 1`.

The driver skipped imports, types and comments, and the angle-bracket operators on lines holding a regular expression or `String.raw`.
Each module ran against the test files that reach it through imports (`importers` script; nearest first, up to 14 files), with
`--bail=1`. **Restores were done inside the driver** (`shutil.copyfile` from the byte copy, then `filecmp.cmp(..., shallow=False)`),
not as separate shell commands. Every row this report cites was re-run by hand or through the whole-suite driver, which also checks the
file against `git show HEAD:` before mutating it.

| Module | Test files run | Mutants | Killed | Survived |
| --- | --- | --- | --- | --- |
| `lib/server/translations/translation-state.ts` | 7 | 41 | 36 | 5 |
| `lib/server/translations/translation-key-state.ts` | 6 | 13 | 8 | 5 |
| `lib/server/translations/translation-draft-plan.ts` | 6 | 30 | 25 | 5 |
| `lib/server/translations/translation-restore-plan.ts` | 6 | 11 | 11 | 0 |
| `lib/server/translations/translation-review-replay.ts` | 6 | 7 | 5 | 2 |
| `lib/server/translations/translation-snapshot.ts` | 7 | 10 | 9 | 1 |
| `lib/server/translations/translation-publish-service.ts` | 7 | 19 | 18 | 1 |
| `lib/server/translations/translation-draft-service.ts` | 7 | 7 | 6 | 1 |
| `lib/server/translations/translation-panel-read.ts` | 6 | 32 | 31 | 1 |
| `lib/server/translations/translation-handlers.ts` | 5 | 19 | 19 | 0 |
| `lib/server/translations/translation-deployed.ts` | 7 | 13 | 11 | 2 |
| `lib/server/translations/translation-created-rows.ts` | 6 | 4 | 4 | 0 |
| `lib/server/translations/translation-mail-preview.ts` | 7 | 11 | 9 | 2 |
| `lib/server/translations/effective-messages.ts` | 14 | 26 | 22 | 4 |
| `lib/server/translations/files-only-flag.ts` | 14 | 3 | 3 | 0 |
| `translations/text-status.ts` | 7 | 34 | 34 | 0 |
| `translations/text-overlay.ts` | 14 | 19 | 19 | 0 |
| `translations/created-row-keys.ts` | 6 | 26 | 21 | 5 |
| `translations/created-row-overlay.ts` | 7 | 5 | 5 | 0 |
| `translations/editor-fields.ts` | 7 | 34 | 32 | 2 |
| `translations/catalogue-groups.ts` | 9 | 3 | 3 | 0 |
| `staff/translations/field-check.ts` | 7 | 12 | 11 | 1 |
| `staff/translations/field-model.ts` | 7 | 18 | 17 | 1 |
| `translations/text-admission.ts` | 13 | 38 | 35 | 3 |
| `translations/icu-shape.ts` | 6 | 27 | 25 | 2 |
| `staff/translations/translations-wire-reading.ts` | 4 | 82 | 28 | 54 |
| `lib/server/translations/translation-requests.ts` | 6 | 107 | 94 | 13 |
| `staff/translations/translations-requests.ts` | 6 | 20 | 9 | 11 |
| `staff/translations/use-translations-list.ts` | 6 | 26 | 6 | 20 |
| `staff/translations/use-text-save.ts` | 6 | 12 | 8 | 4 |
| `staff/translations/row-model.ts` | 6 | 31 | 14 | 17 |
| **Total** | | **740** | **578** | **162** |

Two drivers ran at once in two worktrees, and the whole-suite runs in a third, so timings were contended. No timeout was recorded.

**Not reached by the matrix:**
- every `.tsx` component of `staff/translations/` and the Traduceri page;
- the six route files under `app/api/staff/translations/**`;
- `translation-stores.ts`, `translation-audit.ts`, `files-only-flag.ts`'s callers, and `panel-wire.ts`;
- the M14 hunks outside the translations code: `limit-policy.ts`, `judge-account-request.ts`, `page-limit-response.ts`,
  `backup-price-dashboard.ts`, `content.ts`, `request.ts`, the mail and account modules, and the price-dashboard changes;
- everything in `packages/persistence/src`.

## Limits

- **A file with no row is not proven clean.** The matrix reached the modules in Appendix B through capped sets. The 70 modified test
  files were read in their M14 hunks only.
- **Persistence, by reading only.** Read in part:
  - `fake-translation-store.test.ts`;
  - `neon-translation-store.statements.test.ts` (`:165-200`, `:500-546`);
  - the triage hits in `migration-0034-0035-text.test.ts` and `application-role-privileges.test.ts`.

  `translation-store-contract.ts` (794 lines) and `neon-translation-store.live.test.ts` were read by title only. Rows that need a
  persistence run are for the coordinator.
- **Not run:** Playwright, including the overrides-on config, so the 10 e2e specs were read only; the persistence
  suite; a dev server; `ci:local`; `next build`.
- **The unaudited range `0f9b605c..99bb46b6`:** 40 commits and 207 test or support files, between the M13 audit and M14's W0.
- **The driver, as run.**
  - The first matrix run used whole-feature sets (up to 46 files, about 20 s a mutant) and was stopped after 18 mutants. Its rows are
    discarded, and `is-record.ts` was not re-run.
  - The second run capped each set at 14 files. Because of the caps, survivors were re-run over `set-tr`. Two were killed there; see
    *How it was measured*, step 4.
  - The first whole-suite run for C1's keep mutant went through the `rtk` filter and printed only a summary, so its exit code alone
    was trusted. It was re-run with Vitest's JSON reporter, and that count is the one quoted.
- **Shared scratchpad.** The scratchpad is shared with the parent session. The audit's logs, JSON results and probe copies are in its
  `audit/` folder. Its scripts are in `scripts/`, which may have existed before the audit.
- **The domain** was mutated by hand only (3 mutants). `dist` was not rebuilt, because no web test was asked to see a domain mutant.
- The procedure (`docs/skills/lemnaria-test-audit/SKILL.md`) still calls itself unproven; four audit reports precede this one.
