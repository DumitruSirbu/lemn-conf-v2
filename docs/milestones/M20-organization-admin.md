# M20 — Organization admin (launch step L3)

> **STATUS: PLANNED — 2026-12-12.** Nothing built, no branch. Entry gate: [M23](M23-organization-sign-up.md) merged.
> Program: [`../PLATFORM_ROADMAP.md`](../PLATFORM_ROADMAP.md) §0, row L3; backlog 381, 346 (name and logo only), 347.
> Governing records: ADR 0197 (Accepted), ADR 0172, ADR 0173, ADR 0178, ADR 0186, ADR 0188, and M23's provisioning ADR
> (0201, Proposed). Every wave follows [`../WORKFLOW.md`](../WORKFLOW.md); QA gates review.

**Evidence tiers.** **[owner]** the owner, 2026-12-11, relayed (roadmap §0; backlog 380, 381). **[src]** read at
`35c64aa5`. **[doc]** a dated record. **[inf]** the architect's reasoning, with what would falsify it. Migration
numbers are provisional (after M23's) and re-assigned at the branch cut. ADRs owed are numbered from 0202 up when
written (0201 is the provisioning record).

## 1. Goal

An organization's administrator gets **the same staff dashboard Lemnaria has, showing only their own organization**:
- the sent kitchens and their requests;
- their price book, availability and defaults;
- their presets;
- their audit log;
- a settings page for name, logo, languages, the address requests go to, and the shop phone;
- a team page to invite operators and administrators.

M18 already scopes every query (W4a–W6b). M20 makes the dashboard **usable by a new, empty organization** and removes
what belongs to the platform:
- translations are the platform's (owner, backlog 380, 381), so the translations screen leaves every organization's
  dashboard and moves to the platform's own staff;
- the dashboard works from the first empty day;
- the settings that were Lemnaria's constants become each organization's own.

**Lemnaria sees one visible change, which follows from the owner's ruling (backlog 380, 381):** its administrators no longer edit translations from
Lemnaria's dashboard. The owner (or whoever the owner names) edits them as staff of the platform organization (§5.2,
§9 Q1). Everything else for Lemnaria is unchanged.

## 2. Scope

**In.**
- The staff navigation and API gated by organization kind as well as capability.
- Platform translations: every organization reads organization 1's overlay for message keys, and its own overlay for
  its own price-book row names.
