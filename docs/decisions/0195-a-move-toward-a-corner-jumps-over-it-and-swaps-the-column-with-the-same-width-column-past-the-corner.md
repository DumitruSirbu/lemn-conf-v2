# ADR 0195 — A move toward a corner jumps over it and swaps the column with the same-width column past the corner

Status: **Accepted, owner 2026-12-08.** It records three owner rulings of 2026-12-08 (relayed by the coordinator;
see *Owner request and rulings*). Decisions 2 and 4 to 12 are architect decisions; the owner accepted the record as
written the same day, including decision 4 (an empty space of the same width is a valid partner, OQ-3 (b)). OQ-1 (copy
as drafted) and OQ-2 (the camera stays still) were answered the same day; OQ-3 (a) was asked after W0 with its figure (U right corner 22.3 %, not the *[scratch]* 15 of 966) and the owner kept
same width only.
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
Milestone: M17 ([`milestones/M17-move-over-the-corner.md`](../milestones/M17-move-over-the-corner.md))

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
| DEVELOPMENT-SPEC §11 row 18 | A wall-only column gets no floor space invented under it. | **Followed.** A wall-only column over the corner leg is part of the corner assembly (decision 2) and never moves. |
| ADR 0166 d6 (F2) | The U's upper row over each corner stays two member-less columns standing over the corner base. | **Followed.** Those columns belong to the corner assembly (decision 2). This is what lets a U's wall A reach the jump at all (see *Context*, measured). |
| ADR 0135; ADR 0089 | The corner pieces stand on the runs' lines. At depth 700, wall B's and wall C's bodies stand +100 mm along their wall (base chain) and the wall-row corner piece +70 mm, a 30 mm residue between rows. | **Unchanged.** A jump writes the partner's span as it already stands (decision 7). No chain arithmetic is done, so the residue is untouched. After a jump, a depth change slides an arriving body by its own declared chain (decision 10). |
| ADR 0183 d4 | A wall body over the freestanding fridge is built 700 mm deep. `hasDeepWallBodyUnder` is live per column. | **Unchanged.** The fridge and the body over it are one column and travel together. The flag is re-answered over the new records. |
| ADR 0193 d5 | A large U's back wall (wall A, 10 000 mm and over) carries only the hood and its top in its upper rows. | **Not a constraint on the editor.** A jump may bring a column with uppers onto that wall, as an insert already can. It is the customer's explicit choice, as ADR 0191 *Consequences* records for a move [inf: falsified if any editor command refuses uppers on that wall today]. |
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
