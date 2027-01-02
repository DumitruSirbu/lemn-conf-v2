import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  DROPPED_CONSTRAINT_NAMES,
  DROPPED_INDEX_NAMES,
} from "./support/m18-contract-catalogue.js";
import { W6A_VERSION_PLANTING_MARKERS } from "./support/w6a-planting-markers.js";

/**
 * Reads of the source tree, with no database. Each has a control that feeds the detector a case it must flag, so a clean
 * answer over the tree is an answer and not a detector that sees nothing.
 */

const PERSISTENCE_ROOT = fileURLToPath(new URL("..", import.meta.url));
const THIS_FILE = "qa-m18-w8a-source-guards.adversarial.test.ts";
/**
 * What a file that opens the live test database names. Spelled in pieces, because the live-suite census reads any file
 * that names them as a live suite, and this one reads the tree and opens no connection.
 */
const LIVE_DATABASE_WORDS = [
  ["is", "Live", "Test", "Database", "Configured"],
  ["live", "Test", "Database", "Url"],
].map((pieces) => pieces.join(""));
/** The one file whose statement is the defect on purpose, to show its interpreter can fail (its own test says so). */
const DELIBERATE_TEXT_SORT =
  "price-dashboard-row-source.walk.adversarial.test.ts";
/** Spelled in two pieces so this file, whose controls name the word, is not a hit of its own scan. */
const KEPT_WORD = ['"is', 'kept"'].join("-");
const REPOSITORY_ROOT = join(PERSISTENCE_ROOT, "..", "..");

function typescriptFilesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "node_modules" ? [] : typescriptFilesUnder(path);
    }
    return path.endsWith(".ts") || path.endsWith(".tsx") ? [path] : [];
  });
}

function sourceOf(path: string): string {
  return readFileSync(path, "utf8");
}

/** Block and line comments removed, so a name in prose is not mistaken for a name in code. */
function withoutComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
}

function persistenceSourceFiles(): string[] {
  return readdirSync(join(PERSISTENCE_ROOT, "src"), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) => join(PERSISTENCE_ROOT, "src", entry.name));
}

function everyProductionSourceFile(): string[] {
  const packagesDirectory = join(REPOSITORY_ROOT, "packages");
  const packageSources = readdirSync(packagesDirectory, {
    withFileTypes: true,
  })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => {
      const source = join(packagesDirectory, entry.name, "src");
      return readdirSync(join(packagesDirectory, entry.name)).includes("src")
        ? typescriptFilesUnder(source)
        : [];
    })
    .filter((path) => !path.includes(join("persistence", "src", "migrations")));
  return [
    ...packageSources,
    ...typescriptFilesUnder(join(REPOSITORY_ROOT, "apps", "web", "src")),
  ];
}

function nameHitsIn(
  files: readonly string[],
  names: readonly string[],
): string[] {
  return files.flatMap((path) => {
    const code = withoutComments(sourceOf(path));
    return names
      .filter((name) => code.includes(name))
      .map((name) => `${relative(REPOSITORY_ROOT, path)}: ${name}`);
  });
}

describe("no source file names a key that 0048 to 0053 drop", () => {
  it("has a hand-written list of 21 dropped constraints and the one dropped index, so the scan below is not over an empty list", () => {
    expect(DROPPED_CONSTRAINT_NAMES).toHaveLength(21);
    expect(DROPPED_INDEX_NAMES).toEqual(["presets_sort_position_unique"]);
  });

  it("finds a dropped name in code and ignores one in a comment (control)", () => {
    const code = 'const NAME = "contact_submissions_reference_is_unique";';
    const prose =
      "// the old contact_submissions_reference_is_unique is gone\n/* contact_submissions_pkey too */";

    expect(withoutComments(code)).toContain(
      "contact_submissions_reference_is_unique",
    );
    expect(withoutComments(prose)).not.toContain("contact_submissions");
  });

  it("reads source files of the persistence package and of the web app, so the walk below reaches both", () => {
    const files = everyProductionSourceFile().map((path) =>
      relative(REPOSITORY_ROOT, path),
    );

    expect(files.length).toBeGreaterThan(200);
    expect(files).toContain(
      join("packages", "persistence", "src", "neon-account-email-change.ts"),
    );
    expect(
      files.some((file) => file.startsWith(join("apps", "web", "src"))),
    ).toBe(true);
    expect(files.some((file) => file.includes(join("src", "migrations")))).toBe(
      false,
    );
  });

  it("holds in no production source file, outside a comment, one of the dropped constraint or index names", () => {
    expect(
      nameHitsIn(everyProductionSourceFile(), [
        ...DROPPED_CONSTRAINT_NAMES,
        ...DROPPED_INDEX_NAMES,
      ]),
    ).toEqual([]);
  });
});

/** `file: target` for every `on conflict` of every statement text, a targetless one as `file: (none)`. */
function conflictClausesOf(path: string): string[] {
  const code = withoutComments(sourceOf(path)).replace(/\s+/g, " ");
  return [...code.matchAll(/\bon conflict\b\s*(\(([^)]*)\))?/gi)].map(
    (match) =>
      `${relative(join(PERSISTENCE_ROOT, "src"), path)}: ${
        match[2] === undefined ? "(none)" : match[2].replace(/\s+/g, " ").trim()
      }`,
  );
}

