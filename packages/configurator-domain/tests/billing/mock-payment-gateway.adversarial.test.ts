import { beforeEach, describe, expect, it } from "vitest";

import {
  createMockPaymentProvider,
  MOCK_SIGNATURE_HEADER,
  ProviderEventRejectedError,
  UnknownPaymentError,
  InvalidOrderRefError,
  DuplicatePaymentIdError,
  type CheckoutRequest,
  type MockPaymentProvider,
  type RawProviderEvent,
} from "../../src/index.js";

const MONEY = { amountMinor: 4900, currency: "MDL" };
const CHECKOUT: CheckoutRequest = {
  orderRef: "sub_1_202612",
  money: MONEY,
  returnUrl: "https://shop.example/back",
};

// A fake signer that is not a hash, so the verifier must call the injected function.
const fakeSign = (body: string): string =>
  `sig(${String(body.length)}):${body}`;

function newProvider(prefix = "pay"): MockPaymentProvider {
  let counter = 0;
  return createMockPaymentProvider({
    sign: fakeSign,
    nextPaymentId: () => `${prefix}_${String(++counter)}`,
  });
}

let provider: MockPaymentProvider;

beforeEach(() => {
  provider = newProvider();
});

function signedEvent(body: string): RawProviderEvent {
  return { body, headers: { [MOCK_SIGNATURE_HEADER]: fakeSign(body) } };
}

async function startedPayment(): Promise<string> {
  return (await provider.gateway.startCheckout(CHECKOUT)).providerPaymentId;
}

async function registeredCard(): Promise<string> {
  const session = await provider.gateway.registerCardForRecurring(CHECKOUT);
  provider.completeCheckout(session.providerPaymentId, "succeeded");
  return session.providerPaymentId;
}

async function succeededCharge(): Promise<string> {
  const registration = await registeredCard();
  const outcome = await provider.gateway.chargeSavedCard({
    orderRef: "sub_1_202701",
    money: MONEY,
    registrationPaymentId: registration,
  });
  if (outcome.kind !== "succeeded")
    throw new Error("expected a succeeded charge");
  return outcome.providerPaymentId;
}

describe("completing a checkout", () => {
  it("an id that was never started throws UnknownPaymentError", () => {
    expect(() => provider.completeCheckout("pay_404", "succeeded")).toThrow(
      UnknownPaymentError,
    );
  });

  it("a declined payment stays declined when completed as succeeded afterwards", async () => {
    const id = await startedPayment();

    const declined = provider.verifier.verify(
      provider.completeCheckout(id, "declined"),
    );
    const later = provider.verifier.verify(
      provider.completeCheckout(id, "succeeded"),
    );

    expect(declined.status).toBe("declined");
    expect(later.status).toBe("declined");
    expect(later.dedupeKey).toBe(declined.dedupeKey);
    expect((await provider.gateway.fetchPayment(id)).status).toBe("declined");
  });

  it("a succeeded payment keeps its dedupe key when the second completion claims a decline", async () => {
    const id = await startedPayment();

    const first = provider.verifier.verify(
      provider.completeCheckout(id, "succeeded"),
    );
    const second = provider.verifier.verify(
      provider.completeCheckout(id, "declined"),
    );

    expect(second).toEqual(first);
  });

  it("a callback after a refund reports refunded under its own dedupe key", async () => {
    const id = await startedPayment();
    const succeeded = provider.verifier.verify(
      provider.completeCheckout(id, "succeeded"),
    );
    await provider.gateway.refund({ providerPaymentId: id });

    const afterRefund = provider.verifier.verify(
      provider.completeCheckout(id, "succeeded"),
    );

    expect(afterRefund.status).toBe("refunded");
    expect(afterRefund.dedupeKey).not.toBe(succeeded.dedupeKey);
  });

  it("distinct payments never share a dedupe key", async () => {
    const first = await startedPayment();
    const second = await startedPayment();

    const firstEvent = provider.verifier.verify(
      provider.completeCheckout(first, "succeeded"),
    );
    const secondEvent = provider.verifier.verify(
      provider.completeCheckout(second, "succeeded"),
    );

    expect(firstEvent.dedupeKey).not.toBe(secondEvent.dedupeKey);
  });

  it("the event carries the order, amount and currency the checkout started with", async () => {
    const id = await startedPayment();

    const event = provider.verifier.verify(
      provider.completeCheckout(id, "succeeded"),
    );

    expect(event).toEqual({
      provider: "mock",
      dedupeKey: `${id}:succeeded`,
      providerPaymentId: id,
      orderRef: CHECKOUT.orderRef,
      status: "succeeded",
      money: MONEY,
    });
  });
});

