import { afterEach, describe, expect, it, vi } from "vitest";

import { MigrationExecutionError } from "../src/migration-errors.js";
import { assertDeclaredEnvironmentReaches } from "../src/migration-target.js";
import { openApplicationDatabase } from "../src/open-application-database.js";
import {
  readDatabaseUrl,
  readMigrationDatabaseUrl,
} from "../src/read-database-url.js";
import {
  ALLOWED_TEST_DATABASE_NAMES,
  assertSafeTestDatabaseUrl,
  resolveTestDatabaseUrl,
} from "../src/test-database-url.js";

/**
 * REVERT BEFORE M21's MERGE (M21 W3 plan, D3, slice S0). While `0061` and `0062` are unmerged, no run from this branch
 * may reach a database another branch uses: the allowlist holds M21's own test database alone, the migration target
 * check refuses every shared name as a label, and an empty variable is "absent", never a reason to derive a shared name.
 *
 * Connects nowhere: the URLs name `.invalid` hosts, and the guards only parse and refuse.
 */

const M21_TEST_DATABASE = "lemn_conf_m21_test";
const HOST = "ep-s0-guard.example.invalid";
const SHARED_DATABASES = [
  "lemnaria_test",
  "lemn-conf-v2-staging",
  "lemn_conf_m18_test",
  "lemn_conf_m18_dev",
  "lemn_conf_m18_",
  "lemn_conf_m18_w8a",
  "lemn_conf_m23_test",
  "lemn_conf_m23_dev",
  "lemn_conf_m23_",
  "lemn_conf_m23_anything_at_all",
];

const urlNaming = (databaseName: string): string =>
  `postgres://owner:s0-secret@${HOST}/${databaseName}`;

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the allowlist holds M21's own database alone", () => {
  it("lists exactly lemn_conf_m21_test", () => {
    expect(ALLOWED_TEST_DATABASE_NAMES).toEqual([M21_TEST_DATABASE]);
  });

  it("accepts a test URL naming it, as the override and with none set", () => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("TEST_DATABASE_URL", urlNaming(M21_TEST_DATABASE));

    expect(() => {
      assertSafeTestDatabaseUrl(urlNaming(M21_TEST_DATABASE));
    }).not.toThrow();
    expect(resolveTestDatabaseUrl()).toBe(urlNaming(M21_TEST_DATABASE));
  });
});

describe.each(SHARED_DATABASES)("the shared database %s", (databaseName) => {
  it("is refused by the test-URL guard, directly and as the TEST_DATABASE_URL override", () => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("TEST_DATABASE_URL", urlNaming(databaseName));

    expect(() => {
      assertSafeTestDatabaseUrl(urlNaming(databaseName));
    }).toThrow(/not one of the databases this repository allows/);
    expect(() => resolveTestDatabaseUrl()).toThrow(
      /not one of the databases this repository allows/,
    );
  });

  it("is refused by the migration target check as its own label, and under test and preview", () => {
    for (const environment of [databaseName, "test", "preview", "production"]) {
      expect(() => {
        assertDeclaredEnvironmentReaches({ environment, databaseName });
      }).toThrow(/Refusing to proceed/);
    }
  });

  it("is never derived when TEST_DATABASE_URL is empty, whatever DATABASE_URL names", () => {
    vi.stubEnv("TEST_DATABASE_URL", "");
    vi.stubEnv("DATABASE_URL", urlNaming(databaseName));

    expect(new URL(resolveTestDatabaseUrl()).pathname).toBe(
      `/${M21_TEST_DATABASE}`,
    );
  });
});

describe("an empty variable is absent, never a value", () => {
  it("readDatabaseUrl refuses DATABASE_URL set to the empty string", () => {
    vi.stubEnv("DATABASE_URL", "");

    expect(() => readDatabaseUrl()).toThrow(
      /DATABASE_URL environment variable is not set/,
    );
  });

  it("readMigrationDatabaseUrl refuses MIGRATION_DATABASE_URL set to the empty string, as a migration error", () => {
    vi.stubEnv("MIGRATION_DATABASE_URL", "");

    expect(() => readMigrationDatabaseUrl()).toThrow(MigrationExecutionError);
  });

  it("the test resolver treats an empty TEST_DATABASE_URL as no override, and derives from DATABASE_URL", () => {
    vi.stubEnv("TEST_DATABASE_URL", "");
    vi.stubEnv("DATABASE_URL", urlNaming("neondb"));

    expect(new URL(resolveTestDatabaseUrl()).pathname).toBe(
      `/${M21_TEST_DATABASE}`,
    );
  });

  it("the test resolver with both variables empty derives nothing and says DATABASE_URL is missing", () => {
    vi.stubEnv("TEST_DATABASE_URL", "");
    vi.stubEnv("DATABASE_URL", "");

    expect(() => resolveTestDatabaseUrl()).toThrow(
      /DATABASE_URL environment variable is not set/,
    );
  });
});

describe("openApplicationDatabase", () => {
  it("is not handed an empty string by falling back to a DATABASE_URL that is set", () => {
    vi.stubEnv("DATABASE_URL", urlNaming("neondb"));

    expect(() => openApplicationDatabase("")).toThrow();
    expect(() => openApplicationDatabase()).not.toThrow();
  });

  it("with no argument and an empty DATABASE_URL names the missing variable", () => {
    vi.stubEnv("DATABASE_URL", "");

    expect(() => openApplicationDatabase()).toThrow(
      /DATABASE_URL environment variable is not set/,
    );
  });
});
