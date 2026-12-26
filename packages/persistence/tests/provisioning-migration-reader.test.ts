import { describe, expect, it } from "vitest";

import {
  MigrationText,
  UnmodelledMigrationShapeError,
  shippedMigrationText,
} from "./support/provisioning-migration-text.js";

/**
 * The reader of the migrations' text that the seed-list tests derive from: what it reads of the shapes the shipped
 * migrations use, and that it throws, naming the file and the statement, on a shape it does not model.
 */
function reading(
  sql: string,
  fileName = "0099_a_later_migration.sql",
): MigrationText {
  return new MigrationText([{ version: 99, fileName, sql }]);
}

describe("what the reader reads", () => {
  it("reads every shipped migration without refusing one, and finds the tenant tables", () => {
    const owned = shippedMigrationText().tablesOwnedByAnOrganization();

    expect(owned).toContain("csp_report_cursor");
    expect(owned).toContain("organization_settings");
    expect(owned).not.toContain("organizations");
  });

  it("reads a primary key made over an index in a `do` block as not null for its columns", () => {
    const text = reading(
      "create table t (organization_id bigint, x int);\ncreate unique index if not exists t_unique on t (organization_id);\ndo $$ begin if not exists (select 1 from pg_constraint where conname = 't_pkey') then alter table t add primary key using index t_unique; end if; end $$;",
    );

    expect(text.tablesOwnedByAnOrganization()).toEqual(["t"]);
  });

  it("reads a `set not null` and a table-level primary key as not null", () => {
    const text = reading(
      "create table a (organization_id bigint);\nalter table a alter column organization_id set not null;\ncreate table b (organization_id bigint, singleton boolean, primary key (organization_id, singleton));",
    );

    expect(text.tablesOwnedByAnOrganization().sort()).toEqual(["a", "b"]);
  });

  it("reads each row of a multi-row seed, and the last of a replaced check", () => {
    const text = reading(
      "create table t (x int constraint t_x check (x > 0));\nalter table t drop constraint t_x;\nalter table t add constraint t_x check (x >= 0);\ninsert into t (x) values (1), (2), (3);",
    );

    expect(text.seedInsertsOf("t").map(({ values }) => values)).toEqual([
      ["1"],
      ["2"],
      ["3"],
    ]);
    expect(text.checkExpression("t_x")).toBe("x >= 0");
  });

  it("reads no check for a constraint that its last statement dropped", () => {
    const text = reading(
      "create table t (x int constraint t_x check (x > 0));\nalter table t drop constraint t_x;",
    );

    expect(text.checkExpression("t_x")).toBeUndefined();
  });
});

describe("what the reader refuses", () => {
  const REFUSALS: readonly (readonly [string, string, string])[] = [
    [
      "a table created inside a `do` block and dropped there",
      "do $$ begin drop table accounts; end $$;",
      "drop table accounts",
    ],
    [
      "dynamic SQL in a `do` block",
      "do $$ begin execute 'alter table accounts drop column x'; end $$;",
      "execute",
    ],
    [
      "a table created `as` a query",
      "create table t2 as select 1;",
      "create table t2",
    ],
    [
      "an unlogged table",
      "create unlogged table t3 (x int);",
      "create unlogged table t3",
    ],
    [
      "an alter of a table no migration creates",
      "alter table never_created add column x int;",
      "alter table never_created",
    ],
    [
      "an insert without a column list",
      "insert into accounts values (1);",
      "insert into accounts",
    ],
    [
      "a primary key over an index it has not seen",
      "alter table accounts add primary key using index nowhere;",
      "alter table accounts add primary key",
    ],
  ];

  it.each(REFUSALS)("%s", (_name, sql, fragment) => {
    const read = () =>
      reading(`create table accounts (x int);\n${sql}`, "0099_the_one.sql");

    expect(read).toThrow(UnmodelledMigrationShapeError);
    expect(read).toThrow(/0099_the_one\.sql/);
    expect(read).toThrow(fragment);
  });

  it("names the migration's version when the file has no name", () => {
    expect(
      () => new MigrationText([{ version: 7, sql: "drop table x;" }]),
    ).toThrow(/migration 0007/);
  });
});
