import "server-only";

import { randomUUID } from "node:crypto";

import {
  createMockPaymentProvider,
  type CreditPack,
  type MockPaymentProvider,
  type PaymentRouting,
} from "@lemnaria/configurator-domain";

import {
  createMockSigner,
  MOCK_PAYMENT_SIGNING_SECRET_VARIABLE,
} from "@/lib/server/payments/mock-signer";
import {
  assertUsablePaymentOffer,
  SHIPPED_PAYMENT_OFFER,
  type PaymentOffer,
} from "@/lib/server/payments/payment-configuration";
import {
  MockPaymentProviderRefusedError,
  PAYMENT_PROVIDER_VARIABLE,
  selectPaymentProvider,
  type PaymentEnvironment,
} from "@/lib/server/payments/payment-selection";

export interface PaymentsOn {
  readonly kind: "on";
  readonly mock: MockPaymentProvider;
  readonly routing: PaymentRouting;
  readonly packs: readonly CreditPack[];
}

export type PaymentConfiguration = { readonly kind: "off" } | PaymentsOn;

const PAYMENTS_OFF = Object.freeze({ kind: "off" } as const);

// The line never holds the selector's value.
const UNRECOGNISED_SELECTION_LINE = `[payments] ${PAYMENT_PROVIDER_VARIABLE} selects no known provider, so payments are off.`;

/** Exported for the tests that need a fresh process. */
export const PAYMENT_PROCESS_STATE_KEY: unique symbol = Symbol.for(
  "lemnaria.paymentProcessState",
);

interface PaymentProcessState {
  paymentsOn?: PaymentsOn;
  hasReportedUnrecognisedSelection?: boolean;
}

interface HoldsPaymentProcessState {
  [PAYMENT_PROCESS_STATE_KEY]: PaymentProcessState | undefined;
}

/**
 * The process's payments, read on first use and never at import or build. Only a mock that was built is held, so a
 * refusal or a failure is met again by the next read.
 */
export function getPaymentConfiguration(): PaymentConfiguration {
  const state = paymentProcessState();
  if (
    state.paymentsOn !== undefined &&
    selectPaymentProvider(process.env) === "mock"
  ) {
    return state.paymentsOn;
  }
  const configuration = composePaymentConfiguration(process.env);
  if (configuration.kind === "on") state.paymentsOn = configuration;
  return configuration;
}

/** The environment is read in this order: the selection, whether it is production, and only then the secret. */
export function composePaymentConfiguration(
  environment: PaymentEnvironment,
  offer: PaymentOffer = SHIPPED_PAYMENT_OFFER,
): PaymentConfiguration {
  switch (selectPaymentProvider(environment)) {
    case "off":
      return PAYMENTS_OFF;
    case "unrecognised":
      reportUnrecognisedSelectionOnce();
      return PAYMENTS_OFF;
    case "mock-refused":
      throw new MockPaymentProviderRefusedError();
    case "mock":
      return paymentsOnWithMock(environment, offer);
  }
}

function paymentsOnWithMock(
  environment: PaymentEnvironment,
  { table, packs }: PaymentOffer,
): PaymentsOn {
  const mock = createMockPaymentProvider({
    sign: createMockSigner(signingSecretOf(environment)),
    // Random, never a counter: provider events are deduplicated across every process (ADR 0200 d3).
    nextPaymentId: () => `mock_${randomUUID()}`,
  });
  const routing = { table, adapters: [mock.gateway] };
  assertUsablePaymentOffer({ ...routing, packs });
  return { kind: "on", mock, routing, packs };
}

function signingSecretOf(environment: PaymentEnvironment): unknown {
  return Object.hasOwn(environment, MOCK_PAYMENT_SIGNING_SECRET_VARIABLE)
    ? environment[MOCK_PAYMENT_SIGNING_SECRET_VARIABLE]
    : undefined;
}

function reportUnrecognisedSelectionOnce(): void {
  const state = paymentProcessState();
  if (state.hasReportedUnrecognisedSelection) return;
  state.hasReportedUnrecognisedSelection = true;
  console.warn(UNRECOGNISED_SELECTION_LINE);
}

// On `globalThis`: a development server can load this module twice, and two mocks would not know each other's payments.
function paymentProcessState(): PaymentProcessState {
  const held = globalThis as unknown as HoldsPaymentProcessState;
  held[PAYMENT_PROCESS_STATE_KEY] ??= {};
  return held[PAYMENT_PROCESS_STATE_KEY];
}
