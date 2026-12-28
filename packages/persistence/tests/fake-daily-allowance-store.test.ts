import {
  allowanceDayOf,
  canUse,
  freeConsumerEntitlements,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { requireAllowanceDay } from "../src/daily-allowance-store.js";
import {
  FakeDailyAllowanceStore,
  FakeDailyAllowanceTables,
} from "../src/fake-daily-allowance-store.js";
import { generateAccountId } from "../src/generate-account-id.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./support/fake-organizations.js";
import { describeDailyAllowanceStoreContract } from "./support/daily-allowance-store-contract.js";

const PROPERTY_RUNS = 100;
const DAY = "2001-03-10";
const LARGEST_FIGURE_UNDER_PARITY = 5;

describe("FakeDailyAllowanceStore", () => {
  const tables = new FakeDailyAllowanceTables();

  describeDailyAllowanceStoreContract({
    createStore: () => new FakeDailyAllowanceStore(FAKE_ORGANIZATION_A, tables),
    createRivalStore: () =>
      new FakeDailyAllowanceStore(FAKE_ORGANIZATION_B, tables),
    newAccountId: generateAccountId,
    propertyRuns: PROPERTY_RUNS,
  });

  describe("beyond the contract the Neon store can only meet at least", () => {
    it("prunes exactly this organization's ended days and reports how many", async () => {
      const shared = new FakeDailyAllowanceTables();
      const own = new FakeDailyAllowanceStore(FAKE_ORGANIZATION_A, shared);
      const rival = new FakeDailyAllowanceStore(FAKE_ORGANIZATION_B, shared);
      const accountId = generateAccountId();
      for (const day of ["2001-03-08", "2001-03-09", DAY]) {
        await own.spendOne({ accountId, day, figure: 1 });
      }
      await rival.spendOne({ accountId, day: "2001-03-08", figure: 1 });

      const removed = await own.pruneDaysBefore(DAY);
      const removedAgain = await own.pruneDaysBefore(DAY);

      expect([removed, removedAgain]).toEqual([2, 0]);
      expect(await rival.usedOn({ accountId, day: "2001-03-08" })).toBe(1);
    });
  });

  describe("input it refuses", () => {
    it("writes no row for any refused spend", async () => {
      const shared = new FakeDailyAllowanceTables();
      const store = new FakeDailyAllowanceStore(FAKE_ORGANIZATION_A, shared);
      const accountId = generateAccountId();
      const refused = [
        { accountId: "short", day: DAY, figure: 1 },
        { accountId, day: "2025-02-29", figure: 1 },
        { accountId, day: DAY, figure: -1 },
        { accountId, day: DAY, figure: 2_147_483_648 },
      ];

      for (const request of refused) {
        await expect(store.spendOne(request)).rejects.toThrow(/Refusing/);
      }

      expect(shared.rowsByKey.size).toBe(0);
    });
  });

  describe("against the domain's rule", () => {
    async function fakeAdmits(usedToday: number, figure: number) {
      const store = new FakeDailyAllowanceStore(FAKE_ORGANIZATION_A);
      const request = { accountId: generateAccountId(), day: DAY };
      // A count above the figure is reached under a larger figure, as when the configured figure is lowered mid-day.
      for (let spend = 0; spend < usedToday; spend += 1) {
        await store.spendOne({ ...request, figure: usedToday });
      }
      const answer = await store.spendOne({ ...request, figure });
      return answer.kind === "spent";
    }

    const cases = Array.from(
      { length: LARGEST_FIGURE_UNDER_PARITY + 1 },
      (_unused, figure) => figure,
    ).flatMap((figure) =>
      Array.from({ length: figure + 2 }, (_unused, usedToday) => ({
        figure,
        usedToday,
      })),
    );

    it("admits a spend exactly when canUse says the day has room, for every count from 0 to the figure plus 1 at figures 0 to 5", async () => {
      expect(cases).toHaveLength(27);

      for (const { figure, usedToday } of cases) {
        const domainAnswer = canUse(freeConsumerEntitlements(figure), {
          kind: "new-kitchen",
          usedToday,
        });

        expect({
          figure,
          usedToday,
          admitted: await fakeAdmits(usedToday, figure),
        }).toEqual({
          figure,
          usedToday,
          admitted: domainAnswer,
        });
      }
    });
  });

  describe("the day the domain names", () => {
    it.each([
      ["the epoch", 0],
      [
        "the last millisecond of a day",
        Date.UTC(2026, 11, 25, 23, 59, 59, 999),
      ],
      ["the first millisecond of a leap day", Date.UTC(2024, 1, 29)],
    ])("is accepted by requireAllowanceDay for %s", (_label, epochMs) => {
      expect(() => {
        requireAllowanceDay(allowanceDayOf(epochMs), "spend an allowance");
      }).not.toThrow();
    });
  });
});
