import {
  canUse,
  freeConsumerEntitlements,
} from "@lemnaria/configurator-domain";
import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import type {
  AllowanceSpend,
  DailyAllowanceStore,
} from "../../src/daily-allowance-store.js";

/** Far in the past, so a prune at these days can reach nothing a real run wrote. */
const DAY = "2001-03-10";
const NEXT_DAY = "2001-03-11";
const LAST_DAY_BEFORE_CUTOFF = "2001-03-09";
const SEED = 20261225;
const FIGURES = [0, 1, 2, 3, 4, 5] as const;
const LARGEST_FIGURE_UNDER_PARITY = 3;

/** Every day's count from 0 to one past the figure, at each figure from 0 to the largest the parity holds for. */
const PARITY_CASES = Array.from(
  { length: LARGEST_FIGURE_UNDER_PARITY + 1 },
  (_unused, figure) => figure,
).flatMap((figure) =>
  Array.from(
    { length: figure + 2 },
    (_unused, usedToday): [figure: number, usedToday: number] => [
      figure,
      usedToday,
    ],
  ),
);

export interface DailyAllowanceStoreContractSubject {
  /** A store bound to one organization, over the database the rival's store shares. */
  readonly createStore: () => DailyAllowanceStore;
  /** A store bound to another organization of the same database. */
  readonly createRivalStore: () => DailyAllowanceStore;
  /** An account id no earlier test used, so a test's counts never start from another's. */
  readonly newAccountId: () => string;
  /** How many runs the two-organization property takes: a database run is a round trip per spend. */
  readonly propertyRuns: number;
  /** The time budget of a case that makes several spends, for a database run that makes a round trip per spend; absent,
   *  vitest's default. */
  readonly propertyTimeoutMs?: number;
}

function spentCountsOf(answers: readonly AllowanceSpend[]): number[] {
  return answers.flatMap((answer) =>
    answer.kind === "spent" ? [answer.usedToday] : [],
  );
}

async function spendTimes(
  store: DailyAllowanceStore,
  attempts: number,
  request: { accountId: string; day: string; figure: number },
): Promise<AllowanceSpend[]> {
  const answers: AllowanceSpend[] = [];
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    answers.push(await store.spendOne(request));
  }
  return answers;
}

function oneToN(n: number): number[] {
  return Array.from({ length: n }, (_unused, index) => index + 1);
}

