import "server-only";

import { randomUUID } from "node:crypto";

import {
  EVERY,
  createNeonPriceDashboardRowSource,
  jobFailureCauseOf,
  openJobScopedExecutor,
} from "@lemnaria/persistence";
import type {
  AvailabilityChangeBackupRow,
  JobFailureCause,
  OrganizationDirectory,
  OrganizationFilter,
  OrganizationId,
  PriceBookVersionBackupRow,
  PriceDashboardRowSource,
  TranslationVersionBackupRow,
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

/**
 * The price dashboard's export: a third, separately scoped export beside
 * `backup-designs.ts` and `backup-presets.ts` (ADR 0012: another table is "a second, separately-scoped export", never a
 * broader query). It is a parallel module on purpose, so `backup-designs.ts`, which guards the customers' designs, is
 * not touched. `backup-presets.ts` says the exports are to be consolidated into one engine when a third is added; this
 * is that third, and the consolidation is owed to a wave that may edit both.
 *
 * One file holds seven tables, one tagged record per line (`{"table":…,"row":{…}}`), in this order:
 * `price_book_versions`, `catalogue_availability_changes`, `catalogue_availability_head`, `kitchen_defaults`,
 * `translation_draft`, `translation_versions` (the translations' draft and every published version; no sixth cron),
 * `organization_settings` (the organization's one settings row, M23 W2 S8; last, and read after every other table).
 * Each row carries `organization_id` as text, read from the database (`price-dashboard-row-statements.ts`) and not
 * stamped here, so a restore can compare the file's rows with the folder they sat in and refuse a file where the two
 * disagree (ADR 0012 amendment).
 *
 * **The head is read after the log walk, never before.** A publish moves the head and appends log rows between two reads
 * of this export. Read first, the head could sit below the largest revision the log then carries, and a restore would
 * bring back a head the next write collides with on the log's primary key. Read after, the head is at or above every
 * logged revision, and a head ahead of the log is a state the database already allows (a publish that creates nothing
 * moves the head with no log row). `kitchen_defaults` follows for the same reason: nothing it holds depends on the log.
 *
 * **The translation draft is read before the translation versions.** A translation publish inserts a version and empties
 * the draft in one transaction. Read in that order, an export taken across a publish holds the draft **with** the changes
 * and the version that took them (a restore then shows the changes pending again, which a publish makes a no-op); read the
 * other way it could hold the emptied draft without the version, and the changes would be lost.
 *
 * **The translation cross-check** runs in the same job and reports apart from the export: the
 * result carries `translationAuditCode` when a version after the first has no `translation-published` audit row with its
 * own sequence number and an equal change count, or when the check itself could not run. It never changes `status`, so the
 * route's HTTP answer is the export's.
 *
 * **One export per manufacturer (ADR 0197 decision 11).** The job lists the manufacturers from the directory it is handed
 * and never resolves an organization from a host: a cron's host is the deployment's. Each organization is its own unit of
 * work: its row source is made inside the unit (so one that cannot be made fails that organization alone), its file goes
 * under `backups/organizations/<id>/price-dashboard/`, and its rotation lists and deletes only under that prefix. The
 * trailing slash is load-bearing: `list({ prefix })` is a string-prefix match, so the slash keeps organization 3 from
 * matching `…/30/`, and the `backups/organizations/` root can never match a `backups/designs/` or `backups/presets/`
 * object, nor the root-level `backups/price-dashboard/` files older code wrote, which no M18 code rotates or deletes.
 * One organization's failure never skips the next, and the run answers `export-failed` when any one failed. The Blob
 * calls name no token, so they use the project's one store like the other two: no new store or variable is needed.
 */
function priceDashboardPrefixOf(organization: OrganizationId): string {
  return `backups/organizations/${String(organization)}/price-dashboard/`;
}

/** Every manufacturer, whatever its status: a suspended manufacturer's history still needs a recovery point (§5.7). */
const EVERY_MANUFACTURER: OrganizationFilter = {
  kinds: ["manufacturer"],
  statuses: EVERY,
};

/** Same age rule as the designs export (`BACKUP_RETENTION_DAYS` in `backup-designs.ts`), restated rather than shared. */
const BACKUP_RETENTION_DAYS = 14;

/** A ceiling on file count, not a second retention policy: age wins whenever they disagree. See `backup-designs.ts`. */
const MAX_RETAINED_BACKUPS = 30;

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Versions held in memory at once. Migration `0023` bounds `book` and `change_summary` at 4 MiB of `jsonb` text each, so
 * a worst-case row is 8 MiB and a page of 2 is 16 MiB, well inside the driver's response limit even after the
 * stringify and encode copies. The designs export's 200 would be gigabytes in the worst case. Versions are published by
 * hand, so there are few, and a small page costs few extra round trips.
 */
export const VERSION_BACKUP_PAGE_SIZE = 2;

/** A log row is a few hundred bytes (ids, a flag, two timestamps), so a large page is cheap. */
export const AVAILABILITY_CHANGE_BACKUP_PAGE_SIZE = 500;

const INVOCATION_SUFFIX_LENGTH = 8;

/** The one structured line a failure writes, labelled apart from the other exports. Never the error itself: a driver or
 *  storage object can carry a connection string or request URL. */
const LOG_OPERATION = "backup-price-dashboard";

const ERROR_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9]{0,63}$/;
const UNKNOWN_ERROR_NAME = "UnknownError";

