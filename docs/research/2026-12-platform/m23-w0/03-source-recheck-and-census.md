# M23 source re-check at `2bdb50af`

Read-only. `git log --oneline -1` = `2bdb50af`. No test, build, database or network was used. All claims are about `2bdb50af`.
HEAD moved during the check, to `4cb7473e` ("M23 W5-0"), which touches only `packages/configurator-domain`. So W5 item 1's pure subdomain rules and reserved list now exist; its availability endpoint does not. `docs/research/2026-12-platform/m23-w0/` holds unrun draft W0 probes by another agent; I read them only to see what they cover (A5).
Evidence tier: **[S]** source-verified at this commit, **[D]** doc-quoted, **[I]** inference. Paths are repo-relative. `WEB` = `apps/web/src`, `SRV` = `apps/web/src/lib/server`, `PER` = `packages/persistence`.

## 0. Corrections that change the design or the wave order

1. **The staff digest leaks on the first new organization.** It runs for every manufacturer row of any status and mails the one `LEAD_NOTIFICATION_ADDRESS` with `LEMNARIA_PUBLIC_ORIGIN` links. The plan never mentions it. Per-organization digest recipient and origin must land before W4. [S, D]
2. **`seedPriceBookStatement` UPDATEs `price_book_draft`.** It cannot run under §5.4's grants. Provisioning needs its own INSERT-only statements. [S]
3. **The sign-up host answers 404 through `i18n/request.ts`,** even with its own root layout: every message load resolves the organization. [S]
4. **The locale 307 cannot live in the `[locale]` layout.** Layouts receive neither path nor query. It belongs in `proxy.ts` or in each page. [D: installed Next docs; I for the fix]
5. **Turning "Lemnaria" into an ICU argument reverts any published override of those 22 keys** to the file text. [S for the rule; whether such overrides exist is unknown]
6. **Mail has three sending paths, not one queue.** W2 is already full, so split a W2b for mail; run W2, W2b and W3 in series, all before W4. [S; split is a proposal]
7. **Suspension answers 404 today, not 503,** and the resolver has no outcome that could say 503. [S]
8. **The provisioning batch cannot branch on the sign-up row,** and the executor has no `transaction()`. [S; fix I]
9. **An expired sign-up keeps its slug** under a partial unique index "among unconsumed rows": an index predicate cannot use `now()`. [I]
10. **W1-6 cannot be met in W1.** It needs W3's platform counter table and W4's provisioning (its third need, the subdomain rules, landed in `4cb7473e`). Move it to W4. [D]

---

# Part A

## A1. Rows of §3

| Row | Verdict | Now at | Correction |
| --- | --- | --- | --- |
| Organizations | holds | `PER/src/migrations/0036_create_organizations.sql` | None. The slug check admits up to 63 characters, so 3-40 is the sign-up rule's own [S] |
| Directory | moved, grown | `PER/src/organization-directory.ts:84-89`, `isStoredHostShape` `:125` | Interface now also has `listOrganizations(filter)`. No method lists domains or reads a canonical host; W1's snapshot and §5.6's origin both need one [S] |
| Executor | moved | `PER/src/scoped-executor.ts:152`, `:222`, `:233` | See A5 [S] |
| Resolver: "No route calls it yet" | **wrong** | `SRV/organization/request-organization.ts:25` | Wired through M18. See A2. Cache figures hold: `HOST_ANSWER_TTL_MS = 30_000` (`host-resolution-cache.ts:8`), `MAX_CACHED_HOSTS = 500` (`:11`) [S] |
| Accounts | holds | `0012_create_accounts.sql:30-33`, role `:90-91`; runbook promote step near `:707` | E-mail uniqueness landed: `0044:6` added the per-organization key, `0048:7` dropped the global one [S] |
| Capabilities: "14" | **wrong** | `packages/configurator-domain/src/account/capabilities.ts:8-22` | **15.** `user.manage` (`:19`) is still used by no `apps/web/src` file, only by two tests [S] |
| Registration | holds, line moved | `SRV/account/register-account.ts:83`; challenge `account-request.ts:91` (was 94); `password-hash.ts:75` | Update the line [S] |
| Turnstile | moved | `SRV/account/turnstile-verification.ts:210-218` (was 204-210), compared at `:158` | No test in `apps/web/tests` names the expected hostname (B4) [S] |
| Links in mail | holds, incomplete | `SRV/public-origin.ts:72` | `PublicOrigin` is a branded type (`:22`), not a class; `readPublicOrigin` is its only maker. "Per-organization constructor" means a second maker [S] |
| Mail | holds, incomplete | `SRV/mail/mail-configuration.ts:10,51,59-66` | All three mail variables are required together, so **account mail also stops** if `LEAD_NOTIFICATION_ADDRESS` is unset [S] |
| Shop phone | holds | `WEB/shop/shop-phone.ts:8` | See B5 for the use the plan misses [S] |
| Locales | holds | `WEB/i18n/routing.ts` | None [S] |
| Singletons | holds | all six line references are right | Keys: A4. The row calls six seeds "singletons"; five are [S] |
| Price-book seed | moved | `PER/src/price-book-statements.ts:404-442` (was 385-419); `seed-price-book.ts` | A3. The command now takes `<environment> <organization-slug> <owner-account-id>` [S] |
| No price book | moved | `SRV/active-price-book.ts:82,84,86` (was 42-60) | Update the line [S] |
| Rate limits | already built | `keyOf` `SRV/rate-limit/enforce-rate-limit.ts:173`; `effectiveFigureOf` `limit-policy.ts:1024` | "After M18 W1b" is now true. Still no platform bucket [S] |
| Mockup | holds | `docs/design/mockups/platform/Main.dc.html` | Text confirmed: company name, address, "Country", "Price currency", three languages, "Where you install", terms and DPA, "14 days free". Also "Step 1 of 4", which the plan omits [S] |
| `PRODUCT_REQUIREMENTS.md` silent | holds | grep for organization, tenant, platform: 0 lines [S] | None |

