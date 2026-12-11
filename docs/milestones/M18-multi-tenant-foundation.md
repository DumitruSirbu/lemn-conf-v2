# M18 — Multi-tenant foundation (platform phase P1)

> **STATUS: PLANNED — 2026-12-11, revised the same day after the independent review**
> ([`../research/2026-12-platform/review-2026-12-11-adr-0197-0198-m18.md`](../research/2026-12-platform/review-2026-12-11-adr-0197-0198-m18.md);
> disposition in §12). Nothing built, no branch. Entry gates in §4. Program context:
> [`../PLATFORM_ROADMAP.md`](../PLATFORM_ROADMAP.md). Governing record:
> [ADR 0197](../decisions/0197-the-platform-is-one-shared-schema-of-organizations-isolated-by-row-level-security-org-1-is-the-consumer-platform-and-lemnaria-is-its-own-organization.md)
> (Proposed). Every wave follows [`../WORKFLOW.md`](../WORKFLOW.md); QA gates review.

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
request's host decides the organization through a per-deployment trusted source; and two suites prove isolation
separately — application scoping alone (before any policy exists) and RLS alone (raw unscoped SQL as a non-owner role).

## 2. Scope

**In.** The organization and domain tables; `organization_id` on the 24 tenant tables; per-organization keys by
expand and contract; the organization-scoped executor; the host resolver and its trusted source; every Neon store,
fake and `apps/web` instance module converted; the in-process caches keyed by organization; four crons iterating
organizations; foreign keys to `organizations` and composite foreign keys where foreign keys exist; RLS policies and
the break-glass runbook; the column default removed; the two isolation suites and the CI catalogue check; M18's own
databases and their CI wiring; the dated amendments ADR 0197's table assigns to M18.

**Out (later phases, see the roadmap).** Sign-up, onboarding, subdomains, custom domains, branding, the platform
super-admin and any `BYPASSRLS` role (P2) — **acceptable only because organization 2 is the sole organization a
request can reach in P1** (no host maps to any other; organization 1 has none); billing (P3); anything visible in
organization 1 (P4); the marketplace and ADR 0198 (P5); per-organization rate limits, mail sender, notice address,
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

## 3. What the code is today [src]

27 tables, by family (the families are the wave slices of §6). **Platform** = no organization (ADR 0197 decision 9).

| Family | Tables | Global keys that become per-organization |
| --- | --- | --- |
| Designs | `designs`, `design_share_links`, `design_thumbnails`, `design_notes`, `design_request_states`, `design_staff_seen`, `design_price_notices` | — (random ids) |
| Accounts | `accounts`, `account_sessions`, `account_email_tokens` | `accounts_email_normal_form_is_unique` |
| Contact and staff | `contact_submissions`, `contact_submission_views`, `staff_audit_events`, `staff_change_digest_rounds`, `staff_change_digest_entries` | `contact_submissions` primary key `client_request_id` (client-supplied, `0008:51`) and `reference`; digest `day_key` PK and its child PK and FK |
| Price dashboard | `price_book_versions`, `price_book_draft`, `catalogue_availability_head`, `catalogue_availability_changes`, `kitchen_defaults` | `sequence_number` unique; three singleton PKs; `catalogue_availability_changes.revision` PK |
| Presets and translations | `presets`, `preset_working_copies`, `translation_versions`, `translation_draft` | `presets_sort_position_unique` (partial, `where sort_position is not null`); `translation_versions.sequence_number`; `translation_versions.id` (seeded as the literal `'translationVersion001'`, `0034:76`); the draft singleton PK |
| Platform (pending Q1) | `rate_limit_counters`, `csp_reports`, `csp_report_cursor` | — |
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
  `prune-rate-limits` (platform table only). The backups write through the injected `BackupBlobClient` port
  (`backup-designs.ts:58`); only its default adapter imports `@vercel/blob`.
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
| E1 | ADR 0197 accepted or amended | W1 onward (W0 may run first) | Owner |
| E2 | M17 merged to main and M18's branch cut from it; ADR 0196 reserved for M17 (backlog 340). Migration numbers below assume M17 adds none: re-check at the cut | Branch cut | Coordinator |
| E3 | **M18's databases, as new databases inside the existing `lemn-conf-v2-staging` branch** — never a new branch (ADR 0054: the free tier's child-branch limit is reached) — unless the owner answers Q5 with a paid plan. Proposed names `lemn_conf_m18_test` (live suites; W0's probe runs there in its own schema) and `lemn_conf_m18_dev` (local dev server and e2e). On the branch, one **SQL-created** role (ADR 0008: a console-made role joins `neon_superuser`) with `LOGIN NOBYPASSRLS` and the production grant set; roles are per branch, so it serves both databases [inf: Neon docs not re-checked in this session; the owner confirms on creation]. Strings in new gitignored files in M18's own worktree (new files there, nothing overwritten) | W0 | Owner |
| E4 | **New, add-only CI secrets** for M18's branch (proposed `M18_TEST_DATABASE_URL`, `M18_TEST_APPLICATION_DATABASE_URL`). W1's first item makes M18's CI jobs read them instead of `TEST_DATABASE_URL`, **keyed on M18's branch name**, so main's CI keeps reading `TEST_DATABASE_URL`; the condition stays through the merge (removing it on the branch would send that commit's CI to the shared database) and is removed in the archive commit on main after the merge; **no commit holding a migration is pushed until a CI log's "reached database" line names `lemn_conf_m18_test`** | First push of W1 | Owner (secrets); W1 (wiring) |
| E5 | Q1 answered (§9) | Only the three telemetry tables | Owner |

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
range of numbers: all expands (0036–0046), then the contracts and foreign keys (0047–0051), then the policies (0052),
then the default (0053). The family waves write only their expand; the contracts are written together in W8a, after
the code that no longer needs the old keys.

