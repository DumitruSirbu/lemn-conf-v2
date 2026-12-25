import { inspect } from "node:util";

import { NeonDbError } from "@neondatabase/serverless";
import { fc } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DailyAllowanceStoreError,
  requireAllowanceDay,
  requireAllowanceFigure,
} from "../src/daily-allowance-store.js";
import type {
  AllowanceSpend,
  DailyAllowanceStore,
} from "../src/daily-allowance-store.js";
import {
  FakeDailyAllowanceStore,
  FakeDailyAllowanceTables,
} from "../src/fake-daily-allowance-store.js";
import {
  jobFailureCauseOf,
  openJobScopedExecutor,
} from "../src/job-scoped-executor.js";
import { NeonDailyAllowanceStore } from "../src/neon-daily-allowance-store.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  WELL_FORMED_UNREACHABLE_VALUE,
  FAKE_HOST,
  FAKE_PASSWORD,
} from "./support/leaked-connection-markers.js";
import {
  answerQueryWith,
  answerTransactionWith,
  failQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import { coldStartRefusal } from "./support/neon-store-driver-failures.js";
import { rejectionOf } from "./support/rejection-of.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * M21 W3 S1a, adversarial. The existing tests pin each statement's text, each reply shape and each repeat policy one at
 * a time. This file adds what they do not: the fake and the Neon store held to the SQL's own semantics over swept
 * sequences (a model written from the pinned statement text, so it is reasoning and not a Postgres run), the real job
 * chain (`openJobScopedExecutor` over the store), what a caller sees after a repeated spend that had landed, the
 * validators swept against an independent calendar, and what an error holds after a failure that echoes the request.
 */
const SEED = 20_261_225;
const FIRST_BACKOFF_MS = 500;
const LONGER_THAN_EVERY_BACKOFF_MS = 60_000;
const ORGANIZATIONS = [parseOrganizationId(3), parseOrganizationId(4)] as const;
const ACCOUNTS = ["a".repeat(21), "b".repeat(21)] as const;
const DAYS = [
  "2025-03-08",
  "2025-03-09",
  "2025-03-10",
  "2025-03-11",
  "2025-03-12",
] as const;
const CUTOFFS = [...DAYS, "2025-03-13"] as const;
const ACCOUNT_ID = ACCOUNTS[0];
const DAY = DAYS[2];

beforeEach(resetQueryDriver);

afterEach(() => {
  vi.useRealTimers();
});

function neonStoreOf(organization: OrganizationId): NeonDailyAllowanceStore {
  return new NeonDailyAllowanceStore(
    openScopedExecutor(organization, WELL_FORMED_UNREACHABLE_VALUE),
  );
}

/** The rows of the statement after the context statement of the last transaction the mocked driver was handed. */
function lastStatement() {
  const statement = queryDriver.transactions.at(-1)?.statements[1];
  if (statement === undefined) throw new Error("no statement was sent");
  return statement;
}

const SPEND_ARMS =
  "?::date, 1 where ?::int >= 1 on conflict (organization_id, account_id, day) " +
  "do update set used = allowance.used + 1 where allowance.used < ?::int and allowance.organization_id = excluded.organization_id";
const READ_PREDICATE =
  "where organization_id = ?::bigint and account_id = ?::text and day = ?::date";
const PRUNE_PREDICATE =
  "where organization_id = ?::bigint and day < ?::date returning 1";

/**
 * The table as the pinned statements define it, from the text of `daily-allowance-statements.ts` alone: the insert arm
 * (`select ... where figure >= 1`) runs only when there is no conflicting row; the update arm (`do update ... where
 * used < figure`) runs only on one; a statement whose arm does not run returns no row and writes nothing.
 */
class StatementSemantics {
  readonly usedByKey = new Map<string, number>();
  readonly prunedKeys = new Set<string>();

  static keyOf(organization: unknown, account: unknown, day: unknown): string {
    return JSON.stringify([organization, account, day]);
  }

  run(
    text: string,
    values: readonly unknown[],
  ): { used: number }[] | { removed: number }[] {
    const normalised = text.replace(/\s+/g, " ");
    if (normalised.includes("insert into daily_allowance_usage")) {
      this.requireText(normalised, SPEND_ARMS);
      return this.spend(values);
    }
    if (normalised.includes("select used from daily_allowance_usage")) {
      this.requireText(normalised, READ_PREDICATE);
      const [organization, account, day] = values;
      const used = this.usedByKey.get(
        StatementSemantics.keyOf(organization, account, day),
      );
      return used === undefined ? [] : [{ used }];
    }
    if (normalised.includes("delete from daily_allowance_usage")) {
      this.requireText(normalised, PRUNE_PREDICATE);
      return this.prune(values);
    }
    throw new Error(`a statement the model does not know: ${text}`);
  }

  /** The model reads the statement's values by position and its arms from this text, so it refuses a statement whose
   *  text no longer says what it models: a changed guard must not leave it answering as the old one. */
  private requireText(normalised: string, required: string): void {
    if (!normalised.includes(required)) {
      throw new Error(`the statement no longer says: ${required}`);
    }
  }

  private spend(values: readonly unknown[]): { used: number }[] {
    const [organization, account, day, insertFigure, updateFigure] = values;
    const key = StatementSemantics.keyOf(organization, account, day);
    const existing = this.usedByKey.get(key);
    if (existing === undefined) {
      if (typeof insertFigure !== "number" || insertFigure < 1) return [];
      this.usedByKey.set(key, 1);
      return [{ used: 1 }];
    }
    if (typeof insertFigure !== "number" || insertFigure < 1) return [];
    if (typeof updateFigure !== "number" || existing >= updateFigure) return [];
    this.usedByKey.set(key, existing + 1);
    return [{ used: existing + 1 }];
  }

  private prune(values: readonly unknown[]): { removed: number }[] {
    const [organization, firstKeptDay] = values;
    const gone = [...this.usedByKey.keys()].filter((key) => {
      const [rowOrganization, , rowDay] = JSON.parse(key) as [
        unknown,
        unknown,
        string,
      ];
      return rowOrganization === organization && rowDay < String(firstKeptDay);
    });
    for (const key of gone) {
      this.usedByKey.delete(key);
      this.prunedKeys.add(key);
    }
    return [{ removed: gone.length }];
  }
}

/** Plays every reply of the mocked driver by running the statement it was just handed against `semantics`. */
function answerFrom(semantics: StatementSemantics): void {
  queryDriver.replies.push(() => {
    const { text, values } = lastStatement();
    return Promise.resolve(semantics.run(text, values));
  });
}

type Operation =
  | {
      kind: "spend";
      organization: 0 | 1;
      account: 0 | 1;
      day: number;
      figure: number;
    }
  | { kind: "used"; organization: 0 | 1; account: 0 | 1; day: number }
  | { kind: "prune"; organization: 0 | 1; cutoff: number };

const organizationIndex = fc.constantFrom<0 | 1>(0, 1);
const accountIndex = fc.constantFrom<0 | 1>(0, 1);
const operations: fc.Arbitrary<Operation> = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.record({
      kind: fc.constant("spend" as const),
      organization: organizationIndex,
      account: accountIndex,
      day: fc.nat(1),
      figure: fc.constantFrom(0, 1, 2, 3, 3, 4, 4, 4),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("used" as const),
      organization: organizationIndex,
      account: accountIndex,
      day: fc.nat(1),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("prune" as const),
      organization: organizationIndex,
      cutoff: fc.nat(CUTOFFS.length - 1),
    }),
  },
);

