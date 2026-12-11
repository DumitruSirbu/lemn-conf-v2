# M18 — Multi-tenant foundation (platform phase P1)

> **STATUS: PLANNED — 2026-12-11.** Nothing built, no branch. Entry gates in §4. Program context:
> [`../PLATFORM_ROADMAP.md`](../PLATFORM_ROADMAP.md). Governing record:
> [ADR 0197](../decisions/0197-the-platform-is-one-shared-schema-of-organizations-isolated-by-row-level-security-org-1-is-the-consumer-platform-and-lemnaria-is-its-own-organization.md)
> (Proposed). Every wave follows [`../WORKFLOW.md`](../WORKFLOW.md); QA gates review.

**Evidence tiers.** **[owner]** the owner, 2026-12-11, relayed by the coordinator. **[src]** read at `56e4a91b`.
**[doc]** a research report in `docs/research/2026-12-platform/`. **[inf]** the architect's reasoning, with what would
falsify it.

## 1. Goal

Turn the single-shop schema and code into an organization-scoped platform **with no change Lemnaria's users can
see**. At the close: every tenant row carries `organization_id`; organization 1 (consumer platform) exists and is
empty; Lemnaria is organization 2 and owns every existing row [owner, ruling H]; Postgres RLS is enabled and forced
on every tenant table; every store reaches the database only through an organization-scoped executor; the request's
host decides the organization; and a test suite proves one organization cannot read, change or reference another's
rows.

## 2. Scope

**In.** The organization and domain tables; `organization_id` on the 24 tenant tables; per-organization keys; the
scoped executor; the host resolver; every Neon store, fake and `apps/web` instance module converted; the five crons
iterating organizations; composite foreign keys where foreign keys exist; RLS policies; the column default switched
from Lemnaria's id to the transaction's context; the isolation suite and the CI catalogue check; Lemnaria's shop
number as organization data (ruling H names it); the dated amendments ADR 0197's table assigns to M18.

**Out (later phases, see the roadmap).** Sign-up, onboarding, subdomains, custom domains, branding, the platform
super-admin and any `BYPASSRLS` role (P2); billing (P3); anything visible in organization 1 (P4); the marketplace and
ADR 0198 (P5); per-organization rate limits, mail sender, notice address and public origin (P2); a `/[org]/[locale]`
route segment (P2, ADR 0197 decision 6); new foreign keys on the six tables that have none (ADR 0197 decision 10).

**Must not happen, anywhere in M18.** A Lemnaria page, price, e-mail, link or limit that differs from before; a
row assigned to organization 1; a scheduled job that reports success over zero rows because it had no context; a
policy live on an environment whose deployed code does not send the organization; a test that reaches an application
database (ADR 0006); an environment variable or resource removed or overwritten
(`best-practices/environments-and-resources.md`); a secret printed.

## 3. What the code is today [src]

27 tables, by family (the families are the wave slices of §6). **Platform** = no organization (ADR 0197 decision 9).

| Family | Tables | Global keys that become per-organization |
| --- | --- | --- |
| Designs | `designs`, `design_share_links`, `design_thumbnails`, `design_notes`, `design_request_states`, `design_staff_seen`, `design_price_notices` | — (random ids) |
| Accounts | `accounts`, `account_sessions`, `account_email_tokens` | `accounts_email_normal_form_is_unique` |
| Contact and staff | `contact_submissions`, `contact_submission_views`, `staff_audit_events`, `staff_change_digest_rounds`, `staff_change_digest_entries` | `contact_submissions_reference_is_unique`; digest `day_key` PK and its child PK and FK |
| Price dashboard | `price_book_versions`, `price_book_draft`, `catalogue_availability_head`, `catalogue_availability_changes`, `kitchen_defaults` | `sequence_number` unique; three singleton PKs; `catalogue_availability_changes.revision` PK |
| Presets and translations | `presets`, `preset_working_copies`, `translation_versions`, `translation_draft` | `presets_sort_position_unique`; `translation_versions.sequence_number`; the draft singleton PK |
| Platform (pending Q1) | `rate_limit_counters`, `csp_reports`, `csp_report_cursor` | — |
| Platform (runner) | `schema_migrations` | — |

