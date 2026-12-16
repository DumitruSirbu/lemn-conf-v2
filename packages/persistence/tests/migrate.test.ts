import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { neon } from "@neondatabase/serverless";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  applyMigrations,
  describeMigrationFailure,
  describeMigrationRun,
  runMigrations,
} from "../src/migrate.js";
import { databaseNameOf, openDatabase } from "../src/open-database.js";
import { checksumOfMigration } from "../src/migration-checksum.js";
import {
  MigrationChecksumMismatchError,
  MigrationExecutionError,
  MigrationSequenceError,
} from "../src/migration-errors.js";
import { readMigrationFiles } from "../src/migration-files.js";
import type { MigrationFile } from "../src/migration-files.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  dropMigrationLedger,
  dropSynthesisedMigrationArtefacts,
  firstSynthesisedVersion,
  forgetAppliedMigrations,
  hasTable,
  readMigrationLedger,
} from "./support/migration-ledger-probe.js";
import { REAPPLY_MIGRATIONS_TEST_TIMEOUT_MS } from "./support/migration-reapply-timeout.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Exclusive: this file drops the ledger, forgets its rows and synthesises versions, and no other
// run may use the test database while it does (M7 wave 7T, T-J5).
holdExclusiveTestSchemaLock();

const SUITE_NAME = "the migration runner's live suite (live test database)";

const hasLiveDatabase = isLiveTestDatabaseConfigured;
const testDatabaseUrl = liveTestDatabaseUrl;
if (!hasLiveDatabase) announceSkippedLiveSuite(SUITE_NAME);

const SOURCE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../src");

/**
 * The migration set this file expects, written out rather than read from disk **on purpose**: it is
 * the one place a forgotten update should be caught, and a list derived from the directory would
 * agree with the directory by construction and assert nothing.
 *
 * Everything destructive derives from disk instead — see `firstSynthesisedVersion` and
 * `VERSIONS_AFTER_THE_FIRST` — so a stale entry here fails an assertion rather than deleting a real
 * ledger row (review finding F3). The guard immediately below is ordered first in the file so it
 * runs before anything that writes.
 */
const ALL_MIGRATION_FILE_NAMES = [
  "0001_create_designs.sql",
  "0002_add_write_token_hash.sql",
  "0003_check_write_token_hash_shape.sql",
  "0004_add_design_revision.sql",
  "0005_add_design_visitor_hash.sql",
  "0006_create_design_share_links.sql",
  "0007_create_rate_limit_counters.sql",
  "0008_create_contact_submissions.sql",
  "0009_create_csp_reports.sql",
  "0010_create_contact_submission_views.sql",
  "0011_create_presets.sql",
  "0012_create_accounts.sql",
  "0013_create_account_sessions.sql",
  "0014_create_account_email_tokens.sql",
  "0015_add_design_account_id.sql",
  "0016_add_design_dashboard_columns.sql",
  "0017_add_account_profile_columns.sql",
  "0018_add_email_token_new_address.sql",
  "0019_add_email_token_reservation_index.sql",
  "0020_create_staff_audit_events.sql",
  "0021_create_design_notes.sql",
  "0022_create_design_request_states.sql",
  "0023_create_price_book_versions.sql",
  "0024_create_price_book_draft.sql",
  "0025_create_catalogue_availability.sql",
  "0026_create_design_staff_seen.sql",
  "0027_create_staff_change_digest.sql",
  "0028_create_design_price_notices.sql",
  "0029_create_kitchen_defaults.sql",
  "0030_create_design_thumbnails.sql",
  "0031_add_preset_sort_position.sql",
  "0032_add_preset_content_revision.sql",
  "0033_create_preset_working_copies.sql",
  "0034_create_translation_versions.sql",
  "0035_create_translation_draft.sql",
  "0036_create_organizations.sql",
  "0037_add_organization_to_designs.sql",
  "0038_add_organization_to_accounts.sql",
  "0039_add_organization_to_contact_and_staff.sql",
  "0040_add_organization_to_price_dashboard.sql",
  "0041_add_organization_to_presets_and_translations.sql",
  "0042_add_organization_to_telemetry.sql",
  "0043_designs_keys_expand.sql",
  "0044_accounts_keys_expand.sql",
  "0045_contact_and_digest_keys_expand.sql",
  "0046_price_dashboard_keys_expand.sql",
  "0047_presets_and_translations_keys_expand.sql",
  "0048_accounts_keys_contract.sql",
  "0049_price_dashboard_keys_contract.sql",
  "0050_presets_and_translations_keys_contract.sql",
  "0051_organization_foreign_keys.sql",
  "0052_contact_and_digest_keys_contract.sql",
  "0053_csp_keys_contract.sql",
  "0054_enable_row_level_security.sql",
  "0055_organization_has_no_default.sql",
];

