// Adversarial pass over M22 W2-A, adding only what `support/credit-ledger-contract.ts` does not draw. That suite
// predicts outcomes with `judgeCreditEntry`, the function the fake judges with; the sweep here predicts them itself.
import {
  grantKeyOf,
  reversalKeyOf,
  spendKeyOf,
} from "@lemnaria/configurator-domain";
import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import type {
  CreditReversalRequest,
  CreditSpendRequest,
  StoredCreditEntry,
} from "../src/credit-ledger-store.js";
import { FakeBillingTables } from "../src/fake-billing-tables.js";
import { FakeCreditLedgerStore } from "../src/fake-credit-ledger-store.js";
import { generateAccountId } from "../src/generate-account-id.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./support/fake-organizations.js";

const LOWEST_BALANCE = -Number.MAX_SAFE_INTEGER;
const LARGEST_CREDITS = 1_000_000;
const GRANT = grantKeyOf("mock", "pay_1");
const SPEND = spendKeyOf("mint", "attempt-1");
const OTHER_SPEND = spendKeyOf("mint", "attempt-2");
const REVERSAL = reversalKeyOf("mock", "pay_1");
const OTHER_REVERSAL = reversalKeyOf("mock", "dispute_1");

/** A store of organization A over a new account in new tables, already granted `credits` under `key`. */
function granted(credits: number, key = GRANT) {
  const tables = new FakeBillingTables();
  const store = new FakeCreditLedgerStore(FAKE_ORGANIZATION_A, tables);
  const accountId = generateAccountId();
  const account = { organizationId: FAKE_ORGANIZATION_A, accountId };
  tables.append(account, { kind: "grant", idempotencyKey: key, credits });
  return { tables, store, accountId, account };
}

describe("keys that name the wrong kind of entry", () => {
  async function reversedOnce() {
    const ledger = granted(5);
    await ledger.store.reverse({
      accountId: ledger.accountId,
      idempotencyKey: REVERSAL,
      credits: 2,
      reversesKey: GRANT,
    });
    return ledger;
  }

  it.each([
    ["a reversal of a reversal", OTHER_REVERSAL, REVERSAL, "UNKNOWN_GRANT"],
    ["a reversal of itself", OTHER_REVERSAL, OTHER_REVERSAL, "UNKNOWN_GRANT"],
    ["a reversal keyed as its own grant", GRANT, GRANT, "IDEMPOTENCY_CONFLICT"],
  ])(
    "refuses %s and writes nothing",
    async (_label, idempotencyKey, reversesKey, code) => {
      const { store, accountId } = await reversedOnce();

      const outcome = await store.reverse({
        accountId,
        idempotencyKey,
        credits: 1,
        reversesKey,
      });

      expect(outcome).toEqual({ kind: "refused", code });
      expect(await store.readBalance(accountId)).toBe(3);
      expect(await store.readLedger(accountId)).toHaveLength(2);
    },
  );
});

describe("a replay after the account has moved on", () => {
  async function spentThenReversed() {
    const ledger = granted(5);
    const { store, accountId } = ledger;
    const spend = { accountId, idempotencyKey: SPEND, credits: 4 };
    const reversal = {
      accountId,
      idempotencyKey: REVERSAL,
      credits: 5,
      reversesKey: GRANT,
    };
    await store.spend(spend);
    await store.reverse(reversal);
    return { ...ledger, spend, reversal };
  }

  it("answers a replayed spend, never insufficient, once the account is in debt", async () => {
    const { store, accountId, spend } = await spentThenReversed();

    const outcome = await store.spend(spend);

    expect(outcome).toMatchObject({ kind: "replayed" });
    expect(await store.readBalance(accountId)).toBe(-4);
  });

  it("answers replays, not a range refusal, at the lowest storable balance", async () => {
    const { tables, store, account, spend, reversal } =
      await spentThenReversed();
    tables.plantBalance(account, LOWEST_BALANCE);

    const outcomes = [await store.spend(spend), await store.reverse(reversal)];

    expect(outcomes.map(({ kind }) => kind)).toEqual(["replayed", "replayed"]);
  });

  it("keeps a spend that bought nothing that way when the repeat names something", async () => {
    const { store, accountId } = granted(2);
    const spend = { accountId, idempotencyKey: SPEND, credits: 1 };
    await store.spend(spend);

    const outcome = await store.spend({ ...spend, effectRef: "design-late" });

    expect(outcome).toStrictEqual({
      kind: "replayed",
      entry: { kind: "spend", idempotencyKey: SPEND, credits: 1 },
    });
  });
});

