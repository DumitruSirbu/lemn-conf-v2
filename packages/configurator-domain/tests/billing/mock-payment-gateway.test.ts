import { beforeEach, describe, expect, it } from "vitest";

import {
  createMockPaymentProvider,
  DuplicatePaymentIdError,
  InvalidMoneyError,
  InvalidOrderRefError,
  isValidMoney,
  MOCK_SIGNATURE_HEADER,
  ProviderEventRejectedError,
  UnknownPaymentError,
  type CardRegistrationRequest,
  type CheckoutRequest,
  type MockPaymentProvider,
  type RawProviderEvent,
} from "../../src/index.js";

const MONEY = { amountMinor: 4900, currency: "MDL" };
const CHECKOUT: CheckoutRequest = {
  orderRef: "sub_1_202612",
  money: MONEY,
  returnUrl: "https://shop.example/back?a=1",
};

// A fake signer that is not a hash: the verifier must call the injected function, not assume an algorithm.
const fakeSign = (body: string): string =>
  `fake:${body.split("").reverse().join("")}`;

let provider: MockPaymentProvider;

beforeEach(() => {
  let counter = 0;
  provider = createMockPaymentProvider({
    sign: fakeSign,
    nextPaymentId: () => `pay_${String(++counter)}`,
  });
});

async function completedPayment(
  result: "succeeded" | "declined",
): Promise<{ id: string; callback: RawProviderEvent }> {
  const session = await provider.gateway.startCheckout(CHECKOUT);
  return {
    id: session.providerPaymentId,
    callback: provider.completeCheckout(session.providerPaymentId, result),
  };
}

describe("mock gateway: identity and checkout", () => {
  it("declares itself the mock provider, recurring and not a merchant of record", () => {
    expect(provider.gateway.provider).toBe("mock");
    expect(provider.gateway.capabilities).toEqual({
      recurring: true,
      merchantOfRecord: false,
      revenueLines: [
        "consumer-credits",
        "b2b-subscription",
        "lead-fee",
        "featured-placement",
      ],
    });
  });

  it("startCheckout records a pending payment and sends the buyer to a hosted page carrying the return url", async () => {
    const session = await provider.gateway.startCheckout(CHECKOUT);

    expect(session.providerPaymentId).toBe("pay_1");
    expect(session.redirectUrl).toContain("pay_1");
    expect(session.redirectUrl).toContain(
      encodeURIComponent(CHECKOUT.returnUrl),
    );
    expect(await provider.gateway.fetchPayment("pay_1")).toEqual({
      providerPaymentId: "pay_1",
      orderRef: "sub_1_202612",
      status: "pending",
      money: MONEY,
    });
  });

  it("registerCardForRecurring is a hosted checkout too", async () => {
    const request: CardRegistrationRequest = CHECKOUT;
    const session = await provider.gateway.registerCardForRecurring(request);
    expect(
      (await provider.gateway.fetchPayment(session.providerPaymentId)).status,
    ).toBe("pending");
  });

  it.each([
    ["zero", { amountMinor: 0, currency: "MDL" }],
    ["a lowercase currency", { amountMinor: 10, currency: "mdl" }],
    ["null", null],
    ["a missing currency", { amountMinor: 10 }],
    ["a string amount", { amountMinor: "10", currency: "MDL" }],
  ])(
    "refuses a checkout whose money is %s with InvalidMoneyError",
    async (_label, money) => {
      const request = { ...CHECKOUT, money } as unknown as CheckoutRequest;
      await expect(provider.gateway.startCheckout(request)).rejects.toThrow(
        InvalidMoneyError,
      );
    },
  );

  it("refuses an empty order reference with InvalidOrderRefError, and issues no id", async () => {
    await expect(
      provider.gateway.startCheckout({ ...CHECKOUT, orderRef: "" }),
    ).rejects.toThrow(InvalidOrderRefError);
    expect(
      (await provider.gateway.startCheckout(CHECKOUT)).providerPaymentId,
    ).toBe("pay_1");
  });

  it("refuses an id source that repeats an id, rather than overwriting the first payment", async () => {
    const repeating = createMockPaymentProvider({
      sign: fakeSign,
      nextPaymentId: () => "pay_1",
    });
    await repeating.gateway.startCheckout(CHECKOUT);
    await expect(repeating.gateway.startCheckout(CHECKOUT)).rejects.toThrow(
      DuplicatePaymentIdError,
    );
  });
});

