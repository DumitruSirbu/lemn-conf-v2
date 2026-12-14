import type { RecordedBatch } from "./qa-m18-w7-recorded-wire";

/**
 * M18 W7 C1.2 as one reusable judgement: what is wrong with the batches a job sent, one sentence each, so an empty
 * list is a job that passed every check. Every batch is one job-executor transaction that begins with the context
 * statement and names a listed organization (never organization 2); every statement the job itself sent names
 * `organization_id` in its text and binds the organization of its own batch; and each organization has exactly the
 * number of batches its job owes.
 */
export interface StatementListExpectation {
  /** The ids of the organizations the job was listed with, as text. */
  readonly listed: readonly string[];
  /** The batches each organization owes, by id as text. */
  readonly batchCounts: Readonly<Record<string, number>>;
}

/** The text every job transaction begins with: the statement that sets the organization the rows are read under. */
export const CONTEXT_TEXT = "set_config('app.org_id'";
const ORGANIZATION_COLUMN = "organization_id";
const LEGACY_ORGANIZATION = "2";

export function problemsWithStatementList(
  batches: readonly RecordedBatch[],
  expectation: StatementListExpectation,
): string[] {
  const problems: string[] = [];
  if (batches.length === 0) problems.push("no batch was sent");
  for (const batch of batches) {
    problems.push(...problemsWithBatch(batch, expectation.listed));
  }
  problems.push(...problemsWithBatchCounts(batches, expectation.batchCounts));
  return problems;
}

function problemsWithBatch(
  batch: RecordedBatch,
  listed: readonly string[],
): string[] {
  const problems: string[] = [];
  if (!batch.isBatch) problems.push("a statement was sent with no executor");
  if (!batch.queries[0]?.query.includes(CONTEXT_TEXT)) {
    problems.push("a batch does not begin with the context statement");
  }
  if (!listed.includes(batch.organization)) {
    problems.push("a batch names an unlisted organization");
  }
  if (batch.organization === LEGACY_ORGANIZATION) {
    problems.push("a batch names organization 2");
  }
  if (batch.jobStatements.length === 0) {
    problems.push("a batch carries no statement of the job");
  }
  for (const statement of batch.jobStatements) {
    if (!statement.query.includes(ORGANIZATION_COLUMN)) {
      problems.push("a statement does not name organization_id");
    }
    if (!statement.params.map(String).includes(batch.organization)) {
      problems.push("a statement does not bind its batch's organization");
    }
  }
  return problems;
}

function problemsWithBatchCounts(
  batches: readonly RecordedBatch[],
  expected: Readonly<Record<string, number>>,
): string[] {
  const counts: Record<string, number> = {};
  for (const { organization } of batches) {
    counts[organization] = (counts[organization] ?? 0) + 1;
  }
  return Object.keys(expected)
    .filter((organization) => counts[organization] !== expected[organization])
    .map(
      (organization) =>
        `organization ${organization} has the wrong batch count`,
    );
}
