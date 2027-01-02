# M20 W3 — First run: dispatch plan

> **STATUS: CLOSED 2027-01-02 (the wave; M20 stays In progress).** PR #50 merged 2027-01-02T09:54:03Z (merge `9bf6512d`,
> head `5f674354`) [`gh`, relayed by the coordinator]. The last open acceptance criterion of §7 S5, the default browser
> suite passing, is met on CI: every e2e job on `5f674354` succeeded (desktop 13 shards, mobile 14 shards, shard budget)
> [`gh`, relayed]. The other S5 criteria stand on the live passes recorded below (run 2 and the third pass, 2 tests each, 0
> rows left). **Also read by the coordinator with `gh`/`git` (relayed):** every non-e2e check on `5f674354` succeeded (format,
> lint, typecheck, unit test shards, build, boundary, lockfile, sca); `5f674354` changed only four files under
> `apps/web/tests/e2e/support` (no spec, no app code); `main`'s push run 53281106026 for merge `9bf6512d` finished with
> FAILURE (`gh`, 2027-01-02): one e2e test failed, mobile shard (6, 14), `qa-7e3b-s6-lock.adversarial.e2e.spec.ts` "release
> timing, round 6: the second tab's POST carries the value the first tab's response set"; 91 other tests in the shard passed;
> cause not investigated, a timing flake is only a suspicion (backlog 463). **Still unverified:** `pnpm ci:local` as one command on the final head (the last local
> run, on the merged-`main` tree before `5f674354`, passed every gate except e2e and e2e-shard-budget, which need
> `TEST_DATABASE_URL`). **Flakes on the way:** mobile shard 13
> failed on two staff-preset helpers (stale "saved" notice in `moveCard`; one early Continuă press at Step 1, also failed on
> main run 52622728888, 2026-12-29), fixed test-only in `5f674354`; causes inferred, not reproduced. Mobile shard 5
> (`qa-7e3b` owner-gate body check) failed once and passed on re-run, cause not investigated. Both in backlog 463.
> **Deferred:** backlog 458, 459, 462, 463; Q3, Q4, Q6 (this plan §9) stay owner questions. Older "NOT closed" lines below
> are superseded.