## A2. Question 1: what of W1 is already shipped

| W1 item | State | Evidence |
| --- | --- | --- |
| (1) Directory snapshot, `invalidate` | **Not built** | The cache is per host, FIFO, 30 s, 500 entries, no deadline, no `invalidate` [S] |
| (2) Every-route census | **Not built; a partial one exists** | `apps/web/tests/app/api/qa-m18-w1b-route-census.adversarial.test.ts` drives every `route.ts` under unmapped, misconfigured and rejecting resolvers. It covers no page, has no allowlist, and does not fail a route that never resolves [S]. Backlog 388, 2026-12-14: "The every-route resolver census and the directory snapshot are **not** done." [D] |
| (3) Backlog 384 checks | **Not built, partly redundant** | `0036` already refuses upper case, a port and a trailing dot. New: the alphabet (space, `/`, `@`, newline, non-ASCII) and `id >= 1` [S] |
| (4) Suspension 503 | **Not built; today 404** | `organization-of-request.ts:21,74-79`: any status but `active` becomes `NOT_FOUND` [S] |
| (5) Runbook mapping Lemnaria's hosts | **Not built** | A grep of `docs/runbooks` for `insert into organization_domains` returns nothing [S] |
| W1-5 cron exemption | **Already built** (M18 W7) | `WEB/proxy.ts:148`, `isCronPath` `:161-170`; test `apps/web/tests/qa-m18-w7-cron-host-exemption.adversarial.test.ts` [S] |
| W1-5 unmapped host 404 from the proxy | **Already built** | `proxy.ts:190-205` [S] |

**Where the resolver is called.** `resolveRequestOrganization` is called directly by the pages `configurator/room`, `d/[id]`, `d/[id]/{contact,done,review}`, `s/[token]`, by `api/contact-submissions/route.ts`, and by `i18n/request.ts:53-64`. The rest go through helpers: `design-route-organization.ts`, `account/route-organization.ts`, `signed-in-page.ts`, `price-stores-of-request.ts`, `read-organization-or-refuse.ts`. [S]

**Reachability.** I walked static imports from every `page.tsx` (43), `route.ts` (71), `layout.tsx` (2) and `not-found.tsx` (1). 94 of 117 reach `request-organization.ts`; 23 do not. Reaching a module is not proof of calling it. The 23, which W1's allowlist must judge:
- `[locale]`: `[...unmatched]`, `layout`, `configurator/contact`, `privacy-notice`, `account/[[...unmatched]]`, `account/not-found`, `account/{confirm-email,forgot-password,login,register,reset-password,revert-email,verify-email}`. These resolve only indirectly, when `i18n/request.ts` loads messages.
- `api/[...unmatched]` and the five `api/cron/*` routes.
- `internal/{[...unmatched],layout,mirror-shot,scene-shot}`.

**Suspension needs a new outcome.** `RequestOrganization` (`organization-of-request.ts:31-37`) is `resolved | not-found | misconfigured`. W1-4 needs a fourth member and handling in the proxy, the route helper, and pages. A page's `notFound()` cannot send 503, so the proxy is the natural place [I]. But the proxy checks the host only when a host source is set (`:146-150`). On production, which keeps the fallback, routes and pages would still refuse a suspended organization with 404 through the resolver; what the proxy could not give there is the 503 with `noindex` [I]. The plan refuses staff sign-in; backlog 348 says "staff keep read-only and billing access" [D]. Record that difference.

**Backlog, current text** (`docs/backlog/open.md`) [D]

