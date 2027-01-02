import {
  createMockVerifier,
  MOCK_PROVIDER,
  signCallback,
  type Signer,
} from "./mock-callback.js";
import {
  createPaymentStore,
  type PaymentRecord,
  type PaymentStore,
} from "./mock-payment-store.js";
import {
  assertValidMoney,
  assertValidOrderRef,
  REVENUE_LINES,
  type CardRegistrationRequest,
  type ChargeOutcome,
  type CheckoutRequest,
  type CheckoutResult,
  type CheckoutSession,
  type PaymentGateway,
  type PaymentReading,
  type ProviderEventVerifier,
  type RawProviderEvent,
  type RefundOutcome,
  type RefundRequest,
  type SavedCardCharge,
} from "./payment-gateway.js";

// A full adapter of the port, not a bypass: staging and tests run checkout, the signed callback, the event
// dedupe and the ledger entry exactly as a real provider's would (backlog 383, roadmap §3, ADR 0200). Signing
// and ids are injected so the domain stays I/O-free. apps/web refuses the mock in production on the payment
// path, not at process startup.

const MOCK_HOSTED_PAGE_URL = "https://mock-payments.invalid/pay";

export interface MockPaymentDependencies {
  readonly sign: Signer;
  readonly nextPaymentId: () => string;
  /** The hosted page's address; absent, a placeholder one. A throw refuses the page and records no payment. */
  readonly hostedPageUrlOf?: (request: CheckoutRequest) => string;
}

export type ScriptedCharge = "succeeded" | "declined" | "unknown";

export interface MockPaymentProvider {
  readonly gateway: PaymentGateway;
  readonly verifier: ProviderEventVerifier;
  /** Simulates the hosted page: the returned callback is signed and passes `verifier`. */
  completeCheckout(
    providerPaymentId: string,
    result: CheckoutResult,
  ): RawProviderEvent;
  /** The callback `completeCheckout` signs, for a payment held elsewhere: nothing is read or recorded here. */
  signCompletion(
    payment: Omit<PaymentReading, "status">,
    result: CheckoutResult,
  ): RawProviderEvent;
  /** Charges consume scripted outcomes in order; with none left a charge succeeds. */
  scriptNextCharge(outcome: ScriptedCharge): void;
}

export function createMockPaymentProvider(
  dependencies: MockPaymentDependencies,
): MockPaymentProvider {
  const store = createPaymentStore(dependencies.nextPaymentId);
  const scriptedCharges: ScriptedCharge[] = [];

  return {
    gateway: createMockGateway({
      store,
      scriptedCharges,
      hostedPageUrlOf: dependencies.hostedPageUrlOf,
    }),
    verifier: createMockVerifier(dependencies.sign),
    completeCheckout: (providerPaymentId, result) => {
      settleCheckout(store, providerPaymentId, result);
      return signCallback(dependencies.sign, store.read(providerPaymentId));
    },
    signCompletion: (payment, result) =>
      signCallback(dependencies.sign, { ...payment, status: result }),
    scriptNextCharge: (outcome) => {
      scriptedCharges.push(outcome);
    },
  };
}

interface MockGatewayState {
  readonly store: PaymentStore;
  readonly scriptedCharges: ScriptedCharge[];
  readonly hostedPageUrlOf: MockPaymentDependencies["hostedPageUrlOf"];
}

function createMockGateway({
  store,
  scriptedCharges,
  hostedPageUrlOf,
}: MockGatewayState): PaymentGateway {
  const openHostedPage = (request: CheckoutRequest, origin: HostedPageOrigin) =>
    asPromise(() =>
      startHostedPage(store, { request, origin, hostedPageUrlOf }),
    );
  return {
    provider: MOCK_PROVIDER,
    capabilities: {
      recurring: true,
      merchantOfRecord: false,
      revenueLines: REVENUE_LINES,
    },
    startCheckout: (request: CheckoutRequest) =>
      openHostedPage(request, "checkout"),
    registerCardForRecurring: (request: CardRegistrationRequest) =>
      openHostedPage(request, "registration"),
    chargeSavedCard: (request) =>
      asPromise(() => chargeSavedCard(store, { request, scriptedCharges })),
    refund: (request) => asPromise(() => refund(store, request)),
    fetchPayment: (providerPaymentId) =>
      asPromise(() => store.read(providerPaymentId)),
  };
}

