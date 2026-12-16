import { describe, expect, it } from "vitest";

import type { MigrationFile } from "../src/migration-files.js";
import { laterMigrationIsolationFindings } from "./support/later-migration-isolation.js";
import {
  MEASURED_POLICY_TEXT,
  POLICY_NAME,
  organizationIdColumnDisagreements,
  rowSecurityDisagreements,
} from "./support/row-security-catalogue.js";
import type {
  PolicyRow,
  RowSecurityCatalogue,
  RowSecurityTableRow,
} from "./support/row-security-catalogue.js";

/**
 * Adversarial QA of W9-4 (the M18 W9 plan, D12 and the QA charge): holes a later migration can open that the check
 * should name. Offline. Each case is a synthetic `0056`; the assertion is that at least one finding exists.
 */

const CANONICAL =
  "(organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))";

function synthetic(sql: string): MigrationFile {
  return {
    version: 56,
    fileName: "0056_synthetic.sql",
    sql,
    checksum: "synthetic",
  };
}

function findingsOf(sql: string): number {
  return laterMigrationIsolationFindings([synthetic(sql)]).length;
}

const ISOLATED_NEW_TABLE = `
  create table fittings (organization_id bigint not null);
  alter table fittings enable row level security;
  alter table fittings force row level security;
  create policy organization_isolation on fittings as permissive for all to public
    using ${CANONICAL} with check ${CANONICAL};`;

describe("W9-4 refuses DML that names no organization, however the statement is shaped", () => {
  it.each<[string, string]>([
    [
      "a CTE-prefixed insert into a tenant table",
      "with s as (select 1 as v) insert into designs (id, schema_version, document, write_token_hash) select 'x', 1, '{}', 'h' from s;",
    ],
    [
      "a CTE-prefixed update with no organization in its where",
      "with s as (select 'a' as id) update designs set document = '{}' from s where designs.id = s.id;",
    ],
    [
      "a CTE-prefixed delete with no organization in its where",
      "with s as (select 'a' as id) delete from designs using s where designs.id = s.id;",
    ],
    [
      "an insert naming organization_id only inside a subselect of an unnamed column list",
      "insert into designs select * from staging where organization_id = 3;",
    ],
    [
      "an update whose only organization_id is in set",
      "update designs set organization_id = 3 where id = 'a';",
    ],
    [
      "an update whose only organization_id is inside a subquery",
      "update designs set document = '{}' where id in (select id from other where organization_id = 3);",
    ],
    [
      "a delete whose only organization_id is inside a subquery",
      "delete from designs where id in (select id from other where organization_id = 3);",
    ],
    [
      "an update whose only organization_id is in a returning clause",
      "update designs set document = '{}' where id = 'a' returning organization_id;",
    ],
    [
      "an insert whose organization_id is in a column name with a different suffix",
      "insert into designs (id, parent_organization_id) values ('a', 3);",
    ],
    [
      "an insert whose values text mentions organization_id as a string",
      "insert into designs (id) values ('organization_id');",
    ],
    [
      "an unqualified-schema-quoted insert",
      `insert into "public"."designs" ("id") values ('a');`,
    ],
    [
      "an aliased insert with no organization",
      "insert into designs as d (id) values ('a');",
    ],
    ["a truncate-free delete of every row", "delete from designs;"],
    ["an update with no where at all", "update designs set document = '{}';"],
    [
      "a delete of a table the file itself creates",
      `${ISOLATED_NEW_TABLE} delete from fittings where id = 'a';`,
    ],
  ])("reports %s", (_label, sql) => {
    expect(findingsOf(sql)).toBeGreaterThan(0);
  });
});

/**
 * What W9-4 does not read (a second permissive policy, `alter policy`, a `disable`/`no force`, a restored default) is
 * left to W9-3 by the plan (section 2, Out). So the state each one would leave is fed to W9-3's comparators: the hole
 * is closed after the fact or it is closed nowhere.
 */
describe("the state a later migration could leave is reported by W9-3's comparators", () => {
  const canonicalPolicy: PolicyRow = {
    tableName: "designs",
    policyName: POLICY_NAME,
    command: "ALL",
    permissive: "PERMISSIVE",
    roles: ["public"],
    qual: MEASURED_POLICY_TEXT,
    withCheck: MEASURED_POLICY_TEXT,
  };
  const enforced: RowSecurityTableRow = {
    tableName: "designs",
    isEnabled: true,
    isForced: true,
  };

  function disagreementsOf(catalogue: RowSecurityCatalogue): string[] {
    return rowSecurityDisagreements(catalogue, ["designs"]);
  }

  it("is silent about the unchanged table (the control)", () => {
    expect(
      disagreementsOf({ tables: [enforced], policies: [canonicalPolicy] }),
    ).toEqual([]);
  });

  it.each<[string, RowSecurityCatalogue]>([
    [
      "a second permissive policy using (true)",
      {
        tables: [enforced],
        policies: [
          canonicalPolicy,
          {
            ...canonicalPolicy,
            policyName: "open_read",
            qual: "true",
            withCheck: "true",
          },
        ],
      },
    ],
    [
      "organization_isolation altered to using (true)",
      {
        tables: [enforced],
        policies: [{ ...canonicalPolicy, qual: "true", withCheck: "true" }],
      },
    ],
    [
      "row security disabled",
      {
        tables: [{ ...enforced, isEnabled: false }],
        policies: [canonicalPolicy],
      },
    ],
    [
      "force removed",
      {
        tables: [{ ...enforced, isForced: false }],
        policies: [canonicalPolicy],
      },
    ],
    ["the policy dropped", { tables: [enforced], policies: [] }],
    [
      "the policy narrowed to select",
      {
        tables: [enforced],
        policies: [{ ...canonicalPolicy, command: "SELECT" }],
      },
    ],
    [
      "the policy made restrictive",
      {
        tables: [enforced],
        policies: [{ ...canonicalPolicy, permissive: "RESTRICTIVE" }],
      },
    ],
    [
      "the policy limited to one role",
      {
        tables: [enforced],
        policies: [{ ...canonicalPolicy, roles: ["app_m18"] }],
      },
    ],
  ])("reports %s", (_label, catalogue) => {
    expect(disagreementsOf(catalogue).length).toBeGreaterThan(0);
  });

  it("reports a restored organization_id default", () => {
    expect(
      organizationIdColumnDisagreements(
        [{ tableName: "designs", isNullable: false, defaultExpression: "2" }],
        ["designs"],
      ),
    ).toHaveLength(1);
  });

  it("reports a tenant table whose organization_id became nullable", () => {
    expect(
      organizationIdColumnDisagreements(
        [{ tableName: "designs", isNullable: true, defaultExpression: null }],
        ["designs"],
      ),
    ).toHaveLength(1);
  });

  it("is not satisfied by a default of null written as the text 'NULL'", () => {
    expect(
      organizationIdColumnDisagreements(
        [
          {
            tableName: "designs",
            isNullable: false,
            defaultExpression: "NULL::bigint",
          },
        ],
        ["designs"],
      ),
    ).toHaveLength(1);
  });
});

