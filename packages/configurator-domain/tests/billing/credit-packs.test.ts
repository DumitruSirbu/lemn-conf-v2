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

function problemOf(code: string, packId: unknown, packIndex = 0): unknown {
  return { code, packId, packIndex };
}

describe("findCreditPackProblems", () => {
  it.each([
    ["a single letter", "a"],
    ["40 characters", "a".repeat(40)],
    ["digits and dashes", "placeholder-10"],
  ])("accepts a pack whose id is %s", (_label, id) => {
    expect(findCreditPackProblems([packWith({ id })])).toEqual([]);
  });

  it("answers NO_PACKS for an empty list", () => {
    expect(findCreditPackProblems([])).toEqual([{ code: "NO_PACKS" }]);
  });

  it.each([0, 1.5, 1_000_001, "10"])(
    "names the pack with credits %j",
    (credits) => {
      expect(findCreditPackProblems([packWith({ credits })])).toEqual([
        problemOf("INVALID_CREDITS", PACK.id),
      ]);
    },
  );

  it.each([
    ["amount 0", { amountMinor: 0, currency: "USD" }],
    ["amount -1", { amountMinor: -1, currency: "USD" }],
    ["amount 1.5", { amountMinor: 1.5, currency: "USD" }],
    ["currency usd", { amountMinor: 500, currency: "usd" }],
    ["currency EU", { amountMinor: 500, currency: "EU" }],
    ["currency EURO", { amountMinor: 500, currency: "EURO" }],
  ])("names the pack with %s", (_label, money) => {
    expect(findCreditPackProblems([packWith({ money })])).toEqual([
      problemOf("INVALID_MONEY", PACK.id),
    ]);
  });

  it.each([
    ["empty", ""],
    ["41 characters", "a".repeat(41)],
    ["upper-case", "Small-10"],
    ["followed by a line break", "small-10\n"],
    ["not a string", 10],
  ])("names the pack whose id is %s", (_label, id) => {
    expect(findCreditPackProblems([packWith({ id })])).toEqual([
      problemOf("INVALID_ID", id),
    ]);
  });

  it("names the later pack of a repeated id", () => {
    const packs = [PACK, packWith({ id: "large-75" }), PACK];

    expect(findCreditPackProblems(packs)).toEqual([
      problemOf("DUPLICATE_ID", PACK.id, 2),
    ]);
  });

  it("reports every problem of a pack that is not an object", () => {
    const packs = [null as unknown as CreditPack];

    expect(findCreditPackProblems(packs)).toEqual(
      ["INVALID_ID", "INVALID_CREDITS", "INVALID_MONEY"].map((code) =>
        problemOf(code, undefined),
      ),
    );
  });

  function raising(source: object, field: string): unknown {
    return Object.defineProperty({ ...source }, field, {
      get: () => {
        throw new Error("hostile getter");
      },
      enumerable: true,
    });
  }

  function revokedProxy(): unknown {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    return proxy;
  }

  it.each([
    ["credits", "INVALID_CREDITS", () => raising(PACK, "credits")],
    ["money", "INVALID_MONEY", () => raising(PACK, "money")],
    [
      "amount",
      "INVALID_MONEY",
      () => packWith({ money: raising(PACK.money, "amountMinor") }),
    ],
    ["money proxy", "INVALID_MONEY", () => packWith({ money: revokedProxy() })],
  ])(
    "reports a %s that raises when read as %s instead of throwing",
    (_label, code, pack) => {
      expect(findCreditPackProblems([pack() as CreditPack])).toEqual([
        problemOf(code, PACK.id),
      ]);
    },
  );

  it("names no id for a pack whose id raises when read", () => {
    const pack = raising(PACK, "id") as CreditPack;

    expect(findCreditPackProblems([pack])).toEqual([
      problemOf("INVALID_ID", undefined),
    ]);
  });

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["a string", "packs"],
    ["an array-like object", { length: 1, 0: PACK }],
    ["a revoked proxy", revokedProxy()],
  ])("answers NO_PACKS when the list is %s", (_label, packs) => {
    expect(findCreditPackProblems(packs as CreditPack[])).toEqual([
      { code: "NO_PACKS" },
    ]);
  });

  it("reads a pack that only inherits its fields as an empty one", () => {
    const inherited = Object.create(PACK) as CreditPack;

    expect(findCreditPackProblems([inherited])).toEqual(
      ["INVALID_ID", "INVALID_CREDITS", "INVALID_MONEY"].map((code) =>
        problemOf(code, undefined),
      ),
    );
  });

  it("refuses money that only inherits its amount and currency", () => {
    const money: unknown = Object.create(PACK.money);

    expect(findCreditPackProblems([packWith({ money })])).toEqual([
      problemOf("INVALID_MONEY", PACK.id),
    ]);
  });

  const nearlyCredits = fc.oneof(
    fc.integer({ min: -2, max: 2 }),
    fc.integer({ min: 999_998, max: 1_000_002 }),
    fc.anything(),
  );
  const nearlyMoney = fc.oneof(
    fc.record({
      amountMinor: fc.oneof(fc.integer(), fc.double()),
      currency: fc.oneof(fc.constantFrom("MDL", "usd", "EU"), fc.string()),
    }),
    fc.anything(),
  );

  propertyTest.prop([nearlyCredits, nearlyMoney])(
    "accepts credits and money exactly when isValidCreditAmount and isValidMoney do",
    (credits, money) => {
      const codes = findCreditPackProblems([packWith({ credits, money })]).map(
        ({ code }) => code,
      );

      expect(codes).toEqual([
        ...(isValidCreditAmount(credits) ? [] : ["INVALID_CREDITS"]),
        ...(isValidMoney(money) ? [] : ["INVALID_MONEY"]),
      ]);
    },
  );
});
