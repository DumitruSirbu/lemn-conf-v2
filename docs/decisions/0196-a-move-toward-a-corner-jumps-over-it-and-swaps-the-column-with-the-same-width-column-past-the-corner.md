# ADR 0196 — A move toward a corner jumps over it and swaps the column with the same-width column past the corner

Status: **Accepted, owner 2026-12-08.** It records three owner rulings of 2026-12-08 (relayed by the coordinator;
see *Owner request and rulings*). Decisions 2 and 4 to 12 are architect decisions; the owner accepted the record as
written the same day, including decision 4 (an empty space of the same width is a valid partner, OQ-3 (b)). OQ-1 (copy
as drafted) and OQ-2 (the camera stays still) were answered the same day; OQ-3 (a) was asked after W0 with its figure (U right corner 22.3 %, not the *[scratch]* 15 of 966) and the owner kept
same width only.
**Dated note 2026-12-09** (end of this record) adjudicates W1a's findings:
- decisions 3, 6 and 12 are amended;
- two sweep rows are corrected;
- three readings of decisions 3 and 4 are confirmed.

No owner ruling changes.
A **second dated note of 2026-12-09** (after the first) extends decision 11: a refused verdict says whether its side
faces a corner (`towardCorner`), so the app never reads the corner off a refusal code.
**Supersedes, in part:** [ADR 0191](0191-a-selected-cabinet-moves-by-swapping-its-column-with-the-neighbour-and-extends-into-an-adjacent-empty-space.md):
- decision 3's *"No neighbour … or the neighbour is on another wall"* clause, on a corner side only;
- decision 3's *"Corner on this side"* bullet;
- the sentence in its sweep table: *"A swap stays on one wall, never crosses a corner, and conserves the union of the two
  extents"*. That sentence was the reason given for keeping ADR 0003's cross-wall occupancy scan retired. Decision 9 below
  gives the replacement reason.

DEVELOPMENT-SPEC §11 row 29's *"never a move across a corner"* and M15 AC-M6's *"Never a move across a corner"* are
superseded on the same ground. The dated pointers they need are owed to M17's W0 docs item (plan §6). This record does
not edit them.
Date: 2026-12-08
Type: Decision. It extends a feature by owner request.
Milestone: M17 ([`milestones/done/M17-move-over-the-corner.md`](../milestones/done/M17-move-over-the-corner.md))

**Evidence tiers.**
- *[doc]*: a quotation from this repository, with its location.
- *[src]*: read in the source on 2026-12-08, on branch `m17-move-over-the-corner` at `1afde7a3`.
- *[inf]*: the architect's inference, with what would falsify it.
- *[scratch]*: measured by the architect on 2026-12-08 with a throw-away script.
  - **What it ran against:** the built `packages/configurator-domain/dist/` and the fake probe. No `src` file is newer than
    `dist/index.js`, and the last commit touching `src` (`25f4d8a7`) predates that build.
  - **Its grid is the architect's own, not M15's:** L rooms left-hand only, and U rooms with `wallCMm = depthMm + 113`.
  - **It is not committed.** M17 W0 re-measures every *[scratch]* figure on the committed harness before any of them
    reaches the owner (WORKFLOW **R4**).

## Owner request and rulings

The owner, 2026-12-08, verbatim as relayed: *"when you want, let's say, in this situation, to move the thing to the
right, I understand that it's a corner cabinet and it can take its place. But I want that moving it to the right will
jump over the corner and will take the place of the cabinet that on the right of the corner, and that cabinet that was on
the right of the corner to put on the place of the sink, and vice versa. So jumping over the corner cabinet."*

The situation: an L with its corner on the right, and the sink base (600 mm) on wall A selected beside the corner. Today
*Mută la dreapta* is disabled there with *„Dulapul pentru chiuvetă” nu se poate muta în această parte: alături este
dulapul de colț, care nu se mută.* (`MOVE_TOWARD_CORNER`, `apps/web/src/messages/ro.json:722` [doc]).

The rulings were given on 2026-12-08 by selecting options in a question dialog. Each is an option label the owner
selected, not a quotation.

1. **Widths: same width only.** The jump is offered only when both columns have the same width. Otherwise the button
   stays disabled and gives a reason. This needs a new refusal and new copy.
2. **The whole column moves, as today:** base, wall and top rows, and a hood follows its hob.
3. **Every corner, both ways:** the L corner and both U corners. From either side, the move toward the corner jumps to
   the first column on the other wall past the corner piece.

## Sweep of the records this touches

| Record | What it says | How it is settled here |
| --- | --- | --- |
| ADR 0191 d3, *"No neighbour"* and *"Corner on this side"* | A move is refused at the wall end, *"or the neighbour is on another wall"*, and when the neighbour holds a structural member (`MOVE_TOWARD_CORNER`). | **Superseded on a corner side only (owner, 2026-12-08).** A wall end with no corner still refuses `MOVE_NO_NEIGHBOUR`. A corner's own column still refuses both ways (`MOVE_CORNER_IS_STRUCTURAL`, unchanged). |
| ADR 0191, sweep row for ADR 0003 §2 | The occupancy scan stays retired *"because a swap stays on one wall, never crosses a corner"*. | **The reason is replaced, and the scan stays retired.** Decision 9 gives the new reason: an argument, a catalogue bound and a property. |
| ADR 0191 d1, d2 | A move swaps whole columns. It translates and rebuilds nothing, so only `alongMm` changes and the price is unchanged. A gap is a valid neighbour. | **Extended.** A jump changes `wall` and `alongMm` only (decision 7) and rebuilds nothing (decision 8). A gap of the same width is a valid partner (decision 4). |
| ADR 0191 d4; ADR 0129 | `crossesOnScreen` is the only screen-to-domain mapping. | **Unchanged.** No second mapping (decision 11). |
| ADR 0003 §2, *cross-wall bigint occupancy collision scanning* | Retired. | **Kept retired** (decision 9). |
| DEVELOPMENT-SPEC §11 row 16; §13.1 *Corners are structural*; ADR 0021 | A corner piece is not replaced, deleted or resized, and is never a width donor. | **Unchanged.** No corner placement changes in any field (plan AC-J5). The corner is jumped over, not moved. |
| DEVELOPMENT-SPEC §11 row 18 | A wall-only column gets no floor space invented under it. | **Followed.** A wall-only column over the corner leg is part of the corner assembly (decision 2) and never moves. **Corrected 2026-12-09** (dated note, ruling 1): an occupied one is not in the assembly; it never moves by decision 6a. |
| ADR 0166 d6 (F2) | The U's upper row over each corner stays two member-less columns standing over the corner base. | **Followed.** Those columns belong to the corner assembly (decision 2). This is what lets a U's wall A reach the jump at all (see *Context*, measured). |
| ADR 0135; ADR 0089 | The corner pieces stand on the runs' lines. At depth 700, wall B's and wall C's bodies stand +100 mm along their wall (base chain) and the wall-row corner piece +70 mm, a 30 mm residue between rows. | **Unchanged.** A jump writes the partner's span as it already stands (decision 7). No chain arithmetic is done, so the residue is untouched. After a jump, a depth change slides an arriving body by its own declared chain (decision 10). |
| ADR 0183 d4 | A wall body over the freestanding fridge is built 700 mm deep. `hasDeepWallBodyUnder` is live per column. | **Unchanged.** The fridge and the body over it are one column and travel together. The flag is re-answered over the new records. |
| ADR 0193 d5 | A large U's back wall (wall A, 10 000 mm and over; **corrected 2026-12-09**: a large U is A + B + C ≥ 10 000, `LARGE_U_TOTAL_MM`, dated note ruling 4) carries only the hood and its top in its upper rows. | **Not a constraint on the editor.** A jump may bring a column with uppers onto that wall, as an insert already can. It is the customer's explicit choice, as ADR 0191 *Consequences* records for a move [inf: falsified if any editor command refuses uppers on that wall today]. |
| ADR 0110 *alt. D*; ADR 0166 d4 | Generation writes only through `insertBody` and `setWidth`. | **Respected.** No generation path calls `moveColumn`. Its callers are `queries/position-actions.ts` and `apps/web/src/store/configurator-store.ts` [src: grep over `src/`]. Generated output must be byte-identical (plan AC-P1). |
| M15 plan, line 8 and §14, *"the corner follow-up"* | Generation's run-end absorb at a corner (G-Q2). | **Not this.** Cited so that nobody reads it as precedent for this record. |

