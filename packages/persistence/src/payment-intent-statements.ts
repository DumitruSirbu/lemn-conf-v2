import {
  INTENT_STATUSES,
  grantKeyOf,
  isAllowedIntentTransition,
  reversalKeyOf,
} from "@lemnaria/configurator-domain";
import type {
  IntentStatus,
  ProviderEvent,
} from "@lemnaria/configurator-domain";

import {
  isSettleableEvent,
  isSettleableReading,
  requireIntentRequest,
} from "./payment-intent-store.js";
import type {
  PaymentAttachment,
  PaymentIntentRequest,
  SettlementReading,
} from "./payment-intent-store.js";
import type { StatementScope } from "./scoped-executor.js";

// `NeonPaymentIntentStore`'s statements, written once so the privilege test plans what the store sends. A settlement is
// several statements of one transaction under `ReadCommitted`: each takes a new snapshot, so it sees what the ones
// before it wrote and what others committed while it waited. None is gated on the rows another returned; each judges
// the database as it finds it (see ADR 0200).

/** The credits and the account are written here once; a settlement takes both from the row. */
export function createIntentStatement<Statement>(
  scope: StatementScope<Statement>,
  request: PaymentIntentRequest,
): Statement {
  requireIntentRequest(request);
  const { organizationId } = scope;
  const { accountId, orderRef, provider, packId, credits, money } = request;
  return scope.sql`
    insert into payment_intents
      (organization_id, account_id, order_ref, provider, pack_id, credits, amount_minor, currency, status)
    values (${organizationId}::bigint, ${accountId}::text, ${orderRef}::text, ${provider}::text, ${packId}::text,
      ${credits}::int, ${money.amountMinor}::bigint, ${money.currency}::text, 'pending')
    on conflict do nothing
    returning order_ref
  `;
}

export function intentStatement<Statement>(
  scope: StatementScope<Statement>,
  orderRef: string,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select account_id, order_ref, provider, pack_id, credits, amount_minor::text as amount_minor, currency, status,
      provider_payment_id
    from payment_intents
    where organization_id = ${organizationId}::bigint and order_ref = ${orderRef}::text
  `;
}

/** Writes the id only over none or itself, so the database refuses a second id whatever the caller read before. */
export function attachPaymentIdStatement<Statement>(
  scope: StatementScope<Statement>,
  { orderRef, providerPaymentId }: PaymentAttachment,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    update payment_intents
    set provider_payment_id = ${providerPaymentId}::text,
      updated_at = case when provider_payment_id is null then now() else updated_at end
    where organization_id = ${organizationId}::bigint and order_ref = ${orderRef}::text
      and (provider_payment_id is null or provider_payment_id = ${providerPaymentId}::text)
    returning order_ref
  `;
}

/**
 * Moves the status alone, from a status that may move to `to`. It writes no credits, so the store sends it only for a
 * status that moves none; it is not published by the package.
 */
