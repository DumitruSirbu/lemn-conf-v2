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
  describeErrorCode,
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
  "Usage: pnpm --silent platform:org <environment> list | suspend <slug> | reactivate <slug> | expire-signups.";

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
  const [only] = rows;
  if (rows.length === 1 && only?.["id"] === null) return emptyListingOf(only);
  return { kind: "listed", organizations: listedOrganizationsOf(rows, target) };
}

/** The one row that has no organization: a database that is not the one named, or a table with none. */
function emptyListingOf(row: Row): PlatformResult {
  return row["is_expected_database"] === true
    ? { kind: "listed", organizations: [] }
    : { kind: "refused", action: "list", reason: "wrong-database" };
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
      `Could not list the organizations of ${printedDatabaseOf(target)}. Nothing was changed: this action only reads.${describeErrorCode(failure)}`,
      reducedCauseOf(failure),
    );
  }
}

/** Every row is an organization of the database named, and the ids rise strictly: a doubled or a nameless row is no list. */
function listedOrganizationsOf(
  rows: readonly Row[],
  target: PlatformTarget,
): ListedOrganization[] {
  const organizations = rows.map((row) => listedOrganizationOf(row, target));
  const ids = organizations.map(({ id }) => id);
  const isAscending = ids.every(
    (id, index) => index === 0 || id > (ids[index - 1] ?? id),
  );
  if (
    !isAscending ||
    !rows.every((row) => row["is_expected_database"] === true)
  ) {
    throw unreadableListing(target);
  }
  return organizations;
}

function listedOrganizationOf(
  row: Row,
  target: PlatformTarget,
): ListedOrganization {
  const organization = organizationOf(row, row["status"]);
  const isFallback = row["is_fallback"];
  if (organization === "unreadable" || typeof isFallback !== "boolean") {
    throw unreadableListing(target);
  }
  return { ...organization, isFallback };
}

function unreadableListing(target: PlatformTarget): MigrationExecutionError {
  return new MigrationExecutionError(
    `Could not list the organizations of ${printedDatabaseOf(target)}: a row is not one the directory can read, or the list repeats or skips one. Nothing was changed: this action only reads.`,
  );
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

const ORGANIZATION_COLUMNS = [
  "id",
  "slug",
  "kind",
  "display_name",
  "status_before",
  "status_after",
  "outcome",
] as const;

/** The reply names a database and no organization: the slug has none, or the database is not the one named. */
function isWithoutOrganization(row: Row): boolean {
  return ORGANIZATION_COLUMNS.every((column) => row[column] === null);
}

function statusResultOf(reply: unknown, run: StatusRun): PlatformResult {
  const { target, action } = run;
  const row = onlyRowOf(reply, target, action);
  const reachedExpected = row["is_expected_database"];
  if (typeof reachedExpected !== "boolean")
    throw unknownOutcome(target, action);
  if (isWithoutOrganization(row)) {
    const reason = reachedExpected ? "unknown-organization" : "wrong-database";
    return { kind: "refused", action, reason };
  }
  if (!reachedExpected) throw unknownOutcome(target, action);
  return settledStatusResult(statusFactsOf(row, run), run);
}

interface StatusFacts {
  readonly outcome: (typeof STATUS_OUTCOMES)[number];
  readonly organization: Organization;
  readonly statusAfter: unknown;
}

/** The row of the slug asked for, readable, with an outcome the rule can give. Anything else is not a reply to this run. */
function statusFactsOf(row: Row, run: StatusRun): StatusFacts {
  const organization = organizationOf(row, row["status_before"]);
  const outcome = row["outcome"];
  const facts =
    organization !== "unreadable" && isStatusOutcome(outcome)
      ? { outcome, organization, statusAfter: row["status_after"] }
      : undefined;
  if (facts === undefined || !isAnswerToRun(facts, run)) {
    throw unknownOutcome(run.target, run.action);
  }
  return facts;
}

function isAnswerToRun(facts: StatusFacts, { slug, rule }: StatusRun): boolean {
  return facts.organization.slug === slug && isOutcomePossible(facts, rule);
}

/** What the statement can answer for this rule, from the status it found and the status it left. */
function isOutcomePossible(
  { outcome, organization, statusAfter }: StatusFacts,
  rule: StatusRule,
): boolean {
  const before = organization.status;
  switch (outcome) {
    case "change":
      return before === rule.from && statusAfter === rule.to;
    case "already":
      return before === rule.to && statusAfter === rule.to;
    case "refused-fallback":
      return rule.isFallbackRefused && statusAfter === before;
    case "refused-kind":
      return (
        rule.isNonManufacturerRefused &&
        organization.kind !== "manufacturer" &&
        statusAfter === before
      );
    case "refused-status":
      return (
        before !== rule.from && before !== rule.to && statusAfter === before
      );
  }
}

function settledStatusResult(
  { outcome, organization }: StatusFacts,
  { action, rule }: StatusRun,
): PlatformResult {
  if (outcome === "change") {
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
      `settles it came back, so it may or may not have been applied. It was not sent again. ${next}${describeErrorCode(failure)}`,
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
  if (!isGuardAnswer(reply[EXPIRE_REPLY.guard])) throw unsettled();
  const before = countsOf(reply[EXPIRE_REPLY.before]);
  const removed = removedOf(reply[EXPIRE_REPLY.prune]);
  const after = countsOf(reply[EXPIRE_REPLY.after]);
  if (before === undefined || removed === undefined || after === undefined)
    throw unsettled();
  return { kind: "signups-pruned", before, removed, after };
}

/** The guard's one row holds 1: the server is the database named. Absent, doubled or 0 is not a pass. */
function isGuardAnswer(rows: unknown): boolean {
  return singleRowOf(rows)?.["is_expected_database"] === 1;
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
