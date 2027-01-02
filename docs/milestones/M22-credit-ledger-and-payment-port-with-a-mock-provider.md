# M22 — Credit ledger and payment port, with a mock provider (roadmap §0, L5)

> **Update 2027-01-01 (W3b): W3b is planned in §13**, at HEAD `4ffe7166`: read it before §5.3's mock text, §5.4, §6's W3b
> row, §7 W3b, §11.6, §11.7 and §12.6 *Prices*, which it supersedes where they disagree. W3b is five dispatches, needs no
> migration, and merges only after W2's four tables and grants are on preview and production (§13.6).
>
> **Update 2026-12-31 (W2): W2 was re-planned against HEAD `ade13b37`** (branch `claude/m22-w2-plan`, which holds
> W3a): read §12 before §3's executor bullet, §4's W2 row, §5.1's precheck ruling, §5.2, §6's W2 row, §7 W2, §9 and
> §10, which it supersedes where they disagree. W2 is five dispatches; the first needs no database and no migration
> number, the other four wait for M20 W4's migration to be on `main` (§12.2 D17).
>
> **Update 2026-12-31: W1 is on `main`** (`b5f2d9fc` is an ancestor of `origin/main` [git, run 2026-12-31]); the
> "unmerged" below is history. **W3a was re-planned against HEAD `d009b81f`** (branch
> `claude/m22-w3a-payment-routing`): read §11 before §2's bullet on the mock in production, §3's bullet on the
> `price-stores.ts` precedent, §5.3, §6's W3a row or §7 W3a, which it supersedes where they disagree.
>
> **W1 update (2026-12-12): implemented, unmerged** on branch `claude/payments-premium-l4-l5-775efe`, commit
> `b5f2d9fc` (this plan and ADR 0200 are `7964ca7f`) [git, coordinator]. Evidence: `docs/STATUS.md` §2, M22 row. The
> sentence below about an untracked draft describes the moment of writing.
>
> **STATUS: PLANNED — 2026-12-12.** Roadmap row L5 ([`../PLATFORM_ROADMAP.md`](../PLATFORM_ROADMAP.md) §0). **W1 is
> domain-only and was dispatched from the coordinator's design concurrently with this plan's writing (2026-12-12)**,
> on branch `claude/payments-premium-l4-l5-775efe`; at the time of writing its files were an untracked draft, so
> nothing below claims it is built, tested or merged. Governing record:
> [ADR 0200](../decisions/0200-payments-go-through-one-provider-neutral-payment-gateway-port-and-a-mock-adapter-stands-in-until-the-real-provider.md)
> (Proposed). Sister plan: [`M21-consumer-organization-free-limits-and-premium-cabinet-types.md`](done/M21-consumer-organization-free-limits-and-premium-cabinet-types.md)
> (L4), whose gated actions this milestone's W5 makes purchasable. Every wave follows [`../WORKFLOW.md`](../WORKFLOW.md);
> QA gates review.

**Evidence tiers.** **[owner]** the owner, 2026-12-11 (launch first, payments mocked; *"replacing a payment provider
should be easy"*) or 2026-12-12 (*"keep working, don't stop on decisions — record recommendations and proceed"*),
relayed. **[src]** read at `35c64aa5`. **[draft]** the concurrent W1 draft, untracked at the time of writing: names
only. **[doc]** a repository document or research report, by section. **[inf]** the architect's reasoning, with what
would falsify it.

## 1. Goal

Build the whole payment path **with no real provider**: an append-only credit ledger that is the only balance, the
provider-neutral `PaymentGateway` port and `ProviderEventVerifier`, and a mock adapter that goes through the same
intent row, event dedupe and ledger entry a real adapter will (roadmap §0, §3 *P3's payment port*; backlog 351, 355,
383). At the close, on staging and in tests, a consumer in organization 1 can buy a configured credit pack through the
mock, receive credits exactly once however often the callback arrives, and spend them on M21's gated actions — a new
kitchen beyond the free allowance, a premium pass. Wiring maib or Polar later replaces one adapter and one routing row.

## 2. Scope

**In.** Credit rules, the ledger's arithmetic and `judgeCreditEntry` (W1); the port, its outcome types and the mock
adapter (W1); four tenant tables and the guarded one-statement writes (W2); the routing table, packs as configuration,
and the production refusal of the mock (W3a); the checkout and provider-callback routes (W3b); the reconciliation job
(W4); the spends wired to M21's checks and the balance shown to the consumer (W5).

**Wave names follow the coordinator's five-wave design** (W1 domain, W2 persistence, W3 apps/web checkout and
callback, W4 reconciliation, W5 spends). Its W3 held more than five must-fix items, so it is split as **W3a** (routing,
packs, refusal) and **W3b** (checkout and callback), M18's convention of keeping wave names stable (M18 §6); W4 and W5
keep their numbers.

**Out.** Any real provider (maib v1, Polar, Dodo, Paddle, manual invoice: backlog 352, 353), prices and plans (OD-7,
OD-8), B2B subscriptions and dunning (P3), credit lots and expiry, unused-pack refunds, the withdrawal flow and
regional tiers (backlog 357), renders' hold-and-capture (P6), the platform super-admin's cross-organization
reconciliation (P2, backlog 342), the legal pages and gate G4 (backlog 369).

**Must not happen, anywhere in M22.**

- **A second balance.** Nothing reads or mirrors a provider's credits, meters or plan state; the cached balance row is
  derived from the ledger and reconcilable to it.
- **Credits granted on checkout start, or twice.** A grant follows a verified *succeeded* event or a reconciliation
  reading only, keyed `grant:<provider>:<providerPaymentId>`; a replayed callback grants nothing.
- **A charge retried automatically after `unknown`.** The intent row exists before any provider call; `unknown` is
  recorded and resolved by reconciliation through `fetchPayment`.
- **A spend that takes the balance below zero, or a spend while in debt.** Only a reversal of a grant may make a
  balance negative.
- **The mock selectable in production.** A startup check refuses it; no environment variable is removed or
  overwritten to arrange that (`best-practices/environments-and-resources.md`). *Corrected 2026-12-31 (§11.2 D1 to
  D3): payments are off unless `PAYMENT_PROVIDER` selects the mock; a selected mock is refused, on the payment path,
  wherever the environment is not positively non-production; the rest of the application starts and serves as
  before. No environment variable is set or changed by M22's agents.*
- **A refusal reported as success.** A write that inserted no row answers which case it is; zero rows is never "ok".
- **Any change for a manufacturer organization.** No table, route or screen of M22 is reachable under organization 2.
- **I/O in the domain package.** The port and the mock live there because they are pure; signing, clocks and HTTP are
  injected.

## 3. What exists today [src, `35c64aa5`]

- **No payment, credit or ledger code** exists outside the W1 draft: a sweep of `docs/decisions/` for *payment*,
  *credit*, *entitlement* and *quota* finds no record about either (M21 §4 carries the table).