Facts the design rests on:

- Six foreign keys exist: share links, thumbnails and contact views to their parents; sessions and e-mail tokens to
  `accounts`; digest entries to rounds. Six tables refer by shape-checked id with no foreign key (ADR 0197 d10).
- Each migration file runs in one transaction (`migrate.ts:169`). The unattended screen accepts
  `alter table … add column if not exists … not null default <literal>` (`isSafeAddColumnClause`: no function call,
  not "not null without default") and a `pg_constraint`-guarded `DO` block; it refuses `create schema`,
  `create function`, policies, `drop`, and identity changes, which are therefore attended.
- 24 `neon-*.ts` files plus 5 row sources and repositories (`*-row-source.ts`, `share-link-repository.ts`,
  `sent-kitchen-view-repository.ts`) open the database (`ls packages/persistence/src/neon-*.ts | wc -l` → 24; the
  opener census listed 30 files including `open-database.ts` and the migration status); 23 fakes
  (`ls fake-*.ts | wc -l` → 23); 16 instance modules in `apps/web/src/lib/server/**` keep process singletons; 72 production files in `apps/web/src`
  call a store getter (`rtk proxy grep`, 2026-12-11). `getAccountStore(` has 32 call sites, `getPriceStores(` 18.
- 25 statements in `packages/persistence/src` touch a singleton table; 2 name `singleton` (`price-book-statements.ts:411`,
  `neon-csp-report-store.ts:49`). The rest rely on there being one row, which a per-organization key plus the
  policy preserves.
- The five crons (`apps/web/src/app/api/cron/*`) read through the application role; `backup-designs.ts` uses
  `createNeonDesignRowSource`.
- The live persistence suites read `TEST_DATABASE_URL`, an **owner** credential on `lemn-conf-v2-staging`, shared by
  parallel branches (backlog 320).

## 4. Entry gates and owner actions

| # | Gate | Blocks | Who |
| --- | --- | --- | --- |
| E1 | ADR 0197 accepted or amended | W1 onward (W0 may run first) | Owner |
| E2 | M17 merged to main and M18's branch cut from it; ADR 0196 reserved for M17 (backlog 340). Migration numbers below assume M17 adds none: re-check at the cut | Branch cut | Coordinator |
| E3 | A Neon branch for W0, forked from the test database, with a **SQL-created** role (ADR 0008: a console-made role joins `neon_superuser`) holding `LOGIN NOBYPASSRLS` and the production grant set; its pooled and direct strings in a gitignored `.env.spike.local` | W0 | Owner |
| E4 | **M18's own test database** (a Neon branch or database) from W1 onward, plus a non-owner, no-`BYPASSRLS` role on it in a new variable (proposed name `TEST_APPLICATION_DATABASE_URL`), locally and as a CI secret. Add-only. **Why from W1:** the live suites apply every migration file to the database they reach, and the runner refuses a database whose ledger holds a version the checkout has no file for (`migration-plan.ts`, `assertEveryAppliedMigrationStillHasItsFile` [src]); 0036 applied on the shared staging database would turn every other branch's live suites red | W1 onward (the role: W8, W9) | Owner |
| E5 | Q1 answered (§9) | Only the three telemetry tables | Owner |

Per migration on preview and production, the owner applies it and its grants by
[the runbook](../runbooks/applying-a-table-migration-and-its-application-role-grant.md); nothing reaches real users
mid-milestone (`WORKFLOW.md`, *Nothing ships mid-milestone*), but the deploy order of §5.4 still binds every
environment the code runs on.

## 5. Design

### 5.1 Schema

