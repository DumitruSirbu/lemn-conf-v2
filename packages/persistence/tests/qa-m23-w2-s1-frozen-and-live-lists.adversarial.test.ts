import { describe, expect, it } from "vitest";

import {
  EXPECTED_COMPOSITE_FOREIGN_KEYS,
  foreignKeyCensusFindings,
} from "./support/m18-contract-catalogue.js";
import type {
  CatalogueSnapshot,
  ConstraintRow,
} from "./support/m18-contract-catalogue.js";
import {
  TABLES_CLONED_FROM_ORGANIZATION_TWO,
  clonedFromOrganizationTwo,
} from "./support/m18-singleton-clone.js";
import { insertsWithoutOrganization } from "./support/no-default-inserts.js";
import { TABLES_A_NEW_ORGANIZATION_HOLDS_NO_ROW_IN } from "./support/tables-without-a-seeded-row.js";
import {
  INSERT_STATEMENTS,
  TABLES_THE_ROLE_CANNOT_INSERT_INTO,
} from "./support/tenant-insert-probes.js";

/**
 * M23 W2 S1, adversarial QA: what the developer's tests do not reach. Only cases the existing suite lacks are here
 * (mutation-checked: a planted 29th table, a frozen-list edit, a rename or a reorder are all caught by the developer's
 * own tests and are not restated).
 *
 * This file never imports the two list files by path: `tenant-table-readers.test.ts` reads every file's text for those
 * two import strings and demands an exact classed list, so a QA file that imported either would turn a developer's test
 * red. The live list is read through `insertsWithoutOrganization`, which is built from it, and M18's 27 are written out
 * here by hand. Nothing here names the seed re-apply helper: `migration-ledger-probe.test.ts` counts every reference to
 * it across the tree.
 */

/** M18's section 3, written out here, in the order M18 gave them: the control the census cases below build their catalogues from. */
const M18_TENANT_TABLES_BY_HAND = [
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
] as const;

const ORGANIZATION_SETTINGS = "organization_settings";
const ORGANIZATION_DOMAINS = "organization_domains";

function liveTenantTables(): string[] {
  return insertsWithoutOrganization().map(({ table }) => table);
}

describe("every live tenant table is probed, cloned or both, and the two classes of table never overlap", () => {
  const live = liveTenantTables();
  const probed = INSERT_STATEMENTS.map(({ table }) => table);

  it("splits the live list exactly: probed tables and the tables the role cannot insert into are the live list, once each", () => {
    expect([...probed, ...TABLES_THE_ROLE_CANNOT_INSERT_INTO].sort()).toEqual(
      [...live].sort(),
    );
    expect(
      probed.filter((table) =>
        TABLES_THE_ROLE_CANNOT_INSERT_INTO.includes(table),
      ),
    ).toEqual([]);
  });

  it("clones exactly the tables the role cannot insert into and that organization 2 holds a row of, in the same order (orphanRefusals needs a statement for each)", () => {
    const holdsARowOfOrganizationTwo =
      TABLES_THE_ROLE_CANNOT_INSERT_INTO.filter(
        (table) =>
          !Object.hasOwn(TABLES_A_NEW_ORGANIZATION_HOLDS_NO_ROW_IN, table),
      );

    expect([...TABLES_CLONED_FROM_ORGANIZATION_TWO]).toEqual(
      holdsARowOfOrganizationTwo,
    );
    expect(new Set(TABLES_CLONED_FROM_ORGANIZATION_TWO).size).toBe(
      TABLES_CLONED_FROM_ORGANIZATION_TWO.length,
    );
    expect(TABLES_CLONED_FROM_ORGANIZATION_TWO).toHaveLength(6);
    expect(TABLES_CLONED_FROM_ORGANIZATION_TWO.at(-1)).toBe(
      ORGANIZATION_SETTINGS,
    );
  });

  it("leaves out of the clone only a table that a new organization holds no row in, which the role cannot insert into either way", () => {
    const leftOut = TABLES_THE_ROLE_CANNOT_INSERT_INTO.filter(
      (table) => !TABLES_CLONED_FROM_ORGANIZATION_TWO.includes(table),
    );

    expect(leftOut).toEqual(["account_premium_passes"]);
    for (const table of leftOut) {
      expect(Object.keys(TABLES_A_NEW_ORGANIZATION_HOLDS_NO_ROW_IN)).toContain(
        table,
      );
    }
  });

  it.each(TABLES_CLONED_FROM_ORGANIZATION_TWO.map((table) => [table]))(
    "%s: the clone copies organization 2's row with only the organization changed, into its own table",
    (table) => {
      const statement = clonedFromOrganizationTwo(table, 12345);

      expect(statement).toMatch(new RegExp(`^insert into ${table}\\n`));
      expect(statement).toContain(`null::${table}`);
      expect(statement).toContain("'organization_id', 12345::bigint");
      expect(statement).toMatch(
        new RegExp(`from ${table} seeded where seeded\\.organization_id = 2$`),
      );
    },
  );
});

