# M21 W6 — English as the third platform locale: dispatch plan

> **Dated 2026-12-28: A FOLLOW-UP, NOT STARTED, AND NOT PART OF M21.** Decided under the owner's 12-hour delegation (relayed by the
> coordinating session on 2026-12-27, valid to 2026-12-28 10:56 EET): M21 merges with the PDF and without English, and W6 becomes its
> own follow-up after M23, which is now on `main` (`f6c8bd60`). The M21 plan's close criteria no longer include W6-1 and W6-2.
> **The English pull request must prove,** with organization settings readable, unreadable and with no host source: an English
> browser on Lemnaria's `/` gets Romanian, its language menu is unchanged, and `/en` is not offered. That needs a fixed Romanian and
> Russian offer when settings cannot be read, which is a **Proposed** dated note on ADR 0202 (itself unruled). **Switching
> organization 1 to English is a production data change, and the owner's.** Drafts of the English file are outside the repository, in
> the shared notes folder. The text below is as written on 2026-12-27; it counts W7's four `review.document.*` keys as uncommitted,
> and W7 has since added more (W7 plan §13.4), so every count in it is stale.

> **STATUS: PLANNED, 2026-12-27. Nothing built.** Written at `3ca37f48` on `claude/m21-free-limits-aef6a8` while W7 S6
> (the PDF button) had `apps/web` files uncommitted, among them `messages/ro.json`, `ru.json`, `ro.d.json.ts`,
> `i18n/content.ts` and three `tests/translations/*` files. So this plan cites **symbols**, and line numbers only as
> read with `git show 3ca37f48:<path>`. W7 S6 adds four `review.document.*` keys (`download`, `preparing`, `open`,
> `failed`) that are **not yet committed**; every count below excludes them.
> Parent: [the M21 plan](done/M21-consumer-organization-free-limits-and-premium-cabinet-types.md) §1, §5 (W6 row), §6.6,
> §7 (W6 row), §8 W6-1, W6-2. Models: [`M21-W5-editor-plan.md`](done/M21-W5-editor-plan.md),
> [`M21-consumer-pdf-plan.md`](done/M21-consumer-pdf-plan.md).
> **This plan corrects the parent in four places (§2, last table):**
>
> - W6 depends on M23 W2's languages per organization.
> - The translations panel stays two-language.
> - "The switcher lists three" holds only where an organization offers English.
> - `/en` serves only where English is offered.
>
> **Tier:** mixed per slice (§7). **No schema migration.** One data change in two steps on organization 1's settings
> row (§3.4); its default language is changed only after the code is live. **No new dependency.**

**Evidence tiers.**

- **[src]**: read in this tree at `3ca37f48` with `git show`, cited by symbol.
- **[src-M23]**: read on `claude/m23-organization-sign-up-1e51ff` at `7c73940c` (unmerged), cited by symbol.
- **[run]**: run by the architect on 2026-12-27, in the scratchpad or as a read-only `rtk proxy` command, with the
  output quoted. Node `v24.19.0`. None of it ran in this repository's gates.
- **[doc]**: a repository document, by section.
- **[inf]**: reasoning, each with what would falsify it.

Paths are under `apps/web/src/` unless they start with `packages/`, `tests/`, `scripts/` or `docs/`.

## 1. Goal, and what must not happen

- **(1)** `en` becomes a platform locale. A complete English catalogue covers every leaf `ro.json` has (OD-12:
  *"every string translated"* [doc, roadmap OD-12]).
- **(2)** An organization that **offers** English serves `/en/...` for every page `/ro/...` serves. Its language menu
  lists English, named in English (ADR 0107 d1).
- **(3)** Organization 1 (kind `consumer`) offers English. Who else does is decided per organization, by M23's settings
  (backlog 380), never by W6.

**Must not happen.**

- **Any change for Lemnaria, or for any organization whose offer is `{ro, ru}`.** That holds with a host source and
  without one, and while its settings are unreadable. In particular:
  - a visitor whose browser asks for English and opens `/` gets the same status and `Location` as at `3ca37f48`;
  - `/en/...` on Lemnaria never answers 404 and never loops;
  - Lemnaria's menu lists exactly *Română* and *Русский*;
  - Lemnaria's `Link` response header names no `hreflang="en"`.

  §3.1 shows why this is the plan's hardest constraint, not a formality.

  **The one accepted change on Lemnaria.** Today `/en/...` is not a locale. It is passed through to the catch-all
  (`tests/proxy.test.ts`, *"does not reinterpret the unsupported path"*: 200, no `Location` [src]). After S5 it gets
  M23's 307 to `/ro/...`, the rule for any platform language an organization does not offer (ADR 0202 d2).
- **A Romanian or Russian leaf changed.** W6 leaves `ro.json`, `ru.json`, `ro.d.json.ts` and
  `tests/i18n/golden-output-hashes.ts` byte-identical. ADR 0095 d4 says no agent edits Romanian to ease a translation,
  and the golden manifest renders Romanian only [src: its header].
- **An English page that renders a key path, an empty string or a Romanian fallback** (ADR 0095 d2, layer 4). An
  incomplete `en.json` fails a gate. It never merges partially.
- **An English leaf marked approved by an agent** (ADR 0095 d4, as narrowed by ADR 0188).
- **A legal sentence shown as final in English before the owner or a lawyer has read it** (§3.6).
- **The translations panel pairing English silently.** `otherLocaleOf` in `translations/text-status.ts` returns the
  *first* other locale and throws only when there is none [src]. With three locales it would pair `en` with `ro` and
  give no error (§3.5).
- **A second per-organization language list in code.** The list is M23's `organization_settings.locales` [src-M23].
- **Anything imported from `design-source/`.**

## 2. Decision sweep

Method: `rtk proxy grep -l -i english` over `docs/decisions/` [run], which returns 0095, 0107, 0188 and 0197. ADR 0202
was read whole. Backlog 155, 354 and 380, M23 §5.2 and the roadmap's OD-12 were also read.

| Record | What it says | How W6 settles it |
| --- | --- | --- |
| Owner, 2026-09-06 (backlog `open.md`, under the i18n entry) | *"we can keep romanian as the main and translate the rest"*: Romanian is the source; English is a translation of it [doc] | `en.json` is drafted **from** the Romanian, at a pinned commit. No key, no structure and no Romanian sentence changes |
| ADR 0095 d1 | ICU MessageFormat; next-intl; keys typed from `ro.json` (`ro.d.json.ts`) [doc] | `en.json` mirrors `ro.json`'s tree. No new key is added in any language (§1) |
| ADR 0095 d2, layer 4 | Non-source locales are gated on structure: completeness, ICU placeholder parity, **no silent fallback**. Translations are never pinned by literal [doc] | The gates of S3 (§6, W6-1 to W6-5). No English sentence is pinned in a test |
| ADR 0095 d4 (chain O1 → translate → O2) | The Russian was agent-led and owner-checked; no agent marks a translation approved [doc] | Same chain for English: agents draft, the owner (or a reader he names) reads (Q4) |
| ADR 0095 Amendment C | Money is `price.amountWithCurrency` and a fixed ASCII-space separator, never `Intl` [doc] | English keeps `{amount} MDL` and the space. Organization 1 shows no price in v1 anyway (ADR 0197, note of 2026-12-27) |
| ADR 0095 Amendment D | Each locale's plural categories are its own CLDR set, never the source's [doc] | English leaves carry exactly `one` and `other` [run: `Intl.PluralRules("en")`]. Parity with Romanian is pairwise (§3.3) |
| ADR 0107 d1 | Named in its own language; `Record<AppLocale, …>` tables fail closed; the menu is built for N locales; *"English is coming"* [doc] | Endonym `English`. Flag: Q5. Nothing in the menu code changes: it already reads `routing.locales` (`describeLocaleMenu` [src]), and `tests/i18n/locale-menu-scales.dom.test.ts` already proves three rows with a stubbed `en` [src] |
| ADR 0188 D11 | Adding a language is a code change; *"it then appears in the panel by itself"* [doc] | **Departed from in part, and stated (§3.5):** the panel stays `ro` + `ru` in W6. The customer loader accepts `en`. Supported by the M14 owner ruling O-3, *"two languages only"* (ADR 0188, note of 2026-11-29) |
| ADR 0188 R3 | A review reference is the pair `{ro, ru}`; editing one language flags *the other* [doc] | Not generalised in W6. A three-language rule is named later work (§3.5, Q6) |
| ADR 0188 B2 | *"A locale is accepted only if it is in `routing.locales`"* [doc] | Narrowed for **edits** to the panel's own list. `uiLocale` stays `routing.locales` (§3.5) |
| ADR 0188 R6; ADR 0178 A-21 | A dashboard-created row's text is Romanian, translated in the panel [doc] | In English such a row shows its authored Romanian, as Russian does until translated (`createdRowBaseOf` [src]; §3.7) |
| ADR 0106 d1 | A name that must not be translated gets no key (*Hettich*, *Blum*) [doc, via ADR 0107] | Kept: brand names are identical in `en.json`, on the reviewed identical-to-Romanian list (W6-3) |
| ADR 0112 Amendment A | A preset's generated name is rendered per locale; a typed name is verbatim (`0011` header) [src] | English readers get generated names in English and typed names as staff typed them (§3.7) |
| ADR 0197 d3 | Find an organization by host or kind, never by a numeric literal [doc] | The data change names organization 1 by slug or kind, as `0057` does (§3.4) |
| ADR 0202 (Proposed) d1, d2 | Unreadable settings offer the platform list (`routing.locales`). With no host source the proxy enforces nothing but the layout does; the gap is *"harmless while `0057` seeds Lemnaria with both languages"* [doc] | **W6 ends that condition.** §3.1. Proposed amendment of d1 and closure of the d2 gap, Q7. M23's session owns the record |
| M23 §5.2 | *"Lemnaria's row: `{ro,ru}` … Organization 1's row: `{ro,ru}`, `ro` until L4"*; *"`en` arrives with L4"* [doc] | W6 is that L4 step: organization 1's row gains `en` (§3.4) |
| Backlog 155 | The only consent text version is `"placeholder"`; a launch item [doc] | English consent and legal text join the same launch gate (§3.6) |
| Backlog 380 | Each organization ticks which platform languages it supports [doc] | Consumed as built by M23. W6 adds no per-organization logic |

