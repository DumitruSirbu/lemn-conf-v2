import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  CreditLedgerStoreError,
  readInt8Text,
} from "../src/credit-ledger-store.js";

const OPERATION = "read a credit balance";
const refusal = () => new CreditLedgerStoreError(OPERATION);

/** The texts an `int8` is printed as, within the numbers JavaScript holds exactly. */
function isSafeIntegerText(text: string): boolean {
  const read = Number(text);
  return Number.isSafeInteger(read) && String(read) === text;
}

const texts = fc.oneof(
  fc.maxSafeInteger().map(String),
  fc.bigInt().map(String),
  fc.stringMatching(/^[ +-]?0{0,2}[0-9]{1,20}(e[0-9]|\.0|\n| )?$/),
  fc.string(),
);

describe("readInt8Text", () => {
  test.prop([texts], { numRuns: 1000 })(
    "reads exactly the decimal texts of safe integers and refuses every other text",
    (text) => {
      if (isSafeIntegerText(text)) {
        expect(readInt8Text(text, refusal)).toBe(Number(text));
      } else {
        expect(() => readInt8Text(text, refusal)).toThrow(
          CreditLedgerStoreError,
        );
      }
    },
  );

  it.each(["0", "-1", "9007199254740991", "-9007199254740991"])(
    "reads %s",
    (text) => {
      expect(readInt8Text(text, refusal)).toBe(Number(text));
    },
  );

  it.each([
    "9007199254740992",
    "9007199254740993",
    "-9007199254740992",
    "1e3",
    " 1",
    "1\n",
    "01",
    "-0",
    "+1",
    "1.0",
    "",
    5,
    5n,
    null,
    undefined,
  ])("refuses %o as a store error", (value) => {
    expect(() => readInt8Text(value, refusal)).toThrow(CreditLedgerStoreError);
  });

  it("throws whatever error the caller builds, so another store can use the one reader", () => {
    class AmountError extends Error {}

    expect(() => readInt8Text("1e3", () => new AmountError())).toThrow(
      AmountError,
    );
  });

  it("names the operation and leaves the value out of the error", () => {
    expect(() => readInt8Text("31337x", refusal)).toThrow(
      expect.objectContaining({
        name: "CreditLedgerStoreError",
        operation: OPERATION,
        message:
          "The credit-ledger store could not read a credit balance: the database gave no trustworthy answer.",
      }) as Error,
    );
  });
});
