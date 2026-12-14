import "server-only";

import { randomUUID } from "node:crypto";

import {
  createNeonPresetRowSource,
  EVERY,
  jobFailureCauseOf,
  openJobScopedExecutor,
} from "@lemnaria/persistence";
import type {
  JobFailureCause,
  OrganizationDirectory,
  OrganizationFilter,
  OrganizationId,
  PresetBackupRow,
  PresetRowPageQuery,
  PresetRowSource,
} from "@lemnaria/persistence";
import { del, list, put } from "@vercel/blob";

import type {
  BackupBlobClient,
  BackupBlobInfo,
  BackupResult,
  BackupStatus,
  PublishedBackupErrorCode,
} from "./backup-designs";
import { directoryFailureFieldsOf } from "@/lib/server/organization/directory-failure-fields";
import type { DirectoryFailureFields } from "@/lib/server/organization/directory-failure-fields";
import { UNRESOLVED_ORGANIZATION } from "@/lib/server/organization/log-organization";
import type { LineOrganization } from "@/lib/server/organization/log-organization";
import { getOrganizationDirectory } from "./organization/organization-directory-instance";

/**
 * The presets export, a second and separately scoped export beside `backup-designs.ts` (ADR 0012: a new table needs
 * "a second, separately-scoped export", never a broader query; ADR 0112 Amendment A). It is a parallel module on
 * purpose: `backup-designs.ts` guards the customers' designs and is not touched to share code with it. If a third
 * export is ever added, consolidate the three into one engine then.
 *
 * Each organization exports to its own prefix, `backups/organizations/<id>/presets/` (ADR 0012, amended by ADR 0197).
 * The trailing slash is load-bearing: `list({ prefix })` is a string-prefix match, so organization 3's rotation can
 * never list organization 30's files, nor a `designs/` object. The root `backups/presets/` holds a restore point no run
 * may list or delete, so no code here names it.
 */
function presetsBackupPrefixOf(organizationId: OrganizationId): string {
  return `backups/organizations/${String(organizationId)}/presets/`;
}

/** Same age rule as the designs export (`BACKUP_RETENTION_DAYS` in `backup-designs.ts`), restated rather than shared. */
const BACKUP_RETENTION_DAYS = 14;

/** A ceiling on file count, not a second retention policy: age wins whenever they disagree. See `backup-designs.ts`. */
const MAX_RETAINED_BACKUPS = 30;

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Rows held in memory at once. A judgement call, not a measurement: a preset row is not a design row. Migration `0011`
 * allows an image of up to 512 KiB (1 MiB as the hex the export carries) and a document of up to 4 MiB of `jsonb`
 * text, so a worst-case row is about 5 MiB and a page of 5 is about 25 MiB, comfortably inside the driver's response
 * limit. The designs export reads 200 at a time, which here would be a gigabyte in the worst case. The library is
 * owner-authored and small, so more pages cost little.
 */
export const PRESET_BACKUP_PAGE_SIZE = 5;

/** `put` rejects an empty body. A zero-row export is uploaded, not skipped, for the reason ADR 0012 records: skipping
 *  it would leave an older non-empty export as the newest, and a restore would bring back deleted presets. The table
 *  is empty until the owner saves the first preset, so this is the first run's case. */
const EMPTY_EXPORT_BODY = "\n";

const INVOCATION_SUFFIX_LENGTH = 8;

/** The one structured line a failure writes, labelled apart from `backup-designs` so the two read differently in a
 *  log. Never the error itself: a driver or storage object can carry a connection string or request URL. */
const LOG_OPERATION = "backup-presets";

const ERROR_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9]{0,63}$/;
const UNKNOWN_ERROR_NAME = "UnknownError";

export type {
  BackupBlobClient,
  BackupBlobInfo,
  BackupResult,
  BackupStatus,
  PresetBackupRow,
  PresetRowSource,
};

