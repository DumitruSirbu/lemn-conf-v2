// M22 W2-C, adversarial QA: `NeonCreditLedgerStore` over a driver that answers anything at all.
// `credit-ledger-statements.test.ts` scripts one bad first reply at a time. This file fails the later sends, sweeps
// arbitrary replies and requests, and asks what the store may claim from each.
import {
  grantKeyOf,
  reversalKeyOf,
  spendKeyOf,
} from "@lemnaria/configurator-domain";
import { fc } from "@fast-check/vitest";
import { NeonDbError } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";

import { spendCreditsStatement } from "../src/credit-ledger-statements.js";
import { CreditLedgerStoreError } from "../src/credit-ledger-store.js";
import type { CreditSpendRequest } from "../src/credit-ledger-store.js";
import { NeonCreditLedgerStore } from "../src/neon-credit-ledger-store.js";
import type { Row } from "../src/neon-row-guards.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import {
  asNeonExecutor,
  newRecordingExecutor,
} from "./support/recording-scoped-executor.js";

const ORGANIZATION = parseOrganizationId(73_162);
const ACCOUNT_ID = "A".repeat(21);
const GRANT = grantKeyOf("mock", "pay_1");
const REVERSAL = reversalKeyOf("mock", "pay_1");
const SPEND = spendKeyOf("mint", "attempt-1");
const ANOTHER_SPEND = spendKeyOf("mint", "attempt-2");
const CREDITS = 3;
const SEED = 20270101;
const RUNS = 6_000;

const spendRequest = {
  accountId: ACCOUNT_ID,
  idempotencyKey: SPEND,
  credits: CREDITS,
};
const reversalRequest = {
  accountId: ACCOUNT_ID,
  idempotencyKey: REVERSAL,
  credits: CREDITS,
  reversesKey: GRANT,
};

/** Rows to answer with, or a value for the driver to throw. */
type Reply = { readonly rows: readonly Row[] } | { readonly thrown: unknown };

const rows = (...replied: Row[]): Reply => ({ rows: replied });
const thrown = (failure: unknown): Reply => ({ thrown: failure });

/** A store whose sends are answered in turn; a send past the script is itself a driver failure, and counted. */
function storeAnswering(...replies: readonly Reply[]) {
  const pending = [...replies];
  const { executor, transactions } = newRecordingExecutor(ORGANIZATION, () => {
    const reply =
      pending.shift() ?? thrown(new Error("a send nobody scripted"));
    if ("thrown" in reply) throw reply.thrown;
    return [[], reply.rows];
  });
  const store = new NeonCreditLedgerStore(asNeonExecutor(executor));
  return { store, transactions, pending };
}

const NO_ENTRY = {
  idempotency_key: null,
  kind: null,
  credits: null,
  reverses_key: null,
  effect_ref: null,
};

function answered(outcome: string, balance: string | null = "0"): Reply {
  return rows({ ...NO_ENTRY, outcome, balance });
}

function entryRow(
  idempotencyKey: string,
  kind: string,
  credits: number,
  reversesKey: string | null = null,
): Row {
  return {
    idempotency_key: idempotencyKey,
    kind,
    credits,
    reverses_key: reversesKey,
    effect_ref: null,
  };
}

const GRANT_ROW = entryRow(GRANT, "grant", 5);
const SPEND_ROW = entryRow(SPEND, "spend", CREDITS);
const REVERSAL_ROW = entryRow(REVERSAL, "reversal", CREDITS, GRANT);

function driverError(code: string, constraint?: string): NeonDbError {
  const error = new NeonDbError("S3cret driver text");
  error.code = code;
  if (constraint !== undefined) error.constraint = constraint;
  return error;
}

/** Failures the executor sends only once. */
const LASTING_FAILURES: readonly (readonly [string, unknown])[] = [
  ["a connection cut mid-reply", new TypeError("terminated")],
  ["a serialization failure", driverError("40001")],
  ["a deadlock", driverError("40P01")],
  ["a unique violation", driverError("23505", "credit_ledger_entries_pkey")],
  ["a missing grant", driverError("42501")],
  ["a thrown string", "S3cret"],
  ["a thrown null", null],
];