/** What a `DailyAllowanceStore` promises, asserted once and run against the fake and against the Neon store. */
export function describeDailyAllowanceStoreContract(
  subject: DailyAllowanceStoreContractSubject,
): void {
  const { createStore, newAccountId, propertyTimeoutMs } = subject;

  describe("spendOne", () => {
    it.each(FIGURES)(
      "admits exactly the figure's worth of spends, counting 1 to the figure, at figure %i",
      async (figure) => {
        const store = createStore();
        const accountId = newAccountId();

        const answers = await spendTimes(store, figure + 2, {
          accountId,
          day: DAY,
          figure,
        });

        expect(spentCountsOf(answers)).toEqual(oneToN(figure));
        expect(answers.slice(figure)).toEqual([
          { kind: "refused" },
          { kind: "refused" },
        ]);
        expect(await store.usedOn({ accountId, day: DAY })).toBe(figure);
      },
    );

    it("refuses a spend at figure 0 on a day already spent twice, and leaves the count at 2", async () => {
      const store = createStore();
      const accountId = newAccountId();
      await spendTimes(store, 2, { accountId, day: DAY, figure: 2 });

      const refused = await store.spendOne({ accountId, day: DAY, figure: 0 });

      expect(refused).toEqual({ kind: "refused" });
      expect(await store.usedOn({ accountId, day: DAY })).toBe(2);
    });

    it("refuses the first spend of the day at figure 0 and writes no row for it", async () => {
      const store = createStore();
      const accountId = newAccountId();

      const refused = await store.spendOne({ accountId, day: DAY, figure: 0 });
      const afterwards = await store.spendOne({
        accountId,
        day: DAY,
        figure: 1,
      });

      expect(refused).toEqual({ kind: "refused" });
      expect(afterwards).toEqual({ kind: "spent", usedToday: 1 });
    });

    it("writes nothing for a refused spend, so the count stays at the figure", async () => {
      const store = createStore();
      const request = { accountId: newAccountId(), day: DAY, figure: 2 };
      await spendTimes(store, 2, request);

      await spendTimes(store, 3, request);

      expect(await store.usedOn(request)).toBe(2);
    });

    it("refuses at a figure lowered below the day's count and leaves the count as it was", async () => {
      const store = createStore();
      const request = { accountId: newAccountId(), day: DAY };
      await spendTimes(store, 3, { ...request, figure: 3 });

      const answer = await store.spendOne({ ...request, figure: 2 });

      expect(answer).toEqual({ kind: "refused" });
      expect(await store.usedOn(request)).toBe(3);
    });

    it("starts a new UTC day at 0 for the same account", async () => {
      const store = createStore();
      const accountId = newAccountId();
      await store.spendOne({ accountId, day: DAY, figure: 1 });

      const nextDay = await store.spendOne({
        accountId,
        day: NEXT_DAY,
        figure: 1,
      });

      expect(nextDay).toEqual({ kind: "spent", usedToday: 1 });
      expect(await store.usedOn({ accountId, day: NEXT_DAY })).toBe(1);
      expect(await store.usedOn({ accountId, day: DAY })).toBe(1);
    });

    it("counts one account's spends apart from another's on the same day", async () => {
      const store = createStore();
      const [first, second] = [newAccountId(), newAccountId()];
      await spendTimes(store, 2, { accountId: first, day: DAY, figure: 2 });

      const answer = await store.spendOne({
        accountId: second,
        day: DAY,
        figure: 2,
      });

      expect(answer).toEqual({ kind: "spent", usedToday: 1 });
    });

    it.each(PARITY_CASES)(
      "spends at figure %i on a day already spent %i times exactly when the domain's canUse says the day has room",
      async (figure, usedToday) => {
        const store = createStore();
        const accountId = newAccountId();
        // A count above the figure is reached under a larger one, as when the configured figure is lowered mid-day.
        const setup = await spendTimes(store, usedToday, {
          accountId,
          day: DAY,
          figure: figure + 1,
        });
        expect(spentCountsOf(setup)).toEqual(oneToN(usedToday));

        const answer = await store.spendOne({ accountId, day: DAY, figure });

        expect(answer.kind === "spent").toBe(
          canUse(freeConsumerEntitlements(figure), {
            kind: "new-kitchen",
            usedToday,
          }),
        );
      },
      propertyTimeoutMs,
    );

    it("answers with the kind and the count alone, and the count as a number", async () => {
      const store = createStore();
      const accountId = newAccountId();

      const spent = await store.spendOne({ accountId, day: DAY, figure: 1 });
      const refused = await store.spendOne({ accountId, day: DAY, figure: 1 });

      expect(Reflect.ownKeys(spent)).toEqual(["kind", "usedToday"]);
      expect(Reflect.ownKeys(refused)).toEqual(["kind"]);
    });
  });

  describe("usedOn", () => {
    it("answers 0 for a day with no spend, never undefined or null", async () => {
      const used = await createStore().usedOn({
        accountId: newAccountId(),
        day: DAY,
      });

      expect(used).toBe(0);
    });
  });

  describe("pruneDaysBefore", () => {
    it("removes the days before the first kept day and keeps that day and later ones", async () => {
      const store = createStore();
      const accountId = newAccountId();
      for (const day of [LAST_DAY_BEFORE_CUTOFF, DAY, NEXT_DAY]) {
        await store.spendOne({ accountId, day, figure: 1 });
      }

      const removed = await store.pruneDaysBefore(DAY);

      expect(removed).toBeGreaterThanOrEqual(1);
      expect(
        await store.usedOn({ accountId, day: LAST_DAY_BEFORE_CUTOFF }),
      ).toBe(0);
      expect(await store.usedOn({ accountId, day: DAY })).toBe(1);
      expect(await store.usedOn({ accountId, day: NEXT_DAY })).toBe(1);
    });

    it("lets a spend on a pruned day start again at 1", async () => {
      const store = createStore();
      const request = {
        accountId: newAccountId(),
        day: LAST_DAY_BEFORE_CUTOFF,
        figure: 1,
      };
      await store.spendOne(request);
      await store.pruneDaysBefore(DAY);

      expect(await store.spendOne(request)).toEqual({
        kind: "spent",
        usedToday: 1,
      });
    });
  });

  describe("input it refuses before it asks the database anything", () => {
    const accountId = "a".repeat(21);
    const invalidRequests = [
      ["an account id of the wrong shape", { accountId: "short", day: DAY }],
      ["a day written without zeros", { accountId, day: "2025-1-01" }],
      ["a day without dashes", { accountId, day: "20250101" }],
      ["the empty day", { accountId, day: "" }],
      ["a day that is no date", { accountId, day: "2025-13-01" }],
      ["29 February of a year that has none", { accountId, day: "2025-02-29" }],
      ["a day in year 0", { accountId, day: "0000-01-01" }],
    ] as const;

    it.each(invalidRequests)(
      "refuses %s on a spend and on a read",
      async (_label, request) => {
        const store = createStore();

        await expect(store.spendOne({ ...request, figure: 1 })).rejects.toThrow(
          /Refusing/,
        );
        await expect(store.usedOn(request)).rejects.toThrow(/Refusing/);
      },
    );

    it.each([
      ["a fraction", 1.5],
      ["a negative figure", -1],
      ["NaN", Number.NaN],
      ["infinity", Number.POSITIVE_INFINITY],
      ["a number past the count column", 2_147_483_648],
      ["text", "1"],
      ["null", null],
    ])("refuses %s as the figure of a spend", async (_label, figure) => {
      const request = { accountId: newAccountId(), day: DAY };

      await expect(
        createStore().spendOne({ ...request, figure: figure as number }),
      ).rejects.toThrow(/Refusing/);
    });

    it("accepts 29 February of a leap year and refuses a day to prune that is not a date", async () => {
      const store = createStore();

      await expect(
        store.spendOne({
          accountId: newAccountId(),
          day: "2024-02-29",
          figure: 1,
        }),
      ).resolves.toEqual({ kind: "spent", usedToday: 1 });
      await expect(store.pruneDaysBefore("2025-02-29")).rejects.toThrow(
        /Refusing/,
      );
    });

    it("leaves the account id and the day out of a refusal's message", async () => {
      const store = createStore();
      const secretAccount = "S3cretAccount_Id-12345";

      const refusal = await store
        .usedOn({ accountId: secretAccount, day: "2025-02-29" })
        .catch((error: unknown) => error as Error);

      expect(refusal).toBeInstanceOf(Error);
      expect((refusal as Error).message).not.toContain(secretAccount);
      expect((refusal as Error).message).not.toContain("2025-02-29");
    });
  });

  describeTwoOrganizations(subject);
}

