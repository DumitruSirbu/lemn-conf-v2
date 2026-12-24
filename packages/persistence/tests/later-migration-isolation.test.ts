import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import type { MigrationFile } from "../src/migration-files.js";
import { laterMigrationIsolationFindings } from "./support/later-migration-isolation.js";
import type { IsolationRule } from "./support/later-migration-isolation.js";
import { M18_TENANT_TABLES } from "./support/m18-tables.js";

/**
 * W9-4 (D12): the static check that refuses a migration after 0055 which would open a hole under row security. The
 * canonical expression below is written out by hand here and the function reads its own from 0054's text, so a
 * compliant file passing is also the proof that the two agree. No database.
 */

const CANONICAL =
  "(organization_id = (select nullif(current_setting('app.org_id', true), '')::bigint))";

function synthetic(sql: string, version = 56): MigrationFile {
  const fileName = `${String(version).padStart(4, "0")}_synthetic.sql`;
  return { version, fileName, sql, checksum: "synthetic" };
}

function isolationFor(table: string): string {
  return `
    alter table ${table} enable row level security;
    alter table ${table} force row level security;
    create policy organization_isolation on ${table} as permissive for all to public
      using ${CANONICAL}
      with check ${CANONICAL};`;
}

function findingsOf(sql: string): [IsolationRule, string][] {
  return laterMigrationIsolationFindings([synthetic(sql)]).map(
    ({ rule, table }) => [rule, table],
  );
}

describe("a file after 0055 that holds no hole", () => {
  it.each<[string, string]>([
    [
      "a new tenant table, enabled, forced and given the canonical policy",
      `create table if not exists fittings (id text primary key, organization_id bigint not null);
       ${isolationFor("fittings")}`,
    ],
    [
      "the same without if not exists and without as permissive",
      `create table fittings (id text primary key, organization_id bigint not null);
       alter table fittings enable row level security;
       alter table fittings force row level security;
       create policy organization_isolation on fittings for all to public
         using ${CANONICAL} with check ${CANONICAL};`,
    ],
    [
      "a platform table on the allowlist, with no policy",
      "create table if not exists organization_domains (id bigint primary key);",
    ],
    [
      "an insert on a platform table that names no organization",
      "insert into organizations (id, slug) values (9, 'x');",
    ],
    [
      "an insert naming organization_id in its column list",
      "insert into designs (id, organization_id) values ('a', 3);",
    ],
    [
      "an aliased insert naming organization_id",
      "insert into designs as d (id, organization_id) values ('a', 3) on conflict (id) do nothing;",
    ],
    [
      "an insert … select naming organization_id in its column list",
      "insert into designs (id, organization_id) select id, 3 from staging;",
    ],
    [
      "an update whose where names organization_id",
      "update designs set note = 'x' where id = 'a' and organization_id = 3;",
    ],
    [
      "an update whose parenthesised where names organization_id",
      "update designs d set note = 'x' where (d.organization_id = 3);",
    ],
    [
      "an update that filters by organization_id and also returns it",
      "update designs set note = 'x' where organization_id = 3 returning organization_id;",
    ],
    [
      "a delete whose where names organization_id",
      "delete from designs where organization_id = 3 and id = 'a';",
    ],
    [
      "a CTE-prefixed insert naming organization_id",
      "with s as (select 1 as v) insert into designs (id, organization_id) select 'x', 3 from s;",
    ],
    [
      "a CTE-prefixed update whose where names organization_id",
      "with s as (select 'a' as id) update designs set note = 'x' from s where designs.id = s.id and designs.organization_id = 3;",
    ],
    [
      "a CTE-prefixed delete whose where names organization_id",
      "with s as (select 'a' as id) delete from designs using s where designs.organization_id = 3 and designs.id = s.id;",
    ],
    [
      "a data-modifying CTE body that names organization_id",
      "with x as (insert into designs (id, organization_id) values ('a', 3) returning id) select id from x;",
    ],
    [
      "an on conflict do update, which is not a statement of its own",
      "insert into designs (id, organization_id) values ('a', 3) on conflict (id) do update set note = 'x';",
    ],
    [
      "a where whose organization_id sits in a plain parenthesised group",
      "update designs set note = 'x' where (organization_id = 3 and id = 'x');",
    ],
    [
      "a where that names organization_id beside a subquery",
      "delete from designs where organization_id = 3 and id in (select id from other where flag);",
    ],
    [
      "an update with no organization on a table that is not a tenant table",
      "update scratch set note = 'x';",
    ],
  ])("passes %s", (_label, sql) => {
    expect(findingsOf(sql)).toEqual([]);
  });
});

