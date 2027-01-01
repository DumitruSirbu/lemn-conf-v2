import { describe, expect, it } from "vitest";

import { ATTENDED_MIGRATIONS } from "../src/attended-migrations.js";
import { pendingAttendedMigrations } from "../src/attended-pending-check.js";
import { readMigrationFiles } from "../src/migration-files.js";
import type { MigrationFile } from "../src/migration-files.js";
import {
  REQUIRED_DESIGN_COLUMNS,
  describeDeployedSchemaStatus,
} from "../src/migration-status.js";
import { planPendingMigrations } from "../src/migration-plan.js";
import {
  collapseWhitespace,
  fencedBlocksOf,
  readRepositoryFile,
  textBetween,
} from "./support/m18-runbook-text.js";
import {
  TENANT_TABLES,
  TENANT_TABLES_ADDED_AFTER_M18,
} from "./support/tenant-tables.js";

/**
 * M21 W3 slices S2c and S2d, adversarial (no database): what the grants runbook and the break-glass runbook quote, count
 * or name is checked against the code and the files they quote it from, so a sentence the owner is told to expect that
 * the code no longer says turns red here and not at the owner's terminal. Everything is read as text or computed from the
 * repository's own functions; nothing here asserts what a database would answer.
 */
const GRANTS_PATH =
  "docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md";
const BREAK_GLASS_PATH = "docs/runbooks/m18-break-glass.md";
const DEPLOY_ORDER_PATH = "docs/runbooks/m18-deploy-order.md";
const PRIVILEGE_TEST_PATH =
  "packages/persistence/tests/application-role-privileges.test.ts";
const M21_HEADING =
  "## For `0061_create_daily_allowance_usage.sql` and `0062_create_account_premium_passes.sql` (M21 wave W3, added 2026-12-26)";
const LEDGER_AT_M23 = 60;
const M18_TABLE_COUNT = 27;
const PER_TABLE_STATEMENTS_BEFORE_0055 = 2;
const PER_TABLE_STATEMENTS_AFTER_0055 = 3;

const grantsRunbook = readRepositoryFile(GRANTS_PATH);
const m21Section = grantsRunbook.slice(grantsRunbook.indexOf(M21_HEADING));
const flatSection = collapseWhitespace(m21Section);
const breakGlass = readRepositoryFile(BREAK_GLASS_PATH);
const allFiles = readMigrationFiles();
// The section speaks of the ledger M21 left, so a later migration is not part of what it claims.
const files = allFiles.filter(({ version }) => version <= 62);

describe("the grants runbook's section is one section and nothing after it belongs to another", () => {
  it("starts once and runs to the end of the file, so every extraction below reads only M21's text", () => {
    expect(grantsRunbook.split(M21_HEADING)).toHaveLength(2);
    expect(m21Section).not.toMatch(/^## (?!For `0061_)/m);
  });
});

describe("the ledger the preconditions expect is the one the files give", () => {
  it("has contiguous versions 1 to 62, so 'highest 60 and applied 60' is the ledger of a database at 0060", () => {
    expect(files.map(({ version }) => version)).toEqual(
      Array.from({ length: files.length }, (_unused, index) => index + 1),
    );
    expect(files.at(-1)?.version).toBe(62);
    expect(flatSection).toContain("Expect highest = 60 and applied = 60");
  });

  it("reads `behind` by exactly the two files at a ledger of 60, with the sentence the runbook quotes", () => {
    const report = describeDeployedSchemaStatus(
      files,
      readingAtLedger(LEDGER_AT_M23),
    );

    expect(report.outcome).toBe("behind");
    const quoted =
      /\*"(This database is behind by 2 migration\(s\): [^"]*?)"\*/.exec(
        flatSection,
      )?.[1];
    expect(quoted).toBeDefined();
    expect(report.detail).toContain((quoted ?? "").replace(/\.$/, ""));
  });

  it("reads `level` at 62 and `behind` by one at 61, so the failed-apply paragraph is true", () => {
    expect(
      describeDeployedSchemaStatus(files, readingAtLedger(62)).outcome,
    ).toBe("level");
    const at61 = describeDeployedSchemaStatus(files, readingAtLedger(61));
    expect(at61.outcome).toBe("behind");
    expect(at61.detail).toContain("behind by 1 migration(s): 0062_");
    expect(flatSection).toContain("`0061` applied and `0062` did not");
  });

  it("names both files as attended and pending at 60, and only 0062 at 61, as step 0 and 2 expect", () => {
    const pendingAt = (version: number) =>
      pendingAttendedMigrations(
        files,
        { kind: "present", applied: appliedThrough(version) },
        ATTENDED_MIGRATIONS,
      ).map(({ version: pending }) => pending);

    expect(pendingAt(60)).toEqual([61, 62]);
    expect(pendingAt(61)).toEqual([62]);
    expect(pendingAt(62)).toEqual([]);
  });

  it("quotes, for a checkout older than the database, the planner's own sentence word for word", () => {
    const olderCheckout = files.filter(({ version }) => version <= 60);
    let message = "";
    try {
      planPendingMigrations(olderCheckout, appliedThrough(62));
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    const quote = collapseWhitespace(
      textBetween(
        m21Section,
        "refuses with `MigrationSequenceError`:",
        "- `migrate:status` from `main`",
      )
        .split("\n")
        .map((line) => line.replace(/^>\s?/, ""))
        .join("\n"),
    );

    expect(message).not.toBe("");
    expect(quote).toBe(collapseWhitespace(message));
  });
});

