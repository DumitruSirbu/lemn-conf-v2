# Claude Design prompt — Traduceri, revision 2 (owner rulings of 2026-11-29)

> **Archived 2026-12-25. Do not read this to act.** A one-time Claude Design brief; the translations screens shipped with M14. Live knowledge: `docs/design/mockups/Traduceri.dc.html` and ADR 0188.

Paste everything below the line into Claude Design. Attach: `Lemnaria Dashboard v2.dc.html` (shell, nav, tables, forms,
notices, dialogs, badges, „Paletă provizorie”), `ContBlocks.dc.html` (do not edit) and `ContBlocks2.dc.html` (new blocks
go here only), and the existing `Traduceri.dc.html` (the old Lot 3 sketch, which this prompt **replaces**). Also attach
`docs/design/claude-design-brief-translations.md` (the first brief; this prompt overrides it where they differ).

Sources: owner rulings O-1 to O-13 in `docs/milestones/done/M14-translations-management.md`; ADR 0188 (Proposed).

---

You are redrawing one section, **Traduceri**, of the attached **Lemnaria Dashboard v2**: the administration area of a
kitchen configurator for Lemnaria, a kitchen manufacturer in Moldova. Only **administrators** see it. Keep the attached
visual language exactly (tokens, type, nav, tables, form fields, notices, dialogs, badges, the „Paletă provizorie”
badge). It is a tool for rare but careful work sessions: calm, dense, keyboard-friendly.
**Desktop 1440 × 900 is the only priority surface.** Draw a mobile frame (390 × 844) only for T2 and T3; everything
else is desktop. Romanian is the interface language; add a Russian-interface variant of T2 and T3 (text ~30 % longer).

## What the section does

An administrator sees every text the configurator and its e-mails show, in the two languages (Romanian, Русский), and
**edits the translation of every language, Romanian included**, then **publishes**. A published change goes live on
the site within seconds, with no developer and no deploy.

Rules that shape the screens:

- **Both languages are editable.** There is no read-only source language. Editing a Romanian text shows a clear warning
  before saving: „Textul în rusă pentru această cheie va fi marcat «De revizuit».” (and the same the other way round).
- **Keys come from the code.** No „add text”, no „delete text” anywhere. A key removed by a release leaves the list on
  its own.
- **Exactly two languages.** No „Adaugă limbă”, no language states (în lucru / publicată / dezactivată), no flag
  picker. The language switcher is a two-option control.
