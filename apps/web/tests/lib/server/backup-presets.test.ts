import { describe, expect, it } from "vitest";

import {
  PRESET_BACKUP_PAGE_SIZE,
  backupPresets,
  type BackupBlobClient,
  type PresetBackupRow,
  type PresetRowSource,
} from "../../../src/lib/server/backup-presets";
import { ACME } from "./organization/directory-for-tests";

/**
 * The presets export carries the administrator's order (M13 wave W1a, A1-4): every row leaves as the source read it, so a
 * preset's `sort_position` is in its ndjson line, `null` for one never placed. The row source's own select (which names
 * the column) and the restore recipe are asserted in `packages/persistence/tests/preset-row-source.statements.test.ts`.
 */
const NOW = new Date("2026-11-15T03:15:00.000Z");

function aRow(id: string, sortPosition: number | null): PresetBackupRow {
  return {
    id,
    organization_id: "3",
    shape: "L",
    wall_a_mm: 3000,
    wall_b_mm: 2600,
    wall_c_mm: null,
    height_mm: 2600,
    schema_version: 1,
    design_document: {},
    typed_name: null,
    thumbnail_hex: "00",
    thumbnail_type: "image/png",
    status: "published",
    created_at: "2026-11-01T00:00:00.000Z",
    sort_position: sortPosition,
    content_revision: 1,
    finish: null,
  };
}

function rowSourceServing(rows: readonly PresetBackupRow[]): PresetRowSource {
  return {
    fetchPresetPage: ({ afterId, pageSize }) =>
      Promise.resolve(
        rows
          .filter((row) => afterId === undefined || row.id > afterId)
          .slice(0, pageSize),
      ),
  };
}

class UploadRecorder implements BackupBlobClient {
  readonly uploadedBodies: string[] = [];

  async upload(
    _pathname: string,
    body: ReadableStream<Uint8Array>,
  ): Promise<void> {
    const decoder = new TextDecoder();
    const reader = body.getReader();
    let text = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value);
    }
    this.uploadedBodies.push(text);
  }

  list(): Promise<never[]> {
    return Promise.resolve([]);
  }

  delete(): Promise<void> {
    return Promise.resolve();
  }
}

/** One exported line as a restore reads it: an export from before `0031` has no `sort_position` key. */
interface ExportedLine {
  readonly id: string;
  readonly sort_position?: number | null;
  readonly content_revision?: number;
  readonly finish?: object | null;
}

function linesOf(body: string): ExportedLine[] {
  return body
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as ExportedLine);
}

describe("backupPresets carries the order", () => {
  it("writes each preset's sort_position into its line, a placed one as its number and an unplaced one as null", async () => {
    const blobClient = new UploadRecorder();

    const result = await backupPresets({
      organizationId: ACME.id,
      rowSource: rowSourceServing([
        aRow("a", 2),
        aRow("b", null),
        aRow("c", 1),
      ]),
      blobClient,
      now: NOW,
    });

    expect(result.status).toBe("ok");
    expect(
      linesOf(blobClient.uploadedBodies[0] ?? "").map((line) => [
        line.id,
        line.sort_position,
      ]),
    ).toEqual([
      ["a", 2],
      ["b", null],
      ["c", 1],
    ]);
  });

  it("carries the column across pages, not only on the first", async () => {
    const blobClient = new UploadRecorder();
    const ids = Array.from(
      { length: PRESET_BACKUP_PAGE_SIZE + 2 },
      (_, index) => `p${String(index).padStart(2, "0")}`,
    );

    await backupPresets({
      organizationId: ACME.id,
      rowSource: rowSourceServing(ids.map((id, index) => aRow(id, index + 1))),
      blobClient,
      now: NOW,
    });

    expect(
      linesOf(blobClient.uploadedBodies[0] ?? "").map(
        (line) => line.sort_position,
      ),
    ).toEqual(ids.map((_, index) => index + 1));
  });

  it("leaves a row from before 0031 as it came, with no sort_position key invented", async () => {
    const blobClient = new UploadRecorder();
    const beforeThe0031Row = Object.fromEntries(
      Object.entries(aRow("old", null)).filter(
        ([column]) => column !== "sort_position",
      ),
    );

    await backupPresets({
      organizationId: ACME.id,
      rowSource: rowSourceServing([beforeThe0031Row as PresetBackupRow]),
      blobClient,
      now: NOW,
    });

    const [line] = linesOf(blobClient.uploadedBodies[0] ?? "");
    expect(line).toBeDefined();
    expect("sort_position" in (line ?? {})).toBe(false);
  });
});

describe("backupPresets carries the content revision and the finish", () => {
  it("writes each preset's content_revision and finish into its line, as the source read them", async () => {
    const blobClient = new UploadRecorder();
    const finish = { kind: "free-colour", value: "#b8c4a1" };

    await backupPresets({
      organizationId: ACME.id,
      rowSource: rowSourceServing([
        { ...aRow("a", 1), content_revision: 5, finish },
        aRow("b", null),
      ]),
      blobClient,
      now: NOW,
    });

    expect(
      linesOf(blobClient.uploadedBodies[0] ?? "").map((line) => [
        line.id,
        line.content_revision,
        line.finish,
      ]),
    ).toEqual([
      ["a", 5, finish],
      ["b", 1, null],
    ]);
  });

  it("leaves a row from before 0032 as it came, with no content_revision or finish key invented", async () => {
    const blobClient = new UploadRecorder();
    const beforeThe0032Row = Object.fromEntries(
      Object.entries(aRow("old", null)).filter(
        ([column]) => column !== "content_revision" && column !== "finish",
      ),
    );

    await backupPresets({
      organizationId: ACME.id,
      rowSource: rowSourceServing([beforeThe0032Row as PresetBackupRow]),
      blobClient,
      now: NOW,
    });

    const [line] = linesOf(blobClient.uploadedBodies[0] ?? "");
    expect(line).toBeDefined();
    expect("content_revision" in (line ?? {})).toBe(false);
    expect("finish" in (line ?? {})).toBe(false);
  });
});