## Context: what the corner looks like, measured

Generated L, 3600 × 2400, depth 600 *[scratch]*:

| Wall | Column | Span (mm) | Members |
| --- | --- | --- | --- |
| A | `A|0.45` | 0..900 | X-leg, plus the corner wall unit and its top, all structural |
| A | `A|1.20` | 900..1500 | sink 600, plus a wall cabinet and a top |
| B | `B|0.61` | 330..900 | wall-row corner return and its top |
| B | `B|0.73` | 570..900 | base corner return |
| B | `B|1.20` | 900..1500 | dishwasher 600, plus a wall cabinet and a top |

At depth 700, wall B's corner columns are 400..970 and 670..1000, and its first column is 1000..1600. A right-hand L is
the same document with `cornerDirection: "right"`, and its domain layout and verdicts printed identically *[scratch]*.

Three facts shaped the decisions:

- **Adjacency is not always exact on a U's wall A at the right corner.** In the 3651-wide U, the sink stands at
  2100..2750 and the right X-leg at 2751..3651. No column records the 1 mm between them, and today that side refuses
  `MOVE_NO_NEIGHBOUR`, not `MOVE_TOWARD_CORNER` (one witness, verdict printed). Wall A's nearest column stood off the
  right corner, with unrecorded space between, in 483 of 966 U rooms on the architect's grid *[scratch]*.
- **A member-less upper-row column can straddle the corner's edge.** In the 2827-wide U, the wall-row gap `A|2.33`
  (1926..2726) overlaps the right X-leg (1927..2827). Today the base next to it refuses `MOVE_COLUMNS_NOT_ALIGNED`
  (one witness, verdict printed). A member-less column straddled the right corner's near edge in 132 of 966 U rooms
  *[scratch]*.
- **What those two counts are not.** They count geometry, not verdicts. The two classes overlap: the 2827 witness has
  both a 1 mm separation and a straddling gap, so the 132 are probably inside the 483 [inf]. Today's verdict per class
  was not measured. W0 measures it (plan §6, W0 item 3).
- **How often the two columns beside a corner share a width:**

  | Corner | Same width | Rooms |
  | --- | --- | --- |
  | L | 2567 | 4002 |
  | U left | 645 | 966 |
  | U right | 15 | 966 |

  These are *[scratch]* figures, taken under "same width only". At the U's right corner, wall A's last column usually
  absorbs the remainder. So in generated U rooms the jump at that corner is almost never offered. This is why OQ-3
  exists.

A detector keyed on today's `MOVE_TOWARD_CORNER` refusal would miss both U cases. Decisions 2 and 3 detect the corner
by geometry instead.

## Decisions

1. **A move toward a corner is a jump.** The pressed side is first mapped to a domain side (decision 11). When the
   nearest column on that side belongs to a corner assembly (decisions 2 and 3), the selected body's whole column
   exchanges places with the **partner**, defined in decision 4. Every member of both columns moves: base, wall and top
   rows, and a hood with its hob (owner ruling 2). A move toward any other side is ADR 0191's swap, unchanged.

2. **The corner assembly on a wall** (architect decision) is:
   - every column holding a member whose `PlacementRecord.corner` names that corner (`cornerOf`, ADR 0121,
     `corner-of.ts` [src]); and
   - every **member-less** column on the same wall whose span overlaps one of those columns' spans.

   The second clause covers the U's upper row over each corner (ADR 0166 d6) and the straddling gap above. It is **not
   transitive** and never takes in an occupied column. Suppose a cabinet the customer inserted stands over the corner
   leg. It is a third column. It refuses a jump only if it overlaps the selected column's span or the partner's span
   (decision 6). Nothing in the assembly moves.

   *Rejected:* closing the assembly transitively through occupied columns. A base-only column beside the corner would
   then join the assembly through a wall-row gap that overlaps both. The column the customer selected would then count
   as part of the corner.

