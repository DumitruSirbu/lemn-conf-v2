import {
  grantKeyOf,
  reversalKeyOf,
  spendKeyOf,
} from "@lemnaria/configurator-domain";
import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { spendCreditsStatement } from "../../src/credit-ledger-statements.js";
import type {
  CreditLedgerStore,
  CreditReversalOutcome,
  CreditSpendOutcome,
} from "../../src/credit-ledger-store.js";
import { newTestAccountId } from "./entitlement-test-rows.js";
import { executorOf, storeOf } from "./neon-credit-ledger-subject.js";
import type {
  CreditLedgerDatabase,
  Send,
} from "./neon-credit-ledger-subject.js";
import {
  ownerRowsOf,
  plantCreditBalance,
  plantCreditGrant,
  sentBehindTheLock,
} from "./plant-credit-grant.js";
import type { OwnerAccountRows, PlantedAccount } from "./plant-credit-grant.js";

/** The repetitions W2-3 and W2-4 name. */
const RACE_ROUNDS = 50;
/** The other races, which no criterion sizes. */
const SHORT_RACE_ROUNDS = 10;
const SEED = 20270101;
/** 100 pairs, so 200 operations (W2-6). */
const SWEEP_PAIRS = 100;
const RACE_TIMEOUT_MS = 300_000;
const CASE_TIMEOUT_MS = 90_000;
/** One above the lowest storable balance, so a reversal of 2 passes it (W2-10). */
const NEAR_LOWEST_BALANCE = -Number.MAX_SAFE_INTEGER + 1;

const GRANT = grantKeyOf("mock", "pay_1");
const SPEND = spendKeyOf("mint", "attempt-1");
const OTHER_SPEND = spendKeyOf("copy", "attempt-2");
const REVERSAL = reversalKeyOf("mock", "pay_1");
const STRAY_REVERSAL = reversalKeyOf("mock", "dispute_1");

type Outcome = CreditSpendOutcome | CreditReversalOutcome;

function nameOf(outcome: Outcome): string {
  return outcome.kind === "refused" ? outcome.code : outcome.kind;
}

/** What one round of a race left: the two answers in name order, and the rows the owner reads. */
function summaryOf(outcomes: readonly Outcome[], rows: OwnerAccountRows) {
  return {
    outcomes: outcomes.map(nameOf).sort(),
    balance: rows.balance,
    entries: rows.entries.length,
  };
}

/** Counts the sends, so a case can tell a call that read again from one answered by its first statement. */
function counting(counter: { sends: number }) {
  return (send: Send): Send =>
    (statements, mode) => {
      counter.sends += 1;
      return send(statements, mode);
    };
}

/** The first send reaches the database and commits; its reply is then lost (ADR 0197's S0.7 shape). */
function losingTheFirstReply(counter: { sends: number }) {
  return (send: Send): Send =>
    async (statements, mode) => {
      counter.sends += 1;
      const reply = await send(statements, mode);
      if (counter.sends === 1) {
        throw new SyntaxError("Unexpected end of JSON input");
      }
      return reply;
    };
}

