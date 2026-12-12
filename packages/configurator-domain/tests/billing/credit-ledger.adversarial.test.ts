import { describe, expect, it } from "vitest";

import {
  balanceOf,
  isInDebt,
  isValidCreditAmount,
  isValidIdempotencyKey,
  judgeCreditEntry,
  MAX_CREDITS_PER_ENTRY,
  type CreditEntry,
  type CreditEntryJudgement,
} from "../../src/index.js";

const grant = (idempotencyKey: string, credits: number): CreditEntry => ({
  kind: "grant",
  idempotencyKey,
  credits,
});
const spend = (idempotencyKey: string, credits: number): CreditEntry => ({
  kind: "spend",
  idempotencyKey,
  credits,
});
const reversal = (
  idempotencyKey: string,
  reversesKey: string,
  credits: number,
): CreditEntry => ({ kind: "reversal", idempotencyKey, credits, reversesKey });

function refusalCode(judgement: CreditEntryJudgement): string {
  if (judgement.ok) {
    throw new Error(
      `expected a refusal, got ${judgement.outcome} (balanceAfter ${String(judgement.balanceAfter)})`,
    );
  }
  return judgement.code;
}

function castCredits(value: unknown): number {
  return value as number;
}

function castKey(value: unknown): string {
  return value as string;
}

describe("idempotency conflicts across kinds", () => {
  it.each([
    ["a spend reusing a grant key", [grant("k", 10)], spend("k", 10)],
    [
      "a grant reusing a spend key",
      [grant("g", 10), spend("k", 4)],
      grant("k", 4),
    ],
    [
      "a reversal reusing a grant key",
      [grant("k", 10)],
      reversal("k", "k", 10),
    ],
    [
      "a spend reusing a reversal key",
      [grant("g", 10), reversal("k", "g", 4)],
      spend("k", 4),
    ],
    [
      "a grant reusing a reversal key",
      [grant("g", 10), reversal("k", "g", 4)],
      grant("k", 4),
    ],
  ])(
    "%s is an IDEMPOTENCY_CONFLICT even with equal credits",
    (_name, ledger, candidate) => {
      expect(refusalCode(judgeCreditEntry(ledger, candidate))).toBe(
        "IDEMPOTENCY_CONFLICT",
      );
    },
  );

  it("a reversal whose key equals its own reversesKey is never appended", () => {
    const onEmpty = judgeCreditEntry([], reversal("g1", "g1", 5));
    const onGrant = judgeCreditEntry([grant("g1", 5)], reversal("g1", "g1", 5));

    expect([onEmpty.ok, onGrant.ok]).toEqual([false, false]);
    expect(refusalCode(onEmpty)).toBe("UNKNOWN_GRANT");
    expect(refusalCode(onGrant)).toBe("IDEMPOTENCY_CONFLICT");
  });

  it("replaying a reversal under a different reversesKey is a conflict, whichever grants exist", () => {
    const ledger = [grant("g1", 10), grant("g2", 10), reversal("r1", "g1", 10)];

    expect(
      refusalCode(judgeCreditEntry(ledger, reversal("r1", "g2", 10))),
    ).toBe("IDEMPOTENCY_CONFLICT");
    expect(refusalCode(judgeCreditEntry(ledger, reversal("r1", "g1", 9)))).toBe(
      "IDEMPOTENCY_CONFLICT",
    );
  });

  it("the key namespace is shared: key matching is exact, never case-folded or trimmed", () => {
    const ledger = [grant("Order:1", 10)];

    expect(judgeCreditEntry(ledger, grant("order:1", 10))).toMatchObject({
      ok: true,
      outcome: "append",
    });
    expect(refusalCode(judgeCreditEntry(ledger, spend("Order:1", 10)))).toBe(
      "IDEMPOTENCY_CONFLICT",
    );
  });
});

describe("reversals that do not name a grant", () => {
  it("a reversal naming a spend key is UNKNOWN_GRANT", () => {
    const ledger = [grant("g1", 10), spend("s1", 3)];

    expect(refusalCode(judgeCreditEntry(ledger, reversal("r1", "s1", 3)))).toBe(
      "UNKNOWN_GRANT",
    );
  });

  it("a reversal naming another reversal key is UNKNOWN_GRANT", () => {
    const ledger = [grant("g1", 10), reversal("r1", "g1", 4)];

    expect(refusalCode(judgeCreditEntry(ledger, reversal("r2", "r1", 4)))).toBe(
      "UNKNOWN_GRANT",
    );
  });

  it("a reversal naming a key absent from the ledger, empty or nonsensical, is UNKNOWN_GRANT", () => {
    const ledger = [grant("g1", 10)];

    for (const reversesKey of ["nope", "", "G1", " g1", "g1 "]) {
      expect(
        refusalCode(judgeCreditEntry(ledger, reversal("r1", reversesKey, 1))),
      ).toBe("UNKNOWN_GRANT");
    }
  });

  it("a reversal with no reversesKey at all is refused, never appended", () => {
    const malformed = {
      kind: "reversal",
      idempotencyKey: "r1",
      credits: 1,
    } as unknown as CreditEntry;

    expect(judgeCreditEntry([grant("g1", 10)], malformed).ok).toBe(false);
  });
});

