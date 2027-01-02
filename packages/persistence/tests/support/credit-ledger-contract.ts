import {
  grantKeyOf,
  judgeCreditEntry,
  reversalKeyOf,
  spendKeyOf,
  SPEND_PURPOSES,
} from "@lemnaria/configurator-domain";
import type { CreditEntry } from "@lemnaria/configurator-domain";
import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import type {
  CreditLedgerStore,
  CreditReversalRequest,
  CreditSpendRequest,
  StoredCreditEntry,
} from "../../src/credit-ledger-store.js";

const SEED = 20261231;
const OPERATIONS_PER_RUN = 200;
const GRANT = grantKeyOf("mock", "pay_1");
const OTHER_GRANT = grantKeyOf("mock", "pay_2");
const SPEND = spendKeyOf("mint", "attempt-1");
const OTHER_SPEND = spendKeyOf("copy", "attempt-2");
const REVERSAL = reversalKeyOf("mock", "pay_1");
const OTHER_REVERSAL = reversalKeyOf("mock", "pay_2");
/** A reversal key of no grant these cases plant: only a planted row can hold it against `GRANT`. */
const STRAY_REVERSAL = reversalKeyOf("mock", "dispute_1");
/** The lowest balance the ledger stores. */
const LOWEST_BALANCE = -Number.MAX_SAFE_INTEGER;

/** Whose side of the database a row is planted on or looked for. */
export type LedgerHolder = "own" | "rival";

export interface PlantedGrant {
  readonly accountId: string;
  readonly idempotencyKey: string;
  readonly credits: number;
}

export interface PlantedReversal extends PlantedGrant {
  readonly reversesKey: string;
}

export interface CreditLedgerStoreContractSubject {
  /** A store bound to one organization, over the database the rival's store shares. */
  readonly createStore: () => CreditLedgerStore;
  /** A store bound to another organization of the same database. */
  readonly createRivalStore: () => CreditLedgerStore;
  /** An account id no earlier test used. */
  readonly newAccountId: () => string;
  /** Appends a grant and adds it to the balance row for the holder's organization; no ledger store writes one. */
  readonly plantGrant: (
    holder: LedgerHolder,
    grant: PlantedGrant,
  ) => Promise<void>;
  /** Appends a reversal under any key for the first organization, and takes it off the balance row: what no store
   *  writes. */
  readonly plantReversal: (reversal: PlantedReversal) => Promise<void>;
  /** Overwrites the balance row of an account of the first organization. */
  readonly plantBalance: (accountId: string, balance: number) => Promise<void>;
  /** Whether the first organization holds a balance row for the account. */
  readonly hasBalanceRow: (accountId: string) => Promise<boolean>;
  /** How many sequences of 200 operations the sweep runs: a database run is a round trip per operation. */
  readonly propertyRuns: number;
  /** The sweep's time budget for a database run; absent, vitest's default. */
  readonly propertyTimeoutMs?: number;
}

/** A store of the first organization over a new account, already granted `credits` under `GRANT`. */
async function granted(
  subject: CreditLedgerStoreContractSubject,
  credits: number,
): Promise<{ store: CreditLedgerStore; accountId: string }> {
  const accountId = subject.newAccountId();
  await subject.plantGrant("own", {
    accountId,
    idempotencyKey: GRANT,
    credits,
  });
  return { store: subject.createStore(), accountId };
}

function byKey(entries: readonly StoredCreditEntry[]): StoredCreditEntry[] {
  return [...entries].sort((a, b) =>
    a.idempotencyKey < b.idempotencyKey ? -1 : 1,
  );
}

async function stateOf(store: CreditLedgerStore, accountId: string) {
  return {
    balance: await store.readBalance(accountId),
    entries: byKey(await store.readLedger(accountId)),
  };
}

function grantEntry(credits: number, idempotencyKey = GRANT) {
  return { kind: "grant", idempotencyKey, credits } as const;
}

/** What a `CreditLedgerStore` promises, asserted once and run against the fake and against the Neon store. */
export function describeCreditLedgerStoreContract(
  subject: CreditLedgerStoreContractSubject,
): void {
  describeReads(subject);
  describeSpends(subject);
  describeReversals(subject);
  describeRefusedInput(subject);
  describeTwoOrganizations(subject);
  describeSweep(subject);
}

