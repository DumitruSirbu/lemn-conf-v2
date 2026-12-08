# ADR 0194 — The selected cabinet is shown by four amber corner marks outside it, and its width stands under it

Status: **Accepted — 2026-12-07**, recording owner rulings of 2026-12-06 and coordinator rulings made while the width label
was built (M16 W4), all relayed. The scribe wrote this record at the milestone's close; it is owed by the M16 plan §3.2.
Date: 2026-12-07
Type: Decision (owner rulings, relayed, plus coordinator rulings on the label) and built-state record
Milestone: M16 — [`milestones/M16-selection-restyle-and-tops-over-tall-columns.md`](../milestones/M16-selection-restyle-and-tops-over-tall-columns.md),
waves W2 to W4

**Supersedes** (nothing is struck in place; dated notes are written beside each):

- ADR 0107 decision 5's selection **line** and its rim (*"a 1 px rim is the floor"*).
- ADR 0091 decision 5's *"the constant `0xff2d2d` does not move"*.

**Evidence tiers.**

- **[owner]** The owner's words, relayed by the coordinator on 2026-12-06.
- **[coord]** A ruling made by the coordinator during W4 and relayed to the scribe. Not an owner ruling; the owner may
  overturn it.
- **[src]** Read by the scribe at the worktree HEAD (`9f58e19f`) on 2026-12-07, with the file named.
- **[doc]** Quoted from this repository.

## Context

**The request** [owner, 2026-12-06]: *"The highlight was changed. Please check the design. I asked it to become
smoother."* The design is frame H of `docs/design/mockups/Configurare actiuni dulap.dc.html` (*"Selecția, pentru toate
variantele"*): an amber outline, a 12 % tint, four L-shaped corner marks, and a width label under the body.

**Correction to the owner's premise** [doc: plan §1, run by the architect]. Nothing in M15 changed the selection outline;
its last change of look was `378776a3` (ADR 0107 decision 5). What M15 added was the dotted amber preview outline, which
is probably what looked changed.

**The rulings.**

- **Q3, first answer:** option B, an amber outline with a lighter amber (`#fcd34d`) on dark fronts. **Superseded the same
  day.**
- **Later the same day** [owner]: *"i would keep only corners without border"*. On the tint the owner said he *"don't see
  a difference"* between 12 % and none.
- **Q4:** corner marks on both shells. **Q5:** the width label is in scope on both shells. **Q6:** a selected empty space
  takes amber dashes in the void's own rhythm, no tint, no marks, with its width label; unselected voids keep their
  blue dashes. All defaults, relayed.

## Decisions

1. **A selected body is shown by four L-shaped corner marks and nothing else.** [owner; built, src:
   `three-adapter/src/selection-outline.ts`]
   - Colour `#d97706` (`SELECTION_HIGHLIGHT_COLOR`), 3 px in screen space (`SELECTION_LINE_WIDTH_PX`), one colour for every
     finish.
   - Anchored to the record's **frame**, never the mounted mesh (DEVELOPMENT-SPEC §3.1), on its front plane and standing
     outside the front rectangle by 20 mm (`SELECTION_MARK_OFFSET_M`). So a sink's tap, a proud front or a handle cannot
     move them, and no mark lies on the front.
   - A leg is 0.11 of the frame's shorter side, clamped to 30 to 80 mm and never more than 0.4 of that side, so the two
     legs along an edge never reach its midpoint (the preview's dotted box paints there).
   - Drawn **without depth test**, so a corner covered by a neighbour or the worktop still shows its mark. Render order
     1001, below the preview's 1002. Every child takes `NOOP_RAYCAST`: nothing here is a pick target (§6.1).
   - Nothing else is drawn on the body: no outline, no tint, no red, no rim, no depth-ignoring ghost box.
   - A cut-away run draws none (ADR 0132); the group is tagged with its wall for `applyCutaway`. A thumbnail capture hides
     it by the exported name `SELECTION_OUTLINE_NAME`, which `scene-capture-registration.ts` reads (ADR 0181).
2. **A selected empty space** takes a dashed amber line, 3 px, on its own box in the void's rhythm, depth-tested, with
   no marks. [owner, Q6; src: same file]
3. **Considered and rejected: the dark-front rule** (Q3 option B and its question 7). A line and a tint lie *on the
   front*, and a front's colour can hide them, which is why a lighter amber on dark fronts was planned. With no line and no
   tint the marks stand on what surrounds the body, so the front's luminance no longer bears on them. No
   `selectionColourFor`, no 0.20 luminance threshold, no `#fcd34d`. [plan §3.3, relayed] What remains: a side leg stands on
   the *neighbour's* front, so in a kitchen painted all `#d97706` the side legs fade on amber neighbours, while the top and
   bottom legs stand on the worktop, plinth, floor or wall.
4. **The width label** stands under the selected body or void. [coord, built in `scene/selection-width-label.tsx` and
   `.module.css`; read by the scribe]
   - **What it shows:** the selected body's, or the void's, width, as a pill on a dimension line at the foot of its
     front. The line spans the projected frame's front-bottom edge; the pill is centred on it. Desktop draws end ticks;
     below 900 px the line has none (frames M1 to M3).
   - **Layer:** DOM over the canvas, on both shells and in the share view, stacked **under** the handles' layer (the
     handles are `z-index: 2`, the label 0). It takes no pointer events (a drag that starts on it orbits) and is
     `aria-hidden`, because the panel already states the width.
   - **Hidden whole, never cut:** the label is hidden when the pill is not wholly on the canvas, **or** when the pill or
     the part of the drawn line inside the canvas meets chrome marked `data-over-scene`. **Chrome beside the canvas never
     hides it.** A pill cut in half would read as a different number.
   - **A body too narrow for the line** to clear its pill by 8 px a side (`LINE_CLEARANCE_PX`) shows the pill **alone**,
     with no line.
   - **The drop below the foot** is **32 px on desktop and 17 px below 900 px** (`--label-drop`). Frame H draws 26 px;
     32 keeps a narrow wall B pill off the *+N* handle that stands on the gap's floor. This rationale had no home until
     now. Pill: 68 × 22 with 12 px bold type on desktop, 60 × 20 and 11 px below 900 px, on the dark amber ink
     `#7a4a12` (`--selection-amber-ink`), which the handles' tag also uses.
   - **It states what the record holds now**, so a move or an *Extinde* changes it with no re-selection, and it is blind
     to a handle's hover (the handle's own tag predicts).
