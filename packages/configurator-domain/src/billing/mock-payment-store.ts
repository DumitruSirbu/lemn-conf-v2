import {
  DuplicatePaymentIdError,
  UnknownPaymentError,
  type Money,
  type PaymentReading,
  type PaymentStatus,
} from "./payment-gateway.js";

// The mock provider's own record of payments. It copies money in and out so a caller's object and the
// provider's record never alias each other.

export type PaymentOrigin = "checkout" | "registration" | "charge";

export interface PaymentRecord {
  readonly orderRef: string;
  readonly money: Money;
  readonly origin: PaymentOrigin;
  status: PaymentStatus;
}

export interface NewPayment {
  readonly orderRef: string;
  readonly money: Money;
  readonly origin: PaymentOrigin;
  readonly status: PaymentStatus;
}

export interface PaymentStore {
  /** Returns the new payment's id; throws `DuplicatePaymentIdError` if the id source repeats one. */
  record(payment: NewPayment): string;
  /** Throws `UnknownPaymentError`. The record is live: changing its `status` changes the payment. */
  paymentOf(providerPaymentId: string): PaymentRecord;
  read(providerPaymentId: string): PaymentReading;
}

export function createPaymentStore(nextPaymentId: () => string): PaymentStore {
  return new InMemoryPaymentStore(nextPaymentId);
}

class InMemoryPaymentStore implements PaymentStore {
  private readonly payments = new Map<string, PaymentRecord>();

  constructor(private readonly nextPaymentId: () => string) {}

  record(payment: NewPayment): string {
    const providerPaymentId = this.nextPaymentId();
    if (this.payments.has(providerPaymentId))
      throw new DuplicatePaymentIdError(providerPaymentId);
    const money = copyMoney(payment.money);
    this.payments.set(providerPaymentId, { ...payment, money });
    return providerPaymentId;
  }

  paymentOf(providerPaymentId: string): PaymentRecord {
    const record = this.payments.get(providerPaymentId);
    if (!record) throw new UnknownPaymentError(providerPaymentId);
    return record;
  }

  read(providerPaymentId: string): PaymentReading {
    const { orderRef, status, money } = this.paymentOf(providerPaymentId);
    return { providerPaymentId, orderRef, status, money: copyMoney(money) };
  }
}

function copyMoney(money: Money): Money {
  return { amountMinor: money.amountMinor, currency: money.currency };
}
