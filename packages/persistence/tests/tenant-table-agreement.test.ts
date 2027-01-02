import { describe, expect, it } from "vitest";

import {
  ORGANIZATION_COLUMN_EXCLUSION,
  ORGANIZATION_COLUMN_EXCLUSIONS,
  tenantTableDisagreements,
} from "./support/tenant-table-agreement.js";
import type { CatalogueTableRow } from "./support/tenant-table-agreement.js";

/**
 * The W8b-3 comparison between the tenant table list and the catalogue, over synthetic rows, so it is shown to fail
 * without a database. The live file feeds it the real catalogue after `0054` is applied (S3).
 */
const WITH_COLUMN = { dataType: "bigint", isNullable: false } as const;
const NULLABLE_COLUMN = { dataType: "bigint", isNullable: true } as const;

/**
 * The clean catalogue, written out here and built from neither `TENANT_TABLES` nor `PLATFORM_TABLES`: a catalogue
 * derived from the lists would agree with them whatever they held, and the clean control could not fail on their content.
 */
const CLEAN_TENANT_TABLES = [
  "designs",
  "design_share_links",
  "design_thumbnails",
  "design_notes",
  "design_request_states",
  "design_staff_seen",
  "design_price_notices",
  "accounts",
  "account_sessions",
  "account_email_tokens",
  "contact_submissions",
  "contact_submission_views",
  "staff_audit_events",
  "staff_change_digest_rounds",
  "staff_change_digest_entries",
  "price_book_versions",
  "price_book_draft",
  "catalogue_availability_head",
  "catalogue_availability_changes",
  "kitchen_defaults",
  "presets",
  "preset_working_copies",
  "translation_versions",
  "translation_draft",
  "rate_limit_counters",
  "csp_reports",
  "csp_report_cursor",
  "organization_settings",
  "daily_allowance_usage",
  "account_premium_passes",
  "credit_ledger_entries",
  "credit_balances",
  "payment_intents",
  "provider_events",
];

const CLEAN_PLATFORM_TABLES = [
  "organizations",
  "organization_domains",
  "schema_migrations",
  "platform_rate_limit_counters",
  "organization_signups",
];

function tenantRow(tableName: string): CatalogueTableRow {
  return { tableName, organizationId: WITH_COLUMN };
}

/** The platform tables that carry the column: the host map's is not null, the sign-up table's is nullable. */
function platformColumnOf(
  tableName: string,
): CatalogueTableRow["organizationId"] {
  if (tableName === "organization_signups") return NULLABLE_COLUMN;
  return ORGANIZATION_COLUMN_EXCLUSIONS.includes(tableName)
    ? WITH_COLUMN
    : null;
}

function platformRow(tableName: string): CatalogueTableRow {
  return {
    tableName,
    organizationId: platformColumnOf(tableName),
  };
}

function cleanCatalogue(): CatalogueTableRow[] {
  return [
    ...CLEAN_TENANT_TABLES.map(tenantRow),
    ...CLEAN_PLATFORM_TABLES.map(platformRow),
  ];
}

function without(
  rows: readonly CatalogueTableRow[],
  tableName: string,
): CatalogueTableRow[] {
  return rows.filter((row) => row.tableName !== tableName);
}

