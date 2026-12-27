import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import {
  GUARDED_INSERTS,
  GUARDED_TABLES,
} from "./support/provisioning-guard-inserts.js";
import {
  GUARD_MUTANTS,
  codeOfGuardMigration,
  guardTextFindings,
  triggerStatementFor,
} from "./support/provisioning-guard-text-rules.js";
import {
  fencedBlocksOf,
  readRepositoryFile,
} from "./support/m18-runbook-text.js";

/**
 * Adversarial QA of migration 0060, with no database (ADR 0201 decision 5, and its dated note on the transaction id).
 * The existing text test reads the file through `executableStatementsOf`, which lower-cases it and answers `includes`,
 * so a role literal in another case and an `or` between the conditions read as the same guard. These checks read the raw
 * text, name each rule they hold and show, mutation by mutation, that each is red when its rule is broken; and they read
 * the runbook's grants against the live file's list and the seeds' columns, so the three cannot drift apart.
 */
const MIGRATION_FILE_NAME = "0060_guard_provisioning_inserts.sql";
const migrationSql =
  readMigrationFiles().find((file) => file.fileName === MIGRATION_FILE_NAME)
    ?.sql ?? "";
const RUNBOOK = readRepositoryFile(
  "docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md",
);
const ADR = readRepositoryFile(
  "docs/decisions/0201-a-new-organization-is-created-in-one-transaction-by-a-narrow-insert-only-role-without-bypassrls-and-a-database-guard-keeps-that-role-out-of-existing-organizations.md",
);
const LIVE_FILE = readFileSync(
  new URL("./migration-0060.provisioning-role.live.test.ts", import.meta.url),
  "utf8",
);
const COLUMN_PRIVILEGE_PATTERN = /\b(INSERT|SELECT|UPDATE)\s*\(([^)]*)\)/g;

/** `table.column PRIVILEGE`, as the live file writes its expected set, from the role's section of the runbook. */
function runbookColumnGrants(): string[] {
  const section = RUNBOOK.slice(
    RUNBOOK.indexOf(
      "## For `app_provisioning`, the role that creates new organizations",
    ),
    RUNBOOK.indexOf("## For `0060_guard_provisioning_inserts.sql`"),
  );
  const [grantBlock = ""] = fencedBlocksOf(section).filter((block) =>
    block.includes("CREATE ROLE app_provisioning"),
  );
  const grants: string[] = [];
  for (const statement of grantBlock.split(";\n")) {
    const target = /ON public\.(\w+) TO app_provisioning/.exec(statement)?.[1];
    if (target === undefined) continue;
    for (const [, privilege, columns] of statement.matchAll(
      COLUMN_PRIVILEGE_PATTERN,
    )) {
      for (const column of (columns ?? "").split(",")) {
        grants.push(`${target}.${column.trim()} ${privilege ?? ""}`);
      }
    }
  }
  return grants.sort();
}

/** The same list as the live file's `grants("table", "PRIVILEGE", [columns])` calls write it, read from its source. */
function liveFileColumnGrants(): string[] {
  const grants: string[] = [];
  const call = /\.\.\.grants\(\s*"(\w+)",\s*"(\w+)",\s*\[([^\]]*)\]/g;
  for (const [, table, privilege, columns] of LIVE_FILE.matchAll(call)) {
    for (const column of (columns ?? "").match(/"(\w+)"/g) ?? []) {
      grants.push(
        `${table ?? ""}.${column.replace(/"/g, "")} ${privilege ?? ""}`,
      );
    }
  }
  return grants.sort();
}

describe("the guard's text, read raw", () => {
  it("breaks none of the rules the checker holds", () => {
    expect(guardTextFindings(migrationSql)).toEqual([]);
  });

  it("holds the ten triggers the role may insert into, in the shape the ADR gives", () => {
    const code = codeOfGuardMigration(migrationSql);

    for (const table of GUARDED_TABLES) {
      expect(code, table).toContain(triggerStatementFor(table));
    }
    expect(GUARDED_TABLES).toHaveLength(10);
    expect(new Set(GUARDED_TABLES).size).toBe(10);
  });

  it.each(GUARD_MUTANTS.map((mutant) => [mutant.name, mutant] as const))(
    "is red when the file %s",
    (_name, mutant) => {
      const mutated = mutant.mutate(migrationSql);

      expect(mutated, "the mutation changed nothing").not.toBe(migrationSql);
      expect(guardTextFindings(mutated).length).toBeGreaterThan(0);
    },
  );

  it("sees a file with no code at all as broken, not as nothing to complain about", () => {
    expect(guardTextFindings("")).not.toEqual([]);
    expect(guardTextFindings("-- only a header\n")).not.toEqual([]);
  });
});

describe("what the existing text test cannot see, and this one does", () => {
  it("tells the role literal's case: the screen's reader lower-cases it, the raw text does not", () => {
    const mutant = GUARD_MUTANTS.find(({ name }) =>
      name.includes("another case"),
    );
    const mutated = mutant?.mutate(migrationSql) ?? "";

    expect(mutated).not.toBe(migrationSql);
    expect(mutated.toLowerCase()).toBe(migrationSql.toLowerCase());
    expect(guardTextFindings(mutated)).not.toEqual([]);
  });
});

