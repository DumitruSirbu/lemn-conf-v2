import { readFileSync } from "node:fs";

import { NeonDbError } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";

import { AccountStoreError } from "../src/account-store.js";
import {
  confirmEmailChange,
  findRevertAddress,
  isAddressReserved,
  issueEmailChangeToken,
  retireEmailChangeTokens,
  revertEmailChange,
} from "../src/neon-account-email-change.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { newRecordingExecutor } from "./support/recording-scoped-executor.js";
import type {
  RecordedStatement,
  RecordedTransaction,
} from "./support/recording-scoped-executor.js";

/**
 * W4b-4, W4b-5 and W4b-7 for `neon-account-email-change.ts`, read from what the executor sends: no database. What a
 * statement does with rows is the contract file's to show (`account-email-change.two-organizations.*`); this file pins
 * where `organization_id` stands, each `isRetry` arm in both states, the isolation each transaction asks for, and which
 * unique violation answers `invalid`.
 */
const ORGANIZATION = parseOrganizationId(7);
const OTHER_ORGANIZATION = parseOrganizationId(8);
const SECRET = "DRIVER-TEXT-SECRET-5c1e";
const ACCOUNT_ID = "A".repeat(21);
const TOKEN_HASH = "ab".repeat(32);
const REVERT_HASH = "cd".repeat(32);
const PASSWORD_HASH = `$argon2id$v=19$m=19456,t=2,p=1$${"A".repeat(22)}$${"B".repeat(43)}`;
const LATER = new Date("2027-01-01T00:00:00.000Z");

/** The one unique key on an address after `0048` (W8a-13). */
const ADDRESS_KEY = "accounts_organization_email_normal_form_unique";

/** `0012`'s global constraint, which `0048` drops: no database reports it any more (W8a-13). */
const DROPPED_ADDRESS_KEY = "accounts_email_normal_form_is_unique";

const COLD_START_FAILURE = new SyntaxError("Unexpected end of JSON input");

type Executor = ReturnType<typeof newRecordingExecutor>["executor"];

interface Call {
  readonly name: string;
  readonly run: (executor: Executor) => Promise<unknown>;
  /** What the driver answers, per statement after the context's. */
  readonly reply: readonly (readonly Record<string, unknown>[])[];
  /** Table references the statements make, and so the organization comparisons they carry. */
  readonly tableReferences: number;
  /** Values the organization is bound as beyond those comparisons: an inserted row's `organization_id`. */
  readonly insertedValues: number;
}

const NOT_DONE = [{ is_done: false }];

const issue: Call = {
  name: "issueEmailChangeToken",
  run: (executor) =>
    issueEmailChangeToken(executor, {
      accountId: ACCOUNT_ID,
      verifiedPasswordHash: PASSWORD_HASH,
      newEmail: "new@example.invalid",
      newEmailNormalForm: "new@example.invalid",
      tokenHash: TOKEN_HASH,
      expiresAt: LATER,
    }),
  reply: [[]],
  // `accounts a` and the union's `account_email_tokens`.
  tableReferences: 2,
  insertedValues: 1,
};

const retire: Call = {
  name: "retireEmailChangeTokens",
  run: (executor) => retireEmailChangeTokens(executor, ACCOUNT_ID),
  reply: [[]],
  tableReferences: 1,
  insertedValues: 0,
};

const confirm: Call = {
  name: "confirmEmailChange",
  run: (executor) =>
    confirmEmailChange(executor, {
      tokenHash: TOKEN_HASH,
      revertTokenHash: REVERT_HASH,
      revertExpiresAt: LATER,
    }),
  reply: [[], NOT_DONE, []],
  // s1: `a`, `t`. s2: locked `a` and `t`; consumed `t`, `newer`, `holder`, `reservation`; superseded `s`; the retry
  // arm's `r`; changed `a`; the final arm's `t` and `a`; the `account_id` sub-select's `t`. s3: sessions and `t`.
  tableReferences: 2 + 12 + 2,
  insertedValues: 1,
};

const revert: Call = {
  name: "revertEmailChange",
  run: (executor) =>
    revertEmailChange(executor, {
      tokenHash: TOKEN_HASH,
      passwordHash: PASSWORD_HASH,
    }),
  reply: [[], NOT_DONE, []],
  // s1: `a`, `t`. s2: locked `a` and `t`; consumed `t`, `holder`, `reservation`; superseded `s`; changed `a`; the
  // retry arm's `t` and `a`. s3: sessions and `t`.
  tableReferences: 2 + 9 + 2,
  insertedValues: 0,
};