- **Two sources of text, both edited here, in both languages:** **Interfață** (the app's message files) and **Catalog**
  (names and descriptions of cabinets, materials, colours, hardware and accessories created in the Catalog section; the
  Catalog screens keep the item's data and link here for its words). Each row says which source it comes from.
- **Placeholders are locked chips.** `{label}`, `{requiredMm, number, ::group-off}` are values the app fills in. They
  must appear in a translation unchanged; the translator can move them but not edit them. A missing or extra
  placeholder blocks saving. The administrator edits **words only**: the placeholders and the plural/select structure
  come from the code and cannot be changed in this screen.
- **Plurals:** one field per plural form of the language being edited, each with a live example number (Romanian: one,
  few, other; Russian: one, few, many, other). Never show `{count, plural, …}` syntax. **Select** texts (3 of them):
  one field per variant, labelled with it.
- **E-mail texts** (`accountMail.*`, `leadNotice.*`): subject, intro, action button and note as separate fields beside a
  small e-mail-shaped preview.
- **Nothing the administrator saves is live until „Publică”.** Saving writes a draft. Publishing makes every draft live
  at once as one numbered **version**; versions are never edited; **„Restaurează”** puts an older version back into the
  drafts, to be published again.
- **Per-text „Revino la textul din fișiere”** (reset to the file value) removes the administrator's edit for that text
  in that language.
- **When a developer changes the file text** that an edit was written against, the edit stops applying: the site shows
  the file text, and the row shows **„De revizuit”** with the old and the new text side by side.

## Status of one translation

| Status | Meaning | Badge text |
| --- | --- | --- |
| Ciornă | Written, not approved. Today's texts start here in both languages | „Ciornă” |
| Aprobat | Approved by the owner | „Aprobat” |
| De revizuit | The file text changed after this edit was written, or the other language was edited | „De revizuit”, tooltip „Sursa s-a schimbat” |
| Lipsă | No translation; the site shows the Romanian text (only Russian and Catalog rows can be Lipsă) | „Lipsă” |
| Modificat | Edited, not yet published | „Nepublicat” (a small dot on the row) |

Quiet row flags with a tooltip: „Identic cu româna” (offer „E corect așa”), „Mult mai lung decât textul original”,
„Placeholder lipsă” (blocking). **Do not draw** a „Nou” marker or a „texte noi” notice.

## Grouping

Two levels derived from the key: **group → screen (namespace) → rows**, with a readable name („Ecranul de revizuire”)
and the raw key as secondary text. Groups: Configurator · Preț · Catalog · Revizuire și trimitere · Cont client ·
E-mailuri · Erori și refuzuri · Zona personalului. A namespace no rule maps lands in a visible „Nesortate” group. Each
group and screen shows a progress figure for the selected language („86 / 109 aprobate · 4 lipsă”).

## Screens to draw (desktop 1440 × 900 unless noted)

### T1 — Limbi (the section's landing page)

Two cards, each language named **in its own language**: „Română” and „Русский”. Each shows a segmented bar with numbers
(aprobat / ciornă / de revizuit / lipsă), the count of unpublished edits, and „Deschide” → T2. Below: the **„De
publicat”** strip („7 modificări de la ultima publicare” → T6) and a small „Versiunea publicată: 12 · publicată de
Ana P., 14 nov.”. No language is „published” or „unpublished”: both are always live.

### T2 — Texte (the main list, per language)

The screen used most; make read → edit → next fast.

- Header: two-option language switcher (Română / Русский), progress, „De publicat: 7”.
- **Left tree** (group → screen, with counts).
- **Filters:** status („Toate / Lipsă / Ciornă / De revizuit / Aprobat / Nepublicat”), source („Interfață / Catalog”),
  the row flags. **Search** across key, both languages' text, with the match highlighted.
- **Columns:** key (small, copyable); **Română** and **Русский** side by side, **both editable**; the column of the
  language being worked on is the wider one; status badge; flags; row actions („Aprobă”, „Editează”, „Revino la
  fișiere”).
- **Inline editing** for one-line texts (save on blur or ⌘/Ctrl+Enter, per-row „Se salvează…” / „✓ Salvat” / error);
  long, plural and e-mail texts open **T3**. Keyboard: ↑↓ between rows, Enter to edit, Esc to cancel.
- **Bulk:** „Aprobă selecția” with a count and confirm. No bulk edit of text.
- Real rows from at least three groups, including `reviewScreen.callToAction`, `room.title`,
  `rejection.WIDTH_TOO_LARGE` (placeholders), `accountKitchens.count` (plural) and a Catalog row.

### T3 — Editare text (side panel on desktop; full sheet on mobile)

- Key, group › screen, „Unde apare” (one line, and a thumbnail if one exists).
- **Two fields stacked, Română and Русский, both editable**, with locked placeholder chips; plural texts: one field per
  form per language with example numbers; e-mail texts: subject / intro / action / note fields beside the preview.
- Live checks under each field: placeholder mismatch (blocking, error tone), length warning, identical to the other
  language (info).
- When the **Romanian** field is edited, show the inline warning about the Russian text becoming „De revizuit” (and a
  matching one the other way).
- Actions: **„Salvează ca ciornă”**, **„Salvează și aprobă”**, **„Revino la textul din fișiere”**,
  **„Următorul text →”** to move on without closing.
- History: who changed it and when, the last 5 versions, „Restaurează” on each. For a „De revizuit” row, show the old
  and new file text side by side with the difference marked.

### T4 — Catalog (the same list as T2, filtered to source „Catalog”)

Grouped by catalogue section (Dulapuri, Materiale, Culori, Feronerie, Accesorii); each row links to the item in Catalog;
a disabled item stays listed with „Dezactivat în catalog”. Both languages editable, like T2. A Catalog item's new name
or description is live only after „Publică” here, like every text.

### T6 — Publicare traduceri

Mirror „Publicare prețuri”: the changes since the last publish (key, old → new, language, status, who), grouped by
language and group; a **„Publică”** button with a confirm (it states the number of changes and that the site updates
within seconds); a success state („Versiunea 13 este publicată.”); and the **history of versions** (number, who, when,
how many changes) with **„Restaurează în ciorne”** on each older one (it restores into the drafts; it does not publish).
Copy: „Modificările apar pe site imediat după publicare.” Do **not** mention a deploy or a developer.

### Not to draw

No „Adaugă limbă” dialog, no language state controls, no „Nou” marker, no add or delete text, no flag picker.

## States to draw

Loading (skeleton rows), list, inline editing, saved, save error, a placeholder error that blocks saving, the Romanian
→ Russian warning, a „De revizuit” row with the side-by-side difference, empty filter („Nu lipsește nicio traducere”,
ok tone), search with no result, T6 with nothing to publish, T6 after publishing, a **conflict** notice („Altcineva a
modificat acest text în timp ce îl editai” with „Vezi modificarea”), and the **403** page for an operator who opens the
URL directly. Mobile 390 × 844: T2 and T3 (with a plural text).

## Questions to answer back

1. Is the two-level tree (group → screen) clear, or would a flat list of screens with a group filter be better?
2. Are inline editing (T2) and the side panel (T3) both worth keeping?
3. Is per-row approve plus „Aprobă selecția” enough, or is an „aprobă tot ecranul” action needed?
4. How should the side-by-side file-text difference look, compactly?
5. List any new block kind you added to `ContBlocks2.dc.html` (placeholder chip, plural field group, e-mail preview,
   progress bar, difference view) and any new Romanian/Russian copy, as lists.

## Checklist

- [ ] T1, T2, T3, T4, T6 at 1440 × 900 with the listed states; T2 and T3 at 390 × 844; T2 and T3 in Russian.
- [ ] Both languages editable everywhere; the Romanian-edit warning present.
- [ ] No add or delete text; no add-language; no „Nou” marker; no language states.
- [ ] Placeholders are locked chips; plurals are one field per form with example numbers; words only.
- [ ] Draft vs published is clear; „Publică” makes everything live at once; versions and „Restaurează în ciorne”.
- [ ] Per-text „Revino la textul din fișiere”.
- [ ] Statuses and flags carry text, not colour alone; 44 px targets.
- [ ] Output in a new `Lemnaria Traduceri.dc.html`; new blocks added to `ContBlocks2.dc.html` only.
