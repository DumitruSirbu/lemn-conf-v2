import { fc } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DailyAllowanceStoreError } from "../src/daily-allowance-store.js";
import type { AllowanceSpend } from "../src/daily-allowance-store.js";
import { NeonDailyAllowanceStore } from "../src/neon-daily-allowance-store.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  answerQueryWith,
  failQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  coldStartRefusal,
  emptyReply,
  sentStatements,
} from "./support/neon-store-driver-failures.js";
import { rejectionOf } from "./support/rejection-of.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

const ORGANIZATION = parseOrganizationId(3);
const ACCOUNT_ID = "A".repeat(21);
const DAY = "2025-03-10";
const FIGURE = 3;
const FIRST_KEPT_DAY = "2025-02-03";
const SPEND = { accountId: ACCOUNT_ID, day: DAY, figure: FIGURE };
const DAY_OF_ACCOUNT = { accountId: ACCOUNT_ID, day: DAY };
const FIRST_BACKOFF_MS = 500;

function newStore(): NeonDailyAllowanceStore {
  return new NeonDailyAllowanceStore(
    openScopedExecutor(ORGANIZATION, WELL_FORMED_UNREACHABLE_VALUE),
  );
}

beforeEach(resetQueryDriver);

afterEach(() => {
  vi.useRealTimers();
});

describe("NeonDailyAllowanceStore.spendOne", () => {
  it("sends one statement under the store's organization, naming ReadCommitted", async () => {
    answerQueryWith([{ used: 1 }]);

    await newStore().spendOne(SPEND);

    expect(sentStatements()).toHaveLength(1);
    expect(sentStatements()[0]?.text).toContain("daily_allowance_usage");
    expect(sentStatements()[0]?.values[0]).toBe(ORGANIZATION);
    expect(queryDriver.transactions[0]?.options).toEqual({
      isolationLevel: "ReadCommitted",
    });
  });

  it("answers spent with the count the statement returned", async () => {
    answerQueryWith([{ used: 2 }]);

    expect(await newStore().spendOne(SPEND)).toEqual({
      kind: "spent",
      usedToday: 2,
    });
  });

  it("answers refused when the statement returns no row", async () => {
    answerQueryWith([]);

    expect(await newStore().spendOne(SPEND)).toEqual({ kind: "refused" });
  });

  it.each([
    ["two rows", [{ used: 1 }, { used: 2 }]],
    ["a count of 0", [{ used: 0 }]],
    ["a count above the figure", [{ used: FIGURE + 1 }]],
    ["a count that is text", [{ used: "1" }]],
    ["a fractional count", [{ used: 1.5 }]],
    ["a count that is null", [{ used: null }]],
    ["a row without the count", [{}]],
    ["a row that is null", [null]],
    ["a reply that is not a list of rows", { rows: [] }],
  ])("rejects with the typed error on %s", async (_label, reply) => {
    answerQueryWith(reply);

    const error = await rejectionOf(newStore().spendOne(SPEND));

    expect(error).toBeInstanceOf(DailyAllowanceStoreError);
    expect((error as DailyAllowanceStoreError).operation).toBe(
      "spend an allowance",
    );
  });

  it("refuses invalid input before any statement is sent", async () => {
    const store = newStore();
    const invalid = [
      { ...SPEND, accountId: "short" },
      { ...SPEND, day: "2025-02-29" },
      { ...SPEND, day: "2025-1-01" },
      { ...SPEND, figure: -1 },
      { ...SPEND, figure: 1.5 },
      { ...SPEND, figure: 2_147_483_648 },
    ];

    for (const request of invalid) {
      await expect(store.spendOne(request)).rejects.toThrow(/Refusing/);
    }

    expect(queryDriver.transactions).toHaveLength(0);
  });

  it("does not repeat a spend after an empty reply, which may follow a spend that landed", async () => {
    failQueryWith(emptyReply());
    answerQueryWith([{ used: 2 }]);

    const error = await rejectionOf(newStore().spendOne(SPEND));

    expect(error).toBeInstanceOf(DailyAllowanceStoreError);
    expect(sentStatements()).toHaveLength(1);
    expect((error as Error).cause).toEqual({ name: "SyntaxError" });
  });

  it("repeats a spend the proxy refused for a suspended compute, so the first request after a sleep is not refused", async () => {
    vi.useFakeTimers();
    failQueryWith(coldStartRefusal());
    answerQueryWith([{ used: 1 }]);

    const pending = newStore().spendOne(SPEND);
    await vi.advanceTimersByTimeAsync(FIRST_BACKOFF_MS);

    expect(await pending).toEqual({ kind: "spent", usedToday: 1 });
    expect(sentStatements()).toHaveLength(2);
  });

  it("sends the values it validated on a repeat and judges the reply by the figure it validated, whatever the caller changes during the wait", async () => {
    vi.useFakeTimers();
    failQueryWith(coldStartRefusal());
    answerQueryWith([{ used: FIGURE }]);
    const request = { ...SPEND };

    const pending = newStore().spendOne(request);
    request.accountId = "not an account id";
    request.day = "2025-02-30";
    request.figure = 1;
    await vi.advanceTimersByTimeAsync(FIRST_BACKOFF_MS);

    expect(await pending).toEqual({ kind: "spent", usedToday: FIGURE });
    expect(sentStatements()).toHaveLength(2);
    expect(sentStatements()[1]?.values).toEqual(sentStatements()[0]?.values);
    expect(sentStatements()[1]?.values).toEqual(
      expect.arrayContaining([ACCOUNT_ID, DAY, FIGURE]),
    );
  });
});

