import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createNeonPresetRowSource } from "../src/preset-row-source.js";
import type { PresetRowSource } from "../src/preset-row-source.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import { FAKE_ORGANIZATION_A } from "./support/fake-organizations.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  answerQueryWith,
  queryDriver,
  resetQueryDriver,
  type SentQuery,
} from "./support/mocked-neon-query-driver.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * What the scheduled presets backup reads out of `presets`, as the text that leaves for the database, with no database,
 * and what the restore recipe does with a row of an export. A restore can only bring back what was exported, so the
 * column list is the contract: since `0031` it names `sort_position`, or a full-loss restore would
 * bring every preset back unplaced and the administrator's order would be lost with the table; since `0032` it names
 * `content_revision` and `finish`, or every preset would come back at revision 1 with no finish in its name; since M18
 * (W7 D4) it names `organization_id`, read from the table, so a restore can refuse a file that holds another organization's
 * row.
 */
const BACKUP_COLUMNS = [
  "id",
  "organization_id::text as organization_id",
  "shape",
  "wall_a_mm",
  "wall_b_mm",
  "wall_c_mm",
  "height_mm",
  "schema_version",
  "design_document",
  "typed_name",
  "encode(thumbnail, 'hex') as thumbnail_hex",
  "thumbnail_type",
  "status",
  "created_at",
  "sort_position",
  "content_revision",
  "finish",
];
const PAGE_SIZE = 5;
const AFTER_ID = "an-id-from-the-previous-page";
const RESTORE_RUNBOOK = readFileSync(
  join(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "docs",
    "runbooks",
    "design-db-restore.md",
  ),
  "utf8",
);

function normalised(statement: SentQuery): string {
  return statement.text.replace(/\s+/g, " ").trim().toLowerCase();
}

/** The select list split at the commas outside parentheses, so `encode(thumbnail, 'hex')` stays one column. */
function selectedColumnsOf(statement: SentQuery): string[] {
  const text = normalised(statement);
  const listed = text.slice("select ".length, text.indexOf(" from presets"));
  const columns: string[] = [];
  let depth = 0;
  let current = "";
  for (const character of listed) {
    if (character === "(") depth += 1;
    if (character === ")") depth -= 1;
    if (character === "," && depth === 0) {
      columns.push(current.trim());
      current = "";
    } else {
      current += character;
    }
  }
  columns.push(current.trim());
  return columns;
}

function newRowSource(): PresetRowSource {
  return createNeonPresetRowSource(
    openScopedExecutor(FAKE_ORGANIZATION_A, WELL_FORMED_UNREACHABLE_VALUE),
  );
}

/** The page's own statement: the one a call sent after the executor's context statement, in its one transaction. */
function loneStatement(): SentQuery {
  expect(queryDriver.statements).toHaveLength(0);
  const [transaction, ...others] = queryDriver.transactions;
  if (transaction === undefined || others.length > 0) {
    throw new Error("the call did not send exactly one transaction");
  }
  const [context, statement, ...rest] = transaction.statements;
  if (context === undefined || statement === undefined || rest.length > 0) {
    throw new Error("the transaction did not hold a context and one statement");
  }
  expect(normalised(context)).toBe(
    "select set_config('app.org_id', ?::text, true)",
  );
  expect(context.values).toEqual([FAKE_ORGANIZATION_A]);
  return statement;
}

async function firstPageStatement(): Promise<SentQuery> {
  resetQueryDriver();
  answerQueryWith([]);
  await newRowSource().fetchPresetPage({ pageSize: PAGE_SIZE });
  return loneStatement();
}

async function laterPageStatement(): Promise<SentQuery> {
  resetQueryDriver();
  answerQueryWith([]);
  await newRowSource().fetchPresetPage({
    afterId: AFTER_ID,
    pageSize: PAGE_SIZE,
  });
  return loneStatement();
}

function restoreSection(): string {
  const start = RESTORE_RUNBOOK.indexOf("## Restoring the `presets` table");
  expect(start, "the restore runbook has a presets section").toBeGreaterThan(
    -1,
  );
  const end = RESTORE_RUNBOOK.indexOf("\n## ", start + 1);
  return RESTORE_RUNBOOK.slice(start, end === -1 ? undefined : end);
}

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