describe("the seeds the live file sends", () => {
  const grantedColumns = new Map<string, Set<string>>();
  for (const grant of runbookColumnGrants()) {
    const [target = "", rest = ""] = grant.split(".");
    const [column = "", privilege = ""] = rest.split(" ");
    if (privilege !== "INSERT") continue;
    grantedColumns.set(
      target,
      (grantedColumns.get(target) ?? new Set()).add(column),
    );
  }

  it.each(GUARDED_INSERTS.map((insert) => [insert.table, insert] as const))(
    "%s: names only columns the role holds INSERT on, and the organization once",
    (table, insert) => {
      const statement = insert.statement("7");
      const columns = (/\(([^)]*)\) values/.exec(statement)?.[1] ?? "")
        .split(",")
        .map((column) => column.trim());

      expect(columns.length).toBeGreaterThan(0);
      for (const column of columns) {
        expect(
          grantedColumns.get(table)?.has(column),
          `${table}.${column}`,
        ).toBe(true);
      }
      expect(
        columns.filter((column) => column === "organization_id"),
      ).toHaveLength(1);
      expect(statement).toContain("7");
      expect(insert.statement("null")).toContain("null");
    },
  );

  it("write every insertable column of the ten tables except where the seed has a reason to leave one", () => {
    const unused: string[] = [];
    for (const insert of GUARDED_INSERTS) {
      const used = new Set(
        (/\(([^)]*)\) values/.exec(insert.statement("7"))?.[1] ?? "")
          .split(",")
          .map((column) => column.trim()),
      );
      for (const column of grantedColumns.get(insert.table) ?? []) {
        if (!used.has(column)) unused.push(`${insert.table}.${column}`);
      }
    }

    expect(unused).toEqual([]);
  });
});

describe("the runbook's grants, the live file's list and the ADR", () => {
  it("are the same set of column privileges as the live file expects", () => {
    expect(runbookColumnGrants()).toEqual(liveFileColumnGrants());
  });

  it("add up to the 75 rows its read-back expects, in the counts it states", () => {
    const grants = runbookColumnGrants();
    const count = (table: string, privilege: string): number =>
      grants.filter(
        (grant) =>
          grant.startsWith(`${table}.`) && grant.endsWith(` ${privilege}`),
      ).length;

    expect(grants).toHaveLength(75);
    expect([
      count("organizations", "INSERT"),
      count("organizations", "SELECT"),
    ]).toEqual([4, 3]);
    expect(GUARDED_TABLES.map((table) => count(table, "INSERT"))).toEqual([
      5, 9, 5, 3, 3, 4, 6, 4, 9, 5,
    ]);
    expect([
      count("organization_signups", "SELECT"),
      count("organization_signups", "UPDATE"),
    ]).toEqual([11, 4]);
  });

  it("grant SELECT on exactly id, created_at and xmin of organizations, which the guard reads, and no more", () => {
    const selects = runbookColumnGrants().filter(
      (grant) =>
        grant.startsWith("organizations.") && grant.endsWith(" SELECT"),
    );

    expect(selects).toEqual([
      "organizations.created_at SELECT",
      "organizations.id SELECT",
      "organizations.xmin SELECT",
    ]);
  });

  it("grant no privilege the guard's own protection assumes the role lacks: no UPDATE or DELETE on a tenant table", () => {
    const grants = runbookColumnGrants();
    const tenantUpdates = grants.filter(
      (grant) =>
        !grant.startsWith("organization_signups.") && grant.endsWith(" UPDATE"),
    );

    expect(tenantUpdates).toEqual([]);
    expect(
      RUNBOOK.slice(
        RUNBOOK.indexOf("CREATE ROLE app_provisioning"),
        RUNBOOK.indexOf("### Read back"),
      ),
    ).not.toMatch(
      /\bDELETE\b|\bTRUNCATE\b[^.]*TO app_provisioning|WITH GRANT OPTION[^.]*TO app_provisioning/,
    );
  });

  it("says the xmin grant is one the ADR lists, now that the ADR's dated note of 2026-12-24 lists it", () => {
    const adrLists = ADR.includes(
      "Decision 2 gains one column:** `SELECT (id, created_at, xmin)`",
    );
    const runbookDenies = RUNBOOK.includes(
      "one grant the record does not list",
    );

    expect(adrLists).toBe(true);
    expect(
      runbookDenies,
      "the runbook still says the record does not list SELECT (xmin)",
    ).toBe(false);
  });
});

describe("the header's own claims against the file and the ADR", () => {
  const header = migrationSql
    .split("\n")
    .filter((line) => line.startsWith("--"))
    .map((line) => line.replace(/^--\s?/, ""))
    .join(" ")
    .replace(/\s+/g, " ");

  it("names, in its list of ten tables, exactly the tables the triggers are on", () => {
    const listed = [...header.matchAll(/`(\w+)`/g)]
      .map(([, name]) => name ?? "")
      .filter((name) => GUARDED_TABLES.includes(name));

    expect([...new Set(listed)].sort()).toEqual([...GUARDED_TABLES].sort());
  });

  it("says nothing about a table it does not guard, as if it did", () => {
    const code = codeOfGuardMigration(migrationSql);

    expect(code).not.toContain("on public.organizations ");
    expect(code).not.toContain("on public.organization_signups ");
    expect(header).toContain("Not `organizations`");
  });

  it("cites a rejected alternative and a dated note that the ADR really holds", () => {
    expect(ADR).toContain("Comparing `xmin` with the current transaction");
    expect(ADR).toContain(
      "Rejected. `created_at` says the same with an ordinary column.",
    );
    expect(ADR).toContain("that sentence is wrong");
  });
});
