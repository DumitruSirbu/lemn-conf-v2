import { vi } from "vitest";

import {
  contextResult,
  isContextQuery,
  queriesOf,
  replyTo,
} from "./scoped-executor-wire";
import type { WireQuery, WireResult } from "./scoped-executor-wire";

/**
 * A database at the global `fetch`, where the driver sends: every batch a job's executor sends is recorded with the
 * organization its context statement names, the echo is answered as the test says, and any other statement is answered
 * with no rows. A request past the driver is refused, so nothing a job does can leave the test.
 */
export const JOB_DATABASE_URL =
  "postgresql://job_user:job_password@job-echo.invalid/job_database";
const SQL_ENDPOINT = "https://api.invalid/sql";
const TEXT_TYPE_ID = 25;
const INT_TYPE_ID = 23;
const BOOL_TYPE_ID = 16;
const JSONB_TYPE_ID = 3802;
const SETTINGS_QUERY = "from organization_settings";
const ECHO_QUERY = "current_setting('app.org_id', true) as organization_id";
const GUARD_QUERY = "as context_guard";
const GUARD_FAILURE_MESSAGE =
  'invalid input syntax for type integer: "context-mismatch"';
const GUARD_FAILURE_CODE = "22P02";
const BAD_REQUEST = 400;

export type EchoRow = readonly (string | null)[];

export interface SentBatch {
  readonly organization: string;
  readonly statements: readonly string[];
  /** Whether the database ran the batch: a guard that raised aborts it, and none of its statements took effect. */
  readonly isApplied: boolean;
}

export interface JobWireOptions {
  /** What `app.org_id` holds once the context statement has run, for an organization; by default its own id. */
  readonly contextHeldBy?: (organization: string) => string | null;
  /** The rows the echo answers for an organization; by default its own id, as one row. */
  readonly echoRowsOf?: (organization: string) => readonly EchoRow[];
  /**
   * The row `organization_settings` holds for an organization, answered to the settings read; by default Lemnaria's own
   * (both platform languages, every deployment flag set) for every organization, and `undefined` for none at all.
   */
  readonly settingsOf?: (organization: string) => WireSettingsRow | undefined;
  /** The answer to a statement that is neither the context nor the echo. */
  readonly answerTo?: (query: WireQuery) => WireResult;
  /** How long the database takes to reply to the nth batch (from 1) an organization sent; by default no time at all,
   *  and never when it is not finite. */
  readonly replyDelayMsOf?: (
    organization: string,
    batchNumber: number,
  ) => number;
}

/** A row of `organization_settings` as the database sends it: the flags as `t` and `f`, the languages as JSON text. */
export interface WireSettingsRow {
  readonly locales: readonly string[];
  readonly defaultLocale: string;
  readonly displayName: string;
  readonly notificationAddress: string | null;
  readonly usesDeploymentNotificationAddress: boolean;
  readonly usesDeploymentShopPhone: boolean;
  readonly usesDeploymentOrigin: boolean;
}

export const LEMNARIA_WIRE_SETTINGS: WireSettingsRow = {
  locales: ["ro", "ru"],
  defaultLocale: "ro",
  displayName: "Lemnaria",
  notificationAddress: null,
  usesDeploymentNotificationAddress: true,
  usesDeploymentShopPhone: true,
  usesDeploymentOrigin: true,
};

export const NO_ROWS: WireResult = {
  fields: [],
  rows: [],
  command: "SELECT",
  rowCount: 0,
  rowAsArray: true,
};

export function rowsOf(
  fields: readonly { name: string; dataTypeID: number }[],
  rows: readonly (readonly string[])[],
): WireResult {
  return {
    fields,
    rows,
    command: "SELECT",
    rowCount: rows.length,
    rowAsArray: true,
  };
}

export interface JobWire {
  readonly batches: SentBatch[];
  batchesOf(organization: number): SentBatch[];
  /** The statements of the batches the database ran for an organization, beyond the context, guard and echo. */
  appliedOf(organization: number): string[];
}

/** Installs the database for the test that calls it; the caller unstubs in `afterEach`. */
export function installJobWire(options: JobWireOptions = {}): JobWire {
  const batches: SentBatch[] = [];
  vi.stubEnv("DATABASE_URL", JOB_DATABASE_URL);
  vi.stubGlobal("fetch", (input: unknown, init?: RequestInit) => {
    if (String(input) !== SQL_ENDPOINT) {
      return Promise.reject(new TypeError("no request may leave this test"));
    }
    const answer = answerBatch(init, options, batches);
    const [sent] = batches.slice(-1);
    const delayMs =
      sent === undefined
        ? 0
        : (options.replyDelayMsOf?.(
            sent.organization,
            batches.filter(
              ({ organization }) => organization === sent.organization,
            ).length,
          ) ?? 0);
    return delayMs === 0
      ? Promise.resolve(answer)
      : repliedAfter(answer, delayMs);
  });
  return {
    batches,
    batchesOf: (organization) =>
      batches.filter((batch) => batch.organization === String(organization)),
    appliedOf: (organization) =>
      batches
        .filter(
          (batch) =>
            batch.organization === String(organization) && batch.isApplied,
        )
        .flatMap(({ statements }) => statements.filter(isTheJobsOwn)),
  };
}