describe("the largest values the store accepts", () => {
  it("writes, reads back and replays 1,000,000 credits under a 200-character key and effect reference", async () => {
    const { store, accountId } = granted(LARGEST_CREDITS);
    const spend = {
      accountId,
      idempotencyKey: spendKeyOf(
        "copy",
        "s".repeat(200 - "spend:copy:".length),
      ),
      credits: LARGEST_CREDITS,
      effectRef: "e".repeat(200),
    };

    const first = await store.spend(spend);
    const again = await store.spend(spend);

    const entry = {
      kind: "spend",
      idempotencyKey: spend.idempotencyKey,
      credits: LARGEST_CREDITS,
      effectRef: spend.effectRef,
    };
    expect(spend.idempotencyKey).toHaveLength(200);
    expect(first).toEqual({ kind: "appended", balanceAfter: 0 });
    expect(again).toEqual({ kind: "replayed", entry });
    expect(await store.readLedger(accountId)).toContainEqual(entry);
  });

  it("reverses a grant composed from the longest provider and payment id, under its 200-character key", async () => {
    const provider = `p${"-".repeat(39)}`;
    const paymentId = "I".repeat(150);
    const grantKey = grantKeyOf(provider, paymentId);
    const { store, accountId } = granted(5, grantKey);
    const reversal = {
      accountId,
      idempotencyKey: reversalKeyOf(provider, paymentId),
      credits: 5,
      reversesKey: grantKey,
    };

    const first = await store.reverse(reversal);
    const again = await store.reverse(reversal);

    expect(reversal.idempotencyKey).toHaveLength(200);
    expect(first).toEqual({ kind: "appended", balanceAfter: 0 });
    expect(again).toMatchObject({ kind: "replayed" });
  });
});

describe("what a caller cannot bring about", () => {
  it("stores a plain spend of its own organization whatever else the request carries", async () => {
    const { tables, store, accountId } = granted(5);
    const smuggled = {
      accountId,
      idempotencyKey: SPEND,
      credits: 1,
      kind: "grant",
      reversesKey: GRANT,
      organizationId: FAKE_ORGANIZATION_B,
    } as CreditSpendRequest;

    const outcome = await store.spend(smuggled);

    expect(outcome).toEqual({ kind: "appended", balanceAfter: 4 });
    expect((await store.readLedger(accountId))[1]).toStrictEqual({
      kind: "spend",
      idempotencyKey: SPEND,
      credits: 1,
    });
    expect(
      tables.hasBalanceRow({
        organizationId: FAKE_ORGANIZATION_B,
        accountId,
      }),
    ).toBe(false);
  });

  it("creates no balance row by a refused reversal", async () => {
    const tables = new FakeBillingTables();
    const store = new FakeCreditLedgerStore(FAKE_ORGANIZATION_A, tables);
    const accountId = generateAccountId();

    await store.reverse({
      accountId,
      idempotencyKey: REVERSAL,
      credits: 1,
      reversesKey: GRANT,
    });

    expect(
      tables.hasBalanceRow({
        organizationId: FAKE_ORGANIZATION_A,
        accountId,
      }),
    ).toBe(false);
  });

  it.each([
    ["one key", () => SPEND, "replayed"],
    [
      "ten keys",
      (index: number) => spendKeyOf("pass", String(index)),
      "refused",
    ],
  ])(
    "spends the last credit once across ten concurrent calls under %s",
    async (_label, keyOf, others) => {
      const { store, accountId } = granted(1);

      const outcomes = await Promise.all(
        Array.from({ length: 10 }, (_unused, index) =>
          store.spend({ accountId, idempotencyKey: keyOf(index), credits: 1 }),
        ),
      );

      const kinds = outcomes.map(({ kind }) => kind);
      expect(kinds).toEqual(["appended", ...Array<string>(9).fill(others)]);
      expect(await store.readBalance(accountId)).toBe(0);
      expect(await store.readLedger(accountId)).toHaveLength(2);
    },
  );
});