- **The executor has no interactive transaction.** `ScopedDriver.transaction(statements)` sends one batch
  (`persistence/src/scoped-executor.ts:16-18`), `set_config` first, one transaction per call (`:79-82`, `:128-137`);
  ADR 0197's note of 2026-12-11 records the decision to keep the Neon HTTP driver (S0.2–S0.4). So `select … for
  update` followed by a decision in JavaScript and a second write is **not available**; backlog 355's *"spending
  needs `FOR UPDATE` … depends on the executor's interactive form"* rests on a form M18 did not build.
  *Corrected 2026-12-31 (§12.1 T1): still true, but the cited lines moved, and each call now names its isolation and
  repeat policy.*
- **W0's measured constraints** [doc: ADR 0197 note of 2026-12-11]: an upsert whose conflict target lists
  `organization_id` needs a column grant (S0.4); a **targeted** `on conflict … do nothing` was **not measured**; a
  retried committed scoped write left one row under a per-organization key with `do nothing` (S0.7). *Corrected
  2026-12-31 (§12.1 T2): a targeted `do nothing` was measured in M18 W8b, and W2-5 is retired.*
- **Precedent for refusing a fake in production.** `apps/web/src/lib/server/price-stores.ts:55-64`: the fake price
  stores are vetoed by the deployment environment variable, *"production is the choice that refuses to price"*. The
  mock's startup refusal follows that shape (W3a). *Corrected 2026-12-31 (§11.1 S3): that veto treats any
  `VERCEL_ENV`, Preview's included, as production, so the mock does **not** follow its shape (§11.2 D2).*
- **W1 draft [draft].** `src/billing/`: `credit-rules.ts` (`MAX_CREDITS_PER_ENTRY`, `isValidCreditAmount`,
  `isValidIdempotencyKey`), `credit-ledger.ts` (`CreditEntry`, `balanceOf`, `isInDebt`), `judge-credit-entry.ts`
  (`judgeCreditEntry`, `CreditEntryJudgement`, `CreditEntryRefusalCode`), `payment-gateway.ts` (`Money`,
  `ProviderCapabilities`, `PaymentGateway`, `ChargeOutcome`, `RefundOutcome`, `PaymentReading`,
  `ProviderEventVerifier`, `ProviderEventRejectedError`), `mock-payment-gateway.ts` (`createMockPaymentProvider`,
  `MOCK_PROVIDER`, `MOCK_SIGNATURE_HEADER`, `UnknownPaymentError`, `InvalidMoneyError`). *Corrected 2026-12-12 after
  W1's QA and reviews (coordinator rulings): `isSameCreditEntry` is exported for W2's `existing` outcome; the rulings
  that shape the W1 criteria are in §5.1 and §7 W1.*

## 4. What each piece waits on

| Piece | Waits on | Why |
| --- | --- | --- |
| W1 (domain) | Nothing | Pure |
| W2 (tables) | M18 W3 (executor, done on its branch); M18's migrations through its last (`0055`) in the tree, so W2's are numbered and applied after the policies and the default drop; M18 W4b (accounts per organization). *Superseded 2026-12-31 by §12.2 D17: all of M18 is met; W2-A waits on nothing; W2-B to W2-E wait for M20 W4's migration on `main`* | Ledger rows belong to an account inside one organization and are born in M18's end state (M21 §6.7). The dependency is migration order and the executor, not W9's test code |
| W3a (routing, packs, refusal) | W1 | Configuration and a startup check; no table |
| W3b (routes) | W2, W3a; M18 W3 (resolver), W4b (sessions) | The callback resolves its organization by host and writes under it |
| W4 (reconciliation) | W3b; M18's job iteration pattern (ADR 0197 d11) | Iterates consumer organizations under their own context |
| W5 (spends) | W4; M21 W4 (the checks it unlocks) and M21 W3 (the pass table) | Spends what M21 gates |

## 5. Design

### 5.1 The ledger (domain, W1) [draft; spec]

Entries are `grant`, `spend`, or `reversal` (undoes a grant: refund or dispute), each with a positive integer credit
amount (≤ `MAX_CREDITS_PER_ENTRY` = 1,000,000) and an idempotency key of 1–200 characters of `[A-Za-z0-9:_-]`.
`balanceOf` = grants − spends − reversals; it may be negative only through a reversal (debt). `judgeCreditEntry(ledger,
candidate)` is the precheck: `append` with the balance after; `replay` when the same key already holds an identical
entry; or a refusal coded `INVALID_CREDITS`, `INVALID_IDEMPOTENCY_KEY`, `IDEMPOTENCY_CONFLICT` (same key, different
entry — never success), `INSUFFICIENT_CREDIT` (spend > balance; exactly the balance succeeds; any spend in debt is
refused), `UNKNOWN_GRANT`, `ALREADY_REVERSED`, `REVERSAL_EXCEEDS_GRANT`, `INVALID_KIND` (an entry kind outside the
three). A grant always appends and pays debt first by arithmetic.

**Rulings after W1's QA and reviews (coordinator, 2026-12-12).**

- **`judgeCreditEntry` needs the account's full ledger.** Replay, conflict, the named grant of a reversal and the
  balance are all judged from it; a partial ledger (say, the last N entries) can answer `append` where the full one
  answers `IDEMPOTENCY_CONFLICT` or `UNKNOWN_GRANT`. W2 therefore uses it as a precheck over a full read, and the
  statement re-asserts (§5.2). *Narrowed 2026-12-31 (§12.2 D9): the Neon store sends no precheck; the statement
  judges the balance and the grant, `isSameCreditEntry` judges a key already held, and `judgeCreditEntry` is the
  fake's judge, held equal to the statement by one contract suite.* *Corrected 2026-12-31 (coordinator, W2-A, §12.8):
  `judgeCreditEntry` is the fake's judge of new reversals only; the fake judges a held key with `isSameCreditEntry` and
  a spend on the balance row.*
- **Malformed input is refused, not thrown.** A key or credit amount that is not a string or a number (input from an
  untyped boundary) answers `INVALID_IDEMPOTENCY_KEY` or `INVALID_CREDITS`; an unknown kind answers `INVALID_KIND`.
- **`isSameCreditEntry(a, b)` is exported**: the one definition of "identical" (kind, credits, `reversesKey`) that
  `judgeCreditEntry` uses for `replay`, so W2's `existing` outcome is judged by the same rule.
- **Balance overflow is W2's.** The domain sums JavaScript numbers; each entry is bounded by
  `MAX_CREDITS_PER_ENTRY`, but an unbounded count of entries is not. The stored balance and amounts are `bigint`
  (int8), and W2 states how an overflow is refused.

### 5.2 Persistence (W2)

*Superseded 2026-12-31 where it disagrees with §12.2 (D9 to D16): the outcome set, the re-read rule, the
reversal's targetless conflict, the grant read from the intent, the intent's transitions (D12 adds `pending →
refunded`), the column shapes and the grants. The text below is kept as written.*

Four tenant tables, born in M18's end state (M21 §6.7's rule: `organization_id` not null with no default, a foreign
key, forced RLS with ADR 0197 d2's policy, keys led by `organization_id`, stores under the scoped executor):

- `credit_ledger_entries (organization_id, account_id, idempotency_key, kind, credits, reverses_key, effect_ref,
  created_at)` (`effect_ref`: what a spend bought, e.g. the minted design's id, §5.6),
  unique `(organization_id, account_id, idempotency_key)`; a partial unique index on `(organization_id, reverses_key)`
  where `kind = 'reversal'` (one reversal per grant). Insert and select only for `app_designs`: no `UPDATE`, no
  `DELETE` grant (append-only by privilege, asserted by the privilege test).
- `credit_balances (organization_id, account_id, balance, updated_at)`, one row per account; a missing row reads as 0
  and a grant upserts it.
- `payment_intents (organization_id, account_id, order_ref, provider, pack_id, credits, amount_minor, currency,
  status, provider_payment_id, created_at, updated_at)`, unique `(organization_id, order_ref)` and
  `(provider, provider_payment_id)` once known; written **before** the provider call; `status` moves only forward
  (`pending → succeeded | declined | unknown`, `succeeded → refunded`; `unknown → succeeded | declined` only by a
  person's manual reconciliation, since an `unknown` charge has no provider id to fetch, §5.5).
- `provider_events (organization_id, provider, dedupe_key, received_at, outcome)`, unique `(provider, dedupe_key)`,
  inserted `on conflict do nothing`.

**Two keys are global per provider, extending ADR 0197 d10** (whose rule keeps server-generated random ids global)
[inf]. `provider_events (provider, dedupe_key)` and `payment_intents (provider, provider_payment_id)` are not led by
`organization_id`: the ids are generated by the provider, not by a client, and an event or payment belongs to exactly
one organization. Any `do update` over them
carries `where <table>.organization_id = excluded.organization_id` (ADR 0197 d2); the rows are still policed.

**No foreign key to `accounts`** (ADR 0197 d10 leaves account foreign keys undecided because they block deletes).
Ledger, balance and intent rows refer to an account by its opaque id and survive the account's deletion; what an
erasure does to them is Q7.

**Keys are composed by the server, by kind.** Every idempotency key is built server-side with a prefix naming its
source — `grant:<provider>:<providerPaymentId>`, `reversal:<provider>:<providerPaymentId>`,
`spend:mint:<attemptKey>`, `spend:pass:<purchaseKey>` — and a client-sent attempt or purchase key is only ever the
suffix after a spend prefix, validated by `isValidIdempotencyKey`. So a client cannot occupy a grant's key and turn the
real grant into `IDEMPOTENCY_CONFLICT`.

**The spend is one statement** [inf]. Because the executor cannot hold a lock across round trips, each ledger write is
a single SQL statement whose CTEs (1) lock the account's balance row (`select … for update` inside the statement),
(2) read any entry already under the key, (3) insert the entry `on conflict (organization_id, account_id,
idempotency_key) do nothing` only when the locked balance covers it (spends) or the named grant is unreversed and
large enough (reversals), (4) update the balance from the inserted row, and (5) **return one row that names the
outcome**: `appended` with the balance after; `existing` with the stored entry, which the caller hands to
`judgeCreditEntry` to tell `replay` from `IDEMPOTENCY_CONFLICT`; `insufficient` with the balance read; or
`raced`, when the insert conflicted on a key the statement's snapshot did not see, after which the caller re-reads the
key once and judges it. The domain's `judgeCreditEntry` is the precheck over a read ledger; **the statement re-asserts
it**, so a stale precheck can only lose a race, never overspend. Falsified (and the design returns to planning) if
W2's live cases (§7 W2-3, W2-4) observe an overspend, two entries under one key, or a balance row that disagrees with
the ledger's sum. The reversal statement has the spend's shape. **A grant cannot lock a row that does not exist yet**,
so its balance write is the atomic upsert `insert into credit_balances … on conflict (organization_id, account_id) do
update set balance = credit_balances.balance + excluded.balance`, fed from the inserted entry; two first grants for one
account then serialize on the conflict rather than both reading "no row" [inf; falsified by W2-8].

**The callback batch.** One `sql.transaction` per verified event: the dedupe insert, the monotonic intent transition
(`update … where status = 'pending'` or the reconciliation's allowed source states), and the grant statement — which
selects its credits **from the intent row**, never from the event, and only when the event's money equals the intent's.
A duplicate event conflicts at the dedupe row and, independently, at the grant's key, so neither ordering grants twice
[inf; falsified by W3b-2].

### 5.3 The port, the routing table and the mock (W1, W3a)

The port is ADR 0200 d1–d3: `startCheckout`, `registerCardForRecurring`, `chargeSavedCard`, `refund`, `fetchPayment`;
`ChargeOutcome` = `succeeded | declined | unknown`; a verifier that throws `ProviderEventRejectedError` or returns a
whole event with a per-provider `dedupeKey`. Money is integer minor units with an ISO 4217 code; credits are integers
(d8). **The routing table is configuration**: (revenue line, customer country) → provider, each adapter declaring its
capabilities (W1's port has `recurring` and `merchantOfRecord`; W3a adds the allowed revenue lines, ADR 0200 d5); a domain function picks the adapter and **refuses a lead fee or featured placement routed to a merchant
of record** (roadmap §3, OD-2 (c)); during L5 every row routes to `mock`. **Packs are configuration**: id, credits,
amount and currency, validated at startup; their figures are placeholders until OD-7 (Q2).

The mock is a full adapter [draft; ADR 0200 d6]: injected `sign` and `nextPaymentId`; `completeCheckout` simulates the
hosted page and returns the signed callback; `scriptNextCharge` scripts `succeeded`, `declined` or `unknown` (an
`unknown` charge is recorded as made at the mock "provider" — the timed-out-but-charged case — while the caller holds
no id for it, which is why reconciliation flags rather than fetches it); one refund per payment. A saved card is
chargeable only if it was created by `registerCardForRecurring` and that registration succeeded: a pending or
declined registration, or a plain checkout, answers `declined` to `chargeSavedCard`. An empty `orderRef` is refused
with a named error, and a payment id the injected source repeats throws rather than overwriting a payment. ~~On staging the signer is an HMAC over a staging-only secret, injected from `apps/web`.
**Refused in production** by a startup check (W3a) in the shape of `price-stores.ts:55-64`; host-neutral wording is owed
when hosting moves (roadmap OD-6) and is recorded in ADR 0200 d6.~~ *Corrected 2026-12-31 (§11): payments are off
unless explicitly selected; the staging signing secret stays a variable, read only when the mock is selected and
permitted, and set in no environment by this wave (D4); the mock is permitted only on
positive evidence of a non-production environment, because `price-stores.ts`'s veto would refuse it on Preview too; the
refusal is on the payment path, not the process. "During L5 every row routes to `mock`" above holds only while the mock
is selected (§11.2 D1).*

### 5.4 Organization context of a callback [inf]

The provider calls a URL built from organization 1's canonical host or configured base URL (M18 §7 W3 amendment S6:
never the request's host), so the callback resolves its organization like any request and every write runs under that
context. An `order_ref` not found under the resolved organization grants nothing and is logged; the response is still
`200` once the signature is valid, so a provider does not retry for days (roadmap §3: maib retries for about 37 hours).

### 5.5 Reconciliation (W4)

A job iterating consumer organizations (ADR 0197 d11): **`pending` intents** older than 15 minutes that carry a
provider payment id are read through `fetchPayment` and moved by the **same** transition and grant code the callback
uses. **An `unknown` charge carries no provider payment id** (the outcome has none, and maib has no lookup by
`orderId` [doc: 06 §2]), so `fetchPayment` cannot read it: the job flags it for manual reconciliation (a person checks
the provider's portal) and **never re-charges it**. A run whose organization list is empty, or whose context check
fails, answers failure. *Corrected 2026-12-12 (W1 review R1.6): the first text said every `unknown` was read through
`fetchPayment`.* It also compares each account's cached balance with its ledger sum and reports
any difference without correcting it.

### 5.6 Spends that buy something (W5) [inf]

A batch has no variables, so a later statement cannot see an earlier statement's outcome, and "the key exists" is
also true on a replay. Two rules follow.

- **One spend key authorises at most one design row.** A mint past the free allowance generates its design id on the
  server first, then sends one batch whose spend statement records that id on the entry (an `effect_ref` column)
  and whose design insert runs only `where exists` an entry under this key **with this request's id**. A replay of
  the key (after success, or concurrently) finds the entry holding an earlier id: no row is inserted, and the route
  answers the existing design's id. The exact fit to the mint's own statements (visitor rotation, ADR 0114 H1) is W5's
  dispatch to settle; the invariant is the criterion (W5-1, W5-2).
- **The premium pass is extended in the same statement as its spend**, reading the spend CTE's `returning`, so a
  refused or replayed spend extends nothing and a retried purchase extends once.

### 5.7 Handed over from M21 (copied 2026-12-28, when its plans were archived)

M21 is merged and live (`b5eaa554`). Its plans left these to W5, which writes the first premium pass (*four more,
found at HEAD on 2026-12-31, are in §12.6*):

- **Bound `expires_at` when writing it.** The database check allows `'2000-01-01'` up to before `'10000-01-01'` only.
- **Passes need a backup.** No nightly export covers `account_premium_passes` or `daily_allowance_usage`.
- **Passes must go with the account.** There is no prune and no `DELETE` grant on the pass table (backlog 335).
- **Re-evaluate the locks** when a pass is bought or expires in an open editor, and on sign-in and sign-out. The editor
  derives the list once, when the page renders.
- **Let a 422 recover without a reload.** The `premium-locked` latch already clears when a load shows the stored copy again
  (`releasePremiumLock`); a refusal of another kind stays.
- **A refused preset blocks only itself;** any other preset is still copied.
- **Tell customers two things:** a premium cabinet removed after the pass ends cannot be put back, and one inserted during
  the pass but saved after it ends is refused.

## 6. Waves

| Wave | Items | Production files | Reading | Tier | Depends |
| --- | --- | --- | --- | --- | --- |
| **W1 Ledger rules, port, mock** (dispatched 2026-12-12 from the coordinator's design, concurrently with this plan) | (1) credit amount and key rules; (2) `CreditEntry`, `balanceOf`, `isInDebt`; (3) `judgeCreditEntry` and its codes; (4) the port types and `ProviderEventVerifier`; (5) `createMockPaymentProvider` with its verifier | `src/billing/credit-rules.ts`, `credit-ledger.ts`, `judge-credit-entry.ts`, `payment-gateway.ts`, `mock-payment-gateway.ts` (+ the folder index) | This plan §2, §5.1, §5.3; the coordinator's design spec (M22 W1 section); ADR 0200; roadmap §3 *P3's payment port*; backlog 351, 355, 383 | Full | Nothing |
| **W2 Ledger and payment tables** — *superseded 2026-12-31 by §12.3 (five dispatches, W2-A to W2-E, with corrected files and reading; M18's archived plans are not read)* | (1) the four tables' migrations with their catalogue and privilege tests; (2) the spend, grant and reversal statements (§5.2) and the ledger store; (3) the intent and event stores; (4) fakes and contracts, two-organization case included; (5) the live falsifiers of §7 W2 on M18's test database | 4 migrations (excess, declared), `credit-ledger-statements.ts`, `neon-credit-ledger-store.ts`, `payment-intent-statements.ts`, `neon-payment-intent-store.ts`, the fake | §5.2; M18 §5.2 (statement rule), W8b, W9; ADR 0197 d2, d9–d12 and its W0 note (S0.4, S0.7); ADR 0006, 0145, 0146, 0151; `scoped-executor.ts`; `application-role-privileges.test.ts`; the grants runbook | Full (security reviewer added) | W1; M18 W3, W4b; M18's migrations through `0055` in the tree |
| **W3a Routing, packs, refusal** — *superseded 2026-12-31 by §11.3 (two dispatches, corrected files and reading)* | (1) the domain routing function and the merchant-of-record refusal; (2) the routing table and packs as validated configuration; (3) the startup refusal of `mock` in production; (4) the staging HMAC signer for the mock; (5) the gateway instance module that builds adapters from the table | `src/billing/route-payment.ts` (domain), `apps/web/src/lib/server/payments/payment-configuration.ts`, `payment-gateway-instance.ts`, `mock-signer.ts`, `refuse-mock-in-production.ts` | §5.3; ADR 0200 d5–d7; roadmap §3, OD-2 (c); `price-stores.ts:40-90`; `best-practices/environments-and-resources.md` | Full (security reviewer added) | W1 |
| **W3b Checkout and callback** — *superseded 2027-01-01 by §13.3 (five dispatches, corrected files and reading)* | (1) `POST` checkout: signed-in organization-1 account, pack id, intent row first, then `startCheckout`; (2) the provider callback: raw body, verify, then one batch (dedupe, transition, grant); (3) the mock's hosted page, staging only; (4) the return page reads the intent, never grants; (5) responses and failure logs (ADR 0146) | 2 route handlers, the mock page, `lib/server/payments/handle-provider-event.ts`, `start-checkout.ts` | §5.2 *The callback batch*, §5.4; ADR 0200 d2–d4; ADR 0146, 0155, 0197 d6; M18 §7 W3 amendment (S6) and rulings; research 06 §7.4 | Full (security reviewer added) | W2, W3a, M18 W3, W4b |
| **W4 Reconciliation** | (1) the job over pending and unknown intents through `fetchPayment`; (2) the shared transition and grant path; (3) the balance-versus-ledger report; (4) the cron route and its auth (`cron-auth.ts`); (5) failure on empty organization lists and context mismatch | `lib/server/payments/reconcile-payments.ts`, the cron route, the persistence read for stale intents | §5.5; ADR 0197 d11; M18 §7 W1b T-4 (job shape); roadmap §3 *Reconciliation job*; backlog 306 (crons on a new host) | Full | W3b |
| **W5 Spends wired to M21** | (1) a mint past the free allowance spends one credit under `spend:mint:<attemptKey>`, one key authorising at most one design row (§5.6); (2) the premium pass bought with credits, its extension in the spend's own statement (§5.6); (3) the balance shown to the consumer in organization 1; (4) the refusal when credits are short or in debt; (5) the costs as configuration | `app/api/designs/route.ts`, `lib/server/account/kitchen-mutations.ts`, a pass-purchase route, the balance read, the editor's credit badge | M21 §6.2, §6.5, §8 W4; §5.2, §5.6; ADR 0114 (H1, rotate on mint); ADR 0147 (as amended at M21 W4); ADR 0200 d4 | Full (security reviewer added) | W4, M21 W3, W4 |

**QA reading, every wave:** this plan §2 *Must not happen* and §7 for the wave; ADR 0200;
`best-practices/engineering-conventions.md`, *Coverage an adversarial pass owes*; for W2, W3b–W5 also ADR 0006 and 0151
and M18 §5.2. **Logic reviewer:** §5; ADR 0200; ADR 0197 d2 and its W0 note; roadmap §3 *P3's payment port*.
**Clean-code reviewer:** `best-practices/engineering-conventions.md`; the wave's diff. **Security reviewer (W2,
W3a, W3b, W5):** ADR 0200 d2–d6; ADR 0197 d2, d6–d8; M18 §2 (the host gate) and §7 W3; research 06 §7.3–§7.4; research 03
§6.2; `best-practices/environments-and-resources.md`.

## 7. Acceptance criteria

### W1 Ledger rules, port, mock

- **W1-1 (amounts and keys).** `isValidCreditAmount` is true exactly for integers 1 to 1,000,000 (property; named
  cases 0, −1, 1.5, `NaN`, `Infinity`, 1,000,001, `Number.MAX_SAFE_INTEGER + 1`); `isValidIdempotencyKey` is true
  exactly for 1–200 characters of `[A-Za-z0-9:_-]` (empty, 201 characters, a space, a non-ASCII letter refused).
  Non-string keys and non-number credits (`null`, `undefined`, an object, `"5"`) answer `false`; neither function
  throws for any input (property over `fc.anything()`).
- **W1-1b (refused, never thrown).** `judgeCreditEntry` answers `INVALID_IDEMPOTENCY_KEY`, `INVALID_CREDITS` or
  `INVALID_KIND` for a candidate with a non-string key, non-number credits, or a kind outside `grant`, `spend`,
  `reversal`; it never throws on such a candidate.
- **W1-2 (balance).** For any ledger of judged entries (fast-check, built by appending only what `judgeCreditEntry`
  answers `append` for), `balanceOf` equals grants − spends − reversals, and is negative only if some reversal
  appended while the balance was below its credits.
- **W1-3 (spend boundary).** Spending exactly the balance appends with `balanceAfter` 0; one more credit is
  `INSUFFICIENT_CREDIT`; any spend at a negative balance is `INSUFFICIENT_CREDIT`; a grant at a negative balance
  appends and the balance rises by its credits.
- **W1-4 (idempotency).** The same key with an identical entry is `replay` and the balance is unchanged; the same key
  with a different kind, amount or `reversesKey` is `IDEMPOTENCY_CONFLICT`, for every pair of differing fields.
  `isSameCreditEntry(a, b)` is true exactly when kind, credits and `reversesKey` agree, and `replay` is answered
  exactly when it is true for the stored entry (one rule, used by both). A replay or conflict is detected only over
  the account's full ledger: a test shows that judging over a ledger with the earlier entry removed answers `append`,
  which is why W2 reads the whole ledger.
- **W1-5 (reversals).** `UNKNOWN_GRANT` for a key that names no grant (or names a spend); `ALREADY_REVERSED` for a
  second reversal of one grant under a new key; `REVERSAL_EXCEEDS_GRANT` above the grant's credits; a reversal of
  exactly the grant appends.
- **W1-6 (mock).** `completeCheckout` twice for one payment yields the same `dedupeKey`; the verifier accepts the
  returned event and throws `ProviderEventRejectedError` for a tampered body, a missing header and a wrong signature;
  a scripted `unknown` charge returns `{ kind: "unknown" }` with no id while the mock records the charge as made; a
  second refund is `ALREADY_REFUNDED`; refunding a declined payment is `NOT_REFUNDABLE`; `fetchPayment` of an unknown
  id throws `UnknownPaymentError`.
- **W1-6b (chargeable cards).** `chargeSavedCard` succeeds (as scripted) only for a card from
  `registerCardForRecurring` whose registration was completed `succeeded`; a pending or declined registration, and a
  payment from plain `startCheckout`, answer `declined`.
- **W1-6c (mock inputs).** An empty `orderRef` is refused with a named error and records nothing; a payment id the
  injected source repeats throws and leaves the first payment unchanged.
- **W1-7 (I/O-free).** No file under `src/billing/` imports a `node:` module or reads `Date`, `Math.random`,
  `crypto` or `process`.
- **W1-8 (debt).** `isInDebt` is true exactly when `balanceOf` is negative (property over judged ledgers); a ledger
  of one grant fully reversed is not in debt; one where a reversal appended after a spend is.
- **W1-9 (money).** The draft's money check (`isValidMoney` [draft]) accepts exactly a positive safe integer
  `amountMinor` and a currency matching `/^[A-Z]{3}$/` (refused: 0, −1, 1.5, `MAX_SAFE_INTEGER + 1`, `"usd"`, `"EU"`,
  `"EURO"`); the mock refuses invalid money on checkout with its named error (`InvalidMoneyError` [draft]).
- **Deferred to W2 (ruling):** balance overflow. W1 bounds each entry; the sum over many entries is bounded by W2's
  `bigint` columns and its refusal (§5.1).

### W2 Ledger and payment tables

*Superseded 2026-12-31 by §12.4.* QA and review test §12.4, not the nine criteria below: as written, W2-4 used a
balance that hides the same-key race (§12.1 T11 a), W2-2's four outcomes cannot express a reversal's refusals, and
W2-5 measures what M18 W8b already measured.

- **W2-1 (born scoped, append-only).** Catalogue query: the four tables have `organization_id` not null with no
  default, a foreign key to `organizations` and none to `accounts`, forced RLS with ADR 0197 d2's policy;
  `app_designs` has no `UPDATE` or `DELETE` on `credit_ledger_entries`.
- **W2-2 (outcome row).** Each ledger statement returns exactly one row naming `appended`, `existing`,
  `insufficient` or `raced`, against fake and Neon; a test asserts that no store method returns success when the
  insert affected zero rows.
- **W2-3 (the last credit, live).** With a balance of 1, two concurrent spends of 1 under different keys on M18's test
  database: exactly one `appended`, one `insufficient`; balance 0; one spend row. Repeated 50 times with no failure.
- **W2-4 (same key, live).** Two concurrent spends under one key: one `appended`, the other `existing` or `raced` and
  then judged `replay`; one row; the balance moved once. Same key with a different amount: `IDEMPOTENCY_CONFLICT`.
- **W2-5 (W0's gap, live).** A targeted `on conflict (organization_id, account_id, idempotency_key) do nothing` runs
  as `app_designs` on M18's test database (the case W0 did not measure), and the privilege test asserts the column
  grant it needs. No role is created to withhold the grant; if one were, it stays for the owner (AGENTS.md rule 1).
- **W2-6 (consistency).** After any seeded sequence of grants, spends and reversals (property on the fake; 200
  operations live), every account's `credit_balances.balance` equals its ledger sum.
- **W2-7 (two organizations).** A's entries, intents and events are invisible to B's store; an event's dedupe key
  inserted under A conflicts globally per provider.
- **W2-8 (first grants, live).** For an account with no balance row, ten concurrent grants under distinct keys leave
  one balance row equal to their sum and ten entries.
- **W2-9 (key namespaces).** A spend whose client-sent suffix is `grant:mock:<id>` is stored under
  `spend:…:grant:mock:<id>` and a later grant `grant:mock:<id>` appends; no client input yields a key starting with
  `grant:` or `reversal:` (property over suffixes).

### W3a Routing, packs, refusal

*Superseded 2026-12-31 by §11.4.* As written, W3a-3 together with §5.3's all-`mock` table would have refused
production on the next merge to `main`; QA and review test §11.4, not the three criteria below.

- **W3a-1 (merchant-of-record rule).** Routing a `lead-fee` or `featured-placement` line to an adapter whose
  capabilities say `merchantOfRecord: true` is refused by the domain function, for every country (property).
- **W3a-2 (configuration).** A pack with a non-integer credit count, a non-ISO currency or a non-positive amount fails
  startup with a message naming the pack; a routing row naming an unknown provider fails startup.
- **W3a-3 (production refusal).** With the deployment environment saying production, any routing row naming `mock`
  stops startup with a named error; outside production it starts. No environment variable is written by the check.

### W3b Checkout and callback

*Superseded 2027-01-01 by §13.4;* QA and review test that section, not the five criteria below.

- **W3b-1 (intent first).** A checkout writes the `pending` intent before `startCheckout` is called (a gateway double
  that fails the test if the row is absent); a gateway throw leaves the intent `pending`, never deleted.
- **W3b-2 (exactly once).** The same signed success event delivered 1, 2 and 10 times, sequentially and
  concurrently: one grant, one balance change, the intent `succeeded`; a `declined` event after `succeeded` changes
  nothing.
- **W3b-3 (grants come from the intent).** An event whose money differs from its intent's grants nothing and is
  logged; an event for an `order_ref` absent under the resolved organization grants nothing and answers `200`.
- **W3b-4 (rejection).** A bad signature answers a refusal with no row written in any table.
- **W3b-5 (return page).** Loading the return page any number of times grants nothing.

### W4 Reconciliation

- **W4-1** A `pending` intent older than 15 minutes whose provider reading is `succeeded` is granted once through the
  shared path; one younger than 15 minutes is untouched; an `unknown` charge is flagged for manual reconciliation, and
  neither `chargeSavedCard` nor `fetchPayment` is called for it (gateway double counts calls: zero each).
- **W4-2** A balance row planted out of step with its ledger is reported, not corrected; an empty organization list
  and a context mismatch each answer failure.

### W5 Spends wired to M21

- **W5-1 (one key, one row).** In organization 1, a mint past the free allowance with at least 1 credit spends exactly
  1 and creates one design; the same attempt key sent again **after a successful mint** returns the same design id,
  creates no row and spends nothing; after a failed mint it creates the row without a second spend; with 0 credits or
  in debt it is refused and mints nothing.
- **W5-2 (concurrent replays).** N concurrent mints (N = 10) under one attempt key produce exactly one design row and
  one spend, and every response names that row's id.
- **W5-3 (pass, atomic and once).** Buying a premium pass with enough credits appends one spend and sets or extends
  the expiry once; the same purchase key retried (sequentially and concurrently) extends nothing more; with too few
  credits, no spend and no pass change.
- **W5-4 (organization 2).** Under organization 2 no M22 route, store or badge is reached (fake stores that fail on
  any call).

## 8. Owner questions (each with the recommendation the plan proceeds on)

| # | Question | Recommendation (the plan proceeds on it) |
| --- | --- | --- |
| Q1 | Do credits expire | **No, during the mocked launch**; lots and expiry are backlog 357, decided with prices (OD-7) |
| Q2 | Which packs exist on staging | **Placeholder packs as configuration** (e.g. report 02's 10 / 30 / 75), marked placeholders; no figure is a price decision |
| Q3 | Cost of an extra kitchen and of the premium pass | **1 credit per kitchen beyond the free allowance; a 30-day pass for a configured figure**; both configuration, revisited with OD-7 |
| Q4 | Where real adapters live | **`apps/web/src/lib/server/payments/<provider>/`** until a second consumer needs them; then a `packages/payments-*` (ADR 0200 d7) |
| Q5 | How testers at L6 get credits, given production refuses the mock | **Paid features are tried on staging, where the mock runs; production testers live with the free allowance** until a real provider; an audited staff grant is the alternative, not built in L5 |
| Q6 | Does a refund or dispute that creates debt block anything besides spending | **No**: the account keeps opening and editing its designs; only spends are refused until a grant pays the debt |
| Q7 | What an account's deletion (G4's self-serve delete) does to its ledger | **Ledger, balance and intent rows are kept under the opaque account id, with no cascade and no foreign key to `accounts`**; they hold no personal data beyond that id; retention of payment records is for the accountant (OD-1) |

## 9. Risks

- **The one-statement spend is an inference** about Postgres's locking inside a data-modifying CTE over the HTTP
  driver. W2-3 and W2-4 are its falsifiers, run live in W2; if either fails, W2 stops and the design returns here (the
  alternative is a `pg`-shaped executor, ADR 0197 d7, with W0's reuse rule). *Amended 2026-12-31 (§12.4, §12.5): the
  falsifiers are W2-3, W2-4 (at a balance equal to the amount), W2-8 and W2-13, run as `app_m18` on the database of
  D17; they run in W2-C and W2-E, before anything is pushed, and a red one stops W2 there.*
- **Callbacks need a reachable organization-1 host**, which is gated (M18 §2 amendment, backlog 388). W3b is proved
  on fakes and mapped test hosts; staging's live arm waits for that gate and for L2.
- **Append-only meets the right to erasure.** G4 requires self-serve delete (roadmap §3, gate G4) and W2-1 grants no
  `DELETE` on the ledger. Q7's recommendation keeps the rows under an opaque id; if the owner or an accountant rules
  otherwise, erasure needs a platform path outside `app_designs`, not a weaker grant.
- **The one-key-one-row rule depends on fitting the spend into the mint's batch** (§5.6). If the mint's statements
  cannot carry the condition, W5 returns to planning rather than spending in a separate call.
- **The mock can drift from real providers.** It models maib's hardest case (`unknown`, no idempotency) and Standard
  Webhooks' dedupe by id; a real adapter must pass the same contract suite the mock passes, which is the guard.
- **Placeholder packs could be read as prices.** Q2 keeps them labelled; production never shows them while the mock
  is refused.
- **A Vercel-specific environment check** for the refusal (`price-stores.ts` precedent) conflicts with M18's
  host-neutral criterion if copied verbatim; W3a must name a host-neutral form or record the debt. *Answered
  2026-12-31 (§11.2 D2): the check fails closed off Vercel, so the debt is that a new host's staging cannot run the
  mock until it names a non-production marker, never that a new host's production can.*

## 10. Verification

Per wave: paired suites run by QA and re-run by the coordinator with `rtk proxy`; the sabotage pairs (R6) — e.g.
removing the balance predicate from the spend statement must turn W2-3 red, removing the dedupe insert must leave
W3b-2 green only because the grant key holds (and removing both must turn it red). Live cases on M18's test database
only (ADR 0006). *Corrected 2026-12-31: M18's test databases were dropped on 2026-12-25; W2's live cases run on the
database of §12.2 D17, and W2's sabotage pairs are §12.5.* At the close: `pnpm ci:local`, the test audit, and the scribe's updates to STATUS, ADR 0200's status
and backlog 351, 355 and 383. Each of the three already carries a dated note of 2026-12-12 pointing here, 355's saying
that its `FOR UPDATE` premise is overtaken by ADR 0200 d4. At the close each is resolved or narrowed to what M22 left
open.

## 11. Amendment 2026-12-31 — W3a re-checked at HEAD

Re-read against HEAD `d009b81f` on branch `claude/m22-w3a-payment-routing` (M18, M21 and M23 merged since `35c64aa5`).
Nothing of W3a was built, so every item below is a **plan defect or contract gap**, not an implementation defect. Where
a doubt would have gone to the owner, the architect decided on its recommendation under the owner's delegation of
design doubts (relayed by the coordinator, 2026-12-31); each such ruling is marked **[rec]** and the owner may overturn
it. ADR 0200 carries a dated note of the same day for D1 to D4.

### 11.1 What was stale

- **S1. W1 is merged.** `b5f2d9fc` is an ancestor of `origin/main` and of HEAD [git, run 2026-12-31]. Since then its
  five source files changed by one line each (`git diff --stat b5f2d9fc HEAD`), nothing W3a depends on.
- **S2. §3's W1 file list is incomplete.** `src/billing/` also holds `mock-callback.ts` (`MOCK_PROVIDER`,
  `MOCK_SIGNATURE_HEADER`, `Signer = (body: string) => string`, the mock verifier, whose signature comparison is plain
  `!==` on purpose) and `mock-payment-store.ts` (the mock's in-memory payment records). `payment-gateway.ts` also
  exports `InvalidOrderRefError`, `DuplicatePaymentIdError`, `assertValidMoney`, `assertValidOrderRef` and
  `isPaymentStatus` [src].
- **S3. The `price-stores.ts` precedent refuses Preview.** At HEAD `selectPriceStores` answers `"production"` whenever
  `VERCEL_ENV` is an own member of the environment, **whatever its value** (`price-stores.ts:66`, `isNamed` at
  `:87-93`); it was the same at `35c64aa5`. Copied "in the shape of" it, as §5.3 and ADR 0200 d6 said, the refusal would
  refuse the mock on the Vercel Preview deployment where M22 needs it. The cited lines also moved (the veto's comment is
  `:57-62`, its code `:66`). The only other reader of `VERCEL_ENV` in `apps/web/src`, `translations/files-only-flag.ts:15-31`,
  compares values but treats `preview` and `production` alike. **No module today tells Preview from production**
  [src: `grep VERCEL_ENV` over `apps/web/src` finds those two files only].
- **S4. As written, W3a would refuse production on the next merge.** §5.3 commits a table in which "every row routes to
  `mock`", and W3a-3 stops startup when any row names `mock` in production. Merging to `main` deploys production, so the
  first production deployment after W3a would refuse. Contract gap; fixed by D1.
- **S5. "Startup" has no home.** `apps/web` has no `instrumentation` file [src: `find`, 2026-12-31]. The installed
  Next.js (16.4.6) documents that `register` runs once per new server instance and must complete before it serves; it
  does not say what a throw does, or whether `next build` runs it [doc:
  `apps/web/node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/instrumentation.md`]. Fixed by D3.
- **S6. The staging HMAC secret had no name, no format and no rule for when it is read.** §5.3 and ADR 0200 d7 have
  the mock signed with "a staging-only secret, injected from `apps/web`". Coordinator's brief, 2026-12-31: the secret
  is code and documentation only, and nobody sets or changes any environment variable. Read as: this wave writes the
  code that reads it and the documentation that names it; no agent sets it anywhere. Fixed by D4, which keeps d7's
  secret.
- **S7. The file list was short by two and over the limit.** Adding allowed revenue lines to `ProviderCapabilities`
  edits `payment-gateway.ts` and `mock-payment-gateway.ts` too, and `tests/billing/mock-payment-gateway.test.ts:50-56`
  asserts the capabilities with an exact `toEqual`, so it goes red by design. Seven production files exceed WORKFLOW's
  five: W3a is two dispatches (§11.3).
- **S8. §4's waits.** W3a's only dependency, W1, is met (S1). For later waves: M18 W3 and W4b are live since 2026-12-24
  and M21 is merged (`b5eaa554`) [doc: STATUS §1]. **The migration ledger is at `0062` [doc: STATUS §1; src: the last file in
  `packages/persistence/src/migrations/`] and `0063` belongs to M20** [brief, 2026-12-31; M20's plan itself says only
  "assigned at the branch cut"]; W2's
  four migrations take the next free numbers at W2's branch cut, never a number fixed in this plan. W3a has no table and
  no migration.

### 11.2 Decisions

- **D1. Off unless explicitly selected [rec].** A new variable, `PAYMENT_PROVIDER`, **set in no environment**, selects
  payments. **Unset or empty: off.** Off means nothing is validated, nothing is built, no secret or key is used, nothing
  is logged and nothing throws; production has no payment variable today, so production stays exactly as it is.
  **Exactly `mock`: the mock is selected.** **Any other value** (`MOCK`, ` mock`, `maib`, `true`): off, with one log line
  per process naming the variable and never its value. *Alternatives:* refuse an unrecognised value (rejected: only an
  explicitly selected mock in production may be refused, and a typo would become an error path in production); turn
  payments on wherever the environment is not production (rejected: not an explicit selection, and Preview would take
  play payments the moment W3b merged). **This is not ADR 0200's rejected alternative 3** ("a payments-disabled flag
  instead of a mock"): the mock stays the only payment path; "off" is the absence of configuration beside it.
- **D2. How production is detected: the mock needs positive evidence of a non-production environment [rec].**

  | Environment (own members only) | Mock selected | Nothing selected |
  | --- | --- | --- |
  | `VERCEL_ENV` exactly `production` (any `NODE_ENV`, any other variable) | **refused** | off |
  | `VERCEL_ENV` exactly `preview` (Vercel Preview; `NODE_ENV` is normally `production` there) | on | off |
  | `VERCEL_ENV` exactly `development` | on | off |
  | `VERCEL_ENV` present with any other value (empty, `Production`, `staging`, `preview `) | **refused** | off |
  | `VERCEL_ENV` absent, `NODE_ENV` exactly `development` or `test` | on | off |
  | `VERCEL_ENV` absent, `NODE_ENV` anything else or absent (a local `next start`, the e2e server, any host after a move off Vercel) | **refused** | off |

  **"Staging" in M22 means the Vercel Preview deployment.** The repository has no other staging deployment;
  `lemn-conf-v2-staging` is the test database (`best-practices/environments-and-resources.md`, the `.env.test.local`
  row). *Alternatives:* copy `price-stores.ts` (rejected, S3); refuse on `VERCEL_ENV === "production"` alone (rejected:
  it fails open on any other host, the debt ADR 0200 d6 asked to be named); a new host-neutral deployment variable
  (rejected: it would have to be set in production). **Recorded debt (host-neutral criterion, roadmap OD-6):** the rule
  fails closed off Vercel, so after a move a new host's staging cannot run the mock until it names a non-production
  marker; a new host's production can never run it. **Recorded cost:** a production build without `VERCEL_ENV` cannot
  use the mock, so W3b adds a test-only opt-in if its browser tests need one, vetoed by `VERCEL_ENV=production` (§11.6).
  *Evidence:* the values `preview`, `production` and `development` are what the repository already relies on
  (`files-only-flag.ts:14-21`; `environments-and-resources.md`, *LEMNARIA_TRANSLATIONS_FILES_ONLY*); Vercel's own
  documentation was not re-read for this amendment.
- **D3. The refusal is on the payment path, not the process [rec].** The payment configuration is read lazily, on first
  use in a process, never at import or build; in a refused environment the read throws `MockPaymentProviderRefusedError`
  (named; its message names `PAYMENT_PROVIDER` and the rule, and no value of any variable). Every other page and route
  is unaffected. **No `instrumentation` hook.** *Alternatives:* throw from `register` (rejected: the installed docs do
  not say what a throw does, S5; if it stops the server instance, one stray variable takes every organization's editor
  down); fail the build (rejected: it depends on the build evaluating a module nothing imports in W3a). This reads ADR
  0200 d6's "startup check" as "before the process takes any payment"; the ADR's note records it.
- **D4. The mock's signing secret is a variable that no agent sets [brief; name and format rec].**
  `MOCK_PAYMENT_SIGNING_SECRET`, sixty-four lower-case hexadecimal characters (the owner makes it as `DIGEST_SECRET` is
  made, `openssl rand -hex 32`, a value of its own, never `DIGEST_SECRET`'s). **It is read last:** selection (D1),
  then the environment check (D2), then the secret, so it is never read when payments are off or the mock is refused.
  Missing, empty or not sixty-four lower-case hexadecimal characters: `MockSigningSecretUnavailableError` on the
  payment path, naming the variable and holding no value. **There is no built-in, fallback or padded key, and no
  literal secret in the repository;** tests make a random one per run, as the e2e harness does for `DIGEST_SECRET`.
  The signer is HMAC-SHA256 in hexadecimal through `node:crypto`'s synchronous `createHmac`, which fits W1's
  synchronous `Signer`. W1's verifier compares signatures with plain `!==`, which stays acceptable because the mock is
  refused in production. *Alternative:* a public constant in code (rejected: it reverses d7's "staging-only secret",
  contradicts the repository's "no literal exists in the repository" rule for `DIGEST_SECRET`, and lets anyone who
  reads the repository grant credits on a Preview deployment).
- **D5. Routing [rec].** Revenue lines `consumer-credits`, `b2b-subscription`, `lead-fee`, `featured-placement`
  (roadmap §3; OD-2 (a) to (c)). `ProviderCapabilities` gains `revenueLines`; the mock declares all four, `recurring:
  true`, `merchantOfRecord: false`. A row is (revenue line, country) → provider; the country is `*` or two capital
  letters (shape only, not the ISO 3166 list). An exact country row wins over `*`; with neither the answer is
  `NO_ROUTE`, **never a default provider**. Refusals are returned, not thrown, as `judgeCreditEntry`'s are: `NO_ROUTE`,
  `UNKNOWN_PROVIDER`, `LINE_NOT_ALLOWED`, `MERCHANT_OF_RECORD_FORBIDDEN`, `INVALID_REQUEST`; table validation adds
  `DUPLICATE_ROW`, `INVALID_COUNTRY`, `INVALID_LINE`. **The merchant-of-record rule does not trust the adapter's own
  list:** a lead fee or featured placement to a merchant of record is refused even if that adapter declares the line.
  **A request names a real country:** `*` belongs to table rows only, so a request with country `*` is
  `INVALID_REQUEST`. **Precedence, first match wins:** `INVALID_REQUEST`, then `NO_ROUTE`, then `UNKNOWN_PROVIDER`,
  then `MERCHANT_OF_RECORD_FORBIDDEN`, then `LINE_NOT_ALLOWED`; so a lead fee to a merchant of record that does not
  declare the line answers `MERCHANT_OF_RECORD_FORBIDDEN`. L5's table is one row, (`consumer-credits`, `*`) → `mock`.
- **D6. Packs are placeholders, and the code knows it [rec].** Domain type `CreditPack { id, credits, money }`, validated
  with W1's `isValidCreditAmount` and `isValidMoney` (the currency check is the shape `/^[A-Z]{3}$/`, not membership of
  ISO 4217); ids are 1 to 40 of `[a-z0-9-]`, unique; at least one pack when payments are on. The shipped constant is
  `PLACEHOLDER_CREDIT_PACKS`, every id starts `placeholder-`, and the figures are report 02's 10, 30 and 75 credits at
  USD 500, 1,200 and 2,500 minor units (roadmap OD-7; Q2) — not prices. **A configuration that pairs placeholder packs
  with a routing row naming any provider other than `mock` is refused** (`PLACEHOLDER_PACKS_WITH_REAL_PROVIDER`), so a
  real adapter cannot go live on placeholder figures. *Alternative:* a `gate:launch-placeholders` check (rejected: that
  gate is red by design, and it would tie M9's launch to OD-7 although production sells no pack during L5).
- **D7. Mock payment ids are random [rec]:** `mock_` followed by `crypto.randomUUID()`, never a counter, because
  `provider_events (provider, dedupe_key)` is global (§5.2) and a counter restarts with every process.
- **D8. One instance per process [rec],** held on `globalThis` under a `Symbol.for` key as `price-stores.ts:126-154`
  holds its stores, so a development server that loads the module twice has one mock payment store. That state does
  not survive across serverless instances; that is W3b's problem (§11.6).

### 11.3 Work items: two dispatches

Both are tier **Full, security reviewer added** (the refusal guards money). W3a-ii starts after W3a-i is committed.
**Forbidden in both:** any `vercel env` command; writing any `.env*` file except adding the commented name, with no
value, to the tracked repo-root `.env.example`; any file under `packages/persistence`, any migration, any file under
`apps/web/src/app`, `apps/web/src/components` or `apps/web/src/messages`.

| Slice | Items | Production files | Reading | Tier | Depends |
| --- | --- | --- | --- | --- | --- |
| **W3a-i Domain: lines, routing, packs** | (1) `RevenueLine`, `REVENUE_LINES`, `ProviderCapabilities.revenueLines`, the mock's declaration; (2) `routePayment` and `findRoutingTableProblems` (D5); (3) `CreditPack` and `findCreditPackProblems` (D6, minus the placeholder rule, which is W3a-ii's); (4) the folder's exports | `packages/configurator-domain/src/billing/payment-gateway.ts`, `mock-payment-gateway.ts`, `route-payment.ts` (new), `credit-packs.ts` (new), `index.ts`. Paired: `tests/billing/route-payment.test.ts`, `credit-packs.test.ts` (new); `mock-payment-gateway.test.ts:50-56` updated, not weakened | §11.1 S2, S7; §11.2 D5, D6; §11.4 W3a-1 to W3a-2b; §5.3; ADR 0200 d5, d7, d8 and its note of 2026-12-31; roadmap §3 *P3's payment port* and the OD-2 row (a) to (c) only; `src/billing/payment-gateway.ts`, `mock-payment-gateway.ts`, `judge-credit-entry.ts` (the shape of a returned refusal), `credit-rules.ts`; `tests/billing/mock-payment-gateway.test.ts` | Full + security | W1 (met) |
| **W3a-ii apps/web: selection, configuration, signer, instance** | (1) `selectPaymentProvider(environment)`: D1 and D2's table, pure, over a literal environment as `selectPriceStores` takes one; (2) the L5 routing table and `PLACEHOLDER_CREDIT_PACKS`, validated through W3a-i's functions only when the mock is selected, plus the placeholder rule (D6); (3) the signer over `MOCK_PAYMENT_SIGNING_SECRET`, read last and checked for format (D4); (4) `getPaymentConfiguration()`: lazy, one per process on `globalThis`, `{ kind: "off" }` or `{ kind: "on", … }` with the mock built from the signer and random ids (D7, D8), the named refusals (D3, D4), the one log line for an unrecognised value (D1); (5) documentation: entries for `PAYMENT_PROVIDER` and `MOCK_PAYMENT_SIGNING_SECRET` in `environments-and-resources.md` (proposed, set nowhere; only on Preview, by the owner, after W3b; never Production; the secret a value of its own, never `DIGEST_SECRET`'s) and both names, commented and without values, in `.env.example` | `apps/web/src/lib/server/payments/payment-selection.ts`, `payment-configuration.ts`, `mock-signer.ts`, `payment-gateway-instance.ts` (all new, each starting `import "server-only"`). Docs: `docs/best-practices/environments-and-resources.md`, `.env.example`. Paired tests under `apps/web/tests/lib/server/payments/` | §11 whole; ADR 0200 d5 to d7 and its note of 2026-12-31; `apps/web/src/lib/server/price-stores.ts:40-93` (what not to copy) and `:126-189` (lazy, `globalThis`); `translations/files-only-flag.ts`; `fake-price-book-flag.ts`; `digest/keyed-digest.ts` (the HMAC precedent); `environments-and-resources.md`, sections *DIGEST_SECRET*, *LEMNARIA_TRANSLATIONS_FILES_ONLY*, *CLIENT_NETWORK_SOURCE*; `.env.example` | Full + security | W3a-i committed |

**Reading lines.**

- **QA (each slice):** §2 *Must not happen*; §11.2 and the slice's §11.4 criteria; ADR 0200 and its note of 2026-12-31;
  `best-practices/engineering-conventions.md`, *Coverage an adversarial pass owes*; for W3a-ii also
  `price-stores.ts:40-93` and `files-only-flag.ts` (the precedents the rule departs from) and the D2 table, which QA
  tests row by row.
- **Logic reviewer:** §5.3; §11.1 and §11.2; ADR 0200 d5 to d7 and its note; roadmap §3 *P3's payment port* and the
  OD-2 row; the slice's diff.
- **Clean-code reviewer:** `best-practices/engineering-conventions.md`; the slice's diff.
- **Security reviewer:** §11.2 D1 to D4 and D7; ADR 0200 d6 and its note; `best-practices/environments-and-resources.md`
  (rule 1 and the *DIGEST_SECRET* section); `price-stores.ts:40-93`; `files-only-flag.ts`; the slice's diff. The
  questions to answer: can any environment of D2's refused rows construct the mock; can any message or log carry a
  variable's value; is the secret read before the selection and the environment check have both passed; does
  anything read a variable other than `PAYMENT_PROVIDER`, `MOCK_PAYMENT_SIGNING_SECRET`, `VERCEL_ENV` and `NODE_ENV`.

### 11.4 Acceptance criteria (replace §7 W3a)

**W3a-i, domain.**

- **W3a-1 (merchant of record).** For both `lead-fee` and `featured-placement`, and for every country (property over
  `*` and generated two-capital-letter codes), a row to an adapter double with `merchantOfRecord: true` is refused
  `MERCHANT_OF_RECORD_FORBIDDEN` by `routePayment` and reported by `findRoutingTableProblems`, **including when the
  double declares that line in `revenueLines`**. The same row to a double with `merchantOfRecord: false` that declares
  the line routes; `consumer-credits` and `b2b-subscription` to a merchant of record that declares them route.
- **W3a-1b (resolution and refusals).** An exact country row wins over `*`; with neither, `NO_ROUTE` and no provider in
  the answer; a row naming a provider outside the adapter set is `UNKNOWN_PROVIDER`; a line the adapter does not declare
  is `LINE_NOT_ALLOWED`; two rows for one (line, country) are `DUPLICATE_ROW`; countries `md`, `MDA` and the empty
  string are `INVALID_COUNTRY`; an unknown line is `INVALID_LINE` in a table and `INVALID_REQUEST` in a request; a
  request with country `*` is `INVALID_REQUEST`. D5's precedence holds: a lead fee to a merchant of record that does
  not declare the line answers `MERCHANT_OF_RECORD_FORBIDDEN`, not `LINE_NOT_ALLOWED`. Neither function throws for any
  input (property over `fc.anything()` for the request and for a row).
- **W1-7 / W3a-1c (I/O-free).** The package-wide scan
  `packages/configurator-domain/tests/contact/qa-8h-package-purity.adversarial.test.ts` reads every `.ts` file under
  `src/` recursively (`sourcesUnder(SOURCE_ROOT)`, `:195`), so it covers the two new files with no list to update; QA
  confirms it reports them (a planted `Date.now()` in `route-payment.ts` turns it red) and reverts the plant.
- **W3a-2 (packs).** `findCreditPackProblems` names the pack's id for credits `0`, `1.5`, `1000001`, `"10"`; amount `0`,
  `-1`, `1.5`; currency `"usd"`, `"EU"`, `"EURO"`; an id that is empty, 41 characters, upper-case or repeated; an empty
  list is `NO_PACKS`. A pack's credits and money are accepted exactly when `isValidCreditAmount` and `isValidMoney`
  accept them (property: agreement with those two functions).
- **W3a-2b (the mock's capabilities).** The mock declares `recurring: true`, `merchantOfRecord: false` and all four
  revenue lines; the updated test asserts exactly that, and no other W1 assertion is changed.

**W3a-ii, apps/web.**

- **W3a-3 (off by default; production as it is).** For `{ NODE_ENV: "production", VERCEL_ENV: "production" }` with no
  `PAYMENT_PROVIDER`, and for **every** environment that lacks `PAYMENT_PROVIDER` or holds it empty (property over
  generated environments, D2's rows included), the configuration answers `{ kind: "off" }`, does not throw, logs
  nothing, never calls `createMockPaymentProvider` or the signer (spies: zero calls), never reads
  `MOCK_PAYMENT_SIGNING_SECRET` (an environment whose secret is a getter that counts reads: zero), and validates
  nothing (an invalid pack table injected beside it is not reported).
- **W3a-4 (refused in production).** `VERCEL_ENV: "production"` with `PAYMENT_PROVIDER: "mock"` throws
  `MockPaymentProviderRefusedError` for `NODE_ENV` `production`, `development`, `test` and absent, and with
  `LEMNARIA_E2E_FAKE_PRICE_BOOK=1` present; `createMockPaymentProvider` is never called and the secret is never read,
  so with the secret absent the error is still the refusal, not the secret's. The message names `PAYMENT_PROVIDER` and
  contains no value of the environment (QA plants a sentinel value in another variable and in the secret and asserts
  both are absent). A later read in the same environment refuses again: a refusal is never cached as success.
- **W3a-5 (D2's table, row by row).** Every row of D2's table is a named case, with `mock` and with nothing selected,
  and answers what the table says. Preview with `NODE_ENV: "production"` is **on** — the case that `price-stores.ts`'s
  rule would get wrong.
- **W3a-6 (an unrecognised selection).** `MOCK`, ` mock`, `maib`, `true` answer off in every row of D2's table,
  production included, never throw, and write one log line per process (two reads, one line) naming
  `PAYMENT_PROVIDER` and not the value.
- **W3a-7 (configuration when on).** In a permitted environment with the mock selected, an injected invalid pack or
  routing row throws a named error naming the pack id or the row; the shipped L5 configuration has zero problems;
  every shipped pack id starts `placeholder-`; placeholder packs beside a row naming a non-mock provider double are
  refused `PLACEHOLDER_PACKS_WITH_REAL_PROVIDER`.
- **W3a-8 (signer and its secret).** In a permitted environment with the mock selected: a secret that is absent,
  empty, 63 or 65 characters, upper-case hexadecimal, or 64 characters with a trailing line break throws
  `MockSigningSecretUnavailableError`, whose message names `MOCK_PAYMENT_SIGNING_SECRET` and holds no part of the
  value; nothing falls back to a built-in key. With a valid secret the signature is the HMAC-SHA256 hexadecimal digest
  of the body under it, checked against a vector computed independently in the test; one changed byte of the body, or
  another secret, changes it; the mock built with it verifies `completeCheckout`'s callback and refuses a tampered
  body. Tests make the secret at run time: no 64-character hexadecimal literal appears in the slice's files.
- **W3a-9 (instance).** Importing the instance module reads no variable and builds nothing (spies); two reads in one
  process return the same gateway; payment ids match `mock_` plus a version-4 UUID, and 1,000 checkouts give 1,000
  distinct ids.
- **W3a-10 (nothing visible, persisted or set).** A census test: no file under `apps/web/src` outside
  `lib/server/payments/` imports from it, and inside it only `payment-gateway-instance.ts` and `payment-selection.ts`
  touch the environment (`process.env` in the instance only). The coordinator checks the slice's diff
  (`rtk proxy git diff --stat`) touches no path the §11.3 *Forbidden* line names, and no message key is added. The
  census is W3a's state: W3b narrows it on purpose, naming the routes it lets import the instance, and nothing else.

### 11.5 Verification

Per slice: the paired suites, run by QA and re-run by the coordinator with `rtk proxy`; `pnpm typecheck`, `pnpm lint`,
`pnpm format:check` and `pnpm gate:boundary`. **Sabotage pairs (R6),** each must turn its criterion red: replace D2's
value comparison with `price-stores.ts`'s "named at all" (W3a-5, the Preview row); treat an unset selector as `mock`
(W3a-3); skip the merchant-of-record rule when the adapter declares the line (W3a-1); put the selector's value in the
refusal's message (W3a-4); read the secret before the environment check (W3a-3, W3a-4); fall back to a built-in key
when the secret is missing (W3a-8); a counter as the id source (W3a-9); refuse an unrecognised value instead of
answering off (W3a-6). **No production-build check in W3a:** nothing imports the modules yet, so a build would not load them; the
check is carried to W3b (§11.6).

### 11.6 Handed to W3b (none blocks W3a)

- **A production-build check:** with `VERCEL_ENV=production` and no payment variable, a page and the checkout route
  answer as with payments off; with the mock selected, the checkout route answers its refusal and pages still serve.
- **A test-only opt-in** if the browser tests need the mock on a `next start` (D2's last row), vetoed by
  `VERCEL_ENV=production`, in the shape of `fake-price-book-flag.ts`.
- **The mock's payment store is in process memory** (`mock-payment-store.ts`). On Preview, a checkout and its
  completion may reach different function instances and meet `UnknownPaymentError`; W3b's hosted page must not rely on
  one process having seen the checkout.
- **The hosted page address is fixed in the domain** (`mock-payment-gateway.ts:33`, `https://mock-payments.invalid/pay`);
  W3b's page replaces where the buyer is sent.
