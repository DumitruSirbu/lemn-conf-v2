import {
  grantKeyOf,
  judgeCreditEntry,
  reversalKeyOf,
  spendKeyOf,
} from "@lemnaria/configurator-domain";
import type { CreditEntry } from "@lemnaria/configurator-domain";
import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import type {
  CreditLedgerStore,
  CreditReversalOutcome,
  CreditReversalRequest,
  CreditSpendOutcome,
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
const OTHER_REVERSAL = reversalKeyOf("mock", "dispute_1");
/** The lowest balance the ledger stores. */
const LOWEST_BALANCE = -Number.MAX_SAFE_INTEGER;

/** Whose side of the database a row is planted on or looked for. */
export type LedgerHolder = "own" | "rival";

export interface PlantedGrant {
  readonly accountId: string;
  readonly idempotencyKey: string;
  readonly credits: number;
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
      "reversal",
      "Grant:1",
      spendKeyOf("mint", "grant:mock:pay_1"),
    ])(
      "appends a spend under %s, which is in neither namespace",
      async (idempotencyKey) => {
        const { store, accountId } = await granted(subject, 5);

        const outcome = await store.spend({
          accountId,
          idempotencyKey,
          credits: 1,
        });

        expect(outcome).toEqual({ kind: "appended", balanceAfter: 4 });
      },
    );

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
      "refuses a second reversal of %i under a new key as already reversed, after a partial first one",
      async (credits) => {
        const { store, accountId } = await granted(subject, 5);
        await store.reverse(reversalOf(accountId, 2));

        const outcome = await store.reverse({
          ...reversalOf(accountId, credits),
          idempotencyKey: OTHER_REVERSAL,
        });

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

    it.each([
      ["names nothing", OTHER_GRANT],
      ["names a spend", SPEND],
    ])(
      "refuses a reversal whose key %s as an unknown grant",
      async (_label, reversesKey) => {
        const { store, accountId } = await granted(subject, 5);
        await store.spend({ accountId, idempotencyKey: SPEND, credits: 1 });

        const outcome = await store.reverse({
          ...reversalOf(accountId, 1),
          reversesKey,
        });

        expect(outcome).toEqual({ kind: "refused", code: "UNKNOWN_GRANT" });
        expect(await store.readBalance(accountId)).toBe(4);
      },
    );

    it("refuses a reversal of another account's grant as unknown", async () => {
      const { store } = await granted(subject, 5);

      const outcome = await store.reverse(
        reversalOf(subject.newAccountId(), 1),
      );

      expect(outcome).toEqual({ kind: "refused", code: "UNKNOWN_GRANT" });
    });

    it.each([
      ["another amount", { credits: 2 }],
      ["another grant", { reversesKey: OTHER_GRANT }],
      ["a spend's key", { idempotencyKey: SPEND }],
    ])(
      "answers a conflict for %s under a key already held",
      async (_label, change) => {
        const { store, accountId } = await granted(subject, 5);
        await store.spend({ accountId, idempotencyKey: SPEND, credits: 1 });
        await store.reverse(reversalOf(accountId, 3));
        const before = await stateOf(store, accountId);

        const outcome = await store.reverse({
          ...reversalOf(accountId, 3),
          ...change,
        });

        expect(outcome).toEqual({
          kind: "refused",
          code: "IDEMPOTENCY_CONFLICT",
        });
        expect(await stateOf(store, accountId)).toEqual(before);
      },
    );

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
  const invalidKeys = [
    ["empty", ""],
    ["201 characters", "k".repeat(201)],
    ["spaced", "a b"],
    ["holding a NUL", "a\u0000b"],
    ["not text", 7],
  ] as const;
  const invalidCredits = [0, -1, 1.5, Number.NaN, 1_000_001, "1"];

  async function expectRefusal(
    code: string,
    request: Partial<Record<keyof CreditReversalRequest, unknown>>,
  ): Promise<void> {
    const { store, accountId } = await granted(subject, 5);
    const valid = {
      accountId,
      idempotencyKey: SPEND,
      credits: 1,
      reversesKey: GRANT,
    };
    const sent = { ...valid, ...request } as CreditReversalRequest;

    const outcomes: (CreditSpendOutcome | CreditReversalOutcome)[] = [
      await store.reverse(sent),
    ];
    if (!("reversesKey" in request)) outcomes.push(await store.spend(sent));

    for (const outcome of outcomes) {
      expect(outcome).toEqual({ kind: "refused", code });
    }
    expect(await store.readLedger(accountId)).toEqual([grantEntry(5)]);
  }

  describe("input it refuses before it asks the database anything", () => {
    it.each(invalidKeys)("refuses a key that is %s", async (_label, key) => {
      await expectRefusal("INVALID_IDEMPOTENCY_KEY", { idempotencyKey: key });
    });

    it.each(invalidKeys)(
      "refuses a reversed key that is %s",
      async (_label, key) => {
        await expectRefusal("INVALID_IDEMPOTENCY_KEY", { reversesKey: key });
      },
    );

    it.each(invalidCredits)("refuses %s credits", async (credits) => {
      await expectRefusal("INVALID_CREDITS", { credits });
    });

    it("judges the key before the credits", async () => {
      await expectRefusal("INVALID_IDEMPOTENCY_KEY", {
        idempotencyKey: "",
        credits: 0,
      });
    });

    it("rejects an account id of another shape on every operation, without printing it", async () => {
      const store = subject.createStore();
      const accountId = "S3cret-account";
      const write = { accountId, idempotencyKey: SPEND, credits: 1 };

      const refusals = [
        () => store.readBalance(accountId),
        () => store.readLedger(accountId),
        () => store.spend(write),
        () => store.reverse({ ...write, reversesKey: GRANT }),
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
const REVERSAL_KEYS = keys(40, (index) =>
  reversalKeyOf("mock", `dispute_${index}`),
);

// Each kind draws mostly its own keys, and sometimes another's, so conflicts and unknown grants are drawn too.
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
      credits: fc.integer({ min: 1, max: 5 }),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("reversal" as const),
      idempotencyKey: fc.constantFrom(
        ...REVERSAL_KEYS,
        ...SPEND_KEYS.slice(0, 1),
      ),
      credits: fc.integer({ min: 1, max: 7 }),
      reversesKey: fc.constantFrom(...GRANT_KEYS, ...SPEND_KEYS.slice(0, 1)),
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
  "reversal appended",
  "reversal replayed",
  "reversal UNKNOWN_GRANT",
  "reversal ALREADY_REVERSED",
  "reversal REVERSAL_EXCEEDS_GRANT",
  "reversal IDEMPOTENCY_CONFLICT",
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
