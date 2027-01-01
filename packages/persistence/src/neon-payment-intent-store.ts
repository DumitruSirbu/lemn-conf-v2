import {
  INTENT_STATUSES,
  isValidCreditAmount,
  isValidMoney,
} from "@lemnaria/configurator-domain";
import type {
  IntentStatus,
  ProviderEvent,
} from "@lemnaria/configurator-domain";

import { readInt8Text } from "./credit-ledger-store.js";
import type { Row } from "./neon-row-guards.js";
import {
  attachPaymentIdStatement,
  createIntentStatement,
  intentStatement,
  moveIntentStatement,
  recordEventStatement,
  settlementStatements,
} from "./payment-intent-statements.js";
import {
  PaymentIntentStoreError,
  answerForHeldIntent,
  answerForUnattached,
  answerForUnmoved,
  answerForUnsentEvent,
  copyOfEvent,
  copyOfRequest,
  isProviderPaymentId,
  isSendableText,
  judgeSettlement,
  requireIntentRequest,
  requireUnledgeredMove,
} from "./payment-intent-store.js";
import type {
  AttachOutcome,
  CreateIntentOutcome,
  IntentMove,
  MoveOutcome,
  PaymentAttachment,
  PaymentIntentOperation,
  PaymentIntentRequest,
  PaymentIntentStore,
  SettlementOutcome,
  SettlementStanding,
  StoredPaymentIntent,
} from "./payment-intent-store.js";
import { failureFactsOf, isUniqueViolationOf } from "./scoped-failure-facts.js";
import type {
  ExecutionOptions,
  NeonStatement,
  ScopedExecutor,
  StatementListBuilder,
} from "./scoped-executor.js";

/** The check a balance past the safe-integer range fails (`0065`). */
const BALANCE_RANGE_CONSTRAINT = "credit_balances_balance_is_safe";
/** SQLSTATE class 23's check violation. */
const CHECK_VIOLATION = "23514";
/** The global key of `0066`: one provider payment is one intent, whichever organization holds it. */
const PAYMENT_ID_CONSTRAINT = "payment_intents_provider_payment_id_is_unique";

// A stricter level raises on a concurrent conflict, and a settlement relies on each statement seeing the newest rows.
// Every write keeps the default repeat policy: each is keyed, so a re-sent committed write moves nothing twice.
const READ_COMMITTED: ExecutionOptions = { isolation: "ReadCommitted" };

type Replies = readonly (readonly Row[])[];

interface Send {
  readonly operation: PaymentIntentOperation;
  readonly build: StatementListBuilder<NeonStatement>;
}

/** `PaymentIntentStore` on Neon Postgres, for the one organization its executor is bound to. */
export class NeonPaymentIntentStore implements PaymentIntentStore {
  private readonly executor: ScopedExecutor<NeonStatement>;

  constructor(executor: ScopedExecutor<NeonStatement>) {
    this.executor = executor;
  }

  async createPendingIntent(
    request: PaymentIntentRequest,
  ): Promise<CreateIntentOutcome> {
    const wanted = copyOfRequest(request);
    requireIntentRequest(wanted);
    const operation = "create a payment intent";
    const [inserted, held] = await this.send({
      operation,
      build: (scope) => [
        createIntentStatement(scope, wanted),
        intentStatement(scope, wanted.orderRef),
      ],
    });
    if (hasOneRow(inserted, operation)) return { kind: "created" };
    const intent = intentIn(held, operation);
    if (intent === undefined) throw new PaymentIntentStoreError(operation);
    return answerForHeldIntent(intent, wanted);
  }

  async attachProviderPaymentId({
    orderRef,
    providerPaymentId,
  }: PaymentAttachment): Promise<AttachOutcome> {
    if (!isProviderPaymentId(providerPaymentId)) {
      return { kind: "invalid-payment-id" };
    }
    if (!isSendableText(orderRef)) return { kind: "no-intent" };
    const attachment = { orderRef, providerPaymentId };
    const replies = await this.sendAttach(attachment);
    if (replies === "payment-id-taken") return { kind: replies };
    const operation = "attach a payment id";
    const [attached, held] = replies;
    if (hasOneRow(attached, operation)) return { kind: "attached" };
    const intent = intentIn(held, operation);
    const unattached = answerForUnattached(intent, attachment);
    if (unattached) return unattached;
    throw new PaymentIntentStoreError(operation);
  }

  private async sendAttach(
    attachment: PaymentAttachment,
  ): Promise<Replies | "payment-id-taken"> {
    try {
      return await this.executor.queryAll(
        (scope) => [
          attachPaymentIdStatement(scope, attachment),
          intentStatement(scope, attachment.orderRef),
        ],
        READ_COMMITTED,
      );
    } catch (failure) {
      if (isUniqueViolationOf(failure, PAYMENT_ID_CONSTRAINT)) {
        return "payment-id-taken";
      }
      throw storeFailureFrom("attach a payment id", failure);
    }
  }

  async findIntent(orderRef: string): Promise<StoredPaymentIntent | undefined> {
    if (!isSendableText(orderRef)) return undefined;
    const operation = "read a payment intent";
    const [held] = await this.send({
      operation,
      build: (scope) => [intentStatement(scope, orderRef)],
    });
    return intentIn(held, operation);
  }

