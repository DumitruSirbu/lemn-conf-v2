import {
  isPresetShape,
  isPresetThumbnailType,
} from "@lemnaria/configurator-domain";

import { generateDesignId } from "./generate-design-id.js";
import { reducedCauseOf } from "./migration-errors.js";
import type { Row } from "./neon-row-guards.js";
import {
  insertUnlessHeldStatement,
  selectPublishedImageStatement,
  selectPublishedNearStatement,
  selectPublishedStatement,
} from "./preset-statements.js";
import {
  PresetLibraryFullError,
  PresetRepositoryError,
} from "./preset-repository.js";
import type {
  PresetImageLookup,
  PresetListing,
  PresetLookup,
  PresetNeighbourhood,
  PresetOperation,
  PresetRepository,
  PresetShape,
  PresetThumbnailType,
  PresetToRecord,
  PresetWalls,
  StoredPreset,
} from "./preset-repository.js";
import {
  isIdShape,
  isPositiveColumnInteger,
  requireValidPresetNeighbourhood,
  requireValidPresetToRecord,
  storedFinishJsonOf,
} from "./preset-validation.js";
import { readablePresetOf } from "./readable-preset.js";
import type { PresetFields } from "./readable-preset.js";
import { ScopedExecutorError } from "./scoped-executor.js";
import type {
  NeonStatement,
  ScopedExecutor,
  StatementBuilder,
} from "./scoped-executor.js";

interface RecordedRow {
  readonly is_recorded: boolean;
  readonly is_library_full: boolean;
}

type RecordOutcome = "recorded" | "library-full" | "no-answer";

/** A listed row. Wall columns are `null` where the shape has no such wall. */
interface PresetRow {
  readonly id: string;
  readonly shape: PresetShape;
  readonly wall_a_mm: number;
  readonly wall_b_mm: number | null;
  readonly wall_c_mm: number | null;
  readonly height_mm: number;
  readonly schema_version: number;
  readonly design_document: object;
  readonly typed_name: string | null;
  readonly thumbnail_type: PresetThumbnailType;
  readonly content_revision: number;
}

interface ImageRow {
  readonly thumbnail_hex: string;
  readonly thumbnail_type: PresetThumbnailType;
}

const RECORDED_ROW_KEYS = ["is_recorded", "is_library_full"];

const PRESET_ROW_KEYS = [
  "id",
  "shape",
  "wall_a_mm",
  "wall_b_mm",
  "wall_c_mm",
  "height_mm",
  "schema_version",
  "design_document",
  "typed_name",
  "thumbnail_type",
  "content_revision",
];

const IMAGE_ROW_KEYS = ["thumbnail_hex", "thumbnail_type"];

const EVEN_LENGTH_LOWERCASE_HEX = /^(?:[0-9a-f]{2})+$/;

/**
 * `PresetRepository` on Neon Postgres, in `presets` (migration `0011`), for the one organization its executor is bound
 * to. Every query is a tagged-template `sql`, which parameterises values; every read adds `status = 'published'` and a
 * schema version this build can read. The statements are those of `preset-statements.ts`. It logs nothing. Every call
 * runs under the executor's default repeat policy (ADR 0145): `record` mints its id before the executor builds the
 * statement, so a repeat sends the same id.
 */
export class NeonPresetRepository implements PresetRepository {
  private readonly executor: ScopedExecutor<NeonStatement>;

  constructor(executor: ScopedExecutor<NeonStatement>) {
    this.executor = executor;
  }

  /**
   * One statement. The id is made before the retried callback and stays there: a fresh id per retry would publish a
   * second row when only an acknowledgement was lost (ADR 0145). An id held by another preset reads as not recorded and
   * is the repository error. A library at `PRESET_LIBRARY_BOUND` is `PresetLibraryFullError`, and only that: the
   * statement says so itself, and nothing else is read as full.
   */
  async record(preset: PresetToRecord): Promise<{ readonly id: string }> {
    const documentJson = requireValidPresetToRecord(preset);
    const finishJson = storedFinishJsonOf(preset.design);
    const id = generateDesignId();
    const rows = await this.queryRows("record a preset", (scope) =>
      insertUnlessHeldStatement(scope, {
        id,
        preset,
        documentJson,
        finishJson,
      }),
    );
    const outcome = recordOutcomeOf(rows);
    if (outcome === "library-full") throw new PresetLibraryFullError();
    if (outcome === "no-answer")
      throw new PresetRepositoryError("record a preset");
    return { id };
  }

  /**
   * The rows the window matches, in `PRESET_ORDER_SQL`'s order, read as presets. A row whose document this build cannot
   * migrate is counted and dropped, so one bad row never takes Step 1 away from every room near it. The limit applies
   * before the drop, so a listing can hold fewer than `limit` presets while more matching ones exist.
   */
  async listPublishedNear(
    neighbourhood: PresetNeighbourhood,
  ): Promise<PresetListing> {
    requireValidPresetNeighbourhood(neighbourhood);
    const rows = await this.queryRows("list published presets", (scope) =>
      selectPublishedNearStatement(scope, neighbourhood),
    );
    const readable = rows
      .map((row) => readablePresetOf(fieldsOf(row, "list published presets")))
      .filter((preset): preset is StoredPreset => preset !== undefined);
    return {
      presets: readable,
      unreadableCount: rows.length - readable.length,
    };
  }