| Migration | Wave | Content | Class |
| --- | --- | --- | --- |
| `0036_create_organizations` | W1 | schema `app`; `app.current_org_id()` (`stable`, `nullif(current_setting('app.org_id', true), '')::bigint`); `organizations (id bigint generated by default as identity, slug unique + DNS-label check, kind in ('consumer','manufacturer'), display_name, status, is_fallback_for_unmapped_hosts, created_at)` with a partial unique index on `kind = 'consumer'` and one on the fallback flag; `organization_domains (host primary key, lower-case check, organization_id FK, kind, verified_at, is_canonical)`; seed `(1, consumer)` and `(2, 'lemnaria', manufacturer, fallback)`; identity restarted at 3 | Attended |
| `0037`–`0041_add_organization_to_<family>` | W2 | per family: `add column if not exists organization_id bigint not null default 2`; a guarded `DO` block adding the FK to `organizations` | Unattended (additive) |
| `0042_accounts_keys_per_organization` | W4b | e-mail unique on `(organization_id, email_normal_form)` | Attended |
| `0043_contact_and_digest_keys_per_organization` | W5 | reference per organization; digest round PK `(organization_id, day_key)`, entries PK and FK composite | Attended |
| `0044_price_dashboard_keys_per_organization` | W6a | three singleton PKs → `organization_id`; `sequence_number` and `revision` per organization | Attended |
| `0045_presets_and_translations_keys_per_organization` | W6b | `sort_position` and translation `sequence_number` per organization; draft singleton PK → `organization_id` | Attended |
| `0046_composite_foreign_keys` | W8 | `unique (organization_id, id)` on parents; the six FKs become composite | Attended |
| `0047_enable_row_level_security` | W8 | `enable` + `force` + one policy per tenant table | Attended |
| `0048_organization_from_context` | W9 | each default `2` replaced by `app.current_org_id()` | Attended |
| `0049_organization_contact_phone` | W10 | Lemnaria's number as organization data (§5.5) | Attended |

### 5.2 Persistence (module boundary: the only package with a Postgres driver)

- **`OrganizationId`**: a branded type, minted only by the organization directory from a database row. A tenant
  store cannot be constructed without one.
- **`OrganizationDirectory`** port (Neon + fake): `resolveHost(host)` answers an `Organization` or the
  `UNMAPPED_HOST` special case (never `null`); `listOrganizations()` for jobs. Reads the two bootstrap tables only.
- **The scoped executor** (`organization-scoped-database.ts`, name the implementer's): bound to one `OrganizationId`;
  every transaction it sends starts with `set_config('app.org_id', …, true)` and drops that result; reads are a
  one-statement transaction. It composes with ADR 0145's retry (the whole transaction is re-sent) and ADR 0146's
  error rule (nothing from a connection value or a driver message leaves the package).
- **Tenant stores** take the executor, never a connection string or `NeonQueryFunction`. A census test fails if a
  tenant store file imports `openApplicationDatabase`, `openDatabase` or `neon(`. Allowlisted platform stores:
  rate limit, CSP report, organization directory, migration runner.
- **Fakes** partition every collection by `OrganizationId`; each `tests/support/*-contract.ts` gains a cross-organization
  case run against fake and Neon alike.

### 5.3 Web (`apps/web`)

- **`resolveRequestOrganization()`** (`server-only`): reads the request's host (the URL's host as Next presents it;
  `x-forwarded-host` only where the platform guarantees it, which W3 source-checks in Next 16.4.6 and records), lowers
  it, removes the port, asks the directory, and caches answers in-process for a short TTL. Unmapped + no fallback →
  `notFound()`.
- **`proxy.ts`** (already the Next 16 proxy file, not `middleware.ts` [src]) calls the same resolver once to answer an
  unmapped host with `404`, and deletes any inbound `x-lemnaria-organization*` header so no later code can mistake
  one for its own. Nothing downstream reads such a header: every route and page calls the resolver itself.
- **Store getters take the organization**: `getAccountStore(organization)`. No getter derives it implicitly; a cron's
  request host is the deployment's and would silently resolve to the fallback.
- **Jobs** list organizations and run each under its own executor; a job's report states counts per organization.
  Each job is converted **in the wave that converts the store it reads** (otherwise that wave does not compile):
  `backup-designs` in W4a, `staff-change-digest` in W5, `backup-price-dashboard` in W6a, `backup-presets` in W6b.
  None may pass a literal or the fallback organization (M-4). W7 is their cross-check.
- **Cookies** unchanged: `__Host-` names, no `Domain`, host-only (ADR 0114, ADR 0172).

