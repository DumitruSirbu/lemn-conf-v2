import { randomBytes } from "node:crypto";

import { assertSafeTestDatabaseUrl } from "@lemnaria/persistence";

import {
  E2E_SERVER_DATABASE_URL_VARIABLE,
  serverDatabaseUrlOf,
} from "../../e2e/support/e2e-server-database-url";
import {
  requireNoMailVariable,
  withholdMailVariables,
} from "../../e2e/support/fake-mail-environment";
import { PROVISIONING_URL_VARIABLE } from "../../e2e-signup/support/run-environment";
import { WITHOUT_OWNER_CONNECTIONS } from "../../e2e-signup-journey/support/command-target";

// What both payment runs settle before a server starts: the test database's two connections and the mock's signing
// secret, made for the run and handed to the server by the config alone. No env file is read.

/** Carries the signing secret from the runner's main process to its workers. */
const SIGNING_SECRET_VARIABLE = "LEMNARIA_E2E_PAYMENT_SIGNING_SECRET";
const SECRET_BYTES = 32;

/** What the runner inherited and no server of a payment run may be given by accident. */
const INHERITED_PAYMENT_VARIABLES = [
  "PAYMENT_PROVIDER",
  "MOCK_PAYMENT_SIGNING_SECRET",
  "VERCEL_ENV",
  "TRUSTED_HOST_SOURCE",
  "CLIENT_NETWORK_SOURCE",
] as const;

/** Spread into a server's environment: Playwright hands it the runner's own, owner connections included. */
export const WITHOUT_PRIVILEGED_CONNECTIONS = {
  ...WITHOUT_OWNER_CONNECTIONS,
  [PROVISIONING_URL_VARIABLE]: "",
};

/** The application role's connection to the test database, once no real mail and no payment setting can leak in. */
export function settlePaymentRunEnvironment(): string {
  withholdMailVariables(process.env, console.log);
  requireNoMailVariable(process.env);
  for (const name of INHERITED_PAYMENT_VARIABLES) {
    Reflect.deleteProperty(process.env, name);
  }
  return serverDatabaseUrlOf(testDatabaseUrl(), applicationRoleUrl());
}

// Without it the server would connect as the owner, and the run would say nothing about the application role's grants.
function applicationRoleUrl(): string {
  const url = process.env[E2E_SERVER_DATABASE_URL_VARIABLE]?.trim();
  if (!url) {
    throw new Error(
      `${E2E_SERVER_DATABASE_URL_VARIABLE} is not set. A payment run's server connects as the application role, never as the owner.`,
    );
  }
  return url;
}

export function signingSecretOfThisRun(): string {
  process.env[SIGNING_SECRET_VARIABLE] ??=
    randomBytes(SECRET_BYTES).toString("hex");
  return process.env[SIGNING_SECRET_VARIABLE];
}

/** The test database, guarded: a missing value is a failure and never a fallback to another database (ADR 0006). */
function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL?.trim();
  if (!url) {
    throw new Error(
      "TEST_DATABASE_URL is not set. A payment run writes a host row, an account and payments, on a test database only.",
    );
  }
  assertSafeTestDatabaseUrl(url);
  return url;
}
