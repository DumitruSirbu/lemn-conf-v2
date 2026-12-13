import { queryDriver } from "./mocked-neon-query-driver.js";
import type { SentQuery } from "./mocked-neon-query-driver.js";

/**
 * The statements a store sent through its scoped executor, in order: each call is one transaction whose first
 * statement sets the organization, and that context statement is not the store's. A statement a store sent on its own
 * (outside any executor) is in `queryDriver.statements` and is not here.
 */
export function statementsSentThroughTheExecutor(): SentQuery[] {
  return queryDriver.transactions.flatMap(({ statements }) =>
    statements.slice(1),
  );
}
