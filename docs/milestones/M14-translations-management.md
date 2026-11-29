# M14 — Translations management: edit every language in the panel, live on „Publică"

Status: **Planned** (2026-11-29, architect). **Nothing is built and no wave is dispatchable** until:
- the owner answers the questions in §9;
- [ADR 0188](../decisions/0188-translations-are-edited-for-every-language-in-the-administration-panel-and-go-live-on-publish-as-an-overlay-over-the-deployed-files.md)
  has had a security read and is accepted.

W1a and W2 are the first dispatchable waves after that.

- **Branch:** not cut. Proposed: `m14-translations`, from `main` after M13 merges [inf: M13's branch is
  `claude/presets-admin-panel-54e212`, pushed 2026-11-28 per `docs/STATUS.md`; its merge state was not checked].
- **Numbering, checked 2026-11-29 [run: `git ls-tree` on `origin/main`, every remote branch and every local branch]:**
  - M14 and ADR 0188 are free, and are taken by this plan.
  - Migrations `0034` and `0035` are free, and are taken by this plan.
  - Whoever commits second after another branch lands re-checks.
- **Design:** the repository's `docs/design/mockups/Traduceri.dc.html` is the **Lot 3 S7 sketch** (frames S7A–S7F: one
  table, key / Romanian read-only / Russian editable) [run: its data script].
  - It is **not** the T1–T6 design that `docs/design/claude-design-brief-translations.md` asks for.
  - The owner will share a revision. The UI waves (W7) are gated on it. Storage, loader, service and sync run first.

## Owner summary (plain words)

- **What you get.** A „Traduceri" section, for administrators only.
  - You see every text the site and its e-mails show, in Romanian and Russian.
  - You edit any of them, **Romanian included**.
  - You mark texts „Aprobat", and press **„Publică"**.
- **When it goes live.** The very next page anyone opens shows the new text. There is no pull request, no deploy and no
  developer step.
- **The files in git stay the safety net.** If the database is down, or a text no longer fits the code after a release,
  the site shows the text from the files, and the panel marks that text „De revizuit". A page never breaks because of
  a translation.
- **What you cannot change.** The panel changes **words only**. The values the site fills in (`{price}`, a count) and
  the plural forms come from the code. They are shown as locked chips you cannot delete or invent.
- **Editing Romanian.** The panel first warns how many approved translations will become „De revizuit". Those
  translations keep showing; only their status changes, so you know to re-check them.
- **„Resetează la textul din fișier"** on each text undoes your change at the next „Publică".
- **Git catches up when the developer wants.** One command, `pnpm translations:pull`, copies the published texts into
  the two files. Nothing on the live site waits for it, and the site works the same if it is never run. An automatic
  nightly version can be added later if you want it (question O-5).
- **Not in this milestone, unless you say so:**
  - adding a new language from the panel (T5). A new language needs a small code change today;
  - the „Nou" marker for texts a release added.

## Evidence tiers

- **[owner]** The owner's requirement of 2026-11-29, relayed by the coordinator.
- **[doc]** A repository record, quoted with `file:line`.
- **[src]** Source at `65a27f58`, cited `file:line`. For an installed package, the version is named.
- **[run]** A command the architect ran: `git`, `grep`, `ls`, a Node or Python script over the catalogues. **No test,
  gate, build or browser was run.**
- **[build]** `apps/web/.next/prerender-manifest.json`, written 2026-11-29 16:52 by a build the architect did not run.
  `git log --since="2026-11-29 16:52" -- apps/web/src apps/web/next.config.ts` is empty [run].
- **[inf]** Inference, with what would falsify it.

## 0. Goal, scope, non-goals

**Goal.** An administrator edits, approves and publishes the text of every language, Romanian included, and it is live
on the next request with no deploy. The JSON files in git remain the typed baseline and the fallback. A developer brings
git up to date when they choose.

**In scope:**
- T1 Limbi (Romanian and Russian only).
- T2 Texte, with groups, filters, search, inline editing and bulk approval.
- T3 Editare text:
  - locked chips;
  - plural fields per target-language form;
  - select fields;
  - tag chips;
  - the e-mail preview;
  - the Romanian warning;
  - „Resetează la textul din fișier";
  - history.
- T4 as the „Catalog" source filter of T2.
- T6 Publicare traduceri, with history and restore.
- The storage, the live loader, every server reader, created catalogue rows, the copy-lock retirement, the pull command
  and the backup.

**Non-goals (each is an owner question with a default in §9):**
- T5 „Adaugă limbă", and the language states În lucru / Publicată / Dezactivată (O-3).
- The „Nou" marker (O-8).
- An automatic git sync (O-5).
- Editing a created catalogue row's Romanian in this panel (O-4).

## 1. What the owner asked, and what it changes [owner]

1. Every language is editable in the panel, **including Romanian**. This supersedes the copy lock and the brief's
   "Romanian is read-only here". It is recorded in ADR 0188's sweep table and D9.
2. A text is live on „Publică", with no PR and no deploy (ADR 0188 D3, D7).
3. Git sync is automatic, or a process that never blocks, and the live system does not depend on it (D10).
4. Simplest version that works (§3).
5. Two changes against the brief:
   - Romanian is editable, with the „De revizuit" warning (D6);
   - per-text reset to the file value (D2, D5).

## 2. What the code does today

### 2.1 Every place that reads translations [src, run]

| Reader | What it does | Sees an override after M14? |
| --- | --- | --- |
| `apps/web/src/i18n/request.ts:16-25, 35, 42-44` | The one request loader: a dynamic `import()` of each JSON, then the pseudo-locale transform | **Yes.** It becomes `loadEffectiveMessages` (W4a). |
| `apps/web/src/app/[locale]/layout.tsx:51` | `<NextIntlClientProvider>` with no `messages` prop. next-intl passes `await getMessages()`, the request config's catalogue (`next-intl@4.14.2`, `NextIntlClientProviderServer.js:23`). | **Yes**, through the request config. |
| `apps/web/src/i18n/content.ts` (2,928 lines) | Typed resolvers over a `ContentTranslator`. Holds no catalogue. | **Yes**, transparently. |
| `apps/web/src/i18n/use-content.ts:44-49` | `useTranslations()` from the provider | **Yes**, transparently. |
| `src/lib/server/mail/account-mail-messages.ts:11-12, 99-102, 120-131, 274-281` | `buildAccountMail` is documented as pure. It builds a translator over the imported JSON. Called from `queue-account-mail.ts`. | **W4b.** Callers pass the merged messages in; the builder stays pure. |
| `src/lib/server/contact/contact-production-ports.ts:17, 175-183` | The shop's notice, always in Romanian, over the imported `ro.json` | **W4b** |
| `src/lib/server/mail/staff-change-digest.ts:26, 50-56` | The digest's words, over the imported `ro.json` | **W4b** |
| `src/price-dashboard/accessory-source.ts:8, 35-38` and `romanian-cabinet-names.ts:8, 15-18` | **Module-scope** translators over `ro.json`, server-only | **W4b**: built per call |
| `src/lib/server/rate-limit/page-limit-response.ts:13-26` | The proxy's 429 page: two leaves read straight off both JSON files at module scope | **No, on purpose** (ADR 0188 *Consequences*; O-6). A database read on the refused-flood path is the load ADR 0187 d4 bounds. |
| `src/i18n/global.d.ts:1` | A type import only | — |
| `src/i18n/staff-audit-dashboard-copy.ts` | Resolvers over a translator | **Yes**, transparently |

- **Every source file that imports a catalogue JSON** [run]: the eight above (`global.d.ts`, `request.ts` and the six
  server modules). **Each of the six server modules, the two price-dashboard sources among them, begins
  `import "server-only"`** [src]. **No client module imports a catalogue.** So no text is frozen into a client bundle.
- **Client components still resolve copy, through the provider.** Book text is resolved on the client
  (`src/price-dashboard/kitchen-defaults-rows.tsx:1, 82, 103`, a `"use client"` file calling `resolveBookText`) [src].
  So created-row translations must travel **inside** the merged messages (W6).
- **Tests and harnesses.** 287 files under `apps/web/tests` import a catalogue JSON [run]. They keep reading the files,
  by key, in file-only mode (ADR 0188 D3).

### 2.2 Static routes that render copy [build, src]

**None.**
- The prerender manifest lists only `/_global-error` and `/_not-found`. These are Next's default English documents,
  and `next.config.ts:33-41` rewrites both to the `[locale]` catch-all.
- 28 of the 40 `[locale]` pages call `await connection()` [run: grep]. The other 12 are dynamic for other reasons; the
  manifest lists none of them [build].
- No `revalidateTag`, `unstable_cache` or `"use cache"` exists in `src` [run].

So no cache needs clearing on publish. The guard that keeps a future page from prerendering copy is W4a item 3.

