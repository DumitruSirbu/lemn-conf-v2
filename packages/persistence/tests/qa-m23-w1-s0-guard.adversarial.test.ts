import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MigrationTargetMismatchError } from "../src/migration-errors.js";
import { assertDeclaredEnvironmentReaches } from "../src/migration-target.js";
import {
  ALLOWED_TEST_DATABASE_NAMES,
  assertSafeTestDatabaseUrl,
  resolveTestDatabaseUrl,
} from "../src/test-database-url.js";

/**
 * M23 W1 S0, adversarial pass A (commits 3f06f390 and 69839d17). The aim of S0 is that nothing run from M23's branch
 * can reach the shared test databases or M18's, because `0056` there stops M18's suites (the ledger ends ahead of
 * their checkout). `qa-8b-test-database-guard.adversarial.test.ts` and `migration-target.test.ts` pin four names;
 * this drives every database the environments guide records through both guards, and through the URL shapes a pasted
 * connection string takes. Hosts are `.invalid`: the guard parses and never connects.
 */
const M23_TEST_DATABASE = "lemn_conf_m23_test";
const HOST = "ep-qa.example.invalid";

/** Every database the repository's environments guide names, bar M23's own. */
const OTHER_DATABASES = [
  "lemnaria_test",
  "lemn-conf-v2-staging",
  "lemn_conf_m18_test",
  "lemn_conf_m18_dev",
  "lemn_conf_m18_w8a",
  "lemn_conf_m18_drill",
  "lemn-conf-v2",
  "lemn-conf-v2-preview",
] as const;

function urlNaming(databaseName: string, suffix = ""): string {
  return `postgres://owner:secret-pw@${HOST}/${databaseName}${suffix}`;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the test-database guard refuses every other database, however the string is written", () => {
  it.each(OTHER_DATABASES)("refuses %s", (name) => {
    expect(() => {
      assertSafeTestDatabaseUrl(urlNaming(name));
    }).toThrow(/Refusing to run live database tests/);
  });

  it.each([
    [
      "a pooler host",
      `postgres://o:p@ep-qa-pooler.example.invalid/lemn_conf_m18_test`,
    ],
    ["a port", `postgres://o:p@${HOST}:5432/lemn_conf_m18_test`],
    ["a query string", urlNaming("lemn_conf_m18_test", "?sslmode=require")],
    [
      "a dbname parameter that names M23's database",
      urlNaming("lemn_conf_m18_test", `?dbname=${M23_TEST_DATABASE}`),
    ],
    ["a trailing slash", urlNaming("lemn_conf_m18_test", "/")],
    ["an encoded name", urlNaming("lemn_conf_m18_%74est")],
    ["upper case", urlNaming("LEMN_CONF_M18_TEST")],
    ["the postgresql scheme", `postgresql://o:p@${HOST}/lemn_conf_m18_test`],
  ])("refuses M18's test database written with %s", (_how, url) => {
    expect(() => {
      assertSafeTestDatabaseUrl(url);
    }).toThrow();
  });

  it("admits M23's database and only that one", () => {
    expect(ALLOWED_TEST_DATABASE_NAMES).toEqual([M23_TEST_DATABASE]);
    expect(() => {
      assertSafeTestDatabaseUrl(urlNaming(M23_TEST_DATABASE));
    }).not.toThrow();
  });

  it("refuses to derive a test URL from an application URL, since the derived name is not M23's", () => {
    vi.stubEnv("TEST_DATABASE_URL", "");
    vi.stubEnv("DATABASE_URL", urlNaming("lemn-conf-v2-staging"));

    expect(() => resolveTestDatabaseUrl()).toThrow(
      /Refusing to run live database tests/,
    );
  });

  it.each(OTHER_DATABASES)(
    "refuses an override naming %s, and never prints the credential",
    (name) => {
      vi.stubEnv("TEST_DATABASE_URL", urlNaming(name));
      vi.stubEnv("DATABASE_URL", "");

      let message = "";
      try {
        resolveTestDatabaseUrl();
      } catch (refusal) {
        message = refusal instanceof Error ? refusal.message : "";
      }

      expect(message).toMatch(/Refusing to run live database tests/);
      expect(message).not.toContain("secret-pw");
      expect(message).not.toContain(HOST);
    },
  );
});