describe("NeonDailyAllowanceStore.usedOn", () => {
  it("answers the stored count", async () => {
    answerQueryWith([{ used: 2 }]);

    expect(await newStore().usedOn(DAY_OF_ACCOUNT)).toBe(2);
    expect(sentStatements()[0]?.values).toEqual([
      ORGANIZATION,
      ACCOUNT_ID,
      DAY,
    ]);
  });

  it("answers 0 for a day with no row, never undefined", async () => {
    answerQueryWith([]);

    expect(await newStore().usedOn(DAY_OF_ACCOUNT)).toBe(0);
  });

  it("does not hold a stored count to a figure, which may have been lowered since", async () => {
    answerQueryWith([{ used: 9 }]);

    expect(await newStore().usedOn(DAY_OF_ACCOUNT)).toBe(9);
  });

  it.each([
    ["two rows", [{ used: 1 }, { used: 1 }]],
    ["a count of 0", [{ used: 0 }]],
    ["a count that is text", [{ used: "1" }]],
    ["a fractional count", [{ used: 1.5 }]],
  ])("rejects with the typed error on %s", async (_label, reply) => {
    answerQueryWith(reply);

    const error = await rejectionOf(newStore().usedOn(DAY_OF_ACCOUNT));

    expect(error).toBeInstanceOf(DailyAllowanceStoreError);
    expect((error as DailyAllowanceStoreError).operation).toBe(
      "read the day's use",
    );
  });

  it("repeats a read after an empty reply, with no isolation level named", async () => {
    vi.useFakeTimers();
    failQueryWith(emptyReply());
    answerQueryWith([{ used: 1 }]);

    const pending = newStore().usedOn(DAY_OF_ACCOUNT);
    await vi.advanceTimersByTimeAsync(FIRST_BACKOFF_MS);

    expect(await pending).toBe(1);
    expect(sentStatements()).toHaveLength(2);
    expect(queryDriver.transactions[0]?.options).toBeUndefined();
  });

  it("sends the values it validated on a repeat, whatever the caller changes during the wait", async () => {
    vi.useFakeTimers();
    failQueryWith(emptyReply());
    answerQueryWith([{ used: 1 }]);
    const request = { ...DAY_OF_ACCOUNT };

    const pending = newStore().usedOn(request);
    request.accountId = "not an account id";
    request.day = "2025-02-30";
    await vi.advanceTimersByTimeAsync(FIRST_BACKOFF_MS);

    expect(await pending).toBe(1);
    expect(sentStatements()[1]?.values).toEqual(sentStatements()[0]?.values);
    expect(sentStatements()[1]?.values).toEqual(
      expect.arrayContaining([ACCOUNT_ID, DAY]),
    );
  });

  it("refuses invalid input before any statement is sent", async () => {
    await expect(
      newStore().usedOn({ accountId: ACCOUNT_ID, day: "20250310" }),
    ).rejects.toThrow(/Refusing/);

    expect(queryDriver.transactions).toHaveLength(0);
  });
});

describe("NeonDailyAllowanceStore.pruneDaysBefore", () => {
  it("answers the count the statement reports and binds the first kept day as text", async () => {
    answerQueryWith([{ removed: 4 }]);

    const removed = await newStore().pruneDaysBefore(FIRST_KEPT_DAY);

    expect(removed).toBe(4);
    expect(sentStatements()[0]?.values).toEqual([ORGANIZATION, FIRST_KEPT_DAY]);
  });

  it("repeats a prune after an empty reply, because a delete run twice ends the same", async () => {
    vi.useFakeTimers();
    failQueryWith(emptyReply());
    answerQueryWith([{ removed: 2 }]);

    const pending = newStore().pruneDaysBefore(FIRST_KEPT_DAY);
    await vi.advanceTimersByTimeAsync(FIRST_BACKOFF_MS);

    expect(await pending).toBe(2);
    expect(sentStatements()).toHaveLength(2);
  });

  it.each([
    ["a count that is text", [{ removed: "many" }]],
    ["a negative count", [{ removed: -1 }]],
    ["no row", []],
    ["a row that is null", [null]],
  ])("rejects with the typed error on %s", async (_label, reply) => {
    answerQueryWith(reply);

    const error = await rejectionOf(newStore().pruneDaysBefore(FIRST_KEPT_DAY));

    expect(error).toBeInstanceOf(DailyAllowanceStoreError);
    expect((error as DailyAllowanceStoreError).operation).toBe(
      "prune ended days",
    );
  });

  it("refuses a day that is not a date before any statement is sent", async () => {
    await expect(newStore().pruneDaysBefore("2025-02-30")).rejects.toThrow(
      /Refusing/,
    );

    expect(queryDriver.transactions).toHaveLength(0);
  });
});