function describeReads(subject: CreditLedgerStoreContractSubject): void {
  describe("reading", () => {
    it("answers 0 and no entries for an account nothing was written for, with no balance row", async () => {
      const accountId = subject.newAccountId();

      const state = await stateOf(subject.createStore(), accountId);

      expect(state).toEqual({ balance: 0, entries: [] });
      expect(await subject.hasBalanceRow(accountId)).toBe(false);
    });

    it("answers a granted account's balance as a number and its entry as written", async () => {
      const { store, accountId } = await granted(subject, 5);

      const state = await stateOf(store, accountId);

      expect(state).toEqual({ balance: 5, entries: [grantEntry(5)] });
      expect(await subject.hasBalanceRow(accountId)).toBe(true);
    });
  });
}

function describeSpends(subject: CreditLedgerStoreContractSubject): void {
  describe("spend", () => {
    it("appends a spend of exactly the balance, leaving 0, with what it bought", async () => {
      const { store, accountId } = await granted(subject, 3);
      const spend = { accountId, idempotencyKey: SPEND, credits: 3 };

      const outcome = await store.spend({ ...spend, effectRef: "design-1" });

      expect(outcome).toEqual({ kind: "appended", balanceAfter: 0 });
      expect(await stateOf(store, accountId)).toEqual({
        balance: 0,
        entries: [
          grantEntry(3),
          {
            kind: "spend",
            idempotencyKey: SPEND,
            credits: 3,
            effectRef: "design-1",
          },
        ],
      });
    });

    it("refuses one credit more than the balance and writes nothing", async () => {
      const { store, accountId } = await granted(subject, 3);

      const outcome = await store.spend({
        accountId,
        idempotencyKey: SPEND,
        credits: 4,
      });

      expect(outcome).toEqual({ kind: "refused", code: "INSUFFICIENT_CREDIT" });
      expect(await stateOf(store, accountId)).toEqual({
        balance: 3,
        entries: [grantEntry(3)],
      });
    });

    it("refuses a spend on an account with no balance row and creates none", async () => {
      const accountId = subject.newAccountId();
      const store = subject.createStore();

      const outcome = await store.spend({
        accountId,
        idempotencyKey: SPEND,
        credits: 1,
      });

      expect(outcome).toEqual({ kind: "refused", code: "INSUFFICIENT_CREDIT" });
      expect(await store.readLedger(accountId)).toEqual([]);
      expect(await subject.hasBalanceRow(accountId)).toBe(false);
    });

    it("replays a repeated spend that emptied the balance, never calling it short, and moves nothing", async () => {
      const { store, accountId } = await granted(subject, 1);
      const spend = { accountId, idempotencyKey: SPEND, credits: 1 };
      await store.spend(spend);

      const outcome = await store.spend(spend);

      expect(outcome).toEqual({
        kind: "replayed",
        entry: { kind: "spend", idempotencyKey: SPEND, credits: 1 },
      });
      expect(await store.readBalance(accountId)).toBe(0);
      expect(await store.readLedger(accountId)).toHaveLength(2);
    });

    it("replays with the stored effect reference when the repeat names another", async () => {
      const { store, accountId } = await granted(subject, 2);
      const spend = { accountId, idempotencyKey: SPEND, credits: 1 };
      await store.spend({ ...spend, effectRef: "design-first" });

      const outcome = await store.spend({
        ...spend,
        effectRef: "design-second",
      });

      expect(outcome).toEqual({
        kind: "replayed",
        entry: {
          kind: "spend",
          idempotencyKey: SPEND,
          credits: 1,
          effectRef: "design-first",
        },
      });
      expect(await store.readBalance(accountId)).toBe(1);
    });

    it.each([
      ["another amount the balance covers", { credits: 2 }],
      ["another amount the balance does not cover", { credits: 99 }],
    ])(
      "answers a conflict, never a success, for %s under a key already held",
      async (_label, change) => {
        const { store, accountId } = await granted(subject, 4);
        const spend = { accountId, idempotencyKey: SPEND, credits: 1 };
        await store.spend(spend);
        const before = await stateOf(store, accountId);

        const outcome = await store.spend({ ...spend, ...change });

        expect(outcome).toEqual({
          kind: "refused",
          code: "IDEMPOTENCY_CONFLICT",
        });
        expect(await stateOf(store, accountId)).toEqual(before);
      },
    );
    it("answers a conflict for a spend's key that another kind of entry holds", async () => {
      const { store, accountId } = await granted(subject, 4);
      await subject.plantGrant("own", {
        accountId,
        idempotencyKey: SPEND,
        credits: 1,
      });

      const outcome = await store.spend({
        accountId,
        idempotencyKey: SPEND,
        credits: 1,
      });

      expect(outcome).toEqual({
        kind: "refused",
        code: "IDEMPOTENCY_CONFLICT",
      });
      expect(await store.readBalance(accountId)).toBe(5);
    });

    it("refuses a spend under a grant's or a reversal's key, so a later grant still lands", async () => {
      const { store, accountId } = await granted(subject, 5);
      const reserved = [OTHER_GRANT, GRANT, REVERSAL];

      const outcomes = [];
      for (const idempotencyKey of reserved) {
        const spend = { accountId, idempotencyKey, credits: 1 };
        outcomes.push(await store.spend(spend));
      }
      await subject.plantGrant("own", {
        accountId,
        idempotencyKey: OTHER_GRANT,
        credits: 2,
      });

      expect(outcomes).toEqual(
        reserved.map(() => ({
          kind: "refused",
          code: "INVALID_IDEMPOTENCY_KEY",
        })),
      );
      expect(await stateOf(store, accountId)).toEqual({
        balance: 7,
        entries: [grantEntry(5), grantEntry(2, OTHER_GRANT)],
      });
    });

    it("judges a reserved key before the credits of a spend", async () => {
      const { store, accountId } = await granted(subject, 5);

      const outcome = await store.spend({
        accountId,
        idempotencyKey: OTHER_GRANT,
        credits: 0,
      });

      expect(outcome).toEqual({
        kind: "refused",
        code: "INVALID_IDEMPOTENCY_KEY",
      });
    });

    it.each([
      "grant-1",
      "attempt-1",
      "spend:",
      "spend:mint",
      "spend:mint:",
      "spend:gift:attempt-1",
      "Spend:mint:attempt-1",
      "xspend:mint:attempt-1",
    ])(
      "refuses a spend under %s, which is not a spend's form of key",
      async (idempotencyKey) => {
        const { store, accountId } = await granted(subject, 5);

        const outcome = await store.spend({
          accountId,
          idempotencyKey,
          credits: 1,
        });

        expect(outcome).toEqual({
          kind: "refused",
          code: "INVALID_IDEMPOTENCY_KEY",
        });
        expect(await store.readLedger(accountId)).toEqual([grantEntry(5)]);
      },
    );

    it.each(SPEND_PURPOSES)(
      "appends a %s spend whatever the client's part of the key says",
      async (purpose) => {
        const { store, accountId } = await granted(subject, 5);

        const outcome = await store.spend({
          accountId,
          idempotencyKey: spendKeyOf(purpose, "grant:mock:pay_1"),
          credits: 1,
        });

        expect(outcome).toEqual({ kind: "appended", balanceAfter: 4 });
      },
    );

    it("writes, reads back and replays the largest credits under a 200-character key and effect reference", async () => {
      const { store, accountId } = await granted(subject, 1_000_000);
      const spend = {
        accountId,
        idempotencyKey: spendKeyOf(
          "copy",
          "s".repeat(200 - "spend:copy:".length),
        ),
        credits: 1_000_000,
        effectRef: "e".repeat(200),
      };

      const first = await store.spend(spend);
      const again = await store.spend(spend);

      const entry = {
        kind: "spend",
        idempotencyKey: spend.idempotencyKey,
        credits: spend.credits,
        effectRef: spend.effectRef,
      };
      expect(spend.idempotencyKey).toHaveLength(200);
      expect(first).toEqual({ kind: "appended", balanceAfter: 0 });
      expect(again).toEqual({ kind: "replayed", entry });
      expect(await store.readLedger(accountId)).toContainEqual(entry);
    });

    it.each([
      ["in debt", -10, 1],
      ["at 0", 0, 5],
      ["one above the lowest storable balance", LOWEST_BALANCE + 1, 3],
    ])(
      "refuses a spend the entries cover when the balance row is %s, writing nothing",
      async (_label, balance, credits) => {
        const { store, accountId } = await granted(subject, 5);
        await subject.plantBalance(accountId, balance);

        const outcome = await store.spend({
          accountId,
          idempotencyKey: SPEND,
          credits,
        });

        expect(outcome).toEqual({
          kind: "refused",
          code: "INSUFFICIENT_CREDIT",
        });
        expect(await stateOf(store, accountId)).toEqual({
          balance,
          entries: [grantEntry(5)],
        });
      },
    );

    it("appends a spend the balance row covers although the entries do not", async () => {
      const { store, accountId } = await granted(subject, 1);
      await subject.plantBalance(accountId, 7);

      const outcome = await store.spend({
        accountId,
        idempotencyKey: SPEND,
        credits: 5,
      });

      expect(outcome).toEqual({ kind: "appended", balanceAfter: 2 });
      expect(await store.readBalance(accountId)).toBe(2);
    });
  });
}