**Corrections to the parent** (proposed for the scribe, as dated notes, not edits):

| Parent text | Correction |
| --- | --- |
| §5 row W6: *"Nothing in M18 code"* | The switch-on (S5) waits on M23 W2 being in the base, and on the no-host-source narrowing (S4). Everything before S4 waits on nothing |
| §7 W6 item (3): *"the translations overlay accepts `en`"* | The customer **loader** accepts `en` (files plus brand). The **panel** stays `ro` + `ru` (§3.5) |
| §7 W6 item (5): *"the language switcher lists three"* | It lists the organization's offered languages: three for organization 1, two for Lemnaria |
| §8 W6-2: *"`/en/...` serves every page `/ro/...` serves"* | For an organization that offers `en`. For one that does not, `/en/...` gets M23's 307 to its default locale |

## 3. Settled questions

### 3.1 Which organizations see English, and why adding the locale alone would change Lemnaria

- **next-intl's defaults.** next-intl `4.14.2` defaults `localeDetection` to `true`, which reads the `NEXT_LOCALE`
  cookie and `Accept-Language`. It defaults `alternateLinks` to `true`, which sends the `Link` header
  [src: `node_modules/next-intl/dist/esm/development/routing/config.js`, `localeDetection: input.localeDetection ?? true`,
  `alternateLinks: input.alternateLinks ?? true`]. `routing.ts` sets neither [src]. So putting `en` into
  `routing.locales` would:
  - send an English-language browser on `/` to `/en`;
  - add `hreflang="en"` to every page's `Link` header;
  - add a third row to every menu.

  On this branch, nothing narrows any of that per organization [src].
