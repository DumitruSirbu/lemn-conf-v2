// The two servers of the overrides-on run, named once for the config that starts them and the spec that opens them.

const DEFAULT_READING_PORT = 4340;

/** The server that reads published translations from the test database. */
export const READING_PORT = Number(
  process.env.E2E_TRANSLATIONS_PORT ?? DEFAULT_READING_PORT,
);

/** The server whose database no resolver answers: the store is down for every request it serves. */
export const UNREACHABLE_PORT = READING_PORT + 1;

export const READING_ORIGIN = `http://localhost:${String(READING_PORT)}`;
export const UNREACHABLE_ORIGIN = `http://localhost:${String(UNREACHABLE_PORT)}`;

/** A customer page that needs no database to render: a sign-in form. */
export const CUSTOMER_PAGE_PATH = "/account/login";