describe("a write whose send fails for good", () => {
  it.each(LASTING_FAILURES)(
    "is a store error sent once, never a refusal: %s",
    async (_label, failure) => {
      const spending = storeAnswering(thrown(failure));
      const reversing = storeAnswering(thrown(failure));

      await expect(spending.store.spend(spendRequest)).rejects.toThrow(
        CreditLedgerStoreError,
      );
      await expect(reversing.store.reverse(reversalRequest)).rejects.toThrow(
        CreditLedgerStoreError,
      );
      expect(spending.transactions).toHaveLength(1);
      expect(reversing.transactions).toHaveLength(1);
    },
  );
});

// The port promises a `ReducedCause`. The executor's own error holds no driver text either, so the absence of the
// driver's message alone does not show which of the two the store kept.
describe("the cause on a store error", () => {
  it("is the reduced facts of the driver's failure and nothing else", async () => {
    const violation = driverError("23505", "credit_ledger_entries_pkey");
    const spending = storeAnswering(thrown(violation)).store.spend(
      spendRequest,
    );

    const error = await spending.catch((failure: unknown) => failure);

    expect((error as Error).cause).toStrictEqual({
      name: "NeonDbError",
      code: "23505",
      constraint: "credit_ledger_entries_pkey",
    });
  });
});

const UNREADABLE_SECOND_READS: readonly (readonly [string, Reply])[] = [
  ["fails", thrown(new TypeError("terminated"))],
  ["holds an unreadable row", rows({ ...SPEND_ROW, kind: "gift" })],
];

describe("a second read that gives no answer is a store error, never a refusal", () => {
  it.each(UNREADABLE_SECOND_READS)(
    "after a spend's insufficient or raced, when it %s",
    async (_label, second) => {
      for (const outcome of ["insufficient", "raced"]) {
        const { store } = storeAnswering(answered(outcome), second);

        await expect(store.spend(spendRequest)).rejects.toThrow(
          CreditLedgerStoreError,
        );
      }
    },
  );

  it.each(UNREADABLE_SECOND_READS)(
    "after a reversal's unknown_grant or raced, when it %s",
    async (_label, second) => {
      for (const outcome of ["unknown_grant", "raced"]) {
        const { store, transactions } = storeAnswering(
          answered(outcome),
          second,
        );

        await expect(store.reverse(reversalRequest)).rejects.toThrow(
          CreditLedgerStoreError,
        );
        expect(transactions).toHaveLength(2);
      }
    },
  );
});

describe("the reversal sent again for a grant the second read found", () => {
  const sentAgain = (second: Reply) =>
    storeAnswering(answered("unknown_grant"), rows(GRANT_ROW), second).store;

  it.each([
    [
      "the entry it holds",
      rows({ ...REVERSAL_ROW, outcome: "existing", balance: null }),
      {
        kind: "replayed",
        entry: {
          kind: "reversal",
          idempotencyKey: REVERSAL,
          credits: CREDITS,
          reversesKey: GRANT,
        },
      },
    ],
    [
      "already_reversed",
      answered("already_reversed"),
      { kind: "refused", code: "ALREADY_REVERSED" },
    ],
    [
      "exceeds_grant",
      answered("exceeds_grant"),
      { kind: "refused", code: "REVERSAL_EXCEEDS_GRANT" },
    ],
    [
      "the range check",
      thrown(driverError("23514", "credit_balances_balance_is_safe")),
      { kind: "refused", code: "BALANCE_OUT_OF_RANGE" },
    ],
  ])("is answered from %s", async (_label, second, expected) => {
    expect(await sentAgain(second).reverse(reversalRequest)).toEqual(expected);
  });

  it("is a store error when it fails", async () => {
    const store = sentAgain(thrown(new TypeError("terminated")));

    await expect(store.reverse(reversalRequest)).rejects.toThrow(
      CreditLedgerStoreError,
    );
  });
});