type Answer = AllowanceSpend | number;

async function applyTo(
  store: DailyAllowanceStore,
  operation: Operation,
): Promise<Answer> {
  const account = ACCOUNTS[operation.kind === "prune" ? 0 : operation.account];
  switch (operation.kind) {
    case "spend":
      return store.spendOne({
        accountId: account,
        day: DAYS[operation.day] ?? DAY,
        figure: operation.figure,
      });
    case "used":
      return store.usedOn({
        accountId: account,
        day: DAYS[operation.day] ?? DAY,
      });
    case "prune":
      return store.pruneDaysBefore(CUTOFFS[operation.cutoff] ?? DAY);
  }
}

describe("the fake and the Neon store, held to the statements' own semantics over swept sequences", () => {
  /** How often the sweep reached each arm that decides between the fake's rule and the statement's. */
  const reached = {
    figureZeroOnAnExistingRow: 0,
    figureZeroOnADayWithNoRow: 0,
    figureLoweredBelowTheStoredCount: 0,
    refusedAtTheFigure: 0,
    admittedAfterAFigureRaised: 0,
    admittedOnAPrunedDay: 0,
    sameAccountAndDayInBothOrganizations: 0,
  };

  it("answers every spend, read and prune alike on the fake and on the Neon store held to a model of the statements (not Postgres), whatever the figure did between two spends and whichever organization asks", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(operations, { minLength: 1, maxLength: 30 }),
        async (sequence) => {
          resetQueryDriver();
          const semantics = new StatementSemantics();
          const fakeTables = new FakeDailyAllowanceTables();
          const fakes = ORGANIZATIONS.map(
            (organization) =>
              new FakeDailyAllowanceStore(organization, fakeTables),
          );
          const neons = ORGANIZATIONS.map((organization) =>
            neonStoreOf(organization),
          );
          const lastRefusedFigure = new Map<string, number>();
          const fromFake: Answer[] = [];
          const fromNeon: Answer[] = [];

          for (const operation of sequence) {
            const organization = ORGANIZATIONS[operation.organization];
            if (operation.kind === "spend") {
              const key = StatementSemantics.keyOf(
                organization,
                ACCOUNTS[operation.account],
                DAYS[operation.day],
              );
              const before = semantics.usedByKey.get(key);
              if (operation.figure === 0) {
                reached[
                  before === undefined
                    ? "figureZeroOnADayWithNoRow"
                    : "figureZeroOnAnExistingRow"
                ] += 1;
              }
              if (
                before !== undefined &&
                operation.figure >= 1 &&
                operation.figure < before
              ) {
                reached.figureLoweredBelowTheStoredCount += 1;
              }
              if (
                before !== undefined &&
                operation.figure >= 1 &&
                before === operation.figure
              ) {
                reached.refusedAtTheFigure += 1;
                lastRefusedFigure.set(key, operation.figure);
              }
              const raisedFrom = lastRefusedFigure.get(key);
              if (
                raisedFrom !== undefined &&
                operation.figure > raisedFrom &&
                before !== undefined &&
                before < operation.figure
              ) {
                reached.admittedAfterAFigureRaised += 1;
                lastRefusedFigure.delete(key);
              }
              if (
                before === undefined &&
                operation.figure >= 1 &&
                semantics.prunedKeys.has(key)
              ) {
                reached.admittedOnAPrunedDay += 1;
              }
              const rivalKey = StatementSemantics.keyOf(
                ORGANIZATIONS[operation.organization === 0 ? 1 : 0],
                ACCOUNTS[operation.account],
                DAYS[operation.day],
              );
              if (semantics.usedByKey.has(rivalKey))
                reached.sameAccountAndDayInBothOrganizations += 1;
            }
            fromFake.push(
              await applyTo(
                fakes[operation.organization] as DailyAllowanceStore,
                operation,
              ),
            );
            answerFrom(semantics);
            fromNeon.push(
              await applyTo(
                neons[operation.organization] as DailyAllowanceStore,
                operation,
              ),
            );
          }

          expect(fromNeon).toEqual(fromFake);
        },
      ),
      { seed: SEED, numRuns: 4000 },
    );

    // The sweep is green by never getting somewhere unless every arm was reached: a floor for each.
    for (const [arm, times] of Object.entries(reached)) {
      expect({ arm, enough: times >= 20 }).toEqual({ arm, enough: true });
    }
  });
});