| Entry | What matters for M23 |
| --- | --- |
| 384 `:136` | Open. Checks to add, and "the writer validates with `isStoredHostShape`". §5.4 omits the writer half |
| 388 `:111` | Now **five gates**. (1) snapshot and census, open. (2) no second reachable organization before W4b and `0048`: landed on the M18 branch. (3) the proxy pre-check "resolves the host with no deadline": open, not in W1; `organization-of-failed-request.ts` "closes with its bound". (4) "no second manufacturer row in any environment — suspended or unmapped included — before per-organization digest recipients": open, **not in the plan**. (5) W4b and W6b merged; the coordinator verifies |
| 380 `:154` | Unchanged |
| 343 `:310` | Also asks for "trial state; share link and QR code", and "a default price book copied" (the plan uses a template, §9 Q5) |
| 344 `:306` | Also asks for a Public Suffix List entry for the apex; not in the plan |
| 346 `:298` | Names the Turnstile hostname at `:203`; now `:210-218` |
| 347 `:294` | Unchanged; M20 W6 |
| 348 `:288` | See above. Also wants resumable per-organization jobs |
| 349 `:282` | Ceiling covers mail, preset creation, mint, save and sign-up. Also day windows per organization (Chisinau today) |
| 350 `:278` | One sender with a DPA, "Blocked by OD-3". W5 item 5 depends on the same identity work |
| 391 `:99` | One bad `kind` row fails `listOrganizations` for every organization. Matters once M23 writes rows |
| 392 `:95` | Digest route has no `maxDuration`; owner "before the second manufacturer". **Belongs before W4** |
| 393 `:91` | A pre-M18 flat backup is accepted for organization 2 whatever it holds |
| 396 `:79` | 18 staff routes re-resolve on the failure line; "before a second organization has staff". W4 creates that staff |
| 397 `:69` | Test marker sweep is not run-scoped; M23's live tests inherit it |
| 401 `:53` | Staff census covers pages, not `api/staff/**/route.ts`. Feed W1's census |
| 402 `:49` | W9-4 is lexical: it does not see `do` bodies. `0056` is a guarded `DO`, so W9-4 will not read it |
| 404, 403 `:41,:45` | Seed-reapply hazards on test databases |
| 389, 390, 394, 395, 398-400, 405-407 | No effect on M23's design |

## A3. Question 2: `seedPriceBookStatement`

`PER/src/price-book-statements.ts:417-441` [S]:

```sql
with seeded as (
  insert into price_book_versions (
    organization_id, id, sequence_number, label, note, book, change_summary, change_count, published_by_account_id
  )
  select ${organizationId}::bigint, ${versionId}::text, 1, ${label}::text, ${note}::text,
    ${bookJson}::jsonb, '[]'::jsonb, 0, ${ownerAccountId}::text
  where not exists (select 1 from price_book_versions where organization_id = ${organizationId}::bigint)
    and exists (select 1 from accounts where organization_id = ${organizationId}::bigint and id = ${ownerAccountId}::text)
  returning id
), based as (
  update price_book_draft set base_version_id = ${versionId}::text
  where organization_id = ${organizationId}::bigint and exists (select 1 from seeded)
  returning singleton
)
select (select id from seeded) as seeded_id,
  exists (select 1 from price_book_versions where organization_id = ${organizationId}::bigint) as are_versions_present
```

**It INSERTs and UPDATEs.** Privileges it needs [S from the text; I on Postgres rules]:

| Table | Privilege |
| --- | --- |
| `price_book_versions` | INSERT on the 9 listed columns; SELECT (`organization_id`, `id`) |
| `accounts` | SELECT (`organization_id`, `id`) |
| `price_book_draft` | **UPDATE (`base_version_id`)**; SELECT (`organization_id`, `singleton`) |

Postgres checks the UPDATE privilege even when no row matches. Running it before the draft row exists therefore avoids the effect, not the privilege.

**Correction.** Do not reuse the statement. Send two plain INSERTs: the version, then the draft with `base_version_id` already set. The order of these two is free, because:
- `price_book_draft.base_version_id` has a shape check and no foreign key (`0024:55-56`);
- `price_book_versions.published_by_account_id` has no foreign key.

Without `exists`, `returning` or `on conflict`, provisioning needs **no SELECT on any tenant table**. Do not use `on conflict do nothing` in this batch: it would skip a refused row and still commit, leaving a partial organization, against M-2 [I]. M18's test expects a targeted do-nothing on a hidden row to raise nothing and write nothing (`qa-m18-w8b-on-conflict-do-nothing.application-role.test.ts`, "the same statement raises nothing and returns no row") [D]; it is the guarded `do update` upserts that raise 42501.

**The book must be stamped.** The seed command sends `stampedWithVersion(versionId, book)`, not the raw template (`seed-price-book.ts:92`) [S]. §5.4 omits this.

**Foreign keys** [S]. All 27 tenant tables reference `organizations (id)` (`0051`), and `organization_domains` does too (`0036`). No migration contains the word `deferrable`, so every check is immediate and **the `organizations` row must be inserted first**. Referential checks run as the referenced table's owner and need no extra grant [I].

**For §9 Q5.** The seed command publishes the same `SAMPLE_PRICE_BOOK` (`:211`). If Lemnaria's own version 1 was seeded this way and never repriced, the "platform template" equals Lemnaria's prices [I]. The owner should confirm.

## A4. Question 3: rows a new organization needs

**Both phrases are right.** The "five singletons" are `SINGLETON_TABLES` (`PER/tests/support/m18-contract-catalogue.ts:368-380`). The "six rows" are those five plus `translation_versions` `'translationVersion001'`, a version row. A grep for `^ *insert into` over all migrations returns 7 lines: these six and `0036`'s `organizations` seed [S].

