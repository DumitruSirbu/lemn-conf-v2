import { describe, expect, it } from "vitest";
import { EXPECTED_CASCADE_KEYS } from "./support/cascade-keys.js";

import { readdirSync, readFileSync } from "node:fs";

import {
  collapseWhitespace,
  fencedBlocksOf,
  readRepositoryFile,
  repositoryFileExists,
  sorted,
  tablesForcedBy0054,
  textBetween,
  valuesListOf,
} from "./support/m18-runbook-text.js";
import { M18_TENANT_TABLES } from "./support/m18-tables.js";

/**
 * The deploy-order runbook read as text, with no database (M18 W8b, W8b-14; parent plan W8-3). Each stop condition is a
 * sentence the runbook must keep, in order. The window block is compared with a copy committed here, so a change to
 * either one is a deliberate edit of both. What the pre-flight and the catalogue query read from real rows is the
 * owner's and the coordinator's, not this file's.
 */
const RUNBOOK_PATH = "docs/runbooks/m18-deploy-order.md";
const PREFLIGHT_PATH = "docs/runbooks/m18-contract-preflight.sql";
const GRANTS_RUNBOOK_PATH =
  "docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md";

const runbook = readRepositoryFile(RUNBOOK_PATH);
const flatRunbook = collapseWhitespace(runbook);

/** W8a plan section 5.2, the block its hand-off asks to be carried between step 2 and step 3, copied once. */
const WINDOW_BLOCK_LINES: readonly string[] = [
  "> **Between step 2 and step 3** (M18 code on the expand-only schema, minutes, attended), four same-organization",
  "> **races** answer a store error instead of their normal answer, and so does one single-request case: a contact",
  "> request whose freshly drawn reference is already held (fifth row) [live: QA1.2 probe].",
  ">",
  "> | Race | Normal answer | Answer in the window | Why |",
  "> | --- | --- | --- | --- |",
  "> | A confirmation or a revert of an e-mail change racing any write that takes the same address (another confirmation, a revert, a registration) | `invalid` | `AccountStoreError` (the route's store-failure answer) | `accounts_email_normal_form_is_unique` fires first, and the matcher accepts only `0044`'s name |",
  "> | Two records of one contact request id | the replay | `ContactSubmissionStoreError` | the old PK `contact_submissions_pkey` is a non-arbiter, so 23505 |",
  "> | Two digest claims of one day | `already-claimed` | the claim fails loudly (`DIGEST_CLAIM_FAILED`) | the old PK `staff_change_digest_rounds_pkey` is a non-arbiter, so 23505 |",
  "> | Two publishes at one sequence number (price book or translations) | `changed-meanwhile` | `database` | the old global sequence constraint fires first, and the matcher accepts only the per-organization name |",
  "> | A single contact request whose drawn reference is already held (40 random bits, so about one chance in 10¹² per stored request) | a new draw, then the recording | `ContactSubmissionStoreError` | `contact_submissions_reference_is_unique` (`0008`) fires first, and the matcher accepts only `0045`'s name |",
  ">",
  "> None writes a wrong row; each is a refused request. Run step 3 immediately after step 2 is verified, and do not",
  "> treat a store error seen in that window as a defect without first checking whether it is one of these five.",
];
const WINDOW_BLOCK = WINDOW_BLOCK_LINES.join("\n");

/** The identity row of plan D8, as the runbook must print it. */
const IDENTITY_ROW =
  "select current_user, r.rolbypassrls, (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace " +
  "where n.nspname = 'public' and c.relrowsecurity) as tables_with_row_security from pg_roles r " +
  "where r.rolname = current_user";

const VALIDITY_RULE =
  "an answer to the pre-flight or to a count counts only from a role whose `rolbypassrls` is true";

/** Every refusal of W8-3, as the distinctive opening of its **Stop** sentence, in the order the runbook reaches it. */
const STOP_SENTENCES: readonly string[] = [
  "**Stop** before step 2 unless both environments' session records hold step 1's level read-back",
  "**Stop** if `rolbypassrls` is false",
  "**Stop** before step 2 if either is not so",
  "**Stop** if an unfinished session is listed",
  "**Stop** before step 1 unless the ledger ends at `0035`",
  "**Stop** before step 1 unless step 0's instant",
  "**Stop** before step 2 unless step 1 left the ledger at `0047`",
  "**Stop** before steps 3 to 5 if the SHA differs from the merge commit",
  "**Stop** before steps 3 to 5 unless the ledger ends at `0047` and the files pending are exactly `0048` to `0055`",
  "**Stop** if it names any other file, or none",
  "**Stop** on any other answer",
  "**Stop** if any recount differs from step 0's count or max id",
  "**Stop** if it returns any row: a tenant column still has a default",
];