/** The races and refusals of M22 W2 that only a real database can falsify (plan section 12.4). */
export function describeCreditLedgerFalsifiers(
  database: () => CreditLedgerDatabase,
): void {
  const newAccount = (): PlantedAccount => ({
    organizationId: database().organizations.a,
    accountId: newTestAccountId(),
  });

  async function granted(credits: number): Promise<PlantedAccount> {
    const account = newAccount();
    await plantCreditGrant(database().ownerUrl, {
      ...account,
      idempotencyKey: GRANT,
      credits,
    });
    return account;
  }

  const rowsOf = (account: PlantedAccount) =>
    ownerRowsOf(database().ownerUrl, account);

  const spendOf = (
    { accountId }: PlantedAccount,
    change: { idempotencyKey?: string; credits?: number; effectRef?: string },
  ) => ({ accountId, idempotencyKey: SPEND, credits: 1, ...change });

  const reversalOf = ({ accountId }: PlantedAccount, credits: number) => ({
    accountId,
    idempotencyKey: REVERSAL,
    credits,
    reversesKey: GRANT,
  });

  /** Runs `race` on fresh accounts and returns the rounds that did not leave `expected`. */
  async function roundsThatDiffer(
    rounds: number,
    expected: ReturnType<typeof summaryOf>,
    race: () => Promise<ReturnType<typeof summaryOf>>,
  ): Promise<string[]> {
    const differing: string[] = [];
    for (let round = 0; round < rounds; round += 1) {
      const left = await race();
      if (JSON.stringify(left) !== JSON.stringify(expected)) {
        differing.push(`round ${String(round)}: ${JSON.stringify(left)}`);
      }
    }
    return differing;
  }

  describe("two spends racing", () => {
    it(
      "give the last credit to exactly one of two keys, fifty times (W2-3)",
      async () => {
        const differing = await roundsThatDiffer(
          RACE_ROUNDS,
          {
            outcomes: ["INSUFFICIENT_CREDIT", "appended"],
            balance: 0,
            entries: 2,
          },
          async () => {
            const account = await granted(1);
            const outcomes = await Promise.all(
              [SPEND, OTHER_SPEND].map((idempotencyKey) =>
                storeOf(database()).spend(spendOf(account, { idempotencyKey })),
              ),
            );
            return summaryOf(outcomes, await rowsOf(account));
          },
        );

        expect(differing).toEqual([]);
      },
      RACE_TIMEOUT_MS,
    );

    it.each([
      ["a balance of exactly 1", 1],
      ["a balance of 2", 2],
    ])(
      "under one key, at %s, are one append and one replay, never short or a conflict, fifty times (W2-4)",
      async (_label, credits) => {
        const counter = { sends: 0 };
        const differing = await roundsThatDiffer(
          RACE_ROUNDS,
          {
            outcomes: ["appended", "replayed"],
            balance: credits - 1,
            entries: 2,
          },
          async () => {
            const account = await granted(credits);
            const outcomes = await Promise.all(
              [1, 2].map(() =>
                storeOf(database(), "a", counting(counter)).spend(
                  spendOf(account, {}),
                ),
              ),
            );
            return summaryOf(outcomes, await rowsOf(account));
          },
        );

        expect(differing).toEqual([]);
        // A round whose loser ran after the winner committed sends 2; one whose loser overlapped it sends 3.
        expect(counter.sends).toBeGreaterThan(2 * RACE_ROUNDS);
      },
      RACE_TIMEOUT_MS,
    );

    // Either amount alone is covered, so whichever locks first appends and the other meets its entry. An amount the
    // balance never covers has no fixed answer in a race: it is in the held case below.
    it(
      "under one key for different amounts are one append and one conflict",
      async () => {
        for (let round = 0; round < SHORT_RACE_ROUNDS; round += 1) {
          const account = await granted(5);
          const outcomes = await Promise.all(
            [5, 4].map((credits) =>
              storeOf(database()).spend(spendOf(account, { credits })),
            ),
          );

          const rows = await rowsOf(account);
          const stored = rows.entries.find(({ kind }) => kind === "spend");
          expect(outcomes.map(nameOf).sort()).toEqual([
            "IDEMPOTENCY_CONFLICT",
            "appended",
          ]);
          expect(rows.entries).toHaveLength(2);
          expect(rows.balance).toBe(5 - (stored?.credits ?? 0));
        }
      },
      RACE_TIMEOUT_MS,
    );

    it(
      "under one key for different effects, replay the stored effect (W2-4)",
      async () => {
        for (let round = 0; round < SHORT_RACE_ROUNDS; round += 1) {
          const account = await granted(1);
          const outcomes = await Promise.all(
            ["design-1", "design-2"].map((effectRef) =>
              storeOf(database()).spend(spendOf(account, { effectRef })),
            ),
          );

          const rows = await rowsOf(account);
          const stored = rows.entries.find(({ kind }) => kind === "spend");
          expect(outcomes.map(nameOf).sort()).toEqual(["appended", "replayed"]);
          expect(
            outcomes.find(({ kind }) => kind === "replayed"),
          ).toMatchObject({ entry: { effectRef: stored?.effectRef } });
        }
      },
      RACE_TIMEOUT_MS,
    );

    it.each([
      ["replays it, where the balance is then short", 1, 1, "replayed"],
      ["replays it, where the balance still covers it", 2, 1, "replayed"],
      ["conflicts with it, for another amount", 1, 2, "IDEMPOTENCY_CONFLICT"],
    ])(
      "meets a spend committed after its snapshot and %s",
      async (_label, credits, asked, expected) => {
        const account = await granted(credits);
        const counter = { sends: 0 };
        const entry = { ...account, idempotencyKey: SPEND, credits: 1 };

        const outcome = await sentBehindTheLock(
          database().ownerUrl,
          { kind: "spend", entry },
          () =>
            storeOf(database(), "a", counting(counter)).spend(
              spendOf(account, { credits: asked }),
            ),
        );

        expect(nameOf(outcome)).toBe(expected);
        expect(counter.sends).toBe(2);
        expect((await rowsOf(account)).balance).toBe(credits - 1);
      },
      CASE_TIMEOUT_MS,
    );
  });

  describe("reversals racing and read again (W2-13)", () => {
    it.each([
      ["one amount", 3, "replayed"],
      ["two amounts", 2, "IDEMPOTENCY_CONFLICT"],
    ])(
      "of one grant for %s are one append and no store error",
      async (_label, second, loser) => {
        for (let round = 0; round < SHORT_RACE_ROUNDS; round += 1) {
          const account = await granted(5);
          const outcomes = await Promise.all(
            [3, second].map((credits) =>
              storeOf(database()).reverse(reversalOf(account, credits)),
            ),
          );

          const rows = await rowsOf(account);
          const stored = rows.entries.find(({ kind }) => kind === "reversal");
          expect(outcomes.map(nameOf).sort()).toEqual(
            [loser, "appended"].sort(),
          );
          expect(rows.entries).toHaveLength(2);
          expect(rows.balance).toBe(5 - (stored?.credits ?? 0));
        }
      },
      RACE_TIMEOUT_MS,
    );

    it(
      "answers already reversed when another reversal of the grant is committed after its snapshot",
      async () => {
        const account = await granted(5);
        const counter = { sends: 0 };

        const outcome = await sentBehindTheLock(
          database().ownerUrl,
          {
            kind: "reversal",
            entry: {
              ...account,
              idempotencyKey: STRAY_REVERSAL,
              credits: 2,
              reversesKey: GRANT,
            },
          },
          () =>
            storeOf(database(), "a", counting(counter)).reverse(
              reversalOf(account, 5),
            ),
        );

        expect(nameOf(outcome)).toBe("ALREADY_REVERSED");
        expect(counter.sends).toBe(2);
        expect((await rowsOf(account)).balance).toBe(3);
      },
      CASE_TIMEOUT_MS,
    );

    it(
      "sends once more for a grant committed after its snapshot, and reverses it",
      async () => {
        const account = newAccount();
        await plantCreditGrant(database().ownerUrl, {
          ...account,
          idempotencyKey: grantKeyOf("mock", "pay_earlier"),
          credits: 1,
        });
        const counter = { sends: 0 };

        const outcome = await sentBehindTheLock(
          database().ownerUrl,
          {
            kind: "grant",
            entry: { ...account, idempotencyKey: GRANT, credits: 4 },
          },
          () =>
            storeOf(database(), "a", counting(counter)).reverse(
              reversalOf(account, 4),
            ),
        );

        expect(outcome).toEqual({ kind: "appended", balanceAfter: 1 });
        expect(counter.sends).toBe(3);
      },
      CASE_TIMEOUT_MS,
    );
  });

  // The statement's snapshot holds the balance from before the other write: the move must be from the one it locked.
  describe("a write that appends after waiting for the balance row", () => {
    it(
      "takes a spend from the balance the other spend left",
      async () => {
        const account = await granted(3);
        const counter = { sends: 0 };
        const entry = { ...account, idempotencyKey: OTHER_SPEND, credits: 1 };

        const outcome = await sentBehindTheLock(
          database().ownerUrl,
          { kind: "spend", entry },
          () =>
            storeOf(database(), "a", counting(counter)).spend(
              spendOf(account, { credits: 2 }),
            ),
        );

        expect(outcome).toEqual({ kind: "appended", balanceAfter: 0 });
        expect(counter.sends).toBe(1);
        expect((await rowsOf(account)).balance).toBe(0);
      },
      CASE_TIMEOUT_MS,
    );

    it(
      "takes a reversal from the balance a spend left, into debt",
      async () => {
        const account = await granted(5);
        const counter = { sends: 0 };
        const entry = { ...account, idempotencyKey: SPEND, credits: 4 };

        const outcome = await sentBehindTheLock(
          database().ownerUrl,
          { kind: "spend", entry },
          () =>
            storeOf(database(), "a", counting(counter)).reverse(
              reversalOf(account, 5),
            ),
        );

        expect(outcome).toEqual({ kind: "appended", balanceAfter: -4 });
        expect(counter.sends).toBe(1);
        expect((await rowsOf(account)).balance).toBe(-4);
      },
      CASE_TIMEOUT_MS,
    );
  });

  describe("at the edges", () => {
    it(
      "answers BALANCE_OUT_OF_RANGE for a reversal past the lowest balance, appending no entry (W2-10)",
      async () => {
        const account = await granted(5);
        const balance = NEAR_LOWEST_BALANCE;
        await plantCreditBalance(database().ownerUrl, { ...account, balance });

        const outcome = await storeOf(database()).reverse(
          reversalOf(account, 2),
        );

        expect(nameOf(outcome)).toBe("BALANCE_OUT_OF_RANGE");
        const rows = await rowsOf(account);
        expect(rows.entries).toHaveLength(1);
        expect(rows.balance).toBe(balance);
      },
      CASE_TIMEOUT_MS,
    );

    it(
      "answers a spend on an account with no balance row with one row, short at 0, and writes nothing (W2-12)",
      async () => {
        const account = newAccount();
        const request = spendOf(account, {});

        const rows = await executorOf(database(), "a").queryOne((scope) =>
          spendCreditsStatement(scope, request),
        );
        const outcome = await storeOf(database()).spend(request);

        expect(rows).toEqual([
          expect.objectContaining({ outcome: "insufficient", balance: "0" }),
        ]);
        expect(nameOf(outcome)).toBe("INSUFFICIENT_CREDIT");
        expect(await rowsOf(account)).toEqual({
          balance: undefined,
          entries: [],
        });
      },
      CASE_TIMEOUT_MS,
    );

    it.each(["spend", "reversal"] as const)(
      "moves the balance once for a %s whose committed reply was lost (W2-19)",
      async (write) => {
        const account = await granted(5);
        const counter = { sends: 0 };
        const store = storeOf(database(), "a", losingTheFirstReply(counter));

        const outcome =
          write === "spend"
            ? await store.spend(spendOf(account, { credits: 2 }))
            : await store.reverse(reversalOf(account, 2));

        expect(nameOf(outcome)).toBe("replayed");
        expect(counter.sends).toBe(2);
        const rows = await rowsOf(account);
        expect(rows.entries).toHaveLength(2);
        expect(rows.balance).toBe(3);
      },
      CASE_TIMEOUT_MS,
    );
  });

  describeConcurrentSweep(database);
}

