// M22 W3b-A, adversarial, over the instance's mock and its real HMAC signer. The existing suites forge the body of a
// `completeCheckout` callback and refuse a table of return addresses; here the callback is `signCompletion`'s, its
// members are altered as values, and every single edit of an accepted address is tried.
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { routing } from "@/i18n/routing";
import {
  composePaymentConfiguration,
  type PaymentsOn,
} from "@/lib/server/payments/payment-gateway-instance";

import { newSigningSecret } from "./payment-test-support";

const ORDER_REF = "V1StGXR8_Z5jdHi6B-myT";
const MONEY = { amountMinor: 500, currency: "USD" };
const BASE = "https://shop.example";
const HOSTED_PAGES = ["startCheckout", "registerCardForRecurring"] as const;
const REFUSAL = "A checkout's return address is not its order's credits page";
const PAYMENT = {
  providerPaymentId: "mock_held-elsewhere",
  orderRef: ORDER_REF,
  money: MONEY,
};

function paymentsOn(secret = newSigningSecret()): PaymentsOn {
  const configuration = composePaymentConfiguration({
    VERCEL_ENV: "preview",
    PAYMENT_PROVIDER: "mock",
    MOCK_PAYMENT_SIGNING_SECRET: secret,
  });
  if (configuration.kind !== "on") throw new Error("payments are off");
  return configuration;
}

const creditsPageOf = (locale: string, orderRef = ORDER_REF): string =>
  `/${locale}/account/credits?order=${orderRef}`;

const ACCEPTED_ADDRESSES: readonly string[] = routing.locales.map((locale) =>
  creditsPageOf(locale),
);

describe("a completion signed with the real signer, for a payment no instance ever started", () => {
  const secret = newSigningSecret();
  const signing = paymentsOn(secret).mock;
  const verifying = paymentsOn(secret).mock.verifier;
  const signed = signing.signCompletion(PAYMENT, "succeeded");

  it("verifies on another instance with the same secret, and on none with another", () => {
    expect(verifying.verify(signed)).toMatchObject({
      ...PAYMENT,
      status: "succeeded",
    });
    expect(() => paymentsOn().mock.verifier.verify(signed)).toThrow();
  });

  it.each([
    ["providerPaymentId", "mock_another"],
    ["orderRef", "W".repeat(21)],
    ["status", "declined"],
    ["status", "refunded"],
    ["amountMinor", 501],
    ["currency", "MDL"],
  ])("is rejected with %s altered to %j", (member, value) => {
    const body = JSON.stringify({
      ...(JSON.parse(signed.body) as Record<string, unknown>),
      [member]: value,
    });

    expect(body).not.toBe(signed.body);
    expect(() => verifying.verify({ ...signed, body })).toThrow();
  });

  it("is rejected under the signature of the same payment's decline", () => {
    const declined = signing.signCompletion(PAYMENT, "declined");
    const swapped = { body: signed.body, headers: declined.headers };

    expect(() => verifying.verify(swapped)).toThrow();
  });

  it.each(["succeeded", "declined"] as const)(
    "is byte for byte what completeCheckout signs for %s",
    async (result) => {
      const { providerPaymentId } = await signing.gateway.startCheckout({
        orderRef: ORDER_REF,
        money: MONEY,
        returnUrl: creditsPageOf("ro"),
      });

      expect(
        signing.signCompletion({ ...PAYMENT, providerPaymentId }, result),
      ).toEqual(signing.completeCheckout(providerPaymentId, result));
    },
  );
});

/** One edit of `text` at `at`: a character inserted, replaced, dropped, percent-encoded or case-flipped. */
function editsOf(text: string, at: number, character: string): string[] {
  const [head, tail] = [text.slice(0, at), text.slice(at)];
  const current = tail.charAt(0);
  const encoded = `%${current.charCodeAt(0).toString(16).padStart(2, "0")}`;
  const flipped =
    current === current.toLowerCase()
      ? current.toUpperCase()
      : current.toLowerCase();
  return [
    `${head}${character}${tail}`,
    `${head}${character}${tail.slice(1)}`,
    `${head}${tail.slice(1)}`,
    `${head}${encoded}${tail.slice(1)}`,
    `${head}${flipped}${tail.slice(1)}`,
  ];
}