  async loadPublished(id: string): Promise<PresetLookup> {
    if (!isIdShape(id)) return { kind: "none" };
    const rows = await this.queryRows("load a published preset", (scope) =>
      selectPublishedStatement(scope, id),
    );
    const [row, ...others] = rows;
    if (row === undefined) return { kind: "none" };
    if (others.length > 0) {
      throw new PresetRepositoryError("load a published preset");
    }
    const preset = readablePresetOf(fieldsOf(row, "load a published preset"));
    return preset === undefined ? { kind: "none" } : { kind: "found", preset };
  }

  async loadPublishedImage(id: string): Promise<PresetImageLookup> {
    if (!isIdShape(id)) return { kind: "none" };
    const operation = "load a published preset's image";
    const rows = await this.queryRows(operation, (scope) =>
      selectPublishedImageStatement(scope, id),
    );
    const [row, ...others] = rows;
    if (row === undefined) return { kind: "none" };
    if (others.length > 0 || !isImageRow(row)) {
      throw new PresetRepositoryError(operation);
    }
    return {
      kind: "found",
      bytes: new Uint8Array(Buffer.from(row.thumbnail_hex, "hex")),
      type: row.thumbnail_type,
    };
  }

  /** The rows of a statement, or the repository error holding a built cause: nothing the driver threw or answered
   *  leaves this module (ADR 0146 B3). The executor has already copied the rows and sent the call as often as ADR 0145
   *  allows. */
  private async queryRows(
    operation: PresetOperation,
    build: StatementBuilder<NeonStatement>,
  ): Promise<readonly Row[]> {
    try {
      return await this.executor.queryOne(build);
    } catch (failure) {
      throw new PresetRepositoryError(operation, causeOf(failure));
    }
  }
}

/** The executor's failures already hold a built cause; anything else gets one built here. */
function causeOf(failure: unknown): ErrorOptions {
  if (failure instanceof ScopedExecutorError) {
    return failure.cause === undefined ? {} : { cause: failure.cause };
  }
  return reducedCauseOf(failure);
}

/** `is_recorded` wins: a retried save whose first attempt landed is recorded even when that row filled the library. */
function recordOutcomeOf(rows: readonly object[]): RecordOutcome {
  const [row, ...others] = rows;
  if (row === undefined || others.length > 0 || !isRecordedRow(row)) {
    return "no-answer";
  }
  if (row.is_recorded) return "recorded";
  return row.is_library_full ? "library-full" : "no-answer";
}

/** A row that is not the shape the statement names is no trustworthy answer, and throws; a row of the right shape whose
 *  document cannot be read is a different thing, and `readablePresetOf` drops it. */
function fieldsOf(row: object, operation: PresetOperation): PresetFields {
  if (!isPresetRow(row)) throw new PresetRepositoryError(operation);
  return {
    id: row.id,
    shape: row.shape,
    walls: wallsOf(row),
    heightMm: row.height_mm,
    schemaVersion: row.schema_version,
    document: row.design_document,
    typedName: row.typed_name,
    thumbnailType: row.thumbnail_type,
    contentRevision: row.content_revision,
  };
}

function wallsOf(row: PresetRow): PresetWalls {
  return {
    aMm: row.wall_a_mm,
    ...(row.wall_b_mm === null ? {} : { bMm: row.wall_b_mm }),
    ...(row.wall_c_mm === null ? {} : { cMm: row.wall_c_mm }),
  };
}

function isRecordedRow(row: object): row is RecordedRow {
  const candidate = row as RecordedRow;
  return (
    hasExactlyKeys(row, RECORDED_ROW_KEYS) &&
    typeof candidate.is_recorded === "boolean" &&
    typeof candidate.is_library_full === "boolean"
  );
}

function isPresetRow(row: object): row is PresetRow {
  const candidate = row as PresetRow;
  return (
    hasExactlyKeys(row, PRESET_ROW_KEYS) &&
    isIdShape(candidate.id) &&
    isPresetShape(candidate.shape) &&
    Number.isInteger(candidate.wall_a_mm) &&
    isIntegerOrNull(candidate.wall_b_mm) &&
    isIntegerOrNull(candidate.wall_c_mm) &&
    Number.isInteger(candidate.height_mm) &&
    Number.isInteger(candidate.schema_version) &&
    isObject(candidate.design_document) &&
    (candidate.typed_name === null ||
      typeof candidate.typed_name === "string") &&
    isPresetThumbnailType(candidate.thumbnail_type) &&
    isPositiveColumnInteger(candidate.content_revision)
  );
}

function isImageRow(row: object): row is ImageRow {
  const candidate = row as ImageRow;
  return (
    hasExactlyKeys(row, IMAGE_ROW_KEYS) &&
    typeof candidate.thumbnail_hex === "string" &&
    EVEN_LENGTH_LOWERCASE_HEX.test(candidate.thumbnail_hex) &&
    isPresetThumbnailType(candidate.thumbnail_type)
  );
}

function isIntegerOrNull(value: unknown): boolean {
  return value === null || Number.isInteger(value);
}

function hasExactlyKeys(row: object, keys: readonly string[]): boolean {
  return Object.keys(row).sort().join() === [...keys].sort().join();
}

function isObject(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}