export interface BackupPresetsDeps {
  /** Whose presets these are: it names the export's prefix, and never comes from a request. */
  organizationId: OrganizationId;
  rowSource: PresetRowSource;
  blobClient: BackupBlobClient;
  now?: Date;
}

const EXPORT_FAILED = "BACKUP_EXPORT_FAILED";
const ROTATION_FAILED = "BACKUP_ROTATION_FAILED";

/** The upload resolved while the keyset walk had not reached the end of the table: a short file named as a whole one
 *  would lose presets silently on restore. */
class IncompletePresetBackupWalkError extends Error {
  constructor(rowsWritten: number) {
    super(
      `Preset backup upload finished after ${String(rowsWritten)} rows without reaching the end of the table`,
    );
    this.name = "IncompletePresetBackupWalkError";
  }
}

/** Exports one organization's `presets` rows (hidden ones too) to a timestamped ndjson file under its own prefix, then
 *  rotates out that prefix's old exports. Rotation runs only after a successful export, so a failed backup never leaves
 *  fewer recovery points. Never throws: problems are returned and logged. */
export async function backupPresets(
  deps: BackupPresetsDeps,
): Promise<BackupResult> {
  const now = deps.now ?? new Date();
  const prefix = presetsBackupPrefixOf(deps.organizationId);
  const failures = failureLoggerOf(deps.organizationId);

  const exportOutcome = await tryExportPresets(
    { rowSource: deps.rowSource, blobClient: deps.blobClient, prefix, now },
    failures,
  );
  if (!exportOutcome.ok) {
    return {
      status: "export-failed",
      deletedPathnames: [],
      errorCode: exportOutcome.errorCode,
      ...failureCausePart(exportOutcome.failureCause),
    };
  }

  const rotationOutcome = await tryRotateOldBackups(
    { blobClient: deps.blobClient, prefix, now },
    failures,
  );
  return {
    status: rotationOutcome.errorCode ? "rotation-failed" : "ok",
    backupPathname: exportOutcome.pathname,
    rowCount: exportOutcome.rowCount,
    deletedPathnames: rotationOutcome.deletedPathnames,
    ...(rotationOutcome.errorCode
      ? { errorCode: rotationOutcome.errorCode }
      : {}),
  };
}

type ExportOutcome =
  | { ok: true; pathname: string; rowCount: number }
  | {
      ok: false;
      errorCode: PublishedBackupErrorCode;
      failureCause: JobFailureCause | undefined;
    };

function failureCausePart(cause: JobFailureCause | undefined): {
  failureCause?: JobFailureCause;
} {
  return cause === undefined ? {} : { failureCause: cause };
}

interface ExportRequest {
  rowSource: PresetRowSource;
  blobClient: BackupBlobClient;
  prefix: string;
  now: Date;
}

async function tryExportPresets(
  { rowSource, blobClient, prefix, now }: ExportRequest,
  failures: FailureLogger,
): Promise<ExportOutcome> {
  const ndjson = streamRowsAsNdjson(rowSource);
  try {
    const pathname = buildBackupPathname(prefix, now);
    await blobClient.upload(pathname, ndjson.body);
    const rowCount = ndjson.writtenRowCount();
    if (!ndjson.isWalkComplete()) {
      await discardTruncatedBackup(blobClient, pathname, failures);
      throw new IncompletePresetBackupWalkError(rowCount);
    }
    return { ok: true, pathname, rowCount };
  } catch (error) {
    // The storage client may wrap what its stream raised, so the walk's own failure is what names the cause.
    const failure = ndjson.readFailure() ?? error;
    failures("export", failure);
    return {
      ok: false,
      errorCode: EXPORT_FAILED,
      failureCause: jobFailureCauseOf(failure),
    };
  }
}

/** Removes a partial upload before reporting the export failed, so a short file is never the newest export the
 *  restore runbook tells the operator to pick. Best effort: the truncation stays the reported cause. */
async function discardTruncatedBackup(
  blobClient: BackupBlobClient,
  pathname: string,
  failures: FailureLogger,
): Promise<void> {
  try {
    await blobClient.delete([pathname]);
  } catch (error) {
    failures("cleanup", error);
  }
}

