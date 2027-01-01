import {
  isAllowedIntentTransition,
  isPaymentStatus,
  isValidCreditAmount,
  isValidMoney,
} from "@lemnaria/configurator-domain";
import type {
  IntentStatus,
  Money,
  PaymentReading,
  ProviderEvent,
} from "@lemnaria/configurator-domain";

import { requireAccountIdShape } from "./account-id-shape.js";

export type PaymentIntentOperation =
  | "create a payment intent"
  | "attach a payment id"
  | "read a payment intent"
  | "move a payment intent"
  | "settle a provider event";

export interface PaymentIntentRequest {
  readonly accountId: string;
  readonly orderRef: string;
  readonly provider: string;
  readonly packId: string;
  readonly credits: number;
  readonly money: Money;
}

export interface StoredPaymentIntent extends PaymentIntentRequest {
  readonly status: IntentStatus;
  readonly providerPaymentId?: string;
}

export interface PaymentAttachment {
  readonly orderRef: string;
  readonly providerPaymentId: string;
}

/** The statuses that move no credits. A move to `succeeded` or `refunded` is made only by a settlement. */
export type UnledgeredStatus = Extract<IntentStatus, "declined" | "unknown">;

export interface IntentMove {
  readonly orderRef: string;
  readonly to: UnledgeredStatus;
}

/** What a provider says of one payment: an event without its dedupe key, or a reading fetched from the provider. */
export type SettlementReading = PaymentReading & { readonly provider: string };

export type CreateIntentOutcome =
  | { readonly kind: "created" }
  | { readonly kind: "existing"; readonly intent: StoredPaymentIntent }
  | { readonly kind: "order-ref-conflict" };

export interface AttachOutcome {
  readonly kind:
    | "attached"
    | "no-intent"
    | "payment-id-mismatch"
    | "payment-id-taken"
    | "invalid-payment-id";
}

export interface MoveOutcome {
  readonly kind:
    | "moved"
    | "already-settled"
    | "no-intent"
    | "transition-refused";
}

/**
 * `recorded`: a `pending` or `declined` reading, or a `refunded` one of a payment nothing was granted for.
 * `already-settled`: the intent already holds what the reading reports, or this call moved it to `refunded` and its
 * grant had already been reversed in full through `reverse()`. `partial-reversal-held`: the payment is refunded and the
 * ledger holds a smaller reversal of its grant, so credits of it remain.
 */
export type SettlementKind =
  | "granted"
  | "reversed"
  | "recorded"
  | "already-settled"
  | "partial-reversal-held"
  | "no-intent"
  | "provider-mismatch"
  | "payment-id-mismatch"
  | "money-mismatch"
  | "transition-refused";

/**
 * `invalid-event` is answered before anything is sent, and so is the `no-intent` of an order reference that cannot be
 * sent, which records no event. `payment-id-taken` and the refusal roll the whole settlement back.
 */
export type SettlementOutcome =
  | {
      readonly kind: SettlementKind | "payment-id-taken" | "invalid-event";
    }
  | { readonly kind: "refused"; readonly code: "BALANCE_OUT_OF_RANGE" };

/** One organization's payment intents and the provider events that settle them. */
export interface PaymentIntentStore {
  /** Written before the provider is called. A repeat of the same request answers the intent held. */
  createPendingIntent(
    request: PaymentIntentRequest,
  ): Promise<CreateIntentOutcome>;
  /** Sets the provider's payment id where the intent holds none. */
  attachProviderPaymentId(
    attachment: PaymentAttachment,
  ): Promise<AttachOutcome>;
  findIntent(orderRef: string): Promise<StoredPaymentIntent | undefined>;
  transition(move: IntentMove): Promise<MoveOutcome>;
  /**
   * Records a verified event, moves its intent and grants or reverses its credits, all or nothing. The caller has
   * verified the event's signature: nothing here does.
   */
  settleProviderEvent(event: ProviderEvent): Promise<SettlementOutcome>;
}

/** The database gave no trustworthy answer: it refused the statement, did not answer, or answered with something that
 *  cannot be true of these tables. Its `cause`, when present, is a `ReducedCause`, never the driver's own error. */
export class PaymentIntentStoreError extends Error {
  readonly operation: PaymentIntentOperation;

