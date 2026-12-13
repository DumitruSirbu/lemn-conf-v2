import { NeonDbError } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";

import { DashboardStoreError } from "../src/m10-ports.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { readScoped, writeScoped } from "../src/scoped-dashboard-rows.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";
import { newRecordingExecutor } from "./support/recording-scoped-executor.js";
import { rejectionOf } from "./support/rejection-of.js";

const ORGANIZATION = parseOrganizationId(5);
const OPERATION = "write the price draft";
const SECRET = "DRIVER-TEXT-SECRET-77c1";

function build(scope: { sql: (s: TemplateStringsArray) => RecordedStatement }) {
  return scope.sql`select 1`;
}

function refusingWith(code: string, constraint?: string) {
  return newRecordingExecutor(ORGANIZATION, () => {
    throw Object.assign(new NeonDbError(`driver text ${SECRET}`), {
      code,
      ...(constraint === undefined ? {} : { constraint }),
    });
  });
}

async function failureOf(call: Promise<unknown>): Promise<DashboardStoreError> {
  const rejection = await rejectionOf(call);
  expect(rejection).toBeInstanceOf(DashboardStoreError);
  return rejection as DashboardStoreError;
}

describe("writeScoped, a write sent once through the executor", () => {
  it("answers a failure its refusalOf does not recognise as the store error, so a missing grant is unavailable", async () => {
    const { executor, transactions } = refusingWith("42501");

    const failure = await failureOf(
      writeScoped(OPERATION, executor, build, () => undefined),
    );

    expect(failure.failure).toBe("unavailable");
    expect(transactions).toHaveLength(1);
  });

  it("answers the refusal its refusalOf reads, in place of rows, with the constraint the executor kept", async () => {
    const { executor } = refusingWith("23505", "some_constraint_name");

    const answer = await writeScoped(OPERATION, executor, build, (failure) =>
      (failure as { constraint?: string }).constraint === "some_constraint_name"
        ? ("refused" as const)
        : undefined,
    );

    expect(answer).toBe("refused");
  });

  it("sends a write exactly once after an empty reply, which a read is repeated after", async () => {
    const { executor, transactions } = newRecordingExecutor(
      ORGANIZATION,
      () => {
        throw new SyntaxError("Unexpected end of JSON input");
      },
    );

    const failure = await failureOf(writeScoped(OPERATION, executor, build));

    expect(failure.failure).toBe("database");
    expect(transactions).toHaveLength(1);
    expect(transactions[0]?.mode).toBeUndefined();
  });

  it("keeps the SQLSTATE and constraint of a failure and no driver text", async () => {
    const { executor } = refusingWith("23505", "some_constraint_name");

    const failure = await failureOf(writeScoped(OPERATION, executor, build));

    expect(failure.failure).toBe("database");
    expect(failure.cause).toMatchObject({
      code: "23505",
      constraint: "some_constraint_name",
    });
    expect(JSON.stringify([failure.message, failure.cause])).not.toContain(
      SECRET,
    );
  });
});

describe("readScoped", () => {
  it("answers a missing grant as unavailable", async () => {
    const { executor } = refusingWith("42501");

    expect(
      (await failureOf(readScoped(OPERATION, executor, build))).failure,
    ).toBe("unavailable");
  });

  it("rejects with the signal's reason, and not a store error, when the call fails after its signal aborted", async () => {
    const controller = new AbortController();
    const { executor } = newRecordingExecutor(ORGANIZATION, () => {
      controller.abort(new Error("gave up"));
      throw new SyntaxError("Unexpected end of JSON input");
    });

    const rejection = await rejectionOf(
      readScoped(OPERATION, executor, build, controller.signal),
    );

    expect(rejection).not.toBeInstanceOf(DashboardStoreError);
    expect((rejection as Error).message).toBe("gave up");
  });
});
