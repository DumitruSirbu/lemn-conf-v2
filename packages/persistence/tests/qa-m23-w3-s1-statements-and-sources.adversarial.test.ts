import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  prunePlatformExpiredStatement,
  totalsOfPlatformWindowStatement,
  upsertPlatformHitsStatement,
} from "../src/platform-rate-limit-statements.js";
import {
  pruneExpiredStatement,
  totalsOfWindowStatement,
  upsertHitsStatement,
} from "../src/rate-limit-statements.js";
import { recordedStatement } from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";

/**
 * Adversarial QA of M23 W3 S1, plan section 4 D2 and section 6 (S1: name no organization, drop no `window_end`, break
 * no lock order). The author pins the platform statements' words. This file derives them: the organizations'
 * statements, which ADR 0149 and the live suite vouch for, with the organization's clauses cut out and the table
 * renamed, must be the platform's statements to the word. The organizations' lock order is the one with evidence, so a
 * platform statement that is the same text with the guard removed has that order too. It also reads the package's
 * sources, so a second file naming the table, or a platform file reaching an organization, fails here.
 */

const SOURCE_DIRECTORY = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "src",
);
const ORGANIZATION_ID = 4242;
const KEY = "a".repeat(64);
const START = "2026-10-08T21:00:00.000Z";
const END = "2026-10-09T21:00:00.000Z";
const FIGURE = 5;
const COLUMNS = { keys: [KEY], starts: [START], ends: [END] };
const SCOPE = {
  organizationId: ORGANIZATION_ID,
  sql: recordedStatement,
  isRetry: false,
} as never;

function normalised({ text }: RecordedStatement): string {
  return text.replace(/\s+/g, " ").trim();
}

function replacedOnce(text: string, from: string, to: string): string {
  const occurrences = text.split(from).length - 1;
  if (occurrences !== 1) {
    throw new Error(
      `the organizations' statement holds ${String(occurrences)} copies of "${from}", not the one the derivation cuts`,
    );
  }
  return text.replace(from, to);
}

function withoutOrganization(
  statement: RecordedStatement,
  cuts: readonly (readonly [string, string])[],
): string {
  return cuts.reduce(
    (text, [from, to]) => replacedOnce(text, from, to),
    normalised(statement),
  );
}

const PLATFORM = {
  upsert: upsertPlatformHitsStatement(recordedStatement, COLUMNS),
  prune: prunePlatformExpiredStatement(recordedStatement, END),
  totals: totalsOfPlatformWindowStatement(recordedStatement, {
    startsAt: START,
    endsAt: END,
    figure: FIGURE,
  }),
};

const ORGANIZATIONS = {
  upsert: upsertHitsStatement<RecordedStatement>(SCOPE, COLUMNS),
  prune: pruneExpiredStatement<RecordedStatement>(SCOPE, END),
  totals: totalsOfWindowStatement<RecordedStatement>(SCOPE, {
    startsAt: START,
    endsAt: END,
    figure: FIGURE,
  }),
};

function valuesWithoutOrganization(
  statement: RecordedStatement,
): readonly unknown[] {
  return statement.values.filter((value) => value !== ORGANIZATION_ID);
}

describe("S1 the platform's statements are the organizations' with the organization cut out", () => {
  it("is so for the upsert: the same insert, the same unnest, the same key-and-start order, the same conflict target and end rule", () => {
    const derived = withoutOrganization(ORGANIZATIONS.upsert, [
      [
        "insert into rate_limit_counters as counter (organization_id, ",
        "insert into platform_rate_limit_counters as counter (",
      ],
      ["select ?::bigint, hit.bucket_key", "select hit.bucket_key"],
      [
        " where counter.organization_id = excluded.organization_id returning",
        " returning",
      ],
    ]);

    expect(normalised(PLATFORM.upsert)).toBe(derived);
    expect(PLATFORM.upsert.values).toEqual(
      valuesWithoutOrganization(ORGANIZATIONS.upsert),
    );
  });

  it("is so for the prune: the same locking read in the same order, and the same delete of exactly those rows", () => {
    const derived = withoutOrganization(ORGANIZATIONS.prune, [
      [
        "from rate_limit_counters where organization_id = ?::bigint and window_end",
        "from platform_rate_limit_counters where window_end",
      ],
      [
        "delete from rate_limit_counters as counter",
        "delete from platform_rate_limit_counters as counter",
      ],
      [
        "where counter.organization_id = ?::bigint and counter.bucket_key",
        "where counter.bucket_key",
      ],
    ]);

    expect(normalised(PLATFORM.prune)).toBe(derived);
    expect(PLATFORM.prune.values).toEqual(
      valuesWithoutOrganization(ORGANIZATIONS.prune),
    );
  });

  it("is so for the totals read: the same three numbers over the rows of exactly one window, by start and end", () => {
    const derived = withoutOrganization(ORGANIZATIONS.totals, [
      [
        "from rate_limit_counters where organization_id = ?::bigint and window_start",
        "from platform_rate_limit_counters where window_start",
      ],
    ]);

    expect(normalised(PLATFORM.totals)).toBe(derived);
    expect(PLATFORM.totals.values).toEqual(
      valuesWithoutOrganization(ORGANIZATIONS.totals),
    );
  });

  it("drops no end: the window end is in the insert, in the conflict rule and in both reads' conditions", () => {
    expect(normalised(PLATFORM.upsert)).toContain("window_end");
    expect(normalised(PLATFORM.prune)).toContain("window_end <= ?");
    expect(normalised(PLATFORM.totals)).toContain("window_end = ?");
  });

  it("names the same two columns in the same direction in the upsert's order by and the prune's locking order by (what the text says; that Postgres takes an insert's rows in that order is observed, not documented: ADR 0149)", () => {
    const orderOf = (text: string): string[] =>
      [
        ...text.matchAll(/order by ([a-z_., ]+?)(?= on conflict| for update)/g),
      ].map((match) => (match[1] ?? "").replace(/hit\./g, ""));

    expect(orderOf(normalised(PLATFORM.upsert))).toEqual([
      "bucket_key, window_start",
    ]);
    expect(orderOf(normalised(PLATFORM.prune))).toEqual([
      "bucket_key, window_start",
    ]);
    expect(normalised(PLATFORM.upsert)).not.toMatch(/ desc\b/);
    expect(normalised(PLATFORM.prune)).not.toMatch(
      / desc\b|skip locked|nowait/,
    );
  });
});

