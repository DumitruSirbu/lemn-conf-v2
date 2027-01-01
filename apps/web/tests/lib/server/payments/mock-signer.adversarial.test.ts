import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { inspect } from "node:util";

import {
  MOCK_SIGNATURE_HEADER,
  ProviderEventRejectedError,
  type RawProviderEvent,
} from "@lemnaria/configurator-domain";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createMockSigner,
  MockSigningSecretUnavailableError,
} from "@/lib/server/payments/mock-signer";
import { SHIPPED_PAYMENT_OFFER } from "@/lib/server/payments/payment-configuration";
import {
  composePaymentConfiguration,
  type PaymentsOn,
} from "@/lib/server/payments/payment-gateway-instance";
import type { PaymentEnvironment } from "@/lib/server/payments/payment-selection";

import { newSigningSecret } from "./payment-test-support";

// What the paired files do not hold: generated near-miss secrets, non-string secrets, every surface an error or the
// built configuration could leak through, and forged callbacks against the real HMAC signer.

const HEX_DIGITS = "0123456789abcdef";
const LEAK_WINDOW = 8;

function permitted(secret: string): PaymentEnvironment {
  return {
    VERCEL_ENV: "preview",
    PAYMENT_PROVIDER: "mock",
    MOCK_PAYMENT_SIGNING_SECRET: secret,
  };
}

function paymentsOn(secret: string): PaymentsOn {
  const configuration = composePaymentConfiguration(permitted(secret));
  if (configuration.kind !== "on") throw new Error("payments are off");
  return configuration;
}

/** Every way a value is likely to be written out. */
function renderingsOf(value: unknown): string {
  const extras =
    value instanceof Error
      ? [value.message, value.stack, inspect(value.cause)]
      : [];
  return [
    String(value),
    JSON.stringify(value),
    inspect(value, { depth: Infinity, showHidden: true, getters: true }),
    ...extras,
  ].join("\n");
}

function expectNoPartOf(secret: string, text: string): void {
  const lowered = text.toLowerCase();
  for (let start = 0; start + LEAK_WINDOW <= secret.length; start += 1) {
    const window = secret.slice(start, start + LEAK_WINDOW).toLowerCase();
    expect(lowered).not.toContain(window);
  }
}

function errorFrom(work: () => unknown): Error {
  try {
    work();
  } catch (error) {
    return error as Error;
  }
  throw new Error("nothing was raised");
}

describe("near-miss secrets", () => {
  const nasty = fc.constantFrom(
    "A",
    "F",
    "g",
    "x",
    "-",
    " ",
    "\t",
    "\n",
    "\r",
    "\0",
    "\uFF10", // full-width zero
    "\u0430", // Cyrillic a
  );
  const validSecret = fc
    .uint8Array({ minLength: 32, maxLength: 32 })
    .map((bytes) => Buffer.from(bytes).toString("hex"));
  const position = fc.integer({ min: 0, max: 63 });

  it("accepts any thirty-two bytes written as lower-case hexadecimal", () => {
    fc.assert(
      fc.property(validSecret, (secret) => {
        expect(createMockSigner(secret)("body")).toMatch(/^[0-9a-f]{64}$/);
      }),
    );
  });

  it("refuses one character replaced, added or removed anywhere", () => {
    const edit = fc.constantFrom("replace", "insert", "delete", "append");

    fc.assert(
      fc.property(
        validSecret,
        position,
        nasty,
        edit,
        (secret, at, bad, kind) => {
          const head = secret.slice(0, at);
          const mutant = {
            replace: `${head}${bad}${secret.slice(at + 1)}`,
            insert: `${head}${bad}${secret.slice(at)}`,
            delete: `${head}${secret.slice(at + 1)}`,
            append: `${secret}${bad}`,
          }[kind];

          expect(() => createMockSigner(mutant)).toThrow(
            MockSigningSecretUnavailableError,
          );
        },
      ),
      { numRuns: 1_000 },
    );
  });

  it("refuses every length but sixty-four", () => {
    for (let length = 0; length <= 200; length += 1) {
      const secret = HEX_DIGITS.repeat(13).slice(0, length);
      const create = () => createMockSigner(secret);

      if (length === 64) expect(create).not.toThrow();
      else expect(create).toThrow(MockSigningSecretUnavailableError);
    }
  });

  const good = newSigningSecret();

  it.each([
    ["followed by CR LF", `${good}\r\n`],
    ["followed by a space", `${good} `],
    ["the first of two lines", `${good}\n${good}`],
    ["a line after a comment", `#\n${good}`],
    ["quoted", `"${good}"`],
    ["prefixed 0x", `0x${good}`],
    ["a list holding the secret", [good]],
    ["a boxed secret", new String(good)],
    ["an object printing the secret", { toString: () => good }],
    ["the secret's bytes", Buffer.from(good, "hex")],
    ["null", null],
  ])("refuses a secret %s", (_case, unusable) => {
    expect(() => createMockSigner(unusable)).toThrow(
      MockSigningSecretUnavailableError,
    );
  });

  it("takes no other variable and no inherited value for the secret", () => {
    const borrowed = {
      VERCEL_ENV: "preview",
      PAYMENT_PROVIDER: "mock",
      DIGEST_SECRET: newSigningSecret(),
      CRON_SECRET: newSigningSecret(),
    };
    const inherited = Object.assign(
      Object.create({ MOCK_PAYMENT_SIGNING_SECRET: newSigningSecret() }),
      { VERCEL_ENV: "preview", PAYMENT_PROVIDER: "mock" },
    ) as PaymentEnvironment;

    for (const environment of [borrowed, inherited]) {
      expect(() => composePaymentConfiguration(environment)).toThrow(
        MockSigningSecretUnavailableError,
      );
    }
  });
});

