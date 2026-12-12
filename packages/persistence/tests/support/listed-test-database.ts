import { ALLOWED_TEST_DATABASE_NAMES } from "../../src/test-database-url.js";

const [firstListedName] = ALLOWED_TEST_DATABASE_NAMES;
if (firstListedName === undefined) {
  throw new Error("The test database allowlist is empty.");
}

/** A database name the guard lists, whichever names it lists: for a test that needs a URL the guard accepts. */
export const LISTED_TEST_DATABASE: string = firstListedName;

/** A well-formed URL the guard accepts, with a made-up host and credentials. */
export const LISTED_TEST_URL = `postgresql://owner:secret@host.neon.tech/${LISTED_TEST_DATABASE}`;
