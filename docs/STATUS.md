# Project status

**Read this second, right after `AGENTS.md`.** It is the short current-state page: where the project stands,
what is open, and where to look next. It does not carry per-wave records.

History (long-form per-wave records): [`archive/STATUS-history.md`](archive/STATUS-history.md). Do not read it
unless asked a historical question. The per-wave entries this page used to carry (2026-10-17 to 2026-12-07) were
moved there on 2026-12-11 (see its last heading). Line numbers quoted as `H:123` in older documents refer to that
file as frozen before its 2-line header note was added (add 2 to find the line today).

Evidence tiers: **doc-quoted** (a record read, with its line), **git** (coordinator's `rtk proxy git log`, relayed),
**source-verified** (read in the tree), **inference** (not stated by a record). Nothing here was re-run by the
scribe; no test counts are restated.

## 1. Current position

- **`main` is at `7a67280d`** (relayed 2026-12-31; the previous line here said `4706cfc2`, 2026-12-29, merge of PR #41, M23's documents). Before it:
  `b5eaa554` (2026-12-28, PR #42, M21), `f6c8bd60` (2026-12-27, PR #40, M23's code) and `b36547b3` (2026-12-26, PR #39,
  M23's five migrations).
  Every milestone through **M19** (M9 excepted) and the open-fronts view are merged and archived. **M18** (PR #28,
  `71a37d0e`) is live since 2026-12-24; **M19** merged as PRs #32 and #33 (2026-12-13 and 2026-12-14) [git].
  The per-PR list up to #26 is in [`archive/STATUS-history.md`](archive/STATUS-history.md).
- **Current phase: the platform expansion**, program in [`PLATFORM_ROADMAP.md`](PLATFORM_ROADMAP.md) (phases P1 to P9).
  M18, the multi-tenant foundation (P1), is done: ADR 0197 (**Accepted** 2026-12-11) and ADR 0198 (**Proposed**). Later
  phases are backlog 342 to 377 and 380 to 383.
- **M18 (live 2026-12-24):** `0036` to `0055` are applied on preview and production, S0.1 is met on both [run; ADR
  0197's note of 2026-12-24]. Pre-M18 code can no longer be deployed. Carried open:
  - **GATE (security S1, S3): no environment sets `TRUSTED_HOST_SOURCE` or turns the fallback off** until every route, page
    and API handler resolves its organization with a census proving it, and the resolver is bounded against client-chosen
    hosts (backlog 388, P2). `/api/cron/*` must be exempt or the deployment host mapped first.
  - **Owner:** the shop's real number (`apps/web/src/shop/shop-phone.ts`); rotating `staging-boss`'s password; when to
    retire the Neon branches `before-m18-preview` and `before-m18-production`.
  - **Test audit:** partial (backlog 409). Backlog 397 to 408 are the milestone's other recorded items.
- **Owner ruling 2026-12-11: launch first, payments mocked** ([roadmap §0](PLATFORM_ROADMAP.md)). After M18: organization
  sign-up with language choice (L2), the organization admin (L3), consumer organization 1 with free limits and premium
  cabinet types behind one entitlement check (L4), payments built behind the port with a mock provider (L5), then a
  launch to testers (L6). The real provider, prices and plans wait for feedback. L2 and L3 are planned as
  [M23](milestones/M23-organization-sign-up.md) and [M20](milestones/M20-organization-admin.md).
- **M23 (W1 to W6) is on `main` since 2026-12-27 (PR #40, `f6c8bd60`) and not closed.** Merged by the M18 session under the
  owner's 12-hour delegation; it reports the production deployment succeeded and sign-up answers `404` there [relayed].
  **Sign-up is off in production:** none of `TRUSTED_HOST_SOURCE`, `PLATFORM_SIGNUP_HOST`, `TENANT_APEX` and
  `PROVISIONING_DATABASE_URL` is set there [run: names listed, 2026-12-27]. **Do not set them before the terms and the data
  processing texts exist:** the code does not check for them. What is left is in the M23 row below.
- **`0056` to `0060` are on `main` (PR #39, `b36547b3`) and applied on preview and production, 2026-12-26** (ADR 0203) [relayed by
  the session that ran it, on the owner's word]. The code on `main` reads them since PR #40. The role `app_provisioning`
  exists on neither (the privilege test skipped its case on both, 2026-12-28) [relayed].
- **The ledger is at 62 on preview and production as far as anyone has run, and the next new migration is `0064`.** `0063`
  (M20 W4 S1, attended) is on `main` since PR #49 (merge `8cd53f3e`, 2027-01-01) but has not been applied by hand to preview
  or production, and its column grant is made nowhere; grant and row security stay unproven [relayed, 2027-01-01]. `0061` and `0062` (M21, on `main` since
  PR #42) and their three grants were applied and read back on both on 2026-12-28, before that merge (ADR 0204) [relayed by
  the session that ran them].
- Two small unmerged docs items: `feat/login-register` has 3 docs-only commits not on main (a Lot 3 staff test audit;
  backlog 341); `claude/m14-translations` has 1 (a dependency pin; backlog 337) [git, coordinator, 2026-12-11].
- Gates (`pnpm check`, `pnpm ci:local`) were not run by this page's author. Run them and quote the result before
  claiming either.

## 2. Phase table

Read column: **No** = do not open. Every shipped row is archived in `milestones/done/` (index:
[`milestones/done/README.md`](milestones/done/README.md)).

| Phase | Status | Evidence |
| --- | --- | --- |
| M0 to M7C (foundations through M7 feedback fixes) | Done, archived | doc-quoted (`milestones/done/README.md`) |
| M8 Review, contact, success (with 8M2, 8J2 file `8N-`, 8Q2, 8U, 8V) | Done, archived (PRs #11 to #13); open items in backlog 333; 8U S5 never built, backlog 255 | git; doc-quoted |
| M8B Accounts: login, register, Lots 1 to 3, profiles | Done, archived (PR #14, 2026-10-25); open items in backlog 335 | git |
| M8C Generation fill and preset authoring | Done, archived (merged before #14); owner obligations in backlog 334 | git; doc-quoted plan banner |
| M8D Preset screens to the v2 mockup | Done, archived (merged to main; PR number not verified); backlog 334 | git (merged); inference (number) |
| M10 Manufacturer price dashboard | Done 2026-11-11, archived | doc-quoted (`milestones/done/README.md`) |
| M11 Owner feedback of 2026-11-07 | Done, archived (PR #17); backlog 311 | git |
| M12 Owner feedback of 2026-11-14 | Done, archived (pushed straight to main); backlog 313, 316, 320 | git; doc-quoted |
| M13 Staff "Presete" screen | Done, archived (PR #18); backlog 336 | git |
| M14 Translations management | Done, archived (PR #19); owed items in backlog 337 | git |
| Perf, 1C screens, room card start-over (PRs #20 to #22) | Merged to main; no plan files here | git; inference (no plan read) |
| M15 Cabinet move and extend | Done, archived (PR #23); backlog 338 | git |
| M16 Selection corner marks and tall tops | Done, archived (PR #24); backlog 339 | git |
| Open-fronts view (ADR 0195) | Merged (PR #25, 2026-12-11); ADR 0195 still reads **Proposed** (owner acceptance not recorded) | git; doc-quoted (the ADR header) |
| M17 Move over the corner | Done, archived (PR #26, merged 2026-12-11); ADR renumbered to 0196 at the merge (backlog 340 resolved); open item backlog 379 (378 closed by M19) | git |
| M9 Delivery preparation | Proposed stub; no plan, no waves; inherits 8R, 8S and the launch gate | doc-quoted; [`milestones/M9-delivery-preparation.md`](milestones/M9-delivery-preparation.md) |
| M8B login back-off | Planned, nothing built (no back-off code) | source-verified (coordinator); [`milestones/M8B-login-backoff-design.md`](milestones/M8B-login-backoff-design.md) |
| M8B `@lemnaria.md` mail sender | Planned, nothing built (the only SMTP sender is Gmail) | source-verified (coordinator); [`milestones/M8B-mail-sender-lemnaria-md.md`](milestones/M8B-mail-sender-lemnaria-md.md) |
| M18 Multi-tenant foundation (platform P1) | Done, archived, live 2026-12-24 (PR #28, `71a37d0e`); open items in section 1 | git; run (ADR 0197's note of 2026-12-24) |
| M23 Organization sign-up (launch L2) | **On `main` since 2026-12-27 (pull request 40, `f6c8bd60`), sign-up switched off: not closed, not done.** W1 to W6 are built. W6 ([plan and result](milestones/M23-W6-platform-command-plan.md)): `pnpm --silent platform:org` lists, suspends and reactivates an organization ([runbook](runbooks/suspending-an-organization.md)), and one browser journey goes from the sign-up form to a priced kitchen. W4's connection to the site and W5, the sign-up from the form to the created organization, are the slices of the [W5 plan](milestones/M23-W5-sign-up-surface-plan.md) (last commit 2026-12-26); the surface is off unless every variable of its §11 is set, and it asks consent to terms the owner has not supplied. Entry gate E1: M18 is on `main` since 2026-12-24 (`71a37d0e`) and live on preview and production at ledger 55 (its session's report; not checked here). Built on branch `claude/m23-organization-sign-up-1e51ff` (merged; do not continue on it); its database part (`0056` to `0060`) is on `main` (pull request 39, `b36547b3`) and applied on staging, `lemn_conf_m23_test`, preview and production (the last two relayed, 2026-12-26); the owner ruled on 2026-12-23 (relayed by the M18 session): Q1, Q5 (the sample price book), Q15 (password at confirmation), Q16 (the link lives 24 hours), Q17 (terms accepted at confirmation), ADR 0201 accepted, the Romanian sign-up texts approved. **What it waits for, in the owner's order: [`milestones/M23-blocked-and-owner-questions.md`](milestones/M23-blocked-and-owner-questions.md).** Waves: W1 host gate `a8ff24b5` to `3c602423` ([plan](milestones/M23-W1-host-gate-plan.md)); W2 settings and languages `b91709aa` to `d8b9b34d` ([plan](milestones/M23-W2-settings-and-languages-plan.md)); W3 platform ceiling from `233d4d90` ([plan](milestones/M23-W3-platform-ceiling-plan.md)); W2b mail per organization `eaf1b044` to `1ba7bc8d` ([plan §18](milestones/M23-W2b-mail-per-organization-plan.md)); W4's provisioning store on Neon and the guard `0060`: `3fe0445c`, reviewed (logic, security). Early W4 and W5: statements, stores with fakes and a contract, form rules, the availability check and the verification mail (`a9af0924` to `b03a5b34`), reviewed (logic, clean-code, security: nothing of medium or higher open). `0056` to `0060` and their grants, which this code needs before a deploy, are in place on preview and production. The branch-only database protections (`3f06f390`, the CI arms, the refusal list) came off when it took `main`. ADR 0201 is **Accepted** (it amends ADR 0197 d5 and ADR 0172 d7; its remaining risks were not described to the owner), ADR 0202 is **Proposed**. | **On `lemn_conf_m23_test`** (2026-12-25, version 60): 82 database test files, 2,287 passed, 3 skipped, 0 failed after two reruns; probes P0 to P8 pass [`milestones/M23-owed-database-checks.md`](milestones/M23-owed-database-checks.md). **Full suites at `a4821fbd`** (2026-12-24, no database): web 1,810 files, 46,188 passed, 4 skipped; persistence 377 files, 13,003 passed, 1,444 skipped for want of a database; domain 16,234 passed; 0 failed. **Browser suite** there, on a production build and `lemn_conf_m23_test`: 1,675 passed, 27 skipped, 0 failed; translation overrides 6 passed. `format:check`, `gate:boundary`, `typecheck` and the lockfile gate pass; `pnpm lint` passes (the web package needs an 8 GB heap, which its script sets since 2026-12-26). `tsc` clean for all three. **Mutation sweeps:** W2b 120 faults (`13a410f3`), W2 and W3 184 (`cbb730c7`), early W4 409 (`911d152e`); every hole found has a test. Not swept: early W5 (form, availability, mail). **W5 (2026-12-26, the commit after `b92d81a2`):** web 1,890 files, 50,170 passed, 3 skipped, 0 failed (no database). On a production build and `lemn_conf_m23_test`: persistence 14,126 passed, 3,254 skipped for want of a database, domain 16,234 and the adapter 4,660 passed, all without one; the default browser suite 1,675 passed, 27 skipped, 0 failed; the sign-up suite (`test:e2e:signup`, not in CI) 19 passed, twice. That suite submits the form and confirms a **planted** link; W6's journey (below) follows the link of its own mail; Turnstile and the breach range are stubbed in both. **W6 (2026-12-26, `3f1fee75`):** web 50,172 passed, 3 skipped; persistence 14,372 passed, 3,304 skipped for want of a database; the default browser suite 1,675 passed, 27 skipped (at `2b2ca63d`; only tests changed since); the sign-up suite 19 and the journey (`test:e2e:signup-journey`, not in CI) 1 passed; the command's 50 live tests passed on `lemn_conf_m23_test`; lint, typecheck, format and every gate pass. **Correction:** before W6 the web lint had been run on part of the app only and had one error (fixed in `9bafc123`). **With `main` merged in (2026-12-26, `0ae4ae37` and the commit after it), without a database:** `pnpm check` as one command exits 0: web 50,174 passed, 2 skipped; persistence 14,304 passed, 3,304 skipped; domain 16,234; adapter 4,660; the two runs before it each failed one timing-bound web test under load, both tests fixed. On this machine no live or browser test has run since the merge: the allowlist is `main`'s and refuses `lemn_conf_m23_test`. **With the owner's answers of 2026-12-26 built** (Q12, Q-S4a-2, Q-S5-2, Q-S6-1), without a database: web 50,259 passed, 2 skipped, 0 failed; persistence 14,304 passed, 3,303 skipped; domain 16,234; adapter 4,660; format, boundary, lint and typecheck pass; reviewed once (logic and security), nothing exploitable found. The browser specs were edited for the new texts and not run. Web lint now sets its own 8 GB heap: GitHub's run of `895fc94c` ran out of memory in it. **At `7c73940c`, the merged commit (2026-12-27):** every job of GitHub's run 52125395310 that ran passed, database tests included, and so did every desktop and mobile browser shard (run 52170890203); on `lemn_conf_m23_test` the sign-up suite passed 19 and the journey 1, with that database on the test allowlist for that run only, on the owner's word. **After the merge**, `main`'s run 52176751903 failed one mobile browser test, `qa-7e3b-s6-lock` round 3, the race of backlog 89, which M23 did not touch. **Never run on this branch:** `pnpm ci:local` as one command, a real mail, two census-planting mutants. **The two-organization run** with a host source passed on 2026-12-26 (nothing crossed; backlog 425 and owner question Q-H-1 came of it); W2's visual pass covered Lemnaria and two test organizations, not the staff panel or signed-in pages. Most commits used `--no-verify`. [`milestones/M23-organization-sign-up.md`](milestones/M23-organization-sign-up.md) |
| M20 Organization admin (launch L3) | **In progress.** W0 and W1 are on `main` (pull request 44, merge `f5b2503c`; PRs 45 and 46 also merged) [git, relayed]. **W3 closed 2027-01-02:** PR #50 merged 2027-01-02T09:54:03Z (merge `9bf6512d`, head `5f674354`); every e2e job on the head succeeded (desktop 13 shards, mobile 14 shards, shard budget) [`gh`, relayed]. Every non-e2e check on the head also succeeded, and the head changed only four files under `apps/web/tests/e2e/support` (no spec, no app code) [`gh`/`git`, relayed]; `main`'s push run 53281106026 for the merge was still in progress, so it is not claimed. Still unverified: `pnpm ci:local` as one command on the final head. Before it, mobile shard 13 failed on two staff-preset helpers (test-only fix in `5f674354`) and mobile shard 5 failed once and passed on re-run; causes inferred, not reproduced (backlog 463). **Next: W4 S2a onward may start, but owner questions Q3 to Q10 are open.** The W3 state below is the history before the merge; where it says "not closed" it is superseded. **W3 partly built** on `claude/m20-w3-w4` (cut from `origin/main` `7a67280d`; pushed and its PR opened 2027-01-01 with the hook skipped, on the owner's yes; `main` merged in at `9aafa3f2`): S1 and S2 `a24b01dc`, S4 page census `6a625f5e`, review fixes `dab50618`, plan `4944977e`; hooks ran on every commit. **Update 2026-12-31 (relayed by the coordinator; not re-run by the scribe):** S1 to S4, S1b, S2b, S3a and S3b are built, QA'd, reviewed and committed on the branch (last code commit: its head, "review nits"). Owner rulings 2026-12-31: option B for consumer segments (Q2), a third panel step "Create your first preset", the three-step drawing and ro/ru copy approved (Q5). **S5 live pass, 2026-12-30 (relayed from the coordinator):** on `lemn_conf_m23_test` (owner-approved), run 1 failed on the 45-minute timeout (test fidelity; one test-only fix in `first-run-steps.ts`, no production fix), run 2 passed, 2 tests in 4.7 min; teardown left 0 rows, organizations 1 and 2 unchanged in 66 of 66 tables. **W3 is not closed:** the Lemnaria default e2e (`pnpm test:e2e`) has not passed. **After merging `main` (2027-01-01, local, relayed):** format, lint, typecheck, unit tests (web 53197 passed, 2 skipped; persistence 14865 passed, 3537 skipped), build, boundary, lockfile and sca pass; e2e and e2e-shard-budget fail locally (`TEST_DATABASE_URL` not set). Tree before that merge: web 2041 files, 52956 passed, 1 failed, 3 skipped; domain 16853 passed, 1 skipped; typecheck and `format:check` pass. The one failure is a flaky M23 test not touched by this work (backlog 458). Review round 2: R2.1 and R2.4 fixed; R2.2 deferred (backlog 459), R2.3 (nit) deferred. Visual: captured in a throwaway harness with a fake fetch at 390, 900 and 1440 px, not on a real stack. **W4 planned** ([plan](milestones/M20-W4-settings-plan.md)); only S1 (migration `0063`) is built, and it is on `main` (PR #49, merge `8cd53f3e`, 2027-01-01T09:27:21Z; checks 26 passed, 6 skipped, read with `gh`; pushed with `--no-verify` on the owner's yes, e2e gates lacking `TEST_DATABASE_URL` locally). `0063` is not applied on preview or production, and the grant is not made. `main`'s push run 53119264746 for the merge was still in progress when last read, so staging is not claimed to hold `0063`. Its owner questions are open. Earlier state follows. **Then not built:** S3a and S3b (superseded above) and S5 (live pass; waits on the owner's yes to a database, plan Q1). W2 (translations) merges apart, after the close; owner questions Q1 to Q10 recorded with recommendations. QA on S1 and S2 before `a24b01dc` (QA agent, relayed): web 2033 files, 52823 passed, 3 skipped; domain 587 files, 16848 passed, 1 skipped; no production defect. One combined review of S1, S2, S4: no blocker; R1.1 to R1.3, R1.6, R1.7 fixed in `dab50618`. After the fixes only affected tests ran (196 files, 6982 passed; then 5 files, 138 passed after the last edit), with web typecheck, eslint on changed files and `format:check` passing. **Not run after the fixes:** full suites, `ci:local`, e2e. R1.8: W1's `qa-m20-w1-kind-gate` was edited additively; the two sent-only suites are untouched | doc-quoted; relayed; [`milestones/M20-organization-admin.md`](milestones/M20-organization-admin.md) |
| M21 Consumer organization 1: free limits and premium cabinet types (roadmap L4) | Done, archived, live 2026-12-28 (PR #42, `b5eaa554`): W1 to W5 and W7 (the free consumer PDF); decisions in ADR 0197 (notes of 2026-12-27), 0204 and 0207. W6 (English) is a follow-up outside M21, not started ([plan](milestones/M21-W6-english-plan.md)). Open: backlog 442 to 445 and 447 to 457; the owner has not approved the PDF's look or the new Romanian of W5 and W7 ([W7 plan §13.4](milestones/done/M21-consumer-pdf-plan.md)) | git; CI on `d315511b` green, `e2e` included; [`milestones/done/README.md`](milestones/done/README.md); [audit](test-audits/2026-12-28-m21-close.md) |
| M22 Credit ledger and payment port with a mock provider (roadmap L5) | **In progress** 2026-12-31; W1 domain-only **on main** (`b5f2d9fc`); W3a built on branch `claude/m22-w3a-payment-routing` (`d4867935`..`2ae84c0c`), **not pushed, not merged**; W2 waits (migration 0063 is M20's), W3b, W4, W5 not started; payments off everywhere; ADR 0200 **Proposed** | W1: commit [git], verification in the history file (2026-12-25); W3a: coordinator-run gates and domain 16983 / web 53008 passed at `2ae84c0c`, plan §11.9; plan doc-quoted, [`milestones/M22-credit-ledger-and-payment-port-with-a-mock-provider.md`](milestones/M22-credit-ledger-and-payment-port-with-a-mock-provider.md) |
| Platform after M18 | Launch-first order L2 to L6 (owner, 2026-12-11; roadmap §0); backlog 342 to 377 and 380 to 383; owner decisions in roadmap §6 (OD-3, OD-4 in part, OD-12 and OD-15 answered 2026-12-11) | doc-quoted; [`PLATFORM_ROADMAP.md`](PLATFORM_ROADMAP.md) |
| M19 Phone cabinet sheet (no footer, bottom dock) | Done, archived; merged as PRs #32 and #33 (2026-12-13, 2026-12-14): W1+W1b `f7607351`, W2 header `4e5bbc1f`, W2b compact price block `a9cd07df`, W3 `a3b7839e`. Owner ruling 2026-12-13: fast close (no separate review round, no test audit). Backlog 325 closed, 378 (was 333) closed; ADR 0199 | git; coordinator-measured; [`milestones/done/M19-phone-cabinet-sheet.md`](milestones/done/M19-phone-cabinet-sheet.md) (do not open) |
| Adversarial review remediation, dom-003, chrome parity | Done, archived; only SEC-001 stays open | doc-quoted |

Rows the history contradicts: none known. If a record read later disagrees with a row, mark the row UNCLEAR and
quote both lines; do not guess.

## 3. What is open right now

One line each; the pointer carries the detail. This list is not a to-do order.

- **Launch gates (nothing ships publicly before these):** SEC-001, the application half of the security baseline
  ([ADR 0019](decisions/0019-security-baseline-writes-throttling-retention.md); `backlog/open.md`); the placeholder
  consent text version (backlog 155) and privacy-notice wording; the shop's real number (`pnpm gate:launch-placeholders`
  stays red by design); the save-as-preset policy is no longer ungated: `WIRED_PRESET_AUTHORING_POLICY` is
  `sessionHoldsPresetCreate` (`apps/web/src/lib/server/preset/preset-authoring-policy.ts:34-39`), which requires a
  signed-in session holding `preset.create` (source-verified 2026-12-30; not run live on a provisioned host; backlog 334's
  other obligations stay open); the hosting
  migration off Vercel must re-home the 5 crons (backlog 306). M9 owns the gate and is a stub.
- **M18:** what it carries open is in section 1.
- **M17 follow-ups:** backlog 379 (seeded-L reload float noise); the M17 audit's near-duplicates D1 to D4 are deferred.
- **Docs on branches:** 3 on `feat/login-register` (backlog 341), 1 on `claude/m14-translations` (backlog 337).
- **Migrations and grants:** the ledger is level at 62 on preview and production, and the privilege test
  gave 111 passed, 1 skipped (no `app_provisioning` role), 1 failed on both [relayed, 2026-12-28]; the failure is the grant withheld on purpose that
  ADR 0197's note of 2026-12-24 names. [inference]: the older
  unconfirmed-migration notes in backlog 334 to 336 are superseded; their other items stay open.
- **Visual and drill passes owed:** M14's 1440x900 visual pass and A2-7 restore drill (backlog 337); M8 wave 8T, a
  real phone on a TLS host (backlog 333); M15's phone-sheet frames (backlog 327).
- **Owner decisions owed:** M15 §14 items 4 and 6 (backlog 338); M16 §12 item 8, stored preset rows (backlog 339);
  acceptance of ADR 0195; M8B owner questions O19 to O27 (backlog 335); drafted Russian copy under ADR 0095 d2.
  Platform: acceptance of ADR 0198 and ADR 0202 (0202 is built on, not ruled; ADR 0201 was accepted 2026-12-23); M18 Q2, Q3, Q4 answered yes and Q7 answered 2026-12-11: a platform-wide limit ceiling, yes
  before G2); the roadmap's OD-1 to OD-14 (OD-10 answered; OD-2's default ruled: maib).
- **M23 owner decisions owed (2026-12-23); the single list, with actions and texts, is [`milestones/M23-blocked-and-owner-questions.md`](milestones/M23-blocked-and-owner-questions.md):** Q1 is ruled and `lemn_conf_m23_test` created (`0056` to `0059` and their tests have run there); W1 waits for W1's 5 s
  directory deadline (Q13), which also applies to Lemnaria; Q8 needed no new string and no longer blocks W2 (W2 plan §3; built on, the owner has not ruled); Q7's figures, W3's mail ceiling of 400 a UTC day and its fail-open rule are recommended, built on, the owner has not ruled; W2's Qa to Qc (which display name is authoritative; the Romanian of two new sentences; the phone hidden during a settings outage) are the same; W2b-Q1 to Q3 (Reply-To, Russian notice copy, the 5,000 ms mail deadline) are the same; W2b-Q4 is withdrawn; the two accepted behaviours of W2b's QA (plan §18) wait for the owner too; the owner's read-only listing of Lemnaria's published overrides of `brand` and of W2's three changed keys was done before the merge, 2026-12-27 (the only published set is empty; relayed); **new Q15** (choose the password at the confirmation step and not at sign-up, so a stranger who signs up with another person's address cannot end up an administrator under it once that person clicks the link; **ruled yes by the owner, 2026-12-23**; it no longer blocks W4 or W5, and the early storage code still has to follow it); the
  provisioning role (E3), the unrun probe (E7) and Q9 block W4 (ADR 0201 and Q5 are ruled); Q4 the first host-source deployment; E4, E5, Q2, Q6
  and Q11 block W5; W6 was built on Q3's recommendation; Q12 is answered and built (2026-12-26, relayed)
  ([M23 §4, §9](milestones/M23-organization-sign-up.md)). No second manufacturer row outside a test database until
  W2b's database checks and its owed real send are done (backlog 388, fourth gate: met in code, built and not proven). **New, from W1 (Q14):** during a full directory outage text-only pages show Lemnaria's
  texts on every address; must other organizations' hosts show an error instead? It gates serving a second organization.
  Not answered.
- **L4 and L5 (M21, M22):** M21 (W1 to W5 and W7) is merged and live since 2026-12-28; W6, English, is a follow-up outside M21. M22 has only W1 on
  main (`b5f2d9fc`); its W5 waited on M21 and no longer does. Owner questions M21 Q1 to Q9 and M22 Q1 to Q7, work proceeding on the recommendations (owner,
  2026-12-12); acceptance of ADR 0200. **Owner approvals open:** the Romanian wording of W5's and W7's new messages (list: W7 plan §13.4) and the
  PDF's look. The owner answered W7's Q0, Q1 and Q2 (2026-12-27, typed in the M21 session); its other questions stay defaults (ADR 0207).
  A real iPhone check of the PDF is owed (backlog 453). M21's test database `lemn_conf_m21_test`
  exists since 2026-12-25 (owner's approval) and holds `0001` to `0062`. **A new migration elsewhere starts at `0064`** (`0063` is M20's, on `main`; M22 W2 provisionally numbers from `0064` on its own branch, not a reservation).
- **Test hygiene:** the shared test database is used by parallel branches (backlog 320); M12's edited e2e specs were
  never recorded as run green (backlog 313); known e2e flakes (backlog 293, 332); unseeded property test (331).
- **Unbuilt, planned:** login back-off, the `@lemnaria.md` mail sender, GDPR and retention waves (backlog 335); 8U S5
  (backlog 255).

## 4. Standing pointers

- **Security decision, ADR 0019**: [`decisions/0019-security-baseline-writes-throttling-retention.md`](decisions/0019-security-baseline-writes-throttling-retention.md)
  (writes, throttling, retention). Do not restate the ADR; read it.
- **Backlog**: [`BACKLOG.md`](BACKLOG.md), reported issues with no owner or phase; check it before proposing a fix.
- **Decisions**: [`decisions/`](decisions/), the knowledge base; a dated record beats prose and is never silently
  overturned. Index: [`decisions/README.md`](decisions/README.md).
- **Phase sequence and reasoning**: [`milestones/README.md`](milestones/README.md).
- **Test audits**: [`test-audits/`](test-audits/), closed reports. Do not read them, except as the test auditor or for
  backlog 409 (M18's audit is partial).
- **Workflow**: [`WORKFLOW.md`](WORKFLOW.md).

## 5. Keeping this file honest

- **Copy quantitative claims from a command you ran, or from a dated record that ran one.** Never carry a count
  forward from a commit message.
- **Record what is not met, at the criterion.** An unmet gate that is written down is manageable; one quietly
  assumed met is not. The same applies to this file's claims about other documents.
- **A commit in a worktree or branch is work this file must already know about.** Record a wave as
  implemented-and-unmerged, with its commit and its branch, the moment the commit exists, never as open.
- **When the records contradict themselves, mark it UNCLEAR and quote both lines.** Do not resolve it by guessing.
- **Keep this page short** (about 150 lines). Per-wave detail goes in the milestone file or an ADR; when a wave
  ships, move its entry to `archive/STATUS-history.md` and archive its plan, in the same change.
