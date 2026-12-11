# Research 1: turning the Lemnaria configurator into a white-label multi-tenant platform

Date: 2026-12-11. Scope: routing, auth, Postgres RLS on Neon, migration, branding, lifecycle and pitfalls.

**Evidence labels.** **[doc]** means a primary doc I fetched today says it, with the URL next to it.
**[repo]** means I read it in this repository at HEAD. **[inference]** means it is my reasoning and has
not been verified. Anything marked [inference] that carries weight comes with a test or a "verify" note.

**Two repo facts that shape the whole report [repo]:**

- At runtime the persistence package uses only the Neon **HTTP** driver: `openDatabase()` returns
  `neon(connectionUrl)` (`packages/persistence/src/open-database.ts:66`). A `Client` session is used only
  by the migration runner (`openDatabaseSession`, line 82). Writes already go through
  `sql.transaction([...])` batches (for example `neon-staff-preset-store.ts:324` and
  `share-link-repository.ts:131`).
- The session and visitor cookies already use the `__Host-` prefix with `httpOnly` and `sameSite: "lax"`
  (`apps/web/src/lib/server/account/session-cookie.ts:16`, `apps/web/src/lib/server/visitor.ts:17`).

---

## 1. Tenant routing on Vercel and Next.js 16

### 1.1 Middleware is now called `proxy` (verified)

- **[doc]** "The `middleware` file convention is deprecated and has been renamed to `proxy`." The version
  history says `v16.0.0`: "Middleware is deprecated and renamed to Proxy. Proxy defaults to the Node.js
  runtime." The file is `proxy.ts` at the project root (or in `src`). It exports `proxy` or a default
  function. "The `runtime` config option is not available in Proxy files." The codemod is
  `npx @next/codemod@canary middleware-to-proxy .` —
  https://nextjs.org/docs/app/api-reference/file-conventions/proxy (lastUpdated 2026-12-01)
- **[doc]** Proxy coverage is not authorization: "A matcher change or a refactor that moves a Server
  Function to a different route can silently remove Proxy coverage. Always verify authentication and
  authorization inside each Server Function rather than relying on Proxy alone." (same page)
- **[doc]** Pass context with `NextResponse.next({ request: { headers } })`, **not**
  `NextResponse.next({ headers })`, which sends the headers to the client (same page).

### 1.2 Vercel's multi-tenant model

- **[doc]** Vercel offers three approaches: multi-tenant (one deployment for every tenant),
  multi-project and team-per-tenant. Multi-tenant is "Best for: content and branding differ, but
  functionality is the same" — https://vercel.com/docs/platforms (2026-09-03). **This matches our case.**
  Every manufacturer runs the same configurator code and differs only in data and branding.
- **[doc]** The resolution pattern in the concepts page:
  1. `proxy.ts` reads `host`.
  2. It resolves the tenant (by subdomain, or by looking up a custom domain).
  3. It **deletes any inbound `x-tenant-id`** and sets its own.
  4. It rewrites to `/not-found` for an unknown host. It uses a rewrite rather than a redirect, which
     would loop.

  "Delete or overwrite inbound `x-tenant-*` headers on every path through the proxy so clients can't
  supply tenant context themselves." For local testing, `*.localhost` resolves in Chrome and Firefox —
  https://vercel.com/docs/platforms/multi-tenant-platforms/concepts (2026-08-20)
- **[doc]** The Platforms Starter Kit's `proxy.ts` **rewrites** `/` to `/s/<subdomain>` rather than
  setting a header — https://raw.githubusercontent.com/vercel/platforms/main/proxy.ts
- **[inference] Recommendation: rewrite to a path segment and also set a header.** Rewrite every tenant
  request to `/<orgKey>/<locale>/...`, using an internal dynamic segment `app/[org]/[locale]/...`, so that
  the org is part of the route and therefore part of the static/ISR cache key. Reading `headers()` in a
  page makes it render dynamically. The configurator's public pages (catalogue, presets) are cacheable per
  org, so the segment approach matters.
  - Still set a stripped-then-set `x-org-id` request header for Route Handlers.
  - Never trust a client-sent `[org]` segment. The proxy must rewrite **every** tenant request, so a
    direct request to `/<otherOrg>/...` on host A has to be rejected. Rule: if the path already begins
    with an org segment, return 404.
- **[inference] next-intl.** Today next-intl's middleware probably lives in the proxy file. Only one
  `proxy` function may exist ("multiple proxy from the same file are not supported" [doc]). So compose it:
  1. Resolve the tenant.
  2. Run next-intl's handler to pick the locale.
  3. Take its response and rewrite the URL to prefix the org segment.

  Re-verify the next-intl composition API with Context7 at implementation time.
- **[doc]** Global Config (`@vercel/global-config`) is offered for "sub-10ms" tenant lookups at the edge
  (concepts page). **[inference]** One indexed `organization_domains` lookup per request plus an
  in-process LRU cache with a short TTL is enough at our scale. Global Config is an optimisation to add
  later.

### 1.3 Wildcard subdomains (`slug.<platform-domain>`)

