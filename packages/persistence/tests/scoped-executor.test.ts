import { fc } from "@fast-check/vitest";
import { DESIGN_THUMBNAIL_TYPES } from "@lemnaria/configurator-domain";
import { NeonDbError } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";

import {
  loadOwnThumbnailStatement,
  storeThumbnailStatement,
} from "../src/design-thumbnail-statements.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { ScopedExecutor, ScopedExecutorError } from "../src/scoped-executor.js";
import type {
  ScopedDriver,
  StatementListBuilder,
  StatementScope,
} from "../src/scoped-executor.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  newRecordingExecutor,
  recordedStatement,
} from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";

/**
 * W3-1 (M18 plan section 7): for any list of statements a store builds, the executor sends exactly one transaction
 * whose first statement is the `set_config` with its own organization, every other statement carries that same id among
 * its parameters, and the results come back without the `set_config`. The statements are the thumbnail store's real
 * builders over generated inputs, so "carries the id" is not true by construction of a synthetic builder.
 */
const SEED = 20261212;
const NUMBER_OF_RUNS = 300;
const LONGEST_STATEMENT_LIST = 5;
const SET_CONFIG_TEXT = "select set_config('app.org_id', ?::text, true)";

const organizationIds = fc
  .integer({ min: 1, max: Number.MAX_SAFE_INTEGER })
  .map(parseOrganizationId);

const mintedIds = fc.stringMatching(/^[A-Za-z0-9_-]{21}$/);

type StatementOf = (
  scope: StatementScope<RecordedStatement>,
) => RecordedStatement;

const statementBuilders = fc.oneof(
  fc
    .record({
      designId: mintedIds,
      hash: fc.stringMatching(/^[0-9a-f]{64}$/),
      revision: fc.stringMatching(/^[1-9][0-9]{0,17}$/),
      imageHex: fc.stringMatching(/^(?:[0-9a-f]{2}){1,16}$/),
      imageType: fc.constantFrom(...DESIGN_THUMBNAIL_TYPES),
    })
    .map(
      ({ designId, hash, revision, imageHex, imageType }): StatementOf =>
        (scope) =>
          storeThumbnailStatement(scope, {
            designId,
            credential: { kind: "write-token", hash },
            revision,
            imageHex,
            imageType,
          }),
    ),
  fc.record({ accountId: mintedIds, designId: mintedIds }).map(
    (request): StatementOf =>
      (scope) =>
        loadOwnThumbnailStatement(scope, request),
  ),
);

function numberedReplies(statements: readonly RecordedStatement[]): unknown {
  return statements.map((_, position) => [{ position }]);
}

describe("the scoped executor, over any list of statements a store builds", () => {
  it("sends one transaction: the set_config first, every other statement carrying the executor's id, no result of the set_config returned", async () => {
    await fc.assert(
      fc.asyncProperty(
        organizationIds,
        fc.array(statementBuilders, {
          minLength: 1,
          maxLength: LONGEST_STATEMENT_LIST,
        }),
        async (organizationId, builders) => {
          const { executor, transactions } = newRecordingExecutor(
            organizationId,
            numberedReplies,
          );

          const results = await executor.queryAll((scope) =>
            builders.map((build) => build(scope)),
          );

          expect(transactions).toHaveLength(1);
          const [context, ...built] = transactions[0]?.statements ?? [];
          expect(context?.text).toBe(SET_CONFIG_TEXT);
          expect(context?.values).toEqual([organizationId]);
          expect(built).toHaveLength(builders.length);
          for (const statement of built) {
            expect(statement.values).toContain(organizationId);
          }
          expect(results).toEqual(
            builders.map((_, index) => [{ position: index + 1 }]),
          );
        },
      ),
      { seed: SEED, numRuns: NUMBER_OF_RUNS },
    );
  });

  it("hands every builder the executor's own organization, whichever executor asks", async () => {
    await fc.assert(
      fc.asyncProperty(organizationIds, async (organizationId) => {
        const { executor } = newRecordingExecutor(organizationId);
        const seen: unknown[] = [];

        await executor.queryOne((scope) => {
          seen.push(scope.organizationId);
          return recordedStatement`select 1`;
        });

        expect(seen).toEqual([organizationId]);
        expect(executor.organizationId).toBe(organizationId);
      }),
      { seed: SEED, numRuns: NUMBER_OF_RUNS },
    );
  });
});

