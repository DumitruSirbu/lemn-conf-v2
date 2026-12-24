> **Closed 2026-12-13, archived.** Built on `m19-phone-cabinet-sheet`: W1+W1b `f7607351`, W2 `4e5bbc1f`, W2b `a9cd07df`
> (compact phone price block, owner request 2026-12-13, not in the plan below), W3 `a3b7839e`. Owner rulings at the close:
> AC-O1's ≥ 422 px applies to the quiet sheet (465.7 px; a 3-line refusal may drop it to 411.1 px, accepted); a fast close
> with no separate review round and no test audit ("keep one session, but less checks and adversial stuff"). BACKLOG 333
> was renumbered 378 by the merge of main; it and 325 are closed in `backlog/resolved.md`. Deferred: review findings
> R1.4 (move word read in the view, not the model) and R1.5 (`PositionMoveButton.label` unused).

# M19 — The phone cabinet sheet: no footer, a bottom dock, one row of Poziție pills

Status: **In progress, 2026-12-12. W0 docs (items 2 to 4) are done; W1 may be dispatched once the W0 baselines (item
1, coordinator-only) exist.** ADR 0199 is **Accepted** (owner, 2026-12-12) and the owner answered OQ-1 to OQ-4 (§11).
Nothing is built. *Earlier the same day: Planned, no wave dispatched.*

**Update 2026-12-12, after W1.** W1 has been implemented in the working tree (uncommitted at the time of this note; its
QA is not yet closed). The owner then ruled six more points, recorded as **ADR 0199 Amendment A**: the moves become one
segmented control "‹ | Mută | ›", the refused reason shows whole on the phone, and the phone's extension pill shows
the word *Extinde* over a stacked amount and a wide ↔. They change W1's items 3 and 4 and AC-P1 to AC-P7, AC-C2 and
AC-C4 (marked *Amendment A* below). **W1b** (§5) carries the changes, and QA covers W1 and W1b together. Where an
Amendment A figure is unknown, the plan says "measured in W1b".
**Update 2026-12-13, after W1b.** The owner ruled again (ADR 0199 **A.9**): the rail uses the same segmented control as
the phone, with the refused reason in a line under the row on **both** shells (amends d11's "reason whole inside the
pill"); the Russian arrow-button names become "Переместить влево" / "Переместить вправо" (RO unchanged); the Russian
*Extinde* wrap at 390 is accepted; extension padding 14 to 12 px is accepted by the coordinator. The W1b developer's
measurements are recorded in A.9 as **developer-measured, pending QA**. QA has not confirmed them, so BACKLOG 333 stays
open. `PositionMoveButton.label` is now drawn nowhere (it feeds only the accessible name): a possible later cleanup, not
a defect.
- **Branch:** `m19-phone-cabinet-sheet`, cut from `main` `494aa893` plus three mockup commits (`8f840f41`, `e6d1eed2`,
  `170ebaa3`). Those three commits change only `docs/design/mockups/Panou dulap telefon - variante.html`, so the
  application source equals `main`'s.
- **Decision record:** [ADR 0199](../decisions/0199-the-phone-cabinet-sheet-has-no-footer-price-remove-and-done-move-to-its-header-and-the-sections-become-a-bottom-dock.md),
  **Accepted** (owner, 2026-12-12; *Proposed* when this plan was written).
- **What may start now:** the W0 baseline captures (item 1). **W1 may be dispatched once they exist.** W2 follows W1.
  The gates the plan named, ADR 0199's acceptance and OQ-1, are both cleared (§11). The W1a/W1b split is not taken, and
  **W1b is now Amendment A's wave** (§5).

**Numbering, read first.** These names are already taken on other branches, checked against local refs with
`git log --all` and `git ls-tree`:
- `m18-multi-tenant-foundation` (on `origin`) and the two branches cut from it (`claude/launch-plans-l2-l3-7c25d4`,
  `claude/payments-premium-l4-l5-775efe`) hold `docs/milestones/done/M18-multi-tenant-foundation.md`;
- the same branches hold ADR **0197** (owner-accepted, `a8610a2c`) and ADR **0198**.

So:
- the ADR is numbered **0199**;
- the milestone was planned as M18, which collides with that milestone, so the coordinator renamed it **M19** (plan,
  ADR, branch `m19-phone-cabinet-sheet`) on 2026-12-12, after `git fetch origin` showed no branch holding an M19 plan
  or an ADR above 0198.

**Evidence tiers.**
- *[doc]*: quoted from a record.
- *[src]*: read in source at `170ebaa3`.
- *[relayed]*: the owner's words as relayed in the coordinator's brief.
- *[measured]*: run by the architect in headless Chromium (Playwright 1.62, macOS) on a copy of frame C's CSS. The
  scripts are in the session scratchpad, not the tree. W1 and W2 re-measure every figure in the app (R4).
- *[inf]*: the architect's inference.

## 1. Goal

When a customer picks a cabinet on a phone at 390 × 844:
- the sheet opens about half as tall as it does today;
- once a group is opened, the group's content gets at least half the screen;
- every action stays one tap away and at least 44 px square.

The owner chose layout C on 2026-12-12 [relayed]:
- no footer;
- price, remove and done in the header;
- *Mută* pills on one row with their arrows inline;
- the four groups as a bottom dock.

## 2. Scope

**In:**
- the phone cabinet sheet's chrome: header, notice placement, Poziție row, section dock, heights;
- the desktop rail's header actions and Poziție order, as OQ-1 rules;
- one colour token;
- deleting the `panel.close` copy;
- the tests those changes break.

**Out:**
- every domain rule, `panel-model.ts` behaviour, `use-sheet-section.ts`;
- the content inside an open section (offer rows, finish, handle and width controls);
- the scene, the top bar, the price bar, the global settings sheet;
- renaming the model's `PanelFooter` / `footer` (ADR 0199 d12);
- BACKLOG 327's camera framing;
- closing BACKLOG 333 before W1b measures. OQ-2 (ii) was ruled and Amendment A2 removed the clamp, so the phone's
  refusal line is **in** scope (§5 W1 item 3, W1b item 3), and 333 **closes on the ruling** once W1b measures the
  unclamped line at 390 and 320 (§12).

## 3. Decisions this plan builds

ADR 0199 decisions 1–12. In short:
- **d1:** frame C is the specification.
- **d2:** the header carries the title, the details, the price, a bin and a ✓, and the × goes.
- **d3:** one price element with one live region, one size, hidden on desktop. The flag sits under the header row.
- **d4:** the remove-disabled reason stays visible.
- **d5:** the notice stays between the header and Poziție, and Poziție and the dock do not move.
- **d6:** the moves come first, then the extensions, wrapping and never scrolling. The arrows are inline, and the
  Poziție title is visually hidden on the phone. *Amendment A: the moves are one segmented 44 px control "‹ | Mută | ›".*
- **d7:** a refused move's reason is a full-width line under the row on the phone, up to 2 lines, pills 44 px (OQ-2
  (ii), ruled), and the amount label as today, `+50 mm` (OQ-4, ruled). *Amendment A: the reason shows whole, no
  clamp; the extension pill shows "Extinde" and a stacked amount over a wide ↔.*
- **Amendment A (ADR 0199, 2026-12-12):** A1 the segmented moves (one new copy key, `panel.position.moveWord`); A2 the
  reason whole; A3 the Extinde pill; A5 two measured corrections; A6 finding F1 and test 93.
