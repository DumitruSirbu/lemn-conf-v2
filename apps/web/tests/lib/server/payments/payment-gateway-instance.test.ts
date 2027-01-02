import {
  createMockPaymentProvider,
  type MockPaymentProvider,
} from "@lemnaria/configurator-domain";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { routing } from "@/i18n/routing";
import {
  createMockSigner,
  MockSigningSecretUnavailableError,
} from "@/lib/server/payments/mock-signer";
import {
  InvalidPaymentConfigurationError,
  PLACEHOLDER_CREDIT_PACKS,
  SHIPPED_PAYMENT_OFFER,
  type PaymentOffer,
} from "@/lib/server/payments/payment-configuration";
import {
  composePaymentConfiguration,
  getPaymentConfiguration,
  PAYMENT_PROCESS_STATE_KEY,
  type PaymentsOn,
} from "@/lib/server/payments/payment-gateway-instance";
import {
  MockPaymentProviderRefusedError,
  type PaymentEnvironment,
} from "@/lib/server/payments/payment-selection";

import { ENVIRONMENT_ROWS, newSigningSecret } from "./payment-test-support";

vi.mock("@lemnaria/configurator-domain", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@lemnaria/configurator-domain")>();
  return {
    ...actual,
    createMockPaymentProvider: vi.fn(actual.createMockPaymentProvider),
  };
});

vi.mock("@/lib/server/payments/mock-signer", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/server/payments/mock-signer")>();
  return { ...actual, createMockSigner: vi.fn(actual.createMockSigner) };
});

const PAYMENT_VARIABLES = [
  "PAYMENT_PROVIDER",
  "MOCK_PAYMENT_SIGNING_SECRET",
  "VERCEL_ENV",
  "NODE_ENV",
];

const INVALID_OFFER: PaymentOffer = { table: [], packs: [] };

const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

