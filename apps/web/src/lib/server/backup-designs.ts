import "server-only";

import { randomUUID } from "node:crypto";

import {
  createNeonDesignRowSource,
  EVERY,
  jobFailureCauseOf,
  openJobScopedExecutor,
} from "@lemnaria/persistence";
import type {
  DesignBackupRow,
  DesignRowPageQuery,
  DesignRowSource,
  JobFailureCause,
  OrganizationDirectory,
  OrganizationFilter,
  OrganizationId,
} from "@lemnaria/persistence";
import { del, list, put } from "@vercel/blob";

import { directoryFailureFieldsOf } from "@/lib/server/organization/directory-failure-fields";
import type { DirectoryFailureFields } from "@/lib/server/organization/directory-failure-fields";
import { UNRESOLVED_ORGANIZATION } from "@/lib/server/organization/log-organization";
import type { LineOrganization } from "@/lib/server/organization/log-organization";
import { getOrganizationDirectory } from "@/lib/server/organization/organization-directory-instance";

/** Scoped to the `designs` table, not a whole-database dump: a database-wide export would sweep M8's contact
 *  table into Blob under this 14-day rotation. Add a second, separately scoped export instead (ADR 0012). */
const DESIGNS_BACKUP_SEGMENT = "designs/";

/** Every organization's export lives under its own folder here. The root is disjoint from `LEGACY_BACKUP_ROOT`, so a
 *  deployment rolled back to code that rotates the legacy root can never see these files (M18 W4a R9). */
const ORGANIZATIONS_BACKUP_ROOT = "backups/organizations/";

/** Where the flat exports of before M18 sit: organization 2's rows, which only `removeExpiredLegacyBackups` touches. */
const LEGACY_BACKUP_ROOT = "backups/designs/";

/** A flat legacy export and nothing nested: no further `/` after the root, so a per-organization or lookalike folder
 *  under it is never matched. */
const LEGACY_BACKUP_PATHNAME = /^backups\/designs\/[^/]+\.ndjson$/;

/**
 * Age is the governing rule: a mistake can be undone for this long and no longer. The restore runbook
 * (`docs/runbooks/design-db-restore.md`) picks the newest export at or before the recovery point, so
 * shortening this shortens how far back it can reach. Two weeks covers a problem noticed after a weekend.
 */
const BACKUP_RETENTION_DAYS = 14;

/**
 * A ceiling on file count, not a second retention policy: age wins whenever they disagree. Steady state is
 * about `BACKUP_RETENTION_DAYS` files, so this binds only on abnormal volume (a redelivered cron, a manual
 * `runDesignsBackup` loop), since every file is a full copy of the table. Do not replace age with "keep the
 * last N": a small N silently trades away recovery depth when the table is largest.
 */
const MAX_RETAINED_BACKUPS = 30;

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

/** Rows held in memory at once: the export streams, so this is its whole row budget however large the table
 *  grows. */
export const BACKUP_PAGE_SIZE = 200;

/** ndjson body for a zero-row export: `@vercel/blob`'s `put` rejects an empty body ("body is required"). A
 *  zero-row export is uploaded rather than skipped: it is a real snapshot, and skipping it would leave an
 *  older non-empty one as the newest, so a restore after a deliberate purge would resurrect deleted designs. */
const EMPTY_EXPORT_BODY = "\n";

/** Enough to separate two runs of the same millisecond; short enough to keep the pathname readable
 *  in a `vercel blob list` the operator is scanning by eye. */
const INVOCATION_SUFFIX_LENGTH = 8;

// Both come from `@lemnaria/persistence`, which owns every Postgres statement; re-exported because
// `BackupDesignsDeps` refers to them.
export type { DesignBackupRow, DesignRowSource };

export interface BackupBlobInfo {
  pathname: string;
  uploadedAt: Date;
}

/** The subset of `@vercel/blob` this module needs, injected so `backupDesigns` is testable without a live
 *  store. The body is a stream: a string would force the whole export into memory before the first byte. */
export interface BackupBlobClient {
  upload(pathname: string, body: ReadableStream<Uint8Array>): Promise<void>;
  list(prefix: string): Promise<BackupBlobInfo[]>;
  delete(pathnames: string[]): Promise<void>;
}

