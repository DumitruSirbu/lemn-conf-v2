import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { readRestoreRunbook } from "./support/runbook-file-refusal.js";

/**
 * M18 W7 B2, QA probe 8: the presets restore in `docs/runbooks/design-db-restore.md` is text an operator runs as the
 * owner credential, and the live round trip (`qa-m18-w7-presets-restore-round-trip.live.test.ts`) runs a **transcription**
 * of its insert and holder check. A runbook edit that the transcription does not share leaves that test green: measured
 * for `on conflict (id) do nothing` turned into `do update set status = excluded.status` (which would re-publish a
 * preset the owner hid) and for the holder check turned into one that never refuses. This file runs the runbook's own
 * `insertPreset`, taken out of the markdown and evaluated as written, against a recording `sql`, so that drift is red here.
 */
const SCRIPT_MARKER = "// restore-presets-from-backup.mts\n";
const FUNCTION_START = "async function insertPreset(";
const CLASS_START = "class PresetOfAnotherOrganizationError";

interface RecordedStatement {
  readonly text: string;
  readonly values: readonly unknown[];
}

type Reply = readonly Record<string, unknown>[];
type InsertPreset = (row: Record<string, unknown>) => Promise<boolean>;

function matchingBraceEnd(source: string, openingBrace: number): number {
  let depth = 0;
  for (let at = openingBrace; at < source.length; at += 1) {
    if (source[at] === "{") depth += 1;
    if (source[at] === "}") depth -= 1;
    if (depth === 0) return at + 1;
  }
  throw new Error("The runbook's insertPreset has no closing brace");
}

function blockStartingAt(script: string, start: string): string {
  const from = script.indexOf(start);
  if (from < 0)
    throw new Error(`The runbook's presets script holds no ${start}`);
  const brace = script.indexOf("{", from + start.length - 1);
  return script.slice(from, matchingBraceEnd(script, brace));
}

function presetsScriptOf(markdown: string): string {
  const from = markdown.indexOf(SCRIPT_MARKER);
  if (from < 0) throw new Error("The runbook holds no presets restore script");
  const end = markdown.indexOf("\n```\n", from);
  return markdown.slice(from, end);
}

/** The runbook's `insertPreset` with its error class, as written, bound to a recording `sql` and an organization. */
function runbookInsertPreset(
  organization: string,
  replies: readonly Reply[],
): { insertPreset: InsertPreset; statements: RecordedStatement[] } {
  const script = presetsScriptOf(readRestoreRunbook());
  const source = [
    blockStartingAt(script, CLASS_START),
    `function build(sql, organization) { ${blockStartingAt(script, FUNCTION_START)}\nreturn insertPreset; }`,
  ].join("\n");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  });
  const statements: RecordedStatement[] = [];
  let answered = 0;
  const sql = (strings: TemplateStringsArray, ...values: unknown[]) => {
    statements.push({ text: strings.join("?"), values });
    const reply = replies[answered] ?? [];
    answered += 1;
    return Promise.resolve(reply);
  };
  const build = runInNewContext(`${outputText}\nbuild;`, {
    JSON,
    Error,
  }) as (sql: unknown, organization: string) => InsertPreset;
  return { insertPreset: build(sql, organization), statements };
}

function anExportedRow(fields: Record<string, unknown> = {}) {
  return {
    id: "preset-1",
    shape: "L",
    wall_a_mm: 3000,
    wall_b_mm: 2000,
    wall_c_mm: null,
    height_mm: 2400,
    schema_version: 3,
    design_document: { a: 1 },
    typed_name: null,
    thumbnail_hex: "00ff",
    thumbnail_type: "image/png",
    status: "hidden",
    created_at: "2026-12-01T00:00:00.000Z",
    ...fields,
  };
}

