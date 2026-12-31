import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  selectPaymentProvider,
  type PaymentEnvironment,
} from "@/lib/server/payments/payment-selection";

import { ENVIRONMENT_ROWS } from "./payment-test-support";

const UNRECOGNISED_VALUES = ["MOCK", "Mock", " mock", "mock ", "maib", "true"];

describe("the environment table, row by row", () => {
  it.each(ENVIRONMENT_ROWS)(
    "answers $withMock for a selected mock in $name",
    ({ environment, withMock }) => {
      expect(
        selectPaymentProvider({ ...environment, PAYMENT_PROVIDER: "mock" }),
      ).toBe(withMock);
    },
  );

  it.each(ENVIRONMENT_ROWS)(
    "answers off with nothing selected in $name",
    ({ environment }) => {
      expect(selectPaymentProvider(environment)).toBe("off");
    },
  );

  it.each(ENVIRONMENT_ROWS)(
    "answers unrecognised for every other value in $name",
    ({ environment }) => {
      const answers = UNRECOGNISED_VALUES.map((PAYMENT_PROVIDER) =>
        selectPaymentProvider({ ...environment, PAYMENT_PROVIDER }),
      );

      expect(new Set(answers)).toEqual(new Set(["unrecognised"]));
    },
  );
});

describe("payments are off unless selected", () => {
  const anyValue = fc.oneof(
    fc.constantFrom("production", "preview", "development", "test", "", "mock"),
    fc.string(),
  );

  it("answers off for every environment without a selection or with an empty one", () => {
    fc.assert(
      fc.property(
        fc.record(
          {
            NODE_ENV: anyValue,
            VERCEL_ENV: anyValue,
            PAYMENT_PROVIDER: fc.constantFrom("", undefined),
            MOCK_PAYMENT_SIGNING_SECRET: anyValue,
          },
          { requiredKeys: [] },
        ),
        (environment) => {
          expect(selectPaymentProvider(environment)).toBe("off");
        },
      ),
    );
  });
});

describe("only an environment's own members count", () => {
  function inheriting(
    inherited: PaymentEnvironment,
    own: PaymentEnvironment,
  ): PaymentEnvironment {
    return Object.assign(Object.create(inherited) as PaymentEnvironment, own);
  }

  it("does not take a selection the environment only inherits", () => {
    const environment = inheriting(
      { PAYMENT_PROVIDER: "mock" },
      { NODE_ENV: "test" },
    );

    expect(selectPaymentProvider(environment)).toBe("off");
  });

  it("does not take an inherited mode or deployment as evidence against production", () => {
    for (const inherited of [
      { NODE_ENV: "development" },
      { VERCEL_ENV: "preview" },
    ]) {
      const environment = inheriting(inherited, { PAYMENT_PROVIDER: "mock" });

      expect(selectPaymentProvider(environment)).toBe("mock-refused");
    }
  });
});