// The port is asynchronous; the mock's work is not. A throw inside `work` becomes a rejection, as with a real call.
function asPromise<Result>(work: () => Result): Promise<Result> {
  return new Promise((resolve) => {
    resolve(work());
  });
}

type HostedPageOrigin = "checkout" | "registration";

interface HostedPage {
  readonly request: CheckoutRequest;
  readonly origin: HostedPageOrigin;
  readonly hostedPageUrlOf: MockPaymentDependencies["hostedPageUrlOf"];
}

function startHostedPage(
  store: PaymentStore,
  { request, origin, hostedPageUrlOf }: HostedPage,
): CheckoutSession {
  assertValidMoney(request.money);
  assertValidOrderRef(request.orderRef);
  // Asked before the record, so that a refused address leaves no payment behind.
  const suppliedUrl = hostedPageUrlOf?.(request);
  const providerPaymentId = store.record({
    ...request,
    origin,
    status: "pending",
  });
  return {
    providerPaymentId,
    redirectUrl:
      suppliedUrl ?? placeholderPageUrl(providerPaymentId, request.returnUrl),
  };
}

function placeholderPageUrl(
  providerPaymentId: string,
  returnUrl: string,
): string {
  const returnQuery = encodeURIComponent(returnUrl);
  return `${MOCK_HOSTED_PAGE_URL}/${providerPaymentId}?return=${returnQuery}`;
}

function chargeSavedCard(
  store: PaymentStore,
  {
    request,
    scriptedCharges,
  }: { request: SavedCardCharge; scriptedCharges: ScriptedCharge[] },
): ChargeOutcome {
  // A scripted outcome is only consumed once the charge is recorded: any refusal or failure leaves it queued.
  assertValidMoney(request.money);
  assertValidOrderRef(request.orderRef);
  const registration = store.paymentOf(request.registrationPaymentId);
  if (!isSavedCard(registration)) return { kind: "declined" };

  const scripted = scriptedCharges[0] ?? "succeeded";
  const outcome = recordCharge(store, { request, scripted });
  scriptedCharges.shift();
  return outcome;
}

// A refunded registration also declines: a mock choice, the real provider's behaviour is unconfirmed.
function isSavedCard(registration: PaymentRecord): boolean {
  return (
    registration.origin === "registration" &&
    registration.status === "succeeded"
  );
}

// An `unknown` charge is still made: the "timed out but charged" case reconciliation exists for.
function recordCharge(
  store: PaymentStore,
  { request, scripted }: { request: SavedCardCharge; scripted: ScriptedCharge },
): ChargeOutcome {
  const status = scripted === "declined" ? "declined" : "succeeded";
  const providerPaymentId = store.record({
    ...request,
    origin: "charge",
    status,
  });
  if (scripted === "unknown") return { kind: "unknown" };
  return { kind: scripted, providerPaymentId };
}

function refund(store: PaymentStore, request: RefundRequest): RefundOutcome {
  const record = store.paymentOf(request.providerPaymentId);
  if (record.status === "refunded")
    return { kind: "refused", code: "ALREADY_REFUNDED" };
  if (record.status !== "succeeded")
    return { kind: "refused", code: "NOT_REFUNDABLE" };
  record.status = "refunded";
  return { kind: "refunded" };
}

// A settled payment keeps its first result: a later completion replays it, so the dedupe key stays stable.
function settleCheckout(
  store: PaymentStore,
  providerPaymentId: string,
  result: CheckoutResult,
): void {
  const record = store.paymentOf(providerPaymentId);
  if (record.status === "pending") record.status = result;
}
