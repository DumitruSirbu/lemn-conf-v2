# Platform roadmap — from one shop's configurator to a white-label platform and a consumer product

Date: 2026-12-11. Author: the architect, from the owner's intent (relayed by the coordinator) and the five research
reports in [`research/2026-12-platform/`](research/2026-12-platform/README.md). **This is a program plan, not a
record of anything built.** Only the next milestone is planned in detail:
[`milestones/M18-multi-tenant-foundation.md`](milestones/M18-multi-tenant-foundation.md) (phase P1). Every other
phase is a backlog entry per work item ([`backlog/open.md`](backlog/open.md), entries 342–376) until it is planned.
A dated ADR beats anything here.

**Evidence tiers.** **[owner]** the owner in chat, 2026-12-11, relayed (*"owner, 2026-12-11, relayed"*). **[doc]**
a research report, by number and section; its own labels (fetched, snippet, estimate…) travel with it. **[src]** read
in this tree at `56e4a91b`. **[inf]** the architect's reasoning.

## 1. What the owner asked for [owner]

| Key | Intent |
| --- | --- |
| A | White label: manufacturers ("organizations") sign up, pay a subscription, get the configurator on `slug.<platform-domain>` or their own domain, link it from their site or Instagram, and collect orders. Each sets its own prices. All tables and logic carry `organization_id`; Postgres RLS isolates organizations. |
| B | The consumer platform is organization 1: end users worldwide, no prices in their own editor, paid with credits (a free allowance such as one new kitchen a day; cheap packs, about $5 for 10–20 credits; credits for extra kitchens and Full-HD photoreal renders). Pricing not final. |
| C | Lead marketplace (accepted 2026-12-11): "who can build this?" lists subscribed manufacturers serving the consumer's location; one click sends the configuration to a manufacturer and shows that manufacturer's approximate price from its own price book. Featured promotion is a subscription perk. Ads, ideally for local manufacturers, are being considered. |
| D | A marketing site on the apex domain (short GIFs or videos, examples) linking to the configurator on a subdomain, with accounts as today. |
| E | Photoreal renders (Full HD and above, several angles) as a paid feature. |
| F | Other end-user monetisation (report 02 §6). |
| G | GDPR and a good security baseline for worldwide operation. |
| H | **Ruling:** Lemnaria gets its own organization. Organization 1 is the initially empty consumer organization; every existing row is assigned to Lemnaria's new id (for example 2), not to 1. |
| I | Focus: a big backlog for everything; only the next milestone planned in full. |

## 2. The product model

- **Organization** — the tenant. Two kinds: `manufacturer` (a white-label shop, Lemnaria included) and `consumer`
  (exactly one: organization 1). Every tenant row belongs to one organization; RLS enforces it
  ([ADR 0197](decisions/0197-the-platform-is-one-shared-schema-of-organizations-isolated-by-row-level-security-org-1-is-the-consumer-platform-and-lemnaria-is-its-own-organization.md)).
- **Organization 1, the consumer platform.** Worldwide end users design kitchens without prices, pay in credits, and
  may send a design to a manufacturer (§5). Its presets and translations are the platform's own. Empty at P1's close.
- **Lemnaria** is an ordinary manufacturer organization (id 2) that owns every row that exists today: its price book,
  catalogue availability, staff, presets, translation overlay, designs, accounts, contact requests and its shop number
  [owner, H]. Its users see no change in P1.
- **People.** An account belongs to exactly one organization; the same e-mail at two organizations is two accounts.
  A manufacturer's customers are accounts of that manufacturer; consumers are accounts of organization 1; staff
  (`operator`, `administrator`, ADR 0172) are per organization.
- **Platform super-admin** — a separate principal on a separate host with MFA; support work runs inside a named
  organization's context and is audited; only creation, billing reconciliation and purge cross organizations, through
  a separate role the public app never loads (P2).
- **Hosts.** An organization is reached by its `slug.<tenant-apex>` subdomain or a verified custom domain, resolved
  server-side from the request's host. Cookies stay host-only. The marketing site lives on the platform apex (§1 D;
  the apex topology is OD-5).
- **Data-protection roles** [doc: 03 §2]: the platform is a processor for each manufacturer organization's data and the
  controller for organization 1's; a marketplace send is a transfer between controllers, consented per recipient.

## 3. Phases

Sizes are rough wave counts at this repository's ≤5-items-per-wave discipline [inf]; they are not estimates of time.