- **[doc]** Add `*.platform.tld` to the project. Vercel needs to answer the DNS-01 challenge. Either:
  - use Vercel nameservers (`ns1/ns2.vercel-dns.com`), or
  - **delegate `_acme-challenge` with `NS` records** and add a `CNAME * → cname.vercel-dns-0.com.` at
    your own DNS provider.

  One wildcard certificate covers only one label level —
  https://vercel.com/docs/domains/working-with-domains/add-a-domain (2026-09-16) and
  https://vercel.com/docs/platforms/multi-tenant-platforms/configuring-domains
- **[doc] Public Suffix List.** Without a PSL entry, `tenant1.acme.com` can set a cookie with
  `Domain=acme.com` that `tenant2` and your dashboard then receive. Until the PSL entry is live:
  - "Put your dashboard and authentication service under a different apex domain when possible", for
    example `app.acme.net` for tenants under `*.acme.com`;
  - use `__Host-` cookies with no `Domain` attribute;
  - validate `Origin` or use a CSRF token.

  Source: the configuring-domains page above. **Do it:** submit the tenant apex to the PSL private
  section, and put staff, platform admin and marketing on a **different apex**.

### 1.4 Customer custom domains (Domains API)

**[doc]** The flow on Vercel's configuring-domains page:

1. **Add the domain** with `projectsAddProjectDomain` (REST: `POST /v10/projects/{idOrName}/domains`).
2. **Read the DNS records to show the tenant** with `GET /v6/domains/{domain}/config`
   (`domainsGetDomainConfig`). Take the `rank: 1` entry:
   - an **apex** gets `A` records from `recommendedIPv4[].value`;
   - a **subdomain** gets a `CNAME` from `recommendedCNAME[].value`. Values are project-specific, so
     "read the values from the API".
3. **Poll the config** until `misconfigured: false`.
4. **Verify ownership** with `projectsVerifyProjectDomain`. A `TXT` record at `_vercel.<apex>` is required
   **only "if the domain is already in use on Vercel"**.
5. **Certificates** are automatic. Custom domains get "Individual certificate per domain, validated with
   an HTTP challenge once the domain points to Vercel" (concepts page).
6. **www and apex:** add both and set `redirect` on one.
7. **Offboarding:** `projectsRemoveProjectDomain` plus `domainsDeleteDomain`.

**Recommendation:** steer customers to a **subdomain** such as `configurator.theirshop.com` with a CNAME.
That is exactly the user's example, and it avoids apex `A` records that customers mis-set. Support apex
domains, but treat them as second-class.

**[inference] Your own TXT challenge.** Vercel does not require TXT for a domain that is new to Vercel.
Without your own check, tenant A could register `shop-b.com` in your app first and block tenant B.

- Issue a random token and require `TXT _lemnaria-verify.<host>` **before** you map the host to an org
  and call the Vercel API.
- On offboarding, remove the domain from Vercel **and** tell the customer to delete the CNAME. A dangling
  CNAME to Vercel could let another Vercel user claim the hostname, which is a subdomain takeover.

### 1.5 Limits and pricing

- **[doc]** Custom domains per project: **Hobby 50; Pro "Unlimited\*"; Enterprise "Unlimited\*"**. The
  soft limits are **100,000 per project on Pro and 1,000,000 on Enterprise**, and can be raised.
  - Multi-tenant preview URLs (`tenant---project-git-branch...`) and custom SSL certificates are
    **Enterprise only**.
  - API rate limits: "Domain addition: 100 requests per hour per team; verification 50/h; removal
    100/h".
  - DNS propagation takes 24–48 h. Each DNS label is limited to 63 characters.

  Source: https://vercel.com/docs/platforms/multi-tenant-platforms/limits (2026-09-08)
