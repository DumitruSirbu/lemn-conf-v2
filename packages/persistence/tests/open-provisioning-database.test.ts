import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { InvalidConnectionUrlError } from "../src/open-database.js";
import {
  ProvisioningDatabaseMismatchError,
  ProvisioningDatabaseUrlMissingError,
  isProvisioningConnectionConfigured,
  openProvisioningDatabase,
  provisioningConnectionState,
} from "../src/open-provisioning-database.js";
import {
  FAKE_HOST,
  FAKE_PASSWORD,
  FAKE_USER,
  REFUSED_VALUES,
  WELL_FORMED_UNREACHABLE_VALUE,
  markersFoundOn,
} from "./support/leaked-connection-markers.js";
import {
  NO_ROWS,
  answerWith,
  connectionStringOfTheLastRequest,
  driverRequests,
  installScriptedFetch,
  resetScriptedFetch,
  restoreFetch,
  rowsReply,
} from "./support/scripted-neon-fetch.js";

/**
 * The provisioning role's opener: it reads `PROVISIONING_DATABASE_URL` and no other variable, refuses what it cannot
 * read in the repository's own style (the variable named, the value never shown), and takes an injected string only as
 * the live tests hand one in.
 */
const VARIABLE = "PROVISIONING_DATABASE_URL";
const SHARED_DATABASE = "lemn-shared-db";
const ENDPOINT = "ep-quiet-sun-123456";

interface ConnectionParts {
  readonly user?: string;
  readonly endpoint?: string;
  readonly domain?: string;
  readonly port?: string;
  readonly database?: string;
}

/** A well-formed, unreachable string for one endpoint, with the host written as Neon writes it. */
function connectionValueOf({
  user = FAKE_USER,
  endpoint = ENDPOINT,
  domain = `c-2.${FAKE_HOST}`,
  port = "",
  database = SHARED_DATABASE,
}: ConnectionParts = {}): string {
  const authority = `${user}:${FAKE_PASSWORD}@${endpoint}.${domain}${port}`;
  return `postgres://${authority}/${database}`;
}

/** The provisioning role and the application role: two users, one database on one endpoint. */
const PROVISIONING_VALUE = connectionValueOf({ user: "app_provisioning_fake" });
const APPLICATION_VALUE = connectionValueOf({ user: "app_designs_fake" });
const MARKERS_OF_EITHER_VALUE: readonly string[] = [
  FAKE_HOST,
  FAKE_PASSWORD,
  ENDPOINT,
  SHARED_DATABASE,
  "app_provisioning_fake",
  "app_designs_fake",
];

function thrownBy(open: () => unknown): unknown {
  try {
    open();
  } catch (error) {
    return error;
  }
  throw new Error("the opener did not throw");
}

beforeEach(() => {
  resetScriptedFetch();
  vi.stubEnv("DATABASE_URL", APPLICATION_VALUE);
  vi.stubEnv("MIGRATION_DATABASE_URL", APPLICATION_VALUE);
});

afterEach(() => {
  restoreFetch();
  vi.unstubAllEnvs();
});

describe("openProvisioningDatabase without an injected string", () => {
  it.each(["", undefined])(
    "refuses a missing variable (%j) and names it, and does not fall back to DATABASE_URL",
    (missing) => {
      vi.stubEnv(VARIABLE, missing);

      const failure = thrownBy(() => openProvisioningDatabase());

      expect(failure).toBeInstanceOf(ProvisioningDatabaseUrlMissingError);
      expect((failure as Error).name).toBe(
        "ProvisioningDatabaseUrlMissingError",
      );
      expect((failure as Error).message).toContain(VARIABLE);
      expect(markersFoundOn(failure, [APPLICATION_VALUE])).toEqual([]);
    },
  );

  it.each(REFUSED_VALUES)(
    "refuses a $label, naming the variable it came from and none of the value",
    ({ value }) => {
      vi.stubEnv(VARIABLE, value);

      const failure = thrownBy(() => openProvisioningDatabase());

      expect(failure).toBeInstanceOf(InvalidConnectionUrlError);
      expect((failure as InvalidConnectionUrlError).variableName).toBe(
        VARIABLE,
      );
      expect(markersFoundOn(failure)).toEqual([]);
    },
  );

  it("connects with the provisioning string when the application's is set beside it", async () => {
    vi.stubEnv(VARIABLE, PROVISIONING_VALUE);
    installScriptedFetch();
    answerWith(rowsReply(NO_ROWS));

    await openProvisioningDatabase()`select 1`;

    const [sent] = driverRequests();
    expect(sent?.kind).toBe("query");
    expect(connectionStringOfTheLastRequest()).toBe(PROVISIONING_VALUE);
  });
});

