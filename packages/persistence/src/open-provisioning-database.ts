import type { NeonQueryFunction } from "@neondatabase/serverless";

import {
  NO_AGREED_DATABASE_NAME,
  agreedDatabaseNameOf,
  assertConnectionUrlOpens,
  openDatabase,
  parseConnectionUrl,
} from "./open-database.js";
import { readDatabaseUrl } from "./read-database-url.js";

const PROVISIONING_VARIABLE = "PROVISIONING_DATABASE_URL";

/**
 * The deployment has no `PROVISIONING_DATABASE_URL`, so it cannot create an organization. Named apart, as the directory's
 * missing variable is, so that a log line that keeps only a name (`reducedCauseOf` keeps nothing more) still tells an
 * owner's omission from a refused read.
 */
export class ProvisioningDatabaseUrlMissingError extends Error {
  constructor() {
    super(
      `${PROVISIONING_VARIABLE} environment variable is not set. It is the provisioning role's Postgres connection, ` +
        `the only one that may create an organization. Set it in the deployment environment.`,
    );
    this.name = "ProvisioningDatabaseUrlMissingError";
  }
}

/**
 * `PROVISIONING_DATABASE_URL` and `DATABASE_URL` do not name one database on one endpoint, or one of them cannot be
 * read well enough to say so. A slug taken through one would then be free through the other, and a visitor would be
 * given a link that can never work. It names the two variables and shows neither value, nor a host, a database or a role.
 */
export class ProvisioningDatabaseMismatchError extends Error {
  constructor() {
    super(
      `${PROVISIONING_VARIABLE} and DATABASE_URL do not name the same database on the same endpoint, or one of them ` +
        `cannot be compared, so no organization is created under this connection. Neither value is shown.`,
    );
    this.name = "ProvisioningDatabaseMismatchError";
  }
}

/**
 * What the deployment's provisioning connection is, asked without opening anything:
 * - `configured`: the variable is set, a connection can be opened from it, and it names the application's own database
 *   and endpoint;
 * - `not-configured`: the variable is missing or empty (the deployment declares it cannot create an organization);
 * - `misconfigured`: it is set and cannot be opened, or `DATABASE_URL` is missing or unreadable, or the two name another
 *   database or endpoint.
 */
export type ProvisioningConnectionState =
  | "configured"
  | "not-configured"
  | "misconfigured";

/** Never throws and shows no value: it is the surface's switch, asked before any request is served. */
export function provisioningConnectionState(): ProvisioningConnectionState {
  try {
    readCheckedProvisioningDatabaseUrl();
    return "configured";
  } catch (failure) {
    return failure instanceof ProvisioningDatabaseUrlMissingError
      ? "not-configured"
      : "misconfigured";
  }
}

export function isProvisioningConnectionConfigured(): boolean {
  return provisioningConnectionState() === "configured";
}

/**
 * The provisioning role's connection (ADR 0201 decision 1): `connectionUrl` when the caller hands one in (only the live
 * tests do, and they are not asked whether it names the application's database), else `PROVISIONING_DATABASE_URL`, which
 * must name the same database and endpoint as `DATABASE_URL`. This module is the one place the provisioning variable is
 * read: a census test fails on a second reader, so that no code but the provisioning store can create an organization.
 * Resolved per call, so a deployment without the variable refuses where the caller can catch it.
 */
export function openProvisioningDatabase(
  connectionUrl?: string,
): NeonQueryFunction<false, false> {
  return connectionUrl === undefined
    ? openDatabase(readCheckedProvisioningDatabaseUrl(), PROVISIONING_VARIABLE)
    : openDatabase(connectionUrl);
}

/** The variable's value, once it has been read, opened as a connection string and set beside `DATABASE_URL`. */
function readCheckedProvisioningDatabaseUrl(): string {
  const provisioningUrl = readProvisioningDatabaseUrl();
  assertConnectionUrlOpens(provisioningUrl, PROVISIONING_VARIABLE);
  requireTheApplicationsDatabase(provisioningUrl);
  return provisioningUrl;
}

/** No fallback to `DATABASE_URL`: the application's own role cannot create an organization, and must not seem to. */
function readProvisioningDatabaseUrl(): string {
  const value = process.env[PROVISIONING_VARIABLE];
  if (!value) throw new ProvisioningDatabaseUrlMissingError();
  return value;
}

