import { describe, expect, it } from "vitest";

import { parseOrganizationId } from "../src/organization-directory.js";
import {
  insertBindsOrganization,
  insertsIn,
  organizationPositionsOf,
  organizationSlotParametersOf,
  topLevelTextFrom,
  topLevelWhereFrom,
} from "./support/organization-bound-positions.js";
import { tenantTablesWithoutOrganization } from "./support/organization-predicate-check.js";
import { recordedStatement } from "./support/recording-scoped-executor.js";
import { readOrganizationRule } from "./support/statement-organization-rule.js";

/**
 * The statement checkers read an insert's value, not only its column list, and an update's organization only after its
 * own `where`. Each case here is a statement written to fail one of those rules, in both checkers; the production
 * builders do not exercise them, because every one of them binds the executor's organization.
 */
const ORGANIZATION = parseOrganizationId(7);
const OTHER_ORGANIZATION = parseOrganizationId(8);
const ID = "x".repeat(21);
const TABLES = ["designs", "presets", "staff_audit_events"];

function slotsOf(sql: string): (number | undefined)[] {
  const [insert] = insertsIn(sql);
  if (insert === undefined) throw new Error("no insert in the text");
  return organizationSlotParametersOf(insert);
}

describe("the position of an insert's organization slot", () => {
  it.each<[string, string, (number | undefined)[]]>([
    [
      "a values row",
      "insert into designs (organization_id, id) values ($1::bigint, $2)",
      [0],
    ],
    [
      "a values row with the slot last",
      "insert into designs (id, organization_id) values ($1, $2)",
      [1],
    ],
    [
      "each values row of several",
      "insert into designs (id, organization_id) values ($1, $2), ($3, $4)",
      [1, 3],
    ],
    [
      "a select list",
      "insert into designs (id, organization_id) select $1::text, $2::bigint from t",
      [1],
    ],
    [
      "each arm of a union",
      "insert into designs (id, organization_id) select $1, $2 union all select $3, $4",
      [1, 3],
    ],
    [
      "a slot after a function call whose arguments hold commas",
      "insert into designs (id, organization_id) values (coalesce($1, $2), $3)",
      [2],
    ],
    [
      "a slot after a string that holds a comma and a parenthesis",
      "insert into designs (id, note, organization_id) values ($1, 'a, (b', $2)",
      [1],
    ],
    [
      "a select slot after a cast of a function call",
      "insert into presets (id, organization_id) select decode($1::text, 'hex'), $2 from room",
      [1],
    ],
    [
      "an insert with an alias",
      "insert into designs as d (organization_id) values ($1)",
      [0],
    ],
  ])("is read from %s", (_label, sql, expected) => {
    expect(slotsOf(sql)).toEqual(expected);
  });

  it.each<[string, string]>([
    ["a literal", "insert into designs (organization_id) values (2)"],
    [
      "a coalesce of parameters",
      "insert into designs (organization_id) values (coalesce($1, $2))",
    ],
    ["a column", "insert into designs (organization_id) select s.org from s"],
    [
      "a cast that is not bigint",
      "insert into designs (organization_id) values ($1::text)",
    ],
    [
      "an arithmetic expression",
      "insert into designs (organization_id) values ($1 + 0)",
    ],
  ])("is not a parameter when the slot holds %s", (_label, sql) => {
    expect(slotsOf(sql)).toEqual([undefined]);
  });

  it.each<[string, string]>([
    ["no column list", "insert into designs values ($1, $2)"],
    ["a parenthesised select", "insert into designs (select $1, $2 from s)"],
    ["a column list without it", "insert into designs (id) values ($1)"],
  ])("is none for an insert with %s", (_label, sql) => {
    expect(slotsOf(sql)).toEqual([]);
  });

  it("is unreadable when the text after the column list is neither values nor select", () => {
    expect(
      slotsOf(
        "insert into designs (organization_id) with s as (select 1) select $1",
      ),
    ).toEqual([undefined]);
  });

  it("binds the organization only when every row holds it", () => {
    const [insert] = insertsIn(
      "insert into designs (organization_id) values ($1), ($2)",
    );
    if (insert === undefined) throw new Error("no insert in the text");

    expect(
      insertBindsOrganization(
        insert,
        [ORGANIZATION, ORGANIZATION],
        ORGANIZATION,
      ),
    ).toBe(true);
    expect(
      insertBindsOrganization(
        insert,
        [ORGANIZATION, OTHER_ORGANIZATION],
        ORGANIZATION,
      ),
    ).toBe(false);
  });
});