const STEP_HEADINGS: readonly string[] = [
  "## The order across the two environments: merge once",
  "## The open gate: S0.1",
  "## The identity row",
  "## The two variables",
  "## The unfinished sessions",
  "## Pre-check A",
  "## Step 0: the restore point",
  "### M-3: what the counts must show",
  "## Step 1: expand",
  "## Step 1b: the column grants",
  "## Step 2: merge",
  "## Between step 2 and step 3: the window",
  "## Pre-check C",
  "## Steps 3 to 5",
  "## After",
  "## If M18 code misbehaves under the policies",
  "## Merge note, for the coordinator",
];

const MEASURED_POLICY_LITERAL_BODY =
  "(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS \"nullif\"))";

function positionOf(text: string, fragment: string): number {
  const position = text.indexOf(fragment);
  if (position === -1) throw new Error(`not found: ${fragment}`);
  return position;
}

/** The upper file of every "`0048` to `00NN`" range a text names as pending, in order of appearance. */
function pendingRangeEndsOf(text: string): string[] {
  return [...collapseWhitespace(text).matchAll(/`0048` to `(\d{4})`/g)].map(
    (match) => match[1] ?? "",
  );
}

const NO_DEFAULT_QUERY =
  "select c.relname, pg_get_expr(d.adbin, d.adrelid) as column_default from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where n.nspname = 'public' and c.relkind in ('r', 'p') and a.attname = 'organization_id' and not a.attisdropped and c.relname <> 'organization_domains' and pg_get_expr(d.adbin, d.adrelid) is not null";

function expectAscending(positions: readonly number[]): void {
  expect(positions).toEqual([...positions].sort((a, b) => a - b));
}

