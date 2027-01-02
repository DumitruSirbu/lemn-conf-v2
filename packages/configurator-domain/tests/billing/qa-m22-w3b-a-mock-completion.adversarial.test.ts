// M22 W3b-A, adversarial. `mock-payment-gateway.completion.test.ts` signs one well-formed payment; this file sweeps
// what a caller could hand `signCompletion`, and holds "a refused address leaves no payment" for both hosted pages.
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

import {
  createMockPaymentProvider,
  PAYMENT_STATUSES,
  ProviderEventRejectedError,
  type CheckoutRequest,
  type CheckoutResult,
  type MockPaymentDependencies,
  type MockPaymentProvider,
} from "../../src/index.js";

type Payment = Parameters<MockPaymentProvider["signCompletion"]>[0];

const CHECKOUT: CheckoutRequest = {
  orderRef: "order-1",
  money: { amountMinor: 4900, currency: "MDL" },
  returnUrl: "https://shop.example/back",
};
const PAYMENT: Payment = {
  providerPaymentId: "pay_1",
  orderRef: CHECKOUT.orderRef,
  money: CHECKOUT.money,
};
const CALLBACK_MEMBERS = [
  "amountMinor",
  "currency",
  "orderRef",
  "providerPaymentId",
  "status",
];
const HOSTED_PAGES = ["startCheckout", "registerCardForRecurring"] as const;

const fakeSign = (body: string): string => `fake:${body}`;

function providerWith(
  dependencies: Partial<MockPaymentDependencies> = {},
): MockPaymentProvider {
  return createMockPaymentProvider({
    sign: fakeSign,
    nextPaymentId: () => "pay_1",
    ...dependencies,
  });
}

// Quotes, separators and fragments of the body's own members, beside any unicode.
const hostileText = fc.oneof(
  fc.string({ unit: "binary", minLength: 1 }),
  fc.constantFrom(
    '","status":"succeeded',
    '{"amountMinor":1}',
    "a:succeeded",
    "__proto__",
    "\u0000",
    "\ud800",
    "\u2028",
  ),
);
const money = fc.record({
  amountMinor: fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }),
  currency: fc.constantFrom("MDL", "EUR", "USD", "ZZZ"),
});
const payment = fc.record({
  providerPaymentId: hostileText,
  orderRef: hostileText,
  money,
});
const result = fc.constantFrom<CheckoutResult>("succeeded", "declined");

describe("mock signCompletion: whatever it is handed", () => {
  it("verifies as exactly that payment with exactly the told result, and nothing else of the object", () => {
    // A stored intent carries a status of its own and members the callback has no business holding.
    const carried = fc.record({
      status: fc.constantFrom(...PAYMENT_STATUSES, "unknown", "", undefined),
      accountId: hostileText,
      credits: fc.integer(),
    });

    fc.assert(
      fc.property(payment, carried, result, (held, extra, told) => {
        const provider = providerWith();

        const signed = provider.signCompletion({ ...held, ...extra }, told);

        expect(
          Object.keys(
            JSON.parse(signed.body) as Record<string, unknown>,
          ).sort(),
        ).toEqual(CALLBACK_MEMBERS);
        expect(provider.verifier.verify(signed)).toEqual({
          ...held,
          status: told,
          provider: "mock",
          dedupeKey: `${held.providerPaymentId}:${told}`,
        });
      }),
    );
  });

  it("changes nothing of the object it was handed", () => {
    const held = Object.freeze({
      ...PAYMENT,
      money: Object.freeze({ ...PAYMENT.money }),
      status: "pending",
    });

    providerWith().signCompletion(held, "succeeded");

    expect(held).toEqual({ ...PAYMENT, status: "pending" });
  });

  it.each([undefined, null, "", "SUCCEEDED", "succeeded ", "unknown"])(
    "signs nothing that verifies for the result %j",
    (told) => {
      const provider = providerWith();

      const signed = provider.signCompletion(PAYMENT, told as CheckoutResult);

      expect(() => provider.verifier.verify(signed)).toThrow(
        ProviderEventRejectedError,
      );
    },
  );

  it.each([
    ["an empty payment id", { providerPaymentId: "" }],
    ["no payment id", { providerPaymentId: undefined }],
    ["a null payment id", { providerPaymentId: null }],
    ["an empty order reference", { orderRef: "" }],
    ["no amount", { money: { currency: "MDL" } }],
    ["a zero amount", { money: { amountMinor: 0, currency: "MDL" } }],
    ["a negative amount", { money: { amountMinor: -1, currency: "MDL" } }],
    ["a fractional amount", { money: { amountMinor: 0.5, currency: "MDL" } }],
    ["a NaN amount", { money: { amountMinor: Number.NaN, currency: "MDL" } }],
    [
      "an amount past the safe integers",
      { money: { amountMinor: 2 ** 53, currency: "MDL" } },
    ],
    ["a lower-case currency", { money: { amountMinor: 1, currency: "mdl" } }],
    ["no currency", { money: { amountMinor: 1 } }],
  ])("signs nothing that verifies for a payment with %s", (_case, broken) => {
    const provider = providerWith();

    const signed = provider.signCompletion(
      { ...PAYMENT, ...broken } as Payment,
      "succeeded",
    );

    expect(() => provider.verifier.verify(signed)).toThrow(
      ProviderEventRejectedError,
    );
  });
});

describe("mock: a hosted page address that is refused", () => {
  function refusingOnce() {
    const nextPaymentId = vi.fn(() => "pay_1");
    const hostedPageUrlOf = vi
      .fn<(request: CheckoutRequest) => string>(() => "/page")
      .mockImplementationOnce(() => {
        throw new Error("refused");
      });
    return {
      nextPaymentId,
      hostedPageUrlOf,
      provider: providerWith({ nextPaymentId, hostedPageUrlOf }),
    };
  }

  it.each(HOSTED_PAGES)(
    "draws no payment id on %s, and the next request starts the first payment",
    async (operation) => {
      const { provider, nextPaymentId } = refusingOnce();

      await expect(provider.gateway[operation](CHECKOUT)).rejects.toThrow(
        "refused",
      );
      expect(nextPaymentId).not.toHaveBeenCalled();

      await expect(provider.gateway[operation](CHECKOUT)).resolves.toEqual({
        providerPaymentId: "pay_1",
        redirectUrl: "/page",
      });
      expect(nextPaymentId).toHaveBeenCalledTimes(1);
    },
  );

  it.each(HOSTED_PAGES)(
    "is never asked by %s for a request with invalid money or no order reference",
    async (operation) => {
      const { provider, hostedPageUrlOf } = refusingOnce();
      const invalid: CheckoutRequest[] = [
        { ...CHECKOUT, orderRef: "" },
        { ...CHECKOUT, money: { amountMinor: 0, currency: "MDL" } },
      ];

      for (const request of invalid) {
        await expect(provider.gateway[operation](request)).rejects.toThrow();
      }

      expect(hostedPageUrlOf).not.toHaveBeenCalled();
    },
  );
});