function describeReversals(subject: CreditLedgerStoreContractSubject): void {
  function reversalOf(accountId: string, credits: number) {
    return {
      accountId,
      idempotencyKey: REVERSAL,
      credits,
      reversesKey: GRANT,
    };
  }

  describe("reverse", () => {
    it("appends a reversal of exactly the grant", async () => {
      const { store, accountId } = await granted(subject, 5);

      const outcome = await store.reverse(reversalOf(accountId, 5));

      expect(outcome).toEqual({ kind: "appended", balanceAfter: 0 });
      expect(await stateOf(store, accountId)).toEqual({
        balance: 0,
        entries: [
          grantEntry(5),
          {
            kind: "reversal",
            idempotencyKey: REVERSAL,
            credits: 5,
            reversesKey: GRANT,
          },
        ],
      });
    });

    it("replays a repeated reversal instead of calling the grant already reversed", async () => {
      const { store, accountId } = await granted(subject, 5);
      await store.reverse(reversalOf(accountId, 5));

      const outcome = await store.reverse(reversalOf(accountId, 5));

      expect(outcome).toEqual({
        kind: "replayed",
        entry: {
          kind: "reversal",
          idempotencyKey: REVERSAL,
          credits: 5,
          reversesKey: GRANT,
        },
      });
      expect(await store.readBalance(accountId)).toBe(0);
    });

    it.each([1, 99])(
      "refuses %i credits as already reversed when the grant is reversed under a key no store writes",
      async (credits) => {
        const { store, accountId } = await granted(subject, 5);
        await subject.plantReversal({
          accountId,
          idempotencyKey: STRAY_REVERSAL,
          credits: 2,
          reversesKey: GRANT,
        });

        const outcome = await store.reverse(reversalOf(accountId, credits));

        expect(outcome).toEqual({ kind: "refused", code: "ALREADY_REVERSED" });
        expect(await store.readBalance(accountId)).toBe(3);
      },
    );

    it("refuses a reversal above the grant and writes nothing", async () => {
      const { store, accountId } = await granted(subject, 5);

      const outcome = await store.reverse(reversalOf(accountId, 6));

      expect(outcome).toEqual({
        kind: "refused",
        code: "REVERSAL_EXCEEDS_GRANT",
      });
      expect(await stateOf(store, accountId)).toEqual({
        balance: 5,
        entries: [grantEntry(5)],
      });
    });

    /** The one well-formed reversal of `OTHER_GRANT`. */
    function reversalOfOtherGrant(accountId: string) {
      return {
        accountId,
        idempotencyKey: OTHER_REVERSAL,
        credits: 1,
        reversesKey: OTHER_GRANT,
      };
    }

    it("refuses a reversal of a grant nothing was written for as unknown, creating no balance row", async () => {
      const accountId = subject.newAccountId();

      const outcome = await subject
        .createStore()
        .reverse(reversalOfOtherGrant(accountId));

      expect(outcome).toEqual({ kind: "refused", code: "UNKNOWN_GRANT" });
      expect(await subject.hasBalanceRow(accountId)).toBe(false);
    });

    it("refuses as unknown a grant's key that holds an entry which is not a grant", async () => {
      const { store, accountId } = await granted(subject, 5);
      await subject.plantReversal({
        accountId,
        idempotencyKey: OTHER_GRANT,
        credits: 1,
        reversesKey: GRANT,
      });

      const outcome = await store.reverse(reversalOfOtherGrant(accountId));

      expect(outcome).toEqual({ kind: "refused", code: "UNKNOWN_GRANT" });
      expect(await store.readBalance(accountId)).toBe(4);
    });

    it.each([
      ["keyed for another payment", OTHER_REVERSAL, GRANT],
      ["keyed as its own grant", GRANT, GRANT],
      ["under a spend's key", SPEND, GRANT],
      ["keyed with more after the grant's", `${REVERSAL}:2`, GRANT],
      ["of another reversal", STRAY_REVERSAL, REVERSAL],
      ["of itself", REVERSAL, REVERSAL],
      ["of a spend", "reversal:mint:attempt-1", SPEND],
    ])(
      "refuses a reversal %s as an invalid key, writing nothing",
      async (_label, idempotencyKey, reversesKey) => {
        const { store, accountId } = await granted(subject, 5);
        await store.spend({ accountId, idempotencyKey: SPEND, credits: 1 });
        await store.reverse(reversalOf(accountId, 2));
        const before = await stateOf(store, accountId);

        const outcome = await store.reverse({
          accountId,
          idempotencyKey,
          credits: 1,
          reversesKey,
        });

        expect(outcome).toEqual({
          kind: "refused",
          code: "INVALID_IDEMPOTENCY_KEY",
        });
        expect(await stateOf(store, accountId)).toEqual(before);
      },
    );

    it("refuses a reversal of another account's grant as unknown", async () => {
      const { store } = await granted(subject, 5);

      const outcome = await store.reverse(
        reversalOf(subject.newAccountId(), 1),
      );

      expect(outcome).toEqual({ kind: "refused", code: "UNKNOWN_GRANT" });
    });

    it.each([1, 2, 99])(
      "answers a conflict for %i credits under a reversal key that holds 3",
      async (credits) => {
        const { store, accountId } = await granted(subject, 5);
        await store.reverse(reversalOf(accountId, 3));
        const before = await stateOf(store, accountId);

        const outcome = await store.reverse(reversalOf(accountId, credits));

        expect(outcome).toEqual({
          kind: "refused",
          code: "IDEMPOTENCY_CONFLICT",
        });
        expect(await stateOf(store, accountId)).toEqual(before);
      },
    );

    it("answers a conflict for a reversal's key that another kind of entry holds", async () => {
      const { store, accountId } = await granted(subject, 5);
      await subject.plantGrant("own", {
        accountId,
        idempotencyKey: REVERSAL,
        credits: 3,
      });

      const outcome = await store.reverse(reversalOf(accountId, 3));

      expect(outcome).toEqual({
        kind: "refused",
        code: "IDEMPOTENCY_CONFLICT",
      });
      expect(await store.readBalance(accountId)).toBe(8);
    });

    async function spentThenReversed() {
      const { store, accountId } = await granted(subject, 5);
      const spend = { accountId, idempotencyKey: SPEND, credits: 4 };
      const reversal = reversalOf(accountId, 5);
      await store.spend(spend);
      await store.reverse(reversal);
      return { store, accountId, spend, reversal };
    }

    it("replays a spend, never calling it short, once the account is in debt", async () => {
      const { store, accountId, spend } = await spentThenReversed();

      const outcome = await store.spend(spend);

      expect(outcome).toMatchObject({ kind: "replayed" });
      expect(await store.readBalance(accountId)).toBe(-4);
    });

    it("replays a spend and a reversal at the lowest storable balance, refusing no range", async () => {
      const { store, accountId, spend, reversal } = await spentThenReversed();
      await subject.plantBalance(accountId, LOWEST_BALANCE);

      const outcomes = [
        await store.spend(spend),
        await store.reverse(reversal),
      ];

      expect(outcomes.map(({ kind }) => kind)).toEqual([
        "replayed",
        "replayed",
      ]);
      expect(await store.readBalance(accountId)).toBe(LOWEST_BALANCE);
    });

    it("reverses a grant of the longest provider and payment id once, under its 200-character key", async () => {
      const provider = `p${"-".repeat(39)}`;
      const paymentId = "I".repeat(150);
      const accountId = subject.newAccountId();
      const reversal = {
        accountId,
        idempotencyKey: reversalKeyOf(provider, paymentId),
        credits: 5,
        reversesKey: grantKeyOf(provider, paymentId),
      };
      await subject.plantGrant("own", {
        accountId,
        idempotencyKey: reversal.reversesKey,
        credits: 5,
      });
      const store = subject.createStore();

      const first = await store.reverse(reversal);
      const again = await store.reverse(reversal);

      expect(reversal.idempotencyKey).toHaveLength(200);
      expect(first).toEqual({ kind: "appended", balanceAfter: 0 });
      expect(again).toMatchObject({ kind: "replayed" });
    });

    it("takes a spent grant into debt, refuses any spend there, and lets a new grant pay it first", async () => {
      const { store, accountId } = await granted(subject, 5);
      await store.spend({ accountId, idempotencyKey: SPEND, credits: 4 });

      const reversed = await store.reverse(reversalOf(accountId, 5));
      const spend = { accountId, idempotencyKey: OTHER_SPEND, credits: 1 };
      const inDebt = await store.spend(spend);
      await subject.plantGrant("own", {
        accountId,
        idempotencyKey: OTHER_GRANT,
        credits: 5,
      });
      const paidOff = await store.spend(spend);

      expect(reversed).toEqual({ kind: "appended", balanceAfter: -4 });
      expect(inDebt).toEqual({ kind: "refused", code: "INSUFFICIENT_CREDIT" });
      expect(paidOff).toEqual({ kind: "appended", balanceAfter: 0 });
    });

    it("reaches the lowest storable balance and refuses to pass it, appending no entry", async () => {
      const { store, accountId } = await granted(subject, 5);
      await subject.plantBalance(accountId, LOWEST_BALANCE + 1);

      const past = await store.reverse(reversalOf(accountId, 2));
      const entriesAfterRefusal = await store.readLedger(accountId);
      const onto = await store.reverse(reversalOf(accountId, 1));

      expect(past).toEqual({ kind: "refused", code: "BALANCE_OUT_OF_RANGE" });
      expect(entriesAfterRefusal).toEqual([grantEntry(5)]);
      expect(onto).toEqual({ kind: "appended", balanceAfter: LOWEST_BALANCE });
      expect(await store.readBalance(accountId)).toBe(LOWEST_BALANCE);
    });
  });
}