### 5.4 Deploy order (per environment; a criterion, not advice)

1. W1–W2 migrations (organization tables; columns defaulting to 2). Deployed code is unaffected.
2. Code from W3–W7 (every path sends the organization). Setting it with no policy is harmless.
3. W8 policies, only after step 2's code is deployed **on that environment**.
4. W9 default switch.

The runbook gains one section stating this order; the W8 apply checks it by reading the deployed commit before
applying.

### 5.5 Lemnaria's shop facts

`SHOP_PHONE_E164` (`apps/web/src/shop/shop-phone.ts`, ADR 0163 d1) becomes a column on `organizations` (public: it is
printed on the page), seeded for Lemnaria with today's value. The call and WhatsApp links read the request
organization's number. `pnpm gate:launch-placeholders` keeps refusing while Lemnaria's value is the placeholder.
Out of P1 (P2): `LEAD_NOTIFICATION_ADDRESS`, `LEMNARIA_PUBLIC_ORIGIN`, the mail sender, branding.

### 5.6 W0's fallback, if the HTTP driver does not scope

The executor keeps its interface and opens a WebSocket `Client` per scoped call: `BEGIN`, `set_config`, the
statements, `COMMIT`, ended in `finally`. Costs to accept before switching: a connection handshake per scoped call,
connection limits under serverless concurrency, a second driver path inside ADR 0146's error rule, and the Node
WebSocket setup (verify the current `@neondatabase/serverless` API with Context7 at that time; the installed version
is `1.1.0` [src]). Interactive transactions also unblock P4's credit ledger, which needs `FOR UPDATE` [doc: 02 §2.1].

## 6. Waves

At most five must-fix items each. Where a wave exceeds about five production files the excess is named and a
mini-review is added (`WORKFLOW.md`, *Scope discipline*). Store conversions are mechanical at their call sites and
not at their statements; the call sites are the excess.

