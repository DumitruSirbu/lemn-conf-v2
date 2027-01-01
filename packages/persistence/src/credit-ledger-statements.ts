import { requireAccountIdShape } from "./account-id-shape.js";
import {
  refusalOfMalformedReversal,
  refusalOfMalformedSpend,
  requireSpendRequest,
} from "./credit-ledger-store.js";
import type {
  CreditReversalRequest,
  CreditSpendRequest,
} from "./credit-ledger-store.js";
import type { StatementScope } from "./scoped-executor.js";

// `NeonCreditLedgerStore`'s statements on `credit_ledger_entries` and `credit_balances`, written once so the privilege
// test plans what the store sends. Each write returns exactly one row naming its outcome. It locks the account's balance
// row before it inserts, but everything else it reads is from the statement's snapshot, taken before any wait for that
// lock: the store reads again in a new statement before it answers from what such a snapshot lacked (see ADR 0200).

/**
 * Judges and appends a spend, and moves the balance, in one statement: `appended`, `existing` (the key's entry),
 * `insufficient` (with the balance read, 0 for no balance row) or `raced` (the key was taken after the snapshot).
 * `insufficient` and `raced` are not final: the key's entry may be newer than the snapshot, so a caller reads it again
 * with `creditEntryStatement`, in a new statement, before it answers.
 * It runs the store's input checks itself and throws, so no other caller can skip them.
 */
export function spendCreditsStatement<Statement>(
  scope: StatementScope<Statement>,
  request: CreditSpendRequest,
): Statement {
  requireSpendRequest(request);
  const refusal = refusalOfMalformedSpend(request);
  if (refusal !== undefined) {
    throw new Error(`Refusing to spend credits: ${refusal}.`);
  }
  const { organizationId } = scope;
  const { accountId, idempotencyKey, credits, effectRef = null } = request;
  return scope.sql`
    with existing as (
      select idempotency_key, kind, credits, reverses_key, effect_ref from credit_ledger_entries
      where organization_id = ${organizationId}::bigint and account_id = ${accountId}::text
        and idempotency_key = ${idempotencyKey}::text
    ),
    held as (
      select balance from credit_balances
      where organization_id = ${organizationId}::bigint and account_id = ${accountId}::text
      for update
    ),
    appended as (
      insert into credit_ledger_entries (organization_id, account_id, idempotency_key, kind, credits, effect_ref)
      select ${organizationId}::bigint, ${accountId}::text, ${idempotencyKey}::text, 'spend', ${credits}::int,
        ${effectRef}::text
      from held
      where held.balance >= ${credits}::int and not exists (select 1 from existing)
      on conflict do nothing
      returning credits
    ),
    moved as (
      update credit_balances set balance = balance - appended.credits, updated_at = now()
      from appended
      where organization_id = ${organizationId}::bigint and account_id = ${accountId}::text
      returning balance
    )
    select
      case
        when existing.idempotency_key is not null then 'existing'
        when exists (select 1 from appended) then 'appended'
        when exists (select 1 from held where balance >= ${credits}::int) then 'raced'
        else 'insufficient'
      end as outcome,
      case
        when exists (select 1 from appended) then (select balance from moved)
        else coalesce((select balance from held), 0)
      end::text as balance,
      existing.idempotency_key, existing.kind, existing.credits, existing.reverses_key, existing.effect_ref
    from (select 1) as answer
    left join existing on true
  `;
}

/**
 * Judges and appends a reversal, and moves the balance, which may pass below zero, in one statement: `appended`,
 * `existing`, `unknown_grant`, `already_reversed`, `exceeds_grant` or `raced`. The grant is looked up only once the
 * balance row is locked. It runs the store's input checks itself and throws, as the spend's builder does.
 */