### 2.3 Gates on the catalogue today, and which survive

| Gate | Where | After M14 |
| --- | --- | --- |
| Same ordered key set, no blank leaf (completeness) | `tests/i18n/catalogue-parity.test.ts:87-92` | **Survives** on the files |
| ICU argument and branch parity, with 18 listed `#` and number-skeleton divergences | `catalogue-parity.test.ts:35-68, 94-123` | **Survives.** Its signature reader moves to production and also drives save-time admission (W2). |
| Each locale's own CLDR plural categories | `catalogue-parity.test.ts:129-140` | **Survives**, and is applied at save time |
| The Romanian copy lock | `tests/i18n/romanian-copy-lock.test.ts:16-18`, `tests/support/approved-romanian-messages.ts` (2,764 lines) | **Retired** (W1b) |
| Declaration freshness | `tests/i18n/ro-declaration.test.ts:30-42`; `tests/i18n/request.test.ts:50-70` | **Survives.** `request.test.ts:54`'s early `return` on the lock is removed. |
| Golden output: a key-to-SHA-256 manifest of 588 fixtures | `tests/i18n/golden-output.test.ts:320-343` | **Survives.** The lock precondition is removed. Re-baselined only for the keys a pull changed. |
| Pseudo-locale length stress | `tests/i18n/pseudo-locale.test.ts`; `src/i18n/pseudo-locale.ts:58-63` | **Survives.** It runs after the merge. |
| No Romanian outside `src/messages` | `eslint.config.mjs:7-29, 519-542` | **Survives** |

**Copy-lock users (17 files) [run].**
- `romanian-copy-lock.test.ts` is the lock.
- `golden-output.test.ts` and `request.test.ts` use `isRomanianCopyApproved`.
- **10 read `APPROVED_ROMANIAN_MESSAGES`:**
  - `account/session/account-control-staff-menu-order.adversarial.test.ts`;
  - `e2e/contact-requests.e2e.spec.ts`;
  - `e2e/qa-8d-review-arrival.adversarial.e2e.spec.ts`;
  - `e2e/qa-8d-review-save-wait.adversarial.e2e.spec.ts`;
  - `e2e/qa-8d-review-scene.adversarial.e2e.spec.ts`;
  - `e2e/qa-8g-leave-while-waiting.adversarial.e2e.spec.ts`;
  - `e2e/save-limit-paused.e2e.spec.ts`;
  - `e2e/support/qa-m7c-c1-s3-back.ts`;
  - `room/qa-7d5b-sw-dishwasher-row.adversarial.test.ts`;
  - `staff/qa-m13-w3-menu.adversarial.dom.test.ts`.
- **4 mention it only in comments:**
  - `app/configurator/configure/preset-dialog-wording.w6c.qa.test.ts`;
  - `price/starting-price.adversarial.test.ts`;
  - `scene/overflow-warning.test.ts`;
  - `settings/global-settings-model.test.ts`.

### 2.4 Dashboard-created catalogue rows (M10, ADR 0178 A-21)

- A created row carries authored Romanian `name` and optional `description`, with no key and no Russian field
  (`0178:186-199`) [doc].
- `resolveBookText(translate, authored, key)` returns the authored word when `key` is absent
  (`src/i18n/content.ts:130-137`) [src].
- Its callers are `content.ts:2458` and the client `kitchen-defaults-rows.tsx:82, 103` [run].
- M14's answer is ADR 0188 D8, built in W6.

### 2.5 Roles, audit, limits, migrations

- **Capability.** `translation.edit` exists (`packages/configurator-domain/src/account/capabilities.ts:18`). Only the
  administrator holds it (`:56-59`); the operator's list (`:46-54`) omits it. No capability edit is needed.
- **Audit.**
  - `DASHBOARD_AUDIT_ACTIONS` (`packages/configurator-domain/src/staff/dashboard-audit-action.ts:38-48`): each detail
    is a closed list of codes and ids, never text (`:29-31`, shape `:229`).
  - The table: `0020_create_staff_audit_events.sql:1-40`.
  - Price drafts are audited per change (`price-draft-changed`), and publishes with `{sequenceNumber, changeCount}`
    (`:260`).
- **Limits.** ADR 0187 d5 gives each new staff route a per-account bucket that fails closed (`limit-policy.ts:595-659`
  for the preset buckets) [src].
- **Migrations and grants.**
  - The pattern is `0023`/`0024` (append-only versions plus a seeded singleton draft) [src].
  - The runbook sections `0031`–`0033` give the order: migration, structure queries, pre-grant probes, exact grant,
    privilege test as `app_designs`, preview then production
    (`docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md:1427-1914`) [doc].
  - **A grant is an owner-run runbook statement, never an executable line in a migration** (`:1792-1794`).

### 2.6 The catalogue's shape [run, over both files]

| Measure | ro | ru |
| --- | --- | --- |
| leaves | 1,738 | 1,738 |
| leaves with an argument or structure | 342 | 342 |
| plural leaves | 50 | 50 |
| select leaves | 2 | 2 |
| leaves with rich-text tags | 12 | 12 |
| plural or select nested in another | 0 | 0 |
| longer than 140 characters or multi-line | 102 | 109 |
| identical to Romanian | — | 47 |
| longest leaf | 441 characters | 595 characters (`claimDialog.question`) |

Both files are exactly `JSON.stringify(catalogue, null, 2) + "\n"` in UTF-8 [run]. That format is what the pull command
must reproduce.

## 3. Design (decided in ADR 0188; summarised here for the waves)

| # | Rule | ADR 0188 |
| --- | --- | --- |
| 1 | The files are the baseline. The database holds overrides and approvals only. | D1 |
| 2 | Migrations:<br>• `0034` `translation_versions`: append-only; the newest `sequence_number` is live; each row holds the **complete** overlay; restore goes through the draft.<br>• `0035` `translation_draft`: a seeded singleton with compare-and-set, and one server-side retry. | D2 |
| 3 | `loadEffectiveMessages(locale)`:<br>• a per-request read of **the newest version id only**, with a 250 ms deadline;<br>• `overrides` fetched only on a memo miss; `approvals` and `change_summary` never read;<br>• a per-process memo keyed by version id;<br>• falls back to the files on any failure;<br>• the pseudo-locale runs after the merge;<br>• `connection()`;<br>• file-only mode for tests, ignored under `VERCEL_ENV`. | D3 |
| 4 | Admission compares a text with the **same locale's deployed file** shape. Nothing is escaped silently. | D4 |
| 5 | An override is in one of three states against the deploy's file: **applies** (the stored file hash matches), **inert** (the file already equals its text, as after a pull) or **stale** (anything else, which renders the file and is „De revizuit"). | D5 |
| 6 | Status is derived from hashes, never stored. | D6 |
| 7 | „Publică" re-admits, inserts the next version, empties the draft and writes one audit row, in one transaction. | D7 |
| 8 | Created rows:<br>• their Romanian is edited in Catalog;<br>• their translations are keyed by row id and field;<br>• those translations travel inside the merged messages. | D8 |
| 9 | The copy lock is retired. Tests read the files by key. | D9 |
| 10 | Git catches up through `pnpm translations:pull <environment>`. | D10 |
| 11 | Languages stay declared in code in M14. | D11 |
| 12 | Access, limits and audit:<br>• `translation.edit`;<br>• per-account buckets;<br>• writes audited with codes;<br>• no "viewed" rows. | D12 |

**Module boundaries.**

| Module | Package | Holds | Must not |
| --- | --- | --- | --- |
| `apps/web/src/translations/` (new) | web, pure, **client-safe** | `icu-shape.ts` (moved from `tests/support/icu-signature.ts`), `override-admission.ts`, `editor-fields.ts` (ICU ⇄ editor fields), `catalogue-groups.ts` | import a database driver, `next/*`, a React module, `node:crypto` or `server-only`. Pure functions, unit-tested with `fast-check`. |
| `apps/web/src/lib/server/translations/` pure part (new) | web, pure, server-only | `translation-hashes.ts` (NFC plus `sha256Hex`), `effective-catalogue.ts` (merge and the three override states), `translation-status.ts` | do I/O. They are pure over their inputs; they are server-only only because they hash. |
| `packages/persistence/src/translation-*.ts` (new) | persistence | the port, statements, Neon store, fake store and test cleanup | know about ICU or statuses. It stores and returns `jsonb` documents. |
| `apps/web/src/lib/server/translations/` (new) | web, server-only | the store instance, `effective-messages.ts` (the loader), the draft, publish and restore services, and the panel read model | be imported by a client module |
| `apps/web/src/app/api/staff/translations/**` (new) | web routes | thin handlers: capability, cross-site guard, limits, audit (fail closed) | hold rules |
| `apps/web/src/app/[locale]/staff/translations/**`, `apps/web/src/staff/translations/**` (new) | web UI | T1, T2, T3, T6 | own a rule the read model already computes |
| `apps/web/scripts/translations-pull.ts` (new) | web script | the pull command | write anything but the three catalogue files |
| `packages/configurator-domain/src/staff/dashboard-audit-action.ts` | domain | the three new audit actions and their closed detail keys | carry text |

