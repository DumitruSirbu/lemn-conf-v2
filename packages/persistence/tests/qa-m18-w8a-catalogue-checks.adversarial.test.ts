import { describe, expect, it } from "vitest";

import {
  EXPECTED_COMPOSITE_FOREIGN_KEYS,
  PROMOTED_PRIMARY_KEYS,
  SHAPE_CHECKED_TABLES,
  SINGLETON_TABLES,
  SURVIVING_UNIQUE_INDEXES,
  contractedStateFindings,
  foreignKeyCensusFindings,
  nameFindings,
  singletonFindings,
} from "./support/m18-contract-catalogue.js";
import type {
  CatalogueSnapshot,
  ConstraintRow,
  IndexRow,
  NotNullRow,
} from "./support/m18-contract-catalogue.js";
import { M18_TENANT_TABLES } from "./support/m18-tables.js";

/**
 * The findings functions behind W8a-5, -6, -7 and -10 are pure, so they run over catalogues built in this file, with no
 * database. A function that answers `[]` over a good catalogue proves nothing until it also answers something over a
 * bad one. Each case below damages one thing in a catalogue that is otherwise clean and asserts the one finding that
 * names it. The clean catalogue is built from the same lists the findings judge against, so the control shows that the
 * builder and the findings agree; the literal pins of the lists below are what guard the lists themselves.
 */

const COMMON = { isValidated: true, supportingIndex: null } as const;

function foreignKey(
  fields: Pick<
    ConstraintRow,
    | "table"
    | "name"
    | "columns"
    | "referencedTable"
    | "referencedColumns"
    | "onDelete"
  >,
): ConstraintRow {
  return { type: "f", ...COMMON, ...fields };
}

function keyConstraint(
  type: "p" | "c",
  table: string,
  name: string,
  columns: string | null,
): ConstraintRow {
  return {
    table,
    name,
    type,
    columns,
    referencedTable: null,
    referencedColumns: null,
    onDelete: "a",
    ...COMMON,
  };
}

function uniqueIndex(
  table: string,
  name: string,
  columns: string,
  isPrimary = false,
): IndexRow {
  return {
    table,
    name,
    isPrimary,
    isUnique: true,
    isValid: true,
    columns,
    predicate: null,
  };
}

/** The catalogue 0048 to 0053 are meant to leave, written out from the plan's lists. */
function cleanCatalogue(): CatalogueSnapshot {
  const organizationKeys = M18_TENANT_TABLES.map((table) =>
    foreignKey({
      table,
      name: `${table}_organization_id_fkey`,
      columns: "organization_id",
      referencedTable: "organizations",
      referencedColumns: "id",
      onDelete: "a",
    }),
  );
  const composites = EXPECTED_COMPOSITE_FOREIGN_KEYS.map((key) =>
    foreignKey({
      table: key.table,
      name: key.name,
      columns: key.columns,
      referencedTable: key.parent,
      referencedColumns: key.parentColumns,
      onDelete: key.onDelete,
    }),
  );
  const hostMap = foreignKey({
    table: "organization_domains",
    name: "organization_domains_organization_id_fkey",
    columns: "organization_id",
    referencedTable: "organizations",
    referencedColumns: "id",
    onDelete: "a",
  });
  const promoted = PROMOTED_PRIMARY_KEYS.map(({ table, name, columns }) =>
    keyConstraint("p", table, name, columns),
  );
  const globalKeys = [
    keyConstraint("p", "designs", "designs_pkey", "id"),
    keyConstraint("p", "accounts", "accounts_pkey", "id"),
  ];
  const checks = SINGLETON_TABLES.map(({ table, checkName }) =>
    keyConstraint("c", table, checkName, "singleton"),
  );
  const notNull: NotNullRow[] = SINGLETON_TABLES.map(({ table }) => ({
    table,
    column: "singleton",
    isNotNull: true,
  }));
  return {
    constraints: [
      ...organizationKeys,
      ...composites,
      hostMap,
      ...promoted,
      ...globalKeys,
      ...checks,
    ],
    indexes: [
      ...SURVIVING_UNIQUE_INDEXES.map(({ table, name }) =>
        uniqueIndex(
          table,
          name,
          name === "designs_organization_id_unique"
            ? "organization_id,id"
            : "organization_id",
        ),
      ),
      uniqueIndex("designs", "designs_pkey", "id", true),
      uniqueIndex("account_sessions", "account_sessions_pkey", "token_hash"),
      uniqueIndex(
        "account_email_tokens",
        "account_email_tokens_pkey",
        "token_hash",
      ),
    ],
    notNullColumns: notNull,
    tablesWithOrganizationId: [...M18_TENANT_TABLES, "organization_domains"],
  };
}

