# M23 — Organization sign-up and onboarding (launch step L2)

> **STATUS: PLANNED — 2026-12-12.** Nothing built, no branch. Entry gates in §4: M18 merged and its §5.4 applied.
> Program: [`../PLATFORM_ROADMAP.md`](../PLATFORM_ROADMAP.md) §0, row L2. Governing records:
> [ADR 0197](../decisions/0197-the-platform-is-one-shared-schema-of-organizations-isolated-by-row-level-security-org-1-is-the-consumer-platform-and-lemnaria-is-its-own-organization.md)
> (Accepted) and [ADR 0172](../decisions/0172-a-client-account-is-an-e-mail-and-an-argon2id-password-a-session-is-a-hashed-host-only-cookie-a-role-is-a-named-set-of-capabilities-and-a-claimed-design-opens-on-any-device.md);
> **this plan proposes amending ADR 0197 d5 and ADR 0172 d7** (§5.0). That ADR is owed before W4 is dispatched. Every
> wave follows [`../WORKFLOW.md`](../WORKFLOW.md); QA gates review. Next milestone: [M20](M20-organization-admin.md).

**Evidence tiers.** **[owner]** the owner, 2026-12-11, relayed by the coordinator (roadmap §0, §6). **[src]** read in
this tree at `35c64aa5` (M18 W3 closed on `m18-multi-tenant-foundation`). **[doc]** a dated record or research report.
**[inf]** the architect's reasoning, with what would falsify it.

**Numbers are provisional.** Migration numbers start at `0056`, after M18's last (`0055`, M18 §5.1). The L4/L5 plans
(M21, M22, on `claude/payments-premium-l4-l5-775efe`) may add migrations too. Re-number at M23's branch cut. ADRs this
plan owes are named "ADR owed"; numbers from 0201 up, given when written (0199 is the phone cabinet sheet, 0200 is the payment port).

## 1. Goal

A manufacturer visits the platform's sign-up page and gets a working configurator on `slug.sirbu.xyz`. They enter the
company name, the subdomain, their e-mail and a password, and tick which of the platform's languages their customers
see. They confirm the e-mail. **The organization, its first administrator, its subdomain and every per-organization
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
  (part of backlogs 346 and 350).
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
- An environment variable or resource removed or overwritten.
- A secret printed.
- A test that reaches an application database (ADR 0006).
- A migration on the shared test or preview database outside the merge sequence (M18 §4, backlog 320).

## 3. What exists today [src at `35c64aa5`; M18 items marked with the wave that lands them]

| Area | Today | File |
| --- | --- | --- |
| Organizations | `organizations` (identity from 3; `slug` DNS-label check; `kind`; `display_name` 1–120 characters; `status` a shape, default `'active'`; one fallback); `organization_domains` (`host` PK, lower case, no port, no trailing dot; `kind`; `verified_at`; `is_canonical`). Seeds 1 `platform` (consumer) and 2 `lemnaria` (manufacturer, fallback). `app_designs` may only `SELECT` named columns; it is never granted INSERT, UPDATE or DELETE | `packages/persistence/src/migrations/0036_create_organizations.sql` |
| Directory | `OrganizationDirectory.resolveHost(host)` answers an `Organization` (id, slug, kind, displayName, status) or `UNMAPPED_HOST`. `isStoredHostShape` is narrower than the table's checks (backlog 384). An `OrganizationId` is minted only from a directory row (M18 W3 ruling h) | `organization-directory.ts:45-110`, `neon-organization-directory.ts` |
| Executor | `ScopedExecutor(organizationId, driver)`; `openScopedExecutor(id, connectionUrl?)` opens the application connection. The first statement is `set_config('app.org_id', id, true)` | `scoped-executor.ts:82-152` |
| Resolver | `resolveRequestOrganization()`, the host source (`TRUSTED_HOST_SOURCE`; absent means the fallback), a 500-entry FIFO cache with a 30 s TTL. No route calls it yet (M18 W3 deferral; W1b and W4a onward wire it) | `apps/web/src/lib/server/organization/{request-organization,host-source,host-resolution-cache,organization-of-request}.ts` |
| Accounts | `accounts.role in ('client','operator','administrator')`, default `'client'`. **The application has no INSERT or UPDATE on `role`**, so every account it creates is a client (ADR 0172 d7). `email_verified_at` exists. Administrators are seeded by the owner per the grants runbook (promote, then end every session). Per-organization e-mail uniqueness lands in M18 W4b (`0044`) and W8a (`0048`) | `0012_create_accounts.sql:30-33,84-91`; runbook `applying-a-table-migration-and-its-application-role-grant.md:707` |
| Capabilities | 14 capabilities, `user.manage` among them, which no `apps/web` file uses | `packages/configurator-domain/src/account/capabilities.ts:8-21` |
| Registration | Client registration with Turnstile, breached-password check, argon2id hash, verification mail through the queued account mail | `apps/web/src/lib/server/account/register-account.ts`, `account-request.ts:94`, `password-hash.ts`, `queue-account-mail.ts` |
| Turnstile | siteverify's `hostname` must equal the host of `LEMNARIA_PUBLIC_ORIGIN`. **On any other host every challenge fails** | `turnstile-verification.ts:204-210` |
| Links in mail | Built from `LEMNARIA_PUBLIC_ORIGIN` through the `PublicOrigin` brand (never from a request) | `apps/web/src/lib/server/public-origin.ts` |
| Mail | One configured SMTP sender (`selectMailSender`: fake, provider or unavailable); lead notices go to `LEAD_NOTIFICATION_ADDRESS` | `mail/select-mail-sender.ts`, `mail/mail-configuration.ts:10-51` |
| Shop phone | A code constant, `SHOP_PHONE_E164` (placeholder until the launch gate) | `apps/web/src/shop/shop-phone.ts:4-26` |
| Locales | `ro`, `ru`; `localePrefix: "always"`; no `domains` | `apps/web/src/i18n/routing.ts` |
| Singletons seeded by migrations for the first shop | `csp_report_cursor` (`0009:52`), `price_book_draft` (`0024:62`), `catalogue_availability_head` (`0025:76`), `kitchen_defaults` (`0029:68`), `translation_versions` row `'translationVersion001'` (`0034:76`), `translation_draft` (`0035:56`). Their keys become per organization in M18 W8a (`0049`, `0050`, `0053`) | migrations |
| Price-book seed | `seedPriceBookStatement` publishes version 1 only when no version exists and the publisher account exists, then points the draft at it; the owner-run `seed-price-book.ts` passes `SAMPLE_PRICE_BOOK`. Its whole-table `not exists` is converted in M18 W6a and checked in W8a (F-6) | `price-book-statements.ts:385-419`, `seed-price-book.ts:1-40` |
| No price book | Every way of having no book is `NO_PRICE_BOOK`; the configurator prices nothing | `apps/web/src/lib/server/active-price-book.ts:42-60` |
| Rate limits | Per organization after M18 W1b (`keyOf` digests the organization; `effectiveFigureOf` seam). No platform bucket exists | M18 §5.2 |
| Mockup | O1 sign-up: company name, subdomain with availability, country, currency, languages (Română, Русский, English), service area, terms and DPA checkbox, "14 days free" | `docs/design/mockups/platform/Main.dc.html` |