| Migration | Wave | Content | Class |
| --- | --- | --- | --- |
| `0036_create_organizations` | W1 | `organizations (id bigint generated by default as identity (start with 3), slug unique + DNS-label check, kind in ('consumer','manufacturer'), display_name, status, is_fallback_for_unmapped_hosts, created_at default now())`; partial unique indexes on `kind = 'consumer'` and on the fallback flag; `organization_domains (host primary key, lower-case/no-port/no-trailing-dot check, organization_id references organizations, kind, verified_at, is_canonical)`; seeds `(1, consumer)` and `(2, 'lemnaria', manufacturer, fallback)` as a literal `insert … values … on conflict do nothing`. **No `app` schema, no function** (M2) | The screen's verdict, asserted (W1-6); expected unattended |
| `0037`–`0041_add_organization_to_<family>` | W1 | per family: `add column if not exists organization_id bigint not null default 2`. **Column only** — the foreign key to `organizations` is attended and lands in `0050` | Unattended |
| `0042_designs_keys_expand` | W4a | `unique (organization_id, id)` on `designs` (composite FK target) | Unattended |
| `0043_accounts_keys_expand` | W4b | `unique (organization_id, email_normal_form)`; `unique (organization_id, id)` | Unattended |
| `0044_contact_and_digest_keys_expand` | W5 | `unique (organization_id, client_request_id)`, `unique (organization_id, reference)` on contact submissions; `unique (organization_id, day_key)` on rounds; `unique (organization_id, day_key, design_id)` on entries | Unattended |
| `0045_price_dashboard_keys_expand` | W6a | `unique (organization_id)` on the three singletons; `unique (organization_id, sequence_number)`; `unique (organization_id, revision)` | Unattended |
| `0046_presets_and_translations_keys_expand` | W6b | `unique (organization_id, sort_position) where sort_position is not null`; `unique (organization_id, sequence_number)` and `unique (organization_id, id)` on translation versions; `unique (organization_id)` on the draft | Unattended |
| `0047_accounts_keys_contract` | W8a | drop `accounts_email_normal_form_is_unique` | Attended |
| `0048_price_dashboard_keys_contract` | W8a | drop the three singleton PKs (the `singleton` column and its check stay: `price-book-statements.ts:411` still returns it) and promote `organization_id` to PK; drop the global `sequence_number` unique; availability changes PK → `(organization_id, revision)` | Attended |
| `0049_presets_and_translations_keys_contract` | W8a | drop `presets_sort_position_unique`, the global translation `sequence_number` unique and the draft singleton PK; translation versions PK → `(organization_id, id)`; draft PK → `organization_id` | Attended |
| `0050_organization_foreign_keys` | W8a | every tenant table: FK `organization_id → organizations (id)`; share links and thumbnails → `designs (organization_id, id)`, sessions and e-mail tokens → `accounts (organization_id, id)`, added beside and then replacing the old FKs | Attended |
| `0051_contact_and_digest_keys_contract` | W8a | add composite FKs views → `(organization_id, client_request_id)` and entries → `(organization_id, day_key)` beside the old ones; drop the old FKs; drop the old keys; promote the new unique indexes to primary keys (`add primary key using index`). Last of its step: pre-M18 code does not tolerate it | Attended |
| `0052_enable_row_level_security` | W8b | per tenant table: `enable` + `force` + one policy for all commands, `using` and `with check` both `organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint)` (inline: no schema, function or grant, M2) | Attended |
| `0053_organization_has_no_default` | W9 | per tenant table: `alter column organization_id drop default`. **No default replaces it** (B1): a statement that does not name its organization fails `not null` | Attended |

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
  tenant store file imports `openApplicationDatabase`, `openDatabase` or `neon(`. Allowlisted platform stores: rate
  limit, CSP report, organization directory, migration runner.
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
  route and page calls the resolver itself.
