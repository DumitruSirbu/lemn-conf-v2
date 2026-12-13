import { describe, expect, it } from "vitest";

import { parseOrganizationId } from "../src/organization-directory.js";
import {
  loadViewStatement,
  recordViewStatement,
} from "../src/sent-kitchen-view-statements.js";
import { statementsBuiltUnder } from "./support/recording-scoped-executor.js";
import { aViewOf } from "./support/sent-kitchen-view-repository-contract.js";
import { readOrganizationRule } from "./support/statement-organization-rule.js";

/**
 * A-2 (M18 W4a plan, section 6): the view statements name the executor's organization on every reference to
 * `contact_submission_views`, and on no other table. The id is one no other value of a statement can equal, so a
 * predicate bound to some other parameter cannot pass for it.
 */
const ORGANIZATION = parseOrganizationId(73_141);
const ANOTHER_ORGANIZATION = parseOrganizationId(73_142);
const TABLES = ["contact_submission_views"] as const;
const REQUEST_ID = "statements-view-request-0001";

const view = aViewOf(REQUEST_ID);

/** The statement rule's reading of the first statement `build` makes under the organization. */
async function readingOfTheFirst(
  build: Parameters<typeof statementsBuiltUnder>[1],
) {
  const [statement] = await statementsBuiltUnder(ORGANIZATION, build);
  if (statement === undefined) throw new Error("the builder made no statement");
  return readOrganizationRule(statement, ORGANIZATION, TABLES);
}

describe("the sent kitchen view statements, under one organization", () => {
  it("names the organization in the record's insert and in its read-back, and nowhere else reads the table", async () => {
    const reading = await readingOfTheFirst((scope) => [
      recordViewStatement(scope, view),
    ]);

    expect(reading).toEqual({ referenceCount: 2, violations: [] });
  });

  it("names the organization in the load's one read", async () => {
    const reading = await readingOfTheFirst((scope) => [
      loadViewStatement(scope, view.tokenHash),
    ]);

    expect(reading).toEqual({ referenceCount: 1, violations: [] });
  });

  it("binds the executor's id and no other, whichever organization the executor is", async () => {
    const [record, load] = await statementsBuiltUnder(
      ANOTHER_ORGANIZATION,
      (scope) => [
        recordViewStatement(scope, view),
        loadViewStatement(scope, view.tokenHash),
      ],
    );

    expect(record?.values.filter((value) => value === ORGANIZATION)).toEqual(
      [],
    );
    expect(
      record?.values.filter((value) => value === ANOTHER_ORGANIZATION),
    ).toHaveLength(2);
    expect(load?.values).toEqual([ANOTHER_ORGANIZATION, view.tokenHash]);
  });

  it("names no table but its own", async () => {
    const statements = await statementsBuiltUnder(ORGANIZATION, (scope) => [
      recordViewStatement(scope, view),
      loadViewStatement(scope, view.tokenHash),
    ]);

    for (const { text } of statements) {
      expect(text).not.toMatch(
        /\b(contact_submissions|designs|design_share_links)\b/,
      );
      expect(text).not.toMatch(/\b(delete|truncate|drop|update)\b/);
    }
  });
});

describe("the reading of the statement rule, over statements that break it", () => {
  it("is red for a read that drops its predicate", async () => {
    const reading = await readingOfTheFirst((scope) => [
      scope.sql`select v.schema_version from contact_submission_views v where v.token_hash = ${view.tokenHash}`,
    ]);

    expect(reading.referenceCount).toBe(1);
    expect(reading.violations).toHaveLength(1);
  });

  it("is red for a predicate bound to another organization's id", async () => {
    const reading = await readingOfTheFirst((scope) => [
      scope.sql`select 1 from contact_submission_views v where v.organization_id = ${ANOTHER_ORGANIZATION}::bigint and v.token_hash = ${scope.organizationId}`,
    ]);

    expect(reading.violations).toHaveLength(1);
  });

  it("is red for a predicate on another alias than the one the table is read under", async () => {
    const reading = await readingOfTheFirst((scope) => [
      scope.sql`select 1 from contact_submission_views v where x.organization_id = ${scope.organizationId}::bigint`,
    ]);

    expect(reading.violations).toHaveLength(1);
  });

  it("is red for the second read of a statement that names the organization on the first only", async () => {
    const reading = await readingOfTheFirst((scope) => [
      scope.sql`
        select 1 from contact_submission_views v
        where v.organization_id = ${scope.organizationId}::bigint
          and exists (select 1 from contact_submission_views w where w.token_hash = ${view.tokenHash})
      `,
    ]);

    expect(reading.referenceCount).toBe(2);
    expect(reading.violations).toHaveLength(1);
  });

  it("is red for an insert whose column list omits the organization", async () => {
    const reading = await readingOfTheFirst((scope) => [
      scope.sql`insert into contact_submission_views (token_hash) values (${scope.organizationId})`,
    ]);

    expect(reading.violations).toHaveLength(1);
  });

  it("is red for an insert that lists the organization and binds another value to it", async () => {
    const reading = await readingOfTheFirst((scope) => [
      scope.sql`insert into contact_submission_views (organization_id, token_hash) values (${view.tokenHash}, ${scope.organizationId})`,
    ]);

    expect(reading.violations).toHaveLength(1);
  });

  it("is green for a read that names the organization on every reference", async () => {
    const reading = await readingOfTheFirst((scope) => [
      scope.sql`
        select 1 from contact_submission_views v
        where v.organization_id = ${scope.organizationId}::bigint
          and exists (
            select 1 from contact_submission_views w
            where w.organization_id = ${scope.organizationId}::bigint and w.token_hash = ${view.tokenHash}
          )
      `,
    ]);

    expect(reading).toEqual({ referenceCount: 2, violations: [] });
  });
});