describe("the preflight is the only guard against a table of the same name that already exists", () => {
  it("stops, in step 1, when either table exists, because `create table if not exists` would pass over it and leave it without the checks and the key", () => {
    const step1 = textBetween(
      m21Section,
      "**1. Preflight, as the owner role,**",
      "**2. Apply, from the named commit.**",
    );

    expect(collapseWhitespace(step1)).toContain("either table already exists");
    expect(collapseWhitespace(step1)).toContain(
      "`create table if not exists` passes over a table of the same name",
    );
    expect(step1).toContain("to_regclass('public.daily_allowance_usage')");
    expect(step1).toContain("to_regclass('public.account_premium_passes')");
  });
});

describe("the privilege test cases step 4 and step 7 name exist, word for word", () => {
  const privilegeTest = readRepositoryFile(PRIVILEGE_TEST_PATH);
  const titles = [...privilegeTest.matchAll(/^\s*"([^"\n]+)",?\s*$/gm)].map(
    (match) => match[1] ?? "",
  );
  const step4 = textBetween(
    m21Section,
    "**4. Run the privilege test before the grants.**",
    "**5. The three grants",
  );
  const quotedCases = [...step4.matchAll(/\*([a-z][^*]{30,}?)\*/g)].map(
    (match) => collapseWhitespace(match[1] ?? ""),
  );

  it("quotes five cases: three that must be red, the provisioning one that must not, and the older one ADR 0197 records as red", () => {
    expect(quotedCases).toHaveLength(5);
  });

  it.each([0, 1, 2, 3, 4])(
    "finds quoted case %i as a test title in the privilege file",
    (index) => {
      expect(titles).toContain(quotedCases[index]);
    },
  );

  it("says three red, and the privilege file holds exactly three M21 guarded cases beside the provisioning one", () => {
    const m21Titles = titles.filter((title) =>
      /daily_allowance_usage|account_premium_passes|daily allowance's spend/.test(
        title,
      ),
    );

    expect(step4).toContain("exactly three red cases");
    expect(m21Titles).toHaveLength(4);
    expect(
      m21Titles.filter((title) => title.startsWith("gives the provisioning")),
    ).toHaveLength(1);
  });
});

describe("the grant read-backs expect what the three statements grant", () => {
  const step6 = textBetween(
    m21Section,
    "**6. Read back, as the owner.",
    "**7. Run the privilege test again**",
  );
  const probeBlock = fencedBlocksOf(step6).find((block) =>
    block.includes("'usage select' as probe"),
  );

  it("has fifteen probe rows, and five that are true once the three statements are issued, the five the prose names", () => {
    const rows = [
      ...(probeBlock ?? "").matchAll(
        /select '([^']+)'(?: as probe)?, (has_\w+)\('app_designs', 'public\.(\w+)', '(\w+)'\)/g,
      ),
    ].map((match) => ({
      label: match[1] ?? "",
      fn: match[2] ?? "",
      table: match[3] ?? "",
      privilege: match[4] ?? "",
    }));

    expect(rows).toHaveLength(15);
    const trueLabels = rows
      .filter((row) => isHeldAfterTheThreeGrants(row))
      .map(({ label }) => label);
    expect(trueLabels).toEqual([
      "usage select",
      "usage delete",
      "usage insert (any column)",
      "usage update (any column)",
      "pass select",
    ]);
    expect(step6).toContain("held = true` on exactly\n**five** rows");
    expect(step6).toContain("false on\nthe other ten");
  });

  it("reads one probe row per table-level privilege that is absent, with the table-level insert and update false", () => {
    expect(probeBlock).toContain(
      "has_table_privilege('app_designs', 'public.daily_allowance_usage', 'INSERT')",
    );
    expect(
      isHeldAfterTheThreeGrants({
        label: "",
        fn: "has_table_privilege",
        table: "daily_allowance_usage",
        privilege: "INSERT",
      }),
    ).toBe(false);
  });

  it("expects five column rows: four inserts and one update, none on the pass table", () => {
    expect(step6).toContain("Expect exactly **five rows**");
    expect(step6).toContain("Expect no row for the pass table");
  });

  it("the model bites: a grant that also gave table-level insert would change the true set", () => {
    expect(
      isHeldAfterTheThreeGrants({
        label: "",
        fn: "has_table_privilege",
        table: "daily_allowance_usage",
        privilege: "TRUNCATE",
      }),
    ).toBe(false);
  });
});