- **With M23 merged and no host source.** No host source is what production runs today: the STATUS gate says no
  environment sets `TRUSTED_HOST_SOURCE`. In that case `proxy` calls `answerRequest(request)` with no offer, and
  `localeMiddlewareOf(undefined)` returns the platform middleware [src-M23: `proxy.ts` `proxy`, `answerRequest`;
  `lib/server/organization/organization-locale-rule.ts` `localeMiddlewareOf`]. The layout, however, reads the
  settings and calls `notFound()` for a refused locale [src-M23: `[locale]/layout.tsx`, `isLocaleRefused`]. So
  **Lemnaria + `en` + no host source gives `/` → 307 `/en` → 404** for every English-language browser [inf; falsified by
  a proxy test, `Accept-Language: en`, no host source, Lemnaria's row `{ro,ru}`, that ends 200 in Romanian].
- **Unreadable settings.** ADR 0202 d1 makes them offer the platform list. A settings outage would therefore advertise
  and serve English on Lemnaria [doc; inf].
- **Settled.** English is exposed **only through M23's per-organization offer**. W6 builds a gate (S4) before the
  switch-on (S5):
  - **With no host source**, the proxy uses a static `ESTABLISHED_LOCALE_OFFER = {ro, ru}, default ro`. It makes no
    settings read: M23 answers that path without waiting, and Lemnaria is the only organization served there.
  - **With unreadable settings**, the proxy, the menu's default presentation and the layout use the same established
    offer, never `routing.locales` (Q7). The default presentation is `organization-presentation.tsx`'s and
    `organization-presentation-of-request.ts`'s `offeredLocales: routing.locales` [src-M23].
  - **Organization 1 during a settings outage** is served `{ro, ru}`. An `/en/...` request gets a 307 to `/ro/...`,
    and its menu lists two languages until a read succeeds (the reader keeps a reading for 30 s, ADR 0202 d3).
    Accepted: an outage degrades to the established languages and never fails a page. The rejected alternative is a
    fallback chosen by organization kind; the proxy's resolved id does not carry the kind [inf].
  - Organization 1's row gains `en` (§3.4).
  - **The sign-up host** lists every platform language (`signup-language-fields.tsx` maps `routing.locales`
    [src-M23]), so it offers English from S5. New manufacturers can then tick it (Q1).
- **Alternatives rejected.**
  - `localeDetection: false` would stop Lemnaria's Russian-browser visitors landing on `/ru`, which is a change.
  - `alternateLinks: false` would change Lemnaria's response headers.
  - A code rule "consumer kind ⇒ `en`" duplicates M23's list and edits the same files M23 is rewriting.
- **Recommended order.** S4 and S5 are built once M23 W2 is in the base. If M21 is ready to merge first, it merges with
  S1–S3 dormant: they are behaviour-free, and `en.json` is read by tests only. S4–S7 then follow on their own branch
  (Q8).

### 3.2 Census: every place a locale is enumerated or branched on

`rtk proxy git grep` for `"ru"` / `'ru'` gave **27** source lines outside `messages/` [run]. A wider grep for
`AppLocale`, `routing.locales`, `Intl.`, `"en"` and `Record<AppLocale` was then classified. In the table:

- **Table**: a `Record<AppLocale, …>` or literal list that must gain `en`.
- **Generic**: reads `routing.locales` and needs nothing.
- **Panel**: stays two-language (§3.5).

| Area | Symbol (file) | Kind | W6 action, slice |
| --- | --- | --- | --- |
| Routing | `routing` (`i18n/routing.ts`): `["ro","ru"]`, `localePrefix: "always"`, cookie `NEXT_LOCALE` | Table | Add `en` (S5). `defaultLocale` stays `ro` |
| Proxy | `hasMisspelledLocalePrefix`, `createMiddleware(routing)` (`proxy.ts`) | Generic | None here; M23's narrowing is extended in S4 |
| Request config | `createI18nRequestConfig`, `hasLocale(routing.locales, …)` (`i18n/request.ts`) | Generic | None |
| Layout | `generateStaticParams`, `assertSupportedLocale` (`app/[locale]/layout.tsx`) | Generic | None |
| Loader | `DEPLOYED_MESSAGES` (`lib/server/translations/effective-messages.ts`), `satisfies Record<AppLocale, …>` | Table | Add the `en` dynamic import (S5) |
| Message typing | `ro.d.json.ts` types every key; `DeployedMessages = typeof roMessages` | Generic | None (no key added) |
| Endonyms, flags | `LOCALE_ENDONYMS` (`i18n/locale-endonyms.ts`), `LOCALE_FLAGS` (`i18n/locale-flags.tsx`) | Table | `English`; a drawn flag (Q5) (S5) |
| Menu | `describeLocaleMenu` (`i18n/use-locale-menu.ts`); chip `content.configure.locale` | Generic + leaf | `en.json` gives `EN` (S3). Under M23 the menu lists the offer [src-M23] |
| 429 page | `WORDS_OF_LOCALE` (`lib/server/rate-limit/page-limit-response.ts`) | Table | `en` from `en.json` (S5) |
| CSP reports | `CSP_REPORT_LOCALES` (`lib/server/csp/csp-report.ts`); `csp-sink-source.test.ts` holds it equal to `routing.locales` | Table | Add `en` (S5). Database shape `^([a-z]{2}\|none)$` already accepts it |
| PDF | `FILE_STEM_OF` (`document/document-file-name.ts`): `bucatarie`, `kuhnya` | Table | `kitchen` (S5) |
| Account mail | `accountMailLocaleOf` (`lib/server/mail/account-mail-messages.ts`): `hasLocale` or default | Generic | None. An `en` account gets English mail |
| Shop notice | `NOTICE_LOCALE = "ro"` (`lib/server/mail/lead-notification.ts`); `languageNameOf` → endonym | Generic | None. The notice stays Romanian and names the customer's language *English* |
| Staff dates | `dayOf`, `dayAndTimeOf` (`staff/staff-kitchen-dates.ts`) documented as `dd.mm.yyyy` | **Defect for `en`** | `Intl` `en` gives `01/02/2027` for 2 January [run]. S6 |
| Lists, relative time | `Intl.ListFormat(locale)` (`room/generation-steps.tsx`); `Intl.RelativeTimeFormat` (`account/kitchens/relative-age.ts`) | Generic, style | `en` gives `a, b, and c` and `en-GB` gives `a, b and c` [run]. S6 maps to the chosen variant (Q3) |
| Plural rules | `cldrPluralCategories`, `SHARED_PLURAL_BRANCHES = ro ∩ ru` (`translations/icu-shape.ts`) | Pairwise | Stays ro/ru. The `en` gate computes ro ∩ en = `{one, other}` **for its own pair** (S1, S3) |
| Panel | `otherLocaleOf`, `TextsByLocale`, `applyReviewRule`, `entryStatesOf`, `effectiveTextsOf` (`translations/text-status.ts`) | Panel | Typed to the panel's list (S2a) |
| Panel | `isDeclaredLocale` (used for both `locale` and `uiLocale`), `expectedSnapshotOf`, `referenceOf` (`lib/server/translations/translation-requests.ts`) | Panel | Split: edits use the panel list, `uiLocale` keeps `routing.locales` (S2a) |
| Panel | `translation-deployed.ts`, `translation-state.ts`, `translation-key-state.ts`, `translation-panel-read.ts`, `translation-restore-plan.ts`, `translation-review-replay.ts`, `translations-wire-reading.ts`, `panel-wire.ts` (`ByLanguage`), `plural-fields.tsx`, `translations-page.tsx` (`DEFAULT_WIDE_LOCALE = "ru"`) | Panel | Typed to the panel's list (S2a, S2b) |
| Panel, **runtime loops with no type error** | `const LOCALES = routing.locales` in `translation-key-state.ts`, `translation-panel-read.ts`, `translation-requests.ts`, `translation-restore-plan.ts`, `translation-review-replay.ts`, `row-model.ts`, `text-editor-panel.tsx`, `text-row.tsx`, `texts-filters.tsx`, `text-status.ts`; `routing.locales.map` in `translations-page.tsx`; `routing.locales.some` in `translation-state.ts` (`confirmMarkerOf`); `isDeclaredLocale` in `translations/text-admission.ts` (`admitText`, called by `translation-draft-plan.ts` only) [run: `rtk proxy git grep routing.locales` over the three panel folders] | Panel | Each becomes `PANEL_LOCALES` (S2a, S2b). Without that, adding `en` would silently grow a third column, filter and admission, which a typecheck would not catch |
| Staff copy | `languageWordsOf` (`i18n/staff-translations-copy.ts`), `satisfies Record<AppLocale, string>`; `translationLocaleWords` switch (`i18n/staff-audit-dashboard-copy.ts`) | Panel | Typed to the panel's list. **No new leaf** (S2b) |
| Domain | `TRANSLATION_AUDIT_LOCALES = ["ro","ru"]` (`packages/configurator-domain/src/staff/dashboard-audit-action.ts`) | Panel | Unchanged: an audit names a panel language |
| Created rows | `createdRowBaseOf`: Romanian → authored word, else `null` (`translations/created-row-overlay.ts`) | Generic | None |
| Contact, registration | `validateAgainstLocales(…, routing.locales)`; `validateRegistration(body, routing.locales)` | Generic | None. `en` is accepted after S5 |
| Pull command | `scripts/translations-pull.ts` iterates `routing.locales` | Generic | It will write `en.json` after S5. Its header comment names two files: a one-line edit (S5) |
| Pseudo-locale | `pseudoLocalizeCatalogue` | Generic | None |
| Sitemap, hreflang metadata | none: `rtk proxy git ls-files apps/web/src/app \| grep -c -E 'sitemap\|robots'` → `0`; `git grep -c -E 'alternates\|hreflang'` → no match [run] | n/a | Only next-intl's `Link` header advertises languages (§3.1) |
| Legal pages | `privacyNotice.*` (a placeholder page), `contact.consent*`, `accountRegister.legal` | Leaves | Drafted, and gated as launch items (§3.6) |

**M23 additions** [run: `rtk proxy git diff b36547b3 claude/m23-organization-sign-up-1e51ff -- apps/web/src`, outside
`messages/`, filtered for `"ru"`, `Record<AppLocale` and `routing.locales`]. These are the sites S4 and S5 meet once
M23 is in the base:

| Symbol (file) [src-M23] | Kind | W6 action, slice |
| --- | --- | --- |
| `Record<AppLocale, {title, body}>` (`lib/server/organization/suspended-page.ts`) | Table | `en` words from `en.json` (S5) |
| `offeredLocales: routing.locales` (`organization/organization-presentation.tsx`, `lib/server/organization/organization-presentation-of-request.ts`) | Unreadable default | The established offer (S4) |
| `localeMiddlewareOf`, `isPlatformOffer` (equal length ⇒ platform middleware) (`organization-locale-rule.ts`) | Offer | With `en`, `{ro,ru}` is no longer the platform offer, so it gets its own narrowed middleware: the intended effect (S4 test) |
| `contact-production-ports.ts`: a refused shape answers `routing.locales` | Generic | None: it judges the body's language, not an offer |
| `signup-form-model.ts`, `signup-language-fields.tsx` iterate `routing.locales` | Generic | The sign-up offers English after S5 (Q1) |
| `REDIRECTED_LOCALE = "ru"` (`lib/server/signup/signup-surface.ts`) | Literal | Read at S5 dispatch; its purpose was not traced here |

**Stored locale** [src, migrations read with `rtk proxy grep`]:

| Table | Column and constraint | Effect of `en` |
| --- | --- | --- |
| `accounts` (`0012`) | `accounts_locale_shape`, `^[a-z]{2}(-[a-z]{2})?$` (*"a shape and not a list … so a later wave adding a locale drops nothing"*) | Accepted |
| `contact_submissions` (`0008`) | `locale text not null`, no check | Accepted |
| `csp_reports` (`0009`) | `^([a-z]{2}\|none)$` | Accepted |
| `organization_settings` (`0057`) | `locales` shape (1 to 8 two-letter codes) | Accepted |
| `organization_signups` (`0059`) | Same shape, plus distinctness | Accepted |
| `translation_versions`, `translation_draft` (`0034`, `0035`) | `jsonb` objects, size-bounded only | Accepted |

No design table carries a locale. Share links put the locale in the path (`/{locale}/s/{token}`). The shop's link is
always `/ro/s/…` (`sentKitchenLink` uses `NOTICE_LOCALE` [src]).

### 3.3 Tests that enumerate locales

- **Tests that use `en` as "a language the site lacks".** About 15 files, found by `git grep '"en"'` [run]:
  - `tests/app/{home-navigation,locale-layout,qa-7e3a-resume.adversarial,qa-l3-u2-page-locale.adversarial,qa-l3-u3-page.adversarial,qa-m10-r4b3-creation-paths.adversarial,room-page}.test.ts`;
  - `tests/i18n/{request,locale-tables-fail-closed}.test.ts`;
  - `tests/proxy.test.ts`, `tests/qa-8g-interceptor-sweep.adversarial.test.ts`,
    `tests/qa-m13-w2a-proxy-staff-image.adversarial.test.ts`;
  - `tests/e2e/locale-routing.qa.e2e.spec.ts`.

  They go red at the switch-on. S1 moves them to one named never-served code, shape-valid two letters.

  Some files that use `en` stay as they are:
  - `packages/persistence/tests/migration-0057.live.test.ts` and `support/account-two-organization-contract.ts` use
    `en` as a *valid shape*.
  - The domain contact tests pass their own list to `validateAgainstLocales` (*"judges against the list it is given"*
    [src]).
  - `translation-audit-action.test.ts`, *"a language outside the two"*, stays true for the panel.
- **Tests that pin the list.** `tests/app/api/contact-submissions/route.test.ts`
  (`servedLocales toEqual ["ro","ru"]`), `csp-sink-source.test.ts` (equality with `routing.locales`), and
  `tests/document/document-file-name.test.ts`:
  - S5 updates the first.
  - The second follows by itself.
  - The third gets an `en` case.
- **Literal `["ro", "ru"]` pairs in about 50 resolution tests** (`it.each(["ro","ru"] as const)` [run]) stay as they
  are. **Recorded choice:** English coverage of resolution comes from the structural gates and from moving the
  **support** lists onto `routing.locales`. Those are `tests/support/catalogues.ts` (`CATALOGUES`,
  `CatalogueLocale`), `tests/support/content-in-locale.ts` (`CATALOGUE_OF`, `ContentLocale`) and
  `font-covers-document.test.ts` (`LOCALES`). Every sweep built on them then runs in three locales (S3, S5).
  Converting 50 screen tests buys little and costs a reviewer a day.
- **The parity gate** (`tests/i18n/catalogue-parity.test.ts`) is ro↔ru by construction. It imports both files, and
  `EXPECTED_POUND_DIVERGENCES` lists Russian-only `#` differences [src]. English gets **its own** pair test, ro↔en,
  with its own divergence table that starts empty. **It is never merged into a three-way intersection:**
  ro ∩ ru ∩ en = `{one, other}` would silently stop comparing the Romanian and Russian `few` bodies (risk R6).
- **The cross-locale signature is pair-bound in production code.** `crossLocaleSignature` (`translations/icu-shape.ts`)
  uses `CROSS_LOCALE_POLICY`, which descends only `SHARED_PLURAL_BRANCHES = cldrPluralCategories("ro") ∩ ("ru")` =
  `{one, few, other}` [src]. As it stands, a ro↔en comparison would report every Romanian `few` arm as a difference.
  So S1 makes a **declared production edit**: the shared categories become a parameter computed for the pair compared.
  ro↔ru passes `{one, few, other}` and its output is unchanged; ro↔en passes `{one, other}`.
- **Golden output** hashes Romanian renders only [src: header]. W6 does not touch it (§1).

### 3.4 Migration: none for the schema; one data change

- **No schema migration is needed to accept `en`.** Every locale column is a shape check or unconstrained (§3.2 table)
  [src].
- **One data change is needed, in two steps.** `0057` seeds organization 1 (slug `platform`) with `{ro, ru}`, default
  `ro` [src]. M23 says *"`ro` until L4"* [doc].
- **Step A: `locales` gains `en`; the default stays `ro`.** This step is **inert before S5.** `localeOfferOf` drops a
  stored language outside `routing.locales` [src-M23], and code before M23 reads no settings. It can therefore be
  applied any time after `0057`.
  - Default (Q10): a **data migration**, numbered at dispatch (`0063` if still free; M20 W4 and M23 also number
    migrations).
  - It names the row by slug `platform`, as `0057` does, under `set_config('app.org_id', …, true)`. The table is
    `FORCE ROW LEVEL SECURITY` with `organization_isolation`, and `app_designs` holds `select` only [src: `0057`].
  - It asserts **exactly one row** changed, raising otherwise, because a policy-filtered `update` touches 0 rows
    silently.
  - It is idempotent: `en` is not added twice.
  - It amends the M18 W9-4 static literal allowlist as `0057` did [doc: M23 W2 row].
  - Attended; the owner applies it per the grants runbook. No grant changes.
- **Step B, only if Q2 is answered "English": `default_locale` becomes `en`.** This step is **not inert.** Before S5's
  code is live, `localeOfferOf` answers `default-outside-platform` for a default outside `routing.locales`, and ADR
  0202 d1 counts that row as unreadable [src-M23]. So step B is an **owner-run runbook statement**, run **after** S5 is
  deployed. It uses the same context and the same one-row assertion. It is not a migration, because migrations are
  applied before the code.
- **Rollback order.** Revert step B (default back to `ro`) **before** reverting S5's code. Step A can stay.

### 3.5 The translations panel stays two-language in W6

- **Why.**
  - The panel edits **the requesting organization's overlay**: Lemnaria's, organization 2's [doc: M20 §3; src:
    `loadEffectiveMessages(overlayOrganization, locale)`]. Organization 1 has no translation rows [doc: M20 §5.2].
    An English text published from Lemnaria's panel would reach no consumer.
  - M20 W2 moves translations to organization 1 [doc].
  - The review rule is pairwise in storage (`reviews: { <key>: { ro, ru } }`, `0034` header), on the wire
    (`expectedSnapshotOf` accepts only `ro`, `ru`, `reference`) and in logic (`otherLocaleOf`) [src].
  - [inf] A three-language rule cannot keep a third language flagged with a single stored vector. When an edit settles
    one flag, every flag on the key clears. Falsified by a single-vector rule that keeps `en` flagged after `ro` settles
    a `ru` change, while its two-language projection equals today's `applyReviewRule`. That design is worth an owner
    reading of its own (Q6).
  - The M14 owner ruling O-3 was *"two languages only"* [doc].
