import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { executableStatementsOf } from "../src/migration-safety.js";
import { EXPECTED_COMPOSITE_FOREIGN_KEYS } from "./support/m18-contract-catalogue.js";
import {
  allValuesListsOf,
  collapseWhitespace,
  fencedBlocksOf,
  readRepositoryFile,
  sorted,
  tablesForcedBy0054,
  textBetween,
  valuesListOf,
} from "./support/m18-runbook-text.js";
import { insertsWithoutOrganization } from "./support/no-default-inserts.js";

/**
 * M23 W2 S1, adversarial QA, second file: the cleanup list, the reader classification, and the break-glass runbook.
 *
 * Like its sibling, this file imports neither list file by path (`tenant-table-readers.test.ts` would class it), and it
 * reads `support/test-organizations.ts` as TEXT: that file calls `neon`, so importing it would make the live-suite
 * census class this file as database-reaching.
 */
const TESTS = dirname(fileURLToPath(import.meta.url));
const ORGANIZATION_SETTINGS = "organization_settings";
const ORGANIZATION_DOMAINS = "organization_domains";
const ORGANIZATION_SIGNUPS = "organization_signups";

function liveTenantTables(): string[] {
  return insertsWithoutOrganization().map(({ table }) => table);
}

// ---------------------------------------------------------------------------------------------------------------------
// The cleanup list, read as text: an offline guard that does not live in a `.live.test.ts` file
// ---------------------------------------------------------------------------------------------------------------------

/** The names of `ORGANIZATION_CLEANUP_TABLES` in a copy of `support/test-organizations.ts`'s text. */
function cleanupListOf(sourceText: string): string[] {
  const start = sourceText.indexOf("export const ORGANIZATION_CLEANUP_TABLES");
  expect(start, "the declaration is in the file").toBeGreaterThanOrEqual(0);
  const end = sourceText.indexOf("];", start);
  return [...sourceText.slice(start, end).matchAll(/^\s+"([a-z_]+)",$/gm)].map(
    (match) => match[1] ?? "",
  );
}

/** Everything wrong with a cleanup list, against the live tenant tables and the composite keys. */
function cleanupFindings(
  list: readonly string[],
  tenantTables: readonly string[],
): string[] {
  const expected = [
    ...tenantTables,
    ORGANIZATION_SIGNUPS,
    ORGANIZATION_DOMAINS,
  ];
  return [
    ...list
      .filter((table, index) => list.indexOf(table) !== index)
      .map((table) => `${table} is listed twice`),
    ...expected
      .filter((table) => !list.includes(table))
      .map(
        (table) =>
          `${table} is not cleared: its organization cannot be deleted (23503)`,
      ),
    ...list
      .filter((table) => !expected.includes(table))
      .map((table) => `${table} is cleared and is not a tenant table`),
    ...EXPECTED_COMPOSITE_FOREIGN_KEYS.filter(
      ({ table, parent }) =>
        list.includes(table) &&
        list.includes(parent) &&
        list.indexOf(table) > list.indexOf(parent),
    ).map(
      ({ table, parent }) => `${table} is cleared after its parent ${parent}`,
    ),
  ];
}