- Empty states across the staff area and the customer side for a new organization.
- The settings page: display name, languages, notification address, shop phone (ADR 0163 d1's supersession), and logo.
- The team page: invitations, roles and removal (backlog 347; the `user.manage` capability).
- The platform ceiling's remaining policies (M18 Q7 (b)).
- The route-level IDOR suite over every staff and admin route with two organizations (gate G2's item, built here
  because these are the routes).

**Out.**
- Colours and fonts (346, after testers).
- Currency and rounding (346).
- Custom domains (345).
- Seats per tier (P3, after billing).
- The web super-admin and MFA (342, G2).
- Per-organization limit overrides and their screen (377: the platform administrator's, P2/P3).
- Per-organization translations of message keys (explicitly not wanted: owner, 380).

**Must not happen.**
- A staff page or API of organization A that reads, counts, links or writes B's rows.
- The translations screen or its API reachable by staff of any organization but the platform organization.
- An organization's own price-book row names (created rows) edited by, or shown to, another organization.
- A role written by `app_designs`.
- A logo stored or served without re-encoding, or an SVG accepted.
- Lemnaria's rendered text, prices, kitchens or presets changing (apart from §1's ruled change).
- A cross-organization read, apart from the one named read of the platform overlay (§5.2).
- Every M23 *Must not happen*.

## 3. What exists today [src at `35c64aa5`]

| Area | Today | File |
| --- | --- | --- |
| Staff routes | Pages: `kitchens` (list, `[id]`, `[id]/3d`), `audit`, `presets`, `translations`, and `catalog/*` (cabinets, hardware, materials, accessories, defaults, publish with history and `[versionId]`). APIs under `api/staff/{kitchens,presets,prices,translations,audit}` | `apps/web/src/app/[locale]/staff/**`, `apps/web/src/app/api/staff/**` |
| Navigation | `StaffPage = "kitchens" \| "audit" \| "presets" \| "translations"` and `CATALOG_PAGES` (6). The server decides the navigation from capabilities (`StaffShellContext.navigation`) | `apps/web/src/staff/staff-paths.ts:11-28`, `staff-shell.tsx:56-69` |
| Capabilities | Operator: `design.read.any`, `contact.read`, `contact.update-status`, `note.write`, `design.unhide`. Administrator: everything except the two `.own` capabilities, so **`translation.edit`, `price.edit`, `preset.manage` and `user.manage`**. `user.manage` is used by no `apps/web` file | `packages/configurator-domain/src/account/capabilities.ts:8-51`; ADR 0172 (role table) |
| Translations page | Judged by `translation.edit`; an operator sees the forbidden screen inside the staff frame | `apps/web/src/app/[locale]/staff/translations/page.tsx:36-76` |
| Translation overlay | Published overlay over the deployed files, cached; an overlay failure never fails a page. Created-row texts merged per active price version (`rowsByBookVersionId`) | `apps/web/src/lib/server/translations/effective-messages.ts:15-203`, `translation-created-rows.ts:30-45` |
| Translation tables | Tenant tables after M18 W6b. Lemnaria's overlay rows belong to organization 2 | M18 §3, W6b |
| Presets on step 1 | An empty library is today's common case: step 1 goes straight to composition, and every failure answers "no presets" | `apps/web/src/room/preset-offers.ts:7-8,69-70` |
| No price book | `NO_PRICE_BOOK` everywhere; a new organization gets version 1 from M23 W4, so it has a book from creation | `active-price-book.ts:42-60`; M23 §5.4 |
| Shop phone | Constant `SHOP_PHONE_E164`; M23 refuses it for other organizations | `apps/web/src/shop/shop-phone.ts:4-26`; M23 §5.6 |
| Thumbnails storage pattern | A table of its own, served privately (ADR 0181), which is the model for the logo | `design-thumbnail-statements.ts`, `neon-design-thumbnail-store.ts` |
| Promotion residual | Promoting a client strands the designs it claimed (ADR 0172, residual of 2026-10-18) | ADR 0172 |
| Settings | `organization_settings` (locales, default locale, display name, notification address) from M23 W2 | M23 §5.2, §5.6 |
| Mockups | Shipped staff screens: `Lemnaria Dashboard.dc.html`, `Bucatarii clienti.dc.html`, `Personal.dc.html` (staff list), `Presete administrare.dc.html`, `Traduceri.dc.html`. Draft: `platform/OrgBranding.dc.html` (logo, main colour, where requests go, preview) | `docs/design/mockups/` |

## 4. Entry gates and owner actions

| # | Gate | Blocks | Who |
| --- | --- | --- | --- |
| E1 | M23 merged (provisioning role, settings, the host gate, the ceiling) | Branch cut | Coordinator |
| E1a | **M18 waves this plan builds on** (all merged before M23, so met through E1): W4a (designs and share links per organization: the kitchens' 3D view and share links), W4b and `0048` (accounts per organization: the team page, sign-in on each host), W5 (staff kitchens, contact submissions, audit and the digest per organization: the kitchens list and the audit page), W6a (price stores, `deletion-facts` and the dashboard per organization: the catalog pages), W6b (presets, translations and their caches keyed by organization: the presets page and W2), W8a (per-organization singletons: the settings revision pattern), W8b (policies: every new tenant table here is enabled and forced), W9-5 (the host-swap tests that W7 extends) | All waves | — |
| E2 | Owner ruling on §9 Q1 (where translations are edited) and Q2 (Lemnaria's overlay moved to organization 1) | W2 | Owner |
| E3 | **Platform staff accounts.** At least one administrator of organization 1, seeded by the owner per the grants runbook (the promotion step). This is the account that edits translations after W2 | W2's close | Owner |
| E5 | **A platform host mapped to organization 1 on every environment, production included, before W2 deploys.** M18 M-2 leaves organization 1 with no `organization_domains` row, M23's sign-up host resolves no organization, and production keeps the Lemnaria fallback (M23 Q4), so without this no host serves organization 1's staff area and Lemnaria's administrators lose translations with nowhere to go. A runbook step (owner-run, attended) inserts a canonical `organization_domains` row for organization 1 (for example `platform.sirbu.xyz` on the test deployment and a host the owner chooses on production; §9 Q9). **Coordinate with M21** (L4, the consumer organization), which also maps organization 1: the shared notes folder records which host each plan uses, and the second plan adds a row rather than replacing one | W2 deploy | Owner |
| E4 | ADR owed: platform translations (§5.2), amending ADR 0188 | W2 dispatch | Owner accepts |

## 5. Design

### 5.0 Sweep of the records this plan changes

| Record | What it says | How M20 settles it |
| --- | --- | --- |
| ADR 0188 | Translations are edited in the administration panel and go live on publish as an overlay over the deployed files | **Amended (ADR owed).** One platform overlay, organization 1's, for every message key; an organization's own overlay keeps only the texts of the price-book rows it created. Edited by organization 1's staff on the platform's host |
| ADR 0197 d3, d9 | Find an organization by host or kind, never a literal; translation tables are tenant tables (M18) | Kept. The platform overlay is read under an executor for **the organization of kind `consumer`**, minted from a directory row by kind (d3). This is the one named cross-organization read, and it is read-only. The tables stay tenant tables |
| ADR 0198 d1 | No live cross-organization read except the named *send to manufacturer* operation | **Note, not an amendment.** 0198 governs organization data. The platform overlay is the platform's own text, published for every organization. It becomes a second named read in the allowlisted two-context file list that 0198 d7 introduces |
| ADR 0172 roles and capabilities | Administrator holds every capability except the `.own` ones; one role per account; promotion is the owner's | Kept. `translation.edit` is still an administrator's capability, but the page and API additionally require the request's organization to be the platform organization (§5.1). Invitations create accounts through M23's provisioning role (W6); promoting an existing account stays the owner's |
| ADR 0163 d1 | The shop phone is a constant | **Superseded (owed since M18 moved it to P2, backlog 346).** The phone is `organization_settings.shop_phone_e164`, Lemnaria's row holds today's value, and the launch gate still refuses the placeholder |
| ADR 0181 | Thumbnails in a table of their own, served privately | Pattern reused for the logo, served **publicly**, because it appears on customer pages |

### 5.1 Navigation and capabilities per organization (W1)

- One function, `staffPagesFor(capabilities, organization)`, decides the navigation. The translations page appears
  only when `organization.kind === 'consumer'`, that is, on the platform organization. Every `api/staff/translations/*`
  handler checks the same rule. A staff account of any other organization gets the same `404` as an unknown path (not
  `403`, so the screen's existence is not advertised).
- New pages `settings` and `team` join `StaffPage`. `settings` is judged by a new capability, `organization.manage`
  (administrator only); `team` by `user.manage`.

### 5.2 Platform translations (W2)

- **Message keys:** `effective-messages.ts` reads the published overlay of the platform organization for every
  organization, under an executor minted by `directory.organizationOfKind('consumer')`. It is cached once for the
  process (it is the same for every organization), and the M-6 census allowlists it with that reason.
- **Created-row texts** (names of price-book rows an organization added, ADR 0188's created rows): read from the
  requesting organization's own overlay, keyed by its own price version (`translation-created-rows.ts` is already per
  price version; M18 W6b keys it by organization). Its staff edit them where they create the row, in the price
  dashboard, not on the translations screen (§9 Q3).
- **Organization 1 has no translation rows yet**: M18 §5.3 gives it no singleton rows, so it has no `translation_draft`
  and no `translationVersion001`. The copy step below seeds both first, with the migrations' literal values
  (`0034:76`, `0035:56`), under organization 1's context.
- **Lemnaria's existing overlay** belongs to organization 2 after M18. **Owner-run SQL in a runbook, under the
  migration credential, outside `apps/web`**, run once per environment: it copies organization 2's latest published
  translation version into organization 1 as organization 1's next version, **excluding every entry in the
  `createdRow` namespace**. Created-row texts are stored in the same `texts` document under `CREATED_ROW_NAMESPACE`
  (`apps/web/src/translations/created-row-overlay.ts`, `created-row-keys.ts` [src]), and they are Lemnaria's own
  accessory names, which must not become platform text. It is idempotent by a source-version mark, prints counts
  before and after, and leaves organization 2's rows in place (nothing deleted; Lemnaria's created-row texts keep being
  read from there). Because it runs outside the application, it is not one of M-3's application cross-organization
  reads; the runbook names it. After it, Lemnaria's rendered text is identical (W2-2).
- **Languages:** the platform overlay covers every platform locale. An organization's locale set (M23) only filters
  which of them it serves.

### 5.3 Empty states and first run (W3)

The criterion: for a brand-new organization (M23's seed: price version 1, empty availability changes, empty defaults,
no presets, no kitchens, no audit rows), every staff page and every customer page renders a deliberate state, never an
error or a blank.
- **Staff:** kitchens list ("no requests yet", with the link to the organization's configurator); audit; presets
  (create from a kitchen, ADR 0186); publish history with only version 1.
- **First run:** a short "getting started" panel on the kitchens page while the organization has no published version
  beyond 1 and no kitchen: review your prices, set your phone and notice address, share your link. Each step links to
  its page. It hides itself once each condition is true, so no state is stored.
- **Customer side:** step 1 with no presets (already handled, `preset-offers.ts:7-8`); the review and the contact form
  priced from version 1; the privacy-notice placeholder (M23 Q8).

### 5.4 Settings (W4, W5; backlog 346 subset)

- **`/[locale]/staff/settings`** (administrator, `organization.manage`): display name, languages (add or remove from
  `routing.locales`; at least one; a default among them), notification address (a plain mailbox, as
  `mail-configuration.ts` checks it), shop phone in E.164 (the existing normaliser). Each save is a compare-and-set on
  the settings row's revision with an audit row (the pattern of ADR 0178).
- **Lemnaria's shop phone** moves into its row with the same value, and M23's `uses_deployment_shop_phone` flag is
  retired (every organization then reads its own column). The call and WhatsApp links are byte-identical. The
  launch-placeholder gate reads every manufacturer organization's phone and stays red while any is the placeholder
  (§9 Q5).
- **Logo (W5):** a PNG, JPEG or WebP up to 1 MiB, decoded and re-encoded server-side to WebP at most 512 px on its
  longest side, with metadata stripped. SVG and anything that fails to decode are refused. Stored in
  `organization_logos (organization_id primary key, revision, bytes, content_type, updated_at)`, a tenant table, enabled
  and forced. Served publicly at `/api/organization/logo?r=<revision>` for the request's organization, cacheable by
  revision. Shown in the staff frame and the customer header in place of the Lemnaria wordmark, except for Lemnaria,
  whose header is unchanged (§9 Q4). **The re-encoder is a dependency decision**: `sharp` if it is already in the
  lockfile through Next, otherwise a security-reviewed addition. W0 of this wave checks the lockfile.

### 5.5 Team (W6; backlog 347)

- **`/[locale]/staff/team`** (`user.manage`): lists the organization's staff (e-mail, role, last sign-in), pending
  invitations, and controls to invite, revoke an invitation, change a role and remove a member.
- **Invitation:** `staff_invitations (organization_id, id, email_normal_form, role in ('operator','administrator'),
  token_hash, invited_by_account_id, expires_at 7 d, accepted_at, revoked_at)`, a tenant table, enabled and forced. The
  mail links to the organization's canonical origin (M23 §5.6). Accepting on that host sets a password and creates the
  account with that role and `email_verified_at`, **through M23's provisioning role**, which is the only role that can
  insert `role`. Acceptance is a method of M23's provisioning store, so the store stays the only importer of
  `PROVISIONING_DATABASE_URL` (M23 M-4).
- **An e-mail that already has an account in this organization** (a client) is refused with "this address already has
  an account; ask the platform to change its role". That keeps ADR 0172's residual (promotion strands claimed designs)
  out of the application (§9 Q6).
- **Changing a role or removing a member** needs `UPDATE (role)` or a deletion, which no application role holds.
  - **Recommended:** removal means ending every session and marking the account disabled. That is a new column
    `disabled_at`, which `app_provisioning` may update (`UPDATE (disabled_at)`); a disabled account cannot sign in.
  - A role change is remove-and-re-invite.
  - An administrator cannot remove themselves or the organization's last administrator.

### 5.6 Remaining ceiling policies (W7; M18 Q7 (b))

Preset creation, the design mint and the save each gain a platform ceiling in M23's `platform_rate_limit_counters`,
because a second organization can now create presets and kitchens.

## 6. Waves

| Wave | Items | Production files | Reading | Tier | Depends |
| --- | --- | --- | --- | --- | --- |
| **W1 Navigation per organization** | (1) `staffPagesFor(capabilities, organization)` and the navigation built from it; (2) translations page and every `api/staff/translations/*` handler refused (`404`) unless the organization is the platform's; (3) `organization.manage` capability (administrator) and the `settings` and `team` page names; (4) the staff-area census: every `api/staff/*` and `[locale]/staff/*` handler resolves the organization and judges a capability (extends M23 W1's census); (5) `proxy.ts`'s staff path list updated | `staff-paths.ts`, `staff-shell.tsx`, `staff-page.ts`, `capabilities.ts`, the translations page and 6 handlers (excess declared: handlers) | §5.1; ADR 0172 (role table), 0173 (staff routes fail closed), 0188; M23 §5.0; `staff-admission.ts`; `require-capability.ts` | Full | E1 |
| **W2 Platform translations** | (1) `organizationOfKind('consumer')` in the directory (snapshot-backed); (2) `effective-messages.ts` reads the platform overlay for message keys (outside the `createdRow` namespace), cached once with the M-6 allowlist entry; (3) created-row texts from the requesting organization's own overlay; (4) the runbook's owner-run SQL: seed organization 1's translation rows, then copy organization 2's published overlay without the `createdRow` namespace, printing counts; (5) the translations screen on the platform host writes organization 1's draft and publishes there, refusing any entry in the `createdRow` namespace (those are edited per organization in the price dashboard) | `organization-directory.ts`, its Neon form, `effective-messages.ts`, `translation-created-rows.ts`, the translations draft route (excess: runbook) | §5.0, §5.2; E2, E4; ADR 0188 (whole; *Final state*), 0197 d3, d9, 0198 d1, d7; M18 W6b; `effective-messages.ts:15-203`; `translation-created-rows.ts:30-45`; mockup `Traduceri.dc.html` | Full (security reviewer added: the named cross-organization read) | W1, E2, E3 |
| **W3 Empty states** | (1) kitchens list and audit empty states; (2) presets screen empty state; (3) publish history with version 1 only; (4) the getting-started panel (stateless conditions); (5) customer-side check: step 1, review and contact on a fresh organization | the staff screens for kitchens, audit, presets and publish, and the panel component | §5.3; ADR 0185, 0186, 0178; `preset-offers.ts`; `active-price-book.ts`; mockups `Bucatarii clienti.dc.html`, `Presete administrare.dc.html`, `Lemnaria Dashboard.dc.html` | Light + visual at 390×844 and 1440×900 | W1 |
| **W4 Settings** | (1) `organization_settings` gains `shop_phone_e164` and a `revision` (an additive migration) with Lemnaria's value seeded; (2) the settings store's compare-and-set writes with audit rows; (3) the settings page and its API; (4) the shop phone read from settings everywhere `SHOP_PHONE_E164` is read today (ADR 0163 d1 superseded) and the launch-placeholder gate over every manufacturer; (5) changing languages respects M23 W2's rules (at least one; drop keeps designs working) | migration, settings store, its Neon form, page, API route, `shop-phone.ts` (excess declared: call sites of the phone) | §5.4; backlog 346; ADR 0163, 0178 (CAS and audit), 0164; M23 §5.2, §5.6; mockup `platform/OrgBranding.dc.html` ("where requests go") | Full + visual | W1 |
| **W5 Logo** | (1) the lockfile check and, if needed, the re-encoder dependency decision; (2) `organization_logos` (tenant table, enabled, forced, policy) and its store; (3) the upload API: size, decode, re-encode to WebP at most 512 px, SVG refused, metadata stripped; (4) the public logo route cached by revision; (5) the logo in the staff frame and the customer header (Lemnaria unchanged) | migration, logo store, its Neon form, 2 routes, header components | §5.4; ADR 0181 (pattern); roadmap G2 ("logo uploads re-encoded, SVG refused"); research 03 §6.2; mockup `platform/OrgBranding.dc.html` | Full (security reviewer added; dependency change if any) + visual | W4 |
| **W6 Team** | (1) `staff_invitations` (tenant, enabled, forced) and `accounts.disabled_at`, with the `app_provisioning` grants extended (`INSERT` on invitations' acceptance path, `UPDATE (disabled_at)`); (2) invite, revoke, list (`user.manage`) with the invitation mail; (3) accept on the organization's host through the provisioning role; (4) remove = end every session and disable; the last-administrator and self-removal guards; (5) sign-in refuses a disabled account | migration, invitation store, its Neon form, the provisioning store (accept), team page and 3 API routes, `sign-in.ts` (excess declared) | §5.5; backlog 347; M23 §5.0, §5.4; ADR 0172 (sessions, tokens, d7, the promotion residual), 0187 (staff exemptions); `session-lifecycle.ts`; `email-token.ts`; the grants runbook; `application-role-privileges.test.ts`; mockup `Personal.dc.html` | Full (security reviewer added) + visual | W4 |
| **W7 Isolation proof and close** | (1) the route-level IDOR suite: for every `api/staff/*` and `api/account/*` route, staff and clients of A on A's host, with B's ids in path, query and body, get A's ordinary not-found and B's rows are byte-identical (generated from the route census, not hand-listed); (2) host swap: A's session on B's host is anonymous; (3) the remaining ceiling policies (§5.6); (4) the two-organization e2e: a new organization's administrator invites an operator, edits a price and publishes, sets the phone and logo, receives a kitchen request; Lemnaria unchanged; (5) the test audit | test files; ceiling constants | §2 *Must not happen*; M18 W9-5; roadmap G2 (IDOR suite); ADR 0197 d2, d4, d6; ADR 0006, 0151 | Full (security reviewer added) | W2–W6 |

**QA reading, every wave:** §2 *Must not happen*; §5 for the wave; M23 §5.6; ADR 0197 d2, d6; ADR 0172 (roles); ADR
0006, 0151; `best-practices/engineering-conventions.md`, *Coverage an adversarial pass owes*.
**Logic reviewer:** §5 and the wave's Reading. **Clean-code reviewer:** `best-practices/engineering-conventions.md`.
**Security reviewer (W2, W5, W6, W7):** ADR 0197 d2–d9; ADR 0198 d1, d7; M23's provisioning ADR; ADR 0172 d7; research
03 §6.2.

**ADR amendments owed (scribe):**
- W1 → 0172 note (`organization.manage`; the translations page gated by organization kind), 0173 note.
- W2 → the platform-translations ADR (E4), 0188 amendment, 0198 d7 note.
- W4 → 0163 d1 superseded, 0178 note.
- W5 → 0181 note (the pattern reused, public).
- W6 → its own record, amending ADR 0201 (invitation acceptance, `disabled_at`), 0172 note.

## 7. Acceptance criteria

### Milestone-wide

- **M-1 (Lemnaria unchanged, except §1).** Lemnaria's e2e suite passes with no spec edited except for the
  translations-screen specs, which move to the platform host. Its rendered text in `ro` and `ru` is identical before
  and after W2 (a snapshot of the effective messages under organization 2, compared both ways).
- **M-2 (nothing of B).** W7-1's suite passes for every route in the census. Adding a route without a case fails the
  census.
- **M-3 (one cross-organization read).** A census lists every place an executor is minted for an organization other
  than the request's. It finds exactly the platform-overlay read (W2) and ADR 0198's send if it exists; a planted third
  fails.

### W1

- **W1-1** For every capability set and both kinds of organization (property), the navigation contains `translations`
  only when the organization is the platform's and the account holds `translation.edit`.
- **W1-2** A Lemnaria administrator calling each `api/staff/translations/*` route on Lemnaria's host gets `404`, and so
  does a new organization's administrator. Organization 1's administrator on the platform host gets today's answers.
- **W1-3** The staff-area census fails on a planted handler that judges no capability or resolves no organization.

### W2

- **W2-1** Under organizations A and B, the message-key overlay is organization 1's published version (one process
  cache entry, counted). A's created-row text never appears under B (two organizations, each with a created row of the
  same id).
- **W2-2** After the copy step, Lemnaria's effective messages are identical to before (M-1's snapshot), its created-row
  texts included. Organization 1's copied version holds no key in the `createdRow` namespace. The step's second run
  copies nothing and says so.
- **W2-3** A publish on the platform host changes the rendered text on A's and on Lemnaria's hosts within the overlay's
  existing cache bound (ADR 0188), and on no other path.
- **W2-4** With organization 1's overlay unavailable, every organization renders the deployed files (ADR 0188's
  failure rule), and nothing fails the page.

