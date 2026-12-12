#!/usr/bin/env node
//
// On M18's branch, CI's live suites must reach M18's own test database and no other (M18 plan, gates E3 and E4).
// The composite action .github/actions/m18-test-database runs this before them, only on M18's branch: it fails unless TEST_DATABASE_URL names
// `lemn_conf_m18_test`, and on success prints the one line that shows it did. A message never carries any part of
// the connection value, and a refusal does not name the database it found.

import { URL, fileURLToPath } from "node:url";

export const M18_TEST_DATABASE = "lemn_conf_m18_test";

/** Says only that the value is not M18's database, and why in general terms. Never quotes the value. */
export class WrongDatabaseError extends Error {
  name = "WrongDatabaseError";
}

/** The line to print when `value` names M18's test database; throws `WrongDatabaseError` otherwise. */
export function reachedDatabaseLine(value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new WrongDatabaseError("TEST_DATABASE_URL is not set.");
  }
  const url = parsedOrUndefined(value.trim());
  if (url === undefined) {
    throw new WrongDatabaseError("TEST_DATABASE_URL is not a connection URL.");
  }
  if (url.searchParams.has("dbname")) {
    throw new WrongDatabaseError(
      "TEST_DATABASE_URL carries a dbname parameter, which libpq reads in place of the path, so the name in the path is not proof.",
    );
  }
  if (url.pathname.slice(1) !== M18_TEST_DATABASE) {
    throw new WrongDatabaseError(
      `TEST_DATABASE_URL does not name ${M18_TEST_DATABASE}, the only database M18's branch may reach.`,
    );
  }
  return `TEST_DATABASE_URL names "${M18_TEST_DATABASE}"`;
}

function parsedOrUndefined(value) {
  try {
    return new URL(value);
  } catch {
    return undefined;
  }
}

function main() {
  try {
    console.log(reachedDatabaseLine(process.env.TEST_DATABASE_URL));
  } catch (error) {
    if (!(error instanceof WrongDatabaseError)) throw error;
    console.error(`[assert-m18-test-database] ${error.message}`);
    process.exitCode = 1;
  }
}

const invokedPath = process.argv[1];
if (
  invokedPath !== undefined &&
  fileURLToPath(import.meta.url) === invokedPath
) {
  main();
}