- **What W6 does.** S2a and S2b introduce `PANEL_LOCALES = ["ro","ru"]` and `PanelLocale`, beside `ByLanguage` in
  `translations/panel-wire.ts`. It replaces every `routing.locales` read in the panel folders with them: the runtime
  loops of §3.2 and the types. `isDeclaredLocale` in `translation-requests.ts` is split in two:
  - the text-edit and mail-preview `locale` is judged against `PANEL_LOCALES`;
  - `uiLocale` is judged against `routing.locales`.

  Otherwise `/en/staff/translations` would refuse its own UI language. `text-admission.ts`'s `isDeclaredLocale` serves
  `admitText` (panel edits only) and also becomes the panel list.
- **Behaviour-free at two locales** (W6-8). An `en` edit is refused with the shape an unknown locale gets today.
- **The customer loader is untouched:** `loadEffectiveMessages(org, "en")` merges stored `texts.en` entries if any
  exist. None can be written through the panel.
- **Until a later wave:** English wording is corrected by a developer in `en.json`. `translations:pull` writes
  `en.json` from the files only, since no `en` texts are stored.

### 3.6 How about 2,070 leaves become English

**Volume [run, `3ca37f48`].**

| Measure | Count |
| --- | --- |
| Leaves in `ro.json` | **2,066** (the "~4,130" is `ro` plus `ru`) |
| Characters of Romanian | 89,328 |
| Plural leaves | 58 |
| Select leaves | 3 |
| Leaves with an argument | 392 |
| Leaves with a tag | 12 |
| Leaves with an e-mail-like token | 4 |
| Namespaces | 62 |
| Staff-only leaves (`priceDashboard` and the ten `staff*` namespaces) | 1,092 |
| Leaves a customer or a customer's mail can reach | 974 |
| Pending from W7 S6 | +4 |
| M23's branch, measured against `b36547b3` | +57 keys, **21 changed** (account-mail subjects and intros now take `{brand}`, and `accountRegister.legal`) |

**Process (S0 off-tree, then S3).**

1. **Freeze the source.** `git show <commit>:apps/web/src/messages/ro.json` (W7's close commit; `ru.json` beside it as
   a disambiguation aid) into the scratchpad. **No agent writes `apps/web/src/messages/` during S0.**
2. **Glossary first.** One agent drafts about 80 product terms from `catalog`, `band`, `finish`, `priceBook`, `panel`,
   `room`, `configure`, `review` and `globalSettings`. Examples: *dulap* → cabinet; *suspendat* → wall; *coloană* →
   tall unit; *plită* → hob; *blat* → worktop; *feronerie* → hardware; *nișă* → housing; *ofertă* → quote; *preset* →
   preset. It uses the variant of Q3 and the tone of the Romanian, informal *you*.
   - Brand and proper names stay: *Lemnaria*, *Hettich*, *Blum*, *MDL*.
   - Decor names are translated as `ru.json` does: *Stejar* → Oak, *Nuc* → Walnut (Q9).
   - The coordinator relays the glossary to the owner (Q3, Q9) before the chunks start. Unanswered, it proceeds on
     defaults.
3. **Chunks.** By namespace, at most about 200 leaves each, about 12 chunks. `priceDashboard` (506) is split by its
   second segment. **Customer namespaces first**, staff second. Each translator agent gets the Romanian subtree, the
   Russian subtree, the glossary and the rules below, and writes **only** its own `chunks/<namespace>.en.json` in the
   scratchpad.
   - Keep every key and the ICU skeleton: argument names, `number` and `date` skeletons (`::group-off`), tags
     (`<notice>`), `select` arms, `=n` arms and `#`.
   - Plural arms are exactly `one` and `other`. Romanian's `few` disappears.
   - No Romanian letter or Cyrillic.
   - No new URL, e-mail, control or bidi character.