const ORGANIZATION = parseOrganizationId(3);
const SECRET = "DRIVER-TEXT-SECRET-5c1e";

describe("the scoped executor's reads and repeats", () => {
  it("makes a read a one-statement transaction behind its set_config and returns that statement's rows alone", async () => {
    const { executor, transactions } = newRecordingExecutor(
      ORGANIZATION,
      () => [[{ ignored: true }], [{ answer: 1 }]],
    );

    const rows = await executor.queryOne(
      () => recordedStatement`select 1 as answer`,
    );

    expect(rows).toEqual([{ answer: 1 }]);
    expect(transactions).toHaveLength(1);
    expect(transactions[0]?.statements.map(({ text }) => text)).toEqual([
      SET_CONFIG_TEXT,
      "select 1 as answer",
    ]);
  });

  it("returns copies of the rows, so a caller's edit never reaches what the driver holds", async () => {
    const held = [{ answer: 1 }];
    const { executor } = newRecordingExecutor(ORGANIZATION, () => [[], held]);

    const [row] = await executor.queryOne(() => recordedStatement`select 1`);
    (row as { answer: number }).answer = 2;

    expect(held).toEqual([{ answer: 1 }]);
  });

  it("re-sends the whole transaction, built afresh, after a transient failure (ADR 0145)", async () => {
    const transactions: RecordedStatement[][] = [];
    const driver: ScopedDriver<RecordedStatement> = {
      sql: recordedStatement,
      transaction(statements) {
        transactions.push([...statements]);
        return transactions.length === 1
          ? Promise.reject(new SyntaxError("Unexpected end of JSON input"))
          : Promise.resolve(statements.map(() => []));
      },
    };
    let built = 0;

    await new ScopedExecutor(ORGANIZATION, driver).queryOne(() => {
      built += 1;
      return recordedStatement`select ${built}::int`;
    });

    expect(built).toBe(2);
    expect(
      transactions.map(([context, ...rest]) => [context?.text, rest.length]),
    ).toEqual([
      [SET_CONFIG_TEXT, 1],
      [SET_CONFIG_TEXT, 1],
    ]);
  });
});

describe("the scoped executor's failures (ADR 0146)", () => {
  async function failureOf(reply: () => Promise<unknown>) {
    const driver: ScopedDriver<RecordedStatement> = {
      sql: recordedStatement,
      transaction: reply,
    };
    const rejection = await rejectionOf(
      new ScopedExecutor(ORGANIZATION, driver).queryOne(
        () => recordedStatement`select 1`,
      ),
    );
    expect(rejection).toBeInstanceOf(ScopedExecutorError);
    return rejection as ScopedExecutorError;
  }

  it.each([
    ["42501", "unavailable"],
    ["42P01", "unavailable"],
    ["22012", "database"],
  ] as const)(
    "reads a driver failure of SQLSTATE %s as %s and keeps no driver text",
    async (code, failure) => {
      const driverError = Object.assign(new Error(`driver text ${SECRET}`), {
        name: "NeonDbError",
        code,
      });

      const error = await failureOf(() => Promise.reject(driverError));

      expect(error.failure).toBe(failure);
      expect(error.cause).toEqual({ name: "NeonDbError", code });
      expect(JSON.stringify([error.message, error.cause])).not.toContain(
        SECRET,
      );
    },
  );

  it.each([
    ["a reply that is not a list", () => Promise.resolve({ rows: [] })],
    ["a reply with a result missing", () => Promise.resolve([[]])],
    ["a result that is not rows", () => Promise.resolve([[], { rows: [] }])],
    ["a row that is not a record", () => Promise.resolve([[], [1]])],
  ])("refuses %s as an unexpected answer", async (_name, reply) => {
    const error = await failureOf(reply);

    expect(error.failure).toBe("unexpected-answer");
  });
});