describe("the presets backup row source's statements", () => {
  it("selects exactly the backup columns, sort_position, content_revision and finish included, on the first page and on every later page", async () => {
    expect(selectedColumnsOf(await firstPageStatement())).toEqual(
      BACKUP_COLUMNS,
    );
    expect(selectedColumnsOf(await laterPageStatement())).toEqual(
      BACKUP_COLUMNS,
    );
  });

  it("still reads every row of its organization, hidden ones included, paged by keyset on id", async () => {
    const first = await firstPageStatement();
    const later = await laterPageStatement();

    expect(normalised(first)).toMatch(
      / from presets where organization_id = \?::bigint order by id limit \?$/,
    );
    expect(first.values).toEqual([FAKE_ORGANIZATION_A, PAGE_SIZE]);
    expect(normalised(later)).toMatch(
      / from presets where organization_id = \?::bigint and id > \? order by id limit \?$/,
    );
    expect(later.values).toEqual([FAKE_ORGANIZATION_A, AFTER_ID, PAGE_SIZE]);
  });

  it("hands the rows back as the database gave them, a null position included", async () => {
    const placed = { id: "a", sort_position: 3 };
    const unplaced = { id: "b", sort_position: null };
    resetQueryDriver();
    answerQueryWith([placed, unplaced]);

    const page = await newRowSource().fetchPresetPage({ pageSize: PAGE_SIZE });

    expect(page).toEqual([placed, unplaced]);
  });
});

describe("the restore recipe for presets", () => {
  it("lists sort_position among the export's columns and says an export from before 0031 reads as null", () => {
    const section = restoreSection();

    expect(section).toContain(
      "created_at, sort_position, content_revision, finish`",
    );
    expect(section).toContain("an export taken before `0031` has no such key");
  });

  it("types the key as optional and inserts it as an integer, a missing key becoming null", () => {
    const section = restoreSection();

    expect(section).toContain("sort_position?: number | null;");
    expect(section).toContain(
      "typed_name, thumbnail, thumbnail_type, status, created_at, sort_position, content_revision, finish",
    );
    expect(section).toContain("${row.sort_position ?? null}::integer");
  });

  it("retries a row refused for a taken position unplaced, counts it apart and logs its id", () => {
    const section = restoreSection();

    expect(section).toContain('failure.code === "23505"');
    expect(section).toContain(
      'POSITION_INDEXES.includes(failure.constraint ?? "")',
    );
    expect(section).toContain('"presets_sort_position_unique"');
    expect(section).toContain('"presets_organization_sort_position_unique"');
    expect(section).toContain("insertPreset({ ...row, sort_position: null })");
    expect(section).toContain("restoredUnplaced += 1");
    expect(section).toContain("Restored unplaced, position taken: ${row.id}");
  });

  it("names 0050 as the boundary of the 0031 index name, which a restore target from before it still reports (D12)", () => {
    const section = restoreSection().replace(/\n\s*(\/\/)?\s*/g, " ");

    expect(section).toContain(
      "`presets_sort_position_unique` (`0031`, one per position across the whole table) exists only on a target that has not applied `0050`",
    );
    expect(section).toContain(
      "which `0050` drops, so only that kind of target can report the `0031` name",
    );
  });

  it("says the export is paged and can straddle a reorder, so an empty table can collide too", () => {
    expect(restoreSection().replace(/\s+/g, " ")).toContain(
      "reorder between two pages can put the same position in two lines",
    );
  });

  it("stamps the organization on the rows it exports, as text, and names it in the restore's insert from the argument and never from the row", () => {
    const section = restoreSection();
    const { columns, expressions } = restoreInsertOfRunbook();

    expect(section).toContain("organization_id?: string;");
    expect(columns).toContain("organization_id");
    expect(expressions[columns.indexOf("organization_id")]).toBe(
      "organization",
    );
  });

  it("reads who holds an id the insert wrote nothing for, so another organization's preset is never counted as present", () => {
    const section = restoreSection();

    expect(section).toContain("on conflict (id) do nothing");
    expect(section).toContain(
      "select organization_id::text as organization_id from presets where id = ${row.id}",
    );
    expect(section).toContain("throw new PresetOfAnotherOrganizationError()");
  });

  it("names the organization's own prefix and the legacy files' fate", () => {
    const section = restoreSection().replace(/\s+/g, " ");

    expect(section).toContain(
      "backups/organizations/<organization id>/presets/",
    );
    expect(section).not.toContain("--prefix backups/presets/");
    expect(section).toContain(
      "Files written before M18 sit flat in `backups/presets/`",
    );
  });

  it("verifies the position in the diff, on the database side and on the export side", () => {
    const section = restoreSection();

    expect(section).toContain("coalesce(sort_position::text, '')");
    expect(section).toContain('${r.sort_position ?? ""}');
  });

  it("verifies the content revision in the diff on both sides, an export from before 0032 reading as 1", () => {
    const section = restoreSection();

    expect(section).toContain("content_revision::text");
    expect(section).toContain("${r.content_revision ?? 1}");
  });
});