const reserved: Call = {
  name: "isAddressReserved",
  run: (executor) =>
    isAddressReserved(executor, {
      emailNormalForm: "x@example.invalid",
      exceptAccountId: ACCOUNT_ID,
    }),
  reply: [[{ is_reserved: false }]],
  tableReferences: 1,
  insertedValues: 0,
};

const findRevert: Call = {
  name: "findRevertAddress",
  run: (executor) => findRevertAddress(executor, TOKEN_HASH),
  reply: [[]],
  // `t` and `a`, then `holder` and `reservation`.
  tableReferences: 4,
  insertedValues: 0,
};

const EVERY_CALL = [issue, retire, confirm, revert, reserved, findRevert];

interface Sent {
  readonly transactions: readonly RecordedTransaction[];
  readonly outcome: unknown;
}

/** Runs `call` over a recording executor that fails its first `failures` sends with an empty reply, then answers. */
async function sentBy(
  call: Call,
  { organization = ORGANIZATION, failures = 0 } = {},
): Promise<Sent> {
  let sends = 0;
  const { executor, transactions } = newRecordingExecutor(
    organization,
    (statements) => {
      sends += 1;
      if (sends <= failures) throw COLD_START_FAILURE;
      return [[], ...call.reply].slice(0, statements.length);
    },
  );
  const outcome = await call.run(executor);
  return { transactions, outcome };
}

function statementsOf(
  transaction: RecordedTransaction | undefined,
): readonly RecordedStatement[] {
  if (transaction === undefined) throw new Error("nothing was sent");
  return transaction.statements.slice(1);
}

/** The normalised text of each statement `call` sends, after the context statement. */
async function textsOf(call: Call): Promise<readonly string[]> {
  const { transactions } = await sentBy(call);
  return statementsOf(transactions[0]).map(normalised);
}

function normalised(statement: RecordedStatement): string {
  return statement.text.replace(/\s+/g, " ").trim().toLowerCase();
}

const REFERENCE_PATTERN =
  /\b(?:from|join|update)\s+(accounts|account_email_tokens|account_sessions)\b(?:\s+(?!set\b|where\b|for\b|on\b|join\b|union\b|returning\b)(\w+))?/g;

/** Each reference to a table of the account family, with the comparison its alias owes (`organization_id` bare when it has none). */
function organizationComparisonsOwed(text: string): string[] {
  return [...text.matchAll(REFERENCE_PATTERN)].map(([, , alias]) =>
    alias === undefined
      ? "organization_id = ?::bigint"
      : `${alias}.organization_id = ?::bigint`,
  );
}

function valuesEqualTo(
  statements: readonly RecordedStatement[],
  organization: OrganizationId,
): number {
  return statements
    .flatMap(({ values }) => values)
    .filter((value) => value === organization).length;
}