function describeRefusedInput(subject: CreditLedgerStoreContractSubject): void {
  const invalidSpendKeys = [
    ["empty", ""],
    ["201 characters", `spend:mint:${"k".repeat(190)}`],
    ["spaced", "spend:mint:a b"],
    ["holding a NUL", "spend:mint:a\u0000b"],
    ["not text", 7],
  ] as const;
  const invalidReversalKeys = [
    ["empty", ""],
    ["201 characters", `reversal:mock:${"k".repeat(187)}`],
    ["spaced", "reversal:mock:a b"],
    ["holding a NUL", "reversal:mock:a\u0000b"],
    ["not text", 7],
  ] as const;
  const invalidGrantKeys = [
    ["empty", ""],
    ["201 characters", `grant:mock:${"k".repeat(190)}`],
    ["spaced", "grant:mock:a b"],
    ["holding a NUL", "grant:mock:a\u0000b"],
    ["not text", 7],
  ] as const;
  const invalidCredits = [0, -1, 1.5, Number.NaN, 1_000_001, "1"];

  type Sent = Partial<Record<keyof CreditReversalRequest, unknown>>;

  async function expectRefusal(
    write: "spend" | "reverse",
    code: string,
    change: Sent,
  ): Promise<void> {
    const { store, accountId } = await granted(subject, 5);
    const spend = { accountId, idempotencyKey: SPEND, credits: 1 };
    const reversal = {
      ...spend,
      idempotencyKey: REVERSAL,
      reversesKey: GRANT,
    };

    const outcome =
      write === "spend"
        ? await store.spend({ ...spend, ...change } as CreditSpendRequest)
        : await store.reverse({
            ...reversal,
            ...change,
          } as CreditReversalRequest);

    expect(outcome).toEqual({ kind: "refused", code });
    expect(await store.readLedger(accountId)).toEqual([grantEntry(5)]);
  }

  describe("input it refuses before it asks the database anything", () => {
    it.each(invalidSpendKeys)(
      "refuses a spend's key that is %s",
      async (_label, idempotencyKey) => {
        await expectRefusal("spend", "INVALID_IDEMPOTENCY_KEY", {
          idempotencyKey,
        });
      },
    );

    it.each(invalidReversalKeys)(
      "refuses a reversal's key that is %s",
      async (_label, idempotencyKey) => {
        await expectRefusal("reverse", "INVALID_IDEMPOTENCY_KEY", {
          idempotencyKey,
        });
      },
    );

    it.each(invalidGrantKeys)(
      "refuses a reversed key that is %s",
      async (_label, reversesKey) => {
        await expectRefusal("reverse", "INVALID_IDEMPOTENCY_KEY", {
          reversesKey,
        });
      },
    );

    it.each(invalidCredits)("refuses %s credits", async (credits) => {
      await expectRefusal("spend", "INVALID_CREDITS", { credits });
      await expectRefusal("reverse", "INVALID_CREDITS", { credits });
    });

    it.each(["spend", "reverse"] as const)(
      "judges the key before the credits of a %s",
      async (write) => {
        await expectRefusal(write, "INVALID_IDEMPOTENCY_KEY", {
          idempotencyKey: "",
          credits: 0,
        });
      },
    );

    it("rejects an account id of another shape on every operation, without printing it", async () => {
      const store = subject.createStore();
      const accountId = "S3cret-account";
      const write = { accountId, idempotencyKey: SPEND, credits: 1 };
      const reversal = {
        ...write,
        idempotencyKey: REVERSAL,
        reversesKey: GRANT,
      };

      const refusals = [
        () => store.readBalance(accountId),
        () => store.readLedger(accountId),
        () => store.spend(write),
        () => store.reverse(reversal),
      ];

      for (const refusal of refusals) {
        const error = await refusal().catch((failure: unknown) => failure);
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toMatch(/^Refusing to /);
        expect((error as Error).message).not.toContain("S3cret");
      }
    });

    it.each([
      ["empty", ""],
      ["spaced", "S3cret ref"],
      ["201 characters", "S3cret".padEnd(201, "r")],
      ["null", null],
    ])(
      "rejects an effect reference that is %s, writing nothing",
      async (_label, effectRef) => {
        const { store, accountId } = await granted(subject, 5);
        const request = {
          accountId,
          idempotencyKey: SPEND,
          credits: 1,
          effectRef,
        } as CreditSpendRequest;

        await expect(store.spend(request)).rejects.toThrow(
          /^Refusing to spend credits: (?!.*S3cret)/,
        );
        expect(await store.readBalance(accountId)).toBe(5);
      },
    );
  });
}