describe("the verifier against hostile events", () => {
  it.each([
    "x-mock-signature",
    "X-Mock-Signature",
    "X-MOCK-SIGNATURE",
    "x-Mock-SIGNATURE",
  ])("accepts the signature header spelled %s", async (headerName) => {
    const id = await startedPayment();
    const { body } = provider.completeCheckout(id, "succeeded");

    const event = provider.verifier.verify({
      body,
      headers: { [headerName]: fakeSign(body) },
    });

    expect(event.providerPaymentId).toBe(id);
  });

  it.each([
    "x-mock-signatures",
    "mock-signature",
    "x_mock_signature",
    " x-mock-signature",
    "signature",
  ])(
    "rejects a signature carried in the differently named header %j",
    async (headerName) => {
      const id = await startedPayment();
      const { body } = provider.completeCheckout(id, "succeeded");

      expect(() =>
        provider.verifier.verify({
          body,
          headers: { [headerName]: fakeSign(body) },
        }),
      ).toThrow(ProviderEventRejectedError);
    },
  );

  it("rejects an event with no headers at all", async () => {
    const id = await startedPayment();
    const { body } = provider.completeCheckout(id, "succeeded");

    expect(() => provider.verifier.verify({ body, headers: {} })).toThrow(
      ProviderEventRejectedError,
    );
  });

  it("rejects an empty-string signature, a prefix of the right one and the right one with a trailing space", async () => {
    const id = await startedPayment();
    const { body } = provider.completeCheckout(id, "succeeded");
    const correct = fakeSign(body);

    for (const wrong of [
      "",
      correct.slice(0, -1),
      `${correct} `,
      correct.toUpperCase(),
    ]) {
      expect(() =>
        provider.verifier.verify({
          body,
          headers: { [MOCK_SIGNATURE_HEADER]: wrong },
        }),
      ).toThrow(ProviderEventRejectedError);
    }
  });

  it("rejects a body altered in place, keeping its length, under the original signature", async () => {
    const id = await startedPayment();
    const original = provider.completeCheckout(id, "succeeded");
    const sameLengthBody = original.body.replace("4900", "9400");

    expect(sameLengthBody).not.toBe(original.body);
    expect(sameLengthBody).toHaveLength(original.body.length);
    expect(() =>
      provider.verifier.verify({
        body: sameLengthBody,
        headers: original.headers,
      }),
    ).toThrow(ProviderEventRejectedError);
  });

  it("rejects another payment's body of the same length under the first payment's signature", async () => {
    const first = await startedPayment();
    const second = await startedPayment();
    const firstEvent = provider.completeCheckout(first, "succeeded");
    const secondEvent = provider.completeCheckout(second, "succeeded");

    expect(secondEvent.body).toHaveLength(firstEvent.body.length);
    expect(() =>
      provider.verifier.verify({
        body: secondEvent.body,
        headers: firstEvent.headers,
      }),
    ).toThrow(ProviderEventRejectedError);
  });

  it("rejects a signature produced by another provider's signer", async () => {
    const other = createMockPaymentProvider({
      sign: (body) => `other:${body}`,
      nextPaymentId: () => "pay_1",
    });
    const session = await other.gateway.startCheckout(CHECKOUT);
    const foreign = other.completeCheckout(
      session.providerPaymentId,
      "succeeded",
    );

    expect(() => provider.verifier.verify(foreign)).toThrow(
      ProviderEventRejectedError,
    );
  });

  it("accepts a correctly signed body with extra fields and reordered keys and returns the same event", async () => {
    const id = await startedPayment();
    const reordered = JSON.stringify({
      extra: { nested: [1, 2, 3] },
      currency: MONEY.currency,
      status: "succeeded",
      amountMinor: MONEY.amountMinor,
      orderRef: CHECKOUT.orderRef,
      providerPaymentId: id,
    });
    const canonical = provider.verifier.verify(
      provider.completeCheckout(id, "succeeded"),
    );

    const event = provider.verifier.verify(signedEvent(reordered));

    expect(event).toEqual(canonical);
    expect(Object.keys(event)).not.toContain("extra");
  });

  it.each([
    ["JSON null", "null"],
    ["a JSON array", "[]"],
    ["a JSON number", "42"],
    ["a JSON string", '"text"'],
    ["an empty body", ""],
    ["truncated JSON", '{"providerPaymentId":"pay_1"'],
    ["an empty object", "{}"],
    [
      "an unknown status",
      '{"providerPaymentId":"p","orderRef":"o","status":"settled","amountMinor":1,"currency":"EUR"}',
    ],
    [
      "an inherited-key status",
      '{"providerPaymentId":"p","orderRef":"o","status":"toString","amountMinor":1,"currency":"EUR"}',
    ],
    [
      "a string amount",
      '{"providerPaymentId":"p","orderRef":"o","status":"succeeded","amountMinor":"100","currency":"EUR"}',
    ],
    [
      "a fractional amount",
      '{"providerPaymentId":"p","orderRef":"o","status":"succeeded","amountMinor":1.5,"currency":"EUR"}',
    ],
    [
      "a zero amount",
      '{"providerPaymentId":"p","orderRef":"o","status":"succeeded","amountMinor":0,"currency":"EUR"}',
    ],
    [
      "a negative amount",
      '{"providerPaymentId":"p","orderRef":"o","status":"succeeded","amountMinor":-5,"currency":"EUR"}',
    ],
    [
      "an amount beyond the safe integers",
      '{"providerPaymentId":"p","orderRef":"o","status":"succeeded","amountMinor":9007199254740993,"currency":"EUR"}',
    ],
    [
      "a lowercase currency",
      '{"providerPaymentId":"p","orderRef":"o","status":"succeeded","amountMinor":1,"currency":"eur"}',
    ],
    [
      "a four-letter currency",
      '{"providerPaymentId":"p","orderRef":"o","status":"succeeded","amountMinor":1,"currency":"EURO"}',
    ],
    [
      "a numeric payment id",
      '{"providerPaymentId":7,"orderRef":"o","status":"succeeded","amountMinor":1,"currency":"EUR"}',
    ],
    [
      "a missing order reference",
      '{"providerPaymentId":"p","status":"succeeded","amountMinor":1,"currency":"EUR"}',
    ],
  ])("rejects a correctly signed but unreadable body: %s", (_name, body) => {
    expect(() => provider.verifier.verify(signedEvent(body))).toThrow(
      ProviderEventRejectedError,
    );
  });

  it("rejects a correctly signed event with an empty payment id, which would collapse every dedupe key", () => {
    const body =
      '{"providerPaymentId":"","orderRef":"o","status":"succeeded","amountMinor":1,"currency":"EUR"}';

    expect(() => provider.verifier.verify(signedEvent(body))).toThrow(
      ProviderEventRejectedError,
    );
  });

  it("returns a fresh event every call, so a caller mutating one cannot alter the next", async () => {
    const id = await startedPayment();
    const raw = provider.completeCheckout(id, "succeeded");

    const first = provider.verifier.verify(raw);
    Object.assign(first.money, { amountMinor: 1 });
    const second = provider.verifier.verify(raw);

    expect(second.money.amountMinor).toBe(MONEY.amountMinor);
  });
});

