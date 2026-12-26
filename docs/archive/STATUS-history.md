> Frozen 2026-10-17. Relative links resolve from docs/, not docs/archive/. Superseded by docs/STATUS.md.

# Project status

**Read this second, right after `AGENTS.md`, before opening any milestone document.** It exists so a
session can learn fast where the project stands, without reading eight phase plans.

> ## M8C is PLANNED, and wave F0 (its records) is written — 2026-10-17. Nothing is built.
>
> [Scribe, no shell, nothing run. The plan and the owner's answers are as the coordinator relayed them; F0's files are
> **uncommitted at the time of writing, so there is no commit hash**; the coordinator reviews and commits.]
> - **What it is:** [`milestones/M8C-generation-fill-and-preset-authoring.md`](milestones/M8C-generation-fill-and-preset-authoring.md)
>   (committed at `dad97495` on `fix/empty-space-fill-and-preset-save`): Fix 1 (generation fills every free wall-run end that the
>   narrowest catalogue cabinet fits) and Fix 2 (save a kitchen as a preset, list it on Step 1, preview it in a carousel, use a
>   copy). Fix 3 (accounts, roles, dashboard) stays M8B's. **No owner question is open** (Q-1 to Q-8 answered, plan §10). M8C
>   runs **before** M8B, by the owner's ruling; **M8 is not done and M8's open list under *What to do next* below still
>   stands unchanged.**
> - **F0 wrote:** ADR [0167](decisions/0167-generation-fills-every-free-wall-run-end-that-the-narrowest-catalogue-cabinet-fits-at-every-level-its-column-carries-and-a-narrower-end-stays-bare.md)
>   (**Proposed**; the run-end fill), ADR [0168](decisions/0168-the-owners-no-new-tests-is-option-c-for-m8c-the-existing-suites-are-updated-and-four-places-keep-a-committed-test.md)
>   (**Accepted**; Q-1 = C), ADR 0112 Amendment A, ADR 0109 Amendment E, ADR 0003 4b amendment, ADR 0104 Amendment F, and
>   dated notes on ADR 0110, 0166, 0067, 0117, 0120, 0130, with a `SUPERSESSIONS.md` row. **Nothing is struck while 0167 is
>   Proposed;** the older text is the code's behaviour until F1b.
> - **What to do next (M8C):** F1a S0, QA as a measurement agent (plan §5, *Order and first dispatch*): re-create the census,
>   count planned-pair merges at HEAD (0 means M-1; otherwise M-2 inside F1b), list the tests the fill turns red. Then F1a S1
>   and F1b. The authoring group P1 to P4, an owner checkpoint (migrations `0009`, `0010`, `0011`, grants, deploy to
>   production, author there), then P5 to P9.
> - **A launch-gate line is added** (M8 plan *Launch gate* and `M9-delivery-preparation.md`): the ungated save-as-preset
>   policy is removed or replaced before the first public deploy. **The check does not exist yet** (wave P3).
> - **Staleness, noted not edited:** the *RESUME HERE — 2026-10-17* entry under *What to do next* says branch
>   `m8-mail-and-empty-space-merge`, "NOT pushed". The session's git log shows that branch merged as PR #12 (`4f85b970`),
>   so "NOT pushed" predates it [source: git status snapshot at session start, not re-run].
>
> ## The tests review is DONE, and the shard gate it broke is fixed (`8aba717`) — 2026-10-08
>
> **Update, 2026-10-08, after `eaef634` [relayed by the coordinator, who ran the commands]: everything from the tests review is
> closed.** The owner ruled ADR 0152 decision 4 (**"Incremental (Recommended)"**), ruled backlog 148 (*"is now milimiters so no
> separator should be accepted"*; pinned in `eaef634`, ADR 0126 has a dated note), chose to delete the empty `test.fixme` of
> backlog 149 (the gap stays recorded), and chose **"No, I'll push myself (Recommended)"**. Backlog 153 is closed: the desktop
> ceiling is 67 (`18283a8`). **`pnpm ci:local` at `18283a8`, coordinator, clean tree: all gates green, safe to push** (domain
> 7695, persistence 1751 + 1 skipped, three-adapter 4284, `apps/web` 5898, e2e 677 + 1 skipped). `eaef634` changed three test
> files only; the `apps/web` Vitest suite was re-run there (335 files, 5902 passed, typecheck clean). ~~A full gate at `eaef634`
> has not been run at the time of writing.~~ **Superseded: `pnpm ci:local` at `35a3974`, coordinator, clean tree [relayed]: `LOCAL
> CI PASSED — all gates green, safe to push.` Domain 7695 passed; persistence 1751 passed, 1 skipped; three-adapter 4284 passed;
> `apps/web` 5902 passed; e2e 677 passed with no skipped line (11.0 min); `e2e-shard-budget` PASS.** The branch is 56 commits past
> `a2a6dfd` at `35a3974` plus the commit that holds the latest documentation pass, **none pushed; the owner will push.**
> **New owner ruling, 2026-10-08 (ADR 0152 Amendment A): the test audit runs at each milestone's end, and a "cannot fail"
> finding keeps the milestone open; duplicates and useless tests may be deferred. M8's close therefore includes the first
> incremental audit,** its baseline the commit that closes the tests review, on or after `35a3974` (follows from the rulings; the
> exact hash is recorded by the first report). The 13 agent worktrees were removed by the coordinator. **Still open:** whether the URL should carry millimetres
> (backlog 154) and the first incremental audit's exact baseline hash (follows from the rulings, recorded by the first report). The paragraphs below are history where they say
> the owner decides or the ceiling is 70.
>
> **Update, 2026-10-08, after `dc74dcc` [relayed by the coordinator, who ran the commands]:** the owner decided backlog 147
> (*"ok do option 1, split the file"*) and `8aba717` split `room-desktop-line.desktop.e2e.spec.ts` into three files (2, 37 and
> 30 tests) plus `support/room-desktop-line.ts`; desktop shards are now 65 / 67 / 61 against a ceiling of 70.
> **`pnpm ci:local` at `8aba717`, coordinator, clean tree: all gates green, safe to push.** The branch is 52 commits past
> `a2a6dfd` at `8aba717`, none pushed; the owner has not asked for a push. Still the owner's: whether to lower the desktop
> ceiling from 70 to 67, backlog 148 and 149, and ADR 0152 decision 4. The two paragraphs below record the state at `9b28323`
> and are history where they say the branch cannot be pushed.
> **Done:** all 674 rows of `archive/TESTS_REVIEW.md` are settled; its *Statistics* section holds the counts (counted by script from
> the Status cells) and is not restated here. Commits per wave are in its *Progress* table. **Two production defects were
> found and fixed**, neither reachable by a customer: `materialOffersFinish` offered a malformed free colour (`38fa058`,
> `74bcc20`), and `setFinish` / `setGlobalFinish` succeeded with a finish their own schema refuses on an undeclared material
> (`6eef46c`). New records: [ADR 0152](decisions/0152-a-test-is-kept-only-if-it-can-fail-for-the-reason-its-title-names-and-is-deleted-only-on-evidence.md)
> (its decision 4, that the audit recurs incrementally, was proposed here and **ruled by the owner later the same day**), the skill
> `skills/lemnaria-test-audit/SKILL.md`, the role `.claude/agents/configurator-test-auditor.md` and its Codex twin
> `agents/test-auditor.md`. **No audit has been run with the skill or the role yet.**
>
> **Open right now: `e2e-shard-budget` fails at `ee834b6`, and the pre-push hook runs it, so nothing can be pushed from this
> branch until the owner decides** (backlog 147: split `room-desktop-line.desktop.e2e.spec.ts`, raise desktop to 7 shards, or
> restore the deleted specs). The branch `m8-review-contact-success` is 50 commits past `a2a6dfd` at `9b28323` (the
> coordinator's `git rev-list --count`, relayed), none pushed. The full local gate at `ee834b6` otherwise passed (coordinator
> run; figures in `archive/TESTS_REVIEW.md`, *Progress*). New backlog 147 to 152; entry 145 gained a possible recurrence.
> Nothing below this block was changed by this note; the M8 entries under *What to do next* are the M8 state.

> ## M7 — Screen 1: room shape, dimensions, presets, bespoke fallback — CLOSED, 2026-09-29
>
> **M7's own acceptance criteria are met and the phase is closed.** The plan file is moved to
> `docs/milestones/done/M7-room-and-presets.md` (`git mv`, history preserved), with the stop-reading
> banner at its top. Its build sequence
> (`… → 7J → 7K → 7L`) is complete, Gate M7-C is withdrawn (ADR 0113), and the two decision records
> owed before close both exist:
> [ADR 0131](decisions/0131-the-preset-story-is-deferred-past-m8-and-every-room-goes-from-its-dimensions-straight-to-composition.md)
> (the preset-path deferral past M8) and
> [ADR 0104 Amendment B](decisions/0104-the-mockups-are-the-chrome-specification-and-the-strips-own-row-is-withdrawn.md#amendment-b-2026-09-29--q-7l-1-answered-d1bs-heading-on-site-note-and-plan-hint-are-not-drawn-and-a-desktop-frames-text-is-not-authority-on-its-own)
> (Q-7L-1's answer).
>
> **What M7 shipped, across its full lifetime:** `/configurator/room` and its six sub-states under one
> step ("Pasul 1 din 4"); the room schema and its validation (1C); straight, L and mirrored right-hand
> L kitchens entered through dimensions and carried through to bespoke generation (1F) via the same
> M2/M3 engine guards as manual editing, with no privileged path; the mobile gate (7K, full touch
> flow through all six states into the editor) and the separate desktop line (7L: D1A, D1B, D1C, D1F
> at `min-width: 900px`, sharing components, rules and copy with the phone); visitor identity and
> resume (the `__Host-` cookie, migration `0005`), a design opening only in its owning browser (7E3b),
> and the private share link (7E3c, `/[locale]/s/{token}`); the 3D shell, both wall planes, the
> backsplash, seats and camera presets deriving from the customer's own room instead of the seeded
> 4.2 × 3.4 m reference (7H); and, alongside the build, the migration/environment safety improvements
> that landed during the phase (migrations 1–6 and the `design_share_links` grant applied to
> production, the real preview branch and staging).
>
> **Deliberately deferred, not shipped:** the preset story (search, evaluation, application, the
> in-repo thumbnail rig) — 7P1, 7P2, 7G, 7B, 7C and 7F3 — moved past M8 by
> [ADR 0131](decisions/0131-the-preset-story-is-deferred-past-m8-and-every-room-goes-from-its-dimensions-straight-to-composition.md);
> every buildable shape goes from its dimensions straight to 1F composition instead. U-shaped rooms
> are **M7B**, confirmed by the owner as its own milestone.
>
> **Verification evidence (7L's, the phase's last gate):** final `pnpm ci:local` — **ALL GATES
> GREEN** — domain 5018/5018, persistence 730/730, three-adapter 3642/3642, web 4756/4756, e2e 520
> passed, build/boundary/lockfile/SCA all PASS. Full wave-by-wave verification for every earlier wave
> is in the archived plan, `milestones/done/M7-room-and-presets.md`.
>
> **Live knowledge going forward:** the archived plan
> (`milestones/done/M7-room-and-presets.md`) for wave history and verification detail; the ADRs listed
> in the M7 table row below for durable "why"; `docs/decisions/0131-...md` for what a reviver of the
> preset story inherits. **Next milestone: read `milestones/README.md` for the phase sequence** before
> opening any plan.

> ## Gate O2 is CLOSED — approved by the owner, 2026-09-11
>
> In the owner's words: *"russian I checked looks ok, if in future I will found something to fix I
> will do this."* **All 235 leaves of `apps/web/src/messages/ru.json` are approved as drafted.**
> [`docs/i18n/gate-o2-russian-review.md`](archive/gate-o2-russian-review.md) carries the closure banner
> and is the record; it is not restated here.
>
> **Two of the aid's flagged items were product questions, not wording, and were put to the owner
> separately — both left as drafted, and one is a standing re-open condition rather than a closed
> item.** **F4** (`configure.localeMenu`, whose Romanian never went through Gate O1) stands as
> shipped. **F6** (the eight translated decor names) is **not closed** — a customer or supplier
> matching a decor against a printed sample works from the manufacturer's own name, and nothing
> automatic catches a mismatch in the Russian. Re-open F6 if a supplier ever reads the Russian quote.
>
> **A seventh owner ruling closed a question the review round raised**, now
> [ADR 0107](decisions/0107-appliances-are-drawn-and-not-sold-and-a-language-is-named-in-its-own-language.md)
> Decision 7: a cabinet named for an appliance names the *niche*, not the appliance.
> `cabinet.tall-oven-tower` and `cabinet.tall-fridge-housing` are joinery and keep their prices;
> `cabinet.hood` and `cabinet.fridge-free` are the appliance alone and are zeroed. *"Coloană cuptor +
> microunde"* beside the appliances-excluded disclaimer is **not** a contradiction and the label
> stands, unchanged. No string moved and no code changed — the price book already encoded it.
>
> **e2e ran to completion on this branch for the first time, 2026-09-11: 189 passed, 2 failed, 2
> skipped, 5.5 minutes**, across the `mobile` and `desktop` Playwright projects. Both failures were
> this milestone's own rulings meeting gates calibrated to geometry those rulings replaced, and both
> are fixed and re-verified passing at `cec60b7` — see the M6B row below for what each was.
>
> **After the gate, M6B owes only the push, and the owner has now explicitly authorised it.** The
> rebase rewrote the branch's history, so it can only be force-pushed.

> **RESUME HERE — 2026-09-29. M7 wave 7L ("the desktop line") is DONE — and it is M7's last build
> wave.** Step 1 now draws D1A, D1B, D1C and D1F at `min-width: 900px`, from the same components,
> rules and copy the phone uses, with the phone unmoved by a pixel. Full close-out:
> [`milestones/done/M7-room-and-presets.md`, *7L close-out —
> 2026-09-29*](milestones/done/M7-room-and-presets.md#7l-close-out--2026-09-29), directly after the 7L
> plan.
>
> **What shipped.** Commits, in order: plan `1e1bf6e` (this commit's diff also contains S0-S2's
> implementation — a labelling mismatch noted plainly in the close-out); S3-S6 + review fixes
> `86f6dc4`; R9 documentation `4962fa8` (HEAD). The measured, fill-mode large plan (S2); D1C's
> actionable suggestion reusing the *Liniară* chip's own handler and closing 7J's R1.4 live-region
> handover (S3); D1F's static plan aside (S4); a new 69-test desktop e2e spec,
> sabotage-verified (S5); a full visual pass at 1440×900 in both locales plus a byte-identical mobile
> control (S6).
>
> **QA and review found and fixed real defects, none blocking after fixes.** S5 found a Russian-locale
> help-button/input overlap and a plan-box border-sizing bug causing a spurious second measurement,
> both fixed. Review's logic pass found one BLOCKER — a room-level-only validation reason left the
> suggestion wired to no live region and no field, a real accessibility regression — fixed with a
> regression test pinning the reported room, plus six further fixes (a missing property test, the
> criterion-8 pre-hydration bound tightened to per-environment measured values, a mapping duplication
> consolidated, a visual regression from the RU fix corrected, and a CSS row-gap quirk investigated and
> correctly left as a documented known quirk). Clean-code review found no blockers, two non-blocking
> notes only.
>
> **R9, accepted by coordinator ruling:** a brief pre-hydration flash of phone-sized plan content at
> desktop before fill-mode measurement resolves, unavoidable without breaking the phone's SSR
> byte-identity guarantee. Bounded per-environment (dev ≤ 7, CI/production ≤ 4 paints over 20 runs),
> sabotage-verified. Trigger to revisit: a true zero-flash requirement (a server-side viewport hint, or
> the owner reporting it as jarring).
>
> **Final `pnpm ci:local`: ALL GATES GREEN** — domain 5018/5018, persistence 730/730, three-adapter
> 3642/3642, web 4756/4756, e2e 520 passed, build/boundary/lockfile/SCA all PASS.
>
> **M7's build sequence (`… → 7J → 7K → 7L`) is now complete, and Gate M7-C is withdrawn (ADR 0113) —
> but M7 itself is not yet closed.** ~~Two decision records the 7L plan names as owed "by M7's close" are
> still outstanding: (1) the preset-path deferral past M8 (7P1, 7P2, 7G, 7B, 7C, 7F3 — already
> deferred in practice by the 2026-09-15/2026-09-22 rulings, but with no ADR of its own yet), first
> recommended at 7K's close-out; (2) a dated amendment to ADR 0104 recording how Q-7L-1's answer
> (shipped at its interim, option (b) — none of D1B's extra heading/note/plan-hint text drawn, still
> open for the owner to override) settles DEVELOPMENT-SPEC §10's "same copy" against ADR 0104's
> "frames as specification." Neither is a coding task. **Do not declare M7 closed until both exist.**~~
> **Both decision records now exist (written 2026-09-29):**
>
> 1. **The preset deferral:**
>    [ADR 0131](decisions/0131-the-preset-story-is-deferred-past-m8-and-every-room-goes-from-its-dimensions-straight-to-composition.md).
>    - **What moved past M8:** 7P1, 7P2, 7G, 7B, 7C and 7F3.
>    - **Who ruled it:** the owner's direction of 2026-09-15 (relayed); the coordinator's derivation
>      of 7B/7C the same day; the coordinator's 7F3 ruling of 2026-09-22.
>    - **What M7 shipped instead:** every buildable shape goes from its dimensions straight to 1F
>      composition, with no preset code under `apps/web/src`, re-grepped at `a989a85`.
>    - **What a reviver inherits:** among other things, the owner's copy-on-use ruling. That ruling is
>      not in ADR 0112, and an amendment to 0112 is owed when the work is revived.
> 2. **Q-7L-1's answer:**
>    [ADR 0104 Amendment B](decisions/0104-the-mockups-are-the-chrome-specification-and-the-strips-own-row-is-withdrawn.md#amendment-b-2026-09-29--q-7l-1-answered-d1bs-heading-on-site-note-and-plan-hint-are-not-drawn-and-a-desktop-frames-text-is-not-authority-on-its-own).
>    - **The ruling:** the owner answered **(b), final** (relayed). D1B's heading, on-site note and
>      plan hint are never drawn, so desktop draws no text the phone's 1B does not.
>    - **Why decision 1 does not settle it:** ADR 0104 decision 1 does not answer the question either
>      way. Decision 7 does.
>    - **What the amendment narrows:** how decision 1's doctrine reaches Step 1's copy. ADR 0113
>      decision 5 carries a pointer.
>    - **Code:** no change; the shipped interim is the answer.
>
> What remains for M7's close is the phase outcome and the archival (`docs/WORKFLOW.md` step 7). It
> is not declared here.

Last updated: 2026-09-28 — **M7 wave 7J is DONE** (straight kitchens through composition, 1200–6000 mm
on one wall, no corner). See the [7J close-out](milestones/done/M7-room-and-presets.md#7j-close-out--2026-09-28)
and the M7 row below (the 7I entry directly below this one is superseded, kept for its detail).
~~**Next wave: 7K** (the mobile gate — full e2e touch flow through all six Step-1 states into the
editor), then 7L, then Gate M7-C, per the recorded order.~~ **7K is now DONE too — see the RESUME HERE
entry above.** Final `pnpm ci:local` at the review-fix
commit (`d00cfc0`): **ALL GATES GREEN** — domain 5018/5018, persistence 559/559, three-adapter
3642/3642, web 4719/4719, e2e 446 passed (2 skipped), build/boundary/lockfile/SCA all PASS. QA found
and fixed one camera button reading pressed after a stale wall-B view; review found and fixed four
minor findings (ADR/plan wording, the S0 census reconstruction, test-cast hygiene) — see the close-out
for detail. Two camera-framing follow-ups are on the record, not blockers: a 1200 mm straight kitchen
framed too tightly and a 6000 mm one cropped at both ends by the default presets (geometry confirmed
correct by interactive rotation; a preset-tuning task, not scoped to a wave).

**Owner actions needed before this branch deploys:** the migrations `0005`/`0006` and the
`design_share_links` grant, previously listed here as owed, are **done** — migrations 1-6 and the
grant are now applied on production (`lemn-conf-v2`), the real preview branch
(`lemn-conf-v2-preview`), and staging (confirmed already current). This happened out of its originally
planned "preview then production" order, during the 7J visual-verification pass, because
`MIGRATION_DATABASE_URL` in `.env.migration.local` pointed at production all along — the `preview`
argument to `migrate`/`migrate:status` is currently a display label only, not a database selector.
The owner was informed mid-session and approved proceeding; net effect matches what was already owed,
just completed without a fresh go-ahead for the production step specifically. **No**
`VISITOR_ROTATION_SECRET` is needed (the wave that would have required it was reverted the same day it
was added). **New, not yet scoped:** the owner asked for a cleanup pass on this project's `.env*.local`
file layout, which is confusing enough to have caused the above — a follow-up task, not started. The
runner's own CI verdict is still outstanding for 7T, 7F4b, 7E4, 7E3a, 7E3c, 7E3b, 7I and now 7J alike —
one owner-dispatched `workflow_dispatch` of `ci.yml` settles all eight.

Last updated: 2026-09-24 — **M7 wave 7I is DONE** (mirrored right-hand L; a mirror that works on one
group). See the RESUME HERE entry under *What to do next* (the 7E3b entry below it is superseded,
kept for its detail) and the M7 row below. ~~**Next wave: 7J** (straight kitchens), then 7K, 7L, per
the recorded order and the owner's Q-7J-1 answer (one maximum, 6000 mm, per kitchen shape unless
7J's planning shows a real need for 6300 mm on a straight wall).~~ The runner's own CI verdict is still
outstanding for 7T, 7F4b, 7E4, 7E3a, 7E3c, 7E3b and now 7I alike — one owner-dispatched
`workflow_dispatch` of `ci.yml` settles all seven. Review the new leaf `panel.widthStepNoteRight`
(ro/ru), and note that left-hand kitchens' wall-B side words and width-step note now read the other
way — a correctness fix found while building the mirror, not a regression from it.

Last updated: 2026-09-23, later than 7E3c below — **M7 wave 7E3b is DONE** (a design opens only in its
owning browser). See the RESUME HERE entry under *What to do next* (the 7E3c entry below it is
superseded, kept for its detail) and the M7 row below. ~~**Next wave: 7I** (mirrored right-hand L),
then 7J, 7K, 7L, per the recorded order.~~ The runner's own CI verdict is still outstanding for 7T,
7F4b, 7E4, 7E3a, 7E3c and now 7E3b alike — one owner-dispatched `workflow_dispatch` of `ci.yml`
settles all six. **Owner actions needed before this branch deploys:** migrations `0005` and `0006`
must be applied to `lemn-conf-v2-preview` then production, followed by the grant on
`design_share_links` — **no** `VISITOR_ROTATION_SECRET` is needed (the wave that would have required
it was reverted the same day it was added) — see the RESUME HERE entry for detail.

Last updated: 2026-09-23, later still — **M7 wave 7E3c is DONE** (the private share link: create,
revoke, re-issue; `/[locale]/s/{token}`). See the RESUME HERE entry under *What to do next* (superseded
above, kept for its detail) and the M7 row below. ~~**Next wave: 7E3b** (a design opens only in its
owning browser).~~ The runner's own CI
verdict is still outstanding for 7T, 7F4b, 7E4, 7E3a and now 7E3c alike — one owner-dispatched
`workflow_dispatch` of `ci.yml` settles all five. **Owner actions needed before this branch
deploys:** migrations `0005` and `0006` must be applied to `lemn-conf-v2-preview` then production,
followed by the grant on `design_share_links` — see the RESUME HERE entry for detail.

Last updated: 2026-09-23, later the same day — **M7 wave 7E3a is DONE** (visitor identity and
resume: the `__Host-` cookie, migration `0005`, mint/resume/clear); see the RESUME HERE entry under
*What to do next* (superseded above, kept for its detail) and the M7 row below. Earlier text below
is kept as history.

Last updated: 2026-09-23 — **M7 wave 7E4 is DONE** (e2e and tooling off `/configurator/configure`);
see the RESUME HERE entry under *What to do next* and the M7 row below. The runner's own CI verdict
is still outstanding for 7T, 7F4b and now 7E4 alike — one owner-dispatched `workflow_dispatch` of
`ci.yml` settles all three. Earlier text below is kept as history.

Last updated: 2026-09-21. **Corrected 2026-09-11, later the same day: M6B merged to `main` via PR
#8 (`995ad03`), and M7 — Step 1, room and presets — is now in progress on branch
`m7-room-and-presets`.** ~~Wave 7A shipped at `8df0d49`; see the M7 row below and the *What is open
right now* / *What to do next* sections for the six open owner questions and the next wave.~~
**Corrected again 2026-09-11, later still: waves 7A (`8df0d49`) and 7D1 (`f5b4cd9`) have both
shipped, the owner has answered every follow-up question (F1–F7), and M7B is confirmed. See the M7
row below and *What to do next* for the next wave, 7D1b.** **Corrected once more 2026-09-11:
7D1b is DONE in implementation commits `f61c361` and `85091cc`; 7D2 is next. The branch-wide
`pnpm ci:local` passed on the frozen tree; close-out commit `1e96104` and every local M7 commit
through it are pushed to `origin/m7-room-and-presets`.** **Updated 2026-09-12: wave 7D2 is DONE at
`4133cdc`; the generated kitchen now composes through the command path from a planned shell, and
~~wave 7A2 is next.~~ ADR 0110's 2026-09-12 clarification settles the storage/core sequence, while ADR
0108 Amendment E corrects 7A2's coupled-room boundaries to the generator's 600 mm sink plus 600 mm
hob. Close-out is `2126d52`; every M7 commit through it is pushed to
`origin/m7-room-and-presets`.** **Updated 2026-09-13: wave 7A2 is DONE at `f97d621`, closed at
`6cde5ef`; 7E1 is next.** The owner-approved policy now carries the generated minimum kitchen,
validation and generation agree across the approved L range, and the odd-millimetre shell defect
found during the wave is corrected under ADR 0110 without changing its 200 mm usable-remainder
rule. The branch-wide `pnpm ci:local` and the pre-push rerun both passed in full; every M7 commit
through `6cde5ef` is pushed to `origin/m7-room-and-presets`. **Updated again 2026-09-13: wave 7E1
is DONE at `57f1e94`, closed at `160983d`; 7E2 is next.** The exact localized room route, its
URL-state boundary, the proxy allow-list and `/` → Step 1 now exist. The final `pnpm ci:local` and
the pre-push rerun both passed in full; every M7 commit through `160983d` is pushed to
`origin/m7-room-and-presets`. **Updated 2026-09-14: wave 7E2 is DONE at `470e5c9`, closed at
`8434e76`; 7F1 is next.** `createDesignCreationAttempt` mints and writes once per deliberate
selection, and the editor's back links and start-over now lead to `/configurator/room` with the
design's room. **Recorded separately, once it landed:** `pnpm ci:local` and the pre-push rerun both
passed in full — format, lint, typecheck, test, e2e, build, boundary, lockfile and SCA all PASS; e2e
**191 passed, 2 skipped** (5.4 minutes), unit/integration **4,196, 282, 3,059 and 2,704** tests
across their suites, all passing. `41181d8..8434e76` is pushed to `origin/m7-room-and-presets`,
local and origin both at `8434e76`. **One unexplained transient, on the record rather than
softened:** the first `pnpm ci:local` run for this wave reported `LOCAL CI FAILED: e2e`, and did not
reproduce — an e2e run alone immediately after was 191 passed / 2 skipped / 0 failed, and a full
`ci:local` re-run and the pre-push rerun were both green, three consecutive green runs against the
identical commit. The cause is unknown and was not diagnosed, because the first run was piped
through `tail -60`, which discarded the e2e output before it reached the log; port 4320 was
confirmed free before the re-run. Not called a flaky test or resolved on retry — see the 7E2
close-out in `milestones/done/M7-room-and-presets.md` for the full statement.
**Updated again 2026-09-14: waves 7F1 and 7F1-D45 are both DONE — 7F1 at `5d2ff54`** (five slices,
with the visual gate's D1–D3 fixed at `852df10`) **and 7F1-D45 at `8437c95`** (review fold `6682d8e`),
**which is where 7F1's D4 and D5 are closed. 7F1 closes on what it actually verified and names D4/D5
as 7F1-D45's — two waves, two records.** Step 1's room screen now writes the URL through a debounced
`router.replace`, derives its live sub-state from `useSearchParams()`, and flushes a pending write
before *Continuă* or *Înapoi* leaves. Verification on 7F1-D45: **203 test files, 3,034 tests, 0
failed**; typecheck, lint and whole-tree `format:check` green; a production-build measurement gate
whose five checks all passed (caret, `history.length`, the D4 repro, the departure flush, neither
button dead); adversarial QA with **19 deliberate breaks, 18 of which reddened a test**; one combined
logic + clean-code review with no blocker; and a closing **390 × 844 visual gate in both locales with
zero defects filed**, which also re-confirmed D4 and D5 closed in a production build. **`pnpm
ci:local` PASSED** — the script's own verdict line, `LOCAL CI PASSED — all gates green, safe to
push`, with **193 e2e tests in 5.7 minutes**, the new traversal spec among them. Those e2e tests ran
against `next dev`, not a production build — `playwright.config.ts:15` gates the production server on
`process.env.CI`, which `scripts/local-ci.sh` does not set. **CI is the only run that satisfies
criterion 23.** ~~**7F4 is next.**~~
**Updated 2026-09-15: 7F4 is two waves, and 7F4a is DONE** at `bf6901b` + `37f1ecb` + `6113176` +
`52504d1`, on `m7-room-and-presets` at HEAD `1afd65c`. **The generation algorithm has its first
production caller:** a tap on *Continuă* at 1B dynamically imports `@lemnaria/three-adapter`, borrows
a transient kit through a lease, runs `generateKitchen` once synchronously and draws frame 1F's five
rows. **1F is a dead end by design** until 7F4b hands off to the editor — the primary control stays
disabled reading *Se compune…* after the rows settle, and that is expected rather than broken.
Verified: web **210 files / 3,173 tests**, `three-adapter` **78 / 3,071**; typecheck, lint and
whole-tree `format:check` green; **adversarial QA, 45 tests, 19 deliberate breaks, 18 of which
reddened a test**; one combined logic + clean-code review, no blocker, three findings folded; a
**production-build visual gate at 390 × 844 in both locales** — criterion 14 across 16 elements,
criterion 15 across five layout states, no `line-through` on a *nu poate fi inclus* row, five
*Înapoi* round trips with the draft intact, `history.length` never moving, and **tap-to-rows medians
of 24–26 ms** (n = 10 each). ~~**`pnpm ci:local` has NOT been run for this wave and nothing is pushed —
both are pending, and neither is to be written as passed.**~~ **Corrected 2026-09-17: `pnpm ci:local`
was never run for this wave specifically, but the push half was stale — these commits had reached
origin by an earlier push this file did not record; see *What to do next* for the `b80ab97` discovery.**
**7F4b is next**, and it inherits the
seam this wave armed: a departure armed by the primary tap resolving after the customer has left 1F.
The four defects, the three findings that must survive and the stated limits are in the 7F4a
close-out in `milestones/done/M7-room-and-presets.md`; the M7 row below carries the short form.
**Updated again 2026-09-15: wave 7D3 is DONE — S1 at `03c98dc`, S2 at `97a4913`.** Generation composes
**a block of one to three full-height columns at wall A's free end — one `tall-oven-tower` innermost, up
to two `tall-pantry` outboard** — and the hob's base follows it (`base-hob-2drawer` with a tower,
`base-hob-oven` without). No catalogue row and no price-book row was added. **Two of the wave's own
acceptance criteria were found wrong at close-out and are struck in place in the milestone — criteria 8
and 9** — both describing the pre-E12 order with the tower outermost; **ADR 0110 Amendment E governs and
the code follows it**, so the criteria were stale and the code was not. **A relayed correction was itself
wrong once on the way to the record** (`runEnd − 950` for what is `runEnd − 1000`), so the corrected
figure was re-derived from an asserted test literal rather than transcribed. **The defect the wave exists
to prevent is invisible to production:** `generate-kitchen.ts:444` compares the placed body's width
against the planned width, which a centred fixed-width tower passes, so
`qa-7d3-tall-end-block.adversarial.test.ts:371` is **a load-bearing assertion and not redundant with
production code**. **E12.2's order is held by `tall-end-block.test.ts:173-179` and
`qa-7d3-tall-end-block.adversarial.test.ts:338-344` — not by `tall-end-composition.test.ts:239`**,
which was cited for it, derives both sides from `plan.bases` and would pass an inversion; corrected
before the close-out was written, with the full analysis in wave 7D4's punch list. **`pnpm ci:local` and the push are not claimed for
this wave either** — the pending state recorded for 7F4a above is unchanged. The full close-out, the
seven findings and the ADR 0118 obligation (commissioned, unwritten, not to be built) are in
`milestones/done/M7-room-and-presets.md`.
**Updated 2026-09-16: wave 7H is DONE across eleven commits, `7072930` … `a70efc1`** — the hashes are
the coordinator's and **were not verified by this pass, which had no shell**; `7b1f92c` is
corroborated inside the milestone file and the other ten are reported. **The 3D shell was
`4.2 × 3.4 m` for every customer** whatever room they entered; it now follows the design's room —
floor, both wall planes, backsplash and every seat — with tile repeats **re-derived to hold world
density constant**, a standing stage updated **in place** with nothing disposed, and three camera
presets derived from the **kitchen's height** and the field of view with **no room term**, which is
why they survive a 3900 mm ceiling. **Four deferrals are recorded with their triggers in ADR 0118's
shape and none is built for:** Q7H-7 (a preset showing part of a long wall is correct behaviour),
Q7H-8 (a marked body framed off screen at mobile is accepted), backlog 67 (tapping the warning moves
the camera — *"great to have"*, unscheduled; **relayed as backlog 66 and renumbered — 66 is the
tall-body gap, cited by number in ADR 0110 and ADR 0117**), and the near-black premise behind
**`MAX_ABSENT_CASING_PIXELS = 50`, not 15**, whose slack is earned by `MIN_CASING_PIXELS` 300 against
a control of 14, **~21× separation**. **The wave's real output is eight structural findings**, three
of which carry obligations: a canvas constant is now **a function of (room, rail state)**; the **95
shell tests all built a fresh shell**, so a defect on the **second** resize — the customer path —
passed 95/95, closed by new tests with **no `src/` change**; and **a property whose generator cannot
reach its own case is not testing it**, M7's second instance of that class. **The wall maxima are
unblocked** — **ADR 0120's Q-B is answered** and the ruled 6000 mm per wall is a policy-literal edit,
**not made here**. ~~**`pnpm ci:local` and the push are not claimed for 7H either**~~ — **corrected
2026-09-17: `pnpm ci:local` was never run for this wave specifically, but the push half was stale;
these commits had reached origin by an earlier unrecorded push, see *What to do next*.** The eleven
hashes and every test count in this paragraph are **reported, not verified**. Full close-out in
`milestones/done/M7-room-and-presets.md`.
**Updated again 2026-09-16: wave 7D4 is DONE across eight commits, `00152b8` … `6456a3b`** — the
hashes are the coordinator's and **were not verified by this pass, which had no shell**; two of the
eight are corroborated from inside the tree (`9daf757` by `tests/support/composed-run-baseline.ts`,
`9258fa3` as ADR 0121's measurement commit). **What shipped is one sentence:** the **preparation**
cabinet and **the first storage slot after the hob in the reading order** take `base-3drawer`, and
**every other storage slot takes `base-cabinet`** — a slot reached **by what composed it** and never
by its role or its width, both of which look as though they can answer and are wrong on 32.8 % and
14.9 % of placed rooms respectively **against output that is correct**. Measured over **211 551
placed rooms: `nonBuildIdDiff: 0`** — no position, width, remainder, drop decision or cut moved
anywhere — with **261 162 body changes, all `base-cabinet → base-3drawer`**, 200 751 on preparation
and 60 411 on composed slots, **zero on a block column and zero on the hob**; the post-hob slot
stands on wall A in **53 751 rooms (25.41 %)** and wall B in **6 660 (3.148 %)**, `wrongEnd: 0`
*(the coordinator's figures, reproduced independently by the logic reviewer, **not re-run by this
pass**; the wall split is corroborated in the milestone at D15.7)*. **Do not read this as a clean
wave.** It was **re-planned mid-flight when the owner replaced its central ruling** — *"is not like
one with drawers one with door… is not like in chess"* — so the storage **cycle** it was built
around ceased to exist before a line of it shipped. **Five defects were then found in the plan
itself, every one the coordinator's own:** criterion 6's enumeration missed `{base-3drawer}`
(**394 of 3 547 rooms, 11.1 %**); criterion 15 demanded a parity sample containing `base-panbank`,
which criterion 6 forbids and generation places nowhere — **unsatisfiable by correct output**;
criterion 13's must-not **contradicted criteria 1, 6, 7 and its own preamble**, the plan saying three
times to make the post-hob slot a drawer and once not to touch the assertion that denies it;
`generation-priorities.ts` cited **"ADR 0110 G12"**, a section that does not exist in that ADR; and
risk 21 named re-measuring a figure but not **re-capturing the baseline artefact** that
re-measurement invalidates. **And three in the wave's own tests, which matter more than the code:**
the parity suite **passed 15/15 with the wave's central rule deleted outright** (it selected storage
bodies by build id, and the preparation module now carries the drawer's id — the same sabotage now
gives **4 failed / 12 passed**); **two QA guards passed under the sabotage they existed to catch**,
because each asked whether an id equalled the constant the sabotage moves — **found by QA in its own
work**; and **one NUL byte made a test file binary to git**, so a **229-line diff (93 insertions,
136 deletions) was reviewed by nobody** and the repo-wide convention greps used as gates **stepped
over it and reported success**. All three are one family, now **ADR 0121**. **What is NOT proved is
on the record too**, from S4's F6: criterion 13's four non-oven clauses have no assertion; criterion
12 ships as *"exactly two required roles"* rather than the byte-identity it words, with no sabotage
against `approved-room-policy.ts`; criterion 2's wall-cut clause rides on the digest; criterion 21's
refused-upper clause had no mutation aimed at it; and criterion 15's two-front arm is unreachable
until 7D5. **Four obligations carry forward, and two of them have no owner, which is recorded rather
than papered over:** the false comment reason at `run-end-panel.ts:94-98` under ADR 0120 Amendment
D's run reading, and the widened clause in `qa-7d3-tall-end-block.adversarial.test.ts` whose pointer
to `drawer-rows.test.ts` ADR 0091 Amendment A requires and which is **not there** — **both owed by
7D5's first slice**; and **unowned**, `chooseWallCut` keyed on wall identity rather than width
(ADR 0120 C2) and the *"Perete A"* field copy, which Amendment D makes **more** load-bearing.
~~**`pnpm ci:local` and the push are not claimed for 7D4 either** — the pending state recorded for
7F4a, 7D3 and 7H above is unchanged.~~ **Corrected 2026-09-17: `pnpm ci:local` was never run for this
wave specifically, but the push half was stale for all four — see *What to do next* for the `b80ab97`
discovery.** Full close-out in `milestones/done/M7-room-and-presets.md`.
~~Currently in progress: M6~~, ~~now on branch
`wave/6r-control-shapes-and-strip-row`~~ ~~**now on branch `wave/6t-finish`**~~ **back on `main` at
`bdef351` — every M6 wave branch is merged**. ~~**Five M6 waves
remain: 6T, 6T2, 6W, 6V, 6X**~~ ~~**Corrected later the same day: six remain — 6T, 6T-a, 6T2, 6W, 6V,
6X.**~~ ~~**Corrected 2026-09-07: three remain — 6T2, 6V, 6X.**~~ **Corrected again 2026-09-07, at the
end of the day: none remain. All seven of the last M6 waves are merged to `main`** — 6T, 6T-a and 6W
at `857a29e`; **6T2** at `825ba43`; **6X and 6X-a** at `9f5a4f6`; **6V** at `c7c9743`; with two fixes
after, `88f06ba` (6V's two false criterion sentences) and `bdef351` (6X-a's unmeetable criterion).
**No open wave is not the same as a closed milestone**: what M6 still owes before it can be called
closed is listed in the M6 row below and under *What to do next*. **M6B — Internationalization is
now in progress on `m6b-internationalization`. Gate O1 closed on 2026-09-07 with the owner's 13-line
Romanian edit set (12 changed values and one whitespace-only line); the owner directed the corrected catalogue to be translated next and the
remaining milestone waves to follow. Russian is an unapproved agent draft until Gate O2.** **M6B
wave 6B-a is complete at `924d3c6` (implementation checkpoint `06da284`); its cross-wave i18n
gates and server/client `webglUnavailable` witness are green. 6B-b is complete at `d4f39f7`
(routing core `cf16427`; review repairs `d4cedb2`). 6B-c is complete at `1c8ad46` (typed-key repair
`a7c796a`; Playwright fixture `1a7dd97`). 6B-d is complete at `1fbd780`; ~~6B-e is next.~~**
**Corrected 2026-09-10: both are done. 6B-e is complete at `8fff684` and 6B-f at `2301e4f`** — the
last body copy has left `packages/configurator-domain`, which now publishes a `BodyLabel`
descriptor, and **`apps/web/src/content/ro.ts` is deleted**. ~~**6B-f2 is next.**~~ **Corrected again
2026-09-10, later the same day: 6B-f2 is complete at `edf2fc0` (owner-ruled copy trim `ff8114c`) and
6B-g at `cb66896`. 6B-h1's 26-file scope has collapsed to one line in one test file and is folded
into 6B-h2, struck in place in the milestone; ~~6B-h2 is next.~~** **Corrected once more 2026-09-10:
6B-h2 — the test sweep — is complete at `9863f33`, and ~~6B-i is next~~.**
**FINAL CORRECTION 2026-09-10, and it is the one to read: `6B-i` is complete at `87429ca` and
`6B-j` at `aff9a2c` — both on branch `m6b-internationalization`, and whether that branch has
reached `main` is not recorded here, because nothing this pass read says so — so *every M6B wave
has shipped and M6B's build scope is complete*. The
milestone is now blocked on **Gate O2 — the owner reads the Russian — which is the owner's and which
no agent may pass.** What the owner has to do is one thing, and it is the first bullet under *What is
open right now*.**
**AND ONE MORE, 2026-09-11 — the owner reviewed the built product, and it changes three things in
this file.** Six rulings came out of that review and are
[ADR 0107](decisions/0107-appliances-are-drawn-and-not-sold-and-a-language-is-named-in-its-own-language.md):
a **language dropdown** built for N locales because English is coming; **appliances are drawn, not
sold** (the breakdown was charging 12 000 for a free-standing fridge under a disclaimer that excludes
appliances); **no greyed offers** (ADR 0032 superseded); the colour **reset leaves the carousel**; a
**thinner selection highlight**; and **one figure treatment**, prefix regular and only the amount
bold. What changes here: **(1) ADR 0105's e2e split has shipped** at `b60f298`, so the second bullet
under *What is open right now* is spent and **after Gate O2 nothing remains but the push** — which
needs the owner's word, because the rebase rewrote this branch's history. **(2) The review round that
followed the rulings is the QA/review/visual round 6B-i and 6B-j never had**, so the coverage gap
recorded below is closed. **(3) Five rows of the Gate O2 review aid are stale**, one of them the F4
key itself; the corrections are in the first bullet under *What is open right now* and tabled in the
milestone. Romanian literals in
`apps/web/tests` went **104 → ~~34~~ 33** outside the copy lock, ~~**33 → 10** files~~ **33 → 8
files** on a re-scan that counts regex literals, 26 converted; `src` is
untouched and the golden manifest holds **303** hashes, unmoved. **The plan's *"96
`expect(x).toBe(ro.k)` tautologies"* was wrong in kind rather than in degree** — 97 assertions of
that shape exist and **none is unfalsifiable** — and acting on it would have deleted 97 working
assertions; see the M6B row below.
**AND ONE MORE, 2026-09-11 — Gate O2 closed.** The owner approved all 235 leaves of `ru.json` as
drafted; F6 (the decor names) is a standing re-open condition and F4 (`configure.localeMenu`) stands
as shipped. See the banner at the top of this file. A seventh owner ruling, ADR 0107 Decision 7,
settled the oven-tower-label question with no code change. e2e ran to completion for the first time
on this branch: **189 passed, 2 failed, 2 skipped, 5.5 minutes**; both failures were this milestone's
own rulings meeting stale gates, fixed and re-verified at `cec60b7`. **Only the force-push remains,
and the owner has explicitly authorised it.**
[ADR 0092](decisions/0092-hardware-prices-three-mechanisms-and-a-sink-carries-two-extras.md)
**Amendment C** opened a new wave **6T-a — one push-to-open predicate** on the owner's ruling that
push-to-open is a manufacturer cost and must be priced. ~~see *What to do next*, which also records
what a partially-implemented 6T is sitting in an unmerged worktree.~~ ~~**6T is now implemented,
adversarially QA'd and reviewed on `wave/6t-finish` — and still not merged to `main`**~~ ~~**Superseded
2026-09-07: 6T, 6T-a and 6W are all three implemented, adversarially QA'd and reviewed on
`wave/6t-finish`, which is green on all ten `ci:local` gates at `ca35b96` and is **ready to merge,
not merged** — the three reach `main` together per ADR 0092 decision 12**~~ **Superseded again the
same day: the three merged to `main` at `857a29e`, as one merge, exactly as decision 12 required**;
see *What to do next*.
**M5 wave 5E — the browser/mobile gate — remains open and unverified**; it does not block M6 and M6
started ahead of it by the owner's decision. **A new phase, M6B — internationalization — runs
immediately after M6 and before M7** (owner ruling, 2026-09-06); it is in the table below. Everything
else through M5B, M5 waves 5G/5H, and the adversarial-review remediation is shipped; find any phase's
detail in the table below, then follow its **Read** column.

## How to use this file

Find the phase you are asked to work on in the table below, then follow its **Read** column.

- **Done** → do not open the milestone document. Its plan is spent. What survives is in the ADRs and
  in the code; the archived plan is history, not instruction.
- **In progress** → read the milestone document. Its status header names exactly what is still open.
- **Planned** → read the milestone document when you start it, not before.

Business logic lives in **`docs/decisions/`**. Those records are the knowledge base — the durable
"why" behind the code. A milestone plan describes an intention at a point in time and goes stale the
moment it ships; a decision record does not. When the two disagree, the dated decision wins.

## Where the project stands

**M6B sequencing correction, 2026-09-07.** The long M6B table entry below preserves the planning
history, but its statements that Gate O1 is running and code waits for M6's formal close are
superseded. Gate O1 is closed with the owner's 13-line edit set in `messages/ro.json` (12 semantic
value changes and one whitespace-only line). Translation of
that corrected catalogue runs first; 6B-a through 6B-h and the rest of 6B-i follow; ~~Gate O2 then
stops the phase before 6B-j and close-out~~. See ADR 0095 Amendment A and the milestone's *Owner
sequencing correction*.

**Sequencing deviation, recorded 2026-09-10 rather than smoothed over: 6B-j shipped before Gate O2,
not after it.** The sentence struck above, the wave table's row order and the milestone's own *Risks*
(*"Nothing is schedulable through O2"*) all place the gate ahead of 6B-j; the wave landed at
`aff9a2c` with the gate still open. The wave table's own **Depends on** column asks only for 6B-i,
which was met, and 6B-j changes no wording — so the deviation is against the ordering prose rather
than against a dependency.

**The authority is the owner's**, 2026-09-10: *"do everything that you can to finish the milestone
scope then i will check"*, and *"focus on developing more, then I will focus on testing"*. Building
6B-j ahead of O2 is that instruction carried out. **The engineering argument is the coordinator's
own and it is why the direction was safe, not the permission for it**: Gate O2 reviews Russian
*wording* and 6B-j contains none — three lint rules, a package-boundary test, a prose sweep and a
written convention, none of which depends on whether the Russian is approved. **Said plainly rather
than defensively:** the plan's sentence is stronger than *"nothing wording-dependent"*, and on its
letter this departed from it. **Gate O2 itself remains unpassed and untouched — no agent has ruled on
any Russian string and the milestone is still blocked on it.** A wave that ran early by direction is
not a gate that was bypassed, and this record must not read as the second.

What it costs is bounded and worth stating: 6B-j's acceptance criterion asks
for `pnpm lint` and `pnpm ci:local` green *"on the tree as it stands after 6B-i"*, and it is — but if
Gate O2 returns Romanian edits, the allow-list and the convention were paid against a tree that then
moves.

**A second, related gap, and it is a coverage gap by the same direction rather than an oversight:
6B-i and 6B-j shipped verified but not reviewed.** ~~It is open.~~ **Closed 2026-09-11, and left
standing rather than deleted because it was real for a day:** the owner's review round of
2026-09-10/11 ran adversarial QA, logic review, clean-code review and a visual pass over the built
product, and that round **is** the coverage these two waves were owed — it is what found the language
menu's Tab guard closing on `keydown`, `endonymOf`/`flagOf` failing open under `next dev`, and the
camera resetting on a language switch. The `/ru` visual pass named below as missing has happened; the
one thing still pinned by tests alone is that a shared `/d/{id}` link survives a language change.
From 6B-i onward the automatic gates were run —
typecheck, lint, whole-tree `format:check`, the full suite — and the **QA, review and visual agent
rounds were dropped**, on the owner's *"focus on developing more, then I will focus on testing"*. The
owner intends to test them. **What that leaves specifically unverified is worth naming, because it is
the first thing a person should try: the language switcher's click-through in a browser** — that it
changes language, keeps the design being edited, and survives a shared `/d/{id}` link. All three are
pinned by tests; none has been watched happen. There is **no `/ru` visual pass** for 6B-i.

| Phase | Status | Read |
| --- | --- | --- |
| M0 — Foundations | **Done** (closed 2026-08-24, partially superseded) | No — `milestones/done/` |
| M1 — Scene port and fidelity gate | **Done** (closed 2026-08-25) | No — `milestones/done/` |
| M2 — Void engine, picking, persistence | **Done** (closed 2026-08-25) | No — `milestones/done/` |
| M3 — Insert, remove, swap, client write path | **Done** (closed 2026-08-26) | No — `milestones/done/` |
| M4 — Editor panel and shell | **Done** (closed 2026-08-26 — one criterion unmet by design, ADR 0024) | No — `milestones/done/` |
| M5 — Width editing, and depth as a derived quantity | **In progress — 5E is the only wave open.** 5A–5D2c, 5F, 5G, 5H all shipped | Yes — `milestones/M5-*.md`, and ADRs 0028–0041, 0052, 0053 |
| M6 — Price bar and global settings (incl. cabinet depth control) | **In progress —** ~~13 of 25 tracked waves DONE~~ ~~corrected 2026-09-05: 13 of 36 wave-table rows are DONE, counted directly~~ ~~corrected again 2026-09-05: 23 of 38 wave-table rows are DONE, counted directly~~ ~~corrected again 2026-09-06: 24 of 38, wave 6U closed~~ **corrected again 2026-09-06: 27 of 38, waves 6J-c, 6J-d and 6N-0 closed** — two rows added for 6K-g and 6K-h (real waves with full plans and shipped commits that had never had a table row) and ten more rows reconciled against `git log`: 6K, 6K-c, 6K-d, 6K-e, 6K-f, 6K-g, 6K-h, 6K-j, 6Q and 6Q-c, all closing 2026-09-05 (see *What to do next* below for the full recount and its arithmetic). On branch `m6-price-and-global-settings`: 6A (`6c1f830`), 6H (`4afda06`), 6A3 and 6B2 (`eb9ba03`) shipped 2026-09-03; 6C (`194405b`) and 6D (`a5e161f`) shipped 2026-09-03 but only received their DONE marker this pass — a documentation gap, not new work; 6E (`b558e28`), 6G (`3e546d1`), 6I2 and 6M (merged at `ce77171`) shipped 2026-09-03/04; 6S (`280daa4`, `a2bff48`), 6J (`c8ba3af` 6J-a, `a68482d` 6J-b) and 6P (`38268b5`) shipped 2026-09-04. **6K's whole family closed 2026-09-05**: 6K-a and 6K-b (`30c3bcb`/`4dc08e0`/`30d419b`/`e664e33`, 2026-09-04), 6K-c (`56b6815`), 6K-d and 6K-e (one commit, `d4e58a4`), 6K-f (`827e1e1`), 6K-h (`e90ccc8`), 6K-g (`52e3c70`), 6K-j (`151429f`) — which also closes 6Q, via 6Q-a (`9e9d54e`), 6Q-b (`59f8669`) and 6Q-c (`14cef90`). **6U closed 2026-09-06, `38d5cad`** — ADR 0087's hob-seat fix (the front clearance is now derived, not a literal); ADR 0087 carries a 2026-09-06 amendment recording the hob's own 510 mm geometric floor, found by 6U's QA and unreachable today because `requireDeclaredCabinetDepthMm` refuses below 520. **6J-c, 6J-d and 6N-0 closed 2026-09-06** — `2bdd923` (6J-c), `cf53e8e` (6J-d + 6N-0), `b4d93c7` (6J-d's D1 fix), merged to `main` at `e7eba07`; see *What to do next* below for what these waves cost. ~~Open: 6K-i (ADR 0079's finding, unadjudicated), 6N-a, 6R, 6T.~~ **Corrected 2026-09-06: 6K-i, 6N-a, 6R and the new 6R-b are all DONE — see the recount at the end of this cell. Open: 6T, 6T2, 6W, 6V, 6X.** **Certified 2026-09-05** (`59f8669`): 6A4, 6B (CERTIFIED); 6A2, 6L, 6I
(CERTIFIED WITH FINDINGS) — see *Where the project stands*'s certification note below. 6F is superseded by ADR 0071's 6P–6R; 6N-b and 6N-c are dropped, 2026-09-05, owner ruling. **Corrected again 2026-09-06: 31 of 44 wave-table rows are DONE, counted directly — and the denominator moved as well as the numerator.** The table is **44 rows**, not the 38 counted 2026-09-05: six were added since by ADRs 0090–0094 (6J-d, 6R-b, 6T2, 6W, 6V, 6X), each citing its own record in the row. The four closing this pass, all on branch `wave/6r-control-shapes-and-strip-row`: **6R and 6R-b** (`aa6ad9e`, one commit — three control shapes, six decors, the adapter's total finish table, and ADR 0094's own full-width settings row on desktop), **6K-i** (`deb237f`) and **6N-a** (`7ad15e1`), the last two implemented in agent worktrees a day earlier and merged here, with four review findings closed at `1116ae9` (all test-strength, no production change). Arithmetic, so it can be checked rather than trusted: 31 DONE + 5 CERTIFIED (6A2, 6A4, 6B, 6I, 6L) + 3 not-shipping (6F superseded, 6N-b and 6N-c dropped) + 5 open (6T, 6T2, 6W, 6V, 6X) = 44. **Two of those rows were materially wrong in this file until this pass** — 6K-i was called *"genuinely unstarted — no commit, no plan section"* when it had both, and 6N-a was listed as simply open when it was finished; see *What to do next* for the cause. **Corrected again 2026-09-06, later the same day: the wave table is 45 rows, not 44, and six waves are open, not five.** ADR 0092 **Amendment C** opened **6T-a — one push-to-open predicate** (tier Full, gated on 6T), counted directly in the milestone file's table at rows 6T-a and its neighbours. The parts of the arithmetic are otherwise unmoved: 31 DONE + 5 CERTIFIED (6A2, 6A4, 6B, 6I, 6L) + 3 not-shipping (6F superseded, 6N-b and 6N-c dropped) + **6** open (6T, **6T-a**, 6T2, 6W, 6V, 6X) = **45**. ~~**6T itself is neither DONE nor open**: it is implemented, adversarially QA'd and reviewed on branch `wave/6t-finish`, and that branch has not reached `main` — recorded as **implemented-and-unmerged**, which is the state this file's own *Keeping this file honest* rule requires for a commit that exists outside `main`~~ **Corrected 2026-09-07: 34 of 45 rows are DONE, and the denominator did not move.** The three closing this pass are **6T** (`0d0ee61`, QA `88f85e2`, `e9ab7b2`), **6T-a** (`0a9ce1a`, QA `fb127b8`) and **6W** (`1d6fc7e`, QA `ca35b96`), all on branch **`wave/6t-finish`**, gated together at `ca35b96` and **ready to merge rather than merged** — the three reach `main` as one merge per ADR 0092 decision 12, so until that merge they remain **implemented-and-unmerged** under this file's own rule. Arithmetic, so it can be checked rather than trusted: 34 DONE + 5 CERTIFIED (6A2, 6A4, 6B, 6I, 6L) + 3 not-shipping (6F superseded, 6N-b and 6N-c dropped) + **3** open (**6T2, 6V, 6X**) = 45. Their close-outs — what shipped, the verification actually performed, the two owner inputs they promoted and 6W's unmet criterion 4 — are in `milestones/M6-price-and-global-settings.md`'s own sections for the three waves; read them there. **Corrected again 2026-09-07, at the end of the day: 38 of 46 rows are DONE, no row is open, and the denominator moved by one — ADR 0093 Amendment A §6 added the 6X-a row after the 45 was counted.** The four closing this pass, each merged to `main` in its own merge: **6T2** (`825ba43`), **6X and 6X-a** (`9f5a4f6`), **6V** (`c7c9743`); and 6T, 6T-a and 6W stopped being implemented-and-unmerged at `857a29e`. Arithmetic, so it can be checked rather than trusted: 38 DONE + 5 CERTIFIED (6A2, 6A4, 6B, 6I, 6L) + 3 not-shipping (6F superseded, 6N-b and 6N-c dropped) + **0** open = 46. **M6 is not therefore closed, and the difference is the point of this row:** three things are outstanding — **6V's CI runner artefact** (its last criterion asks for runner evidence and every figure on record is a local run), **six open owner inputs** (below, under *What to do next*), and **6W's criterion 4**, met in code under an architect's interim and not with the owner's words. Each wave's close-out in `milestones/M6-price-and-global-settings.md` carries what shipped and the verification actually performed; read them there rather than through this cell | Yes — `milestones/M6-*.md`, and ADRs 0055–0094 |
| M6B — Internationalization (Romanian is the source, other locales are translations) | ~~**BLOCKED ON GATE O2, 2026-09-10 — every wave has shipped, the build scope is complete, and the milestone is waiting on the owner's Russian review. No agent may pass that gate.**~~ **GATE O2 CLOSED, 2026-09-11 — the owner approved all 235 leaves of `ru.json` as drafted** (*"russian I checked looks ok, if in future I will found something to fix I will do this."*); F6 (the eight translated decor names) is a standing re-open condition rather than a closed item, and F4 (`configure.localeMenu`) stands as shipped; **only the push remains, and the owner has explicitly authorised it. Read the first bullet under *What is open right now*.** **The owner reviewed the built product on 2026-09-10/11 and gave six rulings — [ADR 0107](decisions/0107-appliances-are-drawn-and-not-sold-and-a-language-is-named-in-its-own-language.md), with three of them recorded at the records they change ([ADR 0032](decisions/0032-an-entry-that-does-not-fit-is-shown-disabled-with-its-reason.md)'s *Superseded*, ADR 0099 Amendment D, ADR 0104 Amendment A).** The round that followed found **ten items, all ten described** in the milestone's *The owner's review of the built product*, and **three were the coordinator's own**: the figure ruling reached **two of four** surfaces under a commit titled *"both surfaces"*, the desktop prefix rendered larger than the price, and **the test written to catch that drift used `RegExp.exec` — first match only — so a media-query override was invisible to it**. Two guards failed open and both were found by **mutation rather than by reading**: Tab closing the language menu on `keydown` instead of `focusout` left **510** tests green, and deleting `buildableWidthSpanMm` left all **2,445** web tests green while two informative sentences silently degraded — the second found **independently** by QA and by the logic reviewer. `endonymOf`/`flagOf` **failed open in `next dev`** — correct under `tsc` (`TS2741`), but the dev server erases types, so both returned `undefined` and drew a menu row with a right href, no flag and no label, which is verbatim what `locale-flags.tsx`'s own comment says it exists to prevent. Switching language **reset the camera**, because `presetId` was `useState` under `app/[locale]/…` and the segment change remounts the subtree; it has its own store now, deliberately not design state. **One reported defect was not one**: the language trigger measures 46 × 25, but that is the painted box and `getBoundingClientRect` never includes a pseudo-element — the 44 px hit area was already there and already asserted. Two more of the ten are documentation contradicting code: a warning repeated in **three** files claimed a zero-amount rule would mark the **melamine** row *nu este inclus* — it cannot, that row reaches `describeRowAmount` — while the real exposure, a zero-priced **manufacturer cabinet**, was found by mutation and is held by one case (`price-breakdown.adversarial.test.ts:447`) and by no row the shipped kitchen contains; and `ci.yml`'s `workers` paragraph still argued against parallelism *"one shared Neon database"* directly under the matrix that now runs two legs against it — **verified safe twice, independently** (no DDL, no global row count, cleanup by self-minted id), and the file now says so. **Process, recorded rather than smoothed:** the coordinator broke the tree-freeze rule twice in one hour, and the lesson — a visual verifier owns the tree exclusively, and a reviewer judges against `git show HEAD:` — is written into `best-practices/browser-and-visual-qa.md`. Verification at hand-off: HEAD `4f3c808`, tree clean, **9,565 tests green** (the coordinator's figure, not re-run by the documentation pass). **~~In progress~~ — Gate O1 closed; 6B-a DONE 2026-09-08 at `924d3c6` (implementation checkpoint `06da284`); 6B-b DONE 2026-09-09 at `d4f39f7` (routing core `cf16427`; review repairs `d4cedb2`); 6B-c DONE 2026-09-09 at `1c8ad46` (typed-key repair `a7c796a`; Playwright fixture `1a7dd97`); 6B-d DONE 2026-09-09 at `1fbd780`; ~~6B-e is next.~~** **Corrected 2026-09-10: 6B-e DONE at `8fff684` and 6B-f DONE at `2301e4f`; 6B-f2 is next — see the end of this cell.** next-intl 4.14.2 and parser 3.5.17 passed the compatibility gate behind a typed request/routing seam; a `webglUnavailable` namespace renders through both server and client paths. The copy-lock, catalogue-parity and golden-output gates are in place. The golden corpus has **282 fixtures: 95 static, 49 functions/17 families, 40 rejection/34 codes/37 keys, 98 catalogue/16 entries.** QA Q1.1 (P1) fixed the generated declaration false positive; post-fix logic (**3/3**) and clean-code (**P1**) re-review resolved their findings, and security review passed. Final `pnpm ci:local` evidence is recorded in 6B-a's milestone section: all gates green, including domain 3316, web 1702 passed/4 skipped, E2E 111 passed/1 skipped (112 total), Next build 6/6 static pages, and boundary/lockfile/SCA PASS. The initial sandboxed attempt was blocked only by bind `EPERM` and audit DNS; the unrestricted full run passed. 6B-b local evidence closed at **58 focused unit tests across 7 files**, coordinator production-mode Playwright **7/7** plus exact production nonce **1/1**, and green web typecheck/build/lint/pre-commit; independent QA before fixes recorded **55 passed** and browser **7/7**, and final logic, clean-code and security reviews were **PASS**. Its fixes removed private redirect overrides, added shared-design identity and strict case-variant CSP-404 regressions, corrected the SSG nonce environment assertion, clarified scene-shot development/production behavior, and cleaned up the WebGL helper, React element guard and route comments. No 6B-b CI or push evidence is claimed. 6B-c resolves all **94 static leaves** from the active locale. 6B-d moves `configure.step` and all **17 interpolated families** to typed ICU resolution through the active locale, deletes the legacy `content/ro` module, applies the owner-ruled Romanian CLDR zero form, and adds a shared ICU-AST authored-literal guard. Its initial QA and review findings were all repaired; final QA recorded web **1,760 passed / 4 skipped**, and final logic and quality review passed. Final unrestricted `pnpm ci:local` passed with domain **3,316**, persistence **122 passed / 86 skipped**, adapter **2,853**, web **1,760 passed / 4 skipped**, E2E **117 passed / 1 skipped**, Next build **9/9**, and format/lint/typecheck/boundary/lockfile/production SCA PASS. The approved Romanian and drafted Russian catalogues, generated declaration, copy lock and **282** golden hashes remained unchanged. Russian remains an unapproved agent draft until Gate O2. **6B-e DONE 2026-09-10 at `8fff684`**, replayed onto `main` with 6B-a…6B-d: the **35** refusal codes across 38 catalogue keys, with `resolveRejection` resolving the descriptor. **6B-f DONE 2026-09-10 at `2301e4f`** — the label descriptor. `packages/configurator-domain` publishes a `BodyLabel` (an `entry` arm carrying a catalogue entry id, a `bodyKind` arm, a `withDoors` wrapper — **16 entry arms, 13 kind arms**) and `resolveBodyLabel` / `resolveBandLabel` in `apps/web/src/i18n/content.ts` resolve it against `messages/ro.json` and `ru.json`; **`apps/web/src/content/ro.ts` is deleted**, the pre-Gate-O1 module that had diverged from the catalogue in **32 leaves** (*corp* against the owner-ruled *dulap*). **31 of the 300 golden hashes moved**, every one a rendered word rather than a key restructuring: the copy lock and both message files are byte-untouched, so each moved hash is the owner's Gate O1 ruling at `3564c7c` reaching the screen for the first time — the wave's *"no hash moves"* criterion was false and is struck in the milestone file. Verified at the commit: **9,323 tests green** (domain **3,752**, persistence **282**, three-adapter **3,031**, web **2,258**), with lint, typecheck and whole-tree `format:check` clean. The **282** golden figure above is 6B-a's corpus count and is superseded: the manifest holds **300** hashes as of `2301e4f`, read directly from `apps/web/tests/i18n/golden-output-hashes.ts`. **What the wave found is the reusable part and it is recorded in the milestone file, not here**: four gates were reporting success while measuring nothing, three of them behind comments asserting a protection that did not exist, and none was found by running tests. Russian remains an unapproved agent draft until Gate O2. **6B-f2 DONE 2026-09-10 at `edf2fc0`, with the owner-ruled copy trim at `ff8114c`** — the price book's prose and the palette's names. `TierIdentity` and `AccessoryRule` gained optional `nameKey`/`descriptionKey`; `name`/`description` **stay required and stay the fallback**, so a dashboard-authored row still renders. **14 keys, not the planned 16: 6 name and 8 description** — *Hettich* and *Blum* carry **no `nameKey`**, because they are brand names and [ADR 0106](decisions/0106-the-price-books-display-prose-publishes-descriptors-and-the-book-keeps-the-tier.md) decision 1's *"the key wins when present"* makes authoring no key the correct way to say a name must not be translated. The palette's **8** Gate O1 `finish.*` leaves, authored long ago and read by nothing, are now wired through `content.finishName` and **`PaletteEntry.name` is deleted**; there is no palette `nameKey`, because it would have been `finish.${entryId}` verbatim for all eight — a second identifier for one fact — and decision 2's fallback does not transfer to a closed union no dashboard authors. A **third** Romanian surface the plan did not name was found and fixed: `panel/panel-model.ts`'s per-cabinet finish chips. **What its QA caught is 6B-f's failure one layer up**: the wave's own tests swept the resolvers in isolation and never touched a surface, so reverting the three call sites put Romanian back on the `/ru` settings sheet, on ADR 0104's pill and in the breakdown **while all 2,275 web tests stayed green**; the replacement reads described surfaces under a Russian translator with expectations taken from `ru.json` rather than through the resolver. `ff8114c` trimmed three leaves that stated an amount or an earning rule in prose; **ADR 0106 Amendment A** carries the ruling, the three leaves and the enforcement gate it assigns to 6B-j — read it there. **6B-g DONE 2026-09-10 at `cb66896`** — the money seam, and **its title is misleading**: *"MDL stops being a literal suffix"* does not mean *use `Intl`*. Measured on this runtime, `Intl.NumberFormat("ro")` renders 143000 as `"143.000"`, `"ro-MD"` renders the currency as `"L"`, and `"ru"` groups with U+00A0 — all three contradict the shipped figure and the mockups. Only the **join** moved: `` `${amount} ${PRICE_BOOK_CURRENCY}` `` became `price.amountWithCurrency` = *"{amount} MDL"*, and the ASCII separator stays a product constant. The wave reports **300 golden hashes became 303 — added, none moved**, and the `ro` binding renamed at **18** sites (the plan said 17), deliberately skipping `tests/support/romanian-content.e2e.ts`, whose `ro` is Romanian-only by construction and therefore already truthful. **The hole reviewers found:** `RULED_CURRENCY_CODE` re-spells `"MDL"` rather than importing it — sound for the *negative* sweep, where a book-derived regex would chase a changed value and let a stale module literal through, but it had been over-generalised into skipping the *positive* check, so setting `PRICE_BOOK_CURRENCY` to `"EUR"` compiled, left every test green and rendered `43 000 MDL` for a EUR book. Both spellings now stand with the asymmetry written up, so a later reader does not make them consistent and restore the bug. **Three more gates claimed more than they held**, continuing 6B-f's theme: a fourth copy of the catalogue tree-walk had diverged from the two it came from (returning `[]` where they `throw`, so *"exactly one leaf carries the currency"* silently skipped array leaves); a guard named *"lets no module write the currency"* is line- and quote-scoped and misses a JSX text node and a CSS `content` declaration, so the **name** changed and the regex did not; and two files covered one seam with duplicated fixtures. **A citation was wrong in three places and is corrected**: nothing rules which module the currency constant lives in — ADR 0062 mentions neither the word nor the code, and [ADR 0001](decisions/0001-initial-product-and-stack.md) decision 4 is what makes the currency MDL. **Verified on the committed tree: 6B-f2 at `edf2fc0` (and unchanged at `ff8114c`) 9,374 passing** — domain 3,770, persistence 282, three-adapter 3,031, web 2,291 — **and 6B-g at `cb66896` 9,397 passing** — domain 3,770, persistence 282, three-adapter 3,031, web 2,314; lint, typecheck and whole-tree `format:check` clean at both. **6B-f2 left `golden-output-hashes.ts` byte-identical** (SHA-256 `7e3a863…b92adc`, still 300), measured rather than assumed, because 6B-f's plan asserted the same thing and was wrong by 31; 6B-g then added three fixtures for the new leaf and moved none. **The visual pass ran on both locales at 1440x900 and 390x844**, and its load-bearing evidence is a **codepoint census, not a screenshot**: `101 000 MDL` reads `49,48,49,32,48,48,48,32,77,68,76`, so both spaces are U+0020 and never U+00A0 — which is exactly what an `Intl` leak would produce and what no picture can distinguish. The currency appears exactly twice per page, no `L`, no raw placeholder; 30 breakdown rows carry no currency by design and the included rows read *inclus* / *включено*. **Declared not verified: the overflow warning**, unreachable on the default kitchen, which has no free space to widen into. **6B-h1 is struck and folded into 6B-h2, 2026-09-10** — the plan's *"26 files carrying Romanian literals"* was measured before 6B-f2 and 6B-g existed, and those waves plus 6B-e and 6B-f swept it as a side effect of moving the copy. Measured today, excluding comments: `configurator-domain/src` **1** file (`pricing/sample-price-book.ts`, 10 lines), `configurator-domain/tests` **1** file (`tests/commands/minimum-width.test.ts`, 1 line), `three-adapter` src and tests **0**. The 10 in the price book are **not debt** — they are the `name`/`description` fallbacks ADR 0106 decision 2 deliberately keeps required, and removing them would break the ADR. So 6B-h1's residue is one line, folded into 6B-h2, whose own 48/126/96 web figures are re-measured before that wave starts for the same reason. Russian remains an unapproved agent draft until Gate O2. **6B-h2 DONE 2026-09-10 at `9863f33`** — the test sweep. Romanian literals in `apps/web/tests` went **104 → 34** outside the copy lock, across **33 → 10** files, with **26 converted**; `apps/web/src` is untouched and the golden manifest holds **303** hashes, **unmoved**. Verified at the commit: **9,395 tests green** — domain **3,770**, persistence **282**, three-adapter **3,031**, web **2,312** — with lint, typecheck and whole-tree `format:check` clean. **The finding that matters most is a plan claim that was wrong in kind, not in degree.** The plan sent this wave to purge **96 `expect(x).toBe(ro.k)` tautologies**; measured, there are **97 assertions of that shape and none of them unfalsifiable** — **0** genuinely unfalsifiable, **49** weak but real (they pin the key, not the wording) and **48** discriminating through a `not.`, a parameterised key or a state-driven key selection. Settled **by mutation rather than by reading**: `content.panel.done` → `.remove` turns a test red, and repointing `configure.overflowWarning` → `configure.loading` turns **seven tests across five files** red. **Acting on the plan's word would have deleted 97 working assertions.** It is struck in place at the milestone's *Re-planning against the rebased tree* item 8, and it is **the sixth false claim recorded against this milestone's plan — the only one where the number held and the characterisation did not**. **The test-side `ro` rename has zero scope**, checked rather than assumed: every test binding is built from `ro.json` with `locale: "ro"` hardcoded, so none can hold a non-Romanian catalogue and the name is true where it stands; 6B-g's argument does not carry over. **8 assertions deleted, 7 added, two `it` blocks removed**, and QA verified no coverage was lost by walking the chain that replaces each deleted pin — production value = resolver leaf (`content.test.ts`, both locales, **not** behind the lock) → resolver leaf = `ro.json` leaf (the golden divergence check) → `ro.json` = the approved corpus (the copy lock) — **breaking each link in turn to confirm it fires**. **The copy lock is now the sole independent gate on Romanian wording**, and that is load-bearing enough to state plainly: the golden manifest sits **behind** `expectApprovedRomanianCopy`, so a reworded leaf trips the lock and the manifest never runs — a deliberateness checkpoint *downstream of approval*, not a second detector. Probed: the lock catches a changed value, a whitespace-only edit, an added key and a removed key; it does **not** catch a reordering, **which is correct**, because nothing renders from key order. **A comment that was false before this wave touched it**: `aud-006` claimed its case pinned that the note the depth control ships is *this* leaf — it never did, since mutating the model's leaf leaves that case green and fails `cabinet-depth-control.test.ts` instead. Rewritten to lead with what the case does **not** claim and to name the three places ADR 0100 decision 5's copy/coefficient coupling actually lives. **Two entries struck from 6B-j's allow-list before that wave inherits them**: a positive substring claim justified as though it were a negative one, and a metrics fixture that is not copy at all. **And 6B-j inherits a named requirement that came from this wave's own error: its lint rule must scan regex literals.** One of the 17 retained literals is Romanian inside a regex — `hardware-tier-reconciliation.test.ts`'s `/incluse? în preț/i` — and it was missed because this wave's tree scan read only `"…"` and `` `…` ``, which is how the plan's stale *"26 files"* came to be "corrected" to an equally wrong **2**. Whether 6B-j's two probed selectors already reach a regex literal is **unmeasured**; that wave's punch list now carries it as item 6. **What remains unswept, measured per file rather than left as a count**: ~~34 literals across 10 files, 17 of them deliberate~~ **33 literal lines across 8 files — 21 of them inside three whole-file exemptions** (`price/price-breakdown-copy.test.ts` 15, `i18n/golden-output-fixtures.ts` 4, `support/ruled-price-copy.ts` 2) **and 12 per-line annotations** across four test files plus the `top-bar` e2e metrics fixture. The re-scan counts regex literals, which is the whole of the 34-versus-33 difference, and the implementer's *"17 deliberate"* counted annotated **sites** and no whole-file exemption at all — the two figures were never meant to reconcile. **So the acceptance criterion's deviation is smaller than a bare count suggests: 21 of the 33 are structurally exempt rather than unswept.** **6B-j's allow-list must therefore support both shapes** — file-level and line-level — or fifteen bare `eslint-disable` comments land in the copy test alone. **6B-i DONE 2026-09-10 at `87429ca`** — the second locale. `/ru` already rendered end to end; what was missing was **the way in**. The `RO` chip was a static `<span>` with a decorative caret — a control that looked like one and did nothing — and it is now a **link to the other locale at the current locale-free path**. A link rather than a popover for three reasons, all recorded in the wave's section: the mockups draw the chip **closed in every frame** and never open one, so a menu would be chrome the reference does not declare; with two locales the entire choice is *"the other one"*; and a locale here **is** a URL, so an anchor gets focus, keyboard and no-JS activation without inventing any of the three. `use-locale-switch.ts` **throws rather than first-matching** when there is no single other locale, and a test pins `routing.locales` at two, so a third locale reopens the menu question loudly instead of silently picking one. One new leaf, `configure.localeSwitch`, in both catalogues and copy-locked. **The pseudo-locale is a transform over a real catalogue, not a third locale**: ~40% padding with accented look-alikes, deciding what is text by **ICU brace-depth parity** so an argument spec is never mangled; never in `routing.locales`, off in production with no opt-in, and **consumed** — by the price-bar and overflow-warning layout tests and by its own suite over all **235** leaves, which is recorded because a pseudo-locale nothing runs is decoration. **The defect this wave found is the milestone's worst.** All **five** Russian plural leaves declared Romanian's `one`/`few`/`other`; Russian CLDR needs **`many`**, so **every Russian count of five or more fell through to `other` and read wrong**. What makes it worse than an oversight: **the parity gate was requiring it** — it compared branch lists between locales and demanded they match, so **correct Russian would have failed the gate**. That is a category beyond the four dead gates already recorded against this milestone: not a gate that measured nothing, but one that **enforced the defect and would have rejected the fix**. It now asserts each locale's own CLDR categories and compares bodies only for the categories the two languages share; ADR 0095 **Amendment D** records the narrowing. The repair is **purely additive**, so no reachable sentence moved. Manifest **303 → 304, one added, none moved**. Verified at the commit: **9,427 tests green** — domain **3,770**, persistence **282**, three-adapter **3,031**, web **2,344** — lint, typecheck and whole-tree `format:check` clean. **A plan figure that measured false, again**: the plan says *"219 leaves"*; `ro.json` held **234** before this wave and **235** after. **6B-j DONE 2026-09-10 at `aff9a2c`** — the re-drift gate: **three lint rules**, a package-boundary test **extending** `pricing-seams.test.ts`'s existing sweep rather than adding a second walker, ADR 0106 Amendment A's inherited prose sweep, and the written convention in `docs/best-practices/engineering-conventions.md`. **Every rule was proved by landing a violation and observing the red** — the rule / violation / message table is in the commit body — and that is recorded because a rule described but not falsified would have been this milestone's **eighth** instance of prose outrunning code. **Two of the rules exist because a scan was wrong, and both errors have the same shape**: a stale plan number corrected with an incomplete new one. **Regex literals** — a Romanian string lives inside `/incluse? în preț/i` and the scan read only quoted strings and template literals. **Cedillas** — Romanian ș and ț have **two encodings**, U+0219/U+021B with comma below and U+015F/U+0163, the *Turkish* cedillas, in legacy text; the character class held only the first, so **19 characters across five files were invisible and the reported "33 remaining literals" was really 54** (21 file-level + 33 site-level). **The allow-list carries two shapes**: **5 file-level** entries, one of them **narrowed by syntactic position** rather than exempted so ADR 0106 decision 2's required fallbacks stay legal while the rest of the price book is still swept, plus a **5-entry decorative-glyph table**; and **25 site-level** entries across **13** files, whose reasons are wave 6B-h's in-place annotations carried over rather than written fresh. **Reach is recorded honestly, because the next reader will assume a rule's name is its reach**: `regex.pattern` reads the pattern *source*, so a `ș` written as an escape or a `new RegExp(x)` is invisible; `JSXText` is **not** a `Literal`, so a diacritic in JSX text is caught only by the positional rule and therefore only under `apps/web/src`; the domain test's reach is that package's `src`, with its siblings covered by lint; and **a stale site-level entry fails `--max-warnings 0` as an unused disable while a stale file-level entry does not**. **One scope decision against the plan's letter**: tests are in scope for the diacritic rule though the punch list says *"the two `src` trees"* — wave 6B-h swept the tests, the whole allow-list lives in tests, and M6B's Scope names test strings, so a rule guarding only `src` would let literals drift back into the place just swept. Verified at the commit: **9,439 tests green** — domain **3,776**, persistence **282**, three-adapter **3,031**, web **2,350** — lint, typecheck and whole-tree `format:check` clean, with the manifest at **304** and untouched. ~~**So M6B's build scope is complete and the milestone is blocked on Gate O2, which is the owner's.**~~ **Corrected 2026-09-11: M6B's build scope is complete and Gate O2 is closed. A seventh owner ruling ([ADR 0107](decisions/0107-appliances-are-drawn-and-not-sold-and-a-language-is-named-in-its-own-language.md) Decision 7) settled the oven-tower label as no contradiction, no code change. e2e ran to completion for the first time: 189 passed, 2 failed, 2 skipped, 5.5 minutes; both failures were this milestone's own rulings meeting stale gates, fixed and re-verified at `cec60b7`. Only the force-push remains, now explicitly authorised by the owner.** | Yes — `milestones/M6B-internationalization.md`, then ADR 0095 and ADR 0001 |
| M7 — Step 1, room and presets | **Done, closed 2026-09-29** (ADR 0131, ADR 0104 Amendment B; see the STATUS banner above). Built on branch `m7-room-and-presets`. Wave **7A DONE** at `8df0d49`; wave **7D1 DONE** at `f5b4cd9`; wave **7D1b DONE** in `f61c361` + `85091cc`, closed at `1e96104`; wave **7D2 DONE** at `4133cdc`, closed at `2126d52`; wave **7A2 DONE** at `f97d621`, closed at `6cde5ef`. 7A2 puts the owner-approved generated minimum kitchen into policy, returns `ROOM_TOO_SMALL_FOR_KITCHEN` only after valid fields, holds the exact ADR 0108 Amendment E boundaries, and keeps manual 560 mm sinks legal. Its implementation finding also fixes ADR 0110's odd-millimetre usable-end calculation for shell tiling and floor runs. **Owner follow-up questions F1–F7 are all answered** (ADR 0108 Amendments C–E, ADR 0109 Amendments C/D, ADR 0110 Amendments C/D plus its 2026-09-12 clarification and 2026-09-13 correction, ADR 0114 Amendments A/B/C, ADR 0115) — nothing in M7 is blocked on the owner. ~~**Next wave: 7E1.**~~ Coordinator's complete elevated `pnpm check`, final `pnpm ci:local` and the pre-push rerun passed: domain **4,196**, persistence **282**, three-adapter **3,059**, web **2,588**, Playwright **191 passed + 2 expected skipped (193 total)**, plus build, boundaries, lockfile and SCA; 7A2's visual column is No. Every M7 commit through `6cde5ef` is on origin. **Updated 2026-09-13: wave 7E1 DONE** at `57f1e94`, closed at `160983d` — the exact localized `/configurator/room` route, its URL-state boundary and the proxy allow-list; the final `pnpm ci:local` and pre-push rerun both passed, domain **4,196**, persistence **282**, three-adapter **3,059**, web **2,667**, Playwright **191 passed + 2 expected skipped**; every commit through `160983d` is on origin. **Updated 2026-09-14: wave 7E2 DONE** at `470e5c9`, closed at `8434e76` — `createDesignCreationAttempt` mints once per deliberate selection and awaits its `PUT` before navigation; the editor's back links and the load-error start-over now lead to `/configurator/room` with the design's room. QA's final focused suite passed **22 files, 381 tests, 0 failed**; format, lint, typecheck and `git diff --check` are clean. **Recorded separately, once it landed:** `pnpm ci:local` and the pre-push rerun both passed in full — format, lint, typecheck, test, e2e, build, boundary, lockfile and SCA all PASS; e2e **191 passed, 2 skipped** (5.4 minutes), unit/integration **4,196, 282, 3,059 and 2,704** tests across their suites, all passing. `41181d8..8434e76` is pushed to `origin/m7-room-and-presets`, local and origin both at `8434e76`. **One unexplained transient, on the record rather than softened:** the first `pnpm ci:local` run for this wave reported `LOCAL CI FAILED: e2e`, and did not reproduce — an e2e run alone immediately after was 191 passed / 2 skipped / 0 failed, and a full `ci:local` re-run and the pre-push rerun were both green, three consecutive green runs against the identical commit. The cause is unknown and was not diagnosed, because the first run was piped through `tail -60`, which discarded the e2e output before it reached the log; port 4320 was confirmed free before the re-run. Not called a flaky test or resolved on retry. ~~**Next wave: 7F1.**~~ **Updated 2026-09-14: waves 7F1 and 7F1-D45 are both DONE — 7F1 at `5d2ff54`, D1–D3 fixed at `852df10`; 7F1-D45 at `8437c95`, review fold `6682d8e`.** Step 1's room screen ships its 1A cards and 1B fields, corner toggle and live plan, and **7F1's two remaining visual-gate defects — D4 (Back loses a typed room) and D5 (a traversal renders 1A under a 1B URL) — are closed by 7F1-D45**, which replaced `history.replaceState` with a debounced `router.replace`, made the client derive the live sub-state from `useSearchParams()`, and flushes a pending write before *Continuă* or *Înapoi* leaves (ruling R9). **7F1 closes on what it actually verified; D4/D5's evidence is 7F1-D45's, and the two records are deliberately kept apart.** 7F1-D45 verification: **203 test files, 3,034 tests, 0 failed**; typecheck, lint and whole-tree `format:check` green; a production-build gate whose **five** checks all passed; adversarial QA with **19 deliberate breaks, 18 reddening a test**; one combined review, no blocker; a closing **390 × 844 visual gate in both locales, zero defects**, re-confirming D4 and D5 closed in production. **`pnpm ci:local` PASSED** — `LOCAL CI PASSED — all gates green, safe to push`, with **193 e2e tests in 5.7 minutes**, read from the log rather than from an exit code. **Those e2e tests ran against `next dev`, not a production build** — `playwright.config.ts:15` gates the production server on `process.env.CI`, which `scripts/local-ci.sh` never sets — so **criterion 23 is satisfied by CI alone**. The production-build evidence for D4 and D5 is slice A's five-check gate and the closing visual gate, both of which built and served the app. **Stated limits carried forward:** a browser Back **gesture** within `URL_SETTLE_MS` (400 ms) of a keystroke leaves that keystroke out of the entry — bounded by one constant, never on a reload, and **strictly better than 7F1's baseline, where that gesture lost the whole room**; `wallC` is covered by property only and by no visual evidence (U is M7B); the locale menu is still imported across routes, knowingly, until ruling R5's own wave. **One defect the closing gate found that belongs to another wave:** selecting the **U** chip while `wallC` is empty leaves the plan preview drawing the **L** plan — 7F1-shipped behaviour, not a regression (7F1-D45's source diff is three files and touches neither `plan-preview.tsx` nor `dimensions-form.tsx`), **recorded against 7F2** in the milestone rather than in `docs/backlog/open.md`, which is for items with no owner and no phase. ~~**Next wave: 7F4.**~~ **Updated 2026-09-15: 7F4 was split into 7F4a and 7F4b (Q7F4-2), and wave 7F4a is DONE** at `bf6901b` + `37f1ecb` + `6113176` + `52504d1`, with HEAD at `1afd65c`. **This is the wave in which the generation algorithm got its first production caller** — foreseen by ADR 0110 decision 6, not discovered here. A tap on *Continuă* at 1B dynamically imports `@lemnaria/three-adapter`, borrows a transient kit through `createBodyProbeLease`, runs `generateKitchen` **once synchronously** and draws frame 1F's five rows; composition is a client sub-state over the same URL, with no query key, no path segment and no history entry (R13). **7F4b — the hand-off into the editor — is not in this wave, and 1F is a dead end by design**: the primary control stays disabled reading *Se compune…* after the rows settle. Verification actually performed: web **210 files / 3,173 tests** and `three-adapter` **78 files / 3,071 tests**; typecheck, lint and whole-tree `format:check` green; **adversarial QA with 45 tests and 19 deliberate breaks, 18 of which reddened a test** — the nineteenth is finding F2, the unguarded `.composeRow*` classes; **one combined logic + clean-code review, no blocker, three findings, all folded**; and a **production-build visual gate at 390 × 844 in both locales** — criterion 14 across **16 elements**, criterion 15 across **five layout states**, no `line-through` on a *nu poate fi inclus* row, **five *Înapoi* round trips with the draft intact**, `history.length` never moving, and **tap-to-rows medians of 24–26 ms (n = 10 each)**. **`pnpm ci:local` has NOT been run for this wave and nothing is pushed. Both are pending and must not be written as passed.** **Four defects found and fixed, and they are the record's substance:** (1) **a kit leaked whenever anything between `makeKit` and the lease threw** — the lease's `finally` covers `lease.use`'s body and not the factory — **measured `{ built: 1, disposed: 0 }`**, so a customer retrying stranded one kit per attempt for the page's lifetime; fixed with catch-release-rethrow at the allocating site rather than a second lease, because `body-probe.ts` declares itself the only `finally` in that seam, and with it the rule that **a `disposeKit` that fails must not discard a composition that succeeded**; (2) **a failed screen drew green *inclus* rows** — the second refusal arm returns over a log whose fridge is already placed, so the customer read *Compunerea nu s-a putut finaliza* above *Frigider — inclus* for a design that was discarded; the `failed` state now carries **no `rows` property at all**, making it a compile error rather than a forgotten branch; (3) **browser Back out of 1F did nothing**, because the entry behind 1F is the settle's `replace` of the same room query, now cleared by a `popstate` listener with nothing written to or read from the URL; (4) **a comment cited a test file that did not exist and nothing guarded the `.composeRow*` classes** — dropping one would have silently removed all of R10 with the suite green. **Three things that must survive:** the guard the coordinator specified **would have been vacuous** — Vitest processes no CSS, so a `.module.css` import fabricates a class name for any property and `styles.thisClassDoesNotExist` is a non-empty string; the implementer measured that and built the real guard (the token the row renders with, checked against `room.module.css` read by path), and **this is the fourth "green over something that never ran" in this milestone**. **Criterion 34's boundary list was mis-notated and the code was right** — one pair written `(wall B × wall A)` among neighbours written `(A × B)`, flattened out of ADR 0108 Amendment E's table whose middle row fixes wall B; `validateRoomInput` agreed with the screen on **all twelve rooms** the gate typed: **no code defect, no owner question**. **Criterion 38's measurement was taken after slice 3 rather than before its dispatch**, because the coordinator's correction arrived late — a number in a close-out rather than a gate; **the comfortable result is what made it harmless, not a justification**. **Owner rulings:** *așezat* → **inclus**, *nu încape* → **nu poate fi inclus**, and the dropped sentence must say the wall sizes did not leave enough space; the owner asked whether the algorithm could drop non-fitting cabinets by itself — **it already does, and has since 7D1** — and then ruled **the report stays**. **The Romanian is approved; the Russian is an agent translation and is not recorded as approved here** — [ADR 0113](decisions/0113-step-1-copy-is-approved-as-drafted-and-enters-the-copy-lock-in-the-wave-that-adds-it.md) decision 3 says otherwise for the *drafted* Step 1 copy, and the close-out records how the two reconcile and what overturning it would take. **Stated limits, not softened:** the 24–26 ms medians are **a laptop over localhost**, and the **399 kB** adapter chunk is paid on the customer's first tap at their own network speed — **the durable fact is the manifest one, that `three` is absent from the room route's first load**, not the millisecond number; **the list jumps up 18.1 px** when rows resolve as the notice band reflows (measured, repeatable, both locales, not filed); **opening composition drops focus to `<body>`** and nothing announces the run to a screen reader (recorded, not fixed); **a room the domain refuses still gives a silent dead tap**, and 1C's surface is **7F2's**; and **`ADR 0110 Amendment F` does not exist** — ADR 0110 carries Amendments A–E — while being cited by `generation-steps.tsx:232`, `room.module.css:723`, ADR 0117 and this milestone. **It is owed by wave 7D4's slice S0** (the dispatch brief said 7D3; the record and both code comments say 7D4) and stands as an **open obligation**. **7F4b is next**, and it inherits the seam this wave armed: **a departure armed by the primary tap resolves after the customer has left 1F**. **Updated 2026-09-15: wave 7D3 is DONE — S1 at `03c98dc`, S2 at `97a4913`** (dispatched out of the recommended order; **7F4b is still next**). Generation now composes **a block of one to three full-height columns at wall A's free end — one `tall-oven-tower` innermost, up to two `tall-pantry` outboard** — with the hob's base following it, an upper suppressed above any body whose declared top passes the wall row's floor (derived from the catalogue, not from a role list), and **no catalogue or price-book change**. **Two acceptance criteria were wrong and are struck in place, not deleted: criteria 8 and 9**, both written for the pre-E12 order with the tower outermost. **ADR 0110 Amendment E governs and the shipped code follows it** — criterion 8's tower centre is **`runEnd − 1000`**, not `runEnd − 300`, and wall A plans `[600, 600, 600, 600, 700]`; criterion 9's *"the block reduces by one column"* clause **contradicted criterion 22**, which was right, and is struck with its other two clauses kept. **Nothing reduces at two or three columns; at one leftover module the block is not reduced but not planned** — the measured shape is `1 → 0` and no other step down. **A relayed correction was itself wrong once on the way to this record** (`runEnd − 950`), so the figure was re-derived from the literal asserted at `tall-end-block.test.ts:225-231` rather than transcribed. **The findings are the substance:** the centred-tower defect is **invisible to production** (`generate-kitchen.ts:444` compares the placed width to the planned width, which a centred fixed-width tower passes), so `qa-7d3-tall-end-block.adversarial.test.ts:371` is **load-bearing and not redundant with production**, and E12.2's order is held by `tall-end-block.test.ts:173-179` and `qa-7d3-tall-end-block.adversarial.test.ts:338-344` — **not** by `tall-end-composition.test.ts:239`, which was cited for it, derives both sides from `plan.bases` and would pass an inversion (corrected before the close-out was written; the full analysis is in wave 7D4's punch list); the 800 mm merge boundary is aligned across `tall-end-rule.ts:149` and `merge-empty-columns.ts:278` **by equal strictness rather than a shared guard**, and a `>=` on either side would have centred the tower; **an over-broad relaxation of a correct assertion is a weakening even when the narrow relaxation was necessary**; **unreachable end-to-end is not unbindable**, and three clauses of the pure leaf are now bound by input literals per ADR 0093 decision 1; **a property's sample floor must come from the generator's observed behaviour, not from a uniform model** (`fc.integer` is boundary-biased — a floor of 20 taken from a 14.1 % uniform rate got 17 and shipped flaky); and **an arm-minimum guard is only as good as the diversity inside the arm** — a clause was deletable with the suite green *including* a property demanding ≥ 100 samples in that arm, because the discriminating sub-case is 234 rooms in 2.34 M. **`WORKFLOW.md`'s per-arm minimum was complied with exactly and proved nothing; an ADR amending it is commissioned and unwritten.** **One behaviour a later reader will misread as a regression:** **every block room loses wall A's run-end panel** — correct, owner-ruled 2026-09-01, implemented as `blocksSeat` at `run-end-panel.ts:76-98`, and it now affects roughly half of generated kitchens (a block stands in **110 591 of 211 551 placed rooms, 52.3 %**, per the milestone's re-measured G3.2). **One open obligation, recorded with its trigger and not built: ADR 0118** — `outermostColumnOf` returns **no block at all** when a merge is legal but the door column cannot be built that wide, unreachable today only because `tall-pantry`'s declared maximum and the empty-column ceiling are both 800 in two unrelated constants. **`pnpm ci:local` and the push are not claimed for 7D3 either.** **Updated 2026-09-16: wave 7H is DONE across eleven commits, `7072930`, `463abc1`, `3d9a243`, `b3d0c59`, `6ba2b51`, `729ca62`, `2a4428f`, `ab2ae17`, `b0ca1eb`, `7b1f92c`, `a70efc1`** (the hashes are the coordinator's and **this pass had no shell to verify them**; `7b1f92c` is corroborated inside the milestone file by wave 7D7's row and its source-verified *Ground truth* section, the other ten are reported). **The 3D shell was `4.2 × 3.4 m` for every customer** — the reference library's one room — **whatever room they entered**. The floor, both wall planes, the backsplash and every seat now derive from the design's room; the tile repeats **re-derive to hold world density constant** rather than stretching, because what must stay constant is the world size of one plank or one tile; a standing stage updates **in place** on a room change — same meshes, same geometries, same materials, nothing disposed; and the three camera presets derive from the room, with the distance taken from the **kitchen's height** and the field of view and **no room term at all** (`stage.ts:270-271`), which is why they survive a 3900 mm ceiling. **Four deferrals, each recorded with its trigger in ADR 0118's shape and none of them built for:** **Q7H-7** — the owner ruled that a preset showing part of a long wall is **correct behaviour** and the camera does not pull back for length (**trigger:** the owner has seen a 6 m kitchen on screen and wants the whole wall framed); **Q7H-8** — a body the document marks as overflowing is framed **off screen at mobile**, every pixel scanned and none of the six reachable, with the warning band still telling the customer and the body still editable as ADR 0065 decision 1 requires (**trigger:** backlog 67); **backlog 67** — tapping the overflow warning moves the camera to the marked body, which the owner called *"great to have"*, **wanted, unscheduled, not built** (**relayed as backlog 66 and renumbered at this close-out — 66 is the tall-body gap ruled 2026-09-14, cited by number in ADR 0110, ADR 0117 and the M7 milestone**); and **the near-black premise** — `MAX_ABSENT_CASING_PIXELS` is **50, not 15**, because the count is anti-aliasing-sensitive (a ~73 px line of which only **14** samples clear the ball), so 15 would be calibrated to one GPU, and the ratio that earns the slack is **`MIN_CASING_PIXELS` 300 against a control of 14, ~21× separation**. **Four things a later wave must not read as a bug:** a preset showing part of a long wall; a marked body off screen at mobile; the empty strip above the uppers (ADR 0110 E11, owner-confirmed); and **`MARKED_BODY_TAP` having no correct value** — struck with its old value left visible so a reader knows one was once reachable at **(330, 440)** and why it stopped being. **The eight structural findings are the wave's real output and are recorded in full in the milestone**; the three with standing obligations are: **a canvas constant is now a function of (room, rail state)**, so one measured against one document does not transfer to another — a narrowed-room document puts a different body under the same pixel; **the wave's 95 shell tests all built a fresh shell**, so a defect appearing only on the **second** resize — which is the customer path, correcting a wall length — passed 95/95, closed by new tests with **no `src/` change needed**; and **a property whose generator cannot reach the case it asserts about is not testing it**, M7's **second** instance of that class after 7D3's finding 6. **Two measurement hazards, both self-caught and both worth knowing before anyone measures this surface again:** clicking empty scene **deselects**, which closes the rail and re-widens the canvas **1020 → 1440 px mid-scan**, so every reading after such a click is in the other coordinate regime — caught only because a horizontal probe disagreed with a vertical one at the same point; and returning to rail-closed by clicking empty scene makes that click in whichever regime is current, so the rail never closes, and **a page reload per sample is the only reliable way back**. **`bowl_edge_back` is a deliberate shadow strip, not a defect**, and the spec's premise now names **both** near-black sources — it and `M.glassDark`, the hob's smoked glass, **just outside** the patch, a near miss rather than an absence. **`end_panel_right` is the one kit-owned shell geometry** and is deliberately never replaced. **The wall maxima are unblocked:** nothing in `packages/three-adapter/src` reads `MAX_ROOM_*`, `SCENE_SHELL_*` or any room ceiling, the shell is a linear function of the room plus one 300 mm construction constant, and `PRESET_DISTANCE_M` has no room term — so **ADR 0120's Q-B is answered** and the owner's ruled **6000 mm per wall** can be applied by editing the policy literals alone. **That change was not made in this wave**; it is its own edit with its own record. **Two flakes are named so they are not mistaken for regressions:** `top-bar-pill-containment` and `global-colour` each failed **once** under a loaded full-project run and each passed in isolation, **21/21** and **7/7**; neither is a spec this wave touched. **`pnpm ci:local` and the push are not claimed for 7H either** — the pending state recorded for 7F4a and 7D3 above is unchanged — and the eleven hashes, the 95, the 21/21 and the 7/7 are **reported, not verified by the pass that wrote this row**. **Updated 2026-09-16: wave 7D4 is DONE across eight commits, `00152b8` (S1b), `9daf757` (S2), `8be7d9a` (the criterion-13 adjudication and ADR 0091 Amendment A), `d89a3b6` (S4), `a51d6ef` (the NUL-byte fix), `9258fa3` (review fixes), `c444ef9` (ADR 0121), `6456a3b` (the cycle→composed rename)** — the hashes are the coordinator's and **this pass had no shell to verify them**; `9daf757` is corroborated inside the tree by `tests/support/composed-run-baseline.ts`, which names it as the tree S4's baseline was captured on, and `9258fa3` is the commit ADR 0121 is measured at. **What shipped:** the **preparation** cabinet and **the first storage slot after the hob in the reading order** take `base-3drawer`; **every other storage slot takes `base-cabinet`**. The rule is a new pure leaf, `src/generation/body-choice.ts`, which identifies a slot **by what composed it** — `isComposedStorageSlot`, over the `storage:` id convention — and never by its `role` or its width, either of which looks able to answer and is wrong on **32.8 %** and **14.9 %** of placed rooms **against 7D3's correct output**. `generation-priorities.ts` reads the leaf at exactly two points (the preparation priority's `buildId`, and `storagePriorities`' per-slot choice); **all four sites verified at HEAD by the pass that wrote this row**, as is the completeness of the rename (`isCycleStorageSlot` occurs nowhere under `packages/`). **Measured over 211 551 placed rooms: `nonBuildIdDiff: 0`** — no position, width, remainder, drop decision or cut moved anywhere — **261 162 body changes, every one `base-cabinet → base-3drawer`**, 200 751 on preparation and 60 411 on composed storage slots, **zero on a block column and zero on the hob**; the post-hob slot stands on **wall A in 53 751 rooms (25.41 %)** and **wall B in 6 660 (3.148 %)**, `wrongEnd: 0`. *(The coordinator's figures, independently reproduced by the wave's logic reviewer and **not re-run here**; the wall split is corroborated at the milestone's D15.7, which records 25.4 % / 3.1 % and the same 6 660. **The number 25.4 names three unrelated quantities in the milestone file** — this split, G3.3's *wall A keeps a cycle slot*, and ADR 0117's withdrawn lift share — and they must not be cited for one another.)* **This was a small wave in code and a large one in correction, and it is not written up as a clean one.** It was **re-planned mid-flight when the owner replaced its central ruling** (*"is not like one with drawers one with door… is not like in chess"* — D14, ADR 0110 Amendments G and H): the storage **cycle** the plan was built around ceased to exist before a line of it shipped, and what remains is a positional rule. **Five plan defects were found and fixed, every one the coordinator's own:** **(1)** criterion 6's enumeration omitted **`{base-3drawer}`** — a kitchen whose only composed slot *is* the post-hob one has no other slot left to hold a door, **394 of 3 547 placed rooms, 11.1 %**, witness 6229 × 1489 × 2641, **the composer right and the criterion wrong**; **(2)** criterion 15 demanded a parity sample containing `base-panbank`, which **criterion 6's own must-not forbids in a storage slot this wave** and which generation places nowhere — **unsatisfiable by correct output**; **(3)** criterion 13's must-not **contradicted criteria 1, 6, 7 and the same section's preamble**, the plan saying three times to put a drawer in the post-hob slot and once not to touch the 7D3 assertion that denies it — an implementer met it exactly as a contradiction is met, and the general rule it forced is **ADR 0091 Amendment A**: a product claim retired by a *later* dated ruling is retired by **moving** the invariant, never by widening a clause in place; **(4)** a production comment cited **"ADR 0110 G12"**, a section that does not exist in that ADR (G12 is a row of the milestone's own ground-truth table) — fixed and **verified at HEAD**; **(5)** risk 21 named re-measuring a figure and **not re-capturing the baseline artefact** that re-measurement invalidates — `tests/generation/7d3-composition-baseline.json` stops being valid for a wave that re-keys `chooseWallCut`, and must be re-captured against that wave's own pre-state. **Three defects in the wave's own tests, and they matter more than the code — all three one family, now [ADR 0121](decisions/0121-a-thing-is-identified-by-what-it-is-and-the-discriminating-case-is-the-one-nobody-screenshots.md):** the parity suite **passed 15/15 with the wave's central rule deleted outright**, because it selected storage bodies **by build id** and the preparation module now carries `base-3drawer`, so every *"a drawer exists"* assertion was satisfied by preparation alone while the domain suite went 8 red — **the same sabotage now gives 4 failed / 12 passed**, both directions reproduced independently, and the reference room was **kept and re-justified as the counter-case** because it stands no drawer in a composed slot at all; **two QA guards passed under the sabotage they existed to catch**, each asking whether a body's id equalled `THREE_DRAWER_BASE_BUILD_ID` **while the sabotage moves that very constant**, so the filter matched every door cabinet — **found by QA in its own work and reported rather than buried in a clean table**, and the strengthened form turns **7 domain and 3 parity tests red where it turned none**; and **one NUL byte made a test file binary to git** — a literal NUL at line 260 of `qa-7d4-body-choice.adversarial.test.ts`, **pre-existing at `7816634`** — so `00152b8`'s **229-line change (93 insertions, 136 deletions) in that file was read by nobody**, not the implementer's reviewer and not the coordinator, and **the repo-wide convention greps this project uses as gates stepped over it and reported success**. That last one is the form of the family **nobody chose**: no author decided to identify source files by the absence of a NUL byte; a tool did, and every downstream gate inherited it. **What this wave does NOT prove is on the record too**, from S4's finding F6: **criterion 13's four non-oven clauses have no assertion at all**; **criterion 12 is asserted weaker than *byte-identical*** — shipped as *"declares exactly two required roles, and they are the sink and the hob"* (`qa-7d4-composed-bodies.adversarial.test.ts:439-444`, **verified at HEAD**), with no sabotage against `approved-room-policy.ts`; **criterion 2's wall-cut clause rides on the digest** with no sabotage isolating `chooseWallCut`; **criterion 21's refused-upper clause had no mutation aimed at it**; and **criterion 15's two-front arm is unreachable this wave** (**verified at HEAD** in the parity file's own header), because it needs `base-panbank` in a composed slot and that is 7D5's. **Four obligations carry forward, two owned and two not:** the comment at **`run-end-panel.ts:94-98`**, whose stated reason — *"a fitter closes that gap with a filler strip"* — is **false under ADR 0120 Amendment D's run reading** while the behaviour is correct, which is the more dangerous of the two states; and **`qa-7d3-tall-end-block.adversarial.test.ts`'s widened clause**, which ADR 0091 Amendment A admits **only** with a comment naming where the invariant went (`drawer-rows.test.ts:316-328`) and which **has no such pointer at HEAD** — **both owed by 7D5's first slice**. **Unowned, and no owner is invented here:** **`chooseWallCut` is keyed on wall identity, not on width**, contrary to the owner's *sink and hob on the wider wall, fridge on the narrower* — the fridge is on the narrower wall in **0.0 %** of the 2 760 B-wider rooms that have one (ADR 0120 C2, ADR 0121 instance 1); and **the *"Perete A"* field copy names the wrong quantity**, which ADR 0120 Amendment D makes **more** load-bearing, not less, since the label is the single place the customer is told what number to type. **Nothing in 7D4's scope is deferred** — the dishwasher and the bottle cargo were withdrawn by D11 and are 7D5's, which is what makes 7D4 contain **no width-changing commit at all** — and the wave owes no ADR: 0110 Amendments F, G and H, 0091 Amendment A and 0121 are all written. **`pnpm ci:local` and the push are not claimed for 7D4 either**, and every figure in this passage is **reported unless marked verified at HEAD**. **Updated 2026-09-17: wave 7D8 is DONE — the run follows the wider wall, `8ebff1f`…`b83e4f2` (full commit list and criterion-by-criterion close-out in the milestone file's 7D8 close-out section).** The sink/hob stand on the wider wall and the fridge on the narrower, keyed on the entered wall length; the tall block follows the run onto wall B by owner ruling (ADR 0110 Amendment I1.1, correcting *"nobody loses one"* to **74 kitchens**, witness 3300 × 3310); the mirrored reading direction in B-wider rooms is owner-accepted. **ADR 0123** records Finding B's ruling (a branch whose population empties keeps its branch and gets a declared witness, never a lowered floor); **ADR 0122** ships the wall-cabinet growth defect unrepaired by owner ruling; `24ca2bc` fixed the shrink half (4 413 kitchens). **Risk 7, named and unowned: 1 785 of 3 756 rooms (20.7%) lose the run-end panel** in the re-keyed layout — reported, not ruled, no wave assigned. ~~**`pnpm ci:local` and the push are not claimed for 7D8 either. 7A3 is next, unblocked.**~~ **Corrected 2026-09-17, later the same day: `pnpm ci:local` PASSED on `b80ab97`** — all gates green, format/lint/typecheck/test/e2e/build/boundary/lockfile/SCA — **and `8b73439..b80ab97` is pushed to `origin/m7-room-and-presets`**, pre-push gate green again, local and origin both at `b80ab97`. See *What to do next* for the full figures and for the correction that several earlier "nothing is pushed" statements in this row were themselves stale. ~~**7A3 wave S0 is DONE (ADR 0124); S1 is next.**~~ **Corrected 2026-09-17, later the same day: wave 7A3 is DONE, close-out at `6bc1b44`.** Commits: S0 (ADR 0124) `6c8a1bc`; S1 `71aae6d`; S2 `1fac007`; S2 QA `cbd04a8`; S2 review fixes `2898b14`; S3 `c0d74dc`; S3 fixes `b7b3941`; S3 D2 `6bc1b44`. Both owner rulings are applied — the wall maxima are **6000 mm on both walls**, and Step 1's length fields now carry an always-visible hint line plus a per-wall help control, owner-ruled placement (a) at the end of the label row so its 44 px target overlaps no input. **`MAX_ROOM_DEPTH_MM`, the `DesignRoomSchema` wire bound, moves from 5100 to 6300 in the same slice as the policy edit** (ADR 0124), which is why this is not a two-literal wave: `MAX_DESIGN_BYTES` (the SEC-002 request cap) moves **337,290 → 349,656 bytes**. **A product decision, stated plainly per the plan's own Verification requirement: the wave withdraws 1,980 rooms (wall A 6001–6300) that all compose correctly today, and admits 7,380 rooms (wall B 5101–6000) that all compose with none dropped and no `base-hob-oven`.** The wider-wall population share moves **38.86 % → 50.55 %** — the plan's own measured figures, carried forward and not re-measured by this wave. Full criterion-by-criterion close-out, the suite's own arm counts, and two dated owner rulings (the corner clause; help-button placement (a)) are in the milestone file's *7A3 close-out — 2026-09-17*. `pnpm ci:local` and the push are **pending at the time of writing; the coordinator records them separately.** ~~**7F4b is next.**~~ **Corrected 2026-09-17, reconciling a wave-table defect open since 2026-09-15: wave 7F4b is DONE, shipped 2026-09-15 across four commits — `9bb222b` (the hand-off: one attempt, one row, navigation after the write), `b91cb25` (adversarial QA, no defect found), `e2f24dc` (the save-failed notice becomes a live region; a false contract line corrected), `ef83393` (the run token detached from the mount's lifetime — a latent defect the review found and the implementer measured with React 19.2's `Activity`; `HandoffStatus` gains `saved`).** Reported gates at `ef83393`: web **214 files / 3,227 tests**, three-adapter **78 / 3,071**; lint and whole-tree `format:check` green. **The journey (criterion 44) PASSES a production-build visual gate run 2026-09-17 at 390 × 844, touch, both locales — its first run ever** — Step 1 → În L → typed room → *Continuă* → 1F → self-navigation to `/ro/d/{id}` showing the typed room, and back to Step 1 with the room refilled; also passes at 7A3's 6 × 6 maximum and in ru. **Criterion 44's "CI is the verdict" is NOT met**: no push to this branch has ever triggered `ci.yml`, and the owner has agreed to trigger it by hand from the Actions tab — see *What to do next* for the full close-out and what remains unverified (criterion 42, the stronger half of criterion 43). Full criterion-by-criterion record: the milestone file's *7F4b close-out — 2026-09-17*. **Updated
2026-09-18: wave 7D6 is DONE — the corner's along-wall reach is derived from the cabinet depth,
across four commits: `bf58f97` (S2, the derivation and its three readers), `dcb67ce` (S3, the margin
pin and the literal sweep), `9ae586c` (QA), `0d79ce9` (review fixes).** `ENGINE_ROOM_LIMITS` moved
900/1000 → 880/880; `APPROVED_ROOM_POLICY` stays 900/1000, ADR 0125's deliberate 20 mm / 120 mm
margin. Full criterion-by-criterion record, the reviewer's own containment argument, the two
failure-class markers (an inverted floor run, a bare-`Error` crash below the approved bound) and what
7D7 inherits: the milestone file's *7D6 close-out — 2026-09-18*. `pnpm ci:local` and the push are
recorded by the coordinator, separately. **Updated 2026-09-19: wave 7D7 is DONE** — plan `552cd74`,
S1 `f861306`, S2 `6311f65`, S3a `009ab05`, S3b `49627f9`, S4 `8618129`, gate-timeout follow-ups
`5c1cd33` and `a9bad6b`. Generation now records the four room-sized corner widths at 600 mm and the
scene renders
them; a later 700 mm depth command keeps those stored widths frozen under ADR 0089. The reference
room remains 900 / 320 / 570, the engine floor remains 880 / 880, and ADR 0125 keeps the approved
minima at 900 / 1000; S5 was cancelled. Final `pnpm check` passed with domain **4,570**,
persistence **282**, three-adapter **3,536** and web **3,316**. Final `pnpm ci:local` passed every
gate, including **208 passed / 2 skipped** E2E cases; push remains pending. The full evidence and visual limitation are in the milestone's *7D7 close-out —
2026-09-19*. **Updated 2026-09-21: wave 7D5 is DONE, close-out at [7D5 close-out](milestones/done/M7-room-and-presets.md#7d5-close-out--2026-09-21).** Commits: S1 `c67b4ee` (bottle cabinet), S2 `17df3f5` (pan-drawer cabinet), S3 `dd7a25b` (threshold drawer). Pushed; local and origin both at `dd7a25b`, source-verified with `git rev-parse` after `git fetch`. `pnpm check` passed — domain 221 files / 4,673 tests, persistence 20 / 282, three-adapter 92 / 3,546, web 218 / 3,316; `pnpm ci:local` printed `LOCAL CI PASSED — all gates green, safe to push`, e2e 208 passed / 2 skipped in 5.7 minutes. A six-witness-room visual gate on the production build passed with no defects filed; one open owner question on the reference room's 560 mm end gap is recorded, not fixed. The dishwasher (S5) is lifted to **wave 7D5b**. **A coordinator process error is on the record** (ADR 0110 L7): S1 and S2 were each committed after running only the domain suite, with three-adapter red at both (neither pushed). **Separately: wave 7T's slice 1 shipped at `5c1a6aa` on 2026-09-16 but was never recorded in this row or given a DONE marker — a documentation gap found while closing 7D5, left open here rather than resolved, since this pass did not verify `5c1a6aa` against `git log`.** **Updated 2026-09-21: wave 7D5b is DONE, close-out at [7D5b close-out](milestones/done/M7-room-and-presets.md#7d5b-close-out--2026-09-21).** Commits: plan + Amendment M `acb7b6f`; S0 `c0018ef`; S0b `4e88ae0`; S1 `f116b1c`; S2 `09cea46`; SW `f6e3730` (pushed, local/origin verified matching); the W7 fix committed just after and pushed with the close-out. `pnpm check` and `pnpm ci:local` both green at `f6e3730` (see the RESUME HERE entry above for the full figures). A dishwasher stands in 196,621 of 245,211 placed kitchens; every room keeps ≥ 1 oven. Owner and coordinator rulings are [ADR 0110 Amendment M](decisions/0110-generation-inserts-through-the-command-path-and-the-corner-is-structural-data.md#amendment-m--2026-09-21-wave-7d5b-the-dishwasher-and-the-oven-principle) (M1–M16). **Wave 7F2 — 1C validation state, shape refusal, the red wall — is PLANNED, next**, all owner/coordinator questions answered; see [Wave 7F2 — the plan](milestones/done/M7-room-and-presets.md#wave-7f2--the-plan-2026-09-21). **Updated 2026-09-23: waves 7F2, 7T and 7E4 are all DONE since — see the RESUME HERE entries in *What to do next* for full figures.** 7E4 (S1 `64e8894` … review round 2 `1b512bb`) moves the e2e suite and its tooling off `/configurator/configure` onto a fixture that mints and opens a seeded `/d/{id}`; `pnpm ci:local` PASSED at `1b512bb` (e2e **365 passed, 2 skipped, 5.2 minutes**); the runner's own CI verdict remains outstanding, the same structural gap 7T and 7F4b left open. **Next wave: 7E3a is DONE, 2026-09-23** — the `__Host-` visitor cookie, the `0005` migration and server-side resume; see the RESUME HERE entry and the [7E3a close-out](milestones/done/M7-room-and-presets.md#7e3a-close-out--2026-09-23). **Updated 2026-09-23, later still: wave 7E3c is DONE** — the private share link (create, revoke, re-issue; `/[locale]/s/{token}`), commits plan+ADR `f59d79b` … screen notes `b39983d`; see the [7E3c close-out](milestones/done/M7-room-and-presets.md#7e3c-close-out--2026-09-23). **Updated 2026-09-23, later still: wave 7E3b is DONE** — a design opens only in its owning browser, with the visitor value rotating to a fresh random secret on every mint (backlog 81 closed) and the two-tab create race closed by a client-side Web Lock rather than the server-side HMAC the wave tried and reverted the same day (ADR 0114 H1, H4 struck, H6). Commits: plan + ADR H `239d87f` … review round 2 fixes `f1e4fc9`; `pnpm ci:local` PASSED at `f1e4fc9` — e2e 448 passed / 2 skipped, persistence 29 / 558 passed | 1 skipped, three-adapter 92 / 3,553, web 260 / 4,653; see the [7E3b close-out](milestones/done/M7-room-and-presets.md#7e3b-close-out--2026-09-23). **Updated 2026-09-24: wave 7I is DONE** — mirrored right-hand L, one primitive (`applyCornerDirection`) that reflects a group in its own local X, settable on the whole scene or on one structural corner group alone (for M7B's U shape). Commits: plan + ADR 0129 `4ff2d64`; S1 `95c5ad4`; S2 `e653efb`; S3 `bf3716a`; S4 `250efb7`; QA fixes + QA tests `a20085a`; review fixes `f653bdf`. `pnpm ci:local` PASSED at `f653bdf` — e2e **452 passed (7.0m), 2 skipped**, persistence **29 / 558 passed | 1 skipped**, three-adapter **95 / 3,609**, web **263 / 4,693**. QA found and fixed the selection outline invisible in a right-hand scene (a scoped `DoubleSide` exception on the outline material only, recorded as an ADR 0129 amendment), the contact blob not re-seated on an in-place flip, and mirrored capture-route lights. **A pre-existing defect was found and fixed as a side effect: wall-B's side words and width-step note were mirrored wrong on every left-hand kitchen** — ADR 0129 decision 8 is amended so the crossing condition is `(wall A and right) or (wall B and left)`; `panel.widthStepNoteRight` is the swapped note, not right-hand-only. Full record: [7I close-out](milestones/done/M7-room-and-presets.md#7i-close-out--2026-09-24). **Next wave: 7J**, then 7K, 7L, per the owner's Q-7J-1 answer (one 6000 mm maximum per shape, unless 7J shows a real need for 6300 mm on a straight wall). **M7 closed 2026-09-29 — all waves through 7L shipped, Gate M7-C withdrawn
(ADR 0113), preset story deferred past M8 (ADR 0131), Q-7L-1 answered (ADR 0104 Amendment B).** | No —
`milestones/done/M7-room-and-presets.md`, and ADRs
0108–0115, 0045 Amendment A, 0108 Amendment F, 0110 Amendment I1.1, 0118, 0120 Amendment E, 0122,
0123, 0124, 0125, 0129, 0131 |
| M7B — U-shaped rooms | **Planned, confirmed by the owner 2026-09-11** (*"Yeah let make separate"*) — sits between M7 and M8; ~~planned in its own file once M7's domain waves land~~ ~~plan written 2026-09-29: eight waves U0–U7, no wave dispatched; next wave U0 (census, measurements, ADR 0132, owner questions Q-U1–Q-U5, which gate U3 and U6 only)~~ **U0 is DONE (Light tier, one logic reviewer, no blockers): ADR 0132 Accepted; owner answers Q-U1–Q-U5 and RQ1–RQ17 recorded in ADR 0108 Amendment H, ADR 0110 Amendment N, ADR 0104 Amendment C; backlog 91. No wave now waits on an owner answer. Next wave U1** (the stored U and wall C; domain; Full tier plus security on S2). ~~**Update 2026-09-29: U0–U2 done; U3 re-cut into U3a and U3b. U3a is implemented through `3f53a62` (N10 fitting rule), in adversarial QA, then review; not closed. U3b next. See *What to do next*.**~~ ~~**Update 2026-09-29, later: U0–U2 and U3a are DONE (U3a closed at `38d6be7`; close-out in the milestone file). U3b S0 (test fixtures and the deferred clean-code minors) is in progress, then S1–S3. U4 is in review round 3, not closed. See *What to do next*.**~~ **Update 2026-09-29, latest: ~~U0–U2, U3a and U4 are DONE (U4 closed at `7f129fa`; close-out in the milestone file; U4's visual criteria and the D14 light rig moved to U5). U3b S1 is in progress (ADR 0110 N11.8–N11.9 plus generation), then S2–S3.~~ ~~2026-09-30: U0–U5 are DONE (U5 closed at `8a30dbb`; D14 decided: keep the rig, ADR 0132 Amendment B). Next: U6 (the switch), then U7 (the phase gate). Not pushed; `ci:local` not run.~~ 2026-09-30, latest: U0–U6 are DONE (U6 closed at `f06b7af`: S0 census `7d87c41`, S1 the switch `cb0bb0c`, QA `064c0e1`, review fixes `d5e933a`; a U is now buildable under `APPROVED_ROOM_POLICY` and the card is live). U7 (the phase gate) is in progress, starting with S0 (the reload flash, ADR 0133). Origin was last pushed at `0729c2f`; the local branch is ahead. See *What to do next*.** | Yes — `milestones/M7B-u-shaped-rooms.md` |
| M7C — M7 feedback fixes | **In progress** (2026-10-01; branch `m7c-m7-feedback-fixes`, cut from `main` at `2615b51`, not pushed). Done: C0; C1 S1 `8269440` and S2 `21c702b`; wave C4 (S1 `c4eeea6`, S2 `48bbc0c`); wave C2 (S1 `075529b`, S2 `0a1a69a`); C1 S3 `01c40be`; wave C3 (S1 `02b1c7b`); wave C7 (S1 `03d49aa`, M7-FB-013); wave C5 (S1 `0e7e5ea` L and straight, S2 `58f6fc5` the U; M7-FB-010). wave C1 done with S4 `12618bd` (the browser Back warning, M7-FB-001). **CE in progress** (2026-10-06): S0 done; S1 `fecd430` and S3a `d015738` done (ADR 0139 d11); backlog 114 closed. **Pushed at `8d357a2`** (2026-10-06); CI run 37447895177 in progress. **CE S2 done `3e3420a`** (ADR 0144: a late page, not a write-access defect). **CE S4 done `556abb3`** (ADR 0145); **CE S3 done `e20ac6f`** (ADR 0144 d2: the two remaining runner failures were budgets). Open: a full local e2e run (in progress), the push, the `run-e2e` label (owner), CE criterion 4's second green runner run, then C6. The other session's comment-diet commits (`b4f1c3b`…`1379441`, ADR 0136–0143, not M7C) now sit on this branch. **2026-10-07 [coordinator-run]: the branch merged as PR #10 at `437022f`; close-out unreconciled.** This row, the RESUME entries below and the plan still show CE and C6 open (the plan's *CE* section lists criterion 4's second green runner run); no record says they were done before the merge. Whether M7C is closed is the owner's call, and it is not marked Done or archived here | Yes — `milestones/M7C-m7-feedback-fixes.md`; the feedback log `archive/M7-FEEDBACK.md`; ADR 0113 (pointer), ADR 0135 |
| M8 — Review, contact, success | **In progress, not done (2026-10-17): 8J2, 8U and 8V built and reviewed on `m8-mail-and-empty-space-merge`, docs closed; open: the M8 test audit (backlog 249 blocks the close), 8T, owner steps — see *What to do next*.** **Planned; wave plan written 2026-10-07** (`7519005`: 27 waves, 20 owner questions; revised at `a7b0363`), branch `m8-review-contact-success` (local, cut 2026-10-07 from `main` at `437022f`, not pushed). **Q1–Q20 answered 2026-10-07 as the architect recommended (relayed); customers are Moldova only "for now" (owner, verbatim).** Profiles left for M8B, so M8 is **seventeen waves ending at 8T**. 8A's vendor reads (S2) and measurements (S1) are done; ~~**no code wave has been dispatched; next is wave 8B.**~~ **Wave 8B is DONE (2026-10-07, commits `d176fb6` … `0eb94b6`, not pushed; ADR 0146; review round 2: all three reviewers approve). ~~Next is wave 8C.~~ **Wave 8C is DONE (2026-10-07, commits `97e75c6` … `3bda09d`, not pushed; logic and clean-code review approve). Next is wave 8D, once the architect adds two criteria; 8E, 8I and 8H are dispatchable.** ~~**Q21–Q26 are open**~~ ~~**Q21–Q27 are open**; Q21 (where production runs) blocks part of 8F, 8K's bot check, 8R and 8T's gate.~~ **Restated 2026-10-07 on the owner's answers to Q21–Q27: M8 is fifteen waves ending at 8T; 8R, 8S and the launch gate leave for the proposed delivery milestone M9; the mint is limited to 20 a day per IP address for everyone (ADR 0147). Open for M8: Q29, Q32, half of Q31.** The plan's own *What M8 assumes* wants M7C closed first; see the M7C row's 2026-10-07 line. **Updated 2026-10-08: wave 8D is DONE (commits `7fa5258` … `9f4c123`, not pushed): the review route and screen 3A/3B; ADR 0148 Amendment A. M8 is ~~fifteen~~ ~~seventeen~~ sixteen waves ending at 8T (wave 8D2, the rows' second line and the bottom bar, was added after 8D). Q29, Q31 and Q32 are answered (Resend; *dulapuri*; the /24). ~~Next: 8D2; 8E, 8I, 8H and 8J are dispatchable.~~ Updated 2026-10-08, later: wave 8D2 is DONE (commits `3ffad38` … `0fad22c`, not pushed): two-line rows, the bottom bar as frame 3A, the chips under the picture; ADR 0148 Amendment B. Next: 8E, 8I, 8H and 8J are dispatchable (backlog 121 before 8E).** **Updated 2026-10-08, latest: waves 8D3, 8E and 8H are DONE (8H commits `aecacbd` … `2b8c60b`, not pushed; ADR 0150, ADR 0151, ADR 0149 amendment). ~~Next: 8I and 8J; 8F after the three red `CI=1` specs are triaged.~~ **Updated 2026-10-09: wave 8I is DONE (commits `049ed39` … `1bbd08e`, not pushed; ADR 0153): the contact submissions store, migration `0008`; owner action outstanding: apply `0008` and its three grants (narrower than Q14 (i)). ~~Next: 8J (restated for dispatch 2026-10-09, three slices); 8F after the three red `CI=1` specs are triaged.~~ **Updated 2026-10-09, later: wave 8J is DONE (commits `8eaba35` … `45e2c39`, not pushed; ADR 0154, ADR 0148 Amendment C): the mail port, the Resend adapter and the shop's notice; nothing calls it yet and no mail has been sent. ~~Next: the triage of the three red `CI=1` specs (backlog 125), then 8F.~~ **Updated 2026-10-09, latest: backlog 125 is triaged and wave 8F is DONE (commits `ad0996d` … `63e1428`, not pushed; ADR 0155): the limiter and the mint. Q35 (the two-tab race, backlog 89) is the owner's and open. ~~Next: 8G, then 8K.~~ **Updated 2026-10-10: wave 8G is DONE (commits `0ba7fb1` … `18a9f319`, not pushed; ADR 0156): saves, shares and reads limited, pages counted in the interceptor, the prune and its cron entry; every figure provisional; Q36, Q37 and Q38 are the owner's and the save's limit is not deployed before Q37 and Q38. Backlog 168 (an older defect, C2-1) is a wave of its own before 8T's gate. ~~Next: 8K.~~ **Updated 2026-10-12: wave 8K is DONE (commits `16681974` … `8782ad17`, local, not pushed; ADR 0157): `POST /api/contact-submissions`; Q39 (three provisional figures) and Q40 (built on (b)) are the owner's and open, none blocking the build; no real mail has been sent. M8 is not done. ~~Next: the wave for backlog 168 (Full tier, before 8L), then 8L.~~ ~~**Updated 2026-10-12, later: wave 8K2 (backlog 168) is IN PROGRESS, not done (built through `a175cc4b`, local, not pushed; reviews and close-out remain).**~~ **Updated 2026-10-12, latest: wave 8K2 (backlog 168) is DONE (commits `5f0d93f6` … `7d282603`, local, not pushed; ADR 0158; dated notes on ADR 0156 and ADR 0148 Amendment D). It is built, reviewed and committed, but NO `pnpm ci:local` run is green at or after its code, so the push is blocked until the owner answers Q42 (`ci:local`'s e2e step runs `next dev`, where the exact-read-count specs cannot hold; the whole e2e under `CI=1` passed 793). Q41 stays open. **Wave 8L is done as built (ADR 0159; see the top entry under *What to do next*); the push is still blocked on Q42.** M8 is eighteen waves ending at 8T (the architect's count; the older counts above are superseded); M8 is not done. ~~Next: 8L.~~ See *What to do next*.** **Updated 2026-10-13: wave 8M is DONE (commits `f31f6648` (plan) … `68cadbbe`, local, not pushed; ADR 0160): success 5A, failure 5B, the `/d/{id}/done` route and 5A's WhatsApp action. Next: 8Q (the CSP enforces), then 8T. M8 is not done. See *What to do next*.** **Updated 2026-10-14: wave 8Q2 is DONE (`0786f547` … `3cceecb4`; ADR 0162) and wave 8M2 is DONE (`9f428a00` … `c6374732`, local, not pushed; ADR 0163; S6 not built per Q55 (a)). M8 is NOT done: the incremental test audit of the 8Q2 and 8M2 tests, the owed live `findSentReference` run, 8T (owner, real phone, TLS host) and `pnpm ci:local` before any push remain. See *What to do next*.** | Yes — `milestones/M8-review-contact-success.md` |
| M8B — Customer profiles | **Planned, created 2026-10-07** on the Q1 answer; after M8, **before launch**. No branch, no wave dispatched. Slice tables are not written: they depend on QP1–QP5, put in wave 8N | Yes — `milestones/M8B-customer-profiles.md` |
| M9 — Delivery preparation | **Proposed, 2026-10-07**, by the owner's ruling that a separate milestone will prepare the project for delivery. A stub only: no plan, no waves, no branch. Inherits M8's waves 8R and 8S, the launch gate, and the host, database, mail-provider and bot-shield questions. Its place relative to M8B is the architect's recommendation (last, after M8B), not an owner ruling | Yes — `milestones/M9-delivery-preparation.md` |
| Adversarial review remediation | **Every finding closed or gated.** SEC-001 (High) deferred to M8 by owner decision, gated. Everything else — SCENE-001/002, WEB-001–004, DOM-001–003, SEC-002–004, DB-001/002/004 — is implemented and reviewed | Yes — `milestones/adversarial-review-remediation.md`, `milestones/dom-003-set-width-split.md` |
| M5B — Manual UX remediation (branch `ux-manual-fixes`, merged) | **Done, 2026-09-02** — all eleven waves shipped | No — `milestones/done/M5B-manual-ux-remediation.md`, ADRs 0043–0051 |

## Closed work — pointers only

Each item below is fully recorded at its target. Do not re-derive or re-summarise it here; open the
target if you need the detail.

**Adversarial review remediation** (`milestones/adversarial-review-remediation.md`, branch
`adversarial-review-reports`, merged to `main`). SCENE-001, WEB-001, DOM-001+SEC-002, SEC-003+SEC-004
and DB-001–003 closed by 2026-08-31 (waves S1–S6). **Correction found this pass:** the milestone
file's own status banner still lists WEB-002, WEB-003, WEB-004, SCENE-002, DOM-002, DOM-003 and DB-004
as open — that is stale. Waves S7–S12, recorded later in the same file (plus
`milestones/dom-003-set-width-split.md` for DOM-003), close all seven; confirmed against the tree,
not just the prose — `packages/persistence/src/migration-ledger.ts` and
`packages/persistence/src/migrations/0004_add_design_revision.sql` (DB-004/WEB-003) and the nine-module
`set-width.ts` split (DOM-003) all exist on `main`. The banner should be corrected the next time that
file is touched; until then, treat waves S7–S12 as the live record over the banner. **SEC-001** (the
one remaining High — unbounded mint endpoint) is deferred to M8 by the owner's 2026-08-31 decision and
gated; see *ADR 0019* below. WEB-003's fix (revision-based optimistic concurrency) added migration
`0004_add_design_revision.sql`, whose deploy note is load-bearing: **it must be applied to an
environment before the web code that reads it reaches that environment**, or every load and save 500s
there. ADR 0054 confirms `0004` is applied on `lemn-conf-v2-preview` (2026-09-02); **production
(`lemn-conf-v2`)'s migration state has not been re-confirmed since 0004 shipped** — check
`schema_migrations` there (ADR 0020's rule: read the schema back, never trust the runner's exit code)
before this branch's web code deploys.

**What is actually built** (`milestones/done/`, ADRs 0011, 0015–0024, 0028–0041). A pnpm monorepo on
Node 24: an I/O-free domain package, a Three.js adapter, a persistence package (the only place a
Postgres driver appears), and a Next.js App Router app. M0–M4 are closed; each closed phase's findings
worth knowing live in its own ADR — the hood carcass pattern mismatch (ADR 0016), `base-sink`'s
missing `minWidthMm` floor (ADR 0017), the ACTUAL badge being unreachable for 22 seeded bodies until
declared rather than inferred (ADR 0022), corner returns needing to be declared structural in data
(ADR 0021), and touch-compatibility clicks reaching the sheet (ADR 0023). **One finding has no ADR
home and is recorded here because nowhere else holds it:** M4's Finisaj section was decoration —
`finishKey` was read nowhere in the adapter and `signBody` omitted it, so tapping a swatch marked the
chip and scheduled a save while the scene stayed pixel-identical; fixed within M4, no dedicated
record. The toolchain is enforced, not merely documented: `.npmrc` sets `engine-strict=true` and
`scripts/local-ci.sh` pins the exact `packageManager` pnpm version CI installs — see
`docs/best-practices/ci-and-local-gates.md`.

**M5B — Manual UX remediation** (`milestones/done/M5B-manual-ux-remediation.md`, ADRs 0043–0051). All
eleven waves shipped, closing with 5B4b (the capped merge, ADR 0046 reviving ADR 0037's withdrawn
merge). The wave-by-wave criterion record, gate results and visual evidence all live in that file —
it is longer and more detailed than any summary that belongs here. The one item that file does **not**
own is the Playwright rerun this close-out triggered: the suite had not run since 2026-08-26 and was
found red on two catalogue ids ADR 0033's row merge left stale (`offer-base-2door`, `wall-2door`);
fixed, now 21 passed / 1 skipped. The reporting gap this exposed — `ci:local` never ran Playwright, so
nothing but memory stood between a broken e2e suite and a milestone close — is `docs/BACKLOG.md` entry
24, **closed 2026-09-02**: CI's `e2e` gate and `scripts/local-ci.sh` both now run it.

**M5 wave 5G — 800 mm is the ceiling on any empty column** (ADR 0052, closes Q5). **M5 wave 5H — the
frozen map is recorded whole** (ADR 0053, closes `docs/BACKLOG.md` entry 22). Both ADRs carry full
verification evidence, gate results and a swept table of every record checked before deciding — read
them directly rather than through a summary. Latest verified counts, dated 2026-09-02 in ADR 0053:
domain **1433**, web **786–788** (+4 skipped), persistence **177**; `pnpm ci:local` all nine gates
PASS.

## What is open right now

- **M7 is closed (2026-09-29).** Nothing from M7 is open. Every M7 bullet below this one is history —
  kept for its detail, not because anything in it is still outstanding. The next milestone in the
  phase sequence is **M7B — U-shaped rooms** (confirmed by the owner, ~~plan not yet written~~
  ~~plan written 2026-09-29; waves U0 and U1 done, next wave U2~~ ~~waves U0–U2 done, next wave U3~~
  **waves U0–U2 done; U3 was re-cut 2026-09-29 into U3a (the U plan) and U3b (generating a U), each
  with its own QA and review, order now U2 → {U3a → U3b ∥ U4}, U6 depends on U3b.~~ ~~U3a's
  implementation is complete through `3f53a62` but not closed: the A8 stop was adjudicated and the
  owner's answers are recorded, and U3a's adversarial QA is running~~ **U3a is DONE (closed at
  `38d6be7`, 2026-09-29): QA green twice, logic review approved, clean-code review approved with
  minors.** ~~U3b S0 is in progress; U4 is in review round 3, not closed~~ **U4 is DONE (closed at
  `7f129fa`, 2026-09-29). U3b S1 is in progress (N11.8–N11.9 plus generation); U5 follows U3b
  and starts with S0** ~~U3b S1 is in progress~~ ~~2026-09-30: U0–U2, U3a, U3b and U4 are DONE. U5 is
  in progress: S0 merged at `664eee6`, S1 merged at `739f9e2`, S2 in progress. Next: U5 S2 → U5
  QA/review/visual (AC9–AC11; D14 lights owed before U6) → U6 → U7.~~ ~~**2026-09-30: U0–U5 are
  DONE (U5 closed at `8a30dbb`; the D14 gate is discharged, ADR 0132 Amendment B). Next: U6 → U7.
  Not pushed; `ci:local` not run.**~~ **2026-09-30, latest: U0–U6 are DONE (U6 closed at `f06b7af`).
  U7 S0 (the reload flash, ADR 0133) is in progress; then U7 S1 → S2 → S3 → S4. Origin was last pushed at
  `0729c2f`; the local branch is ahead.**
  See the RESUME HERE entry
  under *What to do next*; see `milestones/M7B-u-shaped-rooms.md`. Deferred past M8 by ADR 0131: the preset story (search, evaluation,
  application, the in-repo thumbnail rig — 7P1, 7P2, 7G, 7B, 7C, 7F3).
- ~~**M7 wave 7D7 is complete through documentation close-out `71e6ba3`…**~~ **SUPERSEDED — see the
  RESUME HERE entry under *What to do next* for the current state: 7D5, 7D5b and 7F2 have since all
  shipped and 7F2 is DONE as of 2026-09-22.** This bullet is kept only as history; do not act on it.
- ~~**M7 — six owner follow-up questions, F1–F6, open since 2026-09-11.**~~ **CLOSED 2026-09-11 — the
  owner answered F1–F7 the same day** (`milestones/done/M7-room-and-presets.md`, *Follow-up questions*),
  through a structured prompt, the option labels quoted verbatim in the milestone. F1 unblocked wave
  7J; F5 was answered, then twice revisited the same day — the final shape is *"own browser + a
  12-character revocable read-only share link"*, with customer profiles replacing a PIN and arriving
  in M8 ([ADR 0115](decisions/0115-customer-profiles-replace-the-pin-and-arrive-in-m8-and-m7-ships-the-browser-cookie-and-share-links.md)).
  F7 (the coordinator's own follow-up, wall B's 100 mm depth reserve) was answered too. **Nothing in
  M7 is blocked on the owner.** ~~Also open: M7B, proposed and not yet confirmed.~~ **M7B is
  confirmed** — see the M7B row above.
- ~~**THE OWNER'S TURN — Gate O2: read the Russian. This is the only thing between M6B and its close,
  and no agent may pass it.**~~ **CLOSED 2026-09-11 — the owner approved all 235 leaves as drafted.**
  In the owner's words: *"russian I checked looks ok, if in future I will found something to fix I
  will do this."* Every M6B wave has shipped (6B-i at `87429ca`, 6B-j at `aff9a2c`), the owner's
  review round has shipped its fixes (`4f3c808`), and **ADR 0105's e2e split has shipped**
  (`b60f298`) — so the milestone's **build scope is complete** and **after the gate the only thing
  left in M6B is the push**, now explicitly authorised.
  - **What was open:** [`docs/i18n/gate-o2-russian-review.md`](archive/gate-o2-russian-review.md) — all
    **235** leaves of `ru.json` beside the Romanian they were translated from, grouped by namespace,
    in the catalogues' own key order. The file now carries its own closure banner; it is not
    restated here.
  - **Five of its rows are still stale against the message files — the closure banner does not
    correct the table rows.** `apps/web/src/messages/ro.json` and `ru.json` are the truth for these
    five; the aid is the owner's document and no agent edits it. **`configure.localeSwitch`** — the
    key no longer exists; the shipped leaf is **`configure.localeMenu`**,
    *"Limba interfeței: română. Schimbă limba"* / *"Язык интерфейса: русский. Сменить язык"*,
    confirmed present in both message files at key `localeMenu`. **`panel.finishFollowsKitchen`**,
    **`globalSettings.colourNote`**, **`globalSettings.colourWarning`** and
    **`rejection.WIDTH_NOT_SUPPORTED_COLUMN`** — carry the pre-edit Romanian and Russian; the owner
    edited those four leaves themselves during the session (and ruled the Russian
    `panel.finishFollowsKitchen` personally). All five are approved as-shipped, not as the aid shows
    them.
  - **Two of the six flagged items were product questions rather than translation checks, put to the
    owner separately, and both were left as drafted:**
    - **F6 — the eight decor names are translated**, e.g. `Stejar Bardolino Natur` →
      `Дуб Бардолино натуральный`. **This is not closed — it is a standing re-open condition.** A
      customer or supplier matching a decor against a printed sample works from the manufacturer's
      own printed name, and nothing automatic catches a mismatch in the Russian. **Re-open F6 if a
      supplier ever reads the Russian quote.**
    - **F4 — `configure.localeMenu` has never been through Gate O1.** Left as drafted; stands as
      shipped.
  - **A seventh owner ruling closed the question the review raised about the oven-tower label —
    [ADR 0107](decisions/0107-appliances-are-drawn-and-not-sold-and-a-language-is-named-in-its-own-language.md)
    Decision 7, 2026-09-11.** `priceBreakdown.disclaimer` excludes *electrocasnice*; the breakdown
    prints **Coloană cuptor + microunde 9 000** beneath it. The owner's words: *"the cabinets
    represent the niche where this appliances are installed, and yes appliances are not included in
    price but the niche is."* A cabinet named for an appliance names the **niche**, not the
    appliance: `cabinet.tall-oven-tower` (900 000) and `cabinet.tall-fridge-housing` (700 000) are
    joinery and keep their prices; `cabinet.hood` and `cabinet.fridge-free` are the appliance alone
    and are zeroed via `drawnButNotSupplied()`. **No contradiction, the label stands, no string moves
    and no code changes** — the price book already encoded it.
  - **What a ruling still costs, for any future change:** a Russian change is a value edit and
    touches nothing else. **A Romanian change is an O1-class change** — copy lock updated in the same
    commit, the golden manifest re-baselined for exactly those keys with the key list in the commit
    message, and the affected Russian re-translated.
  - ~~**Two waves are verified but not reviewed, by the owner's own direction** (*"focus on developing
    more, then I will focus on testing"*): 6B-i and 6B-j ran the automatic gates and no QA, review or
    visual round.~~ **Closed 2026-09-11 — the owner's review round covered both**, and it found real
    defects in exactly that surface (the menu's Tab guard, `endonymOf`/`flagOf` failing open under
    `next dev`, the camera reset). **The one thing still pinned by tests and never watched happen is
    the shared link**: that a `/d/{id}` link survives a language change. The switcher itself has now
    been driven in a browser in both locales and on both shells.
  - **e2e ran to completion on this branch for the first time, 2026-09-11: 189 passed, 2 failed, 2
    skipped, 5.5 minutes**, across Playwright projects `mobile` and `desktop`. Both failures were
    this milestone's own rulings meeting gates calibrated to geometry those rulings replaced, both
    fixed at `cec60b7` and both re-verified passing individually:
    - `editor-panel.e2e.spec.ts` swept `[data-testid^="finish-"]` page-wide; ADR 0107 Decision 4
      deliberately places the follow-the-kitchen reset **outside** `colour-options`, so the sweep
      read that row as a wrapped chip. Now scoped to the carousel's declared container
      (`apps/web/tests/e2e/editor-panel.e2e.spec.ts:291-301`).
    - `MIN_CASING_PIXELS` went 900 → **300**, confirmed at
      `apps/web/tests/e2e/pixel-counter-witness.adversarial.desktop.e2e.spec.ts:99`. **A
      re-measurement, not a lowered bar**: the old floor was half of 1 923 measured 2026-09-07; ADR
      0107 Decision 5 halved the highlight, the casing is a sum
      (`SELECTION_OUTLINE_WIDTH_PX + 2`), so the visible near-black rim went 2 px → 1 px, and the
      count is now a deterministic **616** (measured twice, per the file's own doc comment at line
      86). The count fell **3.1x rather than 2x** because anti-aliasing at a 1 px rim blends the edge
      toward the front colour; **the rim is now at its resolution floor** — a further thinning has no
      pixels left to give.
  - ~~**After Gate O2, M6B still owes one thing**: ADR 0105's e2e project split, the next bullet.~~
    **After Gate O2, M6B owes nothing but the push, and the owner has now explicitly authorised it.**
    The e2e split shipped at `b60f298`. The rebase rewrote `m6b-internationalization`'s history, so
    it cannot be fast-forwarded and a force-push is the only route.
  - **Environment note for future e2e runs, not a product finding:** the first two e2e attempts of
    this session ran **zero tests**, because a peer session kept a `pnpm --filter @lemnaria/web dev`
    running in the same directory, and Next 16 refuses a second `next dev` there regardless of
    port — `E2E_PORT` (default 4320, per `apps/web/playwright.config.ts:17`) does not sidestep a
    blocker on `:3000`. It presents as a green-looking, test-free exit rather than a bind error, and
    cost two full cycles; see `docs/best-practices/ci-and-local-gates.md`.

- **~~Engineering deferral —~~ SHIPPED 2026-09-10 at `b60f298`: the `e2e` CI job splits by Playwright
  project.** ~~**As of 2026-09-10 this is the milestone's only remaining engineering work, and it waits
  on Gate O2 rather than on any wave.**~~ **It did not wait**: the split landed during the owner's
  review round, and with it **the ceiling came back down from 75 to 45 per leg**. ADR 0105 carries
  the implementation note and an in-place amendment to its decision 2 reasoning. **No CI run of the
  split legs is claimed here**, because none was reported to this pass. The paragraph below is kept
  as the record of why it was done. Owner ruling, 2026-09-10: *"do it just after you will finish the M6B milestone"*, and
  recorded in
  [ADR 0105](decisions/0105-the-e2e-job-splits-by-playwright-project-rather-than-raising-its-ceiling-again.md).
  Run 34407768425 was cancelled at test **161 of 186**, 49.4 minutes into the specs, with **every
  test that ran passing** — the suite is simply longer than its ceiling (~57 minutes of job against
  a 50-minute cap). The ceiling is raised to **75** at `4aa3e0a` to carry M6B, which adds a second
  locale and will grow the suite again; that is the **third** raise (25 → 45 → 50 → 75) and is
  explicitly the last. The replacement is a matrix over `--project`, splitting `mobile` (28.6 min,
  120 tests) from `desktop` (~27 min, 66 tests) along the seam `playwright.config.ts` already draws.
  **`workers` stays at 1** — two cores, three.js compiled on first paint, and one shared Neon
  database the suite writes to; ADR 0105 rejects that option on the merits rather than deferring it.
  ~~**Not started, and deliberately not started during M6B**: restructuring the gate that measures a
  milestone while that milestone is open makes a failure ambiguous between the split and the wave.~~
  **Superseded by what happened: it shipped while M6B was still open, on the gate rather than on a
  wave.** The argument above was about not confusing a wave's failure with the split's; every wave
  had already shipped when it landed, so there was no wave left for it to be ambiguous with.

- **The configure screen's chrome does not match the design reference, on either shell — owner
  rejection, 2026-09-09.** *"I wanted to be same as in reference, SAME, because this is the design I
  made and approve"*, and *"on mobile same shit, you done what you wanted not what is in reference"*.
  Ruled in [ADR 0104](decisions/0104-the-mockups-are-the-chrome-specification-and-the-strips-own-row-is-withdrawn.md):
  the mockups are the specification for screen 2's chrome, **the settings strip's own row is
  withdrawn on both shells**, and the whole-kitchen settings become the single pill frames D2A and 2A
  draw — with frame 2A's own `+2` counter, which was never implemented and is the reason the project
  spent ADR 0082, ADR 0094 and two waves containing a row the design never asked for. ADR 0082
  decisions 2, 3, 4 and 8 and ADR 0094 decision 2 are amended **in place**, struck rather than
  deleted. The plan is
  [`milestones/chrome-parity-with-the-design-reference.md`](milestones/chrome-parity-with-the-design-reference.md)
  — ~~**not started**~~ **and this word is almost certainly stale, flagged 2026-09-11 rather than
  corrected, because this pass could not verify it.** `main`'s log carries `d1f3497` *"fix(chrome):
  two defects adversarial QA found, and the gates that name them"* and `b489f02` *"test(e2e):
  re-point nine assertions the chrome-parity wave made stale"*, which is not the shape of an
  unstarted wave. **What the wave shipped, what it verified and what it left open is not recorded
  anywhere this pass read** — the milestone plan still reads as a plan. The next session to touch
  this bullet should close the wave out against its own acceptance criteria rather than trusting
  either this sentence or these two commit subjects. **No owner question blocks it**; the four it
  carries all have defaults.
  **Four owner rulings of 2026-09-09 are in the record**, each with what it was chosen over.
  (1) *Narrowing is a ladder*: all labels whole with D2A's `│`; then as many whole labels as fit plus
  `+N`; then one whole label; then one **ellipsised** — so the swatch, one label and the counter are
  never given up. The count is a **measured fit**, so **no width threshold is introduced** and
  ADR 0094 criterion 4i is met as written. (2) The **`Lemnaria` wordmark drops between 900 and
  966 px** — ruled on the corrected premise that it is *not* needed to prevent overflow but buys a
  readable setting name against a `P…` stub, and chosen over both keeping the stub and letting
  frame 2A serve narrow widths. That discharges the reservation
  `apps/web/tests/e2e/top-bar.desktop.e2e.spec.ts:165–174` placed on the element. (3) **ADR 0065's
  flagged-total sentence leaves the top bar for the scene**, chosen over letting the desktop bar
  grow — so the header keeps frame D2A's shape at every width, flagged or not, and **`1cc86d8`'s
  9.28 px trade is retired rather than repaid**; the gate that asserts that growth is re-pointed to
  assert its absence. (4) **The kitchen's colour joins the pill** — *"if it fits, it should be
  displayed also"* — making four settings in the order
  [ADR 0099](decisions/0099-a-colour-is-chosen-at-two-levels-and-the-cabinets-wins.md) decision 9
  already ruled. **The owner reviews the implementation in a browser before any QA is dispatched.**

- **M6's remaining work is verification and two owner rulings — as of 2026-09-08 (evening).** Every
  wave row but 6Y is DONE and the branch `fix/m6-remediation` is green: domain **3729**,
  three-adapter **3022**, web **2005 and no skips**, persistence **282**, typecheck / lint /
  `format:check` clean, **120 commits ahead of `main`** at `ca1310f`. What is owed before M6 can be called closed:
  - **~~No browser has seen any of 2026-09-08's work.~~ DRIVEN 2026-09-09**, evidence in
    `testing-reports/vis6z-2026-09-09/` (20 captures, gitignored). Both waves render correctly.
    ADR 0099: the cabinets repaint on a global colour, a per-cabinet override changes only that
    cabinet and survives a second global change, and *Culoarea bucătăriei* clears the override —
    price unchanged at `101 000 MDL` throughout. ADR 0103, by pixel diff over the top-row band at
    both settings: delete re-plans nothing (0 px), a regular base beneath makes the top recede
    (493 px at 600, 784 px at 700), a full-height body deepens it, and the round trip is exact
    (0 px). The worst-case 400-over-700 discontinuity was inspected close up — worktop continuous
    into the corner, plinth on the floor, no tear, no intersection, no floating body. **Zero console
    errors**; the only warning is the known `THREE.Clock` deprecation. `pnpm --filter web build`
    passes on current HEAD.

    Two process notes. **The tree was not frozen** — this session landed `eeedf85` and a `dist`
    rebuild mid-run, against its own standing rule; the agent detected the 8-commit drift, re-ran the
    whole 6Z check against the current build and reports byte-identical results, which is what makes
    the evidence usable. And **a screenshot written anywhere Turbopack watches resets the running
    design**: it produced a false "the kitchen reverted to white", caught by the agent from
    `[Fast Refresh] rebuilding` / `Context Lost` in the console rather than filed as a defect. The
    MCP screenshot tool can only write inside the repo, so every future visual run needs a path
    outside the watched root and a per-step readout guard.

    **Still owed here**: a CI runner pass. Local rendering says nothing about runner timing.
  - **The former browser obligation, verbatim:** Wave 6Z's own tier calls for visual
    verification and it was not run; the scene-colour wave's on-screen claim is proved through the
    real record builder in tests but never rendered. The owner has said they will do the manual pass
    themselves after a production deploy, so this is a **CI Playwright** obligation, not a manual one.
    A green local 3D e2e run proves nothing about runner timing.
  - **~~Independent QA on wave 6Z~~ RAN 2026-09-08 and found a real defect, now fixed
    (`b699cfa`, `86770ac`, `eeedf85`).** `affectedColumnKeys` read ADR 0103 decision 3's set as the
    occupied key, the keys the split created, and the keys whose `hasFullHeightUnder` **flipped** —
    so an **ordinary** body inserted into a slot that overhangs a neighbouring column was missed by
    all three, and the overhung top kept a lifted depth nothing under it justified. That is the
    owner's **S1**, and it is exactly why decision 3 rejects the flip-triggered design; the rejection
    had been applied to the column-membership route and not to the overlap route. Fixed with a third
    clause over `overlapsAlongWall`, exported from `void-engine.ts` rather than copied.

    **The same-wall guard on that clause is load-bearing, and its absence was caught by the wave's
    own offer sweep.** Both walls originate at the same corner, so without `placed.wall ===
    column.wall` the clause compared two coordinates that mean different places and re-planned a body
    across the room: the sweep read **79 re-plans where 24 were pinned**. With the guard it is 786/24
    again. **The pin being exact rather than a floor is what caught it.**

    **Why the count is unchanged is not "the clause never fires here"** — QA corrected that reading
    and pinned the correction. Wall A's column extents overlap each other (`A|0.45` spans 0..900
    across `A|0.30` at 0..600 and `A|0.75` at 600..900), so an ordinary insert on that wall reaches
    two neighbouring keys one tap from load. The clause fires; the bodies it reaches already stand at
    the depth their column decides, so `replanOne` passes them through by identity. It changes
    *which* members are asked, never the answer — and the pin exists so a later wave cannot read the
    unchanged count as a dead clause and delete it.

    QA's 19 other store cases held: the §5.3 swap reaches the re-plan at both settings, three
    insert/delete rounds accumulate nothing and replay byte-identically, an insert that re-plans
    nothing adds exactly one object, a re-planned top still follows `setCabinetDepth` both ways, the
    `finish` key stays absent under a whole-kitchen colour, and the frozen map is identical across
    the swap.
  - **Independent QA on the scene-colour wave** — still owed. Both were gated
    by their own authors' tests, which is not the same thing. The one independent round that did run
    this day found an insert building a 600 mm sink base through a wall, against a ruling the owner
    had given in one word, while its author's commit message claimed the opposite.
  - **The clean-code and logic review pair** on the 2026-09-08 waves. The pair covering the evening's
    audit-remediation commits (`b1185dd..d426c5d`) was dispatched 2026-09-08; the pair covering wave
    6Z and the scene-colour wave has not been.
  - **~~Two owner rulings~~ ALL FOUR RULED AND SHIPPED, 2026-09-09.** The owner answered every open
    question in one round, and each answer is now in the tree with its regression:
    - **M6-AUD-013** — *remove the desktop dim* (`fca2ee8`). Both shells are genuinely non-modal, so
      `aria-modal`'s absence is true in every input mode rather than the weaker of two answers that
      disagreed. Click-outside-to-close on desktop went with it, deliberately; Escape and the close
      button remain. The e2e case that clicked the scrim is replaced by the assertion the change
      exists for — a pointer can reach the page behind the open popover — asked of
      `document.elementFromPoint` rather than a locator, so a fixed overlay under any class name
      fails it.
    - **M6-AUD-014** — *valid, but no price* (`c6610cf`). Zero placements stay loadable, shareable and
      refused at no seam, which is what M7 needs the day it produces an empty proposal. The bar
      carries the owner's own sentence where the figure would be, and the breakdown reports
      `unavailable` so no control opens it and no tier is rendered *inclus* over an empty kitchen.
      The breakdown requires **both** halves — no cabinet lines **and** no groups — because absent
      lines beside groups naming bodies is not emptiness, it is the divergence that surface refuses
      to render, and the first half alone swallowed that guard.
    - **Backlog 50** — *mark, never refuse* (`1a004ee`). See the entry below; every stored document
      still loads.
    - **Backlog 60** — *structural cabinetry follows the kitchen, appliances never do*, with open
      shelves inheriting by default (`fde1efc`, `8f08182`, ADR 0099 Amendment B in `ca1310f`).

- **What the 2026-09-09 waves landed, and the one thing each got right that is worth keeping.**
  - **Backlog 50's gate rediscovered its own defect.** The owner ruled `mark`; the *reach* was an
    engineering call and the coordinator's first instruction — measure from `occupiedDepth` — was
    **wrong**, because two worktop slabs meeting at an L-joint is what a corner is (ADR 0025), and
    that reach marked the shipped kitchen and broke twelve assertions on accepted documents across
    two packages. The carcass seat is the reach, which is what entry 50's own 80 mm and 31 mm
    figures had said all along. Then `qa-6x-slide-witness` at 700 mm turned out to be a **true
    positive**: its fixture swaps the setting and moves no placement, so the carcass goes 560 → 660
    against a return still at 580 and the wall band 291 → 361 against one still at 330 — **exactly
    the 80 and 31** the entry was opened on. The new code found the original defect in a fixture
    nobody built for it.
  - **Backlog 60 separated following from being visible.** `applyBodyFinish` paints declared surfaces,
    so a declaration flip alone can be a no-op on screen. Every body's rendered colour was measured
    off the built object before and after: three corner doors moved in the first wave, the shelf's
    six boards in the second, and `base-corner-return-320` moved nothing **and owes nothing** — its
    only cabinetry surface is the carcass interior every body shares. That is recorded as a
    conclusion, not a deferral.
  - **The wrong fix was measured rather than argued down.** Widening `FRONT_MESH_NAME` for the shelf
    would have changed which meshes count as a handle's parent and what a whole-room repaint touches;
    a census found `side_left`, `side_right` and `back_panel` are also built by the dishwasher, the
    800 sink and the oven tower. Applying it anyway turns **26 adapter tests red across five files**.
  - **~~`setWidth` does not raise the mark ADR 0065 requires.~~ WITHDRAWN 2026-09-08 — there is no
    defect here, and this entry was wrong twice before it was right.** Re-measured end to end: on
    wall B at 700, recorded `B|2.72` is 600 wide and published is 500; `setWidth(800)` is accepted
    with `lastRejection === null` and the body ends at **3020** on a **2920 mm** wall — and
    `validateDesignForCatalog` then reports **`PLACEMENT_PAST_WALL_END`** and
    `COLUMN_EXTENT_PAST_WALL_END`. That is precisely what ADR 0065 decision 1 rules (marked, warned,
    not moved, not refused) and what ADR 0069's amendment names as the deliberately untouched
    width-resize consequence.

    Kept as a struck entry rather than deleted, because the way it went wrong is the lesson. An
    implementer reported *"`validateDesignForCatalog` returns `[]`"*; that sentence was about the
    **fixture at load**, before the resize. It was read as being about the **result**, and the
    misreading was then written into this file and reported to the owner as an outstanding defect —
    twice, once as an open product decision and once as a missing mark. **A quoted measurement is
    about the state its author measured, not the state you are asking about.**
  - **Wave 6Y** — the only open wave row. Does not block: the defect predates all of this on `main`,
    and its witness is pinned positively.
  - **The M6 close-out sections ADR 0098 and ADR 0101 each ask for.** ADR 0098's is largely
    discharged: the sink's 600 mm parity re-baseline is recorded in `docs/backlog/open.md` entry 41
    and carried by its own commit (`0ff3faa`). ADR 0101 decision 2 was executed on 2026-09-08.

- **The 2026-09-08 audit-remediation round — what it closed, measured rather than asserted.**
  - **M6-AUD-006** needs no work: the shape is ruled and the owner deferred it twice (ADR 0100).
    What was unenforced was decision 5 — copy and coefficient move together — and
    `apps/web/tests/price/aud-006-depth-note-and-price-move-together.test.ts` now couples them,
    deepening the kitchen through the real `setCabinetDepth` and demanding identical totals line for
    line beside the shipped sentence. Proved red by adding one bani at 700.
  - **M6-AUD-008 is measured on both halves.** Backlog 51: a mixed-chain column is **unreachable
    through the offer list** — 400 offer rows over 29 targets on the seeded and fully emptied
    kitchen at both depths name no `wall-map` body, the two that exist refuse insert, replace and
    delete, and their column opens no void. Backlog 50: the corner blindness is pinned as a witness,
    with the same recorded space reported on wall A and silent on wall B inside the 560 mm the corner
    body reaches. The witness also records something wider than the backlog states — the sweep
    returns early when a document carries neither `emptyColumns` nor `columnExtents`, so two
    placements in one span are never compared on either wall.
  - **M6-AUD-009 is closed.** The four skipped width-reachability cases were un-skipped on
    2026-09-08 (the ratchet had been fixed by later waves and nobody returned to them), and
    `happy-dom` is now declared **per file** so focus logic has a DOM without moving 1,900 node tests
    onto one. Two suites: the breakdown's focus-in / Escape-after-focus-left / focus-restored, and
    the settings sheet's `inert` screen — the half of "modal" a scrim cannot do.
  - **M6-AUD-011 is diagnosed and needs nothing here** — `docs/backlog/open.md` entry 58.
    `three@0.184.0` deprecated `Clock` at r183; `@react-three/fiber@9.7.0` constructs one in its own
    store. No change to this repository can silence it.
  - **The remaining skipped test in the tree is deliberate**: `kitchen-stage.e2e.spec.ts`'s mobile
    highlight case, whose patch of scene is behind §9's sheet at 390 x 844. It is asserted on desktop
    instead, and the file says so.

- **Engineering obligations left by the 2026-09-08 QA round.** Recorded here rather than in
  `docs/backlog/open.md`, which is for product behaviour observed in use and says so in its own head.
  - **~~ADR 0101 decision 2 was ruled and never executed.~~ DONE 2026-09-08 (`a4c41f0`).**
    `neverMigrated` is now `neverMigratedByAResize`, and its comment records what a depth change
    actually does, **measured rather than restated from the ADR**: the row's entry goes
    `frameDepthMm` 561 -> 661 and declares `follows: "cabinet-depth"`, so a depth change reaches and
    rebuilds it — but its `buildId` is the same at both settings, which is the only sense of
    "migrated" that test measures. The ADR says *reach*; writing *migrate* here would have been
    wrong in the file's own vocabulary.
  - **~~Two shipped tests can pass for the wrong reason.~~ BOTH FIXED 2026-09-08 (`15a59e2`,
    `d426c5d`).** `cabinet-depth-source.test.ts` now builds a wall carcass at an **off-map** 555 mm,
    which is the only input no lookup can invent — with the map lookup restored inside the adapter
    the two "builds a wall carcass at the N mm row" cases stay green and the new one fails — and it
    measures **both** deep-top rows rather than one. `sink-front-clearance.parity.test.ts` criterion
    3 now records what it measured and demands the ruled depth still be declared, so pointing the
    constant at an undeclared 650 turns it red instead of asserting nothing. The original text
    follows.

    **Two shipped tests can pass for the wrong reason.** `cabinet-depth-source.test.ts` builds only
    the declared `(cabinetDepthMm, wallDepthMm)` pairs, so a builder that re-derived the number
    through ADR 0028's map inverted would reproduce both rows and pass; it also measures only one of
    the two deep tops and only the decomposed body. `sink-front-clearance.parity.test.ts` criterion 3
    loops the declared depths and `continue`s at every one but 600, so it asserts nothing the day 600
    leaves the declared map (ADR 0093 decision 1). Both are **covered** by the QA files added
    2026-09-08; the weakness is in the owning files, which still claim to be the gate.
  - **~~`sink-front-clearance.parity.test.ts` never measures `countertop_side`.~~ FIXED 2026-09-08
    (`15a59e2`).** A sixth criterion states the three slabs tiling the stone with no gap: the side
    pieces start where the back one ends and end where the front one begins. The span really moves
    (`[-180, 220]` at 600, `[-130, 270]` at 700), and seating the side slabs at the old offset turns
    **only** this case red — which is what makes the hole real. The original text follows.

    **`sink-front-clearance.parity.test.ts` never measures `countertop_side`.** Freezing the two
    flanking slabs while the aperture moves would leave a visible slot in the worktop and that file
    would pass. Caught elsewhere by M1 parity and `room-composition.parity.test.ts`, so it is a hole
    in the file rather than in the suite.
  - **`ro.ts` and `ro.json` drifted inside W3.** `f6bf6c4` added three `globalSettings` colour keys to
    both; `44fe8cd` added `ro.panel.finishFollowsKitchen` to `ro.ts` only. Not a live defect —
    nothing in `apps/web/src` reads `messages/ro.json` yet. **Information for the M6B session, not
    work for this one**: M6B and Gate O1 are the owner's own work on `m6b-internationalization`.

- **M5 wave 5E — the browser/mobile gate. Still open and still unverified.** The owner confirmed on
  2026-09-02 that their manual testing was **desktop-browser only**, which does not close a handset
  gate: a real touch digitiser, a mobile GPU and device pixel ratio, and iOS Safari all remain
  verified under emulation alone. M6 started ahead of it by the owner's decision — 5E blocks nothing
  in M6 — but it must be run before release. Read ADR 0035 (the stepper replaced the chip row)
  before writing an assertion.
- **~~A pre-release check on the `designs` table~~ — closed by the owner, 2026-09-03: there is no
  real user data.** The app is in development and no stored row belongs to a customer, so the
  migration window this entry described does not need counting and no row is worth rescuing. Kept as
  a struck entry rather than deleted, because the *mechanism* is still true and will matter the first
  time real rows exist: wave 6A3 deleted `correctPreCorrectionRoom`'s first guard, so from `eb9ba03`
  a row at `schema_version <= 2` carrying `{3600, 2400}` is corrected to `{3560, 2830}` on load —
  **going forward only**, because every save stamps `CURRENT_SCHEMA_VERSION = 3` and a row that
  leaves the set leaves permanently uncorrected. If this project ever migrates a room again, that is
  the shape of the problem.
- **The owner question ADR 0069 hands on — should the product _offer_ an insertion opening that
  lies past the end of a wall — is closed, 2026-09-04.** Distinct from marking a body the customer
  already placed, which is ruled (ADR 0065, ADR 0069). It covers both a remnant the product itself
  creates and a fabricated empty-column entry — one decision governs both. Wave 6M shipped 2026-09-03/04
  without touching it (confirmed at its close-out); the owner then confirmed **never**, on the same
  reasoning wave 6A3 already established for demo/proposed designs. **The behaviour turns out to have
  already shipped**: `packages/configurator-domain/src/clip-empty-columns-at-wall-end.ts`, wired into
  `deriveColumns` in `void-engine.ts`, clips every member-less column to its wall's own length before
  any command or load can offer it as an insertable opening. Neither wave 6M's section nor ADR 0069
  connected the shipped clip to the reserved question until this ruling; see
  [ADR 0069's amendment](decisions/0069-past-the-wall-is-one-code-family-and-severity-is-declared-per-code.md#amendment--2026-09-04-the-reserved-question-is-closed-and-it-was-already-answered-in-code)
  and wave 6M's close-out for the full record.
- **A gate is owed on the rejection banner's newly-found route, and nobody has written it.** Wave 6C's
  visual verification disproved [ADR 0024](decisions/0024-the-rejection-banner-has-no-reachable-path.md)'s
  "no refusal is reachable by construction": **a double-tap on `Șterge corpul` reaches the banner** —
  the first click deletes, the second lands on the now-void selection and refuses, both before React
  re-renders. It was captured on both shells with a controlled single-versus-double comparison (the
  total held at `91 000 MDL` while the label read `De la neschimbat`), and the ADR is amended. **But
  there is no automated gate on it**, and 6C's implementer could not reproduce it through Playwright:
  neither `dblclick()` nor `mouse.click(..., { clickCount: 2, delay: 0 })` reaches the banner — both
  yield `panel-rejection` count 0. **That negative result is worth keeping**: whatever reaches the
  refusal is not a synthetic click pair, which points at real timing or a touch gesture. Ten minutes
  once someone names the exact gesture. It belongs with **wave 5E**, which owns the handset pass.

- **One mutation is owed on 6B2's coverage, and it is a verification task rather than a defect.** The
  comparator-key swap in `packages/configurator-domain/src/queries/design-projection.ts` was never
  run, because that file carried concurrent uncommitted edits during 6B2's QA; a literal pin of the
  seeded kitchen's 26-placement line order stands in its place. The tree has since settled, so the
  mutation can now be run.
- **Five engineering items deferred out of M6 waves 6A3 and 6B2**, each named with the wave it was
  deferred out of. **None has a future wave assigned**, and each claim below was read off the tree at
  `eb9ba03`:
  - **`describeDeclared` is duplicated inside one package — the DRY threshold is passed.** *Out of
    6B2.* **Four** byte-identical copies: `pricing/price-book.ts:389`, `cabinet-depth-rule.ts:76`,
    `cabinet-handles.ts:128`, `occupied-depth.ts:91`, each
    `declared === undefined ? "nothing" : JSON.stringify(declared)`. They serve four different
    refusal messages, which is why they were written separately and why nothing failed.
  - **`priceOnePlacement` is long.** *Out of 6B2.* `pricing/price-design.ts:295-351` — **57 lines**
    against the ≤20-line convention. A chain of guarded refusals, so it splits cleanly; nothing about
    it is wrong, only long.
  - **`findExtentRoomIssues` and `findUncontainedEmptyColumns` are structurally identical.** *Out of
    6A3.* `validate-design.ts:341` and `:470` — the same four edges through the same
    `findContainmentBreaches` and `reachesPastRoomAcrossWall`, differing only in the code prefix and
    the path. **The cost is specific: a fifth edge gets added to one and not the other**, which is the
    forgotten-member failure ADR 0069 was written about, one seam over.
  - **Two validity questions whose names do not say which validity each asks.** *Out of 6A3.*
    `assertDesignValidForCatalog` / `validateDesignForCatalog` ask **complete** validity;
    `fatalDesignValidationIssues`, and `migrate-design.ts:156`'s `hasFatalIssues` over it, ask
    **fatal-only**. Since ADR 0069 the two answers genuinely differ and the names do not carry the
    distinction. **The rename was deferred as the one item here that can move the tree**, so it wants
    its own wave rather than a ride. ADR 0069's code blocks name an `isValidForCatalog` guard: that is
    the ADR's shorthand for `migrate-design.ts`'s **deleted** guard 1 and was never a symbol in the
    tree, so finding nothing by that name does not make this entry stale.
  - **A span's `kind` misdescribes what it holds.** *Out of 6A3, and it predates that diff.*
    `findExtentRoomIssues` builds its span with `toEmptyColumnSpan(extent, index)`
    (`validate-design.ts:348`) rather than `toColumnExtentSpan`, so a column extent is carried in a
    span labelled as an empty column. Harmless today because only `wall`, `along` and `top` are read
    off it — which is exactly the kind of "true by luck" the next reader of `kind` breaks.
- **SEC-001, deferred to M8 and gated.** `POST /api/designs` has no application rate limiter and no
  active retention. `milestones/M8-review-contact-success.md`'s *Launch gate* must be checked off
  before the endpoint sees real traffic. ADR 0019's 2026-08-31 correction records the decision.
  **Dated note, 2026-10-07:** "no active retention" is no longer a gap to close: ADR 0019's 2026-09-15
  note retired the 30-day retention cron (*"Nothing deletes a design automatically, and nothing is
  scheduled to"*), so the 2026-08-31 limiter + retention + WAF set cannot ship as written. The
  replacement set is M8 owner question Q19, **undecided**.
  **Dated note, 2026-10-07, later [the architect's derivation, not the owner's sentence]:** the application
  half is M8's (waves 8E to 8G and 8K; the mint is limited to 20 a day per IP address for everyone, owner's
  ruling, [ADR 0147](decisions/0147-the-mint-is-limited-to-twenty-a-day-per-ip-address-for-everyone-and-nothing-else.md)).
  **The gate does not close in M8**; it moves whole to the proposed delivery milestone
  (`milestones/M9-delivery-preparation.md`), because its WAF line is a hosting matter. Until M9 is planned the
  gate's text stays in the M8 plan's *Launch gate*.
- **Production's migration state for `0004_add_design_revision.sql` is unconfirmed** — see the note
  above under *Adversarial review remediation*. Check before deploying web code that expects the
  `revision` column.
- **Three Low residuals on WEB-001's fix**, found by the 2026-08-31 verification pass and recorded
  here because `docs/BACKLOG.md`'s own preamble sends engineering deferrals from a review round to
  this file, not there:
  - The store takes its design id from the **server response** rather than the captured save job, so
    a route answering with a different id would move the store to it.
  - Generation churn resets an identity's outage backoff, so repeated A → B → A navigation during a
    total server outage issues requests with no backoff at all.
  - The refusal maps are never pruned, so a design refused once stays refused for the tab's lifetime.
- **M2's restore drill, unchanged.** Path 2 (an export actually downloaded from Blob and restored) has
  not been re-run since the drill last ran; Path 1 (Neon PITR) has never been drilled.
- **Preview is not covered by any migration process.** ADR 0054's 2026-09-02 amendment: production is
  migrated deliberately (ADR 0020, ADR 0042), preview is migrated only when someone notices it is
  stale, as happened this session. The next migration recreates the same breakage on preview deploys
  and local dev alike unless a migration step is added to that process first.
- **The firewall is deferred to pre-launch**, ADR 0019 decision 10. Vercel currently has **zero**
  custom rules; the exact commands are in `docs/runbooks/firewall-setup.md`.
- **Application rate limiting, ~~retention,~~ BotID/honeypot and ~~the emailed edit link~~ are M8**, with the
  contact form — see the phase table in ADR 0019 below. **Dated correction, 2026-10-07:** retention is
  retired (ADR 0019, note of 2026-09-15). The emailed edit link was superseded by profiles (ADR 0115
  decision 4); whether it survives at all is still put to the owner as M8 question Q11 (the plan
  recommends dropping it; that is not a ruling).
- **Two things M4 handed M5 that are still open** (`milestones/M5-width.md`): the rejection banner's
  third requirement — "the total does not move" — waits for M6's total; and §13.3 question 1 (whether
  `insertBody`'s permissiveness versus `offersFor`'s swap-band scoping is a problem) is open and
  visible, not a rule violation.
- **Eight depth questions, recorded in `milestones/M5-width.md`** under *Not established — Depth*.
  Two gated M5 waves (carcass-vs-door, 5A; 600-vs-620, 5F) — both closed. Four travel to M6 with the
  worktop-depth control and are repeated in that plan so they are not lost at the seam; read them
  there, not here.
- **ADR 0038 expires at first release** and this is the line that must survive until then — M7 or M8
  must re-read it before launch and decide the first stored schema. Its "nothing has ever been
  stored" premise is already corrected twice by measurement (ADR 0052: 5 rows exist, `schema_version`
  1) — the record to trust is the ADR's own dated corrections, not the original premise.
- **Infrastructure state, live as of 2026-09-02.** CI green on ten gates including `e2e` (added
  2026-09-02); `.githooks/pre-push` runs the same set locally. Confirmed green on a runner, run
  `33627120272`. Vercel deploys `main` to production automatically. The backup cron
  `/api/cron/backup-designs` is registered and has produced its first export. Local development now
  has a working database — see ADR 0054 for the target (`lemn-conf-v2-preview`) and why.
- **`main` has been red since the M6B merge, 2026-09-11, and no document recorded it until now.** The
  last CI run on `main` — `34580253814`, the push of `995ad03` — FAILED, on `e2e (desktop)` only, two
  specs red: `top-bar-pill-containment.desktop.e2e.spec.ts:793` and
  `top-bar.desktop.e2e.spec.ts:202` ("cuts none of the row's own copy" at 900 px,
  `expect(measured.clippedSpans).toEqual([])`). Every other job passed. **Found during M7 wave 7F4b's
  close-out, 2026-09-17.** Not scheduled for a fix here; note the overlap — these two spec names are
  the same two wave 7H reported as one-off flakes against a loaded local run (`top-bar-pill-containment`
  and `global-colour`/`top-bar`), so what was filed as a flake may be a genuine CI-only failure.
- **No push to `m7-room-and-presets` has ever triggered `ci.yml`.** `.github/workflows/ci.yml` runs on
  pull requests to `main`, pushes to `main`, and manual `workflow_dispatch` only —
  `gh run list --branch m7-room-and-presets` is empty against 36 runs overall. The coordinator's
  attempt to dispatch it by hand failed, HTTP 403, token not authorised. **The owner has agreed to
  trigger the `ci` workflow by hand from the Actions tab, 2026-09-17**; M7 wave 7F4b's criterion 44
  ("CI is the verdict") is outstanding until that run completes — see the RESUME HERE entry below.

## The security decision — ADR 0019

The full decision is in `docs/decisions/0019-security-baseline-writes-throttling-retention.md`; do not
restate its content here. It supersedes ADR 0014 on the owner's 2026-08-25 direction that security is
the priority.

Implementation is deliberately staged across phases, per decision 10:

| Part | Phase | Status |
| --- | --- | --- |
| Write-token cookie / read–write split (decision 1) | M3 Wave 3C | **Done** |
| Save-coalescer minimum interval (decision 6) | M3 Wave 3C | **Done** — `MIN_SAVE_INTERVAL_MS = 1000` in `apps/web/src/persistence/save-coalescer.ts`, confirmed in the current tree. STATUS previously carried this as an open defect; that was stale |
| Application rate limiting, ~~retention cron, emailed edit link,~~ BotID/honeypot | M8 | Open, with the contact form. **2026-10-07:** the retention cron was retired by ADR 0019's note of 2026-09-15; the emailed edit link was superseded by ADR 0115 decision 4 and is still M8 question Q11 |
| WAF rules | ~~Pre-launch, after M7~~ **The proposed delivery milestone M9** (2026-10-07: hosting is planned separately; the architect's derivation) | Open — zero custom rules today |
| The mint's limit (decisions 3, 4, 5, for the mint) | M8, waves 8E to 8G | **Superseded 2026-10-07 by [ADR 0147](decisions/0147-the-mint-is-limited-to-twenty-a-day-per-ip-address-for-everyone-and-nothing-else.md):** one counter per IP address, 20 a day, for everyone. Not built yet. Open: Q32 (IPv4 as one address or a /24) |
| The launch gate (SEC-001) | ~~M8~~ **M9** (the architect's derivation) | The application half is M8's; the gate itself is open and moves whole |

One plan constraint worth keeping here rather than only in the ADR: **this Vercel plan permits exactly
one WAF `rate_limit` rule.** A second returns a misleading 401; the edge cannot express per-endpoint
policy, so every per-endpoint limit is application code.

## What to do next

> **RESUME HERE — 2026-10-17: waves 8J2 (planned as "8N"), 8U and 8V are BUILT AND REVIEWED, and their documentation is closed. Branch `m8-mail-and-empty-space-merge`, local, NOT pushed; code HEAD `0d21f388`. M8 is NOT done.** [Commit subjects read from `.git/logs/HEAD`; owner rulings and review outcomes relayed by the coordinator; the scribe has no shell and ran nothing.]
> **8J2 — the shop's notice through Gmail SMTP by nodemailer:** plan `49737d9c`, S1 `b51899a6`, S2 + QA `fb15fa08`, S3 + QA `0da63d6a` (subject: *"whole e2e 1050 passed"*), review fix-up `58ab3695`. [ADR 0164](decisions/0164-the-shops-notice-leaves-through-gmail-smtp-by-nodemailer-behind-the-unchanged-port-and-the-stored-mark-is-the-only-guard-against-a-second-notice.md) **Accepted**; the wave id is 8J2 (the plan's file keeps its `8N-…` path). Q61–Q63: defaults built, not recorded as answered. Backlog 160 closed.
> **8U — adjacent empty spaces merge anywhere; 800 caps the cabinet, not the space:** plan `fcf6b419`, `8c17410d`, `4190b2a7`; S0 `6d2e1ec0`, S3 `0f85ed23`, S1 `1e2621e2`, S2 `62fee695`, S3b `de0a0171`, S4 `a70c974b`, round A `c15dc6e5`, S4b + round B `e5fe5223`, `9c69f1c0`, review fix pass `2b2b0511`. [ADR 0166](decisions/0166-adjacent-empty-spaces-merge-whatever-their-total-and-800-mm-caps-the-cabinet-not-the-space.md) **Accepted** (Q-8U-1 = (b), Q-8U-2 = (a), **Q-8U-3 = (a) ruled, not built**). **S5 (retire the 800 mm cuts inside the commands) is not built; behaviour-free; backlog 255.** Known limits recorded: odd-width offered-then-refused (245), tolerance-chain order dependence, **reachable through `setCabinetDepth`** (246; S4b's "census 0" corrected), the U-corner pair (247). Pre-existing defects pinned by witnesses: depth round-trip drift (243), width funding into the U's right corner base (244). DEVELOPMENT-SPEC §3.2, §4, §5.2, §11 rows 25–27 amended.
> **8V — the done page shows the customer's own design link; the shop's e-mail is branded HTML led by a frozen view-only link:** plan `2b71c19b`, S1 `9aa11d34`, S2 `f2b1095f`, S3+S4+S6 `53f47c88`, S5 `a079a797`, S7 `7ca2d443`, e2e repoint `c218f4e1` (subject: *"mobile e2e 114 + 55 passed"*), review fix pass `0d21f388`. [ADR 0165](decisions/0165-the-shops-notice-is-a-branded-html-email-with-a-plain-text-fallback-led-by-a-frozen-view-only-link-to-the-kitchen-as-sent-and-the-done-page-shows-the-customers-own-design-link.md) **Accepted** (Q-8V-1 = (a), Q-8V-2 = yes); ADR 0164 Amendment A. **The callback sent view keeps the reference** (coordinator decision; the plan's "delete `SentReferenceCard`" is struck). Over-budget HTML goes as text only; loopback origins only beside the e2e fake-mail flag.
> **Verification:** only what the commit subjects above carry. QA and review rounds ran ("built and reviewed" [relayed]); the scribe read none of their reports, and whether the planned visual reviews (8U criterion 18, 8V S7) and security readers ran was not relayed separately. **Not run, per anything relayed:** `pnpm check`, `pnpm ci:local` at `0d21f388`, a deployment, a real phone, the quoted one real send. (A plain-text notice did reach the owner before 8V — 8V plan §1, [owner] — but its provider, environment and headers were not quoted; the HTML send is open.)
> **M8 stays open for:** (1) **the M8 test audit** over the 8Q2, 8M2, 8J2, 8U and 8V tests (ADR 0152 Amendment A) — **backlog 249 (`qa-5b4b` "merges four abutting 200s into one 800" cannot fail its title) blocks M8's close until the auditor retitles or deletes it**; (2) the owed live persistence run of `findSentReference`, alone (ADR 0155); (3) 8T (the owner, a real phone, a TLS host); (4) `pnpm ci:local` in full, quoted, before any push. `pnpm gate:launch-placeholders` stays red by design until Q3.
> **OWNER-SIDE OPEN LIST (added to the 8M2 list below, which still stands):** apply **`0010`** and its one grant (`INSERT, SELECT` on `contact_submission_views`) on **preview, then production**, before the code ships there (backlog 254; [runbook](runbooks/applying-a-table-migration-and-its-application-role-grant.md)); set **`LEMNARIA_PUBLIC_ORIGIN`** per environment, add-only (`DIGEST_SECRET` and `CLIENT_NETWORK_SOURCE` reported already set [relayed; environments not named] — this supersedes the `CLIENT_NETWORK_SOURCE` item in the 8M2 list below); the three mail variables on Vercel Preview and Production, add-only — **not reported done** ([environments-and-resources.md](best-practices/environments-and-resources.md)); **the one real send from Preview**, opened in Gmail web, Gmail Android and iOS Mail, light and dark, and the button opened on a phone that never saw the design; the owner preview of the notice (`preview:lead-notice`); **copy approvals**, including the provisional notice and done-page strings and the Russian leaves that need re-signing; Q61–Q63 if the defaults are not wanted; Q3's real shop number; backlog 236 (`deploy.yml` F1).
> **Open test hygiene:** backlog 232 (live files calling `neon()` at `describe` scope fail to load with the variables emptied; the non-live recipe does not hold), 145 (the unseeded facing-labels test, flaky again), 249 (above).
> **Still owed from 8M2's close, not written here:** dated notes on ADR 0159, 0114 G, 0148, 0156, 0095, and the M8 plan's struck lines. (ADR 0153 now has a 2026-10-17 note for 8J2/8V; 8M2's owed 0153 note is not it.) 0009's owner steps and the test-database leftovers below still stand.
> **Plans:** [8N/8J2](milestones/done/8N-nodemailer-gmail-notification.md), [8U](milestones/8U-merge-adjacent-empty-spaces.md) (its close note holds the table of code comments that cite the plan, to repoint before archiving), [8V](milestones/done/8V-done-page-link-and-shop-email.md). Nothing is archived: M8 is not done. New backlog 243–255.
> **What to do next:** (1) the M8 test audit (it must clear 249); (2) a developer repoints the code comments listed in the 8U close note and fixes the stale comment of backlog 252; (3) the coordinator's `findSentReference` live run and `pnpm ci:local` in full, quoted; (4) the owner's steps above; (5) 8T. **The entry below is the previous one (8M2 closed), kept; its "Next: 8T" is superseded by this list.**
>
> **RESUME (previous) — 2026-10-14, later: wave 8M2 is CLOSED (local, NOT pushed; code HEAD `c6374732`). M8 is NOT done. Next: 8T, which needs the owner and a real phone on a TLS host.** [All of it relayed by the coordinator; the scribe ran nothing; hashes from `.git/logs/HEAD`.]
> **8M2 shipped:** S1 `9f428a00`, S2 `13f5913b`, S3 `14ee66a0`, S4 `af476f08`, S5 `ad432ad9`; QA `e6add05e`, `eff49c5e`, `c6374732`; review fix-up `b25847f2`. **S6 (a server refusal) was NOT built: Q55 was answered (a).** [ADR 0163](decisions/0163-the-design-goes-to-the-shops-whatsapp-an-unchanged-kitchen-already-sent-for-shows-its-request-and-a-call-and-the-shops-number-is-one-constant-a-launch-gate-refuses.md) is Accepted (Amendments A and B); ADR 0160 has dated notes. **Evidence [relayed, coordinator-ran]:** whole e2e **1050 passed**; unit domain 7748, three-adapter 4284, web 10428; mobile shard maximum 105 of 125; any-kind twin 48 of 50. **Visual check [relayed; emulated Chromium only]:** 390 x 844 in ro and ru, done pinned region 144 px (17%) against the 422 tripwire, already-sent view, 5B (call link 11 px under the retry), unavailable page: all pass. Close: [M8 plan, *8M2 as closed*](milestones/M8-review-contact-success.md). New backlog 234 to 242.
> **A limit (beside Q55 (a)):** after a lost answer, review and browser Back, the contact page shows an empty form for a kitchen that may already be sent (no re-ask on a history restore; an inference that a stored request would be missed; test-observed only for the zero-reload case). Same class as plan risk 6.
> **M8 stays open for:** (1) the incremental test-audit pass over the 8Q2 and 8M2 tests; (2) the owed live persistence run of `findSentReference`, alone (ADR 0155); (3) 8T (the owner, a real phone, a TLS host); (4) `pnpm ci:local` in full, quoted, before any push. `pnpm gate:launch-placeholders` is **red at HEAD by design** until Q3.
> **OWNER-SIDE OPEN LIST:** copy approvals still pending (S2's ro/ru leaves; four Russian leaves needing re-sign); Q9's next-step texts; Q3's real shop number (the only thing that turns the gate green); `CLIENT_NETWORK_SOURCE` at the real deployment; applying migration `0009` and its two grants on preview and production (below); the test-database leftovers: two real submissions from the visual check (designs `Sbegi2Yd6M5d7WMNpRTiL`, `gO6QgZfLpC4ZEAaAPCYKI`) and the rows of backlog 234 (ADR 0151: nobody removes them); the answer on backlog 236.
> **Owed documentation, not written at this close:** dated notes on ADR 0159, 0114 G, 0153, 0148, 0156, 0095, and the M8 plan's struck lines (listed in the 8M2 close).
> **The entry below is the previous one (8Q2 closed), kept; its "Next: 8M2" is history.**
> **RESUME (previous) — 2026-10-14: wave 8Q2 is CLOSED (local, not pushed; code HEAD `3cceecb4`). Next: 8M2, then 8T.** M8 stays open for 8M2, 8T and the incremental audit pass over the tests of 8Q2 and 8M2. [All of it relayed by the coordinator; the scribe ran nothing.]
> **8Q2 shipped:** S1a `0786f547`, S1b `bf4527c2`, S2 `ebd2d3a5`, S3 `5d34c4e0`, S4 `3ed89559`, S5 `89ce89f4`, QA `bc1c37ac`, review fix-up `3cceecb4`. [ADR 0162](decisions/0162-csp-reports-are-kept-in-a-fixed-size-table-of-our-own-marked-by-the-server-that-wrote-them-and-written-best-effort-after-the-limiter-allows-them.md) is Accepted with Amendment A; ADR 0161 has Amendment C. **Evidence:** QA killed 53 unit-level mutants, attacked criteria 1 to 18, ran a live pattern differential over all Unicode scalars (PostgreSQL 18.6, test database, 96 of 96 plus the sweep). Reviews: security no exploitable issue, logic minor, clean-code no defect in the core flow. Gates at HEAD: typecheck, lint, `format:check`, boundary 0; vitest persistence 3290, web 10218, three-adapter 4284 passed. **Whole `CI=1` e2e: 1024 passed, 2 failed** (`global-colour.e2e.spec.ts` 208 and 230; passed 7 of 7 alone; load flake, **not proven**, backlog 228). Teardown: suite server stored 0 rows, 9 second servers stored 131 (131 removed); `csp_reports` back to 0 on the test database. Close: [M8 plan, *8Q2 as closed*](milestones/M8-review-contact-success.md). New backlog 228 to 233.
> **OWNER ACTIONS for `0009` — NOT DONE BY ANYONE; the application-role proof (criterion 7, live half) is UNVERIFIED until then.** `0009` is applied and frozen on the **test database only** (ledger 9). (1) Apply `0009` on preview, then production, with the migrate command. (2) Read `pg_default_acl`. (3) Issue exactly the two `GRANT`s. (4) Run `application-role-privileges.test.ts` as `app_designs` and quote the `reached database … as role …` line. Steps and checks: [`runbooks/applying-a-table-migration-and-its-application-role-grant.md`](runbooks/applying-a-table-migration-and-its-application-role-grant.md); until then the sink stores nothing there and logs `csp-report-unstored`.
> **The entry below is the previous one (2026-10-13, later), kept; its "S1a is dispatched" is history.**
> **RESUME (previous) — 2026-10-13, later: the M8 test audit is done, the owner has answered, and the order is 8Q2 → 8M2 → 8T. Wave 8Q2 S1a is dispatched.** M8 is not done. [All of it relayed by the coordinator; the scribe ran nothing.]
> **Test audit, M8:** [`docs/test-audits/2026-10-13-m8-review-contact-success.md`](test-audits/2026-10-13-m8-review-contact-success.md), baseline range `437022f3`..`d61bfd6d`. **Three "cannot fail" rows (C1, C3, C4), fixed in `2dc0da0a`; every audited mutant was killed.** Held: **H1** (the contact-answer's 60 s unreadable wait; no dated record fixes it) and **seven unguarded-behaviour notes** are backlog 220 to 227. **The push gate was red from a stale shard test pin** (R1), fixed in `a3a37418`. **The next audit's baseline is `d61bfd6d`.** **M8 stays open until 8Q2, 8M2 and 8T close and an incremental audit pass has covered their tests.**
> **Owner answers, 2026-10-13:** **Q49 = (c)** (none in M8; check at the M9 host). **Q44 = (b)** (WhatsApp goes to the shop's number; the placeholder is the same constant as the main phone). **Q45** = the already-sent page with call advice (planned in 8M2). **Q50 to Q54, defaults taken** (8Q2 stays in M8 before 8T; 10,000 reports; no age delete; the log line is kept; runbook queries). **Q55 to Q60, 8M2's defaults taken** (Q55 a hard block, page-only; Q56 (a); Q57 (a); Q58 copy as drafted; Q59 none; Q60 (a)). **F3 = fix** (narrow, in 8M2). The locale pill's exemption is kept. **Register = informal tu / ты everywhere** (the owner, after trying the formal one). **Backlog 146: no production data exists; the caveat is dropped.** **Q3, the shop's phone, is a placeholder until the real number; the real number is the only thing that turns the launch check green.**
> **Plans and records:** [8Q2](milestones/done/8Q2-csp-report-table.md) with [ADR 0162](decisions/0162-csp-reports-are-kept-in-a-fixed-size-table-of-our-own-marked-by-the-server-that-wrote-them-and-written-best-effort-after-the-limiter-allows-them.md), and [8M2](milestones/done/8M2-shop-whatsapp-and-already-sent.md) with [ADR 0163](decisions/0163-the-design-goes-to-the-shops-whatsapp-an-unchanged-kitchen-already-sent-for-shows-its-request-and-a-call-and-the-shops-number-is-one-constant-a-launch-gate-refuses.md); both ADRs are **Proposed** (not built). **Backlog 219 is now scheduled in 8Q2** and its earlier M9 trigger is overridden.
> **What to do next:** 8Q2 (S1a in flight), then 8M2, then 8T; `pnpm ci:local` in full at HEAD, quoted, before any push. **The entry below is the previous one, kept.**
>
> **Previous entry, kept — RESUME HERE — 2026-10-13, after wave 8Q. Wave 8Q (the CSP enforces) is DONE as built, reviewed and committed, local, not pushed, (the shard gate was red at `5c055950` and is fixed, below). The next wave is 8T.** M8 is not done; M8's close includes the first test audit (ADR 0152 Amendment A).
> **8Q**, code HEAD `5c055950` on `m8-review-contact-success` [commit subjects read from the session's git status; the scribe ran nothing]: S3 fix-up `804436f9`, S4 `8b6e1445`, S5 `93be3bc9` (the flip), QA `e2eb3c3a`, review fix-up `5c055950`. **What shipped:** the CSP enforces (one constant); violations reach `POST /api/csp-reports`, counted by the limiter at 100 an hour per network block and reduced to closed values (one `[csp]` log line, nothing personal); no customer-reachable document is left without a nonce; Zod runs without eval, set in the domain package; the whole `CI=1` e2e run fails if the suite's server counted any report. Decisions and reasons: [ADR 0161](decisions/0161-the-csp-enforces-its-violations-reach-the-applications-own-counted-endpoint-and-the-mode-stays-one-versioned-constant.md), now **Accepted**, with Amendment B (the review outcomes); ADR 0041 decision 4 is overturned by it (`SUPERSESSIONS.md`). The plan's *8Q as closed*.
> **Verification [quoted from `e2eb3c3a`'s commit subject, relayed; the scribe ran nothing]:** **1026 e2e passed under enforcement, 0 violations, 0 reports;** rollback rehearsed, exactly one test edit. Reviews logic, security and clean-code ran with **no blocker** [relayed]. **Light visual check 2026-10-13 at 390×844, production build under the enforcing CSP (nonce, strict-dynamic, report-uri confirmed on /ro): PASS on 8 of 8 — /ro/d/<id>, a tap pick (sheet opens), review, contact (design and configurator), /ru/d/<id>, share view, /ro/zz. 0 CSP violations, 0 refused-to-execute, 0 page errors, no horizontal overflow** [coordinator, relayed]. **Not covered:** real WebGL hardware (SwiftShader only), keyboard, contact submit, Vercel host. Observations, unverified as defects: /ro/zz shows Next's default English 404 (not separately recorded; see backlog 207); the summary-card thumbnail is a striped placeholder on a fresh design (backlog 217); the ru top-bar title truncates to "Конфигур…" at 390 px (backlog 218). **Rows left on the test database for the owner:** design `IFnv3iaWujKsJnDG79toB` and its share link, from this visual run (ADR 0151; S0's earlier rows stay as recorded). **Not run by the scribe:** any gate, `pnpm check`, `pnpm ci:local`, a real phone, the TLS host check.
> **Shard budget, fixed [coordinator, relayed; the scribe did not run the gate]:** `gate:e2e-shard-budget` was red at `5c055950` (mobile shard 4 of 8 at 163 against 125, from QA's 26 new mobile tests). **The budget was moved to 9 mobile shards, in a commit after `cb50df57`, and the gate passes, largest shard 114 of 125.** The commit's own hash was not given to the scribe.
> **For the owner, decided 2026-10-13 [relayed]:** **Q46 = (c), a table in our own database** (the owner's reason: the host may not end up on Vercel, so the log is not a durable sink). **It is a future change, not built in 8Q** (8Q built (a), the server log): backlog 219. **Q48 = (a), no operator switch.** **Q47:** the owner agreed with the recommendation, **set `CLIENT_NETWORK_SOURCE=vercel`, or the equivalent for the real host, before any deployment carries the flip** (until then the shared bucket can be spent by anyone with `curl` and no body). **Q49 = (c), none in M8, checked at the M9 host** (answered later the same day; see the entry above). Earlier owner items below stand.
> **Deferred (backlog 207 to 216):** file-like addresses answer a `404` with no CSP (Low); `/ro/%` is a `500`; F5 matcher and body size; F6 a write per refused request (optional `Origin` pre-check; an M9 firewall rule); a cold-start `503` flake in five mint/contact specs; the limited-line memo per instance; `origin` may read `foreign` behind a TLS terminator; no `sideEffects` field on the domain package; the sweep spec's exemption is broader than the matcher; the lint rule misses a dynamic `import("zod")`. **The Zod jitless parse cost is unmeasured** (8T or M9 if wanted). **8T gate lines added:** a TLS host check (`upgrade-insecure-requests` breaks a LAN `next start`) and a real-phone check; **M9:** the bot shield (Q21, BotID or other) runs under the enforced policy on the chosen host.
> **What to do next:** (1) `pnpm ci:local` in full at HEAD, quoted, before any push; (2) wave 8T. **The entry below is the previous one, kept; where it says the next wave is 8Q, this entry supersedes it.**
>
> **Previous entry, kept — RESUME HERE — 2026-10-13, after wave 8M. Wave 8M (success 5A, failure 5B, the `/d/{id}/done` route, 5A's WhatsApp action) is DONE as built, reviewed and committed, local, not pushed. The next wave is 8Q (the CSP enforces), then 8T.** M8 is not done; M8's close includes the first test audit (ADR 0152 Amendment A).
> **8M**, commits `f31f6648` (plan) … `68cadbbe` on `m8-review-contact-success` [scribe read `.git/logs/HEAD`; the scribe has no shell and ran nothing]: S0 `5720fc80`, S1 `e4429e0b`, S2 `0ba5fbce`, S3 `a18870bb`, S4 `a1a63769`, S5 `c15d25ef`, S6 `f6613ade`, S7 `e076516d`, S8 `bd8a86ad`, QA `5fd0c9bc`, review fix-up `68cadbbe`. **What shipped:** an answerless send is its own class (`unanswered`) and the only thing the automatic retry follows, on the browser's `online` event, under the same id and body; frame 5B is a state of the contact page and keeps every typed value; the design form leaves for `/done` by one `router.replace` (Back lands on the review); a sent request is handed to `/done` in memory, one entry; `/done` shows the reference of the latest notified request at the stored revision (new read `findSentReference`, no migration, no grant) or a no-request or not-shown view; the WhatsApp action ends in one external `wa.me` anchor. Decisions and reasons: [ADR 0160](decisions/0160-a-sent-request-is-handed-to-its-done-page-in-memory-by-a-replaced-history-entry-an-answerless-send-is-retried-only-by-the-connection-returning-and-the-failure-screen-is-a-state-of-the-contact-page.md); the plan's *8M as closed*. Dated notes on ADR 0159, 0114 G, 0148, 0157, 0153.
> **Verification [all relayed, coordinator-ran; HEAD `68cadbbe`]:** the whole web Vitest suite 475 files, 9805 tests; typecheck, lint, format, `gate:boundary`, `gate:e2e-shard-budget` exit 0; the whole `CI=1` e2e **923 passed, 1 failed** (`qa-8d-review-scene.adversarial` :189, a pixel-change test, 32757 against at most 60; passed 3 of 3 alone; read as a load-dependent flake, backlog 195). QA's verdict was SEND BACK, then fixed (F1 the blank page after sent, F4 the router scan, mobile e2e shards 7 to 8). Reviews: logic minor concerns, no blocker; clean-code fixed in `68cadbbe`; security no exploitable issue; visual 390 x 844 ro and ru. **Not run:** `pnpm ci:local`, `pnpm check`, a CI runner, a real phone, the live persistence suite for `findSentReference` (the coordinator owes one run, alone, ADR 0155), e2e mutants.
> **Not proven (8T):** clipboard on iOS; a discarded-tab reload of `/done`; a real network drop and phone `online` timing (including an `online` event spent on an in-flight retry, logic F2); WhatsApp opening on a phone; desktop 1440 and 900; the camera view remembered after returning to the editor (criterion 17, dom only); keyboard and screen-reader announcements.
> **Deferred (backlog 195 to 206):** the flake; no index for the new read; the hand-over kept in tab memory; the `contact/` and `done/` import cycle; comments and long hooks; focus ring, no-request styling, the interim line, contrast; the WhatsApp action's *busy* leaf and *go on* label; logic notes. Test-database leftovers (two contact requests, six minted designs) are not removed (ADR 0151).
> **For the owner:** copy approvals (six groups of 8M copy, the WhatsApp message, the proposed `contact.leavingLine` ro *"Se deschide confirmarea…"* ru *"Открываем подтверждение…"*); **Q9** (three next-step texts); **Q3** (the shop's phone); **Q44** and **Q45** (both built on (a), neither ruled); the register mismatch; the not-sent wording; **F3** (`canWrite` after a `/done` reload); the locale pill's exemption (backlog 192); **backlog 146's caveat**: confirm no production data exists at merge. Q35 to Q40 as recorded.
> **What to do next:** (1) the coordinator's live persistence run for `findSentReference`, alone; `pnpm ci:local` in full at HEAD, quoted, before any push; (2) wave 8Q, then 8T. **The entry below is the previous one, kept.**
>
> **Previous entry, kept — FIRST, 2026-10-08, after the tests review: backlog 147 (`e2e-shard-budget`) is decided and fixed in `8aba717`, and the full local
> gate is green there [relayed]; nothing is pushed and no push has been asked for.** (Written before that as "the owner decides
> 147; until then no push is possible"; that is history.) **Superseded later the same day:** the ceiling (153), the dangling separator (148), the fixme (149) and
> [ADR 0152](decisions/0152-a-test-is-kept-only-if-it-can-fail-for-the-reason-its-title-names-and-is-deleted-only-on-evidence.md)
> decision 4 are all decided or closed (see the update at the top of this file); the owner will push. Still open: backlog 154 (the URL's
> wire form). The next test audit is at M8's close (or when the owner asks) and follows `skills/lemnaria-test-audit/SKILL.md`; a
> "cannot fail" finding keeps M8 open (ADR 0152 Amendment A). The entry below is unchanged and is the M8 state.
>
> **RESUME HERE — 2026-10-12, latest, after wave 8L. Wave 8L (the contact screens 4A, 4B, 4C and frame 2F's callback form) is DONE as built, reviewed and committed, local, not pushed; the push is still BLOCKED on Q42. The next wave is 8M (success 5A and failure 5B), then 8Q (the CSP enforces), then 8T.** M8 is not done.
> **8L**, commits `03091d01` … `9cc0c5a1` on `m8-review-contact-success` [scribe read `.git/logs/HEAD`; the scribe has no shell and ran nothing]; the list is in the plan's *8L as closed*. **What shipped:** one contact form per page with one hook; one request in flight with no abort and no timer; the same id and body on a retry, a new id only after `CONTACT_REQUEST_CONFLICT` or a changed covered field or revision; the review-again link fetches the page with prefetch off; `isContactSendable` hands the page a boolean only; the shared owned load refuses a segment that is not a design id's shape before any query (S7); the consent text is provisional (Q7); the form is `method="post"` because the callback form is server-rendered; the 429 sentence names its day (new leaf `limitedTomorrow`); the retry is off while a save waits. Decisions and reasons: [ADR 0159](decisions/0159-the-contact-form-sends-one-request-at-a-time-keeps-its-id-until-the-body-or-a-conflict-changes-it-draws-no-typed-value-outside-memory-and-leaves-the-review-by-a-link-that-fetches-the-page.md).
> **Verification [all relayed; HEAD `9cc0c5a1`, `src` unchanged since `7d6149b5`]:** typecheck, lint, format, `gate:boundary` exit 0 [coordinator-ran]; the whole web Vitest suite 454 files, 9356 tests passed [QA-ran]; `CI=1 pnpm test:e2e` 879 passed, exit 0, 11.1 minutes [QA-ran] (the coordinator's own run at `91bd8fd2`: 852 passed). **Not run:** `pnpm ci:local` at or after the 8L code; `pnpm check`; a CI runner; a real phone; e2e mutants.
> **Not proven:** real on-screen keyboard and real autofill (8T); a real 422 through the browser; a send in flight when the customer leaves (accepted; 8M); about four leftover test-database rows from the visual verifier, ids unknown, nobody removes them (ADR 0151); one unexplained desktop flake seen once (`u-gate-journeys.ts:374`, U7 S2), passed alone and on rerun.
> **Deferred (backlog 189 to 194):** a malformed percent-escape answers 500 not 400 (framework-wide, predates 8L, no leak); `usePriceBookVersion()`; clean-code items (a shared `HydrateStoredDesign` at a third door, the hook's `getState`, five contact files for the milestone audit / 8T); the locale switcher is 25 px high; the earlier items (183, 184, security F2 and F6).
> **For the owner:** **Q10** (the `limitedTomorrow` ro and ru wording; the leaf is drafted); **Q41** (recommended (a)); **Q42 (blocks the push; recommended: `ci:local` runs e2e under `CI=1`)**; **Q43** (recommended M8B); Q35 to Q40 as already recorded; **backlog 146's count of stored ids without the generator's shape must be 0 before the branch merges**.
> **Owner rulings, later 2026-10-12 [relayed; ADR 0159 Amendment A], superseding the "For the owner" line above:** **Q42 decided:** `ci:local` runs e2e under `CI=1` with a production build; a developer is changing `scripts/local-ci.sh` and `ci-and-local-gates.md` (not touched by the scribe); **once that is committed the push is no longer blocked by Q42.** **Q10 decided, owner-approved:** ro `limitedTomorrow` is *"Din păcate, ați încercat să generați o bucătărie de prea multe ori într-un timp scurt. Vă încurajăm să reveniți mâine, după ora {time}."* (it says "generate a kitchen" for a contact limit; the owner chose it; a developer is putting ro and ru into the messages). **Backlog 146 resolved by ruling:** nothing is in production, a non-production row of the wrong shape may be fixed by truncating the needed tables; **the owner must still confirm no production data exists at merge time.** **Q41 decided (a):** Back shows the older copy, locked; the way to the newest is the review-again link. **Q43 decided:** the customer link e-mail goes to M8B. Frame 5A stays in 8M. Q35 to Q40 as recorded.
> **What to do next:** (1) commit the `local-ci.sh` change (Q42), then run `pnpm ci:local` in full at HEAD and quote it before any push; (2) wave 8M, then 8Q, then 8T; **M8's close includes the first test audit** (ADR 0152 Amendment A). **The entry below is the previous one, kept.**
>
> **Previous entry, kept — RESUME HERE — 2026-10-12, after wave 8K2. Wave 8K2 (backlog 168) is DONE as built, reviewed and committed; the push is BLOCKED on an owner decision (Q42). The next wave is 8L (which also carries criterion 14).** M8 is not done: eighteen waves, 8L → 8M → 8Q → 8T remain.
> **8K2**, commits `5f0d93f6` … `7d282603` on `m8-review-contact-success`, **local, not pushed**, HEAD `7d282603` [scribe read `.git/logs/HEAD`; the scribe has no shell]. Every commit named `M8 wave 8K2` is listed here or in the entry below: S1 `5f0d93f6`, `0c24baa0`, `eb05123b`, `f1c94d64`; S2 `7b16568a`, `1087f45b`; S3 `9ce7cb63`, `fc6e916f`, item 6 `4d056454`; QA `8bd1064a`, `acdf1ef8`, `a175cc4b`; A1 `628e2a25`, A2 `f4e23405`, A3 `4e5a3b62`; review fixes `7d282603`; and `fb41df61` (mobile e2e in seven shards), `18caaea4` (agent models). **What shipped:** a design's editor never offers an edit on a copy older than the stored one and never shows as saved a design for which the tab holds a write: the probe's answer is taken whole in one store write (K2.2, with A2's kept selection); a load is handed the write the tab holds in all four states (waiting for the limit, backing off, sent, ready) with its outcome told to the generation that shows the design (K2.3, item 6, A1, A3); the review is left to ADR 0148 (K2.6). Decisions, limits and the unproven list: [ADR 0158](decisions/0158-a-design-loaded-again-is-never-offered-an-edit-on-a-copy-older-than-the-stored-one-and-never-shown-as-saved-while-the-tab-holds-a-write-and-the-review-is-left-to-adr-0148.md); the plan's *8K2 as closed*. Backlog 168 and 169 closed, 171's predicate closed; 182 to 188 new.
> **Verification, with who ran it:** [coordinator-ran, `18caaea4`] `pnpm ci:local`: format, lint, typecheck, domain 7746, persistence 2666 + 2 skipped, three-adapter 4284, web 8755, `e2e-shard-budget` (mobile in seven shards: 95/80/91/79/88/102/65 against 125), build, boundary, lockfile, sca PASS; **the e2e step FAILED 6 mobile specs (718 passed, 69 skipped), twice.** [coordinator-ran, `18caaea4`] the whole e2e under `CI=1`: **793 passed, 0 failed, 0 skipped, 10.1 minutes.** [coordinator-ran, after `7d282603`] the whole web unit suite 8755 passed, typecheck exit 0, prettier clean, the three 8K2 e2e files under `CI=1` 14 passed. Reviews [the agents' reports; the coordinator verified the diffs of the two fixes]: logic, no blocker (by reading; it ran no test); clean-code, no blocker; fixed in `7d282603`: a doubled `Date.now()` in `holdWriteForLimit`, a stale shard comment. QA's figures are in the entry below.
> **THE BLOCKER, plainly: the full `ci:local` was NOT re-run at `7d282603`, and NO `ci:local` run is green at or after the 8K2 code.** The cause [developer-ran: with `CI` unset 6 fail, with `reactStrictMode` off 12 pass, the trace shows two `GET`s 3 ms apart; the config lines read by the scribe, `apps/web/playwright.config.ts:92-94`]: with `CI` unset the Playwright config boots `next dev`, and `scripts/local-ci.sh` sets no `CI`; React's strict mode runs the write-access probe's effect twice, so the specs that count reads exactly (`design-return-requests`, `qa-8k2-design-return`) cannot hold on a dev server. Production reads once. **Owner question Q42, not decided here:** (1) `local-ci.sh` runs its e2e step with `CI=1` (**recommended by the coordinator**), or (2) the exact-count specs skip or relax on a dev server. Backlog 182; `best-practices/ci-and-local-gates.md` has a dated note.
> **Not run / not proven:** the frozen-tab trace (headless Chromium does not freeze); two writers; refusals; a real phone; `pnpm check`; anything on a CI runner; the full `ci:local` at `7d282603`; no test drives `HydrateAndReview` with a held write in each of the four states (8L, backlog 187). The domain and persistence suites were not re-run for the wave beyond `18caaea4`'s `ci:local`.
> **Deferred to the backlog, with the reviewers' wording:** (183) one discriminated union in place of `resumesAtMs` and the optional `heldAs`; (184) rename `WaitingWrite` to `HeldWrite`, which touches QA-owned tests; (185) the re-export `export { isGreaterRevision }` in `hydrate-and-review.tsx:65`, kept for `qa-8d-revision-order.adversarial.test.ts:7`, QA to repoint then delete; (186) a held write that has outlived its limit wait still shows its past time until the next `runSave`; (187) the review test above; (188) K2.4's report and the recorded limits L1, L5, L6. Test-database rows of QA's interrupted e2e start remain uncounted; nobody removes them (ADR 0151).
> **For the owner:** **Q42 (blocks the push)**, **Q41** (stays open; recommended (a), built on (a)); Q35 to Q40 unchanged.
> **What to do next:** (1) the owner answers Q42, then `pnpm ci:local` is run in full at HEAD and quoted before any push; (2) wave 8L, with criterion 14 (the plan's 8L section); then 8M, 8Q, 8T. **The note below is the previous one, kept; where it says 8K2 is in progress, this entry supersedes it.**
>
> **Previous note, kept — IN PROGRESS, 2026-10-12 — wave 8K2 (backlog 168: a design returned to by Back or Forward shows the stored one).** Wave 8K2 is under way on `m8-review-contact-success`, local, not pushed, HEAD `a175cc4b`, tree clean; written so the state is in git before a session ends. **It is not done, and M8 is not done.** **What it is:** backlog 168 (C2-1 with GL-R4.1), Full tier, after 8K and before 8L; web only. The rule as ruled again on 2026-10-12 (K2.1); the review is left to ADR 0148 (K2.6). **The plan:** `milestones/M8-review-contact-success.md`, the 8K2 section: *8K2, restated for dispatch*; *S2 item 2's stop, ruled*; *S1 to S3 as built; S3's three stops, ruled*; *item 6 as built; adjudication of QA; fix round A for dispatch*; *adjudication of QA's round 2; fix A3; what the reviews read* (all 2026-10-12). Plan commits `1c69ec26`, `516207e3`, `768ed09d`, `3213a68f`, `4319bbe0`.
> **Built and committed, local, not pushed** [coordinator ran `git log`]: S1 `5f0d93f6`, `0c24baa0`, `eb05123b`, `f1c94d64`; S2 `7b16568a`, `1087f45b`; S3 `9ce7cb63`, `fc6e916f`, item 6 `4d056454`; QA's pass `8bd1064a`; fix round A1 `628e2a25`, A2 `f4e23405`; QA round 2 `acdf1ef8`; A3 `4e5a3b62`; QA round 3 `a175cc4b`.
> **Evidence, with who ran it:** [coordinator-run, at the first freeze `4d056454`, before the fix rounds] web typecheck, lint, root `format:check`, `gate:boundary` exit 0; the whole web suite 1 failed, 8647 passed (the one red was the QA-owned `qa-u7s0` control, since repaired by QA); **`pnpm gate:e2e-shard-budget` exit 1: mobile shard 4 of 6 listed 133 tests against a budget of 125, "mobile needs 7 shards"**. [coordinator-read] `git diff 44f84cf3` of `qa-8g-leave-while-waiting.adversarial.e2e.spec.ts` showed only K2.8's deletions, and no file under `app/api`, `lib/server`, `packages/`, `proxy.ts` or `messages/` was changed (both checked at `4d056454`; not re-checked after the fix rounds). **The coordinator has run no gate at or after `628e2a25`.** [QA-run, round 3, `a175cc4b`] the whole web unit suite 0 failed, 8,755 passed; one whole e2e run, `CI=1`, eight workers, alone: 793 passed, exit 0, 10.2 minutes; expected-fail marks exactly three (`seeded-design.qa` :35; `qa-8d-review-arrival.adversarial` :500, :524), so backlog 168's two tests now pass unmarked; mobile 600 tests, desktop 193; teardown: 558 designs minted, 71 share writes, 396 saves, 18 contact requests, 8 new. [QA-run, rounds 1 to 3] properties P1 to P5 over 600 random runs and, whole, 2,376 cases across 9 states; 13 of 13 named mutants killed in round 2 and the A3 mutant in round 3; L1 (the older copy on screen after Back) 49 to 64 ms; the pre-fix defect confirmed by a run at `1087f45b`'s behaviour (an edit behind a write in flight written over, 0 conflicts); the fourth held state reached by navigation in 5.2 to 6.8 s under Playwright, not by hand. The sweeps were cut to about 26 s and 30 s in the suite (the second measured 29.7 to 29.8 s against a provisional 30 s); **three mutants (*failure not remembered*, *ready write not handed over*, *outcome to the sending generation*) were last checked one trim before the committed sweep sizes**. [developer-run] counts on the built server at HEAD before S1 and unchanged after: a hard load 1 `GET /api/designs/{id}` and no `PUT`; the editor reached from Step 1 1 `GET` and one `PUT`; a return from a second design 1; a return from Step 1 with no second design 0.
> **Not run / not proven:** the reviews (none yet); the frozen-tab trace (headless Chromium does not freeze; P5 stands in its place); two writers; refusals; the review inside the sweep; the domain and persistence suites (not owed while no file under `packages/` changes, and that was last checked at `4d056454`); `pnpm check`, `pnpm ci:local`, anything on a CI runner.
> **Remaining, in order:** (1) the mobile e2e shard count raised so `gate:e2e-shard-budget` is green (`ci.yml`, the gate's constant and its test, as `c62feb1` did; whether seven balances is not checked); (2) the coordinator's gates at HEAD, with the two diff checks again; (3) the logic and clean-code reviews, reading lists in the plan's last 8K2 sub-section, the clean-code reader's named question being the hand-over's two-field shape and the `WaitingWrite` naming; (4) the scribe's close-out as the plan's point 13 lists it (the next ADR number is 0158; `milestones/README.md:68` still says fifteen waves).
> **Incident, plainly:** on 2026-10-12 QA's first e2e command started the whole mobile suite by mistake and was interrupted at 281 passed; the global teardown ran; rows of 8 interrupted tests may remain in the **test** database; nobody has removed or counted them. No other database was touched.
> **For the owner, none blocking the build:** **new Q41** [the plan's wording, point 12, verbatim]: *When a customer makes a second kitchen and then goes back to the first with the phone's Back button, the screen first shows the first kitchen as the browser remembered it, which can be a few changes old. Nothing can be changed on it. When our server answers, the screen changes to the saved kitchen and editing opens. How long that takes is measured in this wave; it is one request. Do you want* **(a)** *that as it is: the older kitchen, locked, then the saved one;* **(b)** *the loading line in place of the kitchen until the server has answered, on such a return only: nothing old is ever seen, and the return is a little slower;* **(c)** *the same on every opening of a kitchen: every opening then waits for that answer before it shows anything.* **Recommended: (a), and built on (a).** Q35 to Q40 unchanged. The test-database rows above.
> **Next after 8K2's close:** 8L (which now also carries criterion 14). **The 8K entry below stays, as the previous note; where it says the next wave is the one for backlog 168 and not started, this note supersedes it.**
>
> **Previous note, kept — RESUME HERE — 2026-10-12, after wave 8K. Wave 8K (`POST /api/contact-submissions`) is DONE; the next wave is the one for backlog 168 (Full tier, before 8L), then 8L.** M8 is not done.
> **8K**, commits `16681974` … `8782ad17` on `m8-review-contact-success`, **local, not pushed**, HEAD `8782ad17`, tree clean [coordinator ran `git log`]. **What shipped:** the contact route: every request judged first by network; the digest over fourteen fields with the price book's version last; the lookup (*absent*, *stored*, *conflict*) and the tries' bucket for a stored request; a design proved sendable and the notice proved buildable before a new request's four buckets are counted; one code for every limit refusal and one for every *unavailable*; success only with a stored row and an accepted notice; two regions of failure around the held reference; closed lists for causes and lines; the contact's ports and the server's price-book root under `lib/server` (ADR 0062 seam 1: two roots, an interim with its trigger); one exported predicate of a reference's shape; the e2e harness (two test-only functions, the fake mail's flag, twins, one spec). Decisions, limits with triggers and the unproven list: [ADR 0157](decisions/0157-the-contact-route-judges-every-request-first-stores-once-answers-one-code-per-kind-and-refuses-a-retry-across-a-change-of-book.md); the plan's *8K as closed*. Backlog 175 to 181.
> **Verification, with who ran it:** [coordinator-run, 2026-10-12, with `8782ad17`'s change in the tree, before its commit] web typecheck, lint exit 0; the whole web suite exit 0, 419 files, 8597 passed; root `pnpm format:check` and `pnpm gate:boundary` exit 0. [coordinator-run, 2026-10-12, at `8782ad17`, alone, `CI=1`, tree clean before and after] one whole e2e run: exit 0, **778 passed**, 9.5 minutes; the five tests the log marks failed are all marked expected to fail or deliberate (`seeded-design.qa` :35; `qa-8d-review-arrival.adversarial` :500, :524; `qa-8g-leave-while-waiting.adversarial` :471, :498, backlog 168); teardown: 531 designs minted, 71 share writes, 338 saves, 18 contact requests of any kind, 8 new in the hour, 8 new in the UTC day. [coordinator-run, 2026-10-12, at `8782ad17` with only the uncommitted `docs/` changes in the tree, alone] the whole persistence suite: exit 0, 91 files, 2666 passed, 2 skipped. Earlier: [coordinator-run, `70fb82c4`] persistence 90 files, 2644 passed, 2 skipped; [coordinator-run, `be64e3f3`] domain 303 files, 7745; [QA-run, `45095836`] adversarial pass green, 58 mutants. Reviews: round 1 at `45095836` [relayed] security APPROVE, logic APPROVE WITH NOTES, clean-code 7 must-fix, all taken; **round 2, diff re-checks at `8782ad17`, read-only, no reviewer ran a suite [reviewer-read, relayed]:** clean-code APPROVE, security APPROVE (no new finding), logic APPROVE WITH NOTES. Nothing met the closing rule; the wave closes on these.
> **Not run / not proven:** `pnpm check`, `pnpm ci:local`, anything on a CI runner or a deployment, e2e in dev mode, any real mail, anything as the role `app_designs`. **The domain suite was not re-run after `be64e3f3`.** (The persistence suite was re-run, see Verification; QA's own run of the persistence file `2b8955cc` changed: not relayed.)
> **Owner actions outstanding (every earlier entry's still stand):** **Q39** (three provisional figures: every contact request by network 30 an hour; tries of one stored request 10 an hour; the least time a form was open 2 seconds) and **Q40** (a stored, un-notified request retried after the design or prices changed: **(a)** a narrow read-back grant, **(b)** the retry refused; recommended and **built on (b)**; **(b) is exact within one deployment, (a) always**). Q35 to Q38 unchanged. None blocks the build. **Named interim:** with no network source the world shares three new requests an hour. **No real mail has been sent**; the one real send is the owner's.
> **Next:** the wave for backlog 168 (Full tier, before 8L), then 8L (which now carries four new criteria, 10 to 13). **The note below is the previous one, kept; where it says 8K is in progress, this entry supersedes it.**
>
> **Previous note, kept — IN PROGRESS, 2026-10-10 — wave 8K (`POST /api/contact-submissions`).** Wave 8K is under way on `m8-review-contact-success`, local, not pushed; written so the state is in git before a session ends. **The plan:** `milestones/M8-review-contact-success.md`, the 8K section: *8K, restated for dispatch — 2026-10-10*; *S0's security read, ruled; S1 and S2 for dispatch*; *S1 and S2 as built; S3 for dispatch, S4 and S5 as they stand*; *S3's security read, ruled; S4 as sent, S5 amended*; *S5: the route composed what two invariants reserve, ruled*; *adjudication of QA*; *the three reviews* (the fix rounds and the closing rule). Plan commits `9ee302e8`, `e6abe6c8`, `8479ce1d`, `0672d26c`, `0c05af5b`, `5671f3d6`, `e4a6a8ce`.
> **Built and committed** [coordinator ran `git log`]: S1 `16681974`, `0b3f6f32`, `8a8af6df`, `1664aac4`; S2 `866c08aa`, `a57e11fa`, `be64e3f3`; S3 `e862b44b`, `a6291d52`, `2b287c07`, `1c78f0dd`; S4 `bff553e1`, `70fb82c4`; S5 `62209a20` … `f435e70d`; QA's adversarial pass `45095836` (green; 58 mutants); fix rounds A1 `9fc941e6`, A2 `a2f0a95d`, B `ddba03c4`, C `eaa52955`, D `54d0edce`, `d7ca0c27`.
> **Evidence, with who ran it:** [coordinator-run, `d7ca0c27`] the whole web suite 419 files, 8597 passed; typecheck, lint, `format:check`, `gate:boundary` exit 0. [coordinator-run, `70fb82c4`] the whole persistence suite 90 files, 2644 passed, 2 skipped. [coordinator-run, `be64e3f3`] the whole domain suite 303 files, 7745. [QA-run, `45095836`] the whole e2e run, `CI=1`: 778 passed, 0 failed (mints 531 of 1,600, two under a third; contact 18 / 8 / 8 against twins of 100). Reviews: security APPROVE, logic APPROVE WITH NOTES, clean-code 7 must-fix, **all taken in rounds A to D**.
> **Remaining, in order:** (1) QA's own items after the fix rounds (KC-R1.3, KC-R1.4, its titles; its import of `expectStoredOnce` moved to `countAndNoteStored`, then the developer removes the alias in `tests/e2e/support/contact-run.ts`; the `qa-8g-save-limit` "not to contain '300'" flake), its files and one whole e2e run with all counts: **dispatched, in flight**; (2) diff re-checks: clean-code on B, C, D and QA's; security on A, B and C's item 1; logic on A and C's items 1 to 3; (3) the scribe's close-out: ADR 0157 for 8K, a note on ADR 0062 seam 1 (two price-book roots, an interim with its trigger) and a pointer at ADR 0148 d3, a note on ADR 0153 (one predicate of a reference's shape is exported), backlog entries (calls at once under one id each counted as new, with its trigger; the shared price-book root; KC-R1.19 and the seventeen restated pairs for the milestone-close audit; `prepareSubmission`'s three arguments; the recorded notes K-S2.1 to 2.3, KL-R1.1, 1.5, 1.6), 8L's four new criteria, STATUS.
> **The owner's questions, none blocking the build:** Q35, Q36, Q37, Q38 (as in the 8G entry below) and **new Q39** (three provisional figures: every contact request by network 30 an hour; tries of one stored request 10 an hour; the least time a form was open 2 seconds) and **new Q40** (a stored, un-notified request retried after the design or prices changed: **(a)** a narrow read-back grant, **(b)** the retry refused; **recommended (b), and built on (b)**; (b) is exact within one deployment, (a) always). **Named interim:** with no network source the world shares three new requests an hour. **No real mail has been sent**; the one real send is the owner's.
> **Next after 8K's close:** the wave for backlog 168 (before 8L), then 8L. **The 8G entry below stays, as the previous note.**
>
> **Previous note, kept — RESUME HERE — 2026-10-10, latest of all, after wave 8G. Wave 8G ("the limiter on saves, shares and reads; pruning") is DONE; the next wave by the plan's order is 8K (it waits on 8F, 8H, 8I and 8J, all done), and 8L waits on 8K. A wave of its own for backlog 168 (C2-1, below) is owed before 8T's gate.** No wave is blocked by the owner; his questions block 8T's gate and the deploying of the save's limit.
> **8G**, commits `0ba7fb1` … `18a9f319` on `m8-review-contact-success` (115 commits ahead of origin), **local, not pushed** [coordinator ran `git log`]. **What shipped:** subjects made only by two constructors (four kinds, the write credential's hash for a save, never a design's id); windows as data; a sequence of judgements; writes fail closed and reads fail open (under no network source a read is not counted); **pages counted and refused in the request interceptor** (a `429` page with one drafted sentence and one plain link; the escaped-locale rule; the matcher's two families); share writes and the API's two reads limited; **the prune** (`GET /api/cron/prune-rate-limits`, **one cron entry `30 3 * * *` added to `vercel.json`**, stepped cutoffs, one line of totals a day); **the save asks first in two steps** and the client holds **one waiting write** (the clamp; a new editor sentence; `isSavePaused`); one test-runner guard; the twins at 500, 1,200 and 1,600. **All figures are provisional.** Decisions, limits with triggers and the unproven list: [ADR 0156](decisions/0156-saves-shares-and-reads-are-limited-by-subjects-made-only-by-two-constructors-writes-fail-closed-reads-fail-open-pages-are-counted-in-the-interceptor-and-the-saves-wait-is-one-write-the-client-holds.md); the plan's *8G as closed*.
> **Verification, with who ran it:** [coordinator-run, `18a9f319`] the whole web suite 399 files, 7958 passed, exit 0; typecheck, lint, `format:check`, `gate:boundary` exit 0. [coordinator-run, `72532e59`] the whole persistence suite 84 files, 2559 passed, 2 skipped. [QA-run, `a72c3a82`] one whole e2e run, `CI=1`, eight workers: **764 passed, 2 failed**, the two tests of C2-1, **since marked expected to fail (`18a9f319`; the spec alone 10 passed; the whole e2e run was not repeated after the mark)**; mints 528 of 1,600, saves 337 of 1,200, share writes 71 of 500. The two-tab race 0 of 100 at eight workers [QA-run, `b078e663`]: **0 of 100 is not a fix**; Q35 is open. [developer-run] a save's median 61.2 ms before, 158.2 ms after. [reviewers] security, logic and clean-code APPROVE; visual YES. **Not run / not proven:** `pnpm check`, `pnpm ci:local`, anything on a CI runner, e2e in dev mode in full; unproven until a deployment: anything as the role `app_designs`, the host's header, the host's interceptor runtime, the cron, the Chișinău zone on the deployed runtime (ADR 0156's list).
> **Incidents, plainly:** (1) ADR 0114 Amendment B's three share-view headers were **not sent for a share view reached by a percent-escaped locale** from 7E3c (2026-09-23) until `d8b285c6`; no link written that way is known; a dated note is on ADR 0114. (2) **C2-1, an older defect, is not fixed (backlog 168):** a design returned to by Back from a second design is shown from the page's kept copy, without its last stored edit and as saved; the next edit is a conflict, which the screen says, and *overwrite* drops the earlier edit. A wave of its own, Full tier, before 8T's gate; QA's two tests are marked expected to fail under that number.
> **Owner actions outstanding (every earlier entry's still stand):** **Q35**, the two-tab race (backlog 89; the FIRST note below); **Q36**, how often a network may create or revoke a share link (provisional 60 an hour); **Q37**, the save limits against the measured pace (options a to d, the architect recommends (c); **now also: a pause can last up to the window, a reload or a closed tab loses the waiting write, and the second round trip goes if (d)**); **Q38, the silent pause** [the plan's wording, verbatim]: *While saving is paused or failing, the editor says so only when a cabinet is selected. With nothing selected the screen looks as usual, and closing or reloading the tab loses the edits not yet stored. Do you want* **(a)** *a sign that is always on the screen while a write waits, its place yours to say;* **(b)** *the browser's own "leave this page?" question while one waits, which does little on a phone;* **(c)** *both;* **(d)** *neither, with Q37 answered (c), where a pause is rare and ten minutes at most.* **Recommended: (a), with Q37 (c).** Also: the refused page's look (bare; its link is 18 px tall, the browser's default blue, and a retry while still refused shows nothing); the **two drafted sentences to word** (the paused-saving sentence in `ro` and `ru`, the `ru` draft using the informal address, and the refused page's sentence); `DIGEST_SECRET` per environment before deploying; `CLIENT_NETWORK_SOURCE=vercel` on the deployment(s) on that platform only (until then preview and the hand checks share the save figure); `0007` and `0008` and their grants; **told, not asked: the cron entry** (it uses `CRON_SECRET`, which exists; no new secret). **For 8T's gate: the save's limit is not deployed before Q37 and Q38 are answered.**
> **Next:** **8K**, then 8L; and the wave for backlog 168 before 8T's gate. New backlog 168 to 174. **The notes below are the previous ones, kept; where they say 8G is in progress, this entry supersedes them.**
>
> **Previous note, kept — IN PROGRESS, 2026-10-10 — wave 8G (the limiter on saves, shares and reads; pruning).** Wave 8G is under way on `m8-review-contact-success`, local, not pushed. **The plan:** `milestones/M8-review-contact-success.md`, the 8G section: *8G, restated for dispatch — 2026-10-09*; *S0's security read and measurement, ruled; S1 for dispatch, 2026-10-10*; *S1's security read, ruled; S4a, S4b, S3a and S3b for dispatch*; *S3b's report, ruled; S3b for dispatch*; and *S3b's proof and the interceptor, ruled; S3b's remaining items for dispatch* (all 2026-10-10). Plan commits `0ba7fb1`, `e7d0722`, `a7dd62c`, `ad0a583`, `17c8b7b`. HEAD `5dcea586`.
> **Done and committed, local, not pushed** [coordinator ran `git log`]: **S0** (no code): the security reader said no to one rule and it was changed: the save's second bucket is keyed on the write credential's hash, never a design's id (G-S0.1); QA measured a real session [QA-run, relayed]: the editor sends at most 53 to 54 saves a minute, an ordinary brisk session about 7 a minute. `5c750a6` S1; `c32f14c` S1b; `e006a56` S4a (`packages/persistence`: the store's read for a window's totals; no migration); `d019d1b` S4b (the prune's route and work; **one cron entry added to `apps/web/vercel.json`, `30 3 * * *`**); `eaef763` S3a (share writes limited and failing closed; the API's two reads limited and failing open, not counted at all under no network source); `13da905`, `7a51b229`, `13c5295e` S3b (pages counted and refused in the request interceptor alone, reached by a dynamic import that fails open; a refused page is a `429` with one drafted sentence, leaf `designLoadError.tooManyRequests`; **the e2e twins are now three times a whole run: share writes 500, saves by block 1,200, the mint 1,600, which changes 8F's 1,100**; the e2e notice's sentence changed); `5dcea586` QA's first pass.
> **Evidence:** [coordinator-run, at `13c5295e`] the whole web suite exit 0, 376 files, 7527 passed; web typecheck, lint, root `format:check`, `gate:boundary` 0. [coordinator-run, at `d019d1b`, alone] the whole persistence suite 81 files, 2517 passed, 2 skipped. [QA-run, first pass, green at `13c5295e`] 62 mutants, one survivor closed by a new test; the interceptor holds a counted page under a named source and nothing else (a sweep of 45 paths); the whole e2e suite under `CI=1`: 689 passed, 0 failed, 510 designs and 71 share writes; the two-tab race 0 of 100 rounds; the whole web suite with its tests 380 files, 7579 passed. [developer-run] a counted page's median on the built server about 52 to 57 ms against about 5 ms with no source.
> **NOT built yet: the save limit.** **S2a** (the save asks first, in two steps: the network block, then the write credential's hash) and **S2b** (the client's wait and one retry; a new editor sentence) come last and use provisional figures until Q37 is answered.
> **What is left, in order:** (1) the first review round, logic, clean-code and security on `5dcea586`, and a visual check of the refused page at 390 x 844 in `ro` and `ru`: **dispatched as this is written**; (2) the architect rules on their findings and on QA's observations, fix rounds, QA on its own files, diff re-checks; (3) S2a, then S2b; (4) the second QA and review pass and a visual check of the paused-saving sentence; (5) the scribe closes the wave with an ADR (0156 is the next free number; to be checked then).
> **New, for the owner (none blocks building):** the refused page's sentence and look are drafts for his hand check; the cron entry is told, not asked. **Unproven until a deployment:** the host's own interceptor runtime, the cron itself, and anything as the role `app_designs` (the grant for the totals read).
> **The owner's open questions, each to be answered before 8T's gate; none blocks building.** **Q37, the save limits against the measured pace** [the plan's wording]: *saving is limited to 600 an hour for a network and 300 an hour for one browser's design (ADR 0019; your answer of 2026-10-07). Measured: someone editing at an ordinary brisk pace saves about 7 times a minute and reaches 300 in about 42 minutes; someone dragging and tapping without pause saves 54 times a minute and reaches it in under 6. Saving then stops until the hour turns, up to 54 minutes, with the work on the screen and not stored.* **(a)** keep both figures; **(b)** 3,600 an hour for a browser's design and 10,800 for a network; **(c)** the same rate in ten-minute windows, 600 for a browser's design and 1,800 for a network (no honest editor is ever stopped; a stop lasts ten minutes at most); **(d)** limit saves by network alone. **The architect recommends (c)**; built meanwhile as named provisional constants at ADR 0019's values (600 and 300 an hour), so his answer changes constants and not code. **Q36:** how often may one network create or revoke a share link: no record gives a figure; recommended 60 an hour, built as a provisional constant. **Q35**, the two-tab race, is unchanged (the FIRST note and the 8F entry below).
> **Also for the owner:** S4b will **add one scheduled job** (a cron entry) that deletes expired counter rows in production from the next deploy on: add-only, and he is told here. And **under no network source the world shares the save figure** (a named interim), which preview and his hand checks will meet unless `CLIENT_NETWORK_SOURCE` is set there.
> **Not run for 8G:** `pnpm check`, `pnpm ci:local`, anything on a CI runner; e2e in dev mode in full.
> **Agents:** one developer, one QA, three reviewers, the architect and the scribe carry this wave; nothing is in flight in the code tree as this is written except what the next dispatch starts. The 8F entry below stands.
>
> **FIRST, 2026-10-09, after the triage of backlog 125 [QA-run by `m8-e2e-triage` at `af55c16`, relayed]: the three red `CI=1` specs are triaged and the entry is closed.** **One PRODUCT DEFECT is measured** (backlog 89): two tabs minting within one request's latency can leave the browser holding a visitor value that owns nothing, locking the customer out of every design of that browser, earlier ones included (12 of 100 rounds under eight workers, 1 of 10 in a whole `CI=1` run; not established on a CI runner, which runs one worker). It **waits for the owner's decision** between two proposed fixes, both of which touch plan decision D2. **One test fault** is to fix (backlog 161, the top-bar Control/Meta click). The lock spec's own failure was not reproduced. **Nothing else failed in a whole `CI=1` run of 677 tests** (676 passed, 1 failed: the same two-tab race). Whether the defect holds 8F is put to the owner; **8F's planning proceeds meanwhile**, on his standing instruction of 2026-10-09 (*"if any blockers just skip that part and do next one till I will come and will decide"*, relayed). **Added to the owner's open items:** the decision on backlog 89. The entry below is unchanged; where it says the triage of backlog 125 is the next step, this note supersedes it.
> **Updated 2026-10-09, after wave 8F:** the test fault (backlog 161) is fixed in `c5432da`. The defect is now **Q35, recorded and not decided, the owner's**, with three options: **(a)** every save takes the lock shared and the mint alone (closes it in every browser that has the lock; each save waits on a lock); **(b)** the lock is held across the first save (closes the create path only); **(c), the architect's recommendation** [inf, unmeasured] and the security reader's choice: a save never sets the visitor cookie, only a mint does (closes it on the server for every browser; the cookie's thirty days then run from the last design created unless the lifetime is lengthened, browsers capping one near 400 days [recalled]). (a) and (b) amend ADR 0114 H6; (c) amends its decision 1 and H3. **Two measurements, one sample each [QA-run]: 12 of 100 rounds red under eight workers before the limiter, 0 of 100 with it. 0 of 100 is not a fix.** Until it is decided the two-tab spec stays in the suite, unskipped, and 8T's gate cannot be ticked unless the owner accepts the residual. [ADR 0155](decisions/0155-the-mint-asks-a-keyed-per-day-per-network-limiter-first-and-refuses-what-it-cannot-judge-the-owner-names-the-network-source-and-a-destructive-mutant-never-touches-a-database.md), *Q35*.
>
> **RESUME HERE — 2026-10-09, latest of all, after wave 8F. Wave 8F ("the limiter and the mint") is DONE; 8G and 8K are both dispatchable by the plan's wave table (8G waits on 8F; 8K on 8F, 8H, 8I and 8J, all done), and 8L waits on 8K. The plan lists 8G before 8K. Nothing of the owner's blocks building either, as far as 8F's section shows (the owner's items below block merging and deploying); 8K's own section was not re-read for this entry.**
> **8F**, commits `ad0996d` … `63e1428` on `m8-review-contact-success` (before it `c5432da`, the two e2e test faults), **local, not pushed** [coordinator ran `git log`]. **What shipped:** the keyed digest and its secret's reader, the client's network source (owner-named), the limit policy (20 a Chișinău day per block) and the evaluator (allow, refuse with a wait, or unavailable with one of seven causes, a three-second deadline, fails closed), the mint asking the limiter before anything is minted, the `429` and `503` answers, Step 1's `limited` state with a draft leaf, the e2e policy and its harness, and a test-only counter delete. Decisions, limits with triggers and what is unproven: [ADR 0155](decisions/0155-the-mint-asks-a-keyed-per-day-per-network-limiter-first-and-refuses-what-it-cannot-judge-the-owner-names-the-network-source-and-a-destructive-mutant-never-touches-a-database.md). Evidence and the unproven list: the plan's *8F as closed*.
> **Verification, with who ran it:** [coordinator-run, `63e1428`] the whole web suite exit 0, 364 files, 7125 passed; web typecheck 0, lint 0; root `format:check` 0; `gate:boundary` 0. [coordinator-run, `9edf176`, alone] the whole persistence suite exit 0, 80 files, 2478 passed, 2 skipped. [QA-run] pass 2 green; the whole e2e suite under `CI=1`, eight workers: 683 passed, 1 failed (the 8D pixel test, backlog 162, passed alone). [reviewers] logic and security approve at `5a2d818`; clean-code approves at `5a2d818` with two test-title fixes in `63e1428`, **not re-read by a reviewer**. [visual verifier] the limit state fits at 390 x 844 in `ro` and `ru`. **Not run / not proven:** `pnpm check`, `pnpm ci:local`, anything on a CI runner or a deployment; the source on a deployment; the Chișinău zone on the deployed runtime.
> **Incident, plainly:** on 2026-10-09 a developer ran a mutant of the test-only counter delete, with its `where` removed, against the live **test** database: every row of `rate_limit_counters` there was deleted, more than once; the guard held and the application database was never connected to; how many rows and whose is not known; nothing to restore. A standing rule now stops it (ADR 0151's note; `best-practices/engineering-conventions.md`).
> **Owner actions outstanding (all of the 8J and 8I entries below still stand):** (1) **Q35**, the two-tab race (backlog 89): a, b or c; (2) `DIGEST_SECRET` per environment **before this branch is merged or deployed** (until then that environment creates no design; the runbook `runbooks/replacing-the-digest-secret.md`); (3) `CLIENT_NETWORK_SOURCE=vercel` on the deployment(s) on that platform only (until then one shared bucket of 20 a day for the whole world); (4) `0007` and its grant; (5) whether twenty a day counts attempts or designs made (FL-R1.3); (6) the limit notice's look and the draft sentence's wording, `ro` and `ru`; (7) the closing rule; (8) the incident above. New backlog 162 to 167; 161 closed.
> **Next:** **8G**, then **8K** (the plan's order; both are open now). **The entry below is the previous one, kept; where it says the triage of backlog 125 is the next step or that 8F is not dispatchable, this entry supersedes it.**
>
> **Previous entry, kept — RESUME HERE — 2026-10-09, after wave 8J. Wave 8J ("mail, and the shop's notification") is DONE. No wave is dispatchable now: the next step is to triage the three red `CI=1` specs (backlog 125), which unblocks 8F; 8G follows 8F, 8K waits on 8F (8H, 8I and 8J are done), and 8L waits on 8K [the plan's wave table]. 8F also needs `DIGEST_SECRET` set in every environment before it merges.**
> **8J**, commits `8eaba35` … `45e2c39` on `m8-review-contact-success`, **local, not pushed** [coordinator ran `git log`]. **What shipped, all under `apps/web/src/lib/server/mail/`:** the provider-neutral mail port with seven failure kinds, the configuration reader, a fake, the selection (the fake only when `LEMNARIA_E2E_FAKE_MAIL` is exactly `1` and no mail variable is present), the Resend adapter over `fetch` (no dependency), the factory and the shop's notice; the 17 `leadNotice` leaves in `ro.json`, `ru.json` and `content.ts`; `.env.example` names the three mail variables and the flag. **Nothing calls the module yet (no route, no store wiring) and no mail has been sent by anything.** Decisions, limits with triggers and what is unproven: [ADR 0154](decisions/0154-mail-leaves-through-one-provider-neutral-port-and-one-resend-adapter-that-sends-once-and-answers-with-one-of-seven-kinds-and-the-shops-notice-is-the-stored-review-printed-never-priced-again.md); ADR 0148 Amendment C (two named callers of `describeReview`). Evidence and the unproven list: the plan's *8J as closed*.
> **Verification, with who ran it:** [coordinator-run, `45e2c39`] the whole web suite exit 0, 347 files, 6589 passed; web typecheck 0, lint 0; root `pnpm format:check` 0; `pnpm gate:boundary` 0. [QA-run, five passes] last pass green; criterion 7 over 357 kitchens, the notice equal to `describeReview` over the stored snapshot in all. [reviewers] logic and security approve at `ab5d77a`, no open security finding; clean-code: changes required at `08ead7b`, four of five closed at `ab5d77a`, the fifth fixed by QA in `45e2c39`, **and clean-code approves at `45e2c39`** (it read the diff `ab5d77a..45e2c39` in full; no new finding; it ran no suite); all three reviewers approve. **`bb26f6c`'s two changes were re-read by QA and the clean-code reader, not by logic or security.** **Not run / not proven:** `pnpm check`, `pnpm ci:local`, e2e, anything on a CI runner; **anything against the live provider** (the request as built, where an error's name sits, the `403` without a `User-Agent`, the runtime's `fetch` under a manual redirect, a replay under one key, delivery).
> **Owner actions outstanding (all of the 8I entry below still stands):** (1) the three mail variables on a deployment, with the key created with sending access only; (2) a verified sender domain (DNS records) and a bare sender address; (3) the shop's inbox; (4) then the one real send, quoted in a later close-out; (5) Q34, the language of the shop's notice (`ro` is built, owner-owed); (6) the notice's wording is a draft (the Russian is unsigned); (7) the closing rule for 8J is open to the owner; (8) the shop's phone number, still owed for 8M. New backlog 158 to 160; backlog 145 has a second named sighting.
> **Next:** the triage of backlog 125, then **8F**. **The entry below is the previous one, kept; where it says 8J is dispatchable, this entry supersedes it.**
>
> **Previous entry, kept — RESUME HERE — 2026-10-09, after wave 8I. Wave 8I ("the contact submissions store") is DONE; the next dispatchable wave is 8J (restated for dispatch on 2026-10-09 in the plan: three slices). 8F waits on the triage of the three red `CI=1` specs (backlog 125), unchanged, and its dispatch reads 8E's "What later waves inherit", ADR 0149 and its amendment, and "The digest secret" under 8I.**
> **8I**, commits `049ed39` … `1bbd08e` on `m8-review-contact-success`, **local, not pushed** [coordinator ran `git log`]. **What shipped:** migration `0008` (`contact_submissions`, 18 columns, 8 named constraints), a port with three operations (lookup, record, mark notified), a Neon store, a fake, one shared check that refuses in code what the table would refuse, and the reference's generator (not exported); `sha256-digest.ts` gained one condition. Nothing under `apps/` uses any of it yet. Decisions, limits with triggers and what is unproven: [ADR 0153](decisions/0153-a-contact-request-is-stored-once-apart-from-designs-the-application-role-reads-none-of-its-personal-columns-and-code-refuses-before-the-server-what-the-table-would-refuse.md). **The grant is narrower than the owner's Q14 (i) answer:** `UPDATE` on `notified_at` alone, the architect's ruling inside his answer and open to him; widening it is gated on a probe (the security reader's S-R1.1, an inference, unmeasured). Evidence and the unproven list: the plan's *8I as closed*.
> **Verification, with who ran it:** [coordinator-run, `1bbd08e`, alone] the whole persistence suite exit 0, 78 files, 2450 passed, 2 skipped; persistence typecheck 0, lint 0; root `pnpm format:check` 0; `pnpm gate:boundary` 0. The 2 skips are the grant tests for `rate_limit_counters` and `contact_submissions`: neither table exists on the database `DATABASE_URL` reaches (preview, role `app_designs`) [developer-run printed line, relayed]. [developer-run, S0, 2026-10-08, `lemn-conf-v2-staging`, PostgreSQL 18.6, rolled back] the idempotent insert works under the column grants; `42501` for every read of a personal column, `DELETE`, `TRUNCATE`. [QA-run, six passes] the four live race proofs green in every pass they ran; criterion 7 against four real captured refusals; mutants none surviving un-equivalent. [reviewers] logic and clean-code approve at `7790748`; security approve at `1bbd08e`, no open security finding. **Not run / not proven:** `pnpm check`, `pnpm ci:local`, e2e, anything on a CI runner; **anything as the role `app_designs` or under the column grants (R1's statements have run nowhere, the grant test's passing arm has never executed)**; the HTTP driver under the grants; S-R1.1's mechanism; the depth of a design with every optional part set; what Neon logs of a failed row. No clean coordinator whole-suite run exists at `7445280` (two overlapped runs; QA's was clean).
> **Incident:** on 2026-10-08/09 a killed whole-suite run left the **test** database's migration ledger at `1,8`; the coordinator authorised forgetting ledger row 8 on the test database only, through the suite's guarded helper; the list is now read from disk (`c15c08e`); ledger after 1 to 8 [developer-run]. No other database was touched. Whether such a repair should wait for the owner is put to the owner.
> **Owner actions outstanding:** (1) apply `0008` and the three grants, preview then production, by [the runbook](runbooks/applying-a-table-migration-and-its-application-role-grant.md) (with the `pg_default_acl` read and the 18 / 8 check), and know the grant is narrower than Q14 (i); (2) the reference's look (`LM-` plus 8 characters) when he sees frame 5A; (3) the closing rule and the test-database ledger repair are open to him; (4) everything in the 8H entry below stands (`0007` and its grant; `DIGEST_SECRET` before 8F merges; backlog 146; Resend's facts for 8J's one real send; the hand check; backlog 142's remainder); (5) Q34, the language of the shop's notice, is 8J's, opened 2026-10-09 in the plan. New backlog 155 to 157.
> **Next:** **8J**; **8F after the three red `CI=1` specs are triaged.** **The entry below is the previous one, kept; where it says 8I is dispatchable, this entry supersedes it.**
>
> **Previous entry, kept — RESUME HERE — 2026-10-08, after wave 8H. Wave 8H ("the submission contract") is DONE; the next dispatchable waves are 8I and 8J. 8F waits on the triage of the three red `CI=1` specs (backlog 125) and its dispatch reads 8E's "What later waves inherit", ADR 0149 and its amendment, and "The digest secret" under 8I.**
> **8H**, commits `aecacbd` … `2b8c60b` on `m8-review-contact-success`, **local, not pushed**. **What shipped:** the contact fields and the phone rule, the request, the snapshot and the refusal rule (one home, in the domain, called by the review), all I/O-free under `packages/configurator-domain/src/contact/`; nothing in a route, store or mail uses them yet. Decisions and limits: [ADR 0150](decisions/0150-the-submission-contract-is-one-io-free-definition-a-request-holds-no-price-reads-only-what-the-sender-wrote-and-the-snapshot-and-the-review-share-one-refusal-rule.md). Owner rulings recorded: S2's over-count accepted and one keyed secret for both digests ([ADR 0149](decisions/0149-the-rate-limit-store-keeps-one-row-per-bucket-per-window-refuses-a-broken-promise-and-may-count-high-but-never-low-between-prunes.md) amendment); Q33 as built and criterion 16 (ADR 0150); the test-deletion rule ([ADR 0151](decisions/0151-a-test-may-delete-the-rows-tests-added-and-never-a-row-a-production-user-added.md)). Evidence and the unproven list: the plan's *8H as closed*.
> **Verification, with who ran it:** [coordinator-run, `2b8c60b`] domain typecheck 0, lint 0, tests 300 files, 7857 passed; web typecheck 0; [coordinator-run, `85465d6`] web lint 0, typecheck 0, vitest 335 files, 6227 passed. [QA-run] round 3 green, criteria 21 to 23; the parity property zero disagreements. [reviewers, `62ed5bc`, re-checked `fd2c958`] logic and security closed all items; clean-code closed its items and found three test items. **Not run / not proven:** `pnpm check`, `pnpm ci:local` and e2e at `2b8c60b` (the coordinator runs `ci:local` next); nothing on a CI runner; `2b8c60b` has not been re-read by a reviewer; **one web-suite run failed once of five (1 of 6227), unidentified (backlog 145).**
> **Owner actions outstanding:** (1) apply `0007` and its grant, preview then production, by [the runbook](runbooks/applying-a-table-migration-and-its-application-role-grant.md); (2) **set `DIGEST_SECRET` in Vercel Production, Preview and Development and in `apps/web/.env.local`, a different `openssl rand -hex 32` value in each, BEFORE 8F merges** (from then an environment without it creates no design); see `best-practices/environments-and-resources.md`; (3) count the stored design ids that lack the generator's shape, before 8L S2 (backlog 146); (4) for 8J's one real send: Resend's sending domain, the shop's inbox, the shop's phone number and the three mail variables; (5) the hand check from 8D and 8D2; (6) backlog 142's remainder: whether the two guarded deletes (now on preview) stay, and the `.gitignore` line `vercel env pull` added (uncommitted, the owner's).
> **Next:** **8I and 8J**; **8F after the three red `CI=1` specs are triaged.** **The entry below is the previous one, kept; where it says 8H is dispatchable or the keyed hash is decided at 8K's S0, this entry supersedes it.**
>
> **Previous entry, kept — RESUME HERE — 2026-10-08, after wave 8E. Wave 8E ("the rate-limit store") is DONE; the next dispatchable waves are 8I, 8H and 8J. 8F waits on the triage of the three red `CI=1` specs (backlog 125), as the plan says, and its dispatch must read 8E's "What later waves inherit" and ADR 0149.**
> **8E**, commits `ec2f181` … `c8305b1` on `m8-review-contact-success`, **local, not pushed**. **What shipped:** migration `0007` (`rate_limit_counters`), the rate-limit port (`rate-limit-store.ts`, no driver), `NeonRateLimitStore` (`neon-rate-limit-store.ts`), a fake, and the privilege test rewritten so it is safe on any credential. Decisions and limits: [ADR 0149](decisions/0149-the-rate-limit-store-keeps-one-row-per-bucket-per-window-refuses-a-broken-promise-and-may-count-high-but-never-low-between-prunes.md); ADR 0145 has a dated note. Evidence and the full unproven list: the plan's *8E as closed*.
> **Verification, with who ran it:** [coordinator-run, `c8305b1`] persistence `run test` exit 0, 64 files, 1788 passed, 1 skipped; typecheck 0. [QA-run, live test database] 150 concurrent hits 1…150 once each; the lock-order race 10 of 10 red unordered, 30 of 30 green after. [reviewers] logic, clean-code: approve with should-fix; security: approve; all three closed their items at `c8305b1`. **Not run:** `pnpm check`, `pnpm ci:local`, e2e, anything on a CI runner. **Not proven:** the grant test's body has never executed anywhere (the table is not on the database `DATABASE_URL` reaches).
> **Incident, plainly:** since M2 the privilege test sent `truncate`, `drop` and `create` statements at `DATABASE_URL`, which on a developer machine is production through the repo-root `.env.local`; they were refused because the role is the application's (inferred from the tests passing; nobody inspected production). Fixed in `98b1f6b`; the file still reaches production with catalog reads and two guarded deletes.
> **Owner actions outstanding:** (1) apply `0007` and its grant, preview then production, by [the runbook](runbooks/applying-a-table-migration-and-its-application-role-grant.md); (2) four decisions, backlog 142: rule S2's over-count (the architect's ruling, open to the owner), the keyed hash at 8K's S0, whether the two guarded deletes at production stay, whether the persistence suite should read production at all. Also unruled: whether QA's deletion of 3 stray test-database rows was within the rules. New backlog 139 to 142.
> **Next:** **8I, 8H and 8J** (8J whole, with Resend; its third slice waits behind 8H). **The entry below is the previous one, kept; where it says 8E is dispatched, this entry supersedes it.**
>
> **Previous entry, kept — RESUME HERE — 2026-10-08, after wave 8D3. Wave 8D3 ("the boundary gate, red at HEAD, with backlog 121") is DONE; wave 8E is dispatched (a developer is writing `packages/persistence`); the next dispatchable waves are 8I, 8H and 8J.**
> **8D3**, commits `b5aed77` … `be4ffe2` on `m8-review-contact-success`, **local, not pushed**. **What shipped:** the web test counts queries at the global `fetch`; `apps/web` no longer declares `@neondatabase/serverless`; `scripts/gates/boundary.sh` reads manifests, every import form and eight extensions, with a 40-case fixture test, and runs at pre-commit, in `pnpm check` (`gate:boundary`), in `local-ci.sh` and in the CI `boundary` job. Backlog 121 closed; new 136 to 138. Detail and evidence: the plan's *8D3 as closed*; where the gate runs: `best-practices/ci-and-local-gates.md`.
> **Verification, with who ran it:** [coordinator-run] at `ad535d0` the gate exited 1; at `be4ffe2` (tree before commit) `pnpm gate:boundary` exit 0 with 40 passing, web vitest 6172 passed, web typecheck exit 0. [QA-run] controls red for S1 and R1.1. [combined reviewer, at `8ceafb5`] approve with should-fix; it did **not** re-check `fcb3e49` or `be4ffe2`. Tier Light, by the architect's ruling against the "dependency changes -> Full" row; the owner was told. **Not run:** `pnpm check`, `pnpm ci:local` and e2e at `be4ffe2`; nothing on a CI runner.
> **Next:** **8I, 8H and 8J** (8J whole, with Resend; its third slice waits behind 8H). 8E is dispatched. **The entry below is the previous one, kept; where it says backlog 121 comes before 8E or that 8E is dispatchable, this entry supersedes it.**
>
> **Previous entry, kept — RESUME HERE — 2026-10-08, after wave 8D2. Wave 8D2 ("screen 3 against its frames") is DONE; 8E, 8I, 8H and 8J are dispatchable, and backlog 121's gate-script fix comes before 8E.**
> **8D2**, commits `3ffad38` … `0fad22c` on `m8-review-contact-success`, **local, not pushed**. **What shipped:** two-line rows on the review (name; then width, own finish, own handle); the bottom bar as frame 3A draws it; the view chips under the picture with only the *Vezi în 3D* link over it; the Russian call to action on two lines, a named departure. Decisions: [ADR 0148 Amendment B](decisions/0148-the-review-refuses-one-thing-at-a-time-the-first-the-customer-can-act-on-and-no-cabinet-means-nothing-lemnaria-supplies.md); evidence and the full unproven list: the plan's *8D2 as closed*.
> **Verification, with who ran it:** [coordinator-run, at `0fad22c`] web typecheck exit 0; `apps/web` vitest exit 0, 331 files, 6172 passed; `prettier --check` on the five changed files exit 0. [QA-run, at `074e9c5`] vitest 6168; e2e on the dev server mobile 489, desktop 201 passed. [visual verifier, `0fad22c`, production build, 390 × 844] region maximum 344.5 px (40.8% of 844); the bar matches frame 3A. [reviewer] approve, R1.1 and R1.2 closed at `0fad22c` from the diff, vitest not run; R1.4 withdrawn. **Not run:** `pnpm ci:local`, the full `CI=1` e2e suite, e2e after the fix round. Not proven: a real device, iOS Safari, a CI runner. The earlier "format:check exit 0" at `074e9c5` proved nothing (the web package has no such script; the gate is `pnpm format:check` at the root).
> **New backlog:** 133 (the first screenful holds about half the rows it did; the owner's hand check), 134 (a hairline at 1440 px), 135 (no `error.tsx` or `global-error.tsx`).
> **Next:** **8E, 8I, 8H and 8J** (8J whole, with Resend; its third slice waits behind 8H). Owner items from the entry below stand, except that the chips are no longer over the scene.
> **The entry below is the previous one, kept; where it says 8D2 is next, this entry supersedes it.**
>
> **RESUME HERE — 2026-10-08, latest of all, after wave 8D. Wave 8D ("the review route and screen 3A/3B") is DONE; the next step is wave 8D2 (the review's rows and bottom bar as frames 3A and 3B draw them); 8E, 8I, 8H and 8J are dispatchable. M8 is now sixteen waves.**
> **8D**, commits `7fa5258` … `9f4c123` on `m8-review-contact-success` (base `7af6737`), **local, not pushed**; HEAD `0ddbf65` when written, tree clean [coordinator-run]. **What shipped:** `/d/{id}/review` gated through the same owned load as the editor's page; screens 3A and 3B as one page with a pinned bottom region; a view-only scene (it does not orbit, a swipe scrolls the page) with three view chips; the editor's side (*Verifică designul* a link; `?select=` and `?settings=open` honoured once on arrival). Its rules (E1, G2 in place of E2, E2a, E3, E3a, E4, E5, E5a, G1 restated to the reload, G3), reasons, limits and unproven list are [ADR 0148 Amendment A](decisions/0148-the-review-refuses-one-thing-at-a-time-the-first-the-customer-can-act-on-and-no-cabinet-means-nothing-lemnaria-supplies.md); the plan's *8D as built* has the commit list.
> **Verification, with who ran it:** [coordinator-run, at `9f4c123`] `apps/web` vitest exit 0, 329 files, 6121 passed; web typecheck exit 0; whole-tree `pnpm format:check` exit 0; the shard-budget guard and its tests exit 0 at `c62feb1`. [QA-run, six passes, a real browser] at `9f4c123` e2e in dev mode in full: mobile 482 passed, 0 failed, 2 skipped; desktop 201 passed; under `CI=1` a subset (the 8D and back-guard specs): mobile 91, desktop 12 passed; the full suite under `CI=1` was green at `7261f82` (mobile 480, desktop 201) and **not repeated at HEAD**. [reviewer-run] combined approve (round 2); security approve, four notes; visual two rounds at 390 × 844, the bottom region's largest height 377.52 px (44.73% of 844, under criterion 12's half). **Not run:** `pnpm check`, `pnpm ci:local`, a build by the coordinator. **`pnpm ci:local` has not been run on this branch, and nothing has run on a CI runner since the branch was cut, so the six-shard mobile workflow (`c62feb1`) and the earlier CI step change are unproven there.**
> **Limits and unproven (ADR 0148 A8):** at 390 px a body near a wall's end can be selected and lie outside the frame even at its wall's own view (QA15; **backlog 16**), so the review's links can land on a selected body the customer cannot see; in eleven arrivals the visual verifier saw the right view and the right body selected and no body visible above the editor's sheet. A language switch during the arrival wait drops the pending selection (backlog 73). Unproven: criterion 15 in a browser; a timing difference between the two doors; which body each overflow mark belongs to; a real touch before the scene rests; pinch; iOS Safari; a real runner; the whole suite under `CI=1` at HEAD; the first-frame freeze and the release of the WebGL context.
> **Next:** **8D2**, then **8E, 8I, 8H and 8J** (8J whole, with Resend; its third slice waits behind 8H). Wave 8D2's scope: the rows' second line, the bottom bar as the frame, the chips over the scene, the pill if the owner asks.
> **Open owner items.** *For the hand check:* the selected body not visible on a phone (backlog 16; the architect recommends its own wave before 8T), the scene's height (158 px), the material pill left out of screens 3–5, the non-orbiting scene, the chips over the scene. *Wording:* "Pretul" and "măsurarile" without diacritics in the reused disclaimer and the sentence printed twice (with Q9); the Russian count word "шкаф" also counts a fridge and a hood. *Approvals:* F3's rejected-login attempt and F5's dropped-connection measurement on the test database. *Facts owed for Resend:* the sending domain, the shop inbox address, the shop's phone number, and the three variables to set (`RESEND_API_KEY`, `MAIL_FROM_ADDRESS`, `LEAD_NOTIFICATION_ADDRESS`). Whether M7C is closed is still the owner's call. **Answered:** Q29 (Resend), Q31 (*dulapuri* everywhere, then *chiuvetă* and the sink wording) and Q32 (the /24; ADR 0147 Amendment A); the owner's words are in ADR 0148 Amendment A9. **The architect's rulings open to the owner** (seven): the scene does not orbit; without WebGL the review is frame 2F's exit whole; the scene is 158 px; no material pill on screens 3–5; the review shows the newest copy the tab can know (E3); an arrival always stands at the body's own wall view (G2); the customer's own act cancels a pending arrival (E2a).
> **The entry below is the previous one, kept; where it says 8D is next or M8 is fifteen waves, this entry supersedes it.**
>
> **Previous entry, kept — RESUME HERE — 2026-10-07, after wave 8C. Wave 8C ("the review as a value") is DONE; the next step is wave 8D (the review route and screen 3A/3B), which the architect must first extend with two criteria from the logic review; 8E, 8I and 8H are dispatchable now.**
> **8C**, commits `97e75c6` … `3bda09d` on `m8-review-contact-success` (`97e75c6` S1, `0d032de` S2, `5c1ae3e` QA, `0b223f4` adjudication, `a6ba280` fix round, `01f60ae` QA's check, `3bda09d` review fix), **local, not pushed**. HEAD `3bda09d`, tree clean [coordinator-run]. **What shipped:** the review as one value built by the breakdown's own row builder, and submit eligibility; rules C1–C3 (nothing sold is *no cabinet*; the three inputs are one design's or the model throws; the refusal shown is the first the customer can act on) are in the plan's 8C adjudication. No ADR was assigned to 8C. **Verification, with who ran it:** [coordinator-run, at `3bda09d`] web typecheck exit 0; `apps/web` `tests/review`, `tests/price`, `tests/i18n` exit 0, 55 files, 1231 passed; whole-tree `pnpm format:check` exit 0. [QA-run] parity of the review against the pre-wave breakdown, 6,390 comparisons (straight, L, right-hand L, U; ro and ru), 0 differences, run twice; the figure against the price bar, 0 differences; 357 all-supplied kitchens refused `NO_CABINET`; across 7,825 designs `priceDesign` refused 0 (insert, swap, finish and handle edits not in that count). [reviewer-run] logic and clean-code approve. **Not run:** `pnpm check`, `pnpm ci:local`, e2e, a build; **`pnpm ci:local` has not been run on this branch** and nothing has run on a CI runner since the branch was cut.
> **Limits (plan, *8C as built*):** a stale projection with the same ids and fit renders with its old label (8D's criterion 10 owns it); the sweeps use the fake body probe; criterion 7 is pinned only as a constant until 8D; five of pricing's eleven refusal codes were not reached; no test pins Russian wording project-wide (backlog 127). **Carried to 8D:** logic R1.1 (a design naming an uncatalogued body never reaches `describeReview`, since the projection throws first) and R1.4 (`REVIEW_READING_ORDER` has no place for the overflow warning). **Backlog:** 126 (the price bar and breakdown print "De la 0 MDL" for a kitchen of customer-supplied bodies only), 127, and two clean-code nits folded into 124.
> **The owner's rulings of 2026-10-07 (Q21–Q27 and the limit on new designs), recorded:** a separate delivery-preparation milestone will be planned (**M9, a proposed stub**, `milestones/M9-delivery-preparation.md`); M8 is functionality and basic security, **fifteen waves ending at 8T, with 8R, 8S and the launch gate left for M9**; the host (Q21), the database's home (Q22) and the mail provider (Q25) are leanings, not rulings; no response-time hint (Q26); phone numbers are not limited to Moldova (Q24); the refusal sentences say "dulapuri"; **design generation is limited to 20 a day per IP address, the same for everyone, and that is the whole limit for it** — [ADR 0147](decisions/0147-the-mint-is-limited-to-twenty-a-day-per-ip-address-for-everyone-and-nothing-else.md) supersedes ADR 0019's mint limits for the mint. Dated pointers added to ADR 0114 (d7, B5), 0115 and M8B, 0095, 0038 and 0111 d8.
> **Open, the owner's:** **Q29** (what the contact form does while no mail provider exists); **Q32** (IPv4: one address or the /24); the open half of **Q31** (the room line's "corp/corpuri" count); two approvals, F3 (a rejected-login attempt against the test database host) and F5's measurement (it ends a backend there); **whether M7C is closed** (merged as PR #10, close-out unreconciled). **Q30 is closed by rule C3**, the architect's ruling on the plan's criterion (the refusal "names which bodies do not fit" is the plan's own sentence, not ADR 0065 decision 7's text). **The architect's rulings open to the owner:** C1 (a kitchen of only customer-supplied bodies is "no cabinet"), C3, IPv6 counted per /64, a day is the calendar day in Chișinău, and SEC-001's gate moving to M9. The architect still owes 8D's two criteria (the overflow warning's position; what the call site shows for an uncatalogued body).
> **The entry below is the earlier one, kept; where it says 8C is next, this entry supersedes it.**
>
> **Earlier entry, kept — RESUME HERE — 2026-10-07, after wave 8B. Wave 8A is done; wave 8B is DONE; the next step is wave 8C (the review as a value), unblocked by Q10's answer.**
> **8A:** the measurements and vendor reads are done; Q1–Q20 are answered, Q21–Q27 are open.
> **8B** ("a driver error never prints the connection string"), commits `d176fb6` … `0eb94b6` on `m8-review-contact-success`, **local, not pushed**. HEAD `0eb94b6`, tree clean [coordinator-run]. **What shipped:** one opener (`open-database.ts`) that the three runtime sites, both migration tools and the test helpers go through; nothing copied from a connection value, and nothing a driver threw, leaves the persistence package (a kept cause is a clamped type name and a shape-checked `code`); the isolation guard allows a test URL only if the opener would open it; the project's own failure-log line stops at the first URL. Refusal wording changed under ADR 0006. The rules B1–B11, their reasons and the alternatives not taken are [ADR 0146](decisions/0146-nothing-copied-from-a-connection-value-or-thrown-by-a-driver-leaves-the-persistence-package.md); the plan's *8B as built* has the commit list. **Verification, with who ran it:** [coordinator-run, at `db22ff4`] the whole persistence suite exit 0, 55 files, 1485 passed; `apps/web/tests/lib/server` exit 0, 11 files, 127 passed. [coordinator-run, at `0eb94b6`] `pnpm format:check` exit 0, persistence typecheck exit 0, the workflow parses as YAML. [QA-run] criterion 4 on a fresh build, eleven malformed values: 0 marker lines in the server logs, 0 of 33 response bodies. Review round 2 [reviewer-run]: logic, clean-code and security all approve. **Not run:** `pnpm check`, `pnpm ci:local`, e2e; nothing has run on a CI runner since these commits, so the CI change in `0eb94b6` is unproven there.
> **Open, owner's:** Q21–Q27. Q21 (the launch host) blocks part of 8F, 8K's bot check, 8R and 8T's gate; Q27's recommendation changed to (b) (rebuild every runtime query error, its own wave before launch). **Two approvals the owner is asked for:** F3 (a single rejected-login attempt against the test database host) and F5's measurement (it ends a backend there). **Whether M7C is closed** is unchanged: merged as PR #10, close-out unreconciled. **Made without the owner and open to being overruled:** the architect's ruling B8 (a failed close never changes a migration run's outcome) and the stopping rule for 8B's QA passes.
> **Follow-ups recorded in `backlog/open.md`:** 121 (F1, before 8E), 122 (F5), 123 (F6), 124 (QA18 and journal comments), 125 (three e2e specs red under `CI=1`, triage before 8F). Limits and what the wave leaves unproven are in ADR 0146. The entry below is the earlier one, kept; where it says no code wave is dispatched or 8B is next, this entry supersedes it.
>
> **Earlier entry, kept — RESUME HERE — 2026-10-07, latest, after the owner's answers. M8 is planned; no code wave is dispatched; the next step is wave 8B, after the owner says to start.** The owner answered Q1–Q20 on 2026-10-07: *"Moldova only for now, rest as recommended"*. Customers at launch are Moldova only (verbatim); every other answer is **as the architect recommended (relayed)**. Q1 is (b): profiles are **M8B** (`milestones/M8B-customer-profiles.md`, planned, before launch, no branch), so M8 is seventeen waves ending at 8T. 8A's vendor reads (S2) and measurements (S1) are done. **Open: Q21–Q26.** The owner's remark that Vercel is "only for development" with a Moldova server later is a stated intention, **not a ruling**: where production runs is Q21 and where the database lives is Q22. Q21 blocks part of 8F, 8K's bot check, 8R and 8T's gate. Dispatchable as written per the plan: 8B, 8C, 8D, 8E, 8I. Records: ADR 0115 Amendment A, ADR 0019 annotation (decision 4). The paragraph below is the earlier entry, kept; where it says wave 8A, 27 waves or Q1–Q20 open, this entry supersedes it.
>
> **Earlier entry, kept — RESUME HERE — 2026-10-07. M8 (review, contact, success) is planned; no wave is dispatched; the next step is wave 8A, after the owner says to start.** The plan is `milestones/M8-review-contact-success.md`, revised on 2026-10-07 into 27 waves and 20 owner questions (`7519005`). Branch `m8-review-contact-success`, local, cut from `main` at `437022f` ("Merge pull request #10 … m7c-m7-feedback-fixes") [coordinator-run]. Read the plan's *What this revision corrected* first: it lists every earlier claim a later record overtook. **M7C's close-out is unreconciled:** the branch is merged, but this file's M7C row and the entry below still show CE (criterion 4, a second green runner run) and C6 open, and no record says they were done. The plan's *What M8 assumes* item 1 makes M7C closed a precondition; **whether it is closed is the owner's call**, and M7C is not marked Done or archived here. Two things changed with the merge: `d668fa0` named a timeout on one property test, and `90927dc` made unit tests run one leg per package with `test` as the summary job (owner ruling 2026-10-07; recorded in `best-practices/ci-and-local-gates.md`). **Not decided, do not start on a recommendation:** every owner question, Q1–Q20, is open, including Q2 (the addresses of screens 3–5), Q11 (the emailed edit link) and Q19 (the launch gate now that retention is retired). Stale documentation the planning pass found was annotated the same day in this file, `PRODUCT_REQUIREMENTS.md`, `ARCHITECTURE_PROPOSAL.md` §8–§9, `milestones/README.md`, ADR 0019, ADR 0114 decision 7 and backlog 48; `.env.example` has a stale comment that is listed for the owner and not edited, because environment files are add-only.
> **Earlier entry, kept — RESUME HERE — 2026-10-06. M7C (M7 feedback fixes): waves C1, C2, C3, C4, C5, C7 are DONE; wave CE is IN PROGRESS (S0, S1 `fecd430`, S3a `d015738` done). The branch is **pushed at `8d357a2`**; CI run 37447895177 is in progress. CE S2 is done (`3e3420a`). CE S4 (`556abb3`) and S3 (`e20ac6f`) are done. Next: a full local e2e run (in progress), the push, the `run-e2e` label (owner), CE criterion 4's second green runner run, then C6.**
> **Update, 2026-10-06, later: pushed.** `8d357a2` includes a `source-map-js` override (a gate fix outside
> M7C's scope). Local CI ran fully green, e2e 622 passed [coordinator-run]. Backlog 117 widened (the remote
> test database drops connections) and 118 added (dev-scope advisories).
> **Update, 2026-10-06: CE progress.** HEAD `d015738`; the branch is **not** pushed past `77b44c4` (two
> pre-push gate runs were blocked by intermittent e2e failures; backlog 117 and the plan's *CE S0, S1, S3a as
> built*). The push is owner-approved after S1. Backlog 114 is closed. The count bounds are ADR 0139
> decision 11. The other session's comment-diet commits (`b4f1c3b`…`1379441`, ADR 0136–0143, not M7C) now
> sit on this branch. The pre-push gate runs Playwright with 8 workers on one dev server; the runner uses 1.
> The paragraph below is the 2026-10-05 entry, kept for its detail.
> **Update, later still 2026-10-05: C1 S4 is DONE** (`12618bd`, not pushed; M7-FB-001): the browser's Back now
> asks in the editor (reached from Step 1, owner's variant, after an edit that changed the design). Never a
> trap: Step 1 within two Backs, three after a language switch that follows the guard (recorded, not a
> defect). Combined review round 1 found a blocker (Confirm after a language round trip), fixed. Web suite
> 5054/5054 [coordinator]; e2e 45 passed [implementer]. Detail: the plan's *C1 S4 as built*; ADR 0104
> Amendment D, D4 pointer. **Next: CE** (S0 runs in the main tree; the plan also owes backlog 114's two e2e
> helpers), then C6.
> **Update, later still 2026-10-05: C5 S2 is DONE** (`58f6fc5`, not pushed): the rule on the U's fridge wall.
> [QA census] 4,752 of 86,706 U rooms change; L and straight byte-identical; 1,152 U rooms keep a bare
> 50–299 mm. It overturns ADR 0110 N11.1 and N3r 3's bare-remainder clause for 50–299 mm (recorded in O10).
> Domain 6278/6278, web 4956/4956, `format:check` 0, lint 0 [coordinator]. Detail: the plan's *C5 S2 as
> built*. **Next: C1 S4**, then CE, C6.
> **Update, later 2026-10-05: C5 S1 is DONE** (`0e7e5ea`, not pushed; M7-FB-010; L and straight only, C5 is not
> closed). The door cabinet beside an end fridge grows by `max(0, min(floor50(r), floor50(800 - w)))` and
> the fridge moves out by the same amount (the plan's `800 - w` is superseded by a coordinator ruling that
> Q6's words govern). Census [QA]: 44,766 of 245,211 L rooms change; straight 0; U 0. Domain 6191/6191, web
> 4956/4956, `format:check` 0, lint 0 [coordinator]. Detail: the plan's *C5 S1 as built*; ADR 0110 O10.
> **Next: C5 S2**, the U (`u-fridge-wall.ts`), then C1 S4, CE, C6.
> Branch `m7c-m7-feedback-fixes`, cut from `main` at `2615b51`, **not pushed**. Plan:
> `milestones/M7C-m7-feedback-fixes.md`; log: `archive/M7-FEEDBACK.md`. **M7B and `main`:** the reflog shows
> `main` fast-forwarded to `2615b51` and the branch `m7b-u-shaped-rooms` left for it, and the coordinator
> reports `2615b51` is "Merge pull request #9 … m7b-u-shaped-rooms" (not re-read by the scribe, which has no
> shell). So the M7B entries below, which stop at "U7 in progress" on 2026-09-30, are **stale in their
> state**: U7's own close-out and the archive of `milestones/M7B-u-shaped-rooms.md` (still headed
> *planned*) are not evidenced in this repository's files and are **not reconciled here**. A session
> that needs M7B's final state reads `git log` and that plan, not the entries below.
>
> **Commits** (each hash read from the branch's reflog): `8269440` C1 S1, the desktop Step 1 footer
> controls vertically centred (FB-007, FB-009); `21c702b` C1 S2, the L-shape corner question reworded in
> `ro` and `ru` (FB-008; ADR 0113 pointer); `c4eeea6` C4 S1, the base corner return stands on its
> neighbours' lines (FB-006; ADR 0135); `48bbc0c` C4 S2, the corner joint moves, so every corner seam reads
> 0 mm on worktop, front, carcass and plinth at 600 and 700 (FB-006; ADR 0135); `075529b` C2 S1, the
> corner wall unit's builder; `0a1a69a` C2 S2, generated L and U kitchens get the fixed corner wall unit
> on the back wall (FB-004, FB-011; ADR 0110 Amendment O and its pointers). QA's full census for C2 read
> L 245,211 and U 92,781 rooms with 0 findings; logic and clean-code review and a visual check were done.
> `01c40be` C1 S3, the back-to-room link shows on desktop and both back links ask before leaving
> (FB-001; ADR 0104 Amendment D). The browser's own Back button does **not** warn yet: the owner decided on
> 2026-10-01 that it will, as slice **C1 S4** (planned after C5; not built). `02b1c7b` C3 S1, generated
> kitchens get a top row (FB-003; ADR 0110 Amendment O, O9). Shown the app's figures after the change, the
> owner selected *"Yes, keep it"* (U 3000 / 2400 / 2600: 56 000 → 71 000 MDL; L 4100 / 3300: 60 000 →
> 77 000 MDL; placeholder prices).
>
> **Update, 2026-10-05: wave C7 is DONE** (`03d49aa`, not pushed; M7-FB-013). `overlapsAlongWall` compares
> spans, so a wall cabinet beside the fridge is built at the wall depth (330 at 600, 400 at 700). Evidence
> is in the plan's *C7 S1 close-out*: domain 6043/6043, web 4956/4956, `format:check` exit 0 (coordinator's
> runs); census 7,764 L and 1,404 straight rooms change, every one a seat 561 → 291 [QA, relayed]; visual on
> desktop 1440×900 only. ADR 0080 has a pointer (the rising direction is held by declared witnesses, ADR
> 0123) and one open note. **Housekeeping:** a first visual attempt briefly ran against the preview
> database and minted one design there (id not recorded), left in place per the add-only rule, owner
> informed; five test-database designs also left. The owner asked (2026-10-05) for waves one after another,
> not in parallel.
>
> **Next, in the plan's and the owner's order:** ~~C7~~ done → ~~C5~~ done → ~~C1 S4~~ done → **CE**
> (the e2e shards, last by the owner's word, *"e2e do the last after all
> fixes"*; it also owes two e2e helpers the top row breaks, backlog 114) → C6 (the phase gate, then the push
> and the PR).
>
> **Not run on this branch:** `pnpm check`, `pnpm ci:local` and the full e2e suite; only individual e2e
> specs, run locally by QA during C1 S1 and C1 S3 [relayed]. Nothing is pushed. `main`'s CI run
> 36841795476 has six of seven e2e shards red (M7-FB-012; the log names nine failing tests) and a re-run of
> it was refused for lack of token permission. The e2e specs the C1 and C4 slices added have not run on
> the runner.
>
> **Known consequence, accepted pre-release:** a design stored before ADR 0135 shows a permanent 10 mm
> slit in carcass and worktop at the corner; one depth-changed before C4 S1 stands 5 mm off the wall.
> Backlog 107. **New backlog entries:** 103 to 116 (see `BACKLOG.md`); 108 to 110 are C2's, 111 to 113 are C1 S3's, 114 to 116 are C3's. Backlog 63
> (the hood offered over the corner) is **narrowed, not closed**: it remains on the seeded kitchen, a U of
> 10 m or more, and designs stored before `0a1a69a`. The corner unit's names and prices are placeholders
> awaiting the owner (backlog 109).

> **RESUME HERE — 2026-09-30, superseded by the entry above. M7B waves U0–U6 are DONE — the switch: a U is buildable under
> `APPROVED_ROOM_POLICY` and the card is live, closed at `f06b7af`.** Branch `m7b-u-shaped-rooms`. Origin
> was last pushed at `0729c2f`; the local branch is ahead. Close-out:
> `milestones/M7B-u-shaped-rooms.md`, *U6 close-out — 2026-09-30, at `f06b7af`*.
>
> **U6 commits:** S0 census `7d87c41` (merge `0729c2f`); S1 the switch `cb0bb0c`; QA `064c0e1`; review
> fixes `d5e933a` (merge `f06b7af`). ADR 0133 landed inside `064c0e1` because of a commit race; its content
> is the architect's.
>
> **In progress: U7 S0** (the reload flash, backlog 98; ADR 0133; Full tier plus security). **Then U7 S1 →
> S2 → S3 → S4.** The review fixes' e2e specs (`d5e933a`) have **not yet run in a browser**; the coordinator
> runs them next, with U7 S0.
>
> **At S4 the owner dispatches the `ci` workflow from the Actions tab and opens the single combined PR for
> M7 and M7B himself** (Q-U7-3, verbatim: *"i will make the PR"*).
>
> **Owner answers recorded (relayed selections, 2026-09-30):** a too-short U also gets *"a straight
> kitchen would fit"* (census W23 and flag 1: "Yes, suggest straight (Recommended)"); `room.issue.roomTooSmall`
> keeps its singular "dulapul de colț" for a U ("Keep as is (Recommended)"); backlog 100's six rows stay
> ("Leave them", Q-U7-2). New backlog entries 101 and 102.

> **RESUME HERE — 2026-09-30, superseded by the entry above. M7B waves U0–U5 are DONE — the editor and Step 1 carry a U (behind
> a test witness policy), closed at `8a30dbb`.** Branch `m7b-u-shaped-rooms`, not pushed; `pnpm ci:local`
> has not been run, and the coordinator runs it before U6.
>
> **U5 commits:** S0 `7dfa6de` (merge `664eee6`); S1 `baeac9d`, `b4bfd8b` (merge `739f9e2`); S2 `9424831`
> (merge `2001c55`); QA `0166e7a` (e2e through a PUT-seeded U, Playwright `20 passed`); QA fixes `55aee23`
> (merge `93e2a2b`: marked facing labels, 4 stale U e2e tests restated per Q-U4 (b), the `linear-flow`
> chip-count race); review fixes `212b49a` (merge `8a30dbb`: label width guarded by a glyph-advance table,
> `carriesCornerDirection(shape)` in the domain, `policy` passed through Step 1, a 1A→1F U walk).
>
> **Verification.** Measured by the coordinator at `8a30dbb`: web 279 files / 4887 tests, domain 269 /
> 5542. Implementer-reported: three-adapter 4091; full e2e `540 passed, 2 skipped, 0 failed`. Logic review:
> minor concerns, no blocker, findings 1–4 fixed. Visual review: AC9, AC10 and AC7 (Step 1, 18
> screenshots pixel-identical to `dd9f63a`) PASS; the editor compared by inspection only.
>
> **D14 decided: keep the rig** (wall-C fronts about 3.6% darker than wall B's, RGB 212 against 220;
> `stage.ts` unchanged). The owner was informed and did not object. ADR 0132 Amendment B. The "U6 does
> not start without it" gate is discharged. Close-out: `milestones/M7B-u-shaped-rooms.md`, *U5 close-out
> — 2026-09-30, at `8a30dbb`*.
>
> **Next, in order:** U6 (the switch: approved U bounds with the H3 gate on; the card goes live; casts
> deleted), then U7 (mobile gate, desktop line, e2e, captures, the phase gate). U6 carries four dated
> lines from U5's logic review (S1 (1) `minimumKitchen.isRequired: true`; AC2's 2700/1000/1000,
> 3000/1000/1000, 2700/1600/1600 boundary cases; U7 AC3 "the smallest accepted U"; an e2e walking
> 1A→1D→1F). New backlog items: 98 (seeded-L flash on reload, with a latent cross-request store write),
> 99 (plan-preview label fit limits), 100 (six orphan test-database rows; the owner decides). The
> `crossesOnScreen (C, right)` arm is unreachable in the product; kept and documented.

> **RESUME HERE — 2026-09-30, superseded by the entry above. M7B waves U0–U2, U3a, U3b and U4 are DONE.
> U5 is in progress: S0 and S1 merged, S2 in progress.** Branch `m7b-u-shaped-rooms`, not pushed;
> `pnpm ci:local` has not been run.
>
> **U3b (generating a U), DONE 2026-09-30.** Commits: S0 `939a6ed` (shared U fixtures,
> `u-core-priorities.ts`, one `placedInSequence`, `WallAReadingDirection`, the `FridgeWallLayout` union,
> the `bottleWidthMm` pin), S1 `2e028ac` (`generateKitchen` composes a U; N11.8, N11.9), S2 `5bf8582`
> (uppers and hood, `upper-policy.ts`), S3 `b0cf2cc` (`UMinimumKitchen`, H3 gate in `validateURoom`), QA
> `8775b7c` (green, 0 production defects), and a comment fix commit (`5fb03ed`).
> Domain suite 268 files / 5533 tests (QA's run). Grid: 86,706 composed, 1,728 refused (= H3), spans
> match the plan on all three walls; 97,868 QA boundary rooms, gate ⇔ generator, 0 mismatches. Logic
> review approve (4 minors); clean-code approve (minors; findings 3–7 deferred to U6 as a test-support
> item). Four dated U3b plan corrections (one is the S0 deviation) and the U5 AC6 correction are in
> `milestones/M7B-u-shaped-rooms.md`, *U3b close-out — 2026-09-30*. Two new backlog items: 96 (the
> engine's minimum-kitchen figures omit the 100 mm reserve; latent) and 97 (generation below 2200
> throws; unreachable).
>
> **U5, not closed.** S0 merged at `664eee6`; S1 merged at `739f9e2` (commits `baeac9d`, `b4bfd8b`; web
> 273 files / 4824 tests, measured by the coordinator after the merge); S2 in progress in a worktree.
> U5 AC6 corrected to two leaves per locale. S1 visual-review items for the U5 visual pass: desktop
> 900–1180 px (plan box 190–474 px wide, the stacked fallback does the work, a box shorter than two
> label lines can still overlap) and marked-wall labels (up to about 117 px) not guaranteed apart.
>
> **Next steps, in order:** U5 S2 → U5 QA, review and visual (AC9–AC11; D14's lights are owed before
> U6) → U6 → U7. Not pushed; `ci:local` not run.

> **RESUME HERE — 2026-09-29, superseded by the entry above. M7B waves U3a (the U plan, closed at `38d6be7`) and U4 (drawing
> a U, adapter, closed at `7f129fa`) are DONE. U3b S1 is in progress (ADR 0110 N11.8–N11.9 plus
> generation).** Branch `m7b-u-shaped-rooms`, not pushed; `pnpm ci:local` has not been run.
>
> **U4.** Commits: S1 `a638f0a`, S2 `a090398`, S3 `b3c9e10`, merged at `7de0bd8`; QA round 1 `e223e44`
> (RED: the camera eye stood behind the opposite wall in narrow Us); adjudication `ab6d285` (ADR 0132
> Amendment A); fix `e752ac3`, merged at `df91e82`; QA round 2 `60d4875` (RED: wall A was not cut), fix
> `cde76ea`, merged at `9178de8`; adjudication `4eb5058` (ADR 0132 A8); round 3 `4a0d63c`, merged at
> `91ae4d3`; QA round 3 `9263a70` (RED: a U's recorded cut was re-applied to an L); round 4 `2a13d4f`,
> merged at `7f129fa`. **Coordinator's run at `7f129fa`:** three-adapter 112 files / 4090 tests green.
> **Implementer-reported, not re-run:** web 269 / 4760 green. Logic review round 3: "minor concerns", the
> round-2 blocker resolved (0 sight lines cross an uncut zone over 223,686 room-depth cases);
> clean-code approved with minors. Q-U4-cam "Hide them" (ADR 0132 A8.3). RQ26 answered "Two doors from
> 500 (Recommended)" (a relayed selection): the 400–499 fill cabinet keeps one door, ADR 0035 decision 4
> stands (ADR 0110 N11.9). **Deferred to U5, named in the milestone file's *U4 close-out* and ADR 0132
> A8.7:** S2 (5) widened to every camera change, `designRoom`/`cabinetDepthMm` change, new `stage` and
> overlay mount; `room: designRoom` at `kitchen-stage.tsx:359`; the S0 clean-up list; the visual
> items AC2, AC4 [visual], AC5 and the D14 light rig (U5 AC9–AC11, owed by U5's close; U6 depends on
> them). Known LOW limits (eye height, the W < 1.91 m band) are in A8.7.
>
> **U3a.** Commits, in order: S1 `d3db323`, S2 `9ca72bb`, S3 `e443ed2`; RQ18 fix `44ad180`; N9 fixes
> `711d3d0`; RQ19 (a) `84bab2e`; N10 `3f53a62`; QA `79f84ca` and its guard fix `6527ba3`; N11 fix
> `27e28da`; QA round 2 `76392f0`; B0 invariant `0b1ef7e`; clean-code refactor `38d6be7`. Architect
> docs: `10212fd`, `5055cf8`, `b0f6e83`, `458cbaa` (ADR 0110 N9, N10, N11). QA round 1 green at
> `79f84ca` and round 2 green at `76392f0`, 0 production defects in each. Logic review: round 1
> changes required (4 findings, all ruled in N11); round 2 approve, one test-coverage minor, fixed in
> `0b1ef7e`. Clean-code review: round 1 changes required; round 2 approve with minors. Full
> close-out: `milestones/M7B-u-shaped-rooms.md`, *U3a close-out — 2026-09-29*.
>
> **Measured by the coordinator at `38d6be7`:** domain 253 files / 5407 tests green; the L/straight
> digest `3ed0b98c…3fd1` unchanged (AC4); the plan digests byte-identical across the refactor; grid of
> 86,706 rooms composed, largest bare end 500/500/500, drawer histogram
> 4968/27118/13172/14572/9937/16939. **Implementer-reported, not re-run by the scribe:** three-adapter
> 108 / 4038 and web 269 / 4760 green.
>
> **Owner answers recorded:** RQ18–RQ23; the tall oven is always kept; wall A "Drawer cabinet wins";
> "Pantry wins"; RQ23 "Bottle + drawers".
>
> **U3b S0 (superseded: U3b is now at S1, per the head of this entry)** carried the clean-code round-2 minors: test fixtures, `u-core-priorities.ts`,
> one placement helper, the single run-direction fact, a `FridgeWallLayout` union, the `cornerOf`
> comment reflow, and the `bottleWidthMm` = 300 pin. **Still open as a minor and not in S0:** the
> literal `2700`/`1000` in `APPROVED_U_FLOOR_MM`, deferred to U6. **Owed by U3b S1 (N11.6):** in
> 30,450 rooms with the fridge on C, wall A's remainder sits at its low end; the plan carries only
> widths, so U3b's generated positions must equal the plan's (U3b AC1).
>
> ~~M7B U4 … Not closed: round 3, then QA and review.~~ **Superseded: U4 closed at `7f129fa`; see the
> U4 paragraph above.**
>
> **Next steps, in order:** (1) U3b S1 (N11.8–N11.9 plus generation), then S2 and S3, each with QA and
> review; (2) U5, S0 first; (3) U6, then U7. The branch is not pushed and `ci:local` has not been run.

> Also note (owner direction, 2026-09-29): agents must now run on the model their `.claude/agents/*.md`
> file declares, passed explicitly at dispatch. The developer for U1–U3a ran as a named teammate
> without an explicit model and may have run on the session's Opus model rather than its declared
> Sonnet; from now on the model is set explicitly. Detail: `docs/best-practices/agent-coordination.md`,
> *Dispatch on the model the role card declares, passed explicitly*.

> **RESUME HERE — 2026-09-29. M7B wave U1 is DONE — the stored U and wall C in the domain; no shape
> validates yet.** Branch `m7b-u-shaped-rooms` (wave base `0e6d332`), not pushed. Commits, in order,
> all with hooks: S1 schema and wall identity `f1d4813` (also pulls three `apps/web` data arms forward
> from U5 S1 so web stays green: `SHAPE_SHORT_MESSAGE_KEY.U`, `DESIGN_ROOM_LENGTHS.U`,
> `display-order-convergence`); S2 storage bounds `7e3b99d` (`MAX_PLACEMENTS` 186→279,
> `MAX_EMPTY_COLUMNS` 1262→1893, `MAX_COLUMN_EXTENTS` 186→279, `MAX_DESIGN_BYTES` 349,656→523,972; no
> migration arm owed, ADR 0053); S3 wall C's world geometry `54501bb` (α: origin `(W,0,0)`, +Z, front
> −X, yaw −π/2; column keys prefix the wall letter; room width threaded as a number, not `DesignRoom`);
> S4 validation and display `c25e5a4` (the A∩C corner sweep; B and C never corner partners;
> across-room bound `max(depth, wallC)`); QA tests `c45cbdb`; review round 1 fixes `836a4f3` (R1.1
> `widthM` → `roomWidthM`; C1.1 a shared `assertGeneratedOnTwoWalls` helper; R1.2 the one-reader scan
> allows `design.ts` exactly once). Tier **Full** plus security on S2. S3 touched 6 production files,
> over the 5-file limit, named in the plan and recorded in the dispatch.
>
> **QA green, no production defects.** AC1: 18,203 L/straight rooms compared base vs tip, 0 mismatches,
> `kitchen-parts.ts`/`reference/` diff empty. AC2: 13,628 old documents identical. AC6: a
> mirror-equivariance property, 1000 runs, reviewed `mirrorUDesign` utility, sabotage both ways
> confirmed. One `it.fails` pins that wall C does not slide on a depth change (D9), owed by **U2 S3**.
>
> **Reviews:** logic — approve (R1.1, R1.2 fixed; R1.3 notes AC6 ran on arbitrary U documents and a
> restated fixture, not generated U kitchens — re-run on real U shells in **U2-A2**; R1.4 is a
> disagreement, not a bug: the A∩C sweep also fires on L/straight documents where a stray wall-C span
> gets an extra mark-severity finding — AC2 is not at risk; gating on `wallsOf` is optional, recorded,
> not done). Clean-code — approve (C1.1 fixed). Security — pass, three Low/Info findings recorded
> below and in the backlog (91's neighbours, 92–95).
>
> **Coordinator verification at `836a4f3`:** domain 238 files / 5116 tests passed; three-adapter 98 /
> 3642; persistence 33 / 730; web 269 / 4760; `kitchen-parts`/`reference` diff against `0e6d332` is 0
> bytes. `pnpm ci:local` **not yet run** — it runs before the branch's first push.
>
> **Next wave: U2** — the right corner, the U shell, engine limits and depth change (plan § Wave U2).

> **RESUME HERE — 2026-09-29. M7B wave U2 is DONE — the right corner, the U shell, engine limits and
> depth change; still no shape validates in the product.** Branch `m7b-u-shaped-rooms` (wave base
> `8e3cf5c`), not pushed. Commits, in order, all with hooks: S1 the right corner (synthesized L room
> `(W, C)`; wall B relabelled to wall C; X-leg at `W − leftCentre`; `cornerOf`;
> `twoCornersWallAMinimumMm` = 1800) `c14abb4`; S2 the U shell and engine limits (`buildUShellDesign`;
> wall C reuses wall B's tiling plus F7's 100 mm reserve; `ENGINE_ROOM_LIMITS.U` derived;
> `validateRoomInput` gains a U arm; `generateKitchen` refuses a U; the implementer found and fixed a
> 1 mm mid-wall gap for an odd wall A) `065658f`; S3 depth change (`cornerTakingWallsOf`; wall C slides
> the way wall B does) `5e53682`; QA tests `7efbf2b`; review round-1 fixes `7140eee`. Tier **Full**.
>
> **QA green, no production defects.** Oracles: self-mirror through `mirrorUDesign`, 200 samples plus
> about 80 boundary rooms. AC6 byte identity: 18,203 compared, 0 mismatches; old documents 13,628
> identical. **Backlog 94 (R1.3 from U1) is discharged**: AC6's mirror property now runs on real
> `buildUShellDesign` outputs, zero findings, voids mirroring.
>
> **Reviews:** round 1, logic — changes required, all fixed in `7140eee`. **R1.1, High, a real defect
> QA missed:** `cornerOf` reported an approved L's only corner as "right" at wall A ≤ 900 mm, even
> length — customer-reachable (min 900) and U4 would have mirrored it; fixed so any non-U room answers
> "left", with a regression test at 880/900/901. R1.2: `isShapeBuildable` accepted prototype-named
> tags (predates U2), fixed with `Object.hasOwn`. R1.3: two sources of truth for corner-taking walls —
> `WALL_THE_CORNER_IS_TAKEN_FROM` retired from the exports, `ownsTheCorner` and `slideReserveMm` now
> read `cornerTakingWallsOf` (discharges ADR 0132 d7). R1.4: D11 is now an explicit `shape === "U"`
> guard in `runEndPanelSeatM`. R1.5: a comment fix. Clean-code, changes required, fixed in `7140eee`:
> C1.1 one shared `roomForTheRightCorner`; C1.2/C1.3 shorter shell functions; C1.4 one
> `apps/web/tests/support/fabricated-u-policy.ts`. **Round 2 logic review: approve, no findings** — one
> accepted gap, no direct `slideReserveMm` wall-C test because it is private and unreachable, **owed to
> U3** once its composer builds a wall-C run.
>
> **Coordinator verification at `7140eee`:** domain 243 files / 5238 tests (built fresh); three-adapter
> 98 / 3642; persistence 33 / 730; web 269 / 4760; the `kitchen-parts`/`reference` diff against
> `8e3cf5c` is 0 bytes. `pnpm ci:local` **not yet run** — it runs before the branch's first push.
>
> **Next wave: U3** — composing a U across three walls (plan § Wave U3). It waits on no owner answer;
> RQ1–RQ17 are all answered. U3 also owes the direct `slideReserveMm` wall-C test (round-2 review's
> accepted gap).

> **RESUME HERE — 2026-09-29, later the same day. M7B wave U0 is DONE.** Branch
> `m7b-u-shaped-rooms`, created from M7's `m7-room-and-presets` tip at `5462a6c` (M7's PR is not yet
> merged to main; the new branch is not pushed yet). Commits, in order: plan `dd9f63a`; U0 `3e76ea6`
> (census, measurements, ADR 0132 Accepted, owner answers Q-U1–Q-U5 and RQ1–RQ12 recorded in ADR 0108
> Amendment H, ADR 0110 Amendment N, ADR 0104 Amendment C, backlog 91); owner answers RQ13–RQ17
> `5462a6c`. Both docs commits ran with hooks; the hook's build steps passed. Tier **Light**, one logic
> reviewer, no blockers — its minor findings were folded into `3e76ea6` and `5462a6c` directly.
>
> **Branch state (owner ruling, 2026-09-29):** `dd9f63a`, `3e76ea6` and `5462a6c` were made on
> `m7-room-and-presets` before `m7b-u-shaped-rooms` branched from it at `5462a6c`, so the local M7
> branch holds those 3 M7B docs commits above `5fbcad7` (M7's true tip), while origin's
> `m7-room-and-presets` is still at `8e7b59f`. Offered a reset of the local M7 branch to `5fbcad7`,
> **the owner said: "keep like this."** Pushing `m7-room-and-presets` as it stands will carry the M7B
> docs commits into M7's pull request. See `milestones/M7B-u-shaped-rooms.md`, *Branch*.
>
> **Key outcomes** (detail in `milestones/M7B-u-shaped-rooms.md` and ADR 0132): wall C is a world wall,
> and only the four right-corner pieces are drawn in a reflection (α); wall A's approved minimum is
> 2700 mm (1200 mm walkway + 2 × 748); the owner's U composition — fridge on the wider side wall,
> counted from the corner; sink on the back wall; a 10 m large-U threshold; one oven tower; the
> corner-direction toggle is hidden for a U. **No wave now waits on an owner answer.**
>
> **Next wave: U1** — the stored U and wall C; domain; Full tier plus security on S2. S1 was
> dispatched 2026-09-29. See `milestones/M7B-u-shaped-rooms.md` for scope.

> **RESUME HERE — 2026-09-29. M7 is closed.** Its build sequence (`… → 7J → 7K → 7L`) is complete,
> Gate M7-C is withdrawn (ADR 0113), and both decision records the close required now exist: ADR 0131
> (the preset-path deferral past M8) and ADR 0104 Amendment B (Q-7L-1's answer). Full summary: the
> `M7 — Screen 1…` banner near the top of this file. The archived plan is
> `milestones/done/M7-room-and-presets.md`; do not open it except for a historical question.
>
> **Next milestone: M7B — U-shaped rooms**, confirmed by the owner as its own phase between M7 and
> M8 (`milestones/README.md`). ~~No plan is written for it yet — that is the next planning task, not an
> implementation to start from an existing dispatch. Read `milestones/README.md` for the phase
> sequence and cross-cutting rules before drafting it.~~ **Plan written 2026-09-29:
> [`milestones/M7B-u-shaped-rooms.md`](milestones/M7B-u-shaped-rooms.md) — eight waves, U0–U7. Next:
> wave U0** (the census, the measurements the owner questions need, ADR 0132, and putting Q-U1–Q-U5
> to the owner); U0 changes no production file. The preset story (search, evaluation,
> application, the thumbnail rig) is deferred past M8 by ADR 0131 and is not part of M7B.
>
> **Still outstanding, carried from M7 and earlier, none of it blocking M7B's planning:** the runner's
> own CI verdict for several waves (see the M7 table row and earlier RESUME HERE entries below for the
> exact list — one owner-dispatched `workflow_dispatch` of `ci.yml` settles them); the `.env*.local`
> file-layout cleanup the owner asked for after the migration mix-up during 7J (not started); two
> camera-framing follow-ups noted at 7J (not blockers, not scoped to a wave); the desktop-suggestion/
> phone-clause redundancy at 1C flagged during 7L (a UX observation for the owner's eventual judgment).

> **RESUME HERE — 2026-09-24. M7 wave 7I is DONE — mirrored right-hand L; a mirror that works on one
> group.** Commits, in order: plan + ADR 0129 `4ff2d64`; S1 domain `95c5ad4`; S2 adapter `e653efb`;
> S3 stage/URL/copy `bf3716a`; S4 capture + e2e `250efb7`; QA fixes + QA tests `a20085a`; review
> fixes `f653bdf`; comment-only `HEAD` (the commit after `f653bdf`). All with hooks except the plan
> commit (`--no-verify`, docs). Tier **Full**, visual **Yes** (confirmed in the plan).
>
> **What shipped:** the domain gains an optional `room.cornerDirection: "left" | "right"`, absent
> means left, read by exactly one query (`cornerDirectionOf`); generation, commands, columns and the
> body probe stay canonical (left-hand) regardless of direction. The adapter mirrors with one
> primitive, `applyCornerDirection(group, direction)` — a reflection in the group's own local X,
> settable on the scene root (the whole kitchen) or on one structural corner group alone, which is
> what M7B needs for the U shape. Face winding, picking, cameras, lights, the selection outline and
> the overflow mark all follow the reflection; the URL (`direction=right`/`left`), the share view and
> the capture route all carry it end to end.
>
> **QA found four defects and held everything else.** Found: the selection outline was invisible in
> a right-hand scene — `LineMaterial`'s screen-space quads never flip winding under a reflected world
> matrix, unlike a mesh, so a one-sided outline was culled entirely (0 red pixels vs >200 on the left
> twin); fixed with a scoped `side: DoubleSide` exception on the outline material alone, recorded as
> an amendment to ADR 0129 decision 5 rather than a silent departure. The contact blob was not
> re-seated on an in-place direction flip; the capture route's lights were not mirrored; a coverage
> gap in `usePanelView`'s direction wiring got a seam test (the real guard is the e2e). Held: left
> documents byte-identical against `fb7c925` (reference room, 8 policy corners, 60 sampled rooms);
> `kitchen-parts.ts`, `reference/`, the parity test, `measure-built-body.ts` and `generation/`
> unchanged; picking matches canonical over 400 random rays; winding reflected; presets bit-exact
> over 200 rooms; hostile `cornerDirection` values refused or treated as left.
>
> **A pre-existing defect was found and corrected as a side effect of building the mirror, not
> introduced by it: wall-B's side words and width-step note were mirrored wrong in every left-hand
> kitchen.** ADR 0129 decision 8 is amended — the side word and the width note cross on screen iff
> `(wall A and right) or (wall B and left)`, proved by projecting +along through each wall's camera
> preset. This **changes left-hand wall-B wording** going forward; `panel.widthStepNoteRight` is the
> swapped note, not a right-hand-only one. Plan criteria A1 and A15 are corrected in the close-out to
> say so — A1's "left render unchanged" still holds for geometry and storage, A15's "left strings
> unchanged" does not hold on wall B.
>
> **Review** folded two clean-code findings (a shared `reseatHoldingCamera` helper; a shared
> `FRAMES_BEFORE_READY` constant) and, across two rounds, five logic findings — the wall-B side word
> (above), camera held across a flip (new test), `seatObjectOnStage` taking a required `direction`,
> a corrected seam-test comment, and A3's one-reader scan widened to adapter + web `src`.
>
> **Gates:** `pnpm ci:local` at `f653bdf` — `LOCAL CI PASSED — all gates green, safe to push`; e2e
> **452 passed (7.0m), 2 skipped**; persistence **29 / 558 passed | 1 skipped**; three-adapter **95 /
> 3,609**; web **263 / 4,693**. The following commit is comments only.
>
> Full criterion-by-criterion record (7I-A1…A18), QA and review detail:
> [`milestones/done/M7-room-and-presets.md`, *7I close-out —
> 2026-09-24*](milestones/done/M7-room-and-presets.md#7i-close-out--2026-09-24).
>
> **Owner actions for this RESUME HERE:**
> 1. Review the new leaf `panel.widthStepNoteRight` (ro/ru), approved as drafted under ADR 0113.
> 2. **Left-hand kitchens' wall-B side words and width-step note now read the other way** — a
>    correctness fix, visible in existing designs, not a regression from this wave.
> 3. D11 (appliances drawn mirrored on a right-hand L) is recorded with its trigger — not built,
>    per ADR 0118's shape: the trigger is the owner objecting on seeing it.
> 4. Dispatch `ci.yml` when convenient (settles 7T, 7F4b, 7E4, 7E3a, 7E3c, 7E3b and now 7I's runner
>    verdicts in one run) — outstanding since 7E3b, unchanged by this wave.
>
> **Next wave: 7J** (straight kitchens). The owner's Q-7J-1 answer (2026-09-23): **one maximum for
> every kitchen shape (linear, L, U) — 6000 mm — unless 7J's planning shows the fill algorithm
> genuinely needs 6300 mm on a straight wall (instead of a corner cabinet it can fit a full-size
> cabinet); otherwise cap all walls at the same maximum.** Then 7K, 7L.
>
> **RESUME HERE (superseded above, kept for its detail) — 2026-09-23, later still. M7 wave 7E3b is DONE — a design opens only in its owning
> browser.** Commits, in order: plan + ADR 0114 Amendment H `239d87f`; S1 `8095718` (`--no-verify`,
> intermediate — web did not compile until S2); S2 `a401a4a`; S3 `09f9c6e`; S4 `00ea1ec`; QA
> `9960ab5`; S5 addendum + H4/H5 `6fe21b3`; S5a HMAC `3c82aec`; S5b `23161e2` (`--no-verify`, one red
> e2e); S6 addendum + H6 `8ffb3b2`; S6a revert `dd36ab8`; S6b Web Lock `38c37c1`; QA round 2
> `2a07509`; review round 2 fixes `f1e4fc9`. Tier **Full + security** (confirmed in the plan). Doc
> commits `--no-verify`. Security reviewer kept across 7E3a, 7E3c and 7E3b (*Review continuity*).
>
> **What shipped:** `/[locale]/d/{id}` and `GET /api/designs/{id}` now gate on the requesting
> browser's visitor hash matching the row's, one indistinguishable refusal for every other case
> (foreign cookie, no cookie, empty, malformed, unknown id, unowned row). Every `POST /api/designs`
> issues a fresh random visitor value and moves the browser's rows onto it in one transaction
> (ADR 0114 H1), closing backlog 81 (cookie fixation). A save refreshes the visitor cookie only when
> its own value still owns the saved row (H3). Tabs of one browser serialise design creation through
> a Web Lock (`lemnaria:create-design`), so the two-tab create race is closed in the browser rather
> than by a server-side secret (H6).
>
> **The wave's own middle was found wrong and reverted the same day, on the record rather than
> smoothed over.** QA measured the owner's first ruling (*"Rotate on mint"*) losing every earlier
> design in 29 of 30 rounds under two concurrent mints, predicted by the logic reviewer. The owner's
> next ruling, unconditional HMAC rotation, was corrected by the coordinator before being put back to
> the owner — it would have reopened backlog 81 by making the server an oracle. The owner's
> *"Conditional HMAC"* (H4) shipped, and security then found it chainable (SEC-7E3b.5, High): poll for
> the rotation, mint within 10 s, follow the victim indefinitely. The owner's final ruling, *"Web Lock
> + random"* (H6), removed the secret and closed the race client-side instead. **No
> `VISITOR_ROTATION_SECRET` exists in the shipped code and none is needed.**
>
> **SEC-7E3b.8 is resolved at this close-out** (ADR 0114 H6's residual): the 29/30 figure and QA's
> re-measured **15/15 raw concurrent fetches from one value lost earlier designs** are the same defect
> from two entry points; the lock's own 10 s acquire timeout is a second route into that race, not a
> separate one; and the claim that a peer mint slower than 10 s *"has almost certainly failed"* is
> **inference** — a cold Neon retry (0.5 s + 1.5 s backoff) plus a serverless cold start make a
> slow-but-live peer plausible (logic reviewer R2.3).
>
> **Residuals, named and not built, each with an owner:** SEC-7E3b.1 (backlog 88) — an attacker's
> rows planted under a fixated value move into the victim's identity on rotation and can surface as
> their newest design; owner to decide record-or-fix. R2.2 / SEC-7E3b.2 (backlog 89) — the Web Lock
> covers only the mint, so a save racing a rotation can revert the jar to a value owning nothing;
> told to the owner, not fixed (widening the lock would contradict the plan's D2). SEC-7E3b.3
> (backlog 90) — the rotation `UPDATE` has no rate limit, deferred to M8's limiter. Pre-`0005` rows
> are unreadable by anyone (ADR 0114 decision 5's stated consequence); their count on preview or
> production is **unmeasured**.
>
> **Gates:** `pnpm ci:local` at `f1e4fc9` — `LOCAL CI PASSED — all gates green, safe to push`; e2e
> **448 passed (6.5m), 2 skipped**; persistence **29 / 558 passed | 1 skipped**; three-adapter
> **92 / 3,553**; web **260 / 4,653**.
>
> Full criterion-by-criterion record, including §5's criteria and §9's S6-1…S6-6:
> [`milestones/done/M7-room-and-presets.md`, *7E3b close-out —
> 2026-09-23*](milestones/done/M7-room-and-presets.md#7e3b-close-out--2026-09-23).
>
> **Owner actions for this RESUME HERE:**
> 1. Before deploy — preview then production, in order: migration `0005`, migration `0006`, the
>    `design_share_links` grant (unchanged from 7E3c). **No** `VISITOR_ROTATION_SECRET` — the wave
>    that would have needed it was reverted the same day.
> 2. Confirm whether `vercel env add VISITOR_ROTATION_SECRET` was ever run during the reverted
>    window. If it was, ADR 0006's add-only rule means the variable stays, orphaned, until the owner
>    removes it — no agent action.
> 3. Dispatch `ci.yml` (settles 7T, 7F4b, 7E4, 7E3a, 7E3c and now 7E3b's runner verdicts in one run).
> 4. Decide backlog 88 (SEC-7E3b.1): record acceptance, or have resume prefer browser-minted rows.
> 5. Note backlog 89 (R2.2 / SEC-7E3b.2), the save-vs-rotation race — informational, not blocking.
> 6. Review the new leaf `designLoadError.bodyUnavailable` (ro/ru), approved as drafted under
>    ADR 0113 and open to the owner's later wording.
>
> **Next wave: 7I** — mirrored right-hand L, per the recorded order `7I → 7J → 7K → 7L`.
>
> **RESUME HERE (superseded above, kept for its detail) — 2026-09-23, later still. M7 wave 7E3c is DONE — the private share link.**
> Commits, in order: plan + ADR 0114 Amendment G + ADR 0008 note `f59d79b`; S1 `2565e19`; S1 screen
> fix (SEC-7E3c.1/.2) `ffb5484`; S2 `553031d`; S3a `ebb2d1c`; S3b `783a07d`; S4 `a20d577`; S5
> `0cc3e4a`; S6 `2260d44`; QA fixes + QA tests `8fafe82`; review round 1 `c9a2ccd`; review round 2
> `03ffd4a`; screen notes `b39983d`. Tier **Full + security** (confirmed in the plan). All commits
> made with hooks except the plan commit (`--no-verify`, docs only). Security reviewer kept across
> 7E3a, 7E3c and 7E3b (*Review continuity*).
>
> **What shipped:** a 12-character base62, rejection-sampled share token (`ALPHABET = 0-9A-Za-z`,
> four preimages per character), stored only as its SHA-256 hex digest, with one active link per
> design enforced by a partial unique index. `POST /api/designs/{id}/share` issues a link only with
> both the design's write token and the owning visitor cookie, revoking any prior active link in the
> same transaction; `DELETE` revokes; `GET` reports status. Every credential failure answers the
> byte-identical 404 a missing design gives. `/[locale]/s/{token}` renders the design read-only with
> `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow` and `Cache-Control: private,
> no-store`; it holds no design id, no visitor cookie and no write token, sets no cookie but
> `NEXT_LOCALE`, mints nothing and runs no write-access probe. Revocation is immediate: the next
> request after a `DELETE` gets the unavailable response, and a re-issued link works while the
> revoked one never does again. Migration `0006` adds `design_share_links` (token hash PK, `design_id`
> FK `on delete cascade`, `created_at`, `revoked_at`), read back against its own contract.
>
> **The migration screen (`migration-safety.ts`) was the wave's main finding** — it gates unattended
> `deploy.yml` runs. Bypasses found and fixed, each measured (QA against the test DB inside
> rolled-back transactions; security via scratch probes): SEC-7E3c.1 `'--'` inside a string hid a
> following `DELETE` (pre-existing); SEC-7E3c.2 a parenthesised `CREATE TABLE AS SELECT`; QA's Q1
> (High) E-strings, `$`-ending identifiers, nested block comments and tagged dollar quotes, fixed
> **fail-closed** — the screen now refuses any construct it does not model rather than trying to
> parse it; Q2 a second CTAS shape; SEC-7E3c.7 (High) a bare carriage return ends a `--` comment
> under Postgres; SEC-7E3c.8 (High, pre-existing) any DO body mentioning `pg_constraint` was accepted
> including dynamic SQL via `execute`/`format`/`||`; SEC-7E3c.9 `insert … select` and `inherits`;
> SEC-7E3c.10 (High) the new DO template's greedy check capture spanned statements (RLS enable,
> revoke, grant, owner change); SEC-7E3c.11–.14 function calls inside checks/defaults/inline
> add-column checks, comment-split calls inside a DO body, and a qualified-name allowlist. **Security's
> final verdict: the screen approved at `03ffd4a`**, with notes .12–.14 closed at `b39983d`. All
> shipped migrations `0001`–`0006` still pass the screen; no migration's bytes changed. The screen is
> a guard against mistakes, not a hostile committer (the reviewer's framing).
>
> **Other review/QA findings, fixed:** SEC-7E3c.4, `issue()` relied on READ COMMITTED — isolation
> pinned to `isolationLevel: "ReadCommitted"`; L1.1, the share control's error retry always re-issued
> (would silently kill a sent link) — it now retries the operation that failed, labelled by it (new
> leaf `share.retry`, ro *"Încearcă din nou"* / ru *"Повторить"*); L1.2, *"Copiat"* showed before the
> clipboard write resolved — now only on resolve; L1.3, a new e2e share view test; Q3, a refused
> `issue` could revoke the owner's link — test added; Q4, a proxy test asserted against its own
> constant, now literal values. Clean-code: no actionable findings.
>
> **Coordinator rulings, on the record:**
> (a) criterion 10 — a *malformed* token's not-available page differs from an unknown/revoked one
> only in RSC flight-chunk framing (no query, per D6); accepted because the token format is public,
> and unknown vs revoked measured byte-identical on `next start` (QA 10/10). The criterion's wording
> listed malformed tokens; the ruling narrows it. Security upheld.
> (b) trailing-slash `/ro/s/{t}/` gets Next's own headerless 308 before the proxy runs — accepted,
> filed to the backlog. Security upheld.
> (c) the dev-only React *"Cannot update a component while rendering a different component"* warning
> on a client-side transition between two hydrated designs is pre-existing in `HydrateAndConfigure`'s
> render-time hydrate pattern, reproduced there too — filed to the backlog, not observed on `next
> start`.
>
> **QA (Full):** e2e both projects **413 passed, 2 skipped**; the new e2e spec, **12 tests (+
> `--repeat-each=10`, 40 passed on `CI=1`)**; the reported `global-colour` flake did not reproduce
> (2 full runs, 6 repeats, 6-worker stress). Sabotage red/green confirmed on: the `issue` credential
> predicate (both statements), not-found identity, no-id guarantee, no-referrer, the screen's quote
> handling [QA-reported].
>
> **Visual (production build, 390×844 touch, ro+ru):** J1–J5 PASS — create → shown once → *Copiat*;
> reopen → active + re-issue + revoke; a fresh context on `/s/{t}` → 307 → `/ro/s/{t}` 200 read-only,
> no edit/save/depth/Step 1/*"Verifică designul"*; headers measured `referrer-policy: no-referrer`,
> `x-robots-tag: noindex, nofollow`, `cache-control: private, no-store` on the redirect and the page;
> the jar holds only `NEXT_LOCALE`; no design id in the HTML; re-issue kills the old link, revoke
> kills the new one on the next request (*"Nu am putut deschide acest link"*). **J6 PARTIAL:** a
> non-owner's `/d/{id}` has no share section, verified; the never-saved-design case is unreachable via
> UI and covered by the DOM test only. Desktop spot-check not done. Evidence in
> `apps/web/testing-reports/7e3c/` (gitignored). Test-DB rows: `qYzuOaa-oNtXkuZD3Z2nG` (3 tokens, all
> revoked), `7-A1RdjKcCcmFZs_nsyq1`.
>
> **Incident, recorded plainly:** during visual setup the verify agent mis-parsed `.env.test.local`
> with shell `cut`; the app's error handler printed the **test database connection string** once to a
> local log file and to the agent's tool output. The agent deleted the log and switched to
> `loadEnvLocal()`. It is the allowlisted test DB, not production. Whether to rotate its credential is
> the owner's call — resources are add-only, and agents do not rotate them.
>
> **`pnpm ci:local` at `b39983d`:** `LOCAL CI PASSED — all gates green, safe to push.` — e2e **414
> passed (5.9 m), 2 skipped**; persistence **29 files / 535 passed | 1 skipped** (D9's conditional
> grant test, skipped by design because the table doesn't exist on the `DATABASE_URL` database);
> three-adapter **92 / 3,553**; web **255 / 4,608** [measured].
>
> **New backlog entries** (`docs/backlog/open.md`, `docs/BACKLOG.md` index) — 82–87: the trailing-slash
> 308 (ruling b); the render-time hydrate warning (ruling c); SEC-7E3c.5, the platform's own error
> logger may print a Postgres `detail` carrying a token hash on a PK collision (our own log lines are
> clean); SEC-7E3c.3, optional hardening — `GRANT UPDATE (revoked_at)` instead of table-wide `UPDATE`;
> criterion 9's leak scan did not exercise a camera preset (L1.5); visual J6's never-saved-design case,
> unreachable via UI, covered by the DOM test only.
>
> **Owner actions for this RESUME HERE:**
> 1. **Preview then production:** apply `0005` and `0006` (ledger 1–4 → 1–6), then `GRANT SELECT,
>    INSERT, UPDATE ON TABLE public.design_share_links TO app_designs;`, and read both back —
>    **before** deploying. Without them every mint/resume (`0005`) and every share operation (`0006` +
>    the grant) answers 500. After the grant, D9's conditional test stops skipping and must go green.
> 2. Dispatch `ci.yml` (settles 7E4, 7E3a, 7E3c, 7T and 7F4b runner verdicts in one run).
> 3. Decide backlog 81 (SEC-7E3a.1) before 7E3b starts.
> 4. Decide whether to rotate the test DB credential, per the incident above.
> 5. Review the 13 new share strings (ro/ru) — the 12 from D10 plus `share.retry`.
>
> Full criterion-by-criterion close-out:
> [`milestones/done/M7-room-and-presets.md`, *7E3c close-out —
> 2026-09-23*](milestones/done/M7-room-and-presets.md#7e3c-close-out--2026-09-23).
> [ADR 0114](decisions/0114-a-visitor-is-a-host-only-httponly-secret-and-a-design-link-opens-only-in-its-own-browser.md)
> Amendment G now carries this wave's commit hashes.
>
> **Next wave: 7E3b** — a design opens only in its owning browser, Full tier plus security, gated by
> the backlog-81 decision above.
>
> **Push is pending at the time of writing; the coordinator pushes after this record.**

> **RESUME HERE (superseded above, kept for its detail) — 2026-09-23, later the same day. M7 wave
> 7E3a is DONE.** Commits, in order: plan +
> ADR 0114 Amendment F `046755e`; S1 `ca5d975`; S1 security fixes `49c4672`; S2 `1619715`; S3
> `15e18df`; S4 `e2d95ef`; QA tests `0d53a06`; review round 1 fixes `1ae9f32`. Tier **Full +
> security** (confirmed in the plan). Every commit made with hooks (no `--no-verify`). Security
> reviewer kept across 7E3a, 7E3c and 7E3b (*Review continuity*). **Push is pending at the time of
> writing; the coordinator pushes after this record.**
>
> **What shipped:** the `__Host-lemnaria_visitor` cookie (`Path=/`, `Max-Age=2592000`, `Secure`,
> `HttpOnly`, `SameSite=lax`, no `Domain`) is minted on the first successful mutation, reused across
> mints, refreshed on every successful save and cleared when it matches nothing. `/[locale]` and
> `/[locale]/configurator/configure` are now Route Handlers, `GET` only, resolving through one shared
> resume handler (`export { resumeVisitorRoute as GET }`) that answers a relative `307` — to the
> owner's design at `/{l}/d/{id}`, or to room, with `Cache-Control: private, no-store` and CSP on
> every hop. Migration `0005` adds `designs.visitor_hash` (nullable, `sha256hex`-checked) and its
> index; cross-site mint attempts (`Sec-Fetch-Site` not `same-origin`, or a foreign `Origin`) are
> refused with 403, no cookie and no `mint` call.
>
> **Incident, recorded plainly:** during S1 the implementer ran
> `packages/persistence/tests/migrate.test.ts` believing it non-live; `vitest.config.ts`'s
> `loadEnvLocal()` loads `TEST_DATABASE_URL`, so `0005` was applied to the **test database**
> (`lemn-conf-v2-staging`, ADR 0006's destructive target) before the security mini-gate read the SQL.
> The reviewer then required two header-comment edits (a false "re-runs every file" claim, an
> unverified "five production rows" claim) and a restore round-trip test. The test DB ledger was
> repaired with `forgetAppliedMigrations([5])` + `runMigrations` — checksum `26df252d…` →
> `822cba5d…`, no `MigrationChecksumMismatchError` [implementer-reported]. **No preview or production
> database has run `0005`.** Lesson: every persistence Vitest file is live in a checkout with
> `.env.test.local`; "non-live" must be established by the file's gate, not its describe block.
>
> **QA (Full):** no production defect found. 3 new web test files (39 + 50 Vitest, 13 e2e) plus live
> repository/backup tests. Measured: Chromium **does** store a Lax cookie from a cross-site
> top-level-navigation `POST` response — D6's guard is load-bearing (guard off → 201 and jar
> replaced; guard on → 403, jar unchanged). Sabotage red/green confirmed: `clearVisitorCookie` →
> `cookies.delete` (red in browser and Vitest), `secure: false` (red), the D6 guard disabled (red)
> [QA-reported].
>
> **Review:** clean-code, no must-fix (the shared resume handler above was C1.1's fix). Logic, no
> production defect — four findings fixed: L1.1, `SET LOCAL enable_seqscan` moved inside its own
> `sql.transaction`; L1.2, `configure-screen-single-mount.test.ts` now guards `<ConfigureScreen`
> mounting only in `hydrate-and-configure.tsx` (sabotage red); L1.4, CSP asserted on the found branch
> and both hops of unprefixed `/` and `/configurator/configure`, ro and ru; L1.7, the contact back
> link is `prefetch={false}`. **L1.6, coordinator's ruling, recorded not changed:** an empty
> `__Host-lemnaria_visitor=` value is treated as absent (no clear, no query) — this cannot arise
> since the server never sets an empty value with `Max-Age > 0`.
>
> **Two items filed to the backlog, not fixed here** — see
> [`docs/backlog/open.md`](backlog/open.md) entries 80–81 and the index: **L1.3**, the store's
> mint-on-first-command branch (ADR 0010's path) has no reaching route since 7E3a and needs its own
> dated retirement record; **SEC-7E3a.1**, gates 7E3b — a same-host script can plant a well-formed
> non-`HttpOnly` visitor value in a fresh browser and the next mint adopts it (D1 reuse), harmless
> under 7E3a but durable read access under 7E3b. **Must be decided before 7E3b ships.** The security
> reviewer's SEC-7E3a.2/.3 are notes, not blockers: D6 is acceptable as designed; a resume miss
> clears the cookie permanently, so a pre-`0005` restore or a wrong-database branch would orphan a
> returning visitor (the restore runbook covers this).
>
> **Visual (Light), 390 × 844, ro/ru + a desktop spot-check, against the test database at
> `1ae9f32`:** five journeys PASS — fresh `/` → Step 1 → editor; resume via `/`,
> `/ro/configurator/configure`, `/ru`; most-recent-wins after an edit plus a second mint; the contact
> back link resumes; cleared cookies land on Step 1 with no error page. Evidence in
> `testing-reports/7e3a/` (gitignored). Rows created in the test database: `aHY5Soe9q6one_l50692K`,
> `20uXjLpCk6Gli7zrzoKSZ`, `EMDHPB7Z37Z5TXJAIw2cg`. **Not verified:** WebKit, Firefox, a real device.
>
> **`pnpm ci:local` at `1ae9f32`:** `LOCAL CI PASSED — all gates green, safe to push.` — e2e **400
> passed (5.6 m), 2 skipped** (pre-existing); persistence 27 / 437; three-adapter 92 / 3,553; web
> 246 / 4,502 [measured].
>
> **The runner's own CI verdict is outstanding**, same structural gap as 7T, 7F4b and 7E4 — needs
> the owner's `workflow_dispatch` of `ci.yml` on `m7-room-and-presets` (the same run settles 7E4, 7T
> and 7F4b too). **Note: CI's e2e run will run against the shared test database, which already has
> `0005` applied — from the incident above, not from a deploy.**
>
> **Owner actions, prominently, because the first blocks a deploy:**
> 1. **Apply migration `0005` to `lemn-conf-v2-preview`, then production**, through `deploy.yml` or
>    `migrate` + `migrate:status` (ledger 1–4 → 1–5), **before this branch deploys** — until then
>    local `pnpm dev` (which points at preview, ADR 0054) answers 500 on every mint and every
>    cookie-carrying resume.
> 2. Dispatch `ci.yml`.
> 3. Decide SEC-7E3a.1 (backlog) before 7E3b ships.
>
> Full criterion-by-criterion close-out:
> [`milestones/done/M7-room-and-presets.md`, *7E3a close-out —
> 2026-09-23*](milestones/done/M7-room-and-presets.md#7e3a-close-out--2026-09-23).
> [ADR 0114](decisions/0114-a-visitor-is-a-host-only-httponly-secret-and-a-design-link-opens-only-in-its-own-browser.md)
> Amendment F now carries this wave's commit hashes, and records — per the security reviewer — that
> decision 5 (a design opens only in its owning browser) is **not yet enforced**; that is 7E3b.
>
> **Next wave: 7E3c** — the private share link (create, revoke, re-issue; `/[locale]/s/{token}`),
> Full tier plus security, visual **Yes**. Then **7E3b**.

> **RESUME HERE (superseded above, kept for its detail) — 2026-09-23. M7 wave 7E4 is DONE.** Commits, in order: plan `4d65a6f`; S1
> `64e8894`; S1 QA spec `99fd679`; S2 + Q1/Q3 `740142b`; S3 `d00212a`; QA round 2 fixes (Q5–Q7)
> `708d3b8`; review round 1 fixes `734a5e3`; review round 2 fixes `1b512bb`. Tier **Light** —
> adversarial QA ×2 rounds, one combined reviewer ×2 rounds, no visual pass. Every commit made with
> hooks (no `--no-verify`). **Push is pending at the time of writing; the coordinator pushes after
> this record.**
>
> **What shipped:** the e2e suite and its tooling stop opening `/configurator/configure` as a test
> origin. `rtk proxy git grep -nE '(^|[^p])/configurator/configure' -- apps/web/tests/e2e
> apps/web/playwright.config.ts apps/web/scripts packages/three-adapter/tests` prints only
> `configure-route.e2e.spec.ts:12` and `:20` [measured at `d00212a`; reviewer re-ran at `708d3b8`].
> Every other remaining spec opens a seeded `/d/{id}` via `mintSeededDesign`. `playwright test
> --list` mobile went **274 tests / 31 files → 283 / 33** (desktop unchanged, 84 / 9); the only title
> removed against the base was the planned rename of `locale-routing.qa`'s "localized roots and all
> five customer entrypoints are real runtime routes" [measured]. **Criterion 2's letter is met only
> with one recorded exception, by the coordinator's own ruling (Q6):** per-file `expect` counts fell
> in eight files where unfailable `not.toBe("")` padding and pure duplicates of
> `waitForFirstSave`'s own check were removed, each still enforced by `mintSeededDesign` /
> `waitForFirstSave`'s named throws. `apps/web/src` and `packages/*/src` carry an empty diff
> [implementer + QA reported; reviewer confirmed by reading]; `scripts/verify-surfaces.mjs` is
> deleted, per the plan's D4. New QA spec `seeded-design.qa.e2e.spec.ts` (8 tests) proves distinct
> minted ids, teardown after a failing test, deep equality to `KITCHEN_L_DESIGN`, cookie
> `Path`/`HttpOnly` in the browser jar, no return while `checking`, and a named throw on a foreign
> design; sabotage reproduced red/green both directions [QA-reported].
>
> **Defects found and fixed:** Q5 — editor-rail's delete test stayed green with every PUT/PATCH
> forced to 500 (fixed; sabotage now red). Review round 1 — the S3 migration had dropped
> `SCENE_SETTLE_MS` waits before absence/pixel checks in `overflow-mark`, `global-settings-apply`
> (×4), `global-settings-centred.desktop` (×2) and `global-colour` (×7); restored. Probe-wait logic
> deduplicated into one helper, `openDesignAndAwaitAccessProbe`. `mintSeededDesign` now deletes its
> row before throwing on a malformed 201 response.
>
> **`pnpm ci:local` at `1b512bb`:** `LOCAL CI PASSED — all gates green, safe to push.` — e2e **365
> passed (5.2 m), 2 skipped** (the pre-existing `kitchen-stage` skip and the `global-settings-apply`
> fixme); persistence 27 files / 419 tests; three-adapter 92 / 3,553; web 242 / 4,379 [measured]. No
> local slowdown against 7F2's 5.9 m / 320 tests for a larger suite (365 tests), so the runner's own
> timing is untested rather than at risk on current evidence. **Criterion 6's readiness-probe check
> was met** (`capture:fidelity` after `pnpm build` wrote 9 shots, polling `/ro/d/e2e-readiness-probe`
> [implementer-reported]); **the "no compile on first `/d/{id}`" sub-check was not measured — said
> plainly, not implied passed.**
>
> **Criterion 8 (the runner's verdict) is outstanding**, same structural gap as 7T's criteria 1/18
> and 7F4b's criterion 44: it needs the owner's `workflow_dispatch` of `ci.yml` on
> `m7-room-and-presets`; one run settles all three.
>
> **Found by QA, not fixed — the owner's call under ADR 0006 (resources are add-only):** 16 rows
> leaked in the test database from 2026-09-22 runs, minted before S1 by configure-route specs that
> stored through the design store without registering deletion. The wave itself closes the leak — a
> full run after S3 left 0 rows. Filed as
> [`docs/backlog/open.md` entry 79](backlog/open.md) rather than fixed in place.
>
> Full criterion-by-criterion close-out:
> [`milestones/done/M7-room-and-presets.md`, *7E4 close-out —
> 2026-09-23*](milestones/done/M7-room-and-presets.md#7e4-close-out--2026-09-23).
> [ADR 0111](decisions/0111-step-1-creates-the-design-through-the-existing-mint-then-save-and-the-room-entry-lives-in-the-url.md)
> A3 is corrected in place — its "34 `goto` calls" figure was stale; the coordinator measured **47
> lines in 34 files** — and now records the durable rule this wave leaves behind: e2e opens a
> seeded `/d/{id}` via the fixture, and the editor route is not a test origin.
>
> **Next wave: 7E3a** — visitor identity (`__Host-` cookie, visitor-hash migration, server-side
> resume), Full tier plus a security pass, per the recorded order `7E4 → 7E3a → 7E3c → 7E3b → 7I →
> 7J → 7K → 7L`. It also inherits the Vitest/production route references D2 left to it.

> **RESUME HERE (superseded above, kept for its detail) — 2026-09-22. M7 wave 7T is DONE but for the owner's CI run.** Commits, in order:
> S1 `5c1a6aa` (2026-09-16, shipped earlier, record gap closed 2026-09-22); plan (S2/S3 re-plan, the
> 7F3 deferral, Q-7J-1) `a67dcb8`; T-J5 Amendment A `4342f31`; S2b `092d583`; S2c pieces `b3a4570`
> (the slow-walk fix and the timer tolerance) and `3a10c50`; S3 `4a51f18`. HEAD `4a51f18` on
> `m7-room-and-presets`; origin is at `ea8b11e`, so `a67dcb8`…`4a51f18` are unpushed — **the
> coordinator pushes after this record.** **Gates (coordinator, doc-quoted):** `pnpm check` before
> every commit; at `4a51f18` — domain 228 files / 4,866 tests, persistence 27 / 419, three-adapter
> 92 / 3,553, web 242 / 4,379. **A process error is on the record, not smoothed over: `092d583` was
> committed while `pnpm check` was red**, on the pre-existing slow-walk timeout that `b3a4570` then
> fixed. Full close-out, criterion-by-criterion with evidence tiers:
> [`milestones/done/M7-room-and-presets.md`, *7T close-out —
> 2026-09-22*](milestones/done/M7-room-and-presets.md#7t-close-out--2026-09-22). New record:
> [ADR 0128](decisions/0128-live-persistence-suites-serialise-through-a-declared-transaction-scoped-readers-writer-lock.md)
> lifts the wave's lock, key and census rulings out of milestone prose, because 7P1's preset suites
> inherit the lock next.
>
> **What the wave repaired:** five live persistence suites gated themselves on `DATABASE_URL`, which
> `ci.yml` never sets, so they reported green without ever executing. They now gate on
> `TEST_DATABASE_URL` and serialise through a declared, per-file, transaction-scoped readers–writer
> lock, so two runners against the shared test database can no longer corrupt each other's migration
> state (BACKLOG 69, discharged).
>
> **The wave is complete but for the owner's `workflow_dispatch` run of `ci.yml` on this branch.**
> Criteria 8, 15 and 19 were re-measured by the coordinator at the closing tree `4a51f18` and are met
> — the skip counts (13 CI-shaped, 8 announce lines with both variables unset), the `expect(`/title
> diff (zero removed either way, the one removed line being a precondition swap, not a title), and the
> empty production-source diff. **Criteria 1 and 18 remain owed to that CI run**, plainly, not
> claimed — the three T4 suites' names appearing as run rather than skipped in a job log, and the full
> job-log verdict with every resolving file's CI hold duration. **That single CI run also settles
> 7F4b's outstanding criterion 44** ("CI is the verdict"), the same structural gap: no push to
> `m7-room-and-presets` has ever triggered `ci.yml`.
>
> **Next: 7E4** (e2e and tooling off `/configurator/configure`), per the order recorded in the 7F2
> RESUME HERE entry below and the wave table's *Recommended order* note — the preset story (7P1, 7P2,
> 7G, 7B, 7C) and 7F3 sit past M8, and 7T was the earliest unfinished wave ahead of them.

> **RESUME HERE (superseded above, kept for its detail) — 2026-09-22. M7 wave 7F2 is DONE.** Commits, in order: S1 `731a338`; S1b
> `3bbbde8`; S2 `c4f59f3`; S3 `f4f775d`; S3b plan `518b7db`; S3b `c8bdc5e`; S4 `20381e7`; S5
> `9aad164`; S5b `22279b6`. HEAD `22279b6` on `m7-room-and-presets`. **Gates (coordinator,
> doc-quoted):** `pnpm check` before every commit; at `22279b6` — domain 228 files / 4,866 tests,
> persistence 20 / 282, three-adapter 92 / 3,553, web 242 / 4,379. `pnpm ci:local` at `9aad164`:
> `LOCAL CI PASSED — all gates green, safe to push.` (format, lint, typecheck, test, e2e 320 passed
> in 5.9 m, build, boundary, lockfile, SCA all PASS); pushed, local and origin matched at `9aad164`
> at dispatch time — `22279b6` (S5b) was not yet pushed and the coordinator pushes after this
> record. **Visual gate at `22279b6`** (production build, 390×844, touch, ro and ru, emulated
> Chromium): PASS on the eight criterion-14 witnesses, S1b-11, the S2 ru label, S3 timing (reason
> at 403–407 ms, cleared 1 ms after the fix), S5b help-tap and Tab, and the full journey to the
> editor; 136 screenshots in `testing-reports/7f2/` (gitignored); two preview-database design rows
> written by the journeys (`v1n9mXWMnGM7XJ3uHwLRd`, `FkBE4FQMFKGSVPxKJYMan`); console unchanged; not
> verified — a real device or keypad, WebKit, screen-reader output, 1F's own screen; captured, not
> judged — a mid-typing wall draws a red sliver under mm entry (backlog 78). Full close-out:
> [`milestones/done/M7-room-and-presets.md`, *7F2 close-out —
> 2026-09-22*](milestones/done/M7-room-and-presets.md#7f2-close-out--2026-09-22). New record:
> [ADR 0127](decisions/0127-step-1s-url-follows-the-typed-room-and-a-late-echo-is-still-ours.md)
> lifts the 7F1-D45 convergence rule out of milestone prose and folds in S3b's late-echo fix. Seven
> new backlog entries opened, 72–78 (`BACKLOG.md`). **Next (coordinator's ruling, 2026-09-22): the rest of wave 7T
> — S2 + S3, the live persistence suites run everywhere and two runners on the test database can no
> longer corrupt each other (discharges BACKLOG 69).** Plan: [`milestones/done/M7-room-and-presets.md`,
> *7T S2/S3 — the plan, 2026-09-22*](milestones/done/M7-room-and-presets.md#7t-s2s3--the-plan-2026-09-22).
> Full tier, not visual, no owner question gates a slice; **S2a (a probe, no committed code) is
> dispatchable once no other gate is running against `lemn-conf-v2-staging`**; S3 waits on the
> coordinator's C-7T-1; the CI verdict at the end needs the owner to dispatch `ci.yml` on this branch
> (which also settles 7F4b criterion 44). 7T S1 shipped at `5c1a6aa` (2026-09-16) — the record gap is
> closed in the wave table and the 7T section. **Same ruling:** 7F3 defers past M8 with 7B/7C (its
> *Continuă* obligation was already met by 7F4), so **7E4 is the first product wave after 7T**; and
> 7J's row now carries owner question Q-7J-1 (does the 6000 mm ruling cover a straight wall —
> recommended yes), which does not gate 7T.

> **RESUME HERE (superseded above, kept for its detail) — 2026-09-21, later still. M7 wave 7D5b is DONE and pushed; 7F2 is next.** Commits,
> in order: plan + Amendment M `acb7b6f`; S0 `c0018ef`; S0b `4e88ae0`; S1 `f116b1c`; S2 `09cea46`; SW
> `f6e3730` (pushed, local and origin verified matching); the W7 fix committed just after `f6e3730`
> and pushed with the close-out. Gates at `f6e3730`, run by the coordinator: `pnpm check` — domain
> 228 / 4,866, persistence 20 / 282, three-adapter 92 / 3,553, web 220 / 3,401; `pnpm ci:local` —
> `LOCAL CI PASSED — all gates green, safe to push.`, e2e 208 passed in 5.6 minutes, build, boundary,
> lockfile and SCA all PASS; pre-push hook passed. Final composition (approved L, 10 mm, three
> ceilings): a dishwasher in **196,621** placed kitchens (M1 141,261; (e) 24,160; (b) 18,200; (d)
> 2,600; (c) 10,400), **48,590** without one; **156,886** oven-tower rooms; **367,428** columns;
> **173,691** bottles; **92,446** pan drawers; **5,725** threshold drawers. Every room has ≥ 1 oven;
> `minimumMet` / `dropped` / core-wall changes are **0**. S0b changed **5,260** rooms; the reference
> room ends `hob-2drawer · tower · 260 mm bare`; J6 is reversed. Owner rulings (Q-DW1/2/3, the drawer
> beside the sink, tower-over-bottle narrowed, at least one oven, the tower as a last resort only
> with the hob's oven, across-the-corner) and coordinator rulings (M10 precedence, the fallback
> reading, the W7 remedy) are all in [ADR 0110 Amendment M](decisions/0110-generation-inserts-through-the-command-path-and-the-corner-is-structural-data.md#amendment-m--2026-09-21-wave-7d5b-the-dishwasher-and-the-oven-principle)
> (M1–M16). Two defects were found and fixed before commit: S2's (d) cost a door cabinet on 1,356
> declared runs (M14); S1 left an unreachable drawer guard (removed). **Visual gate, production
> build, 390 × 844, touch: all seven witness rooms PASS.** One defect found in that gate — **W7**: in
> ru, the sixth row plus wrapped rows pushed the 1F rule paragraph under the fixed footer,
> unreachable by scroll. Fixed by making `.composeBody` scroll vertically only, footer fixed
> (applies the owner's Q-7F2-2 remedy as a coordinator ruling); re-verified reachable, ro and the
> reference room unchanged, no horizontal scroll. Stated limits: the kit has no open-door state, so
> M13's corner-door judgement is on closed geometry (derived clearances recorded for the owner's
> information only); the editor was not run in ru for rooms 4–6; no real device. About 18 dev-database
> design rows were left by the visual runs. Obligations carried forward: `.dimensionsBody` (frame
> 1B/1C) still clips — that is 7F2's; the *Vedere generală* chip's no-op re-tap is filed in
> `docs/BACKLOG.md`. Full close-out: [`milestones/done/M7-room-and-presets.md`, *7D5b close-out —
> 2026-09-21*](milestones/done/M7-room-and-presets.md#7d5b-close-out--2026-09-21). **Next: wave 7F2 — 1C
> validation state, shape refusal, the wall marked red — see
> [`milestones/done/M7-room-and-presets.md`, *Wave 7F2 — the plan*](milestones/done/M7-room-and-presets.md#wave-7f2--the-plan-2026-09-21).
> All owner and coordinator questions are answered (Q-7F2-1…4 = (a); C-7F2-1/2/3 ruled); S0 is
> dispatchable.**

> **RESUME HERE (superseded above, kept for its detail) — 2026-09-21. M7 wave 7D5 is DONE and pushed.** Commits: S1 `c67b4ee` (bottle
> cabinet), S2 `17df3f5` (pan-drawer cabinet), S3 `dd7a25b` (threshold drawer). Local and origin
> both at `dd7a25b`, source-verified with `git rev-parse` after `git fetch`. `pnpm check` passed —
> domain 221 files / 4,673 tests, persistence 20 / 282, three-adapter 92 / 3,546, web 218 / 3,316;
> format, lint and typecheck green. `pnpm ci:local` printed `LOCAL CI PASSED — all gates green,
> safe to push`, every gate PASS (format, lint, typecheck, test, e2e 208 passed / 2 skipped in
> 5.7 minutes, build, boundary, lockfile, SCA); e2e ran against `next dev`, not a production build,
> as on every prior wave here. The pre-push hook passed.
>
> **A coordinator process error is on the record, not smoothed over** (ADR 0110 L7): S1 and S2 were
> each committed after running only the domain suite; three-adapter was red at both commits (1 test
> at S1, 4 more at S2) and was restated in S3. Neither red commit was pushed.
>
> **Owner rulings this wave** (ADR 0110 Amendments J, K, L): Q-H6 = A, positional placement (J1);
> Q-H6a/b/c, the pan drawer's priority (K1/K2/K4); Q-H5 = add a third drawer after the hob (L1), the
> bottle gives way to it only in the narrow-kitchen shape named (L2), at most one tall column (L3).
> **Final measured composition** (approved L, 10 mm / 2600 mm): 245,211 placed, unchanged throughout;
> bottle 178,491; pan drawer 92,446; threshold drawer 15,795; tall-column losses (3 → 2) 9,600, all
> in threshold-drawer rooms; 0 `minimumMet` / `dropped` / core-wall differences vs pre-wave.
>
> **Visual gate** (production build, 390 × 844, touch): all six witness rooms PASS — no overlaps,
> gaps, corner clashes or new console errors. Screenshots in `testing-reports/7d5/` (gitignored).
> Not verified: open animations, the tall-column count read visually (only from the saved design),
> ru for rooms 2–6, editing.
>
> **Three items are open, none blocking:** an owner question on the reference room's bare 560 mm
> floor-to-ceiling gap after the bottle cabinet (product concern, not a defect — consistent with
> J6/J7); Q-DW1, still open for wave 7D5b (Q-DW2 = dishwasher first, Q-DW3 = converted + 1F row are
> answered); and the ru editor title truncation ("Конфигур…") plus hint wrap, a side note not this
> wave's scope. Full detail: the milestone's *7D5 close-out — 2026-09-21*.
>
> **Next: wave 7D5b — the sink-adjacent dishwasher conversion**, lifted whole out of 7D5 (S5). Its
> plan is being finalised. **After it: 7F2** — 1C validation state, which remains the owner of the
> live 1C validation state per the 7D7 entry below.
>
> **Record gap found while closing 7D5, left open rather than resolved here:** wave **7T**'s slice 1
> shipped at `5c1a6aa` on 2026-09-16 per the milestone's own 7T section, but neither this file nor
> the wave table recorded it as shipped until this pass's M7-row correction above. Not verified
> against `git log` by this pass — flagged as a gap, not claimed as fact beyond what the milestone
> text itself states.

> **RESUME HERE (superseded above, kept for its detail) — 2026-09-19. M7 wave 7D7 is DONE through local gate follow-up `a9bad6b`.** Commits: plan
> `552cd74`; S1 `f861306`; S2 `6311f65`; S3a `009ab05`; S3b `49627f9`; S4 `8618129`; exhaustive
> oven-sweep timeout follow-up `5c1cd33`; exhaustive shell-sweep timeout follow-up `a9bad6b`. The
> four corner builders now draw their recorded widths;
> generation authors the largest even room-fitting widths and centres at 600 mm; 600 → 700 keeps
> those widths frozen while applying ADR 0089's slide. The reference room remains 900 / 320 / 570,
> the engine's shell floor is 880 / 880, and ADR 0125 keeps the customer-approved minima at
> 900 / 1000. S5 was cancelled and no approved policy literal moved.
>
> **Evidence:** final `pnpm check` passed — domain **4,570**, persistence **282**, three-adapter
> **3,536**, web **3,316** — after `5c1cd33` raised only the exhaustive oven sweep's timeout from 5 s
> to 10 s. Full QA, review, the 24-shot production visual gate and its precise 880 × 880 post-depth
> containment limitation are recorded in the milestone's *7D7 close-out — 2026-09-19*.
> **`pnpm ci:local` passed every gate: 208 E2E passed / 2 skipped, the production build generated
> 11 pages, boundaries and lockfile passed, and the audit found no known vulnerabilities. The first
> pre-push repeat later timed out only the exhaustive shell sweep at
> 5.019 s against 5 s; `a9bad6b` raises that test's budget to 10 s without changing its assertions
> or sample set, and the focused file passed 52/52. **The subsequent push completed; source-verified
> local and origin both at `7f95421`.**
>
> **The milestone stays open. Next: wave 7D5** — the drawer group astride the hob and bottle cabinet
> plan already recorded in the active milestone. **Corrected by the 2026-09-19 current-HEAD plan
> reconciliation:** capture the pre-width recording, then S1 is dispatchable; S2 needs Q-H6's A/C
> answer, and S3 needs Q-H5 after S1/S2 are re-measured. The dishwasher is recommended for 7D5b.
> 7F2 is also planned and
> remains the owner of the live 1C validation state. The two non-blocking corner questions remain Q-7D7-3
> (carousel policy) and Q-A′.2 (whether the customer may resize a generated corner); 7D7 changes
> neither. The misleading `WALL_MINIMUM_MARGIN_OWED_ON_Q_K1_MM` name remains an unowned cleanup.

> **RESUME HERE (superseded above, kept for its detail) — 2026-09-17, later still. M7 wave 7F4b is DONE**, resolving the wave-table defect
> open since 2026-09-15 (the row carried no DONE marker while the coordinator reported it shipped).
> **Reconciled against `git log`: 7F4b shipped 2026-09-15**, across `9bb222b` (the hand-off — one
> attempt, one row, navigation after the write; nine deliberate breaks, each reddening its own test; a
> live defect found where both 7F4a DOM suites opened real sockets to `localhost:3000`), `b91cb25`
> (adversarial QA, no defect found in the hand-off), `e2f24dc` (the save-failed notice becomes a live
> region; a false contract line corrected), `ef83393` (the run token stops sharing a lifetime with the
> mount — a latent defect the review found and the implementer measured with React 19.2's `Activity`;
> `HandoffStatus` gains `saved`). Reported gates at `ef83393`: web **214 files / 3,227 tests**,
> three-adapter **78 / 3,071**; lint and whole-tree `format:check` green. **All four commit messages
> and hashes are relayed from the coordinator** — this pass has no shell and could not run `git log`
> itself.
>
> **The journey (criterion 44) PASSES its first-ever visual gate run, 2026-09-17, production build,
> 390 × 844, touch, both locales.** Step 1 → În L → 3,6 / 2,4 / 2,6 → *Continuă* → 1F (first paint
> 23 ms, rows 117 ms, all five *inclus* ~159 ms) → footer *Se compune…* → self-navigates to
> `/ro/d/{id}` (1,274 ms cold, 357–365 ms warm) → editor draws the typed room, read-back document
> `room 3600×2400×2600`, `presetId: null`, placements on walls A and B → *‹ Cameră* returns to Step 1
> with 3,60 / 2,40 / 2,60 refilled. Also passes at wave 7A3's 6,0 × 6,0 maximum and in **ru**. Failure
> paths (a failed `POST`, a failed `PUT`) keep the customer in 1F with a retry control that reuses the
> same attempt — `POST` count stays 1. **Criteria 42 and the stronger half of criterion 43 could not
> be verified from a browser** — component-covered only, per the plan's own tags. Full
> criterion-by-criterion record: `milestones/done/M7-room-and-presets.md`'s *7F4b close-out — 2026-09-17*.
>
> **Criterion 44's own "CI is the verdict" is NOT met, and this is recorded plainly rather than
> softened.** `.github/workflows/ci.yml` runs on pull requests to `main`, pushes to `main`, and manual
> `workflow_dispatch` only — no push to `m7-room-and-presets` has ever triggered it
> (`gh run list --branch m7-room-and-presets` empty against 36 runs overall). The coordinator's attempt
> to dispatch it by hand failed, **HTTP 403, token not authorised**. **The owner has agreed to trigger
> the `ci` workflow by hand from the Actions tab, 2026-09-17; the verdict is outstanding until that run
> completes.** See *What is open right now* for this and for a related, separately-found defect:
> **`main` itself has been red since the 2026-09-11 M6B merge** (`34580253814`, two `e2e (desktop)`
> specs), unrecorded until this pass, and overlapping the two specs wave 7H reported as one-off flakes.
>
> **Owner ruling recorded, 2026-09-17: a returning customer resumes by visitor identity, not by a new
> 1F state.** Asked what 1F should show when the write succeeded but the customer had already left, the
> owner answered: *"Just load the kitchen based on url that include the user id, taken from browser
> cookie or if is registered from user profile."* **No work is owed by 7F4b.** The mechanism is wave
> **7E3a** (the `__Host-` visitor cookie, the visitor-hash column, server-side resume); the
> registered-user half is beyond M7. **Recorded by the coordinator as
> [ADR 0114](decisions/0114-a-visitor-is-a-host-only-httponly-secret-and-a-design-link-opens-only-in-its-own-browser.md)
> Amendment E** — an amendment rather than a new ADR, because being recognised on return is that
> record's own subject — with the reading it rests on stated as the coordinator's: *"a url that include
> the user id"* is taken as the customer being identified when they return, **not** as a URL carrying
> an identifier. The design's link stays `/{locale}/d/{id}`, gated by the owning browser.
>
> **The milestone stays open. Next: wave 7D6** — the corner's along-wall reach derived from the cabinet
> depth, instead of carried as the fixture's 900/320/570 literals. **It carries a deadline: land before
> 7P2**, once presets are saved the reach becomes load-bearing on stored data. **7D5 and 7F2 follow it**
> — both have their dependencies met (7D4 and 7D3 through it; 7F1 and 7D2) and no unresolved owner
> question gating dispatch.

> **RESUME HERE — 2026-09-17, later still. Owner ruling on 7D6's Q-K1 (jointly 7D7's Q-7D7-2):
> [ADR 0125](decisions/0125-the-corner-minima-stay-at-900-and-1000-as-a-deliberate-margin-above-what-the-engine-needs.md).**
> Put once, the owner first rejected the question's wording — a corner cannot be "200 mm" when it
> spans two walls — then gave the arithmetic that matches 7D7's own floor exactly: 200 mm per leg,
> 400 mm minimum corner. Put again with the premise corrected, **the owner chose to keep the approved
> minima at 900 (wall A) and 1000 (wall B)**, a deliberate 20 mm / 120 mm margin above the engine's
> derived 880/880 floor. **No bound moves, and no room is withdrawn or newly admitted.** Both waves'
> joint bound slice (7D6-S5 / 7D7-S5) does not dispatch, because no literal in
> `approved-room-policy.ts` moves; 7D6's criterion 4′ and 7D7's Q-7D7-2 are answered in place; an ADR
> 0108 amendment narrowing Amendment A ruling 1 to the corner's floor widths is still owed, now
> unblocked, by whichever wave lands the derivation. **7D6 slice S2 is in flight, concurrently, on
> `packages/configurator-domain/src`** — this ruling changes no code and touches nothing S2 is
> writing. **No wave is claimed done by this entry.**

> **RESUME HERE (superseded above, kept for its detail) — 2026-09-17, later the same day still. M7
> wave 7A3 is DONE, close-out at `6bc1b44`.**
> Commits: S0 (ADR 0124) `6c8a1bc`; S1 `71aae6d`; S2 `1fac007`; S2 QA `cbd04a8`; S2 review fixes
> `2898b14`; S3 `c0d74dc`; S3 fixes `b7b3941`; S3 D2 `6bc1b44`. Full criterion-by-criterion close-out
> is in `milestones/done/M7-room-and-presets.md`'s *7A3 close-out — 2026-09-17*, appended to the wave's own
> plan section. **`pnpm ci:local` PASSED on `6bc1b44`**, run by the coordinator — `LOCAL CI PASSED —
> all gates green, safe to push.`: format, lint, typecheck, test (domain 210 / 4,424, persistence 20 /
> 282, three-adapter 85 / 3,484, web 218 / 3,316, all passed), e2e 208 passed / 2 skipped (5.6m, against
> `next dev`), build, boundary, lockfile, SCA. The push is recorded in the commit that follows this one.
>
> **The milestone stays open.** M7's wave table (`milestones/done/M7-room-and-presets.md`, *Revised wave
> table*) shows several waves whose stated dependencies now look satisfied: **7D5** (depends on 7D4,
> shipped, and 7D3 through it, shipped; PLANNED, most of its owner questions answered, Q-H5 gates only
> its slice S3), **7D6** (depends on 7D1, shipped; "none to dispatch" in its own Owner column), **7F2**
> (depends on 7F1 and 7D2, both shipped; owes the refusal sentence 7F1 left it and Q-7A3-2 is moot so
> nothing detaches to it from 7A3), and **7F4b** (depends on 7F4a and 7E2, both shipped; named "next"
> repeatedly through this file's own history before 7D3/7D4/7H/7D8/7A3 were dispatched ahead of it).
> **7D7** is not a candidate yet — it depends on 7D6, which has not shipped. **7J** is listed as
> "answered (F1) — unblocked" in the table but depends on 7D2 and 7F2, and 7F2 has not shipped either.
> **Coordinator's decision, 2026-09-17: 7F4b is next.** It is the hand-off that makes Step 1 reach the
> editor, and it has been next on merit since 7F4a closed. Every wave dispatched ahead of it (7D3, 7D4,
> 7H, 7D8, 7A3) was a generation or policy correction that had to land first, and none is still owed.
> **7D6 carries a deadline (before 7P2)** and is the next domain wave after 7F4b. 7D5 and 7F2 follow.

> **RESUME HERE (superseded above, kept for its detail) — 2026-09-17, later the same day. `pnpm
> ci:local` and the push are now verified for
> 7D8, and M7 wave 7A3's S0 is DONE.** The coordinator ran `pnpm ci:local` on `b80ab97`:
> `LOCAL CI PASSED — all gates green, safe to push.` Format, lint, typecheck and test all passed —
> domain **4,358**, persistence **282**, three-adapter **3,476**, web **3,263** — plus e2e **196
> passed / 2 skipped (5.7m)**, build, boundary, lockfile and SCA, all PASS. **Those e2e tests ran
> against `next dev`, not a production build** — `playwright.config.ts:15` gates the production
> server on `process.env.CI`, which `scripts/local-ci.sh` does not set — so criterion 23 is satisfied
> by CI alone, exactly as recorded for earlier waves. The branch was then pushed: `8b73439..b80ab97
> m7-room-and-presets -> m7-room-and-presets`, pre-push gate green again; local and origin both at
> `b80ab97`.
>
> **The push range corrects the record, not just extends it: origin was already at `8b73439` before
> this push.** Every "nothing is pushed" / "the push is not claimed" statement below for **7F4a, 7D3,
> 7H and 7D4** was accurate about `pnpm ci:local` never having been run for those waves by the pass
> that wrote it, but wrong about the push — those waves' commits had already reached origin by some
> earlier push this file never recorded. Struck in place rather than rewritten, at each of the four
> passages below and in the M7 row.
>
> **M7 wave 7A3, slice S0 is DONE: [ADR 0124](decisions/0124-the-wall-maxima-move-together-and-one-number-not-two.md).**
> The plan's own ADR question (Q-7A3-3) is answered by writing it; Q-7A3-1 is answered by the owner
> — **(b) + (a): an always-visible hint line above the length fields, with the owner's tooltip on
> top** — which ungates S3 and makes Q-7A3-2 moot. **S1 is DONE at `71aae6d`**
> (`tests/support/composed-run-baseline.ts` splits `recordedLRoom()`, frozen, from `approvedLRoom()`,
> policy-backed; both recordings byte-identical), **S2 is in flight** (ADR 0124's number lands in `approved-room-policy.ts`), **then S3**
> (the hint line and tooltip). Full detail is in the 7A3 plan section of
> `milestones/done/M7-room-and-presets.md` and in ADR 0124 itself.

> **RESUME HERE (superseded above, kept for its detail) — 2026-09-17. M7 wave 7D8 is DONE.** Commits, in order: planning `8ebff1f`,
> `36fde8c`, `275c95e`, `27ae496`; S0 (pre-state baseline) `5c915f8`; S1 (ADR amendments) `2439da5`;
> the E4 correction `355a15e`; the adjudication `c456dbd`; S2 (the re-key) `814ca44`, committed
> `--no-verify` against a suite carrying **25 known-red tests, explicitly assigned to S3** per the
> adjudication's own sequencing rule; S3 (the wall-B witnesses and the silent-failure guard) `f919bfa`,
> suite green; review fixes `62cfee1`; the Q-7D8-2 downgrade `6dbff27`; ADR 0110 Amendment I1.1
> `e18908b`; the shrink-strip defect fix `24ca2bc`; the run-end-panel colour fix `dcec03f`; ADR 0122
> `8b73439`; S4 (the false-reason comment fix) `b83e4f2`, on branch `m7-room-and-presets`. **Every
> hash is the coordinator's and none was independently re-run by this pass**, which had no shell.
> **`pnpm ci:local` has NOT been run for 7D8 and nothing is pushed** — the same pending state as
> 7F4a, 7D3, 7H and 7D4.
>
> **What shipped is the rule the owner already gave, finally implemented:** the wall carrying the
> reading order's prefix is now derived from the **entered wall length**, not the constant
> `PREFIX_WALL = "B"`, so the sink and hob stand on the wider wall and the fridge on the narrower —
> **0 exceptions on both arms for the hob**, keyed provably rather than by correlation (the free-run
> split reads 97.61%, not 100/100, discharging criterion 4). The tall block now follows the run onto
> wall B where the owner ruled it may (**144 866 blocks, 47 175 on wall B**, against 97 691 confined),
> and the mirrored reading direction in B-wider rooms is owner-accepted. **A correction inside the
> wave's own record: "nobody loses a block" was wrong — 74 kitchens do**, witness **3300 × 3310**
> ([ADR 0110 Amendment I1.1](decisions/0110-generation-inserts-through-the-command-path-and-the-corner-is-structural-data.md)),
> and the ruling stands unchanged because it was never the argument the owner's choice rested on.
>
> **[ADR 0123](decisions/0123-a-ruled-behaviour-whose-population-empties-keeps-its-branch-and-converts-its-sweep-coverage-into-a-declared-witness.md)
> is new**: a ruled behaviour whose discriminating population is emptied by a later wave keeps its
> branch and converts its sweep coverage into a declared witness — neither a stale instrument nor a
> genuinely emptied population is ever relaxed to a floor of 0. It generalises 7D8's own Finding B
> (7D4's descending-index drawer path went unreachable the moment criterion 1 held with zero
> exceptions) beyond this module. **[ADR 0122](decisions/0122-a-wall-cabinet-may-widen-over-floor-nothing-records-and-the-column-model-is-why.md)
> is also new**: the wall-cabinet-widens-over-floor defect's growth half (20 kitchens) ships unrepaired
> by owner ruling, while this wave's own review found and fixed the shrink half at `24ca2bc` (**4,413
> of 211,551 placed rooms, 2.09%**, a 10–200 mm unrecorded floor strip, zero in the pre-state;
> separately, over the shipped design's 605 accepted taps, such strips went **12 → 0**). **ADR 0045
> gains a dated pointer**: its Amendment A's stated reason — *"a fitter
> closes that gap with a filler strip"* — was found false by ADR 0120 D2; the ruling stands, only the
> reason was wrong, and `run-end-panel.ts:94-98`'s comment is corrected at `b83e4f2`.
>
> **Named, unowned, not a defect: Risk 7.** The run-end panel is now drawn in **1,971** rooms against
> **3,756** before — **1,785 rooms (20.7%) lose it, 0 gain it, 0 seats move.** The reason given — a
> B-wider room's composed run now ends at wall B's free end, which `run-end-panel.ts` never considers
> — is the plan's own R7 reasoning, not a measurement tying the two together, and is carried forward
> marked as an inference. This is reported and not ruled on; do not invent a wave for it without a
> trigger.
>
> **Findings 5 and 6 from the review round (`62cfee1`) are deferred with no owner, and their content
> is not recorded anywhere in this repository** — say so plainly rather than reconstructing them.
>
> **[Backlog 68](backlog/open.md)** — a large wood-decor run-end panel shows a visible grain tiling
> seam, observed on the same visual check as the colour fix (`dcec03f`), not compared to a pre-fix
> build; owner question, no wave.
>
> **Two obligations 7D4 handed forward, one closed and one partial.** `chooseWallCut`'s wall-identity
> keying (ADR 0120 C2) is **partly discharged** by 7D8 — the 7A3 plan's own *Outstanding elsewhere*
> section says its remainder is not 7A3's either. The ADR 0091 Amendment A pointer chore was already
> discharged at `ffc472e` before 7D8 started and was verified rather than redone.
>
> **7A3 is now unblocked — its hard dependency was 7D8 closing, and it starts next.** The 7A3 plan
> (`milestones/done/M7-room-and-presets.md`) recommends its own ADR (Q-7A3-3) as S0, then S1, then S2.
> ~~**S3 is gated on Q-7A3-1**~~ — **answered by the owner 2026-09-17: (b) + (a), an always-visible hint
> line plus the owner's tooltip on top — S3 is ungated and Q-7A3-2 is moot; see the top of this
> section.** ~~**`pnpm ci:local` and the push remain pending for five waves now: 7F4a, 7D3, 7H, 7D4 and
> 7D8** — none of the five is to be described as pushed or CI-verified until it is.~~ **Corrected
> 2026-09-17, later the same day: `pnpm ci:local` was run and passed on `b80ab97`, and the branch is
> pushed; see the top of this section for the figures and for the correction that the push half of
> this claim was already stale for 7F4a, 7D3, 7H and 7D4 before this pass ran.**
>
> **Updated 2026-09-16, later the same day. M7 wave 7D4 is DONE** across eight commits,
> `00152b8` (S1b), `9daf757` (S2), `8be7d9a` (the criterion-13 adjudication and ADR 0091 Amendment
> A), `d89a3b6` (S4), `a51d6ef` (the NUL-byte fix), `9258fa3` (review fixes), `c444ef9` (ADR 0121),
> `6456a3b` (the cycle→composed rename), on branch `m7-room-and-presets`. **The hashes are the
> coordinator's and the pass that wrote this had no shell**; `9daf757` and `9258fa3` are corroborated
> from inside the tree. ~~**`pnpm ci:local` and the push are pending for 7D4 exactly as they are for
> 7F4a, 7D3 and 7H**~~ — **corrected 2026-09-17: the push half was stale, these commits had already
> reached origin by an earlier unrecorded push; see the top of this section.** `pnpm ci:local` was
> never run for this wave specifically. **7D4 changes nothing about what is next: 7F4b still is.**
>
> **What shipped is one sentence.** The **preparation** cabinet and **the first storage slot after
> the hob in the reading order** take `base-3drawer`; **every other storage slot takes
> `base-cabinet`**. A slot is identified by **what composed it** and never by its role or its width —
> those are wrong on **32.8 %** and **14.9 %** of placed rooms against output that is **correct**, so
> the failure would present as a defect in a closed wave. **Measured over 211 551 placed rooms:
> `nonBuildIdDiff: 0`** — nothing moved but the body — with **261 162 body changes**, zero of them on
> a block column or on the hob. *(Reported; reproduced independently by the logic reviewer, not
> re-run by this pass.)*
>
> **Read the close-out before treating this as a clean wave.** It was **re-planned mid-flight when
> the owner replaced its central ruling**, and **five plan defects were found and fixed, every one
> the coordinator's own** — an enumeration missing a case that occurs in 11.1 % of rooms, a criterion
> **unsatisfiable by correct output**, a must-not **contradicting three criteria of its own plan**, a
> citation to an **ADR section that does not exist**, and a risk that named re-measuring a figure but
> not **re-capturing the artefact** that invalidates.
>
> **Three test defects, and they are the reusable half.** The parity suite **passed 15/15 with the
> wave's central rule deleted outright** (it selected by build id, and preparation now carries the
> drawer's id) — the same sabotage now gives **4 failed / 12 passed**. **Two QA guards passed under
> the sabotage they existed to catch**, because each asked whether an id equalled the constant the
> sabotage moves — **found by QA in its own work**. And **one NUL byte made a test file binary to
> git**, so a **229-line diff was reviewed by nobody** and the repo-wide convention greps used as
> gates **stepped over it reporting success**. All three are one family: **[ADR 0121](decisions/0121-a-thing-is-identified-by-what-it-is-and-the-discriminating-case-is-the-one-nobody-screenshots.md)**.
>
> **Two obligations for 7D5's first slice, and they are comment-only edits:** the false stated reason
> at **`run-end-panel.ts:94-98`** under ADR 0120 Amendment D's run reading (the behaviour is correct;
> **a right rule with a false reason is one step from being "fixed"**), and the missing pointer on
> `qa-7d3-tall-end-block.adversarial.test.ts`'s widened clause, which **ADR 0091 Amendment A admits
> only with a comment naming `drawer-rows.test.ts:316-328`** and which has none at HEAD.
>
> **Two obligations with no owner, recorded as unowned rather than assigned:** **`chooseWallCut` is
> keyed on wall identity and not on width** — the fridge stands on the narrower wall in **0.0 %** of
> the 2 760 B-wider rooms that have one (ADR 0120 C2) — and **the *"Perete A"* field copy**, which
> ADR 0120 Amendment D makes **more** load-bearing, not less. **Do not invent a wave for either.**
>
> **What 7D4 does not prove** is listed in the close-out from S4's F6 and is deliberately not softened
> — four criterion-13 clauses with no assertion, criterion 12 asserted weaker than it is worded, and
> two clauses riding on a digest with no sabotage aimed at them.
>
> **The two wave-table defects below are unchanged by 7D4 and remain open**: 7F4b's missing DONE
> marker and 7F3's dependency on the deferred 7C.
>
> **Updated 2026-09-16. M7 wave 7H is DONE** across eleven commits, `7072930`, `463abc1`,
> `3d9a243`, `b3d0c59`, `6ba2b51`, `729ca62`, `2a4428f`, `ab2ae17`, `b0ca1eb`, `7b1f92c`, `a70efc1`,
> on branch `m7-room-and-presets`. **The hashes are the coordinator's and were not verified by the
> pass that wrote this** — it had no shell; `7b1f92c` is corroborated inside
> `milestones/done/M7-room-and-presets.md` and the other ten are reported. ~~**`pnpm ci:local` and the push
> are pending for 7H exactly as they are for 7F4a and 7D3**~~ — **corrected 2026-09-17: the push half
> was stale, these commits had already reached origin by an earlier unrecorded push; see the top of
> this section.** `pnpm ci:local` was never run for this wave specifically. **7H changes nothing about
> what is next: 7F4b still is.**
>
> **The 3D shell was `4.2 × 3.4 m` for every customer, whatever room they entered.** It now follows
> the design's room — floor, both wall planes, backsplash and every seat — with tile repeats
> **re-derived to hold world density constant** rather than stretched, a standing stage updated **in
> place** (nothing disposed), and the three camera presets derived from the **kitchen's height** and
> the field of view with **no room term**, which is why they survive a 3900 mm ceiling.
>
> **Four things a later wave must not file as bugs**, each ruled and each recorded with its trigger in
> ADR 0118's shape: **a preset showing part of a long wall** (Q7H-7 — the camera does not pull back
> for length; trigger: the owner has seen a 6 m kitchen and wants the whole wall framed); **a marked
> body framed off screen at mobile** (Q7H-8 — the band still reports it and the body stays editable,
> per ADR 0065 decision 1; trigger: backlog 67); **the empty strip above the uppers** (ADR 0110 E11,
> owner-confirmed); and **`MARKED_BODY_TAP` having no correct value**, struck with its old
> **(330, 440)** left visible so a reader knows one was once reachable. **Backlog 67** — tapping the
> overflow warning moves the camera to the marked body — is **wanted, unscheduled and not built**.
> **It was relayed as *backlog 66*, and 66 was already taken** by the tall-body gap ruled 2026-09-14,
> which ADR 0110, ADR 0117 and the M7 milestone all cite by number; the newer item is renumbered
> **67** in `backlog/open.md` and `BACKLOG.md`, with the collision recorded at both entries.
>
> **Three findings to carry into the next wave that measures this surface.** **(1)** A canvas constant
> is now **a function of (room, rail state)**: one measured against one document does not transfer to
> another, because a narrowed-room document puts a different body under the same pixel. **(2)** Two
> measurement hazards — clicking empty scene **deselects**, closing the rail and re-widening the canvas
> **1020 → 1440 px mid-scan**, so readings after such a click are in the other coordinate regime; and
> the mirror, which means **a page reload per sample is the only reliable way back to rail-closed**.
> **(3)** `MAX_ABSENT_CASING_PIXELS` is **50, not 15** — the count is anti-aliasing-sensitive and 15
> would be calibrated to one GPU — with **`MIN_CASING_PIXELS` 300 against a control of 14, ~21×
> separation**, as the ratio that earns the slack. `bowl_edge_back` is **a deliberate shadow strip**,
> not a defect, and `M.glassDark` sits **just outside** the patch: a near miss, not an absence.
>
> **Two test facts that must survive a tidy-up.** The wave's **95 shell tests all built a fresh
> shell**, so a defect appearing only on the **second** resize — the customer path — passed 95/95;
> closed by new tests with **no `src/` change**. And **a property whose generator cannot reach the case
> it asserts about is not testing it** — M7's **second** instance, after 7D3's finding 6.
>
> **The wall maxima are unblocked, and applying them is its own change.** Nothing in
> `packages/three-adapter/src` reads `MAX_ROOM_*`, `SCENE_SHELL_*` or any room ceiling; the shell is a
> linear function of the room plus one 300 mm constant; `PRESET_DISTANCE_M` has no room term. **ADR
> 0120's Q-B is answered** and the owner's ruled **6000 mm per wall** can be applied by editing the
> policy literals alone. **7H did not do it.**
>
> **Two flakes, named so they are not mistaken for regressions:** `top-bar-pill-containment` and
> `global-colour` each failed **once** under a loaded full-project run and each passed in isolation
> (**21/21**, **7/7**). Neither is a spec this wave touched. *(Reported; not re-run by this pass.)*
>
> **The two wave-table defects below are unchanged by 7H and remain open**: 7F4b's missing DONE marker
> and 7F3's dependency on the deferred 7C.
>
> **Updated 2026-09-15. M7 wave 7F4a is DONE** at `bf6901b` + `37f1ecb` + `6113176` +
> `52504d1`, branch `m7-room-and-presets` at HEAD `1afd65c`. **`pnpm ci:local` has NOT been run for
> this wave and nothing is pushed — both are pending, and the first thing this wave still owes.
> 7F4b is next.**
>
> **Updated 2026-09-15: wave 7D3 has also shipped — S1 at `03c98dc`, S2 at `97a4913`** — out of the
> recommended order, on the same branch. **It changes nothing about what is next: 7F4b still is**, and
> `pnpm ci:local` and the push are pending for 7D3 exactly as they are for 7F4a. What 7D3 shipped, its
> two struck acceptance criteria and its seven findings are in the M7 row above and in full in
> `milestones/done/M7-room-and-presets.md`'s **7D3 close-out**. **Two things to carry into the next wave that
> touches generation:** the centred-tower defect is **invisible to production**, so
> `qa-7d3-tall-end-block.adversarial.test.ts:371` must not be tidied away as an arithmetic identity,
> and neither may the two assertions that hold E12.2's order —
> `tall-end-block.test.ts:173-179` and `qa-7d3-tall-end-block.adversarial.test.ts:338-344`, **not**
> `tall-end-composition.test.ts:239`, which was named for it and would pass an inversion; and
> **every block room correctly loses wall A's run-end panel**
> (owner-ruled 2026-09-01, `run-end-panel.ts:76-98`), which now affects roughly half of generated
> kitchens and is not a regression.
>
> **Two defects in M7's wave table, recorded at 7D3's close-out and deliberately left for a decision
> rather than resolved by a scribe.** **(1)** The **7F4b** row carries no DONE marker while the
> coordinator reports it has shipped across `ef83393`, `e2f24dc` and `b91cb25` — **reported, not
> verified**; this file and the 7F4a close-out both still say *7F4b is next*, so **reconcile all three
> against `git log` in one pass**. **(2)** **7F3 depends on 7C, and 7C is deferred past M8**, so 7F3
> cannot stand in M7 as the table has it; **which of the two gives way is a scheduling call**, and it is
> open.
>

> - **What shipped:** the generation algorithm's **first production caller**. A tap on *Continuă* at
>   1B dynamically imports `@lemnaria/three-adapter`, borrows a transient kit through
>   `createBodyProbeLease`, runs `generateKitchen` **once, synchronously**, and draws frame 1F's five
>   rows. Composition is a client sub-state over the same URL — no query key, no path segment, no
>   history entry (R13). New: `src/room/generation-model.ts`, `use-generation.ts`,
>   `generation-steps.tsx`; edited: `room-screen.tsx`, `room.module.css`, both catalogues, the copy
>   lock and the golden manifest.
> - **1F is a dead end by design.** The primary control stays disabled reading *Se compune…* after
>   the rows settle, because its destination is 7F4b's. Do not file it.
> - **Verification actually performed:** web **210 files / 3,173 tests**, `three-adapter` **78 /
>   3,071**; typecheck, lint and whole-tree `pnpm format:check` green; **adversarial QA — 45 tests, 19
>   deliberate breaks, 18 of which reddened a test** (the nineteenth is finding F2, below); **one
>   combined logic + clean-code review, no blocker, three findings, all folded**; and a
>   **production-build visual gate at 390 × 844 in both locales** — criterion 14 across 16 elements,
>   criterion 15 across five layout states, no `line-through` on a *nu poate fi inclus* row, five
>   *Înapoi* round trips with the draft intact, `history.length` never moving, and **tap-to-rows
>   medians of 24–26 ms (n = 10 each)**.
> - **Four defects found and fixed.** (1) **A kit leaked** whenever anything between `makeKit` and the
>   lease threw — the lease's `finally` covers `lease.use`'s body, not the factory. **Measured
>   `{ built: 1, disposed: 0 }`**; a customer retrying stranded one kit per attempt for the page's
>   lifetime. Fixed with catch-release-rethrow at the allocating site, plus the rule that a failing
>   `disposeKit` must not discard a composition that succeeded. (2) **A failed screen drew green
>   *inclus* rows** for a discarded design; the `failed` state now carries **no `rows` property at
>   all**, so drawing them is a compile error. (3) **Browser Back out of 1F did nothing** — the entry
>   behind it is the settle's `replace` of the same query; cleared by a `popstate` listener. (4)
>   **Nothing guarded the `.composeRow*` classes**, and a comment cited a test file that did not
>   exist; dropping one class would have removed all of R10 with the suite green.
> - **The finding to carry into every later guard: the specified check would have been vacuous.**
>   Vitest processes no CSS, so a `.module.css` import **fabricates a class name for any property** —
>   `styles.thisClassDoesNotExist` is a non-empty string. The implementer measured that and built the
>   real guard: the token the row renders with, checked against `room.module.css` **read by path**.
>   **This is the fourth "green over something that never ran" in this milestone.**
> - **Two process facts, stated rather than smoothed.** **Criterion 34's boundary list was
>   mis-notated and the code was right** — one pair written `(wall B × wall A)` among neighbours
>   written `(A × B)`, flattened out of ADR 0108 Amendment E's table whose middle row fixes wall B;
>   `validateRoomInput` agreed with the screen on all twelve rooms the gate typed, so **no code defect
>   and no owner question**. And **criterion 38's measurement was taken after slice 3 rather than
>   before its dispatch** — a number in a close-out rather than a gate; the comfortable result is what
>   made it harmless, not a justification.
> - **Owner rulings:** *așezat* → **inclus**, *nu încape* → **nu poate fi inclus**, and the dropped
>   sentence must say the wall sizes did not leave enough space. The owner asked whether the algorithm
>   could drop non-fitting cabinets by itself — **it already does, and has since 7D1** — and then
>   ruled **the report stays**. **Romanian is approved; the Russian is an agent translation** and is
>   not recorded as approved here (ADR 0113 decision 3 says otherwise for the drafted copy — the
>   close-out records how the two reconcile).
> - **Stated limits:** the 24–26 ms medians are **a laptop over localhost**, and the **399 kB**
>   adapter chunk is paid on the customer's first tap at their own speed — **the durable fact is the
>   manifest one, that `three` is absent from the room route's first load**. The list **jumps up
>   18.1 px** when rows resolve (measured, repeatable, both locales, not filed). **Opening composition
>   drops focus to `<body>`** and nothing announces the run to a screen reader (recorded, not fixed).
>   A room the domain refuses still gives a **silent dead tap**; 1C's surface is 7F2's.
> - **One open obligation, owed by another wave: `ADR 0110 Amendment F` does not exist.** ADR 0110
>   carries Amendments A–E, and F is cited by `generation-steps.tsx:232`, `room.module.css:723`, ADR
>   0117 and the milestone. It is **wave 7D4's slice S0**, which that wave's punch list already marks
>   *NOT WRITTEN*.
> - **Next: 7F4b**, which inherits the seam this wave armed — **a departure armed by the primary tap
>   resolves after the customer has left 1F** — then 7T → 7P1 → 7P2 → 7G → 7B → 7C → 7F2 → 7F3 → 7E4
>   → 7E3a → 7E3c → 7E3b → 7H → 7I → 7J → 7K → 7L.
>
> ---
>
> **Superseded, kept for its detail — 2026-09-14, later the same day. M7 waves 7F1 and 7F1-D45 are
> both DONE — 7F1 at `5d2ff54` (D1–D3 fixed at `852df10`) and 7F1-D45 at `8437c95` (review fold
> `6682d8e`). 7F4 was next.** **`pnpm ci:local` PASSED** — `LOCAL CI PASSED — all gates green, safe to push`, 193 e2e
> tests in 5.7 minutes. Those e2e tests ran against `next dev`; only CI runs them against a build.
>
> - **What shipped:** Step 1's room screen. 7F1's five slices gave 1A (top bar, three shape cards,
>   *Continuă*) and 1B (fields, corner toggle, live isotropic plan, URL sync). 7F1-D45 then closed the
>   two defects 7F1's visual gate found and could not fix: **D4** (browser Back loses a typed room) and
>   **D5** (a traversal renders 1A under a 1B URL). Under ruling **R9** the URL is now written by a
>   debounced `router.replace` (`URL_SETTLE_MS` = 400 ms), the client derives the live sub-state from
>   `useSearchParams()` rather than trusting the server's parse after the first paint, and a deliberate
>   navigation **flushes the pending write and leaves once it has landed** — never cancels it, never
>   dispatches both in one tick.
> - **7F1 closes on what it actually verified.** Its own round was adversarial QA (**81 tests**, per
>   `91fe900`'s subject), one combined review (**two taste findings**, folded at `1d5bc08`), and the
>   390 × 844 visual gate, which filed **five** defects. **D4 and D5 are named as 7F1-D45's, not
>   blurred into 7F1's verification.** Two waves, two records.
> - **7F1-D45 verification, as measured:** **203 test files, 3,034 tests, 0 failed**; typecheck, lint
>   and whole-tree `pnpm format:check` green; a **production-build** measurement gate on slice A whose
>   **five checks all passed** (caret and value survive the settle; `history.length` does not grow
>   while typing; Back returns the full typed room — D4's original repro; the departure flush keeps a
>   digit typed inside the settle; neither button dead); **adversarial QA with 19 deliberate breaks, 18
>   of which reddened a test**; one combined logic + clean-code review, **no blocker**, two legibility
>   findings folded at `6682d8e`; and a closing **390 × 844 visual gate in both locales with zero
>   defects filed**, which also re-confirmed D4 and D5 closed in a production build.
> - **`pnpm ci:local`: PASSED.** The script's own verdict line reads `LOCAL CI PASSED — all gates
>   green, safe to push` — read from the log rather than inferred from an exit code, because a piped
>   gate once reported the pipe's status while the run had failed. **193 e2e tests in 5.7 minutes.**
> - **The new traversal e2e, `dev` versus CI:** `apps/web/tests/e2e/room-traversal.qa.e2e.spec.ts`
>   passed locally **against `next dev`** — and so did every e2e test inside `ci:local`, because
>   `playwright.config.ts:15` gates the production server on `process.env.CI !== undefined` and
>   `scripts/local-ci.sh` does not set it. **Criterion 23's production requirement is therefore met by
>   no local run; CI is the only one that satisfies it**, and the push reruns the gate. What *is*
>   production-build evidence for D4 and D5 is slice A's five-check gate and the closing visual gate,
>   both of which built and served the app. The e2e keeps the defects closed; it is not what proved
>   them closed.
> - **A defect the closing visual gate found that is not this wave's:** selecting the **U** chip while
>   `wallC` is empty leaves the plan preview drawing the **L** plan. 7F1-shipped behaviour, not a
>   regression — 7F1-D45's source diff is three files and touches neither `plan-preview.tsx` nor
>   `dimensions-form.tsx`. **Recorded against 7F2**, which owns that surface, in
>   `milestones/done/M7-room-and-presets.md`.
> - **The one rule most likely to be relaxed by a later reader, so it is repeated here:** *Înapoi*'s
>   **only** guard is the no-second-discriminator rule. It is what makes `draftText === liveText` hold
>   when a flush echo lands, and so the only thing stopping the write effect arming a timer after a
>   departure push. It rests on **I4 / criterion 21**, not on the queries this screen happens to
>   produce. The full statement is in `milestones/done/M7-room-and-presets.md`'s 7F1-D45 section.
> - **Three claims the wave rested on without stating**, all found by QA or review after the code was
>   written and green: Next's discard semantics carrying the two-tap case; `liveQueryNamesARoom` being
>   tautological once slice B removed the server's parse; and the suppression rule costing more than
>   its comment claimed.
> - **The accepted limit, with its baseline:** a browser Back **gesture** within `URL_SETTLE_MS` of a
>   keystroke leaves that keystroke out of the entry. Bounded by one constant, never on a reload, and
>   **strictly better than what 7F1 shipped, where the gesture lost the whole room.** It is an
>   improvement with its remaining edge named, not a regression.
> - ~~**Next: 7F4**, then continue: 7P1 → 7P2 → 7G → 7B → 7C → 7F2 → 7F3 → 7E4 → 7E3a → 7E3c → 7E3b →
>   7H → 7I → 7J → 7K → 7L.~~ **7F4 was split, and 7F4a has since shipped; the live order is in the
>   block above.**
>
> ---
>
> **Superseded, kept for its detail — 2026-09-14. M7 wave 7E2 is DONE at `470e5c9`, closed at
> `8434e76`; 7F1 was next.**
> `pnpm ci:local` and the pre-push rerun both passed in full; `41181d8..8434e76` is pushed to
> `origin/m7-room-and-presets`, local and origin both at `8434e76`.
>
> - **What shipped:** `createDesignCreationAttempt` (`apps/web/src/room/create-design.ts`, new) —
>   one deliberate selection, minting once and writing before navigation. Concurrent taps on one
>   attempt collapse to a single `POST`; a failed `PUT` retries onto the already-minted row; a failed
>   mint re-mints with no stray write; the completed write is cached before navigation so a throwing
>   router retries only the hand-off. The editor's two back controls and the load-error start-over
>   are now live links to `/configurator/room` carrying the design's room. 15 files, **1,297
>   insertions, 18 deletions**.
> - **Adversarial QA:** round 2, the final focused suite, passed **22 test files, 381 tests, 0
>   failed**, under `rtk proxy`; re-run after review fixes reproduced the identical 22/381.
> - **Reviews:** logic review found all six criteria met, nothing contradicting ADR 0111, ADR 0069
>   decision 5b, ADR 0085 or ADR 0104/0108. Clean-code review: no must-fix, three clarity items
>   applied. Security review: **clean** — no dependency, environment or API-route change.
> - **Light visual check at 390 × 844:** all four navigation items pass; 22 px back column, 52 px
>   bottom row, 44 px targets, no horizontal overflow.
> - **Coordinator verification, as measured:** whole-tree `pnpm format:check` clean, `git diff
>   --check` clean, typecheck and lint clean. `pnpm ci:local` and the pre-push rerun both passed in
>   full: format, lint, typecheck, test, e2e, build, boundary, lockfile and SCA all PASS. e2e **191
>   passed, 2 skipped** (5.4 minutes); unit/integration **4,196, 282, 3,059 and 2,704** tests across
>   their suites, all passing.
> - **An unexplained transient, on the record rather than softened:** the first `pnpm ci:local` run
>   for this wave reported `LOCAL CI FAILED: e2e`, and did not reproduce — an e2e run alone
>   immediately after was 191 passed / 2 skipped / 0 failed, and a full `ci:local` re-run and the
>   pre-push rerun were both green, three consecutive green runs against the identical commit. The
>   cause is unknown and was not diagnosed: the first run was piped through `tail -60`, which
>   discarded the e2e output before it reached the log. Port 4320 was confirmed free before the
>   re-run. Not called a flaky test or resolved on retry — if e2e fails once and then passes on this
>   branch again, this is the precedent to check first.
> - **Honest limits:** `createDesignCreationAttempt` has no production caller yet — 7F3 and 7F4 wire
>   it. Criterion 2 (a mint/`PUT` failure leaves the customer on Step 1 with a retry) is proven at the
>   unit level only, with no UI to exercise it this wave. Criterion 5 is verified only as far as this
>   wave reaches: the room reaches the URL to the millimetre and parses to substate 1D; field
>   population is 7F1's surface. No hydrated `/d/{id}` design and no `linear`-branch browser run were
>   exercised; keyboard activation was not verified.
> - **Carry-forwards recorded against their own waves** (`milestones/done/M7-room-and-presets.md`): 7I
>   (the hardcoded `cornerDirection: "left"` in `roomHrefFromDesignRoom`), 7F3/7F4 (constructing the
>   attempt where selection state lives, and the two-taps-one-`POST` criterion the factory alone
>   cannot enforce), 7K (the evaluated-design round-trip assertion).
> - ~~**Next: 7F1**, then continue: 7F4 → 7P1 → 7P2 → 7G → 7B → 7C → 7F2 → 7F3 → 7E4 → 7E3a → 7E3c →
>   7E3b → 7H → 7I → 7J → 7K → 7L.~~ **7F1 and 7F1-D45 have since shipped; the live order is in the
>   block above.**

~~**2026-09-11 — M7's next wave is 7D1**~~ ~~**Corrected the same day: 7D1 shipped at `f5b4cd9` and
7D1b was next.**~~ ~~**Corrected again: 7D1b is DONE in `f61c361` + `85091cc`; M7's next wave is
7D2.**~~ ~~**Corrected 2026-09-12: 7D2 is DONE at `4133cdc`; M7's next wave is 7A2.**~~ ~~**Corrected
2026-09-13: 7A2 is DONE at `f97d621`, closed at `6cde5ef`.**~~ ~~**Corrected again 2026-09-13: 7E1 is
DONE at `57f1e94`; M7's next wave is 7E2.**~~ ~~**Corrected 2026-09-14: 7E2 is DONE at `470e5c9`; M7's
next wave is 7F1.**~~ ~~**Corrected again 2026-09-14: 7F1 is DONE at `5d2ff54` and 7F1-D45 at
`8437c95`; M7's next wave is 7F4.**~~ **Corrected 2026-09-15: 7F4 was split into 7F4a and 7F4b, and
7F4a is DONE at `bf6901b` + `37f1ecb` + `6113176` + `52504d1`; M7's next wave is 7F4b. `ci:local` and
the push are still owed for 7F4a.** **Corrected 2026-09-16: waves 7D3 and 7H have since shipped, both
out of the recommended order — 7H across eleven commits, `7072930` … `a70efc1` — and neither moves
what is next. M7's next wave is still 7F4b, and `ci:local` and the push are owed for all three.**
Wave 7A shipped
at `8df0d49`; the close-outs, revised criteria and full wave table are in
`milestones/done/M7-room-and-presets.md`. The domain waves share `src/index.ts`; dispatch them one after
another per the tree-freeze rule.

**2026-09-08, and this is the first thing to read this morning: `fix/m6-remediation` does not merge to
`main` yet, and the block is three edits in one test-support file.**
[ADR 0102](decisions/0102-a-recorded-source-must-explain-its-depth-and-a-second-authority-in-a-test-is-the-defect-laundered.md)
adjudicates the finding the item 8 implementer raised and refused to treat as settled.

- **The finding is confirmed and is genuinely pre-existing.** Re-measured end-to-end at `ed12804`:
  `resolveDepthM`'s lifted arm (wave 6I2, on `main` since 2026-09-04) builds a wall body over a
  full-height column to a depth its entry does not declare, while `restoredColumns` records that entry
  as the column's source. Reproduces in **three ordinary commands** on declarations ADR 0101 never
  touched. **ADR 0101's wave is a regression in *reach*, not the cause** — but it does move the shipped
  kitchen's `B|1.80` extent from 599 mm to **330 mm** after four ordinary commands. Recorded as
  `docs/BACKLOG.md` **entry 56**, and it opens wave **6Y** against `restoredColumns` in
  `void-engine.ts`.
- **ADR 0079 decision 10 point 2 is confirmed unchanged and unnarrowed.** It is the precondition of
  `frozenDepthAtThisSetting`, not a test convention, so it is an invariant and is not re-quantified to
  fit the code breaking it (ADR 0090 decision 7; ADR 0091 decision 1, whose Q1 answers *invariant* and
  whose Q2 fails).
- **What blocked the merge is discharged, 2026-09-08.** ADR 0102 decision 3's three limbs landed;
  the net diff is four test files and **zero production files**. `sourceExplainsTheDepth` is gone —
  it is now `isExplainedOrIsTheKnownLiftedColumnDefect`, keyed on the member actually standing in the
  column and its recorded seat rather than on a depth coincidence. The breach is pinned positively by
  `apps/web/tests/store/qa-6y-lifted-column-source.witness.test.ts`, which was **proved red-capable**
  by simulating 6Y: all six tests fail and the extent becomes 0.7, ADR 0102 decision 4's own
  prediction for that shape. The old helper was shown laundering the same mutation the new one
  catches — twelve columns inspected, nothing reported. `reAnswersOneBody`'s extension across ADR
  0022's swap **stands**, untouched. Note for whoever plans 6Y: the record says the blast radius is
  three suites; the witness makes it **four**.
- ~~**One question is for the owner and is deliberately not decided.** Post-ADR-0101, deleting the
  full-height column beneath a deep top and then changing the depth rebuilds that top from 600 mm
  finished to 400 mm (`p23`'s seat 561 -> 361, measured). The rule producing it is ADR 0028 decision 5's
  and is correct; whether it is the product the owner wants has never been asked. Nothing in 6Y turns
  on the answer.~~ **ANSWERED 2026-09-08 — the owner accepted the 400, and this is no longer open.**
  Their reason, in their own words: with the whole column emptied, the design should not count on
  cabinets that used to be there, and ordinary non-full-height cabinets are what you would expect
  below. ADR 0028 decision 5 is **confirmed** by the ruling rather than overturned by it. Recorded in
  [ADR 0103](decisions/0103-a-standing-body-is-re-planned-when-something-is-inserted-beneath-it-and-a-delete-leaves-it-alone.md)
  decision 1, with amendments appended to ADR 0102 and ADR 0101. **Do not carry it forward as open.**

**And the same ruling opened a second one, which is wave 6Z** — planned 2026-09-08 in
`milestones/M6-price-and-global-settings.md`, ruled by ADR 0103, tier **Full + visual**, **not yet
implemented**. The owner stated the rule positively — *"if below is the [full-height] cabinet, the top
cabinet should have the same depth of the [kitchen]"* — and asked for one gap closed: **nothing ever
re-plans a body that is already standing.**

- **The insert path is already correct for the body being inserted**, measured at `ed6c545` through
  the ordinary store: a `wall-cabinet` inserted over a standing `tall-pantry` at 700 is written at
  **661**. So the three reported symptoms are **one defect with three faces** and must be framed that
  way: delete the pantry and insert a *base* cabinet and the deep top stays at 561 where 291 belongs
  (600 mm) or 661 where 361 belongs (700 mm); insert a *pantry* under a 361 top and it stays at 361
  where 661 belongs; and in an emptied column, insert the top first and then the pantry and the top
  stays at 361.
- **The delete side is deliberately out of scope, permanently** — owner ruling, with a product reason:
  a delete is usually the first half of a replacement, so re-planning there does the work twice and
  makes the scene jump. The interim deep-top-over-nothing state is accepted as transient. **No mirror
  wave. Anyone reading the asymmetry as an oversight is reading against a dated ruling.**
- **6Z and 6Y are independent and may land in either order.** 6Y moves recorded sources, 6Z moves
  member seats; 6Z edits neither `restoredColumns` nor `frozen-source-invariant.ts`, and the 6Y
  witness performs no insert so it stays byte-identical. **Whichever lands second re-runs the other's
  suites.**
- **6Y itself now has a row in the M6 wave table**, which it did not before this pass — ADR 0102
  opened it on 2026-09-08 and the table never gained it. The table is **48 rows with 2 open (6Y, 6Z)**;
  the 2026-09-07 sentence *"every row is resolved"* was true of the table and false of the product.
- **One new backlog entry, 57**: an ordinary `setCabinetDepth(700)` turns `p13` from `hood-600` into
  `hood` and flips `fixedWidth` **true → false**, handing the customer a width control on an extractor
  hood. Measured, pre-existing, reachable with no insert at all, and it is product-logic review R3.2's
  own defect arriving through the depth command instead of the resize. **It is not 6Z's**, and 6Z
  carries a criterion that the hood's `fixedWidth` stays `true`.

~~**Current M6B next: 6B-e — move the 34 refusal codes to typed ICU descriptors and stop the domain
from rendering Romanian.** 6B-d closed 2026-09-09 at `1fbd780`; all 17 interpolated families and
`configure.step` now resolve through the active locale, and Romanian zero follows the owner's CLDR
ruling.~~ **Stale, and struck 2026-09-10: this paragraph was six waves behind the tree.** 6B-e
through 6B-j have all shipped — the last two at `87429ca` and `aff9a2c` — so **there is no next M6B
wave.** ~~The milestone's build scope is complete and it is **blocked on Gate O2**, the owner's
Russian review; see the first bullet under *What is open right now* for what that asks and what it
costs. Russian remains an unapproved agent draft until Gate O2.~~ **Updated 2026-09-11:** the owner's
review of the built product has since run and shipped its fixes at `4f3c808`
([ADR 0107](decisions/0107-appliances-are-drawn-and-not-sold-and-a-language-is-named-in-its-own-language.md)),
ADR 0105's e2e split shipped at `b60f298`, **and Gate O2 is now closed — the owner approved all 235
leaves of the Russian as drafted.** After Gate O2 the milestone's only remaining item is the push,
which the owner has now explicitly authorised.

**Next: M6, ~~now on branch `wave/6r-control-shapes-and-strip-row`~~** (that is the branch 6R, 6R-b,
6K-i and 6N-a landed on, 2026-09-06) — ~~**work moved the same day to `wave/6t-finish`, which carries 6T
and is where 6T-a is being implemented now**~~ **superseded 2026-09-07: every M6 wave branch is merged
and work is on `main` at `bdef351`; superseded 2026-09-07: M6B is now in progress on
`m6b-internationalization`, Gate O1 is closed, and the corrected catalogue is being translated under
the owner's newer sequencing ruling**. Read
`milestones/M6-price-and-global-settings.md`, ~~now a 25-wave breakdown (6P–6T added 2026-09-04 on
ADRs 0070 and 0071, superseding 6F; 6K-c added the same day on ADR 0073)~~ ~~now a 36-row wave table,
counted directly 2026-09-05~~ ~~now a 38-row wave table, counted directly 2026-09-05~~ ~~**now a 44-row
wave table, counted directly 2026-09-06**~~ (six rows added since the 38, by ADRs 0090–0094 — 6J-d,
6R-b, 6T2, 6W, 6V and 6X, each naming its own record in its row) — **now a 45-row wave table, counted
directly later on 2026-09-06: ADR 0092 Amendment C added the 6T-a row**. The 36 above
grew by two, not thirteen: **6K-g and 6K-h were found to be real waves with full plans and shipped
commits (`52e3c70`, `e90ccc8`) that had never had a table row at all**, discovered only by
cross-checking `git log` against the table (`docs/WORKFLOW.md`'s new *"the scribe runs after the
commit"* section records why this kept happening). All seven original owner decisions are closed.

**Twenty-three waves are DONE**, ten more than the last count: the original thirteen — 6A, 6H, 6A3,
6B2 (2026-09-03); 6C, 6D (shipped 2026-09-03, DONE marker added that pass — a pre-existing
documentation gap, not new work); 6E, 6G, 6I2, 6M (2026-09-03/04, merged at `ce77171`); 6S
(`280daa4`, `a2bff48`), 6J (`c8ba3af`, `a68482d`) and 6P (`38268b5`), all 2026-09-04 — plus ten rows
this pass reconciled against `git log` rather than left unmarked: **6K's whole family**, all closing
2026-09-05 — 6K-a and 6K-b (`30c3bcb`/`4dc08e0`/`30d419b`/`e664e33`, 2026-09-04), 6K-c (`56b6815`),
6K-d and 6K-e (one commit, `d4e58a4` — the hash exists, it simply had no `(6K-d)`/`(6K-e)` tag in its
subject and fell through the first pass's grep), 6K-f (`827e1e1`), 6K-h (`e90ccc8`), 6K-g (`52e3c70`),
6K-j (`151429f`) — and **6Q**, via 6Q-a (`9e9d54e`), 6Q-b (`59f8669`) and 6Q-c (`14cef90`, closed this
pass with its own gate run and visual verification — see its section for the focus-trap defect found
and fixed). ~~13 + 10 = 23, of 38.~~ ~~Corrected 2026-09-06: 24 of 38 — 6U closed~~, `38d5cad`,
ADR 0087's hob-seat fix, gates all green (see its own wave section for the full evidence). Five
shipped commits bundled inside
`93e9bc3`/`75668b8`/`dfa6198` — **6A2, 6A4, 6B, 6I, 6L** — now carry a recorded
certification verdict from the 2026-09-05 audit below (three CERTIFIED WITH FINDINGS, two CERTIFIED;
none NOT CERTIFIED) — check each wave's own section for the finding it carries before reading it as
fully closed. ~~**6R and 6T remain open**, and **6K-i remains genuinely unstarted** — no commit, no
plan section, only the header-block mention and its "unadjudicated" row; it begins with an ADR 0079
adjudication rather than a fix.~~ **Struck 2026-09-06, and both halves of that sentence about 6K-i were
false when written**: 6K-i had a full 179-line plan section in the milestone file *and* a finished
implementation at `deb237f`, in an agent worktree, the whole time. 6R closed the same day. See the
2026-09-06 recount below. **6N is no longer fully unstarted**: two of its four sub-waves are
dropped — the owner descoped the wall-coverage bars 2026-09-05 ("skip it in general for now... not
critical and on mobile it will take a lot of place"), which drops **6N-c** (the bars) and **6N-b**
(the coverage query 6N-c was its only reader for) — and **6N-0 closed 2026-09-06** (below). ~~**6N-a**
alone remains open.~~ **6N-a closed 2026-09-06 as well, `7ad15e1`** — it too was finished in an agent
worktree before this file said so. The whole 6N chain is now closed: two waves delivered, two dropped.

**Corrected again 2026-09-06: 27 of 38 — 6J-c, 6J-d and 6N-0 closed**, on one branch
(`wave/6j-cd-along-wall-chain`) and one merge to `main` at `e7eba07`: `2bdd923` (6J-c), `cf53e8e`
(6J-d and 6N-0 together), `b4d93c7` (a fix Amendment B owes 6J-d, below). **6J-c** gave
`alongWallPositionFollows` a production reader — `setCabinetDepth` now shifts each wall-B placement
along its wall by the chain its catalogue entry declares, closing a composition defect where
`base-corner-return-320` overlapped wall A's corner by 80 mm and the wall corner return overlapped it
by 31 mm, invisible to `validateDesignForCatalog` because that validator never compares a wall-A
coordinate against a wall-B one (recorded, not fixed, as `docs/BACKLOG.md` entry 50). **6J-c exposed a
second defect it did not fix**: `Design.emptyColumns` and `Design.columnExtents` stayed at the
coordinates the slid placements had just vacated, so at 700 mm on the seeded kitchen four standing
wall-B runs were recorded as free space, `voids` went 3 → 12, and `validateDesignForCatalog` returned
five `EMPTY_COLUMN_OVERLAPS_PLACEMENT` refusals at the `PUT` seam — **a 700 mm kitchen could not be
saved at all.** [ADR 0090](decisions/0090-a-frozen-space-slides-with-its-run-and-follows-the-body-it-recorded.md)
adjudicated this the same day, ruled the two waves land together on one branch, and opened **6J-d** to
close it. **6N-0** shipped in the same commit as 6J-d, resizing the seeded room to `3560 × 2920` —
needed because the far-end-of-wall defect Amendment B found below is invisible in the pre-6N-0 2830 mm
room. Full measurement, the two rulings ADR 0090 overturned against its own tests before either
reached `main`, the residue this branch introduces, and the merged-tree gate numbers are all in
`milestones/M6-price-and-global-settings.md`'s own close-out sections for these three waves — read
them there rather than through this summary. **ADR 0090 also amends ADR 0088 decision 1** — so
**6K-i's plan changed before it was written** and 6K-i is now sequenced after 6J-d (same file; do not
dispatch both into one tree).

**Corrected again 2026-09-06: 31 of ~~44~~ 45 — 6R, 6R-b, 6K-i and 6N-a closed** (the denominator
moved later the same day, not the numerator: ADR 0092 Amendment C added the 6T-a row), all on branch
`wave/6r-control-shapes-and-strip-row`, with the gates run on the merged tree by the coordinating
session rather than accepted from an agent. **6R and 6R-b shipped in one commit, `aa6ad9e`**: 6R is the
three control shapes (a six-decor list for PAL, a RAL picker for MDF, two swatches for veneer), the six
decors the 3D approximates, and the adapter's finish table made **total** over the domain's declared
palette by type annotation; 6R-b is [ADR 0094](decisions/0094-the-strip-gets-its-own-row-and-containment-is-measured-against-its-own-band.md)'s
own wave, opened the same day — on desktop the settings strip takes **its own full-width grid row**,
because 6R's shipped two chips were cut to 28 px on a flagged design at every desktop width below
1150 px and the settings trigger stood 39.06 × 44.00 px over the price bar, with all ten gates green
over it. **6R-b's cost is stated rather than absorbed**: about **44 px of desktop canvas at every
width** (the measured band is 45 px — 44 of content and the band's own 1 px rule; the canvas box goes
from y 55, 1440 × 845 to y 100, 1440 × 800), and a narrow departure from frame D2E, which
[ADR 0082](decisions/0082-the-settings-strip-wraps-and-nothing-leaves-the-viewport.md) decision 6
already permits — a frame does not answer *"may a control leave the screen"*. **6K-i shipped at
`deb237f`** and **6N-a at `7ad15e1`**, both implemented in agent worktrees on 2026-09-06 and merged
onto this branch; **`1116ae9` closes four review findings across the two, all test-strength, with no
production change**. **One item inside 6K-i is a recorded disagreement rather than a defect, and the
reviewer asked for it in the close-out**: the merge receives the whole recorded map, so every
*occupied* column's vertical axis and `w` are carried from the pre-command derivation and not only from
the document's stored entries — wider than ADR 0088 decision 1's literal words, value-identical in
practice, and what makes the key space work. Read it at the wave's own close-out in
`milestones/M6-price-and-global-settings.md`, not here. **Gate numbers, merged tree, coordinator's own
run:** `pnpm ci:local` PASSED, all ten gates — domain **2996**, persistence **177**, three-adapter
**2328**, web **1643 passed + 4 skipped**, e2e **99 passed + 1 skipped**. The 2996/2328 figures are the
tree after `1116ae9`; the full ten-gate run was at 2993/2327, before those four test additions.

**The process failure this pass exposed, recorded because this project records what its process costs.**
**Two finished waves sat invisible in agent worktrees for a day while this file called one of them
unstarted.** 6K-i was written here as *"genuinely unstarted — no commit, no plan section"* when it had a
179-line plan section and a working implementation at `deb237f`; 6N-a was listed as simply open with its
commit already written at `7ad15e1`. The consequence was not a lost commit but a lost *bearing*: **M6
looked further from done than it was**, and a wave that was ready for review was described as one that
had not begun. The cause the owner named is worth writing down plainly — **sessions hitting the 5-hour
context limit mid-wave and never reaching a merge**. Work finished in a worktree stops existing for
every later reader the moment the session that made it ends, because nothing but that session's memory
connected the branch to the tracker. The mitigation this file can carry is the same rule `WORKFLOW.md`
already learned once (*"the scribe runs after the commit"*), extended one step: **a wave is not recorded
as open once its commit exists — it is recorded as implemented-and-unmerged, with the commit hash and
the worktree, before the session that built it can end.** Until that is habitual, a `git log` sweep of
every worktree branch is the only thing standing between finished work and a tracker that denies it.

~~**M6's remaining work, stated exactly: 6T, 6T2, 6W, 6V, 6X — five waves, and both gates just
cleared.**~~ ~~**Corrected 2026-09-06, later the same day: six waves — 6T, 6T-a, 6T2, 6W, 6V, 6X.**~~
~~**Corrected again 2026-09-07: three waves — 6T2, 6V, 6X.** 6T, 6T-a and 6W are done and sit on
`wave/6t-finish`, ready to merge; the paragraph two below carries their close-out.~~ **Corrected
again 2026-09-07, at the end of the day: no wave remains. 6T2, 6X, 6X-a and 6V all closed and merged
— see the close-out paragraphs below**, and note that the count grew a row on the way: ADR 0093
Amendment A §6 opened **6X-a** after 6X's QA, so the table is 46 rows.
6T (hardware priced per mechanism, ADR 0092) lands on one branch with **6W** (a tier that prices below
the default); **6T2** (the two sink extras) follows 6T in the same files, never in parallel and never
beside 6P. **6V** (a selection counted by what changed, not by what colour it is, ADR 0091 decision 6)
was gated on 6R and is now unblocked; **6X** (the slide is witnessed by an assertion, ADR 0093) was
gated on 6K-i and is now unblocked. ~~**6T is already partially implemented, and it must not be lost:**
**8 uncommitted files** sit in the agent worktree `agent-ac47cf4d0050600d5`, based on current `main` — a
new `packages/configurator-domain/src/hardware-mechanisms.ts`, two test files, and edits across the
pricing modules. It is **unreviewed and uncommitted**; whoever picks 6T up starts by reading that
worktree rather than by writing the module again. This is the same failure mode the paragraph above
describes, caught while it is still recoverable.~~ **Superseded the same day: that work was not lost.**
It is committed, reviewed, and on a branch — the two paragraphs below say exactly where.

**Superseded 2026-09-07 by the close-out three paragraphs below — 6T is DONE, with 6T-a and 6W
beside it, and the branch is ready to merge. The figures in this paragraph are a wave out of date
and are kept for the dated record.** **6T is implemented, adversarially QA'd and reviewed — and it
is not merged.** It sits on branch
**`wave/6t-finish`**, which has **not** reached `main`, so 6T is neither DONE nor open: it is
**implemented-and-unmerged**, the state this file's own closing rule requires for a commit outside
`main`. Five commits, in order: `b93f8a5` (work in progress), `0d0ee61` (the wave), `88f85e2` (**53
tests added by QA**), `e9ab7b2` (the stale per-handle vocabulary retired) and `bf2ba61` (ADR 0092's
Amendment C). Both reviews ran — logic and clean-code. **Provenance of every number in this paragraph:
the coordinating session that ran the gates reported them, and no dated record inside `docs/` carries
them yet** — the milestone file's own 6T close-out is still owed and is where they belong. As
reported: **ten `ci:local` gates green at `0d0ee61`**, and the suites at `e9ab7b2` stand at domain
**3099**, persistence **177**, three-adapter **2328**, web **1650 passed + 4 skipped**.

**A sixth wave now exists — 6T-a, one push-to-open predicate — and it changes the branch grouping.**
Opened by [ADR 0092](decisions/0092-hardware-prices-three-mechanisms-and-a-sink-carries-two-extras.md)
**Amendment C**, on the owner's ruling of 2026-09-06 that push-to-open is a manufacturer cost and must
be priced; specified in full in `milestones/M6-price-and-global-settings.md`'s *Wave 6T-a* section.
Tier **Full**, gate **6T**, and it is being implemented now. What it repairs is **6T's own quantity
basis**: 6T counts a latch only where a placement **records** `handle: "push"`, so the shipped demo's
16 top-row latches bill at **zero**, while a recorded `push` on a body whose definition declares
`canHandle: false` keeps its handle bars in the scene and is billed a latch anyway — one rule decided
twice, once in the domain and once in the adapter. Read the wave section and Amendment C for the
detail rather than this summary. **The grouping ADR 0092 decision 12 set has grown by one: 6T + 6T-a +
6W reach `main` together on one branch, green under `pnpm ci:local`, in the order 6T → 6T-a → 6W
within the branch.** None of the three runs beside another, nor beside 6P or 6T2 — all four edit
`sample-price-book.ts`. **6T2 remains independent and may land on its own branch.**

**Closed 2026-09-07: 6T, 6T-a and 6W — 34 of 45 — on branch `wave/6t-finish`, ready to merge and
not merged.** Commits in order: `0d0ee61` (6T), `88f85e2` (its adversarial QA), `e9ab7b2` (the
per-handle vocabulary retired), `bf2ba61` (ADR 0092 Amendment C), `0a9ce1a` (6T-a, plus ADR 0092
decision 16), `fb127b8` (6T-a's QA), `1d6fc7e` (6W), `ca35b96` (6W's QA). **What the three did**, in
one line each: 6T moved hardware billing from per-cabinet-handle to **per mechanism** — hinges (2
per leaf, 3 above 900 mm), drawer runners, push latches — making the seeded kitchen's basis **74
hinges + 5 drawers**; **6T-a** fixed what 6T inherited, that pricing read the *recorded* handle mode
while the product decides push-to-open by whether the bar is hidden, so the demo's nine top-row
placements carried **16 latches billed at zero while the panel told the customer they were
push-to-open** — one predicate (`isPushToOpen`) is now published by the domain and called by both
the scene and the price; and **6W** stopped `NegativeTierDeltaError` reaching the settings sheet for
a hardware tier that legitimately prices below the default, **with the material refusal intact**.

**Verification actually performed, recorded because the repository carried no dated evidence of it
until this pass** — an earlier scribe pass flagged that gap and this closes it. 6T: adversarial QA
(53 tests), logic review (Full), clean-code review (Full). 6T-a: adversarial QA (49 tests), logic
review (Full). 6W: adversarial QA (39 tests), logic review (Full). **Final state at `ca35b96`, run
by the coordinating session itself: all ten `pnpm ci:local` gates PASS; `pnpm test` 7 387 passed / 4
skipped across 334 files; e2e 99 passed / 1 skipped.** That single run is the gate evidence for all
three waves; the intermediate figures this file carries for `0d0ee61` and `e9ab7b2` are superseded
by it.

**Closed 2026-09-07, later the same day: 6T2, 6X, 6X-a and 6V — 38 of 46 — and every M6 wave branch
is now merged to `main`.** The merges, in order: **`825ba43`** (6T2), **`9f5a4f6`** (6X and 6X-a
together), **`c7c9743`** (6V), each following `857a29e`, which took 6T, 6T-a and 6W off the
implemented-and-unmerged list. Two fixes come after the merges and are part of the record rather than
tidying: **`88f06ba`** corrects two of 6V's criterion sentences that were written against cases that
do not exist, and **`bdef351`** closes the two documentation findings 6X-a's late review raised.

**What the four waves did**, one line each, with the detail at each wave's own close-out in
`milestones/M6-price-and-global-settings.md`. **6T2** — a sink is a **declared** catalogue fact, the
dish rack's host is **derived** (the lowest wall-band body, same wall, at least one door leaf,
strictly overlapping), and both extras are priced per sink at **20 000** / **40 000** minor with
neither drawn. **6X** — ADR 0090 decision 6 finally has an assertion that goes red when the slide is
removed, after QA had measured that removing it was **byte-identical over 284 trails** and green
across all **4 554** tests. **6X-a** — the slide's *direction* is witnessed: swapping the depth
operands moves a member-less extent **100 mm the wrong way**, which needed a declared design with two
columns exactly **200 mm** apart, because the shipped kitchen has no such pair — which is why the tree
stayed green. **6V** — the selection outline is drawn in **two passes** (a near-black casing `0x101010`
under the red core), so a front cannot equal both: swept over the 24-bit cube, the nearest any colour
gets to both is **121.4** against the instrument's **60-unit** tolerance, and the pixel counters now
measure a **difference** rather than a colour, with the positives **tripled** — the sink patch reads
**10 722** where the retired counter read **3 603**.

**Verification actually performed, recorded here because only the session that ran it holds it.**
**6T2:** adversarial QA (**289 tests**) and a **logic review (Full)**. **6X:** adversarial QA and a
**logic review (Full)**. **6X-a:** adversarial QA and a **logic review (Full)** — **and the review ran
*after* the merge**, a sequencing error by the coordinator, stated rather than smoothed over. It found
**no blocker**; the two documentation findings it did raise are fixed at `bdef351`. **The reviewer
also could not execute** — the tree it was given was on another branch — so **its confirmations of the
red sets are re-derived by reading, not re-run**. **6V:** adversarial QA (**4 tests added**,
`bba4b1b`) and **no separate logic review**; the QA pass was adversarial and thorough, and that is the
whole of the review this wave received. **Final state at 6V's merge, run by the coordinating session
itself: all ten `pnpm ci:local` gates PASS**, `pnpm test` **7 971 passed / 4 skipped**, **e2e 110
passed / 1 skipped**.

**Five things from these waves that are recorded rather than summarised, because a summary loses
exactly what makes them useful.**

1. **Two of 6V's criteria were written against cases that do not exist, and were corrected rather
   than satisfied** (`88f06ba`). **`veneer.nuc` does not break `redTint`** on the tone-mapped render:
   its brightest pixels measure **49, 47 and 50** against a threshold of **50** — unsatisfiable by one
   unit, where the 6M guard's 137 is model arithmetic tone mapping never spends. **And the mark cannot
   be differenced:** the flagged total moves the canvas box (`y 100 h 800` → `y 114.19 h 785.81`), so
   **19–43 % of every rectangle moves** and differencing would measure layout. **`redTint` and
   `blueTint` therefore survive under work item 3** — colour-keyed, each declaring the fixture property
   that makes it valid.
2. **A selection outline was itself being counted as a mark** — **6 454 pixels** of red excess on an
   **unmarked** body against a threshold of **50**, and nothing asserted otherwise. Now pinned.
3. **Nothing witnessed the casing pass on screen, and the differencing counter cannot see it.** Its
   count is indifferent to the front colour — **10 104 / 10 102 / 10 720 / 10 722** across four fronts
   — so the casing was measured directly instead: near-black at tolerance **40** reads **1 923** pixels
   selected against **0** unselected. QA closed this.
4. **The inspection half of 6V's criterion was performed**, and it is recorded because a criterion
   asking for an inspected render is not discharged by a count. On `#ff2d2d` and `#cc2222` the
   near-black casing traces the carcass, both door divisions and the sink rim, and **the red core is
   invisible — the rim does all the work**; on `veneer.nuc` the core dominates with the casing as a
   thin rim.
5. **Still owed: the CI runner artefact.** 6V's last criterion asks for **runner** evidence and every
   figure above is a **local** run. It is owed, not done.

**6T2's QA found two criteria passing on implementations that did not satisfy them**, which earns its
own line because both survived the whole suite: a hard-coded **`entry.wall === "A"`** in the host
resolution survived all **3 225** domain tests — the shipped kitchen's sink is on wall A, so a literal
naming the wall reads identically to a comparison that derives it — and reverting **`isUnplacedLine`**
(`apps/web/src/price/price-breakdown-model.ts:263`, the predicate ADR 0092 decision 11 planned as
`isWholeKitchenLine`) to its old negation survived all **1 673** web tests, which is the exact trap
that criterion was written for.

**What M6 still owes before it can be called closed.** Three things, and none of them is a wave:
**6V's CI runner artefact**; **6W's criterion 4**, met in code under an architect's interim and not
with the owner's words; and the **six open owner inputs** below. **M6B — Internationalization is in
progress on its milestone branch. Gate O1 closed on 2026-09-07 with the owner's 13-line Romanian
edit set (12 changed values and one whitespace-only line); ~~6B-a through 6B-d are complete, and 6B-e
is next.~~ **Corrected 2026-09-10: every wave from 6B-a to 6B-j is complete, the last two at
`87429ca` and `aff9a2c`, and the build scope is finished.** ~~Gate O2 is still the hard stop — it is
now the *only* one — and no agent may call the Russian approved.~~ **Corrected 2026-09-11: Gate O2 is
closed — the owner approved all 235 leaves. Only the force-push remains, now explicitly authorised.
See the banner at the top of this file.**

**Open owner inputs carried out of M6, all unresolved.**

- **The three drafted push-to-open rates (40 / 120 / 100 MDL)**, which currently invert the tier
  ordering — Hettich above Blum. ADR 0092 open input 1.
- **Whether an out-of-bounds sink still bills its rack** — worth **40 000 minor** per sink, and a gap
  in ADR 0092 decision 10's contract rather than a defect against it. **ADR 0092 open input 7**, added
  at 6T2's close-out.
- **The settings sheet's blank badge for a below-default tier** — `inclus` / *(blank)* / `de la +…`
  down the three rows, where a blank between two figures reads as *"price unavailable"* rather than
  *"cheaper"*. ADR 0092 open input 4.
- **The *De la* interim** — 6W left the claim true rather than qualified under an architect's interim,
  where the criterion asks for the owner's words. ADR 0092 open input 4.
- **The two drafted accessory names**, and the breakdown's category word for them. ADR 0092 open
  input 3.
- ~~**`docs/BACKLOG.md` entry 54** — cabinet depth changes material and not price — which needs the
  owner's own manufacturer to answer.~~ **Half answered 2026-09-07 —
  [ADR 0100](decisions/0100-depth-is-priced-by-a-dashboard-editable-multiplier-on-the-600-mm-base-and-it-is-deferred.md).**
  The owner ruled the **shape**: one depth coefficient multiplying the 600 mm base, owned as a
  dashboard-editable setting, chosen over a per-cabinet 600/700 mapping. *"Like fifteen percent"* is a
  working figure and not a committed rate, and the owner explicitly postponed the implementation. **It
  is no longer an open question to put to them** — what remains is the manufacturer's rate, which is
  the owner's to obtain when they return to it. Do not plan a wave.

**Two things these waves hand the owner, and both are now load-bearing rather than pending.**
**First, the three drafted push-to-open rates (40 / 120 / 100 MDL).** They were safe to draft only
while nothing depended on them and Amendment C ended that: measured on the shipped demo, the
hardware line rises **+640 / +1 920 / +1 600 MDL** per tier, and at 16 latches **Hettich (11 340
MDL) overtakes Blum (11 335)** — an ordering **ADR 0070's own totals contradict**. Nothing refuses
and no document is corrupted, and no expectation is pinned to the magnitudes (assertions compute
`count × the book's own rate`), but the most expensive tier a customer sees is currently decided by
a number with no supplier source. ADR 0092 open input 1. **Second, 6W's criterion 4 — the *De la*
claim — is met in code and not in the record.** It asks that the claim be either true or qualified
and that the choice be recorded **with the owner's words**; the wave left it **true, not qualified**,
under an architect's interim marked pending owner review, and **the owner has not ruled**. The
interim's reasoning is that the disclaimer scopes the figure to this kitchen pre-measurement rather
than claiming a cross-tier floor, and that the figure re-derives when a tier is chosen. **The
constraint on the owner's options, found by 6W's review: `exactDelta` discards the magnitude, so any
copy naming how much cheaper a tier is needs domain re-plumbing, not a string change.** A related
copy call is open on the same surface — a below-default tier makes the sheet read `inclus` /
*(blank)* / `de la +…`, and a blank between two figures reads as *"price unavailable"* rather than
*"cheaper"*. Both are ADR 0092 open input 4.

**One premise inside ADR 0092 Amendment C was wrong and is corrected.** It claimed
`TOP_ROW_Y0_M * 1000` evaluates to `2200.0000000000002`; it is exactly `2200`, and the
millimetre-literal rule stands on readability instead. `docs/milestones/M6-price-and-global-settings.md`
already carries the correction at the criterion; **checked this pass, ADR 0092 itself never asserted
the float claim**, so there is nothing to unwind in the decision record.

**The residue these waves leave is not closed by them, and it is introduced by them, not
inherited.** `setCabinetDepth` obeys ADR 0090 Amendment B's rule that a room-derived cap may bound
what the map publishes and may never rewrite what the document records. `setWidth` and `insertBody` do
not: `CommandContext.columns` hands them the **published** map and their `effect.columns` replaces the
record whole, so an unrelated resize on a wall the capped space has nothing to do with — wall A,
while the capped space sits on wall B — still takes a recorded far-end space from 600 mm to 500 mm,
permanently and silently. **At `e28ab25`, before this branch, the depth command slid no extent at
all, so a far-end space was never pushed past its wall and was never capped — there was no loss on
this path on `main`, in either direction.** This is the branch's own residue, not a pre-existing one
inherited from before it. Direction is already ruled, not merely observed: the wall-end cap should
preserve the column's key, and `setWidth`/`insertBody` should then be handed the recorded map rather
than the published one. Recorded as `docs/BACKLOG.md` entry 52, unscheduled.

**Two rulings inside ADR 0090 were overturned by the wave's own tests before landing, and both
wrong answers are kept in the record rather than erased.** The first — a member-less space with no
recorded source keeps its coordinate — measured wrong in seven of eight legacy scenarios and was
overturned by a four-rung information ladder the same day (Amendment A). The ladder's own claim that
"no space is lost" was then itself found wrong by adversarial QA on the branch: a space at the far end
of a wall lost 100 mm permanently through the room-derived cap, a case neither prior measurement had
reached (Amendment B). **Six tests were declared invariants before either ruling was made, and neither
wrong ruling was allowed to edit them to pass** — two of the six could not go green under the first
wrong ruling and the implementer escalated rather than weakening them, which is what surfaced the
ruling as the error rather than the tests. All six now pass with only their anchors moved, every
expected value and generator range unchanged. This is the strongest evidence this project has that its
invariant discipline works: two wrong rulings were tried against the same six tests in one wave, and
the tests were never what gave way.

**The gates were run twice against a tree still being written this pass**, producing numbers a wave
out of date before the final merged-tree run superseded them — the same freeze this project already
requires of QA and review applies to whoever runs the gates. The number below is the final run, at
`e7eba07`: `pnpm ci:local` PASSED, all ten gates. Domain 2929 passed, three-adapter 2204 passed,
persistence 177 passed, web 1601 passed / 4 skipped.

**Certification audit closed 2026-09-05, run at `59f8669` — all five shipped-but-uncertified M6 waves
now have a recorded verdict.** 6A4 CERTIFIED (6/6 mutations killed). 6B CERTIFIED (10/10). 6A2
CERTIFIED WITH FINDINGS (4/6 killed by 6A2's own files, 6/6 by the full suite). 6L CERTIFIED WITH
FINDINGS (8/9). 6I CERTIFIED WITH FINDINGS (7/7). None NOT CERTIFIED, and all five still hold at
`59f8669` — no wave was silently broken by a later one. **Worth recording once, not five times: in 3
of 5, the wave's own guarantee is covered by ANOTHER wave's literals, not its own** — 6A2's name
through wave 5B8's, 6L's declaration through 6B2's price step, 6I's dishwasher floor through the
domain test while the adapter test named for it is inert. Each chain was closed 2026-09-05, and each
runs through a file its own wave does not own. See each wave's own section in
`docs/milestones/M6-price-and-global-settings.md` for the wave-specific detail; `docs/BACKLOG.md`
entries 42-47 queue the code-level findings the same audit turned up.

**Closed 2026-09-05 — verified against the tree, not just the milestone prose.** ~~Two call sites
still hard-code the pre-6J cabinet depth, and this is the largest open thing wave 6K carries.~~ Found
2026-09-04 while ruling on
[ADR 0073](decisions/0073-a-frozen-extent-records-the-body-its-depth-came-from.md) and recorded as
that ADR's finding; fixed by wave 6K-b (`4dc08e0`, `30d419b`). Confirmed 2026-09-05:
`packages/configurator-domain/src/commands/insert-fit.ts` (`resolveDepthM`) now reads "the design's
own setting, not a module constant (wave 6K-b)" in its own doc comment, and
`apps/web/src/scene/kitchen-stage.tsx` no longer imports `WORKTOP_DEPTH_MM` at all — it reads
`state.design.settings?.cabinetDepthMm ?? DEFAULT_CABINET_DEPTH_MM` and passes
`wallDepthMm: wallCarcassDepthMm(cabinetDepthMm)` beside it, exactly as 6K-b's acceptance criteria
required. Classified as an implementation defect against ADR 0055 decision 1, **not** a contract
gap — both were wave 6K-b's, and the second is what gated its *"changing it visibly changes the
model"* criterion, now met.

**Two review debts were incurred on 2026-09-04 and are owed rather than skipped.** 6P never received
a logic review — the reviewer was lost to a spend limit mid-run; its adversarial QA did run in full
and both findings were fixed and mutation-verified. **6J-b has had no adversarial pass at all.** Both
shipped on the coordinator's own gate run rather than on a completed review pair.

**Measured on the merged tree at `38268b5`, by the coordinating session running the gates itself:**
format, lint, typecheck and boundary all 0; domain **2440**, three-adapter **2077**, web **1329
passed + 4 skipped**, persistence **177/177**, **e2e 57 passed**. Persistence and e2e are the two
gates neither parallel worktree could run — `.env.*.local` exists only in the main checkout, so the
worktree's persistence "green" was 86 skipped tests. Both are genuinely run at this commit. Parallel
worktrees were torn down at the owner's instruction on 2026-09-04; development continues on one
sequential line.

**Superseded by the paragraph above; kept for the dated record. Measured at `ce77171`** — the coordinating session ran the gates itself rather than accepting an agent's report,
which `WORKFLOW.md`'s closing step requires: nine of ten `pnpm ci:local` gates green (format, lint, typecheck, test,
e2e, build, boundary, lockfile). Domain 102 files / 2044 tests, persistence 15/177, three-adapter
48/1767, web 84 files / 1280 passed + 4 skipped, **e2e 57 passed**. `sca` failed the whole session on
`ERR_SOCKET_TIMEOUT` reaching `registry.npmjs.org` — environmental, not caused by any diff in this
branch.

**Owner questions this pass surfaced — see the milestone file's own wave sections for the detail
rather than restating it here.** The price delta's **anchor was answered 2026-09-04**, accepted
pending the owner seeing the result on screen (wave 6G close-out); its **rounding direction is also
ruled 2026-09-04** — rounding stays up everywhere, the objection about "de la" promising "possibly
more" is overridden rather than dissolved (a *De la* figure must never quote under the true price),
and the amplification a delta gives that rounding is now an accepted cost, not an open defect (same
close-out). **A stored material/hardware tier the price book no longer offers is no longer open** —
ruled 2026-09-04 and deferred with a home, [ADR 0072](decisions/0072-price-book-versioning-is-deferred-to-the-manufacturer-dashboard.md):
versioning and stale-price handling belong to the manufacturer dashboard, M6 adds no field, version
or migration for it, and today's book edits migrate any affected stored design in the same commit.
**Five more owner rulings, 2026-09-04, close the rest of M6's *Added 2026-09-04 with waves 6P–6T*
open-input list**: each material's default finish (Alb/white/Stejar), the book's default material
tier (PAL for both the priced baseline and the delta basis), handle pricing (never — hardware prices
mechanisms only), a legacy `clay`/`sage` document's material (stays PAL, colour lost, against the
recommendation), Egger decor codes (never shown to the customer), a second sink base (two sinks, two
racks, never de-duplicated), and the four unruled strings (ship as drafted placeholders; all
customer-facing copy becomes dashboard-editable later, alongside ADR 0062's price-book seam — not M6
scope). **The scene warning hidden behind §9's sheet while it is open is also ruled — accept as
built, no change**, with the accepted trade recorded (the `role="status"` region still announces an
overflow to a screen reader while invisible behind the sheet). **The two remaining architect-recorded
questions are also ruled, 2026-09-04 — both accept as built.** The scene warning and the flagged
total sitting far apart on screen (55.5 px mobile / ~780 px desktop, wave 6M close-out) stand: the
owner saw the rendered screenshot and accepted it, on the reasoning that the two strings answer
different questions (ADR 0065 decision 7b) and are not the same-string-twice case the product
otherwise hides. And ADR 0069's own reserved question — should the product *offer* an insertion
opening that lies wholly past the end of a wall — is closed **never**, detailed above; it turned out
to already be shipped as `clip-empty-columns-at-wall-end.ts`, unconnected to the question until this
ruling. **`docs/milestones/M6-price-and-global-settings.md`'s *Open questions gating this phase* now
holds only two non-blocking content slots** (sample/commercial price amounts; what the estimate
includes) — no open decision remains. **A correction to ADR 0060 decision 4's wording is appended to
that ADR directly**, not restated here.

6L runs before both 6B and 6G; 6I2 lands before 6J. Do not start a wave without reading its section —
several carry criteria inherited from another wave, including two now owed by 6J: the command-path
assertion at 700 mm (6I2's close-out, in the milestone file) and the wall-map-versus-base-formula
catalogue fact (6A3's own punch list, item 3, in the milestone file — not separately listed here).

**M5 wave 5E is still owed** and is described above under *What is open right now*. It is not next
only because M6 does not depend on it. Before writing an assertion for it, read **ADR 0035** (stepper
mechanics), ADR 0032 (disabled-with-reason), ADR 0034 (the chip-row-to-column seam 5D2a/5D2b kept),
then `milestones/M5-width.md`'s own *What 5D2c built* section if more detail is needed. ADR 0024's
reachable rejection banner is also 5E's.

---

What 5E must verify, briefly: a real touch digitiser (not synthesised), a mobile GPU and device pixel
ratio, iOS Safari, and ADR 0023's compatibility-mouse-event fix under a real digitiser — all currently
verified under emulation only. A handset pass needs HTTPS or a tunnel: over plain HTTP the `Secure`
write-token cookie is silently dropped, which renders the panel read-only via `canWrite` and looks
like a bug but is not one. The mobile selection-highlight visual assertion no longer exists at
390×844 (superseded by the sheet covering that patch of scene) — it is the suite's one `test.skip`,
and mobile keeps M2's gate proper: a real touch selects the intended body and slot.

Everything M5 needed from M4 that is closed: `sizesMm` (wave 5B gave seeded entries their sets); width
chips staying honest about `free`/`blocked` (ADR 0034, `setWidth` is the sole authority). What is
still open is listed under *What is open right now* above.

**M6 owns the control; M5 owns the geometry (owner, 2026-08-27).** Worktop depth is a single declared
600 mm constant in M5 — no UI, no schema field. `milestones/M6-price-and-global-settings.md` work item
4 adds the control. Every question about a worktop depth that *changes* travels with the control to
M6.

## Keeping this file honest

Update it when a phase changes state, not in a batch later. Two rules, both learned the hard way in
this project:

- **Copy quantitative claims from a command you ran, or from a dated record that ran one.** Test
  counts here were wrong once because they were carried forward from a commit message instead of
  counted.
- **Record what is not met, at the criterion.** M2's status claimed its persistence criteria were met
  for several hours after a gap was found. An unmet gate that is written down is manageable; one that
  is quietly assumed to be met is not. The same discipline applies to this file's own claims about
  other documents: this pass found a stale "still open" list inside
  `milestones/adversarial-review-remediation.md`'s own status banner, and a stale "not yet fixed"
  claim about the save coalescer in this file — both are corrected above, at the record, not silently.
- **A commit in a worktree is work this file must already know about.** Added 2026-09-06, after this
  file called wave 6K-i *"genuinely unstarted — no commit, no plan section"* while both existed, and
  listed 6N-a as open with its commit written. An unmerged branch is invisible to every reader who was
  not in the session that made it, and sessions end mid-wave at the 5-hour context limit. Record a wave
  as **implemented-and-unmerged, with its commit and its worktree**, the moment the commit exists —
  never as open. ~~The live instance of the same hazard is the partially-implemented 6T in
  `agent-ac47cf4d0050600d5`, named above so it cannot go the same way.~~ **Closed the same day, and
  the rule did its job: that 6T work was committed, QA'd and reviewed onto `wave/6t-finish` rather
  than stranded.** 6T is now recorded above in exactly the shape this rule asks for —
  implemented-and-unmerged, with its commits and its branch — and **`wave/6t-finish` is the live
  instance to watch**: ~~it holds 6T and is where 6T-a is being written~~ **updated 2026-09-07: it
  holds all three of 6T, 6T-a and 6W, each closed out with its commits, and it is green on all ten
  gates at `ca35b96` and ready to merge**, and nothing on it has reached `main`. ~~**The rule's own
  test is whether that sentence stays true until the merge**~~ **The rule passed its test, 2026-09-07:
  the three merged at `857a29e` while still recorded as DONE-and-unmerged, and no reader in between
  could have mistaken them for unstarted work.** **There is no live instance left to watch** — every
  M6 wave branch is merged and `main` is at `bdef351`. The next branch to carry unmerged work inherits
  the rule.


## Moved from STATUS.md on 2026-12-11

On 2026-12-11 `docs/STATUS.md` was rewritten as a short current-state page. Its former sections 1 to 3 (current
position, the phase table, what was open) follow verbatim from `docs/STATUS.md` at `1c0bad70` (lines 12 to 544).
Links in it resolve from `docs/`; plan paths `milestones/<name>.md` now live in `milestones/done/` unless the plan is
still Planned. Open items it carried were copied into `docs/backlog/open.md` (entries 333 to 341).

### 1. Current position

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
[`OWNER_FEEDBACK.md`](archive/OWNER_FEEDBACK-2026-11-14.md), *Round 2026-11-14*. M11 had merged as PR #17 (`c48992e8` is the base, per the plan header).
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

### 2. Phase table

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
| M10 Manufacturer price dashboard | **Done 2026-11-11, archived** (section 1, *M10 CLOSED* entry; gate figures there). Everything after this sentence in the cell is the earlier history and is superseded. *Earlier:* **In progress** (2026-11-09, rewritten; the 2026-11-04 text was stale). Merged on `m10-price-dashboard`, pushed only up to `a6b23c18`, later commits local (corrected 2026-11-10; per the 2026-11-09 entries in section 1; the R4a/R4b merge state is not restated here): R5b, T4, T5, Q3a-Q3d, Q4, Q5a, Q5b, Q5c, Q5d, the e2e rewrite, R4c1. **Update 2026-11-10: R4c2 merged (`a9a35ce1`) and R4c3 merged and closed (`c9dd3536`); nothing in flight.** **Update 2026-11-10, latest: pushed, local and origin both `99857d26`; the final `ci:local` on this tree was in progress, result unknown.** **Update 2026-11-11: Z1 visual pass and Z2 audit done, `77fadd67` local, origin at `d3cb086b`; the final-tip `ci:local` re-run is pending; NOT archived (section 1, 2026-11-11 entry).** **Remaining:** see section 1, *Push state and Z gate, latest* (live S2/S4/S7 passed on staging; stray designs deleted; privilege test not run on staging; Z2 waits). K2a parked until K2b. **Push:** the ADR 0081 block is lifted by the owner's ruling of 2026-11-10; a green `pnpm ci:local` is still required. Open items: section 1, 2026-11-10 owner rulings | Branch `m10-price-dashboard`; runs in parallel with the open M8 work by owner instruction of 2026-10-26 (ADR 0176). Push state of the 2026-11-04 tip is not re-checked by the scribe | No (`milestones/done/M10-price-dashboard.md`; release notes: [`release-notes/m10-price-dashboard.md`](archive/m10-price-dashboard-release-notes.md)) | coordinator's RUN results quoted in section 1 (relayed; the scribe ran nothing) |
| M11 Owner feedback of 2026-11-07 | **Merged as PR #17** (`c48992e8` is the base of M12's branch; source: the M12 plan header, coordinator-relayed). **Not archived** (the plan is still in `milestones/`). **Scope that shipped is not recorded here:** the last STATUS record (2026-11-14) shows W0-W3b committed and W4a implemented with review fixes landed; **this page holds no record of W4a's commit, or of W4b, W4c or W5 being built**, so none is claimed. *Earlier (2026-11-13/14):* W0 `dfc9db48`, W1 `05d1dc74`, ADR acceptance `c3f504c9`, W2a `99f641e7`, W3a `0a30f012`, W2b `ea4b2a96`, W3b `ceacdaed`; push hold discharged 2026-11-14 (section 1). Open question for the coordinator: confirm W4a-W5 state and whether to archive | Branch `fix/owner-feedback-2026-11-07`; ADRs 0179-0181 Accepted | Only to confirm what shipped, [`M11-owner-feedback-2026-11-07.md`](milestones/M11-owner-feedback-2026-11-07.md) | coordinator's relay (M12 plan header) + STATUS records; the scribe ran nothing |
| M12 Owner feedback of 2026-11-14 | **Built and pushed; gate owed (test database)** (2026-11-15): W0-W6f plus close-out (`348a157f..09bf9089`) pushed to `origin/main` `09bf9089` directly by the owner (no PR). Test audit done (4 cannot-fail fixed). `pnpm ci:local` failed for the shared test database, not M12 code. e2e unverified. Plan not archived | Branch `fix/owner-feedback-2026-11-14` (work now on main); ADRs 0182-0185 Accepted (0183 with Amendment A); e2e specs edited but never run green | Yes, [`M12-owner-feedback-2026-11-14.md`](milestones/M12-owner-feedback-2026-11-14.md) | coordinator's relay of the commit list; section 1, 2026-11-15 entry (the scribe ran nothing) |
| M13 Staff "Presete" screen (S5, v4) | **Built and pushed 2026-11-28** (waves W0–W9 merged; branch tip in git). Test audit `docs/test-audits/m13-close-audit.md`; its cannot-fail rows fixed. Migrations 0031–0033 and their grants applied on preview and production 2026-11-28 (owner approved; grants verified by `has_*_privilege`, the `app_designs` privilege test not run). `DELETE` on `presets` granted to `app_designs` on preview and production 2026-11-28. Owner rulings 2026-11-28: ro/ru copy approved; consent residual kept as ruled (T-5, accepted risk); the unaudited M11/M12 range `d3cb086b..c48992e8` is an accepted gap. Next.js upgraded to 16.4.6; the visual pass is done. | Branch `claude/presets-admin-panel-54e212` (from `main` `c48992e8`). ADRs 0186 (presets) and 0187 (limits) **Accepted** 2026-11-15 by the owner, conditional on the security fixes; security re-check 2026-11-15: acceptance holds, F1–F10 applied. Numbering checked (no collision). W1a and W7a dispatchable. O-11 ruled (hard delete) | Yes, [`M13-staff-presets-screen.md`](milestones/M13-staff-presets-screen.md) | architect's plan (doc); nothing run but `cmp`/`shasum`/`diff`/`grep`/`git` |
| M14 Translations management (Traduceri) | **In review, pending merge to main** (2026-11-30): W1–W6, C1 QA and C3 fixes committed; suites and overrides-on e2e ran (relayed); migrations `0034`/`0035` and grants on test, preview and production. Not done: A2-7 restore drill, 1440x900 visual pass. Test audit: done, findings fixed. Not archived | Branch `claude/m14-translations`, tip `d5030531`; ADR 0188 **Accepted** (*Final state* section) | Yes until merged, [`M14-translations-management.md`](milestones/M14-translations-management.md) | coordinator's C6 brief (relayed); the scribe ran nothing |
| M15 Cabinet move and extend | **Built, pending owner sign-off and push** (2026-12-05): W1 (move) `64a8a0af`/`71009de4`; W0b (census harness, digest) `63f859b4`; W1b (growth-collision fix, ADR 0192) `68eadd7c`; W2 (*Extinde*, domain) `f559b9ab`; W2b (generation absorbs run-end remainders under the floor) `a821cf13`; W2c (adapted presets absorb into their own last refill tile) `71de3584`; the domain half is done; W3a (store: `moveSelected`, `extendSelected`, `positionPreview`, the panel hook) `37d5ee6b`, backlog 323 recorded from its QA; W3b (the *Poziție* panel row, both shells, with its e2e at 1440 and 390; mobile e2e shards 10→12) `91d68c84`; adapter panel fixtures follow the run-end absorb `2f0adc34`; W4 (desktop canvas handles ‹ › and *+N*, the dotted preview outline, the applied outline on both shells) `89d6e9f1`; test-audit fixes `c83f7034`; W5 (the phone sheet opens collapsed on a pick, with section buttons; frames M1 and M3) `fb92485b`; W6 docs `b4fce719`; close audit `docs/test-audits/2026-12-05-m15-w4-w5.md`, its six cannot-fail rows fixed `b2d2e6c2`; `pnpm check` green at `b2d2e6c2` (backlog 321 closed, 324 to 331 opened). Not archived: closes once the owner signs off the copy and rulings in the plan's §14, and the branch is pushed | Branch `m15-cabinet-move-and-extend` | Yes, [`M15-cabinet-move-and-extend.md`](milestones/M15-cabinet-move-and-extend.md) | coordinator, from git |
| M16 Selection corner marks, tops over tall columns, width label | **Built and gated on the branch; test audit closed (`ef9be244`); not pushed; not archived** (2026-12-07): W0 `964a8e64`, W1 `f9ba14ef`/`edfef251`, W2 `b8d39f44`/`df9707c9`, position-outline fix `ea808441`, W1b `626b4a00`/`25f4d8a7`, W3 `5551b874`, W4 `9f58e19f` (hashes relayed). Width pill under chrome: hidden, owner-ruled 2026-12-07 | Branch `m16-selection-restyle-and-tall-tops`, cut from M15's tip; M15's PR #23 (relayed) merges first. ADRs 0193 and 0194 **Accepted**; backlog 324 closed, 332 open | Yes until it merges, [`M16-selection-restyle-and-tops-over-tall-columns.md`](milestones/M16-selection-restyle-and-tops-over-tall-columns.md) (§13 is the close-out) | coordinator's relay; the scribe read source and ran nothing |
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

### 3. What is open right now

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

## M18 entries moved from STATUS.md at the milestone's close, 2026-12-24

- **M18 W3 (executor and resolver) closed 2026-12-12 on branch `m18-multi-tenant-foundation`**: implemented, QA green
  after one fix round, reviews (logic, clean-code, security) found no blockers [doc-quoted: coordinator's close-out
  brief; test output not re-run by the scribe]. W1's full-suite fix round is committed as `6c07f2d9`. Backlog 387 is
  closed (the shared test database was reverted 2026-12-12; PR #27's CI was green after a re-run). No `apps/web` code
  uses the thumbnail store or calls `resolveRequestOrganization` yet, so W3-6's e2e clause is vacuous.
  **GATE (security S1, S3): no environment sets `TRUSTED_HOST_SOURCE` or turns the fallback off** until every route,
  page and API handler calls `resolveRequestOrganization()` with a census proving it, and the resolver answers from an
  in-memory snapshot of `organization_domains` or is otherwise bounded against client-chosen hosts (backlog 388, owner
  P2). W7 must exempt `/api/cron/*` or map the deployment host first. Rulings and the Next source check:
  [M18 §7 W3](milestones/done/M18-multi-tenant-foundation.md).
- **M18 W4a (designs) is implemented, QA'd, reviewed and verified on branch `claude/m18-w4a-designs-33b152` (HEAD
  `6a0d3042`), awaiting the coordinator's merge** [coord, relayed; test counts not copied by the scribe]. It is not
  merged: no merge commit exists yet. Plan and as-shipped deviations: [`milestones/M18-W4a-designs-plan.md`](milestones/done/M18-W4a-designs-plan.md);
  ADR amendments dated 2026-12-13 on 0002, 0012, 0114, 0145 and 0197. The coordinator records the merge and its gate
  numbers.
- **M18 W9 (no default and proof; migration `0055`) is merged into the M18 branch** (merge `a1fbe055`; the `w8a`
  allowlist entry reverted as `2c85f787`) and `0055` is applied to `lemn_conf_m18_test` [coord, relayed]. Close record:
  [plan §13](milestones/done/M18-W9-no-default-plan.md). Post-merge local CI [coord, relayed]:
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
  [plan §16](milestones/done/M18-W8b-rls-and-deploy-plan.md). **Open gates:**
  - **S0.1 on preview and production** (owner-run). W0's database is recorded as unknown, and two readings of
    `staging-boss` are on ADR 0197's note of 2026-12-15; no owner-run result is RLS evidence.
  - **`m18_test` apply and drill at merge** (coordinator). Merge note: first run `migrate:attended-pending-check test`
    read-only on `m18_test` and expect exit 1 naming `0054` alone.
  - **Revert `f8d9066a`** (the `w8a` allowlist entry) at merge.
  - Option (c): accepted by the owner on 2026-12-23 (ADR 0096's note of that date).
  - Backlog 398 to 400 recorded. **Next: W9** (`0055`), now implemented, see above.
- **M18 W8a (contract and foreign keys; migrations `0048` to `0053`) is implemented, QA'd and reviewed on branch
  `claude/m18-w8a-contract-fks-02c6ac`; *corrected 2026-12-15:* it was merged as `06f604ba` and pushed at `ee0ca75e`, and
  `m18_test` is at ledger 53, not 47** [coord, relayed]. Its close gates had run [coord, relayed]. The e2e ran on
  `lemn_conf_m18_w8a` (the coordinator's choice) with two reds, neither W8a's: a timing flake and the M18 W1b qa-8q
  defect, which the coordinator owns. `pnpm check`'s one red is inherited from M21/M22. Merge is the coordinator's
  (W8a never pushes). Counts and deviations: the plan's
  [section 15](milestones/done/M18-W8a-contract-plan.md). Open handoffs:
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

The phase-table row as it stood:

| M18 Multi-tenant foundation (platform P1) | **Live 2026-12-24** (PR #28, `71a37d0e`), not archived yet: see section 1. *Before that:* on branch `m18-multi-tenant-foundation`: **W0 done** 2026-12-11 (the executor keeps the Neon HTTP `sql.transaction`; [report](research/2026-12-platform/m18-w0/REPORT.md), ADR 0197 note of that date; preview and production S0.1 owner-run, owed before W8b closes); **W1 in progress**; **W3 closed** 2026-12-12; **W8a implemented, QA'd and reviewed, merged as `06f604ba` (corrected 2026-12-15)** (branch `claude/m18-w8a-contract-fks-02c6ac`, `2a3a0a9d`); **W8b implemented, QA'd and reviewed, merged as `ad485a1d` (corrected 2026-12-16)** (branch `m18-w8b-rls`, `e7f93f79`; see section 1); **W9 implemented, QA'd and reviewed, not merged** (branch `claude/m18-w9-no-default-55ed25`; see section 1); **W1b closed** 2026-12-12, commit `cd7fffb1` (QA's one red fixed, logic and clean-code reviews no blockers, security nothing exploitable in P1, fix round done; apps/web vitest 1528 files / 38403 tests exit 0, persistence 1041 + 9152 + 81 app role, coordinator-run) [git; see the plan's §7 W1b status]. Planned 2026-12-11, revised after review and for the owner's rulings on Q1, Q5 and Q6 (13 waves); entry gates: E1 ADR 0197 accepted (met 2026-12-11); E2 M17 merged (met, PR #26) and the branch cut (the branch contains `494aa893` [git, 2026-12-11]); E3 databases in the staging branch (met 2026-12-11); E4 CI secrets added (met 2026-12-11; wiring is W1's); E5 retired | doc-quoted; [`milestones/M18-multi-tenant-foundation.md`](milestones/done/M18-multi-tenant-foundation.md) |

## Moved from STATUS.md on 2026-12-25

*Former section 1, verbatim:*

- **`main` is at `71a37d0e`** (2026-12-24, the merge of M18) [git]. Every milestone through **M16** and the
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
  **M18, multi-tenant foundation (P1), is merged and live since 2026-12-24** (see its entry below):
  [`milestones/M18-multi-tenant-foundation.md`](milestones/done/M18-multi-tenant-foundation.md). Its records are ADR 0197 (**Accepted** 2026-12-11) and ADR 0198 (**Proposed**). Later
  phases are backlog 342 to 377 and 380 to 383. Research: `research/2026-12-platform/` [doc-quoted, 2026-12-11].
- **M18 (multi-tenant foundation) is live since 2026-12-24 and archived.** PR #28 merged as `71a37d0e`; `0036` to `0055`
  are applied on preview and production, S0.1 is met on both, and this page's earlier wave entries are in
  [`archive/STATUS-history.md`](archive/STATUS-history.md) [run; ADR 0197's note of 2026-12-24]. Pre-M18 code can no
  longer be deployed. Carried open:
  - **GATE (security S1, S3): no environment sets `TRUSTED_HOST_SOURCE` or turns the fallback off** until every route, page
    and API handler resolves its organization with a census proving it, and the resolver is bounded against client-chosen
    hosts (backlog 388, P2). `/api/cron/*` must be exempt or the deployment host mapped first.
  - **Owner:** the shop's real number (`apps/web/src/shop/shop-phone.ts`); rotating `staging-boss`'s password; when to
    retire the Neon branches `before-m18-preview` and `before-m18-production`.
  - **Test audit:** partial (backlog 409). Backlog 397 to 408 are the milestone's other recorded items.
- **Owner ruling 2026-12-11: launch first, payments mocked** ([roadmap §0](PLATFORM_ROADMAP.md)). After M18: organization
  sign-up with language choice (L2), the organization admin (L3), consumer organization 1 with free limits and premium
  cabinet types behind one entitlement check (L4), payments built behind the port with a mock provider (L5), then a
  launch to testers (L6). The real provider, prices and plans wait for feedback. L2 and L3 are planned as [M23](milestones/M23-organization-sign-up.md) and
  [M20](milestones/M20-organization-admin.md) (2026-12-12, nothing built).
- Two small unmerged docs items: `feat/login-register` has 3 docs-only commits not on main (a Lot 3 staff test audit;
  backlog 341); `claude/m14-translations` has 1 (a dependency pin; backlog 337) [git, coordinator].
- Gates (`pnpm check`, `pnpm ci:local`) at main's tip `494aa893` were not run by this page's author; M17's branch ran
  `pnpm ci:local` before its PR (two failures, both handled: PR #26's description). Run them and quote the
  result before claiming either.

*Former Open-list entry, verbatim:*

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

*Former Open-list entry on migrations, verbatim:*

- **Migrations and grants:** per the last records, `0031` to `0033` and the `presets` `DELETE` grant were applied on
  preview and production on 2026-11-28, `0034` and `0035` plus 4 grants on test, preview and production (M13 and M14
  entries, relayed), `0030` on preview and production on 2026-11-14. **Not recorded as confirmed anywhere read:**
  `0009` to `0011` on preview and production (backlog 334) and the account migrations `0016` to `0022` (backlog 335).
  Check `pnpm migrate:status` per environment before assuming either. The `app_designs` privilege test after M13's
  migrations was not run (backlog 336).
