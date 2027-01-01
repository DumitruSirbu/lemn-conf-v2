# ADR 0200 — Payments go through one provider-neutral payment gateway port, and a mock adapter stands in until the real provider

Status: Proposed
Date: 2026-12-12
Type: Decision
Milestone: M22 (roadmap §0, L5); consumed by M21 (L4) and, later, P3 (B2B billing) and P6 (renders)

**Evidence tiers.** **[owner]** the owner in chat, relayed by the coordinator. **[doc]** a repository document or
research report, by section. **[src]** read at `35c64aa5`. **[draft]** M22 W1's concurrent draft, untracked when this
record was written. **[inf]** the architect's reasoning, with what would falsify it.

## Context

The owner ruled on 2026-12-11 to launch first and build payments behind a port with a mock provider, the real provider
last: *"replacing a payment provider should be easy"*; credits stay the consumer currency [owner, roadmap §0]. The
roadmap's §3 *P3's payment port* sets out the port's shape from research 06 §7.2–§7.5 and 08 §6, and backlog 351
(the port), 355 (the ledger) and 383 (the mock) record the work. This record makes those points one decision, so
M21, M22 and P3 build against the same thing.

Two facts change the research's starting point:

- **The executor has no interactive transaction.** ADR 0197's note of 2026-12-11 records that M18 keeps the Neon HTTP
  `sql.transaction`, one batch per call (`persistence/src/scoped-executor.ts:16-18`, `:79-82` [src]). Research 02
  §2.1's ledger spend, and backlog 355, assume `FOR UPDATE` held across round trips (roadmap §7 item 12 flagged it).
- **maib v1's recurring charge has no idempotency key and no lookup by order id** [doc: 06 §2]; a timeout cannot be
  told from a decline, so the port must have a third outcome.

No earlier record decides payments, credits or entitlements (a sweep of `docs/decisions/` on 2026-12-12 for
*payment*, *credit*, *entitlement*, *quota*: M21 plan §4). ADR 0172's capabilities are role-bound and stay separate
from entitlements (M21 §4).

## Decision

1. **One provider-neutral port, in the domain package.** `PaymentGateway` (`startCheckout`,
   `registerCardForRecurring`, `chargeSavedCard`, `refund`, `fetchPayment`) and `ProviderEventVerifier` are interfaces
   in `packages/configurator-domain/src/billing/`, used by consumer credits (L5), B2B subscriptions (P3) and renders
   (P6) alike. Card data never reaches us: checkout and card registration are hosted pages only (PCI SAQ A [doc: 06
   §1.1, §4.4]).
2. **A charge has three outcomes, and the intent row comes first.** `ChargeOutcome` is `succeeded | declined |
   unknown`. A timeout or `5xx` is `unknown` and is **never retried automatically**. Every call that can move money is
   preceded by a `payment_intents` row with a unique `order_ref`, which is what makes `unknown` recoverable [doc:
   roadmap §3]. The reconciliation job reads **pending intents** that carry a provider payment id through
   `fetchPayment`. An `unknown` charge carries **no** provider payment id (the outcome has none, and maib v1 has no
   lookup by `orderId` [doc: 06 §2]), so it is flagged for manual reconciliation, where a person checks the
   provider's records, and never re-charged. *Corrected 2026-12-12 (M22 W1 review R1.6): this decision first said
   reconciliation resolves `unknown` through `fetchPayment`, which no id makes possible.*
3. **A verifier throws or returns a whole event; each provider has its dedupe key.** `verify(raw)` throws
   `ProviderEventRejectedError` on a missing or bad signature or an unreadable body and never returns a partial
   event. Each event carries a `dedupeKey`, inserted into `provider_events` on `(provider, dedupe_key)` with `on
   conflict do nothing`: maib v1 `payId + status + statusCode` [inf: 06 §7.3]; Standard Webhooks providers (Polar,
   Dodo) the `webhook-id` [doc: 08 §6]; the mock its own, the same for one payment and status (payment id and status
   joined, [draft]). Two keys are therefore global per provider rather than led by `organization_id`
   (`provider_events (provider, dedupe_key)`, `payment_intents (provider, provider_payment_id)`), extending ADR 0197
   d10's rule for server-generated random ids to provider-generated ones, which no client chooses either [inf].