- **Not found:** a per-custom-domain fee on Pro. I found none in the docs, so **verify on
  https://vercel.com/pricing before committing**. A paid commercial product needs **Pro**: Hobby is for
  non-commercial use (that is my knowledge of Vercel's terms and was not fetched today; verify).
- **[inference]** The 100 adds/hour limit only matters during signup bursts. Queue domain additions
  through a job rather than calling the API inline.

### 1.6 Alternative: Cloudflare for SaaS (custom hostnames)

- **[doc]** 100 hostnames are included on Free, Pro and Business, then **$0.10 per hostname**, up to
  50,000. Enterprise is custom. **Apex proxying is an Enterprise paid add-on. Wildcard custom hostnames
  are Enterprise only** — https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/plans/
- **[doc]** The model:
  - a proxied **fallback origin**;
  - a create-custom-hostname API call (fetch `validation_records` later with a `GET`);
  - the customer sets a CNAME to your target;
  - hostname and certificate validation (TXT, delegated DCV or HTTP).

  "By default, using an A record to point to the target is not a supported setup" —
  https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/start/getting-started/
- **[inference] Trade-off.** Cloudflare adds a second edge in front of Vercel: two caches, two TLS
  terminations, harder debugging, and the client IP and host passed through headers. It also gives worse
  apex support unless you are on Enterprise. It wins only if you need Cloudflare's WAF or bot controls per
  hostname, or are hosting off Vercel.

**Recommendation: Vercel native.** Use a wildcard on a dedicated tenant apex plus the Vercel Domains API
for custom domains, on Pro. Revisit Cloudflare for SaaS only if you leave Vercel.

---

## 2. Auth and cookies across tenant hosts

**Recommended model:**

1. **Accounts are scoped to an organization.** A customer of shop A and a customer of shop B are
   different rows, even with the same email.
   - Unique key: `UNIQUE (organization_id, lower(email))`.
   - **[inference] Why:** white-label customers do not know the platform exists, and one shop must not
     learn that an email has an account at another shop through a "this email is taken" message. Each shop
     owns its customer relationship, and offboarding deletes cleanly.
   - Staff are users of that org with the `staff` or `admin` capability set. The current role model
     carries over unchanged and becomes per-org.
2. **Platform super-admins are a separate principal.** They live in a `platform_admins` table and sign in
   on a **separate host on a separate apex**, for example `admin.<platform>.net`, protected by 2FA.
   - They never use a tenant login form.
   - Support work runs as **impersonation**: set `app.org_id` to the target org and stay under RLS, with
     every action audited.
   - Only cross-tenant operations (billing reconciliation, org creation, offboarding purge) use a
     BYPASSRLS role (see §3).
3. **Cookies stay host-only.** The existing `__Host-lemnaria_session` already has the right shape [repo].
   - **[doc]** `__Host-` makes browsers reject a cookie with a `Domain` attribute, so a sibling tenant
     cannot plant one (Vercel configuring-domains page).
   - A session therefore lives on exactly the host where you logged in. Staff of a tenant on a custom
     domain log in **on that custom domain**. The login form is served per host, branded per org.
4. **Bind each session to its org.** Store `organization_id` on the session row. On every request:
   - resolve the org from the host;
   - load the session by its hashed token;
   - **require `session.organization_id = resolved org`**, otherwise treat the request as logged out.

   This blocks a cookie value replayed across hosts. Do the check in the DAL and in Server Functions, not
   only in the proxy [doc: proxy page warning above].
5. **Pick one canonical host per org.** If an org has both `slug.platform.tld` and a verified custom
   domain, 308-redirect the slug host to the custom domain [inference]. This avoids two separate sessions,
   and also duplicate content (Vercel recommends a redirect or canonical: configuring-domains page [doc]).
6. **CSRF.**
   - **[doc]** "Server Actions in Next.js also compare the Origin header to the Host header (or
     X-Forwarded-Host). If these don't match, the request will be aborted." —
     https://nextjs.org/docs/app/guides/data-security (2026-11-11). This works per tenant host without
     configuration. **Do not** add tenant hosts to `serverActions.allowedOrigins`.
   - Route Handlers (`route.ts`) get no such check, so add an `Origin` equals `Host` check for every
     non-GET handler. Keep `SameSite=Lax`.
7. **Email-based flows** (verification, password reset, magic links) must build URLs from the **org's
   canonical host** stored in the database, never from the request `Host` header [inference]. Otherwise a
   spoofed host can poison links.
8. **Rate limiting and lockout** are keyed per `(organization_id, email)` plus per IP [inference].

---

## 3. Postgres RLS with Neon

### 3.1 Canonical pattern

**Setting the org context:**

- Each request runs in one transaction whose first statement is
  `SELECT set_config('app.org_id', $1, true)`. Here `true` means `is_local`, which has the same scope as
  `SET LOCAL`.
- **[doc]** Neon's pooler runs PgBouncer in **transaction mode**. "SET / RESET (session variables)" is not
  supported. "Use `SET LOCAL` inside a transaction so the setting reverts when the transaction ends." —
  https://neon.com/docs/connect/connection-pooling
- **[doc]** For `Pool` over WebSockets, Neon's own RLS guide does "open a transaction and manually inject
  … using `set_config`" with `true` as the third argument —
  https://neon.com/docs/guides/rls-query-execution

**Policies:**

- Every tenant table gets `ENABLE` **and `FORCE ROW LEVEL SECURITY`**.
- **[doc]** "Table owners normally bypass row security … unless … FORCE ROW LEVEL SECURITY." "Superusers
  and roles with the BYPASSRLS attribute always bypass." "If no policy exists for the table, a
  default-deny policy is used." — https://www.postgresql.org/docs/current/ddl-rowsecurity.html
  (Postgres 19 docs).

**Roles:**

- **owner/migrator**: owns the objects and runs migrations through the existing `Client` session.
- **`app_runtime`**: not the owner, no BYPASSRLS. It is the only role the web app's connection string
  uses.
- **`platform_ops`**: BYPASSRLS. Used only by super-admin and offboarding jobs, through a **separate
  environment variable and connection string** that the public app never loads.
- **[inference]** Check `SELECT rolname, rolbypassrls, rolsuper FROM pg_roles`. Neon's default project
  role may carry elevated attributes, so never run the app as it.

**Policy expression:** read the setting through a STABLE SQL function and wrap it in `(SELECT …)`.

- **[doc]** The wrap makes the planner evaluate the setting once as an InitPlan rather than per row —
  https://supabase.com/docs/guides/database/postgres/row-level-security-performance ;
  https://planetscale.com/blog/rls-sounds-great-until-it-isnt (2026-04-30).
- Use `NULLIF(current_setting('app.org_id', true), '')`. **[doc]** After a transaction-local setting
  ends, it reverts to `''`, not `NULL`. A cast of `''` throws `22P02` on a pooled connection that has no
  context — https://dev.to/wenceslaudev/postgres-rls-multi-tenancy-two-traps-that-silently-disable-your-policies-5gn8
