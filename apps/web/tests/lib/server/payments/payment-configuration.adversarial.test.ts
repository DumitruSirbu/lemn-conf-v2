import {
  createMockPaymentProvider,
  type CreditPack,
  type RoutingRow,
} from "@lemnaria/configurator-domain";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  assertUsablePaymentOffer,
  InvalidPaymentConfigurationError,
  L5_ROUTING_TABLE,
  PLACEHOLDER_CREDIT_PACKS,
  SHIPPED_PAYMENT_OFFER,
  type PaymentOffer,
} from "@/lib/server/payments/payment-configuration";
import { composePaymentConfiguration } from "@/lib/server/payments/payment-gateway-instance";

import { newSigningSecret } from "./payment-test-support";

// What the paired file does not hold: an offer whose table or packs are not what their types say. M22 §11.4 W3a-7
// asks for a named error naming the pack or the row, and the domain has `INVALID_TABLE` and `NO_PACKS` for these.

const SENTINEL = "sentinel-thrown-by-the-offer";

const NOT_A_LIST: readonly (readonly [string, unknown])[] = [
  ["null", null],
  ["undefined", undefined],
  ["an object", {}],
  ["a string", "placeholder-10"],
  ["a number", 1],
];

const adapters = [
  createMockPaymentProvider({ sign: () => "", nextPaymentId: () => "" })
    .gateway,
];

const realPack: CreditPack = {
  id: "pack-10",
  credits: 10,
  money: { amountMinor: 700, currency: "EUR" },
};

function offerOf(table: unknown, packs: unknown): PaymentOffer {
  return { table, packs } as PaymentOffer;
}

function errorOf(offer: PaymentOffer): unknown {
  try {
    assertUsablePaymentOffer({ ...offer, adapters });
  } catch (error) {
    return error;
  }
  return undefined;
}

function codesOf(error: unknown): string[] {
  expect(error).toBeInstanceOf(InvalidPaymentConfigurationError);
  return (error as InvalidPaymentConfigurationError).problems.map(
    ({ code }) => code,
  );
}

function withThrowingGetter(field: string): unknown {
  return Object.defineProperty({}, field, {
    enumerable: true,
    get: () => {
      throw new Error(SENTINEL);
    },
  });
}

function revokedProxy(target: object): unknown {
  const { proxy, revoke } = Proxy.revocable(target, {});
  revoke();
  return proxy;
}

describe("a table that is not a list", () => {
  it.each(NOT_A_LIST)(
    "is INVALID_TABLE beside real packs when it is %s (control)",
    (_case, table) => {
      const error = errorOf(offerOf(table, [realPack]));

      expect(codesOf(error)).toEqual(["INVALID_TABLE"]);
    },
  );

  it.each(NOT_A_LIST)(
    "is INVALID_TABLE beside the placeholder packs when it is %s",
    (_case, table) => {
      const error = errorOf(offerOf(table, PLACEHOLDER_CREDIT_PACKS));

      expect(codesOf(error)).toEqual(["INVALID_TABLE"]);
    },
  );
});

describe("packs that are not a list", () => {
  it.each(NOT_A_LIST)("are NO_PACKS when they are %s", (_case, packs) => {
    const error = errorOf(offerOf(L5_ROUTING_TABLE, packs));

    expect(codesOf(error)).toContain("NO_PACKS");
  });
});

describe("an entry that raises when read", () => {
  it.each([
    [
      "a pack whose id getter throws",
      offerOf(L5_ROUTING_TABLE, [withThrowingGetter("id")]),
    ],
    [
      "a row whose provider getter throws",
      offerOf([withThrowingGetter("provider")], PLACEHOLDER_CREDIT_PACKS),
    ],
    ["a revoked pack", offerOf(L5_ROUTING_TABLE, [revokedProxy({})])],
    ["a revoked row", offerOf([revokedProxy({})], PLACEHOLDER_CREDIT_PACKS)],
  ])("is a named configuration error for %s", (_case, offer) => {
    const error = errorOf(offer);

    expect(error).toBeInstanceOf(InvalidPaymentConfigurationError);
    expect(String(error)).not.toContain(SENTINEL);
  });
});

describe("the offer as the payment path meets it", () => {
  const permitted = () => ({
    VERCEL_ENV: "preview",
    PAYMENT_PROVIDER: "mock",
    MOCK_PAYMENT_SIGNING_SECRET: newSigningSecret(),
  });

  it.each([
    ["no table", offerOf(null, PLACEHOLDER_CREDIT_PACKS)],
    ["no packs", offerOf(L5_ROUTING_TABLE, null)],
  ])("throws the named error for %s when payments are on", (_case, offer) => {
    expect(() => composePaymentConfiguration(permitted(), offer)).toThrow(
      InvalidPaymentConfigurationError,
    );
  });

  it.each([
    ["no table and no packs", offerOf(null, null)],
    ["hostile entries", offerOf([revokedProxy({})], [revokedProxy({})])],
  ])("is never looked at with payments off: %s", (_case, offer) => {
    expect(
      composePaymentConfiguration({ VERCEL_ENV: "preview" }, offer),
    ).toEqual({ kind: "off" });
  });
});

describe("entries of any shape", () => {
  it("raise nothing but the named error", () => {
    const entries = fc.array(fc.anything(), { maxLength: 4 });

    fc.assert(
      fc.property(entries, entries, (table, packs) => {
        const error = errorOf(offerOf(table, packs));

        if (error !== undefined) {
          expect(error).toBeInstanceOf(InvalidPaymentConfigurationError);
        }
      }),
      { numRuns: 500 },
    );
  });
});

describe("placeholder packs beside any other provider name", () => {
  it("name the row for every provider that is not exactly the mock", () => {
    const provider = fc.oneof(
      fc.constantFrom("Mock", "MOCK", "mock ", " mock", "", "maib"),
      fc.string().filter((name) => name !== "mock"),
    );

    fc.assert(
      fc.property(provider, (name) => {
        const table = [
          ...L5_ROUTING_TABLE,
          { line: "lead-fee", country: "MD", provider: name },
        ] as readonly RoutingRow[];

        const error = errorOf(offerOf(table, PLACEHOLDER_CREDIT_PACKS));

        expect(codesOf(error)).toContain(
          "PLACEHOLDER_PACKS_WITH_REAL_PROVIDER",
        );
      }),
    );
  });
});

describe("the shipped offer", () => {
  it("cannot be changed by a reader of it", () => {
    const { table, packs } = SHIPPED_PAYMENT_OFFER;
    const parts: unknown[] = [
      SHIPPED_PAYMENT_OFFER,
      table,
      packs,
      ...table,
      ...packs,
      ...packs.map(({ money }) => money),
    ];

    for (const part of parts) expect(Object.isFrozen(part)).toBe(true);
  });
});