- **d8:** a dock with N equal columns. The states do not change.
- **d9:** open 78 dvh. Collapsed is content-sized. Below 640 px of height, Poziție scrolls.
- **d10:** `--confirm: #3f7a45`; the bin keeps today's palette.
- **d11:** one DOM for both shells.
- **d12:** no new copy, `panel.close` deleted, model names kept, the spec's dated notes.

## 4. Module boundaries, layout anchors and structural dependencies

This is chrome, not 3D: no geometry builder is touched, so `product-invariants.md`'s coordinate and scaling rules do not
apply. The layout equivalents, stated so the criteria can name them:

| Concern | Rule |
| --- | --- |
| **Anchor** | The phone sheet is anchored to the viewport's bottom edge (`position: absolute; bottom: 0`, as today). A collapsed sheet grows **upward**, so anything above Poziție that appears (a notice, a flag) must not move Poziție or the dock. |
| **Pinned regions** | The header (with both actions) and the dock sit outside the scrolling body, so they never scroll. Poziție is sticky at the body's top. Below 640 px of height it is static and scrolls with the section, as `.pinned` does today. |
| **Scaling** | `--touch-target` (44 px) is the floor for every control on the phone. Desktop sizes the round buttons by `--chip-height` (52 px), as it sizes the × today. Frame C's numbers apply below 900 px only. At ≥ 900 px the desktop tokens stand (`editor-panel.module.css:834-849`). |
| **Shell branch** | CSS only (`@media (min-width: 900px)`). No component reads the viewport. One DOM (ADR 0199 d11). |
| **Structural dependencies** | The dock reads `SectionIndexEntry[]` (`sectionIndexOf`, unchanged). The header price reads `PanelFooter.price` / `overflowWarning`. The actions read `canDelete`, `isRemoveDisabled`, `removeDisabledReason`. Poziție reads `PositionSection` (unchanged). Nothing in `panel-model.ts` changes. If an implementer finds it must, they stop and report (WORKFLOW, *Scope discipline*). |

Production files M19 may touch:
- `apps/web/src/panel/editor-panel.tsx`;
- `apps/web/src/panel/editor-panel.module.css`;
- `apps/web/src/panel/panel-icons.tsx` (new: the dock's four icons, the extension icon, the bin, the ✓, as
  `aria-hidden` SVG components; the house style already draws inline SVG in `scene/open-fronts-toggle.tsx`);
- `apps/web/src/app/globals.css`;
- W1b (one new key, `panel.position.moveWord`) and W3 (the `panel.close` deletion): `apps/web/src/messages/ro.json`,
  `apps/web/src/messages/ru.json`, `apps/web/src/i18n/content.ts`, and, for W3, the generated
  `apps/web/src/messages/ro.d.json.ts`.

## 5. Waves

The waves run strictly in sequence in one tree. Each wave writes `editor-panel.tsx` and its stylesheet, so there is one
writer at a time (R2).