const EXPORT_FAILED = "BACKUP_EXPORT_FAILED";
const ROTATION_FAILED = "BACKUP_ROTATION_FAILED";

export type {
  BackupBlobClient,
  BackupBlobInfo,
  BackupResult,
  BackupStatus,
  PriceDashboardRowSource,
};

/** The seven tables of the export, each with no record counted yet; its keys are the tables, in the file's order. */
const NO_RECORDS_BY_TABLE = {
  price_book_versions: 0,
  catalogue_availability_changes: 0,
  catalogue_availability_head: 0,
  kitchen_defaults: 0,
  translation_draft: 0,
  translation_versions: 0,
  organization_settings: 0,
};

export type PriceDashboardTable = keyof typeof NO_RECORDS_BY_TABLE;

/** How many records of each table a file holds. */
export type RowCountByTable = Readonly<Record<PriceDashboardTable, number>>;

/** A version after the first has no audit row that accounts for it: the stored texts did not go live by a publish. */
export const TRANSLATION_AUDIT_MISMATCH = "TRANSLATION_AUDIT_MISMATCH";
/** The cross-check could not run. Not a clean bill: the next run may. */
export const TRANSLATION_AUDIT_CHECK_FAILED = "TRANSLATION_AUDIT_CHECK_FAILED";

export type TranslationAuditCode =
  | typeof TRANSLATION_AUDIT_MISMATCH
  | typeof TRANSLATION_AUDIT_CHECK_FAILED;

/** The export's answer, and the cross-check's beside it, present only when the check found something. */
export interface PriceDashboardBackupResult extends BackupResult {
  translationAuditCode?: TranslationAuditCode;
  /** Present with `rowCount` on a written export: each table's own count, so a table dropped from the file and another
   *  doubled cannot hide behind a right total. */
  rowCountByTable?: RowCountByTable;
}

/** What one organization's backup is handed: whose it is, that organization's own rows and the shared Blob store. */
export interface BackupPriceDashboardDeps {
  organization: OrganizationId;
  rowSource: PriceDashboardRowSource;
  blobClient: BackupBlobClient;
  now?: Date;
}

/** What a run is handed: who to back up, how to read each one's rows, and where the files go. */
export interface BackupEveryManufacturerDeps {
  directory: Pick<OrganizationDirectory, "listOrganizations">;
  /** Called inside each organization's own unit of work, so a source that cannot be made fails that organization. */
  rowSourceOf: (organization: OrganizationId) => PriceDashboardRowSource;
  blobClient: BackupBlobClient;
  now?: Date;
}

export interface OrganizationBackupResult extends PriceDashboardBackupResult {
  organizationId: OrganizationId;
}

/** The run's answer: `export-failed` when no organization was listed or any one's export failed, then `rotation-failed`
 *  when any one's rotation failed, else `ok`. `organizations` lists every one that was attempted, in id order. */
