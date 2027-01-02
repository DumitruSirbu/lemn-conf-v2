# Backlog — resolved

Fixed and shipped. Kept for history only — skip this file unless you are specifically researching a
past decision. See `docs/BACKLOG.md` for the index and `docs/backlog/open.md` for what is still open.

---

## 461. The header title breaks mid-word on ru account pages at 390 px — RECORDED 2026-12-30 (M20 W3 S5), FIXED 2026-12-31 (M20 W3 S5 fix, committed with this entry)

**Was.** On the ru forgot-password page at 390 px the header title broke mid-word; register and verify-email were reported to do the same, not separately verified.

**Fixed 2026-12-31** in `apps/web/src/account/account.module.css`; test `apps/web/tests/account/header-long-shop-name-style.test.ts`. Evidence: see 460 below (one change, one verification). **Accepted residual** (owner guidance relayed 2026-12-31 by the coordinating session: follow the advisor when in doubt): "Восстановление" still breaks mid-word at 320 px on forgot-password.

## 460. The configurator's 1/4 step pill is crushed by a long organization name at 390 px — RECORDED 2026-12-30 (M20 W3 S5), FIXED 2026-12-31 (M20 W3 S5 fix, committed with this entry)

**Was.** Configurator room step, ro, 390 px, organization "Mobila Primul Pas SRL": the 1/4 step pill was squeezed to a sliver by the long organization name.

**Fixed 2026-12-31** in the header CSS of `apps/web/src/room/room.module.css` and `apps/web/src/account/account.module.css`; test `apps/web/tests/account/header-long-shop-name-style.test.ts`. The long name is now cut with an ellipsis on phones ("MOBILA PRI…"); Lemnaria's headers are unchanged.

**Evidence [relayed by the coordinator, not re-run by the scribe].** QA passed the first version in a harness with real components and CSS and found one low regression (a very long word in an overridden account title widened the page). The developer fixed it and re-checked in their own harness (**not independently re-QA'd**). Developer's vitest set: 357 files, 12657 passed; typecheck and `format:check` pass. A third live pass on `lemn_conf_m23_test` passed (2 tests, 4.6 min, 0 rows left); the coordinator looked at the room ro phone, forgot-password ru phone and register ru phone captures. S5 fix budget: 2 more used, 3 of 5 in total.

**Accepted residual** (same guidance as 461): at 320 px on the room step the step title is squeezed to a sliver for long or even 11-character names.

**Not fixed, not tested:** the staff header wordmark cannot shrink; the WebGL-unavailable brand has no truncation. Safari and Firefox unverified.

## 441. Organization 1 has no price book, so its settings sheet offers no material or hardware and its review is refused — RECORDED 2026-12-27 (M21 W5 close; W5 plan F1, N1), FIXED 2026-12-28 BY M21 W7 (merged as `b5eaa554`)

**What.** [doc: W5 plan §3.a F1, §10 N1] Every price-dashboard row belongs to organization 2 (`0040`), and no migration inserts a book for organization 1. In a consumer organization the review was `PRICING_FAILED` and the settings sheet showed `optionsUnavailable`.

**Resolved, on `main` since `b5eaa554`:** W7's price-free catalogue and book-free review, [`M21-consumer-pdf-plan.md`](../milestones/done/M21-consumer-pdf-plan.md) §3.1 and §13, [ADR 0207](../decisions/0207-a-consumer-organizations-review-needs-no-price-book-and-its-pdf-is-made-in-the-browser-from-a-price-free-catalogue.md) decision 1; no book was seeded. Related, still open: 442.

## 387. M18's migrations 0036–0042 were applied to the shared test database by mistake — RECORDED 2026-12-11, CLOSED 2026-12-12 (reverted)

**What.** A QA agent's local test run on M18's branch loaded the worktree's `.env.test.local`, which then pointed at the shared test database `lemn-conf-v2-staging`, and `migrate.test.ts` applied 0036–0042 there (ledger read 2026-12-11: max 42, `organizations` exists). Every other branch's runner now refuses that database ("This checkout is older than the database"); PR #27's persistence jobs failed for that reason. **Prevention landed:** the worktree's file points at `lemn_conf_m18_test`, and M18's branch allowlists only that database (plan §11). **Owed:** the owner's decision to revert (drop `organizations`, `organization_domains`, the `organization_id` columns, ledger rows 36–42) or restore the database. **Owner:** the owner.

**Resolved 2026-12-12: reverted on the owner's go-ahead.** A read-only check first: ledger 36–42 present, `organizations` held only rows 1 and 2, `organization_domains` was empty, and every row of the 27 tables carried `organization_id = 2` (0 others). Then one HTTP `sql.transaction` that re-checked each table for a non-2 row and the ledger for a version above 42 (raising either aborts it), dropped `organization_id` from the 27 tables (the two telemetry indexes went with their columns), dropped `organization_domains` and `organizations`, and deleted ledger rows 36–42. Read back after commit: ledger max 35, 35 rows; no `organization_id` column left; `organizations` gone [source-verified: the script's output, 2026-12-12]. PR #27's failed jobs were re-run.

## 378. On a phone a refused *Poziție* button clamps its reason to one line, so the new width sentence shows no reason — RECORDED 2026-12-09 (M17 W2 visual pass); NEEDS AN OWNER DESIGN DECISION; NO OWNER, NO PHASE, CLOSED 2026-12-13 (M19 W1b), renumbered from 333 at the merge of main

**Closed 2026-12-13 (M19).** On the phone the refusal is a full-width line under the Poziție row, unclamped (ADR 0199 OQ-2 (ii), Amendment A2): the whole sentence shows, measured in W1b at 390 and 320 px in RO and RU (sink cabinet: 3 lines in RO, 2 in RU).

**What.** `apps/web/src/panel/editor-panel.module.css`, `.positionButton .chipReason`, clamps a refused button's reason to
one line on a phone. That is a deliberate M15 rule. M17's `MOVE_ACROSS_CORNER_WIDTH_DIFFERS` sentence begins with the
cabinet's name, so the visible text reads „Dulap pentru chiuvetă" poat… and carries no reason. The full sentence reaches
only the accessible name. **Wanted:** an owner decision on how a long refusal shows on a phone (a wider clamp, a
sentence that leads with the reason, or an expandable line). Changing the clamp reopens an M15 rule. **Owner:**
unassigned.

