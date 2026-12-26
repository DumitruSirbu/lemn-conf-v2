# Platform roadmap — from one shop's configurator to a white-label platform and a consumer product

Date: 2026-12-11; revised the same day after an independent review of ADR 0197, ADR 0198 and M18
([`research/…/review-2026-12-11-adr-0197-0198-m18.md`](research/2026-12-platform/review-2026-12-11-adr-0197-0198-m18.md))
and research reports 06 (maib) and 07 (EU hosting); revised again for the owner's rulings on M18 Q1 (rate limits per
organization) and Q6 (no soak), and for report 08 (international payments) with the owner's ruling that maib stays the
default provider; revised again for the owner's launch-first ruling (§0: launch for feedback, payments behind a mocked
provider, the real provider last). Author: the architect, from the owner's intent (relayed by the
coordinator) and the eight research reports in [`research/2026-12-platform/`](research/2026-12-platform/README.md). **This is a program plan, not a
record of anything built.** M18 (phase P1) is done:
[`milestones/M18-multi-tenant-foundation.md`](milestones/done/M18-multi-tenant-foundation.md). The launch milestones of §0
are planned as M23, M20, M21 and M22 in [`milestones/`](milestones/README.md). Every other
phase is a backlog entry per work item ([`backlog/open.md`](backlog/open.md), entries 342–377 and 380–383) until it is planned.
A dated ADR beats anything here.

**Evidence tiers.** **[owner]** the owner in chat, 2026-12-11, relayed (*"owner, 2026-12-11, relayed"*). **[doc]**
a research report, by number and section; its own labels (fetched, snippet, estimate…) travel with it. **[src]** read
in this tree at `56e4a91b`. **[inf]** the architect's reasoning.

## 0. Launch first, payments mocked (owner ruling, 2026-12-11) — this section governs the order of work

The owner, 2026-12-11 (relayed, condensed): launch the platform first and gather interested people for feedback;
only after that implement real payments and decide what a payment unlocks. *"Replacing a payment provider should be
easy"*: payments are built behind the port in §3 with a mock provider, and the real provider is wired at the end.
Credits stay the consumer currency. Paid extras named so far: renders, more kitchen generations per day than the free
limit, and **additional cabinet types** shown to everyone but usable only with credits or a subscription. Translations
stay platform-wide; an organization only **chooses, at sign-up, which of the platform's languages its subdomain
supports**. **This section supersedes §3's *Order of work* paragraph and re-cuts P2–P4 into the milestones below.**
§3's phase descriptions and §4's work items stay as the detail each milestone draws from [owner; the cut is the
architect's recommendation, to be planned one milestone at a time per §1 I].

| # | Milestone | Draws from | Delivers | Waits on |
| --- | --- | --- | --- | --- |
| L1 | **M18 Multi-tenant foundation** (P1, **done, live 2026-12-24**) | M18 plan | `organization_id` everywhere, RLS backstop, host → organization, Lemnaria as organization 2; no visible change | Nothing (M17 merged 2026-12-11, gate E2) |
| L2 | **Organization sign-up and onboarding** | P2: backlog 343, 344, 347, 350; the creation half of 342; 380 | Sign-up with verified e-mail; the organization and its owner account created together; slug and subdomain; **language selection from the platform's list (380)**; staff invitations; a minimal platform admin that creates, approves and suspends organizations | OD-3, OD-4, OD-15 answered 2026-12-11 (hosting mail, `sirbu.xyz` for testing, open sign-up behind Turnstile and rate limits) |
| L3 | **Organization admin** | P2: 346 (name and logo only); 381 | The existing staff dashboard, per organization: sent kitchens, its own price book, presets and settings; a new organization starts from a seeded price-book template; translations stay with the platform admin | L2 |
| L4 | **Consumer organization 1 with free limits** | P4: 354, 356; 382 | Consumer accounts and the no-price editor; daily free limits (generations, renders when P6 lands); **one entitlement check** — "may this account do X?" — used by every gated action; premium cabinet types shown locked | L1; English added as a locale (OD-12 answered: en, ro, ru) |
| L5 | **Payments built, provider mocked** | P3: 351; P4: 355; 383 | The append-only credit ledger (the only balance, §3); the `PaymentGateway` port and `ProviderEventVerifier` from §3; a **mock adapter** that completes checkouts and grants credits on staging and in tests; packs and plans as configuration, not code | L4 |
| L6 | **Launch to testers** | P8: G2, the free-tier half of G4; P7's minimum | Outside organizations and consumers invited; a landing page to gather interest; feedback collected | G2 before the first outside organization; G4's free-tier items before consumers |
| Later | Real provider and prices; custom domains; renders; marketplace; upsells | P3 (352, 353), P4 (357), 345, P6, P5, P9 | Chosen from the testers' feedback | OD-1, OD-2, OD-6, OD-7, OD-8, OD-11 |

**What the mock may and may not do [inf].** The mock adapter is a full adapter, not a bypass: it goes through the same
intent row, event dedupe, ledger entry and entitlement check as a real provider, so wiring maib or Polar later
replaces one adapter and one routing-table row. It must never be selectable in production configuration (a startup
check refuses it there), and nothing in L4 or L5 may read a provider's own balance or plan state.

**Gates still apply to a free launch [doc: 03 §8; inf].** G2's items (processor agreement, terms, a mail provider with
a DPA, MFA for staff, the IDOR suite, audit log) protect organizations' data whether or not they pay, so they stay
before the first outside organization. G4's payment items (the withdrawal flow for credits) wait for real sales; its
privacy, terms, age, export and delete items do not.

