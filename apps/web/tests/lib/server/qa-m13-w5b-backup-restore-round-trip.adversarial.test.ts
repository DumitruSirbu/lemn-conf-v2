import { readFileSync } from "node:fs";
import { join } from "node:path";

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  backupPresets,
  type BackupBlobClient,
  type PresetBackupRow,
  type PresetRowSource,
} from "../../../src/lib/server/backup-presets";
import { ACME } from "./organization/directory-for-tests";

/**
 * M13 W5b, adversarial: a row backed up and restored keeps its content revision and finish, and an export from before
 * `0032` restores revision 1 and no finish.
 *
 * Evidence tier: the export is the real `backupPresets` (its ndjson body is parsed back); the restore is runbook text,
 * not executed code, so each expression the runbook's insert binds is read out of the text and evaluated on the parsed
 * line by the small interpreter below, which throws on an expression it does not know. What the database does with the
 * bound values is not shown here (no live suite).
 */
const NOW = new Date("2026-11-15T03:15:00.000Z");
const RUNBOOK = readFileSync(
  join(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "..",
    "..",
    "docs",
    "runbooks",
    "design-db-restore.md",
  ),
  "utf8",
);

interface Finish {
  readonly kind: string;
  readonly [member: string]: unknown;
}

type LineOfAnExport = Record<string, unknown>;

function aBackupRow(
  id: string,
  change: Partial<PresetBackupRow>,
): PresetBackupRow {
  return {
    id,
    organization_id: String(ACME.id),
    shape: "L",
    wall_a_mm: 3000,
    wall_b_mm: 2600,
    wall_c_mm: null,
    height_mm: 2600,
    schema_version: 1,
    design_document: { room: { widthMm: 3000 } },
    typed_name: null,
    thumbnail_hex: "00ff10",
    thumbnail_type: "image/png",
    status: "hidden",
    created_at: "2026-11-01T00:00:00.000Z",
    sort_position: 2,
    content_revision: 1,
    finish: null,
    ...change,
  };
}

function without(
  row: PresetBackupRow,
  omitted: readonly string[],
): LineOfAnExport {
  return Object.fromEntries(
    Object.entries(row).filter(([column]) => !omitted.includes(column)),
  );
}

async function exportedLine(row: object): Promise<LineOfAnExport> {
  const bodies: string[] = [];
  const rowSource: PresetRowSource = {
    fetchPresetPage: ({ afterId }) =>
      Promise.resolve(
        afterId === undefined ? [row as unknown as PresetBackupRow] : [],
      ),
  };
  const blobClient: BackupBlobClient = {
    async upload(_pathname, body) {
      const reader = body.getReader();
      const decoder = new TextDecoder();
      let text = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        text += decoder.decode(value);
      }
      bodies.push(text);
    },
    list: () => Promise.resolve([]),
    delete: () => Promise.resolve(),
  };

  await backupPresets({
    organizationId: ACME.id,
    rowSource,
    blobClient,
    now: NOW,
  });

  const [line] = (bodies[0] ?? "").split("\n").filter(Boolean);
  return JSON.parse(line ?? "null") as LineOfAnExport;
}

function restoreInsertOfRunbook(): {
  readonly columns: readonly string[];
  readonly expressions: readonly string[];
} {
  const start = RUNBOOK.indexOf("## Restoring the `presets` table");
  expect(start).toBeGreaterThan(-1);
  const section = RUNBOOK.slice(start);
  const opening = "const insertStatement = sql`";
  const from = section.indexOf(opening);
  expect(from).toBeGreaterThan(-1);
  const body = section.slice(
    from + opening.length,
    section.indexOf("`;", from),
  );
  const columnList = /insert into presets \(([^)]*)\)/.exec(body)?.[1] ?? "";
  return {
    columns: columnList.split(",").map((column) => column.trim()),
    expressions: [...body.matchAll(/\$\{([^}]+)\}/g)].map(
      (match) => match[1] ?? "",
    ),
  };
}

/** The script's own argument: the insert binds it, and never the line's field (the file was checked against it). */
const ORGANIZATION_ARGUMENT = "organization";
const FINISH_EXPRESSION =
  "row.finish == null ? null : JSON.stringify(row.finish)";
const PLAIN_MEMBER = /^row\.([a-z_]+)$/;
const STRINGIFIED_MEMBER = /^JSON\.stringify\(row\.([a-z_]+)\)$/;
const MEMBER_OR_DEFAULT = /^row\.([a-z_]+) \?\? (null|\d+)$/;

