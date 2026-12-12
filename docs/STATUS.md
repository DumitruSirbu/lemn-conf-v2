# Project status

**Read this second, right after `AGENTS.md`.** It is the short current-state page: where the project stands,
what is open, and where to look next. It does not carry per-wave records.

History (long-form per-wave records): [`archive/STATUS-history.md`](archive/STATUS-history.md) — do not read
unless asked a historical question. Line numbers quoted below (`H:123`) refer to that file as frozen before its 2-line header note was added (add 2 to find the line today).

Evidence tiers: **doc-quoted** (a record read, with its line), **inference** (not stated by a record).
Nothing here was re-run by the scribe; no test counts are restated.

## 1. Current position

**PUSH HOLD — M13 (branch `claude/presets-admin-panel-54e212`), 2026-11-16 [coordinator].** Before this branch is
pushed to a deployment that reaches a database, the owner applies on **preview** — and before the merge, on
**production** — migrations `0031`, `0032`, `0033` and their grants, each by its runbook section
(`docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md`), then runs the privilege test as
`app_designs`. Without them: Step 1's preset listing answers 503 for customers (it reads `sort_position` and
`content_revision`), every preset save fails, the nightly preset backup fails, and the staff audit page fails (it reads
`presets.finish`). The runbook-only `DELETE` grant follows W6a. **Pushed 2026-11-28 (tip `42229c6e`, pre-push hook skipped with the owner's approval: its e2e build stopped on Next's security-upgrade nudge; GitHub CI runs the full suite). All waves W0–W9 are merged; the visual pass and the milestone's docs close-out are not done.** On 2026-11-16, with the owner's approval, `migrate test` applied
`0031`–`0033` to the shared test database (`lemn-conf-v2-staging`); `migrate:status test` then read **level**, ledger
1–33 (the earlier damaged reading had healed itself, as in BACKLOG 69). The M13 live suites have since run green on it.


