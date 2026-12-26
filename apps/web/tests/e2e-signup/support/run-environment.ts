import { randomBytes } from "node:crypto";

import { assertSafeTestDatabaseUrl } from "@lemnaria/persistence";

// What a sign-up run needs from its environment, settled once, in the runner's main process, before any server starts:
// the run's marker (every slug the run makes carries it, so cleanup can name exactly what the run made) and the three
// database connections, each proved to name an allowlisted test database (ADR 0006) before anything is written.

/** Every organization and sign-up this suite makes has a slug that starts with this, and no other writer's does. */
export const SLUG_PREFIX_OF_THE_SUITE = "e2esu-";

/** Carries the run's marker from the runner's main process to its workers, and to nothing else. */
export const RUN_MARKER_VARIABLE = "LEMNARIA_E2E_SIGNUP_RUN_MARKER";

export const OWNER_URL_VARIABLE = "TEST_DATABASE_URL";
export const APPLICATION_URL_VARIABLE = "DATABASE_URL";
export const SERVER_URL_VARIABLE = "E2E_SERVER_DATABASE_URL";
export const PROVISIONING_URL_VARIABLE = "PROVISIONING_DATABASE_URL";

const MARKER_RANDOM_BYTES = 3;

/**
 * The run's marker, `e2esu-<six hex>`: made on the first reading, kept in the environment so every later reading, in a
 * worker or in the teardown, answers the same value. A slug is the marker, a hyphen and a short name, so its 40
 * characters at most leave 27 for the name.
 */
export function markerOfThisRun(
  environment: Record<string, string | undefined> = process.env,
): string {
  const existing = environment[RUN_MARKER_VARIABLE];
  if (existing !== undefined && existing !== "") return existing;
  const made = `${SLUG_PREFIX_OF_THE_SUITE}${randomBytes(MARKER_RANDOM_BYTES).toString("hex")}`;
  environment[RUN_MARKER_VARIABLE] = made;
  return made;
}

/** The slug of a name this run makes: the marker, a hyphen, the name. */
export function slugOfTheRun(name: string): string {
  return `${markerOfThisRun()}-${name}`;
}

/**
 * Names only a variable, never a value. The suite writes organizations, so it must hold the owner's connection, the
 * application role's and the provisioning role's, each on a test database.
 */
function requiredVariable(
  environment: Record<string, string | undefined>,
  name: string,
): string {
  const value = environment[name]?.trim();
  if (value === undefined || value === "") {
    throw new Error(
      `${name} is not set. The sign-up run writes organizations, so it needs it, on a test database, and will not start without it.`,
    );
  }
  return value;
}

export interface DatabaseEnvironment {
  /** The application role's connection: the one the `next start` server is given as `DATABASE_URL`. */
  readonly serverUrl: string;
}

/**
 * Settles the run's three connections and proves each names an allowlisted test database. Safe to call again in the same
 * process or in a worker that inherited the result.
 *
 * `assertSafeTestDatabaseUrl` refuses a test database whose name is the one `DATABASE_URL` names: its premise is that
 * `DATABASE_URL` is the application's own database. Here the application role's connection is itself on the test
 * database (it is the role the server must run as, not the owner, so row security applies), so it is moved to
 * `E2E_SERVER_DATABASE_URL` and removed from the runner's environment, where nothing else reads it, before the guard is
 * asked. The guard is then asked of each of the three URLs. `loadEnvLocal` is not called: it could put the
 * application's own `DATABASE_URL` back.
 */
export function settleDatabaseEnvironment(
  environment: Record<string, string | undefined> = process.env,
): DatabaseEnvironment {
  requiredVariable(environment, PROVISIONING_URL_VARIABLE);
  const owner = requiredVariable(environment, OWNER_URL_VARIABLE);
  moveApplicationUrlToServerUrl(environment);
  const serverUrl = requiredVariable(environment, SERVER_URL_VARIABLE);
  if (serverUrl === owner) {
    throw new Error(
      `${SERVER_URL_VARIABLE} names the same connection as ${OWNER_URL_VARIABLE}: the server must run as the application role, not the owner.`,
    );
  }
  for (const url of [
    owner,
    serverUrl,
    requiredVariable(environment, PROVISIONING_URL_VARIABLE),
  ]) {
    assertSafeTestDatabaseUrl(url);
  }
  return { serverUrl };
}

function moveApplicationUrlToServerUrl(
  environment: Record<string, string | undefined>,
): void {
  const application = environment[APPLICATION_URL_VARIABLE];
  if (application === undefined) return;
  const alreadyNamed = environment[SERVER_URL_VARIABLE]?.trim();
  if (alreadyNamed === undefined || alreadyNamed === "") {
    environment[SERVER_URL_VARIABLE] = application;
  }
  Reflect.deleteProperty(environment, APPLICATION_URL_VARIABLE);
}
