# Claude Design prompt — Traduceri, revision 3 (lean)

> **Archived 2026-12-25. Do not read this to act.** A one-time Claude Design brief; the translations screens shipped with M14. Live knowledge: `docs/design/mockups/Traduceri.dc.html` and ADR 0188.

Paste everything below the line into Claude Design. Attach `Lemnaria Dashboard v2.dc.html` (shell, nav, tables, forms,
notices, dialogs, badges, „Paletă provizorie”), `ContBlocks.dc.html` (do not edit) and `ContBlocks2.dc.html`. This
prompt **replaces** the previous Traduceri design (`Lemnaria Traduceri.dc.html`, revision 2), which was too much.

---

Redraw the **Traduceri** section of the attached **Lemnaria Dashboard v2** (administration area of a kitchen
configurator, Lemnaria, Moldova). Only administrators see it. Keep the attached visual language exactly.

**The goal is the simplest screen that works. If something is not listed below, do not draw it.** Desktop 1440 × 900
only. Romanian interface. No mobile frames, no Russian-interface variant.

## What it does, in one paragraph

An administrator edits the text of the website and its e-mails in two languages, Romanian and Русский, **both
editable**, and presses **„Publică”**. Published changes are live on the site within seconds. Edits are saved as drafts
until published. That is the whole product.

## Rules

- Exactly two languages. No add-language, no language states.
- Keys come from the code: no „add text”, no „delete text”.
- **Words only.** Placeholders such as `{label}` and `{requiredMm, number, ::group-off}` are shown as **locked chips**
  that can be moved but not edited. A missing or extra placeholder blocks saving. Plural texts show **one field per
  plural form** with an example number (Romanian: one, few, other; Russian: one, few, many, other), never the
  `{count, plural, …}` syntax.
- Two sources of text, both edited here: **Interfață** and **Catalog** (names and descriptions of items created in
  Catalog). A source filter, not a separate screen.
- **No approval workflow.** There are no „Ciornă” / „Aprobat” states, no „Aprobă”, no bulk approve.

## The only statuses (text badges, never colour alone)

| Badge | Meaning |
| --- | --- |
| *(none)* | Same as the published site |
| **Nepublicat** | Edited, not yet published (a small dot on the row) |
| **De revizuit** | The text in the code changed after this edit was written, or the other language was edited; the site shows the code's text until the administrator decides |
| **Lipsă** | No translation (Russian and Catalog rows only); the site shows Romanian |

## Screens (draw exactly these four)

### 1 — Texte (the whole section is this one page)

One page, no tabs, no tree, no landing page, no progress bars.

- **Top bar:** page title „Traduceri”; on the right the **„Publică (7)”** button (disabled at 0), and a link
  „Versiuni”.
- **Filter row:** **language switch** (Română / Русский: which column is the wide one); **search** (across the key and
  both texts, match highlighted); a **„Grup” dropdown** (Configurator, Preț, Catalog, Revizuire și trimitere, Cont
  client, E-mailuri, Erori și refuzuri, Zona personalului); **status filter** („Toate / Nepublicate / De revizuit /
  Lipsă”) with counts; **source filter** („Interfață / Catalog”).
- **List, one row per text:** the key (small, copyable) with its readable screen name; **Română** and **Русский**
  side by side, **both editable inline** (save on blur or ⌘/Ctrl+Enter, per-row „Se salvează…” / „✓ Salvat · intră pe
  site la publicare” / error); the status badge; a **„⋯”** menu with only **„Revino la textul din fișiere”**.
  Long, plural and e-mail texts show a short preview and a **„Editează”** button that opens screen 2.
- Real rows from different groups, including `reviewScreen.callToAction`, `room.title`, `rejection.WIDTH_TOO_LARGE`
  (placeholders), `accountKitchens.count` (plural) and one Catalog row.
- A **warning** appears when the Romanian text of a row is edited: „Textul în rusă va fi marcat «De revizuit».”
- A **„De revizuit”** row shows, under it, the previous and the new code text side by side, and two buttons: „Păstrez
  editarea mea” and „Folosesc textul din fișiere”.
- Keyboard: ↑↓ between rows, Enter to edit, Esc to cancel.

### 2 — Editare text (side panel opened from a row; plural and e-mail texts only)

- Key and where it appears (one line).
- Romanian field(s) and Русский field(s), stacked, both editable, locked placeholder chips; plural texts: one field per
  form per language with example numbers; e-mail texts: subject / intro / action / note fields, with a small
  e-mail-shaped preview beside them.
- A blocking error under a field when a placeholder is missing or extra; a plain note when the text is identical to
  the other language.
- Buttons: **„Salvează”**, **„Revino la textul din fișiere”**, **„Următorul text →”**.

### 3 — Publicare (a dialog opened by „Publică”, not a page)

- „Vei publica 7 modificări” with the list (key, language, old → new, who).
- **„Publică”** and „Anulează”. Copy: „Modificările apar pe site imediat după publicare.” Do not mention a developer or
  a deploy.
- After success: a notice „Versiunea 13 este publicată.”

### 4 — Versiuni (a dialog or panel opened from „Versiuni”)

A table: version number, who, when, how many changes; on each older version **„Restaurează în modificări”** (it puts
that version back as unpublished edits; it does not publish). The current version is marked.

## States (small variants of screen 1, not extra pages)

Loading (skeleton rows), nothing to publish („Publică” disabled), a saving error, a blocking placeholder error, an
empty filter („Nu lipsește nicio traducere”), search with no result, and the **403** page for a non-administrator
(„Nu ai acces la Traduceri”).

## Do not draw

Language landing page, tabs, group tree, progress bars or counts of approved texts, approval states or buttons, bulk
actions, row flags („Identic cu româna”, „Mult mai lung”), per-text history, a separate Catalog page, a separate
Publicare page, conflict screens, „Nou” markers, add-language, mobile frames, Russian-interface variant, a notes
section.

## Answer back

List any new block you added to `ContBlocks2.dc.html` (locked placeholder chip, plural field group, e-mail preview) and
any new Romanian copy, as lists. Nothing else.

## Checklist

- [ ] One page plus one side panel plus two dialogs, at 1440 × 900.
- [ ] Both languages editable; the Romanian-edit warning present.
- [ ] Only the four statuses; no approval workflow.
- [ ] Locked placeholder chips; one plural field per form.
- [ ] Output in a new `Lemnaria Traduceri.dc.html`; new blocks in `ContBlocks2.dc.html` only.