// W2-2: a reply of two rows is a store error, and no method answers a replay when no identical entry exists under the
// key. An entry's identity (`isSameCreditEntry`) leaves the key out, so the store's own reading of a row is the only
// guard behind the statement's key predicate.
describe("a write replays only the one entry held under its own key (W2-2)", () => {
  const foreign = entryRow(ANOTHER_SPEND, "spend", CREDITS);
  const foreignReversal = entryRow(
    reversalKeyOf("mock", "dispute_1"),
    "reversal",
    CREDITS,
    GRANT,
  );
  const existing = (row: Row) =>
    rows({ ...row, outcome: "existing", balance: "0" });

  it.each([
    [
      "a spend's second read answers an entry under another key",
      "spend",
      [answered("insufficient"), rows(foreign)],
    ],
    [
      "a spend's second read answers two rows",
      "spend",
      [answered("raced"), rows(SPEND_ROW, foreign)],
    ],
    [
      "a spend answers an existing entry under another key",
      "spend",
      [existing(foreign)],
    ],
    [
      "a reversal answers an existing entry under another key",
      "reverse",
      [existing(foreignReversal)],
    ],
  ])("is a store error when %s", async (_label, write, replies) => {
    const { store } = storeAnswering(...replies);

    const writing =
      write === "spend"
        ? store.spend(spendRequest)
        : store.reverse(reversalRequest);

    await expect(writing).rejects.toThrow(CreditLedgerStoreError);
  });
});

const outcomeNames = fc.constantFrom<unknown>(
  "appended",
  "existing",
  "insufficient",
  "raced",
  "unknown_grant",
  "already_reversed",
  "exceeds_grant",
  "granted",
  "APPENDED",
  "",
  null,
  undefined,
);
const balances = fc.constantFrom<unknown>(
  "0",
  "2",
  "-4",
  "9007199254740991",
  "9007199254740993",
  "-0",
  "02",
  "2.0",
  "1e3",
  " 2",
  "",
  2,
  null,
  undefined,
);
const STRAY_ROW = entryRow(
  reversalKeyOf("mock", "dispute_1"),
  "reversal",
  1,
  GRANT,
);
// No row here is the identical entry under another key: that is the block above. The stray reversal is another amount.
const entryColumns = fc.constantFrom<Row>(
  NO_ENTRY,
  GRANT_ROW,
  SPEND_ROW,
  REVERSAL_ROW,
  { ...SPEND_ROW, credits: 1 },
  { ...SPEND_ROW, credits: "3" },
  { ...SPEND_ROW, kind: "grant" },
  { ...REVERSAL_ROW, credits: 1 },
  { ...REVERSAL_ROW, reverses_key: null },
  STRAY_ROW,
  {},
);
const anyRow: fc.Arbitrary<Row> = fc
  .record({ entry: entryColumns, outcome: outcomeNames, balance: balances })
  .map(({ entry, outcome, balance }) => ({ ...entry, outcome, balance }));
const anyReply: fc.Arbitrary<Reply> = fc.oneof(
  { weight: 8, arbitrary: anyRow.map((row) => rows(row)) },
  // A second read that finds nothing is what a short spend and an unknown grant are answered from.
  { weight: 3, arbitrary: fc.constant(rows()) },
  { weight: 1, arbitrary: anyRow.map((row) => rows(row, row)) },
  { weight: 1, arbitrary: fc.constant(thrown(new TypeError("terminated"))) },
  {
    weight: 1,
    arbitrary: fc.constant(
      thrown(driverError("23514", "credit_balances_balance_is_safe")),
    ),
  },
);
const anyScript = fc.array(anyReply, { minLength: 1, maxLength: 4 });

const CANONICAL_INTEGER = /^(0|-?[1-9][0-9]*)$/;

interface Claim {
  readonly write: "spend" | "reverse";
  readonly script: readonly Reply[];
  readonly sent: number;
}

