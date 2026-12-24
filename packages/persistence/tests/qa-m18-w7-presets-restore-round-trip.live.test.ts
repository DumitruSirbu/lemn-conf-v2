import { createHash, randomBytes } from "node:crypto";

import { neon } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { openJobScopedExecutor } from "../src/job-scoped-executor.js";
import { runMigrations } from "../src/migrate.js";
import { createNeonPresetRowSource } from "../src/preset-row-source.js";
import type { PresetBackupRow } from "../src/preset-row-source.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { readAllPresetRows } from "./support/read-all-preset-rows.js";
import {
  fileRefusalOfScript,
  numberedLinesOf,
  readRestoreRunbook,
} from "./support/runbook-file-refusal.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file writes only presets under ids it mints for organizations it creates, asserts no whole-table figure and needs the schema intact.
holdSharedTestSchemaLock();

const SUITE_NAME =
  "the presets restore round trip, as the runbook's script runs it (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * M18 W7 B2 (D4, C5.4), the part of the presets drill a test database can show without the owner's drill database: a
 * preset exported through the production row source (the job executor's read path) is restored by the statement of the
 * runbook's `restore-presets-from-backup.mts` into an organization that lost its rows, with every column the export
 * carries (hidden status, position, revision, finish, image bytes) and as the organization the script was run for; a file
 * that holds a row of another organization is refused whole before any row is written (`fileRefusalOf` is the runbook's
 * own code, extracted and run as written); and an id that exists under another organization is never read as present.
 * The insert and the holder check are transcribed from the runbook, and `preset-row-source.statements.test.ts` pins that
 * the runbook's text names every column the backup exports. Two organizations this file creates (ids from 3, never
 * organization 2); `afterAll` removes their presets and them, and nothing else (ADR 0151).
 */
const SLUG_MARKER = "w7-presets-restore-round-trip-live-";
const PAGE_SIZE = 2;
const ROWS_OF_FIRST = 3;
const ROWS_OF_SECOND = 2;
const ID_RANDOM_BYTES = 6;
const INDEX_DIGITS = 4;
/** The table's position index is unique across organizations, so a position is drawn far from any a suite uses. */
const POSITION_FLOOR = 1_000_000_000;
const POSITION_SPREAD = 900_000_000;
const THUMBNAIL_HEX = "89504e470d0a";
const FINISH = { kind: "free-colour", value: "#102030" };
const REVISION = 7;

type Which = keyof TestOrganizationPair;

/** A line of an export as the script reads it: a file from before `0031` or `0032` lacks these keys. */
type LineOfAnExport = Omit<
  PresetBackupRow,
  "sort_position" | "content_revision"
> & {
  readonly sort_position?: number | null;
  readonly content_revision?: number;
};