export function moveIntentStatement<Statement>(
  scope: StatementScope<Statement>,
  { orderRef, to }: { readonly orderRef: string; readonly to: IntentStatus },
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    update payment_intents set status = ${to}::text, updated_at = now()
    where organization_id = ${organizationId}::bigint and order_ref = ${orderRef}::text
      and status = any(${sourcesOf(to)}::text[])
    returning order_ref
  `;
}

/** The dedupe row. A key already seen records nothing, and no later statement asks whether this one did. */
export function recordEventStatement<Statement>(
  scope: StatementScope<Statement>,
  event: ProviderEvent,
): Statement {
  if (!isSettleableEvent(event)) {
    throw new Error(
      "Refusing to record a provider event of a malformed shape.",
    );
  }
  const { organizationId } = scope;
  const { provider, dedupeKey, status } = event;
  return scope.sql`
    insert into provider_events (organization_id, provider, dedupe_key, event_status)
    values (${organizationId}::bigint, ${provider}::text, ${dedupeKey}::text, ${status}::text)
    on conflict do nothing
  `;
}

/**
 * Moves the intent to the reading's status, from a status that may move there, only when the provider and the money are
 * the intent's and it holds no other payment id, which it then takes.
 */
export function settleTransitionStatement<Statement>(
  scope: StatementScope<Statement>,
  reading: SettlementReading,
): Statement {
  requireReading(reading);
  const { organizationId } = scope;
  const { orderRef, provider, providerPaymentId, status, money } = reading;
  return scope.sql`
    update payment_intents
    set status = ${status}::text,
      provider_payment_id = coalesce(provider_payment_id, ${providerPaymentId}::text), updated_at = now()
    where organization_id = ${organizationId}::bigint and order_ref = ${orderRef}::text
      and status = any(${sourcesOf(status)}::text[]) and provider = ${provider}::text
      and amount_minor = ${money.amountMinor}::bigint and currency = ${money.currency}::text
      and (provider_payment_id is null or provider_payment_id = ${providerPaymentId}::text)
    returning order_ref
  `;
}

/**
 * The only writer of a grant. It takes the credits and the account from the succeeded intent, never from its caller,
 * and moves the balance by the entry it inserted: one statement, so a repeat that inserts nothing credits nothing.
 */
export function grantFromIntentStatement<Statement>(
  scope: StatementScope<Statement>,
  reading: SettlementReading,
): Statement {
  requireReading(reading);
  const { organizationId } = scope;
  const { orderRef, provider, providerPaymentId, money } = reading;
  const grantKey = grantKeyOf(provider, providerPaymentId);
  return scope.sql`
    with granting as (
      select account_id, credits from payment_intents
      where organization_id = ${organizationId}::bigint and order_ref = ${orderRef}::text and status = 'succeeded'
        and provider = ${provider}::text and provider_payment_id = ${providerPaymentId}::text
        and amount_minor = ${money.amountMinor}::bigint and currency = ${money.currency}::text
    ),
    appended as (
      insert into credit_ledger_entries (organization_id, account_id, idempotency_key, kind, credits)
      select ${organizationId}::bigint, account_id, ${grantKey}::text, 'grant', credits from granting
      on conflict do nothing
      returning account_id, credits
    ),
    moved as (
      insert into credit_balances (organization_id, account_id, balance)
      select ${organizationId}::bigint, account_id, credits from appended
      on conflict (organization_id, account_id)
      do update set balance = credit_balances.balance + excluded.balance, updated_at = now()
      where credit_balances.organization_id = excluded.organization_id
      returning 1
    )
    select 1 as appended from appended
  `;
}

/**
 * Takes the whole grant back for a refunded intent, with the account and the credits of the ledger's grant entry. It
 * locks the balance row and inserts only from that lock: inserting first would deadlock against `reverse()`, which
 * locks the row and then inserts under the same key.
 */
export function reverseGrantOfIntentStatement<Statement>(
  scope: StatementScope<Statement>,
  reading: SettlementReading,
): Statement {
  requireReading(reading);
  const { organizationId } = scope;
  const { orderRef, provider, providerPaymentId, money } = reading;
  const grantKey = grantKeyOf(provider, providerPaymentId);
  const reversalKey = reversalKeyOf(provider, providerPaymentId);
  return scope.sql`
    with refunding as (
      select account_id from payment_intents
      where organization_id = ${organizationId}::bigint and order_ref = ${orderRef}::text and status = 'refunded'
        and provider = ${provider}::text and provider_payment_id = ${providerPaymentId}::text
        and amount_minor = ${money.amountMinor}::bigint and currency = ${money.currency}::text
    ),
    held as (
      select account_id from credit_balances
      where organization_id = ${organizationId}::bigint and account_id = (select account_id from refunding)
      for update
    ),
    appended as (
      insert into credit_ledger_entries (organization_id, account_id, idempotency_key, kind, credits, reverses_key)
      select ${organizationId}::bigint, entry.account_id, ${reversalKey}::text, 'reversal', entry.credits,
        entry.idempotency_key
      from held
      join credit_ledger_entries as entry
        on entry.organization_id = ${organizationId}::bigint and entry.account_id = held.account_id
      where entry.idempotency_key = ${grantKey}::text and entry.kind = 'grant'
      on conflict do nothing
      returning account_id, credits
    ),
    moved as (
      update credit_balances set balance = balance - appended.credits, updated_at = now()
      from appended
      where organization_id = ${organizationId}::bigint and credit_balances.account_id = appended.account_id
      returning 1
    )
    select 1 as appended from appended
  `;
}

/** The intent as the settlement left it, with the grant the ledger holds for the payment and any reversal of it. */
export function settlementStandingStatement<Statement>(
  scope: StatementScope<Statement>,
  reading: SettlementReading,
): Statement {
  requireReading(reading);
  const { organizationId } = scope;
  const { orderRef, provider, providerPaymentId } = reading;
  const grantKey = grantKeyOf(provider, providerPaymentId);
  return scope.sql`
    select intent.account_id, intent.order_ref, intent.provider, intent.pack_id, intent.credits,
      intent.amount_minor::text as amount_minor, intent.currency, intent.status, intent.provider_payment_id,
      (select entry.credits from credit_ledger_entries as entry
        where entry.organization_id = ${organizationId}::bigint and entry.account_id = intent.account_id
          and entry.idempotency_key = ${grantKey}::text and entry.kind = 'grant') as granted_credits,
      (select taken.credits from credit_ledger_entries as taken
        where taken.organization_id = ${organizationId}::bigint and taken.account_id = intent.account_id
          and taken.reverses_key = ${grantKey}::text and taken.kind = 'reversal') as reversed_credits
    from payment_intents as intent
    where intent.organization_id = ${organizationId}::bigint and intent.order_ref = ${orderRef}::text
  `;
}

/**
 * A reading's settlement, in the order it must run in one transaction: the intent's move, then the grant or the
 * refund's reversal where the status has one, then the standing read. A reconciliation sends these alone, with no
 * event to record.
 */
export function settlementStatements<Statement>(
  scope: StatementScope<Statement>,
  reading: SettlementReading,
): readonly Statement[] {
  return [
    settleTransitionStatement(scope, reading),
    ...ledgerStatementsOf(scope, reading),
    settlementStandingStatement(scope, reading),
  ];
}

function ledgerStatementsOf<Statement>(
  scope: StatementScope<Statement>,
  reading: SettlementReading,
): Statement[] {
  switch (reading.status) {
    case "succeeded":
      return [grantFromIntentStatement(scope, reading)];
    case "refunded":
      return [reverseGrantOfIntentStatement(scope, reading)];
    case "pending":
    case "declined":
      return [];
  }
}

function requireReading(reading: SettlementReading): void {
  if (isSettleableReading(reading)) return;
  throw new Error("Refusing to settle a payment reading of a malformed shape.");
}

/** The statuses that may move to `to`, from the domain's own rule, so the statements cannot differ from it. */
function sourcesOf(to: IntentStatus): IntentStatus[] {
  return INTENT_STATUSES.filter((from) => isAllowedIntentTransition(from, to));
}