/** Every version after the first, read from disk. Forgetting a *suffix* of the ledger is the only
 *  shape the runner will re-apply: forget version 2 while a later one stays recorded and the run is
 *  refused for the gap, which is what the gap test below asserts deliberately. */
const VERSIONS_AFTER_THE_FIRST = readMigrationFiles()
  .map((migration) => migration.version)
  .slice(1);

// Ordered first in the file, and deliberately: every describe below this one writes to the shared
// test database, and a stale expectation is worth knowing about before any of that runs.
describe("this file's expectations match the migrations on disk", () => {
  it("names every migration file, so nothing here is asserted about a set that has moved on", () => {
    expect(readMigrationFiles().map((migration) => migration.fileName)).toEqual(
      ALL_MIGRATION_FILE_NAMES,
    );
  });

  it("synthesises versions above every real one, so cleanup can never delete a real ledger row", () => {
    const realVersions = readMigrationFiles().map(
      (migration) => migration.version,
    );

    expect(firstSynthesisedVersion()).toBe(Math.max(...realVersions) + 1);
    expect(realVersions).not.toContain(firstSynthesisedVersion());
  });
});
const ROLLBACK_PROBE_TABLE = "db004_rollback_probe";
const LEDGER_ATOMICITY_PROBE_TABLE = "db004_ledger_atomicity_probe";
const PROBE_TABLES = [ROLLBACK_PROBE_TABLE, LEDGER_ATOMICITY_PROBE_TABLE];

/** Any valid jsonb will do: this row exists only to prove adoption does not disturb rows that were
 *  already there. It is deleted again by the test that inserts it. */
const PROBE_DOCUMENT = { probe: "db004-adoption" };

/**
 * Once `0054` is applied, re-running files 0002 to 0053 seeds tenant tables with no `app.org_id` (0009, 0024, 0025,
 * 0029, 0034 and 0035 do), which row security refuses to any role it binds. The re-run stays green only because the
 * migration owner bypasses row security, so an arm that re-applies files asserts that first (ADR 0042 decision 4; the
 * M18 W8b plan, section 3.1) and fails here, naming the dependency, rather than inside a seed insert.
 */
async function assertOwnerBypassesRowSecurity(): Promise<void> {
  const sql = openDatabase(testDatabaseUrl, "TEST_DATABASE_URL");
  const [role] = (await sql`
    select current_user as role_name, (rolbypassrls or rolsuper) as bypasses_row_security
    from pg_roles where rolname = current_user
  `) as { role_name: string; bypasses_row_security: boolean }[];

  expect(
    role?.bypasses_row_security,
    `${role?.role_name ?? "the test role"} neither bypasses row security nor is a superuser: the re-run of ` +
      `0002 to 0053 (ADR 0042 decision 4) seeds tenant tables with no app.org_id and needs a bypassing owner ` +
      `once 0054 is applied (plan section 3.1)`,
  ).toBe(true);
}

