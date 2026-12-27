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

- **`main` is at `7ff63691`** (2026-12-25, merge of PR #36, the M18 close) [git: `git log origin/main --merges`].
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
- **M23 is being built on branch `claude/m23-organization-sign-up-1e51ff`, not merged** (tip `0d4e7a18`) [git, 2026-12-25]. Its state is
  recorded on that branch, not here; do not start a second M23 session.
- **`0056` to `0060` are on `main` ahead of M23 and not applied to preview or production** (ADR 0203). No code reads them
  yet. The owner applies them in the order of the
  [grants runbook](runbooks/applying-a-table-migration-and-its-application-role-grant.md), section *`0056` to `0060`,
  merged ahead of M23*. The next migration is `0061`. Until M23 lands they have no nightly export.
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
| M23 Organization sign-up (launch L2) | **Planned** 2026-12-12, being built on `claude/m23-organization-sign-up-1e51ff`, not merged; 7 waves; its M18 entry gate is met; proposes amending ADR 0197 d5 and ADR 0172 d7 (a provisioning role); owner questions Q1 to Q10 recorded with recommendations | doc-quoted; [`milestones/M23-organization-sign-up.md`](milestones/M23-organization-sign-up.md) |
| M20 Organization admin (launch L3) | **Planned** 2026-12-12, nothing built, no branch; 7 waves; waits on M23; translations move to the platform organization (owner questions Q1, Q2) | doc-quoted; [`milestones/M20-organization-admin.md`](milestones/M20-organization-admin.md) |
| M21 Consumer organization 1: free limits and premium cabinet types (roadmap L4) | **In progress, not merged; do not start a second M21 session** (branch `claude/m21-free-limits-aef6a8`, base `7ff63691`, nothing pushed). W1 `b5f2d9fc` (in M18). W2 domain rules: `5dae195a`. W3 the two tables: `6ef37d5b`, `8278e1a6`, `828084b6`; `0061` and `0062` applied on `lemn_conf_m21_test` only (2026-12-26). **CI on this branch is red on purpose** until the test-database guard is undone, the last commit before the merge (parent plan §11; not a plain `git revert`). **W4 the server checks: done on the branch (2026-12-27), not pushed, not merged, not on preview or production:** `99781625`, `f1425be8`, `d4e78b0e`, `09686340`, `7fcfca8a`, `aff5f37e`, `7fe98cf9`; reviews closed, no blockers; results in [`milestones/M21-W4-server-checks-plan.md`](milestones/M21-W4-server-checks-plan.md) §11. **W5 the editor: built and closed on the branch (2026-12-27), not pushed, not merged, no migration applied:** `51225d86`, `29baf991`, `b26460bf`, `4ce9ae7e`, `59509d2c`, `84169a43`, `92831032` [git]; reviews approved with fixes, QA's one defect fixed; coordinator-run checks and what was not run: [`milestones/M21-W5-editor-plan.md`](milestones/M21-W5-editor-plan.md) §12. **Owner, 2026-12-27 (relayed):** consumer organizations show no price in version one, and a simple free PDF replaces the quote request (**W7, planned, not built**: [`milestones/M21-consumer-pdf-plan.md`](milestones/M21-consumer-pdf-plan.md); ADR 0197 dated amendment). **Owner decisions, 2026-12-27:** the free daily default is raised from 1 to 5 (`d4e97fc3`; Step 1 composition and preset copy still each use one unit), and several accounts of one person having several allowances is accepted for now (W4 plan §10, Q-W4-4 and Q-W4-5). **Open:** W6 (English); W7; the owner's apply of `0061` and `0062` and their grants on preview and production before the merge; undoing the test-database guard as the last commit before the merge. **Not run, owed at the close:** `pnpm check`, `pnpm ci:local`, e2e, CI, the test audit; no browser view of a consumer organization's own price-free pages, and no iPhone Safari | Commits [git]; verification in the Open list below (coordinator-run, relayed); plan doc-quoted, [`milestones/M21-consumer-organization-free-limits-and-premium-cabinet-types.md`](milestones/M21-consumer-organization-free-limits-and-premium-cabinet-types.md), [`milestones/M21-W3-tables-plan.md`](milestones/M21-W3-tables-plan.md) |
| M22 Credit ledger and payment port with a mock provider (roadmap L5) | **Planned** 2026-12-12; W1 domain-only **on main** (`b5f2d9fc`); later waves not started; their M18 gates are met; only W5 waits on M21 (W3, W4); ADR 0200 **Proposed** | W1: commit [git], verification in the history file (2026-12-25); plan doc-quoted, [`milestones/M22-credit-ledger-and-payment-port-with-a-mock-provider.md`](milestones/M22-credit-ledger-and-payment-port-with-a-mock-provider.md) |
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
  stays red by design); replace the ungated save-as-preset policy with `preset.create` (backlog 334); the hosting
  migration off Vercel must re-home the 5 crons (backlog 306). M9 owns the gate and is a stub.
- **M18:** what it carries open is in section 1.
- **M17 follow-ups:** backlog 379 (seeded-L reload float noise); the M17 audit's near-duplicates D1 to D4 are deferred.
- **Docs on branches:** 3 on `feat/login-register` (backlog 341), 1 on `claude/m14-translations` (backlog 337).
- **Migrations and grants:** the ledger is level at 55 on preview and production, and the privilege test as
  `app_designs` gave 99 passed, 1 failed on both (a deliberately withheld grant) [ADR 0197's note of 2026-12-24]. [inference]: the older
  unconfirmed-migration notes in backlog 334 to 336 are superseded; their other items stay open.
- **Visual and drill passes owed:** M14's 1440x900 visual pass and A2-7 restore drill (backlog 337); M8 wave 8T, a
  real phone on a TLS host (backlog 333); M15's phone-sheet frames (backlog 327).
- **Owner decisions owed:** M15 §14 items 4 and 6 (backlog 338); M16 §12 item 8, stored preset rows (backlog 339);
  acceptance of ADR 0195; M8B owner questions O19 to O27 (backlog 335); drafted Russian copy under ADR 0095 d2.
  Platform: acceptance of ADR 0198; M18 Q2, Q3, Q4 answered yes and Q7 answered 2026-12-11: a platform-wide limit ceiling, yes
  before G2); the roadmap's OD-1 to OD-14 (OD-10 answered; OD-2's default ruled: maib).
- **L4 and L5 (M21, M22):** W1 of each (domain only, `b5f2d9fc`) is on main; M21 W2 to W5 are done on its branch (W6 and the planned W7 are not), M22's later waves have not started; only M22 W5
  waits on M21. Owner questions M21 Q1 to Q9 and M22 Q1 to Q7, work proceeding on the recommendations (owner,
  2026-12-12); acceptance of ADR 0200. **Owner approvals open after W5:** the Romanian wording of W5's new messages. **W7
  (consumer PDF) is in progress since 2026-12-27, nothing built yet;** its Q1 is answered (three materials, hardware
  Standard, Hettich, Blum, no accessory; ADR 0197 dated note), and its other questions stay defaults. The W1 cycle record is in the history file.
  M21's wave records and what is not run: `milestones/M21-W3-tables-plan.md`. Its test database `lemn_conf_m21_test`
  exists since 2026-12-25 (owner's approval) and holds `0001` to `0062`. **A new migration elsewhere starts at `0063`.**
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
