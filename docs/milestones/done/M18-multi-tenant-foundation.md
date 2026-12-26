# M18 — Multi-tenant foundation (platform phase P1)

> **Closed 2026-12-24, archived. Do not read this to act.** M18 is merged (PR #28, `71a37d0e`) and live on preview and
> production. Live knowledge: ADR 0197 and [`STATUS.md`](../../STATUS.md).

> **STATUS: PLANNED — 2026-12-11, revised the same day after the independent review**
> ([`../research/2026-12-platform/review-2026-12-11-adr-0197-0198-m18.md`](../../research/2026-12-platform/review-2026-12-11-adr-0197-0198-m18.md);
> disposition in §12), and again the same day for the owner's rulings on Q1 (rate limits per organization, with
> global default figures and per-organization overrides), Q5 and Q6 (no soak) (§9, §12). Nothing built, no branch.
> Entry gates in §4. Program context:
> [`../PLATFORM_ROADMAP.md`](../../PLATFORM_ROADMAP.md). Governing record:
> [ADR 0197](../../decisions/0197-the-platform-is-one-shared-schema-of-organizations-isolated-by-row-level-security-org-1-is-the-consumer-platform-and-lemnaria-is-its-own-organization.md)
> (Proposed). Every wave follows [`../WORKFLOW.md`](../../WORKFLOW.md); QA gates review.
>
> **Amended 2026-12-11 (W0 finding):** W0 is done
> ([report](../../research/2026-12-platform/m18-w0/REPORT.md); decision in ADR 0197's note of this date): the executor
> keeps the Neon HTTP driver. Its plan changes are marked with this phrase in §5.4, §5.5, §6, §7 and §8.

**Evidence tiers.** **[owner]** the owner, 2026-12-11, relayed by the coordinator. **[src]** read at `8c977f4b`.
**[doc]** a research report in `docs/research/2026-12-platform/`. **[inf]** the architect's reasoning, with what would
falsify it.

## 1. Goal

Turn the single-shop schema and code into an organization-scoped platform **with no change Lemnaria's users can
see**. At the close: every tenant row carries `organization_id`; organization 1 (consumer platform) exists and is
empty; Lemnaria is organization 2 and owns every existing row [owner, ruling H]; **every tenant statement names its
organization explicitly** (the primary layer); Postgres RLS is enabled and forced on every tenant table as the
backstop — *"RLS is the Postgres feature that protects cross-organization reads by accident"* (owner, 2026-12-11,
relayed); the `organization_id` column has **no default**, so a statement that forgets the organization fails; the
request's host decides the organization through a per-deployment trusted source; every rate-limit bucket is counted
per organization, against a figure read through one effective-limit seam that answers today's global default; and two
suites prove isolation separately — application scoping alone (before any policy exists) and RLS alone (raw unscoped
SQL as a non-owner role).

## 2. Scope

**In.** The organization and domain tables; `organization_id` on the 27 tenant tables — the three telemetry tables
included (owner, Q1); per-organization keys by expand and contract; the organization-scoped executor; the host resolver
and its trusted source; every Neon store, fake and `apps/web` instance module converted; rate-limit buckets counted per
organization and the effective-limit seam (W1b); the CSP ring per organization; the in-process caches keyed by
organization; all five crons iterating organizations; foreign keys to `organizations` and composite foreign keys where
foreign keys exist; RLS policies and the break-glass runbook; the column default removed; the two isolation suites and
the CI catalogue check; M18's own databases and their CI wiring; the dated amendments ADR 0197's table assigns to M18.

**Out (later phases, see the roadmap).** Sign-up, onboarding, subdomains, custom domains, branding, the platform
super-admin and any `BYPASSRLS` role (P2) — **acceptable only because organization 2 is the sole organization a
request can reach in P1** (no host maps to any other; organization 1 has none); billing (P3); anything visible in
organization 1 (P4); the marketplace and ADR 0198 (P5); **the limit-override table, its editing screen and
custom-limit packages** (P2/P3, backlog 377 — M18 builds only the seam that would read it); a platform-wide ceiling
bucket (owner ruled yes, Q7, backlog 349); per-organization limit windows, mail sender, notice address,
public origin and Turnstile hostname (P2); **Lemnaria's shop number as organization data (moved to P2, backlog 346;
it was W10)**; resumable per-organization job runs (P2, backlog 348); a `/[org]/[locale]` route segment (P2, ADR 0197
decision 6); new foreign keys on the six tables that have none (ADR 0197 decision 10, backlog 376).

