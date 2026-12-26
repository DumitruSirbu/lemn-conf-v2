# ADR 0188 — Translations are edited for every language, Romanian included, in the administration panel, and go live on „Publică" as an overlay over the deployed files

Status: **Accepted** (2026-11-30; proposed 2026-11-29 by the architect, revised 2026-11-30). The owner's questions
are all ruled (M14 §10.1); two behaviours the design does not draw carry defaults (M14 §10.2, Q-A and Q-B). The
security read (M14 W0 item 4) is recorded below; what was built, and where it departs from this record, is in the
final section, *Final state, 2026-11-30*.
Date: 2026-11-29; revision 2026-11-30
Type: Decision record (owner requirement; architect design)
Milestone: M14 — [`docs/milestones/M14-translations-management.md`](../milestones/M14-translations-management.md)
Number: 0188, checked free on `origin/main`, on every remote branch and on every local branch on 2026-11-29 [run:
`git ls-tree` per ref]. Migrations `0034` and `0035` were checked free the same way.

**Evidence tiers.**
- **[owner]** The owner's requirement of 2026-11-29, relayed by the coordinator. Not a verbatim quotation.
- **[doc]** A record in this repository, quoted with `file:line`.
- **[src]** Source read at `65a27f58`, cited `file:line`. For an installed package, the version is named.
- **[run]** A command the architect ran: `git`, `grep`, a Node script over the JSON catalogues. No test, gate, build or
  browser was run.
- **[build]** `apps/web/.next/prerender-manifest.json`, written 2026-11-29 16:52 by a `next build` the architect did not
  run. No commit has touched `apps/web/src` or `apps/web/next.config.ts` since then [run: `git log --since`].
- **[inf]** The architect's inference. Each one says what would falsify it.

> **Read this first (2026-11-30).** The sections *Revision, 2026-11-30: the lean design, no approval workflow* and
> *Revision, 2026-11-30 (security read)* at the end (the second tightens the first) are the current decision wherever it differs from anything above it: the sweep table, D1–D12, *Alternatives* and
> *Consequences*. Every section it changes carries a one-line **Superseded** marker; the text under a marker is kept as
> history, not as instructions. **Anything above that mentions approvals, an approval status, hashes, `change_summary`
> or wave names W1a–W9 is superseded** (the plan's waves are now W0–W6 and C). Unchanged: D1, D10 and D11.

## What was asked [owner]

1. The administrator edits the translations of **every** language in the administration panel, **Romanian included**.
2. A text goes live when the administrator presses „Publică": **no pull request, no deploy**.
3. The database is synced back to the JSON files in git automatically, or by a cron or a process that **never blocks**
   a translation update. The developer pulls the files only now and then. The live system must work correctly if that
   never happens.
4. Take the simplest version that works. A mix only if it is the best.
5. Two changes against the design brief (`docs/design/claude-design-brief-translations.md`):
   - the Romanian column is editable, with a warning that the other languages become „De revizuit";
   - each text has „reset to file value".

## Decision-record sweep (WORKFLOW, *Sweep the decision records before deciding*)

> **Superseded in part, 2026-11-30.** The rows for ADR 0095 decision 2 (invariant), decision 4, ADR 0178 A-21 and ADR
> 0173 P-L3-3 are restated by R1, R6 and R7 and by *Records amended by this revision*.

| Record | What it says | How this record settles it |
| --- | --- | --- |
| [ADR 0095](0095-romanian-is-the-source-and-lives-in-message-files-and-the-domain-publishes-codes-not-sentences.md) decision 1 | ICU MessageFormat, next-intl, keys by short dotted name, and types generated from `ro.json` | **Kept.** The panel edits words only. Keys, argument names and plural/select structure come from the deployed code. |
| ADR 0095 decision 2, layer 1 (`:143-152`) | The copy lock: one whole-file literal table of Romanian, compared to `ro.json`. Changing approved Romanian fails exactly that test. | **Superseded.** The lock is retired (D9). A change to Romanian is now a published, attributed, versioned act in the panel, with an approval status. The brief's "Romanian is read-only here" goes with it. |
| ADR 0095 decision 2, invariant (`:137-139`) | *"a translator or an agent cannot change approved Romanian copy without it showing up as a failing test that a human must consciously accept"* | **Re-homed, and narrowed.** Live edits are a human's act by construction, gated by `translation.edit`. For a release that rewords a file value, the panel flags the row „De revizuit" (D6). At test time, only the golden-output manifest still catches it, for the keys it covers. The residual is named in *Consequences*. |
| ADR 0095 decision 2, layers 2–4 | Descriptor assertions, resolution assertions, structural gates (completeness, ICU parity, CLDR categories) | **Kept** on the files at build time. The structural rule is also applied at run time, on save and at load (D4, D5). |
| ADR 0095 decision 4 (`:240-270`) | Russian is agent-drafted. The owner checks it at Gate O2. *"No agent marks a translation approved. No agent edits Romanian to make a translation easier."* | **Kept, and given a home.** Approval is now a panel status that only a `translation.edit` holder sets. The two prohibitions bind agents unchanged: no agent uses the panel, and no agent edits `ro.json` wording except through the pull command (D10). |
| ADR 0095 Amendment D (`:435-465`) | Plural categories belong to each locale's own CLDR set, never the source's | **Kept.** Admission compares a text against the **same locale's** deployed file, never against Romanian (D4). |
| [ADR 0113](0113-step-1-copy-is-approved-as-drafted-and-enters-the-copy-lock-in-the-wave-that-adds-it.md) | Each new leaf enters the copy lock in the wave that adds it | **Superseded for the lock.** A new leaf has no lock to enter. "Approved as drafted" rulings stay valid as rulings. |
| [ADR 0141](0141-romanian-copy-rulings-recovered-from-the-copy-lock-and-a-test.md) | Holds reasons recovered from the lock's comments. Its "Where" lines point at `approved-romanian-messages.ts`. | **Kept as reasons.** A dated pointer is owed, because the file it points at is deleted (M14 W1). Any ruling held only in the lock's comments is recovered into a record **before** the deletion (plan W1, item 1). |
| [ADR 0174](0174-the-owner-rulings-o-l3-1-to-o-l3-7-defer-the-price-and-translation-screens-and-fix-the-staff-request-line-the-notes-export-and-the-lot-3-copy.md) O-L3-3 (`:20-22`) | S7 Traduceri is deferred until a record answers ADR 0095 decision 2 at run time. The nav item is not shown. | **Discharged by this record**, once Accepted. The nav item is shown to `translation.edit` holders. |
| [ADR 0178](0178-the-m10-dashboard-storage-lifecycle-defaults-notice-seen-and-digest.md) A-21 (`:186-199`) | The dashboard authors Romanian only. A created row renders its Romanian in both locales *"until the deferred translation feature supplies Russian"*. | **Kept, and completed.** A created row's Romanian is still authored in Catalog and published by „Publicare prețuri". Its other languages come from this feature (D8). |
| [ADR 0107](0107-appliances-are-drawn-and-not-sold-and-a-language-is-named-in-its-own-language.md) decision 1 | A language is named in its own language. The menu is built for N locales. | **Kept.** Adding a language stays a code change in M14 (D11). |
| [ADR 0173](0173-the-staff-area-routes-audit-fail-closed-kitchen-visibility-notes-status-and-pagination-rulings-for-the-lot-3-port.md) P-L3-3 | Every staff read and write is audited, and fails closed | **Writes kept. Reads: a proposed departure (D12).** The panel's reads show public copy, not customer data. |
| [ADR 0187](0187-staff-are-exempt-from-the-customer-limits-four-shared-resource-caps-stay-and-the-new-staff-preset-routes-have-their-own.md) d5 | New staff routes get per-account buckets that fail closed, against a stolen session | **Applied** to the translation routes (D12). |
| [ADR 0172](0172-a-client-account-is-an-e-mail-and-an-argon2id-password-a-session-is-a-hashed-host-only-cookie-a-role-is-a-named-set-of-capabilities-and-a-claimed-design-opens-on-any-device.md) D7 | Capabilities are a reviewed edit of `capabilities.ts` | **No edit needed.** `translation.edit` already exists (`packages/configurator-domain/src/account/capabilities.ts:18`). Only the administrator holds it (`:56-59`, every capability but the client's own pair; the operator's list `:46-54` omits it) [src]. |

## Decision

### D1. The files in git stay the baseline. The database holds only what the panel changed.

`apps/web/src/messages/ro.json` and `ru.json` are the catalogue of each deploy, and the safety net under it.
- Measured on HEAD: **1,738 leaves in each**, **61 namespaces** [run]. The brief's 1,025 / 52 date from 2026-10-26.
- The database holds **overrides**: a text the administrator wrote for one locale and one key, over the file value of
  the current deploy.
- **The database never holds a full catalogue.** With no row at all, the product is exactly today's product.

### D2. Storage: append-only published versions and one draft, mirroring the price book

> **Superseded in part, 2026-11-30 (R4).** No `approvals`, no `change_summary`; the documents are `texts` and `reviews`; version 1 is seeded by `0034`; the draft holds no approve kind.

The price book established the shape and its security read [src: `packages/persistence/src/migrations/0023_create_price_book_versions.sql:1-63`,
`0024_create_price_book_draft.sql:1-46`]. M14 copies it:

- **`translation_versions`** (migration `0034`), append-only.
  - **The live version is the row with the greatest `sequence_number`.** There is no `state` column and no pointer.
  - A publish inserts the next number, and only if the one it read is still the newest. Of two racing publishes, the
    second is refused (`changed-meanwhile`).
  - **Each version holds the complete set of overrides and approvals in effect, never the delta of one publish.** So
    the newest row alone is the overlay. A restore copies an older one's content into the draft, and the next publish
    makes it a new version. „Reset to file value" is the removal of one key's override.
  - Each version also carries a `change_summary` (locale, key, kind, old and new text) and a `change_count`, for the
    history views. The audit row carries codes only (D12).
- **`translation_draft`** (migration `0035`), a seeded singleton with a compare-and-set `revision`, exactly as
  `price_book_draft`. It holds the pending changes: set text, reset to file, approve, clear a created-row translation.
- **Grants**, the owner's runbook statements, never lines in a migration:
  - versions: `SELECT`, plus column `INSERT` without `published_at`;
  - draft: `SELECT`, plus column `UPDATE` without `singleton`;
  - no `UPDATE` or `DELETE` on versions, and no `INSERT` or `DELETE` on the draft.
- **Size.** Each `jsonb` column is bounded at 4 MiB, `0023`'s ceiling and reason. Each text is bounded at **2,000
  characters**, about 3× the longest leaf measured: `claimDialog.question`, 595 characters in `ru` [run].
- **The cost, named.** With a singleton draft, every inline row save is a whole-draft compare-and-set. The service
  retries a refused write **once, server-side**: it re-reads the draft and re-applies the one-key change, which
  commutes with changes to other keys. Only a change to the **same** key by two people at once reaches the
  administrator as `changed-meanwhile`.

### D3. One loader merges the newest version over the deploy's files, on every request

> **Superseded in part, 2026-11-30 (R3, R4).** The customer loader reads `texts` only and never `reviews`; there are no approvals. The verifications named "W4a" below belong to M14 W3.
> **Tightened, 2026-11-30 (security read S3, S8, B2).** The loader's memo, deadline, back-off and log line are S3's; the overrides-on e2e spec runs only against a server on the **test** database, so the sentence below that the e2e server reads the preview database no longer covers that spec.

`apps/web/src/i18n/request.ts:16-25, 35` is today's one loader of the request catalogue [src]. It becomes
`loadEffectiveMessages(locale)`:

1. **Read.** Each request reads **only the newest version's id**, with a **250 ms deadline** (ADR 0187 d3's figure),
   memoised per request with React `cache()`. Only on a process-memo miss does it fetch that version's `overrides`
   column. The validated merge is memoised **per process, keyed by version id**: versions are immutable, so a memoised
   merge never goes stale.
   - **The customer loader never reads `approvals` or `change_summary`.** After a bulk approve, `approvals` alone holds
     about 3,476 entries with two hashes each [inf]. Fetching it per page would make the deadline lapse routinely, and
     published text would then vanish intermittently into the file fallback.
