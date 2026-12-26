/**
 * `platform:org`: the platform operator's command over `organizations` and `organization_signups`, run as the owner. This
 * file parses its arguments and runs one action; `platform-organization-report.ts` says what happened and
 * `platform-org.ts` is the command line (docs/milestones/M23-W6-platform-command-plan.md, D1 to D9).
 *
 * Arguments: `<environment> list | suspend <slug> | reactivate <slug> | expire-signups`. Exit 0 for a done or an
 * already-done action and for a list; exit 1 for a refusal, a failure and an outcome that is not known.
 */

import {
  MigrationError,
  MigrationExecutionError,
  reducedCauseOf,
} from "./migration-errors.js";
import { printReachedDatabaseName } from "./migration-target.js";
import { isCount, isRecord } from "./neon-row-guards.js";
import type { Row } from "./neon-row-guards.js";
import { isNeonDbError, openDatabase } from "./open-database.js";
import type { ConnectionVariableName } from "./open-database.js";
import { readableOrganizationOf } from "./organization-directory.js";
import type { Organization } from "./organization-directory.js";
import {
  EXPECTED_DATABASE_ABORT_CODE,
  EXPIRE_REPLY,
  REACTIVATION,
  STATUS_OUTCOMES,
  SUSPENSION,
  changeStatusStatement,
  expireSignUpsStatements,
  listOrganizationsStatement,
} from "./platform-organization-statements.js";
import type { StatusRule } from "./platform-organization-statements.js";
import { sendRepeatedUnder } from "./repeat-policy.js";
import type { NeonStatement } from "./scoped-executor.js";
import { SLUG_PATTERN } from "./sign-up-row-rules.js";

export type StatusAction = "suspend" | "reactivate";

export type PlatformCommand =
  | { readonly kind: "list" }
  | { readonly kind: StatusAction; readonly slug: string }
  | { readonly kind: "expire-signups" };

export interface PlatformArguments {
  readonly environment: string;
  readonly command: PlatformCommand;
}

const COMMAND_NAME = "platform-org";
const USAGE =
  "Usage: pnpm platform:org <environment> list | suspend <slug> | reactivate <slug> | expire-signups.";

const ENVIRONMENT_NAME = /^[A-Za-z0-9_-]{1,63}$/;

const ARGUMENTS_AFTER_SCRIPT = 2;
const ARGUMENTS_OF_A_SLUGLESS_ACTION = 2;
const ARGUMENTS_OF_A_SLUG_ACTION = 3;

/**
 * The command line, read whole and before anything else: the environment, the action and, for `suspend` and `reactivate`,
 * the slug. No argument has a default, and an extra one, an unknown action, a slug where none belongs and a slug that is
 * not a DNS label are refused. A refusal says what the rule is and never quotes what was typed: a stranger or a paste
 * may have put a connection string there.
 */
export function parsePlatformArguments(
  argv: readonly string[],
): PlatformArguments {
  const environment = environmentOrRefusal(argv[ARGUMENTS_AFTER_SCRIPT]);
  const [action, slug] = argv.slice(ARGUMENTS_AFTER_SCRIPT + 1);
  const given = argv.length - ARGUMENTS_AFTER_SCRIPT;
  return { environment, command: commandOf(action, slug, given) };
}

/** An environment is a plain name; anything else is refused unquoted, because a connection string may have been pasted. */
function environmentOrRefusal(environment: string | undefined): string {
  if (environment === undefined || !ENVIRONMENT_NAME.test(environment)) {
    throw usageRefusal(
      "the environment is missing or is not a plain name (letters, digits, hyphens and underscores, at most 63 characters)",
    );
  }
  return environment;
}

/** `given` counts every argument after the script, the environment included. */
function commandOf(
  action: string | undefined,
  slug: string | undefined,
  given: number,
): PlatformCommand {
  if (action === "list" || action === "expire-signups") {
    refuseUnlessCountIs(
      given,
      ARGUMENTS_OF_A_SLUGLESS_ACTION,
      `${action} takes no slug and no other argument`,
    );
    return { kind: action };
  }
  if (action === "suspend" || action === "reactivate") {
    refuseUnlessCountIs(
      given,
      ARGUMENTS_OF_A_SLUG_ACTION,
      `${action} takes one slug and no other argument`,
    );
    return { kind: action, slug: slugOrRefusal(slug) };
  }
  throw usageRefusal(
    "the action is missing or is not one of list, suspend, reactivate and expire-signups",
  );
}