const fileRefusalOf = fileRefusalOfScript(
  readRestoreRunbook(),
  "restore-presets-from-backup.mts",
);

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let organizations: TestOrganizationPair;
  let idPrefix: string;
  let positionBase: number;
  const sql = () => neon(liveTestDatabaseUrl);

  const idsOf = (organization: Which, count: number): string[] =>
    Array.from(
      { length: count },
      (_, index) =>
        `${idPrefix}${organization}${String(index).padStart(INDEX_DIGITS, "0")}`,
    );

  async function plantRows(organization: Which, count: number): Promise<void> {
    for (const [index, id] of idsOf(organization, count).entries()) {
      const position = positionBase + (organization === "a" ? 0 : 100) + index;
      await sql()`
        insert into presets (id, organization_id, shape, wall_a_mm, height_mm, schema_version, design_document,
                             typed_name, thumbnail, thumbnail_type, status, sort_position, content_revision, finish)
        values (${id}, ${organizations[organization]}::bigint, 'linear', 3200, 2600, 1, '{}'::jsonb,
                ${`Preset ${String(index)}`}, decode(${THUMBNAIL_HEX}, 'hex'), 'image/png',
                ${index === 0 ? "hidden" : "published"}, ${position}, ${REVISION},
                ${index === 0 ? JSON.stringify(FINISH) : null}::jsonb)
      `;
    }
  }

  async function exportFileOf(organization: Which): Promise<string> {
    const source = createNeonPresetRowSource(
      openJobScopedExecutor(organizations[organization], liveTestDatabaseUrl),
    );
    return (await readAllPresetRows(source, PAGE_SIZE))
      .map((row) => `${JSON.stringify(row)}\n`)
      .join("");
  }

  async function removeAllOf(organization: Which): Promise<void> {
    await sql()`delete from presets where organization_id = ${organizations[organization]}::bigint`;
  }

  async function countOf(organization: Which): Promise<number> {
    const [row] = (await sql()`
      select count(id)::int as total from presets where organization_id = ${organizations[organization]}::bigint
    `) as { total: number }[];
    return row?.total ?? 0;
  }

  /** What the restore must give back for a row: every column the export carries, the image as its checksum. */
  async function storedFormOf(organization: Which): Promise<readonly string[]> {
    const rows = (await sql()`
      select id || '|' || status || '|' || coalesce(sort_position::text, '') || '|' || content_revision::text || '|' ||
             coalesce(finish->>'kind', '') || '|' || coalesce(finish->>'value', '') || '|' || md5(thumbnail) as form
      from presets where organization_id = ${organizations[organization]}::bigint order by id
    `) as { form: string }[];
    return rows.map(({ form }) => form);
  }

  /**
   * The runbook's `insertPreset`, the insert and the holder check as written there, each in one transaction behind the
   * context statement, bound to the organization the script was run for. Answers `true` when the row was inserted and
   * `false` when this organization already held its id. The owner bypasses the policy, so the context changes no answer
   * here; `restore-scripts-set-context.test.ts` is what proves the shape.
   */
  async function insertPreset(
    row: LineOfAnExport,
    organization: string,
  ): Promise<boolean> {
    const connection = sql();
    const insertStatement = connection`
      insert into presets (
        id, organization_id, shape, wall_a_mm, wall_b_mm, wall_c_mm, height_mm, schema_version, design_document,
        typed_name, thumbnail, thumbnail_type, status, created_at, sort_position, content_revision, finish
      )
      values (
        ${row.id}, ${organization}::bigint, ${row.shape}, ${row.wall_a_mm}::integer, ${row.wall_b_mm}::integer,
        ${row.wall_c_mm}::integer, ${row.height_mm}::integer, ${row.schema_version}::integer,
        ${JSON.stringify(row.design_document)}::jsonb,
        ${row.typed_name}::text, decode(${row.thumbnail_hex}::text, 'hex'), ${row.thumbnail_type},
        ${row.status}, ${row.created_at}::timestamptz, ${row.sort_position ?? null}::integer,
        ${row.content_revision ?? 1}::integer, ${row.finish == null ? null : JSON.stringify(row.finish)}::jsonb
      )
      on conflict (id) do nothing
      returning id
    `;
    const [, inserted] = await connection.transaction([
      connection`select set_config('app.org_id', ${organization}::text, true)`,
      insertStatement,
    ]);
    if (inserted?.length === 1) return true;
    const holderStatement = connection`select organization_id::text as organization_id from presets where id = ${row.id}`;
    const [, holder] = await connection.transaction([
      connection`select set_config('app.org_id', ${organization}::text, true)`,
      holderStatement,
    ]);
    if (holder?.[0]?.["organization_id"] !== organization) {
      throw new Error("the id already belongs to another organization");
    }
    return false;
  }

  /** The script on one file: the whole file is checked against the argument first, and only then is any row written. */
  async function restoreFile(
    ndjson: string,
    organization: string,
  ): Promise<{ restored: number; alreadyPresent: number }> {
    const lines = numberedLinesOf(ndjson);
    const refusal = fileRefusalOf(lines, organization);
    if (refusal !== undefined) throw new Error(`Refused: ${refusal}`);
    const counts = { restored: 0, alreadyPresent: 0 };
    for (const { row } of lines) {
      if (await insertPreset(row as LineOfAnExport, organization)) {
        counts.restored += 1;
      } else {
        counts.alreadyPresent += 1;
      }
    }
    return counts;
  }

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    organizations = await createTestOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
    );
    idPrefix = `w7pr${randomBytes(ID_RANDOM_BYTES).toString("hex")}`;
    positionBase =
      POSITION_FLOOR +
      Math.floor((randomBytes(4).readUInt32BE() / 2 ** 32) * POSITION_SPREAD);
    await plantRows("a", ROWS_OF_FIRST);
    await plantRows("b", ROWS_OF_SECOND);
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await removeMarkedOrganizations(liveTestDatabaseUrl, SLUG_MARKER, [
      "presets",
    ]);
  });

  it("stamps every exported row with its organization, as text, and the file names no other", async () => {
    const lines = numberedLinesOf(await exportFileOf("a"));

    expect(lines).toHaveLength(ROWS_OF_FIRST);
    expect(
      lines.map(({ row }) => (row as PresetBackupRow).organization_id),
    ).toEqual(Array(ROWS_OF_FIRST).fill(String(organizations.a)));
  });

  it("restores an organization that lost its presets, every column back and as the organization named, and nobody else's rows touched", async () => {
    const before = await storedFormOf("a");
    const otherBefore = await storedFormOf("b");
    expect(before).toHaveLength(ROWS_OF_FIRST);
    expect(otherBefore).toHaveLength(ROWS_OF_SECOND);
    const file = await exportFileOf("a");
    await removeAllOf("a");
    expect(await countOf("a")).toBe(0);

    const answer = await restoreFile(file, String(organizations.a));

    expect(answer).toEqual({ restored: ROWS_OF_FIRST, alreadyPresent: 0 });
    expect(await storedFormOf("a")).toEqual(before);
    expect(await storedFormOf("b")).toEqual(otherBefore);
    expect(before[0]).toContain("hidden");
    expect(before[0]).toContain("free-colour|#102030");
    expect(before[0]).toContain(
      createHash("md5").update(Buffer.from(THUMBNAIL_HEX, "hex")).digest("hex"),
    );
  });

  it("restores the same file again as nothing new: every id is already present under the organization", async () => {
    const answer = await restoreFile(
      await exportFileOf("a"),
      String(organizations.a),
    );

    expect(answer).toEqual({ restored: 0, alreadyPresent: ROWS_OF_FIRST });
  });

  it("refuses the whole file, before any row is written, when every row is another organization's or one is", async () => {
    const own = (await exportFileOf("a")).split("\n").filter(Boolean);
    const foreign = (await exportFileOf("b")).split("\n").filter(Boolean);
    await removeAllOf("a");

    await expect(
      restoreFile(`${foreign.join("\n")}\n`, String(organizations.a)),
    ).rejects.toThrow(/^Refused: 2 of 2 rows do not belong/);
    await expect(
      restoreFile(
        `${[own[0], foreign[0], own[1]].join("\n")}\n`,
        String(organizations.a),
      ),
    ).rejects.toThrow(/^Refused: 1 of 3 rows do not belong .*\(lines 2\)/);
    expect(await countOf("a")).toBe(0);

    await restoreFile(`${own.join("\n")}\n`, String(organizations.a));
    expect(await countOf("a")).toBe(ROWS_OF_FIRST);
  });

  it("never reads an id held by another organization as present: the row is refused and the holder keeps it", async () => {
    const otherBefore = await storedFormOf("b");
    const foreignRow = JSON.parse(
      (await exportFileOf("b")).split("\n")[0] ?? "null",
    ) as PresetBackupRow;

    await expect(
      insertPreset(foreignRow, String(organizations.a)),
    ).rejects.toThrow("already belongs to another organization");

    expect(await storedFormOf("b")).toEqual(otherBefore);
    expect(await countOf("b")).toBe(ROWS_OF_SECOND);
  });
});
