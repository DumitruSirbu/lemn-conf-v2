import { afterEach, describe, expect, it, vi } from "vitest";

import { ATTENDED_MIGRATIONS } from "../src/attended-migrations.js";
import {
  checkAttendedMigrationsPending,
  pendingAttendedMigrations,
} from "../src/attended-pending-check.js";
import type { LedgerReader } from "../src/attended-pending-check.js";
import {
  MigrationChecksumMismatchError,
  MigrationSequenceError,
} from "../src/migration-errors.js";
import { readMigrationFiles } from "../src/migration-files.js";
import type { MigrationLedgerReading } from "../src/migration-status.js";
import { spawnPersistenceCli } from "./support/spawn-persistence-cli.js";

/**
 * M18 W8b option (c), the pending half (ADR 0096 decision 5): the pipeline refuses to run while a migration that needs
 * an operator is still pending, and runs normally once the owner has applied it. Offline throughout: the ledger is
 * handed in, and the spawned arms refuse before they open any connection.
 *
 * Every connection string here is on the `.invalid` TLD (RFC 6761) and names the unlisted probe database, which the
 * environment check accepts as its own label, so no arm can reach a real database even if the reader were not injected.
 */

const PROBE_USER = "probe-user";
const PROBE_SECRET = "probe-secret-4d1e";
const PROBE_HOST = "db.example.invalid";
const PROBE_DATABASE = "lemnaria_cli_probe";
const PROBE_URL = `postgres://${PROBE_USER}:${PROBE_SECRET}@${PROBE_HOST}/${PROBE_DATABASE}`;
const MISMATCHING_URL = `postgres://${PROBE_USER}:${PROBE_SECRET}@${PROBE_HOST}/lemn-conf-v2`;
const SECRETS = [PROBE_USER, PROBE_SECRET, PROBE_HOST, "://"];

const DEPLOY_ORDER_RUNBOOK = "docs/runbooks/m18-deploy-order.md";

/** The twelve attended files, written out so that dropping one from `ATTENDED_MIGRATIONS` turns a test red. */
const EXPECTED_ATTENDED_FILE_NAMES = [
  "0048_accounts_keys_contract.sql",
  "0049_price_dashboard_keys_contract.sql",
  "0050_presets_and_translations_keys_contract.sql",
  "0051_organization_foreign_keys.sql",
  "0052_contact_and_digest_keys_contract.sql",
  "0053_csp_keys_contract.sql",
  "0054_enable_row_level_security.sql",
  "0055_organization_has_no_default.sql",
  "0057_create_organization_settings.sql",
  "0060_guard_provisioning_inserts.sql",
  "0061_create_daily_allowance_usage.sql",
  "0062_create_account_premium_passes.sql",
  "0063_organization_settings_revision_and_shop_phone.sql",
  "0064_create_credit_ledger_entries.sql",
  "0065_create_credit_balances.sql",
  "0066_create_payment_intents.sql",
  "0067_create_provider_events.sql",
];
const FIRST_ATTENDED_VERSION = 48;
const LAST_ATTENDED_VERSION = 67;

type PresentLedger = Extract<MigrationLedgerReading, { kind: "present" }>;

function ledgerThrough(lastVersion: number): PresentLedger {
  return {
    kind: "present",
    applied: readMigrationFiles()
      .filter((file) => file.version <= lastVersion)
      .map(({ version, fileName, checksum }) => ({
        version,
        fileName,
        checksum,
      })),
  };
}

const ABSENT_LEDGER: MigrationLedgerReading = { kind: "absent" };

function namesOf(files: readonly { readonly fileName: string }[]): string[] {
  return files.map((file) => file.fileName);
}

function expectNoSecretIn(...streams: readonly string[]): void {
  for (const stream of streams) {
    for (const secret of SECRETS) expect(stream).not.toContain(secret);
  }
}

