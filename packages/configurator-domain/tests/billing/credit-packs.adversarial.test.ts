// Adversarial pass over M22 W3a-i packs (§11.2 D6, §11.4 W3a-2). It adds what `credit-packs.test.ts` does not:
// holes in a list, prototype-key and lookalike ids, null-prototype packs, several faults across several packs,
// and generated lists where an empty problem list has to mean every pack is sound and no id repeats.
import { fc, test as propertyTest } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  findCreditPackProblems,
  isValidCreditAmount,
  isValidMoney,
  type CreditPack,
} from "../../src/index.js";

const PACK: CreditPack = {
  id: "small-10",
  credits: 10,
  money: { amountMinor: 500, currency: "USD" },
};

function packWith(overrides: Record<string, unknown>): CreditPack {
  return { ...PACK, ...overrides } as CreditPack;
}

describe("findCreditPackProblems: a hole is not a pack", () => {
  it.each([1, 3])("does not pass a list of %i holes as sound", (length) => {
    const holes = new Array<CreditPack>(length);

    expect(findCreditPackProblems(holes)).not.toEqual([]);
  });

  it("reports a hole after a sound pack as it reports a null pack", () => {
    const holed = [PACK];
    holed.length = 2;
    const withNull = [PACK, null as unknown as CreditPack];

    expect(findCreditPackProblems(holed)).toEqual(
      findCreditPackProblems(withNull),
    );
  });
});

describe("findCreditPackProblems: ids", () => {
  it("treats constructor as an ordinary id, repeated or not", () => {
    const pack = packWith({ id: "constructor" });

    expect(findCreditPackProblems([pack])).toEqual([]);
    expect(findCreditPackProblems([pack, pack])).toEqual([
      { code: "DUPLICATE_ID", packId: "constructor", packIndex: 1 },
    ]);
  });

  it.each([
    "__proto__",
    "toString",
    "small-10 ",
    " small-10",
    "small-10\u0000",
    "sm\u0430ll-10",
    "small_10",
    new String("small-10"),
    ["small-10"],
  ])("refuses the id %j", (id) => {
    expect(findCreditPackProblems([packWith({ id })])).toEqual([
      { code: "INVALID_ID", packId: id, packIndex: 0 },
    ]);
  });

  it("reports both later copies of an id used three times", () => {
    expect(findCreditPackProblems([PACK, PACK, PACK])).toEqual([
      { code: "DUPLICATE_ID", packId: PACK.id, packIndex: 1 },
      { code: "DUPLICATE_ID", packId: PACK.id, packIndex: 2 },
    ]);
  });

  it("counts the id of a faulty pack as taken, and reports every fault of the copy", () => {
    const faulty = packWith({ credits: 0, money: null });

    expect(findCreditPackProblems([faulty, faulty])).toEqual(
      [
        ["INVALID_CREDITS", 0],
        ["INVALID_MONEY", 0],
        ["DUPLICATE_ID", 1],
        ["INVALID_CREDITS", 1],
        ["INVALID_MONEY", 1],
      ].map(([code, packIndex]) => ({ code, packId: PACK.id, packIndex })),
    );
  });
});

describe("findCreditPackProblems: generated lists", () => {
  it("accepts a null-prototype pack holding null-prototype money", () => {
    const bare = <Value extends object>(source: Value): Value =>
      Object.assign(Object.create(null) as Value, source);
    const pack = bare({ ...PACK, money: bare(PACK.money) });

    expect(findCreditPackProblems([pack])).toEqual([]);
  });

  const nearlyPack = fc.oneof(
    fc.record(
      {
        id: fc.oneof(fc.constantFrom("a", "b", "c", "A", ""), fc.anything()),
        credits: fc.oneof(fc.constantFrom(1, 10, 1_000_000), fc.anything()),
        money: fc.oneof(fc.constant(PACK.money), fc.anything()),
      },
      { requiredKeys: [] },
    ),
    fc.anything(),
  );

  propertyTest.prop([fc.array(nearlyPack, { minLength: 1, maxLength: 4 })], {
    numRuns: 2000,
  })(
    "answers no problem exactly when every pack is sound and no id repeats",
    (packs) => {
      const declared = packs.map(
        (pack) => (pack ?? {}) as Record<string, unknown>,
      );
      const areAllSound = declared.every(
        ({ id, credits, money }) =>
          typeof id === "string" &&
          /^[a-z0-9-]{1,40}$/.test(id) &&
          isValidCreditAmount(credits) &&
          isValidMoney(money),
      );
      const areIdsDistinct =
        new Set(declared.map(({ id }) => id)).size === declared.length;

      const problems = findCreditPackProblems(packs as CreditPack[]);

      expect(problems.length === 0).toBe(areAllSound && areIdsDistinct);
    },
  );

  it("reads a frozen list without changing it, and answers the same twice", () => {
    const packs = Object.freeze([
      Object.freeze(packWith({ credits: 0 })),
      Object.freeze(PACK),
    ]);

    expect(findCreditPackProblems(packs)).toEqual(
      findCreditPackProblems(packs),
    );
  });
});