| Wave | Items | Production files | Reading | Tier | Depends |
| --- | --- | --- | --- | --- | --- |
| **W0 Spike** | S0.1–S0.7 (§7). A measurement, not an implementation dispatch, so the five-item limit does not apply; the owner keeps or removes the spike branch afterwards (agents delete no resource) | None committed; the probe lives in the session scratchpad and its outputs are quoted | ADR 0197 d7, d8, d12; ADR 0008; ADR 0006; ADR 0145; ADR 0146; research 01 §3.1–3.2, §3.5; `open-database.ts`; `retry-on-transient-failure.ts`; `environments-and-resources.md` | Coordinator re-runs the probe; architect adjudicates | E3 |
| **W1 Organizations** | 0036; `OrganizationId`; `OrganizationDirectory` Neon + fake; grants runbook section; privilege test extended | 0036, directory port, Neon directory, fake directory, `index.ts` | ADR 0197 d3, d6, d9; ADR 0008; ADR 0020, 0042, 0096; `migration-safety.ts`; `migrate.ts:160-190`; runbook; `application-role-privileges.test.ts` | Full | W0, E1 |
| **W2 Columns** | 0037–0041; one migration-text test each; row-count check | 5 migrations | ADR 0197 d1, d10, d11; §3 table; `0004_add_design_revision.sql`; `migration-safety.ts` (`isSafeAddColumnClause`, `isConstraintGuardedDoBlock`); ADR 0096 d5 | Full | W1 |
| **W3 Executor and resolver** | the scoped executor; the census test; `resolveRequestOrganization`; `proxy.ts` unknown host and header strip; pilot: the thumbnail store and its getter converted end to end | executor, `neon-design-thumbnail-store.ts`, `request-organization.ts` (new), `proxy.ts`, thumbnail instance + its callers (excess: callers) | ADR 0197 d6, d7; W0 findings; ADR 0145, 0146, 0181; research 01 §1.1, §3.2; `proxy.ts`; `open-application-database.ts`; Next proxy docs under `apps/web/node_modules/next/dist/docs/` | Full | W2 |
| **W4a Designs** | configuration repository, share links, design row source, sent-kitchen view; their fakes and contracts; their getters and call sites; `backup-designs` iterates organizations | 4 stores + `repository.ts`, `design-claim-instance.ts` (excess: call sites) | ADR 0197 d4, d10; ADR 0002, 0114, 0158; `neon-configuration-repository.ts`; `share-link-repository.ts`; contracts in `tests/support/` | Full + mini-review | W3 |
| **W4b Accounts** | 0042; account store, session store, e-mail change, account kitchen store; fakes and contracts; getters and call sites | 0042 + 4 stores (excess: 32 + 11 + 9 call sites) | ADR 0197 d4; ADR 0172 (sessions, roles, e-mail); ADR 0179; `neon-account-store.ts`; `neon-session-store.ts`; `session-cookie.ts` | Full + mini-review | W4a |
| **W5 Contact and staff** | 0043; contact submission store, staff kitchen reader, staff kitchen actions, kitchen change store, staff audit store; fakes, contracts, call sites; the digest job iterates organizations | 0043 + 5 stores (excess: call sites) | ADR 0197 d10; ADR 0153, 0157, 0173, 0180, 0185; W0 S0.4 finding; `neon-contact-submission-store.ts`; `kitchen-change-statements.ts` | Full + mini-review | W4b |
| **W6a Price dashboard** | 0044; price book, availability, defaults, notices, usage reader, dashboard row source, seed; `price-stores.ts`; `backup-price-dashboard` iterates organizations | 0044 + 7 stores + `price-stores.ts` (excess declared) | ADR 0197 d10; ADR 0062, 0148, 0178, 0188 (*Final state*, `globalThis`); `price-book-statements.ts:411`; `price-dashboard-row-source.ts:289` | Full + mini-review | W5 |
| **W6b Presets and translations** | 0045; preset repository, staff preset store, preset row source, translation store; fakes, contracts, call sites; `backup-presets` iterates organizations | 0045 + 4 stores | ADR 0112, 0186, 0188; `staff-preset-statements.ts`; `translation-statements.ts` | Full | W6a |
| **W7 Jobs cross-check** | the policy dry run of W7-2 over all five crons; the per-organization backup layout and its restore drill; the prune confirmed to touch no tenant table; any job a family wave left inconsistent | Only what the dry run finds; otherwise tests and the runbook | ADR 0197 d11; ADR 0012, 0013, 0009; backlog 306; `backup-designs.ts`; `cron-auth.ts` | Full | W6b |
| **W8 Keys and policies** | 0046; 0047; grants from W0 S0.4; `application-role-privileges.test.ts`; the deploy-order runbook section | 2 migrations + runbook | ADR 0197 d2, d8, d10, d11; ADR 0008, 0153; W0 findings; research 01 §3.1, §3.3, §7 | Full (security reviewer added) | W7, E4 |
| **W9 Context default and proof** | 0048; the isolation suite; the catalogue CI check; the static migration check; web host-swap tests | 0048 + test files only | ADR 0197 d2, d12; ADR 0006, 0151, 0128; research 01 §3.5; `live-suite-census.test.ts` | Full (security reviewer added) | W8 |
| **W10 Shop facts** | 0049; the number read per organization; the launch gate | 0049, `shop-phone.ts`, `call-shop-link.tsx`, the gate script | ADR 0163 (d1 superseded), ADR 0112 (gate pattern); `shop-phone.ts` | Light | W9 |

**QA reading, every wave:** this plan §2 *Must not happen*, §5.4, §7 for the wave; ADR 0197; ADR 0006 and 0151
(which rows a test may delete); `best-practices/engineering-conventions.md`, *Coverage an adversarial pass owes*.
**Logic reviewer:** ADR 0197 and the ADRs in the wave's Reading cell; §7 for the wave. **Clean-code reviewer:**
`best-practices/engineering-conventions.md`; the wave's diff. **Security reviewer (W3, W8, W9):** ADR 0197 d5–d8;
research 01 §2, §3, §7; research 03 §6.2 *Data layer*.