function describeTwoOrganizations(
  subject: CreditLedgerStoreContractSubject,
): void {
  describe("two organizations", () => {
    it("shows the other organization nothing of this one's account", async () => {
      const { accountId } = await granted(subject, 5);
      const rival = subject.createRivalStore();

      const state = await stateOf(rival, accountId);
      const spend = await rival.spend({
        accountId,
        idempotencyKey: SPEND,
        credits: 1,
      });
      const reversal = await rival.reverse({
        accountId,
        idempotencyKey: REVERSAL,
        credits: 1,
        reversesKey: GRANT,
      });

      expect(state).toEqual({ balance: 0, entries: [] });
      expect(spend).toEqual({ kind: "refused", code: "INSUFFICIENT_CREDIT" });
      expect(reversal).toEqual({ kind: "refused", code: "UNKNOWN_GRANT" });
    });

    it("keeps one account id and key independent in each organization", async () => {
      const { store, accountId } = await granted(subject, 5);
      const rival = subject.createRivalStore();
      await subject.plantGrant("rival", {
        accountId,
        idempotencyKey: GRANT,
        credits: 9,
      });
      await store.spend({ accountId, idempotencyKey: SPEND, credits: 1 });

      const outcome = await rival.spend({
        accountId,
        idempotencyKey: SPEND,
        credits: 2,
      });

      expect(outcome).toEqual({ kind: "appended", balanceAfter: 7 });
      expect(await store.readBalance(accountId)).toBe(4);
      expect(await rival.readLedger(accountId)).toHaveLength(2);
    });
  });
}

