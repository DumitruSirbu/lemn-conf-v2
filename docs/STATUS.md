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

- **`main` is at `1c0bad70`** (= `origin/main`, 2026-12-11) [git, coordinator]. Every milestone through **M16** and the
  open-fronts view are merged and archived. Merged PRs after #17: #18 M13 (2026-11-29), #19 M14 (2026-12-01), #20
  `perf/admin-round-trips` (2026-12-02), #21 `claude/kitchen-configurator-1c-screens-9add43` (2026-12-04), #22
  `claude/editor-room-card-start-over` (2026-12-05), #23 M15 (2026-12-07), #24 M16 (2026-12-08), #25
  `feat/open-fronts-mode` (open-fronts view, ADR 0195, 2026-12-11), #26 M17 (move over the corner, ADR 0196,
  2026-12-11). Earlier: #14 M8B accounts (2026-10-25); #11 to
  #13 M8 review/contact/success, the mail work and the empty-space fixes (2026-10-15 to 2026-10-19). M12 was pushed
  straight to main by the owner (no PR).
- **M17 (move over the corner) merged as PR #26 on 2026-12-11 and is archived** [git]. Its ADR was renumbered 0195 →
  0196 at its merge (backlog 340, resolved). Its two open backlog entries were renumbered 333/334 → 378/379 when main
  was merged into the platform branch, because that branch had already used 333 to 377.
- **Next phase: the platform expansion**, program in [`PLATFORM_ROADMAP.md`](PLATFORM_ROADMAP.md) (phases P1 to P9).
  **M18, multi-tenant foundation (P1), is Planned**: [`milestones/M18-multi-tenant-foundation.md`](milestones/M18-multi-tenant-foundation.md);
  nothing built, no branch. Its records are ADR 0197 (**Accepted** 2026-12-11) and ADR 0198 (**Proposed**). Later
  phases are backlog 342 to 377 and 380 to 383. Research: `research/2026-12-platform/` [doc-quoted, 2026-12-11].
- **M18 W3 (executor and resolver) closed 2026-12-12 on branch `m18-multi-tenant-foundation`**: implemented, QA green
  after one fix round, reviews (logic, clean-code, security) found no blockers [doc-quoted: coordinator's close-out
  brief; test output not re-run by the scribe]. W1's full-suite fix round is committed as `6c07f2d9`. Backlog 387 is
  closed (the shared test database was reverted 2026-12-12; PR #27's CI was green after a re-run). No `apps/web` code
  uses the thumbnail store or calls `resolveRequestOrganization` yet, so W3-6's e2e clause is vacuous.
  **GATE (security S1, S3): no environment sets `TRUSTED_HOST_SOURCE` or turns the fallback off** until every route,
  page and API handler calls `resolveRequestOrganization()` with a census proving it, and the resolver answers from an
  in-memory snapshot of `organization_domains` or is otherwise bounded against client-chosen hosts (backlog 388, owner
  P2). W7 must exempt `/api/cron/*` or map the deployment host first. Rulings and the Next source check:
  [M18 §7 W3](milestones/M18-multi-tenant-foundation.md).
- **M18 W4a (designs) is implemented, QA'd, reviewed and verified on branch `claude/m18-w4a-designs-33b152` (HEAD
  `6a0d3042`), awaiting the coordinator's merge** [coord, relayed; test counts not copied by the scribe]. It is not
  merged: no merge commit exists yet. Plan and as-shipped deviations: [`milestones/M18-W4a-designs-plan.md`](milestones/M18-W4a-designs-plan.md);
  ADR amendments dated 2026-12-13 on 0002, 0012, 0114, 0145 and 0197. The coordinator records the merge and its gate
  numbers.