describe("the migrator refuses every other database under every label", () => {
  const LABELS = ["production", "preview", "test", "staging", "dev", "m23"];

  function refusalOf(environment: string, databaseName: string): unknown {
    try {
      assertDeclaredEnvironmentReaches({ environment, databaseName });
    } catch (refusal) {
      return refusal;
    }
    return undefined;
  }

  it.each(
    OTHER_DATABASES.filter(
      (name) => name !== "lemn-conf-v2" && name !== "lemn-conf-v2-preview",
    ).flatMap((name) => LABELS.map((label) => [name, label] as const)),
  )("refuses %s declared as %s", (name, label) => {
    expect(refusalOf(label, name)).toBeInstanceOf(MigrationTargetMismatchError);
  });

  it.each(OTHER_DATABASES)(
    "refuses %s declared as its own name, the ad-hoc label that is trusted for an unclaimed database",
    (name) => {
      expect(refusalOf(name, name)).toBeInstanceOf(
        MigrationTargetMismatchError,
      );
    },
  );

  it("accepts M23's own database under `test` and under no other label", () => {
    expect(refusalOf("test", M23_TEST_DATABASE)).toBeUndefined();
    for (const label of ["production", "preview", "staging", "m23"]) {
      expect(refusalOf(label, M23_TEST_DATABASE), label).toBeInstanceOf(
        MigrationTargetMismatchError,
      );
    }
  });
});

/**
 * Round 4: every name that starts with `lemn_conf_m18_` is M18's, the four named ones and any made later. The rule is
 * swept over generated suffixes rather than listed, so a name nobody thought of is held to it too.
 */
const M18_PREFIX = "lemn_conf_m18_";
const SUFFIX_CHARACTERS = "abcdefghijklmnopqrstuvwxyz0123456789_-";
const suffixes = fc.stringMatching(/^[a-z0-9_-]{0,24}$/);

function refusalOf(environment: string, databaseName: string): string {
  try {
    assertDeclaredEnvironmentReaches({ environment, databaseName });
  } catch (refusal) {
    expect(refusal).toBeInstanceOf(MigrationTargetMismatchError);
    return (refusal as Error).message;
  }
  return "";
}

describe("the M18 prefix rule, swept", () => {
  it("refuses every name that starts with the prefix, as its own label", () => {
    fc.assert(
      fc.property(suffixes, (suffix) => {
        const name = `${M18_PREFIX}${suffix}`;

        expect(refusalOf(name, name)).toMatch(/shared test database/);
      }),
      { numRuns: 200 },
    );
  });

  it("refuses every name that starts with the prefix under a label that is not its name, and under every listed label", () => {
    fc.assert(
      fc.property(
        suffixes,
        fc.constantFrom("test", "production", "preview", "staging", "other"),
        (suffix, label) => {
          expect(refusalOf(label, `${M18_PREFIX}${suffix}`)).not.toBe("");
        },
      ),
      { numRuns: 200 },
    );
  });

  it("never prints the database it refused, whatever follows the prefix", () => {
    fc.assert(
      fc.property(
        suffixes.filter((suffix) => suffix.length >= 4),
        (suffix) => {
          const name = `${M18_PREFIX}${suffix}`;

          // The label the operator typed is echoed back; the database the URL reaches is not.
          expect(refusalOf(name, name)).toContain(
            "reaches <a database this repository does not list>",
          );
          expect(refusalOf("test", name)).not.toContain(name);
        },
      ),
      { numRuns: 100 },
    );
  });

  it("accepts a name that does not start with the prefix, as its own unclaimed label, one character short of it", () => {
    for (let cut = 1; cut < M18_PREFIX.length; cut += 1) {
      const name = `${M18_PREFIX.slice(0, cut)}x${M18_PREFIX.slice(cut + 1)}tail`;

      expect(refusalOf(name, name), name).toBe("");
    }
  });

  it("accepts a name that only contains the prefix after something else: it is another database, not M18's", () => {
    fc.assert(
      fc.property(
        suffixes,
        fc.constantFrom("x", "my_", "a-", "0"),
        (suffix, before) => {
          const name = `${before}${M18_PREFIX}${suffix}`;

          expect(refusalOf(name, name), name).toBe("");
        },
      ),
      { numRuns: 100 },
    );
  });

  it("accepts the prefix with a different separator and with another letter case, which are other databases", () => {
    for (const name of [
      "lemn_conf_m18-x",
      "LEMN_CONF_M18_x",
      "lemn_conf_m18",
    ]) {
      expect(refusalOf(name, name), name).toBe("");
    }
  });

  it("holds the character set the sweep draws from to the same rule", () => {
    expect(SUFFIX_CHARACTERS).toContain("_");
    expect(refusalOf(`${M18_PREFIX}_`, `${M18_PREFIX}_`)).not.toBe("");
  });
});
