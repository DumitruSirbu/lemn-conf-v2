// A synchronous sweep that runs past a minute kills the vitest run, not just its own test: the worker cannot read the
// main process's reply to its task-status call while its loop is blocked, and vitest's fixed 60 s RPC timeout then
// reports `Timeout calling "onTaskUpdate"` as an unhandled error (docs/best-practices/ci-and-local-gates.md, "A
// synchronous block of a minute fails the `test` job"). Collection-time work in a `describe` body and a `beforeAll`
// are blocks too. The same helper as the domain package's, since this package does not import that one's tests.

/** Taken when this module loads, before any test installs fake timers, which replace `setImmediate` on the global. */
const realSetImmediate = globalThis.setImmediate;

/** Lets the worker process its pending I/O and timers before the caller continues, under fake timers too. */
export function yieldToTheEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    realSetImmediate(resolve);
  });
}

/** How many rows a sweep takes between yields: a few milliseconds of work each on a developer's machine. */
export const ROWS_PER_YIELD = 20;

/** `flatMap` that lets the event loop run between chunks of `ROWS_PER_YIELD` rows. */
export async function flatMapYielding<Row, Result>(
  rows: readonly Row[],
  pick: (row: Row) => readonly Result[],
): Promise<Result[]> {
  const picked: Result[] = [];
  for (const [index, row] of rows.entries()) {
    picked.push(...pick(row));
    if ((index + 1) % ROWS_PER_YIELD === 0) await yieldToTheEventLoop();
  }
  return picked;
}
