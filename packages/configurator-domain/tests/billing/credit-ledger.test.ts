import { describe, expect, it } from "vitest";

import {
  balanceOf,
  isInDebt,
  isSameCreditEntry,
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
): CreditEntry => ({
  kind: "reversal",
  idempotencyKey,
  credits,
  reversesKey,
});

function refusalCode(judgement: CreditEntryJudgement): string {
  if (judgement.ok)
    throw new Error(`expected a refusal, got ${judgement.outcome}`);
  return judgement.code;
}

describe("balanceOf and isInDebt", () => {
  it("an empty ledger holds nothing and is not in debt", () => {
    expect(balanceOf([])).toBe(0);
    expect(isInDebt([])).toBe(false);
  });

  it("is grants minus spends minus reversals", () => {
    const ledger = [
      grant("g1", 100),
      spend("s1", 30),
      reversal("r1", "g1", 20),
    ];
    expect(balanceOf(ledger)).toBe(50);
  });

  it("a balance of exactly zero is not debt", () => {
    expect(isInDebt([grant("g1", 5), spend("s1", 5)])).toBe(false);
  });

  it("a reversal of spent credit is debt", () => {
    expect(
      isInDebt([grant("g1", 5), spend("s1", 5), reversal("r1", "g1", 5)]),
    ).toBe(true);
  });
});

describe("judgeCreditEntry: spending", () => {
  const funded = [grant("g1", 10)];

  it("spending exactly the balance succeeds and leaves zero", () => {
    expect(judgeCreditEntry(funded, spend("s1", 10))).toEqual({
      ok: true,
      outcome: "append",
      balanceAfter: 0,
    });
  });

  it("spending one more than the balance is refused", () => {
    expect(refusalCode(judgeCreditEntry(funded, spend("s1", 11)))).toBe(
      "INSUFFICIENT_CREDIT",
    );
  });

  it("spending from an empty ledger is refused", () => {
    expect(refusalCode(judgeCreditEntry([], spend("s1", 1)))).toBe(
      "INSUFFICIENT_CREDIT",
    );
  });

  it("spending while in debt is refused", () => {
    const inDebt = [grant("g1", 5), spend("s1", 5), reversal("r1", "g1", 5)];
    expect(refusalCode(judgeCreditEntry(inDebt, spend("s2", 1)))).toBe(
      "INSUFFICIENT_CREDIT",
    );
  });
});

describe("judgeCreditEntry: grants and debt", () => {
  it("a grant appends and reports the new balance", () => {
    expect(judgeCreditEntry([grant("g1", 5)], grant("g2", 7))).toEqual({
      ok: true,
      outcome: "append",
      balanceAfter: 12,
    });
  });

  it("a grant after a reversal into debt pays the debt off first, by arithmetic", () => {
    const inDebt = [grant("g1", 5), spend("s1", 5), reversal("r1", "g1", 5)];
    const paidOff = judgeCreditEntry(inDebt, grant("g2", 8));
    expect(paidOff).toEqual({ ok: true, outcome: "append", balanceAfter: 3 });
    expect(isInDebt([...inDebt, grant("g2", 8)])).toBe(false);
  });
});

describe("judgeCreditEntry: idempotency", () => {
  const ledger = [grant("g1", 10), spend("s1", 4), reversal("r1", "g1", 3)];

  it.each([grant("g1", 10), spend("s1", 4), reversal("r1", "g1", 3)])(
    "an identical $kind replays and leaves the balance unchanged",
    (candidate) => {
      expect(judgeCreditEntry(ledger, candidate)).toEqual({
        ok: true,
        outcome: "replay",
        balanceAfter: 3,
      });
    },
  );

  it("the same key with different credits is a conflict", () => {
    expect(refusalCode(judgeCreditEntry(ledger, grant("g1", 11)))).toBe(
      "IDEMPOTENCY_CONFLICT",
    );
  });

  it("the same key with a different kind is a conflict", () => {
    expect(refusalCode(judgeCreditEntry(ledger, spend("g1", 10)))).toBe(
      "IDEMPOTENCY_CONFLICT",
    );
  });

  it("the same reversal key naming a different grant is a conflict", () => {
    expect(
      refusalCode(judgeCreditEntry(ledger, reversal("r1", "other", 3))),
    ).toBe("IDEMPOTENCY_CONFLICT");
  });
});

