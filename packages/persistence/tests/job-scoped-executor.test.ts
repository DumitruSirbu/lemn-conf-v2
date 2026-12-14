import { NeonDbError } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";

import {
  jobFailureCauseOf,
  openJobScopedExecutor,
  withContextEcho,
} from "../src/job-scoped-executor.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { ScopedExecutor, ScopedExecutorError } from "../src/scoped-executor.js";
import type { ScopedDriver } from "../src/scoped-executor.js";
import { rejectionOf } from "./support/rejection-of.js";
import { recordedStatement } from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";

/**
 * The job executor (M18 W7 D1, criterion C1.3): the second statement of every transaction is a guard that aborts it in
 * Postgres unless `app.org_id` is the job's organization, the third reads it back, the reply is refused unless that is
 * the job's organization, the refusal is neither repeated nor a plain `database` failure, and nothing is sent after it.
 */
const ORGANIZATION = parseOrganizationId(3);
const OTHER_ORGANIZATION = parseOrganizationId(30);
const CONTEXT_TEXT = "select set_config('app.org_id', ?::text, true)";
const ECHO_TEXT =
  "select current_setting('app.org_id', true) as organization_id";
const GUARD_PREFIX = "select (case when current_setting('app.org_id', true)";
const GUARD_MARKER = "context-mismatch";

/** A driver that records each transaction, answers the echo with `echoAnswer`, the guard with its row, and every other
 *  statement with its rows. It runs no SQL: the guard's effect is the modelled database's below. */
function driverAnswering(echoAnswer: () => unknown) {
  const transactions: RecordedStatement[][] = [];
  const driver: ScopedDriver<RecordedStatement> = {
    sql: recordedStatement,
    transaction(statements) {
      transactions.push([...statements]);
      return Promise.resolve(
        statements.map((statement) => {
          if (statement.text === CONTEXT_TEXT) return [{ set_config: "3" }];
          if (statement.text === ECHO_TEXT) return echoAnswer();
          if (statement.text.startsWith(GUARD_PREFIX)) {
            return [{ context_guard: 1 }];
          }
          return [{ answer: 1 }];
        }),
      );
    },
  };
  return { driver, transactions };
}

function jobExecutorOver(
  driver: ScopedDriver<RecordedStatement>,
): ScopedExecutor<RecordedStatement> {
  return new ScopedExecutor(
    ORGANIZATION,
    withContextEcho(ORGANIZATION, driver),
  );
}

const readsOne = () => recordedStatement`select 1 as answer`;

const rightEcho = () => [{ organization_id: String(ORGANIZATION) }];

describe("the job executor's echo", () => {
  it("sends the guard second and the echo third, and returns only the builder's rows", async () => {
    const { driver, transactions } = driverAnswering(rightEcho);

    const results = await jobExecutorOver(driver).queryAll((scope) => [
      scope.sql`select 1 as answer`,
      scope.sql`select 2 as answer`,
    ]);

    expect(transactions).toHaveLength(1);
    const texts = transactions[0]?.map(({ text }) => text) ?? [];
    expect(texts[0]).toBe(CONTEXT_TEXT);
    expect(texts[1]).toContain(GUARD_PREFIX);
    expect(texts.slice(2)).toEqual([
      ECHO_TEXT,
      "select 1 as answer",
      "select 2 as answer",
    ]);
    expect(transactions[0]?.[1]?.values).toEqual([
      String(ORGANIZATION),
      GUARD_MARKER,
    ]);
    expect(results).toEqual([[{ answer: 1 }], [{ answer: 1 }]]);
  });

  it("sends exactly one echo for every call, however many statements it carries", async () => {
    const { driver, transactions } = driverAnswering(rightEcho);
    const executor = jobExecutorOver(driver);

    await executor.queryOne(readsOne);
    await executor.queryAll((scope) => [
      scope.sql`select 1`,
      scope.sql`select 2`,
    ]);

    const echoesPerTransaction = transactions.map(
      (statements) =>
        statements.filter(({ text }) => text === ECHO_TEXT).length,
    );
    expect(echoesPerTransaction).toEqual([1, 1]);
  });
});

