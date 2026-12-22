# ADR 0199 — The phone cabinet sheet has no footer: price, remove and done move to its header, and the sections become a bottom dock

Status: **Accepted (owner, 2026-12-12).** It records the owner's choice of layout **C** and the architect's decisions
needed to build it. The owner answered all four owner questions and said *"Start implementing"* the same day (answers
below, *Owner answers, 2026-12-12*, relayed by the coordinator as option selections, not transcripts). **Proposed**
earlier on 2026-12-12; the questions in the body below are kept as asked, and the answers sit under them.
Date: 2026-12-12
**Amended 2026-12-12 by [Amendment A](#amendment-a--2026-12-12-the-owners-later-rulings-after-w1) (end of this file):**
it supersedes decisions 6 and 7's move layout, their refused-reason clamp and the extension pill's form, and corrects
two measured claims. The text below is kept as written.
**Extended 2026-12-13 by Amendment A.9:** the rail uses the segmented control with the reason under the row (amends
decision 11), and the Russian arrow-button names change.
Type: Decision (owner choice, relayed) + architect decisions + adjudication of the spec text it contradicts
Milestone: M19 phone cabinet sheet ([`milestones/M19-phone-cabinet-sheet.md`](../milestones/done/M19-phone-cabinet-sheet.md)).
**Numbering, read first.** Branch `m18-multi-tenant-foundation` (on `origin`) and two branches cut from it already hold
`M18-multi-tenant-foundation.md`, ADR **0197** (owner-accepted) and ADR **0198**. So the next free decision number is
**0199**, not 0197. The milestone was renamed M18 → M19 for the same reason (see the plan's *Numbering* note).
**Amends (dated notes owed in M19 W0, listed in decision 12):** DEVELOPMENT-SPEC §9 items 1, *2a* and 7; §10 and its
2026-12-05 note; §10.1's layout table, its practical rules and its 2026-12-05 note; §11 row 41. Also ADR 0003 §5b, ADR
0104 decision 1 and Amendment A1, ADR 0107 decision 6's surface list, and ADR 0191's Q7 (copy verbatim from the frames)
for the *Extinde* word only.

**Evidence tiers.**
- *[doc]*: quoted from a record in this repository, with its location.
- *[src]*: read in source at `170ebaa3`.
- *[relayed]*: the owner's words as the coordinator relayed them in the M19 brief. These are not verbatim transcripts.
- *[measured]*: run by the architect in headless Chromium 1.62 (Playwright, macOS, Helvetica). The scripts are
  uncommitted and in the session scratchpad. The figures are for planning. M19 W1 and W2 re-measure them in the app (R4).
- *[computed]*: a WCAG contrast ratio worked out from two hex values.
- *[inf]*: the architect's inference.

## Context

**What the owner asked, 2026-12-12 [relayed].** The owner reviewed the live phone sheet on an iPhone and asked for three
things:
1. The footer row (price, *Elimină dulapul*, *Gata*) squeezed to the smallest height.
2. *Mută la stânga* / *Mută la dreapta* made compact, with the arrow and the text on one row.
3. The option groups (*Înlocuiește 4*, *Finisaje*, *Mâner*, *Lățime*) redesigned. Today they wrap onto two lines of
   pills and leave no room for content. The open group's content should get at least 50 % of the screen height, which is
   at least 422 px at 390 × 844.

**Three alternatives were drawn** in `docs/design/mockups/Panou dulap telefon - variante.html` (commit `8f840f41`). **The
owner picked C**, now marked *"Ales de proprietar"* (`e6d1eed2`). Then the owner added [relayed]:
- *"replace Gata button with a Save icon to have less space"*;
- *"bin can be red"*;
- *"and approve to become green"*.

The coordinator drew *Gata* as a round green ✓ (`170ebaa3`). The coordinator's argument: a floppy "save" icon would
mislead, because the configurator autosaves and *Gata* only deselects. The owner replied *"Start implementing"* and did
not object. **That was recorded as the chosen reading, pending OQ-3. The owner then confirmed it** (*Owner answers*,
OQ-3, below): *Gata* is a green ✓, not a save icon.

**What the code does today [src].**
- `EditorPanel` renders one DOM for both shells (`apps/web/src/panel/editor-panel.tsx:61-95`), in this order:
  grabber, header (label, detail, × button), notice row, scrolling body (`.pinned`: rejection, structural, Poziție, the
  section buttons; then the sheet sections), footer.
- The header's × (`onClose={deselect}`, `:82`) and the footer's *Gata* (`onDone={deselect}`, `:92`) call the same
  `deselect`.
- `PanelFooterRow` (`:902-970`) carries:
  - the price (`panel-price`, `aria-live="polite"`, absent when there is no price);
  - the flag region (`panel-price-flag-region`, `role="status"`, always mounted, `display: contents`), holding the
    ADR 0065 7b warning when the total is flagged;
  - the remove-disabled reason (`panel-remove-reason`, present when `canDelete` and `removeDisabledReason`);
  - *Elimină dulapul* (`panel-remove`, native `disabled` when read-only, absent when `!canDelete`);
  - *Gata* (`panel-done`).
- On the desktop rail the footer hides the price and the warning (`editor-panel.module.css:829-832`), because the top bar
  shows the figure. The phone sheet is the only place the total is visible while the sheet covers the price bar.
- The section buttons are a wrapping pill row (`.sectionNav`, `:137-179`), hidden at ≥ 900 px.

**What BACKLOG already says [doc].** 325: the footer wraps to two rows at 390 px (371 against 354 px), so the collapsed
sheet measured about 378–436 px against frame M1's about 211 px. 326: the open sheet is 78 dvh against frame M3's about
62 %. 327: on short screens the collapsed sheet hides the picked cabinet. 333: a refused Poziție reason clamped to one
line shows the cabinet's name and no reason.

## Records swept before deciding, and how each is settled

Searched in `docs/decisions/` for *footer*, *Gata*, *×*, *close button*, *panel-close*, *price* with *footer*, *section
button*, *Secțiuni*, *Poziție*, *Extinde*, *pinned footer* and *green*. Read in DEVELOPMENT-SPEC: §9, §10, §10.1 and
§11 rows 33–42. Read in BACKLOG: rows 325–333 and their `open.md` entries.

| Record (date) | What it says | How it is settled |
| --- | --- | --- |
| DEVELOPMENT-SPEC §9 item 1 | *"Header — label + `Perete X · band · W × H mm`, close button."* | **Amended.** The header loses the close button and gains the remove and done buttons (decision 2). On the phone it also carries the price line. Dated note in W0. |
| DEVELOPMENT-SPEC §9 item 7 | *"Footer — price · Șterge corpul · Gata."* | **Amended.** The same three things, with the same rules (`canDelete`, disabled with a reason, price absent rather than zero), now sit in the header. There is no footer row on either shell (decisions 2 to 4). |
| DEVELOPMENT-SPEC §9 *2a* (M15, ADR 0191) | *"Mută la stânga, Mută la dreapta ›, and an Extinde · +N mm between them."* | **Amended (placement only).** The extensions follow both moves (decision 6). Every rule in *2a* stands: the screen-to-domain mapping, `aria-disabled` refusals with the reason in the name, an absent (not disabled) *Extinde*, arrow keys only inside the row, the status confirmation. |
| DEVELOPMENT-SPEC §10, the "footer pinned" sentence; its 2026-12-05 note (*"Elimină and Gata stay pinned below"*; *"the footer stays pinned"* below 640 px) | The phone sheet pins a footer. | **Amended.** What stays pinned is the header (with remove and done) and the dock. The dated note's two states, its 78 dvh, *"pressing the marked button does nothing"*, the void rule and the 640 px rule for Poziție all stand (decision 8). |
| DEVELOPMENT-SPEC §10.1 layout table (*"Panel sections (… footer)"*, *"mobile → bottom sheet …, footer pinned"*); practical rule *"the sheet's pinned footer carrying price + Șterge + Gata"*; its 2026-12-05 note | The footer is a shared mobile affordance. | **Amended.** It now reads: header actions, a pinned dock. **§10.1's principle is kept and is the reason for decision 11.** There is one implementation, the layout shell is the only branch, and touch sizing is a token. |
| DEVELOPMENT-SPEC §11 row 41 | *"… Elimină and Gata stay pinned; a swipe on the sheet never reaches the camera …"* | **Amended (one clause).** *Elimină* and *Gata* stay pinned **in the sheet header**. Every other clause of row 41 is kept and still tested. |
| [ADR 0003](0003-design-reference-supersession.md) §5b (2026-08-24) | Mobile needs a deliberate, discoverable way to dismiss the sheet: *"the frame's × control and the pinned Gata"*. The close control is a view control with no commit semantics. | **Amended (the pair becomes one).** The ✓ (*Gata*) in the sheet header is the dismiss control. The intent stands: one discoverable view control that commits and cancels nothing. Dated note in W0. |
| [ADR 0104](0104-the-mockups-are-the-chrome-specification-and-the-strips-own-row-is-withdrawn.md) decision 1 (2026-09-09) | Frames D2A–D2F and 2A–2F are the chrome specification. Where a shipped rule disagrees, the frame wins. | **Extended.** Section **C** of the new mockup is the chrome specification for the phone cabinet sheet. Sections A and B are not. The list contents drawn inside C are illustrative (the page's own lede). It supersedes the sheet footer drawn in 2B–2F and the footer and section-button parts of M1/M3 of `Configurare actiuni dulap.dc.html` (decision 1). |
| ADR 0104 Amendment A1 (2026-09-10); [ADR 0107](0107-appliances-are-drawn-and-not-sold-and-a-language-is-named-in-its-own-language.md) decision 6 (2026-09-11) | Every price figure renders its prefix at 400 and its amount at 700, **at one size per surface**. One of the four surfaces is *"the editor panel's footer total"*. | **Stands, and wins over frame C.** Frame C draws *de la* at 13.5 px and the amount at 14.5 px. That is the A1 situation again, and the owner's ruling outranks the frame. The surface moves from the footer to the header price line (decision 3). `price-bar-layout.test.ts` `FIGURE_SURFACES` follows it. |
| [ADR 0065](0065-a-body-past-the-end-of-its-wall-is-marked-not-moved.md) decisions 6 and 7b (2026-09-03) | An overflowing design is priced, and its total carries the owner's verbatim sentence. | **Stands.** The warning moves with the figure, under the header price on the phone (decision 3). The copy is unchanged. |
| ADR 0104 decision 8b (2026-09-09) | The flagged sentence left the desktop **top bar**. | **Unaffected.** It concerns the top bar. Listed because it is the same sentence. |
| [ADR 0191](0191-a-selected-cabinet-moves-by-swapping-its-column-with-the-neighbour-and-extends-into-an-adjacent-empty-space.md) Q6, Q7 (coordinator decisions, 2026-12-04) | The M1/M3 sheet with section buttons is in scope. Romanian copy is taken verbatim from the frames (*"Extinde · +N mm"*). | **Q6 superseded for the section buttons' form** (now a dock). **Q7 narrowed:** on the phone pill the visible word *Extinde* gives way to an icon. The accessible name (`extendName`) is unchanged. The amount label is kept as shipped (decision 7, OQ-4). |
| DEVELOPMENT-SPEC §10.1 note 2026-12-05; BACKLOG 333 | Below 900 px a refused move's visible reason is clamped to one line. The full sentence stays in the accessible name. | **Amended below 900 px by OQ-2 (ii)** (decision 7): the reason moves out of the pill to a full-width line under the row, up to two lines. The accessible name is unchanged, and the desktop rail still shows the reason whole. |
| BACKLOG 325 / 326 / 327 | Footer wraps; 78 dvh against M3's about 62 %; short screens hide the pick. | 325: **closed by this record** once W2 measures it in the app. 326: frame C draws 78 dvh (658 px); that the owner accepted the height was *[inf]* until OQ-3, which the owner confirmed on 2026-12-12, so **326 is closed** (2026-12-12). 327: **touched, not closed.** The collapsed sheet shrinks, but camera framing (BACKLOG 16, 318) is the cause. 333: **touched, not closed** (decision 7). |
| Search for a green token in `globals.css` and the decisions | None [src: `apps/web/src/app/globals.css:1-57`]. "green" in the decisions means a passing test. | **New token** (decision 10). |

No record says the opposite of the owner's choice. The contradictions above are all with **descriptions of the old
chrome**, which this record amends by name.

## Decision

### 1. Frame C is the chrome specification for the phone cabinet sheet

**Section C** of `docs/design/mockups/Panou dulap telefon - variante.html` (`170ebaa3`) is read as ADR 0104 decision 1
reads a frame:
- its declared numbers are the targets (heights, paddings, gaps, radii, font sizes);
- where shipped CSS disagrees, the frame wins and the shipped rule is withdrawn by name.

The page is not edited further. Sections A and B are a record of what was offered, not a specification. **What frame C
does not govern:**
- the content inside an open section (offer rows, finish and handle controls, width controls), which is drawn as
  illustration and stays as shipped;
- the scene and top bar behind the sheet;
- every behaviour rule. DEVELOPMENT-SPEC and the records above still decide those.

**Departures from frame C, each ruled here and reasoned below:**
- the price line's two sizes (decision 3);
- the bin's palette (decision 10);
- the *Extinde* amount text (decision 7);
- the missing *Poziție* label (decision 6);
- the order of the extension pill (decision 6). The frame agrees with the plan here; this is a departure from §9 *2a*,
  not from the frame.

### 2. No footer: the header carries the title, the details, the price, and two round buttons

The header is a two-column grid with three children, in DOM order: the text column (column 1), the actions cluster
(column 2), and the flag region (decision 3), which spans both columns on a row of its own beneath them. Reading order
is therefore title, details, price, bin, ✓, reason, warning, and that is also the visual order.
- **Text column**, in DOM and visual order:
  - the title: one line, ellipsis (frame C `.hdr-title`);
  - the details (`Perete B · suspendat · 600 × 700 mm`): **allowed to wrap, never clipped**. At 320 px the text column
    has about 184 px against 207 px of Romanian details *[measured]*. Ellipsis would cut off the dimensions, which are
    the part a customer checks;
  - the price line (decision 3).
- **Actions cluster:**
  - the **remove** button: a 44 px round bin. Its accessible name is `panel.remove` (*Elimină dulapul*) and the icon
    is `aria-hidden`. It is present iff `canDelete`, and native `disabled` iff `isRemoveDisabled`, exactly as today;
  - the **done** button: a 44 px round green ✓. Its accessible name is `panel.done` (*Gata*), and it calls `deselect`.
  - the remove-disabled reason (decision 4).
- **The × button is removed.** It and *Gata* call the same `deselect` [src], so the sheet loses no function.
- Test ids `panel-remove`, `panel-done`, `panel-label` and `panel-detail` are kept. `panel-close` is deleted.

The header stays outside the scrolling body, so the remove and done buttons are always on screen. This is §11 row 41's
*"stay pinned"*, kept in a new place.

### 3. The price line and its flag move into the header, with one live region and one size

- The price is **the one** `panel-price` element (`aria-live="polite"`). It sits in the header text column and is
  rendered only when `footer.price` exists. With no price the header has two lines and no empty *de la*.
- **Its label and amount are set at one size**, label at 400 and lowercase, amount at 700 (ADR 0107 d6, ADR 0104 A1).
  Frame C's 13.5 / 14.5 px is departed from. The implementer picks the one size from the frame's range, 14.5 px unless
  the visual pass says otherwise.
- **At ≥ 900 px the price stays hidden**, as today: the desktop top bar shows the figure (frames D2B/D2C).
- The **flag region** (`panel-price-flag-region`, `role="status"`) stays mounted in every state with `display: contents`.
  It is the header's **third direct child**, after the actions cluster, not a child of the text column, which could
  not span under the actions. When the total is flagged, the warning (`panel-price-overflow`) is a grid item placed with
  `grid-column: 1 / -1`, a full-width block **under the header row**, in the ADR 0065 caution palette. It stays hidden at ≥ 900 px, as today. It is never `display: none` on the phone, because
  that would drop the live region.
- There is no second copy of the figure on any shell: one element, hidden by the stylesheet on desktop.

### 4. The remove-disabled reason stays visible, under the two buttons

`panel-remove-reason` keeps its role (§13.1: the reason travels with the greyed control). It renders under the actions
cluster, right-aligned, wrapping inside the cluster's width rather than widening it. **A property also holds today and
must keep holding:** whenever `footer.isRemoveDisabled` is true, `describeNotice` returns a visible notice
(`describeLockedNotice` runs first whenever `editability.isReadOnly`, `panel-model.ts:484`) [src]. So the full sentence
is always on screen below the header, even if the short reason were cut.

### 5. The notice row stays between the header and Poziție

The panel-wide notice (`panel-notice`, `role="status"`) sits where it is today, in DOM and visual order: after the
header and before Poziție. This includes the move confirmation *Mutat la stânga.*, the read-only, access, save and
conflict notices, and their action buttons. The phone sheet is anchored to the bottom of the screen, so when a notice
appears in the collapsed state the sheet grows **upward**. **Poziție and the dock must not move.** That is a criterion,
because a control that moves under the finger between press and release takes the wrong tap (ADR 0140, decision 4's
precedent).

### 6. Poziție is one row of 44 px pills: the moves first, then the extensions, wrapping and never scrolling

- **DOM order:** move-left, move-right, then the extensions screen-left first. This amends §9 *2a*'s *"between them"*,
  and frame C draws it this way. **Why the order changes:** the row must wrap rather than scroll (M15's rule and the
  brief's *no horizontal overflow*). Wrapped in the old order, the row would read `[‹ left][extend] / [right ›]`, which
  splits the pair. In the new order an overflow drops the extensions to a second line together, and the moves stay
  side by side.
- **Wrap rule:**
  - the two moves always share the first line;
  - when the line cannot also hold the extensions, they wrap as a group to a second line;
  - no horizontal scroll, ever;
  - as a last resort (320 px in Russian), a move's label may wrap inside its own pill. The pill stays ≥ 44 px tall.

  *[measured]* overflow of a single non-wrapping row, 16 px side padding, frame C's type:

  | Row content | at 390 | at 320 |
  | --- | --- | --- |
  | RO moves only | 0 | 0 |
  | RO + `+50` | 0 | +41 |
  | RO + `+50 mm` | 0 | +68 |
  | RO + `+200 din 700` | +29 | +99 |
  | RO + two `+50 mm` | +100 | +170 |
  | RU moves only | 0 | +1 |
  | RU + `+50 мм` | +28 | +98 |

  So the second line is a real, common state, not an edge case.
- **Move pill:**
  - the arrow and the label sit on one line, the left arrow before the label and the right arrow after it;
  - the right pill reverses its row by CSS on an `aria-hidden` glyph, so the visual order of readable content matches
    the DOM;
  - `min-height: var(--touch-target)`, radius `--radius-chip`, 13.5 px / 600.
- **Extension pill:**
  - dashed, with a width icon and the amount label;
  - the word *Extinde* is not drawn on the phone, and the accessible name (`extendName`) still starts with it.
- **The *Poziție* title** is not drawn in frame C. On the phone it is visually hidden, not removed: it still labels the
  section and the `role="group"`.
- Refusals, the keyboard (←/→ only inside the row, `moveOnKey`), the mapping (`crossesOnScreen`) and the read-only
  disabling are **unchanged**.

### 7. What the pills show for a refusal and for an extension amount

- **A refused move, below 900 px (OQ-2 (ii), owner, 2026-12-12).** The reason is **not** drawn inside the pill. The
  pills stay 44 px tall. A **full-width line under the Poziție row** shows the reason, **up to two lines** (clamped
  beyond that), and the full sentence stays in the move button's accessible name. The arrow-of-the-refused-side prefix
  is part of the drawing OQ-2 (ii) described when it was asked; the owner's relayed answer names the line, the two lines
  and the 44 px pills, so the prefix is **[inf]** until the W1 visual pass shows it.
  - This replaces M15's one-line clamp inside the pill (§10.1's 2026-12-05 note) **below 900 px only**. At ≥ 900 px
    the rail keeps today's reason under the label inside the pill, whole and unclamped (decision 11).
  - **For W1 to settle, and to stop and report if it needs more than CSS and markup in `editor-panel.tsx`:** one DOM
    serves both shells (decision 11), so the reason must be placed under the row on the phone and inside the pill on
    the rail without a second copy of the sentence in the accessibility tree and without a second live region. The
    accessible names stay byte-identical (plan AC-P4).
  - **BACKLOG 333 is touched, not closed.** The M17 `MOVE_ACROSS_CORNER_WIDTH_DIFFERS` sentence runs to about 150
    characters *[inf, as drafted before OQ-2]*, and two lines may still not hold it. W1 measures the longest real
    refusal at 390 and 320 px and records whether the clamp cuts it. If it does, 333 stays open with that measurement.
- **The extension amount** stays the shipped label: `+N mm`, or `+N din G` when the gap is wider than the offer, with
  the ↔ icon (**OQ-4, owner, 2026-12-12: "+50 mm"**). Frame C draws `+50`. Dropping *mm* needs two new message keys in
  two locales and new golden hashes, and it buys no fit:
  - Romanian `+50 mm` already fits at 390;
  - Russian overflows with or without *мм*: 144 + 66 + 152 px of pills plus 16 px of gaps is about 378 px against
    358 *[inf from the measured pill widths]*.

### 8. The section buttons become a bottom dock; the sheet's states do not change

- The section buttons (`section-nav`, `<nav aria-label="Secțiuni">`) become the **last child of the sheet**, after the
  scrolling body. Visual and DOM order are the same: header, notice, Poziție, content, dock.
- **The dock:**
  - 64 px tall, with a top border;
  - **N equal columns**, where N is the number of offered sections (1–4). It is not a fixed 4: a slot offers one
    section, so a slot's dock is one full-width button;
  - each button has an icon above its label, `aria-hidden` icons, and the `count` badge on *Înlocuiește* only (from
    `SectionIndexEntry`, unchanged);
  - the open section's button carries `aria-current="true"`, an accent top bar and a tinted background.
- *[measured]* label widths at 12 px / 600: longest four-up label 63 px (*Înlocuiește*) against 80 px columns at
  320 px; the one-up slot label 121 px (*Adaugă aici un dulap*), RU 129 px.
- **Absent when nothing is offered** (N = 0, a corner piece), as today. **Hidden at ≥ 900 px**, as today.
- **States are unchanged** and `use-sheet-section.ts` is not touched:
  - collapsed on a pick;
  - 78 dvh once a dock button is pressed;
  - pressing the marked button does nothing;
  - the next pick collapses;
  - a void opens expanded at its one section;
  - a command keeps the open section.

### 9. Heights

- **Open:** 78 dvh, as frame C draws (658 px at 844). Content scrolls between Poziție and the dock.
- **Collapsed:** sized to its content, capped at 78 dvh: grabber, header, notice when present, Poziție, dock.
- **Below 640 px of height:** the header and the dock stay pinned. Poziție scrolls with the open section, as
  `.pinned` does today.

### 10. Colours

- A new token in `globals.css`: `--confirm: #3f7a45`, the only green in the palette. White on it is 5.15:1 and it is
  4.85:1 against `--paper` *[computed]*. The ✓ button is white on `--confirm`.
- The bin keeps **today's** `.remove` palette (`#9b2c2c` on `#fdf6f6`, border `#e0b4b4`). Icon contrast is 7.06:1
  *[computed]*. Frame C's own remove tokens (`#8f2d2d`, `#fdf3f2`, `#e3b9b5`) are not adopted, because the
  instruction was *"today's pale red"*. Whether *"bin can be red"* meant this or a solid red fill was OQ-3; **the owner
confirmed today's pale red** (2026-12-12).

### 11. One DOM for both shells

The remove and done buttons are in the header, in the DOM, on **both** shells, and Poziție has one DOM order on both.
There are only three ways to give the desktop rail a different arrangement:
- **duplicate the controls** and hide one copy per shell. That gives two `panel-done` and two `panel-remove` (Playwright
  strict mode fails on any locator) and a second copy of every remove-disabled state;
- **reorder by CSS**, which creates the DOM/visual focus-order mismatch this record must not create;
- **change the desktop rail.**

**Ruled (OQ-1 (a), owner, 2026-12-12):** the rail takes the same header actions, with the ✓ in the ×'s place and the bin beside it,
and the same Poziție row. It keeps everything else: every section stacked, no dock, no price in the rail, 420 px, the
desktop spacing tokens. On desktop the round buttons are sized by `--chip-height` (52 px), as the × is today.

**The rail's Poziție row under (a)**, drawn this way in OQ-1's picture. Only two things change from today, the order and
the arrow:
- **Order and wrap:** the moves first, then the extensions, with decision 6's wrap rule.
- **Arrow:** inline on the label's line, the right arrow after its label.
- **Kept from today's rail:**
  - `min-height: var(--chip-height)` (52 px);
  - 11 px radius;
  - 13 px / 700 type;
  - the word *Extinde* drawn before the amount, since the rail has room;
  - a refused move's reason under the label, whole and unclamped, as §10.1's note requires. (The phone alone moves
    the reason to a line under the row, decision 7.)
- In a 372 px content column a row with an extension usually takes two lines *[inf]*. Today's 2 × 2 layout for four
  controls is replaced by moves on line 1 and extensions on line 2.
Precedent: ADR 0104 Amendment G's O-2 already let a desktop focus order depart from its frame *"because one DOM serves
both shells (ADR 0003 §5)"*.

### 12. Copy, model names and the spec text

- **No new message keys.** Icons carry no text. Every accessible name already exists (`panel.remove`, `panel.done`,
  `position.extendName`, the section titles).
- **`panel.close` becomes unused** and is deleted from `ro.json`, `ru.json` and `content.ts`, with its golden-hash
  entry. ADR 0188 treats a key that a release removed as stale and ignored: *"It never throws."* [doc,
  `0188-…md:203`].
- **Model names stay** (`PanelFooter`, `OpenPanel.footer`, `describeFooter`). §9 item 7 is the model's name for the
  group, and renaming it touches about ten test files with no behaviour change. A rename may follow as a
  coordinator-only wave. It is not owed by M19.
- **Dated notes owed in M19 W0 (written 2026-12-12),** each quoting what it amends and pointing here:
  - DEVELOPMENT-SPEC §9 item 1, §9 *2a*, §9 item 7;
  - §10's "footer pinned" sentence and its 2026-12-05 note;
  - §10.1's table rows, practical rule 3 and its 2026-12-05 note;
  - §11 row 41;
  - ADR 0003 §5b; ADR 0104 (decision 1 and A1); ADR 0107 decision 6's surface list; ADR 0191 Q7.

## Alternatives considered

- **Layout A (tab strip under Poziție, one-row footer).** The smallest change, and it measured 439 px of content [doc,
  commit `8f840f41`]. Offered and **not chosen** by the owner.
- **Layout B (a menu of groups, then a page per group).** It measured 532 px of content but costs an *Înapoi* tap to
  switch groups or to move the cabinet. Offered and **not chosen**.
- **Gata as a floppy "save" icon** (the owner's literal words). Not drawn: the configurator autosaves and *Gata* saves
  nothing, so a save icon would claim a commit that ADR 0003 §5b says this control must not have. Recorded as the chosen
  reading. The owner confirmed it through OQ-3 (2026-12-12).
- **Keep the × and add the ✓.** Two controls with one function in a header that the brief asks to shrink. Rejected.
- **Keep the desktop rail exactly as it is.** Not reachable with one DOM without duplicated controls or a focus-order
  mismatch (decision 11). Offered to the owner as OQ-1 (c) with its cost stated; **not chosen** (OQ-1 (a) was).
- **Extensions between the moves, scrolling sideways when too wide** (frame C's `.pos` declares `overflow-x: auto`).
  Rejected: a control scrolled out of view has no cue, and M15's rule and the brief both forbid horizontal overflow.
  Frame C's `overflow-x` is the one declared number that is not adopted.
- **Ellipsis on the details line.** Rejected: at 320 px it would cut off the dimensions (decision 2).
- **A fixed four-column dock.** Rejected: a slot has one section, and three empty columns would read as missing
  options.

## Owner questions

Each was drafted as text and asked by the coordinator with a picture (WORKFLOW, *Owner questions about look or layout
carry a picture*). The questions are kept as asked, and the answers follow them.

### Owner answers, 2026-12-12 (relayed by the coordinator; each answer is an option selected on a drawing, not a transcript)

| # | Answer | Effect |
| --- | --- | --- |
| OQ-1 | **(a)** | The desktop rail takes the same header icons as the phone (red bin, green ✓, the × gone) and the same Poziție row. Everything else on desktop is unchanged (decision 11). Unblocks W1 and W2. |
| OQ-2 | **(ii)** | On the phone a refused move's reason shows as a full-width line under the Poziție row, up to 2 lines. The pills stay 44 px (decision 7). This replaces the default (i). BACKLOG 333 is touched and not closed. |
| OQ-3 | **All three confirmed** | *Gata* is a green ✓, not a save icon; the bin is today's pale red; the open sheet stays 78 dvh. BACKLOG 326 closes on this. |
| OQ-4 | **"+50 mm"** | The extension pill keeps today's amount text with the ↔ icon. No new copy keys (decision 12). |

The owner's own words earlier the same day, relayed [relayed, verbatim as the coordinator reported them]: *"replace Gata
button with a Save icon to have less space"*, *"bin can be red"*, *"and approve to become green"*, then *"Start
implementing"*. The ✓ reading of the first sentence is the coordinator's and architect's, and OQ-3 is where the owner
confirmed it. **Status was set to Accepted on this evidence:** the owner chose the design, answered every open question
and said *"Start implementing"*.

- **OQ-1 (blocks W1 and W2: the Poziție order and the header actions both reach the desktop). What does the desktop rail show?**
  - (a) **Recommended.** The same header buttons (✓ where the × was, the bin beside it, both round), no footer row, and
    the same Poziție row. Everything else on the rail is unchanged.
  - (b) The same as (a), but on desktop the two buttons also show their words (*Elimină dulapul*, *Gata*), on a row
    under the title.
  - (c) The rail exactly as today. This costs a second hidden copy of both buttons and their states (decision 11). Not
    recommended.
- **OQ-2 (no block; the default is today's rule). How does a refused move show its reason on the phone?**
  - (i) As today: one line under the label inside the pill. The pill grows to about 48–50 px.
  - (ii) **Recommended.** The pills stay 44 px, and one full-width line under the row gives the reason, prefixed by the
    arrow of the refused side. It is clamped to two lines, and the full sentence stays in the accessible name. That is
    about 2.5 times today's visible width. It touches BACKLOG 333 but may not close it, because the M17 width sentence
    runs to about 150 characters.
- **OQ-3 (no block; the defaults are as drawn). Confirm three readings:**
  - *Gata* as a green ✓, not a save icon;
  - *"bin can be red"* as today's pale red (red icon on a pale red disc), not a solid red disc;
  - the open sheet stays 78 dvh as frame C draws it. If confirmed, BACKLOG 326 closes.
- **OQ-4 (no block; the default is `+50 mm`). Does the extension pill show `↔ +50 mm` (today's words, no copy change)
  or `↔ +50` as drawn?**

## Consequences

- The phone's collapsed sheet drops from about 378–436 px [doc, BACKLOG 325] toward frame C's 198 px [doc, the page's
  own measurement]. The open content area rises above 422 px at 390 × 844, with no notice showing. The plan's
  acceptance criteria state each state's bound.
- BACKLOG 325 closes when W2 measures it in the app. 326 is closed (OQ-3, 2026-12-12). 327 and 333 stay open, with
  notes. A refused move's pill is 44 px on the phone, and its reason is a line under the row, so the collapsed sheet
  grows by that line's height when a move is refused (the plan's AC-C4 is measured in W1, not assumed).
- The ✓ is the only dismiss control. Every test that drove the × repoints to `panel-done`:
  - `tests/e2e/support/panel.ts:119`, the shared helper;
  - about ten specs;
  - three unit files;
  - `qa-8k2`'s `CLOSES_THE_PANEL`.

  Tests that asserted *"× and Gata both dismiss"* reduce to one control.
- One new colour token. The palette's comment in `globals.css` records why it exists and its contrast.
- The model keeps the name *footer* for a group that is no longer a footer. That is a known naming debt, and it is
  recorded above.

## Amendment A — 2026-12-12: the owner's later rulings, after W1

**Status:** Accepted (owner, 2026-12-12, relayed by the coordinator). Decisions 1 to 12 above are **kept as written**;
this section supersedes them only where it names them.

**Evidence tiers for this amendment.**
- *[relayed-verbatim]*: the owner's words as the coordinator reported them from the chat, each shown with a drawing
  (inline widgets and the page https://claude.ai/artifact/RCt17brfcwMJkv3eMdmXm1). These are quotes, unlike the option
  selections of *Owner answers*.
- *[measured]*: the QA agent and the implementer, independently, 2026-12-12.
- *[drawn]*: a figure read off the drawing the owner approved, not a measurement of the app.
- *[inf]*: inference.

### A.1 What the owner said, in order

1. On the move buttons, after the page's two questions: *"Drop word Muta from both buttons, and for second show all
   text"* [relayed-verbatim]. Two readings followed. **Ruling 1** (the move labels lose "Mută": "La stânga" / "La
   dreapta") and **ruling 2** (the whole refusal sentence).
2. On the extension pill: *"now the enlarge button can be more clear what it do : like put the text of the action"*.
3. Then: *"the text +50 mm can be above the <-> and this <-> to be on right of the Extinde"*.
4. **Final for the moves**, on a crop of the drawn control "‹ | Mută | ›": *"this for sure, just record"*.
5. On a crop of the enlarged Extinde pill: *"here make the arrow a little wider like twise"*.

**Ruling 5 (the segmented control) supersedes ruling 1 and the "La stânga / La dreapta" reading of the third message.
Ruling 1 is recorded here as superseded and is not applied.** Its copy edit (`panel.position.moveLeft` →
"La stânga", `moveRight` → "La dreapta", and the Russian "Влево" / "Вправо") is dropped: the keys keep today's text.

### A.2 Decision A1 — the moves are one segmented control (supersedes decision 6's move pills, decision 7's mention of them, and W1 item 3 of the plan)

- One rounded **44 px** control, in this order: the left arrow button, a centre word **"Mută"**, the right arrow button,
  divided by hairlines in `--line`, white fill. Drawn: arrow buttons about 48 px wide each, the centre padded 12 px,
  the whole about 165 px wide [drawn].
- **The arrow buttons keep today's accessible names**, byte-identical (plan AC-P4): `panel.position.moveLeft`
  "Mută la stânga" and `panel.position.moveRight` "Mută la dreapta", in RO and RU, unchanged. A refused move greys
  its arrow (`aria-disabled`, focusable, does nothing when pressed), as today.
- **The centre word is not a button and not focusable.** It is plain text that names the control's purpose. It needs
  **one new copy key** (decision 12's "no new message keys" is amended for this key only): working name
  `panel.position.moveWord`, RO "Mută", RU "Переместить". **The Russian text is owner-given** (owner, 2026-12-12, verbatim:
  *"Muta in russian is Переместить"*), so it is approved, not an ADR 0095 draft; an agent's earlier draft "Сдвинуть" is
  withdrawn. New golden hashes follow (`tests/i18n/golden-output-hashes.ts`, by the procedure in `golden-output.test.ts`).
- DOM order is left arrow, centre word, right arrow, then the extensions, then the reason line. ←/→ still move the
  cabinet only while focus is inside `position-row` (AC-K2); the centre word takes no focus, so tab order is unchanged.
- **Both shells.** One DOM (decision 11), so the control applies at ≥ 900 px too, **by default**. The owner was not
  asked about the rail. **Default, to confirm with the owner at close with a capture.** If the owner rejects it on the
  rail, decision 11's cost applies (a CSS-only difference in the same DOM, or a re-plan), and it is raised before any
  rail-only code.
- Withdrawn by this decision: decision 6's *Move pill* bullets (arrow inline with the label, right arrow after it, the
  13.5 px / 600 pill) and the rail's "arrow inline on the label's line" bullet in decision 11. Decision 6's wrap rule
  stands in its first part (the moves share line 1); the "a move's label may wrap inside its pill" last resort has
  nothing to wrap and falls away for the moves.

### A.3 Decision A2 — the refused reason on the phone shows whole (amends decision 7 and OQ-2 (ii), "up to 2 lines")

- Below 900 px the full-width line under the row shows **the whole sentence, with no line clamp**. The "≤ 2 lines"
  bound of OQ-2 (ii) is withdrawn; the line grows to as many lines as the sentence needs.
- When both moves are refused with **different** sentences, **both sentences show in full**, one under the other.
- Unchanged from OQ-2 (ii): the pills stay 44 px, the reason is not drawn inside the pill, the sentence is byte-identical
  in the button's accessible name, and there is no second live region (but see A5, finding F1).
- **BACKLOG 333.** This ruling is the owner decision the entry asked for, and it **closes 333 on the ruling** once W1b
  measures the unclamped line at 390 and 320 (line counts and heights recorded). It is **not closed yet**: nothing is
  built and nothing is measured.
- Consequence: the collapsed height with a refused move is larger and unbounded by a line count. Plan AC-C4 is
  "measured in W1b" (the reason line's own measured height), not a threshold.

### A.4 Decision A3 — the extension pill on the phone shows the word, and a stacked amount over a wide ↔ (supersedes W1 item 4 of the plan, and decision 6's "the word *Extinde* is not drawn on the phone"; narrows ADR 0191 Q7 again)

- Below 900 px the pill reads **"Extinde"**, then, to its right, **a stacked column inside the same 44 px pill**: the
  amount on top (`+50 mm`, or `+N din G`, the current copy, OQ-4 stands) and a **↔ below it**.
- The ↔ is drawn **about twice as wide as first drawn** (about 32 px against about 16 px [drawn]). It is an **SVG**
  double arrow, not a text glyph, so the width is set exactly and the height stays about 10 to 12 px *[drawn]*. It
  is roughly the amount's width.
- The pill stays dashed and 44 px. The accessible name is unchanged (`position.extendName`).
- **The rail's extension keeps decision 11** (the word, then the amount; no icon) **unless the owner says otherwise.**
  The rail was not asked.
- Fit at 390 and 320 (RO, RU, `+N din G`) is **not asserted here**: it is measured in W1b. The wrap rule (extensions
  wrap as a group to line 2; no clipping, no scroll) stands where it does not fit.

### A.5 Corrections to this record's own measurements (QA, 2026-12-12, [measured])

- **Decision 6's table** gives "RO + `+50 mm`: 0 at 390". **That was wrong.** QA and the implementer measured
  independently: the two-pill moves (270.8 px) + the 8 px gap + a 93.7 px `+50 mm` pill = 372.5 px, against a 358 px
  content width, so the row **does not fit on one line** and the extension wraps. Frame C itself gives 373. The other
  cells of that table were not re-measured by this amendment.
- **Decision 7's premise** "Romanian `+50 mm` already fits at 390" is wrong for the same reason. OQ-4's ruling (`+50 mm`
  stands) is **unaffected**: it rested on "no copy change", which still holds.
- Both corrections are **moot in effect** under A1 (the two-pill layout is gone) but are recorded so the old figures
  are not reused.

### A.6 QA finding F1 and a test that cannot stay (recorded; both fixed or removed in W1b)

- **F1.** On the rail (≥ 900 px) the in-pill refusal reason is a **second, non-ignored copy** of the sentence in the
  accessibility tree, beside the button's own name. It **pre-exists at base**; W1 did not introduce it. It contradicts
  AC-P7's "one copy in the accessibility tree". W1b fixes it; AC-P7 holds the fix.
- **`tests/e2e/phone-sheet.adversarial.e2e.spec.ts:93`** ("tap through a section button reaches the scene"). After the
  dock moved to the sheet's bottom edge, **no canvas lies under the dock band** at 390 × 844 or 320 × 568: QA's scan found
  0 points in every camera [measured]. The test's witness can no longer exist. W1b **deletes or rewrites** it under ADR
  0152, naming the choice and why in the wave report.

### A.7 What is unchanged

Decisions 1 to 5, 8 to 11 (except the rail clauses named in A1 and A3), and 12 (except the one new key). The dock, the
header, the price, the flag, heights, colours and every domain rule are untouched. No change to `panel-model.ts` or
`use-sheet-section.ts` is implied; if W1b finds one is needed, it stops and reports.

### A.8 Open at the close of this amendment

- Rail confirmation of A1 and A3, with a capture, at milestone close (owner).
- Russian centre word "Переместить" is owner-approved; it is longer than the draft it replaces, so its fit at 320 is
  measured in W1b.
- Every width figure under A1 to A3 and the 333 line counts: **measured in W1b**.

**Update 2026-12-13:** the first bullet (rail confirmation of A1 and A3) is **answered for the rail's control and reason
line by A.9 below**. A.9 also changes the Russian arrow buttons' accessible names (the centre word stays
"Переместить"). The measurements A.9 records are the W1b developer's, pending QA.

### A.9 Decision A4 — owner rulings of 2026-12-13, after W1b (amends decision 11's rail bullets and A.2's rail default; changes the Russian accessible names)

**Status:** Accepted (owner, 2026-12-13, relayed by the coordinator). The owner was shown two captures of the rail with a
refused move, one as built (two labelled pills, the reason inside the pill) and one simulated (the segmented control with
the reason under the row), and answered by multiple choice. Each answer is an option selection *[relayed]*, not a
transcript. Nothing in A.1 to A.8 is erased.

**Rulings.**
1. **The rail uses the segmented control, like the phone** (option "Segmented, like phone"). One DOM, so the control of A1
   applies at >= 900 px, and **the reason line sits under the row on both shells**. This **amends decision 11's "a
   refused move's reason under the label, whole and unclamped" inside the pill**, and closes A.8's first bullet for the
   control and the reason line. The reason stays whole and unclamped (A2) and has one copy in the accessibility tree
   (F1, AC-P7). The two QA rail legs that assert the reason inside the pill change to assert it under the row.
   Decision 11's other rail clauses (every section stacked, no dock, no price, 420 px, `--chip-height` sizing) stand.
2. **Russian accessible names of the arrow buttons.** `panel.position.moveLeft` becomes **"Переместить влево"** and
   `panel.position.moveRight` **"Переместить вправо"**, owner-given, so approved and not ADR 0095 drafts. Romanian is
   unchanged ("Mută la stânga" / "Mută la dreapta"). **This amends A.2's "RO and RU unchanged"** for Russian only: the
   names are no longer byte-identical to the pre-M19 Russian names ("Сдвинуть влево" / "Сдвинуть вправо" [src per the
   coordinator's ruling note]); plan AC-P4's byte-identity clause holds for Romanian and for Russian against the new
   text. New golden hashes follow.
3. **Russian wrap at 390 is accepted.** The Russian *Extinde* pill misses line 1 by about 5.5 px (the coordinator's
   figure, relayed); the owner chose "Accept the 2nd line". The wrap rule of decision 6 stands: no clipping, no scroll.
4. **Extension padding 14 px to 12 px** is accepted by the coordinator (not by the owner): the W1b developer needed it for
   the Romanian line-1 fit at 320.

**The W1b developer's measurements (2026-12-13, headless Chromium; `measure-*.json` in the session scratchpad, not in the
tree). [developer-measured, pending QA]** QA has not confirmed any of these, and they are not acceptance thresholds.
- Rail, at 1440 and 900: the Poziție row is **52 px** with and without a refusal, plus a **32.4 px** reason line when a
  move is refused.
- Phone, Romanian: the row is **44 px**, with *Extinde* on line 1 at 390 and at 320.
- The segmented control is **153.5 px** wide in Romanian and **209.3 px** in Russian.
- Longest refusals: Romanian **3 lines (48.6 px)**; Russian at 320, the `p5` case, **4 lines**.
- Collapsed height at `p0`, RO: **401.6 px at 390 × 844 / 372.6 px at 320 × 568**, against the W0 baseline of
  **445.2 / 416.2 px** at the same viewports (coordinator, from the W0 and W1b reports). QA re-measures.

**Recorded, not a defect.** `PositionMoveButton.label` is now drawn nowhere: it feeds only the accessible name. It may be
removed or renamed in a later cleanup; no owner and no wave is assigned.

**Still open.** BACKLOG 333 is **not closed**: it closes once QA confirms the line counts above (A.3). The rail control
is now ruled; a capture of the final rail remains part of milestone close.


## Dated note, 2026-12-13 (owner rulings at the M19 close, relayed by the coordinator)

- **AC-O1.** The ≥ 422 px open content area applies to the quiet sheet (measured 465.7 px at 390 × 844). While a
  3-line refusal shows, it may drop below (sink cabinet 411.1 px); the owner accepted this ("Accept it").
- **Compact phone price block on the configure screen** (outside this record's sheet, same aim): *"reduce the white
  space between price and buttons, i want this block to take maximum less height from the screen"* / *"if needed
  reduce the font size … of the price"*. Built as M19 W2b: 175 → 94 px at 390 px; price at 17 px on the phone only.
- **Rail title** wraps as before; the one-line ellipsis is phone-only (coordinator, from OQ-1 (a)).
- **AC-C5** counts the header grid's 10 px row gap above the flagged-total warning (coordinator).