/** A repeat sends again a spend or reversal the ledger already holds, which two draws would rarely do. */
type Step = CreditEntry | { readonly kind: "repeat"; readonly earlier: number };

function keys(count: number, keyOf: (index: string) => string): string[] {
  return Array.from({ length: count }, (_unused, index) =>
    keyOf(String(index)),
  );
}

const GRANT_KEYS = keys(24, (index) => grantKeyOf("mock", `pay_${index}`));
const SPEND_KEYS = keys(40, (index) => spendKeyOf("pass", `attempt-${index}`));
/** The reversal the store takes for a grant's key, written out here. */
function derivedReversal(reversesKey: string, credits: number) {
  const idempotencyKey = reversesKey.replace(/^grant:/, "reversal:");
  return {
    kind: "reversal" as const,
    idempotencyKey,
    credits,
    reversesKey,
  };
}

const spendCredits = fc.integer({ min: 1, max: 8 });
const reversalCredits = fc.integer({ min: 1, max: 7 });

// A spend under no spend's key, and a reversal under a key that is not its grant's, are drawn to be refused.
const steps: fc.Arbitrary<Step> = fc.oneof(
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("grant" as const),
      idempotencyKey: fc.constantFrom(...GRANT_KEYS),
      credits: fc.integer({ min: 1, max: 6 }),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("spend" as const),
      idempotencyKey: fc.constantFrom(...SPEND_KEYS),
      credits: spendCredits,
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("spend" as const),
      idempotencyKey: fc.constantFrom(...GRANT_KEYS.slice(0, 1), "attempt-1"),
      credits: spendCredits,
    }),
  },
  {
    weight: 3,
    arbitrary: fc
      .tuple(fc.constantFrom(...GRANT_KEYS), reversalCredits)
      .map(([grantKey, credits]) => derivedReversal(grantKey, credits)),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("reversal" as const),
      idempotencyKey: fc.constantFrom(
        ...SPEND_KEYS.slice(0, 1),
        reversalKeyOf("mock", "dispute_1"),
      ),
      credits: reversalCredits,
      reversesKey: fc.constantFrom(...GRANT_KEYS),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("repeat" as const),
      earlier: fc.nat(),
    }),
  },
);

