import {
  UNRESTRICTED_ENTITLEMENTS,
  canUse,
  canUseTier,
} from "@lemnaria/configurator-domain";
import { generateAccountId } from "@lemnaria/persistence";
import { fc } from "@fast-check/vitest";
import { NextResponse } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  consumerEntitlementsOf,
  passExpiryOf,
  secondsToNextUtcDay,
  spendConsumerNewKitchen,
  spendNewKitchen,
} from "@/lib/server/entitlement/request-entitlements";

import { registerConsumerStores } from "../../../support/request-world";
import { CONSUMER, LEMNARIA } from "../organization/directory-for-tests";

const MS_PER_DAY = 86_400_000;
const NOON = Date.UTC(2026, 11, 26, 12);
const MIDNIGHT = Date.UTC(2026, 11, 27);
const FIRST_MS_OF_YEAR_10000 = Date.UTC(9999, 11, 31, 23, 59, 59, 999) + 1;
const FIGURE_OF_ONE = consumerEntitlementsOf({
  nowMs: NOON,
  newKitchensPerDay: 1,
});

describe("consumerEntitlementsOf", () => {
  it("carries the figure and unlocks only basic for an account with no pass", () => {
    const entitlements = consumerEntitlementsOf({
      nowMs: NOON,
      newKitchensPerDay: 3,
    });

    expect(entitlements.newKitchensPerDay).toBe(3);
    expect(canUseTier(entitlements, "premium")).toBe(false);
  });

  it("unlocks premium while the pass lasts, and not at the instant it ends", () => {
    const unlockedAt = (passExpiresAtMs: number) =>
      canUseTier(
        consumerEntitlementsOf({
          nowMs: NOON,
          newKitchensPerDay: 1,
          passExpiresAtMs,
        }),
        "premium",
      );

    expect([
      unlockedAt(NOON + 1),
      unlockedAt(NOON),
      unlockedAt(NOON - 1),
    ]).toEqual([true, false, false]);
  });

  it("is a consumer's answer however the pass reads: the figure is kept with a pass", () => {
    const withPass = consumerEntitlementsOf({
      nowMs: NOON,
      newKitchensPerDay: 2,
      passExpiresAtMs: NOON + MS_PER_DAY,
    });

    expect(withPass.newKitchensPerDay).toBe(2);
    expect(canUse(withPass, { kind: "new-kitchen", usedToday: 2 })).toBe(false);
  });
});