**ADR amendments owed at each wave's close (scribe):** W0 → 0006, 0007 notes and a dated W0 findings note on 0197;
W1 → 0008; W3 → 0054; W4a → 0002, 0114; W4b → 0172, 0187; W5 → 0153 amendment, 0157, 0173, 0180, 0185 notes; W6a →
0062, 0148 (wording), 0178; W6b → 0112, 0186, 0188; W7 → 0012; W2 → 0162 note (after Q1); W8 → 0008; W10 → 0163
supersession of decision 1 (struck through in place, pair added to `SUPERSESSIONS.md`).

## 7. Acceptance criteria

Each is falsifiable; "the suite" means the wave's paired tests plus `pnpm ci:local` green.

### Milestone-wide

- **M-1 (no visible change).** At every wave close the full e2e suite runs green with no spec edited except to pass an
  organization to a fixture; no Romanian or Russian message key changes.
- **M-2 (org 1 empty).** At M18's close, in every environment: `select count(*) from <t> where organization_id = 1`
  is 0 for every tenant table, and organization 1 has no `organization_domains` row.
- **M-3 (nothing lost).** On preview, the per-table row counts read before W2 equal the counts `where organization_id
  = 2` read after W9 (owner-run; counts quoted).
- **M-4 (no literal).** `rtk proxy grep` over `apps/web/src` and `packages/*/src`, excluding `migrations/`, finds no
  organization id literal used as an organization (a census test); the migrations hold `2` only in 0036–0041 and 0048
  replaces every default.
- **M-5 (no ambient context).** A census test finds no module-level mutable organization and no `AsyncLocalStorage`
  in `packages/persistence/src` or `apps/web/src/lib/server`.

### W0 Spike (each item is a measurement with the command and output quoted; no claim without one)

- **S0.1** For the application role on preview (and production, owner-run): `server_version`; `rolsuper`,
  `rolbypassrls`, `rolcreaterole` all false; not a member of `neon_superuser`; `select count(*) from pg_tables where
  schemaname = 'public' and tableowner = current_user` is 0. The same three attributes for the **test database's owner
  role** (expected: it may bypass; recorded either way).
- **S0.2** On the spike branch, as the spike role, over both the pooled and the direct host: a `sql.transaction([...])`
  whose first statement is `set_config('app.org_id', '42', true)` reads `'42'` in its later statements; a bare call
  afterwards reads `''` or null; **200 concurrent transactions alternating two organizations never read the other's
  value or the other's probe rows.** Both the array and the function forms of `transaction`.
- **S0.3** Probe table with `enable` + `force` + the decision-2 policy: no context → 0 rows and an insert refused;
  context A cannot see, update or delete B's rows (0 affected); an insert naming B under A is refused. The SQLSTATE and
  the driver error class are recorded for ADR 0146.
- **S0.4** A probe table granted like `contact_submissions` (`INSERT`; `SELECT` on columns excluding
  `organization_id`; `UPDATE (notified_at)`): insert with the context default, select of granted columns, and the
  column update each succeed or fail under the policy, recorded. Decides whether W8 grants `SELECT (organization_id)`.
- **S0.5** (for ADR 0198, informational) A second `set_config` inside one array re-scopes the statements after it.
- **S0.6** 100 sequential reads bare vs scoped: p50 and p95 latency quoted; the scoped form costs one fetch either way.
- **S0.7** A scoped write re-sent by the existing retry after an injected transient failure leaves one row (ADR 0145).
- **Exit.** S0.2 or S0.3 failing in any run selects §5.6. The decision and its evidence are a dated note on ADR 0197
  before W1 is dispatched.

### W1 Organizations

- **W1-1** After 0036: exactly rows 1 (`consumer`) and 2 (`lemnaria`, `manufacturer`, fallback true); a third
  organization inserted without an id gets id 3 (test on the test database, deleted after).
- **W1-2** A second `consumer` row and a second fallback row are each refused by the database.
- **W1-3** `organization_domains.host` refuses upper case, a trailing dot and a port.
- **W1-4** As `app_designs`: `SELECT` on the granted columns works; `INSERT`, `UPDATE`, `DELETE` on both tables are
  refused (privilege test asserts the exact set).
