# ADR 0191 — A selected cabinet moves by swapping its column with the neighbour, and extends into an adjacent empty space

Status: **Accepted, owner ruling 2026-12-04** (Q1, Q2, Q8, Q9; relayed by the coordinator). Q3 to Q7 are coordinator
decisions under the owner's direction to proceed; see *Owner answers*. Drafted as *Proposed* the same day.
**Supersedes:** DEVELOPMENT-SPEC §13.1's *Reorder (Mută la stânga/dreapta) removed* row, and ADR 0003 §2's retired
*Reorder* row and its Alternatives #2. These apply to the explicit one-step column swap only. Drag-to-reorder stays
retired. Both records carry a dated supersession note pointing here.
**Superseded in part, 2026-12-08** by [ADR 0196](0196-a-move-toward-a-corner-jumps-over-it-and-swaps-the-column-with-the-same-width-column-past-the-corner.md)
(Proposed; owner request and rulings of 2026-12-08). A move toward a corner now jumps over it. See the dated note at the
end of this record.
Date: 2026-12-04
Type: Decision. It reopens a rejected direction, by owner request.
Milestone: M15 ([`milestones/M15-cabinet-move-and-extend.md`](../milestones/M15-cabinet-move-and-extend.md)); backlog 321

**Evidence tiers:** *[doc]* a quotation from this repository, with its location; *[src]* read in the source on
2026-12-04, at the branch `claude/plan-321-cabinet-move-extend` (HEAD `7afc16e6`); *[inf]* an inference by the architect,
with what would falsify it.

## Context

The owner asked on 2026-12-04, verbatim: *"need in the configurator on selecting a cabinet need to add 2 action move
left/right and fill the space near to it. From moks on desktop B2 on mobile M3, now this can break someting and need to
read the decission first or maybe plan this change first like is done in the workflow"*. The design page is
`docs/design/mockups/Configurare actiuni dulap.dc.html`.

On that page, line 120 records the choice *"Ales (04.12): B pe desktop, plus secțiunea „Poziție” din C în panou … pe
mobil, C în foaia de jos, cu previzualizarea din B2 (M1–M3)"* [doc]. Line 121 states the shared rules: a move is a swap
with the immediate neighbour, cabinet or gap, whatever the widths. Corner cabinets do not move. The wall cabinets do
not move with the base, *"deci la lățimi diferite rândurile nu mai sunt aliniate pe verticală"*. The same line flags
the conflict itself: *"specificația de dezvoltare (§13.1) notează mutarea la stânga/dreapta ca respinsă; această
pagină reia decizia"* [doc].

## Sweep of the records this touches

