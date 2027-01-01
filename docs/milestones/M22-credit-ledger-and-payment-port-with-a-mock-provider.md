# M22 — Credit ledger and payment port, with a mock provider (roadmap §0, L5)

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
- **W0's measured constraints** [doc: ADR 0197 note of 2026-12-11]: an upsert whose conflict target lists
  `organization_id` needs a column grant (S0.4); a **targeted** `on conflict … do nothing` was **not measured**; a
  retried committed scoped write left one row under a per-organization key with `do nothing` (S0.7).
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
| **W3a Routing, packs, refusal** — *superseded 2026-12-31 by §11.3 (two dispatches, corrected files and reading)* | (1) the domain routing function and the merchant-of-record refusal; (2) the routing table and packs as validated configuration; (3) the startup refusal of `mock` in production; (4) the staging HMAC signer for the mock; (5) the gateway instance module that builds adapters from the table | `src/billing/route-payment.ts` (domain), `apps/web/src/lib/server/payments/payment-configuration.ts`, `payment-gateway-instance.ts`, `mock-signer.ts`, `refuse-mock-in-production.ts` | §5.3; ADR 0200 d5–d7; roadmap §3, OD-2 (c); `price-stores.ts:40-90`; `best-practices/environments-and-resources.md` | Full (security reviewer added) | W1 |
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

*Superseded 2026-12-31 by §11.4.* As written, W3a-3 together with §5.3's all-`mock` table would have refused
production on the next merge to `main`; QA and review test §11.4, not the three criteria below.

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
  host-neutral criterion if copied verbatim; W3a must name a host-neutral form or record the debt. *Answered
  2026-12-31 (§11.2 D2): the check fails closed off Vercel, so the debt is that a new host's staging cannot run the
  mock until it names a non-production marker, never that a new host's production can.*

## 10. Verification

Per wave: paired suites run by QA and re-run by the coordinator with `rtk proxy`; the sabotage pairs (R6) — e.g.
removing the balance predicate from the spend statement must turn W2-3 red, removing the dedupe insert must leave
W3b-2 green only because the grant key holds (and removing both must turn it red). Live cases on M18's test database
only (ADR 0006). At the close: `pnpm ci:local`, the test audit, and the scribe's updates to STATUS, ADR 0200's status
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