/** A reply that comes after `delayMs`, or never when the delay is not finite: a database that hangs. */
function repliedAfter(answer: Response, delayMs: number): Promise<Response> {
  return new Promise((reply) => {
    if (!Number.isFinite(delayMs)) return;
    setTimeout(() => {
      reply(answer);
    }, delayMs);
  });
}

function isTheJobsOwn(query: string): boolean {
  return (
    !query.includes("set_config(") &&
    !query.includes(GUARD_QUERY) &&
    !query.includes(ECHO_QUERY)
  );
}

function answerBatch(
  init: RequestInit | undefined,
  options: JobWireOptions,
  batches: SentBatch[],
): Response {
  const { queries, isBatch } = queriesOf(init);
  const [context] = queries;
  const organization = String(context?.params[0]);
  const held =
    options.contextHeldBy === undefined
      ? organization
      : options.contextHeldBy(organization);
  const guard = queries.find(({ query }) => query.includes(GUARD_QUERY));
  const isApplied = guard === undefined || guard.params[0] === held;
  batches.push({
    organization,
    statements: queries.map(({ query }) => query),
    isApplied,
  });
  if (!isApplied) return guardFailure();
  return replyTo(
    isBatch,
    queries.map((query) => answerOne(query, organization, held, options)),
  );
}

function answerOne(
  query: WireQuery,
  organization: string,
  held: string | null,
  { echoRowsOf, answerTo, settingsOf }: JobWireOptions,
): WireResult {
  if (isContextQuery(query)) return contextResult(query);
  if (query.query.includes(GUARD_QUERY)) {
    return rowsOf(
      [{ name: "context_guard", dataTypeID: INT_TYPE_ID }],
      [["1"]],
    );
  }
  if (query.query.includes(ECHO_QUERY)) {
    const rows = echoRowsOf?.(organization) ?? [[held]];
    return rowsOf(
      [{ name: "organization_id", dataTypeID: TEXT_TYPE_ID }],
      rows as readonly (readonly string[])[],
    );
  }
  if (query.query.includes(SETTINGS_QUERY)) {
    return settingsAnswer(
      settingsOf === undefined
        ? LEMNARIA_WIRE_SETTINGS
        : settingsOf(organization),
    );
  }
  return answerTo?.(query) ?? NO_ROWS;
}

/** A SQL null in a column the rows' type holds as text, as the echo's null is. */
function sqlNullable(value: string | null): string {
  return value as unknown as string;
}

/** The settings read's one row, or none when the organization has no row. */
function settingsAnswer(row: WireSettingsRow | undefined): WireResult {
  const flag = (isSet: boolean) => (isSet ? "t" : "f");
  return rowsOf(
    [
      { name: "locales", dataTypeID: JSONB_TYPE_ID },
      { name: "default_locale", dataTypeID: TEXT_TYPE_ID },
      { name: "display_name", dataTypeID: TEXT_TYPE_ID },
      { name: "notification_address", dataTypeID: TEXT_TYPE_ID },
      {
        name: "uses_deployment_notification_address",
        dataTypeID: BOOL_TYPE_ID,
      },
      { name: "uses_deployment_shop_phone", dataTypeID: BOOL_TYPE_ID },
      { name: "uses_deployment_origin", dataTypeID: BOOL_TYPE_ID },
    ],
    row === undefined
      ? []
      : [
          [
            JSON.stringify(row.locales),
            row.defaultLocale,
            row.displayName,
            sqlNullable(row.notificationAddress),
            flag(row.usesDeploymentNotificationAddress),
            flag(row.usesDeploymentShopPhone),
            flag(row.usesDeploymentOrigin),
          ],
        ],
  );
}

/** What Postgres answers a batch whose guard raised: an error, with nothing of the batch applied. */
function guardFailure(): Response {
  return Response.json(
    {
      message: GUARD_FAILURE_MESSAGE,
      code: GUARD_FAILURE_CODE,
      severity: "ERROR",
    },
    { status: BAD_REQUEST },
  );
}
