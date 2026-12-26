import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import type { Organization } from "../src/organization-directory.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import type { PlatformResult } from "../src/platform-organization.js";
import {
  describePlatformResult,
  quoteStrangerText,
} from "../src/platform-organization-report.js";
import { spawnPersistenceCli } from "./support/spawn-persistence-cli.js";

/**
 * Adversarial QA of M23 W6 S1 (platform:org): what reaches an operator's terminal. Three things the author's files do not
 * run: the command through `pnpm` itself (which echoes its arguments before the script reads them), every write's failure
 * as the real command line prints it, and the escaping of a stranger's text over every code point, with its inverse.
 *
 * Nothing here reaches a database: every connection string names a host on `.invalid` (RFC 6761), and `MIGRATION_DATABASE_URL`
 * is always set, so `loadEnvLocal` cannot fill it from a local credential file.
 */
const REPOSITORY_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
const SECRET = "probe-secret-6c1e";
const HOST = "db.example.invalid";
const PROBE_DATABASE = "lemnaria_qa_probe";
const PROBE_URL = `postgres://probe-user:${SECRET}@${HOST}/${PROBE_DATABASE}`;
const PASTED_CONNECTION_STRING = `postgres://probe-user:${SECRET}@${HOST}/d`;
const ESCAPE = "\u001b";
const BELL = "\u0007";

const execFileAsync = promisify(execFile);

const NEWLINE = 0x0a;

/** Whether the text holds a control (C0 but the newline, DEL, C1), a bidi override, or a zero-width character. */
function holdsATerminalAction(text: string): boolean {
  return Array.from(text).some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return (
      (codePoint <= 0x1f && codePoint !== NEWLINE) ||
      (codePoint >= 0x7f && codePoint <= 0x9f) ||
      (codePoint >= 0x200b && codePoint <= 0x200f) ||
      (codePoint >= 0x202a && codePoint <= 0x202e)
    );
  });
}

interface RunOutput {
  readonly exitCode: number;
  readonly everything: string;
}

/** The root script as an operator types it, with an environment that holds nothing of this machine's. */
async function runThroughPnpm(args: readonly string[]): Promise<RunOutput> {
  try {
    const { stdout, stderr } = await execFileAsync("pnpm", [...args], {
      cwd: REPOSITORY_ROOT,
      env: {
        PATH: process.env["PATH"] ?? "",
        HOME: process.env["HOME"] ?? "",
        MIGRATION_DATABASE_URL: PROBE_URL,
      },
      timeout: 60_000,
    });
    return { exitCode: 0, everything: `${stdout}${stderr}` };
  } catch (error) {
    const failure = error as {
      code?: number;
      stdout?: string;
      stderr?: string;
    };
    return {
      exitCode: failure.code ?? 1,
      everything: `${failure.stdout ?? ""}${failure.stderr ?? ""}`,
    };
  }
}

describe("platform:org through pnpm, which prints the arguments before the script can refuse them", () => {
  it("with --silent, does not print a connection string pasted where the environment belongs (the form the usage line and the runbook give)", async () => {
    const run = await runThroughPnpm([
      "--silent",
      "platform:org",
      PASTED_CONNECTION_STRING,
      "list",
    ]);

    expect(run.exitCode).toBe(1);
    expect(run.everything).toContain("is not a plain name");
    expect(run.everything).not.toContain(SECRET);
    expect(run.everything).not.toContain(HOST);
  });

  it("with --silent, does not hand the terminal an escape or a bell typed into the slug", async () => {
    const run = await runThroughPnpm([
      "--silent",
      "platform:org",
      PROBE_DATABASE,
      "suspend",
      `acme${ESCAPE}]0;PWNED${BELL}`,
    ]);

    expect(run.exitCode).toBe(1);
    expect(run.everything).not.toContain(ESCAPE);
    expect(run.everything).not.toContain(BELL);
  });

  it("with --silent, prints the refusal and nothing else: no echo of the arguments, no ERR_PNPM line (the workaround the runbook can give)", async () => {
    const run = await runThroughPnpm([
      "--silent",
      "platform:org",
      PASTED_CONNECTION_STRING,
      "list",
    ]);

    expect(run.exitCode).toBe(1);
    expect(run.everything).toContain("[platform-org] MigrationExecutionError");
    expect(run.everything).not.toContain(SECRET);
    expect(run.everything).not.toContain(HOST);
    expect(run.everything).not.toContain("ERR_PNPM");
    expect(run.everything).not.toMatch(/^> /m);
  });
});

