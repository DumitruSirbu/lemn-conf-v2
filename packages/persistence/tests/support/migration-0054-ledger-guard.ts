import { migration0054Version } from "./migration-0054-tables.js";

/** The first migration the W8b live files need applied: the one that enables row-level security. */
export const FIRST_REQUIRED_MIGRATION = migration0054Version();

const LEDGER_SUMMARY_STATEMENT =
  "select current_database() as database_name, max(version)::int as latest from schema_migrations";

/** Runs one statement on the owner's connection and answers its rows. */
export type ReadRows = (
  statement: string,
) => Promise<Record<string, unknown>[]>;

/**
 * Why a run must stop, or `undefined` when the ledger reaches 0054. An empty ledger (`max` is null) and an answer that
 * is not a number are refused too: a bare `latest < 54` is false for both, which would let the run through.
 */
export function ledgerRefusal(
  databaseName: string,
  latest: unknown,
): string | undefined {
  if (typeof latest === "number" && latest >= FIRST_REQUIRED_MIGRATION)
    return undefined;
  return (
    `the ledger of database ${databaseName} ends at ${String(latest)}, below ${String(FIRST_REQUIRED_MIGRATION)}. ` +
    `This file applies no migration; it needs a database where the migration runner has already applied 0054.`
  );
}

/** Refuses, before the file writes or asserts anything, a database whose ledger stops short of 0054. */
export async function refuseUnlessMigration0054IsApplied(
  readRows: ReadRows,
  label: string,
): Promise<void> {
  const [row] = await readRows(LEDGER_SUMMARY_STATEMENT);
  const refusal = ledgerRefusal(
    String(row?.["database_name"]),
    row?.["latest"],
  );
  if (refusal !== undefined) {
    throw new Error(
      `Refusing to run ${label}: ${refusal} Nothing was written.`,
    );
  }
}