describe("the runbook's presets insert, run as written (probe 8)", () => {
  it("finds the function it is meant to run, so the cases below are not vacuous", () => {
    const { statements, insertPreset } = runbookInsertPreset("3", [
      [{ id: "preset-1" }],
    ]);

    expect(typeof insertPreset).toBe("function");
    expect(statements).toEqual([]);
  });

  it("binds the argument as the row's organization, never the one the line says", async () => {
    const { insertPreset, statements } = runbookInsertPreset("3", [
      [{ id: "preset-1" }],
    ]);

    await insertPreset(anExportedRow({ organization_id: "9" }));

    const [insert] = statements;
    expect(insert?.text).toMatch(
      /insert into presets \(\s*id, organization_id,/,
    );
    expect(insert?.values.slice(0, 2)).toEqual(["preset-1", "3"]);
    expect(insert?.values).not.toContain("9");
  });

  it("never updates a row that exists: `on conflict (id) do nothing`, so a hidden preset stays hidden", async () => {
    const { insertPreset, statements } = runbookInsertPreset("3", [
      [{ id: "preset-1" }],
    ]);

    await insertPreset(anExportedRow());

    const text = statements[0]?.text ?? "";
    expect(text).toMatch(/on conflict \(id\) do nothing/);
    expect(text).not.toMatch(/do update/i);
    expect(text).not.toMatch(/\bset\b/i);
  });

  it("answers `true` for a row inserted, with no second statement", async () => {
    const { insertPreset, statements } = runbookInsertPreset("3", [
      [{ id: "preset-1" }],
    ]);

    await expect(insertPreset(anExportedRow())).resolves.toBe(true);
    expect(statements).toHaveLength(1);
  });

  it("answers `false` when the id is already this organization's own, after asking who holds it", async () => {
    const { insertPreset, statements } = runbookInsertPreset("3", [
      [],
      [{ organization_id: "3" }],
    ]);

    await expect(insertPreset(anExportedRow())).resolves.toBe(false);
    expect(statements).toHaveLength(2);
    expect(statements[1]?.text).toMatch(
      /select organization_id::text as organization_id from presets where id = \?/,
    );
    expect(statements[1]?.values).toEqual(["preset-1"]);
  });

  it.each([
    ["another organization", [{ organization_id: "4" }]],
    ["a longer id that starts with the argument", [{ organization_id: "30" }]],
    ["the argument with a space", [{ organization_id: "3 " }]],
    ["no row at all, which a vanished holder leaves", []],
    ["a null id", [{ organization_id: null }]],
  ] as const)(
    "refuses the row, and never reads it as present, when the holder is %s",
    async (_name, holder) => {
      const { insertPreset } = runbookInsertPreset("3", [[], holder]);

      await expect(insertPreset(anExportedRow())).rejects.toMatchObject({
        name: "PresetOfAnotherOrganizationError",
      });
    },
  );

  it("binds whichever organization the script is run for", async () => {
    const { insertPreset, statements } = runbookInsertPreset("17", [
      [{ id: "preset-1" }],
    ]);

    await insertPreset(anExportedRow());

    expect(statements[0]?.values[1]).toBe("17");
  });
});

describe("control: the extraction fails on a runbook that has lost the function", () => {
  it("finds no `insertPreset` in a script without one", () => {
    expect(() =>
      blockStartingAt("// restore-presets-from-backup.mts\n", FUNCTION_START),
    ).toThrow(/holds no/);
  });
});

const LIVE_ROUND_TRIP = join(
  import.meta.dirname,
  "qa-m18-w7-presets-restore-round-trip.live.test.ts",
);

/** The SQL text of the template literal that follows `name =` in `source`, whitespace collapsed to single spaces. */
function templateAfter(source: string, name: string): string {
  const pattern = new RegExp(
    `${name}\\s*=\\s*await sql(?:\\(\\))?\`([\\s\\S]*?)\``,
  );
  const text = pattern.exec(source)?.[1];
  if (text === undefined) throw new Error(`No template follows ${name}`);
  return text.replace(/\s+/g, " ").trim();
}

describe("the live round trip runs the runbook's text and not a stale transcription of it (probe 8)", () => {
  const runbookScript = presetsScriptOf(readRestoreRunbook());
  const liveSource = readFileSync(LIVE_ROUND_TRIP, "utf8");

  it("holds the same insert statement, character for character apart from whitespace", () => {
    expect(templateAfter(liveSource, "const inserted")).toBe(
      templateAfter(runbookScript, "const inserted"),
    );
  });

  it("holds the same holder lookup, so the conflict guard it proves is the one an operator runs", () => {
    const live = /const holder =\s*await sql(?:\(\))?`([^`]*)`/.exec(
      liveSource,
    )?.[1];
    const runbook = /const holder = await sql`([^`]*)`/.exec(
      runbookScript,
    )?.[1];

    expect(live).toBeDefined();
    expect(live?.replace(/\s+/g, " ").trim()).toBe(
      runbook?.replace(/\s+/g, " ").trim(),
    );
  });

  it("can fail: a runbook with one token of the insert changed no longer equals the live transcription", () => {
    const drifted = runbookScript.replace(
      "on conflict (id) do nothing",
      "on conflict (id) do update set status = excluded.status",
    );

    expect(templateAfter(drifted, "const inserted")).not.toBe(
      templateAfter(liveSource, "const inserted"),
    );
  });
});