describe("every action's failure as the real command line prints it, with a host that resolves to nothing", () => {
  const ACTIONS: readonly (readonly [string, readonly string[], RegExp])[] = [
    [
      "list",
      ["list"],
      /^\[platform-org\] MigrationExecutionError: Could not list/,
    ],
    [
      "suspend",
      ["suspend", "acme"],
      /^\[platform-org\] PlatformOutcomeUnknownError: The outcome of suspend/,
    ],
    [
      "reactivate",
      ["reactivate", "acme"],
      /^\[platform-org\] PlatformOutcomeUnknownError: The outcome of reactivate/,
    ],
    [
      "expire-signups",
      ["expire-signups"],
      /^\[platform-org\] PlatformOutcomeUnknownError: The outcome of expire-signups/,
    ],
  ];

  it.each(ACTIONS)(
    "%s: exit 1, one line on stderr, nothing on stdout, no stack, no credential, no host, no cause",
    async (_name, args, firstLine) => {
      const result = await spawnPersistenceCli(
        "src/platform-org.ts",
        [PROBE_DATABASE, ...args],
        { MIGRATION_DATABASE_URL: PROBE_URL },
      );

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toBe("");
      expect(result.stderr).toMatch(firstLine);
      expect(result.stderr.trimEnd().split("\n")).toHaveLength(1);
      for (const marker of [
        SECRET,
        HOST,
        "://",
        "probe-user",
        "ENOTFOUND",
        "    at ",
      ])
        expect(result.stderr).not.toContain(marker);
      expect(result.stderr).not.toContain(PROBE_DATABASE.toUpperCase());
    },
  );

  it("a write that failed names the database it reached and tells the operator to run list, never that nothing changed", async () => {
    const result = await spawnPersistenceCli(
      "src/platform-org.ts",
      [PROBE_DATABASE, "suspend", "acme"],
      { MIGRATION_DATABASE_URL: PROBE_URL },
    );

    expect(result.stderr).toContain(PROBE_DATABASE);
    expect(result.stderr).toContain("Run list");
    expect(result.stderr).not.toMatch(/nothing (was )?(changed|written)/i);
  });

  it.each([
    [
      "an escape sequence in the environment",
      [`${ESCAPE}[2J${ESCAPE}]0;x${BELL}`, "list"],
    ],
    ["a C1 control in the slug", [PROBE_DATABASE, "suspend", "a\u009b2Jb"]],
    ["a right-to-left override in the action", [PROBE_DATABASE, "\u202elist"]],
    [
      "a zero-width space in the slug",
      [PROBE_DATABASE, "reactivate", "a\u200bb"],
    ],
  ])(
    "a refusal for %s prints no byte a terminal would act on, and quotes nothing typed",
    async (_name, args) => {
      const result = await spawnPersistenceCli("src/platform-org.ts", args, {
        MIGRATION_DATABASE_URL: PROBE_URL,
      });

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toBe("");
      expect(holdsATerminalAction(result.stderr)).toBe(false);
    },
  );
});

describe("the environment label, against the database the string names, before anything is sent", () => {
  const URL_NAMING = (databaseName: string): string =>
    `postgres://probe-user:${SECRET}@${HOST}/${databaseName}`;

  it.each([
    ["TEST", "lemn_conf_m23_test"],
    ["Test", "lemn_conf_m23_test"],
    ["lemn_conf_m23_test", "lemn_conf_m23_test"],
    ["production", "lemn_conf_m23_test"],
    ["lemn_conf_m23_tes", "lemn_conf_m23_test"],
    ["lemn_conf_m23_test_", "lemn_conf_m23_test"],
    ["__proto__", "lemn_conf_m23_test"],
    ["constructor", "lemn_conf_m23_test"],
    ["hasOwnProperty", "lemnaria_qa_probe"],
    ["test", "lemn-conf-v2"],
    ["Production", "lemn-conf-v2"],
    ["lemn-conf-v2", "lemn-conf-v2"],
    ["preview", "lemn-conf-v2-preview-x"],
    ["test", "lemn-conf-v2-staging"],
  ])(
    "label %s against a string naming %s: refused with the target mismatch, exit 1, nothing connected, nothing printed on stdout",
    async (label, databaseName) => {
      for (const action of [
        ["suspend", "acme"],
        ["reactivate", "acme"],
        ["expire-signups"],
        ["list"],
      ]) {
        const result = await spawnPersistenceCli(
          "src/platform-org.ts",
          [label, ...action],
          { MIGRATION_DATABASE_URL: URL_NAMING(databaseName) },
        );

        expect(result.exitCode).toBe(1);
        expect(result.stdout).toBe("");
        expect(result.stderr).toContain("MigrationTargetMismatchError");
        expect(result.stderr).not.toContain("Could not");
        expect(result.stderr).not.toContain("PlatformOutcomeUnknownError");
        expect(result.stderr).not.toContain(SECRET);
        expect(result.stderr).not.toContain(HOST);
      }
    },
  );

  it.each([
    ["test", "lemn_conf_m23_test"],
    ["lemnaria_qa_probe", "lemnaria_qa_probe"],
    ["production", "lemn-conf-v2"],
  ])(
    "label %s against a string naming %s passes the check, and what follows is the connection that cannot be made (host on .invalid)",
    async (label, databaseName) => {
      const result = await spawnPersistenceCli(
        "src/platform-org.ts",
        [label, "suspend", "acme"],
        { MIGRATION_DATABASE_URL: URL_NAMING(databaseName) },
      );

      expect(result.stderr).toContain("PlatformOutcomeUnknownError");
      expect(result.stderr).not.toContain("MigrationTargetMismatchError");
    },
  );
});

