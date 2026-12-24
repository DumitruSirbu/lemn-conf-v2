import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { recordingNeon } from "./support/recording-neon.js";
import type { RecordingNeon } from "./support/recording-neon.js";
import { readRestoreRunbook } from "./support/runbook-file-refusal.js";
import {
  blockStartingAt,
  evaluatedIn,
  scriptTextOf,
} from "./support/runbook-script-code.js";

/**
 * M18 W7 B2, QA probe 8: the presets restore in `docs/runbooks/design-db-restore.md` is text an operator runs as the
 * owner credential, and the live round trip (`qa-m18-w7-presets-restore-round-trip.live.test.ts`) runs a **transcription**
 * of its insert and holder check. A runbook edit that the transcription does not share leaves that test green: measured
 * for `on conflict (id) do nothing` turned into `do update set status = excluded.status` (which would re-publish a
 * preset the owner hid) and for the holder check turned into one that never refuses. This file runs the runbook's own
 * `insertPreset`, taken out of the markdown and evaluated as written, against a recording `sql`, so that drift is red here.
 */
const FUNCTION_START = "async function insertPreset(";
const CLASS_START = "class PresetOfAnotherOrganizationError";
const CONTEXT_TEXT = "select set_config('app.org_id', ?::text, true)";

type Reply = readonly Record<string, unknown>[];
type InsertPreset = (row: Record<string, unknown>) => Promise<boolean>;

/** The runbook's `insertPreset` with its error class, as written, bound to a recording `sql` and an organization. */
function runbookInsertPreset(
  organization: string,
  replies: readonly Reply[],
): { insertPreset: InsertPreset; driver: RecordingNeon } {
  const script = presetsScriptOf(readRestoreRunbook());
  const source = [
    blockStartingAt(script, CLASS_START),
    `function build(sql, organization) { ${blockStartingAt(script, FUNCTION_START)}\nreturn insertPreset; }`,
  ].join("\n");
  const driver = recordingNeon(replies);
  const build = evaluatedIn(source, "build") as (
    sql: unknown,
    organization: string,
  ) => InsertPreset;
  return { insertPreset: build(driver.sql, organization), driver };
}

function presetsScriptOf(markdown: string): string {
  return scriptTextOf(markdown, "restore-presets-from-backup.mts");
}

