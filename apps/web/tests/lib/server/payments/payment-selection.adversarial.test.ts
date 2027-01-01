import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { composePaymentConfiguration } from "@/lib/server/payments/payment-gateway-instance";
import {
  selectPaymentProvider,
  type PaymentEnvironment,
} from "@/lib/server/payments/payment-selection";

// What the paired file does not hold: generated near-misses of the exact words (D1, D2), values that are not strings,
// and proof of what is read at all when payments are not selected.

function nearMissesOf(word: string): fc.Arbitrary<string> {
  const capitalised = `${word.charAt(0).toUpperCase()}${word.slice(1)}`;
  return fc.oneof(
    fc.constantFrom(
      word.toUpperCase(),
      capitalised,
      ` ${word}`,
      `${word} `,
      `\t${word}`,
      `${word}\n`,
      `${word}\r\n`,
      `${word}\0`,
      `\uFEFF${word}`,
      `${word}\u200B`,
      `"${word}"`,
      `'${word}'`,
      `${word},${word}`,
      `${word}x`,
      word.slice(0, -1),
      // Cyrillic lookalikes of the Latin letters.
      word.replace("e", "\u0435").replace("o", "\u043E"),
    ),
    fc.string({ unit: "binary" }),
  );
}

const DEPLOYMENTS = ["preview", "development"];
const MODES = ["development", "test"];

const anyWord = fc.oneof(
  fc.constantFrom(
    ...DEPLOYMENTS,
    ...MODES,
    "production",
    "",
    "undefined",
    "null",
  ),
  ...["preview", "development", "production", "test"].map(nearMissesOf),
);

describe("a selected mock against near-miss deployments", () => {
  it("is refused for any VERCEL_ENV but the two exact words, whatever NODE_ENV says", () => {
    const deployment = anyWord.filter((word) => !DEPLOYMENTS.includes(word));

    fc.assert(
      fc.property(deployment, anyWord, (VERCEL_ENV, NODE_ENV) => {
        expect(
          selectPaymentProvider({
            VERCEL_ENV,
            NODE_ENV,
            PAYMENT_PROVIDER: "mock",
          }),
        ).toBe("mock-refused");
      }),
      { numRuns: 1_000 },
    );
  });

  it("is refused without VERCEL_ENV for any NODE_ENV but the two exact words", () => {
    const mode = anyWord.filter((word) => !MODES.includes(word));

    fc.assert(
      fc.property(mode, (NODE_ENV) => {
        expect(
          selectPaymentProvider({ NODE_ENV, PAYMENT_PROVIDER: "mock" }),
        ).toBe("mock-refused");
      }),
      { numRuns: 500 },
    );
  });

  it.each([
    ["a list of the word", ["preview"]],
    ["a boxed word", new String("preview")],
    ["an object printing the word", { toString: () => "preview" }],
    ["null", null],
    ["a number", 0],
  ])("is refused when VERCEL_ENV is %s", (_case, value) => {
    const environment = {
      VERCEL_ENV: value,
      NODE_ENV: "development",
      PAYMENT_PROVIDER: "mock",
    } as unknown as PaymentEnvironment;

    expect(selectPaymentProvider(environment)).toBe("mock-refused");
  });
});

describe("a selector that is nearly the mock's name", () => {
  it("is unrecognised for any non-empty word but the exact one, in every deployment", () => {
    const selector = nearMissesOf("mock").filter(
      (word) => word !== "" && word !== "mock",
    );

    fc.assert(
      fc.property(selector, anyWord, (PAYMENT_PROVIDER, VERCEL_ENV) => {
        expect(selectPaymentProvider({ PAYMENT_PROVIDER, VERCEL_ENV })).toBe(
          "unrecognised",
        );
      }),
      { numRuns: 500 },
    );
  });
});

describe("what a payment path that is not selected reads", () => {
  /** Raises for any look at a name other than the selector's, and for any look at the whole environment. */
  function onlyTheSelectorMayBeRead(selector: string | undefined) {
    const environment =
      selector === undefined ? {} : { PAYMENT_PROVIDER: selector };
    const forbid = (name: PropertyKey) => {
      if (name !== "PAYMENT_PROVIDER") {
        throw new Error(`read ${String(name)}`);
      }
    };
    return new Proxy<PaymentEnvironment>(environment, {
      get: (target, name) => {
        forbid(name);
        return Reflect.get(target, name) as unknown;
      },
      has: (target, name) => {
        forbid(name);
        return Reflect.has(target, name);
      },
      getOwnPropertyDescriptor: (target, name) => {
        forbid(name);
        return Reflect.getOwnPropertyDescriptor(target, name);
      },
      ownKeys: () => {
        throw new Error("listed the environment");
      },
    });
  }

  it.each([undefined, "", "MOCK", "maib"])(
    "is the selector alone when it holds %j, and nothing is raised",
    (selector) => {
      const environment = onlyTheSelectorMayBeRead(selector);

      expect(composePaymentConfiguration(environment)).toEqual({ kind: "off" });
    },
  );

  it("is more than the selector once the mock is selected (control)", () => {
    const environment = onlyTheSelectorMayBeRead("mock");

    expect(() => composePaymentConfiguration(environment)).toThrow(/^read /);
  });
});
