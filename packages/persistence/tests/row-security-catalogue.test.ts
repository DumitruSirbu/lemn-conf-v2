import { describe, expect, it } from "vitest";

import {
  MEASURED_POLICY_TEXT,
  POLICY_NAME,
  rowSecurityDisagreements,
} from "./support/row-security-catalogue.js";
import type {
  PolicyRow,
  RowSecurityCatalogue,
  RowSecurityTableRow,
} from "./support/row-security-catalogue.js";
import {
  tablesForcedBy,
  tablesForcedBy0054,
} from "./support/migration-0054-tables.js";
import { PLATFORM_TABLES, TENANT_TABLES } from "./support/tenant-tables.js";

/**
 * The comparison the live catalogue file makes, run over rows written here (W8b-5): a comparison that cannot report a
 * difference proves nothing, so each difference the plan names is planted once and must be reported. No database.
 */

function policyOn(
  table: string,
  difference: Partial<PolicyRow> = {},
): PolicyRow {
  return {
    tableName: table,
    policyName: POLICY_NAME,
    command: "ALL",
    permissive: "PERMISSIVE",
    roles: ["public"],
    qual: MEASURED_POLICY_TEXT,
    withCheck: MEASURED_POLICY_TEXT,
    ...difference,
  };
}

function protectedCatalogue(): RowSecurityCatalogue {
  const tables: RowSecurityTableRow[] = [
    ...TENANT_TABLES.map((tableName) => ({
      tableName,
      isEnabled: true,
      isForced: true,
    })),
    ...PLATFORM_TABLES.map((tableName) => ({
      tableName,
      isEnabled: false,
      isForced: false,
    })),
  ];
  return { tables, policies: TENANT_TABLES.map((table) => policyOn(table)) };
}

function without(
  catalogue: RowSecurityCatalogue,
  table: string,
): RowSecurityCatalogue {
  return {
    tables: catalogue.tables.filter((row) => row.tableName !== table),
    policies: catalogue.policies.filter((policy) => policy.tableName !== table),
  };
}

function withTable(
  catalogue: RowSecurityCatalogue,
  tableName: string,
  difference: Partial<RowSecurityTableRow>,
): RowSecurityCatalogue {
  return {
    ...catalogue,
    tables: catalogue.tables.map((row) =>
      row.tableName === tableName ? { ...row, ...difference } : row,
    ),
  };
}

function withPolicy(
  catalogue: RowSecurityCatalogue,
  table: string,
  difference: Partial<PolicyRow>,
): RowSecurityCatalogue {
  return {
    ...catalogue,
    policies: catalogue.policies.map((policy) =>
      policy.tableName === table ? { ...policy, ...difference } : policy,
    ),
  };
}

describe("rowSecurityDisagreements", () => {
  it("finds nothing in a catalogue where the 27 tables are enabled, forced and hold the one measured policy", () => {
    expect(
      rowSecurityDisagreements(protectedCatalogue(), TENANT_TABLES),
    ).toEqual([]);
  });

  it("reports a table that is enabled and not forced", () => {
    const catalogue = withTable(protectedCatalogue(), "designs", {
      isForced: false,
    });

    expect(rowSecurityDisagreements(catalogue, TENANT_TABLES)).toEqual([
      "designs does not have row security forced",
    ]);
  });

  it("reports a table that is forced and not enabled", () => {
    const catalogue = withTable(protectedCatalogue(), "presets", {
      isEnabled: false,
    });

    expect(rowSecurityDisagreements(catalogue, TENANT_TABLES)).toEqual([
      "presets does not have row security enabled",
    ]);
  });

  it("reports a second policy on a listed table", () => {
    const base = protectedCatalogue();
    const catalogue = {
      ...base,
      policies: [
        ...base.policies,
        policyOn("designs", { policyName: "stray" }),
      ],
    };

    expect(rowSecurityDisagreements(catalogue, TENANT_TABLES)).toEqual([
      "designs has 2 policies, expected exactly one: organization_isolation, stray",
    ]);
  });

  it("reports a listed table with no policy", () => {
    const base = protectedCatalogue();
    const catalogue = {
      ...base,
      policies: base.policies.filter(
        (policy) => policy.tableName !== "accounts",
      ),
    };

    expect(rowSecurityDisagreements(catalogue, TENANT_TABLES)).toEqual([
      "accounts has no policy",
    ]);
  });

  it.each<[string, Partial<PolicyRow>, RegExp]>([
    [
      "a using text off by one character",
      { qual: MEASURED_POLICY_TEXT.replace("bigint", "bigin") },
      /using text/,
    ],
    ["a using text of true", { qual: "true" }, /using text/],
    [
      "a with check text with another case",
      { withCheck: MEASURED_POLICY_TEXT.toLowerCase() },
      /with check text/,
    ],
    ["a missing with check", { withCheck: null }, /with check text/],
    ["a command other than ALL", { command: "SELECT" }, /command/],
    ["a restrictive policy", { permissive: "RESTRICTIVE" }, /permissiveness/],
    ["a policy for one role", { roles: ["app_m18"] }, /roles/],
    ["another name", { policyName: "isolation" }, /policy name/],
  ])("reports %s", (_label, difference, wording) => {
    const catalogue = withPolicy(
      protectedCatalogue(),
      "design_notes",
      difference,
    );

    const findings = rowSecurityDisagreements(catalogue, TENANT_TABLES);

    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatch(/^design_notes's /);
    expect(findings[0]).toMatch(wording);
  });

  it("reports a platform table that has row security, and one that has a policy", () => {
    const enabled = withTable(protectedCatalogue(), "organizations", {
      isEnabled: true,
    });
    const base = protectedCatalogue();
    const policed = {
      ...base,
      policies: [...base.policies, policyOn("organization_domains")],
    };

    expect(rowSecurityDisagreements(enabled, TENANT_TABLES)).toEqual([
      "organizations is not listed and has row security",
    ]);
    expect(rowSecurityDisagreements(policed, TENANT_TABLES)).toEqual([
      "organization_domains is not listed and has the policy organization_isolation",
    ]);
  });

  it("reports a listed table the catalogue does not hold", () => {
    expect(
      rowSecurityDisagreements(
        without(protectedCatalogue(), "csp_reports"),
        TENANT_TABLES,
      ),
    ).toEqual(["csp_reports is listed and is not in the catalogue"]);
  });
});

describe("the tables 0054 forces row security on, parsed from its text", () => {
  it("are exactly the 27 hand-written tenant tables, in no other order or count", () => {
    expect(tablesForcedBy0054()).toHaveLength(27);
    expect([...tablesForcedBy0054()].sort()).toEqual([...TENANT_TABLES].sort());
  });

  it("drops a table whose force statement is missing, and ignores every other statement", () => {
    const sql =
      "alter table designs force row level security;\nalter table presets enable row level security;\nalter table accounts force row level security;";

    expect(tablesForcedBy(sql)).toEqual(["designs", "accounts"]);
  });
});