| Record | What it says | How it is settled here |
| --- | --- | --- |
| DEVELOPMENT-SPEC §13.1, *Reorder (Mută la stânga/dreapta) removed* (line 605) | Reorder is only well defined at a shared width; at other widths it breaks vertical alignment or drags in the neighbour-slack calculation. *"The rule stands; its stated bonus does not"*, superseded by ADR 0031 and ADR 0046. | **Superseded (owner, 2026-12-04, Q1).** Decision 1 is defined at any width without breaking alignment, because the unit it moves is the column. The slack calculation does not arise: nothing is resized. |
| ADR 0003 §2, *Reorder / drag-to-reorder* retired; Alternatives #2 | Reorder breaks alignment and destabilises column identity. | **Superseded for the explicit swap only (owner, 2026-12-04, Q1).** Drag-to-reorder stays retired. Column identity is stable within a command, which is all the void model needs (§3.2 as amended by ADR 0031 and ADR 0046). |
| ADR 0003 §2, *Cross-wall bigint occupancy collision scanning* | Retired because *"with fixed columns, no reorder and no packing, two placements cannot be moved into each other"*. | **Kept retired.** A swap stays on one wall, never crosses a corner, and conserves the union of the two extents (decision 2), so nothing is moved into anything. Decision 3's overlap precondition is what makes that true. |
| DEVELOPMENT-SPEC §13.2, *Auto-shifting a whole run* | Rejected, because positions carry meaning. *"If wanted, it must be an explicit named action."* | **Respected.** A move is the explicit named action, and it touches two columns only. Nothing else slides. |
| DEVELOPMENT-SPEC §5.1 and §13.1, *Undo removed*; ADR 0003 *Undo / redo* | Deletion is final, and undo contradicts the merging-span model. | **Unchanged.** Frame C2's *Anulează* is not adopted (Q5, coordinator decision). |
| Backlog 4 (resolved), last paragraph | *"Column reordering (Mută la stânga/dreapta) is not needed for this… §13.2's rejection stands unless a new reason appears."* | **The new reason is the owner's request of 2026-12-04.** Backlog 4's per-level width finding still holds. |
| ADR 0031 rule 1; ADR 0035 decision 6 | A width edit moves the whole column, and a column is one width at every level except the hood. | **Followed.** A move moves whole columns (decision 1), and *Extinde* is a column-scoped `setWidth` (decision 5). |
| ADR 0122 decision 4; ADR 0166 decision 5; backlog 12; ADR 0031 *per-level* alternative | There is one along-wall extent per column. Per-level independence is a model change the size of M2. | **Not built.** The mockup's *"wall cabinets stay in place"* at unequal widths needs exactly that model change. The owner chose whole-column moves instead (Q2), so this stays ADR 0122 decision 4's trigger. |
| ADR 0166 decisions 1 and 6 | Adjacent agreeing member-less columns merge whatever their total. The merge declines a span standing over another column (F2). | **Followed.** After a move the map is re-merged by the existing rule. Decision 3 borrows F2's geometry for its own precondition. |
| ADR 0049; ADR 0035 decision 3 | A fixed-width cabinet shows its width section disabled. A width is discrete when every range is degenerate. | **Unchanged.** *Extinde* is absent (not disabled) on such a column, as the mockup's B2 note states (line 68). The *Lățime* section still shows its disabled chip. |
| ADR 0110 *alternative D*, U3b AC5, ADR 0166 decision 4 | Generation writes only through the editor's commands, and no generation-only parameter exists. | **Respected.** Decision 6's optional side is an editor parameter that generation never passes. Generated output stays byte-identical **through W1 and W2** (M15 AC-P3, against W0b's digest). **M15 W2b changes generated output by a separate owner ruling** (ADR 0167 Amendment C), and AC-G5 governs from there. |

## Decisions

1. **A move swaps the selected body's column with the adjacent column on the same wall**, in the direction asked.
   - Every member of both columns moves: base, wall and top rows, and a hood, which travels with the hob beneath it.
   - The neighbour may be occupied, or empty at every level (a "gap", including a merged one wider than 800 mm).
   - The widths may differ.
   - A body selected in any row moves its whole column. This mirrors ADR 0031 rule 1 for width.
2. **A move translates bodies and rebuilds nothing.**
   - Each member of the lower-along column moves by the higher-along column's width, and each member of the
     higher-along column by minus the lower-along column's width. Only `alongMm` changes on any placement.
   - A column's width is its extent read from the members' stored millimetres (`resolveColumnExtent`), or the frozen
     extent for a member-less column. It is never `Column.w`, which is the minimum over members and goes stale after a
     delete (`plan-width-funding.ts:164-167` [src]).
   - Each column's frozen extent (`regions`, `top`, `d`, `ry`) moves with it under its new key.
   - The union of the two extents is unchanged.
   - Translating instead of rebuilding keeps every body's build id, width, height, finish and handle, so the price does
     not change. Rebuilding would migrate a seeded body's frame through its §7 equivalent: a seeded base recorded at
     820 mm is written back at 860 mm on its first rebuild (ADR 0031 dated note, 2026-10-08) [doc]. It would also lose
     ADR 0089's per-chain offsets on walls B and C at depth 700 [inf: falsified if every column's members share one
     `alongMm` at every depth].
