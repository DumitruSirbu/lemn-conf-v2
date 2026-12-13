# M21 — Consumer organization 1: free limits and premium cabinet types (roadmap §0, L4)

> **W1 update (2026-12-12): implemented, unmerged** on branch `claude/payments-premium-l4-l5-775efe`, commit
> `b5f2d9fc` (this plan and ADR 0199 are `7964ca7f`) [git, coordinator]. Evidence: `docs/STATUS.md` §2, M21 row. The
> sentence below about an untracked draft describes the moment of writing.
>
> **STATUS: PLANNED — 2026-12-12.** Roadmap row L4 ([`../PLATFORM_ROADMAP.md`](../PLATFORM_ROADMAP.md) §0). **W1 is
> domain-only and was dispatched from the coordinator's design concurrently with this plan's writing (2026-12-12)**,
> on branch `claude/payments-premium-l4-l5-775efe`; at the time of writing its files were an untracked draft, so
> nothing below claims it is built, tested or merged. Every later wave waits on the M18 waves named in §5. Sister plan:
> [`M22-credit-ledger-and-payment-port-with-a-mock-provider.md`](M22-credit-ledger-and-payment-port-with-a-mock-provider.md)
> (L5). Payment record: [ADR 0199](../decisions/0199-payments-go-through-one-provider-neutral-payment-gateway-port-and-a-mock-adapter-stands-in-until-the-real-provider.md)
> (Proposed). Every wave follows [`../WORKFLOW.md`](../WORKFLOW.md); QA gates review.

**Evidence tiers.** **[owner]** the owner in chat, 2026-12-11 (launch-first ruling, roadmap §0) or 2026-12-12 (*"keep
working, don't stop on decisions — record recommendations and proceed"*), relayed by the coordinator. **[src]** read in
this tree at `35c64aa5`. **[draft]** the concurrent W1 draft, untracked at the time of writing: names only, no line
numbers, no claim that it passes. **[doc]** a repository document, by section. **[inf]** the architect's reasoning,
with what would falsify it.

## 1. Goal

Open organization 1 (the consumer platform, ADR 0197 d3) to consumer accounts with **one entitlement check** — *may
this account do X?* — that every gated action asks: today, placing a premium cabinet type and creating a new kitchen
beyond the daily free allowance [owner, roadmap §0; backlog 382, 356]. Organization 1's editor shows no price (backlog
354) and speaks English as well as Romanian and Russian (OD-12, answered 2026-12-11). **Lemnaria and every other
manufacturer organization see no change at all.** What unlocks premium types and extra kitchens is credits (M22);
until M22's last wave is wired, organization 1 simply refuses past the free allowance and keeps premium types locked.

## 2. Scope

**In.** A tier per insertable cabinet type, declared per id (W1); the entitlement check and its two exported values
(W1); the rule that gives any placed body a tier, corners included (W2); resolving an account's entitlements from its
organization's kind and an expiring premium pass (W2); judging a save by the premium placements it **adds** (W2); the
daily free-allowance rule and its day key (W2); two new tenant tables, the premium pass and the daily allowance usage
(W3); the server-side checks at mint and at save, organization 1 only (W4); the editor showing premium types and
presets locked, and organization 1's editor without prices (W5); English as a third locale (W6).

