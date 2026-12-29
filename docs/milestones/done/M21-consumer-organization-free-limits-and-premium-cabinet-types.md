# M21 — Consumer organization 1: free limits and premium cabinet types (roadmap §0, L4)

> **Closed 2026-12-28, archived. Do not read this to act.** M21 is merged (PR #42, `b5eaa554`) and live on preview and
> production. Live knowledge: ADR 0204, ADR 0207, ADR 0197 (dated notes of 2026-12-27) and [`STATUS.md`](../../STATUS.md).

> `0061`, `0062` and their grants were applied on preview and production before the merge (ADR 0204, last note). Every "not
> merged" and "not run yet" below, in this plan and its wave plans, is history.

> **Dated 2026-12-28 (the scribe): W7 is built on the branch; M21 is prepared for its close and is NOT closed, NOT merged, NOT
> archived.** `main` is at `f6c8bd60` (M23's pull request 40) and is merged into the branch as `7f5d59da`; HEAD was `058f7fad`
> [git, coordinator]. W7 (the consumer PDF): [`M21-consumer-pdf-plan.md`](M21-consumer-pdf-plan.md) §13; decisions in ADR 0207.
> **W6 (English) leaves M21's close criteria** and becomes its own follow-up after M23 (now on `main`), decided under the owner's
> 12-hour delegation, relayed by the coordinating session on 2026-12-27 and valid to 2026-12-28 10:56 EET; it is not an owner
> ruling typed in a repository session. M21 merges with the PDF and without English. Everywhere below that lists W6 as remaining
> work for M21 (the scope paragraph, §5, the W6 row of §7, and W6-1 and W6-2 of §8) is read with this note: W6 is not part of M21.
> The plan: [`M21-W6-english-plan.md`](../M21-W6-english-plan.md). Organization 1's switch to English is a production data change
> for the owner.
>
> **Before the merge, in this order (items 1, 2 and 5 are done):**
>
> 1. The fix round's commit: `57b7a313`.
> 2. The test audit's "cannot fail" row C-1 fixed (ADR 0152 Amendment A: it keeps the milestone open): fixed in `57b7a313`.
> 3. Gates: on `57b7a313`, all green but the guard's two tests (W7 plan §13.3). `pnpm check` on the branch's last commit is
>    quoted in the pull request. CI stands in for `pnpm ci:local`'s live-database and e2e parts, which need the shared test
>    database this branch may not use.
> 4. `0061` and `0062` and their grants applied on preview, then on production, and read back (ADR 0204 d1): relayed that the owner
>    approved and the coordinating session runs them from the named commit, the branch's last. **Not run yet.** Who runs
>    them: ADR 0204, note of 2026-12-28.
> 5. The test-database guard undone, as the last commit before the merge (§11; not a plain `git revert`): the branch's last commit, so that the pull request's
>    head, the commit the migrations are applied from and the checked commit are one.
> 6. The merge the same day as the apply (ADR 0204 d3).
>
> After the merge: archive this plan and its wave plans to `milestones/done/` with its row (WORKFLOW step 7). **Not archived now.**
> Not run in the whole milestone: Safari or an iPhone.

> **W5 done on the branch, 2026-12-27** (`51225d86`, `29baf991`, `b26460bf`, `4ce9ae7e`, `59509d2c`, `84169a43`,
> `92831032`; the owner's locked-row ruling is `4eb933fb`; not pushed, not merged, no migration applied). Results, deviations
> and what was not run: [`M21-W5-editor-plan.md`](M21-W5-editor-plan.md) §12. **Remaining for M21:** W6 (English); **W7, a
> simple free PDF for consumer organizations, planned and not built** ([`M21-consumer-pdf-plan.md`](M21-consumer-pdf-plan.md);
> W7 is a proposed number); the owner applies `0061` and `0062` and their grants before the merge; the test-database guard
> is undone as the last commit before the merge (§11); `pnpm check`, `pnpm ci:local`, e2e, CI and the test audit.
> **Owner rulings of 2026-12-27, relayed by the coordinating session** (ADR 0197, dated amendment): consumer organizations
> show **no price** in version one and their pages mention none; and a simple free PDF replaces the quote request on the
> consumer review (W7). The W4 line below, *"Next: W5"*, is history.

> **W4 done on the branch, 2026-12-27** (`99781625`, `f1425be8`, `d4e78b0e`, `09686340`, `7fcfca8a`, `aff5f37e`,
> `7fe98cf9`; not pushed, not merged, not on preview or production). Reviews (logic, clean code, security) closed with no
> blockers; results and what was not run: [`M21-W4-server-checks-plan.md`](M21-W4-server-checks-plan.md) §11. **Next: W5**
> (asked for by the owner on 2026-12-27; **in progress**, plan [`M21-W5-editor-plan.md`](M21-W5-editor-plan.md), no code yet), then W6.
> **Owner decisions of 2026-12-27:** the free daily default is raised from 1 to 5 (`d4e97fc3`), and several accounts of one
> person having several allowances is accepted for now (§9 Q1, §10).
>
> **STATUS: IN PROGRESS, NOT MERGED — 2026-12-26.** Branch `claude/m21-free-limits-aef6a8` (base `7ff63691`, nothing
> pushed). **W1:** `b5f2d9fc`, in M18. **W2 done on the branch:** `5dae195a`, QA and the logic and clean-code reviews
> closed; coordinator's run 21 files, 628 passed, 1 skipped, persistence parity 2 passed. **W3 done on the branch:**
> `6ef37d5b`, `8278e1a6` and `828084b6`; QA and the logic, clean-code and security reviews closed, no blockers. `0061`
> and `0062` are applied on `lemn_conf_m21_test` only; live run 112 files, 3,214 passed, 0 failed after one rerun.
> Plan and results: [`M21-W3-tables-plan.md`](M21-W3-tables-plan.md). **Not run:** `pnpm check`, `pnpm ci:local`, e2e,
> CI. **Next: W4**, then W5, W6. **Owed at the close:** the owner applies `0061` and `0062` and issues their grants on
> preview and production **before** the merge, and the last commit before the merge undoes the test-database guard, by
> hand and not with a plain `git revert` (§11; until then CI on this branch is red on purpose). W2 built the plan's `addedPremiumPlacements` as `addedGatedPlacements` (it also
> counts unresolved bodies).

> **W2 plan check (2026-12-25), at `7ff63691` (M18 merged, W1 in the tree): see §12.** It corrects §6.2–§6.5, the
> W2 row of §7 and W2-1…W2-6 in place, each correction marked *Corrected 2026-12-25 (§12)*, and carries W2's
> dispatchable slice table. Where §12 and older prose below disagree, §12 wins.
>
> **W1 update (2026-12-12): implemented, unmerged** on branch `claude/payments-premium-l4-l5-775efe`, commit
> `b5f2d9fc` (this plan and ADR 0200 are `7964ca7f`) [git, coordinator]. Evidence: `docs/STATUS.md` §2, M21 row. The
> sentence below about an untracked draft describes the moment of writing.
>
> **STATUS: PLANNED — 2026-12-12.** Roadmap row L4 ([`../PLATFORM_ROADMAP.md`](../../PLATFORM_ROADMAP.md) §0). **W1 is
> domain-only and was dispatched from the coordinator's design concurrently with this plan's writing (2026-12-12)**,
> on branch `claude/payments-premium-l4-l5-775efe`; at the time of writing its files were an untracked draft, so
> nothing below claims it is built, tested or merged. Every later wave waits on the M18 waves named in §5. Sister plan:
> [`M22-credit-ledger-and-payment-port-with-a-mock-provider.md`](../M22-credit-ledger-and-payment-port-with-a-mock-provider.md)
> (L5). Payment record: [ADR 0200](../../decisions/0200-payments-go-through-one-provider-neutral-payment-gateway-port-and-a-mock-adapter-stands-in-until-the-real-provider.md)
> (Proposed). Every wave follows [`../WORKFLOW.md`](../../WORKFLOW.md); QA gates review.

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
| — | *entitlement*: no hit | New concept; ADR 0200 and this plan introduce it |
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

*Corrected 2026-12-25 (§12, R1, R5, R6).* As written, `canUse` could not answer the `new-kitchen` subject: the subject
carries no figure and the figure is configuration the domain cannot read. **The daily figure is part of
`Entitlements`** (`newKitchensPerDay`: a non-negative safe integer, or `"unlimited"`); `UNRESTRICTED_ENTITLEMENTS` is
unlimited; `FREE_CONSUMER_ENTITLEMENTS` is **deleted** (a constant cannot hold a configured figure) and replaced by
`freeConsumerEntitlements(newKitchensPerDay)`. Instants are **epoch milliseconds**, never `Date` (the package's
purity scan bans the token; precedent `staff-changes/chisinau-day.ts:2`): the resolver takes `{ organizationKind,
nowMs, premiumPassExpiresAtMs?, freeNewKitchensPerDay }`. The kind union is declared in the domain (persistence
depends on the domain, never the reverse) and held equal to persistence's by a parity test.

**What unlocks premium (Q6).** Recommended: a **premium pass** per account — one row with an expiry, bought with
credits (M22 W5), e.g. 30 days for a configured number of credits. The ledger stays the only balance (ADR 0200 d4);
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

*Dated 2026-12-27:* the owner ruled that the locked premium rows are shown and **ordered at the end of the list**; a
misfit stays absent. See [`M21-W5-editor-plan.md`](M21-W5-editor-plan.md) §10 B1 and the notes on ADR 0032 and 0107.

*Dated 2026-12-27 (W5 built):* the client guard is a second judge, run in `applyResult` against the design before each
command, so a locked type's count never rises in a session; it is stricter than the server in one direction only, and a
premium body removed or swapped out cannot be put back in the same session (the note shown before both actions says so).
A refused preset blocks only itself. Plan: [`M21-W5-editor-plan.md`](M21-W5-editor-plan.md) §3.c, §12.4.

*Corrected 2026-12-25 (§12, R2–R4).* **The [inf] above is falsified by the source.** A resize, a depth change and a
dependent re-plan rebuild a seeded body through its catalogue equivalent and write the **equivalent's id**
(`rebuild-resized-bodies.ts:113-115`, reached from `set-width.ts:331`, `set-cabinet-depth.ts:177,196`,
`replan-dependent-members.ts:143`; asserted today by `tests/commands/set-width.test.ts:499-516`: `base-sink-800`
becomes `base-sink`). Counting raw `buildId`s would call that an addition. The multiset is therefore keyed by the
**resolved type** (`resolveCatalogEquivalent`'s id), not the raw `buildId`. "No equivalent → `basic`" is narrowed: only
a catalogue entry with `structuralReason` (the six corners, `void-engine.ts:202`) is `basic`; an unknown id, a
dangling equivalent, or a non-structural entry without one is **unresolved** — never basic, never a throw, counted by
raw id with the premium additions and refused whatever the entitlements. Only `placements[].body` is walked.

### 6.4 Generation and presets

The generator stays basic-only. Held by a W2 test: over seeded random rooms (fast-check), every placement
`generateKitchen` produces has tier `basic` under the placement-tier rule — so a later change that makes a premium row
generated fails here, before it reaches organization 1. Presets are owner data; a preset holding a type the account
cannot use is shown with a lock and its Select disabled with the reason (Q7), and the server's save check refuses the
copy's first `PUT` if a client applies it anyway.

*Corrected 2026-12-25 (§12, R7).* As written the test cannot fail today (every row is basic) and could pass over zero
successful rooms. It needs a floor of successful generations **per shape**, a permanent injected-premium arm that
must fire in every successful kitchen, a recorded seed and a runtime budget; see W2-5.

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

*Corrected 2026-12-25 (§12, R10, R12).* **Citations at `7ff63691`:** `limit-policy.ts` `CHISINAU_DAY` `:36`,
`MINT_DAILY_FIGURE` `:60`, the copy bucket's comment `:291`, `MINT_POLICY` `:305`, `DESIGN_DUPLICATE_BY_ACCOUNT_POLICY`
`:731`; the mint route now resolves the organization per request (`route.ts:48`) and asks the limiter at `:52-53`
(`refusalOfTheLimiter`, comment `:64-71`), before `mintDesignRow`. **The one-statement sketch is wrong at figure 0:**
`on conflict … do update … where used < $figure` guards only the update arm, so the day's first call inserts `used =
1` and succeeds even when the figure is 0. The insert arm needs its own guard (`insert … select … where 0 < $figure`);
W3-3 adds the figure-0 case. The domain's rule (`canUse` with `{ kind: "new-kitchen", usedToday }` answers `usedToday
< newKitchensPerDay`) and the statement must agree for every `used` in `0…F+1`, including F = 0; W3/W4 own that
parity check. The day key the statement stores comes from `allowanceDayOf(nowMs)` (`YYYY-MM-DD`, UTC).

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

Migration numbers are **assigned at dispatch**, after M18's last (`0055`) and whatever L2 and L3 (M23, M20) take;
this plan does not reserve any.

## 7. Waves

At most five must-fix items each; production files counted without their paired tests (WORKFLOW, *Scope discipline*).

| Wave | Items | Production files | Reading | Tier | Depends |
| --- | --- | --- | --- | --- | --- |
| **W1 Tiers and the entitlement check** (dispatched 2026-12-12 from the coordinator's design, concurrently with this plan) | (1) `CABINET_TIERS`, the private frozen per-id tier record, `cabinetTierOf` with `UnknownCabinetTypeError` (own keys only), `tieredBuildIds()`; (2) `Entitlements` (frozen `readonly CabinetTier[]`), `UNRESTRICTED_ENTITLEMENTS`, `FREE_CONSUMER_ENTITLEMENTS`; (3) `EntitlementSubject` (one member) and `canUse`, exhaustive with a `never` check; (4) `canUseTier`, the injectable inner check, basic short-circuited; (5) the folder index | `src/entitlement/cabinet-tier.ts`, `entitlements.ts`, `index.ts` | This plan §2 *Must not happen*, §6.1, §6.2; the coordinator's design spec (W1 section); `catalog.ts:512-834`; `account/capabilities.ts` (the own-key pattern, `isRole`); ADR 0197 d3; backlog 382 | Full | Nothing |
| **W2 Domain rules the server and editor need** | (1) the placement-tier rule over a `BodyCatalog` and a tier lookup passed in as a parameter (production passes `cabinetTierOf`; tests pass a lookup that makes a type premium, since the tier record is private): insertable → own; equivalent → equivalent's; none → `basic`; (2) `resolveEntitlements` from kind, pass expiry and `now`; (3) `addedPremiumPlacements({ stored, candidate }, tiering)`, where `tiering` groups the catalogue and the tier lookup, and a judgement naming each added type; (4) the `new-kitchen` subject and `allowanceDayOf(instant)` (UTC day key); (5) the generator-is-basic property test (test only) | `src/entitlement/placement-tier.ts`, `resolve-entitlements.ts`, `added-premium-placements.ts`, `daily-allowance.ts`, `entitlements.ts` (the new member) | §6.2–§6.5; `catalog.ts:1033-1053`; `design.ts:58`; `generation/generate-kitchen.ts` (entry only); `fixtures/kitchen-l-design.ts:340,511,531`; ADR 0022; ADR 0110 (the corner is structural data); W1's files. ***Corrected 2026-12-25 (§12):*** *items are now (1) the allowance in `Entitlements` and the `new-kitchen` subject; (2) `resolveEntitlements` over epoch milliseconds and a domain-declared kind; (3) the placement-tier rule (resolved type, structural → basic, else unresolved) and the generator property; (4) `addedGatedPlacements` and `lockedAdditionsOf` keyed by resolved type; (5) `allowanceDayOf(epochMs)`. Files and reading per §12.3* | Full | W1 (in the tree) |
| **W3 The two tables** | (1) the pass table: migration, store under the executor, fake, contract with the two-organization case; (2) the allowance table: same, with the one-statement judge-and-count upsert; (3) the column grants and the privilege test; (4) the prune job, iterating consumer organizations; (5) the live falsifiers of §8 W3 on `lemn_conf_m21_test` | 2 migrations, 2 Neon stores, 2 statement modules, the prune module (excess: migrations, declared) | §6.5, §6.7; M18 §5.2 (statement rule), §7 W1b T-4 (prune shape), W8b, W9; ADR 0197 d2, d9–d12 and its W0 note (S0.4 grants); ADR 0006, 0151; `scoped-executor.ts`; `application-role-privileges.test.ts`; the grants runbook | Full (security reviewer added) | M18 W3, W4b; M18's migrations through `0055` in the tree |
| **W4 The server checks** | (1) the entitlement resolver in `apps/web` (resolved organization's kind + the account's pass → `Entitlements`); (2) the mint: organization 1 requires a verified account and spends one allowance after ADR 0147's bucket; (3) the account copy route counts the same allowance; (4) the save check on `PUT`/`PATCH /api/designs/[id]` refuses added premium placements, organization 1 only; (5) ADR 0147's dated amendment (scribe); **the account id comes from the session, never from the request**: row security separates organizations, not accounts inside one (W3 security review, 2026-12-26) | `lib/server/entitlement/request-entitlements.ts` (new), `app/api/designs/route.ts`, `app/api/designs/[id]/route.ts`, `lib/server/account/kitchen-mutations.ts`, `rate-limit/rate-limited-response.ts` (the new refusal) | §2, §6.3, §6.5; ADR 0147 (with Amendment A), 0155, 0172 d7–D8, 0187 (staff exemption), 0197 d4, d6; M18 §7 W3 rulings (a)–(h); `route.ts:42-111`; `[id]/route.ts:170,177` (`PUT`, `PATCH`; read 2026-12-25); `duplicate/route.ts`; `limit-policy.ts:34,58,289-306,728-735`. ***Done 2026-12-27 on the branch; corrected (W4 plan §5, item 1):*** *the kind is discarded today by `read-organization-or-refuse.ts`, so W4 also changed that file and the duplicate route, and the browser needed `persistence/{design-request-errors,fetch-configuration-repository}.ts`. Further new files under `lib/server/entitlement/`: `free-allowance-figure.ts`, the two store instances, `cabinet-tiering.ts`, `premium-save-check.ts`, `entitlement-responses.ts`, `consumer-mint.ts`. Outcome: W4 plan §11* | Full (security reviewer added) | W2, W3, M18 W1b, W4a, W4b |
| **W5 The editor** | (1) insert and swap offers show a premium type locked, disabled with its reason; (2) presets with a locked type shown locked, Select disabled; (3) organization 1's editor, review and contact form show no price; (4) the `limited` hand-off names the daily allowance in organization 1; (5) mobile capture at the agreed viewport | the offer-list query or panel section, the preset card, the price bar and review sections, `generation-steps.tsx`, message files (excess declared at dispatch) | §6.3, §6.4, §6.6; DEVELOPMENT-SPEC §9, §10.1, §13.1; ADR 0109; `milestones/README.md` *Rules every phase inherits*, *Mobile gate*; `docs/design/mockups/platform/`; `best-practices/browser-and-visual-qa.md` | Light + visual review | W4, M18 W6b |
| **W6 English** | (1) `en` in routing; (2) a complete `en` message file with a parity test against `ro`; (3) the translations overlay accepts `en`; (4) ADR 0095 and 0188 amendments (scribe); (5) the language switcher lists three | `i18n/routing.ts`, `messages/en.json`, the overlay's locale list, the switcher | OD-12; ADR 0095, 0188; backlog 354, 380; `routing.ts:4` | Light | Nothing in M18; coordinate with L2's 380 |

**QA reading, every wave:** this plan §2 *Must not happen* and §8 for the wave; `best-practices/engineering-conventions.md`,
*Coverage an adversarial pass owes*; for W3 and W4 also ADR 0006 and 0151 and M18 §5.2. **Logic reviewer (W1–W4):** §6;
ADR 0197 d2–d4; ADR 0200 d4; for W4 ADR 0147 and 0172. **Clean-code reviewer (W1–W4):**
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
  `process`. *Corrected 2026-12-25 (§12, R6): no test under `tests/entitlement/` holds this; the package-wide scan
  `tests/contact/qa-8h-package-purity.adversarial.test.ts` does (it reads all of `src/`, and bans the token `Date`
  except `Date.parse(`, `node:` imports, `Math.random`, `process.*`). It is not narrowed: W2 takes epoch milliseconds.*

### W2 Domain rules

*As written 2026-12-12, superseded by the corrected set after it (2026-12-25, §12); kept for the record. What was
wrong: W2-1 called every body without an equivalent basic; W2-2/W2-3 used `Date` and a constant that cannot hold a
configured figure; W2-4 keyed by raw `buildId`, which a resize rewrites; W2-5 had no floor and no live sabotage; W2-6
did not say how a time zone is made to take effect; no criterion covered the allowance check itself.*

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

**Corrected set (2026-12-25, §12). These are W2's acceptance criteria.** *P* (and *Q*) are injected premium types: a
tiering whose `tierOf` answers `premium` for each id in an injected set and defers to `cabinetTierOf` otherwise.

- **W2-1 (placement tier, total).** For every entry of `buildKitchenLBodyCatalog(d)` at each declared depth (600, 700):
  an insertable id answers `tiered`, its own tier, `typeId` its own id; a seeded entry with an equivalent answers the
  equivalent's tier with `typeId` the equivalent's id; each of the six corners answers `tiered`/`basic`, `typeId` its
  own id; **no shipped entry answers `unresolved`**, and each answer is the same at both depths. With `base-sink` as P,
  `base-sink-800` answers `premium`, `typeId` `base-sink`. Through an injected catalogue, without a throw:
  an id the catalogue lacks (named cases `""`, `"__proto__"`, `"constructor"`, plus fast-check strings) is
  `unresolved`; an entry whose `catalogEquivalentId` is absent from the catalogue, or names a non-insertable entry, is
  `unresolved`; a non-insertable entry with neither an equivalent nor `structuralReason` is `unresolved`; a structural
  entry that declares a resolvable equivalent answers the **equivalent's** tier (a structural mark never hides a
  premium). Sabotage: answering `basic` for "no resolvable equivalent" (the 2026-12-12 wording) turns the three
  non-structural cases red.
- **W2-2 (manufacturer unrestricted; the kind).** For `manufacturer`, `resolveEntitlements` answers the very
  `UNRESTRICTED_ENTITLEMENTS` object for any `nowMs`, any `premiumPassExpiresAtMs` (absent, past, future, `NaN`) and
  any `freeNewKitchensPerDay` (including `-1`, `1.5`, `NaN`) — property; it validates nothing for a manufacturer. A
  kind outside the union (cast) throws an `Error` naming it and never answers unrestricted or free. Parity: a test in
  `packages/persistence/tests` asserts the domain's and persistence's `ORGANIZATION_KINDS` are equal as sets and that
  the two `OrganizationKind` types are mutually assignable (compile-time); adding a kind to one side alone turns it red.
- **W2-3 (pass boundary; inputs).** For `consumer` with figure F: no pass → deep-equal to
  `freeConsumerEntitlements(F)`; `nowMs = expiry − 1` → premium unlocked and `newKitchensPerDay` still F; `nowMs =
  expiry` → not unlocked; after → not unlocked (property over both instants). A consumer call throws `RangeError` for a
  figure that is negative, fractional, `NaN`, infinite or above `Number.MAX_SAFE_INTEGER`, and for a `nowMs` or
  expiry that is not finite or beyond ±8.64e15 ms; never a silent unlock. F = 0 is accepted.
- **W2-4 (added, keyed by resolved type).** With P injected: an unchanged candidate adds nothing; moving a P placement
  adds nothing. **Real commands on the seeded kitchen:** with `base-sink` as P, `resizeTo(world, "p0", 600)` on
  `set-width.test.ts:500`'s setup first asserts the raw id moved `base-sink-800` → `base-sink` (so the case is not
  vacuous), then adds nothing; the same with `wall-cabinet` as P (`p11` migrates as a co-member); `setCabinetDepth`
  600 → 700 on `KITCHEN_L_DESIGN` with `wall-cabinet` as P asserts at least one raw id changed, then adds nothing
  (probe [run]: accepted, 21 raw ids migrate, e.g. `p11` `wall-2door-800` → `wall-cabinet`, `p13` `hood-600` →
  `hood`); swapping `p0` (`base-sink-800`) into `base-sink` through `insertBody` with a placement target, with
  `base-sink` as P, adds nothing (probe [run]: accepted, the body returns as a new placement `n0`, so the count must
  not key on placement ids either). Sabotage: keying the count by raw `buildId` turns these red. Swapping a basic body into P adds one P;
  inserting two P adds two; removing P and inserting a different premium Q adds one Q and no P. Unresolved: an unknown
  id in both revisions adds nothing; only in the candidate → one unresolved addition, which `lockedAdditionsOf` names
  even under `UNRESTRICTED_ENTITLEMENTS`; only in the stored revision → nothing and no throw; a dangling equivalent
  (injected catalogue) counts as unresolved. A P id in `emptyColumns[].depthFromBuildId` or
  `columnExtents[].depthFromBuildId` adds nothing. Properties: a candidate whose gated multiset is a sub-multiset of the
  stored one adds nothing; the count added per resolved type is `max(0, candidate count - stored count)` (a candidate
  holding fewer P than the stored design adds nothing, because its removals cancel additions; appending k P to a
  candidate that holds at least as many P as the stored design adds exactly k more); the answer does not depend
  on placement order (shuffled). *Corrected 2026-12-25 from "appending k ... adds exactly k more", which is false
  below the stored count; source: `added-gated-placements.ts` `countsAbove`, read.*
  `lockedAdditionsOf` returns the premium additions iff `canUseTier(E, "premium")` is
  false, and every unresolved addition always.
- **W2-5 (the generator is basic, with a floor).** For each arm of `ROOM_SHAPES_AT_DEPTH` (L, straight, U; each at 600
  and 700), `fc.assert` with a recorded seed and `numRuns: 200`: every placement of every successful `generateAt`
  result answers `tiered`/`basic` under `{ catalog: catalogAt(d), tierOf: cabinetTierOf }` (none `unresolved`); at
  least **150 successful kitchens per shape**, and corner placements counted > 0 in the L and U arms. A permanent second
  arm, same seed: with `base-sink` as P, **every** successful kitchen holds at least one premium placement. Budget: the
  file under 10 s locally. Measured 2026-12-25, seed `20261225`, 200 runs each [run]: L 187 succeeded, straight 200, U
  179; `base-sink` in 187/187, 200/200, 179/179; about 1.4 s for all 600 generations. The implementer records the
  counts their seed gives in the test's comment.
- **W2-6 (day key).** `allowanceDayOf(Date.UTC(2026, 11, 25))` and `+ 86_399_999` answer `"2026-12-25"`, `+ 86_400_000`
  answers `"2026-12-26"`; `0` → `"1970-01-01"`; `-1` → `"1969-12-31"`; `2028-02-29` and a year end hold. `RangeError`
  for `NaN`, ±`Infinity` and |ms| > 8.64e15. Time zone: for each of `"Pacific/Kiritimati"` (UTC+14) and
  `"Pacific/Pago_Pago"` (UTC−11): `vi.stubEnv("TZ", zone)`, `vi.resetModules()`, a dynamic import of the module, a
  proof that the runtime moved (`new Intl.DateTimeFormat().resolvedOptions().timeZone === zone`, precedent
  `apps/web/tests/lib/server/staff/qa-l3-s8-query.adversarial.test.ts:714-725`), then the same answers;
  `vi.unstubAllEnvs()` after each. Sabotage: dropping `timeZone: "UTC"` from the formatter turns a zone red.
- **W2-7 (the allowance check).** `canUse(E, { kind: "new-kitchen", usedToday })` with figure F: `usedToday = F − 1` →
  true, `= F` → false, `> F` → false; F = 0 and `usedToday = 0` → false; `UNRESTRICTED_ENTITLEMENTS` → true for every
  valid `usedToday` up to `Number.MAX_SAFE_INTEGER`. Property for F in 0…50 and `usedToday` in 0…60: the answer is
  `usedToday < F`. A negative, fractional, `NaN` or infinite `usedToday` throws `RangeError` under every value, and so
  does a caller-built `Entitlements` whose figure is invalid. `freeConsumerEntitlements` validates as W2-3. The W1
  suites pass after their mechanical migration (§12.3, S1), the exported values stay frozen (W1-5), and an unknown
  subject kind still throws an `Error` naming it (`entitlements.adversarial.test.ts:122-130`).
- **W2-8 (purity and graph).** `tests/contact/qa-8h-package-purity.adversarial.test.ts` and
  `tests/dist-module-graph.test.ts` pass unchanged over the new files, after a build; `daily-allowance.ts` imports
  nothing from `entitlements.ts`.

### W3 The two tables

- **W3-1 (born scoped).** Each new table has `organization_id` not null, **no default**, a foreign key to
  `organizations` and none to `accounts`, RLS enabled and forced with exactly ADR 0197 d2's policy (catalogue query in the test). An insert
  that omits `organization_id` fails `not null`.
- **W3-2 (contracts).** Each store passes its contract on fake and Neon, including the two-organization case: A's
  writes never appear in B's reads.
- **W3-3 (allowance under concurrency, live).** With figure F, 2F concurrent judge-and-count calls for one account and
  day on `lemn_conf_m21_test` count exactly F successes and F refusals, and the stored `used` is F; a different account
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

*Corrected 2026-12-27 (W4 plan §5; W4 built; the criteria above stay as written):*

- **W4-1** gains the copy route, `PATCH`, operator and administrator callers, "no pass-store call" and "no extra design
  read". **With `wall-lift` injected as premium, an organization 2 `PUT` and `PATCH` that add it answer 200**, with no
  `loadEditable`, no session read for entitlements and no pass getter call.
- **W4-2.** "Writes no counter" becomes "writes no allowance row": ADR 0147's bucket counts an anonymous mint as it
  counts every mint. "The sign-in refusal" becomes **401** (no session) or **403** (a session without `design.edit.own`).
  "Shown as the existing `limited` hand-off" (§6.5) holds only with W4's client change, which maps
  `DAILY_ALLOWANCE_REACHED` to the day's limit (ADR 0155, dated note on decision 9).
- **W4-3** gains the shared count (a mint then a copy at figure 1 refuses the copy, and the reverse) and "no spend on a
  404": a copy of an unknown, foreign, hidden or deleted id answers 404 without spending; both copy buckets are asked
  before the spend.
- **W4-4.** The injected type is `wall-lift`, not a type the fixture resolves to (§12.2 R11b). It gains the no-oracle,
  no-fall-through, laziness and whose-pass cases. The W4 note "judge a save against the stored revision named by
  `x-expected-revision`" is safe only with the direct 409 when the loaded revision differs.
- **W4-6 and W4-7 are new** (parity of the day key and of the count against the domain's `canUse`; the static censuses).
- **As built, two behaviours the plan did not state.** A kind outside the union answers the platform's 500 on the mint
  and the save and the account wire's 503 on the copy; nothing is written. A gated candidate with an id not of a design
  id's shape answers 403 itself. Detail: W4 plan §2.6, §2.7.

**W4 notes (2026-12-25, from the W2 and W3 reviews; for W4's planner):**

- The account id comes from the session, never from the request.
- The day is `allowanceDayOf` on the server clock. A W4 test pins that it agrees with the store's `requireAllowanceDay`.
- The figure comes from server configuration, bounded to 2147483647 where it is read. The store refuses a larger one (`requireAllowanceFigure`, `daily-allowance-store.ts`), so an unbounded value would fail every mint instead of being caught at start-up.
- Never fall back to the fake store in production.
- Map `NO_PREMIUM_PASS` to an absent expiry.
- Judge a save against the stored revision named by `x-expected-revision` (`[id]/route.ts:78`).
- Tier the candidate with `buildKitchenLBodyCatalog(cabinetDepthMmOf(candidate))` and `cabinetTierOf`.
- Decide whether a mint needs an idempotency key: a lost reply can count a spend the caller never saw (W3 plan D4, R4).
- Re-check the cited lines in `[id]/route.ts`: `PUT` is at `:170` and `PATCH` at `:177` today.

### W5 The editor

**W5 note (2026-12-25):** tell customers two things. A premium cabinet removed after the pass ends cannot be put back.
A premium cabinet inserted during the pass but saved after it ends is refused.

**For M22 (copied into M22's plan, §5.7, at this plan's archiving):** bound `expires_at` when writing it (W3's check allows only
`'2000-01-01'` up to before `'10000-01-01'`). Passes need backup and must be deleted with the account.

**W5 built, 2026-12-27:** criteria W5-1 to W5-4 were built to as refined in [`M21-W5-editor-plan.md`](M21-W5-editor-plan.md) §6; its §12 states what
was run (coordinator-run, relayed) and what was not (no browser view of a consumer organization's own pages; iPhone Safari not
tried). *Plan items replaced by later rulings:* the review and contact pages show no figure, and **their prose mentions no
price either** (owner, relayed, ADR 0197 dated amendment 2026-12-27); W7 replaces the quote request.

**For M22, corrected for what was built (copied into M22's plan, §5.7; W5 plan §11):**
- Re-evaluate the locks when a pass is bought or expires in an open editor, and refresh them on sign-in and sign-out. W5
  derives the list once, when the page renders.
- Let a 422 recover without a reload. **As built, the `premium-locked` latch already clears when a load shows the stored
  copy again, not only on a reload** (`releasePremiumLock`); a refusal of another kind stays.
- **A refused preset blocks only itself**, so any other preset is still copied. Statuses clear on Back (coordinator,
  relayed; the Back path was not read by the scribe).

- **W5-1 (locked, with reason).** In organization 1 with a free account and an injected premium type, the offer
  appears, is disabled, and names its reason; it cannot be activated by keyboard or touch. In organization 2 the offer
  list is identical to `35c64aa5`'s.
  *Dated 2026-12-27 (owner):* the locked rows are ordered after the usable ones, each group in `offersFor`'s order; see
  [`M21-W5-editor-plan.md`](M21-W5-editor-plan.md) §6 W5-1 and §10 B1.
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
| Q1 | The free figure: new kitchens a day per consumer account | **Answered by the owner, 2026-12-27: 5**, as configuration (the default; `d4e97fc3`). The recommendation had been 1 (intent B: *"such as one new kitchen a day"*); it was raised because 1 blocked a consumer who changes the room and composes again |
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
  *Corrected 2026-12-27 (W4 plan §5 item 8, §9; source-verified `room/use-generation.ts:1-13`): this does not hold for
  Step 1.* Each composition and each preset copy mints a row, so each uses the day's allowance. Whether the editor has an
  in-editor regeneration that avoids the mint was not checked.
- **ANSWERED by the owner, 2026-12-27 (was: open owner decision before launch; W4 plan §10, Q-W4-4).** **Every Step 1
  composition and every preset copy that mints a kitchen still uses one unit of the day's allowance**; what changed is
  the number. W4 was built at a default of 1, where composing again after changing the room was refused (429
  `DAILY_ALLOWANCE_REACHED`, shown as `limited`) until the next UTC day. The owner accepted the recommendation to
  raise it, and the default is now 5 (`d4e97fc3`); the figure remains configuration
  (`CONSUMER_FREE_NEW_KITCHENS_PER_DAY`). Q1's earlier recommendation of 1 is superseded.
- **The allowance is per account, not per person** (added 2026-12-27; W4 plan §9). One person with several confirmed
  accounts has several allowances, bounded by the per-network mint limit and the registration limits. **Accepted for
  now by the owner, 2026-12-27.**
- **Organization 1 is unreachable live until the host gate opens** (M18 §2 amendment; backlog 388). W4 and W5 are
  proved with fakes and mapped test hosts; their live arm waits for L2. A plan that reads W4 as "consumers can sign up"
  is wrong.
- **A premium type with no premium row is a mechanism without a subject** (ADR 0118's tension). Mitigated by testing
  with injected tiers (W1-4, W2-1, W2-4, W4-4) so the first real premium row needs no new code.
- **The allowance's count-before-mint loses one allowance on a failed mint** [inf]. Accepted (written when the default was one a day; it is now five, one unit lost); recorded
  so a support case has the answer.
- **Organization 1 has no price book (W5 plan F1; found 2026-12-27).** Every price-dashboard row is Lemnaria's, so in a
  consumer organization the review is refused (`PRICING_FAILED`) and the settings sheet offers no material or hardware. W5
  hides prices correctly either way. Backlog 441; the W7 plan (§3.1) proposes a price-free catalogue and a book-free review
  rather than seeding a book. The whole book would still reach a consumer page's data if one were seeded (backlog 442).
- **Hiding prices by organization kind could leak through a shared component** that reads the price book directly.
  W5-3's DOM sweep is the guard; a component census is the reviewer's to ask for.

## 11. Verification

Per wave: the paired suites run by QA and re-run by the coordinator with `rtk proxy`, the sabotage pairs named in the
criteria (R6), and for W3 the live cases on `lemn_conf_m21_test` (never an application database, ADR 0006). W5 adds
captures at the agreed mobile viewport. At the milestone's close: `pnpm ci:local`, the test audit, and STATUS, the
backlog (354, 356, 382) and ADR 0147 updated by the scribe.

**Close obligation: undo the test-database guard (S0, `8278e1a6`) as the last commit before the merge.** A plain `git
revert 8278e1a6` conflicts: later commits changed `M21-W3-tables-plan.md` and `live-suite-census.test.ts`, which it also
touched [run, 2026-12-26, `git merge-tree`]. So undo it by hand:
- `git grep -n "REVERT BEFORE M21"` lists every place in the code, the tests and `environments-and-resources.md`. Put
  back the text of `8278e1a6~1` there, and remove `qa-m21-w3-s0-guard.adversarial.test.ts` with its census entry.
- Keep the milestone plan as it is, and keep every census entry that `828084b6` added.
- Two tests are weaker while the guard stands and must come back at full strength: the "same database" half of
  `apps/web/tests/e2e/support/e2e-server-database-url.test.ts`, and the several-name branch of
  `packages/persistence/tests/migration-target.test.ts`.
- `packages/persistence/src/migrations` must not change. Afterwards the `git grep` above finds nothing outside `docs/`.

## 12. W2 plan check (2026-12-25)

Re-read at `7ff63691`. Tiers: **[src]** read in this tree at `7ff63691`; **[run]** executed by the planner on
2026-12-25 with `rtk proxy`; **[inf]** reasoning, with its falsifier. Every ruling proceeds on the owner's
2026-12-12 instruction (*record recommendations and proceed*); nothing here waits on him.

### 12.1 What moved since `35c64aa5` [src]

W1 is in the tree (`src/entitlement/{cabinet-tier,entitlements,index}.ts`, `tests/entitlement/*`, re-exported at
`src/index.ts:554`); `FREE_CONSUMER_ENTITLEMENTS` is used only there and in those tests (no `apps/web` or
`persistence` use). Lines that drifted: `resolveCatalogEquivalent` is `catalog.ts:1033-1047` (was `-1046`);
`ORGANIZATION_KINDS` is `persistence/src/organization-directory.ts:48` and `Organization.kind` `:60` (were `:41`,
`:53`); the `limit-policy.ts` and mint-route lines are corrected in §6.5. `[id]/route.ts` has `PUT` at `:170`, `PATCH`
at `:177`, and validates the candidate with `validateDesignForCatalog` before the write (`:322-391`), so
`UNKNOWN_BUILD_ID` (`validate-design.ts:936`, a refusal at `:165`) already answers before any W4 check; W4's
planner re-checks its own row. Unchanged: `catalog.ts:512`, `:834`, `:1049-1053`; `design.ts:58`;
`kitchen-l-design.ts:340,511,531`.

### 12.2 Rulings

- **R1 The figure lives in `Entitlements`.** `newKitchensPerDay: number | "unlimited"` (a non-negative safe integer);
  `UNRESTRICTED_ENTITLEMENTS` carries `"unlimited"`. `FREE_CONSUMER_ENTITLEMENTS` is deleted, replaced by
  `freeConsumerEntitlements(newKitchensPerDay)`; the W1 tests migrate mechanically (S1). Why a field and not a second
  argument: one value answers every gated question, and the figure travels with the account's resolution [inf].
  `Infinity` is refused as a figure: not an integer, not JSON-safe.
- **R2 Count by resolved type.** Source: `rebuild` writes `plan.body.buildId` (`rebuild-resized-bodies.ts:113-115`),
  which `resolveRebuildBody` sets to the equivalent (`resolve-column-members.ts:178-190`); reached from `setWidth`
  (`set-width.ts:331`), `setCabinetDepth` (`set-cabinet-depth.ts:177,196`) and dependent re-plans
  (`replan-dependent-members.ts:143,207`). Only `moveHood` (`rebuild-resized-bodies.ts:30`, a width change) and `reseat`
  (`set-cabinet-depth.ts:390`, structural bodies) keep the id; `migrateDesign` writes no `buildId` [src]. Probe
  [run]: `setCabinetDepth` 600 → 700 on `KITCHEN_L_DESIGN` migrates 21 placements, the hood included; a swap into the
  body's own equivalent returns it under a new placement id.
- **R3 Unresolved is its own outcome.** `resolveCatalogEquivalent` answers `undefined` for an unknown id, a missing or
  non-insertable equivalent, and an entry with none (`catalog.ts:1040-1045`). Only an entry carrying
  `structuralReason` is `basic`; the rest are `unresolved`, counted by raw id, always locked. Why: an unchanged old
  revision holding a since-removed id adds nothing — such a save is already refused by catalogue validation today
  (`UNKNOWN_BUILD_ID`, §12.1); this rule adds no refusal and does not change that one — a forged new id is refused by
  both, and nothing throws inside the save check. Today every shipped
  no-equivalent entry is a corner [src: the six `STRUCTURAL_CORNER` spreads, `kitchen-l-design.ts:277-609`], and a
  dangling pointer cannot be built (`catalogEquivalentNamer`, `:173-190`, resolves against insertable rows and throws).
  `tierOf` throwing `UnknownCabinetTypeError` for an insertable id is a catalogue defect W1-1 already forbids; it
  propagates.
- **R4 Bodies live in `placements[].body` only** (`design.ts:57-78`, `:209`). `emptyColumns[]` and `columnExtents[]`
  carry `depthFromBuildId` (`:105`, `:116`, `:213-222`), depth provenance, not a body; `presetId` (`:208`) is a
  reference; `settings` holds tier ids, not bodies. The rule walks placements only (W2-4 holds the two
  `depthFromBuildId` cases).
- **R5 The kind is declared in the domain.** `persistence` depends on the domain (`persistence/package.json:31`), so the
  domain cannot import `ORGANIZATION_KINDS`. W2 declares the same two-member union in `resolve-entitlements.ts`;
  persistence's production code is untouched; a parity test in `packages/persistence/tests` holds them equal (W2-2).
  Recommended for W3 (which touches persistence): re-export persistence's list from the domain and keep the test.
  The resolver switches exhaustively and throws on anything else; "not consumer" never means unrestricted.
- **R6 Instants are epoch milliseconds.** The purity scan bans every `Date` token except `Date.parse(`
  (`qa-8h-package-purity.adversarial.test.ts:44-45`, over all of `src/`, `:195`), so `allowanceDayOf(instant: Date)`
  would turn it red. It is not narrowed: the domain's precedent is epoch ms in, `RangeError` when not finite or beyond
  ±8.64e15 (`staff-changes/chisinau-day.ts:2,21-26`; `digest-eligibility.ts:22`). W4 passes `now.getTime()`; an
  invalid `Date` there gives `NaN`, which the domain refuses with `RangeError`.
- **R7 The generator sweep** reuses `ROOM_SHAPES_AT_DEPTH` (`tests/support/approved-room-arbitraries.ts:56`),
  `generateAt` and `catalogAt` (`tests/support/run-end-absorb-kitchens.ts:41,64`), and the seed-and-floor pattern of
  `tests/preset/adapted-preset-tops-over-tall-bodies.rule.adversarial.test.ts:78-98`. `base-sink`, not `base-cabinet`,
  is the injected type: `base-cabinet` was absent from 146 of 200 straight kitchens [run].
- **R8 Time zone.** A module-level `Intl.DateTimeFormat` fixes its zone at import, so the test stubs `TZ`, resets
  modules and imports afresh, and proves the zone moved before asserting (W2-6).
- **R9 `canUse`'s switch.** With two members the `eslint-disable` (`entitlements.ts:55`) goes. In `default`,
  `subject` itself is `never`, so `subject.kind` no longer compiles: `assertNever` takes the subject, and its message
  still prints the kind, since `entitlements.adversarial.test.ts:122-130` expects `/daily-generation/`.
- **R10 §6.5's figure-0 bug** is passed to W3 (corrected in §6.5).
- **R11 For W4/W5 and Q5, recorded, not built here.** (a) The editor has no undo [src: a full `grep -iE
  "undo|redo"` over `apps/web/src` finds prose only]: a free account that removes a premium body after its pass ends
  cannot put it back, because the stored revision no longer holds it. That is Q8's rule working; W5 should say so
  before a removal. (b) The mint stores the seeded L fixture as the first revision, and counting by resolved type
  makes every type the fixture resolves to a free baseline: were `wall-cabinet` or `open-shelf` made premium, a free
  account could place as many as the fixture holds in every new kitchen. **Never make premium a type the fixture
  resolves to** unless W4 changes the baseline; `wall-lift` and `tall-fridge-housing` (Q5's candidates) are
  unaffected.

### 12.3 W2 slices

One implementer, in order (S2 needs S1; S4 needs S3). Production files: the five below plus `index.ts`
(re-exports only, declared as the sixth).

| Slice | Items | Production file | Paired tests | Reading |
| --- | --- | --- | --- | --- |
| S1 | Allowance field, `new-kitchen` subject, `freeConsumerEntitlements`, R9; migrate W1's tests (`FREE_CONSUMER_ENTITLEMENTS` → `freeConsumerEntitlements(1)`; caller-built values at `entitlements.test.ts:20,77` and `entitlements.adversarial.test.ts:32` gain `newKitchensPerDay`) | `src/entitlement/entitlements.ts` | `tests/entitlement/new-kitchen-allowance.test.ts` (new); `entitlements.test.ts`, `entitlements.adversarial.test.ts` (migrated) | §6.2, §12.2 R1, R9; W2-7; `src/entitlement/*`; `tests/entitlement/*`; `staff-changes/chisinau-day.ts` (validation precedent) |
| S2 | `resolveEntitlements`, the domain's kind union, the parity test | `src/entitlement/resolve-entitlements.ts` | `tests/entitlement/resolve-entitlements.test.ts`; `packages/persistence/tests/organization-kind.domain-parity.test.ts` | §6.2, R5, R6; W2-2, W2-3; ADR 0197 (d3: organization 1 is consumer; d9: by kind, never by id); `persistence/src/organization-directory.ts:44-61` |
| S3 | Placement-tier rule; the generator property | `src/entitlement/placement-tier.ts` | `tests/entitlement/placement-tier.test.ts`; `tests/entitlement/generator-is-basic.property.test.ts` | §6.3, §6.4, R3, R7; W2-1, W2-5; ADR 0022 (with its 2026-08-27 amendment); ADR 0110 (the corner is structural data); `catalog.ts:1029-1053`; `void-engine.ts:180-210`; `fixtures/kitchen-l-design.ts:130-200, 700-726`; `generation/generate-kitchen.ts:188-325` (entry only); the R7 helpers |
| S4 | `addedGatedPlacements`, `lockedAdditionsOf` | `src/entitlement/added-gated-placements.ts` | `tests/entitlement/added-gated-placements.test.ts`; `tests/entitlement/added-gated-placements.commands.test.ts` | §6.3, R2–R4; W2-4; `design.ts` (whole); `commands/resolve-column-members.ts:170-190`; `commands/rebuild-resized-bodies.ts`; `commands/set-cabinet-depth.ts:160-210`; `tests/commands/set-width.test.ts:495-520`; `tests/support/{commands,kitchen-world}.ts` |
| S5 | `allowanceDayOf` | `src/entitlement/daily-allowance.ts` | `tests/entitlement/daily-allowance.test.ts` | §6.5, R6, R8; W2-6, W2-8; `staff-changes/chisinau-day.ts`; `apps/web/tests/lib/server/staff/qa-l3-s8-query.adversarial.test.ts:700-745` |

**Exported names** (all through `src/entitlement/index.ts`, except where marked):

```ts
// entitlements.ts
export type NewKitchenAllowance = number | "unlimited";
export interface Entitlements { readonly unlockedTiers: readonly CabinetTier[]; readonly newKitchensPerDay: NewKitchenAllowance }
export interface NewKitchenSubject { readonly kind: "new-kitchen"; readonly usedToday: number }
export type EntitlementSubject = CabinetTypeSubject | NewKitchenSubject;
export const UNRESTRICTED_ENTITLEMENTS: Entitlements;            // every tier, "unlimited"
export function freeConsumerEntitlements(newKitchensPerDay: number): Entitlements;   // basic only; RangeError
export function canUse(entitlements: Entitlements, subject: EntitlementSubject): boolean;
export function canUseTier(entitlements: Entitlements, tier: CabinetTier): boolean;  // unchanged
// module export only, not in the index: createEntitlements(tiers, newKitchensPerDay) for the resolver
// resolve-entitlements.ts
export const ORGANIZATION_KINDS: readonly ["consumer", "manufacturer"];   // frozen
export type OrganizationKind = (typeof ORGANIZATION_KINDS)[number];
export interface EntitlementFacts {
  readonly organizationKind: OrganizationKind;
  readonly nowMs: number;
  readonly premiumPassExpiresAtMs?: number | undefined;   // absent: no pass
  readonly freeNewKitchensPerDay: number;
}
export function resolveEntitlements(facts: EntitlementFacts): Entitlements;
// placement-tier.ts
export interface CabinetTiering { readonly catalog: BodyCatalog; readonly tierOf: (buildId: string) => CabinetTier }
export type PlacementTier =
  | { readonly kind: "tiered"; readonly tier: CabinetTier; readonly typeId: string }
  | { readonly kind: "unresolved"; readonly buildId: string };
export function placementTierOf(buildId: string, tiering: CabinetTiering): PlacementTier;
// added-gated-placements.ts (renamed from the plan's addedPremiumPlacements: it also counts unresolved bodies)
export interface DesignRevisions { readonly stored: Design; readonly candidate: Design }
export interface TypeAddition { readonly typeId: string; readonly count: number }
export interface GatedAdditions { readonly premium: readonly TypeAddition[]; readonly unresolved: readonly TypeAddition[] }
export function addedGatedPlacements(revisions: DesignRevisions, tiering: CabinetTiering): GatedAdditions;
export function lockedAdditionsOf(additions: GatedAdditions, entitlements: Entitlements): readonly TypeAddition[];
// daily-allowance.ts
export type AllowanceDayKey = string;   // YYYY-MM-DD, UTC
export function allowanceDayOf(epochMs: number): AllowanceDayKey;   // RangeError when not finite or beyond ±8.64e15
```

`TypeAddition` lists are sorted by `typeId`. Production builds the tiering as `{ catalog:
buildKitchenLBodyCatalog(cabinetDepthMmOf(candidate)), tierOf: cabinetTierOf }`; W2-1 proves the answer is
depth-independent, so one catalogue serves both revisions.

**Run** (dist is absent in a fresh worktree; the module-graph test fails on a missing or stale build):

```sh
pnpm --filter @lemnaria/configurator-domain run build
pnpm --filter @lemnaria/configurator-domain exec vitest run --config vitest.config.ts tests/entitlement \
  tests/contact/qa-8h-package-purity.adversarial.test.ts tests/dist-module-graph.test.ts
pnpm --filter @lemnaria/configurator-domain run typecheck   # vitest does not type-check; the migrated W1 values need this
pnpm --filter @lemnaria/configurator-domain run lint
pnpm --filter @lemnaria/persistence exec vitest run --config vitest.config.ts tests/organization-kind.domain-parity.test.ts
pnpm --filter @lemnaria/persistence run typecheck   # the parity test's mutual-assignability half is compile-time
```

**Reading, QA:** §2 *Must not happen*; §6.2–§6.5 with their 2026-12-25 corrections; §8 W2 (the corrected set); §12;
`best-practices/engineering-conventions.md`, *Coverage an adversarial pass owes* and *Three guards that look thorough
and cannot fail* (both sides fed by one source; a floor per arm); the slices' paired tests. **Reading, logic
reviewer:** §6.2–§6.5, §12.2; ADR 0022; ADR 0110 (the corner is structural data); ADR 0197 d3, d9; backlog 382;
`catalog.ts:1029-1053`; `commands/resolve-column-members.ts:170-190`; `commands/rebuild-resized-bodies.ts`; the wave's
diff. **Reading, clean-code reviewer:** `best-practices/engineering-conventions.md`; §12.3's exported names; the
wave's diff.
