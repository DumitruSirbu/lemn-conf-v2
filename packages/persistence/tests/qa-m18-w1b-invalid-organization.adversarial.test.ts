import { describe, expect, it } from "vitest";

import { NeonCspReportStore } from "../src/neon-csp-report-store.js";
import { NeonRateLimitStore } from "../src/neon-rate-limit-store.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { ScopedExecutor } from "../src/scoped-executor.js";
import type { ScopedDriver } from "../src/scoped-executor.js";
import { aBareRow } from "./support/csp-report-fixtures.js";
import { recordedStatement } from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";

/**
 * M18 W1b, QA: an executor, and so every store built on it, must not send a statement for an organization that is not a
 * positive safe integer. The plan names the hazard (M18 section 7, W1b: "a hit, total or prune that runs with no
 * organization ... reports success"): `set_config('app.org_id', null, true)` reads and deletes nothing and answers a
 * prune as a success of none. The web limiter guards its own door (`enforceRateLimit`); the executor is the door every
 * W1b store goes through, and it takes whatever it is handed, since a cast makes any value an `OrganizationId`.
 *
 * Red until the executor refuses such an id at construction or at the first query, before any `transaction` is sent.
 * The driver here answers every transaction as the database answers one that found nothing, so a missing guard shows as
 * a resolved promise and a counted `transaction`, not as a driver failure.
 */
const NOT_AN_ORGANIZATION: readonly (readonly [string, unknown])[] = [
  ["zero", 0],
  ["minus zero", -0],
  ["a negative", -1],
  ["a fraction", 1.5],
  ["not a number", Number.NaN],
  ["infinity", Number.POSITIVE_INFINITY],
  ["an unsafe integer", Number.MAX_SAFE_INTEGER + 1],
  ["numeric text", "2"],
  ["a bigint", 2n],
  ["undefined", undefined],
  ["null", null],
];

function answeringDriver() {
  let transactions = 0;
  const driver: ScopedDriver<RecordedStatement> = {
    sql: recordedStatement,
    transaction(statements) {
      transactions += 1;
      return Promise.resolve([
        [],
        ...statements.slice(1).map(() => [{ removed: 0 }]),
      ]);
    },
  };
  return { driver, transactions: () => transactions };
}

/** What happened when the store was asked: it never reached the database, or it did and said so. */
async function reachedTheDatabase(
  organization: unknown,
  ask: (executor: ScopedExecutor<RecordedStatement>) => Promise<unknown>,
): Promise<boolean> {
  const { driver, transactions } = answeringDriver();
  try {
    const executor = new ScopedExecutor(organization as OrganizationId, driver);
    await ask(executor);
  } catch {
    // A refusal at construction or at the query is the guard the test wants.
  }
  return transactions() > 0;
}

describe.each(NOT_AN_ORGANIZATION)(
  "an executor handed an organization that is %s",
  (_label, organization) => {
    it("sends no statement for the rate-limit store's prune", async () => {
      const reached = await reachedTheDatabase(organization, (executor) =>
        new NeonRateLimitStore(executor as never).pruneExpired(new Date()),
      );

      expect(reached).toBe(false);
    });

    it("sends no statement for the rate-limit store's totals", async () => {
      const reached = await reachedTheDatabase(organization, (executor) =>
        new NeonRateLimitStore(executor as never).totalsOfWindow(
          {
            startsAt: new Date("2026-01-01T00:00:00Z"),
            endsAt: new Date("2026-01-01T01:00:00Z"),
          },
          1,
        ),
      );

      expect(reached).toBe(false);
    });

    it("sends no statement for the CSP report store's write", async () => {
      const reached = await reachedTheDatabase(organization, (executor) =>
        new NeonCspReportStore(executor as never).recordReport(
          aBareRow("c".repeat(64)),
        ),
      );

      expect(reached).toBe(false);
    });
  },
);

describe("the same questions asked of an executor with an organization that is valid", () => {
  it("do reach the database, so the cases above fail for the id and for nothing else", async () => {
    const reached = await Promise.all([
      reachedTheDatabase(2, (executor) =>
        new NeonRateLimitStore(executor as never).pruneExpired(new Date()),
      ),
      reachedTheDatabase(Number.MAX_SAFE_INTEGER, (executor) =>
        new NeonCspReportStore(executor as never).recordReport(
          aBareRow("c".repeat(64)),
        ),
      ),
    ]);

    expect(reached).toEqual([true, true]);
  });
});