/**
 * A table of one row and the replies a driver gives it: each send either lands (the row is judged and counted, as the
 * statement does) or does not, and its reply is either delivered or lost.
 */
class LossyAllowanceTable {
  used = 0;
  sends = 0;

  constructor(private readonly figure: number) {}

  /** Queues one send's reply: the statement ran as `lands` says, and the reply came back as `reply` says. */
  queueSend(lands: boolean, reply: "delivered" | "empty" | "cold-start"): void {
    queryDriver.replies.push(() => {
      this.sends += 1;
      const rows = lands ? this.applyStatement() : [];
      if (reply === "empty") return Promise.reject(emptyReply());
      if (reply === "cold-start") return Promise.reject(coldStartRefusal());
      return Promise.resolve(rows);
    });
  }

  private applyStatement(): { used: number }[] {
    if (this.figure < 1 || this.used >= this.figure) return [];
    this.used += 1;
    return [{ used: this.used }];
  }
}

type LostReplyScript =
  | "answered"
  | "empty-reply-after-it-landed"
  | "cold-start-before-it-landed-then-answered"
  | "cold-start-after-it-landed-then-answered";

function queueScript(
  table: LossyAllowanceTable,
  script: LostReplyScript,
): void {
  switch (script) {
    case "answered":
      table.queueSend(true, "delivered");
      break;
    case "empty-reply-after-it-landed":
      table.queueSend(true, "empty");
      break;
    case "cold-start-before-it-landed-then-answered":
      table.queueSend(false, "cold-start");
      table.queueSend(true, "delivered");
      break;
    case "cold-start-after-it-landed-then-answered":
      table.queueSend(true, "cold-start");
      table.queueSend(true, "delivered");
      break;
  }
}

const LONGER_THAN_EVERY_BACKOFF_MS = 5_000;
const LOST_REPLY_SEED = 20261225;
const LOST_REPLY_RUNS = 200;

async function spendThroughLostReplies(
  figure: number,
  scripts: readonly LostReplyScript[],
): Promise<{ table: LossyAllowanceTable; answers: AllowanceSpend[] }> {
  resetQueryDriver();
  vi.useFakeTimers();
  const table = new LossyAllowanceTable(figure);
  const answers: AllowanceSpend[] = [];
  for (const script of scripts) {
    queueScript(table, script);
    const pending = newStore()
      .spendOne({ ...SPEND, figure })
      .catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(LONGER_THAN_EVERY_BACKOFF_MS);
    const outcome = await pending;
    if (!(outcome instanceof DailyAllowanceStoreError)) {
      answers.push(outcome as AllowanceSpend);
    }
  }
  vi.useRealTimers();
  return { table, answers };
}

describe("NeonDailyAllowanceStore.spendOne over lost replies", () => {
  const scripts = fc.array(
    fc.constantFrom<LostReplyScript>(
      "answered",
      "empty-reply-after-it-landed",
      "cold-start-before-it-landed-then-answered",
      "cold-start-after-it-landed-then-answered",
    ),
    { minLength: 1, maxLength: 8 },
  );

  it("never counts low and never beyond the figure: answered spends <= stored count <= sends, and <= the figure", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 4 }),
        scripts,
        async (figure, run) => {
          const { table, answers } = await spendThroughLostReplies(figure, run);

          const answeredSpends = answers.filter(
            (answer) => answer.kind === "spent",
          ).length;
          expect(answeredSpends).toBeLessThanOrEqual(table.used);
          expect(table.used).toBeLessThanOrEqual(table.sends);
          expect(table.used).toBeLessThanOrEqual(figure);
          expect(queryDriver.transactions).toHaveLength(table.sends);
        },
      ),
      { seed: LOST_REPLY_SEED, numRuns: LOST_REPLY_RUNS },
    );
  });

  it("costs the account its day at figure 1 when a spend landed and its reply was lost, and never admits another", async () => {
    const { table, answers } = await spendThroughLostReplies(1, [
      "empty-reply-after-it-landed",
      "answered",
    ]);

    expect(answers).toEqual([{ kind: "refused" }]);
    expect(table.used).toBe(1);
  });
});