/** The tenant statement of one transaction: element 1, behind the context statement at element 0. */
function tenantStatementOf(driver: RecordingNeon, index: number) {
  return driver.transactions[index]?.[1];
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
    const { driver, insertPreset } = runbookInsertPreset("3", [
      [{ id: "preset-1" }],
    ]);

    expect(typeof insertPreset).toBe("function");
    expect(driver.transactions).toEqual([]);
  });

  it("sets the organization argument's context first, in the same transaction as the insert (W8b-18)", async () => {
    const { insertPreset, driver } = runbookInsertPreset("3", [
      [{ id: "preset-1" }],
    ]);

    await insertPreset(anExportedRow());

    expect(driver.transactions).toHaveLength(1);
    expect(driver.transactions[0]?.[0]).toEqual({
      text: CONTEXT_TEXT,
      values: ["3"],
    });
    expect(driver.bare).toEqual([]);
  });

  it("binds the argument as the row's organization, never the one the line says", async () => {
    const { insertPreset, driver } = runbookInsertPreset("3", [
      [{ id: "preset-1" }],
    ]);

    await insertPreset(anExportedRow({ organization_id: "9" }));

    const insert = tenantStatementOf(driver, 0);
    expect(insert?.text).toMatch(
      /insert into presets \(\s*id, organization_id,/,
    );
    expect(insert?.values.slice(0, 2)).toEqual(["preset-1", "3"]);
    expect(insert?.values).not.toContain("9");
  });

  it("never updates a row that exists: `on conflict (id) do nothing`, so a hidden preset stays hidden", async () => {
    const { insertPreset, driver } = runbookInsertPreset("3", [
      [{ id: "preset-1" }],
    ]);

    await insertPreset(anExportedRow());

    const text = tenantStatementOf(driver, 0)?.text ?? "";
    expect(text).toMatch(/on conflict \(id\) do nothing/);
    expect(text).not.toMatch(/do update/i);
    expect(text).not.toMatch(/\bset\b/i);
  });

  it("answers `true` for a row inserted, with no second transaction", async () => {
    const { insertPreset, driver } = runbookInsertPreset("3", [
      [{ id: "preset-1" }],
    ]);

    await expect(insertPreset(anExportedRow())).resolves.toBe(true);
    expect(driver.transactions).toHaveLength(1);
  });

  it("answers `false` when the id is already this organization's own, after asking who holds it", async () => {
    const { insertPreset, driver } = runbookInsertPreset("3", [
      [],
      [{ organization_id: "3" }],
    ]);

    await expect(insertPreset(anExportedRow())).resolves.toBe(false);
    expect(driver.transactions).toHaveLength(2);
    expect(driver.transactions[1]?.[0]).toEqual({
      text: CONTEXT_TEXT,
      values: ["3"],
    });
    expect(tenantStatementOf(driver, 1)?.text).toMatch(
      /select organization_id::text as organization_id from presets where id = \?/,
    );
    expect(tenantStatementOf(driver, 1)?.values).toEqual(["preset-1"]);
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
    const { insertPreset, driver } = runbookInsertPreset("17", [
      [{ id: "preset-1" }],
    ]);

    await insertPreset(anExportedRow());

    expect(tenantStatementOf(driver, 0)?.values[1]).toBe("17");
    expect(driver.transactions[0]?.[0]?.values).toEqual(["17"]);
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

/**
 * The SQL text of the template literal that follows `const name =` in `source`, whitespace collapsed to single spaces.
 * The live round trip holds one connection under another name than the script's `sql`, so the tag is either.
 */
function templateAfter(source: string, name: string): string {
  const pattern = new RegExp(
    `const ${name}\\s*=\\s*(?:sql|connection)(?:\\(\\))?\`([\\s\\S]*?)\``,
  );
  const text = pattern.exec(source)?.[1];
  if (text === undefined) throw new Error(`No template follows ${name}`);
  return text.replace(/\s+/g, " ").trim();
}

/** The context statement, as the first element of a transaction array: the one template that starts with `set_config`. */
function contextTemplateIn(source: string): string {
  const text = /(?:sql|connection)(?:\(\))?`(select set_config\([^`]*\))`/.exec(
    source,
  )?.[1];
  if (text === undefined) throw new Error("No context statement found");
  return text.replace(/\s+/g, " ").trim();
}

describe("the live round trip runs the runbook's text and not a stale transcription of it (probe 8)", () => {
  const runbookScript = presetsScriptOf(readRestoreRunbook());
  const liveSource = readFileSync(LIVE_ROUND_TRIP, "utf8");

  it("holds the same insert statement, character for character apart from whitespace", () => {
    expect(templateAfter(liveSource, "insertStatement")).toBe(
      templateAfter(runbookScript, "insertStatement"),
    );
  });

  it("holds the same holder lookup, so the conflict guard it proves is the one an operator runs", () => {
    expect(templateAfter(liveSource, "holderStatement")).toBe(
      templateAfter(runbookScript, "holderStatement"),
    );
  });

  it("holds the same context statement, sent in the same transaction as each of the two", () => {
    expect(contextTemplateIn(liveSource)).toBe(
      "select set_config('app.org_id', ${organization}::text, true)",
    );
    expect(contextTemplateIn(liveSource)).toBe(
      contextTemplateIn(runbookScript),
    );
    expect(liveSource.match(/\.transaction\(\[/g)).toHaveLength(
      runbookScript.match(/\.transaction\(\[/g)?.length ?? -1,
    );
  });

  it("can fail: a runbook with one token of the insert changed no longer equals the live transcription", () => {
    const drifted = runbookScript.replace(
      "on conflict (id) do nothing",
      "on conflict (id) do update set status = excluded.status",
    );

    expect(templateAfter(drifted, "insertStatement")).not.toBe(
      templateAfter(liveSource, "insertStatement"),
    );
  });

  it("can fail: a runbook whose context statement says `false` no longer equals the live transcription", () => {
    const drifted = runbookScript.replace("::text, true)", "::text, false)");

    expect(contextTemplateIn(drifted)).not.toBe(contextTemplateIn(liveSource));
  });
});