describe("the scoped executor's repeat policy (ADR 0145, 0149, 0162)", () => {
  const COLD_START = new NeonDbError(
    '{"message":"endpoint is suspended","neon:retryable":true}',
  );
  const EMPTY_REPLY = new SyntaxError("Unexpected end of JSON input");

  /** A driver that fails with each of `failures` in turn and then answers; the sends it saw are counted. */
  function driverFailing(failures: readonly Error[]) {
    let sent = 0;
    const driver: ScopedDriver<RecordedStatement> = {
      sql: recordedStatement,
      transaction(statements) {
        const failure = failures[sent];
        sent += 1;
        return failure === undefined
          ? Promise.resolve(statements.map(() => []))
          : Promise.reject(failure);
      },
    };
    return { driver, sends: () => sent };
  }

  async function sendsAfter(
    failures: readonly Error[],
    repeat: "any-transient" | "cold-start-only" | "never",
  ): Promise<{ sends: number; failure: unknown }> {
    const { driver, sends } = driverFailing(failures);
    const failure = await new ScopedExecutor(ORGANIZATION, driver)
      .queryOne(() => recordedStatement`select 1`, { repeat })
      .then(
        () => undefined,
        (error: unknown) => error,
      );
    return { sends: sends(), failure };
  }

  it("repeats a cold start and an empty reply under the default, and under any-transient", async () => {
    for (const failure of [COLD_START, EMPTY_REPLY]) {
      expect(
        (await sendsAfter([failure], "any-transient")).failure,
      ).toBeUndefined();
    }
  });

  it("repeats a cold start and never an empty reply under cold-start-only", async () => {
    const afterColdStart = await sendsAfter([COLD_START], "cold-start-only");
    const afterEmptyReply = await sendsAfter([EMPTY_REPLY], "cold-start-only");

    expect(afterColdStart).toEqual({ sends: 2, failure: undefined });
    expect(afterEmptyReply.sends).toBe(1);
    expect(afterEmptyReply.failure).toBeInstanceOf(ScopedExecutorError);
    expect((afterEmptyReply.failure as ScopedExecutorError).cause).toEqual({
      name: "SyntaxError",
    });
  });

  it("sends once under never, whatever failed", async () => {
    for (const failure of [COLD_START, EMPTY_REPLY]) {
      const outcome = await sendsAfter([failure], "never");

      expect(outcome.sends).toBe(1);
      expect(outcome.failure).toBeInstanceOf(ScopedExecutorError);
    }
  });
});

describe("the scoped executor's constraint name", () => {
  async function failureWith(
    driverFailure: Error,
  ): Promise<ScopedExecutorError> {
    const driver: ScopedDriver<RecordedStatement> = {
      sql: recordedStatement,
      transaction: () => Promise.reject(driverFailure),
    };
    const rejection = await rejectionOf(
      new ScopedExecutor(ORGANIZATION, driver).queryOne(
        () => recordedStatement`select 1`,
      ),
    );
    return rejection as ScopedExecutorError;
  }

  const violation = (constraint: unknown) =>
    Object.assign(new NeonDbError(`driver text ${SECRET}`), {
      code: "23514",
      constraint,
    });

  it("keeps the name of a constraint a statement violated, beside the reduced cause", async () => {
    const error = await failureWith(
      violation("rate_limit_counters_window_is_not_empty"),
    );

    expect(error.constraint).toBe("rate_limit_counters_window_is_not_empty");
    expect(error.cause).toEqual({ name: "NeonDbError", code: "23514" });
  });

  it.each([
    ["free text", `a constraint ${SECRET}`],
    ["a name with a quote", 'x"; drop table y; --'],
    ["a name over 63 characters", "a".repeat(64)],
    ["not text", 42],
  ])("keeps no constraint name that is %s", async (_label, constraint) => {
    const error = await failureWith(violation(constraint));

    expect(error.constraint).toBeUndefined();
    expect(JSON.stringify([error.message, error.cause])).not.toContain(SECRET);
  });
});