describe("a file after 0055 that opens a hole", () => {
  it.each<[string, string, [IsolationRule, string]]>([
    [
      "a new table with no row security at all",
      "create table fittings (id text primary key, organization_id bigint not null);",
      ["table-without-isolation", "fittings"],
    ],
    [
      "a new table whose policy is using (true)",
      `create table fittings (organization_id bigint not null);
       alter table fittings enable row level security;
       alter table fittings force row level security;
       create policy organization_isolation on fittings for all to public using (true) with check (true);`,
      ["table-without-isolation", "fittings"],
    ],
    [
      "a new table whose using is true and whose with check is canonical",
      `create table fittings (organization_id bigint not null);
       alter table fittings enable row level security;
       alter table fittings force row level security;
       create policy organization_isolation on fittings for all to public
         using (true) with check ${CANONICAL};`,
      ["table-without-isolation", "fittings"],
    ],
    [
      "a new table whose with check is true and whose using is canonical",
      `create table fittings (organization_id bigint not null);
       alter table fittings enable row level security;
       alter table fittings force row level security;
       create policy organization_isolation on fittings for all to public
         using ${CANONICAL} with check (true);`,
      ["table-without-isolation", "fittings"],
    ],
    [
      "a new table that is enabled and not forced",
      `create table fittings (organization_id bigint not null);
       alter table fittings enable row level security;
       create policy organization_isolation on fittings for all to public
         using ${CANONICAL} with check ${CANONICAL};`,
      ["table-without-isolation", "fittings"],
    ],
    [
      "a new table that is forced and not enabled",
      `create table fittings (organization_id bigint not null);
       alter table fittings force row level security;
       create policy organization_isolation on fittings for all to public
         using ${CANONICAL} with check ${CANONICAL};`,
      ["table-without-isolation", "fittings"],
    ],
    [
      "a new table whose canonical policy is on another table",
      `create table fittings (organization_id bigint not null);
       alter table fittings enable row level security;
       alter table fittings force row level security;
       ${isolationFor("designs")}`,
      ["table-without-isolation", "fittings"],
    ],
    [
      "a new table whose policy has another name",
      `create table fittings (organization_id bigint not null);
       alter table fittings enable row level security;
       alter table fittings force row level security;
       create policy tenant_only on fittings for all to public
         using ${CANONICAL} with check ${CANONICAL};`,
      ["table-without-isolation", "fittings"],
    ],
    [
      "a schema-qualified new table with no row security",
      'create table public."fittings" (organization_id bigint not null);',
      ["table-without-isolation", "fittings"],
    ],
    [
      "an insert with no column list",
      "insert into designs values ('a', 3);",
      ["insert-without-organization", "designs"],
    ],
    [
      "an insert … select with no column list",
      "insert into design_notes select * from staging;",
      ["insert-without-organization", "design_notes"],
    ],
    [
      "an insert whose column list lacks organization_id",
      "insert into designs (id, document) values ('a', '{}');",
      ["insert-without-organization", "designs"],
    ],
    [
      "an aliased insert whose column list lacks organization_id",
      "insert into designs as d (id) values ('a') on conflict (id) do nothing;",
      ["insert-without-organization", "designs"],
    ],
    [
      "an insert that reads organization_id only in its select",
      "insert into designs (id) select organization_id from staging;",
      ["insert-without-organization", "designs"],
    ],
    [
      "an insert naming organization_id only in on conflict",
      "insert into designs (id) values ('a') on conflict (organization_id, id) do nothing;",
      ["insert-without-organization", "designs"],
    ],
    [
      "an insert … (select …) with no column list",
      "insert into designs (select organization_id, id from staging);",
      ["insert-without-organization", "designs"],
    ],
    [
      "a schema-qualified insert with no organization",
      "insert into public.\"designs\" (id) values ('a');",
      ["insert-without-organization", "designs"],
    ],
    [
      "an update that names organization_id only in set",
      "update designs set organization_id = 3 where id = 'a';",
      ["update-without-organization", "designs"],
    ],
    [
      "an update with no where",
      "update presets set note = 'x';",
      ["update-without-organization", "presets"],
    ],
    [
      "an update whose organization_id sits only in a set subquery's where",
      "update designs set note = (select n from staging where organization_id = 3);",
      ["update-without-organization", "designs"],
    ],
    [
      "an update whose organization_id is only inside a string",
      "update designs set note = 'x' where id = 'organization_id = 3';",
      ["update-without-organization", "designs"],
    ],
    [
      "an update that returns organization_id and does not filter by it",
      "update designs set note = 'x' where id = 'a' returning organization_id;",
      ["update-without-organization", "designs"],
    ],
    [
      "a delete that returns organization_id and does not filter by it",
      "delete from designs where id = 'a' returning organization_id;",
      ["delete-without-organization", "designs"],
    ],
    [
      "a CTE-prefixed insert with no column list",
      "with s as (select 1 as v) insert into designs select * from s;",
      ["insert-without-organization", "designs"],
    ],
    [
      "a CTE-prefixed update with no organization in its where",
      "with s as (select 'a' as id) update designs set note = 'x' from s where designs.id = s.id;",
      ["update-without-organization", "designs"],
    ],
    [
      "a CTE-prefixed delete with no organization in its where",
      "with s as (select 'a' as id) delete from designs using s where designs.id = s.id;",
      ["delete-without-organization", "designs"],
    ],
    [
      "an insert inside a data-modifying CTE body",
      "with x as (insert into designs (id) values ('a') returning id) select id from x;",
      ["insert-without-organization", "designs"],
    ],
    [
      "a delete inside a data-modifying CTE body",
      "with x as (delete from designs where id = 'a' returning id) select id from x;",
      ["delete-without-organization", "designs"],
    ],
    [
      "an update inside a second CTE",
      "with a as (select 1), x as (update presets set note = 'x' where id = 'a' returning id) select id from x;",
      ["update-without-organization", "presets"],
    ],
    [
      "an update whose only organization_id is inside a subquery of its where",
      "update designs set note = 'x' where id in (select id from other where organization_id = 3);",
      ["update-without-organization", "designs"],
    ],
    [
      "a delete whose only organization_id is inside an exists subquery",
      "delete from designs where exists (select 1 from other where other.organization_id = 3);",
      ["delete-without-organization", "designs"],
    ],
    [
      "a delete whose only organization_id is inside a nested subquery",
      "delete from designs where id in (select id from (select id from other where organization_id = 3) o);",
      ["delete-without-organization", "designs"],
    ],
    [
      "a delete with no where",
      "delete from csp_reports;",
      ["delete-without-organization", "csp_reports"],
    ],
    [
      "a delete whose where does not name organization_id",
      "delete from accounts where id = 'a';",
      ["delete-without-organization", "accounts"],
    ],
  ])("refuses %s", (_label, sql, expected) => {
    expect(findingsOf(sql)).toEqual([expected]);
  });

  it("makes a table created by the file a tenant table for the statements that follow it", () => {
    const sql = `create table fittings (organization_id bigint not null);
      ${isolationFor("fittings")}
      insert into fittings (id) values ('a');
      delete from fittings;`;

    expect(findingsOf(sql)).toEqual([
      ["insert-without-organization", "fittings"],
      ["delete-without-organization", "fittings"],
    ]);
  });

  it("names the file and the statement as executableStatementsOf returns it", () => {
    const file = synthetic(
      "-- a comment\nUPDATE   designs\n  SET note = 'x'\n  WHERE id = 'a';",
    );

    expect(laterMigrationIsolationFindings([file])).toEqual([
      {
        fileName: "0056_synthetic.sql",
        rule: "update-without-organization",
        table: "designs",
        statement: "update designs set note = 'x' where id = 'a'",
      },
    ]);
  });

  it("reports each DML statement of one SQL statement, not only the first", () => {
    const sql =
      "with a as (delete from designs where id = 'a' returning id), b as (delete from presets where id = 'b' returning id) select 1;";

    expect(findingsOf(sql)).toEqual([
      ["delete-without-organization", "designs"],
      ["delete-without-organization", "presets"],
    ]);
  });

  it("reports every hole of a file", () => {
    const sql = `create table fittings (organization_id bigint not null);
      insert into designs values ('a');
      delete from presets;`;

    expect(findingsOf(sql)).toEqual([
      ["table-without-isolation", "fittings"],
      ["insert-without-organization", "designs"],
      ["delete-without-organization", "presets"],
    ]);
  });
});