interface RotationRequest {
  blobClient: BackupBlobClient;
  prefix: string;
  now: Date;
}

async function tryRotateOldBackups(
  request: RotationRequest,
  failures: FailureLogger,
): Promise<{
  deletedPathnames: string[];
  errorCode?: PublishedBackupErrorCode;
}> {
  try {
    return { deletedPathnames: await rotateOldBackups(request) };
  } catch (error) {
    failures("rotation", error);
    return { deletedPathnames: [], errorCode: ROTATION_FAILED };
  }
}

interface NdjsonExport {
  readonly body: ReadableStream<Uint8Array>;
  /** Meaningful only once the stream has been fully consumed, which an awaited upload guarantees. */
  writtenRowCount(): number;
  /** True only once a short or empty page proved the walk reached the end of the table. */
  isWalkComplete(): boolean;
  /** What a page read raised, if one did. */
  readFailure(): unknown;
}

/** The export as ndjson bytes pulled one bounded page at a time, so the upload's pace sets the read pace. */
function streamRowsAsNdjson(rowSource: PresetRowSource): NdjsonExport {
  const readNextPage = createPageReader(rowSource);
  const encoder = new TextEncoder();
  let writtenRowCount = 0;
  let hasReachedEndOfTable = false;
  let isCancelled = false;
  let readFailure: unknown;

  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const page = await readNextPage().catch((error: unknown) => {
        readFailure = error;
        throw error;
      });
      if (page.length === 0) {
        if (writtenRowCount === 0) {
          controller.enqueue(encoder.encode(EMPTY_EXPORT_BODY));
        }
        hasReachedEndOfTable = true;
        controller.close();
        return;
      }
      writtenRowCount += page.length;
      controller.enqueue(encoder.encode(toNdjson(page)));
    },
    cancel() {
      isCancelled = true;
    },
  });

  return {
    body,
    writtenRowCount: () => writtenRowCount,
    isWalkComplete: () => hasReachedEndOfTable && !isCancelled,
    readFailure: () => readFailure,
  };
}

/** A keyset walk over `presets`, resuming from the last id of the previous page. */
function createPageReader(
  rowSource: PresetRowSource,
): () => Promise<PresetBackupRow[]> {
  let afterId: string | undefined;
  let isExhausted = false;

  return async () => {
    if (isExhausted) return [];
    const page = await rowSource.fetchPresetPage(buildPageQuery(afterId));
    isExhausted = page.length < PRESET_BACKUP_PAGE_SIZE;
    afterId = page.at(-1)?.id ?? afterId;
    return page;
  };
}

function buildPageQuery(afterId: string | undefined): PresetRowPageQuery {
  return afterId === undefined
    ? { pageSize: PRESET_BACKUP_PAGE_SIZE }
    : { afterId, pageSize: PRESET_BACKUP_PAGE_SIZE };
}

/** One JSON object per line, newline-terminated, so a restore can read the file a chunk at a time. A row goes out as
 *  the source read it, every column of `PresetBackupRow` included (`sort_position` is `null` if never placed;
 *  `content_revision` and `finish` are the content's revision and the generated name's finish, `null` for none). */
function toNdjson(rows: readonly PresetBackupRow[]): string {
  return rows.map((row) => `${JSON.stringify(row)}\n`).join("");
}

/** A pathname unique to this invocation, sorting by a fixed-width ISO timestamp first (see `backup-designs.ts`). */
function buildBackupPathname(prefix: string, now: Date): string {
  const invocationSuffix = randomUUID().slice(0, INVOCATION_SUFFIX_LENGTH);
  return `${prefix}${now.toISOString()}-${invocationSuffix}.ndjson`;
}

/**
 * Deletes every export past `BACKUP_RETENTION_DAYS`, plus any beyond `MAX_RETAINED_BACKUPS` among the survivors,
 * counted within this one organization's prefix. Only pathnames under that prefix are ever deleted, even if the
 * listing returned others.
 */