2. **Merge.** Apply each admitted override (D5) over the file catalogue of the running deploy.
3. **Pseudo-locale.** It runs **after** the merge, as it runs after the file load today (`request.ts:42-44`).
4. **Fail to the files.** Any failure means the file catalogue and one log line: a throw, the deadline, a row that does
   not parse, a missing table or a missing grant. **A translation failure never changes a page's status code and
   never breaks a page.**

**No `revalidateTag`, no `unstable_cache`, no `"use cache"`.**
- None exists anywhere in `apps/web/src` [run: grep, zero hits].
- The price book is read per request with no cache: *"A publish between two requests is seen by the second alone"*
  [src: `apps/web/src/lib/server/active-price-book.ts:29-33`].
- **No `[locale]` route is prerendered.** The build output lists only `/_global-error` and `/_not-found` [build]. Both
  are Next's default English documents, and `next.config.ts:33-41` rewrites both to the catch-all [src]. So the next
  request after a publish renders the new text, with nothing to invalidate.

**The guard that keeps this true.** The loader calls `connection()`, so a route that reads copy cannot be prerendered
with file text frozen into it. [inf: falsified if `connection()` inside a next-intl request config errors, or does not
opt the route out, on Next 16.4.6; W4a verifies in the installed source before relying on it.]

**The client receives the merged catalogue, not a bundled file.**
- `NextIntlClientProvider` is rendered with no `messages` prop (`apps/web/src/app/[locale]/layout.tsx:51`) [src].
- next-intl's server provider then passes `await getMessages()`, which is the request config's catalogue [src:
  `next-intl@4.14.2`, `dist/esm/development/react-server/NextIntlClientProviderServer.js:23`].
- No `"use client"` module imports a catalogue JSON [run: the 8 `src` files that import one are listed in the plan §2.1;
  each server module of them begins `import "server-only"`; `global.d.ts` is a type import].
- [inf] A tab already open keeps the text of its last full render until it reloads or the layout re-renders, because a
  soft navigation does not re-render the shared `[locale]` layout. This is not a defect, and it is named in the plan.