4. **Mechanical check per chunk**, a scratch script that S3 turns into tests (W6-1 to W6-5). It covers:
   - key set and order equal to Romanian;
   - non-blank;
   - `@formatjs/icu-messageformat-parser` parses each leaf with `locale: en`;
   - the cross-locale signature equals Romanian's (arguments, types, skeletons, tags, `select` and `=n` arms);
   - plural categories exactly `{one, other}`;
   - `#` count per shared arm equal to Romanian's;
   - no `[ăâîșțşţ]` and no `\p{Script=Cyrillic}`;
   - every leaf identical to its Romanian is listed in a reviewed allowlist with its reason.

   A chunk that fails is re-dispatched **for its failing leaves only**. It is never hand-patched.
5. **Assembly.** A script walks the **current** `ro.json` in key order and takes each value from the chunks. A missing
   or extra key is an error. The output matches `ro.json`'s indentation and trailing newline, so
   `translations:pull`'s formatting agrees.
   - At assembly, the script diffs the frozen and current Romanian. Each added key gets a new draft (W7 S6's four
     today). Each changed key gets a fresh draft.
   - The same procedure runs again when M23 merges: 57 added keys and 21 changed ones.
6. **Staleness guard: optional, not built by default (Q11).**
   - **What it would be.** `tests/i18n/english-source-manifest.ts`, mapping each key to the SHA-256 of the Romanian
     leaf its English was drafted from. A test fails when Romanian moves and the English does not.
   - **Its standing cost.**
     - Every pulled Romanian edit (`translations:pull` rewrites `ro.json`) and every wave that rewords a leaf would turn
       it red.
     - Russian has no such guard, and nobody asked for one.
   - **What covers drift during W6 without it.** The assembly re-diff (step 5) handles W7's keys, and M23's 57 added
     and 21 changed keys.
   - **What stays uncovered.** A Romanian leaf reworded after W6 leaves its English stale, silently, as Russian is
     today.
7. **Review list for the owner.** The scribe files it under `docs/i18n/`:
   - the glossary;
   - the identical-to-Romanian allowlist;
   - the leaves the checker warned on (an English text over 1.3 times the Romanian length on labels under 30
     characters: a layout warning, not a gate);
   - the read-before-launch list below.

**Leaves that must not be shown as final before a human reads them.**

- **Lawyer or owner, as a launch gate (backlog 155, M9):**
  - `contact.consent`, `contact.consentProvisionalMarker`, `contact.fieldErrors.CONSENT_NOT_GIVEN`;
  - `accountRegister.legal`, `accountRegister.phoneHint` (a data-use statement);
  - `privacyNotice.*` (a placeholder page in Romanian too);
  - `accountExport.*` (the data export);
  - from M23, once merged: `signUp.confirmation.consent.label` (terms and data-processing agreement),
    `signUp.confirmation.errors.consentNotGiven` and `signUp.confirmation.errors.termsChanged` [src-M23: `ro.json`].

  Their Romanian is itself provisional. English inherits that state; it does not get a stricter one.
- **Owner, before organization 1 opens (Q4):** `accountMail.*`, the editor, the review, the PDF strings and the account
  pages.
- **Exempt:** `leadNotice.*` is never sent in English (`NOTICE_LOCALE`). It exists for completeness and the panel's
  mail preview.

**An incomplete file** cannot reach `main`: W6-1 is red. There is no partial switch-on and no per-namespace fallback. A
staff namespace is completed before S5, not left out (ADR 0095 d2, layer 4).

### 3.7 What an English reader sees of data that is not a message leaf

- **Seeded price-book rows:**
  - materials (`priceBook.material.*`) and hardware descriptions (`priceBook.hardware.*`) are message leaves,
    translated in `en.json`;
  - decor names (`finish.*`) are translated (Q9);
  - brand names stay.
- **Rows created in the price dashboard** render their authored Romanian in English. `createdRowBaseOf` gives `null`
  for every locale but Romanian, so with nothing published the authored word renders [src]. Same as Russian today.
  Translating them waits for the panel's later wave (§3.5).
  `priceDashboard.common.createdTextNote` still says Russian comes later; its Romanian is not W6's to change.
- **Presets.**
  - A `typed_name` is shown verbatim in every language (`0011` header; `preset-list.tsx` uses
    `preset.typedName ?? content.presetName(preset.nameFacts)` [src]).
  - A generated name is rendered from `nameFacts` in English.
  - Staff who type a Romanian name show Romanian to English readers. This is recorded as accepted (R8).
- **An organization's display name** replaces `brand` under M23 (ADR 0202 d5), in every language [src-M23].

### 3.8 The language menu at 390 px

- `English` is 7 characters, the same as `Русский`. The chip shows the two-letter code leaf (`configure.locale`, `EN`).
- `account-shell.tsx` draws `{code} {endonym}`, as it does for the other two [src].
- Nothing in the menu's markup depends on the count. Its keyboard walk wraps for N (`focusIndexAfter` [src]).
- The open three-row list at 390×844 is new and owes a capture (W6-14).

## 4. Design, in one place

- `routing.locales = ["ro","ru","en"]`, `defaultLocale: "ro"`. Organization 1's settings `{ro,ru,en}`, default per Q2.
  Lemnaria `{ro,ru}`, untouched.
- **Exposure is only M23's offer.** The proxy uses `offered ?? ESTABLISHED_LOCALE_OFFER` (`{ro,ru}`, default `ro`).
  That covers no host source, with no settings read, and unreadable settings. The default presentation (the menu)
  uses the same constant (S4, Q7).
- **Panel:** `PANEL_LOCALES = ["ro","ru"]`. Loader and request config: all of `routing.locales`.
- **`intlLocaleOf(locale)`**, one function: `ro` → `ro`, `ru` → `ru`, `en` → `en-GB` (Q3). It is used by every `Intl`
  formatter that takes a page locale: staff dates, list format, relative time. It is never used for money (Amendment
  C).
- **Tests:**
  - Support lists derive from `routing.locales` (from S5).
  - The ro↔en pair gate is new; so is the source manifest, only if Q11 is answered yes.
  - One never-served sentinel code replaces `en` in the "unserved" tests.
  - `crossLocaleSignature` takes its shared categories per pair.

## 5. Slices

- One implementer, in order. Freeze the tree between slices (R1). Paired tests do not count.
- **S0 writes nothing in the repository.**
- S2a, S2b and S5 exceed five production files. Each excess is declared here, is mechanical (constants and types, or
  one entry per table), and gets a mini-review.
- **Implementer method for S2a, S2b and S5:** add `en` to `routing.ts` **in the working copy only**, run
  `pnpm typecheck` to enumerate every failing table and panel type, then revert. Never commit it before S5.
- **A typecheck does not find the runtime loops** (`const LOCALES = routing.locales`, `.map`, `.some`). S2a's census
  test and S2b's injected three-locale DOM test do.