beforeEach(() => {
  Reflect.deleteProperty(globalThis, PAYMENT_PROCESS_STATE_KEY);
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** An environment whose secret counts the times it is read. */
function watchingTheSecret(
  environment: PaymentEnvironment,
  secret: string | undefined,
): { environment: PaymentEnvironment; reads: () => number } {
  const read = vi.fn(() => secret);
  const watched = Object.defineProperty(
    { ...environment },
    "MOCK_PAYMENT_SIGNING_SECRET",
    { get: read, enumerable: true },
  );
  return { environment: watched, reads: () => read.mock.calls.length };
}

function permitted(secret = newSigningSecret()): PaymentEnvironment {
  return {
    VERCEL_ENV: "preview",
    NODE_ENV: "production",
    PAYMENT_PROVIDER: "mock",
    MOCK_PAYMENT_SIGNING_SECRET: secret,
  };
}

function paymentsOn(environment: PaymentEnvironment): PaymentsOn {
  const configuration = composePaymentConfiguration(environment);
  if (configuration.kind !== "on") throw new Error("payments are off");
  return configuration;
}

function stubProcessEnvironment(environment: PaymentEnvironment): void {
  for (const name of PAYMENT_VARIABLES) vi.stubEnv(name, undefined);
  for (const [name, value] of Object.entries(environment)) {
    vi.stubEnv(name, value as string);
  }
}

function expectNothingBuilt(): void {
  expect(createMockPaymentProvider).not.toHaveBeenCalled();
  expect(createMockSigner).not.toHaveBeenCalled();
}

describe("payments off", () => {
  it.each([
    ["no selection", {}],
    ["an empty selection", { PAYMENT_PROVIDER: "" }],
  ])(
    "builds, reads, validates and logs nothing in production with %s",
    (_case, selection) => {
      const { environment, reads } = watchingTheSecret(
        { NODE_ENV: "production", VERCEL_ENV: "production", ...selection },
        "anything",
      );

      const configuration = composePaymentConfiguration(
        environment,
        INVALID_OFFER,
      );

      expect(configuration).toEqual({ kind: "off" });
      expect(reads()).toBe(0);
      expect(warn).not.toHaveBeenCalled();
      expectNothingBuilt();
    },
  );

  it("is the answer for every environment without a selection or with an empty one", () => {
    const anyValue = fc.oneof(
      fc.constantFrom("production", "preview", "development", "test", "mock"),
      fc.string(),
    );
    const unselected = fc.record(
      {
        NODE_ENV: anyValue,
        VERCEL_ENV: anyValue,
        PAYMENT_PROVIDER: fc.constantFrom("", undefined),
      },
      { requiredKeys: [] },
    );

    fc.assert(
      fc.property(unselected, anyValue, (environment, secret) => {
        vi.clearAllMocks();
        const watched = watchingTheSecret(environment, secret);

        const configuration = composePaymentConfiguration(
          watched.environment,
          INVALID_OFFER,
        );

        expect(configuration).toEqual({ kind: "off" });
        expect(watched.reads()).toBe(0);
        expect(warn).not.toHaveBeenCalled();
        expectNothingBuilt();
      }),
    );
  });

  it.each(ENVIRONMENT_ROWS)(
    "is the answer with nothing selected in $name",
    ({ environment }) => {
      const watched = watchingTheSecret(environment, newSigningSecret());

      expect(composePaymentConfiguration(watched.environment)).toEqual({
        kind: "off",
      });
      expect(watched.reads()).toBe(0);
      expectNothingBuilt();
    },
  );
});

describe("a selected mock, by environment", () => {
  it.each(ENVIRONMENT_ROWS)(
    "meets $withMock in $name",
    ({ environment, withMock }) => {
      const { environment: selected, reads } = watchingTheSecret(
        { ...environment, PAYMENT_PROVIDER: "mock" },
        newSigningSecret(),
      );
      const compose = () => composePaymentConfiguration(selected);

      if (withMock === "mock") {
        expect(compose().kind).toBe("on");
        return;
      }
      expect(compose).toThrow(MockPaymentProviderRefusedError);
      expect(reads()).toBe(0);
      expectNothingBuilt();
    },
  );
});

describe("a mock refused in production", () => {
  const refused = {
    VERCEL_ENV: "production",
    PAYMENT_PROVIDER: "mock",
    LEMNARIA_E2E_FAKE_PRICE_BOOK: "1",
    SENTINEL: "sentinel-of-another-variable",
  };

  it("is refused for the refusal and not for a missing secret", () => {
    expect(() => composePaymentConfiguration(refused)).toThrow(
      MockPaymentProviderRefusedError,
    );
  });

  it("names the selector and holds no value of the environment", () => {
    const environment = {
      ...refused,
      NODE_ENV: "production",
      MOCK_PAYMENT_SIGNING_SECRET: "sentinel-in-the-secret",
    };
    let message = "";

    try {
      composePaymentConfiguration(environment);
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toContain("PAYMENT_PROVIDER");
    for (const value of ["sentinel", "mock", "production"]) {
      expect(message).not.toContain(value);
    }
  });

  it("is refused again by the next read of the process", () => {
    stubProcessEnvironment({
      VERCEL_ENV: "production",
      PAYMENT_PROVIDER: "mock",
    });

    expect(getPaymentConfiguration).toThrow(MockPaymentProviderRefusedError);
    expect(getPaymentConfiguration).toThrow(MockPaymentProviderRefusedError);
  });

  it("is refused by a process that already built the mock elsewhere", () => {
    stubProcessEnvironment(permitted());
    getPaymentConfiguration();
    vi.stubEnv("VERCEL_ENV", "production");

    expect(getPaymentConfiguration).toThrow(MockPaymentProviderRefusedError);
  });
});

describe("an unrecognised selection", () => {
  it.each(["MOCK", " mock", "maib", "true"])(
    "answers off for %j and writes one line a process, without the value",
    (PAYMENT_PROVIDER) => {
      stubProcessEnvironment({ VERCEL_ENV: "production", PAYMENT_PROVIDER });

      const answers = [getPaymentConfiguration(), getPaymentConfiguration()];

      expect(answers).toEqual([{ kind: "off" }, { kind: "off" }]);
      expect(warn).toHaveBeenCalledTimes(1);
      const line = String(warn.mock.calls[0]?.join(" "));
      expect(line).toContain("PAYMENT_PROVIDER");
      expect(line).not.toContain(PAYMENT_PROVIDER);
      expectNothingBuilt();
    },
  );
});

describe("payments on", () => {
  it("routes to the mock's gateway and offers the placeholder packs", () => {
    const { mock, routing, packs } = paymentsOn(permitted());

    expect(routing.adapters).toEqual([mock.gateway]);
    expect(packs).toBe(PLACEHOLDER_CREDIT_PACKS);
  });

  it("throws for an offer with a problem", () => {
    const offer = { ...SHIPPED_PAYMENT_OFFER, packs: [] };

    expect(() => composePaymentConfiguration(permitted(), offer)).toThrow(
      InvalidPaymentConfigurationError,
    );
  });

  it("holds nothing of a build that fails its validation, and builds again on the next read", () => {
    stubProcessEnvironment(permitted());
    // A mock that declares no revenue line, so the shipped table does not validate against it.
    vi.mocked(createMockPaymentProvider).mockImplementationOnce(
      () =>
        ({
          gateway: {
            provider: "mock",
            capabilities: { merchantOfRecord: false, revenueLines: [] },
          },
        }) as unknown as MockPaymentProvider,
    );

    expect(getPaymentConfiguration).toThrow(InvalidPaymentConfigurationError);
    expect(getPaymentConfiguration().kind).toBe("on");
    expect(createMockPaymentProvider).toHaveBeenCalledTimes(2);
  });

  it("throws for an absent secret on every read, then builds once it is there", () => {
    stubProcessEnvironment({
      VERCEL_ENV: "preview",
      PAYMENT_PROVIDER: "mock",
    });

    expect(getPaymentConfiguration).toThrow(MockSigningSecretUnavailableError);
    expect(getPaymentConfiguration).toThrow(MockSigningSecretUnavailableError);
    vi.stubEnv("MOCK_PAYMENT_SIGNING_SECRET", newSigningSecret());
    expect(getPaymentConfiguration().kind).toBe("on");
  });

  it("verifies its own callback and refuses a tampered body or another secret's", async () => {
    const { mock } = paymentsOn(permitted());
    const session = await mock.gateway.startCheckout({
      orderRef: "order-1",
      money: { amountMinor: 500, currency: "USD" },
      returnUrl: "/ro/account/credits?order=order-1",
    });
    const callback = mock.completeCheckout(
      session.providerPaymentId,
      "succeeded",
    );
    const tampered = {
      ...callback,
      body: callback.body.replace("order-1", "order-2"),
    };

    expect(mock.verifier.verify(callback).orderRef).toBe("order-1");
    expect(tampered.body).not.toBe(callback.body);
    expect(() => mock.verifier.verify(tampered)).toThrow();
    expect(() =>
      paymentsOn(permitted()).mock.verifier.verify(callback),
    ).toThrow();
  });

  it("gives 1,000 checkouts 1,000 distinct random ids", async () => {
    const { mock } = paymentsOn(permitted());

    const ids: string[] = [];
    for (let index = 0; index < 1_000; index += 1) {
      const session = await mock.gateway.startCheckout({
        orderRef: `order-${String(index)}`,
        money: { amountMinor: 500, currency: "USD" },
        returnUrl: `/ro/account/credits?order=order-${String(index)}`,
      });
      ids.push(session.providerPaymentId);
    }

    expect(new Set(ids).size).toBe(1_000);
    for (const id of ids) {
      expect(id).toMatch(
        /^mock_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
    }
  });
});

describe("the mock's page for a checkout", () => {
  const ORDER_REF = "V1StGXR8_Z5jdHi6B-myT";

  function checkoutReturningTo(returnUrl: string) {
    return paymentsOn(permitted()).mock.gateway.startCheckout({
      orderRef: ORDER_REF,
      money: { amountMinor: 500, currency: "USD" },
      returnUrl,
    });
  }

  it.each(routing.locales)(
    "is the test page of the same order in %s",
    async (locale) => {
      const session = await checkoutReturningTo(
        `/${locale}/account/credits?order=${ORDER_REF}`,
      );

      expect(session.redirectUrl).toBe(
        `/${locale}/account/test-payment?order=${ORDER_REF}`,
      );
    },
  );

  it.each([
    [
      "an absolute address",
      `https://shop.example/ro/account/credits?order=${ORDER_REF}`,
    ],
    [
      "a protocol-relative address",
      `//shop.example/ro/account/credits?order=${ORDER_REF}`,
    ],
    [
      "a locale the platform does not have",
      `/en/account/credits?order=${ORDER_REF}`,
    ],
    ["no locale", `/account/credits?order=${ORDER_REF}`],
    ["another page", `/ro/account/kitchens?order=${ORDER_REF}`],
    ["another order", "/ro/account/credits?order=another"],
    ["no order", "/ro/account/credits"],
    ["a second parameter", `/ro/account/credits?order=${ORDER_REF}&next=x`],
    ["a fragment", `/ro/account/credits?order=${ORDER_REF}#x`],
    ["a trailing newline", `/ro/account/credits?order=${ORDER_REF}\n`],
  ])("refuses a return address with %s", async (_case, returnUrl) => {
    await expect(checkoutReturningTo(returnUrl)).rejects.toThrow(
      "A checkout's return address is not its order's credits page",
    );
  });
});

describe("one instance a process", () => {
  it("answers two reads with the same gateway, built once", () => {
    stubProcessEnvironment(permitted());

    const first = getPaymentConfiguration();

    expect(getPaymentConfiguration()).toBe(first);
    expect(createMockPaymentProvider).toHaveBeenCalledTimes(1);
  });

  it("is shared with a second copy of the module", async () => {
    stubProcessEnvironment(permitted());
    const first = getPaymentConfiguration();
    vi.resetModules();

    const second = await import(
      "@/lib/server/payments/payment-gateway-instance"
    );

    expect(second.getPaymentConfiguration).not.toBe(getPaymentConfiguration);
    expect(second.getPaymentConfiguration()).toBe(first);
  });

  it("reads no payment variable and builds nothing when imported", async () => {
    const readNames: string[] = [];
    const environment = process.env;
    process.env = new Proxy(environment, {
      get: (target, name) => {
        readNames.push(String(name));
        return Reflect.get(target, name) as unknown;
      },
      getOwnPropertyDescriptor: (target, name) => {
        readNames.push(String(name));
        return Reflect.getOwnPropertyDescriptor(target, name);
      },
    });
    vi.resetModules();

    try {
      await import("@/lib/server/payments/payment-gateway-instance");
    } finally {
      process.env = environment;
    }

    expect(
      readNames.filter((name) => PAYMENT_VARIABLES.includes(name)),
    ).toEqual([]);
    expectNothingBuilt();
  });

  it("reads no variable beyond the four of the payment path", () => {
    const readNames = new Set<string>();
    const watched = (environment: PaymentEnvironment) =>
      new Proxy(environment, {
        get: (target, name) => {
          readNames.add(String(name));
          return Reflect.get(target, name) as unknown;
        },
        getOwnPropertyDescriptor: (target, name) => {
          readNames.add(String(name));
          return Reflect.getOwnPropertyDescriptor(target, name);
        },
      });
    const offVercel: PaymentEnvironment = {
      NODE_ENV: "test",
      PAYMENT_PROVIDER: "mock",
      MOCK_PAYMENT_SIGNING_SECRET: newSigningSecret(),
    };

    composePaymentConfiguration(watched(permitted()));
    composePaymentConfiguration(watched(offVercel));

    expect([...readNames].sort()).toEqual([...PAYMENT_VARIABLES].sort());
  });
});