**Tests read the files.** Unit, DOM and e2e runs use a **file-only mode**, so a published override on the preview or test
database cannot move a key-based assertion. The e2e server reads the preview database (`apps/web/.env.local`, per
`docs/best-practices/environments-and-resources.md:64-65`) [doc].
- The mode is an explicit opt-in variable.
- It is **ignored whenever `VERCEL_ENV` is `preview` or `production`**, so no deployment can be switched to file-only by
  it. The condition names the values rather than testing presence, because a `vercel env pull` output can carry
  `VERCEL_ENV=development` [inf]. [inf: Vercel sets `VERCEL_ENV` to one of those two on every deployment; W4a confirms
  in Vercel's docs.]
- One dedicated live test turns overrides on.

### D4. The panel edits words only. Structure is the deployed file's, for every language, Romanian included.

> **Superseded in part, 2026-11-30 (R2).** No hashing: status compares stored texts and is pure and client-safe; the Romanian warning is the single other language's flag, not a count.
> **Tightened, 2026-11-30 (security read B1–B3, S5).** Admission compares the whole same-locale tree, accepts only deployed keys, and refuses control, line-separator and bidi characters, blank runs, and new URL or e-mail tokens.

A text is **admitted** on save only when all of these hold:
- it parses as ICU;
- its *shape* equals the shape of the **same locale's deployed file value** for that key: argument names and formats,
  select branches, plural categories, exact-value branches, rich-text tags, and `#` per plural arm;
- it is NFC, at most 2,000 characters, and free of control and bidi-override characters.

Anything else is refused with a named code. **Nothing is escaped silently.** A typed brace, a typed `#` inside a plural
arm, a typed tag and an ICU apostrophe escape are each refused.

- **Why the same locale's file, and not Romanian.** The parity gate allows 18 deliberate ro/ru divergences, where
  Russian's `one` arm carries `#` or a number skeleton that Romanian's does not [src:
  `apps/web/tests/i18n/catalogue-parity.test.ts:35-68`]. Russian's plural categories also differ (ADR 0095 Amendment D).
  Comparing against the same locale's file inherits both, with no rule of its own.
- **The client-safe boundary.** T3 runs its live checks in the browser: placeholder errors and the length warning. So
  the shape reader, admission and the editor's field mapping import **neither `node:crypto` nor `server-only`**.
  - Hashing is server-only. The existing `src/lib/server/sha256-hex.ts` begins `import "server-only"` and imports
    `node:crypto` [src].
  - Status is derived on the server from hashes. The Romanian warning's count arrives with the row.
- **One reading of "shape".** `apps/web/tests/support/icu-signature.ts` today serves the parity gate and the
  pseudo-locale tests. It moves to production, and those tests import it from there.
  `@formatjs/icu-messageformat-parser` therefore moves from `devDependencies` (`apps/web/package.json:37`) to
  `dependencies`, a dependency change that gets a security review.
- **The editor never shows ICU syntax.** Arguments, `#` and tags are locked chips. A plural text gets one field per
  plural category of the **target** locale. A select text gets one field per branch of the file value.
  - Measured shapes [run]: 342 leaves per locale carry an argument or structure; 50 are plural; 2 are select; 12 carry
    rich-text tags; none nests a plural or select inside another (depth ≤ 1).
  - So the editor needs no nesting. A nested shape added later is refused by admission until the editor learns it.
- **Types are unchanged.** next-intl generates them from `ro.json` (`apps/web/next.config.ts:45-50`) [src], and an
  admitted text has the deployed shape.

### D5. An override applies only over the file value it was written against

> **Superseded in part, 2026-11-30 (R2).** The entry stores the base **text**, not its hash; the three states stand. The O-2 default is ruled.

Each override stores a hash of the deployed file value it was written over. Against the running deploy's file value
*F*, every override is in exactly one of three states:

| State | Condition | Renders | Status computed as |
| --- | --- | --- | --- |
| **applies** | the key exists, `hash(F)` equals the stored file hash, and admission (D4) passes again, as a defence against a corrupt row | the override | the override's text |
| **inert** | *F* equals the override's text: the developer pulled it into the files | *F*, the same words | **as if there were no override** |
| **stale** | neither: a release removed the key, or changed its wording or structure | *F* | **„De revizuit"** |

**The cases this covers.**
- A key a release removed: stale, and ignored. It never throws.
- A release that changed a key's structure or wording: stale. The file text renders, and the row is flagged.
- After a pull and its deploy, the override is inert. **No row changes status**, and **no pruning is ever needed**.
- A Vercel rollback to an older deploy is safe, because each deploy applies only what was written against its own
  files. [inf: falsified by two different file texts with equal hashes, which SHA-256 makes negligible.]

**This is the owner question O-2 in the plan, with this rule as the default:** when the developer changes a file value
the administrator has overridden, the developer's text shows. The administrator sees both and chooses
„Păstrează textul meu" (a new override against the new file value) or accepts the file. The alternative, where the
override keeps winning, masks every later deliberate file change, including one made after a pull.

### D6. Status is derived, never stored

> **Superseded, 2026-11-30 (R1, R3).** No Ciornă, no Aprobat, no baseline statuses, no hashes. The statuses are none, Nepublicat, De revizuit, Lipsă.

Each override and approval carries hashes. „Lipsă / Ciornă / Aprobat / De revizuit" is computed from them, so no stored
status can go stale. Let *E* be the effective text after the pending draft, and *R* the effective Romanian.

- **Lipsă:** no text at all. In M14 this is only a created catalogue row's non-Romanian text (D8); the parity gate keeps
  both files complete.
- **De revizuit:** any of these:
  - a **stale** override (D5). An **inert** one never counts here;
  - a non-Romanian approval whose recorded Romanian hash differs from *R*. This is the owner's „other languages become
    De revizuit" after a Romanian edit;
  - an approved text that a release changed under it.
- **Aprobat:** an approval whose text hash equals *E*'s, and, outside Romanian, whose Romanian hash equals *R*'s.
- **Ciornă:** everything else, including a text the administrator changed after approving it.
- **Baseline (owner question O-1; default):**
  - a Romanian file value with no record is „Aprobat". It passed the copy lock and the owner's gates until today;
  - a Russian file value with no record is „Ciornă". It is an agent draft until approved (ADR 0095 decision 4).

**Saving a Romanian text warns first**: „N traduceri aprobate vor deveni «De revizuit»". *N* is computed from the
hashes. The other languages keep rendering their text; only their status changes.

### D7. „Publică" is the only way a text reaches customers, and it needs nothing else

> **Superseded in part, 2026-11-30 (R5).** Publish no longer re-admits and refuses stale texts; it carries no approvals. Restore and its confirm stand.

The publish route works in one transaction:
1. it reads the newest version and the draft;
2. it re-admits every pending text against the running deploy's files;
3. it inserts the next version, with the complete overlay and approvals, plus the `change_summary`;
4. it empties the draft;
5. it writes one `translation-published` audit row.

Restore copies an older version's overlay into the draft, as the price book's restore does
(`price-restored-to-draft`), and the next „Publică" makes it live. So every version is born of a publish. Neither step
involves git, a pull request, a deploy, a build or a cache call.

**Restore into a draft that holds pending changes** replaces them, after a confirm that states how many will be
dropped. This is the architect's ruling; it is reviewable.
- Refusing instead would need a separate "discard the draft" action.
- Restore is a rare recovery act, and the dropped changes stay visible in the audit rows of the draft changes that made
  them.

### D8. Dashboard-created catalogue rows

> **Superseded, 2026-11-30 (R6; owner ruling O-4).** Both languages, Romanian included, are edited here; Catalog's text fields link here.

- Their Romanian is authored in Catalog and goes live by „Publicare prețuri" (ADR 0178 A-21, unchanged). **The panel
  shows that Romanian read-only, with a link to the item**, so one text never has two editors.
- Their other languages are translations in this panel, keyed by the row's stable id (`ruleId`, `tierId` or
  `accessoryId`) and field. Their source hash is the hash of the active book's authored Romanian.