| Slice | Items (max 5) | Production files | Paired tests | Reading | Waits on |
| --- | --- | --- | --- | --- | --- |
| **S0 English draft (off-tree)** | (1) freeze `ro.json`/`ru.json` at the base commit into the scratchpad; (2) glossary; (3) about 12 chunk drafts, customer first; (4) the check script and its per-chunk report; (5) the review list | none (scratchpad only) | the check script (scratch) | This plan §3.6, §3.7; ADR 0095 d2 layer 4, d4, Amendment D; engineering-conventions *Localised copy* 2, 3; `ro.json`, `ru.json` (frozen copies) | Q3 default; may start now |
| **S1 Test sentinels and the pair-bound signature** | (1) `NEVER_SERVED_LOCALE` in `tests/support/` replaces `en` as "unserved" in the files of §3.3; (2) **declared production edit:** `crossLocaleSignature` takes the shared plural categories of the pair compared, and ro↔ru passes today's `{one, few, other}` (output unchanged); (3) `catalogue-parity.test.ts` passes the ro↔ru pair explicitly; (4) a reusable pair-parity helper (`tests/support/catalogue-pair.ts`) for S3 | `translations/icu-shape.ts` | the 13 sentinel files of §3.3; `catalogue-parity.test.ts`; `tests/support/catalogue-pair.ts`; `tests/translations/icu-shape-pair.test.ts` (ro↔ru signature equal to `3ca37f48`'s for every leaf) | §3.3; ADR 0095 Amendment D; `translations/icu-shape.ts` (`cldrPluralCategories`, `SHARED_PLURAL_BRANCHES`, `CROSS_LOCALE_POLICY`, `crossLocaleSignature`); `tests/support/catalogues.ts` | W7 S6 committed (shared test-run tree) |
| **S2a The panel's own list: rules and server** (behaviour-free) | (1) `PANEL_LOCALES`, `PanelLocale`, `ByLanguage` over it (`panel-wire.ts`); (2) `text-status.ts` and `text-admission.ts` on it, `otherLocaleOf` over `PANEL_LOCALES` and throwing on anything else; (3) `translation-requests.ts`: the panel list for edits and mail preview, `routing.locales` for `uiLocale` only; (4) the server modules' `LOCALES` and types on it; (5) a census test: no module under the three panel folders reads `routing.locales`, except the `uiLocale` judges | `translations/panel-wire.ts`, `translations/text-status.ts`, `translations/text-admission.ts`, `lib/server/translations/translation-requests.ts`, `…/translation-state.ts`, `…/translation-deployed.ts`, `…/translation-key-state.ts`, `…/translation-panel-read.ts`, `…/translation-restore-plan.ts`, `…/translation-review-replay.ts` (**excess declared: 10; constants and types**) | `tests/translations/text-status.test.ts` (extend: the oracle property of W6-8); `tests/translations/panel-locales.census.test.ts` (new); `tests/app/api/staff/translations-*-route.test.ts` (an `en` edit refused as `de` is) | §3.2 (both Panel rows), §3.5; ADR 0188 D4, R3, B2, D11, note of 2026-11-29 (O-3); `text-status.ts` (whole); `translation-requests.ts` (`isDeclaredLocale`, `expectedSnapshotOf`, `referenceOf`, the `uiLocale` judges); `text-admission.ts` (`admitText`); `0034`/`0035` headers | S1; W7 S6 committed (it edits `tests/translations/*`) |
| **S2b The panel's own list: screen** (behaviour-free) | (1) client wire reading on the panel list; (2) row model, row, editor panel and filters on it; (3) the page's language columns from it, not from `routing.locales.map`; (4) plural fields and `languageWordsOf` typed by it; (5) a DOM test: with an injected three-locale routing, the panel renders exactly two language columns and filters | `staff/translations/translations-wire-reading.ts`, `…/row-model.ts`, `…/text-row.tsx`, `…/text-editor-panel.tsx`, `…/texts-filters.tsx`, `…/translations-page.tsx`, `…/plural-fields.tsx`, `i18n/staff-translations-copy.ts` (**excess declared: 8; constants and types**) | `tests/staff/translations/panel-two-languages.dom.test.ts` (new) | §3.5; the files named; `translations.module.css` (`.table[data-wide="ru"]`, read only) | S2a |
| **S3 The English file and its gates** (dormant) | (1) `messages/en.json`, assembled by the script of §3.6 step 5 from S0's chunks, re-diffed against the current Romanian; (2) ro↔en pair gate: keys, order, blanks, ICU signature with `{one, other}` shared, exact `{one, other}`, `=n` arms, `#` per arm (W6-1, W6-2); (3) leftover-source and token gate with the reviewed allowlist (W6-3, W6-4); (4) if Q11 is yes, the source manifest and its test (W6-5) | `messages/en.json` (data; no `src` module and no `AppLocale`-typed helper imports it until S5) | `tests/i18n/english-catalogue.test.ts` (new; imports `en.json` directly) | §3.6; ADR 0095 d2, Amendment D; ADR 0188 B1, B3 (the refused characters); engineering-conventions *Localised copy* 4–6 (Romanian-letter regexes written as `\u` escapes, not disables); S1's helper; S0's report | W7 closed (its fix rounds may add keys); S1 |
| **S4 Lemnaria stays two-language** | (1) `ESTABLISHED_LOCALE_OFFER = {ro,ru}, ro` in `locale-offer.ts`; (2) the proxy uses `offered ?? ESTABLISHED_LOCALE_OFFER` on every path, no host source included, **with no new settings read**; (3) the default presentation (`organization-presentation.tsx`, `organization-presentation-of-request.ts`) and the layout's unreadable case use it, so the menu and the `Link` header never list a language outside the offer; (4) organization 1's step A data migration (§3.4); (5) the Lemnaria property test (W6-7), run **before** `en` against a stubbed three-locale `routing` | `i18n/locale-offer.ts`, `proxy.ts`, `lib/server/organization/organization-locale-rule.ts`, `organization/organization-presentation.tsx`, `lib/server/organization/organization-presentation-of-request.ts`; the migration | `tests/proxy.test.ts` (extend); `tests/proxy-offer-fallback.property.test.ts` (new, fast-check); `packages/persistence/tests/migration-00NN.live.test.ts` | §3.1, §3.4; ADR 0202 d1–d3 (whole); M23 §5.2; [src-M23] `proxy.ts` (`proxy`, `answerRequest`, `responseOfPage`, `servedUnderSettingsOf`), `organization-locale-rule.ts` (`localeMiddlewareOf`, `isPlatformOffer`), `locale-offer.ts`, `[locale]/layout.tsx` (`isLocaleRefused`), the two presentation files; `0057`; the grants runbook | M23 W2 merged into the base. **Offer (1)–(3) to M23's session first:** it is their known gap and their files |
| **S5 Switch-on** | (1) `routing.locales` gains `en`; (2) the tables: `LOCALE_ENDONYMS`, `LOCALE_FLAGS` (Q5), `DEPLOYED_MESSAGES`, `WORDS_OF_LOCALE`, `CSP_REPORT_LOCALES`, `FILE_STEM_OF`, M23's `suspended-page.ts` words; (3) test support: `CATALOGUES`, `CATALOGUE_OF`, `CatalogueLocale`, `ContentLocale` derived from `routing.locales`, plus the pinned-list tests and e2e `/en` expectations of §3.3; (4) `translations-pull.ts` header; (5) PDF: `font-covers-document.test.ts` and `document-file-name.test.ts` over `routing.locales` | `i18n/routing.ts`, `i18n/locale-endonyms.ts`, `i18n/locale-flags.tsx`, `lib/server/translations/effective-messages.ts`, `lib/server/rate-limit/page-limit-response.ts`, `lib/server/csp/csp-report.ts`, `document/document-file-name.ts`, `lib/server/organization/suspended-page.ts`, `scripts/translations-pull.ts` (comment) (**excess declared: 9, one entry each**) | `tests/i18n/locale-tables-fail-closed.test.ts` (every routing locale has a name and a flag); `tests/support/{catalogues,content-in-locale}.ts`; `tests/app/api/contact-submissions/route.test.ts`; `tests/document/{font-covers-document,document-file-name}.test.ts`; `tests/e2e/locale-routing.qa.e2e.spec.ts`; `tests/i18n/request.test.ts`; `tests/proxy.test.ts` (the `/en` pass-through row becomes the accepted 307) | §3.2 (Table rows and M23 additions), §4; ADR 0107 d1; ADR 0095 Amendment C; W7 plan §3.2 (font), §6 (file name); `effective-messages.ts` (`DEPLOYED_MESSAGES`, `createEffectiveMessagesLoaders`); `signup-surface.ts` (`REDIRECTED_LOCALE`, read only) | S3, S4 |
| **S6 Formatting locale** | (1) `intlLocaleOf` (`i18n/intl-locale.ts`, new); (2) `dayOf` and `dayAndTimeOf` day-first in English; (3) `Intl.ListFormat` through it; (4) `Intl.RelativeTimeFormat` through it | `i18n/intl-locale.ts` (new), `staff/staff-kitchen-dates.ts`, `room/generation-steps.tsx`, `account/kitchens/relative-age.ts` | `tests/i18n/intl-locale.test.ts`; `tests/staff/staff-kitchen-dates.property.test.ts` (fast-check over instants) | §3.2 (Staff dates, Lists rows); ADR 0095 Amendment C (money excluded); the [run] measurements in §3.2 | S5 |
| **S7 Captures** (test-only) | (1) 390×844: organization 1's editor top bar with `EN` and the open three-row menu; (2) English review and the PDF's first page as PNG; (3) the English register and login pages; (4) Lemnaria's menu with two rows and `/` under `Accept-Language: en` | none | `tests/e2e-captures/english.capture.ts` under W5's capture config | §3.8; W5 plan §3.f; `best-practices/browser-and-visual-qa.md`; `milestones/README.md`, *Mobile gate* | S6 |

**Recommended order, and what runs beside W7, M23 and M20.**

