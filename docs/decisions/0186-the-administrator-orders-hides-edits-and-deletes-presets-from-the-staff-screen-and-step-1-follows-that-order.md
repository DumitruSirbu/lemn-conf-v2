# ADR 0186 — The administrator orders, hides, edits and deletes presets from the staff screen, and Step 1 follows that order

Status: **Accepted** (2026-11-15). The owner accepted it in chat on 2026-11-15, conditional on the security-read fixes.
This revision applies them (M13 plan §12). **Security re-check 2026-11-15: acceptance holds; F1–F10 applied.**
**Decision 11's choice between soft and hard delete was owner question O-11.** *Dated note, 2026-11-15:* the owner
ruled **(b), hard delete** ("Should a deleted preset be restorable?" — "no"). Decision 11 below is still written for
(a) and is superseded where it differs: no `deleted_at` / `0034`; `DELETE` on `presets` is a runbook-only owner grant;
the row is removed in a batch that locks live rows in id order and renumbers null-first; the audit row keeps
`{presetId, from}` and the audit page names a removed preset only as "Preset". Decision 11 was rewritten for (b)
on 2026-11-16, with W6 re-planned (see decision 11).

Proposed 2026-11-14; revised 2026-11-15 for the owner's three sets of rulings and the two plan reviews.

- Date: 2026-11-14; revised and accepted 2026-11-15
- Type: Decision record (owner rulings O-L3-5, O-1 to O-10, T-3 to T-5; architect rulings)
- Milestone: M13 ([plan](../milestones/M13-staff-presets-screen.md))
- Number: provisional (ADRs 0182–0185 exist uncommitted in the primary checkout; W0 re-checks before commit).
- Companion: [ADR 0187](0187-staff-are-exempt-from-the-customer-limits-four-shared-resource-caps-stay-and-the-new-staff-preset-routes-have-their-own.md),
  which covers the limits.

**Evidence tiers:**
- **[doc]**: a record, quoted.
- **[src]**: source at `c48992e8`.
- **[mock]**: `docs/design/mockups/Presete administrare.dc.html`, by line.
- **[owner]**: relayed rulings.
- **[rev]**: a 2026-11-15 plan-review finding.
- **[inf]**: inference.

## Context

**O-L3-5 (2026-10-20), now recorded.** The owner ruled that the application may `UPDATE` only `status` and
`sort_position`, with a new position column, and that Step 1 follows the administrator's order: unordered presets
after, newest first (`M8B-account-screens-lot3-plan.md` §5.3) [doc].

That ruling reverses three things:
- `0011`'s "the owner hides a preset by hand … no `UPDATE`";
- ADR 0112 decision 1's `SELECT, INSERT` grant;
- ADR 0112 Amendment A decision 5's "newest first".

**The owner widened it on 2026-11-15 [owner]:**
- **O-1:** full 3D editing, saved in place; "Salvează ca preset" becomes "Actualizează presetul".
- **O-2, O-9:** the standard editor on every width. While it updates a preset it hides the price bar and "Cere oferta".
- **O-10:** "a preset is defined by its room"; the room never changes through an update. "Step one shouldn't be part
  of the preset update, only the second step."
- **T-3:** "I want to have a way to delete a preset." This supersedes O-L3-5's "no delete".
- **T-4:** "disable" is hide and show.
- **T-5:** a preset may be made from a customer's kitchen.

Copy-on-use (ADR 0131 §4; ADR 0112 Amendment A) makes all of this safe for customers. A kitchen started from a preset
is a copy, so a preset's later update or deletion never reaches it.

## Decision

**1. Position.** Migration `0031` uses only the shapes the unattended screen accepts [sec F1]: a bare added column
`sort_position integer`; a DO block guarded on `pg_constraint` adding `check (sort_position is null or sort_position >
0)`; and `create unique index if not exists … (sort_position) where sort_position is not null`. The index cannot be
deferred, so every renumber runs in two passes inside its batch (each new position +1000, then −1000), both conditional
on the order match. The 250-row ceiling keeps the two ranges apart.

