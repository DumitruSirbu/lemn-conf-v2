import { fc } from "@fast-check/vitest";
import { NeonDbError } from "@neondatabase/serverless";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadOwnThumbnailStatement } from "../src/design-thumbnail-statements.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { ScopedExecutor, ScopedExecutorError } from "../src/scoped-executor.js";
import type { ScopedDriver } from "../src/scoped-executor.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  newRecordingExecutor,
  recordedStatement,
} from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";

/**
 * M18 W3 adversarial pass over the scoped executor, beside `scoped-executor.test.ts`. What that file does not cover, and
 * this one does:
 *
 *  - "a builder's organization and the context's cannot diverge" against a builder that moves the executor's own field
 *    while it runs (the scope is made before the context statement reads the field);
 *  - the zero-statement transaction, a reply one result short or long, and a `set_config` result that is a recognisable
 *    row, at every list length, so the one that is dropped is shown to be the first;
 *  - rows that are not records in the shapes a driver could send (an array, `null`, a string);
 *  - the retry that ADR 0145 names (a compute restart, not only an empty reply), three attempts in all, each whole,
 *    each beginning with its `set_config` and its own fresh scope, and the failures that must not be repeated;
 *  - a builder that throws, which sends nothing and leaks no text;
 *  - executors of different organizations in flight over one driver at once.
 */
const SEED = 20_261_213;
const SECRET = "BUILDER-OR-DRIVER-SECRET-91b4";
const ORGANIZATION = parseOrganizationId(3);
const OTHER_ORGANIZATION = parseOrganizationId(4);
const COMPUTE_RESTART =
  'Server error (HTTP status 500): {"message":"Couldn\'t connect to compute node","neon:retryable":true}';
const NOT_RETRYABLE =
  'Server error (HTTP status 500): {"message":"no","neon:retryable":false}';
const BOTH_BACKOFFS_MS = 2_000;

const organizationIds = fc
  .integer({ min: 1, max: Number.MAX_SAFE_INTEGER })
  .map(parseOrganizationId);

describe("the organization the context names and the one a builder is handed", () => {
  it("are one value even when a builder moves the executor's own field while it runs", async () => {
    const { executor, transactions } = newRecordingExecutor(ORGANIZATION);

    await executor.queryOne((scope) => {
      (executor as { organizationId: OrganizationId }).organizationId =
        OTHER_ORGANIZATION;
      return recordedStatement`select ${scope.organizationId}::bigint`;
    });

    const [context, built] = transactions[0]?.statements ?? [];
    expect(context?.values, "the set_config's id").toEqual(built?.values);
  });
});

describe("a transaction of no statements", () => {
  it("sends the set_config alone and returns no results", async () => {
    const { executor, transactions } = newRecordingExecutor(ORGANIZATION);

    const results = await executor.queryAll(() => []);

    expect(results).toEqual([]);
    expect(transactions).toHaveLength(1);
    expect(transactions[0]?.statements).toHaveLength(1);
    expect(transactions[0]?.statements[0]?.values).toEqual([ORGANIZATION]);
  });

  it("refuses a reply that holds a result for a statement that was never sent", async () => {
    const { executor } = newRecordingExecutor(ORGANIZATION, () => [[], []]);

    const failure = await rejectionOf(executor.queryAll(() => []));

    expect(failure).toMatchObject({ failure: "unexpected-answer" });
  });
});