describe("the deploy-order runbook (W8b-14)", () => {
  it("holds the steps in order, from the open gate to the merge note", () => {
    const positions = STEP_HEADINGS.map((heading) =>
      positionOf(runbook, heading),
    );

    expectAscending(positions);
  });

  it("holds every stop condition as a sentence beginning Stop, in order", () => {
    const positions = STOP_SENTENCES.map((sentence) =>
      positionOf(flatRunbook, sentence),
    );

    expectAscending(positions);
  });

  it("expands both environments before the one merge, and contracts only after it", () => {
    const order = collapseWhitespace(
      textBetween(
        runbook,
        "## The order across the two environments",
        "## The open gate: S0.1",
      ),
    );

    expectAscending(
      [
        "step 1 and step 1b on **preview**, then the same four on **production**",
        "Step 2, the merge, **once**",
        "steps 3 to 5 and **After** on **preview**, then the same on **production**",
      ].map((fragment) => positionOf(order, fragment)),
    );
    expect(flatRunbook).not.toContain("one attended session per environment");
  });

  it("opens every refusal with the bold word Stop, so none hides in prose", () => {
    const refusals =
      flatRunbook.match(/\*\*Stop\*\* (?:before|if|on)\b/g) ?? [];

    expect(refusals).toHaveLength(STOP_SENTENCES.length);
  });

  it("names the pre-flight by path, the file exists, and the file is not pasted", () => {
    const aLineOfThePreflight =
      "found.is_present = (found.kind <> 'new constraint')";

    expect(runbook).toContain(PREFLIGHT_PATH);
    expect(repositoryFileExists(PREFLIGHT_PATH)).toBe(true);
    expect(runbook).not.toContain(aLineOfThePreflight);
  });

  it("prints the identity row and its validity rule before the pre-flight is used", () => {
    expect(flatRunbook).toContain(IDENTITY_ROW);
    expect(flatRunbook).toContain(VALIDITY_RULE);
    expectAscending([
      positionOf(runbook, "## The identity row"),
      positionOf(runbook, "## Pre-check C"),
    ]);
  });

  it("carries the W8a section 5.2 block verbatim, between step 2 and step 3", () => {
    expect(runbook).toContain(WINDOW_BLOCK);
    expectAscending([
      positionOf(runbook, "## Step 2: merge"),
      positionOf(runbook, WINDOW_BLOCK),
      positionOf(runbook, "## Pre-check C"),
    ]);
  });

  it("names the pipeline's refusal, the S0.1 gate as met, and no URL", () => {
    expect(runbook).toContain("migrate:attended-pending-check <environment>");
    expect(flatRunbook).toContain(
      "refuses (exit 1) while an attended file is pending",
    );
    expect(flatRunbook).toContain("S0.1");
    expect(flatRunbook).toContain("S0.1 (owner-run, met 2026-12-24)");
    expect(runbook).not.toContain("://");
  });

  it("tells the coordinator to expect exit 1 naming 0055 alone on the test database, before any push, and to stop if it names 0054 too", () => {
    const mergeNote = collapseWhitespace(
      runbook.slice(positionOf(runbook, "## Merge note, for the coordinator")),
    );

    expect(mergeNote).toContain("migrate:attended-pending-check test");
    expect(mergeNote).toContain("exit 1 naming `0055` alone");
    expect(mergeNote).not.toContain("naming `0054` alone");
    expect(mergeNote).toContain("lemn_conf_m18_test");
    expect(mergeNote).toContain("**before any push**");
    expect(mergeNote).toContain(
      "If it names `0054` too, `0054`'s apply there is still owed: stop and report it, and do not absorb it.",
    );
  });

  it("orders the merge note: the read-only check, one runner invocation, the W9-2 and catalogue files, then the after-0055 drill", () => {
    const mergeNote = collapseWhitespace(
      runbook.slice(positionOf(runbook, "## Merge note, for the coordinator")),
    );

    expectAscending(
      [
        "migrate:attended-pending-check test",
        "One runner invocation (`migrate test`)",
        "The W9-2 and catalogue files, as the owner",
        "in its after-`0055` form (the current one)",
      ].map((fragment) => positionOf(mergeNote, fragment)),
    );
  });

  it("names the eight attended files, 0048 to 0055, wherever steps 2 to 5 name the files pending", () => {
    const step2 = collapseWhitespace(
      textBetween(runbook, "## Step 2: merge", "**Pre-check B"),
    );
    const preCheckC = collapseWhitespace(
      textBetween(runbook, "## Pre-check C", "## Steps 3 to 5"),
    );
    const steps3to5 = collapseWhitespace(
      textBetween(runbook, "## Steps 3 to 5", "## After"),
    );

    expect(step2).toContain(
      "`0048` to `0055` (eight attended files) are pending",
    );
    expect(preCheckC).toContain("because `0048` to `0055` are pending");
    expect(preCheckC).toContain(
      "the files pending are exactly `0048` to `0055` (eight attended files)",
    );
    expect(preCheckC).toContain(
      "must name exactly those same eight files, `0048` to `0055`",
    );
    expect(steps3to5).toContain(
      "applies `0048` to `0055` (eight attended files)",
    );
  });

  it("names no range of pending files that ends before 0055, and the range check reports one that does", () => {
    const stepsTwoToFive = textBetween(runbook, "## Step 2: merge", "## After");
    const sabotaged = stepsTwoToFive.replace(
      "applies `0048` to `0055`",
      "applies `0048` to `0054`",
    );

    expect(pendingRangeEndsOf(stepsTwoToFive)).toEqual(Array(5).fill("0055"));
    expect(flatRunbook).not.toContain("once W9 lands");
    expect(pendingRangeEndsOf(sabotaged)).toContain("0054");
  });

  it("lists step 1b's grant sections by headings that exist in the grants runbook", () => {
    const grantsHeadings = readRepositoryFile(GRANTS_RUNBOOK_PATH)
      .split("\n")
      .filter((line) => line.startsWith("## "))
      .map((line) => line.replaceAll("`", ""));
    const step1b = textBetween(runbook, "## Step 1b:", "## Step 2:");
    const named = [...step1b.matchAll(/^- `(## [^\n]+)`$/gm)].map((match) =>
      (match[1] ?? "").replaceAll("`", ""),
    );

    expect(named).toHaveLength(6);
    expect(named).toContain(
      "## For 0036_create_organizations.sql (M18 wave W1, added 2026-12-11)",
    );
    for (const heading of named) {
      expect(grantsHeadings).toContain(heading);
    }
  });
});

