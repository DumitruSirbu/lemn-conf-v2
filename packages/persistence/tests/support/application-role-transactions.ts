import type { NeonQueryPromise } from "@neondatabase/serverless";

import { openDatabase } from "../../src/open-database.js";
import { refusalVia, rowsVia } from "./application-role-probe.js";
import type {
  FullRefusal,
  OrganizationContext,
  RunTransaction,
} from "./application-role-probe.js";

export {
  INSUFFICIENT_PRIVILEGE,
  ROW_SECURITY_MESSAGE,
} from "./application-role-probe.js";
export type {
  FullRefusal,
  OrganizationContext,
} from "./application-role-probe.js";

/** Sends `statement` as the connection's role: see `refusalVia` for the transaction it builds. */
export function refusalUnderContext(
  connectionUrl: string,
  context: OrganizationContext,
  statement: string,
): Promise<FullRefusal> {
  return refusalVia(transactionsOf(connectionUrl), context, statement);
}

/** The rows of a read sent under `context`: see `rowsVia`. */
export function rowsUnderContext(
  connectionUrl: string,
  context: OrganizationContext,
  query: string,
): Promise<Record<string, unknown>[]> {
  return rowsVia(transactionsOf(connectionUrl), context, query);
}

function transactionsOf(
  connectionUrl: string,
): RunTransaction<NeonQueryPromise<false, false>> {
  const sql = openDatabase(connectionUrl);
  return (build) => sql.transaction((transaction) => build(transaction));
}