| # | Table | Seeded by | Literal values | Current key |
| --- | --- | --- | --- | --- |
| 1 | `organizations` | `0036:45` | explicit id, manufacturer, active, fallback false | `id`; unique `slug` |
| 2 | `organization_domains` | none | canonical subdomain | `host` |
| 3 | `accounts` | none | administrator | `id` (global); unique (`organization_id`, `email_normal_form`) |
| 4 | `organization_settings` | new | §5.4 | to be decided; suggest `organization_id` |
| 5 | `csp_report_cursor` | `0009:52` | `(true, 0)` | `organization_id` (`0053:22`) |
| 6 | `price_book_draft` | `0024:62` | `(true, 0, '[]')` plus `base_version_id` | `organization_id` (`0049:16`) |
| 7 | `catalogue_availability_head` | `0025:76` | `(true, 0)` | `organization_id` (`0049:24`) |
| 8 | `kitchen_defaults` | `0029:68` | `(true, 0, '{}')` | `organization_id` (`0049:32`) |
| 9 | `translation_versions` | `0034:76` | `('translationVersion001', 1, '{}', '{}', 0, null)` | (`organization_id`, `id`) (`0050:16`); unique (`organization_id`, `sequence_number`) (`0047:10`) |
| 10 | `translation_draft` | `0035:56` | `(true, 0, '{}')` | `organization_id` (`0050:24`) |
| 11 | `price_book_versions` | none (owner command) | version 1, stamped | `id` (global); unique (`organization_id`, `sequence_number`) (`0046:11`) |

**11 inserts plus the `consumed_at` update.** §5.4's list is complete. Every statement must name `organization_id`, because `0055` dropped the default.

- `accounts` columns that are `not null` with no default: `id`, `email`, `email_normal_form`, `password_hash`, `locale`, `privacy_notice_version`, `organization_id`. §5.4 does not name `email_normal_form` or `id`; `privacy_notice_version` is its "consent version".
- `translation_versions` may reuse the literal id per organization since `0050`.

**Test helpers against that list** [S]
- `createTestOrganizations` (`PER/tests/support/test-organizations.ts:57-81`) inserts only the `organizations` row.
- Singletons are **cloned from organization 2** (`m18-singleton-clone.ts`), and `w9-survivor.ts` plants all 27 tables. No helper I read builds a complete **new** organization from the migrations' literal values (`seed-reapply.ts` re-runs the seeds for organization 2 only), so none proves W4-1.
- **e2e fixtures:** a grep of `apps/web/tests/e2e` for `insert into`, `organization_id`, `seedPriceBook`, `parseOrganizationId`, `listOrganizations` and `resolveHost` finds none. The price book there is the fake-book flag (`support/production-policy-server.ts:260`) or whatever the database already holds. No file under `apps/web/tests` calls `createTestOrganizations` or `insertOrganizationVia`. W6-3's two-organization e2e has no fixture to build on, and needs a real published book rather than the fake flag.

## A5. Question 4: executor, resolver, second connection

