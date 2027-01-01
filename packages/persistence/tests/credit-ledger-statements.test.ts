// The ledger's statements as text, and `NeonCreditLedgerStore` over a driver that answers what each case scripts. What
// the statements do on Postgres is in the live files.
import {
  grantKeyOf,
  reversalKeyOf,
  spendKeyOf,
} from "@lemnaria/configurator-domain";
import { NeonDbError } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";

import {
  creditBalanceStatement,
  creditEntryStatement,
  creditLedgerStatement,
  reversalStandingStatement,
  reverseGrantStatement,
  spendCreditsStatement,
} from "../src/credit-ledger-statements.js";
import { CreditLedgerStoreError } from "../src/credit-ledger-store.js";
import type { CreditSpendRequest } from "../src/credit-ledger-store.js";
import { NeonCreditLedgerStore } from "../src/neon-credit-ledger-store.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import type { Row } from "../src/neon-row-guards.js";
import type { StatementListBuilder } from "../src/scoped-executor.js";
import { referencesWithoutAnOrganizationPredicate } from "./support/organization-predicate-census.js";
import { scopeProblemsIn } from "./support/qa-m18-w6a-scope-census.js";
import {
  asNeonExecutor,
  newRecordingExecutor,
  statementsBuiltUnder,
} from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";

const ORGANIZATION = parseOrganizationId(73_162);
const ACCOUNT_ID = "A".repeat(21);
const GRANT = grantKeyOf("mock", "pay_1");
const REVERSAL = reversalKeyOf("mock", "pay_1");
const SPEND = spendKeyOf("mint", "attempt-1");
const CREDITS = 3;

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

async function onlyStatementOf(
  build: StatementListBuilder<RecordedStatement>,
): Promise<RecordedStatement> {
  const statements = await statementsBuiltUnder(ORGANIZATION, build);
  const [statement] = statements;
  if (statement === undefined || statements.length !== 1) {
    throw new Error("the builder did not make exactly one statement");
  }
  return statement;
}

/** The statement with its whitespace gathered, so a change of words fails and a change of layout does not. */
function textOf(statement: RecordedStatement): string {
  return statement.text.replace(/\s+/g, " ").trim();
}

const BUILT = {
  spend: () =>
    onlyStatementOf((scope) => [spendCreditsStatement(scope, spendRequest)]),
  reverse: () =>
    onlyStatementOf((scope) => [reverseGrantStatement(scope, reversalRequest)]),
  balance: () =>
    onlyStatementOf((scope) => [creditBalanceStatement(scope, ACCOUNT_ID)]),
  ledger: () =>
    onlyStatementOf((scope) => [creditLedgerStatement(scope, ACCOUNT_ID)]),
  entry: () =>
    onlyStatementOf((scope) => [creditEntryStatement(scope, spendRequest)]),
  standing: () =>
    onlyStatementOf((scope) => [
      reversalStandingStatement(scope, reversalRequest),
    ]),
};

const ENTRY_COLUMNS =
  "idempotency_key, kind, credits, reverses_key, effect_ref";
const OWN_ACCOUNT = "organization_id = ?::bigint and account_id = ?::text";
const HELD_ENTRY =
  "existing.idempotency_key, existing.kind, existing.credits, existing.reverses_key, existing.effect_ref " +
  "from (select 1) as answer left join existing on true";
const LOCKED_BALANCE = `held as ( select balance from credit_balances where ${OWN_ACCOUNT} for update ), `;
const MOVE =
  "moved as ( update credit_balances set balance = balance - appended.credits, updated_at = now() " +
  `from appended where ${OWN_ACCOUNT} returning balance ) `;