- They go live by the translations publish.
- `resolveBookText` (`apps/web/src/i18n/content.ts:130-137`) today returns the authored word when a row has no key
  [src]. It gains the row's identity and reads the overlay first. A row the book no longer holds leaves an inert entry.
- **Owner question O-4**, with this as the default.

### D9. The copy lock is retired. Tests read expected text from the files, by key.

> **Superseded in part, 2026-11-30 (R1, R5).** At run time the lock is replaced by publish (only a `translation.edit` holder publishes) and the version history, not by an approval status. The retirement itself is M14 W1, after the rulings are recovered at W0.

`apps/web/tests/support/approved-romanian-messages.ts` (2,764 lines) and `romanian-copy-lock.test.ts` are deleted.
Without that, the first pull of an edited Romanian text turns the suite red. There are **17 test files** that reference
the lock [run]:
- **13 import it.**
  - `romanian-copy-lock.test.ts` is the lock itself, and is deleted.
  - 10 read `APPROVED_ROMANIAN_MESSAGES` as an expected value. They switch to reading `ro.json` by key: the owner's
    rule, and ADR 0095 layer 3 by design.
  - Where a test needs independence from the catalogue, it asserts the descriptor instead (layer 2).
  - `golden-output.test.ts` and `request.test.ts` use `isRomanianCopyApproved` as a precondition. The precondition is
    removed and the gate behind it runs unconditionally. `request.test.ts:54` is an early `return` today.
- **4 mention it only in comments.** Those comments are repointed.

What replaces the lock:
- **at run time**, the approval status and the attributed version history (D6, D7);
- **at test time**, the structural gates, the declaration freshness gate and the golden-output hash manifest, all kept.

### D10. Git catches up through a developer-run pull command. The live system never depends on it.

**`pnpm translations:pull <environment>`** (one command, run when the developer wants):
- **Reads** the newest version, read-only. The app-role connection URL is supplied for that one invocation, behind the
  same declared-environment check as `migrate` (`assertDeclaredEnvironmentReaches`,
  `packages/persistence/src/migration-target.ts`, per `docs/best-practices/environments-and-resources.md`). It never
  reads `.env.prod.local`, which "is never read by any script".
- **Applies** the same admission and the same D5 rule against the working tree's files.
- **Writes** `ro.json` and `ru.json` with the files' existing key order, indentation and trailing newline.
- **Regenerates** `ro.d.json.ts` in next-intl's format. next-intl writes it only during `next dev` and `next build`
  (`apps/web/tests/i18n/ro-declaration.test.ts:1-4`) [src], and the freshness gate fails without it.
- **Prints** the changed keys, for the golden-output re-baseline of those keys only and for the commit message. This is
  ADR 0095 Consequences' rule: re-baseline *"for the changed keys only, with the key list recorded in the commit"*.
- **Leaves the DB-only texts alone.** Created-row translations stay in the database; they are price-book data, not
  files.

**The developer commits the result through the normal workflow.** After the deploy, each pulled override equals its
file value and is inert (D5). Nothing in the database must change for that.

**A scheduled GitHub Action is the optional automatic route, not built by default (owner question O-5).**
- It would run the same command on a schedule and push to a dedicated branch such as `translations-sync`, never to
  `main`, and would open no pull request.
- It needs two things the owner provisions, both add-only:
  - a new repository secret holding a read-capable database URL for production;
  - `contents: write` on that one workflow. Both existing workflows declare `contents: read` today
    (`.github/workflows/ci.yml:37-38`, `deploy.yml:47-48`) [src].
- [inf] Vercel's Git integration builds a preview of every pushed branch, so each sync push is a preview deploy. That is
  harmless, but it is a deploy.

**A commit straight to `main` is rejected**:
- a merge to `main` is a production deploy;
- it bypasses the "merged on GitHub" rule (`docs/WORKFLOW.md`, *A milestone's branch is kept, pushed, and merged on
  GitHub*);
- without the declaration regeneration and the golden re-baseline in the same commit, `main`'s CI goes red.

### D11. Languages are declared in code in M14

`routing.locales` is a build-time list (`apps/web/src/i18n/routing.ts:3-11`) [src]. It is threaded through:
- the request loader (`request.ts:16-25`);
- the mail and 429 maps (`account-mail-messages.ts:99-102`, `page-limit-response.ts:15-26`);
- `generateStaticParams` (`layout.tsx:18-20`);
- the endonyms (`locale-endonyms.ts`) and the flags (`locale-flags.tsx`).

A language added at run time would make all of these dynamic, and the proxy too. So **T5 „Adaugă limbă" and the
language states (În lucru / Publicată / Dezactivată) are outside M14**:
- a developer adds a locale and its file;
- it then appears in the panel by itself, and every text the file lacks is „Lipsă".

**Owner question O-3**, with this as the default.

### D12. Who, how often, and what is audited

> **Superseded in part, 2026-11-30 (R7).** No approve kind; restores audited; reads not audited (O-9 ruled); figures ruled (O-10).

- **Who.** Every route and page asks for `translation.edit` on a live session with a confirmed address. Today only the
  administrator holds it. An operator who opens the URL gets the existing 403 page.
- **Audit (writes; fails closed).** Three actions join `DASHBOARD_AUDIT_ACTIONS`
  (`packages/configurator-domain/src/staff/dashboard-audit-action.ts:38-48`):
  - `translation-draft-changed`, one row per accepted request:
    - with detail `{locale, kind, key}` for a single-key change;
    - with `{locale, kind: "approve", count}` for „Aprobă selecția";
  - `translation-published`, with detail `{sequenceNumber, changeCount}`;
  - `translation-restored-to-draft`, with detail `{fromSequenceNumber}`.

  Details hold closed codes and ids, **never text**, the rule of that file (`:29-31`). The `key` is a deployed
  catalogue key or a server-minted row id.
  - All 1,738 keys match `AUDIT_DETAIL_ID_SHAPE` (`:229`, at most 64 characters) [run]. The longest is 60 characters:
    `priceDashboard.lifecycle.deleteBlockedAccessoryUncountedBody`.
  - A text's history comes from the version rows' `change_summary`, not from the audit log.
- **Reads (a proposed departure from ADR 0173 P-L3-3; owner question O-9).** The panel's reads write **no** "viewed"
  row:
  - what they show is copy rendered to every visitor, not customer data;
  - ADR 0187 names unbounded "viewed" rows as a residual of the price dashboard (`0187:179-180`).

  The default needs the security reviewer's agreement.
- **Limits.** Per-account buckets that fail closed, as ADR 0187 d5 did for the preset routes. The provisional figures,
  which the owner may retune, are in the plan §5.

## Alternatives considered

> **Superseded in part, 2026-11-30.** The backup lands in M14 W2, not "W8b". R4 adds the alternatives for version 1.

