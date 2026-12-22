import { ALLOWED_TEST_DATABASE_NAMES } from "@lemnaria/persistence";
import { describe, expect, it } from "vitest";

import {
  E2E_SERVER_DATABASE_URL_VARIABLE,
  serverDatabaseUrlOf,
} from "./e2e-server-database-url";

const OWNER_PASSWORD = "owner-secret-9f3a";
const APPLICATION_PASSWORD = "application-secret-7c21";

const TEST_URL = `postgres://owner:${OWNER_PASSWORD}@ep-test.example.invalid/lemn_conf_m23_test`;
const APPLICATION_ROLE_URL = `postgres://app_role:${APPLICATION_PASSWORD}@ep-test.example.invalid/lemn_conf_m23_test`;
// A second allowlisted name exists only outside M23's narrowed list (one name, W8a-27); with one name, a different
// database is already refused by the allowlist, so the database-name comparison is exercised only when two exist.
const OTHER_ALLOWED_DATABASE_NAME = ALLOWED_TEST_DATABASE_NAMES.find(
  (name) => name !== "lemn_conf_m23_test",
);
const OTHER_HOST_URL = `postgres://app_role:${APPLICATION_PASSWORD}@ep-elsewhere.example.invalid/lemn_conf_m23_test`;
const NOT_ALLOWLISTED_URL = `postgres://app_role:${APPLICATION_PASSWORD}@ep-test.example.invalid/production_like`;
const UNPARSABLE = `not a url ${APPLICATION_PASSWORD}`;

function refusalOf(serverOverride: string, testUrl = TEST_URL): string {
  try {
    serverDatabaseUrlOf(testUrl, serverOverride);
  } catch (refusal) {
    return refusal instanceof Error ? refusal.message : "";
  }
  throw new Error("expected the override to be refused");
}

describe("the DATABASE_URL the e2e server is started with", () => {
  it("is the test URL, unchanged, when the override is unset", () => {
    expect(serverDatabaseUrlOf(TEST_URL, undefined)).toBe(TEST_URL);
  });

  it.each(["", "   "])(
    "is the test URL, unchanged, when the override is empty (%j)",
    (empty) => {
      expect(serverDatabaseUrlOf(TEST_URL, empty)).toBe(TEST_URL);
    },
  );

  it("is the override when it is another role on the same host and database", () => {
    expect(serverDatabaseUrlOf(TEST_URL, APPLICATION_ROLE_URL)).toBe(
      APPLICATION_ROLE_URL,
    );
  });

  it("is the override even when the roles' query parameters differ, since only host and database are compared", () => {
    const withParameters = `${APPLICATION_ROLE_URL}?sslmode=require`;

    expect(serverDatabaseUrlOf(TEST_URL, withParameters)).toBe(withParameters);
  });

  it.each([
    ["names a different host", OTHER_HOST_URL, /same host and database/],
    [
      "names a database that is not allowlisted",
      NOT_ALLOWLISTED_URL,
      /allows a destructive suite/,
    ],
    [
      "is not a URL at all",
      UNPARSABLE,
      /not a valid Postgres connection string/,
    ],
  ])(
    "refuses an override that %s, naming the variable and showing no value",
    (_case, override, reason) => {
      const message = refusalOf(override);

      expect(message).toContain(E2E_SERVER_DATABASE_URL_VARIABLE);
      expect(message).toMatch(reason);
      for (const secret of [
        OWNER_PASSWORD,
        APPLICATION_PASSWORD,
        "app_role",
        "example.invalid",
        override,
      ]) {
        expect(message).not.toContain(secret);
      }
    },
  );

  it.skipIf(OTHER_ALLOWED_DATABASE_NAME === undefined)(
    "refuses an override that names a different allowlisted database on the same host",
    () => {
      const override = `postgres://app_role:${APPLICATION_PASSWORD}@ep-test.example.invalid/${OTHER_ALLOWED_DATABASE_NAME ?? ""}`;

      expect(refusalOf(override)).toMatch(/same host and database/);
    },
  );

  it("refuses an override that names a different database on the same host", () => {
    const override = `postgres://app_role:${APPLICATION_PASSWORD}@ep-test.example.invalid/lemn_conf_m18_other`;

    expect(refusalOf(override)).toContain(E2E_SERVER_DATABASE_URL_VARIABLE);
  });

  it("refuses, naming TEST_DATABASE_URL and showing no value, when the test URL cannot be read for the comparison", () => {
    const message = refusalOf(APPLICATION_ROLE_URL, UNPARSABLE);

    expect(message).toContain("TEST_DATABASE_URL");
    expect(message).not.toContain(APPLICATION_PASSWORD);
  });
});