async function rotateOldBackups({
  blobClient,
  prefix,
  now,
}: RotationRequest): Promise<string[]> {
  const listed = await blobClient.list(prefix);
  const blobs = listed.filter((blob) => blob.pathname.startsWith(prefix));
  const expired = expiredBackups(blobs, now);
  const surplus = surplusBackups(blobs.filter((blob) => !expired.has(blob)));

  const removedPathnames = [...expired, ...surplus].map(
    (blob) => blob.pathname,
  );
  await blobClient.delete(removedPathnames);
  return removedPathnames;
}

function expiredBackups(
  blobs: readonly BackupBlobInfo[],
  now: Date,
): ReadonlySet<BackupBlobInfo> {
  const cutoff = new Date(
    now.getTime() - BACKUP_RETENTION_DAYS * MILLISECONDS_PER_DAY,
  );
  return new Set(blobs.filter((blob) => blob.uploadedAt < cutoff));
}

/** Newest first by the store's own `uploadedAt`, so the survivors are the most recent `MAX_RETAINED_BACKUPS`. */
function surplusBackups(
  retained: readonly BackupBlobInfo[],
): readonly BackupBlobInfo[] {
  if (retained.length <= MAX_RETAINED_BACKUPS) return [];
  return [...retained]
    .sort(
      (left, right) => right.uploadedAt.getTime() - left.uploadedAt.getTime(),
    )
    .slice(MAX_RETAINED_BACKUPS);
}

/** A stable, publishable exception class name, clamped because `name` is free text on a third-party object. */
function clampErrorName(cause: unknown): string {
  const name = cause instanceof Error ? cause.name : typeof cause;
  return ERROR_NAME_PATTERN.test(name) ? name : UNKNOWN_ERROR_NAME;
}

type FailureStage = "export" | "rotation" | "cleanup";

type FailureLogger = (stage: FailureStage, cause: unknown) => void;

function failureLoggerOf(organizationId: OrganizationId): FailureLogger {
  return (stage, cause) => {
    writeFailureLine({
      stage,
      organizationId,
      errorName: clampErrorName(cause),
      ...failureCausePart(jobFailureCauseOf(cause)),
    });
  };
}

/**
 * Every line this job writes, as a type: each names its organization, and a call that names none does not compile. The
 * lines written before an organization is known, the listing's, carry `UNRESOLVED_ORGANIZATION`.
 */
export type PresetBackupLine = LineOrganization &
  (
    | {
        readonly stage: FailureStage;
        readonly errorName: string;
        readonly failureCause?: JobFailureCause;
      }
    | ({
        readonly stage: "directory";
        readonly cause: "none-listed" | "list-failed";
        readonly errorName?: string;
      } & DirectoryFailureFields)
  );

function writeFailureLine(line: PresetBackupLine): void {
  console.error(JSON.stringify({ operation: LOG_OPERATION, ...line }));
}

/** The one organization's answer inside a run: a `BackupResult` that names whose it is. */
export interface OrganizationBackupResult extends BackupResult {
  organizationId: OrganizationId;
}

/** The run's answer: `ok` only when at least one organization was listed and every export and rotation worked. A run
 *  that lists no organization, or cannot list them, backed up nothing and answers `export-failed`, never `ok`. */
export interface EveryOrganizationBackupResult {
  status: BackupStatus;
  errorCode?: PublishedBackupErrorCode;
  organizations: OrganizationBackupResult[];
}

export interface BackupEveryOrganizationDeps {
  directory: Pick<OrganizationDirectory, "listOrganizations">;
  /** May throw (a scoped executor cannot be opened without its connection string): that is one organization's failure. */
  rowSourceOf: (organization: OrganizationId) => PresetRowSource;
  blobClient: BackupBlobClient;
  now?: Date;
}

/** The backup's predicate, named: every organization, whatever its kind or status. Organization 1's empty export is a
 *  legitimate snapshot. Not an omitted filter and not an empty list. */