| Alternative | Why not |
| --- | --- |
| **Files only.** „Publică" opens a pull request, or exports `ru.json`, and the change ships with the next deploy (the brief's option (a)). | The owner requires no pull request and no deploy [owner]. It also cannot hold created-row translations, which are database data (the brief says so itself). |
| **The database as source of truth.** Retire the files; the database holds the full catalogue. | It loses the safety net: an empty or unreadable database means no copy at all, where D3 falls back to the files. It loses typed keys, because next-intl types from `ro.json`, and the build-time gates (completeness, ICU parity, CLDR categories, the declaration freshness). New keys arrive with code anyway, so a full catalogue would have to be re-seeded on every release. |
| **Store versions in Vercel Blob.** | It adds a store to every page read, with no compare-and-set for concurrent publishes. The price book already proved the Postgres shape. Blob stays the nightly backup's home (plan W8b). |
| **A mutable "current version" pointer.** Rollback moves the pointer. | It needs an `UPDATE` grant, and a leaked credential could then flip the live catalogue without inserting anything. Append-only plus newest-wins needs neither, and `0023` is already security-reviewed in that shape. |
| **Each version stores only its publish's delta.** | The live overlay would be a fold over every version since the first, and a restore would become an inverse operation. A complete overlay per version makes both a single-row read. |
| **One draft row per (locale, key).** | It needs `INSERT`, `UPDATE` and `DELETE` on the draft, and the publish must delete. The singleton with a one-retry server merge (D2) needs only `UPDATE`, and its cost lands only on true same-key races. Revisit if two administrators routinely edit at once. |
| **A tagged cache with `revalidateTag` on publish.** | Nothing in the application caches across requests today, and no copy route is static [build]. One single-row indexed read per page is the price book's existing cost. Revisit only if a latency measurement shows the read matters; then `unstable_cache` with a tag is the narrow change. |
| **Validate a text against the Romanian file's shape.** | It would refuse correct Russian: 18 measured `#` and number-skeleton divergences, and Russian's `many` category (D4). |
| **The override keeps winning when a release changes the file under it.** | It silently masks every later deliberate file change, including the ones after a pull (D5). Offered to the owner as O-2's alternative. |
| **Sync by a cron in the app, committing to git.** | A deployed function holding a GitHub write token is a new credential in the running application. It is the most privileged and least reviewable option. |
| **Sync by a panel download, „Descarcă fișierele", that the developer copies in.** | No credential on the developer's machine. But it is a manual copy, and the declaration and golden steps still need the repository tooling. Kept as a fallback if the owner declines database access from the developer's machine. |

## Consequences

> **Superseded in part, 2026-11-30 (R1, R9).** There is no approval record: a developer's change to a file text shows as „De revizuit" only where an edit or a review reference sits on that key. The backup lands in M14 W2; the lock's deletion is M14 W1.

- **The product works with no translation row at all**, and keeps working if the database is unreachable: files, one
  log line, unchanged status codes (D3).
- **A text is live on the next request after „Publică"**, in every server-rendered surface: pages, metadata, account
  mail, the contact notice, the staff digest and the price-dashboard names. **Exception:** the proxy's 429 refusal
  page.
  - It reads two leaves from the files (`page-limit-response.ts:15-26`) [src].
  - A database read on the refused-flood path is exactly the load ADR 0187 d4 bounds, so it stays file-only.
  - The panel says so on those two keys. **Owner question O-6.**
- **The git half of ADR 0095 d2's invariant is narrowed** (D9). An agent rewording an existing `ro.json` leaf in a
  feature wave fails no test, except for the leaves the golden-output fixtures cover. It is caught after deploy, by the
  „De revizuit" status of a row that had an approval record. With no approval record, it shows as a plain changed file
  value. **Owner question O-7**, with acceptance as the default; it is the cost of an editable Romanian.
- **Wording rules that tests enforce on the files are not enforced by the panel.** Admission checks shape, not words.
  Examples [src: test titles]:
  - no figure, amount, percentage or "inclus" in the M10 leaves (`apps/web/tests/i18n/m10-copy-rules.test.ts`; ADR 0106
    Amendment A);
  - "tu, never voi" and "ты, never вы", and "de" from twenty
    (`m10-copy-grammar-and-lifecycle.adversarial.test.ts:230, 626, 636`);
  - Romanian `priceBook.*` leaves equal to the shipped book's authored words (`price-book-text.test.ts:107-108`).

  An edit that breaks one goes live, and the **pull** that brings it into the files turns that test red. The developer
  then reports it to the administrator. **Owner question O-13**, with acceptance as the default.
- **Restore safety.** No nightly export covers the new tables. The plan folds them into the existing price-dashboard
  export, which runs at 03:45 (`apps/web/vercel.json`), rather than add a sixth cron; the cron limit is still an open
  owner item in `docs/STATUS.md`. Edits that were never pulled survive in that export and in Neon.
- **Every page render does one more single-row read.** It is bounded by the 250 ms deadline and memoised per request.
- **Residuals carried from `0023`'s security read:**
  - the application credential can insert a newest version, so a leaked credential can publish copy with no audit
    row. The runbook cross-check is what detects it: every version has a `translation-published` audit row naming its
    sequence number, with an equal `changeCount`;
  - a change-then-publish loop stores one overlay per pair. The publish bucket bounds it.

## Records amended (dated pointers owed, written by the scribe at W0)

- ADR 0095: decision 2, layer 1 and the invariant (`:137-152`), and the brief's read-only Romanian. Superseded or
  narrowed by this record (D9, *Consequences*).
- ADR 0113: superseded as to the lock.
- ADR 0141: its "Where" lines (D9).
- ADR 0174 O-L3-3: discharged.
- ADR 0178 A-21: completed (D8).
- ADR 0173 P-L3-3: proposed departure for reads (D12).
- ADR 0187: new buckets (D12).

## Dated note, 2026-11-29: owner rulings on the milestone's open questions