function without(
  snapshot: CatalogueSnapshot,
  isDropped: (constraint: ConstraintRow) => boolean,
): CatalogueSnapshot {
  return {
    ...snapshot,
    constraints: snapshot.constraints.filter(
      (constraint) => !isDropped(constraint),
    ),
  };
}

function withConstraint(
  snapshot: CatalogueSnapshot,
  added: ConstraintRow,
): CatalogueSnapshot {
  return { ...snapshot, constraints: [...snapshot.constraints, added] };
}

function replacing(
  snapshot: CatalogueSnapshot,
  name: string,
  changed: Partial<ConstraintRow>,
): CatalogueSnapshot {
  return {
    ...snapshot,
    constraints: snapshot.constraints.map((constraint) =>
      constraint.name === name ? { ...constraint, ...changed } : constraint,
    ),
  };
}

function everyFinding(snapshot: CatalogueSnapshot): string[] {
  return [
    ...foreignKeyCensusFindings(snapshot, M18_TENANT_TABLES),
    ...nameFindings(snapshot),
    ...contractedStateFindings(snapshot),
    ...singletonFindings(snapshot),
  ];
}

describe("the control: the catalogue these checks are written for", () => {
  it("is found clean by every check, so a finding below comes from the damage and not from the builder", () => {
    expect(everyFinding(cleanCatalogue())).toEqual([]);
  });

  it("has the 27 organization keys, the six composites and the host map's one key", () => {
    const foreignKeys = cleanCatalogue().constraints.filter(
      ({ type }) => type === "f",
    );

    expect(foreignKeys).toHaveLength(27 + 6 + 1);
  });
});

describe("the lists the control is built from, pinned as literals", () => {
  it("holds exactly the six composite foreign keys of ADR 0197 decision 10, with columns, parent and delete action", () => {
    expect(
      EXPECTED_COMPOSITE_FOREIGN_KEYS.map(
        (key) =>
          `${key.table}(${key.columns}) -> ${key.parent}(${key.parentColumns}) on delete ${key.onDelete} ${key.name}`,
      ),
    ).toEqual([
      "design_share_links(organization_id,design_id) -> designs(organization_id,id) on delete c design_share_links_organization_design_fkey",
      "design_thumbnails(organization_id,design_id) -> designs(organization_id,id) on delete c design_thumbnails_organization_design_fkey",
      "account_sessions(organization_id,account_id) -> accounts(organization_id,id) on delete c account_sessions_organization_account_fkey",
      "account_email_tokens(organization_id,account_id) -> accounts(organization_id,id) on delete c account_email_tokens_organization_account_fkey",
      "contact_submission_views(organization_id,client_request_id) -> contact_submissions(organization_id,client_request_id) on delete c contact_submission_views_organization_request_fkey",
      "staff_change_digest_entries(organization_id,day_key) -> staff_change_digest_rounds(organization_id,day_key) on delete a staff_change_digest_entries_organization_day_fkey",
    ]);
  });

  it("holds exactly the eleven promoted primary keys, each over its columns and keeping its index's name", () => {
    expect(
      PROMOTED_PRIMARY_KEYS.map(
        ({ table, name, columns }) => `${table}.${name}(${columns})`,
      ),
    ).toEqual([
      "price_book_draft.price_book_draft_organization_unique(organization_id)",
      "catalogue_availability_head.catalogue_availability_head_organization_unique(organization_id)",
      "kitchen_defaults.kitchen_defaults_organization_unique(organization_id)",
      "catalogue_availability_changes.catalogue_availability_changes_organization_revision_unique(organization_id,revision)",
      "translation_versions.translation_versions_organization_id_unique(organization_id,id)",
      "translation_draft.translation_draft_organization_unique(organization_id)",
      "contact_submissions.contact_submissions_organization_client_request_id_unique(organization_id,client_request_id)",
      "staff_change_digest_entries.staff_change_digest_entries_organization_day_design_unique(organization_id,day_key,design_id)",
      "staff_change_digest_rounds.staff_change_digest_rounds_organization_day_key_unique(organization_id,day_key)",
      "csp_reports.csp_reports_organization_slot_unique(organization_id,slot)",
      "csp_report_cursor.csp_report_cursor_organization_unique(organization_id)",
    ]);
  });
});