- **Store getters take the organization**: `getAccountStore(organization)`. No getter derives it implicitly.
- **Jobs never resolve by host** (a cron's host is the deployment's and would silently resolve to the fallback). Each
  job lists organizations by an explicit predicate and runs **one organization as its unit of work**, under its own
  executor, with a per-organization result; one organization's failure does not skip the rest and makes the run
  answer failure. Predicates: `backup-price-dashboard` and `staff-change-digest` — `kind = 'manufacturer'` (organization
  1 has no singleton rows and no staff); `backup-designs` and `backup-presets` — every organization (organization 1's
  export is a legitimate empty snapshot; `backup-presets.ts` reads no singleton [src]). `prune-rate-limits` reads
  only its platform table and does not iterate. Each job is converted **in the wave that converts the store it reads**.
  Resuming a partly done run per organization is P2 (backlog 348); it must never take the organization from a request
  parameter (ADR 0197 d6).
- **Backup layout behind the port (I7c).** The per-organization layout is a prefix the backup passes to
  `BackupBlobClient`; the Vercel Blob adapter changes no more than its prefix argument.
- **Caches (I4).** Every module-level `Map`, `WeakMap` or mutable binding in `apps/web/src/lib/server` holding tenant
  data keys by organization; converted in the family wave that owns the cache.
- **Cookies** unchanged: `__Host-` names, no `Domain`, host-only (ADR 0114, ADR 0172).

### 5.4 Deploy order at merge (per environment; a criterion, not advice)