/** The sends alternate: a write, its second read, the write again, its second read. */
function repliesSent({ script, sent }: Claim) {
  const made = script.slice(0, sent);
  return {
    lastWrite: made[sent >= 3 ? 2 : 0],
    reads: made.filter((_reply, index) => index % 2 === 1),
    all: made,
  };
}

function rowsIn(replies: readonly (Reply | undefined)[]): Row[] {
  return replies.flatMap((reply) =>
    reply !== undefined && "rows" in reply ? [...reply.rows] : [],
  );
}

/** The outcome each refusal is read from, where one write reply alone states it. */
const STATED_BY: Readonly<Record<string, string>> = {
  INSUFFICIENT_CREDIT: "insufficient",
  UNKNOWN_GRANT: "unknown_grant",
  REVERSAL_EXCEEDS_GRANT: "exceeds_grant",
};

function expectTheRefusalToBeStated(code: string, claim: Claim): void {
  const { lastWrite, reads, all } = repliesSent(claim);
  const written = rowsIn([lastWrite]);
  if (code === "ALREADY_REVERSED") {
    const isStated = written.some(
      (row) => row["outcome"] === "already_reversed",
    );
    const isRead = rowsIn(reads).some(
      (row) => row["idempotency_key"] === STRAY_ROW["idempotency_key"],
    );
    expect(isStated || isRead).toBe(true);
  } else if (code === "IDEMPOTENCY_CONFLICT") {
    expect(
      rowsIn(all).some((row) => typeof row["idempotency_key"] === "string"),
    ).toBe(true);
  } else if (code === "BALANCE_OUT_OF_RANGE") {
    expect(lastWrite).toHaveProperty(
      "thrown.constraint",
      "credit_balances_balance_is_safe",
    );
  } else {
    expect(written.map((row) => row["outcome"])).toContain(STATED_BY[code]);
  }
}

/** A success or a refusal is claimed only from a reply that states it. */
function expectTheRepliesToState(
  outcome: { kind: string; code?: string; balanceAfter?: number },
  claim: Claim,
): void {
  const { lastWrite, all } = repliesSent(claim);
  if (outcome.kind === "appended") {
    const balance = String(outcome.balanceAfter);
    expect(balance).toMatch(CANONICAL_INTEGER);
    expect(Number.isSafeInteger(outcome.balanceAfter)).toBe(true);
    expect(rowsIn([lastWrite])).toContainEqual(
      expect.objectContaining({ outcome: "appended", balance }),
    );
  } else if (outcome.kind === "replayed") {
    const held = claim.write === "spend" ? SPEND_ROW : REVERSAL_ROW;
    expect(rowsIn(all)).toContainEqual(expect.objectContaining(held));
  } else {
    expectTheRefusalToBeStated(String(outcome.code), claim);
  }
}

const SWEPT_ARMS = [
  "spend appended",
  "spend replayed",
  "spend INSUFFICIENT_CREDIT",
  "spend IDEMPOTENCY_CONFLICT",
  "spend store error",
  "reverse appended",
  "reverse replayed",
  "reverse UNKNOWN_GRANT",
  "reverse ALREADY_REVERSED",
  "reverse REVERSAL_EXCEEDS_GRANT",
  "reverse IDEMPOTENCY_CONFLICT",
  "reverse BALANCE_OUT_OF_RANGE",
  "reverse store error",
];
const FLOOR_PER_ARM = 10;

