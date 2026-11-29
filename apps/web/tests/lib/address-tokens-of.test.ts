import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { addressTokensOf } from "../support/account-world";

// The ledger learns the addresses a request body types. The scan that finds them must stay linear in the body's length.

/** The pattern the scan replaced, kept as the definition of "the same tokens". Quadratic on a long run: short inputs only. */
function tokensByPattern(text: string): string[] {
  return [...text.matchAll(/[^"\s\\]+@[^"\s\\]+/g)].map((match) => match[0]);
}

const LONG_RUN_LENGTH = 700_000;
const LINEAR_SCAN_BUDGET_MS = 1_000;

describe("addressTokensOf", () => {
  it("finds the addresses of a mixed body, and only them", () => {
    const body = JSON.stringify({
      email: "ana@example.test",
      note: "write to bo@x.ro or @nobody and trailing@ and a@@b",
      nested: { other: ["c@d", "plain", "@", "e@"] },
    });

    expect(addressTokensOf(body)).toEqual([
      "ana@example.test",
      "bo@x.ro",
      "a@@b",
      "c@d",
    ]);
  });

  it("finishes a 700,000-character run with no space, quote or backslash in well under a second", () => {
    const run = "a".repeat(LONG_RUN_LENGTH);
    const startedAt = performance.now();

    const noAt = addressTokensOf(run);
    const withAt = addressTokensOf(`${run}@${run}`);

    expect(performance.now() - startedAt).toBeLessThan(LINEAR_SCAN_BUDGET_MS);
    expect(noAt).toEqual([]);
    expect(withAt).toHaveLength(1);
  });

  it("(property) returns the tokens the pattern returned, in the same order", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[ab@" \n\\]{0,40}$/), (text) => {
        expect(addressTokensOf(text)).toEqual(tokensByPattern(text));
      }),
      { numRuns: 500 },
    );
  });
});