describe("the After section's check that no tenant organization_id has a default (W9-8)", () => {
  const afterSection = textBetween(
    runbook,
    "## After",
    "## If M18 code misbehaves",
  );
  const item4 = textBetween(
    afterSection,
    "4. **No tenant `organization_id` has a default.**",
    "**Stop** if it returns",
  );

  it("runs the read-only pg_attrdef query for tenant columns with a default and expects no rows", () => {
    const queries = fencedBlocksOf(item4).map(collapseWhitespace);

    expect(queries).toEqual([NO_DEFAULT_QUERY]);
    expect(collapseWhitespace(item4)).toContain("It must return **no rows**");
    expect(collapseWhitespace(item4)).toContain(
      "`organization_domains` is a platform table and is excluded",
    );
  });

  it("is reached after the recounts, as item 4 of the After section", () => {
    expectAscending([
      positionOf(afterSection, "3. M-3's recount"),
      positionOf(
        afterSection,
        "4. **No tenant `organization_id` has a default.**",
      ),
    ]);
  });

  it("the query check bites: a query that tests for the default 2 instead of any default is not the reviewed text", () => {
    const sabotaged = collapseWhitespace(
      fencedBlocksOf(item4)[0] ?? "",
    ).replace("is not null", "is distinct from '2'");

    expect(sabotaged).not.toBe(NO_DEFAULT_QUERY);
  });
});

describe("the catalogue query of the After section (W8-2)", () => {
  const catalogueSql = fencedBlocksOf(
    textBetween(
      runbook,
      "<!-- begin catalogue-check -->",
      "<!-- end catalogue-check -->",
    ),
  ).join("\n");

  it("lists the tables migration 0054 forces, read from the SQL file, and the hand-written tenant tables", () => {
    const listed = valuesListOf(catalogueSql);

    expect(sorted(listed)).toEqual(sorted(tablesForcedBy0054()));
    expect(sorted(listed)).toEqual(sorted(M18_TENANT_TABLES));
    expect(listed).toHaveLength(27);
  });

  it("compares the policy text with the measured form, quotes doubled and case kept, for qual and with check", () => {
    const occurrences =
      catalogueSql.split(MEASURED_POLICY_LITERAL_BODY).length - 1;

    expect(occurrences).toBe(2);
  });

  it("quotes the coordinator's live run of the query in place of a not-run mark", () => {
    const afterSection = collapseWhitespace(
      runbook.slice(positionOf(runbook, "## After")),
    );

    expect(flatRunbook).not.toContain("NOT RUN");
    expect(afterSection).toContain(
      "measured on `lemn_conf_m18_w8a` on 2026-12-15 by the W8b coordinator session",
    );
    expect(afterSection).toContain("`rolbypassrls` true");
    expect(afterSection).toContain(
      "27 rows, every one with `is_listed` true, `relrowsecurity` true, `relforcerowsecurity` true, `policy_count` 1 and `is_as_expected` true, and no unlisted row",
    );
  });
});

const MIGRATIONS_DIRECTORY = new URL("../src/migrations/", import.meta.url);
const MIGRATIONS_BEFORE_M18 = readdirSync(MIGRATIONS_DIRECTORY)
  .filter((file) => file.endsWith(".sql") && file < "0036")
  .sort();
const PRE_M18_SQL = MIGRATIONS_BEFORE_M18.map((file) =>
  readRepositoryFile(`packages/persistence/src/migrations/${file}`),
).join("\n");

/** The `timestamptz` columns a table has after migrations 0001 to 0035: its create statement, and its alter statements. */
function timestampColumnsOf(table: string): string[] {
  const create = new RegExp(
    `create table if not exists ${table} \\(([\\s\\S]*?)\\n\\);`,
  ).exec(PRE_M18_SQL)?.[1];
  if (create === undefined) throw new Error(`no create table for ${table}`);
  const alters = [
    ...PRE_M18_SQL.matchAll(
      new RegExp(`alter table (?:if exists )?${table}\\b([^;]*);`, "g"),
    ),
  ].map((match) => match[1] ?? "");
  return [create, ...alters].flatMap((text) =>
    [
      ...text.matchAll(
        /^\s*(?:add column (?:if not exists )?)?(\w+) timestamptz\b/gm,
      ),
    ].map((match) => match[1] ?? ""),
  );
}