**Must not happen, anywhere in M18.** A Lemnaria page, price, e-mail, link or limit that differs from before; a row
assigned to organization 1; a statement on a tenant table that does not name its organization; a scheduled job that
reports success over zero rows because it had no context; any M18 migration applied to the shared preview or staging
test database, or to production, outside the merge-time sequence of §5.4 (whose first step immediately precedes the
merge); a policy or a dropped default live on an environment
whose deployed code does not send the organization; a feature only Vercel provides becoming a dependency (no new
`@vercel/*` import, no new `vercel.json` key); a test that reaches an application database (ADR 0006); an
environment variable or resource removed or overwritten (`best-practices/environments-and-resources.md`); a secret
printed; a Neon branch requested (the free tier's child-branch limit is reached, ADR 0054 [src: lines 80–83]).

**Amended 2026-12-12 (W3 close, security S1 and S3): a gate on `TRUSTED_HOST_SOURCE` and the fallback.** No environment
sets `TRUSTED_HOST_SOURCE` or turns the fallback off until (1) every route, page and API handler calls
`resolveRequestOrganization()` and a census proves it, and (2) the resolver answers from an in-memory snapshot of
`organization_domains`, or otherwise bounds directory queries independent of client-chosen hosts (today each distinct
`Host` costs one directory query before the page limiter, and the 500-entry FIFO cache can be flushed; backlog 388).
Also: `/api/cron/*` passes the proxy's host check, so W7 exempts those paths or maps the deployment host before the
fallback is turned off; a suspended organization keeps resolving for up to 30 s (the TTL).

## 3. What the code is today [src]

27 tables, by family (the families are the wave slices of §6). **Platform** = no organization (ADR 0197 decision 9).

| Family | Tables | Global keys that become per-organization |
| --- | --- | --- |
| Designs | `designs`, `design_share_links`, `design_thumbnails`, `design_notes`, `design_request_states`, `design_staff_seen`, `design_price_notices` | — (random ids) |
| Accounts | `accounts`, `account_sessions`, `account_email_tokens` | `accounts_email_normal_form_is_unique` |
| Contact and staff | `contact_submissions`, `contact_submission_views`, `staff_audit_events`, `staff_change_digest_rounds`, `staff_change_digest_entries` | `contact_submissions` primary key `client_request_id` (client-supplied, `0008:51`) and `reference`; digest `day_key` PK and its child PK and FK |
| Price dashboard | `price_book_versions`, `price_book_draft`, `catalogue_availability_head`, `catalogue_availability_changes`, `kitchen_defaults` | `sequence_number` unique; three singleton PKs; `catalogue_availability_changes.revision` PK |
| Presets and translations | `presets`, `preset_working_copies`, `translation_versions`, `translation_draft` | `presets_sort_position_unique` (partial, `where sort_position is not null`); `translation_versions.sequence_number`; `translation_versions.id` (seeded as the literal `'translationVersion001'`, `0034:76`); the draft singleton PK |
| Telemetry (tenant since Q1) | `rate_limit_counters`, `csp_reports`, `csp_report_cursor` | `csp_reports` primary key `slot` (the ring, `0009`); the cursor's singleton PK. `rate_limit_counters` keeps `(bucket_key, window_start)`: the key becomes per organization inside its digest (§5.2), not in the column list |
| Platform (runner) | `schema_migrations` | — |

Facts the design rests on:

- Six foreign keys exist: share links and thumbnails to `designs`; contact views to `contact_submissions
  (client_request_id)`; sessions and e-mail tokens to `accounts`; digest entries to rounds (`day_key`). Six tables
  refer by shape-checked id with no foreign key (ADR 0197 d10).
- Each migration file runs in one transaction as the migration role, with no organization context
  (`migrate.ts:163-171`). The unattended screen (`migration-safety.ts`) accepts `create table if not exists`,
  `create [unique] index if not exists`, literal `insert … values … [on conflict … do nothing]` with no parentheses
  inside `values`, `add column if not exists … not null default <literal>` with no function call in the clause, and a
  `pg_constraint`-guarded `DO` block **whose body adds a `check` only**. It refuses any `drop`, a type change and
  `concurrently`. **Consequence:** a foreign key cannot be added unattended — the guard template matches `check (`
  only (`migration-safety.ts:505-509`), and `references t (id)` inside an add-column clause reads as a call to a
  function `t` (`0015`'s header says so). So no foreign key to `organizations` rides in the column migrations.
- 24 `neon-*.ts` files plus 5 row sources and repositories open the database; 23 fakes; 16 instance modules in
  `apps/web/src/lib/server/**`; 72 production files in `apps/web/src` call a store getter; `getAccountStore(` has 32
  call sites, `getPriceStores(` 18 (counts at `56e4a91b`, re-checked at the cut).
- **Statements assume one shop.** 25 statements touch a singleton table and most do not name a row; whole-table
  predicates exist, e.g. `price-book-statements.ts:404` `where not exists (select 1 from price_book_versions)` and
  `:409` `update price_book_draft set base_version_id = …`. Conflict targets on keys that become per-organization:
  `kitchen-change-statements.ts:111` `on conflict (day_key)`, `:217` `on conflict (day_key, design_id)`,
  `neon-contact-submission-store.ts:201` `on conflict (client_request_id) do update`. The account insert uses a
  targetless `on conflict do nothing` (`neon-account-store.ts:269`). Every other conflict target names a random
  global key (`id`, `design_id`, `token_hash`), several with `do update` (`design-thumbnail-statements.ts:50`,
  `price-notice-statements.ts:77`, `staff-kitchen-actions-statements.ts:150`, `kitchen-change-statements.ts:73`).
- **In-process caches hold tenant data** keyed without an organization: `price-dashboard/deletion-facts.ts:171-176`
  (`[draftRevision, activeSequence, availabilityRevision]`), `translations/effective-messages.ts:203` and
  `translations/translation-created-rows.ts:38` (by version id), `staff/changed-count-cache.ts:17` (by reader
  instance, which is safe only while a reader serves one organization).
- The five crons (`apps/web/vercel.json`): `backup-designs`, `backup-presets`, `backup-price-dashboard` (reads three
  singletons and throws on any count but one, `price-dashboard-row-source.ts:290-296`), `staff-change-digest`, and
  `prune-rate-limits` (its own table only). The backups write through the injected `BackupBlobClient` port
  (`backup-designs.ts:58`); only its default adapter imports `@vercel/blob`. Since Q1 the prune deletes from a tenant
  table, so under `FORCE` with no context it would delete nothing and report success: it iterates too (§5.3).
- **The limiter** [src]: a bucket's key is `digest({ purpose: "rate-limit-bucket", fields: { policyName, subjectKind,
  subject } })` (`enforce-rate-limit.ts:157-170`); one statement upserts every bucket of a request
  (`neon-rate-limit-store.ts:81-95`, `on conflict (bucket_key, window_start)`); figures are code constants in
  `limit-policy.ts`, and a policy's name carries its window (`limit-policy.ts:25-49`). Page reads are counted in
  `proxy.ts` (ADR 0156). 16 `apps/web/src` files outside `rate-limit/` call a judge or the exemption helper (count at
  `18651cd0`, re-checked at the cut).
- **The CSP sink** [src]: `report-uri /api/csp-reports` is relative (`security-headers.ts:27,172`), so a report reaches
  the host that served the page; the store advances the cursor `where singleton` and upserts `on conflict (slot)`
  (`neon-csp-report-store.ts:49,60`).
- The client network source is chosen per deployment by `CLIENT_NETWORK_SOURCE` through `HEADER_OF_SOURCE`
  (`rate-limit/network-source.ts:11`, ADR 0155): absent reads no header, a known name reads that platform's header,
  anything else is misconfigured. §5.3's host source copies this shape.
- The live persistence suites and the CI e2e job read `TEST_DATABASE_URL` (`.env.test.local`; `ci.yml` jobs at lines
  229, 275, 542, 635), an **owner** credential on the shared `lemn-conf-v2-staging` branch, and apply every pending
  migration file to it. Local dev and local e2e use `lemn-conf-v2-preview`, which every branch's preview deployment
  also uses (`environments-and-resources.md:64-65`, ADR 0054). Merging deploys production through the host's git
  integration; `deploy.yml` is manual-only and inert (its header) [src for the header; inf for the git integration].
- The persistence package depends on `@neondatabase/serverless` `1.1.0` only; `pg` is not installed.

## 4. Entry gates and owner actions

| # | Gate | Blocks | Who |
| --- | --- | --- | --- |
| E1 | ADR 0197 accepted or amended — **met 2026-12-11 (owner accepted)** | W1 onward (W0 may run first) | Owner |
| E2 | **M17 half met 2026-12-11: M17 merged as PR #26 (`494aa893`), its record numbered 0196; the branch cut is pending.** Original gate text: M17 merged to main and M18's branch cut from it; ADR 0196 reserved for M17 (backlog 340). Migration numbers below assume M17 adds none: re-check at the cut | Branch cut | Coordinator |
| E3 | **Met 2026-12-11 (coordinator, at the owner's request "can you create by yourself the DBs?").** Created on the `lemn-conf-v2-staging` branch as `staging-boss`: databases `lemn_conf_m18_test` and `lemn_conf_m18_dev` (both empty, 0 public tables), and the SQL-created role `app_m18` (`LOGIN NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT`, member of no role, `CONNECT` on both databases, no table grants yet: W1 applies the production grant set after its migrations). The branch already holds `app_designs` (no bypass), untouched. Measured at creation: `staging-boss` has `rolbypassrls = true` (relevant to S0.1 and review B1); the server is PostgreSQL 18.7. Connection strings, never committed, in the new file `.env.m18.local` at the main checkout's root (mode 600): `M18_TEST_DATABASE_URL`, `M18_TEST_APPLICATION_DATABASE_URL`, `M18_DEV_DATABASE_URL`, `M18_DEV_APPLICATION_DATABASE_URL`; all four connected and answered as their role and database. Original gate text: **M18's databases, as new databases inside the existing `lemn-conf-v2-staging` branch** — never a new branch (ADR 0054: the free tier's child-branch limit is reached) — (Q5 answered: staging branch). Proposed names `lemn_conf_m18_test` (live suites; W0's probe runs there in its own schema) and `lemn_conf_m18_dev` (local dev server and e2e). On the branch, one **SQL-created** role (ADR 0008: a console-made role joins `neon_superuser`) with `LOGIN NOBYPASSRLS` and the production grant set; roles are per branch, so it serves both databases [inf: Neon docs not re-checked in this session; the owner confirms on creation]. Strings in new gitignored files in M18's own worktree (new files there, nothing overwritten) | W0 | Owner |
| E4 | **Secrets met 2026-12-11 (coordinator, owner: "Yes, add them"):** `M18_TEST_DATABASE_URL` and `M18_TEST_APPLICATION_DATABASE_URL` added as repository secrets with `gh secret set` from `.env.m18.local` (values never printed; `gh secret list` shows both beside the untouched `TEST_DATABASE_URL`). The wiring stays W1's first item. Original gate text: **New, add-only CI secrets** for M18's branch (proposed `M18_TEST_DATABASE_URL`, `M18_TEST_APPLICATION_DATABASE_URL`). W1's first item makes M18's CI jobs read them instead of `TEST_DATABASE_URL`, **keyed on M18's branch name**, so main's CI keeps reading `TEST_DATABASE_URL`; the condition stays through the merge (removing it on the branch would send that commit's CI to the shared database) and is removed in the archive commit on main after the merge; **no commit holding a migration is pushed until a CI log's "reached database" line names `lemn_conf_m18_test`** | First push of W1 | Owner (secrets); W1 (wiring) |

E5 (Q1 answered) is retired: the owner answered Q1 on 2026-12-11 (§9), so the telemetry tables are ordinary M18 scope
(W1's `0042`, W1b, W8a's `0053`) and nothing waits on it.

**Why M18 needs its own databases.** The live suites apply every migration file to the database they reach, and the
runner refuses a database whose ledger holds a version the checkout has no file for (`migration-plan.ts`,
`assertEveryAppliedMigrationStillHasItsFile`): one M18 migration on the shared staging database turns every other
branch's live suites red (backlog 320). On the shared preview database, policies would empty every other branch's
reads and a rollback to pre-M18 code would be a silent total outage. **Nothing of M18 reaches preview, staging or
production until the merge-time sequence of §5.4** (`WORKFLOW.md`, *Nothing ships mid-milestone*). M18's browser checks run locally against
`lemn_conf_m18_dev` with `next start`; an M18 preview deployment would need a branch-scoped variable, which is the
owner's add-only choice and not required.

## 5. Design

### 5.1 Schema

Every key change is **expand then contract**: the expand adds the per-organization unique index beside the old key
(additive; both old and new code work), the code switches, and the contract drops the old key after deploy.

**The numbers follow the deploy steps, not the families.** The runner applies every pending file present in the
checkout, in order, and refuses a database that applied a later file while an earlier one is pending
(`migration-plan.ts`, `planPendingMigrations` and `assertNothingEarlierIsStillPending` [src]); the owner migrates
every environment through that runner (the grants runbook, step 1 [src]). So each step of §5.4 is one contiguous
range of numbers: all expands (0036–0047), then the contracts and foreign keys (0048–0053), then the policies (0054),
then the default (0055). The family waves write only their expand; the contracts are written together in W8a, after
the code that no longer needs the old keys. **Renumbered 2026-12-11 for Q1** (the old `0042`–`0051` moved up one and the
old `0052`–`0053` up two; `0042` and `0053` are new): the telemetry columns must be in step 1, because M18 code writes
them from the deploy on, and every expand must precede every contract. The numbers are referenced only inside this plan
(grep of `docs/`, 2026-12-11; the review's `0047`/`0048` name its own first-draft numbering) and were already
provisional (E2).

| Migration | Wave | Content | Class |
| --- | --- | --- | --- |
| `0036_create_organizations` | W1 | `organizations (id bigint generated by default as identity (start with 3), slug unique + DNS-label check, kind in ('consumer','manufacturer'), display_name, status, is_fallback_for_unmapped_hosts, created_at default now())`; partial unique indexes on `kind = 'consumer'` and on the fallback flag; `organization_domains (host primary key, lower-case/no-port/no-trailing-dot check, organization_id references organizations, kind, verified_at, is_canonical)`; seeds `(1, consumer)` and `(2, 'lemnaria', manufacturer, fallback)` as a literal `insert … values … on conflict do nothing`. **No `app` schema, no function** (M2) | The screen's verdict, asserted (W1-6); expected unattended |
| `0037`–`0041_add_organization_to_<family>` | W1 | per family: `add column if not exists organization_id bigint not null default 2`. **Column only** — the foreign key to `organizations` is attended and lands in `0051` | Unattended |
| `0042_add_organization_to_telemetry` | W1 | the same column on `rate_limit_counters`, `csp_reports` and `csp_report_cursor`; `unique (organization_id, slot)` on `csp_reports`; `unique (organization_id)` on the cursor. No index on `rate_limit_counters`: its key is already per organization by digest (§5.2) | Unattended |
| `0043_designs_keys_expand` | W4a | `unique (organization_id, id)` on `designs` (composite FK target) | Unattended |
| `0044_accounts_keys_expand` | W4b | `unique (organization_id, email_normal_form)`; `unique (organization_id, id)` | Unattended |
| `0045_contact_and_digest_keys_expand` | W5 | `unique (organization_id, client_request_id)`, `unique (organization_id, reference)` on contact submissions; `unique (organization_id, day_key)` on rounds; `unique (organization_id, day_key, design_id)` on entries | Unattended |
| `0046_price_dashboard_keys_expand` | W6a | `unique (organization_id)` on the three singletons; `unique (organization_id, sequence_number)`; `unique (organization_id, revision)` | Unattended |
| `0047_presets_and_translations_keys_expand` | W6b | `unique (organization_id, sort_position) where sort_position is not null`; `unique (organization_id, sequence_number)` and `unique (organization_id, id)` on translation versions; `unique (organization_id)` on the draft | Unattended |
| `0048_accounts_keys_contract` | W8a | drop `accounts_email_normal_form_is_unique` | Attended |
| `0049_price_dashboard_keys_contract` | W8a | drop the three singleton PKs (the `singleton` column and its check stay: `price-book-statements.ts:411` still returns it) and promote `organization_id` to PK; drop the global `sequence_number` unique; availability changes PK → `(organization_id, revision)` | Attended |
| `0050_presets_and_translations_keys_contract` | W8a | drop `presets_sort_position_unique`, the global translation `sequence_number` unique and the draft singleton PK; translation versions PK → `(organization_id, id)`; draft PK → `organization_id` | Attended |
| `0051_organization_foreign_keys` | W8a | every tenant table, the three telemetry tables included: FK `organization_id → organizations (id)`; share links and thumbnails → `designs (organization_id, id)`, sessions and e-mail tokens → `accounts (organization_id, id)`, added beside and then replacing the old FKs | Attended |
| `0052_contact_and_digest_keys_contract` | W8a | add composite FKs views → `(organization_id, client_request_id)` and entries → `(organization_id, day_key)` beside the old ones; drop the old FKs; drop the old keys; promote the new unique indexes to primary keys (`add primary key using index`). Pre-M18 code does not tolerate it | Attended |
| `0053_csp_keys_contract` | W8a | drop `csp_reports`' `slot` PK and promote `(organization_id, slot)`; drop the cursor's singleton PK and promote `organization_id` (the `singleton` column and its check stay, as in `0049`). The ring's checks stay, so each organization's ring holds at most 10,000 rows. Pre-M18 code does not tolerate it (`on conflict (slot)` loses its index) | Attended |
| `0054_enable_row_level_security` | W8b | per tenant table: `enable` + `force` + one policy for all commands, `using` and `with check` both `organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint)` (inline: no schema, function or grant, M2) | Attended |
| `0055_organization_has_no_default` | W9 | per tenant table: `alter column organization_id drop default`. **No default replaces it** (B1): a statement that does not name its organization fails `not null` | Attended |

### 5.2 Persistence (module boundary: the only package with a Postgres driver)

- **`OrganizationId`**: a branded type, minted only by the organization directory from a database row. A tenant
  store cannot be constructed without one.
- **`OrganizationDirectory`** port (Neon + fake): `resolveHost(host)` answers an `Organization` or the
  `UNMAPPED_HOST` special case (never `null`); `listOrganizations(filter)` for jobs, where `filter` names kinds and
  statuses explicitly (I1). Reads the two bootstrap tables only.
- **The scoped executor** is defined by its contract, not its driver: *these statements, in one transaction, under
  this organization*. Bound to one `OrganizationId`, it (a) sends `select set_config('app.org_id', $id, true)` as the
  transaction's first statement and drops its result, and (b) hands the same id to the statement builders, which put
  it in every `insert` column list, every `where`, and every conflict target or `do update` guard (below). **Builders
  receive the organization from the executor, never from their caller**, so the parameter and the context cannot
  diverge. Reads are a one-statement transaction. It composes with ADR 0145's retry (the whole transaction is re-sent)
  and ADR 0146's error rule (nothing from a connection value or a driver message leaves the package). The Neon HTTP
  `sql.transaction([...])` is the expected implementation; W0 also measures a plain `pg` pool, so a move to another
  Postgres host (roadmap OD-6, report 07 §6) changes the executor's inside only.
- **The statement rule (primary isolation layer).** Every statement on a tenant table names `organization_id`:
  `insert` lists it; `select`, `update`, `delete` and every sub-select filter on it (`not exists (select 1 from
  price_book_versions where organization_id = $org)`); a conflict target on a per-organization key includes it; a
  `do update` on a global random key carries `where <table>.organization_id = excluded.organization_id`.
- **Tenant stores** take the executor, never a connection string or `NeonQueryFunction`. A census test fails if a
  tenant store file imports `openApplicationDatabase`, `openDatabase` or `neon(`. Allowlisted platform stores:
  organization directory, migration runner. The rate-limit and CSP report stores are tenant stores since Q1.
- **Rate limits (owner, Q1; W1b).** *Counting* is per organization; *figures* are global defaults with an optional
  per-organization override (owner refinement, §9 Q1).
  - **Key.** `keyOf` adds the organization to the digest's fields (`organizationId` beside `policyName`,
    `subjectKind`, `subject`), so the same network block, e-mail or account has a separate bucket in each
    organization, and the primary key `(bucket_key, window_start)` stays as it is: no contract for this table. The
    upsert gains `organization_id` in its column list and `where counter.organization_id = excluded.organization_id` on
    its `do update` (the statement rule); `totalsOfWindow` and the prune filter on the organization.
  - **Accepted cost:** every key changes once, so every counter restarts at the deploy — at most one extra window's
    allowance per bucket on that day. No figure changes, so this is not a limit that differs from before (§2) [inf].
  - **The effective-limit seam.** One function answers a policy's figure for an organization:
    `effectiveFigureOf(policy, organization)`. In M18 it answers `policy.figure`, the global default, for every
    organization, and every judge reads its figure through it — no judge reads `policy.figure` directly. The
    override is a **figure only**: a policy's name carries its window (`limit-policy.ts:25-49`), so another window is
    another policy, not an override. The `organization_limit_overrides` table, its reader and its editing screen are
    P2/P3 (backlog 377): they have no writer before P2's platform administrator (backlog 342), and an empty table
    changes nothing. The E2E policies (`LEMNARIA_E2E_RATE_LIMIT_POLICY`) are chosen before the seam is asked.
  - **Consequence, stated for the owner:** one client may spend each organization's limit separately, so their total
    across the platform is the per-organization figure times the number of organizations they can reach. In P1 that
    number is one (only organization 2 resolves). Whether a platform-wide ceiling stays as a second, higher bucket is
    owner question Q7 (answered yes, 2026-12-11; §9).
- **Fakes** partition every collection by `OrganizationId`; each `tests/support/*-contract.ts` gains the
  two-organization case of F-1, run against fake and Neon alike.

### 5.3 Web (`apps/web`)

- **The trusted host source (I7a).** A new owner variable, `TRUSTED_HOST_SOURCE`, selected exactly as
  `selectNetworkSource` selects `CLIENT_NETWORK_SOURCE` (ADR 0155): **absent** → no header is read and every request
  resolves to the fallback organization (Lemnaria in P1, so production needs no new variable at merge; with no
  fallback, `404`); **a known source name** → the header that source's platform sets, from a `HEADER_OF_HOST_SOURCE`
  map; **anything else** → `misconfigured`, and the request is refused. M18 ships the `host` source (the `Host` header,
  for a server reached directly or behind a proxy that preserves it). A forwarded-header source (an edge rewriting
  `Host`, report 07 §3.6) is added only with evidence that the origin is reachable solely through that edge (P2). W3
  source-checks what Next 16.4.6 presents for each and records it.
- **`resolveRequestOrganization()`** (`server-only`): reads the host through the source, lowers it, removes the port
  and a trailing dot, asks the directory, and caches answers in-process for a short TTL keyed by host. Unmapped + no
  fallback → `notFound()`.
- **`proxy.ts`** (already the Next 16 proxy file [src]) calls the same resolver once to answer an unmapped host with
  `404`, and deletes any inbound `x-lemnaria-organization*` header. Nothing downstream reads such a header: every
  route and page calls the resolver itself. Its page-read limiter (ADR 0156) counts under the organization the proxy
  resolved, so the resolver runs before the limiter (W1b).
- **The CSP sink** (`/api/csp-reports`) resolves the organization from the host that received the report (the
  fallback for an unmapped host while one exists; `404` otherwise), and writes into that organization's ring and
  cursor. An organization with no cursor row stores nothing and logs it, as a store failure does today (best effort,
  ADR 0162); organization 1 has none and is unreachable in P1; P2's onboarding seeds one (backlog 343).
- **Store getters take the organization**: `getAccountStore(organization)`. No getter derives it implicitly.
- **Jobs never resolve by host** (a cron's host is the deployment's and would silently resolve to the fallback). Each
  job lists organizations by an explicit predicate and runs **one organization as its unit of work**, under its own
  executor, with a per-organization result; one organization's failure does not skip the rest and makes the run
  answer failure. Predicates: `backup-price-dashboard` and `staff-change-digest` — `kind = 'manufacturer'` (organization
  1 has no singleton rows and no staff); `backup-designs` and `backup-presets` — every organization (organization 1's
  export is a legitimate empty snapshot; `backup-presets.ts` reads no singleton [src]); `prune-rate-limits` — **every
  organization, whatever its kind or status** (a suspended organization's counters still expire), since Q1 made its
  table a tenant table. Each job is converted **in the wave that converts the store it reads** (the prune in W1b).
  Resuming a partly done run per organization is P2 (backlog 348); it must never take the organization from a request
  parameter (ADR 0197 d6).
- **Backup layout behind the port (I7c).** The per-organization layout is a prefix the backup passes to
  `BackupBlobClient`; the Vercel Blob adapter changes no more than its prefix argument.
- **Caches (I4).** Every module-level `Map`, `WeakMap` or mutable binding in `apps/web/src/lib/server` holding tenant
  data keys by organization; converted in the family wave that owns the cache.
- **Cookies** unchanged: `__Host-` names, no `Domain`, host-only (ADR 0114, ADR 0172).

### 5.4 Deploy order at merge (per environment; a criterion, not advice)

Preview and production receive nothing during M18. At merge, per environment, in this order, **in one attended session
with no soak between the steps** (owner, Q6: *"we are not in production yet so we are able to make changes that can't
be reverted"*). Because the runner applies every file in the checkout it runs from (§5.1), step 1 runs from the tag
`m18-expand` (created by the coordinator at W7's close; highest migration `0047`), and steps 3–5 run as **one runner
invocation from the merge commit** (`0048`–`0055`, each file still its own transaction). The `m18-contract` and
`m18-policies` tags of the previous revision are no longer needed. W8-3 makes the runbook refuse steps 3–5 unless the
ledger ends at `0047` and the deployed commit is M18's.

**Why the expand/contract split is still needed, and only here.** On M18's own databases (E3) nothing else runs, so
there the files simply apply in order as the waves write them. On the shared databases it is still needed at one
boundary: until the merge commit deploys, production and preview run pre-M18 code, and other branches' preview
deployments and local dev keep reading preview until they are rebased (ADR 0054). So step 1 must be additive and must
land before the merge commit, and steps 3–5 must follow the deploy, not precede it; with no soak, they follow it as
soon as the deploy is verified live. The split between steps 3, 4 and 5 no longer buys anything and is dropped.

| Step | Migrations (run from) | Pre-M18 code tolerates? | M18 code tolerates? |
| --- | --- | --- | --- |
| 0. Restore point, **kept** (and made explicit in this revision) | — | — | — |
| 1. Expand, **before the merge commit lands** (merging deploys production) | 0036–0047 (`m18-expand`) | **Yes**: additive; inserts take default 2; every old key still exists; with one organization each new unique index is implied by the old key [inf: falsified by a pre-M18 live suite failing against an expanded database, which W7-5 runs] | Yes |
| 1b. Column grants, owner-run, **after step 1 and before step 2**. *Amended 2026-12-11 (W0 finding).* | none: the runbook statements of W4b, W5, W6a and W6b (§7, *Column grants*) | Yes: they only widen `app_designs` | **Needs them**: without them M18 code's contact upsert and every insert on a column-`INSERT` table answer 42501 |
| 2. Merge: M18 code deployed and verified live (the deployed commit read back) | — | — | — |
| *Last point where rolling the code back to pre-M18 is safe.* | | | |
| 3. Contract and foreign keys, immediately after step 2 | 0048–0053 (merge commit, one invocation with 4 and 5) | 0048 yes (targetless `on conflict`, `neon-account-store.ts:269`); 0049, 0050 yes for conflict targets (no statement names those keys in `on conflict` [src: grep, 2026-12-11]; W8a QA re-checks); 0051 yes (old inserts take org 2, whose parents exist) [inf]; **0052 no** (`on conflict (day_key)`, `(day_key, design_id)`, `(client_request_id)` lose their unique index [src]); **0053 no** (`on conflict (slot)` loses its index, `neon-csp-report-store.ts:60` [src]) | Yes |
| 4. Policies | 0054 (same invocation) | **No**: no context → every read empty, every insert refused | Yes |
| 5. No default | 0055 (same invocation) | **No**: inserts without `organization_id` fail | Yes |

*Amended 2026-12-15 (scribe, W8a close; the table above is not edited).* Source: [`M18-W8a-contract-plan.md`](M18-W8a-contract-plan.md)
D10, §5.2 and W8a-28. The W8a branch is not merged and W8a-28's `origin/main` grep is not among the evidence the scribe
holds, so these are footnotes, not re-measured claims.
- **Step 3's "yes" for `0048`, `0049` and `0050` carries D10's footnote.** The M1 review found matchers on the dropped
  names on `origin/main` (`neon-account-email-change.ts:34`, `price-book-statements.ts:30`, `translation-statements.ts:25`,
  `neon-contact-submission-store.ts:56`) [doc-quoted: plan W8a-28, R1.3]. Pre-M18 code therefore tolerates those files only
  with the degraded same-organization race answers D10 describes, and `0052` and `0053` stay the intolerable ones.
- **Steps 2 to 3: the window's five rows.** Between step 2 and step 3, four same-organization races answer a store error,
  and one single request does too (a drawn contact reference that is already held, about one chance in 10¹²). The
  text is plan §5.2, and it goes into W8b's deploy runbook step notes; W8a writes it into no runbook.
- **Before step 3: the pre-flight.** `docs/runbooks/m18-contract-preflight.sql` is run **as the owner, before `0054`**,
  because under forced row security a role that does not bypass it reads every count as 0 (plan D8, R1.8). W8b's section
  embeds it.
- **Step 3 and the pipeline.** `deploy.yml`'s unattended check refuses every run from `0048`; this is an M18 deploy blocker
  that W8b closes with option (c) (plan §5.1), and ADR 0096 d5's amendment is owed when it ships.

*Amended 2026-12-23 (coordinator; the table above is not edited).* "Per environment, in this order" cannot be followed
literally: step 2 is one merge, and it deploys production. Steps 0 to 1b run on preview **and** production before it, and
steps 3 to 5 on each after it. The runbook (`docs/runbooks/m18-deploy-order.md`) carries the order and its stop.

**Step 0, the restore point (owner-run, per environment, before step 1).** Record the instant for Neon's instant
restore (`runbooks/design-db-restore.md`, Path 1) and run the three backup exports (ADR 0012), quoting their names and
counts; M-3's before-counts are read in the same session. Kept despite Q6 because it is cheap and the data on these
environments is the owner's. **For the owner, one line:** STATUS records migrations and grants applied to production
(`0031`–`0035` in M13 and M14, `0030` on 2026-11-14 [doc: `STATUS.md`]), so a production database exists and is
migrated; whatever rows it holds, the backup is what makes steps 3–5 recoverable in data.

**Merge-time coordination.** Step 1 on preview is tolerated by every other branch's code (additive), and no other
branch's live suite reads preview. But when main's CI first runs after the merge, its live suites apply 0036–0055 to
the shared staging test database: every open branch not rebased onto M18 then fails its live suites (the runner's
"checkout is older than the database" refusal), and after step 4 on preview, its preview deployments and local dev
read nothing. The coordinator lists open branches before the merge and the owner chooses to rebase or pause them.
**After step 3, a code rollback means re-deploying M18 code, never pre-M18 code** — accepted by Q6; if M18 code
misbehaves under policies, the break-glass runbook (W8b, kept) disables RLS and restores the column default, which
returns to application scoping alone — the layer F-1 proved; a data loss goes to step 0's restore point.

The runbook gains this table as a section; each attended apply reads the deployed commit and the ledger first and
refuses a step whose predecessor is not live (W8-3).

### 5.5 W0's measurement of the executor's driver

The executor's interface is fixed in W3 whatever W0 finds. W0 measures two implementations of "these statements, one
transaction, this context": the Neon HTTP `sql.transaction([...])`, and a plain `pg` `Pool` (`BEGIN`, `set_config`,
the statements, `COMMIT`, release in `finally`) — `pg` installed in the scratchpad probe only. W0 also checks that a
pooled `pg` connection reused after a rollback or a failed transaction carries no organization. If the HTTP form does
not scope, W3 implements the `pg`-shaped form over Neon's WebSocket `Pool`/`Client` (verify the current
`@neondatabase/serverless` API with Context7 then; installed `1.1.0` [src]). Costs to accept: a connection per scoped
call, connection limits under serverless concurrency, a second driver path inside ADR 0146's error rule.
Interactive transactions also unblock P4's credit ledger (`FOR UPDATE`) [doc: 02 §2.1]. **Nothing in M18 may depend
on a Vercel-only runtime feature**: the executor, the resolver and the jobs run the same under `next start` on any
Node host [owner, 2026-12-11, relayed: *"need to see if there is a better alternative to Vercel in the EU"*].

**Amended 2026-12-11 (W0 finding).** The HTTP form scoped and isolated (S0.2, S0.3), so W3 builds the executor over
HTTP `sql.transaction` and the `pg`-shaped form is not built. **If `pg` (or the WebSocket `Pool`) is ever adopted**,
for instance for P4's `FOR UPDATE`: every exit path either rolls back or calls `release(true)` — S0.2 measured that a
JS throw after `set_config` followed by a plain `release()` hands the next borrower the abandoned transaction and its
organization ([report](../../research/2026-12-platform/m18-w0/REPORT.md), S0.2).

## 6. Waves

At most five must-fix items each. Where a wave exceeds about five production files the excess is named and a
mini-review is added (`WORKFLOW.md`, *Scope discipline*). **Wave names are kept stable** so the review, ADR 0197 and
the backlog still resolve: W2 is merged into W1 and W10 moved to P2 (review M1); W8 is split into W8a and W8b; **W1b,
the wave the earlier Q1 recommendation named, is now real scope** (owner, Q1). It writes no migration — its schema is
W1's `0042` and W8a's `0053` — so it is not bound to the migration order and runs after W3, whose executor and resolver
it needs. 13 waves.

| Wave | Items | Production files | Reading | Tier | Depends |
| --- | --- | --- | --- | --- | --- |
| **W0 Spike** — **Done 2026-12-11** (*Amended 2026-12-11 (W0 finding)*: HTTP driver kept; [report](../../research/2026-12-platform/m18-w0/REPORT.md), ADR 0197 note of this date) | S0.1–S0.7 (§7). A measurement, not an implementation dispatch, so the five-item limit does not apply; the probe schema and role stay for the owner to keep or remove (agents delete no resource) | None committed; the probe lives in the session scratchpad and its outputs are quoted | ADR 0197 d2, d7, d8, d12; ADR 0008; ADR 0006; ADR 0145; ADR 0146; research 01 §3.1–3.2, §3.5; research 07 §6; `open-database.ts`; `retry-on-transient-failure.ts`; `migrate.ts:155-180`; `environments-and-resources.md` | Coordinator re-runs the probe; architect adjudicates | E3 |
| **W1 Organizations and columns** | (1) `ci.yml` jobs read the M18 secrets on M18's branch; (2) 0036 and 0037–0042 with their migration-text tests; (3) `OrganizationId`; (4) `OrganizationDirectory` Neon + fake; (5) the grants runbook section and the privilege test extended | `ci.yml`, 7 migrations, directory port, Neon directory, fake directory, `index.ts` (excess: migrations, declared) | ADR 0197 d1, d3, d6, d9, d10, d11; ADR 0008; ADR 0020, 0042, 0096; ADR 0054; ADR 0162 (the ring's keys); §3, §4; `migration-safety.ts` (`ADDITIVE_STATEMENT_SHAPES`, `isSafeAddColumnClause`, `isConstraintGuardedDoBlock`); `migrate.ts:155-180`; `0004_add_design_revision.sql`; `0007`, `0009`; runbook; `application-role-privileges.test.ts`; `best-practices/ci-and-local-gates.md` | Full + mini-review | W0, E1, E4 |
| **W3 Executor and resolver** | the scoped executor and its statement rule; the census test; `TRUSTED_HOST_SOURCE` and `resolveRequestOrganization`; `proxy.ts` unknown host and header strip; pilot: the thumbnail store and its getter converted end to end | executor, `neon-design-thumbnail-store.ts`, `design-thumbnail-statements.ts`, `request-organization.ts` and `host-source.ts` (new), `proxy.ts`, thumbnail instance + its callers (excess: callers) | ADR 0197 d6, d7; ADR 0155 (`network-source.ts` as the pattern); W0 findings; ADR 0145, 0146, 0181; research 01 §1.1, §3.2; research 07 §3.6; `proxy.ts`; `open-application-database.ts`; Next proxy docs under `apps/web/node_modules/next/dist/docs/` | Full (security reviewer added) | W1 |
| **W1b Rate limits and CSP per organization** | (1) the rate-limit store under the executor: the organization in the upsert, its `do update` guard, `totalsOfWindow` and the prune; the test helpers (`delete-rate-limit-counters-for-tests.ts`, `staff-fixtures-for-tests.ts`) name the organization; (2) `keyOf` digests the organization, and `effectiveFigureOf` (the seam, default only) is the one place a judge reads a figure; (3) every limiter call site passes the request's organization, `proxy.ts`'s page limiter included (resolver first); (4) the CSP store and route per organization (cursor `where organization_id`, insert names it, `on conflict (organization_id, slot)`); (5) `prune-rate-limits` iterates every organization | rate-limit store, CSP store, `proxy.ts`, the CSP route, and in `apps/web/src/lib/server/rate-limit/` (22 files at `18651cd0`) at least `enforce-rate-limit.ts`, `limit-policy.ts` (the seam), the `judge-*` modules, `limits-unless-exempt.ts`, `page-limit-*` and `prune-rate-limits.ts`; the two process-wide instance modules `rate-limit-store-instance.ts` and `csp-report-store-instance.ts` (F-2, M-6). Excess, declared: those modules plus the 16 call-site files outside `rate-limit/` | ADR 0197 d9, d11, d13; ADR 0019 d3, d5; ADR 0147, 0149, 0155, 0156, 0157, 0161, 0162, 0172 (limits), 0187; ADR 0151; §5.2 *Rate limits*, §5.3; `enforce-rate-limit.ts:126-170`; `bucket-subject.ts`; `limit-policy.ts`; `neon-rate-limit-store.ts:75-150`; `neon-csp-report-store.ts`; `security-headers.ts:27,172`; `proxy.ts` | Full + mini-review (security reviewer added) | W3 |
| **W4a Designs** | 0043; configuration repository, share links, design row source, sent-kitchen view; their fakes and contracts; getters and call sites; `backup-designs` iterates organizations through the port's prefix | 0043 + 4 stores + `repository.ts`, `design-claim-instance.ts`, `backup-designs.ts` (excess: call sites) | ADR 0197 d4, d10; ADR 0002, 0012, 0114, 0158; `neon-configuration-repository.ts`; `share-link-repository.ts`; `backup-designs.ts:58`; contracts in `tests/support/` | Full + mini-review | W1b. *Amended 2026-12-12:* runs in parallel with W4b to W6b; its expand (0043) is landed in a separate commit (expands commit `4cf9edf7`) |
| **W4b Accounts** | 0044; account store, session store, e-mail change, account kitchen store; fakes and contracts; getters and call sites; *Amended 2026-12-11 (W0 finding):* the `accounts` `INSERT (organization_id)` grant (§7, *Column grants*) | 0044 + 4 stores (excess: 32 + 11 + 9 call sites) | ADR 0197 d4; ADR 0172 (sessions, roles, e-mail), 0179, 0187; `neon-account-store.ts` (`:239-269`); `neon-session-store.ts`; `session-cookie.ts`; this plan §7 *Column grants* (2026-12-11); the grants runbook; `application-role-privileges.test.ts` | Full + mini-review | ~~W4a~~ W1b. *Amended 2026-12-12:* runs in parallel; its expand (0044) is landed in a separate commit (expands commit `4cf9edf7`) |
| **W5 Contact and staff** | 0045; contact submission store, staff kitchen reader, staff kitchen actions, kitchen change store, staff audit store; fakes, contracts, call sites; the digest job iterates manufacturers; `changed-count-cache.ts` per organization; *Amended 2026-12-11 (W0 finding):* `GRANT SELECT (organization_id) ON contact_submissions` (moved from W8b) and the family's `INSERT (organization_id)` grants, as a runbook section and the privilege test (§7, *Column grants*) | 0045 + 5 stores + the cache (excess: call sites) | ADR 0197 d10; ADR 0150, 0153, 0157, 0173, 0178 A-12, 0180, 0185; W0 S0.4 finding; this plan §7 *Column grants* (2026-12-11); the grants runbook; `application-role-privileges.test.ts`; `neon-contact-submission-store.ts:201`; `kitchen-change-statements.ts:73,111,217`; `staff-kitchen-actions-statements.ts:150`; `0010`, `0027` | Full + mini-review | ~~W4b~~ W1b. *Amended 2026-12-12:* runs in parallel; its expand (0045) is landed in a separate commit (expands commit `4cf9edf7`) |
| **W6a Price dashboard** | 0046; price book, availability, defaults, notices, usage reader, dashboard row source, seed; `price-stores.ts`; `deletion-facts.ts` keyed by organization; `backup-price-dashboard` iterates manufacturers; *Amended 2026-12-11 (W0 finding):* the family's `INSERT (organization_id)` grants (§7, *Column grants*) | 0046 + 7 stores + `price-stores.ts`, `deletion-facts.ts` (excess declared) | ADR 0197 d10; ADR 0062, 0148, 0178, 0188 (*Final state*, `globalThis`); `price-book-statements.ts:395-415`; `price-notice-statements.ts:77`; `price-dashboard-row-source.ts:285-296`; `deletion-facts.ts:165-180`; this plan §7 *Column grants* (2026-12-11); the grants runbook; `application-role-privileges.test.ts` | Full + mini-review | ~~W5~~ W1b. *Amended 2026-12-12:* runs in parallel; its expand (0046) is landed in a separate commit (expands commit `4cf9edf7`) |
| **W6b Presets and translations** | 0047; preset repository, staff preset store, preset row source, translation store; `effective-messages.ts` and `translation-created-rows.ts` keyed by organization; `backup-presets` iterates organizations; *Amended 2026-12-11 (W0 finding):* the family's `INSERT (organization_id)` grants (§7, *Column grants*) | 0047 + 4 stores + 2 caches (excess declared) | ADR 0112, 0186, 0188; `staff-preset-statements.ts`; `translation-statements.ts`; `0031`, `0034:76`, `0035`; `effective-messages.ts:203`; `translation-created-rows.ts:38`; this plan §7 *Column grants* (2026-12-11); the grants runbook; `application-role-privileges.test.ts` | Full + mini-review | ~~W6a~~ W1b. *Amended 2026-12-12:* runs in parallel; its expand (0047) is landed in a separate commit (expands commit `4cf9edf7`) |
| **W7 Cross-check** | (1) the five iterating crons' per-organization counts against owner-read counts, then under the W8b dry run; (2) the cache census test (M-6); (3) organization id on every structured failure log line (`design-failure-log.ts`, `price-book-log.ts` and the rest a census finds); (4) the per-organization backup prefix and its restore drill into a fresh **database** on the staging branch; (5) pre-M18 live suites run against an expanded-only database (§5.4 step 1) | Only what the checks find; otherwise tests, the runbook and the log modules | ADR 0197 d11; ADR 0012, 0013, 0009; ADR 0149 (the prune); backlog 306; `backup-designs.ts`; `prune-rate-limits.ts`; `cron-auth.ts`; §5.3, §5.4 | Full | W6b |
| **W8a Contract and foreign keys** | (1) 0048 + F-3; (2) 0049 + F-6 and F-1 re-run with a second organization's singletons planted; (3) 0050 + F-7; (4) 0051 + W8-1; (5) 0052 + F-5's same-key cases (*Amended 2026-12-11 (W0 finding):* replacing W5's Neon expand-window digest arm with its success arm, and running W7-1/W7-2's deferred Neon arms), and 0053 + T-5 (both intolerable to pre-M18 code). Each item also fixes what its tests reveal in the family's statements | 6 migrations + whatever the tests find (declared at close) | ADR 0197 d10, d11; ADR 0008, 0096, 0162; research 01 §3.3; §5.1, §5.4; `migration-plan.ts`; `0006`–`0010`, `0013`, `0014`, `0023`–`0025`, `0027`, `0029`–`0031`, `0034`, `0035` | Full + mini-review | W7 |
| **W8b Policies and break-glass** | 0054; ~~grants from W0 S0.4~~ no new grant (*Amended 2026-12-11 (W0 finding)*: S0.4 shows the policy needs none; `SELECT (organization_id)` moved to W5); `application-role-privileges.test.ts`; the deploy-order runbook section (§5.4, with step 0); the break-glass runbook (per tenant table `no force` + `disable row level security` + `set default 2`, generated from the catalogue), **drilled on `lemn_conf_m18_test` and timed** | 1 migration + 2 runbook sections | ADR 0197 d2, d8, d11; ADR 0008, 0153; W0 findings; research 01 §3.1, §3.3, §7; `runbooks/design-db-restore.md` (Path 1) | Full (security reviewer added) | W8a, E4 |
| **W9 No default and proof** | 0055; the RLS isolation suite (W9-1); the catalogue CI check; the static migration check (W9-4); web host-swap tests | 0055 + test files only | ADR 0197 d2, d12; ADR 0006, 0151, 0128; research 01 §3.5; `live-suite-census.test.ts` | Full (security reviewer added) | W8b |

**Amended 2026-12-12 (family waves run in parallel; owner request, relayed by the coordinator; the earlier Depends
cells are struck through, not erased).** The owner asked for parallel work, so W4a, W4b, W5, W6a and W6b no longer run
in the chain W4a, W4b, W5, W6a, W6b; each depends on W1b and on the expands commit below. The terms:
- **Expands first, as one serial slice.** The coordinator lands the five expand migrations, `0043` to `0047`, in one
  commit before the five waves start (*expands commit `4cf9edf7`*, to be filled in with the hash), so each wave is
  code-only and the migration runner's order check cannot trip during a wave's QA.
- **Each wave scopes its own joins**, naming `organization_id` on both tables, instead of waiting on another family's
  helpers.
- **Shared files have one owner, the coordinator at merge:** persistence `index.ts`, `application-role-privileges.test.ts`,
  the grants runbook, `tenant-store-census.test.ts`, `live-suite-census.test.ts`, and web `vitest.setup` and
  `tests/support`. A wave appends to them; the merge happens in the order W4a, W4b, W5, W6a, W6b.
- **Only the coordinator runs the full persistence suite and the migration-rollback suite.**

W7 still depends on W6b. This amendment changes the order of work, not any wave's scope or criteria.

**QA reading, every wave:** this plan §2 *Must not happen*, §5.2's statement rule, §5.4, §7 for the wave; ADR 0197;
ADR 0006 and 0151 (which rows a test may delete); `best-practices/engineering-conventions.md`, *Coverage an
adversarial pass owes*. **Logic reviewer:** ADR 0197 and the ADRs in the wave's Reading cell; §7 for the wave.
**Clean-code reviewer:** `best-practices/engineering-conventions.md`; the wave's diff. **Security reviewer (W3, W1b,
W8b, W9):** ADR 0197 d2, d5–d8, d13; ADR 0155; research 01 §2, §3, §7; research 03 §6.2 *Data layer*; research 07
§3.6; for W1b also ADR 0156 and 0187 d6.

**ADR amendments owed at each wave's close (scribe):** W0 → 0006, 0007 notes and a dated W0 findings note on 0197;
W1 → 0008, 0054 (M18's own databases inside the staging branch); W3 → 0054 (`localhost` resolves through the absent
host source to the fallback), 0155 note (the host source reuses its pattern); **W1b → 0147, 0149, 0155, 0156, 0162,
0187 amendments and 0019, 0151, 0157, 0161, 0172, 0173, 0178, 0181, 0186, 0188 notes (ADR 0197's table)**; W4a → 0002,
0012 (per-organization prefix), 0114; W4b → 0172, 0187; W5 → 0153 amendment, 0150, 0157, 0173, 0180, 0185 notes; W6a
→ 0062, 0148 (wording), 0178; W6b → 0112, 0186, 0188; W7 → 0012, 0013 note; W8a → 0096 note (the step-ordered
numbering and the single `m18-expand` tag of §5.4), 0162 (the ring's key after `0053`); W8b → 0008. **0163's
supersession of decision 1 moves to P2** with the shop number.

## 7. Acceptance criteria

Each is falsifiable; "the suite" means the wave's paired tests plus `pnpm ci:local` green. **Test organizations** are
created with a test marker and ids ≥ 3, **never 2** (ADR 0151): a statement that omits `organization_id` lands in 2
until W9 and so fails every two-organization test.

### Milestone-wide

- **M-1 (no visible change).** At every wave close the full e2e suite runs green against `lemn_conf_m18_dev` with no
  spec edited except to pass an organization to a fixture; no Romanian or Russian message key changes.
- **M-2 (org 1 empty).** At M18's close, in every environment: `select count(*) from <t> where organization_id = 1`
  is 0 for every tenant table, and organization 1 has no `organization_domains` row.
- **M-3 (nothing lost).** On preview and production, the per-table row counts read before step 1 of §5.4 equal the
  counts `where organization_id = 2` read after step 5 (owner-run; counts quoted).
- **M-4 (no literal).** `rtk proxy grep` over `apps/web/src` and `packages/*/src`, excluding `migrations/`, finds no
  organization id literal used as an organization (a census test); in migrations, `2` appears as an organization only
  in 0036's seed and 0037–0042's defaults, and after 0055 no tenant column has a default (catalogue query).
- **M-5 (no ambient context).** A census test finds no module-level mutable organization and no `AsyncLocalStorage`
  in `packages/persistence/src` or `apps/web/src/lib/server`.
- **M-6 (caches).** A census test lists every module-level `Map`, `WeakMap`, `Set` and `let` in
  `apps/web/src/lib/server`; each is either allowlisted as holding no tenant data (with the reason) or keyed by
  organization and covered by a two-organization test in which organization B's entry never answers A's read.
- **M-7 (host-neutral).** M18's diff adds no `@vercel/*` import and no `vercel.json` key; the executor, resolver and
  jobs pass their suites under `next start` with no Vercel environment variable set.

### W0 Spike (each item is a measurement with the command and output quoted; no claim without one)

- **S0.1** For the application role on preview and production (owner-run): `server_version`; `rolsuper`,
  `rolbypassrls`, `rolcreaterole` all false; not a member of `neon_superuser`; owns no table in `public`. The same
  attributes for **each environment's migration role** and the **staging owner role** the live suites use (expected:
  they may bypass; recorded either way — it decides whether a migration's DML after 0054 sees rows, I2).
- **S0.2** On `lemn_conf_m18_test`, as the SQL-created role, over the pooled and the direct host, for **both** the
  Neon HTTP driver and a plain `pg` `Pool`: a transaction whose first statement is `set_config('app.org_id', '42',
  true)` reads `'42'` later; a bare statement afterwards reads `''` or null; **200 concurrent transactions alternating
  two organizations never read the other's value or rows**; a pooled `pg` connection reused after a rolled-back and
  after a failed transaction reads no organization. Both the array and the function forms of HTTP `transaction`. (Nine
  stores already use `sql.transaction([...], options)`, e.g. `neon-staff-preset-store.ts:324`, so the HTTP form is
  expected to pass [src for the use; inf for the scoping].)
- **S0.3** Probe table with `enable` + `force` + the inline policy of §5.1: no context → 0 rows and an insert
  refused; context A cannot see, update or delete B's rows (0 affected); an insert naming B under A is refused. The
  SQLSTATE and the driver error class are recorded for ADR 0146.
- **S0.4** A probe table granted like `contact_submissions` (`INSERT`; `SELECT` on columns excluding
  `organization_id`; `UPDATE (notified_at)`): insert, select of granted columns, and the column update each succeed or
  fail under the policy, recorded. Decides whether W8b grants `SELECT (organization_id)`.
- **S0.5** (for ADR 0198, informational, not an exit condition) A second `set_config` inside one HTTP array
  re-scopes the statements after it.
- **S0.6** 100 sequential reads bare vs scoped, per driver: p50 and p95 latency quoted.
- **S0.7** A scoped write re-sent by the existing retry after an injected transient failure leaves one row (ADR 0145).
- **Exit.** S0.2 or S0.3 failing for the HTTP driver selects §5.5's `pg`-shaped implementation. The decision, both
  drivers' evidence and S0.1's attributes are a dated note on ADR 0197 before W1 is dispatched.
- **Result — Done 2026-12-11. *Amended 2026-12-11 (W0 finding).*** S0.2 and S0.3 pass for HTTP, array and function
  forms, both hosts, so §5.5's `pg`-shaped form is not selected; S0.4 to S0.7 measured; the coordinator re-ran S0.2 and
  S0.3 with the same results. Evidence: [`research/2026-12-platform/m18-w0/REPORT.md`](../../research/2026-12-platform/m18-w0/REPORT.md)
  and its logs; the decision is ADR 0197's note of this date. **S0.1 is measured on staging only**; preview and
  production (application and migration roles) are owner-run and still owed. That blocks nothing in W1 to W8a; it is
  owed **before W8b closes** (I2, and W8-4's "no `BYPASSRLS`" on production). Still owed at this wave's close (§6,
  scribe): the ADR 0006 and 0007 notes.

### W1 Organizations and columns

- **W1-0** A CI run of M18's branch prints the live suites' "reached database" line naming `lemn_conf_m18_test`
  before any commit holding a migration is pushed (quoted).
- **W1-1** After 0036: exactly rows 1 (`consumer`) and 2 (`lemnaria`, `manufacturer`, fallback true); a third
  organization inserted without an id gets id 3 (test organization, deleted after).
- **W1-2** A second `consumer` row and a second fallback row are each refused by the database.
- **W1-3** `organization_domains.host` refuses upper case, a trailing dot and a port.
- **W1-4** As `app_designs`: `SELECT` on the granted columns works; `INSERT`, `UPDATE`, `DELETE` on both tables are
  refused (privilege test asserts the exact set).
- **W1-5** `resolveHost` answers the mapped organization for a mapped host, the fallback for an unmapped host, and
  `UNMAPPED_HOST` when no fallback exists; never `null`, never throws for a malformed host (property: any string).
- **W1-6** `unattendedMigrationRefusals` is asserted on each file: 0037–0042 pass (asserted, not assumed from the
  shape); 0036's verdict is asserted whichever it is, and an attended verdict moves it to the runbook. Each re-applies
  as a no-op.
- **W1-7** Every tenant table of §3, the three telemetry tables included, has `organization_id bigint not null
  default 2`; `organizations`, `organization_domains` and `schema_migrations` have none (catalogue query, both
  directions). After 0042, `csp_reports` and the cursor each carry the per-organization unique index of §5.1 and keep
  their old key. Before and after counts per table are equal; no row has an organization other
  than 2. No TypeScript production file changes in W1 except the directory and `index.ts`.

**Amended 2026-12-11 (coordinator, W1 implementation findings):**
- **W1-0** is met by a CI guard rather than a log read: on M18's branch, each job that reads the test database runs a
  step that fails unless the target database is `lemn_conf_m18_test` and prints `reached database "lemn_conf_m18_test"`.
  The plan's "push the wiring before any migration" order cannot hold: the database's ledger already holds 0036–0042, so
  a wiring-only checkout is refused by the runner, and `ci.yml` runs only on a pull request into main. W1 therefore
  lands as one draft pull request whose first CI run carries the guard's line.
- **W1 also adds `lemn_conf_m18_test` to `ALLOWED_TEST_DATABASE_NAMES`** (`test-database-url.ts`, ADR 0006's guard), a
  TypeScript production change outside W1-7's list; without it no live suite can reach M18's database.
  `lemn_conf_m18_dev` is not added.
- **W1-1** asserts the identity starts at 3 and an inserted test organization's id is ≥ 3 (an inserted-then-deleted row
  consumes an identity value, so "gets id 3" is not repeatable).
- **W1-7's "no row has an organization other than 2"** is not asserted in the suite (it would race later waves' test
  organizations); M-3 covers it owner-side.
- `parseOrganizationId` is exported (a boundary needs to parse an id); §5.2's "only the directory mints" now reads "only
  the directory and this parser mint". `status` and the domain `kind` are shape checks with default status `'active'`;
  organization 1's slug is `platform`. `listOrganizations` moves to W1b (its prune is the first caller).
- `app_m18` receives the full production grant set on `lemn_conf_m18_test` (gate E3's intent), not only W1's.

**Amended 2026-12-12 (W3 close; W1 notes).** (1) W1's full-suite fix round is committed as `6c07f2d9`. (2) The ruling
above that `parseOrganizationId` is exported is **superseded by W3 ruling (h)** below: it is removed from the persistence
public index, and an `OrganizationId` is minted only from a directory row. (3) Backlog 387 (0036–0042 applied to the
shared test database) is closed: the database was reverted 2026-12-12 and PR #27's CI was green after a re-run.

### W3 Executor and resolver

**Amended 2026-12-11 (W1 security review S6): requirements W3 must meet.** Every absolute URL (magic links, password and
e-mail tokens, share links, mail) is built from the organization's canonical domain or a configured base URL, never from
the request's host; any cache is keyed on the resolved organization; the host is normalized (case, port, trailing dot,
IDN to punycode) and type-checked as a string before `resolveHost`; the directory's returned `status` is checked. A
forged `Host` resolves to the fallback (Lemnaria), so a link built from it would carry a token to the attacker's host.

- **W3-1** Property (fast-check, seeded): for any list of statements a store builds, the executor sends exactly one
  transaction whose first statement is the `set_config` with this executor's organization; **every other statement
  carries that same id among its parameters**; results return without the `set_config`.
- **W3-2** A statement builder cannot be called with an organization other than its executor's (type-level: the
  builder's organization parameter is supplied by the executor; a test that tries to pass a second id does not
  compile, proved by a `@ts-expect-error` fixture).
- **W3-3** The census test fails when a tenant store file imports a raw opener (proved by a planted fixture file in
  the test, not by editing production code).
- **W3-4** `TRUSTED_HOST_SOURCE`: absent → every host resolves to the fallback and no header is read (a request with
  `Host: other.example` still resolves to the fallback); `host` → the `Host` header decides; any other value, the empty
  string included → misconfigured, and the request is refused, not resolved to the fallback. Property over any string.
- **W3-5** A request to an unmapped host with no fallback is `404` from the proxy and from a route handler called
  directly (the proxy is not the only check). An inbound `x-lemnaria-organization` or `x-forwarded-host` header never
  changes the resolved organization under the `host` source.
- **W3-6** The thumbnail store passes F-1 and F-8; Lemnaria's e2e thumbnail flow is unchanged.

**Amended 2026-12-12 (W3 close): coordinator rulings.** W3 is implemented; QA is green after one fix round; the logic,
clean-code and security reviews found no blockers.

- **(a)** `TRUSTED_HOST_SOURCE` absent: the proxy stays synchronous and asks no directory; routes resolve through
  `resolveRequestOrganization` (the fallback, else `notFound`). The proxy's early 404 under absent-plus-no-fallback,
  which W3-5 asked for, is **not provided**.
  **Amended 2026-12-12 (W1b review; coordinator ruling; raised by logic S1 and security F1; [doc-quoted: coordinator's
  brief]):** with `TRUSTED_HOST_SOURCE` absent the proxy **still resolves the organization, but only for counted page
  reads**, because T-6 requires resolution before the limiter. **One deadline (ADR 0156 decision 4, 300 ms) covers
  resolution and the limiter together.** A resolution timeout or a directory failure serves the page **uncounted**, as a
  limiter failure already does. The 404 for an absent host source with no fallback **is now provided on counted
  reads** (only there). "The proxy stays synchronous and asks no directory" no longer holds for counted page reads;
  it still holds for every other request. The ruling above is kept as written.
- **(b)** A `Host` that is absent, or not a string under the `host` source, is `404` without asking the directory. An
  empty or non-stored-shape `Host` normalizes to the lookup host `""` and resolves to the fallback.
- **(c)** A directory failure in the proxy lets the request continue, with one warning per process and error name.
- **(d)** A misconfigured source answers `503`.
- **(e)** A thumbnail write by organization A over A's design whose thumbnail row is stamped B (possible only before
  `0051`) answers `stored` and leaves B's row unchanged; W8a's `0051` closes it.
- **(f)** A statement builder that throws is wrapped as `ScopedExecutorError` `'database'` with a reduced cause
  (pinned by QA).
- **(g)** "Raw opener" means the connection-opening exports: `openApplicationDatabase`, `openDatabase`,
  `openDatabaseSession` and the driver's `neon` (W3-3's census).
- **(h)** `parseOrganizationId` is removed from the persistence public index (supersedes W1's ruling that exported it):
  an `OrganizationId` is minted only from a directory row.

**Next 16.4.6 source check (asked of W3 by §5.3), [src]:**
- `base-server.js:601` does `req.headers['x-forwarded-host'] ??= req.headers['host'] ?? this.hostname`, so a client's
  `x-forwarded-host` survives; the resolver never reads it.
- `resolve-routes.js:366` invokes the proxy with the raw `req.headers`, so `host` is the client's `Host`.
  `request.nextUrl.host` is not the `Host` header unless `experimental.trustHostHeader` is set (it is not).
- `resolve-routes.js:415-440` deletes request headers not listed in `x-middleware-override-headers`, which is how the
  `x-lemnaria-organization*` strip takes effect.
- next-intl reads `x-forwarded-host` only when `routing.domains` is set (it is not): a tripwire. Its invalid-URI
  branch returns `NextResponse.next()` without the override list, so the strip is skipped there; nothing reads the
  header on that path.

**Declared deferrals.** No `apps/web` code uses the thumbnail store or calls `resolveRequestOrganization` yet. **W3-6's
e2e clause is vacuous (not evidence)**, and W3-5's route arm is proved on a harness; the first real getter and route
arrive with W1b and W4a. The gate in §2 (above) holds until then.

**W4b note (logic S2).** `neon-account-email-change.ts` takes a `NeonQueryFunction` and opens nothing, so W3's census
cannot see it. W4b converts it, and the census gains a `NeonQueryFunction`-parameter check.

### W1b Rate limits and CSP per organization

- **T-1 (counting per organization, property).** For any policy, any subject and any two distinct test organizations A
  and B (fast-check, seeded; fake and Neon): A's hits never change B's count; A reaching its figure refuses A's next hit
  while B's first hit for the same subject in the same window is allowed; the same subject gives two distinct
  `bucket_key`s. Named case (review M4): an e-mail locked out of sign-in in A is not locked out in B.
- **T-2 (no change for Lemnaria).** Under organization 2 every policy's figure and window equal the constants in
  `limit-policy.ts`; the existing limiter suites pass with no change but the organization passed to a fixture. A census
  test fails if any file outside the seam reads a policy's `figure` (proved by a planted fixture).
- **T-3 (the seam).** The default-only seam answers `policy.figure` for every organization (property over
  organizations and policies). With a test double answering figure F for (A, P) only: A's P refuses hit F + 1; B's P
  and A's other policies keep the default. The override is a number and cannot name a window (type-level).
- **T-4 (the prune).** With expired and unexpired rows planted for at least two test organizations, one run deletes
  exactly every organization's expired rows (owner counts before and after, non-zero, per the read-back rule below) and
  no unexpired row; one organization's injected failure leaves the others done and the run answers failure; a run
  whose organization list is empty answers failure, not success.
- **T-5 (CSP ring).** The cursor keeps its singleton key until `0053`, and organization 2 holds the only row, so no
  test organization can own a cursor on Neon before W8a (the trap F-1 handles for the price singletons). **In W1b, on
  the fakes:** a report received on A's host (`TRUSTED_HOST_SOURCE=host`) lands in A's ring and advances only A's
  cursor; B's ring and cursor are byte-identical; an unmapped host lands in the fallback's ring. **In W1b, on Neon:** a
  test organization with no cursor stores nothing and its route answers what a store failure answers today (asserted
  against today's behaviour, not assumed), and organization 2's cursor and ring are byte-identical afterwards. **In
  W8a, after `0053`, on Neon:** test organizations A and B each own a cursor, A's report advances only A's, A and B
  may hold the same slot, and each ring keeps at most 10,000 rows. A test that writes into organization 2's ring
  removes only its own rows, by writer mark (ADR 0151, ADR 0162).
- **T-6 (proxy).** A page read on A's host spends A's page bucket only (web test, two mapped hosts, fakes); an unmapped
  host with no fallback answers `404` before any limiter hit (no row written).

**W1b status, 2026-12-12 (closed, commit `cd7fffb1`) [doc-quoted: coordinator's close-out brief; test output not re-run by the scribe].**
- **Implemented in slices** A, B, C1, C2a and C2b.
- **QA found one red:** the executor did not refuse invalid organization ids. Fixed with a constructor guard; its 34
  tests pass.
- **Reviews:** logic and clean-code found no blockers; security found nothing exploitable in P1.
- **Rulings from the reviews:** the amendment to W3 ruling (a) (§7 W3, logic S1 and security F1); the gate on a second
  reachable organization while accounts are global (security F2; backlog 388 and 349; `environments-and-resources.md`).
- **Deferred, recorded in the backlog:** 389 (pre-existing flaky property), 390 (slow `apps/web` test files), 391 (one bad
  `kind` row fails the prune night); the prune at many organizations and the missing foreign key on `organization_id`
  (migration `0042`; planned in `0051`) are notes on 348.
- **Commit: `cd7fffb1`** (2026-12-12). Coordinator-run before it: apps/web vitest `Test Files 1528 passed (1528)`, `Tests 38403 passed | 2 skipped`, exit 0; persistence exclusive-lock `1041 passed`, shared-lock `9152 passed | 85 skipped`, app role `81 passed`; tsc, eslint and prettier clean on all changed files.

### W4a, W4b, W5, W6a, W6b (store families; each criterion applies to the family's tables), and W8a

**W4a status (2026-12-13).** Implemented, QA'd, reviewed and verified on branch `claude/m18-w4a-designs-33b152` (HEAD
`6a0d3042`), awaiting the coordinator's merge [coord, relayed]. Not merged; gate numbers and the merge commit are the
coordinator's to record. Wave plan, with as-shipped "Superseded" notes: [`M18-W4a-designs-plan.md`](M18-W4a-designs-plan.md).

**Owner read-backs never pass over an empty set.** Every "read back as owner" and every owner count in this plan first
asserts the number of planted or expected rows is non-zero, and reads inside a transaction that sets the planted
organization's context — so it still sees the rows if S0.1 shows the owner is bound by `FORCE` after 0054.

- **F-1 (application scoping, before any policy).** Every converted store's contract suite first **plants rows for a
  second test organization in every tenant table the store touches**, then operates under organization A and asserts:
  A's reads exclude B's rows; every A write leaves B's rows byte-identical; every row A writes carries A's id (both
  read back as owner, per the rule above). Runs in the fake and in Neon **as the owner credential with no policy
  present** — so it passes by the statement rule alone. In the family waves only the expand is applied, so B's rows
  take key values distinct from A's wherever the old key is still global, and **B's singleton rows cannot exist yet**;
  W8a re-runs F-1 with B's singletons planted once 0049, 0050 and 0053 have dropped the singleton keys. (The first-publish
  seed's whole-table `not exists` is caught in W6a, since B's book versions can be planted with distinct sequence
  numbers; the whole-table `update price_book_draft` only in W8a.)
- **F-2** Every converted getter requires an organization argument (type-checked); no getter keeps a process-wide
  instance that serves two organizations.
- **F-3 (W8a, after 0048)** The same e-mail registers in two organizations as two accounts; within one organization a
  second registration is refused as before; the answer for a taken e-mail in A does not depend on whether B has it.
- **F-4 (W4b)** A session cookie issued on organization A's host is anonymous on organization B's host (web test with
  two mapped hosts on the fakes, `TRUSTED_HOST_SOURCE=host`).
- **F-5 (W5; same-key cases in W8a after 0052)** Staff of A list only A's kitchens; a contact retry in A creates or
  updates only A's row. After 0052: the same `reference` and the same `client_request_id` may exist in A and B; a retry
  in A with B's `client_request_id` leaves B's row byte-identical; the same digest `day_key` is claimed once per
  organization.
- **F-6 (W8a, after 0049)** Each singleton holds one row per organization; Lemnaria's dashboard publishes, drafts and
  toggles exactly as before; the first-publish seed (`price-book-statements.ts:395-415`) seeds A's book while B already
  has versions and a draft, and leaves B's draft byte-identical.
- **F-7 (W8a, after 0050)** Preset `sort_position` and translation `sequence_number` restart per organization; the
  translation seed id may exist in A and B; Lemnaria's order and overlay are unchanged.
- **F-8 (every `do update`)** With B's row planted under a global key (`design_id`), A's upsert naming that key leaves
  B's row byte-identical and reports A's ordinary "not found" or "conflict" answer.

**Column grants. *Amended 2026-12-11 (W0 finding).*** A table-level `SELECT` or `INSERT` covers a column added later;
a column grant does not. S0.4 measured that, without `SELECT (organization_id)`, an upsert whose conflict target lists
`(organization_id, client_request_id)` is refused 42501 on a policy table and on a table with no RLS, and `on conflict
on constraint <name>` is refused 42501 on the policy table; a targetless `on conflict do nothing` succeeds [doc: report
S0.4]. A targeted `do nothing` was not measured [inf: it needs the grant too]. The statement
rule also puts `organization_id` in every `where` (which needs `SELECT` on it) and in every `insert`'s column list
(which needs `INSERT` on it) [inf: PostgreSQL's column privileges; W0 measured only the select list and the conflict
target; the privilege test's planned statements falsify it]. Grants by family, from the grants runbook and
`application-role-privileges.test.ts` [src]:

- **`SELECT (organization_id)`**: only `contact_submissions`, the one tenant table whose `SELECT` is granted by column
  (runbook `GRANT SELECT (…)` and `SELECT (priced)`; test, `columnsHolding(…, "SELECT")` on it). Owned by **W5**, moved
  from W8b. Every other tenant table, including every one whose W4a–W6b expand adds a composite conflict target
  (rounds, entries, the price singletons and versions, presets, translations; `csp_reports` in W1b), holds table-level
  `SELECT`, so the same does not apply to them.
- **`INSERT (organization_id)`**, for tables whose `INSERT` is granted by column: **W4b** `accounts`; **W5**
  `staff_audit_events` (also written by W6a's and W6b's statements, so W5's grant serves them), `design_notes`,
  `design_request_states`, `design_staff_seen`, `staff_change_digest_rounds`, `staff_change_digest_entries`; **W6a**
  `design_price_notices`, `price_book_versions`, `catalogue_availability_changes`; **W6b** `presets`,
  `preset_working_copies`, `translation_versions`. The other tenant tables (W3's, W1b's and W4a's, `contact_submissions`,
  `contact_submission_views`, `account_sessions`, `account_email_tokens`) hold table-level `INSERT`, or no `INSERT` (the
  singletons and the CSP cursor). For `account_sessions` the runbook's issued grant is table-level (`GRANT SELECT,
  INSERT ON TABLE public.account_sessions`) though its staff checklist lists columns; W4b's privilege test confirms.

Each owning wave writes the statements into the grants runbook as an owner-run section (step 1b of §5.4: after the
expand, before the merge deploys), applies them to `app_m18` on M18's databases, and extends the privilege test so it
asserts the exact new set and **plans the converted statements as the application role** (a missing grant is then a
42501 in a test, not in production). Nothing else is granted: no `UPDATE (organization_id)`, no table-wide grant.

**The expand window. *Amended 2026-12-11 (W0 finding).*** From a family's expand until W8a's contract, the old global
key and the per-organization key both exist and **no policy does** (0052 precedes 0054 on M18's databases and in the
one step-3–5 invocation). S0.4's measured 42501 for a second organization reusing a key is the policy-plus-old-target
case, which M18's order never produces. In the state that does occur, a second organization reusing a value of a
still-global key fails on the old key: 23505 for a converted statement whose conflict target is the composite (the old
key is not the arbiter), and a silent "nothing inserted" for a targetless `on conflict do nothing` (the account insert
reads as "e-mail taken") [inf: not measured; falsified by a W4b or W5 test that plants the reuse]. **Ruling: accepted,
not fixed before the contracts.** Only organization 2 is reachable in P1, production holds this state only between
steps 2 and 3 of one attended session, and organization 2 is the only manufacturer there. Consequences:

- Contact `client_request_id` and `reference` (random or client-chosen) and the account e-mail: no new criterion. F-1
  already plants B with distinct values of still-global keys; F-3 and F-5's same-key cases stay in W8a. A test that
  plants a reused value before the contract is the wrong test (§8).
- **The digest `day_key` is derived from the run's instant**, so every manufacturer in one run claims the same key
  (`kitchen-change-statements.ts:111` today [src]). On M18's databases organization 2 is a manufacturer too (0036's
  seed), so a job run that lists organizations from the Neon directory would claim a round for organization 2 (ADR
  0151) and collide with it. Therefore: **the job receives its `OrganizationDirectory` (§5.2), and every Neon test
  hands it a directory listing only that test's organizations, in a fixed order; no job run in a test writes into
  organization 2.** On the fakes (no old key) W5 asserts the success arm: two test manufacturers each get their own
  round. On Neon, before 0052, W5 asserts the expand-window behaviour: with test manufacturers A then B, A's digest is
  done, B's claim fails loudly as B's own failure, and the run answers failure — **never a silent "day already
  claimed" skip**. W8a item (5) replaces that Neon arm with the success arm once 0052 applies (it turns red then, by
  design), beside F-5's "claimed once per organization".

### W7 Cross-check

- **W7-1** `backup-designs`, `backup-presets`, `backup-price-dashboard`, `staff-change-digest` and `prune-rate-limits`
  list organizations by their §5.3 predicate and run each under its own executor; each run reports per-organization
  counts; one organization's injected failure leaves the others done and the run answers failure. No job touches a
  tenant table outside an organization's executor (asserted by its statement list).
- **W7-2** Each scoped job transaction first reads `current_setting('app.org_id', true)` and fails unless it equals
  the job's organization. On `lemn_conf_m18_test`, with rows planted for at least two organizations, each job's
  per-organization count per table equals the non-zero count the test reads as owner under X's context
  `where organization_id = X`; the same holds after 0054 is applied (the W8b dry run). A job that
  reads fewer rows than the owner count fails its own run. *Amended 2026-12-11 (W0 finding):* every job
  run on Neon gets a directory listing only the test's organizations (§7 *The expand window*), never organization 2.
  Two jobs cannot pass on Neon before the contracts: `staff-change-digest` (one `day_key` per run, so the second
  manufacturer fails until 0052) and `backup-price-dashboard` (no test organization can hold the singletons before
  0049, F-1, and the job throws on any count but one). For those two, W7-1 and W7-2 run on the fakes in W7, and their
  Neon arms run first after W8a's contracts and again at the W8b dry run; W7's QA lists the deferred arms.
- **W7-3** Backup names carry the organization through the port's prefix; restoring Lemnaria's export into a fresh
  database on the staging branch restores only organization 2's rows (owner-run drill, quoted).
- **W7-4** M-6's census passes.
- **W7-5** Main's pre-M18 live suites pass against a database holding only §5.4 step 1's migrations.

### W8a Contract and foreign keys (also F-1's singleton re-run, F-3, F-5's same-key cases, F-6, F-7 and T-5's Neon cases above)

- **W8-1** Every tenant table has an FK `organization_id → organizations (id)`; every FK that references a tenant
  table includes `organization_id`; a cross-organization reference insert is refused.

### W8b Policies and break-glass

- **W8-2** Every tenant table: `relrowsecurity` and `relforcerowsecurity` true and exactly one policy, whose
  expression equals the canonical inline text of §5.1.
- **W8-3** The runbook's apply refuses step 1 unless the ledger ends at `0035` (or the cut's last pre-M18 file) and
  step 0's restore point is recorded, and refuses steps 3–5 unless the ledger ends at `0047` and the deployed commit is
  M18's. Steps 3–5 are one runner invocation from the merge commit (§5.4).
- **W8-4** `application-role-privileges.test.ts` asserts `app_designs` owns no table and has no `BYPASSRLS`, the exact
  grant set including any W0-decided `SELECT (organization_id)`, and no grant on any schema other than `public`.
  *Amended 2026-12-11 (W0 finding):* the exact set includes W5's `SELECT (organization_id)` on `contact_submissions`
  and the family waves' `INSERT (organization_id)` grants (§7, *Column grants*); W8b adds none.
- **W8-5** The break-glass runbook, run on `lemn_conf_m18_test`, returns every tenant table to `relrowsecurity` false
  with a default of 2, and F-1 still passes afterwards; its time is quoted. Re-applying 0054 afterwards restores W8-2.
  The drill is repeated once after 0055 (W9), when restoring the default matters.

### W9 No default and proof

- **W9-1 (RLS alone, property).** As the non-owner test role, with **raw unscoped SQL** (no `where organization_id`),
  for tenant tables **read from the catalogue** (compared with §3 both ways), random pairs of distinct test
  organizations and random operation orders (fast-check, seeded): context A sees only A; B's rows are 0 affected by
  A's update and delete; an insert naming B under A is refused; no context sees 0 rows and cannot insert.
- **W9-2** After 0055 an insert that does not name `organization_id` fails `not null`, under any context or none.
- **W9-3** The catalogue check runs in CI on every push and fails on a planted table without `force` (planted in the
  test's own schema, dropped after).
- **W9-4** A static check over `migrations/*.sql` fails when a migration after 0055 creates a table that is neither in
  the platform allowlist nor enabled, forced and given a policy, **or runs `insert`, `update` or `delete` on a tenant
  table without naming `organization_id`** (I2).
- **W9-5** Web: host A + B's session → anonymous; host A + B's share token → not found; host A + B's staff session →
  staff pages refused.
- **W9-6** A planted row of a non-test organization survives every cleanup (ADR 0151).

## 8. QA focus per wave

- **W0:** cross-talk under concurrency is the only failure that matters; QA tries to make two organizations' values
  meet (interleaving, retries, the pooled host, a reused `pg` connection).
- **W1:** the CI log line before any migration push; the screen's verdict on each migration; a re-apply; the identity
  collision.
- **W3:** a statement that slips the parameter rule; a host spelled differently (`LEMNARIA.md`, a trailing dot, a
  port, an IPv6 literal) resolving differently; a misconfigured host source that falls back instead of refusing.
- **W1b:** a hit, total or prune that runs with no organization (under `FORCE` it reads or deletes nothing and
  reports success); a judge that reads `policy.figure` around the seam; the proxy counting before it resolves; two
  organizations' CSP reports meeting in one slot; a bucket shared across organizations for the same e-mail.
- **W4–W6:** a whole-table `exists`, `update` or `count` that still assumes one row; a conflict target without the
  organization; a `do update` without its guard; a cache answering across organizations; Lemnaria's flows unchanged.
  *Amended 2026-12-11 (W0 finding):* a converted statement whose column grant is missing but whose test runs only as
  owner (the privilege test must plan it as the application role); before 0052, a test planting B with A's value of a
  still-global key (it fails on the old key and proves nothing); in W5, a digest that skips the second manufacturer
  silently.
- **W7:** a cron that silently reads fewer rows than exist. *Amended 2026-12-11 (W0 finding):* a two-organization arm
  quietly dropped rather than listed as deferred to the W8b dry run.
- **W8a–W9:** the anti-invariants: the owner role passing a test the application role must fail; a test that cannot
  fail because its table list and the catalogue come from the same source (`engineering-conventions.md`, *Three guards
  that look thorough and cannot fail*); a break-glass that leaves one table forced.

## 9. Owner questions

| # | Question | Recommendation | Blocks |
| --- | --- | --- | --- |
| **Q1** | **Answered 2026-12-11 (owner, relayed): "this is the idea, a user will be able to do this as each organization pays separately so they should have their own limits (why not in future provide packages with custom limits)"**, refined the same day: *"related to common limits, we can have global limit without organization, but we need to add an override table that will take priority over default limits and on this table to have only organization id. So by default each organization gets the default, but if there is an override it uses the override."* Read as: counting per organization (the same client may spend each organization's limit separately); figures are global defaults with no organization; a per-organization override table takes priority. The earlier "all tables" stands for `csp_reports` and `csp_report_cursor` too — source shows no reason against it (§3, *The CSP sink*). Original question: should the three telemetry tables stay platform tables (ADR 0197 d9)? | Done in M18: W1's `0042`, W1b, W8a's `0053`; the seam `effectiveFigureOf` (§5.2). The override table, its editing screen and custom-limit packages: P2/P3, backlog 377 | — |
| Q2 | **Answered 2026-12-11 (owner, relayed): "yes, unknown addresses open Lemnaria until P2"** — the recommendation stands. Is an unmapped host resolving to Lemnaria acceptable for P1, turned off on production in P2? | Yes; with `TRUSTED_HOST_SOURCE` absent it keeps every host working with no host data | W3 |
| Q3 | **Answered 2026-12-11 (owner, relayed): "yes"** — the recommendation stands. Organization 1's slug, until the platform domain is chosen | A neutral `platform`, renamed when the name is chosen | W1 |
| Q4 | **Answered 2026-12-11 (owner, relayed): "yes"** — the recommendation stands. Same e-mail at two organizations = two accounts (ADR 0197 d4)? | Yes (research 01 §2) | W4b |
| **Q5** | **Answered 2026-12-11 (owner, relayed): "for database use staging branch"** — databases inside `lemn-conf-v2-staging`, no paid plan for M18. Neon allows 500 databases per branch (Neon docs, *Manage databases*, read by the coordinator via Context7, 2026-12-11). Original question: M18 needs a probe, a test and a dev/e2e database. Databases inside the existing staging branch (free), or a paid Neon plan that allows more branches? | Databases inside the staging branch for M18 (E3): enough, and nothing is bought. A paid plan is needed before the platform launch anyway (7-day PITR, roadmap *Launch* gate) and is worth deciding with OD-6, since report 07 §6 puts the database itself in question | W0 |
| **Q6** | **Answered 2026-12-11 (owner, relayed): "we are not in production yet so we are able to make changes that can't be reverted"** — no soak; steps 3–5 follow the deploy in the same attended session, as one runner invocation (§5.4). The restore point (step 0) and the break-glass runbook are kept. Original question: how long does M18 code run on production on the expanded schema before the contract, policies and the default drop? | — | — |
| **Q7** | **Answered 2026-12-11 (owner, relayed): "Yes, add the ceiling"** — build it before gate G2 (P2, backlog 349); not needed in M18. Original question: should a **platform-wide ceiling** stay beside each organization's bucket — a second, higher bucket counted with no organization — for the limits that guard resources every organization shares? | **Recommended (architect's recommendation, not an owner ruling): yes, before a second organization is reachable**, for (a) the mail-sending buckets: one sender serves every organization until P2's provider, and ADR 0187 d6 records that exhausting it blocks customers' verification and reset mail (`mail-configuration.ts:8-15`, cited there) — after Q1, in every organization at once; (b) the preset-creation cap, the mint and the save, whose rows land in the one shared database and the one Blob export quota (ADR 0187 d6; ADR 0197 d2); (c) P2's organization sign-up, which has no organization to count under, so without a platform bucket a client could create organizations to multiply every other limit. The ceiling's figure is the owner's (a multiple of the default). It needs its own platform table with no organization and no policy: a forced `rate_limit_counters` cannot take a row of no organization, or of another, under a request's context (`with check`, §5.1). Nothing in P1 needs it (only organization 2 resolves, so its bucket is already the platform's total) | P2, before gate G2 (backlog 349, 368); not M18 |

## 10. Risks

| Risk | Mitigation |
| --- | --- |
| A statement forgets the organization | The statement rule; W3-1, W3-2; F-1 with test ids ≥ 3; 0055 makes it a `not null` failure; RLS as the backstop |
| The HTTP driver does not scope `set_config` | W0 measures it and a `pg` pool before any store changes; §5.5 keeps the interface |
| Policies empty every read on an environment with old code | Nothing before merge; §5.4 order; W8-3 refuses the apply; the break-glass runbook, drilled (W8-5) |
| M18 migrations break other branches | M18's own databases and CI secrets (E3, E4, W1-0); merge-time coordination (§5.4) |
| A contract after deploy makes rollback impossible | Accepted by the owner (Q6); step 0's restore point; the last rollback-safe point named in §5.4; the break-glass runbook (W8-5) |
| Per-organization limits multiply one client's total by the organizations they can reach | One organization reachable in P1; Q7's platform ceiling, owner-ruled, before G2; sign-up counted platform-wide (Q7 c) |
| The prune or a CSP write runs with no context and silently does nothing | The prune iterates (W1b T-4, W7-1, W7-2); the CSP route resolves the host (T-5) |
| Counters restart at the deploy (every key changes) | Accepted: at most one extra window per bucket on that day; no figure changes (§5.2) |
| Crons back up nothing and report success | W7-2's context echo and owner-count comparison; W7-3's drill |
| A cache answers across organizations | M-6 census; per-cache two-organization tests |
| The isolation suite passes as owner and proves nothing | F-1 proves application scoping deliberately as owner; W9-1 proves RLS as the non-owner role with raw SQL; S0.1 records the owner's attributes |
| Call-site churn hides a behaviour change | Mini-reviews on W1, W1b, W4–W6; M-1's unchanged e2e |
| M17 conflicts | E2: cut after M17 merges |

## 11. Verification and close

**Added 2026-12-11 (W1 security review S1, S8):** M18's branch narrows `ALLOWED_TEST_DATABASE_NAMES` to
`lemn_conf_m18_test` alone. **M18's last commit before merge restores** `lemnaria_test` and `lemn-conf-v2-staging` (the
push to main runs the live suites against the shared database, which by then receives 0036+ in §5.4's sequence); the
archive commit then removes `lemn_conf_m18_test`, the `ci.yml` branch condition, the M18 CI action or script, the boundary
step and the `gate:boundary` addition.
**The same commit has a second half (found 2026-12-23):** delete `SHARED_TEST_DATABASE_NAMES` and its two uses from
`packages/persistence/src/migration-target.ts`, and return the tests that assert the narrowed state to the restored one
(`migration-target.test.ts`, `migration-target-cli.test.ts`, `qa-8b-test-database-guard.adversarial.test.ts`).
**Done 2026-12-23.** Two more files asserted the narrowed state and were returned too: `test-database-url.test.ts` and
`test-database-connection-errors.test.ts`. The test skipped while one name was listed
(`e2e-server-database-url.test.ts`) runs again and was shown red under the audit's mutation B2. `lemn_conf_m18_test`
stays listed until the archive commit, because the branch's CI uses it.

The coordinator runs `pnpm check` and `pnpm ci:local` at each wave close and quotes them; e2e is re-run alone before
any red is diagnosed. At the close: the test audit (`skills/lemnaria-test-audit/SKILL.md`); §5.4 applied per
environment by the owner with M-2 and M-3 counts quoted; the restore drill (ADR 0013) re-run with policies into a
fresh database on the staging branch; STATUS, the roadmap's P1 row and the archive updated by the scribe; ADR 0197
accepted or its open points carried.

## Dated amendments, 2026-12-15 (W8b close; the text above is not edited)

Recorded from [`M18-W8b-rls-and-deploy-plan.md`](M18-W8b-rls-and-deploy-plan.md) §13 and §16 [coord, relayed; the scribe
re-ran nothing].

- **W8-5.** The break-glass drill ran on `lemn_conf_m18_w8a`, not `lemn_conf_m18_test`, by the Q2 ruling (D16). The
  `m18_test` drill is the coordinator's at merge.
- **M-3.** The equality rule (*"the per-table row counts read before step 1 … equal the counts `where organization_id = 2`
  read after step 5"*) is replaced by **"nothing that existed at step 0 was lost or moved"**: *"coordinator ruling
  2026-12-15; the equality rule cannot hold on a live site."* The plan's R1.7 classes the tables from the code: exact 14,
  weaker 10, pruned 3.
- **W8b row (§6).** Implemented, QA'd and reviewed (no blockers), **not merged**, on branch `m18-w8b-rls` at `e7f93f79`.
  Migration `0054` was applied and drilled on `w8a` only. Open: S0.1 on preview and production; the `m18_test` apply and
  drill at merge.

## Dated amendments, 2026-12-16 (W9 close; the text above is not edited)

Recorded from [`M18-W9-no-default-plan.md`](M18-W9-no-default-plan.md) §12 and §13 [coord, relayed; the scribe re-ran
nothing]. W9 is on branch `claude/m18-w9-no-default-55ed25`, **not merged**.

- **W9-2 (per D1).** After `0055` an insert that omits `organization_id` fails 23502 for a role row security does not
  bind (the owner), and 42501 with the row-security message for the application role. The §5.1 row `0055`'s "fails
  `not null`" carries this as a footnote.
- **W8-5.** The break-glass drill was repeated after `0055` on `lemn_conf_m18_w8a` (W9-7; plan §13).
- **§6 W9 row.** The production files include `packages/persistence/src/staff-fixtures-for-tests.ts` (D8) besides
  `0055` and `attended-migrations.ts`.

## 12. Review disposition (2026-12-11)

The review's findings, each checked against source at `8c977f4b` before acting. Migration numbers in this table are
the review revision's; the Q1 renumbering (§5.1) moved `0042`–`0051` up one and `0052`–`0053` up two.

| Id | Disposition | Where |
| --- | --- | --- |
| B1 | **Fixed.** Confirmed in source (`price-book-statements.ts:404,409`). Owner ruling: application scoping primary, RLS backstop (owner, 2026-12-11, relayed). Statement rule; executor passes the id as parameter and context; F-1 pre-policy as owner; 0053 removes the default with no replacement | §1, §5.1 (0052, 0053), §5.2, §7 F-1, W3-1, W3-2, W9-1, W9-2; ADR 0197 d2, d7, d11 |
| B2 | **Fixed, and extended.** Confirmed (`kitchen-change-statements.ts:111,217`; also `neon-contact-submission-store.ts:201`). Expand/contract per key; every migration listed with pre-M18 tolerance. **Found while fixing:** the runner applies every file in the checkout in order and refuses a gap (`migration-plan.ts`, `assertNothingEarlierIsStillPending`), and the owner migrates through it (grants runbook, step 1), so per-family expand/contract pairs could not be applied in deploy order. Migrations are renumbered so each §5.4 step is one contiguous range, the contracts move to W8a, and each step runs from a tagged commit | §5.1, §5.4, W8a, F-3, F-5–F-7 |
| B3 | **Fixed.** M18's own test and dev/e2e databases from W1, CI secrets, nothing before merge; break-glass runbook drilled; merge-time coordination named (the breakage moves to merge, it does not vanish) | §2, §4, §5.4, W8b, W8-5 |
| B4 | **Fixed.** Confirmed (ADR 0054:80-83). Databases inside the staging branch; paid plan as owner question Q5; nothing provisioned | §4 E3, §9 Q5 |
| I1 | **Fixed, one part rejected.** Explicit predicates; four crons iterate. Rejected: reading the job's own `organizations` row as proof the context is live — that table has no policy (ADR 0197 d9), so the read succeeds with no context. The proof is the `current_setting` echo in the same transaction; W7-2's zero-row check is replaced by owner-count comparison, which a test can evaluate | §5.3, W7-1, W7-2 |
| I2 | **Fixed.** S0.1 records migration and owner roles per environment; W9-4 refuses tenant DML without `organization_id` | S0.1, W9-4 |
| I3 | **Fixed.** Confirmed (`0034:76`, `0008:51`, `neon-contact-submission-store.ts:201`). Both keys per organization; the views FK goes composite with it | §3, §5.1 (0044, 0046, 0049, 0051), F-5, F-7 |
| I4 | **Fixed.** Confirmed (four caches). Census M-6; each cache in its family wave; log lines in W7 | §3, §5.3, M-6, W5, W6a, W6b, W7 |
| I5, I6 | ADR 0198 — fixed there (decision 7, decision 2, erasure note, Open 8) | ADR 0198 |
| I7 | **Fixed.** (a) `TRUSTED_HOST_SOURCE`; (b) executor contract, W0 measures `pg`; (c) layout behind `BackupBlobClient`; (d) per-organization unit of work in M18, resumption in P2; (e) roadmap OD-2 | §5.2, §5.3, §5.5, S0.2, M-7; roadmap OD-2, OD-6 |
| I8 | **Fixed.** Jobs never resolve by host; four iterate; roadmap §2 wording; 0150 in the amendment list; W4a/b, W6a/b in ADR 0197; Turnstile hostname row (ADR 0172) for P2 | §5.3, §6; ADR 0197; roadmap §2 |
| M1 | **Applied**, names kept stable: W2 → W1; W8 → W8a/W8b; W10 → P2. Moving W10 defers the shop number, which ADR 0197's table attributes to ruling H; it is a constant, not a row, so H's backfill is unaffected | §2, §6 |
| M2 | **Applied.** Inline policy expression; no `app` schema, function or grant; 0036 may pass the screen | §5.1, W1-6 |
| M3 | Noted: S0.2's HTTP form expected to pass; S0.5 is informational and not an exit condition | S0.2, S0.5 |
| M4 | **Discharged in M18 by Q1**: every bucket key carries the organization, so login and registration buckets are `(organization, e-mail)` (W1b T-1) | §5.2, W1b |
| M5 | Noted: 27 tenant tables since Q1 (the 3 telemetry tables included); waves now 13 with W1b | §3, §6 |
| M6 | Applied | §2 *Out* |
| New | **Found while revising:** the unattended screen cannot add a foreign key (`migration-safety.ts:505-509`; `0015` header). The plan's earlier W2 claimed a guarded `DO` block would add the FK to `organizations` unattended; that FK moves to attended 0050 | §3, §5.1 |
| Q1, Q6 | **Owner rulings, 2026-12-11.** Q1: telemetry tables are tenant tables; counting per organization; global default figures with a per-organization override (seam in M18, table in P2/P3); E5 retired; W1b real; renumbered. Q6: no soak; steps 3–5 in one invocation; step 0 made explicit | §2–§7, §9, §10; ADR 0197 d9, d11, d13 |