3. **A move is refused, with a reason, in each of these cases:**
   - **No neighbour.** The column is at the wall end, or the neighbour is on another wall.
   - **Corner on this side.** The neighbour holds a structural member (`StructuralReason = "corner"`,
     `void-engine.ts:73` [src]). The corner's own column is never offered a move: §11 row 16, §13.1 *Corners are
     structural*.
   - **Columns not aligned.** Any third column on the same wall overlaps the union of the two extents. This covers:
     - backlog 4's 800 mm base under two 400 mm uppers (three columns [doc]);
     - a wall-only column over the corner leg (§11 row 18);
     - the U corner's upper row (ADR 0166 decision 6).
   - **A hood would overlap a neighbour** (coordinator decision, 2026-12-04, `MOVE_HOOD_OVERLAPS`).
     - A hood may overhang its run (`resolve-column-width.ts:25-26` [src]). An 800 mm hood can stand over 600 mm
       bodies after a delete and an insert, because the hood floor lives only in `setWidth` (ADR 0035 d6, correction
       of 2026-08-30).
     - If the translated hood's frame would overlap a neighbour's frame in a shared band, the move is refused rather
       than accepted with an overlap.
   - **The new keys collide** with a column the move does not touch: `MOVE_KEY_COLLISION`, with move-shaped params.
     `COLUMN_KEY_COLLISION` is not reused, because its params are a resize's `EmptySpaceParams` (`rejection.ts:204`
     [src]).

   A partial move never happens. Afterwards, no opening may lie over a body: the existing assertion
   `opensAnOpeningOverABody`, `validate-width-result.ts:36` [src]. No two frames may overlap along the wall in a shared
   band (M15 AC-M15).
4. **Which way is "left" is a screen fact, mapped once.** The command takes a domain side ("lower along" or "higher
   along"). The screen-to-domain mapping is the one that already exists, `crossesOnScreen(wall, cornerDirection)` in
   `apps/web/src/i18n/content.ts:304` [src]. Its table: on a left-hand L, +along reads right on wall A and left on wall
   B, and a right-hand L reverses both (ADR 0129). No second mapping may be written.
5. **Extinde is `setWidth` at one computed width, not a new mutation.**
   - It is offered on a side only when that side abuts a column empty at every level (ADR 0031 rule 2, as
     `findAdjacentEmptyColumn` reads it, `plan-width-funding.ts:168` [src]) and the column can grow.
   - Its target is `min(column ceiling, current width + gap width)`, adjusted downwards to a width `setWidth` accepts.
     Today that means one of the column's buildable sizes (`refuseIllegalWidth`, `resolve-column-width.ts:54` [src]).
     The owner ruled the grid (Q8) and the frame's list of rows (Q9); see *Owner answers*.
   - It is judged by running the command and discarding the design, as `width-steps.ts` does [src]. It is offered if
     and only if the command accepts it.
   - It is absent on a column whose width is discrete or not resizable (ADR 0035 decision 3's discriminator,
     `columnWidthChoices().notResizable`, ADR 0049). It is never decided by `fixedWidth` or by a list of kinds.
6. **`setWidth` may be told which side funds a growth** (Q3, coordinator decision: one *Extinde* per gap). This is an
   optional editor-only input: absent, the scan stays `right`, then `left` (`EMPTY_SPACE_ORDER`, `plan-width-funding.ts:28` [src]), byte for byte. Without
   it, an *Extinde* standing in the left gap would spend the right one whenever the right one can fund it.
   - *Side* here means the domain side. In `plan-width-funding.ts`, `right` is +along [src], which reads as the screen's
     left on wall B of a left-hand L.

## Owner answers, 2026-12-04 (relayed by the coordinator)

**Owner rulings.** The answers are the owner's. The quoted words were relayed by the coordinator, and an option label
is a selection among options the architect wrote, not a quotation.

- **Q1 and Q2: move is brought back, as a whole-column swap.**
  - The owner's words, verbatim as relayed: *"look moving should swap entire vertical one vertical (bottom, middle and
    top cabinet with the neighbor from the part is clicked right or left)"*.
  - On the uppers question, the owner selected *"Move with the base"*.
  - Decisions 1 to 3 stand as written: the selected body's whole column (base, middle and top rows) swaps with the
    neighbouring column on the side pressed.
  - Options (b) and (c) are not chosen.
