# ADR 0193 — Generation hangs a top cabinet over every tall column, up to the 2600 mm line, and the U back wall keeps its exception

*Scope widened on acceptance (2026-12-06): the same rule applies where a preset becomes a design (decision 6). The file
name keeps its original wording.*

Status: **Accepted — 2026-12-06**, on the owner's answers to the M16 plan's §12 the same day [owner, in chat, relayed by
the coordinator]:

- **Q1, the default:** one 400 mm top over each tall column, up to the 2600 line, and nothing above 2600 anywhere.
- **Q2, changed from the default:** *"update also the presets"*.
- **Q9, the card note, answered later the same day:** *"why in general need this mention, just add the cabinets, don't
  mention this anywhere"*. The added tops are never mentioned. This is an **owner exception to ADR 0109 A3 item 3**
  (*"never silent"*) for this one completion (decision 6).
- **Deleting a column, asked after W1's QA the same day:** *"if the [tall] cabinet is removed, the above cabinet
  remains … let's keep it like for the fridge"*. The dependency note below stands as written: the delete leaves the
  top over an opening, and the neighbour's *Extinde* into that space waits until the top is deleted too.
- **Presets under another ceiling, asked after W1b's QA the same day (plan §12 items 11 and 12): B for both.** A preset
  saved under a ceiling below 2600 gets its tops in a room of 2600 or more; a fridge whose 750 mm cabinet the room's
  ceiling (2501 to 2599) removed gets a `ceiling − 1850` one. The same kitchen comes out however the preset was saved.

Proposed earlier the same day.

- **Decision 6 was rewritten on the Q2 answer.** As proposed, it left presets untouched. That reading is kept under
  *Alternatives considered* as rejected by the owner.
- **The mechanisms are the architect's.** Decisions 2 to 5 and 7, and decision 6's preset step, are reviewed at the
  Full tier in waves W1 and W1b.
- Nothing in this record is built.
Date: 2026-12-06
Type: Decision (owner ruling, relayed, plus the architect's mechanism)
Milestone: M16 — [`milestones/M16-selection-restyle-and-tops-over-tall-columns.md`](../milestones/M16-selection-restyle-and-tops-over-tall-columns.md),
waves W0, W1 and W1b

**Supersedes, for generated kitchens and for adapted presets (decision 6):**

- ADR 0110 Amendment O9 item 1's clause *"None over a fridge, a full-height column"*, for full-height columns. ADR 0183
  already superseded it for the freestanding fridge.
- ADR 0183 decision 3, the half about what is owed: *"The rule is the freestanding fridge's, not every full-height
  body's. E7 stands for `tall-oven-tower`, `tall-pantry` and `tall-fridge-housing` (default of owner question
  Q3-3)"*.
- ADR 0167 *Consequences*, *"Above a full-height body nothing changes (E7, O9)"*, for towers and pantries.
- ADR 0110 E7's last two sentences: *"The top row (2200–2600) stays uncomposed, as before; the space above a placed tower
  is an ordinary recorded column"*.

**Also supersedes** ADR 0183's sweep row for ADR 0109 Amendment E, *"Presets are not regenerated; a preset keeps what its
author placed"*, for the bodies this rule owes over.

The scribe writes the dated notes at the milestone's close (plan §6 W5). Nothing is struck in place.

**Evidence tiers.**

- **[owner]** The owner's words, relayed by the coordinator on 2026-12-06.
- **[doc]** Quoted from this repository, with its location.
- **[src]** Read at `f583ad87` on 2026-12-06.
- **[measured]** Two scratch probes the architect ran on 2026-12-06 at `f583ad87`. They are vitest files in the
  session scratchpad that call `generateKitchen` with the suite's fake probe at cabinet depth 600; they are not
  committed. **They are witnesses, not a census.** The class claim is W0's to measure.
- **[inf]** The architect's inference, with what would falsify it.

## Context

