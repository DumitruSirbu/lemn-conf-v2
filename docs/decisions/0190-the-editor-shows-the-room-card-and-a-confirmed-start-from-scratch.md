# ADR 0190 — The editor shows the room card, and *De la zero* starts an empty Step 1 after a question

Status: Accepted (owner ruling, 2026-12-04)
Date: 2026-12-04
Type: Decision
Milestone: none — an owner-requested addition outside the milestone sequence

## Context

The owner asked, on 2026-12-04, for "the possibility to start from scratch like is the bottom left banner presented
in C3 and on mobile C4". The frames are on the design page *Camera · forme în 3D*
(`docs/design/mockups/Camera - forme 3D.dc.html`): **C3** (desktop, a "Camera ta" card bottom-left over the scene)
and **C4** (phone, two options: **M1**, *Înapoi* opens a sheet; **M2**, a room card in the kitchen settings sheet).

The owner then chose: on the phone, *Înapoi* opens a sheet showing M2's card (*"is possible on mobile on clicking
back button to show this"*), and the card is **not** added to the kitchen settings (*"don't show in global setting
this as in M2"*).

## Decision

1. **Desktop (≥ 900 px): the room card stands bottom-left over the scene**, 24 px from the scene's edges, owner
   chrome only (absent in the share view and in preset-update mode, as the back links are). It shows the shape's
   thumbnail, the shape and corner, the lengths by wall letter, *Modifică camera*, and *De la zero*.
2. **Phone: the bottom bar's *Înapoi* opens a sheet** holding the same card and *Rămân aici*. The top bar's ‹ keeps
   the back question it asked before.
3. ***Modifică camera* is today's way back**: Step 1 with this room filled in (`roomHrefFromDesignRoom`). On desktop it
   asks the existing back question first; from the phone's sheet it leaves at once, since the sheet is the question.
4. ***De la zero* always asks**, and confirming leaves for `/configurator/room` with no query — Step 1's default room
   (ADR 0189 decision 1). Desktop asks in the app's confirmation dialog; the phone asks inside the same sheet, never
   as a dialog over a dialog. Either way, leaving records that an edited editor was left, as the back question does.
5. **Nothing is deleted.** The design stays at its own link (ADR 0111 decision 5), so the question says what is
   kept.

## What this departs from in the frames

- **The card is M2's card on both widths**: *Modifică camera* outlined beside a smaller *De la zero*, rather than
  C3's full-width button with *"Vrei altă bucătărie?"* under it. One card, one behaviour.
- **C3/C4's "the cabinets that fit stay in place"** under *Modifică camera* is not drawn: the editor cannot keep
  cabinets across a room change today; going back to the room composes a new kitchen.
- **The question's body says what is kept** (*"Bucătăria de acum rămâne salvată la linkul ei…"*) instead of the
  frames' *"Se șterg dulapurile, materialele și dimensiunile de acum"*, which is not true of this application.

## Copy

New Romanian leaves under `configure.roomCard.*` and `configure.startOver.*`; the Russian leaves are an agent draft,
**not approved** (ADR 0095 decision 2), in the informal register the catalogue uses.

## Review tier

**Light** (WORKFLOW, *How much review a wave gets*): UI assembly against the owner's design; no domain rule changed.
