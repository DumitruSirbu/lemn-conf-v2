# M23 W2 — Settings and languages (dispatch plan)

> **STATE 2026-12-23: BUILT, DATABASE CHECKS PENDING. Not closed, not done; do not archive.** Every slice (S1 to S8) is
> written, passed adversarial QA and review (logic, clean-code; a second review round after S5 and S7). Commits run from
> `b91709aa` to `d8b9b34d` on M23's local branch, among commits of other waves; nothing pushed [git: the branch's
> reflog]. The rest of this file is the dispatch plan as written; *As built* is §15.
> **Owed:** `0057` and its grant (slice I, not written); every live test (`migration-0057`, the store on Neon, the
> backup); the owner's override listing (§12 item 1); `pnpm check`, `pnpm ci:local`, a production build, e2e (the
> WhatsApp spec is "edited, not run"), the visual pass (2026-12-26: done but for the staff panel and signed-in pages). *(Mutation sweep, 2026-12-23: run, 184 planted faults with W3 and the restore step, 6 holes closed, `cbb730c7` [git: commit subject]; only two census-planting mutants that need a live edit are still owed.)* **Deploy order:** `0057`, its
> grant and Lemnaria's settings row first, then the code. Gate numbers: [`STATUS.md`](../STATUS.md), M23 row.
> **Reasons now recorded in [ADR 0202](../decisions/0202-an-organizations-languages-name-and-phone-come-from-its-own-settings-and-a-settings-row-that-cannot-be-read-enforces-no-language-and-hides-the-phone.md) (Proposed; the owner has not ruled).**
> **Open owner questions Qa, Qb, Qc (§15): recommended, built on, owner has not ruled.**

> **PLANNED 2026-12-23. Runs in parallel with [W3](M23-W3-platform-ceiling-plan.md)**, at the coordinating session's
> request. Parent: [M23](M23-organization-sign-up.md) §5.2, §5.6, §6 row W2, §7 W2-1 to W2-7. **This file also holds
> the joint part of both waves (§6): who owns which file, the seam slice P0, the integration slice I and the run
> order.** W3's plan links here and repeats none of it.
> **No database exists for M23** (`lemn_conf_m23_test` is proposed, the owner has not answered). `0057` and every live
> test are written and not run, so W2 ends as **"built, database checks pending"** (§12).
> **Tier: Full, with a mini-review after S4** (parent). The parent wins where this file disagrees, except where §15
> records a departure.

**Evidence tiers.** **[src]** read in this tree at `4bde7842` (W1 S3 committed; W1 S4, `proxy.ts`, not yet landed, so
every `proxy.ts` line is re-read at dispatch). **[doc]** a named record or report. **[inf]** the architect's reasoning,
with what would falsify it. Short paths: `PER` = `packages/persistence`, `WEB` = `apps/web/src`, `SRV` =
`apps/web/src/lib/server`, `WT` = `apps/web/tests`.

## 1. Goal

Each organization has an `organization_settings` row, and its languages are enforced. A page in a language the
organization does not offer redirects to its default language. Each language switcher lists only the organization's
languages, and a request body in another language is refused. The four interface strings that name "Lemnaria" name
the organization instead. Lemnaria's phone is shown only where its row says so. **Lemnaria sees no change (M-1).**

## 2. Scope

**In:** the settings store and its per-organization cached reader; the locale rule in `proxy.ts` with its backstops;
the three switchers and the locales accepted in request bodies; the brand and the three interface keys; the phone's four readers; the account-data file name; settings as a seventh table in the
price-dashboard backup; the frozen M18 table lists.

**Out**
- `0057`, its text and live tests, the grants and the census registrations. They are in the integration slice I (§6.3),
  written from §5.
- The 18 mail keys, account mail's locale fallback (`account-mail-messages.ts:272`) and W2-3's mail half: these move
  to W2b (§15).
- Any writer of settings. Provisioning (W4) inserts the row; M20 edits it.
- English. The platform's list stays `routing.locales` (`ro`, `ru`).

**Must not happen**
- Lemnaria's pages, links, phone, file names or rendered strings differ while `TRUSTED_HOST_SOURCE` is absent (M-1).
  D7 states the one exception, during a settings outage only.
- Lemnaria's phone, or the word "Lemnaria" from a message file, shown under another organization (M-3).
- A settings outage that answers `404`, redirects, or fails a page.
- A redirect loop, or a redirect that drops or changes query parameters.
- A cache entry for organization A answered to B; a shared slot that holds a promise, an error or a class instance.
- A second redirect as the backstop.
- Any code that checks a slug or an id to find Lemnaria (ADR 0197 d3).
- An edit to a file §6.1 gives to W3 or to I, or a write outside the W2 worktree.
- A database touched, or an environment variable set, changed or removed.

## 3. Facts the wave rests on

- **A layout sees neither path nor query, and the two `[locale]` route handlers skip layouts.** So the `307` belongs in
  `proxy.ts` ([report 02](../research/2026-12-platform/m23-w0/02-cloudflare-and-next-intl.md) §2b) [doc].
- **next-intl, narrowed before our redirect, turns `/ro/plain` into `/ru/ro/plain`** (report 02 §2a, measured) [doc].
- **Next re-serializes the query before the proxy sees it**: compare parsed parameters, not bytes (report 02 §2b) [doc].
- **The proxy and the pages share `globalThis`, not module scope** (report 02 §2e); `price-stores.ts:132-154` and W1's
  snapshot slot are the pattern [doc, src].
- **Every page that renders the phone sits under `app/[locale]/layout.tsx`.** `app/d/[id]` holds components only; its
  pages are `app/[locale]/d/[id]/**` [src].
- **`brand` is a message read at about 25 call sites** (`translate("brand")`), and `meta.title` and every `metaTitle`
  already take `{brand}` as an argument [src: grep, `i18n/content.ts`, `[locale]/layout.tsx:31`].
- **A published override whose `base` differs from the file text is stale and renders the file text**
  (`translations/text-overlay.ts`, `classifyEntry`) [src].
