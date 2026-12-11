# M14 — Translations management: edit both languages in the panel, live on „Publică"

Dated status, 2026-12-11: shipped to main (PR #19, 2026-12-01); archived. The status line below is historical. Open items carried to `docs/backlog/open.md`.

Status: **Built and gated; in review, pending merge to main** (2026-11-30; tip `d5030531`; what ran and what did not:
[`../STATUS.md`](../../STATUS.md), M14 entry; what shipped and the deviations: ADR 0188, *Final state*). **Not archived:
it moves to `done/` only once merged.** The next line is the plan's earlier state, kept as history. Status then:
**Planned**, revision 2 (2026-11-30, architect). Revision 1 (2026-11-29, commit `d10af67b`) is superseded
whole: its approval workflow, its six-screen design (T1–T6) and its paired, per-wave-reviewed schedule are gone. Git
holds it.

**Nothing is dispatchable until W0 is done:**
- [ADR 0188](../../decisions/0188-translations-are-edited-for-every-language-in-the-administration-panel-and-go-live-on-publish-as-an-overlay-over-the-deployed-files.md)
  has had its security read and is accepted;
- the owner has answered the two questions in §10.2, or let their defaults stand.

- **Branch:** `claude/m14-translations`, cut from `origin/main` at `05691d2c` (the PR #18 merge, M13 included)
  [run: `git log`].
- **Numbering, re-checked 2026-11-30** [run: `git ls-tree` on `origin/main` and on every local and remote-tracking
  ref, as last fetched; no `git fetch` was run]:
  - `origin/main` holds migrations up to `0033`, ADRs up to `0187`, and milestones up to M13;
  - `0034`, `0035`, ADR `0188` and M14 appear on no ref except this branch and its own earlier copy
    (`claude/presets-admin-panel-54e212`, which carried revision 1);
  - W0 re-runs the check after a `git fetch`, before the commit.
- **Design:** `docs/design/mockups/Traduceri.dc.html`, the lean revision 3 (committed `762b7aab`), and what it was
  asked for: `docs/design/claude-design-prompt-translations-v3-lean.md`. It supersedes
  `docs/design/claude-design-brief-translations.md` (T1–T6) and the revision-2 prompt.
- **Source:** cited at `762b7aab`.
- **Security read (W0 item 4), 2026-11-30:** findings B1–B3 (blocking W1), S1–S9 and notes N1–N7, N9 are written into
  the waves below, each tagged `[sec B1]` etc. ADR 0188, *Revision, 2026-11-30 (security read)*, records them. Nothing under `apps/` or `packages/` changed since `65a27f58`, where revision 1
  read it [run: `git diff --stat 65a27f58 762b7aab -- apps packages` is empty], so revision 1's `[src]` line numbers
  still hold.

## Owner summary (plain words)

- **What you get.** One page, „Traduceri", for administrators only.
  - Every text of the site and its e-mails, Romanian and Russian side by side. **Both are editable.**
  - Short texts are edited right in the list. Long texts, plurals and e-mails open a side panel.
  - The names and descriptions of items you created in Catalog are here too („Catalog" filter), in both languages.
  - Press **„Publică (N)"**: the very next page anyone opens shows the new text. No developer, no deploy.
  - **„Versiuni"** lists every publish. „Restaurează în modificări" puts an old version back as unpublished edits; you
    then publish it, or not.
- **The four statuses, and nothing else:**
  - no badge — the same as the live site;
  - **Nepublicat** — you changed it and have not published yet;
  - **De revizuit** — either the developer changed the text in the files after your edit (you see the old and new file
    text side by side and choose „Păstrez editarea mea" or „Folosesc textul din fișiere"), or the other language of
    the same text was edited and this one may need the same change;
  - **Lipsă** — no Russian text yet (only items you created in Catalog can be in this state).
- **Starting point.** Today's texts stay exactly as they are and are **version 1**. Nothing needs approving.
- **What you cannot change.** Words only. Values the site fills in (`{price}`, a count) are locked chips. Plurals get
  one field per form. A missing or extra chip blocks saving.
- **The files in git stay the safety net.** If the database is down, the site shows the file text. A page never breaks
  because of a translation.
- **Git catches up when the developer wants:** `pnpm translations:pull <environment>`. Nothing live waits for it.
- **How it is built (your ruling of 2026-11-30):** a few big steps, one after another, each proved by its own checks;
  the full testing, the review and the audit happen once, at the end. Faster, at the price that a mistake found at the
  end costs some rework (§7).

## Evidence tiers

- **[owner]** The owner's rulings, relayed by the coordinator (2026-11-29 and 2026-11-30, chat). Not verbatim.
- **[doc]** A repository record, cited `file:line` or by section.
- **[src]** Source at `762b7aab`, cited `file:line`. For an installed package, the version is named.
- **[run]** A command the architect ran: `git`, `grep`, a Node script over the catalogues. **No test, gate, build or
  browser was run.**
- **[build]** `apps/web/.next/prerender-manifest.json`, written 2026-11-29 16:52 by a build the architect did not run
  (revision 1's reading; no source changed since).
- **[inf]** Inference, with what would falsify it. **§2.8 lists the ones a wave must verify before relying on them.**

## 0. Goal, scope, non-goals

**Goal.** An administrator edits the Romanian and Russian text of every message, and of every Catalog-created item, and
publishes it; it is live on the next request with no deploy. The JSON files in git stay the typed baseline and the
fallback. A developer brings git up to date when they choose.

**In scope** (the four screens of the lean design, and what they need):
1. **Texte**, the one page: language switch, search, „Grup", status filter with counts, source filter; rows with both
   languages editable inline; status badges; the „⋯" menu; the Romanian/Russian edit warning; the „De revizuit"
   side-by-side block; keyboard; the states (loading, nothing to publish, save error, blocking placeholder error,
   empty filter, no search result); the 403.
2. **Editare text**, the side panel: locked chips, one field per plural form, select branches, the account e-mails'
   fields with a preview, „Salvează", „Revino la textul din fișiere", „Următorul text →".
3. **Publicare**, a dialog. 4. **Versiuni**, a dialog with „Restaurează în modificări".
5. The storage, version 1, the live loader, every server reader, Catalog-created rows (O-4), the copy-lock retirement,
   the pull command and the backup.

**Non-goals** (each ruled out by the owner or the lean design):
- an approval workflow of any kind (Ciornă, Aprobat, „Aprobă", bulk approve);
- a third language, „Adaugă limbă", language states, a languages landing page, progress bars (O-3);
- the „Nou" marker and its notice (O-8); row flags („Identic cu româna", „Mult mai lung");
- per-text history (a version's whole content is the history unit);
- separate Catalog or Publicare pages; mobile frames (the design is desktop 1440 × 900 only [doc: v3 prompt]);
- automatic git sync (O-5); word-level checks (O-13).

## 1. What the owner asked [owner]

| Date | Ruling | Where it lands |
| --- | --- | --- |
| 2026-11-29 | Every language editable, Romanian included; live on „Publică" with no PR and no deploy; git sync never blocks and the live system never depends on it; simplest version | ADR 0188 D1, D3, D9, D10 |
| 2026-11-29 | O-1 to O-13 answered (§10) | §10 |
| 2026-11-30 | **No approval workflow.** Exactly four statuses | ADR 0188 R1; §4 |
| 2026-11-30 | „De revizuit" shows the previous and the new file text side by side → each edit stores the **file text it was written against** | ADR 0188 R2; W2 |
| 2026-11-30 | Initial state: today's texts are **version 1**, published by the seeding step | ADR 0188 R4; W2 |
| 2026-11-30 | The lean design, one page (§0) | W5 |
| 2026-11-30 | **Delivery:** few big waves, one at a time, each with only its proving gates; QA, review, full gates and the test audit batched once at the end | ADR 0188 R8; §7 |

## 2. What the code does today

### 2.1 Every place that reads translations [src, run]

| Reader | What it does | After M14 |
| --- | --- | --- |
| `apps/web/src/i18n/request.ts:16-25, 35, 42-44` | The one request loader: dynamic `import()` of each JSON, then the pseudo-locale transform | Becomes `loadEffectiveMessages` (W3) |
| `apps/web/src/app/[locale]/layout.tsx:51` | `<NextIntlClientProvider>` with no `messages` prop; next-intl passes `await getMessages()` (`next-intl@4.14.2`, `NextIntlClientProviderServer.js:23`) | Sees the merge through the request config |
| `apps/web/src/i18n/content.ts`, `use-content.ts:44-49`, `staff-audit-dashboard-copy.ts` | Resolvers over a translator | Transparent |
| `src/lib/server/mail/account-mail-messages.ts:11-12, 99-102, 120-131, 274-281` | `buildAccountMail` (pure) builds a translator over the imported JSON; called from `queue-account-mail.ts` | W3: callers pass the merged messages; it stays pure |
| `src/lib/server/contact/contact-production-ports.ts:17, 175-183` | The shop's lead notice, **always Romanian**, over imported `ro.json` | W3 |
| `src/lib/server/mail/staff-change-digest.ts:26, 50-56` | The digest's words, over imported `ro.json` | W3 |
| `src/price-dashboard/accessory-source.ts:8, 35-38`, `romanian-cabinet-names.ts:8, 15-18` | Module-scope translators over `ro.json`, server-only | W3: built per call |
| `src/lib/server/rate-limit/page-limit-response.ts:13-26` | The proxy's 429 page, two leaves at module scope | **Stays file-only** (O-6; ADR 0187 d4) |

- The six server modules each begin `import "server-only"`; **no client module imports a catalogue** [run, src].
- Client components resolve copy through the provider, e.g. book text in `kitchen-defaults-rows.tsx:82, 103` (`"use
  client"`). So Catalog-row texts must travel **inside** the merged messages (W6).
- 287 test files import a catalogue JSON [run, revision 1]. They keep reading the files, in file-only mode (W3).

### 2.2 Static routes that render copy [build, src]

None. The prerender manifest lists only `/_global-error` and `/_not-found` (Next's English defaults, rewritten to the
`[locale]` catch-all by `next.config.ts:33-41`). 28 of 40 `[locale]` pages call `await connection()`. No
`revalidateTag`, `unstable_cache` or `"use cache"` in `src` [run]. So a publish invalidates nothing. **W3 re-checks
against a fresh build** (§2.8).

### 2.3 Catalogue gates, and which survive

| Gate | Where | After M14 |
| --- | --- | --- |
| Same key set, no blank leaf | `tests/i18n/catalogue-parity.test.ts:87-92` | Survives |
| ICU argument/branch parity, 18 listed `#`/skeleton divergences | `catalogue-parity.test.ts:35-68, 94-123` | Survives; its signature reader moves to production and drives admission (W1) |
| Each locale's own CLDR plural categories | `catalogue-parity.test.ts:129-140` | Survives; applied at save |
| The Romanian copy lock | `tests/i18n/romanian-copy-lock.test.ts`, `tests/support/approved-romanian-messages.ts` | **Retired** (W1) |
| Declaration freshness | `tests/i18n/ro-declaration.test.ts:30-42`; `request.test.ts:50-70` | Survives, unconditional (`request.test.ts:54`'s early `return` goes) |
| Golden output, 588 fixtures | `tests/i18n/golden-output.test.ts:320-343` | Survives without the lock precondition |
| Pseudo-locale stress | `pseudo-locale.test.ts`; `src/i18n/pseudo-locale.ts:58-63` | Survives, after the merge |
| No Romanian outside `src/messages` | `eslint.config.mjs:7-29, 519-542` | Survives |

**Copy-lock references: 17 test files plus the lock** [run 2026-11-30: `git grep -l` gives 18 paths]:
- the lock test `romanian-copy-lock.test.ts`;
- `golden-output.test.ts`, `request.test.ts` (`isRomanianCopyApproved`);
- 10 that read `APPROVED_ROMANIAN_MESSAGES`: `account/session/account-control-staff-menu-order.adversarial.test.ts`,
  `e2e/contact-requests.e2e.spec.ts`, `e2e/qa-8d-review-arrival.adversarial.e2e.spec.ts`,
  `e2e/qa-8d-review-save-wait.adversarial.e2e.spec.ts`, `e2e/qa-8d-review-scene.adversarial.e2e.spec.ts`,
  `e2e/qa-8g-leave-while-waiting.adversarial.e2e.spec.ts`, `e2e/save-limit-paused.e2e.spec.ts`,
  `e2e/support/qa-m7c-c1-s3-back.ts`, `room/qa-7d5b-sw-dishwasher-row.adversarial.test.ts`,
  `staff/qa-m13-w3-menu.adversarial.dom.test.ts`;
- 4 in comments only: `app/configurator/configure/preset-dialog-wording.w6c.qa.test.ts`,
  `price/starting-price.adversarial.test.ts`, `scene/overflow-warning.test.ts`, `settings/global-settings-model.test.ts`.

### 2.4 Catalog-created rows (M10)

- A created row carries authored Romanian `name` and optional `description`, **no `nameKey`** and no Russian
  (`packages/configurator-domain/src/pricing/price-book.ts:107-119, 164-210`; ADR 0178 A-21) [src].
- `resolveBookText(translate, authored, key)` returns the authored word when `key` is absent, and its literal-arm switch
  returns `undefined` → authored for an unknown key (`apps/web/src/i18n/content.ts:129-175`) [src].
- `bookText` / `resolveBookText` has **about 20 call sites** across the price dashboard and the customer surfaces [run:
  `grep "bookText(\|resolveBookText("`].
- **Today a created accessory, hardware or material is renamed in Catalog** (`accessory-edit.tsx:179-219`,
  `created-name-field.tsx`, `use-created-row-name-editing.ts`) [src]. O-4 moves that text editing to Traduceri (W6).

### 2.5 Roles, audit, limits, migrations [src, doc]

- **Capability.** `translation.edit` exists (`packages/configurator-domain/src/account/capabilities.ts:18`); only the
  administrator holds it (`:56-59`). No capability edit.
- **Audit.** `DASHBOARD_AUDIT_ACTIONS` (`packages/configurator-domain/src/staff/dashboard-audit-action.ts:38-48`);
  details are closed codes and ids, never text (`:29-31`, shape `:229`). The audit page shows the acting account by its
  e-mail (`apps/web/src/staff/staff-audit-rows.tsx:82-84`); that is the precedent for „Cine".
- **Limits.** ADR 0187 d5: per-account buckets that fail closed (`limit-policy.ts:595-659`).
- **Migrations.** `0023`/`0024` are the shape (append-only versions; seeded singleton draft). The unattended screen
  accepts `insert into … values (…) [on conflict … do nothing]` whose value list holds **no parentheses**
  (`packages/persistence/src/migration-safety.ts:32-39`), so a literal `'{}'` seed passes and a `now()` would not.
  The price book's version 1 is written by an owner-run seed command (`packages/persistence/src/seed-price-book.ts`),
  and `0023`'s residual cross-check already exempts the first version from having an audit row (`0023:33-38`).
- **Grants** are owner-run runbook statements, never migration lines
  (`docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md:1792-1794`).

### 2.6 The catalogue's shape [run]

| Measure | ro | ru |
| --- | --- | --- |
| leaves / namespaces | 1,738 / 61 | 1,738 / 61 |
| with an argument or structure | 342 | 342 |
| plural / select / rich-text tags | 50 / 2 / 12 | 50 / 2 / 12 |
| nested plural or select | 0 | 0 |
| longer than 140 characters or multi-line | 102 | 109 |
| longest leaf | 441 | 595 (`claimDialog.question`) |
| file bytes | 130,077 | 182,879 |

All 3,476 leaf texts total 226,338 bytes as JSON strings [run, 2026-11-30]. Both files are exactly
`JSON.stringify(catalogue, null, 2) + "\n"` [run, revision 1].

### 2.7 The e-mails, and the mockup's sample rows [run, src]

- **Account e-mails** are nine subtrees `accountMail.<mail>`, each `{subject, intro, action?, note}`: `confirmEmail`,
  `alreadyRegistered`, `resetPassword`, `passwordChanged`, `emailChange`, `emailChangeAddressInUse`, `emailChanged`,
  `emailChangeReverted`, `emailChangeRequested` [run]. They go out in the customer's locale through `buildAccountMail`.
  **These are the design's „E-mail · 4 câmpuri" rows**, with the preview.
- **The lead notice** (`leadNotice`, 34 leaves) and the staff digest are composed **in Romanian only** (§2.1). They are
  ordinary rows (one per leaf), with no preview: the design's preview example (`leadNotice.newProject`, a Russian
  preview of the shop's notice) has no counterpart in the code.
- **The mockup's sample keys are illustrative.** `leadNotice.newProject`, `rejection.CORNER_BLOCKED`, `reviewScreen.title`,
  `accountKitchens.empty` and `room.addWall` do not exist; `reviewScreen.callToAction` is „Cere oferta" and
  `room.title` „Cameră" in the file [run]. Implementers and QA use real keys; the mockup gives layout, states and copy
  of the panel itself.

### 2.8 Inferences a wave must verify before relying on them

| Inference | Verified by | How |
| --- | --- | --- |
| `connection()` inside the next-intl request config opts every `[locale]` route out of prerendering on Next 16.4.6, without error | **W3 item 3** | Read `node_modules/next/dist/server/request/connection.js` (exists, `:20` [run]) and cite `file:line`; then a fresh `next build` whose prerender manifest lists no `[locale]` route |
| No `[locale]` route is static today | **W3 item 3** | The same fresh build; revision 1's reading was a build the architect did not run |
| Vercel sets `VERCEL_ENV` to `preview` or `production` on every deployment | **W3 item 4** | Vercel's documentation, cited in the wave report |
| The numbering is still free | **W0 item 5** | `git fetch`, then `git ls-tree` per ref |
| A created row can carry a synthetic message key at the point where the book is read for rendering, without the key ever reaching a stored book | **W6 item 1** | Read the book read paths; if not, thread the row's identity to the ~20 call sites instead |

## 3. Design (decided in ADR 0188; summarised for the waves)

| # | Rule | ADR 0188 |
| --- | --- | --- |
| 1 | The files are the baseline. The database holds only what the panel changed: texts and review references. | D1, R2, R3 |
| 2 | `0034` `translation_versions`: append-only; the newest `sequence_number` is live; each row holds the **complete** `texts` and `reviews`; **version 1 is seeded by the migration, empty**. `0035` `translation_draft`: a seeded singleton with compare-and-set and one server-side retry. | D2, R4 |
| 3 | `loadEffectiveMessages(locale)`: per request, read the newest version id (250 ms deadline); on a per-process memo miss, read that version's `texts` only (an in-flight promise shared per version id, its own deadline, a back-off after failure); merge over the **deployed** keys; pseudo-locale after; fall back to the files on any failure with a closed cause code; `connection()`; file-only mode for tests, ignored on Vercel deployments. | D3; S3, B2 |
| 4 | Admission compares a text's **whole ICU tree** with the same locale's deployed text, accepts only deployed keys and declared locales, and refuses control, line-separator and bidi characters, blank runs and new URL or e-mail tokens. Nothing is escaped silently. | D4; B1–B3, S5 |
| 5 | Each text entry stores the text and the **base text it was written against** (the file text, or a Catalog row's authored Romanian). Against the running deploy it **applies** (base equals the file), is **inert** (its text equals the file), or is **stale** (anything else: renders the file, „De revizuit"). | R2 |
| 6 | Status is derived, never stored: none, Nepublicat, De revizuit, Lipsă. | R1, R3 |
| 7 | „Publică" inserts the next version, empties the draft and writes one audit row, in one transaction. Restore fills the draft; it never publishes. | R5 |
| 8 | Catalog-created rows: both languages edited here; base = the authored Romanian; texts travel inside the merged messages. | R6 |
| 9 | The copy lock is retired; tests read the files by key. | D9 |
| 10 | Git catches up through `pnpm translations:pull <environment>`. | D10 |
| 11 | Two languages, declared in code. | D11, O-3 |
| 12 | `translation.edit`; per-account buckets; every write audited with codes; viewing not audited. | R7 |

**Module boundaries.**

| Module | Package | Holds | Must not |
| --- | --- | --- | --- |
| `apps/web/src/translations/` (new) | web, pure, **client-safe** | `icu-shape.ts` (moved from `tests/support/icu-signature.ts`), `text-admission.ts`, `text-overlay.ts` (merge and the three entry states), `text-status.ts` (statuses and review references), `editor-fields.ts` (ICU ⇄ fields), `catalogue-groups.ts` (namespace → group, the e-mail families) | import a database driver, `next/*`, React, `node:crypto` or `server-only`. Status needs no hashing any more: it compares stored texts. |
| `packages/persistence/src/translation-*.ts` (new) | persistence | port, statements, Neon store, fake store, test cleanup | know ICU or statuses: it stores and returns `jsonb` documents |
| `apps/web/src/lib/server/translations/` (new) | web, server-only | the store instance, `effective-messages.ts`, the draft, publish/restore and preview services, the panel read model | be imported by a client module |
| `apps/web/src/app/api/staff/translations/**` (new) | web routes | thin handlers: capability, cross-site guard, body limit, limits, audit (fail closed) | hold rules |
| `apps/web/src/app/[locale]/staff/translations/**`, `apps/web/src/staff/translations/**` (new) | web UI | the page, the panel, the two dialogs | own a rule the read model computes |
| `apps/web/scripts/translations-pull.ts` (new) | web script | the pull command | write anything but `ro.json`, `ru.json`, `ro.d.json.ts` |
| `dashboard-audit-action.ts` | domain | three new actions and their closed detail keys | carry text |

**The documents** (both `jsonb` objects, compact JSON ≤ **2 MiB** checked by the application before any write; the
column bound stays 4 MiB, `0023`'s ceiling and reason):

```text
texts:   { ro: { <key>: { text, base } }, ru: { <key>: { text, base } } }
reviews: { <key>: { ro: string | null, ru: string | null } }
draft.changes: { texts:   { <locale>: { <key>: { kind: "set" | "reset", text?, base?, by, at } } },
                 reviews: { <key>: { ro, ru, by, at } | { kind: "clear", by, at } } }
```

- `base` is `null` only for a Catalog row's Russian written over no text.
- A key is a deployed catalogue key, a Catalog row's synthetic key (W6), or an e-mail leaf; an e-mail row is several
  keys.
- Headroom [inf from §2.6]: every leaf overridden, with its base and a review reference, is about 3 × 226 KB plus keys,
  under 1 MiB. Falsified if the measured document of a full-override fixture exceeds 2 MiB; W2 measures it.

## 4. Status and data rules, as criteria

Notation, per locale *L* ∈ {ro, ru}, other locale *L'*, key *K*:
- *F*: the running deploy's text (the file leaf, or a Catalog row's authored Romanian; none for a Catalog row's
  Russian).
- *P*: the published entry; *D*: the draft change; *T* = the entry after the draft (*D* over *P*).
- *E(L)*: the effective text after the draft: *T.text* if *T* applies, else *F*.
- *V(K)*: the review reference after the draft, `{ro, ru}`, or absent.

1. **Each entry is in exactly one state** against *F*:
   - **applies**: *K* exists in the deploy, *T.base = F*, and *T.text* passes admission again (defence against a
     corrupt row);
   - **inert**: *T.text = F* (after a pull). It renders *F* and counts as if absent **for the file rule only**; it
     never removes or changes *V(K)*;
   - **stale**: anything else. It renders *F*.
   - **Must not:** a stale entry reach next-intl; a removed key throw.
2. **Nepublicat** — *D* holds a text change for (*L*, *K*), or a `confirm` for *K* (shown on the flagged language's
   row). A `set` whose text and base equal the published entry is **removed** from the draft, with any reference it
   wrote, so „Publică (N)" never counts a no-op.
   - **The unit of „Publică (N)"**, the dialog's list and the stored `change_count`: one per (locale, key) text change,
     plus one per `confirm` (it carries a marker naming the flagged language, so it counts beside a text change of its
     key too), plus one per reference or `clear` that stands alone on a key with no text change (a restore's). A
     reference written as a side effect of a text change is **not** counted. The draft is empty exactly when the count
     is 0. Taking a text change back replays the key's remaining changes onto the published state, so the reference
     is what they would have written (a confirm whose flag went with the change is dropped).
   - A `confirm` appears in the publish dialog as the flagged language's row with „Marcat ca revizuit" in place of
     old → new; its audit detail is `{locale: <the flagged language>, kind: "confirm", key}`.
3. **De revizuit (file)** — *T* is stale. The block under the row shows *T.base* (before) and *F* (now).
   - „Păstrez editarea mea" = a `set` of *T.text* with `base = F`, re-admitted against *F*. If *F*'s shape changed,
     admission refuses and the text cannot be kept unchanged (§10.2, Q-B).
   - „Folosesc textul din fișiere" = a `reset`.
4. **De revizuit (other language)** is a pure function of the two effective texts *E(ro)*, *E(ru)* and the reference
   *V(K)*. Write *X* for the row's language and *Y* for the other one:

   | *V(K)* | *E(X) = V.X*? | *E(Y) = V.Y*? | *X* flagged? | Why |
   | --- | --- | --- | --- | --- |
   | absent | — | — | no | nothing was edited on this key |
   | present | yes | yes | no | the two agree |
   | present | yes | **no** | **yes** (if *X* has text) | *Y* changed and *X* has not been looked at |
   | present | no | yes | no (*Y* is flagged) | *X* changed; the mirror row |
   | present | **no** | **no** | **yes, both** | reachable without an action on *K* (a release changed a file under one side, or a restore); a flag never vanishes silently |

   The block shows *V.Y* (before) and *E(Y)* (now). **The reference is stored data, never re-read from a file**, so a
   pull that lands *Y*'s edit in the files does not clear *X*'s flag.
5. **The reference rule.** `applyReviewRule(state, change)` gives the new *V(K)*. „Before" and „after" are the
   effective texts either side of the change:

   | Change on *K* | *V(K)* absent | *V(K)* present |
   | --- | --- | --- |
   | `set`, `reset` or `keep` of *X* that changes *E(X)*, *E(Y)* has text and *E(X)* had text | *V* := both texts **before** (so *Y* is flagged) | if *E(Y) = V.Y*: unchanged (*Y* is flagged unless *E(X)* returned to *V.X*); else *V* := both texts **after** (acting on *K* while *Y* differs resolves the key) |
   | the same, but *E(X)* had no text (filling a Lipsă) | *V* := both texts after | *V* := both texts after |
   | the same, but *E(Y)* has no text (*Y* is Lipsă) | unchanged (Lipsă is the signal) | unchanged |
   | a change that leaves *E(X)* equal | unchanged | unchanged |
   | `confirm` (Q-A) | — (no flag to confirm) | *V* := both texts now |

   Properties W1 must prove: (a) editing *X* only flags *Y*; (b) then editing *Y* clears both; (c) then editing *X*
   again flags *Y* again; (d) confirm clears; (e) editing *X* back to *V.X* clears *Y*'s flag; (f) filling a Lipsă
   text flags nothing; (g) reset and keep behave as edits. **Invariant:** *V(K)* changes only through a draft change
   to *K*, so a flag appears or clears without one only when a deploy changes a language's effective text (and a pull
   plus its deploy never does, rule 9).
6. **Lipsă** — *E(L)* is none. Reachable only for a Catalog row's Russian (the parity gate keeps the files complete).
   The customer site renders the Romanian.
7. **Badges** — a row shows every badge that holds (Nepublicat and De revizuit can co-occur; Lipsă excludes De
   revizuit). An e-mail row's badges are the union of its keys'. The status filter's counts count rows carrying that
   badge; „Toate" counts all rows.
8. **Never stored.** No `status` field exists in any document (grep criterion).
9. **A pull followed by its deploy leaves the published state's badges and rendered text unchanged** — file and other-language rules both
   (property over random overlays: write each applying text into the files, merge again, compare).
10. **Editing Romanian never changes what Russian renders**, and the other way round: only the status changes.
11. **Version 1** is the empty document; restoring it puts a `reset` for every published entry and a `clear` for every
    reference into the draft, i.e. „every text back to the files". A change that no one could see (an entry that says
    what the file says, in either direction) and a key the catalogue no longer holds are left out, so the draft is
    never counted or listed for them.

## 5. Limits (per account, fail closed; owner ruling O-10)

| Bucket | Limit | Counts |
| --- | --- | --- |
| `staff-translations-read-by-account` | 300 / h | the page's data, a side-panel read, the versions list |
| `staff-translation-draft-by-account` | 300 / h | every save, reset, keep, confirm (an inline blur save counts) |
| `staff-translation-publish-by-account` | 10 / h | „Publică" |
| `staff-translation-restore-by-account` | 10 / h | „Restaurează în modificări" |
| `staff-translation-preview-by-account` | 120 / h | the account e-mail preview |

## 6. Git sync

**Option A, ruled (O-5): `pnpm translations:pull <environment>`, run by the developer.** It only reads, needs no new
secret or resource, and its commit goes through the normal branch and PR with the declaration regenerated and the
golden re-baseline for the printed keys. A scheduled GitHub Action pushing to a `translations-sync` branch (option B)
can be added later; it would reuse A unchanged and needs an owner-provisioned secret and `contents: write`.
A cron committing to `main` and an in-app GitHub token stay rejected (ADR 0188 D10, alternatives). **The live system
never depends on any of them** (M-6).

## 7. How the milestone runs (owner's delivery ruling, 2026-11-30)

**The ruling [owner, relayed by the coordinator 2026-11-30, two messages].** Speed first:
- as few, as big implementation waves as is safe, **run one at a time** in a linear order;
- each wave keeps **only the gates that prove what it changed**: typecheck, lint, the wave's own focused tests, and a
  build where it touches routes;
- **no per-wave adversarial QA, no per-wave review, no per-wave test audit.** They run **once**, in the closing phase C;
- **two exceptions:** W2 (migrations and grants) keeps the owner's approval step and the privilege test; W3 (the
  loader goes live) keeps a manual smoke check.

**This departs from `AGENTS.md` rule 4 and `docs/WORKFLOW.md` (QA gates review per wave; tiered review per wave) for
M14 only.** It is recorded in ADR 0188 R8. Whether `WORKFLOW.md` gets a dated pointer is the coordinator's call.

**Risks it accepts:**
- a defect found in C costs rework across later waves that built on it (most exposed: W1's status and reference rules,
  W2's store contract, W4's publish transaction);
- no reviewer reads the store, loader, save-check or publish before W5 builds on them;
- tests written by implementers prove what they meant, not what they missed.

**Mitigations:** the pure rules (W1) are property-tested by their implementer as a gate; W2's privilege test and W3's
smoke run against a real database; the security read of ADR 0188 happens at W0, before any code; C's QA writes the
missing tests for the whole milestone and C's review has a security focus on exactly the exposed parts.

**How a wave runs:**
1. The coordinator cuts the wave's worktree from the **tip of `claude/m14-translations`** after the previous wave
   merged. One implementer, no other agent on the branch.
2. The brief pastes the wave's table and *Reading* column verbatim, bans `git stash`, `git stash pop`,
   `git checkout -- .`, `git reset --hard` and `git clean` by name, names the ADRs to check against **intent**, and asks
   for the complete changed-file list first and a bounded report (R7).
3. The implementer builds the wave and its focused tests, and runs the wave's gates, quoting the commands and results.
4. The coordinator re-runs the wave's gates itself (rule 2: report only what you ran), merges the wave into
   `claude/m14-translations`, and the scribe updates `docs/STATUS.md` after the commit.
5. A wave that conflicts with a dated decision stops and returns to planning.

**Production-file counts above five are stated per wave** and accepted by the ruling; there is no mini-review.

## 8. Waves

Order: **W0 → W1 → W2 → W3 → W4 → W5 → W6 → C**. Dependencies are in §9.

### W0 — Records and the design gate (coordinator; scribe; one security reader)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | Commit this plan and ADR 0188 (Proposed) | the two files | — |
| 2 | Dated pointers in the records ADR 0188 *Records amended* lists | ADRs 0095, 0113, 0141, 0173, 0174, 0178, 0187 | ADR 0188 sweep table and R-sections |
| 3 | **Recover the rulings held only in the copy lock's comments** before W1 deletes it: list every dated owner ruling in a comment of `approved-romanian-messages.ts`, mark each as already in an ADR (cite it) or not, and record the rest as ADR 0141 did | a finding ADR or an amendment to 0141 | `approved-romanian-messages.ts`; ADR 0141; ADR 0136 d3; `documentation.md`, *A rule the owner described …* |
| 4 | Security read of ADR 0188 (design gate, not wave review) | — | below |
| 5 | Re-check the numbering after `git fetch` | — | — |
| 6 | Record the owner's answers to Q-A and Q-B (§10.2), or note the defaults stand | ADR 0188, this plan | §10.2 |

**Acceptance:** items 1–6 done. Item 3's list accounts for every line matching
`rtk proxy grep -nE "owner|ruling|[0-9]{4}-[0-9]{2}-[0-9]{2}|R[0-9]+|O-[0-9]+" apps/web/tests/support/approved-romanian-messages.ts`.

**Reading (security reader):** ADR 0188 (D3, D4, R2–R7, *Consequences*); this plan §2.5, §3, §4, §5; `0023`, `0024`;
the runbook `0031`–`0033` sections; ADR 0187 d3–d5; `dashboard-audit-action.ts:20-60, 229`;
`migration-safety.ts:32-39`.

### W1 — The pure rules, and the copy lock retired (gates only; 7 production files, one import in `mail-sender.ts`, + 2 manifests, stated)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | Move the signature reader to production; the parity and pseudo-locale tests import it from there; promote `@formatjs/icu-messageformat-parser` to `dependencies` (pinned 3.5.17) | `src/translations/icu-shape.ts` (from `tests/support/icu-signature.ts`), `apps/web/package.json`, `pnpm-lock.yaml` | ADR 0188 D4; ADR 0095 Amendment D; `catalogue-parity.test.ts` |
| 2 | `admitText({locale, key, text, baseText})` → admitted, or refused with a code: `unknown-key`, `unknown-locale`, `unparseable`, `shape-differs`, `syntax-typed`, `empty`, `too-long` (2,000), `not-nfc`, `control-character`, `new-link-or-address`. **[sec B1]** `shape-differs` compares the **whole same-locale tree** except literal words: every arm (Russian `many` included), the exact plural category list, `=n` branches, `pluralType` and `offset`, number/date/time style and skeleton **verbatim**, tag names and nesting, `#` count per arm. The parity gate's cross-locale projection stays a **separate named function** in `icu-shape.ts`. **[sec B2]** The key must be in the precomputed set of deployed leaf paths (or a created-row key of N3's grammar, W6) and the locale in `routing.locales`; lookups by `Object.hasOwn`. **[sec B3]** `control-character` covers `\p{Cc}`, `\p{Zl}`, `\p{Zp}` and the bidi set U+061C, U+200E, U+200F, U+202A–U+202E, U+2066–U+2069: `LINE_BREAKING_CHARACTER` moves from the server-only `mail-sender.ts:66` to a client-safe module, which `mail-sender.ts` then imports and re-exports, so its other importers (`lead-notification.ts`, `staff-change-digest.ts`) do not change (one source); `empty` is a literal run blank after trimming where the deployed run is not. **[sec S5]** `new-link-or-address`: a URL-like or e-mail-like token absent from the deployed text. **[sec N2]** It parses with the runtime's parser options. A Catalog row's text is admitted **raw** (no ICU parse; length, NFC, characters, links). | `src/translations/text-admission.ts`, `src/translations/text-characters.ts` (new), `src/lib/server/mail/mail-sender.ts` (one import) | D4; R6; ADR 0188 B1–B3, S5, N2 |
| 3 | `mergeTexts(files, texts, locale)` → `{messages, stateByKey}`, per §4 rule 1. **[sec B2]** It iterates the **deployed** keys, never the stored ones; stored documents are read into null-prototype objects or `Map`s; „applies" also requires `typeof F === "string"`. | `src/translations/text-overlay.ts` | R2; §4; ADR 0188 B2 |
| 4 | `deriveRowStatus(...)` and `applyReviewRule(before, change)` per §4 rules 2–11 | `src/translations/text-status.ts` | R1, R3; §4 |
| 5 | `editor-fields.ts` (ICU ⇄ editor fields: chips for arguments, `#` and tags; one field per plural category of the **target** locale; one per select branch) and `catalogue-groups.ts` (each of the 61 namespaces → one of the design's eight groups; the nine account-e-mail families of §2.7) | `src/translations/editor-fields.ts`, `catalogue-groups.ts` | D4; §2.6, §2.7; the mockup's „Grup" list |
| 6 | Retire the copy lock: delete the lock and its test; drop the golden-output precondition; make `request.test.ts` unconditional; the 10 readers read `ro.json` by key (or assert the descriptor); repoint the 4 comments | §2.3's 17 files and the lock | ADR 0188 D9; ADR 0095 d2 layers 2–3 |

**Gates (the implementer runs and quotes; the coordinator re-runs):**
- `pnpm --filter web typecheck`, `pnpm lint`;
- the new unit and **`fast-check` property** tests of items 2–5;
- **[sec N2]** a gate that the direct `@formatjs/icu-messageformat-parser` version equals the one the runtime's
  `intl-messageformat` resolves, and a differential test: every admitted fixture formats through `createTranslator`
  with `onError: throw`;
- **[sec N7]** a static gate that every deployed key fits `AUDIT_DETAIL_ID_SHAPE` (W6 extends it to created-row keys);
- `tests/i18n/**` (parity, golden output, declaration, request, pseudo-locale) and the 6 non-e2e rewritten tests. The
  e2e specs among the 10 run in C, after W3's file-only mode.

**Acceptance (W1's focused tests must prove these):**
- **A1-1 Identity.** All 3,476 leaves: `admitText` with `text = baseText` is admitted (swept, not sampled).
- **A1-2 Chips locked.** For each structured leaf, removing, duplicating or renaming an argument, `#`, tag or branch
  gives `shape-differs`. **[sec B1]** So do, each as its own mutation family: any of those mutations **inside a Russian
  `many` arm**; adding or removing a plural category; adding, removing or renumbering an `=n` branch; changing
  `pluralType` or `offset`; changing a number, date or time style or skeleton by one character; swapping two tags'
  nesting; moving a `#` from one arm to another. **Must not:** admission call the parity gate's cross-locale
  function (a spy, or a static import check).
- **A1-3 Words free.** Replacing a literal run with letters, digits, spaces, Romanian and Russian letters, „ ” « » and
  a lone `'` not next to a syntax character is admitted.
- **A1-4 Typed syntax refused, never escaped.** `{`, `}`, `<`, `>`, `''`, `'{`, or `#` inside a plural arm gives
  `syntax-typed`. **Must not:** a stored text differ from the typed one.
- **A1-5 Own categories.** A Russian plural with one/few/many/other is admitted; with Romanian's three, refused; and
  the reverse. Each of the 18 listed divergences admits its own text and is refused against the other locale's.
- **A1-6 States.** A removed key and a changed base are stale (`messages` byte-equal to the files there); `text = F`
  is inert; `base = F` applies. Merge is pure and idempotent. **[sec B2] Property:** stored documents carrying the keys
  `__proto__`, `constructor`, `prototype`, `toString`, `a..b` and `""` (at the top level, under a locale and nested)
  give `messages` byte-equal to the files, change no prototype (`({}).polluted` stays `undefined`) and throw nothing;
  `admitText` refuses each of them with `unknown-key`, and an undeclared locale with `unknown-locale`. A deployed
  value that is not a string never „applies".
- **A1-7 Status rules.** A table test per §4 rule; properties for rules 5(a)–(g), 9 and 10. **Property:** a change to
  key *K* changes no other key's badges.
- **A1-8 Editor round-trip.** For all 3,476 leaves, the fields of a leaf, unchanged, serialise to exactly that leaf.
- **A1-9 Groups.** Every namespace maps to exactly one group; an unmapped one fails, naming it.
- **A1-10 Client-safe.** `apps/web/src/translations/**` imports no driver, `next/*`, `react`, `node:crypto` or
  `server-only` (grep).
- **A1-11 Lock gone.** `rtk proxy git grep -n "approved-romanian-messages\|APPROVED_ROMANIAN_MESSAGES\|isRomanianCopyApproved" -- apps/web`
  is empty; golden output and declaration freshness go **red** on a one-leaf change in a scratch copy and **green**
  when restored; neither skips nor returns early.
- **A1-12 Characters [sec B3].** Each of U+0000–U+001F, U+007F–U+009F, U+2028, U+2029 and each bidi control in the
  set, inserted anywhere in a literal run, gives `control-character`; the same file text without it is admitted.
  `mail-sender.ts` and admission use one constant (grep: one definition). Blanking a literal run whose deployed run is
  non-blank gives `empty`; a run that is blank in the file may stay blank.
- **A1-13 Links and addresses [sec S5].** Adding `https://x.example`, `www.x.example` or `a@b.md` to any text gives
  `new-link-or-address`; the 4 file texts per locale that already hold an e-mail-like token (e.g.
  `contact.emailPlaceholder`) are admitted unchanged.
- **A1-14 Parser [sec N2].** The version gate goes red when the direct parser dependency is set to another version in a
  scratch copy; every fixture admitted by A1-1 and A1-3 formats without throwing.

### W2 — Storage: migrations, version 1, grants, store, backup (gates + the owner's approval + the privilege test; 7 production files + 2 SQL + runbook, stated)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | `0034_create_translation_versions.sql`, `0023`'s shape: `id` nanoid shape; `sequence_number` unique, > 0 and **[sec N4]** below a stated upper bound; `texts` and `reviews` `jsonb` objects ≤ 4 MiB each; `change_count` ≥ 0; `published_at` default `now()`; `published_by_account_id` with its shape, **nullable only when `sequence_number = 1`** (a check constraint); no foreign key. **Seeds version 1:** `insert into translation_versions (id, sequence_number, texts, reviews, change_count, published_by_account_id) values ('<fixed 21-character id>', 1, '{}', '{}', 0, null) on conflict do nothing` | new SQL | `0023:1-85`; ADR 0188 R4; `migration-safety.ts:32-39` |
| 2 | `0035_create_translation_draft.sql`, `0024`'s shape: singleton; `revision` ≥ 0; `changes` `jsonb` object ≤ 4 MiB; `base_sequence_number`, `updated_at`, `updated_by_account_id`; seeded `values (true, 0, '{}') on conflict do nothing` | new SQL | `0024:1-62` |
| 3 | Runbook sections for `0034` and `0035` in the `0033` form: structure queries, `pg_default_acl`, pre-grant probes, exact grants (versions: `SELECT`, column `INSERT` without `published_at`; draft: `SELECT`, column `UPDATE` without `singleton`), privilege test, preview then production, „do not use `deploy.yml`"; the residual and its cross-check (every version **after the first** has a `translation-published` audit row with its sequence number and an equal `changeCount`); **[sec S4]** the owner's recovery path: revoke the staff sessions, append an empty or a known-good version with a stated publisher, and record the expected gap in the cross-check; **[sec S7]** the privilege proof runs on **preview** as `app_designs` before any push, quoting the „reached database … as role …" line | runbook; `packages/persistence/tests/application-role-privileges.test.ts` | runbook `:1427-1914`; ADR 0188 *Consequences* |
| 4 | The store: port and types (`readNewestVersionId`, `readTexts(id)`, `readReviews(id)`, `readVersions(page)`, `readVersion(id)`, `readDraft`, `writeDraft(expectedRevision, changes, actor, auditRow)`, `publish(expectedSequence, texts, reviews, count, actor, auditRow)`, `restoreToDraft(...)`); statements; Neon store (publish = insert + draft reset + audit row in **one** transaction); fake store with the same contract; exports. **[sec S1]** `publish` takes `expectedDraftRevision` and updates the draft `WHERE revision = $expected`, rolling the whole transaction back on 0 rows; `restoreToDraft` takes the draft revision **and** the newest sequence number its caller showed. **[sec S9]** `writeDraft`, `publish` and `restoreToDraft` each check **inside the statement** that the acting session is live, as `price-book-statements.ts:105-143` does. **Test helper:** `appendTranslationVersionForTests(texts, reviews, publishedBy)`, on `appendPriceVersionForTests`'s model (test database only, `requireTestRunner`, always the next sequence number). **Tests never delete a version**: the app role has no `DELETE` and none is added. A test that published restores the files by appending an **empty** version, and resets the draft through the store's own `writeDraft`; version 1 is never touched. | `packages/persistence/src/translation-store.ts`, `translation-statements.ts`, `neon-translation-store.ts`, `fake-translation-store.ts`, `append-translation-version-for-tests.ts`, `index.ts` | `price-book-statements.ts`; `neon-price-book-store.ts`; `fake-price-book-store.ts`; `append-price-version-for-tests.ts`; `require-test-runner.ts` |
| 5 | The nightly price-dashboard export (03:45) also carries both tables; restore notes. No sixth cron. **[sec S5]** The same job runs the cross-check automatically (every version after the first has its `translation-published` row with an equal `changeCount`) and reports a mismatch as a closed code. | `apps/web/src/lib/server/backup-price-dashboard.ts`, `docs/runbooks/design-db-restore.md` | `backup-price-dashboard.ts`; `vercel.json` |

**The owner's approval step (kept, per the ruling).** Before the live contract suite runs, the owner approves and runs
`migrate test` for `0034`–`0035` and issues the grants on the shared test database, by the new runbook sections.
**[sec S7]** The privilege proof (A2-3) runs on **preview**, as `app_designs`, after the owner applies the migrations
and grants there and **before any push**; the run quotes the „reached database … as role …" line. The test database
runs only the contract suite. Production follows before the merge (§13).

**Gates:**
- typecheck, lint; persistence unit tests; the migration-safety screen over both files;
- the store **contract suite against the fake and the live test database** (the live run alone on the test database,
  `agent-coordination.md`);
- **[sec S7]** the **privilege proof as `app_designs` on preview**, before any push (it may complete after W2 merges;
  the push hold of §13 waits for it).

**Acceptance:**
- **A2-1.** The unattended screen accepts both files; neither contains a `GRANT`. Headers state the grants, the
  forbidden statements, the 4 MiB reason, the frozen-bytes warning and the ledger (1–33 → 34 → 35).
- **A2-2.** After `migrate`, version 1 exists with `{}` / `{}`, `change_count` 0, a null publisher; a second `migrate`
  changes nothing. **Must not:** a second row at sequence 1, or a null publisher at sequence > 1 (the check refuses it).
- **A2-3 (on preview, [sec S7]).** As `app_designs`: may insert a version without `published_at`, update the draft's named columns; may not
  update or delete a version, insert or delete a draft row, update `singleton`, insert `published_at`. Each arm is red
  before the grant and never skipped.
- **A2-4.** Two concurrent publishes at one expected sequence give exactly one version and one `changed-meanwhile`;
  the draft is reset once. If the audit insert fails, no version exists and the draft is unchanged. **[sec S1] Race
  arm:** a draft write that lands between a publish's read and its statement makes the publish affect 0 draft rows; the
  transaction rolls back, no version is inserted, and the answer is `changed-meanwhile`. A restore whose draft revision
  or newest sequence no longer holds changes nothing.
- **A2-8 [sec S9].** A draft write, a publish or a restore whose session was revoked between the request's check and
  its statement changes nothing and writes no audit row (the in-statement check). Run on the fake and the test
  database.
- **A2-9 [sec N4, S5].** An insert above the sequence upper bound is refused by the table. The export job's cross-check
  reports a version appended with no audit row (by `appendTranslationVersionForTests`) as a mismatch, and reports none
  for version 1.
- **A2-5.** `readNewestVersionId` selects `id` and `sequence_number` only; `readTexts` selects `texts` only. Neither
  reads `reviews` (statement text, and the fake's recorded columns).
- **A2-6.** A document over 2 MiB of compact JSON is refused before any statement (`too-large`). A fixture with every
  leaf overridden, with bases and references, is measured and stated in the wave report.
- **A2-7.** The export holds every version row and the draft; a restore drill on the test database brings them back
  with sequence numbers intact.

### W3 — The loader goes live; server readers; pull command (gates + build + manual smoke; 10 production files + 2 configs, stated)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | `loadEffectiveMessages(locale)` and the store instance, per ADR 0188 D3 and R2. **[sec S3]** The `texts` fetch is memoised per version id as an **in-flight promise**, evicted on rejection; a file fallback is never memoised; the memo keeps the newest one or two versions; `readTexts` has its **own deadline**, and a request past it serves the files while the shared fetch completes; after a failure the process backs off briefly before reading again; the log line is one closed cause code (`timeout`, `unreachable`, `unparseable`, `missing-grant`), never driver text, throttled per process. **[sec B2]** The merge runs over the deployed keys only. **[sec N9]** `connection()` makes the few remaining static pages dynamic; the back-off bounds that cost when the database is slow. | `src/lib/server/translations/effective-messages.ts`, `translation-stores.ts` | D3; R2; `active-price-book.ts:29-63`; `retry-on-transient-failure.ts` |
| 2 | `request.ts` uses it; pseudo-locale after the merge | `src/i18n/request.ts` | `request.ts:16-46`; `pseudo-locale.ts:58-63` |
| 3 | Prerender guard: **verify** §2.8 rows 1–2 (cite the Next 16.4.6 source `file:line`), then call `connection()`; a test fails if a fresh build's prerender manifest lists a `[locale]` route; a test fails if `revalidateTag`, `unstable_cache` or `"use cache"` appears in `src` | `effective-messages.ts`; a test | §2.2, §2.8 |
| 4 | File-only mode: `LEMNARIA_TRANSLATIONS_FILES_ONLY=1` set in the vitest and Playwright configs, **ignored when `VERCEL_ENV` is `preview` or `production`** (verify §2.8 row 3); added to `.env.example` by name; **[sec N6]** listed in `docs/best-practices/environments-and-resources.md` under *Variables not yet set* | `vitest.config.ts`, `playwright.config.ts`, `.env.example`, the environments guide | `environments-and-resources.md` (add-only) |
| 5 | The server readers: `buildAccountMail(request, messages)` stays pure, its caller loads the mail locale's effective messages; the lead notice and the digest use effective Romanian; the two price-dashboard name sources build their translator per call; the 429 page pinned file-only with a comment (ADR 0188, ADR 0187 d4) | `account-mail-messages.ts`, `queue-account-mail.ts`, `contact-production-ports.ts`, `staff-change-digest.ts`, `accessory-source.ts`, `romanian-cabinet-names.ts`; a test on `page-limit-response.ts` | §2.1; ADR 0154 (mail port purity) |
| 6 | `pnpm translations:pull <environment>`: the declared-environment check before connecting (no URL, host or credential printed); reads the newest version's `texts`; applies W1's merge against the working tree; writes `ro.json`/`ru.json` as `JSON.stringify(x, null, 2) + "\n"` in the existing key order; regenerates `ro.d.json.ts`; prints the changed keys; **never writes Catalog-row texts**; never reads `.env.prod.local`. **[sec B2]** It writes only keys already in the working tree's files and declared locales, never adds one. **[sec N5]** `ro.d.json.ts` is written by JSON serialisation or next-intl's own generator, never by string templating. **[sec S6]** It uses the application-role URL supplied per invocation, like the other runbook commands; the runbook names the residual (a credential that can write, on a developer machine) and a dedicated read-only role as the later hardening; the „Descarcă fișierele" fallback is described, not built. Runbook `docs/runbooks/pulling-published-translations-into-the-files.md` (after a pull: run the web suite; report a wording-rule failure to the administrator, do not edit the words — O-13) | `apps/web/scripts/translations-pull.ts`, `apps/web/package.json` script entry, the runbook | D10; `migration-target.ts`; `environments-and-resources.md:55-110`; `ro-declaration.test.ts` |

**Gates:** typecheck, lint, the focused tests below, **`next build`** (the loader runs on every route) with the
manifest check.

**Manual smoke (kept, per the ruling).** The coordinator, on the test database after W2's grants: insert one applying
Russian and one applying Romanian text by appending a version with `appendTranslationVersionForTests`; run the app
against it; open one `/ro` and one `/ru` page and see both texts; point the store at an unreachable URL and see the file
texts with the same status code; append an empty version so the files are live again. Quote what was opened and seen.

**Acceptance:**
- **A3-1.** With a store that throws, exceeds 250 ms or returns an unparseable row, pages render the file catalogue;
  one log line carries the closed cause code **[sec S3]** (`timeout`, `unreachable`, `unparseable`, `missing-grant`)
  and no driver text (a property over thrown error messages: no input substring appears in the log line); repeated
  failures in one process log at most once per throttle window; **the status code equals the file-only render's**; **must not:** an entry reach the
  output.
- **A3-2.** An applying entry renders on the next request; a stale one renders the file text.
- **A3-3.** One request performs at most one store read (`readNewestVersionId`); `readTexts` runs once per process per
  version id (counted spy); **must not:** the customer path call `readReviews`.
- **A3-4.** In file-only mode the store is never called; with `VERCEL_ENV=preview` or `production` and the flag set,
  it is; with `VERCEL_ENV=development` and the flag set, it is not.
- **A3-5.** Pseudo-locale output is the transform of the merged text.
- **A3-6.** Each server reader shows an applying entry of one of its keys; a store failure gives the file text and the
  mail or notice is still built; `buildAccountMail` performs no I/O.
- **A3-7.** The 429 page's words equal the files' with a published entry present; a spy on the store stays at zero.
- **A3-8.** Pull: with no applying entry the three files are byte-identical (`cmp`); a second run changes nothing; a
  mismatched environment label exits non-zero having connected to nothing.
- **A3-9 [sec S3].** Concurrency, with a counted fake store:
  - 50 concurrent requests at one new version id cause **one** `readTexts`;
  - a rejected fetch is evicted, so the next request after the back-off fetches again;
  - a fetch slower than `readTexts`'s deadline lets the request serve the files, and a later request at the same
    version gets the merged texts from the completed shared fetch;
  - no request during the back-off reads the store;
  - **must not:** a file fallback be served from the memo once the version's texts are available.
- **A3-10 [sec N5, B2].** Pull with texts containing a backtick, `${`, `*/` and `"` writes a `ro.d.json.ts` that
  type-checks and round-trips those texts. A stored entry under a key absent from the working tree's files is ignored,
  and no key is added to any file.

### W4 — The panel's server: draft, publish, restore, versions, read model, preview, audit, limits, copy (gates + build; about 12 production files + copy, stated)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | The draft service: `set {locale, key, text}` admitted against the running deploy's base and storing `base`; `reset {locale, key}`; `keep {locale, key}` („Păstrez editarea mea"); `confirm {locale, key}` (Q-A; `locale` is the flagged language); each applies W1's review rule; each change records `by` (account id) and `at`; a no-op `set` removes the change (§4 rule 2); a refused compare-and-set is retried **once** server-side. **[sec S9]** The unit of conflict is key *K* across `ro` and `ru` plus `reviews[K]`: each save carries the draft state of *K* it expected (both texts and the reference); the retry re-reads the draft, proceeds only if *K*'s state still equals the expectation, and **recomputes the review rule from the fresh draft**, else `changed-meanwhile`. | `src/lib/server/translations/translation-draft-service.ts` | R1–R3; §4 |
| 2 | The publish service (complete `texts` and `reviews`, `change_count` = the draft's change count, one transaction; a stale entry is published as is and renders the file, R5). **[sec S1]** The request carries the `expectedDraftRevision` the dialog showed; refused with `changed-meanwhile` if it no longer holds. **[sec S2]** An empty draft is refused with `nothing-to-publish`. Restore (version *n* → the draft, as the changes that turn the newest into *n*; a draft holding pending changes is replaced only with `confirmDropped: <count>`, **[sec S1]** together with the draft revision and the newest sequence number the dialog showed) | `translation-publish-service.ts` | R4, R5; ADR 0178 restore |
| 3 | **[sec B2]** The read model iterates the deployed keys (and W6's active created rows), never stored keys, and reads stored documents into null-prototype objects or `Map`s. The read model: rows (key, group, where label, both effective texts, badges, the De revizuit block's before/now texts, the e-mail rows of §2.7), counts per status filter, source filter, search over key and both texts (case- and diacritic-insensitive), the pending-change list for the publish dialog (key, locale, published text → draft text, who as the account's e-mail, as the audit page shows it), the versions list (number, who, when, count; version 1's „who" is a copy leaf) | `translation-panel-read.ts` | R1; §4; §2.5 (who); the mockup frames 1, 3, 4 |
| 4 | The preview service: an account e-mail through the real `buildAccountMail` with the draft texts merged in and sample values. **[sec N1]** It admits the unsaved field values first (W1's `admitText`); it uses a fixed dummy token matching `URL_SAFE_TOKEN` (`account-mail-messages.ts:94`); it never mints a token, queues or sends; the HTML is shown in a sandboxed `iframe` with no scripts and no same-origin, or rendered as React text (W5). | `translation-mail-preview.ts` | §2.7; `account-mail-messages.ts` |
| 5 | Routes (`translation.edit` on a confirmed address, cross-site guard, body limit, `force-dynamic`, the §5 bucket, audit fail-closed for writes, **[sec B2]** every key and locale in the body checked against the closed sets before any other work): `GET /api/staff/translations`, `PUT …/draft`, `POST …/publish`, `GET …/versions`, `POST …/versions/[id]/restore`, `POST …/preview`; the three audit actions (`translation-draft-changed {locale, kind, key}`, `translation-published {sequenceNumber, changeCount}`, `translation-restored-to-draft {fromSequenceNumber}`); the five buckets; **all of the panel's copy** (the `staffTranslations` namespace from the mockup's texts, the 61 where-labels, the eight group names, the audit page's words for the three actions, version 1's label) in `ro.json`, `ru.json`, `ro.d.json.ts` | `src/app/api/staff/translations/**`; `dashboard-audit-action.ts`; `limit-policy.ts`; `staff-audit-dashboard-copy.ts`; the catalogue files | `api/staff/prices/**`; `cross-site-request.ts`; `read-body-with-limit.ts`; `require-capability.ts`; ADR 0187 d5; O-9, O-11 |

**Gates:** typecheck, lint, the focused route and service tests (fake store), `next build`.

**Acceptance:**
- **A4-1.** An operator, a client, an unconfirmed address and a cross-site request each get refused; none writes a
  row.
- **A4-2.** A refused text leaves the draft revision unchanged and writes no audit row.
- **A4-3 [sec S9].** Two saves of different keys at one revision both land (one retry each). Two saves of the same
  key *K* at one revision, **including one Romanian and one Russian**, give the second `changed-meanwhile`. A retry
  that lands after another session confirmed or edited the other language of *K* recomputes the reference from the
  fresh draft (a test seeds that race with the fake store and checks *V(K)* against §4 rule 5's table).
- **A4-4.** Every accepted write writes exactly one audit row in the same transaction; an audit failure fails the
  write. **Property:** no input text substring appears in any audit `detail`. Every audited `key` matches
  `AUDIT_DETAIL_ID_SHAPE`.
- **A4-5. Live on publish.** After a publish returns 200, the next request in that locale renders the new text, through
  the real request config with the fake store; no deploy, cache call or file write in between (spies).
- **A4-6.** The version holds the complete documents: restoring *n* and publishing yields a newest version whose
  `texts` and `reviews` equal *n*'s (property over random edit sequences). Restoring version 1 then publishing renders
  the files everywhere.
- **A4-7.** „Revino la textul din fișiere", then publish: the newest `texts` has no entry for that key.
- **A4-8.** The 301st draft write in an hour gets 429; a limiter store failure refuses.
- **A4-9.** The page read writes **no** audit row and counts in the read bucket.
- **A4-10.** The pending-change list's count equals „Publică (N)" and the stored `change_count` after the publish.
- **A4-11 [sec S1, S2].** A publish whose `expectedDraftRevision` is older than the draft is refused with
  `changed-meanwhile` and inserts nothing. A publish of an empty draft is refused with `nothing-to-publish`, inserts
  nothing and writes no audit row. A restore whose shown draft revision or newest sequence no longer holds changes
  nothing.
- **A4-12 [sec B2].** Bodies whose key is `__proto__`, `constructor`, `prototype`, `toString`, `a..b` or `""`, or
  whose locale is not in `routing.locales`, are refused with 400-class answers, write nothing, write no audit row,
  and leave `Object.prototype` unchanged.
- **A4-13 [sec N1].** The preview answer contains the fixed dummy token and no minted one; a counted spy on the mail
  queue and the sender stays at zero; an unsaved text that fails admission is refused before rendering.

### W5 — The page, the side panel and the two dialogs (gates + build; UI files only, stated in the report)

Designed from `docs/design/mockups/Traduceri.dc.html` frames 1, 1·Se încarcă, 1·Nimic de publicat, 1·Eroare la
salvare, 1·Valoare lipsă, 1·Filtru gol, 1·Căutare fără rezultat, 1·403, 2a, 2b, 3, 4.

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | „Traduceri" in the staff navigation for `translation.edit` holders only; the 403 page for others | `staff-navigation-groups.ts`, `staff-nav-group.tsx`, `staff-shell.tsx`, `src/lib/server/staff/staff-page.ts` | ADR 0174 O-L3-3; M13's NAVT tests |
| 2 | The page: top bar („Publică (N)" disabled at 0, „Versiuni"), filter row, rows with both languages inline (save on blur or ⌘/Ctrl+Enter; per-row „Se salvează…", „✓ Salvat · intră pe site la publicare", error keeping the typed text), badges, „⋯" with only „Revino la textul din fișiere", the edit warning, the De revizuit block (both kinds), keyboard (↑↓, Enter, Esc), the states | `src/app/[locale]/staff/translations/page.tsx`, `src/staff/translations/translations-page.tsx`, `text-row.tsx`, `texts-filters.tsx`, `use-text-save.ts` | frames 1–1·403 |
| 3 | The side panel, opened by „Editează" on long (> 140 characters or multi-line), plural, select and account e-mail rows: chips, one field per plural form with example numbers, select branches, the e-mail fields with the preview, the blocking placeholder error, „Salvează", „Revino la textul din fișiere", „Următorul text →" | `text-editor-panel.tsx`, `placeholder-chip.tsx`, `plural-fields.tsx`, `mail-preview.tsx` | frames 2a, 2b; W1 `editor-fields.ts` |
| 4 | The publish dialog (list, „Publică", „Anulează", the success notice) and the versions dialog (table, current marked, „Restaurează în modificări", with the confirm of A4's `confirmDropped` when changes are pending) | `publish-dialog.tsx`, `versions-dialog.tsx` | frames 3, 4; R5 |

The restore confirm and the Q-A confirm button are **not drawn**; they use the attached Dashboard's dialog and button
patterns and copy drafted in W4 (O-11).

**Gates:** typecheck, lint, the focused DOM tests below, `next build`.

**Acceptance:**
- **A5-1.** A chip cannot be deleted or typed into; a missing or extra one shows the blocking error and nothing is
  sent.
- **A5-2.** A Russian plural shows exactly 4 fields (one, few, many, other); a Romanian plural 3.
- **A5-3.** Editing Romanian shows „Textul în rusă va fi marcat «De revizuit»." before the save; editing Russian shows
  the mirror warning.
- **A5-4.** A save error keeps the typed text in the field.
- **A5-5.** Badges carry text, never colour alone; „Publică" is disabled at 0.
- **A5-6.** An operator sees no „Traduceri" item and gets the 403 at the URL.
- **A5-7 [sec N1].** The e-mail preview is a sandboxed `iframe` whose `sandbox` attribute grants neither
  `allow-scripts` nor `allow-same-origin`, or plain React text; a preview text containing `<script>` or an `on…=`
  attribute runs nothing (DOM test).

### W6 — Catalog-created rows (gates + build; production files stated in the report)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | **Verify §2.8 row 5 first.** Preferred: created rows carry a synthetic key `<reserved namespace>.<minted id>.<field>` — **[sec N3]** built only from the row's application-minted 21-character id (the shape `isMintedId` checks), never from `ruleId`; `<field>` is `name` or `description`; the namespace is reserved by a gate that fails if any file leaf uses it — attached where the book is read for rendering, never written into a stored or published book; `resolveBookText`'s default branch reads the reserved namespace **raw** and falls back to the authored word. Otherwise: thread the row's identity to the ~20 call sites. Report which. | `content.ts:129-175` and the read point(s) | ADR 0178 A-21; ADR 0106 d1–2; `price-book.ts:107-119, 164-210` |
| 2 | The loader injects each locale's Catalog-row texts under the reserved namespace (absent from `ro.json`), from the newest version's `texts` | `effective-messages.ts` | R6 |
| 3 | The read model lists created rows from the active book, source „Catalog", base = authored Romanian (ro) and none (ru); the draft service admits them raw, in **both** languages (O-4). **[sec N3]** Only rows of the **active** book are injected, listed and writable; a draft write for a row the active book no longer holds is refused (`unknown-key`). | `translation-panel-read.ts`, `translation-draft-service.ts` | R6; O-4 |
| 4 | Catalog: a created row's name and description become read-only with a link to its Traduceri row; creating a row still asks for the Romanian name (the base). The server keeps accepting a rename already in a stored price draft. | `accessory-edit.tsx`, `hardware-edit.tsx`, `material-edit.tsx`, `created-name-field.tsx`, `use-created-row-name-editing.ts` | O-4; §2.4 |

**Gates:** typecheck, lint, focused tests, `next build`.

**Acceptance:**
- **A6-1.** A created cabinet with a published Russian name shows it in `/ru` on the customer price breakdown (server)
  and in the kitchen defaults rows (client); with a published Romanian override it shows that in `/ro`; with none, the
  authored word.
- **A6-2.** A row deleted from the book leaves an inert entry: no throw, no render.
- **A6-3.** A Catalog text containing `{`, `'` or `<` renders verbatim.
- **A6-4.** **Must not:** a synthetic key appear in any stored or published price book (property over a price publish).
- **A6-5.** Created rows' texts never reach the files through the pull (extends A3-8).
- **A6-6 [sec N3, N7].** A created-row key built from anything but a minted id, or with a field other than `name` or
  `description`, is refused with `unknown-key`; a row deleted from the active book cannot be written; the static gate
  of W1 (N7) also covers every created-row key of the active book against `AUDIT_DETAIL_ID_SHAPE`; adding a leaf under
  the reserved namespace to `ro.json` in a scratch copy turns the reservation gate red.

### C — Closing phase (the batched QA, review, gates, audit and close-out of the ruling)

| Step | What | Reading |
| --- | --- | --- |
| C1 Adversarial QA | One pass over the whole milestone that writes the missing tests: every criterion of W1–W6 not yet proved, the §4 properties, the overrides-on live e2e spec, **[sec S8] run only against a server on the test database, never preview** (publish a Russian and a Romanian text and see both; make the store unreachable and see the files with the same status; restore version 1 and publish; ends by appending an empty version and resetting the draft, never deleting a row), and the e2e specs of W1's 10 rewritten readers in file-only mode | this plan §4, §11; ADR 0188; every wave's acceptance list; `engineering-conventions.md`, *Coverage an adversarial pass owes*; the `javascript-testing-expert` skill |
| C2 Review | One combined round, three readers in parallel: **logic** (§4 rules, R1–R6, publish/restore), **security** (focused on the store, the migrations and grants, the loader and its fallback, save-time admission, publish, the dependency change, the file-only flag), **clean-code** (the diff) | logic: ADR 0188, §3–§5; security: W0's list plus the W2–W4 diffs; clean-code: the diff, `engineering-conventions.md` |
| C3 Fix | Findings go back to one implementer as one batch; the touched waves' gates re-run | the findings |
| C4 Full gates, once | `pnpm format:check`, `pnpm lint`, typecheck, the full web, domain and persistence suites, the live persistence suite on the test database (alone), the e2e specs for the page and publish/versions, the **visual pass at 1440 × 900** against frames 1–4 (captured, not computed), `pnpm check` before the closing commit, `pnpm ci:local` before the push | `ci-and-local-gates.md`; `browser-and-visual-qa.md` |
| C5 Test audit | `configurator-test-auditor`; a "cannot fail" finding keeps M14 open | `docs/skills/lemnaria-test-audit/SKILL.md`; every test M14 added or changed |
| C6 Close-out | Scribe: STATUS, archive, ADR 0188 Accepted with its final state | `documentation.md` |

## 9. Order and dependencies

Linear, one wave at a time (owner ruling 2026-11-30):

| Wave | Needs |
| --- | --- |
| W0 | — |
| W1 | W0 item 3 (rulings recovered before the lock is deleted) |
| W2 | W0 items 4–5; the owner's approval for the test database |
| W3 | W1 (merge, admission), W2 (store) |
| W4 | W1, W2; W3 for A4-5 (live on publish through the real request config) |
| W5 | W4 (routes, read model, copy) |
| W6 | W3 (loader), W4 (read model, draft service) |
| C | W1–W6 |

**Push hold:** no push to a deployment that reaches a database until `0034`, `0035` and their grants are applied on
that database (§13).

## 10. Owner questions

### 10.1 All answered — final rulings

This table folds in revision 1's block *Owner rulings, 2026-11-29* (its original wording is at `d10af67b`) and the
2026-11-30 revision of O-1.

| # | Question | Ruling | State |
| --- | --- | --- | --- |
| **O-1** | What status do today's texts start with? | **Revised 2026-11-30.** No starting statuses (there is no approval). Today's file texts are **version 1**, written by the seeding step: migration `0034` inserts version 1 as the empty document, so version 1 = the files of the running deploy (ADR 0188 R4). | ruled |
| **O-2** | A developer changes a file text after an edit: which shows? | The file text; the row turns „De revizuit"; you see old and new file text side by side and choose „Păstrez editarea mea" or „Folosesc textul din fișiere" | ruled |
| **O-3** | „Adaugă limbă" and language states? | **No.** Two languages only; no add-language screen, no language states, no landing page | ruled |
| **O-4** | Where is a Catalog-created row's text edited? | **In Traduceri, every language including Romanian.** Catalog keeps the row's data; its text fields link to Traduceri | ruled |
| **O-5** | How does git catch up? | Manual `pnpm translations:pull <environment>`; an automatic Action later, if wanted | ruled |
| **O-6** | The 429 page shows file text until the next pull: acceptable? | Yes | ruled |
| **O-7** | With the copy lock gone, a developer's change to a Romanian file text fails no test: acceptable? | Yes. **Consequence under revision 2:** the panel shows such a change as „De revizuit" only where an edit or a review reference sits on that key; elsewhere it is simply the new file text | ruled |
| **O-8** | The „Nou" marker? | Not needed; dropped | ruled |
| **O-9** | Audit viewing? | Edits, publishes and restores are audited; viewing is not | ruled |
| **O-10** | Limits | read 300/h, draft 300/h, publish 10/h, restore 10/h, preview 120/h | ruled |
| **O-11** | The panel's own new texts | Approved as drafted. They show in the panel like any other text, with no badge until edited | ruled |
| **O-12** | Inline editing and the side panel? | Both, as the lean design: inline for short texts, the panel for long, plural, select and e-mail texts | ruled |
| **O-13** | Word rules checked only by file tests? | Accepted; no word checks. A pull that brings a breaking edit turns a test red and the developer tells you | ruled |

### 10.2 Two behaviours the code needs and the design does not draw (each with a default)

| # | Question | Default |
| --- | --- | --- |
| **Q-A** | When the Romanian of a text changed and the Russian is still right (or the reverse), how do you clear „De revizuit" without retyping the text? | Under the row, the same side-by-side block as the file case shows the other language **before** and **now**, with one button, „Textul rămâne valabil", which clears it. Editing the flagged text clears it too. |
| **Q-B** | A release changed the placeholders of a text you had edited, so your text no longer fits. What does „Păstrez editarea mea" do? | It opens the side panel with your text and the blocking placeholder error (what is missing or extra). Nothing is saved until it fits; the site keeps showing the file text meanwhile. |

**Dated note, 2026-11-30 (W0 item 6).** Q-A and Q-B stand on their defaults: the owner's standing instruction of
2026-11-29 (relayed) is *"if any questions just continue … defaults"*. Recorded in ADR 0188 the same day.

## 11. Risks

| Risk | Mitigation |
| --- | --- |
| **Late defects (the delivery ruling)** cost rework across waves | Pure rules property-tested in W1; real-database checks in W2 and W3; ADR security read at W0; C1–C2 focused on the exposed parts |
| A published entry breaks key-based e2e or DOM assertions on the shared database | File-only mode in every test config (W3); the overrides-on spec runs only in C1, only against the **test** database (S8), and ends by appending an empty version |
| `connection()` does not behave as inferred on Next 16.4.6 | W3 verifies in source and against a fresh build before relying on it |
| Per-request read latency | One indexed single-row read, 250 ms deadline, file fallback, per-process memo by version id; `reviews` never read by customers |
| Two administrators edit at once | Server-side retry; only same-key races reach the user |
| The review-reference rule is subtle (§4 rules 4–5) | Stated as properties in W1; C2's logic reader is pointed at it |
| A heavy editing session meets 300 draft writes/h (every inline blur is a write) | The owner's figure; retunable without code beyond the constant |
| An edit that is valid ICU but reads wrong | The side panel's chips and the account e-mail preview through the real builder |
| Rulings held only in the lock's comments are lost | W0 item 3 before W1 |
| The ICU parser becomes a runtime dependency | Pinned 3.5.17; C2 security |
| A leaked app credential publishes copy | `0023`'s residual, the runbook cross-check (W2 item 3) |
| A restore-then-publish loop stores one complete version per pair (S2, residual) | The publish bucket, 10/h |
| The pull runs with an application-role URL that can write, on a developer machine (S6, owner-accepted residual by default) | Supplied per invocation behind the declared-environment check; a read-only role is the later hardening |
| A stolen staff session saves a phishing link into a text (S5) | Admission and the loader refuse URL-like and e-mail-like tokens absent from the file text |
| A request floods the loader while the database is slow (S3, N9) | Shared in-flight fetch per version, its own deadline, per-process back-off, throttled closed-code logging |
| Shared test database contention | W2's live suite and C4's live runs run alone |

## 12. Milestone acceptance criteria

- **M-1.** An administrator edits a Romanian and a Russian text and publishes; the next page in each locale shows them;
  no commit, deploy or cache call happened (C1 spec; A4-5).
- **M-2.** With the store unreachable, every customer page renders the file text with the same status code (A3-1, C1).
- **M-3.** No text that fails admission against the running deploy reaches next-intl: for random corrupt documents the
  rendered catalogue equals the files on those keys (A1-6, A3-2). **Must not:** a key path, an empty string or a
  different argument set renders.
- **M-4.** Statuses are exactly none / Nepublicat / De revizuit / Lipsă, derived; a pull plus its deploy changes no
  badge (§4; A1-7).
- **M-5.** Only `translation.edit` holders reach a translation route or page; every write is audited with no text
  (A4-1, A4-4).
- **M-6.** **The live system does not depend on git sync:** a deploy whose files were never pulled serves every
  published text (A4-5); a deploy whose files were pulled serves the same text, each entry inert (A1-6, A3-8).
- **M-7.** The copy lock is gone and the remaining gates fail in both directions (A1-11).
- **M-8.** Version 1 exists from the first deploy, empty; restoring it and publishing renders the files (A2-2, A4-6).
- **M-9.** C4's gates quoted from runs; the visual pass at 1440 × 900; the test audit done.

## 13. Owner obligations and push hold

1. **Q-A and Q-B** (§10.2), or let the defaults stand.
2. **Approve `migrate test` and the grants on the shared test database** for W2.
3. **Before any push that reaches a database:** on preview, and on production before the merge, apply `0034` and
   `0035` (this also writes version 1), run the structure queries and pre-grant probes, issue the grants exactly, and
   run the privilege test as `app_designs`, by the runbook sections. **[sec S7]** On preview that test is the
   milestone's privilege proof (A2-3) and its run quotes the „reached database … as role …" line. **Order:**
   migration, grant, code. **Without them:** the panel answers 503, and every page still renders the file text (D3).
4. **Defaults from the security read that stand unless you say otherwise:**
   - S5: refuse links and e-mail addresses a text did not already contain;
   - S6: the pull uses the application-role URL per invocation, accepted as a residual; a read-only role later.
   You also own S4's recovery path in the W2 runbook, if a staff session is ever stolen.