// Obviously fictional, and shaped like the real thing so the credential-redaction assertion has
// something to fail on. Nothing here connects anywhere.
const EXAMPLE_CONNECTION =
  "postgresql://example_user:example_password@ep-example.example.invalid/lemn-conf-example?sslmode=require";

/** The real migration set plus one more that fails half-way, presented as the next version after
 *  the real ones so the set stays a contiguous run and every existing ledger row still has its
 *  file. */
function migrationsPlusAFailingOne(): MigrationFile[] {
  const sql = `create table ${ROLLBACK_PROBE_TABLE} (id integer);\nselect 1 / 0;\n`;
  const version = firstSynthesisedVersion();
  return [
    ...readMigrationFiles(),
    {
      version,
      fileName: `${String(version).padStart(4, "0")}_deliberately_failing.sql`,
      sql,
      checksum: checksumOfMigration(sql),
    },
  ];
}

describe("runMigrations against the live test database", () => {
  beforeAll(async () => {
    if (hasLiveDatabase) await runMigrations(testDatabaseUrl);
  });

  // Belt to the braces below. The tests that synthesise a version-4 migration clean up in their own
  // `finally`, but a `finally` only runs if the test body was entered — a failure in `beforeAll`, a
  // timeout, or an unhandled rejection can skip it. This database is shared by every suite in the
  // package and by whoever else is running them, so nothing that could wedge it may depend on one
  // code path being reached.
  afterEach(async () => {
    if (hasLiveDatabase)
      await dropSynthesisedMigrationArtefacts(testDatabaseUrl, PROBE_TABLES);
  });

  it.skipIf(!hasLiveDatabase)(
    "bootstraps its own ledger on a database that has never had one, and adopts the schema already there",
    async () => {
      // This is exactly what the first run against the existing Neon databases does: no ledger, so
      // every migration is pending, every migration re-executes as the idempotent no-op it is, and
      // the rows that were already there are untouched.
      const sql = neon(testDatabaseUrl);
      const survivingId = `db004-adoption-${Date.now().toString()}`;
      const survivingHash = "a".repeat(64);
      await sql`
        insert into designs (id, schema_version, document, write_token_hash)
        values (${survivingId}, 1, ${PROBE_DOCUMENT}, ${survivingHash})
      `;

      try {
        await assertOwnerBypassesRowSecurity();
        await dropMigrationLedger(testDatabaseUrl);

        const summary = await runMigrations(testDatabaseUrl);

        expect(await hasTable(testDatabaseUrl, "schema_migrations")).toBe(true);
        expect(summary.applied).toEqual(ALL_MIGRATION_FILE_NAMES);
        expect(summary.alreadyApplied).toEqual([]);
        const ledger = await readMigrationLedger(testDatabaseUrl);
        expect(ledger.map((row) => row.file_name)).toEqual(
          ALL_MIGRATION_FILE_NAMES,
        );
        const survivors = (await sql`
          select write_token_hash from designs where id = ${survivingId}
        `) as { write_token_hash: string }[];
        expect(survivors[0]?.write_token_hash).toBe(survivingHash);
      } finally {
        await sql`delete from designs where id = ${survivingId}`;
      }
    },
    REAPPLY_MIGRATIONS_TEST_TIMEOUT_MS,
  );

  it.skipIf(!hasLiveDatabase)(
    "is a no-op once everything is applied, and says so rather than re-running files",
    async () => {
      const summary = await runMigrations(testDatabaseUrl);

      expect(summary.applied).toEqual([]);
      expect(summary.alreadyApplied).toEqual(ALL_MIGRATION_FILE_NAMES);
    },
  );

  it.skipIf(!hasLiveDatabase)(
    "records one ledger row per migration, never a second one for a re-run",
    async () => {
      await runMigrations(testDatabaseUrl);

      const versions = (await readMigrationLedger(testDatabaseUrl)).map(
        (row) => row.version,
      );
      expect(versions).toEqual(
        ALL_MIGRATION_FILE_NAMES.map((_, index) => index + 1),
      );
    },
  );

  it.skipIf(!hasLiveDatabase)(
    "refuses to migrate when an applied file no longer matches its recorded checksum",
    async () => {
      const files = readMigrationFiles();
      const tampered = files.map((file, index) =>
        index === 0 ? { ...file, checksum: "0".repeat(64) } : file,
      );

      await expect(applyMigrations(testDatabaseUrl, tampered)).rejects.toThrow(
        MigrationChecksumMismatchError,
      );
    },
  );

  it.skipIf(!hasLiveDatabase)(
    "refuses to migrate when the ledger has a gap, and migrates again once the gap is closed",
    async () => {
      await assertOwnerBypassesRowSecurity();
      await forgetAppliedMigrations(testDatabaseUrl, [2]);

      await expect(runMigrations(testDatabaseUrl)).rejects.toThrow(
        MigrationSequenceError,
      );

      // Repair through the production path rather than by hand: with every later version forgotten
      // too there is no gap left, and the runner re-applies those files and re-records them.
      await forgetAppliedMigrations(testDatabaseUrl, VERSIONS_AFTER_THE_FIRST);
      const summary = await runMigrations(testDatabaseUrl);
      expect(summary.applied).toEqual(ALL_MIGRATION_FILE_NAMES.slice(1));
    },
    REAPPLY_MIGRATIONS_TEST_TIMEOUT_MS,
  );

  it.skipIf(!hasLiveDatabase)(
    "lets two concurrent runners apply each migration exactly once, the loser finding nothing to do",
    async () => {
      await assertOwnerBypassesRowSecurity();
      await forgetAppliedMigrations(testDatabaseUrl, VERSIONS_AFTER_THE_FIRST);

      const [first, second] = await Promise.all([
        runMigrations(testDatabaseUrl),
        runMigrations(testDatabaseUrl),
      ]);

      // Which runner wins is a race; that each file is applied by exactly one of them is not.
      expect([...first.applied, ...second.applied].sort()).toEqual(
        ALL_MIGRATION_FILE_NAMES.slice(1),
      );
      expect((await readMigrationLedger(testDatabaseUrl)).length).toBe(
        ALL_MIGRATION_FILE_NAMES.length,
      );
    },
    REAPPLY_MIGRATIONS_TEST_TIMEOUT_MS,
  );

  it.skipIf(!hasLiveDatabase)(
    "rolls a failing migration back whole: no ledger row, and no half-made schema change",
    async () => {
      try {
        await expect(
          applyMigrations(testDatabaseUrl, migrationsPlusAFailingOne()),
        ).rejects.toThrow(MigrationExecutionError);

        expect(await hasTable(testDatabaseUrl, ROLLBACK_PROBE_TABLE)).toBe(
          false,
        );
        const versions = (await readMigrationLedger(testDatabaseUrl)).map(
          (row) => row.version,
        );
        expect(versions).not.toContain(firstSynthesisedVersion());
      } finally {
        await dropSynthesisedMigrationArtefacts(testDatabaseUrl, PROBE_TABLES);
      }
    },
    REAPPLY_MIGRATIONS_TEST_TIMEOUT_MS,
  );

  it.skipIf(!hasLiveDatabase)(
    "rolls the migration back when its ledger row cannot be recorded, so the two are one change",
    async () => {
      // Postgres already wraps a multi-statement file in an implicit transaction, so the schema
      // change and the ledger insert being *one* change is the part only the explicit transaction
      // provides. Forced here by a migration that claims its own ledger row, which makes the
      // runner's insert collide with the primary key after the schema change has succeeded.
      const version = firstSynthesisedVersion();
      const sql =
        `create table ${LEDGER_ATOMICITY_PROBE_TABLE} (id integer);\n` +
        `insert into schema_migrations (version, file_name, checksum)\n` +
        `values (${String(version)}, 'claimed_by_the_migration', 'claimed_by_the_migration');\n`;
      const files = [
        ...readMigrationFiles(),
        {
          version,
          fileName: `${String(version).padStart(4, "0")}_claims_its_own_ledger_row.sql`,
          sql,
          checksum: checksumOfMigration(sql),
        },
      ];

      try {
        await expect(applyMigrations(testDatabaseUrl, files)).rejects.toThrow(
          MigrationExecutionError,
        );

        expect(
          await hasTable(testDatabaseUrl, LEDGER_ATOMICITY_PROBE_TABLE),
        ).toBe(false);
        const versions = (await readMigrationLedger(testDatabaseUrl)).map(
          (row) => row.version,
        );
        expect(versions).not.toContain(version);
      } finally {
        // This test's migration commits its own ledger row when the transaction under test is
        // absent. A row whose version has no file makes every later `runMigrations` throw, so the
        // cleanup must not be conditional on the assertions above having passed.
        await dropSynthesisedMigrationArtefacts(testDatabaseUrl, PROBE_TABLES);
      }
    },
    REAPPLY_MIGRATIONS_TEST_TIMEOUT_MS,
  );

  it.skipIf(!hasLiveDatabase)(
    "names the migration that failed, rather than surfacing a bare driver error",
    async () => {
      try {
        await expect(
          applyMigrations(testDatabaseUrl, migrationsPlusAFailingOne()),
        ).rejects.toThrow(/deliberately_failing\.sql/);
      } finally {
        await dropSynthesisedMigrationArtefacts(testDatabaseUrl, PROBE_TABLES);
      }
    },
    REAPPLY_MIGRATIONS_TEST_TIMEOUT_MS,
  );
});

