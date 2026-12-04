# M15 — Move a selected cabinet left or right, and extend it into the gap beside it

Status: **Planned, 2026-12-04 (architect). Questions answered 2026-12-04** (§12): ADR 0191 is Accepted. The only
remaining gate is the W0 census: **W1 can start once the census figures are recorded in §11.** W2 follows W1.
W5 is in scope.
Branch: `claude/plan-321-cabinet-move-extend` (plan only). The milestone branch is created when W1 is dispatched
(WORKFLOW, *A milestone's branch is kept…*).
Backlog: **321**. Decision: [ADR 0191](../decisions/0191-a-selected-cabinet-moves-by-swapping-its-column-with-the-neighbour-and-extends-into-an-adjacent-empty-space.md)
(**Accepted**, owner ruling 2026-12-04).
Design: `docs/design/mockups/Configurare actiuni dulap.dc.html` (Claude Design, *Configurare · acțiuni pe dulap*).
Frames B2 (desktop) and M3 (phone) were named by the owner. B1, M1, M2 and the C section give the context.

**Numbering.** M14 is the last milestone in `milestones/README.md`. No branch holds an `M15*` plan or an ADR `0191*`:
`git log --all --name-only -- 'docs/milestones/M15*' 'docs/decisions/0191*'` printed nothing on 2026-12-04 [run by
the architect].

**Evidence tiers** (`best-practices/documentation.md`):

- *[doc]* quoted from this repository, with its location;
- *[src]* read in source at HEAD `7afc16e6` on 2026-12-04;
- *[inf]* the architect's inference, with what would falsify it.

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
- Moving across a corner or between walls.
- Re-split (backlog 2).
- Any change to generation.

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
- **Generation is untouched.** It never calls `moveColumn`, never passes the new side, and its output is
  byte-identical (ADR 0110 *alt. D*, ADR 0166 d4).
- **No schema bump.** A move writes only `alongMm` plus the existing `columnExtents` and `emptyColumns`
  (ADR 0044, ADR 0053).

## 6. Waves

Every wave follows WORKFLOW: implement → adversarial QA (gates) → review at the named tier → verify → commit → scribe.
Ownership is per file. W3a and W4 may not run in parallel: both touch `configurator-store.ts` through the preview
state, which is W3a's.

| Wave | Items (≤5) | Production files | Blocked on | Review tier | Reading |
| --- | --- | --- | --- | --- | --- |
| **W0** Census | (1) A read-only census over generated rooms (L left and right, linear, U; the grid 8U S0 used). Per placement and direction, the neighbour class: wall end / corner / empty column / occupied and aligned / blocked by overlap. Also the *Extinde* availability, and the number of columns whose members do not share one `alongMm`, per wall, at cabinet depths 600 and 700. Script in the session scratchpad, not committed. Figures recorded in §11 of this plan. | none | — (questions answered 2026-12-04) | Coordinator-only (a measurement; R4 binds the figures) | This plan §3, §8; ADR 0191; ADR 0122; ADR 0166 d6 and criterion 7; backlog 4 (resolved) and 12; ADR 0089 *measurement* table; `void-engine.ts` (`deriveColumns`, `derivePlacementRecords`); `generation/generate-kitchen.ts:296`; `plan-width-funding.ts:168-204` |
| **W1** Move command and move verdicts | (1) `moveColumn({design, catalog, columns, target, towards: "lower" \| "higher", occurredAt})`: whole-column swap by translation (ADR 0191 d1 and d2). (2) Refusals: `MOVE_NO_NEIGHBOUR`, `MOVE_TOWARD_CORNER`, `MOVE_CORNER_IS_STRUCTURAL`, `MOVE_COLUMNS_NOT_ALIGNED` (proposed names), plus the existing `NON_INTEGER_MILLIMETRES` and `COLUMN_KEY_COLLISION`. (3) Effect `columns_moved` with the re-merged column map. (4) Query `positionActionsFor`, move half: the verdict per domain side, by running the command. (5) Exports. | `commands/move-column.ts` (new), `commands/rejection.ts`, `commands/command-result.ts`, `queries/position-actions.ts` (new), `index.ts` | W0 census recorded in §11 | **Full** | ADR 0191 (all); ADR 0031 rules 1 and 6; ADR 0035 d6 (hood); ADR 0011 Gap D; ADR 0044; ADR 0053; ADR 0166 d1, d6 and criteria 1, 2, 4, 7; ADR 0089; ADR 0045; ADR 0103; DEVELOPMENT-SPEC §3.2, §4, §11 rows 16 and 18, §13.1, §13.2; `apply-column-moves.ts`, `validate-width-result.ts`, `merge-empty-columns.ts`, `plan-width-funding.ts:168-204`, `void-engine.ts:73` |
| **W2** Extend | (1) `SetWidthInput.fundFrom?: Side`, restricting `fundingScan` to that side; absent = today's order. (2) `positionActionsFor`, extend half: per abutting empty column, the target `min(ceiling, current + gap)` stepped down to the widest width `setWidth` accepts; absent on discrete or not-resizable columns. (3) Exports. | `commands/width-resize-model.ts`, `commands/plan-width-funding.ts`, `queries/position-actions.ts`, `index.ts` (`set-width.ts` only if the input needs threading) | W1 merged (shared query file) | **Full** | ADR 0191 d5, d6; ADR 0031 (all); ADR 0035 d1, d3, d6, d7; ADR 0043; ADR 0049; ADR 0122 (the asymmetry stays); ADR 0034; ADR 0110 alt. D; ADR 0166 d4; ADR 0175 (price at width); `set-width.ts`, `plan-width-funding.ts`, `width-steps.ts`, `width-options.ts`, `resolve-column-width.ts` |
| **W3a** Store | (1) `moveSelected(side)` and `extendSelected(side)`, taking **domain** sides: call the command, apply in one `set()`, schedule the save. (2) `applyCommandResult` handles `columns_moved` (selection kept on the same id, columns map replaced). (3) `positionPreview(action \| null)`: the would-be frames, by running the command and discarding; never saved and never applied. (4) `use-panel-view.ts` computes `positionActionsFor` with the probe. No probe means nothing offered as available, as for widths. | `store/configurator-store.ts`, `store/apply-command-result.ts`, `panel/use-panel-view.ts` | W1, W2 | **Light** | ADR 0191 d4; ADR 0129 D8; WORKFLOW *Scope discipline*; `i18n/content.ts:290-322`; `store/configurator-store.ts:551-600` (the `setWidth` action as the pattern); `width-options.ts` header (probe rule); DEVELOPMENT-SPEC §10.1 |
| **W3b** Panel *Poziție* row | (1) `PositionSection` in `panel-model.ts`: two move buttons, screen-left and screen-right, mapped to domain sides through `crossesOnScreen` (the only mapping, ADR 0191 d4) (disabled with the engine's reason in the accessible label, mockup line 107) and the *Extinde* buttons (`+N mm`, or `+N din G` when the gap exceeds N, line 68); absent when none. (2) Render it above *Înlocuiește* (line 85); both shells. (3) ←/→ while focus is inside the row. Never while focus is in a text field, a listbox, the RAL picker or a dialog. (4) Confirmation line in the existing `role="status"` notice. (5) RO copy verbatim, RU drafted; targets ≥ 44 px on the phone token (§10.1). | `panel/panel-model.ts`, `panel/editor-panel.tsx`, `panel/editor-panel.module.css`, `messages/ro.json`, `messages/ru.json` (copy data; see the note under this table) | W3a | **Light** + visual | Mockup lines 31, 43, 56, 68, 85, 101, 107, 117, 120–121; DEVELOPMENT-SPEC §9, §10.1, §13.1 *Disable, don't warn*; ADR 0032; ADR 0049; ADR 0095; ADR 0188; `best-practices/engineering-conventions.md` (rule 5, copy by key); `panel-model.ts:845-980` (the width section as the pattern) |
| **W4** Desktop handles and preview | (1) `preview-outline.ts`: a dotted box for a predicted frame (§3.1 frame, never a mesh bbox), with `raycast` disabled, like void edges (§6.1). (2) `selection-handles.tsx`: DOM handles anchored as in §7, shown on the desktop shell only, ≥ 44 px at any zoom (line 56). (3) Mount the preview from `positionPreview` in `kitchen-stage.tsx`; after an applied action, both shells show the new outline briefly (one behaviour for both, per Q4's recommendation). (4) A pointer down on a handle never starts an orbit, and a drag elsewhere still orbits. | `three-adapter/src/preview-outline.ts` (new), `three-adapter/src/index.ts`, `scene/kitchen-stage.tsx`, `scene/selection-handles.tsx` (new), `scene/selection-handles.module.css` (new) | W3a | **Light** + visual | §7 of this plan (anchors); DEVELOPMENT-SPEC §3.1, §6.1, §6.4; `best-practices/product-invariants.md`; `docs/skills/lemnaria-3d-reference/SKILL.md`; `scene/kitchen-stage.tsx:420-520`; `three-adapter/src/selection-outline.ts`; `void-mesh.ts`; `best-practices/browser-and-visual-qa.md` |
| **W5** Phone sheet, M1 and M3 | (1) On selection the sheet opens collapsed (about 270 px, line 107): the *Poziție* row, then the section buttons. (2) A section button opens the sheet at that section and marks itself (line 117); the actions and buttons stay put; *Elimină* and *Gata* stay pinned. (3) No swipe gesture is added (line 107). (4) Same components on desktop, where the buttons are hidden by the shell's CSS (§10.1). | `panel/editor-panel.tsx`, `panel/editor-panel.module.css`, `panel/panel-model.ts` (section index), `panel/use-sheet-section.ts` (new) | W3b | **Light** + visual | Mockup lines 104–117 (M1–M3); DEVELOPMENT-SPEC §9, §10, §10.1; milestones README *Mobile gate*; ADR 0104 (mockups are the chrome spec); e2e `editor-panel.e2e.spec.ts` |
| **W6** Docs close | (1) DEVELOPMENT-SPEC: §8 messages `move` and `extend`; §9 *Poziție*; §11 rows 28 onward from §9 of this plan. The §13.1 supersession note and ADR 0003's dated notes were already written on 2026-12-04, at acceptance. (2) Check that those notes still match what shipped. (3) Backlog 4's last paragraph gets a dated note; backlog 321 closes. (4) STATUS; archive. (5) The test audit (ADR 0152). | docs only | all | Scribe; audit by `configurator-test-auditor` | WORKFLOW step 7; `best-practices/documentation.md`; `docs/skills/lemnaria-test-audit/SKILL.md` |

**W3b's file count.** Three production modules plus two message catalogues. The catalogues are data and are reviewed
as copy. This exceeds the five-file proxy only if they are counted, so it is said in the dispatch, as WORKFLOW requires.

**QA reading, per wave** (pasted verbatim into the QA dispatch):

- **W1 QA:** ADR 0191; §9 AC-M1 to AC-M13, AC-P1, AC-P2 of this plan; DEVELOPMENT-SPEC §3.2, §4, §11 rows 16 and 18;
  ADR 0166 criteria 1, 2, 4, 7; ADR 0089 table; `engineering-conventions.md` *Coverage an adversarial pass owes*,
  *Three guards that look thorough and cannot fail*; `move-column.ts`, `position-actions.ts` and their tests.
- **W2 QA:** ADR 0191 d5 and d6; AC-E1 to AC-E7, AC-P3; ADR 0031; ADR 0035 d3 and d6; ADR 0122; `set-width.ts`,
  `plan-width-funding.ts`, `position-actions.ts`; the existing `set-width*.test.ts` and `width-steps` tests (all
  unchanged and green).
- **W3a and W3b QA:** AC-U1 to AC-U8; mockup lines named in W3b; `crossesOnScreen`; `configurator-store.ts`,
  `apply-command-result.ts`, `panel-model.ts`, `editor-panel.tsx`; `browser-and-visual-qa.md`.
- **W4 QA:** AC-S1 to AC-S6; §7 of this plan; DEVELOPMENT-SPEC §6.1; `kitchen-stage.tsx`, `selection-handles.tsx`,
  `preview-outline.ts`.
- **W5 QA:** AC-U9, AC-U10; mockup lines 104–117; milestones README *Mobile gate*.

**Reviewer reading:**

- **W1 and W2, logic reviewer:** ADR 0191; ADR 0031; ADR 0035 d6; ADR 0122; ADR 0166 d1, d6; DEVELOPMENT-SPEC §3.2,
  §13.1, §13.2; the diff and its tests.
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
| R8 | **Generation** | An optional `setWidth` input changing a default | AC-P3, byte-identical census |
| R9 | **Picking and orbit** (§6.1, the worst bug) | Handles or outlines stealing clicks or drags | DOM handles, outline `raycast` disabled; AC-S3, AC-S4 |
| R10 | **Mobile parity** | Desktop-only rules creeping in | AC-U1: one query, no viewport input |
| R11 | **Run-end panel (ADR 0045), overflow marks (ADR 0065), dependent re-plans (ADR 0103), sink accessories** | A derived fact that does not follow the move | AC-M12; an e2e moves the run's last column |
| R12 | **The ADR 0122 asymmetry is inherited by *Extinde*** | Widening a wall cabinet into a cleared opening leaves floor unrecorded | Kept as ruled (ADR 0122 d2); AC-E6 asserts it is unchanged, not "fixed" |
| R13 | **Editability** (paused, locked, read-only, share view) | Moves while writes are refused | AC-U7 |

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
- **AC-M6 (wall end).** No abutting column on that side, the wall's end, or a neighbour on another wall: refused with
  `MOVE_NO_NEIGHBOUR`. Never a move across a corner.
- **AC-M7 (alignment).** If any third column on the wall overlaps the union of X and Y, the move is refused with
  `MOVE_COLUMNS_NOT_ALIGNED` and the design is unchanged. Witnesses:
  - backlog 4's 800-under-400+400 case (built in a fixture);
  - the U corner's upper row (ADR 0166 d6);
  - a wall-only column over the corner leg (§11 row 18).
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
  `moveColumn`'s result for the same input, over generated rooms × every placement × both sides.

### Extend (domain, W2)

- **AC-E1 (when offered).** An offer exists on a side if and only if all of these hold:
  - an abutting column on that side is empty at **every** level;
  - the column's width is stepped (ADR 0035 d3) and resizable (`notResizable` absent);
  - `setWidth(target, fundFrom: side)` is accepted.

  *Must not:* an offer on the dishwasher, the bottle cargo or a fixed column; an offer into a base-only void under
  standing uppers (§11 row 27); an offer decided by `fixedWidth` or a kind list.
- **AC-E2 (target).** `target = min(ceiling, current + gap)`, then the widest accepted width ≤ that. *Boundaries:*
  - gap 200 at 600 → 800, gap removed (ADR 0031 rule 6);
  - gap 300 at 600 → 800, remainder 100 (*"+200 din 300"*, line 68; ADR 0043);
  - gap 130 at 600 → **700**, remainder 30. `setWidth` refuses any width outside the column's buildable sizes
    (`refuseIllegalWidth`, `resolve-column-width.ts:54-60`, gating on `intersectColumnWidths`, which is built from
    `resolveBuildableSizes`) [src]. That the sizes are the 50 mm ladder points is [inf]: falsified if
    `resolveBuildableSizes` returns 730 for a ladder row. W2 pins the real value. The owner ruled this grid behaviour (Q8,
    *"Largest step that fits"*), so no exact fill is built;
  - gap 0 → no offer;
  - current = ceiling → no offer;
  - a gap smaller than the first accepted step (e.g. 30 mm at 600) → no offer. Never a fractional centre.
- **AC-E3 (one code path).** The applied design equals `setWidth({widthMm: target, fundFrom: side})` deep-equal. No
  second mutation exists.
- **AC-E4 (column scope).** Every width member of the column takes the target width, and a hood keeps its width and
  re-centres (ADR 0035 d6). The preview shows each of them.
- **AC-E5 (side).** With gaps on both sides, each offer spends its own gap and never the other.
  - *Must not:* with `fundFrom` absent, any change in behaviour. All existing `setWidth`, width-chip and stepper tests
    stay green with no edit, and the right-then-left order holds.
- **AC-E6 (ADR 0122 unchanged).** The growth case ADR 0122 ruled stays accepted, and `plan-width-funding.ts`'s guard
  stays asymmetric.
- **AC-E7 (price).** The price after *Extinde* equals the price `setWidth` to the same width gives (ADR 0175). No
  separate rule.

### Persistence and generation (W1 and W2)

- **AC-P1 (round trip).** After any accepted move or extend, serialise → `validateDesign` → load gives deep-equal
  records, voids and column map (ADR 0044, ADR 0053). The validator accepts every such document.
- **AC-P2 (no schema bump).** The design version is unchanged, and documents stored before M15 load byte-identical.
- **AC-P3 (generation).** Generated placements, steps and commands are byte-identical to HEAD over the W0 grid
  (ADR 0166 criterion 15 form).

### UI (W3a, W3b, W5)

- **AC-U1 (one answer, two shells).**
  - `describePanel`'s position section is a function of the selection and `positionActionsFor` only; there is no
    viewport input.
  - The desktop handles and the panel row show the same enablement and reasons for the same state (one test compares
    them).
- **AC-U2 (disabled with reason).**
  - A refused move renders disabled (`aria-disabled`), with the engine's sentence in its accessible name (line 107).
  - *Extinde* with no offer is **absent**, not disabled (line 68), while *Lățime* keeps its ADR 0049 disabled state.
- **AC-U3 (direction).** *Property, at the store over walls A, B, C and corner directions left and right:*
  *Mută la stânga* moves the body to the screen-left, i.e. the domain side that `crossesOnScreen` maps "left" to. E2e:
  on wall A and wall B of a left-hand L and on wall A of a right-hand L, the selected body's projected screen x
  decreases.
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
- **AC-U8 (confirmation).** After an action, the existing `role="status"` notice reads the mockup's line. It has no
  *Anulează* (Q5).
- **AC-U9 (W5, sheet).**
  - On selection the sheet opens collapsed and the scene stays visible (line 107).
  - A section button opens that section with the button marked, and the action row and the buttons keep their
    positions (line 117).
  - *Elimină* and *Gata* stay pinned.
- **AC-U10 (W5, no gesture added).** A swipe on the sheet drags the sheet, and a swipe on the scene orbits. No swipe
  moves a cabinet (line 107).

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
  - `fast-check` properties over generated rooms with fixed seeds for AC-M1, M2, M8, M9, M13, U3.
  - The census figures quoted with their command (R4).
  - **Sabotage both ways (R6):**
    - make the move re-centre members → AC-M2 red on walls B and C at 700;
    - make it rebuild → AC-M4 red;
    - drop the overlap precondition → AC-M7 and M8 red;
    - make `fundFrom` default to `left` → AC-E5 and the untouched `setWidth` suite red;
    - make the offer skip the command → AC-M13 red.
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

*Empty until W0 runs. No figure may be written here that a run did not produce.*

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

Settled by the plan rather than asked (overturnable):

- Fixed-width columns (oven tower, fridge, dishwasher) **can** move. Only corners cannot, per line 121.
- *Extinde* is absent rather than disabled when no gap touches the body (line 68).