describe("the result of the set_config", () => {
  const CONTEXT_RESULT = [{ set_config: "SET-CONFIG-RESULT-SENTINEL" }];

  it("is never one of the rows returned, at any number of statements, and every other result keeps its place", async () => {
    await fc.assert(
      fc.asyncProperty(
        organizationIds,
        fc.integer({ min: 0, max: 6 }),
        async (organizationId, statementCount) => {
          const { executor } = newRecordingExecutor(organizationId, (sent) => [
            CONTEXT_RESULT,
            ...sent.slice(1).map((_, position) => [{ position }]),
          ]);

          const results = await executor.queryAll((scope) =>
            Array.from({ length: statementCount }, () =>
              loadOwnThumbnailStatement(scope, {
                accountId: "A",
                designId: "D",
              }),
            ),
          );

          expect(JSON.stringify(results)).not.toContain("SENTINEL");
          expect(results).toEqual(
            Array.from({ length: statementCount }, (_, position) => [
              { position },
            ]),
          );
        },
      ),
      { seed: SEED, numRuns: 100 },
    );
  });

  it("is not mistaken for a statement's result when the reply is a result short or a result long", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 5 }),
        fc.constantFrom(-1, 1, 2),
        async (statementCount, skew) => {
          const replyLength = statementCount + 1 + skew;
          if (replyLength < 0) return;
          const { executor } = newRecordingExecutor(ORGANIZATION, () =>
            Array.from({ length: replyLength }, () => []),
          );

          const failure = await rejectionOf(
            executor.queryAll(() =>
              Array.from(
                { length: statementCount },
                () => recordedStatement`select 1`,
              ),
            ),
          );

          expect(failure).toMatchObject({ failure: "unexpected-answer" });
        },
      ),
      { seed: SEED, numRuns: 60 },
    );
  });

  it.each([
    ["an array row", [[1, 2]]],
    ["a null row", [null]],
    ["a string row", ["row"]],
    ["a number row", [7]],
    ["a result that is null", null],
    ["a result that is a string", "rows"],
  ])("refuses %s", async (_name, result) => {
    const { executor } = newRecordingExecutor(ORGANIZATION, () => [[], result]);

    const failure = await rejectionOf(
      executor.queryOne(() => recordedStatement`select 1`),
    );

    expect(failure).toMatchObject({ failure: "unexpected-answer" });
  });
});

describe("a repeat after a transient failure (ADR 0145)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function executorFailingFirst(
    attemptsToFail: number,
    failure: () => unknown,
  ) {
    const transactions: RecordedStatement[][] = [];
    const driver: ScopedDriver<RecordedStatement> = {
      sql: recordedStatement,
      transaction(statements) {
        transactions.push([...statements]);
        if (transactions.length > attemptsToFail) {
          return Promise.resolve(statements.map(() => []));
        }
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a driver may reject with anything.
        return Promise.reject(failure());
      },
    };
    return { executor: new ScopedExecutor(ORGANIZATION, driver), transactions };
  }

  async function settledAfterBackoffs(pending: Promise<unknown>) {
    const outcome = pending.then(
      (value) => ({ value }),
      (error: unknown) => ({ error }),
    );
    await vi.advanceTimersByTimeAsync(BOTH_BACKOFFS_MS);
    return outcome;
  }

  it.each([1, 2])(
    "re-sends the whole transaction after %i compute restarts, each time the set_config first, the same id, a scope built afresh",
    async (restarts) => {
      const { executor, transactions } = executorFailingFirst(
        restarts,
        () => new NeonDbError(COMPUTE_RESTART),
      );
      const scopes: unknown[] = [];

      const outcome = await settledAfterBackoffs(
        executor.queryAll((scope) => {
          scopes.push(scope);
          return [
            recordedStatement`select ${scope.organizationId}::bigint as one`,
            recordedStatement`select ${scope.organizationId}::bigint as two`,
          ];
        }),
      );

      expect(outcome).toEqual({ value: [[], []] });
      expect(transactions).toHaveLength(restarts + 1);
      for (const [context, ...built] of transactions) {
        expect(context?.values).toEqual([ORGANIZATION]);
        expect(built.map(({ values }) => values)).toEqual([
          [ORGANIZATION],
          [ORGANIZATION],
        ]);
      }
      expect(new Set(scopes).size, "one scope per attempt").toBe(restarts + 1);
    },
  );

  it("gives up after three attempts with the executor's own error and none of the driver's text", async () => {
    const { executor, transactions } = executorFailingFirst(
      10,
      () => new NeonDbError(`${COMPUTE_RESTART} ${SECRET}`),
    );

    const outcome = await settledAfterBackoffs(
      executor.queryOne(() => recordedStatement`select 1`),
    );

    expect(transactions).toHaveLength(3);
    const { error } = outcome as { error: ScopedExecutorError };
    expect(error).toBeInstanceOf(ScopedExecutorError);
    expect(error.failure).toBe("database");
    expect(error.cause).toEqual({ name: "NeonDbError" });
    expect(
      JSON.stringify([error.message, error.cause, error.stack]),
    ).not.toContain(SECRET);
  });

  it.each([
    ["a retryable:false payload", () => new NeonDbError(NOT_RETRYABLE)],
    [
      "a Postgres rejection",
      () => Object.assign(new NeonDbError("x"), { code: "23505" }),
    ],
    ["a fetch failure", () => new TypeError("fetch failed")],
    ["a different SyntaxError", () => new SyntaxError("Unexpected token <")],
    ["a thrown string", () => "boom"],
  ])("sends %s once and does not repeat it", async (_name, failure) => {
    const { executor, transactions } = executorFailingFirst(10, failure);

    const outcome = await settledAfterBackoffs(
      executor.queryOne(() => recordedStatement`select 1`),
    );

    expect(transactions).toHaveLength(1);
    expect((outcome as { error: unknown }).error).toBeInstanceOf(
      ScopedExecutorError,
    );
  });
});

