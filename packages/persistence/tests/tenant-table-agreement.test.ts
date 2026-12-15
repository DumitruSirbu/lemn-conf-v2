import { describe, expect, it } from "vitest";

import {
  ORGANIZATION_COLUMN_EXCLUSION,
  tenantTableDisagreements,
} from "./support/tenant-table-agreement.js";
import type { CatalogueTableRow } from "./support/tenant-table-agreement.js";
import { PLATFORM_TABLES, TENANT_TABLES } from "./support/tenant-tables.js";

/**
 * The W8b-3 comparison between the tenant table list and the catalogue, over synthetic rows, so it is shown to fail
 * without a database. The live file feeds it the real catalogue after `0054` is applied (S3).
 */
const WITH_COLUMN = { dataType: "bigint", isNullable: false } as const;

function tenantRow(tableName: string): CatalogueTableRow {
  return { tableName, organizationId: WITH_COLUMN };
}

function platformRow(tableName: string): CatalogueTableRow {
  return {
    tableName,
    organizationId:
      tableName === ORGANIZATION_COLUMN_EXCLUSION ? WITH_COLUMN : null,
  };
}

function cleanCatalogue(): CatalogueTableRow[] {
  return [...TENANT_TABLES.map(tenantRow), ...PLATFORM_TABLES.map(platformRow)];
}

function without(
  rows: readonly CatalogueTableRow[],
  tableName: string,
): CatalogueTableRow[] {
  return rows.filter((row) => row.tableName !== tableName);
}

describe("tenantTableDisagreements", () => {
  it("reports nothing for the 27 tenant tables and the three platform tables, `organization_domains` carrying the column", () => {
    const rows = cleanCatalogue();

    expect(rows).toHaveLength(30);
    expect(tenantTableDisagreements(rows)).toEqual([]);
  });

  it("reports a planted 28th table that has an organization_id column", () => {
    const rows = [...cleanCatalogue(), tenantRow("planted_28th")];

    expect(tenantTableDisagreements(rows)).toEqual([
      "planted_28th has an organization_id column and is not a listed tenant table",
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

  it("excludes `organization_domains` by name and no other table with the column", () => {
    const rows = [...cleanCatalogue(), tenantRow("organizations")];

    expect(ORGANIZATION_COLUMN_EXCLUSION).toBe("organization_domains");
    expect(tenantTableDisagreements(rows)).toEqual([
      "organizations has an organization_id column and is not a listed tenant table",
    ]);
  });

  it("compares with the list it is given, not with the catalogue it is reading", () => {
    const shortList = TENANT_TABLES.filter((table) => table !== "design_notes");

    expect(tenantTableDisagreements(cleanCatalogue(), shortList)).toEqual([
      "design_notes has an organization_id column and is not a listed tenant table",
    ]);
  });
});