describe("an empty catalogue is not found clean (W8a-6 and W8a-10 cannot pass vacuously)", () => {
  const empty: CatalogueSnapshot = {
    constraints: [],
    indexes: [],
    notNullColumns: [],
    tablesWithOrganizationId: [],
  };

  it("names every tenant table that has no organization column and no organization key", () => {
    const findings = foreignKeyCensusFindings(empty, M18_TENANT_TABLES);

    for (const table of M18_TENANT_TABLES) {
      expect(findings, table).toContain(
        `table ${table} has no organization_id column`,
      );
      expect(findings, table).toContain(
        `missing organization foreign key: ${table} has 0, expected exactly 1`,
      );
    }
    for (const key of EXPECTED_COMPOSITE_FOREIGN_KEYS) {
      expect(findings, key.name).toContain(
        `missing composite foreign key ${key.name}`,
      );
    }
  });

  it("names every promoted key, every global key and every surviving index as missing", () => {
    const findings = nameFindings(empty);

    for (const key of PROMOTED_PRIMARY_KEYS) {
      expect(findings, key.name).toContain(
        `${key.table} has no primary key named ${key.name}`,
      );
    }
    for (const index of SURVIVING_UNIQUE_INDEXES) {
      expect(findings, index.name).toContain(
        `${index.name} is not a valid unique index on ${index.table}`,
      );
    }
    expect(findings).toContain(
      "designs_pkey is not the primary key (id) of designs",
    );
    expect(findings).toContain(
      "accounts_pkey is not the primary key (id) of accounts",
    );
  });

  it("names every singleton column as nullable and every check as lost", () => {
    const findings = singletonFindings(empty);

    for (const { table, checkName } of SINGLETON_TABLES) {
      expect(findings, table).toContain(`${table}.singleton is nullable`);
      expect(findings, table).toContain(`${table} lost its check ${checkName}`);
    }
  });

  it("names the unique-index census of designs and of the sessions and tokens as wrong", () => {
    const findings = contractedStateFindings(empty);

    expect(findings.some((finding) => finding.includes("designs"))).toBe(true);
    expect(
      findings.some((finding) => finding.includes("account_sessions")),
    ).toBe(true);
    expect(
      findings.some((finding) => finding.includes("account_email_tokens")),
    ).toBe(true);
  });
});

