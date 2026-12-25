import { NeonDbError } from "@neondatabase/serverless";

import { queryDriver } from "./mocked-neon-query-driver.js";
import type { SentQuery } from "./mocked-neon-query-driver.js";

/** What the entitlement stores' statement suites share over the mocked query driver. */
export function coldStartRefusal(): NeonDbError {
  return new NeonDbError(
    'Server error (HTTP status 500): {"message":"Couldn\'t connect to compute node","neon:retryable":true}',
  );
}

export function emptyReply(): SyntaxError {
  return new SyntaxError("Unexpected end of JSON input");
}

/** Every statement a call sent, after the executor's context statement. */
export function sentStatements(): SentQuery[] {
  return queryDriver.transactions.flatMap(({ statements }) =>
    statements.slice(1),
  );
}
