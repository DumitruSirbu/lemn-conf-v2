// A checkout, the provider's events for it and what the ledger then holds: what the intent contract and the live
// settlement cases share.
import { grantKeyOf, reversalKeyOf } from "@lemnaria/configurator-domain";
import type {
  PaymentStatus,
  ProviderEvent,
} from "@lemnaria/configurator-domain";

import type {
  CreditLedgerStore,
  StoredCreditEntry,
} from "../../src/credit-ledger-store.js";
import type {
  PaymentIntentRequest,
  PaymentIntentStore,
  SettlementOutcome,
  StoredPaymentIntent,
} from "../../src/payment-intent-store.js";

export const CREDITS = 5;
export const MONEY = { amountMinor: 9_900, currency: "MDL" } as const;

/** Whose side of the database a row is planted on or looked for. */
export type PaymentHolder = "own" | "rival";

export interface EventKey {
  readonly provider: string;
  readonly dedupeKey: string;
}

export interface PaymentIntentContractSubject {
  /** A store bound to one organization, over the database the rival's store shares. */
  readonly createStore: () => PaymentIntentStore;
  /** A store bound to another organization of the same database. */
  readonly createRivalStore: () => PaymentIntentStore;
  readonly createLedger: (holder: PaymentHolder) => CreditLedgerStore;
  /** Ids no earlier test used: a payment id and an event key are global. */
  readonly newAccountId: () => string;
  readonly newOrderRef: () => string;
  readonly newPaymentId: () => string;
  /** Overwrites the balance row of an account of the first organization. */
  readonly plantBalance: (accountId: string, balance: number) => Promise<void>;
  /** Which of the two organizations holds the event's row, if either does. */
  readonly eventHolderOf: (
    event: EventKey,
  ) => Promise<PaymentHolder | undefined>;
}

export interface Checkout {
  readonly request: PaymentIntentRequest;
  readonly paymentId: string;
}

/** A request no store has seen, with the payment id its events will carry. */
export function newCheckout(
  subject: PaymentIntentContractSubject,
  change: Partial<PaymentIntentRequest> = {},
): Checkout {
  const request = {
    accountId: subject.newAccountId(),
    orderRef: subject.newOrderRef(),
    provider: "mock",
    packId: "starter",
    credits: CREDITS,
    money: MONEY,
    ...change,
  };
  return { request, paymentId: subject.newPaymentId() };
}

/** A checkout whose pending intent the first organization's store holds. */
export async function openCheckout(
  subject: PaymentIntentContractSubject,
  change: Partial<PaymentIntentRequest> = {},
): Promise<Checkout> {
  const checkout = newCheckout(subject, change);
  await subject.createStore().createPendingIntent(checkout.request);
  return checkout;
}

/** The provider's event of `status` for a checkout, keyed as the mock keys it. */
export function eventOf(
  { request, paymentId }: Checkout,
  status: PaymentStatus,
  change: Partial<ProviderEvent> = {},
): ProviderEvent {
  return {
    provider: request.provider,
    dedupeKey: `${paymentId}:${status}`,
    providerPaymentId: paymentId,
    orderRef: request.orderRef,
    status,
    money: request.money,
    ...change,
  };
}

export function nameOf(outcome: SettlementOutcome): string {
  return outcome.kind === "refused" ? outcome.code : outcome.kind;
}

export interface CheckoutState {
  readonly intent: StoredPaymentIntent | undefined;
  readonly balance: number;
  readonly entries: readonly StoredCreditEntry[];
}

export async function stateOf(
  subject: PaymentIntentContractSubject,
  { request }: Checkout,
): Promise<CheckoutState> {
  const ledger = subject.createLedger("own");
  const entries = await ledger.readLedger(request.accountId);
  return {
    intent: await subject.createStore().findIntent(request.orderRef),
    balance: await ledger.readBalance(request.accountId),
    entries: [...entries].sort((a, b) =>
      a.idempotencyKey < b.idempotencyKey ? -1 : 1,
    ),
  };
}

export function grantEntryOf({ request, paymentId }: Checkout) {
  return {
    kind: "grant",
    idempotencyKey: grantKeyOf(request.provider, paymentId),
    credits: request.credits,
  } as const;
}

export function reversalEntryOfCheckout(
  { request, paymentId }: Checkout,
  credits = request.credits,
) {
  return {
    kind: "reversal",
    idempotencyKey: reversalKeyOf(request.provider, paymentId),
    credits,
    reversesKey: grantKeyOf(request.provider, paymentId),
  } as const;
}
