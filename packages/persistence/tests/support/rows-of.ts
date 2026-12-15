import type { Client } from "@neondatabase/serverless";

export type Row = Record<string, unknown>;

/**
 * The rows one statement answers on a session. It lives apart from `m18-rehearsal-session.ts` because that module
 * resolves the test database URL when it is imported, which a file run as the application role must never do: there
 * `DATABASE_URL` names the same database the test URL would, and the guard refuses the pair at import.
 */
export async function rowsOf(
  client: Client,
  statement: string,
  values: unknown[] = [],
): Promise<Row[]> {
  return (await client.query(statement, values)).rows as Row[];
}