> **STATUS: IN PROGRESS, 2026-12-30.** Built and committed: S1 and S2 `a24b01dc`, S4 page census `6a625f5e`, review fixes
> `dab50618` (R1.1 to R1.3, R1.6, R1.7; hooks ran on every commit). QA on S1 and S2: web 2033 files, 52823 passed, 3 skipped;
> domain 587 files, 16848 passed, 1 skipped. After the fixes: affected tests (196 files / 6982 passed; 5 files / 138 passed
> after the last edit), web typecheck, eslint on changed files, `format:check` pass; full suites, `ci:local`, e2e not run.
> R1.8: W1's `qa-m20-w1-kind-gate` edited additively. **Not built (as of this first entry; superseded below):** S3a, S3b
> (were waiting on the owner's approval, Q5); S5 (was waiting on the owner's yes to a database, Q1; answered, and S5 ran,
> see the 2026-12-30 live-pass entry). W4 not started.
> **2026-12-30 `pnpm ci:local` on `01290c93`:** format, lint, typecheck, test (web 52959 passed / 2 skipped; domain
> 16853 passed / 1 skipped), build, boundary, lockfile and sca PASS (sca: 1 advisory below high). `e2e` and
> `e2e-shard-budget` FAILED only because `TEST_DATABASE_URL` is not set in this worktree, so the default browser tests did
> not run. W3 therefore still has no green default e2e.
> **Amended 2026-12-31** on two owner rulings (relayed by the coordinator): Q2 is answered with option B (new slice S1b),
> and a third step, "create your first preset", is added (D8, D9, new slice S2b).
> **2026-12-30:** the owner approved `lemn_conf_m23_test` for S5 (Q1); `0061`, `0062` and the three `app_m18` grants were
> applied there and read back.
> **S5 live pass, 2026-12-30 (run by the coordinator on `lemn_conf_m23_test`, owner-approved; relayed, not re-run by the
> scribe):** run 1 FAILED on the 45-minute test timeout, a test-fidelity fault: the spec read the body of the successful
> preset-save response, which the app never consumes, so Chromium never delivered it (the save itself answered 201;
> cleanup removed the organization, 0 left). Test-only fix in `apps/web/tests/e2e-first-run/support/first-run-steps.ts`
> (the page's fetch is wrapped to read a clone for the id, with a bounded wait): 1 of the 5 allowed S5 fixes, no
> production fix. Run 2 PASSED, 2 tests in 4.7 min (the planted `console.error` control and the whole pass, including a
> real preset save, publication, account and 404 pages, audit rows). Teardown: 1 organization and 1 sign-up row removed,
> 0 left; organizations 1 and 2 have the same content as before in 66 of 66 tables; platform rate-limit rows 292 -> 299
> remain by design. Lemnaria's active price book could not be read on this database, so its visitors were shown no price
> (a property of that database, see step 5 of the journey notes; not a finding about the price book). The temporary
> allowlist line was removed and never committed. **W3 is still NOT closed:** the Lemnaria default e2e
> (`pnpm test:e2e`) and `pnpm ci:local` have not run.
> **Update 2026-12-31 (relayed): S1b, S2b, S3a and S3b are built, QA'd, reviewed and committed.** Q2 and Q5 closed (owner:
> option B; three-step drawing and ro/ru copy approved). **W3 is NOT closed:** (at that entry S5 had not run; it has since,
> see the live-pass entry above); Lemnaria e2e and `ci:local` not run. Final tree: web 2041 files, 52956 passed, 1 failed, 3 skipped;
> domain 16853 passed, 1 skipped; typecheck and `format:check` pass. The failure, `tests/signup/qa-m23-w5-s4a-challenge-and-body.adversarial.test.ts`
> "never a 5xx, for any JSON value" (fast-check seed -746678427: a 429, the list allows 202/400/409), is untouched by W3;
> the file alone then passed 85/85 (backlog 458). Review round 2: R2.1, R2.4 fixed; R2.2 (the staff panel imports the copy
> hook from the done screen's folder) deferred to backlog 459; R2.3 (nit) deferred. Visual capture was a throwaway harness
> with a fake fetch at 390/900/1440, not a real stack. Older "not built" statements above are superseded.
> **Update 2026-12-31 (relayed): backlog 460 and 461 (header CSS in `room.module.css` and `account.module.css`) fixed**, QA'd
> once with one low regression fixed by the developer (not re-QA'd); third live pass on `lemn_conf_m23_test` passed (2 tests,
> 4.6 min, 0 rows left). S5 fix budget: 3 of 5 used. Residuals accepted at 320 px; see `docs/backlog/resolved.md`. W3 is
> still NOT closed (Lemnaria e2e and `ci:local` not run on this state).
> Original header follows. Branch `claude/m20-w3-w4`, cut from `origin/main` `7a67280d` (W0 and W1 merged in PR #44).
> Parent: [M20](M20-organization-admin.md) §5.3, §6 row W3, §7 W3. **Tier: Light + visual, one combined reviewer**
> (M20 §6). Nothing here was run; no database was read.

**Evidence.** **[src]** read at `7a67280d` (2026-12-31 rows: at the branch head `e3536efa`) with file:line. **[doc]** a
dated record. **[inf]** the architect's reasoning.

## 1. Goal and scope

A brand-new manufacturer's administrator gets a stateless "getting started" panel. Every staff and customer page of a
freshly provisioned organization is shown to render a deliberate state. The consumer organization's kitchen list loses
its segment control, because only sent kitchens exist for it.

**In:** the panel (three steps: D1, D8), the consumer's segment control (D6), a census of every page with its expected
state, and a live pass on a freshly provisioned organization with up to five fixes.
**Out:** the phone step (W4, D1), the settings and team pages (W4, W6), where staff land after sign-in (Q4), and any
change to `api/staff/kitchens` (D6).

**Must not happen**
- The panel stores anything: no write route called, no cookie, no `localStorage` or `sessionStorage`, and no audit row
  beyond the `kitchens-listed` row the list already writes for each answer.
- The panel shows for an operator, the consumer organization or Lemnaria. For any of them, its facts are not read.
- The panel's reads add any SQL, or read any personal data without the audit row ADR 0173 requires.
- The panel links to a page that answers `404`: no link to `staff/settings` or `staff/team` in W3.
- A step is drawn as done. A step either shows or is absent; there are no ticks, counters or "done" text.
- A manufacturer's segments change, or `STAFF_KITCHEN_SEGMENTS` (`staff-kitchen-query.ts:14-18`) or the audit reader's
  acceptance of `drafts` and `all` (`staff-audit-action.ts:240`).
- Lemnaria's rendered pages change, or one of its e2e specs is edited (M20 M-1).
- Any database is touched before the owner says yes (§5). No env file is sourced.

## 2. Facts this plan rests on [src]

| Fact | Where |
| --- | --- |
| Provisioning writes price-book version 1 from the template, published by the administrator, and an empty draft pointing at it. The version id is drawn by the process | `provisioning-seed-statements.ts` (`seedPriceBookVersionOneStatement`, literal `1`); `provisioning-batch.ts:30-31, 125-147` |
| Lemnaria's owner-run seed also writes sequence 1; a publish writes `expectedActiveSequence + 1` | `price-book-statements.ts:411-425, 339` |
| The template has 22 cabinet rules, hardware and material tiers, and two accessories | `configurator-domain/src/pricing/sample-price-book.ts:367` (shape read from the built package) |
| The notification address is seeded from the sign-up e-mail, so "address set" is true at birth | `provisioning-sign-up-statements.ts:117-133` |
| There is no phone column yet | M20 §3 *Settings row*; `0057_create_organization_settings.sql:45-47` |
| Lemnaria's three `uses_deployment_*` flags are `true`; a provisioned organization's are all `false` | `0057…sql:50-53`; `provisioning-sign-up-statements.ts:118-121` |
| An organization's own links follow the canonical-origin rule; `/{locale}` is Step 1's entry | `organization-mail-identity.ts:158-181`; `public-origin.ts:87-112`; `app/[locale]/route.ts` |
| A page is never linked before its directory exists | `staff-page.ts:34-42` |
| The list's first request is always unfiltered `sent`, page 1; filters live in component state, never the address | `use-staff-kitchens.ts:26-28, 162-175, 240-247` |
| Under `sent-only`, `drafts` is always empty and `all` holds the same rows as `sent`, sorted by modification date, with the status filter disabled and its "only for sent" hint shown | `staff-kitchen-statements.ts:110-127`; `staff-kitchens-list.tsx:175`; `staff-kitchen-filters.tsx:51, 268-272` |
| W1's tests pin a consumer `?segment=drafts` to `200` with total 0 | `consumer-organization-sent-only.test.ts:116-124`; `qa-m20-w1b-sent-only-routes.adversarial.test.ts:545-564` |
| Staff copy resolves outside `resolveContent`, whose leaves are the golden 314 and 705 | `content.ts:1592` vs `:2668`; `golden-output-fixtures.ts:657-677`; `golden-output.test.ts:282, 366`; `content.test.ts:181` |
| Administrators hold every staff capability (`price.edit`, `preset.create`, `preset.manage` included); operators hold none of these three | `capabilities.ts` (`OPERATOR_CAPABILITIES`, `ADMINISTRATOR_CAPABILITIES`) |
| `confirm-email` is `notFound()` in the shipped build; `revert-email` is not gated | `account/confirm-email/page.tsx:21, 39`; `email-change-enabled.ts:6`; `account/revert-email/page.tsx:31` |
| The only staff named states are `staff-kitchens-empty`, `staff-audit-empty`, `staff-presets-empty`, `publish-empty`, plus page ids `staff-{kitchens,audit,presets,translations}-page` | `rg data-testid` over `staff/`, `price-dashboard/` |
| No mockup was found that draws a getting-started panel | `docs/design/mockups/` top level, searched for "primii pași", "getting started" and "onboarding": no hit. Subfolders not opened |
| The harness checks the allowlist and nothing else: it pins no database name | `tests/e2e-signup/support/run-environment.ts:65-92`; `tests/e2e-signup-journey/support/command-target.ts` |
| Main's allowlist names `lemn-conf-v2-staging` and CI's eight databases, but neither `lemn_conf_m23_test` nor `lemn_conf_m21_test` | `packages/persistence/src/test-database-url.ts:20-40` |
| **2026-12-31.** Saving a kitchen as a preset needs a signed-in session holding `preset.create`; the save route and the design read ask the same policy, so the server decides whether the button shows | `lib/server/preset/preset-authoring-policy.ts:12-15, 33-42` |
| `StaffPresetStore.listLive()` returns every live preset, published or hidden, in Step 1's order. A `StaffPreset` holds id, position, status, room facts, typed name, thumbnail type and finish, and no personal data. Past 250 live presets it answers `too-many` | `persistence/src/staff-preset-store.ts:124, 127-145, 306-307` |
| `GET /api/staff/presets` (`preset.manage`) writes no audit row | `app/api/staff/presets/route.ts:14-18` |
| Step 1 offers only published presets near the room, at most `PRESET_LIST_LIMIT`, then adapts each one in the browser | `app/api/presets/route.ts:36-43, 57`; `room/preset-offers.ts:1-8, 46-57` |
| A preset is never made from a personal field of a kitchen (ADR 0186 d13) | `lib/server/staff/staff-kitchen-preset.ts:77-81` |
| The default e2e suite fakes the preset save and listing at the browser, so a real save is not proven there | `tests/e2e/support/preset-owner-loop.ts:5-10` |
| The sign-up harness counts and removes `presets` and `preset_working_copies` rows a run made | `tests/e2e-signup/support/owner-database.ts:74-75` |
| The journey browser maps every host of the run, port included, to its https front, so a link with no port opens as written | `playwright.signup-journey.config.ts:44-47, 105-107` |
| The editor draws `price-row` only while a price is shown | `app/configurator/configure/configure-screen.tsx:370-371` |
| The staff screens' Russian uses ты ("используй «Скрыть»") | `messages/ru.json`, `staffPresets.deleteBody` |
| The kitchens page gate already returns the session's organization and kind (`signed-in-page.ts:42-45`), but `readStaffPage` passes on only the kind. `readGettingStartedFacts` resolves the organization again (`requestOrganizationId`) | `lib/server/staff/staff-page.ts:57-60, 92`; `lib/server/staff/getting-started.ts:35` |

## 3. Decisions (2026-12-30, architect; D6, D8, D9 2026-12-31; each open to the owner unless marked)

| # | Decision | Alternatives rejected |
| --- | --- | --- |
| **D1** | **W3 ships three steps: review and publish prices, create your first preset (D8), and share the link. W4 adds "set the shop phone", with its page and column, before "share".** The phone step hides once W4's effective phone is set (the flag, or a non-null `shop_phone_e164`). There is no address step, because the address is set at birth. M20 §5.3 and §6 row W4 say this. | A W3 phone step with no link until W4: it would link to a `404` or show an action nobody can take. A text-only step that never hides: a fake "not done". |
| **D2** | **The prices step hides once the active version's sequence number is at least 2**, meaning the organization has published once itself. The text says "review **and publish**", so it matches the fact. An organization that keeps the sample prices keeps seeing the step (Q3). | "Has a published book" or "0 pending": both are true at birth. A dismiss button: it needs storage. |
| **D3** | **The share step hides once the unfiltered `sent` answer of the kitchens list totals at least 1.** Only an answer to segment `sent` with no status, no search and not changed-only counts. No new read: that request is already made and already audited (ADR 0173 P-L3-3). The link is `https://<canonical host>/<default locale>` (canonical-origin rule, never `Host`), and the step's text says it stays until the first kitchen arrives. | A server count through `listPage`: it reads kitchens with no audit row. A new `countSent` SQL: it needs a database, which a Light wave cannot have. "Link copied": it cannot be observed. |
| **D4** | **Eligible: kind `manufacturer`, holding `price.edit`, `preset.create` and `preset.manage`, and no `uses_deployment_*` flag `true`.** Eligibility is judged first, and only an eligible person's facts are read. **Drawn: eligible, every fact read, a canonical link made, and at least one step open.** The capabilities are the session's own as held, never derived from the role name. Lemnaria is excluded by its flags. | Showing it to Lemnaria when its facts are false: its test databases can be at sequence 1 with no sent kitchen, which breaks M-1. A preset step for a viewer who cannot save one: an action they cannot take. |
| **D5** | **Unreadable means absent.** Any of these means no panel: unreadable settings, an unreadable price state, an unreadable preset list or `too-many`, no canonical origin, or a failed first list answer. A later successful Retry may draw it. The page is never refused because of the panel. | Drawing only the steps whose facts were read: an unread step would look done. |
| **D6** | **Owner ruling 2026-12-31, option B: the consumer's kitchen list has no segment control.** The list is `Trimise`, and the status filter is always enabled. `staffKitchenSegmentsOf("sent-only")` is `[sent]`, and a single offered segment draws no fieldset. The screen change only: `?segment=drafts` and `?segment=all` on the API keep W1's `200` answers (the page has no URL filter). Option A, built in `a24b01dc`, is undone by S1b. | Option A (`Trimise \| Toate`): `Toate` only re-sorted the same rows and disabled the status filter. `400` for consumer values: it changes a Full-tier route in a Light wave. Narrowing `STAFF_KITCHEN_SEGMENTS`: it breaks manufacturers and stored audit rows. |
| **D7** | **Placement: kitchens page only, between the filter bar and the results**, drawn in the same render as the list's first answer, in the place of the loading state, so the filters never move under a finger. | Above the filters: they would shift when the answer lands. Reserving space: the height is 0 to 3 steps and unknown until the answer. |
| **D8** | **Owner ruling 2026-12-31: a "create your first preset" step.** It hides once at least one live preset has status `published`. The fact comes from `getStaffPresetStore(organization).listLive()`: the read behind the staff presets screen, which holds no personal data and writes no audit row on its own route (§2). No new SQL and no bucket. Hidden presets do not count, because Step 1 offers none. `too-many` is unreadable (D5); a first-run organization cannot reach 250. Accepted residual: Step 1 offers presets per room, so a published preset that matches no room the customer picks still hides the step. The text says "publish a preset", not "Step 1 offers one". | "Step 1 actually offers one": that depends on the room and runs only in the browser. Counting hidden presets: Step 1 offers none of them. The public `/api/presets`: it lists by room and is rate-limited per visitor. |
| **D9** | **The preset step's link is the relative `/{locale}/configurator/room`, on the host the staff page is served from.** Staff sessions are per host (ADR 0197 d6), so a relative link keeps the administrator signed in and lets the save policy see `preset.create`. The canonical absolute link is for customers (D3) and could leave the session on an alias host. The working flow on a provisioned host is proven live in S5, not inferred: the default e2e suite fakes the save (§2). | The canonical absolute link: it may drop the session. `staff/presets`: that screen orders and hides presets; it cannot create one. |

**Drawings.** An approved drawing gates S3a; Q5 is still open. "Atelier Nord" stands for the organization's own name.

```
390 x 844, a provisioned manufacturer's administrator   1440 x 900, the same
+--------------------------------------+                +--------------------------------------------------------------------+
| [=]  Atelier Nord                    |                | Atelier Nord | Bucătării clienți | Jurnal | Presete | Prețuri ...   |
| Bucătării clienți              (h1)  |                +--------------------------------------------------------------------+
| Afișează: (Trimise)(Ciorne)(Toate)   |                | Bucătării clienți                                            (h1)  |
| [search .............]               |                | Afișează: (Trimise)(Ciorne)(Toate) [search.......] [status v]      |
| Status [Toate v]                     |                | +----------------------------------------------------------------+ |
| +----------------------------------+ |                | | Primii pași                                              (h2)  | |
| | Primii pași                 (h2) | |                | | Câțiva pași înainte de primii clienți. ...                     | |
| | Câțiva pași înainte de ...       | |                | | 1 Revizuiește și   | 2 Creează primul     | 3 Trimite linkul   | |
| | 1 Revizuiește și publică prețurile| |               | | |   publică prețurile|   preset             |   clienților       | |
| |   Prețurile de acum sunt ...     | |                | | |   Prețurile de ... |   Clienții pornesc...|   Clienții își ... | |
| |   [ Deschide prețurile ]         | |                | | |   [Deschide        |   [Desenează o       |   https://atelier- | |
| | 2 Creează primul preset          | |                | | |    prețurile]      |    bucătărie]        |   nord.example.md/ | |
| |   Clienții pornesc mai repede ...| |                | | |                    |                      |   ro               | |
| |   [ Desenează o bucătărie ]      | |                | | |                    |                      |   [Copiază linkul] | |
| | 3 Trimite linkul clienților      | |                | +----------------------------------------------------------------+ |
| |   Clienții își desenează ...     | |                | Nicio bucătărie trimisă încă.                                      |
| |   https://atelier-nord.example.  | |  <- wraps      +--------------------------------------------------------------------+
| |   md/ro                          | |
| |   [ Copiază linkul ]             | |                 Fewer steps open: the columns that remain share the width;
| +----------------------------------+ |                 one step takes the full width. Numbers follow the steps drawn.
| Nicio bucătărie trimisă încă.        |
+--------------------------------------+

The consumer's list (owner's option B, both widths): no "Afișează" row; search and Status [Toate v] always enabled.
```

## 4. New copy (owner approval list) and the i18n recount

There are thirteen keys under `staffKitchens.gettingStarted`, resolved inside `resolveStaffKitchensCopy`, so no area label
is needed (`ro.json:2412`) and `use-content.ts` is not changed. The Russian is drafted in ты, like the staff screens
(§2), per ADR 0095 d2, and is owed the owner's reading. The 2026-12-30 Russian is re-drafted below. Q5 is open.

| Key | ro | ru |
| --- | --- | --- |
| `title` | Primii pași | Первые шаги |
| `intro` | Câțiva pași înainte de primii clienți. Fiecare dispare când e gata. | Несколько шагов перед первыми клиентами. Каждый исчезает, когда выполнен. |
| `pricesTitle` | Revizuiește și publică prețurile | Проверь и опубликуй цены |
| `pricesBody` | Prețurile de acum sunt cele de exemplu. Pasul dispare după prima publicare. | Сейчас действуют цены-образцы. Шаг исчезнет после первой публикации. |
| `pricesLink` | Deschide prețurile | Открыть цены |
| `presetTitle` | Creează primul preset | Создай первый пресет |
| `presetBody` | Clienții pornesc mai repede de la un preset. Desenează o bucătărie și apasă „Salvează ca preset”. Pasul dispare când ai un preset publicat. | Клиентам проще начать с пресета. Нарисуй кухню и нажми «Сохранить как пресет». Шаг исчезнет, когда у тебя будет опубликованный пресет. |
| `presetLink` | Desenează o bucătărie | Нарисовать кухню |
| `shareTitle` | Trimite linkul clienților | Отправь ссылку клиентам |
| `shareBody` | Clienții își desenează bucătăria la această adresă. Pasul dispare când primești prima bucătărie. | Клиенты проектируют кухню по этому адресу. Шаг исчезнет, когда придёт первая кухня. |
| `shareCopy` | Copiază linkul | Скопировать ссылку |
| `shareCopied` | Linkul a fost copiat. | Ссылка скопирована. |
| `shareCopyFailed` | Nu s-a putut copia. Selectează linkul și copiază-l. | Не удалось скопировать. Выдели ссылку и скопируй её. |

The quoted button names are the existing `presetSave.open` (`Salvează ca preset` / `Сохранить как пресет`).

**Recount.** Expected: 314 (`content.test.ts:181`, `golden-output.test.ts:282`) and 705 (`golden-output.test.ts:366`),
**unchanged** [inf, §2]. The implementer runs both and quotes them. A figure that moves gets a dated comment and is
reported, never edited silently. `ro.d.json.ts` is regenerated by next-intl.

## 5. The pass: page list, harness and database

**Page list.** There is one row per `page.tsx` under `apps/web/src/app` (45 at `7a67280d`). A scan test fails on an
unlisted page and on a row whose file is gone. Each row gives its audience, precondition, expected status, and named
state as a test id or heading **with the source file:line it was taken from**. S4 fails any visited row with no state.
The combined reviewer reviews the table before S5 is dispatched.

| Group | Rows | Expected |
| --- | --- | --- |
| Staff: the new administrator on its own host | `staff/audit` (visited first), `staff/kitchens`, `staff/presets`, `staff/translations`, the 14 `staff/catalog/**` pages | `200`. Audit: exactly `staff-audit-empty`. Kitchens: `staff-kitchens-empty` and the panel. Presets: `staff-presets-empty`. Publish: `publish-empty`. Others: the state S4 records. `cabinets/[ruleId]`, `hardware/[tierId]`, `materials/[tierId]` and `accessories/[accessoryId]` take the template's first id. `publish/[versionId]` takes version 1's id from the history page |
| Staff, after a visitor sends a kitchen | `staff/kitchens/[id]`, `staff/kitchens/[id]/3d` | `200` with the kitchen |
| Customer: a visitor | `configurator/room`, `configurator/contact`, `d/[id]`, `d/[id]/review`, `d/[id]/contact`, `d/[id]/done`, `s/[token]` (only if the flow mints one, else marked untested with the reason), `privacy-notice` | `200`. Step 1 in its no-presets state (`preset-offers.ts`). **`d/[id]` shows `price-row` (`configure-screen.tsx:371`) holding a figure**, not only `bottom-bar-back`; S1b's slice corrects the row in `tests/app/page-census-table.ts:302-308`. Review and contact are priced from version 1. The privacy notice shows its placeholder (M23 Q8) |
| Customer: account pages, no session | `account/login`, `register`, `forgot-password`, `reset-password`, `verify-email`, `revert-email` | `200`; a token page with no token shows its invalid-link state |
| Customer: a signed-in client of the new organization | `account/kitchens`, `profile`, `password`, `export` | `200` with the client's state |
| `404` by design | `account/confirm-email` (e-mail change is off, §2), `[...unmatched]`, `account/[[...unmatched]]` | `404` asserted |
| Excluded, with reason | `(platform)/signup*` (the platform host, covered by M23); `internal/*` (harness pages) | not visited |

Matrix: every visited row × `ro`, `ru` (the organization signs up offering both) × 390×844 and 1440×900.

**S5 order:**
1. Audit: empty.
2. Kitchens: empty, panel with three steps.
3. Catalog.
4. The customer pages at version 1.
5. The administrator follows the preset step's link **by clicking it**, composes a kitchen, and saves it as a preset
   through the real save route (no browser interception). Back on kitchens, the preset step is gone.
6. As a visitor, open the share link exactly as the panel shows it: `page.goto` on the element's text, not
   rewritten. It lands on Step 1 on that host, and that Step 1 offers the preset. This works with no port in the link
   because the run's host rules map every host, port included, to the front (§2), so "as shown" is not weakened.
7. Send a kitchen. The staff kitchen pages show it, and the share step is gone.
8. One publish, and then the panel is gone.

An unknown kitchen id (its named not-found state) is checked **outside** the zero-console-error matrix, because the
browser logs the failed `404` fetch.

**Harness.** Only M23 W6's journey makes a real provisioned organization: `playwright.signup-journey.config.ts` runs
sign-up, the mail double, confirmation, and a teardown that counts and removes what the run made, presets included
(§2). S5 adds its own config and spec beside it, and reuses `sign-up-steps.ts`, `staff-steps.ts`, `visitor-steps.ts` and
the journey's `global-setup.ts`. The run is not part of `pnpm test:e2e`. Errors are collected as `pageerror`, browser
`console` messages of type `error` (the `qa-8m2.ts:74-92` pattern), and server lines from `console.error`
(`account-log.ts:135`).

**Database. Nothing runs without the owner's yes (Q1).** Requirements:
- The branch allowlist names it (`test-database-url.ts:20-40`).
- It is at ledger 62 and has the `app_provisioning` role.
- Organization 2 (Lemnaria) has a published price book there, or the reused setup refuses to start (`global-setup.ts`).
- Nobody else writes to organizations 1 and 2 during the run, since the teardown compares them before and after. That
  rules out `lemn-conf-v2-staging`, which CI's e2e jobs write to (ADR 0208 d3).
- `TEST_DATABASE_URL`, `E2E_SERVER_DATABASE_URL`, `PROVISIONING_DATABASE_URL` and `MIGRATION_DATABASE_URL` all name that
  one database (`command-target.ts`) and are supplied in the shell, never from a file.

**Provable without a database:** the domain rules (S1, S1b, S2, S2b), the panel and segment screens in DOM tests with
fake answers (S3a, S3b), the census, and each staff page's server read under fakes seeded as provisioning seeds them (S4).
**Not provable without one:** real statuses through the stack, a real preset save on the provisioned host, the no-error
logs, the captures and the panel's live lifecycle (S5).

## 6. Slices (sequential: S1b, then S2b, then S3a and S3b; S2b and S3b share `lib/server/staff/getting-started.ts`'s signature)

| Slice | Items (≤5) | Production files | Reading |
| --- | --- | --- | --- |
| **S1 Consumer segments** — built `a24b01dc` | (1) `staffKitchenSegmentsOf(visibility)`; (2) the gate's signed-in read carries `organizationKind`; (3) the page passes the offered segments; (4) the filters draw only those | `organization-admin/staff-kitchen-visibility.ts` (+ domain `index.ts`), `lib/server/staff/staff-page.ts`, `app/[locale]/staff/kitchens/page.tsx`, `staff/staff-kitchens-list.tsx`, `staff/staff-kitchen-filters.tsx` | This plan §1, §2, D6; M20 §5.1, §9 Q5; ADR 0173 note 2026-12-29; `staff-kitchen-query.ts:10-23`; `staff-page.ts`; `use-staff-kitchens.ts:26-60, 162-175`; `consumer-organization-sent-only.test.ts`; `qa-m20-w1b-sent-only-routes.adversarial.test.ts:466-700` |
| **S1b Option B** (owner, 2026-12-31) | (1) `sent-only` offers `[sent]`; (2) a single offered segment draws no fieldset; the status filter is enabled under `sent`, as today; (3) the option A tests are rewritten to B; (4) the `d/[id]` census row's state becomes `price-row` with a figure | `organization-admin/staff-kitchen-visibility.ts:28-35`, `staff/staff-kitchen-filters.tsx` (+ its stylesheet only if the empty fieldset leaves a gap); tests: `configurator-domain/tests/organization-admin/{staff-kitchen-visibility,index,qa-m20-w3-getting-started.adversarial}.test.ts`, `configurator-domain/tests/staff/staff-kitchen-query.test.ts`, `web/tests/app/{staff-kitchens-offered-segments,qa-m20-w3-segments.adversarial}.dom.test.ts`, `web/tests/app/page-census-table.ts:302-308` | This plan D6, §3 last drawing line, §7 S1b; `staff-kitchen-filters.tsx:36-70, 120-160`; the S1 diff `a24b01dc` |
| **S2 Panel rule and facts** (no UI) — built `a24b01dc` | (1) pure `organization-admin/getting-started.ts`: eligibility, then the open steps; (2) the server read: eligibility first, then flags, active sequence and canonical link; (3) an active-sequence reader beside `readPendingPriceCount` | `organization-admin/getting-started.ts` (new, + `index.ts`), `lib/server/staff/getting-started.ts` (new), `price-dashboard/publish-source.ts` | This plan §2, D1 to D5; M20 §5.1, §5.3; ADR 0173 P-L3-3 and the changed-count exception (`api/staff/kitchens/changed-count/route.ts:17-21`); `staff-page.ts:91-104`; `publish-source.ts:150-175`; `organization-settings.ts:20-30`; `organization-mail-identity.ts:158-181, 247-266`; `public-origin.ts:87-112`; `provisioning-seed-statements.ts`; `provisioning-sign-up-statements.ts:117-133` |
| **S2b Preset step rule and read** (no UI; owner, 2026-12-31) | (1) domain: `"preset"` joins `GettingStartedStep` between `prices` and `share`; `GettingStartedFacts` gains `hasPublishedPreset: boolean`; eligibility adds `preset.create` and `preset.manage`; (2) server: `readGettingStartedFacts({ viewer, organization })` takes the gate's organization and stops calling `requestOrganizationId`; the settings, link, sequence and preset reads all use it; (3) the preset fact from `getStaffPresetStore(organization).listLive()`: `listed` gives `presets.some(status === "published")`, while `too-many` or a throw gives no facts; (4) `readActivePriceSequence(organization)` reads through `getPriceStores(organization)` (`price-stores.ts:161`). If that would change the publish page's own path, keep it request-scoped and report it | `organization-admin/getting-started.ts`, `lib/server/staff/getting-started.ts`, `price-dashboard/publish-source.ts` | This plan §2 (2026-12-31 rows), D4, D5, D8; ADR 0186 d13; ADR 0197 d6; ADR 0112 Amendment A (the authoring policy); `staff-preset-store.ts:120-145, 300-310`; `lib/server/staff/staff-preset-store-instance.ts`; `app/api/staff/presets/route.ts`; `lib/server/preset/preset-authoring-policy.ts`; `lib/server/staff/getting-started.ts`; `signed-in-page.ts:38-60` |
| **S3a Panel and copy** (gated on Q5) | (1) the panel component and its stylesheet, unmounted, three steps in D1's order; (2) thirteen keys in `ro`/`ru` inside `resolveStaffKitchensCopy` | `staff/getting-started-panel.tsx` (new), `staff/getting-started-panel.module.css` (new), `messages/ro.json`, `messages/ru.json`, `i18n/content.ts` | This plan §3 (drawings), §4, D3, D7, D9; `staff-kitchens-states.tsx`; `content.ts:1590-1640`; `staff-paths.ts`; ADR 0095 d2; `best-practices/browser-and-visual-qa.md` |
| **S3b Panel mounted** | (1) `readStaffPage`'s signed-in read also returns the gate's `organization` and the capabilities the session holds (`capabilitiesHeldBy(session)`), never derived from the role or the navigation; (2) the hook latches the unfiltered `sent` total; (3) the page reads the S2/S2b facts with that viewer and organization and passes them on; (4) the screen draws the panel between the filters and the results | `lib/server/staff/staff-page.ts`, `staff/use-staff-kitchens.ts`, `staff/staff-kitchens-list.tsx`, `app/[locale]/staff/kitchens/page.tsx` | This plan D3 to D5, D7; `staff-page.ts:54-104`; `require-capability.ts` (`capabilitiesHeldBy`); `use-staff-kitchens.ts`; `staff-kitchens-list.tsx`; the S2b and S3a diffs |
| **S4 Page census on fakes** — built `6a625f5e` | (1) the census table and its directory-scan test; (2) a fresh-organization fake world built from `provisioningStatements`' seeds; (3) each staff row's server read lands in its recorded state | tests only; any fix counts against S5's budget | This plan §5; `organization-census-routes.test.ts:75-120`; `tests/support/staff-world.ts`; `fake-provisioning-rows.ts`; `provisioning-batch.ts`; `qa-m20-w1-kind-gate-real-404.adversarial.test.ts` |
| **S5 Live pass** (gated on Q1) | (1) config and spec beside the journey; (2) §5's matrix and order, with captures outside the repository; (3) up to **five fixes**, each classified as an implementation defect, a contract gap or test fidelity; the rest go to the backlog or a W3b | the new config and spec; fixes ≤5 production files | This plan §5, §7 S5; `playwright.signup-journey.config.ts`; `tests/e2e-signup-journey/{global-setup.ts,support/sign-up-steps.ts,support/staff-steps.ts,support/visitor-steps.ts,support/command-target.ts}`; `tests/e2e-signup/support/{run-environment.ts,owner-database.ts}`; `tests/e2e/support/{qa-8m2.ts:70-95,preset-owner-loop.ts}`; `account-log.ts:130-160`; ADR 0006, 0208; `best-practices/environments-and-resources.md` |

A mini-review follows S3a and S3b together. S1b and S2b each get QA. S1b is mechanical, and its tier is named in the
dispatch.

**QA reading:** this plan §1, §5, §7; M20 §2, §7 W3, §8; ADR 0197 d2, d6; ADR 0173 note 2026-12-29; ADR 0186 d13 (S2b);
`best-practices/engineering-conventions.md`; the slice's files; `fast-check` for the properties marked (P).
**Combined reviewer reading:** this whole plan; M20 §2, §5.1, §5.3; ADR 0173 note 2026-12-29 and P-L3-3; ADR 0186 d13; the
approved drawing, the S4 table and the S5 captures; `best-practices/browser-and-visual-qa.md`; the diff.

## 7. Acceptance criteria

**S1** (built; superseded where S1b differs)
- W1's tests pass unedited, and the consumer's `?segment=drafts` still answers `200`, total 0. The diff does not touch
  `STAFF_KITCHEN_SEGMENTS` or `staff-audit-action.ts`.
- The kind comes from the gate's one resolution. The page asks the directory no more often than before.

**S1b**
- (P) For each visibility, `staffKitchenSegmentsOf` is an order-preserving subsequence of `STAFF_KITCHEN_SEGMENTS` that
  contains `DEFAULT_STAFF_KITCHEN_SEGMENT`. `sent-or-owned` gives `[sent, drafts, all]`; `sent-only` gives exactly
  `[sent]`.
- On the consumer's kitchens page, for the administrator and the operator:
  - no segment `fieldset`, no radio, and no `Afișează`, `Ciorne`, `Toate` (as a segment) or Russian equivalents;
  - the status `select` is enabled with no "only for sent" hint;
  - choosing a status sends `segment=sent&status=…`.
- A manufacturer's page is unchanged for both roles: three radios in today's order, and its DOM tests are unedited.
- `?segment=all` and `?segment=drafts` for the consumer still answer `200` (W1's tests unedited). The audit reader still
  accepts both values.
- The `d/[id]` census row names `price-row` (`configure-screen.tsx:371`) and requires a figure inside it.

**S2** (built)
- (P) Over sequence ∈ [1, 10⁶] and total ∈ [0, 10⁶]: `prices` is open exactly when sequence < 2, and `share` exactly
  when the unfiltered sent total is 0.
- Unreadable settings, an unreadable price state, `usesDeploymentOrigin`, or no canonical host each mean "not drawn".
  The read writes nothing and calls no limiter. The link is the canonical one even when `Host` names another host.

**S2b**
- (P) Eligible ⇔ `manufacturer` ∧ {`price.edit`, `preset.create`, `preset.manage`} ⊆ held ∧ every `uses_deployment_*`
  flag is `false`. This holds over every capability set, both kinds and all eight flag combinations. When not eligible,
  the settings, price, preset and directory spies record zero calls.
- (P) `preset` is open exactly when no live preset is `published`, over libraries of 0 to 250 presets with any mix of
  `published` and `hidden`. All-hidden keeps it open; one published closes it. Steps come in the order `prices`,
  `preset`, `share`.
- `too-many`, or a preset store that throws, gives no facts (no panel), and is logged by event alone as S2's throw is.
  `listLive` is the only preset call: no bucket, no audit row, no write, no new statement in `persistence`.
- Every read uses the organization passed in. A test with a request organization unlike the passed one shows each store
  asked for the passed one, and `requestOrganizationId` is not called from `getting-started.ts`.

**S3a / S3b**
- On fakes of a freshly provisioned manufacturer (sequence 1, no presets, no sent kitchen), the administrator sees three
  steps in D1's order, in `ro` and `ru`. These see no panel: the operator, the consumer's administrator, a
  Lemnaria-flagged organization, and a session whose role is administrator but whose held capabilities lack
  `preset.create` (an unconfirmed address).
- A filtered answer with total 0 does not bring up the share step while the unfiltered total is ≥ 1; the reverse does not
  hide it. A failed first answer means no panel; a successful Retry draws it.
- Links:
  - prices: `staffPathOf(locale, "cabinets")`;
  - preset: the relative `/{locale}/configurator/room`;
  - share: the canonical absolute link.
  No `href` ends in `/settings` or `/team`.
- Rendering and using the panel sends no request beyond the list's own and touches no storage. A refused clipboard
  shows `shareCopyFailed` and leaves the link selectable.
- The filter bar does not move between the loading state and the first answer. At 390 px nothing scrolls sideways, a
  60-character host wraps, and each control is at least `--touch-target` tall.

**S4** (built)
- A planted unlisted `page.tsx` fails the scan, and so does a row with no file. Every visited row names a state with its
  source line.

**S5**
- Every visited row × locale × viewport gives the expected status and named state, with zero `pageerror`, zero browser
  `console` errors and zero server `console.error` lines. One planted `console.error` is caught.
- The lifecycle in §5's order holds:
  - the preset saved through the real route closes the preset step, and the visitor's Step 1 offers it;
  - the link, opened as shown, lands on Step 1 on the organization's host;
  - a sent kitchen closes the share step;
  - a publish removes the panel.
  Audit rows over the run are only those the list, the kitchen reads, the save and the publish already write.
- Teardown leaves 0 rows from the run, presets included. The default `pnpm test:e2e` (Lemnaria) passes with no spec
  edited.

## 8. Risks

| Risk | Mitigation |
| --- | --- |
| W4's owner-run "clear Lemnaria's flags" makes the panel eligible for Lemnaria | Noted for W4: the switch first checks Lemnaria's sequence, presets and sent kitchens |
| New staff never reach the kitchens page, because sign-in lands staff on the configurator (`on-signed-in.ts:57-61`) | Q4. W3 does not change where staff land |
| A real preset save has never run on a provisioned host (default e2e fakes it) | S5 step 5 runs it for real; a failure is a W3 finding |
| The preset step hides on a preset no room matches (D8 residual) | Accepted; the text says "published", not "offered" |
| No database is approved (resolved 2026-12-30: the owner approved `lemn_conf_m23_test`; S5 run 2 passed there) | Residual: the default e2e needs `TEST_DATABASE_URL`, unset in this worktree, so it did not run in `ci:local` |
| The pass finds more than five defects | Classify them, fix five, and send the rest to the backlog or a W3b |

## 9. Owner questions

- **Q1 (blocks S5). Answered 2026-12-30: yes, `lemn_conf_m23_test`; S5 ran there (run 1 failed on test fidelity, run 2
  passed; see the state banner).** Original question, recommended: `lemn_conf_m23_test`, the M23 precedent (STATUS, M23 row: allowlisted for one run on
  the owner's word). It needs:
  - `0061` and `0062` applied (it was at 60 on 2026-12-25);
  - `app_provisioning` confirmed;
  - Lemnaria's published book confirmed there;
  - a one-line allowlist entry for this run only;
  - the four connections supplied in the shell.
  Yes or no?
- **Q2. Answered 2026-12-31: option B** (D6, S1b).
- **Q3.** Is it acceptable that an organization keeping the sample prices keeps seeing the prices step? The alternative
  needs stored state, which §5.3 rules out.
- **Q4.** Should staff land on the kitchens page after sign-in? This is not W3's change.
- **Q5 (blocks S3a).** Approve the drawings (§3) and the `ro`/`ru` copy (§4), now with three steps and the Russian in
  ты.
- **Q6 (new, does not block).** Should the preset step's fact stay "a published preset exists" (D8), or should it wait
  until a preset matches a common room? The second needs the browser's adaptation and cannot be a server fact.