- Branch: `fix/empty-space-fill-and-preset-save`; HEAD `dd40bf16` [coordinator's `git log`, 2026-10-17].
- Committed on it, per that `git log` (M8C, plan [`M8C-generation-fill-and-preset-authoring.md`](milestones/M8C-generation-fill-and-preset-authoring.md)):
  - wave F0 (docs): `d91b7063`
  - wave F1a: `b43a8e18` (composition's merge never joins two planned tiles)
  - wave F1b: `8023c880`, `e3818726`, `dd40bf16` (the last includes ADR 0167 Amendment A and backlog 256-260)
- The M8 mail / empty-space-merge branch (`m8-mail-and-empty-space-merge`) merged to `main` as PR #12
  (`4f85b970`) [coordinator]. The old "RESUME HERE ... NOT pushed" entry (H:1210) is therefore stale.
- Push state of the current branch and whether gates (`pnpm check`, `pnpm ci:local`) passed at HEAD are not
  known to this page. Run them and quote the result before claiming either.

**2026-10-18 update (M8C close-out) [coordinator's brief, relayed; the scribe ran nothing].** Waves F0 to P9 are
committed on the branch (commit list and verification figures in the
[M8C plan banner](milestones/M8C-generation-fill-and-preset-authoring.md)); HEAD is `c57540b9`. The milestone is **not
closed**: the owner obligations in that banner are open (migrations `0009`/`0010`/`0011` and grants on preview and
production, copy approval, provisional figures, Back-history question, first-deploy checks). `pnpm ci:local` was **not
run**. ADR 0167 stays Proposed; its acceptance is the coordinator's or owner's call (Amendment B). Backlog 262-267
recorded. Section 1's HEAD line above is older than this update.

**2026-10-18 update (M8D, preset screens to the v2 mockup) [coordinator's brief, relayed; the scribe ran nothing].**
Plan [`M8D-preset-screens-to-mockup.md`](milestones/M8D-preset-screens-to-mockup.md). The owner's answers to O-1 to O-6
are recorded in [ADR 0104 Amendment G](decisions/0104-the-mockups-are-the-chrome-specification-and-the-strips-own-row-is-withdrawn.md);
M8D runs on this branch before its PR and before M8B. W0 (docs) is done and W1 is in progress; W2 and W3 are not started
(nothing built by the scribe). **Copy:** the Romanian preset copy was approved 2026-10-18 (relayed). **Still open:** the
Russian copy (an unapproved agent draft, ADR 0095 decision 2), and the two leaves `presetChooser.selectFailed` (approved as
drafted by O-1; whether the copy lock already holds it was not checked) and `presetChooser.selectLimitReached` (wording changed to
v2's *"… Încearcă mâine."* by O-1, in code in W2). Backlog 263 is resolved by decision (delivery in W1).

**2026-10-19 update (M8B Lot 2 built, branch `feat/login-register`, HEAD `a47db452`) [coordinator's brief, relayed; the
scribe ran nothing].** Server waves S1-S10 and UI waves U5, U5b, U6, U10, U12 are committed; each wave was reviewed by reading
(a logic and a security agent). **No tests were written (ADR 0172 D12); nothing was run against a database or in a
browser.** Migrations `0016`-`0018` are **unapplied anywhere** (corrected 2026-10-20 below: now `0016`-`0019`, still unapplied anywhere). In progress, uncommitted: U7/U8 and U11 plus the E8 page
(the e-mail-change UI sits behind `EMAIL_CHANGE_ENABLED = false`; **corrected below: the E8/E9 routes are gated too**). Detail: plan
[§12](milestones/M8B-account-screens-lot2-plan.md); decisions: ADR 0172 Amendment G. **New open owner questions O19-O24:**
O19 (e-mail change takeover recovery; blocks the `UPDATE (email, email_normal_form)` grant, runbook step 4b), O20 (keep
`GET /api/account/profile`), O21 (backup export and `account_id`/`name`), O22 (`/s/<token>` frozen copy after hide), O23
(password change retires all unused tokens), O24 (429 wait in the notice). **Owner re-acceptance needed** of ADR 0019 d11's
scope growth (`hidden_by_client_at`, `deleted_by_client_at`, `sent_at`) before hide, delete **and staff unhide** are used in production
(ADR 0172 Amendment G item 3, dated note 2026-10-21).

**2026-10-19 update, later (M8B Lot 2 UI built, branch `feat/login-register`, HEAD `aa09a1e0`) [coordinator's brief,
relayed; commits read by the scribe in the worktree reflogs; nothing run].** This supersedes the "in progress,
uncommitted" sentence of the update above. U5-U13 are all committed and reviewed by reading (a logic and a security agent
each; no browser, no database run): U7/U8 (card menu, inline rename, duplicate, share sheet on the shared
`share/use-share-link.ts`, delete and hide dialogs), U9b, U11, U12, U13 (export, blob download), the live 429 countdown
for all account forms, login arrival `password-maybe-changed`. **The e-mail change is gated whole:**
`EMAIL_CHANGE_ENABLED = false` hides the UI **and** the E8/E9 routes answer an empty `404` (the earlier "only the UI"
wording was wrong). **New open owner questions O25-O27:** O25 (client load-error wording, RO and RU), O26 (export bound by
bytes against the 200-kitchen count; platform limit unknown), O27 (approve all RO and RU draft copy of Lot 2). O1-O24
keep their recorded states. **D12 was lifted by the owner for the tests round (2026-10-19):** tests are being added in
three lanes (persistence and domain; web server routes; web client, UI and i18n) with mutation proofs; **results to be
recorded** by the coordinator (plan [§13](milestones/M8B-account-screens-lot2-plan.md)). Detail: plan §12.7-§13; ADR 0172
Amendment G, addendum.

**2026-10-20 update (M8B Lot 2, owner rulings; wave H0, records only) [owner rulings relayed by the coordinator; nothing
built or run].** O1 is ruled: autosave only, no Save / Discard (A15 and A16A dropped; the A16B card survives on Step 1,
O28a). O19 is ruled: request-time notice plus a revert link of **24 hours** (O28c); the plan's §14 designs it as waves
S13-0 to U16, none built. O20-O27 are ruled; the backup export will carry `account_id` and `name` (O21). New copy is
pre-approved as drafted (O28b); Lot 1 Romanian copy is approved. **D12 stays lifted for all remaining Lot 2 waves** (QA
and review per tier). Grant 4b (runbook) still waits: it follows S13-0 to U16 reviewed, then the owner, then a separate
flag-flip commit. Detail: plan §9 *(later)* and §14; ADR 0172 Amendment H.

**2026-10-20 update, later (M8B Lot 2, waves S13-0 to U16 built and reviewed) [coordinator's brief, relayed; hashes
quoted from it; the scribe had no shell, saw no gate output and ran nothing].** This supersedes "none built" in the H0
update above and the "O1 blocks U15" wording. Built: H0 `0b3f5ed8`; U15c `1c1dbf0d`, `f80d5d76`; U15d `a573720f`,
`12d1b9ec`, `44f6fda7` (QA `e6b4f55b`); S13-0 `981d165c`; S13a `067c6f41`, `55cb3738`; S13b `6c38bd13`, `779b3b1e`; S13b
security fixes `38d9e780` (migration `0019`, an additive partial index); S13c `fa653ec4`, `6245ea89`; S13d `987992a8`,
`818f94ea`, `45de9d56`, `3d3ca2cd`; U16 `ed4787c7`, `6682af15`; O21 `e4c3fb5a`. All Romanian copy of Lot 1 and Lot 2 is
owner-approved (`883f9372`, `f38815ee`); later copy is pre-approved (O28b). Save / Discard is dropped; nothing pends on
O1. **Migrations `0016`-`0019` are unapplied anywhere. All new SQL has never run against Postgres.** **S13e
(enablement) is NOT done**, blocked on: the owner running grant 4b (preview first), a live or preview SQL check, the
visual pass for U15d and U16 (Step 1 at 390x844 and the back-guard Playwright specs are unverified), and the separate
flag-flip commit. Twelve dated residuals and departures: plan [§14.7.1](milestones/M8B-account-screens-lot2-plan.md);
ADR 0172 Amendment H, addendum.

**2026-10-20 update, final round (M8B Lot 2, older owner questions ruled) [owner answered directly; relayed by the
coordinator; records only, nothing run].** O2 (claim dialog: count, dates and names, as built), O3, O4 (client export
keeps profile and kitchens), O7 (hide revokes the share link), O9 (A16C deferred), O11 (**no `sent_at` backfill**; the
owner-run backfill is cancelled, the S5 replay residual has no repair, older requests are deletable and missed by the
operator "sent" filter), O12 ("Anulează" scoped exception to ADR 0086), O13 (by O27), O14 and O17 (counts take «de» from
twenty up, overriding the 2026-09-10 ruling) are ruled; O15 was not asked. O8 is ruled and its point 1 (a notice to the
owner of an address that already has an account) is source-verified at
`apps/web/src/lib/server/account/change-email.ts` (`sendAddressInUseNotice`: a verified holder gets
`email-change-address-in-use`, an unverified holder nothing). No owner question of Lot 2
is otherwise open. Detail: plan §9 *final round*; ADR 0172 Amendment H, addendum.

**2026-10-20 update (M8B Lot 3, staff area: planned, owner rulings recorded) [owner answered directly through
AskUserQuestion; relayed by the coordinator; records only, nothing built or run].** Plan:
[`M8B-account-screens-lot3-plan.md`](milestones/M8B-account-screens-lot3-plan.md), rulings in its §5.3. O-L3-1 to O-L3-7
are ruled: S3 shows profile contact, request reference and date, and the as-sent kitchen (ADR 0153 d1 unchanged); S6
Prețuri and S7 Traduceri deferred; narrow `INSERT (role)` grant for staff invitations, no `UPDATE (role)` (reverses the
ADR 0172 D7 position for role writes); the app may `UPDATE` only `status` and `sort_position` on presets; notes join the
client export; Lot 3 copy pre-approved as drafted. **Still blocked:** the S4 and S5 waves, until their decision records
and security reviews exist; the undrawn states (plan §10 item 6, §11); retention and erasure for notes, audit rows and
invitations (plan §10 item 8). No wave dispatched.

**2026-10-20 update, wave L3-W0 (records) [scribe; docs only; no shell, nothing run].** Written: ADR 0173 (staff area **Update (coordinator, ran): the two mockups were copied to docs/design/mockups/ and their sha256 matched the plan; the Lot 2 re-render check ran: identical DOM and PNG hashes old vs new at 1440x900 and 390x844.**
P-rows, **Proposed**, awaits coordinator acceptance and a security read) and ADR 0174 (owner rulings O-L3-1 to O-L3-7,
Accepted; S6 deferred naming ADR 0062, S7 naming ADR 0095 decision 2); the plan's scope list, §1/§3/§10/§12 wording
aligned to §5.3. **Not done:** the copy of `Lemnaria Cont Lot 3.dc.html` and the updated `ContBlocks2.dc.html` into
`docs/design/mockups/`, their sha256 check, and the Lot 2 re-render (no shell; `docs/design/README.md` says so). **Not
written, by instruction:** the staff-invitation record (O-L3-4) and the ADR 0112 amendment (O-L3-5).

**2026-10-21 (L3-S1 security-review follow-up, branch `feat/login-register`; docs only) [relayed from the reviewer and QA run 5781729b; the scribe ran nothing].** Runbook `0020`–`0022` section corrected (privilege-test arm red at the table-level assertion with `[]`, arm 2 also red, extra probes, store conditions); ADR 0173 records accepted residuals F1, F2, F5, F6 and open owner questions (retention; E-L3-1 bulk contacts at L3-S6; export of hidden notes at L3-S9), none answered; plan gains brief notes for L3-S3/S5/S8/U4.

**2026-10-21 (Lot 3 staff area, waves L3-A1 to L3-S5 and L3-U1 built; branch `feat/login-register`; docs only) [relayed from the coordinator; the scribe ran nothing].** Owner ruling "Audit each list view + hard page limit" recorded in ADR 0173 (closes the E-L3-1 audit question; `kitchens-listed` row plus a fail-closed per-account page limiter, both to build in L3-S6; domain `d76963d3` built). ADR 0172 D11's lead-to-account revisit trigger fired in L3-S4 (remedy unbuilt, accepted), with pointers in ADR 0153 and 0174. Runbook `0020`–`0022`: grant timing is now "before the first staff route (L3-S6) ships", plus a grants checklist; the owner must confirm `0008`/`0010`/`0012`/`0017` grants before L3-S6 deploys. Plan section 7.1 carries the built-state table and L3-S6 brief notes.

**2026-10-21 (Lot 3 staff list, wave L3-U2; branch `feat/login-register`) [relayed; docs only].** Interim deviation: frame S2F (session-expired sheet over the list) is not drawn; a `401` on the staff list does a full load to the login page, and L3-U4's `staff-session-sheet.tsx` replaces it (plan §7.2, L3-U4 note).

**2026-10-21 update (top bar: signed-out link, title give, popover clamp; branch `feat/login-register`) [developer's
measurements and owner rulings of 2026-10-20 relayed; commits `a05440ce`, `419b7a69`, `1e55d0d1`; the scribe ran nothing].**
Recorded as [ADR 0104 Amendment H](decisions/0104-the-mockups-are-the-chrome-specification-and-the-strips-own-row-is-withdrawn.md):
the top bar's order of gives is extended (A to E), the visitor's "Intră în cont" is icon-only on narrow widths (departs from
mockup A19A, dated note in `docs/design/README.md`), the title yields at 900 px, and the price popover is clamped to the viewport.

**2026-10-26 update (M10, manufacturer price dashboard: W0 records) [coordinator's brief, relayed; the scribe ran nothing,
had no shell and saw no gate output].** Branch `m10-price-dashboard` (pushed to origin up to `a6b23c18`, 2026-11-05; corrected 2026-11-10, first said "local, not pushed"); the plan
[`M10-price-dashboard.md`](milestones/done/M10-price-dashboard.md) is committed (`730458bd`, per the coordinator). The owner
instructed on 2026-10-26 that M10 be planned and implemented now, in parallel waves (relayed). Written in W0, **uncommitted
at the time of writing**: ADR [0176](decisions/0176-the-manufacturer-price-dashboard-is-milestone-m10-and-starts-now.md)
(timing; supersedes ADR 0062's "after M8"; satisfies ADR 0174 O-L3-2), ADR
[0177](decisions/0177-the-m10-pricing-seams-rounding-round-up-percentages-deepening-fixed-size-rows-linked-accessories-and-the-lift-mechanism.md)
(pricing seams) and ADR [0178](decisions/0178-the-m10-dashboard-storage-lifecycle-defaults-notice-seen-and-digest.md)
(storage and lifecycle; **Accepted, security-reviewed 2026-10-26, findings F1–F10 applied**), dated amendments to ADRs 0062, 0068, 0070, 0072, 0092, 0100,
0106, 0173, 0174 and 0175, and notes on backlog 54, 176 and 276-286. **Nothing is built; no code wave is dispatched until
W0 and X0 merge (MP-0).** Migrations `0023`-`0029` (renumbered 2026-10-27, ADR 0178 Amendment; first planned as `0025`-`0031`) are **unapplied anywhere**. **Open owner flags, blocking
nothing:** OQ-5a (is a lift door's third hinge from 500 mm or above it; built strict, `> 500`) and OQ-4a (the
coordinator's reading that creating an accessory linked to a cabinet type is in scope). Close-only questions: plan §6.2.
**No amount or percentage in the plan, mockup or briefs is approved.** ADR 0173 stays Proposed; its acceptance is owed.

**2026-11-08 (M10 R4b2) [relayed from the coordinator; reviewers' reports; the scribe ran nothing].** R4b2 was built and reviewed on branch `m10/r4b2` and is **merged** (`6aea980d`; corrected 2026-11-09, this line first said unmerged). Visual pass and e2e are not done. Detail: the *R4b2 built and reviewed* block in [`M10-price-dashboard.md`](milestones/done/M10-price-dashboard.md).

**2026-11-08 (M10 R4b3) [relayed from the coordinator; reviewers' reports; the scribe ran nothing].** R4b3 was built and reviewed on branch `m10/r4b3` and is **merged** (`9bb349ea`; corrected 2026-11-09, this line first said unmerged); R4c followed. The `CI=1` e2e specs and the visual pass are not done. Detail: the *R4b3 built and reviewed* block in [`M10-price-dashboard.md`](milestones/done/M10-price-dashboard.md).

**2026-11-09 (M10 R5b) [relayed from the coordinator; source-verified by the coordinator; the scribe ran nothing].** R5b is merged (`26606c74`): the price-notice GET and acknowledge routes. QA green; full `apps/web` vitest 1156 files / 28788 passed / 2 skipped; `tsc` and `eslint` clean; logic, clean-code and security reviews found no blocker. Next: Q3, Q4, Q5, then R4c, then the Z gate. Detail and the five residuals: the *R5b merged* block in [`M10-price-dashboard.md`](milestones/done/M10-price-dashboard.md).

**2026-11-09, later (M10 T4, Q3a, Q3c, Q4, Q3b) [relayed from the coordinator; source-verified by the coordinator with merged-tree gates (`tsc` and `eslint` exit 0, `apps/web` vitest all passed at each merge); the scribe ran nothing].** T4, Q3a, Q3c, Q4 and Q3b are merged locally, after the pushed tip `a6b23c18` (tip `90324563`; corrected 2026-11-10, first said "unpushed"). **Correction:** S2c was merged on 2026-11-05 (`64d98623`); any line listing it as unbuilt is stale. **Q3d is built (`c6211abd`, `m10/q3d`) and in QA, not merged.** Remaining order: Q3d QA, reviews and visual, then Q5, then R4c, then the Z gate; Q3d and Q5 merge together before any push. Open: T4's two Romanian leaves are drafted, not approved (OQ-11g); Q4's desktop placement (scene-footer card, not the C5AD rail) may be overruled by the owner; Q3b's availability-outage residual is an owner call; about 11 stray e2e designs to clean before the Z gate. Detail, figures and residuals: the *Q3 sub-waves T4, Q3a, Q3c, Q4, Q3b merged* block in [`M10-price-dashboard.md`](milestones/done/M10-price-dashboard.md).

**2026-11-09, latest (M10 Q3d, e2e rewrite, T5, Q5a, Q5c) [relayed from the coordinator; gates verified by the coordinator on the merged trees; the scribe ran nothing].** Merged locally, after the pushed tip `a6b23c18` (corrected 2026-11-10, first said "unpushed"): Q3d (replacement sheet; merge `a8e1a193`; replacement-sheet and global-settings-apply e2e specs 5 passed under `CI=1`), `m10/e2e-withdrawn`, T5 (`replacementSheet.changedColour`, drafted not approved), Q5a, Q5c (visual check owed). **Q5b is built (`fe992f4d`, `56c18187` on `m10/q5b`) and in QA, not merged.** Owed before the Z gate: Q5b and Q5c visual checks, the review control's disabled look, the waiting colour row's missing copy, owner decisions on the frame deviations, cleanup of about 25 stray e2e designs, and rewriting the M10 phase-table row below (stale since 2026-11-04). Remaining: Q5b QA/reviews/visual/merge, R4c1-R4c3, Z gate. **Proposed ruling awaiting owner confirmation:** ADR 0081 Amendment 2026-11-09 (the C4 sheet announces the colour reset after a forced replacement instead of confirming first). Detail: the *Q3d, e2e rewrite, T5, Q5a, Q5c merged* block in [`M10-price-dashboard.md`](milestones/done/M10-price-dashboard.md).

**2026-11-09, close (M10 Q5b, Q5d, R4c1 merged; R4c2 started) [relayed from the coordinator; gates verified by the coordinator on merged trees: `tsc` and `eslint` exit 0, `apps/web` vitest 1212 files / 30005 tests passed at the R4c1 merge; the scribe ran nothing].** Merged locally, after the pushed tip `a6b23c18` (corrected 2026-11-10, first said "unpushed"): Q5b, Q5d, R4c1. R4c2 (`m10/r4c2`) is started, not merged. Remaining: R4c2 QA, reviews (security) and merge; R4c3 (Delete on in the dashboard; Full + visual); then the Z gate, which needs owner go-ahead before touching the shared test DB. Ruling 4's text was falsified by Q5b and is corrected; the Q5-a "price shows once the save lands" acceptance is recorded as a departure (price shows after Apply, the rest waits for the save); ruling 14 is a real defect closed as unreachable for app-written books and **added to the Z gate** (every hardware class in the active book states the same rate fields, or the parser requires all five). Detail and residuals: the *Q5b, Q5d, R4c1 merged* block in [`M10-price-dashboard.md`](milestones/done/M10-price-dashboard.md).

**2026-11-09, after close (M10 R4c2 merged) [relayed from the coordinator; gates run by the coordinator on the merged tree under `rtk proxy`; reviewers' reports; the scribe ran nothing].** R4c2 is merged locally, after the pushed tip `a6b23c18` (merge `a9a35ce1`; corrected 2026-11-10, first said "unpushed"): deletion is accepted at the draft route. `tsc` and `eslint` exit 0; `apps/web` vitest 1219 files / 30189 tests passed; R-j ancestry (`dafc263b`, `a8e1a193`) exit 0. Logic review: no defects; clean-code: no blockers; security: no exploitable issue, one Low (no in-flight slot on the pre-check, only the 600/h draft bucket; refused deletions leave no audit row), accepted residual unless the owner wants a limiter. Nine residuals, including that R4c3 must handle a linked row the catalogue no longer prices and that the memo TTL (60 s) is provisional for the owner to retune. This supersedes "R4c2 started" above. Next: R4c3 (Delete on in the dashboard), then the Z gate, which needs the owner's go-ahead. Detail: the *R4c2 merged* block in [`M10-price-dashboard.md`](milestones/done/M10-price-dashboard.md).

**2026-11-10 (M10 R4c3 closed; Z gate in progress) [relayed from the coordinator, who ran the commands; the scribe ran nothing].** R4c3 (client Delete on) is merged locally and **closed** by owner instruction (`c9dd3536`; fixes `b7e86955`, `ce139f1c`), after the pushed tip `a6b23c18` (corrected 2026-11-10, first said "unpushed"); M10 stays open. Z gate: persistence live suite on staging green after `d0b122dd`; migrations 1-29 applied in production and staging. **`pnpm ci:local` exit 1, open:** `e2e-shard-budget` and `e2e` (8 mobile failures) fail, being fixed in a separate wave. Still open in Z: live S7/S2/S4 runs, C-grants check, S7 sabotages, demotion-write test, stray e2e designs, production grants SQL (owner's). Residuals, deviations and figures: the *R4c3 merged and CLOSED* block in [`M10-price-dashboard.md`](milestones/done/M10-price-dashboard.md).

**2026-11-10, owner rulings (M10) [owner, in chat, relayed by the coordinator; the scribe ran nothing].** Full list in the
*Owner rulings of 2026-11-10* block of [`M10-price-dashboard.md`](milestones/done/M10-price-dashboard.md). In short: the ADR 0081
amendment is rewritten and **its push block is lifted** (the C4 sheet only says the material and colours are unavailable; no C4C
line; [ADR 0081](decisions/0081-a-material-change-confirms-only-when-a-chosen-colour-would-be-lost.md), pointer in ADR 0178 A-16);
a push still needs a green `pnpm ci:local`. Frame deviations, memo TTL 60 s and no limiter are accepted. Staging may be cleared of
its stray designs. Production grants for `0023`-`0029`: owner-run, unverified. Preview steps deferred.
`ci:local`: a third full run was in progress; desktop e2e is now 8 shards.

**2026-11-10, C4 wave CLOSED [relayed from the coordinator, who ran the gates; reviewers' and verifier's reports; the scribe ran nothing].** Merged locally: C4a `ac81cdad` (ro/ru leaf `replacementSheet.materialAndColoursUnavailable`, Drafted under OQ-11i; Russian pill "Материал"), C4b `21eb9c7a` (reset line and `colourReverted` removed, note after the lead, D2 colour row without value), review round `097c9989`. Coordinator gates: `tsc` exit 0; vitest on price, i18n, settings plus `leaked-id.test.ts` exit 0 (340 files, 6532 tests). Logic review minor concerns, no logic bug; clean-code no blockers. Seven residuals (visual case of a cleared colour row not reproducible; settings sheet at 1440 unverified; e2e not sabotage-tested; a nearly vacuous QA DOM check; an undiagnosed Next 404 after a mint in about 8 of 14 hand-started runs; 900x500 pill and tier-pick state not run; ro/ru text awaits owner approval). Detail: the *C4 wave merged and CLOSED* block in [`M10-price-dashboard.md`](milestones/done/M10-price-dashboard.md).

**Push state and Z gate, 2026-11-10, latest [coordinator, relayed; detail and tiers: the *Z gate close-out* block in [`M10-price-dashboard.md`](milestones/done/M10-price-dashboard.md)].** The owner pushed: after `git fetch`, local HEAD and `origin/m10-price-dashboard` are both `99857d26` (0 commits either side). This supersedes every "pushed up to `a6b23c18`", "local only", "unpushed" and "145 commits" line above. PR 16 on DumitruSirbu/lemn-conf-v2 is the PR; its state is unverified (`gh` 401). The push came **before the final `pnpm ci:local` on this tree finished; that run was in progress, result unknown** (the earlier third run, before the C4 commits, passed all 10 gates: 1423 e2e, 30311 unit tests). Z1: live S2 221, S4 145, S7 131 passed on staging (QA report, not re-run); S7 sabotages all red; the demotion-write test was never skipped. The 183 staging designs are deleted (0 left). `0023`-`0029` grants were run by the owner on production (coordinator-compared with the runbook), preview and staging (owner's word). **Not run:** the live application-role-privileges test against staging (it ran on an unconfirmed database, possibly preview). Moot until a book is active: the stored-version parse check and ruling 14's rate-uniformity check (production has 0 `price_book_versions` rows). R4c3 residuals closed in `99857d26` (340 files, 6526 tests, exit 0); still open: `candidate-refused` does not re-read the draft, duplicated `deskDeleting` test helpers. **State not stated in the docs:** S6, T2, K4, Q1c (last entry 2026-10-28 says QA, not merged; probably stale), Z2 (release notes and test audit; waits on Z1).

**2026-11-11 (M10 Z1 visual pass and Z2 test audit done; M10 NOT archived) [relayed from the coordinator; the reports and commit subjects read by the scribe; the scribe ran nothing and had no shell]. This supersedes the "Z2 waits on Z1" and "state not stated: Z2" sentences above.** Detail and evidence: the *Z1 visual pass and Z2 close, 2026-11-11* block in [`M10-price-dashboard.md`](milestones/done/M10-price-dashboard.md).
- **Z1:** [`milestones/m10-z1-visual-pass-report.md`](milestones/m10-z1-visual-pass-report.md): 75 frames, 61 reproduced, 10 partial, 4 not [counts relayed]; no functional defect on a dashboard surface; frame deviations were accepted by the owner earlier. The React #418 it saw is a harness artifact, **not a customer bug and not an M10 regression** ([`milestones/m10-hydration-418-diagnosis.md`](milestones/m10-hydration-418-diagnosis.md)): do not chase it.
- **Z2:** [`test-audits/m10-close-audit.md`](test-audits/m10-close-audit.md): 3 cannot-fail, 1 near-duplicate, 4 obsolete, all fixed and proven by mutation in `77fadd67`. Release notes are `044a11f1`. Audit limits stand (persistence, e2e and three-adapter files not run; `d61bfd6d..0910dc06` unaudited).
- **Timeouts:** `a739d4d9` (domain sweeps) and `d3cb086b` (three-adapter) size the slow tests' timeouts; `e073ed9b` recorded the Z gate close-out.
- **Backlog 291-299** record the deferred items.
- **Push state:** commits up to `d3cb086b` are on origin; `77fadd67` and the Z-close docs are local. The push gate (`pnpm ci:local`) failed once on machine load (stale processes) and the owner pushed manually. **The re-run of the gate for the final tip is pending; no result is recorded.**
- **Why not archived:** Z1's criterion "`pnpm ci:local` on a clean tree, quoted" has no run for the final tip. Owner items OQ-41 to OQ-44, OQ-11g, OQ-11h and OQ-11i do not block (defaults stand).

**2026-11-11, later (M10 S6, K4, K4b, S6b built; HEAD `79036b28`) [coordinator's reports, verified by the coordinator against code and tests; the scribe ran nothing].** **This corrects the "state not stated: S6, T2, K4, Q1c" lines above:** S6 and K4 were not built before today and are now (S6 `d7814c32`; K4, K4b and S6b `79036b28`); T2 is merged (`e94a6cb3`); Q1c is merged (`e69798a1`, `263f76a7`, `7633a53d`). K4 is the staff-change digest cron (`0 5 * * *`), K4b the kitchens nav badge, S6 the persistence row source and S6b the nightly price-dashboard export (`45 3 * * *`, `backups/price-dashboard/`). Backlog 290 is resolved by K4; backlog 300-305 recorded; a restore stub is in `runbooks/design-db-restore.md`. **New owner items:** OQ-11j (new nav and digest copy, drafted), the digest recipient (K4 sends to the shop inbox, the plan says `contact.read` accounts; backlog 302), and **the Vercel plan's cron limit (`vercel.json` now holds 5 crons; confirm it)**. Detail and figures: the *S6, K4, K4b and S6b built* block in [`M10-price-dashboard.md`](milestones/done/M10-price-dashboard.md). **Not run on `79036b28`: `pnpm check` and `pnpm ci:local`. Quoting them is the sole remaining archive criterion**; M10 is NOT archived.

**2026-11-11, close (M10 CLOSED and archived; branch `m10-price-dashboard`, tip `1857809d`) [coordinator's RUN results, relayed; the scribe ran nothing and had no shell]. This supersedes every "NOT archived", "re-run pending" and "sole remaining criterion" line above.**
- **Gates, run by the coordinator:** (a) `pnpm check` on the `8ae2963e`-era tree (the later `1857809d` touches only test files): exit 0; domain suite 467 files / 13,704 tests; whole run 1,238 files / 30,628 tests (format, boundary, lint, typecheck, test). (b) `pnpm ci:local` via the pre-push hook on `1857809d`: `[gate] format PASS, lint PASS, typecheck PASS, test PASS, e2e-shard-budget PASS, e2e PASS, build PASS, boundary PASS, lockfile PASS, sca PASS`, `LOCAL CI PASSED`, push exit 0; e2e 1424 passed, 1 flaky (`qa-8d-review-scene.adversarial.e2e.spec.ts:202`, known flake, backlog 195), 18.1 min.
- **Push state:** after `git fetch`, local HEAD, `origin/m10-price-dashboard` and `1857809d3044eacc520ebe7188527215eaae8d96` are the same.
- **History:** the earlier pre-push gates failed twice: machine load from stale processes; then three e2e staff-nav tests broken by K4b's badge, fixed in `1857809d` (nav assertions accept the badge and pin its spoken name; two positive badge e2e tests).
- **Done:** Z1 visual pass, Z2 audit (fixes `77fadd67`), S6, K4, K4b, S6b built and gated. Plan archived at `milestones/done/M10-price-dashboard.md`; close block inside it; release notes gained section 6 (crons digest 05:00 UTC and backup 03:45 UTC, no new env var, no new migration or grant, Blob prefix `backups/price-dashboard/`).
- **Owner items, defaults stand, none block:** OQ-41, OQ-42, OQ-43, OQ-44, OQ-11g, OQ-11h, OQ-11i, OQ-11j, the digest recipient deviation (backlog 302), the Vercel plan cron limit (5 crons).
- **Known limits:** the privileges test was not run against staging or preview with a proven `DATABASE_URL` role; production has 0 `price_book_versions` rows, so the parse checks had nothing to check; the e2e one-flake-per-run pattern (backlog 293); backlog 295-305 open.

**2026-11-11, owner rulings after the M10 close [owner-ruled, in chat, relayed by the coordinator; the scribe ran nothing and had no shell]. This resolves the "Owner items, defaults stand" bullet above.**
- **Vercel cron limit: approved.** `vercel.json`'s 5 crons stand (owner: "in the end I will migrate from Vercel, but now I approve"). The eventual hosting migration is backlog 306.
- **Digest recipient (backlog 302): moved to the backlog.** No decision; it stays an open backlog item and is no longer an owner item to confirm. K4 still sends to the shop inbox.
- **Translations accepted:** OQ-11g, OQ-11h, OQ-11i and OQ-11j are **approved as drafted** (RO and RU). The Russian stays an agent draft under ADR 0095 decision 2 (no repo record says otherwise). The copy lock still carries these leaves as "Drafted, not approved"; flipping those comments is an **owed code change** (see the coordinator's report; not done, markdown only).
- **OQ-41, OQ-42, OQ-43, OQ-44: defaults confirmed** (generic line for a vanished class; calm C1 banner when only accessories were removed; pill leaves the hardware entry out while a hardware row is owed; the draft's deletion stays on restore, ruling 12). OQ-44 triggered the owed pointer, now written as the 2026-11-11 amendment at the end of [ADR 0178](decisions/0178-the-m10-dashboard-storage-lifecycle-defaults-notice-seen-and-digest.md).
- Evidence tier: owner-ruled (relayed); the copy-lock state is doc-quoted from `apps/web/tests/support/approved-romanian-messages.ts` (comments at lines 404, 465, 472, 2585).

**Open M10 items (M10 is closed; none is an owner item now):**
0. ~~Run `pnpm check` and `pnpm ci:local` on the final tip~~ done, quoted above. ~~Owner: OQ-11j, the digest recipient, the Vercel cron limit~~ ruled 2026-11-11 (above).
1. ~~Q5b rework~~ and ~~Russian pill~~ done by the C4 wave (above). Whether `replacementSheet.changedColour` (T5, OQ-11h) is dead copy stays for the architect; its text is owner-approved.
2. ~~Owner approval of the new ro text and the ru leaf (OQ-11i)~~ approved as drafted 2026-11-11.
3. ~~Delete the stray designs on staging~~ done 2026-11-10 (183 deleted, 0 left).
4. ~~OQ-41, OQ-42, OQ-43, OQ-44, OQ-11g, OQ-11h~~ defaults confirmed 2026-11-11; the ADR 0178 A-15 pointer is written.
5. Owed code change: flip the copy-lock "Drafted, not approved" comments for the OQ-11g/h/i/j leaves (coordinator to hand to a developer).
6. Backlog 302 (digest recipient) and 306 (hosting migration, crons re-homed) stay open in the backlog.

**2026-11-13 (M11, owner feedback of 2026-11-07: W0 and W1 committed; branch `fix/owner-feedback-2026-11-07`, cut from `main` `12266a02`) [relayed from the coordinator, who ran the commands; the scribe ran nothing].** Plan: [`M11-owner-feedback-2026-11-07.md`](milestones/M11-owner-feedback-2026-11-07.md); owner rulings: the two *Owner rulings, 2026-11-13* sections of [`archive/OWNER_FEEDBACK-2026-11-07.md`](archive/OWNER_FEEDBACK-2026-11-07.md).
- **W0 (docs) `dfc9db48`:** rulings, M11 plan, ADRs 0179-0181 (**Proposed**), the staff cabinet-list design brief, backlog 308.
- **W1 `05d1dc74` (waves W1a and W1b):** the profile icon on the My-kitchens header; the share-sheet acts in one row.
- **W1 QA:** the first run was red (Create and Retry were still bare buttons); fixed, now green.
- **W1 reviews:** clean-code, no blockers, its should-fixes applied (import cycle broken via `account/account-paths.ts`, a stale comment, a source-scan test removed). Visual pass at 390x844 and 1440x900, ro and ru: pass, with one accepted deviation: at 390 px the ru paired buttons wrap to two lines and are 61 px tall, not 48. The overlap between the developer's and QA's tests is deferred to the milestone test audit.
- **Coordinator's gates on the final W1 tree:** `tsc` exit 0; eslint on `src/account` and `tests/account` exit 0; vitest `tests/account tests/share tests/staff` 119 files, 4446 tests passed, exit 0. The developer reports the full `apps/web` vitest at 1243 files, 30707 passed, exit 0 (developer's report, not re-run by the coordinator). **`pnpm ci:local` was NOT run; nothing is pushed.**
- **Next:** a security read of ADRs 0179-0181, then W2 (contact) and W3 (staff open-in-3D), then W4 (thumbnails). W1c (card line alignment) is optional. W5 is the Claude Design round trip, owner-held.

**2026-11-13, later (M11: W2a and W3a committed, plus the ADR acceptance) [relayed from the coordinator, who ran the commands; the scribe ran nothing].**
- **`c3f504c9` (docs):** ADRs 0179-0181 are **Accepted** after the security read and the owner's third-round rulings ([`archive/OWNER_FEEDBACK-2026-11-07.md`](archive/OWNER_FEEDBACK-2026-11-07.md)). It also adds ADR 0153 Amendment A. This supersedes "Proposed, owe a security read" in the entry above and in the phase table.
- **W2a `99f641e7`:** a confirmed client's stored contact request fills the empty fields of their profile.
  - QA found one low defect: the catch could throw on an exotic thrown value. Fixed.
  - Logic, clean-code and security reviews: no blockers; security found nothing exploitable. The coordinator fixed the privacy notice draft.
  - **Launch-gate item (security M1):** the fill can undo the phone's consent basis, and the basis for the fill itself is a placeholder. The owner or a lawyer must settle both.
  - **W2a must not reach users without W2b (security L3).**
- **W3a `0a30f012`:** a staff endpoint, `GET /api/staff/kitchens/{id}/3d`, audited as `kitchen-viewed-3d`.
  - QA green; 28 mutations were run and every one was caught.
  - Logic, clean-code and security reviews: no blockers, two informational Lows.
  - Review fixes applied: a `shown-design` module, one shared version vocabulary, and an audit-page copy line. The ro/ru drafts are pre-approved per ruling Q3.
- **Coordinator's gates on the final tree before these commits:** `tsc` exit 0 in domain, persistence and web. `apps/web` vitest: 1251 files, 30937 tests passed, exit 0. Domain vitest: 470 files, 13762 tests passed, exit 0. The full live persistence suite ran earlier in the wave (212 files, 7974 passed) and started before W2a's last edits; the W2a persistence files were later re-run green by the developer. **`pnpm ci:local` was NOT run; nothing is pushed.**
- **Not verified:** the grants `0012`/`0017` as the application role on preview and production (owner R3).
- **Next:** W2b (prefill, plus the form line naming the account; reset the request id when the session changes) and W3b (staff 3D page, proxy fifth-segment rule, link) are being implemented now. Then W4a-c (thumbnails). W1c optional. W5 owner-held. Deferred to the milestone test audit: the developer/QA test overlap in W1 and W3a.

**2026-11-13, latest (M11: W2b and W3b committed) [coordinator; gates run by the coordinator on the final tree].** W2b
`ea4b2a96`: the contact form prefills from a confirmed client's profile, plus the owner's e-mail check (ADR 0179
Amendment A). The form sends the e-mail its line showed, and the W2a server fill runs only when that e-mail matches the
session. This closes the cross-account paths. W3b `ceacdaed`: the staff 3D page and the "Deschide în 3D" link.
- **QA:** red twice on W2b (5 defects, then the reviews' B1/S1), once on W3b (a language link). All fixed.
- **Reviews:** the logic, clean-code and security reviews found no open blocker. The security re-read of the e-mail
  check found M1/L1/L2, ruled in plan §14. Backlog 309 (no COOP on staff pages) was recorded.
- **Visual pass:** W2b and W3b passed by hand at 390 and 1440, ro/ru.
- **e2e:** the W3b e2e spec passed 5/5 on a production build, twice (developer's run).
- **Coordinator's gates** on the final tree, before the commits: the domain build, and `tsc` for domain, persistence
  and web, all exit 0. Web eslint exit 0. `apps/web` vitest 1270 files / 31578 tests passed, exit 0. Domain vitest
  470 / 13770 passed, exit 0.
- **Not done:** `pnpm ci:local` not run; nothing pushed. Not run in a browser: the W2b Playwright legs, a real
  back-forward restore, the failure screen.
- **Next:** W4a–c (thumbnails), W1c optional, W5 owner-held (the Claude Design round trip), then the milestone close
  (the test audit including the deferred test overlap, `ci:local`, push, PR).

**2026-11-14 (M11: W4a implemented, review round done) [relayed from the coordinator; the scribe ran nothing].** W4a
(`design_thumbnails`, migration `0030`, the store, the image check; ADR 0181) is implemented, QA green, review round done
with fixes in progress. **Not committed.** Round recorded in plan §15; backlog 310 and 311.
- **PUSH HOLD: discharged 2026-11-14.** It said not to push or merge a branch containing W4a until migration `0030` and
  its `DELETE` grant were applied, because without them every client kitchen delete fails. Both are now applied on
  preview (`lemn-conf-v2-preview`) and production (`lemn-conf-v2`), and the privilege test as `app_designs` passed on
  each (55 passed, 0 skipped) [coordinator-run at the owner's instruction; relayed, the scribe ran nothing]. Record:
  [`applying-a-table-migration-and-its-application-role-grant.md`](runbooks/applying-a-table-migration-and-its-application-role-grant.md),
  the `0030` section, "Recorded result, 2026-11-14".

**2026-11-14 (M11: W4a review fixes landed; about to be committed) [relayed from the coordinator; the scribe ran
nothing].** The review fixes are in: the fake store's hidden set is replaced by an injected `hideThumbnailOf`, and the
store calls `checkDesignThumbnail`. Reported: 265 tests green across 11 files [relayed, not re-run by the scribe]. W4a is
about to be committed; it is not committed as of this entry.

**2026-11-14 (M13, staff "Presete" screen: planned) [architect; nothing built; only `cmp`, `shasum`, `diff` and `git`
were run].** Section 1's branch lines above are stale: M11 merged to `main` as PR #17 (`c48992e8`) [source-verified:
`git log`]. Plan: [`M13-staff-presets-screen.md`](milestones/M13-staff-presets-screen.md). Design: the owner's v4 export,
copied to `docs/design/mockups/Presete administrare.dc.html`; `ContBlocks2.dc.html` was replaced by v4's copy (the
Lot 2/Lot 3 re-render check is owed, W0). ADR 0186 (**Proposed**) records owner ruling O-L3-5 (the app may `UPDATE`
only `status` and `sort_position`; Step 1 follows the administrator's order). Owner questions O-1 to O-6 are open; O-1
(how "Editează în 3D" saves: v4's edit frames need more than O-L3-5 allows) and O-2 (phones) block the edit waves only.
**2026-11-15 update [owner rulings relayed by the coordinator; architect; nothing run].** O-1 to O-6 are ruled. In short:
- presets are edited in place, in the standard editor on every width ("Actualizează presetul"), never changing the room;
- the copy is approved as drafted, the 60 s cache is accepted, and a new preset lands last;
- staff are not rate-limited: ADR 0187 (Proposed) amends ADRs 0147, 0155, 0156, 0167 and 0172 D7.

O-7 to O-10 were ruled the same day (second set): the two staff kitchens-list limits stay, the sign-in protections stay,
the standard editor on desktop hides the price and "Cere oferta" while updating, and a preset's room never changes. **No
owner question was open then.** W0 still owes the numbering re-check, the ContBlocks2 re-render check and the security read of
ADRs 0186–0187.

**2026-11-15, later (M13: plan reviews applied; owner's third set; ADRs Accepted) [architect; nothing run but `grep`,
`sed`, `cmp`, `shasum`, `git`].** This supersedes "ADR 0187 (Proposed)" and "No owner question is open" above.
- **ADRs 0186 and 0187 are Accepted.** The owner accepted them in chat on 2026-11-15, conditional on the security-read
  fixes. This revision applies the fixes; a security re-check is W0.
- **Third-set rulings (relayed):**
  - four caps are kept for staff: preset creation, audit page, item usage, contact form;
  - six staff-only buckets are removed;
  - the new staff preset routes get per-account limits;
  - presets can be deleted, and "disable" means hide;
  - an optional final wave makes a preset from a customer's kitchen.
- **The working copy is now made on the server**, with a recorded design→preset binding (security finding S6).
- **No owner question is open:** O-11 ruled 2026-11-15, hard delete; W6 re-planned 2026-11-16.
- **Waves:** 32 code waves plus W0 and W9, run two at a time in 18 slots (plan §7.12).
- **W0 then still owed:** the numbering re-check, the ContBlocks2 re-render and the security re-check. **All three are done
  the same day (next entry).**

**2026-11-15, latest (M13: security re-check; W0 checks done) [coordinator ran the checks; architect applied F1–F10; nothing
built].**
- **Security re-check:** the conditional acceptance of ADRs 0186 and 0187 holds. Findings F1–F10 are applied to the plan
  and both ADRs (plan §12). Notably, `0031` is rewritten so the unattended migration screen accepts it (F1), and every
  preset write is gated on the live session with an aborting count check (F2).
- **Numbering:** checked by the coordinator on `origin/main`, every remote branch and `fix/owner-feedback-2026-11-14`
  (`b77142ee`, M12 committed with ADRs 0182–0185). No M13+, ADR 0186+ or migration 0031+ exists.
- **Re-render:** recorded in `docs/design/README.md`.
- **W1a and W7a are dispatchable.** O-11 ruled 2026-11-15 (hard delete).

**2026-11-15 (M12, owner feedback of 2026-11-14: waves W0-W6f committed; branch `fix/owner-feedback-2026-11-14`, cut from
`origin/main` `c48992e8`; HEAD `b48d4684`) [commit list and per-wave gate outcomes relayed by the coordinator ("each wave:
QA, review, verify; hooks passed on each"); the scribe had no shell, ran nothing and re-read no gate output; the M12 plan
carries the criteria].** Plan: [`M12-owner-feedback-2026-11-14.md`](milestones/M12-owner-feedback-2026-11-14.md); owner text:
[`OWNER_FEEDBACK.md`](OWNER_FEEDBACK.md), *Round 2026-11-14*. M11 had merged as PR #17 (`c48992e8` is the base, per the plan header).
- **Shipped, per item (commit hashes as relayed):**
  - Items 1, 2 (corner cabinets take the kitchen's handle and have their own selector; ADR 0182): W1 `359812ba`.
  - Item 3 (a cabinet over the freestanding fridge, 700 mm deep; ADR 0183 and Amendment A): W2 `1b13a4e1` (generation places it),
    W3a `bd238d46` (700 mm depth at every setting), W3b `563e4351` (seeded `p24` and its 3D build at 700).
  - Items 4, 6 (staff entry "Panoul de administrare" last in the account menu; status-filter hint): W4 `4e0e49e6`.
  - Item 5 (availability as a stated status plus "Dezactivează"/"Activează"; ADR 0184): W5 `b0f6c63a`.
  - Item 7 (staff kitchen page; ADR 0185): W6a `b77142ee` (read-only link card; `LM-` reference removed), W6b `7e7d85ae`
    (price card shows the sent vs current difference), W6c `483f5356` (every cabinet in an accordion), W6d `c1083ef3` with fix
    `390c3a6b` (stored sent amounts and the profile address on the detail wire; the fix repaired two price guards W6d left
    red), W6e `5a4bf11f` (the kitchen's settings head the cabinet list), W6f `b48d4684` (profile contact with "Sună" and "Scrie").
  - W0 (docs: plan, ADRs 0182-0185 Accepted, v3 mockups): `348a157f`.
- **Rulings recorded:**
  - Owner, 2026-11-14 (plan §9): every default stands except **Q7-3**, overturned: the contact block is built from the account
    profile (no request personal column; ADR 0153 d1 kept) with "Sună"/"Scrie" (ADR 0185 d7; W6d, W6f). Q3-2: no surcharge for a
    700 mm cabinet in a 600 mm kitchen. Q7-1: the `LM-` reference is removed.
  - Coordinator, 2026-11-15 (owner told the same day): the cabinet over the fridge is placed wherever `insertBody` succeeds (from a
    2501 mm ceiling, shortened at 2501-2599; refused 2151-2500; no opening at 2150 or below). This **supersedes the owner's Q3-1
    default** on a corrected measurement (ADR 0183 Amendment A; plan §4 and §9 carry the correction).
  - Coordinator, W6e: the cabinet list, request card and the rest follow **one DOM and reading order at every width**, a deliberate
    departure from the mockup's phone order for WCAG 2.4.3; the starting price is drawn for a draft only.
  - W6f's phone link: a `tel:` allowlist, after the security review (the plan's W6f-1 criterion).
  - W5's departure from frame D4B (a status and a button, not a track switch) is ADR 0184 itself.
- **Not done / result not yet known (do not read these as passed):**
  - **The M12 test audit is in progress; its result is not known.** The report will be in `test-audits/`.
  - **`pnpm ci:local` is running; its result is not known.**
  - Not pushed. No PR yet. The milestone is **not closed** and the plan is **not archived**.
  - The e2e specs edited in this milestone were **not run** (coordinator's relay).
  - Owner items and backlog: section 3 below; backlog 312-319 (`backlog/open.md`).

**2026-11-30 (M14, translations management: built and gated; IN REVIEW, pending merge to main; branch
`claude/m14-translations`, tip `d5030531`) [relayed from the coordinator's C6 brief; the scribe ran nothing, read no
source and quotes no test count].** Plan: [`M14-translations-management.md`](milestones/M14-translations-management.md);
ADR [0188](decisions/0188-translations-are-edited-for-every-language-in-the-administration-panel-and-go-live-on-publish-as-an-overlay-over-the-deployed-files.md)
is **Accepted**, with a *Final state* section. Waves W1–W6, the C1 adversarial QA pass and the C3 fixes are committed.
- **What was run (as relayed):**
  - the full web, domain and persistence suites;
  - the overrides-on e2e on the test database;
  - the e2e W1 reader specs, in the "W1-reader" run, by QA (not by the coordinator);
  - on **preview and production**: migrations `0034` and `0035` and 4 grants applied, and a passing privilege proof as
    `app_designs` on both. The test database holds them too (runbook note:
    [`pulling-published-translations-into-the-files.md`](runbooks/pulling-published-translations-into-the-files.md)).
- **What was NOT done:**
  - the **A2-7 restore drill**;
  - the **visual pass at 1440x900**;
  - the e-mail preview as a sandboxed `iframe` (it is React text instead);
  - splitting the large React components (deferred, no owner or wave yet).
- **Test audit:** `docs/test-audits/` holds no M14 report as of this entry (it lists `m13-close-audit.md`, `M12-2026-11-15.md`
  and older). **Audit done** ([report](test-audits/2026-11-30-m14-translations.md)): two "cannot fail" tests and one coverage gap in the draft route were found by mutation and fixed in tests (`28206ddf`, each mutant re-proved red). Deferred: the prerender-guard test skips without a build; the unaudited M11/M12 range stays accepted.
- **Deviations and residuals** (F3: the audit cross-check can be forged by a holder of the leaked application credential;
  nit 4: `/ru` shows authored Romanian for a created row without Russian text; `price-stores.ts` shares the `globalThis`
  pattern D1 avoids, an unverified hazard): ADR 0188, *Final state*.
- **Process:** M14 ran under the owner's speed ruling (linear waves, one closing batch); pointer in `WORKFLOW.md`.
- **Convention changed:** the copy lock is gone from `engineering-conventions.md`; tests read expected text by key from the
  catalogue (rule 5 there rewritten).
- **Not archived:** the plan stays in `milestones/` until merged. `pnpm ci:local` and a push are not recorded here.

**2026-12-07 (M16, selection corner marks, tops over tall columns, width label: BUILT AND GATED on the branch; TEST AUDIT
CLOSED (6 cannot-fail rows fixed in `ef9be244`; `pnpm check` exit 0, run by the coordinator); NOT PUSHED; NOT ARCHIVED; branch `m16-selection-restyle-and-tall-tops`) [relayed from the coordinator's brief;
the scribe had no shell, ran nothing and quotes no gate figure].** Plan:
[`M16-selection-restyle-and-tops-over-tall-columns.md`](milestones/M16-selection-restyle-and-tops-over-tall-columns.md)
(its §13 is the close-out record); ADRs [0193](decisions/0193-generation-hangs-a-top-cabinet-over-every-tall-column-up-to-the-2600-line-and-the-u-back-wall-keeps-its-exception.md)
and [0194](decisions/0194-the-selected-cabinet-is-shown-by-four-amber-corner-marks-outside-it-and-its-width-stands-under-it.md)
are **Accepted**.
- **Committed, per the coordinator's `git log --oneline main..HEAD`** (hashes relayed; `25f4d8a7`, `626b4a00`, `5551b874`
  and `9f58e19f` also seen in the session's git snapshot): W0 `964a8e64`; W1 `f9ba14ef` and review `edfef251`; W2
  `b8d39f44` and `df9707c9`; the position-outline fix `ea808441`; W1b `626b4a00` (census prerequisite) and `25f4d8a7`; W3
  `5551b874`; W4 `9f58e19f`. Owner-ruling commits `b2cfc023`, `35a49935`, `bd7eb575`.
- **What shipped:** generation hangs a 400 mm top over every tower, pantry and fridge housing from a 2600 mm ceiling (the
  large U's back wall keeps its exception, and the guard now covers the fridge too); adapted presets get the same tops,
  never mentioned on any card (an owner exception to ADR 0109 A3 item 3); a selected body shows four amber `#d97706`
  corner marks outside it and nothing on it; a selected empty space shows amber dashes; the selected width stands under it
  as a pill on a dimension line, on both shells.
- **Owner ruling (plan §12 item 13), 2026-12-07:** where the room card, or the phone's sheet, would cover the width
  pill, it stays **hidden** (as built). Recorded in ADR 0194.
- **Not done:** the **test audit** (ADR 0152; a separate auditor writes the report in `test-audits/`); a push (the user
  pushes); the plan's archive. **The plan stays in `milestones/` on purpose:** a "cannot fail" audit finding keeps the
  milestone open (`WORKFLOW.md` step 7), so it is archived only after the audit and the merge.
- **Order of merging:** M15's pull request (PR #23, relayed) should merge **before** M16, because M16's branch is cut from
  M15's tip. M15's §14 items 4 and 6 are still with the owner (section 3).
- **Backlog:** 324 closed (a test-fidelity problem, repaired in W2); 271 partly closed; 332 (`room-card.desktop` measures
  the canvas before it is laid out) recorded from M16's full e2e run and **open**.
- **Documentation:** dated notes on ADR 0110, 0167, 0183, 0109, 0107 and 0091 and a `SUPERSESSIONS.md` entry;
  DEVELOPMENT-SPEC §11 rows 44 to 49.

## 2. Phase table

Read column: **No** = do not open. A row marked **UNCLEAR** would be a contradiction inside the history, left
for the owner to rule, not guessed; none is open now.

| Phase | Status | Why (one line) | Read? | Evidence |
| --- | --- | --- | --- | --- |
| M0 Foundations | Done 2026-08-24 | Closed, partly superseded | No (`milestones/done/`) | doc-quoted H:581 |
| M1 Scene port | Done 2026-08-25 | Closed | No | doc-quoted H:582 |
| M2 Void engine | Done 2026-08-25 | Closed | No | doc-quoted H:583 |
| M3 Mutations | Done 2026-08-26 | Closed | No | doc-quoted H:584 |
| M4 Editor surface | Done 2026-08-26 | One criterion unmet by design (ADR 0024) | No | doc-quoted H:585 |
| M5 Width editing | Done (owner ruling 2026-10-18) | 5A-5D2c, 5F-5H shipped; the history still recorded wave 5E as owed, the ruling closes the phase | No (`milestones/done/`: `M5-width.md`, `M5-frozen-map.md`) | owner ruling 2026-10-18 (coordinator-relayed); H:586, 1045, 3292 |
| M5B Manual UX remediation | Done 2026-09-02 | All eleven waves shipped | No (`milestones/done/`) | doc-quoted H:618, 658 |
| M6 Price bar and global settings | Done (owner ruling 2026-10-18) | The history still listed 6T, 6T2, 6W, 6V, 6X as open (H:587-588); the ruling closes the phase | No (`milestones/done/`) | owner ruling 2026-10-18 (coordinator-relayed); H:587-588, 3344-3345 |
| M6B Internationalization | Done (owner ruling 2026-10-18) | All waves shipped; Gate O2 closed 2026-09-11 | No (`milestones/done/`) | owner ruling 2026-10-18 (coordinator-relayed); H:589 |
| M7 Room and presets | Done 2026-09-29 | ADR 0131, ADR 0104 Amendment B | No (`milestones/done/`) | doc-quoted H:74, 590 |
| M7B U-shaped rooms | Done (owner ruling 2026-10-18) | Waves U0-U7 per the history; the ruling closes the phase | No (`milestones/done/`) | owner ruling 2026-10-18 (coordinator-relayed); H:612 |
| M7C M7 feedback fixes | Done (owner ruling 2026-10-18) | Merged as PR #10; the history showed close-out criteria CE and C6 unreconciled (H:1382, 1393); the ruling closes the phase | No (`milestones/done/`) | owner ruling 2026-10-18 (coordinator-relayed); H:613, 1382, 1393 |
| M8 Review, contact, success | In progress, not done | Open list in section 3 | Yes, [`M8-review-contact-success.md`](milestones/M8-review-contact-success.md) | doc-quoted H:614, 1215 |
| 8M2, 8J2 (file `8N-`), 8Q2, 8V | Done, archived | M8 sub-waves | No (`milestones/done/`) | doc-quoted H:1210-1213; files in `milestones/done/` |
| 8U Merge adjacent empty spaces | Built and reviewed; plan not archived; S5 not built | Close note lists code comments to repoint before archiving | Only for S5 / the repoint list, [`8U-...md`](milestones/8U-merge-adjacent-empty-spaces.md) | doc-quoted H:1212, 1219 |
| M8B Accounts: login and register (Lot 1 backend, waves L1-L13a) | Built, unexercised (no tests this round, ADR 0172 D12); ADR 0172 accepted by the owner 2026-10-18 | Branch `feat/login-register`, local, not pushed. `main` (M8C's `0011`, M8D) is merged into it; the accounts ADR was renumbered 0169 -> 0172 at that merge because `main` holds a different 0169 (migration commands), 0170 and 0171. Migrations `0012`-`0015` are **unapplied** and need `0011` applied first (owner step; order and grants in ADR 0172 *Remaining before production*); screens L13b-L14b wait for Claude Design | When started, [`M8B-login-register-plan.md`](milestones/M8B-login-register-plan.md) | doc-quoted (the branch's pre-merge STATUS, 2026-10-18; coordinator-relayed counts not re-run) |
| M8B Account screens Lot 2 (client dashboard A9-A20) | **Update 2026-10-19 (later): S1-S10 and U5-U13 built and committed (HEAD `aa09a1e0`), reviewed by reading only, unrun; e-mail change gated whole by `EMAIL_CHANGE_ENABLED = false`; D12 lifted for the tests round, three lanes, results to be recorded; open questions O19-O27 (section 1); ADR 0172 Amendment G and addendum.** *Earlier 2026-10-19 text: S1-S10, U5, U6, U10, U12 built, U7/U8 and U11 in progress, no tests (D12).* Original row: designs received, port plan written 2026-10-19; draft, no wave dispatched | Architect rulings recorded as ADR 0172 Amendment F as coordinator-accepted defaults, pending owner confirmation; owner questions O1, O2, O8, O12, O17 open; O5, O6, O10, O16, O18 answered 2026-10-19 (ADR 0172 Amendment F, 2a). Waves U1-U4, U9a, U15a and U15b are committed on `feat/login-register`; commit `9d33cd6a` is the latest [coordinator-relayed, not re-run] | When started, [`M8B-account-screens-lot2-plan.md`](milestones/M8B-account-screens-lot2-plan.md) | doc-quoted (the branch's pre-merge STATUS) |
| M8B Customer profiles (original plan) | Planned | After M8C by owner ruling, before launch; superseded in part by the two rows above | [`M8B-customer-profiles.md`](milestones/M8B-customer-profiles.md) | doc-quoted H:615, 6-15 |
| M8C Generation fill and preset authoring | Waves F0-P9 committed, not closed | See the 2026-10-18 update in section 1; owner obligations open | Yes, [`M8C-...md`](milestones/M8C-generation-fill-and-preset-authoring.md) | git log (coordinator) + doc-quoted H:6-29 |
| M8D Preset screens to the v2 mockup | W0 done; W1 in progress (2026-10-18, relayed) | Runs on this branch before its PR and before M8B (owner O-5) | Yes, [`M8D-...md`](milestones/M8D-preset-screens-to-mockup.md) | coordinator's brief (relayed) + doc-quoted plan banner |
| M10 Manufacturer price dashboard | **Done 2026-11-11, archived** (section 1, *M10 CLOSED* entry; gate figures there). Everything after this sentence in the cell is the earlier history and is superseded. *Earlier:* **In progress** (2026-11-09, rewritten; the 2026-11-04 text was stale). Merged on `m10-price-dashboard`, pushed only up to `a6b23c18`, later commits local (corrected 2026-11-10; per the 2026-11-09 entries in section 1; the R4a/R4b merge state is not restated here): R5b, T4, T5, Q3a-Q3d, Q4, Q5a, Q5b, Q5c, Q5d, the e2e rewrite, R4c1. **Update 2026-11-10: R4c2 merged (`a9a35ce1`) and R4c3 merged and closed (`c9dd3536`); nothing in flight.** **Update 2026-11-10, latest: pushed, local and origin both `99857d26`; the final `ci:local` on this tree was in progress, result unknown.** **Update 2026-11-11: Z1 visual pass and Z2 audit done, `77fadd67` local, origin at `d3cb086b`; the final-tip `ci:local` re-run is pending; NOT archived (section 1, 2026-11-11 entry).** **Remaining:** see section 1, *Push state and Z gate, latest* (live S2/S4/S7 passed on staging; stray designs deleted; privilege test not run on staging; Z2 waits). K2a parked until K2b. **Push:** the ADR 0081 block is lifted by the owner's ruling of 2026-11-10; a green `pnpm ci:local` is still required. Open items: section 1, 2026-11-10 owner rulings | Branch `m10-price-dashboard`; runs in parallel with the open M8 work by owner instruction of 2026-10-26 (ADR 0176). Push state of the 2026-11-04 tip is not re-checked by the scribe | No (`milestones/done/M10-price-dashboard.md`; release notes: [`release-notes/m10-price-dashboard.md`](release-notes/m10-price-dashboard.md)) | coordinator's RUN results quoted in section 1 (relayed; the scribe ran nothing) |
| M11 Owner feedback of 2026-11-07 | **Merged as PR #17** (`c48992e8` is the base of M12's branch; source: the M12 plan header, coordinator-relayed). **Not archived** (the plan is still in `milestones/`). **Scope that shipped is not recorded here:** the last STATUS record (2026-11-14) shows W0-W3b committed and W4a implemented with review fixes landed; **this page holds no record of W4a's commit, or of W4b, W4c or W5 being built**, so none is claimed. *Earlier (2026-11-13/14):* W0 `dfc9db48`, W1 `05d1dc74`, ADR acceptance `c3f504c9`, W2a `99f641e7`, W3a `0a30f012`, W2b `ea4b2a96`, W3b `ceacdaed`; push hold discharged 2026-11-14 (section 1). Open question for the coordinator: confirm W4a-W5 state and whether to archive | Branch `fix/owner-feedback-2026-11-07`; ADRs 0179-0181 Accepted | Only to confirm what shipped, [`M11-owner-feedback-2026-11-07.md`](milestones/M11-owner-feedback-2026-11-07.md) | coordinator's relay (M12 plan header) + STATUS records; the scribe ran nothing |
| M12 Owner feedback of 2026-11-14 | **Built and pushed; gate owed (test database)** (2026-11-15): W0-W6f plus close-out (`348a157f..09bf9089`) pushed to `origin/main` `09bf9089` directly by the owner (no PR). Test audit done (4 cannot-fail fixed). `pnpm ci:local` failed for the shared test database, not M12 code. e2e unverified. Plan not archived | Branch `fix/owner-feedback-2026-11-14` (work now on main); ADRs 0182-0185 Accepted (0183 with Amendment A); e2e specs edited but never run green | Yes, [`M12-owner-feedback-2026-11-14.md`](milestones/M12-owner-feedback-2026-11-14.md) | coordinator's relay of the commit list; section 1, 2026-11-15 entry (the scribe ran nothing) |
| M13 Staff "Presete" screen (S5, v4) | **Built and pushed 2026-11-28** (waves W0–W9 merged; branch tip in git). Test audit `docs/test-audits/m13-close-audit.md`; its cannot-fail rows fixed. Migrations 0031–0033 and their grants applied on preview and production 2026-11-28 (owner approved; grants verified by `has_*_privilege`, the `app_designs` privilege test not run). `DELETE` on `presets` granted to `app_designs` on preview and production 2026-11-28. Owner rulings 2026-11-28: ro/ru copy approved; consent residual kept as ruled (T-5, accepted risk); the unaudited M11/M12 range `d3cb086b..c48992e8` is an accepted gap. Next.js upgraded to 16.4.6; the visual pass is done. | Branch `claude/presets-admin-panel-54e212` (from `main` `c48992e8`). ADRs 0186 (presets) and 0187 (limits) **Accepted** 2026-11-15 by the owner, conditional on the security fixes; security re-check 2026-11-15: acceptance holds, F1–F10 applied. Numbering checked (no collision). W1a and W7a dispatchable. O-11 ruled (hard delete) | Yes, [`M13-staff-presets-screen.md`](milestones/M13-staff-presets-screen.md) | architect's plan (doc); nothing run but `cmp`/`shasum`/`diff`/`grep`/`git` |
| M14 Translations management (Traduceri) | **In review, pending merge to main** (2026-11-30): W1–W6, C1 QA and C3 fixes committed; suites and overrides-on e2e ran (relayed); migrations `0034`/`0035` and grants on test, preview and production. Not done: A2-7 restore drill, 1440x900 visual pass. Test audit: done, findings fixed. Not archived | Branch `claude/m14-translations`, tip `d5030531`; ADR 0188 **Accepted** (*Final state* section) | Yes until merged, [`M14-translations-management.md`](milestones/M14-translations-management.md) | coordinator's C6 brief (relayed); the scribe ran nothing |
| M15 Cabinet move and extend | **Built, pending owner sign-off and push** (2026-12-05): W1 (move) `64a8a0af`/`71009de4`; W0b (census harness, digest) `63f859b4`; W1b (growth-collision fix, ADR 0192) `68eadd7c`; W2 (*Extinde*, domain) `f559b9ab`; W2b (generation absorbs run-end remainders under the floor) `a821cf13`; W2c (adapted presets absorb into their own last refill tile) `71de3584`; the domain half is done; W3a (store: `moveSelected`, `extendSelected`, `positionPreview`, the panel hook) `37d5ee6b`, backlog 323 recorded from its QA; W3b (the *Poziție* panel row, both shells, with its e2e at 1440 and 390; mobile e2e shards 10→12) `91d68c84`; adapter panel fixtures follow the run-end absorb `2f0adc34`; W4 (desktop canvas handles ‹ › and *+N*, the dotted preview outline, the applied outline on both shells) `89d6e9f1`; test-audit fixes `c83f7034`; W5 (the phone sheet opens collapsed on a pick, with section buttons; frames M1 and M3) `fb92485b`; W6 docs `b4fce719`; close audit `docs/test-audits/2026-12-05-m15-w4-w5.md`, its six cannot-fail rows fixed `b2d2e6c2`; `pnpm check` green at `b2d2e6c2` (backlog 321 closed, 324 to 331 opened). Not archived: closes once the owner signs off the copy and rulings in the plan's §14, and the branch is pushed | Branch `m15-cabinet-move-and-extend` | Yes, [`M15-cabinet-move-and-extend.md`](milestones/M15-cabinet-move-and-extend.md) | coordinator, from git |
| M16 Selection corner marks, tops over tall columns, width label | **Built and gated on the branch; test audit closed (`ef9be244`); not pushed; not archived** (2026-12-07): W0 `964a8e64`, W1 `f9ba14ef`/`edfef251`, W2 `b8d39f44`/`df9707c9`, position-outline fix `ea808441`, W1b `626b4a00`/`25f4d8a7`, W3 `5551b874`, W4 `9f58e19f` (hashes relayed). Width pill under chrome: hidden, owner-ruled 2026-12-07 | Branch `m16-selection-restyle-and-tall-tops`, cut from M15's tip; M15's PR #23 (relayed) merges first. ADRs 0193 and 0194 **Accepted**; backlog 324 closed, 332 open | Yes until it merges, [`M16-selection-restyle-and-tops-over-tall-columns.md`](milestones/M16-selection-restyle-and-tops-over-tall-columns.md) (§13 is the close-out) | coordinator's relay; the scribe read source and ran nothing |
| M17 A move toward a corner jumps over it | **Built and gated on the branch (2026-12-10); not pushed, not merged, not archived. The close is pending push and merge.** Commits: W0 measurement (§11); W1a `4c8cdf14`; W1b `bd6c0696` (domain jump and re-site; census against the W0 base: 0 non-corner sides changed, generation digest identical); W2 `32798061` (panel confirmation and `towardCorner`); test-audit fixes C1 to C10 `8e96deeb` (report [`test-audits/2026-12-09-m17-close.md`](test-audits/2026-12-09-m17-close.md), Resolution section written; near-duplicates D1 to D4 deferred); `de76f57e` (move-extend e2e picks a body whose moves stay on its wall); `b7337c3e` (a canvas handle that would fall under the room card is lifted just above it, owner ruling 2026-12-09, plan OQ-4); `a02b968c` (room-card e2e insets polled until the canvas is laid out; a pre-existing race that failed in two full runs, never alone). Final `pnpm ci:local` on `a02b968c`, 2026-12-10: exit 0, every gate PASS (format, lint, typecheck, test, e2e-shard-budget, e2e, build, boundary, lockfile, sca). Unit: domain 15,497 passed; three-adapter 9,771 passed / 82 skipped; persistence 4,521 passed; web 37,647 passed / 2 skipped. e2e: 1,614 passed; the three ✘ lines are `test.fail` tests (two qa-8d-review-arrival framing deferrals, the seeded-design.qa teardown scenario). DEVELOPMENT-SPEC §11 rows 50 to 57 and the §9 *2a* bullet written. ADR 0196 **Accepted** (owner, 2026-12-08). Open backlog: 333 (phone refusal text clamped to one line, owner decision), 334 (seeded-L reload float noise) | Branch `m17-move-over-the-corner`, cut from M16's tip `1afde7a3`; M16 is PR #24, open; merge order M15, M16, M17 | Yes until it merges, [`M17-move-over-the-corner.md`](milestones/M17-move-over-the-corner.md) (§13 is the close-out) | coordinator-verified, executed 2026-12-10 (relayed; the scribe ran nothing) |
| M19 Phone cabinet sheet (no footer, bottom dock) | **In progress, 2026-12-12: W0 docs done (ADR 0199 Accepted by the owner, OQ-1 to OQ-4 answered, dated notes, BACKLOG notes; relayed by the coordinator). W0 baselines (item 1) not yet taken. W1, W2, W3 not started; nothing built.** | Branch `m19-phone-cabinet-sheet`, cut from `main` `494aa893` plus three mockup commits (`8f840f41`, `e6d1eed2`, `170ebaa3`). Renamed from M18 (number taken by `m18-multi-tenant-foundation`); ADR 0199. BACKLOG 326 closed, 325 owned by M19, 327 and 333 touched | Yes, [`M19-phone-cabinet-sheet.md`](milestones/M19-phone-cabinet-sheet.md) | doc-quoted (plan and ADR); the scribe ran nothing |
| M9 Delivery preparation | Proposed stub | No plan, no waves; inherits 8R/8S and the launch gate | When started, [`M9-delivery-preparation.md`](milestones/M9-delivery-preparation.md) | doc-quoted H:616 |
| Adversarial review remediation | Done (S1-S12 shipped, commits db9c4024..); only SEC-001 stays open, as a launch gate tracked in `docs/backlog/open.md` and M9 | Plan archived at `milestones/done/adversarial-review-remediation.md` | No | doc-quoted H:617, 625-642; shipped state verified in git/source by a read-only analyst (coordinator-relayed) |
| dom-003 set-width split | Done (shipped in 30283571) | Nine-module `set-width.ts` split; plan archived at `milestones/done/dom-003-set-width-split.md` | No | doc-quoted H:617, 630; commit verified in git by a read-only analyst (coordinator-relayed) |
| 8q-s0-measurements | No status in the history | Measurement record for the 8Q wave | Inference: no, 8Q2 is done | inference (file name only; not opened) |
| chrome-parity-with-the-design-reference | Done (shipped via 55c0a9b4, 0efcbbd1, d1f34977, b489f028; ADR 0104) | Plan archived at `milestones/done/chrome-parity-with-the-design-reference.md` | No | commits and ADR verified in git/source by a read-only analyst (coordinator-relayed) |
| migration-environment-safety-check | No status in the history | Standalone plan | Inference: only for a migration task | inference (not opened) |

### Rows the history contradicts

None left. M5, M6, M6B, M7B and M7C were open or UNCLEAR in the history; the owner ruled all five Done on
2026-10-18 and their plans moved to `milestones/done/`. Their old contradiction notes are in
`archive/STATUS-history.md`.

## 3. What is open right now

**M19** (phase row; plan [`M19-...md`](milestones/M19-phone-cabinet-sheet.md), ADR 0199) [coordinator's brief, relayed; the
scribe ran nothing]. W0 docs are done. Next, in order: (1) the coordinator takes the **W0 baselines** at `170ebaa3` per plan
§10.1, outside the tree, and records the path here; (2) **W1** (dock, Poziție order and wrap, refusal line per OQ-2 (ii)),
then W2 (header), W3 (dead `panel.close` copy), each with QA and review per WORKFLOW; (3) close: visual pass, `pnpm check`,
`pnpm ci:local`, test audit, archive. Open for the build: BACKLOG 325 (closes on W2's measurement), 327 and 333 (touched).

**M17** (phase row; plan [`M17-...md`](milestones/M17-move-over-the-corner.md), §13) [coordinator-verified, relayed]. The
work, test audit and `pnpm ci:local` are done on `a02b968c`; only the merge path remains. Next, in order: (1) the owner
pushes and opens the PR (a `--no-verify` push is owner-only); (2) **M15's PR, then M16's PR #24, merge first**; (3) only
then archive the M17 plan to `milestones/done/` and flip the phase row, and archive the M16 plan after its own merge.
**The plan is not archived now, deliberately.** Open: BACKLOG 333 (phone refusal text clamped to one line, an owner
decision) and 334 (seeded-L reload float noise); the audit's near-duplicates D1 to D4 are deferred.

**M16** (section 1, 2026-12-07 entry; plan [`M16-...md`](milestones/M16-selection-restyle-and-tops-over-tall-columns.md),
§13). Next, in order: (1) the **test audit** runs and its report lands in `test-audits/` (a "cannot fail" finding keeps
the milestone open); (2) the user pushes, after `pnpm ci:local` on a clean tree (not recorded here); (3) **M15's PR #23
merges first** (relayed), then M16; (4) only then archive the plan to `milestones/done/` and flip the phase row. **The plan
is not archived now, deliberately.** Owner-owed: plan §12 item 13 (hide the width pill where chrome covers it, or move it
up); §12 item 8 (stored preset rows, default no rewrite). **M15's §14 items 4 and 6 are still with the owner**
([`M15-...md`](milestones/M15-cabinet-move-and-extend.md)).

**M14** (section 1, 2026-11-30 entry). Next, in order: (1) the M14 test audit finishes and its report lands in
`test-audits/` (a "cannot fail" finding keeps the milestone open); (2) the A2-7 restore drill and the 1440x900 visual
pass, both not done; (3) merge to main, then archive the plan to `milestones/done/` and flip the phase row; (4) later,
the F3 fix (a `SECURITY DEFINER` publish path or a separate role) and splitting the large React components.

**M12** (section 1, 2026-11-15 entry; plan [`M12-...md`](milestones/M12-owner-feedback-2026-11-14.md)). **Update 2026-11-15
(later) [coordinator-relayed from `git ls-remote`/`git log`; the scribe ran nothing]:** the owner pushed the work directly to
`origin/main` `09bf9089` (commits `348a157f..09bf9089`; no PR). This departs from WORKFLOW's "merged on GitHub" rule; recorded,
not judged. The test audit is done ([`test-audits/M12-2026-11-15.md`](test-audits/M12-2026-11-15.md)): 4 "cannot fail" findings,
all fixed in `09bf9089` and re-proven by mutation; 3 deferrable near-duplicates. `pnpm ci:local` **failed, not on M12 code**: the
shared test database had migration 0031 (`presets.sort_position`, parallel M13 branch, `f022213f`) applied, so the migration guard
refused (44 live persistence tests), and `designs` lacked `write_token_hash` (likely M13's tests rebuilding the schema
concurrently): 52 persistence live tests and 621 of 1385 e2e failed; format, lint, typecheck and the domain suite (482 files /
14 098 tests) passed. The e2e specs edited in M12 were never run green. (The 2026-11-15 section 1 entry's "in progress / not
pushed" lines are the earlier state.) What to do next, in order:

1. The owner fixes the shared test database (M12 against M13's 0031), or gives each branch its own test database (backlog 320).
2. Re-run `pnpm ci:local` on main and run the e2e specs M12 edited (backlog 313); quote the results.
3. Then archive the M12 plan to `milestones/done/` per WORKFLOW step 7 and flip the phase row.
4. Close the owed dated notes in plan §10 (the scribe's list in the *Close-out records* block there).

**Owner-owed, M12 (already pushed; the first bullet is the gate):**

- **Fix the shared test database and the failing tests** (see above; backlog 320).

- **Approve the drafted copy:** W4 Russian ("Panoul de administrare" is the owner's own Romanian wording, approved); W6a-W6f Romanian
  and Russian leaves; W5 notes: the accessory page reads "Activ · Activ" (status word and badge repeat), and the hardware
  and material hint reads as active when the item is inactive.
- **Privacy-notice wording** (launch item, sec S6): the written notice must say staff see a client's profile name, phone and
  address with the kitchens the client saves or sends. The notice is still a placeholder.
- **About 25 design rows on the shared PREVIEW database**, created by a visual run through the normal save route; the
  owner may clean them up (add-only rule: the scribe does not).
- **Observation:** the 390 px camera presets do not frame the fridge column in generated L and linear rooms (backlog 318).
- **Question (ADR 0183 d4 reading):** does a 50 mm overhang make the cabinet 700 mm deep? Recorded as a reading, not a ruling.
- **Pre-existing, found this milestone:** `UnknownBodyError` on a current copy with an unknown build id (backlog 319).
- **Kept on purpose:** the dead-looking `.fact[data-differs]` rule stays, because the price card still uses it.

**M11** (merged as PR #17; see its phase-table row). This page holds no record of W4b, W4c or W5 being built; the
coordinator confirms what shipped before the plan is archived. Its deferred test overlap (W1 developer/QA tests) was
for its own audit; whether that audit ran is not recorded here.

**M8C** (branch in section 1; plan [`M8C-...md`](milestones/M8C-generation-fill-and-preset-authoring.md); ADRs
[0167](decisions/0167-generation-fills-every-free-wall-run-end-that-the-narrowest-catalogue-cabinet-fits-at-every-level-its-column-carries-and-a-narrower-end-stays-bare.md)
and [0168](decisions/0168-the-owners-no-new-tests-is-option-c-for-m8c-the-existing-suites-are-updated-and-four-places-keep-a-committed-test.md)):

- Fix 1 (fill every free wall-run end the narrowest catalogue cabinet fits): F0, F1a, F1b are committed. Whether
  their QA and review rounds ran is not stated in anything I read; check the plan before treating F1 as closed.
- Fix 2 (save a kitchen as a preset, list on Step 1, carousel preview, use a copy): authoring group P1 to P4,
  then an **owner checkpoint** (migrations `0009`, `0010`, `0011`, grants, deploy to production, author there),
  then P5 to P9 (H:21-24).
- Fix 3 (accounts, roles, dashboard) stays M8B's. M8C runs before M8B by owner ruling. No owner question open
  at the F0 banner (Q-1 to Q-8 answered) (H:12-15).
- Launch-gate line: the ungated save-as-preset policy is removed or replaced before the first public deploy;
  the check does not exist yet (wave P3) (H:25-26).

**M8 (parent) stays open for** (H:1215-1220, as of 2026-10-17):

1. The M8 test audit over the 8Q2, 8M2, 8J2, 8U and 8V tests (ADR 0152 Amendment A); **backlog 249 blocks the
   close** until the auditor retitles or deletes the test that cannot fail its title.
2. The owed live persistence run of `findSentReference`, alone (ADR 0155).
3. Wave 8T: the owner, a real phone, a TLS host.
4. `pnpm ci:local` in full, quoted, before any push. `pnpm gate:launch-placeholders` stays red by design until
   Q3 (the shop's real number).
5. 8U S5 (retire the 800 mm cuts inside the commands) is not built; backlog 255. Repoint the code comments
   listed in the 8U close note; fix the stale comment of backlog 252.
6. Dated notes still owed from 8M2's close: ADR 0159, 0114 G, 0148, 0156, 0095, and the M8 plan's struck lines.

**Owner-side checkpoints** (H:1216; add-only for variables, see
[`best-practices/environments-and-resources.md`](best-practices/environments-and-resources.md)):

- Apply migration `0010` and its grant on preview, then production, before the code ships there
  ([runbook](runbooks/applying-a-table-migration-and-its-application-role-grant.md); backlog 254).
- Set `LEMNARIA_PUBLIC_ORIGIN` per environment; the three mail variables on Vercel Preview and Production (not
  reported done).
- The one real send from Preview, opened in Gmail web, Gmail Android and iOS Mail, and the button on a phone
  that never saw the design; the `preview:lead-notice` preview.
- Copy approvals (provisional notice and done-page strings; Russian leaves needing re-signing); Q61-Q63 if the
  defaults are not wanted; Q3's real shop number; backlog 236 (`deploy.yml`).
- Production migration state of `0004` and `0009`'s owner steps: see H:636-642 and H:1218 before any deploy.

**Open test hygiene:** backlog 232, 145, 249.

**Test audit cadence** (ADR 0152 Amendment A, H:44-47): the audit runs at each milestone's end; a "cannot fail"
finding keeps the milestone open. M8's close includes the first incremental audit.

## 4. Standing pointers

- **Security decision, ADR 0019**: [`decisions/0019-security-baseline-writes-throttling-retention.md`](decisions/0019-security-baseline-writes-throttling-retention.md)
  (writes, throttling, retention; supersedes ADR 0014). Staged across phases. Open parts as of H:1195-1202:
  rate limiting and BotID/honeypot (M8), WAF rules (M9), the mint limit (ADR 0147, not built at that date), and the
  launch gate SEC-001 (application half M8, the gate moves to M9). Do not restate the ADR; read it.
- **Backlog**: [`BACKLOG.md`](BACKLOG.md) — reported issues with no owner or phase; check it before proposing a fix.
- **Decisions**: [`decisions/`](decisions/) — the knowledge base; a dated record beats prose and is never
  silently overturned.
- **Phase sequence and reasoning**: [`milestones/README.md`](milestones/README.md).
- **Workflow**: [`WORKFLOW.md`](WORKFLOW.md).

## 5. Keeping this file honest

Condensed from H:3315-3346. Update it when a phase changes state, not in a batch later.

- **Copy quantitative claims from a command you ran, or from a dated record that ran one.** Never carry a count
  forward from a commit message.
- **Record what is not met, at the criterion.** An unmet gate that is written down is manageable; one quietly
  assumed met is not. The same applies to this file's claims about other documents.
- **A commit in a worktree is work this file must already know about.** Record a wave as implemented-and-unmerged,
  with its commit and its worktree, the moment the commit exists, never as open.
- **When the history contradicts itself, mark it UNCLEAR and quote both lines.** Do not resolve it by guessing.
- Keep this page short. Per-wave detail goes in the milestone file or an ADR; this page links to it.