/** One `delete from <table>` the application's source runs: where, and on which table. */
interface SourceDelete {
  readonly table: string;
  readonly location: string;
}

const SOURCE_DIRECTORIES = ["packages/persistence/src", "apps/web/src"];
const DELETE_FROM = /\bdelete\s+from\s+(?:public\.)?(\w+)/i;

function isNormalPathSource(relativePath: string): boolean {
  return (
    /\.tsx?$/.test(relativePath) &&
    !relativePath.includes("/migrations/") &&
    !relativePath.endsWith("-for-tests.ts") &&
    !/\.test\.tsx?$/.test(relativePath)
  );
}

function isCommentLine(line: string): boolean {
  return /^\s*(\*|\/\/|\/\*)/.test(line);
}

/** Every `delete from <table>` in the normal-path source of both packages, test helpers and comments excluded. */
function sourceDeletes(): SourceDelete[] {
  const repositoryRoot = new URL("../../../", import.meta.url);
  return SOURCE_DIRECTORIES.flatMap((directory) =>
    readdirSync(new URL(`${directory}/`, repositoryRoot), { recursive: true })
      .map((entry) => `${directory}/${String(entry).replaceAll("\\", "/")}`)
      .filter(isNormalPathSource)
      .flatMap((relativePath) =>
        readFileSync(new URL(relativePath, repositoryRoot), "utf8")
          .split("\n")
          .flatMap((line, index) => {
            const table = isCommentLine(line)
              ? undefined
              : DELETE_FROM.exec(line)?.[1];
            return table === undefined
              ? []
              : [{ table, location: `${relativePath}:${String(index + 1)}` }];
          }),
      ),
  );
}

function lineOf(location: string): string {
  const [relativePath = "", lineNumber = "0"] = location.split(":");
  return (
    readRepositoryFile(relativePath).split("\n")[Number(lineNumber) - 1] ?? ""
  );
}

/** Names that mean "this row was born now": a weaker table may hold none of them. */
const BIRTH_COLUMN_NAMES = [
  "created_at",
  "occurred_at",
  "published_at",
  "claimed_at",
];
/** Names of a timestamp that is rewritten with the row, or a window bound: the only ones a weaker table may hold. */
const REWRITTEN_COLUMN_NAMES = [
  "captured_at",
  "changed_at",
  "seen_at",
  "acknowledged_at",
  "updated_at",
  "saved_at",
  "received_at",
  "window_start",
  "window_end",
];

function markedBlock(name: string): string {
  return textBetween(runbook, `<!-- begin ${name} -->`, `<!-- end ${name} -->`);
}

type TableClass = "exact" | "weaker" | "pruned";

interface ClassRow {
  readonly table: string;
  readonly tableClass: TableClass;
  readonly ageColumn: string | undefined;
  readonly orderedId: string | undefined;
  readonly deleteAt: string | undefined;
}