describe("organization_settings' no-default insert against the table section 5 of the plan describes", () => {
  /** Section 5, by hand: the not-null columns that have no default, and the table's checks. */
  const NOT_NULL_WITHOUT_DEFAULT_BESIDE_THE_ORGANIZATION = [
    "locales",
    "default_locale",
    "display_name",
  ];
  const LOCALE_SHAPE = /^[a-z]{2}(,[a-z]{2})*$/;

  interface SettingsRow {
    readonly columns: string[];
    readonly locales: readonly (string | null)[];
    readonly defaultLocale: string;
    readonly displayName: string;
  }

  function settingsInsert(): string {
    const found = insertsWithoutOrganization().find(
      ({ table }) => table === ORGANIZATION_SETTINGS,
    );
    expect(found).toBeDefined();
    return String(found?.statement);
  }

  function parsed(statement: string): SettingsRow {
    const shape =
      /^insert into organization_settings \(([^)]*)\) values \(array\[([^\]]*)\], '([^']*)', '((?:[^']|'')*)'\)$/.exec(
        statement,
      );
    expect(shape, statement).not.toBeNull();
    const [, columns = "", locales = "", defaultLocale = "", displayName = ""] =
      shape ?? [];
    return {
      columns: columns.split(", "),
      locales: locales === "" ? [] : locales.split(", ").map(literalOrNull),
      defaultLocale,
      displayName,
    };
  }

  function literalOrNull(token: string): string | null {
    return token === "null" ? null : token.replace(/^'|'$/g, "");
  }

  /** The three checks of section 5 that apply to the columns a probe sets. Answers what is wrong. */
  function violationsOf(row: SettingsRow): string[] {
    const present = row.locales.filter(
      (locale): locale is string => locale !== null,
    );
    return [
      ...(row.locales.length >= 1 && row.locales.length <= 8
        ? []
        : ["locales cardinality"]),
      ...(present.length === row.locales.length ? [] : ["null element"]),
      ...(LOCALE_SHAPE.test(present.join(",")) ? [] : ["locales shape"]),
      ...(present.includes(row.defaultLocale) ? [] : ["default not offered"]),
      ...(row.displayName.length >= 1 && row.displayName.length <= 120
        ? []
        : ["display_name length"]),
    ];
  }

  it("sets the three not-null columns that have no default, and no other, and not the organization", () => {
    expect(parsed(settingsInsert()).columns).toEqual(
      NOT_NULL_WITHOUT_DEFAULT_BESIDE_THE_ORGANIZATION,
    );
  });

  it("passes every check of the table, so the missing organization is the only thing that can refuse it", () => {
    expect(violationsOf(parsed(settingsInsert()))).toEqual([]);
  });

  it("has no conflict clause and no returning clause, so nothing but a not-null refusal can make it do nothing", () => {
    expect(settingsInsert()).not.toMatch(
      /on conflict|returning|organization_id/,
    );
  });

  it.each([
    [
      "no locale",
      [],
      "ro",
      "x",
      ["locales cardinality", "locales shape", "default not offered"],
    ],
    [
      "a null element",
      [null],
      "ro",
      "x",
      ["null element", "locales shape", "default not offered"],
    ],
    ["an upper-case locale", ["RO"], "RO", "x", ["locales shape"]],
    ["a one-letter locale", ["r"], "r", "x", ["locales shape"]],
    [
      "nine locales",
      ["ab", "cd", "ef", "gh", "ij", "kl", "mn", "op", "qr"],
      "ab",
      "x",
      ["locales cardinality"],
    ],
    [
      "a default the row does not offer",
      ["ro"],
      "ru",
      "x",
      ["default not offered"],
    ],
    ["an empty display name", ["ro"], "ro", "", ["display_name length"]],
    [
      "a 121-character display name",
      ["ro"],
      "ro",
      "x".repeat(121),
      ["display_name length"],
    ],
  ] as const)(
    "the model of section 5 used here can fail: %s is refused",
    (_name, locales, defaultLocale, displayName, expected) => {
      expect(
        violationsOf({ columns: [], locales, defaultLocale, displayName }),
      ).toEqual(expected);
    },
  );
});