export interface PriceDashboardBackupRun {
  status: BackupStatus;
  errorCode?: PublishedBackupErrorCode;
  organizations: OrganizationBackupResult[];
}

interface TaggedRecord {
  readonly table: PriceDashboardTable;
  readonly row: unknown;
}

/** The upload resolved while the walk had not read all seven tables: a short file named as a whole one would lose
 *  history silently on restore. */
class IncompletePriceDashboardBackupWalkError extends Error {
  constructor(recordsWritten: number) {
    super(
      `Price dashboard backup upload finished after ${String(recordsWritten)} records without reading every table`,
    );
    this.name = "IncompletePriceDashboardBackupWalkError";
  }
}

/** Exports one organization's seven tables to a timestamped ndjson file in Blob, then rotates out its old exports.
 *  Rotation runs only after a successful export, so a failed backup never leaves fewer recovery points. Never throws: problems are returned and
 *  logged. `rowCount` is the number of records in the file, across the seven tables. The translation cross-check runs
 *  either way and is reported apart (`translationAuditCode`). */
export async function backupPriceDashboard(
  deps: BackupPriceDashboardDeps,
): Promise<PriceDashboardBackupResult> {
  const now = deps.now ?? new Date();
  const place: BackupPlace = {
    organization: deps.organization,
    prefix: priceDashboardPrefixOf(deps.organization),
    now,
  };

  const auditCode = await tryCrossCheckTranslations(deps.rowSource, place);
  const exportOutcome = await tryExport(deps.rowSource, deps.blobClient, place);
  if (!exportOutcome.ok) {
    return {
      status: "export-failed",
      deletedPathnames: [],
      errorCode: exportOutcome.errorCode,
      ...failureCausePart(exportOutcome.failureCause),
      ...translationAuditPart(auditCode),
    };
  }

  const rotationOutcome = await tryRotateOldBackups(deps.blobClient, place);
  return {
    status: rotationOutcome.errorCode ? "rotation-failed" : "ok",
    backupPathname: exportOutcome.pathname,
    rowCount: exportOutcome.rowCount,
    rowCountByTable: exportOutcome.rowCountByTable,
    deletedPathnames: rotationOutcome.deletedPathnames,
    ...(rotationOutcome.errorCode
      ? { errorCode: rotationOutcome.errorCode }
      : {}),
    ...translationAuditPart(auditCode),
  };
}

function failureCausePart(cause: JobFailureCause | undefined): {
  failureCause?: JobFailureCause;
} {
  return cause === undefined ? {} : { failureCause: cause };
}

function translationAuditPart(code: TranslationAuditCode | undefined): {
  translationAuditCode?: TranslationAuditCode;
} {
  return code === undefined ? {} : { translationAuditCode: code };
}

/**
 * Whether every translation version after the first has the audit row a publish writes (version 1, seeded by the
 * migration, is exempt in the query). A mismatch is logged as its code and a count, never a text.
 */
async function tryCrossCheckTranslations(
  rowSource: PriceDashboardRowSource,
  { organization }: BackupPlace,
): Promise<TranslationAuditCode | undefined> {
  try {
    const unaudited = await rowSource.findUnauditedTranslationVersions();
    if (unaudited.length === 0) return undefined;
    logTranslationMismatch(organization, unaudited.length);
    return TRANSLATION_AUDIT_MISMATCH;
  } catch (error) {
    logFailure("translation-audit", error, organization);
    return TRANSLATION_AUDIT_CHECK_FAILED;
  }
}

type ExportOutcome =
  | {
      ok: true;
      pathname: string;
      rowCount: number;
      rowCountByTable: RowCountByTable;
    }
  | {
      ok: false;
      errorCode: PublishedBackupErrorCode;
      failureCause: JobFailureCause | undefined;
    };

/** Whose files they are, where they go and the clock their names and ages are read from. */
interface BackupPlace {
  readonly organization: OrganizationId;
  readonly prefix: string;
  readonly now: Date;
}