/**
 * What a lexical check cannot judge: a predicate that names `organization_id` and does not constrain it. `it.fails`
 * records the gap, and turns red the day the check learns to read it (the module's doc comment lists every limit).
 */
describe("a predicate that names organization_id without constraining it", () => {
  it.fails(
    "is not judged: where organization_id is not null passes the check",
    () => {
      expect(
        findingsOf("delete from designs where organization_id is not null;"),
      ).not.toEqual([]);
    },
  );
});

describe("an organization_id that is not the target table's", () => {
  it.fails(
    "is not told apart: update … from u where u.organization_id passes the check",
    () => {
      expect(
        findingsOf(
          "update designs set note = 'x' from other u where designs.id = u.id and u.organization_id = 3;",
        ),
      ).not.toEqual([]);
    },
  );
});

describe("the cut-off version", () => {
  const hole = "delete from designs;";

  it("ignores a file at or before the default cut-off of 55", () => {
    expect(
      laterMigrationIsolationFindings([
        synthetic(hole, 55),
        synthetic(hole, 54),
      ]),
    ).toEqual([]);
  });

  it("examines a file at the version after the default cut-off", () => {
    expect(
      laterMigrationIsolationFindings([
        synthetic(hole, 55),
        synthetic(hole, 56),
      ]),
    ).toHaveLength(1);
  });

  it("examines exactly the files above a cut-off it is given", () => {
    const files = [synthetic(hole, 55), synthetic(hole, 56)];

    expect(
      laterMigrationIsolationFindings(files, 54).map(
        ({ fileName }) => fileName,
      ),
    ).toEqual(["0055_synthetic.sql", "0056_synthetic.sql"]);
    expect(laterMigrationIsolationFindings(files, 56)).toEqual([]);
  });
});