**Deferred by this ruling:** OD-1 (entity), OD-2 (international rails; maib stays the default), OD-7 (credit prices),
OD-8 (tier prices), OD-11 (marketplace model), and which features each plan unlocks. OD-6 (hosting) is needed only
before custom domains (345), which move to *Later*.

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
  (exactly one: organization 1). Every tenant row belongs to one organization. Every statement names its
  organization (the primary layer), and RLS is the backstop — *"RLS is the Postgres feature that protects
  cross-organization reads by accident"* (owner, 2026-12-11, relayed)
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
| **P1 Multi-tenant foundation** (M18) | Organizations, `organization_id` everywhere, RLS, scoped persistence, host → organization, Lemnaria as organization 2, no visible change | M17 merged (recommended) | ADR 0197 acceptance; M18 Q2–Q4 (Q1, Q5 and Q6 answered 2026-12-11: rate limits counted per organization with global default figures and a per-organization override seam; databases in the staging branch; no soak) | **Done, live 2026-12-24** | 01 §3, §4, §7; 07 §1, §3.6 |
| **P2 Organization self-service** | Sign-up and onboarding, super-admin, subdomains, custom domains, branding and settings (with Lemnaria's shop number, moved from M18, and the Turnstile hostname per organization), staff invitations, lifecycle and suspension, export and deletion, per-organization limit overrides (backlog 377) and limit windows, the platform ceiling if ruled (M18 Q7), mail, jobs resumable per organization, a forwarded-host source for an edge | P1; gate G2 before the first external organization | OD-3 mail, OD-4 domain, OD-5 topology, OD-6 hosting | 12–16 | 01 §1, §2, §5, §6; 03 §6.2; 07 §3 |
| **P3 B2B billing** | The payment port below, subscriptions and entitlements, maib v1 recurring and PayByLink, a merchant-of-record rail, reconciliation, dunning tied to the lifecycle | P2 (lifecycle) | OD-1 entity, OD-2 provider, OD-6 (maib's registered server IP), OD-8 tier prices | 5–7 | 02 §0, §1, §4; 06 §2, §7; 08 |
| **P4 Consumer organization 1** | The no-price consumer editor, consumer accounts, a credit ledger, the free daily allowance, credit packs and the withdrawal flow | P1; P3's payment port; gate G4 | OD-1, OD-2, OD-7 credits, OD-12 languages | 8–10 | 02 §2, §3; 03 §3.4, §4; 08 §3, §4(a), §6 |
| **P5 Lead marketplace** | Directory by service area, per-recipient consent, the cross-organization send and estimate (§5), the lead inbox, featured placement | P2 (manufacturers exist), P4 (consumers exist); gate G5 | OD-11 marketplace model; ADR 0198 acceptance | 8 | 02 §5; 03 §2.3 |
| **P6 Photoreal renders** | Server glTF export, a Blender Cycles worker on serverless GPU, render jobs with credit hold, capture and release | P4 (ledger) for consumers; P3 for B2B quotas. The benchmark (P6.1) depends on nothing | OD-7 (1 or 2 credits per render), OD-14 GPU region | 1 spike + 6 | 04 §2, §5–§8 |
| **P7 Marketing site and domain** | The apex site, examples and short videos, legal pages, the configurator on a subdomain | OD-4; links into P2 sign-up and P4 | OD-4, OD-5 | 3–4 | 05 |
| **P8 Compliance and security** | **Gates, not a last phase**: G2 before the first external organization, G4 before the consumer launch, G5 before the marketplace, G9 before ads, and the platform launch gate | Each gate precedes the launch of the phase it names | OD-1 (DPA party, Art. 27 representative), OD-3 | Spread across phases | 03 §2, §4, §6, §8 |
| **P9 End-user upsells and ads** | Build-pack PDF, 360° and 4K renders, AR export, affiliate links, sponsored manufacturer cards; programmatic ads only if ruled | P4, P6; G9 for ads | OD-9 ads | Per item | 02 §5.5, §6 |

### P3's payment port [doc: 06 §7.2–§7.5, 08 §6, the reports' own [inf] design; provider behaviour [doc]]

One provider-neutral port in the domain package, used by P3 and P4 alike, with one adapter per provider: maib v1 (the
default), Polar, Dodo Payments (dormant fallback), Paddle if opened for (b), and a manual-invoice adapter (SWIFT or
PayByLink, its status set by reconciliation) [doc: 08 §6]. **Adapters are chosen by a routing table in
configuration**, (revenue line, customer country) → provider, so moving a line is a configuration change; each adapter
declares its capabilities (recurring, merchant of record, allowed revenue lines), and the domain refuses to route a
lead fee or featured placement to a merchant of record (OD-2 (c)). **Our append-only ledger is the only credit
balance** (backlog 355): a provider's credit feature (Polar Meter Credits, Dodo entitlements) is at most a mirror,
or switching providers strands customers' credits; credits are granted on payment (Polar's `order.paid`), never on
checkout, idempotently by the provider's order id, and reversed on a refund or dispute [doc: 08 §6]. Rules that
maib's documented behaviour forces, and which every adapter keeps:

- **`PaymentGateway`**: `startCheckout`, `registerCardForRecurring` (hosted page only; maib v1 has no card-data API, so
  the platform stays in PCI SAQ A and never renders card fields [doc: 06 §1.1, §4.4]), `chargeSavedCard`, `refund`,
  `fetchPayment`; and **`ProviderEventVerifier`**, which verifies the raw body or throws (maib v1: sorted values,
  `:`-joined with the signature key, SHA-256, Base64; v2's HMAC scheme is a different verifier, never mixed).
- **`ChargeOutcome` is `Succeeded | Declined | Unknown`.** maib's `execute-recurring` answers synchronously with **no
  idempotency key, no duplicate-`orderId` error and no lookup by `orderId`** [doc: 06 §2]. A timeout or `5xx` is
  recorded as `Unknown` and **never retried automatically** — a blind retry can charge twice. The intent row (with a
  unique `order_ref`, one per billing period, e.g. `sub_<id>_<YYYYMM>`) is written **before** the call, which is what
  makes `Unknown` recoverable.
- **Provider-event dedupe table**: every inbound callback inserted `on conflict do nothing` on `(provider, dedupe_key)`
  (maib v1 has no event id; `payId` + `status` + `statusCode` [inf: 06 §7.3]; Polar and Dodo sign with Standard
  Webhooks, so their key is `webhook-id` [doc: 08 §6]), in the same transaction as a monotonic
  state transition (a succeeded intent never returns to pending) and any ledger entry; answered `200` quickly, since
  maib retries for about 37 hours [doc: 06 §1.1].
- **Reconciliation job**: pending intents older than about 15 minutes read through `fetchPayment` and the same
  transition code; `Unknown` recurring charges flagged for a manual check in the maib portal, never re-charged until
  resolved; a daily match of succeeded intents against the settlement credit (up to 3 business days, net of fees).
  A platform job (ADR 0197 d9 classifies its tables in P3's plan), resumable per organization like M18's.
- One refund per payment, enforced in the domain [doc: 06 §1.1]; card expiry warned 30 days before `billerExpiry`.
- The callback IP allowlist (maib's three source IPs [doc: 06 §1.1]) is defence in depth only, read through
  `CLIENT_NETWORK_SOURCE` (ADR 0155), never a substitute for the signature.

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

**Superseded 2026-12-11 by §0 (launch first).** *Earlier:* **Order of work [owner, I; the sequence is the architect's recommendation].** M18 now. Then P2, because P3–P5 all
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
| Limit windows per organization; the platform ceiling (M18 Q7, owner-ruled yes 2026-12-11, before G2); whether an `[org]` route segment is needed for caching. Counting per organization moved to M18 (Q1) | P2 | 349 |
| Per-organization limit overrides: the override table, its editing screen (P2) and custom-limit packages sold as entitlements (P3) | P2, P3 | 377 |
| One platform mail sender with per-organization identity | P2 | 350 |
| Billing port, subscription state and entitlements | P3 | 351 |
| Worldwide B2C credit packs through a merchant of record (Polar primary, Dodo Payments fallback, subject to written approval) with verified, idempotent webhooks; foreign B2B through Polar, Paddle as the hedge (OD-2) | P3, P4 | 352 |
| B2B rail: maib e-commerce v1 recurring (MDL; EUR once confirmed), PayByLink for invoices and lead fees, bank transfer; the payment port and reconciliation (§3) | P3 | 353 |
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
   manufacturer*, is the only code that runs under two organizations' contexts. Its reads and the estimate cannot
   share a transaction with its writes on the HTTP driver; the two writes may share one if M18 W0's S0.5 shows a second
   `set_config` re-scopes, and a send id makes a retry safe either way (ADR 0198 d2). The recipient's id is minted
   only from a marketplace-enrolment row, and one allowlisted file may hold two contexts (ADR 0198 d7).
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
   recipients per design; whether the manufacturer may decline; what the consumer sees after withdrawal; whether the
   estimate shows before the send (recommended, as a second named read-only operation with the control on the send,
   ADR 0198 Open 8). Erasing a consumer's data does not erase the manufacturer's copy, and the notice says so.

## 6. Owner decisions that block phases

Listed, not decided. Each carries the research's recommendation. **Deferred 2026-12-11 by §0 (launch first):** OD-1, OD-2's international rails, OD-7, OD-8
and OD-11 wait for the testers' feedback; OD-6 waits for custom domains. OD-3, OD-4 (in part), OD-12 and OD-15 were answered 2026-12-11; none blocks L2.

| # | Decision | Blocks | Research recommendation |
| --- | --- | --- | --- |
| OD-1 | Operate through an EU legal entity, or a Moldovan one only | P3, P4, P8 (DPA party, Art. 27) | An EU entity if EU manufacturers or EU card payments are part of year one; otherwise an Art. 27 EU representative and SCCs Module 2 in the DPA [03 §3.3]. Check Moldova IT Park with an accountant [02 §1.5] |
| OD-2 | Payment providers, per revenue line. Owner: *"maybe to integrate MAIB payments"*; then, ruled: **maib stays the default provider** (owner, 2026-12-11, relayed). Still the owner's: which international rails to open, and OD-1 (an EU entity would unlock plain Stripe, Stripe Managed Payments, Mollie and Paysera [doc: 08 §5]) | P3, P4, P5 fees | **Default, ruled: maib** — Moldovan B2B subscriptions through e-commerce v1, the only maib API with saved-card recurring (`savecard-recurring` / `execute-recurring`) [doc: 06 §1.1, §2], in MDL; invoices by PayByLink (1.3 / 1.8 / 2.5 %) or bank transfer [doc: 06 §4.3]. Fees 1.9 % maib cards, 2.5 % other Moldovan, 3.0 % foreign, 200 MDL connection [doc: 06 §4.3, tariff in force 17.03.2026; the 06.04.2026 annex was not read]. Dunning, proration and invoices are ours to build. **International, recommended [doc: 08 §0, §4]:** **(a) consumer credit packs worldwide: Polar** (merchant of record) primary, **Dodo Payments** fallback (Creem if Dodo declines); never maib or any processor for consumers outside Moldova (VAT from the first euro in the EU and UK [doc: 06 §5, the report's inference]); Paddle is not the (a) fallback (its credit-pack page and AUP #10 conflict, and products under $10 need custom pricing [doc: 08 §0 item 3]). **(b) B2B abroad: Polar** primary (the same integration as (a)), **Paddle** fallback — the hedge against one provider freezing both lines at once [doc: 08 §4(b), the report's inference]; annual contracts above about €2k by SWIFT invoice from the SRL; maib v1 recurring in EUR (3.0 %) as a later, cheaper lane once maib confirms EUR recurring and the settlement FX [doc: 06 §7.1, §8 q3]. **(c) Lead fees and featured placement: no merchant of record accepts them** (Polar, Paddle, Dodo, Creem and Stripe Managed Payments each prohibit marketplaces, advertising or lead generation [doc: 08 §3]) — maib PayByLink or a SWIFT invoice, PayPal Business as the fallback (receiving from Moldova reported, not confirmed on PayPal's own page [doc: 08 §0]); never disguised as a SaaS add-on. **Risks [doc: 08 §2.1, §3]:** a merchant of record reviews **the whole site**, the lead side included, so a "get quotes from manufacturers" page or a physical-goods reading of the product can lose every merchant of record at once — disclose the lead side up front, never hide it; Polar's AUP item 19(a), *"balances for customers"*, is **Prohibited**, not Restricted, so credits must be non-refundable, non-transferable software-usage rights with no cash value, confirmed in writing before building; Polar's payouts to a Moldovan SRL are probably an MDL wire at about 1.5–2.5 % in conversion and cross-border fees [the report's inference from two provider pages]. **Put to Polar in writing before building** [doc: 08 §4(a), §7 #1–2]: (1) does item 19(a) cover non-cash software-usage credits; (2) does the separately billed lead and featured-placement side (through maib, never Polar) make the credit-pack and SaaS lines ineligible — and does a configurator for physical goods made by third parties count as software; (3) which currency does a Moldovan SRL's payout account receive. If Polar answers no to (2), every merchant of record is likely out and (a) has no compliant rail without an entity [doc: 08 §4(a)]. Stripe does not serve a Moldovan entity [02 §1.1]. maib onboarding needs a Moldovan maib-client entity, a T&C page with returns, the IDNO on the site and **registered server IPs** [doc: 06 §1.1, §4.1, §4.2] — see OD-6. Questions for maib: 06 §8 |
| OD-3 | Mail provider with a processor agreement | **Answered 2026-12-11 (owner, relayed: *"main provider will be on hosting"*, read as the mail provider): mail goes through the hosting provider's own mail.** Still needed before G2: that provider's DPA covering mail, and a sending limit that fits verification and notice mail for every organization; unchecked until the host is chosen (OD-6). *Earlier options:* P2 (any organization's mail), G2, G4 | Today's sender is a consumer Gmail account with no DPA (ADR 0164). Options: Resend (EU sending, US logs), Google Workspace under its DPA, the domain provider's mail if it offers a DPA [03 §0 item 3] |
| OD-4 | Platform domain name | **Answered in part 2026-12-11 (owner, relayed): `sirbu.xyz` is the testing domain, and a `.xyz` domain is acceptable for the platform (not necessarily `.com`).** Tenant subdomains for testing: `slug.sirbu.xyz`. **The platform's name is Furniture Builder (owner, 2026-12-25, relayed).** Its production domain stays open, and the name's trademark is not checked; before external organizations, the tenant apex needs its Public Suffix List entry (OD-5). *Earlier:* P2 subdomains, P7 | spaziro.com, korpika.com, dulapo.com (registry-free on 2026-12-11); **trademark not cleared**, registrar premium status not checked [05] |
| OD-5 | Tenant subdomains on the marketing apex, or on a separate tenant apex | P2, P7 | Report 01 §1.3 puts tenants on their own apex (with a PSL entry) and staff, admin and marketing elsewhere, against cookie tossing; intent D puts marketing on the apex and the configurator on a subdomain. Both can hold with host-only cookies; the PSL entry is what decides |
| OD-6 | Hosting: stay on Vercel or move to an EU host, and whether the database and mail move with it. Owner: *"need to see if there is a better alternative to Vercel in the EU that can work for my plans"* (owner, 2026-12-11, relayed) | P2 custom domains and wildcard, G2, P3 (maib's server IP). **Not P1:** M18 is host-neutral by criterion (M18 M-7; ADR 0197 d6, d7) | Report 07: the deciding constraint is **customer custom domains with on-demand TLS**, not where Next.js runs, so the TLS edge, the compute and the jobs are chosen separately [07 §0]. **(0) Stay on Vercel Pro, functions pinned to fra1:** lawful today (the DPF was upheld by the General Court on 2025-09-03; the appeal C-703/25 P is pending), the least effort and the strongest custom-domain support (a 100,000 soft limit), but the US CLOUD Act reach is unchanged; about $20–30 a month at launch, $50–150 at growth [07 §5, §7; estimates]. **(1) Hetzner VMs + Dokploy + Caddy on-demand TLS:** every layer EU-owned and the cheapest (about €15–26 at launch, €88–144 at growth, excluding database and mail), no L7 WAF or bot protection out of the box, and Caddy's `ask` endpoint is a known total-outage mode to design out [07 §3.1, §5]. **(2) The same origin with Cloudflare for SaaS as the edge:** the best DDoS and WAF, managed hostname TLS at $0.10 per hostname a month beyond 100, a US-owned edge that sees plaintext, apex domains only on Enterprise; about €115–175 at growth [07 §3.2, §5]. **(3) Clever Cloud compute with a Caddy edge pair:** a managed EU PaaS; its compute price could not be read [07 §5, unverified]. Cloudflare Workers is not ranked (Next 16's Node-only `proxy.ts` is unsupported on OpenNext) [07 §2.10]. **Moving compute alone does not make the stack EU-owned**: Neon is US-owned [07 §6, snippet], so a sovereignty move also means an EU Postgres and an EU mail provider (OD-3). **OD-2 and OD-6 interact:** maib's v1 API refuses calls from an unregistered server IP (error 11101) [doc: 06 §1.1]; report 06 *infers* that Vercel's default functions have no fixed egress IP and would need a static-IP egress or a proxy [06 §7.6, labelled inference]; report 07 does not address egress IPs, and neither report checked whether Vercel sells static egress IPs on any plan [unverified]. A VM host (options 1, 3) has a static IP; whether maib accepts more than one IP per project, for a cutover, is open [06 §7.6, §8 q5]. **Recommendation:** decide before P2's custom-domain work (backlog 345), with the maib answer on IPs in hand; build P2's domain flow provider-neutral (a pending/verified domain table, DNS verification in the app, the certificate provider behind one port) [07 §7] so the choice can follow |
| OD-7 | Credit pricing and tokenomics | P4, P6 | Report 02: packs $5/10, $12/30, $25/75; **2 credits** per Full-HD render. Report 04: **1 credit** per Full-HD image at €0.60–0.80. Unresolved; benchmark first (P6.1) |
| OD-8 | B2B tier prices | P3 | €49 / €149 / €399 a month (Starter, Pro, Business), every row a design inference [02 §4.2] |
| OD-9 | Ads at all | P9 | No programmatic ads in the editor or on any white-label organization; sponsored manufacturer cards sold directly; AdSense only on a content section, if one exists [02 §5.5] |
| OD-10 | **Answered 2026-12-11 (owner, M18 Q1):** the three telemetry tables are tenant tables; rate limits are counted per organization, against global default figures a per-organization override may replace | — | Done in M18 (W1 `0042`, W1b, W8a `0053`); overrides P2/P3 (backlog 377); the platform ceiling is M18 Q7, recommended before G2 |
| OD-11 | Marketplace model | P5 | Subscription with included leads, then lead credits; at most 3 recipients chosen by the consumer; contact released on acceptance [02 §5.2, §5.3] |
| OD-12 | Consumer languages | P4 | **Answered 2026-12-11 (owner, relayed): English, Romanian and Russian for organization 1.** English is a new locale: every string translated and the locale added to routing (ADR 0095 amendment, ADR 0188's overlay); part of L4. *Earlier:* Not researched. Romanian and Russian are the only locales [src: `i18n/routing.ts`]; a worldwide product needs at least English (ADR 0095) |
| OD-13 | M9's fate | P8 | Re-plan M9 as the platform launch gate [inf] |
| OD-14 | GPU region for renders | P6 | An EU region or EU-pinned serverless GPU (+15–75 % on Modal) [04 §6] |
| OD-15 | During the feedback launch, may any manufacturer sign up, or only by invitation or approval | **Answered 2026-12-11 (owner, relayed): open sign-up, protected by Cloudflare and rate limits** — a Turnstile challenge on sign-up (the project already uses Turnstile; its hostname per organization is in P2) and a sign-up limit per network and per e-mail, counted in the platform bucket (M18 Q7's ceiling). G2 still applies before the first outside organization goes live. *Architect's earlier recommendation:* L2 | **Invitation or approval [inf]:** no billing, no suspension flow and no abuse limits exist yet for organizations, and every outside organization triggers G2; open sign-up can follow L5 |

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
   intends to leave Vercel eventually (backlog 306; M9 Q21, Q22) and asked for EU alternatives (report 07). Not an
   error in the reports; OD-6 now carries report 07's options, and M18 is host-neutral by criterion.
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
14. **Report 07 §7 says "keep `proxy.ts` reading `X-Forwarded-Host ?? Host`".** Rejected: that trusts a header any
    client can send to a reachable origin, which its own §3.6 warns against. The host source is a per-deployment
    owner setting, fail-closed (ADR 0197 d6, `TRUSTED_HOST_SOURCE`).
15. **Report 07 §6 lists today's mail as "Resend (US) per report 03".** Today's sender is Gmail SMTP through
    nodemailer (ADR 0164, since 2026-10-15); Resend was the earlier adapter (ADR 0154). The OD-3 conclusion (no DPA
    today) is unchanged.
16. **Report 06 §7.6's "Vercel functions have no fixed egress IP"** is the report's own inference; report 07 does not
    address egress IPs, and neither report checked whether Vercel sells static egress IPs on any plan. Unverified;
    it decides how OD-2 and OD-6 interact, so check it before relying on it.
17. **Report 06's "VAT from the first euro"** for a Moldovan seller under the non-Union OSS is the report's inference
    from the Commission's wording plus a third-party source, not a quoted rule; and its Moldovan-VAT reading rests on a
    2018 FISC answer the report itself flags. For an accountant before any B2C sale through maib.
18. **Report 02's maib figures** ("no monthly fee", "10 MDL minimum", "1 MDL per authorization") are not confirmed by
    report 06, which read the 17.03.2026 tariff with some row labels lost and could not read the 06.04.2026 annex
    [doc: 06 §0, §4.3]. Backlog 353 is corrected accordingly.
19. **maib in EUR.** The v1 API accepts EUR [doc: 06 §1.1], but report 06 recommends it for foreign B2B only after
    maib confirms EUR recurring on the project and the settlement FX (§7.1, §8 q3). OD-2 keeps that condition rather
    than listing EUR subscriptions as available now.
20. **Report 02 calls Polar's "balances for customers" restricted**; report 08 §3 reads Polar's AUP item 19(a) as
    **Prohibited** [doc: 08 §0 item 2]. OD-2 carries the corrected reading and the written question to Polar.

## Mockups

Draft screens for P2–P7: [`design/mockups/platform/`](design/mockups/platform/README.md).
