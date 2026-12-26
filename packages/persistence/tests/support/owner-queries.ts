import { neon } from "@neondatabase/serverless";

import { assertSafeTestDatabaseUrl } from "../../src/test-database-url.js";

/** What a suite outside this package may ask of the owner's connection: this package is the one place a driver appears. */
export interface OwnerQueries {
  query(statement: string, values: unknown[]): Promise<unknown>;
  transaction(
    queries: (transaction: OwnerQueries) => Promise<unknown>[],
  ): Promise<unknown>;
}

/** The owner's queries on a test database: a string that names no allowlisted one is refused before anything is opened. */
export function openOwnerQueries(connectionUrl: string): OwnerQueries {
  assertSafeTestDatabaseUrl(connectionUrl);
  return neon(connectionUrl) as unknown as OwnerQueries;
}
