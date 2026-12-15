import { beforeEach, describe, expect, it } from "vitest";

import {
  INSUFFICIENT_PRIVILEGE,
  ROW_SECURITY_MESSAGE,
  refusalVia,
  rowsVia,
} from "./support/application-role-probe.js";
import type { RunTransaction } from "./support/application-role-probe.js";

/**
 * M18 W8b adversarial QA, no database. The no-context insert proof of `rls-organization-isolation.application-role.test.ts`
 * passes only if the helper it calls turns an accepted statement into a red test and reads a missing grant as no policy
 * refusal. Both properties live in `refusalVia` (which `refusalUnderContext` calls with the driver's transaction), which
 * no offline test exercised: the helper is run here against a recording stand-in for the driver, so that a change that
 * let an accepted insert pass, or put the context after the statement, or dropped the closing division by zero, turns
 * this file red and not a live run nobody reads. The module under test opens no connection, which is what lets this file
 * stay outside the live-suite census's lock and gate.
 */
interface RecordedQuery {
  readonly text: string;
  readonly values: readonly unknown[] | undefined;
}

const driver = {
  sent: [] as RecordedQuery[],
  outcome: undefined as unknown,
  replies: [] as unknown[],
};

const runTransaction: RunTransaction<RecordedQuery> = (build) => {
  driver.sent = build({ query: (text, values) => ({ text, values }) });
  if (driver.outcome === undefined) return Promise.resolve(driver.replies);
  return Promise.reject(Object.assign(new Error("refused"), driver.outcome));
};

beforeEach(() => {
  driver.sent = [];
  driver.outcome = undefined;
  driver.replies = [];
});

const STATEMENT = "insert into designs (id) values ('x')";

describe("refusalVia", () => {
  it("sends the context first, then the statement, then a division by zero, in one transaction", async () => {
    driver.outcome = { code: "22012", message: "division by zero" };

    await refusalVia(runTransaction, "7", STATEMENT);

    expect(driver.sent).toEqual([
      { text: "select set_config('app.org_id', $1, true)", values: ["7"] },
      { text: STATEMENT, values: undefined },
      { text: "select 1/0", values: undefined },
    ]);
  });

  it("sends no context statement for an undefined context, and the empty string as a context", async () => {
    driver.outcome = { code: "22012", message: "division by zero" };

    await refusalVia(runTransaction, undefined, STATEMENT);
    expect(driver.sent.map(({ text }) => text)).toEqual([
      STATEMENT,
      "select 1/0",
    ]);

    await refusalVia(runTransaction, "", STATEMENT);
    expect(driver.sent[0]).toEqual({
      text: "select set_config('app.org_id', $1, true)",
      values: [""],
    });
  });

  it("reports an accepted statement as an error, so a missing policy turns the proof red instead of passing it", async () => {
    driver.outcome = undefined;

    await expect(
      refusalVia(runTransaction, undefined, STATEMENT),
    ).rejects.toThrow("did not fail");
  });

  it("returns the refusal's own code, constraint and message", async () => {
    driver.outcome = {
      code: INSUFFICIENT_PRIVILEGE,
      constraint: "a_key",
      message: 'new row violates row-level security policy for table "designs"',
    };

    const refusal = await refusalVia(runTransaction, undefined, STATEMENT);

    expect(refusal.code).toBe(INSUFFICIENT_PRIVILEGE);
    expect(refusal.constraint).toBe("a_key");
    expect(refusal.message).toMatch(ROW_SECURITY_MESSAGE);
  });

  it("does not read a missing grant as a row-security refusal: both answer 42501 and only the policy's message matches", async () => {
    driver.outcome = {
      code: INSUFFICIENT_PRIVILEGE,
      message: "permission denied for table designs",
    };

    const refusal = await refusalVia(runTransaction, undefined, STATEMENT);

    expect(refusal.code).toBe(INSUFFICIENT_PRIVILEGE);
    expect(refusal.message).not.toMatch(ROW_SECURITY_MESSAGE);
  });

  it("does not read the division by zero of a statement the policy accepted as a policy refusal", async () => {
    driver.outcome = { code: "22012", message: "division by zero" };

    const refusal = await refusalVia(runTransaction, "7", STATEMENT);

    expect(refusal.code).not.toBe(INSUFFICIENT_PRIVILEGE);
    expect(refusal.message).not.toMatch(ROW_SECURITY_MESSAGE);
  });
});

describe("rowsVia", () => {
  it("answers the rows of the read, not those of the context statement, and sends the context in the same transaction", async () => {
    driver.replies = [[{ set_config: "7" }], [{ n: 3 }]];

    const rows = await rowsVia(
      runTransaction,
      "7",
      "select count(*)::int as n from designs",
    );

    expect(rows).toEqual([{ n: 3 }]);
    expect(driver.sent.map(({ text }) => text)).toEqual([
      "select set_config('app.org_id', $1, true)",
      "select count(*)::int as n from designs",
    ]);
  });

  it("sends no context statement for an undefined context and answers the one reply", async () => {
    driver.replies = [[{ n: 0 }]];

    const rows = await rowsVia(
      runTransaction,
      undefined,
      "select count(*)::int as n from designs",
    );

    expect(rows).toEqual([{ n: 0 }]);
    expect(driver.sent).toHaveLength(1);
  });
});