function refuseUnlessCountIs(
  given: number,
  wanted: number,
  reason: string,
): void {
  if (given !== wanted) throw usageRefusal(reason);
}

function slugOrRefusal(slug: string | undefined): string {
  if (slug === undefined || !SLUG_PATTERN.test(slug)) {
    throw usageRefusal(
      "the slug must be a DNS label: lower case letters, digits and hyphens, 1 to 63 characters, neither starting nor ending with a hyphen",
    );
  }
  return slug;
}

function usageRefusal(reason: string): MigrationExecutionError {
  return new MigrationExecutionError(`${COMMAND_NAME}: ${reason}. ${USAGE}`);
}

/** The server the run is for: the name its connection string gave, compared by the statements, and the environment. */
export interface PlatformTarget {
  readonly connectionUrl: string;
  readonly readFrom?: ConnectionVariableName;
  /** The name the connection string gave: what `current_database()` must answer, and never what is printed. */
  readonly databaseName: string;
  readonly environment: string;
}

export interface PlatformRequest {
  readonly target: PlatformTarget;
  readonly command: PlatformCommand;
}

export type ListedOrganization = Organization & {
  readonly isFallback: boolean;
};

export interface SignUpCounts {
  readonly live: number;
  readonly expired: number;
  readonly consumed: number;
}

export type PlatformRefusal =
  | "wrong-database"
  | "unknown-organization"
  | "fallback"
  | "not-a-manufacturer"
  | "unknown-status";

export type PlatformResult =
  | {
      readonly kind: "listed";
      readonly organizations: readonly ListedOrganization[];
    }
  | {
      readonly kind: "changed";
      readonly action: StatusAction;
      readonly organization: Organization;
      readonly statusAfter: string;
    }
  | {
      readonly kind: "unchanged";
      readonly action: StatusAction;
      readonly organization: Organization;
    }
  | {
      readonly kind: "refused";
      readonly action: PlatformCommand["kind"];
      readonly reason: PlatformRefusal;
      readonly organization?: Organization;
    }
  | {
      readonly kind: "signups-pruned";
      readonly before: SignUpCounts;
      readonly removed: number;
      readonly after: SignUpCounts;
    };

/**
 * A write whose reply did not settle it: lost, empty, doubled or unreadable. It says so and never "nothing changed"
 * (ADR 0201 decision 4): the statement was sent once and is not sent again.
 */
export class PlatformOutcomeUnknownError extends MigrationError {}

/** Runs one action. Reads are repeated after a transient failure; a write is sent once, so a reply that did not come
 *  back leaves its outcome unknown. */
export async function runPlatformCommand(
  request: PlatformRequest,
): Promise<PlatformResult> {
  const { target, command } = request;
  const sql = openDatabase(target.connectionUrl, target.readFrom);
  switch (command.kind) {
    case "list":
      return listOrganizations(sql, target);
    case "suspend":
      return changeStatus(sql, {
        target,
        action: "suspend",
        slug: command.slug,
        rule: SUSPENSION,
      });
    case "reactivate":
      return changeStatus(sql, {
        target,
        action: "reactivate",
        slug: command.slug,
        rule: REACTIVATION,
      });
    case "expire-signups":
      return expireSignUps(sql, target);
  }
}

type OwnerSql = ReturnType<typeof openDatabase>;

const tagOf =
  (sql: OwnerSql) =>
  (strings: TemplateStringsArray, ...values: unknown[]): NeonStatement =>
    sql(strings, ...values);

async function listOrganizations(
  sql: OwnerSql,
  target: PlatformTarget,
): Promise<PlatformResult> {
  const rows = await readRows(sql, target);
  if (!isExpectedDatabase(rows))
    return { kind: "refused", action: "list", reason: "wrong-database" };
  const organizations = rows.flatMap((row) =>
    row["id"] === null ? [] : [listedOrganizationOf(row, target)],
  );
  return { kind: "listed", organizations };
}

