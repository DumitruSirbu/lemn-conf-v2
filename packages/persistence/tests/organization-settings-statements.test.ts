import { describe, expect, it } from "vitest";

import { parseOrganizationId } from "../src/organization-directory.js";
import { readOrganizationSettingsStatement } from "../src/organization-settings-statements.js";
import {
  expectStatementNamesTheOrganization,
  referencesWithoutAnOrganizationPredicate,
} from "./support/organization-predicate-census.js";
import {
  tenantReferenceCount,
  tenantTablesWithoutOrganization,
} from "./support/organization-predicate-check.js";
import { scopeProblemsIn } from "./support/qa-m18-w6a-scope-census.js";
import { statementsBuiltUnder } from "./support/recording-scoped-executor.js";

/**
 * `NeonOrganizationSettingsStore`'s one statement, read as text with no database (M23 W2 S2): the organization is the
 * scope's alone and is named once, and both readings of the statement rule (M18 W6a) accept it. What Postgres does with
 * it is the live file's to show (slice I).
 */
const ORGANIZATION = parseOrganizationId(424_242);

async function theStatement() {
  const statements = await statementsBuiltUnder(ORGANIZATION, (scope) => [
    readOrganizationSettingsStatement(scope),
  ]);
  expect(statements).toHaveLength(1);
  const [statement] = statements;
  if (statement === undefined) throw new Error("no statement was built");
  return statement;
}

describe("readOrganizationSettingsStatement", () => {
  it("reads the seven columns of the one table, the locales as jsonb, and names the organization once in its predicate", async () => {
    const { text, values } = await theStatement();

    expect(text.replace(/\s+/g, " ").trim()).toBe(
      "select to_jsonb(s.locales) as locales, s.default_locale, s.display_name, s.notification_address, " +
        "s.uses_deployment_notification_address, s.uses_deployment_shop_phone, s.uses_deployment_origin " +
        "from organization_settings s where s.organization_id = ?::bigint",
    );
    expect(values).toEqual([ORGANIZATION]);
  });

  it("reads nothing it could write, and no column the role has no grant on", async () => {
    const { text } = await theStatement();

    expect(text).not.toMatch(/\b(insert|update|delete|truncate)\b/i);
    expect(text).not.toMatch(/\bselect\s+\*/i);
  });

  it("passes the statement rule as the first reading has it: the table carries an organization predicate bound to the scope's organization", async () => {
    expectStatementNamesTheOrganization(
      await theStatement(),
      ORGANIZATION,
      "read settings",
    );
  });

  it("passes the second reading, which asks each reference of its own scope, alias and parameter", async () => {
    expect(scopeProblemsIn(await theStatement(), ORGANIZATION)).toEqual([]);
  });

  it("passes the third reading, over the numbered text: one tenant reference, tied to the organization", async () => {
    const statement = await theStatement();

    expect(tenantReferenceCount(statement)).toBe(1);
    expect(tenantTablesWithoutOrganization(statement, ORGANIZATION)).toEqual(
      [],
    );
  });

  it("is a tenant reference the census can see: a copy with the predicate deleted is refused by every reading", async () => {
    const statement = await theStatement();
    const withoutPredicate = {
      ...statement,
      text: statement.text.replace(/where s\.organization_id = \?::bigint/, ""),
      numberedText: statement.numberedText.replace(
        /where s\.organization_id = \$\d+::bigint/,
        "",
      ),
      values: [],
    };

    expect(
      referencesWithoutAnOrganizationPredicate(withoutPredicate.text),
    ).toEqual(["organization_settings s"]);
    expect(scopeProblemsIn(withoutPredicate, ORGANIZATION)).not.toEqual([]);
    expect(
      tenantTablesWithoutOrganization(withoutPredicate, ORGANIZATION),
    ).toEqual(["from organization_settings s"]);
  });
});
