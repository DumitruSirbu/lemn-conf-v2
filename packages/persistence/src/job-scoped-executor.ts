import { isRecord } from "./neon-row-guards.js";
import { openApplicationDatabase } from "./open-application-database.js";
import { isNeonDbError } from "./open-database.js";
import { assertOrganizationId } from "./organization-directory.js";
import type { OrganizationId } from "./organization-directory.js";
import { ScopedExecutor } from "./scoped-executor.js";
import type { NeonStatement, ScopedDriver } from "./scoped-executor.js";

/** The one name a job gives a transaction whose context did not read back as its organization. */
export type JobFailureCause = "context-mismatch";

const CONTEXT_MISMATCH_CAUSE: JobFailureCause = "context-mismatch";

/**
 * How the mismatch survives the executor: `failureFrom` keeps only the `name` and `code` of what a driver throws, and
 * only when they match the patterns in `reducedCauseOf`. Both are fixed text here, so the reduced cause still names it.
 */
const MISMATCH_ERROR_NAME = "JobContextMismatchError";
const MISMATCH_ERROR_CODE = "CONTEXT_MISMATCH";

/** Where the executor puts its context statement, and what the decorator adds right behind it: guard, then echo. */
const CONTEXT_POSITION = 0;
const GUARD_POSITION = 1;
const ECHO_POSITION = 2;

/**
 * What the guard makes Postgres fail with when the context is not the job's: an integer cast of this text, which is
 * SQLSTATE 22P02 and names the text in its message. A cast, not `1/0`, so no other failure reads as a mismatch; and a
 * cast of a `case` over `current_setting`, a stable function, so the planner cannot fold the failure into a plan that
 * would raise whatever the context is.
 */
const GUARD_MARKER = "context-mismatch";
const INVALID_TEXT_REPRESENTATION = "22P02";

class JobContextMismatchError extends Error {
  readonly code = MISMATCH_ERROR_CODE;

  constructor() {
    super("The job's transaction did not read back its organization.");
    this.name = MISMATCH_ERROR_NAME;
  }
}

/**
 * The executor for one organization's job: every transaction it sends is guarded, right after the context statement,
 * by a statement that aborts the transaction unless `app.org_id` is this organization's id, and checked again by a
 * statement that reads it back (ADR 0197 decision 11). A request path keeps `openScopedExecutor`, whose statement lists
 * are unchanged.
 */
export function openJobScopedExecutor(
  organizationId: OrganizationId,
  connectionUrl?: string,
): ScopedExecutor<NeonStatement> {
  const organization = assertOrganizationId(organizationId);
  const sql = openApplicationDatabase(connectionUrl);
  const driver: ScopedDriver<NeonStatement> = {
    sql: (strings, ...values) => sql(strings, ...values),
    transaction: (statements, mode) => sql.transaction(statements, mode),
  };
  return new ScopedExecutor(
    organization,
    withContextEcho(organization, driver),
  );
}

/**
 * A driver that adds two statements behind the executor's context statement, in the same transaction. The guard
 * raises in Postgres unless the context is `organizationId` (`NULL` and the empty text included), so no later statement
 * of the transaction takes effect. The echo reads the context back, and the reply is refused unless it is one row naming
 * `organizationId`: the check for a driver that never ran the guard. Both replies are stripped from the answer. It
 * relies on the executor putting its context statement first. A refusal is not repeated, and once one has happened this
 * driver sends nothing again: a job that cannot tell whose context it holds must not read or write anything more.
 */
export function withContextEcho<Statement>(
  organizationId: OrganizationId,
  driver: ScopedDriver<Statement>,
): ScopedDriver<Statement> {
  const expected = String(organizationId);
  let hasMismatched = false;

  const refuse = (): never => {
    hasMismatched = true;
    throw new JobContextMismatchError();
  };

  return {
    sql: driver.sql,
    async transaction(statements, mode) {
      if (hasMismatched) return refuse();
      const context = statements[CONTEXT_POSITION];
      if (context === undefined) return refuse();
      const sent = [
        context,
        guardStatement(driver, expected),
        driver.sql`select current_setting('app.org_id', true) as organization_id`,
        ...statements.slice(CONTEXT_POSITION + 1),
      ];
      let reply: unknown;
      try {
        reply = await driver.transaction(sent, mode);
      } catch (failure) {
        if (isGuardFailure(failure)) return refuse();
        throw failure;
      }
      return withoutGuardAndEcho(reply, sent.length, expected) ?? refuse();
    },
  };
}

function guardStatement<Statement>(
  driver: ScopedDriver<Statement>,
  expected: string,
): Statement {
  return driver.sql`select (case when current_setting('app.org_id', true) is not distinct from ${expected}::text then '1' else ${GUARD_MARKER}::text end)::int as context_guard`;
}

function isGuardFailure(failure: unknown): boolean {
  return (
    isNeonDbError(failure) &&
    failure.code === INVALID_TEXT_REPRESENTATION &&
    failure.message.includes(GUARD_MARKER)
  );
}

/** The reply as the executor expects it, or `undefined` when its shape or its echo is not what was asked. */
function withoutGuardAndEcho(
  reply: unknown,
  sentCount: number,
  expected: string,
): unknown[] | undefined {
  if (!Array.isArray(reply) || reply.length !== sentCount) return undefined;
  const results: unknown[] = reply;
  if (!isEchoOf(expected, results[ECHO_POSITION])) return undefined;
  return results.filter(
    (_, position) => position !== GUARD_POSITION && position !== ECHO_POSITION,
  );
}

function isEchoOf(expected: string, result: unknown): boolean {
  if (!Array.isArray(result) || result.length !== 1) return false;
  const [row] = result as unknown[];
  return isRecord(row) && row["organization_id"] === expected;
}

/** `context-mismatch` when `failure`, or the cause the executor kept of it, is the refusal of `withContextEcho`. */
export function jobFailureCauseOf(
  failure: unknown,
): JobFailureCause | undefined {
  const isMismatch =
    isMismatchError(failure) ||
    (failure instanceof Error && isMismatchError(failure.cause));
  return isMismatch ? CONTEXT_MISMATCH_CAUSE : undefined;
}

function isMismatchError(candidate: unknown): boolean {
  return (
    isRecord(candidate) &&
    candidate["name"] === MISMATCH_ERROR_NAME &&
    candidate["code"] === MISMATCH_ERROR_CODE
  );
}
