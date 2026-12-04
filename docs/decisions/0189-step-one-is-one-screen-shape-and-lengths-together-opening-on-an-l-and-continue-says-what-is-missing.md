# ADR 0189 — Step 1 is one screen: the shape and the lengths together, opening on an L, and *Continuă* says what is missing

Status: Accepted (owner ruling, 2026-12-03)
Date: 2026-12-03
Type: Decision
Milestone: none — an owner-requested screen replacement outside the milestone sequence

## Context

The owner asked, on 2026-12-03, for Step 1's first two screens — sub-state 1A (choose a shape) and 1B/1C (the
lengths) — to be replaced by the design page *Camera · forme în 3D* in the Claude Design project *Modern Kitchen
Cabinets 3D*: frame **C1** (desktop, 1440 × 900, "Formular în stânga, bucătăria în dreapta") and frame **M0**
(phone, 390 × 844, "C1 pe 390 px · imaginea deasupra, formularul dedesubt"). The page is copied to
`docs/design/mockups/Camera - forme 3D.dc.html`, with its pictures in `apps/web/public/room-shapes/`.

The owner's words: *"i want that the first and second screen of the configurator to be replace with the one from
1C, it is interatcive so navigate and check how is working and I want you to implement it"*, and later *"M0 …
this is the mobile version of the C1 that is desktop"*. On review tier: *"It's only some UI changes … it's not
too much review"*.

## Decision

1. **Sub-state 1A is withdrawn as a screen.** A URL that names no shape draws the form over the default room, an
   L with its corner on the left. No dedicated write exists: the draft/URL settle (`room-query-sync.ts`) writes
   the draft as it writes any other, `URL_SETTLE_MS` later, with `router.replace` — so a shape tapped before
   hydration, or a length typed before the settle, is what lands rather than being overwritten by the default.
   The URL parser still reads such a URL as `1A`; nothing draws it. `replace`, not `push`: the bare entry is not a
   Back target.
2. **The shape, the corner and the lengths share one screen.** Desktop: a 480 px form column (shape rows with
   thumbnails, corner choice with thumbnails, fields with A/B/C/H letters) beside an illustrative picture.
   Phone: the picture on top, three shape tiles, the corner, two fields per row, a reassurance note
   (`room.measureNote`). Pointing at a shape row previews its picture without choosing it (desktop only; the
   phone has no hover).
3. **The picture is illustrative, not the room at scale.** Its pins carry each wall's letter and length; pressing
   one moves focus to that wall's field; a pin is red exactly while its field is (a domain reason, or requested
   below). Each pin is a 44 px target (ADR 0104 decision 5) holding the frame's smaller chip. Composition (1F)
   shows the same picture for the composed room, its pins read-only, in place of the top-down plan (owner
   request, 2026-12-03); `PlanPreview` is no longer drawn by any screen.
4. **Step 1's *Înapoi* is withdrawn** (there is no shape screen to return to); `RoomDestination` is `"presets"`
   only.
5. **_Continuă_ is never `disabled`.** It looks inactive until the room leads on (`data-ready`), and pressed
   early it says what is missing: the empty fields turn red (`aria-invalid`, described by the footer's status
   line), the status line names them in red, and focus moves to the first. Over a refused shape or room it ends
   the typing pause, as before, and departs nowhere. Beside it, the status line reads *"Mai rămâne: …"* or, once
   the domain accepts the room, the room in one line (the same sentence as 1F's summary).

## What this overturns, and what it keeps

- **Overturned:** 1A as a screen (ADR 0111's two-step entry keeps its URL contract, decision 3, unchanged);
  Step 1's two-button footer; the disabled CTA of 1B/1C; frame 1A/1B/1C of `Lemnaria Configurator Mobil.dc.html`
  and D1A–D1C of the desktop mockup as the chrome specification for Step 1 (ADR 0104) — C1/M0 replace them.
- **Kept on purpose, departing from the frames:**
  - No example figures inside the empty fields. C1 and M0 draw placeholders (*3600*, *2600*); the form's
    recorded rule — a placeholder puts an example figure in the box a customer may take as prefilled
    (`dimensions-form.tsx` header, ADR 0126) — stands until the owner rules otherwise.
  - Each wall's help control (ADR 0120 Amendments C1/D1) stays, though C1 does not draw it.
  - The corner question's hint and the approved field labels (*Înălțimea camerei*, not the frame's *Înălțime*).
  - One `room.shapeLead` for both widths (M0's shorter phone sentence is not adopted).
- **Unchanged:** the draft/URL convergence loop (ADR 0127), validation and its reasons (ADR 0108, 0120), the
  presets and composition that follow *Continuă*.

## Copy

New Romanian leaves are the frames' own wording; the Russian leaves are an agent draft, **not approved**
(ADR 0095 decision 2): `room.picture.*`, `room.status.*`, `room.measureNote`, `room.heightLetter`, and the
reworded `room.shapeLead`. `room.dimensionsLater` is removed.

## Review tier

**Light** (WORKFLOW, *How much review a wave gets*): UI assembly against the owner's design, no domain rule
changed. Adversarial QA updates the suites; one combined reviewer and a visual pass follow.

## Open

- Higher-quality pictures are coming from the owner; they replace the files in `apps/web/public/room-shapes/`
  under the same names, and the pin positions in `room-shape-pictures.ts` may need re-measuring.
- Whether to adopt the frames' placeholders, and M0's shorter lead.