3. **The selected column is beside the corner** when both of these hold:
   - the nearest column on the pressed side, measured edge to edge, belongs to the assembly; and
   - no other column lies between them.

   **Amended 2026-12-09** (dated note, ruling 5): a column over the corner is skipped in this ranking, as decision 4
   already skips it.

   Space no column records is ignored. It does not move, and it does not block the jump. For example, the 1 mm on an
   odd-width U's wall A is ignored. An abutting assembly member wins a tie with any other abutting column, as a corner
   wins over alignment today (`move-neighbour.ts:62-71` [src]). Ordinary swaps keep M15's strict abutment
   (`EDGE_TOLERANCE_MM`, `move-neighbour.ts:29` [src]).

   - *Why the jump may tolerate unrecorded space and the swap may not:* a jump exchanges two spans of equal width
     exactly (decision 7), so a sliver beside either span stays where it is and is never written over. A swap of unequal
     widths needs its two columns to meet, or the union would not be conserved [inf: falsified by an accepted jump whose
     result changes any recorded span other than the pair's].
   - *Known limit:* this needs no bound on the unrecorded width. A crafted document holding 300 mm of unrecorded space
     beside a corner is still judged a corner side. No generated or editor-reached state holds one: a free span becomes a
     recorded empty column [inf: falsified by W0's census finding an unrecorded separation of 200 mm or more beside a
     corner].

4. **The partner** (owner ruling 3, made concrete by the architect) is found in four steps:
   - **The other wall** is the wall of that corner's structural members other than the selected column's own wall.
   - **The assembly's far edge** is its edge away from the corner. The corner stands at the **lower** end of walls B
     and C, and at the lower end of wall A for the left corner and the higher end of wall A for the right one. This
     follows from `room-transforms.ts`: B and C have their origins at their corners, and A's origin is the left corner
     [src]. The fact is stated once, in one domain function beside `cornerOf`, and no wall letter is written into the
     rule anywhere else.
   - **The partner** is the nearest column past the far edge on the other wall, with no column between. Unrecorded
     space is ignored, as in decision 3.
   - **None:** refused `MOVE_TOWARD_CORNER`. Its sentence stays true: the corner cabinet does not move, and nothing
     stands past it.

   A **member-less column of the same width is a valid partner** (architect decision, parity with ADR 0191 d1, where a
   gap is a valid neighbour). The cabinet column moves into the space, and the space comes to stand where the cabinet
   stood. The owner may overrule this (OQ-3b).

5. **"Same width" is integer equality of the two extents** read from stored millimetres (ADR 0191 d2):
   - for an occupied column, `resolveColumnExtent` over its non-hood members (a column holding only a hood is measured
     by the hood);
   - for a member-less column, `emptyColumnExtent`;
   - never `Column.w`.

   The upper rows are already inside that extent. A column whose rows differ in extent is several columns, and refuses
   as not aligned (decision 6). A hood's overhang does not enter. Widths differing by **even 1 mm** are refused with a
   new code, `MOVE_ACROSS_CORNER_WIDTH_DIFFERS`, whose params are `label`, `widthMm`, `partnerWidthMm` and
   `isPartnerEmpty` (owner ruling 1). A merged gap wider than the column is a width difference, not a fit. The jump
   never splits a gap.

6. **Alignment is checked on both walls.** A third column that overlaps the selected column's span, on the selected
   column's wall, refuses the move with `MOVE_COLUMNS_NOT_ALIGNED`. So does a third column overlapping the partner's
   span on the partner's wall. Assembly members cannot overlap either span by construction (decisions 3 and 4) [inf:
   falsified by a resolved pair whose span overlaps an assembly member].
   **Amended 2026-12-09** (dated note, ruling 1): the inference was falsified on the selected column's wall by the seeded
   L. Decision 6a now refuses a selected column standing over an assembly member, and no column is exempt here.

7. **A jump re-sites; it does not translate.** Write D for the partner's left edge minus the selected column's left
   edge, each in its own wall's coordinate.
   - Each member of the selected column takes the partner's wall and `alongMm + D`.
   - Each member of the partner takes the selected column's wall and `alongMm − D`.
   - **Only `wall` and `alongMm` change** on any placement. The frame, its yaw and `rotated` are derived at read time
     from those two fields (`deriveFrame`, `void-engine.ts:333-359`; `rotated`, `void-engine.ts:373` [src]).
   - Offsets between members inside a column are preserved. Since the widths are equal, they are preserved from either
     edge.
   - **No body is mirrored.** It keeps its local +x along its new wall's tangent. Nothing that builds an ordinary body
     reads its position. The one hinge rule that reads the corner, *"hinged away from the corner"*, belongs to the
     structural corner unit (`packages/three-adapter/src/kitchen-parts.ts:1579` [src]), and that unit never moves. The
     worktop is a per-body mesh, `countertop` (`kitchen-parts.ts:98`, `:792` [src]), so a sink's cut worktop travels
     with it.
   - **Each frozen extent moves with its column.** It goes under `deriveColumnKeyAt(newWall, newCentre)` and keeps
     `regions`, `top`, `d` and `depthFromBuildId`. Its `wall`, `ry` and off-wall coordinate are **re-derived through
     the receiving wall**: `z = d/2` on wall A, `x = d/2` on wall B, and `x = W − d/2` on wall C. They come through the
     transform a placement's frame uses, `deriveCabinetWorldTransform`. That is how `toColumnExtent` places a restored
     extent (`void-engine.ts:672-696` [src]), so a moved extent stands where a body there would. `originOnWall`
     (`void-engine.ts:418-427` [src]) gives the same answer: its `centreM` is the off-wall half-depth. The jump uses the
     transform, so no third formula is written.
   - **What may not be used:**
     - `alongWallPosition` (`module-grid.ts`) moves only the along-wall half, so it is not sufficient on its own;
     - **the stored-extent round trip is not a substitute.** `toColumnExtent` collapses `regions` to one interval
       `[y0, top]` (`void-engine.ts:695` [src]), and a column moved through it would lose its free bands.
   - Both old keys are vacated before either new one is written. The map is then re-merged (ADR 0166) and
     `withCurrentFullHeightMembers` re-answered, exactly as in a swap (`move-column.ts:248-268` [src]).
   - The checks that run after the move is written are unchanged: key boundary, column drift, the three hood checks and
     an opening over a body (`move-column.ts:282-289` [src]).
   - The scene re-mounts a body whose wall changed. Its signature includes the frame's `x`, `z` and `ry`, and the mount
     re-tags the wall (`packages/three-adapter/src/scene-sync.ts:218-224`, `:305-323` [src]).

8. **Nothing is rebuilt, so the price and every build id are kept.**
   - A wall change forces no rebuild. A body's build inputs are `buildId`, `widthMm`, `heightMm`, `seatDepthMm`,
     `finish` and `handle` (`CabinetBodySchema`, `design.ts:57-69` [src]), and none of them names a wall.
   - Pricing reads no wall and no coordinate except overflowing placement ids (`pricing/price-design.ts:25` [src: a grep
     of `pricing/` for `wall` and `alongMm`]).
   - The two columns exchange spans of equal width. So the set of **spans** past a wall's end is unchanged. If a
     partner's span was past its wall's end, the arriving column now is, and the overflow mark follows the span, not the
     id.
   - The total and every non-overflow price line are equal before and after. A start with no overflowing span has none
     after.