const CLASS_ROWS: ClassRow[] = [
  ...markedBlock("m3-classes").matchAll(
    /^\| `(\w+)` \| (exact|weaker|pruned) \| (?:`(\w+)`|none) \| (?:`(\w+)`|none) \| (?:`([^`]+)`|none) \|$/gm,
  ),
].map((match) => ({
  table: match[1] ?? "",
  tableClass: (match[2] ?? "exact") as TableClass,
  ageColumn: match[3],
  orderedId: match[4],
  deleteAt: match[5],
}));

function rowsOfClass(tableClass: TableClass): ClassRow[] {
  return CLASS_ROWS.filter((row) => row.tableClass === tableClass);
}

function tablesOfClass(tableClass: TableClass): string[] {
  return rowsOfClass(tableClass).map((row) => row.table);
}

describe("M-3 after the 2026-12-15 amendment: nothing that existed at step 0 was lost or moved (R1.7)", () => {
  const step0 = collapseWhitespace(
    textBetween(runbook, "## Step 0: the restore point", "## Step 1: expand"),
  );
  const after = collapseWhitespace(
    textBetween(runbook, "## After", "## If M18 code misbehaves"),
  );

  it("is marked as a dated amendment of the parent plan's M-3 rule, with the coordinator's reason", () => {
    expect(step0).toContain(
      "Amendment of the parent plan's M-3 rule: coordinator ruling 2026-12-15; the equality rule cannot hold on a live site.",
    );
    expect(step0).toContain(
      "**nothing that existed at step 0 was lost or moved**, except where the application itself deletes. New rows are expected and are never a stop condition",
    );
  });

  it("names T0 as the database's now(), taken in one transaction, with the count of the rows created at or before it", () => {
    expect(step0).toContain("**T0**, the database's own `now()`");
    expect(step0).toContain("one `begin read only;` ... `commit;` script");
    expect(step0).toContain(
      "the count of rows created at or before T0, by the table's own creation timestamp column",
    );
    expect(step0).toContain("max of it over those same rows");
    expect(step0).toContain(
      "select now() as t0, count(*) as rows_at_or_before_t0, max(<ordered id>) as max_id from <table> where <age column> <= now()",
    );
  });

  it("recounts only the rows created at or before T0, per organization, and compares with step 0's count and max id", () => {
    expect(after).toContain(
      "**the recount of the rows created at or before T0 equals step 0's count.**",
    );
    expect(after).toContain(
      "select organization_id, count(*) as rows_at_or_before_t0, max(<ordered id>) as max_id from <table> where <age column> <= '<T0>' group by organization_id",
    );
    expect(after).toContain(
      "A row grouped under any other organization is a row that moved.",
    );
  });

  it("checks that no row has an organization_id outside organizations", () => {
    expect(after).toContain(
      "No row has an `organization_id` that is not in `organizations`.",
    );
    expect(after).toContain(
      "select count(*) as orphan_rows from <table> t where not exists (select 1 from organizations o where o.id = t.organization_id)",
    );
  });

  it("asks again for the pre-flight's violation counts, being 0, and stops on any difference", () => {
    expect(after).toContain(
      "The pre-flight's violation counts are still 0.** Run the second statement of `docs/runbooks/m18-contract-preflight.sql`",
    );
    expect(after).toContain(
      "**Stop** if any recount differs from step 0's count or max id, if a weaker table's count is below step 0's, if a pruned table has a surviving row of T0 or earlier outside organization `2`, if any orphan count is above 0, or if any violation count is above 0",
    );
    expect(after).toContain(
      "A count above step 0's is not a stop: new rows are expected.",
    );
  });

  it("states the weaker check as count at least step 0's", () => {
    expect(after).toContain(
      "**Weaker** (10 tables): `select count(*) from <table> where organization_id = 2` must be **at least** step 0's count.",
    );
  });

  it("states the pruned check: the count may drop, the exact rule does not apply, and only organization and orphans are checked", () => {
    expect(after).toContain(
      "**Pruned** (3 tables): **the count may drop**, and the exact-recount rule does not apply.",
    );
    expect(after).toContain(
      "every surviving row created at or before T0 still has its step-0 `organization_id`, which is `2`",
    );
    expect(after).toContain(
      "select count(*) as moved_rows from <table> where <age column> <= '<T0>' and organization_id <> 2",
    );
    expect(after).toContain(
      "A pruned table's count below step 0's is not a stop either.",
    );
  });
});

describe("the three classes of tenant table, read from the runbook and held to the source (R1.7)", () => {
  const deletes = sourceDeletes();
  const tablesWithDelete = [...new Set(deletes.map((found) => found.table))];

  it("puts each of 0054's 27 tables in exactly one class (the classes describe M18's deploy; a table a later migration adds is not one of them)", () => {
    const classified = CLASS_ROWS.map((row) => row.table);

    expect(sorted(classified)).toEqual(sorted(tablesForcedBy0054()));
    expect(sorted(classified)).toEqual(sorted(M18_TENANT_TABLES));
    expect(new Set(classified).size).toBe(classified.length);
    expect(tablesOfClass("exact")).toHaveLength(14);
    expect(tablesOfClass("weaker")).toHaveLength(10);
    expect(tablesOfClass("pruned")).toHaveLength(3);
  });

  it("finds the application's deletes: the scan reads real source, so a vacuous scan cannot pass", () => {
    expect(deletes.length).toBeGreaterThanOrEqual(3);
    expect(sorted(tablesWithDelete)).toContain("rate_limit_counters");
  });

  it("classes as pruned exactly M18's tenant tables the normal-path source deletes from (the classes are M18's and frozen: a later table the source prunes is not one)", () => {
    const deletedTenantTables = tablesWithDelete.filter((table) =>
      M18_TENANT_TABLES.includes(table),
    );

    expect(sorted(tablesOfClass("pruned"))).toEqual(
      sorted(deletedTenantTables),
    );
  });

  it.each(rowsOfClass("pruned").map((row) => [row.table, row] as const))(
    "%s (pruned): cites the file and line of a delete from it, and the line is one",
    (table, row) => {
      const cited = row.deleteAt ?? "";

      expect(deletes.map((found) => found.location)).toContain(cited);
      expect(lineOf(cited).toLowerCase()).toMatch(
        new RegExp(`delete\\s+from\\s+(public\\.)?${table}\\b`),
      );
    },
  );

  it.each(
    [...rowsOfClass("exact"), ...rowsOfClass("weaker")].map(
      (row) => [row.table, row] as const,
    ),
  )(
    "%s (exact or weaker): the source has no delete from it, and the runbook cites none",
    (table, row) => {
      expect(tablesWithDelete).not.toContain(table);
      expect(row.deleteAt).toBeUndefined();
    },
  );

  it.each(rowsOfClass("exact").map((row) => [row.table, row] as const))(
    "%s (exact): its creation timestamp exists in the migrations as a timestamptz",
    (table, row) => {
      expect(row.ageColumn).toBeDefined();
      expect(timestampColumnsOf(table)).toContain(row.ageColumn);
    },
  );

  it.each(
    rowsOfClass("pruned")
      .filter((row) => row.ageColumn !== undefined)
      .map((row) => [row.table, row] as const),
  )(
    "%s (pruned): its age column exists in the migrations as a timestamptz",
    (table, row) => {
      expect(timestampColumnsOf(table)).toContain(row.ageColumn);
    },
  );

  it("names an ordered id only for the three exact tables whose id is a per-organization counter", () => {
    const withOrderedId = CLASS_ROWS.flatMap((row) =>
      row.orderedId === undefined ? [] : [`${row.table}.${row.orderedId}`],
    );

    expect(sorted(withOrderedId)).toEqual([
      "catalogue_availability_changes.revision",
      "price_book_versions.sequence_number",
      "translation_versions.sequence_number",
    ]);
    expect(
      rowsOfClass("exact").flatMap((row) =>
        row.orderedId === undefined ? [] : [row.table],
      ),
    ).toHaveLength(3);
  });

  it.each(tablesOfClass("weaker").map((table) => [table] as const))(
    "%s (weaker): the migrations give it no write-once creation timestamp, only the rewritten kinds the runbook names",
    (table) => {
      const step0 = collapseWhitespace(
        textBetween(runbook, "### M-3:", "## Step 1: expand"),
      );

      for (const column of timestampColumnsOf(table)) {
        expect(BIRTH_COLUMN_NAMES).not.toContain(column);
        expect(REWRITTEN_COLUMN_NAMES).toContain(column);
        expect(step0).toContain(`\`${column}\``);
      }
    },
  );

  it("finds the timestamp columns it claims about: rate_limit_counters has only window columns", () => {
    expect(sorted(timestampColumnsOf("rate_limit_counters"))).toEqual([
      "window_end",
      "window_start",
    ]);
    expect(timestampColumnsOf("csp_report_cursor")).toEqual([]);
  });
});