describe("pendingAttendedMigrations", () => {
  const files = readMigrationFiles();

  it("returns 0048 to 0055, 0057 and 0060 to 0067 for a ledger at 0047", () => {
    const pending = pendingAttendedMigrations(
      files,
      ledgerThrough(FIRST_ATTENDED_VERSION - 1),
      ATTENDED_MIGRATIONS,
    );

    expect(namesOf(pending)).toEqual(EXPECTED_ATTENDED_FILE_NAMES);
  });

  it("returns 0054, 0055, 0057 and 0060 to 0067 for a ledger at 0053", () => {
    const pending = pendingAttendedMigrations(
      files,
      ledgerThrough(53),
      ATTENDED_MIGRATIONS,
    );

    expect(namesOf(pending)).toEqual([
      "0054_enable_row_level_security.sql",
      "0055_organization_has_no_default.sql",
      "0057_create_organization_settings.sql",
      "0060_guard_provisioning_inserts.sql",
      "0061_create_daily_allowance_usage.sql",
      "0062_create_account_premium_passes.sql",
      "0063_organization_settings_revision_and_shop_phone.sql",
      "0064_create_credit_ledger_entries.sql",
      "0065_create_credit_balances.sql",
      "0066_create_payment_intents.sql",
      "0067_create_provider_events.sql",
    ]);
  });

  it("returns 0055, 0057 and 0060 to 0067 for a ledger at 0054", () => {
    const pending = pendingAttendedMigrations(
      files,
      ledgerThrough(54),
      ATTENDED_MIGRATIONS,
    );

    expect(namesOf(pending)).toEqual([
      "0055_organization_has_no_default.sql",
      "0057_create_organization_settings.sql",
      "0060_guard_provisioning_inserts.sql",
      "0061_create_daily_allowance_usage.sql",
      "0062_create_account_premium_passes.sql",
      "0063_organization_settings_revision_and_shop_phone.sql",
      "0064_create_credit_ledger_entries.sql",
      "0065_create_credit_balances.sql",
      "0066_create_payment_intents.sql",
      "0067_create_provider_events.sql",
    ]);
  });

  it("returns 0057 and 0060 to 0067 for a ledger at 0056, the state M18's databases are in", () => {
    const pending = pendingAttendedMigrations(
      files,
      ledgerThrough(56),
      ATTENDED_MIGRATIONS,
    );

    expect(namesOf(pending)).toEqual([
      "0057_create_organization_settings.sql",
      "0060_guard_provisioning_inserts.sql",
      "0061_create_daily_allowance_usage.sql",
      "0062_create_account_premium_passes.sql",
      "0063_organization_settings_revision_and_shop_phone.sql",
      "0064_create_credit_ledger_entries.sql",
      "0065_create_credit_balances.sql",
      "0066_create_payment_intents.sql",
      "0067_create_provider_events.sql",
    ]);
  });

  it.each([57, 58, 59])(
    "returns 0060 to 0067 for a ledger at %i, because 0058 and 0059 are not attended",
    (version) => {
      expect(
        namesOf(
          pendingAttendedMigrations(
            files,
            ledgerThrough(version),
            ATTENDED_MIGRATIONS,
          ),
        ),
      ).toEqual([
        "0060_guard_provisioning_inserts.sql",
        "0061_create_daily_allowance_usage.sql",
        "0062_create_account_premium_passes.sql",
        "0063_organization_settings_revision_and_shop_phone.sql",
        "0064_create_credit_ledger_entries.sql",
        "0065_create_credit_balances.sql",
        "0066_create_payment_intents.sql",
        "0067_create_provider_events.sql",
      ]);
    },
  );

  it("returns 0061 to 0067 for a ledger at 0060", () => {
    expect(
      namesOf(
        pendingAttendedMigrations(
          files,
          ledgerThrough(60),
          ATTENDED_MIGRATIONS,
        ),
      ),
    ).toEqual([
      "0061_create_daily_allowance_usage.sql",
      "0062_create_account_premium_passes.sql",
      "0063_organization_settings_revision_and_shop_phone.sql",
      "0064_create_credit_ledger_entries.sql",
      "0065_create_credit_balances.sql",
      "0066_create_payment_intents.sql",
      "0067_create_provider_events.sql",
    ]);
  });

  it("returns 0062 to 0067 for a ledger at 0061", () => {
    expect(
      namesOf(
        pendingAttendedMigrations(
          files,
          ledgerThrough(61),
          ATTENDED_MIGRATIONS,
        ),
      ),
    ).toEqual([
      "0062_create_account_premium_passes.sql",
      "0063_organization_settings_revision_and_shop_phone.sql",
      "0064_create_credit_ledger_entries.sql",
      "0065_create_credit_balances.sql",
      "0066_create_payment_intents.sql",
      "0067_create_provider_events.sql",
    ]);
  });

  it("returns nothing for a ledger at 0067", () => {
    expect(
      pendingAttendedMigrations(
        files,
        ledgerThrough(LAST_ATTENDED_VERSION),
        ATTENDED_MIGRATIONS,
      ),
    ).toEqual([]);
  });

  it("returns every attended file, and only those, for an absent ledger", () => {
    const pending = pendingAttendedMigrations(
      files,
      ABSENT_LEDGER,
      ATTENDED_MIGRATIONS,
    );

    expect(namesOf(pending)).toEqual(EXPECTED_ATTENDED_FILE_NAMES);
  });

  it("ignores a pending file that is not attended", () => {
    const pending = pendingAttendedMigrations(
      files,
      ledgerThrough(40),
      ATTENDED_MIGRATIONS,
    );

    expect(namesOf(pending)).toEqual(EXPECTED_ATTENDED_FILE_NAMES);
    expect(files.filter((file) => file.version > 40).length).toBeGreaterThan(
      pending.length,
    );
  });

  it("throws for a ledger ahead of the checkout, and never reads it as nothing pending", () => {
    const applied = [
      ...ledgerThrough(LAST_ATTENDED_VERSION).applied,
      { version: 999, fileName: "0999_from_the_future.sql", checksum: "x" },
    ];

    expect(() =>
      pendingAttendedMigrations(
        files,
        { kind: "present", applied },
        ATTENDED_MIGRATIONS,
      ),
    ).toThrow(MigrationSequenceError);
  });

  it("throws for a ledger with a gap before an applied file", () => {
    const applied = ledgerThrough(LAST_ATTENDED_VERSION).applied.filter(
      (row) => row.version !== FIRST_ATTENDED_VERSION,
    );

    expect(() =>
      pendingAttendedMigrations(
        files,
        { kind: "present", applied },
        ATTENDED_MIGRATIONS,
      ),
    ).toThrow(MigrationSequenceError);
  });

  it("throws for an applied file whose checksum has changed", () => {
    const applied = ledgerThrough(LAST_ATTENDED_VERSION).applied.map((row) =>
      row.version === FIRST_ATTENDED_VERSION
        ? { ...row, checksum: "edited-after-applying" }
        : row,
    );

    expect(() =>
      pendingAttendedMigrations(
        files,
        { kind: "present", applied },
        ATTENDED_MIGRATIONS,
      ),
    ).toThrow(MigrationChecksumMismatchError);
  });
});