4. **Our append-only ledger is the only balance.** Credits live in `credit_ledger_entries` (grant, spend, reversal)
   with a cached `credit_balances` row per account; a provider's credit or meter feature is at most a mirror [doc:
   roadmap §3; 08 §6]. Grants follow a verified *succeeded* event or a reconciliation reading, never a checkout's
   start, and are idempotent by `grant:<provider>:<providerPaymentId>`; their credits come from the intent row, not
   the event. A reversal (refund or dispute of a grant) may make a balance negative; a spend is refused while the
   balance does not cover it, so never in debt; a grant pays debt first by arithmetic. **Each ledger write is one SQL
   statement** that locks the balance row inside the statement, inserts only when the balance covers the entry, updates
   the balance from the inserted row, and returns a row naming its outcome (M22 §5.2); the domain's
   `judgeCreditEntry` is the precheck and the statement re-asserts it [inf; falsified by M22 W2-3 and W2-4, two live
   concurrency cases]. **This overtakes backlog 355's premise** that spending needs an interactive `FOR UPDATE`.
   Every idempotency key is composed by the server with a prefix naming its source (`grant:`, `reversal:`,
   `spend:<purpose>:`); a client-sent key is only ever the suffix of a spend key, so it cannot occupy a grant's key.
   A spend that buys something records what it bought, and one spend key authorises at most one effect (M22 §5.6).
5. **Adapters are chosen by a routing table in configuration.** (revenue line, customer country) → provider; each
   adapter declares its capabilities. M22 W1's port declares two, `recurring` and `merchantOfRecord`; the third, the
   revenue lines an adapter allows, is added with the routing table in M22 W3a (*Corrected 2026-12-12, M22 W1 review
   R1.9*). A domain function picks the adapter and refuses to route a lead fee or featured placement to a merchant of
   record (roadmap §3, OD-2 (c)). Packs and plans are configuration, not code.