describe("judgeCreditEntry: credit amounts", () => {
  it.each([
    0,
    -1,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    MAX_CREDITS_PER_ENTRY + 1,
  ])("%s credits are refused", (credits) => {
    expect(
      refusalCode(judgeCreditEntry([grant("g0", 10)], grant("g1", credits))),
    ).toBe("INVALID_CREDITS");
  });

  it("exactly the maximum and exactly one credit are accepted", () => {
    expect(judgeCreditEntry([], grant("g1", MAX_CREDITS_PER_ENTRY)).ok).toBe(
      true,
    );
    expect(judgeCreditEntry([], grant("g2", 1)).ok).toBe(true);
  });
});

describe("judgeCreditEntry: idempotency key shape", () => {
  it.each([
    ["empty", ""],
    ["201 characters", "k".repeat(201)],
    ["a space", "has space"],
    ["unicode", "kéy"],
    ["a slash", "a/b"],
  ])("a key that is %s is refused", (_label, key) => {
    expect(refusalCode(judgeCreditEntry([], grant(key, 1)))).toBe(
      "INVALID_IDEMPOTENCY_KEY",
    );
  });

  it("accepts 200 characters and the allowed punctuation", () => {
    expect(judgeCreditEntry([], grant("k".repeat(200), 1)).ok).toBe(true);
    expect(judgeCreditEntry([], grant("order:AB_12-x", 1)).ok).toBe(true);
  });
});

describe("judgeCreditEntry: reversals", () => {
  const funded = [grant("g1", 10)];

  it("a reversal naming no grant is refused", () => {
    expect(
      refusalCode(judgeCreditEntry(funded, reversal("r1", "missing", 1))),
    ).toBe("UNKNOWN_GRANT");
  });

  it("a reversal naming a spend is not a reversal of a grant", () => {
    expect(
      refusalCode(
        judgeCreditEntry([...funded, spend("s1", 1)], reversal("r1", "s1", 1)),
      ),
    ).toBe("UNKNOWN_GRANT");
  });

  it("a reversal up to the grant's credits appends", () => {
    expect(judgeCreditEntry(funded, reversal("r1", "g1", 10))).toEqual({
      ok: true,
      outcome: "append",
      balanceAfter: 0,
    });
  });

  it("a reversal above the grant's credits is refused", () => {
    expect(
      refusalCode(judgeCreditEntry(funded, reversal("r1", "g1", 11))),
    ).toBe("REVERSAL_EXCEEDS_GRANT");
  });

  it("a second reversal of the same grant under another key is refused, even a partial one", () => {
    const reversed = [...funded, reversal("r1", "g1", 4)];
    expect(
      refusalCode(judgeCreditEntry(reversed, reversal("r2", "g1", 1))),
    ).toBe("ALREADY_REVERSED");
  });
});

describe("judgeCreditEntry: an entry kind outside the union", () => {
  it("an unknown kind is refused INVALID_KIND instead of being appended as a spend", () => {
    const refund = {
      kind: "refund",
      idempotencyKey: "x1",
      credits: 3,
    } as unknown as CreditEntry;
    expect(refusalCode(judgeCreditEntry([grant("g1", 10)], refund))).toBe(
      "INVALID_KIND",
    );
  });
});

describe("isSameCreditEntry", () => {
  it("is true for equal entries and false when kind, credits or reversed grant differ", () => {
    expect(isSameCreditEntry(grant("a", 5), grant("a", 5))).toBe(true);
    expect(isSameCreditEntry(grant("a", 5), grant("a", 6))).toBe(false);
    expect(isSameCreditEntry(grant("a", 5), spend("a", 5))).toBe(false);
    expect(
      isSameCreditEntry(reversal("r", "g1", 5), reversal("r", "g1", 5)),
    ).toBe(true);
    expect(
      isSameCreditEntry(reversal("r", "g1", 5), reversal("r", "g2", 5)),
    ).toBe(false);
  });
});