describe("refunds", () => {
  it("a refund of an id never started rejects with UnknownPaymentError", async () => {
    await expect(
      provider.gateway.refund({ providerPaymentId: "pay_404" }),
    ).rejects.toThrow(UnknownPaymentError);
  });

  it("fetchPayment after a refund reads refunded and keeps the order and money", async () => {
    const id = await startedPayment();
    provider.completeCheckout(id, "succeeded");

    await provider.gateway.refund({ providerPaymentId: id });

    expect(await provider.gateway.fetchPayment(id)).toEqual({
      providerPaymentId: id,
      orderRef: CHECKOUT.orderRef,
      status: "refunded",
      money: MONEY,
    });
  });

  it("a pending payment is NOT_REFUNDABLE and stays pending", async () => {
    const id = await startedPayment();

    expect(await provider.gateway.refund({ providerPaymentId: id })).toEqual({
      kind: "refused",
      code: "NOT_REFUNDABLE",
    });
    expect((await provider.gateway.fetchPayment(id)).status).toBe("pending");
  });

  it("a declined checkout is NOT_REFUNDABLE", async () => {
    const id = await startedPayment();
    provider.completeCheckout(id, "declined");

    expect(await provider.gateway.refund({ providerPaymentId: id })).toEqual({
      kind: "refused",
      code: "NOT_REFUNDABLE",
    });
  });

  it("a scripted declined charge, then a refund of it, is NOT_REFUNDABLE", async () => {
    const registration = await registeredCard();
    provider.scriptNextCharge("declined");
    const outcome = await provider.gateway.chargeSavedCard({
      orderRef: "o2",
      money: MONEY,
      registrationPaymentId: registration,
    });
    if (outcome.kind !== "declined" || outcome.providerPaymentId === undefined)
      throw new Error("expected a declined charge carrying its payment id");

    expect(
      await provider.gateway.refund({
        providerPaymentId: outcome.providerPaymentId,
      }),
    ).toEqual({ kind: "refused", code: "NOT_REFUNDABLE" });
  });

  it("a succeeded saved-card charge is refundable exactly once", async () => {
    const chargeId = await succeededCharge();

    const first = await provider.gateway.refund({
      providerPaymentId: chargeId,
    });
    const second = await provider.gateway.refund({
      providerPaymentId: chargeId,
    });

    expect([first, second]).toEqual([
      { kind: "refunded" },
      { kind: "refused", code: "ALREADY_REFUNDED" },
    ]);
  });

  it("two refunds issued at the same time still refund once", async () => {
    const id = await startedPayment();
    provider.completeCheckout(id, "succeeded");

    const outcomes = await Promise.all([
      provider.gateway.refund({ providerPaymentId: id }),
      provider.gateway.refund({ providerPaymentId: id }),
    ]);

    expect(outcomes.map((outcome) => outcome.kind).sort()).toEqual([
      "refunded",
      "refused",
    ]);
  });
});

