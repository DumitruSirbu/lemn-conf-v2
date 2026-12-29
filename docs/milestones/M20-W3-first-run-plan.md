# M20 W3 — First run: dispatch plan

> **STATUS: IN PROGRESS, 2026-12-30.** Built and committed: S1 and S2 `a24b01dc`, S4 page census `6a625f5e`, review fixes
> `dab50618` (R1.1 to R1.3, R1.6, R1.7; hooks ran on every commit). QA on S1 and S2: web 2033 files, 52823 passed, 3 skipped;
> domain 587 files, 16848 passed, 1 skipped. After the fixes: affected tests (196 files / 6982 passed; 5 files / 138 passed
> after the last edit), web typecheck, eslint on changed files, `format:check` pass; full suites, `ci:local`, e2e not run.
> R1.8: W1's `qa-m20-w1-kind-gate` edited additively. **Not built:** S3a, S3b (wait on the owner's approval of the drawing
> and ro/ru copy, Q5; Q2 open, option A built, B recommended); S5 (waits on the owner's yes to a database, Q1). W4 not
> started. Original header follows. Branch `claude/m20-w3-w4`, cut from `origin/main` `7a67280d` (W0 and W1 merged in
> PR #44). Parent: [M20](M20-organization-admin.md) §5.3, §6 row W3, §7 W3. **Tier: Light + visual, one combined
> reviewer** (M20 §6). Nothing here was run; no database was read.

**Evidence.** **[src]** read at `7a67280d` with file:line. **[doc]** a dated record. **[inf]** the architect's
reasoning.

## 1. Goal and scope

A brand-new manufacturer's administrator gets a stateless "getting started" panel. Every staff and customer page of a
freshly provisioned organization is shown to render a deliberate state. The consumer organization's kitchen list loses
its "drafts" choice, which can never hold a row.

**In:** the panel (two steps, D1), the consumer's segment choice, a census of every page with its expected state, and a
live pass on a freshly provisioned organization with up to five fixes.
**Out:** the phone step (W4, D1), the settings and team pages (W4, W6), where staff land after sign-in (Q4), and any
change to `api/staff/kitchens` (D6).

**Must not happen**
- The panel stores anything: no write route called, no cookie, no `localStorage` or `sessionStorage`, and no audit row
  beyond the `kitchens-listed` row the list already writes for each answer.
- The panel shows for an operator, the consumer organization or Lemnaria. For any of them, its facts are not read.
- The panel links to a page that answers `404`: no link to `staff/settings` or `staff/team` in W3.
- A step is drawn as done. A step either shows or is absent; there are no ticks, counters or "done" text.
- A manufacturer's segments change, or `STAFF_KITCHEN_SEGMENTS` (`staff-kitchen-query.ts:14-18`) or the audit reader's
  acceptance of `drafts` (`staff-audit-action.ts:240`).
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
| Administrators hold `price.edit`; operators do not | `capabilities.ts` (`OPERATOR_CAPABILITIES`) |
| `confirm-email` is `notFound()` in the shipped build; `revert-email` is not gated | `account/confirm-email/page.tsx:21, 39`; `email-change-enabled.ts:6`; `account/revert-email/page.tsx:31` |
| The only staff named states are `staff-kitchens-empty`, `staff-audit-empty`, `staff-presets-empty`, `publish-empty`, plus page ids `staff-{kitchens,audit,presets,translations}-page` | `rg data-testid` over `staff/`, `price-dashboard/` |
| No mockup was found that draws a getting-started panel | `docs/design/mockups/` top level, searched for "primii pași", "getting started" and "onboarding": no hit. Subfolders not opened |
| The harness checks the allowlist and nothing else: it pins no database name | `tests/e2e-signup/support/run-environment.ts:65-92`; `tests/e2e-signup-journey/support/command-target.ts` |
| Main's allowlist names `lemn-conf-v2-staging` and CI's eight databases, but neither `lemn_conf_m23_test` nor `lemn_conf_m21_test` | `packages/persistence/src/test-database-url.ts:20-40` |

## 3. Decisions (2026-12-30, architect; each open to the owner)

| # | Decision | Alternatives rejected |
| --- | --- | --- |
| **D1** | **W3 ships two steps: review and publish prices, and share the link. W4 adds the third, "set the shop phone", together with its page and column.** It hides once W4's effective phone is set (the flag, or a non-null `shop_phone_e164`). There is no address step, because the address is set at birth. M20 §5.3 and §6 row W4 now say this. | A W3 step with no link until W4: it either links to a `404` or offers an action nobody can take. A text-only step that never hides: a fake "not done". |
| **D2** | **The prices step hides once the active version's sequence number is at least 2**, meaning the organization has published once itself. The text says "review **and publish**", so it matches the fact. An organization that keeps the sample prices keeps seeing the step (Q3). | "Has a published book" or "0 pending": both are true at birth. A dismiss button: it needs storage. |
| **D3** | **The share step hides once the unfiltered `sent` answer of the kitchens list totals at least 1.** The fact is taken only from an answer to segment `sent` with no status, no search and not changed-only. Nothing new is read: that request is already made and already audited (ADR 0173 P-L3-3). The link is `https://<canonical host>/<default locale>`, by the canonical-origin rule, never from `Host`. The step's own text says it stays until the first kitchen arrives. | A server count through `listPage`: it reads kitchens with no audit row. A new `countSent` SQL: it needs a database, which a Light wave cannot have. "Link copied": it cannot be observed. |
| **D4** | **Eligible: kind `manufacturer`, `price.edit` held, and no `uses_deployment_*` flag `true`.** Eligibility is judged first, and only an eligible person's facts are read. **Drawn: eligible, every fact read, a canonical link made, and at least one step open.** Lemnaria is excluded by its flags, whatever its sequence or kitchens. | Showing it to Lemnaria when its facts are false: its test databases can be at sequence 1 with no sent kitchen, which breaks M-1. |
| **D5** | **Unreadable means absent.** Unreadable settings, an unreadable price state, no canonical origin, or a failed first list answer: no panel. A later successful Retry may draw it. The page is never refused because of the panel. | Drawing only the steps whose facts were read: an unread step would look done. |
| **D6** | **Drafts are removed for `sent-only` in the screen only.** A new domain function maps `StaffKitchenVisibility` to the offered segments, which reach the screen from the gate's own `organizationKind`. `?segment=drafts` on the API keeps W1's pinned `200`, total 0, and is the only direct value (the page has no URL filter). | `400` for a consumer `drafts`: that changes a Full-tier route in a Light wave and edits W1's tests. Narrowing `STAFF_KITCHEN_SEGMENTS`: that breaks manufacturers and stored audit rows. Inferring "consumer" from the navigation: a manufacturer's operator also lacks `publish`. |
| **D7** | **Placement: kitchens page only, between the filter bar and the results**, drawn in the same render as the list's first answer. It takes the place of the loading state, so the filters never move under a finger. | Above the filters: they would shift down when the answer lands. Reserving space: the height is 0, 1 or 2 steps and is unknown until the answer. Every page: it would repeat itself and need the list's fact everywhere. |

**Drawings.** An approved drawing gates S3a. "Atelier Nord" stands for the organization's own name.

```
390 x 844, a provisioned manufacturer's administrator  | 1440 x 900, the same
+--------------------------------------+               | +--------------------------------------------------------------+
| [=]  Atelier Nord                    |               | | Atelier Nord | nav: Bucătării clienți | Jurnal | Presete |... |
| Bucătării clienți              (h1)  |               | +--------------------------------------------------------------+
| Afișează: (Trimise)(Ciorne)(Toate)   |               | | Bucătării clienți                                      (h1)  |
| [search .............]               |               | | Afișează: (Trimise)(Ciorne)(Toate) [search.....] [status v]  |
| Status [Toate v]                     |               | | +----------------------------------------------------------+ |
| +----------------------------------+ |               | | | Primii pași                                        (h2)  | |
| | Primii pași                 (h2) | |               | | | Câțiva pași înainte de primii clienți. ...               | |
| | Câțiva pași înainte de ...       | |               | | | 1 Revizuiește și publică    | 2 Trimite linkul clienților| |
| | 1 Revizuiește și publică prețurile| |              | | |   prețurile                 |   Clienții își desenează...| |
| |   Prețurile de acum sunt ...     | |               | | |   Prețurile de acum ...     |   https://atelier-nord.    | |
| |   [ Deschide prețurile ]         | |               | | |   [ Deschide prețurile ]    |   example.md/ro            | |
| | 2 Trimite linkul clienților      | |               | | |                             |   [ Copiază linkul ]       | |
| |   Clienții își desenează ...     | |               | | +----------------------------------------------------------+ |
| |   https://atelier-nord.example.  | |  <- wraps     | | | Nicio bucătărie trimisă încă.                             | |
| |   md/ro                          | |               | +--------------------------------------------------------------+
| |   [ Copiază linkul ]             | |               |
| +----------------------------------+ |               |  One step open: the card holds one column at full width.
| Nicio bucătărie trimisă încă.        |               |
+--------------------------------------+               |

Q2, the consumer's segment row (both widths); it does not block S1:
  Option A (plan default):  Afișează: (Trimise)(Toate)    Under "Toate": Status [disabled] "Doar pentru trimise"
  Option B (recommended):   no segment control at all; the list is "Trimise" and the status filter is always enabled
```

**Q2 recommendation:** option B. Under `Toate` every row is a sent one, yet the status filter is disabled with the "only
for sent" hint, so that choice only re-sorts and hides a filter. Option A is the default because it is the smaller
change. Choosing B adds no file to S1 and removes `all` from the consumer's offered list. The API still accepts
`all` (D6).

## 4. New copy (owner approval list) and the i18n recount

There are ten keys under `staffKitchens.gettingStarted`, resolved inside `resolveStaffKitchensCopy`, so no area label is
needed (`ro.json:2412`) and `use-content.ts` is not changed. The Russian is drafted per ADR 0095 d2 and owed the owner's
reading.

| Key | ro | ru |
| --- | --- | --- |
| `title` | Primii pași | Первые шаги |
| `intro` | Câțiva pași înainte de primii clienți. Fiecare dispare când e gata. | Несколько шагов перед первыми клиентами. Каждый исчезает, когда выполнен. |
| `pricesTitle` | Revizuiește și publică prețurile | Проверьте и опубликуйте цены |
| `pricesBody` | Prețurile de acum sunt cele de exemplu. Pasul dispare după prima publicare. | Сейчас действуют цены-образцы. Шаг исчезнет после первой публикации. |
| `pricesLink` | Deschide prețurile | Открыть цены |
| `shareTitle` | Trimite linkul clienților | Отправьте ссылку клиентам |
| `shareBody` | Clienții își desenează bucătăria la această adresă. Pasul dispare când primești prima bucătărie. | Клиенты проектируют кухню по этому адресу. Шаг исчезнет, когда придёт первая кухня. |
| `shareCopy` | Copiază linkul | Скопировать ссылку |
| `shareCopied` | Linkul a fost copiat. | Ссылка скопирована. |
| `shareCopyFailed` | Nu s-a putut copia. Selectează linkul și copiază-l. | Не удалось скопировать. Выделите ссылку и скопируйте её. |

**Recount.** Expected: 314 (`content.test.ts:181`, `golden-output.test.ts:282`) and 705 (`golden-output.test.ts:366`),
**unchanged** [inf, §2]. The implementer runs both and quotes them. A figure that moves gets a dated comment and is
reported, not edited silently. `ro.d.json.ts` is regenerated by next-intl.

## 5. The pass: page list, harness and database

**Page list.** There is one row per `page.tsx` under `apps/web/src/app` (45 at `7a67280d`). A scan test fails on an
unlisted page and on a row whose file is gone. Each row gives: audience, precondition, expected status, and its named
state as a test id or heading **with the source file:line it was taken from**. S4 fails any visited row that has none.
The combined reviewer reviews the table before S5 is dispatched.

| Group | Rows | Expected |
| --- | --- | --- |
| Staff: the new administrator on its own host | `staff/audit` (visited first), `staff/kitchens`, `staff/presets`, `staff/translations`, the 14 `staff/catalog/**` pages | `200`. Audit: exactly `staff-audit-empty`. Kitchens: `staff-kitchens-empty` plus the panel. Presets: `staff-presets-empty`. Publish: `publish-empty`. Others: the state S4 records. `cabinets/[ruleId]`, `hardware/[tierId]`, `materials/[tierId]` and `accessories/[accessoryId]` take the template's first id. `publish/[versionId]` takes version 1's id from the history page |
| Staff, after a visitor sends a kitchen | `staff/kitchens/[id]`, `staff/kitchens/[id]/3d` | `200` with the kitchen |
| Customer: a visitor | `configurator/room`, `configurator/contact`, `d/[id]`, `d/[id]/review`, `d/[id]/contact`, `d/[id]/done`, `s/[token]` (only if the flow mints one, else marked untested with the reason), `privacy-notice` | `200`. Step 1 in its no-presets state (`preset-offers.ts`); review and contact priced from version 1; the privacy-notice placeholder (M23 Q8) |
| Customer: account pages, no session | `account/login`, `register`, `forgot-password`, `reset-password`, `verify-email`, `revert-email` | `200`; a token page with no token shows its invalid-link state |
| Customer: a signed-in client of the new organization | `account/kitchens`, `profile`, `password`, `export` | `200` with the client's state |
| `404` by design | `account/confirm-email` (email change off, §2), `[...unmatched]`, `account/[[...unmatched]]` | `404` asserted |
| Excluded, with reason | `(platform)/signup*` (the platform host, covered by M23); `internal/*` (harness pages) | not visited |

Matrix: every visited row × `ro`, `ru` (the organization signs up offering both) × 390×844 and 1440×900.

**S5 order:** audit (empty) → kitchens (empty, panel with both steps) → catalog → the customer pages at version 1 →
open the link exactly as the panel shows it, as a visitor, which must land on Step 1 on that host → send a kitchen →
staff kitchen pages, and the share step is gone → one publish, and the panel is gone. An unknown kitchen id (its named
not-found state) is checked **outside** the zero-console-error matrix, because the browser logs the failed `404` fetch.

**Harness.** Only M23 W6's journey makes a real provisioned organization: `playwright.signup-journey.config.ts`, which
runs sign-up, the mail double, confirmation, and a teardown that counts and removes what the run made. S5 adds its own
config and spec beside it, and reuses `sign-up-steps.ts`, `staff-steps.ts`, `visitor-steps.ts` and the journey's
`global-setup.ts`. The run is not part of `pnpm test:e2e`. Errors are collected as `pageerror`, browser `console`
messages of type `error` (the `qa-8m2.ts:74-92` pattern), and server lines from `console.error` (`account-log.ts:135`).

**Database. Nothing runs without the owner's yes (Q1).** Requirements:
- The branch allowlist names it (`test-database-url.ts:20-40`).
- It is at ledger 62 and has the `app_provisioning` role.
- Organization 2 (Lemnaria) has a published price book, or the reused setup refuses to start (`global-setup.ts`).
- Organizations 1 and 2 are not written by anyone else during the run, because the teardown compares them before and
  after. That rules out `lemn-conf-v2-staging`, which CI's e2e jobs write to (ADR 0208 d3).
- `TEST_DATABASE_URL`, `E2E_SERVER_DATABASE_URL`, `PROVISIONING_DATABASE_URL` and `MIGRATION_DATABASE_URL` all name
  that one database (`command-target.ts`) and are supplied in the shell, never from a file.

**Provable without a database:** the domain rules (S1, S2), the panel and segment screens in DOM tests with fake
answers (S3a, S3b), the census, and each staff page's server read under fakes seeded as provisioning seeds them (S4).
**Not provable without one:** real statuses through the stack, the no-error logs, the captures and the panel's live
lifecycle (S5).

## 6. Slices (sequential; S1 and S3b share `kitchens/page.tsx` and `staff-kitchens-list.tsx`)

| Slice | Items (≤5) | Production files | Reading |
| --- | --- | --- | --- |
| **S1 Consumer segments** | (1) `staffKitchenSegmentsOf(visibility)`; (2) the gate's signed-in read carries `organizationKind`; (3) the page passes the offered segments; (4) the filters draw only those | `organization-admin/staff-kitchen-visibility.ts` (+ domain `index.ts`), `lib/server/staff/staff-page.ts`, `app/[locale]/staff/kitchens/page.tsx`, `staff/staff-kitchens-list.tsx`, `staff/staff-kitchen-filters.tsx` | This plan §1, §2, D6, Q2; M20 §5.1, §9 Q5; ADR 0173 note 2026-12-29; `staff-kitchen-query.ts:10-23`; `staff-page.ts`; `use-staff-kitchens.ts:26-60, 162-175`; `consumer-organization-sent-only.test.ts`; `qa-m20-w1b-sent-only-routes.adversarial.test.ts:466-700` |
| **S2 Panel rule and facts** (no UI) | (1) pure `organization-admin/getting-started.ts` with eligibility, then the open steps; (2) the server read: eligibility first, then flags, active sequence and canonical link; (3) an active-sequence reader beside `readPendingPriceCount` | `organization-admin/getting-started.ts` (new, + `index.ts`), `lib/server/staff/getting-started.ts` (new), `price-dashboard/publish-source.ts` | This plan §2, D1 to D5; M20 §5.1, §5.3; ADR 0173 P-L3-3 and the changed-count exception (`api/staff/kitchens/changed-count/route.ts:17-21`); `staff-page.ts:91-104`; `publish-source.ts:150-175`; `organization-settings.ts:20-30`; `organization-mail-identity.ts:158-181, 247-266`; `public-origin.ts:87-112`; `provisioning-seed-statements.ts`; `provisioning-sign-up-statements.ts:117-133` |
| **S3a Panel and copy** (gated on Q5) | (1) the panel component and its stylesheet, unmounted; (2) ten keys in `ro`/`ru` inside `resolveStaffKitchensCopy` | `staff/getting-started-panel.tsx` (new), `staff/getting-started-panel.module.css` (new), `messages/ro.json`, `messages/ru.json`, `i18n/content.ts` | This plan §3 (drawings), §4, D3, D7; `staff-kitchens-states.tsx`; `content.ts:1590-1640`; `staff-paths.ts`; ADR 0095 d2; `best-practices/browser-and-visual-qa.md` |
| **S3b Panel mounted** | (1) the hook latches the unfiltered `sent` total; (2) the page reads the S2 facts and passes them; (3) the screen draws the panel between the filters and the results | `staff/use-staff-kitchens.ts`, `staff/staff-kitchens-list.tsx`, `app/[locale]/staff/kitchens/page.tsx` | This plan D3 to D5, D7; `use-staff-kitchens.ts`; `staff-kitchens-list.tsx`; the S2 and S3a diffs |
| **S4 Page census on fakes** | (1) the census table and its directory-scan test; (2) a fresh-organization fake world built from `provisioningStatements`' seeds (template book v1, empty draft, no kitchens or presets, settings from a sign-up); (3) each staff row's server read lands in its recorded state | tests only; any fix counts against S5's budget | This plan §5; `organization-census-routes.test.ts:75-120` (scan pattern); `tests/support/staff-world.ts`; `fake-provisioning-rows.ts`; `provisioning-batch.ts`; `qa-m20-w1-kind-gate-real-404.adversarial.test.ts` |
| **S5 Live pass** (gated on Q1) | (1) config and spec beside the journey; (2) §5's matrix and order, with captures outside the repository; (3) up to **five fixes**, each classified as an implementation defect, a contract gap or test fidelity; the rest go to the backlog or a W3b | the new config and spec; fixes ≤5 production files | This plan §5, §7 S5; `playwright.signup-journey.config.ts`; `tests/e2e-signup-journey/{global-setup.ts,support/sign-up-steps.ts,support/staff-steps.ts,support/visitor-steps.ts,support/command-target.ts}`; `tests/e2e-signup/support/run-environment.ts`; `tests/e2e/support/qa-8m2.ts:70-95`; `account-log.ts:130-160`; ADR 0006, 0208; `best-practices/environments-and-resources.md` |

A mini-review follows S3a and S3b together, before S4.

**QA reading:** this plan §1, §5, §7; M20 §2, §7 W3, §8; ADR 0197 d2, d6; ADR 0173 note 2026-12-29;
`best-practices/engineering-conventions.md`; the slice's files; `fast-check` for the properties marked (P).
**Combined reviewer reading:** this whole plan; M20 §2, §5.1, §5.3; ADR 0173 note 2026-12-29 and P-L3-3; the approved
drawing, the S4 table and the S5 captures; `best-practices/browser-and-visual-qa.md`; the diff.

## 7. Acceptance criteria

**S1**
- (P) For each visibility, `staffKitchenSegmentsOf` is an order-preserving subsequence of `STAFF_KITCHEN_SEGMENTS`. It
  contains `DEFAULT_STAFF_KITCHEN_SEGMENT`, and it contains `drafts` exactly when `includesUnsentKitchens` holds.
  `sent-or-owned` gives all three. `sent-only` gives `[sent, all]` under option A, or `[sent]` under option B.
- On the consumer's kitchens page, the administrator and the operator see exactly the offered radios and no `Ciorne` or
  `Черновики` text. Under B no segment fieldset is drawn. A manufacturer's page draws three radios in today's order, for
  both roles.
- W1's tests pass unedited, and the consumer's `?segment=drafts` still answers `200`, total 0. The diff does not touch
  `STAFF_KITCHEN_SEGMENTS` or `staff-audit-action.ts`.
- The kind comes from the gate's one resolution. The page asks the directory no more often than before (a counting
  directory, as in `organization-census-routes.test.ts`).

**S2**
- (P) Eligible ⇔ `manufacturer` ∧ `price.edit` held ∧ every `uses_deployment_*` flag is `false`, over every capability
  set, both kinds and all eight flag combinations. When not eligible, no price state, settings beyond the gate's, or
  directory entry is read (a spy store shows zero calls).
- (P) Open steps: `prices` exactly when sequence < 2, `share` exactly when the unfiltered sent total is 0, over sequence
  ∈ [1, 10⁶] and total ∈ [0, 10⁶]. Drawn ⇔ eligible ∧ every fact read ∧ a link made ∧ at least one step open.
- Unreadable settings, an unreadable price state, `usesDeploymentOrigin`, or no canonical host each give "not drawn".
  The read writes nothing and calls no limiter.
- The link is `https://<canonical host>/<default locale>` even when the request's `Host` names another host.

**S3a / S3b**
- On fakes of a freshly provisioned manufacturer (sequence 1, no sent kitchen), the administrator sees both steps in
  `ro` and `ru`. The operator, the consumer's administrator and a Lemnaria-flagged organization see no panel.
- A filtered answer with total 0 (search, status, changed-only, `all`, `drafts`) while the unfiltered total is ≥ 1 does
  not bring up the share step; the reverse does not hide it. A failed first answer means no panel; a successful Retry
  draws it.
- The price link is `staffPathOf(locale, "cabinets")`. No `href` in the panel ends in `/settings` or `/team`.
- Rendering and using the panel sends no request beyond the list's own and touches no storage. A refused clipboard
  shows `shareCopyFailed` and leaves the link selectable.
- The filter bar's position does not change between the loading state and the first answer. At 390 px nothing scrolls
  sideways, a 60-character host wraps inside the card, and each control is at least `--touch-target` tall.
  Lemnaria's kitchens-page DOM tests pass unedited.

**S4**
- A planted unlisted `page.tsx` fails the scan; a row with no file fails it too. Every visited row names a state with
  its source line. Every staff row renders that state on the fresh-organization fakes, or is marked live-only with the
  reason.

**S5**
- Every visited row × locale × viewport gives the expected status and named state, with zero `pageerror`, zero browser
  `console` errors and zero server `console.error` lines. One planted `console.error` is caught, which shows the
  collector works.
- The panel's lifecycle runs in §5's order: both steps; after a kitchen is sent, no share step on reload; after one
  publish, no panel. The link as shown lands on Step 1 on the organization's host. Audit rows over the run are only
  those that the list, the kitchen reads and the publish already write.
- Teardown leaves 0 rows from the run. The default `pnpm test:e2e` (Lemnaria) passes with no spec edited.

## 8. Risks

| Risk | Mitigation |
| --- | --- |
| W4's owner-run "clear Lemnaria's flags" makes the panel eligible for Lemnaria | Noted for W4: the switch first checks Lemnaria's sequence and sent kitchens |
| New staff never reach the kitchens page, because sign-in lands staff on the configurator (`on-signed-in.ts:57-61`) | Q4. W3 does not change where staff land |
| No database is approved | S1 to S4 close without one. S5 is recorded as not run, never as passed |
| The pass finds more than five defects | Classify them, fix five, and send the rest to the backlog or a W3b |

## 9. Owner questions

- **Q1 (blocks S5).** Recommended: `lemn_conf_m23_test`, the M23 precedent (STATUS, M23 row: allowlisted for one run on
  the owner's word). It needs `0061` and `0062` applied (it was at 60 on 2026-12-25), `app_provisioning` confirmed, and
  Lemnaria's published book confirmed there. It also needs a one-line allowlist entry for this run only, and the four
  connections supplied in the shell. Yes or no?
- **Q2 (does not block S1).** Option A or B for the consumer's segment row (§3 drawing). B is recommended.
- **Q3.** Is it acceptable that an organization keeping the sample prices keeps seeing the prices step? The alternative
  needs stored state, which §5.3 rules out.
- **Q4.** Should staff land on the kitchens page after sign-in? Not W3's change.
- **Q5 (blocks S3a).** Approve the drawings (§3) and the `ro`/`ru` copy (§4).