Preview and production receive nothing during M18. At merge, per environment, in this order. **Because the runner
applies every file in the checkout it runs from (§5.1), the owner runs each step from the tagged commit whose highest
migration is that step's last**: `m18-expand` (W7's close, highest 0046), `m18-contract` (W8a's close, 0051),
`m18-policies` (W8b's close, 0052), and the merge commit (0053). Each tag is created by the coordinator at that wave's
close; W8-3 makes the runbook refuse a step whose predecessor is not applied.

| Step | Migrations (run from) | Pre-M18 code tolerates? | M18 code tolerates? |
| --- | --- | --- | --- |
| 1. Expand, **before the merge commit lands** (merging deploys production) | 0036–0046 (`m18-expand`) | **Yes**: additive; inserts take default 2; every old key still exists; with one organization each new unique index is implied by the old key [inf: falsified by a pre-M18 live suite failing against an expanded database, which W7-5 runs] | Yes |
| 2. Merge: M18 code deployed | — | — | — |
| *Last point where rolling the code back to pre-M18 is safe.* | | | |
| 3. Contract and foreign keys, after the soak of Q6 | 0047–0051 (`m18-contract`) | 0047 yes (targetless `on conflict`, `neon-account-store.ts:269`); 0048, 0049 yes for conflict targets (no statement names those keys in `on conflict` [src: grep, 2026-12-11]; W8a QA re-checks); 0050 yes (old inserts take org 2, whose parents exist) [inf]; **0051 no** (`on conflict (day_key)`, `(day_key, design_id)`, `(client_request_id)` lose their unique index [src]), which is why it is numbered last | Yes |
| 4. Policies | 0052 (`m18-policies`) | **No**: no context → every read empty, every insert refused | Yes |
| 5. No default | 0053 (merge commit) | **No**: inserts without `organization_id` fail | Yes |

**Merge-time coordination.** Step 1 on preview is tolerated by every other branch's code (additive), and no other
branch's live suite reads preview. But when main's CI first runs after the merge, its live suites apply 0036–0053 to
the shared staging test database: every open branch not rebased onto M18 then fails its live suites (the runner's
"checkout is older than the database" refusal), and after step 4 on preview, its preview deployments and local dev
read nothing. The coordinator lists open branches before the merge and the owner chooses to rebase or pause them.
**After step 3, a code rollback means re-deploying M18 code, never pre-M18 code**; if M18 code misbehaves under
policies, the break-glass runbook (W8b) disables RLS and restores the column default, which returns to application
scoping alone — the layer F-1 proved.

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

## 6. Waves

At most five must-fix items each. Where a wave exceeds about five production files the excess is named and a
mini-review is added (`WORKFLOW.md`, *Scope discipline*). **Wave names are kept stable** so the review, ADR 0197 and
the backlog still resolve: W2 is merged into W1 and W10 moved to P2 (review M1); W8 is split into W8a and W8b.

| Wave | Items | Production files | Reading | Tier | Depends |
| --- | --- | --- | --- | --- | --- |
| **W0 Spike** | S0.1–S0.7 (§7). A measurement, not an implementation dispatch, so the five-item limit does not apply; the probe schema and role stay for the owner to keep or remove (agents delete no resource) | None committed; the probe lives in the session scratchpad and its outputs are quoted | ADR 0197 d2, d7, d8, d12; ADR 0008; ADR 0006; ADR 0145; ADR 0146; research 01 §3.1–3.2, §3.5; research 07 §6; `open-database.ts`; `retry-on-transient-failure.ts`; `migrate.ts:155-180`; `environments-and-resources.md` | Coordinator re-runs the probe; architect adjudicates | E3 |
| **W1 Organizations and columns** | (1) `ci.yml` jobs read the M18 secrets on M18's branch; (2) 0036 and 0037–0041 with their migration-text tests; (3) `OrganizationId`; (4) `OrganizationDirectory` Neon + fake; (5) the grants runbook section and the privilege test extended | `ci.yml`, 6 migrations, directory port, Neon directory, fake directory, `index.ts` (excess: migrations, declared) | ADR 0197 d1, d3, d6, d9, d10, d11; ADR 0008; ADR 0020, 0042, 0096; ADR 0054; §3, §4; `migration-safety.ts` (`ADDITIVE_STATEMENT_SHAPES`, `isSafeAddColumnClause`, `isConstraintGuardedDoBlock`); `migrate.ts:155-180`; `0004_add_design_revision.sql`; runbook; `application-role-privileges.test.ts`; `best-practices/ci-and-local-gates.md` | Full + mini-review | W0, E1, E4 |
| **W3 Executor and resolver** | the scoped executor and its statement rule; the census test; `TRUSTED_HOST_SOURCE` and `resolveRequestOrganization`; `proxy.ts` unknown host and header strip; pilot: the thumbnail store and its getter converted end to end | executor, `neon-design-thumbnail-store.ts`, `design-thumbnail-statements.ts`, `request-organization.ts` and `host-source.ts` (new), `proxy.ts`, thumbnail instance + its callers (excess: callers) | ADR 0197 d6, d7; ADR 0155 (`network-source.ts` as the pattern); W0 findings; ADR 0145, 0146, 0181; research 01 §1.1, §3.2; research 07 §3.6; `proxy.ts`; `open-application-database.ts`; Next proxy docs under `apps/web/node_modules/next/dist/docs/` | Full (security reviewer added) | W1 |
| **W4a Designs** | 0042; configuration repository, share links, design row source, sent-kitchen view; their fakes and contracts; getters and call sites; `backup-designs` iterates organizations through the port's prefix | 0042 + 4 stores + `repository.ts`, `design-claim-instance.ts`, `backup-designs.ts` (excess: call sites) | ADR 0197 d4, d10; ADR 0002, 0012, 0114, 0158; `neon-configuration-repository.ts`; `share-link-repository.ts`; `backup-designs.ts:58`; contracts in `tests/support/` | Full + mini-review | W3 |
| **W4b Accounts** | 0043; account store, session store, e-mail change, account kitchen store; fakes and contracts; getters and call sites | 0043 + 4 stores (excess: 32 + 11 + 9 call sites) | ADR 0197 d4; ADR 0172 (sessions, roles, e-mail), 0179, 0187; `neon-account-store.ts` (`:239-269`); `neon-session-store.ts`; `session-cookie.ts` | Full + mini-review | W4a |
| **W5 Contact and staff** | 0044; contact submission store, staff kitchen reader, staff kitchen actions, kitchen change store, staff audit store; fakes, contracts, call sites; the digest job iterates manufacturers; `changed-count-cache.ts` per organization | 0044 + 5 stores + the cache (excess: call sites) | ADR 0197 d10; ADR 0150, 0153, 0157, 0173, 0178 A-12, 0180, 0185; W0 S0.4 finding; `neon-contact-submission-store.ts:201`; `kitchen-change-statements.ts:73,111,217`; `staff-kitchen-actions-statements.ts:150`; `0010`, `0027` | Full + mini-review | W4b |
| **W6a Price dashboard** | 0045; price book, availability, defaults, notices, usage reader, dashboard row source, seed; `price-stores.ts`; `deletion-facts.ts` keyed by organization; `backup-price-dashboard` iterates manufacturers | 0045 + 7 stores + `price-stores.ts`, `deletion-facts.ts` (excess declared) | ADR 0197 d10; ADR 0062, 0148, 0178, 0188 (*Final state*, `globalThis`); `price-book-statements.ts:395-415`; `price-notice-statements.ts:77`; `price-dashboard-row-source.ts:285-296`; `deletion-facts.ts:165-180` | Full + mini-review | W5 |
| **W6b Presets and translations** | 0046; preset repository, staff preset store, preset row source, translation store; `effective-messages.ts` and `translation-created-rows.ts` keyed by organization; `backup-presets` iterates organizations | 0046 + 4 stores + 2 caches (excess declared) | ADR 0112, 0186, 0188; `staff-preset-statements.ts`; `translation-statements.ts`; `0031`, `0034:76`, `0035`; `effective-messages.ts:203`; `translation-created-rows.ts:38` | Full + mini-review | W6a |
| **W7 Cross-check** | (1) the four iterating crons' per-organization counts against owner-read counts, then under the W8b dry run; (2) the cache census test (M-6); (3) organization id on every structured failure log line (`design-failure-log.ts`, `price-book-log.ts` and the rest a census finds); (4) the per-organization backup prefix and its restore drill into a fresh **database** on the staging branch; (5) pre-M18 live suites run against an expanded-only database (§5.4 step 1) | Only what the checks find; otherwise tests, the runbook and the log modules | ADR 0197 d11; ADR 0012, 0013, 0009; backlog 306; `backup-designs.ts`; `cron-auth.ts`; §5.3, §5.4 | Full | W6b |
| **W8a Contract and foreign keys** | (1) 0047 + F-3; (2) 0048 + F-6 and F-1 re-run with a second organization's singletons planted; (3) 0049 + F-7; (4) 0050 + W8-1; (5) 0051 + F-5's same-key cases. Each item also fixes what its tests reveal in the family's statements | 5 migrations + whatever the tests find (declared at close) | ADR 0197 d10, d11; ADR 0008, 0096; research 01 §3.3; §5.1, §5.4; `migration-plan.ts`; `0006`, `0008`, `0010`, `0013`, `0014`, `0023`–`0025`, `0027`, `0029`–`0031`, `0034`, `0035` | Full + mini-review | W7 |
| **W8b Policies and break-glass** | 0052; grants from W0 S0.4; `application-role-privileges.test.ts`; the deploy-order runbook section (§5.4); the break-glass runbook (per tenant table `no force` + `disable row level security` + `set default 2`, generated from the catalogue), **drilled on `lemn_conf_m18_test` and timed** | 1 migration + 2 runbook sections | ADR 0197 d2, d8, d11; ADR 0008, 0153; W0 findings; research 01 §3.1, §3.3, §7 | Full (security reviewer added) | W8a, E4 |
| **W9 No default and proof** | 0053; the RLS isolation suite (W9-1); the catalogue CI check; the static migration check (W9-4); web host-swap tests | 0053 + test files only | ADR 0197 d2, d12; ADR 0006, 0151, 0128; research 01 §3.5; `live-suite-census.test.ts` | Full (security reviewer added) | W8b |

**QA reading, every wave:** this plan §2 *Must not happen*, §5.2's statement rule, §5.4, §7 for the wave; ADR 0197;
ADR 0006 and 0151 (which rows a test may delete); `best-practices/engineering-conventions.md`, *Coverage an
adversarial pass owes*. **Logic reviewer:** ADR 0197 and the ADRs in the wave's Reading cell; §7 for the wave.
**Clean-code reviewer:** `best-practices/engineering-conventions.md`; the wave's diff. **Security reviewer (W3, W8b,
W9):** ADR 0197 d2, d5–d8; ADR 0155; research 01 §2, §3, §7; research 03 §6.2 *Data layer*; research 07 §3.6.

**ADR amendments owed at each wave's close (scribe):** W0 → 0006, 0007 notes and a dated W0 findings note on 0197;
W1 → 0008, 0054 (M18's own databases inside the staging branch), 0162 note (after Q1); W3 → 0054 (`localhost`
resolves through the absent host source to the fallback), 0155 note (the host source reuses its pattern); W4a →
0002, 0012 (per-organization prefix), 0114; W4b → 0172, 0187; W5 → 0153 amendment, 0150, 0157, 0173, 0180, 0185
notes; W6a → 0062, 0148 (wording), 0178; W6b → 0112, 0186, 0188; W7 → 0012, 0013 note; W8a → 0096 note (the
step-ordered numbering and the per-step tags of §5.4); W8b → 0008. **0163's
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
  in 0036's seed and 0037–0041's defaults, and after 0053 no tenant column has a default (catalogue query).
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
  they may bypass; recorded either way — it decides whether a migration's DML after 0052 sees rows, I2).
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
- **W1-6** `unattendedMigrationRefusals` is asserted on each file: 0037–0041 pass (asserted, not assumed from the
  shape); 0036's verdict is asserted whichever it is, and an attended verdict moves it to the runbook. Each re-applies
  as a no-op.
- **W1-7** Every tenant table of §3 has `organization_id bigint not null default 2`; the platform tables have none
  (catalogue query, both directions). Before and after counts per table are equal; no row has an organization other
  than 2. No TypeScript production file changes in W1 except the directory and `index.ts`.

### W3 Executor and resolver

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

### W4a, W4b, W5, W6a, W6b (store families; each criterion applies to the family's tables), and W8a

**Owner read-backs never pass over an empty set.** Every "read back as owner" and every owner count in this plan first
asserts the number of planted or expected rows is non-zero, and reads inside a transaction that sets the planted
organization's context — so it still sees the rows if S0.1 shows the owner is bound by `FORCE` after 0052.

- **F-1 (application scoping, before any policy).** Every converted store's contract suite first **plants rows for a
  second test organization in every tenant table the store touches**, then operates under organization A and asserts:
  A's reads exclude B's rows; every A write leaves B's rows byte-identical; every row A writes carries A's id (both
  read back as owner, per the rule above). Runs in the fake and in Neon **as the owner credential with no policy
  present** — so it passes by the statement rule alone. In the family waves only the expand is applied, so B's rows
  take key values distinct from A's wherever the old key is still global, and **B's singleton rows cannot exist yet**;
  W8a re-runs F-1 with B's singletons planted once 0048 and 0049 have dropped the singleton keys. (The first-publish
  seed's whole-table `not exists` is caught in W6a, since B's book versions can be planted with distinct sequence
  numbers; the whole-table `update price_book_draft` only in W8a.)