- **Executor** [S]: `constructor(organizationId, driver: ScopedDriver<Statement>)` (`:156`); `queryOne(build, options?)`, `queryAll(build, options?)`. **There is no public `transaction([...])`.** §5.4 should read `queryAll((scope) => [...], { repeat: "never" })`. The default policy re-sends the whole transaction on a transient failure; `seed-price-book.ts` already passes `never`.
- **A second connection works with no contract change.** `scopedExecutorOver(id, sql)` (`:233`): "over a connection the caller has already opened and vetted".
- **`allocateOrganizationId` cannot use the executor,** because its constructor needs an `OrganizationId`. It needs a raw connection in the provisioning store.
- **W4's file list lacks** `PER/src/open-database.ts`: `ConnectionVariableName` (`:4-7`) is a closed union of three names. It also lacks the entries in `connection-opening-census.test.ts`, `tenant-store-census.test.ts` (owner `PLATFORM`, `:32-42`) and `live-suite-census.test.ts`.
- **Resolver** [S]: `resolveRequestOrganization(): Promise<Organization>`. One cache per directory in a `WeakMap`, pending asks shared, rejections evicted, answers frozen, no deadline.
- **Consuming the sign-up row:** `update … where consumed_at is null` matching 0 rows does not fail a Neon batch. Suggested: make the first insert `insert into organizations … select … from organization_signups where id = … and consumed_at is null and expires_at > now()`. If it inserts nothing, the next insert fails on its foreign key and everything rolls back [I; add to W0's probes].
- **The draft W0 probes** already cover raw `nextval`, INSERT-only seeding with no SELECT or UPDATE, and the draft row carrying `base_version_id`. They do not mention `organization_signups`, so the consume-and-roll-back case is uncovered. They also withhold INSERT on `organizations.status` and `is_fallback_for_unmapped_hosts`, which is narrower than §5.4 and better: adopt it.

## A6. Question 5: policies and W9-4

- **Policy** (`0054`, 27 tables) [S]: `create policy organization_isolation on <t> as permissive for all to public using (organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint)) with check (<same>)`, then `enable` and `force`.
- **Who it binds:** `to public` with `force` binds every role, the owner included, that lacks BYPASSRLS and superuser. `app_provisioning` is bound.
- **Outside it:** `organizations`, `organization_domains`, `schema_migrations`. For these only grants protect; INSERT on them lets the role create **any** organization or map **any** host. State that residual in the ADR [I].
- **W9-4** is `PER/tests/support/later-migration-isolation.ts`: `LAST_UNCHECKED_VERSION = 55` (`:7`); it exempts only `PLATFORM_TABLES` (`tenant-tables.ts:41-45`), applied at `:284`; `isIsolatedIn` (`:233`) wants enable, force and the canonical policy in the same file. Order is not checked, so create, seed, enable passes.
- **Correction to W2 item 1 and §5.0:** a correctly isolated tenant table needs **no** W9-4 allowlist entry. Only `0058` and `0059` do. Tenant tables go in `TENANT_TABLES`.
- **W4-3 must change:** with no SELECT grant, a read is refused with 42501, not "0 rows".

## A7. Question 6: places to change for a new table

**New tenant table** (`organization_settings`) [S]
1. Migration: `organization_id bigint not null references organizations (id)`, no default, enable, force, policy.
2. `PER/tests/support/tenant-tables.ts` `TENANT_TABLES_BY_FAMILY`.
3. Tests that pin the count to M18's 27 and turn red: `migration-0055-text.test.ts:125-146`; `row-security-catalogue.test.ts:378-380`; `m18-contract-preflight-text.test.ts:307,332,558-560`; `tenant-table-agreement.test.ts:19-85`; `no-default-inserts.test.ts:15,51-53`. **Split a frozen "M18's 27" list from the live list first**; this is a work item the plan lacks.
4. Loops over `TENANT_TABLES`: `rls-isolation-property.application-role.test.ts:143,160,318`; `m18-contract-catalogue.ts`; `m18-rehearsal-plants.ts` (`assertEveryTableIsPlanted`); `seed-reapply.ts:245`; `w9-survivor.ts`.
5. Deletion order: `ORGANIZATION_CLEANUP_TABLES` in `test-organizations.ts:99-128`, checked both ways by `test-organization-cleanup.live.test.ts`.
6. Privileges: `application-role-privileges.test.ts`, `tenant-insert-probes.ts`, `no-default-inserts.ts`; grants runbook; `m18-break-glass.md` and its test.
7. Censuses: tenant-store, live-suite, and `apps/web/tests/lib/server/module-state-census-entries.ts` for the cached reader.
8. **Backup:** the price-dashboard export holds exactly six named tables (`SRV/backup-price-dashboard.ts:42-44,124-133`), and the other two exports hold designs and presets. `organization_settings`, `organizations` and `organization_domains` would be in **no backup**. Decide and record it; code is in `PER/src/price-dashboard-row-{source,statements}.ts`, `scoped-dashboard-rows.ts` and `docs/runbooks/design-db-restore.md`.

**New platform table** (`0058`, `0059`) [S]
1. `PLATFORM_TABLES`, and the literal lists in `migration-0055-text.test.ts:153` and `tenant-table-agreement.test.ts:49-53,82-86`.
2. The platform section of `application-role-privileges.test.ts` (`~:992-1016`, assertions near `:3162-3200`); grants runbook.
3. Retention: `SRV/rate-limit/prune-rate-limits.ts` works per organization, so the platform prune is a separate step. Expired sign-ups hold e-mails and password hashes; W6's manual command is their only cleanup in the plan. Prefer the nightly job [I].
4. No `organization_id` column, or `tenant-table-agreement.ts:4` must change: only `organization_domains` is excluded there.
5. Fixture cleanup: neither table is reached by the marker sweep.

## A8. Question 7: W2 and W3 in parallel

**Yes, they collide.** Run them in series.

| File | W2 needs | W3 needs |
| --- | --- | --- |
| `SRV/account/queue-account-mail.ts` | dropped-locale fallback, origin (`:79`) | ceiling |
| `SRV/contact/contact-production-ports.ts`, `deliver-notice.ts` | recipient, origin, locale | ceiling |
| `WEB/app/api/cron/staff-change-digest/route.ts` | recipient, origin (`:181-182`) | ceiling |
| `PER/src/index.ts` | settings store | counters store |
| `tenant-tables.ts` and the pinned tests of A7 | tenant list | platform list |
| `application-role-privileges.test.ts`, store and live-suite censuses, grants runbook, migration order | yes | yes |

**"The one queue every mail passes" (W3 item 4) is wrong** [S]. The three paths are the account queue (`queue-account-mail.ts:80`), the contact notice (`contact-production-ports.ts:91`) and the digest cron (`route.ts:181`). A digest refused by the ceiling should not count as sent.

**Suggested order** [proposal]: W1 → W2 (settings, languages, message keys) → **W2b mail per organization** (notice and digest recipient; origin from the canonical host; contact-availability gate; notice locale; From and Reply-To, pulled from W5 items 4 and 5; digest `maxDuration`) → W3 → W4 → W5 → W6.

## A9. Question 8: sibling plans and free numbers

**Free.** I read every ref's tree with `git ls-tree -r --name-only`: 393 refs, 318 distinct commits including worktree HEADs. Two `refs/codex/...` refs point at trees, not commits, and were not read.
- Control: `0055_…` found on 11 refs or worktrees, `0054_…` on 16; ADR `0200-…` on 8.
- **`0056` to `0064`: no file on any ref. ADR `0201` to `0205`: no file on any ref.** Highest migration is `0055`.
- 119 worktree directories checked on disk for uncommitted files with those numbers: none (control: 7 hold `0055`).
- Remote refs are as of the last fetch.

Text claims to `0057`-`0059` exist only in this plan and in its old copy `M19-organization-sign-up.md` (same title, old number) on `claude/launch-plans-l2-l3-7c25d4` and the branches carrying it. `0056_synthetic.sql` and `0057_x.sql` in the W9-4 tests are fixture names.

| Plan | Claims |
| --- | --- |
| M20 | Numbers provisional, after M23's (`:10`). **ADRs "from 0201 up", the same open range as M23**: whoever writes first takes 0201. Depends on M23's provisioning store, settings, `uses_deployment_shop_phone`, platform counters, host gate. `:336` says "Two importers only (M23 census)", which contradicts M23 M-4 and M20 `:180-181` (one importer) |
| M21 | Reserves none: "assigned at dispatch, after M18's last (`0055`) and whatever L2 and L3 … take" (`:232-233`). Adds two tenant tables |
| M22 | Reserves none (`:94`). Adds four tables |

M21 and M22 meet the same pinned-27 tests, so A7 item 3 helps them too. `PLATFORM_ROADMAP.md:34` still lists staff invitations under L2; they moved to M20 W6.

## A10. Other claims in §5 to §7

| Claim | Verdict | Correction |
| --- | --- | --- |
| §5.0 ADR 0197 d3, d5, d9 and 0172 d7 | hold | d9 still says "there are three" platform tables; d13 already calls for a platform one [D] |
| §5.1 sign-up has its own root layout | holds, **not sufficient** | `WEB/i18n/request.ts:53-64` resolves for every message load and catches only a directory failure, so an unmapped host is `notFound()`. Branch there on the sign-up host. W5-2's "zero directory calls" depends on it [S] |
| §5.1 `proxy.ts` sends the host to `/signup` | not built | Sign-up paths are in no allow-list (`isCustomerPath`, `proxy.ts:618`). The branch must also run before the host pre-check |
| §5.1 second root layout [inf] | supported | One already exists (`app/internal/layout.tsx`), and the installed docs describe multiple root layouts. Two under the same `[locale]` segment name is still W0's to measure |
| §5.2 redirect in the `[locale]` layout | **wrong** | `layout.md`: layouts "cannot access search params" and "do not access pathname" [D]. W2-2 needs `proxy.ts` (with a cached settings read) or every page. `proxy.ts` is then a W2 file |
| §5.2 "the language switcher" | **wrong: three** | `i18n/use-locale-menu.ts:49`, `account/account-shell.tsx:88`, `staff/staff-shell.tsx:234`. Server validation also uses `routing.locales`: `register-account.ts:119`, `contact-production-ports.ts:96,151` [S] |
| §5.3 slug freed at expiry | **wrong as designed** | The index must keep blocking after expiry. The submit should remove or supersede an expired row for that slug first; that needs a grant for `app_designs` [I] |
| §5.4 "adds the organization and needs no change to its rule" | **wrong** | A3 |
| §5.4 grants: "`SELECT` where a seed's `exists` needs it" | drop | None needed (A3). Add SELECT on `organization_signups` columns used in predicates |
| W2 item 4 and Reading: `lead-notification.ts` for the address | **wrong file** | It builds the words. The recipient is fixed in `gmail-mail-sender.ts:97-105`; see also `mail-configuration.ts`, `create-mail-sender.ts`, `contact-production-ports.ts:91` |
| W2-5 snapshot | insufficient | `WEB/translations/text-overlay.ts:56`: `if (entry.base !== deployedText) return "stale"`, and a stale entry renders the file text. Add: the owner lists published overrides of the 22 keys; W2 rebases them; the test includes an override [S] |
| W4 Reading `price-book-statements.ts:385-419` | moved | `404-442` |
| W5 `turnstile-verification.ts` | moved | `210-218` |
| M-1 "asserted by named tests" | no baseline for Turnstile | Write that test before changing the code |
| W1-3 upper case, trailing dot | already refused by `0036` | Assert only what is new |

---

# Part B: census of §5.6

**Method.** `rtk proxy grep -rnE --exclude-dir=node_modules --exclude-dir=.next --exclude-dir=dist -e '<pattern>' <dirs>`.
- *Source* = `apps/web/src packages/{configurator-domain,persistence,three-adapter}/src apps/web/next.config.ts`.
- *Test* = `apps/web/tests` and the same three packages' `tests`.
- Counts are matching lines, comments included. All other tracked files outside `docs/` were searched separately (B7).

## B1. `LEAD_NOTIFICATION_ADDRESS`

Source **4 lines, 1 file**: `SRV/mail/mail-configuration.ts:10,15,51,66`. Test **39 lines, 14 files**.

**A census of the literal misses almost everything (M-3).** The value travels as `notificationAddress`: `mail-configuration.ts:32,64,71,75`; `gmail-mail-sender.ts:97,99,104`; `smtp-mail-sender.ts:41,125,127,132` (imported by no source module). Its consumers call `createMailSender(process.env)`:
- `contact-production-ports.ts:91` (lead notice);
- `app/api/cron/staff-change-digest/route.ts:181` (**digest, missed by §5.6**);
- `contact/contact-availability.ts:18` through `selectMailSender` (**gate, missed**): every organization's contact page is closed while Lemnaria's address is unset;
- `account/queue-account-mail.ts:80` through `createCustomerMailSender`: needs the variable, never mails it.

Test files: `app/api/cron/staff-change-digest/qa-k4-route.adversarial` 1, `app/callback-contact-page` 1, `app/contact-page-gate` 3, `e2e/contact-unavailable.e2e` 1, `e2e/support/fake-mail-environment.test` 2 and `.ts` 1, `contact/contact-availability` 2, `mail/create-mail-sender` 2, `mail/mail-configuration` 10, `mail/qa-8j-environment` 4, `mail/qa-8n-configuration-attack` 5, `mail/qa-8n-header-injection` 1, `mail/qa-8n-retry-semantics` 1, `mail/select-mail-sender` 5.

## B2. `LEMNARIA_PUBLIC_ORIGIN`

Source **3 lines, 2 files**: `SRV/public-origin-variable.ts:3`; `SRV/account/turnstile-verification.ts:64,210` (a message and a comment). Test **31 lines, 19 files**.

**Every production call of the only maker, `readPublicOrigin`** (pattern `\breadPublicOrigin\b`: source 25 lines, 10 files; test 48 lines, 14 files):

| Call | Use |
| --- | --- |
| `account/queue-account-mail.ts:79` | account mail links |
| `contact/contact-production-ports.ts:106`, read at `deliver-notice.ts:143` | kitchen link in the lead notice |
| `app/api/cron/staff-change-digest/route.ts:182` | digest links (**missed**) |
| `account/turnstile-verification.ts:213` | expected hostname |
| `translations/translation-handlers.ts:514,516` | mail preview, with a fallback origin (**missed**) |
| `public-origin.ts:93` | `isLoopbackPublicOrigin`, for the Turnstile test secret |

`\bPublicOrigin\b` (the type): source 17 lines, 6 files; test 12 lines, 5 files.

**"Every share link" is wrong in §5.6.** A share link shown to a customer uses `location.origin` in the browser (`WEB/share/absolute-share-address.ts:6`; also `review/use-absolute-editor-address.ts:22`), so it is already right per host. The one server-built share link is `contact/sent-kitchen-link.ts:80`, which also hardcodes `/ro/` through `NOTICE_LOCALE`.

## B3. Mail identity

- **No From display name and no Reply-To exist.** `from: senderAddress` bare (`gmail-mail-sender.ts:102,122`). `smtp-transport.ts:38`: "Exactly what rides on the wire: no reply-to, no copy, no attachment, no header of its own."
- So W5 item 5 changes `smtp-transport.ts`, `gmail-mail-sender.ts` and their header-injection tests, not only `create-mail-sender.ts`. The display name is customer-chosen text entering a mail header, so it needs the injection checks [I].
- Pattern `[rR]eply-?[tT]o|senderAddress|displayName|MAIL_FROM|fromName`: source 20 lines, 6 files (3 of them the organization directory); test 81 lines, 34 files. The pattern is broad; most test lines are not about mail.

## B4. Turnstile expected hostname

`expectedHostname|siteverify`: source 19 lines, **1 file** (`turnstile-verification.ts`; made at `:212`, compared at `:158`). Test **0 lines**. A separate grep for `\bhostname\b` in `apps/web/tests` gives 6 lines, none about Turnstile. Site key: deployment-wide, `account/challenge-page-props.ts:24`; one key can serve several hostnames if the widget lists them (E5).

## B5. `SHOP_PHONE_E164`

Source **4 lines, 1 file**: `shop-phone.ts:8,15,20,26`. Test **12 lines, 4 files**: `done/send-on-whatsapp.dom` 2, `launch/shop-phone.launch-check` 4, `shop/qa-8m2-launch-gate.adversarial` 2, `shop/shop-phone` 4.

| Derivative | Used at | In §5.6? |
| --- | --- | --- |
| `shopTelAddress` | `shop/call-shop-link.tsx:14`, rendered by `contact-screen.tsx`, `submission-failure.tsx`, `already-sent-view.tsx` | yes |
| `shopWhatsAppDigits` | `done/send-on-whatsapp.tsx:21`, a **module-level constant**, so it cannot vary per request as written | yes |
| `shopPhoneDisplay` | `contact/already-sent-view.tsx:63`, **prints the number inside a sentence** | **missed**; hiding the links is not enough, the sentence needs a variant without a number |

`gate:launch-placeholders` (`apps/web/package.json:11`, run by `.github/workflows/deploy.yml:91`) checks only this constant: `apps/web/tests/launch/` holds one file with one test, and `vitest.launch.config.ts` includes only `tests/launch/**/*.launch-check.ts`. §9 Q8's "stays red for them" is **not** true today: it has no notion of an organization.

## B6. "Lemnaria" in the message files

`rtk proxy grep -ciE 'lemnaria|лемнари'` on `apps/web/src/messages/ro.json` and `ru.json`: **22 lines each**. Cyrillic only (`[Лл]емнари`): **0** in each. A JSON walk finds 22 key paths in each file, identical, on the same lines: 2, 537, 594, 752, 755, 756, 761, 762, 767, 773, 778, 779, 784, 785, 790, 791, 796, 797, 801, 802, 898, 1047.

| Class | Keys |
| --- | --- |
| Shop name (21) | `brand`; `submissionResult.whatsappMessageToShop`; `leadNotice.noReply`; `accountMail.noReply`; `accountMail.confirmEmail.{subject,intro}`; `.alreadyRegistered.{subject,intro}`; `.resetPassword.subject`; `.passwordChanged.subject`; `.emailChange.{subject,intro}`; `.emailChangeAddressInUse.{subject,intro}`; `.emailChanged.{subject,intro}`; `.emailChangeReverted.{subject,intro}`; `.emailChangeRequested.{subject,intro}`; `accountKitchens.hideBody` |
| Legal statement (1) | `accountRegister.legal`: "Personalul Lemnaria poate vedea bucătăriile salvate în cont." Needs a per-organization text |
| Legal controller in the privacy notice (0) | **None.** `privacyNotice.*` uses `{brand}` and `{version}`. §5.6 and §9 Q8 are wrong to say it names Lemnaria |

- `brand` feeds page titles and mail wordmarks through `i18n/content.ts` (14 reads), `[locale]/layout.tsx:31` and the staff pages. It must become the display name at one place, not 14.
- `messages/ro.d.json.ts` is generated and repeats the 22 texts; regenerate it.
- Some keys inflect the name in Romanian or Russian phrases ("contul Lemnaria"). An arbitrary company name must read correctly there; check with the translator [I].

## B7. Everything else tracked, outside `docs/`

`apps/web/vitest.config.ts:26` and `.env.example:74,108,159-170`. **Disclosure:** the brief said to open no `.env*` file; my search over tracked files matched `.env.example` and printed those lines. They were names and comments, with no values. No script and no workflow reads these variables. [S]

## B8. Single-shop values §5.6 misses

Search: `lemnaria`, case-insensitive, over the source set, less `@lemnaria/` imports, `ro.json`, `ru.json` and the origin variable: 74 lines, comments included (at least one is the other agent's `reserved-subdomains.ts`). Plus greps for metadata, icons, addresses, URLs, locale defaults and time zone.

| Value | Where | Proposed disposition |
| --- | --- | --- |
| Digest recipient and origin | `staff-change-digest/route.ts:181-182`; every manufacturer, any status (`staff/run-staff-change-digest-for-manufacturers.ts:22-25`) | **W2b, before W4** |
| Contact page open or closed | `contact/contact-availability.ts:16-20` | W2b: ask the organization's own address |
| Notice and digest language `"ro"` | `mail/lead-notification.ts:50`; used in `contact-production-ports.ts:215-216`, `sent-kitchen-link.ts:80`, `staff-change-digest.ts:74,111,189` | W2b: the organization's default locale. A `{ru}`-only organization would otherwise get links to a locale it does not serve |
| Phone printed in a sentence | `already-sent-view.tsx:63` | W2, with the call and WhatsApp links |
| Legal sentence at registration | `accountRegister.legal` | W2: argument; legal text at G2 |
| Mail preview origin | `translation-handlers.ts:509-517` | Follows the per-organization origin |
| Page metadata | title and description, `[locale]/layout.tsx:31-33` | Title: display name. Description is generic; keep |
| Theme and mail colours | `layout.tsx:15`; palettes in the three mail templates | Backlog 346 |
| Export file name `lemnaria-account-data.json` | `account/account-responses.ts:172`; `WEB/account/send-account-request.ts:223` | Customer-visible. Use the slug or a neutral name, keeping Lemnaria's (M-1) |
| Default locale `ro` | `next.config.ts:13`, `account-mail-messages.ts:272`, `page-limit-page.ts:22`, `redirect-update-candidate.ts:35`, `account-not-found.tsx:29` | W2 for the mail fallback; the others show an error page, low priority |
| Time zone Chisinau | `rate-limit/chisinau-day.ts` and staff dates | Keep; backlog 346, 349 |
| MDL and `+373` | price format; `shop-phone.ts` | Keep; backlog 346 |
| Cookies `__Host-lemnaria_visitor`, `__Host-lemnaria_session`, `lemnaria_write_token_` | `visitor.ts:17`, `session-cookie.ts:16`, `write-token.ts:20` | **Keep.** Host-only; renaming signs everyone out |
| Internal names (lock, back guard, `LEMNARIA_*` flags, `x-lemnaria-organization`, `holdsNothingLemnariaSupplies`) | several | Keep |
| Favicon, manifest, Open Graph, sitemap, social links, hard-coded contact address | none found; `apps/web/public` holds only `cabinets/` and `room-shapes/` | Nothing to do |

## Not checked

- Whether Lemnaria has published overrides of the 22 keys, and whether its version 1 equals the template (needs the database).
- Postgres privilege behaviour marked [I] (W0's probes settle it).
- `design-row-source.ts` and `preset-row-source.ts` contents; the deletion order of web e2e teardown beyond `ORGANIZATION_CLEANUP_TABLES`.