describe("the isolation level a call names", () => {
  const ORGANIZATION = 2 as OrganizationId;
  const read: StatementListBuilder<RecordedStatement> = (scope) => [
    scope.sql`select 1 where organization_id = ${scope.organizationId}`,
  ];

  it("reaches the driver as Neon's isolationLevel, for every level", async () => {
    for (const isolation of [
      "ReadCommitted",
      "RepeatableRead",
      "Serializable",
    ] as const) {
      const { executor, transactions } = newRecordingExecutor(ORGANIZATION);

      await executor.queryAll(read, { isolation });

      expect(transactions[0]?.mode).toEqual({ isolationLevel: isolation });
    }
  });

  it("sends no mode when the call names none, so the database's default applies", async () => {
    const { executor, transactions } = newRecordingExecutor(ORGANIZATION);

    await executor.queryAll(read, { repeat: "never" });

    expect(transactions[0]?.mode).toBeUndefined();
  });

  it("keeps the level on a repeated send", async () => {
    let sends = 0;
    const { executor, transactions } = newRecordingExecutor(
      ORGANIZATION,
      (statements) => {
        sends += 1;
        if (sends === 1) throw new SyntaxError("Unexpected end of JSON input");
        return statements.map(() => []);
      },
    );

    await executor.queryAll(read, { isolation: "ReadCommitted" });

    expect(transactions.map((transaction) => transaction.mode)).toEqual([
      { isolationLevel: "ReadCommitted" },
      { isolationLevel: "ReadCommitted" },
    ]);
  });
});

describe("the abort signal a call names", () => {
  const ORGANIZATION = 2 as OrganizationId;
  const read: StatementListBuilder<RecordedStatement> = (scope) => [
    scope.sql`select 1 where organization_id = ${scope.organizationId}`,
  ];

  it("reaches the driver as Neon's fetchOptions, beside an isolation level", async () => {
    const { executor, transactions } = newRecordingExecutor(ORGANIZATION);
    const { signal } = new AbortController();

    await executor.queryAll(read, { isolation: "ReadCommitted", signal });

    expect(transactions[0]?.mode).toEqual({
      isolationLevel: "ReadCommitted",
      fetchOptions: { signal },
    });
  });

  it("never sends again once the signal aborts during the wait before a repeat", async () => {
    const controller = new AbortController();
    const { executor, transactions } = newRecordingExecutor(
      ORGANIZATION,
      () => {
        queueMicrotask(() => {
          controller.abort();
        });
        throw new SyntaxError("Unexpected end of JSON input");
      },
    );

    const outcome = executor.queryAll(read, { signal: controller.signal });

    await expect(outcome).rejects.toBeInstanceOf(ScopedExecutorError);
    expect(transactions).toHaveLength(1);
  });

  it("repeats under cold-start-only too, and stops at the abort", async () => {
    const controller = new AbortController();
    const { executor, transactions } = newRecordingExecutor(
      ORGANIZATION,
      () => {
        queueMicrotask(() => {
          controller.abort();
        });
        throw new NeonDbError('{"neon:retryable": true}');
      },
    );

    const outcome = executor.queryAll(read, {
      repeat: "cold-start-only",
      signal: controller.signal,
    });

    await expect(outcome).rejects.toBeInstanceOf(ScopedExecutorError);
    expect(transactions).toHaveLength(1);
  });
});
