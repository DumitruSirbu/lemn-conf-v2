import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createNeonPresetRowSource } from "../src/preset-row-source.js";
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
 * bring every preset back unplaced and the administrator's order would be lost with the table.
 */
const BACKUP_COLUMNS = [
  "id",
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

async function firstPageStatement(): Promise<SentQuery> {
  resetQueryDriver();
  answerQueryWith([]);
  await createNeonPresetRowSource(
    WELL_FORMED_UNREACHABLE_VALUE,
  ).fetchPresetPage({ pageSize: PAGE_SIZE });
  return queryDriver.statements[0] ?? { text: "", values: [] };
}

async function laterPageStatement(): Promise<SentQuery> {
  resetQueryDriver();
  answerQueryWith([]);
  await createNeonPresetRowSource(
    WELL_FORMED_UNREACHABLE_VALUE,
  ).fetchPresetPage({ afterId: AFTER_ID, pageSize: PAGE_SIZE });
  return queryDriver.statements[0] ?? { text: "", values: [] };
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
  it("selects exactly the backup columns, sort_position included, on the first page and on every later page", async () => {
    expect(selectedColumnsOf(await firstPageStatement())).toEqual(
      BACKUP_COLUMNS,
    );
    expect(selectedColumnsOf(await laterPageStatement())).toEqual(
      BACKUP_COLUMNS,
    );
  });

  it("still reads every row, hidden ones included, paged by keyset on id", async () => {
    const first = normalised(await firstPageStatement());
    const later = normalised(await laterPageStatement());

    expect(first).toMatch(/ from presets order by id limit \?$/);
    expect(later).toMatch(/ from presets where id > \? order by id limit \?$/);
  });

  it("hands the rows back as the database gave them, a null position included", async () => {
    const placed = { id: "a", sort_position: 3 };
    const unplaced = { id: "b", sort_position: null };
    resetQueryDriver();
    answerQueryWith([placed, unplaced]);

    const page = await createNeonPresetRowSource(
      WELL_FORMED_UNREACHABLE_VALUE,
    ).fetchPresetPage({ pageSize: PAGE_SIZE });

    expect(page).toEqual([placed, unplaced]);
  });
});

describe("the restore recipe for presets", () => {
  it("lists sort_position among the export's columns and says an export from before 0031 reads as null", () => {
    const section = restoreSection();

    expect(section).toContain("created_at, sort_position`");
    expect(section).toContain("an export taken before `0031` has no such key");
  });

  it("types the key as optional and inserts it as an integer, a missing key becoming null", () => {
    const section = restoreSection();

    expect(section).toContain("sort_position?: number | null;");
    expect(section).toContain(
      "typed_name, thumbnail, thumbnail_type, status, created_at, sort_position",
    );
    expect(section).toContain("${row.sort_position ?? null}::integer");
  });

  it("retries a row refused for a taken position unplaced, counts it apart and logs its id", () => {
    const section = restoreSection();

    expect(section).toContain('failure.code === "23505"');
    expect(section).toContain(
      'failure.constraint === "presets_sort_position_unique"',
    );
    expect(section).toContain("insertPreset({ ...row, sort_position: null })");
    expect(section).toContain("restoredUnplaced += 1");
    expect(section).toContain("Restored unplaced, position taken: ${row.id}");
  });

  it("says the export is paged and can straddle a reorder, so an empty table can collide too", () => {
    expect(restoreSection().replace(/\s+/g, " ")).toContain(
      "reorder between two pages can put the same position in two lines",
    );
  });

  it("verifies the position in the diff, on the database side and on the export side", () => {
    const section = restoreSection();

    expect(section).toContain("coalesce(sort_position::text, '')");
    expect(section).toContain('${r.sort_position ?? ""}');
  });
});