describe("ORGANIZATION_CLEANUP_TABLES agrees with the live tenant list, offline (the live file's own arm is the only other guard)", () => {
  const sourceText = readFileSync(
    join(TESTS, "support", "test-organizations.ts"),
    "utf8",
  );
  const list = cleanupListOf(sourceText);

  it("reads a non-trivial list, so an unmatched pattern cannot pass for an empty one", () => {
    expect(list.length).toBeGreaterThanOrEqual(28);
    expect(list.at(-1)).toBe(ORGANIZATION_DOMAINS);
  });

  it("is the live tenant list and the host map, once each, children before parents", () => {
    expect(cleanupFindings(list, liveTenantTables())).toEqual([]);
  });

  it("lists organization_settings, and before the host map", () => {
    expect(list).toContain(ORGANIZATION_SETTINGS);
    expect(list.indexOf(ORGANIZATION_SETTINGS)).toBeLessThan(
      list.indexOf(ORGANIZATION_DOMAINS),
    );
  });

  it("lists organization_signups before the host map, and a list without it is refused: a consumed row holds its organization", () => {
    const without = list.filter((table) => table !== ORGANIZATION_SIGNUPS);

    expect(list.indexOf(ORGANIZATION_SIGNUPS)).toBeGreaterThanOrEqual(0);
    expect(list.indexOf(ORGANIZATION_SIGNUPS)).toBeLessThan(
      list.indexOf(ORGANIZATION_DOMAINS),
    );
    expect(cleanupFindings(without, liveTenantTables())).toEqual([
      "organization_signups is not cleared: its organization cannot be deleted (23503)",
    ]);
  });

  it("can fail: a list without organization_settings, with one table twice, with a parent first, or with a ghost is refused", () => {
    const without = list.filter((table) => table !== ORGANIZATION_SETTINGS);
    const doubled = [...list, "designs"];
    const parentFirst = [
      ...list.filter((table) => table !== "staff_change_digest_entries"),
      "staff_change_digest_entries",
    ];

    expect(cleanupFindings(without, liveTenantTables())).toEqual([
      "organization_settings is not cleared: its organization cannot be deleted (23503)",
    ]);
    expect(cleanupFindings(doubled, liveTenantTables())).toEqual([
      "designs is listed twice",
    ]);
    expect(cleanupFindings(parentFirst, liveTenantTables())).toEqual([
      "staff_change_digest_entries is cleared after its parent staff_change_digest_rounds",
    ]);
    expect(cleanupFindings([...list, "ghost"], liveTenantTables())).toEqual([
      "ghost is cleared and is not a tenant table",
    ]);
  });

  it("is checked against the live list, not a copy: a planted 29th table is found missing", () => {
    expect(
      cleanupFindings(list, [...liveTenantTables(), "planted_29th"]),
    ).toEqual([
      "planted_29th is not cleared: its organization cannot be deleted (23503)",
    ]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The reader classification: what its import-line scan cannot see
// ---------------------------------------------------------------------------------------------------------------------

function walk(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const ALL_TEST_SOURCES = walk(TESTS).filter((path) => path.endsWith(".ts"));

function nameOf(path: string): string {
  return relative(TESTS, path);
}

const LIVE_AND_FROZEN_IMPORT = new RegExp(
  '/(tenant|m18)-tables\\.js"|/(tenant|m18)-tables(\\.ts)?[\'"`]',
);
const LIST_IDENTIFIER =
  /\b(?:M18_)?(?:TENANT|PLATFORM)_TABLES(?:_BY_FAMILY|_ADDED_AFTER_M18)?\b/;

describe("the reader scan's blind spots, measured", () => {
  it("every test file sits in tests/ or tests/support/: a deeper folder would never be scanned", () => {
    const deeper = ALL_TEST_SOURCES.map(nameOf).filter(
      (name) => name.split("/").length > 2,
    );

    expect(deeper).toEqual([]);
  });

  it("no file re-exports a list, so no consumer of a barrel can escape the scan", () => {
    const reexporters = ALL_TEST_SOURCES.filter((path) =>
      /^export\s+(?:\*|\{[^}]*\})\s+from\s+"[^"]*(?:tenant|m18)-tables\.js"/m.test(
        readFileSync(path, "utf8"),
      ),
    ).map(nameOf);

    expect(reexporters).toEqual([]);
  });

  it("no file imports a list by a spelling the scan misses (single quote, backtick, no extension, .ts extension)", () => {
    const evaders = ALL_TEST_SOURCES.filter((path) => {
      const text = readFileSync(path, "utf8");
      return /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"`][^'"`]*(?:tenant|m18)-tables(?:\.ts)?['"`]/.test(
        text,
      );
    }).map(nameOf);

    expect(evaders).toEqual([]);
  });

  /**
   * Files that name a list's identifier or hold its table names as literals without importing a list. Each is a copy
   * the classification cannot see; each is judged here, so a new one has to be judged too.
   */
  const JUDGED_PRIVATE_COPIES: Readonly<Record<string, string>> = {
    "qa-m18-w5-statement-organization-rule.adversarial.test.ts":
      "12 tables of the five stores' statements it scans; a scope by design, and it has no settings statement to scan (S2 adds one through the census)",
    "support/qa-m18-w4b-block-scoping.ts":
      "7 session and design tables of the W4b statements it scans; a scope by design",
    "neon-session-store.two-organizations.live.test.ts":
      "2 tables of one store's two-organization test; a scope by design",
    "live-suite-census.test.ts":
      "prose in a reason string: a description of a live file, not a list (its figures are stale, see the report)",
    "support/migration-0054-tables.ts": "a comment naming the live list",
    "support/tenant-insert-probes.ts": "a comment naming the live list",
    "tenant-table-readers.test.ts": "the classification itself",
    "support/m18-tables.ts": "the frozen list itself",
    "qa-m23-w2-s1-frozen-and-live-lists.adversarial.test.ts":
      "this QA's hand copy of M18's 27, on purpose",
    "qa-m23-w2-s1-cleanup-readers-and-runbook.adversarial.test.ts": "this file",
    "support/test-organizations.ts":
      "the cleanup list: guarded above and by the live file's own arm",
    "provisioning-statements.test.ts":
      "the tables a new organization is seeded in and those it holds no row in, judged against the migrations' own text",
    "tenant-table-agreement.test.ts":
      "the live-list control, a hand copy on purpose; it lists organization_settings",
    "support/m18-contract-catalogue.ts": "M18's key lists, by table; history",
    "migration-0043-0047-text.test.ts": "M18's 0043 to 0047 text; history",
    "application-role-privileges.test.ts":
      "grants per table; owed to I (section 6.3)",
    "qa-m18-w5-cross-linked-rows.live.adversarial.test.ts":
      "10 tables of M18 W5's cross-linked rows; history",
    "qa-m23-w4-early-migration-reader.adversarial.test.ts":
      "the seven tables a new organization is seeded in, compared with the migrations' own text; the rest are columns' tables",
  };

  it("every file that names a list identifier or holds 10 tenant tables as literals without importing a list is judged", () => {
    const tableNames = [...liveTenantTables()];
    const unjudged = ALL_TEST_SOURCES.filter((path) => {
      const text = readFileSync(path, "utf8");
      const importsAList = LIVE_AND_FROZEN_IMPORT.test(text);
      const literals = tableNames.filter((name) =>
        new RegExp(`["'\`]${name}["'\`]`).test(text),
      );
      const namesIdentifier = LIST_IDENTIFIER.test(text);
      return !importsAList && (namesIdentifier || literals.length >= 10);
    })
      .map(nameOf)
      .filter((name) => !(name in JUDGED_PRIVATE_COPIES));

    expect(unjudged).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The break-glass runbook: nothing offline compares its generator with the live list
// ---------------------------------------------------------------------------------------------------------------------

describe("the break-glass generator (after 0055) and the live tenant list", () => {
  const BREAK_GLASS = readRepositoryFile("docs/runbooks/m18-break-glass.md");
  const AFTER_0055 = textBetween(
    BREAK_GLASS,
    "-- begin break-glass-generator after-0055",
    "-- end break-glass-generator after-0055",
  );

  it("is a real generator list, read from the runbook: it holds every table 0054 forces (a control that survives slice I's fix)", () => {
    const listed = valuesListOf(AFTER_0055);

    expect(fencedBlocksOf(BREAK_GLASS).length).toBeGreaterThan(0);
    expect(tablesForcedBy0054().length).toBe(27);
    for (const table of tablesForcedBy0054()) {
      expect(listed, table).toContain(table);
    }
  });

  it("names every live tenant table, so the generator's STOP fires for none of them: 0054's 27 and the tables 0057, 0061, 0062 and 0064 to 0067 add", () => {
    expect(sorted(allValuesListsOf(AFTER_0055))).toEqual(
      sorted(liveTenantTables()),
    );
  });

  it("keeps organization_settings out of 0054's own list and in the later one, with M21's two and M22's four, which the generator may find absent", () => {
    expect(valuesListOf(AFTER_0055)).not.toContain(ORGANIZATION_SETTINGS);
    expect(
      allValuesListsOf(AFTER_0055).filter(
        (table) => table === ORGANIZATION_SETTINGS,
      ),
    ).toHaveLength(1);
    expect(collapseWhitespace(AFTER_0055)).toContain(
      "expected_later(table_name) as ( values ('organization_settings'), ('daily_allowance_usage'), ('account_premium_passes'), ('credit_ledger_entries'), ('credit_balances'), ('payment_intents'), ('provider_events') )",
    );
  });

  it("can fail: a generator list without organization_settings is not the live list", () => {
    const without = AFTER_0055.replace("('organization_settings')", "");

    expect(sorted(allValuesListsOf(without))).not.toEqual(
      sorted(liveTenantTables()),
    );
  });

  it("emits no set default 2 for the later list: that table never had a default", () => {
    expect(collapseWhitespace(AFTER_0055)).toContain(
      "set default 2;', a.table_name) from actual a where not exists (select 1 from mismatch) and a.table_name not in (select table_name from expected_later)",
    );
  });

  it("expects the later table only where it exists, so one text serves a database at 0054 to 0056 and one at 0057", () => {
    expect(collapseWhitespace(AFTER_0055)).toContain(
      "from expected_later l where to_regclass('public.' || l.table_name) is not null and l.table_name not in (select table_name from actual)",
    );
  });
});

describe("the break-glass re-enable of organization_settings, when the ledger holds 0057", () => {
  const BREAK_GLASS = readRepositoryFile("docs/runbooks/m18-break-glass.md");
  /** M21 W3 made the settings table's transaction one of three, under a heading for the later tables. */
  const HEADING =
    "#### The later tables, when the ledger holds their files: one more transaction for each, after the form that matches the ledger";
  const SETTINGS_HEADING = "##### `0057`: `organization_settings`";
  const NEXT_TABLE_HEADING = "##### `0061`: `daily_allowance_usage`";
  const CURRENT_FORM =
    "#### Ledger holds `0055` (the current form): `0054`'s text, then `0055`'s, in one transaction";
  const MIGRATION_0057 =
    "packages/persistence/src/migrations/0057_create_organization_settings.sql";
  const laterTables = textBetween(BREAK_GLASS, HEADING, CURRENT_FORM);
  const section = textBetween(
    BREAK_GLASS,
    SETTINGS_HEADING,
    NEXT_TABLE_HEADING,
  );
  const [reEnableBlock = "", postCheck = ""] =
    fencedBlocksOf(section).map(collapseWhitespace);

  it("sits before the frozen 0055 form, so that form's own block count and order are untouched", () => {
    expect(BREAK_GLASS.indexOf(HEADING)).toBeGreaterThan(
      BREAK_GLASS.indexOf("### Re-enable:"),
    );
    expect(BREAK_GLASS.indexOf(HEADING)).toBeLessThan(
      BREAK_GLASS.indexOf(CURRENT_FORM),
    );
    expect(BREAK_GLASS.indexOf(SETTINGS_HEADING)).toBeGreaterThan(
      BREAK_GLASS.indexOf(HEADING),
    );
  });

  it("is one begin ... commit block over 0057's file text, then one read-only post-check", () => {
    expect(fencedBlocksOf(section)).toHaveLength(2);
    expect(reEnableBlock).toBe(
      "begin; set local application_name = 'break-glass:<ticket>'; -- 0057's file text, unedited commit;",
    );
    expect(postCheck).toMatch(/^select /);
    expect(postCheck).not.toMatch(/\b(insert|update|delete|alter|drop)\b/i);
    expect(postCheck).toContain("c.relname = 'organization_settings'");
    expect(collapseWhitespace(section)).toContain(MIGRATION_0057);
  });

  it("names 0057's file by a path that exists, and says never to run it when the ledger lacks 0057", () => {
    expect(() => readRepositoryFile(MIGRATION_0057)).not.toThrow();
    expect(collapseWhitespace(laterTables)).toContain(
      "**Never run a file the ledger does not hold.**",
    );
    expect(collapseWhitespace(laterTables)).toMatch(
      /\| 57 to 60 \(M23 without M21\) \| `0057` \|/,
    );
  });

  it("says that of the file's statements only the last four write: enable, force, the dropped policy and the created one", () => {
    const statements = executableStatementsOf(
      readRepositoryFile(MIGRATION_0057),
    );

    expect(statements.slice(-4)).toEqual([
      "alter table organization_settings enable row level security",
      "alter table organization_settings force row level security",
      "drop policy if exists organization_isolation on organization_settings",
      expect.stringMatching(
        /^create policy organization_isolation on organization_settings /,
      ),
    ]);
    expect(collapseWhitespace(laterTables)).toContain(
      "Of each file's statements only the last four write what this step is for",
    );
  });

  it("says what running the whole file also does: the guard refuses a policy of another name, the policy gets a new oid, a deleted row is seeded again with Lemnaria's flags true", () => {
    const text = collapseWhitespace(laterTables);

    expect(text).toContain(
      "raises, rolling the whole transaction back, when a policy of another name is on the table",
    );
    expect(text).toContain("**the policy gets a new oid**");
    expect(text).toContain(
      "**a settings row that was deleted in the meantime is seeded again**",
    );
    expect(text).toContain(
      "Lemnaria's with its three `uses_deployment_*` flags true",
    );
  });

  it("says that, while the second transaction has not run, a bound session reads every organization's settings, and that once the 0063 grant is applied the application role can change six columns of every organization", () => {
    const text = collapseWhitespace(BREAK_GLASS);

    expect(text).not.toContain(
      "Any organization can read and change that table's rows",
    );
    expect(text).toContain(
      "so a session that row security would bind, the application role among them, sees **every** organization's rows of it",
    );
    expect(text).toContain(
      "- `organization_settings`: notification addresses can be read. Before the `0063` grant is applied the role holds `select` only, so it changes nothing. Once that grant is applied it also holds `update` of `locales`, `default_locale`, `display_name`, `notification_address`, `shop_phone_e164` and `revision`, so it could change those for **every** organization. Check which state the database is in before relying on either.",
    );
  });

  it("holds no set default and no 0054 text, so the frozen forms still hold their own fragments", () => {
    expect(laterTables).not.toMatch(/set default/i);
    expect(laterTables).not.toContain("-- 0054's file text, unedited");
  });

  it("says the catalogue query reads the table as a 28th, unlisted row, and that the settings check judges it", () => {
    expect(collapseWhitespace(BREAK_GLASS)).toContain(
      "row for each later table the database holds, each with `is_listed` false: a 28th for `organization_settings` (ledger 57 or later)",
    );
  });
});
