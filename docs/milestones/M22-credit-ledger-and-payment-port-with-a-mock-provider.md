# M22 — Credit ledger and payment port, with a mock provider (roadmap §0, L5)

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
  overwritten to arrange that (`best-practices/environments-and-resources.md`).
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
- **W0's measured constraints** [doc: ADR 0197 note of 2026-12-11]: an upsert whose conflict target lists
  `organization_id` needs a column grant (S0.4); a **targeted** `on conflict … do nothing` was **not measured**; a
  retried committed scoped write left one row under a per-organization key with `do nothing` (S0.7).
- **Precedent for refusing a fake in production.** `apps/web/src/lib/server/price-stores.ts:55-64`: the fake price
  stores are vetoed by the deployment environment variable, *"production is the choice that refuses to price"*. The
  mock's startup refusal follows that shape (W3a).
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
| W2 (tables) | M18 W3 (executor, done on its branch); M18's migrations through its last (`0055`) in the tree, so W2's are numbered and applied after the policies and the default drop; M18 W4b (accounts per organization) | Ledger rows belong to an account inside one organization and are born in M18's end state (M21 §6.7). The dependency is migration order and the executor, not W9's test code |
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
  statement re-asserts (§5.2).
- **Malformed input is refused, not thrown.** A key or credit amount that is not a string or a number (input from an
  untyped boundary) answers `INVALID_IDEMPOTENCY_KEY` or `INVALID_CREDITS`; an unknown kind answers `INVALID_KIND`.
- **`isSameCreditEntry(a, b)` is exported**: the one definition of "identical" (kind, credits, `reversesKey`) that
  `judgeCreditEntry` uses for `replay`, so W2's `existing` outcome is judged by the same rule.
- **Balance overflow is W2's.** The domain sums JavaScript numbers; each entry is bounded by
  `MAX_CREDITS_PER_ENTRY`, but an unbounded count of entries is not. The stored balance and amounts are `bigint`
  (int8), and W2 states how an overflow is refused.

### 5.2 Persistence (W2)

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
with a named error, and a payment id the injected source repeats throws rather than overwriting a payment. On staging the signer is an HMAC over a staging-only secret, injected from `apps/web`.
**Refused in production** by a startup check (W3a) in the shape of `price-stores.ts:55-64`; host-neutral wording is owed
when hosting moves (roadmap OD-6) and is recorded in ADR 0200 d6.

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

M21 is merged and live (`b5eaa554`). Its plans left these to W5, which writes the first premium pass:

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
| **W2 Ledger and payment tables** | (1) the four tables' migrations with their catalogue and privilege tests; (2) the spend, grant and reversal statements (§5.2) and the ledger store; (3) the intent and event stores; (4) fakes and contracts, two-organization case included; (5) the live falsifiers of §7 W2 on M18's test database | 4 migrations (excess, declared), `credit-ledger-statements.ts`, `neon-credit-ledger-store.ts`, `payment-intent-statements.ts`, `neon-payment-intent-store.ts`, the fake | §5.2; M18 §5.2 (statement rule), W8b, W9; ADR 0197 d2, d9–d12 and its W0 note (S0.4, S0.7); ADR 0006, 0145, 0146, 0151; `scoped-executor.ts`; `application-role-privileges.test.ts`; the grants runbook | Full (security reviewer added) | W1; M18 W3, W4b; M18's migrations through `0055` in the tree |
| **W3a Routing, packs, refusal** | (1) the domain routing function and the merchant-of-record refusal; (2) the routing table and packs as validated configuration; (3) the startup refusal of `mock` in production; (4) the staging HMAC signer for the mock; (5) the gateway instance module that builds adapters from the table | `src/billing/route-payment.ts` (domain), `apps/web/src/lib/server/payments/payment-configuration.ts`, `payment-gateway-instance.ts`, `mock-signer.ts`, `refuse-mock-in-production.ts` | §5.3; ADR 0200 d5–d7; roadmap §3, OD-2 (c); `price-stores.ts:40-90`; `best-practices/environments-and-resources.md` | Full (security reviewer added) | W1 |
| **W3b Checkout and callback** | (1) `POST` checkout: signed-in organization-1 account, pack id, intent row first, then `startCheckout`; (2) the provider callback: raw body, verify, then one batch (dedupe, transition, grant); (3) the mock's hosted page, staging only; (4) the return page reads the intent, never grants; (5) responses and failure logs (ADR 0146) | 2 route handlers, the mock page, `lib/server/payments/handle-provider-event.ts`, `start-checkout.ts` | §5.2 *The callback batch*, §5.4; ADR 0200 d2–d4; ADR 0146, 0155, 0197 d6; M18 §7 W3 amendment (S6) and rulings; research 06 §7.4 | Full (security reviewer added) | W2, W3a, M18 W3, W4b |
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

- **W3a-1 (merchant-of-record rule).** Routing a `lead-fee` or `featured-placement` line to an adapter whose
  capabilities say `merchantOfRecord: true` is refused by the domain function, for every country (property).
- **W3a-2 (configuration).** A pack with a non-integer credit count, a non-ISO currency or a non-positive amount fails
  startup with a message naming the pack; a routing row naming an unknown provider fails startup.
- **W3a-3 (production refusal).** With the deployment environment saying production, any routing row naming `mock`
  stops startup with a named error; outside production it starts. No environment variable is written by the check.

### W3b Checkout and callback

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
  alternative is a `pg`-shaped executor, ADR 0197 d7, with W0's reuse rule).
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
  host-neutral criterion if copied verbatim; W3a must name a host-neutral form or record the debt.

## 10. Verification

Per wave: paired suites run by QA and re-run by the coordinator with `rtk proxy`; the sabotage pairs (R6) — e.g.
removing the balance predicate from the spend statement must turn W2-3 red, removing the dedupe insert must leave
W3b-2 green only because the grant key holds (and removing both must turn it red). Live cases on M18's test database
only (ADR 0006). At the close: `pnpm ci:local`, the test audit, and the scribe's updates to STATUS, ADR 0200's status
and backlog 351, 355 and 383. Each of the three already carries a dated note of 2026-12-12 pointing here, 355's saying
that its `FOR UPDATE` premise is overtaken by ADR 0200 d4. At the close each is resolved or narrowed to what M22 left
open.