describe("openProvisioningDatabase with an injected string", () => {
  it("refuses a value that is not a connection string without naming any variable, and without reading the environment", () => {
    vi.stubEnv(VARIABLE, PROVISIONING_VALUE);

    const failure = thrownBy(() =>
      openProvisioningDatabase(REFUSED_VALUES[0]?.value ?? ""),
    );

    expect(failure).toBeInstanceOf(InvalidConnectionUrlError);
    expect((failure as InvalidConnectionUrlError).variableName).toBeUndefined();
    expect((failure as Error).message).not.toContain(VARIABLE);
    expect(markersFoundOn(failure)).toEqual([]);
  });

  it("connects with the string it was handed, whatever the environment holds", async () => {
    vi.stubEnv(VARIABLE, "");
    installScriptedFetch();
    answerWith(rowsReply(NO_ROWS));

    await openProvisioningDatabase(WELL_FORMED_UNREACHABLE_VALUE)`select 1`;

    expect(connectionStringOfTheLastRequest()).toBe(
      WELL_FORMED_UNREACHABLE_VALUE,
    );
  });
});

function stubBothVariables(
  provisioning: string | undefined,
  application: string | undefined,
): void {
  vi.stubEnv(VARIABLE, provisioning);
  vi.stubEnv("DATABASE_URL", application);
}