describe("replies of odd shapes that are not in the existing table", () => {
  it.each([
    ["a bigint count", [{ used: 1n }]],
    ["an infinite count", [{ used: Number.POSITIVE_INFINITY }]],
    ["a boolean count", [{ used: true }]],
    ["a row of the wrong column", [{ removed: 1 }]],
    ["a count and an extra row of nothing", [{ used: 1 }, {}]],
  ])(
    "rejects a spend answered with %s, as no trustworthy count",
    async (_label, reply) => {
      answerQueryWith(reply);

      const error = await rejectionOf(
        neonStoreOf(ORGANIZATIONS[0]).spendOne({
          accountId: ACCOUNT_ID,
          day: DAY,
          figure: 3,
        }),
      );

      expect(error).toBeInstanceOf(DailyAllowanceStoreError);
    },
  );

  it.each([
    ["a bigint count", [{ used: 1n }]],
    ["a negative count", [{ used: -1 }]],
    ["an infinite count", [{ used: Number.POSITIVE_INFINITY }]],
    ["no column", [{}]],
  ])("rejects a read answered with %s", async (_label, reply) => {
    answerQueryWith(reply);

    const error = await rejectionOf(
      neonStoreOf(ORGANIZATIONS[0]).usedOn({ accountId: ACCOUNT_ID, day: DAY }),
    );

    expect(error).toBeInstanceOf(DailyAllowanceStoreError);
  });

  it.each([
    ["a bigint count", [{ removed: 4n }]],
    ["a count that is text", [{ removed: "4" }]],
    ["two rows", [{ removed: 1 }, { removed: 2 }]],
    ["an infinite count", [{ removed: Number.POSITIVE_INFINITY }]],
    ["the spend's column", [{ used: 4 }]],
  ])("rejects a prune answered with %s", async (_label, reply) => {
    answerQueryWith(reply);

    const error = await rejectionOf(
      neonStoreOf(ORGANIZATIONS[0]).pruneDaysBefore(DAY),
    );

    expect(error).toBeInstanceOf(DailyAllowanceStoreError);
  });
});