### W3

- **W3-1** On a freshly provisioned organization, every staff page and every customer page of the flow (step 1 to
  done) answers `200` with its named empty state, and no error is logged (a web test over the page census).
- **W3-2** The getting-started panel shows each step until its condition is true and then hides it; it stores
  nothing.
- **W3-3** Visual captures at 390×844 and 1440×900 of each empty state.

### W4

- **W4-1** A settings save with a stale revision is refused as a conflict and writes no audit row. A current one
  writes the row and one audit row in one transaction.
- **W4-2** Languages: removing the last language is refused; removing the default without choosing another is refused;
  after removal M23 W2-2 and W2-3 hold.
- **W4-3** Lemnaria's call and WhatsApp links are byte-identical before and after (`shopTelAddress`,
  `shopWhatsAppDigits` and `shopPhoneDisplay` outputs). Organization A's links use A's phone. With no phone set, A
  shows no call or WhatsApp control (never Lemnaria's). The launch-placeholder gate fails while any manufacturer's
  phone is the placeholder.

### W5

- **W5-1** Property over generated files: SVG, a polyglot (SVG inside PNG), an oversized file, an undecodable file,
  and a PNG with EXIF GPS. Only decodable raster files under the limit are stored, every stored logo is WebP of at most
  512 px with no metadata, and the bytes served equal the stored bytes.
- **W5-2** The logo route answers the request's organization only. B's logo is never served on A's host.
- **W5-3** Lemnaria's header renders exactly as before (visual capture compared).

### W6

- **W6-1** Invite → accept creates exactly one account in the inviting organization with the invited role and a
  verified e-mail, through `app_provisioning`. `app_designs` still cannot write `role` (privilege test).
- **W6-2** An invitation token used on another organization's host is not found. Expired and revoked tokens create
  nothing.
- **W6-3** Removing a member ends every session of that account at once (the next request is anonymous). The last
  administrator, and self-removal, are refused.
- **W6-4** An e-mail that already has an account in the organization cannot be invited; the same e-mail in another
  organization is unaffected (ADR 0197 d4).
- **W6-5** An operator cannot see or call the team page or its APIs (`404` from the page, `403` from the API, as ADR
  0173 sets for staff routes).

### W7

- **W7-1** The IDOR suite of item (1) passes.
- **W7-2** The ceiling policies of §5.6 count across organizations (as M23 W3-2).
- **W7-3** The two-organization e2e passes. `pnpm ci:local` is green at the close. The test audit has no "cannot fail"
  finding left open.

## 8. QA focus per wave

- **W1:** a translations handler missed by the kind check; a staff page that resolves no organization.
- **W2:** a cache that keys the platform overlay by the requesting organization (a duplicate) or created rows by
  version only (a leak); the copy step run twice.
- **W3:** an empty state that hides a real error.
- **W4:** a phone read that falls back to Lemnaria's constant; a stale-revision write that still audits.
- **W5:** the decoder accepting a format it was not asked for; a cached logo served after replacement.
- **W6:** an invitation that grants a higher role than issued; a removed member's session surviving; the
  last-administrator race (two administrators removing each other at once).
- **W7:** a route census and a case list that come from the same source and therefore cannot disagree
  (`engineering-conventions.md`, *Three guards that look thorough and cannot fail*).

## 9. Owner questions (recorded with the recommendation; not blocking)

| # | Question | Recommendation |
| --- | --- | --- |
| Q1 | Translations are the platform's (owner, 380, 381). Who edits them and where? | Staff of organization 1 (the platform organization), on the platform host's staff area. It needs no new principal, and the translations screen moves as it is. The owner seeds one administrator there (E3) |
| Q2 | Copy Lemnaria's existing overlay into organization 1 so it becomes the platform's? | Yes, once per environment, attended. Lemnaria's text stays identical, and organization 2's rows are kept dormant, not deleted |
| Q3 | Names of price-book rows an organization adds (created rows): the platform's to translate, or the organization's? | The organization's own, edited where the row is created. The platform cannot translate a competitor's accessory names, and they are not shared text |
| Q4 | Does Lemnaria's header switch to an uploaded logo? | No. Lemnaria keeps its wordmark. Other organizations show their logo or their display name in text. (Ask with the `OrgBranding` picture) |
| Q5 | Shop phone for organizations that leave it empty | No call or WhatsApp control at all, and the launch gate counts it as unset only for organizations that are live to the public (after G2). Testers may leave it empty |
| Q6 | Inviting an address that already has a client account | Refuse in M20 and ask the platform. Converting a client to staff strands its claimed designs (ADR 0172 residual), which needs its own decision |
| Q7 | Removing a member: disable, or delete? | Disable (`disabled_at`), with every session ended. Deletion would orphan audit rows and notes that name the account |
| Q8 | Should operators see the price dashboard read-only? | No change in M20: operators keep today's capability set (ADR 0172). Revisit with the testers |
| Q9 | Which host serves organization 1's staff area (and so the translations screen) on production? | A dedicated `platform.<production apex>` host mapped to organization 1 (E5). On the test deployment, `platform.sirbu.xyz`. M21 decides whether the consumer product shares it |

## 10. Risks

| Risk | Mitigation |
| --- | --- |
| The platform overlay read becomes a general cross-organization path | One named read, minted by kind, read-only, census M-3, security review on W2 |
| Lemnaria's text drifts during the overlay move | M-1's snapshot compared both ways; an idempotent copy step with counts |
| Logo upload as an attack surface | Re-encode, SVG refused, a size cap, decode errors refused (W5-1); security review |
| Invitations widen the provisioning role | One importer, the provisioning store (M23 M-4); acceptance is a method of it; `INSERT` only, plus `UPDATE (disabled_at)`; the privilege test asserts the exact set. ADR 0201's database guard refuses inserts into an existing organization until W6 extends it in its own record |
| The IDOR suite misses a route | Generated from the route census; a planted route without a case fails |

## 11. Verification and close

The coordinator runs the wave's tests at each close and quotes them. `pnpm ci:local` runs at the end, along with the
test audit and a browser pass on `sirbu.xyz` (a new organization from sign-up through first received request,
captured at 390×844). The scribe updates STATUS, the roadmap's L3 row and the archive. The platform-translations ADR
is accepted or its open points carried.