export interface BackupDesignsDeps {
  organizationId: OrganizationId;
  rowSource: DesignRowSource;
  blobClient: BackupBlobClient;
  now?: Date;
}

/** `rotation-failed` is a warning, not a failure: the snapshot was written and only pruning did not happen.
 *  The cron route answers each of the three with a different HTTP status. */
export type BackupStatus = "ok" | "export-failed" | "rotation-failed";

const BACKUP_ERROR_CODES = {
  export: "BACKUP_EXPORT_FAILED",
  rotation: "BACKUP_ROTATION_FAILED",
  // Logged, never returned: a failed cleanup of a truncated upload must not replace the truncation
  // as the reported cause, so `BackupResult` never carries this code.
  cleanup: "BACKUP_CLEANUP_FAILED",
} as const;

type BackupStage = keyof typeof BACKUP_ERROR_CODES;
export type BackupErrorCode = (typeof BACKUP_ERROR_CODES)[BackupStage];

/** What the cron route may publish. `BACKUP_CLEANUP_FAILED` is excluded by type, so routing cleanup through
 *  `reportStageFailure` cannot put a code the caller cannot act on into the response. */
export type PublishedBackupErrorCode = Exclude<
  BackupErrorCode,
  "BACKUP_CLEANUP_FAILED"
>;

export interface BackupResult {
  status: BackupStatus;
  backupPathname?: string;
  rowCount?: number;
  deletedPathnames: string[];
  errorCode?: PublishedBackupErrorCode;
  /** Present when the job's transaction did not read back its organization; `errorCode` stays the stage's. */
  failureCause?: JobFailureCause;
}

/** One organization's snapshot, named by whose it is. */
export type OrganizationBackupResult = BackupResult & {
  organizationId: OrganizationId;
};

/**
 * The upload resolved while the keyset walk had not reached the end of the table. Its own type because the
 * export did not throw: the blob is a valid but short ndjson file, and a truncated recovery point reporting
 * `ok` would lose designs silently on restore.
 */
export class IncompleteBackupWalkError extends Error {
  constructor(rowsWritten: number) {
    super(
      `Backup upload finished after ${String(rowsWritten)} rows without reaching the end of the table`,
    );
    this.name = "IncompleteBackupWalkError";
  }
}

/** A stable, publishable exception class name, clamped because `name` is free text on a third-party object:
 *  a dependency copying it from a server response would write attacker-chosen text into the log. */
const ERROR_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9]{0,63}$/;
const UNKNOWN_ERROR_NAME = "UnknownError";

/** A failed backup stage reduced at the boundary to what is safe to publish: a stable public code and the
 *  exception's class name. Driver, storage and network messages can carry hosts, URLs and credentials, so the
 *  third-party message is dropped. */
export class BackupStageError extends Error {
  readonly stage: BackupStage;
  readonly code: BackupErrorCode;
  readonly errorName: string;
  readonly organizationId: OrganizationId;
  readonly failureCause: JobFailureCause | undefined;

  constructor(
    stage: BackupStage,
    cause: unknown,
    organizationId: OrganizationId,
  ) {
    super(`Backup ${stage} failed`);
    this.name = "BackupStageError";
    this.stage = stage;
    this.code = BACKUP_ERROR_CODES[stage];
    this.errorName = clampErrorName(cause);
    this.organizationId = organizationId;
    this.failureCause = jobFailureCauseOf(cause);
  }
}

function clampErrorName(cause: unknown): string {
  const name = cause instanceof Error ? cause.name : typeof cause;
  return ERROR_NAME_PATTERN.test(name) ? name : UNKNOWN_ERROR_NAME;
}

/** Exports every `designs` row of one organization to a timestamped ndjson file under that organization's folder in
 *  Blob, then rotates that folder's old backups. Rotation runs only after a successful export, so a failed backup never
 *  leaves fewer recovery points. Never throws: problems are returned and logged, so this never blocks the request path
 *  that calls it. */