`docs/PRODUCT_REQUIREMENTS.md` predates the platform and says nothing about organizations (grep, 2026-12-12).

## 4. Entry gates and owner actions

| # | Gate | Blocks | Who |
| --- | --- | --- | --- |
| E1 | **M18 merged to main and its §5.4 applied** on every environment M23 deploys to. Seeding a second organization needs W8a's `0049`, `0050` and `0053` (singleton keys dropped). Per-organization e-mail needs W4b and `0048`. Seeds must name the organization because W9's `0055` drops the default. Policies (W8b) are what the provisioning role is checked against | Branch cut | Coordinator |
| E2 | **M23's databases.** Recommended: keep using M18's `lemn_conf_m18_test` and `lemn_conf_m18_dev` (inside `lemn-conf-v2-staging`, ADR 0054), reused as "the platform databases" with M18's narrowed `ALLOWED_TEST_DATABASE_NAMES` and CI guard (§9 Q1). Never the shared staging test database (backlog 320) | W1 | Owner |
| E3 | **The provisioning role** (§5.0): an SQL-created role (ADR 0008) `app_provisioning`, `LOGIN NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT`, with the grant set of W4's runbook section, on M23's databases first. Its connection string goes in a **new, add-only** variable `PROVISIONING_DATABASE_URL` | W4 | Owner |
| E4 | **A deployment on the test domain**: `sirbu.xyz` behind Cloudflare (OD-4, OD-15 answered). DNS: the apex or `signup.sirbu.xyz` as the sign-up host, plus a proxied wildcard `*.sirbu.xyz` with a certificate that covers it [inf: Cloudflare's Universal SSL covers the apex and first-level subdomains; the owner confirms in the dashboard]. New add-only variables on that deployment only: `TENANT_APEX=sirbu.xyz`, `PLATFORM_SIGNUP_HOST`, and, after W1, `TRUSTED_HOST_SOURCE=host` | W5's browser checks | Owner |
| E5 | **Turnstile widget hostnames** include `sirbu.xyz` and its subdomains [inf: Turnstile hostname management admits subdomains of a listed host; check Cloudflare's docs with Context7 in W0] | W5 | Owner |
| E6 | **ADR owed: the provisioning decision** (§5.0), amending ADR 0197 d5 and ADR 0172 d7, written by the scribe from this plan and accepted or amended by the owner | W4 dispatch | Owner |

## 5. Design

### 5.0 Sweep of the records this plan changes (WORKFLOW, *Sweep the decision records before deciding*)

| Record | What it says | How M23 settles it |
| --- | --- | --- |
| ADR 0197 d5 (2026-12-11, Accepted) | Creating an organization crosses organizations, so it goes "through a separate role with `BYPASSRLS` that the public application never loads"; P2 builds it | **Amended (ADR owed).** Creating an organization needs no cross-organization read or write. The organization's id is drawn first, and every tenant row is then inserted under that id's own context (§5.4), so **no `BYPASSRLS`**. Open sign-up (OD-15, owner) means the **public** Next process runs the creation, so the role is loaded by that process. It is confined to one module: the provisioning store, the only importer of `PROVISIONING_DATABASE_URL`, enforced by a census test. D5's super-admin principal and impersonation stay P2/G2 (backlog 342) |
| ADR 0172 d7 (and `0012`'s header) | The application cannot write `role`; every account it creates is a client; administrators are seeded by the owner | **Amended (ADR owed).** `app_designs` still cannot write `role`. A second, narrower role, `app_provisioning`, holds `INSERT (…, role)` on `accounts` and is used only by (a) the creation of an organization's first administrator (M23 W4) and (b) the acceptance of a staff invitation (M20 W6). It holds no `UPDATE` on `role`, so promoting an existing account stays an owner act (the runbook). **The accepted SQL-injection residual of d7 is unchanged for `app_designs`**: an injection in the public app could still reach staff access through sessions or password hashes (0172 d7), and now also through the provisioning module if that module is injectable. That module therefore takes no free text into SQL except bound parameters, which is already the statement rule |
| ADR 0197 d3 | Code finds an organization by host or by kind, never by a numeric literal | Kept. The provisioning store mints an `OrganizationId` from the id its sequence call returns (§5.4). That is a second minting point beside the directory, recorded as a dated note on M18 W3 ruling h |
| ADR 0197 d9 | Three platform tables carry no organization and no policy | **Extended, not contradicted (ADR owed, the same record).** M23 adds two platform tables: `organization_signups` (§5.3; no organization exists yet) and `platform_rate_limit_counters` (§5.5; Q7's ceiling, which ADR 0197 d13 already says must be a platform table). M18 W9-4's static check gains both in its allowlist |
| ADR 0178 (singletons), ADR 0162 (CSP ring), ADR 0188 (translation seed) | Each singleton has one row, seeded by its migration | After M18 W8a: one row **per organization**, seeded by the provisioning transaction (§5.4) |
| ADR 0175 | Prices in MDL rounded to 10 lei | Kept for every organization in M23; per-organization currency is backlog 346 |
| ADR 0114, ADR 0172 (cookies) | `__Host-` cookies, host-only | Kept. That is why §5.3 signs the administrator in on the subdomain and never hands a session across hosts |
| ADR 0155 (`CLIENT_NETWORK_SOURCE`) | Per deployment | Kept; the sign-up host counts by the same network source |

### 5.1 Hosts (W1, W5)

- **The sign-up host resolves no organization.** A new owner variable, `PLATFORM_SIGNUP_HOST` (absent: sign-up is
  off, which is production's state until G2), names one host. `proxy.ts` sends that host only to `/[locale]/signup/**`
  and `/api/signup/**`; every other path there answers `404`. Those handlers never call `resolveRequestOrganization()`,
  and the every-route census (W1) lists them as the one allowlisted exception.
- **The sign-up page has its own route group and root layout** (`app/(platform)/[locale]/signup/**`), outside
  `app/[locale]/layout.tsx`. That layout becomes organization-aware in W2 (the locale rule, the per-organization
  overlay), and with the fallback off its resolution is a `404`. The sign-up layout renders the **deployed message files
  only, with no overlay**, and offers every locale in `routing.locales`. `proxy.ts` gets a branch for the sign-up host
  that runs before the resolver: it counts page reads in the platform table (§5.5, `signup.page` per network) instead of
  the per-organization page limiter (M18 W1b), and skips the next-intl middleware's organization-dependent parts [inf:
  W0 item 3 reads the installed next-intl and Next sources to confirm a second root layout under one `[locale]` segment
  name is supported; if it is not, the sign-up routes take a non-localized path with the locale as a query parameter]. Why not organization 1's host: organization
  1 becomes the consumer product in L4, and sign-up must not depend on organization 1's settings, limits or overlay
  (§9 Q2) [inf].
- **A tenant's host** is `<slug>.<TENANT_APEX>`. Provisioning inserts it into `organization_domains` with
  `kind = 'subdomain'`, `verified_at = now()` and `is_canonical = true`. `TENANT_APEX` is a new owner variable (absent:
  provisioning refuses, so no deployment creates organizations by accident).
- **Turning the fallback off.** On the `sirbu.xyz` deployment, after W1 closes: `TRUSTED_HOST_SOURCE=host` and no
  fallback organization. Lemnaria's own hosts must then be mapped first: a W1 runbook step inserts Lemnaria's production
  and preview hosts into `organization_domains` (owner-run, attended) before any deployment turns the fallback off.
  **Production keeps the fallback in M23** (Lemnaria only; §9 Q4).
- **Cookies stay host-only.** A session made on one host never works on another. Nothing transfers it.

### 5.2 Languages per organization (W2; backlog 380)

- `organization_settings.locales` (a non-empty `text[]`, each element in `routing.locales`, checked by the writer and
  shape-checked by the table) and `default_locale` (an element of `locales`).
- **The platform's list is `routing.locales`** (`ro`, `ru` today; `en` arrives with L4). It is not a table: adding a
  language is a deploy (ADR 0188 overlays the texts; it adds no locale).
- **Enforcement on the server, in the `[locale]` layout and each route handler**, never through next-intl's `domains`
  option, because enabling `domains` makes next-intl read `x-forwarded-host` (M18 W3's source check, a tripwire).
  - A page request in a locale the organization does not offer gets a `307` to the same path in its `default_locale`.
  - The root `/` follows today's next-intl negotiation and is then corrected by the same rule.
  - The language switcher lists only the organization's locales.
  - An account or a design whose stored locale the organization later drops keeps working: its mail goes out in the
    organization's default locale, and the design opens.
- **Lemnaria's row**: `locales = {ro,ru}`, `default_locale = 'ro'`, so Lemnaria sees no change. Organization 1's row:
  `{ro,ru}`, `ro` until L4.

### 5.3 Sign-up flow (W5) — verify first, then create

1. **The form** (`/[locale]/signup` on the sign-up host): company name (1–120 characters, the `display_name` check),
   subdomain, e-mail, password, languages (at least one), and the terms and DPA checkbox (placeholder text and
   version, §2). **Trimmed from the mockup** (§9 Q6, with the picture): country, currency, service area and "14 days
   free".
2. **Subdomain rules**, a pure domain function in `packages/configurator-domain`:
   - the table's DNS-label regex, 3–40 characters;
   - not in a reserved list (`www`, `api`, `app`, `admin`, `staff`, `signup`, `mail`, `platform`, `lemnaria`, the
     locale codes, `test`, `staging`, `preview`, …);
   - not already taken by `organizations.slug`, not held by an unexpired sign-up, and not an existing
     `organization_domains` host.
   An availability endpoint answers `available | taken | reserved | invalid`. It is limited per network, because it is
   an oracle for which names exist.
3. **Submit**: Turnstile (expected hostname = `PLATFORM_SIGNUP_HOST`), the platform ceiling (§5.5), the breached-
   password check and an argon2id hash, then one `organization_signups` row:
   - id, a hash of the e-mail's normal form, the e-mail, the password hash, slug, display name, locales, default locale,
     consent version, a token hash, `expires_at` (24 h), `created_at`, `consumed_at`;
   - a partial unique index on the slug among unconsumed rows, so two sign-ups cannot hold one name;
   - a mail in the chosen default locale, linking to `https://<PLATFORM_SIGNUP_HOST>/<locale>/signup/verify?token=…`.
   The answer never says whether the e-mail already has a pending sign-up ("check your inbox", as ADR 0172's
   registration does).
4. **Verify**: the token hash is matched, unexpired and unconsumed → **the provisioning transaction (§5.4)** → the row
   is marked consumed in the same transaction → a `303` to
   `https://<slug>.<TENANT_APEX>/<default_locale>/account/login` with no token and no e-mail in the URL. The
   administrator signs in once on their own host, where the host-only session is created; the staff area opens because
   the account is an `administrator` with `email_verified_at` set.
   - A verify that loses a race for the slug answers "this address was taken; start again" and consumes nothing.
   - A replayed token answers the same neutral "this link has been used" page.
5. **Expiry**: an unconsumed row past `expires_at` frees its slug. The platform command (W6) deletes expired rows (a
   platform table, no organization).

**Why verify first** [inf]: nothing half-made exists for an unverified address (no organization, no account, no
domain), so there is no cleanup state machine. Squatting a name costs one Turnstile pass per 24 hours and is counted
by the ceiling. Rejected: create the organization as `pending` and activate it on verification, which needs a resolver
state, a cleanup job and a pending-organization page for every host.

### 5.4 Provisioning (W4; backlog 343)

**One transaction, under the new organization's own context, run by `app_provisioning`.**
1. `allocateOrganizationId()`: `select nextval(pg_get_serial_sequence('organizations', 'id'))` as its own statement.
   The answer is minted as an `OrganizationId` by the provisioning store (§5.0, d3 note). A gap after a failed
   transaction is harmless.
2. `new ScopedExecutor(id, provisioningDriver).transaction([...])`, all-or-nothing:
   - `organizations` row with the explicit id, `kind = 'manufacturer'`, `status = 'active'`, the fallback flag false;
   - `organization_domains` canonical subdomain row;
   - `accounts`: the administrator, `role = 'administrator'`, `email_verified_at = now()`, the stored password hash,
     the default locale, and the consent version;
   - `organization_settings`: locales, default locale, display name, `notification_address` = the administrator's
     e-mail;
   - **the six rows a migration seeded for the first shop**, each naming this organization: `csp_report_cursor`
     (`0009:52`), `price_book_draft` (`0024:62`), `catalogue_availability_head` (`0025:76`), `kitchen_defaults`
     (`0029:68`), `translation_versions` `'translationVersion001'` (`0034:76`) and `translation_draft` (`0035:56`), with
     the same literal values;
   - **price-book version 1 from the platform template** (`SAMPLE_PRICE_BOOK` from `@lemnaria/configurator-domain`,
     §9 Q5), published by the new administrator, with the draft's `base_version_id` pointed at it. The statement is
     `seedPriceBookStatement` after M18 W6a's conversion; it adds the organization and needs no change to its rule;
   - `organization_signups.consumed_at` set (a platform table, readable under any context).
   - **No presets** (§9 Q5): step 1 shows none, and M20 W3 owns that empty state.
3. On commit, the store answers the new `Organization`. The in-memory directory snapshot (W1) is refreshed before the
   redirect, so the new host resolves on the next request (`invalidate` on this process; other processes catch up
   within the snapshot's refresh interval, quoted in W1).
4. **A host the snapshot does not hold yet** (another process, before its refresh) must not `404` a brand-new
   organization. The directory has one bounded miss path: a host that ends in `.<TENANT_APEX>` and whose first label
   passes the subdomain rules (§5.3) is looked up once, counted per network in the platform table, and on a hit merged
   into the snapshot. Every other unknown host answers from the snapshot alone (backlog 388's bound holds).

**What W0 must measure first** [inf until measured]:
- that `nextval` on the identity sequence works over Neon HTTP for `app_provisioning` with `USAGE` on the sequence;
- that an explicit id inserted into a `generated by default` column does not collide later;
- that under `FORCE` every seed insert passes `WITH CHECK` with the context set by the executor;
- that `app_provisioning` cannot read or write another organization's tenant rows (no context, or another id: 0 rows,
  insert refused);
- the full grant set it needs, and nothing more.

**`app_provisioning`'s grants** (W4's runbook section; the privilege test asserts the exact set):
- `INSERT` on `organizations` and `organization_domains`;
- `USAGE` on the organizations id sequence;
- `SELECT, UPDATE (consumed_at)` on `organization_signups`;
- `INSERT` on `accounts` including `role`, and on `organization_settings`, the five singletons, `translation_versions`
  and `price_book_versions`;
- `SELECT` where a seed's `exists` needs it.
- No `UPDATE` or `DELETE` on any tenant table, no `BYPASSRLS`, no ownership.

### 5.5 Platform ceiling (W3; M18 Q7, backlog 349)

- `platform_rate_limit_counters (bucket_key, window_start, hits)`: a platform table with no organization and no policy.
  `app_designs` gets `SELECT, INSERT, UPDATE` and the prune gets `DELETE`, like `rate_limit_counters` before M18.
- Policies counted there in M23:
  - `signup.submit` per network block and per e-mail normal form;
  - `signup.availability` per network;
  - `signup.verify` per network;
  - `signup.page` per network (page reads on the sign-up host, §5.1);
  - **the mail-sending ceiling**: every account and notice mail across organizations, because one sender serves them
    all (ADR 0187 d6; M18 Q7 (a)).
  The preset-creation, mint and save ceilings (Q7 (b)) are added in the same table in M20 W7, because a second
  organization becomes able to create presets only there [inf].
- Figures are code constants beside `limit-policy.ts`. For each ceiling, the owner's figure is a multiple of the
  per-organization default (Q7). Recommended (§9 Q7): sign-up 5 per network per day and 3 per e-mail per day;
  availability 60 per network per hour; the mail ceiling 10× the per-organization mail figure.
- The prune job also prunes this table (no organization to iterate).

### 5.6 Lemnaria's values, per organization (W2, W5; census M-3)

Every value that today is really Lemnaria's either becomes a column of `organization_settings`, holding Lemnaria's
current value in Lemnaria's row, or is refused for any organization other than the one it belongs to. The census test
lists every read of these and fails on a new unlisted one.

| Value | Today [src] | In M23 |
| --- | --- | --- |
| Lead notification address | `LEAD_NOTIFICATION_ADDRESS` (`mail-configuration.ts:10`) | `organization_settings.notification_address`, plus a boolean `uses_deployment_notification_address` that only Lemnaria's seed row sets: then the deployment's `LEAD_NOTIFICATION_ADDRESS` is used, so no address is copied into the database and no code names Lemnaria (ADR 0197 d3). New organizations get the administrator's e-mail and the flag false. **A contact submission in organization N is never mailed to another organization's address** (W2's blocker test) |
| Origin of every link in mail and every share link | `LEMNARIA_PUBLIC_ORIGIN` (`public-origin.ts`) | The organization's canonical `organization_domains` row, as an `https` origin; Lemnaria keeps `LEMNARIA_PUBLIC_ORIGIN` while it has no canonical row (M18 W3 S6: never the request host). The `PublicOrigin` brand gains a per-organization constructor |
| Turnstile expected hostname | Host of `LEMNARIA_PUBLIC_ORIGIN` (`turnstile-verification.ts:204-210`) | The requesting organization's canonical host (the same origin as above); the sign-up host for sign-up |
| Mail identity (From display name, Reply-To) | The configured sender | From display name = the organization's `display_name`; Reply-To = its notification address. The sending mailbox stays the deployment's (OD-3: the hosting provider's mail once chosen, OD-6; staging uses the existing SMTP sender port) |
| Shop phone | `SHOP_PHONE_E164`, a constant (`shop-phone.ts:8`) | **Refused for other organizations in M23**: the call and WhatsApp links render only where `organization_settings.uses_deployment_shop_phone` is true, a flag only Lemnaria's seed row sets (no slug check); M20 W4 makes it a setting (ADR 0163 d1's supersession, backlog 346) |
| "Lemnaria" in message files | 22 matching lines in each of `ro.json` and `ru.json` (`grep -c`, 2026-12-12) | W2 lists each key. Shop-name occurrences become an ICU argument fed by `display_name`; legal-controller occurrences in the privacy notice stay Lemnaria's and that page is refused for other organizations until G2's texts exist (§9 Q8) |

## 6. Waves

At most five must-fix items each (WORKFLOW, *Scope discipline*). Excess files are declared.

| Wave | Items | Production files | Reading | Tier | Depends |
| --- | --- | --- | --- | --- | --- |
| **W0 Measurements** (coordinator, not an implementation dispatch) | (1) §5.4's five provisioning probes on `lemn_conf_m18_test` with a probe role and quoted output; (2) Cloudflare Universal SSL coverage of `*.sirbu.xyz` and Turnstile subdomain hostnames, read from current docs (Context7) and quoted; (3) next-intl's behaviour for a locale outside an organization's list (redirect from the layout, no `domains`), read from the installed `next-intl` source; (4) the census of §5.6's values (`rtk proxy grep`), quoted | None committed; probe in the scratchpad | This plan §5.0, §5.4, §5.6; M18 W0 report (method); ADR 0197 d2, d5, d7, d9; ADR 0172 d7; ADR 0008; `scoped-executor.ts`; `0036`; `seed-price-book.ts`; `turnstile-verification.ts`; `i18n/routing.ts` | Coordinator; architect adjudicates | E1, E2 |
| **W1 The host gate** | (1) backlog 388: the directory answers from an in-memory snapshot of `organization_domains` joined to `organizations`, refreshed on an interval and on `invalidate`, so a client-chosen host costs no query; (2) the every-route census: every page, route handler and API under `apps/web/src/app` calls `resolveRequestOrganization()` or is allowlisted with a reason (the sign-up routes, `/api/cron/*`, `internal/*`); (3) backlog 384's guarded `DO` migration (`check (host ~ '^[a-z0-9_.-]+$' and host !~ '[.]$')`, `check (id >= 1)`); (4) a suspended organization (`status = 'suspended'`) answers a neutral `503` with `noindex` on every page and refuses every write (backlog 348's suspension half), with no lead accepted; (5) the runbook step that maps Lemnaria's hosts before any fallback is turned off | `neon-organization-directory.ts`, `organization-directory.ts`, `organization-of-request.ts`, `proxy.ts`, migration `0056`, census test (excess: the census's allowlist file) | M18 §2 (the 2026-12-12 gate), §5.3; backlog 384, 388; ADR 0197 d6; ADR 0155; ADR 0156 (proxy limiter order); `host-resolution-cache.ts`; `request-organization.ts`; Next proxy docs in `apps/web/node_modules/next/dist/docs/` | Full (security reviewer added) | E1, W0 |
| **W2 Settings and languages** | (1) `0057_create_organization_settings` (tenant table; attended; in this order: create, seed Lemnaria's and organization 1's rows naming their ids, then `enable`, `force` and the policy, so the seed is not refused by `WITH CHECK` whatever S0.1 shows of the migration role; M18 W9-4's static check and M-4's literal allowlist amended to name `0057`); (2) a settings store (Neon + fake + contract with F-1's two-organization case) and a per-organization cached reader (an M-6 cache); (3) the locale rule of §5.2 in the `[locale]` layout, the route handlers that render mail, and the language switcher; (4) the notification address per organization (§5.6), with the blocker test; (5) the message-file census of "Lemnaria" with the shop-name keys turned into an argument | migration, settings store, its Neon form, the reader, `[locale]/layout.tsx`, the switcher, `lead-notification.ts` (excess declared: message files) | §5.2, §5.6; backlog 380; ADR 0095, 0188 (locales, overlay); ADR 0164, 0165 (mail); M18 §5.2 (statement rule), M-6; `i18n/routing.ts`; `mail-configuration.ts`; `lead-notification.ts` | Full + mini-review | W1 |
| **W3 Platform ceiling** | (1) `0058_create_platform_rate_limit_counters` (platform table, no policy; W9-4's allowlist extended); (2) its store (Neon + fake + contract) and a `judgePlatformCeiling` beside the organization judges; (3) the four ceiling policies of §5.5 with their figures; (4) the mail-sending ceiling wired at the one queue every mail passes; (5) the prune extended to the platform table | migration, store, Neon store, `limit-policy.ts` (ceiling constants), `queue-account-mail.ts`, `prune-rate-limits.ts` (excess declared) | §5.5; M18 Q7, §5.2 *Rate limits*; ADR 0197 d13; ADR 0019 d3, d5; ADR 0147, 0149, 0155, 0187 d6; `enforce-rate-limit.ts`; `neon-rate-limit-store.ts` | Full | W1 |
| **W4 Provisioning** | (1) `0059_create_organization_signups` (platform table); (2) the provisioning store: `allocateOrganizationId` and `provisionOrganization(signup)` as one scoped transaction (§5.4), the only importer of `PROVISIONING_DATABASE_URL`, with a census test; (3) the seed builders, reusing each migration's literal row and `seedPriceBookStatement`; (4) the runbook section for `app_provisioning` and the privilege test asserting its exact grant set **as that role**; (5) the directory snapshot refreshed on provision | migration, provisioning store, its Neon form, seed builders, `index.ts` | §5.0, §5.4; E3, E6; ADR 0197 d2, d3, d5, d7, d9, d10; ADR 0172 d7; ADR 0178, 0162, 0188; ADR 0008; M18 §5.1, F-6; `price-book-statements.ts:385-419`; `0009`, `0024`, `0025`, `0029`, `0034`, `0035`; the grants runbook; `application-role-privileges.test.ts` | Full (security reviewer added) | W2, W3, E3, E6 |
| **W5 Sign-up surface** | (1) the subdomain rules and reserved list (domain, pure) and the availability endpoint; (2) the sign-up page, submit route and verification mail (`/[locale]/signup`, `/api/signup/*`), on the sign-up host only; (3) the verify route: provision, consume, `303` to the subdomain's login; (4) the per-organization `PublicOrigin` and Turnstile expected hostname (§5.6) for every existing caller; (5) the mail identity per organization | domain module, 3 routes, the page, `public-origin.ts`, `turnstile-verification.ts`, `create-mail-sender.ts` (excess declared: page components) | §5.1, §5.3, §5.6; mockup `platform/Main.dc.html` (trimmed per §9 Q6); ADR 0172 (registration, tokens, Turnstile, Amendment E); ADR 0114; ADR 0165; `register-account.ts`; `email-token.ts`; `turnstile-verification.ts`; `public-origin.ts` | Full (security reviewer added) + visual at 390×844 | W4, E4, E5 |
| **W6 Platform command and close** | (1) `pnpm platform:org` (owner-run, through the migration-target guard of ADR 0169): `list`, `suspend <slug>`, `reactivate <slug>`, `expire-signups`; each prints the reached database name and the before and after rows; (2) its runbook; (3) the two-organization e2e: sign up on the sign-up host, verify, sign in on `<slug>.localhost` (`*.localhost` for tests, backlog 344), publish a price, open the configurator on the new host and price a kitchen; Lemnaria's e2e unchanged; (4) the census tests of M-3 and M-4 green | the command module, runbook, e2e specs | §5.1, §5.3; backlog 344, 348; ADR 0169; ADR 0012, 0013; `migration-target.ts` | Light | W5 |

**QA reading, every wave:** this plan §2 *Must not happen*, §5.0, §5.6, §7 for the wave; ADR 0197 d2, d6, d9; M18 §5.2
(the statement rule) and §7 F-1; ADR 0006, 0151 (test organizations ≥ 3, never 2);
`best-practices/engineering-conventions.md`, *Coverage an adversarial pass owes*.
**Logic reviewer:** §5 and the wave's Reading cell. **Clean-code reviewer:** `best-practices/engineering-conventions.md`;
the diff. **Security reviewer (W1, W4, W5):** ADR 0197 d2, d5–d9, d13; ADR 0172 d7 and Amendment E; ADR 0155; research
03 §6.2; research 07 §3.6; for W4 the provisioning ADR (E6).

**ADR amendments owed at each wave's close (scribe):**
- W1 → 0197 note (snapshot, suspension status).
- W2 → 0095, 0188 notes (locales per organization), 0164 note (notification address per organization).
- W3 → 0197 d13 note (the ceiling built), 0187 d6 note.
- W4 → the provisioning ADR (E6) and its amendments of 0197 d5, d9 and 0172 d7; 0178, 0162, 0188 notes (seeded per
  organization).
- W5 → 0172 note (Turnstile hostname per organization), 0165 note (origin per organization).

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
  `SHOP_PHONE_E164` and the Turnstile hostname; a planted new read fails it. For a contact submission, a verification
  mail and a share link created on organization A's host, the recipient, every link's origin and the From display name
  are A's, never Lemnaria's (web tests with two mapped hosts).
- **M-4 (provisioning confined).** A census test fails if any file other than the provisioning store reads
  `PROVISIONING_DATABASE_URL` (M20's invitation acceptance is a method of that store, not a second importer), and if `app_designs`' grant set includes `role` (privilege test).
- **M-5 (no BYPASSRLS).** `app_provisioning` has `rolbypassrls`, `rolsuper` and `rolcreaterole` false and owns no
  table (privilege test, on M23's databases).

### W1 The host gate

- **W1-1** With the snapshot loaded, 10,000 requests with distinct random hosts cause zero directory queries (counted
  on the fake and on Neon). A mapped host added through `invalidate` resolves on the next request in the same process.
  The refresh interval is a named constant and is quoted.
- **W1-2** The every-route census fails on a planted route that does not call the resolver and is not allowlisted. The
  allowlist names each entry's reason.
- **W1-3** After `0056`, inserting an `organization_domains` host with upper case, a space, `/`, `@`, a trailing dot or
  a newline is refused, and so is an `organizations.id` of 0 or −1. `0056` re-applies as a no-op; the unattended
  screen's verdict is asserted.
- **W1-4** A suspended organization's every page answers `503` with `X-Robots-Tag: noindex`. Its contact, save and
  sign-in endpoints refuse. Its cron work still runs (backups, prune). Reactivating restores it within the snapshot's
  refresh interval.
- **W1-6** Across two processes sharing one database (two directory instances in one test, or two `next start`
  servers in e2e): an organization provisioned through process A resolves on process B on the first request, through
  the miss path of §5.4 step 4. A non-slug-shaped unknown host on B costs no query.
- **W1-5** With `TRUSTED_HOST_SOURCE=host` and no fallback (test configuration), an unmapped host is `404` from the
  proxy and from a route handler; `/api/cron/*` still authenticates by `cron-auth.ts` and is not refused by the host
  check.

### W2 Settings and languages

- **W2-1** `organization_settings` is enabled, forced and has exactly M18's canonical policy (catalogue query). F-1's
  two-organization case passes on the fake and on Neon.
- **W2-2** For an organization offering `{ru}` only, `/ro/...` answers `307` to `/ru/...` with the same path and query.
  For `{ro,ru}`, both serve. The switcher lists exactly the organization's locales (property over non-empty subsets of
  `routing.locales`).
- **W2-3** An account whose stored locale its organization no longer offers receives mail in the default locale; its
  design opens.
- **W2-4 (blocker).** A contact submission on organization A's host is mailed to A's notification address. With A's
  address null and its `uses_deployment_notification_address` false, the submission is stored and **no mail is sent**,
  and that is logged; it never falls back to `LEAD_NOTIFICATION_ADDRESS`. Only a row with the flag true uses the
  deployment's address.
- **W2-5** No Romanian or Russian message key changes for Lemnaria's rendered text (a snapshot of every rendered
  string that carried "Lemnaria" is identical under organization 2).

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
- **W4-3** Under `app_provisioning`, with no context or another organization's context, a read of any tenant table
  sees 0 rows and an insert naming another organization is refused (RLS). `UPDATE` and `DELETE` on any tenant table
  are refused by grant.
- **W4-4** Two concurrent verifies for the same slug provision once; the loser's sign-up is not consumed and its
  answer is the "taken" page.
- **W4-5** The new organization's configurator prices a kitchen from the template book on its own host
  (`readActivePriceBook` answers `active`, not `NO_PRICE_BOOK`).

### W5 Sign-up surface

- **W5-1** The subdomain function, as a property over any string: it accepts only the DNS-label shape within 3–40
  characters, refuses every reserved word in any case, and answers `taken` for an existing slug, an unexpired
  sign-up's slug and an existing host.
- **W5-2** The sign-up routes answer `404` on any host other than `PLATFORM_SIGNUP_HOST`, and every other path on that
  host answers `404`. With the variable absent, sign-up is off everywhere. Rendering the sign-up page, the inbox page and
  the verify outcome makes **zero directory calls** and reads no overlay (counted on the fake directory and store), and
  its page reads count in the platform table only.
- **W5-3** Submit with a valid Turnstile answer stores one sign-up row and queues one mail whose link's origin is
  `https://<PLATFORM_SIGNUP_HOST>`. The answer is identical whether or not the e-mail already has a pending sign-up or
  an account anywhere.
- **W5-4** Verify:
  - provisions;
  - answers `303` to `https://<slug>.<TENANT_APEX>/<default_locale>/account/login`, with no token or e-mail in the URL;
  - a replay answers the neutral used-link page;
  - an expired token provisions nothing.
- **W5-5** On the new host, the administrator signs in (Turnstile's expected hostname is that host), reaches
  `/staff/kitchens`, and a session cookie from Lemnaria's host is anonymous there (ADR 0197 d4).
- **W5-6** Visual: the sign-up form, the inbox page and the verify outcome at 390×844, captured.

### W6 Platform command and close

- **W6-1** `platform:org suspend` refuses a database the declared environment does not reach (ADR 0169) and prints the
  reached database's name. Suspending, then reactivating, changes only `status`.
- **W6-2** The two-organization e2e passes, and Lemnaria's suite is unchanged (M-1).
- **W6-3** The test audit at close (`skills/lemnaria-test-audit/SKILL.md`).

## 8. QA focus per wave

- **W1:** a host that misses the snapshot but still costs a query (case, port, IDN, trailing dot); a route the census
  allowlists without a reason; a suspended organization that still accepts a lead.
- **W2:** a mail path that still reads `LEAD_NOTIFICATION_ADDRESS` for another organization; a locale redirect that
  loops or drops the query; a cache that answers B's settings to A.
- **W3:** a ceiling counted per organization by mistake (spending A's then B's lets the client through); a refused mail
  still marked sent.
- **W4:** a seed statement that lands under the wrong context (it must fail `WITH CHECK`, not write to 2); a partial
  organization after an injected failure; a grant wider than the asserted set; the slug race.
- **W5:** an enumeration oracle (the answer, its timing or the mail differs for an existing e-mail); a link built from
  the request host; Turnstile still pinned to Lemnaria's host; a sign-up page reachable on a tenant host.
- **W6:** a command that runs against the wrong database.

## 9. Owner questions (recorded with the recommendation; not blocking)

| # | Question | Recommendation |
| --- | --- | --- |
| Q1 | Which databases does M23 use? | Keep M18's `lemn_conf_m18_test` and `lemn_conf_m18_dev` as the platform databases for M23 to M22, with the narrowed allowlist and CI guard. Free, and keeps the shared staging test database untouched (backlog 320) |
| Q2 | Where does sign-up live: a host of its own that resolves no organization, or organization 1's host? | A host of its own (`PLATFORM_SIGNUP_HOST`, e.g. `signup.sirbu.xyz`), so sign-up does not depend on the consumer organization's settings, limits or overlay, and the apex stays free for the marketing site (OD-5) |
| Q3 | Is a command-line platform administration (suspend, reactivate, expire sign-ups) enough for the tester launch? | Yes. A web super-admin needs MFA and a separate host (ADR 0197 d5, backlog 342), which G2 requires anyway, before the first outside organization goes live |
| Q4 | Does production turn the fallback off in M23? | No. Production serves only Lemnaria until G2, so it keeps the fallback. The `sirbu.xyz` deployment runs with `TRUSTED_HOST_SOURCE=host`, no fallback, and Lemnaria's test host mapped |
| Q5 | What does a new organization start with? | Prices: the platform template (`SAMPLE_PRICE_BOOK`), published as its version 1. Never a copy of Lemnaria's book, which would hand Lemnaria's prices to a competitor. Presets: none (M20 W3 adds the empty state). Kitchen defaults and availability: the migrations' empty seeds (everything offered) |
| Q6 | The O1 mockup asks for country, currency, service area and "14 days free". Keep them? (Asked with the picture, `platform/Main.dc.html`, per WORKFLOW's 2026-12-06 rule.) | Trim all four for L2. Currency is fixed at MDL (ADR 0175) until backlog 346; service area belongs to the marketplace (P5); there is no trial before billing (L5). Keep name, subdomain, languages, e-mail, password and the terms checkbox |
| Q7 | The ceiling figures | Sign-up 5 per network and 3 per e-mail a day; availability 60 per network an hour; mail 10× the per-organization figure. Revisit after the first testers |
| Q8 | The privacy notice names Lemnaria as controller. What do other organizations show? | Until G2's texts exist, the privacy-notice page and the consent checkbox on other organizations show a placeholder version that names the organization, and the launch-placeholder gate (`gate:launch-placeholders`) stays red for them |
| Q9 | May a pending sign-up's slug be reused after 24 hours? | Yes, expiry frees it; the reserved list keeps platform words |
| Q10 | Accept the provisioning role design (§5.0), which amends ADR 0197 d5 and ADR 0172 d7? | Yes. It needs no `BYPASSRLS`, keeps `app_designs` unable to write `role`, and is the only way open sign-up (OD-15) can create an administrator |

## 10. Risks

| Risk | Mitigation |
| --- | --- |
| The provisioning role widens what an injection in the public app can reach | One module, bound parameters only, no `UPDATE` or `DELETE`, no `BYPASSRLS`, RLS on every seed (W4-3); census M-4; security review on W4 and W5 |
| A value of Lemnaria's reaches another organization | §5.6's census (M-3), W2-4's blocker test, two-host web tests |
| A partly created organization | One transaction (M-2); verify-first means nothing exists before it |
| Sign-up abuse | Turnstile, the platform ceiling, the suspend command, expiry; Cloudflare in front (owner, OD-15) |
| A new host does not resolve right after creation (snapshot lag across processes) | `invalidate` on the creating process; the bounded miss path for slug-shaped hosts under `TENANT_APEX` (§5.4 step 4, W1-6) |
| Turning the fallback off strands Lemnaria's hosts | W1's runbook maps them first; production keeps the fallback (Q4) |
| M21/M22 migrations collide with M23's numbers | Numbers re-assigned at each branch cut; the shared notes folder records the claims |

## 11. Verification and close

The coordinator runs the wave's tests at each close and quotes them. `pnpm ci:local` runs at the milestone's end.
- The test audit (`skills/lemnaria-test-audit/SKILL.md`).
- A browser pass of sign-up through first price on `sirbu.xyz` (owner-provided deployment, E4), captured at 390×844.
- STATUS, the roadmap's L2 row and the archive updated by the scribe.
- The provisioning ADR accepted or its open points carried.