## 4. Status and data rules, as criteria (shared by W2, W5c and W7)

Notation, per locale *L* and key *K*:
- *F*: the deployed file text.
- *O*: the override after the pending draft, as text plus `fileHash`.
- *A*: the approval, as `textHash` plus `sourceHash`.
- *E*: the effective text, which is *O* when *O* applies, else *F*.
- *R*: the effective Romanian text of *K*.

1. **Each override is in exactly one state** (ADR 0188 D5):
   - **applies**: *K* is in the deploy's file for *L*, `hash(F) = O.fileHash`, and the text passes admission again;
   - **inert**: `F = O.text`. Status is computed **as if there were no *O***;
   - **stale**: everything else.

   **Must not:** a stale override reach next-intl. **Must not:** a removed key throw.
2. **Lipsă**: there is no *E*. Reachable only for created rows outside Romanian.
3. **De revizuit**, when any of these holds:
   - *O* is **stale**. An inert *O* never makes a row De revizuit;
   - an *A* exists for *L* ≠ ro, with `A.textHash = hash(E)` and `A.sourceHash ≠ hash(R)`;
   - an *A* exists, no *O* exists, and `A.textHash ≠ hash(F)`, meaning a release changed an approved file text.
4. **Aprobat**: `A.textHash = hash(E)`, and either *L* = ro or `A.sourceHash = hash(R)`.
5. **Ciornă**: everything else. **Baseline (O-1 default):**
   - Romanian with no *A* and no *O* is Aprobat;
   - every other locale with no *A* is Ciornă.
6. **Status is never a stored column.** Grep criterion: no `status` field in the version or draft documents.
7. **Editing Romanian *K*** changes *R*. Every *L* ≠ ro whose status was Aprobat for *K* becomes De revizuit. **No
   other key's status changes** (property).