export async function backupDesigns(
  deps: BackupDesignsDeps,
): Promise<OrganizationBackupResult> {
  const now = deps.now ?? new Date();
  const { organizationId } = deps;
  const prefix = organizationBackupPrefix(organizationId);

  const place: BackupPlace = { organizationId, prefix, now };

  const exportOutcome = await tryExportDesigns(
    deps.rowSource,
    deps.blobClient,
    place,
  );
  if (!exportOutcome.ok) {
    return {
      organizationId,
      status: "export-failed",
      deletedPathnames: [],
      errorCode: exportOutcome.errorCode,
      ...failureCausePart(exportOutcome.failureCause),
    };
  }

  const rotationOutcome = await tryRotateOldBackups(deps.blobClient, place);
  return {
    organizationId,
    status: rotationOutcome.errorCode ? "rotation-failed" : "ok",
    backupPathname: exportOutcome.pathname,
    rowCount: exportOutcome.rowCount,
    deletedPathnames: rotationOutcome.deletedPathnames,
    ...(rotationOutcome.errorCode
      ? { errorCode: rotationOutcome.errorCode }
      : {}),
  };
}

/** The trailing slash is load-bearing: without it organization 2's prefix would also match 20 and 202. */
function organizationBackupPrefix(organizationId: OrganizationId): string {
  return `${ORGANIZATIONS_BACKUP_ROOT}${String(organizationId)}/${DESIGNS_BACKUP_SEGMENT}`;
}