describe("saved-card charges and the scripted queue", () => {
  it("an unknown outcome leaves a payment that reads succeeded under the next id", async () => {
    const registration = await registeredCard();
    provider.scriptNextCharge("unknown");

    const outcome = await provider.gateway.chargeSavedCard({
      orderRef: "o2",
      money: MONEY,
      registrationPaymentId: registration,
    });

    expect(outcome).toEqual({ kind: "unknown" });
    expect(await provider.gateway.fetchPayment("pay_2")).toMatchObject({
      status: "succeeded",
      orderRef: "o2",
    });
  });

  it("a mixed script is consumed exactly once per charge, in order, then charges succeed", async () => {
    const registration = await registeredCard();
    for (const scripted of ["declined", "unknown", "declined"] as const)
      provider.scriptNextCharge(scripted);

    const kinds: string[] = [];
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const outcome = await provider.gateway.chargeSavedCard({
        orderRef: `o${String(attempt)}`,
        money: MONEY,
        registrationPaymentId: registration,
      });
      kinds.push(outcome.kind);
    }

    expect(kinds).toEqual([
      "declined",
      "unknown",
      "declined",
      "succeeded",
      "succeeded",
    ]);
  });

  it("a charge on an unknown registration does not consume the scripted outcome", async () => {
    const registration = await registeredCard();
    provider.scriptNextCharge("declined");

    await expect(
      provider.gateway.chargeSavedCard({
        orderRef: "o",
        money: MONEY,
        registrationPaymentId: "pay_404",
      }),
    ).rejects.toThrow(UnknownPaymentError);
    const outcome = await provider.gateway.chargeSavedCard({
      orderRef: "o",
      money: MONEY,
      registrationPaymentId: registration,
    });

    expect(outcome.kind).toBe("declined");
  });

  it("a charge refused for invalid money does not consume the scripted outcome", async () => {
    const registration = await registeredCard();
    provider.scriptNextCharge("declined");

    await expect(
      provider.gateway.chargeSavedCard({
        orderRef: "o",
        money: { amountMinor: 0, currency: "MDL" },
        registrationPaymentId: registration,
      }),
    ).rejects.toThrow();
    const outcome = await provider.gateway.chargeSavedCard({
      orderRef: "o",
      money: MONEY,
      registrationPaymentId: registration,
    });

    expect(outcome.kind).toBe("declined");
  });

  describe("only a succeeded card registration is chargeable", () => {
    const charge = (registrationPaymentId: string) =>
      provider.gateway.chargeSavedCard({
        orderRef: "o",
        money: MONEY,
        registrationPaymentId,
      });

    async function registrationInState(
      state: "pending" | "declined" | "succeeded" | "refunded",
    ): Promise<string> {
      const session = await provider.gateway.registerCardForRecurring(CHECKOUT);
      const id = session.providerPaymentId;
      if (state === "declined") provider.completeCheckout(id, "declined");
      if (state === "succeeded" || state === "refunded")
        provider.completeCheckout(id, "succeeded");
      if (state === "refunded")
        await provider.gateway.refund({ providerPaymentId: id });
      return id;
    }

    it.each(["pending", "declined", "refunded"] as const)(
      "a %s registration is declined, with no payment id",
      async (state) => {
        const registration = await registrationInState(state);

        expect(await charge(registration)).toEqual({ kind: "declined" });
      },
    );

    async function rejectedRegistration(
      state: "plain" | "pending" | "refunded",
    ): Promise<string> {
      if (state === "pending") return registrationInState("pending");
      if (state === "refunded") return registrationInState("refunded");
      const plain = await startedPayment();
      provider.completeCheckout(plain, "succeeded");
      return plain;
    }

    it("a registration that succeeded is charged", async () => {
      const registration = await registrationInState("succeeded");

      expect((await charge(registration)).kind).toBe("succeeded");
    });

    it("a plain startCheckout payment that succeeded is declined, not chargeable as a card", async () => {
      const plain = await startedPayment();
      provider.completeCheckout(plain, "succeeded");

      expect(await charge(plain)).toEqual({ kind: "declined" });
    });

    it("an earlier saved-card charge is declined as a registration", async () => {
      const chargeId = await succeededCharge();

      expect(await charge(chargeId)).toEqual({ kind: "declined" });
    });

    it.each(["plain", "pending", "refunded"] as const)(
      "a declined charge on a %s registration consumes no script, no payment id and records nothing",
      async (state) => {
        const good = await registeredCard(); // pay_1
        const rejected = await rejectedRegistration(state); // pay_2
        provider.scriptNextCharge("unknown");

        expect(await charge(rejected)).toEqual({ kind: "declined" });
        const next = await charge(good);

        expect(next).toEqual({ kind: "unknown" });
        // The unknown charge is the first record made after the declined call, so it took pay_3.
        expect(await provider.gateway.fetchPayment("pay_3")).toMatchObject({
          status: "succeeded",
        });
      },
    );

    it("an unknown registration id still rejects with UnknownPaymentError", async () => {
      await expect(charge("pay_404")).rejects.toThrow(UnknownPaymentError);
    });

    it("a refund of the registration after a charge does not undo the charge", async () => {
      const registration = await registeredCard();
      const made = await charge(registration);
      if (made.kind !== "succeeded") throw new Error("expected a charge");

      await provider.gateway.refund({ providerPaymentId: registration });

      expect(
        (await provider.gateway.fetchPayment(made.providerPaymentId)).status,
      ).toBe("succeeded");
    });
  });

  describe("an invalid or repeated request does not consume the scripted outcome", () => {
    it("an empty order reference on a charge is InvalidOrderRefError and consumes no script", async () => {
      const registration = await registeredCard();
      provider.scriptNextCharge("declined");

      await expect(
        provider.gateway.chargeSavedCard({
          orderRef: "",
          money: MONEY,
          registrationPaymentId: registration,
        }),
      ).rejects.toThrow(InvalidOrderRefError);
      const outcome = await provider.gateway.chargeSavedCard({
        orderRef: "o",
        money: MONEY,
        registrationPaymentId: registration,
      });

      expect(outcome.kind).toBe("declined");
    });

    it("a payment id that repeats on a charge is DuplicatePaymentIdError and consumes no script", async () => {
      const ids = ["pay_1", "pay_1", "pay_2"];
      const repeating = createMockPaymentProvider({
        sign: fakeSign,
        nextPaymentId: () => ids.shift() ?? "pay_exhausted",
      });
      const session =
        await repeating.gateway.registerCardForRecurring(CHECKOUT);
      repeating.completeCheckout(session.providerPaymentId, "succeeded");
      repeating.scriptNextCharge("declined");
      const request = {
        orderRef: "o",
        money: MONEY,
        registrationPaymentId: session.providerPaymentId,
      };

      await expect(repeating.gateway.chargeSavedCard(request)).rejects.toThrow(
        DuplicatePaymentIdError,
      );
      const outcome = await repeating.gateway.chargeSavedCard(request);

      expect(outcome.kind).toBe("declined");
    });
  });
});