const HOSTILE_CHARACTERS = [
  ..."/\\.?&#=%:@;+ -_aroRU0".split(""),
  "\t",
  "\n",
  "\r",
  "\u0000",
  "\u00a0",
  "\u2044",
  "\uff0f",
  "\u043e",
];

describe("the return address the instance's mock accepts", () => {
  const { gateway } = paymentsOn().mock;
  const start = (returnUrl: string, orderRef = ORDER_REF) =>
    gateway.startCheckout({ orderRef, money: MONEY, returnUrl });

  async function isRefused(returnUrl: string): Promise<boolean> {
    return start(returnUrl).then(
      () => false,
      (error: unknown) => (error as Error).message === REFUSAL,
    );
  }

  it("is no single edit of an accepted one, at any position", async () => {
    const edits = ACCEPTED_ADDRESSES.flatMap((address) =>
      Array.from({ length: address.length + 1 }, (_, at) =>
        HOSTILE_CHARACTERS.flatMap((character) =>
          editsOf(address, at, character),
        ),
      ).flat(),
    ).filter((edited) => !ACCEPTED_ADDRESSES.includes(edited));

    expect(edits.length).toBeGreaterThan(5_000);
    const accepted: string[] = [];
    for (const edited of new Set(edits)) {
      if (!(await isRefused(edited))) accepted.push(edited);
    }
    expect(accepted).toEqual([]);
  });

  it.each([
    `/ro/../ru/account/credits?order=${ORDER_REF}`,
    `/ro/%2e%2e/ru/account/credits?order=${ORDER_REF}`,
    `/ro/./account/credits?order=${ORDER_REF}`,
    `/ro//account/credits?order=${ORDER_REF}`,
    `/ro/account/credits/?order=${ORDER_REF}`,
    `\\\\shop.example\\ro\\account\\credits?order=${ORDER_REF}`,
    `/\\shop.example/ro/account/credits?order=${ORDER_REF}`,
    `javascript:/ro/account/credits?order=${ORDER_REF}`,
    `/ro-RO/account/credits?order=${ORDER_REF}`,
    `/RO/account/credits?order=${ORDER_REF}`,
    `//account/credits?order=${ORDER_REF}`,
    `/ro/account/credits?order=${ORDER_REF}&order=${ORDER_REF}`,
    `/ro/account/credits?next=x&order=${ORDER_REF}`,
    `/ro/account/credits%3Forder=${ORDER_REF}`,
    ` /ro/account/credits?order=${ORDER_REF} `,
    "",
  ])("is not %j", async (returnUrl) => {
    await expect(start(returnUrl)).rejects.toThrow(REFUSAL);
  });

  it.each(HOSTED_PAGES)(
    "keeps nothing of a refused address in the error of %s",
    async (operation) => {
      const refusal = await gateway[operation]({
        orderRef: ORDER_REF,
        money: MONEY,
        returnUrl: "https://sentinel.invalid/sentinel-path",
      }).then(
        () => undefined,
        (error: unknown) => error as Error,
      );

      expect(refusal?.message).toBe(REFUSAL);
      expect(
        JSON.stringify(refusal, Object.getOwnPropertyNames(refusal)),
      ).not.toContain("sentinel");
    },
  );

  it("hands on a test page of the platform's own origin, whatever the order reference holds", async () => {
    const orderRef = fc.oneof(
      fc.string({ unit: "binary", minLength: 1 }),
      fc.constantFrom(
        "../../..",
        "x#//evil.example",
        "x&next=//evil.example",
        "\\\\evil.example",
        "\r\n//evil.example",
      ),
    );

    await fc.assert(
      fc.asyncProperty(
        orderRef,
        fc.constantFrom(...routing.locales),
        async (reference, locale) => {
          const { redirectUrl } = await start(
            creditsPageOf(locale, reference),
            reference,
          );
          const target = new URL(redirectUrl, BASE);

          expect(target.origin).toBe(BASE);
          expect(target.pathname).toBe(`/${locale}/account/test-payment`);
        },
      ),
    );
  });
});