/** Whose backup it is, where it goes and what it is measured against: the folder it lives in and the run's clock. */
interface BackupPlace {
  readonly organizationId: OrganizationId;
  readonly prefix: string;
  readonly now: Date;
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

async function tryExportDesigns(
  rowSource: DesignRowSource,
  blobClient: BackupBlobClient,
  { organizationId, prefix, now }: BackupPlace,
): Promise<ExportOutcome> {
  const ndjson = streamRowsAsNdjson(rowSource);
  try {
    const pathname = buildBackupPathname(prefix, now);
    await blobClient.upload(pathname, ndjson.body);
    const rowCount = ndjson.writtenRowCount();
    // An upload that resolves is not a finished export: a consumer can stop reading and still resolve
    // (multipart committing the parts it has), committing a short file under a name that claims the whole table.
    if (!ndjson.isWalkComplete()) {
      await discardTruncatedBackup(blobClient, organizationId, pathname);
      throw new IncompleteBackupWalkError(rowCount);
    }
    return { ok: true, pathname, rowCount };
  } catch (error) {
    // The storage client may wrap what its stream raised, so the walk's own failure is what names the cause.
    const failure = ndjson.readFailure() ?? error;
    return {
      ok: false,
      errorCode: reportStageFailure("export", failure, organizationId),
      failureCause: jobFailureCauseOf(failure),
    };
  }
}

/**
 * Removes a partial upload before reporting the export failed. Rotation is skipped on failure, so the short
 * file would survive as the newest export, which the restore runbook tells the operator to pick, and it
 * parses as valid ndjson. Best effort in its own try: the truncation, not the cleanup, stays the reported cause.
 */
async function discardTruncatedBackup(
  blobClient: BackupBlobClient,
  organizationId: OrganizationId,
  pathname: string,
): Promise<void> {
  try {
    await blobClient.delete([pathname]);
  } catch (error) {
    logBackupFailure(new BackupStageError("cleanup", error, organizationId));
  }
}

async function tryRotateOldBackups(
  blobClient: BackupBlobClient,
  place: BackupPlace,
): Promise<{
  deletedPathnames: string[];
  errorCode?: PublishedBackupErrorCode;
}> {
  try {
    const deletedPathnames = await rotateOldBackups(blobClient, place);
    return { deletedPathnames };
  } catch (error) {
    return {
      deletedPathnames: [],
      errorCode: reportStageFailure("rotation", error, place.organizationId),
    };
  }
}

interface NdjsonExport {
  readonly body: ReadableStream<Uint8Array>;
  /** Meaningful only once the stream has been fully consumed, which an awaited upload guarantees. */
  writtenRowCount(): number;
  /** True only once a short or empty page proved the walk reached the end of the table. A consumer
   *  that stops early, or a page that failed, leaves this false. */
  isWalkComplete(): boolean;
  /** What a page read raised, if one did. */
  readFailure(): unknown;
}

/**
 * The export as a stream of ndjson bytes pulled one bounded page at a time: `pull` runs only once the consumer
 * has taken what was enqueued, so the upload's pace sets the read pace and memory stays at one page.
 */
function streamRowsAsNdjson(rowSource: DesignRowSource): NdjsonExport {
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
    // Defensive and near-unreachable: a cancelling consumer has almost always left `hasReachedEndOfTable`
    // false. This covers a cancel arriving while `pull` awaits the final empty page.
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

/** A keyset walk over `designs`, resuming from the last id of the previous page. Returns an empty
 *  page once, and every time after, when the table is exhausted. */
function createPageReader(
  rowSource: DesignRowSource,
): () => Promise<DesignBackupRow[]> {
  let afterId: string | undefined;
  let isExhausted = false;

  return async () => {
    if (isExhausted) return [];
    const page = await rowSource.fetchDesignPage(buildPageQuery(afterId));
    isExhausted = page.length < BACKUP_PAGE_SIZE;
    afterId = page.at(-1)?.id ?? afterId;
    return page;
  };
}

function buildPageQuery(afterId: string | undefined): DesignRowPageQuery {
  return afterId === undefined
    ? { pageSize: BACKUP_PAGE_SIZE }
    : { afterId, pageSize: BACKUP_PAGE_SIZE };
}

/** One JSON object per line, newline-terminated (ndjson), so a restore can read the file a chunk at a time. */
function toNdjson(rows: readonly DesignBackupRow[]): string {
  return rows.map((row) => `${JSON.stringify(row)}\n`).join("");
}

/**
 * A pathname unique to this invocation, sorting by timestamp first. `addRandomSuffix` is off, so two runs in
 * the same millisecond would share a path and one run's truncation cleanup would delete the other's possibly
 * complete blob. The suffix follows a fixed-width ISO timestamp, so listings still order by upload time and
 * the runbook's "pick the newest export" rule holds.
 */
function buildBackupPathname(prefix: string, now: Date): string {
  const invocationSuffix = randomUUID().slice(0, INVOCATION_SUFFIX_LENGTH);
  return `${prefix}${now.toISOString()}-${invocationSuffix}.ndjson`;
}

/**
 * Deletes every backup past `BACKUP_RETENTION_DAYS`, plus any beyond `MAX_RETAINED_BACKUPS` among the
 * survivors. The surplus is taken only from non-expired blobs, so a blob caught by both rules is deleted once. Only
 * pathnames under this organization's own prefix are ever deleted, even if the listing returned others
 * (`backup-presets.ts` does the same).
 */
async function rotateOldBackups(
  blobClient: BackupBlobClient,
  { prefix, now }: BackupPlace,
): Promise<string[]> {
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

/** Newest first, so the survivors are the most recent `MAX_RETAINED_BACKUPS`. Ordered by `uploadedAt`, not
 *  pathname: the pathname's timestamp is the caller-suppliable `now`, so only the store's own arrival time is
 *  trustworthy for deciding what to destroy. */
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

/** Generic in the stage so each call site gets that stage's literal code, which is what lets
 *  `PublishedBackupErrorCode` exclude the cleanup code without a cast. */
function reportStageFailure<Stage extends BackupStage>(
  stage: Stage,
  cause: unknown,
  organizationId: OrganizationId,
): (typeof BACKUP_ERROR_CODES)[Stage] {
  logBackupFailure(new BackupStageError(stage, cause, organizationId));
  return BACKUP_ERROR_CODES[stage];
}

// A redacted structured event, never the error itself: a raw driver or storage object can carry a connection
// string or request URL. Serialised by hand because the repo has no logging convention yet.
function logBackupFailure(failure: BackupStageError): void {
  writeBackupLine({
    stage: failure.stage,
    code: failure.code,
    errorName: failure.errorName,
    organizationId: failure.organizationId,
    ...failureCausePart(failure.failureCause),
  });
}

/** A stage's own failure line: it names its organization, and a call that names none does not compile. */
export interface BackupFailureLine extends LineOrganization {
  readonly stage: BackupStage;
  readonly code: BackupErrorCode;
  readonly errorName: string;
  readonly failureCause?: JobFailureCause;
}

function writeBackupLine(line: BackupFailureLine): void {
  console.error(JSON.stringify({ operation: "backup", ...line }));
}

/** The predicate of the run, named: every organization, whatever its kind or status, since a suspended organization's
 *  designs still need a recovery point (ADR 0197 decision 6). Not an omitted filter and not an empty list. */
const EVERY_ORGANIZATION: OrganizationFilter = {
  kinds: EVERY,
  statuses: EVERY,
};

/** What a run is handed: who to export, the row source of each, the store, the server's clock and where its lines go.
 *  The organizations are listed here and never taken from a request: a cron's host is the deployment's. */
export interface BackupEveryOrganizationRequest {
  readonly directory: Pick<OrganizationDirectory, "listOrganizations">;
  readonly rowSourceOf: (organization: OrganizationId) => DesignRowSource;
  readonly blobClient: BackupBlobClient;
  readonly now: Date;
  readonly report: (line: BackupRunLine) => void;
}

/** The lines a run writes beside each stage's own failure line: no organization could be named, or the legacy step
 *  failed. A fixed event and a fixed cause, never an exception's message. Neither belongs to one listed organization,
 *  so each carries `UNRESOLVED_ORGANIZATION`. */
export type BackupRunLine = LineOrganization &
  (
    | ({
        readonly event: "designs-backup-organizations-unavailable";
        readonly cause: "none-listed" | "list-failed";
      } & DirectoryFailureFields)
    | { readonly event: "designs-backup-legacy-rotation-failed" }
  );

/** The run's answer: `ok` only when at least one organization was listed and every one was exported and rotated, and
 *  the legacy step did not fail. `errorCode` is a stable code, never a message. */
export interface EveryOrganizationBackupOutcome {
  readonly status: BackupStatus;
  readonly errorCode?: PublishedBackupErrorCode;
  readonly organizations: readonly OrganizationBackupResult[];
  readonly legacyDeletedPathnames: readonly string[];
}

/**
 * Runs `backupDesigns` once for each organization, whatever its kind or status, each with its own row source and under
 * its own folder. One organization's failure does not skip the rest; it makes the run `export-failed`. A run that lists
 * no organization, or cannot list them, has exported nothing and so answers `export-failed`, never `ok`. After the
 * exports, once per run, flat files of before M18 older than `BACKUP_RETENTION_DAYS` are removed (R9): the step runs only
 * when organizations were listed and none of their exports failed, so a failing export never leaves fewer recovery
 * points; its own failure is `rotation-failed`, never an export failure.
 */
export async function backupEveryOrganization(
  request: BackupEveryOrganizationRequest,
): Promise<EveryOrganizationBackupOutcome> {
  const listed = await listedOrganizations(request);
  const organizations: OrganizationBackupResult[] = [];
  for (const { id } of listed) {
    organizations.push(await backupOrganization(request, id));
  }
  const legacy = canRotateLegacyBackups(organizations)
    ? await removeExpiredLegacyBackups(request)
    : NO_LEGACY_ROTATION;
  return outcomeOf(organizations, legacy);
}

function canRotateLegacyBackups(
  organizations: readonly OrganizationBackupResult[],
): boolean {
  return (
    organizations.length > 0 &&
    organizations.every(({ status }) => status !== "export-failed")
  );
}

async function listedOrganizations({
  directory,
  report,
}: BackupEveryOrganizationRequest): Promise<readonly { id: OrganizationId }[]> {
  try {
    const listed = await directory.listOrganizations(EVERY_ORGANIZATION);
    if (listed.length === 0) {
      report({
        event: "designs-backup-organizations-unavailable",
        organizationId: UNRESOLVED_ORGANIZATION,
        cause: "none-listed",
      });
    }
    return listed;
  } catch (failure) {
    report({
      event: "designs-backup-organizations-unavailable",
      organizationId: UNRESOLVED_ORGANIZATION,
      cause: "list-failed",
      ...directoryFailureFieldsOf(failure),
    });
    return [];
  }
}

async function backupOrganization(
  { rowSourceOf, blobClient, now }: BackupEveryOrganizationRequest,
  organizationId: OrganizationId,
): Promise<OrganizationBackupResult> {
  try {
    return await backupDesigns({
      organizationId,
      rowSource: lazyRowSourceOf(rowSourceOf, organizationId),
      blobClient,
      now,
    });
  } catch (error) {
    return {
      organizationId,
      status: "export-failed",
      deletedPathnames: [],
      errorCode: reportStageFailure("export", error, organizationId),
      ...failureCausePart(jobFailureCauseOf(error)),
    };
  }
}

/** The source is asked for inside the first page read, so a source that cannot be made (no `DATABASE_URL`) fails that
 *  organization's export and nothing else. */
function lazyRowSourceOf(
  rowSourceOf: BackupEveryOrganizationRequest["rowSourceOf"],
  organizationId: OrganizationId,
): DesignRowSource {
  return {
    fetchDesignPage: async (query) =>
      await rowSourceOf(organizationId).fetchDesignPage(query),
  };
}

interface LegacyRotation {
  readonly deletedPathnames: readonly string[];
  readonly hasFailed: boolean;
}

const NO_LEGACY_ROTATION: LegacyRotation = {
  deletedPathnames: [],
  hasFailed: false,
};

async function removeExpiredLegacyBackups({
  blobClient,
  now,
  report,
}: BackupEveryOrganizationRequest): Promise<LegacyRotation> {
  try {
    const listed = await blobClient.list(LEGACY_BACKUP_ROOT);
    const flat = listed.filter((blob) =>
      LEGACY_BACKUP_PATHNAME.test(blob.pathname),
    );
    const deletedPathnames = [...expiredBackups(flat, now)].map(
      (blob) => blob.pathname,
    );
    await blobClient.delete(deletedPathnames);
    return { deletedPathnames, hasFailed: false };
  } catch {
    report({
      event: "designs-backup-legacy-rotation-failed",
      organizationId: UNRESOLVED_ORGANIZATION,
    });
    return { deletedPathnames: [], hasFailed: true };
  }
}

function outcomeOf(
  organizations: readonly OrganizationBackupResult[],
  legacy: LegacyRotation,
): EveryOrganizationBackupOutcome {
  const base = {
    organizations,
    legacyDeletedPathnames: legacy.deletedPathnames,
  };
  if (
    organizations.length === 0 ||
    organizations.some(({ status }) => status === "export-failed")
  ) {
    return {
      ...base,
      status: "export-failed",
      errorCode: BACKUP_ERROR_CODES.export,
    };
  }
  if (
    legacy.hasFailed ||
    organizations.some(({ status }) => status === "rotation-failed")
  ) {
    return {
      ...base,
      status: "rotation-failed",
      errorCode: BACKUP_ERROR_CODES.rotation,
    };
  }
  return { ...base, status: "ok" };
}

/** Wires the production dependencies and runs a backup of every organization. The route handler calls only this. */
export async function runDesignsBackup(
  now?: Date,
): Promise<EveryOrganizationBackupOutcome> {
  return backupEveryOrganization({
    directory: {
      listOrganizations: (filter) =>
        getOrganizationDirectory().listOrganizations(filter),
    },
    rowSourceOf: (organization) =>
      createNeonDesignRowSource(openJobScopedExecutor(organization)),
    blobClient: createVercelBlobClient(),
    now: now ?? new Date(),
    report: writeRunLine,
  });
}

// A redacted structured event, as `logBackupFailure` writes. A diagnostic that can fail must not replace what it
// reports, so a transport that throws is silent.
function writeRunLine(line: BackupRunLine): void {
  try {
    console.error(JSON.stringify({ operation: "backup", ...line }));
  } catch {
    // Nothing is left to report a failed report with.
  }
}

function createVercelBlobClient(): BackupBlobClient {
  return {
    async upload(pathname, body) {
      await put(pathname, body, {
        access: "private",
        addRandomSuffix: false,
        contentType: "application/x-ndjson",
        // Fixed-size parts, so the upload consumes the stream incrementally instead of buffering
        // the whole export to learn its length.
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
