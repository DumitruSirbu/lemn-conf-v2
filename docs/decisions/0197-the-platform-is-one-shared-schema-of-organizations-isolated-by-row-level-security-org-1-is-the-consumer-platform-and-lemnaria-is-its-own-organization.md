# ADR 0197 — The platform is one shared schema of organizations isolated by row-level security; organization 1 is the consumer platform and Lemnaria is its own organization

Status: **Accepted — 2026-12-11, by the owner ("Accept ADR 0197", relayed).** From here it changes only by dated
amendment. Before acceptance: Proposed 2026-12-11, revised in place the same day after an independent review
([`research/2026-12-platform/review-2026-12-11-adr-0197-0198-m18.md`](../research/2026-12-platform/review-2026-12-11-adr-0197-0198-m18.md);
disposition in the [M18 plan](../milestones/done/M18-multi-tenant-foundation.md) §12) and the owner's ruling on its
finding B1. Not yet accepted, so revised rather than amended. Decisions 1, 3 and 4 restate the owner's intent and
ruling (relayed), and decision 2's layering is the owner's ruling; the rest are the architect's design, which the
owner accepts or amends. Nothing is built. **Revised in place again the same day** for the owner's rulings on M18 Q1
(rate limits per organization, with global default figures and a per-organization override; the telemetry tables
become tenant tables) and Q6 (no soak between the deploy steps): decisions 9, 11, 12 and 13 and the amendment table.
Date: 2026-12-11
Type: Decision (owner intent, relayed; architect's design) + Finding (the single-tenant records this changes)
Milestone: Platform roadmap phase P1, milestone M18 ([plan](../milestones/done/M18-multi-tenant-foundation.md);
[roadmap](../PLATFORM_ROADMAP.md))

**Evidence tiers.** **[owner]** the owner in chat, 2026-12-11, relayed by the coordinator. **[src]** read in this
tree at `56e4a91b`, and the revision's citations at `8c977f4b`. **[doc]** a research report in `docs/research/2026-12-platform/`, cited by number and section;
the report's own labels travel with it. **[inf]** the architect's reasoning, with what would falsify it.

## Context

The owner wants the configurator to become a platform [owner]. Furniture manufacturers ("organizations") subscribe
and get the configurator on `slug.<platform-domain>` or their own domain, set their own prices, and collect orders.
A consumer platform serves end users worldwide without prices. *"All tables and all logic carry organization_id;
Postgres RLS isolates orgs"* [owner, intent A]. **Ruling H:** *"Lemnaria gets its own organization. Org 1 is the
(initially empty) consumer org. All existing rows … are backfilled to Lemnaria's new org id (e.g. 2), NOT to 1"*
[owner, relayed]. **On how the two layers relate** the owner ruled, after the review: *"RLS is the Postgres feature
that protects cross-organization reads by accident"* (owner, 2026-12-11, relayed) — RLS is the backstop, and the
application's own scoping, an explicit `organization_id` in every statement, is the primary layer. The review had
found that the first draft made RLS the only layer in practice: the executor set a context but scoped nothing, and
statements such as `price-book-statements.ts:404` (`where not exists (select 1 from price_book_versions)`) name no
organization [src].

What the code is today [src]:

- **27 tables** in `packages/persistence/src/migrations/0001`–`0035`, plus the runner's own `schema_migrations`
  ledger (`migration-ledger.ts:15`). None carries an organization. The list, by family, is in the
  [M18 plan](../milestones/done/M18-multi-tenant-foundation.md) §3.
- **One application role, `app_designs`** (ADR 0008), granted per table and, on `contact_submissions`, per column
  (ADR 0153). Grants are applied by the owner after each migration, by runbook, not by a migration file.
- **The runtime uses only Neon's HTTP driver** (`open-database.ts:66`, `neon(connectionUrl)`). Each Neon store calls
  `openApplicationDatabase()` in its constructor, and `apps/web` keeps each store as a process singleton
  (`session-store-instance.ts`, `??=`; `price-stores.ts` uses `globalThis`, ADR 0188 *Final state*).
- **Each migration file runs inside `begin` … `commit`** (`migrate.ts:169`), and an unattended run accepts only
  additive shapes (`migration-safety.ts`, ADR 0096 decision 5).
- **Five tables are one-row singletons** keyed `singleton boolean primary key check (singleton)`:
  `price_book_draft`, `catalogue_availability_head`, `kitchen_defaults`, `translation_draft`, `csp_report_cursor`.
- **The catalogue is code, not data** (`packages/configurator-domain/src/catalog.ts`). Item ids are therefore the
  same in every organization; only availability and prices differ.

## Decisions

1. **The organization is the tenant.** Every tenant row carries `organization_id bigint not null` referencing
   `organizations (id)` [owner, A]. "Tenant table" means every table except the platform tables of decision 9.
2. **One shared schema; application scoping is the primary layer and row-level security the backstop** [owner,
   2026-12-11, relayed]. Two independent layers, each proved on its own:
   - **Primary: every statement names its organization.** Every statement on a tenant table carries
     `organization_id` — in an `insert`'s column list, in every `where` and sub-select, in a conflict target on a
     per-organization key, and as `where <table>.organization_id = excluded.organization_id` on a `do update` over a
     global random key. The id comes from the executor (decision 7), never from the store's caller. This layer alone
     must isolate organizations: M18 proves it **before any policy exists**, as the owner credential (M18 F-1).
   - **Backstop: RLS.** Every tenant table gets `ENABLE` and `FORCE ROW LEVEL SECURITY` and exactly one permissive
     policy for all commands, `organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint)` in
     both `USING` and `WITH CHECK` — written inline, so no schema, function or schema grant is needed [doc: 01 §3.1
     proposed a function; the inline form is the review's M2]. With no context the expression is null, so a query sees
     no rows and an insert fails its check. M18 proves it **without the primary layer**: raw unscoped SQL as a
     non-owner role (M18 W9-1).
   - Neither replaces a per-resource check in a route (`docs/research/…/01` §7 item 12).
3. **Organization 1 is the consumer platform; Lemnaria is its own organization.** The first migration seeds two rows
   with explicit ids: `1` (kind `consumer`, the initially empty consumer platform) and `2` (kind `manufacturer`, slug
   `lemnaria`). **Every existing row is assigned to Lemnaria's id 2, never to 1** [owner, H]. Research report 01's
   migration sketch (`DEFAULT 1`, §4 step 1–2, *"org 1 as the platform's own shop"*) is **wrong for this repository**
   and is not followed.
   - The identity column starts at 3 (`generated by default as identity (start with 3)`), so the first organization
     created later gets id 3, not a collision with the seeded ids [inf: an explicit id in a `generated by default`
     column does not advance its sequence; falsified by a test that inserts a third organization without an id].
   - Code finds an organization by the host (decision 6) or by its kind, never by a numeric literal. The literal `2`
     appears only in the seed and as the temporary column default that assigns existing rows (decision 11); M18's
     last migration drops that default and puts **no default** in its place, so a statement that forgets its
     organization fails `not null` instead of writing to anyone.
   - Exactly one organization has kind `consumer` (a partial unique index).
4. **A person's account belongs to exactly one organization.** The account's e-mail is unique per organization, not
   globally; the same address at two organizations is two accounts, and neither organization can learn from a
   "taken" answer that the other has it [doc: 01 §2 item 1]. A session belongs to its account's organization, so a
   session cookie presented on another organization's host is not found and the request is anonymous. ADR 0172's
   roles (`client`, `operator`, `administrator`) and capability sets carry over unchanged and become per
   organization [owner, A: "all logic carry organization_id"; the per-org identity is the architect's reading, asked
   as part of accepting this record].
5. **The platform's own administrators are a separate principal, not an organization role.** A super-admin lives in
   a platform table, signs in on a separate host with MFA, and does cross-organization work either by acting inside a
   named organization's context (audited, visible to that organization) or, for the few operations that must cross
   organizations (creating one, reconciling billing, purging one), through a separate role with `BYPASSRLS` that the
   public application never loads [doc: 01 §2 item 2, §3.1 *Roles*]. **Neither is built in P1**: M18 needs no
   cross-organization operation (decision 11 makes every job iterate organizations under their own context), so P1
   creates no `BYPASSRLS` role. P2 builds both.
6. **The organization comes from the request's host, resolved on the server.** The host (lower-cased, port removed)
   is looked up in `organization_domains`; an unmapped host resolves to the one organization flagged
   `is_fallback_for_unmapped_hosts`, and with no fallback it is `404`. A header, path segment, query or body sent by
   the client is never read as the organization. The resolver is a server function that every route and page calls
   itself; `apps/web/src/proxy.ts` also calls it to answer an unknown host early, but nothing relies on the proxy
   alone [doc: 01 §1.1, Next.js proxy page: *"Always verify … inside each Server Function rather than relying on
   Proxy alone"*]. **A scheduled job never resolves by host**: its request's host is the deployment's and would
   silently resolve to the fallback; it iterates organizations instead (decision 11).
   - **Which header carries the host is the deployment's setting, not the code's guess.** An owner variable,
     `TRUSTED_HOST_SOURCE`, is selected exactly as ADR 0155's `CLIENT_NETWORK_SOURCE` is
     (`rate-limit/network-source.ts`, `HEADER_OF_SOURCE` [src]): absent → no header is read and every request
     resolves to the fallback organization (or `404` without one); a known source name → the header that source's
     platform sets; anything else → misconfigured, and the request is refused. P1 ships the `host` source (a server
     reached directly or behind a proxy that preserves `Host`). A forwarded-header source for an edge that rewrites
     `Host` is added only where the origin is reachable solely through that edge [doc: 07 §3.6]. The tenancy
     boundary is then the same on Vercel, on a VM behind Caddy, or behind Cloudflare (roadmap OD-6).
   - In P1 the fallback is Lemnaria, which keeps every host that serves Lemnaria today (production, previews,
     `localhost:4320` in e2e) working with no host data and no new variable; P2 turns the fallback off where real
     tenants are served.
   - Report 01's rewrite to an `/[org]/[locale]` segment is **not** adopted in P1: its reason is static caching per
     organization, and no `[locale]` route is prerendered today (ADR 0188 [build]).
   - **Cookies stay host-only** (`__Host-` prefix, no `Domain`), as ADR 0114 and ADR 0172 already set them.
7. **The organization reaches the database only through a scoped executor, never an ambient value.** The executor
   is defined by its contract, not by a driver: *these statements, in one transaction, under this organization*. A
   tenant store receives an executor bound to one organization, which does two things with the same id:
   - it hands the id to the store's statement builders as a parameter, which is what decision 2's primary layer
     puts in every statement — the builders never take an organization from their caller, so the parameter and the
     context cannot diverge;
   - it begins each transaction with `select set_config('app.org_id', $1, true)` (transaction-local) and drops that
     result, which is what decision 2's backstop reads.

   No module-level organization, no `AsyncLocalStorage`, no store constructed with a bare connection. **The context
   half rests on an unverified claim**: that the first statement of a Neon HTTP `sql.transaction([...])` scopes the
   statements after it [doc: 01 §3.2, labelled *inference — test it before building on it*]. M18 wave 0 measures it,
   and also measures a plain `pg` pool (`BEGIN`, `set_config`, the statements, `COMMIT`, release in `finally`), so a
   move to another Postgres host (roadmap OD-6; report 07 §6) changes only the executor's inside. If the HTTP form
   does not scope, the executor takes the `pg` shape over Neon's WebSocket driver and the stores do not change,
   because they only ever see the executor (M18 plan §5.5).
8. **The application keeps connecting as `app_designs`, which owns no table and has no `BYPASSRLS`.** Report 01's
   `app_runtime` is a placeholder for this role, not a new one. Both properties are measured in M18 wave 0 and then
   asserted by `application-role-privileges.test.ts`, because under `FORCE` the owner is still bound but a role with
   `BYPASSRLS` or superuser is not [doc: 01 §3.1, PostgreSQL docs quoted there].
9. **Platform tables carry no organization and no policy; there are three.** `organizations` and
   `organization_domains` are read before any organization is known; `app_designs` gets `SELECT` on their non-secret
   columns only, and writes go through the platform's own path (P2). `schema_migrations` is the runner's.
   **`rate_limit_counters`, `csp_reports` and `csp_report_cursor` are tenant tables** [owner, M18 Q1, 2026-12-11:
   *"each organization pays separately so they should have their own limits"*; the earlier *"all tables"* stands for
   the CSP tables]. This record's first proposal — keep them as platform telemetry — is withdrawn. For the CSP tables
   the source gives no reason against it: the policy's `report-uri` is the relative `/api/csp-reports`
   (`security-headers.ts:27,172` [src]), so a report reaches the host that served the page and resolves like any
   request (decision 6). Each organization gets its own ring of at most 10,000 rows (ADR 0162's bound becomes per
   organization) and its own cursor row, a per-organization singleton like the price-book draft; the ring's key
   becomes `(organization_id, slot)`. A new organization's cursor row is seeded by the platform path (P2, backlog
   343); without one, its reports are not stored (best effort, ADR 0162). Rate limits: decision 13.
10. **Keys that were global become per organization; only server-generated random ids stay global.**
    - Per organization: `accounts.email_normal_form`; `contact_submissions.reference`;
      **`contact_submissions.client_request_id`** (the primary key, **client-supplied**, `0008:51`, with
      `on conflict (client_request_id) do update` at `neon-contact-submission-store.ts:201` [src]: a global key would
      let a request in one organization collide with another's row); `price_book_versions.sequence_number`;
      `translation_versions.sequence_number`; **`translation_versions.id`** (the seed's literal
      `'translationVersion001'`, `0034:76` [src], is not random, so every organization's seed would collide);
      `presets.sort_position`; `catalogue_availability_changes.revision` (primary key);
      `staff_change_digest_rounds.day_key` (primary key) and its child `staff_change_digest_entries (day_key,
      design_id)`; and each singleton's primary key becomes `organization_id`.
    - Server-generated random 21-character ids (`designs.id`, `accounts.id`, …) and token hashes keep their global
      key and gain `unique (organization_id, id)` where they are a foreign-key target. A guess at another
      organization's random id is not a practical existence leak [inf]. A `do update` on a conflict over such a key
      carries `where <table>.organization_id = excluded.organization_id` (decision 2).
    - Every tenant table gets a foreign key `organization_id → organizations (id)`, and the six foreign keys that exist
      today become composite `(organization_id, …)` — including `contact_submission_views` → `contact_submissions
      (organization_id, client_request_id)` — because a foreign-key check bypasses row security [doc: 01 §3.3]. Six tables refer to designs or accounts by a shape-checked id with no
      foreign key (`design_notes`, `design_request_states`, `design_staff_seen`, `design_price_notices`,
      `preset_working_copies`, `staff_audit_events`); **adding foreign keys there is a new behaviour (it blocks
      deletes) and is not decided here.** Their rows are still isolated by the policy.
11. **Migrations follow ADR 0020, 0042 and 0096, and the order of a deploy is part of the design.**
    - **Additive steps** — the organization tables, `add column if not exists organization_id bigint not null default
      2`, and each per-organization `create unique index if not exists` — are shapes the unattended screen accepts
      [src: `ADDITIVE_STATEMENT_SHAPES`, `isSafeAddColumnClause`]. A constant default fills every existing row without
      a rewrite, so the "backfill" is the default itself [src: migration `0004` adds `revision bigint not null default
      1` this way]. **A foreign key is never additive here**: the screen's guarded `DO` template adds a `check` only,
      and `references t (id)` in an add-column clause reads as a call to a function `t` [src:
      `migration-safety.ts:505-509`; `0015`'s header], so every foreign key is attended.
    - **Migrations are numbered by deploy step**, because the runner applies every file in the checkout in order and
      refuses a gap [src: `migration-plan.ts`, `assertNothingEarlierIsStillPending`]: every expand first, then every
      contract and foreign key, then the policies, then the default (M18 plan §5.1, §5.4).
    - **Every key change is expand then contract**: the per-organization unique index is added beside the old key, the
      code switches its predicates and conflict targets, and only after that code is deployed is the old key dropped.
      Old code fails on a contracted key (`on conflict (day_key)` at `kitchen-change-statements.ts:111` loses its index
      [src]), so the contract is never applied before the code that no longer needs it.
    - Contracts, foreign keys, enabling and forcing RLS, creating policies and dropping the default are **attended**
      migrations, applied per runbook.
    - `CREATE INDEX CONCURRENTLY` is **not** used: the runner wraps each file in a transaction, where Postgres refuses
      it [src: `migrate.ts:169`]. Report 01 §4 step 6 is wrong for this repository; the tables are small.
    - Per environment, in this order and never another: expand (organization tables, columns, per-organization unique
      indexes) → code that names the organization in every statement and sets the context → contract and foreign keys →
      policies → the default dropped, with nothing in its place. Every migration's tolerance by old and new code is
      listed in the M18 plan §5.4. Nothing of M18 reaches a shared database outside that merge-time sequence.
    - **No soak** [owner, M18 Q6, 2026-12-11: *"we are not in production yet so we are able to make changes that
      can't be reverted"*]. The expand must still land before the merge deploys, because pre-M18 code runs on the
      shared databases until then; the contract, the policies and the default drop then follow the verified deploy
      in the same attended session, as one runner invocation. A restore point is recorded before the expand, and the
      break-glass runbook is kept (M18 plan §5.4).
    - **All five scheduled jobs iterate organizations** — the three backups, the digest and the rate-limit prune —
      each under its own context, by an explicit predicate on kind and status (organization 1 has no singleton rows,
      so the price-dashboard backup and the digest iterate manufacturers; the prune iterates every organization of
      any kind or status, since a suspended organization's counters still expire), one organization as the unit of
      work; each scoped transaction first checks that the context it reads back is its organization. Under `FORCE` a job with no context would read nothing and report success; the checks of M18 W7 make
      that a failure.
12. **Tests.** ADR 0006 holds: no test reaches the application database. The two layers of decision 2 are proved
    separately: application scoping by every store's two-organization contract case **before any policy exists**,
    as the owner credential; RLS by an isolation suite that connects as a non-owner role without `BYPASSRLS` and
    sends raw unscoped SQL, because the owner credential the live suites use (`.env.test.local`,
    `environments-and-resources.md`) may bypass the policies. M18 runs on **its own databases inside the existing
    staging branch** — never a new Neon branch, since the free tier's child-branch limit is reached (ADR 0054); the
    owner chose this over a paid plan (M18 Q5, answered 2026-12-11). Tests create their own organizations with ids
    other than 2 and delete only those (ADR 0151).
13. **Rate limits are counted per organization, against a global default figure an organization may override**
    [owner, M18 Q1, 2026-12-11]. The owner: *"this is the idea, a user will be able to do this as each organization
    pays separately so they should have their own limits (why not in future provide packages with custom limits)"*;
    and, refining it: *"we can have global limit without organization, but we need to add an override table that will
    take priority over default limits and on this table to have only organization id. So by default each
    organization gets the default, but if there is an override it uses the override."*
    - **Counting.** A bucket's key digests the organization with the policy, the subject's kind and the subject
      (`enforce-rate-limit.ts:157-170` [src] gains one field), so the same network block, e-mail or account has a
      separate bucket in each organization: a client may spend twenty mints a day on each organization they can reach.
      The key stays the table's primary key with the window, so `rate_limit_counters` needs no key contract; its rows
      carry `organization_id` and are scoped and policed like every tenant row. Every counter restarts once at the
      deploy (the keys change); no figure changes.
    - **Figures.** A limit's figure is a global default with no organization — today's constants in `limit-policy.ts`
      [src]. A per-organization override, a figure only (a policy's name carries its window, so another window is
      another policy), takes priority where one exists. M18 builds the one seam every judge reads a figure through,
      answering the default for every organization; the override table (`organization_id`, the policy, the figure),
      its editing screen and paid packages with custom limits are P2/P3 (backlog 377). The override table is tenant
      data under decision 2.
    - **Security consequence, stated plainly.** One client's total across the platform is the per-organization figure
      times the number of organizations they can reach. In P1 that number is one: only organization 2 resolves
      (decision 6). From P2 it grows with every reachable organization, and an organization's sign-up has no
      organization to be counted under. **Owner-ruled 2026-12-11: "Yes, add the ceiling"** (M18 Q7): a platform-wide ceiling as a second,
      higher bucket with no organization for the limits that guard shared resources — the one mail sender, whose
      exhaustion blocks every organization's verification and reset mail (ADR 0187 d6), the shared database and Blob
      quota behind the mint, the save and preset creation (ADR 0187 d6; decision 2), and sign-up — in a platform table
      of its own, because a forced tenant table cannot hold a row of no organization under a request's context.
      Required before a second organization is reachable (gate G2), not in M18.

## Single-tenant decision records this changes

AGENTS.md forbids overturning a dated decision silently, so every record that assumes one shop is listed here with
what changes and what it owes. **No old record is edited by this ADR**; each amendment is written by the scribe in
the wave or phase named. Found by
`rtk proxy grep -l -i -E "\bshop\b|lemnaria|shop's number|price book|\bstaff\b|\badmin|cookie|\brole\b|constant"
docs/decisions/0*.md` (142 files, since "Lemnaria" and "constant" occur almost everywhere) and ranked by the hits
excluding those two words; every record with five or more hits was read at its title and decision lines, and those
whose hits are generic (ADR 0110's 61 hits are a body's "role") were dropped. **[src: the command was run 2026-12-11.]**
**For decision 13 (rate limits) a second search:** `grep -c -E "rate_limit_counters|limiter|bucket|rate limit|rate-limit"`
over `docs/decisions/0*.md` (41 records with a hit, run 2026-12-11 [src]); every record with three or more hits was
read at its limiter lines. Those that define a bucket, a figure, the key or the store are in the table, owed in M18
W1b; those that only name an existing bucket (0014, 0111, 0114, 0115, 0153, 0154, 0163, 0179, 0180) need nothing
beyond decision 13's general rule.

| ADR | What it assumes today | What changes | Owed | Where |
| --- | --- | --- | --- | --- |
| [0002](0002-db-backed-shareable-persistence.md) | One database; a share link opens on the one site | A share token resolves only on its organization's hosts | Dated amendment | M18 W4a |
| [0006](0006-tests-never-touch-the-application-database.md) | The live suites run as the test database's owner | Unchanged; adds a non-owner role for the isolation suite | Dated note | M18 W0 |
| [0007](0007-standalone-neon-instead-of-vercel-managed.md) | One Neon project | Unchanged for P1; the executor is defined by its contract (decision 7) and W0 measures both the Neon HTTP driver and a plain `pg` pool, so a hosting or database move (M9 Q22, roadmap OD-6) changes only its inside | Dated note | M18 W0 |
| [0008](0008-least-privilege-database-role.md) | Grants per table are the whole boundary | `app_designs` is also bound by policies, reads the two bootstrap tables' public columns, and "not owner, no `BYPASSRLS`" becomes asserted | Dated amendment | M18 W1, W8b |
| [0012](0012-scheduled-export-is-a-scoped-sql-select.md) | The export reads every row as the application role | Under `FORCE` it reads nothing; the export runs per organization, its layout a prefix passed through the injected `BackupBlobClient` port | Dated amendment | M18 W4a (designs), W7 |
| [0013](0013-restore-drill-executed-and-what-it-broke.md) | A restore re-creates one shop's tables | A restore must re-create the organization tables, the foreign keys and the policies; re-drill into a fresh database on the staging branch | Dated note | M18 W7, close (owner) |
| [0019](0019-security-baseline-writes-throttling-retention.md) | Decision 4: *"this tool's traffic is not global"*; geography is first-class. Decisions 3 and 5: one Postgres limiter | Wrong for the worldwide consumer platform (P4, P8). **Corrected for Q1:** per-IP buckets are counted per organization, not shared across organizations (decision 13) | Dated note (W1b); dated amendment (P4, P8) | M18 W1b; P4, P8 |
| [0054](0054-local-development-writes-to-the-preview-database.md) | `localhost` is the one shop | `localhost` resolves to the fallback organization (the host source absent); M18 runs on its own databases inside the staging branch, because the branch limit its decision 3 records still binds | Dated note | M18 W1, W3 |
| [0062](0062-a-manufacturer-price-dashboard-comes-after-m8-and-shapes-seams-now.md) | One manufacturer, one book | One book per organization; its *"the book is a parameter"* seam is what ADR 0198 relies on | Dated amendment | M18 W6a |
| [0095](0095-romanian-is-the-source-and-lives-in-message-files-and-the-domain-publishes-codes-not-sentences.md) | Romanian source, Romanian and Russian only | A worldwide consumer organization needs at least English; locale sets per organization | Amendment or supersession (owner) | P4 |
| [0096](0096-the-deployed-schema-is-proved-by-a-gate-and-production-was-never-in-the-runners-path.md) | — | Unchanged; M18's key and policy migrations are attended under it, numbered by deploy step and applied per step from tagged commits (M18 plan §5.4) | Dated note | M18 W8a |
| [0112](0112-the-preset-library-is-owner-authored-data-behind-a-server-side-gate.md) | "The owner" authors the presets | Each organization's administrator authors its own; the consumer organization's are the platform's | Dated amendment | M18 W6b |
| [0114](0114-a-visitor-is-a-host-only-httponly-secret-and-a-design-link-opens-only-in-its-own-browser.md) | One site | Unchanged cookie; a design link opens only in its browser *and on its organization's hosts* | Dated note | M18 W4a |
| [0147](0147-the-mint-is-limited-to-twenty-a-day-per-ip-address-for-everyone-and-nothing-else.md) | Twenty mints a day per IP address *"for everyone"* | Twenty a day per IP address **per organization**, the figure a global default an organization may override (decision 13); org 1's free daily allowance (P4) sits beside it | Dated amendment | M18 W1b; P4 |
| [0149](0149-the-rate-limit-store-keeps-one-row-per-bucket-per-window-refuses-a-broken-promise-and-may-count-high-but-never-low-between-prunes.md) | One row per bucket per window in a platform-wide table; the prune deletes every expired row | Rows carry `organization_id` and are policed; the key stays `(bucket_key, window_start)`; the prune iterates every organization under its context, since an unscoped prune deletes nothing under `FORCE` | Dated amendment | M18 W1b |
| [0155](0155-the-mint-asks-a-keyed-per-day-per-network-limiter-first-and-refuses-what-it-cannot-judge-the-owner-names-the-network-source-and-a-destructive-mutant-never-touches-a-database.md) | A keyed digest of policy, kind and subject | The digest gains the organization; the network source is unchanged (and its pattern is reused, row below) | Dated amendment | M18 W1b |
| [0156](0156-saves-shares-and-reads-are-limited-by-subjects-made-only-by-two-constructors-writes-fail-closed-reads-fail-open-pages-are-counted-in-the-interceptor-and-the-saves-wait-is-one-write-the-client-holds.md) | Subjects and page reads counted in the interceptor, one site | Every subject is counted under the request's organization; the proxy resolves the organization before it counts a page; windows per organization stay P2 (backlog 349) | Dated amendment | M18 W1b; P2 |
| [0157](0157-the-contact-route-judges-every-request-first-stores-once-answers-one-code-per-kind-and-refuses-a-retry-across-a-change-of-book.md) (buckets), [0161](0161-the-csp-enforces-its-violations-reach-the-applications-own-counted-endpoint-and-the-mode-stays-one-versioned-constant.md), [0173](0173-the-staff-area-routes-audit-fail-closed-kitchen-visibility-notes-status-and-pagination-rulings-for-the-lot-3-port.md), [0178](0178-the-m10-dashboard-storage-lifecycle-defaults-notice-seen-and-digest.md) (limiter amendment), [0181](0181-a-kitchen-card-thumbnail-is-captured-in-the-editor-after-a-save-stored-in-its-own-table-for-the-current-revision-and-served-privately-to-its-owner.md), [0186](0186-the-administrator-orders-hides-edits-and-deletes-presets-from-the-staff-screen-and-step-1-follows-that-order.md), [0188](0188-translations-are-edited-for-every-language-in-the-administration-panel-and-go-live-on-publish-as-an-overlay-over-the-deployed-files.md) (limits) | Each defines buckets and figures for one site | Each bucket counts per organization; each figure is the global default an override may replace (decision 13) | Dated note each | M18 W1b |
| [0172](0172-a-client-account-is-an-e-mail-and-an-argon2id-password-a-session-is-a-hashed-host-only-cookie-a-role-is-a-named-set-of-capabilities-and-a-claimed-design-opens-on-any-device.md) (limits) | Sign-in, registration and mail buckets per address, one site | Per `(organization, address)` (the review's M4, discharged by decision 13) | Dated note | M18 W1b |
| [0151](0151-a-test-may-delete-the-rows-tests-added-and-never-a-row-a-production-user-added.md) | Tests delete their own `rate_limit_counters` rows by key | The deletion also names the test organization; a planted row of a non-test organization survives (M18 W9-6) | Dated note | M18 W1b |
| [0148](0148-the-review-refuses-one-thing-at-a-time-the-first-the-customer-can-act-on-and-no-cabinet-means-nothing-lemnaria-supplies.md) | *"Nothing Lemnaria supplies"* | *"Nothing the organization supplies"*; the review keeps refusing inside an organization. ADR 0198's estimate is a separate function and does not touch this rule | Dated amendment | M18 W6a (wording); P5 |
| [0150](0150-the-submission-contract-is-one-io-free-definition-a-request-holds-no-price-reads-only-what-the-sender-wrote-and-the-snapshot-and-the-review-share-one-refusal-rule.md), [0157](0157-the-contact-route-judges-every-request-first-stores-once-answers-one-code-per-kind-and-refuses-a-retry-across-a-change-of-book.md) | One book; one refusal rule | "The book" is the organization's book; unchanged for an organization's own requests; a marketplace send uses ADR 0198 | Dated note each | M18 W5 (0150 and 0157); P5 |
| [0153](0153-a-contact-request-is-stored-once-apart-from-designs-the-application-role-reads-none-of-its-personal-columns-and-code-refuses-before-the-server-what-the-table-would-refuse.md) | Column grants are the boundary on personal columns | Rows also isolated by policy; whether a policy needs `SELECT (organization_id)` beside the column grants is measured in W0 | Dated amendment | M18 W5 |
| [0154](0154-mail-leaves-through-one-provider-neutral-port-and-one-resend-adapter-that-sends-once-and-answers-with-one-of-seven-kinds-and-the-shops-notice-is-the-stored-review-printed-never-priced-again.md), [0165](0165-the-shops-notice-is-a-branded-html-email-with-a-plain-text-fallback-led-by-a-frozen-view-only-link-to-the-kitchen-as-sent-and-the-done-page-shows-the-customers-own-design-link.md) | One shop's notice address, one brand, one public origin (`LEMNARIA_PUBLIC_ORIGIN`) | Recipient, branding and link origin per organization (its canonical host, never the request's) | Dated amendment | P2 |
| [0155](0155-the-mint-asks-a-keyed-per-day-per-network-limiter-first-and-refuses-what-it-cannot-judge-the-owner-names-the-network-source-and-a-destructive-mutant-never-touches-a-database.md) | The owner names the client network source per deployment (`CLIENT_NETWORK_SOURCE`, `HEADER_OF_SOURCE`) | Unchanged; its fail-closed selection is reused for `TRUSTED_HOST_SOURCE` (decision 6) | Dated note | M18 W3 |
| [0162](0162-csp-reports-are-kept-in-a-fixed-size-table-of-our-own-marked-by-the-server-that-wrote-them-and-written-best-effort-after-the-limiter-allows-them.md) | One site's CSP ring of at most 10,000 rows and one cursor | One ring and one cursor per organization (decision 9): the 10,000-row bound holds per organization, the key becomes `(organization_id, slot)`, a new organization's cursor is seeded by the platform path | Dated amendment | M18 W1b, W8a (`0053`); P2 (seed) |
| [0163](0163-the-design-goes-to-the-shops-whatsapp-an-unchanged-kitchen-already-sent-for-shows-its-request-and-a-call-and-the-shops-number-is-one-constant-a-launch-gate-refuses.md) | Decision 1: the shop's number is one constant, `SHOP_PHONE_E164` | The number is Lemnaria's organization data [owner, H]; the launch gate refuses a placeholder in it | **Supersession of decision 1** | P2 (moved from M18 W10; backlog 346) |
| [0164](0164-the-shops-notice-leaves-through-gmail-smtp-by-nodemailer-behind-the-unchanged-port-and-the-stored-mark-is-the-only-guard-against-a-second-notice.md) | A consumer Gmail account sends the shop's notice | A consumer account with no processor agreement cannot send for other organizations [doc: 03 §0 item 3] | Supersession expected (blocked by the mail-provider decision) | P2 |
| [0172](0172-a-client-account-is-an-e-mail-and-an-argon2id-password-a-session-is-a-hashed-host-only-cookie-a-role-is-a-named-set-of-capabilities-and-a-claimed-design-opens-on-any-device.md) | E-mail unique globally; one role set; a claimed design opens on any device | E-mail unique per organization; roles per organization; a claimed design opens on any device *on its organization's hosts* | Dated amendment | M18 W4b |
| [0172](0172-a-client-account-is-an-e-mail-and-an-argon2id-password-a-session-is-a-hashed-host-only-cookie-a-role-is-a-named-set-of-capabilities-and-a-claimed-design-opens-on-any-device.md) (Turnstile) | The Turnstile check requires siteverify's `hostname` to equal the host of `LEMNARIA_PUBLIC_ORIGIN` (`account/turnstile-verification.ts:203` [src]), one deployment-wide origin | Refuses every challenge on any other organization's host; the expected hostname becomes the request organization's verified host. Unreachable in P1 (only Lemnaria's hosts resolve) | Dated amendment | P2 (with the per-organization public origin, backlog 346) |
| [0173](0173-the-staff-area-routes-audit-fail-closed-kitchen-visibility-notes-status-and-pagination-rulings-for-the-lot-3-port.md), [0180](0180-staff-open-a-kitchen-in-3d-on-a-staff-only-route-that-mounts-the-share-view-reads-through-its-own-audited-endpoint-and-mints-no-share-link.md), [0185](0185-the-staff-kitchen-page-leads-with-a-read-only-link-lists-every-cabinet-in-an-accordion-and-says-when-the-price-now-differs-from-the-price-sent.md) | Staff see every kitchen | Staff see their organization's kitchens | Dated note each | M18 W5 |
| [0175](0175-a-cabinet-is-priced-by-an-anchor-at-its-default-width-plus-steps-widths-and-heights-round-up-to-50-mm-and-prices-round-to-10-lei.md) | Prices round to 10 lei (one currency) | Currency and rounding per organization | Dated amendment | P2 (settings), P5 (estimate) |
| [0178](0178-the-m10-dashboard-storage-lifecycle-defaults-notice-seen-and-digest.md) | Seeded singleton rows; `app_designs` may not `INSERT` them | One row per organization (key `organization_id`); a new organization's rows are seeded by the platform path | Dated amendment | M18 W6a; P2 |
| [0186](0186-the-administrator-orders-hides-edits-and-deletes-presets-from-the-staff-screen-and-step-1-follows-that-order.md) | One preset order | `sort_position` unique per organization | Dated amendment | M18 W6b |
| [0187](0187-staff-are-exempt-from-the-customer-limits-four-shared-resource-caps-stay-and-the-new-staff-preset-routes-have-their-own.md) | Staff are exempt from customer limits; four caps guard shared resources, the preset-creation cap *"counted once over every caller"* (`limit-policy.ts:113-121` [src]) | Exempt only on their own organization's hosts; elsewhere they are customers (their session is not found there). **The four caps count per organization** (decision 13), so the resources they guard — one mail sender, one database, one Blob quota — are no longer bounded platform-wide; whether a platform ceiling stays is M18 Q7 (recommended) | Dated amendment | M18 W4b (exemption), W1b (caps); P2 (ceiling, if ruled) |
| [0188](0188-translations-are-edited-for-every-language-in-the-administration-panel-and-go-live-on-publish-as-an-overlay-over-the-deployed-files.md) | One overlay, a singleton draft | One overlay and one draft per organization over the same deployed files | Dated amendment | M18 W6b |

Records read and found to need nothing beyond decision 4's general rule: 0176 (historical: when M10 started), 0177
(book-shape rules, unchanged per book), 0179, 0181, 0184 (per-organization rows follow from the policy).

## Alternatives considered

- **Schema or database (Neon project) per organization.** Rejected for now: it duplicates migrations across N
  databases under a strict migration workflow (ADR 0020, 0042, 0096), caps organizations by plan, and gains nothing
  for small price books and designs. `organization_id` on every row keeps a later move of one large organization to its
  own project an extraction [doc: 01 §3.6].
- **Application-level scoping only, no RLS.** Rejected: the owner asked for RLS [owner, A] as the backstop against
  an accidental cross-organization read [owner, 2026-12-11, relayed], and one missed `where` in about thirty stores
  would otherwise leak. Both layers, as decision 2 says.
- **RLS as the only working layer, the executor setting a context and the statements naming no organization** (this
  record's first draft). Rejected by the owner's ruling on the review's B1: it made a missed policy, a bypassing role
  or a context bug a leak with nothing behind it, and its isolation could not be tested before the policies existed.
- **A column default read from the context** (`default app.current_org_id()`, the first draft's final step).
  Rejected: it lets a statement that forgets its organization write somewhere, needs a schema, a function and a schema
  grant, and needs one more attended migration. No default makes the same mistake a `not null` failure.
- **A policy that calls a function** (`app.current_org_id()`, report 01 §3.1). Replaced by the inline expression
  (decision 2): no schema, no function, no `USAGE` grant to forget.
- **Backfill to organization 1** (research 01 §4). Rejected by the owner's ruling H.
- **A `/[org]/[locale]` route segment now.** Deferred to P2 (decision 6): it moves the whole app tree for a caching
  benefit nothing uses yet.
- **A `BYPASSRLS` role for jobs in P1.** Rejected: a new credential for jobs that can iterate organizations under
  their own context; P2 needs the role for creation and purge, and adds it then.
- **The three telemetry tables as platform tables, one limit across organizations** (this record's first proposal
  for decision 9). Rejected by the owner (M18 Q1): each organization pays separately and gets its own limits.
- **The organization in `rate_limit_counters`' primary key instead of in the digest.** Rejected: it needs an attended
  contract that pre-M18 code cannot tolerate (`on conflict (bucket_key, window_start)` [src]), while the digest
  already defines what a bucket counts; the cost of the digest form is one restart of every counter at the deploy.
- **The override table in M18.** Deferred to P2/P3 (backlog 377): nothing can write it before P2's platform
  administrator, and an empty table changes nothing; M18 builds the seam that will read it.
- **A soak between the deploy and the contract** (the M18 plan's earlier Q6 recommendation). Dropped by the owner's
  Q6 ruling; the restore point and the break-glass runbook stay.

## Consequences

- M18 is large (13 waves): 24 `neon-*` files and 5 row sources and repositories, 23 fakes and 16 instance modules in `apps/web`
  change [src: `ls` counts quoted in the M18 plan §3]. Its waves are sliced by table family (M18 plan §6).
- M18 runs on its own test and dev/e2e databases, inside the existing staging branch, from its first migration to its
  close (M18 plan §4, E3, E4), with its own CI secrets, because the shared databases serve parallel branches
  (backlog 320; ADR 0054), the runner refuses a database whose ledger is ahead of a branch's files [src:
  `migration-plan.ts`], and policies on a shared database would empty every other branch's reads. The breakage this
  avoids during M18 arrives at merge for every branch not rebased onto it; the M18 plan §5.4 names that step.
- After M18's contract step a rollback to pre-M18 code is an outage, accepted by the owner (Q6); the last safe point,
  the restore point and a drilled break-glass runbook are in the M18 plan §5.4 and W8b.
- From P2, one client's limits multiply with the organizations they can reach (decision 13); the platform ceiling is
  required before gate G2 (M18 Q7, owner-ruled 2026-12-11).
- The literal `2` lives only in M18's migrations; after W9 a statement that does not name its organization is a
  `not null` error, never a silent write to Lemnaria.
- Nothing in this record depends on Vercel: the host source is a per-deployment setting, the executor a contract
  over any Postgres driver, and the backup layout a prefix behind an injected port (roadmap OD-6).

## Corrections to the research, recorded here so they are not built

- Report 01 §4 and its SQL sketch: `DEFAULT 1` and *"org 1 as the platform's own shop"* contradict ruling H.
- Report 01 §4 step 6: `CREATE INDEX CONCURRENTLY` cannot run through this repository's runner (decision 11).
- Report 01 §3.1: the runtime role already exists as `app_designs` (ADR 0008); `app_runtime` is not a new role.
- Report 01 §6 assumes Stripe statuses for the lifecycle; report 02 §1.1 finds Stripe unavailable to a Moldovan
  entity. The lifecycle states are the platform's own, mapped from whichever provider P3 adopts.
- Report 01 §1.3 puts staff, admin and marketing on a different apex from tenant subdomains; the owner's intent D puts
  marketing on the apex and the configurator on a subdomain. Not resolved here: roadmap owner decision OD-5.

## Note 2026-12-11 — M18 W0 decision: the executor is the Neon HTTP `sql.transaction`

Appended to an Accepted record; nothing above changes. Evidence: the measurement report
[`research/2026-12-platform/m18-w0/REPORT.md`](../research/2026-12-platform/m18-w0/REPORT.md) and the logs beside it
(PostgreSQL 18.7, `@neondatabase/serverless` 1.1.0, `pg` 8.23.1 in the scratchpad only; every probe from S0.2 on ran as
the SQL-created `app_m18`). The coordinator re-ran S0.2 and S0.3 with the same results (`rerun-s02-s03.txt`).

**Decision (M18 plan §7, W0 Exit).** S0.2 and S0.3 pass for the HTTP driver, so the exit's condition for the
`pg`-shaped form is not met: **W3 implements decision 7's executor over the Neon HTTP `sql.transaction`**, array or
function form (both measured identical). Its interface stays the contract of decision 7, so a later driver changes
only its inside (ADR 0007's row of the table above). No new dependency: `pg` stays uninstalled.

**Both drivers' evidence** [doc: the report, measured]:

- *Scoping and isolation (S0.2).* For HTTP array, HTTP function and a `pg` `Pool`, on the pooled and the direct host:
  the context set by the first statement reads `42` in the third; a bare read afterwards reads `""`; 200 concurrent
  transactions alternating two organizations gave 0 errors, 0 wrong contexts and 0 foreign rows; for HTTP, a bare read
  after a failed transaction reads `""`. For HTTP the two "hosts" reach the same endpoint [src, in the report].
- *`pg` reuse (S0.2).* After an explicit `ROLLBACK`, a failed transaction rolled back in `catch`, or a commit, the next
  borrower reads no organization. **After a JS throw following `set_config` and a `release()` without `ROLLBACK`, the
  next borrower runs inside the abandoned transaction and reads `42`.** Not used in M18; the rule for any future `pg`
  path is in the plan §5.5.
- *Policy (S0.3).* Decision 2's inline policy held in all six executor × host combinations: no context sees 0 rows and
  its insert is refused 42501; context A cannot see B's rows, updates and deletes 0 of them, and an insert naming B or
  an update moving a row to B is refused 42501. Error classes for ADR 0146: HTTP `NeonDbError`, `pg` `DatabaseError`,
  SQLSTATE in `.code`. The `nullif` in the expression is load-bearing (without it, an empty setting fails 22P02).
- *Grants (S0.4).* The policy needs no `SELECT (organization_id)`. **An upsert whose conflict target lists
  `organization_id` does**: refused 42501 without it on a policy table and on a table with no RLS, and `on conflict on
  constraint <name>` refused the same on the policy table; a targetless `on conflict do nothing` succeeded (a targeted
  `do nothing` was not measured). So `contact_submissions`, the one tenant table whose `SELECT` is granted by column, needs the grant from
  W5, not W8b; the plan's amendment of this date also records the column-level `INSERT` grants the statement rule
  reaches. ADR 0153's W5 amendment carries the grant.
- *Latency (S0.6, laptop, not a serverless figure).* HTTP scoping adds about 3–4 ms at p50; a scoped `pg` read is four
  round trips (about 180 ms p50 against 44 ms bare).
- *Retry (S0.7).* ADR 0145's real retry re-sending a committed scoped write left one row under a per-organization key
  and `on conflict … do nothing`, on all four executor × host runs.
- *Informational (S0.5, for ADR 0198).* A second `set_config` inside one array re-scopes the statements after it.

**S0.1, the role attributes.** Measured on staging only: `app_m18` — `rolsuper`, `rolbypassrls`, `rolcreaterole`
false, not in `neon_superuser`, owns no table in `public`; the staging owner `staging-boss` — `rolbypassrls` and
`rolcreaterole` **true**, member of `neon_superuser`, owns no table in `public`. **Preview and production, and each
environment's migration role, are owner-run and not measured.** By the plan they are recorded either way, so this
blocks nothing in W1 to W8a. It matters for I2 (whether a migration's DML after `0054` sees every organization's rows,
as the staging owner's would) and for W8-4's "no `BYPASSRLS`" on production's `app_designs`: the owner's preview and
production S0.1 rows are owed **before W8b closes**, and W8b's close is the gate.

## Note 2026-12-12 — M18 W3 close (the scribe)

- **Raw opener** means the connection-opening exports `openApplicationDatabase`, `openDatabase`, `openDatabaseSession`
  and the driver's `neon`; the census fails a tenant store that imports one.
- **`parseOrganizationId` is removed from the persistence public index** (supersedes W1's ruling that exported it): an
  `OrganizationId` is minted only from a directory row.
- **Gate:** no environment sets `TRUSTED_HOST_SOURCE` or turns the fallback off until every route, page and API handler
  calls `resolveRequestOrganization()` with a census proving it, and the resolver is bounded against client-chosen hosts
  (backlog 388). Rulings (a) to (h) and the Next 16.4.6 source check: M18 plan §7 W3.

## Note 2026-12-13 — M18 W4a close (the scribe)

Recorded from [`M18-W4a-designs-plan.md`](../milestones/done/M18-W4a-designs-plan.md) §4 and the branch
`claude/m18-w4a-designs-33b152`, awaiting the coordinator's merge.

- **R1** is the executor shape agreed with W4b: the statement scope carries `isRetry`; no `isolationLevel` option on the
  scope. Isolation is passed as a per-call executor option (`mint` and share `issue` use `ReadCommitted`).
- **R5, R6, R7 are accepted states until `0051`.** R5: with another organization's row planted under the same global
  `token_hash`, an `issue` or `record` of that token leaves the other row byte-identical and answers `refused` or
  `taken`; the unscoped sub-select is deliberately not "fixed". R6: a cross-stamped share link opens on neither
  organization. R7: a view naming another organization's contact request is stored stamped with the caller's
  organization, because guarding it would need `SELECT (organization_id)` on `contact_submissions`, which is W5's grant.
- **Targetless upsert rule (R2, as shipped).** The mint's two inserts use `on conflict do nothing` with no target and a
  read-back that names the organization. The share-link and sent-kitchen-view inserts keep `on conflict (token_hash) do
  nothing` on the global key (d10).
- **Owed to W8a:** share `issue` statement (3) on both arms, the mint's two inserts, the view insert, and thumbnail
  ruling (e).
- **R9 and the rollback hazard:** until RLS lands a rolled-back deployment's flat backup files hold every organization's
  rows, not an empty set (see the ADR 0012 amendment of this date).
- **Amendments of this date:** ADR 0002 (R8), ADR 0012 (R9 to R11), ADR 0114 (R8, R12) and ADR 0145 (R1 to R3).

## Dated note — 2026-12-13, M18 wave W5, on decision 10 (the scribe; commit `43d770fd`; nothing re-run)

The expand-window pattern, as W5 built it [doc-quoted: coordinator rulings, W5 logic review]: until W8a, an `on conflict`
targets the old key with a guard (`where t.organization_id = excluded.organization_id`) or is `do nothing` plus a
read-back naming `organization_id`; a cross-organization conflict yields no row and is refused, never success. A 23505 on
exactly the non-arbiter index is sent once more (two attempts in total). W8a removes this for C4, K2 and K4. The K1
(`design_id`) and A2 targets are permanent and rely on `designs.id` staying globally unique. W8b asserts the `do update`
guard is evaluated before the row-security conflict check (inference).

## Dated note — 2026-12-14, M18 wave W7, on decisions 6, 7 and 11 (the scribe; the earlier text is not edited)

Recorded from [`M18-W7-cross-check-plan.md`](../milestones/done/M18-W7-cross-check-plan.md) §4 (D1, D3, D6, D7 and their
dated amendments) and the code on branch `claude/m18-w7-cross-check-85309c` at `17b96777`. Tiers: **[plan]** quoted from
the plan; **[src]** read by the scribe at this commit. The scribe ran no test; the plan's QA and review evidence is not
restated here.

**D1: the job executor and the context echo (decision 11).** `packages/persistence/src/job-scoped-executor.ts` exports
`openJobScopedExecutor(organizationId, connectionUrl?)`, which builds an ordinary `ScopedExecutor` over a driver decorated
by `withContextEcho`. `scoped-executor.ts` and its statement lists are unchanged, and the request paths keep
`openScopedExecutor` [src; plan D1].
- **The guard, in the transaction.** Behind the executor's context statement the decorator sends a **guard**: `select
  (case when current_setting('app.org_id', true) is not distinct from $1::text then '1' else 'context-mismatch'::text
  end)::int`. It makes Postgres abort the transaction (SQLSTATE `22P02`, message naming `context-mismatch`) unless the
  context is the job's organization, `NULL` and the empty text included, so **no later statement of that transaction
  takes effect** (`job-scoped-executor.ts:114`). This is the coordinator's amendment to D1 (prevention, not detection): the
  batch is one `sql.transaction`, so a check made only after it returned could not stop a prune's `delete`.
- **The echo.** A third statement reads `current_setting('app.org_id', true)` back. Its reply must be one row naming the
  organization, or the decorator refuses it; this is the second layer, for a driver that never ran the guard. Both replies
  are stripped before the executor reads its own (`withoutGuardAndEcho`). The decorator relies on the context statement
  being first, and refuses a transaction with none.
- **The latch.** After the first refusal `hasMismatched` stays set and the decorator sends **nothing further**: every later
  call throws the same error without reaching the database.
- **A mismatch is never repeated.** It is a `JobContextMismatchError` named `JobContextMismatchError` with code
  `CONTEXT_MISMATCH`, fixed text kept through the executor's reduced cause; `jobFailureCauseOf` answers
  `"context-mismatch"` for it or for an error whose `cause` is it. A job reports that code and not the generic `database`
  [src: `jobFailureCauseOf`, `:146`; the retry classification is the plan's C1.3, not re-read].
- **Used by** the three backups and the prune and digest routes: `backup-designs.ts`, `backup-presets.ts`,
  `backup-price-dashboard.ts`, `app/api/cron/prune-rate-limits/route.ts` and `app/api/cron/staff-change-digest/route.ts`
  [src: grep for `openJobScopedExecutor`].
- **The digest shares one job executor per organization per run.** `refusedOrganizationsOfOneRun` in
  `apps/web/src/app/api/cron/staff-change-digest/route.ts:94` opens one executor per organization on first use and gives it
  to that organization's kitchen-change store **and** to its words' reads
  (`loadEffectiveMessagesOverJobExecutor`, `apps/web/src/lib/server/translations/effective-messages.ts:569`), so a refusal
  at any step latches every later step of that organization. The map lives in the call, never in the module.
- **The words' reads fail closed at a deadline.** `JOB_WORDS_READ_DEADLINE_MS = 3_000`
  (`effective-messages.ts:115`) is both the newest-version and the texts deadline of a job's loader. A read that does not
  answer in time throws `OverlayDeadlineExceeded`, which the loader's `mustReachCaller` lets through to the job (`:575`),
  and the route answers it as that organization's `failureCause` **`"wording-timeout"`**. An organization that refused its
  context has `failureCause` **`"context-mismatch"`** (`route.ts:43-47`, `:166-169`). Neither is served as the files. The
  other organizations still run, and the run answers `503`. The pairing with a long deadline is deliberate: a refusal that
  arrives later than a request would wait must still reach the job, and a read that never answers must not hold the run.
  The deadline's own consequence for the run's length is in the backlog (the route sets no `maxDuration`).
- **Not proved on a live database here.** The guard's two live properties (a matching context passes, a mismatched one
  leaves no later write) are the plan's **[N]** arm on `lemn_conf_m18_test`; this note cites no result for them.

**D3: the log rule (decision 6, the organization is never ambient).** Every structured line a server module writes carries
`organizationId`; the value is the id or the constant `UNRESOLVED_ORGANIZATION = "unresolved"`
(`apps/web/src/lib/server/organization/log-organization.ts:8`). Each module's line type extends `LineOrganization`, whose
`organizationId` is required and never optional (`:18-20`), so a call that names neither does not compile [src]. No
`AsyncLocalStorage` (M-5).
- **"Once" lines are once per organization.** `claimFirstLine(written, scope, key)` (`first-line-claim.ts:9`) stores
  `"<scope>/<key>"`, so one organization's first line never hides another's. It imports nothing because `proxy.ts` may
  reach no type of the persistence package.
- **`"unresolved"` is for a line written because the organization could not be told**: the resolver's own failure, and
  **run-level** lines that belong to no single organization (the amendment to C3.2): a cron's listing failure and the
  designs backup's rotation of the flat files. A literal `2` is not written for them, which the test
  `qa-m18-w7-no-default-organization` forbids [plan C3.2 amendment]. The digest route's run line does this at
  `route.ts:232`; the directory-fallback line of the translations does it at `effective-messages.ts:656`.
- **Process-level lines are allowlisted with a reason** (the password hasher, the mail senders, Turnstile's test-secret
  warning, `proxy.ts`'s resolver-unavailable line, a cron's "none listed" line) [plan D3]. The census is
  `apps/web/tests/lib/server/log-organization-census.test.ts` [src: file exists; body not read].
- **The failure path resolves the organization late.** `apps/web/src/lib/server/organization/organization-of-failed-request.ts`
  reads it from the request **only when the line is about to be written**: `organizationOfFailedRequest()` for a route that
  fails or refuses, `organizationOfAbsorbedFailure()` for a page that answers "unavailable" (Next's own control flow still
  reaches the framework). A resolution that itself fails is `"unresolved"`. **Caveat (source-verified):** the host answers
  are cached for `HOST_ANSWER_TTL_MS = 30_000` per directory (`host-resolution-cache.ts:8`), so within 30 s the line names
  the organization the route ran under, but a remap, a suspension or an eviction in between can name another or none, and the
  file's own comment says so. A caller that holds its admitted organization passes that one instead.
- **C3.4 (what a line may not gain).** A line gains `organizationId` and nothing else, never a key, token, e-mail or error
  message. The one amendment: a cron's organization-listing failure line gains `directoryFailure` (a closed kind) and, only
  for `misconfigured`, `variable: "DATABASE_URL"`, both fixed text from
  `apps/web/src/lib/server/organization/directory-failure-fields.ts`, never a value, message or cause. The five jobs'
  listing lines use it: `backup-designs.ts:576`, `backup-presets.ts:467`, `backup-price-dashboard.ts:619`,
  `rate-limit/prune-rate-limits.ts:161` and the digest (`staff/run-staff-change-digest-for-manufacturers.ts:109`, written by
  `route.ts:235`).

**The `misconfigured` directory failure.** `packages/persistence/src/organization-directory.ts:138-173` adds a fourth
`OrganizationDirectoryFailure`, `"misconfigured"`: the application's connection variable is missing or not a Postgres
connection string, which a retry never fixes. It is the same `OrganizationDirectoryError` class, named apart
(`OrganizationDirectoryMisconfiguredError`), and its message names `DATABASE_URL` and never its value. Consequences at
HEAD: `i18n/request.ts` falls back to the deployed files for any directory failure, `misconfigured` included, and the
fallback line carries cause `misconfigured` and `organizationId: "unresolved"` (`effective-messages.ts:667`, `:656`); the
cron listing lines above carry `directoryFailure` and `variable: "DATABASE_URL"`. It is distinct from the host source's
`HostSourceMisconfiguredError` (`TRUSTED_HOST_SOURCE`, which `i18n/request.ts` rethrows): the directory's failure concerns
`DATABASE_URL`.

**D6: the cron exemption (decision 6; closes the parent plan's :68-69).** `apps/web/src/proxy.ts:143-152` skips **only the
host check** (`answerUnlessHostIsRefused`) for a cron path; the header strip and the security headers still run
(`answerRequest`). The match (`isCronPath`, `:161`) splits the path as the framework normalises it and requires an empty
leading segment, then `api`, then `cron`, then a **non-empty** fourth part; it never decodes or collapses. So `/API/cron/x`,
`/api/%63ron/x`, `//api/cron/x`, `/api//cron/x`, `/ro/api/cron/x`, `/api/cronx` and a bare `/api/cron` keep the host check.
`/api/cron/x/y` passes it, since only the third and fourth parts are read [src: `isCronPath`]. A misconfigured host source
is still refused before the cron test (`:147`). `CRON_SECRET` stays the routes' only gate (see ADR 0009's note of this
date). The tests are `apps/web/tests/qa-m18-w7-cron-host-exemption.adversarial.test.ts` [src: file exists; body not read].

**D7: what the module-state census counts as a cache (M-6).** The scanner
(`apps/web/tests/support/module-state-scanner.ts`) uses the TypeScript compiler API over `apps/web/src/lib/server/**` and
`proxy.ts`. It counts every top-level `let` or `var`; a `const` initialised by `new`; a `const` initialised by **any call
not on the short pure list** (`Object.freeze`, `Symbol`, `Symbol.for`), which is how a cache held inside a factory is seen;
an empty `{}` or `[]` a caller can fill; a `static` class member or default export built the same way; and **any reference
to `globalThis`**. A `const` that is a function or only literals is not a finding, and neither is what a function body
builds when it runs [src: `scanModuleState` header comment]. The census
(`apps/web/tests/lib/server/module-state-census.test.ts`, entries in `module-state-census-entries.ts`) classifies each
finding as **keyed by organization** (a named test that must exist, be live and name the module), **holds no tenant data**
(a reason), or **owed**; an unclassified finding is red and so is an entry that matches nothing. **No entry is owed at HEAD**
(test `has no entry owed to a wave, so the census is closed`). Planted fixtures prove each form is seen.

## Dated note — 2026-12-15, M18 wave W8a, on decisions 10 and 11 (the scribe; the earlier text is not edited)

Recorded from [`M18-W8a-contract-plan.md`](../milestones/done/M18-W8a-contract-plan.md) (D1 to D12, §5.2, §13, §14) and its
*W8a close* section, on branch `claude/m18-w8a-contract-fks-02c6ac` at `2a3a0a9d`. **The branch is not merged**; the close
gates and the dev e2e (W8a-29) have not run. Tiers: **[doc]** quoted from the plan or the coordinator's close brief;
**[src]** read by the scribe in `packages/persistence/src/migrations/` at this commit; **[inf]** reasoning. The scribe ran
no test. The counts live in the plan's close section.

**Decision 10, as shipped.** Migrations `0048` to `0053` exist and are the contract [src]. The foreign-key inventory is
**27 foreign keys to `organizations` plus six composites**; no foreign key was added among the six shape-checked tables
this decision names, which stay as the decision left them [doc: plan D4, W8a-7]. The six composites are four in `0051`
(share links and thumbnails to `designs (organization_id, id)`, sessions and e-mail tokens to `accounts (organization_id,
id)`, each added beside and then replacing the old foreign key) and two in `0052` (views to `contact_submissions
(organization_id, client_request_id)`, entries to `staff_change_digest_rounds (organization_id, day_key)`) [doc: plan
§3.6, §3.7]. `designs.id` and `accounts.id` stay global (the decision's own text; plan W8a-11).

**Decision 11, as shipped.**
- **D2, naming.** Every promotion is `add primary key using index <index>` with **no `CONSTRAINT` clause**, so each new
  primary key keeps its expand index's name [src: `0052:25,40,47`, `0053:14,22`]. No `<table>_pkey` is reused, so a
  re-run's `drop constraint if exists <table>_pkey` cannot hit a new key. Each matcher accepts one name.
- **D3, re-runnable.** Every drop is `if exists`; every add and promotion is a `DO` block guarded on `conname` **and**
  `conrelid` [src: `0052:12-49`, `0053:10-24`]. Decision 4 of ADR 0042 depends on this; its two limits are on that record.
- **D5, order.** In `0052` the composite foreign key is added valid beside the old one, the old foreign key is dropped, the
  old key is dropped, then the index is promoted [src: `0052:12-27`, `:28-42`]. That is the **primary order**, not the
  plan's fallback (§3.7), which applied only if PostgreSQL refused to promote an index that a foreign key references.
- **`not null` on the `singleton` columns** whose primary key is dropped (`0049`, `0050`, `0053`) is explicit, because a
  `check (singleton)` passes a null [src: `0053:18`; doc: plan D7].
- **Attended.** `0048` to `0053` are the repository's first attended files, named in `migration-safety.test.ts` (D1). The
  screen reads every file in the checkout, so `deploy.yml` refuses every run from `0048`; see the note on ADR 0096.

**D10's consequence, and one correction.** M18 code deploys at step 2 onto `0036`-`0047`; until step 3 a
same-organization **race** answers a store error, not its normal answer: four were planned [doc: plan D10]. **A fifth
case, a single request, is not a race.** A contact request whose freshly drawn reference is already held is refused under
`0008`'s global `contact_submissions_reference_is_unique`, and the matcher accepts only `0045`'s name, so it answers a
store error. The odds are about one in 10¹² per stored request (40 random bits) [doc: plan D10 amendment 2026-12-15 and §5.2,
from the coordinator-run QA1.2 probe at `0047`]. The plan's claim that the single-request paths are unchanged in the window
is therefore **false for this one path and an inference for every other**: the dev e2e that was to evidence it now runs at
`0053`, so no run executes W8a's code against `0047` [doc: plan §13, W8a-29]. The five rows are W8b's to carry into the
deploy runbook's step notes.

**Not shipped by this wave, so not recorded as done:** `0054` and `0055`; the runbook step notes; the per-organization
cursor seed for a new organization (P2, backlog 343).

## Dated note — 2026-12-15, M18 wave W8b, on decisions 2, 5, 8 and 12 and on the W0 note (the scribe; the earlier text is not edited)

Recorded from [`M18-W8b-rls-and-deploy-plan.md`](../milestones/done/M18-W8b-rls-and-deploy-plan.md) (§3, §5, §13, §16) on branch
`m18-w8b-rls` at `e7f93f79`. **The branch is not merged.** Tiers: **[coord]** measured by the coordinator on 2026-12-15 and
relayed; **[pg]** the PostgreSQL 18 `CREATE POLICY` manual, as quoted to the plan; the scribe re-ran and re-fetched nothing.

- **The owner bypasses row security; no owner-run result is RLS evidence (decisions 8 and 12).** The owner `staging-boss`
  has `BYPASSRLS` and **owns all 30 tables** on `lemn_conf_m18_test` and `lemn_conf_m18_w8a` [coord, 2026-12-15]. `FORCE`
  binds an owner, and `BYPASSRLS` exempts it, so every owner-run green is regression evidence only. Only `app_m18`
  runs (wrapper mode `w8a-app`) count.
- **A discrepancy with the W0 note above, recorded with both readings.** That note says the staging owner *"owns no table
  in `public`"*. It was taken on a database this record **does not identify, so it is recorded as unknown** (Q11). The 2026-12-15 reading is on `m18_test` and `w8a`. The two are not reconciled. Both go to the **open
  S0.1 gate**.
- **The S0.1 gate moves (decision 5's context; the W0 note above).** That note made W8b's close the gate for the owner's
  preview and production rows. W8b closes with it **open** (Q4): it is owed before §5.4 runs on preview or production,
  and STATUS names it. This overrides the W0 note's *"before W8b closes"* by dated record, not by edit.
- **`ON CONFLICT DO UPDATE` errors; it does not skip (decision 2).** [pg], and measured as `app_m18` after `0054`
  [coord]: a conflict naming another organization's row answers 42501. The five guarded upserts answer fail-closed
  (`unavailable`, 503, or a write refused with reads open, by site); `ON CONFLICT (id) DO NOTHING` on presets gives 0
  rows and no error; staff `saveStatus` raises 22003. No site turns a normal-path input into a user-visible failure. The
  per-site table is plan D5's amendment.
- **Break-glass (decision 5, P1 creates no `BYPASSRLS` role).** Procedure (a), deliberate cross-organization work, uses
  the **existing** bypassing owner and **creates no role**; within one organization it works inside that organization's
  context. Procedure (b), the emergency disable, was drilled on `w8a`: 211 ms to disable, 441 ms to re-enable.
- **The runbook's validity rule is stricter than the plan row's.** It keeps `rolbypassrls` true only; the plan's
  *"or no table has row security"* was dropped (D8 amendment).
- **The drill is on `w8a`, not `m18_test` (D16).** The coordinator drills `m18_test` at merge.

## Dated note — 2026-12-16, M18 wave W9, on decisions 2 and 12 (the scribe; the earlier text is not edited)

Recorded from [`M18-W9-no-default-plan.md`](../milestones/done/M18-W9-no-default-plan.md) on branch
`claude/m18-w9-no-default-55ed25`, **not merged**. Figures are [coord, relayed]; the scribe ran nothing.

- **W9-2 is refined (D1): 42501 versus 23502.** After `0055` an insert that omits `organization_id` fails 23502 for a
  role row security does not bind, and 42501 with the row-security message for one it binds.
- **D2's exception.** One organization-2 write is allowed, in a rolled-back transaction, so the pre-`0055` run really
  reaches the default.
- **W9-1 is the RLS-alone proof under a given context.** It is skipped in CI; its evidence is the `w8a-app` run.
  **Boundary:** it does not defend against arbitrary SQL as the application role, which can call `set_config` itself.
- **A fresh session reads `app.org_id` as `""`** (measured on Neon). Production sets the context transaction-local only,
  through the scoped executor.
- **W9-3 runs on every push** (the catalogue check, in the persistence jobs, `pnpm ci:local` and pre-push).
- **Break-glass trade-off (security SF-1).** During a procedure (b) window after `0055`, an insert that omits
  `organization_id` lands silently in organization 2 rather than failing. This is accepted because pre-M18 code may need
  to run. The runbook counts organization 2's rows per tenant table before the disable and again after the re-enable (`cc9241ac`); each table that grew, and by how much, goes in the record's reason, never the rows.

## Dated note — 2026-12-23, M23 wave W1, on decision 6 (the scribe; the earlier text is not edited)

**Built on M23's branch, not merged; database checks pending (migration `0056` applied nowhere, no live test run).**
Recorded from [`M23-W1-host-gate-plan.md`](../milestones/M23-W1-host-gate-plan.md); figures [coord, relayed].

- **The snapshot replaces `HOST_ANSWER_TTL_MS` and `host-resolution-cache.ts`.** The file is deleted [source-verified:
  the TTL constant no longer appears under `apps/web/src`]. One snapshot of the host directory is refreshed after 30 s,
  asked once at a time, with a **5,000 ms deadline** that rejects as `unavailable`; a failed refresh is not served stale.
- **Suspension is its own outcome.** A suspended organization answers `503` (the proxy, and the code behind it), never
  `404` and never the fallback. Any other status but `active` stays `not-found`.
- **A bad organization row fails only its own hosts** (`unexpected-answer`); it is never the fallback.
- **The caveat near line 508 (failure lines) is partly superseded.** The per-host 30 s cache it names no longer exists,
  but the failure line still resolves late, now against the snapshot, so one request can still be judged under two
  organizations if a refresh lands between its resolutions (backlog 412).
- Not decided here: owner question Q14 (what other organizations' hosts show in a full directory outage), and the neutral
  `503` page (M23 Q12).

## Dated note — 2026-12-23, M23 wave W3, on decision 13 (the scribe; the earlier text is not edited)

**Built on M23's branch, not merged; database checks pending (migration `0058` is not written yet, it is slice I's; no
live test run).** Recorded from [`M23-W3-platform-ceiling-plan.md`](../milestones/M23-W3-platform-ceiling-plan.md)
*As built*; figures are the plan's and the owner has not ruled on them (M18 Q7's yes covers the ceiling, not these
numbers).

- **The ceiling Q7 asked for now exists in code, for mail only.** One counter for the platform, with no organization in
  its key, beside each organization's own bucket and never instead of it. A closed set `PLATFORM_CEILINGS` in
  `limit-policy.ts`, apart from the policies; a key cannot carry an organization, because its digest purpose allows no
  such field. The counter's table (`platform_rate_limit_counters`, no `organization_id`, no policy) is a platform
  table in the sense of decision 9 and is **specified, not created**.
- **Where it applies.** A decorator inside both mail-sender factories, so contact notices, the staff digest and account
  mail are counted with no edit to their paths. A refusal answers the existing `quota-spent` outcome; no outcome kind is
  added. The nightly prune gains a platform step.
- **Figures [plan; proposed, not ruled].** `platform-mail-sent`: 400 a UTC day, 10,000 for the e2e twin
  [source-verified: `limit-policy.ts:1158-1159`]. Six sign-up and directory-miss ceilings are defined with no production
  caller until W4 and W5; four of their figures are proposed by the plan because Q7 gave none.
- **A counter that cannot answer lets the mail through**, after at most 1,000 ms [source-verified for the constant:
  `platform-mail-ceiling.ts:14`; the rule is the plan's D8]. Not owner-ruled.
- **What this does not discharge.** Decision 13 requires the ceiling **before a second organization is reachable (gate
  G2)**. It is not met until `0058` and its grant are applied and checked, and the six sign-up and miss ceilings are
  wired (W4, W5). The ceiling counts attempts, not deliveries, so a flood of account mail spends the figure the shop's
  own notices use.

## Dated note — 2026-12-24, M18 is live (decisions 5, 8, 11 and 12; the earlier text is not edited)

Run by the owner with [`m18-deploy-order.md`](../runbooks/m18-deploy-order.md); the coordinator prepared the commands, read
each output the owner pasted, and at the owner's request made the merge [run, 2026-12-24, UTC].

- **S0.1 is measured on both environments, and the gate is met.** Postgres 18.7. The owner roles, `lemn-conf-staging-role`
  (preview) and `lemn-conf-v2-boss` (production), have `rolbypassrls` and `rolcreaterole` true, are members of
  `neon_superuser`, and own the 28 tables `public` held before `0036`. `app_designs` has `rolsuper`, `rolbypassrls`,
  `rolcreaterole` and `neon_superuser` membership all false on both, and owns no table: row security binds it.
- **The order that ran.** T0 17:59:50 (preview) and 17:59:54 (production). `0036` to `0047` from the tag `m18-expand`:
  preview 18:00:58 (13 s), production 18:10:27 (14 s). Grants, then the merge of PR #28 at 18:38:14 (`71a37d0e`), read back
  as the live deployment's commit. `0048` to `0055`: preview 18:52:14 (18 s), production 19:01:18 (21 s).
- **After, on both:** ledger 55 and level; 27 of 27 tenant tables as the catalogue query expects; no `organization_id`
  default; 33 violation counts of 0; no orphan row; every exact table's recount equal to T0's, and none moved.
- **A gap in the runbook, found before it did harm.** Step 1b's list left out `0036`'s two `GRANT SELECT` statements on
  `organizations` and `organization_domains`. They were issued with the other 14, and the list now names them.
- **The exports' row counts were not recorded.** Step 0 asks for them. All three exports answered 200, which the code gives
  only for a complete walk; the owner accepted that and a Neon branch of each database instead ("Yes, skip the counts").
- **The privilege test as `app_designs`: 99 passed, 1 failed, the same on both.** The failure is the e-mail-change store's
  confirm (42501 on `accounts`): `UPDATE (email, email_normal_form)` is withheld on purpose (runbook step 4b, ADR 0172) and
  `EMAIL_CHANGE_ENABLED` is false. The test stops there, so that store's later statements were not planned as this role.
- **In use.** On production after `0055`, a sign-in, a new design, its save and a save as preset answered 200 or 201, with no
  error in the log.
- **Kept until the owner retires them:** the Neon branches `before-m18-preview` and `before-m18-production`.

## Dated note — 2026-12-25, M23 wave W5, on the platform's name (the earlier text is not edited)

- **The platform's name is Furniture Builder.** Owner, 2026-12-25, relayed by the M18 session: *"Main name for white list
  will be Furniture Builder and I accept textx"*, read as "white label" and "texts".
- It stands wherever the platform speaks for itself, first on organization sign-up: the pages, their titles, and the sign-up
  mail's subject, body and sender name. It is one constant in code, never a word in a message file.
- Lemnaria (organization 2) keeps its own name on its site, in its mail and on its documents.
- It decides no domain, sender address, logo or Russian text, and changes no row of any database. The name's trademark is
  not checked. The rest of OD-4 in the [roadmap](../PLATFORM_ROADMAP.md) stays open.

## Dated amendment — 2026-12-27, consumer organizations show no price in version one, and get a simple free PDF (decision 3; the earlier text is not edited)

**Provenance.** Both rulings below are **relayed by the coordinating session**, which quoted the owner's chat words to the
scribe. They were not typed in this repository session, and the scribe did not hear them. The wording is copied as relayed,
typos included. Nothing here was run [doc-quoted, relayed].

### Amendment 1 — no prices for consumer organizations in version one

The owner, relayed:

> "no prices will be shown only from a manufacturer whitelist, he will set them and will be possible to show them, for
> simple users that will just use the configurator to build the 3D and renders , now prices can be show, like I mewntioned
> maybe in future will be able to send to existing manufacturers regustered as whitelables but first version will not
> include prices. Maybe we can only send a estimation with a clear claim that this is only a estimation based on internet
> researches and not a real price"

- **The ruling.** A consumer organization (kind `consumer`; today organization 1) shows **no price** in version one, and its
  pages **mention none**. Prices come only from a manufacturer, who sets them, and they could reach a consumer later through
  a send to a registered manufacturer (ADR 0198, Proposed). Nothing here prejudges that send.
- **A reading, not the owner's words.** The sentence *"now prices can be show"* is read as **"cannot"** (*"now prices cannot
  be shown"*). The reading is the coordinating session's and the scribe's; it is the only one that agrees with the sentences
  around it (*"no prices will be shown"*, *"first version will not include prices"*). If the owner meant otherwise, this
  amendment is wrong and needs a new one.
- **What it replaces.** The W5 plan's default for N2, that prose naming a price without a figure is out of scope
  ([`M21-W5-editor-plan.md`](../milestones/done/M21-W5-editor-plan.md) §3.a row 14, §10 N2). W5 hid every figure; the owner's
  words reach the sentences too, and the W5 review-fix round (`92831032`) removed price prose from the consumer pages it
  reached. **What still says "ofertă" or "Cere oferta"** (14 lines of `messages/ro.json` match `ofert`, by the scribe's
  grep count of matching lines) **stays until the PDF wave replaces the call to action** (Amendment 2).
- **A later maybe, not built and not planned.** *"Maybe we can only send a estimation with a clear claim …"*: a labelled
  estimate, saying plainly that it rests on internet research and is not a real price. Recorded as a backlog item (445 in
  `backlog/open.md`) with no owner and no wave.
- **Unchanged.** Manufacturer organizations show prices as before. ADR 0198 stays Proposed.

### Amendment 2 — a simple free PDF for consumer organizations

The owner, relayed, on 3D renders and documents:

> "hmm here i would provide or generate the 3D renders or Generate PDF that will include all details + renders"

and, to the coordinator's question *"Build a simple consumer PDF right after W5?"*:

> "Yes, simple PDF"

- **The accepted proposal, as the coordinator relayed it.** *"Descarcă PDF"* **replaces the quote request** on the consumer
  review page. The PDF lists the cabinets, sizes, materials and hardware, with a few images from the 3D view, and **no
  prices**. It ships with the fix that opens the consumer review without a price list (organization 1 has none, W5 plan F1).
  Photoreal renders stay later and paid (roadmap P6; backlog 362 to 365). Manufacturers are unchanged.
- **Planned, not built.** It is proposed as wave **W7** of M21 (W6 is English); plan
  [`M21-consumer-pdf-plan.md`](../milestones/done/M21-consumer-pdf-plan.md). The proposal, the one owner question still open (what a
  consumer may choose for materials, hardware and accessories) and the review tier are there. Until it is built, the
  consumer review still carries today's call to action.
- **A later decision of its own.** The plan's §3.1 to §3.4 (the catalogue, in-browser generation, the fitted views) ask for
  one ADR when W7 is built. This amendment records only the owner's two answers.

### Dated note — 2026-12-27, the one open question of Amendment 2 is answered

Unlike the two rulings above, this one was **typed by the owner in the M21 session** and relayed to the scribe by the
coordinator. The question put to them: *"Should the PDF leave out the sink cover and the drying rack, and offer the three
materials and three hardware levels (Standard, Hettich, Blum)?"* The owner:

> "Yes, leave them out, start the PDF wave"

- **The ruling.** The consumer PDF names the three materials (`MATERIAL_IDS`: PAL, painted MDF, natural veneer) and three
  hardware tiers (Standard, Hettich, Blum). **Neither built-in accessory (sink cover, dish drying rack) is listed in version
  one.** Accessories are derived by the configurator and never chosen by a customer.
- **W7 has started** (nothing built at the time of this note). The plan's other open items (its Q0 and Q2 to Q7) remain
  recommended defaults, not owner approvals. Plan: [`M21-consumer-pdf-plan.md`](../milestones/done/M21-consumer-pdf-plan.md) §10.

### What this supersedes

- Nothing in an ADR's text. The W5 plan's N2 default is replaced (Amendment 1), listed in
  [`SUPERSESSIONS.md`](SUPERSESSIONS.md).
- ADR 0148 (the review's refusals and its *"Cere oferta"* call to action) and ADR 0150 (the contact request) **stand for
  manufacturer organizations**. For consumer organizations they are to be narrowed by W7's own record when it is built. They
  are **not** amended here, because nothing replacing them exists yet.

## Dated note — 2026-12-28, on the notes of 2026-12-23 for M23 (the earlier text is not edited)

M23's notes above say "built on M23's branch, not merged; database checks pending". The code is on `main` since 2026-12-27
(pull request 40, `f6c8bd60`), after its migrations (pull request 39), and its database tests pass in GitHub's run of the
merged commit. Production does not set `TRUSTED_HOST_SOURCE` [run: variable names listed, 2026-12-27]; preview was not checked.