- **F-2** Every converted getter requires an organization argument (type-checked); no getter keeps a process-wide
  instance that serves two organizations.
- **F-3 (W8a, after 0047)** The same e-mail registers in two organizations as two accounts; within one organization a
  second registration is refused as before; the answer for a taken e-mail in A does not depend on whether B has it.
- **F-4 (W4b)** A session cookie issued on organization A's host is anonymous on organization B's host (web test with
  two mapped hosts on the fakes, `TRUSTED_HOST_SOURCE=host`).
- **F-5 (W5; same-key cases in W8a after 0051)** Staff of A list only A's kitchens; a contact retry in A creates or
  updates only A's row. After 0051: the same `reference` and the same `client_request_id` may exist in A and B; a retry
  in A with B's `client_request_id` leaves B's row byte-identical; the same digest `day_key` is claimed once per
  organization.
- **F-6 (W8a, after 0048)** Each singleton holds one row per organization; Lemnaria's dashboard publishes, drafts and
  toggles exactly as before; the first-publish seed (`price-book-statements.ts:395-415`) seeds A's book while B already
  has versions and a draft, and leaves B's draft byte-identical.
- **F-7 (W8a, after 0049)** Preset `sort_position` and translation `sequence_number` restart per organization; the
  translation seed id may exist in A and B; Lemnaria's order and overlay are unchanged.
