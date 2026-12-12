# M13 — The staff "Presete" screen (S5): order, hide and show, preview, edit in 3D, delete

Dated status, 2026-12-11: shipped to main (PR #18, 2026-11-29); archived. The status line below is historical. Open items carried to `docs/backlog/open.md`.

Status: **Planned** (2026-11-14, architect). Revised on 2026-11-15 four times:
- for the owner's three sets of rulings;
- for the two plan reviews (security and logic), whose findings are applied below and listed in §12.

**Nothing is built and nothing is dispatchable yet.**

- **ADRs 0186 and 0187 are Accepted** (owner, 2026-11-15, in chat), conditional on the security-read fixes. **The
  security re-check (2026-11-15) holds that acceptance**; its findings F1–F10 are applied here (§12).
- **W0:** the numbering re-check and the ContBlocks2 re-render are **done** (coordinator, 2026-11-15; §7.1).
  **W1a and W7a are dispatchable.**
- **No owner question is open.** O-11 ruled 2026-11-15: a deleted preset is **not** restorable (hard delete, (b)). W6 was re-planned for (b) on 2026-11-16 (five waves, §7.6).
- **Branch:** `claude/presets-admin-panel-54e212`, cut from `main` at `c48992e8` (M11 merged as PR #17) [source-verified:
  `git log`].
- **Numbering is checked (W0 item 5, done 2026-11-15).** The coordinator checked `origin/main`, every remote branch and the
  primary checkout's `fix/owner-feedback-2026-11-14` (`b77142ee`; M12 committed with ADRs `0182`–`0185`). No M13 or
  later, no ADR 0186 or later, and no migration 0031 or later exists anywhere. This plan takes:
  - **M13**;
  - ADRs **0186–0187**;
  - migrations **0031–0033**, plus the runbook-only `DELETE` grant (W6a).

  A later collision is still possible if another branch lands first; whoever commits second re-checks.
- **The design is v4** (owner's export of 14.11.2026), §1.
- **What this plan inherits.** M8B Lot 3's outline waves L3-S10, L3-S11 and L3-U7 (`M8B-account-screens-lot3-plan.md`
  §7.3) are superseded by this plan.

**Evidence tiers.**
- **[mock]** The repository copy `docs/design/mockups/Presete administrare.dc.html`, cited by line. Card markup is
  cited from `docs/design/mockups/ContBlocks2.dc.html` (`CB2:`).
- **[src]** Source read at `c48992e8`, cited as `file:line`.
- **[doc]** A repository record, quoted.
- **[owner]** The owner's rulings, relayed by the coordinator.
- **[rev]** A finding of the 2026-11-15 plan reviews, verified by the reviewer in source.
- **[run]** A command the architect ran (`cmp`, `shasum`, `diff`, `grep`, `git`). No test, gate or browser was run.
- **[inf]** The architect's inference, with what would falsify it.

## Owner rulings, 2026-11-15

All relayed by the coordinator from the owner's chat, in substance [owner]. They are recorded in ADR 0186 (presets) and
ADR 0187 (limits).

### First set

| # | Ruling | Effect on this plan |
| --- | --- | --- |
| O-1 | **(a), broadened.** Copy-on-use makes it safe: a kitchen started from a preset is a copy, so updating a preset never changes kitchens started from it. "Editing a preset" means **full 3D editing**, everything the 3D editor can do. Saving **updates the existing preset in place**. In the editor, "Salvează ca preset" **becomes "Actualizează presetul"** when the design being edited is a preset. The id never changes | `0032`, the update path, the server-decided button (§4 P-11 to P-13) |
| O-2 | **On a phone, "Editează în 3D" opens the standard mobile 3D editor** with the update button; no new design is needed | One editor on every width (with O-9) |
| O-3 | **As recommended:** the new Romanian copy is approved as drafted | Leaves enter the copy lock as `Drafted`; Russian stays an agent draft (ADR 0095) |
| O-4 | **As recommended (a):** the toasts keep their words; up to 60 s of public caching is accepted | An owner-accepted residual |
| O-5 | **As recommended (a):** a newly saved preset lands last | P-4 |
| O-6 | Staff have **no limits**; limits apply only to end users | ADR 0187. **Narrowed by the third set** (items 1 and 2 below) |

### Second set

| # | Ruling | Effect on this plan |
| --- | --- | --- |
| O-7 | **(a): keep the two staff kitchens-list buckets** (300 list pages and 600 kitchens opened per hour per account). The owner's remark: "I doubt an operator will edit more than 20 kitchens per hour… 600 per hour is really a lot." He finds both figures very generous | Kept at their figures; lowering them is a non-blocking follow-up (§6) |
| O-8 | **(a): keep every sign-in and account-protection limit as it is** | Untouched by every wave |
| O-9 | **(a): the standard editor on desktop too.** While it updates a preset it **hides the price bar and "Cere oferta"** | S5H's staff-frame editor and S5J's return are owner-ruled departures |
| O-10 | **A preset is defined by its room: shape and wall widths. Room and walls never change through a preset update.** Only what the 3D editor (Step 2) offers can change. "Step one shouldn't be part of the preset update, only the second step." | The update refuses any room not exactly the preset's. No grant ever covers a room column. The working copy enters Step 2 in the preset's own room |

### Third set

| # | Ruling | Effect on this plan |
| --- | --- | --- |
| T-1 | **Caps: "keep the four, remove the rest."** | ADR 0187 rewritten (decision 4); waves W7d, W7e |
|  | Kept for staff too, at today's figures: the preset-creation cap (100 a day), the audit-log page bucket (300 an hour), the item-usage bucket (120 an hour), and the contact-form limits |  |
|  | Removed, all staff-only per-account buckets: note (120 / h), status (120 / h), unhide (60 / day), seen (600 / h), price-dashboard read (300 / h), price draft (600 / h) |  |
|  | Staff stay exempt from every customer limit (mint, saves, shares, reads, preset reads, profile) **except the contact form** |  |
|  | The kitchens list and kitchen open stay (O-7); the sign-in limits stay (O-8) |  |
| T-2 | **"Add rate limits" on the new staff preset routes.** Per-account limits on list, image, visibility, move, update, delete and working copy. The figures are generous enough that no normal work reaches them, framed as protection against a stolen session or a runaway script, like O-7 | §4 P-16; ADR 0187 decision 5 names them as the exception to "staff not limited". Figures are provisional and the owner may retune them |
| T-3 | **Delete a preset:** "I want to have a way to delete a preset." This supersedes O-L3-5's "no delete". Kitchens started from a preset are copies and are unaffected | Waves W6a–W6c; ADR 0186 decision 11. Soft or hard is **O-11** |
| T-4 | **Disable a preset** = the existing hide and show ("Ascunde" / "Arată"). The coordinator told the owner this and asked to be corrected if not | No new control; recorded |
| T-5 | **A preset from a customer's kitchen:** "It's not the worst idea to use the existing customers' kitchens and make from them a preset. I think this can be an interesting option." | Optional final waves W8a–W8b, blocking nothing: "Salvează ca preset" from the staff kitchen page, administrator-only (`preset.create`). No customer data may reach the preset |
| Acceptance | ADRs 0186 and 0187 accepted by the owner, conditional on the security-read fixes | Applied here (§12); W0 re-checks them |

### Fifth set (2026-11-15, relayed by the coordinator)

| # | Ruling | Effect on this plan |
| --- | --- | --- |
| F5-1 | **The staff card shows the same generated name as Step 1** ("{form}, {walls} mm, {finish}") | The finish is not a `presets` column and the list may not read `design_document` (F7). `0032` (W5a) also adds a nullable finish fact for the generated name, set on every save and update (W5a/W5e and the existing create route); the staff list selects it and the wire carries it. Presets saved before `0032` show the name without the finish until their next save or edit. W2a's wire gains it in W5b |
| F5-2 | **Staff get the normal customer limit on the public preset list and pictures** (supersedes W7c's exemption of those two routes; ADR 0187 table and residuals updated) | W7c reverts those two routes to `refusalOfPresetReadLimit`; the preset save route keeps its exemption and the creation cap |

### Coordinator rulings and carry-forwards from the W2b reviews (2026-11-15)

- **409 body shape on the staff move route:** `{status: "order-changed"}`, in the staff routes' kebab-case `status`
  convention (ADR 0186 d6's `PRESET_ORDER_CHANGED` names the condition, not the wire spelling). The preset-family
  routes under `/api/designs/{id}/preset` (W5e) keep their `{code: "PRESET_…"}` convention.
- **The 409 copy** ("Altcineva a schimbat ordinea între timp. Am încărcat ordinea actuală.") is not drawn in the v4
  mockup; it is the owner-approved O-3 draft. W4b cites O-3 as its source.
- **Fake vs Neon on a revoked session (W1b store, for a later persistence wave):** for a stale or no-op move, and an
  `unchanged` visibility, Neon answers 409/200 while the fake answers 401 (it checks the actor first). Nothing is written
  either way. Document the difference in the port, or align the fake, in the next wave that touches the store.
- **W2c** still owes merging the fake staff preset store's audit rows into the fake audit store.

### Fourth ruling (2026-11-15, relayed by the coordinator)

| # | Ruling | Effect on this plan |
| --- | --- | --- |
| O-11 | **"Should a deleted preset be restorable?" — "no".** Option (b), hard delete: the row is removed; only the nightly backup keeps it (14 days); the audit log then names it only as "Preset" | No `0034`. `DELETE` on `presets` is a runbook-only owner grant (never an executable GRANT in a migration, F10). The live predicate stays `status in ('published','hidden')`. **W6a–W6d must be re-planned by the architect for (b) before W6a is dispatched** (W6b's `deleted_at` backup work falls away; the delete batch still locks in id order and renumbers null-first) |

---

## 0. Goal, scope, non-goals

**Goal.** An administrator can do all of the following on `/[locale]/staff/presets`:
- see every live preset, visible and hidden, in the order Step 1 uses;
- hide or show one (this is also "disable", T-4);
- move one;
- preview one;
- delete one (T-3);
- edit one in the standard 3D editor, in place.

Step 1 follows that order and never shows a hidden or deleted preset. Staff are exempt from the customer limits, as
ADR 0187 rules. Optionally, an administrator can make a preset from a customer's kitchen (T-5).

**Out of scope.**
- The client's Step 1 chooser (`Presete.dc.html`, M8D).
- The S3 revision (M12).
- S4 Personal and S7 Traduceri (v4 pages exist; future work).
- Creating a preset other than from the editor (or from a customer's kitchen, T-5).
- A restore screen for deleted presets (O-11).

**What changes outside the staff area.**
- The editor's preset dialog and chrome while it updates a preset (W5g; P-13, P-15).
- Step 1's order (W1a).
- No geometry builder, placement rule or price rule changes. `product-invariants.md` has no anchor, scaling rule or
  structural dependency at stake.
- The one 3D-adjacent item is the thumbnail re-capture. It reuses the existing overview capture: 1280 × 960, at most
  512 KiB (ADR 0112 Amendment A, decisions 4 and 6).

## 1. The design source, as copied

**Copied in planning (2026-11-14) [run: `cp`, then `cmp` exit 0 for both files]:**

| Repo file | From | sha256 | Bytes |
| --- | --- | --- | --- |
| `docs/design/mockups/Presete administrare.dc.html` (new) | `design-source/v4/Presete administrare.dc.html` | `50b86a8b…bf4b6379a` | 86,368 |
| `docs/design/mockups/ContBlocks2.dc.html` (**replaced**) | `design-source/v4/ContBlocks2.dc.html` | `63422251…89c9bf45f` (was `8be0fd0b…7623ea`, 40,562 B) | 46,687 |

**Not copied, because the repository already holds byte-identical copies [run: `shasum`]:**
- `support.js` (`8fe7df74…`) and `ContBlocks.dc.html` (`78b1acba…`).
- `Lemnaria Dashboard v2.dc.html`, which **is** the repository's `Lemnaria Dashboard.dc.html` (`35d189fe…`, the price-4
  file of `3d4d892a`). The brief named that file as the baseline to compare against, but it has no S5 screen. The
  baseline for S5 is `Lemnaria Cont Lot 3.dc.html` (§1.2).

**Why ContBlocks2 is overwritten rather than added.** Every page imports it by name (`dc-import name="ContBlocks2"`,
e.g. `:65`) [mock], and the v4 S5 card needs v4's copy:
- the card's "Editează în 3D" link (`ContBlocks2.dc.html:184`);
- the `prev` block's views and badge (`:163`);
- the `lnk` and `acc` blocks (`:165`, `:167`).

The v4 copy also changes the `kv` and `prev` markup, which `Lemnaria Cont Lot 2.dc.html` and `Lemnaria Cont Lot
3.dc.html` use. On 2026-10-20 the same kind of replacement was checked by re-rendering (`docs/design/README.md`, *Not
copied*); **that check is owed here** (W0 item 3). No test reads `ContBlocks2`: the hits in `apps/` are comments in
`account/` CSS and TSX [run: `grep -rln ContBlocks2 apps packages`].

### 1.1 How the v4 file is built

v4's four staff pages are **one script with different headers**. `Presete administrare.dc.html` differs from v3's
`Bucatarii clienti.dc.html` only at lines 20–24 and at line 146, which reads `const PAGE={ids:['S5'],extra:0};`
[run: `diff`]. The S5 data and frames are therefore **identical in v3 and v4**. v4's change is that it *renders* S5:
none of v3's three pages listed `'S5'` in `PAGE.ids`.

The header states the status: "Neimplementat · blocat: amendament ADR 0112, revizie de securitate (ADR 0174)" (`:24`),
"Textele sunt provizorii · Server: de stabilit" (`:26`) [mock].

### 1.2 What v4 adds over the repository's last S5 design (`Lemnaria Cont Lot 3.dc.html`, 2026-10-20) [run: `diff`]

- **New frames S5H, S5I, S5I2, S5J, S5K**: edit in 3D, the save confirm, saving, saved, save failed (`:325-329`).
- **The card's main action "Editează în 3D"** (`:318` note; `ContBlocks2.dc.html:184`).
- **The audit row "a modificat presetul"** (`:257`) and the RU action «Пресет изменён» (`:341`).
- **Navigation regrouped.** Admin nav: Clienți · Catalog (Dulapuri, Feronerie, Materiale, Accesorii, Setări implicite,
  **Presete**) · Prețuri · Conținut (Traduceri) · Echipă (Personal) · Jurnal de audit (`:199`, `:390`).
  - Lot 3 had a flat list (`Lemnaria Cont Lot 3.dc.html:198`).
  - The price-4 dashboard put "Presete" under "Administrare" (`Lemnaria Dashboard.dc.html:535`, `gA:'Administrare'`).
  - **Ruling P-1 (§5): v4 wins.** It is the owner's latest export, and ADR 0104 decision 1 makes the mockups the chrome
    specification.
- **S6 Prețuri is removed from this family** (it lives in the price dashboard now).

### 1.3 A correction to the coordinator's list of v4 states

The relayed brief lists "notes ('Nota nu a fost salvată')", "session-expired" and "service-unavailable" states for the
presets screen. **They are not S5 frames.**
- `PAGE.ids=['S5']` renders exactly 14 frames: S5A, S5B, S5B2, S5C, S5D, S5D2, S5E, S5F, S5G, S5H, S5I, S5I2, S5J,
  S5K (`:316-330`; S5B2 is mobile-only by `:401`) [mock].
- "Nota nu a fost salvată" is S3's notes column (`:219`); the session-expired sheet is S1C/S2F (`:270`, `:283`).
  Both sit in the shared script but are not drawn on this page.
- S5's only 503 frames are the reorder failure (S5E, `:323`) and the save failure (S5K, `:329`).
- The session-expired, list-503, 429 and 403 states of S5 are **undrawn**. §4 rules how they are built.

## 2. What the v4 frames specify (S5) [mock unless marked]

Route: `/[locale]/staff/presets (propusă)` (`:316`). Role: every S5 frame is `role:'adm'`, `nav:'p'` (`:317-330`). The
administrator alone holds `preset.manage`: `ADMINISTRATOR_CAPABILITIES` is every capability but the client's own pair
(`capabilities.ts:55-57`) [src]. The operator's menu has "Bucătării clienți" only (`:198`, S1A `:268`). Title:
"Presete". Subtitle on every grid frame except S5C: "Presetele noi se creează din editor, cu „Salvează ca preset”."
(`:242`, `:317`).

### 2.1 The grid card (`psg` block: data `:238-240`, `:386`; markup `ContBlocks2.dc.html:175-187`)

| Element | Spec |
| --- | --- |
| Thumbnail | "miniatură Pasul 1" placeholder (`CB2:179`). The card height is 150 px on desktop and 120 px on mobile (`th`, `:240`, `:318`). It is the preset's stored image. |
| Position | `#n`, from 1, over **every** preset, the hidden ones included: the hidden preset sits at `#6` (`PSL[5]`, `:238`; `pos:'#'+(i+1)`, `:239`) |
| Badge | "✓ Vizibil" (green, solid) or "⊘ Ascuns" (dashed outline); for a hidden card the whole card's border is dashed as well (`:386`) |
| Drag handle | `role="button"`, aria-label "Trage presetul {name}", glyph "⋮⋮", 44 px (`CB2:180`; note `:318`) |
| Name | `{formă}, {pereți} mm, {finisaj}` generated, or the typed name (note `:318`) |
| Meta | shape · walls, e.g. "În L · 3200 × 2400 mm" (`:238`) |
| Busy | "Se mută…", `aria-busy`, `role="status"` on the moving card (`:239`, `CB2:183`) |
| Main action | "Editează în 3D", aria-label "Editează în 3D presetul {name}" (`CB2:184`) |
| Move | "▲ Mută mai sus" and "▼ Mută mai jos", `aria-disabled` at the first and the last card (`:386`, `CB2:185`) |
| Toggle | "Ascunde" or "Arată", aria-label "{Ascunde\|Arată} presetul {name}" (`CB2:186`) |
| Preview | "Previzualizează", aria-label "Previzualizează {name}" (`CB2:186`) |
| Focus rings | 2 px `#7c5c3d`, offset 2 px, one per control (`OL`, `:147`; `:386`) |
| Grid | 4 columns on desktop, 1 on mobile (`:240`, `:318`) |

### 2.2 The frames

| Frame | State | Copy (RO) and behaviour | Server note |
| --- | --- | --- | --- |
| S5A `:317` | Loading | four skeleton cards; mobile shows two skeletons | "GET presete: de stabilit" |
| S5B `:318` | Grid, visible and hidden | as §2.1. "„Ascunde” scoate presetul din Pasul 1 și îl păstrează aici." "Nu există „Șterge”." "„Editează în 3D” este acțiunea principală a cardului (S5H)." | "GET presete: de stabilit" |
| S5B2 `:319` | Mobile, scrolled | the second frame for a long list | — |
| S5C `:320` | Empty | hero "Niciun preset încă. Creează unul din editor." / "Presetele noi se creează din editor, cu „Salvează ca preset”." (no subtitle) | "GET presete: de stabilit" |
| S5D `:321` | Order saving, focus on "Mută mai jos" | notice "Se salvează ordinea…"; the moved card shows "Se mută…"; "Mutarea cu tastatura: Tab la butonul „Mută mai jos”, Enter. Starea se anunță într-o regiune live." | "de stabilit" |
| S5D2 `:322` | Order saved | notice "Ordinea a fost salvată" | "de stabilit" |
| S5E `:323` | Order error, reverted | error title "Ordinea nu a fost schimbată", text "Nu am putut salva ordinea. Ordinea a revenit la cea de dinainte. Încearcă din nou în câteva minute." "Textul spune ce s-a întâmplat cu ordinea, nu doar culoarea." | "503 unavailable" |
| S5F `:324` | Hide, no confirm | toast "„{name}” este ascuns. Nu mai apare în Pasul 1." Focus stays on the toggle. "Mesajul nu promite „anulează”." Answer 7: no confirm (`:409`) | "de stabilit" |
| S5G `:330` | Preview | "Este fereastra 1G din Presete.dc.html, nu una nouă." Title "Previzualizare: {name}"; one button "Închide" (focused) | — |
| S5H `:325` | Edit in 3D, preset mode (**desktop only**: "Desenat doar pe desktop") | back "Presete"; title "Editează presetul"; subtitle "{name} · poziția #1 în Pasul 1 · vizibil"; info banner "Schimbările se aplică doar bucătăriilor noi pornite din Pasul 1. Bucătăriile pe care clienții le-au început deja din acest preset nu se schimbă." (`:243`); left: the configurator's 3D editor with badge "Editezi un preset" and views Vedere generală / Perete A / Perete B (`:244`); right: field "Numele presetului", the line "Apare clienților în Pasul 1.", and the accordion "Corpurile presetului", which "se actualizează pe măsură ce editezi"; footer "Salvează presetul" and "Renunță" (`:245`). "Același editor … diferă doar: bannerul, câmpul de nume, „Salvează presetul” în loc de „Cere oferta”, fără preț și fără cerere." "Doar administratorul." | "GET preset: de stabilit" |
| S5I `:326` | Save confirm, focus on "Anulează" | dialog "Salvezi presetul?" / "Clienții noi îl văd așa în Pasul 1. Bucătăriile începute deja din acest preset nu se schimbă. Acțiunea apare în jurnal." Tab ① Anulează → ② Salvează presetul; focus trapped; Esc closes | — |
| S5I2 `:327` | Saving | "Se salvează…", button keeps its width, `aria-busy`, the editor stays on screen | "de stabilit" |
| S5J `:328` | Saved, back in the grid | notice "Presetul „{name}” a fost salvat. Bucătăriile noi îl folosesc de acum."; focus returns to that card's "Editează în 3D"; "Miniatura se actualizează." | "de stabilit · acțiunea se scrie în jurnal" |
| S5K `:329` | Save failed, edits kept | title "Presetul nu a fost salvat", text "Nu am putut salva presetul. Modificările au rămas în editor. Încearcă din nou în câteva minute."; "Nimic nu s-a schimbat pentru clienți." | "503 unavailable" |

**RU (agent draft; "traducere de lucru — de verificat", `:123`):**
- title «Пресеты»; primary «Скрыть / Показать»; error «Не удалось сохранить порядок. Порядок возвращён.»;
- extras «Редактировать в 3D · Сохранить пресет · Изменения применяются только к новым кухням.», «Новые пресеты
  создаются в редакторе: «Сохранить как пресет».», «Переместить выше · Переместить ниже · Предпросмотр», «✓ Порядок
  сохранён», «Видим / Скрыт» (`:316`).

**Audit (S8, same script):**
- rows "a ascuns presetul" and "a modificat presetul", each with the object "Preset" (`:257`);
- the filter value "a ascuns presetul" (S8D, `:345`);
- RU «Пресет скрыт» · «Пресет изменён» (`:341`).

### 2.3 Every "de stabilit" the owner left on S5

1. "Textele sunt provizorii · Server: de stabilit" (`:26`).
2. S5A, S5B, S5C: "GET presete: de stabilit" (`:317`, `:318`, `:320`).
3. S5D, S5D2: "de stabilit" (`:321`, `:322`).
4. S5F: "de stabilit" (`:324`).
5. S5H: "GET preset: de stabilit" (`:325`).
6. S5I2: "de stabilit" (`:327`).
7. S5J: "de stabilit · acțiunea se scrie în jurnal" (`:328`).
8. The route itself is "(propusă)" (`:316`).

All of them are server contracts, not product questions. This plan settles them in §5 and ADR 0186. The ones a mockup
cannot settle are owner questions (§6).

## 3. Gap analysis against the code at `c48992e8`

| # | Needed | Exists today [src] | Gap |
| --- | --- | --- | --- |
| G-1 | An order column | `presets` has no position (`0011_create_presets.sql:61-93`); nothing names `sort_position` [run: grep] | `0031` |
| G-2 | The app may hide, show, delete | "The owner hides a preset by hand … no `UPDATE`" (`0011…sql:37-38, 44-47`); `preset-repository.ts:15, 77-81` say the same; `status` is `published` or `hidden` (`0011…sql:85-86`) | `UPDATE (status, sort_position)` (`0031`). Delete (O-11 ruled (b), hard): a runbook-only `GRANT DELETE`, no migration (W6a) |
| G-3 | Step 1 follows the admin's order | `order by created_at desc, id` then `limit` (`preset-statements.ts:81-82`) | One exported order fragment, used by Step 1 **and** the staff list (A1-2, A2a-2) |
| G-4 | Staff read of hidden rows | Every repository read is `status = 'published'` (`preset-statements.ts:69, 94, 105`). The public image route serves published rows only (`api/presets/[id]/image/route.ts:24-28`). The image CSP is closed for that exact path only (`proxy.ts:389-399`) [rev] | A **separate** staff store and staff image route. The public predicates are untouched. The staff image path gets the same closed CSP (N5) |
| G-5 | Page, gate, navigation | `StaffPage = "kitchens" \| "audit"` (`staff-paths.ts:11`); no presets in `CAPABILITY_OF_PAGE`, `BUILT_STAFF_PAGES`, `NAVIGATION_ORDER` (`staff-page.ts:26-47`), or `GROUP_OF_PAGE` (`staff-navigation-groups.ts:18-27`). The proxy already lists `presets` with exactly 3 segments (`proxy.ts:54-59, 340-345`) | Add `presets` → `preset.manage`, the catalog group after `defaults`, and the label |
| G-6 | Audit actions | Closed list (`staff-audit-action.ts:32-48`). Adding to it breaks exhaustive records at `i18n/content.ts:1505`, `staff-audit-action.ts:143` and `qa-l3-s1-staff-tables.adversarial.test.ts:698`; the filter would list the new actions at once (`staff-audit-filters.tsx:103`) [rev B-1] | `PRESET_AUDIT_ACTIONS` lives in its own domain module (W1b), and joins the closed list only with its labels, copy and filter (W2c, W2d) |
| G-7 | Backup keeps order and revision | `PresetBackupRow` names every column (`preset-row-source.ts:4-26`) | Add `sort_position` and `content_revision`. No deletion column: a deleted preset is absent (O-11 (b)) |
| G-8 | Privilege test | Asserts the full presets column set, `columnsHolding(UPDATE)==[]`, and `set status` as a negative control (`application-role-privileges.test.ts:1144-1178`) [rev S4] | Exact UPDATE sets after `0031` and after `0032`; the negative controls replaced (W1a, W5a, W5c, W6a) |
| G-9 | Preview of any preset | `PresetCarouselDialog` needs `copyStatus`, `onSelect` (`room/preset-carousel-dialog.tsx:61-69`); S5G draws only "Închide" | A close-only variant |
| G-10 | Edit in 3D | The editor shows "Salvează ca preset" when `GET /api/designs/{id}` answers `canAuthorPresets` (`preset-authoring-policy.ts:7-9`). That answer already requires the write token (`api/designs/[id]/route.ts:121-122`) [rev N4]. The save reads the **stored** design (`api/designs/[id]/preset/route.ts:58-145`). `design.presetId` is client-written and is set on every kitchen started from a preset (`adapt-preset.ts:145`, `room/create-design.ts:40-77`) [rev S6]. The editor has no room command (`configure-screen.tsx:153`; `configurator-store.ts:120`). The adapter refuses a preset whose columns and document disagree (`adapt-preset.ts:121-131`) [rev S-10] | A server-made working copy with a recorded design→preset binding (`0033`, S6 (a)); an update route; the button and dialog in update mode; the content revision |
| G-11 | Limits staff hit | No limiter reads the session to exempt anyone; full table in ADR 0187 | ADR 0187: exempt from the customer limits; four caps kept (T-1); new staff preset buckets (T-2) |
| G-12 | Copy | No `staffPresets` namespace | New leaves. Those under O-3 are approved as drafted. Later leaves (delete, update-mode extras) enter as `Drafted`, and the owner's approval is a close item |

**Migrations and grants (all provisional numbers; each has a runbook section in the `0011` form; all are applied, with
the privilege test run as `app_designs`, before the milestone's PR deploys; `deploy.yml` is not used, ADR 0112
Amendment A dated note):**

**`0031` (W1a) [sec F1: the shapes below were run through the unattended screen by the security re-check].**
- `alter table presets add column if not exists sort_position integer` (a bare added column; an inline `check` is
  refused, `migration-safety.ts:455, 585-597`);
- a DO block guarded on `pg_constraint` that adds `check (sort_position is null or sort_position > 0)` (the one DO shape
  the screen accepts, `:505-509`);
- `create unique index if not exists presets_sort_position_unique on presets (sort_position) where sort_position is not
  null`. A unique index cannot be deferred, so **every renumber is two passes** inside one batch: first set each new
  position plus 1000, then subtract 1000 where it is above 1000. Both passes are conditional on the in-batch order
  match. The 250-row list ceiling keeps 1001..1250 clear of 1..250;
- `GRANT UPDATE (status, sort_position)` (runbook step).

**`0032` (W5a).**
- `content_revision integer not null default 1` (a bare added column, no inline check [sec F1]);
- `GRANT UPDATE (design_document, schema_version, typed_name, thumbnail, thumbnail_type, content_revision)`.
- **Never** a room column (`shape`, `wall_a_mm`, `wall_b_mm`, `wall_c_mm`, `height_mm`), `id` or `created_at` (O-10).

**`0033` (W5c).** `preset_working_copies`:
- columns `design_id text primary key`, `preset_id text not null`, `created_by_account_id text not null`,
  `created_at timestamptz not null default now()`;
- every id checked to the 21-character shape; no foreign key (the `0015` precedent);
- `GRANT SELECT`, and `INSERT (design_id, preset_id, created_by_account_id)` only.

**No `0034` (O-11 ruled (b), hard delete, 2026-11-15) [owner].** *Re-planned 2026-11-16; the soft-delete text of
2026-11-15 (`deleted_at`, `GRANT UPDATE (deleted_at)`, a deleted row set `hidden`) is not built.*
- **The grant (W6a):** `GRANT DELETE ON TABLE public.presets TO app_designs`. It is an owner-run runbook step, preview
  first. It is never an executable `GRANT` in a migration: the screen refuses one [sec F10].
  - It is table-wide: Postgres has no column-scoped `DELETE`.
  - Nothing else is granted: no `TRUNCATE`, and nothing on `preset_working_copies`.
- **The live predicate stays** `PRESET_IS_LIVE_SQL` = `status in ('published','hidden')`. With `0011`'s status check, every
  row is live, and a deleted preset is simply absent. Every public predicate (`status = 'published'`) is untouched.
- **The privilege test reads the grant state from the catalog, in two states** (W6a), because no schema change marks
  it. This replaces the column-existence switch of F8.

**Every migration fits the unattended shapes** [sec F1]. `0031` uses a bare column, a guarded DO check and a partial
unique index. The others add a column or a table. Grants are never in a migration file; each is an owner-run runbook
step.

**Runbook fix [rev S4]:** the line at `:960` calls the preset grant `0023`; that number is now `price_book_versions`.
Corrected in W1a.

## 4. Rulings the architect takes (P-rows; recorded in ADR 0186 and ADR 0187)

| # | Ruling | Alternatives | Why |
| --- | --- | --- | --- |
| P-1 | "Presete" in the **Catalog** group after "Setări implicite" | "Administrare" (price-4 file) | v4 is the later export |
| P-2 | **A move names one preset, a target index and the full order the client shows; it runs as one SQL batch [rev S3].** Statement 1 locks every live row `order by id`. Statement 2 compares the current order (`sort_position nulls last, created_at desc, id`) with `expectedOrder` **in SQL**. Only on a match does it renumber by the explicit id list, 1..n, **in two passes** (+1000, then −1000; §3 `0031`), and insert the audit row. Zero rows returned means `409 PRESET_ORDER_CHANGED`. As for every preset write, every write's update is gated on the actor's **live session in SQL** (the audit store's contract, `neon-staff-audit-store.ts:147-190`), and the batch ends with `select 1 / (case when (select count(*) from changed) = (select count(*) from inserted) then 1 else 0 end)`, so a change without its audit row aborts the whole batch; a batch is never retried (`neon-staff-kitchen-actions-store.ts:101-103`) [sec F2]. No application code runs between the statements: the Neon staff stores send `sql.transaction([...])` batches (`neon-staff-kitchen-actions-store.ts:101, 218-229`) | Lot 3's `move {direction}`; a read-then-write in application code | A `SELECT … ORDER BY … FOR UPDATE` under READ COMMITTED can return the order from before its wait. A comparison inside the batch after the lock cannot |
| P-3 | Hide and show are idempotent **in SQL**: `with changed as (update … where id = $1 and status <> $new and <the live predicate of W1b> returning id) insert into staff_audit_events … select … from changed` [rev S3]. A no-op writes no audit row. As for every preset write, every write's update is gated on the actor's **live session in SQL** (the audit store's contract, `neon-staff-audit-store.ts:147-190`), and the batch ends with `select 1 / (case when (select count(*) from changed) = (select count(*) from inserted) then 1 else 0 end)`, so a change without its audit row aborts the whole batch; a batch is never retried (`neon-staff-kitchen-actions-store.ts:101-103`) [sec F2] | A read, then a write | The same batch constraint as P-2 |
| P-4 | A preset saved later has a null position and sorts after every positioned one, newest first (O-5) | — | O-L3-5, O-5 |
| P-5 | The staff read goes through its own store. The public predicates are untouched | Widen `PresetRepository` | CG-L3-10 |
| P-6 | Reads write no audit row; every write commits its audit row in the same batch, and fails closed | Audit the reads | Presets are product data |
| P-7 | Undrawn states reuse their drawn twins. 401 → the staff session sheet (S1C/S2F). List 503 → S2E's notice. 403 → S1D in the shell. **429 on a staff preset write → S5E's revert wording with "Încearcă din nou în câteva minute"**, the same as a 503 (T-2 makes 429 reachable) | New frames | Lot 3 rule |
| P-8 | Drag is its own wave, after the buttons | Drag only | `:318` |
| P-9 | The preview is a close-only variant of `PresetCarouselDialog` | A new dialog | `:330` |
| P-10 | **Two bounds.** **The library:** at most **200 live presets** (published or hidden), enforced in the preset insert's own statement; a full library refuses the save with `409 PRESET_LIBRARY_FULL` and a dialog line. **The staff list read:** at most **250 rows**. Above that (a race past the library bound, or a row added in the console) it answers 503 and logs; the runbook says how to hide or delete from the console. Both figures are provisional constants [rev S-8] | One cap and no library bound | Without a library bound the screen could 503 forever, and with delete only reachable from that screen, nothing could clear it |
| P-11 | **"Editează în 3D" asks the server for a working copy [rev S6 (a)].** `POST /api/staff/presets/{id}/working-copy` (`preset.manage`) loads the stored row, mints a private design **server-side** with the stored document as is (so the preset's own room; no Step 1 screen and no adapter, `room/preset-offers.ts:10`), and records the binding `design_id → preset_id`. The route sets the design's write-token and visitor cookies as the mint does (`setWriteTokenCookie`, `setVisitorCookie`; `api/designs/route.ts:39-55`) and answers the design id; the card then goes to `/[locale]/d/{id}`. The client-written `presetId` decides nothing | Mint in the client from the document (the first plan) | On a shared machine with an administrator signed in, a customer's kitchen in X's exact room would otherwise show "Actualizează presetul" and overwrite X [rev S6] |
| P-12 | **The server decides "Actualizează presetul".** `presetToUpdate: {id, typedName?, position, contentRevision, thumbnailUrl} \| null`, answered by `GET /api/designs/{id}`. It is computed **only after** `holdsWriteToken` and `preset.manage` both hold, so no binding query runs otherwise [sec F10]. It is non-null only when **all** of these hold: the request holds the design's write token [rev N4]; the session holds `preset.manage`; a binding names a live (not deleted) preset; and the stored design's room equals the preset's | Decide from `design.presetId` | ADR 0112 d2; S6 |
| P-12a | **Room equality is checked twice.** In the domain, the migrated rooms are compared whole, `cornerDirection` included (`design.ts:127`). In SQL, the update's `WHERE` names `shape`, the three walls (`is not distinct from`) and `height_mm`, so a room mismatch updates zero rows [rev S5, S-10] | Compare the document's room JSON in SQL | A schema migration could add a room key and break a JSON comparison. The columns must keep agreeing with the document, or the adapter drops the preset (`adapt-preset.ts:121-131`) |
| P-12b | **Stale edit check:** the update's `WHERE` has `content_revision = $expected` and sets `content_revision = content_revision + 1`; a mismatch is `409 PRESET_CHANGED` [rev S5, S-1]. **A cleared name writes `NULL`** (the generated name), never keeps the old one [rev S-9] | Last write wins | Two administrators must not silently overwrite each other |
| P-13 | **One editor on every width** (owner, O-2, O-9). S5H, S5I, S5I2 and S5K become states of the standard editor's preset dialog. S5H's cabinet column is not built: a cabinet-list side panel "was built and rejected" (`DEVELOPMENT-SPEC.md:333`) | S5H as drawn | Owner-ruled |
| P-14 | The limits exemption is a capability checked on the server, with its own deadline, failing toward limiting (ADR 0187 d1–d3) | Role names; a header | ADR 0172 D7 |
| P-15 | **Update mode in the editor** (P-12 non-null): | Keep the links | O-10: "Step one shouldn't be part of the preset update". S-11: the update mode had no way back |
|  | - no price bar, no "Cere oferta", no Step 1 link (O-9; the `"shared"` variant hides the same links, `configure-screen.tsx:62-67`); |  |  |
|  | - a "‹ Presete" link (a full-page anchor) to `/{locale}/staff/presets` (`:245`); |  |  |
|  | - the badge "Editezi un preset" (`:244`); |  |  |
|  | - the dialog's saved state reads S5J's line "Presetul „{name}” a fost salvat. Bucătăriile noi îl folosesc de acum." (`:328`); |  |  |
|  | - the dialog names its target: `#n`, name and thumbnail [rev S6] |  |  |
| P-15a | **No first-paint flash [rev S-5].** The design page (`app/[locale]/d/[id]/page.tsx`) reads the session and the binding on the server (the session cookie reaches the page; the write token does not) and passes a `presetUpdateCandidate` flag. With it set, the editor renders update-mode chrome from the first paint; the button stays pending until `presetToUpdate` answers. Without it, nothing changes | Decide in the client after load | A preset's working copy must never show "Cere oferta", even for a frame |
| P-16 | **Per-account limits on the new staff preset routes (T-2)**, all failing closed, all provisional; a routine day never reaches them: | No limit | T-2: against a stolen session or a runaway script, like O-7 |
|  | - list, 300 / h, about one load every 12 s; |  |  |
|  | - image, 6,000 / h, which allows a full 200-preset grid 30 times an hour; |  |  |
|  | - visibility, 300 / h; |  |  |
|  | - move, 600 / h (a drag session); |  |  |
|  | - update, 120 / h; |  |  |
|  | - delete, 60 / h; |  |  |
|  | - working copy, 120 / h; |  |  |
|  | - preset from a customer's kitchen, 60 / h, beside the kept creation cap |  |  |
| P-17 | **The card's meta line** names the product shape only ("În L", "Drept", "În U"), followed by every wall the shape has, joined by " × " (a U shows three) [rev nit] | v4's `:238` sample ("Cu insulă", two walls for a U) | "Cu insulă" is not a product shape |
| P-18 | **The staff image route** copies the public route's headers except `Cache-Control` (`private, no-store`) and its closed type check (`image/route.ts:62-77`). `proxy.ts` gives `/api/staff/presets/{id}/image` the same closed image CSP [rev N5] | Ad hoc headers | N5 |
| P-19 | **Delete** (T-3; ADR 0186 d11; **O-11 ruled (b), hard delete**; re-planned 2026-11-16): | Soft delete (O-11 (a), ruled out by the owner). A delete by id alone (rejected: see the batch). Hide before delete (rejected: one more step, and the dialog already guards) | T-3, O-11; P-2's batch constraint |
|  | - the card's "Șterge" control. It is undrawn and sits after "Previzualizează". It is offered on any live preset, visible or hidden; |  |  |
|  | - a confirm dialog. Focus starts on "Anulează"; Tab goes ① Anulează → ② Șterge presetul (red: it deletes, S3E `:293`); Esc closes (S5I `:326`). It names `#n` and the name, and shows the thumbnail. It says the deletion is final and points to "Ascunde" as the reversible option. Nothing offers an undo (S5F's rule, `:324`); |  |  |
|  | - `POST /api/staff/presets/{id}/delete`, body `{expectedOrder}`: the full order the screen shows, at most 250, as a move sends; |  |  |
|  | - **one batch, sent once, three statements** (as the move): |  |  |
|  |   1. lock every live row `order by id`; |  |  |
|  |   2. compare the live order with `expectedOrder` in SQL. Only on a match: delete the one row by id, set the remaining listed rows' `sort_position` to null, and insert `preset-deleted {presetId, from}` (`from` is its `#n` in that order). The statement is gated on the live session and closed by the F2 count checks; |  |  |
|  |   3. write 1..n−1 to the remaining rows, gated on this transaction's own audit row (`moveSettleStatement`); |  |  |
|  | - outcomes, after the session: a preset that is not there is `404`; an order that changed is `409 {status: "order-changed"}`; otherwise deleted. **Why the order travels:** once the null pass has cleared the positions, SQL cannot rebuild the order, and a batch's statements share no value. It also makes `from` the `#n` the administrator confirmed; |  |  |
|  | - the live predicate stays `status in ('published','hidden')`. There is no `deleted_at` and no `0034`. `DELETE` on `presets` is a runbook-only owner grant (F10); |  |  |
|  | - a working copy bound to the preset then answers `presetToUpdate: null` and shows "Salvează ca preset". Its binding row stays, inert: the role has no `DELETE` on `preset_working_copies`; |  |  |
|  | - customer kitchens are copies and are untouched; their `presetId` is informational; |  |  |
|  | - no file or blob store is involved: the image is the row's `bytea`. The application offers no restore. Each nightly export taken before the delete keeps the row for its retention (14 days, production only) |  |  |
| P-20 | **A preset from a customer's kitchen (T-5, optional)** is made from the version the staff 3D page shows, through a domain projection: |  | No customer text may reach a preset that every Step 1 shows |
|  | - every instance identifier is re-keyed (identifiers are free strings up to `MAX_IDENTIFIER_LENGTH`, `design.ts:37`, so a customer could plant text in one); |  |  |
|  | - every **other free string is closed** [sec F5]: `emptyColumns[].depthFromBuildId` and `columnExtents[].depthFromBuildId` (`design.ts:96-105`, unknown values not refused) are kept only if the current catalogue holds the build id, else dropped; `settings.materialTierId` and `hardwareTierId` (shape-only, `design.ts:160-172`) are kept only if the active price book holds them, else reset to the defaults. `buildId` is already closed (`UNKNOWN_BUILD_ID`); |  |  |
|  | - `presetId` is null and timestamps are now; |  |  |
|  | - the design's `name` column, the account, the visitor, the token, the request and the notes are never read into it; |  |  |
|  | - the typed name starts empty; |  |  |
|  | - the image is captured from the scene only |  |  |

## 5. ADR conflicts and the decision-record sweep

[run: `grep` over `docs/decisions/`, the Lot 3, M8C and M8D plans and `docs/BACKLOG.md` for `preset`, `sort_position`,
`O-L3-5`, `preset.manage`, `hidden`, `delete`, `newest first`, `rate`, `limit`]

| Record | What it says | How it is settled |
| --- | --- | --- |
| ADR 0174 O-L3-5 | The app may `UPDATE` only `status` and `sort_position`; no delete | Recorded by ADR 0186. **Widened by the owner**: content columns (O-1), delete (T-3) |
| `0011` header; `preset-repository.ts:15, 77-81`; public route comments (`api/presets/route.ts:23-27`, image route `:24-26`) | "The owner hides by hand … no `UPDATE`" | Superseded by ADR 0186. Comments repointed: the repository in W1a, the two routes in W7c [rev S-7]. `0011`'s bytes are frozen |
| ADR 0112 d1, Am. A d1, d5 (Accepted) | `SELECT, INSERT` only; newest first | Superseded by ADR 0186 (owner) |
| ADR 0112 d2, d3, d4, d6 | The server decides the control; snapshot the stored design; refusals; one capture | **Kept** |
| ADR 0131 §4 | Copy-on-use | Basis of O-1 and T-3 |
| ADR 0104 d1 | Mockups are the chrome specification | S5H, S5J departed from by the owner's ruling (O-2, O-9). The delete control and dialog are undrawn additions (T-3), recorded as a dated note |
| ADR 0147, 0155, 0156, 0019 d5 (Accepted) | Customer limits for everyone | Amended by ADR 0187 (owner O-6, T-1): staff exempt |
| ADR 0167 *Outcomes after Amendment A* items 7, 8 (**Proposed**; owner figures) | Preset read limit; creation cap 100 a day | Item 7: staff exempt. Item 8: **kept for staff** (T-1) |
| ADR 0173 (**Proposed**; owner ruling 2026-10-21) | Staff per-account buckets; the list's hard limit | List and open kept (O-7), audit page kept (T-1), note, status and unhide removed (T-1) |
| ADR 0178 | Price-dashboard buckets; seen | Read, draft and seen removed; usage kept (T-1) |
| ADR 0172 D5, D7 (Accepted) | Sign-in limits; the capability list | D5 unchanged (O-8). D7 gains `rate-limit.exempt` by dated amendment |
| `DEVELOPMENT-SPEC.md:333` | A cabinet-list side panel was rejected | Supports P-13 |
| Milestones README, *Mobile gate* | Only the layout shell branches | Satisfied (P-13) |

## 6. Questions for the owner

**None is open.** O-11 was ruled (b), hard delete, on 2026-11-15 (Fourth ruling). The row below is kept as the record.

| # | Question | Options | Recommended | Blocks |
| --- | --- | --- | --- | --- |
| **O-11** | **When you delete a preset, should it be gone for good, or put aside so it can be brought back?** Either way it disappears from the presets screen at once and from Step 1 within a minute, and kitchens customers already started from it do not change. | **(a) Put aside:** the preset is marked deleted (and hidden) and kept in the database. Bringing it back is a short console step from the runbook (no button for it in this milestone). Its name still shows in the audit log. The database change is an added column, which applies like the others. **(b) Gone for good:** the row is removed. Only the nightly backup keeps it, for 14 days, and the audit log then shows only "Preset". You run one extra database permission step, the first that lets the application delete presets | **(a)**: a slip of the finger is recoverable, and the database login the application uses never gains the right to destroy presets | W6a (W6b–W6d are written for (a); under (b), W6a's statement and grant change, and the "live" predicate stays the status one) |

**Owner rulings, 2026-11-16 (Fifth ruling):**
- **Delete limits:** at most **10 deletes per hour and 30 per UTC day** per administrator (the hourly figure was 60).
  W6d carries both.
- **Reused copy:** the leaves this milestone reuses instead of drafting new ones are accepted.
- **R-11 (shared browser): accepted, option (a).** A working copy left on a shared browser may be claimed into a
  customer's account; no claim exclusion is added.
- **The preview walks every preset** in list order, hidden ones included (W4c), not a single slide.
- **Every coordinator ruling dated up to 2026-11-16 is confirmed** (W2d, W3, W4b, W4c, W5d–W5g, W6a, W7h), including
  `presetUpdate.changed` keeping "Reîncarcă pagina, apoi salvează din nou". The drafted copy is still approved at the
  close.

**Non-blocking follow-ups (the owner's call; no wave waits):**
- **O-7's figures.** The kitchens-list figures, 300 list pages and 600 kitchens per account per hour (`limit-policy.ts:199,
  206`), were called very generous by the owner. They may be lowered later; each is one constant.
- **New provisional figures.** These may be retuned like O-7's:
  - the library bound (200 live presets) and the staff list's ceiling (250), both P-10;
  - the T-2 figures (P-16).
- **New copy.** The delete dialog, the toast, the "library full" line, and the update-mode badge and back link enter as
  `Drafted`. They need the owner's approval at the milestone close (O-3's pattern).

## 7. Waves

Every wave follows `docs/WORKFLOW.md`: implement, then adversarial QA, which **gates** review, then review, verify,
commit, and the scribe.

Rules every brief carries:
- Ban `git stash`, `git checkout -- .`, `git reset --hard` and `git clean` by name.
- Each wave has at most 5 items. Its table lists **every file it touches**, production and shared. "+ tests" means the
  wave's own new test files.
- A wave over five production files says so and names its mini-review.
- Each wave names its tier (§7.10) and the reading for each agent, QA and every reviewer. The coordinator pastes these
  verbatim (WORKFLOW, *Scope discipline*).

**Shared-file groups.** Two waves in one slot never touch the same group (§7.12).

| Group | Files |
| --- | --- |
| **COPY** | `apps/web/src/i18n/content.ts`, `apps/web/src/messages/ro.json`, `ru.json`, `ro.d.json.ts`, `apps/web/tests/support/approved-romanian-messages.ts` |
| **PRIV** | `packages/persistence/tests/application-role-privileges.test.ts`, `docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md` |
| **LP** | `apps/web/src/lib/server/rate-limit/limit-policy.ts`, `apps/web/tests/lib/server/rate-limit/limit-policy.test.ts` |
| **SPS** | `packages/persistence/src/staff-preset-store.ts`, `staff-preset-statements.ts`, `neon-staff-preset-store.ts`, `fake-staff-preset-store.ts` |
| **PUB** | `packages/persistence/src/preset-statements.ts`, `fake-preset-repository.ts`, `preset-repository.ts`, `preset-row-source.ts`, `apps/web/src/lib/server/backup-presets.ts` |
| **CARD** | `apps/web/src/staff/staff-preset-card.tsx` |
| **SP** | `apps/web/src/lib/server/staff/staff-presets.ts` |
| **SAVE** | `apps/web/src/app/configurator/configure/save-as-preset.tsx`, `use-save-as-preset.ts`, `apps/web/src/lib/server/preset/preset-save-responses.ts` |
| **NAVT** (tests that assert the staff navigation) | `apps/web/tests/lib/server/staff/staff-page.test.ts`, `qa-l3-u1-staff-page.adversarial.test.ts`, `apps/web/tests/app/qa-m10-u1-catalog-gate.adversarial.test.ts`, `apps/web/tests/price-dashboard/staff-navigation-groups.dom.test.ts`, `hardware-list.dom.test.ts`, `kitchen-defaults-nav.dom.test.ts`, `material-list.dom.test.ts`, `apps/web/tests/staff/staff-paths.test.ts` [run: grep for `StaffAreaPage`, `BUILT_STAFF_PAGES`, `staffNavigationOf`] |
| **CAPT** (tests that assert capability sets) | `apps/web/tests/lib/server/account/require-capability.test.ts`, `apps/web/tests/account/session/describe-session-staff-area.test.ts`, `account-control-staff-area.dom.test.ts`, `apps/web/tests/account/qa-w1-account-header-control.adversarial.dom.test.ts`, `apps/web/tests/contact/profile-prefill.dom.test.ts`, `apps/web/tests/lib/server/preset/preset-authoring-policy.test.ts`, `qa-l3-u1-staff-page.adversarial.test.ts` [run: grep for `ROLES.*`, `"account.manage.own"`] |

Edit a CAPT or NAVT test only where it asserts an exact set; a test that merely names a member is left alone.

### 7.1 W0 — Records (Coordinator-only for the copies; security re-check for the ADRs)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | Re-run `cmp` of both mockup copies against `design-source/v4/`; commit them | `docs/design/mockups/Presete administrare.dc.html`, `ContBlocks2.dc.html` | §1 |
| 2 | Dated notes: the copy; ContBlocks2 replaced; S5H and S5J departed from (owner); the delete control and dialog are undrawn (T-3) | `docs/design/README.md` | §1; ADR 0186 d9, d11 |
| 3 | **Done 2026-11-15 (coordinator).** Re-render of Lot 2 and Lot 3 with the old and the new ContBlocks2, and `cmp` exit 0 of both copies. Result recorded in `docs/design/README.md` (the v4 dated note): Lot 2 is identical; Lot 3 shows an empty `prev` badge (a known mockup defect) and the new card link | `docs/design/README.md` (coordinator's paragraph, not edited here) | — |
| 4 | **Done 2026-11-15.** Security re-check: the acceptance holds; F1–F10 applied (§12) | ADRs 0186, 0187 | — |
| 5 | **Done 2026-11-15 (coordinator).** `origin/main`, every remote branch and the primary checkout's `fix/owner-feedback-2026-11-14` (`b77142ee`, M12 committed with ADRs 0182–0185) hold no M13+, no ADR 0186+ and no migration 0031+ | — | — |

**Acceptance:**
- Items 3–5 are done.
- Items 1 and 2 are commit work: the copies and the design README notes are in the tree, and are committed with this
  plan.
- W1a and W7a may be dispatched now. Every later wave follows §7.12.

**Reading (`configurator-review-security`):** §4, §12; ADRs 0186 and 0187; the coordinator's findings file.

### 7.2 Storage of order

#### W1a — The order column, Step 1's order, the backup (Full + security; 6 production files, mini-review named: one is a comment)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | `0031`, exactly as §3 states: a bare added column, a guarded DO check, a partial unique index (the shapes the unattended screen accepts, `migration-safety.ts:47-50, 431-457, 505-509`; `migration-safety.test.ts:30-38` and `deploy.yml:110` must stay green). The grant and its runbook section; fix the runbook's `:960` | `packages/persistence/src/migrations/0031_add_preset_sort_position.sql` (new); PRIV | §3; ADR 0186 d1–d2; `0011`; runbook `0011` section |
| 2 | One exported order fragment `PRESET_ORDER_SQL`, used by the Step 1 listing | PUB `preset-statements.ts` | P-2; ADR 0186 d3 |
| 3 | The fake repository orders the same way | PUB `fake-preset-repository.ts` | — |
| 4 | Backup and restore carry `sort_position` | PUB `preset-row-source.ts`, `backup-presets.ts` | G-7 |
| 5 | Repoint the insert-only comment [rev S-7]; privilege arms per §3 [rev S4] | PUB `preset-repository.ts`; PRIV | G-2, G-8 |

+ tests.

**Acceptance:**
- **A1-1.** As `app_designs`:
  - may update: `status`, `sort_position`;
  - may not update: `id`, `created_at`, `shape`, `wall_a_mm`, `wall_b_mm`, `wall_c_mm`, `height_mm`;
  - may not `delete`, `truncate`, or insert `status` or `sort_position`.

  Each arm is red before the grant and is never skipped.
- **A1-2 (property, fake and live).** For 0–30 random presets and any room, the listing equals `PRESET_ORDER_SQL`'s
  order, then the published rows within the window, then the first 8.
- **A1-3.** A renumber (two passes) succeeds; a duplicate position fails; a position of 0 fails.
- **A1-6.** `unattendedMigrationRefusals` reports nothing for `0031`.
- **A1-4.** A pre-`0031` backup restores with a null position.
- **A1-5 (must not).** The public listing's keys are unchanged.

**QA reading:** this section; ADR 0186 d1–d3; `preset-statements.ts:56-107`; `fake-preset-repository.ts`; the privilege
test `:1144-1178`; `engineering-conventions.md` *Coverage an adversarial pass owes*.
**Reviewer reading (logic, clean-code):** the diff; ADR 0186 d1–d3; ADR 0112 Am. A d5.
**Reviewer reading (`configurator-review-security`):** the diff; ADR 0186 d2; `0011`; the runbook section; ADR 0008;
ADR 0169.

**Note, 2026-11-15 (W1a built):**
- A1-1 is skipped only while the column is absent (by analogy with F8), and is **owner-pending and never executed**
  until runbook steps 5–7 are quoted for preview and for production.
- A1-2's live property spans 8–30 presets in one room, deliberately: with fewer, or over several rooms, removing the
  `order by` stayed green. The fake property covers 0–30 and every room.
- `0031` is frozen (it is applied to the test database, and its checksum covers its comments). A tighter upper bound on
  `sort_position`, and a header that states the renumber's offset, therefore move to W1b's renumber: both passes scoped
  to the move's id list, the offset taken from `coalesce(max(sort_position), 0)` and not a fixed 1000. The runbook's
  `0031` section records this.
- `PRESET_ORDER_SQL` cannot be interpolated into a tagged template (it would bind as a value), so each statement writes
  the order literally and a test pins the text against the constant. W1b's staff list does the same.

#### W1b — The staff preset store, part 1 (Full + security; 6 production files, mini-review named: SPS is four files of one store)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | `PRESET_AUDIT_ACTIONS`: hidden, shown, moved, edited, deleted, made-from-kitchen, each with its detail shape. Kept **out of** `STAFF_AUDIT_ACTIONS` until W2c [rev B-1] | `packages/configurator-domain/src/staff/preset-audit-action.ts` (new) | ADR 0186 d5; ADR 0172 D10 |
| 2 | One live predicate constant `PRESET_IS_LIVE_SQL` (`status in ('published','hidden')`; it stays under hard delete, O-11 (b)). Every store statement uses it | SPS `staff-preset-statements.ts` (new) | ADR 0186 d11 |
| 3 | Port, Neon and fake: `listLive`, `setVisibility` (no-op in SQL, P-3), `moveTo` (in-SQL check, P-2), `loadImage` | SPS `staff-preset-store.ts`, `neon-staff-preset-store.ts`, `fake-staff-preset-store.ts` (new) | P-2, P-3; `neon-staff-kitchen-actions-store.ts:101, 218-229` |
| 4 | Exports | `packages/persistence/src/index.ts` | — |
| 5 | The store's statements as positive privilege arms | PRIV | G-8 |

+ tests, including a live concurrent-moves test.

**Acceptance:**
- **A1b-1 (property).** A valid move gives a permutation, positions 1..n, and the rest in their relative order.
- **A1b-2.** A stale order changes nothing, the audit table included.
- **A1b-3 (live).** Of two concurrent moves from the same order, exactly one succeeds.
- **A1b-4.** A changing visibility writes one audit row; a no-op writes none; a forced audit failure rolls the change
  back. **A session revoked between admission and the batch changes nothing and writes no row** [sec F2]. A batch is
  never retried.
- **A1b-5 (must not).** Only `status` and `sort_position` are written. Every statement names `PRESET_IS_LIVE_SQL`
  (asserted over the statement module). Sabotage (R6): give `listLive` the published-only predicate; the suite goes red.

**QA reading:** this section; ADR 0186 d4–d6, d11; the batch pattern above.
**Reviewer reading (logic, clean-code):** the diff; ADR 0186 d5–d6.
**Reviewer reading (`configurator-review-security`):** the diff; ADR 0173 P-L3-3, F1, F2, F5; ADR 0146 B3.

**Note, 2026-11-15 (W1b review fix):**
- **The renumber is null-first**, which supersedes the W1a note's offset from `coalesce(max(sort_position), 0)`. The first
  pass sets the listed rows' `sort_position` to null (the partial unique index ignores null; the `0031` check admits it)
  and the second writes 1..n. Why: an offset below n collides row by row on an index that cannot be deferred. With A at
  1 and B and C unplaced, moving C to 1 shifts to 2, 3, 4 and then writes C=1, A=2 while the row that took 2 has not
  been rewritten yet. `greatest(max, n)` fixed that and then overflowed `integer` when a stray position sat near its
  largest value, which failed every move. Null has no sum to overflow, so a stray position anywhere is healed by the
  next move. The sanctioned contract change: the tests that read a stray near the maximum as "fails closed" now read "a
  stray position is healed by the next move".
- **The second pass gates on this transaction's own audit row** (`id = eventId and xmin = pg_current_xact_id()::xid`), so
  a row another transaction wrote under the same id cannot carry a first pass's verdict.
- **Carry-forwards.** W2a and W2b route handlers gate on `preset.manage`, and their per-account limiters are **not**
  covered by `rate-limit.exempt` (ADR 0187 d5). W2c merges the fake store's audit rows into the fake audit store, and
  ships with W2b. W6a: the fake gains a real live filter; delete starts with the lock in `id` order and runs the same two
  passes; a deleted row keeps a null position, and a restore must not bring one back (the index covers every row, so a
  deleted row that held a position at most n would make the second pass raise 23505).

### 7.3 Staff routes and the audit page

#### W2a — Read routes (Full + security; 6 production files, mini-review named: `proxy.ts` is one path rule)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | The gate (`preset.manage`, staff admission), the responses and the wire shape | SP (new); `apps/web/src/lib/server/staff/staff-preset-store-instance.ts` (new) | P-5; `staff-admission.ts`; `staff-responses.ts` |
| 2 | `GET /api/staff/presets` | `apps/web/src/app/api/staff/presets/route.ts` (new) | P-10, P-16 |
| 3 | `GET /api/staff/presets/{id}/image` | `apps/web/src/app/api/staff/presets/[id]/image/route.ts` (new) | P-18; `api/presets/[id]/image/route.ts:24-85` |
| 4 | The list and image buckets | LP | P-16; ADR 0187 d5 |
| 5 | The closed image CSP for the staff image path | `apps/web/src/proxy.ts` | P-18; `proxy.ts:380-400` |

+ tests.

**Acceptance:**
- **A2a-1.** Each of the three handlers (list, image, `HEAD`) refuses an operator, a client, an unconfirmed address
  and a visitor.
- **A2a-2.** The list uses `PRESET_ORDER_SQL` (asserted) and contiguous positions.
- **A2a-3.** The staff image serves a hidden preset; the public route still answers 404.
- **A2a-4.** The staff image carries the closed CSP and `private, no-store`.
- **A2a-5.** Over 250 rows the list answers 503.
- **A2a-6.** The 301st list request in an hour answers 429.
- **A2a-7.** The list statement selects neither `design_document` nor `thumbnail` (asserted on the statement) [sec F7].
  The preview needs only `imageUrl` (`room/preset-carousel-dialog.tsx:52-57`).

**QA reading:** this section; P-5, P-10, P-16, P-18; the files in the Reading column.
**Reviewer reading (logic, clean-code):** the diff; ADR 0186 d4.
**Reviewer reading (`configurator-review-security`):** the diff; ADR 0186 d4; ADR 0187 d5; ADR 0173 P-L3-2, CG-L3-10.

#### W2b — Write routes (Full + security)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | `POST /api/staff/presets/{id}/visibility` | `apps/web/src/app/api/staff/presets/[id]/visibility/route.ts` (new) | P-3; `readGuardedBody` |
| 2 | `POST /api/staff/presets/{id}/position` | `apps/web/src/app/api/staff/presets/[id]/position/route.ts` (new) | P-2 |
| 3 | The handlers' shared answers | SP | — |
| 4 | The visibility and move buckets | LP | P-16 |

+ tests.

**Acceptance:**
- **A2b-1.** A cross-site request, a non-JSON body or an oversized body is refused before the store is asked.
- **A2b-2.** An `expectedOrder` longer than 250 is a 400.
- **A2b-3.** The 301st visibility write and the 601st move in an hour answer 429, and change nothing.

**QA reading:** this section; P-2, P-3, P-16.
**Reviewer reading (logic, clean-code):** the diff; ADR 0186 d6.
**Reviewer reading (`configurator-review-security`):** the diff; ADR 0187 d5; ADR 0173 L3-S7 residual I1.

#### W2c — Audit: the closed list and the store (Full + security)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | `STAFF_AUDIT_ACTIONS` gains `PRESET_AUDIT_ACTIONS`; names at `:143` | `packages/configurator-domain/src/staff/staff-audit-action.ts` | G-6 |
| 2 | The store resolves `{presetId}` to a name with a left join on `presets` | `packages/persistence/src/staff-audit-store.ts`, `neon-staff-audit-store.ts` (`:118-138`), `fake-staff-audit-store.ts` | ADR 0186 d5 |
| 3 | The persistence QA record | `packages/persistence/tests/qa-l3-s1-staff-tables.adversarial.test.ts` (`:698`) | — |

+ tests.

**Acceptance:**
- **A2c-1.** The six actions are recognised; a missing preset gives a null name.
- **A2c-2.** An unknown detail key reads as unrecognised.

**QA reading:** this section; `staff-audit-action.ts`; `neon-staff-audit-store.ts:100-140`.
**Reviewer reading (logic, clean-code):** the diff; ADR 0186 d5.
**Reviewer reading (`configurator-review-security`):** the diff; ADR 0173 F5.

#### W2d — Audit: the page (Light + visual)

*Note, 2026-11-15 (W2c reviews).* W2d also owns what W2c left as interim: `apps/web/src/lib/server/staff/staff-responses.ts`
(replace the preset arm that sends `{kind:"unrecognised", action}`, and have `auditEventWireOf` carry the preset ref),
`apps/web/src/staff/staff-kitchens-wire-contract.ts` (a recognised preset arm and its wire type; drop `PresetAuditAction`
from the `Exclude`), the export of `StaffAuditPresetRef` from `packages/persistence/src/index.ts`, a client reader that
validates `nameFacts` key by key, and the "Preset" fallback copy reusing Step 1's generated-name renderer. The wire sends
`{name, nameFacts}` or a gone marker, **not the preset id** (no link needs it; O-11 names a removed preset only "Preset").
The name renders only as a React text node. Still owed (moved from W2c): merging the fake staff preset store's audit rows
into the fake audit store. **Release order:** the audit page selects `presets.finish` from W2c on, so `0032` must be applied
before W2c's code is deployed, or every audit page read fails.

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | Read the preset rows | `apps/web/src/staff/staff-audit-wire-reading.ts` | W2c |
| 2 | The labels and the filter entries. The label "a făcut un preset din bucătărie" is listed now; its rows appear only once W8 is built | `apps/web/src/staff/staff-audit-rows.tsx` (`:141-144`), `staff-audit-filters.tsx` (`:103`); COPY | frames `:257`, `:341`, `:345` |

+ tests.

**Acceptance:**
- **A2d-1.** Each row shows its label and the name, or "Preset".
- **A2d-2.** The filter lists the six actions.

**QA, reviewer reading (one combined reviewer):** this section; frames `:257`, `:341`, `:345`; ADR 0186 d5.
**Visual reading (`configurator-verify-visual`):** S8B with preset rows; `browser-and-visual-qa.md`.

*W2d rulings, 2026-11-16 (coordinator, provisional; QA red once, light review: no blocker):*
- The wire carries `{kind:"named", name}`, `{kind:"generated", nameFacts}` or `{kind:"gone"}` inside the entry, never
  the preset id or its positions; `PresetAuditAction` stays in the `Exclude` arm. Live rows show the name with "Preset"
  as its sub-line (frame `:257`); a gone row shows "Preset" alone. Positions (`from`/`to`) are not shown.
- One domain rule (`presetWallCountOf`, `arePresetWallsOfShape`) judges a preset's walls on the write side, in the audit
  store and on the page; a stored row that fails it reads as gone.
- Drafted copy owed at the close: `actionPresetDeleted`, `actionPresetMadeFromKitchen`, ru `presetUnnamed`.

### 7.4 The grid

#### W3 — Page, gate, navigation, data hook (Light + visual; 6 production files, mini-review named)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | `presets` joins the staff pages and its path | `apps/web/src/staff/staff-paths.ts` | G-5 |
| 2 | `CAPABILITY_OF_PAGE`, `BUILT_STAFF_PAGES`, `NAVIGATION_ORDER` | `apps/web/src/lib/server/staff/staff-page.ts` | P-1 |
| 3 | `GROUP_OF_PAGE`, the label | `apps/web/src/staff/staff-navigation-groups.ts`; COPY | `:199`, `:390` |
| 4 | The page and its states: S5A, S5C, 503, 401, 403 | `apps/web/src/app/[locale]/staff/presets/page.tsx` (new), `apps/web/src/staff/staff-presets-screen.tsx` (new) | P-7 |
| 5 | The data hook (moved here, [rev S-6]); the navigation tests | `apps/web/src/staff/use-staff-presets.ts` (new); NAVT | — |

+ tests.

**Acceptance:**
- **A3-1.** The operator's menu is unchanged. The administrator's Catalog group lists Dulapuri, Feronerie, Materiale,
  Accesorii, Setări implicite, Presete.
- **A3-2.** An operator gets S1D.
- **A3-3.** The empty state is S5C with no subtitle.

**QA reading:** this section; `staff-page.ts`; `staff-navigation-groups.ts`; the NAVT files; S1 frames `:268-272`.
**Reviewer reading (one combined reviewer):** the diff; P-1, P-7.
**Visual reading (`configurator-verify-visual`):** S1B, S5A, S5C at 1920 / 1440 and 390, ro and ru.

*Coordinator rulings, 2026-11-16 (W3 QA and review; provisional, owner to confirm).* The staff presets hook makes the
whole list "failed" when the walls do not fit the shape, when positions are not exactly 1..n in order, or when an id
repeats — each can only come from a bug or a tampered answer (positions are `index + 1`, ids the primary key, walls a
table check), the server already refuses a whole list on a bad row, and W4b's `expectedOrder` is built from these ids.
A bad finish or typed name degrades on its own row. **Carry-forwards:** W4a moves the screen's name hook next to the
card, replaces the interim list and its CSS classes, and deletes the "cards not drawn yet" comment; W4b needs the hook to
replace the list in place after a hide or move and to reload after a 409 without the S5A skeleton (not `retry`); a
shared `StaffUnavailableScreen({locale, title})` replaces the three copies (kitchens, audit, presets) in W4a or a named
cleanup; a domain `wallsFitPresetShape` replaces the client and persistence copies when a third caller appears.
*W4a review, 2026-11-16 (coordinator):* W4a did not do the shared `StaffUnavailableScreen`; it is the named cleanup
**W9-c1**, run at the close before the test audit (files: `staff-presets-screen.tsx`, `staff-audit-page.tsx`,
`staff-kitchens-states.tsx`, one new shared component and its test). W4a's move buttons carry draft `aria-label`s
("Mută mai sus/jos presetul {name}"), owed owner approval at the close with the other drafted copy.
*Live test run, 2026-11-16 (coordinator):* the first live persistence run on the migrated test database had 6 reds,
both test-fidelity (merged `ceba0415`). It found that `FakeStaffPresetStore` returns the held document without
`migrateDesign`, so an unoffered stored finish reads back unchanged on the fake and as the material's default on Neon
(ADR 0099 d6). Named cleanup **W9-c2**, run at the close with W9-c1: the fake returns
`migrateDesign(CURRENT_SCHEMA_VERSION, held.design)` (as `fake-sent-kitchen-view-repository.ts:72`), and a contract
case pins "an unoffered stored finish reads back as the default" on both. Also named, not a defect: `replaceContent`
stores the `finish` column from the unmigrated document, so for a document carrying an unoffered finish the column and
the loaded document disagree; this build's own commands never produce one.

#### W4a — Cards, read-only (Light + visual)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | The card: every element of §2.1, with the meta line of P-17 | CARD (new); COPY | §2.1; `CB2:175-187` |
| 2 | The grid: 4 columns on desktop, 1 on a phone | `apps/web/src/staff/staff-presets-grid.tsx` (new), `staff-presets.module.css` (new) | `:240`, `:386` |

+ tests.

**Acceptance:**
- **A4a-1.** Names follow §2.1.
- **A4a-2.** Controls at the edges are `aria-disabled`.
- **A4a-3.** The badge is text.
- **A4a-4.** A U shows three walls.
- **A4a-5.** No ellipsis, in ro or ru.

**QA reading:** this section; §2.1; P-17; `apps/web/src/staff/staff-kitchens-list.tsx` (pattern).
**Reviewer reading (one combined reviewer):** the diff; §2.1.
**Visual reading (`configurator-verify-visual`):** S5B, S5B2.

#### W4b — Hide, show, the buttons (Full + visual)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | Hide and show, the toast | CARD; `apps/web/src/staff/use-staff-presets.ts`; COPY | `:324`, `:409` |
| 2 | Move up and down; the live region | `apps/web/src/staff/use-staff-preset-order.ts` (new) | `:321-322`; P-2 |
| 3 | Errors: 503, 429 and no answer revert the order (P-7); a 409 reloads | same | `:323` |

+ tests.

**Acceptance:**
- **A4b-1.** After any failed move, the order on screen is the order before.
- **A4b-2.** Writes go one at a time.
- **A4b-3.** Focus follows the moved card.
- **A4b-4.** Each state is announced once.
- **A4b-5.** No undo is offered.

**QA reading:** this section; P-2, P-3, P-7; `use-one-write-at-a-time.ts`.
**Reviewer reading (logic, clean-code):** the diff; P-2, P-7.
**Visual reading (`configurator-verify-visual`):** S5D, S5D2, S5E, S5F.

*W4b QA rulings, 2026-11-16 (coordinator, provisional):*
- The "Se mută…" row is a `role=status` region without `aria-busy`, which could hold back its only announcement.
- A 401 on the reload that follows a 409 shows the sign-in sheet alone, as a 401 on the write does.
- A 409 whose reload returns an empty library still announces the conflict line. The outcome region stays mounted.
- A 429 with an unreadable `Retry-After` holds nothing (`waitFrom` reads it as unreadable).
- The toast stays 6 s (`TOAST_VISIBLE_MS`), a figure of the implementer's own; the mockup draws a static toast.
- A 429 holds every write on the screen for the whole stated wait.
- The drafted copy owed at the close: `shownToast`, `visibilityFailedTitle`, `visibilityFailedBody`, and all ru leaves.
- Carried to W7h: `afterChange` and `isWaitingOut` in `use-one-write-at-a-time.ts` have no callers once W7g lands
  (W7g light review, grep at 167b5504: W4b never used them; the only callers were the three hooks W7g edits). W7h
  deletes them and the stale header comment at `use-one-write-at-a-time.ts:14-15`, whose 429 arm now serves the preset
  writes.

*W4b review rulings, 2026-11-16 (coordinator, provisional):*
- A hide or show answered 404 (the preset is gone) reloads the list in place and says
  `staffPresets.visibilityGone` (draft ro "Presetul nu mai există. Am reîncărcat lista." and a ru draft). A failed
  reload shows the failed line; a 401 on it shows the sheet alone. One QA row that expected the "try again" line was
  re-pinned under this ruling.
- A 401 on the reload after a 403 clears the line, as after a 409. The write turn is released even if the chain rejects.
- `readJsonOrNothing` is shared from `send-account-request.ts`; the copies in `price-dashboard/dashboard-fetch.ts` and
  `contact/send-contact-request.ts` are left. `ORDER_CHANGED_STATUS` and `PRESET_NOT_FOUND_STATUS` are shared wire words.
- Left open (nits): after signing in again following a 409, the conflict line is not announced; a hide that races a
  delete and reads `unchanged` still shows the toast. W6's delete UI wave takes the second.
- The QA harness `qa-m13-w4b-harness.adversarial.ts` stays apart from `tests/support` by design (QA independence).

#### W4c — Drag and preview (Light + visual)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | The drag handle, through W4b's one write | `apps/web/src/staff/use-preset-drag.ts` (new); CARD; `staff-presets-grid.tsx` | P-8; `CB2:180` |
| 2 | A close-only preview | `apps/web/src/room/preset-carousel-dialog.tsx` | P-9; `:330` |

+ tests.

**Acceptance:**
- **A4c-1.** A drag and the equivalent button presses store the same order.
- **A4c-2.** The M8D carousel tests stay green unchanged.

**QA reading:** this section; P-8, P-9; the carousel and its tests.
**Reviewer reading (one combined reviewer):** the diff; ADR 0104 Amendment G.
**Visual reading (`configurator-verify-visual`):** S5G; `Presete.dc.html` 1G and D1G.

*W4c rulings, 2026-11-16 (coordinator, provisional; QA red once, light review: no blocker):*
- A drop goes through W4b's one move write; a drop on its own place, in a gap, outside the list, or by
  `pointercancel` / `lostpointercapture` sends nothing. Pointer and touch only; the handle is `tabIndex={-1}` (the W4a
  "no tabindex" QA check was narrowed to admit it). No edge auto-scroll.
- The preview is close-only and walks every preset in list order, hidden ones included (owner to confirm against a
  single-slide preview). It follows the slide on screen by id and closes when that preset is gone; focus returns to the
  opener, or to the list's first control, or to the heading.
- Owed at the close: touch drag and the drop-target outline in a real browser (visual check); drafted copy
  `previewTitle`, `previewClose`.

### 7.5 Editing a preset

#### W5a — Content revision and the update statement (Full + security)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | `0032`: `content_revision` (add column) and the content grant; its runbook section | `packages/persistence/src/migrations/0032_add_preset_content_revision.sql` (new); PRIV | §3; ADR 0186 d2 |
| 2 | `replaceContent`: the room columns and the revision in the `WHERE`; a null name stays null; `preset-edited` in the batch | SPS | P-12a, P-12b |

+ tests.

**Acceptance:**
- **A5a-1.** The privilege test's exact UPDATE set after `0032` holds; no room column, `id` or `created_at` can be
  updated; `INSERT (content_revision)` is refused. The `0032` arms run only once the column exists [sec F8].
- **A5a-2.** A room or revision mismatch updates zero rows.
- **A5a-3.** A null name is stored as null.
- **A5a-4 (property).** The revision moves only through `replaceContent`, by 1 each time.

**QA reading:** this section; ADR 0186 d2, d7; the W1b store.
**Reviewer reading (logic, clean-code):** the diff; P-12a, P-12b.
**Reviewer reading (`configurator-review-security`):** the diff; ADR 0186 d2, d7; the runbook section; ADR 0008.

#### W5b — The revision travels (Full; 6 production files, mini-review named)

**Release order:** the public listing, the save, the staff list and the nightly export name `content_revision`/`finish`,
so `0032` and both of its grants are applied on a database before this code is deployed there (STATUS push hold).

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | The listing reads `content_revision`; the image URL gains `?v=` | PUB `preset-statements.ts`, `preset-repository.ts`, `fake-preset-repository.ts`; `apps/web/src/lib/server/preset/preset-summary.ts` | `preset-summary.ts:38-48` |
| 2 | Backup and restore carry it | PUB `preset-row-source.ts`, `backup-presets.ts` | G-7 |
| 3 | **`finish` (F5-1, W5a review S-2):** the create statement (`record()` / `recordPresetStatement`) writes `finish`, derived as `planReplacement` derives it through one shared helper; the staff list (`listLive`) selects it and each row is `FinishSchema`-parsed, degrading to "no finish"; the staff wire carries it; backup and restore carry it | PUB `preset-statements.ts`; SPS `staff-preset-statements.ts`, `neon-staff-preset-store.ts`; `apps/web/src/staff/staff-preset-wire.ts`, `staff-preset-wire-of.ts` | F5-1 |

+ tests. **Why `?v=`:** a listing and its image must describe the same content within one 60 s cache.

**Acceptance:**
- **A5b-1.** After an update, `imageUrl` changes and serves the new bytes.
- **A5b-2.** An older backup restores revision 1.

**QA reading:** this section; ADR 0186 d7.
**Reviewer reading (one combined reviewer, plus the named logic mini-review):** the diff; ADR 0112 Am. A d5.

#### W5c — The working-copy binding (Full + security)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | `0033`: `preset_working_copies` (create table) and its grant; the runbook section | `packages/persistence/src/migrations/0033_create_preset_working_copies.sql` (new); PRIV | §3 |
| 2 | `bindWorkingCopy`, `bindingOf` | SPS | P-11 |

+ tests.

**Acceptance:**
- **A5c-1.** `SELECT` and the named `INSERT` columns only.
- **A5c-2.** One preset per design.

**QA reading:** this section; P-11.
**Reviewer reading (logic, clean-code):** the diff.
**Reviewer reading (`configurator-review-security`):** the diff; ADR 0186 d2, d7; ADR 0015 precedent (no foreign key).

#### W5d — The working-copy route (Full + security)

*Note, 2026-11-15 (W5c reviews).* The route checks `preset.manage` on a confirmed address before minting; it binds
**only** the design id its own mint returned in the same request (never one from the body, query or path; a test asserts
the bound id equals the minted id). Answers by store outcome after the mint: `bound` → success (set the write-token and
visitor cookies only now); `already-bound` (an id collision) → 503; `preset-not-found` (a hard delete between the load and
the bind) → 404, leaving an orphaned unbound design; `not-recorded` → 401, orphaned design; `unavailable`/`database` →
503. Any result other than `bound` does not navigate (F9). Orphaned designs are residual R-10; cleaning them or old
bindings needs an owner console job or a runbook-only `DELETE` grant. W5e/W5f call `bindingOf` only after
`holdsWriteToken && preset.manage` (it asks no session), and treat a missing second read as null.
W6 (hard delete) re-plan: a restore after a hard delete revives update mode on earlier working copies; a bind racing a
delete can leave a dead binding (harmless; `bindingOf` answers none).

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | `POST /api/staff/presets/{id}/working-copy`: `isCrossSiteRequest` first, as the mint does (`api/designs/route.ts:42`) [sec F9] | `apps/web/src/app/api/staff/presets/[id]/working-copy/route.ts` (new) | P-11 |
| 2 | Load the row, mint server-side through `resolveVisitorForMint` and the repository's mint, save the document as is, bind. If the bind fails after the mint, answer 503; the card does not navigate [sec F9] | `apps/web/src/lib/server/staff/staff-preset-working-copy.ts` (new); `apps/web/src/lib/server/visitor.ts` (amend the comment at `:75-76` to name this second minting caller) | `api/designs/route.ts:39-55`; `write-token.ts:30-60`; `visitor.ts:58-80` |
| 3 | Shared answers | SP | — |
| 4 | The working-copy bucket | LP | P-16 |

+ tests.

**Acceptance:**
- **A5d-1.** The new design's document is the preset's, its room is the preset's columns, and `account_id` is null.
- **A5d-2.** No Step 1 module is imported (an import check).
- **A5d-3.** A missing or deleted preset answers 404 and mints nothing.
- **A5d-4.** A bind failure after the mint answers 503 and leaves an unbound design (residual R-10); the card stays
  put.
- **A5d-7.** A cross-site request is refused before anything is read.
- **A5d-5.** The 121st request in an hour answers 429.
- **A5d-6.** The route asks no customer mint limit.

**QA reading:** this section; P-11; the files in the Reading column.
**Reviewer reading (logic, clean-code):** the diff; ADR 0186 d7.
**Reviewer reading (`configurator-review-security`):** the diff; ADR 0186 d7; ADR 0114 G4, H1, H2; ADR 0187 d5.

*W5d rulings, 2026-11-16 (coordinator, provisional):*
- W5d is based on W5e and loads the row through `StaffPresetStore.loadLiveContent` (published or hidden).
- Success answers 200 `{id}`; the answers live in `staff-preset-working-copy.ts`; the wire type is in
  `staff-preset-wire.ts`. LP for this wave also covers `judge-account-request.ts`, `account-log.ts` and their tests.
- **The visitor cookie is set after every committed mint, whatever the bind outcome.** On the rotate path the mint moves
  the browser's existing designs to the new visitor hash; withholding the cookie on a failed bind would lock that
  browser out of them. The write-token cookie and `{id}` stay `bound`-only, so the card still does not navigate. A
  failed mint sets no cookie. This amends the W5d note's "set the write-token and visitor cookies only now".

*W5d review rulings, 2026-11-16 (coordinator, provisional; logic, security, clean-code: no blocker):*
- A5d-4 reads: a bind failure after the mint does not navigate and leaves an unbound design; `preset-not-found` answers
  404, `not-recorded` 401, everything else (including `invalid-request`) 503. `answerOfBinding` and the W5e `PUT`'s
  replacement answer are exhaustive switches.
- The working-copy bucket bounds this route's design growth (120/h per administrator, about 15 MiB/h). ADR 0187's F6
  residual stays open: the exempt `POST /api/designs` still mints without limit.
- Residuals, named not mitigated: a mint that commits but loses its reply answers 503 with no visitor cookie and can
  lock the browser out after a rotation (shared with `POST /api/designs`); starting a working copy writes no audit row,
  so an orphaned design (R-10) is unattributable; the pre-cap refusal loops (forged session, client or operator, a
  malformed id after admission) are named in ADR 0187.
- **For the owner (R-11 below):** a working copy left on a shared browser can be claimed into a client's account.

#### W5e — The server decides and performs the update (Full + security; 6 production files, mini-review named)

*Note, 2026-11-15 (W5a reviews).* (1) The route needs a staff read on the live predicate returning the migrated
`design_document` and `content_revision` from one SELECT (the public repository sees published rows only); it compares
the whole room, `cornerDirection` included, then calls `replaceContent` with that revision. (2) Answer mapping: the
pre-batch gates (no binding, stale revision, room differs) answer `designNotFoundResponse` byte for byte (ADR 0186 d7);
the store's `revision-changed` / `room-differs`, reachable only through a race, answer `409 {code: "PRESET_CHANGED"}`
/ `{code: "PRESET_ROOM_DIFFERS"}` in the preset family's convention. (3) A cleared name is sent to the store as an
absent key, never `null` (pinned by a test).

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | `presetToUpdateOf` (P-12), failing closed | `apps/web/src/lib/server/preset/preset-update-target.ts` (new) | P-12 |
| 2 | `GET /api/designs/{id}` answers `presetToUpdate` | `apps/web/src/app/api/designs/[id]/route.ts` | `:115-125` |
| 3 | `PUT /api/designs/{id}/preset`. Its gate, in order [sec F4]: the cross-site guard; the write token **and** the visitor (as `POST` does, `preset/route.ts:74-79, 99-109`); `preset.manage` on a confirmed address; a live binding; the stored design's revision against the body's (as `POST` does at `:124`); an equal room. Each gate refusal answers `designNotFoundResponse` byte for byte (ADR 0114 G4). Then the refusals, the bounds and `replaceContent` | `apps/web/src/app/api/designs/[id]/preset/route.ts`; `apps/web/src/lib/server/preset/preset-save-body.ts` | `:58-173` |
| 4 | Answers `409 PRESET_CHANGED`, `409 PRESET_ROOM_DIFFERS`, `404` | SAVE `preset-save-responses.ts` | — |
| 5 | The update bucket | LP | P-16 |

+ tests. The existing `POST` keeps the creation cap. Staff skip its save limiter in W7c. The `PUT` asks only its staff
bucket [rev S-3].

**Acceptance:**
- **A5e-1.** Sabotage (R6): take the target or the document from the body; the suite goes red.
- **A5e-2.** `presetToUpdate` is null for:
  - a client, an operator, an unconfirmed administrator and a visitor;
  - a request without the write token;
  - an unbound design whose `presetId` names a real preset;
  - a binding to a deleted preset.
- **A5e-3 (property).** Walls, height and corner direction are perturbed; the update succeeds only at zero.
- **A5e-4.** Of two administrators saving the same preset, the second gets 409.
- **A5e-5.** A copy-on-use kitchen minted before the save is byte-identical after it.
- **A5e-6.** Id, status and position are unchanged.
- **A5e-7.** One test per gate refusal of item 3. Each answer is byte-identical to `designNotFoundResponse`, and none
  writes a row [sec F4].

**QA reading:** this section; ADR 0186 d7; ADR 0112 d2–d4, d6, Am. A d3; the route and its tests;
`adapt-preset.ts:121-150`.
**Reviewer reading (logic, clean-code):** the diff; P-12, P-12a, P-12b.
**Reviewer reading (`configurator-review-security`):** the diff; ADR 0186 d7; ADR 0114 G4, G5; ADR 0146 B3.

*W5e rulings, 2026-11-16 (coordinator, provisional):*
- The `PUT` body requires `expectedContentRevision`, the `contentRevision` from `presetToUpdate`. Missing or invalid
  answers 400 `PRESET_REQUEST_INVALID`. A value that differs from the read answers `409 PRESET_CHANGED` with nothing
  written. `replaceContent` receives the body's value (P-12b), so sequential saves by two administrators cannot
  silently overwrite each other.
- **W5f/W5g must send it.** Until they do, every `PUT` answers 400.
- New persistence read `loadLiveContent`: one SELECT, over the live predicate, of the migrated document,
  `content_revision`, `#n` and the typed name. It is planned in the privilege probe and needs no new grant
  (table-level SELECT, 0011).
- The bucket is `staff-preset-update-by-account`, 120 per hour, and fails closed.
- Success answers 200 `{id, contentRevision}`.
- The adversarial authoring-gate census now admits `PUT`.

*W5e review rulings, 2026-11-16 (coordinator, provisional; logic, security and clean-code: no blocker):*
- GET `presetToUpdate` "holds the write token" means the cookie is present, as for `canWrite`; the `PUT` proves the
  token in SQL. A forged cookie on the minting administrator's own browser learns only the bound preset.
- Carried to W5g: `409 PRESET_ROOM_DIFFERS` means the room columns were edited outside the app; it repeats on every
  `PUT`, so the dialog must not offer it as retryable.
- Carried to W6: a preset deleted while an update waits on its row lock answers `409 PRESET_CHANGED`, not the 404.
  Nothing is written; a reload settles it.
- Residuals named in ADR 0187: the `PUT`'s pre-cap refusal loop; the write SQL re-checks the live session, not the
  role or capability (as every staff write).

#### W5f — Update mode reaches the editor (Full)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | The server reads the session and the binding (only when the session holds `preset.manage`) and passes `presetUpdateCandidate` | `apps/web/src/lib/server/preset/preset-update-candidate.ts` (new); `apps/web/src/app/[locale]/d/[id]/page.tsx` | P-15a |
| 2 | Hydration carries it | `apps/web/src/app/d/[id]/hydrate-and-configure.tsx` | — |
| 3 | The client reads `presetToUpdate` | `apps/web/src/persistence/fetch-configuration-repository.ts`; `apps/web/src/preset/preset-authoring-store.ts` | `:31` |

+ tests.

**Acceptance:**
- **A5f-1.** The first server render of a bound working copy for an administrator has no price bar, no "Cere oferta"
  and no Step 1 link.
- **A5f-2.** Every other design renders as today.
- **A5f-3.** A session without `preset.manage` makes **no** binding query (a spy counts 0), so customers pay nothing.

**QA reading:** this section; P-15a; the page and hydration files.
**Reviewer reading (logic, clean-code):** the diff; ADR 0133 (the first server-rendered frame).

*W5f rulings, 2026-11-16 (coordinator, provisional):*
- A5f-1's visible half (no price bar, no review CTA, no Step 1 links) needs `configure-screen.tsx`, which is W5g item 3;
  it moves to W5g. W5f's A5f-1 is that the candidate is `true` in the first server frame for an administrator on a
  bound working copy, read through a React context (not module state, ADR 0133 d4).
- The candidate is session plus live binding only: the write-token cookie is scoped to `/api/designs/{id}` and never
  reaches the page. Room equality and the token stay with `GET /api/designs/{id}`'s `presetToUpdate`.
- Carried to W5g: candidate `true` with `presetToUpdate` null (room differs, no token, preset gone) falls back to the
  normal chrome; after `200 {id, contentRevision}` the store records the new revision; `409 PRESET_ROOM_DIFFERS` is not
  retryable. Residual: a signed-in client pays a second session lookup per design page (`loadOwnedDesign` already reads
  it); sharing the read needs `load-owned-design.ts`.

*W5f review rulings, 2026-11-16 (coordinator, provisional; logic and clean-code: no blocker):*
- QA found the client reader accepted 0, negatives and unsafe integers for `position` and `contentRevision`; both now
  must be positive safe integers, and `thumbnailUrl` must equal the server's exact path (one `staffPresetImageUrl`
  shared by both sides). `usePresetToUpdateFor(designId)` answers null for any other design.
- The authoring store joins ADR 0133 A1's server-render-isolation test.
- Residuals: the candidate's session and binding reads have no timeout (a hung session store already hangs this page
  for every signed-in user through `loadOwnedDesign`; only `preset.manage` holders reach the binding read; a future
  bound times out to `false`). The second session lookup applies to every signed-in session, staff included.
- The review page's update mode is W5g item 4.

#### W5g — The update dialog and chrome (Full + visual; mobile-gated)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | The button label and the dialog: target `#n` with name and thumbnail; S5I, S5I2, S5K, S5J | SAVE `save-as-preset.tsx`; COPY | P-13, P-15; `Presete.dc.html` 3S/3T; `:325-329` |
| 2 | The update send | SAVE `use-save-as-preset.ts`; `apps/web/src/persistence/preset-save-client.ts` | `use-save-as-preset.ts:27-80` |
| 3 | The chrome: no price bar, no "Cere oferta", no Step 1 link; "‹ Presete"; the badge | `apps/web/src/app/configurator/configure/configure-screen.tsx` | P-15; `:62-67`, `:153-156`; `:244-245` |
| 4 | The quote flow (W5f review, provisional): the review page computes the candidate too, and for a bound working copy and a `preset.manage` session it redirects to `/[locale]/d/{id}`. Update mode has no quote flow; the qa-8d door guard is revisited here | `apps/web/src/app/[locale]/d/[id]/review/page.tsx` | P-15a; W5f's `preset-update-candidate.ts` |

+ tests.

**Acceptance:**
- **A5g-1.** With `presetToUpdate` null, the M8D tests stay green unchanged.
- **A5g-2.** The label and the dialog are the same at 390 and 1440.
- **A5g-3.** A failed update keeps the design and the name.
- **A5g-4.** "‹ Presete" is a full-page link.

**QA reading:** this section; P-13, P-15; `save-as-preset.tsx`; `configure-screen.tsx:60-160`; the M8D W3 tests.
**Reviewer reading (logic, clean-code):** the diff; ADR 0104 Amendment G.
**Visual reading (`configurator-verify-visual`):** 3S, 3T, D3S, D3T; `:244-245`, `:325-329`; the milestones README
*Mobile gate*.

*W5g rulings, 2026-11-16 (coordinator, provisional; QA red once, then logic and clean-code: no blocker):*
- **The chrome follows the binding; the button follows the target** (amends W5f's fallback ruling). Update chrome
  whenever the first-frame candidate is true or a target was answered, for the owner variant: no price row, no
  flagged-total warning, no review CTA, no Step 1 links, no price-notice `GET`, banner or `SentKitchenNote`, no back
  guard; "‹ Presete" and the badge. With a target the button reads "Actualizează presetul"; with null it falls back to
  "Salvează ca preset"; after a failed probe there is no button (ADR 0112 d2).
- `409 PRESET_CHANGED` and `409 PRESET_ROOM_DIFFERS` are non-retryable and held per design in the authoring store until
  a new answer is recorded. A 429 on the update shows the save-limit line. A 200 counts only when its revision is
  greater than the expected one. The verb (PUT or POST) is fixed at the press.
- The review, contact and done pages redirect a bound working copy with a `preset.manage` session to the editor.
- Residuals: the quote API (`POST /api/contact-submissions`) does not refuse a working copy, so a signed-out
  administrator's browser, or a copy of a deleted preset, can still send a lead; a committed update whose 200 is lost
  reads `failed` and the retry meets a self-inflicted 409. The visual check (390 and 1440) is owed at the close (needs a
  database with `0031`–`0033`).
- Owner question at the copy approval: `presetUpdate.changed` says "Reîncarcă pagina, apoi salvează din nou", which
  steers toward overwriting the other administrator's change.

#### W5h — The card's "Editează în 3D" (Light + visual)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | Call W5d, then a full-page navigation to the editor | `apps/web/src/staff/use-preset-working-copy.ts` (new); CARD | P-11 |
| 2 | Busy and error lines from existing leaves | same | P-7 |

+ tests.

**Acceptance:**
- **A5h-1.** One press makes one copy.
- **A5h-2.** A phone opens the mobile editor.
- **A5h-3.** A 429 or 503 shows the error line.

- **A5h-4** (W5d reviews). The call runs inside `withCreateDesignLock` (ADR 0114 H6) and the button is disabled while
  it is pending: two tabs, or a press while another tab mints, never rotate the visitor twice at once (H6 measured 29
  of 30 rounds losing earlier designs without the lock).

  > **Coordinator ruling, 2026-11-16 (provisional, for the owner):** "disabled" here means `aria-disabled="true"`, not
  > the `disabled` attribute, so keyboard focus stays on the pressed button while its copy is pending. The hook's
  > `begin()` guard is what stops a second send. The 429 wording and the busy line `accountKitchens.copying` stay as
  > they are.

*W5h QA rulings, 2026-11-16 (coordinator, provisional; QA red once):*
- The pending button is drawn off, as the edge move controls are (`.primary[aria-disabled="true"]`).
- Leaving the page abandons the press: a press still waiting for the create-design lock sends nothing, and a design
  answer that arrives after the screen has gone does not navigate. The minted copy is then an orphan (R-10).
- The card accepts only a 21-character nanoid as the copy's id; the server mints every design id that way.

*W5h review rulings, 2026-11-16 (coordinator, provisional; one light reviewer: no blocker):*
- A presets page restored from the back-forward cache after a successful press reloads (`pageshow` with `persisted`,
  as `use-claim.ts` does), so its held turn and busy line never come back frozen.
- An answer after the screen has gone does nothing at all: no reload, line, or session sheet.
- The 404 notice kind is `preset-gone`, shared by hide, show and the working copy.
- *W6c review, 2026-11-16 (coordinator):* no blocker. Noted for the copy approval: a `PUT` refused as a stale design
  revision is also a 404, so it now shows `presetUpdate.gone` ("…a fost șters sau schimbat… Reîncarcă pagina") where a
  plain retry would have cured it; reloading still cures it. `NOT_FOUND_STATUS` stays local to the save client.
- Accepted as is: `sendPresetWorkingCopy` takes `isStillWanted` (QA's tests pin that shape), and `answerWorkingCopy`
  both acts and returns whether the turn is released, as `answerVisibility` does.

**QA, reviewer reading (one combined reviewer):** this section; P-11; ADR 0172 D8.
**Visual reading (`configurator-verify-visual`):** the card at `CB2:184`; the editor at 390 × 844.

### 7.6 Deleting a preset (T-3; O-11 ruled (b), hard delete)

*Re-planned 2026-11-16 (architect) for O-11 (b): a deleted preset is gone, and the application cannot restore it. This
replaces the W6a–W6d of 2026-11-15, which were written for (a).*
- **What falls away:**
  - `0034` and `deleted_at`;
  - the narrowed live predicate;
  - the backup's `deleted_at` (the old W6b item 1);
  - "a restore needs `0034`".
- **What stays:**
  - the library bound (P-10) and its dialog line;
  - the delete route and its bucket (ADR 0187's "W6d");
  - the confirm dialog.
- **The old W6d is split** into W6d (server) and W6e (client). Checked against what W2b shipped (`b7fe4717`), a bucket
  alone touches three production files.

**What a delete does and does not do (every W6 wave reads this):**
- **One row.** It removes exactly one row of `presets`, by id, in one batch with its audit row (P-19). Nothing else is
  deleted: no design, no binding, no audit row, and no blob (the image is the row's `bytea`).
- **Every remaining preset is placed,** as after a move: unplaced ones get positions too, in the order shown. A preset
  saved later is still unplaced and sorts last (P-4).
- **The live predicate stays** `PRESET_IS_LIVE_SQL` = `status in ('published','hidden')`. With `0011`'s status check
  every row is live, so a deleted preset is simply absent. Two W1b carry-forwards are discharged:
  - *The fake gains a real live filter* needs no work: the fake can hold only published or hidden rows.
  - *A deleted row holding a position makes the second pass raise 23505* cannot happen: the row is gone. W6a corrects
    the runbook's `0031` note (`:1568-1570`).
- **Bindings (W5c and W5d notes).**
  - A binding to a deleted preset stays in `preset_working_copies`. The role has no `DELETE` there and gets none.
  - `bindingOf` joins `presets` and answers none, so the working copy answers `presetToUpdate: null` and shows "Salvează
    ca preset". A bind racing a delete leaves the same inert row.
  - The working copy is an ordinary private design. Its holder may save it as a **new** preset, under the creation cap
    and the library bound; it lands last (O-5).
- **An edit in flight.** Provisional; W5e and W5g own it and are not edited here.
  - A `PUT` after the delete fails the live-binding gate and answers `designNotFoundResponse` (404).
  - A `PUT` racing the batch waits on the row lock, and once the delete commits it updates nothing. Its probes read the
    statement's snapshot, taken before the delete, so the store reads `revision-changed`, which is `409 PRESET_CHANGED`
    (`neon-staff-preset-store.ts:294-326`). A hide or show racing the delete reads `unchanged`, a 200. In every case
    nothing is written, no audit row is added, and the row does not come back. The next list or `GET` shows it gone.
    No lock-first statement is added to `replaceContent` or `setVisibility` for this rare race: that would reopen W1b
    and W5a.
  - Until W6c, the dialog shows W5g's failure state (S5K) for a 404, or W5g's handling of the 409. The next load shows
    "Salvează ca preset". W6c item 2 gives a 404 its own line.
- **Customer kitchens** are copies (ADR 0131 §4) and are untouched; their `presetId` is informational. Step 1 drops the
  preset within the 60 s public cache (O-4).
- **The audit page** names the deleted preset, and every earlier row about it, only "Preset". W2c's left join finds no
  row, W2d renders the gone marker, and the wire carries no preset id.
- **Backups: no code change.**
  - The nightly export reads `from presets`. A deleted preset is in every export taken before its deletion, for that
    export's retention (14 days, at most 30 files), and nowhere else. Preview has no export.
  - The application offers no restore.
  - An owner-run restore of an export re-inserts every preset deleted since it, placed or unplaced, and gives its earlier
    working copies update mode again (ADR 0186 residual; W5c note).
  - After a restore, the owner deletes again what should stay gone and checks the count against the 200 bound.
- **The bounds.**
  - **200 live presets (P-10) stays.** A delete frees a slot.
  - **The 250 list ceiling** bounds a delete as it bounds a move: `expectedOrder` holds at most 250 ids. Past 250 the
    screen cannot list, so it cannot delete. W6a's runbook gives the console recipe.

**Risks specific to W6:**
- **W6-R1. An irreversible slip.**
  - *Mitigations:*
    - the dialog (A6e-1, A6e-2) names `#n`, the name and the thumbnail, and points to "Ascunde" as the reversible
      option;
    - `expectedOrder` refuses a delete made from a stale screen;
    - the delete buckets allow 10 an hour and 30 a UTC day (owner ruling, 2026-11-16).
  - *Recovery is the owner's alone:* an export at most 14 days old, or Neon's 6-hour point-in-time restore.
- **W6-R2. A leaked application credential can empty the library** with one `delete from presets`. The privilege is
  table-wide; nothing scopes it to a row, because row-level security is not used. Recovery is as for W6-R1. ADR 0186
  records this; the owner accepted it with O-11 (b).
- **W6-R3. The privilege test cannot tell a lost grant from one not yet issued,** because no schema change marks it.
  - The delete fails closed: 42501 becomes `unavailable`, then 503, and nothing is deleted.
  - The proof is in the runbook: the probes before and after, and the batch arm quoted as **run, not skipped**.

#### W6a — Hard delete in storage (Full + security; 5 production files)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | **The port.** `deletePreset({session, presetId, expectedOrder})`. `planDeletion` judges the request: the session as `requireActingSession` does; the id well formed; the order through `requireWellFormedOrder`, made to take its operation (at most 250 distinct ids); the id in the order, else `PRESET_NOT_IN_ORDER`. It plans `remaining` (the order without the id) and `from` (its index + 1). Add `deletedEntryOf(presetId, from)` and the operation "delete a preset". Results: `deleted {order: remaining}`, `preset-not-found`, `order-changed`, judged in that precedence after the session | SPS `staff-preset-store.ts` | P-19; ADR 0186 d5, d6, d11; `staff-preset-store.ts:284-318, 568-584` |
| 2 | **The statements: one batch of three, as the move's.** (1) `lockLivePresetsStatement`, reused: it locks in `id` order, so a delete and a move never deadlock. (2) `deleteAndClearStatement`: the `actor` CTE; the live order and the verdict compared in SQL; only on a match, `delete … where id = $presetId and <live> … returning id`, `sort_position = null` on `remaining`, and the `preset-deleted` audit row. Its final select answers `is_present`, `is_current`, the three counts, `session_live`, and the F2 check: when the order matched, exactly 1 deleted, `remaining`'s length cleared and 1 audit row; otherwise 0, 0, 0. (3) `moveSettleStatement`, reused with `remaining` and the event id: it writes 1..n−1, gated on this transaction's own audit row (`xmin`). Every statement names `PRESET_IS_LIVE_SQL` | SPS `staff-preset-statements.ts` | P-2, P-19; `staff-preset-statements.ts:237-432` |
| 3 | **Neon and fake.** Neon: one `sql.transaction`, never retried; after the commit, consistency is read as `moveResultFrom` reads it. Fake: removes the row, renumbers the rest through its two-pass model, writes the audit row through `commit`, and keeps every binding. `unplant`'s comment ("the store has no delete yet") becomes "the owner's console delete: no audit row, no renumber". If the coordinator's revoked-session carry-forward (*Coordinator rulings*, third bullet) is still open, close it here: document the difference in the port, or align the fake | SPS `neon-staff-preset-store.ts`, `fake-staff-preset-store.ts` | `neon-staff-preset-store.ts:124-151, 353-390`; `fake-staff-preset-store.ts:155-158, 210-233, 320-339` |
| 4 | Exports | `packages/persistence/src/index.ts` | — |
| 5 | The grant as a runbook step, and two privilege states (below). `design-db-restore.md`'s *After a restore* says that deleted presets come back | PRIV; `docs/runbooks/design-db-restore.md` | §3; ADR 0186 d2, d11; runbook `0031`–`0033` sections; `application-role-privileges.test.ts:1353-1496` |

+ tests:
- the store contract over fake and Neon (`packages/persistence/tests/support/staff-preset-store-contract.ts`);
- the statements test;
- a live concurrent test. A delete renumbers every live preset, as a move does, so its live tests go in the files
  `live-suite-census.test.ts:299-305` already holds exclusive on the presets table. A new live file needs its own census
  entry;
- `packages/persistence/tests/support/privilege-statements.ts` and its test.

**Item 5, the grant (no migration) [sec F10]:**
- **A new runbook section,** *Granting `DELETE` on `presets` (M13 W6a; no migration)*, in the form of the `0031`–`0033`
  sections:
  - preview first, then production;
  - read `pg_default_acl`;
  - **probes before the grant**, all expected false: `delete` on `presets`, `truncate`, and `delete` on
    `preset_working_copies`;
  - issue exactly `GRANT DELETE ON TABLE public.presets TO app_designs;`, as the owner role;
  - **the same probes after:** only `delete` on `presets` reads true;
  - steps 5–7 as `app_designs`, quoting the *reached database* line. The batch arm must have **run and passed, not
    skipped**;
  - **the rollback:** `REVOKE DELETE ON TABLE public.presets FROM app_designs;`. The delete then answers 503, and
    nothing else changes;
  - **never granted:** `TRUNCATE`, `ALL`, a grant option, anything to `PUBLIC`, or anything on
    `preset_working_copies`.
- **The section's order:**
  - **after** W6a's privilege-test change is in the tree that steps 5–7 run from. Until then, five arms assert the
    refusal and go red;
  - **before** W6d deploys on that environment. Without the grant, the delete fails closed.
- **What it supersedes, named in the section:**
  - the "do not grant `DELETE`" and "expect `delete` false" lines of the `0011`, `0031` and `0032` sections;
  - the `0031` note at `:1568-1570`.
- **Its *What it does not bound*:**
  - W6-R2;
  - the console recipe for a library past 250 rows: `delete from presets where id = …`, as the owner. It writes no audit
    row and leaves a gap in the positions, which the next move heals.
- **The privilege test reads the state from the catalog. It accepts two states and nothing else:**
  - **not granted:** the table privileges are exactly `SELECT`; `explain delete` is refused with 42501; the batch arm
    skips, with the reason *"DELETE on public.presets is not granted on this database (runbook: Granting DELETE on
    presets)"*;
  - **granted:** exactly `DELETE, SELECT`; `explain delete from public.presets where id = '<21 zeros>'` is planned;
    `deleteAndClearStatement` is planned as the role;
  - **in both:** no `TRUNCATE`; nothing with grant option; nothing through `PUBLIC`; the column `UPDATE` and `INSERT`
    sets unchanged; `DELETE` on `preset_working_copies` refused;
  - five lines assert the refusal unconditionally today: `:1372`, `:1403`, `:1423`, `:1449` and `:1492`. They move into
    the two-state check. The `0031` and `0032` arms keep their `TRUNCATE` and column negatives.

**Acceptance:**
- **A6a-1 (property, fake and live).**
  - *Input:* 1–30 live presets, placed and unplaced, published and hidden, and any target.
  - *After a delete with the live order:* the target is absent; the others keep their relative order; their
    `sort_position` is exactly 1..n−1; their status, content and room columns are byte-identical.
  - *Step 1:* its listing never names the target, through its untouched `status = 'published'` predicate.
  - *Named boundaries:* the only preset (n = 1, so nothing to renumber); the first; the last; an unplaced preset among
    placed ones.
- **A6a-2.** These write nothing: no row, no position and no audit row.
  - A target that is not there answers `preset-not-found`.
  - A stale order (a permutation, an id added, an id missing) answers `order-changed`.
  - A delete repeated after it landed answers `preset-not-found`, never a second `preset-deleted`.
- **A6a-3 [sec F2].**
  - **One audit row.** Exactly one `preset-deleted {presetId, from}` per delete. `from` is the target's `#n` in the
    compared order, and the actor is the live session's account.
  - **A forced audit failure** (a colliding event id) rolls back both the delete and the renumber. The row is still
    there, at its old position.
  - **A revoked session.** A session revoked between admission and the batch deletes nothing and writes no row
    (`not-recorded`), whatever the order.
  - **Never retried.** The batch is sent once even when it fails: a spy counts one `transaction`.
- **A6a-4 (live).**
  - Take two concurrent deletes, or a delete and a move, from the same order. Exactly one succeeds. The other answers
    `order-changed`, or `preset-not-found` when both name the same target.
  - Positions end 1..m with no duplicate, and nothing deadlocks over 20 rounds.
  - An edit racing the delete lands first (and is deleted with the row), reads `revision-changed` if it waited on the
    batch, or `preset-not-found` if it started after. A hide racing it lands first (`changed`, then deleted), reads
    `unchanged` if it waited, or `preset-not-found` if it started after. A waiting edit or hide writes nothing and adds
    no audit row; the row never comes back. *(Reworded 2026-11-16, W6a logic review: the waiting cases are pinned with a
    lock holder; the untimed races admit all three.)*
- **A6a-5. After a delete:**
  - `loadImage` answers none;
  - `setVisibility`, `replaceContent` and `bindWorkingCopy` answer `preset-not-found`;
  - `bindingOf` answers none for a design bound before, and the binding row is still in the table;
  - fake and Neon agree on every outcome of a call made after the delete has landed (the shared contract). The fake
    runs calls one after another, so it models only those outcomes, never the races of A6a-4.
- **A6a-6 (must not).**
  - The delete names one id. Sabotage (R6): drop `id = $presetId`; a property over two or more presets goes red.
  - Only `sort_position` is written on the remaining rows.
  - Every statement names `PRESET_IS_LIVE_SQL`; A1b-5's assertion covers the new statement.
- **A6a-7 (privilege).**
  - **Two states:** exactly the two above.
  - **A pure function picks the state** from the catalog's table-privilege set, and is tested alone. `[SELECT]` and
    `[DELETE, SELECT]` pass; `[]`, `[DELETE]`, `[SELECT, TRUNCATE]` and `[DELETE, SELECT, TRUNCATE]` fail.
  - **Catalog and server must agree in both states.** An `explain delete` that the catalog allows and the server
    refuses, or the reverse, is red.

**QA reading:** this section; P-2, P-19; ADR 0186 d5, d6, d11; the W1b store and
`packages/persistence/tests/support/staff-preset-store-contract.ts`; `application-role-privileges.test.ts:1353-1496`;
`engineering-conventions.md` *Coverage an adversarial pass owes*.
**Reviewer reading (logic, clean-code):** the diff; P-2, P-19; ADR 0186 d1 (its null-first note), d6, d11.
**Reviewer reading (`configurator-review-security`):** the diff; ADR 0186 d2, d5, d11 and its residuals; the new
runbook section; the runbook's `0031`–`0033` sections; `design-db-restore.md` *Restoring the `presets` table*; ADR 0008;
ADR 0173 F2.

*W6a review rulings, 2026-11-16 (coordinator, provisional; logic, security, clean-code: no blocker):*
- The live tests pin the waiting races with a lock holder, prove the A6a-4 overlap with `waitForBlockedWriters`,
  check Step 1 through `listPublishedNear` on a readable document, and make Neon see `remaining = []`. All unrun until
  the test database has `0031`–`0033`.
- The grant is issued on each environment **immediately before W6d deploys there, not earlier** (ADR 0008). The
  runbook probes also catch a grant option and a table-level `PUBLIC` grant, and re-probe after a rollback.
- Residuals named in ADR 0186 and 0187: a stolen administrator session can empty the library through the delete route
  (10/h and 30/day per account since the owner's ruling); a delete is not erasure.

#### W6b — The library bound in storage (Full; 4 production files)

*There is no backup item: O-11 (b) has no `deleted_at`, so W6 leaves `preset-row-source.ts` and `backup-presets.ts`
untouched. W6b does not wait for W6a, because a row the owner removes in the console frees a slot just as a delete
does.*

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | **The insert counts live rows in its own statement.** It counts with `PRESET_IS_LIVE_SQL`'s words, pinned by a statements test, and inserts only below `PRESET_LIBRARY_BOUND = 200`, a provisional constant. Its reply gains `is_library_full` beside `is_recorded`. `is_recorded` stays true for a row that an earlier attempt stored | PUB `preset-statements.ts` | P-10; ADR 0186 d10; `preset-statements.ts:18-53` |
| 2 | **`record()` refuses a full library with a typed refusal,** never a generic failure. Whether that is a `PresetRepositoryError` failure `library-full` or a class of its own is the implementer's call; the port names it. Neon reads the widened reply; the reader pins the reply's keys today (`neon-preset-repository.ts:192-222`). The fake counts the same way | PUB `preset-repository.ts`, `fake-preset-repository.ts`; `packages/persistence/src/neon-preset-repository.ts` | `neon-preset-repository.ts:102, 192-222` |

+ tests, fake and live.

**Acceptance:**
- **A6b-1.** At 200 live rows, in any mix of published and hidden, a new preset is refused as full and nothing is
  written. At 199 it is recorded. Removing a row frees the slot, whether the owner does it in the console or W6a's delete
  does, once built.
- **A6b-2 (live).** Two concurrent inserts at 199 leave at most 201 rows, under the list's 250. That overshoot is
  documented: the bound is not a table constraint.
- **A6b-3.** A retried save whose first attempt landed answers recorded, even when that row filled the library.
- **A6b-4 (must not).**
  - The count is in one statement: no read-then-insert in application code (a statements test).
  - The public listing, image and load statements are byte-identical.
  - No other failure becomes "full", and "full" never becomes a generic 503.

**QA reading:** this section; P-10; ADR 0186 d10; `preset-statements.ts`; `neon-preset-repository.ts`;
`fake-preset-repository.ts`.
**Reviewer reading (logic, clean-code):** the diff; ADR 0186 d10; ADR 0167 *Outcomes after Amendment A* item 8 (the
creation cap the bound sits beside).

#### W6c — Two lines in the preset dialog (Light + visual; 5 production files)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | **A full library.** The save route maps W6b's refusal to `409 {code: "PRESET_LIBRARY_FULL"}`, the preset family's convention, after every existing gate. The dialog shows the line and keeps the typed name and the button | `apps/web/src/app/api/designs/[id]/preset/route.ts`; SAVE (all three); `apps/web/src/persistence/preset-save-client.ts`; COPY | P-10; `preset/route.ts:58-173` |
| 2 | **An update answered 404 gets its own line,** in place of S5K's "Încearcă din nou". The 404 means the preset was deleted or the copy no longer qualifies. It is `designNotFoundResponse` byte for byte (ADR 0114 G4), so the line cannot say which. The edits stay, no retry is offered, and the line says to reload | same | W5e notes; W5g; ADR 0114 G4 |

+ tests.

**Drafted copy** (the owner approves it at the close, O-3's pattern):
- **full:** "Biblioteca de presete este plină. Șterge un preset din ecranul „Presete”, apoi salvează din nou." It gives no
  figure, because 200 is provisional.
- **404:** "Presetul nu mai poate fi actualizat din această copie: a fost șters sau schimbat. Modificările au rămas în
  editor. Reîncarcă pagina."

**Acceptance:**
- **A6c-1.** A full library shows its line, keeps the typed name and writes nothing. The creation cap's 429 and every
  other answer are unchanged: the M8D W3 dialog tests stay green unchanged.
- **A6c-2.** A 404 on an update shows its line, keeps the design and the name, and offers no retry. A `409
  PRESET_CHANGED`, a 503 and a 429 keep W5g's handling.
- **A6c-3.** The same at 390 and 1440, in ro and ru, with no ellipsis.

**QA, reviewer reading (one combined reviewer):** this section; P-10; the route's diff; the M8D W3 dialog tests; W5g's
dialog states.
**Visual reading (`configurator-verify-visual`):** 3S with each line, at 390 and 1440 (`Presete.dc.html` 3S, 3T).

*W6b review carry-forwards, 2026-11-16 (coordinator):*
- Until W6c lands, `PresetLibraryFullError` reaches `designErrorResponse`, which logs a defect and rethrows (a 500). The
  M13 PR must not open before W6c.
- `preset/route.ts:66-67` says only a save that would store a row spends the creation-cap token. A full-library
  refusal spends one too, because the cap is taken before the insert. W6c corrects the comment and states it as an
  accepted cost (provisional).

#### W6d — The delete route (Full + security; 6 production files, mini-review named: three are one bucket's registration, as in W2b)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | `POST /api/staff/presets/{id}/delete`, and `HEAD`. `readGuardedBody` comes first, as in the visibility route | `apps/web/src/app/api/staff/presets/[id]/delete/route.ts` (new) | P-19; `…/[id]/visibility/route.ts` |
| 2 | **`deletePresetAsStaff`.** It checks `preset.manage`, then the bucket, then the body `{expectedOrder}`, then asks the store. The body takes `onlyMembersOf`, and must hold at most 250 distinct ids naming the target, else 400. Answers: `200 {order}`, the ids left; `404` for an id that is not well formed (no bucket, no store) and for `preset-not-found`; `409 {status: "order-changed"}`; `not-recorded` 401; `invalid-request` 400; `unavailable` (a missing grant included) and every other failure 503, with no detail | `apps/web/src/lib/server/staff/staff-preset-writes.ts`; `apps/web/src/staff/staff-preset-wire.ts` | P-7, P-19; W2b's move handler; `staff-preset-store-failures.ts` |
| 3 | **The delete bucket:** 60 an hour per account (since lowered to 10 an hour plus 30 a UTC day, owner ruling 2026-11-16; the day is counted first). It fails closed, `rate-limit.exempt` does not lift it, and it has its own purpose and log event | LP `limit-policy.ts`; `apps/web/src/lib/server/rate-limit/judge-account-request.ts`; `apps/web/src/lib/server/account/account-log.ts` | P-16; ADR 0187 d5; `b7fe4717` |

+ tests, including the files that pin the purpose and event sets:
- `apps/web/tests/lib/server/rate-limit/judge-account-request.test.ts`;
- `limit-policy.test.ts` and `e2e-notice-across-judges.test.ts`, in the same folder;
- `apps/web/tests/lib/server/account/account-log.test.ts`;
- `apps/web/tests/support/staff-preset-write-routes.ts`, so the shared write-guard tests cover the route.

**Acceptance:**
- **A6d-1.** Both handlers refuse an operator, a client, an unconfirmed administrator and a visitor, and delete nothing.
- **A6d-2.** These are refused before the store is asked: a cross-site request; a non-JSON body; an oversized body; an
  unknown member; an `expectedOrder` over 250, or one that does not name the target.
- **A6d-3.** Each answer of item 2 has its own test. A store that answers 42501 (the grant is missing) gives 503, and
  nothing is deleted.
- **A6d-4.** After a delete through the route:
  - `GET /api/designs/{id}` of a working copy bound to the preset answers `presetToUpdate: null`;
  - its `PUT …/preset` answers `designNotFoundResponse` byte for byte and writes nothing.
- **A6d-5.** The 61st delete in an hour answers 429 and deletes nothing. An exempt session is still counted.
- **A6d-6.** The staff audit log read lists the `preset-deleted` row, and every earlier row of that preset, with the
  gone marker; W2d renders it "Preset".

**QA reading:** this section; P-7, P-16, P-19; W2b's write routes and their tests; ADR 0186 d11.
**Reviewer reading (logic, clean-code):** the diff; P-19; ADR 0186 d6, d11.
**Reviewer reading (`configurator-review-security`):** the diff; ADR 0187 d5; ADR 0186 d11 and its residuals; ADR 0173
L3-S7 residual I1.

#### W6e — The card's "Șterge" and the confirm dialog (Full + visual; 5 production files)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | **The card's "Șterge",** offered on any live preset, visible or hidden. It sits after "Previzualizează", in danger text, with the aria-label "Șterge presetul {name}" and a 44 px target | CARD; COPY | P-19; `CB2:175-187`; S5B `:318`, whose "Nu există „Șterge”" T-3 departs from |
| 2 | **The dialog.** It takes S5I's focus and keys (`:326`) and S3E's colour rule (`:293`: red only because it deletes). It names `#n` and the name as the card shows them, and shows the thumbnail (`imageUrl`). While busy it reads "Se șterge…" with `aria-busy`, and the button keeps its width (S5I2, `:327`) | `apps/web/src/staff/staff-preset-delete-dialog.tsx` (new); `apps/web/src/staff/staff-presets.module.css` | S5I, S5I2, S3E |
| 3 | **The send,** through W4b's one write at a time. The body is the order shown; the answers are W6d's | `apps/web/src/staff/use-staff-preset-delete.ts` (new) | P-7; W4b's `use-staff-preset-order.ts`, `use-one-write-at-a-time.ts` |
| 4 | **After a 200:** the grid, the notice and the focus | `apps/web/src/staff/use-staff-presets.ts` | — |

+ tests.

**Drafted copy** (the owner approves it at the close; the RU text is an agent draft):
- **The control:** "Șterge".
- **The dialog:**
  - title: "Ștergi presetul?";
  - body: "Presetul dispare din Pasul 1 și din această listă. Bucătăriile începute deja din el nu se schimbă. Ștergerea
    nu poate fi anulată; dacă vrei doar să nu mai apară în Pasul 1, folosește „Ascunde”. Acțiunea apare în jurnal.";
  - buttons: "Anulează", "Șterge presetul".
- **After a 200:** "Presetul „{name}” a fost șters."
- **409:** "Altcineva a schimbat lista între timp. Presetul nu a fost șters. Am încărcat lista actuală."
- **404:** "Presetul fusese deja șters. Am încărcat lista actuală."
- **503, 429 and no answer (P-7):** title "Presetul nu a fost șters"; text "Nu am putut șterge presetul. Nimic nu s-a
  schimbat. Încearcă din nou în câteva minute."

**Acceptance:**
- **A6e-1.** Focus starts on "Anulează"; Tab goes ① Anulează → ② Șterge presetul, and focus is trapped. Esc and
  "Anulează" close the dialog without a request and return focus to the card's "Șterge".
- **A6e-2 (must not).** No text in the dialog, or after it, offers an undo or a restore. The dialog states that the
  deletion is final (S5F's rule, `:324`).
- **A6e-3 (property over the failure answers).**
  - Nothing leaves the grid before a 200. After a 503, a 429, no answer or a 401, the grid, the order and every `#n` are
    what they were.
  - On a failure, the dialog shows the failure line (or the session sheet, P-7) and keeps focus.
  - A 409 or a 404 closes the dialog, reloads the list and announces its line.
- **A6e-4. After a 200:**
  - the card is gone, and the rest read `#1..#n−1`;
  - the notice is announced once;
  - focus goes to the next card's "Editează în 3D", else the previous card's, else the heading. An emptied library
    shows S5C.
- **A6e-5.** One press sends one request. A delete waits behind a pending move or hide, and they wait behind it (W4b's
  rule).
- **A6e-6.** The dialog names the preset the card names (`#n`, name, thumbnail), for a typed and for a generated name,
  with no ellipsis in ro or ru.

*W6e rulings, 2026-11-16 (coordinator, provisional):*
- The wave also edits `staff-presets-screen.tsx` (the dialog mount, the controls, the notices), `staff-preset-write.ts`
  (`sendPresetDelete`) and two test supports: 7 production files with COPY as one, read as a mini-review.
- A 200 whose `order` is not the shown order minus the target falls back to that order; the 200 is the server's word
  that the delete happened. A 409 or 404 keeps the dialog busy until the reload answers, then closes it with its line.
- **Residual (the carried W4b item):** a hide that reads `unchanged` still shows the toast; `StaffPresetVisibilityWire`
  is `{id, status}` for both, and the wire is not widened. A toast whose preset has left the list is no longer shown.

*W6e QA and review rulings, 2026-11-16 (coordinator, provisional; QA red once; logic and clean-code: no blocker):*
- The dialog holds the target's id and draws it from the current list; the focus neighbour is chosen when the delete
  is answered, from the list as last drawn. Closing the dialog and removing the card happen in one batch.
- A confirm whose target has already left the list (a reload landed under the open dialog) sends nothing and closes
  with the "already deleted" line; the route would answer that body 400 and spend a delete.
- A confirm pressed while another write holds the turn, or during a 429 wait, does nothing and says nothing (W4b's
  rule). Noted for the copy approval: a 404 followed by a failed reload says "Nimic nu s-a schimbat".
- The order helpers and the "screen has gone" hook are shared with the move and working-copy hooks.

**QA reading:** this section; P-7, P-19; W4b's hooks and their tests; `Presete administrare.dc.html` `:293`, `:324`,
`:326-327`.
**Reviewer reading (logic, clean-code):** the diff; P-7, P-19; ADR 0104 d1 and W0 item 2's note on the undrawn
addition.
**Visual reading (`configurator-verify-visual`):** the undrawn control and dialog against S3E, S5I and S5I2, at 1920,
1440 and 390, in ro and ru; `browser-and-visual-qa.md`.

### 7.7 Limits (ADR 0187) — every wave Full + security

**Common acceptance A7-1 to A7-6:**
- **A7-1.** An exempt session is never refused by a customer limit, and is not counted. The interceptor is the
  exception: it counts, and lifts only the refusal.
- **A7-2.** Others are judged as before.
- **A7-3.** The exemption has its own 250 ms deadline and no retry. A throw or a timeout means not exempt. Sabotage
  (R6) is applied.
- **A7-4.** No header, body or document field exempts.
- **A7-5.** A demoted role is limited on its next request.
- **A7-6.** These stay unchanged for everyone:
  - the four kept caps (T-1);
  - the kitchens list and open (O-7);
  - the sign-in limits (O-8).

**Reading for every W7 wave:**
- **QA:** this section; ADR 0187; the wave's files and their tests.
- **Reviewer (logic, clean-code):** the diff; ADR 0187 d1–d4.
- **Reviewer (`configurator-review-security`):** the diff; ADR 0187 whole; ADR 0019 d5; ADR 0147; ADR 0155;
  ADR 0156; ADR 0172 D5, D7; ADR 0173 (the owner's 2026-10-21 ruling).

| Wave | # | Item | Files |
| --- | --- | --- | --- |
| **W7a** | 1 | The capability (operator; administrator inherits it), never held without a confirmed address | `packages/configurator-domain/src/account/capabilities.ts`; CAPT |
|  | 2 | A **new no-retry session lookup** with the deadline, beside `findLive` (which retries, `neon-session-store.ts:107-108`) [sec F3] | `packages/persistence/src/session-store.ts`, `neon-session-store.ts`, `fake-session-store.ts` |
|  | 3 | `limitExemptionOf`: its own read **before** the limiter, through item 2; 250 ms; fails toward limiting. A route's existing session read stays exactly where it is (after the limiter), and a lapsed deadline never changes access or ownership | `apps/web/src/lib/server/rate-limit/limit-exemption.ts` (new) |
|  | 4 | The mint asks it before `judgeMintRequest` (`api/designs/route.ts:44`); its own read at `:101` is unchanged | `apps/web/src/app/api/designs/route.ts` |
| **W7b** | 1 | Exempt before the save, share and read judges | `apps/web/src/app/api/designs/[id]/route.ts`, `…/[id]/share/route.ts`, `…/[id]/price-notice/route.ts`, `…/[id]/price-notice/acknowledge/route.ts` |
| **W7c** | 1 | Exempt before the preset read judge and `POST …/preset`'s save limiter; the creation cap stays; repoint the route comments | `apps/web/src/app/api/presets/route.ts`, `apps/web/src/app/api/presets/[id]/image/route.ts`, `apps/web/src/app/api/designs/[id]/preset/route.ts` |
| **W7d** | 1 | Delete the note, status, unhide (`:286-299`) and seen buckets, and their purposes | `apps/web/src/lib/server/staff/staff-kitchen-actions.ts`, `staff-kitchen-seen.ts`, `apps/web/src/lib/server/rate-limit/judge-account-request.ts`, `apps/web/src/lib/server/account/account-log.ts`; LP |
|  | 2 | Their server tests | `apps/web/tests/app/api/staff/staff-write-limits.test.ts`, `staff-seen-route.test.ts`, `staff-session-keep-alive.test.ts`; `apps/web/tests/lib/server/rate-limit/judge-account-request.test.ts`, `e2e-notice-across-judges.test.ts`; `apps/web/tests/lib/server/account/account-log.test.ts`; `apps/web/tests/support/staff-write-routes.ts` [run: grep for the deleted purposes] |
| **W7e** | 1 | Delete the price read and draft buckets. Skip the network-block read for exempt sessions in the price dashboard, the staff kitchens, the audit page and the changed count; their per-account buckets stay (T-1, O-7) | `apps/web/src/lib/server/price-dashboard/price-dashboard-service.ts`, `apps/web/src/lib/server/staff/staff-kitchens.ts`, `staff-audit-log.ts`, `staff-changed-count.ts`; LP |
|  | 2 | Their tests | `apps/web/tests/app/api/staff/price-dashboard-read-route.test.ts`, `price-dashboard-draft-route.test.ts`, `price-dashboard-availability-route.test.ts`, `cabinet-list-source-world.test.ts`, `qa-m10-r4a2-draft-writes-shared-pipeline.adversarial.test.ts`; `apps/web/tests/support/price-dashboard-requests.ts` |
| **W7f** | 1 | The interceptor asks only on refusal, through a non-throwing read; a failure keeps the 429 | `apps/web/src/proxy.ts` |
|  | 2 | Exempt the profile read, and the export bucket if its gate admits staff | `apps/web/src/app/api/account/profile/route.ts`, `apps/web/src/lib/server/account/export-account.ts` |
| **W7g** | 1 | Client cleanup, part 1: remove what the deleted buckets made unreachable in the request classifiers and the note, status and unhide hooks. A reference shared with a kept bucket stays and is reported | `apps/web/src/account/account-answer.ts`, `apps/web/src/account/send-account-request.ts`, `apps/web/src/staff/use-note-composer.ts`, `use-status-control.ts`, `use-unhide.ts`, `use-one-write-at-a-time.ts` (its `rate-limited` arm), `unhide-banner.tsx` (W7d review); the status hook's reread after a save goes through the kept kitchen-open bucket and stays. Price-dashboard clients: nothing to remove (no draft 429 arm; the usage busy-wait serves the kept usage bucket). Every read-side 429 stays reachable (a failed exemption lookup is judged by the block; list, open and audit keep their buckets) |
|  | 2 | Their tests | `apps/web/tests/account/account-answer-staff-writes.test.ts`, `qa-l3-u4-classifier.adversarial.test.ts`, `staff-write-requests.test.ts` |
| **W7h** | 1 | Client cleanup, part 2: seen and the notes and status UI; remove any wait leaf that became unreachable | `apps/web/src/staff/use-mark-seen.ts`, `staff-notes.tsx`, `staff-status-control.tsx`; COPY |
|  | 2 | Their tests | `apps/web/tests/staff/qa-l3-u3-matrix.adversarial.dom.test.ts`, `qa-l3-u4-a11y.adversarial.dom.test.ts`, `qa-l3-u4-composer.adversarial.dom.test.ts`, `qa-l3-u4-conflicts.adversarial.dom.test.ts`, `qa-l3-u4-hostile.adversarial.dom.test.ts`, `qa-l3-u4-modals.adversarial.dom.test.ts`, `qa-l3-u4-waits.adversarial.dom.test.ts`, `staff-kitchen-screen.dom.test.ts`, `staff-notes.dom.test.ts`, `staff-status-control.dom.test.ts`; `apps/web/tests/e2e/staff-kitchen.e2e.spec.ts`, `staff-kitchen.desktop.e2e.spec.ts`, `apps/web/tests/e2e/support/staff-pages.ts` |

Every W7 wave adds + tests. **W7g and W7h are Light**: no new behaviour, only unreachable branches removed. Their single
combined reviewer reads the W7d and W7e diffs first.

*W7g dispatch, 2026-11-16 (coordinator):* W7g leaves `use-one-write-at-a-time.ts` untouched, `rate-limited` arm
included. W4b's preset hide, show and move writes use the hook, and their staff preset bucket is kept, so the arm
stays reachable. Every arm that `classifySignedInAnswer("kitchens", …)` reaches stays, because W4b's
`staff-preset-write.ts` classifies through it.

*W7h review ruling, 2026-11-16 (coordinator, provisional):* the W7g ruling is narrowed. The one-write hook's hold stays
(the preset writes use it through their own outcome), but `WriteFailure`'s `rate-limited` member, its `writeFailureOf`
arm, `WriteFailureWithoutLimit`, both `withoutLimit` copies and `RateLimitNotice`'s `isInLiveRegion` prop are removed:
every caller mapped them to `failed` or never passed them.

**Wave-specific acceptance:**
- **A7a-1.** The client's set is unchanged. The operator's and the administrator's gain only `rate-limit.exempt`.
- **A7a-2.** The new lookup never retries, and returns "not exempt" at the deadline. `findLive` and every existing
  session read are byte-identical. A deadline that lapses on the mint changes neither the minted design's owner nor its
  account.
- **A7d-1.** Every staff gate is unchanged, and the audit row is still written per note, status and unhide.
- **A7e-1.** Visitors and clients hitting a staff route are counted and refused as before.
- **A7f-1.** An allowed page performs no session lookup.
- **A7f-2.** A refused page with a throwing store answers 429 [rev S2].
- **A7g-1, A7h-1.** `tsc` and the full `apps/web` suite are green, and no remaining code names a deleted purpose
  (`rtk proxy grep`).

### 7.8 A preset from a customer's kitchen (T-5; optional, blocks nothing)

#### W8a — Projection and route (Full + security)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | The projection (P-20): re-key every identifier, null `presetId`, fresh timestamps | `packages/configurator-domain/src/preset/preset-from-customer-design.ts` (new) | P-20; `design.ts:37, 195-225` |
| 2 | `POST /api/staff/kitchens/{id}/preset`: `preset.create`; reads through the staff kitchen reader; `record()` (creation cap, library bound); audit `preset-made-from-kitchen` (`design_id` is the kitchen, detail `{presetId}`) | `apps/web/src/app/api/staff/kitchens/[id]/preset/route.ts` (new), `apps/web/src/lib/server/staff/staff-kitchen-preset.ts` (new) | ADR 0186 d13; ADR 0173 P-L3-3 |
| 3 | Its bucket | LP | P-16 |

+ tests.

**Acceptance:**
- **A8a-1 (property, over a closed string set) [sec F5].** Every string in the output is one of these: a fresh id, a
  held `buildId`, a held tier id, a palette id, or `#rrggbb`. No input identifier appears. The geometry is equal, and the
  output parses. One sabotage case per string field: keep that field's input value, and the suite goes red.
- **A8a-2.** None of the kitchen's name, account, visitor, token, request, notes or contact appears in the preset row
  or the audit detail.
- **A8a-3.** An operator is refused.
- **A8a-4.** Each save spends the creation cap.

*W8a rulings, 2026-11-16 (coordinator, provisional):*
- The domain barrel (`packages/configurator-domain/src/index.ts`) exports the projection; the package's build reaches
  only what the barrel reaches.
- Unknown tier ids are reset to the defaults, not refused; with no readable price book the route answers 503.
- ~~The audit row is a second write after `record()`.~~ **Revised after W8a QA (red):** the unaudited row would be a
  *published* preset on every Step 1, and a retry makes two. The insert and its `preset-made-from-kitchen` row are one
  batch on the staff preset store (not `PresetRepository`, CG-L3-10), never retried, gated on the live session as every
  staff preset write (F2), and bounded by W6b's library statement.
- The projection closes every vocabulary: a finish `value` is `#rrggbb`, a palette entry is in the palette, and `wall`,
  `handle` and `shape` are in their enums; the stored-kitchen reader's strict parse already stops these, so this is
  defence in depth.
- A full-library refusal spends a creation-cap token here too (as W6c's accepted cost).

*W8a review rulings, 2026-11-17 (coordinator, provisional; logic, clean-code, security: no blocker; live store suite
110/110 on the test database):*
- **Amends "tiers reset to the defaults":** a kitchen whose *material* tier is no longer held is refused (422
  `PRESET_MATERIAL_NOT_OFFERED`, no creation cap spent). Resetting it would turn an MDF or veneer kitchen into white PAL,
  or leave an unoffered-finish finding the administrator cannot fix. A hardware tier no longer held still resets
  (price only).
- The route also requires `design.read.any`; the projected document is parsed against the current schema before it
  is stored; the image is checked before the kitchen is read.
- Refusals here are reported only as `staff-preset-from-kitchen`, not also as the customer's `preset-save`.
- The body bound and the image check are shared with the customer's save; the route tests' store is the fake staff
  preset store, registered through one typed helper.
- The audit row's subject is the kitchen's client account (or null), as the other kitchen rows; the detail is
  `{presetId}` only. The bucket is `staff-preset-from-kitchen-by-account`, 60 an hour, not exempt.
- The body carries no revision (the 3D page has none, and the as-sent copy does not move) and no media-type check.

**QA reading:** this section; P-20; ADR 0186 d13; `design.ts`.
**Reviewer reading (logic, clean-code):** the diff; ADR 0112 d3, d4.
**Reviewer reading (`configurator-review-security`):** the diff; ADR 0153 d1; ADR 0172 D11; ADR 0186 d13.

#### W8b — The control (Light + visual)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | An administrator-only "Salvează ca preset" on S3, leading to the 3D page | `apps/web/src/staff/staff-kitchen-view.tsx`; COPY | ADR 0186 d13 |
| 2 | The 3S dialog over the read-only scene; capture as ADR 0112 d6 | `apps/web/src/staff/staff-kitchen-3d-screen.tsx` | ADR 0180 |

+ tests.

**Acceptance:** an operator never sees the control; the dialog works at 390 and 1440.

*W8b rulings, 2026-11-17 (coordinator, provisional):*
- The S3 link is mounted in `staff-kitchen-page.tsx` (where the role, locale, kitchen and version are known) and opens
  the 3D page in the same tab. The 3D page has its own dialog and sender, not the customer's (whose store holds the
  shared view's sentinel id); the version sent is the copy the page shows.
- After a 201 the control stays off for that page view, so a second press cannot make a duplicate preset.
- The dialog is portalled into the share view's own `<main>`; a slot in `SharedDesignView` is a named follow-up.
- New drafted copy owed at the close: `presetSave.refusal.materialNotOffered`. ADR 0180 d4's "the 3D view carries no
  preset request" holds for operators; ADR 0186 d13 supersedes it for administrators.
- Owed to the visual pass: capture from the shared scene, and the button's place above the price bar at 390 and 1440.

*W8b QA and review rulings, 2026-11-17 (coordinator, provisional; QA red once; light review: no blocker):*
- An answer after the page has gone does nothing, and a press whose page goes before the capture sends nothing (as
  W5h and W6e). The control follows the scene's `<main>` when the scene replaces it, and the request's state lives
  above the portal so a replaced `<main>` neither drops a 201 nor offers a second save. The chip is hidden when no
  scene can be captured.
- A 422 `PRESET_TOO_LARGE` reads as the failed line here: the administrator cannot remove parts from a customer's
  kitchen. Findings also read as failed.
- The focus and capture helpers shared with the customer's dialog move to `apps/web/src/preset/`.
- Residual: with `version: current`, a customer edit between the page load and the press stores the new copy under
  the old picture (the body carries no revision, W8a ruling).

**QA, reviewer reading (one combined reviewer):** this section; ADR 0180; `save-as-preset.tsx`.
**Visual reading (`configurator-verify-visual`):** 3S, D3S over the staff 3D page.

### 7.9 W9 — Close

1. **e2e at 390 and 1440:**
   - hide, move and delete a preset, and see Step 1 follow;
   - the edit round trip, with copy-on-use;
   - a staff session mints more than 20 designs;
   - the 101st preset save in a day is refused.
2. **Visual pass:** every S5 frame and the undrawn dialog.
3. **Test audit.**
4. **Gates:** `pnpm check` and `pnpm ci:local`, quoted.
5. **PR:** opened after `0031`–`0033`, their grants, the `DELETE` grant, and a privilege-test pass on preview and production.

**Reading (test auditor):** `docs/skills/lemnaria-test-audit/SKILL.md`; every test the waves added or changed.
**Reading (`configurator-verify-visual`):** `:317-330`; the dialogs; `browser-and-visual-qa.md`.

### 7.10 Review tiers

| Wave | Tier | Security | Visual |
| --- | --- | --- | --- |
| W0 | Coordinator-only + security re-check | yes | re-render |
| W1a, W1b, W2a, W2b, W2c, W5a, W5c, W5d, W5e, W6a, W6d, W8a | Full | yes | — |
| W4b, W5g, W6e | Full | — | yes |
| W5b, W5f, W6b | Full | — | — |
| W7a–W7f | Full | yes | — |
| W7g, W7h | Light | — | — |
| W2d, W3, W4a, W4c, W5h, W6c, W8b | Light | — | yes |

### 7.11 Wave sizes and dependencies (production files)

| Wave | Prod | Shared groups and files | After |
| --- | --- | --- | --- |
| W1a | 6 (named) | PUB, PRIV | W0 |
| W1b | 6 (named) | SPS, PRIV | W1a |
| W2a | 6 (named) | SP, LP, `proxy.ts` | W1b |
| W2b | 4 | SP, LP | W2a |
| W2c | 4 | audit store files | W1b |
| W2d | 3 | COPY | W2c |
| W3 | 6 (named) | COPY, NAVT | W2a |
| W4a | 3 | CARD, COPY | W3 |
| W4b | 3 | CARD, COPY | W4a, W2b |
| W4c | 4 | CARD | W4b |
| W5a | 5 | SPS, PRIV | W1b |
| W5b | 6 (named) | PUB | W5a |
| W5c | 5 | SPS, PRIV | W5a |
| W5d | 5 | SP, LP | W5c, W2b |
| W5e | 6 (named) | SAVE (`preset-save-responses.ts`), LP, `api/designs/[id]/route.ts`, `…/preset/route.ts` | W5c, W7b, W7c |
| W5f | 5 | — | W5e |
| W5g | 4 | SAVE, COPY | W5f |
| W5h | 2 | CARD | W5d, W4c |
| W6a | 5 | SPS, PRIV, persistence `index.ts`, `docs/runbooks/design-db-restore.md` | W5c; W5e (both touch SPS; O-11 is ruled) |
| W6b | 4 | PUB (`preset-statements.ts`, `preset-repository.ts`, `fake-preset-repository.ts`), `neon-preset-repository.ts` | W5b |
| W6c | 5 | SAVE, COPY, `preset-save-client.ts`, `…/preset/route.ts` | W6b, W5g, W5e |
| W6d | 6 (named) | LP, `judge-account-request.ts`, `account-log.ts`, `staff-preset-writes.ts`, `staff-preset-wire.ts` | W6a, W5e, W2d |
| W6e | 5 | CARD, COPY, `use-staff-presets.ts`, `staff-presets.module.css` | W6d, W5h, W4b |
| W7a | 6 (named: three are one session-store method) | CAPT | W0 |
| W7b | 4 | `api/designs/[id]/route.ts` | W7a |
| W7c | 3 | `…/preset/route.ts` | W7a |
| W7d | 5 | LP | W7a |
| W7e | 5 | LP | W7d |
| W7f | 3 | `proxy.ts` | W7a, W2a |
| W7g | 5 | — | W7d, W7e |
| W7h | 3 | COPY | W7g |
| W8a | 4 | LP | W6b, W2c |
| W8b | 2 | COPY | W8a |

### 7.12 Parallel schedule (two waves at a time; no shared file; dependencies respected)

| Slot | Wave A | Wave B | Shared? |
| --- | --- | --- | --- |
| 1 | W1a | W7a | none (PUB, PRIV vs capabilities, CAPT, mint) |
| 2 | W1b | W7b | none (SPS, PRIV vs design routes) |
| 3 | W2a | W7c | none (SP, LP, `proxy.ts` vs public preset routes) |
| 4 | W2b | W5a | none (SP, LP vs SPS, PRIV) |
| 5 | W2c | W5c | none (audit store vs SPS, PRIV) |
| 6 | W2d | W5b | none (COPY vs PUB) |
| 7 | W3 | W7d | none (COPY, NAVT vs LP, staff actions, server tests) |
| 8 | W4a | W7e | none (CARD, COPY vs LP, price dashboard) |
| 9 | W4b | W5d | none (CARD, COPY vs SP, LP) |
| 10 | W4c | W5e | none (CARD vs SAVE response file, LP, design routes) |
| 11 | W5f | W7f | none (design page vs `proxy.ts`, profile) |
| 12 | W5g | W6a | none (SAVE, COPY vs SPS, PRIV, persistence `index.ts`, restore runbook) |
| 13 | W5h | W6b | none (CARD vs PUB, `neon-preset-repository.ts`) |
| 14 | W6c | W7g | none (SAVE, COPY, `…/preset/route.ts`, `preset-save-client.ts` vs account classifiers) |
| 15 | W6d | W7h | none (LP, `judge-account-request.ts`, `account-log.ts`, staff preset writes and wire vs COPY, staff notes and status UI) |
| 16 | W6e | W8a | none (CARD, COPY, `use-staff-presets.ts` vs LP, projection, staff kitchen route) |
| 17 | W8b | — | optional |
| 18 | W9 | — | |

How a slot runs:
- Each pair runs in **two worktrees** from the same base (R2).
- The scribe runs after both commits of a slot.
- A wave that returns to its implementer frees its partner to close alone.
- Every pair was checked against §7.11's file lists. A wave whose list grows at dispatch is re-checked against its
  partner before it starts.
- *Added 2026-11-16 (W6 re-plan).* A new bucket also touches `judge-account-request.ts` and `account-log.ts` (W2b,
  `b7fe4717`), so treat them as part of LP. No slot pairs two LP waves. W6a may move to an earlier slot once W5e has
  landed, if its partner touches neither SPS nor PRIV.

## 8. Risks

- **R-1. A hidden or deleted preset reaches Step 1.** Mitigations: P-5, A1-2, A2a-3, A6a-1.
- **R-2. Concurrent moves corrupt positions.** Mitigations: P-2's in-SQL check and A1b-3.
- **R-3. An edit publishes a kitchen the product would not propose.** Mitigations: ADR 0112 d4 at the update, A5e-*.
- **R-4. A grant widens past the rulings.** Mitigation: every column is named; no room column is ever granted.
- **R-5. Merge with the uncommitted M12.** Both touch STATUS, the milestones README, `docs/design/README.md`,
  `docs/design/mockups/` and ADR 0112. Whoever merges second re-runs the W0 copy check.
- **R-6. The update control appears for a customer.** Mitigations: the binding (P-11), `preset.manage`, the write
  token, and A5e-2.
- **R-7. The re-render of Lot 2 and Lot 3 shifts.** Mitigation: W0 item 3.
- **R-8. The exemption leaks to clients.** Mitigations: A7-2 to A7-5.
- **R-9. A stolen staff session.** It is bounded by the kept caps (T-1), the kitchens-list buckets (O-7), the new staff
  preset buckets (T-2), the audit log, and the 12-hour session.
- **R-10. Working copies accumulate** (`account_id` null; no client deletes them) [rev N7]. They are bounded by the
  working-copy bucket. **Trigger** (ADR 0118 form): when `preset_working_copies` passes 1,000 rows, or the designs
  retention job is built, a cleanup of working copies older than 30 days is planned.
- **R-11. A working copy on a shared browser** [W5d security review]. The claim takes every unclaimed row of the jar's
  visitor, working copies included, and sign-out keeps the visitor and write-token cookies. A customer who later uses
  that browser can open the copy (a hidden preset's document) and, on sign-in, claim it into their account. They cannot
  update the preset (`presetToUpdate` needs `preset.manage`). **Owner's choice:** accept it, or exclude bound designs
  from both claim statements (`and not exists (select 1 from preset_working_copies w where w.design_id = designs.id)`,
  needing a privilege check on the claim's role).

## 9. Verification method

- **Persistence:** fakes, plus the live suite on the allow-listed database (ADR 0006, ADR 0128), for every A1-*,
  A1b-*, A5a-*, A5c-* and A6a-* criterion. The concurrent-moves and concurrent-insert tests are live only.
- **Sabotage in both directions (R6)** for A1-2, A1b-5, A5e-1, A7-3 and A8a-1.
- **Routes:** a test per refusal. **UI:** DOM tests and Playwright (W9).
- **Visual:** captures compared to the repository's mockups.
- **Evidence:** quoted under `rtk proxy` (R9). No inferred figure (R4).

## 10. Owed by the scribe

- ADR 0112 pointer to ADR 0186; ADR 0174 note that O-L3-5 is recorded and widened.
- Pointers from every record ADR 0187 amends: ADR 0147, 0155, 0156, 0167, 0172 D7, 0173, 0178 and 0019.
- The `decisions/README.md` rows.
- The Lot 3 plan's L3-S10, L3-S11 and L3-U7 marked superseded; and P-L3-11's note, status and unhide bucket entries
  (`M8B-account-screens-lot3-plan.md:353`) superseded by ADR 0187 (T-1), as a dated pointer.
- O-11's answer.
- The design README notes listed in W0 item 2.

## 11. Not built here

- A restore screen for deleted presets.
- Lowering O-7's figures.
- Cleanup of working copies (R-10 trigger).
- The S4 and S7 v4 pages.

## 12. How the 2026-11-15 plan reviews were applied

| Finding | Disposition |
| --- | --- |
| Sec B1 (four controls deleted on a circular argument) | **Owner-ruled (T-1): the four are kept.** ADR 0187 rationale rewritten; residuals named |
| Sec S1 (exemption lookup without a deadline) | W7a: own deadline of 250 ms, no transient retry, deadline = not exempt; A7-3 tests the throw and the timeout |
| Sec S2 (interceptor turns a throwing lookup into a pass) | W7f: non-throwing read, refusal kept on any failure; the test named; ADR 0187 d4 notes the flood path |
| Sec S3 (reorder check unbuildable over HTTP batches) | P-2, P-3 rewritten as in-SQL batches; live concurrent test in W1b |
| Sec S4 (privilege test and runbook) | §3 and W1a, W5a, W5c, W6a: exact arms; the `:960` fix; "not `deploy.yml`"; all migrations and grants before the PR deploys |
| Sec S5 / logic S-1, S-10 (room and revision in SQL) | P-12a, P-12b; W5a, W5e |
| Sec S6 (client-written `presetId`) | **Option (a):** server working copy and binding (P-11; `0033`; W5c, W5d); the dialog names its target (P-15) |
| Sec N1 (changed-count deleted vs kept) | Reconciled: its network-block read is skipped for exempt sessions, not deleted (ADR 0187) |
| Sec N2 (read the session once) | W7a |
| Sec N3 (cookie shape check is inherited) | ADR 0187 says so |
| Sec N4 / logic S-2 (write token) | P-12; A5e-2 |
| Sec N5 (staff image CSP) | P-18; W2a |
| Sec N6 (leaked credential writes any revision) | ADR 0186 residual |
| Sec N7 / logic nit (working copies accumulate) | R-10 with its trigger |
| Sec N8 (citation `:286` vs `:292`) | ADR 0187 cites `:286-299` (the function and its call) |
| Sec W7a capability assertion | W7a item |
| Logic B-1 (W1b cannot land green) | `PRESET_AUDIT_ACTIONS` stays separate until W2c and W2d. The same check was then run for every other widened or narrowed union [run: grep]: `StaffAreaPage` (NAVT joins W3), `CAPABILITIES` (CAPT joins W7a), the deleted limiter purposes (their server, client and test files join W7d, W7e, W7g and W7h; new Light waves W7g and W7h remove the branches left unreachable). `PresetStatus` is not widened (hard delete, O-11 (b): no `deleted_at`) |
| Architect follow-up: unattended migrations | `0034` uses an added column, not a widened check, because the unattended screen refuses a dropped constraint (`migration-safety.ts:73-78`) |
| **Security re-check, 2026-11-15** | **Acceptance holds; F1–F10 applied** |
| F1 (0031 fails the screen) | Option (a) (coordinator): a bare column, a guarded DO check, a partial unique index; every renumber in two passes; A1-3 rewritten; A1-6 added; citations corrected (§3, W1a, W6a, ADR 0186 d1–d2) |
| F2 (a change can commit without its audit row) | Every preset write is gated on the live session in SQL, and closed by a count check that aborts the batch; never retried (P-2, P-3, P-19; A1b-4; ADR 0186 d5, d6, d11) |
| F3 (the exemption read retries and runs after the limiter) | W7a gains a no-retry session lookup (three persistence files), read before the limiter; existing reads untouched (A7a-2; ADR 0187 d2–d3) |
| F4 (the `PUT` gate) | W5e item 3 lists the gate in order; A5e-7 |
| F5 (other free strings in a customer's kitchen) | P-20 closes them; A8a-1 becomes a closed-set property with sabotage cases (ADR 0186 d13) |
| F6 (0187 residuals understated) | ADR 0187 *Residuals* names the unbounded growth of designs, Neon and the export, and the session read on every request with a well-formed cookie |
| F7 (staff list columns) | A2a-7 |
| F8 (privilege arms) | A5a-1, A6a-4; ADR 0186 d2 "never granted" |
| F9 (working-copy route) | W5d items 1–2 (`visitor.ts` joins); A5d-4, A5d-7 |
| F10 (nits) | §3 (no executable grant under O-11 (b)); P-12 computation order; ADR 0187's "W6d"; ADR 0186 residual on soft-deleted rows in the export |
| Architect follow-up: one live predicate | `PRESET_IS_LIVE_SQL` from W1b on; unchanged under hard delete (A1b-5) |
| Architect follow-up: customer cost of update mode | A5f-3: no binding query without `preset.manage` |
| Logic S-3 (save limiter on the existing POST; the PUT) | W5e note; W7c |
| Logic S-4 (W2b missing audit files) | Split into W2c (domain, store) and W2d (page, copy) |
| Logic S-5 (W5d missing files; first-paint flash) | P-15a; W5f lists the files; A5f-1 |
| Logic S-6 (hook arrives after the states that need it) | `use-staff-presets.ts` moved to W3 |
| Logic S-7 (orphan comments) | W1a (repository), W7c (routes) |
| Logic S-8 (screen 503s forever) | P-10: library bound plus list ceiling; delete exists (T-3) |
| Logic S-9 (cleared name) | P-12b; A5a-3 |
| Logic S-11 (no way back) | P-15 |
| **Owner O-11 (b), 2026-11-15; architect re-plan, 2026-11-16** | §3: no `0034`; the runbook-only `DELETE` grant; two privilege states. P-19: the delete carries `expectedOrder` and runs as a three-statement batch. §7.6: W6a–W6e. W6b loses its backup item and its wait on W6a. The old W6d splits into W6d (route and bucket) and W6e (dialog and card). W6c gains the update's 404 line. §7.10–§7.12. ADR 0186 d11 is rewritten under a dated note |
| Logic nits | 0187 waves fixed (W7a–W7f). A2a-1 names three handlers. §0 no longer says "editor reused as is". P-rows numbered in order. The exemption signature is fixed in W7a. `ACCOUNT_EMAIL_CHANGE_PER_ACCOUNT_DAY_FIGURE` listed as kept (O-8). `cornerDirection` compared (P-12a). One order constant (A2a-2). The meta-line rule (P-17). The `?v=` reason (W5b). `DEVELOPMENT-SPEC.md:333` cited (P-13) |