describe("what a caller sees after a spend that was sent twice and had landed the first time (accepted risk R4, pinned)", () => {
  async function spendAfterALandedColdStart(
    figure: number,
  ): Promise<{ answer: AllowanceSpend; stored: number }> {
    vi.useFakeTimers();
    const semantics = new StatementSemantics();
    queryDriver.replies.push(() => {
      const { text, values } = lastStatement();
      semantics.run(text, values);
      return Promise.reject(coldStartRefusal());
    });
    answerFrom(semantics);

    const pending = neonStoreOf(ORGANIZATIONS[0]).spendOne({
      accountId: ACCOUNT_ID,
      day: DAY,
      figure,
    });
    await vi.advanceTimersByTimeAsync(FIRST_BACKOFF_MS);
    const answer = await pending;

    const key = StatementSemantics.keyOf(ORGANIZATIONS[0], ACCOUNT_ID, DAY);
    return { answer, stored: semantics.usedByKey.get(key) ?? 0 };
  }

  it("is a plain refusal, with no error and the day's one spend already stored, at figure 1: the account loses its day", async () => {
    const { answer, stored } = await spendAfterALandedColdStart(1);

    expect(answer).toEqual({ kind: "refused" });
    expect(stored).toBe(1);
    expect(queryDriver.transactions).toHaveLength(2);
  });

  it("counts the one spend twice, answering 2 for a first spend, at figure 3: high, never low", async () => {
    const { answer, stored } = await spendAfterALandedColdStart(3);

    expect(answer).toEqual({ kind: "spent", usedToday: 2 });
    expect(stored).toBe(2);
  });
});

describe("the real job chain under the store: openJobScopedExecutor, the guard, the echo, the executor", () => {
  const ORGANIZATION = ORGANIZATIONS[0];

  function storeOverJobExecutor(): NeonDailyAllowanceStore {
    return new NeonDailyAllowanceStore(
      openJobScopedExecutor(ORGANIZATION, WELL_FORMED_UNREACHABLE_VALUE),
    );
  }

  /** What the driver gives back for context, guard, echo and then the store's own statement. */
  function replyWithEcho(echoedOrganization: string, rows: unknown): void {
    answerTransactionWith([
      [],
      [{ context_guard: 1 }],
      [{ organization_id: echoedOrganization }],
      rows,
    ]);
  }

  it("hands the count through once the guard and the echo are stripped, with the statement behind them", async () => {
    replyWithEcho("3", [{ removed: 4 }]);

    const removed = await storeOverJobExecutor().pruneDaysBefore("2025-02-03");

    expect(removed).toBe(4);
    const [context, guard, echo, statement] =
      queryDriver.transactions[0]?.statements ?? [];
    expect(context?.text).toContain("set_config('app.org_id'");
    expect(guard?.text).toContain("context_guard");
    expect(echo?.text).toContain(
      "current_setting('app.org_id', true) as organization_id",
    );
    expect(statement?.text).toContain("delete from daily_allowance_usage");
    expect(statement?.values).toEqual([ORGANIZATION, "2025-02-03"]);
  });

  it("names a wrong echo a context mismatch the route can read, sends it once, and then sends nothing more at all", async () => {
    replyWithEcho("4", [{ removed: 4 }]);
    const store = storeOverJobExecutor();

    const first = await rejectionOf(store.pruneDaysBefore("2025-02-03"));
    const second = await rejectionOf(store.pruneDaysBefore("2025-02-03"));
    const spend = await rejectionOf(
      store.spendOne({ accountId: ACCOUNT_ID, day: DAY, figure: 3 }),
    );

    for (const failure of [first, second, spend]) {
      expect(failure).toBeInstanceOf(DailyAllowanceStoreError);
      expect(jobFailureCauseOf(failure)).toBe("context-mismatch");
    }
    expect(queryDriver.transactions).toHaveLength(1);
  });

  it("names the guard's own refusal a context mismatch, and does not repeat it as a transient failure", async () => {
    failQueryWith(
      Object.assign(
        new NeonDbError(
          'invalid input syntax for type integer: "context-mismatch"',
        ),
        {
          code: "22P02",
        },
      ),
    );
    const store = storeOverJobExecutor();

    const failure = await rejectionOf(store.pruneDaysBefore("2025-02-03"));

    expect(jobFailureCauseOf(failure)).toBe("context-mismatch");
    expect(queryDriver.transactions).toHaveLength(1);
  });

  it("does not call an ordinary failure a context mismatch, so the route does not mark it", async () => {
    failQueryWith(
      Object.assign(new Error("permission denied"), { code: "42501" }),
    );

    const failure = await rejectionOf(
      storeOverJobExecutor().pruneDaysBefore("2025-02-03"),
    );

    expect(failure).toBeInstanceOf(DailyAllowanceStoreError);
    expect(jobFailureCauseOf(failure)).toBeUndefined();
  });

  it("answers an echo that is right but a reply that is short as no trustworthy answer, not as a count", async () => {
    answerTransactionWith([
      [],
      [{ context_guard: 1 }],
      [{ organization_id: "3" }],
    ]);

    const failure = await rejectionOf(
      storeOverJobExecutor().pruneDaysBefore("2025-02-03"),
    );

    expect(failure).toBeInstanceOf(DailyAllowanceStoreError);
  });
});

