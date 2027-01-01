// M22 W3b-A, adversarial. `generate-order-ref.test.ts` holds the shape and distinctness against a pattern of its own;
// here the pattern is the column's, and the draws must use the whole alphabet and depend on no clock or `Math.random`.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { generateOrderRef } from "../src/index.js";

const DRAWS = 10_000;
const LENGTH = 21;
const ALPHABET_SIZE = 64;
const MIGRATION = join(
  import.meta.dirname,
  "../src/migrations/0066_create_payment_intents.sql",
);

function columnPattern(): RegExp {
  const pattern = /check \(order_ref ~ '([^']+)'\)/.exec(
    readFileSync(MIGRATION, "utf8"),
  )?.[1];
  if (pattern === undefined) throw new Error("0066 checks no order_ref");
  return new RegExp(pattern);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("generateOrderRef, against what stores it", () => {
  it("draws only what the order_ref check of 0066 accepts", () => {
    const pattern = columnPattern();

    const refused = Array.from({ length: DRAWS }, generateOrderRef).filter(
      (reference) => !pattern.test(reference),
    );

    expect(refused).toEqual([]);
  });

  it("uses all 64 characters at every one of the 21 positions", () => {
    const references = Array.from({ length: DRAWS }, generateOrderRef);

    const charactersAt = Array.from(
      { length: LENGTH },
      (_, position) =>
        new Set(references.map((reference) => reference.charAt(position))).size,
    );

    expect(charactersAt).toEqual(
      Array.from({ length: LENGTH }, () => ALPHABET_SIZE),
    );
  });

  it("stays distinct with the clock and Math.random held still", () => {
    vi.useFakeTimers({ now: 0 });
    vi.spyOn(Math, "random").mockReturnValue(0.5);

    const references = Array.from({ length: 1_000 }, generateOrderRef);

    expect(new Set(references).size).toBe(1_000);
  });
});
