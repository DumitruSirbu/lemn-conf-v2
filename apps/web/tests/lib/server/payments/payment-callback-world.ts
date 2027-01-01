import {
  createMockPaymentProvider,
  type CheckoutResult,
  type PaymentStatus,
  type RawProviderEvent,
} from "@lemnaria/configurator-domain";
import {
  FakeBillingTables,
  FakePaymentIntentStore,
  generateAccountId,
  generateOrderRef,
  type OrganizationId,
  type PaymentIntentRequest,
} from "@lemnaria/persistence";
import { vi } from "vitest";

import { createMockSigner } from "@/lib/server/payments/mock-signer";
import { PAYMENT_PROCESS_STATE_KEY } from "@/lib/server/payments/payment-gateway-instance";

import { newSigningSecret } from "./payment-test-support";

/** Selects the mock under a secret made for this test, in an environment it is permitted in. */
export function selectTheMock(): string {
  const secret = newSigningSecret();
  forgetThePaymentProcess();
  vi.stubEnv("PAYMENT_PROVIDER", "mock");
  vi.stubEnv("MOCK_PAYMENT_SIGNING_SECRET", secret);
  vi.stubEnv("VERCEL_ENV", undefined);
  vi.stubEnv("NODE_ENV", "test");
  return secret;
}

export function forgetThePaymentProcess(): void {
  Reflect.deleteProperty(globalThis, PAYMENT_PROCESS_STATE_KEY);
}

export function newIntent(): PaymentIntentRequest {
  return {
    accountId: generateAccountId(),
    orderRef: generateOrderRef(),
    provider: "mock",
    packId: "placeholder-10",
    credits: 10,
    money: { amountMinor: 500, currency: "USD" },
  };
}

export interface HeldPayment extends PaymentIntentRequest {
  readonly providerPaymentId: string;
}

/** An intent as a checkout leaves it: pending, with the provider's payment id. */
export async function holdPendingIntent(
  store: FakePaymentIntentStore,
): Promise<HeldPayment> {
  const intent = newIntent();
  const providerPaymentId = `mock_${intent.orderRef}`;
  await store.createPendingIntent(intent);
  await store.attachProviderPaymentId({
    orderRef: intent.orderRef,
    providerPaymentId,
  });
  return { ...intent, providerPaymentId };
}

/** The callback the mock would send, signed under `secret` by a provider that was never told of the payment. */
export function signedEvent(
  secret: string,
  payment: HeldPayment,
  status: PaymentStatus = "succeeded",
): RawProviderEvent {
  const signer = createMockPaymentProvider({
    sign: createMockSigner(secret),
    nextPaymentId: () => "unused",
  });
  // The mock signs whatever status it is told; its type names only what a hosted page can end in.
  return signer.signCompletion(payment, status as CheckoutResult);
}

export interface BillingWorld {
  readonly tables: FakeBillingTables;
  storeOf(organization: OrganizationId): FakePaymentIntentStore;
}

export function newBillingWorld(): BillingWorld {
  const tables = new FakeBillingTables();
  const stores = new Map<OrganizationId, FakePaymentIntentStore>();
  return {
    tables,
    storeOf: (organization) => {
      const store =
        stores.get(organization) ??
        new FakePaymentIntentStore(organization, tables);
      stores.set(organization, store);
      return store;
    },
  };
}