describe("what the payment path writes out", () => {
  const CONSOLE_METHODS = ["log", "info", "warn", "error", "debug"] as const;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function watchConsole() {
    return CONSOLE_METHODS.map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    );
  }

  it("holds no part of a refused secret in the error", () => {
    const secret = newSigningSecret();
    const console = watchConsole();

    const error = errorFrom(() =>
      composePaymentConfiguration(permitted(`${secret}\n`)),
    );

    expect(error).toBeInstanceOf(MockSigningSecretUnavailableError);
    expectNoPartOf(secret, renderingsOf(error));
    for (const spy of console) expect(spy).not.toHaveBeenCalled();
  });

  it("holds no value of any variable in the refusal", () => {
    const values = {
      NODE_ENV: newSigningSecret(),
      VERCEL_ENV: newSigningSecret(),
      MOCK_PAYMENT_SIGNING_SECRET: newSigningSecret(),
      DIGEST_SECRET: newSigningSecret(),
    };

    const error = errorFrom(() =>
      composePaymentConfiguration({ ...values, PAYMENT_PROVIDER: "mock" }),
    );

    const written = renderingsOf(error);
    for (const value of Object.values(values)) expectNoPartOf(value, written);
  });

  it("holds no value of the environment in the invalid-configuration error", () => {
    const secret = newSigningSecret();

    const error = errorFrom(() =>
      composePaymentConfiguration(permitted(secret), {
        ...SHIPPED_PAYMENT_OFFER,
        packs: [],
      }),
    );

    expectNoPartOf(secret, renderingsOf(error));
  });

  it("holds no part of the secret in the built configuration or a callback", async () => {
    const secret = newSigningSecret();
    const console = watchConsole();
    const configuration = paymentsOn(secret);
    const { providerPaymentId, redirectUrl } =
      await configuration.mock.gateway.startCheckout({
        orderRef: "order-1",
        money: { amountMinor: 500, currency: "USD" },
        returnUrl: "/ro/account/credits?order=order-1",
      });

    const callback = configuration.mock.completeCheckout(
      providerPaymentId,
      "succeeded",
    );

    expectNoPartOf(secret, renderingsOf(configuration));
    expectNoPartOf(secret, renderingsOf(callback));
    expectNoPartOf(secret, redirectUrl);
    for (const spy of console) expect(spy).not.toHaveBeenCalled();
  });
});