| Phase | Goal | Depends on | Blocked by owner decisions | Size | Research |
| --- | --- | --- | --- | --- | --- |
| **P1 Multi-tenant foundation** (M18) | Organizations, `organization_id` everywhere, RLS, scoped persistence, host → organization, Lemnaria as organization 2, no visible change | M17 merged (recommended) | ADR 0197 acceptance; M18 Q1 (three telemetry tables) | **13 waves, planned** | 01 §3, §4, §7 |
| **P2 Organization self-service** | Sign-up and onboarding, super-admin, subdomains, custom domains, branding and settings, staff invitations, lifecycle and suspension, export and deletion, per-organization limits and mail | P1; gate G2 before the first external organization | OD-3 mail, OD-4 domain, OD-5 topology, OD-6 hosting | 12–16 | 01 §1, §2, §5, §6; 03 §6.2 |
| **P3 B2B billing** | A provider-neutral billing port, subscriptions and entitlements, a worldwide card rail and a Moldovan rail, dunning tied to the lifecycle | P2 (lifecycle) | OD-1 entity, OD-2 provider, OD-8 tier prices | 5–7 | 02 §0, §1, §4 |
| **P4 Consumer organization 1** | The no-price consumer editor, consumer accounts, a credit ledger, the free daily allowance, credit packs and the withdrawal flow | P1; P3's payment port; gate G4 | OD-1, OD-2, OD-7 credits, OD-12 languages | 8–10 | 02 §2, §3; 03 §3.4, §4 |
| **P5 Lead marketplace** | Directory by service area, per-recipient consent, the cross-organization send and estimate (§5), the lead inbox, featured placement | P2 (manufacturers exist), P4 (consumers exist); gate G5 | OD-11 marketplace model; ADR 0198 acceptance | 8 | 02 §5; 03 §2.3 |
| **P6 Photoreal renders** | Server glTF export, a Blender Cycles worker on serverless GPU, render jobs with credit hold, capture and release | P4 (ledger) for consumers; P3 for B2B quotas. The benchmark (P6.1) depends on nothing | OD-7 (1 or 2 credits per render), OD-14 GPU region | 1 spike + 6 | 04 §2, §5–§8 |
| **P7 Marketing site and domain** | The apex site, examples and short videos, legal pages, the configurator on a subdomain | OD-4; links into P2 sign-up and P4 | OD-4, OD-5 | 3–4 | 05 |
| **P8 Compliance and security** | **Gates, not a last phase**: G2 before the first external organization, G4 before the consumer launch, G5 before the marketplace, G9 before ads, and the platform launch gate | Each gate precedes the launch of the phase it names | OD-1 (DPA party, Art. 27 representative), OD-3 | Spread across phases | 03 §2, §4, §6, §8 |
| **P9 End-user upsells and ads** | Build-pack PDF, 360° and 4K renders, AR export, affiliate links, sponsored manufacturer cards; programmatic ads only if ruled | P4, P6; G9 for ads | OD-9 ads | Per item | 02 §5.5, §6 |

### Gates (P8), with the phase each blocks [doc: 03 §8 unless marked]