describe("describeMigrationRun", () => {
  it("names every migration it applied and the database it applied them to", () => {
    const line = describeMigrationRun(
      {
        applied: ["0002_add_write_token_hash.sql"],
        alreadyApplied: ["0001_create_designs.sql"],
      },
      "lemn-conf-example",
    );

    expect(line).toContain("0002_add_write_token_hash.sql");
    expect(line).toContain("lemn-conf-example");
  });

  it("says it applied nothing rather than falling silent, so a no-op run is not mistaken for a broken one", () => {
    // ADR 0020 decision 4: a run that prints nothing is indistinguishable from one that did
    // nothing. With a ledger, "applied nothing" is now a true and useful thing to be able to say.
    const line = describeMigrationRun(
      { applied: [], alreadyApplied: ALL_MIGRATION_FILE_NAMES },
      "lemn-conf-example",
    );

    expect(line).toContain("applied nothing");
    expect(line).toContain(
      `${String(ALL_MIGRATION_FILE_NAMES.length)} already applied`,
    );
  });

  it("never carries a credential into the line an operator sees", () => {
    const line = describeMigrationRun(
      { applied: ["0002_add_write_token_hash.sql"], alreadyApplied: [] },
      databaseNameOf(EXAMPLE_CONNECTION),
    );

    expect(line).toContain("lemn-conf-example");
    for (const secret of [
      "example_password",
      "example_user",
      "ep-example.example.invalid",
      "postgresql://",
    ]) {
      expect(line).not.toContain(secret);
    }
  });
});

