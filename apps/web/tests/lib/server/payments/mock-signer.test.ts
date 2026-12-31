import { describe, expect, it } from "vitest";

import {
  createMockSigner,
  MockSigningSecretUnavailableError,
} from "@/lib/server/payments/mock-signer";

import { newSigningSecret } from "./payment-test-support";

// Beyond ASCII, so the encoding of the body is part of what is signed.
const BODY = '{"status":"succeeded","note":"€ ü Ж"}';

/** The same HMAC by Web Crypto, so the expected side does not share the signer's `createHmac`. */
async function webCryptoHmac(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    Buffer.from(secret, "hex"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(body),
  );
  return Buffer.from(signature).toString("hex");
}

function errorOf(secret: unknown): unknown {
  try {
    createMockSigner(secret);
  } catch (error) {
    return error;
  }
  throw new Error("the secret was accepted");
}

describe("the mock signer's signature", () => {
  it("is the HMAC-SHA256 of the body under the secret's bytes, in hexadecimal", async () => {
    const secret = newSigningSecret();

    expect(createMockSigner(secret)(BODY)).toBe(
      await webCryptoHmac(secret, BODY),
    );
  });

  it("changes with one byte of the body and with another secret", () => {
    const secret = newSigningSecret();
    const signature = createMockSigner(secret)(BODY);

    expect(createMockSigner(secret)(`${BODY} `)).not.toBe(signature);
    expect(createMockSigner(newSigningSecret())(BODY)).not.toBe(signature);
  });
});

describe("a secret the signer refuses", () => {
  // Letters, so upper-casing changes it.
  const secret = "ab".repeat(32);

  it.each([
    ["absent", undefined],
    ["empty", ""],
    ["63 characters", secret.slice(1)],
    ["65 characters", `${secret}a`],
    ["upper case", secret.toUpperCase()],
    ["followed by a line break", `${secret}\n`],
    ["preceded by a space", ` ${secret.slice(1)}`],
    ["not hexadecimal", `${secret.slice(1)}g`],
    ["not a string", 64],
  ])("refuses a secret that is %s", (_case, unusable) => {
    const error = errorOf(unusable);

    expect(error).toBeInstanceOf(MockSigningSecretUnavailableError);
    expect(String(error)).toContain("MOCK_PAYMENT_SIGNING_SECRET");
    expect(String(error).toLowerCase()).not.toContain("abab");
  });
});