- **F-8 (every `do update`)** With B's row planted under a global key (`design_id`), A's upsert naming that key leaves
  B's row byte-identical and reports A's ordinary "not found" or "conflict" answer.

### W7 Cross-check

- **W7-1** `backup-designs`, `backup-presets`, `backup-price-dashboard` and `staff-change-digest` list organizations by
  their §5.3 predicate and run each under its own executor; each run reports per-organization counts; one
  organization's injected failure leaves the others done and the run answers failure. `prune-rate-limits` touches no
  tenant table (asserted by its statement list).
- **W7-2** Each scoped job transaction first reads `current_setting('app.org_id', true)` and fails unless it equals
  the job's organization. On `lemn_conf_m18_test`, with rows planted for at least two organizations, each job's
  per-organization count per table equals the non-zero count the test reads as owner under X's context
  `where organization_id = X`; the same holds after 0052 is applied (the W8b dry run). A job that
  reads fewer rows than the owner count fails its own run.
- **W7-3** Backup names carry the organization through the port's prefix; restoring Lemnaria's export into a fresh
  database on the staging branch restores only organization 2's rows (owner-run drill, quoted).
- **W7-4** M-6's census passes.
- **W7-5** Main's pre-M18 live suites pass against a database holding only §5.4 step 1's migrations.

