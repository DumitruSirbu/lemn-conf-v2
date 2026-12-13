import { vi } from "vitest";

import type { OrganizationId } from "../../src/organization-directory.js";
import { ScopedExecutor } from "../../src/scoped-executor.js";
import type {
  ExecutionOptions,
  ScopedDriver,
  StatementListBuilder,
  TransactionMode,
} from "../../src/scoped-executor.js";
import { recordedStatement } from "./recording-scoped-executor.js";
import type { RecordedStatement } from "./recording-scoped-executor.js";

/** The one failure ADR 0145 repeats without a driver: a reply with an empty body. */
const EMPTY_REPLY = new SyntaxError("Unexpected end of JSON input");
const FIRST_BACKOFF_MS = 500;

/** What the executor sent for the send a builder was handed: its statements without the context's, and the mode. */
export interface BuiltOnAttempt {
  readonly statements: readonly RecordedStatement[];
  readonly mode: TransactionMode | undefined;
}

/**
 * The statements `build` makes on its first send (`isRetry` false), or on the send that repeats a first one that failed
 * with a transient failure (`isRetry` true). A retry arm runs only on a repeat, so a test that wants to read it asks for
 * the repeat; the executor's backoff is run on fake timers, so it costs no wall-clock time.
 */
export async function builtOnAttempt(
  organizationId: OrganizationId,
  build: StatementListBuilder<RecordedStatement>,
  { isRetry, options }: { isRetry: boolean; options?: ExecutionOptions },
): Promise<BuiltOnAttempt> {
  const sent: BuiltOnAttempt[] = [];
  let failuresLeft = isRetry ? 1 : 0;
  const driver: ScopedDriver<RecordedStatement> = {
    sql: recordedStatement,
    transaction(statements, mode) {
      if (failuresLeft > 0) {
        failuresLeft -= 1;
        return Promise.reject(EMPTY_REPLY);
      }
      sent.push({ statements: statements.slice(1), mode });
      return Promise.resolve(statements.map(() => []));
    },
  };
  const executor = new ScopedExecutor(organizationId, driver);
  vi.useFakeTimers();
  try {
    const running = executor.queryAll(build, options);
    await vi.advanceTimersByTimeAsync(FIRST_BACKOFF_MS);
    await running;
  } finally {
    vi.useRealTimers();
  }
  const [last] = sent.slice(-1);
  if (last === undefined) throw new Error("the executor sent nothing");
  return last;
}
