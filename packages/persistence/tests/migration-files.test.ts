import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { checksumOfMigration } from "../src/migration-checksum.js";
import { MigrationSequenceError } from "../src/migration-errors.js";
import { readMigrationFiles } from "../src/migration-files.js";

function directoryContaining(fileNames: readonly string[]): string {
  const directory = mkdtempSync(resolve(tmpdir(), "lemnaria-migrations-"));
  for (const fileName of fileNames) {
    writeFileSync(resolve(directory, fileName), "select 1;\n", "utf8");
  }
  return directory;
}

describe("readMigrationFiles", () => {
  it("reads this repository's own migrations as a contiguous run from version 1", () => {
    const migrations = readMigrationFiles();

    expect(migrations.map((migration) => migration.version)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21,
      22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39,
      40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57,
      58, 59, 60, 61, 62, 63, 64, 65, 66, 67,
    ]);
    expect(migrations.map((migration) => migration.fileName)).toEqual([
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
      "0056_organization_host_and_id_checks.sql",
      "0057_create_organization_settings.sql",
      "0058_create_platform_rate_limit_counters.sql",
      "0059_create_organization_signups.sql",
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

  it("checksums each file's own contents", () => {
    const [first] = readMigrationFiles();

    expect(first?.checksum).toBe(checksumOfMigration(first?.sql ?? ""));
    expect(first?.sql).toContain("create table if not exists designs");
  });

  it("refuses a hole in the sequence, because the resulting schema is one nobody tested", () => {
    const directory = directoryContaining(["0001_first.sql", "0003_third.sql"]);

    expect(() => readMigrationFiles(directory)).toThrow(MigrationSequenceError);
  });

  it("refuses two files claiming the same version", () => {
    const directory = directoryContaining([
      "0001_first.sql",
      "0001_also_first.sql",
    ]);

    expect(() => readMigrationFiles(directory)).toThrow(MigrationSequenceError);
  });

  it("refuses a directory that starts at a version other than 1", () => {
    const directory = directoryContaining(["0002_second.sql"]);

    expect(() => readMigrationFiles(directory)).toThrow(MigrationSequenceError);
  });

  it("ignores files that are not named as migrations, rather than trying to run them", () => {
    const directory = directoryContaining([
      "0001_first.sql",
      "0001_first.sql.bak",
      "README.md",
    ]);

    expect(readMigrationFiles(directory).map((file) => file.fileName)).toEqual([
      "0001_first.sql",
    ]);
  });

  it("refuses a directory with no migrations at all, rather than reporting a clean run", () => {
    expect(() => readMigrationFiles(directoryContaining([]))).toThrow(
      MigrationSequenceError,
    );
  });
});