describe("openProvisioningDatabase from the variable: one database", () => {
  it.each([
    [
      "the pooled form of the endpoint beside the direct form",
      connectionValueOf({ endpoint: `${ENDPOINT}-pooler` }),
      connectionValueOf(),
    ],
    [
      "the direct form of the endpoint beside the pooled form",
      connectionValueOf(),
      connectionValueOf({ endpoint: `${ENDPOINT}-pooler` }),
    ],
    [
      "two pooled forms",
      connectionValueOf({ endpoint: `${ENDPOINT}-pooler` }),
      connectionValueOf({ endpoint: `${ENDPOINT}-pooler`, user: "other" }),
    ],
    [
      "a host written in capitals and with a trailing dot",
      connectionValueOf({ endpoint: ENDPOINT.toUpperCase() }),
      connectionValueOf({ domain: `c-2.${FAKE_HOST}.` }),
    ],
    [
      "strings that differ in user, password and query only",
      `${connectionValueOf({ user: "one" })}?sslmode=require`,
      connectionValueOf({ user: "two" }),
    ],
    [
      "the same port written out on both",
      connectionValueOf({ port: ":5432" }),
      connectionValueOf({ port: ":5432", user: "other" }),
    ],
    [
      "Postgres's own port written out beside none",
      connectionValueOf({ port: ":5432" }),
      connectionValueOf(),
    ],
    [
      "no port beside Postgres's own port written out",
      connectionValueOf(),
      connectionValueOf({ port: ":5432" }),
    ],
  ])("opens for %s", async (_name, provisioning, application) => {
    stubBothVariables(provisioning, application);
    installScriptedFetch();
    answerWith(rowsReply(NO_ROWS));

    await openProvisioningDatabase()`select 1`;

    expect(connectionStringOfTheLastRequest()).toBe(provisioning);
  });

  it.each([
    [
      "another database name on one endpoint",
      connectionValueOf(),
      connectionValueOf({ database: "lemn-other-db" }),
    ],
    [
      "a database name that differs in case",
      connectionValueOf(),
      connectionValueOf({ database: SHARED_DATABASE.toUpperCase() }),
    ],
    [
      "another endpoint with the same database name",
      connectionValueOf(),
      connectionValueOf({ endpoint: "ep-other-moon-654321" }),
    ],
    [
      "another endpoint whose name only starts alike",
      connectionValueOf({ endpoint: `${ENDPOINT}0` }),
      connectionValueOf(),
    ],
    [
      "another region of the same endpoint name",
      connectionValueOf(),
      connectionValueOf({ domain: `c-3.${FAKE_HOST}` }),
    ],
    [
      "a pooler marker that is not the end of the first label",
      connectionValueOf({ endpoint: `${ENDPOINT}-pooler-two` }),
      connectionValueOf({ endpoint: `${ENDPOINT}-two` }),
    ],
    [
      "a port written out beside none, which the driver may read differently",
      connectionValueOf({ port: ":80" }),
      connectionValueOf(),
    ],
    ["another port", connectionValueOf({ port: ":6543" }), connectionValueOf()],
  ])("refuses %s", (_name, provisioning, application) => {
    stubBothVariables(provisioning, application);

    const failure = thrownBy(() => openProvisioningDatabase());

    expect(failure).toBeInstanceOf(ProvisioningDatabaseMismatchError);
    expect((failure as Error).name).toBe("ProvisioningDatabaseMismatchError");
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["not a connection string", `${FAKE_PASSWORD} not a url ${FAKE_USER}`],
    ["of another scheme", connectionValueOf().replace("postgres:", "mysql:")],
    [
      "without a database",
      `postgres://${FAKE_USER}:${FAKE_PASSWORD}@${FAKE_HOST}`,
    ],
  ])(
    "refuses a DATABASE_URL that is %s, since nothing can be compared with it",
    (_name, application) => {
      stubBothVariables(PROVISIONING_VALUE, application);

      const failure = thrownBy(() => openProvisioningDatabase());

      expect(failure).toBeInstanceOf(ProvisioningDatabaseMismatchError);
    },
  );

  it("refuses with a message that names the two variables and shows no host, endpoint, database, user or password", () => {
    stubBothVariables(
      PROVISIONING_VALUE,
      connectionValueOf({ database: "lemn-other-db" }),
    );

    const failure = thrownBy(() => openProvisioningDatabase());

    expect((failure as Error).message).toContain(VARIABLE);
    expect((failure as Error).message).toContain("DATABASE_URL");
    expect(
      markersFoundOn(failure, [...MARKERS_OF_EITHER_VALUE, "lemn-other-db"]),
    ).toEqual([]);
  });

  it("names a missing provisioning variable before it looks at DATABASE_URL", () => {
    stubBothVariables("", "");

    expect(thrownBy(() => openProvisioningDatabase())).toBeInstanceOf(
      ProvisioningDatabaseUrlMissingError,
    );
  });

  it("names a refused provisioning string by its variable before it compares it", () => {
    stubBothVariables(REFUSED_VALUES[0]?.value ?? "", APPLICATION_VALUE);

    const failure = thrownBy(() => openProvisioningDatabase());

    expect(failure).toBeInstanceOf(InvalidConnectionUrlError);
    expect((failure as InvalidConnectionUrlError).variableName).toBe(VARIABLE);
  });

  it("does not check a string it was handed, as only the live tests hand one in", async () => {
    vi.stubEnv(VARIABLE, "");
    vi.stubEnv(
      "DATABASE_URL",
      connectionValueOf({ database: "lemn-other-db" }),
    );
    installScriptedFetch();
    answerWith(rowsReply(NO_ROWS));

    await openProvisioningDatabase(PROVISIONING_VALUE)`select 1`;

    expect(connectionStringOfTheLastRequest()).toBe(PROVISIONING_VALUE);
  });
});