/** The value the runbook's expression is worth for a parsed line of an export; an expression it does not know throws. */
function valueOfExpression(
  expression: string,
  line: LineOfAnExport,
  organization: string,
): unknown {
  if (expression === ORGANIZATION_ARGUMENT) return organization;
  if (expression === FINISH_EXPRESSION) {
    return line.finish == null ? null : JSON.stringify(line.finish);
  }
  const plain = PLAIN_MEMBER.exec(expression)?.[1];
  if (plain !== undefined) return line[plain];
  const stringified = STRINGIFIED_MEMBER.exec(expression)?.[1];
  if (stringified !== undefined) return JSON.stringify(line[stringified]);
  const withDefault = MEMBER_OR_DEFAULT.exec(expression);
  if (withDefault?.[1] !== undefined) {
    return line[withDefault[1]] ?? JSON.parse(withDefault[2] ?? "null");
  }
  throw new Error(`an expression this test does not know: ${expression}`);
}

/** What the runbook's insert binds for each column, for a row parsed from an export. */
function restoredColumnsOf(
  line: LineOfAnExport,
  organization = String(ACME.id),
): LineOfAnExport {
  const { columns, expressions } = restoreInsertOfRunbook();
  expect(expressions).toHaveLength(columns.length);
  return Object.fromEntries(
    columns.map((column, index) => [
      column,
      valueOfExpression(expressions[index] ?? "", line, organization),
    ]),
  );
}

const aFinish: fc.Arbitrary<Finish> = fc.oneof(
  fc
    .constantFrom("pal.alb", "veneer.nuc", "pal.antracit")
    .map((entryId) => ({ kind: "palette-entry", entryId })),
  fc
    .stringMatching(/^#[0-9a-fA-F]{6}$/)
    .map((value) => ({ kind: "free-colour", value })),
);

describe("backup then restore keeps the content revision and the finish", () => {
  it("restores the revision and the finish of any row, as the same numbers and the same object (property)", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 2_147_483_647 }),
        fc.option(aFinish, { nil: null }),
        async (revision, finish) => {
          const line = await exportedLine(
            aBackupRow("a", { content_revision: revision, finish }),
          );

          const restored = restoredColumnsOf(line);

          expect(restored.content_revision).toBe(revision);
          expect(
            typeof restored.finish === "string"
              ? JSON.parse(restored.finish)
              : restored.finish,
          ).toEqual(finish);
        },
      ),
      { seed: 20261127, numRuns: 300 },
    );
  });

  it("restores every other column of the row as it was exported, so the two new columns displaced none", async () => {
    const row = aBackupRow("a", {
      content_revision: 7,
      finish: { kind: "free-colour", value: "#102030" },
    });

    const restored = restoredColumnsOf(await exportedLine(row));

    expect(restored.id).toBe(row.id);
    expect(restored.status).toBe("hidden");
    expect(restored.sort_position).toBe(2);
    expect(restored.created_at).toBe(row.created_at);
    expect(restored.thumbnail).toBe("00ff10");
    expect(JSON.parse(String(restored.design_document))).toEqual(
      row.design_document,
    );
  });

  it("restores a row as the organization the script is run for, the line's own field never read by the insert", async () => {
    const line = await exportedLine(aBackupRow("a", {}));

    expect(line.organization_id).toBe(String(ACME.id));
    expect(restoredColumnsOf(line, String(ACME.id)).organization_id).toBe(
      String(ACME.id),
    );
    expect(
      restoredColumnsOf({ ...line, organization_id: "999" }, "3")
        .organization_id,
    ).toBe("3");
  });

  it("restores an export from before 0032, with neither key, as revision 1 and no finish", async () => {
    const before0032 = without(aBackupRow("old", {}), [
      "content_revision",
      "finish",
    ]);

    const line = await exportedLine(before0032);
    const restored = restoredColumnsOf(line);

    expect("content_revision" in line).toBe(false);
    expect("finish" in line).toBe(false);
    expect(restored.content_revision).toBe(1);
    expect(restored.finish).toBeNull();
  });

  it("restores an export from before 0031 and 0032 as unplaced, revision 1, no finish", async () => {
    const oldest = without(aBackupRow("older", {}), [
      "sort_position",
      "content_revision",
      "finish",
    ]);

    const restored = restoredColumnsOf(await exportedLine(oldest));

    expect(restored.sort_position).toBeNull();
    expect(restored.content_revision).toBe(1);
    expect(restored.finish).toBeNull();
  });

  it("restores a row exported with a null revision, as revision 1 and never as null", async () => {
    const withNullRevision = {
      ...aBackupRow("odd", {}),
      content_revision: null,
    };

    const restored = restoredColumnsOf(await exportedLine(withNullRevision));

    expect(restored.content_revision).toBe(1);
  });
});
