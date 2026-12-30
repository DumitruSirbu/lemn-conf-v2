// One provider-neutral port, one adapter per provider, chosen by a routing table in configuration (roadmap §3
// "P3's payment port", ADR 0200). The types encode what maib's documented behaviour forces on every adapter.

export const PAYMENT_STATUSES = Object.freeze([
  "pending",
  "succeeded",
  "declined",
  "refunded",
] as const);

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** What a hosted checkout page can end in. */
export type CheckoutResult = Extract<PaymentStatus, "succeeded" | "declined">;

/** `amountMinor` is a positive safe integer in the currency's minor unit; `currency` is ISO 4217. */
export interface Money {
  readonly amountMinor: number;
  readonly currency: string;
}

/** What a payment is for; the routing table picks a provider per line. */
export const REVENUE_LINES = Object.freeze([
  "consumer-credits",
  "b2b-subscription",
  "lead-fee",
  "featured-placement",
] as const);

export type RevenueLine = (typeof REVENUE_LINES)[number];

export interface ProviderCapabilities {
  readonly recurring: boolean;
  readonly merchantOfRecord: boolean;
  readonly revenueLines: readonly RevenueLine[];
}

export interface CheckoutRequest {
  readonly orderRef: string;
  readonly money: Money;
  readonly returnUrl: string;
}

/** The first payment on the hosted page registers the card; the platform never renders card fields (SAQ A). */
export type CardRegistrationRequest = CheckoutRequest;

export interface CheckoutSession {
  readonly providerPaymentId: string;
  readonly redirectUrl: string;
}

/** `registrationPaymentId` is the payment that registered the card; the card is saved once its page succeeded. */
export interface SavedCardCharge {
  readonly orderRef: string;
  readonly money: Money;
  readonly registrationPaymentId: string;
}

export interface RefundRequest {
  readonly providerPaymentId: string;
}

/**
 * `unknown` (a timeout or a 5xx) is recorded and flagged for manual reconciliation, and never retried: maib's
 * recurring charge has no idempotency key, so a blind retry can charge twice.
 */
export type ChargeOutcome =
  | { readonly kind: "succeeded"; readonly providerPaymentId: string }
  | { readonly kind: "declined"; readonly providerPaymentId?: string }
  | { readonly kind: "unknown" };

/**
 * One refund per payment. The credit ledger enforces its half (`ALREADY_REVERSED`) and the mock enforces the
 * payment's; real adapters get the monotonic intent status in W2.
 */
export type RefundOutcome =
  | { readonly kind: "refunded" }
  | {
      readonly kind: "refused";
      readonly code: "ALREADY_REFUNDED" | "NOT_REFUNDABLE";
    }
  | { readonly kind: "unknown" };

export interface PaymentReading {
  readonly providerPaymentId: string;
  readonly orderRef: string;
  readonly status: PaymentStatus;
  readonly money: Money;
}

export interface PaymentGateway {
  readonly provider: string;
  readonly capabilities: ProviderCapabilities;
  startCheckout(request: CheckoutRequest): Promise<CheckoutSession>;
  registerCardForRecurring(
    request: CardRegistrationRequest,
  ): Promise<CheckoutSession>;
  chargeSavedCard(request: SavedCardCharge): Promise<ChargeOutcome>;
  refund(request: RefundRequest): Promise<RefundOutcome>;
  /** Rejects with `UnknownPaymentError` when the provider does not know the payment. */
  fetchPayment(providerPaymentId: string): Promise<PaymentReading>;
}

/** The callback exactly as received: the signature covers the body bytes, so it is never re-serialised. */
export interface RawProviderEvent {
  readonly body: string;
  readonly headers: Readonly<Record<string, string>>;
}

/** The event table inserts on `(provider, dedupeKey)` and drops repeats, so `dedupeKey` is unique per provider. */
export interface ProviderEvent {
  readonly provider: string;
  readonly dedupeKey: string;
  readonly providerPaymentId: string;
  readonly orderRef: string;
  readonly status: PaymentStatus;
  readonly money: Money;
}

export interface ProviderEventVerifier {
  /** Throws `ProviderEventRejectedError` on a bad or missing signature or an unreadable body; never partial. */
  verify(raw: RawProviderEvent): ProviderEvent;
}

export class ProviderEventRejectedError extends Error {
  constructor(reason: string) {
    super(`Provider event rejected: ${reason}`);
    this.name = "ProviderEventRejectedError";
  }
}

export class UnknownPaymentError extends Error {
  constructor(providerPaymentId: string) {
    super(`No payment ${providerPaymentId}`);
    this.name = "UnknownPaymentError";
  }
}

export class InvalidMoneyError extends Error {
  constructor() {
    super(
      "Money must be a positive integer minor-unit amount and a three-letter ISO 4217 currency",
    );
    this.name = "InvalidMoneyError";
  }
}

export class InvalidOrderRefError extends Error {
  constructor() {
    super("An order reference must be a non-empty string");
    this.name = "InvalidOrderRefError";
  }
}

export class DuplicatePaymentIdError extends Error {
  constructor(providerPaymentId: string) {
    super(`Payment id ${providerPaymentId} was issued twice`);
    this.name = "DuplicatePaymentIdError";
  }
}

const CURRENCY_PATTERN = /^[A-Z]{3}$/;

export function isPaymentStatus(value: unknown): value is PaymentStatus {
  return PAYMENT_STATUSES.some((status) => status === value);
}

export function isRevenueLine(value: unknown): value is RevenueLine {
  return REVENUE_LINES.some((line) => line === value);
}

/** Takes anything a parsed body may hold; a getter or proxy trap that raises does raise through it. */
export function isValidMoney(money: unknown): money is Money {
  if (typeof money !== "object" || money === null) return false;
  const { amountMinor, currency } = money as Record<string, unknown>;
  return (
    typeof amountMinor === "number" &&
    Number.isSafeInteger(amountMinor) &&
    amountMinor > 0 &&
    typeof currency === "string" &&
    CURRENCY_PATTERN.test(currency)
  );
}

export function assertValidMoney(money: unknown): asserts money is Money {
  if (!isValidMoney(money)) throw new InvalidMoneyError();
}

export function assertValidOrderRef(
  orderRef: unknown,
): asserts orderRef is string {
  if (typeof orderRef !== "string" || orderRef === "")
    throw new InvalidOrderRefError();
}