8. **„Resetează la textul din fișier"** removes *O* at the next publish. *E* becomes *F*. An *A* whose `textHash =
   hash(F)` makes the row Aprobat again.
9. **Hash**: SHA-256 hex of the NFC text, through the existing `src/lib/server/sha256-hex.ts`.
   - That module begins `import "server-only"` and imports `node:crypto` [src], so **hashing and status run on the
     server**.
   - The client-safe modules (`icu-shape.ts`, `override-admission.ts`, `editor-fields.ts`) take no hash and import
     neither.
10. **A pull followed by its deploy changes no row's status** (inert, rule 1).

## 5. Limits (ADR 0187 d5 pattern; provisional, the owner may retune)

| Bucket (per account, fails closed) | Limit | Why this figure [inf] |
| --- | --- | --- |
| `staff-translations-read-by-account` (T1, T2 and T3 data, history) | 300 / h | Reduced by the owner 2026-11-29 (edits are rare) |
| `staff-translation-draft-by-account` (save, reset, approve, clear) | 300 / h | Reduced by the owner 2026-11-29 |
| `staff-translation-publish-by-account` | 10 / h | Each publish stores one overlay version (`0023`'s loop residual) |
| `staff-translation-restore-by-account` | 10 / h | The same reason |
| `staff-translation-preview-by-account` (e-mail preview) | 120 / h | The same as read, smaller |

## 6. Git sync: the options, honestly

| Option | Never blocks a publish? | New secret or resource | Lands in git how | Verdict |
| --- | --- | --- | --- | --- |
| **A. `pnpm translations:pull <environment>`, run by the developer** | Yes. It only reads. | **None.** The developer supplies the app-role URL for one invocation, behind the declared-environment check. `.env.prod.local` is never read (`environments-and-resources.md:68`). | The developer commits ro/ru JSON, `ro.d.json.ts` and the golden re-baseline for the printed keys, through the normal branch and PR. | **Recommended.** It is the simplest, it fits "pull from time to time when they want", and it is the only option whose commit is already CI-green. |
| **B. A scheduled GitHub Action** running A on a cron and pushing to a dedicated branch (`translations-sync`), no PR | Yes | A new repo secret with a read-capable production DB URL, and `contents: write` on that workflow. Both workflows are `contents: read` today (`ci.yml:37-38`, `deploy.yml:47-48`). The owner provisions both; add-only. | The branch is always current; the developer merges it when they want. [inf] Vercel builds a preview of each push. | **Optional upgrade (O-5).** It reuses A unchanged, so it adds no new logic. |
| C. A cron that commits straight to `main` | Yes | The same as B, plus write to `main` | Each run is a production deploy; it bypasses "merged on GitHub" (`WORKFLOW.md`); `main` CI goes red unless the declaration and golden steps run in the same commit | **Rejected** |
| D. A Vercel cron in the app that commits to GitHub | Yes | A GitHub write token inside the running application | — | **Rejected.** It is the most privileged option. |
| E. A panel button, „Descarcă fișierele", plus `pnpm translations:apply <file>` | Yes | None | Like A, by hand | **Fallback**, if the owner declines database access from the developer's machine |

**The live system never depends on any of these.** Criterion M-6 (§11) proves it: a deploy whose files were never
pulled serves every published text.

## 7. Waves

Every wave follows `docs/WORKFLOW.md`: implement, adversarial QA (which **gates** review), review at the named tier,
verify, commit, scribe.

Every brief:
- bans `git stash`, `git stash pop`, `git checkout -- .`, `git reset --hard` and `git clean` by name;
- leads with the complete changed-file list and bounds its report length (R7);
- names the ADRs to check against **intent** (WORKFLOW, *Dispatch the intent*).

"+ tests" means the wave's own paired test files. Production files over five are stated, with a mini-review.

**Shared-file groups.** Two waves in one slot never touch the same group.

| Group | Files |
| --- | --- |
| **COPY** | `apps/web/src/messages/ro.json`, `ru.json`, `ro.d.json.ts`, `apps/web/src/i18n/content.ts`, `apps/web/src/i18n/staff-audit-dashboard-copy.ts` |
| **LOCK** | `apps/web/tests/support/approved-romanian-messages.ts`, `apps/web/tests/i18n/romanian-copy-lock.test.ts`, `golden-output.test.ts`, `request.test.ts`, and the 14 user files of §2.3 |
| **SHAPE** | `apps/web/src/translations/icu-shape.ts`, `override-admission.ts`, `editor-fields.ts`; `apps/web/src/lib/server/translations/translation-hashes.ts`, `effective-catalogue.ts`, `translation-status.ts`; `apps/web/tests/support/icu-signature.ts`, `apps/web/tests/i18n/catalogue-parity.test.ts`, `pseudo-locale.test.ts`; `apps/web/package.json`, `pnpm-lock.yaml` |
| **PRIV** | `packages/persistence/tests/application-role-privileges.test.ts`, `docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md` |
| **PERS** | `packages/persistence/src/migrations/0034_*.sql`, `0035_*.sql`, `packages/persistence/src/translation-*.ts`, `fake-translation-store.ts`, `delete-translation-rows-for-tests.ts`, `packages/persistence/src/index.ts` |
| **I18N** | `apps/web/src/i18n/request.ts`, `apps/web/src/lib/server/translations/effective-messages.ts`, `translation-stores.ts`, `apps/web/playwright.config.ts`, `apps/web/vitest.config.ts` |
| **READERS** | `apps/web/src/lib/server/mail/account-mail-messages.ts`, `src/lib/server/account/queue-account-mail.ts`, `src/lib/server/contact/contact-production-ports.ts`, `src/lib/server/mail/staff-change-digest.ts`, `src/price-dashboard/accessory-source.ts`, `romanian-cabinet-names.ts` |
| **SVC** | `apps/web/src/lib/server/translations/translation-draft-service.ts`, `translation-publish-service.ts`, `translation-panel-read.ts`; `apps/web/src/translations/catalogue-groups.ts` |
| **ROUTES** | `apps/web/src/app/api/staff/translations/**` |
| **AUD** | `packages/configurator-domain/src/staff/dashboard-audit-action.ts` |
| **LP** | `apps/web/src/lib/server/rate-limit/limit-policy.ts`, its test |
| **NAV** | `apps/web/src/staff/staff-navigation-groups.ts`, `staff-nav-group.tsx`, `staff-shell.tsx`, `src/lib/server/staff/staff-page.ts`, and the NAVT tests M13 §7 lists |
| **UI** | `apps/web/src/app/[locale]/staff/translations/**`, `apps/web/src/staff/translations/**` |
| **PULL** | `apps/web/scripts/translations-pull.ts`, `apps/web/package.json` scripts entry (shared with SHAPE: never in one slot) |
| **BK** | `apps/web/src/lib/server/backup-price-dashboard.ts`, `docs/runbooks/design-db-restore.md` |

### W0 — Records (Coordinator-only for the commit; security read of ADR 0188)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | Commit this plan and ADR 0188 (Proposed) | the two files | — |
| 2 | Scribe: the dated pointers ADR 0188 *Records amended* lists | ADRs 0095, 0113, 0141, 0173, 0174, 0178, 0187 | ADR 0188 sweep table |
| 3 | Record the owner's answers to §9 as an amendment of ADR 0188, then re-read every wave below against them | ADR 0188, this plan | §9 |
| 4 | When the owner shares the revised design: copy it to `docs/design/mockups/`, check its sha256, add a dated note in `docs/design/README.md` | the mockup, `docs/design/README.md` | `docs/design/README.md` |
| 5 | Re-check the numbering (M14, 0188, 0034, 0035) on `origin/main`, every remote and every local branch | — | — |

**Acceptance:** items 1–3 and 5 done. Item 4 gates W7 only.

**Reading (`configurator-review-security`):**
- ADR 0188;
- this plan §2.5, §3–§5;
- `0023`, `0024`;
- the runbook `0031`–`0033` sections;
- ADR 0187 d3–d5;
- `dashboard-audit-action.ts:20-60, 229`.

### W1a — Recover the rulings held only in the copy lock's comments (scribe; docs only)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | List every dated owner ruling in a comment of `approved-romanian-messages.ts`. Mark each as already in an ADR (cite it) or not. | — | the file; ADR 0141; ADR 0136 decision 3 |
| 2 | Record each one not yet in a record, as ADR 0141 did: recovered, not re-measured, not generalised | a new finding ADR, or an amendment to 0141 | `documentation.md`, *A rule the owner described …* |

**Acceptance:**
- Every comment line that names an owner, a date or a ruling id (`R18`, `O-1`, …) is accounted for in the list.
- **W1b is not dispatched until this is committed.** Deletion before recovery loses the rulings from HEAD.

**Review tier:** Coordinator-only (records). The coordinator checks the list against
`grep -nE "owner|ruling|[0-9]{4}-[0-9]{2}-[0-9]{2}|R[0-9]+|O-[0-9]+" approved-romanian-messages.ts`, run as
`rtk proxy`.

### W1b — Retire the copy lock (Light: QA + one combined reviewer; 0 production files, about 16 test files, stated)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | Delete the lock and its test | LOCK: `approved-romanian-messages.ts`, `romanian-copy-lock.test.ts` | ADR 0188 D9; ADR 0095 d2 |
| 2 | Remove the lock precondition from golden output. The hashes and the fixture count stay. | LOCK: `golden-output.test.ts` | `golden-output.test.ts:320-343` |
| 3 | Make the declaration freshness gate unconditional | LOCK: `request.test.ts` | `request.test.ts:50-70` |
| 4 | The 10 readers of §2.3 read `ro.json` by key, or assert the descriptor where they relied on independence | LOCK: the 10 files | ADR 0095 d2 layers 2–3 |
| 5 | Repoint the 4 comment-only mentions | the 4 files | — |

**Acceptance:**
- **B1-1.** `grep -rn "approved-romanian-messages\|APPROVED_ROMANIAN_MESSAGES\|isRomanianCopyApproved" apps/web` returns
  nothing. Run as `rtk proxy` (R9).
- **B1-2.** The golden-output and declaration gates go **red** when one `ro.json` leaf is changed in a scratch copy, and
  **green** when it is restored (R6, both directions). **Must not:** either gate skips or returns early.
- **B1-3.** Each rewritten test fails when its component renders the wrong key. QA proves one per file by a mutation
  that swaps the key.
- **B1-4.** The e2e specs among the 10 run green in file-only mode. They wait for W4a's mode, so QA runs them after W4a,
  or with no published translation version on the database the e2e server reads.

**QA reading:** this wave; ADR 0095 d2 and Consequences; ADR 0188 D9; `engineering-conventions.md`, *Three guards …*.
**Reviewer reading:** the same, plus the diff.

### W2 — Shape, admission, overlay, status (Full + security, for the dependency; 6 production files, stated; mini-review: `package.json` is one line)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | Move the signature reader to production. The parity and pseudo-locale tests import it from there. Promote the ICU parser to `dependencies`. | SHAPE: `src/translations/icu-shape.ts` (from `tests/support/icu-signature.ts`), `apps/web/package.json`, `pnpm-lock.yaml` | ADR 0188 D4; ADR 0095 Amendment D; `catalogue-parity.test.ts` |
| 2 | `admitOverride({locale, key, text, deployedText})` gives admitted, or refused with a code (`unparseable`, `shape-differs`, `syntax-typed`, `too-long`, `not-nfc`, `control-character`). **Client-safe.** | SHAPE: `src/translations/override-admission.ts` | D4 |
| 3 | `translationHash(text)`: NFC, then `sha256Hex`. Server-only. | SHAPE: `src/lib/server/translations/translation-hashes.ts` | `src/lib/server/sha256-hex.ts` |
| 4 | `mergeOverlay(files, overrides, locale)` gives `{messages, stateByKey}`, with each override **applies**, **inert** or **stale** per §4 rule 1 | SHAPE: `src/lib/server/translations/effective-catalogue.ts` | D5; §4 |
| 5 | `deriveStatus(...)` per §4 rules 2–8; `romanianEditImpact(key)` gives *N* | SHAPE: `src/lib/server/translations/translation-status.ts` | D6; §4 |

The namespace-to-group map moves to W5c, which is its first reader.

**Acceptance (properties for `fast-check`):**
- **A2-1. Identity.** For every leaf of both files, `admitOverride` with `text = deployedText` is admitted. All
  3,476 leaves, swept, not sampled.
- **A2-2. Chips are locked.** For each of the 342 structured leaves per locale, removing, duplicating or renaming any
  argument, `#`, tag or branch is refused with `shape-differs`.
- **A2-3. Literal words are free.** Replacing any literal run with arbitrary text drawn from letters, digits, spaces,
  Romanian and Russian letters, „ ” « » and a lone `'` not next to a syntax character is admitted.
- **A2-4. Typed syntax is refused, never escaped.** A literal run containing `{`, `}`, `<`, `>`, `''`, `'{`, or `#`
  inside a plural arm gives `syntax-typed`. **Must not:** the stored text differs from what was typed.
- **A2-5. Locale's own categories.** A Russian plural with exactly `one`/`few`/`many`/`other` is admitted. The same
  text with Romanian's three categories is refused. Romanian, the reverse.
- **A2-6. The 18 divergences hold.** Each key in `EXPECTED_POUND_DIVERGENCES` admits its own file text in its own
  locale, and is refused against the other locale's shape.
- **A2-7. Merge and the three states.**
  - A removed key and a changed file hash are **stale**: `messages` is byte-equal to the files for those keys.
  - An override equal to the file is **inert**.
  - An override over its own file hash **applies**.
  - Merge is pure, and idempotent over the same input.
- **A2-8. Status.** A table test covers each §4 row.
  - **Property:** editing the Romanian of one key changes the status of no other key.
  - **Property (§4 rule 10):** for random overlays, writing each override's text into the files (a simulated pull)
    and merging again changes **no** row's status and no rendered text.
- **A2-10. The client-safe boundary.** `apps/web/src/translations/**` imports no database driver, no `next/*`, no
  `react`, no `node:crypto` and no `server-only`. Grep criterion.

**QA reading:** this wave; ADR 0188 D4–D6; §2.6, §4; `catalogue-parity.test.ts`; `icu-signature.ts`;
`pseudo-locale.ts:65-75`; the `javascript-testing-expert` skill for properties.
**Logic reviewer reading:** the same; ADR 0095 Amendment D.
**Clean-code reviewer reading:** the diff; `engineering-conventions.md`.
**Security reviewer reading:** the dependency change and the `pnpm-lock.yaml` diff; ADR 0188 D4.

### W3a — Migrations `0034`, `0035`, grants and runbook (Full + security)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | `0034_create_translation_versions.sql`, in `0023`'s shape:<br>• `id` nanoid;<br>• `sequence_number` unique, > 0;<br>• `overrides` and `approvals` `jsonb` objects of at most 4 MiB;<br>• `change_summary` `jsonb` array of at most 4 MiB;<br>• `change_count` ≥ 0;<br>• `published_at` default `now()`;<br>• `published_by_account_id` with its shape;<br>• no foreign key. | PERS: new SQL | `0023:1-85`; ADR 0188 D2 |
| 2 | `0035_create_translation_draft.sql`, in `0024`'s shape:<br>• a singleton;<br>• `revision` ≥ 0;<br>• `changes` `jsonb` object of at most 4 MiB;<br>• `base_version_id`, `updated_at`, `updated_by_account_id`;<br>• seeded with `insert … on conflict do nothing`. | PERS: new SQL | `0024:1-62` |
| 3 | Runbook sections for `0034` and `0035`, in the `0033` form:<br>• structure queries;<br>• `pg_default_acl`;<br>• pre-grant probes;<br>• exact grants;<br>• privilege test;<br>• preview then production;<br>• "do not use `deploy.yml`". | PRIV: runbook | runbook `:1774-1914` |
| 4 | Privilege test arms for both tables: the loop arms, the dedicated arms, and negative controls refused with `42501` | PRIV: `application-role-privileges.test.ts` | the `0033` arms |

**Acceptance:**
- **A3-1.** The unattended screen accepts both files (`migration-safety.ts`). Neither file contains a `GRANT`.
- **A3-2.** The headers state, for each table:
  - the exact grant;
  - "no UPDATE, DELETE or TRUNCATE on versions";
  - "no INSERT or DELETE on the draft";
  - the 4 MiB reason;
  - the frozen-bytes warning;
  - the ledger before and after (1–33 → 34 → 35).
- **A3-3.** As `app_designs`, after the grant:
  - may: insert a version without `published_at`; update the draft's named columns;
  - may not: update or delete a version; insert or delete a draft row; update `singleton`; insert `published_at`.

  Each arm is **red before the grant and never skipped**.
- **A3-4.** The runbook states the residual of ADR 0188 *Consequences* (a leaked credential can publish copy without an
  audit row) and the cross-check query that detects it.

**QA reading:** this wave; `0023`, `0024`; the runbook `0031`–`0033` sections; ADR 0188 D2; `migration-safety.ts`.
**Logic reviewer reading:** the same; ADR 0188 D2, D7 (what each column must hold for publish and restore).
**Clean-code reviewer reading:** the diff; the header style of `0023` and `0033`.
**Security reviewer reading:** the same as QA; ADR 0188 *Consequences* (residuals); `environments-and-resources.md`.

### W3b — The translation store (Full + security; 6 production files, stated; mini-review: `index.ts` is exports only)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | The port and types:<br>• `readNewestVersionId()` gives found (`id`, `sequenceNumber`) or none;<br>• `readOverrides(versionId)`;<br>• `readApprovals(versionId)`, for the panel only;<br>• `readVersions(page)`;<br>• `readVersion(id)`;<br>• `readDraft()`;<br>• `writeDraft(expectedRevision, changes, actor)` gives written or `changed-meanwhile`;<br>• `publish(expectedSequence, content, summary, count, actor, auditRow)` gives published or `changed-meanwhile`.<br>Failures are `DashboardStoreError` (`unavailable` or `failed`). | PERS: `translation-store.ts` | `price-book-statements.ts`; `dashboard-store-shapes.ts` |
| 2 | The statements | PERS: `translation-statements.ts` | the same |
| 3 | The Neon store. `publish` inserts the version, resets the draft and inserts the audit row in **one** transaction. | PERS: `neon-translation-store.ts` | `neon-price-book-store.ts` |
| 4 | The fake store, with the same contract | PERS: `fake-translation-store.ts` | `fake-price-book-store.ts` |
| 5 | Test cleanup for the test database only; exports | PERS: `delete-translation-rows-for-tests.ts`, `index.ts` | `delete-designs-for-tests.ts`; `require-test-runner.ts` |

**Acceptance:**
- **A3-5.** A contract suite runs against both the fake and the live test database. It is skipped only where no test
  database exists, and says so.
- **A3-6.** Two concurrent `publish` calls at the same expected sequence give exactly one version and one
  `changed-meanwhile`. The draft is reset exactly once.
- **A3-7.** If the audit insert fails, no version exists and the draft is unchanged.
- **A3-8.** The store's own planned statements pass the privilege test as `app_designs` (the "store arm" of `0033`).
- **A3-9.** `readNewestVersionId()` selects `id` and `sequence_number` only. `readOverrides(id)` selects `overrides`
  only. Neither selects `approvals` or `change_summary`. Checked on the statement text, and on the fake by recording
  the columns asked for.

**QA reading:** this wave; ADR 0188 D2, D3 (read scope), D7; `price-book-statements.ts`; `neon-price-book-store.ts`;
`fake-price-book-store.ts`; `retry-on-transient-failure.ts`.
**Logic reviewer reading:** the same.
**Clean-code reviewer reading:** the diff; `engineering-conventions.md`.
**Security reviewer reading:** the statements; the W3a grants; `require-test-runner.ts`; the test-only delete helper's
guard.

### W4a — The live loader (Full + security)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | `loadEffectiveMessages(locale)` and the store instance, per ADR 0188 D3 | I18N: `effective-messages.ts`, `translation-stores.ts` | D3, D5; `active-price-book.ts:29-63`; `retry-on-transient-failure.ts` |
| 2 | `request.ts` uses it. The pseudo-locale transform runs after the merge. | I18N: `request.ts` | `request.ts:16-46`; `pseudo-locale.ts:58-63` |
| 3 | Prerender guard:<br>• verify in the installed Next 16.4.6 source that `connection()` inside the request config opts the route out, and cite `file:line`;<br>• then call it;<br>• add a check that the prerender manifest of the e2e build lists no `[locale]` route. | I18N | §2.2; `documentation.md`, *Label the evidence tier* |
| 4 | File-only mode for test runs:<br>• opt-in variable `LEMNARIA_TRANSLATIONS_FILES_ONLY=1`, set in the vitest and Playwright configs;<br>• ignored when `VERCEL_ENV` is `preview` or `production` (confirm the values in Vercel's docs);<br>• added to `.env.example` by name. | I18N: `vitest.config.ts`, `playwright.config.ts` | `environments-and-resources.md` (add-only) |

**Acceptance:**
- **A4-1.** With a store that throws, times out (more than 250 ms) or returns an unparseable row, each page in a sample
  renders the file catalogue:
  - one log line names the cause;
  - **the status code equals the file-only render's**;
  - **must not:** an override reaches the output.
- **A4-2.** With a published override that applies, the next render shows it. With one whose file hash differs, it shows
  the file text.
- **A4-3.** One request performs **at most one** store read, however many translators it builds (the `cache()` memo).
  - That read is `readNewestVersionId()`.
  - `readOverrides` runs only on a process-memo miss: two requests at the same version id fetch, parse and admit the
    overlay **once** per process (a counted spy).
  - **Must not:** the customer loader calls `readApprovals` or reads `change_summary` (a spy at zero).
- **A4-4.** In file-only mode, the store is never called.
  - With `VERCEL_ENV=preview` or `VERCEL_ENV=production` and the flag set, the store **is** called.
  - With `VERCEL_ENV=development` and the flag set, it is not.
- **A4-5.** The pseudo-locale output over a merged catalogue is the transform of the merged text, not of the file text.
- **A4-6.** `rtk proxy grep -rn "revalidateTag\|unstable_cache\|use cache" apps/web/src` stays empty. A later wave that
  adds one fails a test that greps for it.

**QA reading:** this wave; ADR 0188 D3, D5; ADR 0187 d3; `request.ts`; `layout.tsx`; `next-intl`'s
`NextIntlClientProviderServer.js`; `pseudo-locale.ts:58-63`.
**Logic reviewer reading:** the same; `active-price-book.ts:29-63` (the per-request precedent).
**Clean-code reviewer reading:** the diff; `engineering-conventions.md`.
**Security reviewer reading:** the same as QA, plus the flag's guard and `environments-and-resources.md` (add-only).

### W4b — The server readers (Full; 6 production files, stated; mini-review: `queue-account-mail.ts` changes one call)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | `buildAccountMail(request, messages)`: still pure. The caller loads the effective messages of the mail's locale. | READERS: `account-mail-messages.ts`, `queue-account-mail.ts` | `account-mail-messages.ts:99-131, 274-281` |
| 2 | The shop's notice uses the effective Romanian | READERS: `contact-production-ports.ts` | `:170-195` |
| 3 | The digest uses the effective Romanian | READERS: `staff-change-digest.ts` | `:26-60` |
| 4 | The price-dashboard names: build the translator per call, not at module scope | READERS: `accessory-source.ts`, `romanian-cabinet-names.ts` | `:8, 15-38` |
| 5 | Pin the 429 page as file-only, with a comment naming ADR 0188 and ADR 0187 d4 | test only, on `page-limit-response.ts` | ADR 0187 d4 |

**Acceptance:**
- **A4-7.** For each reader, an applying override of one of its keys appears in its output. A store failure gives the
  file text, and the mail or notice is still built.
- **A4-8.** `buildAccountMail` performs no I/O: a test runs it with no store present.
- **A4-9.** The 429 page's words equal the files' words with a published override present. **Must not:** a store read
  on that path (a spy at zero).

**QA reading:** this wave; ADR 0188 D3 and *Consequences* (the 429 exception); ADR 0187 d4; the six files' cited lines.
**Logic reviewer reading:** the same; ADR 0154 (mail port) for `buildAccountMail`'s purity.
**Clean-code reviewer reading:** the diff.

### W5a — Draft service, draft route, audit actions, limits (Full + security; 5 production files plus COPY leaves)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | The draft service, with four kinds of change:<br>• `set {locale, key, text}`, admitted against the running deploy's file (D4), storing `fileHash`;<br>• `reset {locale, key}`;<br>• `approve {locale, keys[]}`, storing `textHash` and `sourceHash`;<br>• `clear {locale, rowKey}`, created rows only.<br>A refused compare-and-set is retried **once** server-side. | SVC: `translation-draft-service.ts` | D2, D4, D6 |
| 2 | `PUT /api/staff/translations/draft`, with:<br>• `translation.edit` on a confirmed address;<br>• the cross-site guard;<br>• the body limit;<br>• `force-dynamic`. | ROUTES | `api/staff/prices/draft/route.ts`; `cross-site-request.ts`; `read-body-with-limit.ts` |
| 3 | The three audit actions and their closed detail keys (D12) | AUD | `dashboard-audit-action.ts:20-60, 194-262, 474` |
| 4 | The buckets of §5 | LP | `limit-policy.ts:595-659`; ADR 0187 d5 |
| 5 | The audit page's words for the three actions | COPY: `staff-audit-dashboard-copy.ts`, `ro.json`, `ru.json`, `ro.d.json.ts` | `staff-audit-dashboard-copy.ts` |

**Acceptance:**
- **A5-1.**
  - An operator gets 403.
  - A client gets 403.
  - A session with an unconfirmed address gets 403.
  - A cross-site request is refused.

  None of them writes a row.
- **A5-2.** A refused text (`shape-differs`, …) leaves the draft revision unchanged and writes no audit row.
- **A5-3.** Two saves of **different** keys from two sessions at the same revision both land: one server-side retry
  each. Two saves of the **same** key: the second gets `changed-meanwhile`.
- **A5-4.** Every accepted request writes exactly one `translation-draft-changed` row, in the same transaction.
  - A single-key change has detail `{locale, kind, key}`.
  - „Aprobă selecția" writes **one** row, `{locale, kind: "approve", count}`, whatever the count.
  - If the audit write fails, the draft write fails too.
- **A5-5.** Approving keys stores hashes, never text. The audit detail holds no text: a property over random input
  texts finds no input substring in `detail`.
- **A5-6.** The 1,201st draft write in an hour gets 429. A limiter store failure refuses (fails closed).

**QA reading:** this wave; ADR 0188 D2, D4, D6, D12; §4, §5; `api/staff/prices/draft/route.ts`;
`dashboard-audit-action.ts`; `limit-policy.ts:595-659`; ADR 0187 d5.
**Logic reviewer reading:** the same; ADR 0173 P-L3-3.
**Clean-code reviewer reading:** the diff; `engineering-conventions.md`.
**Security reviewer reading:** the same as QA; `cross-site-request.ts`; `read-body-with-limit.ts`;
`require-capability.ts`.

### W5b — Publish, versions, restore (Full + security)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | The publish service:<br>• re-admit every pending text;<br>• refuse the **whole** publish, naming the keys, if any no longer fits the running deploy (`stale-against-files`);<br>• compose the complete overlay and approvals;<br>• write the change summary and count;<br>• publish in one transaction. | SVC: `translation-publish-service.ts` | D2, D7 |
| 2 | `POST /api/staff/translations/publish`, with a confirm of the shown count | ROUTES | `api/staff/prices/publish/route.ts` |
| 3 | `GET /api/staff/translations/versions` (paged) and `GET …/versions/[id]` | ROUTES | `api/staff/prices/versions/**` |
| 4 | `POST …/versions/[id]/restore`: an older overlay into the draft (`translation-restored-to-draft`) | ROUTES, SVC | ADR 0178 restore |

**Acceptance:**
- **A5-7. Live on publish.** After a publish returns 200, the next request in that locale renders the new text:
  - it is an integration test through the real request config with the fake store;
  - no deploy, cache call or file write happens in between (spies).
- **A5-8.** A publish with a pending text whose file changed since the save is refused whole. Nothing is inserted, and
  the draft is unchanged.
- **A5-9.** Racing publishes give exactly one new version (A3-6 through the route).
- **A5-10.** The version holds the **complete** overlay. Restoring version *n* and publishing yields a newest version
  whose overlay equals *n*'s, byte for byte in the `jsonb` (a property over random edit sequences).
- **A5-11.** „Reset" of a key, then publish: the newest overlay has no entry for it, and the page renders the file
  text.
- **A5-11b.** Restore into a draft holding *n* pending changes: the route refuses without `confirmDropped: n`, and with
  it, replaces them (ADR 0188 D7).

**QA reading:** this wave; ADR 0188 D2, D5, D7; `api/staff/prices/publish/route.ts`; `api/staff/prices/versions/**`;
ADR 0178 (restore to draft).
**Logic reviewer reading:** the same.
**Clean-code reviewer reading:** the diff.
**Security reviewer reading:** the same as QA; ADR 0188 *Consequences* (the publish loop residual); W3a's grants.

### W5c — The panel read model (Full)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | T1 figures per locale: aprobat, ciornă, lipsă and de revizuit counts, „De publicat: N", created-row gaps | SVC: `translation-panel-read.ts` | D6; brief T1 |
| 2 | T2 rows:<br>• group, namespace, key, Romanian, text, status and flags (identical to Romanian, much longer than Romanian, stale override);<br>• search over key, Romanian and text;<br>• status and source filters. | SVC | brief T2; §4 |
| 3 | T3 history: the last 5 distinct texts of a key, with who and when. It is read from the `change_summary` of the newest 100 versions, **never from their whole overlays**. | SVC; PERS adds `readChangeSummaries(limit)` | D2 |
| 4 | `GET /api/staff/translations` and `GET …/[locale]/[key]` | ROUTES | — |
| 5 | The namespace-to-group map from the brief's table, updated for the 61 namespaces of §2.6, with „Nesortate" | SVC: `src/translations/catalogue-groups.ts` (client-safe) | brief, *Grouping* |

**Acceptance:**
- **A5-12.** The four counts sum to the locale's row count (1,738 plus created rows), for random overlays.
- **A5-13.** A row is flagged "much longer" when its text is more than 1.3× the Romanian length [inf: the brief's "~30%
  longer"]. The flag is a warning that never blocks saving.
- **A5-14.** Search is case- and diacritic-insensitive, and finds a key, a Romanian substring or a translation
  substring. Empty results are an empty list, not an error.
- **A5-15.** The read writes **no** audit row (ADR 0188 D12; O-9 default). It is counted in the read bucket.
- **A5-16.** The history read selects `change_summary` and identity columns only. **Must not:** it selects `overrides`
  or `approvals` across versions (statement text, and the fake's recorded columns).
- **A5-17. Groups.** Every namespace in `ro.json` maps to exactly one group. A namespace in „Nesortate" fails the test,
  and the message names the namespace.

**QA reading:** this wave; ADR 0188 D2, D6; §4; the brief, T1, T2, T3 and *Grouping*; W2's `translation-status.ts`.
**Logic reviewer reading:** the same.
**Clean-code reviewer reading:** the diff.

### W6 — Created catalogue rows (Full; COPY group)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | The loader injects a locale's created-row texts into the merged messages, under a reserved namespace that is absent from `ro.json`, read raw (not as ICU) | I18N: `effective-messages.ts` | D8; ADR 0178 A-21 |
| 2 | `resolveBookText` takes the row's identity and reads the reserved entry before the authored word | COPY: `content.ts:130-137, 2458` | `content.ts:124-175` |
| 3 | The client caller passes the identity | `src/price-dashboard/kitchen-defaults-rows.tsx:82, 103` | — |
| 4 | The read model lists created rows from the active book as source „Catalog". Their Romanian is read-only, with a link to the item. | SVC: `translation-panel-read.ts` | brief T4 |
| 5 | The draft service: `set` and `clear` for created rows, outside Romanian only; the source hash comes from the active book's authored Romanian | SVC: `translation-draft-service.ts` | D6, D8 |

**Acceptance:**
- **A6-1.** A created cabinet with a published Russian name shows it in `/ru` on the customer price breakdown (server)
  and in the kitchen defaults rows (client). In `/ro` it shows the authored Romanian.
- **A6-2.** Changing the authored Romanian through a price publish makes the Russian entry „De revizuit". It keeps
  rendering.
- **A6-3.** A row deleted from the book leaves an inert entry. **Must not:** a throw or a render of the entry.
- **A6-4.** A Russian created-row text containing `{`, `'` or `<` renders verbatim (raw, not ICU).
- **A6-5.** A Romanian `set` on a created row is refused (`edited-in-catalog`).

**QA reading:** this wave; ADR 0188 D8; ADR 0178 A-21; ADR 0106 decisions 1–2; `content.ts:124-175, 2458`;
`kitchen-defaults-rows.tsx:82, 103`; `tests/i18n/price-book-text.test.ts`.
**Logic reviewer reading:** the same; `packages/configurator-domain/src/pricing/price-book.ts:100-120, 190-205`.
**Clean-code reviewer reading:** the diff.

### W7 — UI (Light + visual; each gated on W0 item 4 and the O answers; COPY in each, so the four run sequentially)

| Wave | Items (≤5 each) | Files | Reading |
| --- | --- | --- | --- |
| **W7a** — nav and T1 | „Traduceri" in the staff navigation, shown to `translation.edit` holders only; T1 for ro and ru; the 403 for an operator | NAV; UI: `staff/translations/page.tsx`, `languages-overview.tsx`; COPY | the revised mockup; brief T1; ADR 0174 O-L3-3; M13 §7 NAVT |
| **W7b** — T2 | The tree and group select (mobile); filters; search with highlight; inline edit of one-line texts (save on blur or Ctrl/⌘+Enter; ↑↓, Enter, Esc); „Aprobă selecția" with a count and a confirm | UI: `[locale]/page.tsx`, `texts-list.tsx`, `texts-filters.tsx`, `use-text-row-save.ts`; COPY | brief T2; W5c |
| **W7c** — T3 | Chips for arguments, `#` and tags; plural fields per target-locale category with example numbers; select fields per branch; the Romanian warning with *N*; „Resetează la textul din fișier"; history with „Restaurează" (a draft `set`) | UI: `text-editor.tsx`, `editor-fields.ts` (SHAPE), `placeholder-chip.tsx`, `plural-fields.tsx`; COPY | D4, D6; brief T3 |
| **W7d** — e-mail preview and T6 | The preview renders through the real builders (`buildAccountMail`, the notice, the digest) with the edited text; T6 shows changes since the last publish, „Publică" with a confirm, success, history and restore | UI: `mail-preview.tsx`, `publish/page.tsx`, `publish-panel.tsx`, `versions-history.tsx`; COPY | brief T6; W5b |

**Acceptance (all four):**
- **A7-1.** At 1440 × 900 and 390 × 844, captured (not computed):
  - nothing scrolls horizontally;
  - targets are 44 px;
  - statuses carry text;
  - the brief's state list is drawn: loading, list, editing, saved, save error, placeholder error, empty filter, no
    result, T6 empty, 403.
- **A7-2.** A chip cannot be deleted or typed. `editor-fields.ts` round-trips every one of the 3,476 file leaves: the
  fields of a leaf, unchanged, serialise to exactly that leaf (property).
- **A7-3.** A Russian plural shows exactly 4 fields, with examples 1, 3, 5 and 21 [inf: one per category]. A Romanian
  plural shows 3.
- **A7-4.** The Romanian save shows *N* before it writes. *N* equals W2's `romanianEditImpact` for that key.
- **A7-5.** A save error keeps the typed text in the field (S7E's rule).

**Implementer reading for every W7 wave:** the revised mockup; the brief; ADR 0188 D4, D6, D12; the wave's W5
dependencies.
**QA reading (each W7 wave):** the same; A7-1 to A7-5; `browser-and-visual-qa.md`.
**Combined reviewer reading (each W7 wave):** the same, plus the diff; `engineering-conventions.md`.
**Visual reviewer reading (each W7 wave):** the revised mockup's frames for that wave; `browser-and-visual-qa.md`; the
captures at 1440 × 900 and 390 × 844.

### W8a — `pnpm translations:pull <environment>` (Full; PULL; runbook)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | The command:<br>• declared-environment check before connecting, with no URL, host or credential in any message;<br>• reads the newest version through the store;<br>• applies W2's merge against the working tree's files. | PULL: `scripts/translations-pull.ts`; `package.json` script | D10; `migration-target.ts`; `environments-and-resources.md:68-110` |
| 2 | Writes `ro.json` and `ru.json` as `JSON.stringify(x, null, 2) + "\n"`, in the existing key order | PULL | §2.6 |
| 3 | Regenerates `ro.d.json.ts` in next-intl's format | PULL | `ro-declaration.test.ts` |
| 4 | Prints the changed keys and a ready line for the commit message | PULL | ADR 0095 Consequences |
| 5 | Runbook `docs/runbooks/pulling-published-translations-into-the-files.md`: when, how, the golden re-baseline for the printed keys only, and that the live site never waits for it | the runbook | D10; §6 |

**Acceptance:**
- **A8-1.** With no applying override, the three files are byte-identical before and after (`cmp`).
- **A8-2.** Run twice, the second run changes nothing.
- **A8-3.** After a run, the whole web suite is green, **except**:
  - golden output, which fails only on the printed keys;
  - a wording-rule test that a printed key's text breaks. These are the tests named in ADR 0188 *Consequences*: the
    M10 copy rules, the address and plural grammar, and `price-book-text`'s Romanian equality.

  The runbook tells the developer to run the web suite after a pull, and to report a wording-rule failure to the
  administrator rather than edit the words (O-13; ADR 0095 d4's prohibition).
- **A8-4.** A mismatched environment label exits non-zero, having connected to nothing (a spy on the driver).
- **A8-5.** Created-row texts are never written to a file.
- **A8-6.** The command never reads `.env.prod.local`. Grep criterion over the script.

**QA reading:** this wave; ADR 0188 D5, D10; §2.6, §6; `migration-target.ts`; `environments-and-resources.md:55-110`;
`ro-declaration.test.ts`; `golden-output.test.ts`; ADR 0095 Consequences.
**Logic reviewer reading:** the same.
**Clean-code reviewer reading:** the diff; `engineering-conventions.md`.

### W8b — Backup (Full + security; BK)

| # | Item | Files | Reading |
| --- | --- | --- | --- |
| 1 | The nightly price-dashboard export (03:45) also carries `translation_versions` and `translation_draft` | BK: `backup-price-dashboard.ts` | `backup-price-dashboard.ts`; `vercel.json` |
| 2 | The restore notes | BK: `docs/runbooks/design-db-restore.md` | — |

**Acceptance:**
- **A8-7.** The export holds every version row and the draft. A restore drill on the test database brings them back
  with sequence numbers intact.
- **A8-8.** No sixth cron is added.

**QA reading:** this wave; `backup-price-dashboard.ts`; `docs/runbooks/design-db-restore.md`; W3a's tables.
**Logic reviewer reading:** the same.
**Clean-code reviewer reading:** the diff.
**Security reviewer reading:** the same; the Blob path and access of the existing export.

### W9 — Close (Full QA; visual; test audit)

1. A dedicated live e2e spec on the test database, with overrides **on**:
   - publish a Russian and a Romanian text, and the next page shows both;
   - make the store unreachable, and the file text shows, with an unchanged status code;
   - reset, publish, and the file text shows.

   The spec cleans its rows up with the test-only helper.
2. The visual pass of W7 on the real surface.
3. The test audit (`configurator-test-auditor`). A "cannot fail" finding keeps M14 open.
4. The scribe's close-out.

**QA reading:** §11; ADR 0188; the W4a, W5b and W6 criteria; `agent-coordination.md` (the test database runs
alone).
**Visual reviewer reading:** the W7 reading.
**Test auditor reading:** `docs/skills/lemnaria-test-audit/SKILL.md`; every test file M14 added or changed.

## 8. Scheduling (two at a time; no shared group in one slot)

| Slot | Wave A | Wave B |
| --- | --- | --- |
| 1 | W1a (docs) | W2 (SHAPE) |
| 2 | W1b (LOCK) | W3a (PERS sql, PRIV) |
| 3 | W3b (PERS) | — |
| 4 | W4a (I18N) | W5a (SVC, ROUTES, AUD, LP, COPY) |
| 5 | W4b (READERS) | W5b (SVC, ROUTES) |
| 6 | W5c (SVC, ROUTES, PERS: one read) | W8a (PULL) |
| 7 | W6 (I18N, COPY, SVC) | W8b (BK) |
| 8–11 | W7a → W7b → W7c → W7d (COPY, UI) | — |
| 12 | W9 | — |

**Dependencies:**
- W1b after W1a.
- W3b after W3a.
- W4a after W2 and W3b.
- W4b after W4a.
- W5a after W2 and W3b. **Not after W4a:** admission reads the deployed file JSON itself, a server-only import, and
  hashes through W2's `translation-hashes.ts`. So W4a and W5a share no file and run in one slot.
- W5b after W5a.
- W5c after W5a.
- W6 after W4a, W5a and W5c.
- W8a after W2 and W3b.
- W7 after W5c, W6 and W0 item 4.
- **Push hold:** no push to a deployment that reaches a database until `0034`, `0035` and their grants are applied on
  that database (§12).

## 9. Questions for the owner (each with the recommended default)

| # | Question | Default | Why |
| --- | --- | --- | --- |
| **O-1** | What status do today's texts start with? | Romanian **Aprobat**. Russian **Ciornă**. You bulk-approve the Russian screens you already approved (M8B Lot 2 O27, M13 2026-11-28) with „Aprobă selecția". | Romanian passed the copy lock and your approvals; most Russian is an agent draft (ADR 0095 d4). |
| **O-2** | If a developer changes a text in the files after you changed it in the panel, which shows? | **The developer's**, and the row turns „De revizuit". You see both, and choose „Păstrează textul meu" or accept. | Otherwise your old text silently hides every later code change, even after a pull (ADR 0188 D5). |
| **O-3** | Is „Adaugă limbă" (T5), with the language states, needed now? | **No.** A developer adds a language in code (a few files); it then appears in the panel with every text „Lipsă". | Languages are wired through routing, mail and the proxy at build time (D11). Making them dynamic is a milestone of its own. |
| **O-4** | A cabinet created in Catalog: where is its Romanian edited, and how does its Russian go live? | Romanian: **in Catalog only**, published with prices. Russian: **in Traduceri**, published with translations. | One text, one editor (ADR 0178 A-21). |
| **O-5** | How should git catch up? | **`pnpm translations:pull`, run by the developer when they want.** The automatic nightly version (a GitHub Action pushing to a `translations-sync` branch) can be added later; it needs one new GitHub secret and write permission for that workflow, which you would create. | It is the simplest, and nothing live depends on it (§6). |
| **O-6** | The "too many requests" page uses two texts. It will show the **file** text, not your edit, until the next pull. Acceptable? | **Yes.** | Reading the database there would let an attacker's flood load it (ADR 0187 d4). |
| **O-7** | With the copy lock gone, a developer's or an agent's change to a Romanian file text is no longer stopped by a test. It is shown to you as changed in the panel after the release. Acceptable? | **Yes.** | That is the cost of an editable Romanian. The golden-output hashes still catch it for 588 fixtures. |
| **O-8** | The „Nou" marker and „12 texte noi apărute" notice | **Later.** | They need a record of the previous release's keys. Every new key already appears in the list. |
| **O-9** | Should opening the Traduceri screens write audit rows? | **No.** Every change and every publish is audited. | The screens show public text, not customer data. Viewing rows grew the log for prices (ADR 0187). |
| **O-10** | The limits in §5 | **As drafted, retunable.** | ADR 0187 d5 pattern |
| **O-11** | The panel's own new texts (Romanian and Russian) | **Approved as drafted** (as O28b and O-L3-7). They then show as Ciornă/Aprobat in the panel like any other. | Precedent |
| **O-12** | Inline editing in the list **and** the side panel, or only the side panel? (brief Q2) | **Both, as in the brief**, unless your design revision drops one | One-line texts are the common case. |
| **O-13** | Some wording rules are checked only by tests on the files, not by the panel: no figures or "inclus" in price texts, "tu" and "ты" (never "voi" or "вы"), "de" from twenty. An edit that breaks one goes live; the developer's next pull shows a red test, and they tell you. Acceptable? | **Yes.** | Checking words, not just shape, would make the panel a second test suite. You are the one who set these rules. |

### Owner rulings, 2026-11-29 (chat; supersede the defaults above where they differ)

- **O-1.** Today's texts keep their statuses (both languages Ciornă). The owner marks them published as version 1 when ready; later edits correct them. No bulk-approve is required.
- **O-2.** Accepted: a changed file text shows, the row turns "De revizuit", the owner chooses.
- **O-3.** **Two languages only. No add-language screen (T5), no language states.** T1 is a read-only overview of the two.
- **O-4.** **Changed:** the text of dashboard-created catalogue rows (names, descriptions), in **every language including Romanian**, is edited in Traduceri, not in Catalog. W6 and the Catalog screens change accordingly (Catalog keeps the row's data; its text fields link to Traduceri).
- **O-5.** The manual `pnpm translations:pull <environment>` command. An automatic Action later, if wanted.
- **O-6.** Accepted: the 429 page shows file text until the next pull.
- **O-7.** Accepted.
- **O-8.** **Not needed.** The „Nou" marker and the new-texts notice are dropped from the milestone.
- **O-9.** **Edits and publishes are audited (every data change); merely viewing is not.**
- **O-10.** **Limits reduced** (§5): read 300/h, draft 300/h, publish 10/h, restore 10/h, preview 120/h; the owner expects few updates.
- **O-11.** Approved as drafted.
- **O-12.** Accepted: inline editing in the list and the side panel.
- **O-13.** **Accepted; no word checks.** The panel saves what is typed, within the structural checks only.


## 10. Risks

| Risk | Mitigation |
| --- | --- |
| A published override breaks e2e or DOM assertions on the shared preview or test database | File-only mode in every test config (W4a item 4). The overrides-on spec runs only in W9 and cleans up after itself. |
| The `connection()` guard does not behave as inferred on Next 16.4.6 | W4a item 3 source-verifies before relying on it. The prerender-manifest check backs it. |
| Per-request read latency on every page | Single-row indexed read, 250 ms deadline, file fallback, per-process memo of the merge. Measure p95 in W9. The fallback is `unstable_cache` with a tag (ADR 0188 alternatives). |
| Two administrators edit at once | Server-side merge retry; only same-key races reach the user (A5-3). |
| An admin text that is valid ICU but reads wrong (a missing space next to a chip) | The live preview in T3. The e-mail preview uses the real builders. |
| Owner rulings living only in the lock's comments are lost | W1a before W1b. |
| The overlay read slows pages, the deadline lapses routinely, and published text intermittently falls back to the files | The per-request read is the version id only; `overrides` are fetched on a memo miss; `approvals` and `change_summary` are never read by the customer loader (A3-9, A4-3). |
| A panel edit breaks a wording rule that only a file test checks | O-13; A8-3 names the tests; the developer reports to the administrator. |
| The ICU parser becomes a runtime dependency | Security review in W2. Pinned version (3.5.17). |
| A leaked app credential publishes copy | `0023`'s accepted residual, restated in A3-4, with the runbook cross-check |
| Shared test database contention (backlog 320) | W3b and W9 run live suites alone (`agent-coordination.md`). |
| The design revision changes T2 or T3 materially | W7 is last and gated. W2–W6 do not depend on layout. |

## 11. Milestone acceptance criteria and verification

- **M-1.** An administrator edits a Romanian text and a Russian text, approves, and publishes. The next page in each
  locale shows them. **No commit, deploy or cache call happened** (W9 spec; spies in A5-7).
- **M-2.** With the translation store unreachable, every customer page renders the file text with the same status code
  as with no overrides (A4-1, W9).
- **M-3.**
  - No text that fails admission against the running deploy's file is ever handed to next-intl: for random corrupt
    overlays, the rendered catalogue equals the files on those keys (A2-7, A4-2).
  - **Must not:** a key path, an empty string, or a different argument set renders.
- **M-4.** Status is derived, and a Romanian edit flips exactly the approved translations of that key (A2-8, A7-4).
- **M-5.** Only `translation.edit` holders reach any translation route or page. Every write is audited, with no text
  in the audit (A5-1, A5-5).
- **M-6.** **The live system does not depend on git sync.** A deploy whose files were never pulled serves every
  published text (A5-7). A deploy whose files **were** pulled serves the same text, with each override inert (A2-7,
  A8-3).
- **M-7.** The copy lock is gone, and the remaining gates fail in both directions (B1-2).
- **M-8.** Gates, quoted from runs: `pnpm check` before the closing commit and `pnpm ci:local` before the push. Visual
  evidence at 1440 × 900 and 390 × 844 (A7-1). Test audit done.

## 12. Owner obligations and push hold

1. **Answer §9.**
2. **Before any push that reaches a database**, on preview, and on production before the merge: apply `0034` and
   `0035`, run their structure queries and pre-grant probes, issue the grants exactly, and run the privilege test as
   `app_designs`, each per its runbook section (W3a).
   - **Order:** migration, then grant, then code.
   - **Without them:** the panel answers 503, and **every page still renders the file text** (D3), so customers see no
     change.
3. **Only if O-5 chooses the automatic route:** create the GitHub secret and grant the workflow `contents: write`.
   Add-only; the architect writes the workflow, and the owner provisions.
4. **Share the revised design** (W0 item 4).