9. **ADR 0003's cross-wall occupancy scan stays retired, now on this ground.**
   - **Along a wall**, a jump writes each column into exactly the span its partner vacated, so it cannot move one body
     into another along any wall.
   - **Across walls**, two frames on different walls can meet only in the square where the walls meet. They stay apart
     if either wall's corner assembly reaches farther along it than any body on the other wall reaches off that other
     wall.
   - **Measured** *[scratch]*, maximum frame reach off its wall:

     | Body | Depth 600 | Depth 700 |
     | --- | --- | --- |
     | Hood (front-hung, +100) | 700 | 900 |
     | Freestanding fridge | 680 | 680 |
     | Base row | 580 | 680 |

     The assembly's far edge is 900 mm on wall A, and 900 / 1000 mm on wall B or C.
   - **So the condition holds on wall B or C's side** (1000 against 900 at depth 700). On wall A's side the margin is
     **zero**: a hood on wall B reaches `x = 900`, where wall A's first column begins. That case is touching, and safe
     only because the `z` ranges are disjoint.
   - **This is already what the product relies on.** An insert can put a hood beside a corner today, as the generated U
     does.
   - **The condition is a disjunction.** Frames on the two walls of one corner cannot meet if either of these holds:
     - wall A's maximum off-wall reach ≤ the far edge of the corner assembly on the other wall (B or C); or
     - the other wall's maximum reach ≤ the far edge of wall A's assembly.

     Neither branch alone is the rule.
   - **It is made a guard, not an argument:**
     1. A catalogue-bound test asserts the disjunction at every declared cabinet depth, for the corners of the
        **approved** room minima (ADR 0125: 900 and 1000).
        - It is not asserted at the engine floor. ADR 0135 puts that floor at 870, and rooms there are reachable only
          by calling the domain directly.
        - The narrowest far edges at those minima are a W0 measurement (plan §6, W0 item 4).
        - If a branch holds only by touching (reach = far edge), the test says so in its name.
     2. A property: no accepted jump creates a world-space intersection between frames on different walls (plan
        AC-J9).
   - A future deeper body fails the bound test. It does not slip through silently. If the bound ever fails, the remedy is
     a check in the jump, not a revived scan.