describe("the real migrations", () => {
  const realFiles = readMigrationFiles();

  it("hold no hole after 0055 (today that is 0056 to 0060, and a later one must keep this empty)", () => {
    expect(laterMigrationIsolationFindings(realFiles)).toEqual([]);
  });

  /**
   * Hand-written from reading 0001 to 0055, with the cut-off lowered to 0. Every entry is a statement the rule
   * rightly refuses, because each predates it:
   * - the 27 `create table`s of the tenant tables, each in its own file before 0054 and each without row security in
   *   that file: 0054 enabled, forced and gave them a policy afterwards, in a file of its own;
   * - the six seed inserts of ADR 0042's note, which name no organization and rely on the default 0055 drops.
   * `0036` creates `organizations` and `organization_domains` (allowlisted) and inserts into `organizations`, a
   * platform table: it is absent here on purpose. The files from 0037 on add columns, constraints and defaults and
   * hold no insert, update or delete; 0054 and 0055 hold only `do` blocks and `alter table`s, none of which creates a
   * table. No file holds an update or a delete of any kind.
   */
  const EXPECTED_FINDINGS_BEFORE_THE_RULE: [string, IsolationRule, string][] = [
    ["0001_create_designs.sql", "table-without-isolation", "designs"],
    [
      "0006_create_design_share_links.sql",
      "table-without-isolation",
      "design_share_links",
    ],
    [
      "0007_create_rate_limit_counters.sql",
      "table-without-isolation",
      "rate_limit_counters",
    ],
    [
      "0008_create_contact_submissions.sql",
      "table-without-isolation",
      "contact_submissions",
    ],
    // 0009 creates the cursor, seeds it, then creates the reports table.
    [
      "0009_create_csp_reports.sql",
      "table-without-isolation",
      "csp_report_cursor",
    ],
    [
      "0009_create_csp_reports.sql",
      "insert-without-organization",
      "csp_report_cursor",
    ],
    ["0009_create_csp_reports.sql", "table-without-isolation", "csp_reports"],
    [
      "0010_create_contact_submission_views.sql",
      "table-without-isolation",
      "contact_submission_views",
    ],
    ["0011_create_presets.sql", "table-without-isolation", "presets"],
    ["0012_create_accounts.sql", "table-without-isolation", "accounts"],
    [
      "0013_create_account_sessions.sql",
      "table-without-isolation",
      "account_sessions",
    ],
    [
      "0014_create_account_email_tokens.sql",
      "table-without-isolation",
      "account_email_tokens",
    ],
    [
      "0020_create_staff_audit_events.sql",
      "table-without-isolation",
      "staff_audit_events",
    ],
    ["0021_create_design_notes.sql", "table-without-isolation", "design_notes"],
    [
      "0022_create_design_request_states.sql",
      "table-without-isolation",
      "design_request_states",
    ],
    [
      "0023_create_price_book_versions.sql",
      "table-without-isolation",
      "price_book_versions",
    ],
    [
      "0024_create_price_book_draft.sql",
      "table-without-isolation",
      "price_book_draft",
    ],
    [
      "0024_create_price_book_draft.sql",
      "insert-without-organization",
      "price_book_draft",
    ],
    [
      "0025_create_catalogue_availability.sql",
      "table-without-isolation",
      "catalogue_availability_head",
    ],
    [
      "0025_create_catalogue_availability.sql",
      "insert-without-organization",
      "catalogue_availability_head",
    ],
    [
      "0025_create_catalogue_availability.sql",
      "table-without-isolation",
      "catalogue_availability_changes",
    ],
    [
      "0026_create_design_staff_seen.sql",
      "table-without-isolation",
      "design_staff_seen",
    ],
    [
      "0027_create_staff_change_digest.sql",
      "table-without-isolation",
      "staff_change_digest_rounds",
    ],
    [
      "0027_create_staff_change_digest.sql",
      "table-without-isolation",
      "staff_change_digest_entries",
    ],
    [
      "0028_create_design_price_notices.sql",
      "table-without-isolation",
      "design_price_notices",
    ],
    [
      "0029_create_kitchen_defaults.sql",
      "table-without-isolation",
      "kitchen_defaults",
    ],
    [
      "0029_create_kitchen_defaults.sql",
      "insert-without-organization",
      "kitchen_defaults",
    ],
    [
      "0030_create_design_thumbnails.sql",
      "table-without-isolation",
      "design_thumbnails",
    ],
    [
      "0033_create_preset_working_copies.sql",
      "table-without-isolation",
      "preset_working_copies",
    ],
    [
      "0034_create_translation_versions.sql",
      "table-without-isolation",
      "translation_versions",
    ],
    [
      "0034_create_translation_versions.sql",
      "insert-without-organization",
      "translation_versions",
    ],
    [
      "0035_create_translation_draft.sql",
      "table-without-isolation",
      "translation_draft",
    ],
    [
      "0035_create_translation_draft.sql",
      "insert-without-organization",
      "translation_draft",
    ],
  ];

  const filesThrough0055 = realFiles.filter(({ version }) => version <= 55);

  it("are refused statement by statement, with the rule lifted to version 0, exactly as the hand-written list says", () => {
    const findings = laterMigrationIsolationFindings(filesThrough0055, 0);

    expect(
      findings.map(({ fileName, rule, table }) => [fileName, rule, table]),
    ).toEqual(EXPECTED_FINDINGS_BEFORE_THE_RULE);
  });

  it("refuse a create table for each of the 27 tenant tables and no other, and hold six seeds", () => {
    const findings = laterMigrationIsolationFindings(filesThrough0055, 0);
    const created = findings
      .filter(({ rule }) => rule === "table-without-isolation")
      .map(({ table }) => table);
    const seeds = findings.filter(
      ({ rule }) => rule === "insert-without-organization",
    );

    expect([...created].sort()).toEqual([...M18_TENANT_TABLES].sort());
    expect(seeds.map(({ fileName }) => fileName.slice(0, 4))).toEqual([
      "0009",
      "0024",
      "0025",
      "0029",
      "0034",
      "0035",
    ]);
  });

  it("name the offending statement, so a failure shows what to fix", () => {
    const [seed] = laterMigrationIsolationFindings(filesThrough0055, 0).filter(
      ({ rule }) => rule === "insert-without-organization",
    );

    expect(seed?.statement).toBe(
      "insert into csp_report_cursor (singleton, last_number) values (true, 0) on conflict do nothing",
    );
  });
});