type Operation =
  | {
      readonly kind: "grant";
      readonly account: number;
      readonly grant: number;
      readonly credits: number;
    }
  | {
      readonly kind: "spend";
      readonly account: number;
      readonly key: number;
      readonly credits: number;
    }
  | {
      readonly kind: "reversal";
      readonly account: number;
      readonly grant: number;
      readonly credits: number;
    };

const SWEPT_ACCOUNTS = 3;
const account = fc.nat({ max: SWEPT_ACCOUNTS - 1 });
const grantNumber = fc.nat({ max: 11 });
const operations: fc.Arbitrary<Operation> = fc.oneof(
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("grant" as const),
      account,
      grant: grantNumber,
      credits: fc.integer({ min: 2, max: 6 }),
    }),
  },
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant("spend" as const),
      account,
      key: fc.nat({ max: 29 }),
      credits: fc.integer({ min: 1, max: 4 }),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("reversal" as const),
      account,
      grant: grantNumber,
      credits: fc.integer({ min: 1, max: 6 }),
    }),
  },
);

/** One pair in three is one operation sent twice, so keyed repeats race each other. */
const pairs: fc.Arbitrary<readonly [Operation, Operation]> = fc.oneof(
  { weight: 2, arbitrary: fc.tuple(operations, operations) },
  {
    weight: 1,
    arbitrary: operations.map((one) => [one, one] as const),
  },
);