10. **Depth after a jump.** An arriving body declares its own along-wall chain by build id. A body moved from wall A to
    wall B then slides with wall B on its next depth change, as every non-corner body there does. Only structural corner
    pieces declare the `wall-map` chain (`along-wall-chain-shift.ts`, rung 4's note [src]). That premise becomes a
    catalogue test. Plan AC-J11 requires that a jump followed by a depth change 600 → 700 → 600 leaves each column's
    members on one extent, standing where they would stand had the depth never changed.

11. **Left and right are the screen's, mapped once.** The command takes a domain side, as in ADR 0191 d4. The panel maps
    the screen side through `crossesOnScreen` (`apps/web/src/i18n/content.ts:304` [src]). No second mapping is written.
    - After a jump the selected body stands on the other wall. The button that jumps it back is the one facing the
      corner on that wall. That button is on the screen side opposite to the one pressed whenever the corner reads as
      the same screen side from both walls [inf: falsified by the browser AC-JU3 on any of the four corner sides].
    - The verdict says it is a jump. `MoveVerdict`'s `available` arm gains `acrossCorner: boolean`, so that the app does
      not re-derive the corner.
    - **Amended 2026-12-09** (dated note, *a refused verdict says whether its side faces a corner*): the `refused` arm
      gains a required `towardCorner: boolean`, answered by the same predicate the command branches on, so that the
      confirmation's corner clause is never read off a refusal code.

12. **Refusal order on a corner side** (architect decision), first applicable wins:
    1. `VOID_SELECTED`, `INVALID_OCCURRED_AT`, `TARGET_NOT_FOUND` (unchanged);
    2. `MOVE_CORNER_IS_STRUCTURAL`: the selected column holds a structural member (unchanged);
    3. `MOVE_TOWARD_CORNER`: no partner past the corner (decision 4);
    4. `MOVE_ACROSS_CORNER_WIDTH_DIFFERS` (decision 5);
    5. `MOVE_COLUMNS_NOT_ALIGNED`, on either wall (decision 6);
    6. `COLUMN_MISMATCH`, `NON_INTEGER_MILLIMETRES`, `MOVE_KEY_COLLISION`: the translation guards, re-sited;
    7. the post-write checks: `MOVE_COLUMNS_NOT_ALIGNED` (key boundary, opening over a body), drift, then
       `MOVE_HOOD_OVERLAPS`, judged on the receiving wall and including the corner pieces there.

    Width comes before alignment because it is the reason the customer can act on. A partial jump never happens.
    **Amended 2026-12-09** (dated note, rulings 1 and 2): step 2a, `MOVE_COLUMNS_NOT_ALIGNED` for a selected column
    over an assembly member, comes after step 2. At step 4, a partner whose width is not exact in whole millimetres
    refuses `NON_INTEGER_MILLIMETRES` before any comparison.

## Alternatives considered

- **Exchange at any width, conserving each wall's span as a same-wall swap does.** Unequal widths would push the
  receiving wall's columns along, or leave a gap or an overlap at the corner. That is §13.2's rejected auto-shift.
  Rejected by the owner (ruling 1).
- **Move the base row only and leave the uppers.** This needs per-band extents (ADR 0122 d4). Rejected by the owner
  (ruling 2), as in ADR 0191 Q2.
- **Key the jump on today's `MOVE_TOWARD_CORNER` refusal.** That refusal is not what today's code returns in either U
  witness above. In the architect's grid, wall A's right corner had unrecorded separation in 483 of 966 U rooms and a
  straddling gap in 132 *[scratch]*. The two overlap, and their verdicts are unmeasured. Rejected (decisions 2 and 3).
- **Require strict abutment on both sides.** For the same reason, the jump would almost never reach the U's right corner
  on odd widths. Rejected (decision 3).
- **Translate across the corner as an "unfolded" run, wall A's coordinate continuing into wall B's.** That is not a
  coordinate any record holds. The corner's two walls run in opposite senses at a U's right corner, and the assembly
  widths differ by wall and depth (900 against 1000 at 700). Rejected in favour of re-siting to the partner's span
  (decision 7).
- **Restore ADR 0003's cross-wall occupancy scan.** The argument plus guard in decision 9 covers the only place two
  walls meet, at no runtime cost. Rejected; the decision names what would revive it.
- **Split a wider gap past the corner and put the column at its corner side.** That is an exact fill, which owner ruling
  1 does not ask for. It is a second rule (`insert`'s seat) inside a move. Rejected.

## Consequences

- **§11 gains rows** when M17 closes (plan §6, W3). §11 row 29 and M15 AC-M6 carry dated pointers here, written at
  acceptance (plan W0-docs).
- **`MOVE_TOWARD_CORNER` survives with one meaning: nothing past the corner.** Its copy is unchanged. The confirmation
  *"Mutat la …, lângă dulapul de colț."* keeps its meaning, a move that ends beside a corner. It is now read off the
  new verdict (plan W2).
- **A jump can move a sink, hob or fridge to the other wall,** or bring uppers to a large U's back wall. As with a move
  (ADR 0191), that is the customer's explicit choice.
- **A jump into a same-width gap can bring two gaps together on the selected wall.** The merge joins them (ADR 0166),
  and the jump back is then not an inverse, as M15 AC-M9 pins for a swap.
- **The U's right corner is rarely offered** in generated rooms, under ruling 1 *[scratch]*. W0 re-measures it, and OQ-3
  puts the figure to the owner.

## Dated note — 2026-12-09: W1a adjudication (architect; appended)

The W1a implementer reported two findings and W1a's QA raised four more questions. The architect rules on them here.
No owner ruling is touched: rulings 1 to 3, OQ-1 to OQ-3 and the accepted copy all stand. Decisions 2, 3, 6 and 12
are architect decisions, so **no owner question arises**.

Evidence tier *[scratch]* in this note: throw-away vitest probes in the coordinator's scratchpad. They are not committed
and were run on 2026-12-09:
- against the W1a working tree (HEAD `cc1e5248` plus W1a's uncommitted diff);
- against `1afde7a3`'s `packages/configurator-domain/src` and `tests/support`, extracted with `git archive`.

### Ruling 1 — a column standing over the corner never jumps (finding 1: a contract gap)

**What was found.** Decision 6's *[inf]* is **falsified** by a reachable document. Start from the seeded L
(`KITCHEN_L_DESIGN`, left corner). Remove `p8` and then `p15` through `removePlacement`, reconciled as the store
reconciles (`advancedBy`). Wall A's frozen map then holds these columns *[scratch]*:
- `A|0.45` (0..900): `p25`, the X-leg;
- `A|0.30` (0..600): empty. It overlaps the X-leg, so it is an assembly member (decision 2);
- `A|0.75` (600..900): `p10` and `p16`, a wall-only column standing over the X-leg.

`validateDesignForCatalog` reports **no issue** on that document *[scratch]*. It reads only the design and the
catalogue, never the frozen map (`validate-design.ts:79` [src]).

| `moveColumn` on that document | At `1afde7a3` *[scratch]* | W1a tree *[scratch]* |
| --- | --- | --- |
| `p10` lower (toward the corner) | `MOVE_COLUMNS_NOT_ALIGNED` | `MOVE_ACROSS_CORNER_WIDTH_DIFFERS` {300, 600, occupied} |
| `p16` lower | `MOVE_COLUMNS_NOT_ALIGNED` | `MOVE_ACROSS_CORNER_WIDTH_DIFFERS` {300, 600, occupied} |
| `p10` / `p16` higher | `MOVE_COLUMNS_NOT_ALIGNED` | `MOVE_COLUMNS_NOT_ALIGNED` |

Why the side now reaches the jump path:
- the nearest column toward the corner is the assembly gap `A|0.30`, so decision 3 makes it a corner side;
- `overlapsAThirdColumn` exempts assembly members, so the X-leg is not counted against the selected span;
- at an equal partner width it would pass every W1a refusal, and W1b would accept it.

That outcome overturns, silently, a clause this record never superseded. ADR 0191 decision 3, *Columns not aligned*,
lists *"a wall-only column over the corner leg (§11 row 18)"*. Two further consequences:
- The accepted jump would re-site the partner into 600..900 on wall A, over the X-leg. A partner with a base row would
  put a base inside the X-leg's base span. None of decision 7's post-write checks is shown to refuse that [inf].
- At unequal widths the customer is shown a width sentence. It invites a resize that could never succeed.

**Ruling (amends decisions 6 and 12; decision 3 is unchanged).**
- **Decision 6a.** On a corner side, the selected column's span may overlap a column of that corner's assembly on its
  own wall. That column may be structural or member-less. If it does, the move is refused with
  `MOVE_COLUMNS_NOT_ALIGNED`, and the design is unchanged. A column standing over the corner is never jumped.
- **Decision 12 gains step 2a.** It sits after `MOVE_CORNER_IS_STRUCTURAL` and before `MOVE_TOWARD_CORNER` and the
  width:
  - it depends on nothing past the corner;
  - nothing the customer can do past the corner lifts it;
  - this class keeps the base verdict, `MOVE_COLUMNS_NOT_ALIGNED`, whatever the partner.

  Decision 12 put width first because width is *"the reason the customer can act on"*. That reason does not hold here.
- **Decision 6 loses its exemption.** A column other than the pair's own that overlaps the selected span (on its wall)
  or the partner's span (on its wall) refuses `MOVE_COLUMNS_NOT_ALIGNED`. ADR 0191 decision 3 words it the same way. No
  column is exempt for being in the assembly:
  - on the selected wall, step 2a has already refused every assembly overlap;
  - on the partner's wall, an overlap is **impossible by construction**, so the half of decision 6's inference that
    concerns the partner stands. The far edge is the maximum (or minimum) edge over the whole assembly, and a partner
    candidate must lie at or past it within `EDGE_TOLERANCE_MM`, while `spansOverlap` needs more than that tolerance
    (`corner-assembly.ts:85-94`, `:110-114` [src]).

  So the exemption is dead code on both walls, and it is removed. No check is added on the partner's side.

**Corrections to this record's text, read with the ruling:**
- **Sweep row, DEVELOPMENT-SPEC §11 row 18.** *"A wall-only column over the corner leg is part of the corner assembly
  (decision 2) and never moves"* is wrong on its first half. An occupied non-structural column is never in the assembly
  (decision 2). It never moves because of decision 6a. In a generated shell, wall A's row over the leg is the
  structural corner wall unit (`p27`/`p28` templates), which is in the assembly. A customer's column there is not.
- **Decision 2's paragraph** on a customer's cabinet over the corner leg stands as a third column. Decision 6a adds:
  when that cabinet is itself the selection, it never jumps.
- **ADR 0191 decision 3's *U corner's upper row* bullet, on a corner side:**
  - an upper-row gap that only **touches** the selected column is the assembly and does not refuse (AC-J13, *Not
    refused*);
  - one that **overlaps** the selected span refuses under decision 6a.

**Alternatives considered.**
- *(a) Amend decision 3, so that a column standing over an assembly member is not "beside" the corner, and the side
  falls to ADR 0191's swap.* Rejected:
  - "beside the corner" (AC-J1's oracle, the census `isCornerSide`, W2's `isBesideCorner`) would then hang on an
    overlap test;
  - the swap path's code for the class varies with what abuts (`MOVE_COLUMNS_NOT_ALIGNED`, `MOVE_NO_NEIGHBOUR` or
    `MOVE_TOWARD_CORNER`). Decision 6a gives one code.
- *(c) Count assembly members at decision 12's step 5, after the width.* Rejected. The seeded witness would read the
  width sentence (300 against 600), and that sentence promises a fix that does not exist.
- *(d) Keep the exemption, and let W1b's post-write checks or AC-J9's property catch the result.* Rejected:
  - no post-write check is shown to catch it [inf];
  - a refusal must come from the rule, not from a property that only samples it.

**QA's "equivalent mutant", reconciled.** W1a's QA recorded *"assembly members counted as third columns"* as an
equivalent mutant: two overlapping frozen extents would be refused by the validator. That premise is false for the
seeded witness:
- the store reaches those overlapping extents in different bands with two removals;
- the validator reports nothing on that document and never reads the frozen map *[scratch]*, [src];
- `moveColumn` never consults the validator before it resolves the pair. It answered `MOVE_ACROSS_CORNER_WIDTH_DIFFERS`.

The mutant survived for a different reason. The only sweep that could kill it (`move-across-corner.property.test.ts`,
*"never meets a corner assembly that overlaps a span the jump exchanges"*) covers no world with a column over the leg
beside an assembly gap. The adversarial *"cabinet over the leg"* test presses only the side facing away from the
corner. That is a **test-fidelity gap**.

Under this ruling the mutant *is* the rule. The mutants that must now die, each by a named witness (plan §8 rows 20 to
22):
- deleting step 2a: killed by row 21, an equal-width jump that would be accepted;
- moving step 2a after the width: killed by row 20, the seeded L, which would then read the width sentence.

### Ruling 2 — the partner's width is read exactly, or the side refuses as not whole millimetres (finding 4: an implementation defect)

**Decision 5 stands.** A precise reading of it: `emptyColumnExtent` also reads `Column.w`, but only through
`toExactMillimetres`. It answers `undefined` when the centre or the width is off the millimetre grid
(`plan-width-funding.ts:275-280` [src]). *"Never `Column.w`"* bans the **loose** read: for an occupied column, the
minimum over members; for a gap, the unrounded metres.

W1a measures every gap through `extentOfGap`, which falls back to `looseCentreMm` and `column.w * 1000`
(`move-neighbour.ts:269-277` [src]). An off-grid gap partner therefore gets a fractional `partnerWidthMm`, so the
strict `!==` refuses it with `MOVE_ACROSS_CORNER_WIDTH_DIFFERS`. The sentence would then print a fractional
millimetre figure.

**Ruling.**
1. On a jump, the partner's width comes from the exact read: `emptyColumnExtent` for a member-less partner, and
   `resolveColumnExtent` over its non-hood members for an occupied one.
2. Where the exact read is `undefined`, the side is refused `NON_INTEGER_MILLIMETRES` at decision 12's step 4, before
   any width comparison. The params are:
   - `field`: `"widthMm"` if the width is off the grid, otherwise `"centreMm"`;
   - `valueMm`: the loose figure.

   AC-J17 applies: never rounded, never accepted.
3. **Hard constraint:** `MOVE_ACROSS_CORNER_WIDTH_DIFFERS` never carries a non-integer `widthMm` or `partnerWidthMm`.
4. **Scope:** only the jump's width step. `extentOfGap`'s loose fallback stays as the overlap screen for third columns
   and for every same-wall swap. Its comment says why. Changing it could move a non-corner verdict (AC-J16).

**Reachability** [inf]: only through a crafted or legacy frozen map. No editor path to an off-grid gap was looked for.

**Owner:** W1b fixes it. The fix is in `move-neighbour.ts`, which is already W1b's file.

### Ruling 3 — three readings decision 3 and 4 left open (W1a QA)

The implementation and QA's oracle both chose the same reading for each. That agreement is not evidence, so each is
ruled here on its own merits.

1. **"Past" the far edge means starting at it or beyond it** (within `EDGE_TOLERANCE_MM`). **Confirmed.**
   - A column that starts inside the assembly is never a partner, and it never jumps. This is the same principle as
     decision 6a: it stands over the corner.
   - If it reaches into the partner's span, decision 6 refuses `MOVE_COLUMNS_NOT_ALIGNED`.
   - If it ends short of the partner, the gap between them is unrecorded space. That is decision 3's known limit, and no
     generated or editor-reached state holds it [inf].
2. **A corner side faces the corner's end of its wall** (`cornerEndOf`). Decision 3's nearest-column test is asked
   only on that side. **Confirmed.**
   - Read literally, decision 3 would carry a cabinet standing over the leg across the very corner it stands on: an
     assembly gap abuts it on its far side.
   - The pinned codes for the crafted wall cabinet over a U's left X-leg
     (`move-across-corner.adversarial.test.ts`, *"is not carried across the corner…"* [src]) are the swap path's:
     `MOVE_COLUMNS_NOT_ALIGNED` toward higher, and `MOVE_NO_NEIGHBOUR` toward lower (the wall end).
   - The seeded witness of ruling 1 is the other direction: it faces the corner with an assembly column ahead, so step
     2a refuses it.
3. **A tie between partners goes to the widest, then to the key** (`partnerPastTheCorner` [src]). **Confirmed.**
   - This is parity with ADR 0191's swap (`widestSpan`). Of two columns that start at the same edge, the widest is the
     one standing through the stack.
   - For backlog 4's 800 base under two 400 uppers as the partner:
     - a selected column of **800** meets the 800 base, the width agrees, and the 400 upper overlaps the partner's
       span: `MOVE_COLUMNS_NOT_ALIGNED` (plan §8 row 9);
     - a selected column of 600 reads `MOVE_ACROSS_CORNER_WIDTH_DIFFERS` {600, 800}, by decision 12's width-first
       order (AC-J18's first witness).

     Plan §8 row 9 now names the 800 selection.

### Ruling 4 — record corrections and test substitutions (W1a QA)

- **What "large U" means.** "A large U" is a U whose three entered walls total 10 000 mm or more: A + B + C ≥
  `LARGE_U_TOTAL_MM`, 10 000 (`generation/run-layout.ts:127-141` [src]; ADR 0110 O4 as quoted in ADR 0193). It is
  not wall A alone. This record's sweep row on ADR 0193 d5, *"(wall A, 10 000 mm and over)"*, and plan §8 row 14 are
  corrected accordingly.
- **Plan §8 row 17: accepted, redirected.** QA reports that no span stands past a wall's end in 504 preset adaptations
  [relayed]. So the *"preset adapted"* reproducer is dropped, and a crafted document stands in. Conditions:
  - the overflowing column must **be the partner** by decision 4: abutting the far-wall assembly's far edge, with no
    recorded column between;
  - it must not lean on decision 3's known limit. A column at 2000..2600 on wall B reaches the partner role only across
    unrecorded space, so it is not acceptable;
  - build it in an L whose wall B ends inside that column, by 1 mm as `OVERFLOWING_KITCHEN_L_DESIGN` does (ADR 0083
    d3), and check the far edge the room derives.
- **AC-J7's reload: accepted, made explicit.**
  - The stored form keeps one interval per column (`toColumnExtent`, `void-engine.ts:695` [src], decision 7). So a
    crafted multi-region frozen entry legitimately collapses on reload.
  - The reload half compares the document and the derived openings (`recomputeVoids`), **not** the frozen map.
  - It is asserted only on worlds whose start survives its own round trip with the same openings. The excluded worlds
    are counted and reported.
  - The *must-not* on `regions` is asserted **in memory**, on the command's output: each moved entry's `regions` is
    deep-equal to its entry before the move.
- **The message's ICU form** (no ruling needed). The shipped message uses `select` on a string argument, `partnerKind`
  (the web maps `isPartnerEmpty` to it), as `BAND_MISMATCH` does. The plan drafted `selectordinal`. The note at
  `content.ts:324` concerns a **select-only** message. This message also interpolates `label`, `widthMm` and
  `partnerWidthMm`. The owner approved the wording (OQ-1), not the ICU form. The domain param stays `isPartnerEmpty`,
  as decision 5 names it. The web typecheck was not run for this note: QA's green owns it.

### Ruling 5 — a column standing over the corner is skipped when ranking, on both walls (W1a logic review F1, F2)

This ruling was added to the same note on the same day, after the W1a logic review.

**Classification:** a contract gap in decision 3. Decision 2 already stated the intended outcome: *"Suppose a cabinet
the customer inserted stands over the corner leg. It is a third column. It refuses a jump only if it overlaps the
selected column's span or the partner's span (decision 6)."* Decision 3's ranking did not carry that outcome through.

**Terms used in this ruling:**
- A **column over the corner** (on one wall, for one corner) is a column outside that corner's assembly whose span
  overlaps a member of the assembly. Example: a customer's wall cabinet inserted into the U's upper-row space over an
  X-leg.
- A wall's **parity** is whether its entered length in millimetres is odd or even.

**What was found** (relayed by the coordinator from the logic review; reproduced *[scratch]* on the W1a tree with
`/private/tmp/claude-501/s/725396806589/scratchpad/adj/probe3.test.ts`, run 2026-12-09). The rooms are generated U
rooms at depth 600, with B 3540 and C 3653. In each, `wall-cabinet` is inserted into the wide member-less column over
wall A's right X-leg.

| Wall A | Inserted cabinet | `n9` (wall A) toward higher | `n4` (wall C, 900..1500) toward lower |
| --- | --- | --- | --- |
| 2827 (odd) | 1926..2726, y0 1500 | `MOVE_COLUMNS_NOT_ALIGNED` (`n9` is 1500..1926) | `MOVE_ACROSS_CORNER_WIDTH_DIFFERS` {600, 426} |
| 2828 (even) | 1928..2728, y0 1500 | `MOVE_ACROSS_CORNER_WIDTH_DIFFERS` {428, 600} | `MOVE_ACROSS_CORNER_WIDTH_DIFFERS` {600, 428} |

How the two parities diverge:
- **Odd wall A.** The inserted cabinet stands 0 mm from `n9`, and the X-leg 1 mm away (the unrecorded space of
  *Context*). So the nearest column on `n9`'s side is a column over the corner, not the assembly, and the side is not a
  corner side. It falls to ADR 0191's swap, where the X-leg stands across the pair.
- **Even wall A.** Both stand at 0 mm, and the assembly wins the tie.
- **From wall C.** The partner search already skips the cabinet, because it starts inside the assembly (ruling 3.1).
  So wall C finds `n9` at both parities.

At equal widths, W1b would therefore accept C→A and refuse A→C on the odd wall. That breaks AC-J14's jump back. It
also makes a verdict depend on parity, which no customer can see.

**Ruling (amends decision 3).** When decision 3 ranks the nearest column on the pressed side, a column over that
corner is **skipped**, in the same way unrecorded space is ignored. The partner search of decision 4 already skips it
(ruling 3.1). Both walls now rank the same way:
- the corner side and the partner are found whatever wall A's parity;
- a column over the corner never moves, and never stands "between";
- it refuses a jump only:
  - through decision 6, where it overlaps the selected column's span or the partner's span; or
  - through decision 6a, where it is itself the selection.

With this ruling, the odd room's `n9` toward higher is a corner side with partner `n4`, and it reads
`MOVE_ACROSS_CORNER_WIDTH_DIFFERS` {426, 600}. This mirrors `n4` toward lower.

**Alternative considered: treat a column over the corner as "between"** (the coordinator's suggestion). Under it, a
wall cabinet the customer puts in the corner's upper-row space would disable the jump on both walls, at either parity.
That would happen even though the cabinet overlaps neither span and a jump exchanges spans exactly (decision 9).
Rejected: it contradicts decision 2's stated outcome, and it refuses a move that cannot collide.

**What does not change:**
- the swap path, for every side that is not a corner side;
- decision 3's tie rule (an assembly member wins);
- ruling 3.2: a side facing away from the corner is never a corner side;
- ruling 1: the seeded `p10` is itself the column over the corner, so decision 6a refuses it.

On generated rooms, no occupied column stands over a corner [inf: in generated shells the row over the leg is the
structural wall unit or member-less]. So AC-J16's verdicts should not move. W1b reports the count.

**F2: a doc comment is false.** The comment on `partnerPastTheCorner` (`corner-assembly.ts:77-79` [src]) says a
straddling column *"overlaps the partner or a pair's span and refuses the move as not aligned"*. The odd room
contradicts it: the cabinet at 1926..2726 straddles wall A's far edge (1927) and only touches the partner `n9`
(1500..1926). It refuses nothing, and it should refuse nothing. The comment is reworded under this ruling (plan W1b
item (1a)(v)).

## Dated note — 2026-12-09: a refused verdict says whether its side faces a corner (W2 plan gap; architect; appended)

This note extends decision 11. It overturns nothing: no owner ruling, no refusal order, no copy and no verdict code
changes. It closes a gap in the M17 plan's W2 item (1), which the coordinator raised before W2 was dispatched for QA.

**Classification: a contract gap in decision 11.** It is not an implementation defect: W2's `isBesideCornerVerdict`
(`apps/web/src/panel/panel-model.ts`, uncommitted W2 diff [src]) does exactly what the plan's W2 item (1) asks. The
plan asked for something the verdict cannot carry.

**The gap.**
- The confirmation after an ordinary move adds *"…, lângă dulapul de colț."* when the pressed side's button
  `isBesideCorner`. The panel reads this off the section as it stands after the move.
- W2 sets the flag when the verdict is an available jump, or is refused with `MOVE_TOWARD_CORNER` or
  `MOVE_ACROSS_CORNER_WIDTH_DIFFERS`.
- Decision 12 steps 2a and 5 to 7 can refuse a corner side later in the chain. They use `MOVE_COLUMNS_NOT_ALIGNED`,
  `NON_INTEGER_MILLIMETRES`, `COLUMN_MISMATCH`, `MOVE_KEY_COLLISION`, drift or `MOVE_HOOD_OVERLAPS`.
- Every one of those codes also occurs on sides that face no corner. The app cannot tell the two apart from the code.
- Decision 11 forbids the app from working the corner out itself.
- So on those sides the clause is lost. Before M17 every corner side refused `MOVE_TOWARD_CORNER`, which gave the
  clause (plan §11.2b: 1,611,810 of 1,611,810 corner sides on the W0 grid *[scratch]*). Plan R5 names exactly this
  risk.

**Witness** [src, run 2026-12-09 at `bd6c0696`]. `move-across-corner.resite.adversarial.test.ts`, *"refuses an 800
mm hood over a 600 mm hob, which would meet the wall-row corner piece, and changes nothing"*, passes. It builds a crafted
L: hob column `H` on wall A at 900..1500 under an 800 mm hood, and an equal-width partner `P` on wall B at 900..1500.
`H-base` toward lower refuses `MOVE_HOOD_OVERLAPS`. That design is what an ordinary move leaves behind when it carries
such a hob from 1500..2100 down to beside the corner [inf: falsified if the swap that writes it is refused]. On it, W2's
rule would drop the clause.

**How often** *[scratch]*:
- **Generated rooms: never.** The W1b after-run of `CENSUS_MODE=move-verdicts` covered 14,432,300 placement-directions
  at both depths (`/private/tmp/claude-501/s/725396806589/scratchpad/m17-w1b-2/mv.out`, with `compare.out` beside it,
  `CMP_EXIT=0`). Its corner sides carry only three outcomes:
  - `accepted`: 808,206;
  - `MOVE_ACROSS_CORNER_WIDTH_DIFFERS`: 786,168;
  - `MOVE_TOWARD_CORNER`: 17,436.

  None of the late codes appears.
- **After an edit: not measured.** The gap appears only once the customer has edited the room: a hood widened, a
  crafted or stored document, or a move made after an edit. The census generates rooms and makes one move from each,
  so it never reaches that state. This decision does not depend on the frequency: decision 12 allows these codes on a
  corner side, so the gap is reachable by construction.

**Ruling (extends decision 11).**
- The `refused` arm of `MoveVerdict` (`queries/position-actions.ts`) gains a required `towardCorner: boolean`.
- It is true exactly when the command judged that side to face a corner. That is:
  - the selected column is found and holds no structural member; and
  - either decision 3 holds on that side (`cornerBesideSelected`, so `resolveMovePlan` takes the jump branch), or the
    column abutting on that side holds a corner piece (the swap path's `MOVE_TOWARD_CORNER`).
- `commands/move-neighbour.ts` answers it with one exported predicate. The predicate uses the same two helpers that
  `resolveMovePlan` branches on, so the flag and the branch cannot disagree.
- The `available` arm is unchanged. Its `acrossCorner` already gives the same answer there, because a corner side never
  swaps: `resolveMovePlan` sends it only to the jump, and an accepted jump always writes another wall.
- The panel reads `acrossCorner` on an available verdict and `towardCorner` on a refused one. It lists no refusal codes.

**Why this shape:**
- **One source.** The command already makes this judgement at a single branch. Exporting it adds no new rule, and the
  app re-derives nothing (decision 11).
- **The old meaning comes back unchanged.** Before M17, `isBesideCorner` meant "this side refused `MOVE_TOWARD_CORNER`",
  and that refusal was exactly "the command judged this side to face a corner". The second disjunct keeps the swap
  path's `MOVE_TOWARD_CORNER` covered. On the W0 grid it never occurs: no non-corner side refused `MOVE_TOWARD_CORNER`
  (plan §11.2b) *[scratch]*. But nothing makes it unreachable, so it stays covered.
- **Required on the refused arm only.** As a required field, the type checker flags every refused fixture that omits it.
  Putting it on the available arm as well would duplicate `acrossCorner` and change every available fixture W1b has
  just updated, for no new information.

**Alternatives considered:**
- **(b) Accept R5 for the late codes.** The clause would drop, on edited rooms only, wherever a corner side is refused
  for a reason that is not about the corner. Rejected:
  - the fix is three production files and adds no rule;
  - accepting R5 would leave the app a confirmation whose meaning depends on which refusal won.
- **Extend W2's code list** with `MOVE_HOOD_OVERLAPS`, `MOVE_COLUMNS_NOT_ALIGNED` and the rest. Rejected: every one of
  them also occurs away from a corner, so the clause would appear beside no corner. The rule would be wrong in the
  other direction.
- **`towardCorner` on both arms.** Rejected above: it duplicates `acrossCorner`.
- **Carry the flag on `RejectionDetail` or `CommandResult`.** Rejected: plan §5 step 5 keeps `command-result.ts`
  unedited, and the flag describes the side the customer pressed, not the refusal.

**What does not change:**
- `moveColumn`'s verdicts, codes, designs and frozen maps. AC-J16 is re-run as a check, not assumed.
- The refusal order in decision 12.
- The confirmation copy (OQ-1).
- W2's rule that `acrossCorner` is read before `isBesideCorner`.

The plan's W2 row, AC-JU5 and R5 carry the matching amendment.
