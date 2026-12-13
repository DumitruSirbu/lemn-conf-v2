import { ScopedExecutor } from "../../src/scoped-executor.js";
import type {
  NeonStatement,
  ScopedDriver,
  StatementListBuilder,
  TransactionMode,
} from "../../src/scoped-executor.js";
import type { OrganizationId } from "../../src/organization-directory.js";
import type { StatementTag } from "../../src/preset-statements.js";

/** A statement and its values as a tagged template gives them, to be handed to `explain`. */
export interface RecordedStatement {
  readonly text: string;
  /** The text with each interpolation numbered; a `?` the statement itself holds (a jsonpath filter) stays as written. */
  readonly numberedText: string;
  readonly values: readonly unknown[];
}

export const recordedStatement: StatementTag<RecordedStatement> = (
  strings,
  ...values
) => ({
  text: strings.join("?"),
  numberedText: strings.reduce(
    (joined, part, index) => `${joined}$${String(index)}${part}`,
  ),
  values,
});

/** One transaction a recording driver was asked to run: every statement it carried, the context statement first. */
export interface RecordedTransaction {
  readonly statements: readonly RecordedStatement[];
  readonly mode: TransactionMode | undefined;
}

export interface RecordingExecutor {
  readonly executor: ScopedExecutor<RecordedStatement>;
  readonly transactions: RecordedTransaction[];
}

/**
 * An executor over a driver that sends nothing: it records each transaction and answers with `replyTo(statements)`, or
 * with one empty result per statement. A statement builder is given its scope only by an executor, so a test that
 * wants to read or plan a builder's statement goes through one of these.
 */
export function newRecordingExecutor(
  organizationId: OrganizationId,
  replyTo: (statements: readonly RecordedStatement[]) => unknown = (
    statements,
  ) => statements.map(() => []),
): RecordingExecutor {
  const transactions: RecordedTransaction[] = [];
  const driver: ScopedDriver<RecordedStatement> = {
    sql: recordedStatement,
    transaction(statements, mode) {
      transactions.push({ statements: [...statements], mode });
      return Promise.resolve(replyTo(statements));
    },
  };
  return { executor: new ScopedExecutor(organizationId, driver), transactions };
}

/**
 * A Neon store takes an executor typed for Neon's statements, and a store only hands its builders' statements to the
 * executor and reads rows back. So an executor over a recording or plain-text tag stands for it: the tag is the one
 * thing that differs, and this cast is the single place a test says so.
 */
export function asNeonExecutor<Statement>(
  executor: ScopedExecutor<Statement>,
): ScopedExecutor<NeonStatement> {
  return executor as unknown as ScopedExecutor<NeonStatement>;
}

/** The statements `build` makes under `organizationId`, as the executor would send them after its context statement. */
export async function statementsBuiltUnder(
  organizationId: OrganizationId,
  build: StatementListBuilder<RecordedStatement>,
): Promise<RecordedStatement[]> {
  const { executor, transactions } = newRecordingExecutor(organizationId);
  await executor.queryAll(build);
  const [transaction] = transactions;
  if (transaction === undefined) throw new Error("the executor sent nothing");
  return transaction.statements.slice(1);
}
