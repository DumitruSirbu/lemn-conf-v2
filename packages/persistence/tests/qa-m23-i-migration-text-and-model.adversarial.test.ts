import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import type { MigrationFile } from "../src/migration-files.js";
import { executableStatementsOf } from "../src/migration-safety.js";
import {
  PLATFORM_WINDOW_CHECK_NAME,
  upsertPlatformHitsStatement,
} from "../src/platform-rate-limit-statements.js";
import {
  collapseWhitespace,
  readRepositoryFile,
} from "./support/m18-runbook-text.js";
import {
  CONTRACT_SUITE_ERA,
  COUNTER_DELETE_SUITE_ERA,
  PLATFORM_COUNTER_SUITE_ERA,
  PLATFORM_PRUNE_SUITE_ERA,
  QA_8E_ERA,
  TOTALS_SUITE_ERA,
  W7_PRUNE_JOB_COUNTS_ERA,
} from "./support/rate-limit-test-eras.js";
import type { RateLimitTestEra } from "./support/rate-limit-test-eras.js";
import { recordedStatement } from "./support/recording-scoped-executor.js";
import { SECTION_5 } from "./support/qa-m23-w2-s2-row-model.js";

/**
 * Slice I, read as text (no database): the independent row model of the S2 QA, which was checked against the plan's
 * own SQL, is here checked against the migration file itself, so plan, file and model form a triangle and not a chain.
 * Then the pieces the dev's text tests leave to the live files: the policy against `0054`'s, the window check against the
 * statement that trips it, and the eras the platform live suites write their windows in.
 */
const SETTINGS_FILE = "0057_create_organization_settings.sql";
const PLATFORM_FILE = "0058_create_platform_rate_limit_counters.sql";
const RLS_FILE = "0054_enable_row_level_security.sql";

const migrations = readMigrationFiles();

function migrationNamed(fileName: string): MigrationFile {
  const found = migrations.find((candidate) => candidate.fileName === fileName);
  if (found === undefined) throw new Error(`no migration named ${fileName}`);
  return found;
}

const settingsSql = collapseWhitespace(migrationNamed(SETTINGS_FILE).sql);

function planSection5Sql(): string {
  const plan = readRepositoryFile(
    "docs/milestones/M23-W2-settings-and-languages-plan.md",
  );
  const start = plan.indexOf("## 5. Migration `0057`");
  const fenceStart = plan.indexOf("```sql", start);
  const fenceEnd = plan.indexOf("```", fenceStart + 6);
  expect(start, "section 5 of the plan").toBeGreaterThanOrEqual(0);
  return collapseWhitespace(plan.slice(fenceStart + 6, fenceEnd));
}

/** The expression of one named check, from `constraint <name> check (` to its balanced closing parenthesis. */
function checkExpressionOf(sql: string, name: string): string {
  const opening = `constraint ${name} check (`;
  const begin = sql.indexOf(opening);
  expect(begin, `${name} is declared`).toBeGreaterThanOrEqual(0);
  let depth = 1;
  let position = begin + opening.length;
  while (depth > 0 && position < sql.length) {
    const here = sql.charAt(position);
    if (here === "(") depth += 1;
    if (here === ")") depth -= 1;
    position += 1;
  }
  return sql.slice(begin + opening.length, position - 1).trim();
}

const CHECK_NAMES = [
  "organization_settings_locales_shape",
  "organization_settings_display_name_length",
  "organization_settings_notification_address_length",
  "organization_settings_default_is_offered",
] as const;

