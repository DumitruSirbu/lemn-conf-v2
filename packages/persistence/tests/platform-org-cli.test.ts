import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { spawnPersistenceCli } from "./support/spawn-persistence-cli.js";

/**
 * `src/platform-org.ts` as a child process, as `pnpm platform:org` runs it (plan D1, D2, D5). Every case sets
 * `MIGRATION_DATABASE_URL` to a host on `.invalid` (RFC 6761), so none can reach a database; a case that forgot it would
 * get the helper's refused sentinel.
 */
const SOURCE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../src");
const SCRIPT = "src/platform-org.ts";
const SECRET = "probe-secret-7f3a";
const HOST = "db.example.invalid";
const PRODUCTION_SHAPED = `postgres://probe-user:${SECRET}@${HOST}/lemn-conf-v2`;
const PROBE_DATABASE = "lemnaria_cli_probe";
const PROBE_URL = `postgres://probe-user:${SECRET}@${HOST}/${PROBE_DATABASE}`;

function expectNothingLeaked(...streams: readonly string[]): void {
  for (const stream of streams) {
    for (const secret of [SECRET, HOST, "://"])
      expect(stream).not.toContain(secret);
  }
}

describe("platform-org, refusing its arguments", () => {
  it.each([
    ["no argument", []],
    [
      "an environment that is a pasted connection string",
      [`postgres://probe-user:${SECRET}@${HOST}/d`, "list"],
    ],
    ["an unknown action", [PROBE_DATABASE, "delete"]],
    ["suspend with no slug", [PROBE_DATABASE, "suspend"]],
    ["list with a slug", [PROBE_DATABASE, "list", "acme"]],
    ["a slug in upper case", [PROBE_DATABASE, "suspend", "ACME"]],
    ["an extra argument", [PROBE_DATABASE, "expire-signups", "now"]],
  ])(
    "exits 1 on %s, prints on stderr only and connects to nothing",
    async (_name, args) => {
      const result = await spawnPersistenceCli(SCRIPT, args, {
        MIGRATION_DATABASE_URL: PROBE_URL,
      });

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toBe("");
      expect(result.stderr).toMatch(
        /^\[platform-org\] MigrationExecutionError: /,
      );
      expect(result.stderr).not.toContain("Could not");
      expectNothingLeaked(result.stdout, result.stderr);
    },
  );
});

describe("platform-org, checking the environment before it connects", () => {
  it.each([
    ["list", ["preview", "list"]],
    ["suspend", ["preview", "suspend", "acme"]],
    ["reactivate", ["preview", "reactivate", "acme"]],
    ["expire-signups", ["preview", "expire-signups"]],
  ])(
    "refuses %s declared as preview against a URL naming lemn-conf-v2, exit 1, nothing printed on stdout",
    async (_name, args) => {
      const result = await spawnPersistenceCli(SCRIPT, args, {
        MIGRATION_DATABASE_URL: PRODUCTION_SHAPED,
      });

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toBe("");
      expect(result.stderr).toContain(
        "[platform-org] MigrationTargetMismatchError",
      );
      expect(result.stderr).toContain(
        "do not run it, and run platform:org again instead",
      );
      expect(result.stderr).not.toContain("Could not");
      expectNothingLeaked(result.stdout, result.stderr);
    },
  );

  it("refuses a database name that two readers of the string read differently, whatever the label, before it connects", async () => {
    const escaped = `postgres://probe-user:${SECRET}@${HOST}/lemn%2Dconf-v2`;
    const backslashed = `postgres://probe-user:${SECRET}@${HOST}/lemn-conf-v2\\x`;

    for (const url of [escaped, backslashed]) {
      for (const label of ["production", "lemn-conf-v2"]) {
        const result = await spawnPersistenceCli(
          SCRIPT,
          [label, "suspend", "acme"],
          { MIGRATION_DATABASE_URL: url },
        );

        expect(result.exitCode).toBe(1);
        expect(result.stdout).toBe("");
        expect(result.stderr).toContain(
          "[platform-org] MigrationTargetMismatchError",
        );
        expect(result.stderr).not.toContain("Could not");
        expectNothingLeaked(result.stdout, result.stderr);
      }
    }
  });

  it("refuses a variable that is not set, naming it", async () => {
    const result = await spawnPersistenceCli(SCRIPT, [PROBE_DATABASE, "list"], {
      MIGRATION_DATABASE_URL: "",
    });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("MIGRATION_DATABASE_URL");
  });

  it("passes the check for the database's own name, so what follows is the connection failure, with no secret", async () => {
    const result = await spawnPersistenceCli(SCRIPT, [PROBE_DATABASE, "list"], {
      MIGRATION_DATABASE_URL: PROBE_URL,
    });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(
      "[platform-org] MigrationExecutionError: Could not list the organizations",
    );
    expect(result.stderr).not.toContain("MigrationTargetMismatchError");
    expectNothingLeaked(result.stdout, result.stderr);
  });
});

describe("platform-org, by source order", () => {
  const source = readFileSync(resolve(SOURCE_DIR, "platform-org.ts"), "utf8");
  const body = source.slice(
    source.indexOf("async function runPlatformOrganizationCli"),
  );

  it("reads the whole command line before any variable is read, and checks the environment before it runs anything", () => {
    const parsed = body.indexOf("parsePlatformArguments(");
    const variablesRead = body.indexOf("loadEnvLocal()");
    const checked = source.indexOf(
      "assertDeclaredEnvironmentReaches(",
      source.indexOf("function reachedTarget"),
    );
    const run = body.indexOf("runPlatformCommand(");

    expect(parsed).toBeGreaterThan(-1);
    expect(variablesRead).toBeGreaterThan(parsed);
    expect(checked).toBeGreaterThan(-1);
    expect(run).toBeGreaterThan(body.indexOf("reachedTarget("));
  });

  it("prints a result with console.log and a failure with console.error, and never the error itself", () => {
    expect(body).toContain("console.error(describePlatformFailure(error))");
    expect(body.match(/console\.error\(/g)).toHaveLength(1);
  });
});