describe("order references and repeated payment ids", () => {
  it.each(["", undefined, null, 5])(
    "startCheckout and registerCardForRecurring reject the order reference %j with InvalidOrderRefError",
    async (orderRef) => {
      const request = { ...CHECKOUT, orderRef: orderRef as string };

      await expect(provider.gateway.startCheckout(request)).rejects.toThrow(
        InvalidOrderRefError,
      );
      await expect(
        provider.gateway.registerCardForRecurring(request),
      ).rejects.toThrow(InvalidOrderRefError);
    },
  );

  it("a rejected order reference spends no payment id", async () => {
    await expect(
      provider.gateway.startCheckout({ ...CHECKOUT, orderRef: "" }),
    ).rejects.toThrow(InvalidOrderRefError);

    expect(await startedPayment()).toBe("pay_1");
  });

  it("a repeated payment id from the injected source is DuplicatePaymentIdError and keeps the first payment", async () => {
    const repeating = createMockPaymentProvider({
      sign: fakeSign,
      nextPaymentId: () => "pay_1",
    });
    await repeating.gateway.startCheckout(CHECKOUT);

    await expect(
      repeating.gateway.startCheckout({
        ...CHECKOUT,
        money: { amountMinor: 1, currency: "EUR" },
      }),
    ).rejects.toThrow(DuplicatePaymentIdError);
    expect((await repeating.gateway.fetchPayment("pay_1")).money).toEqual(
      MONEY,
    );
  });
});