describe("a command that exits 0 and prints nothing is a command that did nothing", () => {
  it("is not started through a symlink to its folder without saying so: it either runs or it refuses, never a silent success", async () => {
    const folder = mkdtempSync(join(tmpdir(), "qa-m23-w6-"));
    try {
      const link = join(folder, "src-link");
      symlinkSync(resolve(REPOSITORY_ROOT, "packages/persistence/src"), link);

      const result = await spawnPersistenceCli(
        join(link, "platform-org.ts"),
        [PROBE_DATABASE, "suspend", "acme"],
        { MIGRATION_DATABASE_URL: PROBE_URL },
      );

      expect(`${result.stdout}${result.stderr}`).not.toBe("");
      expect(result.exitCode).not.toBe(0);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// A stranger's text: every code point, and the inverse
// ---------------------------------------------------------------------------------------------------------------------

/** Anything but the plain space that a terminal may act on, hide or reorder. */
const NEVER_ON_A_TERMINAL =
  /(?! )[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}]/u;
const MAX_CODE_POINT = 0x10ffff;

describe("quoteStrangerText over every code point", () => {
  it("leaves no character a terminal acts on in the quoted text, and the quoted text reads back as the original, for all 1,114,112 code points", () => {
    const leaks: string[] = [];
    const lost: string[] = [];
    for (let codePoint = 0; codePoint <= MAX_CODE_POINT; codePoint += 1) {
      const original = String.fromCodePoint(codePoint);
      const quoted = quoteStrangerText(original);
      if (NEVER_ON_A_TERMINAL.test(quoted)) leaks.push(codePoint.toString(16));
      if (JSON.parse(quoted) !== original) lost.push(codePoint.toString(16));
    }

    expect({ leaks: leaks.slice(0, 10), lost: lost.slice(0, 10) }).toEqual({
      leaks: [],
      lost: [],
    });
  });

  it("reads back as the original for any string of units, and is one line of printable text", () => {
    const unit = fc.oneof(
      fc.integer({ min: 0, max: 0x9f }),
      fc.integer({ min: 0x2000, max: 0x206f }),
      fc.integer({ min: 0xd800, max: 0xdfff }),
      fc.integer({ min: 0, max: 0xffff }),
    );
    fc.assert(
      fc.property(fc.array(unit, { maxLength: 40 }), (units) => {
        const original = String.fromCharCode(...units);
        const quoted = quoteStrangerText(original);
        return (
          JSON.parse(quoted) === original &&
          !NEVER_ON_A_TERMINAL.test(quoted) &&
          !quoted.includes("\n") &&
          quoted.startsWith('"') &&
          quoted.endsWith('"')
        );
      }),
      { numRuns: 1_000, seed: 20261226 },
    );
  });
});

describe("a whole printed result, whatever the organization's fields hold", () => {
  const hostileText = fc
    .array(
      fc.oneof(
        fc.integer({ min: 0, max: 0x9f }),
        fc.integer({ min: 0x2000, max: 0x206f }),
        fc.integer({ min: 0x20, max: 0x7e }),
        fc.integer({ min: 0, max: 0xffff }),
      ),
      { maxLength: 24 },
    )
    .map((units) => String.fromCharCode(...units));

  const organizationOf = (fields: {
    slug: string;
    displayName: string;
    status: string;
  }): Organization => ({
    id: parseOrganizationId(9),
    kind: "manufacturer",
    ...fields,
  });

  it("prints exactly the lines it promises, each starting with the prefix, none holding a character a terminal acts on", () => {
    fc.assert(
      fc.property(
        hostileText,
        hostileText,
        hostileText,
        (slug, displayName, status) => {
          const organization = organizationOf({ slug, displayName, status });
          const results: readonly [PlatformResult, number][] = [
            [
              {
                kind: "listed",
                organizations: [{ ...organization, isFallback: true }],
              },
              2,
            ],
            [
              {
                kind: "changed",
                action: "suspend",
                organization,
                statusAfter: status,
              },
              2,
            ],
            [{ kind: "unchanged", action: "reactivate", organization }, 1],
            [
              {
                kind: "refused",
                action: "suspend",
                reason: "fallback",
                organization,
              },
              1,
            ],
          ];
          return results.every(([result, lineCount]) => {
            const lines = describePlatformResult(result, "lemn_conf_m23_test");
            return (
              lines.length === lineCount &&
              lines.every(
                (line) =>
                  line.startsWith("[platform-org] lemn_conf_m23_test: ") &&
                  !NEVER_ON_A_TERMINAL.test(line),
              )
            );
          });
        },
      ),
      { numRuns: 1_000, seed: 20261226 },
    );
  });
});