6. **The mock is a full adapter, refused in production.** `createMockPaymentProvider` implements the port and the
   verifier with an injected signer and payment-id source, completes simulated checkouts with signed callbacks, and
   scripts `succeeded`, `declined` and `unknown` charges (an `unknown` charge is recorded as made while the caller
   gets no id). A saved card is chargeable only if `registerCardForRecurring` created it and its registration
   succeeded [draft]. It goes
   through the same intent row, dedupe, ledger and entitlement check as a real adapter (roadmap §0). A startup check
   in `apps/web` refuses any routing row naming `mock` in production, after the shape of the fake price stores' veto
   (`apps/web/src/lib/server/price-stores.ts:55-64` [src]); that veto reads a Vercel variable today, so the check must
   take a host-neutral form or record the debt when hosting moves (roadmap OD-6; M18's host-neutral criterion). The
   mock never reads, and nothing in L4 or L5 reads, a provider's own balance or plan state.
7. **Where adapters live.** The domain package holds the port, the ledger rules, the routing rule and the pure mock,
   all I/O-free (signing, clocks and ids injected). Adapters that need `fetch` or `crypto` — maib v1, Polar, the
   staging HMAC signer — live in `apps/web/src/lib/server/payments/` until a second consumer needs them, then move to
   a `packages/payments-*` package.
8. **Money is integer minor units with an ISO 4217 code; credits are integers.** `Money { amountMinor, currency }`
   with a positive safe integer and `/^[A-Z]{3}$/`; a credit amount is a positive integer up to 1,000,000 per entry.
   No floating-point money anywhere.

## Alternatives considered

1. **Provider-native credits (Polar meter credits, Dodo entitlements).** Rejected: a switch of provider strands every
   customer's balance, and roadmap §3 already rules the ledger the only balance; Polar's AUP item 19(a) also bears on
   customer balances [doc: 08 §0 item 2].
2. **Calling a provider's SDK from routes directly.** Rejected: the provider is the owner's last decision (roadmap
   §0), and every route would change with it; the port is the seam *"replacing a payment provider should be easy"*
   asks for.
3. **A "payments disabled" flag instead of a mock.** Rejected: it leaves the intent, dedupe, grant and reconciliation
   paths untested until a real provider arrives, which is exactly when a defect costs money.
4. **A new `packages/payments` now.** Rejected for L5: nothing in it would need I/O yet, and a package costs a
   lockfile entry, CI wiring and an export surface; decision 7 names the trigger for creating one.
5. **Spending under an interactive transaction (a `pg`-shaped executor).** Not chosen: M18 W0 kept the HTTP driver,
   and a one-statement write meets the same invariant; it stays the fallback if M22 W2's live cases falsify decision 4
   (ADR 0197 d7 keeps the executor's inside replaceable).
6. **Daily ledger grants for the free allowance.** Rejected (backlog 356): a free allowance is a quota, not money;
   granting it daily would mix free and paid credits and complicate refunds. M21 counts it in its own table.

## Consequences

- M22 W1 builds decisions 1–4's domain half, 6's mock and 8 [draft]; W2 the tables and the one-statement writes; W3a
  decision 5 and 6's refusal; W3b the routes; W4 reconciliation; W5 the spends M21 gates.
- The ledger is append-only by privilege, which meets G4's self-serve delete: M22 Q7 recommends keeping ledger rows
  under the opaque account id, with no foreign key to `accounts` and no cascade.
- A real adapter is added by implementing the port, passing the mock's contract suite, and adding one routing row.
- Backlog 355 carries a dated note (2026-12-12) that its `FOR UPDATE` premise is overtaken by decision 4; 351 and 383
  carry notes pointing here. This record's status moves to Accepted on the owner's acceptance.
- Open, deferred by roadmap §0: which provider (OD-2 beyond the maib default), prices (OD-7, OD-8), credit lots and
  expiry (backlog 357).

## Note 2026-12-31 — how the mock is selected, refused and signed (M22 W3a re-plan)

Decided by the architect on the owner's delegation of design doubts (relayed by the coordinator, 2026-12-31); that no
agent sets any variable is the coordinator's brief. Full text, alternatives and criteria: [M22 §11](../milestones/M22-credit-ledger-and-payment-port-with-a-mock-provider.md).
Nothing below changes decisions 1 to 5 or 8; it narrows how decisions 6 and 7 are built. Item 2 withdraws one phrase of
decision 6, in place of striking it.

1. **Payments are off unless a variable selects the mock.** `PAYMENT_PROVIDER` (set in no environment) exactly `mock`
   selects it; unset or empty is off, with nothing validated or built; any other value is off with one log line naming
   the variable, never its value. This is not alternative 3 above: the mock remains the only payment path, and "off" is
   the absence of configuration beside it, not a flag instead of it. Without this, decision 6's refusal plus a committed
   all-mock table would refuse production on the next merge to `main`.
2. **Decision 6's "after the shape of the fake price stores' veto" is withdrawn.** That veto
   (`apps/web/src/lib/server/price-stores.ts:66` at `d009b81f`) treats any `VERCEL_ENV` as production, so it would refuse
   the mock on Preview, where M22 needs it [src]. ("Staging" in M22 is the Vercel Preview deployment.) The mock is permitted only on positive evidence of a non-production
   environment: `VERCEL_ENV` exactly `preview` or `development`, or, with no `VERCEL_ENV`, `NODE_ENV` exactly
   `development` or `test`. Everything else, `VERCEL_ENV=production` first, refuses a selected mock. Off Vercel the rule
   fails closed; that is the host-neutral debt this decision asked to be recorded (a new host's staging cannot run the
   mock until it names a marker).
3. **"A startup check" means before the process takes any payment.** The configuration is read on first use, never at
   import or build, and a refusal throws a named error on the payment path only; there is no `instrumentation` hook,
   because a throw there is undocumented in the installed Next.js and could stop every page for one stray variable.
4. **Decision 7's staging secret is `MOCK_PAYMENT_SIGNING_SECRET`,** sixty-four lower-case hexadecimal characters,
   read only after the mock is selected and permitted. Missing or malformed, it is a named error on the payment path
   that holds no value; there is no built-in or fallback key and no literal secret in the repository. M22's agents
   write the code and the documentation only; the owner sets it, on Preview alone, when W3b is merged.
5. **The roadmap's "startup check" (§0) is read the same way as item 3:** a refusal on the payment path.

## Note 2026-12-31 (W2) — how decision 4's one-statement writes answer, and how the tables land (M22 W2 re-plan)

Decided by the architect on the owner's delegation of design doubts (relayed by the coordinator, 2026-12-31); that W2's
migration numbers are assigned after M20 W4's lands is the coordinator's brief. Full text, alternatives and criteria:
[M22 §12](../milestones/M22-credit-ledger-and-payment-port-with-a-mock-provider.md). **One phrase of decision 4 is
withdrawn**, in place of striking it: *"the domain's `judgeCreditEntry` is the precheck"*; item 1 says what replaces
it. The rest of decision 4 stands. Items 2 to 4 narrow how decision 4 is built, and item 5 records the order of its
tables' arrival. Nothing was built or run for this note.

1. **Every ledger statement answers one row naming its outcome, and a spend is re-read before it is refused.** Under
   `ReadCommitted`, a spend that waited on the balance row's lock sees the newest balance but not the entry a concurrent
   spend under the same key just wrote, so it can find the balance short where the truth is a replay. After
   `insufficient`, and after an absorbed conflict, the store reads the key once more and judges it with
   `isSameCreditEntry`. The Neon store sends no full-ledger precheck; the fake judges with `judgeCreditEntry`, and one
   contract suite holds the two equal (M22 §12.2 D9). *Corrected 2026-12-31 (coordinator, M22 W2-A):* the fake does
   not judge every write with `judgeCreditEntry`. It judges a held key first with `isSameCreditEntry`, then a spend on
   the balance row, as the statement does; only a new reversal is judged with `judgeCreditEntry`. Both stores also
   refuse a key that is not in its kind's form before either judgement (M22 §12.8).
2. **Reversals answer their own refusals and absorb any conflict.** `unknown_grant`, `already_reversed` and
   `exceeds_grant` are outcomes of the statement; its insert is a targetless `on conflict do nothing`, because a targeted
   one raises on the "one reversal per grant" index instead of absorbing it. That index includes `account_id`. After an
   absorbed conflict or an `unknown_grant`, the store re-reads both its own key and the grant's reversals, so the loser
   of two reversals of one grant answers `already_reversed` (D10). *Corrected 2026-12-31 (coordinator, M22 W2-A):*
   reversal keys are derived from the grant key, so a second reversal through the store is a replay of the same key
   or an `IDEMPOTENCY_CONFLICT`, not `already_reversed`; that outcome only guards rows written another way (M22
   §12.8).
3. **A grant's credits and account come only from the intent, and one store method settles an event.** The dedupe
   insert, the transition (which now also requires the event's money to equal the intent's, and sets the provider
   payment id when the intent has none) and the grant or the refund's reversal are one transaction sent by one method;
   the grant's entry and its balance change are one statement (D11). The intent's status is a domain type of five
   values, beside the provider's four, and **`pending → refunded` is allowed with no ledger entry**, so a refund
   reported before its success is never granted afterwards (D12).
4. **Balances are `bigint` with a named check at the safe-integer bound, read back as text**, and a write that would
   cross it is a named refusal, never success (D13). Every call names `ReadCommitted` and keeps the default retry,
   which is safe because every write is keyed (D14).
5. **The tables land on `main` before any code reads them**, in ADR 0203's order (merge, then the owner applies and
   grants), extended to the persistence statements and stores with no `apps/web` importer; every later M22 merge that
   carries a caller follows ADR 0204's invariant (tables and grants first) (D18). The scribe writes the order's own
   record when that pull request is prepared, as 0203 and 0204 were.

## Note 2027-01-01 (W3b) — how the mock completes a checkout, and what a callback answers (M22 W3b plan)

Decided by the architect under the owner's delegation; the rule on amounts is the owner's (ADR 0197, amendment of
2026-12-27), as the coordinator's brief applies it. Full text, alternatives and criteria:
[M22 §13](../milestones/M22-credit-ledger-and-payment-port-with-a-mock-provider.md). Decisions 1 to 5 and 8 are unchanged;
items 1 and 2 narrow decision 6. Nothing was built or run for this note.

1. **The mock's completion is signed from the stored intent, not from the mock's memory,** because two requests of one
   checkout may reach two processes. The mock gains a stateless signing method; the event still goes through the same
   verifier, dedupe, intent and ledger (D24).
2. **The mock's page is the application's own,** behind a session and the order's ownership, and completes in process
   through the function the callback route calls (D27).
3. **A callback is verified before anything is written or counted.** A judged event answers `200` whatever its outcome;
   a store failure, and the two outcomes that roll the whole settlement back, answer `503` so that the provider keeps the
   event (D25, D26).
4. **Payment addresses answer `404` where payments are off and in every manufacturer organization,** before the payment
   configuration is read in the latter (D20).
5. **No amount is shown to a consumer,** at checkout or after it; a real provider's page reopens the question (D28).
6. **Owed before a real adapter:** a source for the customer's country (L5 sends the placeholder `ZZ`, which only the `*`
   row can answer) and an absolute return address from the organization's canonical host (D22, D23).