describe("the positions a text names as the organization", () => {
  it("lists every predicate and every insert slot, whatever the parameters hold", () => {
    const text = `
      with moved as (
        update presets set note = $1 where organization_id = $2::bigint and id = $3
      ), audited as (
        insert into staff_audit_events (id, organization_id) select $4, $5::bigint from moved
      )
      select 1 from designs d where d.organization_id = $6 and d.hidden_at < $7::bigint`;

    expect(organizationPositionsOf(text)).toEqual([1, 4, 5]);
  });

  it("leaves out a bigint that is not the organization, and a predicate written inside a string", () => {
    const text =
      "select 1 from designs where note = 'organization_id = $1' and size < $2::bigint and organization_id = $3";

    expect(organizationPositionsOf(text)).toEqual([2]);
  });

  it("lists nothing for a text that names no organization", () => {
    expect(
      organizationPositionsOf("select 1 from organizations where id = $1"),
    ).toEqual([]);
  });
});

describe("the text a group holds at its own level", () => {
  it("drops a nested group and stops at the parenthesis that closes its own", () => {
    const text = "a, f(b, (c)), d) and e";

    expect(topLevelTextFrom(text, 0)).toBe("a, f, d");
  });

  it("empties a string, so a parenthesis inside it neither opens nor closes a group", () => {
    expect(topLevelTextFrom("a = ')' and b) c", 0).replace(/\s+/g, " ")).toBe(
      "a = and b",
    );
  });

  it("reads an update's where, and finds none in a text without one", () => {
    expect(
      topLevelWhereFrom(
        "set a = (select 1 where true) where b = 1 returning x",
        0,
      ),
    ).toBe(" b = 1 returning x");
    expect(topLevelWhereFrom("set a = 1", 0)).toBe("");
  });
});

describe("the statement checkers refuse an insert whose slot is not the organization", () => {
  const FAILING: [string, ReturnType<typeof recordedStatement>, string][] = [
    [
      "a values row bound to another organization",
      recordedStatement`insert into presets (organization_id, id) values (${OTHER_ORGANIZATION}::bigint, ${ID})`,
      "presets",
    ],
    [
      "a select list bound to another organization",
      recordedStatement`insert into presets (id, organization_id) select ${ID}, ${OTHER_ORGANIZATION}::bigint from room`,
      "presets",
    ],
    [
      "the second values row bound to another organization",
      recordedStatement`insert into presets (organization_id, id) values (${ORGANIZATION}::bigint, ${ID}), (${OTHER_ORGANIZATION}::bigint, ${ID})`,
      "presets",
    ],
    [
      "the second union arm bound to another organization",
      recordedStatement`insert into presets (organization_id, id) select ${ORGANIZATION}::bigint, ${ID} union all select ${OTHER_ORGANIZATION}::bigint, ${ID}`,
      "presets",
    ],
    [
      "a slot behind a function call, bound to another organization",
      recordedStatement`insert into presets (id, organization_id) values (coalesce(${ID}, ${ID}), ${OTHER_ORGANIZATION}::bigint)`,
      "presets",
    ],
    [
      "a slot that holds a literal while the organization is bound elsewhere in the statement",
      recordedStatement`insert into presets (organization_id, id) select 2, ${ID} from presets where organization_id = ${ORGANIZATION}::bigint`,
      "presets",
    ],
    [
      "a slot that is the organization wrapped in a function",
      recordedStatement`insert into presets (organization_id, id) values (coalesce(${ORGANIZATION}::bigint, 0), ${ID})`,
      "presets",
    ],
  ];

  it.each(FAILING)("%s: predicate check", (_label, statement) => {
    expect(
      tenantTablesWithoutOrganization(statement, ORGANIZATION).some((problem) =>
        problem.startsWith("into "),
      ),
    ).toBe(true);
  });

  it.each(FAILING)("%s: statement rule", (_label, statement, table) => {
    expect(
      readOrganizationRule(statement, ORGANIZATION, TABLES).violations,
    ).toContain(
      `insert into ${table} does not put the organization in organization_id`,
    );
  });

  it("names the second insert of a statement when only the first binds the organization", () => {
    const statement = recordedStatement`
      with first as (
        insert into presets (organization_id, id) values (${ORGANIZATION}::bigint, ${ID}) returning id
      ), second as (
        insert into staff_audit_events (id, organization_id) select ${ID}, ${OTHER_ORGANIZATION}::bigint from first returning id
      )
      select 1`;

    expect(tenantTablesWithoutOrganization(statement, ORGANIZATION)).toEqual([
      "into staff_audit_events",
    ]);
    const reading = readOrganizationRule(statement, ORGANIZATION, TABLES);
    expect(reading.referenceCount).toBe(2);
    expect(reading.violations).toEqual([
      "insert into staff_audit_events does not put the organization in organization_id",
    ]);
  });

  it("names an insert with no column list, which the rule used to leave unseen", () => {
    const statement = recordedStatement`insert into presets select ${ORGANIZATION}::bigint, ${ID}`;

    expect(tenantTablesWithoutOrganization(statement, ORGANIZATION)).toEqual([
      "into presets",
    ]);
    expect(readOrganizationRule(statement, ORGANIZATION, TABLES)).toEqual({
      referenceCount: 1,
      violations: [
        "insert into presets does not put the organization in organization_id",
      ],
    });
  });
});