- **The refusal and the unrecognised-value line are logged by routes** (ADR 0146) once routes exist.
- **W3a-10's census** is narrowed deliberately to the routes W3b adds, never dropped.

### 11.7 For the owner (nothing here blocks W3a)

- **Later, not now:** when W3b is merged, the mock runs on Preview only once the owner adds two variables to Vercel
  **Preview**, add-only and never Production: `PAYMENT_PROVIDER=mock` and `MOCK_PAYMENT_SIGNING_SECRET` (made with
  `openssl rand -hex 32`, a value of its own). Until then payments are off there too.
- **To accept or overturn:** D1 to D8 (all [rec]; D4's "no agent sets it" is the coordinator's brief, its name and
  format are [rec]); and ADR 0200, still Proposed. D3 also reads roadmap §0's "a startup check refuses it there" as a
  refusal on the payment path rather than a process that will not start.

### 11.8 Coordinator rulings during W3a

- **2026-12-31:** errors name a bad pack by `packIndex`, not its id, because `packId` is unvalidated (supersedes W3a-7's wording).
- **2026-12-31:** a routing table that is not an array reports the new code `INVALID_TABLE` (extends D5).
- **2026-12-31, coordinator note:** W3a-2's agreement with `isValidMoney` excludes inherited money members: the pack
  check reads own members only, so it fails closed.
- **2026-12-31, coordinator note, for W3b:**
  - Any real adapter path must call `assertUsablePaymentOffer`.
  - Routes import only `getPaymentConfiguration`.
  - The callback verifies the raw body text.
  - Before the owner sets the two variables on Preview, confirm which database Preview uses.
  - Never expose `completeCheckout` or `scriptNextCharge` without login and order ownership.

### 11.9 Result of W3a (2026-12-31)

W3a is implemented and committed on branch `claude/m22-w3a-payment-routing`; **not pushed, not merged**.
Commits: `d4867935` (W3a-i, domain), `087b9710` (W3a-ii, web), `d4df3d60` and `0229e1a4` and `2ae84c0c` (review
fixes); `25178c0e` is the plan amendment.

- **Verified by the coordinator at `2ae84c0c`:** `format:check`, `gate:boundary`, lint, typecheck and build exit 0;
  domain 16983 passed, 1 skipped; web 53008 passed, 2 skipped. Persistence and browser suites not run (nothing there changed).
- **Reviews:** logic, clean-code and security, on both slices. No blocker, nothing exploitable; findings fixed.
- **Not done:** test audit (owed at milestone close). W2 waits because migration 0063 belongs to M20; W3b, W4, W5 not started.
- **Payments stay off everywhere.** After W3b, and after confirming which database Preview uses, the owner adds
  `PAYMENT_PROVIDER` and `MOCK_PAYMENT_SIGNING_SECRET` on Preview only.

## 12. Amendment 2026-12-31 — W2 re-checked at HEAD

Re-read against HEAD `ade13b37` on branch `claude/m22-w2-plan`, which holds W3a; M18, M21 and M23 have merged since
`35c64aa5`. Nothing of W2 was built, so every item below is a **plan defect or contract gap**, not an implementation
defect. Where a doubt would have gone to the owner, the architect decided on its recommendation under the owner's
delegation of design doubts (relayed by the coordinator, 2026-12-31); each such ruling is marked **[rec]** and the owner
may overturn it (§12.7). ADR 0200 carries a dated note of the same day for D9 to D14 and D18. No SQL file is written by
this amendment, and no database was read for it.

### 12.1 What was stale

- **T1. The executor.** It is still one batch per call over the Neon HTTP driver, with no interactive transaction, but
  §3's lines moved: `ScopedDriver` is `scoped-executor.ts:22-29`, the executor `:147-219` [src]. Each call now takes
  `ExecutionOptions` (`:122-129`): `repeat` (`any-transient` by default, `cold-start-only` or `never`;
  `repeat-policy.ts:16-18`), `isolation` and `signal`; the statement scope carries `isRetry`. M21's allowance spend names
  `cold-start-only` and `ReadCommitted` (`neon-daily-allowance-store.ts:49-51`), the first because its spend has no key.
  Scheduled jobs use `openJobScopedExecutor`, whose guard aborts a transaction under the wrong context [doc: ADR 0197 note
  of 2026-12-14, D1]; W4 needs it (§12.6).
- **T2. W0's unmeasured targeted `do nothing` is overtaken.** M18 W8b measured `ON CONFLICT (id) DO NOTHING` on presets
  as the application role after `0054`: no row, no error [doc: ADR 0197 note of 2026-12-15, W8b]. `0061`'s spend
  upserts on the target `(organization_id, account_id, day)` as `app_designs`, which holds table-level `SELECT` there;
  the privilege test plans it as the role (`application-role-privileges.test.ts:2120-2137`) [src], and it is live since
  2026-12-28 [doc: STATUS §2, M21 row]. W0's rule (a target
  naming `organization_id` needs `SELECT` on it) is met by a table-level `SELECT`. **W2-5 is retired**; its intent is
  W2-14.