describe("every statement names the organization where it reads or writes", () => {
  it.each(EVERY_CALL.map((call) => [call.name, call] as const))(
    "%s sends the context first and carries an organization comparison for each table reference",
    async (_name, call) => {
      const { transactions } = await sentBy(call);

      const [transaction, ...others] = transactions;
      expect(others).toHaveLength(0);
      expect(transaction?.statements[0]?.values).toEqual([ORGANIZATION]);
      const statements = statementsOf(transaction);
      const owed = statements.flatMap((statement) =>
        organizationComparisonsOwed(normalised(statement)),
      );
      expect(owed).toHaveLength(call.tableReferences);
      for (const statement of statements) {
        const text = normalised(statement);
        for (const comparison of organizationComparisonsOwed(text)) {
          expect(text).toContain(comparison);
        }
      }
    },
  );

  it.each(EVERY_CALL.map((call) => [call.name, call] as const))(
    "%s binds the organization once per comparison and per inserted row, and no other organization",
    async (_name, call) => {
      const own = await sentBy(call);
      const other = await sentBy(call, { organization: OTHER_ORGANIZATION });

      const ownStatements = statementsOf(own.transactions[0]);
      const otherStatements = statementsOf(other.transactions[0]);
      expect(valuesEqualTo(ownStatements, ORGANIZATION)).toBe(
        call.tableReferences + call.insertedValues,
      );
      expect(valuesEqualTo(ownStatements, OTHER_ORGANIZATION)).toBe(0);
      expect(valuesEqualTo(otherStatements, OTHER_ORGANIZATION)).toBe(
        call.tableReferences + call.insertedValues,
      );
      expect(otherStatements.map(normalised)).toEqual(
        ownStatements.map(normalised),
      );
    },
  );

  it("lists organization_id first in the column list of the token insert of an issue and of the undo link", async () => {
    const issued = await textsOf(issue);
    const confirmed = await textsOf(confirm);

    const insertList =
      "insert into account_email_tokens ( organization_id, token_hash, account_id, purpose, expires_at, new_email, new_email_normal_form )";
    expect(issued[0]).toContain(insertList);
    expect(issued[0]).toContain("select ?::bigint, ?, a.id,");
    expect(confirmed[1]).toContain(insertList);
    expect(confirmed[1]).toContain("select ?::bigint, ?, c.account_id,");
  });

  it("scopes both tables of each join of two real tables, on a first attempt and on a repeat", async () => {
    const confirmed = await textsOf(confirm);

    expect(confirmed[1]).toContain(
      "from account_email_tokens t join accounts a on a.id = t.account_id where t.organization_id = ?::bigint and a.organization_id = ?::bigint",
    );
    expect(confirmed[1]).toContain(
      "from account_email_tokens r join locked l on l.id = r.account_id where ?::boolean and r.organization_id = ?::bigint",
    );
  });
});

describe("the global keys and the conflict clauses (W4b-5)", () => {
  it("issues with `on conflict (token_hash) do nothing` and reads the union back under the organization", async () => {
    const [issued] = await textsOf(issue);

    expect(issued).toContain("on conflict (token_hash) do nothing");
    expect(issued).toContain(
      "select token_hash from account_email_tokens where organization_id = ?::bigint and token_hash = ?",
    );
  });

  it("writes the undo link with no conflict clause, so a hash another row holds is the token key's violation", async () => {
    const confirmed = await textsOf(confirm);

    expect(confirmed[1]).not.toContain("on conflict");
  });

  it.each(EVERY_CALL.map((call) => [call.name, call] as const))(
    "%s has no `do update`",
    async (_name, call) => {
      const statements = statementsOf((await sentBy(call)).transactions[0]);

      for (const statement of statements) {
        expect(normalised(statement)).not.toContain("do update");
      }
    },
  );
});

describe("the isolation level of each call", () => {
  it.each([confirm, revert].map((call) => [call.name, call] as const))(
    "%s asks for read committed, which its second statement's fresh snapshot needs",
    async (_name, call) => {
      const { transactions } = await sentBy(call);

      expect(transactions[0]?.mode).toEqual({
        isolationLevel: "ReadCommitted",
      });
    },
  );

  it.each(
    [issue, retire, reserved, findRevert].map(
      (call) => [call.name, call] as const,
    ),
  )("%s, one statement, asks for none", async (_name, call) => {
    const { transactions } = await sentBy(call);

    expect(transactions[0]?.mode).toBeUndefined();
  });
});

describe("the retry arms (W4b-4)", () => {
  function booleansOf(transaction: RecordedTransaction | undefined) {
    return statementsOf(transaction)
      .filter((statement) => normalised(statement).includes("?::boolean"))
      .flatMap(({ values }) =>
        values.filter((value) => typeof value === "boolean"),
      );
  }

  it("builds the confirmation's two arms with false on a first attempt", async () => {
    const { transactions } = await sentBy(confirm);

    expect(transactions).toHaveLength(1);
    expect(booleansOf(transactions[0])).toEqual([false, false]);
  });

  it("builds the confirmation's two arms with true on a repeat, and the first send still false", async () => {
    const { transactions } = await sentBy(confirm, { failures: 1 });

    expect(transactions).toHaveLength(2);
    expect(booleansOf(transactions[0])).toEqual([false, false]);
    expect(booleansOf(transactions[1])).toEqual([true, true]);
  });

  it("builds the revert's arm with false on a first attempt", async () => {
    const { transactions } = await sentBy(revert);

    expect(booleansOf(transactions[0])).toEqual([false]);
  });

  it("builds the revert's arm with true on a repeat, and the first send still false", async () => {
    const { transactions } = await sentBy(revert, { failures: 1 });

    expect(transactions).toHaveLength(2);
    expect(booleansOf(transactions[0])).toEqual([false]);
    expect(booleansOf(transactions[1])).toEqual([true]);
  });

  it("scopes the retry arm of the confirmation under the organization on a repeat, as on a first attempt", async () => {
    const { transactions } = await sentBy(confirm, { failures: 1 });

    for (const transaction of transactions) {
      expect(valuesEqualTo(statementsOf(transaction), ORGANIZATION)).toBe(
        confirm.tableReferences + confirm.insertedValues,
      );
    }
  });
});