describe("W9-4 refuses a new table that is isolated in appearance only", () => {
  it.each<[string, string]>([
    [
      "a create table ... as select",
      "create table copy_of_designs as select * from designs;",
    ],
    [
      "a create table ... (like designs)",
      "create table copy_of_designs (like designs including all);",
    ],
    [
      "a create unlogged table",
      "create unlogged table scratch_rows (organization_id bigint);",
    ],
    [
      "a partition of a tenant table",
      "create table designs_2027 partition of designs for values in (3);",
    ],
    [
      "a quoted table name",
      `create table "fittings" (organization_id bigint not null);`,
    ],
    [
      "a table in another schema",
      "create table audit.fittings (organization_id bigint not null);",
    ],
    [
      "a canonical policy that lacks a for-all-to-public clause",
      `create table fittings (organization_id bigint not null);
       alter table fittings enable row level security;
       alter table fittings force row level security;
       create policy organization_isolation on fittings for select using ${CANONICAL} with check ${CANONICAL};`,
    ],
    [
      "the canonical policy named on a different table",
      `create table fittings (organization_id bigint not null);
       create table fixtures (organization_id bigint not null);
       alter table fittings enable row level security;
       alter table fittings force row level security;
       alter table fixtures enable row level security;
       alter table fixtures force row level security;
       create policy organization_isolation on fittings for all to public using ${CANONICAL} with check ${CANONICAL};`,
    ],
    [
      "the policy present but row security only enabled, never forced",
      `create table fittings (organization_id bigint not null);
       alter table fittings enable row level security;
       create policy organization_isolation on fittings for all to public using ${CANONICAL} with check ${CANONICAL};`,
    ],
    [
      "the policy present but row security only forced, never enabled",
      `create table fittings (organization_id bigint not null);
       alter table fittings force row level security;
       create policy organization_isolation on fittings for all to public using ${CANONICAL} with check ${CANONICAL};`,
    ],
    [
      "a canonical-looking expression with a different setting name",
      `create table fittings (organization_id bigint not null);
       alter table fittings enable row level security;
       alter table fittings force row level security;
       create policy organization_isolation on fittings for all to public
         using (organization_id = (select nullif(current_setting('app.other', true), '')::bigint))
         with check (organization_id = (select nullif(current_setting('app.other', true), '')::bigint));`,
    ],
  ])("reports %s", (_label, sql) => {
    expect(findingsOf(sql)).toBeGreaterThan(0);
  });
});

/**
 * The module's own comment declares these unread ("a `do` block, or a `with … insert`" — the second is red above).
 * `it.fails` records each as a surviving gap: the test turns red the day the check learns to read it.
 */
describe("W9-4's declared lexical limits (surviving gaps)", () => {
  it.fails("does not read an insert inside a do block", () => {
    expect(
      findingsOf(
        "do $$ begin insert into designs (id, schema_version, document, write_token_hash) values ('x', 1, '{}', 'h'); end $$;",
      ),
    ).toBeGreaterThan(0);
  });

  it.fails("does not read a merge into a tenant table", () => {
    expect(
      findingsOf(
        "merge into designs d using staging s on d.id = s.id when not matched then insert (id) values (s.id);",
      ),
    ).toBeGreaterThan(0);
  });

  it.fails("does not read a copy into a tenant table", () => {
    expect(findingsOf("copy designs (id) from '/tmp/x.csv';")).toBeGreaterThan(
      0,
    );
  });
});

describe("W9-4 is lexical about its cut-off", () => {
  it("holds a file with version 56 to the rule but not one at 55 or below", () => {
    const hole = "delete from designs;";

    expect(
      laterMigrationIsolationFindings([{ ...synthetic(hole), version: 55 }]),
    ).toEqual([]);
    expect(laterMigrationIsolationFindings([synthetic(hole)])).toHaveLength(1);
  });

  it("reads every file of a batch, not only the first", () => {
    const files = [
      synthetic("select 1;"),
      {
        ...synthetic("delete from designs;"),
        version: 57,
        fileName: "0057_x.sql",
      },
    ];

    expect(
      laterMigrationIsolationFindings(files).map(({ fileName }) => fileName),
    ).toEqual(["0057_x.sql"]);
  });
});