describe("checkAttendedMigrationsPending, in this process with the ledger handed in", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function readerReturning(ledger: MigrationLedgerReading): LedgerReader {
    return vi.fn(() => Promise.resolve(ledger));
  }

  async function runDeclaring(
    environment: string | undefined,
    readLedger: LedgerReader,
  ) {
    const argv = ["node", "attended-pending-check.ts"];
    if (environment !== undefined) argv.push(environment);
    return checkAttendedMigrationsPending({ argv, readLedger });
  }

  it("refuses with exit 1 while attended files are pending, naming each, the runbook and the decision", async () => {
    vi.stubEnv("MIGRATION_DATABASE_URL", PROBE_URL);

    const verdict = await runDeclaring(
      PROBE_DATABASE,
      readerReturning(ledgerThrough(FIRST_ATTENDED_VERSION - 1)),
    );

    expect(verdict.exitCode).toBe(1);
    for (const name of EXPECTED_ATTENDED_FILE_NAMES)
      expect(verdict.output).toContain(name);
    expect(verdict.output).toContain(DEPLOY_ORDER_RUNBOOK);
    expect(verdict.output).toContain("ADR 0096 decision 5");
    expect(verdict.output).toContain(`(${PROBE_DATABASE})`);
    expectNoSecretIn(verdict.output);
  });

  it("names only the attended files still pending when the ledger is at 0054", async () => {
    vi.stubEnv("MIGRATION_DATABASE_URL", PROBE_URL);

    const verdict = await runDeclaring(
      PROBE_DATABASE,
      readerReturning(ledgerThrough(54)),
    );

    expect(verdict.exitCode).toBe(1);
    expect(verdict.output).toContain("0055_organization_has_no_default.sql");
    expect(verdict.output).toContain("0057_create_organization_settings.sql");
    expect(verdict.output).toContain("0060_guard_provisioning_inserts.sql");
    expect(verdict.output).not.toContain("0054_enable_row_level_security.sql");
  });

  it("refuses with every attended file named for an absent ledger", async () => {
    vi.stubEnv("MIGRATION_DATABASE_URL", PROBE_URL);

    const verdict = await runDeclaring(
      PROBE_DATABASE,
      readerReturning(ABSENT_LEDGER),
    );

    expect(verdict.exitCode).toBe(1);
    for (const name of EXPECTED_ATTENDED_FILE_NAMES)
      expect(verdict.output).toContain(name);
  });

  it("passes with exit 0 and prints a line saying so when no attended file is pending", async () => {
    vi.stubEnv("MIGRATION_DATABASE_URL", PROBE_URL);

    const verdict = await runDeclaring(
      PROBE_DATABASE,
      readerReturning(ledgerThrough(LAST_ATTENDED_VERSION)),
    );

    expect(verdict.exitCode).toBe(0);
    expect(verdict.output).toContain("no attended migration is pending");
    expect(verdict.output).toContain(`(${PROBE_DATABASE})`);
    expectNoSecretIn(verdict.output);
  });

  it("is exit 1 with no clean line when the ledger is ahead of the checkout", async () => {
    vi.stubEnv("MIGRATION_DATABASE_URL", PROBE_URL);
    const ahead: MigrationLedgerReading = {
      kind: "present",
      applied: [
        ...ledgerThrough(LAST_ATTENDED_VERSION).applied,
        { version: 999, fileName: "0999_from_the_future.sql", checksum: "x" },
      ],
    };

    const verdict = await runDeclaring(PROBE_DATABASE, readerReturning(ahead));

    expect(verdict.exitCode).toBe(1);
    expect(verdict.output).toContain(
      "This checkout is older than the database",
    );
    expect(verdict.output).not.toContain("no attended migration is pending");
  });

  it("is exit 1 with no clean line when the ledger has a gap before an applied file", async () => {
    vi.stubEnv("MIGRATION_DATABASE_URL", PROBE_URL);
    const withGap: MigrationLedgerReading = {
      kind: "present",
      applied: ledgerThrough(LAST_ATTENDED_VERSION).applied.filter(
        (row) => row.version !== FIRST_ATTENDED_VERSION,
      ),
    };

    const verdict = await runDeclaring(
      PROBE_DATABASE,
      readerReturning(withGap),
    );

    expect(verdict.exitCode).toBe(1);
    expect(verdict.output).toContain("MigrationSequenceError");
    expect(verdict.output).not.toContain("no attended migration is pending");
  });

  it("prints no driver text when the read throws an error carrying the connection string", async () => {
    vi.stubEnv("MIGRATION_DATABASE_URL", PROBE_URL);
    const failing: LedgerReader = () =>
      Promise.reject(new Error(`connect ECONNREFUSED ${PROBE_URL}`));

    const verdict = await runDeclaring(PROBE_DATABASE, failing);

    expect(verdict.exitCode).toBe(1);
    expect(verdict.output).toContain("unexpected Error");
    expectNoSecretIn(verdict.output);
  });

  it.each([
    {
      label: "MIGRATION_DATABASE_URL is unset",
      url: "",
      environment: PROBE_DATABASE,
      says: "MIGRATION_DATABASE_URL",
    },
    {
      label: "no environment is declared",
      url: PROBE_URL,
      environment: undefined,
      says: "needs the name of the environment",
    },
    {
      label: "the declared environment does not reach the database",
      url: MISMATCHING_URL,
      environment: "preview",
      says: "preview",
    },
  ])(
    "exits 1 before any read when $label",
    async ({ url, environment, says }) => {
      vi.stubEnv("MIGRATION_DATABASE_URL", url);
      const readLedger = readerReturning(ledgerThrough(LAST_ATTENDED_VERSION));

      const verdict = await runDeclaring(environment, readLedger);

      expect(verdict.exitCode).toBe(1);
      expect(verdict.output).toContain(says);
      expect(readLedger).not.toHaveBeenCalled();
      expectNoSecretIn(verdict.output);
    },
  );
});

describe("migrate:attended-pending-check, spawned as the pipeline runs it", () => {
  async function spawnWith(
    args: readonly string[],
    migrationUrl: string,
  ): ReturnType<typeof spawnPersistenceCli> {
    return spawnPersistenceCli("src/attended-pending-check.ts", args, {
      MIGRATION_DATABASE_URL: migrationUrl,
    });
  }

  it("exits 1 with one prefixed stderr line naming the variable when the credential is missing", async () => {
    const result = await spawnWith([PROBE_DATABASE], "");

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr.trim().split("\n")).toHaveLength(1);
    expect(result.stderr).toMatch(/^\[migrate:attended-pending\] /);
    expect(result.stderr).toContain("MIGRATION_DATABASE_URL");
  });

  it("exits 1 when no environment is declared, leaking nothing", async () => {
    const result = await spawnWith([], PROBE_URL);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("needs the name of the environment");
    expectNoSecretIn(result.stderr);
  });

  it("exits 1 when the declared environment does not reach the database, leaking nothing", async () => {
    const result = await spawnWith(["preview"], MISMATCHING_URL);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toMatch(/^\[migrate:attended-pending\] /);
    expectNoSecretIn(result.stderr);
  });
});