describe("the unique violation that answers invalid (W4b-7)", () => {
  function driverError(code: string, constraint: string | undefined) {
    return Object.assign(new NeonDbError(`driver text ${SECRET}`), {
      code,
      constraint,
    });
  }

  /** The call's answer when its transaction fails with `failure`, or the error it raises. */
  async function answerTo(call: Call, failure: unknown): Promise<unknown> {
    const { executor } = newRecordingExecutor(ORGANIZATION, () => {
      throw failure;
    });
    try {
      return await call.run(executor);
    } catch (error) {
      return error;
    }
  }

  it.each([confirm, revert].map((call) => [call.name, call] as const))(
    "%s answers invalid for a 23505 on the address key",
    async (_name, call) => {
      const answer = await answerTo(call, driverError("23505", ADDRESS_KEY));

      expect(answer).toEqual({ kind: "invalid" });
    },
  );

  it.each([confirm, revert].map((call) => [call.name, call] as const))(
    "%s propagates a 23505 on the dropped global address key as the store error (W8a-13)",
    async (_name, call) => {
      const answer = await answerTo(
        call,
        driverError("23505", DROPPED_ADDRESS_KEY),
      );

      expect(answer).toBeInstanceOf(AccountStoreError);
      expect((answer as AccountStoreError).cause).toEqual({
        name: "NeonDbError",
        code: "23505",
      });
      expect((answer as AccountStoreError).message).not.toContain(SECRET);
    },
  );

  it.each([confirm, revert].map((call) => [call.name, call] as const))(
    "%s propagates a 23505 on a key that is not an address's (an undo-link hash already held) as the store error",
    async (_name, call) => {
      const answer = await answerTo(
        call,
        driverError("23505", "account_email_tokens_pkey"),
      );

      expect(answer).toBeInstanceOf(AccountStoreError);
      expect((answer as AccountStoreError).cause).toEqual({
        name: "NeonDbError",
        code: "23505",
      });
      expect((answer as AccountStoreError).message).not.toContain(SECRET);
    },
  );

  it.each([confirm, revert].map((call) => [call.name, call] as const))(
    "%s propagates another code on the address key as the store error",
    async (_name, call) => {
      const answer = await answerTo(call, driverError("40001", ADDRESS_KEY));

      expect(answer).toBeInstanceOf(AccountStoreError);
    },
  );

  it.each([confirm, revert].map((call) => [call.name, call] as const))(
    "%s propagates a 23505 whose constraint is not an identifier as the store error",
    async (_name, call) => {
      const answer = await answerTo(
        call,
        driverError("23505", `${ADDRESS_KEY}; drop`),
      );

      expect(answer).toBeInstanceOf(AccountStoreError);
    },
  );

  it.each([confirm, revert].map((call) => [call.name, call] as const))(
    "%s propagates a plain error that merely names the address key as the store error",
    async (_name, call) => {
      const answer = await answerTo(
        call,
        Object.assign(new Error("duplicate key"), {
          code: "23505",
          constraint: ADDRESS_KEY,
        }),
      );

      expect(answer).toBeInstanceOf(AccountStoreError);
    },
  );

  it("leaves no read of the driver's own error in the file", () => {
    const source = readFileSync(
      new URL("../src/neon-account-email-change.ts", import.meta.url),
      "utf8",
    );

    expect(source).not.toMatch(/NeonDbError/);
    expect(source).not.toMatch(/isNeonDbError/);
  });

  it("does not read the same violation from a one-statement call, which has no address to take", async () => {
    const answer = await answerTo(issue, driverError("23505", ADDRESS_KEY));

    expect(answer).toBeInstanceOf(AccountStoreError);
  });
});