function requireTheApplicationsDatabase(provisioningUrl: string): void {
  const provisioningPlace = placeNamedBy(provisioningUrl);
  const applicationPlace = placeNamedBy(readApplicationDatabaseUrlOrNothing());
  if (
    provisioningPlace === undefined ||
    provisioningPlace !== applicationPlace
  ) {
    throw new ProvisioningDatabaseMismatchError();
  }
}

function readApplicationDatabaseUrlOrNothing(): string {
  try {
    return readDatabaseUrl();
  } catch {
    return "";
  }
}

const POOLER_SUFFIX = "-pooler";

/** The port a connection string reaches when it names none: Postgres's own. */
const DEFAULT_POSTGRES_PORT = "5432";

/**
 * Query parameters that can move a connection somewhere the authority does not say: the session driver reads `host`
 * over the authority, and `hostaddr`, `port` and `options` (`endpoint=<id>` routes a Neon connection) are the other
 * ways a libpq-style string names where it connects. The HTTP driver reads none of them, so the two drivers could reach
 * different places from one string. Compared by the name as the drivers decode it (percent-escapes undone), in any
 * letter case, because one reader may match case-insensitively where another does not.
 */
const PARAMETERS_THAT_MOVE_A_CONNECTION: ReadonlySet<string> = new Set([
  "host",
  "hostaddr",
  "port",
  "options",
]);

/**
 * Neon's workaround for a client without SNI writes the endpoint in front of the password (`endpoint=<id>;<password>`,
 * or `$` for the semicolon), where it can name another endpoint than the host does.
 */
const ENDPOINT_IN_PASSWORD = /^\s*endpoint\s*=/i;

/**
 * The place a connection string reaches, as one comparable string: the endpoint's host, the port and the database. The
 * pooled and the direct forms of one Neon endpoint differ in the first label alone (`ep-name-pooler` and `ep-name`), and
 * are one place. The host is read as the driver reads it, under `http:`, which lower-cases it. The port is the one
 * written, or Postgres's own when none is: a string that writes the default beside one that writes none is one place,
 * and any other port is another. The database is the name every reader agrees on, from the path alone: `dbname=` and
 * `database=` in the query are read by none of them, so they cannot change it. A string whose query holds a parameter
 * that can route it elsewhere (see {@link PARAMETERS_THAT_MOVE_A_CONNECTION}) or whose password names an endpoint, has no place. Other
 * parameters (`sslmode`, `channel_binding`) do not move it and pass. Undefined for a string that is not a connection
 * string every reader of this package agrees on: no name is made up for it, and so it equals nothing, itself included.
 */
function placeNamedBy(connectionUrl: string): string | undefined {
  try {
    assertConnectionUrlOpens(connectionUrl);
    const database = agreedDatabaseNameOf(connectionUrl);
    if (database === NO_AGREED_DATABASE_NAME) return undefined;
    const written = parseConnectionUrl(connectionUrl);
    if (movesTheConnection(written.searchParams)) return undefined;
    if (isEndpointWrittenInPassword(written.password)) return undefined;
    const { hostname } = parseConnectionUrl(
      `http:${connectionUrl.substring(written.protocol.length)}`,
    );
    return JSON.stringify([
      endpointHostOf(hostname),
      written.port || DEFAULT_POSTGRES_PORT,
      database,
    ]);
  } catch {
    return undefined;
  }
}

function movesTheConnection(query: URLSearchParams): boolean {
  return Array.from(query.keys()).some((name) =>
    PARAMETERS_THAT_MOVE_A_CONNECTION.has(name.toLowerCase()),
  );
}

function isEndpointWrittenInPassword(encodedPassword: string): boolean {
  return ENDPOINT_IN_PASSWORD.test(decodeURIComponent(encodedPassword));
}

function endpointHostOf(hostname: string): string {
  const [firstLabel = "", ...otherLabels] = hostname
    .replace(/\.$/, "")
    .split(".");
  const isPooled =
    firstLabel.endsWith(POOLER_SUFFIX) &&
    firstLabel.length > POOLER_SUFFIX.length;
  const endpoint = isPooled
    ? firstLabel.slice(0, -POOLER_SUFFIX.length)
    : firstLabel;
  return [endpoint, ...otherLabels].join(".");
}