- **T3. Migrations.** The ledger is at 62 on preview and production [doc: STATUS §1]. `0063` belongs to M20 [brief,
  2026-12-31], and M20's W4, W5 and W6 each add migrations [doc: M20 §6]. **The runner refuses a hole in the folder**
  (`migration-files.test.ts:102`), so a W2 file numbered past one fails every test that reads the folder: **no W2 SQL
  file can exist in the tree before M20 W4's file is on `main`**. The shape to copy is M21's pair: attended, listed in
  `ATTENDED_MIGRATIONS`, row security enabled and forced with `organization_isolation`, no default, an account-id shape
  check, no foreign key to `accounts`, a frozen header that says *apply before the code that reads it* and whether the
  table is in the nightly export [src: `0061`, `0062`, `attended-migrations.ts`].
- **T4. Grants.** §5.2 granted only "insert and select" on the ledger and said nothing of the other three tables. A row
  lock (`for update`) needs an `UPDATE` privilege on the locked table [inf: the PostgreSQL manual's locking clause, not
  re-fetched for this amendment; W2-14's planning case falsifies it], and intents move three columns. The exact grants
  are D15. Grants are owner steps written in the grants runbook (the `0061` and `0062` section, `:3503-3958`, is the
  shape) and asserted exactly by the privilege test (`application-role-privileges.test.ts:2048-2161`, M21's cases).
- **T5. Roles.** `app_provisioning` (ADR 0201) exists on neither preview nor production [doc: STATUS §1] but does on
  test databases, and the privilege test has a "no privilege for the provisioning role" case per table (`:2139-2161`). A
  new organization needs no ledger, balance, intent or event row, so the four tables get **no provisioning grant, no
  seed and no `0060` trigger** (`0060`'s header: a table joins the guard only when a new organization needs a row in
  it). The owner roles bypass row security, so **only an `app_m18` run is evidence of isolation or grants** [doc: ADR
  0197 note of 2026-12-15, W8b].
- **T6. The account model.** An account belongs to one organization and has a global 21-character random id (ADR 0197
  d4, d10). `0061` and `0062` store `account_id text` with the check `^[A-Za-z0-9_-]{21}$` and no foreign key [src].
  §4's and §5.2's citation of the archived M21 §6.7 is replaced by those two files.
- **T7. Test databases.** "M18's test database" (§7, §10) was dropped on 2026-12-25 [doc: environments-and-resources,
  *Databases dropped 2026-12-25*]. Local live suites use `lemn-conf-v2-staging`; since ADR 0208, CI's eight persistence
  jobs migrate a database each and the e2e jobs migrate `lemn-conf-v2-staging`. So **the first push of a commit that
  holds W2's files migrates all nine ahead of every other branch**, whose live tests then fail until they take the files
  (ADR 0203's consequences, now nine databases wide). `lemn_conf_m21_test` exists at `0062`, is off the test-URL
  allowlist, and `app_m18` reaches it [doc: environments-and-resources, *M21's test database*; STATUS §3; grants runbook
  `:3509-3511`].
- **T8. Registries a new tenant table joins** [src, by grep for `account_premium_passes`]:
  `tests/support/tenant-tables.ts:11-16` (a family of its own, last); `tests/support/test-organizations.ts:125-126`
  (cleanup); `tests/tenant-table-agreement.test.ts:50-51`; `tests/support/tenant-insert-probes.ts`;
  `tests/support/no-default-inserts.ts`; `tests/support/tables-without-a-seeded-row.ts`;
  `tests/rls-organization-isolation.application-role.test.ts`; `tests/provisioning-statements.test.ts:465`;
  `tests/migration-files.test.ts`; `tests/migrate.test.ts`; `tests/attended-pending-check.test.ts`;
  `application-role-privileges.test.ts`; and `docs/runbooks/m18-break-glass.md`'s `expected_later` list (`:184`), which
  `tests/m18-break-glass-runbook.test.ts:633-660` reads from the files. All paths under `packages/persistence/` unless
  named.
- **T9. Reading lists.** §6's W2 row and QA line cite M18's archived plans (§5.2, W8b, W9), which must not be read. §12.3
  replaces them with ADR 0197's decisions and dated notes.
- **T10. W5's handover misses four facts** found at HEAD (§12.6).
- **T11. Defects in §5.2's design**, found by re-reading it against `ReadCommitted`, the isolation every keyed write
  here runs under (D14):
  - **(a) A same-key race can answer `insufficient`.** After waiting on the balance row's lock, `for update` returns the
    row's newest version, but the rest of the statement keeps its starting snapshot. With a balance of 1 and two spends
    of 1 under one key, the loser sees a balance of 0 and no entry under the key, so it answers `insufficient` instead
    of a replay. §7 W2-4 did not catch it because nothing fixed the balance at the amount.
  - **(b) Reversals have no outcomes.** W2-2's four cannot say `UNKNOWN_GRANT`, `ALREADY_REVERSED` or
    `REVERSAL_EXCEEDS_GRANT`. A targeted `on conflict (… idempotency_key)` also raises `23505` when the row conflicts
    on the partial "one reversal per grant" index instead, since only the named arbiter is absorbed. That index also
    lacked `account_id`, although keys are per account.
  - **(c) The callback's transition had no money predicate.** Only the grant compared the event's money with the
    intent's, so a mismatched event would mark the intent `succeeded` and grant nothing, forever.
  - **(d) Two stores cannot share one transaction.** The callback batch writes the event, the intent and the ledger; one
    `queryAll` call is one transaction, so one store method must own it.
  - **(e) Overflow was deferred to W2 (§5.1) with no criterion,** and nothing said how an `int8` is read back:
    `isCount` (`neon-row-guards.ts:12`) wants a number, and the driver hands `int8` back as text [inf: the repository
    selects `revision::text` everywhere, e.g. `configuration-statements.ts:45`].
  - **(f) A spend on an account with no balance row** locks nothing, so a statement built only on the lock returns no
    row at all.
  - **(g) Intent status has five values** (§5.2: `pending`, `succeeded`, `declined`, `unknown`, `refunded`), the
    domain's `PAYMENT_STATUSES` four (no `unknown`, `payment-gateway.ts:4-9`); no type named the intent's.
  - **(h) A callback can arrive before the provider payment id is stored.** `startCheckout` returns the id after the
    intent is written (`CheckoutSession`, `payment-gateway.ts`), so storing it is a second write that a lost reply or a
    fast provider can overtake.

### 12.2 Decisions

- **D9. One row, one outcome, and a re-read before any refusal of a spend [rec].** Every ledger statement returns
  exactly one row naming its outcome. Spend: `appended` (balance after), `existing` (the stored entry, its `effect_ref`
  included), `insufficient` (the balance read, `0` when no row exists, T11 f) or `raced` (the insert absorbed a conflict
  on a key the snapshot did not hold). **After `insufficient` and after `raced`, the store reads the key once more in a
  new statement**: an identical entry (`isSameCreditEntry`) is a replay, a different one `IDEMPOTENCY_CONFLICT`; after
  `insufficient` with no entry, `INSUFFICIENT_CREDIT`; after `raced` with no entry, a store error, never success (T11 a).
  The locking CTE is referenced by the insert's condition [inf: a `select` in `with` runs only as far as the outer query
  reads it; falsified by §12.5's sabotage pair]. **No precheck:** the Neon store validates the input with W1's
  `isValidCreditAmount` and `isValidIdempotencyKey`, sends one statement, and calls only `isSameCreditEntry` on the stored
  entry. The fake judges with `judgeCreditEntry` over its full in-memory ledger, and one contract suite holds the two
  equal. This narrows §5.1's coordinator ruling (dated note there). *Alternative:* the full-ledger precheck (rejected: a
  read that grows with the account on every spend, and it cannot prevent the race it is a precheck for).
- **D10. Reversals [rec].** Outcomes `appended`, `existing`, `unknown_grant` (the key names no entry or a spend),
  `already_reversed`, `exceeds_grant` and `raced`. The insert is a **targetless** `on conflict do nothing`, so a conflict
  on either unique index is absorbed and reported `raced` (M18 W4a's precedent, ADR 0197 note of 2026-12-13, R2). The
  partial unique index is `(organization_id, account_id, reverses_key) where kind = 'reversal'`. A spend's insert is
  targetless too, for one rule. A reversal locks the balance row first, like a spend, and may take the balance below
  zero; nothing else may. **After `raced` and after `unknown_grant`** (the grant may have been written after the
  statement's snapshot, behind the lock), the store re-reads, in one new statement, **both its own key and the
  reversals of `reverses_key`**: its own key holding an identical entry is a replay, a different one
  `IDEMPOTENCY_CONFLICT`; another reversal of that grant is `ALREADY_REVERSED`; after `unknown_grant`, a grant now
  present makes the store send the reversal statement once more, and that answer is final (a second `unknown_grant` is
  a store error); after `raced` with none of these, a store error; after `unknown_grant` with no grant, `UNKNOWN_GRANT`. D9's own-key re-read alone would answer a store error to the loser of
  two reversals of one grant under different keys.
- **D11. A grant's credits and account come only from the intent, and one store method settles an event [rec].** The
  only grant builder takes an order reference, a provider, a provider payment id and money, **never a credit count or an
  account**, and inserts from a `select` over `payment_intents` in the executor's organization `where status =
  'succeeded'` and the id and money equal the event's. The callback batch is one method,
  `settleProviderEvent(event)`, on the intent store, sent as one `queryAll` (T11 d): (1) the dedupe insert, targetless
  `do nothing`; (2) the transition, `where` the source state is allowed (D12) **and the money equals the intent's** and
  the stored provider payment id is null or equal (T11 c, h), setting it when null; (3) for `succeeded`, the grant
  statement (one statement: the entry and the balance together, below); for `refunded` of an intent that was
  `succeeded`, a reversal of the whole grant under `reversal:<provider>:<id>`; (4) a read of the intent's state after. A later statement of a transaction sees an earlier
  one's writes, and `queryAll` answers each statement's rows, so the store tells what **this** call did from the rows
  of (1) and (3) with no variable in the batch. Its outcomes: `granted`, `reversed`, `recorded` (a `declined` or
  `pending` reading, or a `refunded` reading of an intent still `pending`, D12), `already-settled`, `no-intent`,
  `money-mismatch`, `payment-id-mismatch`, `transition-refused`. **The grant's entry insert and its balance upsert are
  one statement:** the upsert is a CTE fed by the insert CTE's `returning`, so a replay whose insert absorbed the
  conflict returns no row to the upsert and credits nothing. As two statements, the upsert could not tell whether this
  call inserted the entry. The reversal has the same one-statement shape. A provider payment id that another intent
  holds raises `23505` on the global key; the whole
  batch rolls back and the store answers `payment-id-taken` by the constraint's name (`ScopedExecutorError.constraint`,
  `scoped-executor.ts:104-120`). Reconciliation (W4) reuses builders (2) and (3) without (1); W2 exports them for that.
- **D12. The intent's status is its own domain type [rec].** `INTENT_STATUSES` = `pending`, `succeeded`, `declined`,
  `unknown`, `refunded`, in a new pure file beside `payment-gateway.ts`, with `isAllowedIntentTransition(from, to)` true
  exactly for `pending → succeeded | declined | unknown | refunded` and `succeeded → refunded`. `unknown → succeeded |
  declined` is a person's manual step (§5.5) with no code path in L5, so the function answers false for it. **`pending
  → refunded` is allowed, with no ledger entry** (outcome `recorded`): a refund reported before the success it undoes,
  by an event or by W4's `fetchPayment` reading, must still move the intent, and a `succeeded` that arrives after it is
  then `transition-refused` and grants nothing. Without it, money refunded first would be granted later, and a pending
  intent read as `refunded` could never move. This corrects §5.2's transition list. The table's status check lists
  exactly `INTENT_STATUSES`, and a text test holds them equal.
- **D13. `int8` and overflow [rec].** `credit_balances.balance` is `bigint` with a named check
  `credit_balances_balance_is_safe` (between −9,007,199,254,740,991 and 9,007,199,254,740,991); `payment_intents.amount_minor`
  is `bigint` with the same bound and positive. Both are selected `::text` and parsed by one strict reader:
  `^(0|-?[1-9][0-9]*)$` and `Number.isSafeInteger`, or a store error; never `Number(text)` unchecked (*Corrected
  2026-12-31, coordinator: the first pattern, `^-?(0|[1-9][0-9]*)$`, accepted `-0`, which W2-11 refuses*). A write that
  would cross the bound fails the check, the whole transaction rolls back, and the store answers the named refusal
  `BALANCE_OUT_OF_RANGE`, never a
  generic database error and never success. In practice only a planted balance reaches it (about 9×10⁹ grants of the
  largest size).
- **D14. Isolation and repeats [rec].** Every ledger, intent and settle call names `isolation: "ReadCommitted"` (the
  allowance spend's precedent: a stricter level raises on a concurrent conflict, and D9's re-read relies on
  `ReadCommitted`'s newest-version lock). Every write keeps the default `repeat: "any-transient"`: unlike M21's
  unkeyed spend, each is keyed (ledger key, `order_ref`, dedupe key), so a re-sent committed write answers `existing`,
  `already-settled` or the same intent, and moves nothing twice (S0.7's measured shape).
- **D15. Exact grants to `app_designs` [rec].** Nothing to `PUBLIC`, nothing with grant option, no `TRUNCATE`,
  `REFERENCES` or `TRIGGER`, no `DELETE` on any of the four, and nothing to `app_provisioning`:

  | Table | Table-level | Column-level |
  | --- | --- | --- |
  | `credit_ledger_entries` | `SELECT` | `INSERT (organization_id, account_id, idempotency_key, kind, credits, reverses_key, effect_ref)` |
  | `credit_balances` | `SELECT` | `INSERT (organization_id, account_id, balance)`, `UPDATE (balance, updated_at)` |
  | `payment_intents` | `SELECT` | `INSERT (organization_id, account_id, order_ref, provider, pack_id, credits, amount_minor, currency, status)`, `UPDATE (status, provider_payment_id, updated_at)` |
  | `provider_events` | `SELECT` | `INSERT (organization_id, provider, dedupe_key, event_status)` |

  The ledger is append-only by privilege. `SELECT` on the events is for the dedupe insert's `returning`; no `DELETE`
  means events are never pruned in L5 (D19).
- **D16. Table shapes [rec]** (the contract W2-A codes against; W2-B and W2-D write them as SQL). Every table:
  `organization_id bigint not null references organizations (id)`, no default; `account_id text` with `0061`'s shape
  check where it has one; row security enabled and forced with `organization_isolation`; no foreign key to `accounts`.

  | Table | Columns and checks | Keys |
  | --- | --- | --- |
  | `credit_ledger_entries` | `idempotency_key` `^[A-Za-z0-9:_-]{1,200}$`; `kind` in the three; `credits integer` 1 to 1,000,000; `reverses_key` present exactly when `kind = 'reversal'`, same shape; `effect_ref` null unless `kind = 'spend'`, same shape; `created_at timestamptz not null default now()` | primary key `(organization_id, account_id, idempotency_key)`; unique `(organization_id, account_id, reverses_key) where kind = 'reversal'` |
  | `credit_balances` | `balance bigint not null` with D13's named check; `updated_at timestamptz not null default now()` | primary key `(organization_id, account_id)` |
  | `payment_intents` | `order_ref` `^[A-Za-z0-9_-]{21}$` (server-drawn, like every random id here); `provider` `^[a-z][a-z0-9-]{0,39}$`; `pack_id` `^[a-z0-9-]{1,40}$` (D6); `credits integer` 1 to 1,000,000; `amount_minor bigint` 1 to D13's bound; `currency` `^[A-Z]{3}$`; `status` in D12's five; `provider_payment_id` null or `^[A-Za-z0-9:_-]{1,150}$` (the key alphabet, and short enough that `reversal:`, a 40-character provider and `:` still leave a key of at most 200; an id outside it is refused by `attachProviderPaymentId` and by the settle, never stored); `created_at`, `updated_at` default `now()` | primary key `(organization_id, order_ref)`; unique `(provider, provider_payment_id)`, global per provider (ADR 0200 d3) |
  | `provider_events` | `provider` as above; `dedupe_key` `^[!-~]{1,255}$`; `event_status` in `PAYMENT_STATUSES`; `received_at timestamptz not null default now()` | primary key `(provider, dedupe_key)`, global per provider (ADR 0200 d3) |

  `outcome` in §5.2's `provider_events` becomes `event_status`: the batch inserts the event before it knows the
  outcome, and the outcome is the store's answer, not a stored fact.
- **D17. Numbers and the test database [brief; the database rec].** Migration numbers stay **assigned after M20 W4
  lands**: W2-B starts only once M20 W4's migration file is on `origin/main`. The coordinator then merges
  `origin/main` into the W2 branch and assigns all four W2 numbers at once, `<n>` to `<n+3>`, the next free numbers
  after the last file on `origin/main`. **No number is reserved** on anyone else's branch: the runner refuses a hole
  (T3), so a number taken past a file that is not on `main` yet, or a reservation that makes M20 skip one, breaks every
  test that reads the folder. Until a file is applied to some database, a renumber is a rename; after that, a correction
  is a new file, never an edit. When two branches hold the same number, the branch that merges second renumbers, and a
  test database that holds a renumbered file is rebuilt only with the owner's yes. **Live cases run on `lemn_conf_m21_test`** as `app_m18`,
  with its name added to the test-URL allowlist on M22's branch only and removed before the push (M21's pattern), and
  with every file then on `origin/main` and W2's applied there, and D15's grants mirrored to `app_m18` by the
  coordinator with the owner's yes, as for M21. *Alternatives:* a new `lemn_conf_m22_test` (rejected: a new resource where an idle one will do);
  `lemn-conf-v2-staging` (rejected: T7, every other branch would fail its live tests from the first apply).
- **D18. The order of W2's database part: the ADR 0203 shape, extended to the persistence stores [rec].** W2 lands on
  `main` as a pull request of its own after W2-E: the four migrations, their registries and tests, and the
  `packages/persistence` statements, stores and fakes, with **no importer in `apps/web`** (W2-18). **Merge first, then
  the owner applies and grants**, preview then production, by a new grants-runbook section. That is safe for the reason
  ADR 0203 d1 gives: nothing on `main` can reach the tables, so `main` runs the same at `<n-1>` and at `<n+3>`. **W3a
  goes first:** it is on this branch, unmerged, and touches no table, so it merges before or with W2's pull request, never
  after it. **The
  invariant for every later M22 merge** (W3b, W4, W5) is ADR 0204's: the four tables and D15's grants are applied and
  read back on preview and production before any merge that carries a caller. The branch holding W2's files is pushed
  only after W2-E's review, and the merge follows the same day (T7). *Alternative:* hold W2 for one M22 pull request at
  the close in ADR 0204's order (rejected: the four numbers would stay open while M20's W5 and W6 add migrations, and a
  renumber after the test-database apply needs that database rebuilt). The decision record is written by the scribe when
  the pull request is prepared, as 0203 and 0204 were; ADR 0200's note of 2026-12-31 names it now.
- **D19. Backup and pruning [rec].** None of the four tables is in the nightly export, and each frozen header says so,
  as `0061` and `0062` do: during L5 the credits are bought with the mock and carry no money. **Before a real provider
  takes money** the tables join a backup (owner question Q8). No `DELETE` is granted, so provider events and ledger rows
  are never pruned in L5.

### 12.3 Work items: five dispatches

Every dispatch is tier **Full, security reviewer added** (persistence, money, grants). They run in order; each starts
after the one before is committed. W2-A needs nothing; W2-B to W2-E need D17's gate. **Forbidden in all five:** any
file under `apps/web/src` (W2-18's census is a test); any `.env*` file, `vercel.json` or environment variable; any
migration applied, or grant issued, on preview or production (the owner's, D18); a push of a commit holding W2's SQL
before D18 allows it; editing a migration file once applied anywhere.

| Slice | Items | Production files | Reading | Tier | Depends |
| --- | --- | --- | --- | --- | --- |
| **W2-A Ledger contract, no database** | (1) key composers `grantKeyOf`, `reversalKeyOf`, `spendKeyOf(purpose, clientSuffix)` with purposes `mint`, `copy`, `pass`, refusing with a named error any result `isValidIdempotencyKey` rejects; (2) the `CreditLedgerStore` port: `readBalance`, `readLedger`, `spend`, `reverse`, the outcome unions over W1's refusal codes plus `BALANCE_OUT_OF_RANGE`, `CreditLedgerStoreError` (ADR 0146); (3) the strict `int8` text reader (D13); (4) the fake over one shared `FakeBillingTables` (W2-E's fake intent store joins it), judging with `judgeCreditEntry`; (5) the shared contract suite, run on the fake now, two-organization case included | `packages/configurator-domain/src/billing/credit-keys.ts` (new), `billing/index.ts`; `packages/persistence/src/credit-ledger-store.ts`, `fake-billing-tables.ts`, `fake-credit-ledger-store.ts` (new), `index.ts` (four modules and two index files of export lines). Paired: `tests/billing/credit-keys.test.ts`; `tests/support/credit-ledger-contract.ts`, `tests/fake-credit-ledger-store.test.ts` | §12.1 T6, T11; §12.2 D9, D10, D13, D14, D16; §12.4 W2-2, W2-6, W2-7, W2-9, W2-11, W2-19; §5.1 and its note; §5.2 *Keys are composed by the server*; ADR 0200 d4 and its notes of 2026-12-31; ADR 0197 d2, d7, d10; ADR 0145, 0146; `src/billing/credit-ledger.ts`, `credit-rules.ts`, `judge-credit-entry.ts`; persistence `daily-allowance-store.ts`, `fake-daily-allowance-store.ts`, `premium-pass-store.ts`, `account-id-shape.ts` (shape precedents); `tests/fake-daily-allowance-store.test.ts` | Full + security | W1 (met) |
| **W2-B Ledger tables, grants, registries** | (1) `<n>_create_credit_ledger_entries.sql` and `<n+1>_create_credit_balances.sql` (D16), both in `ATTENDED_MIGRATIONS`, with `migration-files`, `migrate`, `attended-pending-check` and a text test; (2) the two tables in every T8 registry (family `billing`, last); (3) the privilege test: D15's exact sets for both, nothing for `app_provisioning`, guarded by the table's existence; (4) the grants runbook section for all four W2 tables (the steps, the exact `GRANT` text, the read-backs, D18's order; the intent and event rows marked "added by W2-D") and the break-glass `expected_later` list; (5) `apps/web/tests/` census: nothing under `apps/web/src` imports W2's exports (W2-18) | `packages/persistence/src/migrations/<n>_…sql`, `<n+1>_…sql`, `attended-migrations.ts`; `docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md`, `docs/runbooks/m18-break-glass.md` (five, counting the two runbooks) | §12.1 T3 to T8; §12.2 D15 to D19; §12.4 W2-1, W2-14, W2-18, W2-20; `0061`, `0062` and their text test `tests/migration-0061-0062-text.test.ts`; `attended-migrations.ts`; `tests/migration-files.test.ts`; `tests/application-role-privileges.test.ts:2048-2161`; T8's registry files; the grants runbook `:3503-3958`; `m18-break-glass.md` `:99`, `:184-205`; ADR 0096 d5; ADR 0197 d2, d8, d10, d12 and its note of 2026-12-15 (W8b); ADR 0201 d2, d5; ADR 0203; ADR 0204 | Full + security | W2-A; D17's gate |
| **W2-C Ledger statements, Neon store, live falsifiers** | (1) spend and reversal statements, one outcome row each (D9, D10); the exported spend builder runs `refusalOfMalformedSpend` before it builds, so a caller outside the store (W5) cannot skip it (§12.8); (2) the ledger and balance reads, `int8` as text; (3) `NeonCreditLedgerStore`: D14's options, D9's re-read, D13's refusal by constraint name; (4) planning of every statement in the privilege test, and the contract suite on Neon as `app_m18`, with grant entries planted by the owner in a test-support file; (5) the live falsifiers W2-3, W2-4, W2-6 (live, spends and reversals over planted grants), W2-10 (reversal arm), W2-12, W2-13 | `packages/persistence/src/credit-ledger-statements.ts`, `neon-credit-ledger-store.ts` (new), `index.ts`. Paired: `tests/credit-ledger-statements.test.ts`, `tests/neon-credit-ledger-store.live.test.ts`, `tests/credit-ledger-concurrency.live.test.ts`, `tests/credit-ledger-store.application-role.test.ts`, `tests/support/plant-credit-grant.ts` | §12.1 T1, T2, T11 a, b, e, f; §12.2 D9, D10, D13, D14, D17; §12.4 W2-2 to W2-4, W2-6, W2-10 to W2-13, W2-19; §12.8; W2-A's files; `scoped-executor.ts:104-219`; `repeat-policy.ts`; `daily-allowance-statements.ts`, `neon-daily-allowance-store.ts`; `tests/daily-allowance-concurrency.live.test.ts`, `tests/daily-allowance-store.application-role.test.ts`, `tests/support/plant-premium-pass.ts`; ADR 0197's notes of 2026-12-11 (S0.4, S0.7) and 2026-12-15 (W8b); ADR 0145, 0149; ADR 0006, 0151 | Full + security | W2-B; the owner's yes for D17's database |
| **W2-D Intent and event tables** | (1) `<n+2>_create_payment_intents.sql` and `<n+3>_create_provider_events.sql` (D16), attended, with the file tests; (2) both in every T8 registry; (3) the privilege test's exact sets for both and nothing for `app_provisioning`; (4) the runbook section's intent and event rows completed; (5) `INTENT_STATUSES` and `isAllowedIntentTransition` (D12), with the text test that the status check lists exactly them | the two SQL files, `attended-migrations.ts`, the grants runbook, `m18-break-glass.md`; `packages/configurator-domain/src/billing/payment-intent-status.ts` (new), `billing/index.ts`. **Over five, declared:** item (5) is reviewed as its own unit in a mini-review before items (1) to (4) are dispatched to QA | §12.1 T3 to T5, T8, T11 g; §12.2 D12, D15 to D17; §12.4 W2-1, W2-14, W2-15, W2-20; W2-B's files and reading; `src/billing/payment-gateway.ts` (`PAYMENT_STATUSES`); ADR 0200 d2, d3 | Full + security | W2-C, its falsifiers green |
| **W2-E Intents, events and settlement** | (1) intent statements and their store methods: `createPendingIntent` (keyed by `order_ref`), `attachProviderPaymentId` (set when null, the same id a no-op, a different one refused), `findIntent` by `order_ref`, the transition (D12); (2) `settleProviderEvent` and its builders (D11), exported for W4; (3) the port `PaymentIntentStore`, `NeonPaymentIntentStore`, and the fake over `FakeBillingTables`; (4) the intent contract suite on the fake and on Neon, two organizations included; (5) the live cases W2-7, W2-8, W2-10 (grant arm), W2-16 and planning in the privilege test | `packages/persistence/src/payment-intent-statements.ts`, `payment-intent-store.ts`, `neon-payment-intent-store.ts`, `fake-payment-intent-store.ts` (new), `index.ts`. Paired: `tests/payment-intent-statements.test.ts`, `tests/support/payment-intent-contract.ts`, `tests/fake-payment-intent-store.test.ts`, `tests/neon-payment-intent-store.live.test.ts`, `tests/settle-provider-event.live.test.ts` | §12.1 T11 c, d, h; §12.2 D11 to D14, D16; §12.4 W2-7, W2-8, W2-10, W2-15 to W2-17, W2-19; §5.2 *The callback batch*; §5.4; W2-A's and W2-C's files; `src/billing/payment-gateway.ts`, `mock-callback.ts` (the dedupe key's shape); ADR 0200 d2 to d4; ADR 0197 d2, d10 | Full + security | W2-D |

**Reading lines.**

- **QA (each slice):** §2 *Must not happen*; §12.2 and the slice's §12.4 criteria; ADR 0200 and its notes of
  2026-12-31; `best-practices/engineering-conventions.md`, *Coverage an adversarial pass owes*; ADR 0006 and 0151; for
  W2-C to W2-E also `best-practices/environments-and-resources.md`, *Test-database isolation*, and ADR 0197's note of
  2026-12-15 (W8b: an owner-run green is not isolation evidence). QA runs the live cases as `app_m18` and plants D13's
  and D11's edge rows as the owner.
- **Logic reviewer:** §5.1 and §5.2 as amended; §12.1 T11; §12.2; §12.8; ADR 0200 d2 to d4 and its notes; ADR 0197 d2,
  d10 and its note of 2026-12-11 (W0); the slice's diff.
- **Clean-code reviewer:** `best-practices/engineering-conventions.md`; the slice's diff.
- **Security reviewer:** §12.2 D11, D15, D17, D18; ADR 0197 d2, d8, d10 and its note of 2026-12-15; ADR 0201 d2, d5;
  ADR 0203; ADR 0204; `best-practices/environments-and-resources.md` (rule 1 and *Test-database isolation*); the
  runbook section the slice writes; the slice's diff. The questions to answer: can `app_designs` update or delete a
  ledger row, or move a key column of any of the four; does any role but `app_designs` hold a privilege on them; can a
  client-chosen string become a grant or reversal key; can an event grant credits, or to an account, other than its
  intent's; can a statement name an organization other than the executor's; does any refusal or log carry a value.

### 12.4 Acceptance criteria (replace §7 W2)

Live cases run as `app_m18` on D17's database; "fake" means the shared contract suite on the fake.

- **W2-1 (born scoped, append-only).** A catalogue query shows, for each of the four tables, `organization_id bigint
  not null` with no default, a foreign key to `organizations` and none to `accounts`, row security enabled and forced,
  exactly one policy `organization_isolation` with ADR 0197 d2's expression, and every check of D16 by name. Each file
  is in `ATTENDED_MIGRATIONS`; its header says it is not in the nightly export and is applied before the code that reads
  it.
- **W2-2 (one row, one outcome).** Each ledger statement returns exactly one row whose outcome belongs to its closed set
  (D9, D10). A reply of no row, two rows or an unknown outcome is a `CreditLedgerStoreError`. A driver double answering
  `raced` and then a re-read with no entry makes the store throw: no method answers `appended` or a replay when no
  identical entry exists under the key.
- **W2-3 (the last credit, live).** With a balance of 1, two concurrent spends of 1 under different keys give exactly
  one `appended` and one `INSUFFICIENT_CREDIT`, a balance of 0 and one spend row. Fifty repetitions, no failure.
- **W2-4 (same key, live).** With a balance **exactly 1**, two concurrent spends of 1 under one key give one `appended`
  and one replay, **never `INSUFFICIENT_CREDIT` or a conflict**, one row and a balance of 0; fifty repetitions. With a
  balance of 2 (the `raced` path), one row and a balance of 1. The same key with a different amount or kind:
  `IDEMPOTENCY_CONFLICT`. The same key with a different `effect_ref`: a replay that answers the **stored** `effect_ref`,
  since `effect_ref` is not part of an entry's identity (`isSameCreditEntry`).
- **W2-5** is retired (§12.1 T2); W2-14 carries its intent.
- **W2-6 (consistency).** After any seeded sequence of grants, spends and reversals (fast-check on the fake; 200
  operations live, concurrent pairs included), every account's balance equals grants − spends − reversals of its
  entries, and an account has a balance row exactly when it has an entry.
- **W2-7 (two organizations).** On the fake and live, A's entries, balances, intents and events are invisible to B's
  stores. A dedupe key under A makes B's insert of the same `(provider, dedupe_key)` record nothing. A provider payment
  id A's intent holds makes B's attach answer `payment-id-taken`.
- **W2-8 (first grants, live).** For an account with no balance row, ten concurrent settles of ten distinct succeeded
  intents leave one balance row equal to their sum and ten grant entries.
- **W2-9 (key namespaces, property).** No client suffix yields a key starting `grant:` or `reversal:`; `spend:mint:`,
  `spend:copy:` and `spend:pass:` keys of one suffix differ; a composed key either passes `isValidIdempotencyKey` or the
  composer throws its named error, never a truncated or rewritten key. Every provider payment id that D16's column
  check accepts, with every provider name it accepts, composes a valid grant key and a valid reversal key (property up
  to the bounds: a 40-character provider and a 150-character id).
- **W2-10 (overflow, live).** *Reversal arm (W2-C):* with a balance planted at −9,007,199,254,740,990 and a planted
  grant, a reversal of 2 answers `BALANCE_OUT_OF_RANGE` and appends no entry. *Grant arm (W2-E):* with a balance planted
  at 9,007,199,254,740,990, settling a grant of 2 answers `BALANCE_OUT_OF_RANGE`; afterwards there is no new ledger
  entry, the intent is unchanged and no event row exists (the batch rolled back).
- **W2-11 (`int8`, property).** The reader accepts exactly the decimal texts of safe integers. `"9007199254740993"`,
  `"1e3"`, `" 1"`, `"01"`, `"-0"`, `""` and a number value are store errors.
- **W2-12 (no balance row).** A spend for an account with no balance row returns one row, `insufficient` with a balance
  of 0, and writes nothing.
- **W2-13 (reversals, live).** `UNKNOWN_GRANT` for a key that names nothing or a spend; `ALREADY_REVERSED` for a second
  reversal under a new key, sequentially and concurrently (the concurrent loser answers `ALREADY_REVERSED`, never a
  store error); `REVERSAL_EXCEEDS_GRANT` above the grant; the exact grant appends. Only a reversal takes a balance below
  zero, and a spend in debt is `INSUFFICIENT_CREDIT`.
- **W2-14 (grants and planning).** Guarded by each table's existence, the privilege test asserts D15's exact sets, no
  grant to `PUBLIC` or with grant option, and, where `app_provisioning` exists, no privilege for it on any of the four.
  Every W2 statement builder is planned with plain `explain` as the role under the probe organization; a grant removed
  turns its case red with `42501`, naming the statement.
- **W2-15 (intent transitions).** `isAllowedIntentTransition` is true for exactly D12's pairs (all 25 pairs
  enumerated); the status check's list equals `INTENT_STATUSES` (text test); live, the transition changes a row for
  exactly the allowed pairs.
- **W2-16 (settlement).** On the fake and live: one `succeeded` event settled 1, 2 and 10 times, sequentially and
  concurrently, gives one grant entry, one balance change and an intent `succeeded`, and every call but one answers
  `already-settled`. A `declined` after `succeeded` changes nothing (`transition-refused`). Different money leaves the
  intent `pending` with no grant (`money-mismatch`). An unknown `order_ref` writes only the event row (`no-intent`). A
  null stored provider payment id is set by the event; a different stored one refuses (`payment-id-mismatch`) with
  nothing changed. A provider payment id outside D16's shape is refused before anything is written. A `refunded` event
  for an intent still `pending` sets `refunded` with no ledger entry (`recorded`), and a `succeeded` event after it is
  `transition-refused` and grants nothing. `refunded` after `succeeded` appends one reversal of the whole grant and sets
  `refunded`; again,
  nothing more. Each answer is a named outcome, never a bare success.
- **W2-17 (grants only from the intent).** The only exported grant builder accepts no credit count and no account (a
  type test with `@ts-expect-error`), and a text census finds `'grant'` inserted by no other statement in
  `packages/persistence/src`.
- **W2-18 (nothing reaches the tables yet).** A census in `apps/web/tests/` fails if any file under `apps/web/src`
  imports a W2 export; W3b narrows it deliberately, naming its routes. The coordinator checks that the W2 diffs touch no
  `apps/web/src` file, no `.env*` file and no `vercel.json` (`rtk proxy git diff --stat`).
- **W2-19 (a repeat moves nothing twice).** A driver double that commits and then fails transiently makes the executor
  send again; the store answers a replay (spend) or `already-settled` (settle), with the balance moved once. Live, the
  S0.7 shape once for each.
- **W2-20 (registries).** The four tables are in every T8 registry; the application-role isolation suite covers them;
  test-organization cleanup removes their rows; the break-glass `expected_later` list names them, and its test reads
  them from the files.

### 12.5 Verification

Per slice: the paired suites run by QA and re-run by the coordinator with `rtk proxy`; `pnpm typecheck`, `pnpm lint`,
`pnpm format:check`, `pnpm gate:boundary`; for W2-B to W2-E the persistence suite on D17's database as `app_m18`, the
allowlist change named in the diff. **Sabotage pairs (R6)**, each must turn its criterion red: drop D9's re-read after
`insufficient` (W2-4 at balance 1); drop the balance predicate from the spend (W2-3); leave the locking CTE unreferenced
(W2-3); make the reversal's conflict targeted (W2-13's concurrent case becomes a store error); drop D10's re-read of
`reverses_key` (W2-13's concurrent loser answers a store error); send the grant's entry and its balance upsert as two
statements (W2-16, a replay credits twice); refuse `pending → refunded` (W2-16's refund-first case grants); drop the money
predicate from the transition (W2-16, `money-mismatch`); drop the dedupe insert (W2-16 stays green on the grant key
alone) and then the grant key's conflict as well (W2-16 red); drop the named balance check (W2-10); read `int8` with
`Number` (W2-11); pass credits into the grant (W2-17); use `RepeatableRead` (W2-3 or W2-4 raises). **Stop rule:** a red
falsifier in W2-C or W2-E stops W2 and returns it here, with nothing pushed; the alternative is ADR 0200's alternative
5. At W2's pull request: `pnpm ci:local` and GitHub's run of the merge candidate, then D18's order.

*Note 2026-12-31 (W2-A close):* the sabotage pairs "make the reversal's conflict targeted" and "drop D10's re-read of
`reverses_key`" are not expected to go red through `reverse()`, because reversal keys are derived from the grant key
(§12.8) [inference until W2-C runs them]. W2-C must exercise them with rows planted through a `plantReversal` hook.

### 12.6 Handed on

**To W3b.** The checkout calls `createPendingIntent` before `startCheckout` and attaches the returned id after; the
callback calls `settleProviderEvent` with the verified event and maps each named outcome to a response (an unknown
`order_ref` answers `200`, §5.4); the return page reads the intent and never settles. W3b's merge needs the four tables
and D15's grants on preview and production first (D18). The callbacks still need a reachable organization-1 host,
which is gated (STATUS §1; M20 E5).

**To W4.** The job runs through `openJobScopedExecutor` (ADR 0197 note of 2026-12-14, D1), iterates every consumer
organization of any status (a suspended one's money must still settle, as the prune iterates every status), writes
lines that carry `organizationId`, reuses D11's transition and grant builders without the dedupe (a `pending` intent
read as `refunded` moves to `refunded` with no entry, D12), and compares balances
with ledger sums in SQL, read as `int8` text. Its route is a cron path (host check exempt, `CRON_SECRET`), and its
schedule in `apps/web/vercel.json` is a reader: it merges only after the tables and grants are in place (ADR 0204's
invariant). Backlog 306 still applies.

**To W5, beside §5.7:**

- **The pass table holds `SELECT` only.** W5 brings `INSERT` and `UPDATE` on `account_premium_passes`, with no
  migration, and changes the exact-grant case at `application-role-privileges.test.ts:2084-2115` in the same commit; the
  grant is applied on both environments before W5's merge.
- **The allowance serves the mint and the copy.** `spendConsumerNewKitchen` (`request-entitlements.ts:111`) is called by
  the mint (`consumer-mint.ts:56`) and by the copy (`kitchen-mutations.ts:133`). W5-1 and W5-2 cover both, under
  `spend:mint:` and `spend:copy:` (W2-A's purposes).
- **No attempt key exists at HEAD.** `mintStatements` (`configuration-statements.ts:38`) keys a repeat by the
  server-drawn id, and the allowance is spent in its own transaction before the mint. W5 adds a client attempt key to
  the mint and the copy and looks it up **before** spending the allowance or a credit; otherwise a replay burns a free
  unit or a credit. The credit spend is tried only after the allowance answers `refused`, inside the mint's own
  statement list, through W2-C's exported spend builder.
- **Prices.** ADR 0197's amendment of 2026-12-27 says consumer pages show no price. The architect's reading **[rec]**:
  it covers furniture prices; a credit balance is a count, not money, and may be shown; a pack's amount is the
  platform's own fee and is shown only on W3b's checkout surface, which production does not serve while payments are
  off (Q11). It gates W3b's and W5's screens, not W2. *Replaced in part 2027-01-01 (§13.2 D28): no amount is shown to a
  consumer anywhere, the checkout included; a count of credits may be.*

### 12.7 For the owner (nothing here blocks W2-A)

| # | Question | Recommendation (the plan proceeds on it) |
| --- | --- | --- |
| Q8 | Must the ledger and payment tables be in a backup before real money | **Yes, before a real provider takes money; not during L5**, where credits come from the mock (D19). A backlog item, gating the real-provider milestone |
| Q9 | May M22 use `lemn_conf_m21_test` for W2's live cases | **Yes**: on M22's branch allowlist only, M20's then W2's files applied there, D15's grants mirrored to `app_m18` by the coordinator (D17). Needs the owner's yes, as M21's database did |
| Q10 | May W2's database part merge on its own, before the rest of M22 | **Yes, in ADR 0203's order extended to the stores (D18)**: merge, then the owner applies and grants on preview then production; no `apps/web` code reads the tables until W3b |
| Q11 | Do consumer pages that must show no price (ADR 0197, 2026-12-27) forbid showing credit balances and pack amounts | **No for balances, which are counts; pack amounts appear only on the checkout**, and production serves none while payments are off (§12.6). *2027-01-01: pack amounts appear nowhere (§13.2 D28)* |
| Q12 | Are provider events and ledger rows ever pruned | **Not in L5** (no `DELETE` granted, D19); retention is decided with the accountant (Q7, OD-1) |

Also open: D9 to D19 (all [rec]; D17's "numbers after M20 W4" is the coordinator's brief) and ADR 0200, still
Proposed. **Owner steps W2 will need:** the yes for Q9, and after D18's merge the apply and grants on preview, then on
production, from the runbook section W2-B and W2-D write.

### 12.8 Coordinator rulings during W2-A

Ruled after W2-A's adversarial QA and reviews. They narrow D9, D10, W2-4 and W2-13 where named; the text above is
kept as written.

- **2026-12-31:** a spend is judged on the **balance row**, not on the sum of the entries, by the fake as by the
  database statement. A key the ledger already holds is judged first (replay or conflict), then the balance row. A
  reversal is still judged with `judgeCreditEntry` in the fake. The shared contract suite holds both stores to it with
  planted rows. This narrows D9's *"the fake judges with `judgeCreditEntry` over its full in-memory ledger"*.
- **2026-12-31:** a **spend** key that begins `grant:` or `reversal:` (the prefixes the composers use) is refused as
  `INVALID_IDEMPOTENCY_KEY` by both stores, before the database is asked and before the credits are judged, so a spend
  can never absorb a later grant. The one shared check is `refusalOfMalformedSpend` over the domain's
  `isGrantOrReversalKey`; W2-C's Neon store calls it. This narrows D9's input check, and W2-4: a spend under a grant's
  key answers `INVALID_IDEMPOTENCY_KEY`, not `IDEMPOTENCY_CONFLICT`. Reversal keys are not judged by this rule.
  *Superseded the same day by the next two items: the deny-list and `isGrantOrReversalKey` are gone.*
- **2026-12-31, after the reviews:** a **spend** key is accepted only as `spend:<purpose>:<non-empty>`, the purpose one
  of `SPEND_PURPOSES` (`isSpendKey`). Anything else is `INVALID_IDEMPOTENCY_KEY`.
- **2026-12-31, after the reviews:** a **reversal** key is derived from the grant it reverses: `reversesKey` begins
  `grant:` and `idempotencyKey` is `reversal:` followed by the rest of it (`isReversalKeyFor`). Anything else is
  `INVALID_IDEMPOTENCY_KEY`. Both stores run the shared checks, `refusalOfMalformedSpend` and
  `refusalOfMalformedReversal`, and W2-C's exported spend builder runs the first.
- **What the two rules above change** (consequences, not separate rulings):
  - **W2-4:** no store writes one key for two kinds, so a repeat under another kind is `INVALID_IDEMPOTENCY_KEY`;
    `IDEMPOTENCY_CONFLICT` for another kind remains only over a row no store writes.
  - **W2-13 and D10:** a reversal naming a spend or another reversal, and a second reversal of one grant under another
    key, are `INVALID_IDEMPOTENCY_KEY`. Two concurrent reversals of one grant share one key, so the loser is a replay,
    or `IDEMPOTENCY_CONFLICT` when the amount differs. `ALREADY_REVERSED` and the partial unique index remain as a
    backstop against a row no store writes; the contract plants one.
  - **§12.5:** the two pairs that rest on two reversals of one grant under different keys, a targeted conflict and no
    re-read of `reverses_key`, are not expected to turn red through `reverse()` [inf; falsified by running them in
    W2-C].
- **2026-12-31, after the reviews:** `FakeBillingTables.append` throws for a key the account already holds and for a
  second reversal of one grant, so a fake that writes without judging cannot pass. W2-E's fake checks before it appends.

### 12.9 W2-A result (2026-12-31)

W2-A (the credit ledger contract, keys and fake) is **built and committed** on `claude/m22-w2a-ledger-contract`
(last commit `3bb845c7`), **not pushed and not merged**. W2-B to W2-E wait for M20's migration 0063 on `main`.
Reviews done: logic, security and clean-code, no blocker; the findings were fixed. Reported passing by the
implementer and coordinator (not re-run here): domain billing 488 tests, and the W2-A persistence files 161 tests.
**Not run:** the full persistence suite and the live (database) suites. Deviations: §12.8's rulings and the §12.5
note above.

### 12.10 W2-B result (2027-01-01)

**Q9 is answered.** The owner, 2027-01-01: *"just continue based on recomendations of the advisor, dont' block on my
decissions"*, after Q9 had been put to them with its scope. Read by the coordinator as a yes for `lemn_conf_m21_test`
within D17, and not for a push, a merge, preview, production, a delete or an environment variable.

W2-B is built on `claude/m22-w2b-ledger-tables`, not pushed. Adversarial QA was green; the logic, security and clean-code
reviews found no blocker and their findings were fixed. The SQL of `0064` and `0065` did not change after the reviews.

**Run by the coordinator on `lemn_conf_m21_test`:** `0063` to `0065` applied by the runner (ledger 62 to 65); D15's grants
for the two tables given to `app_m18` and read back. As the owner, six live files: 146 passed. As `app_m18`, the
privilege, row-isolation and foreign-key application-role files: 253 passed, 1 failed. The failure is `0063`'s own column
grant, which was not given to `app_m18` there (outside D17's scope).

**Not run:** the full persistence suite (§12.5 asks for it per slice; it is left to the pull request's CI), and the
runbook's SQL.

**Not added:** the security review's optional check tying a key's prefix to its kind. The contract suite plants rows it
would refuse, and `0064` is frozen now that it has been applied.


### 12.11 W2-C result (2027-01-01)

W2-C (the ledger statements, `NeonCreditLedgerStore` and the live falsifiers) is built on
`claude/m22-w2b-ledger-tables`, not pushed. Reviews found no blocker (reported by the coordinator).

**Departure from D10 (2027-01-01, accepted at logic review).** D10 says that the answer to a reversal sent again after
`unknown_grant` is final. The store departs from that in one case: when the reversal sent again answers `raced`, the
store reads again, its own key and the grant's reversals, as after a first `raced`, and answers a store error only if
that read settles nothing. A second `unknown_grant` is still a store error.

**For W5** (beside §5.6, §5.7 and §12.6):

- The spend statement's `insufficient` and `raced` are not final. Read the key again with `creditEntryStatement`, in a
  new statement.
- Judge that row as the store does: extract the row readers from `neon-credit-ledger-store.ts`, do not copy them.
- Validate the input before the executor call.
- Draw the design id once, send it as the spend's `effectRef`, and guard the design insert on the key **and**
  `effect_ref`. Answer a replay from the stored `effect_ref`.
- The premium pass needs a fragment form of the spend, or a dedicated statement: the finished builder cannot be used
  there, because the pass is extended in the same statement as its spend (§5.6).
- `readLedger` needs a limit before any route exposes it.
- Routes take `accountId` from the session, and never expose `reverse()` to customers.

**For W2-E:**

- The refund statement locks the balance row first, and its entry insert selects from that lock. Without that it can
  deadlock with `reverse()`.
- Add a held-lock case of a refund settlement against `reverse()`.
- A held partial reversal of another amount under the same key needs a named outcome of its own: not `reversed` and not
  `already-settled`.

**Running mutants.** `best-practices/engineering-conventions.md`, *A mutant of a destructive statement never touches a
database* (ADR 0155), conflicts with §12.5's live sabotage pairs. W2-C had already run its live pairs against
`lemn_conf_m21_test` as `app_m18`, on test organizations, when the conflict was raised; some of them changed statements
that update rows. **W2-E runs such mutants offline only**, against a driver double.

### 12.12 W2-D result and rules for W2-E (2027-01-01)

W2-D (`payment_intents`, `provider_events`, their grants and registries, and D12's status type) is built on
`claude/m22-w2b-ledger-tables`, not pushed. Adversarial QA is committed with it. The reviews found no blocker (reported
by the coordinator), and `0066` and `0067` do not change after them.

**Not run by the implementer:** any live or application-role suite, and the runbook's SQL. The implementer applied
`0066` and `0067` to no database and granted nothing. The runbook section stays **Not ready to run** until W2-E names
its planning cases in step 4. **Still owed:** W2-15's live half (the transition changes a row for exactly the allowed
pairs).

**Rules for W2-E.** They add to D11 and D16 and, where named, correct them. None of this is built yet.

- **The provider is compared.** The transition **and** the grant require the event's provider to equal the intent's, as
  they do the money and the payment id. A difference changes nothing and has its own named outcome,
  `provider-mismatch`, with a contract case. This adds to D11's conditions and to its list of outcomes.
- **Nothing is gated on the dedupe insert.** Neither the transition nor the grant waits for statement (1) to return a
  row. The event key is global (`provider_events_pkey` on `(provider, dedupe_key)`), and an event is recorded even when
  it moves nothing, so a recorded key says only that the key was seen, not that the event settled. This narrows D11's
  *"the store tells what this call did from the rows of (1) and (3)"*: row (1) alone never answers `already-settled`.
  Two cases hold it:
  - the same event settled under organization B (which answers `no-intent` and records it) and then under A still
    grants A;
  - an event that was refused and is delivered again is judged again.
- **A repeat of a refusal is the same refusal.** A repeated `no-intent` or `money-mismatch` answers that again, never
  `already-settled`. W2-16's *"every call but one answers `already-settled`"* is about an event that did settle.
- **Not ruled yet:** what a repeated `declined` answers, or a repeated `refunded` of an intent that went
  `pending → refunded`. No ledger entry shows that either was handled, and the transition alone would answer
  `transition-refused`. The coordinator rules on it before W2-E writes its contract cases.
- **The payment id is guarded in the statement.** Every `UPDATE` that touches `provider_payment_id` carries
  `provider_payment_id is null or provider_payment_id = <id>` in its own `where`, so the database decides and no earlier
  read does. The column grant lets a stored id be changed, so nothing else stops it. Two cases hold it: two concurrent
  attaches of different ids, and an attach of a second id on a `succeeded` intent.
- **A payment id another intent holds** raises `23505` on `payment_intents_provider_payment_id_is_unique`; that name is
  what maps to `payment-id-taken` (D11).
- **The refund reversal selects from the ledger's grant entry**, so its account and credits are what was granted, and
  with no grant entry nothing is reversed. It still locks the balance row first (§12.11).
- **Shapes are checked before sending.** The event's `dedupeKey` and `providerPaymentId` are validated against the
  column shapes of D16 (`^[!-~]{1,255}$` and `^[A-Za-z0-9:_-]{1,150}$`) before the batch. A check violation inside the
  batch would roll all of it back and reach the caller as a store error.
- **Statuses.** The source states in the SQL transition are derived from `isAllowedIntentTransition`, or all 25 pairs
  are tested against the statement. A row's `status` is narrowed to `IntentStatus` when it is read; any other text is a
  store error.

**For W3b** (beside §12.6):

- Draw **21-character** order references: the column requires that shape, while the domain's `assertValidOrderRef` only
  requires a non-empty string.
- Rate-limit the checkout.
- Take `accountId` from the session, never from the request.
- Settle only after the event's signature has been verified.
- Do not log the message of `UnknownPaymentError` or `DuplicatePaymentIdError` raw: it carries the payment id as it
  was given.

**For W4** (beside §5.5):

- Give abandoned `pending` intents an age limit or a back-off, so that the job does not read them forever.
- Give old intents that hold no payment id a rule of their own: `fetchPayment` cannot read them.
- Add no index yet for the scan of pending intents.

**Before a real provider takes money:**

- The two global keys, `(provider, provider_payment_id)` and `(provider, dedupe_key)`, assume **one platform-held
  merchant account per provider name**. Accounts held by organizations could repeat an id between them.
- `provider_events` stores no `order_ref` and no payment id, so a row alone does not say which payment it was about.

**Decided, not added:** a check forbidding a `succeeded` or `refunded` intent with a null `provider_payment_id`. The
database accepts such a row; the code is what keeps it from being written.

### 12.13 W2-D on the test database, and a ruling before W2-E (2027-01-01)

**Run by the coordinator on `lemn_conf_m21_test`:** `0066` and `0067` applied by the runner (ledger 65 to 67) and D15's
grants for both given to `app_m18`, read back. As the owner, ten live files: 347 passed. As `app_m18`, the privilege,
row-isolation, foreign-key and ledger application-role files: 384 passed, 1 failed (`0063`'s own column grant, §12.10).

**Ruling [rec] on §12.12's open question (a repeated reading).** The answer comes from the intent's state, never from
the dedupe row: when the event's organization, provider, provider payment id and money match the intent and the intent
already holds the status the event reports (`succeeded`, `declined` or `refunded`), the outcome is `already-settled` and
nothing is written to the intent or the ledger. A `pending` reading of a `pending` intent stays `recorded`. Any other
pair that `isAllowedIntentTransition` refuses stays `transition-refused`.

### 12.14 W2-E after adversarial QA (2027-01-01)

**Rulings (coordinator).**

- **A `declined` repeat on an intent with no stored payment id is `already-settled`.** There is no id to compare, and a
  `declined` reading grants nothing. A stored id that differs is still `payment-id-mismatch`.
- **Text that cannot be sent is an unknown order reference.** An order reference holding a NUL or a surrogate without its
  pair is answered `undefined` by `findIntent` and `no-intent` by `attachProviderPaymentId`, `transition` and
  `settleProviderEvent`, before any SQL, so no event is recorded. Before this, the settlement answered a NUL
  `invalid-event`. The other caller-supplied strings are refused by their column shapes.

**For W3b and W4** (beside §12.6):

- `declined` and `unknown` have no allowed moves (D12), so a later `succeeded` event on such an intent answers
  `transition-refused` and grants nothing. Recovery for `unknown` is the manual step of §5.5.
- **W3b** alerts on any `succeeded` event that ends in anything but `granted` or `already-settled`, and on any
  `refunded` event that ends in anything but `reversed`, `recorded` or `already-settled`. It reads the intent's status
  to tell a `succeeded` event redelivered after a refund from a paid payment nothing was granted for. A thrown store
  error stays a non-2xx answer.
- **W3b's** return page compares `intent.accountId` with the session's account and answers a mismatch exactly as an
  unknown reference, with a test.
- **W4** adds a store method that settles a reading, inside the persistence package. It does not copy `judgeSettlement`.
- No production caller of `reverse()` may reverse part of a payment's grant: the one-reversal index leaves the rest
  unrecoverable.

**Change to D11.** The settlement builders are not exported from the package root. D11's *"W2 exports them"* for W4 is
replaced by the store method above.

**Outcome names beyond D11's list** (`provider-mismatch` is §12.12's): `invalid-event`, `invalid-payment-id`,
`order-ref-conflict`, `partial-reversal-held`. Mismatches are judged in this order: provider, payment id, money.
`partial-reversal-held` is an exception to §12.13: a repeated `refunded` reading over a partial reversal keeps that name
instead of `already-settled`.

**Open before a real adapter.**

- Whether `ProviderEvent.money` on a refund is the original payment or the refunded amount.
- `declined` and `unknown` being terminal.
- A `pending` event's payment id is discarded (W4).

**Application-role runs** on `lemn_conf_m21_test` as `app_m18`:

| File | On `6132c772` | On `18877c62` |
|---|---|---|
| `qa-m22-w2e-payment-settlement.application-role.test.ts` | 42 passed | 35 passed |
| `payment-intent-store.application-role.test.ts` | 92 passed | 92 passed |

The QA file lost its block on unsendable order references, which repeated the contract's cases. Before it went, fourteen
faults were planted one at a time in the fake (`findIntent`, attach, move, each with a NUL and a lone surrogate, and the
settlement with a lone surrogate; each throwing or answering wrongly): every one turned a case of the block and a case of
the contract red.

## 13. Amendment 2027-01-01 — W3b planned at HEAD

Read against `4ffe7166` on branch `claude/m22-w3b-plan`: `origin/main` at `8cd53f3e` (which holds `0063`) plus W2, built
and reviewed but not pushed. Nothing of W3b exists, so §13.1 lists **plan defects and contract gaps**, not
implementation defects. Rulings marked **[rec]** are the architect's under the owner's delegation of 2026-12-31 and
2027-01-01; the owner may overturn them. **[brief]** is the coordinator's dispatch. No test was run, no database was
read and no variable was set for this section.

**Goal.** In a consumer organization, a signed-in client starts a checkout for a pack; the mock's page completes it; a
signed callback settles it; the credits are granted once. While payments are off, which is everywhere today, every
address of W3b answers `404`, whatever the method.

### 13.1 What was stale, or missing

- **U1. Setting the two variables on Preview would show nothing.** Without `TRUSTED_HOST_SOURCE`, every host resolves to
  the fallback organization, Lemnaria [src: `organization-of-request.ts`, `hostOf`; `0036:45`], which is a manufacturer,
  and W3b answers consumers only. The hosts runbook adds that Preview deployments *"cannot be mapped, so they keep the
  fallback"* [doc: `mapping-an-organizations-hosts.md:12`]. §11.7 and §11.9 did not see this. It blocks the trial on
  Preview, not W3b's merge (§13.6, Q13).
- **U2. §12.6 and Q11 would show a pack's amount on the checkout.** The brief restates the owner's ruling as *no prices
  shown to consumers*; ADR 0197's amendment of 2026-12-27 says the pages *"mention none"*. Replaced by D28.
- **U3. The mock cannot complete a checkout from another process.** `completeCheckout` reads an in-memory map and throws
  `UnknownPaymentError` (`mock-payment-gateway.ts`, `mock-payment-store.ts`) [src]. Fixed by D24.
- **U4. The hosted page's address is a constant** (`https://mock-payments.invalid/pay`), and `signCallback` is not
  exported by the billing index, while the census lets only the instance module name it [src]. D24 changes the domain.
- **U5. Routing needs a country and the application has none.** `routePayment` refuses anything but two capital letters,
  `*` included [src: `route-payment.ts`]; no server module reads a visitor's country. Fixed by D22.
- **U6. Organization 1 has no origin for an absolute return address.** `0057` seeds it with `uses_deployment_origin`
  false; `publicOriginOfCanonicalHost` needs a canonical host row and refuses every `.localhost` name [src]. A census also
  forbids building an address from the request (`qa-m18-w3-no-request-built-urls`). Fixed by D23.
- **U7. Account headers reach only `/{locale}/account/{page}`**, exactly three segments, for pages listed in `proxy.ts`
  (`isAccountPageIn`) [src]. A fourth segment would lose `no-store` and `noindex`. Fixed by D27.
- **U8. Nothing draws an order reference.** The column wants 21 characters of `[A-Za-z0-9_-]` (`0066:28`); `nanoid` is a
  dependency of the persistence package and not of `apps/web` [src]. Fixed by D21.
- **U9. W3b-4 forbids a limiter before the signature check.** *"No row written in any table"* includes
  `rate_limit_counters`. Fixed by D25.
- **U10. §11.6's test-only opt-in is not needed.** D2 permits the mock where `VERCEL_ENV` is absent and `NODE_ENV` is
  `development`, and M21 W7 already drove organization 1 on `next dev` through a mapped `platform.localhost`
  [src: `consumer-pdf.capture.ts:4-9`]. Fixed by D31.

**Earlier records swept:** ADR 0200 and its notes (kept; a note of today narrows d6), ADR 0197 d3, d6 and the amendment
of 2026-12-27 (kept; D28 applies it), ADR 0146 and 0155 (kept), ADR 0172 (its client capability is reused), ADR 0203 and
0204 (kept, D32). None says the opposite of a decision below.

### 13.2 Decisions

- **D20. One gate, in one order, on every route and page of W3b [rec].** (1) The organization, by host: an unmapped host
  is the framework's `404`, a suspended one `503`. (2) Its kind: anything but `consumer` is an empty `404`, **before the
  payment configuration is read**, so Lemnaria never meets a payment error. (3) `getPaymentConfiguration()`: off is the
  same `404`. A throw (refused mock, missing secret, invalid offer) is `503` on a route and the unavailable screen on a
  page, with one log line per organization and error name for the process. (4) Only then the body, the session, the
  limiter and the stores. *Alternative:* the account routes' order, body before organization (rejected: an address that
  is off would answer `403` or `415` and so show that it exists). **Every other method** of the three routes answers what
  `api/[...unmatched]` answers, always, by re-exporting its handlers as the sign-up routes do (`api/signup/submit/route.ts`):
  a named route would otherwise answer `405`. Of W3a's modules, W3b's code takes only `getPaymentConfiguration` (§11.8).
- **D21. Checkout [rec].** `POST /api/payments/checkout`, body `{ packId, locale }`, through `readGuardedBody` (same
  site, JSON, bounded). The session must hold `design.edit.own`, as the mint's does: a confirmed client; staff get `403`.
  Account from the session, credits and money from the configured pack, provider from the route; **any other body member
  is ignored**. The locale is judged against the platform's languages, then the organization's offer, as registration
  does. Then, in this order: the limiter (D30), `routePayment`, `createPendingIntent` under a fresh reference,
  `startCheckout`, `attachProviderPaymentId`. **The address is returned only after `attached`:** `201 { redirectUrl }`.
  After any other attach outcome, or a throw, the answer is `503` and the intent stays `pending`; the buyer never
  received the address, so cannot pay. The reference comes from a new `generateOrderRef()` in the persistence package,
  beside `generateAccountId`. Two clicks make two pending intents and no charge; a client key is not worth its column.
- **D22. The checkout's country is one server constant, `ZZ` [rec]** (ISO 3166 leaves it to users, so it names no
  country). It can match no real row and always takes `*`, the only row L5 has. Never a header, never a client field.
  **Debt:** a second routing row, or a provider bound to countries, first needs a real source for the country.
- **D23. Addresses [rec].** The return address handed to the mock is a same-origin path,
  `/{locale}/account/credits?order=<ref>`, so nothing is built from the request's host. **A real provider needs an
  absolute one,** from the organization's canonical host through `publicOriginOfCanonicalHost`; that is built with the
  first real adapter, and a checkout without it must then be refused before its intent. Recorded, not built.
- **D24. The mock is completed from the stored intent, not from memory [rec].** `MockPaymentProvider` gains
  `signCompletion(payment, result)`: stateless, it signs the body `completeCheckout` signs, for a payment id, order
  reference and money it is handed. `MockPaymentDependencies` gains an optional `hostedPageUrlOf(request)`; absent, the
  address stays today's. The instance supplies D27's mock page, with the request's own `orderRef` and the locale
  of its return address; a return address that is not in D23's form throws, so that checkout is a `503`. Nothing in `apps/web` calls `completeCheckout` or
  `scriptNextCharge` (§11.8's rule, met by not calling them). *Alternative:* a table for the mock's payments
  (rejected: a migration for a stand-in, and the intent already holds every field).
- **D25. Callback [rec].** `POST /api/payments/callback/[provider]`. After D20's gate, a `[provider]` other than the
  configured one is the same `404`. **No session, no cross-site check, no media-type check:** the signature is the
  authority. The body is read as text to 16 KiB (`413` beyond, `400` for a broken stream) and never re-serialised.
  `verify` runs **before any store or limiter is touched**; `ProviderEventRejectedError` is an empty `401`, no row, and
  one line per organization for the process, so a flood writes neither rows nor lines. No rate limit: a verified event
  must never be refused for volume. One function, `handleProviderEvent({ organization, provider, raw })`, does all of it
  after the body is read.
- **D26. What each outcome answers [rec].** A named outcome was judged, and a repeat would be judged the same, so it is
  `200`; the two that rolled the whole batch back are `503`, so that the provider keeps an event nothing here recorded.

  | `settleProviderEvent` | Status | Line |
  | --- | --- | --- |
  | `already-settled` | 200 | none |
  | `granted` | 200 | none; **alert** when the event is `refunded` |
  | `reversed`, `recorded` | 200 | none; **alert** when the event is `succeeded` |
  | `no-intent`, the three mismatches, `transition-refused`, `partial-reversal-held`, `invalid-event` | 200 | alert or warning, below |
  | `payment-id-taken`, `BALANCE_OUT_OF_RANGE` | 503 | alert |
  | a thrown `PaymentIntentStoreError`, or any other throw | 503 | alert |

  **Alert** is a `console.error` line with a fixed event name; the repository pages nobody, so the owner finds it in the
  log. §12.14's rule decides it: a `succeeded` event that ends in anything but `granted` or `already-settled`, or a
  `refunded` one in anything but `reversed`, `recorded` or `already-settled`. **One exception:** `succeeded` with
  `transition-refused` reads the intent, and `refunded` there is a warning (an old delivery after a refund); any other
  status, or a read that fails, stays an alert and the answer stays `200`. Every other event is a warning. **A line
  holds** the organization, provider, event status, outcome, the intent's status when read, and the order reference only
  when it has the 21-character shape: it is drawn by us, opens nothing (D27) and is the only handle a person has, since
  `provider_events` stores none. **Never** the payment id, money, account, body, signature or an error's message.
- **D27. Two pages and a completion route [rec].**
  - `/{locale}/account/credits?order=<ref>`, the return page. It reads the intent and shows one of: being confirmed
    (`pending`, and `unknown` in the same words), added with the number of credits, not completed, refunded. **It never
    settles, fetches or retries.**
  - `/{locale}/account/test-payment?order=<ref>`, the mock's page. It says that it is a test and takes no money, and
    offers *complete* and *decline*. Loading it changes nothing.
  - `POST /api/payments/mock/completion`, body `{ order, result }`, `result` `succeeded` or `declined`: guarded body,
    session, ownership, then `signCompletion` from the intent and `handleProviderEvent` **in process**; it never calls
    its own host, and it passes on the status that function answers. An intent no longer `pending` answers `200` and
    sends nothing.
  - **One ownership rule, one function.** Unknown, malformed or repeated `order`, another account's, and (for the mock's
    two) an intent of another provider or without a payment id, all answer the same `404`.
  - Both page names join `ACCOUNT_SIGNED_IN_PAGES` in `proxy.ts`. The gate of D20 runs before `readSignedInPage`, so an
    address that is off is a `404` and never a redirect to the login page.
- **D28. No amount and no currency reaches a consumer [brief; the owner's ruling, ADR 0197, 2026-12-27].** Not on a
  page, in a response body, in page data or in a message; only a count of credits. **This replaces** §12.6's *"a pack's
  amount … is shown only on W3b's checkout surface"* and Q11's second half. Amounts stay in the configuration, the intent
  and the signed event. A real provider's own page will show one: Q14, before any real adapter.
- **D29. No way in yet [rec].** No page links to the checkout and no pack list is shown; W5 brings the entry with the
  balance. A named interim (`WORKFLOW.md`, *Nothing ships mid-milestone*).
- **D30. Limit [rec].** A new policy `payment-checkout-by-account`, **10 an hour per account**, judged by
  `judgeAccountSubject` before the intent, failing closed (`503`). No migration: `rate_limit_counters` stores a hash and
  no policy name (`0007:20-29`). The completion route has no limit: it needs a session and an own pending intent, and it
  moves that intent once.
- **D31. Proof in a browser without a new flag [rec].** A Playwright config of its own, outside `pnpm test:e2e` and CI as
  the sign-up run is, on `next dev` with a secret made for the run, `PAYMENT_PROVIDER=mock`, `TRUSTED_HOST_SOURCE=host`
  and a planted `platform.localhost` row for organization 1. Separately, a **production build** proves the off and
  refused states (W3b-12). *Alternative:* an opt-in for `next start` (rejected: a second way to switch the mock on, for a
  run that does not need it).
- **D32. Merge order [brief; D18 and ADR 0204].** §13.6. W3b adds no migration, no grant and no cron schedule. **That
  payments are off would keep a premature merge from reaching the tables; it is not a reason to merge early.**

### 13.3 Work items: five dispatches

In order, each after the one before is committed. Paths without a package are under `apps/web/src/`. Tier **Full, security reviewer added** for all (money, a public
endpoint, customer data); W3b-E also gets a **visual** reviewer. **Forbidden in all five:** any migration or grant; any
`.env*` file, `vercel.json` or environment variable; a real provider; a link from an existing page to the checkout
(D29); any call to `reverse()`, `readLedger`, `completeCheckout` or `scriptNextCharge` from `apps/web/src`; a push before
§13.6 step 4.

| Slice | Items | Production files | Reading | Depends |
| --- | --- | --- | --- | --- |
| **W3b-A Foundations** | (1) `signCompletion` (D24); (2) the optional `hostedPageUrlOf`; (3) `generateOrderRef()`; (4) `getPaymentIntentStore(organization)`, one per organization; (5) the instance supplies the mock page's address (the four `startCheckout` calls in `payment-gateway-instance.test.ts` and `mock-signer.adversarial.test.ts` take a D23 address, no assertion weakened), and the censuses change as §13.4 W3b-11 says | `packages/configurator-domain/src/billing/mock-payment-gateway.ts`; `packages/persistence/src/generate-order-ref.ts` (new), `index.ts`; `apps/web/src/lib/server/payments/payment-intent-store-instance.ts` (new), `payment-gateway-instance.ts` | §13.1 U3, U4, U8; D23, D24; W3b-1, W3b-11; §11.2 D2 to D4, D7, D8; §11.8; `mock-callback.ts`, `mock-payment-store.ts`; `generate-account-id.ts`; `daily-allowance-store-instance.ts`, `store-per-organization.ts`; the two payment censuses; `module-state-census-entries.ts:576-592`; ADR 0200 d6 and its notes | W2 (built) |
| **W3b-B Callback** | (1) the gate (D20), for routes and pages; (2) `handleProviderEvent` and D26's table; (3) the payment log; (4) the callback route | `lib/server/payments/payment-surface.ts`, `handle-provider-event.ts`, `payment-log.ts`, `app/api/payments/callback/[provider]/route.ts` (all new) | D20, D25, D26; W3b-2 to W3b-5, W3b-10; §5.4; §12.12 *For W3b*, §12.13, §12.14; `payment-intent-store.ts` (the outcomes); `read-organization-or-refuse.ts`; `read-body-with-limit.ts`; `first-line-claim.ts`, `log-organization.ts`; `app/api/[...unmatched]/route.ts`, `app/api/signup/submit/route.ts` (the other methods); `tests/app/organization-census-allowlist.ts`; ADR 0146 B2, B3; ADR 0197 d6; ADR 0200 d2 to d4 | W3b-A |
| **W3b-C Checkout** | (1) `startPackCheckout` in D21's order; (2) its route; (3) the limiter policy and purpose (D30); (4) the event `payment-checkout` in the account log | `lib/server/payments/start-pack-checkout.ts`, `app/api/payments/checkout/route.ts` (new); `rate-limit/limit-policy.ts`, `rate-limit/judge-account-request.ts`, `account/account-log.ts` | D20 to D23, D28, D30; W3b-6, W3b-7, W3b-9, W3b-10; `app/api/account/kitchens/[id]/duplicate/route.ts` and `kitchen-mutations.ts` (the order to follow after the gate); `own-kitchen-session.ts`; `account-request.ts`; `register-account.ts` and `organization-presentation-of-request.ts` (the two locale judgements); `route-payment.ts`; ADR 0155 d5, d6; ADR 0172 d8 | W3b-B |
| **W3b-D Completion and the ownership rule** | (1) `readOwnPaymentIntent`, the one ownership rule; (2) `completeMockPayment`; (3) its route; (4) the event `payment-completion` in the account log, added with the code that writes it (the account-log census refuses an event nothing writes) | `lib/server/payments/read-own-payment-intent.ts`, `complete-mock-payment.ts`, `app/api/payments/mock/completion/route.ts` (all new); `account/account-log.ts` | D20, D24, D27; W3b-5, W3b-8 to W3b-10; §12.14 *For W3b and W4*; W3b-A's, W3b-B's and W3b-C's files; `own-kitchen-session.ts` | W3b-C |
| **W3b-E Pages and proof** | (1) the return page and its screen; (2) the mock's page and its screen; (3) their copy, Romanian and Russian; (4) `ACCOUNT_SIGNED_IN_PAGES`; (5) the journey (D31) and the production-build check | `app/[locale]/account/credits/page.tsx`, `account/test-payment/page.tsx`, two screens under `src/account/`, `i18n/content.ts`, `proxy.ts`, plus `ro.json` and `ru.json`. **Six code files, declared:** the pages are two thin shells over W3b-D's reader, and the coordinator does a mini-review of (1) before (2) | D20, D27 to D29, D31; W3b-8, W3b-9, W3b-12, W3b-13; `app/[locale]/account/kitchens/page.tsx`, `signed-in-page.ts`, `account/forbidden-screen.tsx` (the look to reuse: no new layout); `proxy.ts` `isAccountPageIn`; `tests/support/price-words.ts`; `playwright.w5-captures.config.ts`, `consumer-pdf.capture.ts:1-20`, `playwright.signup.config.ts`; `tests/e2e/support/staff-session.ts`; `best-practices/browser-and-visual-qa.md`; `engineering-conventions.md` on user-visible strings | W3b-D |

**Reading lines.**

- **QA (each slice):** §2 *Must not happen*; §13.2 and the slice's §13.4 criteria; ADR 0200 and its notes;
  `best-practices/engineering-conventions.md`, *Coverage an adversarial pass owes*; for W3b-E also
  `browser-and-visual-qa.md` and `environments-and-resources.md`, *Test-database isolation*.
- **Logic reviewer:** §5.2 *The callback batch*, §5.4; §12.12 to §12.14; §13.1, §13.2; ADR 0200 d2 to d4; ADR 0197 d6 and
  its amendment of 2026-12-27; the slice's diff.
- **Clean-code reviewer:** `best-practices/engineering-conventions.md`; the slice's diff.
- **Security reviewer:** D20, D21, D24 to D28, D30; §12.12 *For W3b*; ADR 0146; ADR 0155 d5; ADR 0172 d3, d8; ADR 0197
  d6; `cross-site-request.ts`; the slice's diff. Questions to answer: can any request be granted credits without a
  signature made by the server; can a client choose the credits, amount, account, provider or reference; can an
  account learn that another's order exists, by status, body, header or line; can an anonymous caller write a row or an
  unbounded number of lines; can organization 2 or an environment that is off reach a payment store; does any line or
  response hold a secret, a payment id or an amount.
- **Visual reviewer (W3b-E):** D27, D28; captures of every state of both pages at 390 × 844 and 1440 × 900, Romanian and
  Russian; `best-practices/browser-and-visual-qa.md`.

### 13.4 Acceptance criteria (replace §7 W3b)

Handlers are tested over `FakePaymentIntentStore` and a real mock provider with a random secret; *live* is W3b-12.

- **W3b-1 (the mock, stateless).** A completion signed by one provider instance verifies on **another** built with the
  same secret and never told of the payment; with another secret it is rejected. For one payment and result its body and
  dedupe key equal `completeCheckout`'s. It records nothing. Without `hostedPageUrlOf`, no W1 assertion changes.
  `generateOrderRef` gives 21 characters of `[A-Za-z0-9_-]`, 10,000 draws distinct.
- **W3b-2 (exactly once).** One signed `succeeded` event delivered 1, 2 and 10 times, in sequence and together: one grant,
  one balance change, the intent `succeeded`, `200` every time. A `declined` after it changes nothing.
- **W3b-3 (grants come from the intent).** Different money, a different payment id, an unknown reference and an event for
  another organization's intent each grant nothing, answer `200` and write exactly one line, an alert when the event is
  `succeeded`.
- **W3b-4 (rejection).** A missing or wrong signature, a body changed by one byte, and an unreadable signed body answer
  `401`; store and limiter doubles that fail on any call are not called; 1,000 rejections write one line. A body of
  16 KiB + 1 byte is `413` and never verified. A cross-site `Sec-Fetch-Site`, no cookie and `text/plain` do **not** stop
  a correctly signed event.
- **W3b-5 (every outcome, once).** A table test over **every** member of `SettlementOutcome`, for each of the four event
  statuses, asserts D26's status and line level; a new outcome fails to compile. A store that throws is `503`.
  `succeeded` with `transition-refused` is a warning only when the intent reads `refunded`, and an alert for `declined`,
  `unknown` and a read that throws.
- **W3b-6 (intent first).** A gateway double finds the `pending` intent already stored when `startCheckout` runs. A
  gateway that throws, and each attach outcome but `attached`, answer `503` with no address in the body, and the intent
  is still there, `pending`. A create that fails never reaches the gateway.
- **W3b-7 (nothing of the client's choosing).** A body that also names credits, money, an account, a provider, a
  reference or a country yields the intent that the plain body yields. A pack id that is not in the configured list
  (`placeholder-11` and `Placeholder-10` included), a missing member and an unoffered locale are `400`, with no intent. Anonymous is `401`; a staff account and an unconfirmed client
  are `403`; the 11th checkout in an hour is `429`; a limiter that cannot judge is `503`; in none is there an intent or a
  gateway call. With an exact `MD` row beside `*`, the checkout takes `*`.
- **W3b-8 (ownership).** For both pages and the completion route, another account's order, an unknown one, a malformed
  one, a repeated `order` parameter and none answer identically (status, body and headers), and no store method but
  `findIntent` is called. An intent of another provider, or with no payment id, is the same `404` on the mock's two.
- **W3b-9 (pages change nothing; completion once).** Loading either page 1 or 50 times calls no write, and no gateway
  method at all. *Complete* grants once and *decline* grants nothing; after either, both answer `200` and send nothing.
  Completion works when the process that started the checkout is gone (a fresh provider instance).
- **W3b-10 (off, refused, and organization 2).** With payments off, every W3b route and page answers `404`, for every
  method, for an anonymous caller, a client and a cross-site request alike, and no store, limiter, session or body is read. In the
  manufacturer organization the same holds **with the mock selected, and with it refused**: `getPaymentConfiguration` is
  not called. In the consumer organization a refused mock, a missing secret and an invalid offer are `503` on routes and
  the unavailable screen on pages, one line each, no variable's value in it.
- **W3b-11 (censuses, narrowed by name, none dropped).** `payment-boundary-census`: importers of the payments folder are
  exactly W3b's routes and pages; its file count and its environment readers are updated; the mock's builders, and now
  `signCompletion`, are named only where listed. `no-w2-export-in-web-source`: only the files under
  `lib/server/payments/` that need a W2 name, listed one by one; the ban on table names stays whole. The module-state
  entry for the instance is **judged again**, as it asks: nothing in `apps/web` reads the mock's memory back; the store
  map and the log's first-line set get entries of their own. The
  organization, log-organization, request-locale and route-order censuses and the policy tests list the new files, and
  `METHOD_ALLOWLIST` the methods that always answer `404`.
- **W3b-12 (live, run on purpose).** On D31's server: sign in, start a checkout by `fetch`, complete it, land on the
  return page. The database then holds one intent `succeeded`, one event, one grant and a balance equal to the pack's
  credits. Ten more copies of that signed event, sent together, are `200` and change nothing. On a **production build**
  with `VERCEL_ENV=production`: with no payment variable, every W3b address is `404` on both organizations' hosts; with
  `PAYMENT_PROVIDER=mock`, organization 1's three routes are `503` to a `POST` and its two pages show the unavailable
  screen, all of Lemnaria's stay `404`, and the other pages of both still serve.
- **W3b-13 (no price, no way in).** `priceWordsIn` finds nothing in any new key, in both languages; no W3b response, page
  or page data contains `amountMinor`, a currency code or a pack's figure other than its credits (QA plants an amount
  that appears nowhere else and searches for it). No file outside W3b names the checkout's address. Both pages carry
  `private, no-store` and `noindex`.

### 13.5 Verification

Per slice: the paired suites, run by QA and re-run by the coordinator with `rtk proxy`; `pnpm typecheck`, `pnpm lint`,
`pnpm format:check`, `pnpm gate:boundary`. **Sabotage pairs (R6)**, each must turn its criterion red: settle before
verifying (W3b-4); take the credits or the account from the body (W3b-7); return the address before the attach (W3b-6);
create the intent after `startCheckout` (W3b-6); settle from the return page (W3b-9); answer `403` for another account's
order (W3b-8); read the configuration before the organization's kind (W3b-10); complete through `completeCheckout`
(W3b-9, a fresh process); log every rejection (W3b-4); answer `200` to a store error (W3b-5); show the amount (W3b-13).
None of these touches a database: destructive mutants run offline only (ADR 0155, §12.11). W3b-12 needs the database of
Q15. Before the push: `pnpm ci:local`.

**Risks.**

- *A session cookie named `__Host-` on `http://platform.localhost`* works in Chromium [inf: browsers treat `.localhost`
  as secure; falsified by W3b-12's first run; the fallback is the sign-up run's https front].
- *A lost attach leaves a pending intent with no payment id.* No money can have moved (D21); W4's rule for intents
  without an id covers it (§12.12).
- *Nobody watches the log.* An alert is a line. Before a real provider, alerts must reach a person (§13.7).

### 13.6 Merge order and owner steps

Each step is complete before the next starts. Steps 1 to 3 are W2's and W3b cannot merge without them (D18, ADR 0204).

1. **Owner:** `0063` and its column grant, on preview then production, from `8cd53f3e` (the grants runbook's `0063`
   section). W2's section refuses to start at ledger 62.
2. **Owner's yes, then the coordinator:** W2 is pushed and merged as its own pull request. **W3b's branch holds W2's
   commits, so it is not pushed before this:** its CI would migrate the test databases ahead of every branch (§12.1 T7).
3. **Owner:** `0064` to `0067` and D15's grants, preview then production, applied **and read back** (the W2 section). The
   coordinator quotes both read-backs in W3b's pull request.
4. **Coordinator:** `origin/main` is merged into W3b's branch, `pnpm ci:local` and W3b-12 pass on the result, then the
   push, GitHub's run, **the owner's yes**, and the merge. Production is unchanged: no payment variable is set there.
5. **Owner, later and optional, Preview only, never Production:** (a) confirm which database Preview's `DATABASE_URL`
   reaches; it must be `lemn-conf-v2-preview`, at ledger 67 with the grants; (b) have a **stable** Preview host mapped to
   organization 1 and `TRUSTED_HOST_SOURCE=host` there, which backlog 388's gates govern; (c) add `PAYMENT_PROVIDER=mock`
   and `MOCK_PAYMENT_SIGNING_SECRET` (`openssl rand -hex 32`, a value of its own), add-only. **Without (b), (c) does
   nothing** (U1).

### 13.7 Handed on

- **To W4.** The mock's `fetchPayment` knows only its own process's payments, so on Preview a reconciliation in another
  instance meets `UnknownPaymentError`; W4 treats that as *not read*, never as declined, and logs no message of it
  (§12.12). A suspended organization's callbacks answer `503`, so its late payments are W4's to settle.
- **To W5.** The entry: a pack list showing credits only (D28), a client that posts to the checkout and follows
  `redirectUrl`, and the balance, which may share `/account/credits`; without `order` that page is a `404` until then.
- **Before a real provider** (beside §12.12 and §12.14): an absolute return address (D23); a country (D22); a
  timing-safe signature check over the body as received; alerts that reach a person; the amount (Q14); a count or a
  time window for the `rejected` line and the `unverifiable` line, each written once for the life of a process; a read
  deadline or a `maxDuration` for a body that stalls on the callback.
- **Accepted until before a real provider (W3b-C):** an anonymous `POST` to the checkout writes one `refused` account
  line each time, with no limit, since the session is read before any limiter. The line is the shared helper's
  (`own-kitchen-session.ts`), and the kitchen routes write it the same way.
- **To the scribe at close:** STATUS's M22 row; ADR 0200's status if the owner rules; the record of W2's merge order that
  D18 owes; U1 in `environments-and-resources.md`'s payment entry.

### 13.8 For the owner (nothing here blocks W3b-A to W3b-D)

| # | Question | Recommendation (the plan proceeds on it) |
| --- | --- | --- |
| Q13 | The mock can be tried on Preview only if organization 1 has a fixed address there. Set that up now? | **Not now.** W3b is proved on a test database (D31). Add the two payment variables only when that address exists; earlier they do nothing |
| Q14 | No price is shown to consumers, so W3b shows only the number of credits, also at checkout. Is that what you meant for credit packs too? | **Yes for now.** A real provider's page will show an amount, and a buyer must see it before paying [inf: consumer law, for the lawyer]; decide it with the prices (OD-7), before any real provider |
| Q15 | May W3b's browser run use `lemn_conf_m21_test`, as W2's tests did | **Yes,** on the same terms as Q9: on the branch's allowlist for the run and removed before the push. It plants a host row, a test account and its payments, and removes what it may; **ledger, intent and event rows need the owner role to remove** |
| Q16 | The Romanian and Russian texts of the two new pages | **Build with drafts;** you approve them, from captures, before W5 links to the pages |
| Q17 | Who may buy credits, and how often | **Clients with a confirmed e-mail, not staff; 10 checkouts an hour per account** |

**Needs your word, not a preference:** §13.6 steps 1 to 3 on preview and production, and a yes for each of the two
merges. Q11's second half is closed by D28; its first half (balances may be shown) stands. D20 to D31 are open to
overturn, and ADR 0200 is still Proposed.

### 13.9 W3b-A result and the rules its reviews add (2027-01-01)

W3b-A is `0170ba05`, QA `73b5db4c`. QA, logic and security found no production defect.

- **W3b-B:** list by name the files that use `getPaymentIntentStore`; the W2 export census does not see them. The
  consumer-organization limit of that getter is enforced by D20's gate, not by the getter.
- **W3b-C:** the order reference comes only from `generateOrderRef()`, and the same value goes to the intent, the return
  address and `startCheckout`, in D21's order. The instance does not check its shape.
- **W3b-D:** check `result` at runtime, before any store read or signing: only `succeeded` and `declined`. `refunded`,
  `pending`, `unknown`, wrong case, a non-string and a missing value each answer 400 with nothing signed or settled
  (`signCompletion` signs whatever it is told). Add a concurrent complete-and-decline case: at most one grant, both 200.
- **W4:** judge again the module-state entry saying nothing reads the mock's records back, once `fetchPayment` is called.

### 13.10 W3b-D result and the rulings its reviews add (2027-01-01)

W3b-D is `2d56e67a` (census fix `4f9771b9`), QA `5a1ca547`, `330099a9`. Logic and security found no defect that needs code.

- **Order of checks on the completion route** amends D27: guarded body, `result`, session, ownership.
- **Accepted for the life of the mock, on the completion route:** unlimited `refused` lines for anonymous posts, and
  unlimited reads and lines for a signed-in client repeating an unknown or settled order. D30's reason ("moves that
  intent once") holds only for the path that settles.
- **Accepted:** a client racing its own decline and complete raises `payment-event-alert` lines; mock alerts page nobody.
- **`payment-completion succeeded`** means the request was answered 200, not that credits were granted. The ledger is the
  evidence of a grant. W3b-E adds that sentence to the comment at `outcomeOf`.
- **W3b-E:** a client branches on the status of a `503`, never on its body (two shapes).
- **Before a real provider (adds to 13.7):** the completion route and the test-payment page answer 404 unless the mock
  itself is selected.

### 13.11 W3b-E as built and the rulings its reviews add (2027-01-01)

Logic and security found no blocker.

- **W3b-12 run, 2027-01-02,** by the coordinating session on `lemn_conf_m21_test` (allowlist entry added for the run and
  reverted, not committed), the server connected as the application role: journey 8/8; production-build check 9/9 after a
  rebuild. Run again the same day after `origin/main` (`b81be55b`) was merged in, at `92c91e8d`: 8/8 and 9/9.
- **Visual review:** 20 captures pass. Not captured: the unavailable, forbidden, sending and failed states. Accepted for
  the mock: no busy indicator while sending, and the generic failed wording. Its two fixes, made after the captures: the
  confirming state has a reload button (no polling), and the neutral mark carries a question mark.

- **D20 is narrower than written.** A payment page that is off carries the account headers (`private, no-store`,
  `noindex`), set by path, and an unknown account address does not (D27 requires the listing), so the two can be told
  apart. What holds: an off address does not show whether payments are on.
- **Developer additions:** `read-order-of-page.ts` (both pages' reads), the `payment-order-read` account event (a store
  failure, one line each) and `.secondary:disabled`. The unavailable screen of both pages says that a read failed.
- **Review:** the return page had no mini-review before the mock page was built.
- **Q16** also covers the refunded text, which does not mention the credits, and the unavailable sentence.
