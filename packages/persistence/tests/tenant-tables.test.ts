import { describe, expect, it } from "vitest";

import { referencesWithoutAnOrganizationPredicate } from "./support/organization-predicate-census.js";
import {
  M18_PLATFORM_TABLES,
  M18_TENANT_TABLES,
  M18_TENANT_TABLES_BY_FAMILY,
} from "./support/m18-tables.js";
import {
  PLATFORM_TABLES,
  TENANT_TABLES,
  TENANT_TABLES_ADDED_AFTER_M18,
} from "./support/tenant-tables.js";

/**
 * The frozen M18 lists and the live lists beside them (M23 W2 S1, D14). A test that describes M18 reads the frozen
 * lists and must not grow; a test of a rule that covers every table reads the live lists and must. The first block
 * pins the frozen lists to what M18 wrote, by hand and from no other list, so a table pushed into them is found here.
 */
describe("the frozen M18 lists", () => {
  it("hold the 27 tenant tables of M18's section 3, by family, each once", () => {
    expect(Object.keys(M18_TENANT_TABLES_BY_FAMILY)).toEqual([
      "designs",
      "accounts",
      "contactAndStaff",
      "priceDashboard",
      "presetsAndTranslations",
      "telemetry",
    ]);
    expect(M18_TENANT_TABLES).toHaveLength(27);
    expect(new Set(M18_TENANT_TABLES).size).toBe(27);
    expect(M18_TENANT_TABLES).not.toContain("organization_settings");
  });

  it("hold the three platform tables", () => {
    expect(M18_PLATFORM_TABLES).toEqual([
      "organizations",
      "organization_domains",
      "schema_migrations",
    ]);
  });
});

describe("the live lists", () => {
  it("are M18's 27 tenant tables, then organization_settings, then daily_allowance_usage and account_premium_passes, then the four billing tables, last", () => {
    expect(TENANT_TABLES).toEqual([
      ...M18_TENANT_TABLES,
      "organization_settings",
      "daily_allowance_usage",
      "account_premium_passes",
      "credit_ledger_entries",
      "credit_balances",
      "payment_intents",
      "provider_events",
    ]);
    expect(TENANT_TABLES).toHaveLength(34);
    expect(TENANT_TABLES_ADDED_AFTER_M18).toEqual([
      "organization_settings",
      "daily_allowance_usage",
      "account_premium_passes",
      "credit_ledger_entries",
      "credit_balances",
      "payment_intents",
      "provider_events",
    ]);
  });

  it("hold the platform tables M18 left, then platform_rate_limit_counters and organization_signups, and nothing a tenant list names", () => {
    expect(PLATFORM_TABLES).toEqual([
      ...M18_PLATFORM_TABLES,
      "platform_rate_limit_counters",
      "organization_signups",
    ]);
    expect(
      PLATFORM_TABLES.filter((table) => TENANT_TABLES.includes(table)),
    ).toEqual([]);
  });
});

describe("the statement rule covers the live list", () => {
  it("finds a read of organization_settings that names no organization", () => {
    expect(
      referencesWithoutAnOrganizationPredicate(
        "select locales from organization_settings where default_locale = ?",
      ),
    ).toEqual(["organization_settings"]);
  });

  it("finds a read of daily_allowance_usage that names no organization", () => {
    expect(
      referencesWithoutAnOrganizationPredicate(
        "select used from daily_allowance_usage where account_id = ?::text and day = ?::date",
      ),
    ).toEqual(["daily_allowance_usage"]);
  });

  it("finds an insert into organization_settings that does not list the organization first", () => {
    expect(
      referencesWithoutAnOrganizationPredicate(
        "insert into organization_settings (locales, default_locale) values (?, ?)",
      ),
    ).toEqual(["insert into organization_settings"]);
  });

  it("accepts a read of organization_settings that names its organization", () => {
    expect(
      referencesWithoutAnOrganizationPredicate(
        "select locales from organization_settings where organization_id = ?::bigint",
      ),
    ).toEqual([]);
  });
});