// Two organizations, two account ids shared between them, and one small pool of keys, so every scoping mistake and
// every collision is likely. The expected answer is computed here from M22's rules, not by the domain's judge.
type Operation =
  | { readonly kind: "grant"; readonly key: string; readonly credits: number }
  | { readonly kind: "spend"; readonly key: string; readonly credits: number }
  | {
      readonly kind: "reversal";
      readonly key: string;
      readonly credits: number;
      readonly reversesKey: string;
    };

type Step = Operation & { readonly holder: number };

const ACCOUNT_IDS = [generateAccountId(), generateAccountId()];
const HOLDERS = [FAKE_ORGANIZATION_A, FAKE_ORGANIZATION_B].flatMap(
  (organizationId) =>
    ACCOUNT_IDS.map((accountId) => ({ organizationId, accountId })),
);
const GRANT_KEYS = [GRANT, grantKeyOf("mock", "pay_2")];
const SPEND_KEYS = [SPEND, OTHER_SPEND, spendKeyOf("copy", "attempt-1")];
const REVERSAL_KEYS = [REVERSAL, OTHER_REVERSAL];

const holder = fc.integer({ min: 0, max: HOLDERS.length - 1 });
const credits = fc.integer({ min: 1, max: 6 });
const steps: fc.Arbitrary<Step> = fc.oneof(
  fc.record({
    holder,
    credits,
    kind: fc.constant("grant" as const),
    key: fc.constantFrom(...GRANT_KEYS),
  }),
  fc.record({
    holder,
    credits,
    kind: fc.constant("spend" as const),
    key: fc.constantFrom(...SPEND_KEYS, GRANT, REVERSAL),
  }),
  fc.record({
    holder,
    credits,
    kind: fc.constant("reversal" as const),
    key: fc.constantFrom(...REVERSAL_KEYS, SPEND, GRANT),
    reversesKey: fc.constantFrom(...GRANT_KEYS, SPEND, REVERSAL),
  }),
);

function balanceOfModel(entries: readonly StoredCreditEntry[]): number {
  return entries.reduce(
    (sum, entry) =>
      sum + (entry.kind === "grant" ? entry.credits : -entry.credits),
    0,
  );
}

function reversedKeyOf(value: StoredCreditEntry | Operation): string {
  return "reversesKey" in value ? value.reversesKey : "";
}

function refusalExpected(
  entries: readonly StoredCreditEntry[],
  operation: Operation,
): string | undefined {
  if (operation.kind === "spend") {
    return operation.credits > balanceOfModel(entries)
      ? "INSUFFICIENT_CREDIT"
      : undefined;
  }
  const target = reversedKeyOf(operation);
  const grant = entries.find(
    (entry) => entry.kind === "grant" && entry.idempotencyKey === target,
  );
  if (!grant) return "UNKNOWN_GRANT";
  if (entries.some((entry) => reversedKeyOf(entry) === target)) {
    return "ALREADY_REVERSED";
  }
  return operation.credits > grant.credits
    ? "REVERSAL_EXCEEDS_GRANT"
    : undefined;
}

function entryOf(operation: Operation): StoredCreditEntry {
  const { key: idempotencyKey, credits } = operation;
  if (operation.kind !== "reversal") {
    return { kind: operation.kind, idempotencyKey, credits };
  }
  const { kind, reversesKey } = operation;
  return { kind, idempotencyKey, credits, reversesKey };
}

