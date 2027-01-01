// The browser run restates the mock's signature; this holds the two equal, and shows the event it signs is accepted.
import { createMockPaymentProvider } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { createMockSigner } from "@/lib/server/payments/mock-signer";

import { newSigningSecret } from "../../lib/server/payments/payment-test-support";
import { signatureOf, signedEventOf } from "./signed-event";

const PAYMENT = {
  providerPaymentId: "mock_payment",
  orderRef: "abcdefghij_-123456789",
  money: { amountMinor: 500, currency: "USD" },
};

describe("the browser run's signed event", () => {
  it("signs as the server's signer does", () => {
    const secret = newSigningSecret();
    const body = '{"any":"body"}';

    expect(signatureOf(secret, body)).toBe(createMockSigner(secret)(body));
  });

  it("is accepted by a provider built on the server's signer under the same secret", () => {
    const secret = newSigningSecret();
    const { verifier } = createMockPaymentProvider({
      sign: createMockSigner(secret),
      nextPaymentId: () => "unused",
    });

    const raw = signedEventOf({
      secret,
      payment: PAYMENT,
      status: "succeeded",
    });

    expect(verifier.verify(raw)).toMatchObject({
      orderRef: PAYMENT.orderRef,
      status: "succeeded",
    });
  });
});