5. **AC-L4 (*"never covers handles"*) is met by z-order, not by geometry.** The handles draw above the label and stay
   clickable. The plan's wording, *"its box overlaps no handle's box in any preset"*, is **not** what holds, and the
   criterion is recorded as met in the sense of the ruling, not the letter.

## Known consequences (recorded, not defects against this record)

- **Below 900 px the sheet covers base cabinets**, so only the upper row's labels show there. [coord]
- **A selected void's label never shows on the phone**, for the same reason. This is a departure from plan AC-L6, which
  asked for a void to show its width the same way on both shells. [coord]
- **At the wall presets on desktop, some base labels are hidden by the room card**, by the hide-whole rule. [coord]
- A selection whose four corners all fall off the canvas, or under the collapsed sheet, shows nothing on the canvas
  (R21 in the plan).
- Marks drawn without a depth test can read as a covering neighbour's corner (R20).

## Owner ruling: hide, do not move (2026-12-07)

**When the room card (or on the phone, the sheet) would cover the pill, it is hidden whole, as built.** Asked
2026-12-07; the owner answered *"Keep hiding it"*. The hide-whole rule (decision 4) and the three consequences above
stand as accepted behaviour, not as open gaps.

## Alternatives considered

- **Keep the red outline, thinner or softer.** The owner asked for the corners alone.
- **Frame H as drawn** (outline, 12 % tint, marks). The owner kept neither the outline nor the tint.
- **The dark-front colour rule** (decision 3).
- **Hide the label's line and keep the pill where chrome meets it, or clip it.** Rejected for a pill: a half pill reads as
  another number. The line alone may run past the canvas edge, where it is clipped.
- **Move the pill up instead of hiding it where chrome covers it.** Rejected by the owner, 2026-12-07: keep hiding it.
- **The handles' layer for the label.** Rejected: it is hidden below 900 px and the label stands on both shells.

## Sweep

| Record | How it is settled |
| --- | --- |
| ADR 0107 decision 5 | Superseded by decision 1 (no line, no rim). Dated note written |
| ADR 0091 decision 5 | The reason to repaint now exists; its instrument rules were applied (the counters were rebuilt first). Dated note written |
| ADR 0065 | Kept: four amber marks against the overflow wash's red area fill differ in hue and in form |
| ADR 0129 Amendment (a) | Applies unchanged: the marks and the dashes are `LineSegments2` with a `LineMaterial`. No note owed |
| ADR 0132 | Kept: a cut-away run shows no marks and no label |
| ADR 0181 | Kept: the thumbnail hides the group by its exported name (backlog 271 is partly closed by this) |
| ADR 0104 | Applied: frame H and M1 to M3 are the specification |
| ADR 0191 Q6 | Not overturned: frame H was out of M15 and is the later milestone's |
| DEVELOPMENT-SPEC §3.1, §6.1 | Applied (decision 1) |

## Consequences

- One amber (`#d97706`) names the selection on every finish; M15's handles and *+N* pill were already amber.
- The comment above `--label-drop` in `selection-width-label.module.css` says no ADR records the number; this record now
  does. The comment is code and is not edited by the scribe.