/** What two stores of two organizations over one table promise. */
function describeTwoOrganizations({
  createStore,
  createRivalStore,
  newAccountId,
  propertyRuns,
  propertyTimeoutMs,
}: DailyAllowanceStoreContractSubject): void {
  describe("two organizations", () => {
    it("leaves the other organization's count at 0 for the same account and day", async () => {
      const [own, rival] = [createStore(), createRivalStore()];
      const request = { accountId: newAccountId(), day: DAY };

      await own.spendOne({ ...request, figure: 3 });

      expect(await rival.usedOn(request)).toBe(0);
    });

    it("admits the other organization's first spend while this one is at its figure", async () => {
      const [own, rival] = [createStore(), createRivalStore()];
      const request = { accountId: newAccountId(), day: DAY, figure: 1 };
      await own.spendOne(request);

      const ownAnswer = await own.spendOne(request);
      const rivalAnswer = await rival.spendOne(request);

      expect([ownAnswer, rivalAnswer]).toEqual([
        { kind: "refused" },
        { kind: "spent", usedToday: 1 },
      ]);
    });

    it("keeps the other organization's old rows when this one prunes", async () => {
      const [own, rival] = [createStore(), createRivalStore()];
      const request = {
        accountId: newAccountId(),
        day: LAST_DAY_BEFORE_CUTOFF,
        figure: 1,
      };
      await own.spendOne(request);
      await rival.spendOne(request);

      await own.pruneDaysBefore(DAY);

      expect(await own.usedOn(request)).toBe(0);
      expect(await rival.usedOn(request)).toBe(1);
    });

    it(
      "admits min(attempts, figure) spends in each organization for any interleaving of the two",
      async () => {
        const spends = fc.record({
          figure: fc.constantFrom(...FIGURES),
          order: fc.array(fc.boolean(), { minLength: 1, maxLength: 8 }),
        });

        await fc.assert(
          fc.asyncProperty(spends, async ({ figure, order }) => {
            const stores = { own: createStore(), rival: createRivalStore() };
            const request = { accountId: newAccountId(), day: DAY, figure };
            const admitted = { own: 0, rival: 0 };

            for (const isRival of order) {
              const side = isRival ? "rival" : "own";
              const answer = await stores[side].spendOne(request);
              if (answer.kind === "spent") admitted[side] += 1;
            }

            const attempts = {
              own: order.filter((isRival) => !isRival).length,
              rival: order.filter(Boolean).length,
            };
            expect(admitted).toEqual({
              own: Math.min(attempts.own, figure),
              rival: Math.min(attempts.rival, figure),
            });
          }),
          { seed: SEED, numRuns: propertyRuns },
        );
      },
      propertyTimeoutMs,
    );
  });
}
