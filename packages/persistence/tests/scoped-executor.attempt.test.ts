import { NeonDbError } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";

import { parseOrganizationId } from "../src/organization-directory.js";
import type { RepeatPolicy } from "../src/repeat-policy.js";
import { ScopedExecutor } from "../src/scoped-executor.js";
import type { ScopedDriver } from "../src/scoped-executor.js";
import { recordedStatement } from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";

/**
 * M18 W4b: a builder is told whether its send repeats one that failed, so a store whose retry widens a predicate (the
 * account stores' "the first attempt's own write" arm, ADR 0145) can do it under the executor and never on a first
 * attempt.
 */
const ORGANIZATION = parseOrganizationId(7);
const COLD_START = new NeonDbError(
  '{"message":"endpoint is suspended","neon:retryable":true}',
);
const EMPTY_REPLY = new SyntaxError("Unexpected end of JSON input");

/** The `isRetry` each build saw, in order, while the driver fails with `failures` in turn and then answers. */
async function isRetryPerBuild(
  failures: readonly Error[],
  repeat: RepeatPolicy,
): Promise<boolean[]> {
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
  const seen: boolean[] = [];
  await new ScopedExecutor(ORGANIZATION, driver)
    .queryOne(
      (scope) => {
        seen.push(scope.isRetry);
        return scope.sql`select ${scope.isRetry}::boolean`;
      },
      { repeat },
    )
    .catch(() => undefined);
  return seen;
}

describe("the scoped executor tells a builder whether it is a repeat", () => {
  it("builds a first send that succeeds once, as not a repeat", async () => {
    expect(await isRetryPerBuild([], "any-transient")).toEqual([false]);
  });

  it("builds the send after a transient failure as a repeat, and only that one", async () => {
    expect(await isRetryPerBuild([EMPTY_REPLY], "any-transient")).toEqual([
      false,
      true,
    ]);
  });

  it("marks every repeat after the first as a repeat under cold-start-only", async () => {
    expect(
      await isRetryPerBuild([COLD_START, COLD_START], "cold-start-only"),
    ).toEqual([false, true, true]);
  });

  it("builds once, as not a repeat, under never even when the send fails", async () => {
    expect(await isRetryPerBuild([COLD_START], "never")).toEqual([false]);
  });
});