describe("replay is judged before the checks that depend on the current balance", () => {
  it("an identical spend replayed when the balance is now zero is a replay, not INSUFFICIENT_CREDIT", () => {
    const ledger = [grant("g1", 5), spend("s1", 5)];

    expect(judgeCreditEntry(ledger, spend("s1", 5))).toEqual({
      ok: true,
      outcome: "replay",
      balanceAfter: 0,
    });
  });

  it("identical spend and reversal replays survive debt and report the unchanged negative balance", () => {
    const ledger = [grant("g1", 10), spend("s1", 10), reversal("r1", "g1", 10)];

    expect(judgeCreditEntry(ledger, spend("s1", 10))).toEqual({
      ok: true,
      outcome: "replay",
      balanceAfter: -10,
    });
    expect(judgeCreditEntry(ledger, reversal("r1", "g1", 10))).toEqual({
      ok: true,
      outcome: "replay",
      balanceAfter: -10,
    });
  });

  it("an identical reversal replay is not ALREADY_REVERSED", () => {
    const ledger = [grant("g1", 10), reversal("r1", "g1", 10)];

    expect(judgeCreditEntry(ledger, reversal("r1", "g1", 10)).ok).toBe(true);
  });

  it("a fresh spend while in debt is refused at every amount", () => {
    const ledger = [grant("g1", 10), spend("s1", 10), reversal("r1", "g1", 10)];

    for (const credits of [1, 10, MAX_CREDITS_PER_ENTRY]) {
      expect(
        refusalCode(
          judgeCreditEntry(ledger, spend(`s-new-${String(credits)}`, credits)),
        ),
      ).toBe("INSUFFICIENT_CREDIT");
    }
  });

  it("a replayed grant after the balance has been spent down is still a replay", () => {
    const ledger = [grant("g1", 5), spend("s1", 5)];

    expect(judgeCreditEntry(ledger, grant("g1", 5))).toEqual({
      ok: true,
      outcome: "replay",
      balanceAfter: 0,
    });
  });
});

describe("refusal precedence when several codes apply", () => {
  it("invalid credits are refused before the key is looked up, so they are never a replay or conflict", () => {
    const ledger = [grant("g1", 5)];

    expect(refusalCode(judgeCreditEntry(ledger, grant("g1", 0)))).toBe(
      "INVALID_CREDITS",
    );
    expect(refusalCode(judgeCreditEntry(ledger, spend("g1", 0)))).toBe(
      "INVALID_CREDITS",
    );
  });

  it("an invalid key and invalid credits together are refused with one of the two malformed codes", () => {
    const judgement = judgeCreditEntry([], grant("bad key", 0));

    expect(["INVALID_CREDITS", "INVALID_IDEMPOTENCY_KEY"]).toContain(
      refusalCode(judgement),
    );
  });

  it("an insufficient spend with an invalid amount reports the amount, not the balance", () => {
    expect(
      refusalCode(judgeCreditEntry([], spend("s1", MAX_CREDITS_PER_ENTRY + 1))),
    ).toBe("INVALID_CREDITS");
  });

  it("a conflicting key that would also be insufficient is still refused", () => {
    const ledger = [grant("g1", 1)];

    expect(judgeCreditEntry(ledger, spend("g1", 500)).ok).toBe(false);
  });

  it("a reversal that exceeds its grant and is already reversed is refused with one of the two codes", () => {
    const ledger = [grant("g1", 5), reversal("r1", "g1", 5)];

    expect(["ALREADY_REVERSED", "REVERSAL_EXCEEDS_GRANT"]).toContain(
      refusalCode(judgeCreditEntry(ledger, reversal("r2", "g1", 6))),
    );
  });
});