/** Any statement that changes or removes ledger rows, or the ledger: the table bare, quoted or
 *  schema-qualified, as `migrate-status.ts` already names it. */
const REWRITES_THE_LEDGER =
  /\b(?:update|delete\s+from|truncate(?:\s+table)?|drop\s+table(?:\s+if\s+exists)?)\s+(?:only\s+)?(?:"?public"?\s*\.\s*)?"?schema_migrations\b/i;

const LEDGER_REWRITES = [
  "update schema_migrations set checksum = 'x'",
  "delete from schema_migrations where version = 1",
  "delete from public.schema_migrations",
  'delete from "schema_migrations"',
  'DELETE FROM "public"."schema_migrations"',
  "truncate schema_migrations",
  "truncate table public.schema_migrations",
  "drop table schema_migrations",
  'drop table if exists "schema_migrations"',
];

describe("the migration ledger's append-only rule", () => {
  it("is enforced by there being no update or delete against it anywhere in src/", () => {
    // Append-only cannot be granted away at the database, because migrations connect as the owner.
    // What can be checked is that this package never writes such a statement, which is the property
    // the rule actually asks for: a ledger row is a record of something that happened.
    // Every file, migrations included: a statement added to the status reader or to a migration
    // breaks the rule as surely as one in the runner.
    const sourceFiles = readdirSync(SOURCE_DIR, {
      recursive: true,
      encoding: "utf8",
    }).filter((path) => /\.(ts|sql)$/.test(path));
    const sourceOf = (path: string): string =>
      readFileSync(join(SOURCE_DIR, path), "utf8");
    const rewritingTheLedger = sourceFiles.filter((path) =>
      REWRITES_THE_LEDGER.test(sourceOf(path)),
    );
    const namingTheLedger = sourceFiles.filter((path) =>
      sourceOf(path).includes("schema_migrations"),
    );

    // The pattern is live: it finds every forbidden shape in a statement written here.
    expect(
      LEDGER_REWRITES.filter(
        (statement) => !REWRITES_THE_LEDGER.test(statement),
      ),
    ).toEqual([]);
    // The four files that name the ledger today, so the scan cannot pass by reading nothing.
    expect(namingTheLedger).toEqual(
      expect.arrayContaining([
        "migrate-status.ts",
        "migration-ledger.ts",
        "migration-plan.ts",
        "migration-status.ts",
      ]),
    );
    expect(rewritingTheLedger).toEqual([]);
  });
});