/** The code of a source with its block and line comments cut: a header may name what the code must not. */
function codeOf(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

function sourceFiles(): { name: string; code: string }[] {
  return readdirSync(SOURCE_DIRECTORY)
    .filter((name) => name.endsWith(".ts"))
    .map((name) => ({
      name,
      code: codeOf(readFileSync(join(SOURCE_DIRECTORY, name), "utf8")),
    }));
}

const PLATFORM_FILES = [
  "platform-rate-limit-statements.ts",
  "neon-platform-rate-limit-store.ts",
  "fake-platform-rate-limit-store.ts",
  "rate-limit-replies.ts",
];

describe("S1 the package's sources keep the platform's counter apart from every organization's", () => {
  it("names platform_rate_limit_counters in the statements file alone, outside a migration of its own number", () => {
    const naming = sourceFiles()
      .filter(({ code }) => /\bplatform_rate_limit_counters\b/.test(code))
      .map(({ name }) => name);
    const migrations = readdirSync(join(SOURCE_DIRECTORY, "migrations")).filter(
      (name) =>
        name.endsWith(".sql") &&
        /\bplatform_rate_limit_counters\b/.test(
          readFileSync(join(SOURCE_DIRECTORY, "migrations", name), "utf8"),
        ),
    );

    expect(naming).toEqual(["platform-rate-limit-statements.ts"]);
    expect(migrations.every((name) => name.startsWith("0058_"))).toBe(true);
  });

  it("lets no platform file name an organization, a row-security context, an executor of one or the organizations' table", () => {
    const forbidden =
      /organization|org_id|set_config|scoped-executor|scopedExecutor|job-scoped|\bapp\./i;
    const bareOrganizationsTable = /(?<!platform_)\brate_limit_counters\b/;

    for (const { name, code } of sourceFiles()) {
      if (!PLATFORM_FILES.includes(name)) continue;
      expect(code, name).not.toMatch(forbidden);
      expect(code, name).not.toMatch(bareOrganizationsTable);
    }
  });

  it("is reached through the one store: no file but the Neon platform store imports the platform statements", () => {
    const importing = sourceFiles()
      .filter(({ code }) => code.includes("platform-rate-limit-statements"))
      .map(({ name }) => name);

    expect(importing).toEqual(["neon-platform-rate-limit-store.ts"]);
  });

  it("is exported from the package's index by name, the fake and the Neon store and nothing else of the platform's counter", () => {
    const index = readFileSync(join(SOURCE_DIRECTORY, "index.ts"), "utf8");
    const exportedFromPlatformFiles = [
      ...index.matchAll(
        /export \{ (\w+) \} from "\.\/(\w+-platform-rate-limit-store|platform-rate-limit-\w+)\.js";/g,
      ),
    ].map((match) => [match[1], match[2]]);

    expect(exportedFromPlatformFiles).toEqual([
      ["FakePlatformRateLimitStore", "fake-platform-rate-limit-store"],
      ["NeonPlatformRateLimitStore", "neon-platform-rate-limit-store"],
    ]);
    expect(index).not.toMatch(/platform-rate-limit-exports/);
    expect(readdirSync(SOURCE_DIRECTORY)).not.toContain(
      "platform-rate-limit-exports.ts",
    );
  });
});