  async transition({ orderRef, to }: IntentMove): Promise<MoveOutcome> {
    const move = { orderRef, to };
    requireUnledgeredMove(move);
    if (!isSendableText(orderRef)) return { kind: "no-intent" };
    const operation = "move a payment intent";
    const [moved, held] = await this.send({
      operation,
      build: (scope) => [
        moveIntentStatement(scope, move),
        intentStatement(scope, orderRef),
      ],
    });
    if (hasOneRow(moved, operation)) return { kind: "moved" };
    const unmoved = answerForUnmoved(intentIn(held, operation), move);
    if (unmoved) return unmoved;
    throw new PaymentIntentStoreError(operation);
  }

  async settleProviderEvent(event: ProviderEvent): Promise<SettlementOutcome> {
    const received = copyOfEvent(event);
    const unsent = answerForUnsentEvent(received);
    if (unsent) return unsent;
    let replies: Replies;
    try {
      replies = await this.executor.queryAll(
        (scope) => [
          recordEventStatement(scope, received),
          ...settlementStatements(scope, received),
        ],
        READ_COMMITTED,
      );
    } catch (failure) {
      return refusedSettlement(failure);
    }
    const kind = judgeSettlement(received, standingFrom(replies));
    if (kind === undefined) {
      throw new PaymentIntentStoreError("settle a provider event");
    }
    return { kind };
  }

  /** Every failure leaves as a store error holding a built cause, never the driver's own (ADR 0146). */
  private async send({ operation, build }: Send): Promise<Replies> {
    try {
      return await this.executor.queryAll(build, READ_COMMITTED);
    } catch (failure) {
      throw storeFailureFrom(operation, failure);
    }
  }
}

function storeFailureFrom(
  operation: PaymentIntentOperation,
  failure: unknown,
): PaymentIntentStoreError {
  return new PaymentIntentStoreError(operation, {
    cause: failureFactsOf(failure).cause,
  });
}

/** The two constraints that roll a settlement back with a name of their own; any other failure is a store error. */
function refusedSettlement(failure: unknown): SettlementOutcome {
  if (isUniqueViolationOf(failure, PAYMENT_ID_CONSTRAINT)) {
    return { kind: "payment-id-taken" };
  }
  if (isBalanceOutOfRange(failure)) {
    return { kind: "refused", code: "BALANCE_OUT_OF_RANGE" };
  }
  throw storeFailureFrom("settle a provider event", failure);
}

function isBalanceOutOfRange(failure: unknown): boolean {
  const { code, constraint } = failureFactsOf(failure);
  return code === CHECK_VIOLATION && constraint === BALANCE_RANGE_CONSTRAINT;
}

/** The replies are the dedupe insert's, the transition's, the ledger statement's where there is one, and the read's. */
function standingFrom(replies: Replies): SettlementStanding {
  const operation = "settle a provider event";
  const [, moved, ...rest] = replies;
  const read = rest.pop();
  const [appended] = rest;
  const effects = {
    hasMoved: hasOneRow(moved, operation),
    hasAppended: appended !== undefined && hasOneRow(appended, operation),
  };
  const intent = intentIn(read, operation);
  if (intent === undefined) return effects;
  const granted = creditsIn(read?.[0], "granted_credits");
  const reversed = creditsIn(read?.[0], "reversed_credits");
  return {
    ...effects,
    intent,
    ...(granted === undefined ? {} : { grantedCredits: granted }),
    ...(reversed === undefined ? {} : { reversedCredits: reversed }),
  };
}

/** A write returns its one row or none; a reply that is neither is no answer. */
function hasOneRow(
  rows: readonly Row[] | undefined,
  operation: PaymentIntentOperation,
): boolean {
  if (rows === undefined || rows.length > 1) {
    throw new PaymentIntentStoreError(operation);
  }
  return rows.length === 1;
}

/** `null` is an entry the ledger does not hold. */
function creditsIn(row: Row | undefined, column: string): number | undefined {
  const credits = row?.[column];
  if (credits === null) return undefined;
  if (isValidCreditAmount(credits)) return credits;
  throw new PaymentIntentStoreError("settle a provider event");
}

/** No row is no intent. A row the table's checks would not admit is no answer. */
function intentIn(
  rows: readonly Row[] | undefined,
  operation: PaymentIntentOperation,
): StoredPaymentIntent | undefined {
  if (rows === undefined || rows.length > 1) {
    throw new PaymentIntentStoreError(operation);
  }
  const [row] = rows;
  return row === undefined ? undefined : intentFrom(row, operation);
}

function intentFrom(
  row: Row,
  operation: PaymentIntentOperation,
): StoredPaymentIntent {
  const refusal = () => new PaymentIntentStoreError(operation);
  const money = {
    amountMinor: readInt8Text(row["amount_minor"], refusal),
    currency: row["currency"],
  };
  const credits = row["credits"];
  if (!isValidMoney(money) || !isValidCreditAmount(credits)) throw refusal();
  const intent: StoredPaymentIntent = {
    accountId: textIn(row, "account_id", refusal),
    orderRef: textIn(row, "order_ref", refusal),
    provider: textIn(row, "provider", refusal),
    packId: textIn(row, "pack_id", refusal),
    credits,
    money,
    status: statusIn(row, refusal),
  };
  if (row["provider_payment_id"] === null) return intent;
  const providerPaymentId = textIn(row, "provider_payment_id", refusal);
  return { ...intent, providerPaymentId };
}

function textIn(row: Row, column: string, refusal: () => Error): string {
  const value = row[column];
  if (typeof value === "string" && value !== "") return value;
  throw refusal();
}

function statusIn(row: Row, refusal: () => Error): IntentStatus {
  const status = INTENT_STATUSES.find((known) => known === row["status"]);
  if (status === undefined) throw refusal();
  return status;
}
