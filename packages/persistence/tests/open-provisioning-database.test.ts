import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { InvalidConnectionUrlError } from "../src/open-database.js";
import {
  ProvisioningDatabaseUrlMissingError,
  openProvisioningDatabase,
} from "../src/open-provisioning-database.js";
import {
  REFUSED_VALUES,
  WELL_FORMED_UNREACHABLE_VALUE,
  markersFoundOn,
  wellFormedUnreachableValueFor,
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
const PROVISIONING_VALUE = wellFormedUnreachableValueFor(
  "lemn-provisioning-db",
);
const APPLICATION_VALUE = wellFormedUnreachableValueFor("lemn-application-db");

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