async function tryExport(
  rowSource: PriceDashboardRowSource,
  blobClient: BackupBlobClient,
  place: BackupPlace,
): Promise<ExportOutcome> {
  const ndjson = streamRecordsAsNdjson(rowSource);
  try {
    const pathname = buildBackupPathname(place);
    await blobClient.upload(pathname, ndjson.body);
    const rowCount = ndjson.writtenRecordCount();
    if (!ndjson.isWalkComplete()) {
      await discardTruncatedBackup(blobClient, place.organization, pathname);
      throw new IncompletePriceDashboardBackupWalkError(rowCount);
    }
    return {
      ok: true,
      pathname,
      rowCount,
      rowCountByTable: ndjson.writtenRecordCountByTable(),
    };
  } catch (error) {
    // The storage client may wrap what its stream raised, so the walk's own failure is what names the cause.
    const failure = ndjson.readFailure() ?? error;
    logFailure("export", failure, place.organization);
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
  organization: OrganizationId,
  pathname: string,
): Promise<void> {
  try {
    await blobClient.delete([pathname]);
  } catch (error) {
    logFailure("cleanup", error, organization);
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
    return { deletedPathnames: await rotateOldBackups(blobClient, place) };
  } catch (error) {
    logFailure("rotation", error, place.organization);
    return { deletedPathnames: [], errorCode: ROTATION_FAILED };
  }
}

interface NdjsonExport {
  readonly body: ReadableStream<Uint8Array>;
  /** Meaningful only once the stream has been fully consumed, which an awaited upload guarantees. */
  writtenRecordCount(): number;
  writtenRecordCountByTable(): RowCountByTable;
  /** What a table read raised, if one did. */
  readFailure(): unknown;
  /** True only once the walk ran to its last table. A consumer that stops early, or a read that failed, leaves this
   *  false. The body is never empty, since each singleton table always yields its one record or throws. */
  isWalkComplete(): boolean;
}

/** The export as ndjson bytes pulled one bounded chunk at a time, so the upload's pace sets the read pace. */
function streamRecordsAsNdjson(
  rowSource: PriceDashboardRowSource,
): NdjsonExport {
  const chunks = walkTables(rowSource);
  const encoder = new TextEncoder();
  const writtenByTable = { ...NO_RECORDS_BY_TABLE };
  let writtenRecordCount = 0;
  let hasReachedEnd = false;
  let readFailure: unknown;

  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await chunks.next().catch((error: unknown) => {
        readFailure = error;
        throw error;
      });
      if (next.done) {
        hasReachedEnd = true;
        controller.close();
        return;
      }
      writtenRecordCount += next.value.length;
      for (const { table } of next.value) writtenByTable[table] += 1;
      controller.enqueue(encoder.encode(toNdjson(next.value)));
    },
    async cancel() {
      await chunks.return(undefined);
    },
  });

  return {
    body,
    writtenRecordCount: () => writtenRecordCount,
    writtenRecordCountByTable: () => ({ ...writtenByTable }),
    readFailure: () => readFailure,
    isWalkComplete: () => hasReachedEnd,
  };
}

/** Every record of the seven tables, one bounded chunk at a time, in the order the module comment fixes. */
async function* walkTables(
  rowSource: PriceDashboardRowSource,
): AsyncGenerator<TaggedRecord[], void, undefined> {
  yield* walkKeyset<PriceBookVersionBackupRow>(
    "price_book_versions",
    VERSION_BACKUP_PAGE_SIZE,
    (rows) => rows.at(-1)?.sequence_number,
    (after, pageSize) =>
      rowSource.fetchVersionPage(
        after === undefined
          ? { pageSize }
          : { afterSequenceNumber: after, pageSize },
      ),
  );
  yield* walkKeyset<AvailabilityChangeBackupRow>(
    "catalogue_availability_changes",
    AVAILABILITY_CHANGE_BACKUP_PAGE_SIZE,
    (rows) => rows.at(-1)?.revision,
    (after, pageSize) =>
      rowSource.fetchAvailabilityChangePage(
        after === undefined ? { pageSize } : { afterRevision: after, pageSize },
      ),
  );
  yield [
    {
      table: "catalogue_availability_head",
      row: await rowSource.fetchAvailabilityHead(),
    },
  ];
  yield [
    { table: "kitchen_defaults", row: await rowSource.fetchKitchenDefaults() },
  ];
  yield [
    {
      table: "translation_draft",
      row: await rowSource.fetchTranslationDraft(),
    },
  ];
  yield* walkKeyset<TranslationVersionBackupRow>(
    "translation_versions",
    VERSION_BACKUP_PAGE_SIZE,
    (rows) => rows.at(-1)?.sequence_number,
    (after, pageSize) =>
      rowSource.fetchTranslationVersionPage(
        after === undefined
          ? { pageSize }
          : { afterSequenceNumber: after, pageSize },
      ),
  );
  yield [
    {
      table: "organization_settings",
      row: await rowSource.fetchOrganizationSettings(),
    },
  ];
}