const FIRST_GRANT = grantEntry(3, grantKeyOf("mock", "pay_0"));

function entryOf(step: Step, held: readonly CreditEntry[]): CreditEntry {
  if (step.kind !== "repeat") return step;
  const writes = held.filter((entry) => entry.kind !== "grant");
  return writes[step.earlier % writes.length] ?? FIRST_GRANT;
}

/** Grants minus spends minus reversals, summed here rather than by the code under test. */
function sumOf(entries: readonly StoredCreditEntry[]): number {
  let sum = 0;
  for (const { kind, credits } of entries) {
    sum += kind === "grant" ? credits : -credits;
  }
  return sum;
}

interface SweptAccount {
  readonly store: CreditLedgerStore;
  readonly accountId: string;
  /** What the ledger must hold, appended to as the domain judges each operation. */
  readonly model: CreditEntry[];
}

/** The rules of a key's form, which the domain's judge does not know, written out here. */
function hasRefusedForm(entry: CreditEntry): boolean {
  if (entry.kind === "spend") {
    return !/^spend:(mint|copy|pass):./.test(entry.idempotencyKey);
  }
  if (entry.kind !== "reversal") return false;
  const expected = derivedReversal(entry.reversesKey, entry.credits);
  return (
    !entry.reversesKey.startsWith("grant:") ||
    entry.idempotencyKey !== expected.idempotencyKey
  );
}