describe("W8a-6: the foreign-key census, damaged one way at a time", () => {
  it("reports a tenant table whose organization key was dropped", () => {
    const damaged = without(
      cleanCatalogue(),
      ({ name }) => name === "design_notes_organization_id_fkey",
    );

    expect(foreignKeyCensusFindings(damaged, M18_TENANT_TABLES)).toEqual([
      "missing organization foreign key: design_notes has 0, expected exactly 1",
    ]);
  });

  it("reports a tenant table that holds two organization keys", () => {
    const damaged = withConstraint(
      cleanCatalogue(),
      foreignKey({
        table: "presets",
        name: "presets_organization_second_fkey",
        columns: "organization_id",
        referencedTable: "organizations",
        referencedColumns: "id",
        onDelete: "a",
      }),
    );

    expect(foreignKeyCensusFindings(damaged, M18_TENANT_TABLES)).toEqual([
      "missing organization foreign key: presets has 2, expected exactly 1",
    ]);
  });

  it("reports an organization key that is misnamed or that cascades", () => {
    const misnamed = replacing(
      cleanCatalogue(),
      "csp_reports_organization_id_fkey",
      { name: "csp_reports_org_fkey" },
    );
    const cascading = replacing(
      cleanCatalogue(),
      "accounts_organization_id_fkey",
      { onDelete: "c" },
    );

    expect(foreignKeyCensusFindings(misnamed, M18_TENANT_TABLES)).toEqual([
      "organization foreign key of csp_reports is named csp_reports_org_fkey",
    ]);
    expect(foreignKeyCensusFindings(cascading, M18_TENANT_TABLES)).toEqual([
      "organization foreign key of accounts has on delete c",
    ]);
  });

  it("reports a global foreign key to a tenant table, which breaks the organization pairing too", () => {
    const damaged = withConstraint(
      cleanCatalogue(),
      foreignKey({
        table: "design_notes",
        name: "design_notes_design_id_fkey",
        columns: "design_id",
        referencedTable: "designs",
        referencedColumns: "id",
        onDelete: "c",
      }),
    );

    expect(foreignKeyCensusFindings(damaged, M18_TENANT_TABLES)).toEqual([
      "unexpected foreign key to a tenant table: design_notes_design_id_fkey (design_notes design_id -> designs id)",
      "design_notes_design_id_fkey does not pair organization_id with itself",
    ]);
  });

  it("reports a composite that was replaced by the old key, in both directions", () => {
    const damaged = replacing(
      cleanCatalogue(),
      "account_sessions_organization_account_fkey",
      { columns: "account_id", referencedColumns: "id" },
    );

    expect(foreignKeyCensusFindings(damaged, M18_TENANT_TABLES)).toEqual([
      "unexpected foreign key to a tenant table: account_sessions_organization_account_fkey (account_sessions account_id -> accounts id)",
      "missing composite foreign key account_sessions_organization_account_fkey",
      "account_sessions_organization_account_fkey does not pair organization_id with itself",
    ]);
  });

  it.each([
    ["the delete action changed", { onDelete: "a" }],
    [
      "its columns swapped on both sides",
      {
        columns: "design_id,organization_id",
        referencedColumns: "id,organization_id",
      },
    ],
    ["its parent changed", { referencedTable: "accounts" }],
  ] as const)(
    "reports a composite with %s as one unexpected key and one missing key",
    (_damage, change) => {
      const name = "design_thumbnails_organization_design_fkey";
      const damaged = replacing(cleanCatalogue(), name, change);

      const findings = foreignKeyCensusFindings(damaged, M18_TENANT_TABLES);

      expect(findings).toContain(`missing composite foreign key ${name}`);
      expect(
        findings.some((finding) =>
          finding.startsWith(
            `unexpected foreign key to a tenant table: ${name}`,
          ),
        ),
      ).toBe(true);
    },
  );

  it("reports a table that carries organization_id and is on no list", () => {
    const damaged: CatalogueSnapshot = {
      ...cleanCatalogue(),
      tablesWithOrganizationId: [
        ...cleanCatalogue().tablesWithOrganizationId,
        "ghost_table",
      ],
    };

    expect(foreignKeyCensusFindings(damaged, M18_TENANT_TABLES)).toEqual([
      "table ghost_table has organization_id and is on no list",
    ]);
  });

  it("reports a second foreign key to organizations from a table outside the 27, and a host map left without its key", () => {
    const extra = withConstraint(
      cleanCatalogue(),
      foreignKey({
        table: "platform_notes",
        name: "platform_notes_organization_id_fkey",
        columns: "organization_id",
        referencedTable: "organizations",
        referencedColumns: "id",
        onDelete: "a",
      }),
    );
    const noHostMapKey = without(
      cleanCatalogue(),
      ({ table }) => table === "organization_domains",
    );

    expect(foreignKeyCensusFindings(extra, M18_TENANT_TABLES)).toEqual([
      "the foreign keys to organizations outside the tenant tables are organization_domains_organization_id_fkey,platform_notes_organization_id_fkey",
    ]);
    expect(foreignKeyCensusFindings(noHostMapKey, M18_TENANT_TABLES)).toEqual([
      "organization_domains must have exactly one foreign key, to organizations (id)",
      "the foreign keys to organizations outside the tenant tables are ",
    ]);
  });
});