  constructor(operation: PaymentIntentOperation, options?: ErrorOptions) {
    super(
      `The payment-intent store could not ${operation}: the database gave no trustworthy answer.`,
      options,
    );
    this.name = "PaymentIntentStoreError";
    this.operation = operation;
  }
}

// The column checks of `0066` and `0067`.
const ORDER_REF_SHAPE = /^[A-Za-z0-9_-]{21}$/;
const PROVIDER_SHAPE = /^[a-z][a-z0-9-]{0,39}$/;
const PACK_ID_SHAPE = /^[a-z0-9-]{1,40}$/;
const PAYMENT_ID_SHAPE = /^[A-Za-z0-9:_-]{1,150}$/;
const DEDUPE_KEY_SHAPE = /^[!-~]{1,255}$/;

const LONE_SURROGATE = /\p{Surrogate}/u;

/**
 * Text the database can be asked about: no NUL and no surrogate without its pair. An order reference that is not is
 * one nothing can be stored under, so the stores answer it as unknown without sending it.
 */
export function isSendableText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\u0000") &&
    !LONE_SURROGATE.test(value)
  );
}

function hasShape(value: unknown, shape: RegExp): value is string {
  return typeof value === "string" && shape.test(value);
}

export function isProviderPaymentId(value: unknown): value is string {
  return hasShape(value, PAYMENT_ID_SHAPE);
}

/** Throws for what no caller may send. The values are left out of the message. */
export function requireIntentRequest(request: PaymentIntentRequest): void {
  requireAccountIdShape(request.accountId, "create a payment intent");
  const isStorable =
    hasShape(request.orderRef, ORDER_REF_SHAPE) &&
    hasShape(request.provider, PROVIDER_SHAPE) &&
    hasShape(request.packId, PACK_ID_SHAPE) &&
    isValidCreditAmount(request.credits) &&
    isValidMoney(request.money);
  if (!isStorable) {
    throw new Error(
      "Refusing to create a payment intent: its order reference, provider, pack, credits or money is not storable.",
    );
  }
}

export function requireUnledgeredMove({ to }: IntentMove): void {
  const status: string = to;
  if (status === "declined" || status === "unknown") return;
  throw new Error(
    "Refusing to move a payment intent: only a settlement moves it to a status that moves credits.",
  );
}

/** Whether every field of a reading can be sent, stored and compared. */
export function isSettleableReading(reading: SettlementReading): boolean {
  return hasStorableFields(reading) && isSendableText(reading.orderRef);
}

export function isSettleableEvent(event: ProviderEvent): boolean {
  return (
    hasShape(event.dedupeKey, DEDUPE_KEY_SHAPE) && isSettleableReading(event)
  );
}

/** What a settlement answers without sending anything; `undefined` for an event that is sent. */
export function answerForUnsentEvent(
  event: ProviderEvent,
): SettlementOutcome | undefined {
  if (isSettleableEvent(event)) return undefined;
  const isOnlyItsReference =
    hasShape(event.dedupeKey, DEDUPE_KEY_SHAPE) &&
    hasStorableFields(event) &&
    typeof event.orderRef === "string";
  return { kind: isOnlyItsReference ? "no-intent" : "invalid-event" };
}

/** Every field but the order reference, which has no shape here: an unknown one is answered `no-intent`. */
function hasStorableFields({
  provider,
  providerPaymentId,
  status,
  money,
}: SettlementReading): boolean {
  return (
    hasShape(provider, PROVIDER_SHAPE) &&
    isProviderPaymentId(providerPaymentId) &&
    isPaymentStatus(status) &&
    isValidMoney(money)
  );
}

/** One copy of the fields, money included: a caller may change its object while a retry waits. */
export function copyOfEvent({
  provider,
  dedupeKey,
  providerPaymentId,
  orderRef,
  status,
  money: { amountMinor, currency },
}: ProviderEvent): ProviderEvent {
  const money = { amountMinor, currency };
  return {
    provider,
    dedupeKey,
    providerPaymentId,
    orderRef,
    status,
    money,
  };
}

export function copyOfRequest({
  accountId,
  orderRef,
  provider,
  packId,
  credits,
  money: { amountMinor, currency },
}: PaymentIntentRequest): PaymentIntentRequest {
  const money = { amountMinor, currency };
  return { accountId, orderRef, provider, packId, credits, money };
}