async function readRows(
  sql: OwnerSql,
  target: PlatformTarget,
): Promise<readonly Row[]> {
  try {
    const reply: unknown = await sendRepeatedUnder(
      { policy: "any-transient", signal: undefined },
      () =>
        Promise.resolve(
          listOrganizationsStatement(tagOf(sql), target.databaseName),
        ),
    );
    if (
      !Array.isArray(reply) ||
      reply.length === 0 ||
      !reply.every(isRecord) ||
      !reply.every((row) => typeof row["is_expected_database"] === "boolean")
    )
      throw new TypeError("shape");
    return reply.map((row) => ({ ...row }));
  } catch (failure) {
    throw new MigrationExecutionError(
      `Could not list the organizations of ${printedDatabaseOf(target)}. Nothing was changed: this action only reads.`,
      reducedCauseOf(failure),
    );
  }
}

function isExpectedDatabase(rows: readonly Row[]): boolean {
  return rows.every((row) => row["is_expected_database"] === true);
}

function listedOrganizationOf(
  row: Row,
  target: PlatformTarget,
): ListedOrganization {
  const organization = organizationOf(row, row["status"]);
  const isFallback = row["is_fallback"];
  if (organization === "unreadable" || typeof isFallback !== "boolean") {
    throw new MigrationExecutionError(
      `Could not list the organizations of ${printedDatabaseOf(target)}: a row is not one the directory can read. Nothing was changed: this action only reads.`,
    );
  }
  return { ...organization, isFallback };
}

function organizationOf(
  row: Row,
  status: unknown,
): Organization | "unreadable" {
  return readableOrganizationOf({
    id: row["id"],
    slug: row["slug"],
    kind: row["kind"],
    displayName: row["display_name"],
    status,
  });
}

interface StatusRun {
  readonly target: PlatformTarget;
  readonly action: StatusAction;
  readonly slug: string;
  readonly rule: StatusRule;
}

async function changeStatus(
  sql: OwnerSql,
  run: StatusRun,
): Promise<PlatformResult> {
  const { target, action, slug, rule } = run;
  const reply = await sendOnceOrUnknown(target, action, () =>
    Promise.resolve(
      changeStatusStatement(tagOf(sql), {
        expectedDatabase: target.databaseName,
        slug,
        rule,
      }),
    ),
  );
  return statusResultOf(reply, run);
}

function statusResultOf(reply: unknown, run: StatusRun): PlatformResult {
  const { target, action } = run;
  const row = onlyRowOf(reply, target, action);
  const reachedExpected = row["is_expected_database"];
  if (typeof reachedExpected !== "boolean") {
    throw unknownOutcome(target, action);
  }
  if (!reachedExpected) {
    return { kind: "refused", action, reason: "wrong-database" };
  }
  if (row["outcome"] === null && row["id"] === null) {
    return { kind: "refused", action, reason: "unknown-organization" };
  }
  const outcome = row["outcome"];
  const organization = organizationOf(row, row["status_before"]);
  if (organization === "unreadable" || !isStatusOutcome(outcome))
    throw unknownOutcome(target, action);
  return settledStatusResult({
    outcome,
    organization,
    statusAfter: row["status_after"],
    run,
  });
}

interface SettledStatus {
  readonly outcome: (typeof STATUS_OUTCOMES)[number];
  readonly organization: Organization;
  readonly statusAfter: unknown;
  readonly run: StatusRun;
}

function settledStatusResult({
  outcome,
  organization,
  statusAfter,
  run,
}: SettledStatus): PlatformResult {
  const { action, target, rule } = run;
  if (outcome === "change") {
    if (statusAfter !== rule.to) throw unknownOutcome(target, action);
    return { kind: "changed", action, organization, statusAfter: rule.to };
  }
  if (outcome === "already") return { kind: "unchanged", action, organization };
  return { kind: "refused", action, reason: refusalOf(outcome), organization };
}

function refusalOf(
  outcome: "refused-fallback" | "refused-kind" | "refused-status",
): PlatformRefusal {
  if (outcome === "refused-fallback") return "fallback";
  return outcome === "refused-kind" ? "not-a-manufacturer" : "unknown-status";
}

