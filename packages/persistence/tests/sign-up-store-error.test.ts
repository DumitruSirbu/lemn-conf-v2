import { inspect } from "node:util";

import { describe, expect, it } from "vitest";

import { SignUpStoreError } from "../src/provisioning-sign-up-store.js";

/**
 * A sign-up store's failure keeps the driver's type and code and nothing else of it: a driver echoes the row it
 * refused, and the row holds an address, a token hash and a password hash.
 */
const ADDRESS = "visitor-secret@example.test";
const TOKEN_HASH = "ab12".repeat(16);
const PASSWORD_HASH =
  "$argon2id$v=19$m=1,t=1,p=1$SECRETSALTSECRETSALT$SECRETHASHSECRETHASH";

class DriverError extends Error {
  readonly code = "23514";
  readonly severity = "ERROR";
  readonly detail = `Failing row contains (${ADDRESS}, ${TOKEN_HASH}, ${PASSWORD_HASH}).`;
  readonly constraint = "accounts_password_hash_is_phc";
  readonly query = `insert into organization_signups values ('${ADDRESS}')`;

  constructor() {
    super(`new row violates a check: ${ADDRESS} ${TOKEN_HASH}`);
    this.name = "DriverError";
  }
}

function everyWayToReadIt(error: SignUpStoreError): string {
  return [
    error.message,
    String(error.stack),
    JSON.stringify(error),
    JSON.stringify(error.cause),
    inspect(error, { depth: null, showHidden: true }),
    inspect(error.cause, { depth: null, showHidden: true }),
    Object.getOwnPropertyNames(error).join(","),
  ].join("\n");
}

describe("a sign-up store error that was made from a driver's", () => {
  const error = new SignUpStoreError("hold a name", new DriverError());

  it.each([
    ["the address", ADDRESS],
    ["the token hash", TOKEN_HASH],
    ["the password hash", PASSWORD_HASH],
    ["the secret salt", "SECRETSALT"],
    ["the driver's message", "new row violates"],
    ["the driver's detail", "Failing row contains"],
    ["the driver's query", "insert into organization_signups"],
  ])(
    "keeps %s nowhere: not in the message, the cause, the stack or its JSON",
    (_what, value) => {
      expect(everyWayToReadIt(error)).not.toContain(value);
    },
  );

  it("keeps the driver's type and code, so an operator can tell the failures apart", () => {
    expect(error.message).toBe("The sign-up store could not hold a name.");
    expect(error.cause).toEqual({ name: "DriverError", code: "23514" });
    expect(error.operation).toBe("hold a name");
  });

  it("has no cause when it was made from none", () => {
    expect(new SignUpStoreError("hold a name").cause).toBeUndefined();
  });
});