describe("a forged callback against the real signer", () => {
  const secret = newSigningSecret();

  async function declinedCallback(orderRef: string) {
    const { mock } = paymentsOn(secret);
    const { providerPaymentId } = await mock.gateway.startCheckout({
      orderRef,
      money: { amountMinor: 500, currency: "USD" },
      returnUrl: `/ro/account/credits?order=${orderRef}`,
    });
    return {
      verifier: mock.verifier,
      callback: mock.completeCheckout(providerPaymentId, "declined"),
    };
  }

  function signatureOf({ headers }: RawProviderEvent): string {
    return headers[MOCK_SIGNATURE_HEADER] ?? "";
  }

  function signedBy(body: string, signature: string): RawProviderEvent {
    return { body, headers: { [MOCK_SIGNATURE_HEADER]: signature } };
  }

  it.each([
    ["status", "succeeded"],
    ["amountMinor", 50_000],
    ["currency", "EUR"],
    ["orderRef", "order-of-another-buyer"],
    ["providerPaymentId", "mock_another"],
  ])("is rejected with %s changed", async (field, value) => {
    const { verifier, callback } = await declinedCallback("order-1");
    const fields = JSON.parse(callback.body) as Record<string, unknown>;
    const body = JSON.stringify({ ...fields, [field]: value });

    expect(body).not.toBe(callback.body);
    expect(() =>
      verifier.verify(signedBy(body, signatureOf(callback))),
    ).toThrow(ProviderEventRejectedError);
  });

  it("is rejected with any one character of the body replaced, dropped or added", async () => {
    const { verifier, callback } = await declinedCallback("order-1");
    const { body } = callback;
    const signature = signatureOf(callback);

    for (let at = 0; at <= body.length; at += 1) {
      const [head, tail] = [body.slice(0, at), body.slice(at)];
      const mutants = [
        `${head} ${tail}`,
        ...(at < body.length
          ? [
              `${head}${tail.slice(1)}`,
              `${head}${tail.startsWith("1") ? "2" : "1"}${tail.slice(1)}`,
            ]
          : []),
      ];
      for (const mutant of mutants) {
        expect(() => verifier.verify(signedBy(mutant, signature))).toThrow(
          ProviderEventRejectedError,
        );
      }
    }
  });

  it("is rejected with a signature that is not exactly the body's", async () => {
    const first = await declinedCallback("order-1");
    const second = await declinedCallback("order-2");
    const signature = signatureOf(first.callback);
    const forged = [
      signatureOf(second.callback),
      signature.toUpperCase(),
      `${signature} `,
      ` ${signature}`,
      `${signature}0`,
      signature.slice(0, -1),
      signature.slice(0, 32),
      "",
      createMockSigner(newSigningSecret())(first.callback.body),
    ];

    for (const candidate of forged) {
      const rejection = errorFrom(() =>
        first.verifier.verify(signedBy(first.callback.body, candidate)),
      );

      expect(rejection).toBeInstanceOf(ProviderEventRejectedError);
      expectNoPartOf(signature, renderingsOf(rejection));
      expectNoPartOf(secret, renderingsOf(rejection));
    }
    expect(() =>
      first.verifier.verify({ body: first.callback.body, headers: {} }),
    ).toThrow(ProviderEventRejectedError);
  });

  it("is verified by another process holding the same secret (control)", async () => {
    const { callback } = await declinedCallback("order-1");

    const event = paymentsOn(secret).mock.verifier.verify(callback);

    expect(event).toMatchObject({ orderRef: "order-1", status: "declined" });
  });
});

describe("the slice's files", () => {
  const repository = join(import.meta.dirname, "../../../../../..");
  const folders = [
    "apps/web/src/lib/server/payments",
    "apps/web/tests/lib/server/payments",
  ];

  it("hold no literal that could be a signing secret", () => {
    const files = [
      ".env.example",
      ...folders.flatMap((folder) =>
        readdirSync(join(repository, folder)).map(
          (name) => `${folder}/${name}`,
        ),
      ),
    ];

    const holders = files.filter((file) =>
      /(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/i.test(
        readFileSync(join(repository, file), "utf8"),
      ),
    );

    expect(files.length).toBeGreaterThan(8);
    expect(holders).toEqual([]);
  });
});