describe("tenantTableDisagreements", () => {
  it("reports nothing for the 34 tenant tables and the five platform tables, `organization_domains` and `organization_signups` carrying the column", () => {
    const rows = cleanCatalogue();

    expect(rows).toHaveLength(39);
    expect(tenantTableDisagreements(rows)).toEqual([]);
  });

  it("reports a planted 35th table that has an organization_id column", () => {
    const rows = [...cleanCatalogue(), tenantRow("planted_35th")];

    expect(tenantTableDisagreements(rows)).toEqual([
      "planted_35th has an organization_id column and is not a listed tenant table",
    ]);
  });

  it("reports a planted base table that is in neither list, whether or not it has an organization_id column", () => {
    const withoutColumn = {
      tableName: "planted_unclassified",
      organizationId: null,
    };

    expect(
      tenantTableDisagreements([...cleanCatalogue(), withoutColumn]),
    ).toEqual([
      "planted_unclassified is a base table in neither the tenant list nor the platform list",
    ]);
    expect(
      tenantTableDisagreements([
        ...cleanCatalogue(),
        tenantRow("planted_unclassified"),
      ]),
    ).toEqual([
      "planted_unclassified has an organization_id column and is not a listed tenant table",
    ]);
  });

  it("compares unclassified tables with the platform list it is given", () => {
    const shortPlatformList = CLEAN_PLATFORM_TABLES.filter(
      (table) => table !== "schema_migrations",
    );

    expect(
      tenantTableDisagreements(
        cleanCatalogue(),
        CLEAN_TENANT_TABLES,
        shortPlatformList,
      ),
    ).toEqual([
      "schema_migrations is a base table in neither the tenant list nor the platform list",
    ]);
  });

  it("reports the platform rate-limit counter as unclassified when the platform list does not name it", () => {
    const listWithoutTheCounter = CLEAN_PLATFORM_TABLES.filter(
      (table) => table !== "platform_rate_limit_counters",
    );

    expect(
      tenantTableDisagreements(
        cleanCatalogue(),
        CLEAN_TENANT_TABLES,
        listWithoutTheCounter,
      ),
    ).toEqual([
      "platform_rate_limit_counters is a base table in neither the tenant list nor the platform list",
    ]);
  });

  it("reports the platform rate-limit counter if a migration ever gives it an organization_id column", () => {
    const rows = [
      ...without(cleanCatalogue(), "platform_rate_limit_counters"),
      tenantRow("platform_rate_limit_counters"),
    ];

    expect(tenantTableDisagreements(rows)).toEqual([
      "platform_rate_limit_counters has an organization_id column and is not a listed tenant table",
    ]);
  });

  it("accepts the sign-up table's nullable organization_id and flags a tenant table's, so the exclusion is by name and not by nullability", () => {
    const rows = cleanCatalogue();
    const plantedWithNullableColumn: CatalogueTableRow = {
      tableName: "planted_nullable",
      organizationId: NULLABLE_COLUMN,
    };

    expect(
      rows.find(({ tableName }) => tableName === "organization_signups")
        ?.organizationId,
    ).toEqual(NULLABLE_COLUMN);
    expect(tenantTableDisagreements(rows)).toEqual([]);
    expect(
      tenantTableDisagreements([...rows, plantedWithNullableColumn]),
    ).toEqual([
      "planted_nullable has an organization_id column and is not a listed tenant table",
    ]);
  });

  it("reports a listed table whose organization_id column was removed", () => {
    const rows = [
      ...without(cleanCatalogue(), "presets"),
      { tableName: "presets", organizationId: null },
    ];

    expect(tenantTableDisagreements(rows)).toEqual([
      "presets is listed and has no organization_id column",
    ]);
  });

  it("reports a listed table missing from the catalogue", () => {
    expect(
      tenantTableDisagreements(without(cleanCatalogue(), "csp_reports")),
    ).toEqual(["csp_reports is listed and is not in the catalogue"]);
  });

  it("reports a listed table whose column is not bigint, and one whose column is nullable", () => {
    const rows = [
      ...without(without(cleanCatalogue(), "designs"), "accounts"),
      {
        tableName: "designs",
        organizationId: { dataType: "integer", isNullable: false },
      },
      {
        tableName: "accounts",
        organizationId: { dataType: "bigint", isNullable: true },
      },
    ];

    expect(tenantTableDisagreements(rows).sort()).toEqual([
      "accounts.organization_id is nullable, expected not null",
      "designs.organization_id is integer, expected bigint",
    ]);
  });

  it("excludes `organization_domains` and `organization_signups` by name and no other table with the column", () => {
    const rows = [...cleanCatalogue(), tenantRow("organizations")];

    expect(ORGANIZATION_COLUMN_EXCLUSION).toBe("organization_domains");
    expect(ORGANIZATION_COLUMN_EXCLUSIONS).toEqual([
      "organization_domains",
      "organization_signups",
    ]);
    expect(tenantTableDisagreements(rows)).toEqual([
      "organizations has an organization_id column and is not a listed tenant table",
    ]);
  });

  it("compares with the list it is given, not with the catalogue it is reading", () => {
    const shortList = CLEAN_TENANT_TABLES.filter(
      (table) => table !== "design_notes",
    );

    expect(tenantTableDisagreements(cleanCatalogue(), shortList)).toEqual([
      "design_notes has an organization_id column and is not a listed tenant table",
    ]);
  });
});