- With no context, the expression is `NULL`, so **zero rows are returned and no error is raised**.
- **[doc]** Always give a `WITH CHECK` (or rely on the implicit copy of `USING`, which an `ALL` policy
  gets). With `USING` only on split policies, users can insert rows they cannot read back —
  https://www.bytebase.com/blog/postgres-row-level-security-footguns.md (2025-09-05).
- Use **one permissive policy per table**. Permissive policies combine with OR, so a second one widens
  access (bytebase, same link).

### 3.2 The Neon HTTP driver: does per-request context work?

- **[doc]** `sql.transaction([...])` performs "only a single `fetch` … for the transaction as a whole". It
  is **non-interactive**: an array of queries, or a non-async function returning an array, with
  `isolationMode`, `readOnly` and `deferrable` options —
  https://github.com/neondatabase/serverless/blob/main/CONFIG.md
- **[doc]** Neon's driver page says to use WebSockets `Pool`/`Client` "only if you need interactive
  transactions, sessions" — https://neon.com/docs/serverless/serverless-driver
- **[inference — test it before building on it]** A `set_config('app.org_id', …, true)` placed as the
  **first element** of a `sql.transaction([...])` array applies to the later statements of that same
  array. They run in one Postgres transaction. No Neon doc states this outright. A bare `sql\`...\`` call
  outside `transaction()` gets **no** context and must therefore see zero tenant rows.

Run this test against a Neon branch as `app_runtime`:

```ts
const [, inside] = await sql.transaction([
  sql`select set_config('app.org_id', '42', true)`,
  sql`select current_setting('app.org_id', true) as v`,
]);
const outside = await sql`select current_setting('app.org_id', true) as v`;
// expect inside[0].v === '42'; expect outside[0].v to be '' or null
// and: select count(*) from <tenant table> outside a transaction === 0
```

**Consequence for this codebase [repo plus inference].** The runtime is HTTP-only and already batches
writes. The org-scoped DAL entry point should become a single helper, for example
`withOrg(orgId, (q) => [stmt1, stmt2])`. It:

- prepends the `set_config` statement;
- strips that statement's result;
- forbids any bare `sql` tagged call in tenant stores. Enforce this with a lint rule or by type: tenant
  stores receive only the scoped executor, never `NeonQueryFunction`.

Non-interactive also means **no read-then-branch inside one RLS transaction**. Express such logic in SQL
(CTEs, `INSERT … ON CONFLICT`, conditional `WHERE`), or move that path to `Pool` over WebSockets inside
`withOrg`.

### 3.3 Schema rules that RLS does not give you

- **Index every table with `organization_id` first**: `(organization_id, <existing lookup cols>)`.
  Policy columns are "in practice, part of every query" (bytebase [doc]).
- **Use composite foreign keys.**
  - **[doc]** "Referential integrity checks … always bypass row security" (Postgres docs). A plain FK on
    `preset_id` would therefore accept a preset that belongs to another org.
  - Make every child FK `FOREIGN KEY (organization_id, parent_id) REFERENCES parent (organization_id, id)`.
  - The parent then needs `UNIQUE (organization_id, id)` in addition to its PK.
- **Scope unique constraints to the org.** Examples: `(organization_id, lower(email))`,
  `(organization_id, sku)`, `(organization_id, slug)`.
  - **[doc]** A global unique "tells the inserting user that the value already exists somewhere"
    (bytebase).
  - Global uniques remain only for platform tables (`organizations.slug`, `organization_domains.host`).
- **Run views as the caller.** Use `security_invoker = true` on every view (PG15+), and avoid
  `SECURITY DEFINER` functions in tenant paths (bytebase and PlanetScale [doc]).
- **Materialized views and exports escape policies** [doc, bytebase]. Scope them explicitly.
- **Bootstrap tables** are read before any org is known: `organizations` (public subset) and
  `organization_domains`. They stay **without RLS**, but `app_runtime` gets `SELECT` only on non-secret
  columns (a column grant or a view). Writes go through `platform_ops`.

### 3.4 Performance

**[doc]** The costs are:

- per-row evaluation of an unwrapped function;
- subqueries and joins inside a policy;
- a non-LEAKPROOF function in a policy, which can block index pushdown.

Sources: PlanetScale and bytebase links above.

**[inference]** The mitigation is:

- keep the policy to a plain `organization_id = (SELECT app.current_org_id())`;
- make every index lead with `organization_id`;
- confirm with `EXPLAIN ANALYZE` that an `InitPlan` and an index scan appear.

Do **not** mark the function LEAKPROOF. The bytebase source flags that as a security trade-off. The
InitPlan already supplies a constant, so the index can be used.

### 3.5 Testing RLS

Run against a Neon branch, connected **as `app_runtime`**. Testing as the owner or a superuser shows
false greens, because those roles bypass RLS [doc].

1. **Catalogue test:** every table with an `organization_id` column has
   `pg_class.relrowsecurity AND relforcerowsecurity` and exactly one policy. Every FK into a tenant table
   includes `organization_id`. Every unique index on a tenant table leads with `organization_id`.
2. **Isolation tests:** with seed orgs A and B:
   - context A sees only A;
   - context B cannot select, update or delete A's rows (0 rows affected);
   - an insert with `organization_id = A` under context B fails the `WITH CHECK`;
   - with no context, every tenant table returns 0 rows;
   - a cross-org FK insert fails.