1. **Now, beside W7 S6/S7 and its QA and review:** S0 only. It is off-tree, and its only input is `git show`.
2. **After W7 S6 commits:** S1, S2a, S2b. None touches a W7 production file. S2a's tests touch
   `tests/translations/*`, which W7 S6 has uncommitted today. A separate worktree from W7's commit is possible if the
   coordinator wants them beside W7's QA; it shares only the test database, which these slices do not use.
3. **After W7 closes:** S3. It reconciles W7's keys.
4. **After M23 W2 is merged into the base:** S4, which M23's session may absorb, then S5, S6 and S7.
5. **Collisions.**
   - **W7:** the message files and the document tests (S3, S5).
   - **M23:**
     - the message files: 57 added and 21 changed keys, so whichever merges second owes their English (S3 step 5).
       If M21 merges first with `en.json` and its gate, M23's merge is red until its 57 keys have English. Its 21
       changed keys need fresh English too, which no gate catches without Q11 (Q8);
     - `proxy.ts`, `locale-offer.ts` and `organization-locale-rule.ts` (S4 only, after M23 merges);
     - `effective-messages.ts`: one line in S5 against M23's `withOrganizationBrand` hunk.
   - **M20, not started:** its W2 rewrites `effective-messages.ts`, `translation-created-rows.ts` and the draft route.
     It inherits S2a's panel list, and the three-language panel is its call or later (Q6). W6 does not plan M20.

## 6. Acceptance criteria (refining parent W6-1, W6-2)

Each criterion names its falsifier. "Property" means a `fast-check` run with a printed seed.

- **W6-1 (complete).** `en.json` has exactly the keys of `ro.json`, in the same order, with no blank or
  whitespace-only value.
  - *Falsifier:* delete any one key, add one, swap two, or blank one, and the gate is red. Property over a random leaf.
- **W6-2 (structure, ro↔en pair).** For every leaf, the English cross-locale signature equals the Romanian one:
  - argument names and types;
  - number and date skeletons, verbatim;
  - tag names and nesting;
  - `select` arms and `=n` arms.

  Every English plural carries exactly `{one, other}`. The `#` count per shared arm is equal unless listed in the
  ro↔en divergence table (empty at S3), each entry with a reason.
  - *Falsifiers:* drop an argument from a random leaf that has one; add a `few` arm; remove a `<notice>` tag; change
    `::group-off`. Each turns it red.
  - **Must not:** compare the three locales as one intersection (ro↔ru keeps its `few` comparison; ro↔ru suite
    unchanged).
- **W6-3 (no leftover source).** No English leaf contains a Romanian letter (`ăâîșțşţ`, either case) or a Cyrillic
  character. A leaf identical to its Romanian is allowed only if it is on the reviewed allowlist, with a reason.
  - *Falsifier:* paste one Romanian leaf into `en.json` and the gate is red.