- **M18's close is under way (2026-12-23), on `m18-multi-tenant-foundation` (PR #28).** Every wave is merged on it, and so is
  `main` through PR #34 (`3b7b0837`). Done:
  - **Renumbered at the merge.** `main` had used M19 and ADR 0199 for the phone cabinet sheet, so organization sign-up is
    [M23](milestones/M23-organization-sign-up.md) and the payment port is ADR 0200.
  - **`pnpm ci:local` passed at `2bdb50af`** [run, 2026-12-23]: web 39925 passed / 3 skipped; e2e 1669 passed / 27 skipped.
  - **The test audit** (three reports, `test-audits/2026-12-22-m18-close-*.md`). Its 15 "cannot fail" findings are fixed, each
    shown red under its mutation. The audit is partial (backlog 409). No production defect was found.

  Open, in order: the restore drills with `0054` and `0055` applied (ADR 0013); the owner's S0.1 on preview and production;
  the owner's word on option (c); then [`runbooks/m18-deploy-order.md`](runbooks/m18-deploy-order.md) per environment. The
  last commit before the merge restores the two shared names to `ALLOWED_TEST_DATABASE_NAMES` (M18 §11).
- **M18 W9 (no default and proof; migration `0055`) is merged into the M18 branch** (merge `a1fbe055`; the `w8a`
  allowlist entry reverted as `2c85f787`) and `0055` is applied to `lemn_conf_m18_test` [coord, relayed]. Close record:
  [plan §13](milestones/M18-W9-no-default-plan.md). Post-merge local CI [coord, relayed]:
  - live persistence as owner: exclusive partition 1272/1272; non-exclusive 12313 passed, 1 failed (backlog 407,
    flaky), 257 skipped;
  - application-role files 264/264;
  - `pnpm check` offline exit 0;
  - pre-push `ci:local` passed.

  The full e2e under `next dev` had 17 failures. 13 were dev-mode artifacts that pass on a production build. The 4
  left are fixed in the e2e commit after `2c85f787`; none was a W9 regression, because the spec and support files and
  `apps/web/src` are unchanged since `85ff34b3`.
  - Three price files' afterAll asserted price counters that only the production-build specs create, since M13 W7e.
    The check now runs on a production build only.
  - The mobile D5F test tapped a banner button that M12 W5 removed. It now taps the page's switch.

  After the fix [run]: the four files under `next dev` 41 passed / 4 skipped; under `CI=1` 32 passed / 13 skipped.
  Backlog 401 to 407 recorded.