*Dated note, 2026-11-15 (W1b review) [src].* The renumber is **null-first**, which departs from the "+offset" wording
above (and from `0031`'s header, whose bytes are frozen): the first pass sets the listed rows' `sort_position` to null,
which the partial index ignores and the check admits, and the second writes 1..n. An offset cannot be chosen safely: one
below n collides row by row on an index that cannot be deferred, and one derived from the table's largest position
overflows `integer` when a stray position sits near it, which fails every move. Null has no sum to overflow, so a stray
position anywhere is healed by the next move.

**2. Grants, column by column. Each is a runbook step the owner runs, preview first; never through `deploy.yml`.**

| Migration | Grant |
| --- | --- |
| `0031` | `UPDATE (status, sort_position)` |
| `0032` | `UPDATE (design_document, schema_version, typed_name, thumbnail, thumbnail_type, content_revision)` (adds `content_revision`) |
| `0033` | Table `preset_working_copies`: `SELECT`, and `INSERT (design_id, preset_id, created_by_account_id)` |
| `0034`, O-11 (a) | Adds `deleted_at timestamptz null`; grants `UPDATE (deleted_at)`. The status check is not touched: dropping a constraint is refused by the unattended screen (`migration-safety.ts:73-78`) |
| O-11 (b) | No `0034`. `DELETE` on `presets` is a runbook-only owner step: the screen refuses an executable `GRANT` [sec F10] |

*Dated note, 2026-11-15 (W5a reviews; owner ruling F5-1) [src].* `0032` also adds `finish jsonb` (nullable, a copy of the
generated name's finish, derived from the document; no backfill) with a guarded size and shape check
(`finish is null or finish::text ~ '^[{][^{}]{1,200}[}]$'`, **kept** by the security review: every other writable
column has a table bound, and the staff list reads this one for up to 250 rows; relaxing it later means dropping a
constraint, an owner-run step). The `0032` grant is therefore `UPDATE (design_document, schema_version, typed_name,
thumbnail, thumbnail_type, content_revision, finish)` and `INSERT (finish)`; never `INSERT (content_revision)`.
`INSERT (finish)` is granted with the column although the create route writes it only from W5b: it adds no power
beyond `UPDATE (finish)`, and the privilege test tells grant states apart only by column existence.
*The store compares the room columns only*; `cornerDirection` and any other room fact are the caller's to compare
(P-12a, W5e). Residuals a leaked application credential adds with `0032`: it can rewrite curated presets in place;
write a document whose room disagrees with the room columns (only the application's WHERE enforces agreement); set
`content_revision` to 2147483647, after which every edit is refused until a console fix; and write a small non-finish
object into `finish` (the list reader must parse each row with `FinishSchema` and degrade to "no finish"). The stored
finish is frozen at save: if a later build changes a material's default finish, the staff card and Step 1 disagree
until the next edit.

*Dated note, 2026-11-16 (W5b reviews; coordinator, provisional — owner to confirm).* The image route ignores `?v=`:
it stops an old picture beside a new listing, but a listing still cached at revision N whose card asks `?v=N` after an
edit gets the new picture beside the old name, for at most that listing's remaining 60 s. Accepted as within O-4's
"up to a minute"; refusing a stale `v` with 404 was not chosen. A migration that retires or renames a palette entry
makes a stored finish fail `FinishSchema` (the staff card then shows no finish while Step 1 shows the migrated one) —
the same "frozen at save" residual.


Never granted:
- an update of `id`, `created_at` or a room column (`shape`, `wall_a_mm`, `wall_b_mm`, `wall_c_mm`, `height_mm`);
- `TRUNCATE`;
- `INSERT (status, sort_position, content_revision, deleted_at)` [sec F8];
- any grant option, or anything to `PUBLIC`.

The privilege test asserts the exact sets after each migration [rev S4].

**3. Step 1's order is one exported SQL fragment:** `sort_position asc nulls last, created_at desc, id`.
- It is applied before the limit of 8.
- The staff list uses the same constant.
- A new preset sorts last (O-5). In a room with 8 or more positioned matches, it is not shown until it is moved up.

**4. A separate staff store and staff routes**, gated by `preset.manage`, each with its own per-account limit (ADR 0187
decision 5):

| Route | Method |
| --- | --- |
| `/api/staff/presets` | `GET` |
| `/api/staff/presets/{id}/image` | `GET` |
| `/api/staff/presets/{id}/visibility` | `POST` |
| `/api/staff/presets/{id}/position` | `POST` |
| `/api/staff/presets/{id}/working-copy` | `POST` |
| `/api/staff/presets/{id}/delete` | `POST` |

The public `PresetRepository` predicates stay untouched. The staff image copies the public route's headers and closed
type check, except `Cache-Control: private, no-store`. The proxy gives it the same closed image CSP [rev N5].

**5. Audit, written in the same batch as the change, failing closed [sec F2].** Every preset write's update is gated
on the actor's **live session in SQL**, as the audit store's contract requires (`neon-staff-audit-store.ts:147-190`).
The batch ends with `select 1 / (case when (select count(*) from changed) = (select count(*) from inserted) then 1 else
0 end)`, so a change whose audit row did not land aborts the batch. A batch is never retried
(`neon-staff-kitchen-actions-store.ts:101-103`). A session revoked between admission and the batch changes nothing.

| Action | Detail |
| --- | --- |
| `preset-hidden`, `preset-shown`, `preset-edited` | `{presetId}` |
| `preset-moved` | `{presetId, from, to}` |
| `preset-deleted` | `{presetId, from}` |

- The preset id is in `detail`, never in `design_id`. Names are resolved when the audit page reads.
- A request that changes nothing writes no row.
- `PRESET_AUDIT_ACTIONS` joins the closed list only together with its labels [rev B-1].

**6. Moves and visibility are decided in SQL [rev S3].** The Neon staff stores send `sql.transaction([...])` batches,
with no application code between statements.
- **A move:**
  - locks every live row `order by id`;
  - compares the current order with the client's `expectedOrder` inside the batch;
  - renumbers by the explicit id list (two passes, decision 1; null-first, see its dated note) and inserts the audit
    row only on a match, under decision 5's gate;
  - zero rows returned means `409 PRESET_ORDER_CHANGED`.
- **Visibility:** `with changed as (update … where status <> $new and <live predicate> returning …) insert … select
  … from changed`.

**7. Editing a preset.**

*Working copy [rev S6 (a)].*
- "Editează în 3D" calls `POST /api/staff/presets/{id}/working-copy`.
- The server loads the stored row and mints a private design from the stored document **as is**. The room is therefore
  the preset's own, with no Step 1 screen and no adapter (O-10).
- The server sets that design's write-token and visitor cookies, as the mint does, and records the binding
  `design_id → preset_id` (`0033`).
- The card then opens `/[locale]/d/{id}`.
- The design's client-written `presetId` decides nothing.

*The button.* `GET /api/designs/{id}` answers `presetToUpdate: {id, typedName?, position, contentRevision,
thumbnailUrl} | null`. It is computed only after `holdsWriteToken` and `preset.manage` both hold [sec F10]. It is non-null
only when **all** of these hold:
- the request holds the design's write token [rev N4];
- the session holds `preset.manage`;
- a binding names a preset that is not deleted;
- the migrated rooms are equal, whole, `cornerDirection` included.

When it is set, "Salvează ca preset" becomes "Actualizează presetul". The design page reads the session and the binding
on the server, so update-mode chrome is right from the first paint [rev S-5].

*The update.* `PUT /api/designs/{id}/preset`. Its gate, in order [sec F4]:
1. the cross-site guard;
2. the write token **and** the visitor (as `POST` does);
3. `preset.manage` on a confirmed address;
4. a live binding;
5. the stored revision against the body's;
6. an equal room.

Each refusal answers `designNotFoundResponse` byte for byte (ADR 0114 G5). The target comes from the binding, never the
body. The server snapshots
the **stored** design and re-runs:
- ADR 0112 decision 4;
- the size bounds;
- the image check.

One batch then updates the content columns. Its `WHERE` names the room columns and `content_revision = $expected`, and
the update increments the revision [rev S5]. Zero rows means `409 PRESET_CHANGED` or `409 PRESET_ROOM_DIFFERS`. A
cleared name writes `NULL` [rev S-9]. The batch writes `preset-edited`. The public image URL carries `?v={revision}`.

*Update mode in the editor (owner O-9; architect, reading O-10).* It shows:
- no price bar, no "Cere oferta", no Step 1 link;
- "‹ Presete" to `/{locale}/staff/presets`;
- the badge "Editezi un preset";
- the dialog naming `#n`, the name and the thumbnail;
- S5J's saved line [rev S-11].

**8. Navigation.** "Presete" sits in the Catalog group after "Setări implicite" (v4).

**9. S5H's staff-frame editor and S5J's return are not built** (owner, O-2 and O-9). S5H's cabinet column is the kind
of "list of cabinets" side panel that was "built and rejected" (`DEVELOPMENT-SPEC.md:333`).

**10. Two bounds [rev S-8].**
- At most **200 live presets**. The insert's own statement enforces it, and a full library refuses with `409
  PRESET_LIBRARY_FULL`.
- The staff list serves at most **250 rows**; beyond that it answers 503 and logs.
- Both figures are provisional.

**11. Delete (owner T-3; O-11 ruled (b), hard delete, 2026-11-15).**

*Dated note, 2026-11-16 (architect, re-planned for O-11 (b)).* This decision replaces its text of 2026-11-15, which
was written for the recommended (a). That text had:
- a `deleted_at` column (`0034`) with `UPDATE (deleted_at)`;
- a deleted preset set `hidden` and unplaced;
- the live predicate narrowed to `deleted_at is null`;
- backups carrying `deleted_at`, and "a restore needs `0034`";
- a console step to bring a preset back.

None of it is built. Decision 2's `0034` row, and `deleted_at` in its *Never granted* list, describe that option,
which was not taken.

- **The grant.** There is no `0034`.
  - `GRANT DELETE ON TABLE public.presets TO app_designs` is an owner-run runbook step, preview first. It is never an
    executable `GRANT` in a migration: the unattended screen refuses one [sec F10].
  - It is table-wide. Nothing else is granted: no `TRUNCATE`, and nothing on `preset_working_copies`.
  - No schema change marks it, so the privilege test reads its state from the catalog, in two states: exactly `SELECT`,
    or exactly `DELETE, SELECT`.
- **The live predicate stays `status in ('published','hidden')`.** With the status check every row is live, and a
  deleted preset is absent.
- **One batch, sent once, as a move [rev S3, sec F2].** The request names the preset and the full order the screen shows
  (`expectedOrder`, at most 250 ids). The batch:
  1. locks every live row `order by id`;
  2. compares the live order with `expectedOrder` in SQL. Only on a match does it delete the one row by id, set the
     remaining rows' `sort_position` to null, and write `preset-deleted {presetId, from}`, where `from` is the
     preset's `#n` in that order. Decision 5's session gate and count check apply;
  3. writes 1..n−1 to the remaining rows, gated on this transaction's own audit row (decision 1's null-first
     renumber).

  The outcomes, judged after the session in this order: a preset that is not there (404); an order that changed (409,
  `order-changed`); deleted. As after a move, every remaining preset is then placed, unplaced ones included, in the
  order shown. A preset saved later is still unplaced and sorts last (O-5).
- **Why the request carries the order.** The null-first renumber needs the target order as a bound value. Once the
  first pass has cleared the positions, SQL can no longer rebuild that order, and a batch's statements share no value.
  The order also makes `from` the `#n` the administrator confirmed.
- **Where a deleted preset goes.** It is in no route, public or staff, and it frees a slot under decision 10's bound.
- **Its working copies.** A working copy bound to it answers `presetToUpdate: null` and shows "Salvează ca preset". Its
  binding row stays, inert: the role holds no `DELETE` on `preset_working_copies`.
- **Customer kitchens** are untouched: their `presetId` is informational.
- **The image** is the row's `bytea`, so there is no blob to clean.
- **There is no restore in the application.**
  - Each nightly export taken before the delete keeps the row for its retention: 14 days, at most 30 files, production
    only.
  - An owner-run restore of an export re-inserts every preset deleted since that export.
  - The audit page names a deleted preset only as "Preset": the wire carries no preset id.
- **The confirm dialog follows the S3E / S5I pattern.**
  - Focus starts on "Anulează", with "Șterge presetul" second and red; Esc closes it.
  - It names `#n` and the name, and shows the thumbnail. It says the deletion is final and offers no undo.
  - Any live preset may be deleted, visible or hidden. Hiding is not a required first step; the dialog names "Ascunde"
    as the reversible option.
  - The mockup draws no delete (S5B `:318` reads "Nu există „Șterge”"). This is a recorded addition.

**12. Disable is hide and show (owner T-4).** No new control.

**13. A preset from a customer's kitchen (owner T-5; optional).**
- Administrator-only (`preset.create`), from the version the staff 3D page shows.
- A domain projection:
  - re-keys every instance identifier (they are free strings, `design.ts:37`);
  - closes every other free string [sec F5]: `depthFromBuildId` (`design.ts:96-105`) is kept only if the catalogue holds
    it, else dropped. The material and hardware tier ids (`design.ts:160-172`) are kept only if the active book holds
    them, else reset to the defaults;
  - nulls `presetId` and sets the timestamps to now;
  - reads none of the design's `name`, account, visitor, token, request, notes or contact.
- The typed name starts empty. The image is captured from the scene (ADR 0112 decision 6).
- It goes through `record()`, so the creation cap (kept, ADR 0187) and the library bound apply.
- *W8a (2026-11-16, coordinator, provisional):* the insert and its `preset-made-from-kitchen` audit row are one batch
  on the staff preset store, gated on the live session (P-L3-3, F2); an earlier ruling that accepted two writes was
  withdrawn after QA showed the unaudited row would be a published preset.
- *W8a security review residuals (2026-11-17), named, not mitigated:*
  - two saves at 199 live presets can both pass the library bound (inherited from W6b, P-10);
  - the batch re-checks the live session, not the role: an administrator demoted mid-request completes one save;
  - a refusal after the kitchen read (a 422 with a finding code) writes no audit row; P-L3-3 covers 200s only;
  - the customer's layout and colours become a published preset with no consent recorded (owner ruling T-5); the
    preset outlives the kitchen and the account; numbers and `#rrggbb` values are a narrow covert channel, and the
    administrator's look at the preview is the control;
  - the image is the administrator's own upload, checked only as PNG or JPEG (as the customer's save);
  - every save past the projection spends a creation-cap token, a full library included;
  - the grants this statement needs are held already, but the privilege test has not run on preview or production
    (the W9 PR gate).

**14. Meta line.** The card's meta line names the product shape only, with every wall that shape has (a U shows three).
v4's "Cu insulă" sample is not a product shape.

## Alternatives considered

- **Widen `PresetRepository`.** Rejected (CG-L3-10).
- **A move as read-then-write in application code.** Rejected [rev S3].
- **Mint the working copy in the client and trust `design.presetId`.** Rejected [rev S6]: on a shared machine a
  customer's kitchen could overwrite a preset.
- **Compare the room as JSON in SQL.** Rejected: a schema migration adding a room key would refuse a true match.
  Instead, the columns are compared in SQL and the whole room in the domain.
- **Soft delete (O-11 (a)).** It was the architect's recommendation: a slip is recoverable, and the role never gains
  `DELETE` on presets. The owner rejected it on 2026-11-15, ruling (b). *Dated note, 2026-11-16:* this line replaces the
  line of 2026-11-15, which listed hard delete as the rejected option.
- **A delete by id alone, with no order** (2026-11-16). Rejected. The null-first renumber would have no bound order to
  write. A single statement cannot both clear and settle positions under a unique index that cannot be deferred.
- **Hide before delete** (2026-11-16). Rejected: it adds a step, and the confirm dialog is already the guard.
- **S5H as drawn on desktop.** Rejected by the owner (O-9).
- **No library bound.** Rejected [rev S-8]: past the list ceiling the screen would 503 with no way to delete.

## Consequences and residuals

- The `0011` header, the repository comment and the public route comments are repointed (W1a, W7c). `0011`'s bytes stay
  frozen.
- Backups carry `sort_position` and `content_revision`. *Dated note, 2026-11-16 (O-11 (b)):* there is no `deleted_at`.
  A deleted preset is absent from every export taken after its deletion.
- **A leaked application credential [inf, rev N6]:**
  - *Dated note, 2026-11-15 (W5c security review):* with `0033` it can also bind any design to any live preset under any
    account id, so a design whose write token an administrator holds offers "Actualizează presetul"; dominated by
    rewriting the preset directly. A restore of the presets export does not touch `preset_working_copies`: a preset
    restored under its old id (e.g. after a hard delete) is joined again by its earlier working copies, which return to
    update mode (still gated by `preset.manage`, the revision and the room).
  - can hide, reorder or rewrite any preset. *Dated note, 2026-11-16 (O-11 (b)):* once decision 11's grant is issued,
    it can also **delete every preset in one statement**. The previous wording, "soft-delete", described the option
    not taken. Recovery is then one of two:
    - the nightly export: up to a day stale, kept 14 days, production only, never preview;
    - Neon's 6-hour point-in-time restore;
  - can write any `content_revision`;
  - can forge an audit row without a session (ADR 0173 F2).

  ADR 0112 decision 4 is code, not a table check.
- **Soft-deleted rows stay in the nightly preset export** (each up to 4 MiB of document and 512 KiB of image). They are
  bounded by the kept creation cap [sec F10]. *Superseded 2026-11-16 by O-11 (b):* there are no soft-deleted rows. A
  deleted preset stays only in exports taken before its deletion, for their retention.
- **A delete cannot be undone in the application** (O-11 (b), 2026-11-16). The confirm dialog is the guard. Recovery is
  the owner's alone: an owner-run restore of an export re-inserts every preset deleted since it, and gives that
  preset's earlier working copies update mode again (see the W5c note above).
- **The privilege test cannot tell a lost `DELETE` grant from one not yet issued** (2026-11-16). No schema change marks
  it. The delete fails closed: 42501 becomes `unavailable`, then 503, and nothing is deleted. The runbook's probes
  before and after the grant, and the batch arm quoted as run, are the proof.
- **Working copies accumulate.** They have no account, and no client deletes them [rev N7]. The working-copy bucket
  bounds them. Trigger for a cleanup: 1,000 bindings, or the designs retention job.
- **Owner-accepted (O-4):** hide, save and delete reach Step 1 after up to 60 s.
- **An administrator's own Step 1 kitchen** started from a preset is never bound, so it always shows "Salvează ca
  preset".
- **The 200-live library bound is enforced at insert, not by the table** [src, W1b review]. Past 250 live rows the list
  answers too-many and every move answers order-changed, and nothing in the application recovers from it.

- **A stolen administrator session can empty the library** [W6a security review, 2026-11-16; corrected by the W6d
  security review]. The hourly bucket is a fixed UTC clock hour, so 60 at hh:59 and 60 at hh+1:00 are both allowed: a
  200-preset library goes in about 2 h, 120 of them in the first two minutes, and each extra administrator account
  multiplies it. Nothing alerts anyone (the daily digest does not mention presets). **Mitigated by owner ruling
  (2026-11-16):** the delete bucket is 10 per fixed UTC hour (it was 60) and a second bucket allows 30 per UTC day, per
  account; a drain of 200 now takes about 7 days per account (20 in the first two minutes across an hour boundary). Every delete is audited, none can be undone in the application; recovery is Neon's 6-hour PITR or the
  14-day export (preview has none). The figures are one constant each.
- **A delete is not erasure** [W6a security review]. The document survives in every working copy minted from it (and
  the nightly designs export), in every customer kitchen started from it, in `backups/presets/` for up to 14 days and
  in PITR for 6 hours. Its binding rows and its audit rows (with the actor's account) stay, under ADR 0173's open
  retention question.

## Decision-record sweep

| Record | What it says | How it is settled |
| --- | --- | --- |
| ADR 0112 d1, Am. A d1, d5 (Accepted) | `SELECT, INSERT`; newest first | Superseded by the owner (decisions 2, 3) |
| ADR 0112 d2, d3, d4, d6 | The server decides; snapshot; refusals; capture | Kept (decisions 7, 13) |
| ADR 0174 O-L3-5 | Status and position only; no delete | Recorded here; widened by the owner (O-1, T-3) |
| ADR 0131 §4 | Copy-on-use; the administrator updates | Followed |
| ADR 0104 d1 | Mockups are the chrome specification | S5H and S5J departed from (owner); the delete dialog is an undrawn addition |
| ADR 0173 (Proposed) | Audit in the batch; a separate store | Followed |
| ADR 0167 *Outcomes* items 6, 8 | 128 KiB listing bound; creation cap | Kept |
| ADR 0172 D7 | `preset.manage`, `preset.create` | Followed |
| ADR 0147, 0156, 0187 | Limits | ADR 0187 |

## Dated note — 2026-12-12: the preset-route buckets count per organization (M18 W1b; the scribe; the earlier text is not edited)

The preset routes' buckets count per organization, and each figure is the global default an override may replace
([ADR 0197](0197-the-platform-is-one-shared-schema-of-organizations-isolated-by-row-level-security-org-1-is-the-consumer-platform-and-lemnaria-is-its-own-organization.md)
d13; table, row 0186) [doc-quoted]. As built: the digest leads with the organization and the figure is read through
`effectiveFigureOf(policy, organization)` [doc-quoted: [M18 plan](../milestones/done/M18-multi-tenant-foundation.md) §5.2,
§6 W1b; commit `cd7fffb1`; the scribe ran nothing]. The preset-creation cap is one of the four caps
[ADR 0187](0187-staff-are-exempt-from-the-customer-limits-four-shared-resource-caps-stay-and-the-new-staff-preset-routes-have-their-own.md)
amends today. *"`sort_position` unique per organization"* is W6b's amendment, not this note.
