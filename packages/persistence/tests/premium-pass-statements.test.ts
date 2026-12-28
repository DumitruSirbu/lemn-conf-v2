import { describe, expect, it } from "vitest";

import { parseOrganizationId } from "../src/organization-directory.js";
import { expiryOfStatement } from "../src/premium-pass-statements.js";
import { referencesWithoutAnOrganizationPredicate } from "./support/organization-predicate-census.js";
import { scopeProblemsIn } from "./support/qa-m18-w6a-scope-census.js";
import { statementsBuiltUnder } from "./support/recording-scoped-executor.js";

const ORGANIZATION = parseOrganizationId(73_171);
const ACCOUNT_ID = "A".repeat(21);

describe("expiryOfStatement", () => {
  it("is pinned in full: this organization's row of the account, read, never written", async () => {
    const statements = await statementsBuiltUnder(ORGANIZATION, (scope) => [
      expiryOfStatement(scope, ACCOUNT_ID),
    ]);

    expect(statements).toHaveLength(1);
    expect(statements[0]?.text.replace(/\s+/g, " ").trim()).toBe(
      "select expires_at from account_premium_passes " +
        "where organization_id = ?::bigint and account_id = ?::text",
    );
    expect(statements[0]?.values).toEqual([ORGANIZATION, ACCOUNT_ID]);
  });
});

describe("the statement censuses over expiryOfStatement", () => {
  async function expiryOf() {
    const [statement] = await statementsBuiltUnder(ORGANIZATION, (scope) => [
      expiryOfStatement(scope, ACCOUNT_ID),
    ]);
    if (statement === undefined) {
      throw new Error("the builder did not make a statement");
    }
    return statement;
  }

  it("names the organization in its one reference to account_premium_passes (text census and scope census)", async () => {
    const statement = await expiryOf();

    expect(referencesWithoutAnOrganizationPredicate(statement.text)).toEqual(
      [],
    );
    expect(scopeProblemsIn(statement, ORGANIZATION)).toEqual([]);
  });

  it("is found by the text census again once its organization predicate is gone", async () => {
    const statement = await expiryOf();

    expect(
      referencesWithoutAnOrganizationPredicate(
        statement.text.replace("organization_id = ?::bigint and ", ""),
      ),
    ).toEqual(["account_premium_passes"]);
  });
});
