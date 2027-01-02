import { createHmac } from "node:crypto";

import {
  createMockPaymentProvider,
  type CheckoutResult,
  type PaymentReading,
  type PaymentStatus,
  type RawProviderEvent,
} from "@lemnaria/configurator-domain";

// The callback the mock provider would send, signed under the run's secret. `mock-signer.ts` is `server-only` and
// cannot be imported into a Playwright worker, so its signature is written out here and `signed-event.test.ts` pins it
// against the source module.

export interface SignedEventAsked {
  readonly secret: string;
  readonly payment: Omit<PaymentReading, "status">;
  readonly status: PaymentStatus;
}

export function signatureOf(secret: string, body: string): string {
  return createHmac("sha256", Buffer.from(secret, "hex"))
    .update(body, "utf8")
    .digest("hex");
}

export function signedEventOf({
  secret,
  payment,
  status,
}: SignedEventAsked): RawProviderEvent {
  const provider = createMockPaymentProvider({
    sign: (body) => signatureOf(secret, body),
    nextPaymentId: () => "unused",
  });
  // The mock signs whatever status it is told; its type names only what a hosted page can end in.
  return provider.signCompletion(payment, status as CheckoutResult);
}