describe("the break-glass runbook agrees with the migrations about which tables are later ones", () => {
  const generatorForms = ["before-0055", "after-0055"] as const;

  it.each(generatorForms)(
    "lists in its `expected_later` of the %s form exactly the tenant tables a migration after M18 added",
    (form) => {
      const generator = textBetween(
        breakGlass,
        `-- begin break-glass-generator ${form}`,
        `-- end break-glass-generator ${form}`,
      );
      const later = textBetween(
        generator,
        "expected_later(table_name) as (",
        "\n),",
      );

      expect(namesOf(later)).toEqual([...TENANT_TABLES_ADDED_AFTER_M18]);
      expect(TENANT_TABLES_ADDED_AFTER_M18).toEqual([
        "organization_settings",
        "daily_allowance_usage",
        "account_premium_passes",
        "credit_ledger_entries",
        "credit_balances",
        "payment_intents",
        "provider_events",
      ]);
    },
  );

  it.each(generatorForms)(
    "lists in the %s form's `expected` the 27 tables of M18 and none of the later ones",
    (form) => {
      const generator = textBetween(
        breakGlass,
        `-- begin break-glass-generator ${form}`,
        `-- end break-glass-generator ${form}`,
      );
      const expected = namesOf(
        textBetween(generator, "with expected(table_name) as (", "\n),"),
      );

      expect(expected).toHaveLength(M18_TABLE_COUNT);
      for (const table of TENANT_TABLES_ADDED_AFTER_M18) {
        expect(expected).not.toContain(table);
      }
      expect([...expected, ...TENANT_TABLES_ADDED_AFTER_M18].sort()).toEqual(
        [...TENANT_TABLES].sort(),
      );
    },
  );

  it("leaves every later table out of the default-2 statement of the after-0055 form, and out of nothing else", () => {
    const generator = textBetween(
      breakGlass,
      "-- begin break-glass-generator after-0055",
      "-- end break-glass-generator after-0055",
    );

    expect(generator).toContain(
      "and a.table_name not in (select table_name from expected_later)",
    );
    expect(generator.match(/set default 2/g)).toHaveLength(1);
  });

  it("excludes from the default-2 post-check every table that carries organization_id and never had a default", () => {
    const postCheck = fencedBlocksOf(breakGlass).find(
      (block) =>
        block.includes("pg_attrdef") && block.includes("c.relname not in"),
    );
    expect(postCheck).toBeDefined();
    const excluded = namesOf(
      /c\.relname not in \(([^)]*)\)/.exec(postCheck ?? "")?.[1] ?? "",
      /'([^']+)'/g,
    );
    // Every later file, not only M21's: the post-check must not report a table any of them added.
    const createdAfter0055WithTheColumn = allFiles
      .filter(({ version }) => version > 55)
      .flatMap((file) => tablesWithOrganizationIdColumn(file));

    expect(createdAfter0055WithTheColumn.length).toBeGreaterThanOrEqual(3);
    for (const table of createdAfter0055WithTheColumn) {
      expect(
        excluded,
        `${table} would be reported as a default that is not 2`,
      ).toContain(table);
    }
    expect([...excluded].sort()).toEqual(
      [
        ...TENANT_TABLES_ADDED_AFTER_M18,
        "organization_domains",
        "organization_signups",
      ].sort(),
    );
  });

  it("has, for each later table, one section that pastes its own file and checks its own table, and no other", () => {
    for (const { table, file, number } of [
      {
        table: "organization_settings",
        file: "0057_create_organization_settings.sql",
        number: "0057",
      },
      {
        table: "daily_allowance_usage",
        file: "0061_create_daily_allowance_usage.sql",
        number: "0061",
      },
      {
        table: "account_premium_passes",
        file: "0062_create_account_premium_passes.sql",
        number: "0062",
      },
      {
        table: "credit_ledger_entries",
        file: "0064_create_credit_ledger_entries.sql",
        number: "0064",
      },
      {
        table: "credit_balances",
        file: "0065_create_credit_balances.sql",
        number: "0065",
      },
      {
        table: "payment_intents",
        file: "0066_create_payment_intents.sql",
        number: "0066",
      },
      {
        table: "provider_events",
        file: "0067_create_provider_events.sql",
        number: "0067",
      },
    ]) {
      const heading = `##### \`${number}\`: \`${table}\``;
      expect(breakGlass.split(heading), heading).toHaveLength(2);
      const rest = breakGlass.slice(
        breakGlass.indexOf(heading) + heading.length,
      );
      const section = rest.slice(0, rest.search(/^#{1,5} /m));
      const blocks = fencedBlocksOf(section);

      expect(section).toContain(`packages/persistence/src/migrations/${file}`);
      expect(blocks).toHaveLength(2);
      expect(blocks[0]).toContain(`-- ${number}'s file text, unedited`);
      expect(blocks[1]).toContain(`c.relname = '${table}'`);
      for (const other of TENANT_TABLES_ADDED_AFTER_M18.filter(
        (name) => name !== table,
      )) {
        expect(section, `${number} must not mention ${other}`).not.toContain(
          other,
        );
      }
      expect(section.match(/migrations\/\d{4}_/g)).toHaveLength(1);
    }
  });

  it("counts the lines of each form per ledger level as the generator's own arithmetic gives them, whatever rows the table holds", () => {
    const rows = [
      ...textBetween(
        breakGlass,
        "| Ledger | Later tables that exist |",
        "At ledger 60 neither M21 table exists",
      ).matchAll(/^\| ([^|]+) \| ([^|]+) \|((?: \d+ \|)+)$/gm),
    ].map((match) => ({
      ledger: (match[1] ?? "").trim(),
      numbers: [...(match[3] ?? "").matchAll(/\d+/g)].map((n) => Number(n[0])),
    }));

    expect(rows.length).toBeGreaterThanOrEqual(3);
    for (const { ledger, numbers } of rows) {
      const [tables = 0, ...counts] = numbers;
      const later = tables - M18_TABLE_COUNT;
      const before = tables * PER_TABLE_STATEMENTS_BEFORE_0055;
      const after =
        M18_TABLE_COUNT * PER_TABLE_STATEMENTS_AFTER_0055 +
        later * PER_TABLE_STATEMENTS_BEFORE_0055;

      expect(tables, ledger).toBeGreaterThanOrEqual(M18_TABLE_COUNT);
      expect(tables, ledger).toBeLessThanOrEqual(TENANT_TABLES.length);
      expect(counts.length, ledger).toBeGreaterThanOrEqual(1);
      for (const count of counts)
        expect([before, after], `${ledger}: ${String(count)}`).toContain(count);
    }
  });

  it("agrees with the deploy-order runbook that a ledger at 62 returns three more catalogue rows than the 27", () => {
    const deployOrder = collapseWhitespace(
      readRepositoryFile(DEPLOY_ORDER_PATH),
    );

    expect(deployOrder).toContain(
      "At ledger 60 that is one more row, and at ledger 62 it is three more",
    );
    expect(deployOrder).toContain("`0061` or `0062`");
    expect(collapseWhitespace(breakGlass)).toContain(
      "At ledger 60 that is 28 rows, and at ledger 62 it is 30",
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------------

interface GrantProbe {
  readonly label: string;
  readonly fn: string;
  readonly table: string;
  readonly privilege: string;
}

/**
 * The three statements of step 5, as PostgreSQL answers `has_table_privilege` and `has_any_column_privilege` for them:
 * a table-level privilege makes both true, a column privilege makes only the any-column function true.
 */
const TABLE_LEVEL = {
  daily_allowance_usage: ["SELECT", "DELETE"],
  account_premium_passes: ["SELECT"],
} as Record<string, string[]>;
const COLUMN_LEVEL = {
  daily_allowance_usage: ["INSERT", "UPDATE"],
  account_premium_passes: [],
} as Record<string, string[]>;

function isHeldAfterTheThreeGrants({
  fn,
  table,
  privilege,
}: GrantProbe): boolean {
  if (TABLE_LEVEL[table]?.includes(privilege)) return true;
  return (
    fn === "has_any_column_privilege" &&
    COLUMN_LEVEL[table]?.includes(privilege) === true
  );
}

function namesOf(listText: string, pattern = /\('([^']+)'\)/g): string[] {
  return [...listText.matchAll(pattern)].map((match) => match[1] ?? "");
}

function appliedThrough(version: number) {
  return files
    .filter((file) => file.version <= version)
    .map(({ version: number, fileName, checksum }) => ({
      version: number,
      fileName,
      checksum,
    }));
}

function readingAtLedger(version: number) {
  return {
    ledger: { kind: "present", applied: appliedThrough(version) },
    designColumns: REQUIRED_DESIGN_COLUMNS,
    documentSchemaVersions: [],
  } as const;
}

/** The tables a file creates that carry a column named `organization_id`, read from the `create table` text. */
function tablesWithOrganizationIdColumn(file: MigrationFile): string[] {
  const found: string[] = [];
  for (const match of file.sql.matchAll(
    /create table if not exists (\w+) \(([\s\S]*?)\n\);/g,
  )) {
    if (/^\s*organization_id\s/m.test(match[2] ?? ""))
      found.push(match[1] ?? "");
  }
  return found;
}