**The report** [owner, 2026-12-06]: *"On generating a kitchen, pretty often the above cabinets above the tall cabinets
at the edges are missing. So just put all the top cabinets, complete every empty space in this particular case. Like on
the edges, or if you have a fridge standalone, or if you have a tall cabinet, above it should be a cabinet."* The
screenshot shows an L at a 2900 mm ceiling, with a 2200 mm `tall-oven-tower` near the end of wall A and dashed empty
voids over it and over the column beside it.

**The ruling** [owner, 2026-12-06, relayed]: in a U kitchen, the middle (back) wall keeps its existing rule: no wall
(middle) cabinets and no top cabinets, with the hood over the hob as its only exception. Keep that unchanged.
Everywhere else, every tall body gets wall or top cabinets above it, filling the space to the top. This covers the tall
columns, the freestanding fridge and the run ends at the edges. The owner's words: *"on the top of high cabinets, it
should be with top cabinets everywhere."*

**Why the space is empty: a rule, not a defect.**

- ADR 0110 Amendment O9 item 1 [doc]: the generated top row is *"one 400 mm `wall-cabinet` at y 2200 over each generated
  wall cabinet and over the hood … **None** over a fridge, a full-height column or a corner piece"*.
- The top row is composed only over placed uppers (`insertTopRow`, `generate-kitchen.ts:960-996`, filtered by
  `isAPlacedUpper` [src]). An upper is never owed over a body whose declared top rises past the 1500 mm wall-row floor
  (E7; `risesIntoWallRow`, `upper-policy.ts:81-92` [src]).
- ADR 0183 made the freestanding fridge the one exception, through the catalogue declaration `wallBodyOverIt`
  (`wall-body-over-it.ts`; `catalog.ts:810` [src]). Its decision 3 kept E7 for the tower, the pantry and the housing,
  as the default answer to owner question Q3-3 [doc].
- `tall-pantry`, `tall-oven-tower` and `tall-fridge-housing` declare nothing (`catalog.ts:728-788` [src]), so
  `insertWhatIsOwedOverTheBodies` (`generate-kitchen.ts:895-925` [src]) skips them.

**What the space over a column is** [src]:

- The tall columns are declared `COLUMN_HEIGHT_MM = 2200` (`catalog.ts:230`), which is the top row's floor
  (`TOP_ROW_Y0_MM = 2200`, `push-to-open.ts:22`).
- The module grid ends at 2600 mm (`LEVELS`, `module-grid.ts:14-18`). `sliceLevels` (`void-engine.ts:952-958`) cuts no
  opening above it.
- So over a column, at any ceiling of 2600 mm or more, the room holds **one** opening, 2200 to 2600 (400 mm).
- `insertBody` refuses an opening shorter than `HEIGHT_FLEX_MIN_OPENING_MM = 400` (`insert-fit.ts:54`). Below a
  2600 mm ceiling nothing fits there.

**Measured** (the void probe; 7 rooms × ceilings 2600 and 2900; L 4100 × 3300, L 3500 × 2800, L 5200 × 3000, linear
4000, U 3000/2500/2500, U 3600/3000/3000, U 4500/3500/3000):

- Every wall-level or top-level void 200 mm or wider in the L, linear and smaller-U rooms was a 2200 + 400 opening over
  a `tall-oven-tower` or a `tall-pantry`.
- The voids were identical at 2900 and at 2600: nothing exists above 2600.
- In the large U (11 000 mm) the other empty voids were wall A's wall and top rows, which is N3 revised 11.
- L 5200 × 3000 reproduces the screenshot: a tower and two pantries at wall A's free end, three empty 400 mm openings.

**Measured** (the placement probe; the same five shapes at 2400, 2500, 2600, 2800, 2900 and 3000):

- No body stood over any tower or pantry at any ceiling.
- The fridge carried its `wall-cabinet` (y0 1850, 750 high) from 2600 up.
- At 2400 and 2500 the fridge's step was `not_placed` with `OPENING_TOO_SHORT`, as ADR 0183 Amendment A's table says.

**The U's back-wall rule, as recorded** [doc]:

- ADR 0110 *N3 revised* 11 (RQ7): *"The hood over the hob is mandatory in every U. In a large U, wall A's wall and top
  rows get no generated body, and generation only."*
- ADR 0110 O4: the large U is *"entered walls total 10 000 mm or more"*. It is read through one predicate,
  `isBackWallBaseOnly` (boundary 9 999 / 10 000).
- ADR 0167 D7: *"The U back wall keeps its exception, read as `isBackWallBaseOnly`"*. Its *Readings* paragraph adds:
  *"the middle (back) wall is read as the code's `isBackWallBaseOnly` … not every U. Falsified if the owner meant every
  U."*
- In code, `isOverABaseOnlyBackWall` (`upper-policy.ts:69-78` [src]) guards the uppers, and the top row follows them.
  **The over-body step does not consult it** (`generate-kitchen.ts:895-940` [src]).

## Decisions

1. **The owner's ruling (2026-12-06).** Over every tall body that generation places, it places the cabinet that fills
   the space above it, up to the top of the module grid. The one exception is the U back wall, which keeps N3 revised
   11 / O4 / ADR 0167 D7 unchanged.
   - **Reading [inf]:** "keep that unchanged" keeps the rule **as recorded**. That rule is the large U
     (`isBackWallBaseOnly`, ≥ 10 000 mm). It is not every U. A U under 10 m has uppers and tops on wall A today and
     keeps them.
   - **Falsified if** the owner says the back-wall exception should now apply to every U. That would be a new ruling
     about the uppers, not about the tops over tall bodies.
2. **Mechanism: ADR 0183's declaration and step, reused. No second path.**
   - `tall-pantry`, `tall-oven-tower` and `tall-fridge-housing` declare
     `wallBodyOverIt: { isOwedByGeneration: true, isBuiltToTheDeepestCabinetDepth: false }`.
   - The existing step `insertWhatIsOwedOverTheBodies` then inserts one `wall-cabinet` through `insertBody`. Its floor
     is the body's declared top (`overBodySpec`, `generate-kitchen.ts:943-957` [src]), 2200 for a column. Its span is
     the body's final span, after every absorb, fill and end-group move (ADR 0167 D4, Amendment C).
   - The step runs after the uppers and before the top row, as it does for the fridge.
   - The body is identified by its catalogue row, never by an id or a role name (ADR 0110 E7's own reason, ADR 0183
     decision 3).
   - `tall-fridge-housing` is not generated today (no reference under `generation/` [src]). It declares the same as
     the other columns, so a later generator change needs no second place to remember it.