describe("W8a-5 and W8a-7: names and the contracted state, damaged one way at a time", () => {
  it("reports a promoted key that kept the old `_pkey` name, and one over the wrong columns", () => {
    const renamed = replacing(
      cleanCatalogue(),
      "csp_reports_organization_slot_unique",
      { name: "csp_reports_pkey" },
    );
    const narrowed = replacing(
      cleanCatalogue(),
      "contact_submissions_organization_client_request_id_unique",
      { columns: "client_request_id" },
    );

    expect(nameFindings(renamed)).toEqual([
      "csp_reports has no primary key named csp_reports_organization_slot_unique",
      "constraint csp_reports_pkey still exists",
    ]);
    expect(nameFindings(narrowed)).toEqual([
      "contact_submissions_organization_client_request_id_unique is over client_request_id, expected organization_id,client_request_id",
    ]);
  });

  it("reports a table that holds two primary keys, as an old key left beside the new one", () => {
    const damaged = withConstraint(
      cleanCatalogue(),
      keyConstraint(
        "p",
        "kitchen_defaults",
        "kitchen_defaults_pkey",
        "singleton",
      ),
    );

    expect(nameFindings(damaged)).toEqual([
      "kitchen_defaults has 2 primary keys",
      "constraint kitchen_defaults_pkey still exists",
    ]);
  });

  it.each([
    ["accounts_email_normal_form_is_unique", "accounts"],
    ["price_book_versions_sequence_number_is_unique", "price_book_versions"],
    ["translation_versions_sequence_number_is_unique", "translation_versions"],
    ["contact_submissions_reference_is_unique", "contact_submissions"],
    ["design_share_links_design_id_fkey", "design_share_links"],
    ["staff_change_digest_entries_day_key_fkey", "staff_change_digest_entries"],
  ])(
    "reports the dropped constraint %s when it is still there",
    (name, table) => {
      const damaged = withConstraint(
        cleanCatalogue(),
        keyConstraint("p", table, name, "id"),
      );

      expect(nameFindings(damaged)).toContain(
        `constraint ${name} still exists`,
      );
    },
  );

  it("reports the dropped global sort-position index when it is still there", () => {
    const damaged: CatalogueSnapshot = {
      ...cleanCatalogue(),
      indexes: [
        ...cleanCatalogue().indexes,
        uniqueIndex("presets", "presets_sort_position_unique", "sort_position"),
      ],
    };

    expect(nameFindings(damaged)).toEqual([
      "index presets_sort_position_unique still exists",
    ]);
  });

  it("reports a surviving unique index that became a constraint, and one that is no longer unique", () => {
    const promotedByMistake = withConstraint(
      cleanCatalogue(),
      keyConstraint(
        "p",
        "accounts",
        "accounts_organization_email_normal_form_unique",
        "organization_id,email_normal_form",
      ),
    );
    const notUnique: CatalogueSnapshot = {
      ...cleanCatalogue(),
      indexes: cleanCatalogue().indexes.map((index) =>
        index.name === "presets_organization_sort_position_unique"
          ? { ...index, isUnique: false }
          : index,
      ),
    };

    expect(nameFindings(promotedByMistake)).toContain(
      "accounts_organization_email_normal_form_unique became a constraint",
    );
    expect(nameFindings(notUnique)).toEqual([
      "presets_organization_sort_position_unique is not a valid unique index on presets",
    ]);
  });

  it.each([
    ["designs", "designs_pkey"],
    ["accounts", "accounts_pkey"],
  ])(
    "reports %s's global key if it was widened to the organization",
    (table, name) => {
      const damaged = replacing(cleanCatalogue(), name, {
        columns: "organization_id,id",
      });

      expect(nameFindings(damaged)).toEqual([
        `${name} is not the primary key (id) of ${table}`,
      ]);
    },
  );

  it("reports a foreign key that is not validated", () => {
    const damaged = replacing(
      cleanCatalogue(),
      "design_share_links_organization_design_fkey",
      { isValidated: false },
    );

    expect(contractedStateFindings(damaged)).toEqual([
      "foreign key design_share_links_organization_design_fkey is not validated",
    ]);
  });

  it.each(SHAPE_CHECKED_TABLES)(
    "reports %s if it gains a foreign key beside its organization key",
    (table) => {
      const damaged = withConstraint(
        cleanCatalogue(),
        foreignKey({
          table,
          name: `${table}_design_id_fkey`,
          columns: "design_id",
          referencedTable: "designs",
          referencedColumns: "id",
          onDelete: "a",
        }),
      );

      expect(contractedStateFindings(damaged)).toEqual([
        `${table} has foreign keys ${table}_organization_id_fkey,${table}_design_id_fkey`,
      ]);
    },
  );

  it("reports a unique index added to designs, to the sessions or to the tokens, which would turn a safe insert into a refusal", () => {
    const withIndex = (table: string): CatalogueSnapshot => ({
      ...cleanCatalogue(),
      indexes: [
        ...cleanCatalogue().indexes,
        uniqueIndex(table, `${table}_extra_unique`, "organization_id,x"),
      ],
    });

    for (const table of [
      "designs",
      "account_sessions",
      "account_email_tokens",
    ]) {
      expect(contractedStateFindings(withIndex(table)), table).toHaveLength(1);
    }
  });
});

