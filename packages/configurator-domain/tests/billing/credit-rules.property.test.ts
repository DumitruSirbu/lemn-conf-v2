import { fc, test as propertyTest } from "@fast-check/vitest";
import { describe, expect } from "vitest";

import {
  IDEMPOTENCY_KEY_MAX_LENGTH,
  isValidCreditAmount,
  isValidIdempotencyKey,
  MAX_CREDITS_PER_ENTRY,
} from "../../src/index.js";

const KEY_CHARACTERS = [
  "A",
  "B",
  "Z",
  "a",
  "b",
  "z",
  "0",
  "1",
  "9",
  ":",
  "_",
  "-",
];
const validKey = fc
  .array(fc.constantFrom(...KEY_CHARACTERS), {
    minLength: 1,
    maxLength: IDEMPOTENCY_KEY_MAX_LENGTH,
  })
  .map((characters) => characters.join(""));

describe("isValidCreditAmount", () => {
  propertyTest.prop([fc.integer({ min: 1, max: MAX_CREDITS_PER_ENTRY })])(
    "accepts every integer from 1 to the maximum",
    (credits) => {
      expect(isValidCreditAmount(credits)).toBe(true);
    },
  );

  propertyTest.prop([
    fc.oneof(
      fc.integer({ max: 0 }),
      fc.integer({ min: MAX_CREDITS_PER_ENTRY + 1 }),
      fc.double({ noInteger: true, noNaN: true }),
      fc.constantFrom(
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
      ),
      fc.string(),
      fc.anything(),
    ),
  ])(
    "refuses every number outside that range, and every non-number, without throwing",
    (value) => {
      expect(isValidCreditAmount(value)).toBe(
        typeof value === "number" &&
          Number.isInteger(value) &&
          value >= 1 &&
          value <= MAX_CREDITS_PER_ENTRY,
      );
    },
  );
});

describe("isValidIdempotencyKey", () => {
  propertyTest.prop([validKey])(
    "accepts 1 to 200 characters of letters, digits, colon, underscore and hyphen",
    (key) => {
      expect(isValidIdempotencyKey(key)).toBe(true);
    },
  );

  propertyTest.prop([
    validKey,
    fc.constantFrom(" ", "é", "/", "\n", ".", "​"),
    fc.nat(),
  ])(
    "refuses a key once a character outside the alphabet is inserted",
    (key, intruder, position) => {
      const at = position % (key.length + 1);
      expect(
        isValidIdempotencyKey(key.slice(0, at) + intruder + key.slice(at)),
      ).toBe(false);
    },
  );

  propertyTest.prop([
    fc.string({
      minLength: IDEMPOTENCY_KEY_MAX_LENGTH + 1,
      maxLength: 400,
      unit: fc.constantFrom(...KEY_CHARACTERS),
    }),
  ])(
    "refuses a key longer than 200 characters even when every character is allowed",
    (key) => {
      expect(isValidIdempotencyKey(key)).toBe(false);
    },
  );

  propertyTest.prop([
    fc.anything().filter((value) => typeof value !== "string"),
  ])("refuses anything that is not a string without throwing", (value) => {
    expect(isValidIdempotencyKey(value)).toBe(false);
  });
});
