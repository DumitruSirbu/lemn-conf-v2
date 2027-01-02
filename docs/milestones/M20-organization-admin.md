# M20 — Organization admin (launch step L3)

> **STATUS: IN PROGRESS — written 2026-12-12, re-checked 2026-12-27, updated 2026-12-30.** W0 and W1 are merged into `main`
> (PR #44, merge `f5b2503c`; PRs #45, #46 also merged). **W3 closed 2027-01-02:** PR #50 merged (`9bf6512d`, head `5f674354`)
> and every check on the head succeeded, e2e included [`gh`, relayed]; `main`'s push run 53281106026 finished with FAILURE (one e2e test, mobile shard (6, 14), `qa-7e3b-s6-lock`; cause not investigated, backlog 463) and `pnpm ci:local` as one command on the head is unverified; caveats and flakes (backlog 463) in the
> [W3 plan](M20-W3-first-run-plan.md) banner. **W4 S2a onward may start; owner questions Q3 to Q10 are still open.** The
> next paragraph is the state before the merge and is superseded where it says W3 is not closed.
> **W3 was partly built** on `claude/m20-w3-w4` (pushed and its PR opened 2027-01-01, hook skipped on the owner's yes; `main` merged in): S1 to S4,
> S1b, S2b, S3a, S3b built, QA'd, reviewed and committed (update 2026-12-31); **W3 not closed**: S5 (live pass) ran 2026-12-30 on
> `lemn_conf_m23_test` and passed on its second run (2 tests, 4.7 min; relayed); the Lemnaria default e2e and `ci:local`
> have not run (after merging `main`, the local e2e and e2e-shard-budget fail for want of `TEST_DATABASE_URL`; the default
> e2e has not passed). See the [W3 plan](M20-W3-first-run-plan.md) status. W4 planned
> ([plan](M20-W4-settings-plan.md)); only S1 (migration `0063`) is built, merged as PR #49 (`8cd53f3e`, 2027-01-01) and, with its
> grant, applied on preview and production on 2027-01-01 (`docs/STATUS.md` section 1); its owner questions are open.
> **W1 was built** (2026-12-29, both slices): pages, navigation, the capability
> census, the price APIs' `404` and the consumer organization's sent-only kitchens (ADR 0173, note of 2026-12-29).
> The new SQL has not run against Postgres. The `settings` and `team` page names arrive with their screens (W4, W6);
> the consumer list's always-empty "drafts" segment is W3's.
> W4 to W7 not started; their gate is [M23](M23-organization-sign-up.md) (merged, PR 40). **W2 (platform translations) merges
> by itself, after M20's close**, when production serves by host (§5.2).
> Program: [`../PLATFORM_ROADMAP.md`](../PLATFORM_ROADMAP.md) §0, row L3; backlog 381, 346 (name and logo only), 347.
> Governing records: ADR 0197, 0172, 0173, 0178, 0186, 0188, 0201, 0202 (Proposed). Every wave follows
> [`../WORKFLOW.md`](../WORKFLOW.md); QA gates review.

**Evidence tiers.** **[owner]** the owner, relayed. **[src]** read on 2026-12-27 at `origin/main` `b36547b3`,
`claude/m23-organization-sign-up-1e51ff` `7c73940c` or `claude/m21-free-limits-aef6a8` `3ca37f48`. **[doc]** a dated
record. **[inf]** the architect's reasoning. Nothing was run; no database was read.

**Numbers.** New ADRs start at **0205** (0204 is M21's), taken when written. M20's migrations come after everything M23
and M21 hold (M21: `0061`, `0062`; M23 starts new ones at `0063`), assigned at the branch cut. `0063` went to W4 S1 (on `main`, 2027-01-01); M22 W2 has since taken `0064` to `0067` (PR #51), so the next new number is `0068`.

## 1. Goal

An organization's administrator gets the staff dashboard Lemnaria has, showing only their own organization: the sent
kitchens, their price book, availability and defaults, presets, audit log, a settings page (name, logo, languages,
request address, shop phone) and a team page (invite operators and administrators).

- Translations are the platform's (owner, backlog 380, 381): editing the interface texts moves to the platform
  organization's staff. A manufacturer keeps the screen only for the names of its own price-book items. **This is
  Lemnaria's one visible change, and it arrives with W2** (§5.2, §9 Q1).
- **Consumer organizations show no prices; manufacturers set and show their own** (owner, 2026-12-27; ADR 0197's
  dated amendment on M21's branch). So the consumer organization's dashboard has no price dashboard and no shop phone.

## 2. Scope

**In.** Navigation and API gated by organization kind and capability; platform translations; empty states; the settings
page with logo; the team page; the remaining platform ceilings; the route-level IDOR suite with two organizations.

**Out.** Colours and fonts (346), currency and rounding (346), custom domains (345), seats per tier, web super-admin and
MFA (342), per-organization limit overrides (377), per-organization translations of message keys (owner, 380).

**Must not happen.**
- A staff page or API of organization A that reads, counts, links or writes B's rows.
- A non-platform organization's staff editing or reading an interface text on the translations screen or API **after
  the W2 cutover**, or Lemnaria left with nowhere to edit translations or its item names.
- An organization's created-row texts or its name appearing under another organization.
- A role written by `app_designs`. An `UPDATE` or `DELETE` on a tenant table granted to `app_provisioning`.
- A logo stored or served without re-encoding, or an SVG accepted.
- Lemnaria's rendered text, prices, kitchens, phone links, mail or presets changing (apart from §1).
- A cross-organization read other than the platform overlay (§5.2).
- Every M23 *Must not happen*.

## 3. What exists, and what M23 and M18 already deliver [src]

| Area | State |
| --- | --- |
| Staff routes | Pages `kitchens` (+`[id]`, `3d`), `audit`, `presets`, `translations`, `catalog/*`; APIs `api/staff/{kitchens,presets,prices,translations,audit}`. Scoped per organization by M18 |
| Capabilities | Administrator already holds `translation.edit`, `price.edit`, `preset.manage`, `user.manage` (the last used by no screen) |
| Navigation | `staff-page.ts` judges a capability per page; no organization kind |
| Proxy staff list | Already lists `team`; **not `settings`** (`proxy.ts`, `STAFF_SIGNED_IN_PAGES`) |
| Organization census | **M23 W1 built it**, `STAFF_API_ROUTES` included. M20 only adds the capability judgement |
| Translation routes | Six handlers under `api/staff/translations`, served through one module, `translation-handlers.ts` (`servedAsStaff`): the gate is one place |
| Settings row | `organization_settings` (`0057`, **on main and applied**): `locales`, `default_locale`, `display_name`, `notification_address`, three `uses_deployment_*` flags (owner-set only). **No `revision`, no phone.** `app_designs` has `SELECT` only |
| Settings reader | M23: per-organization, cached 30 s, no invalidation; unreadable hides the phone (ADR 0202) |
| Brand and mail sender name | Read `organizations.display_name` (the directory), **not** the settings row (M23 W2 D8, open question Qa) |
| Shop phone | M23 shows it only where `uses_deployment_shop_phone` (Lemnaria); the number is still the placeholder constant |
| Platform organization | Slug `platform`, kind `consumer`, id from `0036`. `0057` seeds its settings row. No host maps to it |
| Hosts | With no `TRUSTED_HOST_SOURCE`, every request resolves to the **fallback** organization (Lemnaria), whatever rows exist (`host-source.ts`, `organization-of-request.ts`). M23 Q4 keeps production that way |
| Translation overlay | Read by three paths: request (`loadEffectiveMessagesForRequest`), mail (`loadMailMessages`), job (`loadJobMailMessages`). A published `brand` override beats the organization's name |
| Translation rows | New organizations get a draft and version 1 from M23's seed. Organization 1 predates it: **[inf]** it has none; check before the copy step |
| Provisioning guard | `0060` refuses every insert into an existing organization. Its frozen header names **M20 W6** as the one that extends it, by a new migration |
| Sessions | `revokeAllForAccount` exists |
| Item names | The price dashboard writes one authored (Romanian) name and description per created row. **A Russian one exists only through the translations screen** (`created-row-overlay.ts`) |
| Empty states | Kitchens, audit, presets and the publish page already have them on `main` (`staff-kitchens-empty`, `staff-audit-empty`, `staff-presets-empty`, `publish-empty`) |
| Audit actions | A shape check only (`0020`); the closed list is in code. A new action needs no migration |
| Image library | `sharp` 0.35.5 is in `pnpm-lock.yaml`, only as `next`'s dependency; importing it adds a direct dependency |
| Ceiling | M23 W3 built `platform_rate_limit_counters` |

## 4. Entry gates and owner actions

| # | Gate | Blocks | Who |
| --- | --- | --- | --- |
| E1 | M23 merged. (M18's waves and ADR 0201 are met) | W1 to W7 | Coordinator |
| E2 | §9 Q1, Q2 (translations home, copy rule) | W2 | Owner |
| E3 | At least one administrator of organization 1, seeded per the grants runbook | W2 | Owner |
| E5 | **Organization 1 reachable on production**: `TRUSTED_HOST_SOURCE=host`, every Lemnaria host mapped first, a canonical host row for organization 1. A mapped row alone is **not** enough (§3). Needs the M18 gate (census, bounded resolver) closed, which M23 W1 is expected to do; verify at dispatch. A second plan adds a host row, never replaces one | W2 (not M20's close) | Owner |
| E6 | `app_provisioning`, its grants and `PROVISIONING_DATABASE_URL` on preview and production | W6 deploy | Owner |
| E7 | ADR for platform translations (amends 0188) accepted | W2 | Owner |
| E8 | Grants and new migrations applied before the code merges (the ADR 0203/0204 pattern) | W4, W5, W6 merges | Owner |

## 5. Design

### 5.0 Records this plan changes

| Record | Settled how |
| --- | --- |
| ADR 0188 | Amended (new ADR): one platform overlay; each organization keeps `createdRow.*` and `brand`, and edits only its item names |
| ADR 0197 d3, d9 | Kept: the platform organization is found by kind, never a literal; translation tables stay tenant tables |
| ADR 0198 d1, d7 | Note: the platform overlay is a second named cross-organization read (platform text, not organization data) |
| ADR 0172 | Note: `organization.manage`; `disabled_at`; invitations. Promoting an account stays the owner's |
| ADR 0201 | Amended at W6 (ADR 0206, the owner's to accept): the guard admits the holder of an invitation token. d2's grants are unchanged as proposed |
| ADR 0202 / M23 Qa | Settled at W4: which display name is authoritative (§5.4) |
| ADR 0163 d1 | Superseded at W4: the phone is per organization |
| ADR 0181 | Pattern reused for the logo, served publicly |

### 5.1 Pages per organization (W1; refusal of translations in W2)

One function, `staffPagesFor(capabilities, kind)`, decides the navigation:

| Page | Manufacturer | Consumer (platform) | Capability |
| --- | --- | --- | --- |
| kitchens, audit, presets | yes | yes | as today |
| catalog (6), shop-phone field, getting-started panel | yes | **no** (owner's price ruling; M21 gives it no price book) | `price.edit` |
| translations | yes; from the W2 cutover, **own item names only** | yes, everything but item names and `brand` | `translation.edit` |
| settings | yes | yes | `organization.manage` (new, administrator) |
| team | yes | yes | `user.manage` |

A page or API a kind does not have answers `404`, like an unknown path.

### 5.2 Platform translations (W2, merged after M20's close)

**Why apart.** Organization 1 is reachable on production only with `TRUSTED_HOST_SOURCE` set (E5), and M23 Q4 keeps the
fallback until G2. A milestone merges as one pull request (`WORKFLOW.md`), so keeping W2 inside M20 would either hold
the whole milestone until then or leave Lemnaria with nowhere to edit. W2 is therefore its own branch and pull request.

- **Lookup:** for every key **except `createdRow.*` and `brand`**, the published overlay of the organization of kind
  `consumer`; those two from the requesting organization's own overlay. So the copy cannot carry Lemnaria's `brand`
  override to others, and Lemnaria keeps it.
- **All three read paths** (request, mail, job). The job path holds only the job organization's executor, so the platform
  read gets its own, minted from a directory answer by kind, read-only, cached once per process.
- **Screen and routes:** on the platform host they refuse `createdRow.*` and `brand`; for a manufacturer they list and
  accept **only its own `createdRow.*` entries**. No new editor is built.
- **Copy step** (owner-run SQL, runbook, once per environment): seed organization 1's translation rows if absent, copy
  organization 2's latest published version without `createdRow.*` and `brand`. It first lists every override of M23's 22
  brand keys for the owner to read (a Russian text may spell the name in Cyrillic), and **stops** if any remaining text
  contains an organization's display name. It prints counts, a second run copies nothing, and it deletes nothing.

### 5.3 Empty states and first run (W3)

A brand-new organization renders a deliberate state on every staff and customer page. The staff empty states exist (§3)
and step 1 without presets is handled (`preset-offers.ts`); W3 checks them on a freshly provisioned organization, with
review and contact priced from version 1 and the privacy-notice placeholder (M23 Q8).
A stateless "getting started" panel (manufacturers only): review prices, set phone and address, share the link.
*Settled 2026-12-30 in the [W3 plan](M20-W3-first-run-plan.md) D1 to D7:* W3 ships the prices and share steps (and,
owner 2026-12-31, "create your first preset", D8 and D9); the phone step arrives with W4; there is no address step, since the sign-up's address is the notification address at birth.
The price criteria apply to manufacturers only; the consumer organization's customer side is M21's.

### 5.4 Settings (W4) and logo (W5)

- `/[locale]/staff/settings`: display name, languages, notification address, shop phone (manufacturers). Each save is a
  compare-and-set on a new `revision` with an audit row (ADR 0178; the new action is a code change only, §3).
- **Migration:** `shop_phone_e164` (nullable) and `revision`. **Grant:** `UPDATE (locales, default_locale,
  display_name, notification_address, shop_phone_e164, revision)` to `app_designs`, never the flags. New columns also
  join the settings reader, its checks, the fake, the price-dashboard export and its restore runbook.
- **Flags win.** Where a flag is true (Lemnaria only) the deployment's value is used and the field is read-only with a
  note. Moving Lemnaria to its own values is an owner-run step (copy values, clear flags) when the owner wants it. No
  seed of the placeholder number; Lemnaria's links stay byte-identical (§9 Q4).
- **Display name:** the settings row becomes authoritative for brand, header and mail sender; the directory's name is
  the fallback when settings are unreadable. `app_designs` gets no write on `organizations`, which has no row security.
  Lemnaria's two values must be equal before the switch (M23 already asks the owner to check).
- **Cache:** a save refreshes this instance's slot; others follow within 30 s. The page says so only if a test shows it.
- **Phone empty:** no call or WhatsApp control; never Lemnaria's.
- **Logo (W5):** PNG, JPEG or WebP up to 1 MiB, decoded and re-encoded to WebP ≤512 px, metadata stripped, SVG and
  undecodable refused. At most 2048×2048 input pixels and 5 s of decoding. Tenant table `organization_logos` (enabled, forced). `/api/organization/logo?r=<revision>` serves
  the request's organization. The upload route caps the body while streaming, checks `organization.manage` and the
  origin, rate limits, runs one or two decodes at a time (a 4-megapixel decode still costs hundreds of MB), never calls
  `sharp` on an upload before the re-encoder, and logs a refusal's category without the decoder's text. The logo is
  served with `nosniff` and cached by organization as well as revision. Shown in the staff frame and customer header; Lemnaria unchanged. `sharp` becomes a
  direct dependency at the lockfile's version (security review). Backup: record whether the table joins the export.

### 5.5 Team (W6; backlog 347)

- `/[locale]/staff/team`: staff list, pending invitations; invite, revoke, remove.
- **Table** `staff_invitations` (tenant, enabled, forced): e-mail normal form, role (`operator` | `administrator`),
  token hash, inviter, 7-day expiry, `accepted_at`, `revoked_at`. Written by `app_designs`. The mail links to the
  organization's canonical origin, from its own mail identity, and counts toward M23's mail limits.
- **Acceptance** on that host creates the account through M23's provisioning store (the only importer of its variable).
- **New migration replaces the `0060` function:** for `accounts` only, an insert into an existing organization passes
  only for the holder of a mailed token ([ADR 0206](../decisions/0206-the-provisioning-guard-admits-an-invited-account-only-for-its-mailed-token.md),
  Proposed). The accepting transaction carries the token; the database matches its hash, address, role and expiry,
  requires the inviter to still be an active administrator, locks the invitation and marks it accepted, all in that
  transaction. This path skips the id draw, so it **needs its own role check** (M23's W4 conditions).
- **One live invitation per address** in an organization (partial unique index). An account's address can change, so
  the unique account address does not by itself stop a second acceptance.
- **Removal = disable.** `accounts.disabled_at`, `UPDATE (disabled_at)` granted to **`app_designs`** under row security
  (not to `app_provisioning`, which would break ADR 0201's no-update premise and it chooses its own organization id).
  All sessions revoked, and every live invitation that member issued is revoked in the same transaction. A disabled account is refused at sign-in, **session read, password reset and e-mail change**.
- Self-removal is refused, and only an active, confirmed administrator, read under the lock, may remove anyone. So the
  last administrator cannot be removed, also when two race.
- An address that already has an account here is refused (ADR 0172's promotion residual). A role change is
  owner-run in M20 (§9 Q6).

### 5.6 Remaining ceilings (W7; M18 Q7 (b))

Preset creation, design mint and save gain a platform ceiling in M23's counters table.

## 6. Waves

Numbers W1 to W7 are kept because M23's records and `0060`'s frozen header cite them. Each row is at most five items;
a wave over about five production files is sliced in its dispatch plan with a mini-review.

| Wave | Items | Tier | Needs |
| --- | --- | --- | --- |
| **W0 Ahead of M23** | (1) domain: `organization.manage` and pure `staffPagesFor`; (2) domain: invitation, last-administrator and language-selection rules (display name and address checks are M23's); (3) an unwired logo re-encoder with its tests (`sharp`); (4) ADR drafts and the owner pictures (settings, team, logo header) | (1)–(3) Full; (4) none | **Nothing.** `main` only |
| **W1 Navigation** | (1) navigation from `staffPagesFor` with the kind (translations unchanged until W2); (2) catalog pages and APIs `404` for the consumer organization; (3) `settings` and `team` page names, `settings` in the proxy list; (4) capability judgement added to M23's organization census | Full | E1, W0 |
| **W3 First run** | (1) getting-started panel; (2) staff and customer pass on a freshly provisioned organization, fixing what it finds | Light + visual | W1 |
| **W4 Settings** | (1) migration and grant; (2) settings store write with CAS and audit, reader, fake, export; (3) page and API; (4) phone resolution (flag, else column) and launch gate over manufacturers, and the getting-started panel's phone step, hidden once the effective phone is set ([W3 plan](M20-W3-first-run-plan.md) D1); (5) brand and sender name from settings | Full + visual | W1; E8 |
| **W5 Logo** | (1) table and store; (2) upload API; (3) public route; (4) header and staff frame | Full + security + visual | W4; E8 |
| **W6 Team** | (1) migration: invitations, `disabled_at`, guard replacement, grants; (2) invite, revoke, list, mail; (3) accept through the provisioning store; (4) remove and guards; (5) disabled refused on all four paths | Full + security + visual | W1; E6, E8. Independent of W4 and W5 |
| **W7 Proof and close** | (1) IDOR suite generated from the route census (`api/staff/*`, `api/account/*`, M21's and M20's new routes); (2) host swap; (3) remaining ceilings; (4) two-organization e2e on M23's journey harness; (5) test audit | Full + security | W1, W3–W6 |
| **W2 Platform translations** (own branch and pull request, after the close) | (1) organization of kind `consumer` from the directory; (2) the split lookup on all three paths, cached once, census entry; (3) copy-step runbook and SQL; (4) screen and routes: platform refuses `createdRow.*` and `brand`, a manufacturer gets only its item names | Full + security | M20 closed; E2, E5, E7, E3 |

W4 and W6 can run in parallel after W1 only if their shared files are owned per
[agent coordination](../best-practices/agent-coordination.md) (`proxy.ts`, message files, `staff-shell.tsx`,
persistence `index.ts`).

**Reading per dispatch** (plus §2 and the §5 part). QA adds ADR 0197 d2, d6 and
`best-practices/engineering-conventions.md`; security reviewers add ADR 0201 d2, d5.

| Wave | Records and code | Mockups (`docs/design/mockups/`) |
| --- | --- | --- |
| W0, W1 | ADR 0172 (roles), 0173; M23 §5.0; `staff-page.ts`, `staff-admission.ts`, `require-capability.ts` | — |
| W2 | ADR 0188 (whole), 0197 d3, d9, 0198 d1, d7; `effective-messages.ts`, `translation-created-rows.ts`, `created-row-overlay.ts`, `translation-handlers.ts` | `Traduceri.dc.html` |
| W3 | ADR 0185, 0186, 0178; `preset-offers.ts`, `active-price-book.ts` | `Bucatarii clienti.dc.html`, `Presete administrare.dc.html`, `Lemnaria Dashboard.dc.html` |
| W4 | ADR 0163, 0164, 0178, 0202; M23 §5.2, §5.6 and its W2 plan | `platform/OrgBranding.dc.html` |
| W5 | ADR 0181; roadmap G2; research 03 §6.2 | `platform/OrgBranding.dc.html` |
| W6 | ADR 0172 (sessions, tokens, d7), 0187, 0201; M23 §5.4; `session-lifecycle.ts`, `email-token.ts`, the grants runbook, `application-role-privileges.test.ts` | `Personal.dc.html` |
| W7 | M18 W9-5; ADR 0006, 0151, 0197 d2, d4, d6 | — |

## 7. Acceptance criteria

**Milestone-wide** (and again for W2's own pull request)
- **M-1** Lemnaria's e2e passes with no spec edited (in W2: only the translations-screen specs); its effective messages
  in `ro` and `ru`, its mail and its phone links are identical before and after.
- **M-2** The IDOR suite passes for every route in the census; a route without a case fails it.
- **M-3** A census of executors minted for an organization other than the request's finds nothing at M20's close and
  only the platform read after W2 (and ADR 0198's send if it exists); a planted one fails.

**W0** `staffPagesFor` property over every capability set and both kinds: the consumer organization never gets a catalog
page, and a page appears only with its capability. Translations is listed for both kinds (a manufacturer's is narrowed
in W2, not hidden). Invitation rules refuse expired, revoked and accepted invitations; removal rules refuse self and the
last active administrator. The language rule takes the platform's locale list as an argument (M21 adds `en`). The logo
re-encoder meets W5's property, and nothing imports it yet.

**W1** The consumer organization's kitchen list, kitchen page and 3D view show only sent kitchens; an unsent one is
not found (Q5). The census fails on a planted staff handler that judges no capability. The consumer organization gets `404` on
every catalog page and API.

**W2**
- Under A and B the message overlay is the platform's (one cache entry); A's `createdRow` and `brand` never appear
  under B, on request, mail and job paths.
- After the copy, Lemnaria's messages are identical; organization 1's version holds no `createdRow.*` or `brand`; a
  second run copies nothing; a planted organization name stops it.
- A publish on the platform host shows on A's and Lemnaria's hosts within ADR 0188's bound; with organization 1's
  overlay unavailable every organization renders the files and no page fails.
- A manufacturer's screen lists only its own item names, and its routes refuse any other key. Its Russian item name
  saved there still renders on its pages.

**W3** On a freshly provisioned organization every staff and customer page answers `200` with its named state and logs
no error. Panel steps hide once true; nothing is stored. Captures at 390×844 and 1440×900.

**W4**
- Stale revision: conflict, no audit row. Current: one row and one audit row in one transaction.
- Removing the last language, or the default without another, is refused; M23 W2-2, W2-3 still hold.
- `app_designs` cannot write a flag (privilege test). A flagged field is read-only and a crafted request is refused.
- A's links use A's phone; with none, no control. The saved name is what A's pages and mail say.
- The launch gate fails while a manufacturer's effective phone is the placeholder.

**W5** Property over SVG, polyglot, oversized, undecodable and EXIF-GPS files: only decodable rasters are stored, all
WebP ≤512 px with no metadata; served bytes equal stored. B's logo is never served on A's host. Lemnaria's header is
unchanged.

**W6**
- Invite then accept creates exactly one account in that organization with that role and a verified address.
  `app_designs` still cannot write `role`; `app_provisioning`'s grants on tenant tables are unchanged.
- As `app_provisioning`, an account insert into an existing organization without a matching live invitation, with a
  higher role, or after expiry or revocation, is refused by the database.
- A token on another organization's host is not found.
- The invitations migration bounds `expires_at` (at most 7 days after creation): a stored `infinity` is read as a finite
  far date and would never expire.
- The documented undo re-enables a disabled member, and is run by the operator of the platform, never by the app.
- The invitation refusal is the same whatever accounts exist in other organizations.
- A removed member's next request is anonymous; sign-in, reset and e-mail change are refused. Last administrator and
  self-removal are refused, under concurrency too.
- An existing address cannot be invited; the same address elsewhere is unaffected.
- An operator gets the existing in-shell `403` on the team and settings pages and `403` on their APIs; `404` is only for
  a page the organization's kind lacks.
- As `app_provisioning`, an insert without the token is refused even with a live invitation; a token is accepted once.
- Disabling a member revokes their invitations; an invitation whose inviter is no longer an active administrator is
  refused; a second live invitation for an address is refused.

**W7** IDOR suite and two-organization e2e pass; ceilings count across organizations; `pnpm ci:local` green; no "cannot
fail" audit finding open.

## 8. QA focus

A handler missed by the kind check; an overlay cache keyed by the requester, or a read path still on the old lookup; a
phone or name falling back to Lemnaria's; a stale save that still audits; a decoder accepting an unasked format; an
invitation granting a higher role; a disabled account with a live session; two administrators removing each other; a
route census and case list derived from the same source.

## 9. Decisions

**Decided under the owner's 12-hour delegation** (2026-12-27 to 2026-12-28 10:56 EET: the owner told the coordinating
session to ask the advisor wherever a decision is needed and to follow its recommendation; relayed by that session,
which confirmed these). Each may be revisited by the owner.

| # | Decision | Blocks |
| --- | --- | --- |
| Q1 | Translations are edited by staff of organization 1 on a `platform.<apex>` host (test: `platform.sirbu.xyz`). They move only when production serves by host; the rest of M20 ships before, and W2 follows as its own pull request | W2 |
| Q2 | Lemnaria's published texts become the platform's, copied once; its brand and item names stay its own. Production's one published set was `{}` on 2026-12-27 (relayed, not read here), so nothing to copy yet: re-read it and the draft row when W2 starts. Any production copy is an owner step | W2 |
| Q3 | An organization's item names are its own; it keeps the translations screen for those only | W2 |
| Q4 | Lemnaria's address and phone are read-only in settings until a one-off owner-run switch | W4 |
| Q5 | The consumer organization has kitchens, presets, audit, translations, settings and team; no price dashboard, no phone. Its staff see **only kitchens that were sent**, never private unsent ones | W1 |
| Q6 | Removing a member disables, never deletes. Disabling ends their live sessions, the last administrator cannot be removed, and an operator has a documented undo (runbook). No re-enable or role change in the app | W6 |
| Q7 | Inviting an existing client's address is refused. The refusal looks only at the inviter's own organization and reveals nothing about accounts elsewhere | W6 |
| Q8 | Lemnaria's header keeps its wordmark; others show their logo, else the name | W5 |
| Q9 | No shop phone means no call or WhatsApp control; the launch gate counts it only once the shop is public | W4 |
| Q10 | No change to what operators may do with prices | — |

**Not decided under the delegation:** how the ADR 0201 guard admits an invitation (§5.5). The owner accepted that record
personally, so it is drafted as Proposed ([ADR 0206](../decisions/0206-the-provisioning-guard-admits-an-invited-account-only-for-its-mailed-token.md))
and **blocks W6 only**.

## 10. Files likely to collide [src]

| With | Files | M20 waves |
| --- | --- | --- |
| Both M21 and M23 | `proxy.ts`, `messages/{ro,ru}.json`, `ro.d.json.ts`, `i18n/content.ts`, golden i18n counts, `contact-screen.tsx`, `lead-notification.ts`, `read-organization-or-refuse.ts` (M21 adds the kind there), both packages' `index.ts`, the log and module-state censuses, `vitest.setup.ts`, `application-role-privileges.test.ts` | W1–W6 |
| M23 only | `staff-shell.tsx`, `translation-handlers.ts`, `effective-messages.ts`, `translation-mail-preview.ts`, `sign-in.ts`, `account-store.ts`, shop-phone call sites, settings, provisioning and export files | W1, W2, W4, W6 |
| M21 only | The grants runbook (M21 and M20 append), ADR 0172 and 0197 dated notes, `decisions/README.md` | W6, docs |
| Neither | `staff-paths.ts`, `staff-page.ts`, `capabilities.ts`, staff screens | W0 |

W0 adds no message key; the first M20 wave that does recounts the golden i18n figures.

## 11. Risks

| Risk | Mitigation |
| --- | --- |
| W2 locks Lemnaria out of translations | W2 merges apart from M20 and waits for E3 and E5 |
| The platform read becomes a general cross-organization path | One read, minted by kind, census M-3, security review |
| Lemnaria's text or name drifts or spreads | `brand`/`createdRow` excluded in code, copy preflight, M-1 |
| Logo upload as attack surface | Re-encode, SVG refused, size cap, review |
| Invitations widen the provisioning role | Insert only; guard needs a live invitation; privilege test on the exact grant set |

## 12. Close

Run each wave's tests and quote them; `pnpm ci:local`; the test audit; a browser pass from sign-up to first received
request at 390×844; the scribe updates STATUS, the roadmap L3 row and the archive.