describe("provisioningConnectionState, the surface's switch", () => {
  it("is configured for one database on one endpoint, and opens nothing and sends nothing", () => {
    stubBothVariables(PROVISIONING_VALUE, APPLICATION_VALUE);
    installScriptedFetch();

    expect(provisioningConnectionState()).toBe("configured");
    expect(isProvisioningConnectionConfigured()).toBe(true);
    expect(driverRequests()).toEqual([]);
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
  ])("is not-configured when the variable is %s", (_name, provisioning) => {
    stubBothVariables(provisioning, APPLICATION_VALUE);

    expect(provisioningConnectionState()).toBe("not-configured");
    expect(isProvisioningConnectionConfigured()).toBe(false);
  });

  it.each([
    [
      "is refused by the opener",
      REFUSED_VALUES[0]?.value ?? "",
      APPLICATION_VALUE,
    ],
    [
      "names another database than DATABASE_URL",
      connectionValueOf({ database: "lemn-other-db" }),
      APPLICATION_VALUE,
    ],
    ["has DATABASE_URL missing", PROVISIONING_VALUE, ""],
  ])(
    "is misconfigured, never a throw, when the variable %s",
    (_name, provisioning, application) => {
      stubBothVariables(provisioning, application);

      expect(provisioningConnectionState()).toBe("misconfigured");
      expect(isProvisioningConnectionConfigured()).toBe(false);
    },
  );
});

describe("a query that can move the connection: no place, so misconfigured", () => {
  it.each([
    ["host", `?host=other.${FAKE_HOST}`],
    ["HOST in capitals", `?HOST=other.${FAKE_HOST}`],
    ["host with an escaped first letter", `?%68ost=other.${FAKE_HOST}`],
    ["host with no value", "?host"],
    [
      "host among harmless parameters",
      `?sslmode=require&host=other.${FAKE_HOST}`,
    ],
    ["hostaddr", "?hostaddr=192.0.2.1"],
    ["Hostaddr in mixed case", "?HostAddr=192.0.2.1"],
    ["port", "?port=6543"],
    ["port written as the default", "?port=5432"],
    ["options", "?options=endpoint%3Dep-other-moon-654321"],
    ["Options in mixed case", "?Options=endpoint%3Dep-other-moon-654321"],
    ["options with an escaped letter", "?%6Fptions=endpoint%3Dep-x"],
  ])(
    "refuses %s in the provisioning string and in the application's",
    (_name, query) => {
      const moved = `${connectionValueOf()}${query}`;

      expect(
        thrownBy(() => {
          stubBothVariables(moved, APPLICATION_VALUE);
          openProvisioningDatabase();
        }),
      ).toBeInstanceOf(ProvisioningDatabaseMismatchError);
      stubBothVariables(moved, APPLICATION_VALUE);
      expect(provisioningConnectionState()).toBe("misconfigured");
      stubBothVariables(PROVISIONING_VALUE, `${APPLICATION_VALUE}${query}`);
      expect(provisioningConnectionState()).toBe("misconfigured");
      stubBothVariables(moved, moved);
      expect(provisioningConnectionState()).toBe("misconfigured");
    },
  );

  it.each([
    ["sslmode", "?sslmode=require"],
    ["channel_binding", "?channel_binding=require"],
    [
      "both, with application_name",
      "?sslmode=require&channel_binding=require&application_name=z",
    ],
    ["a name that only contains host", "?ghost=1&hosts=2&myport=3&options2=4"],
    ["dbname, which no reader takes as the database", "?dbname=lemn-other-db"],
    [
      "database, which no reader takes as the database",
      "?database=lemn-other-db",
    ],
  ])("still accepts %s", (_name, query) => {
    stubBothVariables(
      `${PROVISIONING_VALUE}${query}`,
      `${APPLICATION_VALUE}${query}`,
    );

    expect(provisioningConnectionState()).toBe("configured");
  });

  it("names none of the refused query in the error", () => {
    stubBothVariables(
      `${PROVISIONING_VALUE}?host=moved-${ENDPOINT}.${FAKE_HOST}`,
      APPLICATION_VALUE,
    );

    const failure = thrownBy(() => openProvisioningDatabase());

    expect(failure).toBeInstanceOf(ProvisioningDatabaseMismatchError);
    expect(
      markersFoundOn(failure, [...MARKERS_OF_EITHER_VALUE, "moved-"]),
    ).toEqual([]);
  });
});
