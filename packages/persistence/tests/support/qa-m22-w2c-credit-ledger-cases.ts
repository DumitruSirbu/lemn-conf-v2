// M22 W2-C, adversarial QA: what the contract and the falsifiers do not hold the ledger to. A double spend whose two
// calls are shown to overlap, two accounts of one organization under the same keys, many writers on one balance, and a
// driver that fails after the commit. Each case writes only accounts of the file's own test organizations.
import {
  grantKeyOf,
  reversalKeyOf,
  spendKeyOf,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { CreditLedgerStoreError } from "../../src/credit-ledger-store.js";
import type {
  CreditReversalOutcome,
  CreditSpendOutcome,
} from "../../src/credit-ledger-store.js";
import { newTestAccountId } from "./entitlement-test-rows.js";
import { storeOf } from "./neon-credit-ledger-subject.js";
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
import type { PlantedAccount } from "./plant-credit-grant.js";

const GRANT = grantKeyOf("mock", "pay_1");
const OTHER_GRANT = grantKeyOf("mock", "pay_2");
const SPEND = spendKeyOf("mint", "attempt-1");
const OTHER_SPEND = spendKeyOf("copy", "attempt-2");
const REVERSAL = reversalKeyOf("mock", "pay_1");

const CASE_TIMEOUT_MS = 90_000;
const RACE_TIMEOUT_MS = 300_000;
const WRITERS = 12;
const ROUNDS = 5;

type Outcome = CreditSpendOutcome | CreditReversalOutcome;

function nameOf(outcome: Outcome): string {
  return outcome.kind === "refused" ? outcome.code : outcome.kind;
}

function tallyOf(outcomes: readonly Outcome[]): Record<string, number> {
  const tally: Record<string, number> = {};
  for (const name of outcomes.map(nameOf)) tally[name] = (tally[name] ?? 0) + 1;
  return tally;
}

/** The balances the appending calls answered, highest first: a lost update answers one of them twice. */
function balancesAnswered(outcomes: readonly Outcome[]): number[] {
  return outcomes
    .flatMap((outcome) =>
      outcome.kind === "appended" ? [outcome.balanceAfter] : [],
    )
    .sort((a, b) => b - a);
}

function counting(counter: { sends: number }) {
  return (send: Send): Send =>
    (statements, mode) => {
      counter.sends += 1;
      return send(statements, mode);
    };
}

/** The first send commits, and the caller gets a failure the executor does not repeat. */
function failingAfterTheCommit(counter: { sends: number }) {
  return (send: Send): Send =>
    async (statements, mode) => {
      counter.sends += 1;
      const reply = await send(statements, mode);
      if (counter.sends === 1) throw new TypeError("terminated");
      return reply;
    };
}

export function describeCreditLedgerAdversarialCases(
  database: () => CreditLedgerDatabase,
): void {
  const newAccount = (): PlantedAccount => ({
    organizationId: database().organizations.a,
    accountId: newTestAccountId(),
  });

  async function grantTo(
    account: PlantedAccount,
    credits: number,
    idempotencyKey = GRANT,
  ): Promise<PlantedAccount> {
    await plantCreditGrant(database().ownerUrl, {
      ...account,
      idempotencyKey,
      credits,
    });
    return account;
  }

  const rowsOf = (account: PlantedAccount) =>
    ownerRowsOf(database().ownerUrl, account);

  const spendOf = (
    { accountId }: PlantedAccount,
    credits: number,
    idempotencyKey = SPEND,
  ) => ({ accountId, idempotencyKey, credits });

  const reversalOf = ({ accountId }: PlantedAccount, credits: number) => ({
    accountId,
    idempotencyKey: REVERSAL,
    credits,
    reversesKey: GRANT,
  });

  // The existing held-lock cases wait behind the same key, or behind a write that leaves enough. These wait behind one
  // that does not, so the predicate is judged on the balance the lock returns and not on the snapshot's.
  describe("qa: a spend that waited for the balance row is judged on what it then holds", () => {
    it(
      "is short when another key took the last credit while it waited",
      async () => {
        const account = await grantTo(newAccount(), 1);
        const counter = { sends: 0 };
        const entry = { ...account, idempotencyKey: OTHER_SPEND, credits: 1 };

        const outcome = await sentBehindTheLock(
          database().ownerUrl,
          { kind: "spend", entry },
          () =>
            storeOf(database(), "a", counting(counter)).spend(
              spendOf(account, 1),
            ),
        );

        expect(nameOf(outcome)).toBe("INSUFFICIENT_CREDIT");
        expect(counter.sends).toBe(2);
        const rows = await rowsOf(account);
        expect(rows.balance).toBe(0);
        expect(rows.entries).toHaveLength(2);
      },
      CASE_TIMEOUT_MS,
    );

    it(
      "is short when the grant was reversed while it waited",
      async () => {
        const account = await grantTo(newAccount(), 5);
        const entry = {
          ...account,
          idempotencyKey: REVERSAL,
          credits: 5,
          reversesKey: GRANT,
        };

        const outcome = await sentBehindTheLock(
          database().ownerUrl,
          { kind: "reversal", entry },
          () => storeOf(database()).spend(spendOf(account, 1)),
        );

        expect(nameOf(outcome)).toBe("INSUFFICIENT_CREDIT");
        expect((await rowsOf(account)).balance).toBe(0);
      },
      CASE_TIMEOUT_MS,
    );

    it(
      "is covered by a grant committed while it waited",
      async () => {
        const account = await grantTo(newAccount(), 1);
        const entry = { ...account, idempotencyKey: OTHER_GRANT, credits: 4 };

        const outcome = await sentBehindTheLock(
          database().ownerUrl,
          { kind: "grant", entry },
          () => storeOf(database()).spend(spendOf(account, 3)),
        );

        expect(outcome).toEqual({ kind: "appended", balanceAfter: 2 });
        expect((await rowsOf(account)).balance).toBe(2);
      },
      CASE_TIMEOUT_MS,
    );

    // The held reversal case commits another key, which conflicts on the one-per-grant index. This one commits the
    // call's own key, which conflicts on the primary key.
    it.each([
      ["replays it for the same amount", 3, "replayed"],
      ["conflicts with it for another amount", 2, "IDEMPOTENCY_CONFLICT"],
    ])(
      "meets the reversal under its own key committed while it waited and %s",
      async (_label, asked, expected) => {
        const account = await grantTo(newAccount(), 5);
        const counter = { sends: 0 };
        const entry = {
          ...account,
          idempotencyKey: REVERSAL,
          credits: 3,
          reversesKey: GRANT,
        };

        const outcome = await sentBehindTheLock(
          database().ownerUrl,
          { kind: "reversal", entry },
          () =>
            storeOf(database(), "a", counting(counter)).reverse(
              reversalOf(account, asked),
            ),
        );

        expect(nameOf(outcome)).toBe(expected);
        expect(counter.sends).toBe(2);
        const rows = await rowsOf(account);
        expect(rows.balance).toBe(2);
        expect(rows.entries).toHaveLength(2);
      },
      CASE_TIMEOUT_MS,
    );
  });

  // Row security separates organizations, never two accounts of one: only the `account_id` predicates do.
  describe("qa: two accounts of one organization under the same keys", () => {
    async function twoAccounts(credits: number) {
      const first = await grantTo(newAccount(), credits);
      const second = await grantTo(newAccount(), credits);
      return [first, second] as const;
    }

    it(
      "each append a spend under one key, and move only their own balance",
      async () => {
        const [first, second] = await twoAccounts(5);
        const store = storeOf(database());

        const outcomes = [
          await store.spend(spendOf(first, 2)),
          await store.spend(spendOf(second, 3)),
        ];

        expect(outcomes).toEqual([
          { kind: "appended", balanceAfter: 3 },
          { kind: "appended", balanceAfter: 2 },
        ]);
        expect((await rowsOf(first)).balance).toBe(3);
        expect((await rowsOf(second)).balance).toBe(2);
      },
      CASE_TIMEOUT_MS,
    );

    it(
      "each reverse their own grant held under one key",
      async () => {
        const [first, second] = await twoAccounts(5);
        const store = storeOf(database());

        const outcomes = [
          await store.reverse(reversalOf(first, 5)),
          await store.reverse(reversalOf(second, 4)),
        ];

        expect(outcomes).toEqual([
          { kind: "appended", balanceAfter: 0 },
          { kind: "appended", balanceAfter: 1 },
        ]);
        expect((await rowsOf(first)).balance).toBe(0);
        expect((await rowsOf(second)).balance).toBe(1);
      },
      CASE_TIMEOUT_MS,
    );

    // Both calls come from an account that has a balance row, so the lock finds a row and the grant lookup runs.
    it(
      "cannot reverse the other's grant, nor spend the other's credits",
      async () => {
        const rich = await grantTo(newAccount(), 100);
        const poor = await grantTo(newAccount(), 1, OTHER_GRANT);
        const store = storeOf(database());

        const reversed = await store.reverse(reversalOf(poor, 1));
        const spent = await store.spend(spendOf(poor, 2));

        expect(nameOf(reversed)).toBe("UNKNOWN_GRANT");
        expect(nameOf(spent)).toBe("INSUFFICIENT_CREDIT");
        expect((await rowsOf(poor)).balance).toBe(1);
        const untouched = await rowsOf(rich);
        expect(untouched.balance).toBe(100);
        expect(untouched.entries).toHaveLength(1);
      },
      CASE_TIMEOUT_MS,
    );

    it(
      "keep another organization from reversing or replaying them, although its account has a balance",
      async () => {
        const held = await grantTo(newAccount(), 5);
        await storeOf(database()).spend(spendOf(held, 2));
        const rivalAccount = {
          organizationId: database().organizations.b,
          accountId: held.accountId,
        };
        await grantTo(rivalAccount, 1, OTHER_GRANT);
        const before = await rowsOf(held);
        const rival = storeOf(database(), "b");

        const reversed = await rival.reverse(reversalOf(held, 1));
        const short = await rival.spend(spendOf(held, 2));
        const own = await rival.spend(spendOf(held, 1));

        expect(nameOf(reversed)).toBe("UNKNOWN_GRANT");
        expect(nameOf(short)).toBe("INSUFFICIENT_CREDIT");
        expect(own).toEqual({ kind: "appended", balanceAfter: 0 });
        expect(await rowsOf(held)).toEqual(before);
      },
      CASE_TIMEOUT_MS,
    );
  });

  describe("qa: many writers on one balance row", () => {
    it(
      "append exactly as many spends as the balance covers, each leaving a balance of its own",
      async () => {
        for (let round = 0; round < ROUNDS; round += 1) {
          const account = await grantTo(newAccount(), 3);

          const outcomes = await Promise.all(
            Array.from({ length: WRITERS }, (_unused, index) =>
              storeOf(database()).spend(
                spendOf(account, 1, spendKeyOf("pass", `w-${String(index)}`)),
              ),
            ),
          );

          expect(tallyOf(outcomes)).toEqual({
            appended: 3,
            INSUFFICIENT_CREDIT: WRITERS - 3,
          });
          expect(balancesAnswered(outcomes)).toEqual([2, 1, 0]);
          const rows = await rowsOf(account);
          expect(rows.balance).toBe(0);
          expect(rows.entries).toHaveLength(4);
        }
      },
      RACE_TIMEOUT_MS,
    );

    it.each([1, 4])(
      "sending one spend many times at a balance of %s append it once and replay the rest",
      async (credits) => {
        const counter = { sends: 0 };
        for (let round = 0; round < ROUNDS; round += 1) {
          const account = await grantTo(newAccount(), credits);

          const outcomes = await Promise.all(
            Array.from({ length: WRITERS }, () =>
              storeOf(database(), "a", counting(counter)).spend(
                spendOf(account, 1),
              ),
            ),
          );

          expect(tallyOf(outcomes)).toEqual({
            appended: 1,
            replayed: WRITERS - 1,
          });
          const rows = await rowsOf(account);
          expect(rows.balance).toBe(credits - 1);
          expect(rows.entries).toHaveLength(2);
        }
        // A loser that ran after the winner committed sends once: more sends than calls shows the calls overlapped.
        expect(counter.sends).toBeGreaterThan(WRITERS * ROUNDS);
      },
      RACE_TIMEOUT_MS,
    );

    // The balance check of the existing sweep is grants minus entries, which an overdraft satisfies too.
    it(
      "never let a spend leave a balance below zero while the grant is being reversed",
      async () => {
        for (let round = 0; round < ROUNDS; round += 1) {
          const account = await grantTo(newAccount(), 5);

          const [reversed, ...spends] = await Promise.all([
            storeOf(database()).reverse(reversalOf(account, 5)),
            ...Array.from({ length: 8 }, (_unused, index) =>
              storeOf(database()).spend(
                spendOf(account, 1, spendKeyOf("pass", `r-${String(index)}`)),
              ),
            ),
          ]);

          const appended = balancesAnswered(spends);
          const { balance, entries } = await rowsOf(account);
          expect(nameOf(reversed)).toBe("appended");
          expect(appended.filter((after) => after < 0)).toEqual([]);
          expect(new Set(appended).size).toBe(appended.length);
          expect(
            spends.map(nameOf).filter((name) => name !== "appended"),
          ).toEqual(Array(8 - appended.length).fill("INSUFFICIENT_CREDIT"));
          // `0 -` and not a unary minus, which would ask for -0.
          expect(balance).toBe(0 - appended.length);
          expect(entries).toHaveLength(2 + appended.length);
        }
      },
      RACE_TIMEOUT_MS,
    );

    // The falsifiers leave this race out for having no fixed answer. What it may answer, and what it leaves, is fixed.
    it(
      "under one key, one amount never covered, append the covered one alone and claim nothing for the other",
      async () => {
        for (let round = 0; round < ROUNDS * 2; round += 1) {
          const account = await grantTo(newAccount(), 5);

          const [covered, never] = await Promise.all([
            storeOf(database()).spend(spendOf(account, 4)),
            storeOf(database()).spend(spendOf(account, 6)),
          ]);

          expect(nameOf(covered)).toBe("appended");
          expect(["IDEMPOTENCY_CONFLICT", "INSUFFICIENT_CREDIT"]).toContain(
            nameOf(never),
          );
          const rows = await rowsOf(account);
          expect(rows.balance).toBe(1);
          expect(rows.entries).toHaveLength(2);
        }
      },
      RACE_TIMEOUT_MS,
    );
  });

  describe("qa: at the highest balance, and after a failure the executor does not repeat", () => {
    it(
      "reads, spends and reverses exactly at the highest storable balance",
      async () => {
        const account = await grantTo(newAccount(), 5);
        const balance = Number.MAX_SAFE_INTEGER;
        await plantCreditBalance(database().ownerUrl, { ...account, balance });
        const store = storeOf(database());

        const read = await store.readBalance(account.accountId);
        const spent = await store.spend(spendOf(account, 1));
        const reversed = await store.reverse(reversalOf(account, 5));

        expect(read).toBe(balance);
        expect(spent).toEqual({ kind: "appended", balanceAfter: balance - 1 });
        expect(reversed).toEqual({
          kind: "appended",
          balanceAfter: balance - 6,
        });
        expect((await rowsOf(account)).balance).toBe(balance - 6);
      },
      CASE_TIMEOUT_MS,
    );

    // A spend of the whole balance: sent again it must be a replay, and "short" would tell the buyer to pay twice.
    it.each(["spend", "reversal"] as const)(
      "throws for a %s whose reply was lost after the commit, and replays it when the caller sends it again",
      async (write) => {
        const account = await grantTo(newAccount(), 5);
        const counter = { sends: 0 };
        const store = storeOf(database(), "a", failingAfterTheCommit(counter));
        const send = (): Promise<Outcome> =>
          write === "spend"
            ? store.spend(spendOf(account, 5))
            : store.reverse(reversalOf(account, 5));

        await expect(send()).rejects.toThrow(CreditLedgerStoreError);
        expect(counter.sends).toBe(1);
        const again = await send();

        expect(nameOf(again)).toBe("replayed");
        const rows = await rowsOf(account);
        expect(rows.balance).toBe(0);
        expect(rows.entries).toHaveLength(2);
      },
      CASE_TIMEOUT_MS,
    );
  });
}