3. **HTTP-driver context test** from §3.2.
4. **DAL test:** a request on host A carrying B's session cookie is anonymous.

### 3.6 Shared schema, schema-per-tenant, or database-per-tenant

- **[doc]** Neon recommends **one Neon project per tenant** for full isolation and per-tenant PITR, and
  says shared schema with RLS is "a common and reasonable starting point". It discourages
  schema-per-tenant. Project caps are cited as 100 on Launch and 1,000 on Scale —
  https://neon.com/docs/guides/multitenancy
- **Recommendation: shared schema plus RLS** [inference, reasons]:
  - The product shares a large **global catalogue** (modules, geometry rules and presets owned by the
    platform) that every org overlays.
  - Project-per-tenant would duplicate the catalogue and fan migrations out across N projects. This repo
    has a strict migration and ADR workflow.
  - It would also cap the number of tenants by plan and complicate org 1's cross-org admin views.
  - Expected tenant data is small: price books, leads, configurations.
  - Keep the door open: `organization_id` on every row makes a later move of one large tenant to its own
    project a `pg_dump --where`-style extraction.

---

## 4. Migrating the existing single-tenant schema

The target Postgres version matters. **[doc]** Neon supports PG 14–19, and **18 is the default for new
projects** — https://neon.com/docs/postgresql/postgres-version-policy. **Check the project's actual
`server_version`.**

Per table, in **separate migrations** so locks stay short. All quotes are from
https://www.postgresql.org/docs/current/sql-altertable.html.

1. `INSERT INTO organizations (id, slug, …) VALUES (1, …)` with org 1 as the platform's own shop.
2. `ALTER TABLE t ADD COLUMN organization_id bigint DEFAULT 1;`
   - **[doc]** A non-volatile default "is evaluated at the time of the statement and the result stored in
     the table's metadata … In neither case is a rewrite of the table required."
   - Existing rows therefore read as 1 instantly, with no backfill.
3. `ALTER TABLE t ADD CONSTRAINT t_org_nn CHECK (organization_id IS NOT NULL) NOT VALID;` then
   `ALTER TABLE t VALIDATE CONSTRAINT t_org_nn;`.
   - **[doc]** VALIDATE takes only `SHARE UPDATE EXCLUSIVE`.
4. `ALTER TABLE t ALTER COLUMN organization_id SET NOT NULL;`
   - **[doc]** "if a valid CHECK constraint exists … which proves no NULL can exist, then the table scan is
     skipped."
   - Then drop the CHECK.
   - On PG18+ the docs also allow not-null constraints `NOT VALID`. The CHECK route works on every
     version, so lead with it.
5. FK to organizations: `ADD CONSTRAINT … FOREIGN KEY (organization_id) REFERENCES organizations(id) NOT
   VALID;` then `VALIDATE`.
6. Indexes:
   - `CREATE UNIQUE INDEX CONCURRENTLY t_org_id_uq ON t (organization_id, id);`
   - `ALTER TABLE t ADD CONSTRAINT … UNIQUE USING INDEX t_org_id_uq;`
   - **[doc]** "create the index using CREATE UNIQUE INDEX CONCURRENTLY, and then convert it to a
     constraint."
   - Note: `CONCURRENTLY` cannot run inside a transaction block. The migration runner must run it as its
     own statement [inference from Postgres semantics].
7. Replace global uniques with org-scoped ones, and child FKs with composite FKs, in the same
   `NOT VALID` → `VALIDATE` order.
8. Enable RLS: `ALTER TABLE t ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;` plus `CREATE POLICY`.
   Ship this **only after** the DAL sends `set_config` on every path. Deploy order: DAL first (setting the
   value is harmless without policies), then the policies.
9. **Drop the default:** `ALTER TABLE t ALTER COLUMN organization_id DROP DEFAULT;`. From here a missing
   org is an error rather than a silent write to org 1.
   - **[inference]** Better still, give it `DEFAULT app.current_org_id()`, so inserts pick up the
     transaction's org.
   - `WITH CHECK` still rejects any mismatch, and `NOT NULL` rejects the no-context case.
10. Repeat the catalogue test from §3.5 in CI.

Platform-global data stays in tables **without** `organization_id`: the catalogue, module geometry and the
default translation set. Org overlays (`org_price_book`, `org_catalogue_availability`,
`org_translation_overrides`) carry `organization_id`.

---

## 5. Branding, metadata, email, embedding

**Branding table.** `org_branding(organization_id PK/FK, display_name, logo_asset, favicon_asset,
primary_color, accent_color, font_key, …)`. Store assets in object storage under `org/<id>/…`.

**Theming [inference].**

- Inject CSS custom properties (`--brand-primary` and so on) from the org layout's server component, in a
  `<style>` built from **validated hex values only**.
- Validate contrast on save (WCAG AA).
- Fonts come from a **fixed allow-list** loaded with `next/font` at build time. `next/font` options must
  be static, so per-tenant arbitrary webfonts mean self-hosted `@font-face` from your storage. Offer the
  allow-list only.

**Metadata and SEO.** `generateMetadata` in `app/[org]/[locale]/layout.tsx` reads the org:

- title template "{page} · {Shop}";
- `icons` pointing to the tenant favicon;
- `metadataBase` = the org's canonical origin;
- `alternates.canonical` set to the canonical host, which Vercel recommends for subdomain and custom
  domain duplicates [doc: configuring-domains];
- `openGraph` with the logo or hero image.

`robots.ts` and `sitemap.ts` vary by host, which is easy with the org segment. Suspended or trial orgs get
`noindex` [inference].

**Tenant email.**

- **Default:** send from the platform's verified domain, for example
  `"Shop Name" <noreply@mail.<platform>>`, with `Reply-To` set to the shop's address. This needs zero
  setup from tenants.
- **Optional upgrade:** per-tenant sending domain through the Resend Domains API.
  - **[doc]** `POST https://api.resend.com/domains` with `name`, `region` and so on.
  - The response gives records to publish: DKIM `TXT resend._domainkey`, SPF `MX send →
    feedback-smtp.<region>.amazonses.com` and `TXT send "v=spf1 include:amazonses.com ~all"` —
    https://resend.com/docs/api-reference/domains/create-domain
  - **[doc] Domain quotas:** Free 3, Pro 10, **Scale 1,000**, plus 100 more for $20/mo on Pro and Scale —
    https://resend.com/pricing
  - A per-tenant domain therefore needs the Scale plan. Make it a paid add-on.
- SMTP-relay tenants would need their own credentials stored encrypted. Avoid this unless asked.

**Embedding with an iframe.**