describe("any replies at all", () => {
  it("end in a store error or an outcome the replies state, and never in a fifth send", async () => {
    const reached = new Map<string, number>();
    const writes = fc.constantFrom("spend" as const, "reverse" as const);

    await fc.assert(
      fc.asyncProperty(writes, anyScript, async (write, script) => {
        const { store, transactions } = storeAnswering(...script);
        let name: string;
        try {
          const outcome =
            write === "spend"
              ? await store.spend(spendRequest)
              : await store.reverse(reversalRequest);
          name = outcome.kind === "refused" ? outcome.code : outcome.kind;
          const sent = transactions.length;
          expectTheRepliesToState(outcome, { write, script, sent });
        } catch (failure) {
          if (!(failure instanceof CreditLedgerStoreError)) throw failure;
          name = "store error";
        }
        expect(transactions.length).toBeLessThanOrEqual(4);
        const arm = `${write} ${name}`;
        reached.set(arm, (reached.get(arm) ?? 0) + 1);
      }),
      { seed: SEED, numRuns: RUNS },
    );

    const thin = SWEPT_ARMS.filter(
      (arm) => (reached.get(arm) ?? 0) < FLOOR_PER_ARM,
    ).map((arm) => `${arm}: ${String(reached.get(arm) ?? 0)}`);
    expect(thin).toEqual([]);
  });
});

// What a request may hold, written out here and not taken from the code under test.
const ACCOUNT_SHAPE = /^[A-Za-z0-9_-]{21}$/;
const SPEND_KEY_SHAPE = /^spend:(mint|copy|pass):[A-Za-z0-9:_-]+$/;
const KEY_SHAPE = /^[A-Za-z0-9:_-]{1,200}$/;

function isSendableSpend(request: Record<string, unknown>): boolean {
  const { accountId, idempotencyKey, credits, effectRef } = request;
  return (
    typeof accountId === "string" &&
    ACCOUNT_SHAPE.test(accountId) &&
    typeof idempotencyKey === "string" &&
    idempotencyKey.length <= 200 &&
    SPEND_KEY_SHAPE.test(idempotencyKey) &&
    Number.isInteger(credits) &&
    (credits as number) >= 1 &&
    (credits as number) <= 1_000_000 &&
    (effectRef === undefined ||
      (typeof effectRef === "string" && KEY_SHAPE.test(effectRef)))
  );
}

/** Mostly good values, so that one bad field at a time reaches the checks behind the others. */
function mostly(good: unknown, bad: fc.Arbitrary<unknown>) {
  return fc.oneof(
    { weight: 4, arbitrary: fc.constant(good) },
    { weight: 1, arbitrary: bad },
  );
}

const anyText = fc.oneof(
  fc.string({ unit: "binary", maxLength: 30 }),
  fc.anything(),
);
const anySpend = fc.record({
  accountId: mostly(ACCOUNT_ID, anyText),
  idempotencyKey: mostly(
    SPEND,
    fc.oneof(
      anyText,
      fc.constantFrom(
        GRANT,
        REVERSAL,
        `${SPEND}\n`,
        `spend:mint:${"k".repeat(190)}`,
      ),
    ),
  ),
  credits: mostly(
    CREDITS,
    fc.oneof(fc.anything(), fc.double(), fc.constantFrom(-0, 1_000_001)),
  ),
  effectRef: mostly(
    undefined,
    fc.oneof(anyText, fc.constantFrom("", "design-1", "design 1\n")),
  ),
});

describe("any spend request at all", () => {
  it("is sent, by the store and by the exported builder, exactly when it is well formed", async () => {
    const drawnCount = { sendable: 0, refused: 0 };

    await fc.assert(
      fc.asyncProperty(anySpend, async (drawn) => {
        const request = drawn as CreditSpendRequest;
        const sendable = isSendableSpend(drawn);
        drawnCount[sendable ? "sendable" : "refused"] += 1;
        const { store, transactions } = storeAnswering(answered("appended"));
        const { executor } = newRecordingExecutor(ORGANIZATION);
        let isBuilt = false;

        await store.spend(request).catch(() => undefined);
        await executor
          .queryOne((scope) => {
            const statement = spendCreditsStatement(scope, request);
            isBuilt = true;
            return statement;
          })
          .catch(() => undefined);

        expect(transactions).toHaveLength(sendable ? 1 : 0);
        expect(isBuilt).toBe(sendable);
      }),
      { seed: SEED, numRuns: RUNS },
    );

    expect(drawnCount.sendable).toBeGreaterThan(RUNS / 10);
    expect(drawnCount.refused).toBeGreaterThan(RUNS / 10);
  });
});