| Wave | Items (≤ 5) | Production files | Depends | Tier | Reading |
| --- | --- | --- | --- | --- | --- |
| **W0** Docs and baselines | (1) **Baselines, before any code:** captures at `170ebaa3` per §10.1, outside the tree; the path is recorded in STATUS. (2) After ADR 0199 is accepted: the dated notes it lists in d12, written by the scribe. (3) A `docs/decisions/README.md` row for 0199. (4) A BACKLOG note on 325, 326, 327 and 333 pointing at ADR 0199 (326 closed by OQ-3; 325, 327 and 333 stay open). **Items 2 to 4 done 2026-12-12; item 1 outstanding.** | none | (1) none; (2)–(4) ADR 0199 accepted | **Coordinator-only** for (1). The scribe for (2)–(4). | ADR 0199 (whole); DEVELOPMENT-SPEC §9 items 1, *2a*, 7; §10 and its 2026-12-05 note; §10.1 and its 2026-12-05 note; §11 row 41; ADR 0003 §5b; ADR 0104 d1 and Amendment A1; ADR 0107 d6; ADR 0191 Q6–Q7; `docs/best-practices/browser-and-visual-qa.md`; this plan §10.1 |
| **W1** Poziție and the dock | (1) **The dock.** `SectionNav` moves out of `.pinned` to become the panel's last child, after `panel-body`. It has 64 px, N equal columns, an icon above the label, the badge on *Înlocuiește*, and the `aria-current` accent top bar and tint. It is hidden at ≥ 900 px and absent at N = 0. (2) **Poziție order and wrap:** DOM order move-left, move-right, then extensions (screen-left first). The moves share line 1, the extensions wrap together to line 2, there is never a horizontal scroll, and a move label may wrap inside its pill as a last resort. The `.positionButton:nth-last-child(4)` rule is withdrawn. (3) **Move pill, both shells:** the arrow inline with the label (the right arrow after it, CSS row-reverse on the `aria-hidden` glyph). Below 900 px it is frame C's pill: 44 px, `--radius-chip`, 13.5 px / 600. At ≥ 900 px it keeps today's rail tokens: `--chip-height`, 11 px radius, 13 px / 700, the reason whole (ADR 0199 d11, *the rail's Poziție row under (a)*). **The refused reason, OQ-2 (ii) (ruled 2026-12-12):** below 900 px the pill shows no reason and stays 44 px; a full-width line under the Poziție row shows it, clamped to 2 lines, with the full sentence still in the button's accessible name (byte-identical, AC-P4). At ≥ 900 px the reason stays under the label inside the pill, whole. One DOM serves both, so W1 must place the reason without a second copy of the sentence in the accessibility tree and without a second live region; if that needs more than markup and CSS in `editor-panel.tsx`, stop and report. W1 also measures the longest real refusal (`MOVE_ACROSS_CORNER_WIDTH_DIFFERS`) at 390 and 320 and records whether two lines hold it (BACKLOG 333). (4) **Extension pill:** below 900 px it is dashed, with the width icon plus the existing amount label, and the word *Extinde* is not drawn. At ≥ 900 px the word stays and the icon is not drawn. The accessible name is unchanged on both. (5) **Phone spacing to frame C:** `--panel-pad` 16 px below 900 px; the Poziție title visually hidden below 900 px and still labelling the section and the group; `.pinned` and body paddings to frame C's (`.pos` `0 16px 8px`, `.content` `12px 16px`). | `editor-panel.tsx`, `editor-panel.module.css`, `panel-icons.tsx` (new) | W0 (1); ADR 0199 accepted and OQ-1 answered (both done, 2026-12-12) | **Light + visual.** A recorded choice: UI assembly against a settled contract, with no domain, store or model change. Raise to **Full** if the diff touches `moveOnKey`, `crossesOnScreen` / `domainSideAt`, `panel-model.ts` or `use-sheet-section.ts` (M17 W2 precedent). | ADR 0199 d1, d6, d7, d8, d9, d11; DEVELOPMENT-SPEC §9 *2a*, §10's 2026-12-05 note, §10.1 and its note, §11 rows 37, 38, 41, 42; ADR 0191 d4, Q6, Q7; mockup `Panou dulap telefon - variante.html` section C (`.pos`, `.pill`, `.pill.ext`, `.dock`, `.dock-item`, `altC`, `positionRow`); `editor-panel.tsx:97-209` (`PanelBody`, `SheetSectionSlot`, `SectionNav`) and `:354-489` (Poziție); `editor-panel.module.css:85-180`, `:654-729`, `:819-905`; `panel-model.ts:221-294` (read only); `use-sheet-section.ts` (read only); `tests/panel/position-row.dom.test.ts:113-160`; `tests/panel/phone-sheet.dom.test.ts:140-245`, `:483-520`; `tests/e2e/phone-sheet.e2e.spec.ts`; `tests/e2e/phone-sheet.adversarial.e2e.spec.ts:278-560`; this plan §6 AC-P*, AC-D*, AC-T1, AC-K*, §7 rows 1–9 |
| **W1b** Amendment A | (1) **F1:** at ≥ 900 px the in-pill refusal reason is a second, non-ignored copy in the accessibility tree beside the button's name (pre-existing at base); remove the second copy so AC-P7 holds. (2) **The segmented moves:** one 44 px control, left arrow button, non-interactive centre word "Mută", right arrow button, hairline dividers; accessible names unchanged; the new key `panel.position.moveWord` (RO "Mută", RU "Переместить", owner-given and approved 2026-12-12) in `ro.json`, `ru.json`, `content.ts`; new golden hashes. Both shells by default; the rail is "default, to confirm with the owner at close with a capture". Supersedes W1 item 3's two pills. (3) **The reason whole:** remove the 2-line clamp below 900 px; with two different refusals both sentences show in full; measure the longest refusal at 390 and 320 (BACKLOG 333). (4) **The Extinde pill below 900 px:** the word "Extinde", then a stacked column, amount on top (`+50 mm` / `+N din G`), a ↔ SVG below it about 32 px wide, inside the same 44 px pill; supersedes W1 item 4. The rail keeps ADR 0199 d11. (5) **Test `phone-sheet.adversarial.e2e.spec.ts:93`** ("tap through a section button reaches the scene"): no canvas lies under the dock band at 390 × 844 or 320 × 568 (QA scan: 0 points in every camera), so its witness cannot exist; delete or rewrite it under ADR 0152 and say which in the report. | `editor-panel.tsx`, `editor-panel.module.css`, `panel-icons.tsx`, `apps/web/src/messages/ro.json`, `apps/web/src/messages/ru.json`, `apps/web/src/i18n/content.ts` | W1 implemented; ADR 0199 Amendment A | **Light + visual.** A recorded choice (UI assembly against settled rulings; the one copy key is a new string, not a domain change). Same raise-to-Full triggers as W1. | ADR 0199 Amendment A (whole), d6, d7, d11; this plan §6 AC-P1 to AC-P7, AC-C2, AC-C4, AC-T1, AC-K1; `tests/i18n/golden-output.test.ts` and `golden-output-hashes.ts`; `docs/best-practices/browser-and-visual-qa.md`; ADR 0095 (Russian copy), ADR 0152 (the test's rule); `editor-panel.tsx` (Poziție), `editor-panel.module.css`; `tests/panel/position-row*.ts`, `tests/e2e/phone-sheet*.e2e.spec.ts` |
| **W2** The header | (1) **Actions into the header, footer and × out:** the bin (`panel-remove`) and the ✓ (`panel-done`) as 44 px round buttons on the header's right, with accessible names `panel.remove` and `panel.done` and `aria-hidden` icons. `panel-close` is deleted. The `<footer>` and `PanelFooterRow` are removed. Rewrite the doc comment at `:901`. (2) **Price line:** the one `panel-price` (`aria-live="polite"`) in the header text column, label 400 lowercase and amount 700 **at one size**, absent when there is no price, hidden at ≥ 900 px. The classes may be renamed; `price-bar-layout.test.ts` `FIGURE_SURFACES` is updated in the same slice. (3) **Flag:** the header becomes a two-column grid (text column, actions cluster). `panel-price-flag-region` (`role="status"`, `display: contents`) is its **third direct child**, after the actions, and is always mounted. The warning is a grid item with `grid-column: 1 / -1`, a full-width block under the header row, in the caution palette, hidden at ≥ 900 px (ADR 0199 d2, d3). (4) **Remove reason:** `panel-remove-reason` visible under the actions cluster, wrapping inside the cluster's width. (5) **Colour and type:** `--confirm: #3f7a45` in `globals.css`, with a comment giving its 5.15:1. The ✓ is white on `--confirm`. The bin keeps today's `.remove` palette. The title is one line with ellipsis, the details wrap and are never clipped, and desktop sizes both buttons by `--chip-height`. | `editor-panel.tsx`, `editor-panel.module.css`, `panel-icons.tsx`, `globals.css` | W1; OQ-1 answered (done, 2026-12-12) | **Light + visual** (as W1; raise to Full on the same triggers). | ADR 0199 d2, d3, d4, d5, d10, d11; ADR 0107 d6; ADR 0104 Amendment A1; ADR 0065 d6 and 7b; ADR 0003 §5b; DEVELOPMENT-SPEC §9 items 1 and 7, §10.1, §11 row 41; mockup section C (`.hdr`, `.hdr-title`, `.hdr-meta`, `.hdr-price`, `.hdr-actions`, `.icon-btn`, `.icon-btn.confirm`); `editor-panel.tsx:56-95`, `:286-315`, `:901-970`; `editor-panel.module.css:39-83`, `:206-260`, `:731-832`; `panel-model.ts:296-312`, `:433-503`, `:537-569` (read only); `globals.css`; `tests/price/price-bar-layout.test.ts:200-230`, `:334-468`; `tests/price/price-announcement.test.ts:140-185`; `tests/price/price-bar-states.adversarial.test.ts:300-535`; `tests/e2e/price-footer-growth.e2e.spec.ts`; `tests/e2e/editor-panel.e2e.spec.ts:190-250`, `:391-end`; `tests/e2e/support/panel.ts:100-125`; `tests/e2e/read-only-panel.e2e.spec.ts`; this plan §6 AC-H*, AC-N1, AC-O*, AC-C*, AC-W1, §7 rows 10–20, §8 |
| **W3** Dead copy | (1) Delete `panel.close` from `ro.json`, `ru.json` and `content.ts`. (2) Delete its golden-hash entry (`tests/i18n/golden-output-hashes.ts:873`) by the procedure in `golden-output.test.ts`. (3) Regenerate `ro.d.json.ts` (next-intl's generated types) and confirm no reference is left (`rtk proxy grep -rn "panel.close\|panel\.close"`). | `ro.json`, `ru.json`, `content.ts`, `ro.d.json.ts` (generated) | W2 | **Coordinator-only:** no behaviour change, the key is unused after W2. Its check: the grep is empty and `golden-output.test.ts` and `catalogue-parity.test.ts` are green. ADR 0188 makes a removed key stale, never thrown. | ADR 0199 d12; `docs/decisions/0188-…md:195-205` (the stale row); `tests/i18n/golden-output.test.ts`; `tests/i18n/golden-output-hashes.ts:870-876`; `tests/i18n/catalogue-parity.test.ts` |
| **Close** | The visual pass at 390 × 844, 320 × 568 and 1440 × 900 against the W0 baselines; `pnpm check`; `pnpm ci:local`; the test audit (`configurator-test-auditor`); the scribe's close-out. | none | W3 | as WORKFLOW step 7 | WORKFLOW step 7; `docs/skills/lemnaria-test-audit/SKILL.md`; this plan §6, §10 |

**The optional W1a / W1b split is not taken.** (It was offered against a slow OQ-1; OQ-1 was answered.) **The name W1b
now means Amendment A's wave**, in the table above.

**Why W1 comes before W2.** W1 is mostly phone-only: the dock is hidden on desktop. Its Poziție order is the one desktop
change it carries. W2 changes the sheet's height budget the most, adding a price line and removing the whole footer, so
the absolute height criteria (AC-C*, AC-O*) are **W2's**. W1 owns the structural and overflow criteria, plus *no
regression* against the W0 baseline height.

**Each wave's dispatch** carries, verbatim:
- the ban on `git stash`, `git checkout -- .`, `git reset --hard` and `git clean` (`agent-coordination.md`);
- the instruction to lead the report with the complete changed-file list (R7);
- the instruction to stop and report if a change seems to need `panel-model.ts` or `use-sheet-section.ts`.

New e2e specs are added to the shard budget (`e2e-shard-budget` gate). The same applies if a renamed spec moves shards,
for example `price-footer-growth` → `price-header-growth`.

- **W1 QA Reading:**
  - this plan §6 AC-P1–P7 **as amended by Amendment A and A.9** (the segmented control, the whole reason, the rail's
    reason under the row; W1b is QA'd together with W1), AC-D1–D6, AC-T1, AC-K1–K2, and §7 rows 1–9;
  - ADR 0199 d6, d7, d8, and Amendment A (A.1 to A.9);
  - DEVELOPMENT-SPEC §9 *2a* and §11 rows 37, 38, 41, 42;
  - mockup section C;
  - `editor-panel.tsx` (whole) and `editor-panel.module.css` (whole) after the change;
  - `tests/panel/position-row*.ts`, `tests/panel/phone-sheet*.ts`, `tests/support/phone-sheet-rig.ts`,
    `tests/e2e/phone-sheet*.e2e.spec.ts`.
- **W1 reviewer Reading (one combined reviewer, plus visual):** the same list, the diff, the W0 baseline captures, and
  `docs/best-practices/engineering-conventions.md` (production code and tests).
- **W2 QA Reading:**
  - this plan §6 AC-H1–H7, AC-N1, AC-O1–O3, AC-C1–C5, AC-W1, AC-S1, §7 rows 10–20 and §8;
  - ADR 0199 d2–d5, d10, d11;
  - ADR 0107 d6; ADR 0065 7b (the sentence, verbatim); ADR 0003 §5b;
  - `editor-panel.tsx` and `editor-panel.module.css` after the change; `globals.css`; `panel-model.ts:296-312`,
    `:480-569` (read only);
  - `tests/price/price-bar-layout.test.ts`, `price-announcement.test.ts`, `price-bar-states.adversarial.test.ts`;
  - `tests/e2e/price-footer-growth.e2e.spec.ts` (or its successor), `editor-panel.e2e.spec.ts`,
    `read-only-panel.e2e.spec.ts`, `tests/e2e/support/panel.ts`.
- **W2 reviewer Reading (one combined reviewer, plus visual):** the same list, the diff, the W0 baselines, and
  `engineering-conventions.md`.
- **W3:** no QA or review agent (coordinator-only). The coordinator states the grep and the two suites it ran.

## 6. Acceptance criteria

**Measurement conventions:**
- Every figure is taken at **390 × 844** on the `mobile` Playwright project unless the criterion names another size.
- The seeded design is used, with the **sink cabinet `phone-sheet.e2e.spec.ts` picks** (`pickTheSinkCabinet`) unless
  the criterion names another body.
- The locale is `ro`, the notice row is empty, there is no rejection banner, and the total is priced and not flagged,
  unless the criterion says otherwise.
- Boxes are `getBoundingClientRect()` read after the sheet settles. "Overflow" means `scrollWidth − clientWidth > 0` on
  the named element.
- Every number below is an **acceptance threshold**, not a measured fact. Only the 422 px target is the owner's.
- **Layout is measured only in a browser.** The `*.dom.test.ts` suites run in a DOM with no layout engine, where
  `scrollWidth`, `clientWidth` and `getBoundingClientRect()` all return 0. So a DOM test asserting "0 px overflow" passes
  for any CSS (R5). These criteria are **e2e-only** (Chromium, the `mobile` and `desktop` projects): AC-P1, AC-P2,
  AC-P3's line clause, AC-P4's geometry, AC-P6's box, AC-P7's height, AC-D1–D4, AC-D6, AC-H1's sizes, AC-H3's computed
  styles, AC-H4's span, AC-H5's viewport clause, AC-H6, AC-H7's computed background, AC-C*, AC-O*, AC-N1, AC-S1,
  AC-T1, AC-K1's geometric half and AC-W1. DOM tests carry what a DOM can show: order, ids, names, presence, `aria-*`,
  and AC-H5's *iff*.

### Poziție (W1, amended by W1b)

**Amendment A (ADR 0199, 2026-12-12) changes the criteria below.** "Move pill" now means the **segmented control**
"‹ | Mută | ›": two arrow buttons (names unchanged) around a non-interactive centre word. "Two move pills" in the old
text reads "the control's two arrow buttons". Every criterion marked *(Amendment A)* is **re-measured in W1b**; no
figure below is claimed for the new layout until then.

- **AC-P1 — no horizontal overflow, ever (an e2e sweep over the corners).**
  - **Setup.** Open the real phone sheet on one body that has both moves and at least one extension. Then, with
    `page.evaluate`, write the longest variants into the live buttons' text:
    - the RU centre word "Переместить" (owner-given) (Amendment A; the arrow buttons carry the names, "Переместить
      влево" / "Переместить вправо" per A.9, and no visible label);
    - the extension label `+800 din 800`, and the same label on a second, cloned extension pill;
    - the longest `rejection.MOVE_*` reason (`MOVE_ACROSS_CORNER_WIDTH_DIFFERS`, the `other` branch, with five-digit
      widths) as a refused move's reason, with `aria-disabled="true"`, written into the **reason line under the row**
      (OQ-2 (ii)) and, on a second pass, into the live button's own name. *(Amendment A: the line is unclamped, so a
      case with both moves refused by two different sentences is added.)*
  - **The enumerated cases**, at 390 and 320 px:
    - extensions none / one / two;
    - no move refused / one refused / both refused;
    - `ro` and `ru` labels.

    That is 36 cases in one spec, each checked by one `evaluate`, inside the shard budget. They are enumerated
    rather than randomly generated, because a corner case is what fails.
  - **Pass condition:** in every case `position-row` has 0 px overflow, and no control's box extends past the sheet's
    content edge.
  - Every real (not injected) state is also covered by the journeys that exist (`cabinet-move-extend*`).
  - A DOM property test (`fast-check` over a `PositionSection` fixture) **may** assert the DOM-order half (AC-P3) and
    the names (AC-P4) over the same inputs. It may not assert geometry.
- **AC-P2 — the moves never split.** In every case of AC-P1, `position-move-left` and `position-move-right` have equal
  `top` (±1 px), and `left` is left of `right`. *(Amendment A: they are the two ends of one segmented control, with
  the centre word between them: left button, then the word, then the right button, on one line.)*
- **AC-P3 — the extensions follow the moves.**
  - In DOM order, every `position-extend-*` comes after both moves, screen-left first.
  - When the row takes two lines, every extension's `top` is ≥ the moves' `bottom`.
  - When it takes one line, all controls share a `top`.
  - Must not: an extension on the moves' line with a move pushed to a second line.
- **AC-P4 — the segmented control (Amendment A; replaces "the arrow is inline").**
  - The control is **44 px** tall (±1), with the left arrow button, the centre word "Mută" and the right arrow button on
    one line, in that order.
  - The centre word is **not** a button and not focusable: it is outside the tab order and has no `role="button"`.
  - Hairline dividers separate the three parts. Their exact colour and width are checked by the visual reviewer.
  - Each arrow button is ≥ 44 × 44 px (AC-T1).
  - **The control's width is measured in W1b**, at 390 and 320, in `ro` and `ru`. (The drawing shows about 165 px; that
    is a drawing, not a threshold.)
  - The accessible names of the moves and extensions are **byte-identical** to the pre-M19 names for the same state,
    **except the Russian arrow buttons**, which the owner renamed on 2026-12-13 (A.9): `moveLeft` "Переместить влево",
    `moveRight` "Переместить вправо". Romanian is unchanged.
    Compare against `describePanel` output, which M19 does not change.
- **AC-P5 — the extension pill (Amendment A; replaces "the word is not drawn").**
  - Below 900 px it shows the word *Extinde*, and to its right a stacked column: the amount label on top and an
    SVG ↔ below it, inside the same pill. The pill is 44 px tall.
  - The ↔ is an `aria-hidden` SVG about 32 px wide (twice the first drawing's glyph); its measured width is recorded in
    W1b.
  - Its accessible name is `extendName` (unchanged).
  - It has a dashed border.
  - At ≥ 900 px the rail keeps the word and the amount, with no icon (ADR 0199 d11), unless the owner rules otherwise.
  - Where the pill does not fit line 1, it wraps by the wrap rule: never clipped, never scrolled. The fit at 390 and 320
    in `ro` and `ru`, and for `+N din G`, is **measured in W1b**.
- **AC-P6 — the title.**
  - Below 900 px the *Poziție* title occupies no visible box: `clip`, or a 1 × 1 visually-hidden pattern.
  - It is never `display: none`.
  - The section and `role="group"` are still named *Poziție* in the accessibility tree.
  - At ≥ 900 px the title is visible.
- **AC-P7 — refusals (OQ-2 (ii), ruled 2026-12-12; amended by Amendment A2: the reason is whole, not clamped).**
  - A refused move's arrow button is `aria-disabled="true"`, focusable, and does nothing when pressed; it is greyed.
  - Below 900 px the refused control is **44 px tall** (±1), the same as an unrefused one, and holds no reason text.
  - Below 900 px a **full-width line under the Poziție row** shows the **whole sentence**: its box spans the row's
    content width, it starts at or below the row's bottom, it has **no line clamp** (the computed `line-clamp` /
    `-webkit-line-clamp` is none and the line is not height-limited), its text equals the sentence in the button's name,
    and it has 0 px horizontal overflow.
  - With both moves refused by two different sentences, **both show in full**, and each equals its own button's
    sentence.
  - The full sentence is in the move button's accessible name, byte-identical to the pre-M19 name (AC-P4).
  - The reason is not announced twice: **one copy in the accessibility tree** and no second live region. **Finding F1
    (QA, 2026-12-12):** at ≥ 900 px the in-pill reason is a second, non-ignored copy beside the button's name,
    pre-existing at base. **W1b fixes it, and this bullet holds the fix on both shells.**
  - At ≥ 900 px (ruled 2026-12-13, ADR 0199 A.9) the rail uses the same segmented control and the same reason line
    **under the row**, whole and unclamped, with the one-copy rule above. This replaces "inside the control's refused
    side or beside it"; the two QA rail legs that assert the in-pill reason change accordingly.
  - The developer's W1b measurements (A.9) are **pending QA**: rail row 52 px with and without a refusal plus a 32.4 px
    reason line; phone RO row 44 px; RO longest refusal 3 lines (48.6 px); RU `p5` 4 lines at 320.
  - Recorded, not asserted: the line's height and line count for the longest real refusal
    (`MOVE_ACROSS_CORNER_WIDTH_DIFFERS`) at 390 and 320 px, in `ro` and `ru` (BACKLOG 333). **Measured in W1b.**

### Dock (W1)

- **AC-D1 — position and shape.**
  - `section-nav` is the **last element child** of `editor-panel` and comes after `panel-body` in DOM order.
  - Its box's bottom equals the sheet's bottom (±1 px), and its height is 64 px (±1).
  - It is outside `panel-body`, so scrolling the body never moves it.
- **AC-D2 — columns.**
  - For N = 1, 2, 3, 4 offered sections, the dock has N buttons of equal width (±1 px) that fill its width.
  - At N = 0 (a corner piece) `section-nav` is absent.
  - Witnesses: N = 1, a slot; N = 4, the sink cabinet; N = 2 or 3, a body that offers fewer sections. QA finds one in
    the seeded design or a fixture, and records which.
- **AC-D3 — labels and badge.**
  - At 320 and 390, in `ro` and `ru`, no dock label is clipped or overflows (`scrollWidth ≤ clientWidth` on each
    button).
  - The icon sits above the label.
  - The count badge appears on the *Înlocuiește* button only, and only when `count > 0`. It stays a separate text node
    (the existing "separated count" test).
- **AC-D4 — the mark.**
  - Exactly one button has `aria-current="true"` when a section is open, and none when collapsed.
  - The marked button differs from an unmarked one in background and has an accent top bar.
  - Its label contrast is ≥ 4.5:1.
- **AC-D5 — states unchanged.** Every test in `phone-sheet.dom.test.ts`, `phone-sheet.lifetime.adversarial.dom.test.ts`
  and `phone-sheet.sequences.property.dom.test.ts` that asserts **state** (collapsed or open, which section, carried
  through a command, reset on a pick, the slot rule) passes unchanged. Only assertions about the dock's **location** are
  updated, and each such edit is named in the wave report.
- **AC-D6 — desktop.** At 1440 × 900 and at 900 × 844 the dock is not visible and takes no box, and every section is
  rendered.

### Header (W2)

- **AC-H1 — the actions.**
  - The DOM holds no element with `data-testid="panel-close"`.
  - `panel-remove` (when `canDelete`) and `panel-done` are inside the panel's `<header>`.
  - Each is ≥ 44 × 44 px on the phone and ≥ 52 × 52 px at ≥ 900 px.
  - Their accessible names are `ro.panel.remove` / `ro.panel.done` (`ru` in Russian).
  - `panel-done`'s computed background is `--confirm` (`rgb(63, 122, 69)`).
  - Pressing `panel-done` deselects (the panel closes) and changes nothing in the design (existing dismiss test,
    reduced to one control).
- **AC-H2 — no footer.**
  - `editor-panel` contains no `<footer>` element.
  - No interactive element sits below the dock on the phone.
- **AC-H3 — one price, one size.**
  - Exactly one `[data-testid="panel-price"]` exists in the document while the panel is open, inside the header, with
    `aria-live="polite"`.
  - Its label and amount have **equal computed `font-size`**, with weights 400 / 700, and `text-transform: lowercase`
    on the label only.
  - With no price (a failed or unsupplied query) the element is absent and the header shows no *de la* text.
  - At ≥ 900 px its computed `display` is `none`.
- **AC-H4 — the flag.**
  - `panel-price-flag-region` exists in every state with `role="status"` and computed `display: contents`. It is a
    direct child of the panel's `<header>`, after the actions cluster, and never inside the text column.
  - On a flagged total its `panel-price-overflow` text equals `ro.price.overflowingTotalWarning` byte for byte (ADR
    0065 7b).
  - On the phone the warning's box spans the header's content width and starts below the action buttons' bottom.
  - It wraps rather than clips at 390 and 320.
  - At ≥ 900 px it is not visible.
- **AC-H5 — the remove reason (property).**
  - For every `canWrite` ∈ {`true`, `false`, `"checking"`, `"check-failed"`} × `saveStatus` ∈ the `SaveStatus`
    union × `canDelete` ∈ {true, false}: `panel-remove-reason` is visible **iff** `canDelete ∧ isRemoveDisabled`. When
    it is visible, `panel-notice` is non-empty.
  - The reason's box lies inside the header and inside the viewport at 320 and 390, in `ro` and `ru`.
- **AC-H6 — type.**
  - The title is one line (its height equals its line height ±1 px) and is truncated with an ellipsis when too long.
    Witness: *Dulap suspendat cu uscător de vase*, 295 px *[measured]*.
  - The details line is never clipped (`scrollWidth ≤ clientWidth`) and may wrap. Witness at 320 px: 207 px of
    details against about 184 px of column *[measured]*.
- **AC-H7 — colours.**
  - `--confirm` exists in `globals.css` with value `#3f7a45`.
  - White on it is ≥ 4.5:1.
  - The bin's icon contrast on its background is ≥ 4.5:1.
  - No other colour token changes value (diff `globals.css` against `170ebaa3`: one added line plus its comment).

### Heights and stability (W2, re-checked at close)

- **AC-C1 — collapsed, quiet:** the `editor-panel` height is **≤ 215 px**. Frame C measures 198 px [doc]; the threshold
  allows production line heights. The sheet's bottom is 844 (±1).
- **AC-C2 — collapsed, one extension** (a body with one Romanian `+N mm` offer). *(Amendment A.)* The old claim that
  the extension sits on line 1 with ≤ 215 px rested on "`+50 mm` fits at 390", which QA measured as false for the
  two-pill layout (ADR 0199 Amendment A5). Under the segmented control and the stacked Extinde pill, **whether it fits
  line 1 at 390 and 320, and the height, are measured in W1b**; the ≤ 215 px threshold is kept only where W1b measures
  one line, and a wrapped case is bounded by AC-C3.
- **AC-C3 — collapsed, extensions wrapped to line 2:** ≤ AC-C1's measured value + 56 px (one 44 px line plus the gap).
- **AC-C4 — collapsed, a move refused** (OQ-2 (ii), amended by Amendment A2): ≤ AC-C1's measured value plus the reason
  line's own measured height (+1 px), for the longest real refusal, **unclamped**, and for two different refusals shown
  at once. **To be measured in W1b**, at 390 and 320. (The earlier "one-line and two-line reason" cases assumed a clamp
  and are withdrawn.) The architect's earlier figure, ≤ 225 px, assumed the reason inside the pill (OQ-2 (i)) and no
  longer applies; no replacement number is invented here. The dock stays wholly inside the viewport.
- **AC-C5 — collapsed, flagged total:** ≤ AC-C1's measured value plus the warning block's own height (+1 px). The dock is
  wholly inside the viewport.
- **AC-O1 — open, quiet:** for each of *Înlocuiește*, *Finisaje*, *Mâner*, *Lățime*, the content area is **≥ 422 px**.
  That is `section-nav.top − section-position.bottom`, or the bottom of `.pinned` when the rejection banner or the
  structural note shows. The sheet's height is 78 dvh (658 px ±1).
- **AC-O2 — open, one-line notice** (the move confirmation, after a move with a section open): content area ≥ 380 px.
  This is a planning threshold: 422 minus one notice line of about 40 px *[inf]*. The measured value is recorded.
- **AC-O3 — open, worst case** (flag + a three-line notice + the rejection banner): the header, Poziție and the dock
  are wholly inside the viewport, and the content area is ≥ one offer row (`--row-height`, 82 px).
- **AC-N1 — a notice does not move the controls.** In the collapsed state, before and after a move's confirmation
  appears, `section-position` and `section-nav` keep their `top` (±1 px). Only the sheet's top edge moves. The same
  holds when the confirmation clears.
- **AC-S1 — short screens, 320 × 568:**
  - the collapsed height is recorded (BACKLOG 327 note);
  - with a section open, the header and the dock are wholly inside the viewport;
  - Poziție scrolls with the section (its `top` changes when the body scrolls), as the 640 px rule requires;
  - no control is clipped horizontally.

### Touch and keyboard (W1 and W2)

- **AC-T1:** every interactive element in the header, Poziție and the dock is ≥ 44 × 44 px at 390 and 320, in `ro` and
  `ru`.
- **AC-K1 — tab order, phone, a section open:** header bin → ✓ → notice actions (if any) → Poziție controls in DOM order
  → the open section's controls → dock buttons. Focus never enters a section that is not shown. The DOM order equals the
  visual top-to-bottom, left-to-right order: for each pair of consecutive tab stops, the later one's box is below, or on
  the same line and to the right.
- **AC-K2:** ←/→ move the cabinet only while focus is inside `position-row`. A dock button, the bin and the ✓ take no
  arrow key (§11 row 38; the existing tests repointed).

### Desktop (W1 and W2, by OQ-1)

- **AC-W1 — under OQ-1 (a)**, at 1440 × 900 against the W0 baselines:
  - the rail is 420 px wide;
  - every offered section is rendered, in §9 order;
  - no dock, price or flag is visible in the rail;
  - the header shows the bin and the ✓ and no ×;
  - no `<footer>`;
  - Poziție shows the moves then the extensions, with the arrows inline;
  - every rule outside the header and the Poziție row (sections, offer rows, chips, steppers, spacing tokens) is
    unchanged. That is checked by the visual reviewer against the baseline captures and by the existing
    `editor-rail.desktop`, `materials.desktop`, `hardware.desktop` and `accessories.desktop` specs staying green with
    only `panel-close` repointed.

  Under (b) or (c) this criterion is rewritten in the dispatch.

### What must not happen

- **Never a horizontal scroll** in Poziție, the header or the dock, at any width ≥ 320 or in any locale.
- **Never two copies** of the price, the live region, `panel-done` or `panel-remove` in the DOM, hidden or not.
- **Never a DOM / visual order mismatch** on either shell: AC-K1's pairwise check, run on both shells.
- **Never a control under 44 px** on the phone, including a refused move, a wrapped extension and a one-up dock button.
- **Never the flag region `display: none`** on the phone, and never the price as `0` or `—` when it is absent.
- **No change to** `panel-model.ts`, `use-sheet-section.ts`, `position-actions.ts`, any message string's text, any
  domain file or the global settings sheet. W3's key deletion is the only copy change.
- **No regression on the existing behaviour suites:**
  - swipe isolation (`phone-sheet.e2e` swipe tests);
  - tap-through protection (`editor-panel.e2e` *"the tap that opens the sheet is not also delivered…"*,
    `phone-sheet.adversarial` *"a selecting tap that lands on the collapsed sheet"*);
  - the read-only share view (`read-only-panel.e2e`, `phone-sheet.adversarial` *"the read-only share view"*);
  - the 899 / 900 px boundary (`phone-sheet.adversarial` *"where the sheet becomes a rail"*).

## 7. QA counterexamples owed

Each row is a test that must fail if the rule is broken.

| # | Wave | Counterexample |
| --- | --- | --- |
| 1 | W1 | Russian, 320 px, no extension: the right move drops to a second line. AC-P2 must catch the measured +1 px case. |
| 2 | W1 | Two extensions at 390: one extension on line 1 with a move pushed to line 2 (AC-P3). |
| 3 | W1 | `+200 din 700` at 390 with `overflow-x: auto` reinstated: AC-P1 goes red, not green-with-scroll. |
| 4 | W1 | The refused move with the longest reason widens the row or its reason line past the content edge (min-content leak), or the reason line is clamped (Amendment A2 removed the 2-line clamp): AC-P1, AC-P7. |
| 5 | W1 | A dock with N = 1 drawn at quarter width (fixed `repeat(4, …)`): AC-D2. |
| 6 | W1 | The dock kept inside `panel-body`, so it scrolls away with a long offer list: AC-D1. |
| 7 | W1 | The Poziție title made `display: none`: the group loses its name (AC-P6). |
| 8 | W1 | A dock button that moves the cabinet on ←/→ (AC-K2). |
| 9 | W1 | At 900 px the dock still takes a box (AC-D6). |
| 10 | W2 | A second `panel-price` left in a hidden footer: AC-H3's *exactly one*. |
| 11 | W2 | The flag region made `display: none` when there is no warning: AC-H4. Sabotage both ways (R6). |
| 12 | W2 | The price label at 13.5 px and the amount at 14.5 px, as frame C draws: AC-H3 and `price-bar-layout`'s `FIGURE_SURFACES` must go red. |
| 13 | W2 | Read-only with `canDelete: false`: no reason and no bin, and the notice still shows (AC-H5's property). |
| 14 | W2 | `check-failed`: the notice's retry button is reachable by Tab after the ✓ and before Poziție (AC-K1). |
| 15 | W2 | A move confirmation appearing in the collapsed state shifts Poziție by the notice's height (AC-N1). |
| 16 | W2 | The details line truncated with an ellipsis at 320 (AC-H6). |
| 17 | W2 | Desktop: the × still rendered beside the ✓ (AC-H1, at 1440). |
| 18 | W2 | A flagged total at 320: the dock pushed below the viewport (AC-C5, AC-O3). |
| 19 | W2 | **A pick that lands where the bin now stands.** The header actions sit at roughly y 640–700 at 390 × 844 in the collapsed state *[inf from frame C: sheet top about 646, header row below the grabber]*, which is where a base cabinet is often tapped. Pick a cabinet whose tap point falls inside the bin's box once the sheet has opened. Nothing is removed, the design is unchanged, and the sheet is collapsed on the picked cabinet. ADR 0140 decision 4's after-press guard should hold; the existing tap-through tests cover only the move button and the section button. QA first records where base cabinets land on the seeded design at the default camera. |
| 20 | W2 | The same as row 19 for the ✓: the pick must not be delivered to it, so the sheet must not close the moment it opens. |

## 8. Tests that change, and which test ids stay

**Test ids.**

| Test id | M19 |
| --- | --- |
| `editor-panel`, `panel-body`, `panel-label`, `panel-detail`, `panel-notice`, `panel-rejection`, `section-position`, `position-row`, `position-move-left/right`, `position-extend-left/right`, `section-nav`, `section-nav-<kind>`, `section-*`, `panel-price`, `panel-price-total`, `panel-price-flag-region`, `panel-price-overflow`, `panel-remove`, `panel-remove-reason`, `panel-done`, the notice action ids | **Stable**: same id, same element role. Only the location changes. |
| `panel-close` | **Deleted.** Every caller repoints to `panel-done`. |

**Known to break or need an edit** [src: `rtk proxy grep` over `apps/web/tests`]. Paired with the wave that breaks them.
These are test files and do not count toward the five-file limit.

- **W1:**
  - `tests/panel/position-row.dom.test.ts` (`:114` *"an Extinde between"*, `:133-146` the four-control order);
  - `tests/panel/phone-sheet.dom.test.ts` (nav location, `:492-500`);
  - `tests/e2e/phone-sheet.e2e.spec.ts`:
    - `:126` *"position row, the section buttons and the footer"*;
    - `:286` the refused-reason height;
    - `:340` *"the row wraps rather than clipping it"*, which becomes the dock's own focus-ring case;
  - `tests/e2e/phone-sheet.adversarial.e2e.spec.ts` (the keyboard path `:302-340`, the RU wrap case `:452`);
  - `tests/e2e/support/cabinet-move-extend*.ts`, if they assume the order.
- **W2:**
  - `tests/e2e/support/panel.ts:119`, the shared dismiss helper (`panel-close` → `panel-done`);
  - `editor-rail.desktop` `:174`; `global-colour` `:354`; `qa-8d-review-arrival` `:79`, `:326`, `:463`, `:637`;
    `qa-8d-review-history` `:186`; `qa-8d-review-screen` `:710`; `cabinet-handle-follow.desktop` `:38`;
    `support/u-gate.ts:481`; `support/u-cutaway-scene.ts:129`;
  - `qa-8k2-design-return` `CLOSES_THE_PANEL` (`:66`), which reduces to one control;
  - `editor-panel.e2e.spec.ts`:
    - `:198-207` the footer box;
    - `:209` *"keeps its footer pinned"*, which becomes *"keeps its header pinned"*;
    - `:391` *"× and Gata both dismiss"*, which becomes one control;
  - `phone-sheet.dom.test.ts:259` (the × case) and `phone-sheet.sequences.property.dom.test.ts:140` (the close
    action), reduced to `panel-done`;
  - `position-row.dom.test.ts:278-283` (keys on the header and footer), repointed to the bin and the ✓;
  - `price-footer-growth.e2e.spec.ts`, which becomes the header-growth spec (AC-C5, AC-H4), renamed or retitled;
  - `tests/price/price-bar-layout.test.ts` (`FIGURE_SURFACES` and `paletteOf(…, "footerPriceWarning")`, if the
    classes are renamed);
  - `tests/price/price-announcement.test.ts` (`"§9's footer"` labels; the region id is unchanged);
  - the comments in `price-bar-states.adversarial.test.ts` (the ids are unchanged);
  - `read-only-panel.e2e.spec.ts` (`panel-remove-reason` location);
  - `phone-sheet.e2e.spec.ts:126-160` (the price, remove and done are now in the header);
  - `tests/panel/panel-footer-price.test.ts`'s header comment only (the model is unchanged).
- **W3:** `tests/i18n/golden-output-hashes.ts:873`.
- **Not expected to change** (model-level, and the model is untouched): `panel-model*.test.ts`,
  `panel-footer-price.test.ts`'s assertions, `use-sheet-section` tests.

**Not checked here, owed by QA:** a full `rtk proxy grep -rn "footer"` over `apps/web/tests/e2e` for boxes measured
against the footer. The list above was built from the test-id grep, which can miss a test that locates the footer by
class or role.

## 9. Risks

| # | Risk | Mitigation |
| --- | --- | --- |
| R1 | OQ-1 is answered (c), keep the desktop. | ADR 0199 d11 states the cost. The plan is then re-cut: W2 needs duplicated controls with distinct test ids, plus a desktop-only Poziție order by CSS (a focus mismatch). Return to planning, do not improvise. |
| R2 | The real collapsed height misses 215 px: production line heights, the notice's empty-state padding, `.pinned`'s 2/10 padding, the body's 18 px gap. | W1 item 5 and W2 item 5 move the paddings to frame C's. QA records every component height. A miss is a finding against the implementer, not a threshold to loosen. A threshold changes only by a dated plan note with the measurement. |
| R3 | A screen reader user presses a dock button and the newly shown section is **above** them in reading order. | The order is the visual order (AC-K1), and the visual pass checks it with VoiceOver at close. Recorded rather than solved. `aria-controls` is not added (weak screen-reader support); a follow-up may add it. |
| R4 | The two extensions show identical accessible names when both offers end at the same width. | Pre-existing (ADR 0191's `extendName` has no side). M19 does not change names (AC-P4). Recorded for the backlog at close if QA confirms it. |
| R5 | Frame C's numbers are read as gospel where they conflict with the owner's rulings. | ADR 0199 d1 lists the departures by name: the price sizes, the bin palette, the amount text, `overflow-x`. |
| R6 | The pinned header plus the dock leave too little room on a phone held sideways (844 × 390). | AC-S1 covers 320 × 568. Landscape is recorded at the visual pass. The 640 px rule already lets Poziție scroll; the header and the dock stay. If landscape fails, it is a backlog row, not a silent fix. |
| R7 | The keyboard path changes (actions now first). | AC-K1 and the M17 precedent: raise to Full tier if `moveOnKey` changes. |
| R9 | The destructive bin moves from the screen's bottom edge into the zone where a pick's finger lands (§7 rows 19–20). | The after-press guard (ADR 0140 d4) exists. Rows 19–20 prove it covers the new boxes. If it does not, the fix is in the guard's coverage, and the bin is not moved without a plan note. |
| R8 | The milestone and ADR numbers collide on merge with `m18-multi-tenant-foundation`. | The ADR is already 0199. Rename the plan before W0 commits (header *Numbering*). |

## 10. Verification method

### 10.1 Baselines (W0 item 1)

Taken on the `170ebaa3` tree before W1, kept **outside the repository** (session scratchpad or the visual agent's
directory, with the path recorded in STATUS). Captures and box dumps:

| Viewport | States |
| --- | --- |
| 1440 × 900 | the sink cabinet; a slot; the read-only share view; a flagged total; a refused move |
| 390 × 844 | the same, collapsed and with each section open |
| 320 × 568 | collapsed and one section open |

Each dump holds the boxes of the header, `position-row` and every control, `section-nav`, the footer and the sheet. The
desktop dump is what AC-W1 is checked against.

### 10.2 Per wave

- **QA** writes the property tests (AC-P1, AC-H5), the e2e boxes and the R6 sabotage pairs:
  - remove the wrap → AC-P1 red; move only a test id → green;
  - make the flag region `display: none` → AC-H4 red;
  - add a second price → AC-H3 red;
  - restore the × → AC-H1 red.
- **The visual reviewer** captures the built surface at the three viewports (`browser-and-visual-qa.md`) and compares
  with the baselines and with frame C side by side. A model of the layout is not evidence (WORKFLOW, *Working
  conventions*).
- **The coordinator** reads the diff and runs, quoting each result (`rtk proxy`):
  - `pnpm --filter web test -- tests/panel tests/price`;
  - the touched e2e specs on both projects;
  - `pnpm format:check` last.

### 10.3 Close

- `pnpm check`, then `pnpm ci:local` on a clean tree (R8).
- The test audit. A "cannot fail" finding blocks the close.
- The scribe:
  - STATUS;
  - the BACKLOG rows (325 closed with the measured collapsed height; 326 already closed by OQ-3 on 2026-12-12; 327
    noted; 333 closes once QA confirms W1b's unclamped line counts at 390 and 320, because Amendment A2 removed the
    2-line clamp and the developer's figures are in ADR 0199 A.9);
  - `docs/design/README.md` lists the new mockup file as the phone-sheet specification (section C);
  - archiving.

## 11. Owner questions

Drafted in ADR 0199 *Owner questions* and asked by the coordinator with a picture. **All four were answered on
2026-12-12** (relayed by the coordinator as option selections, not transcripts; ADR 0199, *Owner answers*). The architect's
default and recommendation columns are kept as history.

| # | Blocked | Default if unanswered | Recommendation | **Owner answer, 2026-12-12 (relayed)** |
| --- | --- | --- | --- | --- |
| OQ-1 Desktop rail | W1 dispatch and W2 | none: it must be asked | (a): the same header buttons and Poziție row on the rail, everything else unchanged | **(a)**: the rail takes the same header icons as the phone (red bin, green ✓, × gone) and the same Poziție row; everything else on desktop unchanged. AC-W1 stands as written. |
| OQ-2 Refused move reason | nothing | (i): today's one-line clamp in the pill | (ii): a full-width reason line under the row, ≤ 2 lines | **(ii)**: on the phone, a full-width line under the Poziție row, up to 2 lines, pills stay 44 px. Replaces (i); §5 W1 item 3, AC-P7, AC-C4, §7 row 4 and §12 follow it. |
| OQ-3 Gata ✓ (not save icon); bin pale red (not solid); open 78 dvh | nothing | as drawn | confirm as drawn | **All three confirmed.** BACKLOG 326 closes. |
| OQ-2 and OQ-4, later (Amendment A, 2026-12-12) | W1b | — | — | OQ-2 (ii)'s "≤ 2 lines" is withdrawn: the reason shows whole. OQ-4's `+50 mm` stands, now stacked over a wide ↔ in a pill that also shows *Extinde*. The moves became one segmented control. See ADR 0199 Amendment A. |
| OQ-4 Extension text `+50 mm` or `+50` | nothing | `+50 mm` (no copy change) | `+50 mm`: dropping *mm* does not stop the Russian row wrapping | **`+50 mm`**: the pill keeps the current amount text with the ↔ icon; no new copy keys. |

## 12. BACKLOG

| Row | M19 |
| --- | --- |
| 325 footer wraps; collapsed about 378–436 px | **Closes** when AC-C1 is measured in the app (no footer exists). |
| 326 open 78 dvh against M3's about 62 % | Frame C draws 78 dvh. **Closed 2026-12-12**: the owner confirmed the height through OQ-3 (relayed). The entry moved to `resolved.md`. |
| 327 short screens hide the pick | **Touched, not closed.** The collapsed sheet shrinks (AC-S1 records it), but framing is BACKLOG 16 / 318's. |
| 333 refused reason clamped to one line | **Touched, not closed yet.** OQ-2 (ii) moved the reason to a line under the row; **Amendment A2 (2026-12-12) removed the 2-line clamp**, so the whole sentence shows. 333 **closes on that ruling once W1b measures the unclamped line at 390 and 320** (line counts and heights recorded). Not closed before the measurement. **Update 2026-12-13:** the W1b developer measured RO longest refusals at 3 lines (48.6 px) and RU `p5` at 4 lines at 320 (ADR 0199 A.9, developer-measured). **QA has not confirmed, so 333 stays open.** |

## 13. Close-out owed

Appended here by the scribe at close: what shipped per wave with commits, the measured AC-C / AC-O figures, review rounds
and findings, deviations, and deferred items with owners.
