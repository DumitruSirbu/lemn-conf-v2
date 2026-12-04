# ADR 0192 — A width growth may not spend an empty column whose strip puts a cabinet into another, and ADR 0122's growths stay

Status: **Accepted, coordinator classification, 2026-12-04; the owner was informed on 2026-12-04.** This is a defect
classification and a repair shape. It is not an owner ruling. The owner may overturn it with a dated record.
Date: 2026-12-04
Type: Decision (an implementation defect classified, with the shape of its repair)
Milestone: M15 wave **W1b** ([`milestones/M15-cabinet-move-and-extend.md`](../milestones/M15-cabinet-move-and-extend.md),
§6, §9 *Width growth never collides (W1b)*, §12 G-Q5, §13)
Relates to: [ADR 0122](0122-a-wall-cabinet-may-widen-over-floor-nothing-records-and-the-column-model-is-why.md) (**not
overturned**: see *Why this does not overturn ADR 0122*); [ADR 0031](0031-a-resize-moves-a-whole-column-into-adjacent-empty-space.md)
(the detail this repairs the code toward); [ADR 0035](0035-width-is-a-bounded-stepper-not-a-menu-of-sizes.md) decision 7
(unchanged); [ADR 0191](0191-a-selected-cabinet-moves-by-swapping-its-column-with-the-neighbour-and-extends-into-an-adjacent-empty-space.md)
decision 5 and its dated correction of 2026-12-04 (the correction's band-coverage clause is **superseded** here; see
decision 5)

**Evidence tiers** (`best-practices/documentation.md`):

- *[doc]*: quoted from this repository, with its location;
- *[src]*: read in source at HEAD `71009de4` on 2026-12-04;
- *[relayed]*: measured by the coordinator or a developer and relayed to the architect, not run by the architect;
- *[inf]*: the architect's inference, with what would falsify it.

The architect ran nothing except `git` and `grep`.

## Context

### The finding (G-Q5, measured in M15 W0b)