- **[doc]** The `frame-ancestors` CSP directive must be sent as an **HTTP header** ("not supported in the
  `<meta>` element"). Its values are `'none'` or a host-source list —
  https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors
- **Recommendation:**
  - an `/embed` route per org;
  - the proxy sets `Content-Security-Policy: frame-ancestors 'self' <org.allowed_embed_origins…>` from the
    database. Validate each origin as `https://host` with no wildcards except as an explicit option;
  - every other route keeps `frame-ancestors 'none'`.
- **Design rule: embedded mode is anonymous.** A cross-site iframe will not receive the host-only
  `SameSite=Lax` session cookie. The only way around it is a partitioned cookie: `Partitioned; Secure;
  SameSite=None`.
  - **[doc]** CHIPS cookies are keyed by the top-level site and are "Baseline 2025" —
    https://developer.mozilla.org/en-US/docs/Web/Privacy/Guides/Privacy_sandbox/Partitioned_cookies
  - **Recommendation:** the embed supports configure → save via the existing write-token or share link →
    submit lead, with no login. "Open full configurator" opens the tenant host in a new tab.
  - If you ever need an embed session, use a partitioned `__Host-` cookie with its own name.
- **Link in bio** (Instagram, website buttons) is a plain top-level navigation to the tenant host, so
  first-party cookies work [inference]. Provide:
  - a short canonical link and QR code in the tenant dashboard;
  - UTM pass-through into lead records.

---

## 6. Tenant lifecycle

**[doc] Stripe subscription statuses to map:** `trialing`, `active`, `incomplete`, `incomplete_expired`,
`past_due`, `unpaid`, `canceled`, `paused`. Stripe says to "Revoke access … when the subscription is
`unpaid`". Listen for `invoice.paid`, `invoice.payment_failed`, `invoice.payment_action_required` and
subscription status changes, and verify webhook signatures —
https://docs.stripe.com/billing/subscriptions/overview. Stripe is assumed as the biller; the brief names
none.

**Recommended org states [inference]:**

`pending_verification → trialing → active ⇄ past_due (grace, e.g. 7–14 days) → suspended → canceled →
scheduled_for_deletion (e.g. 30 days) → purged`

**Signup and onboarding:**

1. Sign up with email, verify it, and create the org owner user inside the new org.
2. Choose a slug (reserved-word list; DNS-label rules, max 63 characters [doc: Vercel limits]).
3. Branding wizard: logo, colours, font.
4. Price book: import or copy the platform defaults.
5. Catalogue availability toggles.
6. Invite staff.
7. Optional: custom domain (your TXT, then Vercel add and config, then poll) and email domain.
8. Start the trial.
9. Show the share link and QR code.

Org creation runs as one `platform_ops` transaction. It inserts the organization, domain row, owner user
and default overlays.

**Suspension:**

- The public configurator returns a neutral "temporarily unavailable" page (HTTP 503 with `noindex`).
- Lead submission is disabled.
- Staff can still log in to **billing, export and read-only** views.
- Implement it as an `organizations.status` check in the tenant resolver. Cache it with a short TTL so a
  reactivation takes effect quickly.

**Data export:** the owner triggers a job that runs under the org's RLS context, using the same
`withOrg`. It writes a ZIP of JSON/CSV per table plus assets, delivered by an expiring signed link. Offer
it during suspension and before deletion (GDPR Art. 20 portability).

**Deletion:**

1. `platform_ops` runs `DELETE FROM organizations WHERE id = $1`. Child rows cascade through the
   composite FKs (`ON DELETE CASCADE`).
2. Delete the storage prefix `org/<id>/`.
3. Remove the domain from the Vercel project and account [doc: configuring-domains removal calls].
4. Remove the Resend domain and the Stripe customer metadata.
5. Write a tombstone audit row.
6. **Residual copies [inference]:** Neon's point-in-time-restore history and any branches keep the
   deleted rows until the retention window passes. State that window in the DPA and deletion
   confirmation, and do not create long-lived branches from production.

---

## 7. Pitfalls reported by people who built this

1. **The app connects as the owner or a superuser, so RLS does nothing.** Tests look green and production
   leaks. Fix: a separate non-owner role plus `FORCE` (dev.to "two traps"; PlanetScale; bytebase [doc]).
2. **The empty-string `current_setting` after `SET LOCAL` ends** gives `22P02` errors on pooled
   connections. Fix: `NULLIF` (dev.to "two traps" [doc]).
3. **Tenant context leaking on pooled connections when a session-level `SET` is used.** Neon's docs warn
   that a `SET` "can leak into other clients' sessions" [doc: Neon pooling]. Use only `is_local=true` or
   `SET LOCAL`.
4. **RLS is silent:** it returns empty results, not errors, so bugs look like "no data" (bytebase [doc]).
   Assert on counts in tests.
5. **FKs and uniques bypass RLS.** These cause cross-tenant references and existence leaks (Postgres docs;
   bytebase [doc]).
6. **Paths outside the request path** — background jobs, cron, admin tools, audit-log endpoints — query
   without tenant scope. One write-up describes a customer enumerating org IDs to read other orgs' audit
   logs —
   https://dev.to/robertatkinson3570/multi-tenant-audit-logging-the-architecture-mistakes-we-made-3m8f
   (summarised from search results, not read in full).
7. **Trusting a tenant id from the client:** a header, a path segment or a body field. Strip and re-derive
   it in the proxy, and re-check in the DAL [doc: Vercel concepts; Next data-security].
8. **Policy drift:** policies live in `pg_policies`, not in code (PlanetScale [doc]). Keep them in
   migrations and assert them with the catalogue test.
9. **Cookie scope across sibling subdomains without a PSL entry** [doc: Vercel configuring-domains].
10. **Duplicate content** across slug and custom hosts [doc: same page].
11. **Domain squatting and dangling CNAMEs** [inference, §1.4].
12. **A counterpoint worth knowing:** PlanetScale argues for app-layer authorization over RLS. The
    takeaway is to use **both**: org-scoped DAL methods as the first line and RLS as the backstop. Neither
    replaces per-resource authorization checks.

---

## Recommended architecture

| Concern       | Choice                                                                                                                                                                                                                       |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hosting       | One Vercel project on **Pro**, multi-tenant (one deployment)                                                                                                                                                                 |
| Tenant hosts  | `*.<tenant-apex>` wildcard (Vercel NS or delegated `_acme-challenge`), with the apex submitted to the PSL. Staff, admin and marketing on a **different apex**                                                                  |
| Custom domain | Vercel Domains API, CNAME subdomain preferred, apex supported. **Own TXT challenge first.** Queue adds (100/h)                                                                                                                |
| Routing       | `proxy.ts`: host → org (cached lookup of `organization_domains`) → next-intl → rewrite to `/[org]/[locale]/…`. Strip inbound `x-org-*` headers                                                                                 |
| Data          | Shared schema, `organization_id bigint` on every tenant row, RLS `ENABLE` + `FORCE`, composite FKs, org-scoped uniques                                                                                                        |
| DB access     | Runtime role `app_runtime` (no BYPASSRLS) through the HTTP driver; every tenant query inside `withOrg()` = `sql.transaction([set_config(...,true), ...])`. `platform_ops` (BYPASSRLS) only in admin and lifecycle jobs |
| Auth          | Per-org users, `__Host-` host-only session bound to `organization_id`; separate `platform_admins` on the admin host; impersonation under RLS                                                                                 |
| Email         | Platform domain with tenant display name and Reply-To; per-tenant Resend domain as a paid add-on (Resend Scale)                                                                                                             |
| Embed         | `/embed` route, per-org `frame-ancestors` allow-list header, anonymous (no session in the iframe)                                                                                                                            |

### SQL sketch

```sql
-- Roles (created once, outside app migrations; never print passwords)
-- CREATE ROLE app_runtime LOGIN NOBYPASSRLS;      -- the web app's connection string
-- CREATE ROLE platform_ops LOGIN BYPASSRLS;       -- admin/lifecycle jobs only

CREATE SCHEMA app;

CREATE FUNCTION app.current_org_id() RETURNS bigint
LANGUAGE sql STABLE AS
$$ SELECT NULLIF(current_setting('app.org_id', true), '')::bigint $$;

-- Platform tables (no RLS; app_runtime gets narrow SELECT only)
CREATE TABLE organizations (
  id           bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,   -- org 1 = platform's own shop
  slug         text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$'),
  status       text NOT NULL DEFAULT 'trialing'
               CHECK (status IN ('pending_verification','trialing','active','past_due',
                                 'suspended','canceled','scheduled_for_deletion')),
  canonical_host text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE organization_domains (
  host            text PRIMARY KEY CHECK (host = lower(host)),          -- 'shop.platform.tld' or custom
  organization_id bigint NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  kind            text NOT NULL CHECK (kind IN ('platform_subdomain','custom')),
  verify_token    text,                                                 -- our own TXT challenge
  verified_at     timestamptz,
  is_canonical    boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX one_canonical_host_per_org
  ON organization_domains (organization_id) WHERE is_canonical;

GRANT SELECT (id, slug, status, canonical_host) ON organizations TO app_runtime;
GRANT SELECT (host, organization_id, kind, verified_at, is_canonical) ON organization_domains TO app_runtime;

-- Tenant tables
CREATE TABLE users (
  organization_id bigint NOT NULL DEFAULT app.current_org_id()
                  REFERENCES organizations(id) ON DELETE CASCADE,
  id              uuid NOT NULL DEFAULT gen_random_uuid(),
  email           text NOT NULL,
  password_hash   text NOT NULL,                   -- argon2id
  capability_set  text NOT NULL CHECK (capability_set IN ('customer','staff','admin')),
  PRIMARY KEY (id),
  UNIQUE (organization_id, id),                    -- target for composite FKs
  UNIQUE (organization_id, lower(email))           -- per-org identity; no cross-shop existence leak
);

CREATE TABLE sessions (
  organization_id bigint NOT NULL DEFAULT app.current_org_id(),
  token_hash      bytea PRIMARY KEY,
  user_id         uuid NOT NULL,
  expires_at      timestamptz NOT NULL,
  FOREIGN KEY (organization_id, user_id)
    REFERENCES users (organization_id, id) ON DELETE CASCADE
);

CREATE TABLE leads (
  organization_id bigint NOT NULL DEFAULT app.current_org_id(),
  id              uuid NOT NULL DEFAULT gen_random_uuid(),
  configuration_id uuid,
  contact         jsonb NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, configuration_id)
    REFERENCES configurations (organization_id, id) ON DELETE SET NULL (configuration_id)  -- PG15+ column list
);
CREATE INDEX leads_org_created ON leads (organization_id, created_at DESC);

-- Same shape for: configurations, org_price_book, org_catalogue_availability,
-- org_presets, org_translation_overrides, org_branding, staff_audit, share_links …

-- RLS, repeated per tenant table (generate it in the migration; assert it in CI)
ALTER TABLE leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE leads FORCE  ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON leads
  AS PERMISSIVE FOR ALL TO app_runtime
  USING      (organization_id = (SELECT app.current_org_id()))
  WITH CHECK (organization_id = (SELECT app.current_org_id()));
GRANT SELECT, INSERT, UPDATE, DELETE ON leads TO app_runtime;

-- CI catalogue check: tenant tables missing ENABLE/FORCE RLS (must return zero rows)
SELECT c.relname
FROM pg_class c
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'organization_id' AND NOT a.attisdropped
WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace
  AND c.relname NOT IN ('organizations','organization_domains')
  AND NOT (c.relrowsecurity AND c.relforcerowsecurity);
```

```ts
// persistence: the only way a tenant store reaches the database (sketch)
export function withOrg(sql: NeonQueryFunction<false, false>, orgId: OrganizationId) {
  return async <T extends unknown[]>(build: (q: typeof sql) => NeonQueryPromise[]): Promise<T> => {
    const [, ...results] = await sql.transaction((q) => [
      q`select set_config('app.org_id', ${String(orgId)}, true)`,
      ...build(q),
    ]);
    return results as T;
  };
}
```

---

### Sources (fetched 2026-12-11)

- Next.js proxy: https://nextjs.org/docs/app/api-reference/file-conventions/proxy · data security / CSRF:
  https://nextjs.org/docs/app/guides/data-security
- Vercel: https://vercel.com/docs/platforms ·
  https://vercel.com/docs/platforms/multi-tenant-platforms/concepts ·
  https://vercel.com/docs/platforms/multi-tenant-platforms/limits ·
  https://vercel.com/docs/platforms/multi-tenant-platforms/configuring-domains ·
  https://vercel.com/docs/domains/working-with-domains/add-a-domain · starter kit proxy:
  https://raw.githubusercontent.com/vercel/platforms/main/proxy.ts
- Cloudflare for SaaS: https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/plans/ ·
  https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/start/getting-started/
- Neon: https://neon.com/docs/serverless/serverless-driver ·
  https://github.com/neondatabase/serverless/blob/main/CONFIG.md ·
  https://neon.com/docs/connect/connection-pooling · https://neon.com/docs/guides/rls-query-execution ·
  https://neon.com/docs/guides/row-level-security · https://neon.com/docs/guides/multitenancy ·
  https://neon.com/docs/postgresql/postgres-version-policy
- PostgreSQL: https://www.postgresql.org/docs/current/ddl-rowsecurity.html ·
  https://www.postgresql.org/docs/current/sql-altertable.html
- RLS practice: https://supabase.com/docs/guides/database/postgres/row-level-security-performance ·
  https://planetscale.com/blog/rls-sounds-great-until-it-isnt ·
  https://www.bytebase.com/blog/postgres-row-level-security-footguns.md ·
  https://dev.to/wenceslaudev/postgres-rls-multi-tenancy-two-traps-that-silently-disable-your-policies-5gn8
- Resend: https://resend.com/docs/api-reference/domains/create-domain · https://resend.com/pricing
- MDN: https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors ·
  https://developer.mozilla.org/en-US/docs/Web/Privacy/Guides/Privacy_sandbox/Partitioned_cookies
- Stripe: https://docs.stripe.com/billing/subscriptions/overview

Note: the Neon RLS docs page contained text addressed to AI assistants, asking them to install skills and
submit feedback. I did not act on it.