describe("the foreign-key census honours the list it is handed, helper by helper", () => {
  const ORGANIZATION_KEY_BASE = {
    type: "f",
    columns: "organization_id",
    referencedTable: "organizations",
    referencedColumns: "id",
    onDelete: "a",
    isValidated: true,
    supportingIndex: null,
  } as const;

  function organizationKeyOf(table: string): ConstraintRow {
    return {
      ...ORGANIZATION_KEY_BASE,
      table,
      name: `${table}_organization_id_fkey`,
    };
  }

  /** A catalogue that is clean for exactly `tenantTables`: each one's key, the six composites, the host map. */
  function cleanFor(tenantTables: readonly string[]): CatalogueSnapshot {
    const composites: ConstraintRow[] = EXPECTED_COMPOSITE_FOREIGN_KEYS.map(
      (key) => ({
        table: key.table,
        name: key.name,
        type: "f",
        columns: key.columns,
        referencedTable: key.parent,
        referencedColumns: key.parentColumns,
        onDelete: key.onDelete,
        isValidated: true,
        supportingIndex: null,
      }),
    );
    return {
      constraints: [
        ...tenantTables.map(organizationKeyOf),
        ...composites,
        organizationKeyOf(ORGANIZATION_DOMAINS),
      ],
      indexes: [],
      notNullColumns: [],
      tablesWithOrganizationId: [...tenantTables, ORGANIZATION_DOMAINS],
    };
  }

  const frozen = [...M18_TENANT_TABLES_BY_HAND];
  const live = [...M18_TENANT_TABLES_BY_HAND, ORGANIZATION_SETTINGS];

  it("controls: a catalogue clean for a list is clean for that list, M18's and the live one", () => {
    expect(foreignKeyCensusFindings(cleanFor(frozen), frozen)).toEqual([]);
    expect(foreignKeyCensusFindings(cleanFor(live), live)).toEqual([]);
  });

  it("a scratch schema stopped at 0053 (27 tables) checked against the live list reports organization_settings missing, column and key", () => {
    expect(foreignKeyCensusFindings(cleanFor(frozen), live)).toEqual([
      "table organization_settings has no organization_id column",
      "missing organization foreign key: organization_settings has 0, expected exactly 1",
    ]);
  });

  it("public after 0057 checked against the frozen list reports organization_settings as unlisted, column and key", () => {
    expect(foreignKeyCensusFindings(cleanFor(live), frozen)).toEqual([
      "table organization_settings has organization_id and is on no list",
      "the foreign keys to organizations outside the tenant tables are organization_settings_organization_id_fkey,organization_domains_organization_id_fkey",
    ]);
  });

  it("a foreign key into organization_settings is a foreign key to a tenant table under the live list and not under the frozen one", () => {
    const stray: ConstraintRow = {
      table: ORGANIZATION_SETTINGS,
      name: "organization_settings_stray_fkey",
      type: "f",
      columns: "default_locale",
      referencedTable: ORGANIZATION_SETTINGS,
      referencedColumns: "default_locale",
      onDelete: "a",
      isValidated: true,
      supportingIndex: null,
    };
    const snapshot = cleanFor(live);
    const withStray = {
      ...snapshot,
      constraints: [...snapshot.constraints, stray],
    };

    expect(foreignKeyCensusFindings(withStray, live)).toEqual([
      "unexpected foreign key to a tenant table: organization_settings_stray_fkey (organization_settings default_locale -> organization_settings default_locale)",
      "organization_settings_stray_fkey does not pair organization_id with itself",
    ]);
  });

  describe("a platform table beside the host map that keeps a plain organization key (the sign-up table, M23 W4)", () => {
    const SIGN_UPS = "organization_signups";

    function withSignUps(snapshot: CatalogueSnapshot): CatalogueSnapshot {
      return {
        ...snapshot,
        constraints: [...snapshot.constraints, organizationKeyOf(SIGN_UPS)],
        tablesWithOrganizationId: [
          ...snapshot.tablesWithOrganizationId,
          SIGN_UPS,
        ],
      };
    }

    it("is clean when the caller names the table, and reported on no list when it does not", () => {
      expect(
        foreignKeyCensusFindings(withSignUps(cleanFor(live)), live, [SIGN_UPS]),
      ).toEqual([]);
      expect(
        foreignKeyCensusFindings(withSignUps(cleanFor(live)), live),
      ).toEqual([
        "table organization_signups has organization_id and is on no list",
        "the foreign keys to organizations outside the tenant tables are organization_domains_organization_id_fkey,organization_signups_organization_id_fkey",
      ]);
    });

    it("holds the named table to the tenant tables' key: a missing key, a cascade and a misnamed key are each reported", () => {
      const clean = withSignUps(cleanFor(live));
      const keyless = {
        ...clean,
        constraints: clean.constraints.filter(
          ({ name }) => name !== `${SIGN_UPS}_organization_id_fkey`,
        ),
      };
      const cascading = {
        ...clean,
        constraints: clean.constraints.map((constraint) =>
          constraint.table === SIGN_UPS
            ? { ...constraint, onDelete: "c" }
            : constraint,
        ),
      };

      expect(foreignKeyCensusFindings(keyless, live, [SIGN_UPS])).toContain(
        "missing organization foreign key: organization_signups has 0, expected exactly 1",
      );
      expect(foreignKeyCensusFindings(cascading, live, [SIGN_UPS])).toEqual([
        "organization foreign key of organization_signups has on delete c",
      ]);
    });
  });

  it("a planted 29th table with the column and no key is reported by the column helper, and by the key helper once it is listed", () => {
    const snapshot = cleanFor(live);
    const planted = {
      ...snapshot,
      tablesWithOrganizationId: [
        ...snapshot.tablesWithOrganizationId,
        "planted_29th",
      ],
    };

    expect(foreignKeyCensusFindings(planted, live)).toEqual([
      "table planted_29th has organization_id and is on no list",
    ]);
    expect(
      foreignKeyCensusFindings(planted, [...live, "planted_29th"]),
    ).toEqual([
      "missing organization foreign key: planted_29th has 0, expected exactly 1",
    ]);
  });
});
