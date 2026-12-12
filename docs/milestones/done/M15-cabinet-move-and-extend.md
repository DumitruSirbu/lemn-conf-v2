# M15 — Move a selected cabinet left or right, and extend it into the gap beside it

Dated status, 2026-12-11: shipped to main (PR #23, 2026-12-07); archived. The status line below is historical.

Status: **Planned, 2026-12-04 (architect). Questions answered 2026-12-04** (§12): ADR 0191 is Accepted. The only
remaining gate before W1 was the W0 census, now recorded in §11, so **W1 can start**. **W0b** (the committed census
harness, the baseline digest and G-Q5's measurement) must land before W2 and W2b. W2 follows W1.
W5 is in scope. **Added 2026-12-04 (owner ruling): W2b**, a generation change that absorbs a run-end remainder under the
fill floor into the neighbouring body (§6, §9 AC-G, ADR 0167 Amendment C). W2b's sub-questions G-Q1 to G-Q4 were **answered
by the owner on 2026-12-04** (§12). The corner case is a recorded follow-up. G-Q5 is a measurement, W0b, which comes
before W2's offer rule (§13). **Added 2026-12-04 (architect, on the coordinator's classification): W1b.** G-Q5 came back
non-zero: `setWidth` accepts width growths that put one cabinet inside another. This is an implementation defect,
[ADR 0192](../../decisions/0192-a-width-growth-may-not-spend-an-empty-column-whose-strip-puts-a-cabinet-into-another-and-adr-0122s-growths-stay.md),
and W1b repairs it before W2 (§6, §9 *Width growth never collides (W1b)*).
**Update 2026-12-05:** W1 to W5 are committed and W6's documentation is written (§14). **Not Done, not archived:** the W4 to W5
test audit is running, and the owner sign-offs in §14 are open.
Branch: `m15-cabinet-move-and-extend` (the milestone branch; the plan was drafted on
`claude/plan-321-cabinet-move-extend`, which it moved from on 2026-12-04).
Backlog: **321**. Decision: [ADR 0191](../../decisions/0191-a-selected-cabinet-moves-by-swapping-its-column-with-the-neighbour-and-extends-into-an-adjacent-empty-space.md)
(**Accepted**, owner ruling 2026-12-04).
Design: `docs/design/mockups/Configurare actiuni dulap.dc.html` (Claude Design, *Configurare · acțiuni pe dulap*).
Frames B2 (desktop) and M3 (phone) were named by the owner. B1, M1, M2 and the C section give the context.

**Numbering.** M14 is the last milestone in `milestones/README.md`. No branch holds an `M15*` plan or an ADR `0191*`:
`git log --all --name-only -- 'docs/milestones/M15*' 'docs/decisions/0191*'` printed nothing on 2026-12-04 [run by
the architect].

**Evidence tiers** (`best-practices/documentation.md`):

- *[doc]* quoted from this repository, with its location;
- *[src]* read in source at HEAD `7afc16e6` on 2026-12-04;
- *[inf]* the architect's inference, with what would falsify it;
- *[relayed]* (added 2026-12-04, W1b) measured by the coordinator or a developer and relayed, not run by the architect.

W1b's text (§6 W1b, §9 *Width growth never collides*, §12 G-Q5's result, §13's result) cites source read at HEAD
`71009de4` (after W1's code), not `7afc16e6`.

Nothing in this plan was run except `git` and `grep`.

---

## 1. Goal

When a cabinet is selected, the customer can:

- **move it one place left or right**: a swap with the immediate neighbour, cabinet or gap;
- **extend it into an adjacent gap**, up to the widest the cabinet may be built.

On desktop the actions sit on the body (frame B2). On the phone they sit in the sheet (frames M1 to M3). Both shells
read one domain answer. The owner's own warning, *"this can break someting"*, is why §3 leads with the decision
conflicts and §8 with the risks.

## 2. What already exists, and what is new

| Capability | Exists? | Where | Tier |
| --- | --- | --- | --- |
| Widen a column into an adjacent empty column, the whole column moving, the run total conserved | **Yes** | `commands/set-width.ts:90`, `commands/plan-width-funding.ts:51`, `commands/apply-column-moves.ts:25` | [src] |
| Judge a width by running `setWidth` and discarding the design, so offered = accepted | **Yes** | `queries/width-steps.ts:57`, `queries/width-options.ts:88` | [src] |
| Choose the funding side | **No.** The order is fixed `right` then `left`, and `right` = +along | `plan-width-funding.ts:28`, `:175-179` | [src] |
| Fixed or discrete width detection | **Yes** | `columnWidthChoices().notResizable` (`set-width.ts:197`); ADR 0035 d3 ranges (`panel-model.ts:911`) | [src] |
| Move frozen column extents to new keys, with key-collision and whole-mm guards | **Yes**, written for a resize | `apply-column-moves.ts:100-208` | [src] |
| "No opening over a body" assertion | **Yes** | `validate-width-result.ts:36` | [src] |
| Merge adjacent empty columns | **Yes** | `merge-empty-columns.ts:104` (ADR 0166) | [src] |
| Domain side → screen side, per wall and corner direction | **Yes** | `crossesOnScreen`, `apps/web/src/i18n/content.ts:304` (table at `:291-298`) | [src] |
| Structural (corner) flag | **Yes** | `StructuralReason = "corner"`, `void-engine.ts:73`; `SelectionMeta.structuralReason` | [src] |
| **Move / swap / reorder command** | **No.** "swap" in the domain means *replace in place* (§5.3, `insert-body.ts:1`) | — | [src] grep for `reorder\|moveColumn\|swap` |
| Move / extend actions in the panel, the sheet or the scene | **No** | `panel/`, `scene/` | [src] |
| Ghost or preview outline in the scene | **No.** The only outline is the selection's | `scene/kitchen-stage.tsx:426-451`, `three-adapter/src/selection-outline.ts` | [src] |
| Collapsed sheet with section buttons (M1, M3) | **No.** The panel is one component with a CSS shell branch | `panel/editor-panel.tsx:36-55` | [src] |
| Keyboard ←/→ on the editor | **No** | grep `ArrowLeft` in `apps/web/src` finds dialogs and menus only | [src] |

**So:** *Extinde* is mostly built. It needs a query and an optional side on `setWidth`. **Move is a new domain
command.** All the UI is new.

## 3. Decision conflicts: read this before anything else

The sweep, with each record and how it is settled, is in ADR 0191. The three that decide the shape of the milestone:

1. **Move was decided and rejected.**
   - DEVELOPMENT-SPEC §13.1, line 605 [doc]: *"Reorder (Mută la stânga/dreapta) removed … The rule stands."*
   - ADR 0003 §2, line 67 [doc], retires it.
   - Backlog 4 (resolved) [doc]: *"§13.2's rejection stands unless a new reason appears."*
   - The mockup flags the same conflict (line 121) [doc].

   The owner's request is the new reason. **The owner accepted the supersession on 2026-12-04 (Q1).** §13.1 and
   ADR 0003 carry dated supersession notes pointing to ADR 0191.
2. **The mockup's move cannot be built on the column model.**
   - Line 38 (A2): *"Dulapurile suspendate rămân pe loc"*.
   - Line 121: the wall cabinets do not move with the base, so at different widths the rows stop lining up [doc].
   - A column has **one along-wall extent for all bands**: ADR 0122 decision 4, ADR 0166 decision 5, backlog 12
     *"Do not attempt … inside a wave"*, ADR 0035 decision 6 *"A column is one width at every level, except the hood"*
     [doc].

   Moving a base alone at a different width is ADR 0031's deferred *per-level* model, measured at M2's size [doc].
   **The owner ruled the whole-column swap (Q2, *"Move with the base"*).** The per-level move is not built.
3. **Undo was removed** (§5.1, §13.1, ADR 0003). The mockup's *Anulează* (C2, line 101; M2, line 112) is described as
   *"doar schimbul invers"* [doc]. After a move into a gap that then merges (ADR 0166), the opposite swap is **not** an
   inverse [inf: falsified if the merge cannot run after a swap, which W1's property test settles]. So *Anulează* is
   not built (Q5, coordinator decision).

A further boundary: the milestones README (line 83) says *"The one sanctioned difference: on mobile the sheet is
dismissed to inspect the result; every edit still applies immediately. Any second difference is a defect until proven
otherwise."* [doc]. Desktop canvas handles against phone sheet buttons is a difference of **chrome**, not of rules: both
read one query (AC-U1). M2's *"preview briefly, then apply"* (line 112) would be a second **behavioural** difference,
so it is not built: an action applies at once on both viewports (Q4, coordinator decision).

## 4. Scope

**In, subject to the owner's answers:**

- The domain command `moveColumn` (ADR 0191 d1 to d3).
- One query, `positionActionsFor`, publishing per selection:
  - a move verdict for each **domain** side (`lower` and `higher` along the wall), each carrying the engine's reason
    when refused. The domain package cannot see the screen. The web maps screen-left and screen-right onto these
    sides through `crossesOnScreen`, once (ADR 0191 d4);
  - zero, one or two *Extinde* offers (one per abutting gap, keyed by domain side), each with `fromMm`, `toMm` and
    `gapMm`.
- `setWidth` gains an optional editor-only funding side (ADR 0191 d6). One *Extinde* per touching gap (Q3).
- The store: `moveSelected(side)`, `extendSelected(side)` (domain sides; the panel row maps a screen side to one), and
  a non-persisted `positionPreview`.
- The panel's *Poziție* row, shared by both shells:
  - *‹ Mută la stânga*, *Mută la dreapta ›*, *Extinde · +N mm* (the C1 buttons, M1's quick-action row);
  - ←/→ while focus is in that row;
  - a confirmation line after an action (*"Mutat la stânga."*, *"Extins la 800 mm"*), with no *Anulează* (Q5).
- Desktop canvas handles (B1, B2): ‹ and › on the selected body's edges at mid-height, and *+N* standing in the gap.
  Hovering or focusing a handle shows the dotted predicted outline of every body that would move or change, with the
  new width's label.
- Phone: M1 and M3's collapsed sheet with section buttons (*Înlocuiește · N*, *Finisaj*, *Mâner*, *Lățime*). W5 (Q6:
  in scope).

**Out:**

- The per-level move (Q2 (c), not chosen). Its trigger stays ADR 0122 decision 4.
- *Anulează* (Q5).
- Frame H's selection restyle: amber outline, corner marks, a live width label under the body (Q6).
- C1's order strip, *"banda"* (Q6). Line 117 already hides it on mobile [doc].
- Frame A's quick bar over the backsplash (not chosen, line 120).
- Drag to reorder (ADR 0003, unchanged).
- Moving across a corner or between walls. *(Dated pointer, 2026-12-08: moving across a corner is taken up by M17, [ADR 0196](../../decisions/0196-a-move-toward-a-corner-jumps-over-it-and-swaps-the-column-with-the-same-width-column-past-the-corner.md), owner-accepted. The non-goal stands for M15 as shipped.)*
- Re-split (backlog 2).
- Any change to generation in W1, W2 and W3a–W6. **W2b changes generation by owner ruling** (ADR 0167 Amendment C).

## 5. Constraints

- **One code path.** *Extinde*'s result is `setWidth`'s result. A move's verdict in the panel is the command's verdict
  (§8: *"never by trying and catching a refusal"* is honoured by publishing the verdict from the query, which runs the
  command, as `width-options.ts` does).
- **No product logic in components.** Enablement, reasons, `+N` and direction mapping come from the domain query and
  `crossesOnScreen`. `panel-model.ts` only formats them.
- **Domain publishes codes, not sentences** (ADR 0095). The RO copy comes verbatim from the frames. RU is drafted and
  flagged for approval (Q7). New keys enter `messages/ro.json` and `messages/ru.json`, and so reach M14's overlay
  (ADR 0188) without extra work [inf: falsified if the overlay lists only an allow-list of keys].
- **Whole millimetres** (product-invariants; `refuseFractionalCentres`, `apply-column-moves.ts:148`).
- **W1, W1b and W2 leave generation untouched.** It never calls `moveColumn`, never passes the new side, and its output
  is byte-identical to W0b's baseline digest (ADR 0110 *alt. D*, ADR 0166 d4; AC-P3). W1b changes `setWidth`, which
  generation calls for its pending resizes, so for W1b the digest is a real check rather than a formality. **W2b changes generated output by
  owner ruling** (ADR 0167 Amendment C); from W2b on, AC-G5 replaces AC-P3.
- **No schema bump.** A move writes only `alongMm` plus the existing `columnExtents` and `emptyColumns`
  (ADR 0044, ADR 0053).

## 6. Waves

Every wave follows WORKFLOW: implement → adversarial QA (gates) → review at the named tier → verify → commit → scribe.
Ownership is per file. W3a and W4 may not run in parallel: both touch `configurator-store.ts` through the preview
state, which is W3a's.

| Wave | Items (≤5) | Production files | Blocked on | Review tier | Reading |
| --- | --- | --- | --- | --- | --- |
| **W0** Census | (1) A read-only census over generated rooms (L left and right, linear, U; the grid 8U S0 used). Per placement and direction, the neighbour class: wall end / corner / empty column / occupied and aligned / blocked by overlap. Also the *Extinde* availability, and the number of columns whose members do not share one `alongMm`, per wall, at cabinet depths 600 and 700. Figures recorded in §11 of this plan (done, 2026-12-04). | none | — (questions answered 2026-12-04) | Coordinator-only (a measurement; R4 binds the figures) | This plan §3, §8; ADR 0191; ADR 0122; ADR 0166 d6 and criterion 7; backlog 4 (resolved) and 12; ADR 0089 *measurement* table; `void-engine.ts` (`deriveColumns`, `derivePlacementRecords`); `generation/generate-kitchen.ts:296`; `plan-width-funding.ts:168-204` |
| **W0b** Census harness, baseline digest, G-Q5 | (1) **The coordinator commits** the census harness from the session scratchpad to the tracked path `packages/configurator-domain/scripts/m15-census/` (`census-lib.ts`, `run-all.sh`, `aggregate.mjs`, a `README.md` giving the command and the grid). `testing-reports/` is git-ignored and is not used. (2) It commits the **baseline digest**, `packages/configurator-domain/scripts/m15-census/baseline-digest.json`: one SHA-256 per grid room and depth over the generated design's placements, steps and commands, at the commit before W1. AC-P3 reads it. (3) It runs and records in §11 the three additions in §13: each *Extinde* gap's `regions`; G-Q5's count of accepted `setWidth` growths that leave two frames overlapping in a shared band; and the bare run-end remainders `0 < r < 200` by cause. (4) The new files pass `pnpm lint` and `pnpm typecheck` as they stand (the package lints `.`), with no lint or tsconfig change; if they cannot, the coordinator says so before committing. | none (harness and data only) | W0 | Coordinator-only (a measurement; R4 binds the figures) | §11, §13 of this plan; ADR 0122 d2; `plan-width-funding.ts:168-230`; `best-practices/ci-and-local-gates.md` |
| **W1** Move command and move verdicts | (1) `moveColumn({design, catalog, columns, target, towards: "lower" \| "higher", occurredAt})`: whole-column swap by translation (ADR 0191 d1 and d2). (2) Refusals: `MOVE_NO_NEIGHBOUR`, `MOVE_TOWARD_CORNER`, `MOVE_CORNER_IS_STRUCTURAL`, `MOVE_COLUMNS_NOT_ALIGNED` (proposed names), `MOVE_HOOD_OVERLAPS` (coordinator decision, AC-M15), and a move-shaped key-collision refusal `MOVE_KEY_COLLISION` with params `{label}` (reduced from the planned `{label, side, collidingKey}` in W1 review CC1.8: the panel shows only the label, and the key is an internal id), because `COLUMN_KEY_COLLISION` carries resize-shaped `EmptySpaceParams` (`rejection.ts:204` [src]). Plus the existing `NON_INTEGER_MILLIMETRES`. (3) Effect `columns_moved` with the re-merged column map. (4) Query `positionActionsFor`, move half: the verdict per domain side, by running the command. (5) Exports. | `commands/move-column.ts` (new), `commands/rejection.ts`, `commands/command-result.ts`, `queries/position-actions.ts` (new), `index.ts` | W0 census recorded in §11 | **Full** | ADR 0191 (all); ADR 0031 rules 1 and 6; ADR 0035 d6 (hood); ADR 0011 Gap D; ADR 0044; ADR 0053; ADR 0166 d1, d6 and criteria 1, 2, 4, 7; ADR 0089; ADR 0045; ADR 0103; DEVELOPMENT-SPEC §3.2, §4, §11 rows 16 and 18, §13.1, §13.2; `apply-column-moves.ts`, `validate-width-result.ts`, `merge-empty-columns.ts`, `plan-width-funding.ts:168-204`, `void-engine.ts:73` |
| **W1b** Width growth never collides (G-Q5, ADR 0192) | (1) `createsAFrameOverlap(before, after)` in `validate-width-result.ts`: the same-wall frame pairs that overlap along the wall **and** in height in `after` but not in `before` (ADR 0192 d1, d5). W1's `framesOverlap` and `verticalExtentOverlaps` move here from `move-hood-overlap.ts` and are exported once. W1's hood check imports them, with no change in behaviour, and no third copy is written. (2) In `applyColumnResize` (`set-width.ts:321`), **on a growth only**, as the **last** check: after the rebuild refusals, `refuseColumnDrift` and `opensAnOpeningOverABody`, reached only by an attempt that would otherwise return `ok`. An attempt that creates such a pair is a refused **side** with reason `absent`, and the scan goes on to the other side (ADR 0192 d1 to d4). These stay byte-identical: shrinks, `fundingScan`, `findAdjacentEmptyColumn`, `byFundingCapacity`, and `recordsTheStripAShrinkHandsOver` with its comment. (3) No new code and no new reason. `refuseNoSideFunds` is unchanged, so the copy does not change. Only doc comments change: `absent`'s (`rejection.ts:96-99`) and the funding notes in `plan-width-funding.ts` (header and `evaluateEmptySpace`), each naming ADR 0192. (4) Paired tests for AC-C1 to AC-C3 and AC-C5, plus the sabotage in AC-C9. (5) **The coordinator** extends the census harness's growth sweep (`scripts/m15-census/width-growth.mjs`). It writes a per-attempt verdict file, at +50 and at each *Extinde* target width, to `$M15_CENSUS_OUT`, which is not committed (like `per-room-digest.json`), plus a compare script. The coordinator runs both at W1b's base commit and after the fix (AC-C4, C6, C7). | `commands/validate-width-result.ts`, `commands/set-width.ts`, `commands/move-hood-overlap.ts` (two functions moved out, now imported), `commands/rejection.ts` (doc comment), `commands/plan-width-funding.ts` (doc comments only) | W0b committed (the harness and the baseline digest); W1 committed (`framesOverlap`) | **Full** (a domain rule: what may fund a resize) | ADR 0192 (all); ADR 0122 (all, decisions 2 and 3 especially); ADR 0031 rules 2 and 3 and the detail *"empty at every level"* (line 145); ADR 0035 d6, d7; ADR 0043; ADR 0191 d5 and its dated correction of 2026-12-04; this plan §9 AC-C1 to AC-C9, AC-M15 (the pre-existing-overlap ruling), AC-P3, §12 G-Q5, §13; DEVELOPMENT-SPEC §3.1 (frames), §3.2; `plan-width-funding.ts`, `set-width.ts:254-369`, `validate-width-result.ts`, `move-hood-overlap.ts`, `rejection.ts:92-122`; tests `qa-w5c.enumeration.test.ts` (`CLEARABLE` rows `A|0.30` and `A|1.30`), `set-width.records-the-strip-it-hands-over.test.ts`; `scripts/m15-census/README.md`, `width-growth.mjs` |
| **W2** Extend | (1) `SetWidthInput.fundFrom?: Side`, restricting `fundingScan` to that side; absent = today's order. (2) `positionActionsFor`, extend half: per abutting empty column, the target `min(ceiling, current + gap)` stepped down to the widest width `setWidth` accepts; absent on discrete or not-resizable columns. (3) Exports. | `commands/width-resize-model.ts`, `commands/plan-width-funding.ts`, `queries/position-actions.ts`, `index.ts` (`set-width.ts` only if the input needs threading) | W1 merged (shared query file); W0b committed; **W1b merged** (it owns `plan-width-funding.ts` and `set-width.ts` first, and AC-E1's offer rule rests on its guard) | **Full** | ADR 0191 d5, d6; ADR 0192 (d6: no band test in the query); ADR 0031 (all); ADR 0035 d1, d3, d6, d7; ADR 0043; ADR 0049; ADR 0122 (the asymmetry stays); ADR 0034; ADR 0110 alt. D; ADR 0166 d4; ADR 0175 (price at width); `set-width.ts`, `plan-width-funding.ts`, `width-steps.ts`, `width-options.ts`, `resolve-column-width.ts` |
| **W2b** Generation: absorb a run-end remainder under F | (1) A plan transform `withTheRunEndsAbsorbed` (one leaf, like `free-end-fill.ts`), run in ADR 0167 D4's order: E6 and O10 first, then this, then the fill for `r ≥ F`. Where `0 < r < F`, the **nearest extendable body on that run, counted from the free end**, widens by exactly `r` in whole millimetres (G-Q1 ruled). Every non-extendable body between it and the free end (the full-height group, a dishwasher niche, a fixed appliance column) moves outward by `r`, which generalises D5's end-group move. A counted body (ADR 0110 *N3 revised* 3 and 10) never moves, so the search stops at it. **On a U's wall A**, which runs between two corners, the free end is the **high end, against the right corner assembly**: wall A's bodies are justified to the low end and its remainder stands at the high end (`u-composition.ts:4-7`, N11.8 [src]). The search runs from the high end toward the low end and stops at the left corner. Bodies move toward the high end, and the right corner never moves. On a large U (`isBackWallBaseOnly`) only the base row widens (ADR 0167 D7). (2) "Extendable" uses ADR 0191 d5's discriminator, read from the catalogue (ADR 0102): stepped width, resizable, every member the column will carry accepts the new width, and the result stays at or under the ceiling (`headroomBelowTheCeilingMm`). (3) The whole column widens: the wall and top bodies follow by the existing upper rules at the base's planned width (G-Q3 ruled), and a hood keeps its width. (4) Where no body on the run qualifies, the owner's answer is to extend the corner. That is **not expressible without a model change** (§12, G-Q2), so in W2b the end stays bare and is counted by cause, and the corner case is a recorded follow-up. (5) Wire into `planComposition` (`generate-kitchen.ts:319-340`, called at `:301`) and record the step in the generation log. | `generation/run-end-absorb.ts` (new), `generation/generate-kitchen.ts`, `generation/free-end-fill.ts` (export `endGroupOf` for reuse, no behaviour change), `generation/leftover-rule.ts` (only if the floor or headroom readers are shared) | W2 merged (baseline only: AC-P3 is measured before generation changes; no code dependency, since the absorb enters the **plan** and needs no `setWidth` side); W0b committed. G-Q1 to G-Q4 answered | **Full** (a domain rule; generated output changes) | ADR 0167 (all, with Amendments A, B and C); ADR 0110 A4, E6, O10 (`leftover-rule.ts`), D4, alternative D; ADR 0109 Amendment E and ADR 0167 Amendment B item 2 (presets); ADR 0166 d4 and ADR 0167 D6 (planned tiles never merge); ADR 0035 d1, d3, d6; ADR 0175; ADR 0168 (test churn is updated, never deleted); ADR 0152; `generation/free-end-fill.ts`, `leftover-rule.ts`, `fridge-end-leftover.ts`, `tall-end-rule.ts`, `generate-kitchen.ts:296-580`, `shell-design.ts:574-578` (slide reserve) |
| **W2c** Presets inherit the absorb (G-Q4) | **Ruled 2026-12-05 (coordinator, W2b review R1.6): absorb into a refill tile the preset plans itself, at `tile + r`; never widen the owner's saved column** (ADR 0167 dated note). (1) In the preset refill (`src/preset/free-end-refill.ts`: `tilesOfFreeEnd`, `withTheFreeEndsTiled`, `afterTheTilesAreFilled`; reached from `adaptPresetToRoom`, `adapt-preset.ts:88` [src]), a remainder `0 < r < F` is absorbed by the run-end body **only if that body is itself extendable**. No body moves (ADR 0167 Amendment B item 2). Otherwise it stays recorded empty space, as today. `withTheFreeEndsFilled` is called only from `generate-kitchen.ts`, so W2b does not reach presets by itself. | `src/preset/free-end-refill.ts`, `generation/run-end-absorb.ts` (shared predicate only) | W2b | **Full** | ADR 0109 Amendment E; ADR 0167 Amendment B item 2 and Amendment C; `free-end-refill.ts` header (lines 1-12); `adapt-preset.ts` |
| **W3a** Store | (1) `moveSelected(side)` and `extendSelected(side)`, taking **domain** sides: call the command, apply in one `set()`, schedule the save. (2) `applyCommandResult` handles `columns_moved` (selection kept on the same id, columns map replaced). (3) `positionPreview(action \| null)`: the would-be frames, by running the command and discarding; never saved and never applied. (4) `use-panel-view.ts` computes `positionActionsFor` with the probe. No probe means nothing offered as available, as for widths. | `store/configurator-store.ts`, `store/apply-command-result.ts`, `panel/use-panel-view.ts` | W1, W2 | **Light** | ADR 0191 d4; ADR 0129 D8; WORKFLOW *Scope discipline*; `i18n/content.ts:290-322`; `store/configurator-store.ts:551-600` (the `setWidth` action as the pattern); `width-options.ts` header (probe rule); DEVELOPMENT-SPEC §10.1 |
| **W3b** Panel *Poziție* row | (1) `PositionSection` in `panel-model.ts`: two move buttons, screen-left and screen-right, mapped to domain sides through `crossesOnScreen` (the only mapping, ADR 0191 d4) (disabled with the engine's reason in the accessible label, mockup line 107) and the *Extinde* buttons (`+N mm`, or `+N din G` when the gap exceeds N, line 68); absent when none. (2) Render it above *Înlocuiește* (line 85); both shells. (3) ←/→ while focus is inside the row. Never while focus is in a text field, a listbox, the RAL picker or a dialog. (4) Confirmation line in the existing `role="status"` notice. (5) RO copy verbatim, RU drafted; targets ≥ 44 px on the phone token (§10.1). | `panel/panel-model.ts`, `panel/editor-panel.tsx`, `panel/editor-panel.module.css`, `messages/ro.json`, `messages/ru.json` (copy data; see the note under this table) | W3a | **Light** + visual | Mockup lines 31, 43, 56, 68, 85, 101, 107, 117, 120–121; DEVELOPMENT-SPEC §9, §10.1, §13.1 *Disable, don't warn*; ADR 0032; ADR 0049; ADR 0095; ADR 0188; `best-practices/engineering-conventions.md` (rule 5, copy by key); `panel-model.ts:845-980` (the width section as the pattern) |
| **W4** Desktop handles and preview | (1) `preview-outline.ts`: a dotted box for a predicted frame (§3.1 frame, never a mesh bbox), with `raycast` disabled, like void edges (§6.1). (2) `selection-handles.tsx`: DOM handles anchored as in §7, shown on the desktop shell only, ≥ 44 px at any zoom (line 56). (3) Mount the preview from `positionPreview` in `kitchen-stage.tsx`; after an applied action, both shells show the new outline briefly (one behaviour for both, per Q4's recommendation). (4) A pointer down on a handle never starts an orbit, and a drag elsewhere still orbits. | `three-adapter/src/preview-outline.ts` (new), `three-adapter/src/index.ts`, `scene/kitchen-stage.tsx`, `scene/selection-handles.tsx` (new), `scene/selection-handles.module.css` (new) | W3a | **Light** + visual | §7 of this plan (anchors); DEVELOPMENT-SPEC §3.1, §6.1, §6.4; `best-practices/product-invariants.md`; `docs/skills/lemnaria-3d-reference/SKILL.md`; `scene/kitchen-stage.tsx:420-520`; `three-adapter/src/selection-outline.ts`; `void-mesh.ts`; `best-practices/browser-and-visual-qa.md` |
| **W5** Phone sheet, M1 and M3 | (1) On selection the sheet opens collapsed (about 270 px, line 107): the *Poziție* row, then the section buttons. (2) A section button opens the sheet at that section and marks itself (line 117); the actions and buttons stay put; *Elimină* and *Gata* stay pinned. (3) No swipe gesture is added (line 107). (4) Same components on desktop, where the buttons are hidden by the shell's CSS (§10.1). | `panel/editor-panel.tsx`, `panel/editor-panel.module.css`, `panel/panel-model.ts` (section index), `panel/use-sheet-section.ts` (new) | W3b | **Light** + visual | Mockup lines 104–117 (M1–M3); DEVELOPMENT-SPEC §9, §10, §10.1; milestones README *Mobile gate*; ADR 0104 (mockups are the chrome spec); e2e `editor-panel.e2e.spec.ts` |
| **W6** Docs close | (1) DEVELOPMENT-SPEC: §8 messages `move` and `extend`; §9 *Poziție*; §11 rows 28 onward from §9 of this plan. The §13.1 supersession note and ADR 0003's dated notes were already written on 2026-12-04, at acceptance. (2) Check that those notes still match what shipped. (3) Backlog 4's last paragraph gets a dated note; backlog 321 closes. (4) STATUS; archive. (5) The test audit (ADR 0152). | docs only | all | Scribe; audit by `configurator-test-auditor` | WORKFLOW step 7; `best-practices/documentation.md`; `docs/skills/lemnaria-test-audit/SKILL.md` |

**W1b before W2, file by file.** `plan-width-funding.ts` and `set-width.ts` belong to W1b until it merges. W2's
`fundFrom` restriction is written on top of W1b's guard, never beside it. A `fundFrom` side is one attempt through
the same `applyColumnResize`, so the collision test reaches it without a second copy. W1b's `framesOverlap` move also
touches W1's `move-hood-overlap.ts`, which no later wave owns.

**W3b's file count.** Three production modules plus two message catalogues. The catalogues are data and are reviewed
as copy. This exceeds the five-file proxy only if they are counted, so it is said in the dispatch, as WORKFLOW requires.

**QA reading, per wave** (pasted verbatim into the QA dispatch):

- **W1 QA:** ADR 0191; §9 AC-M1 to AC-M13, AC-P1, AC-P2 of this plan; DEVELOPMENT-SPEC §3.2, §4, §11 rows 16 and 18;
  ADR 0166 criteria 1, 2, 4, 7; ADR 0089 table; `engineering-conventions.md` *Coverage an adversarial pass owes*,
  *Three guards that look thorough and cannot fail*; `move-column.ts`, `position-actions.ts` and their tests.
- **W1b QA:** ADR 0192; ADR 0122; §9 AC-C1 to AC-C9, AC-P3; §12 G-Q5; `engineering-conventions.md` *Coverage an
  adversarial pass owes*, *Three guards that look thorough and cannot fail*; `set-width.ts`, `validate-width-result.ts`,
  `plan-width-funding.ts`, `move-hood-overlap.ts` and their tests; `qa-w5c.enumeration.test.ts`; the harness README and
  the AC-C4 compare output. **Also owed:**
  - a witness for ADR 0192 alternative A: a non-colliding growth that band coverage would refuse, or a report that
    none can be built on reachable states;
  - the shrink anti-invariant: whether any accepted shrink at the base creates a frame pair. It is counted and
    reported, not fixed;
  - the count of refusals where a second abutting candidate on the refused side would not have collided (ADR 0192 d4).
- **W2 QA:** ADR 0191 d5 and d6; ADR 0192 d6; AC-E1 to AC-E7, AC-C4, AC-P3; ADR 0031; ADR 0035 d3 and d6; ADR 0122; `set-width.ts`,
  `plan-width-funding.ts`, `position-actions.ts`; the existing `set-width*.test.ts` and `width-steps` tests (all
  unchanged and green).
- **W2b QA:** AC-G1 to AC-G7 and AC-G9 to AC-G11; ADR 0167 D1 to D9 and Amendment C; ADR 0110 E6, O10; `free-end-fill.ts`,
  `run-end-absorb.ts`, `generate-kitchen.ts`; the W0 census script re-run on the post-W2b tree.
- **W2c QA:** AC-G8; `free-end-refill.ts`, `adapt-preset.ts`; ADR 0109 Amendment E.
- **W3a and W3b QA:** AC-U1 to AC-U8; mockup lines named in W3b; `crossesOnScreen`; `configurator-store.ts`,
  `apply-command-result.ts`, `panel-model.ts`, `editor-panel.tsx`; `browser-and-visual-qa.md`.
- **W4 QA:** AC-S1 to AC-S6; §7 of this plan; DEVELOPMENT-SPEC §6.1; `kitchen-stage.tsx`, `selection-handles.tsx`,
  `preview-outline.ts`.
- **W5 QA:** AC-U9, AC-U10; mockup lines 104–117; milestones README *Mobile gate*.

**Reviewer reading:**

- **W1 and W2, logic reviewer:** ADR 0191; ADR 0031; ADR 0035 d6; ADR 0122; ADR 0166 d1, d6; DEVELOPMENT-SPEC §3.2,
  §13.1, §13.2; the diff and its tests.
- **W1b, logic reviewer:** ADR 0192; ADR 0122 (all); ADR 0031 rule 2 and the detail at line 145; ADR 0191 d5 and its
  dated correction; §9 AC-C1 to AC-C9 and AC-M15; the diff and its tests; the AC-C4 partition table as measured.
- **W1b, clean-code reviewer:** `engineering-conventions.md`; the diff; `validate-width-result.ts` and
  `move-hood-overlap.ts` as the house pattern (one predicate, shared).
- **W2b, logic reviewer:** ADR 0167 with Amendment C; ADR 0110 E6, O10, D4; ADR 0166 d4; the diff and the census
  before and after.
- **W2b, clean-code reviewer:** `engineering-conventions.md`; the diff; `free-end-fill.ts` as the house pattern.
- **W1 and W2, clean-code reviewer:** `engineering-conventions.md`; the diff; `apply-column-moves.ts` and
  `set-width.ts` as the house pattern.
- **W3a, W3b, W4, W5, combined reviewer:** this plan §5, §7, §9 (AC-U, AC-S); DEVELOPMENT-SPEC §9, §10.1;
  `engineering-conventions.md`; the diff.
- **W3b, W4, W5, visual reviewer:** the frames B2, M1, M3; `browser-and-visual-qa.md`; the captures listed under §10.

## 7. Scene anchors, scaling and structural dependencies (W4)

Per `best-practices/product-invariants.md`. Metres in the scene, integer millimetres in the document.

- **Handles ‹ and ›.**
  - **Anchor:** the selected body's **frame** (§3.1: carcass width, never the mesh bbox), at its left and right edges
    along the wall, at `y0 + h/2`, on the frame's front plane (wall plane + `d`). Wall-local, then the wall's
    transform (`room-transforms.ts`), then the corner direction's reflection (ADR 0129 D4).
  - **Binding:** each handle is bound to the **domain side of the edge it stands on**. The handle at the higher-along
    edge requests the `higher` move, whatever glyph the projection puts it under. Its glyph (‹ or ›) is chosen by which
    side of the body it lands on in screen space. The handles therefore need **no** side mapping. `crossesOnScreen`
    stays the only mapping, used by the panel row alone (ADR 0191 d4).
  - **Scaling:** none. They are DOM elements with a fixed ≥ 44 px target, never scaled with distance (line 56).
  - **Depends on:** the selection, the move verdicts and the camera. They hide when the frame's anchor is off canvas.
- **The *+N* button.**
  - **Anchor:** the gap column's along-wall centre, at the selected body's band mid-height, on the gap's front plane.
  - **Depends on:** an *Extinde* offer existing on that side.
- **Preview outline.**
  - **Anchor:** each predicted frame's box (`alongMm`, `y0`, `w`, `h`, `d`) from the discarded command result. It is
    not derived from the current mesh, so it cannot inherit a handle's or a proud front's inflation (§3.1 WHY).
  - **Scaling:** box dimensions = the frame's.
  - **Depends on:** every placement the command changes. For *Extinde*: every member of the column, the hood
    re-centred. For a move: both columns.
  - Never raycast (§6.1 WHY: void outlines once stole clicks).

## 8. Risks: what this can break

| # | Risk | Where it bites | Guard |
| --- | --- | --- | --- |
| R1 | **The column model.** The as-drawn per-level move needs per-band extents. | Voids over bodies, unrecorded floor (ADR 0122) | Q2 ruled whole-column; AC-M7, AC-M8 |
| R2 | **Overlapping columns** (backlog 4's 800 base under two 400 uppers; U corner F2; wall-only columns) | A swap that moves one column under another's band | `MOVE_COLUMNS_NOT_ALIGNED`; the W0 census says how often the feature is disabled, which is the owner's evidence for Q2 |
| R3 | **Walls B and C at depth 700**: base and wall chains differ by 30 mm (ADR 0089) | Re-centring members would square away an intended offset | Translate by a delta, never re-centre (ADR 0191 d2); AC-M2 swept over depths 600 and 700 |
| R4 | **Left and right**: +along reads left on wall B of a left-hand L and right on wall A; a right-hand L reverses both | A button that moves the other way | One mapping, `crossesOnScreen`; AC-U3 as a property; e2e on walls A and B, left- and right-hand |
| R5 | **Merge after a move** (ADR 0166) | The opposite move is not an inverse; a "move back" jumps further | AC-M9; Q5 |
| R6 | **Price** | A move that rebuilds migrates a seeded 820 frame to 860 (ADR 0031 note) | Translate only; AC-M4 compares every price line |
| R7 | **Persistence round trip**: keys of `columnExtents` and `emptyColumns` move; `validate-design.ts`'s overlap sweep (ADR 0053) | A moved design refused at save, or reloaded with different voids | AC-P1, AC-P2 at both seams |
| R8 | **Generation** | In W1 and W2: an optional `setWidth` input changing a default. In W1b: a new refusal inside `setWidth`, which generation's pending resizes call. In W2b: changing rooms the absorb should not touch | W1, W1b and W2: AC-P3 against W0b's digest. W2b: AC-G5 against the digest at W2's merge commit |
| R9 | **Picking and orbit** (§6.1, the worst bug) | Handles or outlines stealing clicks or drags | DOM handles, outline `raycast` disabled; AC-S3, AC-S4 |
| R10 | **Mobile parity** | Desktop-only rules creeping in | AC-U1: one query, no viewport input |
| R11 | **Run-end panel (ADR 0045), overflow marks (ADR 0065), dependent re-plans (ADR 0103), sink accessories** | A derived fact that does not follow the move | AC-M12; an e2e moves the run's last column |
| R12 | **The ADR 0122 asymmetry is inherited by *Extinde*** | Widening a wall cabinet into a cleared opening leaves floor unrecorded | Kept as ruled (ADR 0122 d2); AC-E6 asserts it is unchanged, not "fixed" |
| R13 | **Editability** (paused, locked, read-only, share view) | Moves while writes are refused | AC-U7 |
| R14 | **Off-grid generated widths** (W2b, as ADR 0167 D3's fills already are) | `setWidth` accepts only the column's buildable sizes. A body at 730 may get a stepper refused both ways, and *Extinde* may have no grid target [inf: falsified if `resolveBuildableSizes` includes the body's own width plus its ±50] | G-Q1; W2b's QA measures how many generated bodies end with neither step available |
| R15 | **Planned tiles merging** (ADR 0167 D6) | A widened tile meeting a neighbouring tile at exactly the merge limit | AC-G4; reuse M-1's planned-boundary list |
| R16 | **End group moved by `r`** (D5) | The fridge or tower stands `r` further out (E8, E12.1 departures, as D5 already records) | AC-G3; recorded, not smoothed |
| R17 | **Test churn** | Existing generation tests that pin bare ends or widths | ADR 0168: tests are updated with their reason, never deleted |
| R18 | **Growing into a wall-row-only empty column** (§13) | *Extinde* and today's stepper widen a large U's wall-A base into its neighbour: **measured by G-Q5**, 197 624 growths (§12) | W1b's guard in `setWidth` (ADR 0192); AC-C1 to AC-C9. *Extinde* inherits it through AC-E1 (offered iff accepted) |
| R19 | **The W1b guard over-reaching** | A growth that collides with nothing refused or changed, which would withdraw ADR 0122's capability or any other | Post-rebuild difference, growths only, `recordsTheStripAShrinkHandsOver` byte-identical (ADR 0192 d1 to d3); AC-C3; AC-C4's "non-colliding, now refused" partition must be 0, else the wave stops for an owner ruling |
| R20 | **The narrower candidate on the same edge** | The guard refuses the widest abutting column (`byFundingCapacity`) when a narrower one on the same edge would not collide | Not re-selected in W1b (ADR 0192 d4: a product question). W1b's QA counts it, and the count is the trigger |

## 9. Acceptance criteria

Each is falsifiable. "Generated rooms" means the W0 grid, fixed seeds, `fast-check` where the criterion says
*property*.

### Move (domain, W1)

- **AC-M1 (only the two columns change).** *Property, over generated rooms × every placement × both sides:* for an
  accepted move between columns X and Y:
  - every placement not in X or Y is deep-equal before and after;
  - in X and Y, only `alongMm` differs. Id, `buildId`, `widthMm`, `heightMm`, `y0Mm`, finish and handle are equal.

  *Must not:* any rebuilt body, any re-centred member.
- **AC-M2 (translation).** Every member of the lower-along column moves by **+W(higher)**, and every member of the
  higher-along column by **−W(lower)**.
  - **W** is a column's extent width read from its members' stored millimetres (`resolveColumnExtent`,
    `resolve-column-width.ts:28` [src]), or `emptyColumnExtent` for a member-less column
    (`plan-width-funding.ts:244` [src]).
  - **Never `Column.w`**: it is the MIN over members and goes stale after a delete (`plan-width-funding.ts:164-167`
    [src]).
  - Members' relative offsets within a column are preserved. This holds on walls A, B and C at
  depths 600 and 700 (R3) and holds for a hood (it travels with its column; ADR 0035 d6).
- **AC-M3 (conservation).** The union of X and Y's extents, per wall, is identical before and after. Each frozen
  column keeps `regions`, `top`, `d` and `ry` (ADR 0011 Gap D).
- **AC-M4 (price).** Every price line, not only the total, is equal before and after an accepted move.
- **AC-M5 (corner).**
  - A body whose column holds a structural member: both directions refused, and the panel says why (§11 row 16).
  - A move toward a corner column: refused with `MOVE_TOWARD_CORNER` (*"Dulapul de colț nu se mută"*, line 101).
  - *Must not:* any accepted move that changes a corner placement in any field.
  **Dated pointer, 2026-12-08 (M17, [ADR 0196](../../decisions/0196-a-move-toward-a-corner-jumps-over-it-and-swaps-the-column-with-the-same-width-column-past-the-corner.md), owner-accepted):** the second bullet is superseded. A move toward a corner jumps it to the same-width column past it; `MOVE_TOWARD_CORNER` now means only that no partner exists. The first and third bullets stand.
- **AC-M6 (wall end).** No abutting column on that side, the wall's end, or a neighbour on another wall: refused with
  `MOVE_NO_NEIGHBOUR`. Never a move across a corner.
  **Dated pointer, 2026-12-08 (M17, [ADR 0196](../../decisions/0196-a-move-toward-a-corner-jumps-over-it-and-swaps-the-column-with-the-same-width-column-past-the-corner.md), owner-accepted):** *"or a neighbour on another wall"* and *"Never a move across a corner"* are superseded on a corner side. A wall end with no corner still refuses `MOVE_NO_NEIGHBOUR`.
- **AC-M7 (alignment).** If any third column on the wall overlaps the union of X and Y, the move is refused with
  `MOVE_COLUMNS_NOT_ALIGNED` and the design is unchanged. Witnesses:
  - backlog 4's 800-under-400+400 case (built in a fixture);
  - the U corner's upper row (ADR 0166 d6);
  - a wall-only column over the corner leg (§11 row 18).
  - **Widened, W1 review R2.1 (2026-12-04):** the code is also returned when a move would file one column's
    members under two keys (members offset by a few millimetres, so their derived keys round apart after the
    shift; `move-column.ts`), and when it would leave an opening over a body. A column's key is derived per body
    from its own centre and is never stored, and splitting the column into two frozen entries would leave each
    entry's free bands over the other key's body (ADR 0191 decision 3). Both arise only for offset members, which
    the W0 census found nowhere on the grid (§11), so AC-M14's allow-list holds for every state with flush
    members, which is every state generation and `setWidth` produce.
- **AC-M8 (no opening over a body).** *Property:* after every accepted move, no derived void intersects any
  placement's frame, and `opensAnOpeningOverABody` is false.
- **AC-M9 (merge and inverse).**
  - After every accepted move, the column map equals `mergeAdjacentEmptyColumns` of itself (maximal and idempotent,
    ADR 0166 criteria 1 and 2).
  - *Property:* where no merge fired, moving the same body back restores the design deep-equal except `updatedAt`.
  - Where a merge fired, the test pins that the move back is **not** an inverse (it documents R5 and must not be
    "fixed").
- **AC-M10 (gap neighbour).** Swapping with an empty column of any width, including a merged one over 800 mm (ADR
  0166), is accepted. The empty column's extent moves and keeps its frozen facts. The space stays selectable as a void
  with the same width.
- **AC-M11 (whole millimetres).** Every written `alongMm` and frozen centre is an integer. A crafted document with an
  odd-mm extent is refused with `NON_INTEGER_MILLIMETRES` and never rounded.
- **AC-M12 (derived facts follow).** After moving a run's last column inward:
  - the run-end panel stands at the new run end (ADR 0045);
  - `hasFullHeightUnder` and `hasDeepWallBodyUnder` are re-answered (store header) and equal to a fresh derivation;
  - overflow marks (ADR 0065) equal a fresh derivation.
- **AC-M13 (offered if and only if accepted).** *Property:* `positionActionsFor`'s verdict for each side equals
  `moveColumn`'s result for the same input, over the property domain below × every placement × both sides.
- **AC-M14 (ordinary moves are accepted).** Every placement-direction that the W0 census classes as *occupied and
  aligned* or *empty column* (§11, item 1) is **accepted**, over the whole grid.
  - The only refusals allowed there are `MOVE_HOOD_OVERLAPS` (AC-M15) and `NON_INTEGER_MILLIMETRES` (AC-M11). They
    are counted by code and reported, and any other refusal fails the criterion.
  - **Evidence split (W1 review R1.6, 2026-12-04):** W1's tests check this over 24 fixed sample worlds and 40 random
    rooms, judged by an independent document-based oracle. The whole-grid check runs on the committed census harness
    once W0b lands, and is part of W2's verification.
  - **Witnesses** (hand-built, named):
    - **Equal widths:** 600 ↔ 600 base columns. Accepted. The two frozen columns exchange keys: the set of keys on
      the wall is unchanged, and each column's members now sit under the other's former key.
    - **Unequal widths:** a 450 dishwasher column ↔ a 600 base column. Accepted. The keys change, the union is
      conserved, and both columns keep their frozen facts.
  - *Must not:* a command that refuses every occupied-with-occupied swap. It fails this criterion and nothing else in
    W1 may mask that.
- **AC-M15 (no frame overlap; the hood).** *Property:* no accepted move **creates** an overlap of two placement frames
  along the wall in a shared band, the hood included, and no accepted move's result carries a
  `validateDesignForCatalog` issue its start did not (a start that already fails keeps its own issues; W1 QA, 2026-12-04).
  - A hood may overhang its run (`resolve-column-width.ts:25-26` [src]). A move is **refused with `MOVE_HOOD_OVERLAPS`**,
    with the design unchanged, when its result would leave a hood's frame (coordinator decisions, 2026-12-04, ADR 0191
    d3):
    - overlapping a neighbour's frame that it did not already overlap;
    - over an empty column it did not already stand over, because the store's `clipEmptyColumnsToFreeGround` would drop
      that space and break AC-M10 (W1 follow-up, 2026-12-04);
    - before the wall's start or past its end (`PLACEMENT_BEFORE_WALL_START` / `PLACEMENT_PAST_WALL_END`; W1 QA
      defect 1, 2026-12-04).
  - **An overlap that already existed is not this command's doing and does not refuse the move** (coordinator ruling on
    W1 QA defect 2, 2026-12-04): refusing would not remove it, and the customer may be moving the cabinet to cure it.
  - A hood overhanging an occupied column with no wall-row member (nothing to clash with) is accepted.
  - **Witnesses:**
    - an 800 mm hood over a column whose bodies were brought to 600, which is reachable by delete and insert, since the
      hood floor lives only in `setWidth` (ADR 0035 d6, correction of 2026-08-30). Moved beside a wall cabinet: refused.
      Moved beside an empty column: refused. Moved between bare bases: accepted;
    - a hood column at either wall end, moved so the hood would cross the wall's end: refused;
    - a start that already overlaps by 100 mm, moved: accepted, the overlap neither created nor cured.

**The property domain for AC-M1, M2, M8, M9, M13, M15** (P1.2). Generated rooms never contain overlap, offset members
or a gap on both sides (§11 items 1–3), so they alone cannot falsify these properties. Each property is swept over:

- the generated grid, plus **random editor command sequences** from those rooms (`fast-check`: delete, insert, setWidth,
  move, in any order, fixed seeds), each step applied only if the command accepts it;
- a hand-built **offset-member fixture**: a column whose base and wall members' `alongMm` differ by a few mm (W1 uses
  4 mm), crafted as a document `validateDesign` accepts. This is the only state in which the "re-centre" sabotage (§10)
  can turn AC-M2 red. **Correction, W1 review R1.5 (2026-12-04):** the 30 mm offset first planned cannot be one column:
  column keys round to 10 mm buckets (`module-grid.ts:51`), so members 30 mm apart derive two keys and the move is
  refused as not aligned.

### Width growth never collides (W1b)

Two definitions, used in every criterion below:

- A **growth** is a `setWidth` to a width above the column's current extent.
- A result **collides** when it holds a pair of same-wall placement frames that overlap along the wall **and** in
  height, and that pair did not overlap in the start.
  - The predicate is the command's own: `centredSpansOverlap`, a positive gap above `OVERLAP_EPSILON_M`, so abutting
    is not overlapping.
  - The harness restates it as `overlappingFramePairs` (`width-growth.mjs`).
  - Frames are §3.1 frames (ADR 0192 d1).

- **AC-C1 (the G-Q5 witness, named).** The room is a U with `widthMm` 2700, `depthMm` 1600, `wallCMm` 5700, height
  2600 and cabinet depth 600, generated with the fake probe [relayed]. On it, `setWidth` of `n1` (`base-sink`, wall A,
  along 900 to 1500) to 650:
  - is **refused**, and the design is unchanged;
  - the left side, the wall-row-only strip `A|0.85` (`regions` [1.5, 2.6]), answers `absent`;
  - the code is `NO_EMPTY_SPACE` [inf: this holds if the right side answers `absent`. The test pins the measured code
    and both sides' reasons, as measured];
  - the room is built through `generateKitchen`, and the test asserts that the ids it relies on exist. It never skips.

  *Must not:* `n1` at 850 to 1500; any result in which `n1` and `p25` overlap; a result with a refusal-severity
  `validateDesignForCatalog` issue.
- **AC-C2 (redirect and pre-existing overlap; hand-built).**
  - **Redirect.** A base column has a wall-row-only member-less strip standing over another column's base on its
    `right` (+along, tried first), and a full-height empty column on its `left`. A +50 growth is **accepted, funded from
    the left**: the effect's `emptyColumnKey` is the left column's, and no pair is added.
  - **The mirror arrangement**, with the strip on the left and the gap on the right, is accepted on the right and is
    deep-equal to the same command at W1b's base commit.
  - **A start that already overlaps** (two frames elsewhere on the wall, crafted so `validateDesign` accepts the
    document) does not refuse a clean growth.
  - **A growth that deepens a pair that already overlapped, and adds no other pair,** is accepted (ADR 0192 d5, the AC-M15
    ruling).
- **AC-C3 (ADR 0122's growths stay accepted).**
  - `qa-w5c.enumeration.test.ts`'s `CLEARABLE` rows `A|0.30` and `A|1.30` are unchanged and green: `p10@350…800` and
    `p16@350…800` into the cleared sink column (0122's measured 20), and into the cleared wall-row-only `A|0.30` over
    the corner base `p25`.
  - The whole package suite is green. In `git diff <W1b base> -- packages/configurator-domain/tests`:
    - no existing test title or assertion is edited or deleted;
    - no test file is deleted;
    - import lines may change.

    0122's "9 assertions across 6 files" are not named in any record (ADR 0192), so this superset stands in for the
    list.
  - An existing test that turns red is a **finding**. Either it asserts a colliding growth, or the guard over-reaches.
    It is reported, the coordinator classifies it, and it is never edited inside the wave.
  - `recordsTheStripAShrinkHandsOver` is byte-identical: its body, its `deltaMm >= 0` early return and its comment.
  - **Classified, 2026-12-04 (coordinator):** the implementer reported two red existing tests, the *known defect* pair
    in `merge-empty-columns.editor-sequences.property.test.ts` (an offered 300 mm chip grows a base beside the U's right
    corner into the corner base). With the guard bypassed both turn green again, so the growth they pin is a colliding
    one: **they assert this defect, not an over-reach**. Their own comment asked to flip them once the overlap is gone.
    The coordinator, not the implementer, rewrote the pair as one test that the chip is now refused, and deleted the two
    helpers only the `it.fails` used.
- **AC-C4 (the discriminating measure: sets, not counts).**
  - The coordinator runs W1b item 5's per-attempt sweep over the whole census grid twice: at W1b's base commit and
    after the fix. Each row records room, depth, target, width, verdict, refusal code and side reasons, funding column
    key, pairs added, and fatal validator issues added.
  - **Two widths per target:**
    - +50, which is G-Q5's sweep;
    - the *Extinde* target width `extinde.mjs` already computes. W2's offers rest on this guard (AC-E1), and a larger
      growth can collide where +50 does not.

    If the coordinator runs +50 only, that limit is written into §12 at the close. "Cannot refuse a non-colliding
    growth" is then unmeasured at *Extinde*'s widths, and W2's QA owes that measurement.
  - The compare puts **every** attempt in exactly one partition:

    | Partition | Required |
    | --- | --- |
    | Unchanged: same verdict, and the same result design or the same refusal detail | everything not below |
    | Colliding, now refused | counted, reported |
    | Colliding, now redirected: accepted, other funding column, no pair added | counted, reported |
    | Colliding, still accepted | **0** |
    | Not colliding and accepted, now refused or with a different result | **0**. One instance **stops the wave for an owner ruling** (ADR 0192 d7) |
    | Refused, now accepted | **0** |
    | Refused, now refused with a different detail | **0**, by construction: the guard is the last check and is reached only by an attempt that would otherwise succeed (W1b item 2). Any instance is a defect in the wave |

  - *Now refused* plus *now redirected* equals the base run's colliding count. The G-Q5 figure relayed is 197 624 over
    both depths, 98 812 per depth (§12). The base run re-measures it rather than trusting the figure.
  - **After the fix, G-Q5's count is 0** on every shape and both depths.
- **AC-C5 (property beyond the grid).** *Property* (`fast-check`, fixed seeds) over §9's property domain: the generated
  rooms, plus random editor command sequences of delete, insert, setWidth and move. **No accepted growth, of any width,
  collides.**
  - The grid alone holds no cleared columns, so this property is what reaches the states 0122 lives in.
  - QA also runs the same property **for shrinks** at the base and after. It counts them and reports them. W1b does not
    change shrinks (ADR 0192 d3).
- **AC-C6 (the save seam).** For every accepted growth in the AC-C4 sweep after the fix, the count of refusal-severity
  `validateDesignForCatalog` issues in the result that are absent from the start is recorded in §12.
  - Expected 0 [inf: the witness's three issues all follow from the overlap].
  - A non-zero count is a separate finding: extents that refuse without a frame pair. It is classified before W1b
    closes, and the guard is not widened to cure it without a recorded decision.
- **AC-C7 (*Extinde* census after W1b).** The census's *Extinde* item (§11 item 3) is re-run after the fix:
  - offers from a base-band body into a gap whose `regions` are 1500 to 2600: **0**;
  - every *Extinde* offer that changes between the base and after falls in a colliding partition of AC-C4's target-width sweep; any other change stops the wave, as AC-C4's stop row does;
  - the new totals by shape and body are recorded in §11 as a dated addition.
- **AC-C8 (generation untouched).** AC-P3 holds at W1b's commit: `run-all.sh compare` against W0b's
  `baseline-digest.json` exits 0.
- **AC-C9 (sabotage, R6).** Each of these must turn the named criterion red:
  - delete the guard → AC-C1 red, and AC-C4's *colliding, still accepted* is non-zero;
  - make a colliding side end the scan instead of falling through → AC-C2's redirect red;
  - judge the world rather than the difference (refuse on any overlapping pair) → AC-C2's pre-existing-overlap
    witness red;
  - replace the guard with ADR 0122's mirror (on a growth, the growing column's `regions` must cover the funding
    column's) → AC-C3 red;
  - replace it with band coverage (ADR 0192 alternative A) → QA's alternative-A witness red, if one was built (W1b QA
    reading).

### Extend (domain, W2)

- **AC-E1 (when offered).** An offer exists on a side if and only if all of these hold:
  - a member-less column abuts that side, as `setWidth`'s own scan finds it (`findAdjacentEmptyColumn`);
  - the column's width is stepped (ADR 0035 d3) and resizable (`notResizable` absent);
  - `setWidth(target, fundFrom: side)` is accepted.

  **The query applies no band test of its own: it offers exactly when the command accepts** (ADR 0191 d5).

  **Amended 2026-12-04 (W1b, ADR 0192 d6).** The earlier correction the same day put `coversBand` here, in the query,
  so that `setWidth` would stay untouched.
  - G-Q5 then showed that the defect lies in the command itself (§12, §13).
  - W1b refuses a colliding growth inside `setWidth`, so the query inherits that by running it.
  - A coverage test kept here would withhold offers the command accepts, for growths that collide with nothing. Frozen
    `regions` are member bands, not free space (ADR 0192 alternative A). That would break the "if and only if".
  - The earlier text is superseded, not deleted from history: `git log -p` on this file holds it.

  *Must not:*
  - an offer on the dishwasher, the bottle cargo, the oven tower, the fridge housing, the freestanding fridge, or a
    corner piece (Q9). Each is a named witness;
  - an offer into a base-only void under standing uppers (§11 row 27). Those columns are occupied, so the scan never
    finds them;
  - an offer from a body whose band meets a standing base, into a wall-row-only member-less column over that base
    (§13). `setWidth` refuses it since W1b (AC-C1);
  - an offer whose application leaves two placement frames overlapping along the wall in a shared band that did not
    overlap before;
  - an offer decided by `fixedWidth` or a kind list.

  *Must, a positive witness (ADR 0122's family).* On `KITCHEN_L_DESIGN` with `A|0.30` cleared, `p10` is offered
  *Extinde* into it. That is a wall-row-only column over the corner base `p25`, and `p10`'s bands do not meet `p25`'s,
  so nothing collides. The target is the widest width `setWidth(fundFrom: "left")` accepts (the domain's −along side) [inf: 800, from the
  enumeration test's `p10@800`; W2's test pins it].
- **AC-E2 (target).** `target = min(ceiling, current + gap)`, then the widest accepted width ≤ that. *Boundaries:*
  - gap 200 at 600 → 800, gap removed (ADR 0031 rule 6);
  - gap 300 at 600 → 800, remainder 100 (*"+200 din 300"*, line 68; ADR 0043);
  - gap 130 at 600 → **700**, remainder 30. `setWidth` refuses any width outside the column's buildable sizes
    (`refuseIllegalWidth`, `resolve-column-width.ts:54-60`, gating on `intersectColumnWidths`, which is built from
    `resolveBuildableSizes`) [src]. That the sizes are the 50 mm ladder points is [inf]: falsified if
    `resolveBuildableSizes` returns 730 for a ladder row. W2 pins the real value. The owner ruled this grid behaviour (Q8,
    *"Largest step that fits"*), so no exact fill is built;
  - **from an absorbed off-grid width** (R14, W2b): a 730 mm body beside a 100 mm gap → 800 ("+70"). Beside a 40 mm gap
    → **750 (+20)**, the widest ladder width in (730, 770] (corrected 2026-12-04 by W2's pinned test; the earlier "no
    offer" missed 750). Beside 10 mm → no offer: the no-offer boundary is a gap under 20 mm. Pinned against the real gate
    in `position-actions.extend.test.ts`
  - gap 0 → no offer;
  - current = ceiling → no offer;
  - a gap smaller than the first accepted step (e.g. 30 mm at 600) → no offer. Never a fractional centre.
- **AC-E3 (one code path).** The applied design equals `setWidth({widthMm: target, fundFrom: side})` deep-equal. No
  second mutation exists.
- **AC-E4 (column scope).** Every width member of the column takes the target width, and a hood keeps its width and
  re-centres (ADR 0035 d6). The preview shows each of them.
  - **Ruled 2026-12-04 (coordinator, W2 QA):** a selected **hood** is offered no *Extinde*. ADR 0035 d6 (amended
    2026-08-28) takes the hood out of its column's width membership, and `setWidth` gives a selected hood a full column
    resize, so an offer from the hood would widen it (QA measured 600 → 800). Selected from the base under it, the same
    column extends and the hood keeps its width and re-centres.
- **AC-E5 (side).** With gaps on both sides, each offer spends its own gap and never the other.
  - *Must not:* with `fundFrom` absent, any change in behaviour. All existing `setWidth`, width-chip and stepper tests
    stay green with no edit, and the right-then-left order holds.
- **AC-E6 (ADR 0122 unchanged).** The growth case ADR 0122 ruled stays accepted, and `plan-width-funding.ts`'s guard
  stays asymmetric. Since W1b, a growth is also judged for collision, per side, on its rebuilt result (ADR 0192). That
  is a different test, and it does not make the band guard symmetric. `recordsTheStripAShrinkHandsOver` stays
  shrink-only and byte-identical (AC-C3).
- **AC-E8 (what extends, positive witnesses; Q9).** With an empty column abutting:
  - a **sink base** at 600 is offered *Extinde* and extends;
  - a **pantry column** at 600 is offered *Extinde* and extends.

  Both are hand-built, since the census found the pantry never touching a gap (§11 item 3).
- **AC-E7 (price).** The price after *Extinde* equals the price `setWidth` to the same width gives (ADR 0175). No
  separate rule.

### Generation run-end absorb (W2b)

"The grid" is the W0 grid (L left and right, linear, U; depths 600 and 700). The baseline is the digest recomputed at
**W2's merge commit** with W0b's harness (AC-P3 hands over here).

- **AC-G1 (absorbed).** Over the grid, no wall-run end keeps a bare remainder `0 < r < F` where an extendable body
  with headroom ≥ `r` stands on that run between the free end and the nearest counted body (or the corner). The one
  that absorbs is the **nearest** such body to the free end. Every non-extendable body between it and the free end
  moves outward by exactly `r`, and no other body moves. Ends left bare are counted by cause and recorded; these are
  the corner follow-up's trigger data, and the counts are not asserted to be zero:
  - no extendable body on the run;
  - every candidate at its ceiling;
  - blocked by a counted body.
- **AC-G2 (widths).** The widened body is `original + r` exactly, in whole millimetres (G-Q1 ruled), at most 800 mm, and inside every column
  member's range. The wall and top bodies over it, where the existing rules place them, take the same width. A hood
  keeps its own width and re-centres (ADR 0035 d6). On a large U's wall A only the base widens (ADR 0167 D7).
- **AC-G3 (flush, and the reserve kept).** After the absorb, the run's last body ends exactly at the **run's** end.
  The 100 mm slide reserve on walls B and C is never spent (ADR 0167 D9).
- **AC-G4 (sound design).** Every generated design:
  - validates, with no frames overlapping along the wall in a shared band;
  - has no opening over a body;
  - reloads to identical records, voids and column map;
  - never throws `generateKitchen`'s planned-tile or resize guards (`generate-kitchen.ts:541-571`) where it did not
    before, and the count of refused rooms does not rise.
- **AC-G5 (only where it applies).** Rooms with `r = 0`, with `r ≥ F` (filled by D1), or where E6 or O10 already took
  the remainder are byte-identical to the baseline in placements, steps and commands.
- **AC-G6 (price).** Each delivered design's price lines equal the price rule applied to the delivered widths
  (ADR 0175: widths round up to 50 mm). Save, reload and re-price give the same lines. No new price rule exists.
- **AC-G7 (command path).** Generation still writes only through `insertBody` and `setWidth` (ADR 0110 alternative D,
  ADR 0166 d4). The absorbed width is a planned width; no command gains a generation-only input.
- **AC-G8 (presets, W2c).** G-Q4 ruled *"Yes, where simple"*. Through `adaptPresetToRoom` (`adapt-preset.ts:88`)
  and `free-end-refill.ts`, an adapted preset absorbs only where its run-end body is itself extendable. No end group moves (ADR 0167 Amendment B item 2), and the preset's other bodies are
  byte-identical.
- **AC-G9 (sabotage, R6).** Each of these must turn its criterion red:
  - delete the absorb → AC-G1 red;
  - absorb into a fixed-width body → the discriminator test red;
  - widen the base but not the wall cabinet above → AC-G2 red;
  - floor `r` to 50 mm → AC-G2 red;
  - widen a body further from the free end than the nearest extendable one → AC-G1 red;
  - move a counted body → AC-G1 red.

  Running the absorb **before E6 and O10** must turn AC-G5 red: rooms where E6 or O10 took the remainder must stay
  byte-identical. Absorb and fill never act on one wall together (`free-end-fill.ts:103` returns when `r < F`, and
  `:131` zeroes the remainder after a fill), so their order is not a falsifiable sabotage.
- **AC-G10 (no pending resize).** No absorbed body is the target of a free-end `setWidth` (a pending resize). Its width
  enters the plan, and `insertBody` builds it at its tile.
  - Why it matters: a refused pending resize throws (`generate-kitchen.ts:540-545`), and `setWidth` refuses off-grid
    widths (`resolve-column-width.ts:54-60`). An absorbed 730 routed through it would break generation.
- **AC-G11 (any room size).** *Property, over arbitrary whole-millimetre room sizes within the room bounds* (not only
  the 100 mm grid; odd spans included, which the shell trims by 1 mm, `shell-design.ts:12`, `:978-983` [src]):
  AC-G2, G3, G4 and G10 hold, and `generateKitchen` never throws where it did not at the baseline.

### Persistence and generation (W1 and W2)

- **AC-P1 (round trip).** After any accepted move or extend, serialise → `validateDesign` → load gives deep-equal
  records, voids and column map (ADR 0044, ADR 0053). The validator accepts every such document.
- **AC-P2 (no schema bump).** The design version is unchanged, and documents stored before M15 load byte-identical.
- **AC-P3 (generation, W1, W1b and W2 only).** Generated placements, steps and commands are byte-identical over the W0
  grid to **W0b's committed baseline digest** (ADR 0166 criterion 15 form). The digest is recomputed at **W2's merge
  commit**, and that commit's digest is the baseline **AC-G5** compares W2b against. From W2b on, AC-P3 no longer
  applies; AC-G5 does.

### UI (W3a, W3b, W5)

- **AC-U1 (one answer, two shells).**
  - `describePanel`'s position section is a function of the selection and `positionActionsFor` only; there is no
    viewport input.
  - The desktop handles and the panel row show the same enablement and reasons for the same state (one test compares
    them).
- **AC-U2 (disabled with reason).**
  - A refused move renders disabled (`aria-disabled`), with the engine's sentence in its accessible name (line 107).
  - *Extinde* with no offer is **absent**, not disabled (line 68), while *Lățime* keeps its ADR 0049 disabled state.
- **AC-U3 (direction).** **The e2e is the falsifier.** A store test that compares `crossesOnScreen` with itself
  cannot fail.
  - In the browser, after *Mută la stânga* the selected body's **projected screen x decreases**, measured from the
    scene's own projection at 1440×900. It is checked on:
    - wall A and wall B of a left-hand L;
    - wall A and wall B of a right-hand L;
    - wall C of a U.
  - *Mută la dreapta* is checked likewise.
  - A unit test may pin the store's call to `crossesOnScreen`, but it is not evidence for this criterion.
- **AC-U4 (selection).** After a move or an extend, the same placement id stays selected and the panel stays open.
- **AC-U5 (keyboard).**
  - ←/→ move only while focus is within the *Poziție* row.
  - *Must not:* a cabinet moves on ←/→ in a text input, the RAL picker, the locale menu, a dialog, or the width
    stepper.
  - Tab reaches the row (line 31).
- **AC-U6 (targets).** On 390×844 every *Poziție* control's hit box is ≥ 44 × 44 px. On desktop the canvas handles
  are ≥ 44 px at every camera preset.
- **AC-U7 (editability).** Paused, locked, read-only or share view: every move and extend control is disabled with the
  editability reason, as the width stepper is (`panel-model.ts:949`). The share view shows no canvas handles.
  *Ruled 2026-12-05 (coordinator, W3b QA): "paused" is not gated.* The stepper the criterion cites is not gated
  by a save pause (`store/editability.ts` `isReadOnly` reads write access only), and a paused write is held and sent
  later rather than refused, so the row follows the stepper. Gating both on a pause would be a separate product decision.
  *Ruled 2026-12-05 (coordinator, W4): the canvas handles are absent wherever the browser cannot write*, not only
  in the share view. The panel's *Poziție* row carries the disabled controls and their reason there, so the
  criterion's "disabled with the editability reason" is met once, in the panel.
- **AC-U8 (confirmation).** After an action, the existing `role="status"` notice reads the mockup's line. It has no
  *Anulează* (Q5).
- **AC-U9 (W5, sheet).**
  - On selection the sheet opens collapsed and the scene stays visible (line 107).
  - A section button opens that section with the button marked, and the action row and the buttons keep their
    positions (line 117).
  - *Elimină* and *Gata* stay pinned.
- **AC-U10 (W5, no gesture added).** A swipe on the sheet drags the sheet, and a swipe on the scene orbits. No swipe
  moves a cabinet (line 107).
  *Ruled 2026-12-05 (coordinator, W5).* The frames are M1 to M3 of `docs/design/mockups/Configurare actiuni dulap.dc.html`,
  not of the Mobile file. (a) The footer (price, *Elimină*, *Gata*) stays pinned in both the collapsed and the open
  state. (b) "Opens at that section" shows only the chosen section, as M3 draws it; the open height is fixed, so the
  *Poziție* row and the section buttons do not move when the section changes. (c) AC-U10 reads: *a swipe on the sheet
  is handled by the sheet; it never reaches the camera and never moves a cabinet.* No drag is added (ADR 0104 D-8).
  (d) A void selection opens expanded at its single section. (e) The *Finisaj* button reuses `panel.finishTitle`
  (*Finisaje*), so the owner's copy sign-off is owed on that departure from the frame. (f) Pressing the marked section
  button does nothing; the way back to collapsed is the next pick.
  *Ruled 2026-12-05 (coordinator, W5 round 2).* (g) Short viewports. Below 640 px of height (320 x 568, and a phone held
  sideways at 667 x 375 or 844 x 390, still under 900 px wide) the sticky *Poziție* block (about 199 px) plus the header
  (67 px) and the footer (136 px) would leave the open section about 39 px or less inside the 78 dvh sheet. At
  `max-height: 639px` the block is therefore not sticky: *Poziție* and the section buttons scroll with the open section
  inside the body, and the footer stays pinned. At 640 px and taller nothing changes. CSS only, no JS viewport read.

### Scene (W4)

- **AC-S1 (anchors).** Handles sit at the frame's edges at mid-height within 4 px of the projected anchor at 1440×900
  in all three camera presets. *+N* sits within the gap's projected extent. Measured from a capture, not computed
  (WORKFLOW, *a model … is not evidence about the rendering*).
- **AC-S2 (preview fidelity).** Hover or focus on *+N* outlines every changed body at its predicted frame and labels
  the new width. Hover on ‹ or › outlines both columns at their new places (line 43). Leaving removes them. The store's
  design is unchanged throughout (a revision counter test).
- **AC-S3 (picking).** With a preview shown, clicking the base slot or a neighbour selects what §11 rows 2 and 22
  require. Outlines are never raycast hits.
- **AC-S4 (orbit).** A pointer down on a handle starts no orbit. A drag started on the canvas beside a handle still
  orbits. A click (< 7 px) on a handle applies exactly one action.
- **AC-S5 (after apply).** On both shells, the moved or extended body's new outline shows briefly after the action. No
  pending state exists: the store holds the applied design before the outline appears (Q4).
- **AC-S6 (camera).** The scene never re-frames itself on a move or an extend (line 112: *"Scena nu se rotește
  singură"*).

## 10. Verification method

- **Domain.**
  - Unit tests per AC.
  - `fast-check` properties with fixed seeds over the property domain in §9 (generated rooms, random editor command
    sequences, the offset-member fixture) for AC-M1, M2, M8, M9, M13, M15; over arbitrary whole-mm rooms for AC-G11.
  - The census figures quoted with their command (R4).
  - **Sabotage both ways (R6):**
    - make the move re-centre members → AC-M2 red on the offset-member fixture;
    - make the move refuse every occupied neighbour → AC-M14 red;
    - drop the hood check → AC-M15 red on the hood witness;
    - make it rebuild → AC-M4 red;
    - drop the overlap precondition → AC-M7 and M8 red;
    - make `fundFrom` default to `left` → AC-E5 and the untouched `setWidth` suite red;
    - make the offer skip the command → AC-M13 red;
    - W1b's five sabotages, listed in AC-C9.
  - **W1b's grid evidence is the AC-C4 partition** at the base and after, with its command quoted (R4). Counts alone
    are not evidence for it.
- **Store and panel.** Vitest for `panel-model` (AC-U1, U2, U7, U8) and the store (AC-U3, U4, P1 through `hydrate`).
- **E2e** (Playwright projects as configured):
  - `cabinet-move-extend.e2e.spec.ts` at 390×844, and `cabinet-move-extend.desktop.e2e.spec.ts` at 1440×900;
  - flows: move beside a corner (disabled with reason), a wall-end move, a move into a gap, *Extinde* +200 and
    +200 din 300, a reload that keeps the result, and the keyboard.
  - The e2e specs edited in this milestone are run green and quoted (STATUS records M12's unrun e2e as a gap not to
    repeat).
- **Visual** (`browser-and-visual-qa.md`):
  - 390×844: M1-like collapsed sheet, M3 sheet at the list, the post-apply outline;
  - 1440×900: B2 hover preview, B1 handles on a near and on a far body, a disabled ‹ next to the corner;
  - each on wall A and wall B, and once on a right-hand L.
- **Gates.** `pnpm check` at each wave close and `pnpm ci:local` before every push, on a clean tree (R8). `rtk proxy`
  for any output cited (R9).
- **Test audit** at the close (ADR 0152).

## 11. W0 census results

Run 2026-12-04 by a delegated agent, then **re-run from scratch by the coordinator into a fresh output folder: the
two outputs are identical apart from timings** (`diff` after stripping the per-slice seconds). Script, not committed:
the session scratchpad's `m15-census/` (`census-lib.ts`; `run-all.sh`; `aggregate.mjs`). It imports the worktree's
`src` through the root `vitest`. Grid: 8U S0's (`testing-reports/2026-10-16-8u-s0-census/`), height 2600, fake probe,
`newKitchenSettings.cabinetDepthMm` 600 and 700.

| Shape | Grid | Rooms | Composed | Refused | Thrown |
| --- | --- | --- | --- | --- | --- |
| L left | A, B ∈ {870, 900–6300 step 100} | 3 136 | 2 990 | 146 | 0 |
| L right | same, `cornerDirection: "right"` | 3 136 | 2 990 | 146 | 0 |
| Linear (derived, not in S0) | same widths within the linear bounds, `depthMm` 3400 | 52 | 52 | 0 | 0 |
| U | A 2700–6000 × B, C 1000–6000, step 100 | 88 434 | 86 706 | 1 728 | 0 |

**L right composes the same placements as L left** in all 2 990 rooms at both depths; the totals exclude it. Every
row below is identical at 600 and 700.

**1. Move: neighbour class per placement and direction** (13 232 028 placement-directions):

| | wall end | corner neighbour | empty column | occupied and aligned | blocked by overlap | selected is a corner |
| --- | --- | --- | --- | --- | --- | --- |
| L | 5.3% | 9.1% | 0.7% | 65.0% | **0** | 19.9% |
| Linear | 11.5% | 0 | 1.4% | 87.1% | **0** | 0 |
| U | 3.8% | 11.4% | 1.0% | 59.3% | **0** | 24.5% |
| Total | 3.9% | 11.3% | 1.0% | 59.5% | **0** | 24.3% |

The overlap test is true for 2 152 638 placement-directions, every one of them masked by a corner class (the selected
body is a corner piece, or its neighbour is the corner). **Outside the corner, `MOVE_COLUMNS_NOT_ALIGNED` never fires
in a generated room.** Empty-column neighbours: 131 430 on the higher side, 0 on the lower side, so every generated
gap is a run end.

**2. Occupied columns whose non-hood members do not share one along-wall extent: 0** on every wall, shape and depth
(U: 579 411 / 547 020 / 547 623 occupied columns on A / B / C). ADR 0191 d2's inference about 700 mm chain offsets is
therefore not supported within a column (any offset sits between columns; not checked).

**3. *Extinde*** (as ADR 0191 d5 gates it, the real `setWidth` judging each step): 257 000 of 6 616 014 placements
(3.9%) get exactly one offer: L 63 per depth (all +100), linear 0, U 128 437 per depth. Added: +100 166 290; +200
27 290; +300 10 170; +400 9 966; +500 11 934; +600 31 350. 90 710 are capped by the 800 ceiling; `setWidth` never
stepped down. By body: base-sink 105 134, base-cabinet 66 660, base-panbank 36 968, base-3drawer 25 414, wall-cabinet
22 824. The pantry passes the gate but never touches a gap. No placement had a gap on both sides. **§13 reads the U
offers of +200 and more as wall-row strips counted as gaps, not floor gaps (inference); the census counted them before
that correction to the offer rule.**

### W0b additions (coordinator run of the committed harness, 2026-12-04, at `71009de4`)

The harness is committed at `packages/configurator-domain/scripts/m15-census/` as JSDoc-typed `.mjs`, not the `.ts`
the W0b row named: a `.ts` file under `scripts/` is outside every `tsconfig` `include` and fails `pnpm lint` without a
config change, which W0b item 4 forbids. Its W0 tables reproduce items 1 to 3 above exactly.

**4. Baseline digest (AC-P3).** `baseline-digest.json` holds one SHA-256 per slice and depth (18 entries) over each
room's `JSON.stringify` of placements, steps and commands, taken at `4a54fa78` (the commit before W1). The same digest
at `71009de4` (W1 and its round 2) is identical on all 18, and the per-room files are byte-identical (`cmp`): **W1 did
not change generation.** 4 040 rooms per run are refused `MINIMUM_NOT_MET`; none throws.

**5. *Extinde* gap `regions`.** Of the 257 000 offers, **197 624 (U only) fund from a gap whose regions are
1500–2600**, a wall-row-only strip, with a base frame under the grown strip in the growing body's own band. The other
59 376 fund from a gap of 0–2600 with nothing under the strip. No offer of +200 or more reaches the floor. §13's
inference holds.

**6. G-Q5.** Over the grid, `setWidth` accepts 257 000 of 4 083 678 attempted +50 growths (L 63 per depth, linear 0,
U 128 437 per depth). **197 624 of them (U only, 98 812 per depth) leave two same-wall frames overlapping**: base-sink
84 254, base-cabinet 63 420, base-panbank 29 298, base-3drawer 20 652. The generated designs have 0 overlapping pairs
before any growth. Witness: U 2700 / 1600 / 5700 at depth 600, `n1` (base-sink) 600 → 650 runs into `p25`
(base-corner-x-900) by 50 mm; the result carries `COLUMN_EXTENT_OVERLAPS_PLACEMENT` (refusal class), so the save route
refuses it. Reproduced by the coordinator at `4a54fa78` from a clean start: **pre-existing**. Classified and planned
as W1b (ADR 0192).

**7. Bare run-end remainders `0 < r < 200`.** 84 354 in 179 496 composed rooms (L left, linear, U; both depths), every
one 100 mm; F is 200 in every room, and no remainder at or above F is left bare. By cause: no absorb rule reaches the
end 54 744; a tall column ends the run 21 726 (U only, `tall-oven-tower`); no planned base on the wall 6 494; beside
the fridge with a non-door inboard body 1 390. This is W2b's AC-G1 baseline.

### W1b results (coordinator run, 2026-12-04; base `63f859b4`, after = W1b's tree)

**AC-C4, C6, C7, C8.** The verdict sweep compares 5 340 398 growth attempts (+50 and every *Extinde* candidate width):
1 066 190 formerly colliding accepted growths are **now refused**; 0 redirected, 0 still accepted, 0 non-colliding
changed, 0 refused-now-accepted, 0 refusals with a different detail. G-Q5: 197 624 → **0**. Accepted growths adding a
refusal-severity validator issue: 1 066 190 → **0** (in the base run the two sets were identical). *Extinde* offers:
257 000 → 59 376, every one into a gap reaching the floor. The generation digest is unchanged on all 18 slices.

**What the census does not show (W1b review R1.1).** "0 redirected" does not prove that a refused side falls through
to the other: the grid has no second funder across a wall-A strip, so a guard that ended the scan would also read 0.
The fall-through rests on AC-C2's hand-built redirect and QA's random-fixture and cleared-column sweeps
(`set-width.growth-never-collides.test.ts`, QA's growth-guard files).

**Outside the guard's claim.** The + of the narrow member of a mixed-width column is below the extent, so a "shrink" by
§9's definition; it can still widen that member into a neighbour. No reachable state shows it. Backlog 322.

### W2 results (coordinator run, 2026-12-05, W2's tree)

**AC-M14, whole grid (the R1.6 evidence split closes here).** The committed harness's `moves` mode ran the real
`moveColumn` on every placement-direction the census classes *occupied and aligned* (7 871 294) or *empty column*
(131 430): **all 8 002 724 accepted, no refusal of any code**. A sample of every 20th accepted move (400 128) shows no
new frame-overlap pair and no new refusal-severity validator issue (AC-M8, AC-M15).

**AC-P3.** The generation digest at W2's tree equals the baseline on all 18 slices, so `baseline-digest.json` is also
the baseline AC-G5 compares W2b against; no recompute is needed. The W1b verdict compare is unchanged at W2
(1 066 190 colliding growths refused, 0 non-colliding changed).

### W2b results (coordinator run, 2026-12-05, W2b's tree vs a frozen W2 base, 189 516 room-depths incl. L right)

**AC-G1, G3, G4, G5.** 56 754 bare ends under the fill floor absorbed with every check passing: the nearest extendable
body, by exactly r; the bodies outboard of it moved out by exactly r; nothing else moved; the run's last body ends at
the run's end; no wall's free run changed (the slide reserve kept); the planned-body set unchanged. 0 digest changes
in rooms that had no such end. Refused rooms 4 040 before and after; none composed at the base now refuses or throws.

**Left bare: 28 750**, by the generator's own cause (`log.runEndAbsorbs`), both depths: no extendable body 11 474;
blocked by a counted body 10 296 (U only); no body on the wall 6 664; every candidate at its ceiling 0 on the grid. The
first two are the corner follow-up's trigger data (G-Q2). The O10 top-up (ADR 0110 dated note, 2026-12-05) does not
occur on the 100 mm grid; whole-millimetre rooms reach it (W2b review R1.1, about 5 400 in a probe, an upper bound).

**Moves still work on the new kitchens.** All 7 904 568 ordinary moves accepted; a 395 220-move sample shows no new
overlap or validator issue. **W2c's baseline** is `scripts/m15-census/after-run-end-absorb-digest.json`, taken at
this tree.

## 12. Owner questions: answered 2026-12-04

Answers relayed by the coordinator on 2026-12-04, and recorded in ADR 0191, *Owner answers*. Quoted words are as
relayed. An option label is the owner's selection among options the architect wrote.

**Owner rulings:**

1. **Q1 — bring move back: yes.** The owner: *"look moving should swap entire vertical one vertical (bottom, middle
   and top cabinet with the neighbor from the part is clicked right or left)"*. §13.1's *Reorder removed* row and
   ADR 0003's retired *Reorder* row now carry dated supersession notes pointing to ADR 0191.
2. **Q2 — the cabinets above: they move with the base.** The owner selected *"Move with the base"*. The selected
   body's whole column (base, middle and top rows) swaps with the neighbouring column on the side pressed. Options (b)
   and (c) are not chosen. (c) stays ADR 0122 decision 4's trigger.
3. **Q8 — the 50 mm grid.** The owner selected *"Largest step that fits"*. *Extinde* grows to the largest buildable
   width on the 50 mm step that fits the gap, and the label says how much it adds (*+N*, or *+N din G*). No exact
   off-grid fill is built (AC-E2).
4. **Q9 — follow the frame.**
   - **Can extend:** the sink base and the pantry column.
   - **Cannot extend:** the dishwasher niche, the appliance columns (oven tower, fridge housing, freestanding fridge),
     the bottle cargo, and corners.
   - Backlog 321's *"(sink, column)"* is superseded by this answer.

**Coordinator decisions under the owner's direction to proceed.** The owner did not answer these individually, and
they are not owner rulings. Each adopts the architect's recommendation:

5. **Q3:** one *Extinde* per touching gap, using the editor-only `fundFrom` on `setWidth`.
6. **Q4:** an action applies at once on both viewports, followed by a brief outline. M2's *preview, then apply* is not
   built.
7. **Q5:** no *Anulează* in M15.
8. **Q6:** the M1 and M3 collapsed sheet with section buttons is in scope (W5). Frame H's amber restyle and frame
   C1's desktop order strip are out.
9. **Q7:** the Romanian copy is verbatim from the frames. The Russian is drafted by the implementer and stays
   unapproved until the owner signs it (ADR 0095). That approval is owed before the milestone closes.

### Generation sub-questions (W2b): answered 2026-12-04

**Owner rulings** (relayed by the coordinator; a quoted label is the owner's selection or words, as relayed). Also
recorded in ADR 0167 Amendment C.

1. **G-Q1: *"Exact mm, flush"*.** The absorb is in whole millimetres, as ADR 0167 D3's fill is. R14 (off-grid
   generated widths) is accepted and measured in W2b's QA.
2. **G-Q2.** The owner rejected "stays bare" and wrote: *"extend the corner in this case, but in majorty of the cases
   there will be a reseizable cabinet so gap should be taken by that cabinet"*.
   - **The reading built** (the coordinator's, adopted by the architect; an inference, not the owner's words): the
     remainder goes to the **nearest cabinet on that run that can widen**. Fixed-width bodies between it and the free
     end (a dishwasher niche, appliance columns, the full-height group) move outward by `r`. Only when no such cabinet
     exists on the run would the corner be extended.
   - **Is extending the corner expressible? No, not without a model change** [src]:
     - **Sizing caps it.** `corner-assembly-size.ts:123-139` sizes every corner piece as `max(floor, min(reference,
       wall can hold))`. The room *"can only take width away … never wider"*, so no room can widen a piece past the
       one-door threshold the fronted pieces sit below (ADR 0120 Amendment A).
     - **Even widths only.** Corner widths are even whole millimetres, so an odd `r` cannot land on one.
     - **Structural.** Corners are structural data (ADR 0110, ADR 0021): no resize, never a width donor
       (DEVELOPMENT-SPEC §13.1). The base return has a fixed front (ADR 0135).
   - **Extending a corner needs all of these:**
     - a target input to the corner sizing function;
     - a widened blind portion or filler in the X-leg or return builder, which is adapter geometry;
     - a ruling on odd `r`;
     - a dated amendment to ADR 0120 Amendment A and ADR 0125.
   - **So it is not built in W2b. It is recorded as a follow-up with its trigger** (ADR 0118's form):
     - **Trigger:** AC-G1's bare-end count with the cause "no extendable body on the run" is non-zero on the grid.
     - **Then:** an architect plans the corner widening as its own wave, and the owner sees the count.
     - **Recommendation:** extend the **blind (hidden) portion** of the corner's base X-leg on that wall, with the
       upper corner pieces unchanged, since a blind part has no front to resize. Do it only if the count shows it
       matters.
     - **Until then:** such an end stays bare, as before.
3. **G-Q3: *"Yes, widen above too"*.** The whole column widens: the wall and top bodies take the new width by the
   existing rules. The hood keeps its own width (ADR 0035 d6). A large U's wall A has no uppers to widen (D7).
4. **G-Q4: *"Yes, where simple"*.** Presets inherit it only where the run-end body can widen itself. No body moves
   (ADR 0167 Amendment B item 2), so the fixed-body move in G-Q2's reading does not apply to presets.

**Not an owner question (the coordinator, 2026-12-04):**

5. **G-Q5 is a measurement, W0b.** It runs before W2's offer rule is built, as W2's first step if not sooner. It
   counts, over the grid, accepted `setWidth` growths that leave two placement frames overlapping in a shared band,
   plus §13's two other census additions.
   - If the count is zero: AC-E1's band-coverage condition stays a query-side guard, and nothing more is done.
   - If it is non-zero: the finding is a suspected pre-existing `setWidth` defect. It is then classified and planned
     on its own, with ADR 0122 decision 2 read first, since that decision forbids changing the guard's asymmetry
     without a ruling.
   - **Result, 2026-12-04: non-zero** [relayed; a developer ran the full grid with the census harness (`scripts/m15-census/`), and the
     coordinator reproduced the witness at HEAD and at `4a54fa78`, the commit before M15's code]:
     - **U:** 98 812 of 128 437 accepted +50 growths per depth add an overlapping frame pair, so **197 624** over
       both depths. **L and linear: 0.**
     - **By body:** `base-sink` 84 254, `base-cabinet` 63 420, `base-panbank` 29 298, `base-3drawer` 20 652.
     - **The same 197 624** is exactly the number of *Extinde* offers whose gap `regions` are 1500 to 2600 (§13).
     - **The witness:** `n1` → 650 on the U 2700 / 1600 / 5700 at depth 600. It is accepted and overlaps the corner
       base `p25` by 50 mm, and its result carries three refusal-severity validator issues. The save route answers 400.
   - **Classified an implementation defect** (coordinator, 2026-12-04; the owner informed). It is recorded in
     [ADR 0192](../../decisions/0192-a-width-growth-may-not-spend-an-empty-column-whose-strip-puts-a-cabinet-into-another-and-adr-0122s-growths-stay.md),
     which reads ADR 0122 decision 2 first and does not overturn it. **The repair is W1b** (§6). The criteria are
     *Width growth never collides (W1b)*, AC-C1 to AC-C9. AC-E1's query-side coverage test is withdrawn in favour of
     the command's guard (ADR 0192 d6).
   - **To be recorded here at W1b's close:** the AC-C4 partition counts; the AC-C6 validator delta; QA's three extra
     counts (W1b QA reading).

Settled by the plan rather than asked (overturnable):

- Fixed-width columns (oven tower, fridge, dishwasher) **can** move. Only corners cannot, per line 121.
- *Extinde* is absent rather than disabled when no gap touches the body (line 68).

## 13. Where the generated gaps of 200 mm or more come from (finding, 2026-12-04)

**The census** (re-run by the coordinator, reproduced; relayed, not re-run by the architect):

- **Extinde offers by shape:** L 63, all +100; linear 0; U 128 437. The U offers split as:
  - +100: 83 082
  - +200: 13 645
  - +300: 5 085
  - +400: 4 983
  - +500: 5 967
  - +600: 15 675
  - capped at 800: 45 355
- **By body:** `base-sink` 105 134, `base-cabinet` 66 660, `base-panbank` 36 968, `base-3drawer` 25 414,
  `wall-cabinet` 22 824.

**Why this is not ADR 0167's floor gap.** ADR 0167 fills every **base-level** run-end remainder `≥ F` (D1;
`free-end-fill.ts:96-128` [src]). The remainder is always under 600 by construction (`leftover-rule.ts:16-27` [src]),
so a fill always fits under 800. A floor gap of 200 mm or more at a run end should therefore not survive generation.
The remaining causes of bare space that the source shows sit **above** standing bodies, so they are not
empty-at-every-level columns:

- above full-height bodies (E7, O9);
- the U corners' upper rows (ADR 0166 d6).

**The likely source, U only [inf, strongly supported by source].**

- On a **large U** (`isBackWallBaseOnly`, `run-layout.ts:148`), wall A's wall-row strips are **tiled as wall-only runs
  from the corner** (`shell-design.ts:279-283`, `:525-528`, `:869-871` [src]).
- Nothing is hung there except the hob's hood and top (`upper-policy.ts:74` [src]), so those strips stay member-less
  wall-row-only columns. They overlap the base columns, on a tile grid of their own.
- `findAdjacentEmptyColumn` counts any member-less column whose edge meets the run's edge, and on a growth it never
  asks which bands that column covers (`plan-width-funding.ts:168-189`, `:206-226` [src]).
- So a wall-A base (sink, drawers, door base) can be offered growth into the empty wall-row strip above its neighbour.
  That fits the bodies counted, the U-only distribution, and the large capped share.

**Falsified if** the census, extended to print each offer's gap column `regions`, shows the base band (0–860) in those
gaps. Then they are real floor gaps, which would mean an ADR 0167 D1 implementation defect, e.g. a refused fill
tolerated silently at `generate-kitchen.ts:575`.

**Classification.**

- For *Extinde*: a **contract gap in this plan**. AC-E1 said "empty at every level" and cited a function that does
  not check it on a growth. It is corrected in AC-E1 (band coverage in the query).
- For `setWidth`'s existing stepper: a **suspected pre-existing implementation defect** if any such growth makes two
  frames overlap. That is G-Q5, measured first, not fixed here.

**Result, 2026-12-04** [relayed, W0b; §12 G-Q5]. The inference above held. The *Extinde* offers whose gap `regions`
are 1500 to 2600, the wall-row-only strips on a large U's wall A, number 197 624. That is exactly G-Q5's count of
colliding +50 growths. So the suspicion is confirmed:

- **For `setWidth`:** an **implementation defect**, confirmed. ADR 0031's detail requires the funding column to be
  *"empty at every level, matching scope"*, and the code reads that as "no record under its key". It is classified and
  its repair shaped in ADR 0192, and **fixed in W1b**. It is not ADR 0122's case: 0122's growths collide with nothing,
  and they stay accepted (AC-C3).
- **For *Extinde*:** the contract gap is closed in the command. AC-E1 no longer carries its own band test; it offers
  exactly when `setWidth` accepts (ADR 0192 d6).
- **The falsifier,** the base band (0 to 860) found in those gaps, was not met for the 197 624 [relayed]. So no
  ADR 0167 D1 fill defect follows from them.

**Should the new generation rule cover these?** **No.** They are not floor at a run end. Covering them would hang
cabinets on a large U's wall A, which ADR 0167 D7 and ADR 0110 *N3 revised* 11 keep empty. If the census proves real
floor gaps of 200 mm or more, they belong to ADR 0167 D1's fill (a defect fix), not to the absorb, which handles only
`r < F`.

**Census additions requested (W0, before W2 and W2b):**

1. Per offer: the gap column's `regions`, and whether any base frame lies under the grown extent.
2. Over the grid: the count of accepted `+50` steps that leave two frames overlapping.
3. The count of bare run-end remainders with `0 < r < 200`, by cause, which is W2b's baseline for AC-G1.

## 14. Close-out so far (W6 docs written 2026-12-05; milestone NOT closed)

Written by the scribe from the coordinator's hand-off at HEAD `fb92485b`. **The scribe ran no gate and no test**, so this
section carries no test counts. The milestone is not Done and not archived: the **W4 to W5 test audit is still running**
(ADR 0152; the early audit of W1 to W3b is `docs/test-audits/2026-12-05-m15-w1-w3b.md`, audited at `2f0adc34`).

**Commits** [doc-quoted from the coordinator's list]: W1 `64a8a0af`/`71009de4`; W0b `63f859b4`; W1b `68eadd7c`; W2
`f559b9ab`; W2b `a821cf13`; W2c `71de3584`; W3a `37d5ee6b`; W3b `91d68c84`; panel fixtures follow the run-end absorb
`2f0adc34`; W4 `89d6e9f1`; test-audit fixes `c83f7034` (its subject: "five move and row tests now fail under the mutants that
slipped past them"); W5 `fb92485b`.

**Documentation written in W6:** DEVELOPMENT-SPEC §8 (`move`, `extend`), §9 (item 2a *Poziție*), §10 and §10.1 (dated notes on
the phone sheet), §11 rows 28 to 43, and a dated note on §13.1's supersession (the refusals that shipped; *Anulează* not
built); ADR 0003 (a dated note); backlog 4 (a dated note), 321 closed, and 324 to 330 opened (`docs/BACKLOG.md`,
`docs/backlog/open.md`, `docs/backlog/resolved.md`); `docs/STATUS.md`.

**Deviations from the frames, with their rationale** (all in the W5 rulings under AC-U10, and §12): the whole column moves
rather than the base alone (Q2); no *Anulează* (Q5); the footer stays pinned in both sheet states (W5 a); the open sheet shows
only the chosen section, so the row and buttons do not move (W5 b); the *Finisaj* section button reuses *Finisaje* (W5 e);
below 640 px of height the *Poziție* block scrolls instead of sticking (W5 g). The measured departures that remain open are
backlog 325 to 327.

**Deferred, with an owner:** backlog 322 and 323 (pre-existing, pinned `it.fails`); 324 (pre-existing e2e pixel failure);
325 to 327 (phone sheet against frames M1 and M3: unassigned, design calls); 328 (test follow-ups, the next wave touching
move tests); 329 (leaked database rows: the owner may clean); 330 (optional). The corner-extension follow-up of G-Q2 stays
recorded in §12 with its trigger.

**Still to do before this milestone is Done:** the W4 to W5 test audit and its fixes (ADR 0152 Amendment A: every "cannot
fail" row is fixed before Done); the owner sign-offs below (Q7 says the Russian approval is owed before the milestone
closes); `pnpm check` and `pnpm ci:local` by the coordinator; then the archive step to `milestones/done/`.

### Awaiting owner

Nothing here has been signed. The Romanian is drafted where the frames did not supply it; the Russian is drafted throughout
(ADR 0095, Q7).

**Owner rulings, 2026-12-06** [owner, in chat]: items 1, 2 and 5 are approved as built; item 3 keeps *Finisaje*. Items 4
and 6 are still open: the owner is checking them in the running app.

1. **Drafted Romanian copy** (`apps/web/src/messages/ro.json`, under `panel.position` and `panel.sectionNavLabel`):
   - the move and extend confirmations (*Mutat la stânga.*, *Mutat la dreapta.*, *Extins la N mm.*);
   - the **right-hand corner variant** of the confirmation (*Mutat la dreapta, lângă dulapul de colț.*; the frame draws only
     the left one, *Mutat la stânga, lângă dulapul de colț.*);
   - *+N din G* (`extendOfGap`), the label when the gap is larger than the amount;
   - the join of a move button's label and the engine's reason into its accessible name (`blockedName`, *"{label}. {reason}"*);
   - *Secțiuni*, the section buttons' navigation label.
2. **All Russian copy** under `panel.position` and the section navigation in `ru.json` (for example *Положение*, *Сдвинуть влево*).
3. ***Finisaje* against the frame's *Finisaj*.** The section button reuses `panel.finishTitle` (*Finisaje*) rather than the
   frame's word (W5 ruling e).
4. **The pale disabled contrast.** A refused move is drawn in `#bdb3a4` with a dashed border
   (`editor-panel.module.css`, `.positionButton[aria-disabled="true"]`). Its contrast has not been measured or approved.
5. **The *Extinde* accessible name does not contain its visible text** (WCAG 2.5.3, Label in Name): the name is
   *"Extinde dulapul cu N mm, până la W mm"* (`extendName`) while the visible text is *Extinde* with *+N mm*.
6. **The coordinator's rulings W5 (a) to (g)** under AC-U10, which are not owner rulings and which the owner may overrule:
   (a) the footer stays pinned; (b) an opened section shows alone, at a fixed open height; (c) AC-U10 is read as "a swipe on the
   sheet is handled by the sheet, never reaches the camera, never moves a cabinet", with no drag added; (d) a void opens
   expanded at its single section; (e) *Finisaje* reused for the button; (f) pressing the marked button does nothing; (g) the
   short-viewport rule below 640 px of height. The W3b (*paused is not a gate*) and W4 (*no canvas handles where the browser
   cannot write*) rulings under AC-U7 are in the same class.