/**
 * Every `on conflict` in the persistence package's statements, written out by hand. A target names a key the contracted
 * catalogue still holds: a global key that stays (`token_hash`, `design_id`, the rate-limit window), or a per-organization
 * key `0049` to `0053` promoted. The ten targetless clauses are insert-or-skip statements, where a collision on any
 * unique key reads as "nothing written"; see ADR 0197 (targetless upsert rule). The two ledger inserts absorb any conflict
 * and read again; ADR 0200 records the reversal's.
 */
const EXPECTED_CONFLICT_CLAUSES: readonly string[] = [
  "account-email-change-statements.ts: token_hash",
  "account-kitchen-statements.ts: (none)",
  "account-statements.ts: (none)",
  "account-statements.ts: token_hash",
  "configuration-statements.ts: (none)",
  "configuration-statements.ts: (none)",
  "contact-submission-statements.ts: organization_id, client_request_id",
  "credit-ledger-statements.ts: (none)",
  "credit-ledger-statements.ts: (none)",
  "csp-report-statements.ts: organization_id, slot",
  "daily-allowance-statements.ts: organization_id, account_id, day",
  "design-thumbnail-statements.ts: design_id",
  "kitchen-change-statements.ts: design_id",
  "kitchen-change-statements.ts: organization_id, day_key",
  "kitchen-change-statements.ts: organization_id, day_key, design_id",
  "payment-intent-statements.ts: (none)",
  "payment-intent-statements.ts: (none)",
  "payment-intent-statements.ts: (none)",
  "payment-intent-statements.ts: (none)",
  "payment-intent-statements.ts: organization_id, account_id",
  "platform-rate-limit-statements.ts: bucket_key, window_start",
  "preset-statements.ts: (none)",
  "price-notice-statements.ts: (none)",
  "price-notice-statements.ts: design_id",
  "rate-limit-statements.ts: bucket_key, window_start",
  "sent-kitchen-view-statements.ts: token_hash",
  "session-statements.ts: token_hash",
  "share-link-statements.ts: token_hash",
  "share-link-statements.ts: token_hash",
  "staff-kitchen-actions-statements.ts: design_id",
  "staff-preset-statements.ts: (none)",
  "staff-preset-statements.ts: (none)",
];

describe("no targetless `on conflict` beyond the fourteen written out above", () => {
  it("reads a targetless and a targeted clause apart, and skips one in prose (control)", () => {
    expect(
      /\bon conflict\b\s*(\(([^)]*)\))?/i.exec(
        "insert into t values (1) on conflict do nothing",
      )?.[2],
    ).toBeUndefined();
    expect(
      /\bon conflict\b\s*(\(([^)]*)\))?/i.exec(
        "insert into t values (1) on conflict (a, b) do nothing",
      )?.[2],
    ).toBe("a, b");
  });

  it("holds, in the persistence package's production source, exactly the clauses written out above, file by file", () => {
    const found = persistenceSourceFiles().flatMap(conflictClausesOf).sort();

    expect(found).toEqual([...EXPECTED_CONFLICT_CLAUSES].sort());
  });

  it("writes out exactly fourteen targetless clauses, so a fifteenth cannot be added to the source and the list together", () => {
    expect(
      EXPECTED_CONFLICT_CLAUSES.filter((clause) => clause.endsWith("(none)")),
    ).toHaveLength(14);
  });
});

/** A name that holds a number or an identifier, which sorts differently as text (`10` before `9`); names and dates do not. */
const NUMERIC_ALIAS =
  /(?:^|_)(?:id|number|revision|slot|count|position|ordinal)$/;