describe("the job executor's refusal", () => {
  it.each([
    ["NULL", () => [{ organization_id: null }]],
    ["an empty text", () => [{ organization_id: "" }]],
    [
      "another organization's id",
      () => [{ organization_id: String(OTHER_ORGANIZATION) }],
    ],
    ["the id as a number", () => [{ organization_id: ORGANIZATION }]],
    ["an empty set", () => []],
    ["two rows, the first right", () => [...rightEcho(), ...rightEcho()]],
    ["a row without the column", () => [{ other: String(ORGANIZATION) }]],
    [
      "a result that is not a list",
      () => ({ organization_id: String(ORGANIZATION) }),
    ],
  ])(
    "refuses a transaction whose echo answers %s, by a stable cause, and does not repeat it",
    async (_name, answer) => {
      const { driver, transactions } = driverAnswering(answer);

      const failure = await rejectionOf(
        jobExecutorOver(driver).queryOne(readsOne),
      );

      expect(failure).toBeInstanceOf(ScopedExecutorError);
      expect(jobFailureCauseOf(failure)).toBe("context-mismatch");
      expect(transactions).toHaveLength(1);
    },
  );

  it("refuses a reply that does not hold one result for every statement sent", async () => {
    const driver: ScopedDriver<RecordedStatement> = {
      sql: recordedStatement,
      transaction: () =>
        Promise.resolve([[{ set_config: "3" }], [{ context_guard: 1 }]]),
    };

    const failure = await rejectionOf(
      jobExecutorOver(driver).queryOne(readsOne),
    );

    expect(jobFailureCauseOf(failure)).toBe("context-mismatch");
  });

  it("sends nothing more once an echo has been refused, whichever call asks", async () => {
    let echoes = 0;
    const { driver, transactions } = driverAnswering(() => {
      echoes += 1;
      return echoes === 1 ? [{ organization_id: null }] : rightEcho();
    });
    const executor = jobExecutorOver(driver);

    const first = await rejectionOf(executor.queryOne(readsOne));
    const second = await rejectionOf(executor.queryOne(readsOne));

    expect(jobFailureCauseOf(first)).toBe("context-mismatch");
    expect(jobFailureCauseOf(second)).toBe("context-mismatch");
    expect(transactions).toHaveLength(1);
  });

  it("keeps the refusal of one organization's executor from stopping another's", async () => {
    const refusing = driverAnswering(() => []);
    const answering = driverAnswering(rightEcho);
    const refused = jobExecutorOver(refusing.driver);

    await rejectionOf(refused.queryOne(readsOne));
    const rows = await jobExecutorOver(answering.driver).queryOne(readsOne);

    expect(rows).toEqual([{ answer: 1 }]);
  });

  it("holds no driver text in the failure it raises", async () => {
    const { driver } = driverAnswering(() => [
      { organization_id: "SECRET-9f2e" },
    ]);

    const failure = await rejectionOf(
      jobExecutorOver(driver).queryOne(readsOne),
    );

    expect(
      JSON.stringify([(failure as Error).message, (failure as Error).cause]),
    ).not.toContain("SECRET-9f2e");
  });
});

/**
 * A database as far as the guard needs one: it applies a transaction's statements in order, the context statement
 * sets `app.org_id` to what it names (or to `context`, for a driver that dropped or changed it), the guard raises as
 * Postgres does, and a transaction that raises applies nothing. What the fake cannot show is that the real statement
 * raises and the real database rolls back; the live arm shows that.
 */
function modelledDatabase(context: string | null | undefined) {
  const applied: string[] = [];
  const driver: ScopedDriver<RecordedStatement> = {
    sql: recordedStatement,
    transaction(statements) {
      let current: string | null = null;
      const pending: string[] = [];
      const answers: unknown[] = [];
      for (const statement of statements) {
        if (statement.text === CONTEXT_TEXT) {
          current =
            context === undefined ? String(statement.values[0]) : context;
          answers.push([{ set_config: current }]);
        } else if (statement.text.startsWith(GUARD_PREFIX)) {
          if (current !== statement.values[0]) {
            return Promise.reject(
              Object.assign(
                new NeonDbError(
                  `invalid input syntax for type integer: "${GUARD_MARKER}"`,
                ),
                { code: "22P02" },
              ),
            );
          }
          answers.push([{ context_guard: 1 }]);
        } else if (statement.text === ECHO_TEXT) {
          answers.push([{ organization_id: current }]);
        } else {
          pending.push(statement.text);
          answers.push([{ answer: 1 }]);
        }
      }
      applied.push(...pending);
      return Promise.resolve(answers);
    },
  };
  return { driver, applied };
}

const writesARow = () => recordedStatement`insert into planted values (1)`;