- **W6-4 (no new tokens).** No English leaf contains a URL, an e-mail token, a `\p{Cc}`, `\p{Zl}`, `\p{Zp}` or bidi
  character that its Romanian lacks (ADR 0188 B3's set).
- **W6-5 (staleness; only if Q11 is yes).** Each English leaf's manifest hash equals the SHA-256 of the current
  Romanian leaf.
  - *Falsifier:* change one Romanian leaf in a scratch copy and the test names that key.
  - Without Q11, the assembly script's re-diff report is the evidence, quoted in S3's report: zero keys added or
    changed since the frozen source were left undrafted.
- **W6-6 (Romanian untouched).** Across S1–S7, `ro.json`, `ru.json`, `ro.d.json.ts` and `golden-output-hashes.ts` are
  byte-identical to the wave's base, checked by `git diff --exit-code` per slice. A violation needs an owner ruling,
  not a review note.
- **W6-7 (Lemnaria stays two-language; the main must-not).** Organization 2 has offer `{ro,ru}`. Tested under three
  modes (no host source; a host source; settings unreadable) and over generated `Accept-Language` headers
  (property: tags from `{ro, ru, en, en-US, en-GB, de, fr, *}`, random q-values and order, with and without a
  `NEXT_LOCALE` cookie):
  - (a) `/` redirects only to `/ro` or `/ru`, the same target the platform middleware gave at `3ca37f48` for the same
    header;
  - (b) `/en/configurator/room` → 307 to `/ro/configurator/room`. Following redirects ends in at most 2 hops with
    status 200: never 404, never a loop. This is the one accepted change of §1;
  - (c) no response's `Link` header contains `hreflang="en"`;
  - (d) the menu model lists exactly `ro`, `ru`;
  - (e) with no host source, the proxy makes **no** settings read (a counting fake reader reads 0 times).

  S4 runs (a)–(e) before `en` exists, against a stubbed three-locale `routing`.
- **W6-8 (panel unchanged).**
  - The panel's routes refuse a text edit with `locale: "en"` with the same status and body as `locale: "de"` today.
  - `uiLocale=en` is accepted after S5.
  - For any state restricted to `ro`/`ru`, `applyReviewRule`, `isFlaggedByOtherLanguage`, `entryStatesOf` and
    `effectiveTextsOf` return what they returned at `3ca37f48`. Property: the old functions are copied into the test
    as the oracle.
  - **Must not:** `otherLocaleOf` ever receives or returns `en` (type-level, and a runtime test that it throws on
    `en`).
  - With `en` in `routing.locales`, or a stubbed three-locale routing before S5, the panel renders exactly two
    language columns, two filter languages and two editor fields.
  - No module under `staff/translations/`, `lib/server/translations/` or `translations/` reads `routing.locales`,
    except the `uiLocale` judges. The census test is red on a new read.
- **W6-9 (organization 1 offers English).** With organization 1's row `{ro,ru,en}`:
  - the menu lists `ro`, `ru`, `en` in routing order, `en` named *English*;
  - `Accept-Language: en` on `/` goes to `/en`;
  - a header naming none of the three goes to the row's default (Q2);
  - `/en/...` serves every route `/ro/...` serves. The route list is the proxy matcher's families plus
    `generateStaticParams`.
  - A row whose default is `en` while `en` is not in `routing.locales` is counted unreadable (§3.4 step B). The test
    pins that step B runs only after S5.
- **W6-9b (organization 1 during a settings outage).** With organization 1's settings unreadable:
  - `/en/...` gets a 307 to `/ro/...`;
  - the menu lists `ro`, `ru`;
  - no page fails.

  When a read succeeds again, English returns without a restart. Test: a fake reader that fails, then answers.
- **W6-10 (tables total).** For every `locale` in `routing.locales`, `endonymOf` and `flagOf` return without throwing.
  The PDF stem and the 429 words are present, and `CSP_REPORT_LOCALES` equals `routing.locales`.
  `documentFileName("en", d)` matches `^kitchen-\d{4}-\d{2}-\d{2}\.pdf$` on the local clock. The font covers every
  string of the English document (W7 §6's test over three locales).
- **W6-11 (mail).**
  - An account with `locale = 'en'` gets account mail built from `en.json`; its subject has no Romanian letter.
  - A contact submission in `en` produces a shop notice still in Romanian (`NOTICE_LOCALE`), naming the customer's
    language *English*.
  - An account whose organization drops `en` gets mail in the default locale (M23 §5.2), unchanged.
- **W6-12 (stored locale).** After S5, a registration and a contact submission with `locale: "en"` are accepted. With
  `NEVER_SERVED_LOCALE` they are refused with the same code as before. No migration file other than §3.4's appears in
  the wave.
- **W6-13 (dates).**
  - Property over instants: `dayOf(i, "en")` puts the day before the month for every instant on the Chișinău clock.
  - The `ro` and `ru` outputs equal those at `3ca37f48`.
  - `Intl.ListFormat` output in English follows Q3's variant.
  - No `Intl` identifier is added under `price/` (Amendment C).
- **W6-14 (mobile evidence).** The S7 captures at 390×844:
  - the open three-row menu has `scrollWidth <= clientWidth` and no wrapped row;
  - the English editor top bar has no horizontal overflow;
  - Lemnaria's capture shows two rows.

  Tests alone do not close this.

## 7. Review tier and reading lines

| Slice | Tier | Why |
| --- | --- | --- |
| S0 | Coordinator checks the script report; owner reads the glossary | No code |
| S1 | Light (QA confirms no assertion was weakened, only re-pointed, and the ro↔ru signature is unchanged) | Tests and one parameterised gate function |
| S2a, S2b | Light + mini-review (declared excess) | Behaviour-free; the oracle property and the census carry it |
| S3 | Light, with the combined reviewer sampling about 100 leaves across namespaces against the glossary | Data plus gates |
| S4 | **Full + security reviewer** | Proxy, host resolution, settings outage, a migration under row security |
| S5 | **Full** + mini-review (declared excess) | Changes routing for every organization (public endpoints) |
| S6 | Light | Formatting |
| S7 | Visual review | Evidence |

- **QA reading (every slice):** this plan §1 *Must not happen* and §6 for the slice;
  `best-practices/engineering-conventions.md`, *Coverage an adversarial pass owes* and *Localised copy*. For S4, also
  ADR 0202 (whole) and M23 §5.2. For S5, §3.2's Table rows.
- **Logic reviewer (S4, S5):** §3.1, §3.4, §4; ADR 0202 d1–d3; ADR 0107 d1; ADR 0095 d2 layer 4; [src-M23]
  `proxy.ts` (`answerRequest`, `responseOfPage`), `organization-locale-rule.ts`, `locale-offer.ts`.
- **Clean-code reviewer (S4, S5):** `best-practices/engineering-conventions.md`; the slice's diff.
- **Security reviewer (S4):** ADR 0197 d2, d3, d6; ADR 0202 d1–d3; M18 §2 (the host gate); `0057`; the grants
  runbook.
- **Combined reviewer (S1, S2a, S2b, S3, S6):** §3.3, §3.5, §3.6; ADR 0188 R3, B2, B3; ADR 0095 Amendment D; the
  slice's diff. For S3, also the glossary and S0's report.
- **Mini-review (S2a, S2b, S5):** the declared file list, the census test, and the typecheck output with and without
  the working-copy `en`.
- **Visual reviewer (S7):** `best-practices/browser-and-visual-qa.md`; `milestones/README.md`, *Mobile gate*; ADR 0107
  d1 (flag and endonym).

## 8. Verification

Owed per slice and quoted with its output (`rtk proxy`); none of it was run for this plan.

```bash
pnpm --filter @lemnaria/web exec vitest run tests/i18n tests/translations   # S1, S2a, S2b, S3, S5
pnpm --filter @lemnaria/web exec vitest run tests/proxy.test.ts tests/proxy-offer-fallback.property.test.ts  # S4
pnpm --filter @lemnaria/web exec vitest run tests/staff/translations tests/translations  # S2a, S2b (census, two-language DOM)
pnpm typecheck                                                               # every slice; S2a, S2b and S5 also with the working-copy `en`
git diff --exit-code <base> -- apps/web/src/messages/ro.json apps/web/src/messages/ru.json \
  apps/web/src/messages/ro.d.json.ts apps/web/tests/i18n/golden-output-hashes.ts   # W6-6, every slice
pnpm --filter @lemnaria/web exec playwright test tests/e2e/locale-routing.qa.e2e.spec.ts  # S5
```

- S4's migration test runs on `lemn_conf_m21_test` only, after the owner approves the apply there.
- `pnpm check` and `pnpm ci:local` are owed at M21's close, as today.

## 9. Risks

- **R1. Lemnaria regression through negotiation** (§3.1). The mitigations are S4 before S5, and W6-7 as a property
  under three modes. A merge of S5 without S4 reintroduces it. S5's dispatch names S4's commit as its base.
- **R2. Draft quality and terminology.** Mitigated by the glossary first, the owner's reading list (Q4), and the
  reviewer's sample. Residual: staff screens ship as drafted.
- **R3. Romanian moving under the draft.** W7's fix rounds, and M23's 57 added and 21 changed keys. The re-diff at
  assembly makes it mechanical during W6. After W6, a reworded Romanian leaf leaves its English stale unless Q11 is
  yes.
- **R4. English longer than the Romanian on a tight label.** The checker warns; S7 captures; the pseudo-locale already
  stresses length.
- **R5. `otherLocaleOf` silently pairing a third language** if someone widens `PANEL_LOCALES` later without a rule.
  W6-8's runtime throw guards it.
- **R6. Parity collapsed into a three-way intersection** would drop the ro↔ru `few` comparisons silently. W6-2's
  must-not covers it.
- **R7. Month-first dates in English** [run]. Closed by S6.
- **R8. Romanian shown inside English pages** by created price-book rows and typed preset names. Accepted, as for
  Russian today. Panel translation of created rows waits for the later panel wave.
- **R9. ADR 0202 is Proposed and M23 is unmerged.** S4 is designed against `7c73940c`. If M23 changes the proxy before
  merging, S4's reading list is re-read at dispatch.
- **R10. The data migration's literal** (`slug = 'platform'`) needs the static allowlist, as `0057` did. A row
  filtered by the policy would update 0 rows silently, so the assertion is mandatory.
- **R11. Default flipped too early.** An `en` default before S5's code is live makes organization 1's settings
  unreadable (§3.4 step B). Hence a runbook step after the deploy, and the rollback order.
- **R12. A dormant `en.json` on `main` turns M23's merge red** until its 57 new keys have English (Q8).
- **R13. Organization 1 loses English during a settings outage** (W6-9b). Accepted as a degrade; the alternative is a
  fallback chosen by kind.
- **R14. A panel loop on `routing.locales` added later** would silently give the panel a third language. S2a's census
  test guards it.

## 10. Owner and coordinator questions (each with the default W6 proceeds on)

| # | Question, in plain words | Default | Blocks |
| --- | --- | --- | --- |
| **Q1** | **Who gets English?** Adding English to the platform would, by itself, offer it on Lemnaria too. A visitor whose phone is set to English would land on English pages, or, once M23 is in, on an error page. We recommend **English only on the consumer site (organization 1) for now**. Lemnaria keeps Romanian and Russian. The sign-up page lists English, so new manufacturers can tick it. The cost: English goes live only after M23's "languages per organization" is live. Until then it is built and switched off. On Lemnaria, the only visible change is that a typed `/en/...` address now forwards to the Romanian page instead of a not-found page | As recommended | S4, S5 (not S0–S3) |
| Q2 | On the consumer site, a visitor whose browser asks for none of the three languages: should they see **English** (recommended for a worldwide site) or Romanian (today's seed)? Romanian- and Russian-language browsers get their own language either way. If English, it is switched on by a runbook step **after** the English code is live (§3.4 step B) | English | Step B only |
| Q3 | **British or American English?** For example *hob, worktop, colour* or *stove, countertop, color* | British | S0's glossary |
| Q4 | **Who reads the English before the consumer site opens?** Recommended: the owner, or a reader he names, reads the customer screens, the PDF and the account e-mails. The consent and legal lines wait for the lawyer together with the Romanian ones (backlog 155). Staff screens ship as drafted | As recommended | Launch, not W6 |
| Q5 | **Which flag beside "English"?** (Asked with a picture.) The UK flag (recommended: Russian flies Russia's flag, the language's home), the US flag, or a neutral globe | UK flag | S5 (one component; replaceable) |
| Q6 | (Coordinator.) Editing English in the *Traduceri* screen waits for a later wave (M20 or after). Until then a developer corrects English in the file | Yes | None |
| Q7 | (Coordinator, to M23's session.) With no host source, and whenever an organization's settings cannot be read, offer the established `{ro, ru}`, never English, with no new read. This proposes amending ADR 0202 d1, which offers the whole platform list, and closes d2's known gap. Organization 1 loses English for the length of an outage | Yes | S4 |
| Q8 | (Coordinator.) If M21 is ready before M23 merges, M21 merges with S1–S3 dormant, and S4–S7 follow on their own branch. Cost: M23's merge must then draft English for its 57 new keys before its gate is green, and redraft its 21 changed leaves unchecked. The alternative: hold `en.json` back from M21's merge and land it with S5 | Yes, M21 merges with S1–S3 | Merge order |
| Q9 | Decor names in English (*Oak Bardolino Natural*, *Walnut*), translated as the Russian file does | Translate | S0's glossary |
| Q10 | Organization 1's `locales` gaining `en` (step A): a data migration (recommended: reproducible on every database, reviewed) or an owner-run statement. The default flip (step B) is a runbook step after the deploy either way | Migration | S4 |
| Q11 | (Coordinator.) Build the English source manifest (W6-5)? It catches Romanian reworded after English was drafted, but turns red on every pulled Romanian edit. Russian has no such guard | No | S3 |

**ADR work owed (scribe, after S5):**

- ADR 0095: English is the third locale, with the chain of d4 applied to English.
- ADR 0188: D11 and B2 departure for the panel; R3 stays two-language.
- ADR 0107: the English endonym and the flag of Q5.
- ADR 0202 d1 and d2: if Q7 is accepted (M23's record).
- Engineering-conventions *Localised copy* rule 4: `en.json` joins the set a new leaf touches. The manifest joins it
  too if Q11 is yes.
