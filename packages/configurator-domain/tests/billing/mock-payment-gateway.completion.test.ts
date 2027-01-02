import { describe, expect, it } from "vitest";

import {
  createMockPaymentProvider,
  ProviderEventRejectedError,
  UnknownPaymentError,
  type CheckoutRequest,
  type CheckoutResult,
  type MockPaymentDependencies,
  type MockPaymentProvider,
} from "../../src/index.js";

const CHECKOUT: CheckoutRequest = {
  orderRef: "order-1",
  money: { amountMinor: 4900, currency: "MDL" },
  returnUrl: "https://shop.example/back",
};
const RESULTS: readonly CheckoutResult[] = ["succeeded", "declined"];

const fakeSign = (body: string): string => `fake:${body}`;

function providerWith(
  dependencies: Partial<MockPaymentDependencies> = {},
): MockPaymentProvider {
  let counter = 0;
  return createMockPaymentProvider({
    sign: fakeSign,
    nextPaymentId: () => `pay_${String(++counter)}`,
    ...dependencies,
  });
}

async function heldPayment(provider: MockPaymentProvider) {
  const { providerPaymentId } = await provider.gateway.startCheckout(CHECKOUT);
  const { orderRef, money } = CHECKOUT;
  return { providerPaymentId, orderRef, money };
}

describe("mock: signing the completion of a payment held elsewhere", () => {
  it.each(RESULTS)(
    "signs for a %s result the body and dedupe key completeCheckout signs",
    async (result) => {
      const provider = providerWith();
      const payment = await heldPayment(provider);

      const signed = providerWith().signCompletion(payment, result);
      const completed = provider.completeCheckout(
        payment.providerPaymentId,
        result,
      );

      expect(signed).toEqual(completed);
      expect(provider.verifier.verify(signed).dedupeKey).toBe(
        `${payment.providerPaymentId}:${result}`,
      );
    },
  );

  it("verifies on another provider with the same signer, never told of the payment", async () => {
    const payment = await heldPayment(providerWith());
    const signed = providerWith().signCompletion(payment, "succeeded");

    expect(providerWith().verifier.verify(signed)).toMatchObject({
      ...payment,
      status: "succeeded",
    });
    expect(() =>
      providerWith({ sign: (body) => `other:${body}` }).verifier.verify(signed),
    ).toThrow(ProviderEventRejectedError);
  });

  it("signs the result it is told, whatever status the handed payment carries", async () => {
    const provider = providerWith();
    const held = { ...(await heldPayment(provider)), status: "pending" };

    const signed = provider.signCompletion(held, "succeeded");

    expect(provider.verifier.verify(signed).status).toBe("succeeded");
  });

  it("records nothing: a known payment stays pending and an unknown one stays unknown", async () => {
    const provider = providerWith();
    const held = await heldPayment(provider);

    provider.signCompletion(held, "succeeded");
    provider.signCompletion(
      { ...held, providerPaymentId: "elsewhere" },
      "succeeded",
    );

    await expect(
      provider.gateway.fetchPayment(held.providerPaymentId),
    ).resolves.toMatchObject({ status: "pending" });
    await expect(provider.gateway.fetchPayment("elsewhere")).rejects.toThrow(
      UnknownPaymentError,
    );
  });
});

describe("mock: a supplied hosted page address", () => {
  const HOSTED_PAGES = ["startCheckout", "registerCardForRecurring"] as const;

  it.each(HOSTED_PAGES)(
    "is what %s answers, asked with the request",
    async (operation) => {
      const provider = providerWith({
        hostedPageUrlOf: ({ orderRef, returnUrl }) =>
          `/page?order=${orderRef}&back=${returnUrl}`,
      });

      const session = await provider.gateway[operation](CHECKOUT);

      expect(session.redirectUrl).toBe(
        "/page?order=order-1&back=https://shop.example/back",
      );
    },
  );

  it("records no payment when it refuses the request", async () => {
    const refusal = new Error("refused");
    const provider = providerWith({
      hostedPageUrlOf: () => {
        throw refusal;
      },
    });

    await expect(provider.gateway.startCheckout(CHECKOUT)).rejects.toBe(
      refusal,
    );
    await expect(provider.gateway.fetchPayment("pay_1")).rejects.toThrow(
      UnknownPaymentError,
    );
  });
});
