import "server-only";

import { MOCK_PROVIDER } from "@lemnaria/configurator-domain";

import type { MOCK_PAYMENT_SIGNING_SECRET_VARIABLE } from "@/lib/server/payments/mock-signer";

export const PAYMENT_PROVIDER_VARIABLE = "PAYMENT_PROVIDER";

/** What the payment path reads of the environment, and nothing else. */
export interface PaymentEnvironment {
  readonly NODE_ENV?: string | undefined;
  readonly VERCEL_ENV?: string | undefined;
  readonly [PAYMENT_PROVIDER_VARIABLE]?: string | undefined;
  readonly [MOCK_PAYMENT_SIGNING_SECRET_VARIABLE]?: string | undefined;
}

export type PaymentSelection = "off" | "unrecognised" | "mock" | "mock-refused";

/** Holds no value of any variable. */
export class MockPaymentProviderRefusedError extends Error {
  constructor() {
    super(
      `The ${PAYMENT_PROVIDER_VARIABLE} selection is refused: the stand-in provider runs only where the environment ` +
        "shows that it serves no customers",
    );
    this.name = "MockPaymentProviderRefusedError";
  }
}

const NON_PRODUCTION_DEPLOYMENTS: readonly unknown[] = [
  "preview",
  "development",
];
const NON_PRODUCTION_MODES: readonly unknown[] = ["development", "test"];

/** Off unless the variable is exactly the mock's name; a selected mock then needs a non-production environment. */
export function selectPaymentProvider(
  environment: PaymentEnvironment,
): PaymentSelection {
  const requested = ownEnvironmentValue(environment, PAYMENT_PROVIDER_VARIABLE);
  if (requested === undefined || requested === "") return "off";
  if (requested !== MOCK_PROVIDER) return "unrecognised";
  return isShownNotToBeProduction(environment) ? "mock" : "mock-refused";
}

// Not the price stores' veto: that one reads any `VERCEL_ENV` as production, Preview's included (ADR 0200).
// A `VERCEL_ENV` that is present decides alone; `NODE_ENV` is read only without it, so off Vercel this fails closed.
function isShownNotToBeProduction(environment: PaymentEnvironment): boolean {
  if (Object.hasOwn(environment, "VERCEL_ENV")) {
    return NON_PRODUCTION_DEPLOYMENTS.includes(environment.VERCEL_ENV);
  }
  return NON_PRODUCTION_MODES.includes(
    ownEnvironmentValue(environment, "NODE_ENV"),
  );
}

/** `undefined` for a variable the environment does not itself hold, whatever it inherits. */
export function ownEnvironmentValue(
  environment: PaymentEnvironment,
  name: keyof PaymentEnvironment,
): unknown {
  return Object.hasOwn(environment, name) ? environment[name] : undefined;
}