describe("reversal amounts", () => {
  it("a partial reversal appends, uses up the grant's one reversal, and leaves the rest unreversible", () => {
    const afterPartial = [grant("g1", 10), reversal("r1", "g1", 4)];

    expect(
      judgeCreditEntry([grant("g1", 10)], reversal("r1", "g1", 4)),
    ).toEqual({
      ok: true,
      outcome: "append",
      balanceAfter: 6,
    });
    expect(
      refusalCode(judgeCreditEntry(afterPartial, reversal("r2", "g1", 6))),
    ).toBe("ALREADY_REVERSED");
  });

  it("reversing exactly the grant's credits appends and one more credit is REVERSAL_EXCEEDS_GRANT", () => {
    const ledger = [grant("g1", 10)];

    expect(judgeCreditEntry(ledger, reversal("r1", "g1", 10)).ok).toBe(true);
    expect(
      refusalCode(judgeCreditEntry(ledger, reversal("r1", "g1", 11))),
    ).toBe("REVERSAL_EXCEEDS_GRANT");
  });

  it("a reversal of a fully spent grant appends into debt and reports the negative balance", () => {
    const ledger = [grant("g1", 10), spend("s1", 10)];

    expect(judgeCreditEntry(ledger, reversal("r1", "g1", 10))).toEqual({
      ok: true,
      outcome: "append",
      balanceAfter: -10,
    });
  });

  it("a grant pays debt off, and a spend works only once the balance is positive again", () => {
    const inDebt = [grant("g1", 10), spend("s1", 10), reversal("r1", "g1", 10)];
    const afterSmallGrant = [...inDebt, grant("g2", 4)];
    const afterBigGrant = [...inDebt, grant("g3", 15)];

    expect(isInDebt(afterSmallGrant)).toBe(true);
    expect(refusalCode(judgeCreditEntry(afterSmallGrant, spend("s2", 1)))).toBe(
      "INSUFFICIENT_CREDIT",
    );
    expect(judgeCreditEntry(afterBigGrant, spend("s2", 5))).toEqual({
      ok: true,
      outcome: "append",
      balanceAfter: 0,
    });
  });
});

describe("credit amounts at and beyond the bounds", () => {
  const BIG_GRANT: CreditEntry = grant("big", MAX_CREDITS_PER_ENTRY);

  it.each([
    [1, true],
    [2, true],
    [MAX_CREDITS_PER_ENTRY - 1, true],
    [MAX_CREDITS_PER_ENTRY, true],
    [MAX_CREDITS_PER_ENTRY + 1, false],
    [Number.MAX_SAFE_INTEGER, false],
    [Number.MAX_SAFE_INTEGER + 1, false],
    [Number.MAX_VALUE, false],
    [0, false],
    [-0, false],
    [-1, false],
    [-MAX_CREDITS_PER_ENTRY, false],
    [0.5, false],
    [1.0000001, false],
    [MAX_CREDITS_PER_ENTRY + 0.5, false],
    [Number.EPSILON, false],
    [Number.MIN_VALUE, false],
    [Number.NaN, false],
    [Number.POSITIVE_INFINITY, false],
    [Number.NEGATIVE_INFINITY, false],
  ])(
    "credits %s: valid=%s for a grant, a spend and a reversal",
    (credits, isValid) => {
      const ledger = [BIG_GRANT];
      const candidates = [
        grant("new-grant", credits),
        spend("new-spend", credits),
        reversal("new-reversal", "big", credits),
      ];

      for (const candidate of candidates) {
        const judgement = judgeCreditEntry(ledger, candidate);
        expect(judgement.ok, candidate.kind).toBe(isValid);
        if (!judgement.ok)
          expect(judgement.code, candidate.kind).toBe("INVALID_CREDITS");
      }
      expect(isValidCreditAmount(credits)).toBe(isValid);
    },
  );

  it.each([
    ["a numeric string", "5"],
    ["a boolean", true],
    ["null", null],
    ["undefined", undefined],
    ["an object", {}],
    ["an array of one", [5]],
    ["a bigint", 5n],
  ])(
    "credits given as %s are INVALID_CREDITS and never throw",
    (_name, value) => {
      const ledger = [BIG_GRANT];

      for (const kind of ["grant", "spend"] as const) {
        const candidate = {
          kind,
          idempotencyKey: "cast",
          credits: castCredits(value),
        };
        expect(refusalCode(judgeCreditEntry(ledger, candidate))).toBe(
          "INVALID_CREDITS",
        );
      }
    },
  );
});