describe("a builder that throws", () => {
  it("sends nothing, and the error holds the builder's type and none of its text", async () => {
    const { executor, transactions } = newRecordingExecutor(ORGANIZATION);

    const failure = await rejectionOf(
      executor.queryOne(() => {
        throw Object.assign(
          new RangeError(`postgres://user:${SECRET}@host/db`),
          {
            code: "ERR_SECRET",
          },
        );
      }),
    );

    expect(transactions).toEqual([]);
    expect(failure).toBeInstanceOf(ScopedExecutorError);
    expect(failure).toMatchObject({
      cause: { name: "RangeError", code: "ERR_SECRET" },
    });
    expect(
      JSON.stringify([(failure as Error).message, (failure as Error).cause]),
    ).not.toContain(SECRET);
  });
});

describe("executors of different organizations in flight over one driver", () => {
  it("keep every transaction's context, statements and results of one organization, whatever order the driver answers in", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(organizationIds, { minLength: 2, maxLength: 8 }),
        fc.array(fc.nat({ max: 4 }), { minLength: 8, maxLength: 8 }),
        async (organizations, delays) => {
          const sent: RecordedStatement[][] = [];
          const driver: ScopedDriver<RecordedStatement> = {
            sql: recordedStatement,
            async transaction(statements) {
              sent.push([...statements]);
              const delay = delays[sent.length % delays.length] ?? 0;
              for (let turn = 0; turn < delay; turn += 1)
                await Promise.resolve();
              const [context] = statements;
              return statements.map(() => [{ org: context?.values[0] }]);
            },
          };

          const answers = await Promise.all(
            organizations.map(async (organizationId) => {
              const executor = new ScopedExecutor(organizationId, driver);
              const [rows] = await executor.queryAll((scope) => [
                loadOwnThumbnailStatement(scope, {
                  accountId: "A",
                  designId: "D",
                }),
              ]);
              return { organizationId, rows };
            }),
          );

          for (const { organizationId, rows } of answers) {
            expect(rows).toEqual([{ org: organizationId }]);
          }
          for (const [context, ...built] of sent) {
            for (const statement of built) {
              expect(statement.values).toContain(context?.values[0]);
            }
          }
        },
      ),
      { seed: SEED, numRuns: 100 },
    );
  });
});