describe("isValidMoney", () => {
  it.each([
    undefined,
    null,
    5,
    "5",
    [],
    { amountMinor: 1n, currency: "MDL" },
    { amountMinor: 1 },
  ])("answers false for %s without throwing", (value) => {
    expect(isValidMoney(value)).toBe(false);
  });

  it("accepts a positive safe integer amount with a three-letter capital currency", () => {
    expect(isValidMoney({ amountMinor: 1, currency: "EUR" })).toBe(true);
  });
});

describe("mock gateway: the signed callback", () => {
  it("completeCheckout yields a callback the verifier accepts, with the status and a dedupe key", async () => {
    const { callback } = await completedPayment("succeeded");

    const event = provider.verifier.verify(callback);

    expect(event).toEqual({
      provider: "mock",
      dedupeKey: "pay_1:succeeded",
      providerPaymentId: "pay_1",
      orderRef: "sub_1_202612",
      status: "succeeded",
      money: MONEY,
    });
    expect((await provider.gateway.fetchPayment("pay_1")).status).toBe(
      "succeeded",
    );
  });

  it("a declined checkout reads as declined and carries another dedupe key", async () => {
    const { callback } = await completedPayment("declined");
    const event = provider.verifier.verify(callback);
    expect(event.status).toBe("declined");
    expect(event.dedupeKey).toBe("pay_1:declined");
  });

  it("completing the same payment twice yields the same dedupe key, so a dedupe table drops the second", async () => {
    const { id, callback } = await completedPayment("succeeded");
    const again = provider.completeCheckout(id, "succeeded");
    expect(provider.verifier.verify(again).dedupeKey).toBe(
      provider.verifier.verify(callback).dedupeKey,
    );
  });

  it("a settled payment never changes outcome: a later decline replays the first result", async () => {
    const { id, callback } = await completedPayment("succeeded");
    const late = provider.completeCheckout(id, "declined");
    expect(provider.verifier.verify(late).dedupeKey).toBe(
      provider.verifier.verify(callback).dedupeKey,
    );
  });

  it("completing an unknown payment throws", () => {
    expect(() => provider.completeCheckout("pay_404", "succeeded")).toThrow(
      /pay_404/,
    );
  });

  it("finds the signature header whatever its case", async () => {
    const { callback } = await completedPayment("succeeded");
    const headers = {
      "X-Mock-Signature": String(callback.headers[MOCK_SIGNATURE_HEADER]),
    };
    expect(
      provider.verifier.verify({ body: callback.body, headers }).status,
    ).toBe("succeeded");
  });
});

describe("mock verifier: rejection", () => {
  it("a tampered body throws ProviderEventRejectedError", async () => {
    const { callback } = await completedPayment("declined");
    const tampered = {
      ...callback,
      body: callback.body.replace("declined", "succeeded"),
    };
    expect(() => provider.verifier.verify(tampered)).toThrow(
      ProviderEventRejectedError,
    );
  });

  it("a wrong signature throws", async () => {
    const { callback } = await completedPayment("succeeded");
    expect(() =>
      provider.verifier.verify({
        ...callback,
        headers: { [MOCK_SIGNATURE_HEADER]: "forged" },
      }),
    ).toThrow(ProviderEventRejectedError);
  });

  it("a missing signature header throws", async () => {
    const { callback } = await completedPayment("succeeded");
    expect(() =>
      provider.verifier.verify({ body: callback.body, headers: {} }),
    ).toThrow(ProviderEventRejectedError);
  });

  it.each([
    ["not JSON", "not json"],
    ["a JSON array", "[]"],
    ["a JSON null", "null"],
    ["an object missing every field", "{}"],
    [
      "an unknown status",
      JSON.stringify({
        providerPaymentId: "p",
        orderRef: "o",
        status: "paid",
        amountMinor: 5,
        currency: "MDL",
      }),
    ],
    [
      "an amount of zero",
      JSON.stringify({
        providerPaymentId: "p",
        orderRef: "o",
        status: "succeeded",
        amountMinor: 0,
        currency: "MDL",
      }),
    ],
  ])(
    "a correctly signed but unreadable body (%s) throws rather than returning a partial event",
    (_label, body) => {
      const raw = {
        body,
        headers: { [MOCK_SIGNATURE_HEADER]: fakeSign(body) },
      };
      expect(() => provider.verifier.verify(raw)).toThrow(
        ProviderEventRejectedError,
      );
    },
  );
});