describe("spendNewKitchen", () => {
  function spendAt(request: {
    accountId: string;
    nowMs: number;
    figure: number;
  }) {
    return spendNewKitchen({
      organization: CONSUMER.id,
      accountId: request.accountId,
      nowMs: request.nowMs,
      entitlements: consumerEntitlementsOf({
        nowMs: request.nowMs,
        newKitchensPerDay: request.figure,
      }),
    });
  }

  it("spends the first new kitchen of the day and refuses the next at figure 1", async () => {
    registerConsumerStores(CONSUMER.id);
    const request = { accountId: generateAccountId(), nowMs: NOON, figure: 1 };

    const answers = [await spendAt(request), await spendAt(request)];

    expect(answers).toEqual([
      { kind: "spent", usedToday: 1 },
      { kind: "refused" },
    ]);
  });

  it("refuses the first spend of the day at figure 0 and writes no row", async () => {
    const { dailyAllowanceTables } = registerConsumerStores(CONSUMER.id);

    const answer = await spendAt({
      accountId: generateAccountId(),
      nowMs: NOON,
      figure: 0,
    });

    expect(answer).toEqual({ kind: "refused" });
    expect(dailyAllowanceTables.rowsByKey.size).toBe(0);
  });

  it("starts a new count at UTC midnight and keeps the old one a millisecond before it", async () => {
    registerConsumerStores(CONSUMER.id);
    const accountId = generateAccountId();
    const spendAtMs = (nowMs: number) =>
      spendAt({ accountId, nowMs, figure: 1 });

    const answers = [
      await spendAtMs(MIDNIGHT - 2),
      await spendAtMs(MIDNIGHT - 1),
      await spendAtMs(MIDNIGHT),
    ];

    expect(answers).toEqual([
      { kind: "spent", usedToday: 1 },
      { kind: "refused" },
      { kind: "spent", usedToday: 1 },
    ]);
  });

  it("counts the account it is handed and no other", async () => {
    registerConsumerStores(CONSUMER.id);
    const [first, second] = [generateAccountId(), generateAccountId()];
    await spendAt({ accountId: first, nowMs: NOON, figure: 1 });

    const answer = await spendAt({
      accountId: second,
      nowMs: NOON,
      figure: 1,
    });

    expect(answer).toEqual({ kind: "spent", usedToday: 1 });
  });

  it("rejects, and counts nothing, for entitlements that carry no figure", async () => {
    const { dailyAllowanceTables } = registerConsumerStores(CONSUMER.id);

    await expect(
      spendNewKitchen({
        organization: CONSUMER.id,
        accountId: generateAccountId(),
        nowMs: NOON,
        entitlements: UNRESTRICTED_ENTITLEMENTS,
      }),
    ).rejects.toThrow(/Refusing/);
    expect(dailyAllowanceTables.rowsByKey.size).toBe(0);
  });

  it.each([
    ["the first millisecond of year 10000", FIRST_MS_OF_YEAR_10000],
    ["not a number", Number.NaN],
    ["infinite", Number.POSITIVE_INFINITY],
  ])(
    "rejects, and counts nothing, for an instant that is %s",
    async (_label, nowMs) => {
      const { dailyAllowanceTables } = registerConsumerStores(CONSUMER.id);

      await expect(
        spendNewKitchen({
          organization: CONSUMER.id,
          accountId: generateAccountId(),
          nowMs,
          entitlements: FIGURE_OF_ONE,
        }),
      ).rejects.toThrow();
      expect(dailyAllowanceTables.rowsByKey.size).toBe(0);
    },
  );

  it("rejects for an account id of the wrong shape, with the store's refusal", async () => {
    registerConsumerStores(CONSUMER.id);

    await expect(
      spendAt({ accountId: "short", nowMs: NOON, figure: 1 }),
    ).rejects.toThrow(/Refusing/);
  });

  it("rejects for an organization that is not a consumer, whose store the world never made", async () => {
    registerConsumerStores(CONSUMER.id);

    await expect(
      spendNewKitchen({
        organization: LEMNARIA.id,
        accountId: generateAccountId(),
        nowMs: NOON,
        entitlements: FIGURE_OF_ONE,
      }),
    ).rejects.toThrow(/not a consumer/);
  });
});

describe("passExpiryOf", () => {
  it("answers undefined for an account with no pass", async () => {
    registerConsumerStores(CONSUMER.id);

    const expiry = await passExpiryOf({
      organization: CONSUMER.id,
      accountId: generateAccountId(),
    });

    expect(expiry).toBeUndefined();
  });

  it("answers the pass's end in epoch milliseconds", async () => {
    const { premiumPassTables } = registerConsumerStores(CONSUMER.id);
    const accountId = generateAccountId();
    premiumPassTables.plant(CONSUMER.id, accountId, new Date(NOON + 5));

    const expiry = await passExpiryOf({
      organization: CONSUMER.id,
      accountId,
    });

    expect(expiry).toBe(NOON + 5);
  });

  it("reads the pass of the account it is handed and not another's", async () => {
    const { premiumPassTables } = registerConsumerStores(CONSUMER.id);
    premiumPassTables.plant(CONSUMER.id, generateAccountId(), new Date(NOON));

    const expiry = await passExpiryOf({
      organization: CONSUMER.id,
      accountId: generateAccountId(),
    });

    expect(expiry).toBeUndefined();
  });

  it("rejects for an organization that is not a consumer, whose store the world never made", async () => {
    await expect(
      passExpiryOf({
        organization: LEMNARIA.id,
        accountId: generateAccountId(),
      }),
    ).rejects.toThrow(/not a consumer/);
  });
});