const EVERY_ORGANIZATION: OrganizationFilter = {
  kinds: EVERY,
  statuses: EVERY,
};

/**
 * Runs `backupPresets` once for each organization the directory lists, each under its own row source and prefix. The
 * organizations are listed here and never taken from a request. One organization's failure, a row source that cannot
 * be made included, does not skip the rest; it makes the run answer `export-failed`. Never throws.
 */
export async function backupEveryOrganization(
  deps: BackupEveryOrganizationDeps,
): Promise<EveryOrganizationBackupResult> {
  const now = deps.now ?? new Date();
  const listed = await listedOrganizations(deps.directory);
  const organizations: OrganizationBackupResult[] = [];
  for (const { id } of listed) {
    organizations.push(await backupOrganization(deps, id, now));
  }
  return answerOf(organizations);
}

async function listedOrganizations(
  directory: BackupEveryOrganizationDeps["directory"],
): Promise<readonly { id: OrganizationId }[]> {
  try {
    const listed = await directory.listOrganizations(EVERY_ORGANIZATION);
    if (listed.length === 0) {
      writeFailureLine({
        stage: "directory",
        organizationId: UNRESOLVED_ORGANIZATION,
        cause: "none-listed",
      });
    }
    return listed;
  } catch (error) {
    writeFailureLine({
      stage: "directory",
      organizationId: UNRESOLVED_ORGANIZATION,
      cause: "list-failed",
      errorName: clampErrorName(error),
      ...directoryFailureFieldsOf(error),
    });
    return [];
  }
}

async function backupOrganization(
  { rowSourceOf, blobClient }: BackupEveryOrganizationDeps,
  organizationId: OrganizationId,
  now: Date,
): Promise<OrganizationBackupResult> {
  try {
    const result = await backupPresets({
      organizationId,
      rowSource: rowSourceOf(organizationId),
      blobClient,
      now,
    });
    return { organizationId, ...result };
  } catch (error) {
    failureLoggerOf(organizationId)("export", error);
    return {
      organizationId,
      status: "export-failed",
      deletedPathnames: [],
      errorCode: EXPORT_FAILED,
      ...failureCausePart(jobFailureCauseOf(error)),
    };
  }
}

function answerOf(
  organizations: OrganizationBackupResult[],
): EveryOrganizationBackupResult {
  const hasExportFailed =
    organizations.length === 0 ||
    organizations.some(({ status }) => status === "export-failed");
  if (hasExportFailed) {
    return { status: "export-failed", errorCode: EXPORT_FAILED, organizations };
  }
  const hasRotationFailed = organizations.some(
    ({ status }) => status === "rotation-failed",
  );
  if (hasRotationFailed) {
    return {
      status: "rotation-failed",
      errorCode: ROTATION_FAILED,
      organizations,
    };
  }
  return { status: "ok", organizations };
}

/** Wires the production dependencies and runs a backup of every organization. The route handler calls only this. */
export async function runPresetsBackup(
  now?: Date,
): Promise<EveryOrganizationBackupResult> {
  return backupEveryOrganization({
    directory: {
      listOrganizations: (filter) =>
        getOrganizationDirectory().listOrganizations(filter),
    },
    rowSourceOf: (organization) =>
      createNeonPresetRowSource(openJobScopedExecutor(organization)),
    blobClient: createVercelBlobClient(),
    ...(now ? { now } : {}),
  });
}

function createVercelBlobClient(): BackupBlobClient {
  return {
    async upload(pathname, body) {
      await put(pathname, body, {
        access: "private",
        addRandomSuffix: false,
        contentType: "application/x-ndjson",
        multipart: true,
      });
    },
    async list(prefix) {
      const result = await list({ prefix });
      return result.blobs.map((blob) => ({
        pathname: blob.pathname,
        uploadedAt: blob.uploadedAt,
      }));
    },
    async delete(pathnames) {
      if (pathnames.length === 0) return;
      await del(pathnames);
    },
  };
}