/** What a create answers when the order reference is taken. The status is not part of what was asked for. */
export function answerForHeldIntent(
  held: StoredPaymentIntent,
  request: PaymentIntentRequest,
): CreateIntentOutcome {
  const isSameRequest =
    held.accountId === request.accountId &&
    held.provider === request.provider &&
    held.packId === request.packId &&
    held.credits === request.credits &&
    isSameMoney(held.money, request.money);
  return isSameRequest
    ? { kind: "existing", intent: held }
    : { kind: "order-ref-conflict" };
}

/** What an attach that wrote nothing answers; `undefined` when the intent read should have taken the id. */
export function answerForUnattached(
  intent: StoredPaymentIntent | undefined,
  { providerPaymentId }: PaymentAttachment,
): AttachOutcome | undefined {
  if (intent === undefined) return { kind: "no-intent" };
  const held = intent.providerPaymentId;
  if (held === undefined || held === providerPaymentId) return undefined;
  return { kind: "payment-id-mismatch" };
}

/** What a move that wrote nothing answers; `undefined` when the intent read should have moved. */
export function answerForUnmoved(
  intent: StoredPaymentIntent | undefined,
  { to }: IntentMove,
): MoveOutcome | undefined {
  if (intent === undefined) return { kind: "no-intent" };
  if (intent.status === to) return { kind: "already-settled" };
  return isAllowedIntentTransition(intent.status, to)
    ? undefined
    : { kind: "transition-refused" };
}

/** What one settlement did, and what it then read. */
export interface SettlementStanding {
  /** Whether this call moved the intent. */
  readonly hasMoved: boolean;
  /** Whether this call appended the grant or the reversal. */
  readonly hasAppended: boolean;
  /** The intent as read after the writes; absent when the order reference names none. */
  readonly intent?: StoredPaymentIntent;
  /** The credits of the grant the ledger holds for the reading's payment. */
  readonly grantedCredits?: number;
  /** The credits of the reversal the ledger holds of that grant. */
  readonly reversedCredits?: number;
}

/**
 * Names what a settlement came to. `undefined` is an answer that cannot be true, such as a succeeded intent with no
 * grant: the caller throws, so that a paid payment is never answered as handled when it was not.
 */
export function judgeSettlement(
  reading: SettlementReading,
  standing: SettlementStanding,
): SettlementKind | undefined {
  if (standing.hasAppended) {
    return reading.status === "refunded" ? "reversed" : "granted";
  }
  const { intent } = standing;
  if (intent === undefined) return "no-intent";
  const mismatch = mismatchOf(intent, reading);
  if (mismatch) return mismatch;
  if (intent.status === reading.status) {
    return judgeHeldStatus(reading.status, standing);
  }
  return isAllowedIntentTransition(intent.status, reading.status)
    ? undefined
    : "transition-refused";
}

/** In this order: the provider, then the payment id, which may still be unset, then the money. */
function mismatchOf(
  intent: StoredPaymentIntent,
  { provider, providerPaymentId, money }: SettlementReading,
): SettlementKind | undefined {
  if (intent.provider !== provider) return "provider-mismatch";
  const held = intent.providerPaymentId;
  if (held !== undefined && held !== providerPaymentId) {
    return "payment-id-mismatch";
  }
  return isSameMoney(intent.money, money) ? undefined : "money-mismatch";
}

/** The intent holds the status the reading reports, whether this call gave it or an earlier one. */
function judgeHeldStatus(
  status: SettlementReading["status"],
  standing: SettlementStanding,
): SettlementKind | undefined {
  switch (status) {
    case "pending":
      return "recorded";
    case "declined":
      return standing.hasMoved ? "recorded" : "already-settled";
    case "succeeded":
      return standing.grantedCredits === undefined
        ? undefined
        : "already-settled";
    case "refunded":
      return judgeRefunded(standing);
  }
}

// A partial reversal keeps its own name on every repeat: a retried delivery must not report the refund as complete.
function judgeRefunded({
  hasMoved,
  grantedCredits,
  reversedCredits,
}: SettlementStanding): SettlementKind | undefined {
  if (grantedCredits === undefined) {
    return hasMoved ? "recorded" : "already-settled";
  }
  if (reversedCredits === undefined) return undefined;
  return reversedCredits < grantedCredits
    ? "partial-reversal-held"
    : "already-settled";
}

function isSameMoney(a: Money, b: Money): boolean {
  return a.amountMinor === b.amountMinor && a.currency === b.currency;
}