/** One foreign key declared `on delete cascade`: deleting a row of `parent` deletes rows of `child`. */
interface CascadeKey {
  readonly child: string;
  readonly parent: string;
}

const CREATE_TABLE_ANCHOR = /create table (?:if not exists )?(\w+) \(/g;
const ALTER_TABLE_ANCHOR = /alter table (?:if exists )?(\w+)\s+add constraint/g;
const CASCADE_REFERENCE =
  /references\s+(\w+)\s*\([^)]*\)\s+on\s+delete\s+cascade/gi;

function lastAnchorBefore(
  sql: string,
  anchor: RegExp,
  position: number,
): { readonly table: string; readonly at: number } | undefined {
  const found = [...sql.matchAll(anchor)].filter(
    (match) => match.index < position,
  );
  const last = found.at(-1);
  return last === undefined
    ? undefined
    : { table: last[1] ?? "", at: last.index };
}

/**
 * Every `on delete cascade` key of one migration's text, comments removed. The child is the table of the nearest
 * `create table` (an inline key) or `alter table ... add constraint` (a composite key of 0051 or 0052) before it.
 */
function cascadeKeysOf(migrationSql: string): CascadeKey[] {
  const sql = migrationSql.replace(/--[^\n]*/g, "");
  return [...sql.matchAll(CASCADE_REFERENCE)].flatMap((match) => {
    const create = lastAnchorBefore(sql, CREATE_TABLE_ANCHOR, match.index);
    const alter = lastAnchorBefore(sql, ALTER_TABLE_ANCHOR, match.index);
    const nearest = [create, alter]
      .filter((anchor) => anchor !== undefined)
      .sort((a, b) => b.at - a.at)[0];
    return nearest === undefined
      ? []
      : [{ child: nearest.table, parent: match[1] ?? "" }];
  });
}

