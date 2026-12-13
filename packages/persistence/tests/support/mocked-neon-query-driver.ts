import type { ScopedDriver } from "../../src/scoped-executor.js";

/** One statement the store sent: its text with each interpolation as `?`, and the values in order. A statement sent
 *  through `sql.query` keeps its own text (numbered `$n` parameters) and the options it was given. */
export interface SentQuery {
  readonly text: string;
  readonly values: readonly unknown[];
  readonly options?: unknown;
}

/** One `sql.transaction([...])` round trip: the statements it carried, in order, and the options it was given. */
export interface SentTransaction {
  readonly statements: readonly SentQuery[];
  readonly options: unknown;
}

/**
 * What a test using the query driver queues and reads. A statement awaited on its own plays one reply and is recorded in
 * `statements`; a transaction is recorded in `transactions` (its statements are never run on their own) and plays one
 * reply, the rows of its last statement, with an empty result for each statement before it.
 */
export const queryDriver: {
  statements: SentQuery[];
  transactions: SentTransaction[];
  replies: (() => unknown)[];
} = { statements: [], transactions: [], replies: [] };

export function resetQueryDriver(): void {
  queryDriver.statements.length = 0;
  queryDriver.transactions.length = 0;
  queryDriver.replies.length = 0;
}

export function answerQueryWith(rows: unknown): void {
  queryDriver.replies.push(() => Promise.resolve(rows));
}

/** One result per statement of the next transaction, for a store that reads a statement other than the last. */
class TransactionResults {
  constructor(readonly results: readonly unknown[]) {}
}

export function answerTransactionWith(results: readonly unknown[]): void {
  queryDriver.replies.push(() =>
    Promise.resolve(new TransactionResults(results)),
  );
}

export function failQueryWith(error: unknown): void {
  // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a driver may reject with anything.
  queryDriver.replies.push(() => Promise.reject(error));
}

/** Every statement the store sent, a lone one or one inside a transaction, in the order it was sent. */
export function everySentQuery(): SentQuery[] {
  return [
    ...queryDriver.statements,
    ...queryDriver.transactions.flatMap(({ statements }) => statements),
  ];
}

/** A statement built on the recording driver and not yet sent. */
export interface LazyQuery extends PromiseLike<unknown>, SentQuery {}

function nextReply(): () => unknown {
  const reply = queryDriver.replies.shift();
  if (reply === undefined) throw new Error("the test queued no reply");
  return reply;
}

/** Like Neon's: building a query runs nothing, awaiting it does, and `transaction` takes built queries. */
function lazyQuery(
  strings: TemplateStringsArray,
  values: readonly unknown[],
): LazyQuery {
  const query: SentQuery = { text: strings.join("?"), values };
  return {
    ...query,
    then(onFulfilled, onRejected) {
      queryDriver.statements.push(query);
      return Promise.resolve(nextReply()()).then(onFulfilled, onRejected);
    },
  };
}

/** `sql.query(text, params, options)`: the same lazy statement, whose text is kept as written. */
function lazyTextQuery(
  text: string,
  values: readonly unknown[] = [],
  options?: unknown,
): LazyQuery {
  const query: SentQuery = { text, values, options };
  return {
    ...query,
    then(onFulfilled, onRejected) {
      queryDriver.statements.push(query);
      return Promise.resolve(nextReply()()).then(onFulfilled, onRejected);
    },
  };
}

function transaction(
  queries: readonly SentQuery[],
  options: unknown,
): Promise<unknown[]> {
  queryDriver.transactions.push({
    statements: queries.map(({ text, values }) => ({ text, values })),
    options,
  });
  return Promise.resolve(nextReply()()).then((rows) =>
    rows instanceof TransactionResults
      ? [...rows.results]
      : [...queries.slice(0, -1).map(() => []), rows],
  );
}

function taggedQuery(
  strings: TemplateStringsArray,
  ...values: unknown[]
): LazyQuery {
  return lazyQuery(strings, values);
}

/**
 * The recording driver as a scoped executor's driver, handed over directly: no `neon(…)` is called, so nothing here
 * opens a connection, and each call still lands in `transactions` with the options it was given.
 */
export const mockedScopedDriver: ScopedDriver<LazyQuery> = {
  sql: taggedQuery,
  transaction: (statements, mode) => transaction(statements, mode),
};

/** `@neondatabase/serverless` with `neon` replaced by the recording driver above. */
export function withMockedQueryDriver<Module extends object>(
  original: Module,
): Module {
  return {
    ...original,
    neon: () =>
      Object.assign(taggedQuery, { transaction, query: lazyTextQuery }),
  };
}