describe("the ledger's statements, pinned in full", () => {
  it("the spend inserts only from the locked balance row that covers it, and moves only what it inserted", async () => {
    const statement = await BUILT.spend();

    expect(textOf(statement)).toBe(
      `with existing as ( select ${ENTRY_COLUMNS} from credit_ledger_entries where ${OWN_ACCOUNT} ` +
        "and idempotency_key = ?::text ), " +
        LOCKED_BALANCE +
        "appended as ( insert into credit_ledger_entries (organization_id, account_id, idempotency_key, kind, " +
        "credits, effect_ref) select ?::bigint, ?::text, ?::text, 'spend', ?::int, ?::text from held " +
        "where held.balance >= ?::int and not exists (select 1 from existing) " +
        "on conflict do nothing returning credits ), " +
        MOVE +
        "select case when existing.idempotency_key is not null then 'existing' " +
        "when exists (select 1 from appended) then 'appended' " +
        "when exists (select 1 from held where balance >= ?::int) then 'raced' " +
        "else 'insufficient' end as outcome, " +
        "case when exists (select 1 from appended) then (select balance from moved) " +
        "else coalesce((select balance from held), 0) end::text as balance, " +
        HELD_ENTRY,
    );
    const owner = [ORGANIZATION, ACCOUNT_ID];
    expect(statement.values).toEqual([
      ...owner,
      SPEND,
      ...owner,
      ...owner,
      SPEND,
      CREDITS,
      null,
      CREDITS,
      ...owner,
      CREDITS,
    ]);
  });

  it("the reversal looks its grant up behind the lock, refuses a reversed or smaller grant, and absorbs any conflict", async () => {
    const statement = await BUILT.reverse();

    expect(textOf(statement)).toBe(
      `with existing as ( select ${ENTRY_COLUMNS} from credit_ledger_entries where ${OWN_ACCOUNT} ` +
        "and idempotency_key = ?::text ), " +
        LOCKED_BALANCE +
        `granted as ( select credits from credit_ledger_entries where ${OWN_ACCOUNT} ` +
        "and idempotency_key = ?::text and kind = 'grant' and exists (select 1 from held) ), " +
        `reversed as ( select 1 from credit_ledger_entries where ${OWN_ACCOUNT} ` +
        "and reverses_key = ?::text and kind = 'reversal' ), " +
        "appended as ( insert into credit_ledger_entries (organization_id, account_id, idempotency_key, kind, " +
        "credits, reverses_key) select ?::bigint, ?::text, ?::text, 'reversal', ?::int, ?::text from granted " +
        "where granted.credits >= ?::int and not exists (select 1 from existing) " +
        "and not exists (select 1 from reversed) on conflict do nothing returning credits ), " +
        MOVE +
        "select case when existing.idempotency_key is not null then 'existing' " +
        "when not exists (select 1 from granted) then 'unknown_grant' " +
        "when exists (select 1 from reversed) then 'already_reversed' " +
        "when exists (select 1 from granted where credits < ?::int) then 'exceeds_grant' " +
        "when exists (select 1 from appended) then 'appended' else 'raced' end as outcome, " +
        "(select balance from moved)::text as balance, " +
        HELD_ENTRY,
    );
    const owner = [ORGANIZATION, ACCOUNT_ID];
    expect(statement.values).toEqual([
      ...owner,
      REVERSAL,
      ...owner,
      ...owner,
      GRANT,
      ...owner,
      GRANT,
      ...owner,
      REVERSAL,
      CREDITS,
      GRANT,
      CREDITS,
      ...owner,
      CREDITS,
    ]);
  });

  it.each([
    [
      "the balance read, as text",
      BUILT.balance,
      `select balance::text as balance from credit_balances where ${OWN_ACCOUNT}`,
      [],
    ],
    [
      "the ledger read",
      BUILT.ledger,
      `select ${ENTRY_COLUMNS} from credit_ledger_entries where ${OWN_ACCOUNT}`,
      [],
    ],
    [
      "the spend's second read",
      BUILT.entry,
      `select ${ENTRY_COLUMNS} from credit_ledger_entries where ${OWN_ACCOUNT} and idempotency_key = ?::text`,
      [SPEND],
    ],
    [
      "the reversal's second read",
      BUILT.standing,
      `select ${ENTRY_COLUMNS} from credit_ledger_entries where ${OWN_ACCOUNT} ` +
        "and (idempotency_key in (?::text, ?::text) or reverses_key = ?::text)",
      [REVERSAL, GRANT, GRANT],
    ],
  ])("%s", async (_label, build, text, keys) => {
    const statement = await build();

    expect(textOf(statement)).toBe(text);
    expect(statement.values).toEqual([ORGANIZATION, ACCOUNT_ID, ...keys]);
  });

  it.each(Object.entries(BUILT))(
    "the %s statement names the organization on every reference to a tenant table",
    async (_name, build) => {
      const statement = await build();

      expect(referencesWithoutAnOrganizationPredicate(statement.text)).toEqual(
        [],
      );
      expect(scopeProblemsIn(statement, ORGANIZATION)).toEqual([]);
    },
  );
});