describe("money validation at checkout", () => {
  it.each([
    ["zero", { amountMinor: 0, currency: "EUR" }],
    ["negative zero", { amountMinor: -0, currency: "EUR" }],
    ["negative", { amountMinor: -1, currency: "EUR" }],
    ["fractional", { amountMinor: 10.5, currency: "EUR" }],
    ["NaN", { amountMinor: Number.NaN, currency: "EUR" }],
    ["infinite", { amountMinor: Number.POSITIVE_INFINITY, currency: "EUR" }],
    [
      "beyond the safe integers",
      { amountMinor: Number.MAX_SAFE_INTEGER + 1, currency: "EUR" },
    ],
    ["a lowercase currency", { amountMinor: 100, currency: "eur" }],
    ["a mixed-case currency", { amountMinor: 100, currency: "Eur" }],
    ["a four-letter currency", { amountMinor: 100, currency: "EURO" }],
    ["a two-letter currency", { amountMinor: 100, currency: "EU" }],
    ["an empty currency", { amountMinor: 100, currency: "" }],
    [
      "a currency with a trailing newline",
      { amountMinor: 100, currency: "EUR\n" },
    ],
    ["a currency with digits", { amountMinor: 100, currency: "E1R" }],
    ["a non-ASCII currency", { amountMinor: 100, currency: "ЕUR" }],
  ])(
    "startCheckout and registerCardForRecurring reject %s",
    async (_name, money) => {
      const request = { ...CHECKOUT, money };

      await expect(provider.gateway.startCheckout(request)).rejects.toThrow();
      await expect(
        provider.gateway.registerCardForRecurring(request),
      ).rejects.toThrow();
    },
  );

  it("accepts the largest safe amount and the smallest one", async () => {
    const smallest = await provider.gateway.startCheckout({
      ...CHECKOUT,
      money: { amountMinor: 1, currency: "MDL" },
    });
    const largest = await provider.gateway.startCheckout({
      ...CHECKOUT,
      money: { amountMinor: Number.MAX_SAFE_INTEGER, currency: "MDL" },
    });

    expect(
      (await provider.gateway.fetchPayment(smallest.providerPaymentId)).money
        .amountMinor,
    ).toBe(1);
    expect(
      (await provider.gateway.fetchPayment(largest.providerPaymentId)).money
        .amountMinor,
    ).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("a rejected checkout does not spend a payment id or leave a record", async () => {
    await expect(
      provider.gateway.startCheckout({
        ...CHECKOUT,
        money: { amountMinor: 0, currency: "MDL" },
      }),
    ).rejects.toThrow();

    const session = await provider.gateway.startCheckout(CHECKOUT);

    expect(session.providerPaymentId).toBe("pay_1");
  });

  it("the redirect url percent-encodes a hostile return url so it cannot add parameters", async () => {
    const session = await provider.gateway.startCheckout({
      ...CHECKOUT,
      returnUrl: "https://shop.example/back?x=1&evil=2#frag",
    });

    const { searchParams } = new URL(session.redirectUrl);

    expect([...searchParams.keys()]).toEqual(["return"]);
    expect(searchParams.get("return")).toBe(
      "https://shop.example/back?x=1&evil=2#frag",
    );
  });
});

describe("payment records are the provider's own", () => {
  it("a caller mutating its money object after startCheckout does not change the recorded payment", async () => {
    const money = { amountMinor: 4900, currency: "MDL" };
    const session = await provider.gateway.startCheckout({
      ...CHECKOUT,
      money,
    });

    money.amountMinor = 1;

    expect(
      (await provider.gateway.fetchPayment(session.providerPaymentId)).money,
    ).toEqual(MONEY);
  });

  it("a caller mutating a fetched reading does not change the next reading", async () => {
    const session = await provider.gateway.startCheckout({
      ...CHECKOUT,
      money: { amountMinor: 4900, currency: "MDL" },
    });
    const reading = await provider.gateway.fetchPayment(
      session.providerPaymentId,
    );

    Object.assign(reading.money, { amountMinor: 1, currency: "XXX" });

    expect(
      (await provider.gateway.fetchPayment(session.providerPaymentId)).money,
    ).toEqual({ amountMinor: 4900, currency: "MDL" });
  });
});

describe("independent providers", () => {
  it("share no payments, counters or scripted outcomes", async () => {
    const first = newProvider("first");
    const second = newProvider("second");
    const firstSession = await first.gateway.startCheckout(CHECKOUT);
    first.scriptNextCharge("declined");

    await expect(
      second.gateway.fetchPayment(firstSession.providerPaymentId),
    ).rejects.toThrow(UnknownPaymentError);
    const secondRegistration = (
      await second.gateway.registerCardForRecurring(CHECKOUT)
    ).providerPaymentId;
    second.completeCheckout(secondRegistration, "succeeded");
    const secondCharge = await second.gateway.chargeSavedCard({
      orderRef: "o",
      money: MONEY,
      registrationPaymentId: secondRegistration,
    });

    expect(secondRegistration).toBe("second_1");
    expect(secondCharge.kind).toBe("succeeded");
  });

  it("an event from one provider's checkout is verified by another with the same signer", async () => {
    const other = newProvider("other");
    const session = await other.gateway.startCheckout(CHECKOUT);

    const event = provider.verifier.verify(
      other.completeCheckout(session.providerPaymentId, "succeeded"),
    );

    expect(event.providerPaymentId).toBe("other_1");
  });
});

describe("the port is asynchronous even when the mock's work throws", () => {
  it("every gateway method returns a promise and reports failure as a rejection", async () => {
    const calls = [
      () => provider.gateway.fetchPayment("pay_404"),
      () => provider.gateway.refund({ providerPaymentId: "pay_404" }),
      () =>
        provider.gateway.chargeSavedCard({
          orderRef: "o",
          money: MONEY,
          registrationPaymentId: "pay_404",
        }),
    ];

    for (const call of calls) {
      let promise: Promise<unknown> | undefined;
      expect(() => {
        promise = call();
      }).not.toThrow();
      await expect(promise).rejects.toBeInstanceOf(Error);
    }
  });
});