/** A keyset walk resuming from the last key of the previous page; a page shorter than `pageSize` is the end. */
async function* walkKeyset<Row>(
  table: PriceDashboardTable,
  pageSize: number,
  lastKeyOf: (rows: readonly Row[]) => string | undefined,
  fetchPage: (after: string | undefined, pageSize: number) => Promise<Row[]>,
): AsyncGenerator<TaggedRecord[], void, undefined> {
  let after: string | undefined;
  for (;;) {
    const page = await fetchPage(after, pageSize);
    if (page.length > 0) {
      yield page.map((row) => ({ table, row }));
    }
    if (page.length < pageSize) return;
    after = lastKeyOf(page);
  }
}

/** One JSON object per line, newline-terminated, so a restore can read the file a chunk at a time. */
function toNdjson(records: readonly TaggedRecord[]): string {
  return records.map((record) => `${JSON.stringify(record)}\n`).join("");
}

/** A pathname unique to this invocation, sorting by a fixed-width ISO timestamp first (see `backup-designs.ts`). */
function buildBackupPathname({ prefix, now }: BackupPlace): string {
  const invocationSuffix = randomUUID().slice(0, INVOCATION_SUFFIX_LENGTH);
  return `${prefix}${now.toISOString()}-${invocationSuffix}.ndjson`;
}

/**
 * Deletes every export past `BACKUP_RETENTION_DAYS`, plus any beyond `MAX_RETAINED_BACKUPS` among the survivors. Only
 * pathnames under this organization's own prefix are ever deleted, even if the listing returned others.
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

/**
 * Every line this job writes, as a type: each names its organization, and a call that names none does not compile. The
 * one line written before an organization is known, the listing's, carries `UNRESOLVED_ORGANIZATION`.
 */
export type PriceDashboardBackupLine = LineOrganization &
  (
    | {
        readonly stage: "translation-audit";
        readonly code: typeof TRANSLATION_AUDIT_MISMATCH;
        readonly mismatchedVersions: number;
      }
    | {
        readonly stage: "export" | "rotation" | "cleanup" | "translation-audit";
        readonly errorName: string;
        readonly failureCause?: JobFailureCause;
      }
    | {
        readonly stage: "organization";
        readonly status: BackupStatus;
        readonly translationAuditCode?: TranslationAuditCode;
      }
    | ({
        readonly stage: "organizations";
        readonly cause: "none-listed" | "list-failed";
      } & DirectoryFailureFields)
  );

function writeBackupLine(line: PriceDashboardBackupLine): void {
  console.error(JSON.stringify({ operation: LOG_OPERATION, ...line }));
}

function logTranslationMismatch(
  organization: OrganizationId,
  mismatchedVersions: number,
): void {
  writeBackupLine({
    stage: "translation-audit",
    code: TRANSLATION_AUDIT_MISMATCH,
    organizationId: organization,
    mismatchedVersions,
  });
}

function logFailure(
  stage: "export" | "rotation" | "cleanup" | "translation-audit",
  cause: unknown,
  organization: OrganizationId,
): void {
  writeBackupLine({
    stage,
    errorName: clampErrorName(cause),
    organizationId: organization,
    ...failureCausePart(jobFailureCauseOf(cause)),
  });
}