describe("mock gateway: saved-card charges", () => {
  async function registeredCard(): Promise<string> {
    const session = await provider.gateway.registerCardForRecurring(CHECKOUT);
    provider.completeCheckout(session.providerPaymentId, "succeeded");
    return session.providerPaymentId;
  }

  it("succeeds by default and records the payment", async () => {
    const registrationPaymentId = await registeredCard();
    const outcome = await provider.gateway.chargeSavedCard({
      orderRef: "sub_1_202701",
      money: MONEY,
      registrationPaymentId,
    });
    expect(outcome).toEqual({ kind: "succeeded", providerPaymentId: "pay_2" });
    expect((await provider.gateway.fetchPayment("pay_2")).status).toBe(
      "succeeded",
    );
  });

  it("a scripted decline is declined with its payment id and recorded as declined", async () => {
    const registrationPaymentId = await registeredCard();
    provider.scriptNextCharge("declined");
    const outcome = await provider.gateway.chargeSavedCard({
      orderRef: "sub_1_202701",
      money: MONEY,
      registrationPaymentId,
    });
    expect(outcome).toEqual({ kind: "declined", providerPaymentId: "pay_2" });
    expect((await provider.gateway.fetchPayment("pay_2")).status).toBe(
      "declined",
    );
  });

  it("a scripted unknown answers unknown, yet the charge was made and reconciliation reads it as succeeded", async () => {
    const registrationPaymentId = await registeredCard();
    provider.scriptNextCharge("unknown");
    const outcome = await provider.gateway.chargeSavedCard({
      orderRef: "sub_1_202701",
      money: MONEY,
      registrationPaymentId,
    });
    expect(outcome).toEqual({ kind: "unknown" });
    expect((await provider.gateway.fetchPayment("pay_2")).status).toBe(
      "succeeded",
    );
  });

  it("scripted outcomes are consumed once each, in order, then charges succeed again", async () => {
    const registrationPaymentId = await registeredCard();
    const charge = () =>
      provider.gateway.chargeSavedCard({
        orderRef: "sub_1_202701",
        money: MONEY,
        registrationPaymentId,
      });
    provider.scriptNextCharge("declined");
    provider.scriptNextCharge("unknown");
    expect((await charge()).kind).toBe("declined");
    expect((await charge()).kind).toBe("unknown");
    expect((await charge()).kind).toBe("succeeded");
  });

  it("a charge on a declined registration is declined and consumes no scripted outcome", async () => {
    const session = await provider.gateway.registerCardForRecurring(CHECKOUT);
    provider.completeCheckout(session.providerPaymentId, "declined");
    provider.scriptNextCharge("unknown");
    const charge = {
      orderRef: "o",
      money: MONEY,
      registrationPaymentId: session.providerPaymentId,
    };

    expect(await provider.gateway.chargeSavedCard(charge)).toEqual({
      kind: "declined",
    });
    const goodCard = await registeredCard();
    expect(
      await provider.gateway.chargeSavedCard({
        ...charge,
        registrationPaymentId: goodCard,
      }),
    ).toEqual({
      kind: "unknown",
    });
  });

  it("a charge on a registration still pending on the hosted page is declined and consumes no scripted outcome", async () => {
    const session = await provider.gateway.registerCardForRecurring(CHECKOUT);
    provider.scriptNextCharge("unknown");
    const charge = {
      orderRef: "o",
      money: MONEY,
      registrationPaymentId: session.providerPaymentId,
    };

    expect(await provider.gateway.chargeSavedCard(charge)).toEqual({
      kind: "declined",
    });

    provider.completeCheckout(session.providerPaymentId, "succeeded");
    expect(await provider.gateway.chargeSavedCard(charge)).toEqual({
      kind: "unknown",
    });
  });

  it("a payment that is not a card registration is not a saved card: a plain checkout is declined", async () => {
    const plain = await completedPayment("succeeded");
    provider.scriptNextCharge("unknown");
    const charge = {
      orderRef: "o",
      money: MONEY,
      registrationPaymentId: plain.id,
    };

    expect(await provider.gateway.chargeSavedCard(charge)).toEqual({
      kind: "declined",
    });
    const goodCard = await registeredCard();
    expect(
      await provider.gateway.chargeSavedCard({
        ...charge,
        registrationPaymentId: goodCard,
      }),
    ).toEqual({ kind: "unknown" });
  });

  it("a previous charge is not a saved card either", async () => {
    const registrationPaymentId = await registeredCard();
    const first = await provider.gateway.chargeSavedCard({
      orderRef: "o",
      money: MONEY,
      registrationPaymentId,
    });
    if (first.kind !== "succeeded")
      throw new Error("expected the first charge to succeed");

    const second = await provider.gateway.chargeSavedCard({
      orderRef: "o2",
      money: MONEY,
      registrationPaymentId: first.providerPaymentId,
    });

    expect(second).toEqual({ kind: "declined" });
  });

  it("a refunded registration no longer charges", async () => {
    const registrationPaymentId = await registeredCard();
    await provider.gateway.refund({ providerPaymentId: registrationPaymentId });

    const outcome = await provider.gateway.chargeSavedCard({
      orderRef: "o",
      money: MONEY,
      registrationPaymentId,
    });

    expect(outcome).toEqual({ kind: "declined" });
  });

  it("refuses an empty order reference on a charge with InvalidOrderRefError and consumes no scripted outcome", async () => {
    const registrationPaymentId = await registeredCard();
    provider.scriptNextCharge("declined");

    await expect(
      provider.gateway.chargeSavedCard({
        orderRef: "",
        money: MONEY,
        registrationPaymentId,
      }),
    ).rejects.toThrow(InvalidOrderRefError);
    const outcome = await provider.gateway.chargeSavedCard({
      orderRef: "o",
      money: MONEY,
      registrationPaymentId,
    });
    expect(outcome.kind).toBe("declined");
  });

  it("a charge against a card registration the provider never saw throws", async () => {
    await expect(
      provider.gateway.chargeSavedCard({
        orderRef: "x",
        money: MONEY,
        registrationPaymentId: "pay_404",
      }),
    ).rejects.toThrow(UnknownPaymentError);
  });
});