describe("the exported spend builder, called outside the store", () => {
  it.each([
    ["a grant's key", { idempotencyKey: GRANT }, "INVALID_IDEMPOTENCY_KEY"],
    [
      "a reversal's key",
      { idempotencyKey: REVERSAL },
      "INVALID_IDEMPOTENCY_KEY",
    ],
    ["no credits", { credits: 0 }, "INVALID_CREDITS"],
    ["another account id", { accountId: "short" }, "an account id"],
    ["a spaced effect reference", { effectRef: "a b" }, "effect reference"],
  ])("throws for %s and builds nothing", async (_label, change, reason) => {
    const { executor, transactions } = newRecordingExecutor(ORGANIZATION);

    const building = executor.queryOne((scope) => {
      expect(() =>
        spendCreditsStatement(scope, { ...spendRequest, ...change }),
      ).toThrow(new RegExp(`^Refusing to spend credits: .*${reason}`));
      return scope.sql`select 1`;
    });

    await expect(building).resolves.toEqual([]);
    expect(transactions[0]?.statements).toHaveLength(2);
  });
});

type Reply = readonly Row[] | Error;

/** A store whose transactions are answered in turn; a send past the script fails the case. */
function storeAnswering(...replies: readonly Reply[]) {
  const pending = [...replies];
  const { executor, transactions } = newRecordingExecutor(ORGANIZATION, () => {
    const reply = pending.shift();
    if (reply === undefined) throw new Error("a send nobody scripted");
    if (reply instanceof Error) throw reply;
    return [[], reply];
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
  return [{ ...NO_ENTRY, outcome, balance }];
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
const STRAY_ROW = entryRow(
  reversalKeyOf("mock", "dispute_1"),
  "reversal",
  1,
  GRANT,
);
const replayedSpend = {
  kind: "replayed",
  entry: { kind: "spend", idempotencyKey: SPEND, credits: CREDITS },
};
const refused = (code: string) => ({ kind: "refused", code });

describe("a reply that is no answer", () => {
  it.each([
    ["no row", []],
    [
      "two rows",
      [
        { outcome: "appended", balance: "1" },
        { outcome: "appended", balance: "1" },
      ],
    ],
    ["an unknown outcome", [{ outcome: "granted", balance: "1" }]],
    ["no outcome", [{ balance: "1" }]],
    [
      "an int8 past the safe range",
      [{ outcome: "appended", balance: "9007199254740993" }],
    ],
    ["a balance sent as a number", [{ outcome: "appended", balance: 1 }]],
    ["an appended entry with no balance", [{ outcome: "appended" }]],
    ["an existing entry with no entry", [{ ...NO_ENTRY, outcome: "existing" }]],
  ])(
    "is a store error for a spend and a reversal: %s",
    async (_label, rows) => {
      const spending = storeAnswering(rows).store.spend(spendRequest);
      const reversing = storeAnswering(rows).store.reverse(reversalRequest);

      await expect(spending).rejects.toThrow(CreditLedgerStoreError);
      await expect(reversing).rejects.toThrow(CreditLedgerStoreError);
    },
  );

  it.each(["unknown_grant", "already_reversed", "exceeds_grant"])(
    "takes the reversal's %s as no answer to a spend",
    async (outcome) => {
      const spending = storeAnswering(answered(outcome)).store.spend(
        spendRequest,
      );

      await expect(spending).rejects.toThrow(CreditLedgerStoreError);
    },
  );

  it("takes the spend's insufficient as no answer to a reversal", async () => {
    const reversing = storeAnswering(answered("insufficient")).store.reverse(
      reversalRequest,
    );

    await expect(reversing).rejects.toThrow(CreditLedgerStoreError);
  });

  it.each([
    ["two balance rows", [{ balance: "1" }, { balance: "1" }]],
    ["a balance past the safe range", [{ balance: "9007199254740993" }]],
    ["a balance in exponent form", [{ balance: "1e3" }]],
    ["a balance sent as a number", [{ balance: 1 }]],
  ])("is a store error for a balance read: %s", async (_label, rows) => {
    const reading = storeAnswering(rows).store.readBalance(ACCOUNT_ID);

    await expect(reading).rejects.toThrow(CreditLedgerStoreError);
  });

  it.each([
    ["an unknown kind", { ...SPEND_ROW, kind: "gift" }],
    ["credits sent as text", { ...SPEND_ROW, credits: "3" }],
    ["credits past one entry's most", { ...SPEND_ROW, credits: 1_000_001 }],
    ["a key outside the alphabet", { ...SPEND_ROW, idempotency_key: "a b" }],
    ["a reversal of nothing", { ...REVERSAL_ROW, reverses_key: null }],
    ["a reversal that bought", { ...REVERSAL_ROW, effect_ref: "design-1" }],
    ["a spend that reverses", { ...SPEND_ROW, reverses_key: GRANT }],
    ["a grant that bought", { ...GRANT_ROW, effect_ref: "design-1" }],
    ["a spaced effect reference", { ...SPEND_ROW, effect_ref: "a b" }],
  ])("is a store error for a ledger holding %s", async (_label, row) => {
    const reading = storeAnswering([GRANT_ROW, row]).store.readLedger(
      ACCOUNT_ID,
    );

    await expect(reading).rejects.toThrow(CreditLedgerStoreError);
  });

  it("keeps neither the driver's error nor its text on the store error (ADR 0146)", async () => {
    const failure = new NeonDbError("S3cret value in the driver's message");
    const reading = storeAnswering(failure).store.readBalance(ACCOUNT_ID);

    const thrown = await reading.catch((error: unknown) => error);

    expect(thrown).toBeInstanceOf(CreditLedgerStoreError);
    expect((thrown as Error).cause).not.toBe(failure);
    expect(JSON.stringify((thrown as Error).cause)).not.toContain("S3cret");
  });
});

describe("a spend the statement left unsettled", () => {
  it.each(["insufficient", "raced"])(
    "after %s, replays the identical entry a second read finds",
    async (outcome) => {
      const { store, pending } = storeAnswering(answered(outcome), [SPEND_ROW]);

      expect(await store.spend(spendRequest)).toEqual(replayedSpend);
      expect(pending).toEqual([]);
    },
  );

  it.each(["insufficient", "raced"])(
    "after %s, answers a conflict for another entry under the key",
    async (outcome) => {
      const { store } = storeAnswering(answered(outcome), [
        { ...SPEND_ROW, credits: 1 },
      ]);

      expect(await store.spend(spendRequest)).toEqual(
        refused("IDEMPOTENCY_CONFLICT"),
      );
    },
  );

  it("after insufficient with no entry, is short", async () => {
    const { store } = storeAnswering(answered("insufficient"), []);

    expect(await store.spend(spendRequest)).toEqual(
      refused("INSUFFICIENT_CREDIT"),
    );
  });

  it("after raced with no entry, throws and never claims success", async () => {
    const { store } = storeAnswering(answered("raced"), []);

    await expect(store.spend(spendRequest)).rejects.toThrow(
      CreditLedgerStoreError,
    );
  });

  it("answers an existing entry without a second read", async () => {
    const { store, transactions } = storeAnswering([
      { ...SPEND_ROW, outcome: "existing", balance: "0" },
    ]);

    expect(await store.spend(spendRequest)).toEqual(replayedSpend);
    expect(transactions).toHaveLength(1);
  });
});

describe("a reversal the statement left unsettled", () => {
  const replayed = {
    kind: "replayed",
    entry: {
      kind: "reversal",
      idempotencyKey: REVERSAL,
      credits: CREDITS,
      reversesKey: GRANT,
    },
  };

  it.each(["raced", "unknown_grant"])(
    "after %s, judges its own key first, then another reversal of the grant",
    async (outcome) => {
      const own = storeAnswering(answered(outcome), [
        GRANT_ROW,
        STRAY_ROW,
        REVERSAL_ROW,
      ]);
      const other = storeAnswering(answered(outcome), [GRANT_ROW, STRAY_ROW]);

      expect(await own.store.reverse(reversalRequest)).toEqual(replayed);
      expect(await other.store.reverse(reversalRequest)).toEqual(
        refused("ALREADY_REVERSED"),
      );
    },
  );

  it.each(["raced", "unknown_grant"])(
    "after %s, takes a second read holding two rows under its key as no answer",
    async (outcome) => {
      const { store } = storeAnswering(answered(outcome), [
        GRANT_ROW,
        REVERSAL_ROW,
        { ...REVERSAL_ROW, credits: 1 },
      ]);

      await expect(store.reverse(reversalRequest)).rejects.toThrow(
        CreditLedgerStoreError,
      );
    },
  );

  it("after raced with neither, throws", async () => {
    const { store } = storeAnswering(answered("raced"), [GRANT_ROW]);

    await expect(store.reverse(reversalRequest)).rejects.toThrow(
      CreditLedgerStoreError,
    );
  });

  it.each([
    ["nothing", []],
    [
      "an entry that is not a grant under the grant's key",
      [entryRow(GRANT, "spend", 1)],
    ],
  ])(
    "after unknown_grant, is unknown when the second read finds %s, and sends no more",
    async (_label, rows) => {
      const { store, transactions } = storeAnswering(
        answered("unknown_grant"),
        rows,
      );

      expect(await store.reverse(reversalRequest)).toEqual(
        refused("UNKNOWN_GRANT"),
      );
      expect(transactions).toHaveLength(2);
    },
  );

  it("after unknown_grant with the grant now there, sends the reversal once more", async () => {
    const { store, transactions } = storeAnswering(
      answered("unknown_grant"),
      [GRANT_ROW],
      answered("appended", "2"),
    );

    expect(await store.reverse(reversalRequest)).toEqual({
      kind: "appended",
      balanceAfter: 2,
    });
    expect(transactions[2]).toEqual(transactions[0]);
  });

  it("takes a second unknown_grant as no answer", async () => {
    const { store, transactions } = storeAnswering(
      answered("unknown_grant"),
      [GRANT_ROW],
      answered("unknown_grant"),
    );

    await expect(store.reverse(reversalRequest)).rejects.toThrow(
      CreditLedgerStoreError,
    );
    expect(transactions).toHaveLength(3);
  });

  it("reads once more when the second send is raced, and sends no third", async () => {
    const { store, transactions } = storeAnswering(
      answered("unknown_grant"),
      [GRANT_ROW],
      answered("raced"),
      [GRANT_ROW, REVERSAL_ROW],
    );

    expect(await store.reverse(reversalRequest)).toEqual(replayed);
    expect(transactions).toHaveLength(4);
  });

  it.each([
    ["already_reversed", "ALREADY_REVERSED"],
    ["exceeds_grant", "REVERSAL_EXCEEDS_GRANT"],
  ])("answers %s as %s", async (outcome, code) => {
    const { store } = storeAnswering(answered(outcome));

    expect(await store.reverse(reversalRequest)).toEqual(refused(code));
  });
});

function violationOf(constraint: string): NeonDbError {
  const violation = new NeonDbError("violates check constraint");
  violation.code = "23514";
  violation.constraint = constraint;
  return violation;
}

describe("the balance's range check", () => {
  it("is the named refusal for both writes", async () => {
    const violation = violationOf("credit_balances_balance_is_safe");

    const spent = await storeAnswering(violation).store.spend(spendRequest);
    const reversed =
      await storeAnswering(violation).store.reverse(reversalRequest);

    expect(spent).toEqual(refused("BALANCE_OUT_OF_RANGE"));
    expect(reversed).toEqual(refused("BALANCE_OUT_OF_RANGE"));
  });

  it("is not claimed for another check's violation", async () => {
    const violation = violationOf("credit_ledger_entries_credits_in_range");

    const reversing = storeAnswering(violation).store.reverse(reversalRequest);

    await expect(reversing).rejects.toThrow(CreditLedgerStoreError);
  });
});

describe("what is sent", () => {
  it("names ReadCommitted on every read, write and second read", async () => {
    const reads = storeAnswering([], [], answered("raced"), [SPEND_ROW]);
    const writes = storeAnswering(
      answered("unknown_grant"),
      [GRANT_ROW],
      answered("appended", "2"),
    );

    await reads.store.readBalance(ACCOUNT_ID);
    await reads.store.readLedger(ACCOUNT_ID);
    await reads.store.spend(spendRequest);
    await writes.store.reverse(reversalRequest);

    const modes = [...reads.transactions, ...writes.transactions].map(
      ({ mode }) => mode,
    );
    expect(modes).toEqual(Array(7).fill({ isolationLevel: "ReadCommitted" }));
  });

  it.each([
    ["a spend under a grant's key", { idempotencyKey: GRANT }],
    ["a spend of nothing", { credits: 0 }],
  ])("is nothing at all for %s", async (_label, change) => {
    const { store, transactions } = storeAnswering();

    const outcome = await store.spend({ ...spendRequest, ...change });

    expect(outcome.kind).toBe("refused");
    expect(transactions).toEqual([]);
  });

  // The first send committed and its reply was lost: the executor sends the same transaction again.
  it("is the same write twice after a lost reply, which then answers a replay", async () => {
    const { store, transactions } = storeAnswering(
      new SyntaxError("Unexpected end of JSON input"),
      [{ ...SPEND_ROW, outcome: "existing", balance: "0" }],
    );

    expect(await store.spend(spendRequest)).toEqual(replayedSpend);
    expect(transactions).toHaveLength(2);
    expect(transactions[1]).toEqual(transactions[0]);
  });

  it("is the request as it was when the call began, though the caller changes it before the repeat", async () => {
    const request = { ...spendRequest } as {
      -readonly [K in keyof CreditSpendRequest]: CreditSpendRequest[K];
    };
    const { store, transactions } = storeAnswering(
      new SyntaxError("Unexpected end of JSON input"),
      answered("appended", "1"),
    );

    const spending = store.spend(request);
    request.credits = 999;
    request.idempotencyKey = GRANT;

    expect(await spending).toEqual({ kind: "appended", balanceAfter: 1 });
    expect(transactions[1]).toEqual(transactions[0]);
  });
});