- **M18 W8b (policies, break-glass, deploy blocker; migration `0054`) is implemented, QA'd and reviewed (logic,
  clean-code, security: no blockers) and was merged into the M18 branch (`ad485a1d`; *corrected 2026-12-16:* this page
  called it unmerged)** [coord, relayed]. Branch `m18-w8b-rls`.
  Applied and drilled on `lemn_conf_m18_w8a` only; `m18_test` is untouched. Close record:
  [plan §16](milestones/M18-W8b-rls-and-deploy-plan.md). **Open gates:**
  - **S0.1 on preview and production** (owner-run). W0's database is recorded as unknown, and two readings of
    `staging-boss` are on ADR 0197's note of 2026-12-15; no owner-run result is RLS evidence.
  - **`m18_test` apply and drill at merge** (coordinator). Merge note: first run `migrate:attended-pending-check test`
    read-only on `m18_test` and expect exit 1 naming `0054` alone.
  - **Revert `f8d9066a`** (the `w8a` allowlist entry) at merge.
  - Option (c) rests on a coordinator ruling, not an owner ruling (ADR 0096's note of 2026-12-15): to be surfaced to the owner.
  - Backlog 398 to 400 recorded. **Next: W9** (`0055`), now implemented, see above.
- **M18 W8a (contract and foreign keys; migrations `0048` to `0053`) is implemented, QA'd and reviewed on branch
  `claude/m18-w8a-contract-fks-02c6ac`; *corrected 2026-12-15:* it was merged as `06f604ba` and pushed at `ee0ca75e`, and
  `m18_test` is at ledger 53, not 47** [coord, relayed]. Its close gates had run [coord, relayed]. The e2e ran on
  `lemn_conf_m18_w8a` (the coordinator's choice) with two reds, neither W8a's: a timing flake and the M18 W1b qa-8q
  defect, which the coordinator owns. `pnpm check`'s one red is inherited from M21/M22. Merge is the coordinator's
  (W8a never pushes). Counts and deviations: the plan's
  [section 15](milestones/M18-W8a-contract-plan.md). Open handoffs:
  - **W8b:** the `deploy.yml` unattended check refuses every run from `0048`: an **M18 deploy blocker**. Option (c)
    ships in W8b, plan section 5.1 is its spec.
  - **W8b:** section 5.2's runbook step notes (four races plus one single-request case). Embed
    `docs/runbooks/m18-contract-preflight.sql`, run as owner before `0054`.
  - **W9:** the `0055` seed-reapply limit (ADR 0042, note of 2026-12-15).
  - **Backlog 397:** the test-organization marker sweep is not run-scoped.
  - **W7's runbook:** `docs/runbooks/design-db-restore.md:809-814, :925-927` still name `presets_sort_position_unique`
    (coordinator to assign).
  - **The M18 test audit:** clean-code 3, 7 and 10; the Q9 `it.fails`; whether the two preset files' census lock can
    be `shared`.
- **Owner ruling 2026-12-11: launch first, payments mocked** ([roadmap §0](PLATFORM_ROADMAP.md)). After M18: organization
  sign-up with language choice (L2), the organization admin (L3), consumer organization 1 with free limits and premium
  cabinet types behind one entitlement check (L4), payments built behind the port with a mock provider (L5), then a
  launch to testers (L6). The real provider, prices and plans wait for feedback. L2 and L3 are planned as [M23](milestones/M23-organization-sign-up.md) and
  [M20](milestones/M20-organization-admin.md) (2026-12-12; of M23, on a local unpushed branch, W1 to W6 are built, and their database side is checked on the test database; the milestone is not closed; nothing is merged or deployed, 2026-12-26).
- Two small unmerged docs items: `feat/login-register` has 3 docs-only commits not on main (a Lot 3 staff test audit;
  backlog 341); `claude/m14-translations` has 1 (a dependency pin; backlog 337) [git, coordinator].
- Gates (`pnpm check`, `pnpm ci:local`) at main's tip `494aa893` were not run by this page's author; M17's branch ran
  `pnpm ci:local` before its PR (two failures, both handled: PR #26's description). Run them and quote the
  result before claiming either.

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
| M17 Move over the corner | Done, archived (PR #26, merged 2026-12-11); ADR renumbered to 0196 at the merge (backlog 340 resolved); open items backlog 378, 379 | git |
| M9 Delivery preparation | Proposed stub; no plan, no waves; inherits 8R, 8S and the launch gate | doc-quoted; [`milestones/M9-delivery-preparation.md`](milestones/M9-delivery-preparation.md) |
| M8B login back-off | Planned, nothing built (no back-off code) | source-verified (coordinator); [`milestones/M8B-login-backoff-design.md`](milestones/M8B-login-backoff-design.md) |
| M8B `@lemnaria.md` mail sender | Planned, nothing built (the only SMTP sender is Gmail) | source-verified (coordinator); [`milestones/M8B-mail-sender-lemnaria-md.md`](milestones/M8B-mail-sender-lemnaria-md.md) |
| M18 Multi-tenant foundation (platform P1) | **In progress** on branch `m18-multi-tenant-foundation`: **W0 done** 2026-12-11 (the executor keeps the Neon HTTP `sql.transaction`; [report](research/2026-12-platform/m18-w0/REPORT.md), ADR 0197 note of that date; preview and production S0.1 owner-run, owed before W8b closes); **W1 in progress**; **W3 closed** 2026-12-12; **W8a implemented, QA'd and reviewed, merged as `06f604ba` (corrected 2026-12-15)** (branch `claude/m18-w8a-contract-fks-02c6ac`, `2a3a0a9d`); **W8b implemented, QA'd and reviewed, merged as `ad485a1d` (corrected 2026-12-16)** (branch `m18-w8b-rls`, `e7f93f79`; see section 1); **W9 implemented, QA'd and reviewed, not merged** (branch `claude/m18-w9-no-default-55ed25`; see section 1); **W1b closed** 2026-12-12, commit `cd7fffb1` (QA's one red fixed, logic and clean-code reviews no blockers, security nothing exploitable in P1, fix round done; apps/web vitest 1528 files / 38403 tests exit 0, persistence 1041 + 9152 + 81 app role, coordinator-run) [git; see the plan's §7 W1b status]. Planned 2026-12-11, revised after review and for the owner's rulings on Q1, Q5 and Q6 (13 waves); entry gates: E1 ADR 0197 accepted (met 2026-12-11); E2 M17 merged (met, PR #26) and the branch cut (the branch contains `494aa893` [git, 2026-12-11]); E3 databases in the staging branch (met 2026-12-11); E4 CI secrets added (met 2026-12-11; wiring is W1's); E5 retired | doc-quoted; [`milestones/M18-multi-tenant-foundation.md`](milestones/M18-multi-tenant-foundation.md) |
| M23 Organization sign-up (launch L2) | **W1 to W6 are built, database tests passed on the test database: not closed, not done.** W6 ([plan and result](milestones/M23-W6-platform-command-plan.md)): `pnpm --silent platform:org` lists, suspends and reactivates an organization ([runbook](runbooks/suspending-an-organization.md)), and one browser journey goes from the sign-up form to a priced kitchen. W4's connection to the site and W5, the sign-up from the form to the created organization, are the slices of the [W5 plan](milestones/M23-W5-sign-up-surface-plan.md) (last commit 2026-12-26); the surface is off unless every variable of its §11 is set, and it asks consent to terms the owner has not supplied. Entry gate E1: M18 is on `main` since 2026-12-24 (`71a37d0e`) and live on preview and production at ledger 55 (its session's report; not checked here). Branch `claude/m23-organization-sign-up-1e51ff`, not pushed; its database part (`0056` to `0060`) is pushed as `m23-database-part`, pull request 39, open, not merged, and applied on staging and `lemn_conf_m23_test`, not on preview or production; the owner ruled on 2026-12-23 (relayed by the M18 session): Q1, Q5 (the sample price book), Q15 (password at confirmation), Q16 (the link lives 24 hours), Q17 (terms accepted at confirmation), ADR 0201 accepted, the Romanian sign-up texts approved. **What it waits for, in the owner's order: [`milestones/M23-blocked-and-owner-questions.md`](milestones/M23-blocked-and-owner-questions.md).** Waves: W1 host gate `a8ff24b5` to `3c602423` ([plan](milestones/M23-W1-host-gate-plan.md)); W2 settings and languages `b91709aa` to `d8b9b34d` ([plan](milestones/M23-W2-settings-and-languages-plan.md)); W3 platform ceiling from `233d4d90` ([plan](milestones/M23-W3-platform-ceiling-plan.md)); W2b mail per organization `eaf1b044` to `1ba7bc8d` ([plan §18](milestones/M23-W2b-mail-per-organization-plan.md)); W4's provisioning store on Neon and the guard `0060`: `3fe0445c`, reviewed (logic, security). Early W4 and W5: statements, stores with fakes and a contract, form rules, the availability check and the verification mail (`a9af0924` to `b03a5b34`), reviewed (logic, clean-code, security: nothing of medium or higher open). **No W2, W2b or W3 code may be deployed before `0056` to `0058`, the grants and Lemnaria's settings row are applied and read back** on preview and production. **Before the merge:** revert `3f06f390` and take M18's `migration-target.ts`. ADR 0201 is **Accepted** (it amends ADR 0197 d5 and ADR 0172 d7; its remaining risks were not described to the owner), ADR 0202 is **Proposed**. | **On `lemn_conf_m23_test`** (2026-12-25, version 60): 82 database test files, 2,287 passed, 3 skipped, 0 failed after two reruns; probes P0 to P8 pass [`milestones/M23-owed-database-checks.md`](milestones/M23-owed-database-checks.md). **Full suites at `a4821fbd`** (2026-12-24, no database): web 1,810 files, 46,188 passed, 4 skipped; persistence 377 files, 13,003 passed, 1,444 skipped for want of a database; domain 16,234 passed; 0 failed. **Browser suite** there, on a production build and `lemn_conf_m23_test`: 1,675 passed, 27 skipped, 0 failed; translation overrides 6 passed. `format:check`, `gate:boundary`, `typecheck` and the lockfile gate pass; `pnpm lint` passes with `NODE_OPTIONS=--max-old-space-size=8192` and ran out of memory in the web package at Node's default. `tsc` clean for all three. **Mutation sweeps:** W2b 120 faults (`13a410f3`), W2 and W3 184 (`cbb730c7`), early W4 409 (`911d152e`); every hole found has a test. Not swept: early W5 (form, availability, mail). **W5 (2026-12-26, the commit after `b92d81a2`):** web 1,890 files, 50,170 passed, 3 skipped, 0 failed (no database). On a production build and `lemn_conf_m23_test`: persistence 14,126 passed, 3,254 skipped for want of a database, domain 16,234 and the adapter 4,660 passed, all without one; the default browser suite 1,675 passed, 27 skipped, 0 failed; the sign-up suite (`test:e2e:signup`, not in CI) 19 passed, twice. That suite submits the form and confirms a **planted** link; W6's journey (below) follows the link of its own mail; Turnstile and the breach range are stubbed in both. **W6 (2026-12-26, `3f1fee75`):** web 50,172 passed, 3 skipped; persistence 14,372 passed, 3,304 skipped for want of a database; the default browser suite 1,675 passed, 27 skipped (at `2b2ca63d`; only tests changed since); the sign-up suite 19 and the journey (`test:e2e:signup-journey`, not in CI) 1 passed; the command's 50 live tests passed on `lemn_conf_m23_test`; lint, typecheck, format and every gate pass. **Correction:** before W6 the web lint had been run on part of the app only and had one error (fixed in `9bafc123`). **Never run on this branch:** `pnpm check` and `pnpm ci:local` as one command (their parts ran apart, all passing), a real mail, two census-planting mutants. **The two-organization run** with a host source passed on 2026-12-26 (nothing crossed; backlog 425 and owner question Q-H-1 came of it); W2's visual pass covered Lemnaria and two test organizations, not the staff panel or signed-in pages. Most commits used `--no-verify`. [`milestones/M23-organization-sign-up.md`](milestones/M23-organization-sign-up.md) |
| M20 Organization admin (launch L3) | **Planned** 2026-12-12, nothing built, no branch; 7 waves; waits on M23; translations move to the platform organization (owner questions Q1, Q2) | doc-quoted; [`milestones/M20-organization-admin.md`](milestones/M20-organization-admin.md) |
| M21 Consumer organization 1: free limits and premium cabinet types (roadmap L4) | **Planned** 2026-12-12; W1 domain-only, **implemented**, commit `b5f2d9fc`, merged into `m18-multi-tenant-foundation` 2026-12-12; later waves wait on M18 (W3, W1b, W4a, W4b; its migrations through `0055`) | W1: commit [git], verification in the Open list below (coordinator-run, relayed); plan doc-quoted, [`milestones/M21-consumer-organization-free-limits-and-premium-cabinet-types.md`](milestones/M21-consumer-organization-free-limits-and-premium-cabinet-types.md) |
| M22 Credit ledger and payment port with a mock provider (roadmap L5) | **Planned** 2026-12-12; W1 domain-only, **implemented**, commit `b5f2d9fc`, merged into `m18-multi-tenant-foundation` 2026-12-12; later waves wait on M18 (W3, W4b; its migrations through `0055`) and M21; ADR 0200 **Proposed** | W1: commit [git], verification in the Open list below (coordinator-run, relayed); plan doc-quoted, [`milestones/M22-credit-ledger-and-payment-port-with-a-mock-provider.md`](milestones/M22-credit-ledger-and-payment-port-with-a-mock-provider.md) |
| Platform after M18 | Launch-first order L2 to L6 (owner, 2026-12-11; roadmap §0); backlog 342 to 377 and 380 to 383; owner decisions in roadmap §6 (OD-3, OD-4 in part, OD-12 and OD-15 answered 2026-12-11) | doc-quoted; [`PLATFORM_ROADMAP.md`](PLATFORM_ROADMAP.md) |
| M19 Phone cabinet sheet (no footer, bottom dock) | **Built on branch `m19-phone-cabinet-sheet`, 2026-12-13; PR to main pending CI and the owner's merge**: W1+W1b `f7607351`, W2 header `4e5bbc1f`, W2b compact price block `a9cd07df`, W3 `a3b7839e`. Owner ruling 2026-12-13: fast close (no separate review round, no test audit). Backlog 325 closed, 378 (was 333) closed; ADR 0199 | git; coordinator-measured |
| Adversarial review remediation, dom-003, chrome parity | Done, archived; only SEC-001 stays open | doc-quoted |

Rows the history contradicts: none known. If a record read later disagrees with a row, mark the row UNCLEAR and
quote both lines; do not guess.

## 3. What is open right now

One line each; the pointer carries the detail. This list is not a to-do order.

- **Launch gates (nothing ships publicly before these):** SEC-001, the application half of the security baseline
  ([ADR 0019](decisions/0019-security-baseline-writes-throttling-retention.md); `backlog/open.md`); the placeholder
  consent text version (backlog 155) and privacy-notice wording; the shop's real number (`pnpm gate:launch-placeholders`
  stays red by design); replace the ungated save-as-preset policy with `preset.create` (backlog 334); the hosting
  migration off Vercel must re-home the 5 crons (backlog 306). M9 owns the gate and is a stub.
- **M18 W9, unmerged:** closed, awaiting the coordinator's merge. W8a and W8b are merged into the M18 branch
  (corrected 2026-12-16 for W8b); the W8b open gates (section 1) still stand, and backlog 397 and the test audit remain.
- **M17 follow-ups:** backlog 378 (phone refusal text clamped to one line, an owner decision) and 379 (seeded-L reload
  float noise); the M17 audit's near-duplicates D1 to D4 are deferred.
- **Docs on branches:** 3 on `feat/login-register` (backlog 341), 1 on `claude/m14-translations` (backlog 337).
- **Migrations and grants:** per the last records, `0031` to `0033` and the `presets` `DELETE` grant were applied on
  preview and production on 2026-11-28, `0034` and `0035` plus 4 grants on test, preview and production (M13 and M14
  entries, relayed), `0030` on preview and production on 2026-11-14. **Not recorded as confirmed anywhere read:**
  `0009` to `0011` on preview and production (backlog 334) and the account migrations `0016` to `0022` (backlog 335).
  Check `pnpm migrate:status` per environment before assuming either. The `app_designs` privilege test after M13's
  migrations was not run (backlog 336).
- **Visual and drill passes owed:** M14's 1440x900 visual pass and A2-7 restore drill (backlog 337); M8 wave 8T, a
  real phone on a TLS host (backlog 333); M15's phone-sheet frames (backlog 325 to 327).
- **Owner decisions owed:** M15 §14 items 4 and 6 (backlog 338); M16 §12 item 8, stored preset rows (backlog 339);
  acceptance of ADR 0195; M8B owner questions O19 to O27 (backlog 335); drafted Russian copy under ADR 0095 d2.
  Platform: acceptance of ADR 0198 and ADR 0202 (0202 is built on, not ruled; ADR 0201 was accepted 2026-12-23); M18 Q2, Q3, Q4 answered yes and Q7 answered 2026-12-11: a platform-wide limit ceiling, yes
  before G2); the roadmap's OD-1 to OD-14 (OD-10 answered; OD-2's default ruled: maib).
- **M23 owner decisions owed (2026-12-23); the single list, with actions and texts, is [`milestones/M23-blocked-and-owner-questions.md`](milestones/M23-blocked-and-owner-questions.md):** Q1 is ruled and `lemn_conf_m23_test` created (`0056` to `0059` and their tests have run there); W1 waits for W1's 5 s
  directory deadline (Q13), which also applies to Lemnaria; Q8 needed no new string and no longer blocks W2 (W2 plan §3; built on, the owner has not ruled); Q7's figures, W3's mail ceiling of 400 a UTC day and its fail-open rule are recommended, built on, the owner has not ruled; W2's Qa to Qc (which display name is authoritative; the Romanian of two new sentences; the phone hidden during a settings outage) are the same; W2b-Q1 to Q3 (Reply-To, Russian notice copy, the 5,000 ms mail deadline) are the same; W2b-Q4 is withdrawn; the two accepted behaviours of W2b's QA (plan §18) wait for the owner too; the owner's read-only listing of Lemnaria's published overrides of `brand` and of W2's three changed keys is owed before W2's S6 merges (W2 plan §12 item 1; no document records it as run); **new Q15** (choose the password at the confirmation step and not at sign-up, so a stranger who signs up with another person's address cannot end up an administrator under it once that person clicks the link; **ruled yes by the owner, 2026-12-23**; it no longer blocks W4 or W5, and the early storage code still has to follow it); the
  provisioning role (E3), the unrun probe (E7) and Q9 block W4 (ADR 0201 and Q5 are ruled); Q4 the first host-source deployment; E4, E5, Q2, Q6
  and Q11 block W5; W6 was built on Q3's recommendation; Q12 blocks only the page a suspended organization's visitor sees
  ([M23 §4, §9](milestones/M23-organization-sign-up.md)). No second manufacturer row outside a test database until
  W2b's database checks and its owed real send are done (backlog 388, fourth gate: met in code, built and not proven). **New, from W1 (Q14):** during a full directory outage text-only pages show Lemnaria's
  texts on every address; must other organizations' hosts show an error instead? It gates serving a second organization.
  Not answered.
- **L4 and L5 (M21, M22, 2026-12-12):** W1 of each (domain only) implemented, merged into
  `m18-multi-tenant-foundation` 2026-12-12 (merge `a59e5d14`), commit `b5f2d9fc` (plans and ADR 0200: `7964ca7f`). Cycle run: implement,
  adversarial QA (15 red, then 1 more after review fixes, all fixed), logic and clean-code review (no blockers;
  should-fix items fixed), verify. Coordinator ran from `packages/configurator-domain`: `vitest run tests/entitlement
  tests/billing tests/index.test.ts tests/dist-module-graph.test.ts
  tests/contact/qa-8h-package-purity.adversarial.test.ts` gave `Test Files 13 passed (13)`, `Tests 437 passed (437)`;
  `tsc --noEmit` clean; eslint and prettier clean on touched files; pre-commit hook passed (relayed, not re-run by the
  scribe). Not run: full `pnpm ci:local` (milestone end, per the 2026-12-11 narrowing). Later waves wait on M18. Owner
  questions M21 Q1 to Q9 and M22 Q1 to Q7, work proceeding on
  the recommendations (owner, 2026-12-12); acceptance of ADR 0200.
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
- **Test audits**: [`test-audits/`](test-audits/) (M8, M10, M12 to M18 reports; M18's is partial, backlog 409).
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