function isStatusOutcome(
  value: unknown,
): value is (typeof STATUS_OUTCOMES)[number] {
  return STATUS_OUTCOMES.some((outcome) => outcome === value);
}

function onlyRowOf(
  reply: unknown,
  target: PlatformTarget,
  action: PlatformCommand["kind"],
): Row {
  const [row, ...others] = Array.isArray(reply) ? (reply as unknown[]) : [];
  if (!isRecord(row) || others.length > 0) throw unknownOutcome(target, action);
  return row;
}

/** Sends a write once. Whatever fails after it was sent leaves its outcome unknown: the reply is all that could tell. */
async function sendOnceOrUnknown(
  target: PlatformTarget,
  action: PlatformCommand["kind"],
  send: () => Promise<unknown>,
): Promise<unknown> {
  try {
    return await sendRepeatedUnder(
      { policy: "never", signal: undefined },
      send,
    );
  } catch (failure) {
    throw unknownOutcome(target, action, failure);
  }
}

function unknownOutcome(
  target: PlatformTarget,
  action: PlatformCommand["kind"],
  failure?: unknown,
): PlatformOutcomeUnknownError {
  const next =
    action === "expire-signups"
      ? "Running expire-signups again is safe: it removes only what is already past its time."
      : "Run list to see what the organization's status is now, before any other change.";
  return new PlatformOutcomeUnknownError(
    `The outcome of ${action} on ${printedDatabaseOf(target)} is not known: the statement was sent once and no reply that ` +
      `settles it came back, so it may or may not have been applied. It was not sent again. ${next}`,
    failure === undefined ? undefined : reducedCauseOf(failure),
  );
}

async function expireSignUps(
  sql: OwnerSql,
  target: PlatformTarget,
): Promise<PlatformResult> {
  const statements = expireSignUpsStatements(tagOf(sql), target.databaseName);
  try {
    const reply: unknown = await sendRepeatedUnder(
      { policy: "never", signal: undefined },
      () => sql.transaction([...statements]),
    );
    return prunedResultOf(reply, target);
  } catch (failure) {
    if (isExpectedDatabaseAbort(failure)) {
      return {
        kind: "refused",
        action: "expire-signups",
        reason: "wrong-database",
      };
    }
    if (failure instanceof PlatformOutcomeUnknownError) throw failure;
    throw unknownOutcome(target, "expire-signups", failure);
  }
}

function isExpectedDatabaseAbort(failure: unknown): boolean {
  return (
    isNeonDbError(failure) && failure.code === EXPECTED_DATABASE_ABORT_CODE
  );
}

function prunedResultOf(
  reply: unknown,
  target: PlatformTarget,
): PlatformResult {
  const unsettled = (): PlatformOutcomeUnknownError =>
    unknownOutcome(target, "expire-signups");
  if (
    !Array.isArray(reply) ||
    reply.length !== Object.keys(EXPIRE_REPLY).length
  )
    throw unsettled();
  const before = countsOf(reply[EXPIRE_REPLY.before]);
  const removed = removedOf(reply[EXPIRE_REPLY.prune]);
  const after = countsOf(reply[EXPIRE_REPLY.after]);
  if (before === undefined || removed === undefined || after === undefined)
    throw unsettled();
  return { kind: "signups-pruned", before, removed, after };
}

function singleRowOf(rows: unknown): Row | undefined {
  return Array.isArray(rows) && rows.length === 1 && isRecord(rows[0])
    ? rows[0]
    : undefined;
}

function removedOf(rows: unknown): number | undefined {
  const removed = singleRowOf(rows)?.["removed"];
  return isCount(removed) ? removed : undefined;
}

function countsOf(rows: unknown): SignUpCounts | undefined {
  const row = singleRowOf(rows);
  const [live, expired, consumed] = [
    row?.["live"],
    row?.["expired"],
    row?.["consumed"],
  ];
  return isCount(live) && isCount(expired) && isCount(consumed)
    ? { live, expired, consumed }
    : undefined;
}

/** The name a line may print: this repository's own copy of it, or the label the operator declared. */
export function printedDatabaseOf(target: PlatformTarget): string {
  return printReachedDatabaseName({
    databaseName: target.databaseName,
    environment: target.environment,
  });
}
