import { inspect } from "node:util";

import { isStorableText } from "@lemnaria/configurator-domain";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { requirePasswordHashShape } from "../src/password-hash-shape.js";
import { PROVISION_OPERATION as OPERATION } from "../src/provisioning-store.js";
import { PHC_PASSWORD_HASH } from "./support/qa-m23-w4-early2-support.js";

/**
 * Provisioning holds the administrator's hash to the argon2id gate (`requirePasswordHashShape`) before a statement is
 * sent. What the gate refuses, that its refusal never carries the value, and that its plain-character pattern is also
 * the text-storability rule (no NUL, no lone surrogate, no trailing newline).
 */
const SALT = "cWEyc2VudGluZWxzYWx0MDAwMQ";
const HASH = "cWEyc2VudGluZWxoYXNoMDAwMDE";
const PARAMETERS = "m=1,t=1,p=1";

function argon2idOf(parameters: string, salt = SALT) {
  return `$argon2id$v=19$${parameters}$${salt}$${HASH}`;
}

const REFUSED: readonly (readonly [string, string])[] = [
  ["a trailing newline", `${argon2idOf(PARAMETERS)}\n`],
  ["a NUL in the parameters", argon2idOf(`${PARAMETERS}\u0000`)],
  [
    "half a surrogate pair in the parameters",
    argon2idOf(`${PARAMETERS}\ud800`),
  ],
  ["a NUL in the salt", argon2idOf(PARAMETERS, `${SALT.slice(2)}\u0000a`)],
  ["a short salt", argon2idOf(PARAMETERS, "short")],
  ["the algorithm in capitals", `$ARGON2ID$v=19$${PARAMETERS}$${SALT}$${HASH}`],
  [
    "a bcrypt-shaped hash",
    "$2b$12$abcdefghijklmnopqrstuvABCDEFGHIJKLMNOPQRSTUVWXYZ01234",
  ],
  ["a scrypt-shaped hash", `$scrypt$ln=16,r=8,p=1$${SALT}$${HASH}`],
  ["an argon2i hash", `$argon2i$v=19$${PARAMETERS}$${SALT}$${HASH}`],
  [
    "an argon2id hash of another version",
    `$argon2id$v=16$${PARAMETERS}$${SALT}$${HASH}`,
  ],
  ["a word that is no hash", "swordfish-is-the-password"],
  ["an empty text", ""],
];

function refusalOf(value: unknown): unknown {
  try {
    requirePasswordHashShape(value, OPERATION);
  } catch (failure) {
    return failure;
  }
  return undefined;
}

describe("provisioning takes only an argon2id PHC hash", () => {
  it("accepts the plain argon2id hash", () => {
    expect(refusalOf(PHC_PASSWORD_HASH)).toBeUndefined();
  });

  it.each(REFUSED)("refuses %s", (_name, value) => {
    expect(refusalOf(value)).toBeInstanceOf(Error);
  });

  it.each([[undefined], [null], [42], [{}], [["$argon2id"]], [Symbol("hash")]])(
    "refuses %s, which is not text, without coercing it",
    (value) => {
      expect(refusalOf(value)).toBeInstanceOf(Error);
    },
  );

  it("never accepts text a column cannot hold, over generated texts, with a floor on the arm that matters", () => {
    const piece = fc.constantFrom(
      "$argon2id",
      "$v=19",
      `$${PARAMETERS}`,
      `$${SALT}`,
      `$${HASH}`,
      "\n",
      "\u0000",
      "\ud800",
      "\udc00",
    );
    const texts = fc.oneof(
      fc.array(piece, { maxLength: 8 }).map((pieces) => pieces.join("")),
      fc.constantFrom(argon2idOf(PARAMETERS), `${argon2idOf(PARAMETERS)}\n`),
    );
    let accepted = 0;
    let unstorableRefused = 0;

    fc.assert(
      fc.property(texts, (value) => {
        const isAccepted = refusalOf(value) === undefined;
        if (isAccepted) {
          accepted += 1;
          expect(isStorableText(value), value).toBe(true);
        } else if (!isStorableText(value)) {
          unstorableRefused += 1;
        }
      }),
      { numRuns: 2_000, seed: 20_261_223 },
    );

    expect(accepted).toBeGreaterThan(10);
    expect(unstorableRefused).toBeGreaterThan(10);
  });
});

describe("the refusal names the operation and the rule, and never the value", () => {
  it.each(REFUSED.filter(([, value]) => value !== ""))("%s", (_name, value) => {
    const failure = refusalOf(value);

    expect(inspect(failure, { depth: 6 })).not.toContain(value);
    expect((failure as Error).message).toContain(OPERATION);
    expect((failure as Error).message).toContain("argon2id");
    expect((failure as Error).cause).toBeUndefined();
  });

  it("carries no part of the hash either: neither the salt nor the hash segment", () => {
    const failure = refusalOf(argon2idOf(`${PARAMETERS}\u0000`));

    expect(inspect(failure, { depth: 6 })).not.toContain(SALT);
    expect(inspect(failure, { depth: 6 })).not.toContain(HASH);
  });
});