- **W1-5** `resolveHost` answers the mapped organization for a mapped host, the fallback for an unmapped host, and
  `UNMAPPED_HOST` when no fallback exists; never `null`, never throws for a malformed host (property: any string).

### W2 Columns

- **W2-1** Every tenant table of §3 has `organization_id bigint not null` with default 2 and a FK to `organizations`;
  the platform tables have none (catalogue query, both directions: a tenant table missing the column fails, and a
  platform table that gained it fails).
- **W2-2** Each of 0037–0041 is accepted by `migration-safety.ts`'s unattended screen (asserted in its migration-text
  test, not assumed from the shape) and re-applies as a no-op.
- **W2-3** Before and after counts per table are equal on the test database; no row has an organization other than 2.
- **W2-4** No TypeScript production file changes in W2.

### W3 Executor and resolver

- **W3-1** Property (fast-check, seeded): for any list of statements built by a store, the executor sends exactly one
  transaction whose first statement is the `set_config` with this executor's organization and returns the results
  without it.
- **W3-2** The census test fails when a tenant store file imports a raw opener (proved by a planted fixture file in the
  test, not by editing production code).
- **W3-3** A request to an unmapped host with no fallback is `404` from the proxy and from a route handler called
  directly (the proxy is not the only check).
- **W3-4** An inbound `x-lemnaria-organization` header never changes the resolved organization (host A + header
  naming B resolves A).
- **W3-5** The thumbnail store under organization A cannot read organization B's thumbnail (fake and Neon contract),
  and Lemnaria's e2e thumbnail flow is unchanged.

### W4a, W4b, W5, W6a, W6b (store families; each criterion applies to the family's tables)

- **F-1** Every converted store's contract suite runs a cross-organization case: rows written under A are invisible,
  unchangeable and undeletable under B, in the fake and in Neon.
- **F-2** Every converted getter requires an organization argument (type-checked); no getter keeps a process-wide
  instance that serves two organizations.
- **F-3 (W4b)** The same e-mail registers in two organizations as two accounts; within one organization a second
  registration is refused as before; the answer for a taken e-mail in organization A does not depend on whether
  organization B has it.
- **F-4 (W4b)** A session cookie issued on organization A's host is anonymous on organization B's host (web test with
  two mapped hosts on the fakes).
- **F-5 (W5)** Contact references are unique per organization; the same reference may exist in A and B; staff of A
  list only A's kitchens.
- **F-6 (W6a)** Each singleton holds one row per organization; Lemnaria's dashboard publishes, drafts and toggles
  exactly as before (existing live suites unchanged in expectation); organization 1 has no singleton rows and no code
  path reaches organization 1 in M18 (it has no host).
- **F-7 (W6b)** Preset `sort_position` and translation `sequence_number` restart per organization; Lemnaria's order
  and overlay are unchanged.

### W7 Jobs

- **W7-1** Each of the five crons lists organizations and runs every organization under its own executor (converted in
  W4a, W5, W6a, W6b); its report names counts per organization; the prune reads only `rate_limit_counters`.
- **W7-2** On the M18 test database with policies applied (W8 dry run), each backup's row count per table equals its
  count before the policies. **A job that read zero rows from a table that has rows fails its own check** rather than
  reporting success.
- **W7-3** The backup blob names carry the organization; restoring Lemnaria's export into a fresh branch restores
  only organization 2's rows (owner-run drill, quoted).

### W8 Keys and policies

- **W8-1** Every tenant table: `relrowsecurity` and `relforcerowsecurity` true and exactly one policy, whose expression
  equals the canonical text.
- **W8-2** Every FK that references a tenant table includes `organization_id`; a cross-organization reference insert is
  refused.
- **W8-3** The apply refuses to run (runbook check) on an environment whose deployed commit predates W7.
- **W8-4** `application-role-privileges.test.ts` asserts `app_designs` owns no table and has no `BYPASSRLS`, and the
  exact grant set including any W0-decided `SELECT (organization_id)`.

### W9 Context default and proof

- **W9-1 (isolation, property).** As the non-owner test role, for tenant tables **read from the catalogue** (not a hand
  list, and the catalogue list compared with §3 both ways), random pairs of distinct test organizations and random
  operation orders (fast-check, seeded): context A sees only A; B's rows are 0 affected by A's update and delete; an
  insert naming B under A is refused; no context sees 0 rows and cannot insert.