describe("databaseNameOf", () => {
  it("names the database in a well-formed connection string", () => {
    expect(databaseNameOf(EXAMPLE_CONNECTION)).toBe("lemn-conf-example");
  });

  it("never throws a URL error carrying the connection string it was handed", () => {
    // Node's ERR_INVALID_URL carries the whole input as an enumerable property, which the uncaught
    // exception printer emits — a misconfigured MIGRATION_DATABASE_URL would leak its password into
    // a deploy log. ADR 0008's incident, in a narrower shape.
    const malformed = "postgres://user:hunter2@@@not a url/lemn-conf-example";

    const name = databaseNameOf(malformed);

    expect(name).not.toContain("hunter2");
    expect(name).not.toContain("postgres://");
  });

  // Findings A and B (security and logic review): a connection string with no `//` authority parses
  // without throwing, so it took a different path than the unparseable case above. `new URL` reads
  // everything after the scheme's single slash as the pathname, which is where a credential hides.
  it.each([
    "postgres:/user:pw@host/lemn-conf-v2",
    "postgresql:/user:pw@host/lemn-conf-v2",
  ])(
    "never returns the raw pathname's credential for a connection string with no trusted authority: %s",
    (noAuthorityUrl) => {
      const name = databaseNameOf(noAuthorityUrl);

      expect(name).not.toContain("user:pw@host");
      expect(name).not.toBe("lemn-conf-v2");
    },
  );

  it("refuses postgres:host, whose empty host the driver would fall back on PGHOST/PGDATABASE for", () => {
    expect(databaseNameOf("postgres:host")).not.toBe("host");
  });

  it("refuses a non-postgres scheme even when the rest of the URL is well-formed", () => {
    expect(databaseNameOf("socket://x.invalid/lemn-conf-v2")).not.toBe(
      "lemn-conf-v2",
    );
  });

  it("returns the same placeholder for every no-authority shape, so the check can always refuse it", () => {
    const first = databaseNameOf("postgres:/user:pw@host/lemn-conf-v2");
    const second = databaseNameOf("postgres:host");

    expect(first).toBe(second);
  });
});