describe("what a failure that echoes the request leaves on the store's error", () => {
  const SECRET_DETAIL = `Failing row contains (3, ${ACCOUNT_ID}, ${DAY}, 1) ${FAKE_PASSWORD} https://${FAKE_HOST}`;
  const SHOWS_THE_REQUEST: readonly (readonly [string, unknown, object])[] = [
    [
      "a check violation with the failing row in its detail",
      Object.assign(
        new NeonDbError(`new row violates check constraint: ${SECRET_DETAIL}`),
        {
          code: "23514",
          constraint: "daily_allowance_usage_account_id_shape",
          detail: SECRET_DETAIL,
          hint: SECRET_DETAIL,
          where: SECRET_DETAIL,
          table: "daily_allowance_usage",
          column: "account_id",
        },
      ),
      {
        name: "NeonDbError",
        code: "23514",
        constraint: "daily_allowance_usage_account_id_shape",
      },
    ],
    [
      "an error named after the request",
      Object.assign(new Error(SECRET_DETAIL), {
        name: `Error ${SECRET_DETAIL}`,
      }),
      { name: "UnknownError" },
    ],
    [
      "an error whose code is the request",
      Object.assign(new Error("x"), { code: SECRET_DETAIL }),
      { name: "Error" },
    ],
    ["a thrown string holding the request", SECRET_DETAIL, { name: "string" }],
    [
      "a thrown object holding the request",
      { message: SECRET_DETAIL, toString: () => SECRET_DETAIL },
      { name: "object" },
    ],
    ["a thrown null", null, { name: "object" }],
  ];

  const operations: readonly (readonly [
    string,
    (store: NeonDailyAllowanceStore) => Promise<unknown>,
  ])[] = [
    [
      "spendOne",
      (store) => store.spendOne({ accountId: ACCOUNT_ID, day: DAY, figure: 3 }),
    ],
    ["usedOn", (store) => store.usedOn({ accountId: ACCOUNT_ID, day: DAY })],
    ["pruneDaysBefore", (store) => store.pruneDaysBefore(DAY)],
  ];

  async function failureOf(
    operation: (store: NeonDailyAllowanceStore) => Promise<unknown>,
    thrown: unknown,
  ) {
    vi.useFakeTimers();
    for (let attempt = 0; attempt < 8; attempt += 1) failQueryWith(thrown);
    const pending = operation(neonStoreOf(ORGANIZATIONS[0])).catch(
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(LONGER_THAN_EVERY_BACKOFF_MS);
    return pending;
  }

  describe.each(SHOWS_THE_REQUEST)("%s", (_label, thrown, expectedCause) => {
    it.each(operations)(
      "leaves nothing of the request, the day or the password, and a cause of name, code and constraint alone, on %s",
      async (_name, operation) => {
        const error = await failureOf(operation, thrown);

        expect(error).toBeInstanceOf(DailyAllowanceStoreError);
        const everything = [
          inspect(error, { depth: null, showHidden: true }),
          JSON.stringify(error, Object.getOwnPropertyNames(error)),
          String(error),
        ].join("\n");
        for (const marker of [
          ACCOUNT_ID,
          DAY,
          FAKE_PASSWORD,
          FAKE_HOST,
          "Failing row",
        ]) {
          expect(everything).not.toContain(marker);
        }
        expect((error as Error).cause).toEqual(expectedCause);
      },
    );
  });
});

describe("the validators against an independent calendar", () => {
  /** The Gregorian rule, written out: it shares nothing with the `Date` the validator round-trips through. */
  function daysInMonth(year: number, month: number): number {
    const isLeapYear = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    if (month === 2) return isLeapYear ? 29 : 28;
    return [4, 6, 9, 11].includes(month) ? 30 : 31;
  }

  function isRealDay(year: number, month: number, day: number): boolean {
    return (
      year >= 1 &&
      month >= 1 &&
      month <= 12 &&
      day >= 1 &&
      day <= daysInMonth(year, month)
    );
  }

  function written(year: number, month: number, day: number): string {
    return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  function accepts(day: string): boolean {
    try {
      requireAllowanceDay(day, "spend an allowance");
      return true;
    } catch {
      return false;
    }
  }

  const SWEPT_YEARS = [
    ...Array.from({ length: 420 }, (_unused, year) => year),
    ...[
      1580, 1582, 1600, 1700, 1800, 1896, 1900, 1904, 1996, 2000, 2004, 2024,
      2025, 2026, 2096, 2100, 2104,
    ],
    9996,
    9997,
    9998,
    9999,
  ];

  it("accepts exactly the real calendar dates and refuses every month 0 to 13 and day 0 to 32 that is not one, in 440 swept years", () => {
    const wrong: string[] = [];
    let realDays = 0;
    for (const year of SWEPT_YEARS) {
      for (let month = 0; month <= 13; month += 1) {
        for (let day = 0; day <= 32; day += 1) {
          const expected = isRealDay(year, month, day);
          if (expected) realDays += 1;
          const text = written(year, month, day);
          if (accepts(text) !== expected) wrong.push(text);
        }
      }
    }

    expect(wrong).toEqual([]);
    expect(realDays).toBeGreaterThan(150_000);
  });

  it("refuses every string that is not exactly ten ASCII characters of the YYYY-MM-DD shape, whatever it contains", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary", maxLength: 14 }), (text) => {
        if (accepts(text)) {
          expect(text).toMatch(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/);
        }
      }),
      { seed: SEED, numRuns: 2000 },
    );
    for (const lookalike of [
      "２０２５-０１-０１",
      "2025-01-01\n",
      "\n2025-01-01",
      " 2025-01-01",
      "2025-01-01 ",
      "2025-01-01T00:00:00Z",
      "2025\u201001\u201001",
      "+2025-01-01",
      "2025-01-01\u0000",
    ]) {
      expect(accepts(lookalike)).toBe(false);
    }
  });

  it("refuses a non-string day of any kind, including a Date and a String object", () => {
    for (const notAText of [
      new Date(DAY),
      Object(DAY) as string,
      20250310,
      null,
      undefined,
      { toString: () => DAY },
    ]) {
      expect(() => {
        requireAllowanceDay(notAText, "spend an allowance");
      }).toThrow(/Refusing/);
    }
  });

  it("accepts a figure up to the column's largest, which the contract does not try, and refuses the values it does not try either", () => {
    const accepted = [0, 1, 2, 1_000, 2_147_483_646, 2_147_483_647];
    const refused = [
      2 ** 53,
      Number.MAX_SAFE_INTEGER,
      Number.NEGATIVE_INFINITY,
      undefined,
      1n,
      true,
    ];
    for (const figure of accepted) {
      expect(() => {
        requireAllowanceFigure(figure, "spend an allowance");
      }).not.toThrow();
    }
    for (const figure of refused) {
      expect(() => {
        requireAllowanceFigure(figure, "spend an allowance");
      }).toThrow(/Refusing/);
    }
  });
});