/** Performs one operation, holding the store to the domain's judgement of it, and names the arm reached. */
async function perform(
  subject: CreditLedgerStoreContractSubject,
  { store, accountId, model }: SweptAccount,
  entry: CreditEntry,
): Promise<string> {
  const judgement = judgeCreditEntry(model, entry);
  if (entry.kind === "grant") {
    if (!judgement.ok || judgement.outcome !== "append") return "grant held";
    await subject.plantGrant("own", { accountId, ...entry });
    model.push(entry);
    return "grant";
  }
  const outcome =
    entry.kind === "spend"
      ? await store.spend({ accountId, ...entry })
      : await store.reverse({ accountId, ...entry });
  if (hasRefusedForm(entry)) {
    const code = "INVALID_IDEMPOTENCY_KEY";
    expect(outcome).toEqual({ kind: "refused", code });
    return `${entry.kind} ${code}`;
  }
  if (!judgement.ok) {
    expect(outcome).toEqual({ kind: "refused", code: judgement.code });
    return `${entry.kind} ${judgement.code}`;
  }
  if (judgement.outcome === "replay") {
    const stored = model.find(
      (held) => held.idempotencyKey === entry.idempotencyKey,
    );
    expect(outcome).toEqual({ kind: "replayed", entry: stored });
    return `${entry.kind} replayed`;
  }
  model.push(entry);
  const { balanceAfter } = judgement;
  expect(outcome).toEqual({ kind: "appended", balanceAfter });
  return `${entry.kind} appended`;
}

/** Runs one sequence on a new account, checks what it left, and adds the arms it reached to `reached`. */
async function sweepAccount(
  subject: CreditLedgerStoreContractSubject,
  sequence: readonly Step[],
  reached: Set<string>,
): Promise<void> {
  const account: SweptAccount = {
    store: subject.createStore(),
    accountId: subject.newAccountId(),
    model: [],
  };
  for (const step of sequence) {
    const entry = entryOf(step, account.model);
    reached.add(await perform(subject, account, entry));
    if (sumOf(account.model) < 0) reached.add("debt");
  }

  const state = await stateOf(account.store, account.accountId);
  expect(state.entries).toEqual(byKey(account.model));
  expect(state.balance).toBe(sumOf(state.entries));
  expect(await subject.hasBalanceRow(account.accountId)).toBe(
    state.entries.length > 0,
  );
}

const SWEPT_ARMS = [
  "grant",
  "spend appended",
  "spend replayed",
  "spend INSUFFICIENT_CREDIT",
  "spend IDEMPOTENCY_CONFLICT",
  "spend INVALID_IDEMPOTENCY_KEY",
  "reversal appended",
  "reversal replayed",
  "reversal UNKNOWN_GRANT",
  "reversal REVERSAL_EXCEEDS_GRANT",
  "reversal IDEMPOTENCY_CONFLICT",
  "reversal INVALID_IDEMPOTENCY_KEY",
  "debt",
];

function describeSweep(subject: CreditLedgerStoreContractSubject): void {
  describe("any sequence of grants, spends and reversals", () => {
    it(
      "judges each as the domain does and keeps the balance at grants minus spends minus reversals",
      async () => {
        const reached = new Set<string>();
        const sequences = fc.array(steps, {
          minLength: OPERATIONS_PER_RUN,
          maxLength: OPERATIONS_PER_RUN,
          size: "max",
        });

        await fc.assert(
          fc.asyncProperty(sequences, (sequence) =>
            sweepAccount(subject, sequence, reached),
          ),
          { seed: SEED, numRuns: subject.propertyRuns },
        );

        expect([...reached]).toEqual(expect.arrayContaining(SWEPT_ARMS));
      },
      subject.propertyTimeoutMs,
    );
  });
}