/**
 * The recipe's own insert, read as text: the column each bound expression stands for, and what the
 * expression is worth for a row of an export taken before `0032`, which has neither `content_revision` nor `finish`.
 * Each expression is matched by its exact text, so rewording one in the runbook fails the test.
 */
function restoreInsertOfRunbook(): {
  readonly columns: readonly string[];
  readonly expressions: readonly string[];
} {
  const section = restoreSection();
  const opening = "const insertStatement = sql`";
  const start = section.indexOf(opening);
  expect(start, "the presets restore has its insert").toBeGreaterThan(-1);
  const body = section.slice(
    start + opening.length,
    section.indexOf("`;", start),
  );
  const columnList = /insert into presets \(([^)]*)\)/.exec(body)?.[1] ?? "";
  return {
    columns: columnList.split(",").map((column) => column.trim()),
    expressions: [...body.matchAll(/\$\{([^}]+)\}/g)].map(
      (match) => match[1] ?? "",
    ),
  };
}

interface RowOfAnExport {
  readonly id: string;
  readonly sort_position?: number | null;
  readonly content_revision?: number;
  readonly finish?: object | null;
}

/** The runbook's expressions for the two columns, each by its exact text: a reworded one fails here, unread. */
const VALUE_OF_RUNBOOK_EXPRESSION: Readonly<
  Record<string, (row: RowOfAnExport) => unknown>
> = {
  "row.content_revision ?? 1": (row) => row.content_revision ?? 1,
  "row.finish == null ? null : JSON.stringify(row.finish)": (row) =>
    row.finish == null ? null : JSON.stringify(row.finish),
};

function valueTheRunbookBindsTo(column: string, row: RowOfAnExport): unknown {
  const { columns, expressions } = restoreInsertOfRunbook();
  expect(expressions, "each column has one bound expression").toHaveLength(
    columns.length,
  );
  const expression = expressions[columns.indexOf(column)];
  expect(expression, `the restore insert names ${column}`).toBeDefined();
  const valueOf = VALUE_OF_RUNBOOK_EXPRESSION[expression ?? ""];
  if (valueOf === undefined) {
    throw new Error(
      `the runbook binds ${column} by an expression this test does not know: ${expression ?? ""}`,
    );
  }
  return valueOf(row);
}

const A_ROW_FROM_BEFORE_0032 = {
  id: "P0000000000000000001",
  sort_position: 4,
};

describe("the restore recipe and an export from before 0032 (A5b-2)", () => {
  it("restores a row with no content_revision key at revision 1, and one with no finish key without a finish", () => {
    expect(
      valueTheRunbookBindsTo("content_revision", A_ROW_FROM_BEFORE_0032),
    ).toBe(1);
    expect(valueTheRunbookBindsTo("finish", A_ROW_FROM_BEFORE_0032)).toBeNull();
  });

  it("restores the revision and the finish a newer export carries, the finish as the text of its object", () => {
    const finish = { kind: "free-colour", value: "#b8c4a1" };
    const row = { ...A_ROW_FROM_BEFORE_0032, content_revision: 7, finish };

    expect(valueTheRunbookBindsTo("content_revision", row)).toBe(7);
    expect(valueTheRunbookBindsTo("finish", row)).toBe(JSON.stringify(finish));
  });

  it("restores a row exported with a null finish as no finish", () => {
    const row = {
      ...A_ROW_FROM_BEFORE_0032,
      content_revision: 2,
      finish: null,
    };

    expect(valueTheRunbookBindsTo("finish", row)).toBeNull();
  });

  it("types both keys as optional and says an export from before 0032 reads as revision 1 and no finish", () => {
    const section = restoreSection();

    expect(section).toContain("content_revision?: number;");
    expect(section).toContain("finish?: object | null;");
    expect(section).toContain(
      "an export taken before `0032` has neither key, and the script reads that as revision 1 and no finish",
    );
  });

  it("names the owner role as the one that restores a revision, as the application role may not insert it", () => {
    expect(restoreSection().replace(/\s+/g, " ")).toContain(
      "without `status`, `created_at`, `sort_position` and `content_revision`",
    );
  });
});