function allCascadeKeys(): CascadeKey[] {
  return readdirSync(MIGRATIONS_DIRECTORY)
    .filter((file) => file.endsWith(".sql"))
    .sort()
    .flatMap((file) =>
      cascadeKeysOf(
        readRepositoryFile(`packages/persistence/src/migrations/${file}`),
      ),
    );
}

/** The children a delete can reach that the pruned class does not account for: each is a table whose exact recount fails. */
function cascadeChildrenOutsideTheClass(
  keys: readonly CascadeKey[],
  classes: readonly ClassRow[],
): string[] {
  const classOf = (table: string): TableClass | undefined =>
    classes.find((row) => row.table === table)?.tableClass;
  return keys
    .filter(
      (key) =>
        classOf(key.parent) === "pruned" && classOf(key.child) === "exact",
    )
    .map((key) => `${key.child} (cascade from ${key.parent})`);
}

describe("a delete of a pruned table cannot cascade into an exact one (R1.7, the cascade limit)", () => {
  const keys = allCascadeKeys();
  const named = [
    ...new Set(keys.map((key) => `${key.child} -> ${key.parent}`)),
  ].sort();

  it("parses the cascade foreign keys of every migration, inline and composite, and names them", () => {
    expect(keys.length).toBeGreaterThan(0);
    expect(named).toEqual([...EXPECTED_CASCADE_KEYS]);
  });

  it("finds the composite keys of 0051 and 0052 as well as the inline ones", () => {
    const composite = cascadeKeysOf(
      readRepositoryFile(
        "packages/persistence/src/migrations/0052_contact_and_digest_keys_contract.sql",
      ),
    );
    const inline = cascadeKeysOf(
      readRepositoryFile(
        "packages/persistence/src/migrations/0030_create_design_thumbnails.sql",
      ),
    );

    expect(composite).toEqual([
      { child: "contact_submission_views", parent: "contact_submissions" },
    ]);
    expect(inline).toEqual([{ child: "design_thumbnails", parent: "designs" }]);
  });

  it("classes every child of a pruned table as pruned or weaker, today none being exact", () => {
    expect(cascadeChildrenOutsideTheClass(keys, CLASS_ROWS)).toEqual([]);
  });

  it("is pointed at by the runbook's note on cascades", () => {
    expect(flatRunbook).toContain(
      "**Cascades.** A delete of a pruned table's row must not delete rows of an exact table: `m18-deploy-order-runbook.test.ts` reads every `on delete cascade` key from the migrations",
    );
  });

  it("goes red when a cascade from presets into an exact table is planted", () => {
    const planted = cascadeKeysOf(
      `alter table design_notes add constraint design_notes_preset_fkey
         foreign key (organization_id, id) references presets (organization_id, id) on delete cascade;`,
    );

    expect(planted).toEqual([{ child: "design_notes", parent: "presets" }]);
    expect(
      cascadeChildrenOutsideTheClass([...keys, ...planted], CLASS_ROWS),
    ).toEqual(["design_notes (cascade from presets)"]);
  });
});