| Gate | Before | Contents |
| --- | --- | --- |
| **G2** | The first organization other than Lemnaria goes live (P2) | Art. 28 DPA from the Commission's 2021/915 clauses, B2B terms, a sub-processor page; a mail provider with a DPA (OD-3); Vercel Pro (the DPA covers Pro and Enterprise only) and functions pinned to `fra1`, or the equivalent on the chosen host (OD-6); MFA for staff and super-admins; the route-level IDOR suite (every tenant route, host swap); the audit log covering impersonation; logo uploads re-encoded, SVG refused; custom-domain TXT verification and removal on churn; records of processing; the 72-hour breach runbook |
| **G4** | Organization 1 opens to the public (P4) | Consumer privacy policy and B2C terms (credits, withdrawal); age gate (16+ or 18+); cookie consent if any non-essential cookie; self-serve export and delete (backlog 335's GDPR waves); retention jobs; an Art. 27 EU representative if the entity stays Moldovan; webhook signature checks |
| **G5** | The marketplace opens (P5) | Per-recipient consent receipts; controller-to-controller terms for manufacturers; a lightweight DPIA; a DSA platform-duty check (trader traceability) |
| **G9** | Any ad (P9) | A certified IAB TCF CMP and Consent Mode v2 for personalised ads; never on white-label organizations |
| **Launch** | Public launch of anything multi-tenant | External pen test (tenancy, auth, domains, payments, webhooks); Neon PITR raised to 7 days; encrypted EU backups and a timed restore drill; secret scanning, dependency audit; error monitoring in the EU with PII scrubbing; edge rate limits and bot protection on forms; SEC-001 (ADR 0019); `pnpm gate:launch-placeholders` |

M9 (*delivery preparation*, a stub) already owns the launch gate, the host and the providers for one shop. **The
architect recommends re-planning M9 as P8's launch gate** rather than running both; that is the owner's call (OD-13).
The two planned M8B follow-ups (login back-off; the `@lemnaria.md` sender) are unaffected by P1 but the sender is
superseded in scope by OD-3 if the platform needs one mail provider for every organization.

### Dependency diagram

```mermaid
flowchart LR
  M17[M17 merged] -.recommended.-> P1
  P1[P1 Foundation\nM18] --> P2[P2 Org self-service]
  P2 --> P3[P3 B2B billing]
  P1 --> P4[P4 Consumer org 1]
  P3 -->|payment port| P4
  P2 --> P5[P5 Lead marketplace]
  P4 --> P5
  P4 -->|credit ledger| P6[P6 Renders]
  P3 -.B2B quotas.-> P6
  S61[P6.1 Render benchmark] --> P6
  OD4{{OD-4 domain}} --> P7[P7 Marketing site]
  OD4 --> P2
  P4 --> P9[P9 Upsells and ads]
  P6 --> P9
  G2[[G2]] --> P2
  G4[[G4]] --> P4
  G5[[G5]] --> P5
  G9[[G9]] --> P9
```

**Order of work [owner, I; the sequence is the architect's recommendation].** M18 now. Then P2, because P3–P5 all
need organizations that exist and can be reached. Two tracks can run beside P1/P2 without touching their files: the
render benchmark (P6.1), and the marketing site's content once the domain is chosen (P7). P4 and P5 wait for the
entity and provider decisions (OD-1, OD-2) more than for code.

## 4. Work items outside M18 (each is a backlog entry)

| Item | Phase | Backlog |
| --- | --- | --- |
| Platform super-admin, impersonation, the `BYPASSRLS` platform role | P2 | 342 |
| Organization sign-up and onboarding (slug rules, seeded singletons, default price book copy, trial) | P2 | 343 |
| Tenant subdomains: wildcard, PSL entry, fallback organization turned off in production | P2 | 344 |
| Custom domains: own TXT challenge, provider domain API, canonical host, removal on churn | P2 | 345 |
| Branding and organization settings: logo, colours, fonts, currency and rounding, time zone, notice address, canonical origin | P2 | 346 |
| Staff invitations and seats per organization | P2 | 347 |
| Organization lifecycle: states, suspension page, export, deletion and purge | P2 | 348 |
| Per-organization rate limits; whether an `[org]` route segment is needed for caching | P2 | 349 |
| One platform mail sender with per-organization identity | P2 | 350 |
| Billing port, subscription state and entitlements | P3 | 351 |
| Worldwide card rail (Polar, subject to written approval) with verified, idempotent webhooks | P3 | 352 |
| Moldovan B2B rail: maib e-commerce and bank invoices in MDL | P3 | 353 |
| Consumer editor without prices, consumer accounts, English | P4 | 354 |
| Credit ledger (append-only, cached balance, debt state) | P4 | 355 |
| Free daily allowance and abuse controls | P4 | 356 |
| Credit packs, withdrawal flow, unused-pack refunds, regional tiers | P4 | 357 |
| Manufacturer directory, service areas, marketplace opt-in | P5 | 358 |
| Cross-organization send with per-recipient consent and the estimate (ADR 0198) | P5 | 359 |
| Lead inbox in the manufacturer's organization; consumer withdrawal | P5 | 360 |
| Featured placement and lead fees (billed outside a merchant of record) | P5 | 361 |
| Render benchmark spike (report 04 §8) | P6 | 362 |
| Server-side glTF export and the render manifest | P6 | 363 |
| GPU render worker (Blender Cycles) and EU object storage | P6 | 364 |
| Render jobs, credit hold, capture and release, B2B quotas, camera and lighting presets | P6 | 365 |
| Marketing site on the apex | P7 | 366 |
| Platform domain: registrar price, trademark clearance, DNS | P7 | 367 |
| Gate G2 | P8 | 368 |
| Gate G4 | P8 | 369 |
| Gate G5 | P8 | 370 |
| Platform launch gate (with M9 and SEC-001) | P8 | 371 |
| Build-pack PDF | P9 | 372 |
| 360° and 4K renders, AR export | P9 | 373 |
| Affiliate links | P9 | 374 |
| Ads and sponsored manufacturer cards | P9 | 375 |
| Foreign keys on the six tables that refer by id without one (ADR 0197 d10) | P1 follow-up | 376 |

## 5. The cross-organization estimate (intent C)

**The research does not cover this.** An organization-1 design must be priced with organization N's price book and
availability, while RLS forbids organization 1's context from reading organization N's rows. Recorded as
[ADR 0198](decisions/0198-a-marketplace-send-copies-the-design-into-the-manufacturers-organization-and-the-consumer-keeps-only-an-estimate-that-names-what-is-unpriced.md)
(Proposed). In short:

1. **No live cross-organization read, no `SECURITY DEFINER`, no `BYPASSRLS`.** One named server operation, *send to
   manufacturer*, is the only code that runs under two organizations' contexts, one transaction each (or one
   transaction with two `set_config` statements, if M18 W0's S0.5 shows that re-scopes; ADR 0198 decides after it).
2. **The snapshot goes into the receiving organization.** Under organization N's context the operation writes a copy
   of the design document (frozen, no write token) and a lead row shaped like today's `contact_submissions` snapshot
   (design document plus estimate, ADR 0150's pattern), with the consent receipt. Organization N owns the row under
   its own RLS; its existing staff kitchen pages show it. The consumer's later edits never reach it; sending again is
   a new lead.
3. **The consumer keeps a narrow read-back, written into organization 1 at send time:** recipient organization,
   display name, the estimate's total (or range), the list of unpriced items, the book's version label, the currency,
   and the time. Organization 1 never reads organization N again for it.
4. **The estimate says what is unpriced instead of refusing.** Today the review refuses a cabinet the shop does not
   supply (ADR 0148, ADR 0150). That rule stays for an organization's own customers. The estimate is a **separate
   I/O-free domain function** over the same book: it prices what organization N offers and lists every placement or
   finish it cannot price, with a reason (`not-offered`, `finish-not-offered`, `no-price`). It never refuses. This is
   possible because the catalogue is code shared by every organization [src: `configurator-domain/src/catalog.ts`]
   and the book is a parameter (ADR 0062).
5. **Open questions** (ADR 0198 §*Open*): exact total, rounded, or a range; whether repeated sends can scrape a
   price book (rate limit per consumer and recipient, totals only, no per-line prices); currency per organization
   (ADR 0175's 10-lei rounding is Lemnaria's); whether a send is re-priced when the book changes (ADR 0157's
   analogue); when contact details reach the manufacturer (on send, or on acceptance with a lead fee); how many
   recipients per design; whether the manufacturer may decline; what the consumer sees after withdrawal.

## 6. Owner decisions that block phases

Listed, not decided. Each carries the research's recommendation.

| # | Decision | Blocks | Research recommendation |
| --- | --- | --- | --- |
| OD-1 | Operate through an EU legal entity, or a Moldovan one only | P3, P4, P8 (DPA party, Art. 27) | An EU entity if EU manufacturers or EU card payments are part of year one; otherwise an Art. 27 EU representative and SCCs Module 2 in the DPA [03 §3.3]. Check Moldova IT Park with an accountant [02 §1.5] |
| OD-2 | Payment provider | P3, P4, P5 fees | Polar (merchant of record) for worldwide cards and credit packs, **after written approval** of prepaid credits and renders under its acceptable-use policy; maib or bank invoice for Moldovan B2B; Paddle as B2B backup. Stripe does not serve a Moldovan entity. Marketplace fees, featured placement, ads and human services cannot go through Polar or Paddle [02 §0, §1] |
| OD-3 | Mail provider with a processor agreement | P2 (any organization's mail), G2, G4 | Today's sender is a consumer Gmail account with no DPA (ADR 0164). Options: Resend (EU sending, US logs), Google Workspace under its DPA, the domain provider's mail if it offers a DPA [03 §0 item 3] |
| OD-4 | Platform domain name | P2 subdomains, P7 | spaziro.com, korpika.com, dulapo.com (registry-free on 2026-12-11); **trademark not cleared**, registrar premium status not checked [05] |
| OD-5 | Tenant subdomains on the marketing apex, or on a separate tenant apex | P2, P7 | Report 01 §1.3 puts tenants on their own apex (with a PSL entry) and staff, admin and marketing elsewhere, against cookie tossing; intent D puts marketing on the apex and the configurator on a subdomain. Both can hold with host-only cookies; the PSL entry is what decides |
| OD-6 | Hosting: stay on Vercel for the platform, or leave as the owner intends | P2 custom domains and wildcard, G2 | The research assumes Vercel Pro throughout (Domains API, wildcard certificates, Firewall, BotID) [01, 03]; the owner said *"in the end I will migrate from Vercel"* (backlog 306) and leaned to a VPS (M9 Q21, Q22). Custom domains on another host need another certificate path (e.g. Cloudflare for SaaS [01 §1.6]) |
| OD-7 | Credit pricing and tokenomics | P4, P6 | Report 02: packs $5/10, $12/30, $25/75; **2 credits** per Full-HD render. Report 04: **1 credit** per Full-HD image at €0.60–0.80. Unresolved; benchmark first (P6.1) |
| OD-8 | B2B tier prices | P3 | €49 / €149 / €399 a month (Starter, Pro, Business), every row a design inference [02 §4.2] |
| OD-9 | Ads at all | P9 | No programmatic ads in the editor or on any white-label organization; sponsored manufacturer cards sold directly; AdSense only on a content section, if one exists [02 §5.5] |
| OD-10 | The three telemetry tables (M18 Q1) | M18 W2 for those tables only | Platform tables (ADR 0197 d9) |
| OD-11 | Marketplace model | P5 | Subscription with included leads, then lead credits; at most 3 recipients chosen by the consumer; contact released on acceptance [02 §5.2, §5.3] |
| OD-12 | Consumer languages | P4 | Not researched. Romanian and Russian are the only locales [src: `i18n/routing.ts`]; a worldwide product needs at least English (ADR 0095) |
| OD-13 | M9's fate | P8 | Re-plan M9 as the platform launch gate [inf] |
| OD-14 | GPU region for renders | P6 | An EU region or EU-pinned serverless GPU (+15–75 % on Modal) [04 §6] |

## 7. What the research got wrong or left unsupported

Found while planning; the reports are research, not decisions, and stay as written.

1. **Report 01 §4 and its sketch backfill to organization 1** ("org 1 as the platform's own shop"). Contradicts ruling
   H; ADR 0197 d3 records the correction.
2. **Report 01 §4 step 6, `CREATE INDEX CONCURRENTLY`**: cannot run through this repository's runner, which wraps
   each file in a transaction [src: `migrate.ts:169`].
3. **Report 01 §3.1's `app_runtime`** is a new name for the existing `app_designs` (ADR 0008), not a new role.
4. **Report 01 §3.2's HTTP-driver scoping** is labelled inference by the report itself; M18 W0 tests it.
5. **Report 01 §1.2's `/[org]/[locale]` rewrite** rests on per-organization static caching; no `[locale]` route is
   prerendered today (ADR 0188 [build]). Deferred.
6. **Report 01 §6 maps lifecycle states from Stripe**, which report 02 §1.1 finds unavailable to a Moldovan entity.
7. **Reports 01 and 03 assume Vercel** for domains, certificates, firewall, bot protection and blob storage; the owner
   intends to leave Vercel eventually (backlog 306; M9 Q21, Q22). Not an error in the reports; a conflict for OD-6.
8. **Report 03 §0 item 6 lists Lemon Squeezy** as a merchant-of-record option; report 02 §1.2 finds it closed to new
   sign-ups and stopping on 2027-03-31.
9. **Report 03 §5 says to keep the proxy free of database calls**; the existing proxy already reaches the database
   through the page limiter (ADR 0156), and P1's host resolver reads one cached row. A tension to measure in P2, not a
   rule to adopt.
10. **Report 01 §2's `users` sketch** (`capability_set in ('customer','staff','admin')`) does not match this
    repository's `accounts.role in ('client','operator','administrator')` (ADR 0172). The repository's model carries
    over.
11. **Reports 02 and 04 disagree on render pricing** (2 credits against 1); already flagged in the research README.
12. **Report 02 §2.1 needs interactive transactions** (`FOR UPDATE`) for the ledger, which the Neon HTTP driver does
    not offer [doc: 01 §3.2]. Not an error; a dependency of P4 on M18 W0's fallback path.
13. **None of the reports addresses the cross-organization estimate** (§5).

## Mockups

Draft screens for P2–P7: [`design/mockups/platform/`](design/mockups/platform/README.md).