The owner answered O-1 to O-13 in chat; the rulings are in `docs/milestones/M14-translations-management.md`, *Owner rulings, 2026-11-29* (since 2026-11-30 that block is folded into the plan's §10.1; its original wording is at commit `d10af67b`). Those that touch this record: two languages only and no add-language screen (O-3); the text of dashboard-created catalogue rows, in every language including Romanian, is edited in Traduceri (O-4); edits and publishes are audited and viewing is not (O-9); limits reduced (O-10); no word checks beyond the structural ones (O-13). The record stays **Proposed** until the security read.

## Revision, 2026-11-30: the lean design, no approval workflow

**What changed [owner, relayed by the coordinator, chat 2026-11-29/30].** The owner approved the lean design
(`docs/design/mockups/Traduceri.dc.html`, revision 3, committed `762b7aab`; the request:
`docs/design/claude-design-prompt-translations-v3-lean.md`) and ruled: no approval workflow; both languages editable;
„De revizuit" shows the previous and the new file text side by side; two languages only, one page; publish from a
dialog and restore from a versions dialog; today's texts are version 1; edits, publishes and restores audited; the
limits of O-10; the manual pull; and a delivery that batches QA and review at the end. Each R-section below replaces
the D-section it names. Source cited at `762b7aab`; nothing under `apps/` or `packages/` changed since `65a27f58`
[run: `git diff --stat`].

### R1. Four statuses, no approval (supersedes D6)

A row is in none, one or two of: **Nepublicat** (the draft holds a change for it), **De revizuit** (R2's stale state,
or R3's other-language rule), **Lipsă** (no text: only a Catalog-created row's Russian, since the parity gate keeps
the files complete). No badge means the row equals the live site. Nothing is stored as a status. There is no Ciornă,
no Aprobat, no „Aprobă", no bulk approval, no `approvals` document, and no starting status to migrate.

- **ADR 0095 decision 4** (*"No agent marks a translation approved"*) loses its object: nothing is "approved" any more.
  Its intent, that only a human puts a translation in front of customers, now rests on publish: only a
  `translation.edit` holder publishes, and no agent uses the panel. Its second prohibition (no agent edits Romanian
  to ease a translation) binds unchanged.

### R2. Each edit stores the text it was written against (supersedes D5's hash)

Each text entry is `{text, base}`, where `base` is the running deploy's text the edit was written over: the file leaf,
or a Catalog row's authored Romanian, or `null` for a Catalog row's Russian written over nothing. The three states of
D5 stand, now by text comparison: **applies** (`base` equals the deploy's text and the text passes admission again),
**inert** (`text` equals the deploy's text), **stale** (anything else; renders the deploy's text, „De revizuit").

- **Why text and not a hash.** The owner's „De revizuit" shows the previous file text beside the new one; a hash cannot
  show it. With the text stored, status needs no hashing, so the status code is pure and client-safe, and
  `sha256-hex.ts` is not needed.
- **Cost.** About twice the bytes per entry. Every leaf overridden, with its base and a review reference, is under
  1 MiB [inf from 226,338 bytes of leaf text across both files, run 2026-11-30]; the application refuses a document
  over 2 MiB of compact JSON before any statement, under the 4 MiB column bound.

### R3. The other language: a stored review reference

The owner: editing one language of a key marks the other „De revizuit", in both directions. Per key, `reviews` holds
`{ro, ru}`, the two texts last known to agree.
- Language *X* of a key is „De revizuit" when a reference exists, *X*'s effective text equals the reference's *X*, the
  other language's does not, and *X* has text. **When neither equals its reference, both are flagged.** That state
  is reachable without an action on the key, through a release or a restore, and a flag must never vanish silently.
- An edit of one language with no reference stores the two effective texts from **before** the edit, so the other
  language is flagged. Acting on the key while the other language differs from its reference (editing the flagged
  language, filling a Lipsă text, the confirm of M14 Q-A) stores the two texts after the change, which clears it.
- **The reference is stored data, never re-read from the files.** Otherwise a pull that lands the Romanian edit in
  `ro.json` would clear the Russian flag with no one having reviewed it. An inert text entry never removes a reference.
- A reference changes only through a draft change to its key. The customer loader never reads `reviews`. A flag
  changes a status, never what renders.
- A `confirm` counts as one change in „Publică (N)"; a reference written as a side effect of a text edit does not.

The full case tables and properties are M14 §4 rules 4, 5 and 9.

### R4. Storage, and version 1 (supersedes D2 in part; answers O-1 as revised)

- **`translation_versions` (`0034`):** `id`, `sequence_number`, `texts` and `reviews` (`jsonb` objects, ≤ 4 MiB each),
  `change_count`, `published_at` (default `now()`, not granted), `published_by_account_id` (nullable **only** at
  `sequence_number = 1`, by a check constraint). No `approvals`, no `change_summary`: the versions dialog needs the
  number, who, when and the count only, and a version's full content is the history. Two consecutive complete versions
  can be compared if a diff is ever wanted.
- **`translation_draft` (`0035`):** the seeded singleton, its pending `changes` holding each change's author (`by`) and
  time, because the publish dialog shows who made each change.
- **Version 1 is seeded by `0034` itself**: `insert … values ('<fixed id>', 1, '{}', '{}', 0, null) on conflict do
  nothing`. The unattended screen accepts that shape, with no parentheses inside the values
  (`packages/persistence/src/migration-safety.ts:32-39`) [src].

**Why an empty version 1, seeded by the migration.**

| Alternative | Why not |
| --- | --- |
| **No version until the first publish**, the loader treating "none" as the files | Both the versions dialog and publish then need a synthetic "version 0", and restoring "today's texts" has no row to restore. |
| **An owner-run seed command**, as the price book's (`seed-price-book.ts`) | That command exists because the first book must be authored content. Version 1 here has no content, and the command would be one more owner step on each database; until it runs, publish has no base. |
| **A snapshot of today's file texts as version 1's entries** | It would pin today's wording over every later release: each entry's base is today's file, so the first developer change makes it stale, and every row the release touched would turn „De revizuit" with no edit behind it. |

So "version 1 = today's texts" holds in the only sense that stays true across releases: version 1 is **the files of the
running deploy**. Restoring it puts every text and every reference back to the files. Its publisher is null and it has
no audit row, which the runbook cross-check exempts, as `0023`'s does for the price book's first version
(`0023:33-38`).

### R5. Publish and restore (supersedes D7 in part)

- „Publică" inserts the next version with the complete `texts` and `reviews`, empties the draft and writes one
  `translation-published` audit row, in one transaction; it is refused only on `changed-meanwhile`.
- **It no longer re-admits and refuses stale texts.** A text whose base changed between the save and the publish is
  published as written; it is stale against the new deploy, renders the file text and shows „De revizuit". The loader's
  re-admission of applying texts remains the guard against a corrupt row. The design draws no publish-conflict screen.
- „Restaurează în modificări" puts the changes that turn the newest version into version *n* into the draft; it never
  publishes. D7's rule that a draft holding pending changes is replaced only after a confirm stating how many stands;
  the design does not draw that confirm and the UI wave draws it from the Dashboard's dialog pattern.

### R6. Catalog-created rows (supersedes D8; owner ruling O-4)

- Their name and description, **in both languages, Romanian included**, are edited in Traduceri. Catalog keeps the
  row's data; its text fields become read-only with a link here. Creating a row still asks for the Romanian name,
  which becomes the row's base text.
- Their texts travel inside the merged messages under a reserved namespace, read **raw** (not ICU), and are admitted
  raw (length, NFC, control characters).
- The preferred wiring is a synthetic key attached where the book is read for rendering, so only `resolveBookText`'s
  default branch changes; it must never be written into a stored book. M14 W6 verifies this before relying on it
  [inf].
- The pull never writes them to a file.

### R7. Access, audit, limits (supersedes D12 in part)

- `translation.edit` on a confirmed address; operators get the 403.
- Three audit actions: `translation-draft-changed {locale, kind, key}` with kinds `set`, `reset`, `keep`, `confirm`
  (a `confirm`'s locale is the flagged language);
  `translation-published {sequenceNumber, changeCount}`; `translation-restored-to-draft {fromSequenceNumber}`. Codes
  and ids only, never text.
- Viewing writes no audit row (O-9, ruled). This departs from ADR 0173 P-L3-3 for reads of public copy, by the owner's
  ruling.
- Per-account buckets, fail closed: read 300/h, draft 300/h, publish 10/h, restore 10/h, preview 120/h (O-10).
- „Cine" shows the account's e-mail, as the audit page does (`apps/web/src/staff/staff-audit-rows.tsx:82-84`) [src].

### R8. Delivery for M14 [owner, relayed by the coordinator, 2026-11-30, two messages]

M14 runs as a few big implementation waves, **one at a time**, each with only the gates that prove its change. One
closing phase holds the adversarial QA, a combined logic, security and clean-code review, the full gates, the test
audit and the close-out. Two per-wave exceptions are kept: the migration wave's owner approval and privilege test,
and a manual smoke check on the wave that makes the loader live.

- **This departs, for M14 only, from `AGENTS.md` rule 4 and `docs/WORKFLOW.md`** (QA gates review per wave; review
  tiered per wave).
- **Accepted risk:** a defect found at the close costs rework across waves built on it.
- **Mitigations** are listed in M14 §7: property tests on the pure rules as a W1 gate, real-database checks in W2 and
  W3, this record's security read at W0, and a security focus in the closing review.
- Whether `WORKFLOW.md` carries a dated pointer to this ruling is the coordinator's decision.

### R9. Owner answers

All of O-1 to O-13 are ruled; the final table is in M14 §10.1. O-1 is revised by R4. O-7 now reads: a developer's
change to a file text is shown as „De revizuit" only where an edit or a review reference sits on that key. Two
behaviours the code needs and the design does not draw carry defaults until the owner answers (M14 §10.2): Q-A
(clearing an other-language flag without an edit) and Q-B („Păstrez editarea mea" when the new file's placeholders
no longer fit).

### Dated note, 2026-11-30: Q-A and Q-B stand on their defaults (M14 W0 item 6)

The owner's standing instruction of 2026-11-29, relayed by the coordinator: *"if any questions just continue … defaults"*.
Q-A and Q-B (M14 §10.2) were not answered separately, so **both defaults stand**: Q-A, „Textul rămâne valabil" clears
the other-language flag without a retype (R3 names it); Q-B, „Păstrez editarea mea" opens the side panel with the
blocking placeholder error and saves nothing until the text fits. This is a default standing, not a ruling on the
merits; the owner may still change either.

### Records amended by this revision (dated pointers owed at M14 W0)

> **Written 2026-11-30 (W0 item 2):** the dated pointers for ADRs 0095, 0113, 0141, 0173, 0174, 0178 and 0187 are
> appended to those records. ADR 0141 also carries the rulings recovered from the copy lock (W0 item 3).

In addition to the list above:
- ADR 0095 decision 4: its approval prohibition loses its object (R1).
- ADR 0173 P-L3-3: departure for reads, now ruled (R7).
- ADR 0178 A-21: completed differently. Catalog-created rows' Romanian is edited here too (R6).

## Revision, 2026-11-30 (security read)

**Source.** The W0 security read of this record and of the M14 plan at `913ddb31`, by a read-only reviewer, relayed by
the coordinator on 2026-11-30. Its verdict: W1 may start once B1–B3 are in this record and in W1's acceptance list;
S1–S9 are written into W2–W4 now. N1–N7 and N9 are notes taken into the waves; no N8 was relayed. Each item below
**adds to or tightens** the R- and D-sections it names; nothing above is deleted. Facts the architect checked on
2026-11-30 are tagged; the rest is the reviewer's finding, adopted.

### Blocking for W1

- **B1. Admission compares the whole same-locale tree** (tightens D4). A text is admitted only when its parsed ICU tree
  equals the deployed same-locale text's tree in everything but literal words:
  - every arm, Russian `many` included;
  - the exact list of plural categories (none added, none removed);
  - every `=n` branch;
  - `pluralType` and `offset`;
  - number, date and time styles and skeletons, compared verbatim;
  - tag names and their nesting;
  - the count of `#` in each arm.

  The parity gate's cross-locale comparison, which allows the 18 listed divergences, stays a **separate, named
  function**. Admission never calls it, and it never calls admission's comparison.
- **B2. A closed set of keys** (tightens D3, D4 and R6).
  - **What is accepted.** A key is accepted only if it is in the precomputed set of the deploy's leaf paths, or is a
    created-row key matching the fixed grammar of N3. A locale is accepted only if it is in `routing.locales`.
  - **Where it is checked.** At the route, in the merge, in the read model and in the pull.
  - **How lookups are done.** Lookups use `Object.hasOwn`. The stored documents are read into null-prototype objects
    or `Map`s. The merge iterates the **deployed** keys and never the stored ones.
  - **When a text applies.** „Applies" also requires the deployed text to be a string.
- **B3. Characters and emptiness** (tightens D4).
  - **Refused characters.** Admission refuses `\p{Cc}`, `\p{Zl}`, `\p{Zp}` and the bidi controls. The class is one
    source: `LINE_BREAKING_CHARACTER` (`apps/web/src/lib/server/mail/mail-sender.ts:66`) [src] moves to a client-safe
    module, and `mail-sender.ts` imports it from there.
  - **The bidi set** is the domain's widest: U+061C, U+200E, U+200F, U+202A–U+202E, U+2066–U+2069
    (`packages/configurator-domain/src/preset/preset-name-rule.ts:12`) [src].
  - **New refusal, `empty`.** A text is refused when a literal run is blank after trimming where the deployed text's
    run is not.
  - **Measured [run, 2026-11-30]:** no leaf of either file contains a `\p{Cc}`, line-separator or bidi character, so
    every file text still passes admission unchanged.

### Written into W2–W4

- **S1. Publish and restore name what they expect** (tightens R5).
  - Publish carries `expectedDraftRevision`. The statement updates the draft `WHERE revision = $expected` and rolls the
    whole transaction back on 0 rows. So a publish never publishes edits its dialog did not show.
  - A restore that replaces pending changes carries both the draft revision and the newest sequence number it showed.
- **S2. Nothing to publish.**
  - The server refuses a publish of an empty draft with `nothing-to-publish`.
  - **Residual, named:** a restore-then-publish loop stores one complete version per pair. The publish bucket (10/h)
    bounds it, as with the price book.
- **S3. The loader under load** (tightens D3).
  - **Fetch sharing.** The fetch of a version's `texts` is memoised per version id **as an in-flight promise**. The
    entry is evicted on rejection, and a fallback to the files is never memoised. The memo keeps the newest one or two
    versions.
  - **Deadline.** `readTexts` has its own deadline. A request that passes it serves the files while the shared fetch
    completes for later requests.
  - **Back-off.** After a failure, each process backs off briefly before reading again.
  - **Logging.** The log line is a closed cause code (`timeout`, `unreachable`, `unparseable`, `missing-grant`), never
    driver text, and it is throttled per process.
- **S4. The owner's recovery path** is in the W2 runbook:
  - revoke the staff sessions;
  - the owner appends an empty or a known-good version with a stated publisher;
  - record the gap this leaves in the audit cross-check, which is expected.
- **S5. Addresses and links.**
  - **Owner default: yes**, by a cheap pattern. Admission, and the loader's re-admission, refuse a URL-like or
    e-mail-address-like token that is absent from the deployed text.
  - **Measured [run]:** 4 leaves per locale carry an e-mail-like token, for example `contact.emailPlaceholder`. No leaf
    carries a URL. Each file text's own token remains admissible.
  - **The cross-check is automated.** The runbook's "every version after the first has a `translation-published` row
    with its sequence number and an equal `changeCount`" runs inside the existing 03:45 export job, not only as a
    manual query.
- **S6. The pull's credential (owner-accepted residual, by default).**
  - `pnpm translations:pull` uses the application-role URL supplied per invocation, like the other runbook commands.
  - **Residual:** a developer machine handles a credential that can write. A dedicated read-only role is the later
    hardening.
  - The „Descarcă fișierele" fallback stays described and is not built.
- **S7. Where the privilege proof runs.**
  - The `app_designs` privilege proof (M14 A2-3) runs on **preview**, before any push. The run quotes the "reached
    database … as role …" line.
  - The shared test database runs only the store's contract suite.
- **S8. The overrides-on e2e spec runs only against a server on the test database**, never preview.
  - This corrects D3's sentence *"The e2e server reads the preview database"* for that spec.
  - The ordinary e2e runs stay in file-only mode, wherever their server points.
- **S9. The unit of conflict is a key** (tightens D2 and R3).
  - The unit is key *K* across `ro` and `ru`, together with `reviews[K]`.
  - **Save.** A per-key save carries the draft state of *K* it expected. The one server-side retry re-reads the draft,
    re-checks that state, and recomputes the review rule from the fresh draft. Otherwise it answers `changed-meanwhile`.
  - **Live-session check.** Publish, restore and every draft write check, **inside the SQL statement**, that the
    acting session is live, as the price book's draft write does
    (`packages/persistence/src/price-book-statements.ts:105-143`) [src].

### Notes taken into the waves

- **N1. The e-mail preview.**
  - **Where the preview HTML goes.** It renders into a sandboxed `iframe` with no scripts and no same-origin, or as
    React text.
  - **The token.** The preview uses a fixed dummy token that matches `URL_SAFE_TOKEN`
    (`account-mail-messages.ts:94`) [src].
  - **No sending.** It never mints, queues or sends anything.
  - **Unsaved values.** Unsaved field values are admitted before rendering.
- **N2. The parser in production.**
  - **One version.** A gate checks that the direct `@formatjs/icu-messageformat-parser` dependency (3.5.17 in
    `devDependencies` today [src]) is the version that the runtime's `intl-messageformat` resolves. The runtime's
    `intl-messageformat` comes through next-intl 4.14.2 and is not a direct dependency [src].
  - **Same options.** Admission parses with the runtime's options.
  - **Differential test.** Every admitted fixture formats through `createTranslator` with `onError: throw`.
- **N3. Created-row keys.**
  - **Grammar.** A key is built only from the row's application-minted 21-character id, never from `ruleId`.
  - **Reserved namespace.** The namespace is reserved by a gate, so no file leaf may use it.
  - **Active rows only.** Only active-book rows are injected, and only active rows accept draft writes.
- **N4.** `0034` puts an upper bound on `sequence_number`.
- **N5. The pull's declaration file.**
  - It writes `ro.d.json.ts` by JSON serialisation or next-intl's own generator. It is tested with texts containing a
    backtick, `${`, `*/` and `"`.
  - It never adds a key absent from the file.
- **N6.** The file-only variable is listed in `docs/best-practices/environments-and-resources.md` under *Variables not
  yet set*.
- **N7.** A static gate checks that every deployed key and every created-row key fits `AUDIT_DETAIL_ID_SHAPE`.
- **N9.** `connection()` makes the few remaining static pages dynamic. S3's back-off bounds what that costs when the
  database is slow.

## Final state, 2026-11-30

**Source.** The coordinator's close-out brief for M14 step C6, relayed to the scribe on 2026-11-30, for branch
`claude/m14-translations` at `d5030531` (W1–W6, the C1 QA pass and the C3 fixes). Evidence tier: **doc-quoted
(relayed)**. The scribe read no source and ran nothing; each item below is the coordinator's statement of what shipped,
not something re-read at HEAD. This section **adds to** the revisions above; where it differs, it is the later word and
the text above is kept as history.

### What shipped, and where it differs from the record above

1. **D1: the store is module-scope, not `globalThis`.** The loader's store lives in a module-level variable.
2. **Publish requires `expectedNewestSequenceNumber`.** The publish body now carries it, beside S1's
   `expectedDraftRevision`.
3. **Review references carry a confirm marker, with replay on revert.** (Tightens S9's review rule.)
4. **Admission refuses more characters and tokens than B3 and S5 named.**
   - `\p{Cf}` and `\p{Co}` are refused.
   - A bare-domain or IPv4 token is refused when it is **new** (absent from the deployed text).
   - **Known false positive:** an abbreviation glued to a word (a full stop followed directly by letters) reads as a
     bare domain.
5. **Created-row keys.** The shape is `createdRow.<minted id>.<name|description>`. Such keys are for rendered copy
   only and **never appear in a stored book**. Priced accessory lines carry the key.
6. **No-op restores are not listed** in the versions list.
7. **The e-mail preview is React text**, not a sandboxed `iframe` (N1 allowed either).

### Residuals and open items

- **F3 residual (security).** The nightly audit cross-check (S5) can be forged by a holder of the leaked application
  credential. The real fix is a `SECURITY DEFINER` publish path or a separate role. **Deferred; no owner or wave yet.**
- **Nit 4.** `/ru` shows the authored Romanian for a created row that has no Russian text.
- **`price-stores.ts` uses the same `globalThis` pattern** that D1 now avoids. Whether it is a hazard there is
  **unverified**.
- **Deferred:** splitting the large React components of the panel.

Verification and what was not run: `docs/STATUS.md`, the M14 entry.

## Dated note — 2026-12-12: the translation routes' limits count per organization (M18 W1b; the scribe; this record's text is not edited)

The translation routes' buckets (R7, d12) count per organization, and each figure is the global default an override may
replace ([ADR 0197](0197-the-platform-is-one-shared-schema-of-organizations-isolated-by-row-level-security-org-1-is-the-consumer-platform-and-lemnaria-is-its-own-organization.md)
d13; table, row 0188 (limits)) [doc-quoted]. As built: the digest leads with the organization and the figure is read
through `effectiveFigureOf(policy, organization)` [doc-quoted: [M18 plan](../milestones/done/M18-multi-tenant-foundation.md)
§5.2, §6 W1b; commit `cd7fffb1`; the scribe ran nothing]. The per-organization overlay and draft, and the
`globalThis` cache question under *Final state*, are W6b's amendment, not this note.

## Dated note — 2026-12-23: the deploy's files answer only for a directory outage (R2, D3 step 4; M23 W1; the scribe; this record's text is not edited)

**Built on M23's branch, not merged; database checks pending.** The request config falls back to the deploy's own message
files only when the directory is unavailable (`isDirectoryOutage`: an `OrganizationDirectoryError` other than
`unexpected-answer`). A row the directory cannot read (`unexpected-answer`), an unmapped host, a suspended organization
and a misconfigured host source end the request instead of showing another organization's words. Text-only pages call
`requireOrganizationOrOutage()` in their body, because a refusal in the layout does not hold back the page below it. Consequence, **not ruled by the
owner (M23 Q14):** in a full directory outage every address shows Lemnaria's texts. Evidence: `effective-messages.ts`,
`i18n/request.ts`, `require-organization-or-outage.ts` [source-verified].

## Dated note — 2026-12-23: `brand` names the organization, and no stale override is rebased (M23 W2; the scribe; this record's text is not edited)

**Built on M23's branch, not merged; database checks pending.** Reasons are in the **Proposed** [ADR 0202](0202-an-organizations-languages-name-and-phone-come-from-its-own-settings-and-a-settings-row-that-cannot-be-read-enforces-no-language-and-hides-the-phone.md)
decision 5, which the owner has not ruled on.

- **`brand` on the request path.** After the overlay is merged, one function replaces `brand` with the resolved
  organization's display name, escaped so it is never read as ICU, and only where `brand` is still the file's text. A
  published override of `brand` therefore still wins [source-verified: `effective-messages.ts:634-648`, `withOrganizationBrand`].
  Mail and jobs keep the files' `brand` until W2b [source-verified: `effective-messages.ts:607-608`].
- **Three keys now take `{brand}`** (`submissionResult.whatsappMessageToShop`, `accountKitchens.hideBody`,
  `accountRegister.legal`). Under the stale rule above, a published override of one of them, written against the old
  file text, is stale and renders the new file text. W2 does not rebase it (plan D10). **The owner's listing of
  Lemnaria's overrides of those three keys and of `brand` is owed before the slice merges; no document read records it
  as run.**
- **Fallback.** In a directory outage `i18n/request.ts` serves the files, so `brand` reads "Lemnaria" on any host, as
  before (see the note above).