export function reverseGrantStatement<Statement>(
  scope: StatementScope<Statement>,
  request: CreditReversalRequest,
): Statement {
  requireAccountIdShape(request.accountId, "reverse a grant");
  const refusal = refusalOfMalformedReversal(request);
  if (refusal !== undefined) {
    throw new Error(`Refusing to reverse a grant: ${refusal}.`);
  }
  const { organizationId } = scope;
  const { accountId, idempotencyKey, credits, reversesKey } = request;
  return scope.sql`
    with existing as (
      select idempotency_key, kind, credits, reverses_key, effect_ref from credit_ledger_entries
      where organization_id = ${organizationId}::bigint and account_id = ${accountId}::text
        and idempotency_key = ${idempotencyKey}::text
    ),
    held as (
      select balance from credit_balances
      where organization_id = ${organizationId}::bigint and account_id = ${accountId}::text
      for update
    ),
    granted as (
      select credits from credit_ledger_entries
      where organization_id = ${organizationId}::bigint and account_id = ${accountId}::text
        and idempotency_key = ${reversesKey}::text and kind = 'grant' and exists (select 1 from held)
    ),
    reversed as (
      select 1 from credit_ledger_entries
      where organization_id = ${organizationId}::bigint and account_id = ${accountId}::text
        and reverses_key = ${reversesKey}::text and kind = 'reversal'
    ),
    appended as (
      insert into credit_ledger_entries (organization_id, account_id, idempotency_key, kind, credits, reverses_key)
      select ${organizationId}::bigint, ${accountId}::text, ${idempotencyKey}::text, 'reversal', ${credits}::int,
        ${reversesKey}::text
      from granted
      where granted.credits >= ${credits}::int
        and not exists (select 1 from existing) and not exists (select 1 from reversed)
      on conflict do nothing
      returning credits
    ),
    moved as (
      update credit_balances set balance = balance - appended.credits, updated_at = now()
      from appended
      where organization_id = ${organizationId}::bigint and account_id = ${accountId}::text
      returning balance
    )
    select
      case
        when existing.idempotency_key is not null then 'existing'
        when not exists (select 1 from granted) then 'unknown_grant'
        when exists (select 1 from reversed) then 'already_reversed'
        when exists (select 1 from granted where credits < ${credits}::int) then 'exceeds_grant'
        when exists (select 1 from appended) then 'appended'
        else 'raced'
      end as outcome,
      (select balance from moved)::text as balance,
      existing.idempotency_key, existing.kind, existing.credits, existing.reverses_key, existing.effect_ref
    from (select 1) as answer
    left join existing on true
  `;
}

/** The account's balance row, or no row. */
export function creditBalanceStatement<Statement>(
  scope: StatementScope<Statement>,
  accountId: string,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select balance::text as balance from credit_balances
    where organization_id = ${organizationId}::bigint and account_id = ${accountId}::text
  `;
}

/** Every entry of the account's. */
export function creditLedgerStatement<Statement>(
  scope: StatementScope<Statement>,
  accountId: string,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select idempotency_key, kind, credits, reverses_key, effect_ref from credit_ledger_entries
    where organization_id = ${organizationId}::bigint and account_id = ${accountId}::text
  `;
}

/** The entry under one key, or no row: what a spend reads again. */
export function creditEntryStatement<Statement>(
  scope: StatementScope<Statement>,
  { accountId, idempotencyKey }: CreditSpendRequest,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select idempotency_key, kind, credits, reverses_key, effect_ref from credit_ledger_entries
    where organization_id = ${organizationId}::bigint and account_id = ${accountId}::text
      and idempotency_key = ${idempotencyKey}::text
  `;
}

/** What a reversal reads again: the entry under its key, the one under the grant's, and any reversal of the grant. */
export function reversalStandingStatement<Statement>(
  scope: StatementScope<Statement>,
  { accountId, idempotencyKey, reversesKey }: CreditReversalRequest,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select idempotency_key, kind, credits, reverses_key, effect_ref from credit_ledger_entries
    where organization_id = ${organizationId}::bigint and account_id = ${accountId}::text
      and (idempotency_key in (${idempotencyKey}::text, ${reversesKey}::text) or reverses_key = ${reversesKey}::text)
  `;
}