- **Q8: the 50 mm grid.** The owner selected *"Largest step that fits"*. *Extinde* grows the column to the largest
  buildable width, on the 50 mm step, that fits the gap, and its label says how much it adds (decision 5). An exact
  fill to an off-grid width is not built.
- **Q9: the frame's list.** The owner selected *"Follow the frame"*.
  - **Can extend:** the sink base and the pantry column.
  - **Cannot extend:** the dishwasher niche, the appliance columns and corners.
  - This is what decision 5's discriminator already gives. Backlog 321's *"(sink, column)"* is a misreading of frame
    B2's *"(nișă, coloană)"*.

**Coordinator decisions under the owner's direction to proceed.** The owner did not answer these individually, and
none of them is an owner ruling. The coordinator adopted the architect's recommendations:

- **Q3:** one *Extinde* per touching gap (decision 6).
- **Q4:** an action applies at once, on both viewports, followed by a brief outline. M2's *preview, then apply* is not
  built.
- **Q5:** no *Anulează* in M15.
- **Q6:** the M1 and M3 sheet with section buttons is in scope. Frame H's amber restyle and frame C1's desktop order
  strip are out.
- **Q7:** the Romanian copy is taken verbatim from the frames. The Russian is drafted and unapproved (ADR 0095).

## Alternatives considered

- **(b) Swap one row only when both columns share a width.** Representable without a model change: the keys do not
  move. It moves a hob without its hood, so the hob stands under the wrong cabinet, and §13.2 says *"hob under the
  hood"* carries meaning. It also gives the customer two behaviours for one button. Offered to the owner as Q2 (b); not chosen.
- **(c) As drawn: swap one row at any width, the wall cabinets stay.** This needs per-band column extents (ADR 0122
  decision 4, backlog 12). ADR 0031 measured the blast radius:
  - `void-engine.ts`, 35 references;
  - `insert-fit.ts`, 10 references;
  - five more command and query modules;
  - 30 of 109 test files [doc].

  It is its own milestone. Offered as Q2 (c); not chosen.
- **Rebuild the moved bodies through the insert path**, as `setWidth` does. Rejected by decision 2: the price and the
  seeded heights would change on a move.
- **A free drag.** Still retired (ADR 0003). It needs packing and collision scanning, which this record keeps retired.
- **A new mutation for Extinde.** Rejected: two code paths would decide what a width change may do. ADR 0034 and
  `width-options.ts` exist so that one does.

## Consequences

- §11 gains rows when M15 closes: a move next to a corner, a move at a wall end, a move with a misaligned neighbour, a
  move that conserves the price, and *Extinde* into a gap wider than the ceiling.
- §13.1's row is struck with a pointer here, and ADR 0003 gets a dated note, both written 2026-12-04 at acceptance; the §11 rows and the §8 and §9 additions come in M15's docs wave.
- A move can separate the dishwasher from the sink or the hob from the window. That is the customer's explicit choice,
  which §13.2 allows.
- A move into a gap can bring two gaps together, and the merge joins them (ADR 0166). The opposite move afterwards then
  swaps with the merged gap, so it is not an inverse. This is why *Anulează* is not adopted as an undo (Q5, coordinator decision).

## Dated correction — 2026-12-04: "empty at every level" is band coverage, not "no record under its key"

> **Superseded in part, 2026-12-04 (later):** the band-coverage check in the query below is withdrawn by
> [ADR 0192](0192-a-width-growth-may-not-spend-an-empty-column-whose-strip-puts-a-cabinet-into-another-and-adr-0122s-growths-stay.md)
> decision 6. `setWidth` itself now refuses a growth whose funded strip makes two frames overlap, so an *Extinde* offer
> exists exactly when `setWidth` accepts it. Do not implement band coverage in the query.

Decision 5 cites `findAdjacentEmptyColumn` (`plan-width-funding.ts:168`) as reading "a column empty at every level".
**It does not, on a growth.** It accepts any member-less column whose edge meets the run's edge. Bands are checked only
on a shrink (`recordsTheStripAShrinkHandsOver`, `plan-width-funding.ts:219-226` [src]).

So *Extinde* is offered only where the gap column's `regions` cover every band the extended column occupies (`coversBand`,
`:230` [src]), and only where no two frames would overlap. This is checked in the query, so `setWidth` and ADR 0122
decision 2 are unchanged.