describe("the S2 row model is the migration file, not only the plan", () => {
  it("states the locale bounds, joined pattern and length line the model uses", () => {
    expect(settingsSql).toContain(
      `cardinality(locales) between ${String(SECTION_5.localeCount.least)} and ${String(SECTION_5.localeCount.most)}`,
    );
    expect(settingsSql).toContain(`~ '${SECTION_5.joinedPattern}'`);
    expect(settingsSql).toContain(
      `char_length(array_to_string(locales, ',')) = ${String(SECTION_5.joinedLengthFactor)} * cardinality(locales) - ${String(SECTION_5.joinedLengthOffset)}`,
    );
    expect(settingsSql).toContain("array_ndims(locales) = 1");
    expect(settingsSql).toContain("array_position(locales, null) is null");
  });

  it("states the name and address bounds the model uses, and that the default must be offered", () => {
    expect(settingsSql).toContain(
      `char_length(display_name) between ${String(SECTION_5.displayName.least)} and ${String(SECTION_5.displayName.most)}`,
    );
    expect(settingsSql).toContain(
      `char_length(notification_address) between ${String(SECTION_5.notificationAddress.least)} and ${String(SECTION_5.notificationAddress.most)}`,
    );
    expect(settingsSql).toContain("default_locale = any (locales)");
  });

  it.each(CHECK_NAMES)(
    "has %s with the very expression the plan's section 5 gives it",
    (name) => {
      expect(checkExpressionOf(settingsSql, name)).toBe(
        checkExpressionOf(planSection5Sql(), name),
      );
    },
  );

  it("declares no check beyond the four, so a fifth rule would have to be read by the model first", () => {
    const declared = [
      ...settingsSql.matchAll(/constraint (\w+) check \(/g),
    ].map((match) => match[1] ?? "");

    expect([...declared].sort()).toEqual([...CHECK_NAMES].sort());
  });
});

describe("the policy of 0057 is the canonical policy of 0054", () => {
  const POLICY =
    /create policy organization_isolation on (\w+) (as permissive for all to public using \(.*?\) with check \(.*?\));/g;

  function policiesOf(fileName: string): Map<string, string> {
    const sql = collapseWhitespace(migrationNamed(fileName).sql);
    return new Map(
      [...sql.matchAll(POLICY)].map((match) => [
        match[1] ?? "",
        match[2] ?? "",
      ]),
    );
  }

  it("is written once, on the settings table, and its text equals the text 0054 writes for each of its 27 tables", () => {
    const settings = policiesOf(SETTINGS_FILE);
    const canonical = policiesOf(RLS_FILE);

    expect([...settings.keys()]).toEqual(["organization_settings"]);
    expect(canonical.size).toBe(27);
    expect(new Set(canonical.values()).size).toBe(1);
    expect(settings.get("organization_settings")).toBe(
      [...canonical.values()][0],
    );
  });

  it("is a permissive policy for all commands whose using and with check read the same expression", () => {
    const text = policiesOf(SETTINGS_FILE).get("organization_settings") ?? "";
    const using = /using \((.*)\) with check \((.*)\)$/.exec(text);

    expect(text).toMatch(/^as permissive for all to public using /);
    expect(using?.[1]).toBeDefined();
    expect(using?.[1]).toBe(using?.[2]);
  });
});

describe("0057's act in a break-glass second transaction is the four statements the runbook says act", () => {
  it("ends with enable, force, drop policy and create policy, after a create and two seeds with their contexts", () => {
    const statements = executableStatementsOf(
      migrationNamed(SETTINGS_FILE).sql,
    );

    expect(statements).toHaveLength(11);
    expect(
      statements
        .slice(-4)
        .map((statement) => statement.split(" ").slice(0, 3).join(" ")),
    ).toEqual([
      "alter table organization_settings",
      "alter table organization_settings",
      "drop policy if",
      "create policy organization_isolation",
    ]);
    expect(statements[6]).toMatch(
      /^do \$\$ begin if exists \(select 1 from pg_policy /,
    );
    expect(statements[7]).toMatch(/enable row level security$/);
    expect(statements[8]).toMatch(/force row level security$/);
  });

  it("runs under no transaction of its own, so the runbook's begin and commit wrapper is the only one", () => {
    const sql = migrationNamed(SETTINGS_FILE).sql.toLowerCase();

    expect(sql).not.toMatch(/^\s*(begin|commit|rollback)\b/m);
  });
});

describe("0058's window check and the statement that trips it", () => {
  const platformSql = collapseWhitespace(migrationNamed(PLATFORM_FILE).sql);
  const upsert = collapseWhitespace(
    upsertPlatformHitsStatement(recordedStatement, {
      keys: [],
      starts: [],
      ends: [],
    }).text,
  );

  it("names the constraint the store reads, and the check refuses an empty window strictly", () => {
    expect(checkExpressionOf(platformSql, PLATFORM_WINDOW_CHECK_NAME)).toBe(
      "window_end > window_start",
    );
  });

  it("is tripped by the upsert's else branch, which sets the end to the start, and only by a differing end", () => {
    expect(upsert).toContain(
      "window_end = case when counter.window_end = excluded.window_end then counter.window_end else counter.window_start end",
    );
  });

  it("writes the hit count as one more on a repeat and one on a first hit, which the positive-hits check admits", () => {
    expect(upsert).toContain(
      "select hit.bucket_key, hit.window_start, hit.window_end, 1 from",
    );
    expect(upsert).toContain("hits = counter.hits + 1");
    expect(
      checkExpressionOf(
        platformSql,
        "platform_rate_limit_counters_hits_is_positive",
      ),
    ).toBe("hits > 0");
  });
});

describe("the eras the live rate-limit suites write their windows in", () => {
  const ERAS: readonly (readonly [string, RateLimitTestEra])[] = [
    ["qa-8e", QA_8E_ERA],
    ["contract", CONTRACT_SUITE_ERA],
    ["platform counter", PLATFORM_COUNTER_SUITE_ERA],
    ["counter delete", COUNTER_DELETE_SUITE_ERA],
    ["platform prune", PLATFORM_PRUNE_SUITE_ERA],
    ["totals", TOTALS_SUITE_ERA],
    ["w7 prune", W7_PRUNE_JOB_COUNTS_ERA],
  ];

  it("are each a non-empty span, and no two overlap, because a prune counts every row that ended before its instant", () => {
    for (const [name, era] of ERAS) {
      expect(era.endsAtMs, name).toBeGreaterThan(era.startsAtMs);
    }
    for (const [firstIndex, [firstName, first]] of ERAS.entries()) {
      for (const [secondName, second] of ERAS.slice(firstIndex + 1)) {
        const overlaps =
          first.startsAtMs < second.endsAtMs &&
          second.startsAtMs < first.endsAtMs;
        expect(overlaps, `${firstName} and ${secondName}`).toBe(false);
      }
    }
  });

  it("put the platform prune suite after every other suite that writes the platform table, so its count can name what it reaches", () => {
    const writersOfThePlatformTable = [
      CONTRACT_SUITE_ERA,
      PLATFORM_COUNTER_SUITE_ERA,
    ];

    for (const era of writersOfThePlatformTable) {
      expect(PLATFORM_PRUNE_SUITE_ERA.startsAtMs).toBeGreaterThanOrEqual(
        era.endsAtMs,
      );
    }
  });
});