describe("the guard that aborts a transaction in a mismatched context", () => {
  it("lets a transaction through whose context is the job's organization, and applies its statements", async () => {
    const { driver, applied } = modelledDatabase(undefined);

    const rows = await jobExecutorOver(driver).queryOne(writesARow);

    expect(rows).toEqual([{ answer: 1 }]);
    expect(applied).toEqual(["insert into planted values (1)"]);
  });

  it.each([
    ["no context at all, as when the set_config was dropped", null],
    ["an empty context", ""],
    ["another organization's context", String(OTHER_ORGANIZATION)],
  ])(
    "applies no statement after the guard when the context is %s, and names the cause",
    async (_name, context) => {
      const { driver, applied } = modelledDatabase(context);

      const failure = await rejectionOf(
        jobExecutorOver(driver).queryAll((scope) => [
          scope.sql`insert into planted values (1)`,
          scope.sql`delete from planted`,
        ]),
      );

      expect(applied).toEqual([]);
      expect(failure).toBeInstanceOf(ScopedExecutorError);
      expect(jobFailureCauseOf(failure)).toBe("context-mismatch");
    },
  );

  it("is sent once, and sends nothing after the guard raised", async () => {
    const database = modelledDatabase(null);
    let sends = 0;
    const counting: ScopedDriver<RecordedStatement> = {
      sql: database.driver.sql,
      transaction(statements, mode) {
        sends += 1;
        return database.driver.transaction(statements, mode);
      },
    };
    const executor = jobExecutorOver(counting);

    await rejectionOf(executor.queryOne(writesARow));
    await rejectionOf(executor.queryOne(writesARow));

    expect(sends).toBe(1);
  });

  it("builds a guard whose failure the planner cannot fold: a case over a stable setting, never a literal division", async () => {
    const recorder = recordingOnly();
    await rejectionOf(jobExecutorOver(recorder).queryOne(readsOne));

    const text = recorder.sent[1]?.text ?? "";

    expect(text).toContain("current_setting('app.org_id', true)");
    expect(text).toContain("is not distinct from");
    expect(text).toContain("::int");
    expect(text).not.toMatch(/\d\s*\/\s*0/);
  });

  it.each([
    ["division by zero", "22012", "division by zero"],
    [
      "an integer cast of other text",
      "22P02",
      'invalid input syntax for type integer: "abc"',
    ],
  ])("does not read %s as a mismatch", async (_name, code, message) => {
    const driver: ScopedDriver<RecordedStatement> = {
      sql: recordedStatement,
      transaction: () =>
        Promise.reject(Object.assign(new NeonDbError(message), { code })),
    };

    const failure = await rejectionOf(
      jobExecutorOver(driver).queryOne(readsOne),
    );

    expect(jobFailureCauseOf(failure)).toBeUndefined();
  });
});

function recordingOnly(): ScopedDriver<RecordedStatement> & {
  sent: RecordedStatement[];
} {
  const sent: RecordedStatement[] = [];
  return {
    sent,
    sql: recordedStatement,
    transaction: (statements) => {
      sent.push(...statements);
      return Promise.reject(new Error("stop after recording"));
    },
  };
}

describe("what the job executor does not take for a refusal", () => {
  it("reads a driver failure as the executor does, with no mismatch cause", async () => {
    const driver: ScopedDriver<RecordedStatement> = {
      sql: recordedStatement,
      transaction: () =>
        Promise.reject(
          Object.assign(new NeonDbError("down"), { code: "22012" }),
        ),
    };

    const failure = await rejectionOf(
      jobExecutorOver(driver).queryOne(readsOne),
    );

    expect(failure).toMatchObject({
      failure: "database",
      cause: { code: "22012" },
    });
    expect(jobFailureCauseOf(failure)).toBeUndefined();
  });

  it("repeats a transient failure as the request path does, the echo checked on the send that lands", async () => {
    let sends = 0;
    const { driver, transactions } = driverAnswering(rightEcho);
    const flaky: ScopedDriver<RecordedStatement> = {
      sql: driver.sql,
      transaction(statements, mode) {
        sends += 1;
        return sends === 1
          ? Promise.reject(new SyntaxError("Unexpected end of JSON input"))
          : driver.transaction(statements, mode);
      },
    };

    const rows = await jobExecutorOver(flaky).queryOne(readsOne);

    expect(rows).toEqual([{ answer: 1 }]);
    expect(sends).toBe(2);
    expect(transactions).toHaveLength(1);
  });

  it.each([
    ["nothing", undefined],
    ["a plain error", new Error("boom")],
    ["a text", "context-mismatch"],
  ])("names no cause for %s", (_name, failure) => {
    expect(jobFailureCauseOf(failure)).toBeUndefined();
  });
});

describe("the job executor's opener", () => {
  it("refuses an organization id that is not a positive whole number, before it opens anything", () => {
    expect(() =>
      openJobScopedExecutor(0 as never, "postgresql://u:p@h.invalid/d"),
    ).toThrow();
  });

  it("names its organization, as every executor does", () => {
    const executor = openJobScopedExecutor(
      ORGANIZATION,
      "postgresql://u:p@h.invalid/d",
    );

    expect(executor.organizationId).toBe(ORGANIZATION);
  });
});