/** The numeric columns a statement hands back as text, and the bare names its top-level `order by` sorts. */
function textAliasOrderingsIn(sqlText: string): string[] {
  const aliases = new Set(
    [...sqlText.matchAll(/::text\s+as\s+(\w+)/gi)]
      .map((match) => match[1] ?? "")
      .filter((alias) => NUMERIC_ALIAS.test(alias)),
  );
  return [...sqlText.matchAll(/\border by\s+([^;`]*)/gi)].flatMap((match) => {
    if (parenthesisDepthBefore(sqlText, match.index) !== 0) return [];
    const clause = (match[1] ?? "").split(/\)|\bfor\b|\blimit\b|\bunion\b/i)[0];
    return (clause ?? "")
      .split(",")
      .map((expression) => expression.trim().split(/\s+/)[0] ?? "")
      .filter((name) => /^\w+$/.test(name) && aliases.has(name));
  });
}

function parenthesisDepthBefore(text: string, end: number): number {
  let depth = 0;
  for (let position = 0; position < end; position += 1) {
    if (text[position] === "(") depth += 1;
    if (text[position] === ")") depth -= 1;
  }
  return depth;
}

function statementTextsIn(source: string): string[] {
  return source.split("`").filter((_, index) => index % 2 === 1);
}

describe("no statement sorts a text alias of a column by its bare name", () => {
  it("flags `select id::text as id ... order by id`, and not a qualified or aggregated order (control)", () => {
    expect(
      textAliasOrderingsIn(
        "select id::text as id from organizations order by id",
      ),
    ).toEqual(["id"]);
    expect(
      textAliasOrderingsIn(
        "select organizations.id::text as id from organizations order by organizations.id",
      ),
    ).toEqual([]);
    expect(
      textAliasOrderingsIn(
        "select organization_id::text as organization_id, array_agg(n order by n) from t group by organization_id",
      ),
    ).toEqual([]);
    expect(
      textAliasOrderingsIn(
        "select sequence_number::text as sequence_number from v order by sequence_number desc",
      ),
    ).toEqual(["sequence_number"]);
  });

  it("holds in no statement of the persistence source or of its tests", () => {
    const files = [
      ...persistenceSourceFiles(),
      ...typescriptFilesUnder(join(PERSISTENCE_ROOT, "tests")).filter(
        (path) => !path.endsWith(THIS_FILE),
      ),
    ];
    const findings = files
      .filter((path) => !path.endsWith(DELIBERATE_TEXT_SORT))
      .flatMap((path) =>
        statementTextsIn(withoutComments(sourceOf(path))).flatMap((statement) =>
          textAliasOrderingsIn(statement).map(
            (name) => `${relative(REPOSITORY_ROOT, path)}: order by ${name}`,
          ),
        ),
      );

    expect(files.length).toBeGreaterThan(300);
    expect(findings).toEqual([]);
  });
});

/** The slug markers a suite hands to `createTestOrganizations` and `removeMarkedOrganizations`, read from the tests. */
const ORGANIZATION_MARKER_CONSTANT =
  /\bconst\s+(?:SLUG|RIVAL|SAVED|SEEDED|NO_DRAFT|APPENDED|ACKNOWLEDGED|DELETED|KEPT|FAILURE)_MARKER\s*(?::\s*string\s*)?=\s*"([^"]*)"/g;

function organizationMarkers(): { file: string; marker: string }[] {
  return typescriptFilesUnder(join(PERSISTENCE_ROOT, "tests")).flatMap((path) =>
    [...sourceOf(path).matchAll(ORGANIZATION_MARKER_CONSTANT)].map((match) => ({
      file: relative(PERSISTENCE_ROOT, path),
      marker: match[1] ?? "",
    })),
  );
}

describe("a marker names one suite, so a sweep by one cannot take another's organizations", () => {
  const markers = [
    ...organizationMarkers(),
    ...W6A_VERSION_PLANTING_MARKERS.map((marker) => ({
      file: "support/w6a-planting-markers.ts",
      marker,
    })),
  ];

  it("reads the markers of more than fifty suites, so the checks below are not over an empty list", () => {
    expect(markers.length).toBeGreaterThan(50);
  });

  it("uses no character the sweep's `like` pattern reads as a wildcard", () => {
    for (const { file, marker } of markers) {
      expect(marker, file).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*-$/);
    }
  });

  it("gives no two suites the same marker, and no marker that begins another's", () => {
    const prefixed = markers.flatMap((one, index) =>
      markers
        .filter((other, otherIndex) => otherIndex !== index)
        .filter((other) => other.marker.startsWith(one.marker))
        .map(
          (other) =>
            `${one.file} (${one.marker}) sweeps ${other.file} (${other.marker})`,
        ),
    );

    expect(prefixed).toEqual([]);
  });
});

describe("no live file plants a state the contract forbids and keeps it", () => {
  it("passes `is-kept` to no file that opens the live test database", () => {
    const liveFiles = typescriptFilesUnder(join(PERSISTENCE_ROOT, "tests"))
      .filter((path) => !path.endsWith(THIS_FILE))
      .filter((path) => {
        const source = sourceOf(path);
        return LIVE_DATABASE_WORDS.some((word) => source.includes(word));
      });
    const keptInLiveFiles = liveFiles
      .filter((path) => withoutComments(sourceOf(path)).includes(KEPT_WORD))
      .map((path) => relative(PERSISTENCE_ROOT, path));

    expect(liveFiles.length).toBeGreaterThan(80);
    expect(keptInLiveFiles).toEqual([]);
  });

  it("still passes `is-kept` to the fakes, so the scan above is looking at a word that is used", () => {
    const keptAnywhere = typescriptFilesUnder(join(PERSISTENCE_ROOT, "tests"))
      .filter((path) => !path.endsWith(THIS_FILE))
      .filter((path) => withoutComments(sourceOf(path)).includes(KEPT_WORD))
      .map((path) => relative(PERSISTENCE_ROOT, path));

    expect(keptAnywhere.length).toBeGreaterThanOrEqual(3);
    expect(
      keptAnywhere
        .map((file) => file.replace(/^tests\//, ""))
        .filter(
          (file) =>
            !file.startsWith("support/") &&
            !/^fake-|thumbnail-cross-stamp\.adversarial\.test/.test(file),
        ),
    ).toEqual([]);
  });
});
