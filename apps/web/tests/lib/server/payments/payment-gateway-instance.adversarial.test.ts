import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MockSigningSecretUnavailableError } from "@/lib/server/payments/mock-signer";
import {
  getPaymentConfiguration,
  PAYMENT_PROCESS_STATE_KEY,
} from "@/lib/server/payments/payment-gateway-instance";
import { MockPaymentProviderRefusedError } from "@/lib/server/payments/payment-selection";

import { newSigningSecret } from "./payment-test-support";

// What the paired file does not hold: any order of changing environments in one process, and an import of each of
// the four modules under an environment that would refuse or report.

const PAYMENT_VARIABLES = [
  "PAYMENT_PROVIDER",
  "MOCK_PAYMENT_SIGNING_SECRET",
  "VERCEL_ENV",
  "NODE_ENV",
] as const;

type Environment = Partial<
  Record<(typeof PAYMENT_VARIABLES)[number], string | undefined>
>;

const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

function newProcess(): void {
  Reflect.deleteProperty(globalThis, PAYMENT_PROCESS_STATE_KEY);
  warn.mockClear();
}

function stub(environment: Environment): void {
  for (const name of PAYMENT_VARIABLES) vi.stubEnv(name, environment[name]);
}

beforeEach(newProcess);

afterEach(() => {
  vi.unstubAllEnvs();
});

const PREVIEW_ON: Environment = {
  VERCEL_ENV: "preview",
  PAYMENT_PROVIDER: "mock",
  MOCK_PAYMENT_SIGNING_SECRET: newSigningSecret(),
};

type Answer = "off" | "on" | "refused" | "no-secret";

/** D1, D2 and D4 written again from the plan's text, for a process that may already hold a mock. */
function expectedAnswer(environment: Environment, isBuilt: boolean): Answer {
  const { PAYMENT_PROVIDER, VERCEL_ENV, NODE_ENV } = environment;
  if (PAYMENT_PROVIDER !== "mock") return "off";
  const isPermitted =
    VERCEL_ENV === undefined
      ? NODE_ENV === "development" || NODE_ENV === "test"
      : VERCEL_ENV === "preview" || VERCEL_ENV === "development";
  if (!isPermitted) return "refused";
  const secret = environment.MOCK_PAYMENT_SIGNING_SECRET;
  return isBuilt || secret?.length === 64 ? "on" : "no-secret";
}

function answerOfTheProcess(): { answer: Answer; configuration?: unknown } {
  try {
    const configuration = getPaymentConfiguration();
    return { answer: configuration.kind, configuration };
  } catch (error) {
    if (error instanceof MockPaymentProviderRefusedError) {
      return { answer: "refused" };
    }
    if (error instanceof MockSigningSecretUnavailableError) {
      return { answer: "no-secret" };
    }
    throw error;
  }
}

function environments(): fc.Arbitrary<Environment> {
  return fc.record({
    PAYMENT_PROVIDER: fc.constantFrom(undefined, "", "mock", "mock", "MOCK"),
    VERCEL_ENV: fc.constantFrom(
      undefined,
      "preview",
      "development",
      "production",
      "",
    ),
    NODE_ENV: fc.constantFrom(undefined, "production", "development", "test"),
    MOCK_PAYMENT_SIGNING_SECRET: fc.constantFrom(
      undefined,
      "short",
      newSigningSecret(),
      newSigningSecret(),
    ),
  });
}

describe("one process, any order of environments", () => {
  it("answers each read by the environment of that read, with one mock at most", () => {
    const steps = fc.array(environments(), { minLength: 1, maxLength: 8 });

    fc.assert(
      fc.property(steps, (sequence) => {
        newProcess();
        const built = new Set<unknown>();

        for (const environment of sequence) {
          stub(environment);
          const { answer, configuration } = answerOfTheProcess();

          expect(answer).toBe(expectedAnswer(environment, built.size > 0));
          if (answer === "on") built.add(configuration);
        }

        expect(built.size).toBeLessThanOrEqual(1);
        const hasUnrecognised = sequence.some(
          ({ PAYMENT_PROVIDER }) => PAYMENT_PROVIDER === "MOCK",
        );
        expect(warn).toHaveBeenCalledTimes(hasUnrecognised ? 1 : 0);
      }),
      { numRuns: 500 },
    );
  });

  it.each([
    ["unset", undefined],
    ["empty", ""],
    ["unrecognised", "maib"],
  ])(
    "answers off once the selector is %s, though it holds a built mock",
    (_case, PAYMENT_PROVIDER) => {
      stub(PREVIEW_ON);
      const on = getPaymentConfiguration();

      stub({ ...PREVIEW_ON, PAYMENT_PROVIDER });

      expect(getPaymentConfiguration()).toEqual({ kind: "off" });
      stub(PREVIEW_ON);
      expect(getPaymentConfiguration()).toBe(on);
    },
  );

  it("writes no second line for another unrecognised value or another copy of the module", async () => {
    stub({ PAYMENT_PROVIDER: "maib" });
    getPaymentConfiguration();
    stub({ PAYMENT_PROVIDER: "true" });
    vi.resetModules();

    const copy = await import("@/lib/server/payments/payment-gateway-instance");

    expect(copy.getPaymentConfiguration()).toEqual({ kind: "off" });
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("importing a payment module", () => {
  const MODULES = [
    ["mock-signer", () => import("@/lib/server/payments/mock-signer")],
    [
      "payment-configuration",
      () => import("@/lib/server/payments/payment-configuration"),
    ],
    [
      "payment-gateway-instance",
      () => import("@/lib/server/payments/payment-gateway-instance"),
    ],
    [
      "payment-selection",
      () => import("@/lib/server/payments/payment-selection"),
    ],
  ] as const;

  /** Runs `work` and returns every payment variable looked at, by any kind of look. */
  async function readsDuring(work: () => Promise<unknown>): Promise<string[]> {
    const reads: string[] = [];
    const environment = process.env;
    const note = (name: PropertyKey) => {
      reads.push(String(name));
    };
    process.env = new Proxy(environment, {
      get: (target, name) => {
        note(name);
        return Reflect.get(target, name) as unknown;
      },
      has: (target, name) => {
        note(name);
        return Reflect.has(target, name);
      },
      getOwnPropertyDescriptor: (target, name) => {
        note(name);
        return Reflect.getOwnPropertyDescriptor(target, name);
      },
    });
    try {
      await work();
    } finally {
      process.env = environment;
    }
    return reads.filter((name) =>
      (PAYMENT_VARIABLES as readonly string[]).includes(name),
    );
  }

  it.each(
    MODULES.flatMap(([name, load]) =>
      ["mock", "maib"].map((selector) => ({ name, selector, load })),
    ),
  )(
    "$name reads no payment variable, raises and logs nothing in production with $selector selected",
    async ({ selector, load }) => {
      stub({
        VERCEL_ENV: "production",
        NODE_ENV: "production",
        PAYMENT_PROVIDER: selector,
      });
      vi.resetModules();

      const reads = await readsDuring(load);

      expect(reads).toEqual([]);
      expect(warn).not.toHaveBeenCalled();
      expect(Reflect.has(globalThis, PAYMENT_PROCESS_STATE_KEY)).toBe(false);
    },
  );

  it("sees a read made while it watches (control)", async () => {
    const reads = await readsDuring(() =>
      Promise.resolve(process.env.PAYMENT_PROVIDER),
    );

    expect(reads).toEqual(["PAYMENT_PROVIDER"]);
  });
});