describe("the statement checkers accept an insert whose every slot is the organization", () => {
  const PASSING: [string, ReturnType<typeof recordedStatement>][] = [
    [
      "a values row",
      recordedStatement`insert into presets (id, organization_id) values (${ID}, ${ORGANIZATION}::bigint)`,
    ],
    [
      "two values rows",
      recordedStatement`insert into presets (organization_id, id) values (${ORGANIZATION}, ${ID}), (${ORGANIZATION}::bigint, ${ID})`,
    ],
    [
      "a select list with a function call before the slot",
      recordedStatement`insert into presets (id, organization_id) select decode(${ID}, 'hex'), ${ORGANIZATION}::bigint from room`,
    ],
    [
      "a values row whose function call holds commas before the slot",
      recordedStatement`insert into presets (id, organization_id) values (coalesce(${ID}, ${ID}), ${ORGANIZATION}::bigint)`,
    ],
  ];

  it.each(PASSING)("%s", (_label, statement) => {
    expect(tenantTablesWithoutOrganization(statement, ORGANIZATION)).toEqual(
      [],
    );
    expect(
      readOrganizationRule(statement, ORGANIZATION, TABLES).violations,
    ).toEqual([]);
  });
});

describe("the statement checkers read an update's organization only after its own where", () => {
  it("names an update whose organization is only in its set", () => {
    const statement = recordedStatement`update presets set organization_id = ${ORGANIZATION}::bigint, note = ${ID} where id = ${ID}`;

    expect(tenantTablesWithoutOrganization(statement, ORGANIZATION)).toEqual([
      "update presets",
    ]);
  });

  it("names an aliased update whose organization is only in its set, in the statement rule", () => {
    const statement = recordedStatement`update presets p set note = (select 1 from presets p where p.organization_id = ${ORGANIZATION}::bigint) where p.id = ${ID}`;

    expect(
      readOrganizationRule(statement, ORGANIZATION, TABLES).violations,
    ).toContain(
      "presets (as p) has no p.organization_id = <the organization> predicate",
    );
  });

  it("accepts an update whose organization follows its where", () => {
    const statement = recordedStatement`update presets p set note = ${ID} where p.id = ${ID} and p.organization_id = ${ORGANIZATION}::bigint`;

    expect(tenantTablesWithoutOrganization(statement, ORGANIZATION)).toEqual(
      [],
    );
    expect(
      readOrganizationRule(statement, ORGANIZATION, TABLES).violations,
    ).toEqual([]);
  });
});

describe("the statement checkers read a using table as a reference", () => {
  const DELETE_WITHOUT_USING_PREDICATE = recordedStatement`
    delete from designs d using presets p
    where d.organization_id = ${ORGANIZATION}::bigint and p.id = d.id`;

  it("names a using table with no predicate of its own", () => {
    expect(
      tenantTablesWithoutOrganization(
        DELETE_WITHOUT_USING_PREDICATE,
        ORGANIZATION,
      ),
    ).toEqual(["using presets p"]);
  });

  it("names it in the statement rule, and counts it", () => {
    const reading = readOrganizationRule(
      DELETE_WITHOUT_USING_PREDICATE,
      ORGANIZATION,
      TABLES,
    );

    expect(reading.referenceCount).toBe(2);
    expect(reading.violations).toEqual([
      "presets (as p) has no p.organization_id = <the organization> predicate",
    ]);
  });

  it("accepts a using table that carries its predicate", () => {
    const statement = recordedStatement`
      delete from designs d using presets p
      where d.organization_id = ${ORGANIZATION}::bigint and p.organization_id = ${ORGANIZATION}::bigint and p.id = d.id`;

    expect(tenantTablesWithoutOrganization(statement, ORGANIZATION)).toEqual(
      [],
    );
    expect(
      readOrganizationRule(statement, ORGANIZATION, TABLES).violations,
    ).toEqual([]);
  });
});
