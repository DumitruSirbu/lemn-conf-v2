import "server-only";

import { createHmac } from "node:crypto";

import type { MockPaymentDependencies } from "@lemnaria/configurator-domain";

export const MOCK_PAYMENT_SIGNING_SECRET_VARIABLE =
  "MOCK_PAYMENT_SIGNING_SECRET";

/** Thirty-two bytes, as `openssl rand -hex 32` writes them. */
const USABLE_SECRET = /^[0-9a-f]{64}$/;

/** Names the variable and holds nothing of its value. */
export class MockSigningSecretUnavailableError extends Error {
  constructor() {
    super(
      `${MOCK_PAYMENT_SIGNING_SECRET_VARIABLE} is missing or is not sixty-four lower-case hexadecimal characters`,
    );
    this.name = "MockSigningSecretUnavailableError";
  }
}

/** HMAC-SHA256 in hexadecimal under the secret's thirty-two bytes. There is no default or fallback key. */
export function createMockSigner(
  secret: unknown,
): MockPaymentDependencies["sign"] {
  if (typeof secret !== "string" || !USABLE_SECRET.test(secret)) {
    throw new MockSigningSecretUnavailableError();
  }
  const key = Buffer.from(secret, "hex");
  return (body) => createHmac("sha256", key).update(body, "utf8").digest("hex");
}