describe("secondsToNextUtcDay", () => {
  it.each([
    ["exactly at midnight", MIDNIGHT, 86_400],
    ["a millisecond after midnight", MIDNIGHT + 1, 86_400],
    ["a millisecond before midnight", MIDNIGHT - 1, 1],
    ["999 ms before the last second", MIDNIGHT - 1_000 - 1, 2],
    ["exactly one second before midnight", MIDNIGHT - 1_000, 1],
    ["noon", NOON, 43_200],
  ])("answers the whole seconds left %s", (_label, nowMs, seconds) => {
    expect(secondsToNextUtcDay(nowMs)).toBe(seconds);
  });

  it("answers a whole number from 1 to 86,400 for any instant, the smallest that reaches the next midnight", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: Date.UTC(9000, 0, 1) }),
        (nowMs) => {
          const seconds = secondsToNextUtcDay(nowMs);

          expect(Number.isInteger(seconds)).toBe(true);
          expect(seconds).toBeGreaterThanOrEqual(1);
          expect(seconds).toBeLessThanOrEqual(86_400);
          const nextMidnight =
            (Math.floor(nowMs / MS_PER_DAY) + 1) * MS_PER_DAY;
          expect(nowMs + seconds * 1000).toBeGreaterThanOrEqual(nextMidnight);
          expect(nowMs + (seconds - 1) * 1000).toBeLessThan(nextMidnight);
        },
      ),
    );
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects an instant that is %s",
    (nowMs) => {
      expect(() => secondsToNextUtcDay(nowMs)).toThrow(RangeError);
    },
  );
});

describe("spendConsumerNewKitchen", () => {
  const FIGURE_VARIABLE = "CONSUMER_FREE_NEW_KITCHENS_PER_DAY";

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function spendFor(
    accountId: string,
    ownerOfSpend?: () => Promise<string | NextResponse>,
  ) {
    return spendConsumerNewKitchen({
      organization: CONSUMER.id,
      nowMs: NOON,
      ownerOfSpend: ownerOfSpend ?? (() => Promise.resolve(accountId)),
    });
  }

  it("spends one unit for the account the owner names, up to the figure of 5 when the variable is not set", async () => {
    vi.stubEnv(FIGURE_VARIABLE, undefined);
    const { dailyAllowanceTables } = registerConsumerStores(CONSUMER.id);
    const accountId = generateAccountId();

    const withinFigure = [
      await spendFor(accountId),
      await spendFor(accountId),
      await spendFor(accountId),
      await spendFor(accountId),
      await spendFor(accountId),
    ];
    const beyondFigure = await spendFor(accountId);

    expect(withinFigure).toEqual(
      Array.from({ length: 5 }, () => ({ kind: "spent", accountId })),
    );
    expect(beyondFigure).toEqual({
      kind: "refused",
      retryAfterSeconds: 43_200,
    });
    expect(dailyAllowanceTables.rowsByKey.size).toBe(1);
  });

  it("reads the figure from the environment on every call", async () => {
    vi.stubEnv(FIGURE_VARIABLE, "2");
    registerConsumerStores(CONSUMER.id);
    const accountId = generateAccountId();

    const answers = [
      await spendFor(accountId),
      await spendFor(accountId),
      await spendFor(accountId),
    ];

    expect(answers.map((answer) => answer.kind)).toEqual([
      "spent",
      "spent",
      "refused",
    ]);
  });

  it("answers misconfigured without asking the owner or spending, however the figure is wrong", async () => {
    vi.stubEnv(FIGURE_VARIABLE, "one");
    const { dailyAllowanceTables } = registerConsumerStores(CONSUMER.id);
    const ownerOfSpend = vi.fn(() => Promise.resolve(generateAccountId()));

    const answer = await spendFor(generateAccountId(), ownerOfSpend);

    expect(answer).toEqual({ kind: "misconfigured" });
    expect(ownerOfSpend).not.toHaveBeenCalled();
    expect(dailyAllowanceTables.rowsByKey.size).toBe(0);
  });

  it("answers the owner's own stop and spends nothing", async () => {
    const { dailyAllowanceTables } = registerConsumerStores(CONSUMER.id);

    const stop = NextResponse.json(
      { error: "no such source" },
      { status: 404 },
    );

    const answer = await spendFor(generateAccountId(), () =>
      Promise.resolve(stop),
    );

    expect(answer).toEqual({ kind: "stopped", response: stop });
    expect(dailyAllowanceTables.rowsByKey.size).toBe(0);
  });

  it("rejects, spending nothing, when the owner's judgement fails", async () => {
    const { dailyAllowanceTables } = registerConsumerStores(CONSUMER.id);

    await expect(
      spendFor(generateAccountId(), () => Promise.reject(new Error("down"))),
    ).rejects.toThrow("down");
    expect(dailyAllowanceTables.rowsByKey.size).toBe(0);
  });
});