- **The privacy page is already a marked placeholder that prints `{brand}`** (`privacyNotice.badge` = "Pagină
  provizorie", `metaTitle` = "… — {brand}") [src]. So parent §9 Q8 needs no new string and no condition.
- **`organizations.display_name` is 'Lemnaria' for organization 2** (`0036:45`) and reaches the code as
  `Organization.displayName` on every resolved organization [src].
- **No `ro` fallback W2 could touch sends a visitor to a locale the organization does not serve for good.**
  `redirect-update-candidate.ts:33-35` falls back only for a locale outside `routing.locales`, and its callers are
  `[locale]` pages; any `/ro/…` it builds meets the proxy's `307`. `page-limit-page.ts:22`, `account-not-found.tsx:27-29`
  and `translation-requests.ts:239,278` only render text [src].
- **The two client pre-checks (`judge-registration.ts:44`, `contact-form-model.ts:459`) validate the page's own locale**,
  which is offered whenever the page rendered. The server checks (`register-account.ts:119`,
  `contact-production-ports.ts:96,151`) are the ones that refuse [src].
- **`account-shell.tsx` and `staff-shell.tsx` are client components** (`"use client"`), so they can read a client
  context [src].
- **The export route holds only an id**: `readOrganizationOrRefuse` answers `{organization: OrganizationId}`, and
  `export-account.ts` builds the response (`account-responses.ts:172-185`) [src].
- **Forty-one persistence test files read `TENANT_TABLES` or `PLATFORM_TABLES`**, about 30 of them offline, so the
  M18-era tests must be repointed to frozen lists before any table joins a live list [src: grep].

## 4. Decisions

| # | Decision | Why, and what was rejected |
| --- | --- | --- |
| D1 | **One row per organization, primary key `organization_id`, read by one statement through the scoped executor.** The store throws `OrganizationSettingsStoreError("no-row" \| "unreadable")`; it never answers null | A tenant store like the others (ADR 0197 d2). Rejected: a column on `organizations`, which `app_designs` cannot read under a tenant policy and W4's grants exclude |
| D2 | **The reader is per organization, plain data on `globalThis[Symbol.for("lemnaria.organizationSettingsSnapshot")]`.** 30 s lifetime; keys are ids the directory minted; a failed read is not kept; a newer read wins. It answers `{status:"read", settings}` or `{status:"unreadable"}`, and writes **one line per organization and cause for the life of the process** (a second outage in one process is silent) (`organization-settings-unreadable`, naming the organization, never a driver's text) | W1 D4's pattern. Without the line, a missing grant would hide Lemnaria's phone in production with no trace |
| D3 | **Deadlines.** Inside the proxy, the read shares the existing 300 ms pre-check budget with the directory (parent §5.2: one deadline for both). Elsewhere it has 1,000 ms, a named constant | 1,000 ms is the architect's figure [inf]; QA times it. Rejected: W1's 5,000 ms, because a page would wait that long only to show less |
| D4 | **Unreadable means: locales = `routing.locales` (nothing enforced), phone hidden.** A row is also unreadable when it holds no element of `routing.locales` after dropping the rest, or a `default_locale` outside what remains. **Where the layout or a handler resolves the organization to read settings, a directory outage (`isDirectoryOutage`) also counts as unreadable**; `notFound()`, `OrganizationSuspendedError` and an `unexpected-answer` are rethrown, as `i18n/request.ts` does | Parent §5.2 for locales; for the phone, D7. The layout must not turn a directory outage, which `i18n/request.ts` survives today (ADR 0188 R2), into a failed page |
| D5 | **The proxy owns the `307`.** It applies to every page path whose first segment is in `routing.locales` (not `/api`, `/internal`, cron) and goes to the same path and query in `default_locale`, built from `request.nextUrl.clone()`, with the page headers. Only then does next-intl run, with the organization's own list (one middleware per distinct list, kept in a map). With no host source the proxy resolves nothing and enforces nothing | Report 02 §2b. Narrowing next-intl also stops its alternates `Link` header advertising locales the organization does not offer |
| D6 | **The backstop is `notFound()`**, in `[locale]/layout.tsx` and in `visitor-resume.ts` (both `[locale]` handlers re-export it). It applies only when settings were read and the locale is not offered | Parent §5.2. Never a second redirect, because two processes with different snapshots could send a visitor back and forth |
| D7 | **The phone renders only where settings were read and `uses_deployment_shop_phone` is true.** One client context, provided by `[locale]/layout.tsx`, carries `{offeredLocales, defaultLocale, isShopPhoneShown}`; four places read the flag (S7) | Unreadable means hidden: this is an M-1 exception during an outage only, and M-3 outranks it, because "shown when unreadable" would show Lemnaria's number on another host. Rejected: a slug check (ADR 0197 d3) |
| D8 | **The brand is `Organization.displayName`**, placed as the deployed text of `brand` beneath the overlay (so a published override of `brand` still wins), ICU-escaped, by one function in `effective-messages.ts`. W2 applies it on the request path; W2b applies the same function on the mail path. `organization_settings.display_name` is created (ADR 0201 d2 grants it) but **read by nothing in M23** (open question Qa) | It is in every resolved organization and is 'Lemnaria' for organization 2 (`0036:45`). **Residual, outage-only:** when the directory fails, `i18n/request.ts` serves the files, so `brand` reads "Lemnaria" on any host, as it does today. Rejected: changing the about 25 `translate("brand")` sites |
| D9 | **Three interface keys take `{brand}`**: `submissionResult.whatsappMessageToShop`, `accountKitchens.hideBody`, `accountRegister.legal`. `brand` keeps its file text "Lemnaria" | §3: `brand` is substituted at load. The 18 mail keys go to W2b with their builders |
| D10 | **No stale override is rebased in code.** ADR 0188's stale rule stays, and a test pins what a stale override of one of the three keys renders (the new file text, with the brand). The owner lists Lemnaria's published overrides of the three keys **before S6 merges** (§12 item 1); a non-empty list is a stop, and its remedy is the owner re-publishing each one through the translations panel against the new file text on the day W2 deploys | Rejected: accepting a former `base` in `classifyEntry`, which changes a recorded rule and would still fail its placeholder check. This departs from W2-5 and W2 item 5 (§15) |
| D11 | **A body locale outside the organization's offered list is refused by the server exactly as an out-of-list locale is today** (same code, same shape), in `register-account.ts` and `contact-production-ports.ts`. Unreadable means `routing.locales`. The client pre-checks stay as they are (§3) | Parent §5.2. Nothing new for a client to tell apart |
| D12 | **The account-data file is `<slug>-account-data.json` on the server** (Lemnaria's stays `lemnaria-account-data.json`). `export-account.ts` reads the slug from `resolveRequestOrganization()`, which the snapshot answers with no query. The client fallback becomes `account-data.json` | The route holds only an id (§3), and widening `readOrganizationOrRefuse` would touch every route. The fallback is used only when the response has no `Content-Disposition`; a test proves every organization's response has one, so Lemnaria's download name does not change (M-1) |
| D14 | **Frozen lists.** `M18_TENANT_TABLES` (27) and `M18_PLATFORM_TABLES` (3) are frozen in a new `PER/tests/support/m18-tables.ts`. The live `TENANT_TABLES` and `PLATFORM_TABLES` stay in `tenant-tables.ts`, and S1 adds `organization_settings` to the live tenant list | M18-history tests describe M18's migrations and must not grow; rule tests must. W3's table joins the live platform list in I |

## 5. Migration `0057` (a specification; slice I writes the file)

Name: `0057_create_organization_settings.sql`. **Attended** (it changes row security, which the screen refuses);
appended to `ATTENDED_MIGRATIONS` in the same commit. Order in the file: create, seed, guard, enable, force, policy.

```sql
create table if not exists organization_settings (
  organization_id bigint not null primary key references organizations (id),
  locales text[] not null
    constraint organization_settings_locales_shape check (
      cardinality(locales) between 1 and 8
      and array_ndims(locales) = 1
      and array_position(locales, null) is null
      and array_to_string(locales, ',') ~ '^[a-z]{2}(,[a-z]{2})*$'
      and char_length(array_to_string(locales, ',')) = 3 * cardinality(locales) - 1),
  default_locale text not null,
  display_name text not null
    constraint organization_settings_display_name_length check (char_length(display_name) between 1 and 120),
  notification_address text
    constraint organization_settings_notification_address_length check (char_length(notification_address) between 3 and 254),
  uses_deployment_notification_address boolean not null default false,
  uses_deployment_shop_phone boolean not null default false,
  uses_deployment_origin boolean not null default false,
  constraint organization_settings_default_is_offered check (default_locale = any (locales))
);
select set_config('app.org_id', id::text, true) from organizations where slug = 'lemnaria';
insert into organization_settings (organization_id, locales, default_locale, display_name,
  uses_deployment_notification_address, uses_deployment_shop_phone, uses_deployment_origin)
select id, array['ro', 'ru'], 'ro', display_name, true, true, true from organizations where slug = 'lemnaria'
on conflict (organization_id) do nothing;
select set_config('app.org_id', id::text, true) from organizations where slug = 'platform';
insert into organization_settings (organization_id, locales, default_locale, display_name)
select id, array['ro', 'ru'], 'ro', display_name from organizations where slug = 'platform'
on conflict (organization_id) do nothing;
select set_config('app.org_id', '', true);
do $$ begin
  if exists (select 1 from pg_policy where polrelid = 'organization_settings'::regclass and polname <> 'organization_isolation') then
    raise exception '0057: organization_settings holds a policy other than organization_isolation';
  end if;
end $$;
alter table organization_settings enable row level security;
alter table organization_settings force row level security;
drop policy if exists organization_isolation on organization_settings;
create policy organization_isolation on organization_settings as permissive for all to public
  using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))
  with check (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint));
```

- **Why the context is set before each seed:** `migrate.test.ts` forgets every version from `0036` and re-applies them.
  On that re-run the table is already forced, and the policy's check comes before `on conflict`, so a seed without its
  own context fails `42501` for a role that row security binds; a role that bypasses it is not refused either way [inf; an
  owed check, §12]. Setting it locally makes the seeds a no-op on a re-run.
- **The guard before the policy** is the first half of `0054`'s own: a policy of another name on the table stops the file
  (a second permissive policy would widen what the canonical one allows). Unlike `0054`, the canonical policy is dropped and
  created again on every run, so it stays a top-level statement that W9-4's lexical check sees; the price is that **a re-run
  gives the policy a new oid** and that a Lemnaria row deleted in the meantime is **seeded again with its three flags
  true**. Of a re-run's statements only the policy's drop and create, and a seed whose row is gone, change anything.
- **Setting the three `uses_deployment_*` flags is the owner's alone:** no grant of `insert` or `update` to another role may
  include them, whether a table grant or a column list (`select` reads them, and must). The header of the file says so, and says what a missing table, grant or row does today: the shop's
  phone hidden, all mail stopped once W2b is in the build, and the nightly price-dashboard export failing (for every
  organization when the table or the grant is missing, for one when its row is).
- **Why `cardinality` and no null element:** `array_length('{}', 1)` is null, and a check that yields null passes. With
  no null element, `default_locale = any (locales)` is never null.
- Duplicate elements are not refused by the table (a check cannot hold a subquery). The store and the reader refuse them.
- The seeds find the two rows by the slugs `0036` gave them, so no numeric id appears in the file. W9-4 reads both
  inserts, and each names `organization_id`. The policy is top-level, so W9-4's lexical check sees it.
- `0057` is the first file after the seedless floor (`0036`) that inserts tenant rows. Each insert names its
  organization under that organization's context, so the floor stays `36`, and I corrects the comment in
  `ledger-forget-floor.ts`.
- **Grants (I's runbook section):** `grant select on organization_settings to app_designs;` and nothing else. W4 grants
  `app_provisioning` its insert (ADR 0201 d2); M20 grants an update.

**Preflight, owner, read-only, each database.** Expect two rows, then null:
`select id, slug from public.organizations where slug in ('lemnaria', 'platform') order by id;` and
`select to_regclass('public.organization_settings');`. Anything else means stop.

## 6. Joint part: ownership, seams, integration and run order (W2 and W3)

### 6.1 Who owns what

**Worktrees: W2 and W3 each get their own, cut from P0's commit on M23's branch** [inf, argued below]. The parent's rule
"one agent writes per tree at a time" (§6), the freeze rule (`agent-coordination.md`: while QA or review runs, nothing
else writes) and the shared `dist` of `@lemnaria/persistence` (web imports it through `exports "."` only) would
otherwise serialize the two waves completely. In separate trees, each wave freezes and builds only its own. Their files
are disjoint (below), so a merge conflict means an ownership breach and is a stop. A worktree has no `.env.*.local`,
which costs nothing here because no live test can run anyway.

| Owner | Files (production, then tests) |
| --- | --- |
| **W2** | `PER/src/organization-settings*.ts`, `neon-organization-settings-store.ts`, `fake-organization-settings-store.ts`, `organization-settings-exports.ts` (after P0), `price-dashboard-row-source.ts`, `price-dashboard-row-statements.ts`; `SRV/organization/organization-settings-{instance,reader}.ts`, `WEB/proxy.ts`, `WEB/organization/organization-presentation.tsx`, `WEB/app/[locale]/layout.tsx`, `SRV/visitor-resume.ts`, `WEB/i18n/{use-locale-menu,request,content}.ts`, `WEB/account/account-shell.tsx`, `WEB/staff/staff-shell.tsx`, `SRV/account/register-account.ts`, `SRV/contact/contact-production-ports.ts`, `SRV/account/export-account.ts`, `SRV/translations/effective-messages.ts`, `WEB/messages/{ro.json,ru.json,ro.d.json.ts}`, `WEB/shop/call-shop-link.tsx`, `WEB/done/send-on-whatsapp.tsx`, `WEB/contact/already-sent-view.tsx`, `SRV/account/account-responses.ts`, `WEB/account/send-account-request.ts`, `SRV/backup-price-dashboard.ts`; `docs/runbooks/design-db-restore.md`. Tests: `PER/tests/support/{tenant-tables,m18-tables,no-default-inserts,tenant-insert-probes,test-organizations}.ts` and the about 30 offline files S1 repoints; every new W2 test; `WT/support/organization-settings.setup.ts`, `WT/lib/server/organization-settings-census-entries.ts`, `WT/lib/server/organization-settings-log-entries.ts` (all after P0); `WT/app/organization-census-allowlist.ts` (only if S4's layout changes its census class); the existing tests of the files above |
| **W3** | Listed in [W3 §6](M23-W3-platform-ceiling-plan.md#6-slices) |
| **P0** (integration owner, first) | `PER/src/index.ts`, `apps/web/vitest.config.ts`, `WT/lib/server/module-state-census-entries.ts`, `WT/lib/server/log-organization-census-entries.ts`, and the six new seam files they point to (§6.2) |
| **I** (integration owner, last) | Everything in §6.3 |

**Within a lane** a file may pass from one slice to the next in order (one implementer per wave, per
`agent-coordination.md`). **Across lanes, never.**

### 6.2 P0 — seams (first; Light, QA plants)

Without these seams the waves are blocked or red for their whole length: web code could not import a new store, and
every existing mail test would meet a counter store with no fake. Each seam is one edit to a shared file plus two
near-empty files, one per wave.

| Shared file | P0's edit | New files (owner) |
| --- | --- | --- |
| `PER/src/index.ts` | `export * from "./organization-settings-exports.js";` and `export * from "./platform-rate-limit-exports.js";` | `organization-settings-exports.ts` (W2), `platform-rate-limit-exports.ts` (W3), each `export {};` |
| `apps/web/vitest.config.ts` | `setupFiles` gains `./tests/support/organization-settings.setup.ts` and `./tests/support/platform-ceiling.setup.ts`, after `vitest.setup.ts` | Those two (W2, W3), each `export {};` |
| `WT/lib/server/module-state-census-entries.ts` | `CENSUS_ENTRIES` spreads `ORGANIZATION_SETTINGS_STATE_ENTRIES` and `PLATFORM_CEILING_STATE_ENTRIES` | `organization-settings-census-entries.ts` (W2), `platform-ceiling-census-entries.ts` (W3), each an empty array |
| `WT/lib/server/log-organization-census-entries.ts` | `LOG_CLASSIFICATIONS` spreads `ORGANIZATION_SETTINGS_LOG_CLASSIFICATIONS` and `PLATFORM_CEILING_LOG_CLASSIFICATIONS` | `organization-settings-log-entries.ts` (W2), `platform-ceiling-log-entries.ts` (W3), each empty |

P0's criterion: with every seam empty, the persistence and web suites have the same outcome as before P0, file for
file. A planted entry in each seam reaches its census, and a planted export reaches `dist/index.d.ts`. Stop if the
linter or a test refuses `export *`. A grep of `eslint.config.mjs` found no rule naming it [src].

### 6.3 I — integration (last; one owner; Full with the security reviewer)

Runs on M23's branch after both lanes are merged (W3 first, then W2). The edits each wave needs:

| File | W2's edit | W3's edit |
| --- | --- | --- |
| `PER/src/migrations/0057_create_organization_settings.sql` (new) | This plan's §5, verbatim in substance | — |
| `PER/src/migrations/0058_create_platform_rate_limit_counters.sql` (new) | — | [W3 §5](M23-W3-platform-ceiling-plan.md#5-migration-0058-a-specification-slice-i-writes-the-file) |
| `PER/src/attended-migrations.ts`, `PER/tests/attended-pending-check.test.ts` (pins the eight files) | Append `0057_create_organization_settings.sql` to both | None (`0058` must clear the screen) |
| `docs/runbooks/m18-break-glass.md` | `organization_settings` is forced by `0057`, so the break-glass steps cover it; the 0054-only comparison in `m18-break-glass-runbook.test.ts` stays frozen (S1) | — |
| `PER/tests/migration-0057-text.test.ts`, `migration-0058-text.test.ts` (new) | Text; refused by the screen and listed; W9-4 finds nothing; both seeds name their organization; the context is set before each seed | Text; cleared by the screen and not listed; W9-4 finds nothing once listed |
| `PER/tests/migration-files.test.ts` | Version `57` and the file name | Version `58` and the file name |
| `PER/tests/migrate.test.ts` | `ALL_MIGRATION_FILE_NAMES` += `0057`; "followed only by 0056" becomes `0056`, `0057`, `0058`; `SEEDLESS_FILE_NAMES.slice(-2)` becomes `slice(-4)` | `0058` in the same three places |
| `PER/tests/later-migration-isolation.test.ts` | The title's "0056 alone" becomes "0056 to 0058" | — |
| `PER/tests/support/ledger-forget-floor.ts` | Comment: `0057` seeds two rows, each under its own context | — |
| `PER/tests/support/tenant-tables.ts`, `tenant-table-agreement.test.ts` | — (S1 already listed `organization_settings`) | `platform_rate_limit_counters` in live `PLATFORM_TABLES` and in the live-list control |
| `PER/tests/application-role-privileges.test.ts` | Exactly `SELECT` on `organization_settings`; no insert, update, delete, truncate, column privilege to `PUBLIC` or grant option | Exactly `SELECT, INSERT, UPDATE, DELETE` on `platform_rate_limit_counters`, nothing else |
| Live files (new) | `migration-0057.live.test.ts` (W2-6 refusals; re-apply is a no-op), `neon-organization-settings-store.live.test.ts` (the contract on Neon with F-1's two organizations), `organization-settings-backup.live.test.ts` (W2-7) | Listed in W3 §6 |
| `PER/tests/live-suite-census.test.ts` | One entry per W2 live file (gate, lock, reason, from W2's handoff) | One per W3 live file |
| `docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md` | Section `0057`: preflight (§5), apply, grant, verify | Section `0058` |
| `PER/src/index.ts` | Replace the `export *` with the explicit named list from `organization-settings-exports.ts`; delete that file | The same for `platform-rate-limit-exports.ts` |

**Added to I by S1's QA (2026-12-23; read in the code, not run).**

1. **Break-glass, High.** The runbook's generator compares the row-secured tables with `0054`'s 27 and prints `STOP:` when
   they differ, so after `0057` it stops on every database; its re-enable pastes only `0054`'s and `0055`'s text. The row
   above cannot hold as written. I adds `organization_settings` to the disable **and** the re-enable, and leaves it out of
   `set default 2`, which that table never had. Otherwise a round trip leaves the settings without row security. The
   `it.fails` test in `qa-m23-w2-s1-cleanup-readers-and-runbook.adversarial.test.ts` then goes red and becomes a plain one.
2. `qa-m18-w8b-guard-drift-and-break-glass.live.test.ts` carries the old counts (27, 54, 81, 28) and re-enables from
   `0054` only: re-check it with item 1.
3. `docs/runbooks/m18-deploy-order.md` says a new tenant table fails the test until it is classified. That is no longer true.
4. Until `0057` is applied to a test database, every live suite that uses the shared cleanup fails there.
5. Stale counts in text: `live-suite-census.test.ts` (28 and 27), `test-organization-cleanup.live.test.ts`, and the header of
   `rls-organization-isolation.application-role.test.ts`.
6. §5's `locales` check gained two lines after S2: without the last, one element `"ro,ru"` passes, because the joined text
   does; without `array_ndims`, a nested array passes, which the store cannot read. `migration-0057.live.test.ts` shows the table refusing both. Not run on Postgres.
7. **From W3-S1's QA.** The platform counter's statements are proved by their text only: the models agree with a wrong
   statement if both change. The live tests must show, on Postgres, the window check firing through `do update`, the lock
   order, concurrent counts, atomicity and the grants. `0058` must spell the check
   `platform_rate_limit_counters_window_is_not_empty`, asserted as a literal: the model imports the constant from `src`.
8. Before the live files are written, add `NeonPlatformRateLimitStore` (and `NeonOrganizationDirectory`, missing today) to
   `CONNECTION_OPENERS` in `live-suite-census-scanner.ts`. Without it a live file that builds the store escapes the census.
9. **From S8.** `OrganizationSettingsBackupRow` in `index.ts`'s price-dashboard types. **Deploy order:** `0057` and its
   grant first, then the code: before that the nightly price-dashboard backup fails for every organization, with a `503`
   and no new file. The runbook's settings restore step has never been run; drill it on the test database.
   `qa-m18-w8a-price-dashboard-job-counts.live.test.ts` lists six tables and must gain the settings.
10. **From W3-S3. Deploy order:** `0058` and its grant first, then the code. Before that every mail is sent uncounted, with
    an error line each, and the nightly prune answers `503`. Together with item 9: no W2 or W3 code is deployed before
    both migrations and both grants are applied and checked.
11. **From the logic review. The preflight counts organizations:** `select count(*) from organizations` must be 2.
    `0057` seeds only the two known ones, and an organization without a settings row makes its whole price-dashboard
    backup fail. The runbook must also say that a writer refuses duplicate languages, which the table accepts and the
    store does not read.
12. **Nothing blocks a deploy that lacks `0057` or `0058`** (read in the code, 2026-12-23; raised by the M18 session).
    `migrate:attended-pending-check` runs only in `deploy.yml`, which is `workflow_dispatch` only. Vercel's Git
    integration deploys a merge to `main`, and its build has no migration check. So the order is the owner's written step,
    before the merge: apply `0057` and `0058` from a named commit or tag of this branch, run both grants, read them back
    (tables, policy, two settings rows, Lemnaria's three flags true, the privileges), and only then merge. Merged first,
    the code goes live, stops every organization's mail once W2b is in, and hides the shop's phone.
    Applying first is safe for the code then running [read, not run]: both files only create new tables, M18's code at
    `fa02e61e` names neither, and `0057`'s foreign key takes a short lock on `organizations` that blocks writes, not
    reads. Both need M18's migrations in the ledger first. The break-glass runbook of M18 does not cover the new table
    (item 1), so I's version is the one to use from the apply on.

I's criteria: both suites green offline. W9-4 meets `0058` only in I, in the commit that lists the table. After I a
planted unlisted table still fails W9-4, and a planted settings statement without a predicate still fails the statement
rule. I adds no behaviour. Every live file it writes is run later (§12).

### 6.4 Run order (at most three agents at once)

Rules: one writer per worktree; QA and review freeze only their own worktree; **the two lanes' review rounds never
overlap**; QA gates the next slice of its lane.

| Step | Lane W2 (W2 worktree) | Lane W3 (W3 worktree) | Third agent |
| --- | --- | --- | --- |
| 0 | W1 closes (S4, QA, review, verify). Nothing of W2 or W3 is written during W1's freeze | — | — |
| 1 | — | — | P0, then P0's QA, in M23's tree; then both worktrees are cut from P0's commit |
| 2 | S1 | S1 | W2-S6 in its own worktree cut from P0 (files disjoint from S1 to S5) |
| 3 | QA S1 | QA S1 | QA S6, then S6 merged into lane W2 |
| 4 | S2 | S2 | — |
| 5 | QA S2 | QA S2 | W2-S8 in a worktree cut from W2's S2 |
| 6 | S3 | S3 | QA S8, then S8 merged into lane W2 |
| 7 | QA S3 | QA S3 | — |
| 8 | S4 | W3 review: logic + clean-code (2 agents) | — |
| 9 | QA S4 | W3 fixes, then re-run QA | — |
| 10 | W2 mini-review (S1 to S4, S6, S8): logic + clean-code (2) | Done: built, database checks pending | — |
| 11 | Fixes, then S5 | — | S7 in a worktree cut from S4's fixes (needs S4's context and S6's key) |
| 12 | QA S5 | — | QA S7, then S7 merged into lane W2 |
| 13 | W2 review round 2 (S5, S7): logic + clean-code (2), then fixes | — | — |
| 14 | Merge W3, then W2, into M23's branch; then I, QA of I, I's review (logic, clean-code, security: 3), fixes | | |

## 7. Slices

| Slice | Work | Production files | Tests to write or change | Reading |
| --- | --- | --- | --- | --- |
| **S1 Frozen lists** (Light; QA plants) | D14: freeze M18's lists, repoint the M18-history tests to them, add `organization_settings` to the live tenant list, and fix what that addition couples: the no-default probe, the insert probes, `ORGANIZATION_CLEANUP_TABLES` (delete order) | None | `PER/tests/support/{m18-tables,tenant-tables,no-default-inserts,tenant-insert-probes,test-organizations}.ts`; the 5 count-pinning tests (re-check A7) and every other offline reader of the lists (`m18-break-glass-runbook.test.ts`'s comparison with the tables `0054` forces is history), each classed as history (frozen) or rule (live) in the handoff | §4 D14; [re-check](../research/2026-12-platform/m23-w0/03-source-recheck-and-census.md) A6, A7; `PER/tests/support/{tenant-tables,later-migration-isolation,tenant-table-agreement}.ts`; ADR 0197 d1, d2, d9 |
| **S2 Settings store** | The interface, rules, statements, Neon store, fake and barrel; the shape rules of §5 refused in code first (ADR 0153's pattern) | `PER/src/organization-settings.ts`, `organization-settings-statements.ts`, `neon-organization-settings-store.ts`, `fake-organization-settings-store.ts`, `organization-settings-exports.ts` | New `PER/tests/support/organization-settings-store-contract.ts`, run on the fake and on the mocked Neon driver (`mocked-neon-query-driver.ts`), with F-1's two-organization case; a statement-text test; the statement, recorded through the recording executor, passes both readings of the statement rule (`organization-predicate-census.ts`, `qa-m18-w6a-scope-census.ts`) | §4 D1, D4; §5; M18 §5.2 (statement rule), §7 F-1; ADR 0197 d2; ADR 0153; `neon-rate-limit-store.ts` (shape); `organization-bound-positions.ts`; `statement-organization-rule.ts` |
| **S3 Reader and the proxy rule** | The store instance, the cached reader, and the locale rule with next-intl narrowed after it | `SRV/organization/organization-settings-instance.ts`, `SRV/organization/organization-settings-reader.ts`, `WEB/proxy.ts` | New reader test (two organizations, lifetime, deadline, plain data, unreadable rows); `WT/support/organization-settings.setup.ts` (a fake store per organization, Lemnaria's row for organization 2, reset per test); the state and log entries files; extend `proxy.test.ts` and `proxy-organization.test.ts`; keep `qa-m11-w3b-locale-query`, `proxy-escaped-locale` and `locale-routing.qa.e2e.spec.ts` green | §4 D2 to D5; parent §5.2; report 02 §2a, §2b, §2e; W1 plan D1, D4, D8; `proxy.ts` (whole, after W1 S4); `price-stores.ts:120-154`; `SRV/organization/snapshot-organization-directory.ts` |
| **S4 Context, backstops, switchers** (one file over the limit, declared; two are one-line consumers) | The presentation context provided by the layout; the `notFound()` backstops; each switcher lists the offered locales; D4's directory-failure rule in the layout | `WEB/organization/organization-presentation.tsx`, `WEB/app/[locale]/layout.tsx`, `SRV/visitor-resume.ts`, `WEB/i18n/use-locale-menu.ts`, `WEB/account/account-shell.tsx`, `WEB/staff/staff-shell.tsx` | The switcher property over the non-empty subsets of `routing.locales`, for all three; backstop tests for the layout and both handlers; the layout under a failing directory still renders; keep `locale-menu*.test.ts` and W1's census green | §4 D4, D6, D7; parent §5.2; report 02 §2b (handlers); `visitor-resume.ts:33-50`; ADR 0114 d4 |
| **S5 Body locales and the export name** | D11 at the two server checks; D12 | `SRV/account/register-account.ts`, `SRV/contact/contact-production-ports.ts`, `SRV/account/account-responses.ts`, `SRV/account/export-account.ts`, `WEB/account/send-account-request.ts` | For each check: an offered locale passes, a platform locale the organization does not offer is refused with today's shape, an unreadable reading passes both. The export header for every organization; Lemnaria's name unchanged | §4 D4, D11, D12; parent §5.2, §5.6; ADR 0157 d1 (judge first); ADR 0172 (registration); `export-account.ts`; `read-organization-or-refuse.ts` |
| **S6 Brand and the interface keys** | D8 on the request path; D9's three keys; S7's new key (§8) | `WEB/i18n/request.ts`, `SRV/translations/effective-messages.ts`, `WEB/i18n/content.ts`, `WEB/messages/ro.json`, `ru.json` (data; `ro.d.json.ts` mirrored by hand) | W2-5 and W2-8 (§10); `catalogue-parity.test.ts` and `golden-output.test.ts` green, **with no existing hash in `golden-output-hashes.ts` changed** (one entry added, for the new key, with its fixture count); a stale override of `accountRegister.legal` renders the new file text (D10); `qa-m18-w6b-request-config` green | §4 D8 to D10; §8; ADR 0095 d2; ADR 0188 (R2, stale rule); re-check B6; `engineering-conventions.md` §4 (strings); `text-overlay.ts` |
| **S7 Phone** | D7's four readers: the call link, the WhatsApp action, the already-sent view and the sent-kitchen note (the last takes `sentKitchenNote.bodyWithoutPhone`, a second new key) | `WEB/shop/call-shop-link.tsx`, `WEB/done/send-on-whatsapp.tsx` (its module-level address becomes computed), `WEB/contact/already-sent-view.tsx` | DOM tests: shown with the flag, hidden without it and when unreadable, the sentence without a number; `shop-phone.test.ts` and `qa-8m2-launch-gate` green | §4 D7; re-check B5; ADR 0163 d1 |
| **S8 Settings in the backup** | The seventh table of the price-dashboard export; its restore step in the runbook | `PER/src/price-dashboard-row-source.ts`, `price-dashboard-row-statements.ts`, `SRV/backup-price-dashboard.ts` (and the barrel line) | The export holds exactly one settings row for its organization (fake source); a statement-text test; the runbook's restore SQL names the organization (a runbook-text test) | Parent §6 W2 item 2; re-check A7 item 8; `backup-price-dashboard.ts:42-44,124-133`; `design-db-restore.md`; `price-dashboard-export-columns.ts` |

**Per slice: what must not happen, and the intent to state in the dispatch**

| Slice | Must not | Governing intent |
| --- | --- | --- |
| S1 | Weaken any assertion; move a history test onto the live list or a rule test onto the frozen one | M18's tests describe M18; rule tests cover every table, present and future |
| S2 | Answer null; omit the organization predicate; return another organization's row | One organization's settings, read under its own context (ADR 0197 d2) |
| S3 | Redirect when settings are unreadable or there is no host source; narrow next-intl before the redirect; log a host; import persistence statically into the proxy | Languages are enforced from the organization's own row, and an outage enforces nothing (parent §5.2) |
| S4 | Redirect as the backstop; list a locale the organization does not offer | The proxy is the early answer and the page the real check, never two redirects (W1's intent) |
| S5 | Invent a refusal shape; refuse a body when settings are unreadable; change Lemnaria's file name | A body cannot choose a language the organization does not serve |
| S6 | Change an existing golden hash; change `brand`'s file text; let a display name be parsed as ICU | Lemnaria reads the same words, and nobody else reads "Lemnaria" (M-1, M-3) |
| S7 | Find Lemnaria by slug or id; show the number when unreadable | Lemnaria's phone is Lemnaria's (M-3) |
| S8 | Back up another organization's row; change the six existing tables' rows | A restore of one organization brings its settings and nothing else |

## 8. User-visible strings (S6; `ro.json`, `ru.json` and `ro.d.json.ts` in one commit)

**Changed: "Lemnaria" becomes `{brand}`, nothing else.** For Lemnaria the rendered Romanian is byte-identical.
- `submissionResult.whatsappMessageToShop` — ro "…din configuratorul {brand}, cererea {reference}: {link}"; ru
  "…из конфигуратора {brand}, заявка {reference}: {link}".
- `accountKitchens.hideBody` — ro "…echipa {brand} o vede în continuare…"; ru "…команда {brand} по-прежнему видит её…".
- `accountRegister.legal` — ro "Personalul {brand} poate vedea bucătăriile salvate în cont."; ru "Сотрудники {brand}
  могут видеть кухни, сохранённые в аккаунте."

**New: one key.** `submissionResult.alreadySentAdviceWithoutPhone`, shown where the phone is not.
- ro, **proposed for the owner's correction:** "Ai greșit ceva în cerere? Spune-ne când te contactăm."
- ru, **drafted, not approved (ADR 0095 d2; `engineering-conventions.md` §4):** "Нужно что-то исправить в заявке?
  Скажи нам, когда мы свяжемся с тобой."

**New: a second key, the same phrase.** `sentKitchenNote.bodyWithoutPhone`, the note above the price of a kitchen already
sent, shown where the phone is not (`price/sent-kitchen-note.tsx`). Only the telephone clause of `sentKitchenNote.body`
is replaced, by the phrase above, so the owner rules on one phrase.
- ro, **proposed for the owner's correction:** "Ai trimis deja această bucătărie. Modificările se văd și la noi, dar
  spune-ne când te contactăm dacă e ceva important."
- ru, **drafted, not approved (ADR 0095 d2; `engineering-conventions.md` §4):** "Эта кухня уже отправлена нам. Изменения
  мы тоже видим, но если что-то важно, скажи нам, когда мы свяжемся с тобой."

**Not changed:** `brand` (its file text stays "Lemnaria"; D8 substitutes it at load); the privacy page (§3, Q8); the 18
mail keys (W2b). Whether an arbitrary company name reads correctly inside these sentences in Romanian and Russian is
[inf] and is the translator's to confirm (re-check B6). **Every Russian line above is a draft awaiting the owner's
sign-off. Nothing marks it approved.**

## 9. QA counterexamples, with the expected answer

| Slice | Try | Expected |
| --- | --- | --- |
| S1 | A planted 29th table in the live list | Every rule test goes red; no history test does |
| S1 | `organization_settings` removed from the live list | The statement census stops checking S2's statement, and a test says so |
| S2 | `locales` `{}`, `{null}`, `{ro,ro}`, `{RO}`, `{ro,xx}`; default `ru` with `{ro}` | The fake refuses `{}`, `{null}` and `{RO}` as the table would, and duplicates too; `{ro,xx}` is a valid row and the reader drops `xx`; the default is refused |
| S2 | Organizations A and B, each with a row | Each store reads only its own; B's store never returns A's row |
| S3 | `{ru}`: `/ro/plain?a=1&a=2&b=%20x` | `307` to `/ru/plain`, with parsed parameters equal, the repeated one included |
| S3 | `{ru}`: `/`, with cookie `ro` and `Accept-Language: ro` | Ends on `/ru` in at most two redirects |
| S3 | `{ru}`: `/ro/account/login`, `/ro/staff/kitchens`, `/ro/privacy-notice` | `307` to `/ru/…` (not only `isCustomerPath`) |
| S3 | `{ru}`: `/ru/ro/plain`; `/api/presets`; `/internal/scene-shot`; `/api/cron/prune-rate-limits` | Untouched |
| S3 | `{ro,ru}`: `/ro` and `/ru` | Both served |
| S3 | Settings unreadable; slower than 300 ms; no row; a row `{en}`; a row with default outside its list | `/ro` served, no redirect, no `404` |
| S3 | No `TRUSTED_HOST_SOURCE` | No settings read in the proxy, nothing redirects |
| S3 | A's settings cached, then a request on B's host | B's own read; A's entry is never answered for B |
| S3 | The read rejects, then 10 requests | Not cached; the next request reads again |
| S3 | The clock steps back an hour | A fresh read, not an hour of the old one |
| S4 | `{ru}`, the proxy failed open, `/ro/configurator/room` | `notFound()`; no redirect |
| S4 | `{ru}`, `/ro` reaching `visitor-resume` | `notFound()` |
| S4 | Each switcher under `{ro}`, `{ru}`, `{ro,ru}`, unreadable | Exactly that list; unreadable shows `ro`, `ru` |
| S4 | The directory throws its failure while the layout reads settings; the host is suspended; the host is unmapped | The page renders with the files' words and nothing enforced; the suspension error propagates; `notFound()` |
| S5 | Registration and contact with body locale `ro` under `{ru}` | Refused, with today's out-of-list shape |
| S5 | The export on organizations 2 and 3 | `lemnaria-account-data.json`; `<slug-of-3>-account-data.json` |
| S6 | Display names `Acme`, `A{b}c`, `It's`, `<b>x</b>`, `#1 {n, plural, other {#}}`, 120 Cyrillic letters | `translate("brand")` returns each exactly; the three keys contain it and no "Lemnaria" |
| S6 | Organization 2 with no host source | No existing golden hash changes; one entry is added, for the new key |
| S6 | A published override of `brand` under organization 2 | The override shows, not the display name |
| S6 | A published override of `accountRegister.legal` whose base is the old text | Stale: the new file text renders, with the brand (D10) |
| S7 | Organization 2 with the flag; organization 3 without; organization 2 unreadable | Link, WhatsApp and number shown; none; none (D7) |
| S8 | A backup of organization 3 while organization 2 has a row | Only 3's row is in 3's file |

## 10. Acceptance criteria and their tests

| Criterion | Proved by |
| --- | --- |
| W2-1 Enabled, forced, one canonical policy; F-1 on fake and Neon | S2's contract (fake, mocked driver); **owed**: I's live files |
| W2-2 Redirects, parameters, `/`, switchers, outage | S3's proxy tests, S4's switcher property, S3's unreadable cases |
| W2-3 (design half) A design opens under a dropped stored locale | S3: `/ro/d/<id>` under `{ru}` redirects and the design page renders. Mail half: W2b (§15) |
| W2-5 Lemnaria's strings unchanged, with an override in place; no "Lemnaria" elsewhere | S6: no existing golden hash changed; an override of `brand` under organization 2 still applies; the four strings under organization 3. An override of the three changed keys is stale by design (D10, §15), and §12 item 1 proves there is none |
| W2-6 The table refuses empty `locales` and a default outside them | S2's fake refusal (offline); **owed**: `migration-0057.live.test.ts` |
| W2-7 Backup and restore of one organization's settings | S8 offline; **owed**: `organization-settings-backup.live.test.ts` and a runbook restore on the test database |
| W2-8 (this plan) A display name is never parsed as ICU | S6's property over arbitrary text of 1 to 120 characters |
| W2-9 (this plan) The phone only where the flag is read true | S7's DOM tests, D7's three cases |
| W2-11 (this plan) A directory outage fails no page | S4's layout test under a failing directory |
| W2-10 (this plan) Lemnaria's export file name unchanged | S5's header test, all organizations |
| M-1 (W2's part) | The named tests above; **owed**: Lemnaria's e2e with no host source on M23's dev database |

**Contract changes, not regressions:** `CallShopLink` without the context now renders nothing; tests that rendered it
bare get the context. Any other existing test that turns red is a finding.

## 11. QA and reviewers: Reading

- **QA:** this file §2, §4, §9; parent §2 *Must not happen*, §5.2, §7 W2; ADR 0197 d2, d3, d6; ADR 0151 (test
  organizations are 3 or more); `engineering-conventions.md`, *Coverage an adversarial pass owes*; report 02 §2.
- **Logic reviewer:** §4, §5, §8; parent §5.2, §5.6; ADR 0095 d2, 0188, 0163 d1; report 02 §2b; re-check B5, B6; the diff.
- **Clean-code reviewer:** `engineering-conventions.md`; the diff.
- **I's security reviewer:** §5, §6.3; ADR 0197 d2, d9, d11; M18 W8b; the grants runbook; the diff. Ask first: can a
  seed, a grant or a policy give one organization another's row, or a role a column it should not have?

**Governing intent, to paste into each dispatch.** *An organization's languages, words and phone come from its own row,
read under its own context. When that row cannot be read, nothing is enforced and nothing of Lemnaria's is shown to
anyone else. Lemnaria, with no host source, sees exactly what it saw before.*

## 12. Verification, owed checks, commits

1. **Before S6 merges into lane W2** (owner, read-only, on every environment that has published texts, production
   included): list Lemnaria's published overrides of the three keys of §8 in the newest `translation_versions` row of
   organization 2 (`texts` paths `submissionResult.whatsappMessageToShop`, `accountKitchens.hideBody`,
   `accountRegister.legal`, in `ro` and `ru`). Empty means go on. Non-empty means stop (D10).
   **Also list `brand`** (S6's QA): the three sentences used to spell "Lemnaria" and now follow a published `brand`, so
   an override of it would change them. And check that organization 2's `display_name` is exactly `Lemnaria`: it is what
   every `{brand}` now reads.
2. Per slice: paired tests and the affected suites (`cd <package> && pnpm exec vitest run <files>`), run by the
   coordinator and quoted; `apps/web` `tsc --noEmit` after S6 (the declaration file). **Persistence suite runs are
   serialized across lanes** (`agent-coordination.md`: one persistence suite at a time), so the persistence QA of steps
   3 and 5 of §6.4 alternates between lanes. Web suites in the two worktrees may overlap [inf: the rule names the
   persistence and e2e suites and `ci:local`, not the web unit suite].
3. At the close of lane W2: `pnpm check` in the W2 worktree, quoted. Persistence live files skip: no database.
4. **Owed database checks** (after I, on `lemn_conf_m23_test` once the owner creates it; `TEST_DATABASE_URL` set only
   in the shell of that run, never printed; the guard's line naming the database is quoted):
   1. Preflight §5 (owner, read-only).
   2. Apply `0056` then `0057` (attended; per I's runbook section), then the grant.
   3. `cd packages/persistence && pnpm exec vitest run tests/migration-0057.live.test.ts tests/neon-organization-settings-store.live.test.ts tests/organization-settings-backup.live.test.ts tests/application-role-privileges.test.ts`
   4. `… vitest run tests/rls-isolation-property.application-role.test.ts tests/rls-organization-isolation.application-role.test.ts tests/no-default.live.test.ts tests/migration-0054-catalogue.live.test.ts` (now covering `organization_settings`; the last runs the table-list agreement on the live catalogue)
   5. `… vitest run tests/migrate.test.ts` (the forget from `0036` re-applies `0057` as a no-op, §5)
   6. Lemnaria's e2e on M23's dev database, with no host source (M-1). One spec was edited, because the message now takes the brand as an argument:
      `qa-8m-whatsapp.adversarial.e2e.spec.ts`, not run yet.
   7. One production build against the test database with `TRUSTED_HOST_SOURCE=host` in that shell only: a test
      organization (id 3 or more) with `{ru}` redirects `/ro/…` and serves `/ru/…`.
5. Commits: P0; then per slice, migration-free; then review fixes. I's migrations never share a commit with web code.

## 13. Stop conditions

- A merge between lanes conflicts, or a slice needs a file §6.1 gives to W3 or I.
- `export *` is refused by the linter or a test (P0).
- An S1 test cannot be classed as history or rule without weakening it.
- An existing golden hash changes (S6), or a display name can only be made safe by changing `brand`'s file text.
- The override listing (§12 item 1) is non-empty.
- `0057` is refused by W9-4, or its re-apply is not a no-op (I).
- The proxy needs a static import of persistence, or more than its 300 ms budget, to read settings.
- A slice needs a sixth production file (S4 is declared at six).

## 14. Risks

| Risk | Mitigation |
| --- | --- |
| Code deploys before `0057` or its grant: every read is unreadable and Lemnaria's phone is hidden | Deploy order in I's runbook (migration and grant before code); D7 keeps M-3 |
| A proxy and a page hold different settings for up to 30 s, so a page shows `404` for a just-changed language | Accepted (parent §5.2); never a loop, because only the proxy redirects |
| Two worktrees drift from M23's branch | Both cut from P0; the brief opens with `git log --oneline -1`; merges run W3 then W2, and a conflict is a stop |
| The third-agent worktrees (S6, S7, S8) lag lane W2 | Each is merged before the next slice that needs it (§6.4) |
| Russian or Romanian with an arbitrary company name reads badly | Translator check owed (§8); the owner sees every changed sentence |

## 15. Where this plan departs from the parent

- **`0057`, its tests and the grants are written by I, not by W2** (§6.3). Otherwise every migration-list, census and
  W9-4 test sits red in a wave for its whole length.
- **A seam slice P0 comes first** (§6.2). The parent's "done last" cannot hold for `index.ts`, the test setup or the
  state census without blocking or reddening both waves.
- **W2 and W3 run in parallel; parent §6 ordered W2 → W2b → W3.** W2b stays after both and after I.
- **W2-3's mail half, the 18 mail keys and `account-mail-messages.ts:272` move to W2b**, where the mail builders are.
  W2-3 keeps its ID; W2 proves its design half.
- **The brand comes from `organizations.display_name`** (D8), not from `organization_settings.display_name`.
- **The brand is put in after the overlay is merged, not beneath it** (D8, S6). The result is the same: an override of
  `brand` that applies still wins, and a stale one shows the organization's name.
- **With no host source the proxy enforces no language, but the layout does.** A fallback organization that offered fewer
  languages than the platform would answer `404` where the proxy should redirect. Harmless while `0057` seeds Lemnaria
  with both; anyone who narrows that row must set a host source first.
- **Q8 needs no new string** (§3); the parent and §5.6 assumed it did.
- **No `ro` fallback changes, and the two client pre-checks stay** (§3). The parent listed `judge-registration.ts`,
  `contact-form-model.ts` and the fallbacks; the server checks and the proxy's `307` cover them.
- **No stale override is rebased** (D10). This departs from W2 item 5 ("the rebased overrides") and narrows W2-5: an
  override of a changed key goes stale, and the owner's listing before S6 (§12 item 1) must show there is none.
- **The phone is hidden when settings are unreadable** (D7): an outage-only exception to M-1 the parent did not state.

**As built (S5, S7 and the review fixes):**

- **The sent-kitchen note is a fourth reader of the phone flag**, beside the call link, the WhatsApp action and the
  already-sent view. It needs a second new key, `sentKitchenNote.bodyWithoutPhone`, and no golden hash changes.
- **A slug outside the table's alphabet gives the bare file name.** The export is named `<slug>-account-data.json` only
  for `^[a-z0-9-]{1,63}$`; any other slug gives `account-data.json`, the name the client falls back to. The route
  resolves the organization once and carries its slug to the export; the directory is not asked a second time.
- **Settings are read only for an admitted, well-formed body.** A contact request that the every-request bucket refuses,
  or whose text does not parse, reads none; a body refused for its language reads no price book. A settings fault
  refuses nothing: the platform's languages judge the body.
  *Dated note, 2026-12-23 (W2b review fixes, QA `1ba7bc8d`; accepted, owner has not ruled):* one case is now written
  down. When the organization's name is refused as a sender's, its mail identity is not resolved, so the request is
  judged by the presentation's reader, which waits 1,000 ms. If the settings are slower than that, the platform's
  languages judge the body: one row is stored and nothing is mailed (the refused name has no recipient)
  [src: `contact-production-ports.ts:206-220`]. See W2b plan §18.
- **A retry of a stored contact request after its language was dropped is refused**, as ADR 0157 d2 and d3 refuse a
  retry across a change of book: the language is judged before the store is asked, so the stored request is not
  answered again.
- **A slot that throws is its own cause**, `slot-unreadable`, so that it does not use up the once-per-process line of a
  real `store-unavailable`.

**Open questions (recommended, built on, owner has not ruled):** Qa, which display name is authoritative once M20 can
edit one; Qb, the Romanian of §8's new key; Qc, D7's outage exception. Parent §9 Q8 is now answered by §3. Parent Q1
(`lemn_conf_m23_test`) is unanswered and blocks every owed check.