describe("idempotency key shape", () => {
  const validKeys: [string, string][] = [
    ["a single character", "a"],
    ["only colons", ":::"],
    ["only underscores", "___"],
    ["only hyphens", "---"],
    ["digits only", "0123456789"],
    ["every allowed class", "aZ09:_-".repeat(10)],
    ["exactly 200 characters", "k".repeat(200)],
  ];
  const invalidKeys: [string, string][] = [
    ["empty", ""],
    ["201 characters", "k".repeat(201)],
    ["a trailing newline", "key\n"],
    ["a leading newline", "\nkey"],
    ["an embedded newline", "ke\ny"],
    ["a carriage return", "key\r"],
    ["a NUL byte", "ke\0y"],
    ["a space", "ke y"],
    ["a dot", "ke.y"],
    ["a slash", "ke/y"],
    ["a plus", "ke+y"],
    ["a non-ASCII letter", "kéy"],
    ["a fullwidth digit", "key１"],
    ["a line separator", "key "],
    ["a zero-width space", "key​"],
    ["an emoji", "key😀"],
    ["a 200-character key plus a newline", `${"k".repeat(200)}\n`],
  ];

  it.each(validKeys)("accepts %s", (_name, key) => {
    expect(judgeCreditEntry([], grant(key, 1))).toMatchObject({
      ok: true,
      outcome: "append",
    });
    expect(isValidIdempotencyKey(key)).toBe(true);
  });

  it.each(invalidKeys)(
    "refuses %s as INVALID_IDEMPOTENCY_KEY",
    (_name, key) => {
      expect(refusalCode(judgeCreditEntry([], grant(key, 1)))).toBe(
        "INVALID_IDEMPOTENCY_KEY",
      );
      expect(isValidIdempotencyKey(key)).toBe(false);
    },
  );

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["a number", 123],
    ["an object", {}],
    ["an array holding a valid key", ["valid"]],
    ["a boxed string", Object("valid")],
  ])(
    "a key given as %s is INVALID_IDEMPOTENCY_KEY, not accepted and not a thrown TypeError",
    (_name, value) => {
      const candidate = {
        kind: "grant" as const,
        idempotencyKey: castKey(value),
        credits: 1,
      };

      expect(refusalCode(judgeCreditEntry([], candidate))).toBe(
        "INVALID_IDEMPOTENCY_KEY",
      );
    },
  );
});

describe("a candidate the type system forbids", () => {
  it("an entry of an unknown kind is refused, not appended as if it were a spend", () => {
    const unknownKind = {
      kind: "refund",
      idempotencyKey: "x1",
      credits: 3,
    } as unknown as CreditEntry;

    expect(judgeCreditEntry([grant("g1", 10)], unknownKind).ok).toBe(false);
  });
});

describe("large ledgers and purity", () => {
  it("a hundred thousand maximum grants sum exactly and stay a safe integer", () => {
    const entryCount = 100_000;
    const ledger = Array.from({ length: entryCount }, (_, index) =>
      grant(`g${String(index)}`, MAX_CREDITS_PER_ENTRY),
    );

    expect(balanceOf(ledger)).toBe(entryCount * MAX_CREDITS_PER_ENTRY);
    expect(Number.isSafeInteger(balanceOf(ledger))).toBe(true);
    expect(
      judgeCreditEntry(ledger, spend("s1", MAX_CREDITS_PER_ENTRY)),
    ).toMatchObject({
      ok: true,
      balanceAfter: (entryCount - 1) * MAX_CREDITS_PER_ENTRY,
    });
  });

  it("alternating maximum grants and spends return exactly to zero", () => {
    const ledger: CreditEntry[] = [];
    for (let index = 0; index < 20_000; index += 1) {
      ledger.push(grant(`g${String(index)}`, MAX_CREDITS_PER_ENTRY));
      ledger.push(spend(`s${String(index)}`, MAX_CREDITS_PER_ENTRY));
    }

    expect(balanceOf(ledger)).toBe(0);
    expect(isInDebt(ledger)).toBe(false);
  });

  it("judging mutates neither a frozen ledger nor a frozen candidate and answers the same each time", () => {
    const ledger = Object.freeze([
      Object.freeze(grant("g1", 10)),
      Object.freeze(spend("s1", 3)),
    ]);
    const candidate = Object.freeze(reversal("r1", "g1", 5));

    const first = judgeCreditEntry(ledger, candidate);
    const second = judgeCreditEntry(ledger, candidate);

    expect(first).toEqual(second);
    expect(ledger).toHaveLength(2);
  });

  it("an append judgement's balanceAfter equals the balance of the ledger with the candidate added", () => {
    const ledger = [grant("g1", 10), spend("s1", 3)];
    const candidate = reversal("r1", "g1", 9);

    const judgement = judgeCreditEntry(ledger, candidate);

    expect(judgement).toEqual({
      ok: true,
      outcome: "append",
      balanceAfter: balanceOf([...ledger, candidate]),
    });
  });
});
