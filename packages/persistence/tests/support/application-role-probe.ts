/**
 * What an application-role probe sends as `app.org_id` (ADR 0197 decision 7): a number's text, the empty string, or
 * `undefined` for a transaction that sets nothing, which is how a request that lost its context would arrive.
 */
export type OrganizationContext = string | undefined;

/** One statement the database refused, as a test reads it: the SQLSTATE, the constraint it names and its text. */
export interface FullRefusal {
  readonly code: string | undefined;
  readonly constraint: string | undefined;
  readonly message: string;
}

/**
 * Sends one transaction: `build` receives the transaction and returns the statements, in order. Passed in so this
 * module opens no connection, which lets the probe's own logic be tested offline against a recording stand-in.
 */
export type RunTransaction<Query> = (
  build: (transaction: {
    query: (text: string, values?: unknown[]) => Query;
  }) => Query[],
) => Promise<unknown[]>;

const FORCED_FAILURE_STATEMENT = "select 1/0";
export const SET_CONTEXT_STATEMENT =
  "select set_config('app.org_id', $1, true)";

/** PostgreSQL's SQLSTATE for a missing grant and for a row-level security refusal: the same code for both. */
export const INSUFFICIENT_PRIVILEGE = "42501";
/** What a row-security refusal says and a missing grant does not (`permission denied for table`). */
export const ROW_SECURITY_MESSAGE = /row-level security/;

/**
 * Sends `statement` in one transaction whose element 0 sets the context (when there is one), and whose last statement
 * divides by zero. A refused statement reports its own refusal; one that was accepted is rolled back and reports 22012,
 * so a regression turns a test red and commits nothing.
 */
export async function refusalVia<Query>(
  runTransaction: RunTransaction<Query>,
  context: OrganizationContext,
  statement: string,
): Promise<FullRefusal> {
  try {
    await runTransaction((transaction) => [
      ...contextStatements(transaction, context),
      transaction.query(statement),
      transaction.query(FORCED_FAILURE_STATEMENT),
    ]);
  } catch (failure) {
    const { code, constraint, message } = failure as FullRefusal;
    return { code, constraint, message };
  }
  throw new Error(
    `the transaction of ${statement} did not fail, though it ends in a division by zero`,
  );
}

/** The rows of a read sent under `context`, in the same transaction as the context statement. */
export async function rowsVia<Query>(
  runTransaction: RunTransaction<Query>,
  context: OrganizationContext,
  query: string,
): Promise<Record<string, unknown>[]> {
  const replies = await runTransaction((transaction) => [
    ...contextStatements(transaction, context),
    transaction.query(query),
  ]);
  const rows = replies[replies.length - 1];
  return rows as Record<string, unknown>[];
}

function contextStatements<Query>(
  transaction: { query: (text: string, values?: unknown[]) => Query },
  context: OrganizationContext,
): Query[] {
  return context === undefined
    ? []
    : [transaction.query(SET_CONTEXT_STATEMENT, [context])];
}
