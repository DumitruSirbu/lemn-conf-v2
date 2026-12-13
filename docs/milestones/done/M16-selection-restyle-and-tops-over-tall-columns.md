# M16: a calmer selection highlight (corner marks), and a top cabinet over every tall column

Dated status, 2026-12-11: shipped to main (PR #24, 2026-12-08); archived. The status line below is historical.

Status: **Planned, 2026-12-06 (architect). The owner answered §12 the same day** [owner, in chat, relayed by the
coordinator]:

- Q1, Q4, Q5 and Q6: defaults.
- **Q2 changed:** presets get the tops too.
- Q3 first chose option B. **A later owner ruling the same day replaced it, and withdrew question 7:** the selected
  body is shown by **corner marks only** (`#d97706`, 3 px), with no outline and no tint, plus the width label (§1).

[ADR 0193](../../decisions/0193-generation-hangs-a-top-cabinet-over-every-tall-column-up-to-the-2600-line-and-the-u-back-wall-keeps-its-exception.md)
is **Accepted**. One question remains open (§12): question 8, which only confirms that nothing is planned.

- Question 7 was withdrawn by the corner-marks ruling.
- Question 9 was answered: the added tops are never mentioned, so **W1c is withdrawn** (§1).

**Update 2026-12-07 (scribe, W5 items 1 to 4): built and committed on the branch; NOT closed, NOT archived.** Waves W0
to W4 and W1b are committed (hashes in §13). The test audit (W5 item 5, ADR 0152) has not run, and a "cannot fail"
finding keeps this milestone open, so **the plan stays in `docs/milestones/` until the audit reports.** The branch is not
pushed (the user pushes). One owner question is open (§12 item 13). What shipped differently from this plan is in §13.
Everything below this paragraph is the plan as written and is not edited, except where marked.

**What could start (as planned):**

- **W0 and W2 can start at once.**
- **W1 is unblocked** once W0 is recorded.
- **W1b** (presets, added 2026-12-06 for Q2) follows W1. **W1c** (the card note) is withdrawn (Q9).
- **W3 and W4 are unblocked** once W2 is merged.

Branch: `m16-selection-restyle-and-tops-over-tall-columns`. It is cut from M15's tip. M15 is built, but its pull
request is open and not merged, and two of its owner sign-offs (items 4 and 6 of its §14) are still open. **M15's code
is the base.** If M15 changes before it merges, M16 rebases and W0's baseline is taken again.

Source: the owner's request in chat, 2026-12-06 (§1). Design: `docs/design/mockups/Configurare actiuni dulap.dc.html`,
frame **H** (*"Selecția, pentru toate variantele"*, lines 17-18), plus the desktop frames A2/B1/B2 (lines 26, 38, 51,
63) and the phone frames M1 to M3 (lines 105, 110, 115).

**Numbering.** M15 is the last plan in `docs/milestones/`, and ADR 0192 is the last record.
`git log --all --name-only -- 'docs/milestones/M16*' 'docs/decisions/0193*'` printed nothing on 2026-12-06 (run by the
architect).

**Evidence tiers** (`best-practices/documentation.md`):

- *[doc]* quoted from this repository, with its location;
- *[src]* read at HEAD `f583ad87` on 2026-12-06. The working tree differed from HEAD only by an uncommitted edit to
  M15's plan, which this plan does not touch;
- *[measured]* two scratch probes the architect ran on 2026-12-06 at `f583ad87` (vitest over `generateKitchen` with
  the suite's fake probe, cabinet depth 600). They are in the session scratchpad and not committed, and are
  **witnesses, not a census**: W0 measures the class (R4);
- *[inf]* the architect's inference, with what would falsify it.

**For implementers:** no milestone or wave id (M16, W1, …) goes into a code comment. Comments cite the ADR, the
DEVELOPMENT-SPEC section or the rule (ADR 0136's comment diet).

---

## 1. Goal

Two owner requests of 2026-12-06:

1. *"The highlight was changed. Please check the design. I asked it to become smoother."*
   - **What it means, as finally ruled** (owner, 2026-12-06, below): the selected cabinet is shown by frame H's
     **corner marks alone**, plus the width label under the body.
     - Frame H also drew a 3 px outline and a 12% tint. The owner kept neither.
   - It replaces today's red line with its near-black rim, which is drawn over every mesh edge (§2).
   - **Correction to the owner's premise [src].** Nothing in M15 changed the selection outline.
     `git log -- packages/three-adapter/src/selection-outline.ts` shows the last change to its look as `378776a3`
     (2026-09-10, "halve the selection highlight", ADR 0107 decision 5). The later commits are the 7I mirror fix
     (2026-09-24), the U4 cutaway fix (2026-09-29) and two comment edits (2026-10-05/06). None of them changed its
     colour or width, and none is from M15, whose first code commit followed `4a54fa78` (2026-12-04). What M15 added
     is a second, dotted amber outline for move and extend previews (`preview-outline.ts`). That is probably what the owner saw as "changed". Frame H was ruled out of M15's scope
     (M15 plan §4 *Out*, §12 Q6; a coordinator decision, not an owner ruling).
2. *"On generating a kitchen, pretty often the above cabinets above the tall cabinets at the edges are missing … above
   it should be a cabinet."*
   - **What it means:** generation hangs a cabinet over every tall column, the way it already does over the
     freestanding fridge (ADR 0193).

**Owner ruling, 2026-12-06** [owner, in chat, relayed by the coordinator]:

- In a U kitchen, the middle (back) wall keeps its existing rule: no wall (middle) and no top cabinets, with the hood
  over the hob as the only exception. **Keep that unchanged.**
- Everywhere else, every tall body (tall columns, the freestanding fridge, run ends at the edges) gets wall or top
  cabinets above it, filling the space to the top. The owner's words: *"on the top of high cabinets, it should be with
  top cabinets everywhere."*

The record that holds the back-wall rule, cited as **unchanged**:

- ADR 0110 *N3 revised* **11** (RQ7, 2026-09-29);
- ADR 0110 **O4** (2026-10-01: `isBackWallBaseOnly`, entered walls of 10 000 mm or more);
- ADR 0167 **D7** (2026-10-17).

ADR 0167 records the reading that the "middle (back) wall" is the large U, not every U, and names its falsifier.
**This plan keeps that reading [inf]:** "keep that unchanged" keeps the rule as recorded. A U under 10 m keeps the
uppers and tops it has on wall A today. This is falsified if the owner says the exception now covers every U.

**Owner answers to §12, 2026-12-06** [owner, in chat, relayed by the coordinator]:

- **Q1:** the default. One 400 mm top over each tall column, up to the 2600 line; nothing above 2600 anywhere.
- **Q2, changed from the default:** *"update also the presets"*. Presets get the tops over tall columns too. W1b
  builds this; how is set out in §3.1 and ADR 0193 decision 6.
- **Q3, first answer, option B:** the amber outline with a lighter amber (`#fcd34d`) on dark fronts. The owner chose
  it from a drawing with fronts *Alb*, *Stejar*, *Antracit* and an amber paint. **Superseded the same day** by the next
  ruling.
- **Q4 to Q6:** the defaults.
  - Q4: corner marks on both shells.
  - Q5: the width label is in scope on both shells.
  - Q6: a selected empty space takes amber dashes in the void's own rhythm, with no tint and no marks, and with its
    width label. Unselected voids keep their blue dashes.

**Owner ruling, 2026-12-06 (later), superseding the Q3 answer and question 7** [owner, in chat, relayed]:

- *"i would keep only corners without border"*. The selected body is shown by **corner marks only**:
  - no outline (border) around the body;
  - **no tint.** On the tint, the owner said he *"don't see a difference"* between 12% and none.
- The marks are `#d97706`, 3 px, and stand **outside** the body, on what surrounds it.
- The width label stays (Q5).
- Because the marks do not stand on the front, **one amber serves every finish**. The dark-front rule,
  `selectionColourFor`, the 0.20 threshold, `#fcd34d` and question 7 are **considered and rejected** with this ruling
  as the reason (§3.3).
- The selected empty space stays as approved in Q6: amber dashes plus the width label, no corner marks.

**New standing owner rule, 2026-12-06:** *"design decisions in text are hard — make them graphic or generate
images."* It is recorded in `docs/WORKFLOW.md` (*Owner questions about look or layout carry a picture*).

**Owner ruling, 2026-12-06, answering question 9** [owner, in chat, relayed]: *"why in general need this mention, just
add the cabinets, don't mention this anywhere"*.

- The tops added over tall columns in a preset are **never mentioned**: no card note, no carousel note, no copy
  anywhere. **W1c is withdrawn.**
- This is an **owner exception to ADR 0109 A3 item 3** (*"never silent"*) for this one completion. It is recorded in
  ADR 0193 decision 6 and its sweep, and the scribe adds the dated note to ADR 0109 at close (W5).

## 2. What exists, and what is new

| Capability | Exists? | Where | Tier |
| --- | --- | --- | --- |
| Selection outline | **Yes, red.** Three `LineSegments2` passes over **every visible mesh's edges**: a faint red box that ignores depth (0.18 opacity, 2 px), a near-black casing (4 px), and a red core (2 px). `0xff2d2d` and `0x101010` | `three-adapter/src/selection-outline.ts` | [src] |
| What the outline traces | The **mounted mesh** (`collectOutlinePositions`), so the sink's tap, the handles and every door edge are traced, and the depth-ignoring box spans the tap. Frame H's "now" note: *"cutia punctată din jurul robinetului face dulapul să pară mai înalt decât e"* (the dotted box around the tap makes the cabinet look taller than it is) | `selection-outline.ts:225-300`; mockup line 18 | [src], [doc] |
| A box drawn from the **frame**, not the mesh | **Yes**, for M15's preview: dotted amber, 2.5 px, depth test off, `NOOP_RAYCAST` | `three-adapter/src/preview-outline.ts` | [src] |
| Frame height vs carcass | `frame.h = definition.frameHeightMm ?? body.heightMm`. The live catalogue declares no `frameHeightMm`; the seeded fixture declares it only for its two tall units (2200) and its fridge (1850). So a sink base's frame stops at the carcass, and the tap is outside it | `void-engine.ts:339`; `fixtures/kitchen-l-design.ts:391,416,434` | [src] |
| The applied outline (1200 ms) | Uses the preview builder | `apps/web/src/scene/position-outline.ts` | [src] |
| DOM over the canvas, projected from room points | **Yes** (`scene-projection-registry.ts`). M15's handles use it, and are **hidden below 900 px** | `scene/selection-handles.tsx`, `.module.css:16-20` | [src] |
| A width label under the selected body | **No.** M15 has a width tag on the *+N* handle only | `selection-handles.tsx:472` | [src] |
| Thumbnails hide overlays by name | Yes, by string literal (backlog 271) | `scene/scene-capture-registration.ts:30-37` | [src] |
| A wall body over a full-height body, by catalogue declaration | **Yes**, the fridge only (`wallBodyOverIt`) | `wall-body-over-it.ts`; `catalog.ts:810`; `generate-kitchen.ts:895-957` | [src] |
| A body over a tower or a pantry | **No**, at any ceiling: 0 bodies over any tower or pantry in 30 room-ceilings (2400 to 3000) | probes | [measured] |
| Upper-level empty space after generation | In L, linear and U rooms under 10 m: **only** the 2200 + 400 openings over towers and pantries. Identical at 2600 and 2900 | void probe | [measured] |
| The grid's top | 2600. No opening exists above it at any ceiling | `module-grid.ts:14-18`, `void-engine.ts:952-958` | [src] |

## 3. Decision conflicts and the sweep

### 3.1 Tops over tall columns

The full sweep is in ADR 0193, *Sweep*. In short:

- **M16 supersedes**, for generated kitchens and, by Q2, for adapted presets:
  - ADR 0110 O9 item 1's *"none over … a full-height column"*;
  - ADR 0183 decision 3, the half about what is owed (the Q3-3 default);
  - ADR 0167 *Consequences*, *"Above a full-height body nothing changes"*, for towers and pantries;
  - E7's last two sentences.
- **It keeps:**
  - E7's wall-row rule, which holds by geometry;
  - ADR 0183's fridge rule, its 700 mm depth and its ceiling bands;
  - N3 revised 11, O4 and ADR 0167 D7 (reaffirmed by the owner);
  - ADR 0167 Amendment C's absorb;
  - ADR 0103.
- **Presets (Q2, owner 2026-12-06), how:**
  - The rule is applied **wherever a preset becomes a design**. That place is `adaptPresetToRoom`, the one path:
    `evaluatePresetOffers` adapts every preset Step 1 lists, and *Select* writes the adapted design
    (`evaluate-presets.ts:1-3`, `adapt-preset.ts:1-11` [src]).
  - A new step runs after the free-end refill and before the hold at every depth. Over every placement whose row
    declares a wall body owed, it inserts one `wall-cabinet` through `insertBody`, but only where the whole span over
    the body is one empty opening.
    - This is the **same owing rule** generation uses, one predicate shared with W1.
    - It runs **not** on a large U's wall A.
    - Where the author already placed anything over the column, nothing is added.
    - A refused or missing opening adds nothing and never stops the preset being offered.
  - The fridge is included, because it declares the rule. ADR 0183's sweep row *"Presets are not regenerated; a preset
    keeps what its author placed"* is superseded.
  - **No stored preset row is rewritten in any database.** Stored documents stay as their author saved them; the tops
    appear in the design a customer receives. Rewriting stored rows would be a data change on preview and production.
    It is not planned, and it is §12 question 8, an owner decision under `best-practices/environments-and-resources.md`.
  - **Nothing mentions the added tops** (Q9): they stay out of `added` and `isUnchanged`, and no copy names them.
  - Recorded in ADR 0193 decision 6 (rewritten on the owner's answers) and its sweep (ADR 0109 Amendment E and A3
    item 3, ADR 0183 Amendment A's reader note).
- **Not reopened:**
  - which rows declare the rule (the owner said every tall body);
  - the depth (the existing lifted arm);
  - the back wall (the ruling);
  - "edges". The void probe found no upper-level empty space at a run end other than over a tall body. A bare
    remainder under 200 mm has no cabinet narrow enough (ADR 0167 D2) and was absorbed where it could be by ADR 0167
    Amendment C.

### 3.2 The selection restyle

The decision record for the highlight is **owed to W3**. The scribe writes it at W3's close from the owner's rulings of
2026-12-06 (§1: corner marks only) and §3.3 here (the rejected dark-front rule).

| Record | What it says | How it is settled |
| --- | --- | --- |
| ADR 0107 decision 5 (2026-09-10/11) | Owner: *"thinner lines"*. Core 4 → 2 px. The casing is a sum, core + 2, so a 1 px dark rim survives; *"if thinner is asked for again, the core moves and the addend stays at 2"*. Commit `378776a3`: dropping the rim *"is a different decision needing its own reason"* | **Superseded by the owner's ruling of 2026-12-06: no line around the body at all**, so no core and no rim. The marks stand outside the body, so a front's colour cannot hide them (§3.3). The marks are 3 px, frame H's own number |
| ADR 0091 decision 5 (2026-09-06) | *"The constant `0xff2d2d` does not move — nothing here is a reason to repaint a shipped affordance"* | **The reason now exists:** the owner's request and frame H. The colour moves to `#d97706`, one amber for every finish (§3.3). ADR 0091's instrument rules (decisions 1 and 3) are **applied**: the pixel counters are rebuilt in **W2, before** W3 changes the colour, never in the same diff as the colour |
| ADR 0091 decisions 1 to 4 | An instrument's premise may be re-quantified; a product claim may not; a counter is not rewritten in the diff its own output is evidence for | Applied: W2 is a separate wave at the current red |
| ADR 0065 (2026-09-03), as ADR 0091 decision 7 restates it | The overflow wash is told from the selection *"by form — an area fill against a 4 px traced frame"* | Kept. Four amber corner marks against the wash's 0.32 red area fill (`0xb3001b`): they differ in hue as well as form |
| ADR 0129 Amendment (a) (2026-09-24) | `DoubleSide` is allowed on the selection outline's own `LineMaterial` only; *"no mesh gains DoubleSide"* | **Applies unchanged.** With no tint there is no overlay mesh: the marks and the void's dashes are `LineSegments2` with a `LineMaterial`, which is exactly what the exception covers. No dated note is owed. (The tint's need to extend the exception went with the tint.) |
| ADR 0132 (2026-09-29) | A cut-away run draws no outline | Kept (AC-H7) |
| ADR 0181 (2026-11-13) | A card thumbnail carries no selection outline | Kept. The new parts sit inside the one named group (AC-H8) |
| ADR 0104 | The mockups are the chrome specification | Applied: frame H, M1 to M3 |
| ADR 0191 Q6 (2026-12-04) | Frame H is out of M15 | Not overturned. M16 is the later milestone that takes it |
| DEVELOPMENT-SPEC §6.1 (WHY) | Outlines are never raycast targets | Applied to every new object (AC-H5) |
| DEVELOPMENT-SPEC §3.1 | The frame is authoritative for occupancy; `w` is the carcass, never the mesh bounds | Applied: the marks are anchored to the frame (AC-H2) |
| Backlog 324 (2026-12-05) | `editor-rail.desktop` "a selected void is highlighted…" fails on pixels, and failed before M15. **Trigger: the next wave that touches void highlighting** | **Triggered.** W2 classifies and repairs it at the current red, W3 keeps it green |
| Backlog 27 (2026-09-02) | A selected empty column's box is drawn at the fridge's depth | Not fixed. The void's dashed selection is drawn on the void record's own box, which keeps the column's depth. Recorded as unchanged |
| Backlog 271 (2026-10-18) | The capture code hard-codes the overlays' names | Partly closed: the selection outline's name is exported and consumed (W3). The other three names stay in 271 |

### 3.3 Considered and rejected: the dark-front rule (Q3 option B, question 7)

**What was planned** (on the Q3 answer, 2026-12-06):

- the outline, tint and marks in `#fcd34d` on a "dark" front, and `#d97706` otherwise;
- "dark" meaning the front's declared swatch colour has WCAG relative luminance below 0.20 (`selectionColourFor`,
  `DARK_FRONT_LUMINANCE_MAX`);
- question 7, asked with a swatch sheet, about the mid-tones and the marks' colour.

**Rejected by the owner's later ruling the same day** (corner marks only, §1). The reason: the rule existed because a
line and a tint lie **on the front**, and a front's colour can hide them.

- **Computed** (WCAG 2, from the declared hexes in `three-adapter/src/finishes.ts:54-63` [src]): `#d97706` against
  *Antracit* 4.33, *Alb* 2.73, *Stejar Bardolino* 1.63, veneer *Stejar* 1.35, *Stejar Halifax* 1.09, *Gri Havanna*
  1.05.
- With no line and no tint, nothing of the selection lies on the front. The marks stand on what surrounds the body, so
  the front's luminance no longer bears on them. **One amber, `#d97706`, for every finish.** No `selectionColourFor`,
  no threshold, no `#fcd34d`.

**What stands beside a mark instead** [inf; the visual pass confirms]:

- **Top marks.** A base cabinet's top marks meet the worktop edge. A wall cabinet's meet the wall or the top row.
- **Bottom marks.** A base cabinet's meet the plinth or the floor. A wall cabinet's meet the backsplash.
- **Side legs.** A side leg 4.5 px outside a body in a run falls on the **neighbouring cabinet's front**.
- So a mark can still meet a front's colour, the neighbour's. In a kitchen painted all `#d97706` (MDF picker), the
  side legs fade on amber neighbours, while the top and bottom legs stand on the worktop, the plinth, the floor or the
  wall (R7, AC-H13).

**The tap and the rim.**

- *The tap box is gone by construction.* Nothing is drawn around the body. The marks are anchored to the frame's
  front-face corners, and a sink base's frame stops at the carcass (§2), so no mark rises to the tap (AC-H2).
- *The rim is gone.* It existed to keep a line visible on a front of its own colour (ADR 0107 d5). No line stands on
  the front now.

**A partly hidden body** (the owner's *"shown through its visible corners"*):

- The marks are drawn **without depth test** (frame H: *"colțurile … se văd chiar când dulapul e parțial acoperit"*,
  the corners stay visible even when the cabinet is partly covered). So every corner's mark shows, even where a
  neighbour, the worktop or the camera angle covers that corner.
- **Risk (R20, R21):**
  - with no outline, nothing joins the four marks;
  - a mark drawn over a neighbour that covers the corner can read as that neighbour's corner;
  - a body whose corners all fall off the canvas, or under the phone's collapsed sheet, shows nothing on the canvas,
    only the panel and (if its anchor is visible) the label.
- These are measured in the visual pass, not argued away (AC-H3, AC-H14).

## 4. Scope## 4. Scope

**In:**

- **Tops over tall columns** (ADR 0193):
  - `tall-pantry`, `tall-oven-tower` and `tall-fridge-housing` declare the wall body owed over them;
  - the existing over-body step places it;
  - the step honours the large U's back wall.
- **The selection restyle**, on both shells:
  - four amber corner marks (`#d97706`, 3 px) anchored to the frame, standing outside the body;
  - no outline around the body, no tint, no red and no rim (owner ruling, §1);
  - the selected empty space in amber, still dashed (question 6);
  - the preview and applied outlines kept apart from the selection by form.
- **Tops over tall columns in adapted presets** (Q2; W1b), with no stored row rewritten.
- **The width label** under the selected body (question 5).
- **The pixel instruments** rebuilt colour-independent before the colour moves (ADR 0091), and backlog 324.

**Out:**

- Anything above the 2600 mm grid line (question 1).
- The dark-front colour rule and `#fcd34d` (considered and rejected, §3.3).
- Rewriting stored preset rows in any database (§12 question 8: an owner decision, not planned).
- Stored kitchens: never re-generated.
- Backlog 27 (the void box's depth) and backlog 312 (swap under the fridge's cabinet).
- The rest of backlog 271.
- Frame C1's order strip, and any M15 behaviour.
- A corner extension (ADR 0167 Amendment C's follow-up).
- Re-colouring M15's handles or *+N* pill. They are already amber (`selection-handles.module.css:32,76`).

## 5. Constraints

- **One path for "owed over a body":** the catalogue declaration and `insertWhatIsOwedOverTheBodies`. Not a
  role-keyed second step (ADR 0102; ADR 0110 E7's reason).
- **One back-wall predicate:** `isBackWallBaseOnly`, through the predicate the uppers already read. No copy (O4).
- **Generation passes no new input to any command** (ADR 0110 alternative D). The new body is an ordinary
  `insert_body` into an existing opening.
- **No schema bump, no migration, no stored design or stored preset touched.** No row in any database is rewritten
  (`best-practices/environments-and-resources.md`; §12 question 8).
- **One owing rule for generation and presets:** the predicate W1 shares from `over-body-policy.ts`. W1b reuses it,
  never a copy.
- **The marks are anchored to the frame** (§3.1), as `preview-outline.ts`'s box is. Never to the mounted mesh.
- **Nothing new is raycast** (§6.1 WHY).
- **No product logic in the overlay.** The label reads the selected record's width, or the void's, and formats it with
  the existing millimetre copy. It decides nothing.
- **The colour is one exported constant** (`#d97706`, for every finish), read by every test that needs it. No literal copies (canvas-handles.ts
  hard-codes both colours today).
- **Tests are updated with their reason, never deleted** (ADR 0168). The test audit runs at the close (ADR 0152).

## 6. Waves

Each wave runs: implement → adversarial QA (QA gates review) → review at the named tier → verify → commit → scribe.
Ownership is per file.

- **W1 and W2 to W4 touch disjoint packages**, so they may run in **separate worktrees**. Never two writers in one tree
  (R2).
- **W3 must follow W2** (ADR 0091 decision 3).
- **W4 follows W3**, because both mount beside the outline and W3 owns `kitchen-stage.tsx`.
- **W1b follows W1.** It consumes W1's shared owing predicate and W1's declarations.

| Wave | Items (≤ 5) | Production files | Blocked on | Review tier | Reading |
| --- | --- | --- | --- | --- | --- |
| **W0** Census at several ceilings | (1) The coordinator adds a **ceiling axis** to the M15 harness (`packages/configurator-domain/scripts/m15-census/grid.mjs` fixes `ROOM_HEIGHT_MM = 2600`). The default stays 2600, so M15's committed digests reproduce byte for byte, and that is checked first. (2) A new read-only mode, `over-tall`. Per composed room it records: <br>• each placed full-height body, by row and wall; <br>• what stands over it (row, y0, height, width, depth); <br>• every wall-level or top-level void of 200 mm or more, classified by what is under it and by the rule that explains it (large-U wall A; ceiling under 2600; over a full-height body; **other**); <br>• the full-height bodies on wall A of a large U; <br>• the largest placement count. <br>(3) Baseline digests at M15's tip at ceilings **2500, 2599, 2600, 2900**, both depths. Linear and the L at every ceiling; the U at least at 2600 and 2900. (4) The figures go into §11 with their commands. | none (harness and data) | — | Coordinator-only (a measurement; R4 binds the figures) | This plan §1, §11; ADR 0193 *Context*; `scripts/m15-census/README.md`, `grid.mjs`, `census-lib.mjs`, `census-room.mjs`; `void-engine.ts:952-1015`; `generate-kitchen.ts:600-690, 895-996` |
| **W1** Tops over tall columns | (1) `wall-body-over-it.ts`: one more exported declaration, "a wall body is owed over it, built at the cabinet depth" (`isOwedByGeneration: true`, `isBuiltToTheDeepestCabinetDepth: false`). Its doc comment and the file header no longer say the fridge is the one row. (2) `catalog.ts`: `tall-pantry`, `tall-oven-tower` and `tall-fridge-housing` declare it. The fridge keeps `A_WALL_BODY_IS_OWED_AND_BUILT_DEEP_OVER_IT`. (3) The over-body step owes nothing over a body on wall A of a room where `isBackWallBaseOnly` holds. This is the **same** predicate the uppers read (`upper-policy.ts:69-78`), exported once, with no copy. The owing rule ("is a wall body owed over this placed body, and from which floor") moves into `over-body-policy.ts` as one exported pure function, which generation calls and W1b reuses. (4) Comments corrected: `over-body-policy.ts:1-7`, `catalog.ts:808-809`, `generate-kitchen.ts:889-893`. (5) Tests: paired tests for AC-T1 to AC-T5 and AC-T13; the pinning tests listed under this table are updated with ADR 0193 cited beside each, none deleted. **The coordinator** then re-runs W0 on W1's tree, M15's `moves` mode and its absorb comparison (AC-T6, T7, T11). | `src/wall-body-over-it.ts`, `src/catalog.ts`, `src/generation/generate-kitchen.ts`, `src/generation/upper-policy.ts`, `src/generation/over-body-policy.ts` (the shared owing rule) | W0 recorded (questions 1 and 2 answered 2026-12-06; ADR 0193 Accepted) | **Full** (a domain rule; generated output changes) | ADR 0193 (all); ADR 0183 (all, Amendment A); ADR 0110 Amendment C, E7, O4, O9 (items 1, 2, 4), N3 revised 10 and 11; ADR 0167 D4, D5, D7, Amendment C; ADR 0101; ADR 0103; ADR 0102; ADR 0123 (declared witness); ADR 0168; DEVELOPMENT-SPEC §4 (rule 4), §5.2, §7, §11 rows 1 and 13; `wall-body-over-it.ts`, `over-body-policy.ts`, `upper-policy.ts`, `generate-kitchen.ts:360-380, 600-690, 806-1004`, `cabinet-depth-rule.ts:150-215`, `catalog.ts:470-815`, `run-layout.ts` (`isBackWallBaseOnly`), `u-tall-layout.ts:1-40`, `run-end-absorb.ts` (`carriedAbove`) |
| **W1b** Tops over tall columns in adapted presets (Q2) | (1) `preset/over-tall-tops.ts` (new, one leaf, like `free-end-refill.ts`): over every placement of the adapted world whose row declares a wall body owed, by W1's shared rule, and not on a large U's wall A, insert one `wall-cabinet` through `insertBody` into the opening from the body's declared top, **only if** one empty opening spans exactly the body. Anything the author placed there, or a partial body, means nothing is added. A refusal or a missing opening adds nothing and is not a failure. (2) `adapt-preset.ts`: the step runs after `refillTheFreeEnds` and before `holdAtEveryDepth`, inside the same probe lease at the shell's depth. (3) **The tops stay out of the adaptation's changes.** `added` today is built only from the free-end refill's steps (`adapt-preset.ts:240`, `free-end-refill.ts:275-289` [src]); the new step's bodies are not appended to it, so `isUnchanged` and Step 1's order (`orderPresetOffers`) do not move. **No separate declared list is added** (architect's call, after Q9): its only reader was W1c's card note, the order needs only that the tops stay out of `added`, and the tests find the tops in the adapted design's placements (AC-P1). `preset-adaptation-result.ts` is not changed. Nothing mentions the tops (Q9; ADR 0109 A3.3 exception, ADR 0193 decision 6). (4) The doc comments of `WallBodyOverIt.isOwedByGeneration` and the readers test (ADR 0183 Amendment A, *"generation and the depth rule are the only readers"*) name the third reader, with ADR 0193 cited. Whether the field is renamed is the clean-code reviewer's call, made in this wave. (5) Tests for AC-P1 to AC-P8; the preset suites that pin byte-identical adaptations are updated with ADR 0193 cited, never deleted. | `src/preset/over-tall-tops.ts` (new), `src/preset/adapt-preset.ts`, `src/wall-body-over-it.ts` (comment, or the rename) | W1 merged; **the coordinator has recorded an adaptation digest** at W1's tip (every preset fixture × the preset rooms: offered or not, with its reason, and the design's placements). AC-P2 and AC-P4 compare against it | **Full** (a domain rule; adapted output changes; owner-ruled) | ADR 0193 (all, decision 6 especially, with the Q9 exception); ADR 0109 (decision 3, Amendments A3, B, E); ADR 0167 Amendment B item 2 and Amendment C; ADR 0183 Amendment A (readers note); ADR 0186 (Step 1 order); ADR 0117 d3; ADR 0168; `best-practices/environments-and-resources.md`; `preset/adapt-preset.ts`, `free-end-refill.ts` (header, `wallsCarryingATopRow`), `preset-world.ts`, `preset-adaptation-result.ts`, `evaluate-presets.ts`, `generation/over-body-policy.ts`, `generation/upper-policy.ts` |
| **W1c** ~~The preset card names the added tops~~ **Withdrawn 2026-12-06** (owner, Q9: *"just add the cabinets, don't mention this anywhere"*) | Nothing is built. As planned it would have shown a note on the card and the carousel slide when a preset gained tops, drafted *„Cu dulapuri sus peste coloanele înalte"*. The owner ruled the tops are never mentioned: an exception to ADR 0109 A3.3 (ADR 0193 decision 6). No copy, message key or card change is made anywhere | none | — | — | ADR 0193 decision 6 |
| **W2** Pixel instruments, colour-independent, at the current red | (1) Read `apps/web/tests/e2e/support/pixels.ts` and every spec and helper that counts selection or amber pixels. Candidates from a grep [src], to be confirmed by reading: `editor-rail.desktop.e2e.spec.ts` (`:216`, `:281`), `pixel-counter-witness.desktop.e2e.spec.ts`, `pixel-counter-witness.adversarial.desktop.e2e.spec.ts`, `overflow-mark.e2e.spec.ts`, `support/qa-7i-captures.ts`, `support/canvas-handles.ts` (`amberPixelsOnCanvas`, `selectionRedPixelsAround`, both with literal colours) and the M15 move/extend specs that call them. (2) Each counter that identifies the selection or the preview **by colour** is rebuilt either to difference two captures (selected vs not; hovered vs not), or to read the exported constant, never a literal. **`amberPixelsOnCanvas` must stop counting the selection as preview:** once W3 lands, the selection is amber too, so a hover check has to be a difference. **The selection also shrinks** from a full outline to four small marks, so a floor calibrated on today's changed-pixel count (for example `editor-rail`'s 3000) will not hold after W3. The counters are therefore rebuilt to look **where both shapes paint**: one window per corner that **straddles** the frame's projected front corner, from a few pixels inside the edge to past the marks' offset outside it. Today's red line and casing cross that window, and W3's mark will fill it. The windows are sized to absorb the gap between the mounted mesh, which today's red traces, and the frame, which the marks follow. Each window gets its own floor, calibrated at red. **Split of the absence checks:** in W2 the front interior and the edge midpoints serve **only the preview counters** (the dotted box paints the midpoints). W2 asserts nothing about the selection there, because today's red does paint the edges and every door edge. The selection's absence from those places is W3's claim (AC-H1, AC-H4), not an instrument's. (3) Backlog 324: classify it as an implementation defect, a contract gap or a test-fidelity problem, then repair the test or hand the defect to W3. Report which. (4) ADR 0091 decision 1's three questions answered in the report for every assertion rewritten. (5) Everything green **at the current red**, quoted, and the sabotage in AC-I3. | none (tests only) | — | **Light** (one combined reviewer; tests are the product here, so the reviewer checks the counters can fail) | ADR 0091 (all); ADR 0090 decision 7; ADR 0065; ADR 0168; backlog 324; `engineering-conventions.md` *Three guards that look thorough and cannot fail*; `browser-and-visual-qa.md`; `support/pixels.ts`, `support/canvas-handles.ts:190-240`, the specs in item 1 |
| **W3** Selection restyle | (1) `selection-outline.ts` rebuilt on a **frame**: the body's record frame, or a void record's box. **For a body** it draws only four L-shaped corner marks, `#d97706`, 3 px (`LineSegments2`), on the frame's front plane, standing outside the front rectangle, with depth test off and `NOOP_RAYCAST`. Nothing else is drawn: no edge box, no tint, no red, no rim, no depth-ignoring ghost box. It is one group whose name is exported. **For a selected void** (Q6, as approved) it draws a dashed amber line, 3 px, in the void's own dash rhythm on the void's box, with no marks. (2) `kitchen-stage.tsx` passes the selected record's frame, or the selected void's record, instead of the mounted mesh, mounted on `stage.room` as the preview is. **The cutaway hide becomes explicit**: today the outline is empty for a cut-away run only because it traces visible meshes, and a frame-anchored mark would not be. The disposal stays. (3) `scene-capture-registration.ts` reads the exported name. (4) `preview-outline.ts`: its colour comment ("a hue neither the selection's red …") is corrected. The preview stays a dotted box above the selection in render order, in the same amber. (5) Adapter and stage tests; the stage tests that mock `buildSelectionOutline` follow the new input; the rim tests are rewritten per AC-I2. | `three-adapter/src/selection-outline.ts`, `three-adapter/src/index.ts`, `three-adapter/src/preview-outline.ts` (comment), `apps/web/src/scene/kitchen-stage.tsx`, `apps/web/src/scene/scene-capture-registration.ts` | W2 merged and green (owner rulings of 2026-12-06: corner marks only; Q4, Q6) | **Light + visual — a recorded departure** from the tier table's "anything anchored to a §11 row is Full". The reason: the wave changes no picking or domain code, and §11 rows 2, 22 and 40 are regression assertions QA runs, not rules the wave changes. M15 W4 added the preview outline at this tier. If QA finds a picking regression, the wave moves to Full | §2, §3.2, §7, §9 AC-H of this plan; mockup lines 17-18, 26, 105, 110, 115, 120-121; DEVELOPMENT-SPEC §3.1, §6.1, §11 rows 2, 22, 40; ADR 0129 D4 and Amendment (a) (applies unchanged); ADR 0132 (cutaway); ADR 0181; ADR 0065; ADR 0107 d5; ADR 0091 d5; `docs/skills/lemnaria-3d-reference/SKILL.md`; `best-practices/product-invariants.md`; `selection-outline.ts`, `preview-outline.ts`, `void-mesh.ts`, `kitchen-stage.tsx:420-530`, `position-outline.ts`, `scene-capture-registration.ts` |
| **W4** Width label | (1) A DOM overlay, `scene/selection-width-label.tsx` and its CSS module, on **both shells**. It is its own layer, **not** the handles' layer, which is hidden below 900 px. Placement is set out in §7. (2) Text: the selected body's `widthMm` (or the void's width) with the existing millimetre copy (`unitMillimetres` or the panel's width format). No new copy unless the existing key cannot serve, and then RO and RU are drafted and flagged. (3) Mounted in `configure-screen.tsx` beside `<SelectionHandles>`, shown exactly when the outline is. (4) `pointer-events: none`, `aria-hidden` (the panel already states the width). It never covers M15's handles (AC-L4). (5) Tests: component tests plus the e2e at 1440 and 390. | `apps/web/src/scene/selection-width-label.tsx` (new), `apps/web/src/scene/selection-width-label.module.css` (new), `apps/web/src/app/configurator/configure/configure-screen.tsx` | W3 (question 5 answered 2026-12-06) | **Light + visual** | §7, §9 AC-L of this plan; mockup lines 18, 26, 105; DEVELOPMENT-SPEC §10.1; milestones README *Mobile gate*; `scene-projection-registry.ts`, `selection-handles.tsx` (the projection and layout pattern, and `widthTag`), `selection-handles.module.css`, `configure-screen.tsx:240-270`; `best-practices/browser-and-visual-qa.md` |
| **W5** Close **(items 1 to 4 written 2026-12-07, §13; item 5, the audit, pending, so the plan is not archived)** | (1) Dated notes written by the scribe: <br>• ADR 0110 (E7's last sentences, O9 item 1); <br>• ADR 0167 (*Consequences*); <br>• ADR 0183 (decision 3, and its sweep's preset row); <br>• ADR 0109 Amendment E (presets inherit the tops over tall bodies); <br>• ADR 0109 Amendment A3 item 3 (the owner's exception: the added tops are never mentioned; Q9, ADR 0193 decision 6); <br>• ADR 0107 d5 and ADR 0091 d5, per the W3 ADR (ADR 0129 Amendment (a) needs none; §3.2); <br>• a `SUPERSESSIONS.md` row. <br>(2) DEVELOPMENT-SPEC §11 gets new rows from AC-T1, T2, T5, H2, H5 and L1. (3) Backlog 324 closes or is re-recorded per W2; 271 gets a dated note. (4) STATUS; archive. (5) The test audit (ADR 0152). | docs only | all | Scribe; audit by `configurator-test-auditor` | WORKFLOW step 7; `best-practices/documentation.md`; `docs/skills/lemnaria-test-audit/SKILL.md` |

**W1's file count** is five production files, one of them a comment-only change. If the implementer finds the
predicate can stay in `upper-policy.ts` unexported, the count drops to four.

**W1: tests that pin "nothing over a tower or pantry"** [src, by grep; the implementer confirms each by reading]. Each
is updated with ADR 0193 cited beside it, never deleted (ADR 0168):

- `tests/generation/generate-kitchen.test.ts:615` (*"hangs a cabinet over the fridge and none over a tower"*);
- `tests/generation/over-the-fridge.test.ts:345` and `:395-416` (*"nothing over an oven tower, pantry or fridge
  housing"*);
- `tests/generation/generate-kitchen.u.uppers.test.ts:140-141` (6000 / 6000 / 6000 at 3900). That room is a large U,
  but its tall bodies stand on B and C, so they gain a top;
- `tests/generation/generate-kitchen.linear.test.ts:140`;
- `tests/generation/qa-7d4-nothing-but-the-body-moved.adversarial.test.ts:1255`;
- `tests/support/generated-u-findings.ts:218-277` and `tests/support/generated-u-uppers.ts:142`. These read "upper";
  check whether they filter by role before changing anything;
- `apps/web/tests/room/generation-model.test.ts:156-163` (the over-body steps of one room are exactly
  `[["over-body:fridge", "placed"]]`) and `apps/web/tests/room/qa-m12-w2-step-one-list.adversarial.test.ts:70-116`
  (finds *the* over-body step). These are cross-package: they gain the columns' steps, and the Step 1 rows they assert
  must not change.

**Must stay green unchanged** (they pin the **deep** arm, which stays the fridge's alone; a red one is a finding, not a
test to update):

- `tests/wall-body-over-it.test.ts:48-49` (*"the depth fact is declared on both freestanding fridge rows and on no
  other"*);
- `tests/qa-m12-w3b-fridge-arm-declaration.adversarial.test.ts`.

W1 adds the catalogue-level test of AC-T1b beside them.

**QA reading, per wave** (pasted verbatim into the QA dispatch):

- **W1 QA:** ADR 0193; §9 AC-T1 to AC-T14 of this plan; ADR 0183 decisions 1, 2, 4 and Amendment A; ADR 0110 O4, O9,
  N3 revised 11; ADR 0167 D7 and Amendment C; DEVELOPMENT-SPEC §4 rule 4, §5.2; `engineering-conventions.md` *Coverage
  an adversarial pass owes*, *Three guards that look thorough and cannot fail*; `generate-kitchen.ts`,
  `wall-body-over-it.ts`, `upper-policy.ts`, `catalog.ts` and their tests; the W0 tables (§11) and the coordinator's
  after-run.
- **W1b QA:** ADR 0193 decision 6 (with the Q9 exception); §3.1 *Presets*, §9 AC-P1 to AC-P8; ADR 0109 decision 3 and Amendments A3, E;
  `adapt-preset.ts`, `over-tall-tops.ts`, `preset-adaptation-result.ts` (unchanged), `evaluate-presets.ts` and their tests;
  `engineering-conventions.md` *Coverage an adversarial pass owes*.
- **W2 QA:** ADR 0091; §9 AC-I1 to AC-I4; backlog 324; `support/pixels.ts`, `support/canvas-handles.ts`, the specs W2
  touched; `engineering-conventions.md` *Three guards…*.
- **W3 QA:** §1 (the owner's corner-marks ruling), §3.3, §7 and §9 AC-H1 to AC-H15; DEVELOPMENT-SPEC §3.1, §6.1, §11 rows 2, 22, 40; ADR 0129 Amendment (a); ADR
  0132; `selection-outline.ts`, `kitchen-stage.tsx`, `preview-outline.ts`, `scene-capture-registration.ts` and their
  tests; `browser-and-visual-qa.md`; mockup frame H (lines 17-18).
- **W4 QA:** §7 and §9 AC-L1 to AC-L7; mockup lines 18, 26, 105; `selection-width-label.tsx`, `configure-screen.tsx`;
  `browser-and-visual-qa.md`; milestones README *Mobile gate*.

**Reviewer reading:**

- **W1, logic reviewer:** ADR 0193; ADR 0183; ADR 0110 E7, O4, O9, N3 revised 11; ADR 0167 D4, D7, Amendment C;
  ADR 0101; the diff and its tests; §11's before and after tables as measured.
- **W1, clean-code reviewer:** `engineering-conventions.md`; the diff; `wall-body-over-it.ts` and `upper-policy.ts` as
  the house pattern (one declaration and one predicate, each with one reader).
- **W1b, logic reviewer:** ADR 0193; ADR 0109 (decision 3, Amendments A3, B, E); ADR 0167 Amendment B item 2;
  ADR 0186; the diff and its tests.
- **W1b, clean-code reviewer:** `engineering-conventions.md`; the diff; `free-end-refill.ts` as the house pattern; the
  `isOwedByGeneration` naming question.
- **W2, combined reviewer:** ADR 0091 decisions 1 to 4; ADR 0090 decision 7; `engineering-conventions.md` *Three
  guards…*; the diff; the sabotage evidence (AC-I3).
- **W3, combined reviewer:** this plan §3.2, §3.3, §5, §7, §9 AC-H; DEVELOPMENT-SPEC §3.1, §6.1; ADR 0129 Amendment (a);
  `engineering-conventions.md`; the diff.
- **W3 and W4, visual reviewer:** mockup frame H (lines 17-18), B2 (line 63), M1 to M3 (lines 105, 110, 115);
  `browser-and-visual-qa.md`; the captures listed in §10.
- **W4, combined reviewer:** this plan §7, §9 AC-L; DEVELOPMENT-SPEC §10.1; `engineering-conventions.md`; the diff.

## 7. Scene anchors, scaling and structural dependencies

Per `best-practices/product-invariants.md`. The scene works in metres and the document in integer millimetres.

**The top over a tall column (W1)**, from ADR 0193:

- **Anchor:** back face on the wall plane (`seatedOnWallPlane`). Floor at the column's declared top, 2200. Along-wall
  centre and width are the column's own.
- **Scaling:**
  - height is the opening (§5.2), 400 mm;
  - width follows the column, including an absorbed pantry width in whole millimetres;
  - depth is the cabinet-depth line (`columnBuildDepthMm`'s full-height arm).
- **Depends on:** the column under it. A delete leaves it hanging (ADR 0103).

**The selection's corner marks (W3):**

- **Anchor:** the four corners of the selected record's **frame** front face (`x`, `z`, `ry`, `y0`, `w`, `h`, `d`;
  DEVELOPMENT-SPEC §3.1). Never the mesh.
- **Placement:**
  - on the front plane (wall plane + `d`), yawed by `ry`, the placement `preview-outline.ts` gives a frame;
  - added to `stage.room`, outside the picked subtrees, so the marks inherit the room's reflection (ADR 0129 D4) and
    cannot be hit.
- **Shape** [inf, the architect's 3D reading of a 2D mark]:
  - frame H draws four L-shaped marks about 14 px a leg, about 4.5 px outside the body's front rectangle (mockup line
    18: `M459.0 416.8 V402.8 H473.0`, body box `x 463.5`);
  - in 3D, each leg is a fixed fraction of the shorter of `w` and `h`, clamped to a minimum and a maximum in
    millimetres, and the offset outside the rectangle is fixed in millimetres. Both are stated constants;
  - **falsified if** the visual reviewer finds the marks unreadable at the far preset or cluttering a 200 mm body. The
    fallback is screen-space sizing.
- **Scaling:** line width in screen pixels (`LineSegments2`), 3 px at any distance; leg length by the rule above.
- **Occlusion:** no depth test, so every corner's mark shows even where the corner is covered (§3.3, R20, R21).
- **Colour:** `#d97706` for every finish (§3.3).
- **Render order:** below M15's preview (1002), which keeps *"the prediction is what the customer is asking about"*.

**A selected void (W3, Q6 as approved):** a dashed amber line, 3 px, on the void record's box, in the void's own dash
rhythm (`void-mesh.ts`), with no marks. The anchor and the reflection are as above.

**The width label (W4):**

- **Anchor:** the room point at the frame's along-wall centre, at `y0`, on the front plane (wall plane + `d`), the
  same frame-front construction as `selection-handles.tsx`'s `frontPlanePoint`. Projected with the registry, then
  offset downward by a fixed number of pixels so the pill sits under the body.
- **Dimension line:** from the projected front-bottom left corner to the right corner, with end ticks on desktop
  (frame H, line 18). On the phone the line has no ticks (frames M1 to M3).
- **Scaling:** none. The pill's size is fixed in CSS; the line length is the projection's.
- **Depends on:** the selection, the frame, the camera and the projection's revision. It hides when the anchor is off
  the canvas or the run is cut away.

## 8. Risks

| # | Risk | Where it bites | Guard |
| --- | --- | --- | --- |
| R1 | **The back wall by coincidence.** The step ignores `isBackWallBaseOnly` today | A later layout puts a tall body on a large U's wall A, and the owner's ruling breaks silently | W1 item 3; AC-T5 with a declared witness |
| R2 | **Absorb drift.** `carriedAbove` now lists a wall cabinet over pantries | W2b's absorb picks a different body | AC-T6: base-level placements byte-identical on the grid |
| R3 | **Step-order id drift.** New inserts run before the top row | Top-row placement ids shift, and a test that pins ids breaks | Compare by geometry, not ids (AC-T6). A test pinning a generated id is updated with its reason |
| R4 | **Low ceilings.** A `not_placed` step per column under 2600 | Log consumers (Step 1F, replay) count steps | AC-T2, AC-T12; Step 1 reads roles, and `over-body` has no row [src: `over-body-policy.ts` header] |
| R5 | **Price** | Generated kitchens cost more | Owner asked; placeholders; AC-T10 |
| R6 | **Placement cap** (`design-bounds.ts`) | A large room exceeds the cap | AC-T13, measured |
| R7 | **Amber against amber.** `#d97706` is reachable through MDF's RAL picker (ADR 0078 d1) | No line is on the selected front, but a side leg falls on the **neighbour's** front. In an all-amber kitchen the side legs fade | The top and bottom legs stand on the worktop, plinth, floor or wall, and the label is a dark pill (AC-H13) |
| R8 | **Selection and preview read alike** | B2's hover shows a dotted amber box beside an amber-marked selection; the counters confuse them | Form differs: four corner marks against a dotted box along every edge. W2 checks the edge midpoints (AC-H11) |
| R9 | **Picking** (§6.1, the worst bug) | A mark's line is raycast and steals clicks | `NOOP_RAYCAST` on every child; AC-H5 with rows 2 and 22 |
| R10 | **Mirror culling** (7I: 0 outline pixels in a mirrored scene) | The marks vanish in a right-hand L or on U wall C | AC-H6, captured |
| R11 | **Marks at the tap's height** | A frame that declares `frameHeightMm` past the carcass would lift the top marks | AC-H2 on the sink base; no live row declares it [src] |
| R12 | **Instruments rewritten with the colour** | A counter that cannot fail passes the restyle | W2 first (ADR 0091 d3); AC-I3 sabotage |
| R13 | **The label collides with the handles or the sheet** | Unreadable at 390 px, or it covers ‹ › | AC-L4, AC-L5 |
| R14 | **Test churn** | Many generation and stage tests pin today's look or counts | ADR 0168; listed per wave |
| R15 | **A preset stops being offered** | An added top creates a finding at another depth, so `holdAtEveryDepth` refuses a preset that was offered | AC-P4: the offered set is unchanged. A loss stops the wave for a ruling; it is not absorbed |
| R16 | **Preset order or card text moves** | The additions flip `isUnchanged` and reorder Step 1 | The tops stay out of `added` and `isUnchanged` (AC-P5) |
| R17 | **The author's preview and the customer's design differ** | The staff screen and any stored thumbnail show the stored document, with no tops [inf: falsified if the staff preview runs the adaptation] | Recorded as a consequence; question 8 is the remedy if the owner wants stored rows changed |
| R18 | *(withdrawn)* Mid-tone fronts | It applied to a line on the front, which no longer exists | §3.3 |
| R19 | *(withdrawn)* A dark test fed by a second colour table | There is no dark test | §3.3 |
| R20 | **Marks without an outline** | Four separate L's; one drawn over a covering neighbour reads as that neighbour's corner | Visual pass at the far preset and with a neighbour in front (AC-H3); the label ties the selection to the body |
| R21 | **A selection with nothing on the canvas** | All four corners off the canvas, or under the phone's collapsed sheet | AC-H14 counts the marks on the canvas per preset and shell. A selection with none is reported, not passed |
| R22 | **Instrument floors calibrated on the old outline** | The marks change far fewer pixels than the red outline did | W2 measures in corner windows both shapes paint (AC-I2) |

## 9. Acceptance criteria

"The grid" is W0's: the M15 grid at the ceilings W0 records, both depths, the fake probe. "Property" means
`fast-check` with a fixed seed.

### Tops over tall columns (W1)

- **AC-T1 (the rule, property).** Over generated rooms with any whole-millimetre ceiling from 2600 to 3900 and room
  sizes inside the approved policy:
  - every placed `tall-pantry`, `tall-oven-tower` and `tall-fridge-housing` that is **not** on wall A of a large U has
    **exactly one** body over it;
  - that body is a `wall-cabinet` on the same wall, with an along-wall span equal to the column's final span (within
    0 mm), y0 = 2200 and height 400;
  - its step is `over-body:<planned id>`, role `over-body`;
  - **must not:** a second body over the column, a body over a corner piece, or a span differing from the column's.
- **AC-T1b (the declaration, catalogue-level).** In the shipped catalogue at every declared cabinet depth:
  - every row of the column band whose declared top is above the wall-row floor declares a wall body owed
    (`isAWallBodyOwedOver`);
  - only the freestanding fridge declares the deep arm.

  This is the only guard for `tall-fridge-housing`, which generation never places (no reference under `generation/`
  [src]), so AC-T1 says nothing about it.
- **AC-T2 (ceiling boundaries).**
  - At 2599: no body over any column. The step is `not_placed` with `OPENING_TOO_SHORT`, and the design equals the
    baseline's.
  - At 2600: the body is placed.
  - At or below 2200 (if the policy admits such a room): `NO_OPENING`, nothing attempted.
  - These switch at the same millimetre as the top row (`hasRoomForATopRow`). The two are pinned to switch together.
- **AC-T3 (nothing above the grid).** No generated body's top exceeds 2600 mm at any ceiling (2900, 3000, 3900).
- **AC-T4 (depth).**
  - At settings 600 and 700, the body over a column is built to `columnBuildDepthMm`'s full-height arm (the
    cabinet-depth line), never to the deepest declared depth at 600.
  - The fridge's cabinet stays 700 at both.
  - `qa-m12-w3b-fridge-arm-declaration` stays green unchanged.
- **AC-T5 (the U back wall, unchanged).**
  - On every large U on the grid, wall A's wall and top rows carry exactly what the baseline carries (the hood and its
    top), byte-identical.
  - W0's count of full-height bodies on a large U's wall A is recorded. If it is 0, a declared witness pins the guard:
    a test that calls the over-body owing rule with a body on wall A of a 10 000 mm U and gets "not owed", and gets
    "owed" at 9 999.
  - A U under 10 m is unchanged on wall A. If W0 finds a tall body on a smaller U's wall A, that body gains a top by
    AC-T1, and the count is reported. It is not suppressed.
  - **Sabotage:** removing the guard turns the witness red.
- **AC-T6 (nothing else changes).** For every grid room and depth:
  - the multiset of `(wall, alongMm, y0Mm, buildId, widthMm, heightMm, seatDepthMm)` over the pre-existing placements
    equals the baseline's;
  - the refused rooms are the same rooms with the same reasons;
  - no room throws;
  - the only additions are the AC-T1 bodies, their commands and their steps (O9 item 5's form);
  - below 2600 the only difference is the added `not_placed` steps.
- **AC-T7 (no unexplained empty space).** On the grid at 2600 and 2900, every wall-level or top-level void ≥ 200 mm is
  explained by a named rule: a large U's wall A (N3 revised 11), or a ceiling under 2600.
  - **After W1: 0 over a full-height body, and 0 "other".**
  - Before W1, the counts per class are W0's, recorded.
  - A non-zero "other" stops the wave for a classification. It is not absorbed into the AC.
- **AC-T8 (stored designs).** The seeded kitchen and a stored-design fixture load byte-identically, with no body
  added. `validateDesign` gives the same issues. There is no schema change.
- **AC-T9 (presets: generation's change alone).** W1 by itself leaves `adaptPresetToRoom`'s output byte-identical on the
  preset fixtures. Presets change in W1b only (AC-P).
- **AC-T10 (price and look).**
  - Each new body adds one `cabinet.wall-cabinet` line and its hardware line, at its width (ADR 0175), with no
    surcharge.
  - It carries no handle bar: push-to-open by its slot (§11 row 13).
- **AC-T11 (M15 still works on the new kitchens).**
  - The harness's `moves` mode accepts every ordinary move with no new frame overlap.
  - *Extinde* on a pantry carrying a top is offered if and only if `setWidth` accepts it; the top widens with it, and
    the hood rule is untouched.
  - The absorb comparison is unchanged.
- **AC-T12 (log and replay).** `replayGenerationLog` reproduces every grid design.
- **AC-T13 (placement cap).** The largest placement count on the grid is recorded and stays under `design-bounds.ts`'s
  cap.
- **AC-T14 (editor over the new body).**
  - The body is selectable and deletable.
  - Deleting it restores one 2200 to 2600 opening, never two stubs (§11 row 1's spirit).
  - Deleting the column under it leaves it hanging, and nothing throws.

### Tops over tall columns in adapted presets (W1b)

"Preset rooms" means every preset fixture in the suite, in rooms across its window, at ceilings 2500, 2599, 2600 and
2900, both depths. "Property" means `fast-check` with a fixed seed.

- **AC-P1 (the rule, property).** In every offered adapted design at a ceiling ≥ 2600, every placed body whose row
  declares a wall body owed has exactly one body over it, unless one of these holds:
  - it stands on a large U's wall A;
  - the author's preset already had something over any part of its span.
  The added body is a `wall-cabinet` with the span of the body under it and y0 at its declared top: 2200, 400 high,
  over a column; 1850, up to 2600, over the fridge.
- **AC-P2 (the author's work is kept).**
  - Every placement the adapted design held before W1b is still there, unmoved (same wall, along, y0, build id, width,
    height).
  - A preset with any body over a column, however narrow, gets nothing added there.
  - No preset placement is removed by the step.
- **AC-P3 (ceilings).** Below 2600 nothing is added over a column. The fridge follows ADR 0183 Amendment A's bands. A
  refusal adds nothing and is not a reason.
- **AC-P4 (offers).** For every preset room, the set of presets offered is the same as in the digest taken at W1's tip.
  **Must not:** a preset that was offered becomes `PRESET_HAS_FINDINGS`, `COMMAND_REFUSED` or `ADAPTATION_FAILED`.
  - **This is proven on the fixtures only.** The owner's stored presets are not read by an agent, so a real preset
    could still drop out of the list.
  - Question 8 offers the owner the check: he supplies an export.
- **AC-P5 (order and card, and silence).**
  - `isUnchanged`, `removed`, `added` and `droppedCornerPieceCount` are what they were.
  - The added tops appear in **no** field of the adaptation's changes, and `PresetAdaptationChanges` gains no field.
  - `orderPresetOffers` gives the same order.
  - The existing *adjusted* note shows exactly where it did.
- ~~**AC-P5b (the card is never silent; W1c).**~~ **Withdrawn 2026-12-06** with W1c (Q9). In its place, as a
  must-not: no card, carousel slide or message key mentions the added tops. W1b's diff touches no file under
  `apps/web/src/room/` and no `messages/*.json`.
- **AC-P6 (stored rows).** No code path writes a preset row. The diff touches no persistence module, no migration and
  no SQL. A preset read, adapted and *Selected* leaves its stored document byte-identical.
- **AC-P7 (Select).** *Select* writes the adapted design with the tops. Reloaded, the design keeps them and validates
  with the same issues as before.
- **AC-P8 (back wall).** On a large U, a preset with a tall body or a fridge on wall A gets nothing over it, by a
  witness built for the test. At 9 999 mm it does.

### Instruments (W2)

- **AC-I1.** No e2e helper or spec names the selection's or the preview's colour as a literal. Each either differences
  two captures or reads the one exported constant.
- **AC-I2.** Every rewritten counter is green at the current red. It stays green when W3 replaces the outline with
  the marks, with no edit in W3's diff.
  - To make that possible, a selection counter measures in **one window per corner that straddles the frame's
    projected front corner**, from inside the edge to past the marks' offset. Today's red crosses it, and the marks
    fill it. The window is sized to absorb the mesh-to-frame gap. A floor is set per window. It is never a
    whole-region total calibrated on the red outline's size.
  - No W2 counter asserts that the selection is absent from the edge midpoints or the front interior. At red it is
    present there, so that claim belongs to W3 (AC-H1, AC-H4).
  - A preview counter measures at the frame's **edge midpoints**, where the dotted box paints and the marks never do.
  - **One exemption:** `pixel-counter-witness.adversarial.desktop.e2e.spec.ts`'s rim tests. They count near-black
    pixels on a `#ff2d2d` front and import `SELECTION_OUTLINE_CASING_COLOR`. Their subject is the rim itself.
  - Under ADR 0091 decision 1 that is a **product claim** an owner ruling changes (the corner-marks ruling, §1), not an instrument
    premise.
  - So W3 rewrites them to the new guarantee: the marks stand off the front (AC-H13), citing the owner's ruling of
    2026-12-06. They are rewritten, never
    deleted (ADR 0168).
- **AC-I3 (sabotage both ways, R6).**
  - Hiding the selection's marks turns every selection counter red.
  - Hiding the preview turns every preview counter red.
  - Painting the selected front the selection's own colour keeps the "something is selected" counters green. At the
    red, the rim carries that. After W3 the marks stand off the front and carry it. The width label is DOM, and no
    canvas count sees it.
- **AC-I4.** Backlog 324 is classified, with evidence, and either fixed or handed to W3 as a named finding.

### Selection restyle (W3)

- **AC-H1 (look).** A selected body shows exactly four L-shaped marks, `#d97706`, 3 px in screen space, one at each
  corner of its frame's front face, outside the front rectangle.
  - The constants are exported and pinned by a test (colour, width, leg rule, offset).
  - **Must not:**
    - any selection pixel at the frame's projected edge midpoints or inside its front rectangle (no outline, no tint);
    - any `0xff2d2d` pixel;
    - a near-black rim;
    - the depth-ignoring ghost box.
- **AC-H2 (the body, not the mesh).** Each mark's corner is at the frame's front-face corner plus the stated offset.
  - With the sink base selected, the top marks stand at the carcass top, not at the tap.
  - A proud front or a handle does not move them.
- **AC-H3 (partly hidden).** With a corner of the selected body covered (a base behind the worktop edge, a neighbour in
  front at the far preset), that corner's mark still renders, since there is no depth test.
  - The visual reviewer records whether any mark drawn over a covering neighbour reads as the neighbour's (R20).
- **AC-H4 (the front untouched).** With a 2-door body selected at 1440 × 900 in the default preset, the frame's
  projected front rectangle, inset by 3 px, is pixel-identical to the unselected capture: a difference count of 0,
  with antialiasing tolerance stated by QA. Doors, handles and finish read exactly as unselected.
  - Both captures are **canvas-only** (no DOM overlay), at the **same canvas size and camera**. Opening the desktop
    rail must not resize the canvas or reframe the view between them; if it does, the test pins both first.
  - The projected boxes of M15's handles (‹, ›, *+N*) are excluded from the compared rectangle, or the test shows
    that none overlaps it. A difference that comes only from the handles is not a finding against AC-H4.
- **AC-H5 (picking).** No new object is a raycast target. With a body selected:
  - clicking the base slot of a cleared column selects the base slot (§11 row 2);
  - clicking a neighbour selects it (row 22), including a click on the neighbour where a side leg is drawn over it;
  - the M15 handles still work (row 40).
- **AC-H6 (mirror and corners).** On a right-hand L (walls A and B) and on a U's wall C, the four marks stand within
  4 px of the body's projected front corners plus the offset at 1440 × 900, and none is culled.
  - The same holds with **the right-corner base and the corner wall unit** selected, on a U and on a right-hand L.
  - No frame-anchored overlay has been drawn for a corner piece before, and the U's right corner is drawn in a
    per-group reflection (ADR 0132).
- **AC-H7 (cutaway).** A body in a cut-away run shows no marks, as it shows no outline today (ADR 0132).
- **AC-H8 (thumbnails).**
  - A captured thumbnail of a design with a selection contains none of the marks.
  - `scene-capture-overlays` names the exported constant.
- **AC-H9 (disposal).** Fifty select and deselect cycles leave no undisposed geometry or material
  (`kitchen-stage-disposal` pattern).
- **AC-H10 (empty space, Q6 as approved).** A selected void takes a **dashed** amber line, 3 px, on its own box.
  - The dash rhythm is the void's own (`void-mesh.ts`), visibly different from the preview's 7:5.
  - There are no corner marks and no tint.
  - The unselected void keeps its blue dashes.
  - `editor-rail`'s *"distinguishable from a selected body"* is green, by the means W2 rebuilt. A line along every edge
    against marks at the corners only is what carries that.
- **AC-H11 (preview and applied).**
  - On hovering ‹, › or *+N*, the dotted preview draws above the marks.
  - It is told apart by its edge midpoints, which the marks never paint.
  - The applied outline still shows for its 1200 ms.
  - Neither changes colour.
- **AC-H12 (overflow mark).** An overflowing selected body shows both the red wash (ADR 0065) over its front and the
  four amber marks outside it, each told apart in a capture.
- **AC-H13 (front colours).** Captured on the four fronts of the owner's drawing (*Alb*, *Stejar Bardolino*,
  *Antracit*, and an amber-painted front), the four marks read the same on each, since they do not stand on the
  front.
  - In a kitchen painted all `#d97706`, the top and bottom legs still read. The side legs over amber neighbours are
    recorded, not passed (R7).
- **AC-H14 (shells and presence).** The same marks on both shells (Q4).
  - Captured at 1440 × 900 and 390 × 844 in all three camera presets, with the phone sheet collapsed.
  - The number of marks on the canvas is recorded per capture. A selection with **none** on the canvas is a finding
    (R21).
- **AC-H15 (one colour).** No code path chooses the selection's colour from the body's finish. A test pins one
  selection colour for every palette entry and for a free colour. The rejected dark-front rule leaves no
  `selectionColourFor`, threshold or `#fcd34d` in the source.

### Width label (W4)

- **AC-L1.** With a body selected, a pill under it reads its `widthMm` and "mm" (for example *600 mm*), on both shells.
  - It is centred within 4 px of the projected front-bottom centre, plus the stated offset.
  - Desktop: a dimension line with end ticks spans the projected frame width. Phone: the line has no ticks.
- **AC-L2 (live).** After a move or an *Extinde*, the label shows the applied width without a re-selection. While a
  handle is hovered, M15's own tag shows the predicted width and the label keeps the current one.
- **AC-L3 (hidden).** The label is absent when nothing is selected, when the anchor is off the canvas, in a cut-away
  run, and wherever the marks are absent (view-only scenes included).
- **AC-L4 (never in the way).**
  - It takes no pointer events.
  - At 1440 × 900 its box overlaps no handle's box in any preset.
  - A pointer down on it starts an orbit, as on the bare canvas.
- **AC-L5 (phone).** At 390 × 844 with the sheet collapsed, the label is either fully visible above the sheet or
  absent. It never draws over the sheet.
- **AC-L6 (empty space).** Per question 6's default, a selected void shows its width the same way, under its dashed
  outline.
- **AC-L7 (accessibility and copy).** The label is `aria-hidden`. Its unit comes from the existing message key, with no
  literal "mm" in the component.

## 10. Verification method

- **Domain (W1).**
  - Unit tests per AC.
  - `fast-check` properties with fixed seeds for AC-T1 to AC-T3, over random whole-millimetre ceilings and room sizes
    within the policy.
  - The W0 harness before and after, with the commands quoted (R4).
  - **Sabotage both ways (R6):**
    - drop one row's declaration → AC-T1 red for the tower and the pantry, AC-T1b red for every row, the housing
      included;
    - drop the back-wall guard → AC-T5's witness red;
    - point the columns at the deep arm → AC-T4 red;
    - move the step after the top row → AC-T6 still green (order-free by geometry), and the fridge tests green;
    - give the new body a role the Step 1 list counts → its test red.
- **Presets (W1b).**
  - Unit tests per AC-P.
  - A property over preset rooms for AC-P1 and AC-P4.
  - Sabotage:
    - skip the step → AC-P1 red;
    - let it add over a partly covered column → AC-P2 red;
    - append the added tops to `changes.added` → AC-P5 red (and Step 1's order moves);
    - drop the back-wall guard → AC-P8 red.
  - The owner's stored presets are **not** read by an agent from any database. The fixtures stand in for them unless
    the owner supplies an export.
- **Instruments (W2).** Each counter, run red under its sabotage and green without it, on a clean tree (R8). The output
  is quoted with `rtk proxy` (R9).
- **Adapter and stage (W3).** Vitest on `selection-outline.ts`: constants, mark positions from the frame, no edge or
  face geometry for a body, `NOOP_RAYCAST` on
  every child, disposal, and the negative-determinant parent. Stage tests for the frame input and the cutaway.
- **E2e.**
  - The rebuilt counters (W2).
  - `editor-rail.desktop.e2e.spec.ts`.
  - The M15 move/extend specs.
  - A new label spec at 1440 × 900 and 390 × 844.
  - Every e2e spec edited in this milestone is run green and quoted. M12's unrun e2e is the gap not to repeat.
- **Visual** (`browser-and-visual-qa.md`): captures of the real canvas, with `preserveDrawingBuffer` where counted.
  - 1440 × 900 and 390 × 844, each in all three camera presets.
  - Each of:
    - a sink base (no tap box);
    - a 2-door body (front untouched);
    - a body partly covered (marks over the cover);
    - fronts *Alb*, *Stejar Bardolino*, *Antracit* and one painted `#d97706`, plus an all-amber kitchen (AC-H13);
    - a selected void (dashed);
    - a hover preview over a selection;
    - the applied outline;
    - an overflowing body;
    - a right-hand L, and a U's wall C;
    - a generated L at 2900 showing the tower, the pantries and their tops (the owner's screenshot case).
  - The captures stay out of the repository.
- **Gates.**
  - `pnpm check` at each wave close.
  - `pnpm ci:local` before every push, on a clean tree.
- **Test audit** at the close (ADR 0152).

## 11. Measurements

**Architect's probes, 2026-12-06, at `f583ad87`** [measured; scratch, not committed; witnesses only].

**Placement probe.** L 4100 × 3300, L 3500 × 2800, linear 4000, U 3000/3500/3500, U 4500/3500/3000, at ceilings 2400,
2500, 2600, 2800, 2900 and 3000, depth 600. All 30 room-ceilings composed.

- Over every `tall-oven-tower` and `tall-pantry`: **nothing, at every ceiling.**
- Over the fridge:
  - `wall-cabinet` at y0 1850, height 750, at 2600 and above;
  - at 2400 and 2500, `over-body:fridge` was `not_placed`, `OPENING_TOO_SHORT`.
- In both U rooms, every tall body stood on wall B or C. Both are large U's (10 000 and 11 000 mm).

**Void probe.** L 4100 × 3300, L 3500 × 2800, L 5200 × 3000, linear 4000, U 3000/2500/2500, U 3600/3000/3000,
U 4500/3500/3000, at 2600 and 2900. Wall-level and top-level voids ≥ 200 mm:

| Room | Voids (along-wall centre, width, y0 + h) and what is under them |
| --- | --- |
| L 4100 × 3300 | A@3800 w600 2200 + 400 over `tall-oven-tower` |
| L 3500 × 2800 | none |
| L 5200 × 3000 | A@3600 w600 over the tower; A@4200 w600 and A@4850 w700 over `tall-pantry` (the screenshot case) |
| linear 4000 | A@3700 w600 over the tower |
| U 3000/2500/2500 | none |
| U 3600/3000/3000 | C@1800 w600 over the tower; C@2500 w800 over a pantry |
| U 4500/3500/3000 (large) | wall A's wall and top rows over the sink, dishwasher, 3-drawer, bottle and both corner pieces (N3 revised 11), plus B@3100 over a pantry and C@2600 over the tower |

The 2900 rows were identical to the 2600 rows.

**W0 census, 2026-12-06, at `193ed5cc` (M15's generation)** [measured; coordinator-run]. The whole grid (L-left,
L-right, linear, the six U slices), depths 600 and 700, ceilings 2500, 2599, 2600 and 2900:

```sh
export M15_CENSUS_OUT=<scratch dir>
for c in 2600 2900 2500 2599; do
  CEILING_MM=$c packages/configurator-domain/scripts/m15-census/run-all.sh over-tall
  CEILING_MM=$c packages/configurator-domain/scripts/m15-census/run-all.sh digest
done
node packages/configurator-domain/scripts/m15-census/aggregate-over-tall.mjs "$M15_CENSUS_OUT"
```

Every run exited 0. Rooms: 91 622 per depth (L-right counted beside L-left), 89 748 composed, 1 874 refused, 0 thrown.
Depth 700 gives the same counts as depth 600 at every ceiling. Totals below are the aggregator's (L-right left out as
L-left's mirror), at depth 600:

| Ceiling | Full-height bodies | With nothing over them | Voids over a full-height body | Large-U wall A voids | Ceiling under 2600 | Other | Most placements |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2600 | 292 755 | 204 870 (all 146 523 pantries, all 58 347 towers; 0 of 87 885 fridges) | 204 870 | 800 172 | 0 | **0** | 58 (U 5900/6000/6000) |
| 2900 | identical to 2600 | | | | | | |
| 2599 | 292 755 | 204 870 | 0 (classed under the ceiling rule first) | 842 337 | 779 278 | 0 | 44 |
| 2500 | 292 755 | 292 755 (the fridge's 750 opening does not fit either) | 87 885 (350 mm over each fridge) | 400 086 | 0 | 0 | 43 |

- **Every** wall-level or top-level void of 200 mm or more is explained by a recorded rule; `other` is 0 at every
  ceiling. So the "edges" the owner saw are the voids over tall columns, and nothing else is missing.
- At 2600 and above, every fridge has `wall-cabinet` y0 1850 h 750 over it, and every pantry and tower has nothing.
- **Large-U wall A:** 63 475 large U rooms composed; **0** full-height bodies on wall A in any of them. The back-wall
  exception and the new rule never meet in the generated grid; W1's guard is for presets and edited designs.
- **Baseline digests:** at 2600 the summary is byte-identical to M15's committed
  `scripts/m15-census/after-run-end-absorb-digest.json` (`cmp`). The other ceilings are committed in
  `scripts/m15-census/m16-w0-baselines/baseline-digest-c{2500,2599,2900}.json`.

**W1's after-run goes here.**

## 12. Owner questions

### Answered 2026-12-06 [owner, in chat, relayed by the coordinator]

1. **The rule as it will be built** (one 400 mm top over each tall column, up to the 2600 line, nothing above 2600
   anywhere, nothing under a 2600 ceiling, the fridge's 750 mm cabinet unchanged): **the default, yes.**
2. **Presets:** **changed from the default.** *"update also the presets"*. Built in W1b, applied where a preset becomes
   a design; no stored row rewritten (§3.1).
3. **The dark rim:** first answered option B (a lighter amber on dark fronts). **Superseded the same day:** corner
   marks only, `#d97706`, no outline, no tint, no rim (§1).
4. **Corner marks on the phone:** the default, on both shells.
5. **The width label:** the default, in scope on both shells.
6. **A selected empty space:** the default. Amber dashes in the void's own rhythm, no tint, no marks, with its width
   label. Unselected voids keep their blue dashes.

### Open, arising from the answers (nothing is blocked)

**Asked with a picture**, per the owner's rule of 2026-12-06 (`docs/WORKFLOW.md`).

7. *(Withdrawn 2026-12-06.)* Which fronts count as dark. The owner's corner-marks ruling removed the dark-front rule it
   asked about (§3.3).
8. **Stored presets.** Your saved presets stay as you saved them. The tops appear only in the kitchen a customer gets
   from them.
   - Your own staff preview, and any stored card picture, keep showing the preset without the tops [inf; R17].
   - Rewriting the stored presets themselves would change rows on the preview and production databases. That is
     yours to decide and run, by a runbook, not an agent's.
   - **Default: no rewrite.** You may re-save a preset in the editor to store the tops.
   - Also: that no preset of yours drops out of Step 1 is proven on our test presets only. If you want your own
     checked, supply an export of them.
9. **The card note.** **Answered 2026-12-06:** *"why in general need this mention, just add the cabinets, don't
   mention this anywhere"*. The added tops are never mentioned; W1c is withdrawn. Recorded as an owner exception to
   ADR 0109 A3 item 3 (ADR 0193 decision 6).
10. **Deleting a tall column** (raised by W1's QA, asked with a picture). **Answered 2026-12-06:** *"if the [tall]
    cabinet is removed, the above cabinet remains … let's keep it like for the fridge"*. The top stays over the
    opening, as ADR 0193's dependency note and ADR 0183 say; a delete re-plans nothing (ADR 0103). Accepted
    consequence: a neighbour cannot *Extinde* into the column's freed space until the top is deleted too. The
    customer deletes it themselves if they want it gone.
11. **A preset saved under a ceiling below 2600, adapted to a room of 2600 or more** (raised by W1b; asked with a
    picture as "Q10"). **Answered 2026-12-06: B**, the tall bodies get their tops. As first built, recorded space
    never rose above the saved ceiling (ADR 0109 Amendment B), so the columns stayed bare (64 bodies in the preset
    digest). The tops step reads the room's ceiling; nothing else of the preset is grown by this ruling.
12. **A fridge in a room whose ceiling is 2501 to 2599, from a preset saved with its 750 mm cabinet** (raised by W1b's
    QA; asked as "Q11"). **Answered 2026-12-06: B**, a cabinet of `ceiling − 1850` is hung, the same as for a preset
    saved without one. The author's cabinet is still the one the ceiling removed (it stays in `removed`); the
    "author placed something there" skip does not apply to a body whose cover the room removed.

### Open, raised while W4 was built (2026-12-07; ruled by the coordinator, the owner not yet asked)

13. **A pill the room card (or the phone's sheet) would cover: hide it, or move it up?** As built, the width label is
    **hidden whole** wherever the pill or its drawn line meets chrome marked `data-over-scene`
    ([ADR 0194](../../decisions/0194-the-selected-cabinet-is-shown-by-four-amber-corner-marks-outside-it-and-its-width-stands-under-it.md)
    decision 4). On the phone the sheet covers base cabinets, so only upper-row labels show and a selected void's never
    does; at the wall presets on desktop some base labels are hidden by the room card. To be asked with a
    picture (`docs/WORKFLOW.md`). **Ruled by the owner 2026-12-07: keep hiding it** (ADR 0194).

### Decided by the architect, not asked (the owner may overturn)

- Which rows: every tall row, the fridge housing included. The owner said "every tall body".
- The depth over a column: the kitchen's cabinet depth, by the existing arm (ADR 0193 decision 4).
- The back wall: the owner's ruling, read as the recorded large-U rule (§1). It applies to presets too.
- "Edges": no other empty space at a run end was found (§11). W0 confirms this over the whole grid.
- A low ceiling's attempt is logged as not placed, as the fridge's is (ADR 0193 decision 3).
- The marks are anchored to the frame, so they never rise to the tap (frame H: *"fără robinet"*, without the tap).
- The marks are drawn without depth test, as frame H describes, so a covered corner still shows its mark (§3.3).
- In presets, a column the author covered in any way is left as it is (AC-P2).
- The added tops stay outside `added`, *unchanged* and the Step 1 order, and no separate list of them is kept: nothing
  would read it once the owner ruled them unmentioned (Q9). Tests find them in the adapted design's placements.

## 13. Close-out record (scribe, 2026-12-07; W5 items 1 to 4)

**Evidence.** The scribe had no shell: it read source and documents and ran nothing. Commit hashes and the wave order are
the coordinator's relay [relayed], except `25f4d8a7`, `626b4a00`, `5551b874`, `9f58e19f` and `bd7eb575`, which the
session's git snapshot showed [doc]. **No gate result is quoted here** (`pnpm check`, `pnpm ci:local` and the e2e runs are
the coordinator's to report). Where a statement describes what a commit *changed*, it is relayed; where it describes what
the code *does now*, the scribe read the file named.

### Shipped scope [relayed hashes]

| Wave | Commits | What it is |
| --- | --- | --- |
| W0 census | `964a8e64`; the census prerequisite for W1b, `626b4a00` | The ceiling axis and the `over-tall` mode; baseline digests (figures in §11) |
| W1 tops over tall columns | `f9ba14ef`, review fixes `edfef251` | `tall-pantry`, `tall-oven-tower`, `tall-fridge-housing` declare a wall body owed; the large U's back-wall guard sits in the shared owing rule |
| W2 pixel instruments | `b8d39f44`, `df9707c9` | Selection counters rebuilt as differences in corner windows, before the colour moved (ADR 0091); backlog 324 classified and repaired |
| Position-outline fix | `ea808441` | See *Deviations* 3 |
| W1b tops in adapted presets | `25f4d8a7` | `preset/over-tall-tops.ts` and `adapt-preset.ts`; the tops stay out of `added`, and no copy mentions them |
| W3 selection restyle | `5551b874` | Four amber corner marks, no outline, tint or rim; a selected void's amber dashes |
| W4 width label | `9f58e19f` | `scene/selection-width-label.tsx` and its CSS |
| Owner rulings | `b2cfc023`, `35a49935`, `bd7eb575` | §12 items 10 to 12, and the earlier rulings in the banner |

### Deviations from this plan, with the reason

1. **W1 shares two functions, not one.** §6 W1 item 3 said the owing rule *"moves into `over-body-policy.ts` as one
   exported pure function"*. As built there are two in `generation/over-body-policy.ts`: `isAWallBodyOwedOverBody` (the
   row declares one, and the body is not on a large U's wall A) and `floorOfTheWallBodyOverBody` (the body's declared
   top). `generate-kitchen.ts` and `preset/over-tall-tops.ts` both call both. The owing question and the floor are two
   facts [source-verified: grep and read of both files]; why they were split is the scribe's reading, not a recorded reason.
2. **`wall-body-over-it.test.ts` was changed**, where §6 listed it among the tests that *"must stay green unchanged"*. As it
   reads now it keeps the deep-arm assertions (the deep fact is declared on both freestanding fridge rows and on no other;
   it names exactly `fridge-free` in the shipped rows), and it adds a separate owed-fact assertion that the deep rows are
   among the owed rows rather than equal to them (the columns are owed one and do not build deep), plus a catalogue-level
   test over the full-height rows (AC-T1b). The cause is ADR 0193 itself: the owed fact and the deep fact were one
   assertion and are now two. [source-verified for the current file; what the edit changed is relayed. The sibling
   `qa-m12-w3b-fridge-arm-declaration` was not checked.]
3. **A W2 finding in the handle tests led to a fix in `apps/web/src/scene/position-outline.ts`** (`ea808441`). [Relayed:
   the finding and the commit; the scribe did not read the diff.] As the file stands, `clearPositionPreview` never removes
   an applied outline (*"the click that applies an action is followed by the pointer leaving, and that must not cut the
   outline the action just earned"*), and a preview that replaced an applied outline gives it back for the time it has
   left. `cabinet-canvas-handles.desktop.e2e.spec.ts` pins both, with the capture timed against the 1 200 ms
   `APPLIED_OUTLINE_MS`. [source-verified: the file's behaviour and comments]
4. **W1b keeps the untopped design if hanging the tops fails.** §3.1 said a refusal or a missing opening adds nothing and
   is never a reason not to offer the preset. As built it goes further: the adaptation carries the design with its tops
   and the same design without them (`withAndWithoutTheTops`). Where hanging throws, the design without them is used; where
   the design with them cannot be held at every depth, the design without them is held instead
   (`holdWithTheTopsWhereTheyHold`), so only a failure the preset has on its own withholds it. [source-verified:
   `preset/adapt-preset.ts`]
5. **The owner's rulings on §12 items 10, 11 and 12** (2026-12-06, relayed; text in §12 above and in ADR 0193's header;
   committed in `b2cfc023`, `35a49935` and `bd7eb575`):
   - item 10: deleting a tall column leaves its top in place, as for the fridge; a neighbour cannot *Extinde* into the
     freed space until the top is deleted;
   - item 11: a preset saved under a ceiling below 2600, adapted to 2600 or more, gets its tops (B). This departs from
     ADR 0109 Amendment B's saved-ceiling cap for the one column hung over (`withTheSpaceOverReopened`);
   - item 12: a fridge in a 2501 to 2599 room, from a preset saved with its 750 mm cabinet, gets a `ceiling − 1850` cabinet
     (B); the author's cabinet stays in `removed`.
6. **One wording exception in ADR 0193's header.** *"The same kitchen comes out however the preset was saved"* does not hold
   for an author's own 700 mm cabinet saved at a 2550 ceiling and adapted to a 2599 room: it is kept, and the room has
   700 mm where a preset saved without one gets 749 mm. Named in ADR 0193's dated note of 2026-12-07.
7. **AC-L4 is met by z-order, not by the letter.** The criterion said the label's box overlaps no handle's box in any
   preset. As built the handles draw above the label and stay clickable (ADR 0194 decision 5). **AC-L6 is departed from on
   the phone:** below 900 px the sheet covers base cabinets and a selected void's label never shows there (ADR 0194,
   *Known consequences*).
8. **The label's drop is 32 px on desktop and 17 px below 900 px**, where frame H draws 26. The reason, not recorded until
   now: 32 keeps a narrow wall B pill off the *+N* handle (ADR 0194 decision 4).
9. **Backlog 324** was a test-fidelity problem, repaired in W2 (`backlog/resolved.md`). **Backlog 271** is partly closed: the
   selection's and the preview's names are read from the adapter, and `solids`, `voids` and `overflow_mark` stay.

### Deferred, with an owner

| Item | Owner or trigger |
| --- | --- |
| §12 item 8: rewriting stored preset rows | The owner; default *no rewrite*; not planned |
| §11 *"W1's after-run goes here"*: no after-run figures are in this plan | The coordinator, who ran it; the scribe was handed none and records none |
| Backlog 332 (`room-card.desktop` timing flake, found in M16's full e2e run) | Unassigned; M16 changes no layout |
| Backlog 271's other three names | Unassigned |
| Two code comments cite plan identifiers or an unrecorded number: `three-adapter/src/selection-outline.ts` lines 3 and 27 name this plan, against the rule that no milestone id goes into code, and `selection-width-label.module.css` line 9 says *"no ADR records the number"*, which ADR 0194 now does | The next wave that touches those files; the scribe does not edit code |
| The test audit (ADR 0152; `configurator-test-auditor`) | A separate auditor. A "cannot fail" finding keeps this milestone open |

### Documentation updated

ADR 0110, 0167, 0183, 0109, 0107 and 0091 (dated notes), ADR 0193 (dated note), new ADR 0194, `decisions/README.md` (rows
0193 and 0194), `decisions/SUPERSESSIONS.md`, DEVELOPMENT-SPEC §11 rows 44 to 49, `BACKLOG.md`, `backlog/open.md`,
`backlog/resolved.md`, this plan, `STATUS.md`.

**Archive.** Not done, on purpose: the plan moves to `milestones/done/` only after the audit reports and the branch has
merged, per `WORKFLOW.md` step 7.