### W8a Contract and foreign keys (also F-1's singleton re-run, F-3, F-5's same-key cases, F-6, F-7 above)

- **W8-1** Every tenant table has an FK `organization_id → organizations (id)`; every FK that references a tenant
  table includes `organization_id`; a cross-organization reference insert is refused.

### W8b Policies and break-glass

- **W8-2** Every tenant table: `relrowsecurity` and `relforcerowsecurity` true and exactly one policy, whose
  expression equals the canonical inline text of §5.1.
- **W8-3** The runbook's apply of each §5.4 step refuses to run when the environment's ledger does not end at the
  previous step's last migration, or (steps 3–5) when its deployed commit is not M18's.
- **W8-4** `application-role-privileges.test.ts` asserts `app_designs` owns no table and has no `BYPASSRLS`, the exact
  grant set including any W0-decided `SELECT (organization_id)`, and no grant on any schema other than `public`.
- **W8-5** The break-glass runbook, run on `lemn_conf_m18_test`, returns every tenant table to `relrowsecurity` false
  with a default of 2, and F-1 still passes afterwards; its time is quoted. Re-applying 0052 afterwards restores W8-2.
  The drill is repeated once after 0053 (W9), when restoring the default matters.

### W9 No default and proof

- **W9-1 (RLS alone, property).** As the non-owner test role, with **raw unscoped SQL** (no `where organization_id`),
  for tenant tables **read from the catalogue** (compared with §3 both ways), random pairs of distinct test
  organizations and random operation orders (fast-check, seeded): context A sees only A; B's rows are 0 affected by
  A's update and delete; an insert naming B under A is refused; no context sees 0 rows and cannot insert.