/** A drawn spend or reversal, sent by a store of its own. */
async function writeThrough(
  store: CreditLedgerStore,
  accountId: string,
  operation: Exclude<Operation, { kind: "grant" }>,
): Promise<{ idempotencyKey: string; outcome: Outcome }> {
  const { credits } = operation;
  if (operation.kind === "spend") {
    const idempotencyKey = spendKeyOf("pass", String(operation.key));
    const request = { accountId, idempotencyKey, credits };
    return { idempotencyKey, outcome: await store.spend(request) };
  }
  const payment = `pay_${String(operation.grant)}`;
  const idempotencyKey = reversalKeyOf("mock", payment);
  const reversesKey = grantKeyOf("mock", payment);
  const request = { accountId, idempotencyKey, credits, reversesKey };
  return { idempotencyKey, outcome: await store.reverse(request) };
}

function describeConcurrentSweep(database: () => CreditLedgerDatabase): void {
  describe("any sequence of grants, spends and reversals, concurrent pairs included (W2-6)", () => {
    it(
      "keeps each balance at grants minus spends minus reversals, and a balance row exactly where there are entries",
      async () => {
        const ids = Array.from({ length: SWEPT_ACCOUNTS }, newTestAccountId);
        const accountOf = (index: number): PlantedAccount => ({
          organizationId: database().organizations.a,
          accountId: ids[index] ?? "",
        });
        const planted = new Set<string>();
        const appended: string[] = [];
        const answers = new Set<string>();

        async function perform(operation: Operation): Promise<void> {
          const { accountId } = accountOf(operation.account);
          if (operation.kind === "grant") {
            const idempotencyKey = grantKeyOf(
              "mock",
              `pay_${String(operation.grant)}`,
            );
            const held = `${accountId} ${idempotencyKey}`;
            if (planted.has(held)) return;
            planted.add(held);
            await plantCreditGrant(database().ownerUrl, {
              ...accountOf(operation.account),
              idempotencyKey,
              credits: operation.credits,
            });
            return;
          }
          const { idempotencyKey, outcome } = await writeThrough(
            storeOf(database()),
            accountId,
            operation,
          );
          answers.add(`${operation.kind} ${nameOf(outcome)}`);
          if (outcome.kind === "appended") {
            appended.push(`${accountId} ${idempotencyKey}`);
          }
        }

        const drawn = fc.sample(pairs, { seed: SEED, numRuns: SWEEP_PAIRS });
        for (const pair of drawn) {
          await Promise.all(pair.map(perform));
        }

        const written: string[] = [];
        for (let index = 0; index < SWEPT_ACCOUNTS; index += 1) {
          const { accountId } = accountOf(index);
          const { balance, entries } = await ownerRowsOf(
            database().ownerUrl,
            accountOf(index),
          );
          const sum = entries.reduce(
            (total, { kind, credits }) =>
              total + (kind === "grant" ? credits : -credits),
            0,
          );
          expect(balance).toBe(entries.length === 0 ? undefined : sum);
          for (const { idempotencyKey, kind } of entries) {
            const held = `${accountId} ${idempotencyKey}`;
            if (kind !== "grant") written.push(held);
          }
        }
        expect(written.sort()).toEqual(appended.sort());
        expect([...answers]).toEqual(
          expect.arrayContaining([
            "spend appended",
            "spend replayed",
            "spend INSUFFICIENT_CREDIT",
            "reversal appended",
            "reversal replayed",
            "reversal UNKNOWN_GRANT",
          ]),
        );
      },
      RACE_TIMEOUT_MS,
    );
  });
}