**The witness** [relayed; the coordinator reproduced it at HEAD and at `4a54fa78`, the commit before M15's code]:

- **The room:** a U with `widthMm` 2700, `depthMm` 1600, `wallCMm` 5700, height 2600, cabinet depth 600, generated with
  the fake probe. The design validates clean.
- **The step:** `setWidth` takes `n1` (`base-sink`, wall A, along 900 to 1500, 600 wide) to 650. **It is accepted.**
- **The result:** `n1` spans 850 to 1500. That overlaps `p25` (`base-corner-x-900`, wall A, along 0 to 900, `y0` 0,
  `h` 0.82) by 50 mm along the wall, in the base band.
- **The funding column:** the wall-row-only strip `A|0.85` (`w` 100, `regions` [1.5, 2.6]).
- **The validator:** `validateDesignForCatalog` reports `COLUMN_EXTENT_OVERLAPS_PLACEMENT` twice and
  `COLUMN_EXTENT_HAS_NO_MEMBER` once. All three have severity `"refusal"` (`validate-design.ts:184`, `:193` [src]).
- **The save:** `refuseUnexecutableDesign` (`apps/web/src/app/api/designs/[id]/route.ts:323` [src]) refuses a design
  with any refusal-severity issue, and the route answers 400 [relayed].

**How often** [relayed; a developer ran the full grid with the M15 census harness, `scripts/m15-census/`]:

- On the U grid, **98 812 of 128 437** accepted +50 growths per depth leave two same-wall frames overlapping that did
  not overlap before. That is **197 624** over both depths.
- **0** on L and linear.
- By body: `base-sink` 84 254, `base-cabinet` 63 420, `base-panbank` 29 298, `base-3drawer` 20 652.
- The same 197 624 is exactly the number of *Extinde* offers whose gap column's `regions` are 1500 to 2600, the
  wall-row-only strips on a large U's wall A (M15 §13).

### The mechanism [src]

- **What can fund a growth.** `findAdjacentEmptyColumn` (`plan-width-funding.ts:172-193`) admits any column on the
  same wall that:
  - has no record filed under its key;
  - has a facing edge that meets the run's edge.

  It never asks what stands in the strip under another key. Columns are keyed per body and may overlap (§3.2), so a
  wall-row-only strip sits above a base that belongs to a different column.
- **The band check is a shrink check.** `recordsTheStripAShrinkHandsOver` (`:223-230`) returns `true` on any growth.
  That is ADR 0122's deliberate asymmetry, and its comment says so.
- **The only post-rebuild check looks at openings, not bodies.** `applyColumnResize` (`set-width.ts:321-369`) refuses
  a side only for `opensAnOpeningOverABody` (`validate-width-result.ts:36-44`). That asks whether a derived opening now
  lies over a body. It never asks whether a body now lies over a body.
- **The validator does not compare placements with each other** [doc: the harness README, *G-Q5*: "The design's own
  validator never checks placements against each other (`validate-design.ts`, `WallSpan`)"]. The overlap surfaces only
  indirectly, through the moved frozen extents (`COLUMN_EXTENT_OVERLAPS_PLACEMENT`).

## Classification: an implementation defect

**The rule exists, and the code does not implement it.** ADR 0031, *Three details decided by the coordinator*
(line 145) [doc]: *"**The empty column must be empty at every level**, matching scope. A column empty only at the level
being edited does not qualify, because the resize moves all levels."*

The reason given is that **the resize moves all levels**. Read that way, the column must be empty at every level the
moving bodies occupy. Nothing may stand in the strip they move into, in their bands [inf: the reading of the
detail's stated reason; it would be falsified by an ADR 0031 passage requiring member-less at every height
whatever the moving bodies occupy, which would also refuse ADR 0122's leftward growths, below]. The code reads the
rule as "no record under this column's key", and that is narrower than the rule.

**It is not a test-fidelity problem.**

- The harness counts the command's own output, with the overlap predicate the command uses.
- The system's own validator refuses the result.
- The save route rejects the result. A customer's edit is accepted in the editor, then refused at the save.

**It is not a contract gap.** No ruling is missing. What the result must not be (two cabinets in one place, a
document the server refuses) is already stated: ADR 0031's detail; the validator's severity table (ADR 0069); and
the save seam.

### Why this is not ADR 0122's case

| | ADR 0122's 20 growths | G-Q5's 197 624 growths |
| --- | --- | --- |
| What grows | `p10` / `p16`, wall-row cabinets (`KITCHEN_L_DESIGN`) | wall-A bases (`base-sink`, `base-cabinet`, `base-panbank`, `base-3drawer`) |
| Into what | a cleared column, empty in the moving bodies' bands | a wall-row-only strip over another column's base |
| Physical result | **no collision**: a cabinet over floor nothing records | **a collision**: one cabinet inside another, 50 mm per step |
| Validator | not reported as refused [doc: 0122 measures only `unrecordedFloorStripsMm`] | three refusal-severity issues [relayed] |
| Save | not reported as refused | 400 [relayed] |
| What 0122 calls it | *"a representational gap"* that *"may render as an ordinary cabinet over ordinary floor"* [doc, 0122 *What this record does NOT claim*] | a body standing where another stands |
| What the owner ruled | keep it (0122 decision 1) | never put before the owner. 0122's three options and their measurements were all about unrecorded floor |

## Decisions

1. **A growth's funding side is refused when the side's rebuilt result puts a cabinet into another one.** The test
   is a **difference** taken on the attempt's rebuilt records. The side is refused when its result contains a pair of
   same-wall placement frames, overlapping along the wall **and** in height, that did not overlap in the start.
   - **It is the last check in `applyColumnResize`.** It runs after the rebuild refusals, `refuseColumnDrift` and
     `opensAnOpeningOverABody`, and only an attempt that would otherwise succeed reaches it.
     - So a side that already failed for another reason keeps its reason.
     - A growth that was refused before keeps its refusal detail exactly, by construction.
     - Run first, it would turn an `opens_a_gap` side into `absent`, and that can flip `RESIZE_OPENS_GAP` to
       `NO_EMPTY_SPACE`.
   - "Overlapping" is the existing predicate: a positive gap above `OVERLAP_EPSILON_M`, so abutting is not
     overlapping (`centredSpansOverlap`, `validate-width-result.ts:96-106` [src]).
   - Frames are §3.1 frames, never mesh bounds.
   - **One predicate, shared.** W1's `framesOverlap` and `verticalExtentOverlaps` (`move-hood-overlap.ts:41-68` [src])
     are exported once and used by both the move's hood check and this guard. No third copy is written.
2. **The refused side reports `absent`, the scan goes on to the other side, and no code or copy is added.**
   - **The reason fits.** `absent`'s own definition already covers the shrink analogue: *"a shrink's only abutting
     column could not record the strip"* (`rejection.ts:96-99` [src]). The customer's sentence, *"în stânga nu este
     spațiu liber"* (`ro.json:712` [src]), is true at the band that matters: no free space stands there at the moving
     cabinet's height.
   - **The code falls out unchanged.** When neither side funds the growth, `refuseNoSideFunds` (`plan-width-funding.ts:111-132`
     [src]) picks the code exactly as today. With both sides `absent` that is `NO_EMPTY_SPACE`.
   - No change to `content.ts`, `ro.json` or `ru.json`, and no new Russian copy to approve.
3. **Growths only; the shrink path is untouched.**
   - `recordsTheStripAShrinkHandsOver`, its `deltaMm >= 0` early return and its comment stay **byte-identical**.
   - `fundingScan`, `vacatedEmptySpace`, `EMPTY_SPACE_ORDER` and `byFundingCapacity` are unchanged.
   - Whether a shrink can create a frame overlap is measured by W1b's QA as an anti-invariant. It is not changed in
     W1b.
4. **The side the scan already selected is the one judged.** As with the shrink guard (`plan-width-funding.ts:219-222`
   [src]), the guard is not folded into `findAdjacentEmptyColumn`'s filter. Two reasons:
   - a filter there would let a narrower column on the same edge win (`byFundingCapacity`);
   - which column a resize spends is a product question (`:195-198` [src]).

   W1b's QA counts how many refusals had a second abutting candidate on the refused side that would not collide. That
   count is the trigger data for any later change (ADR 0118's form).
5. **An overlap that already existed never refuses a growth**, for AC-M15's reason (M15 §9, coordinator ruling of
   2026-12-04): refusing it would not remove the overlap, and the customer may be widening to cure something else.
6. ***Extinde* is offered if and only if `setWidth` accepts it, again.**
   - ADR 0191 decision 5 states *"It is offered if and only if the command accepts it"* [doc].
   - Its dated correction of 2026-12-04 added a band-coverage test **in the query**, *"so `setWidth` and ADR 0122
     decision 2 are unchanged"* [doc].
   - **That clause is superseded.** The query keeps no band test of its own. The correction's other half, *"only
     where no two frames would overlap"*, now holds **in the command**, so the query inherits it by running
     `setWidth`.
   - A coverage test in the query would break decision 5's "if and only if" on any non-colliding growth that the frozen
     `regions` fail to cover (see alternative A).
7. **Stop rule.** If W1b's measure finds an accepted growth that collided with nothing and is now refused, or now
   produces a different design, the wave stops for an owner ruling. The fix then reaches beyond collisions, which this
   record does not license.

## Why this does not overturn ADR 0122

- **Decision 1 (the growth ships): kept.**
  - The 20 growths collide with nothing, so decision 1 of this record cannot refuse them.
  - Both families that `qa-w5c.enumeration.test.ts` pins stay accepted:
    - growing `p10` / `p16` rightward into the cleared sink column `A|1.30`, which is 0122's measured case;
    - growing them leftward into the cleared `A|0.30`, a **wall-row-only column standing over the corner base `p25`**.
  - The second family is the structural twin of G-Q5's witness. It is accepted for the right reason: `p10`'s bands
    (1.5 to 2.6) do not meet `p25`'s (0 to 0.82) [src: `kitchen-l-design.ts:830-860`].
- **Decision 2 (the asymmetry is deliberate): kept, to the byte.** The guard 0122 names is
  `recordsTheStripAShrinkHandsOver`. It is not edited (decision 3).
  - 0122's "symmetric form" refused the 20 by asking the funding strip's recorded bands to be recorded by the growing
    column too: the floor-accountability mirror [inf, from 24ca2bc's message, *"Symmetric containment fixes them by
    REFUSING them"*. The 20's cleared column holds the floor band and `A|0.75` does not, and only that mirror refuses
    them. Falsified if that guard's code is found and reads otherwise].
  - This record asks nothing about recorded bands. It asks whether bodies collide.
- **Decision 3 (the refusal option is refused): kept.** What 0122 refused was taking a working, non-colliding action
  away to close a bookkeeping gap. A colliding growth is not a working action: the server refuses its result at save.
  It was never among the options the owner weighed.
- **Decision 4 (per-band extents are the proper repair): untouched.** This record changes no model and is not its
  trigger.
- **0122's nine assertions across six files.** Neither 0122 nor `24ca2bc`'s message names the files [doc]. So the
  regression criterion is operational, not a list (M15 §9, AC-C3):
  - the full suite stays green;
  - no existing assertion under `tests/` is edited;
  - the enumeration test's `A|0.30` and `A|1.30` rows are unchanged and green.

## Alternatives considered

- **A. Band coverage: the funding column's `regions` must cover every band of the growing column.** In code it is
  `recordsTheStripAShrinkHandsOver` with its `deltaMm >= 0` early return deleted. **Rejected.**
  - **It can refuse a growth that collides with nothing.** `regions` are load-time member bands, frozen and never
    recomputed (`void-engine.ts:460-465`, `:485` [src]). They are not a map of free space:
    - the air between a base and a wall cabinet is in no region;
    - two neighbouring columns' wall rows can differ in height (the 750 mm wall cabinet over the fridge at 1850,
      against 700 mm rows at 1500);
    - a resize rebuilds a seeded 820 mm base at 860 mm (ADR 0031's dated note).

    A growing column whose bands overrun a cleared neighbour's frozen bands by any of these fails coverage while
    colliding with nothing [inf: W1b's QA is asked to build one such witness; if none can be built on the editor's
    reachable states, this argument falls back on the next two].
  - **It can accept a growth that collides.** It reads only the funding column's own record. A body under another key
    that stands in the strip is invisible to it. The overlapping-column geometry that produced G-Q5 is exactly that
    case, met from the other side [inf].
  - **It reads as the thing 0122 forbids.** Deleting that early return is "making the guard symmetric" to any reviewer
    of the diff, whichever direction the containment runs. Decision 2 of 0122 asks for a ruling before that.
- **B′. The same collision test, asked before the rebuild** from the current frames and the planned extent. This is
  cheaper: no probe run for a doomed side. **Rejected**, because it is not exact:
  - it misses a hood re-centred over the grown run (ADR 0035 decision 6);
  - it misses a member rebuilt at a different height;
  - it would refuse a growth beside a pair that already overlapped across the edge.

  The post-rebuild difference is the only form that, by construction, cannot refuse a growth that adds no overlap.
- **C. A new per-side reason** (for example `occupied_at_level`), or a new code. **Rejected for W1b.**
  - `resolveEmptySpaceSide` (`content.ts:326-362` [src]) switches exhaustively with `assertNever`. A new reason
    therefore needs:
    - two new `selectordinal` arms in `ro.json:712`;
    - a Russian draft awaiting approval (ADR 0095);
    - web files in a domain wave.
  - The customer-facing fact is already true under `absent`.
  - A sharper sentence can follow if the owner asks for one.
- **D. `RESIZE_OPENS_GAP` / `opens_a_gap`.** **Rejected.** Its sentence, *"s-ar obține un spațiu liber peste alte
  dulapuri"* (`ro.json:712` [src]), describes an opening over a body. Here a body stands over a body. The code would
  name the wrong fact.
- **E. Keep the guard in the *Extinde* query only** (ADR 0191's dated correction as written). **Rejected.** The +50
  stepper (`width-steps.ts`, which runs `setWidth`) would still offer, and the command would still accept, all 197 624
  colliding growths. Each one ends in a refused save.
- **F. The mirror guard** (0122's symmetric containment). **Rejected by ADR 0122 decision 3**, and it is aimed at
  recorded floor, not at collisions.

## Consequences

- On the affected bodies (U, wall A), the width stepper's `+50` becomes disabled. Its reason is the existing
  `NO_EMPTY_SPACE` sentence, unless the other side funds the growth. *Extinde*'s U offers fall by the colliding ones.
  W1b records both figures.
- Generation is untouched. It calls `setWidth` for its pending resizes, and generated designs never start with an
  overlapping pair. So the census baseline digest stays byte-identical [inf: falsified by M15 AC-P3 at W1b].
- ADR 0122's 20 growths and their unrecorded floor remain exactly as 0122 records them.
- **Owed by the scribe, outside this record:**
  - the `docs/decisions/README.md` index row;
  - a dated pointer note on ADR 0191's *Dated correction — 2026-12-04*, saying its band-coverage clause is superseded
    by decision 6;
  - optionally, a dated note on ADR 0122 recording that its decisions stand, with a pointer here.

## Sweep

| Record | What it says | How it is settled |
| --- | --- | --- |
| ADR 0031, detail *"empty at every level, matching scope"* (line 145) | A funding column must be empty wherever the resize moves bodies. | **The rule this repairs the code toward** (decision 1). |
| ADR 0031 rules 2 and 3 | Width comes from an adjacent empty column, and the run total is conserved. | **Unchanged.** A refused side is one fewer funder. |
| ADR 0035 decision 7 | A shrink with no side creates its own strip. | **Unchanged** (decision 3). |
| ADR 0043 | A gap of any width is legal. | **Unchanged.** |
| ADR 0122 decisions 1 to 4 | The growth into an unrecorded floor ships, and the guard stays asymmetric. | **Kept** (*Why this does not overturn ADR 0122*). |
| ADR 0191 decision 5; its dated correction of 2026-12-04 | Offered iff accepted; band coverage in the query. | **Decision 5 kept, restored.** The correction's band-coverage clause is **superseded** by decision 6 here; its "no two frames overlap" half moves into the command. |
| M15 AC-M15 (coordinator ruling, 2026-12-04) | A pre-existing overlap never refuses a move. | **Applied to growths** (decision 5). |
| ADR 0069 decision 2 | Severity per validator code. | **Unchanged.** The result W1b prevents is one the table already refuses. |
| ADR 0110 *alternative D*; ADR 0166 decision 4 | Generation writes through the editor's commands. | **Respected.** No generation-only input; AC-P3 holds. |