describe("describeMigrationFailure", () => {
  it("prints the domain error's name and message", () => {
    const line = describeMigrationFailure(
      new MigrationSequenceError("the ledger has a hole"),
    );

    expect(line).toContain("MigrationSequenceError");
    expect(line).toContain("the ledger has a hole");
  });

  it("never prints the wrapped driver error, which is where a connection string hides", () => {
    const driverError = new Error(
      "connect failed: postgresql://user:example_password@ep-example.example.invalid/db",
    );
    const wrapped = new MigrationExecutionError(
      'Could not connect to "lemn-conf-example" to run migrations.',
      { cause: driverError },
    );

    const line = describeMigrationFailure(wrapped);

    expect(line).toContain("lemn-conf-example");
    for (const secret of [
      "example_password",
      "ep-example.example.invalid",
      "postgresql://",
    ]) {
      expect(line).not.toContain(secret);
    }
  });

  it("says nothing about an unexpected error beyond its type", () => {
    const line = describeMigrationFailure(
      new TypeError("wss://ep-secret.example.invalid refused the connection"),
    );

    expect(line).toContain("TypeError");
    expect(line).not.toContain("ep-secret.example.invalid");
  });
});

describe("the migrate CLI", () => {
  it("prints the database name, never the connection string it was given", () => {
    const source = readFileSync(resolve(SOURCE_DIR, "migrate.ts"), "utf8");
    const cli = source.slice(source.indexOf("if (isDirectCliInvocation)"));

    expect(cli).toMatch(
      /describeMigrationRun\(\s*summary,\s*printReachedDatabaseName\(/,
    );
    expect(cli).not.toMatch(/describeMigrationRun\([^;]*databaseNameOf\(/);
    // A connection string printed into a transcript is a credential leak that has already happened
    // once on this project (ADR 0008's setup incident). Pinned as "there is exactly one print, and
    // it prints the described run" — which, with the assertion above, fixes what reaches the log.
    expect(cli.match(/console\.log\(/g) ?? []).toHaveLength(1);
    expect(cli).toMatch(/console\.log\(\s*describeMigrationRun\(/);
    // The whole printed expression, not its opening: an argument appended to it would pass the
    // patterns above and leak. Whitespace and trailing commas are the formatter's, so they go.
    const printed = /console\.log\(([\s\S]*?)\);/.exec(cli)?.[1] ?? "";
    expect(
      printed.replace(/\s+/g, "").replace(/,\)/g, ")").replace(/,$/, ""),
    ).toBe(
      "describeMigrationRun(summary,printReachedDatabaseName({databaseName,environment}))",
    );
    // And the connection string goes to exactly the three places that read a name from it or
    // connect with it, so it cannot reach the print under another name.
    expect(cli.match(/\bconnectionUrl\b/g) ?? []).toHaveLength(3);
    expect(cli).toContain("const connectionUrl = readMigrationDatabaseUrl();");
    expect(cli).toContain("databaseNameOf(connectionUrl)");
    expect(cli).toMatch(/runMigrations\(\s*connectionUrl,/);
    // Nor is it read a second time, or sent out by a road the two counts above do not watch.
    expect(cli.match(/readMigrationDatabaseUrl\(/g) ?? []).toHaveLength(1);
    expect(cli).not.toMatch(/console\.(?!log\(|error\()/);
    expect(cli).not.toMatch(/process\.(?:stdout|stderr)\b/);
  });

  it("catches a failed run rather than letting Node print the driver's error object", () => {
    const source = readFileSync(resolve(SOURCE_DIR, "migrate.ts"), "utf8");
    const cli = source.slice(source.indexOf("if (isDirectCliInvocation)"));

    expect(cli).toMatch(/console\.error\(describeMigrationFailure\(error\)\)/);
    expect(cli).toContain("process.exitCode = 1");
    // One print on each path, and each goes through a function that redacts.
    expect(cli.match(/console\.error\(/g) ?? []).toHaveLength(1);
  });
});