- **W9-2** After 0053 an insert that does not name `organization_id` fails `not null`, under any context or none.
- **W9-3** The catalogue check runs in CI on every push and fails on a planted table without `force` (planted in the
  test's own schema, dropped after).
- **W9-4** A static check over `migrations/*.sql` fails when a migration after 0053 creates a table that is neither in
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
- **W4–W6:** a whole-table `exists`, `update` or `count` that still assumes one row; a conflict target without the
  organization; a `do update` without its guard; a cache answering across organizations; Lemnaria's flows unchanged.
- **W7:** a cron that silently reads fewer rows than exist.
- **W8a–W9:** the anti-invariants: the owner role passing a test the application role must fail; a test that cannot
  fail because its table list and the catalogue come from the same source (`engineering-conventions.md`, *Three guards
  that look thorough and cannot fail*); a break-glass that leaves one table forced.

## 9. Owner questions

| # | Question | Recommendation | Blocks |
| --- | --- | --- | --- |
| Q1 | The owner said *"all tables"*. Should `rate_limit_counters`, `csp_reports` and `csp_report_cursor` stay platform telemetry without an organization (ADR 0197 d9)? | Yes: a per-IP limit must hold across organizations; the CSP ring is fixed-size; the platform controls security telemetry. If "all tables" stands, a wave W1b adds the column and per-organization keys there | Those three tables only |
| Q2 | Is an unmapped host resolving to Lemnaria acceptable for P1, turned off on production in P2? | Yes; with `TRUSTED_HOST_SOURCE` absent it keeps every host working with no host data | W3 |
| Q3 | Organization 1's slug, until the platform domain is chosen | A neutral `platform`, renamed when the name is chosen | W1 |
| Q4 | Same e-mail at two organizations = two accounts (ADR 0197 d4)? | Yes (research 01 §2) | W4b |
| **Q5** | M18 needs a probe, a test and a dev/e2e database. **Databases inside the existing staging branch (free), or a paid Neon plan that allows more branches?** | Databases inside the staging branch for M18 (E3): enough, and nothing is bought. A paid plan is needed before the platform launch anyway (7-day PITR, roadmap *Launch* gate) and is worth deciding with OD-6, since report 07 §6 puts the database itself in question | W0 |
| **Q6** | How long does M18 code run on production on the expanded schema before the contract, policies and the default drop (§5.4 steps 3–5)? After step 3 a rollback to pre-M18 code is an outage | At least one full nightly cron cycle and an owner check of Lemnaria's flows; steps 3–5 in one attended session | §5.4 step 3 |

## 10. Risks

| Risk | Mitigation |
| --- | --- |
| A statement forgets the organization | The statement rule; W3-1, W3-2; F-1 with test ids ≥ 3; 0053 makes it a `not null` failure; RLS as the backstop |
| The HTTP driver does not scope `set_config` | W0 measures it and a `pg` pool before any store changes; §5.5 keeps the interface |
| Policies empty every read on an environment with old code | Nothing before merge; §5.4 order; W8-3 refuses the apply; the break-glass runbook, drilled (W8-5) |
| M18 migrations break other branches | M18's own databases and CI secrets (E3, E4, W1-0); merge-time coordination (§5.4) |
| A contract after deploy makes rollback impossible | Q6 soak; the last rollback-safe point named in §5.4; 0051, the one pre-M18 code cannot tolerate, numbered last |
| Crons back up nothing and report success | W7-2's context echo and owner-count comparison; W7-3's drill |
| A cache answers across organizations | M-6 census; per-cache two-organization tests |
| The isolation suite passes as owner and proves nothing | F-1 proves application scoping deliberately as owner; W9-1 proves RLS as the non-owner role with raw SQL; S0.1 records the owner's attributes |
| Call-site churn hides a behaviour change | Mini-reviews on W1, W4–W6; M-1's unchanged e2e |
| M17 conflicts | E2: cut after M17 merges |

## 11. Verification and close

The coordinator runs `pnpm check` and `pnpm ci:local` at each wave close and quotes them; e2e is re-run alone before
any red is diagnosed. At the close: the test audit (`skills/lemnaria-test-audit/SKILL.md`); §5.4 applied per
environment by the owner with M-2 and M-3 counts quoted; the restore drill (ADR 0013) re-run with policies into a
fresh database on the staging branch; STATUS, the roadmap's P1 row and the archive updated by the scribe; ADR 0197
accepted or its open points carried.

## 12. Review disposition (2026-12-11)

The review's findings, each checked against source at `8c977f4b` before acting.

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
| M4 | Noted on backlog 349: login and registration buckets become `(organization, e-mail)` before a second organization is reachable | Backlog 349 |
| M5 | Noted: counts unchanged (24 tenant + 3 telemetry tables); waves now 12 | §3, §6 |
| M6 | Applied | §2 *Out* |
| New | **Found while revising:** the unattended screen cannot add a foreign key (`migration-safety.ts:505-509`; `0015` header). The plan's earlier W2 claimed a guarded `DO` block would add the FK to `organizations` unattended; that FK moves to attended 0050 | §3, §5.1 |