describe("mock gateway: refunds", () => {
  it("refunds a succeeded payment once and reads it as refunded", async () => {
    const { id } = await completedPayment("succeeded");
    expect(await provider.gateway.refund({ providerPaymentId: id })).toEqual({
      kind: "refunded",
    });
    expect((await provider.gateway.fetchPayment(id)).status).toBe("refunded");
  });

  it("a second refund is ALREADY_REFUNDED", async () => {
    const { id } = await completedPayment("succeeded");
    await provider.gateway.refund({ providerPaymentId: id });
    expect(await provider.gateway.refund({ providerPaymentId: id })).toEqual({
      kind: "refused",
      code: "ALREADY_REFUNDED",
    });
  });

  it("a declined payment is NOT_REFUNDABLE", async () => {
    const { id } = await completedPayment("declined");
    expect(await provider.gateway.refund({ providerPaymentId: id })).toEqual({
      kind: "refused",
      code: "NOT_REFUNDABLE",
    });
  });

  it("a pending payment is NOT_REFUNDABLE", async () => {
    const session = await provider.gateway.startCheckout(CHECKOUT);
    expect(
      await provider.gateway.refund({
        providerPaymentId: session.providerPaymentId,
      }),
    ).toEqual({
      kind: "refused",
      code: "NOT_REFUNDABLE",
    });
  });

  it("refunding an unknown payment throws", async () => {
    await expect(
      provider.gateway.refund({ providerPaymentId: "pay_404" }),
    ).rejects.toThrow(UnknownPaymentError);
  });
});

describe("mock gateway: fetchPayment", () => {
  it("throws a named error for an unknown payment id", async () => {
    await expect(provider.gateway.fetchPayment("pay_404")).rejects.toThrow(
      UnknownPaymentError,
    );
  });
});