3. **What fits, by ceiling.** One `wall-cabinet`, 400 mm high, 2200 to 2600, as wide as the column. This applies from a
   2600 mm ceiling up, which is the same millimetre at which `hasRoomForATopRow` switches the top row on
   (`upper-policy.ts:46-48` [src]).
   - **Below 2600 mm nothing fits.** The opening is 2200 to the ceiling, under 400 mm, and `insertBody` refuses it with
     `OPENING_TOO_SHORT`.
   - **At 2200 mm or below** there is no opening, and the step logs `NO_OPENING` without attempting anything.
   - Either way the step is **logged as not placed and nothing else changes** (ADR 0183 decision 2, the step's existing
     pattern).
   - **Above 2600 mm nothing is built, over a column or anywhere else.** The grid ends there (O9: *"a room of 3900 gets
     a 400 mm top cabinet with wall above it"*). Filling to the ceiling would be a kitchen-wide change to the grid. The
     owner kept that (Q1, 2026-12-06).
   - **A stacked upper plus top cannot exist over a column.** The column occupies the whole wall row. Over the fridge,
     the opening starts mid-level at 1850, so §4 rule 4 keeps it one opening (`collapseMidLevelStart`,
     `void-engine.ts:962-975` [src]). The fridge keeps ADR 0183's single cabinet, 651 to 750 mm high.
4. **Depth: the cabinet-depth line, by the existing arm. No new depth rule.**
   - A wall body over a full-height column is built to `columnBuildDepthMm`'s `hasFullHeightUnder` arm, the
     cabinet-depth line (`cabinet-depth-rule.ts:183-189` [src]; ADR 0101).
   - The 700 mm arm stays the fridge's alone, because only the fridge declares `isBuiltToTheDeepestCabinetDepth`. A
     column is cabinetry at the kitchen's own depth (`fullHeightUnit`, `depthRule: FOLLOWS_CABINET_DEPTH`,
     `catalog.ts:478-500` [src]). ADR 0183 rejected *"every full-height body"* for the 700 rule because the setting line
     over the tower and the pantry is flush or 38 mm recessed (ADR 0101's table, as ADR 0183 quotes it [doc]).
5. **The back wall is enforced in the step, by the one predicate.** The over-body step owes nothing over a placed body
   on wall A of a room where `isBackWallBaseOnly` holds. This is the predicate `isOverABaseOnlyBackWall` already reads
   for the uppers (O4: *"one predicate"*; ADR 0102: no second copy).
   - **Measured on three U rooms:** no tall body stood on wall A. The U's tall layout places its bodies on the fridge
     wall and the far wall (`u-tall-layout.ts:1-5` [src]).
   - W0 counts this over the whole grid. If the count is 0, the guard is a **declared witness** (ADR 0123's form): a
     ruled branch with an empty population, kept so the ruling holds by construction rather than by the layout's
     coincidence.
6. **Generation, and every preset as it becomes a design (owner, Q2, 2026-12-06). No stored row is rewritten.**
   - **Stored kitchens:** a stored design is never re-generated (ADR 0167, ADR 0183 decision 7). A kitchen generated
     before this change keeps its empty openings, and the customer can still insert into them.
   - **Presets: where.** The rule is applied in `adaptPresetToRoom`. It is the one path by which a preset becomes a
     design: `evaluatePresetOffers` adapts every preset Step 1 lists, and *Select* writes that adapted design
     (`evaluate-presets.ts:1-3`, `adapt-preset.ts:1-11` [src]).
   - **Presets: how.** A step runs after the free-end refill and before the hold at every depth, in the same probe
     lease. Over every placement whose row declares a wall body owed, by the **same** owing rule generation uses
     (decision 2, one shared predicate, ADR 0102), and not on a large U's wall A (decision 5), it inserts one
     `wall-cabinet` through `insertBody`.
     - It inserts only where **one empty opening spans exactly the body**, from its declared top.
     - Anything the author placed over any part of the span means nothing is added there: the author's work is never
       moved, removed or overlapped.
     - A refusal or a missing opening adds nothing and is never a reason not to offer the preset.
     - The fridge is included, because it declares the rule.
   - **Presets: what the card says: nothing (owner, Q9, 2026-12-06).** *"just add the cabinets, don't mention this
     anywhere"*.
     - The added tops are **never mentioned**: no card note, no carousel note, no copy anywhere.
     - They are **not** part of the adaptation's changes. They do not enter `added`, so `isUnchanged` and Step 1's order
       (`orderPresetOffers`) do not move, and the existing *„Ajustată ca să intre în camera ta"* note keeps meaning
       room changes only.
     - No separate declared list is kept either: nothing reads it, and the tops are visible in the adapted design's
       placements, where the tests look (M16 plan W1b item 3).
     - **This is an owner exception to ADR 0109 A3 item 3** (*"The card declares every change … Never silent"*), for
       this one completion only. Every other change the adaptation makes is still declared on the card.
   - **Stored presets are not rewritten in any database.** The stored document stays as its author saved it, and the
     tops appear in the design a customer receives.
     - Consequence [inf]: the author's own staff preview, and any stored card picture, show the preset without them.
       Falsified if the staff preview runs the adaptation.
     - Rewriting stored rows would be a data change on preview and production. It is the owner's decision to take and
       run by a runbook (`best-practices/environments-and-resources.md`), raised as M16 plan §12 question 8, default
       *no rewrite*. Re-saving a preset in the editor stores the tops.
7. **Price and look follow the existing top row.**
   - Each new body is an ordinary `wall-cabinet`: one `cabinet.wall-cabinet` line plus its hardware, priced at its
     width by ADR 0175, with no surcharge.
   - It is push-to-open by its slot (y0 ≥ 2200; ADR 0011 Gap C; DEVELOPMENT-SPEC §11 row 13).
   - Its role is `over-body`, so no Step 1 row counts it (`over-body-policy.ts` header [src]).

## Coordinate anchors, scaling and structural dependency (product-invariants)

- **Anchor:** the back face is on the wall plane (`seatedOnWallPlane`), and the floor is the column's declared top
  (2200). The along-wall centre is the column's own centre and the width is the column's own width. Wall-local, then
  the wall's transform, then the room's reflection (ADR 0129 D4) — the same as every body.
- **Scaling:**
  - width follows the column, including a pantry widened by an absorb (ADR 0167 Amendment C, whole millimetres);
  - height follows the opening per §5.2, which is 400 wherever the cabinet is placed;
  - depth is the cabinet-depth line (decision 4).
- **Dependency:** the cabinet depends on the column under it.
  - Deleting the column leaves the cabinet hanging over an opening, as ADR 0183 says of the fridge. The delete re-plans
    nothing (ADR 0103).
  - Deleting the cabinet restores one 2200 to 2600 opening.

## Alternatives considered

- **Compose the top row over columns.** That is a second path, keyed to a role (`isAPlacedUpper` reads `upper` /
  `hood`), beside the declared one. Rejected (ADR 0102; ADR 0110 E7's own reason).
- **Extend the 700 mm fridge rule to columns.** Rejected by ADR 0183's own alternatives and by decision 4 above: the
  columns are cabinet depth.
- **A taller or stacked body over the fridge**, to read as "wall plus top". Not possible: one opening (decision 3). It
  is also not asked; ADR 0183 stands.
- **Fill to the ceiling.** This is a grid change for the whole kitchen, not only over columns. **The owner declined it**
  (Q1, 2026-12-06: nothing above 2600 anywhere).
- **Skip the attempt below 2600** (the top row's `hasRoomForATopRow` gate) instead of logging a refusal. Rejected for
  consistency with the step it reuses (ADR 0183 decision 2). The consequence is that the log, not the design, changes in
  rooms under 2600.
- **Extend the back-wall exception to every U.** Not the owner's ruling (decision 1's reading).
- **Presets untouched** (decision 6 as proposed, 2026-12-06). **Rejected by the owner** the same day: *"update also the
  presets"*.
- **Rewrite the stored presets** (a one-off migration over the `presets` rows). Not planned. It is an owner decision on
  each database (decision 6), and the adaptation path already gives every customer the tops.
- **Add the preset tops to `changes.added`.** Rejected: it flips `isUnchanged`, which reorders Step 1 and shows *"adjusted
  to fit your room"*, for a change that is not about the room.
- **Name the added tops on the card** (a note of its own beside *„Ajustată…"*, M16 wave W1c, drafted as *„Cu dulapuri
  sus peste coloanele înalte"*), as ADR 0109 A3 item 3 requires. **Rejected by the owner** (Q9, 2026-12-06): *"don't
  mention this anywhere"*. W1c is withdrawn.
- **Leave the card silent.** Rejected as first proposed, because of ADR 0109 A3 item 3. **Chosen by the owner** (Q9,
  2026-12-06), as a recorded exception to that item (decision 6).
- **Keep a separate declared list of the added tops** (for example `completedOverTallBodies`), outside `isUnchanged`.
  Dropped with W1c: its only reader was the card note. The order needs only that the tops stay out of `added`.

## Sweep

| Record | What it says | How it is settled |
| --- | --- | --- |
| ADR 0110 Amendment C (2026-09-11) | Uppers *"never above the fridge (a column)"* | Already superseded for the fridge (ADR 0183). Still true of the **wall row**: no upper over a column, because the column fills that row. The new body stands on the column's top. Not struck |
| ADR 0110 E7 (2026-09-14) | No upper over a full-height body; the top row stays uncomposed over a tower | **First half unchanged.** It is about the wall row and holds by geometry. **The last two sentences are superseded** for generated columns. Dated note owed |
| ADR 0110 E11 (2026-09-14) | No top row | Already withdrawn by O9 (2026-10-01). Nothing to do |
| ADR 0110 O9 item 1 (2026-10-01) | Top row over uppers and the hood; *"None over a fridge, a full-height column or a corner piece"* | **Superseded for full-height columns.** The corner-piece clause stands. The top row's own step is unchanged; the new body comes from the over-body step. Dated note owed |
| ADR 0110 N3 revised 11 (2026-09-29), O4 (2026-10-01) | A large U's wall A carries no generated wall-row or top-row body; the hood keeps its top | **Unchanged and reaffirmed by the owner, 2026-12-06.** Enforced in the new step too (decision 5) |
| ADR 0167 D7 (2026-10-17) | The back-wall exception is `isBackWallBaseOnly` | **Unchanged.** Its reading "not every U" stands (decision 1) |
| ADR 0167 *Consequences* (2026-10-17) | *"Above a full-height body nothing changes … 6 426 above towers, 8 750 above pantries"* | **Superseded** for towers and pantries; it was already superseded for fridges (2026-11-15 note). Dated note owed |
| ADR 0167 Amendment C (2026-12-04) | The absorb widens the nearest extendable body; `carriedAbove` checks the members the column will carry | **Unchanged in rule.** `buildIdsOverAPlannedBase` (`generate-kitchen.ts:368-380` [src]) now lists a `wall-cabinet` over a pantry. Its width bounds (200 to 800) include the pantry's (400 to 800) [src: `catalog.ts`], so no absorb choice should change [inf; falsified by W1's AC-T6 comparison] |
| ADR 0183 d1, d2, d4, d7, Amendment A (2026-11-14/15) | Fridge: cabinet owed, logged where it does not fit, 700 deep, stored designs untouched | **Unchanged.** d1/d2's pattern is extended to columns; d4 is not |
| ADR 0183 d3 (2026-11-14) | The rule is the fridge's alone; E7 stands for the tower, the pantry and the housing (Q3-3 default) | **Superseded** by the owner's ruling of 2026-12-06. Dated note owed |
| ADR 0101 (2026-09-07) | A wall body over a full-height column is built to the cabinet-depth line | Applied (decision 4) |
| ADR 0058 | The deep tops were pinned | Already superseded by ADR 0101. Nothing to do |
| ADR 0122 | A column has one along-wall extent at every level; per-level extents are a model change | Unchanged. The new body takes the column's own span, so no per-level extent arises |
| ADR 0052, ADR 0166 | Empty columns are cut at 800 mm and adjacent empty columns merge | Unchanged. The opening over a column belongs to an occupied column, not an empty one, so no merge applies |
| ADR 0103 (2026-09-08) | Re-plan on an insert beneath; a delete leaves the body alone | Unchanged |
| ADR 0109 decision 3, Amendments A3, E (2026-09-11) | A preset is a recipe adapted to the room; the card declares what changed; presets inherit the fill rule | **Extended** by the owner's Q2 answer: adapted presets also get the tops over tall bodies (decision 6). They stay outside `added` and *unchanged*. Dated note owed |
| ADR 0109 Amendment A3, item 3 (2026-09-11) | *"The card declares every change … Never silent"* | **Amended by an owner exception** (Q9, 2026-12-06): the tops added over tall bodies are never mentioned, on the card or anywhere. Every other change is still declared. The scribe adds the dated note to ADR 0109 at the milestone's close (M16 plan W5) |
| ADR 0183 sweep row on ADR 0109 Amendment E (2026-11-14) | *"Presets are not regenerated; a preset keeps what its author placed"* | **Superseded** for the bodies this rule owes over. The author's own bodies are still never moved (decision 6) |
| ADR 0183 Amendment A, W3a note (2026-11-15) | `WallBodyOverIt`'s readers are generation and the depth rule | **A third reader:** the preset adaptation reads `isOwedByGeneration`. The readers test is relaxed with this record cited; any rename is W1b's clean-code call |
| ADR 0186 (2026-11-15) | Step 1 follows the administrator's order | Unchanged (decision 6 keeps the additions out of the order) |
| ADR 0117 d3 (2026-09-14) | Taste enters through presets | Unchanged. This is a generation baseline the owner asked for |
| ADR 0011 Gap C (2026-08-25) | Push-to-open is decided by the slot | Applied |
| ADR 0175 | Price at width | Applied |
| ADR 0168 (2026-10-17), ADR 0152 (2026-10-08) | Tests are updated with their reason, never deleted; test audit at close | Applied (plan §6 W1, W5) |
| Backlog 312 (2026-11-15) | Replacing a generated fridge with a tower is refused while its cabinet hangs over it | Unchanged; not widened (a tower under a 2200 cabinet is a different stack) |

## Consequences

- A generated kitchen at a ceiling of 2600 mm or more gains one `wall-cabinet` over each tower and pantry. The price of
  a newly generated kitchen rises by those lines. Prices are still placeholders.
- In rooms under 2600 the design is unchanged, but the generation log gains one `not_placed` step per tall column.
- Stored kitchens and stored presets are untouched. Adapted presets gain the tops when they become a design
  (decision 6).
- The tests that pin "nothing over a tower or pantry" are updated with this record cited, never deleted (plan §6 W1
  lists them).
- Comments that call the fridge "the one row" that declares `wallBodyOverIt` (`wall-body-over-it.ts:2`,
  `catalog.ts:808-809`, `over-body-policy.ts:1-2`) become false. They are corrected in the same wave, with no milestone
  or wave id in the comment text.

## Dated note — 2026-12-07: as built (M16), and one exception to "the same kitchen however saved"

Appended; nothing above is changed. The header's *"Nothing in this record is built"* described the day of acceptance. It
is built: generation (W1) and the preset step (W1b). [coordinator's relay of the commits; the scribe read the source named
here on 2026-12-07 and ran nothing]

- **One shared owing rule, in two functions** (`generation/over-body-policy.ts`): `isAWallBodyOwedOverBody` (the row
  declares a wall body owed, and the body is not on a large U's wall A, by `isOnABaseOnlyBackWall`) and
  `floorOfTheWallBodyOverBody` (the body's declared top). Generation and `preset/over-tall-tops.ts` both call them; the plan
  had named one function. The back-wall guard therefore covers **the fridge as well**, which the over-body step had not
  consulted before (ADR 0183, dated note of the same day).
- **Decision 6's preset step as built keeps the preset whole where the tops cannot be hung:** the adaptation holds the
  design with its tops and the design without them, and a failure that only the tops cause offers the preset without them
  (`adapt-preset.ts`, `withAndWithoutTheTops`, `holdWithTheTopsWhereTheyHold`).
- **Accepted-header sentence, one exception.** The header says of a preset under another ceiling (items 11 and 12): *"The
  same kitchen comes out however the preset was saved."* That is **not true in one case**: **an author's own 700 mm cabinet
  over a fridge, saved under a ceiling of 2550 and adapted to a room of 2599, is kept** (it is 1850 + 700 = 2550, which a
  2599 ceiling does not remove), so the room holds the author's 700 mm cabinet where a preset saved without one, or
  generation, gets a cabinet of `ceiling − 1850`, 749 mm. The author's cabinet is never moved or replaced (decision 6), and
  the step adds nothing over a span that already holds a body. The sentence is read as *"however the preset was saved,
  where the author placed nothing over the body"*. [scribe's reading of `over-tall-tops.ts:136-147` (`hasAnythingOverTheSpan`)
  and plan §12 item 12; the brief's example, not a measurement]
- **The highlight and the width label** are recorded in [ADR 0194](0194-the-selected-cabinet-is-shown-by-four-amber-corner-marks-outside-it-and-its-width-stands-under-it.md).