describe("W8a-10: the singleton columns, damaged one way at a time", () => {
  it.each(SINGLETON_TABLES)(
    "reports $table if its singleton column is nullable",
    ({ table }) => {
      const damaged: CatalogueSnapshot = {
        ...cleanCatalogue(),
        notNullColumns: cleanCatalogue().notNullColumns.map((column) =>
          column.table === table ? { ...column, isNotNull: false } : column,
        ),
      };

      expect(singletonFindings(damaged)).toEqual([
        `${table}.singleton is nullable`,
      ]);
    },
  );

  it.each(SINGLETON_TABLES)(
    "reports $table if it lost its check",
    ({ table, checkName }) => {
      const damaged = without(
        cleanCatalogue(),
        (constraint) => constraint.name === checkName,
      );

      expect(singletonFindings(damaged)).toEqual([
        `${table} lost its check ${checkName}`,
      ]);
    },
  );

  it("counts five singleton tables, three from 0049, one from 0050 and one from 0053 (R1.4)", () => {
    expect(SINGLETON_TABLES.map(({ table }) => table)).toEqual([
      "price_book_draft",
      "catalogue_availability_head",
      "kitchen_defaults",
      "translation_draft",
      "csp_report_cursor",
    ]);
  });
});

describe("the findings do not depend on the order the catalogue lists its rows", () => {
  it("answers the same findings over a reversed catalogue, clean and damaged", () => {
    const damaged = without(
      cleanCatalogue(),
      ({ name }) => name === "design_notes_organization_id_fkey",
    );
    const reversed = (snapshot: CatalogueSnapshot): CatalogueSnapshot => ({
      constraints: [...snapshot.constraints].reverse(),
      indexes: [...snapshot.indexes].reverse(),
      notNullColumns: [...snapshot.notNullColumns].reverse(),
      tablesWithOrganizationId: [
        ...snapshot.tablesWithOrganizationId,
      ].reverse(),
    });

    expect(everyFinding(reversed(cleanCatalogue()))).toEqual([]);
    expect([...everyFinding(reversed(damaged))].sort()).toEqual(
      [...everyFinding(damaged)].sort(),
    );
    expect(everyFinding(damaged)).not.toEqual([]);
  });
});