**Out.** Buying anything — the credit ledger, the payment port and the spend that buys a premium pass or an extra
kitchen are M22 (its W5 wires them to this milestone's checks). Renders (P6; a later `EntitlementSubject` member).
Which types are premium (Q5: none at launch, by recommendation). Organization sign-up, host mapping for organization 1,
and the platform admin (L2, L3, backlog 342–344). B2B plans gating anything (P3, OD-8). Abuse controls beyond the
allowance — disposable-domain lists, per-device velocity (backlog 356's remainder).

**Must not happen, anywhere in M21.**

- **Any change for a manufacturer organization.** Under organization 2 (Lemnaria) the mint route, its limiter, the
  save route, the editor's offer list, presets, prices and copy behave exactly as at `35c64aa5`; the existing suites
  pass with no change but the organization passed to a fixture. A manufacturer resolves `UNRESTRICTED_ENTITLEMENTS`
  and is never asked about a quota, an account or a pass.
- **The generator or a preset placing a type the account cannot use.** The generator stays basic-only, held by a
  test over its output (W2); a preset with a locked type is never applied for that account (W5).
- **A premium placement removed or altered by the system.** A saved design that already holds a premium type is
  never rewritten, refused on open, or blocked from an edit that adds no premium placement (§6.3).
- **The domain package fetching anything.** Entitlements are passed in; the domain reads no clock, account, row or
  environment (backlog 382: *"the check's answer is passed in, never fetched by the domain"*).
- **A tier lookup throwing on a structural body.** The six corner bodies carry no catalogue equivalent
  (`catalog.ts:1049-1050` [src]); the placement-tier rule answers `basic` for them rather than throwing.
- **A new tenant table without `organization_id`, or with a default on it.** Each table is born scoped and policed
  (§6.7).
- **A provider's balance or plan state read** (roadmap §0, *What the mock may and may not do*).
- **ADR 0147's per-network mint limit weakened.** The allowance sits beside it; both are asked.

## 3. What exists today [src, `35c64aa5`]

- **Generation runs in the browser.** `use-generation.ts:1-13` (the composition run, started from a tap, one attempt
  per tap); `generateKitchen` is called at `:470`; a mint refused for the day's limit becomes the hand-off status
  `limited` (`:51-53`, `MintLimitReachedError` imported at `:35`). So a "free generations per day" count **cannot be
  enforced where generation happens** [inf from the source: anything the browser does can be repeated without the
  server].
- **The countable server event is the mint.** The browser creates a row once per attempt by `POST /api/designs` and
  then writes the generated or preset document with `PUT` (`fetch-configuration-repository.ts:42`, `:219-248`). The
  mint route (`apps/web/src/app/api/designs/route.ts`) refuses cross-site requests, asks the limiter (`:63`) before
  reading anything, stamps the seeded L fixture (`:91`), and stores an account only when a verified one is signed in
  (`:104-111`); **anonymous mints are allowed today**. A second row-creating route copies an account's kitchen:
  `apps/web/src/app/api/account/kitchens/[id]/duplicate/route.ts`, which counts the mint's per-network bucket and the
  account's copy bucket (its comment, `:20-21`).
- **Limits.** `MINT_DAILY_FIGURE = 20` (`limit-policy.ts:58`) over a Chișinău day (`CHISINAU_DAY`, `:34`;
  `MINT_POLICY`, `:303-306`), per network block (ADR 0147, Amendment A). The copy bucket is 20 per account per **UTC**
  day (`:289-291`, whose comment reads *"a copy is a mint, ADR 0147's intent"*; `DESIGN_DUPLICATE_BY_ACCOUNT_POLICY`,
  `:728-735`, `ACCOUNT_DAY_MINUTES = 1440`, `:167`). No per-account mint count exists.
- **Catalogue.** Sixteen insertable rows, `buildInsertableBodyDefinitions` at `catalog.ts:512`, ids at `:519` to
  `:797` (base-cabinet, base-3drawer, base-panbank, base-hob-2drawer, base-hob-oven, base-bottle-cargo, base-sink,
  base-dishwasher, wall-cabinet, wall-lift, open-shelf, hood, tall-pantry, tall-oven-tower, tall-fridge-housing,
  fridge-free); `INSERTABLE_BODY_DEFINITIONS` at `:834`; `DEFAULT_WIDTHS` at `:114-133`. A non-insertable body resolves
  to its declared `catalogEquivalentId` (`resolveCatalogEquivalent`, `:1033-1046`); **the six corner bodies have no
  equivalent and stand under their own ids** (`pricedAsBuildId`, `:1049-1053`). A placement records its `buildId`
  (`design.ts:58`).
- **Rows the generator places.** `base-cabinet`, `base-3drawer`, `base-bottle-cargo`, `base-panbank`, `base-dishwasher`
  (`body-choice.ts:30-52`); `tall-oven-tower`, `tall-pantry`, `base-hob-2drawer` (`tall-end-rule.ts:22-27`); `hood`
  (`upper-policy.ts:29`); `wall-cabinet` (`upper-policy.ts`, `shell-design.ts`); `fridge-free`, `base-sink`,
  `base-hob-oven` (`generation-priorities.ts`). **`wall-lift`, `open-shelf` and `tall-fridge-housing` appear nowhere
  under `src/generation`, `src/preset`, `src/commands` or `src/queries`** (an `rtk proxy grep` for each quoted id,
  empty). The seeded L fixture carries bodies named after `base-panbank`, `open-shelf` and `hood`
  (`fixtures/kitchen-l-design.ts:340`, `:511`, `:531`). Stored presets are owner data in the database and were not
  read.
- **Who may do what.** `account/capabilities.ts:7-23` lists capabilities and `:62-66` the three roles (ADR 0172 d7):
  a capability belongs to a role. There is no entitlement concept anywhere in the domain at `35c64aa5`.
- **Organizations.** `ORGANIZATION_KINDS = ["consumer", "manufacturer"]` (`persistence/src/organization-directory.ts:41`),
  and an `Organization` carries its `kind` (`:53`). The scoped executor sends one batch per call, `set_config` first
  (`scoped-executor.ts:79-82`, `:128-137`) over `driver.transaction(statements)` (`:16-18`): no interactive
  transaction (ADR 0197, note of 2026-12-11).
- **Locales.** `routing.ts:4`: `["ro", "ru"]`.
- **W1 draft [draft].** `src/entitlement/` holds `cabinet-tier.ts` (`CABINET_TIERS`, `cabinetTierOf`,
  `tieredBuildIds`, `UnknownCabinetTypeError`; the tier map itself is a non-exported frozen record) and
  `entitlements.ts` (`UNRESTRICTED_ENTITLEMENTS`, `FREE_CONSUMER_ENTITLEMENTS`, `canUse`, `canUseTier`,
  `EntitlementSubject`, `CabinetTypeSubject`), re-exported from the package index. *Corrected 2026-12-12 after W1's QA
  and reviews (coordinator rulings): the first draft exported the map as `CABINET_TIER_BY_BUILD_ID`; it no longer does.*

## 4. Decision sweep (WORKFLOW, *Sweep the decision records before deciding*)

`rtk proxy grep -il` over `docs/decisions/` for *entitlement*, *credit*, *premium*, *payment*, *quota*, run
2026-12-12.

| Record | What it says | How it is settled here |
| --- | --- | --- |
| — | *entitlement*: no hit | New concept; ADR 0199 and this plan introduce it |
| ADR 0172 d7 | A capability is an action a role holds; changing a role is a reviewed edit (`capabilities.ts:1-3`) | **Entitlements are not capabilities.** A capability follows the account's role and is the same in every organization; an entitlement follows the organization's kind plus what the account bought, and changes when a pass expires. Folding them would make a role edit a purchase. Kept apart; no capability is added |
| ADR 0147 | The mint: one counter per network block, 20 a day, *"and that is the whole limit"* | **Owes a dated amendment at W4**: in organization 1, a per-account daily allowance is asked beside the per-network bucket; ADR 0147's figure, window and unit are unchanged; manufacturers unchanged |
| ADR 0019 (line 353, *quota*) | The deployed mint had no throttle or quota check (the finding that led to 0147) | Historical; nothing to amend |
| ADR 0109 | A preset is listed only if the product would never mark it | Whether a locked type is a *mark* is read at W5's planning from 0109's body (only its title and status were read here); Q7 recommends showing such a preset locked, not hiding it |
| ADR 0118 | A problem that has not occurred is recorded with its trigger, not built for | Respected: no premium row at launch (Q5), no credit expiry (M22 Q1); the mechanism is built because the owner asked for it, not for a hypothetical |
| ADR 0071, 0092 (*premium*) | A finish name and a hardware tier (`hardware.premium`) | Unrelated vocabulary; **the cabinet tier must not reuse the hardware tier ids** |
| ADR 0197 d1–d3, d9 | Every tenant table carries `organization_id`; organization 1 is `consumer`; code finds an organization by kind, never by a numeric literal | The entitlement resolver branches on `kind`, never on id `1` or `2` |

## 5. What each piece waits on

| Piece | Waits on | Why |
| --- | --- | --- |
| W1, W2 (domain) | Nothing | I/O-free; no table, route or organization value |
| W3 (two tables) | M18 W3 (the executor, done on its branch); M18's migrations through its last (`0055`) in the tree; M18 W4b (accounts carry `organization_id`) | A table born after M18 must already look like M18's end state; numbering after `0055` puts its migration after the policies and the default drop by construction (ADR 0197 d11). The dependency is migration order and the executor, not W9's test code |
| W4 (server checks) | M18 W3 (executor, resolver — done on its branch 2026-12-12); W1b (limiter per organization); W4a (designs store under the executor); W4b (accounts and sessions per organization) | The checks resolve the organization, read the account and the stored revision |
| W5 (editor) | W4; M18 W6b (presets per organization) | The page needs the entitlements the server resolved |
| W6 (English) | Nothing in M18 code; L2's per-organization language choice (backlog 380) consumes it | Adding a locale is platform-wide (roadmap §0) |
| Live use in organization 1 | A host mapped to organization 1 and `TRUSTED_HOST_SOURCE` set, **gated** by the M18 §2 amendment of 2026-12-12 (every-route census, backlog 388) and by L2 | Until then organization 1 is reachable only in tests with fakes and two mapped hosts (M18 W1b T-6's shape) |

## 6. Design

### 6.1 Tiers and which types are premium

`CabinetTier = "basic" | "premium"`, declared per insertable id with no default, so a new catalogue row without a tier
fails a sweep test [draft, W1]. **Every one of the sixteen rows is `basic` at launch** (Q5): the owner's words are
*"additional cabinet types"* [owner, roadmap §0], which reads as new rows added later, not existing ones withdrawn.
If the owner wants one premium row for the launch, the candidates are the rows neither the generator nor the seeded
fixture uses: `wall-lift` and `tall-fridge-housing` [src, §3]. `open-shelf` is a worse candidate: the seeded fixture
holds a body that is its equivalent (`kitchen-l-design.ts:511`), so every mint's stored first revision would carry a
premium placement.

### 6.2 Entitlements and how they are resolved

`Entitlements { unlockedTiers }`, where `unlockedTiers` is a frozen `readonly CabinetTier[]`;
`UNRESTRICTED_ENTITLEMENTS` (every tier) and `FREE_CONSUMER_ENTITLEMENTS` (basic only); `canUse(entitlements,
subject)` with `subject` a discriminated union whose one member today is `{ kind: "cabinet-type", buildId }`, and
`canUseTier` the inner check tests drive with an injected tier [draft, W1]. The tier map is private: its surface is
`cabinetTierOf(buildId)` and `tieredBuildIds()`, which answers a fresh copy of the declared ids.

**Basic can never be locked** (coordinator ruling, 2026-12-12, after W1's QA): `canUseTier` answers `true` for
`basic` before it reads `unlockedTiers`, so no `Entitlements` value — exported, constructed by a caller, or with an
empty list — can lock a basic type. Only premium is ever gated.
W2 adds the resolution, pure: `resolveEntitlements({ organizationKind, premiumPassExpiresAt, now })` answers
`UNRESTRICTED_ENTITLEMENTS` for `manufacturer` whatever else is passed; for `consumer`, basic plus premium exactly
while `now < premiumPassExpiresAt`. The caller (W4, `apps/web`) supplies the kind from the resolved organization, the
pass from W3's table and `now` from the request's clock. The daily allowance becomes a second `EntitlementSubject`
member in W2 (`{ kind: "new-kitchen", usedToday }`), so the editor and the routes ask one function.

**What unlocks premium (Q6).** Recommended: a **premium pass** per account — one row with an expiry, bought with
credits (M22 W5), e.g. 30 days for a configured number of credits. The ledger stays the only balance (ADR 0199 d4);
the pass is a purchase's effect, not a second currency. A per-design unlock and a subscription are the alternatives.

### 6.3 Designs that already hold a premium type

A design keeps opening, rendering and saving after its account loses premium (a pass expires): **no retroactive
removal, no refusal on open.** The server's save check (W4) refuses only a save that **adds** premium placements
relative to the stored revision, counted as a multiset of premium `buildId`s: for each premium type, the candidate's
count above the stored count is an addition [inf: a move or resize keeps the type and the count, a swap into a premium
type raises a count; falsified by any edit the editor allows that changes a premium count without an insert or swap].
The placement-tier rule (W2) gives every placed body a tier: an insertable id its own; a body with a declared
equivalent its equivalent's; **a body with no equivalent (the six corners) `basic`, never a throw**. The editor (W5)
locks the insert and swap offers into a premium type, disabled with its reason (*never offer what cannot be
satisfied*, `milestones/README.md`, *Rules every phase inherits*; DEVELOPMENT-SPEC §9, §13.1); the server check is the
backstop for a forged or stale client.

### 6.4 Generation and presets

The generator stays basic-only. Held by a W2 test: over seeded random rooms (fast-check), every placement
`generateKitchen` produces has tier `basic` under the placement-tier rule — so a later change that makes a premium row
generated fails here, before it reaches organization 1. Presets are owner data; a preset holding a type the account
cannot use is shown with a lock and its Select disabled with the reason (Q7), and the server's save check refuses the
copy's first `PUT` if a client applies it anyway.

### 6.5 The daily free allowance

**Counted at the mint, per consumer account, per UTC day, in a quota table** — not as daily ledger grants (backlog
356). Both row-creating routes count it: `POST /api/designs` and the account copy route (Q3). In organization 1 a mint
requires a signed-in, verified account (Q4); the free figure is configuration (Q1: recommended 1). One statement both
judges and counts: an upsert on `(organization_id, account_id, day)` whose `do update` increments only `where used <
$figure`, returning the new count; no row returned means the allowance is spent [inf; falsified by W3's live
concurrency case]. The allowance is asked **after** ADR 0147's per-network bucket and **before** the row is minted;
a mint that fails after counting keeps the count, the same order the per-network limiter already has (asked before
anything is minted, `route.ts:55-58`) [inf: falsified if W4's dispatch finds the limiter refunds a hit on a failed
mint].
Beyond the figure, W4 refuses with its own response (`DAILY_ALLOWANCE_REACHED`, shown as the existing `limited`
hand-off) until M22 W5 lets the mint spend a credit instead. Day boundary: **UTC** (Q2) — organization 1 is worldwide,
and the copy bucket already counts a UTC day (`limit-policy.ts:728-735`), while the Chișinău day of `MINT_POLICY`
(`:34`, `:303`) is Lemnaria's and stays.

### 6.6 Organization 1's accounts, editor and language

Accounts in organization 1 are ordinary accounts after M18 W4b (one organization per account, ADR 0197 d4); nothing new
is built for registration beyond what the host makes reachable. Organization 1's editor hides every price surface
(backlog 354): the price bar, the review's totals and the contact form's price lines, decided by organization kind in
the page, never by a flag the client sends. English is a third platform locale (W6): routing, a complete `en`
message file, the translations overlay (ADR 0188), and ADR 0095's amendment.

### 6.7 New tables

Two tenant tables, created at W3 **in their M18 end state from the first migration**: `organization_id bigint not
null` with **no default**, `references organizations (id)`, composite keys led by `organization_id`, `ENABLE` and
`FORCE ROW LEVEL SECURITY` with ADR 0197 d2's one inline policy, the column grants M18 W0 S0.4 found an upsert needs,
and both stores under the scoped executor with the statement rule (M18 §5.2). Their migrations are numbered after
M18's last, so they can never be applied in M18's expand-only interim. **No foreign key to `accounts`** (ADR 0197 d10
leaves account foreign keys undecided because they block deletes): a deleted account's pass and usage rows are
removed by the account-deletion path (backlog 335's GDPR waves) or expire with the prune.

- `account_premium_passes (organization_id, account_id, expires_at, updated_at)`, key `(organization_id,
  account_id)`; the writer is M22 W5's purchase; W3 builds the read, a test-only writer, the store, the fake and the
  contract.
- `daily_allowance_usage (organization_id, account_id, day, used)`, key `(organization_id, account_id, day)`, pruned
  after a retention the plan of W3 states (recommended 35 days) by a job that iterates consumer organizations (ADR
  0197 d11's posture).

Migration numbers are **assigned at dispatch**, after M18's last (`0055`) and whatever L2 and L3 (M19, M20) take;
this plan does not reserve any.

## 7. Waves

At most five must-fix items each; production files counted without their paired tests (WORKFLOW, *Scope discipline*).

| Wave | Items | Production files | Reading | Tier | Depends |
| --- | --- | --- | --- | --- | --- |
| **W1 Tiers and the entitlement check** (dispatched 2026-12-12 from the coordinator's design, concurrently with this plan) | (1) `CABINET_TIERS`, the private frozen per-id tier record, `cabinetTierOf` with `UnknownCabinetTypeError` (own keys only), `tieredBuildIds()`; (2) `Entitlements` (frozen `readonly CabinetTier[]`), `UNRESTRICTED_ENTITLEMENTS`, `FREE_CONSUMER_ENTITLEMENTS`; (3) `EntitlementSubject` (one member) and `canUse`, exhaustive with a `never` check; (4) `canUseTier`, the injectable inner check, basic short-circuited; (5) the folder index | `src/entitlement/cabinet-tier.ts`, `entitlements.ts`, `index.ts` | This plan §2 *Must not happen*, §6.1, §6.2; the coordinator's design spec (W1 section); `catalog.ts:512-834`; `account/capabilities.ts` (the own-key pattern, `isRole`); ADR 0197 d3; backlog 382 | Full | Nothing |
| **W2 Domain rules the server and editor need** | (1) the placement-tier rule over a `BodyCatalog` and a tier lookup passed in as a parameter (production passes `cabinetTierOf`; tests pass a lookup that makes a type premium, since the tier record is private): insertable → own; equivalent → equivalent's; none → `basic`; (2) `resolveEntitlements` from kind, pass expiry and `now`; (3) `addedPremiumPlacements({ stored, candidate }, tiering)`, where `tiering` groups the catalogue and the tier lookup, and a judgement naming each added type; (4) the `new-kitchen` subject and `allowanceDayOf(instant)` (UTC day key); (5) the generator-is-basic property test (test only) | `src/entitlement/placement-tier.ts`, `resolve-entitlements.ts`, `added-premium-placements.ts`, `daily-allowance.ts`, `entitlements.ts` (the new member) | §6.2–§6.5; `catalog.ts:1033-1053`; `design.ts:58`; `generation/generate-kitchen.ts` (entry only); `fixtures/kitchen-l-design.ts:340,511,531`; ADR 0022; ADR 0110 (the corner is structural data); W1's files | Full | W1 |
| **W3 The two tables** | (1) the pass table: migration, store under the executor, fake, contract with the two-organization case; (2) the allowance table: same, with the one-statement judge-and-count upsert; (3) the column grants and the privilege test; (4) the prune job, iterating consumer organizations; (5) the live falsifiers of §8 W3 on M18's test database | 2 migrations, 2 Neon stores, 2 statement modules, the prune module (excess: migrations, declared) | §6.5, §6.7; M18 §5.2 (statement rule), §7 W1b T-4 (prune shape), W8b, W9; ADR 0197 d2, d9–d12 and its W0 note (S0.4 grants); ADR 0006, 0151; `scoped-executor.ts`; `application-role-privileges.test.ts`; the grants runbook | Full (security reviewer added) | M18 W3, W4b; M18's migrations through `0055` in the tree |
| **W4 The server checks** | (1) the entitlement resolver in `apps/web` (resolved organization's kind + the account's pass → `Entitlements`); (2) the mint: organization 1 requires a verified account and spends one allowance after ADR 0147's bucket; (3) the account copy route counts the same allowance; (4) the save check on `PUT`/`PATCH /api/designs/[id]` refuses added premium placements, organization 1 only; (5) ADR 0147's dated amendment (scribe) | `lib/server/entitlement/request-entitlements.ts` (new), `app/api/designs/route.ts`, `app/api/designs/[id]/route.ts`, `lib/server/account/kitchen-mutations.ts`, `rate-limit/rate-limited-response.ts` (the new refusal) | §2, §6.3, §6.5; ADR 0147 (with Amendment A), 0155, 0172 d7–D8, 0187 (staff exemption), 0197 d4, d6; M18 §7 W3 rulings (a)–(h); `route.ts:42-111`; `[id]/route.ts:152,159`; `duplicate/route.ts`; `limit-policy.ts:34,58,289-306,728-735` | Full (security reviewer added) | W2, W3, M18 W1b, W4a, W4b |
| **W5 The editor** | (1) insert and swap offers show a premium type locked, disabled with its reason; (2) presets with a locked type shown locked, Select disabled; (3) organization 1's editor, review and contact form show no price; (4) the `limited` hand-off names the daily allowance in organization 1; (5) mobile capture at the agreed viewport | the offer-list query or panel section, the preset card, the price bar and review sections, `generation-steps.tsx`, message files (excess declared at dispatch) | §6.3, §6.4, §6.6; DEVELOPMENT-SPEC §9, §10.1, §13.1; ADR 0109; `milestones/README.md` *Rules every phase inherits*, *Mobile gate*; `docs/design/mockups/platform/`; `best-practices/browser-and-visual-qa.md` | Light + visual review | W4, M18 W6b |
| **W6 English** | (1) `en` in routing; (2) a complete `en` message file with a parity test against `ro`; (3) the translations overlay accepts `en`; (4) ADR 0095 and 0188 amendments (scribe); (5) the language switcher lists three | `i18n/routing.ts`, `messages/en.json`, the overlay's locale list, the switcher | OD-12; ADR 0095, 0188; backlog 354, 380; `routing.ts:4` | Light | Nothing in M18; coordinate with L2's 380 |

**QA reading, every wave:** this plan §2 *Must not happen* and §8 for the wave; `best-practices/engineering-conventions.md`,
*Coverage an adversarial pass owes*; for W3 and W4 also ADR 0006 and 0151 and M18 §5.2. **Logic reviewer (W1–W4):** §6;
ADR 0197 d2–d4; ADR 0199 d4; for W4 ADR 0147 and 0172. **Clean-code reviewer (W1–W4):**
`best-practices/engineering-conventions.md`; the wave's diff. **Combined reviewer (W5, W6):** §6.3–§6.6; the wave's
diff; for W5 DEVELOPMENT-SPEC §9 and §13.1. **Visual reviewer (W5):** `best-practices/browser-and-visual-qa.md`;
`milestones/README.md`, *Mobile gate*. **Security reviewer (W3, W4):** ADR 0197 d2, d6–d8, d13; M18 §2 (the host
gate); ADR 0155; research 03 §6.2.

## 8. Acceptance criteria

"The suite" means the wave's paired tests; the full `pnpm ci:local` runs at the milestone's end (WORKFLOW step 6,
narrowed 2026-12-11).

### W1 Tiers and the entitlement check

- **W1-1 (sweep both ways).** Every id of `INSERTABLE_BODY_DEFINITIONS` is in `tieredBuildIds()`, and every id it
  answers is an insertable id; deleting one entry from the private record, or adding a key that is not a row, turns
  the sweep red (sabotage both ways, R6). `tieredBuildIds()` answers a fresh copy: mutating one answer leaves the next
  unchanged.
- **W1-2 (unknown ids).** `cabinetTierOf` throws `UnknownCabinetTypeError` whose message names the id, for any string
  that is not a map key (fast-check), and named cases `"constructor"`, `"__proto__"`, `"toString"`, `""`.
- **W1-3 (basic always usable).** `canUseTier(value, "basic")` is true for every exported `Entitlements` value **and**
  for a caller-built value whose `unlockedTiers` is empty or omits `basic` (the short-circuit of §6.2).
- **W1-4 (premium, with an injected tier).** `canUseTier(FREE_CONSUMER_ENTITLEMENTS, "premium")` is false and
  `canUseTier(UNRESTRICTED_ENTITLEMENTS, "premium")` is true. A test against the live map alone cannot fail for a
  premium case (no row is premium today), so this criterion is met only by the injected form.
- **W1-4b (`canUse` delegates).** For every insertable id and every exported `Entitlements` value E,
  `canUse(E, { kind: "cabinet-type", buildId })` equals `canUseTier(E, cabinetTierOf(buildId))`; for an unknown
  `buildId`, `canUse` throws `UnknownCabinetTypeError` rather than answering either way.
- **W1-5 (frozen).** The exported values and their `unlockedTiers` arrays are frozen: a `push`, an index write or a
  property write throws in strict mode and the value is unchanged; the tier record is not exported and cannot be
  reached through the package index.
- **W1-6 (I/O-free).** No new file under `src/entitlement/` imports a `node:` module, reads `Date`, `Math.random` or
  `process`.

### W2 Domain rules

- **W2-1 (placement tier).** For every body the catalogue at each declared depth knows: an insertable id answers its
  own tier; a body with an equivalent answers the equivalent's; each of the six corner bodies answers `basic` and does
  not throw (a corner fixture names them). With an injected tier lookup (the rule's parameter; the tier record is
  private and `cabinetTierOf` takes no map) making `base-cabinet` premium, a seeded body whose equivalent is
  `base-cabinet` answers `premium`. W2-4, W2-5 and W4-4's "injected premium type" use the same parameter.
- **W2-2 (manufacturer unrestricted).** For any `premiumPassExpiresAt` (absent, past, future) and any `now`,
  `resolveEntitlements` with kind `manufacturer` answers `UNRESTRICTED_ENTITLEMENTS` (property).
- **W2-3 (pass boundary).** For kind `consumer`: no pass → `FREE_CONSUMER_ENTITLEMENTS`; `now` one millisecond before
  the expiry → premium unlocked; `now` equal to the expiry → not unlocked; after it → not unlocked.
- **W2-4 (added, not present).** With an injected premium type P: a candidate equal to the stored design adds nothing;
  moving or resizing a P placement adds nothing; swapping a basic body into P adds one P; inserting two P adds two;
  removing a P and inserting a different premium Q adds one Q. Property: for any stored design and any candidate whose
  premium multiset is a sub-multiset of the stored one, nothing is added.
- **W2-5 (the generator is basic).** For seeded random rooms (fast-check, seed recorded), every placement of every
  successful `generateKitchen` result has tier `basic`. Sabotage: marking `base-cabinet` premium in an injected lookup
  turns it red.
- **W2-6 (day key).** `allowanceDayOf` answers one key for `T00:00:00.000Z` and `T23:59:59.999Z` of the same date,
  a different key one millisecond later, and the same answers whatever the host process's time zone (run under two
  `TZ` values).

### W3 The two tables

- **W3-1 (born scoped).** Each new table has `organization_id` not null, **no default**, a foreign key to
  `organizations` and none to `accounts`, RLS enabled and forced with exactly ADR 0197 d2's policy (catalogue query in the test). An insert
  that omits `organization_id` fails `not null`.
- **W3-2 (contracts).** Each store passes its contract on fake and Neon, including the two-organization case: A's
  writes never appear in B's reads.
- **W3-3 (allowance under concurrency, live).** With figure F, 2F concurrent judge-and-count calls for one account and
  day on M18's test database count exactly F successes and F refusals, and the stored `used` is F; a different account
  is unaffected. The test is the falsifier of §6.5's [inf].
- **W3-4 (grants).** The upsert succeeds as `app_designs` (S0.4: a conflict target listing `organization_id` needs its
  grant); the privilege test asserts the grant and that the role has no `DELETE` beyond what the prune needs.
- **W3-5 (prune).** Planted expired and current rows for two test organizations: one run deletes exactly the expired
  ones; one organization's injected failure leaves the other done and the run answers failure; an empty organization
  list answers failure (M18 W1b T-4's shape). Test organizations have ids ≥ 3, never 2 (ADR 0151).

### W4 The server checks

- **W4-1 (no change for organization 2).** Under organization 2, `POST /api/designs`, the copy route and `PUT` behave
  as before for anonymous, client and staff callers: same statuses, the same cookie names and attributes (their random
  values aside), and the same body shapes; no allowance row
  read or written (asserted by a fake store that fails on any call); the existing route suites pass unchanged but for
  the organization fixture.
- **W4-2 (organization 1 mint).** An anonymous or unverified mint answers the sign-in refusal and writes no row and
  no counter; a verified account's first mint of the day succeeds; its (F+1)th answers `DAILY_ALLOWANCE_REACHED` and
  mints nothing; ADR 0147's bucket is still asked first (a request refused by it does not spend the allowance).
- **W4-3 (copy counts).** A copy in organization 1 spends the same allowance as a mint; at the figure, a copy is
  refused and nothing is copied.
- **W4-4 (save check).** With an injected premium type P and a free account: a `PUT` that adds P answers the
  entitlement refusal and leaves the stored revision unchanged; a `PUT` of a stored design already holding P, with an
  unrelated edit, succeeds; with an unexpired pass, adding P succeeds; with a pass expiring between page load and save,
  the save is judged at the server's `now`.
- **W4-5 (no client say).** No header, body field, cookie or query sent by the client changes the resolved
  entitlements (property over injected header names and values).

### W5 The editor

- **W5-1 (locked, with reason).** In organization 1 with a free account and an injected premium type, the offer
  appears, is disabled, and names its reason; it cannot be activated by keyboard or touch. In organization 2 the offer
  list is identical to `35c64aa5`'s.
- **W5-2 (presets).** A preset holding a locked type shows a lock and a disabled Select with its reason; selecting is
  impossible; in organization 2 nothing changes.
- **W5-3 (no price).** In organization 1 no price figure, currency or total renders on the editor, review or contact
  screens (a DOM sweep for the currency and the price-bar element); in organization 2 every one renders as before.
- **W5-4 (mobile evidence).** Captures at the agreed mobile viewport of the locked offer and the locked preset;
  tests alone do not close this.

### W6 English

- **W6-1 (complete).** The `en` file has exactly the `ro` file's keys, no empty value (parity test); removing one key
  turns it red.
- **W6-2 (routing).** `/en/...` serves every page `/ro/...` serves; the default locale stays `ro`; `/ru` unchanged.

## 9. Owner questions (each with the recommendation the plan proceeds on)

The owner asked, 2026-12-12, that work proceed on the recommendations [owner, relayed]; each stays open for him to
overrule. Questions about look or layout (Q7) go to him with a picture (WORKFLOW, *Owner questions about look or
layout carry a picture*).

| # | Question | Recommendation (the plan proceeds on it) |
| --- | --- | --- |
| Q1 | The free figure: new kitchens a day per consumer account | **1**, as configuration (intent B: *"such as one new kitchen a day"*) |
| Q2 | The day boundary | **UTC** for organization 1 (worldwide; the copy bucket already counts a UTC day); Lemnaria's Chișinău day is untouched |
| Q3 | Does copying a kitchen spend the allowance | **Yes**: a copy is a mint (ADR 0147's intent, quoted at `limit-policy.ts:289-290`); otherwise a copy bypasses the figure |
| Q4 | May an anonymous visitor create a kitchen in organization 1 | **No**: a signed-in, verified account is required to mint there (backlog 356: *"verified e-mail first"*); the allowance is per account, which an anonymous visitor does not have |
| Q5 | Which cabinet types are premium | **None at launch**; premium means the *additional* types added after feedback. If one is wanted now: `wall-lift` or `tall-fridge-housing` (never generated, not in the seeded fixture); not `open-shelf` |
| Q6 | What unlocks premium types | **A premium pass per account, bought with credits for a fixed period** (e.g. 30 days; figure is configuration, OD-7); per-design unlock and a subscription are the alternatives |
| Q7 | A preset holding a premium type, in organization 1 | **Shown with a lock, Select disabled with its reason** (owner: types *"shown to everyone"*); not hidden. To be put with a drawing |
| Q8 | A saved design holding a premium type after the pass ends | **Stays viewable and editable; only new premium inserts and swaps are locked**; the server refuses only added premium placements |
| Q9 | Do manufacturers' customers ever see premium locks | **No in L4**: every manufacturer resolves unrestricted; whether a B2B plan gates types is P3 (OD-8) |

## 10. Risks

- **The free allowance is enforced at the mint, not at generation** [inf]. A consumer can regenerate inside one
  minted design without limit; the count limits *kitchens*, not *compositions*. Accepted: generation is free compute
  in the browser; what costs the platform is a stored row and, later, a render.
- **Organization 1 is unreachable live until the host gate opens** (M18 §2 amendment; backlog 388). W4 and W5 are
  proved with fakes and mapped test hosts; their live arm waits for L2. A plan that reads W4 as "consumers can sign up"
  is wrong.
- **A premium type with no premium row is a mechanism without a subject** (ADR 0118's tension). Mitigated by testing
  with injected tiers (W1-4, W2-1, W2-4, W4-4) so the first real premium row needs no new code.
- **The allowance's count-before-mint loses one allowance on a failed mint** [inf]. Accepted at one a day; recorded
  so a support case has the answer.
- **Hiding prices by organization kind could leak through a shared component** that reads the price book directly.
  W5-3's DOM sweep is the guard; a component census is the reviewer's to ask for.

## 11. Verification

Per wave: the paired suites run by QA and re-run by the coordinator with `rtk proxy`, the sabotage pairs named in the
criteria (R6), and for W3 the live cases on M18's test database (never an application database, ADR 0006). W5 adds
captures at the agreed mobile viewport. At the milestone's close: `pnpm ci:local`, the test audit, and STATUS, the
backlog (354, 356, 382) and ADR 0147 updated by the scribe.
