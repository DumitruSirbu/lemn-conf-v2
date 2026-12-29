# M23 — Organization sign-up and onboarding (launch step L2)

> **STATUS: BUILT TO W6 AND MERGED, SIGN-UP SWITCHED OFF, NOT CLOSED — 2026-12-28** (planned 2026-12-12; pull request 40,
> `f6c8bd60`, 2026-12-27). The current state is the M23 row of
> [`../STATUS.md`](../STATUS.md); what follows is the state of 2026-12-23, kept for its commits. Entry gates in §4: M18 merged and its §5.4 applied. The pure
> subdomain rules of W5 item 1 are in code (`4cb7473e` to `2f3d585e`). **W1 is built, database checks pending (not
> closed, not done; commits `a8ff24b5` to `3c602423`, local branch only, nothing pushed, P0 `e2951853` on top)**; its
> record is [`M23-W1-host-gate-plan.md`](M23-W1-host-gate-plan.md) *As built*. **W2 (commits `b91709aa` to `d8b9b34d`) and
> W3 (from `233d4d90`) are built the same way: all slices written, through adversarial QA and review (logic, clean-code),
> database checks pending, not closed, not done** ([W2](M23-W2-settings-and-languages-plan.md),
> [W3](M23-W3-platform-ceiling-plan.md)). **W2b (mail per organization) is built the same way, database checks pending, not
> closed, not done** (all ten slices, a mini-review, the wave review and its fixes, each through QA; commits `eaf1b044` to
> `1ba7bc8d`; [plan §18](M23-W2b-mail-per-organization-plan.md)). **Early, unwired parts of W4 and W5 exist, built, QA'd
> and reviewed, with the reviews' code fixes in (`ded48663`, `f08cd72d`); neither wave is dispatched:** statements, stores
> with fakes and a contract in `packages/persistence`; the form rules, the availability check and the verification mail
> in `apps/web` (to `b03a5b34`). Mutation sweeps ran for W2, W2b, W3 and the early W4 parts. `0057`, `0058` and their live tests are written.
> **What M23 waits for, in the owner's order: [`M23-blocked-and-owner-questions.md`](M23-blocked-and-owner-questions.md).** Not run: any migration from `0056`, any live test, the probes, e2e, `pnpm
> check`, `pnpm ci:local`. Commit `3f06f390` (S0) and the shared-database refusal in
> `migration-target.ts` came off on 2026-12-26, when the branch took `main` ([owed checks](M23-owed-database-checks.md)). W4 onward not started. W2's reasons:
> [ADR 0202](../decisions/0202-an-organizations-languages-name-and-phone-come-from-its-own-settings-and-a-settings-row-that-cannot-be-read-enforces-no-language-and-hides-the-phone.md)
> (Proposed). Owner questions stay open: W2's Qa to Qc and W3's Q7 figures are recommended, built on, owner has not
> ruled. Gate numbers: [`../STATUS.md`](../STATUS.md).
> Program: [`../PLATFORM_ROADMAP.md`](../PLATFORM_ROADMAP.md) §0, row L2. Governing records:
> [ADR 0197](../decisions/0197-the-platform-is-one-shared-schema-of-organizations-isolated-by-row-level-security-org-1-is-the-consumer-platform-and-lemnaria-is-its-own-organization.md)
> (Accepted) and [ADR 0172](../decisions/0172-a-client-account-is-an-e-mail-and-an-argon2id-password-a-session-is-a-hashed-host-only-cookie-a-role-is-a-named-set-of-capabilities-and-a-claimed-design-opens-on-any-device.md);
> **this plan proposes amending ADR 0197 d5 and ADR 0172 d7**, in [ADR 0201](../decisions/0201-a-new-organization-is-created-in-one-transaction-by-a-narrow-insert-only-role-without-bypassrls-and-a-database-guard-keeps-that-role-out-of-existing-organizations.md)
> (Proposed 2026-12-23). The owner accepts it before W4 is dispatched. The W1 dispatch plan is
> [`M23-W1-host-gate-plan.md`](M23-W1-host-gate-plan.md). Every
> wave follows [`../WORKFLOW.md`](../WORKFLOW.md); QA gates review. Next milestone: [M20](M20-organization-admin.md).

**Evidence tiers.** **[owner]** the owner, 2026-12-11, relayed by the coordinator (roadmap §0, §6). **[src]** read in
this tree at `2bdb50af` for every claim corrected on 2026-12-23, else at `35c64aa5`. **[doc]** a dated record or research report.
**[inf]** the architect's reasoning, with what would falsify it.

**Numbers are provisional.** Migration numbers start at `0056`, after M18's last (`0055`, M18 §5.1). The L4/L5 plans
(M21, M22, on `claude/payments-premium-l4-l5-775efe`) may add migrations too. Re-number at M23's branch cut. ADRs this
plan owes are named "ADR owed". 0201 is the provisioning record; M20 and later plans take 0202 and up.

**Refined 2026-12-23**, after W0 items 2 to 4 ([Cloudflare and next-intl](../research/2026-12-platform/m23-w0/02-cloudflare-and-next-intl.md),
[source re-check and census](../research/2026-12-platform/m23-w0/03-source-recheck-and-census.md)). Those reports hold the evidence; this plan
does not repeat it. What changed:
- **Waves:** W1 → W2 → **W2b (new)** → W3 → W4 → W5 → W6, in series. W2b makes mail per organization before a second
  manufacturer row exists (backlog 388, fourth gate).
- **The locale `307` moved to `proxy.ts`.** A layout sees neither path nor query (§5.2).
- **The directory snapshot does not carry languages.** They sit in a tenant table that is unreadable before a context is
  set, so a second, per-organization reader holds them (§5.2).
- **The miss path and criterion W1-6 moved to W4.** They need W3's counter table (§5.4).
- **Provisioning** follows ADR 0201: insert-only seeds, a guard that aborts the batch, a recovery read, erasure and a
  database guard for existing organizations. W4-3 and W4-4 are corrected.
- **An expired sign-up no longer holds its name** (§5.3).
- **The sign-up host** gets a branch in `i18n/request.ts`, a not-found page and no static prerender (§5.1).
- **W5 item 1** is now the endpoint and the `taken` and `available` answers only.
- §5.6 gained the values the census found. §4 and §9 name the wave each gate or question blocks.

## 1. Goal

A manufacturer visits the platform's sign-up page and gets a working configurator on `slug.sirbu.xyz`. They enter the
company name, the subdomain and their e-mail, and tick which of the platform's languages their customers
see. They confirm the e-mail and choose a password there (Q15). **The organization, its first administrator, its subdomain and every per-organization
row it needs are created together in one transaction.** They then sign in on their own subdomain and land in the staff
area. Prices come from the platform's template book and they can publish their own right away (M20 makes the
dashboard comfortable for a new organization). Behind the page: the open sign-up the owner chose (OD-15) is held back
by Turnstile and a platform-wide limit, and the owner can suspend an organization.

**Lemnaria sees no change**, except what §5.6 deliberately moves from deployment settings into Lemnaria's own row,
which keeps its current values byte for byte.

## 2. Scope

**In.**
- Discharging M18's gate on `TRUSTED_HOST_SOURCE`: backlog 388 (the directory snapshot) and the every-route census.
- Backlog 384's checks on `organizations` and `organization_domains`.
- The `organization_settings` tenant table: languages, default locale, notification address, display name.
- Each organization's languages enforced in routing and in the language switcher (backlog 380).
- The platform-wide rate-limit ceiling (M18 Q7, backlog 349's ceiling part), needed by sign-up first.
- The sign-up record (`organization_signups`) and the verify-first flow.
- The provisioning path, its database role, and the seed of every per-organization row (backlog 343).
- The subdomain mapping (backlog 344's application half).
- Links built from each organization's canonical origin, Turnstile per organization, mail identity per organization
  (part of backlogs 346 and 350). The staff digest is included, and lands before any second manufacturer row.
- The census of single-shop values (§5.6).
- A minimal platform administration, as a runbook-driven command, that can suspend and reactivate an organization and
  expire a pending sign-up.

**Out, with where it goes.**
- Staff invitations (backlog 347). They move to **M20 W6**, because they are a screen in the organization's admin
  dashboard and need the same provisioning role (§5.0). The roadmap's L2 row listed them; moving them is recorded here.
  An organization therefore has exactly one staff account, its administrator, until M20.
- The settings screen, logo, shop phone and per-organization price-book comfort: M20.
- A web super-admin with MFA and impersonation (backlog 342): before gate G2. A command line suffices while only the
  owner administers the platform (§9 Q3).
- Custom domains (345, *Later*). Billing and trial state (L5 and *Later*). Per-organization currency and rounding
  (346; every organization is MDL with ADR 0175's 10-lei rounding in M23). Service area and the directory (P5).
- Gate G2's legal texts, so the DPA checkbox shows placeholder text and records a placeholder version, as the consent
  text does today (backlog 155).
- English as a locale (L4, OD-12). The language list is whatever `routing.locales` holds.

**Must not happen, anywhere in M23.**
- A Lemnaria page, price, e-mail, link or limit that differs from before (M-1).
- **Any value of Lemnaria's — notification address, links, phone, mail identity, prices, presets — reaching another
  organization** (§5.6, M-3).
- A row written for a new organization under any context but its own.
- A cross-organization read to seed anything; the price book in particular comes from a platform template, never from
  Lemnaria's book.
- `accounts.role` written by the application role (`app_designs`).
- The provisioning credential loaded by any module other than the provisioning store.
- `TRUSTED_HOST_SOURCE` set, or the fallback organization turned off, on any environment before W1 closes.
- **A second manufacturer row, of any status, on any environment that sends mail before W2b closes** (backlog 388, fourth
  gate). The digest runs for every manufacturer row and mails one shop inbox today.
- `PROVISIONING_DATABASE_URL` set on a deployment before every host that serves Lemnaria is mapped there (ADR 0201 d5).
- An environment variable or resource removed or overwritten.
- A secret printed.
- A test that reaches an application database (ADR 0006).
- A migration on the shared test or preview database outside the merge sequence (M18 §4, backlog 320).

## 3. What exists today [src; rows marked ‡ were corrected at `2bdb50af`]

| Area | Today | File |
| --- | --- | --- |
| Organizations | `organizations` (identity from 3; `slug` DNS-label check; `kind`; `display_name` 1–120 characters; `status` a shape, default `'active'`; one fallback); `organization_domains` (`host` PK, lower case, no port, no trailing dot; `kind`; `verified_at`; `is_canonical`). Seeds 1 `platform` (consumer) and 2 `lemnaria` (manufacturer, fallback). `app_designs` may only `SELECT` named columns; it is never granted INSERT, UPDATE or DELETE | `packages/persistence/src/migrations/0036_create_organizations.sql` |
| Directory ‡ | `OrganizationDirectory` has `resolveHost(host)` (an `Organization` or `UNMAPPED_HOST`) and `listOrganizations(filter)`. Neither lists domains or reads a canonical host. `isStoredHostShape` is narrower than the table's checks (backlog 384). An `OrganizationId` is minted only from a directory row (M18 W3 ruling h) | `organization-directory.ts:84-89`, `:125`; `neon-organization-directory.ts:43-64` |
| Executor ‡ | `openScopedExecutor(id, connectionUrl?)` opens the application connection; `scopedExecutorOver(id, sql)` takes one already open. The first statement is `set_config('app.org_id', id, true)`. There is no public `transaction`: a batch is `queryAll((scope) => [...], { repeat: "never" })` | `scoped-executor.ts:152`, `:222`, `:233` |
| Resolver ‡ | `resolveRequestOrganization()` is called by pages, routes and `i18n/request.ts` since M18. The cache is per host, 500 entries, 30 s, with no deadline. Any status but `active` answers `404`. **Superseded by W1 (on `main` since 2026-12-27):** `host-resolution-cache.ts` is deleted; one snapshot of the host directory, refreshed after 30 s with a 5,000 ms deadline; a suspended organization is its own outcome and answers `503`; an unreadable organization row refuses only its own hosts | `apps/web/src/lib/server/organization/{request-organization,organization-of-request,host-resolution-cache}.ts` |
| Accounts | `accounts.role in ('client','operator','administrator')`, default `'client'`. **The application has no INSERT or UPDATE on `role`**, so every account it creates is a client (ADR 0172 d7). `email_verified_at` exists. Administrators are seeded by the owner per the grants runbook (promote, then end every session). Per-organization e-mail uniqueness lands in M18 W4b (`0044`) and W8a (`0048`) | `0012_create_accounts.sql:30-33,84-91`; runbook `applying-a-table-migration-and-its-application-role-grant.md:707` |
| Capabilities ‡ | 15 capabilities, `user.manage` among them, which no `apps/web` file uses | `packages/configurator-domain/src/account/capabilities.ts:8-22` |
| Registration | Client registration with Turnstile, breached-password check, argon2id hash, verification mail through the queued account mail | `apps/web/src/lib/server/account/register-account.ts`, `account-request.ts:94`, `password-hash.ts`, `queue-account-mail.ts` |
| Turnstile ‡ | siteverify's `hostname` must equal the host of `LEMNARIA_PUBLIC_ORIGIN`. **On any other host every challenge fails.** No test names this rule | `turnstile-verification.ts:210-218`, compared at `:158` |
| Links in mail | Built from `LEMNARIA_PUBLIC_ORIGIN` through the `PublicOrigin` brand (never from a request) | `apps/web/src/lib/server/public-origin.ts` |
| Mail ‡ | Three sending paths: account mail, the contact notice and the staff digest. One configured sender; notices and the digest go to `LEAD_NOTIFICATION_ADDRESS`. No From display name and no Reply-To exist | `account/queue-account-mail.ts:79-80`; `contact/contact-production-ports.ts:91,106`; `app/api/cron/staff-change-digest/route.ts:181-182`; `mail/mail-configuration.ts:10-51` |
| Shop phone | A code constant, `SHOP_PHONE_E164` (placeholder until the launch gate) | `apps/web/src/shop/shop-phone.ts:4-26` |
| Locales | `ro`, `ru`; `localePrefix: "always"`; no `domains` | `apps/web/src/i18n/routing.ts` |
| Singletons seeded by migrations for the first shop | `csp_report_cursor` (`0009:52`), `price_book_draft` (`0024:62`), `catalogue_availability_head` (`0025:76`), `kitchen_defaults` (`0029:68`), `translation_versions` row `'translationVersion001'` (`0034:76`), `translation_draft` (`0035:56`). Their keys become per organization in M18 W8a (`0049`, `0050`, `0053`) | migrations |
| Price-book seed ‡ | `seedPriceBookStatement` inserts version 1 and **updates** the draft, per organization. The owner-run command stamps the template with `stampedWithVersion` first | `price-book-statements.ts:404-442`; `seed-price-book.ts:92` |
| No price book ‡ | Every way of having no book is `NO_PRICE_BOOK`; the configurator prices nothing | `apps/web/src/lib/server/active-price-book.ts:82-86` |
| Rate limits ‡ | Per organization (`keyOf` digests it; `effectiveFigureOf` is the seam). No platform bucket exists | `rate-limit/enforce-rate-limit.ts:173`; `rate-limit/limit-policy.ts:1024` |
| Subdomain rules ‡ | `judgeSubdomain`, `isSubdomainShape` and the reserved list exist in the domain package (`4cb7473e`, `afd93ec4`). Nothing calls them | `packages/configurator-domain/src/organization/{subdomain,reserved-subdomains}.ts` |
| Mockup | O1 sign-up: company name, subdomain with availability, country, currency, languages (Română, Русский, English), service area, terms and DPA checkbox, "14 days free" | `docs/design/mockups/platform/Main.dc.html` |

`docs/PRODUCT_REQUIREMENTS.md` predates the platform and says nothing about organizations (grep, 2026-12-12).

## 4. Entry gates and owner actions

| # | Gate | Blocks | Who |
| --- | --- | --- | --- |
| E1 | **M18 merged to main and its §5.4 applied** on every environment M23 deploys to. Seeding a second organization needs W8a's `0049`, `0050` and `0053` (singleton keys dropped). Per-organization e-mail needs W4b and `0048`. Seeds must name the organization because W9's `0055` drops the default. Policies (W8b) are what the provisioning role is checked against | **W1** and everything after it. M18 is on `main` since 2026-12-24 (`71a37d0e`), and its session reports ledger 55 on preview and production (not checked here) | Coordinator |
| E2 | **M23's databases.** Recommended: keep using M18's `lemn_conf_m18_test` and `lemn_conf_m18_dev` (inside `lemn-conf-v2-staging`, ADR 0054), reused as "the platform databases" with M18's narrowed `ALLOWED_TEST_DATABASE_NAMES` and CI guard (§9 Q1). Never the shared staging test database (backlog 320). M18's merge undoes that narrowing, and the CI guard goes by M18's branch name, so W1's slice S0 restores both for M23 | **W1** (its migration `0056`) | Owner |
| E3 | **The provisioning role** (met on `lemn_conf_m23_test`, 2026-12-24; not on preview or production) (ADR 0201 d1, d2): an SQL-created role (ADR 0008) `app_provisioning`, with the grant set of W4's runbook section, on M23's databases first. Its connection string goes in a **new, add-only** variable `PROVISIONING_DATABASE_URL`. **On each deployment, map every host that serves Lemnaria before setting it** (W1's runbook step) | **W4** | Owner |
| E4 | **A deployment on the test domain**: `sirbu.xyz` behind Cloudflare (OD-4, OD-15 answered). DNS: `signup.sirbu.xyz` as the sign-up host, plus a proxied wildcard `*.sirbu.xyz`. Universal SSL covers the apex and first-level names ([report 02](../research/2026-12-platform/m23-w0/02-cloudflare-and-next-intl.md)); that the certificate names the literal wildcard is [inf], so the owner looks at it in the dashboard. **An explicit DNS record of any type switches the wildcard off for that name. So the owner lists every explicit name in the zone, and each must be in `reserved-subdomains.ts`.** At first deploy, log once which `Host` the origin receives behind the proxy. New add-only variables there only: `TENANT_APEX=sirbu.xyz`, `PLATFORM_SIGNUP_HOST`, and, after W1, `TRUSTED_HOST_SOURCE=host` | **W5's** browser checks. The DNS comparison also comes before W5 item 1 closes | Owner |
| E5 | **Turnstile widget hostnames** include `sirbu.xyz`. One entry covers its subdomains ([report 02](../research/2026-12-platform/m23-w0/02-cloudflare-and-next-intl.md)). That siteverify answers the full subdomain is [inf]: observe one answer before W5-5 is asserted | **W5** | Owner |
| E6 | **The provisioning decision**, [ADR 0201](../decisions/0201-a-new-organization-is-created-in-one-transaction-by-a-narrow-insert-only-role-without-bypassrls-and-a-database-guard-keeps-that-role-out-of-existing-organizations.md), **accepted by the owner 2026-12-23** (Q10; its status says what was not described to them) | **W4** dispatch | Owner |
| E7 | **W0 item 1, the provisioning probes P0 to P5, run and quoted** on M23's test database. Run 2026-12-24, all pass (report in W0). W1, W2, W2b and W3 do not need them | **W4** dispatch | Owner runs the setup; coordinator runs the script |

## 5. Design

### 5.0 Sweep of the records this plan changes (WORKFLOW, *Sweep the decision records before deciding*)

| Record | What it says | How M23 settles it |
| --- | --- | --- |
| ADR 0197 d5 (2026-12-11, Accepted) | Creating an organization crosses organizations, so it goes "through a separate role with `BYPASSRLS` that the public application never loads"; P2 builds it | **Would be amended by ADR 0201.** Creation runs under the new organization's own context, so no `BYPASSRLS`. The public process loads a narrow insert-only role, confined to one module. D5's super-admin principal and impersonation stay P2/G2 (backlog 342) |
| ADR 0172 d7 (and `0012`'s header) | The application cannot write `role`; every account it creates is a client; administrators are seeded by the owner | **Would be amended by ADR 0201.** `app_designs` still cannot write `role`. `app_provisioning` may insert it, for the first administrator of an organization created in the same transaction; a database guard refuses every existing organization. M20 W6 extends that guard for invitations in its own record. Promoting an account stays an owner act |
| ADR 0197 d3 | Code finds an organization by host or by kind, never by a numeric literal | Kept. The provisioning store mints an `OrganizationId` from the id its sequence call returns: a second minting point, which ADR 0201 would add to M18 W3 ruling h |
| ADR 0197 d9 | Three platform tables carry no organization and no policy | **Extended, not contradicted** (`organization_signups` by ADR 0201; the counter table is d13's own). M23 adds two platform tables: `organization_signups` (§5.3; no organization exists yet) and `platform_rate_limit_counters` (§5.5; Q7's ceiling, which ADR 0197 d13 already says must be a platform table). M18 W9-4's static check gains both in its allowlist |
| ADR 0178 (singletons), ADR 0162 (CSP ring), ADR 0188 (translation seed) | Each singleton has one row, seeded by its migration | After M18 W8a: one row **per organization**, seeded by the provisioning transaction (§5.4) |
| ADR 0175 | Prices in MDL rounded to 10 lei | Kept for every organization in M23; per-organization currency is backlog 346 |
| ADR 0114, ADR 0172 (cookies) | `__Host-` cookies, host-only | Kept. That is why §5.3 signs the administrator in on the subdomain and never hands a session across hosts |
| ADR 0155 (`CLIENT_NETWORK_SOURCE`) | Per deployment | Kept; the sign-up host counts by the same network source |
| Backlog 348 | A suspended organization's staff keep read-only and billing access | **Narrower in M23**: a suspended organization is refused whole, staff included. There is no billing screen to keep open yet. Recorded here; 348's wording stands for the billing milestone |

### 5.1 Hosts (W1, W5)

- **The sign-up host resolves no organization.** A new owner variable, `PLATFORM_SIGNUP_HOST` (absent: sign-up is
  off, which is production's state until G2), names one host. `proxy.ts` sends that host only to `/[locale]/signup/**`
  and `/api/signup/**`; every other path there answers `404`. Those handlers never call `resolveRequestOrganization()`,
  and the every-route census (W1) gets them as allowlisted entries when W5 adds them.
- **The sign-up page has its own route group and root layout** (`app/(platform)/[locale]/signup/**`), outside
  `app/[locale]/layout.tsx`. That layout becomes organization-aware in W2 (the locale rule, the per-organization
  overlay), and with the fallback off its resolution is a `404`. The sign-up layout renders the **deployed message files
  only, with no overlay**, and offers every locale in `routing.locales`. A second root layout under the same `[locale]`
  name builds beside the first, and no existing route moves
  ([report 02](../research/2026-12-platform/m23-w0/02-cloudflare-and-next-intl.md)).
  - **`i18n/request.ts` branches on the sign-up host before the resolver** and returns the deployed catalogue
    (`deployedCatalogueOf`, `translation-deployed.ts:40`). Without the branch every message load resolves an organization
    and answers `404`. Do not reuse `loadDeployedMessagesAfterDirectoryFailure`: it logs a directory failure. The
    verification mail takes its words the same way.
  - **`proxy.ts` branches before the host pre-check.** It counts page reads in the platform table (§5.5, `signup.page`)
    and answers `404` itself for an unknown path under `/[locale]/signup/`, which would otherwise fall to the tenant
    catch-all. The group has its own `signup/not-found.tsx`.
  - **No `generateStaticParams` in the group.** A prerendered page has no per-request nonce.
  - Why not organization 1's host: organization 1 becomes the consumer product in L4, and sign-up must not depend on its
    settings, limits or overlay (§9 Q2) [inf].
- **A tenant's host** is `<slug>.<TENANT_APEX>`. Provisioning inserts it into `organization_domains` with
  `kind = 'subdomain'`, `verified_at = now()` and `is_canonical = true`. `TENANT_APEX` is a new owner variable (absent:
  provisioning refuses, so no deployment creates organizations by accident). **A slug whose whole host equals
  `PLATFORM_SIGNUP_HOST` answers `reserved`**, in availability, submit and provisioning. Whole hosts are compared, never
  slugs.
- **Turning the fallback off.** On the `sirbu.xyz` deployment, after W1 closes: `TRUSTED_HOST_SOURCE=host` and no
  fallback organization. Lemnaria's own hosts must then be mapped first: a W1 runbook step inserts every host that serves
  Lemnaria into `organization_domains` (owner-run), with `is_canonical = false` so that no link changes.
  **Production keeps the fallback in M23** (Lemnaria only; §9 Q4).
- **The resolver between W1 and W4.** It answers from the snapshot alone. An unknown host gets the fallback, or `404`
  where there is none. A host the owner adds by SQL resolves within one refresh interval (30 s).
- **Forwarded headers.** Today a client's `x-forwarded-host` reaches next-intl, which writes it into the alternates
  `Link` header. It is live, low in severity and independent of M23. **W1 deletes the header where `proxy.ts` rebuilds
  the request's headers.** It may land on main earlier as its own change. `x-forwarded-proto` stays: behind a TLS proxy
  it is probably what makes those links `https` [inf].
- **Cookies stay host-only.** A session made on one host never works on another. Nothing transfers it.

### 5.2 Languages per organization (W2; backlog 380)

- `organization_settings.locales` (a non-empty `text[]`, each element in `routing.locales`, checked by the writer and
  shape-checked by the table) and `default_locale` (an element of `locales`).
- **The platform's list is `routing.locales`** (`ro`, `ru` today; `en` arrives with L4). It is not a table: adding a
  language is a deploy (ADR 0188 overlays the texts; it adds no locale).
- **Where the languages are read.** `organization_settings` is a tenant table with row security. The snapshot's query has
  no organization context, so it would read no row there. The proxy therefore resolves the organization from the
  snapshot and then asks a **per-organization cached reader** (30 s, plain data on `globalThis`, one entry per real
  organization, one deadline for both reads).
- **If the settings cannot be read, nothing is enforced**: no redirect and no `404`, and the page is served in the locale
  asked for. A settings outage must not take a shop down.
- **With no host source the proxy resolves nothing**, so it enforces no language. That is harmless while the fallback
  organization serves `{ro,ru}`.
- **Enforcement is in `proxy.ts`**, before the next-intl middleware, never through next-intl's `domains` option, because
  that makes next-intl route by `x-forwarded-host`.
  - A page request in a locale the organization does not offer gets a `307` to the same path and query in its
    `default_locale`. It applies to every page path, not only the paths next-intl handles. It is built with
    `request.nextUrl.clone()` and gets the page headers.
  - `/` follows today's next-intl negotiation and is then corrected by the same rule. There is no loop while
    `default_locale` is in `locales`, so **the table checks that**, not only the writer.
  - next-intl's own locale list may be narrowed only after this redirect. Before it, `/ro/plain` with `{ru}` becomes
    `/ru/ro/plain`.
  - **The backstop** in the `[locale]` layout and the two `[locale]` route handlers is `notFound()`, never a second
    redirect: two processes with different snapshots could send a visitor back and forth.
- **Every language switcher lists only the organization's locales.** There are three: `i18n/use-locale-menu.ts:49`,
  `account/account-shell.tsx:88`, `staff/staff-shell.tsx:234`.
- **A locale sent in a request body is checked against the organization's list**: `register-account.ts:119`,
  `account/judge-registration.ts:44`, `contact-production-ports.ts:96,151`, `contact/contact-form-model.ts:459`.
- **Five places fall back to `ro`.** `account-mail-messages.ts:272` takes the organization's default locale (W2b). The
  others show an error page or a fixed text: `redirect-update-candidate.ts:33-35`, `page-limit-page.ts:22`,
  `account-not-found.tsx:27-29` and `translation-requests.ts:239,278`. W2 lists them and changes only those that would
  send a visitor to a locale the organization does not serve.
- An account or a design whose stored locale the organization later drops keeps working: its mail goes out in the
  organization's default locale, and the design opens.
- **Lemnaria's row**: `locales = {ro,ru}`, `default_locale = 'ro'`, so Lemnaria sees no change. Organization 1's row:
  `{ro,ru}`, `ro` until L4.

### 5.3 Sign-up flow (W5) — verify first, then create

1. **The form** (`/[locale]/signup` on the sign-up host): company name (1–120 characters, the `display_name` check),
   subdomain, e-mail, languages (at least one). The terms and DPA checkbox is on the confirmation page (Q17; placeholder text and
   version, §2). **Trimmed from the mockup** (§9 Q6, with the picture): country, currency, service area and "14 days
   free".
2. **Subdomain rules.** The pure half is in code (`4cb7473e`, `afd93ec4`): `judgeSubdomain` in
   `packages/configurator-domain/src/organization/subdomain.ts`, and the list in `reserved-subdomains.ts` beside it.
   - It takes `unknown` and normalises nothing. First it asks whether the lower-cased input is reserved. Then it checks
     the strict shape on the raw input. So `ADMIN` answers `reserved`, and `Acme` answers `invalid`.
   - The shape is the table's DNS label, 3–40 characters, **without `--` in characters 3 and 4**. Those labels include
     punycode (`xn--`), which can imitate another name.
   - Every explicit DNS name in the apex zone must be in the reserved list (E4).
   W5 adds what needs a store: `reserved` when `<slug>.<TENANT_APEX>` equals `PLATFORM_SIGNUP_HOST`, and `taken` for an
   existing `organizations.slug`, an unexpired sign-up or an existing `organization_domains` host.
   *Dated note, 2026-12-23:* the endpoint asks "is the name held" before it asks the live directory.
   The availability endpoint answers `available | taken | reserved | invalid`. It is limited per network, because it is
   an oracle for which names exist. **The form** turns auto-capitalisation off, or lower-cases what is typed where the
   visitor can see it, before judging. The `reserved` message suggests adding a word to the name.
3. **Submit**: Turnstile (expected hostname = `PLATFORM_SIGNUP_HOST`), the platform ceiling (§5.5), then one
   `organization_signups` row. No password: it is chosen at step 4 (Q15):
   *Dated note, 2026-12-23 (recommended, owner has not ruled):* the order is fixed. Turnstile, the ceilings and a body cap
   come first, and the form's rules and the availability rules run again on the server.
   Past the per-address ceiling the answer is "too many attempts" with the wait (`429`; owner, 2026-12-26, relayed) and
   nothing is held or sent.
   - id, the e-mail and its normal form, slug, display name, locales, default locale, a token hash, `organization_id` (null until consumed), `expires_at` (24 h), `created_at`, `consumed_at`;
   - a partial unique index on the slug among unconsumed rows, so two sign-ups cannot hold one name;
   - **the same batch first deletes an expired, unconsumed row with that slug.** An index cannot test the clock, so
     without this step an expired sign-up would hold its name until the prune. `app_designs` holds the `DELETE`, and may
     read only `slug`, `expires_at` and `consumed_at` (ADR 0201 d6);
   - a mail in the chosen default locale, linking to `https://<PLATFORM_SIGNUP_HOST>/<locale>/signup/verify?token=…`.
     *Dated note, 2026-12-23 (recommended, owner has not ruled):* the `?token=` link is replaced by the repository's own
     pattern, the token in the URL **fragment** (built, unwired, as `#t=<token>`, the form the account pages read;
     `signup-verification-mail.ts`, `51afaadb`), posted by the page, with no provisioning on a GET and `no-referrer`
     (see *W5: what the reviews of the early parts require*). The reason: mail scanners open links, and a GET that
     provisions would confirm an address nobody confirmed. The mail is sent as the platform's own identity, with no typed
     company name in it.
   The answer never says whether the e-mail already has a pending sign-up ("check your inbox", as ADR 0172's
   registration does).
4. **Verify**: the page shows the company name, the address and the subdomain, asks for a new password and carries the
   terms and DPA checkbox (Q17). The token hash is matched, unexpired and unconsumed; the password is
   judged and hashed (order in *W5: what the reviews of the early parts require*) → **the provisioning transaction
   (§5.4)**, which also marks the row consumed and erases its e-mail → a `303` to
   `https://<slug>.<TENANT_APEX>/<default_locale>/account/login` with no token and no e-mail in the URL. The
   administrator signs in once on their own host, where the host-only session is created; the staff area opens because
   the account is an `administrator` with `email_verified_at` set.
   - **"This address was taken; start again"** is for one case: the row is live and the slug or host already exists in
     the directory. It consumes nothing. Two live sign-ups cannot hold one slug, so this happens only when a name
     arrived another way (an owner's SQL, for example).
     *Dated note, 2026-12-23:* the directory is read **live** and **before** the sign-up row, and the provisioning role
     cannot read it (see *W4: what the reviews require*). A name whose organization came from a consumed sign-up can be
     held again by another visitor (the hold looks at no directory), and is told "taken" only when its link is followed.
   - **The same link submitted twice** provisions once. The second request waits, finds the row consumed, and gets the
     same redirect. It is never told "taken".
   - **A lost reply** is settled by reading the row (ADR 0201 d4): consumed is success, live is "try again".
   - **A replayed token gets the same redirect** while the consumed row is kept (7 days), then the expired-link page.
     There is no used-link page: a replay and a double submit cannot be told apart.
5. **Expiry**: an unconsumed row past `expires_at` no longer holds its slug (step 3). The nightly prune deletes expired
   rows, and consumed rows after 7 days, as `app_designs`. The platform command (W6) can do it at once.
   *Dated note, 2026-12-23 (recommended, owner has not ruled):* the prune's failure must alert. The "about 48 hours" of
   ADR 0201 d6 holds only while the prune runs, and deleted rows stay in the database's point-in-time history, which the
   privacy text must say.

**Why verify first** [inf]: nothing half-made exists for an unverified address (no organization, no account, no
domain), so there is no cleanup state machine. Squatting a name costs one Turnstile pass per 24 hours and is counted
by the ceiling. Rejected: create the organization as `pending` and activate it on verification, which needs a resolver
state, a cleanup job and a pending-organization page for every host.

### 5.4 Provisioning (W4; backlog 343)

**One transaction, under the new organization's own context, run by `app_provisioning`.**
The decision, the grants, the order and the guards are in [ADR 0201](../decisions/0201-a-new-organization-is-created-in-one-transaction-by-a-narrow-insert-only-role-without-bypassrls-and-a-database-guard-keeps-that-role-out-of-existing-organizations.md). This
section keeps what W4 builds.

1. `allocateOrganizationId()`: `nextval` on the identity sequence as its own statement, on a raw connection, because the
   executor needs an id to be constructed. The store mints the `OrganizationId` from the answer.
2. One batch through `scopedExecutorOver(id, sql).queryAll((scope) => [...], { repeat: "never" })`, in this order:
   - **the guard**: lock the live sign-up row, or abort the batch with `power(…, -1)`;
   - `organizations` with the explicit id and `kind = 'manufacturer'`. `status` and the fallback flag are not written:
     the role has no grant on them and their defaults are right;
   - `organization_domains`: the canonical subdomain row. The writer checks the host with `isStoredHostShape`;
   - `accounts`: the administrator, `role = 'administrator'`, `email_verified_at = now()`, the hash bound from the
     confirmation call, the default locale, and the consent version bound from the same call (Q17);
   - `organization_settings`: locales, default locale, display name, `notification_address` = the administrator's e-mail;
   - the six rows a migration seeded for the first shop, with the same literals: `csp_report_cursor` (`0009:52`),
     `catalogue_availability_head` (`0025:76`), `kitchen_defaults` (`0029:68`), `translation_versions`
     `'translationVersion001'` (`0034:76`), `translation_draft` (`0035:56`) and `price_book_draft` (`0024:62`) with its
     `base_version_id` already set;
   - **price-book version 1**, the platform template (`SAMPLE_PRICE_BOOK`, §9 Q5) passed through `stampedWithVersion`,
     in a **new insert-only statement**. `seedPriceBookStatement` updates the draft, so this role cannot run it;
   - **last**, the sign-up row: consumed, linked to the organization, personal data erased.
   - No `on conflict do nothing` and no `returning`. No presets (§9 Q5): step 1 shows none, and M20 W3 owns that state.
3. **A host the snapshot does not hold yet must not `404` a brand-new organization.** The redirect may reach another
   process, or another module copy in the same one, so the **miss path** carries correctness. It lives in the shared
   directory, so the proxy, pages and routes all have it. It lands in W4, after W3's counter table.
   - It runs only for a host with **exactly one label before `TENANT_APEX`**, and only if that label passes
     `isSubdomainShape`. `abc.other.<TENANT_APEX>` costs no query. It does not use `judgeSubdomain`: a reserved name may
     be mapped by the owner.
   - It looks up **the whole host**, never the slug.
   - It is counted per network in the platform table. Past the figure the host answers from the snapshot alone.
   - A hit is merged into the snapshot. Every other unknown host costs no query (backlog 388's bound).
4. `invalidate` on the creating process is only an optimization. W4 adds it if a measurement asks for it.

**What must be measured first.** ADR 0201, *What stays an inference*, lists each claim with its probe. P0 to P5 are
written and **not run** (E7). They gate W4 only. P6 (the guard, the rollback and a second submit), P7 (the database
guard) and P8 (a lost reply) are owed and written in W4, because `organization_signups` does not exist before it.

**The grants** are the table in ADR 0201 d2, for `app_provisioning`, and d6, for `app_designs` on the sign-up table.
W4's runbook section repeats them as SQL, and the privilege test asserts the exact sets.

### 5.5 Platform ceiling (W3; M18 Q7, backlog 349)

- `platform_rate_limit_counters (bucket_key, window_start, hits)`: a platform table with no organization and no policy.
  `app_designs` gets `SELECT, INSERT, UPDATE` and the prune gets `DELETE`, like `rate_limit_counters` before M18.
- Policies counted there in M23:
  - `signup.submit` per network block and per e-mail normal form;
  - `signup.availability` per network;
  - `signup.verify` per network;
  - `signup.page` per network (page reads on the sign-up host, §5.1);
  - `directory.miss` per network (§5.4's miss path);
  - **the mail-sending ceiling**: every account mail, contact notice and digest across organizations, because one sender
    serves them all (ADR 0187 d6; M18 Q7 (a)). There is no single queue: it is wired at the three sending paths (§3). A
    digest the ceiling refuses is not marked sent.
  The preset-creation, mint and save ceilings (Q7 (b)) are added in the same table in M20 W7, because a second
  organization becomes able to create presets only there [inf].
- Figures are code constants beside `limit-policy.ts`. For each ceiling, the owner's figure is a multiple of the
  per-organization default (Q7). Recommended (§9 Q7): sign-up 5 per network per day and 3 per e-mail per day;
  availability 60 per network per hour; the mail ceiling 10× the per-organization mail figure.
- The prune job also prunes this table (no organization to iterate). W4 adds the sign-up rows to the same step.

### 5.6 Lemnaria's values, per organization (W2, W2b, W5; census M-3)

Every value that today is really Lemnaria's either becomes a column of `organization_settings`, holding Lemnaria's
current value in Lemnaria's row, or is refused for any organization other than the one it belongs to. The census test
lists every read of these and fails on a new unlisted one. It follows the value and not only its literal: the address
travels as `notificationAddress` and reaches callers through `createMailSender(process.env)`
([census, part B](../research/2026-12-platform/m23-w0/03-source-recheck-and-census.md)).

| Value | Today [src] | In M23 |
| --- | --- | --- |
| **Staff digest** | Every manufacturer row, any status, to the one shop inbox, with `LEMNARIA_PUBLIC_ORIGIN` links in `ro` (`staff-change-digest/route.ts:181-182`) | **W2b.** The organization's own address, origin and default locale. With no address: no mail, one line logged. `maxDuration` set (backlog 392) |
| Contact page open or closed | Open only while the deployment's mail variables are set (`contact/contact-availability.ts:16-20`) | W2b: asks the organization's own address |
| Notice and digest language | `NOTICE_LOCALE = "ro"` (`mail/lead-notification.ts:50`), also in the kitchen link | W2b: the organization's default locale |
| Lead notification address | `LEAD_NOTIFICATION_ADDRESS` (`mail-configuration.ts:10`) | `organization_settings.notification_address`, plus a boolean `uses_deployment_notification_address` that only Lemnaria's seed row sets: then the deployment's `LEAD_NOTIFICATION_ADDRESS` is used, so no address is copied into the database and no code names Lemnaria (ADR 0197 d3). New organizations get the administrator's e-mail and the flag false. **A contact submission in organization N is never mailed to another organization's address** (W2b's blocker test, W2-4) |
| Origin of every link in mail | `LEMNARIA_PUBLIC_ORIGIN` (`public-origin.ts:72`), read by account mail, the contact notice, the digest and the staff mail preview (`translation-handlers.ts:509-517`). A share link shown to a customer already uses the browser's own origin | The organization's canonical `organization_domains` row, as an `https` origin (M18 W3 S6: never the request host). Lemnaria keeps `LEMNARIA_PUBLIC_ORIGIN` through a boolean `uses_deployment_origin` that only its seed row sets. An organization with neither has no origin, and its mail is not sent. W2b: the `PublicOrigin` brand gains a second maker, and the directory's snapshot type gains the canonical host |
| Turnstile expected hostname | Host of `LEMNARIA_PUBLIC_ORIGIN` (`turnstile-verification.ts:210-218`) | W5, **after a baseline test of today's rule**, which no test names. The requesting organization's canonical host (the same origin as above); the sign-up host for sign-up |
| Mail identity (From display name, Reply-To) | The configured sender's bare address. No display name, no Reply-To | W2b, in `smtp-transport.ts` and `gmail-mail-sender.ts`, with their header-injection tests, because a company name is typed by a stranger. From display name = the organization's `display_name`; Reply-To = its notification address. The sending mailbox stays the deployment's (OD-3: the hosting provider's mail once chosen, OD-6; staging uses the existing SMTP sender port) |
| Shop phone | `SHOP_PHONE_E164`, a constant (`shop-phone.ts:8`). `already-sent-view.tsx:63` also prints it inside a sentence, and `send-on-whatsapp.tsx:21` holds it at module level | **Refused for other organizations in M23** (W2): the call and WhatsApp links render, and the sentence names the number, only where `organization_settings.uses_deployment_shop_phone` is true, a flag only Lemnaria's seed row sets (no slug check); M20 W4 makes it a setting (ADR 0163 d1's supersession, backlog 346) |
| "Lemnaria" in message files | 22 keys in each of `ro.json` and `ru.json`: 21 shop names and `accountRegister.legal` (list in the census, B6). The privacy notice names no one: it uses `{brand}` | W2: the 22 keys take the display name as an ICU argument, `brand` at one place (`i18n/content.ts`), and the generated `ro.d.json.ts` is rebuilt. **A published override of such a key turns stale when its file text changes** (`text-overlay.ts:56`) and would fall back to the file. So the owner lists overrides of the 22 keys first, and W2 rebases them. The privacy page of other organizations: §9 Q8 |
| Account-data file name | `lemnaria-account-data.json` (`account-responses.ts:172`, `send-account-request.ts:223`) | W2: the slug in the name; Lemnaria's stays as it is |

## 6. Waves

At most five must-fix items each (WORKFLOW, *Scope discipline*). Excess files are declared.

**Order: W1 → W2 → W2b → W3 → W4 → W5 → W6, in series.** W2, W2b and W3 may not overlap. They meet in
`queue-account-mail.ts`, `contact-production-ports.ts`, `deliver-notice.ts`, the digest route, the persistence
`index.ts`, `tenant-tables.ts` and its pinned tests, `application-role-privileges.test.ts`, the store and live-suite
censuses, the grants runbook and the migration order.

**What may be written early, on its own branch, because its files are new and shared with nobody:**

| Piece | Files | Merges with |
| --- | --- | --- |
| Settings: interface, fake and contract test | new `packages/persistence/src/organization-settings*.ts` and their tests, not exported yet | W2 |
| Counters: interface, fake and contract test | new `packages/persistence/src/platform-rate-limit*.ts` and their tests, not exported yet | W3 |
| Ceiling judge as a pure function | new file under `apps/web/src/lib/server/rate-limit/` | W3 |
| Insert-only seed builders and the template book, stamped | new `packages/persistence/src/provisioning-*.ts`, not exported yet | W4 |
| Sign-up form model (pure) and its messages list | new files under `apps/web/src/signup/`; no message file is edited | W5 |

**What may not:** a migration (one number at a time, one database), `packages/persistence/src/index.ts`, any mail file,
`proxy.ts`, the message files, a table list, a census or the privilege test. One agent writes per tree at a time.

| Wave | Items | Production files | Reading | Tier | Depends |
| --- | --- | --- | --- | --- | --- |
| **W0 Measurements** (coordinator, not an implementation dispatch). **Items 2, 3 and 4 done 2026-12-23. Item 1 written, not run: it blocks W4 only** | (1) §5.4's five provisioning probes on `lemn_conf_m18_test` with a probe role and quoted output; (2) Cloudflare Universal SSL coverage of `*.sirbu.xyz` and Turnstile subdomain hostnames, read from current docs (Context7) and quoted; (3) next-intl's behaviour for a locale outside an organization's list (no `domains`; result: the redirect belongs in `proxy.ts`), read from the installed `next-intl` source; (4) the census of §5.6's values (`rtk proxy grep`), quoted | No production files; probe committed under [`m23-w0/`](../research/2026-12-platform/m23-w0/REPORT.md) with `REPORT.md` | This plan §5.0, §5.4, §5.6; M18 W0 report (method); ADR 0197 d2, d5, d7, d9; ADR 0172 d7; ADR 0008; `scoped-executor.ts`; `0036`; `seed-price-book.ts`; `turnstile-verification.ts`; `i18n/routing.ts` | Coordinator; architect adjudicates | E1, E2 |
| **W1 The host gate** ([dispatch plan](M23-W1-host-gate-plan.md)) | (1) backlog 388: the directory answers from an in-memory snapshot refreshed on an interval, with a deadline on the ask and on the proxy's pre-check (third gate); (2) the census of every page, layout, not-found and route: each resolves the organization or is allowlisted with a reason; (3) migration `0056`: backlog 384's host alphabet and `id >= 1`, and one canonical host per organization; unattended; (4) a suspended organization answers `503` with `noindex` (backlog 348's suspension half); (5) the runbook step that maps Lemnaria's hosts; also the `x-forwarded-host` delete | In the dispatch plan, by slice | In the dispatch plan, by slice | Full (security reviewer added) | E1, E2, W0 items 3 and 4 |
| **W2 Settings and languages** | (1) `0057_create_organization_settings` (tenant table; attended; columns: `locales`, `default_locale`, `display_name`, `notification_address`, and three flags that default to false and only Lemnaria's row sets: `uses_deployment_notification_address`, `uses_deployment_shop_phone`, `uses_deployment_origin`; create, seed Lemnaria's and organization 1's rows naming their ids, then `enable`, `force` and the policy). It needs no static-check allowlist entry. **First commit: split a frozen "M18's 27" list from the live table list**, because five tests pin the count ([re-check](../research/2026-12-platform/m23-w0/03-source-recheck-and-census.md), A7); (2) the settings store (Neon, fake, contract with F-1's two-organization case), the per-organization cached reader of §5.2, and **its place in a backup**: the price-dashboard export holds exactly six tables, so the settings join it as a seventh; (3) the locale rule in `proxy.ts` with its `notFound()` backstop; (4) the three switchers, the body locales and the `ro` fallbacks of §5.2; (5) the 22 message keys, the rebased overrides, and the phone's three uses (§5.6) | migration; settings store, its Neon form, the reader; `proxy.ts`; `[locale]/layout.tsx`; the three switchers; `i18n/content.ts` (excess declared: message files, backup rows, body-locale checks). Sliced in its own dispatch plan | §5.2, §5.6; report 02; re-check A7, B5, B6; backlog 380; ADR 0095, 0188; M18 §5.2 (statement rule), M-6; `i18n/routing.ts`; `text-overlay.ts`; `design-db-restore.md` | Full + mini-review | W1 |
| **W2b Mail per organization** | (1) the canonical host in the snapshot, and the per-organization maker of `PublicOrigin`; (2) the staff digest: recipient, origin, language, `maxDuration` (backlog 388 fourth gate, 392); (3) the contact notice and the contact page's availability; (4) account mail: origin, and the default locale instead of `ro`; (5) From display name and Reply-To | `organization-directory.ts`, `public-origin.ts`, `staff-change-digest/route.ts`, `contact-production-ports.ts`, `queue-account-mail.ts` (excess declared: `deliver-notice.ts`, `contact-availability.ts`, `lead-notification.ts`, `gmail-mail-sender.ts`, `smtp-transport.ts`, `account-mail-messages.ts`). Two slices: origin and digest, then the rest | §5.6; re-check A8, B1 to B3, B8; backlog 346, 350, 388, 392; ADR 0154, 0164, 0165; `mail-configuration.ts`; `run-staff-change-digest-for-manufacturers.ts` | Full (security reviewer added: header injection, recipient) | W2 |
| **W3 Platform ceiling** | (1) `0058_create_platform_rate_limit_counters` (platform table, no policy; `PLATFORM_TABLES` extended, which W9-4 reads); (2) its store (Neon + fake + contract) and a `judgePlatformCeiling` beside the organization judges; (3) the ceiling policies of §5.5 with their figures; (4) the mail-sending ceiling wired at the three sending paths; (5) the prune extended to the platform table | migration, store, Neon store, `limit-policy.ts` (ceiling constants), `queue-account-mail.ts`, `contact-production-ports.ts`, the digest route, `prune-rate-limits.ts` (excess declared) | §5.5; M18 Q7, §5.2 *Rate limits*; ADR 0197 d13; ADR 0019 d3, d5; ADR 0147, 0149, 0155, 0187 d6; `enforce-rate-limit.ts`; `neon-rate-limit-store.ts` | Full | W2b |
| **W4 Provisioning** | (1) `0059_create_organization_signups` (platform table; it has a nullable `organization_id`, so `tenant-table-agreement.ts:4`, which excludes only `organization_domains`, must also exclude it) and `0060`, the database guard of ADR 0201 d5 (attended); (2) the provisioning store: `allocateOrganizationId`, `provisionOrganization` and the recovery read, the only importer of `PROVISIONING_DATABASE_URL`, with a census test; (3) the insert-only seed builders; (4) the runbook section for `app_provisioning`, the privilege test asserting its exact grants **as that role**, and probes P6 to P8; (5) the miss path of §5.4 step 3, and the prune of sign-up rows | two migrations, provisioning store, its Neon form, seed builders, `open-database.ts` (its variable names are a closed union), the directory instance (excess declared: `index.ts`, prune). Two slices: store and grants, then miss path and prune | §5.0, §5.4; **ADR 0201**; E3, E6, E7; re-check A3 to A7; ADR 0197 d2, d3, d5, d7, d9, d10; ADR 0172 d7; ADR 0178, 0162, 0188; ADR 0008; M18 §5.1, F-6; `price-book-statements.ts:404-442`; `0009`, `0024`, `0025`, `0029`, `0034`, `0035`; the grants runbook; `application-role-privileges.test.ts`; `connection-opening-census.test.ts`; backlog 396 | Full (security reviewer added) | W2b, W3, E3, E6, E7 |
| **W5 Sign-up surface** | (1) the availability endpoint and the `taken`, `available` and sign-up-host `reserved` answers (the pure rules are done, `4cb7473e`; Q11 if the owner says yes); (2) the sign-up page, submit route and verification mail (`/[locale]/signup`, `/api/signup/*`), on the sign-up host only; (3) the verify route: provision, consume, `303` to the subdomain's login; (4) the Turnstile expected hostname per organization, **after a baseline test of today's rule**; (5) the sign-up host's own surface: the `proxy.ts` branch, the branch in `i18n/request.ts`, the root layout and `not-found.tsx` | 3 routes, the page, `proxy.ts`, `i18n/request.ts`, `turnstile-verification.ts` (excess declared: layout, page components). Two slices: the host surface and Turnstile, then the form and the routes | §5.1, §5.3, §5.6; mockup `platform/Main.dc.html` (trimmed per §9 Q6); report 02; ADR 0201 d3, d4, d6; ADR 0172 (registration, tokens, Turnstile, Amendment E); ADR 0114; ADR 0165; `register-account.ts`; `email-token.ts`; `turnstile-verification.ts`; `public-origin.ts` | Full (security reviewer added) + visual at 390×844 | W4, E4, E5 |
| **W6 Platform command and close** ([plan and result](M23-W6-platform-command-plan.md); hosts are `*.lemnaria-e2e.test`, not `<slug>.localhost`) | (1) `pnpm platform:org` (owner-run, through the migration-target guard of ADR 0169): `list`, `suspend <slug>`, `reactivate <slug>`, `expire-signups`; each prints the reached database name and the before and after rows; (2) its runbook; (3) the two-organization e2e: sign up on the sign-up host, verify, sign in on `<slug>.localhost` (`*.localhost` for tests, backlog 344), publish a price, open the configurator on the new host and price a kitchen; Lemnaria's e2e unchanged; (4) the census tests of M-3 and M-4 green | the command module, runbook, e2e specs | §5.1, §5.3; backlog 344, 348; ADR 0169; ADR 0012, 0013; `migration-target.ts`. **There is no two-organization e2e fixture to build on** (re-check A4), and the price book must be a published one, not the fake flag | Light | W5 |

**QA reading, every wave:** this plan §2 *Must not happen*, §5.0, §5.6, §7 for the wave; ADR 0197 d2, d6, d9; M18 §5.2
(the statement rule) and §7 F-1; ADR 0006, 0151 (test organizations ≥ 3, never 2);
`best-practices/engineering-conventions.md`, *Coverage an adversarial pass owes*.
**Logic reviewer:** §5 and the wave's Reading cell. **Clean-code reviewer:** `best-practices/engineering-conventions.md`;
the diff. **Security reviewer (W1, W2b, W4, W5):** ADR 0197 d2, d5–d9, d13; ADR 0172 d7 and Amendment E; ADR 0155; research
03 §6.2; research 07 §3.6; for W4 and W5 ADR 0201.

**ADR amendments owed at each wave's close (scribe):**
- W1 → 0197 note (snapshot, suspension status). *Written 2026-12-23, with notes on 0156 and 0188.*
- W2 → 0095, 0188 notes (locales per organization). *Written 2026-12-23, "built, database checks pending"; the reasons are
  in ADR 0202, Proposed.*
- W2b → 0164 note (notification address per organization), 0165 note (origin and mail identity per organization).
- W3 → 0197 d13 note (the ceiling built), 0187 d6 note. *Written 2026-12-23, "built, database checks pending".*
- W4 → ADR 0201 accepted, and its amendments of 0197 d5, d9, 0172 d7 and M18 W3 ruling (h); 0178, 0162, 0188 notes (seeded per
  organization).
- W5 → 0172 note (Turnstile hostname per organization).

## 7. Acceptance criteria

"The suite" means the wave's paired tests plus the affected suites (WORKFLOW, narrowed 2026-12-11), and `pnpm ci:local`
at the milestone's close. Test organizations have ids ≥ 3 and a test marker (ADR 0151).

### Milestone-wide

- **M-1 (Lemnaria unchanged).** Lemnaria's full e2e suite is green against M23's dev database with no spec edited
  except to pass an organization. Lemnaria's notification address, links, Turnstile hostname, phone, prices and
  languages are byte-identical before and after (asserted by named tests, not by reading).
- **M-2 (one transaction).** For any injected failure at any statement of the provisioning transaction (property over
  the statement index, fake and Neon), no row of that organization exists in any table afterwards, and the sign-up row
  is not consumed.
- **M-3 (no leak).** The census of §5.6 lists every read of `LEAD_NOTIFICATION_ADDRESS`, `LEMNARIA_PUBLIC_ORIGIN`,
  `SHOP_PHONE_E164` and the Turnstile hostname, and every caller of `createMailSender`, `readPublicOrigin` and the
  phone's helpers; a planted new read or caller fails it. For a contact submission, a verification mail, **a staff
  digest** and a share link created on organization A's host, the recipient, every link's origin and the From display name
  are A's, never Lemnaria's (web tests with two mapped hosts).
- **M-4 (provisioning confined).** A census test fails if any file other than the provisioning store reads
  `PROVISIONING_DATABASE_URL` (M20's invitation acceptance is a method of that store, not a second importer), and if `app_designs`' grant set includes `role` (privilege test).
- **M-5 (no BYPASSRLS).** `app_provisioning` has `rolbypassrls`, `rolsuper` and `rolcreaterole` false and owns no
  table (privilege test, on M23's databases).

### W1 The host gate

- **W1-1** With the snapshot loaded, 10,000 requests with distinct random hosts cause zero directory queries within one
  refresh interval (counted on the fake and on Neon). A refresh is one query, whatever the number of hosts asked. A host
  added by SQL resolves within the interval, without a restart. The interval and the deadline are named constants and
  are quoted. A directory that never answers holds no request longer than the deadline.
- **W1-2** The census fails on a planted page, layout, not-found or route that neither resolves the organization nor is
  allowlisted. The allowlist names each entry's reason, and an entry that no longer matches a file fails too.
- **W1-3** After `0056`, inserting an `organization_domains` host with a space, `/`, `@`, a non-ASCII letter or a newline
  is refused, and so is an `organizations.id` of 0 or −1 and a second canonical host for one organization. (`0036`
  already refuses upper case, a port and a trailing dot.) `0056` re-applies as a no-op; the unattended screen's verdict is
  asserted.
- **W1-4** Under the `host` source, every request to a suspended organization, page or API, answers `503` with
  `X-Robots-Tag: noindex` from the proxy. If the proxy's check is skipped or late, a route handler still answers `503`,
  a page still fails without showing content, and nothing is written. Its cron work still runs. Reactivating restores
  it within the refresh interval. Suspension is never served as the fallback organization.
- **W1-6** Moved to W4 on 2026-12-23; the ID is kept there.
- **W1-5** With `TRUSTED_HOST_SOURCE=host` and no fallback (test configuration), an unmapped host is `404` from the
  proxy and from a route handler; `/api/cron/*` still authenticates by `cron-auth.ts` and is not refused by the host
  check. (The cron half and the proxy half are built since M18 W7 and W3; W1 keeps them green.)
- **W1-7** A client's `x-forwarded-host` changes no response header, on any page path.

### W2 Settings and languages

- **W2-1** `organization_settings` is enabled, forced and has exactly M18's canonical policy (catalogue query). F-1's
  two-organization case passes on the fake and on Neon.
- **W2-2** For an organization offering `{ru}` only, every page path under `/ro/` answers `307` to the same path under
  `/ru/`, with the same query. The test compares **parsed parameters**, repeated ones included, because the query is
  serialized again. `/` ends on `/ru` whatever the browser prefers, in a bounded number of redirects. For `{ro,ru}`, both
  serve. Each of the three switchers lists exactly the organization's locales (property over non-empty subsets of
  `routing.locales`). With the settings unreadable, `/ro/` is served and nothing redirects or answers `404`.
- **W2-3** An account whose stored locale its organization no longer offers receives mail in the default locale; its
  design opens.
- **W2-5** No Romanian or Russian message key changes for Lemnaria's rendered text (a snapshot of every rendered
  string that carried "Lemnaria" is identical under organization 2), **with a published override of one of the 22 keys in
  place**. Under another organization none of those strings holds "Lemnaria".
- **W2-6** The table refuses an empty `locales` and a `default_locale` outside it.
- **W2-7** A backup and restore of one organization brings its settings back, and touches no other organization's.

### W2b Mail per organization

- **W2-4 (blocker; the ID is kept).** A contact submission on organization A's host is mailed to A's notification
  address. With A's address null and its `uses_deployment_notification_address` false, the submission is stored and **no
  mail is sent**, and that is logged; it never falls back to `LEAD_NOTIFICATION_ADDRESS`. Only a row with the flag true
  uses the deployment's address.
- **W2b-1 (blocker).** The digest of a second manufacturer row, active, suspended or without a host, goes to its own
  address with links on its own canonical host, or is not sent. Lemnaria's inbox receives only Lemnaria's digest.
- **W2b-2** Every link in every mail of organization A has A's canonical origin and a locale A serves. With no canonical
  row and no deployment flag, the mail is not sent rather than sent with another organization's link.
- **W2b-3** A display name holding a line break, a quote, a comma, `<` or a non-Latin letter adds no header and no second
  recipient (property).
- **W2b-4** Lemnaria's mail is byte-identical on the wire, From and Reply-To included.
- **W2b-5** One organization's digest that hangs does not stop the others' within the route's `maxDuration`.

### W3 Platform ceiling

- **W3-1** `platform_rate_limit_counters` has no `organization_id` and no policy, and is in W9-4's allowlist. The
  static check still fails a planted unlisted table.
- **W3-2** The ceiling counts across organizations: hits on organizations A and B for one network add up in one
  platform bucket, while each organization's own bucket stays separate (property, fake and Neon).
- **W3-3** The sixth sign-up from one network in a day is refused with the existing `429` shape, and so is the fourth
  for one e-mail. Availability and verify are limited by their own figures.
- **W3-4** With the mail ceiling reached, account mail in every organization is refused and logged, and nothing is
  queued twice.
- **W3-5** The prune deletes expired platform rows and no unexpired one, with non-zero owner counts before and after.

### W4 Provisioning

- **W4-1** After `provisionOrganization`, under the new id and as owner, the tables hold:
  - exactly one `organizations` row (kind `manufacturer`, status `active`, not the fallback);
  - one canonical `organization_domains` row `<slug>.<TENANT_APEX>`;
  - one `accounts` row with role `administrator` and `email_verified_at` set;
  - one `organization_settings` row;
  - one row in each of the five singletons and one `translationVersion001` row, with the migrations' literal values;
  - one `price_book_versions` row (sequence 1, the template book, published by the administrator) with the draft's
    `base_version_id` pointed at it.
  Every row carries the new id. Non-zero counts are asserted first.
- **W4-2** Every other organization's rows, Lemnaria's included, are byte-identical before and after (planted rows for
  a second test organization; Lemnaria compared by count and by checksum of its singletons).
- **W4-3** Under `app_provisioning`: reading, updating or deleting any tenant table is refused **for lack of a grant**
  (`42501`, "permission denied"), whatever the context. An insert into any guarded table for
  an **existing** organization, under its own context, is refused by the database guard (`P0001`), Lemnaria included. An
  insert into a tenant table for an organization created in the same transaction, under another context or none, is
  refused by row security (`42501`, "row-level security"; the nine guarded tables that have it, not `organization_domains`). The test tells the three apart by code and message. (The guard runs first, so row
  security can only be seen on a new organization.)
- **W4-4** The same link submitted twice at the same time provisions once, and both requests answer the redirect; with
  two different passwords, the administrator's hash is exactly one of the two. A live
  row whose slug or host already exists answers "taken" and stays unconsumed.
- **W4-6 (was W1-6).** Across two processes sharing one database (two directory instances in one test, or two
  `next start` servers in e2e): an organization provisioned through process A resolves on process B on the first
  request, in the proxy and in a page, through the miss path of §5.4 step 3. On B, `abc.other.<TENANT_APEX>`, a label
  that is no subdomain shape and a host outside the apex cost no query.
- **W4-7** A commit whose reply is dropped answers success to its own visitor. A transaction that did not commit answers
  "try again". Neither answers "taken" (ADR 0201 d4).
- **W4-8** A consumed row holds no e-mail, and the table refuses one that does; the table has no password column. `app_designs` cannot read
  those columns or the token hash. The prune deletes expired rows and consumed rows past their days, and no live one.
- **W4-5** The new organization's configurator prices a kitchen from the template book on its own host
  (`readActivePriceBook` answers `active`, not `NO_PRICE_BOOK`).

#### W4: what the reviews of the early parts require of the wiring (2026-12-23)

Recommended, built on, owner has not ruled. The early parts (`a9af0924` to `61b54249`: the statements, the sign-up and
provisioning stores with fakes, and one contract both stores must meet) are built, QA'd, reviewed and **unwired**;
migrations `0056` to `0060` are applied on the test database only. *Update, 2026-12-23:* the reviews' code findings are fixed in `ded48663` [git: commit
subject; the list is the coordinator's]: the settlement order in `settleLink`, one builder that ends in the consume, the
live predicate in each copy, the process and table row rules, reduced causes, and the stores' host checks. *Update, 2026-12-24:* `0059` is written and
applied on the test database (`37942d45`), and the sign-up store on Neon is built and unwired. *Update, 2026-12-25:* the
role, the guard `0060` and the provisioning store on Neon are built, reviewed and pass on the test database (`3fe0445c`),
unwired. **Still not done:** connecting the stores, the host miss path and the prune's nightly caller and alert. QA's lists
are copied here from reports that sit in a folder that can be cleared. Their mutation sweep ran: 409 faults, 362 killed, 11
equivalent, 36 holes closed (`911d152e`).
- **Migration `0059`, `organization_signups`.** It must hold, as table checks and keys (the fakes enforce them from
  `sign-up-row-rules.ts`, which a test compares with the migrations' own checks; the table must say the same):
  - `id` the primary key; `token_hash` unique and `^[0-9a-f]{64}$`; `expires_at not null`, so that an unconsumed row can
    never be neither live nor deletable;
  - at most one unconsumed row per slug (a partial unique index);
  - a two-way check: a consumed row has `organization_id` and neither `email` nor `email_normal_form`; an unconsumed row
    has both and no organization;
  - slug 3 to 40 characters, no `--` at positions 3 and 4, besides the organizations table's own shape
    `^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$`. *Ruled by the coordinator, 2026-12-23:* reserved names are **not** refused by
    the table. The list is the domain's and changes; a copy in a frozen migration would drift. The hold refuses them
    before any statement, and nothing in the database backs that;
  - each language named once, which the settings table does not check and its reader does (QA, 2026-12-23);
  - **no `password_hash` column and no check for one** (Q15), and neither role holds a grant naming one on this table
    (ADR 0201 d2 and d6 are read with its Q15 note);
  - every check of the target tables that a copied value meets, as strict as the target: display name 1 to 120
    characters; e-mail and its normal form 3 to 254 (the e-mail becomes the notification address, also 3 to 254);
    default language `^[a-z]{2}(-[a-z]{2})?$`; languages 1 to 8, each two letters
    (`organization_settings_locales_shape` refuses `ro-md`, no null element, and the default must be among them);
  - lengths in characters, as `char_length`; a JavaScript `.length` counts UTF-16 units and is wrong outside the basic
    plane. The retention of a consumed row is counted in hours (`interval '1 hour'`), not in a calendar day.
  - Types QA pinned: `locales text[]`, `expires_at timestamptz`, `consumed_at timestamptz`, `organization_id bigint`
    nullable. If row security is enabled on it, policies must allow the role's `SELECT` and its `FOR UPDATE`.
- **The role `app_provisioning`:** `NOBYPASSRLS`, `NOINHERIT`, no memberships, owns nothing. A test connects **as the
  role itself** and reads these facts. Exactly one module reads its variable (a census). `PROVISIONING_DATABASE_URL`
  connects as exactly `app_provisioning` (ADR 0201 d1), and **every host Lemnaria serves under the apex is in
  `organization_domains` before the variable is set** (d5). The Neon store settles through `settleLink` and never builds
  a `SignUpState` itself.
- **The Neon provisioning store** (Q15's reviews, 2026-12-23): it calls `requirePasswordHashShape` first, before
  `allocateOrganizationId()` and outside the settlement's `try`, so a malformed hash rejects and is never settled as "try
  again". It surfaces and logs only `reducedCauseOf` of a driver error: a check violation's detail on `accounts` holds
  the bound hash and the e-mail. It also gives a read of a link's state by token hash, as `app_provisioning`, so the
  verify route knows a link is live, and its address, before it hashes anything.
- **The guard trigger** compares by transaction id, not `created_at = now()`: see the dated note on ADR 0201's
  *Alternatives considered*.
- **Settlement of a link ("taken" or "try again"):** the directory is read **live**, not from the snapshot, and **before**
  the sign-up row. The provisioning role cannot read `organization_domains` (ADR 0201 d2 grants it `SELECT (id,
  created_at)` on `organizations` only), so the settlement is handed the ordinary directory, or the grants change.
- **Gaps QA found that the ADR leaves open** [QA reports, copied]: a hold whose reply is lost reads as "already held" for
  the visitor's own name, because `app_designs` cannot read `id` or `token_hash` back (an idempotent insert keyed by the
  id with `SELECT (id)` would need a grant the ADR does not give); a copy step asks for a live row again, but only the guard aborts
  the batch; `published_by_account_id` and `base_version_id` have no foreign
  key, so the database will not catch a wrong value or order there; `power(0, -1)` as the abort and the CTE's `FOR UPDATE`
  not being folded away are for P6 to show (`as materialized` is a cheap way to remove the question). The template book
  names two real hardware brands, Hettich and Blum, as tier names (Q5, ruled 2026-12-23: the owner accepts the book).
- **Operations.** The nightly prune's failure must **alert**. ADR 0201 d6's "about 48 hours" for an unconfirmed sign-up's
  personal data (line 200) holds only while the prune runs. Deleted rows stay in the database's point-in-time history, and
  **the privacy text must say so.**

#### W4: conditions before the Neon provisioning store is connected (2026-12-24)

From the adversarial tests and the logic and security reviews of the store and of `0060`. Recommended; the owner has not
ruled. The store is built and unwired.

- **One pair of variables, one database.** `DATABASE_URL` (the live directory) and `PROVISIONING_DATABASE_URL` (the store)
  must reach the same database, checked when the store is connected: otherwise a slug taken in one is free in the other. The
  store itself refuses any role but `app_provisioning` before it sends a batch.
- **Every host Lemnaria serves is in `organization_domains` first**, and `0060` is applied first (ADR 0201 d5).
- **Someone hears a failure.** The caller passes `onAttemptFailure`, which logs synchronously and feeds an alert, and logs a
  rejected `readLink` or `provisionOrganization` itself. A link for the platform's own host that reaches provisioning is
  logged too: the hold should have refused it.
- **Time limits.** No read and no batch has a deadline. The attempt and the settlement get separate ones: one shared limit
  could cut off the settlement after a commit.
- **Limit attempts before the password is hashed.** Each submit of a live link draws an id and may send a batch.
- **Web tests use a store that can fail.** The in-memory store never rejects and has no `onAttemptFailure`, so the routes'
  failure paths need fault injection or a rejecting stand-in.
- **The routes:** only a `POST` provisions, a `GET` may at most read the link; "go to login" creates no session; the route
  hashes the token itself and never takes a hash from the client.
- **One module imports the store.** The census that today expects none gets that one entry, and one by the name
  `NeonProvisioningStore`, because a re-export from the package's index hides an importer from it. The role check sits in the
  id draw, so **a second path that sends such a batch without that draw (M20's invitations) needs its own check**; consider
  requiring `session_user` as well.
- `NeonLiveNameDirectory` opens its connection when it is constructed and throws there without `DATABASE_URL`; the store
  opens on first use.

### W5 Sign-up surface

- **W5-1** (The pure shape and reserved rules are asserted with `4cb7473e`.) The endpoint and the submit answer `taken`
  for an existing slug, an unexpired sign-up's slug and an existing host; `available` for the slug of an **expired**
  sign-up; and `reserved` when `<slug>.<TENANT_APEX>` is `PLATFORM_SIGNUP_HOST`. Every explicit DNS name of the apex zone
  answers `reserved`.
  - *2026-12-23:* the pure half is met (shape and reserved words; `4cb7473e` to `2f3d585e`; [coord, relayed]
    `Tests 281 passed (281)`, command in [`STATUS.md`](../STATUS.md)'s M23 row). The `taken` half is **open**.
- **W5-2** The sign-up routes answer `404` on any host other than `PLATFORM_SIGNUP_HOST`, and every other path on that
  host answers `404`, an unknown path under `/ro/signup/` included. With the variable absent, sign-up is off everywhere.
  Rendering the sign-up page, the inbox page and the verify outcome makes **zero directory calls** and reads
  no overlay (counted on the fake directory and store), and
  its page reads count in the platform table only.
- **W5-3** Submit with a valid Turnstile answer stores one sign-up row and queues one mail whose link's origin is
  `https://<PLATFORM_SIGNUP_HOST>`. The answer is identical whether or not the e-mail already has a pending sign-up or
  an account anywhere.
- **W5-4** Verify:
  - provisions;
  - answers `303` to `https://<slug>.<TENANT_APEX>/<default_locale>/account/login`, with no token or e-mail in the URL;
  - a later replay answers the same `303`, and the expired-link page once the row is pruned;
  - an expired token provisions nothing.
- **W5-5** On the new host, the administrator signs in (Turnstile's expected hostname is that host), reaches
  `/staff/kitchens`, and a session cookie from Lemnaria's host is anonymous there (ADR 0197 d4).
- **W5-6** Visual: the sign-up form, the inbox page and the verify outcome at 390×844, captured.

#### W5: what the reviews of the early parts require of the wiring (2026-12-23)

Recommended, built on, owner has not ruled. The early parts (`81db25c4`, `61b54249`: the form's rules `judgeSignUp` and the
availability rules `judgeSignUpAvailability`) are built, QA'd, reviewed and **unwired**. *Update, 2026-12-23:* the
reviews' code findings are fixed in `f08cd72d` [git: commit subject; the list is the coordinator's]: the form loads
nothing from `lib/server`, `readTenantApex` takes at least two labels and at most 189 characters
(`platform-host-variables.ts:27-28,42-45`, [src]), and the hold is asked before the directory. The verification mail
builder is built and unwired (`51afaadb`, `signup-verification-mail.ts`). **Still not done:** the routes, the verify
page, the ceilings' wiring and the Turnstile hostname.
- **Submit, in this order.** The check for a person (Turnstile), the ceilings and a body size cap first. Then
  `judgeSignUp` and the availability rules run again on the server, whatever the
  form said.
- **Availability** asks "is the name held" (the sign-up table) before the live directory.
- **Past the per-address ceiling** the answer is "too many attempts" with the wait (`429`; owner, 2026-12-26, relayed)
  and nothing is held or sent.
- **The mail** goes out as the platform's own identity, with no typed company name in it (a stranger's text must not
  reach a subject or a sender name).
- **`TENANT_APEX`.** A missing apex, or one with a single label, is refused where the variable is read.
- **Errors** carry reduced causes only: a code, never a value, an address or a driver message.
- **Verify** follows the repository's own token pattern: the token travels in the URL **fragment**, the page posts it,
  a GET never provisions, and the page is served with `no-referrer`. Mail scanners open links; a GET that provisions
  would confirm an address nobody confirmed. Rate limit per network. The pattern exists for the account tokens
  (`apps/web/src/account/fragment-token.ts`, the `verify-email` and `reset-password` pages) [src].
- **Password.** Q15 (§9), ruled yes on 2026-12-23, moves the password to the confirmation step: the form takes none.
  The storage code follows it. **Owed in W5** (Q15's security review, 2026-12-23; recommended, owner has not ruled):
  - **Verify, in this order:** cross-site refusal and JSON only; a body cap; the per-network limit and the platform
    ceiling; the token's shape; the read of the link's state. A link that is not live is answered from that read, with
    nothing judged or hashed: otherwise any made-up token costs an argon2id hash and a breach call. Then the password
    rules against the row's address, and the breach check (`isBreachedPassword` takes an organization, and none exists
    yet: it needs a platform bucket); a refusal consumes nothing. Then the hash, from `hashPassword` only, because the
    storage gate checks the shape and not the cost. Then `provisionOrganization`.
  - The page posts only when the visitor submits, never on load. Its model is the `reset-password` page.
  - A submit that finds the link consumed, or whose reply was lost, is never told that its password was saved. The login
    it leads to offers the reset.
  - The owner's rulings Q16 (the link lives 24 hours) and Q17 (the terms are accepted here, §9). The accepted version is
    checked against the one the page showed, before the hash; a refusal consumes nothing.
- **Owed in W5, from `0059`'s reviews (2026-12-24; recommended, owner has not ruled):**
  - The sign-up action runs `judgeSignUp` on the server before `holdName`. The storage rules do not know the mail header
    rule (`isUsableMailDisplayName`), so without it a name with a line break or a direction mark reaches the sender name.
  - Limits per network and per address before a name is held or a mail sent. The table cannot count an address: the
    application role may not read it.
  - `PublicSignUpStore.pruneExpired` gets a caller in the nightly prune. Nothing calls it yet, and the 48 hours an
    unconfirmed address is kept, and the 168 hours of a consumed row, hold only from then on.
  - The token has at least 128 bits from a secure generator; the table keeps an unsalted hash of it.
- **What the caller of the verification mail must do** (`buildSignUpVerificationMail`, `51afaadb`; recommended, owner has
  not ruled):
  - The link is `https://<signUpHost>/<locale>/signup/verify#t=<token>`, the form the account pages read [src,
    `signup-verification-mail.ts:78`]. An earlier note of this plan said `#token=`; it is `#t=`.
  - Pass the catalogue of the **words' own language**. The builder maps the locale itself, but the words are the
    caller's. Until Russian words exist [coord, relayed], a Russian sign-up gets the Romanian mail, because Romanian words
    under `ru` would say the wrong hours.
  - Make the **idempotency key** (the builder returns the message and the addressing, no key).
  - A sign-up host that is loopback (`localhost`, `*.localhost`) or has one label **gives no mail**: the builder throws
    `SignUpVerificationMailError("signUpHost")` (`:129-137`). The variable reader still accepts a one-label sign-up host
    (`platform-host-variables.ts:38-41`), so the caller must expect the throw.
  - Decision (coordinator, after the security re-check, 2026-12-23; recommended, owner has not ruled): the mail shows
    **nothing the visitor typed except the recipient**, the chosen address included. The confirmation page shows the
    address instead (a W5 requirement). Done in `b03a5b34`: the builder takes no
    organization host.
- **Verify, further guarantees** (security re-check): the sign-up is found **only by the token's hash**, and no request
  parameter names a row; the go-to-login host is checked as a plain stored host before the redirect.
- **Submit, a further guarantee:** the hold is sent once and never retried when its reply is lost.
- **Security re-check:** it closed all its code findings (1 to 5, 10 and 11); nothing of medium or higher is open
  [coord, relayed; the report was not read by the scribe]. Findings 6 to 9 stay as the W5 and guard requirements here.

### W6 Platform command and close

- **W6-1** `platform:org suspend` refuses the fallback organization, because a deployment without a host source would then
  serve nobody. It also refuses a database the declared environment does not reach (ADR 0169) and prints the
  reached database's name. Suspending, then reactivating, changes only `status`.
- **W6-2** The two-organization e2e passes, and Lemnaria's suite is unchanged (M-1).
- **W6-3** The test audit at close (`skills/lemnaria-test-audit/SKILL.md`).

## 8. QA focus per wave

- **W1:** a host that misses the snapshot but still costs a query (case, port, IDN, trailing dot); a route the census
  allowlists without a reason; a suspended organization that still accepts a lead; a deadline that leaves a request
  hanging. The wave plan lists the counterexamples by slice.
- **W2:** a locale redirect that loops or drops the query; a settings outage that becomes a `404`; a cache that answers
  B's settings to A; an override of a "Lemnaria" key that reverts.
- **W2b:** a mail path that still reads `LEAD_NOTIFICATION_ADDRESS` or `LEMNARIA_PUBLIC_ORIGIN` for another organization;
  a suspended manufacturer's digest in Lemnaria's inbox; a header made from a company name.
- **W3:** a ceiling counted per organization by mistake (spending A's then B's lets the client through); a refused mail
  still marked sent.
- **W4:** a seed statement that lands under the wrong context (it must fail `WITH CHECK`, not write to 2); a partial
  organization after an injected failure; a grant wider than the asserted set; a price-book version or a host written
  into Lemnaria by the provisioning role; the double submit; a lost reply that says "taken".
- **W5:** an enumeration oracle (the answer, its timing or the mail differs for an existing e-mail); a link built from
  the request host; Turnstile still pinned to Lemnaria's host; a sign-up page reachable on a tenant host.
- **W6:** a command that runs against the wrong database.

## 9. Owner questions (recorded with the recommendation)

**2026-12-23:** the recommendations below are *recommended, built on, owner has not ruled*, by the owner's instruction,
relayed, to continue without waiting for approvals. ADR 0201 stayed Proposed until the owner accepted it
later on 2026-12-23. Nothing is applied or deployed.

The *Blocks* column names the first wave that needs the answer. Only Q1 and Q13 touch W1, and Q1's recommendation is the
default.

| # | Question | Recommendation | Blocks |
| --- | --- | --- | --- |
| Q1 | Which databases does M23 use? | **Changed 2026-12-23: a new, empty `lemn_conf_m23_test` on the staging project. Ruled yes by the owner ("Yes, create it") and created, both relayed by the M18 session.** M18 needs its own until its merge is archived, and a ledger ahead of its checkout stops its suites. *Before:* keep M18's `lemn_conf_m18_test` and `lemn_conf_m18_dev` as the platform databases for M23 to M22, with the narrowed allowlist and CI guard. Free, and keeps the shared staging test database untouched (backlog 320) | W1 (with E2; the recommendation is the default) |
| Q2 | Where does sign-up live: a host of its own that resolves no organization, or organization 1's host? | A host of its own (`PLATFORM_SIGNUP_HOST`, e.g. `signup.sirbu.xyz`), so sign-up does not depend on the consumer organization's settings, limits or overlay, and the apex stays free for the marketing site (OD-5) | W5 |
| Q3 | Is a command-line platform administration (suspend, reactivate, expire sign-ups) enough for the tester launch? | Yes. A web super-admin needs MFA and a separate host (ADR 0197 d5, backlog 342), which G2 requires anyway, before the first outside organization goes live | W6 |
| Q4 | Does production turn the fallback off in M23? | No. Production serves only Lemnaria until G2, so it keeps the fallback. The `sirbu.xyz` deployment runs with `TRUSTED_HOST_SOURCE=host`, no fallback, and Lemnaria's test host mapped | The first deployment with `TRUSTED_HOST_SOURCE`, after W1 |
| Q5 | What does a new organization start with? | **Ruled 2026-12-23** (the owner, "Yes, use the sample", relayed; told that the figures are invented except the sink cover, 200 lei, and the dish rack, 400 lei, which are their approximate shop prices). Prices: the platform template (`SAMPLE_PRICE_BOOK`), published as its version 1. Never a copy of Lemnaria's book, which would hand Lemnaria's prices to a competitor. Lemnaria's own version 1 is seeded from the same constant. Presets: none (M20 W3 adds the empty state). Kitchen defaults and availability: the migrations' empty seeds (everything offered) | W4 |
| Q6 | The O1 mockup asks for country, currency, service area and "14 days free". Keep them? (Asked with the picture, `platform/Main.dc.html`, per WORKFLOW's 2026-12-06 rule.) | Trim all four for L2. Currency is fixed at MDL (ADR 0175) until backlog 346; service area belongs to the marketplace (P5); there is no trial before billing (L5). Keep name, subdomain, languages, e-mail and the terms checkbox (the password moved to the confirmation, Q15) | W5 (asked with the picture) |
| Q7 | The ceiling figures | Sign-up 5 per network and 3 per e-mail a day; availability 60 per network an hour; mail 10× the per-organization figure. Revisit after the first testers | W3 |
| Q8 | The privacy notice names no controller; it prints the brand. What do other organizations show? | Until G2's texts exist, the privacy-notice page and the consent checkbox on other organizations show a placeholder version that names the organization, and a dated note records it for G2. The launch gate (`gate:launch-placeholders`) checks only the shop phone today and knows no organization, so it cannot hold this | W2 (the privacy page), W5 (the checkbox) |
| Q9 | May a pending sign-up's slug be reused after 24 hours? | Yes. The next submit for that name removes the expired row (§5.3); the reserved list keeps platform words | W4 |
| Q10 | Accept ADR 0201, which would amend ADR 0197 d5, d9 and ADR 0172 d7? What it asks the owner to accept is in its decision 5, *What remains* | **Accepted 2026-12-23** ("Accept ADR 0201", relayed; *What remains* was not described to them). It needs no `BYPASSRLS`, keeps `app_designs` unable to write `role`, and is the only way open sign-up (OD-15) can create an administrator | W4 |
| Q11 | Refuse any subdomain that contains `lemnaria` (brand lookalikes such as `lemnaria-shop`)? Low priority | Yes, in W5, once the production brand is settled. Exact matching is in code now | Nothing before W5 |
| Q12 (answered and built 2026-12-26, relayed) | What does a visitor see on a suspended organization's address? W1 answers an empty `503` | A short neutral page, with no reason given. Built in the language of the address (Romanian for one that names none), since the settings of a suspended organization are not read. Asked with a picture before W6, when the owner first gets a way to suspend | W6 |
| Q13 | May W1 put a 5 s limit on the organization lookup in production too? Without a host source, a request whose lookup takes longer fails where today it waits (W1 plan D7; the one exception to M-1, during a database outage only) | Yes. Otherwise a silent database holds requests with no limit | W1 |
| Q14 (added 2026-12-23, from W1's build) | During a full directory outage, text-only pages show Lemnaria's own texts on every address (the request config falls back to the deploy's files, ADR 0188 D3 step 4). Must other organizations' hosts show an error instead? | Yes (coordinator's recommendation, 2026-12-23): in an outage only Lemnaria's own configured address keeps the texts; every other address shows a neutral error. Not built. Not ruled | Serving a second organization |
| Q15 (added 2026-12-23, from the reviews of W4's and W5's early parts) | Is the password chosen at the confirmation step and not at sign-up? As §5.3 is written, the form takes the password with the e-mail. Someone can then sign up with another person's address and their own password. If that person clicks the link, the stranger holds an administrator account under an address that is now confirmed | **Ruled yes** (the owner, 2026-12-23, "Yes, at confirmation", relayed by the M18 session). The sign-up row then holds no password hash, the mail link leads to a page where the confirmed address's owner chooses the password, and the provisioning transaction takes the hash from that step. It changes §5.3 steps 1, 3 and 4, ADR 0201 d6's column list, and 0059's checks | W4 (the table's columns) and W5 (the form and the verify page) |
| Q16 (added 2026-12-23, from Q15's security review) | How long is the confirmation link valid, now that it sets an administrator's password? ADR 0172 gives a password-reset link 30 minutes | **Ruled 2026-12-23: 24 hours** (the owner, "yes to all three", relayed by the M18 session; told that whoever opens it first sets the password and gets the account) | W5 |
| Q17 (added 2026-12-23, from Q15's security review) | Where are the terms accepted? On the sign-up form, a stranger who types someone else's address accepts them for that person | **Ruled 2026-12-23: at the confirmation** (the owner, "yes to all three", relayed by the M18 session). The checkbox leaves the sign-up form. The accepted version is an input of provisioning, like the password hash, and leaves the sign-up row, its grants and `0059` | W4 (the table's columns) and W5 |

## 10. Risks

| Risk | Mitigation |
| --- | --- |
| The provisioning role widens what an injection in the public app can reach | One module, bound parameters only, no `UPDATE` or `DELETE` on a tenant table, no `BYPASSRLS`, and the database guard that refuses existing organizations (ADR 0201 d5, W4-3); census M-4; security review on W4 and W5 |
| A value of Lemnaria's reaches another organization | §5.6's census (M-3), W2-4's blocker test, two-host web tests |
| A partly created organization | One transaction (M-2); verify-first means nothing exists before it |
| Sign-up abuse | Turnstile, the platform ceiling, the suspend command, expiry; Cloudflare in front (owner, OD-15) |
| A new organization takes over a Lemnaria host that nobody mapped | Lemnaria's hosts are mapped before `PROVISIONING_DATABASE_URL` is set (E3); the primary key then refuses |
| Lemnaria's inbox receives another manufacturer's digest | W2b closes before W4 writes a second manufacturer row (W2b-1) |
| A settings outage makes shops unreachable | Unreadable settings enforce nothing (§5.2, W2-2) |
| A new host does not resolve right after creation (snapshot lag across processes and module copies) | The bounded miss path for hosts one label under `TENANT_APEX` (§5.4 step 3, W4-6). `invalidate` is only an optimization |
| Turning the fallback off strands Lemnaria's hosts | W1's runbook maps them first; production keeps the fallback (Q4) |
| M21/M22 migrations collide with M23's numbers | Numbers re-assigned at each branch cut; the shared notes folder records the claims |

## 11. Verification and close

The coordinator runs the wave's tests at each close and quotes them. `pnpm ci:local` runs at the milestone's end.
- The test audit (`skills/lemnaria-test-audit/SKILL.md`).
- A browser pass of sign-up through first price on `sirbu.xyz` (owner-provided deployment, E4), captured at 390×844.
- STATUS, the roadmap's L2 row and the archive updated by the scribe.
- ADR 0201 accepted, with its probes P0 to P8 quoted.