**Note 2026-12-12 (M19, [ADR 0199](../decisions/0199-the-phone-cabinet-sheet-has-no-footer-price-remove-and-done-move-to-its-header-and-the-sections-become-a-bottom-dock.md)
decision 7; owner answer relayed by the coordinator).** The owner ruled OQ-2 (ii): on the phone the reason is a full-width
line under the Poziție row, up to 2 lines, and the pills stay 44 px. That is the owner decision this entry asked for. **It
stays open, not closed:** the M17 sentence is about 150 characters *[inf, from ADR 0199's text; not measured]*, and two
lines may still cut it. M19 W1 builds the line and measures the longest real refusal at 390 and 320 px. It closes if two
lines hold it; if not, this entry stays with that measurement.

**Note 2026-12-12, later ([ADR 0199 Amendment A](../decisions/0199-the-phone-cabinet-sheet-has-no-footer-price-remove-and-done-move-to-its-header-and-the-sections-become-a-bottom-dock.md),
A2; owner ruling relayed by the coordinator).** The owner ruled that the phone shows **the whole sentence, with no
2-line clamp**, and that two different refusals both show in full. This amends the "up to 2 lines" note above. **378 (was 333)
closes on this ruling once M19 W1b measures the unclamped line at 390 and 320** and records its line counts and heights.
It is **not closed yet**: nothing is built or measured for it. The "two lines may still cut it" worry above no longer
applies, since nothing is cut.

**Dated note, 2026-12-11 (merge of main into the platform planning branch):** recorded on main as 333; renumbered to 378 because the platform branch had already used 333 to 377.

## 325. The phone footer wraps to two rows at 390 px, so the collapsed sheet is taller than frame M1 — RECORDED 2026-12-05 (M15 W5 visual check), CLOSED 2026-12-13 (M19 W1/W2)

**Closed 2026-12-13 (M19).** The footer is gone (ADR 0199): the price, the bin and the ✓ sit in the header and the sections are a one-row bottom dock. Coordinator-measured at 390 × 844, RO: the collapsed sheet on a quiet cabinet is 212.7 px (≤ 215, AC-C1), down from 445.2 px at baseline; the open content area is 465.7 px (owner's ≥ 422 px goal, ruled 2026-12-13 to apply to the quiet sheet).

**What.** At 390 px the footer (price, *Elimină*, *Gata*) needs 371 px against 354 px available and wraps to two rows. The
collapsed sheet measures about 378–436 px against frame M1's about 211 px. [Measured by the W5 visual check and relayed to the
scribe; the scribe did not re-measure.] **Owner:** unassigned.

**Note 2026-12-12 (M19, [ADR 0199](../decisions/0199-the-phone-cabinet-sheet-has-no-footer-price-remove-and-done-move-to-its-header-and-the-sections-become-a-bottom-dock.md)).**
Owned by M19. The footer is removed (price, remove and done move to the header), so the row that wrapped no longer exists.
**Not closed yet:** it closes when M19 W2 measures the collapsed sheet in the app (plan AC-C1, ≤ 215 px).

## 326. The open phone sheet is 78 dvh against frame M3's about 62 % — RECORDED 2026-12-05 (M15 W5 visual check), CLOSED 2026-12-12 (M19, ADR 0199 OQ-3)

**CLOSED 2026-12-12.** The design call this entry asked for was made: the owner confirmed the open sheet stays 78 dvh as
frame C of `docs/design/mockups/Panou dulap telefon - variante.html` draws it (ADR 0199 OQ-3, an option the owner selected
on a drawing, relayed by the coordinator). No code changes for it. **Original entry (2026-12-05):** an open section takes
78 dvh (`apps/web/src/panel/editor-panel.module.css`, the sheet's `height: 78dvh`); frame M3 of
`docs/design/mockups/Configurare actiuni dulap.dc.html` draws about 62 %. The scene shows less above the open sheet than
the frame does. It interacted with entry 325 (the footer's height) and with the short-screen rule that makes the *Poziție*
block scroll below 640 px of height.

## 324. `editor-rail.desktop.e2e.spec.ts` "a selected void is highlighted…" fails on pixels, and did before M15 — RECORDED 2026-12-05 (M15 W6), CLOSED 2026-12-07 (M16 W2)

**CLOSED 2026-12-07 (M16 W5 docs).** The entry's trigger (*"the next wave that touches void highlighting"*) fired in
M16, whose W2 rebuilt the pixel counters before the highlight changed. **Classification: a test-fidelity problem, not a
product defect.** [source-verified by the scribe in the comment above the spec's `VACATED_FRIDGE_PATCH`,
`apps/web/tests/e2e/editor-rail.desktop.e2e.spec.ts`] The patch the test counted inside held only about two thirds of the
selected void's outline (*"1 978 of 3 008 changed pixels"*), because the void's outline runs past the patch's top (34 px)
and its left edge. The spec's comment quotes 1 978, the top of the entry's range; that the whole 1 972 to 1 978 shortfall has this one cause
is the scribe's inference. The repair: the patch now
counts only the blue fill, as the control for *"nothing moved here"*, and the **selection is counted by differencing, in
one window per corner of the void's own frame** (`support/selection-corners.ts`), with the frame derived by the domain
from the document the delete leaves. The colour is not named in the test. **Green status is the coordinator's, not
re-run by the scribe;** the commits are `b8d39f44` and `df9707c9` [relayed]. The earlier *"cause unknown"* is replaced
by the above. Nothing in M15 was to blame, as the entry said.

### The entry as recorded, unedited

**What.** `apps/web/tests/e2e/editor-rail.desktop.e2e.spec.ts`, "a selected void is highlighted…", fails with 1972–1978 changed
pixels against a 3000 floor [relayed]. It fails identically at the M15 base `7afc16e6`, so it **predates M15**; the cause is
unknown and nothing in M15 is blamed. **Owner:** unassigned. **Trigger to act:** the next wave that touches void
highlighting, or any gate run that needs the desktop e2e green.

---

## 321. A selected cabinet moves left / right and extends into the gap beside it — OWNER REQUEST 2026-12-04, CLOSED 2026-12-05 (M15)

**CLOSED 2026-12-05 (M15 W6 docs).** Built on branch `m15-cabinet-move-and-extend`, planned in
[`milestones/done/M15-cabinet-move-and-extend.md`](../milestones/done/M15-cabinet-move-and-extend.md), decided in
[ADR 0191](../decisions/0191-a-selected-cabinet-moves-by-swapping-its-column-with-the-neighbour-and-extends-into-an-adjacent-empty-space.md)
(owner ruling) and [ADR 0192](../decisions/0192-a-width-growth-may-not-spend-an-empty-column-whose-strip-puts-a-cabinet-into-another-and-adr-0122s-growths-stay.md).
Commits [doc-quoted from the coordinator's list; not re-run by the scribe]: move command `64a8a0af`/`71009de4`; growth-collision
fix `68eadd7c`; *Extinde* in the domain `f559b9ab`; generation absorbs run-end remainders `a821cf13`; presets inherit it
`71de3584`; store `37d5ee6b`; the *Poziție* panel row `91d68c84`; desktop canvas handles and preview `89d6e9f1`; phone
sheet (frames M1, M3) `fb92485b`.

**Where the closed entry departs from its own text.** The entry's *"(sink, column)"* as the bodies that cannot extend is
superseded by the owner's Q9: a sink base and a pantry column **can** extend; the dishwasher niche, bottle cargo,
appliance columns and corners cannot. A move swaps the whole column, so the frames' *"Dulapurile suspendate rămân pe loc"*
was not built (Q2). No *Anulează* (Q5). Open follow-ups from the build are backlog 322, 323 and 324 to 330.

**The M15 milestone is not Done:** its close waits on the W4–W5 test audit. This entry closes because the request is
delivered, not because the milestone is archived.

### The entry as recorded, unedited

**Observed / asked.** The owner, 2026-12-04: on selecting a cabinet, add two actions — move it left / right, and
fill the space next to it. Design: `docs/design/mockups/Configurare actiuni dulap.dc.html` (Claude Design page
*Configurare · acțiuni pe dulap*), frame **B2** on desktop (*Mânere pe margini · previzualizare „Extinde”*: ‹ / ›
handles on the body's edges, and a *+200* button standing in the gap that, hovered, previews the body extended to
its new width) and frame **M3** on the phone (*După atingere pe „Înlocuiește”*; M1/M2 show the sheet's actions and
the in-scene preview of *Extinde*). The frames' notes: a move swaps order and keeps the wall's total; *Extinde* is
offered only when a gap touches the body, grows it up to the catalogue's largest width (its label says how much),
and is absent for a fixed-width body (sink, column).

**Not started — plan first.** The owner's words: this "can break something", so read the decisions before acting
and plan it as the workflow does (`docs/WORKFLOW.md`, architect first). Prior art to read before planning: backlog
**4** (*Moving and resizing a cabinet*, resolved — shipped M5 wave 5C) and **2** (re-split), the move / resize /
swap / derived-void rules in `docs/design/DEVELOPMENT-SPEC.md` and its §11 regression table, and the ADRs those
cite. What is new is the UI on the selection (edge handles, the gap button, the preview); whether the domain
already has the commands it needs is the first question for the plan.

---

## Closed by this pass's audit (2026-09-06)

The seven entries below were still filed as open in the previous `docs/BACKLOG.md` but were found,
by checking the entry's own stated evidence against the current tree, to already be shipped. Each
closing note names exactly what was checked. Original entry text follows unedited beneath each note.

## 4. Moving and resizing a cabinet — DECIDED 2026-08-26, SHIPPED IN M5 WAVE 5C

**CLOSED 2026-09-06 (backlog audit).** `setWidth` exists at
`packages/configurator-domain/src/commands/set-width.ts`, with `set-width.test.ts` and
`set-width.columns.test.ts` covering it, and `docs/STATUS.md` lists M5 waves 5A–5D2c as shipped
(5C is the resize wave this entry names). The independent-per-level-width half was already true by
construction, as the entry itself measured; the column-update half this entry specified is what
`setWidth` implements.

### The finding, as recorded before it was closed

**Decision (owner, 2026-08-26): each level's width is set independently. Resizing a base cabinet does
NOT drag the cabinets above it.**

The owner's reasoning, and it is the flexibility argument: an 800 mm base should be able to carry a
600 above it, or two 400s. Forcing the column to move as one would remove that. Instead the customer
resizes the base, then separately resizes the level above if they want it to match — "important that
I need to have the ability to choose the same width. Otherwise it will be a limitation."

That is §5.4 as written: neighbours are "same wall, **same row**".

### Independent widths per level already work — no change needed

Measured on the shipped design. An 800 mm base with two 400 mm cabinets above it:

```
A|1.30: w=800  members p0@800          (the base)
A|1.10: w=400  A|1.50: w=400           (the two above)
```

A column groups bodies at the same position; it never required them to line up. Three columns, right
widths, no errors. **This half of the decision costs nothing to implement.**

### The real problem, and the rule that solves it

A column's key is derived from a body's **centre**, and §5.4's resize moves that centre. Columns are
frozen at load (ADR 0011 Gap D). Measured, growing `p2` 600 -> 800 (centre 2600 -> 2700) with the
donor `p4` shrinking:

```
A) delete p2, frozen columns (baseline)      -> A|2.60 w=600          correct
B) after resize, FROZEN columns kept         -> A|2.60 w=600 | A|3.20 w=600   TWO PHANTOM SLOTS
C) after resize, columns RECOMPUTED          -> (no voids)             correct
D) resize then delete p2, RECOMPUTED         -> A|2.70 w=800           correct
E) resize then delete p2, FROZEN             -> two 600 voids at the old positions   wrong
```

Row **B** is the one to understand: with frozen columns a resize makes **two empty slots appear out
of nowhere**, because the resized bodies moved out of columns that still expect them. Nothing was
deleted. The model hallucinates space.

But recomputing columns is not a blanket fix. Clearing the fridge column (`p7` + `p24`), which is
§10's signature flow:

```
FROZEN columns    -> y0=0 w=700 h=860 | y0=1500 w=700 h=700 | y0=2200 w=700 h=400   correct
RECOMPUTED columns-> (NO VOIDS - delete did nothing)                                 ADR 0011 Gap D
```

**So the rule is per operation, and it is a principle rather than a special case. A column records
the space a *run* occupies:**

- **Delete keeps columns frozen.** Emptying space does not give the space up.
- **Resize updates them.** Resizing moves the boundary of the space itself, so the record must follow.

### What M5 has to do

1. Implement `setWidth` per §5.4 (row-level donor boundary move).
2. Update the column entries for the two bodies the resize moved — part of `setWidth`, not a redesign.
3. Two regression tests pinning the failure modes measured above: a resize must produce **no** new
   openings, and a delete after a resize must produce **one** opening at the **resized** width.

**Q3 is already answered by decision 1.** "What happens to an accessory whose host moves" disappears
once the hob is part of the cabinet body rather than a separate placement sitting on it.

**Column reordering (Mută la stânga/dreapta) is not needed for this.** It was raised as an
alternative route to moving a sink; with independent per-level widths the customer resizes each
level instead. §13.2's rejection stands unless a new reason appears.

**Dated note, 2026-12-05 (M15).** A new reason appeared: the owner's request of 2026-12-04 (backlog 321), recorded in
[ADR 0191](../decisions/0191-a-selected-cabinet-moves-by-swapping-its-column-with-the-neighbour-and-extends-into-an-adjacent-empty-space.md)
and built in M15 (`64a8a0af` onward; closed under 321 below). The rejection above no longer stands for the explicit
one-step swap of a whole column. The reasoning here about independent per-level widths is **not** overturned: the owner
ruled the whole column moves together (Q2), so the as-drawn per-level move stays unbuilt and ADR 0122 decision 4 remains
its trigger. Backlog 4's 800 mm base under two 400 mm uppers is the witness the move refuses
(`MOVE_COLUMNS_NOT_ALIGNED`, M15 §9 AC-M7).

---

## 5. Wall cabinets over a column build too shallow — DECIDED 2026-08-26

**CLOSED 2026-09-06 (backlog audit).** The entry's own text already records it shipping in two
halves — 2026-08-26 (`docs/decisions/0011...` Gap D correction) and the depth-linking half in M5
waves 5A and 5F — and `docs/STATUS.md` lists 5A and 5F among the M5 waves shipped. Confirmed against
the tree: `packages/configurator-domain/src/worktop-depth.ts` exists and is the single source the
entry's "Decided by the owner, 2026-08-27" paragraph describes. Kept here as one entry rather than
split, matching how the original file already treated the two halves as one continuing record.

### The finding, as recorded before it was closed

**Found while fixing the swap-depth defect** (commit "Swap no longer changes a body's depth"). That
fix stopped a swap changing a body's depth for 12 of 16 replaceable wall bodies. Four still change,
for a different reason, and in the opposite direction — they **recede 200 mm**.

**Cause.** §7 clamps every wall carcass to `min(d, 0.4)`
(`packages/three-adapter/src/catalog-bodies.ts`, `WALL_CARCASS_MAX_DEPTH_M`), so no catalogue entry
can build a wall carcass deeper than 400 mm however deep the opening is. Three cabinets in the
shipped kitchen are genuinely 600 mm deep, so replacing one shrinks it.

This is a **product rule, not a geometry limit** — `wallCabinet(W, doors, H, D)` takes depth as a
parameter and will build any depth. Nothing breaks above 400; the clamp is policy.

**Why the rule exists, which is the whole decision.** Look at which cabinets are deep:

| Wall cabinet          | Depth  | What is underneath           |
| --------------------- | ------ | ---------------------------- |
| p11 p12 p14 p17-p20   | 330 mm | a base cabinet with a worktop |
| p22 p23               | 600 mm | a tall column (oven tower, pantry) |
| p24                   | 600 mm | the fridge                   |

That is not arbitrary. A wall cabinet above a **worktop** is shallow so you do not hit your head
leaning over it. Above a **full-height column** there is nothing to lean over, so it can be as deep
as the column. The 400 mm cap is a head-clearance rule that only applies over a worktop.

**Decision (owner, 2026-08-26): the depth cap follows what is below the opening, not the catalogue
entry.** One `wall-2door` entry that builds 400 mm over a worktop and 600 mm over a column.

Two alternatives were considered and rejected:

- **Add a deep entry** (`wall-2door-deep`, `nominalDepthMm: 600`). Rejected: the picker would show
  two entries with the same name differing only in a depth the customer cannot see, and choosing
  wrongly is invisible until it is built.
- **Clamp to the entry's own `nominalDepthMm`** instead of the constant. Rejected **as a complete
  fix** — it only *enables* a deep entry to exist; `wall-2door` would still declare 400 and still
  build 400, so it needs the rejected entry above to do anything. (These two were first put to the
  owner as alternatives, which was wrong: they are complementary. Recorded so the reasoning is not
  repeated.) Keep it in mind as the fallback mechanism if the decision below proves too costly.

**What implementing it needs.** A query the model does not have today: *does this opening sit above a
worktop?* The information is present — the column's members are known, and a base body's frame top is
the worktop line (§2: `PLINTH + CARC_H + CTOP` = 860 mm) — so this is a derivation over existing
data, not new persisted state. Do NOT infer it from the opening's depth: `column.d` is 580 over a
base run and 600 over a tall column, which is too close to separate reliably and would be inference
of exactly the kind §6.3 warns against.

Pair it with a regression test over all sixteen replaceable wall bodies asserting each keeps its own
depth through a swap — the four that currently recede are the cases that must change.

### SHIPPED 2026-08-26, and corrected the same day

Built in wave A: `Column.hasFullHeightUnder`, re-answered from the current records on every
derivation, with §7's cap moved out of `catalog-bodies.ts` into the domain as
`WALL_CARCASS_MAX_DEPTH_OVER_WORKTOP_M`.

**The rule is read positively, and that is the whole of it.** Wave A first implemented the
contrapositive — cap wherever a worktop is present — and logic review found that the two are not the
same, because a column can be **empty**. The absence of a worktop is not the presence of a column,
and empty is what a delete produces: deleting the base cabinets under a wall run lifted the cap over
nothing at all and built a 580 mm carcass, the frozen `Column.d` of the cabinet just deleted, beside
330 mm neighbours. The predicate now asks for a `band: "column"` member by name and the cap applies
unless one is found. ADR 0011's third correction is the record, with the three-click reproduction.

**The consequence, decided deliberately: deleting a tall column makes the wall cabinet above it
recede to 400 mm on its next swap or re-insert.** Under the old predicate it kept the column's
depth. This is the right answer — the thing that held it out is gone, and the customer is now free
to put a base run there, which is precisely the shape the 400 mm rule exists for — but it is
visible, it is not what the sentence above literally promised, and it is a decision rather than a
detail, so it is stated here. It costs the owner nothing today: no shipped design reaches it without
a delete first, and the depth returns as soon as a full-height unit is put back and the wall body is
swapped. The two openings above a cleared `fridge-free` are the case pinned in
`insert-depth.test.ts`.

Not fixed, and still true of a *placed* body: nothing re-derives a placed body's depth. Inserting or
deleting a full-height unit under an existing wall cabinet does not change that cabinet — only its
next swap or re-insert reads the rule again. That is ADR 0018's contract (`seatDepthMm` is the body's
own measured seat) and was not revisited here.

### The other half was never linked, and it shipped a defect — SUPERSEDED 2026-08-27 by M5 wave 5A

**Reported by the owner from a real handset, 2026-08-27.** Delete a top-row cabinet in the shipped
kitchen, insert one back: it returns **400 mm** deep against neighbours that are **330 mm**, visibly
protruding.

The wave above made the cap *design-dependent*. It did not make it *derived*, and that is the half
that was missing. Measured:

- `catalog.ts:72` — `WALL_DEPTH_MM = 400`, every wall entry's `nominalDepthMm`.
- `commands/insert-fit.ts:56` — `WALL_CARCASS_MAX_DEPTH_OVER_WORKTOP_M = 0.4`.
- `resolveDepthM` (`insert-fit.ts:610`) returns `min(opening.d, cap)` and **never reads
  `nominalDepthMm`**. `opening.d` is `Column.d`, §3.2's MAX over the run — 580 here, the base
  cabinet's. `min(0.58, 0.4) = 0.4`.
- The nine seeded wall/top rows at `frameDepthMm: 330` are correct and always were.

**The two 400s are independent constants that happen to agree, and that unlinked pair is the cause.**
No gate compares the nominal, the cap and the fixture, which is exactly how the seeded design could
be authored at 330 with nothing failing. Note the precision: changing `WALL_DEPTH_MM` alone fixes
nothing, because `resolveDepthM` does not read it; changing the cap alone fixes the *symptom*. The
single-source map is justified by drift prevention, not by the symptom needing both.

**Decided by the owner, 2026-08-27, and scheduled — not backlog.** Wall/top depth follows worktop
depth through an extensible map (`600 -> 330`, `700 -> 400`; `800 -> 500` named, not committed),
and that map is the single source for both the nominal and the cap. Worktop depth becomes a
whole-kitchen setting and base carcass depth becomes a formula. **This entry's remaining half is now
M5 waves 5A and 5F** — see `docs/milestones/done/M5-width.md`, *Depth joins this phase*. The entry stays
here rather than being deleted because its measurements and its head-clearance reasoning are what
the waves are built on.

**The split, decided the same day: M5 owns the geometry, M6 owns the control.** Worktop depth is a
**single declared constant at 600 mm** in M5 — no user-facing control, no schema field, no settings
UI, no version bump. Making it settable is
`docs/milestones/done/M6-price-and-global-settings.md` **work item 4**, as a fourth control in *Setări
globale* beside the material and hardware tiers. So the fix for the defect reported here needs
neither of those things and is not waiting on them.

---

## 13. The insert path ignores a width bound — RAISED BY LOGIC REVIEW, CLOSED BY ADR 0032 RULE 4

**CLOSED 2026-09-06 (backlog audit).** `resolveFitWidth`
(`packages/configurator-domain/src/commands/insert-fit.ts`) now bounds a `widthFlex: 'fit'` body
through `acceptsWidthMm`/`buildableSizes` rather than returning the opening's own width unchecked;
its own doc comment states "closing `docs/BACKLOG.md` entry 13" and credits ADR 0032 rule 4.
Confirmed by reading the function directly, 2026-09-06.

### The finding, as recorded before it was closed

Found reviewing M5 wave 5C, 2026-08-27. **Pre-existing defect, newly reachable**, which is why it is
an entry rather than a wave fix.

**The mechanism.** `resolveWidth` (`commands/insert-fit.ts`) returns the opening's own width for a
`widthFlex: 'fit'` body after the §2 floor checks, and **never consults `sizesMm`**:

```ts
if (body.widthFlex === "fit") return { ok: true, widthM: opening.w };
```

`offersFor` gates purely on `evaluateInsertFit`, so it offers `wall-2door` into any wall opening at or
above 300 mm, building at the opening's width. The chips it renders are `[600, 800]`; the width it
builds at is whatever the opening is.

**Why it is newly reachable.** ADR 0031 is the first mechanism in the product that can produce a
**sub-600 mm column**. Take a column whose only wall member is a `wall-1door` (own set
`[200, 300, 400]`, so 300 is legal for that column), clear an adjacent column, resize to 300 — all
accepted. Now delete the `wall-1door`. The 300 mm void offers *Corp suspendat 2 uși*, and inserting it
builds **one door under a two-door label**. That is [ADR 0029](../decisions/0029-a-two-door-cabinet-may-not-be-offered-at-one-door-widths.md)
verbatim, arriving through the path that ADR could not reach.

**This is the same shape ADR 0029 already recorded as unfinished.** Its Consequences say the decision
"closes the resize path only" because `wall-2door` is `widthFlex: 'fit'` and the insert path never
reads `sizesMm`. That was true when written and is now demonstrable on a state the customer can
create.

**It also qualifies ADR 0031 rule 5's framing.** The rule's correction says `sizesMm`-as-a-bound is
what protects ADR 0029 — but `sizesAreStandardLadder` is read by `setWidth` alone, so the bound has
**no effect at all** on the path that was already violating it. Two halves of one engine still answer
the question differently; the flag records the distinction on one of them.

**Direction.** The bound belongs in `resolveWidth`, gated on `sizesAreStandardLadder` — that is the
one function §5.2 and §9 already share, which is the argument `buildableSizes`' own doc comment
makes. Doing it there closes the resize path and the insert path with one rule, and makes the flag's
scope a decision rather than an oversight.

**Sequencing.** Worth settling **before 5D**, because 5D builds the chip-freedom query over exactly
this seam. Not a 5C fix: it changes what `offersFor` offers, which is M3's machinery and its own
acceptance criteria.

---

## 44. A vacuous test in `cabinet-depth-sweep.parity.test.ts` calls no production code

**CLOSED 2026-09-06 (backlog audit).** The literal assertion this entry quoted
(`expect((cabinetDepthMm - 40) / 2 - 240).toBeGreaterThan(0)`) no longer appears anywhere in
`packages/three-adapter/tests/cabinet-depth-sweep.parity.test.ts` — confirmed by grep against the
current tree, 2026-09-06.

### The finding, as recorded before it was closed

**Found by the 2026-09-05 certification audit.** `cabinet-depth-sweep.parity.test.ts:264`
(`packages/three-adapter/tests/`):

```
expect((cabinetDepthMm - 40) / 2 - 240).toBeGreaterThan(0);
```

asserts an inline re-statement of ADR 0059's arithmetic over `DECLARED_DEPTHS_MM`, never
`MIN_CABINET_DEPTH_MM` or any exported function — it cannot fail regardless of what the declared
constant actually is. Delete it or repoint it at `MIN_CABINET_DEPTH_MM` and
`declaredCabinetDepthsMm()` so it exercises production code.

---

## 45. A stale test name in `cabinet-handle-apply.test.ts` undercounts its own assertion

**CLOSED 2026-09-06 (backlog audit).** The test at
`packages/three-adapter/tests/cabinet-handle-apply.test.ts:210` now reads *"sees appliance bars on
five bodies, three families, and cabinet handles on the rest"* — renamed to match its own five-entry
assertion. Confirmed by reading the file directly, 2026-09-06.

### The finding, as recorded before it was closed

**Found by the 2026-09-05 certification audit.** `cabinet-handle-apply.test.ts:210`
(`packages/three-adapter/tests/`) names the test *"sees appliance bars on three bodies and cabinet
handles on the rest"*, but the array it asserts (lines 226–232) has **five** entries: `base-hob-oven`,
`fridge-free`, `fridge-free-700`, `tall-oven-tower`, `tall-oven-tower-600`. The assertion is correct;
only the name is stale, most likely predating the two `-700`/`-600` rows. Rename it.

---

## 46. An orphaned doc comment in `cabinet-depth-rule.ts` is attached to the wrong function

**CLOSED 2026-09-06 (backlog audit).** `packages/configurator-domain/src/cabinet-depth-rule.ts:238-240`
now carries a comment describing `requireDeclaredCabinetDepthMm` as "that one check", sitting
directly above and describing `columnBuildDepthMm`'s own body (which calls exactly that function) —
not `wallDepthMmForWorktop`'s range guard the entry says it was misattached to. Confirmed by reading
the function and its comment directly, 2026-09-06.

### The finding, as recorded before it was closed

**Found by the 2026-09-05 certification audit.** `cabinet-depth-rule.ts:244-246`
(`packages/configurator-domain/src/`) — *"The one range check both arms pass through … not a second
copy of the declared set but the same set asked before the branch"* — sits directly above
`columnBuildDepthM`'s own one-line doc comment (line 247) and function (line 248), but describes wave
6I2's `wallDepthMmForWorktop` range guard, not 6I's `columnBuildDepthM`. Reattach it to the function
it actually describes. **Line numbers verified against the tree 2026-09-05**; an earlier note cited
242-245, which is off by two lines.

---

## 47. `alongWallPositionFollows` has a validator and no consumer — RULED 2026-09-06: KEPT, reader given by M6 wave 6J-c

**CLOSED 2026-09-06.** [ADR 0089](../decisions/0089-the-along-wall-chain-is-kept-and-its-reader-is-the-depth-command.md)
ruled that the field is kept and M6 wave 6J-c gives it its reader. `docs/STATUS.md` confirms 6J-c
closed 2026-09-06 (`2bdd923`, merged to `main` at `e7eba07`). The entry's own text said it "belongs
in Resolved once someone reconciles the file" — this is that reconciliation.

### The finding, as recorded before it was ruled

**Found by the 2026-09-05 certification audit.** `cabinet-depth-rule.ts:137`
(`packages/configurator-domain/src/cabinet-depth-rule.ts`) throws
(`UndeclaredCabinetDepthRuleError`) unless `alongWallPositionFollows` is one of two literals
(`"base-formula"`, `"wall-map"`), but nothing anywhere branches on **which** of the two it is — it is
checked and then discarded. The coordinator's own lean is to delete the field rather than give it a
reader, now that the surface that might have consumed it — the wall-coverage bars, waves 6N-b/6N-c —
is descoped by the owner's 2026-09-05 ruling (see
[ADR 0083](../decisions/0083-wall-coverage-is-the-runs-extent-and-the-finished-end-is-part-of-it.md)).
**This needs an architect's ruling, not a coordinator's or a scribe's** — recorded here so it is not
lost, not decided.

**RULED 2026-09-06 by
[ADR 0089](../decisions/0089-the-along-wall-chain-is-kept-and-its-reader-is-the-depth-command.md): the
field is kept and M6 wave 6J-c gives it its reader.** The measurement above is right; the premise
under the lean is not. The descoped bars (6N-b/6N-c) would have *displayed* a coverage figure — the
chain decides *geometry*, and 6J-c's wave row has said `6N included` since it was written. Measured
at `14cef90`: at 700 mm two wall-B bodies are driven into wall A's run at the corner, by 80 mm on the
base chain and 31 mm on the wall-map chain, and `validateDesignForCatalog` reports neither. The two
literals carry two different deltas, +100 mm and +70 mm, so the field selects between behaviours
rather than labelling one.

---

## Everything else already closed before this pass

## 18. A cabinet-hardware choice reaches the oven's and the microwave's bars in `tall-oven-tower` — CLOSED 2026-09-02, SHIPPED IN M6 WAVE 6L

**CLOSED 2026-09-02 by [ADR 0061](../decisions/0061-a-cabinet-handle-is-declared-and-an-appliance-bar-is-not-one.md), implemented in M6 wave 6L, certified 2026-09-05 (CERTIFIED WITH FINDINGS, 8/9 mutations killed — see `docs/STATUS.md`).**
The apply path now carries the same cabinet-versus-appliance rule the capability gate already used —
shipped as `isCabinetHandleGroup` (`packages/three-adapter/src/cabinet-handle-meshes.ts`), not as the
entry's own `opensAFront()` name. The owner's addition on top of the diagnosis — that the price must
count cabinet handles, never handle meshes — is ADR 0061 decision 2, consumed by wave 6B.

### The finding, as recorded before it was closed

Split out of entry 11 on 2026-09-01 when that entry was decided and closed
([ADR 0051](../decisions/0051-the-dishwasher-niche-wears-a-decor-door.md), Consequences). Entry 11
carried this as a one-sentence tail; it is recorded here in its own right so the deferral leaves a
pointer rather than a silence. **Owner: whoever owns §6.5**, which is the placement entry 11 gave it
and ADR 0051 did not overturn.

`setHandlesVisible` and `applyBlackHandleMaterial` (`packages/three-adapter/src/decomposed-bodies.ts`)
act on **every** `handle` group in a body. `tall-oven-tower` builds four `handle_bar` meshes, of
which exactly two are the cabinet's — the other two belong to the oven and to the microwave. So
`handle: "push"` on that body hides the appliances' bars alongside the cabinet's, and `handle:
"black"` repaints them in cabinet hardware. `base-hob-oven` carries the same exposure with one bar,
the oven's, and is held off it only by `canHandle: false`.

**Different cause from entry 11's, which is why it was not folded into wave 5B10.** Nothing about a
missing front is involved: the flags on `tall-oven-tower` are truthful — it really does have two
cabinet handles — and the capability gate
(`packages/three-adapter/tests/catalog-capability-parity.test.ts`) passes it, correctly. The defect
is downstream, in the path that *applies* a handle choice, which has no notion of whose handle it is
touching. The fix is to teach that path the same cabinet-versus-appliance rule `opensAFront()`
already encodes in the gate: a `handle` group is the cabinet's exactly when its own parent also
holds a front.

**What deciding it costs.** The change is in a file every body in the scene goes through, so its
blast radius is the whole catalogue rather than one body — which is why folding it into a wave that
also moved seeded geometry was refused. `base-dishwasher` stopped being an instance of this on
2026-09-01; `base-hob-oven`'s oven bar and `tall-oven-tower`'s two appliance bars remain.

## 19. The dishwasher decor door meets its own appliance at a 520 mm cabinet depth — CLOSED 2026-09-02, DECLARED FLOOR SHIPPED

**CLOSED 2026-09-02 by [ADR 0059](../decisions/0059-the-dishwasher-niche-declares-a-cabinet-depth-floor.md).**
Verified against the tree 2026-09-05: `MIN_CABINET_DEPTH_MM` (`packages/configurator-domain/src/worktop-depth.ts`)
is declared as `2 * DISHWASHER_HALF_DEPTH_MM + BASE_FRONT_OVERHANG_MM` = `2 * 240 + 40` = **520**, and
`setCabinetDepth` (`packages/configurator-domain/src/commands/set-cabinet-depth.ts`) refuses with
`UNKNOWN_CABINET_DEPTH` whenever `cabinetDepthMm < MIN_CABINET_DEPTH_MM` — the third of this entry's
three named options (a declared, product-wide floor) is the one that shipped. Pinned at
`packages/configurator-domain/tests/cabinet-depth-parameter.test.ts:423`
(`expect(MIN_CABINET_DEPTH_MM).toBe(520)`) and exercised at the boundary in
`packages/configurator-domain/tests/commands/set-cabinet-depth.test.ts:152`.

### The finding, as recorded before it was closed

Found while implementing M5B wave 5B10 ([ADR 0051](../decisions/0051-the-dishwasher-niche-wears-a-decor-door.md)),
which anchors `dishwasherHousing`'s decor door on `CARC_D` (the derived `carcassDepthM`) so it follows
the cabinet-depth setting the way every other base front does. `dw_body` — the appliance behind the
door — does not follow: it is a real-world machine built at a literal 0.24 m front regardless of what
`CARC_D` says. The gap between the two is `CARC_D / 2 − 0.24`, so it closes at half a millimetre for
every millimetre `CARC_D` drops. At the shipped 600 mm kitchen the door's inner face is `CARC_D / 2 =
0.28`, leaving 40 mm of mounting clearance. The clearance reaches zero — the appliance meeting its own
door — at a **520 mm cabinet depth**.

**Not reachable today.** 600 mm is the only cabinet depth the product can currently produce; M5's
worktop-depth map is a single declared constant with no control on it (see backlog *Also open* below).
This is a floor with no way to be crossed yet, which is why it is backlog rather than a defect.

**The first thing that can reach it is M6's *Setări globale* depth control**
(`docs/milestones/done/M6-price-and-global-settings.md` work item 4), so that work is this entry's owner.
Whoever wires the control needs a decision before a customer can pick a cabinet depth below 520 mm
with a dishwasher niche in the design: refuse that combination with a stated reason, cap the depth
control's floor at 520 mm globally, or give the niche its own floor separate from the rest of the
catalogue. None of those is chosen here.

Already commented at the mounting site — `packages/three-adapter/src/kitchen-parts.ts`, the comment
above `dishwasherHousing`'s door slab — so the constant and the derivation that produces 520 mm are
there for whoever picks this up, rather than needing to be re-derived.

## 20. A resized seeded body renames itself, and the customer sees two names for one cabinet — RESOLVED 2026-09-03, SHIPPED IN M6 WAVE 6A2

**RESOLVED 2026-09-03 by [ADR 0064](../decisions/0064-a-seeded-row-carries-its-catalogue-equivalents-name.md), implemented in M6 wave 6A2, certified 2026-09-05 (CERTIFIED WITH FINDINGS, 4/6 mutations killed by 6A2's own files, 6/6 by the full suite — see `docs/STATUS.md`).**
The owner chose exactly the fix this entry proposed — give the seeded rows the labels their catalogue
equivalents carry — and wave 6A2 built it better than planned: the fields are **read off** the
equivalent through `namedAfterCatalogEquivalent`, rather than copied beside each row, so the two
strings this entry accepted as a cost cannot drift apart.

### The finding, as recorded before it was closed

Found by visual verification of wave 5B8 (2026-09-01). The seeded pantry's header reads **"Coloană"**
at 600 mm. Step it to any other width and back to 600, and the same body at the same width now reads
**"Coloană cămară 2 uși"**.

Nothing is wrong. `resolve-column-members.ts:191-194` says a resize rebuilds through the catalogue
equivalent, so **a resized seeded body migrates its `buildId`** — it has to, because
`buildDecomposedBody` takes no width and every seeded id is one fixed geometry. `describe-selection`
then finds a definition where it previously found none (`catalog.get(record.buildId)`), and the
catalogue row carries both a real `label` and `doorCountFollowsWidth`, where the seeded id carried
neither and fell back to `KIND_LABELS_RO.tall_unit`.

So this is two documented rules meeting, not a defect in either. It has applied to base cabinets
since ADR 0033; wave 5B8 made it reachable for a column, where the two names differ most.

**What a fix would be, if the owner wants one.** Give the seeded rows the labels their catalogue
equivalents carry, so the migration changes nothing the customer reads. That is a fixture edit, not
a mechanism change, and it is bounded by the M1 parity gate only in that it touches no geometry.
Doing it would also close the smaller version of this on every other seeded body.

Not scheduled. Raise it with the owner before spending anything on it — a rename that fires on the
customer's first resize may be acceptable, and the header is not wrong at either end.

## 21. The rendered shell and the seeded document disagree about the size of the room — RESOLVED 2026-09-03

**Resolved by the owner, 2026-09-03. Corrected the same day by a second artefact.**

The first answer — the reference's room-dimensions **input screen**, *Perete A 3,60 / Perete B 2,40* —
turned out to be that screen's **example values, not this kitchen's room**. The authoritative artefact
is the reference's **wall-coverage panel** (*LĂȚIME ACOPERITĂ · PRACTIC PLIN*): **Perete A 3520 /
3560 mm**, 40 mm free at the right end; **Perete B 2800 / 2830 mm**, 30 mm free next to the fridge.

Both corroborate against the tree rather than being taken on trust: wall A's 3520 is the measured
3500 of placements plus `RUN_END_PANEL_THICKNESS_M` (18 mm) and its 1 mm gap — the sum
`kitchen-shell.ts` names in its own comment as *"3.5189999"* — and wall B's 2800 is the measured far
end to the millimetre. 3.60 is a rounded 3.56; 2.40 is nothing like 2.83.

Both numbers the project held are **real and correct, and describe different walls** — nothing was
reconciling them. `longestWallRunMm`'s `max(width, depth)` = 3600 is wall A; the document's
`depthMm: 2400` is wall B. The document is right. **The shell's `RD = 3.4` m matches neither and is
the number to chase.**

**What resolving it exposed. The document is wrong on both axes, and the run fits.** `widthMm: 3600`
should be **3560** and `depthMm: 2400` should be **2830**. With those, the seeded run occupies
2800 of 2830 on wall B and fits with 30 mm spare — there is no overrun at the shipped depth. At a
700 mm cabinet depth it ends at 2900 and overruns by 70 mm, which is where
[ADR 0065](../decisions/0065-a-body-past-the-end-of-its-wall-is-marked-not-moved.md)'s marking applies.

**A second correction is owed at its source.** `validate-design.ts`'s along-wall bound takes
`max(width, depth)` and its comment calls the difference *"the 400 mm slack … a fact about along-wall
coordinates"*. **That explanation is wrong**: the bound was compensating for a bad room dimension,
not for a property of along-wall coordinates. With 2830 the wall B run fits its own wall and the
`max` is unnecessary rather than load-bearing.

**Both corrections landed on 2026-09-03.** The fixture declares `3560 × 2830`, and the along-wall
bound is `wallRunMm(wall, room)` — wall A the width, wall B the depth, per ADR 0065 decision 5. Four
test fixtures had been standing in the slack and were corrected with it: three declared wall-B runs
past the room depth, and one claimed 100 mm of wall A past the corrected 3560.

**Where it now lives:** `docs/milestones/done/M6-price-and-global-settings.md`, owner decision 8, and
[ADR 0065](../decisions/0065-a-body-past-the-end-of-its-wall-is-marked-not-moved.md).

**One half of this entry stays open**: the **shell** renders `RW 4.2 × RD 3.4` and matches neither
the reference nor the corrected document. Correcting the document costs no geometry; correcting the
shell moves seeded geometry and needs a `DeclaredStructuralChange` under ADR 0051. Only the room
*numbers* are resolved here.

### The original entry, unedited


Found by the 5B2a logic review (2026-09-01). `kitchen-parts.ts:1795-1797` builds the shell at
`RW = 4.2, RD = 3.4, WH = 2.6`. `kitchen-l-design.ts:469` declares the same kitchen as
`{ widthMm: 3600, depthMm: 2400, heightMm: 2600 }`. The height agrees; **both floor dimensions do
not**, by 600 mm and 1000 mm.

Nothing is currently broken by it. Every seeded placement fits inside 3600, and
`longestWallRunMm` holds both walls to `max(width, depth)`, so containment validation passes on the
document's own numbers. The customer sees a room 600 mm wider than the document says it is, and no
rule reads both figures at once, so nothing has ever compared them.

**Why it matters now.** Wave 5B2a made room containment a validated rule for a new persisted field,
and two of its test fixtures had to declare 4200 to hold coordinates the shell renders but the
document forbids. So the mismatch is no longer merely cosmetic — it is load-bearing for test
fixtures, and the next rule that reads the room will inherit the same choice of which figure is
true.

**What a fix needs first.** Decide which number is the room: the document is the contract and the
geometry should follow it, but the shell's 4.2 x 3.4 is what every screenshot and every manual
session has ever shown, and the M1 1e-6 structural parity gate pins that geometry. Changing the
shell to 3.6 x 2.4 moves seeded geometry and needs a `DeclaredStructuralChange` under ADR 0051;
changing the document to 4200 x 3400 moves no geometry but widens the containment envelope every
validation rule is measured against.

Not scheduled. Raise it with the owner — it is a one-line change either way and a real decision
about which artefact is authoritative.

## 26. A resized column's freed space opens on different sides depending on position — EXPLAINED, NOT A BUG, 2026-09-02

Reported by the owner (2026-09-02), from two screenshots of a left-wall run (wall units, tall
units, an oven column, and drawer units under a worktop, with a full-height fridge column in the
middle). A second, wider screenshot showed the freed spaces on both sides of the fridge column
opening away from it — symmetric, not an isolated left/right inconsistency.

**Checked against the implementation. There is no neighbor-aware rule, and the symmetry is
coincidental.** Two independent, unconditional conventions produce it:

- **Insert seating** always pins the inserted body's left edge to the column's left edge, so the
  leftover always lands on the right — `seatAlongColumn`,
  `packages/configurator-domain/src/commands/insert-fit.ts:710-752`. This is decided, documented
  policy: [ADR 0046](../decisions/0046-adjacent-empty-columns-merge-under-a-cap-and-an-insert-splits-its-column.md#104)
  records that a "whichever end abuts an occupied column" rule was proposed and the owner
  explicitly rejected it for unconditional left ("it has no predicate to get wrong, no tie to
  break").
- **Resize/shrink funding** always tries the run's right side first, then left
  (`EMPTY_SPACE_ORDER`, `packages/configurator-domain/src/commands/plan-width-funding.ts:42`), and
  a freshly-vacated strip with no adjacent empty column defaults to the run's right edge
  (`VACATED_SPACE_SIDE`, same file:148) — also arbitrary-but-fixed, not neighbor-aware.

The fridge-symmetric look is a side effect of `findAdjacentEmptyColumn`
(`plan-width-funding.ts:222-249`), which only counts a column as "empty" if it is free at every
level. A full-height fixture like the fridge can never be, or sit inside, an empty column, so the
side of a column touching the fridge can never supply or receive funding — the right-then-left
scan gets forced outward on both sides of a centered full-height unit, which happens to read as
"opens away from the fridge" in this particular layout. A run without a centered full-height
blocker would not show the symmetry.

No code change needed. If a neighbor-aware rule is ever wanted, it is a new decision overriding
ADR 0046, not a bug fix.

## 1. The hob cannot be put back once it is removed — DECIDED 2026-08-26, SHIPPED 2026-08-27

**Decision (owner, 2026-08-26): the hob becomes part of the cabinet body. Two catalogue entries,
both fixed at 600 mm.**

- **hob + 2 drawers** — the majority case. When the oven lives in a column, the cabinet under the
  hob is drawers, because that is where the pots go. The seeded kitchen already renders exactly this
  composite (`base-drawer2-600` + `cooktop-600`), so the geometry exists.
- **hob + oven** — common in Moldova, where kitchens are smaller and there is no room for an oven
  column. The `oven()` builder is 596 x 595 x 560 and a base carcass is 820 mm tall, so it fits.

Rejected: a 3-drawer and a doors variant. Each is another builder, entry and test, and both are
guesses where the two above are known. Adding a third later is cheap once the pattern exists.

Rejected: making the hob insertable as a standalone accessory. The void model has no accessory slot
— there is no opening at worktop height to offer one from — so it would mean adding a new kind of
slot to the engine for one fixture.

**The seeded design migrates.** `p2` + `p3` become one hob-bearing body. That leaves the accessory
machinery — §6.1's host resolution, the delete cascade, `ACCESSORY_MAX_HEIGHT_M`, the `accessory`
flag — **with no remaining user**, because the hob is the only accessory in the design. The owner's
direction is to remove what is then unused rather than keep dead machinery.

Verify that at implementation rather than assuming it: confirm nothing else reads `accessory` before
deleting anything, and note that §11 row 15 ("click the hob selects its host") becomes trivially
true once the hob *is* the host.

**Multiple ovens are allowed.** A hob+oven base alongside an oven column gives two ovens, and that
is permitted deliberately — the owner's reasoning: someone who cooks a lot may want two, the kitchen
has the space, and there is no reason to refuse something buildable. Revisit only if feedback says
otherwise.

**SHIPPED 2026-08-27 — `docs/decisions/0027-the-hob-is-part-of-the-cabinet.md`.** Both entries are
built and offered: `base-hob-2drawer` ("Corp plită și 2 sertare") and `base-hob-oven` ("Corp plită și
cuptor"), fixed at 600 mm, composed from `baseCabinet`, `builders.cooktop()` and `builders.oven()`
with no new geometry. The seeded `p2` + `p3` are one placement (`base-hob-2drawer-600`); `p3`'s id is
retired rather than reused. The kitchen is unchanged, proven three ways: identical derived state,
330 identical rendered meshes against the M1 reference, and byte-identical 1440 x 900 screenshots.

~~**The accessory machinery was deliberately NOT removed**, which amends the paragraph above.~~
**Removed on 2026-08-28** — the question this paragraph said the deletion wave must decide first is
answered by [ADR 0038](../decisions/0038-pre-release-no-stored-designs-no-migrations.md): nothing has
ever been stored, so there are no pre-migration documents to migrate or support. §6.1's host
resolution, §5.1's cascade, `ACCESSORY_MAX_HEIGHT_M`, the `accessory` flag and `cascadedAccessoryIds`
are all deleted, along with the `cooktop-600` entry itself. Do not re-decide this from ADR 0027's
closing paragraph; ADR 0038 supersedes it.

Confirmed at implementation, as the entry asked: **the hob was the only accessory** (`p3` at 40 mm;
the next shortest body is 400 mm, so `ACCESSORY_MAX_HEIGHT_M` has no near-miss), and **§11 row 15 is
now trivially true** — the hob is a child mesh of its cabinet's group, so a click resolves to the
cabinet through `climbToSelectable` without §6.1's accessory rule being consulted, and there is no
hob placement to offer a delete on.

---

## 3. Telling cabinets apart in the replace list — DECIDED 2026-08-26, SHIPPED

**Decision (owner, 2026-08-26): no filter chips. Cabinet thumbnails instead — and they shipped.**

The owner's own framing: filters are not needed at 3-6 rows, but "especially the base" list mixes
base cabinets with full-height columns, and an icon would let you tell them apart fast.

The design already answered that better than a glyph would: mockup frame 2B gives every row a
54 x 54 front-elevation drawing. Those 18 drawings existed only in `design-source/`, which is
untracked and marked for deletion; five more were commissioned (`base-panbank`, `wall-lift`,
`tall-fridge-housing`, `base-hob-2drawer`, `base-bottle-cargo`), and all 23 are now vendored into
`apps/web/public/cabinets/` under version control.

Three of the five replaced drawings the prototype had **reused from a different cabinet**, which was
wrong on screen — `wall-lift` looked like a glass door, `tall-fridge-housing` like a freestanding
appliance. That last pair took two passes: the first revision was right at full size and unreadable
at the real 54 px tile, where both were tall boxes with a horizontal split. They appear in the *same*
list meaning opposite things, so confusing them means ordering the wrong product.

The distinction the owner asked for works: because the tile scales by height, a 700-tall column
drawing renders tall and narrow against a 310-tall base drawing. Verified at both viewports.

**§13.3 q1 is still open and was NOT decided here.** The original concern stands — the prototype's
chips were hand-authored per kind, and unifying swap sets with the fit-filtered catalogue would have
required deriving them from traits the domain does not record. Thumbnails sidestep that entirely:
they key off `buildId`, which exists either way. So q1 can be decided on its own merits later.

---

### Original finding, kept for context

**Reported:** 2026-08-26, owner.
"In the reference, when you click a cabinet and it shows the alternatives, there were filters at the
top of that list — one door, two doors, columns and so on. Why were they not implemented?"

**Not a decision. An omission**, and it is worth being precise about how it happened: §9 is the
authoritative behavioural contract, and its replace-section clause lists only the band's swap set,
the **ACTUAL** badge, the derived count line and the zero-result sentence. The chips appear in
mockup frame 2B and in no spec section. M4 was built from §9, and the mockup was not reconciled
against it — even though M4's own reference line names frames 2A/2B/2C as source material.

**What they actually are**, read out of `Lemnaria Configurator Mobil.dc.html`:

```js
const chips = arr => arr.map((label, i) => ({ label, on: i === 0, off: i !== 0 }));
base_cabinet:      chips(['Toate 5', 'Cu uși 3', 'Sertare 1', 'Cu instalații 1'])
wall_cabinet:      chips(['Toate 5', 'Cu uși 3', 'Deschise 1', 'Electro 1'])
open_shelf_unit:   chips(['Toate 6', 'Cu uși 3', 'Deschise 2', 'Sticlă 1'])
tall_unit:         chips(['Toate 3', 'Depozitare 1', 'Electro 2'])
dishwasher_housing:chips(['Toate 3', 'Cu instalații 1', 'Depozitare 2'])
extractor_hood:    chips(['Toate 3', 'Vizibile 2', 'Încorporate 1'])
```

Sub-type filters *within* an already band-scoped swap set — by door, drawer, plumbed, appliance —
each carrying its own count, defaulting to "Toate N".

Two properties of the prototype matter for deciding this:

- They are **hand-authored per kind**, not derived from any body property. Nothing in the domain
  model today records "has doors" versus "has drawers" as a filterable trait.
- They are **inert in the prototype**. Rendered as `<span>` with a static `on: i === 0` and no click
  handler. The mockup shows the affordance; it never proved the interaction.

**The case is weaker than it looks, and the reason is measured.** Offer-list lengths on the real
catalogue: base **6** rows, wall **5**, top **4**, column **3**, the fridge slot **1**. §13.1 killed
pagination on exactly this arithmetic — *"20 catalogue items reduce to ~6 valid ones and there is
nothing left to paginate"* — and recorded that its pager *"ate 82 px of sheet height"* on mobile. A
chip row costs about the same 44 px and would narrow 5 rows to 3.

**It also collides with an open question.** §13.3 q1 asks whether the hand-authored per-kind swap
sets should be replaced by the fit-filtered catalogue. These chips are per-kind hand-authored sets.
Unify the lists and the chips would have to be **derived** from body traits the model does not
currently carry — so deciding the chips before q1 would be deciding it twice.

**Decision needed**, in this order: settle §13.3 q1 first; then decide whether filters earn their
vertical space at 3-6 rows; and only then, if yes, decide what trait the domain must publish for
them to be derived rather than authored.

---

## 9. A hood round trip costs a wall opening 100 mm of depth, permanently — CLOSED 2026-08-30

**Found by logic review, 2026-08-26; new with wave A.** Over a full-height column, where §7's cap is
lifted, a hood round trip costs the opening 100 mm for good. Measured on `p24` — the 700 mm cabinet
over the freestanding fridge, the one wall opening in the shipped kitchen tall enough to take a
710 mm hood — with the real builders and the real probe:

```
p24 -> wall-2door  600 mm
    -> hood        500 mm
    -> wall-2door  500 mm      <-- 600 never comes back
    -> hood        500 mm
    -> wall-2door  500 mm
```

The domain's own tests cannot see it: a fake probe reports back the depth it was handed, so the same
sequence reads 600 throughout. Only the real probe measures what `make.hood` actually built.

**Why.** `openingFromPlacement` takes the opening's depth from the outgoing body's own
`record.frame.d` (ADR 0018, and the swap-depth fix that put it there). `make.hood(w, chimneyH)` in
`kitchen-parts.ts` takes **no depth parameter at all** — its canopy is a hardcoded 0.5 m box — so the
hood ignores the depth it is handed, the probe measures 500, and 500 is what gets recorded as its
`seatDepthMm`. Swap the hood back out and the opening now measures 500, so the replacement builds
500.

It **converges** rather than oscillating — a second round trip changes nothing — so it is one 100 mm
loss and not a runaway. Arguably it is correct: the opening genuinely is 500 mm deep once a hood is
standing in it. But it is a permanent, invisible 100 mm the customer did not ask for, and the swap
that produced it was supposed to be the operation that stopped changing depths.

Related: the same mechanism is why a placed body's depth never re-derives — see entry 5's closing
paragraph.

**CLOSED 2026-08-30, in the opposite direction from what this entry assumed.**
[ADR 0039](../decisions/0039-the-hood-is-a-standard-depth-hung-at-the-front.md) decision 1 makes the
hood's depth **standard** — *"hood is always standard"*, 500 at a 600 mm kitchen and 500 at a 700 mm
one — so `make.hood` is *right* to ignore the depth it is handed and giving it a depth parameter is
explicitly rejected. What had to move is the **seat**: decision 2 hangs the hood at the front, its
face on the 600 mm cabinet-depth line, with the 100 mm gap behind it.

The leak this entry measured is closed by
[ADR 0040](../decisions/0040-a-recorded-seat-is-converted-back-not-read-as-a-depth.md): the opening a
body vacates is read through `occupiedDepthM`, which answers the cabinet-depth line for a hood
instead of the hood's own `frame.d`. Shipped in M5 wave 5F. `p24`'s round trip now returns the 600
this entry says "never comes back", and the domain's own tests can see it because the fake probe was
taught the two seats the real one measures — which is the half of this entry's diagnosis that was
right and still is.

~~**Still open, and now a named question inside M5 (2026-08-27).**~~ The owner's worktop-depth rule
(entry 5's second half) governs wall depth through a map, and whether the hood follows it is
**question 1** in `docs/milestones/done/M5-width.md`'s *Not established — Depth*. The two are one
decision: putting the hood in the map means giving `make.hood` a depth parameter, which is what this
entry says it lacks. M5 wave 5A pins `hood-600` at 500 as a regression **precisely because the
question is open** — the day it is decided, that assertion changes deliberately.

---

## 10. Swap and delete-then-insert give a wall cabinet different depths — CLOSED 2026-09-02, SHIPPED IN M6 WAVE 6I2

**CLOSED 2026-09-02 by [ADR 0060](../decisions/0060-a-column-publishes-a-build-depth-beside-its-clearance.md), implemented in M6 wave 6I2.**
The third reading — *"they should simply agree"* — is the one the owner took, and the value is
**600**: swap's number, and the smaller of the two measured here. A column now publishes a **build
depth** beside its clearance, and both routes read it, so §5.3's promise that a swap is not a delete
plus an insert holds numerically as well as structurally. The 680 this entry records was §3.2's MAX
over the run (742 since wave S9, once appliance handles were measured); it is a clearance and no
route builds a cabinet to it any more.

### The finding, as recorded before it was closed

**Found by the coordinator while verifying the R3.1 fix, 2026-08-26.** Measured on the shipped
kitchen, over the fridge column `B|2.45`:

```
p24 as shipped                      600 mm
SWAP p24 -> wall-2door              600 mm   (preserves the outgoing body's frame)
DELETE p24, then insert wall-2door  680 mm   (takes the void's own depth)
```

Both follow rules that are individually correct. A swap in place reads the outgoing body's `frame.d`
— that is the fix for the original protruding-cabinet defect. An insert into an empty void reads
`void.d`, which is `Column.d`, §3.2's MAX over the run — here the freestanding fridge's 680 mm.

So two routes to the same end state — "a `wall-2door` in this slot" — produce cabinets 80 mm apart,
and which one the customer gets depends on whether they replaced the cabinet or deleted it first.

This is the concrete form of what logic review raised as R3.2: the cap is evadable by ordering,
because `hasFullHeightUnder` is re-answered for future inserts while a placed body's depth is a
persisted fact. Fixing R3.1 removed the *harmful* instance (a 580 mm carcass over a worktop). This
one is not harmful — 680 mm is genuinely the column's depth and there is no worktop to lean over, so
it violates no rule in backlog entry 5 — but it is an inconsistency a customer can reach.

**Not fixed, because the right answer is not obvious.** Three readings, all defensible:

- **680 is correct.** The opening really is that deep; a cabinet flush with the fridge front is a
  normal thing to build. The rule says "as deep as the column" and the column is 680.
- **600 is correct.** The seeded design chose 600 over this fridge deliberately, and an insert should
  not silently exceed what the kitchen was designed with.
- **They should simply agree**, whichever value wins, because "delete then re-add" and "replace" are
  the same intent expressed two ways, and §5.3 exists precisely so a swap is not a delete plus an
  insert.

The third is the one worth deciding first: the divergence matters more than the number.

Related: entry 9 (a hood round trip costing 100 mm) is the same mechanism — a placed body's depth is
a persisted fact and nothing re-derives it.

**Not superseded by M5, and the reason is worth stating (2026-08-27).** M5 wave 5A makes the worktop
→ wall depth map the single source for §7's nominal and §5.2's cap. That governs the **capped** path
only. This entry lives on the **uncapped** path — over a full-height column, where
`hasFullHeightUnder` lifts the cap and both 600 and 680 are legitimately the column's depth. So 5A
fixes the sibling defect over a base run and leaves this divergence exactly as measured. It is
recorded as **question 8** in `docs/milestones/done/M5-width.md`'s *Not established — Depth* so M5 does
not mistake it for something already handled.

## 11. `base-dishwasher` offers a finish and a handle it has neither of — DECIDED 2026-09-01, SHIPPED

**Decided by the owner on 2026-09-01: give the niche a decor door**, not the one-line
`canFinish: false, canHandle: false` this entry named — following Q6 and
[ADR 0050](../decisions/0050-the-hob-oven-filler-is-a-finishable-front.md), and recorded on this body's
own terms as [ADR 0051](../decisions/0051-the-dishwasher-niche-wears-a-decor-door.md). Shipped as M5B
wave 5B10. The product question this entry said to ask first is what got asked, and the answer was
the one it predicted: *the flags were right all along and the geometry is what is missing.*

What landed: `dishwasherHousing` builds its own `door_front` with `doorSlab` at `baseCabinet`'s
anchors, so it is flush with its neighbours by construction and `FRONT_MESH_NAME` reaches it with no
rename; the appliance inside a housing is built **fully integrated** (`dw_body` only), so the only
handle left in the body is the door's and `handle: "push"` hides a cabinet's bar rather than a
dishwasher's; neither flag changed; occupied depth followed the geometry down 632 → 620 mm and the
580 mm seat did not move; both ids left `RECORDED_CAPABILITY_GAPS`, which is now empty. M1's 1e-6 m
parity gate was re-baselined per ADR 0036's rule — each added and removed node declared with its
parent and count — never relaxed.

**Its `tall-oven-tower` tail is deferred and lives on as entry 18**, because closing this entry must
not delete the only pointer to it.

### The finding, as recorded before it was decided

Found 2026-08-27 by the catalogue-wide capability gate added with ADR 0027's amendment
(`packages/three-adapter/tests/catalog-capability-parity.test.ts`), which asserts that a row
declaring `canFinish` has a front to recolour and a row declaring `canHandle` has a **cabinet**
handle — one whose group also holds the front it opens, as against an appliance's own.

`base-dishwasher` builds an open niche: plinth, two sides, a back panel, a worktop, and
`builders.dishwasher` inside it. It has no `door_front` and no handle of its own, yet inherits
`canFinish: true, canHandle: true` from `INSERTABLE_DEFAULTS`. Measured consequences are the ones
`base-hob-oven` had before it was fixed in the same pass: the five finish chips recolour nothing,
and `handle: "push"` hides the **dishwasher's** own bar.

It is the identical defect to `base-hob-oven`'s and the identical one-line fix — `canFinish: false,
canHandle: false`, the way `open-shelf` and `hood` already declare. It is here rather than fixed
because the owner scoped that wave to the new entry. Until it is decided the id is pinned in the
gate's `RECORDED_CAPABILITY_GAPS`, and that pin asserts the defect is **still present**, so the day
someone repairs the row the gate goes red and the pin comes out with it.

**Two ids, one defect.** Since 2026-08-27 the gate covers the seeded population as well, and
`base-dishwasher-600` — the seeded instance, whose builder arm is `kit.builders["base-dishwasher"]()`
verbatim — is on the list beside it for the same reason. Whichever way this is decided, both move
together. The four other violations the extended gate found (`fridge-free-700`, `open-shelf-600`,
`hood-600`, `cooktop-600`) were fixed in that pass; see ADR 0027's amendment.

**The product question worth asking first**, since it is the reason someone might not want the
one-line fix: an integrated dishwasher in a real kitchen usually wears a decor door matching the
cabinets. If that is wanted, the answer is not to turn the flags off but to give the builder a
front — in which case the flags were right all along and the *geometry* is what is missing.
`tall-oven-tower` has related appliance-handle exposure (`push` hides its oven's and microwave's
bars alongside its two real door handles) and was scoped out of the same wave; it belongs to
whoever owns §6.5.

**Q6 answered the product question this entry says to ask first — for the other body (2026-09-01).**
M5B wave 5B6 met the identical choice on `base-hob-oven` and the owner chose **give it a front**,
not turn the flags off: [ADR 0050](../decisions/0050-the-hob-oven-filler-is-a-finishable-front.md). That
is precedent, not a ruling on this row — a hob band's filler panel and an integrated dishwasher's
decor door are different products — but it does mean the "one-line fix" framing above is no longer
the neutral default. Whoever picks this up should read ADR 0050 before assuming
`canFinish: false, canHandle: false` is what the owner wants.

**Confirmed live at the mobile viewport, 2026-09-01** by visual verification of that wave. The niche
fascia stays `222,223,221` under all four finishes while its immediate neighbour tracks each one,
and the chip still records the pick (`finish-graphite` → `aria-pressed="true"`, no rejection). So the
customer is told the choice was accepted and nothing changes — which is exactly the complaint that
opened Q6, still live on this body. `dishwasherHousing` (`packages/three-adapter/src/kitchen-parts.ts:1438`)
builds no `door_front`/`drawer_front` mesh, so `FRONT_MESH_NAME` reaches nothing.

## 14. Keep only the last few database dumps — DECIDED 2026-08-31, SHIPPED 2026-08-31

Owner's request, 2026-08-31: the nightly export should keep only the **last 3 dumps** rather than
letting them accumulate.

**What is actually true in the code.** Rotation already exists and already deletes — it is just
keyed on age, not on count. `apps/web/src/lib/server/backup-designs.ts:20` sets
`BACKUP_RETENTION_DAYS = 14`, and `rotateOldBackups` (`:350`) deletes every blob under
`backups/designs/` whose timestamp is older than that cutoff. The cron runs nightly, so steady state
is roughly **14 files**, one per night, each a full NDJSON copy of the `designs` table. Rotation runs
only after a successful export and its failure is reported separately as `rotation-failed`, so a
failed rotation never masks a missing backup.

Since wave S5 each pathname is `backups/designs/<ISO timestamp>-<8 hex>.ndjson`. The timestamp still
leads and is fixed width, so a listing remains in chronological order and "newest last" holds —
count-based rotation can sort on the same listing rotation already fetches, and needs no new call.

**What deciding it costs.** The change itself is small: replace the age cutoff with "sort the
listing, keep the newest N, delete the rest", plus a test for the boundary (exactly N present, N+1
present, and a run that produced no new export). Two things need deciding with it, and they are the
real content of this entry:

- **Recovery window.** 14 days of nightly dumps means a mistake can be undone up to two weeks later.
  Three dumps means three days. `docs/runbooks/design-db-restore.md` tells the operator to "pick the
  newest export at or before the point you're recovering to" — with three files, any corruption
  noticed on a Thursday that began the previous week is unrecoverable. That is a deliberate trade of
  recovery depth for storage, and it should be made knowingly rather than as a side effect of tidying.
- **Which rule wins.** Keeping "the last 3" and "nothing older than 14 days" are different policies.
  Pick one as authoritative, or state both (keep at least 3, and at most 14 days) so the code has a
  single answer when they disagree — for example after a fortnight in which the cron did not run.

Storage is the argument for acting: each dump is a full copy of the table, so the folder grows with
`rows x nights`, and ADR 0019's deferred retention cron means the table itself is currently unbounded
(SEC-001). Worth noting the two interact — bounding the dumps does not bound what each dump contains.

**Not urgent at current size.** With no real customers the table is small and 14 nightly copies of it
cost very little. This is a policy decision to take before launch, not a defect.

**DECIDED 2026-08-31: age stays the rule, and a count ceiling was added beside it.**

The owner asked for "keep the last 3" and, after the trade was laid out, chose to keep the 14-day
window and add a ceiling instead. The reasoning that decided it: the two pressures move in opposite
directions. Storage is cheap now — the table is nearly empty and a dump is a few kilobytes — and only
becomes expensive once there are thousands of real designs, which is exactly when losing two weeks of
recovery depth would hurt most. A window also has to outlast the time it takes somebody to *notice* a
problem, and nobody watches this daily; three nightly dumps is a three-day window, inside which a
Friday mistake found the following Wednesday is already unrecoverable, with deletion final and no
undo.

Shipped as `MAX_RETAINED_BACKUPS = 30` in `apps/web/src/lib/server/backup-designs.ts`, alongside the
unchanged `BACKUP_RETENTION_DAYS = 14`. Age is authoritative; the ceiling never binds in normal
nightly operation (steady state is ~14 files) and exists for the abnormal case — a redelivered cron,
a manual `runDesignsBackup` loop, or any future schedule more frequent than daily — which would
otherwise grow the folder without bound between one night's rotation and the next. A blob caught by
both rules is deleted once.

**What this does not bound**, and it is the larger number: the size of each dump. Every file is a
full copy of `designs`, and the table itself is unbounded until ADR 0019 decision 7's retention cron
ships at M8 — which is blocked on the credential question recorded in that gate, since no role in the
system may currently delete.

## 15. A wall cabinet over a full-height column is built to a depth no one manufactures — CLOSED 2026-09-02, SHIPPED IN M6 WAVE 6I2

**CLOSED 2026-09-02 by [ADR 0060](../decisions/0060-a-column-publishes-a-build-depth-beside-its-clearance.md), implemented in M6 wave 6I2.**
This entry's own diagnosis is the fix: the column publishes **two** facts. `occupiedDepthM` keeps its
meaning and its value as the **clearance**, and a separate declared **build depth** — the map's wall
depth where the cap applies, the cabinet-depth line where a full-height member lifts it, and never
the clearance MAX — is what `resolveDepthM` hands the probe. The two are different nominal types
(`ClearanceM`, `BuildDepthM`), so reading one as the other is a compile error rather than a comment.
703 and 742 are unreachable: the uncapped arm no longer computes anything.

**Entry 9 is the same seam a third time**, and it was re-read before this one was closed: a placed
body's depth is a persisted fact that nothing re-derives. It is already closed by
[ADR 0040](../decisions/0040-a-recorded-seat-is-converted-back-not-read-as-a-depth.md) — the opening a
body vacates is read through `occupiedDepthM` rather than through the outgoing body's own `frame.d`.
That is the *clearance* half of this seam; wave 6I2 closes the *build depth* half. Nothing about
entry 9's closure changes.

### The finding, as recorded before it was closed

**Reproduced live in the running product at 390 x 844, 2026-08-31**, during wave S9 of the
adversarial-review remediation. Delete `p24` — the cabinet over the fridge — and insert a
`wall-cabinet` back into the void it vacates. The document written to the database carries
**`seatDepthMm: 703`**: a 742 mm finished wall cabinet hanging over a 680 mm appliance. It was
persisted with `probe=on`, an **empty `rejection`**, and zero console errors. **No gate on that path
paused.**

**It has no user-facing tell, which is the part that makes it urgent.**

- **The panel surfaces no depth at all.** The offer sheet for that opening reads *"Spatiu liber ·
  Perete B · suspendat · 700 x 750 mm"* — width and height only. The 703 appears on **no screen in
  the product**.
- **Neither the void nor the rebuilt body looks wrong.** The void is a clean box above the fridge and
  the rebuilt cabinet renders as a plausible deep cabinet. A person would flag neither, and would
  catch it only by comparing against the 330 mm run on the other wall.
- **No camera preset shows wall B at a grazing angle** — *Perete B* is face on and *Perete A* frames
  the other run — so that column's depth is not legible in any view the product offers.

Silent in the copy, silent in the render, and it lands as a carcass nobody ordered. That is what
should decide its priority: a spec-to-manufacture defect, not a cosmetic one.

**What is actually true in the code.** `resolveDepthM`'s uncapped arm reads `opening.d` when
`hasFullHeightUnder` is true, and `opening.d` comes from `occupiedDepthM`. Two different facts are
being served by one number:

- *"the full extent a body occupies, handles included"* — a **clearance** fact, which is what §3.1
  asks for and what `occupiedDepthM` computes;
- *"the depth to build the next body to"* — a **manufactured size**, which is what `resolveDepthM`
  hands the probe.

Only the first is the one it computes. `packages/configurator-domain/src/worktop-depth.ts` exists
precisely so a formula cannot invent a cabinet nobody makes — its declared map is a declaration and
never an interpolation, *because* a formula would produce a 372 mm cabinet no one manufactures — and
the uncapped arm is a formula doing exactly that, one module over.

**It pre-dates wave S9, and S9 worsened it.** The arm built a **680 mm** wall carcass before the
wave, which is no more manufacturable than a 742 mm one, so the defect is not new and S9 did not
introduce it. What changed is that the number the arm reads is now the full extent including
appliance handles — further from any real cabinet than it was — and that it is reached on **two
columns of the shipped kitchen rather than none**: `B|1.20` moved 600 → 638 (the oven tower's
appliance bars) and `B|2.45` moved 680 → 742 (the fridge's door bars). Deleting the top cabinet is an
ordinary action and leaves the full-height member standing, so `hasFullHeightUnder` stays true and
the uncapped arm is what answers.

**What deciding it would cost.** Separating clearance from build depth is the real fix, and it is a
**product decision, not a bug fix** — nobody should pick this up expecting a one-line patch.
Whether that arm should read `opening.d` at all is the question: a wall cabinet flush with a fridge
front may be exactly what a customer wants, or the cap may belong there too, or the column may need
to publish two numbers — the space a body occupies and the depth the next body is built to — which
is a new fact in the model with `deriveColumns`, the swap opening and the void mesh all reading it
today. Changing `resolveDepthM` inside a wave scoped to DOM-002 would have been the silent product
change the remediation exists to stop, which is why it was recorded rather than fixed.

**Evidence.** Commit `f9b92e1` (wave S9, closing DOM-002); the wave S9 summary in
`docs/milestones/done/adversarial-review-remediation.md`; and `testing-reports/03-domain-model.md`, whose
DOM-002 finding is what the wave was scoped to.

Related: entry 10 is the same seam from the other side — two routes to "a wall cabinet in this slot"
producing different depths on the uncapped path — and entry 5 is the capped sibling.

## 22. A partly emptied column forgets what it freed, and UX-2 is only half closed — CLOSED 2026-09-02

**CLOSED by M5 wave 5H — [ADR 0053](../decisions/0053-the-design-document-records-the-whole-frozen-map.md).**
A second stored array, `columnExtents`, carries the frozen extent of a column that still holds a
member — the half `emptyColumns` (ADR 0044) never covered. Both routes below now survive a reload:
the partial delete (`p7` cleared with `p24` standing keeps its two openings) and the clear-then-refill
route that mattered more (clearing `A|2.60` and refilling it with an exact-fit dishwasher keeps the
column's full 2600 mm rather than shrinking to 860). Made safe by monotone vertical containment (a
restored extent can only widen a column, never lose a member) plus a same-wall overlap sweep that
catches what containment alone cannot — see ADR 0053 for why containment was insufficient by itself
and what closed the gap. Verified: domain 1433 (twice, identical), web 786–788 (+4 skipped),
persistence 177; `pnpm ci:local` all nine gates PASS.

### The finding, as recorded before it was closed

Found by the 5B2b logic review and confirmed on screen by visual verification (2026-09-01). Delete
`p7` while `p24` still stands above it: in session the freed space shows as two openings, 700x860
and 700x350, span 1850. Reload, and **both are gone** — the column shows only `p24`. The stored
document carries `emptyColumns: undefined`, because `projectEmptyColumns` skips any key a placement
is filed under.

That is not a bug in wave 5B2. It is ADR 0044's scope: the record persists **member-less** columns,
and this column still has a member. ADR 0011 Gap D then forbids the obvious repair — re-deriving an
occupied column's extent from its current records is precisely the move Gap D exists to prevent, and
it is what would drop the region the customer just freed.

So the two available fixes are both above a wave's pay grade: **widen ADR 0044** from member-less
columns to the whole frozen map, or **accept the divergence and say so**. 5B2b accepted it, on the
grounds that before this wave reload re-derived *every* column and nothing survived at all — this is
strictly an improvement, not a new loss.

**What is already true.** The divergence is pinned as a red-when-fixed test
(`apps/web/tests/store/empty-columns-reload.test.ts:428-449`), and criterion 4's sweep excludes
exactly these keys — an exclusion proved to be the diverging set exactly, not an approximation, and
one a member-less column can never enter.

**A second route, found 2026-09-01 by wave 5B4b's visual verification — cheaper and costlier than
the first.** Clear a column entirely, insert a body that fits it exactly, reload. The wall
(600 x 700) and top (600 x 400) openings *above* the new body are selectable before the reload and
gone after. Isolated with no split and no merge involved: clear `A|2.60`, insert an exact-fit 600 mm
dishwasher, reload.

It is the same mechanism. The insert makes the column occupied, so `projectEmptyColumns` skips its
key; the stored entry recording a 2600 mm extent is dropped; and the restored column's `top` comes
from its members, which now reach 860. The column silently shrinks from 2600 to 860 and two usable
openings disappear.

This route matters more than the partial delete that opened this entry. It takes three taps rather
than a contrived sequence, it is a *natural* thing to do — fill a column you just cleared — and what
it costs is not a sliver but 1740 mm of a full-height column. Whoever schedules this work should
size it against this route, not the original one.

**So UX-2 is closed for a whole cleared column and for a shrink strip, and open for a partial
delete and for a column refilled after clearing.** Whoever picks this up is deciding whether the document records the frozen map or only its
empty members, and that is an ADR, not a work item. Gap D's own 2026-08-26 correction is the
precedent for recording "one design, two answers by route" as its own decision.

## 24. The e2e suite went six days without being run, and a rename had silently broken it — CLOSED

**Closed 2026-09-02, the same day it was raised**, by adding an `e2e` gate to
`.github/workflows/ci.yml` **and** to `scripts/local-ci.sh` in one change, so the two stay mirrored
as the script's own header promises.

**Confirmed green on a real runner**, run `33627120272`: ten jobs, all successful, e2e reporting
**21 passed in 13.1 minutes**. It took four rounds to get there and every one found something real —
a secret naming a database the allow-list does not permit, `next dev` compiling routes inside each
spec's timeout, a scroll assertion that sampled once after a fixed wait, and finally a synthesised
scroll gesture that does nothing on that browser. None of them was a flake to wait out.

The gap was worse than this entry first described. It said `ci:local` does not run Playwright, which
was true — but neither did the workflow. Its nine jobs were `install`, `format`, `lint`, `typecheck`,
`test`, `build`, `boundary`, `lockfile`, `sca`, and **not one of them ran the e2e suite**. So the six
days were luck rather than a near miss: no gate anywhere would have caught it, at any point, on any
branch.

**What the fix needed, none of it obvious from the entry.** The runner has no browsers, so the job
installs Chromium alone — both projects in `playwright.config.ts` pin `defaultBrowserType:
"chromium"`, so the full set would download browsers no spec can select. It reuses the `test` job's
`TEST_DATABASE_URL` secret and its fail-early assertion. And it inherits a documented weakness worth
naming: `assertSafeTestDatabaseUrl` compares the test database's name against the application's and
returns early when no `DATABASE_URL` is set, which CI deliberately does not set — so on a runner only
the allow-list half of that guard is live. That half is the one that matters, but the comparison is
vacuous there, exactly as finding DB-001 described.

**Proved non-vacuous rather than assumed.** Reintroducing the original defect — `offer-base-cabinet`
back to `offer-base-2door` — turns the new gate red (20 passed, 1 failed, exit 1); reverting restores
it. A gate that would not have caught the bug that motivated it is decoration.

The cost is about a minute locally, which lands on `pre-push` too. That hook already advertises
"a few minutes" as its trade, so the addition is consistent with what it promises rather than a new
tax nobody agreed to.

**Two defects the security review caught in the fix itself, both invisible locally.** The `e2e` and
`test` jobs share one Neon database and, needing only `install`, would have run **in parallel** on
GitHub — while the live persistence suites execute DDL on the shared `designs` table (`drop column
if exists revision`, and the same for `write_token_hash`), each with a window before `runMigrations`
restores it. An e2e `POST /api/designs` landing in that window fails for a reason nobody could
reproduce, because `scripts/local-ci.sh` runs the two serially. Fixed by `needs: [install, test]`.
And `playwright.config.ts`'s `webServer` waited on `/`, a bare `redirect()` that compiles in
milliseconds, so the server was declared ready before the three.js configurator was built and the
compile landed inside a 30 s test rather than the 60 s startup window — harmless on a warm local
cache, an intermittent timeout on a cold runner. Now it waits on the page the specs actually open.
Retries were considered and rejected: a retry hides a flake instead of fixing it.

**And a third, found only by running it on a real runner (2026-09-02).** The first CI run took
**13.3 minutes** — `signature-flow` alone 5.8 of them, against about one minute for the whole suite
locally — and three specs failed on the 30 s default timeout while doing nothing wrong. The cause is
`next dev`: it compiles each route on first request, so on a two-core runner with a cold Turbopack
cache every spec that opens a new page pays a compile inside its own timeout. Fixed by serving a
**production build on CI** (`next build && next start`) and keeping `next dev` locally, where the
trade is reversed — a build would add a minute to a suite that finishes in one, and a developer wants
the tree they are editing. The per-test timeout is raised to 120 s on CI as well; `retries` was again
declined for the same reason as before. Verified by running the CI path locally (`CI=1 pnpm
test:e2e`): 21 passed in 1.2 minutes *including* the build, with the previously failing
`editor-rail.desktop:278` passing in 6.4 s. It is also the more honest target — a production build is
what Vercel serves.

**And a fourth, which only a runner could show (2026-09-02).** With the production build in place the
timeouts went away, and one genuine test-robustness bug was left standing:
`editor-panel.e2e.spec.ts:188` sampled `scrollTop` **once**, after a fixed 400 ms wait, following a
CDP `Input.synthesizeScrollGesture`. That call returns when the gesture is *dispatched*, and the
smooth scroll it starts runs for roughly 200 ms — so the assertion was always a race, and this
laptop simply always won it. The runner lost, reading 0 while everything about the sheet was
correct. Now it polls for the condition, which still fails if the body genuinely does not scroll.

**Corrected the same day: the scroll failure was not a race, and polling did not fix it.** The poll
ran 17.6 s and `scrollTop` never moved, and the failure screenshot — downloaded from the artifact the
job uploads, which is what that upload is for — showed the sheet open with eight offers, its footer
pinned, and the list sitting at the top untouched. So the gesture was dispatched and did nothing.
The cause was `Input.synthesizeScrollGesture` itself: it is a *synthesised smooth-scroll animation*,
not a touch drag, and it works on a developer machine and not on that runner. Replaced with
`Input.dispatchTouchEvent` — start, a few moves, end — which needs none of that machinery, is
handled synchronously, and is closer to what the test is about, since this is the mobile sheet and a
finger is the interaction it describes. Two inferences were made and one was wrong before the
evidence was fetched; the artifact should have been the first move, not the third.

**What the production build did not fix, and the honest number.** The suite still takes **13.2
minutes** on a runner against about one locally, with `signature-flow` alone at 5.7 — essentially
unchanged by the build. So route compilation was not the dominant cost; the likely remainder is
three.js rendering through software rasterisation on a machine with no GPU, which no configuration
change here addresses. Left as measured rather than guessed at. CI runs only on pull requests to
`main` and pushes to `main`, so this lands per push while a PR is open rather than on every branch
push, which is what makes 13 minutes tolerable rather than something to optimise now.

**One thing to know before widening the failure artifact.** A Playwright trace records response
headers, and `POST /api/designs` returns the write token in `Set-Cookie` — so a failure artifact
carries a live write token for a *test-database* row. Acceptable here (private repo, 7-day
retention, a database ADR 0006 keeps apart from the application's) and not a pattern to reuse
against real data.

*Original finding, kept for the record:*

Found while closing M5B (2026-09-02). `pnpm --filter @lemnaria/web test:e2e` was red:
§10's signature flow at 390x844 failed on `getByTestId("offer-base-2door")`, expected 1, received 0.

Not a regression from any M5B wave. The panel builds its test id as `offer-${row.buildId}`
(`editor-panel.tsx:269`), and commit `3cc3ed3` (2026-08-27, M5 waves 5C2+5C3) merged `base-2door` and
`base-1door` into one `base-cabinet` row under ADR 0033 — the door count became a consequence of the
width rather than a product to pick. The e2e spec was last touched **2026-08-26, the day before**.
`wall-2door` -> `wall-cabinet` was stale in the same file for the same reason.

**So the test had been red for six days and nothing said so**, because the suite had not been run
since 2026-08-26. Every other gate stayed green throughout: the rename was consistent everywhere the
unit suites look, and no unit test asserts a DOM test id. Fixed by renaming both ids in the spec;
the suite is now 21 passed, 1 skipped, 0 failed.

**What is worth fixing is the gap, not the ids.** `pnpm ci:local` runs format, lint, typecheck, test,
build, boundary, lockfile and sca — it does **not** run Playwright. That is a defensible choice (the
e2e run takes about a minute and needs a browser), but it means the only thing standing between a
broken e2e suite and a milestone close-out is somebody remembering. Here nobody did: this run
happened only because the scribe closing M5B noticed the milestone's own Verification method asks for
it and said it could not certify that it had run.

Options, cheapest first: run it in CI on the remote rather than locally; add it to `ci:local` behind a
flag the milestone close-out sets; or add a staleness check like
`packages/configurator-domain/tests/dist-module-graph.test.ts`'s, failing when the catalogue's row ids
have changed since the e2e spec was last touched. The third is the narrowest and would have caught
exactly this.

Not scheduled. Worth deciding before the next milestone closes on an unrun gate.

## 31. A store action that throws leaves no trace on any surface

Found 2026-09-05 by the visual pass on wave 6K-b, while the `reseat` crash was still live.

Pressing *Aplică* on the depth control threw out of `setCabinetDepth`. Nothing recovered: the sheet
**stayed open** with 700 still selected, `data-rejection` stayed empty, and in production there is no
message at all — a dead button. Nothing was written and the app stayed usable, which is why no gate
saw it.

**The crash itself is fixed** (wave 6K-d gave the probe the scene's own dispatch, so `reseat` can
measure a structural body). What remains is the shape: `applyPending` in
`apps/web/src/settings/global-settings.tsx` calls `close()` **after** the command, so any future
throw strands the sheet.

**Not a general error-handling change, and deliberately not routed to `lastRejection`** — ruled
2026-09-05. That field is a `RejectionReason` with a code and rendered Romanian copy; a thrown
`Error` has neither, so putting one there means inventing a code or showing a customer a developer
string. `apps/web/src/store/apply-command-result.ts:116` already takes the opposite stance in as many
words: *"uncaught by design … a loud failure is the lesser harm"*.

Two candidate fixes, both narrow:

- `close()` in a `finally`, so the sheet always closes and the customer is not left pressing a dead
  button. Smallest, and it says nothing about what went wrong.
- An error boundary around the sheet, which can say *something* went wrong without inventing a
  domain code. Larger, and it is the only one of the two that leaves a trace.

Not scheduled. Worth deciding before any surface gains an action that can throw.

## 32. The chips row grows past the column; only the chips themselves are contained

Found 2026-09-05 by the visual pass on wave 6K-d/6K-e, at 390 x 844.

Wave 6K-b3 reverted a third chip after it intercepted pointer events over the price bar and took 44
e2e tests down, and added `min-width: 0; overflow: hidden; text-overflow: ellipsis` to `.chip`. That
rule works — every chip ellipsises, measured. **The containment leak is one level up.**
`.settingsRow` keeps its flex default `min-width: auto` and grows past its column:

| chips | `.settingsRow` width | trigger's right edge |
| --- | --- | --- |
| 2 | 390 (fits) | on screen |
| 3 | 442 | **412**, off a 390 px screen |
| 3 (long label) | 563 | further off |
| 4 | 632 | further off |

`body.scrollWidth` reaches 442 against `documentElement.clientWidth` 390. The failure mode changed
from *"chips cover the trigger"* to *"trigger leaves the screen"* — a different defect, not a fixed
one.

`apps/web/src/settings/global-settings.module.css:33` claims a fourth chip *"narrows the three rather
than breaking anything"*. That claim is measurably false and should be corrected whatever is decided
here, because it is the reason the next person will add a chip without measuring.

~~Harmless today at two chips. **Blocks wave 6R**, which adds a finish control and therefore a
third.~~

**Ruled by the owner 2026-09-05 and closed —
[ADR 0082](../decisions/0082-the-settings-strip-wraps-and-nothing-leaves-the-viewport.md).** Nothing may
leave the viewport at any chip count; the chips **wrap**, and vertical growth is the accepted currency
— *"even if you need to just increase the height and take from the vertical height, I'm totally okay
with this"*. Horizontal scrolling is refused, and a chip is never narrowed below the line it is alone
on. **It lands as a scope addition inside wave 6R**, with measured criteria at two, three, four and
five chips on both shells; see that wave in `milestones/done/M6-price-and-global-settings.md`.

**Two corrections to this entry, recorded rather than edited away.** *"Blocks wave 6R, which adds a
finish control and therefore a third"* rests on a misreading of 6R's scope — **6R adds no chip**, its
finish control being per cabinet in the editor panel, while the whole-kitchen settings are material,
hardware and cabinet depth. And *"harmless today at two chips"* is too kind: a chip's label carries a
price-book tier name, and the book is data authored outside TypeScript (ADR 0062 seam 1), so a long
tier name reaches the same overflow with today's two.

## 33. The settings trigger is a 93.5 x 13 px touch target

Found 2026-09-05 by the visual pass on wave 6K-d/6K-e, at 390 x 844.

`.trigger` has `padding: 0`, so its tappable box is the text line box — 13 px tall. The 40 px pill a
customer sees around it is `.anchor`, a different element. Every other control on the surface is
fine: `Aplică` 86x44, `Renunță` 98x44, the depth options 354x51 and 354x49.

Pre-existing and not introduced by any 6K wave, but it is the control that opens the whole
whole-kitchen settings surface, so it is the one worth fixing first.

**Scheduled 2026-09-05 into wave 6R, alongside entry 32 —
[ADR 0082](../decisions/0082-the-settings-strip-wraps-and-nothing-leaves-the-viewport.md) decision 8.**
Not itself owner-ruled; scheduled by the architect for a stated reason. It is a different defect, but
it lives in the same two stylesheets, on the same control, and the wave's visual gate measures that
strip anyway — fixing them separately means measuring the same row twice. The trigger's tappable box
becomes at least `var(--touch-target)` (44 px, already declared in `globals.css`) on both shells,
**without pushing a chip off the line it is on**.

## 34. One interrupted persistence run reds the whole package until repaired

Found 2026-09-05 while verifying gates on `d4e58a4`.

`packages/persistence`' live-database suite failed with
`MigrationSequenceError: Migration 4 ... is recorded as applied, but 2 ... is not`, and
`column "write_token_hash" of relation "designs" does not exist` — 2 failed, 171 passed.

Cause: the adversarial test *"re-adds the column after it is dropped, so a no-op run cannot pass"*
drops `write_token_hash` and re-applies the migration. If anything interrupts it between the two, the
ledger is left recording migrations 3 and 4 without 2, and **every** live-database test in the
package then fails the sequence check — not just the one that broke.

It self-repaired on a later run (177 passed, verified), so there is nothing to fix in the database
now. What is worth fixing is the fragility: one interrupted run reds an entire package, and the error
tells the reader to *"resolve the gap by hand"* with no documented repair.

Not scheduled.

## 35. The joint-seat non-intersection gate needs oriented boxes, not AABBs

Wave 6K-g work item 8, attempted 2026-09-05 and **not shipped**.

ADR 0077 excuses a `joint`-seated entry from `declared-frame-depth-sweep.test.ts` — it has no plane
of its own to measure — and the excuse is only honest if what replaces it is stronger. The
replacement the wave specifies is a whole-room gate: no two placed carcasses may occupy the same
space, run on the seeded design **and** on the design a round trip produces.

**Written, measured, and withdrawn.** Built from `THREE.Box3` over every mesh whose name starts with
`carcass`, placed exactly as `scene-sync` places them (`frame.x`, `frame.y0`, `frame.z`, `frame.ry`)
and built through `rebuildDepthM` so a fronted shell is not 39 mm shallow. Two things it got right,
recorded because the next attempt needs them:

- The volumes separate cleanly. Neighbouring cabinets sharing a plane report **at most 1.2e-8 m³** of
  floating-point sliver; a genuine intersection reports **4.5e-3 m³** or more. A threshold of
  `1e-6 m³` sits in five orders of magnitude of empty space.
- The **round-trip arms passed**, which is the signal that matters: after `600 → 700 → 600` the
  corner legs no longer intersect, so wave 6K-g's fix holds.

**Why it is not shipped.** An axis-aligned box cannot express a body rotated 90°, and the L corner is
where every joint-seated body lives. The gate reports three intersections on the **seeded** fixture —
`p25 ∩ p26` at 4.9e-2 m³, `p8 ∩ p9` at 7.8e-3, `p15 ∩ p21` at 4.5e-3 — all of them pairs on different
walls whose AABBs overlap in the corner square while the solids do not touch. ADR 0077's own
measurement avoided this by comparing the z extent alone.

Whitelisting those three pairs would rebuild the hand-written exception set 6K-g just deleted, so it
was not done. The gate needs oriented bounding boxes, or a per-pair comparison in the shared local
frame, before it says anything true.

Not scheduled. Until it lands, the joint arm's only gate is the seat it declares.

## 36. `HEIGHT_EXCEEDS_LEVEL` refuses a depth change after two ordinary deletes

Found 2026-09-05 by adversarial QA on wave 6K-c; adjudication deferred by
[ADR 0079](../decisions/0079-a-republished-depth-names-the-body-it-came-from.md), which records it
under *"Finding, recorded and NOT ruled here"*. Wave 6K-c closed **around** it, not over it.

A four-step sweep from the shipped fixture reaches 34 trails on which a `setCabinetDepth` is
refused with `HEIGHT_EXCEEDS_LEVEL`. Every one contains the same minimal reproduction — two deletes
of a non-source member of `A|2.00` (`open-shelf-600` and `wall-2door-600-top`) before the depth
change — so **34 is one defect's closure over the sweep alphabet, not 34 defects**: 2 three-step
trails plus 32 four-step, the latter being 16 distinct three-prefixes at each of the two settings.

It reproduces without wave 6K-c's field and is older than that wave.

**Bounded, with a tripwire.** `apps/web/tests/store/qa-6k-c-frozen-source.adversarial.test.ts:771`
asserts the code set is exactly `["HEIGHT_EXCEEDS_LEVEL"]`, that every trail carries the minimal
reproduction, and the exact set of trails as data. A thirty-fifth trail, or a refusal of any other
code, turns it red the day it appears. Deliberately **not** an `it.fails`, which would keep passing
if three refusals became thirty.

Whichever wave adjudicates ADR 0079's finding deletes that block.

## 37. Two pinned deep tops are 100 mm proud if a depth change ever reaches them

Found 2026-09-05 by the logic review on wave 6K-j; ruled as fixture-bounded safety by
[ADR 0080](../decisions/0080-an-empty-space-follows-the-setting-and-a-fallback-is-not-a-ratchet.md)'s
amendment. **Not a regression** — it predates 6K-j and reaches the same 700 under wave 6K-c, which
then holds it there; only 6K-j lets it come back down.

[ADR 0058](../decisions/0058-the-two-deep-top-cabinets-are-pinned.md)'s two pins declare **600 at both
settings**, so each sits *on* `columnBuildDepthM` at one declared setting and *off* it at the other:

```
wall-2door-600-deep-top     declared 600/600   ceiling (hasFullHeightUnder) 600/700
wall-2door-700-over-fridge  declared 600/600   ceiling (hasFullHeightUnder) 600/700
```

A member-less column frozen at 600 with a full-height member overhead is therefore read as carrying
this rule's own previous answer, and follows the setting to 700 — 100 mm proud of a pinned depth.

**Unreachable on today's fixture, and for a reason the fixture supplies rather than the rule.**
`B|1.80` is the only column recording a pin and it holds a full-height `tall-pantry-600`, so it is
never member-less while that pin is its depth; `wall-2door-700-over-fridge` wins no column's MAX at
all, because `B|2.45` is the fridge's 742.

**It becomes reachable** when a pinned deep top is left alone in a column a full-height body
overlaps, or when any new catalogue entry declares the same depth at both settings.

**Tripwire, not a fix.** `apps/web/tests/store/cabinet-depth-legacy-fallback.test.ts` sweeps every
catalogue entry × both `hasFullHeightUnder` readings × both settings and asserts the hazard set is
exactly these two named ids — so a new entry of that shape turns it red. It is written as the hazard
predicate rather than as *"every wall-family entry declares the map"*, which would restate the map
(ADR 0028 decision 4) and name the wrong population: the hazard is any entry sitting on a ceiling at
one setting only, not a fact about wall cabinets.

## 38. `resolveFinishesTheTierDoesNotOffer`'s `Set<DesignPlacement>` is membership by object identity

Found 2026-09-05 while closing wave 6Q-b.
`packages/configurator-domain/src/commands/set-whole-kitchen-settings.ts:114-123` collects the
placements that wear a finish the tier does not offer into `new Set(...)`, then tests membership with
`unoffered.has(placement)` while mapping over `applied.placements`. A `Set` of objects is keyed by
reference, not by `id`, so two placements that are `===`-aliased (the same object appearing twice in
`applied.placements`) would be rewritten twice on the map pass and counted once in `unoffered.size`.

**Unreachable today.** A document with two placement entries sharing one object can only arise from a
duplicate `id`, and `DUPLICATE_PLACEMENT_ID` refuses such a document at both seams the tier command can
be reached from — `assertDesignValidForCatalog` on load and `setWholeKitchenSettings`'s own guard —
before this function ever sees it.

**Logged rather than fixed** because the identity semantics are load-bearing and unstated: nothing in
the function or its name says membership is by reference, and
`resolveFinishesTheMaterialDoesNotOffer` one module over (`migrate-design.ts:567`) answers the same
question by calling a predicate per placement rather than building a `Set`, so the two authorities for
"does this placement wear an unoffered finish" disagree on how they'd behave if the refusal above ever
moved. Not scheduled.

## 39. `wearsAFinishTheMaterialDoesNotOffer` and `wearing` are duplicated verbatim, twice

Found 2026-09-05 while closing wave 6Q-b. The pair of helpers —
`wearsAFinishTheMaterialDoesNotOffer(placement, material)` (reads `placement.body.finish` and refuses
via `materialOffersFinish`) and `wearing(placement, finish)` (returns the placement with that finish
written into `body`) — appear byte-identical at `migrate-design.ts:587-597` and
`set-whole-kitchen-settings.ts:133-143`.

**Under this project's three-copy DRY threshold**, so not a violation on its own terms, and both
copies delegate to the single authority that matters: `materialOffersFinish`
(`packages/configurator-domain/src/materials.ts`), which is what ADR 0078 decision 1 declares "decided
in one place" and what stays true here — neither copy re-derives the offer rule, only the two small
wrappers around it are repeated.

**Logged so the count is visible before a third caller arrives.** `materials.ts`, beside
`materialOffersFinish`, is the extraction target the day a third module needs either helper. Not
scheduled.

## 40. Comments naming a schema-version number go stale silently, and the codebase has not been swept

Found 2026-09-05 while closing wave 6Q-b. `migrate-design.ts:214`'s comment read "not reached at
version 3, which is what M7 writes" while `CURRENT_SCHEMA_VERSION` (`migrate-design.ts:60`) had already
moved to **5** — fixed in this wave's diff, so the comment at that line is current as of this entry.

**The class of defect is the point, not this one instance.** A comment that spells out a specific
schema-version number is a claim that goes stale the moment `CURRENT_SCHEMA_VERSION` moves again, and
nothing enforces that a version bump revisits every comment naming the old one — this one was found by
inspection, not by a gate. The codebase has not been swept for other comments naming a schema version
number by literal value. Not scheduled; worth a grep for `version \d` / `schema_version` in comments
the next time `CURRENT_SCHEMA_VERSION` moves.

## 52. A resize or an insert carries the wall-end cap into the recorded map — RECORDED 2026-09-06, CLOSED 2026-09-07

**Closed on the direction ADR 0090's Amendment B addendum ruled, both halves.** The wall-end cap now
preserves the column's key — `toClippedExtent` in
`packages/configurator-domain/src/clip-empty-columns-at-wall-end.ts` changes `w` and the along-wall
coordinate and nothing else — and `CommandContext.columns` in
`apps/web/src/store/configurator-store.ts` hands `setWidth` and `insertBody` the **recorded** map.
The offer list and the width chips (`apps/web/src/panel/use-panel-view.ts`) follow that map, because
both run the very command they preview.

**The prerequisite the entry named was measured first and came back clean.** Nothing computes a
column key from a coordinate and looks it up in the published map. The two coordinate-derived keys
are `derivePlacementRecords`' `record.col`, which is only ever an **occupied** column's — and this
pass never clips one — and `toColumnExtent`'s key at load, which is derived from the **recorded**
`alongMm` and so is exactly the key a capped column now keeps. Every lookup into a map goes through
`record.col` or a void's `col` (`set-width.ts:328`, `insert-fit.ts:211`, `rebuild-resized-bodies.ts:66`),
and `recomputeVoids` copies `column.key` rather than re-deriving it. `findVacatedVoid` compares
`record.col === vacated.col` and falls back to geometry; neither reads the cap's output. Nothing in
`apps/web/src` or `packages/three-adapter` names a column key at all — picking and selection are by
placement and void **id**.

**The `COLUMN_MISMATCH` the addendum predicted was created by the key divergence and is gone with
it.** An insert into the capped opening itself is asserted to resolve.

**The reproduction is a test.** `apps/web/tests/store/wall-end-cap-and-the-recorded-map.test.ts` walks
the four steps below; before the fix it ended `recorded B|2670 w500` and it now ends
`recorded B|2720 w600`. The published face is asserted to stay bounded by the wall in the same file,
so a fix that removed the cap would not pass.

Original entry follows unedited.

## 52. A resize or an insert carries the wall-end cap into the recorded map — RECORDED 2026-09-06, DIRECTION RULED

**Introduced by wave 6J-d and closed only partly by it.** Direction ruled in
[ADR 0090](../decisions/0090-a-frozen-space-slides-with-its-run-and-follows-the-body-it-recorded.md)'s
Amendment B addendum; the wave itself is unscheduled.

ADR 0090 Amendment B rules that a room-derived cap bounds what the map **publishes** and never
rewrites what the document **records**. `setCabinetDepth` obeys it. `setWidth` and `insertBody` do
not: `CommandContext.columns` hands them the **published** map and their `effect.columns` replaces the
map whole, so the cap rides into the recorded face.

**Measured at `cf53e8e` plus the D1 fix**, on a recorded space flush to wall B's end in the 2920 mm
room:

```
at 600                     recorded B|2620 w600   published B|2.62 w600
after setCabinetDepth(700) recorded B|2720 w600   published B|2.67 w500   <- Amendment B working
after a delete on wall B   recorded B|2720 w600   published B|2.67 w500   <- fall-through arm, record survives
after resizing p0, wall A  recorded B|2670 w500   published B|2.67 w500   *** the record adopts the cap ***
```

A resize of an unrelated cabinet **on the other wall** costs the recorded space 100 mm, permanently and
silently — the document is schema-valid and `validateDesignForCatalog` reports nothing.

**It is new, not inherited.** At `e28ab25` the depth command slid no extent, so a far-end space was
never pushed past its wall and never capped; there was no loss on this path before this branch.

**What deciding it costs, and the direction already ruled.** ADR 0090's addendum refuses the two
options as posed and rules a third: the wall-end cap **preserves the column's key** (changing `w`,
`x`/`z` and nothing else), after which handing `setWidth` and `insertBody` the recorded map is clean —
the `COLUMN_MISMATCH` that made that option look expensive is created by the key divergence itself.
Safe because `clip-empty-columns-at-wall-end.ts` never clips an occupied column, so no `record.col` is
ever derived onto a capped key. Store-side reconciliation by matching is refused by name.

**What the wave must measure first**: whether anything computes a column key from a coordinate and
looks it up in the *published* map — picking, `findVacatedVoid`, the adapter's selection. That is the
one place `key = f(centre)` could still be load-bearing for a member-less column.

**It is [ADR 0088](../decisions/0088-a-depth-change-plans-against-the-frozen-extent-and-re-derives-only-the-depth.md)
decision 2's question a third time** — which map does a map-publishing command receive, and who owns
the reconciliation. It touches `setWidth` and `insertBody` rather than the depth track, so it is its
own wave and not 6J-d's.

## 64. The run-end panel is not checked against the end of wall A — CLOSED 2026-09-11 BY M7 WAVE 7D1b

**Closed in `f61c361` + corrective commit `85091cc`.** `runEndPanelSeatM(records, room)` now hides
the panel when its outer face would pass wall A's end and keeps it at equality, including the existing
touching tolerance; the earlier column veto remains. The room is threaded through the adapter and
`KitchenStage`, and ADR 0110 B3a's compensating 19 mm wall-A reserve is removed in the same wave.
QA at `85091cc` reported domain **4082**, three-adapter **3037**, web **2587**, with typecheck, lint
and whole-tree format clean. Full-tier logic review found no defect, and exact 390 × 844 and
1440 × 900 visual verification kept the seeded panel visibly present. The adapter test, rather than
the browser pass, establishes its unchanged seat at **3.510**. The coordinator's final frozen-tree
`pnpm ci:local` run exited **0**: format/lint/typecheck, all four package suites, Playwright, build,
boundary, lockfile and SCA passed, with no known vulnerabilities.

Original entry follows unedited.

## 64. The run-end panel is not checked against the end of wall A — ~~RECORDED 2026-09-11, LATENT, NO OWNER~~ **RULED 2026-09-11 (ADR 0045 Amendment A, "No panel when run hits wall"), AWAITING WAVE 7D1b**

Found by M7 wave 7D1's QA (finding Q1.1). `runEndPanelSeatM` (`run-end-panel.ts:90-100`) seats the
finished end 19 mm past the last wall-A base cabinet and vetoes it only for a body in its way; nothing
checks it against wall A's end, and no validator code covers it. **Nothing the product produces
reaches it** after ADR 0110 Amendment B3a: the shell's recorded space on wall A stops short by the
panel's footprint, and the seeded kitchen's run ends 60 mm before its wall with no recorded space
beyond. A stored document written through `PUT` with recorded space to the wall's end can: a base
cabinet there draws the panel past the wall.

**What deciding it would cost — and it is a product question.** When a customer's own run genuinely
reaches the wall, a real kitchen needs no finished end there (the wall closes the run, and the fitter
uses a filler strip). So the likely answer is a veto at the wall's end, not a mark — but that changes
what the scene shows and is the owner's to rule.

## 81. SEC-7E3a.1 — cookie fixation is harmless today and becomes durable read access once 7E3b lands — CLOSED 2026-09-23, SHIPPED IN M7 WAVE 7E3b

**CLOSED 2026-09-23 at the [7E3b close-out](../milestones/done/M7-room-and-presets.md#7e3b-close-out--2026-09-23).**
The owner's ruling *"Rotate on mint"* ([ADR 0114](../decisions/0114-a-visitor-is-a-host-only-httponly-secret-and-a-design-link-opens-only-in-its-own-browser.md)
Amendment H1, kept through Amendment H6's *"Web Lock + random"*) ships: every `POST /api/designs`
issues a fresh random value and moves the browser's rows to it, so a script-planted value owns
nothing after the next mint. QA's sabotage test (reuse restored) read the victim's design 10/10 —
confirming the fix is load-bearing — then went red 10/10 against the shipped code, as required by
plan criterion 6. Commits: plan + ADR 0114 Amendment H `239d87f` … review round 2 fixes `f1e4fc9`
(full list in the close-out).

### The finding, as recorded before it was closed

Found by M7 wave 7E3a's security review, 2026-09-23. A same-host script (e.g. through an XSS on
this origin) can plant a well-formed, non-`HttpOnly` visitor cookie value in a fresh browser; the
next mint adopts it under D1's reuse rule, and any subsequent save keeps it alive. Under 7E3a this is
harmless, because designs are still readable by id regardless of the cookie. **Once 7E3b gates a
design's read to its owning visitor hash, the planted value becomes durable read access** to
whatever designs later mint under it. **Must be decided before 7E3b ships**, one of: (a) record
acceptance with CSP enforcement (M8) as a named dependency, or (b) rotate the cookie value on every
mint rather than reusing it. Not blocking 7E3a or 7E3c. No owner yet; phase is 7E3b.

---

*Moved from `open.md` on 2026-12-25 (documentation clean-up): each entry's own text or index row already called it closed. Text unchanged.*

## 41. The sink, its bowl and its faucet do not follow the cabinet-depth setting — RULED 2026-09-07 ([ADR 0098](../decisions/0098-the-sink-is-centred-at-the-declared-depth-and-a-deeper-worktop-grows-behind-it.md)), **SHIPPED 2026-09-08**

**The owner ruled 2026-09-07:** *"It should be centered. And the gap should become bigger behind — so between the wall and the sink and faucet. Same principle as with hob."* [ADR 0098](../decisions/0098-the-sink-is-centred-at-the-declared-depth-and-a-deeper-worktop-grows-behind-it.md) declares `SINK_FRONT_CLEARANCE_MM = 110` — the centred value at 600 — and derives the seat from it, so the bowl's front clearance is 110 at every depth and the faucet's clearance to the wall goes 2 -> 22 mm at 600 and 52 -> 122 mm at 700. **It moves the shipped 600 mm kitchen forward by 20 mm**, deliberately, which is the one place it departs from ADR 0087; the wave's close-out must record that parity re-baseline rather than absorb it. This entry closes when that wave ships, not before. **Closed 2026-09-08.** The wave shipped: `SINK_FRONT_CLEARANCE_MM = 110` derived from `(620 - 400) / 2`,
`SINK_SEAT_OFFSET_M` derived like the hob's, and the hardcoded `az = 0.2` removed. Adversarial QA
measured it independently and the result is **stronger than the ruling asked for**: the front clearance
is exactly 110 mm at *every* integer depth from 490 to 1400 mm, not merely at the two the wave
measured, so the centring is a genuine relation rather than a constant fitted to two data points, and
`faucetToWallMm(d) = d - 578` holds exactly with the sign change at 578. The six re-baselined M1 parity
rows are each provably the 20 mm centring and nothing else, and the ledger is exact rather than a
tolerance — nudging the clearance to 111 turns parity red. The parity re-baseline this entry required
the wave to *record rather than absorb* is recorded in ADR 0098 and in the wave's commits
(`30b5e3d`, `0ff3faa`, `cd0e43c`). **The observation below is left unedited as the original report.**

Found 2026-09-05 while measuring the hob for
[ADR 0087](../decisions/0087-the-hob-holds-its-reach-and-a-deeper-worktop-grows-behind-it.md). **Same
class of defect, different fixture, and deliberately not decided by that record** — the owner ruled
on the hob and only the hob, and inventing the parallel ruling for a sink is the silent product
change this file exists to prevent.

**What was observed.** Build `base-sink` at both depths ADR 0056 declares and the entire sink
assembly is **byte-identical** at 600 and at 700 — `sink_rim_*`, `bowl_*`, `drain_*` and every
`faucet_*` mesh — while the worktop around it grows 50 mm forward and 50 mm back. Measured in the
body's own local frame, metres, `+z` towards the customer:

| Local `z` | at 600 | at 700 |
| --- | --- | --- |
| worktop back edge — the wall plane | −0.290 | −0.340 |
| `faucet_escutcheon` | −0.288 … −0.192 | −0.288 … −0.192 |
| sink aperture (`sink_rim_back` … `sink_rim_front`) | −0.200 … 0.200 | −0.200 … 0.200 |
| door front face | 0.298 | 0.348 |
| worktop front edge | 0.330 | 0.380 |

So at 600 the bowl's front rim is **130 mm** behind the worktop's front edge and the faucet stands
**2 mm** off the worktop's back edge; at 700 those become **180 mm** and **52 mm**.

**What is actually true in the code.** `baseCabinet`'s sink arm (`packages/three-adapter/src/
kitchen-parts.ts`) splits the counter around a fixed `0.70 × 0.36` aperture centred on the body
origin, and seats `builders["sink-faucet"]()` by setting **only** its `y` — its `z` stays at the
carcass centre. Nothing in the assembly reads `carcassFrontM` or `counterDepthM`, which is what
`OVEN_FORWARD_OFFSET_M`, `MICROWAVE_FORWARD_OFFSET_M` and `HOOD_SEAT_OFFSET_M` all do.

**It is not a geometry defect and no gate is wrong to be green.** Nothing intersects, nothing
floats, no wall is crossed, and the body's finished depth is its worktop's at both depths
(`baseFinishedDepthMm`, 620 / 720) — so `cabinet-depth-sweep.parity.test.ts`,
`room-composition.parity.test.ts` and `occupied-depth.parity.test.ts` are all correct to pass. The
sink also stays a constant 20 mm rear of its worktop's centre at both depths, which is a **coherent
rule** — "a sink is centred in its worktop" — and may well be the right one.

**Why it still needs an answer.** The owner's reason for the hob ruling was reach: *"when you cook
you should use easy the back hob circles in same way as it was 600 mm worktop"*. A bowl 50 mm further
away and a tap 50 mm further back are the same argument on the fixture a customer leans over most.
Three shapes, and only the owner can choose:

- **Front-aligned, like the hob and the hood** — the aperture holds a constant clearance to the
  worktop's front edge and the added depth appears behind the tap. Consistent with ADR 0087 and
  ADR 0039; costs the tap its position hard against the back edge, which is where a tap normally
  goes.
- **Centred in the worktop** — what ships today. Splits the 100 mm evenly; the bowl loses 25 mm of
  reach and the tap gains 25 mm of counter behind it.
- **Rear-aligned** — the tap holds its 2 mm to the back edge and all 100 mm appears in **front** of
  the bowl. Physically what a plumber would do, and the worst of the three for reach.

**What deciding it would cost.** One wave in `packages/three-adapter` only, the shape of wave 6U: the
aperture's and the faucet's seats become derived from the depth-parameterised locals instead of the
body origin, with a sweep over ADR 0056's declared depths asserting the chosen relation at both. No
domain declaration moves (the body finishes at its worktop either way), no stored field changes and
no migration is owed, for the reason ADR 0087 decision 5 gives for the hob. **Reachable today** —
`p0` is the shipped 800 mm sink base and the depth control shipped in wave 6K.

## 90. SEC-7E3b.3 — the rotation `UPDATE` has no rate limit — FOUND 2026-09-23, DEFERRED TO M8

**Found by M7 wave 7E3b's security review** (SEC-7E3b.3 at the
[7E3b close-out](../milestones/done/M7-room-and-presets.md#7e3b-close-out--2026-09-23)). Every mint issues
one `UPDATE designs SET visitor_hash = …` unconditionally; nothing bounds how often one caller can
trigger it. ADR 0114 decision 7 already names M8's limiter and WAF scope as the control for mint
abuse generally; this is that same gap, named for the rotation write specifically rather than built
here. No owner yet; phase is M8.

**Closed 2026-10-09 by wave 8F:** a rotation happens only in a mint the limiter passed ([ADR 0155](../decisions/0155-the-mint-asks-a-keyed-per-day-per-network-limiter-first-and-refuses-what-it-cannot-judge-the-owner-names-the-network-source-and-a-destructive-mutant-never-touches-a-database.md), decision 6; the plan's *8F, the records*).

## 94. AC6's mirror-equivariance property ran on arbitrary U documents, not generated U kitchens — FOUND 2026-09-29, CLOSED 2026-09-29 (M7B wave U2)

**Found by M7B wave U1's logic review** (R1.3; `docs/milestones/done/M7B-u-shaped-rooms.md`, U1 acceptance
criterion 6 and *U1 close-out*). The property (1000 runs, `mirrorUDesign` reviewed, sabotage both ways
confirmed) exercised arbitrary U documents and a restated fixture rather than designs
`generateKitchen` actually produces for a U shell. This is not a defect in what shipped — U1 has no
generator arm for a U yet — but the property should be re-run against real generated U shells once
one exists. **Owed to wave U2's acceptance criterion A2**, not open-ended.

**CLOSED 2026-09-29 — discharged by M7B wave U2.** AC6's mirror property now runs on real
`buildUShellDesign` outputs through `mirrorUDesign`, 200 samples plus about 80 boundary rooms, zero
findings, voids mirroring as predicted (`docs/milestones/done/M7B-u-shaped-rooms.md`, *U2 close-out*). No
further action owed.

## 114. Two e2e helpers break on the generated top row — FOUND 2026-10-02 BY C3 S1's QA — CLOSED 2026-10-06, FIXED IN `fecd430` (CE S1)

**Read by QA, not run [relayed].** (1) `apps/web/tests/e2e/support/qa-u5-cutaway.ts:101, :145, :233`: wall
B's top-row openings in the U 3000 fixture drop from three to one, and the taps aim at the wall's middle and
expect a void. (2) `apps/web/tests/e2e/support/u-gate-journeys.ts:498-503, :520-531`: `toEqual([hood])` now
gets the hood and a wall cabinet, and `find` returns the generated top over the hood. Both follow from
`02b1c7b` and are owed to M7C wave CE, which restates what earlier waves moved. Not re-read by the scribe.

## 121. F1 — `scripts/gates/boundary.sh` matches a driver import on one line only — FOUND 2026-10-07 BY M8 8B's QA — CLOSED 2026-10-08 BY M8 WAVE 8D3 (`b5aed77` … `be4ffe2`)

**Closed 2026-10-08 by wave 8D3** (*8D3 as closed* in the M8 plan): the gate reads every import form and
eight extensions, checks manifests, and has a fixture test; it runs at pre-commit and in `pnpm check`.
Follow-ups are 136 to 138. The entry below is kept as found.

**Source [doc, `docs/milestones/M8-review-contact-success.md`, 8B adjudication of QA, F1].** The architecture
gate matches a Postgres-driver import on one line, so a Prettier-wrapped import or a dynamic import outside
`packages/persistence` passes it. It predates wave 8B and is not in its files. **Owner:** the coordinator,
under `docs/best-practices/ci-and-local-gates.md`. **Trigger:** before wave 8E adds persistence code.

## 125. Three e2e specs fail under `CI=1` and nobody has investigated them — FOUND 2026-10-07 BY M8 8A S1, TRIAGE BEFORE 8F — TRIAGED 2026-10-09, CLOSED; RESIDUE IS 161, THE DEFECT IS 89

**Source [doc, M8 plan, *8A figures* S1 row B ii].** A full e2e run with `CI=1` (a build and `next start`)
gave 619 passed, 3 failed, 2 skipped: `qa-7e3b-s6-lock.adversarial.e2e.spec.ts:112` (rounds 1 and 5) and
`qa-7e3b-s6-two-tab-convergence.adversarial.desktop.e2e.spec.ts:21` (round 2 of 3; *"did not open with
canWrite: true"*; **annotated 2026-10-08: that desktop spec file was deleted in the tests-review fix-up (row E1), the
mobile project's rounds carry the race [relayed]; Glob finds no such file**). Backlog 117 (the remote test database dropping connections) does not mention them, so this
is a separate entry; whether they are the same family is unknown. **Owner:** the coordinator. **Trigger:**
wave 8F is not dispatched until each has been re-run alone and recorded as a flake, a test fault or a defect
(plan, 8F S0, item 5).

**A fourth, 2026-10-08 (QA10, M8 wave 8D's QA) [QA-run, relayed].** `top-bar-back…desktop:179` (the Control/Meta
click) failed once under `CI=1` on a 5 s URL wait and passed 4 of 4 on repeat. A pre-existing desktop spec, not
8D's; classified test-fidelity. It joins the three above for the 8F S0 triage.

**TRIAGED 2026-10-09 [QA-run by the agent `m8-e2e-triage` at `af55c16`, relayed; raw logs and traces are in the session scratchpad, not
in the repo].** *Method:* CI's own step (`CI=1 … playwright test <file> --project=<mobile|desktop>`, a build and `next start`), each spec
alone, 42 invocations, about 45 minutes; config retries is 0. The trigger above (*"not dispatched until each has been re-run alone and
recorded as a flake, a test fault or a defect"*) is **met as a recording**. Whether the measured defect holds 8F is **put to the owner**;
the coordinator proceeds with 8F's planning meanwhile, on the owner's standing instruction of 2026-10-09 (his words: *"if any blockers
just skip that part and do next one till I will come and will decide"* [relayed]).

- **"round N/10: two tabs … converge on the lock"** (`qa-7e3b-s6-two-tab-convergence.adversarial.e2e.spec.ts`, mobile): 250 rounds, 13
  failed. Alone 0 of 100; one worker 0 of 40; eight workers x10 12 of 100; in the whole suite 1 of 10. **Class: a product DEFECT**, the
  race backlog 89 already records (the save-versus-rotation residual of ADR 0114 H1/H6), now measured. The measurement, the customer
  effect and the proposed fixes are written in 89.
- **"release timing, round N"** (`qa-7e3b-s6-lock.adversarial.e2e.spec.ts`, mobile): 144 rounds, 0 failed here. Classed the same race
  [inferred from the 2026-10-07 log's signature: it failed at `:134` after `:132` passed]; **not reproduced**. The lock spec's other
  four tests: 24 runs each, 0 failed, and no failure was ever recorded.
- **"a Control/Meta click opens Step 1 in a new tab"** (`top-bar-back.qa-m7c-c1-s3.adversarial.desktop.e2e.spec.ts`): 24 runs, 7
  failed (alone 6 of 10; eight workers 1 of 10; one worker x3 0 of 3). **Class: a TEST FAULT.** The product is right: the new tab did
  one GET, 200, and its screenshot shows Step 1 filled in. The assertion `expect(opened).toHaveURL(...)` at `:194` times out with
  `Received: ""` [cause inferred from `playwright-core` 1.62.1's source: its pre-check waits while the frame has a pending document].
  Proposed smallest fix, **not applied and not tested:** poll `opened.url()` for the expected URL. Now entry 161.
- **The deleted desktop two-tab file** (`qa-7e3b-s6-two-tab-convergence.adversarial.desktop.e2e.spec.ts`, 31 lines, 3 rounds of
  `runOneTwoTabRound`) was deleted in `ee834b6` (tests review E1) as a duplicate with no viewport branch [the agent ran git]; the
  mobile file's 10 rounds and the lock spec's 6 release-timing rounds cover it.
- **The whole e2e suite under `CI=1`, eight workers, once**, split by project and shard: 677 tests, 676 passed, 1 failed, 0 skipped
  (desktop 193 of 193; mobile shard 1 of 2: 242 of 243; mobile 2 of 2: 241 of 241). The one failure is two-tab round 10/10, the same
  trace pattern. **Nothing failed outside the four named.**
- *Not established:* the lock spec's own failure (its class rests on the old log's signature); behaviour on a real CI runner; why the
  top-bar test fails 6 of 10 alone and 0 of 3 repeated at one worker; in 4 of 13 traces the recorded PUT end precedes the POST end
  although the jar still ends stale. The tree was clean and port 4320 free afterwards; no file changed.

**Closed by this triage;** the residue is 161 (the test fault's fix and the fidelity note), and the defect stays in 89.

## 147. `e2e-shard-budget` fails at `ee834b6`, and the pre-push hook runs it — FOUND 2026-10-08 BY THE COORDINATOR'S `ci:local` — CLOSED 2026-10-08, FIXED IN `8aba717` (option 1)

**Closed 2026-10-08 [relayed by the coordinator, who ran the commands].** The owner, verbatim: *"ok do option 1, split the file"*.
`8aba717` split `room-desktop-line.desktop.e2e.spec.ts` (69 tests) into `room-desktop-line.criteria-03.desktop.e2e.spec.ts` (2),
`room-desktop-line.criteria-04-10.desktop.e2e.spec.ts` (37) and `room-desktop-line.criteria-12-17.desktop.e2e.spec.ts` (30), with the
shared helpers in `apps/web/tests/e2e/support/room-desktop-line.ts`; a move, not a rewrite (QA found the 193 desktop titles
identical). Desktop shards of 3 are now 65 / 67 / 61 against the ceiling of 70 (`e2e-shard-budget.mjs` exit 0); mobile unchanged at
82 / 89 / 73 / 81 / 97 / 63. `pnpm ci:local` at `8aba717`: all gates green. The residue is entry 153. The text below is the entry as
first written and is kept as history.

**Source [coordinator-run, `pnpm ci:local` at `ee834b6`; `docs/archive/TESTS_REVIEW.md`, *Progress*].** The tests-review fix-up deleted three
desktop e2e spec files (6 tests), which moved Playwright's split, because a file is never divided across shards
(`scripts/gates/e2e-shard-budget.mjs`, `RATCHETED_CEILINGS`). Desktop shards of 3 now hold 132 / 0 / 61 tests against a
ceiling of 70. `room-desktop-line.desktop.e2e.spec.ts` holds 69 of the 193 desktop tests. **Measured by the coordinator** with
`playwright test --list --shard` [relayed]:

| Desktop shards | Tests per shard |
| --- | --- |
| 4 | 52 / 80 / 40 / 21 |
| 5 | 39 / 93 / 0 / 40 / 21 |
| 6 | 33 / 99 / 0 / 0 / 40 / 21 |
| 7 | 28 / 34 / 70 / 0 / 10 / 30 / 21 |

Only 7 fits. **Options put to the owner, undecided:** (1) split `room-desktop-line.desktop.e2e.spec.ts` (the coordinator's
recommendation, and what the gate's own comment asks for); (2) raise desktop to 7 shards in `ci.yml` and in the gate; (3)
restore the deleted specs. **The pre-push hook runs this gate, so the branch cannot be pushed until this is decided.**
Related: entry 106 (desktop shard 2 of 3 sat at exactly its 70-test budget). **Owner:** the owner.

## 148. A metres field and a dangling separator (`3,` `3.` `,5` `.45`): refuse, or read as 3000 / 3000 / 500 / 450 mm? — FOUND 2026-10-08 BY THE TESTS REVIEW — CLOSED 2026-10-08, RULED BY THE OWNER AND PINNED IN `eaef634`

**Closed 2026-10-08 [relayed by the coordinator, who read the source; QA confirmed by mutation].** Asked the question, the owner
answered, verbatim: *"is now milimiters so no separator should be accepted"*. The customer's length fields already refuse any
separator (`parse-millimetres.ts`, `/^[0-9]+$/`, `notDigits`, ADR 0126); `parse-metres.ts` is only the URL wire-form reader and
refuses all four forms. **The coordinator's reading, not the owner's:** the either-answer tests concerned the URL reader. `eaef634`
pins the four forms as `refusal("notANumber")` and in the `notDigits` table, red under mutation [QA's recorded runs]. The open
question that remains is entry 154. The text below is the entry as first written and is kept as history.

**Source [doc, `docs/archive/TESTS_REVIEW.md` line 285; the architect's reading, relayed].** No decision record rules on it. Four
tests in `parse-metres` accept either answer (`expectRefusedOrExactly`), so they cannot tell the two behaviours apart; the
review's mutation turned the parser's pattern from `\d+` to `\d*` and the four stayed green. **The architect did not read
the parser: which answer is today's behaviour is unverified.** The same file's tests `refuses ","` and `refuses "."` went red
under that mutation [doc, same row], which suggests a lone separator is refused; that is an inference and does not decide
`3,`. **Owner:** the owner (a product question first).

## 153. The desktop e2e ceiling is still 70 with a largest shard of 67, and the gate script's comment is stale — RECORDED 2026-10-08, AFTER `8aba717` — CLOSED 2026-10-08, FIXED IN `18283a8`

**Closed 2026-10-08 [relayed by the coordinator, who ran the gate].** `RATCHETED_CEILINGS.desktop` went from 70 to 67 in
`scripts/gates/e2e-shard-budget.mjs`, with its comment rewritten (no single desktop file is over budget; the largest shard is 67
against a derived budget of 66 because a shard is whole files; the ceiling only comes down). Its own test asserts 67, and three
test comments now point at the split spec files. The developer's run showed the gate failing at 66 naming shard 2. The entry
cannot be deleted from `RATCHETED_CEILINGS` until the derived budget is enough. `pnpm ci:local` at `18283a8`: all gates green. The
text below is the entry as first written, kept as history.

**Source [relayed by the coordinator, who ran the gate].** After the split (entry 147) the largest desktop shard is 67. The
derived budget is 66, so `RATCHETED_CEILINGS.desktop` (70) could come down to 67 but not be removed. Lowering it is the
owner's call. The comment above that constant in `scripts/gates/e2e-shard-budget.mjs` still names the deleted file and the
figure 69; it is code and has not been edited. Three test files also still name the deleted spec in comments
(`qa-7l-suggestion-card-is-the-chip.adversarial.dom.test.ts`, `u-gate.e2e.spec.ts`,
`qa-m7c-c1-footer-centring.adversarial.desktop.e2e.spec.ts`). **Owner:** the owner for the ceiling; the next developer
dispatch for the comments.

## 160. The mail adapter's answer mapping moves to its own module — RECORDED 2026-10-09 AT M8 8J's CLOSE — CLOSED 2026-10-17 BY 8J2

**Source [the plan's 8J, *the three reviews*, JC-R1.8].** `resend-mail-sender.ts` (231 lines) does request building, the timeout race and
the answer mapping with body parsing. A move now costs a re-read and three source scans' lists for no behaviour. **Owner:** whoever next
changes the file. **Trigger:** a second adapter, or the file's next change of behaviour.

**Closed 2026-10-17.** The trigger fired: wave 8J2 (planned as 8N) replaced the Resend adapter with a Gmail SMTP one, whose answer
table is its own module, `apps/web/src/lib/server/mail/smtp-answer.ts` [src: the file exists; S1 `b51899a6`, commit subject]. The Resend
adapter was deleted (`fb15fa08`). [ADR 0164](../decisions/0164-the-shops-notice-leaves-through-gmail-smtp-by-nodemailer-behind-the-unchanged-port-and-the-stored-mark-is-the-only-guard-against-a-second-notice.md) decision 5.

## 161. The Control/Meta-click spec's URL wait is a test fault, and the two-tab helpers hide the status of a lockout — RECORDED 2026-10-09 BY THE TRIAGE OF 125 — CLOSED 2026-10-09, FIXED IN `c5432da`

**Source [QA-run by `m8-e2e-triage` at `af55c16`, relayed; see 125].** (1) `top-bar-back.qa-m7c-c1-s3.adversarial.desktop.e2e.spec.ts:194`:
`expect(opened).toHaveURL(...)` times out with `Received: ""` although the product is right (7 failures in 24 runs). Smallest fix
proposed: poll `opened.url()` for the expected URL. (2) A test-fidelity note: `canWriteDesign`
(`tests/e2e/support/two-tab-convergence.ts`) and `canWrite` (the lock spec, about `:103-109`) return false for any non-200, so a 404
lockout reads the same as a 5xx; the status belongs in the failure reason. **Closed 2026-10-09: both fixed in `c5432da` (the two e2e test
faults, before wave 8F), one combined reviewer approved** [coordinator ran `git log`; relayed].

## 168. A design returned to by Back or Forward is shown from the page's kept copy, older than the stored one, and as saved — FOUND 2026-10-10 BY M8 8G's QA (C2-1); A WAVE OF ITS OWN BEFORE 8T's GATE — CLOSED 2026-10-12 BY M8 WAVE 8K2 (`5f0d93f6` … `7d282603`)

**Closed 2026-10-12 [scribe, from the plan's *8K2 as closed* and ADR 0158; the scribe ran nothing].** Both halves shipped: the probe's answer taken whole (K2.2) and the write the tab holds handed to a load in all four states (K2.3, with GL-R4.1 and the write in flight). QA's two tests pass unmarked in the whole e2e under `CI=1`: 793 passed, 0 failed, 0 skipped, 10.1 minutes [coordinator-ran, `18caaea4`]. **What stays:** item (2) of the entry below (*the same for the page's three steps*) was withdrawn (K2.6); the review's own case is L2 and 8L's criterion 14. The push waits on Q42 (backlog 182). The entry below is the original, kept.

**Source [QA-run on a built server, with no limit met; `qa-8g-pass-c2-report.md`, session scratchpad; the plan's 8G, *pass C's finding C2-1, ruled*].**
Step 1 makes design A; one edit is saved (`200`, revision 3); Back; one press makes a second design B; browser Back twice returns to A's address in the
same document with no request for A's page (the router's own copy): **the screen shows A without the edit, status idle (saved)**, while the stored design
holds it. The next edit is sent with `x-expected-revision: 2` and answered `409`; the screen says `conflict`. Nothing is overwritten unless the customer
presses *overwrite*, which writes the screen's copy and **drops the earlier edit**. *Cause [src, not varied]:* `HydrateAndConfigure` replaces the store
whenever it holds another design id with the page's props, and on a Back traversal those are the router's kept copy; `HydrateAndReview` already guards
this for one design (`hydrate-and-review.tsx:21`) and the editor has no such guard across two. **It is older than 8G** (nothing in 8G made it) and **not
Q35's family** (an older *page*, not an older *cookie*). **The rule for the wave, the architect's:** *a design's page shown again by Back or Forward never
shows a copy older than the one stored.* The review already holds that for one design. The editor already asks the server for the design after it loads
(its write-access probe), and that answer carries the stored copy and its revision. **Where the screen holds no unsaved edit and that answer is newer, the
screen takes it.** With an unsaved edit, the conflict's own path as today. **Its items:** (1) the rule above in the editor's load, with QA's two tests going
red and their marks removed; (2) the same for the page's three steps; (3) a trace that a write still in flight when its design is loaded again ends on the
stored copy; (4) that no extra request is made on a first load. *It stops if* the probe's answer cannot be told newer from older without a second
request. **QA's two tests**, in `qa-8g-leave-while-waiting.adversarial.e2e.spec.ts`, are **marked expected to fail with this number as the reason**
(`18a9f319`); they run on every run and go red the day the defect is fixed, until the mark is removed. *Tier:* Full. **Owner:** the architect's wave; before
8T's gate; the owner is told.

**GL-R4.1, in the same entry [reviewer, logic, `a72c3a82`; the coordinator's classing, to be confirmed by the architect when that wave is planned].** The
same stale-page path exists for a failure's backoff, which the ruling left out by name: while design A's save keeps failing (its pending write re-armed
every half second to eight), the customer makes a second design and comes Back to A without a full load. A is shown from the page's copy as saved, with no
sentence; with an edit, `scheduleSave` clears the backoff and replaces the pending write with the screen's state, so the earlier edit is never sent and never
shown as unsaved. It is 7E's rule, not made by 8G, and narrow (A's saves must fail for the many seconds it takes to open B while B's mint and first save
succeed) [inf: read, not run]. *Smallest fix:* adopt any pending write of the design, not only one with a time (`save-coalescer.ts:242`). *Trigger:* a
`conflict` or a customer's report after Back from a second design; otherwise it travels with this entry.

## 169. The coalescer's two long functions and its one invariant kept in four places — RECORDED 2026-10-10 AT M8 8G's CLOSE — CLOSED 2026-10-12 BY M8 WAVE 8K2 S2 (`7b16568a`)

**Closed [plan, relayed]:** the queue holds one wait (timer and the limit's time together); `scheduleSave` and `holdWriteForLimit` were 15 lines each as built at `7b16568a`. `holdWriteForLimit` was edited again in `7d282603` (one clock reading); its length now was not re-read by the scribe. The entry below is the original.

**Source [clean-code GC-R3.10; the plan's 8G, *the second pass*].** `save-coalescer.ts`: `holdWriteForLimit` is 22 lines and `scheduleSave` 32 (the limit is
20); and the queue's wait is two fields, `retryTimer` and `resumesAtMs`, whose invariant (*one timer, never both*) is kept by hand in four places. The reviewer's
fix: extract the status report and the timer arming, and carry one `wait: { timer; resumesAtMs } | null` per queue. **Owner:** the next developer who touches
that module. **Trigger:** its next change of behaviour.

## 263. Frame 1E mock-up deviations: no count line, no price or chips on the cards — RECORDED 2026-10-18 AT M8C CLOSE-OUT; RESOLVED BY DECISION 2026-10-18 (v2 MOCKUP); DELIVERY IN M8D W1

**Evidence [relayed, not re-read].** The shipped preset cards (P8) omit the count line and the price and chips that the 1E mock-up shows. **Trigger:** the owner reviews 1E against the mock-up. **Owner:** unassigned.

**Resolution [doc: M8D plan §6, §12 and ADR 0104 Amendment G; nothing built or run by the scribe].** The owner's v2 mockup replaces frame 1E: its card has the image, the name, an optional adjusted note and one button, with no price, counts or chips (*"Fără preț, chipuri sau „Folosește""*). The shipped cards' omission is therefore the specified design, not a deviation, and the card is reworked to v2's column layout in M8D wave W1 (`docs/milestones/M8D-preset-screens-to-mockup.md`). The entry stays in this file, not `resolved.md`, until W1 ships (resolved.md holds only what is fixed and shipped); move it then. **Owner:** M8D.

## 290. A name made only of tabs, no-break spaces or zero-width characters shows blank instead of falling back to the reference — RECORDED 2026-10-27 (COORDINATOR-RELAYED FROM THE M10 S4 REVIEW); INFO

**Observed (coordinator, relayed; the scribe ran nothing).** The digest's customer-name expression `nullif(btrim(a.name), '')` strips only U+0020, so a name consisting of tabs, NBSP or zero-width characters survives as non-empty and shows blank instead of falling back to the request reference. **Cost of deciding:** a stricter blank test in the statement (or a name rule at write time), with one fixture row. **Owner:** unassigned (lane S, `kitchen-change-statements.ts`).

**RESOLVED 2026-11-11 by the K4 wave (commit `79036b28`) [coordinator's report, verified by the coordinator against code and tests; the scribe ran nothing].** K4's QA found the bidi-only-name case and the fix gives the digest a name fallback for blank-looking names; the same wave made a malformed row skip instead of aborting the digest.

## 340. ADR number 0195 is used twice: main's open-fronts record and the unmerged M17 branch's record — RECORDED 2026-12-11 (documentation cleanup)

**What.** Main holds [ADR 0195](../decisions/0195-the-open-fronts-view-opens-cabinets-by-their-own-mechanism-and-never-touches-the-design.md) (open-fronts view, PR #25). The branch `m17-move-over-the-corner` (12 commits ahead of main; "built, audited and gated on the branch; the close waits on push and merge", coordinator, relayed) carries its own ADR numbered 0195. **Wanted.** Whoever merges M17 renumbers its ADR (next free number is 0196 at this date), repoints every citation in that branch's code comments, tests and plan, and adds its row to `decisions/README.md`. Main's 0195 keeps its number: it is already merged. M17's plan is not on this branch and was not read. **Owner:** the person who merges M17.

**Dated note, 2026-12-11 (platform planning): 0196 is reserved for M17.** The platform records written on branch `claude/white-label-multi-org-eab8d1` start at **0197** ([ADR 0197](../decisions/0197-the-platform-is-one-shared-schema-of-organizations-isolated-by-row-level-security-org-1-is-the-consumer-platform-and-lemnaria-is-its-own-organization.md), [ADR 0198](../decisions/0198-a-marketplace-send-copies-the-design-into-the-manufacturers-organization-and-the-consumer-keeps-only-an-estimate-that-names-what-is-unpriced.md)), so M17's renumbered record takes **0196** whichever branch merges first. Nothing else may take 0196.

**Resolved 2026-12-11:** M17 merged as PR #26 with its record renumbered to 0196 (merge commit `17d0235d` on its branch); main's 0195 (open-fronts) is unchanged. Move to `resolved.md` at the next backlog sweep.