/**
 * Backs up every manufacturer's price dashboard, one organization after another in id order, each as its own unit of
 * work. The directory is asked for every manufacturer whatever its status; a listing that fails or names none is
 * `export-failed`, since nothing was backed up. One organization's failure is reported by its id and does not skip the
 * rest. Never throws.
 */
export async function backupPriceDashboardOfEveryManufacturer(
  deps: BackupEveryManufacturerDeps,
): Promise<PriceDashboardBackupRun> {
  const now = deps.now ?? new Date();
  const organizations: OrganizationBackupResult[] = [];
  for (const organization of await listedManufacturerIds(deps.directory)) {
    const outcome = await backupOneManufacturer(deps, organization, now);
    logOrganizationOutcome(outcome);
    organizations.push(outcome);
  }
  return runOutcomeOf(organizations);
}

async function listedManufacturerIds(
  directory: BackupEveryManufacturerDeps["directory"],
): Promise<OrganizationId[]> {
  try {
    const listed = await directory.listOrganizations(EVERY_MANUFACTURER);
    if (listed.length === 0) logOrganizationsUnavailable("none-listed");
    return listed.map(({ id }) => id).sort((left, right) => left - right);
  } catch (failure) {
    logOrganizationsUnavailable(
      "list-failed",
      directoryFailureFieldsOf(failure),
    );
    return [];
  }
}

/** One organization's unit of work: its row source is made here, so one that cannot be made fails this organization
 *  alone, and the cross-check it could not run is reported as not run, never as clean. */
async function backupOneManufacturer(
  deps: BackupEveryManufacturerDeps,
  organization: OrganizationId,
  now: Date,
): Promise<OrganizationBackupResult> {
  try {
    const result = await backupPriceDashboard({
      organization,
      rowSource: deps.rowSourceOf(organization),
      blobClient: deps.blobClient,
      now,
    });
    return { organizationId: organization, ...result };
  } catch (error) {
    logFailure("export", error, organization);
    return {
      organizationId: organization,
      status: "export-failed",
      deletedPathnames: [],
      errorCode: EXPORT_FAILED,
      ...failureCausePart(jobFailureCauseOf(error)),
      translationAuditCode: TRANSLATION_AUDIT_CHECK_FAILED,
    };
  }
}

function runOutcomeOf(
  organizations: OrganizationBackupResult[],
): PriceDashboardBackupRun {
  const hasFailedExport =
    organizations.length === 0 ||
    organizations.some(({ status }) => status === "export-failed");
  if (hasFailedExport) {
    return { status: "export-failed", errorCode: EXPORT_FAILED, organizations };
  }
  const hasFailedRotation = organizations.some(
    ({ status }) => status === "rotation-failed",
  );
  return {
    status: hasFailedRotation ? "rotation-failed" : "ok",
    ...(hasFailedRotation ? { errorCode: ROTATION_FAILED } : {}),
    organizations,
  };
}

/** One line per organization whose run did not end `ok`, or whose cross-check found something, so a monitor can read
 *  the outcome without joining the stage lines. */
function logOrganizationOutcome(result: OrganizationBackupResult): void {
  if (result.status === "ok" && result.translationAuditCode === undefined) {
    return;
  }
  writeBackupLine({
    stage: "organization",
    organizationId: result.organizationId,
    status: result.status,
    ...translationAuditPart(result.translationAuditCode),
  });
}

function logOrganizationsUnavailable(
  cause: "none-listed" | "list-failed",
  directoryFailure: DirectoryFailureFields = {},
): void {
  writeBackupLine({
    stage: "organizations",
    organizationId: UNRESOLVED_ORGANIZATION,
    cause,
    ...directoryFailure,
  });
}

/** Wires the production dependencies and runs a backup. The route handler calls only this, handing it the directory. */
export async function runPriceDashboardBackup(
  directory: BackupEveryManufacturerDeps["directory"],
  now?: Date,
): Promise<PriceDashboardBackupRun> {
  return backupPriceDashboardOfEveryManufacturer({
    directory,
    rowSourceOf: (organization) =>
      createNeonPriceDashboardRowSource(openJobScopedExecutor(organization)),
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