/** What the port must answer, appending to the model what it must have appended. */
function expectedOutcome(
  entries: StoredCreditEntry[],
  operation: Operation,
): object {
  // A spend takes no key of a grant's or a reversal's namespace.
  if (operation.kind === "spend" && /^(grant|reversal):/.test(operation.key)) {
    return { kind: "refused", code: "INVALID_IDEMPOTENCY_KEY" };
  }
  const held = entries.find((entry) => entry.idempotencyKey === operation.key);
  if (held) {
    const isSame =
      held.kind === operation.kind &&
      held.credits === operation.credits &&
      reversedKeyOf(held) === reversedKeyOf(operation);
    return isSame
      ? { kind: "replayed", entry: held }
      : { kind: "refused", code: "IDEMPOTENCY_CONFLICT" };
  }
  const code = refusalExpected(entries, operation);
  if (code) return { kind: "refused", code };
  entries.push(entryOf(operation));
  return { kind: "appended", balanceAfter: balanceOfModel(entries) };
}

function itemAt<Item>(items: readonly Item[], index: number): Item {
  const item = items[index];
  if (item === undefined) throw new Error(`No item at ${String(index)}`);
  return item;
}

function send(tables: FakeBillingTables, step: Step): Promise<object> {
  const { organizationId, accountId } = itemAt(HOLDERS, step.holder);
  const store = new FakeCreditLedgerStore(organizationId, tables);
  const request = {
    accountId,
    idempotencyKey: step.key,
    credits: step.credits,
  };
  if (step.kind !== "reversal") return store.spend(request);
  const reversal: CreditReversalRequest = {
    ...request,
    reversesKey: step.reversesKey,
  };
  return store.reverse(reversal);
}

async function expectEveryHolderToMatch(
  tables: FakeBillingTables,
  model: readonly StoredCreditEntry[][],
): Promise<void> {
  for (const [index, holderOf] of HOLDERS.entries()) {
    const store = new FakeCreditLedgerStore(holderOf.organizationId, tables);
    const entries = itemAt(model, index);
    expect(await store.readLedger(holderOf.accountId)).toEqual(entries);
    expect(await store.readBalance(holderOf.accountId)).toBe(
      balanceOfModel(entries),
    );
    expect(tables.hasBalanceRow(holderOf)).toBe(entries.length > 0);
  }
}

async function apply(
  tables: FakeBillingTables,
  model: StoredCreditEntry[][],
  step: Step,
): Promise<string> {
  const entries = itemAt(model, step.holder);
  if (step.kind === "grant") {
    if (entries.some((entry) => entry.idempotencyKey === step.key)) {
      return "grant held";
    }
    tables.append(itemAt(HOLDERS, step.holder), entryOf(step));
    entries.push(entryOf(step));
    return "grant";
  }
  const expected = expectedOutcome(entries, step) as {
    readonly kind: string;
    readonly code?: string;
  };
  expect(await send(tables, step)).toEqual(expected);
  return `${step.kind} ${expected.code ?? expected.kind}`;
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
  "reversal ALREADY_REVERSED",
  "reversal REVERSAL_EXCEEDS_GRANT",
  "reversal IDEMPOTENCY_CONFLICT",
  "debt",
];

async function sweep(
  sequence: readonly Step[],
  reached: Set<string>,
): Promise<void> {
  const tables = new FakeBillingTables();
  const model: StoredCreditEntry[][] = HOLDERS.map(() => []);

  for (const step of sequence) {
    reached.add(await apply(tables, model, step));
    if (model.some((entries) => balanceOfModel(entries) < 0)) {
      reached.add("debt");
    }
    await expectEveryHolderToMatch(tables, model);
  }
}

describe("interleaved sequences over two organizations and two shared account ids", () => {
  it("answer each operation by its own holder's ledger alone and leave the other three untouched", async () => {
    const reached = new Set<string>();
    const sequences = fc.array(steps, { maxLength: 60, size: "max" });

    await fc.assert(
      fc.asyncProperty(sequences, (sequence) => sweep(sequence, reached)),
      { seed: 22022, numRuns: 300 },
    );

    expect([...reached]).toEqual(expect.arrayContaining(SWEPT_ARMS));
  });
});
