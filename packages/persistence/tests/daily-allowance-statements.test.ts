import { describe, expect, it } from "vitest";

import {
  pruneDaysBeforeStatement,
  spendOneStatement,
  usedOnStatement,
} from "../src/daily-allowance-statements.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { referencesWithoutAnOrganizationPredicate } from "./support/organization-predicate-census.js";
import { scopeProblemsIn } from "./support/qa-m18-w6a-scope-census.js";
import { statementsBuiltUnder } from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";

const ORGANIZATION = parseOrganizationId(73_161);
const ACCOUNT_ID = "A".repeat(21);
const DAY = "2025-03-10";
const FIGURE = 3;
const FIRST_KEPT_DAY = "2025-02-03";

async function onlyStatementOf(
  build: Parameters<typeof statementsBuiltUnder>[1],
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

const spend = () =>
  onlyStatementOf((scope) => [
    spendOneStatement(scope, {
      accountId: ACCOUNT_ID,
      day: DAY,
      figure: FIGURE,
    }),
  ]);
const usedOn = () =>
  onlyStatementOf((scope) => [
    usedOnStatement(scope, { accountId: ACCOUNT_ID, day: DAY }),
  ]);
const prune = () =>
  onlyStatementOf((scope) => [pruneDaysBeforeStatement(scope, FIRST_KEPT_DAY)]);

describe("spendOneStatement", () => {
  it("is pinned in full: the insert arm needs figure >= 1, the update arm a count strictly below it, and the organization leads and is bound once", async () => {
    const statement = await spend();

    expect(textOf(statement)).toBe(
      "insert into daily_allowance_usage as allowance (organization_id, account_id, day, used) " +
        "select ?::bigint, ?::text, ?::date, 1 " +
        "where ?::int >= 1 " +
        "on conflict (organization_id, account_id, day) " +
        "do update set used = allowance.used + 1 " +
        "where allowance.used < ?::int and allowance.organization_id = excluded.organization_id " +
        "returning allowance.used",
    );
    expect(statement.values).toEqual([
      ORGANIZATION,
      ACCOUNT_ID,
      DAY,
      FIGURE,
      FIGURE,
    ]);
  });
});

describe("usedOnStatement", () => {
  it("is pinned in full and selects the count alone, never the day", async () => {
    const statement = await usedOn();

    expect(textOf(statement)).toBe(
      "select used from daily_allowance_usage " +
        "where organization_id = ?::bigint and account_id = ?::text and day = ?::date",
    );
    expect(statement.values).toEqual([ORGANIZATION, ACCOUNT_ID, DAY]);
  });
});

describe("pruneDaysBeforeStatement", () => {
  it("is pinned in full: this organization's days strictly before the first kept day, counted", async () => {
    const statement = await prune();

    expect(textOf(statement)).toBe(
      "with removed as ( delete from daily_allowance_usage " +
        "where organization_id = ?::bigint and day < ?::date returning 1 ) " +
        "select count(*)::int as removed from removed",
    );
    expect(statement.values).toEqual([ORGANIZATION, FIRST_KEPT_DAY]);
  });
});

describe("the statement censuses over the three statements", () => {
  const BUILT = [
    ["spendOneStatement", spend],
    ["usedOnStatement", usedOn],
    ["pruneDaysBeforeStatement", prune],
  ] as const;

  it.each(BUILT)(
    "%s: every reference to daily_allowance_usage names the organization (text census and scope census)",
    async (_name, build) => {
      const statement = await build();

      expect(referencesWithoutAnOrganizationPredicate(statement.text)).toEqual(
        [],
      );
      expect(scopeProblemsIn(statement, ORGANIZATION)).toEqual([]);
    },
  );

  it("the text census finds the spend again once the insert stops listing the organization first", async () => {
    const statement = await spend();

    expect(
      referencesWithoutAnOrganizationPredicate(
        statement.text.replace("(organization_id, account_id", "(account_id"),
      ),
    ).toEqual(["insert into daily_allowance_usage"]);
  });

  it.each([
    ["usedOnStatement", usedOn],
    ["pruneDaysBeforeStatement", prune],
  ] as const)(
    "the text census finds %s again once its organization predicate is gone",
    async (_name, build) => {
      const statement = await build();

      expect(
        referencesWithoutAnOrganizationPredicate(
          statement.text.replace("organization_id = ?::bigint and ", ""),
        ),
      ).toEqual(["daily_allowance_usage"]);
    },
  );
});