The census's U-only offers of 200 mm or more are probably wall-row-only strips on a large U's wall A [inf]. See M15
§13 and G-Q5 for the command itself.

## Dated note — 2026-12-04: decision 2's offset inference is not supported in generated rooms (appended)

Decision 2 justified translation over re-centring partly by ADR 0089's 30 mm chain offset on walls B and C at depth 700
[inf]. M15's W0 census (§11 item 2, re-run by the coordinator) found **0 occupied columns whose non-hood members do not
share one along-wall extent**, on every wall, shape and depth. So that inference is **not supported within a column in
generated rooms**; any offset sits between columns, which was not checked.

**Decision 2 stands on its other ground:** rebuilding migrates seeded frames and changes the price. Translation also
stays the safe choice for any state the editor can reach. An offset-member column remains constructible as a crafted
document, which is why M15 keeps a hand-built offset-member fixture for AC-M2.

**Coordinator decisions recorded the same day:** the `MOVE_HOOD_OVERLAPS` and `MOVE_KEY_COLLISION` refusals in
decision 3.

## Dated note — 2026-12-08: a move toward a corner jumps over it (ADR 0196; appended)

On 2026-12-08 the owner asked that a move toward a corner jump over the corner piece. The selected column swaps with the
first column on the other wall past the corner, of the same width only, and the whole column moves, at every corner and
both ways (owner rulings relayed by the coordinator; option selections, not quotations).
[ADR 0196](0196-a-move-toward-a-corner-jumps-over-it-and-swaps-the-column-with-the-same-width-column-past-the-corner.md)
records it. It is **Proposed**, pending the coordinator's acceptance. Until then this record's text above stays in
force, and the code is unchanged.

What ADR 0196 supersedes here, **on a corner side only**:

- **Decision 3, *No neighbour*:** the clause *"or the neighbour is on another wall"* no longer refuses when the other
  wall is reached across a corner. At a wall end with no corner, `MOVE_NO_NEIGHBOUR` stands.
- **Decision 3, *Corner on this side*:** a move toward a corner is a jump, not a refusal. `MOVE_TOWARD_CORNER` survives
  with one meaning: no column stands past the corner. The corner's own column still refuses both ways
  (`MOVE_CORNER_IS_STRUCTURAL`).
- **The sweep row on ADR 0003 §2:** the reason *"A swap stays on one wall, never crosses a corner"* no longer holds. The
  scan stays retired on ADR 0196 decision 9's ground instead: an argument plus a catalogue bound and a world-space
  property.

What stands unchanged: decisions 1, 2, 4, 5 and 6 for every move that is not a jump; every swap on one wall; and the
*Extinde* half.

ADR 0196 extends decision 2 to a jump. A jump changes `wall` and `alongMm` only and still rebuilds nothing.

## Dated note — 2026-12-12: Q6 and Q7 under the phone cabinet sheet's new layout (ADR 0199; appended)

Nothing above is changed. [ADR 0199](0199-the-phone-cabinet-sheet-has-no-footer-price-remove-and-done-move-to-its-header-and-the-sections-become-a-bottom-dock.md)
(Accepted, owner, 2026-12-12) amends two coordinator decisions in the list above, on the **phone only**:

- **Q6**, *"the M1 and M3 sheet with section buttons is in scope"*: the buttons stay, but their form changes. They are a
  64 px bottom dock with equal columns, one per offered section, instead of a wrapping pill row, and the sheet has no
  footer (the bin and the ✓ are in its header). The collapsed and open states are unchanged.
- **Q7**, *"the Romanian copy is taken verbatim from the frames"*: on the phone's extension pill the visible word
  *Extinde* gives way to the ↔ icon. The accessible name (`extendName`) still starts with *Extinde*, and the amount label
  stays as shipped, `+50 mm` (owner, OQ-4). The desktop rail keeps the word. No message key is added or changed.

The *Poziție* row's order also changes (moves first, then the extensions), which is recorded on DEVELOPMENT-SPEC §9 item
*2a*.