- **W9-2** After 0048 an insert with no context fails (not null), and an insert under A lands in A without naming it.
- **W9-3** The catalogue check runs in CI on every push and fails on a planted table without `force` (planted in the
  test's own schema, dropped after).
- **W9-4** A static check over `migrations/*.sql` fails when a migration after 0036 creates a table that is neither in
  the platform allowlist nor enabled, forced and given a policy.
- **W9-5** Web: host A + B's session → anonymous; host A + B's share token → not found; host A + B's staff session →
  staff pages refused.
- **W9-6** Tests create organizations with a test marker and delete only those (ADR 0151); a planted row of another
  organization survives every cleanup.

### W10 Shop facts

- **W10-1** The call and WhatsApp links on Lemnaria's pages render byte-identical `href`s to before.
- **W10-2** `pnpm gate:launch-placeholders` stays red while Lemnaria's number is the placeholder and turns green only
  for a real E.164 value (test with both).

## 8. QA focus per wave

- **W0:** cross-talk under concurrency is the only failure that matters; QA tries to make two organizations' values
  meet (interleaving, retries, the pooled host).
- **W1–W2:** the screen's acceptance of each migration; a re-apply; the identity collision.
- **W3:** a store that slips past the census; a host spelled differently (`LEMNARIA.md`, a trailing dot, a port,
  an IPv6 literal) resolving to a different organization.
- **W4–W6:** each fake's partition; a statement whose `on conflict` or `where` still assumes one row; Lemnaria's flows
  unchanged.
- **W7:** a cron that silently reads zero rows.
- **W8–W9:** the anti-invariants: the owner role passing a test the application role must fail; a test that cannot
  fail because its table list and the catalogue come from the same source (`engineering-conventions.md`, *Three guards
  that look thorough and cannot fail*).

## 9. Owner questions

| # | Question | Recommendation | Blocks |
| --- | --- | --- | --- |
| Q1 | The owner said *"all tables"*. Should `rate_limit_counters`, `csp_reports` and `csp_report_cursor` stay platform telemetry without an organization (ADR 0197 d9)? | Yes: a per-IP limit must hold across organizations; the CSP ring is fixed-size; the platform controls security telemetry. If "all tables" stands, a wave W2b adds the column and per-organization keys there | Those three tables only |
| Q2 | Is an unmapped host resolving to Lemnaria acceptable for P1, turned off on production in P2? | Yes; it keeps every host working with no host data | W3 |
| Q3 | Organization 1's slug, until the platform domain is chosen | A neutral `platform`, renamed when the name is chosen | W1 |
| Q4 | Same e-mail at two organizations = two accounts (ADR 0197 d4)? | Yes (research 01 §2) | W4b |

## 10. Risks

| Risk | Mitigation |
| --- | --- |
| The HTTP driver does not scope `set_config` | W0 decides before any store changes; §5.6 keeps the store interface |
| Policies empty every read on an environment with old code | §5.4 order; W8-3 refuses the apply |
| Crons back up nothing and report success | W7-2's self-check; W7-3's drill |
| The shared test database breaks for parallel branches (the runner refuses a ledger ahead of a branch's files) | E4 from W1: M18 uses its own test database until its close |
| The isolation suite passes as owner and proves nothing | W9-1 runs as the non-owner role; S0.1 records the owner's attributes |
| Call-site churn hides a behaviour change | Mini-reviews on W4–W6; M-1's unchanged e2e |
| M17 conflicts | E2: cut after M17 merges |

## 11. Verification and close

The coordinator runs `pnpm check` and `pnpm ci:local` at each wave close and quotes them; e2e is re-run alone before
any red is diagnosed. At the close: the test audit (`skills/lemnaria-test-audit/SKILL.md`); M-2 and M-3 counts quoted
per environment by the owner; the restore drill (ADR 0013) re-run with policies; STATUS, the roadmap's P1 row and
the archive updated by the scribe; ADR 0197 accepted or its open points carried.
