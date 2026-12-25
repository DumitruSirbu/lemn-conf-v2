import { describe, expect, it } from "vitest";

import { ATTENDED_MIGRATIONS } from "../src/attended-migrations.js";
import type { MigrationFile } from "../src/migration-files.js";
import { readMigrationFiles } from "../src/migration-files.js";
import {
  executableStatementsOf,
  unattendedMigrationRefusals,
  unattendedPipelineRefusals,
  unmodelledConstructsOf,
} from "../src/migration-safety.js";
import { laterMigrationIsolationFindings } from "./support/later-migration-isolation.js";
import { shippedMigrationText } from "./support/provisioning-migration-text.js";

/**
 * Migration `0060` read as text, with no database (ADR 0201 decision 5 and its dated note on `xmin`): the repository's
 * first function and first trigger, the guard that keeps `app_provisioning` out of an organization that already exists.
 * That it refuses what it should, lets the rest through and is re-runnable are `migration-0060.provisioning-role.live
 * .test.ts`'s (probe P7), which skips until the owner has applied the file; nothing here shows a trigger firing.
 *
 * The ten tables are written out by hand and not read from a list, so a table dropped from the guard turns this red. That the
 * grants name the same tables is `qa-m23-w4-0060.adversarial.test.ts`'s and the live catalogue's to show.
 */
const FILE_NAME = "0060_guard_provisioning_inserts.sql";
const FUNCTION_NAME =
  "public.refuse_provisioning_insert_for_an_existing_organization";
const TRIGGER_NAME = "provisioning_insert_guard";
const GUARDED_TABLES: readonly string[] = [
  "organization_domains",
  "accounts",
  "organization_settings",
  "csp_report_cursor",
  "catalogue_availability_head",
  "kitchen_defaults",
  "translation_versions",
  "translation_draft",
  "price_book_versions",
  "price_book_draft",
];

const migrations = readMigrationFiles();
const migration = migrationNamed(FILE_NAME);
const rawSql = migration.sql;
const statements = executableStatementsOf(rawSql);
const [functionStatement = "", ...triggerStatements] = statements;
const functionBody = bodyOf(functionStatement);
const header = rawSql
  .split("\n")
  .filter((line) => line.startsWith("--"))
  .map((line) => line.replace(/^--\s?/, ""))
  .join(" ")
  .replace(/\s+/g, " ");

function migrationNamed(fileName: string): MigrationFile {
  const found = migrations.find((candidate) => candidate.fileName === fileName);
  if (found === undefined) throw new Error(`no migration named ${fileName}`);
  return found;
}

/** What lies between the two bare dollar quotes of a `create function`, as `executableStatementsOf` leaves it. */
function bodyOf(statement: string): string {
  const open = statement.indexOf("$$");
  const close = statement.lastIndexOf("$$");
  return open === -1 || close === open
    ? ""
    : statement.slice(open + 2, close).trim();
}

/** Which of the three conditions the guard's `exists` holds, so that a test can show it sees one go missing. */
function conditionsOf(body: string): {
  readonly isTheOrganization: boolean;
  readonly isWrittenByThisTransaction: boolean;
  readonly isCreatedAtThisInstant: boolean;
} {
  return {
    isTheOrganization: body.includes(
      "organization_made_here.id = new.organization_id",
    ),
    isWrittenByThisTransaction: body.includes(
      "organization_made_here.xmin = pg_catalog.pg_current_xact_id()::pg_catalog.xid",
    ),
    isCreatedAtThisInstant: body.includes(
      "organization_made_here.created_at = pg_catalog.now()",
    ),
  };
}

describe("the file follows 0059 without a gap", () => {
  it("is version 60, directly after 0059_create_organization_signups.sql", () => {
    expect(migration.version).toBe(60);
    expect(migrations.find((found) => found.version === 59)?.fileName).toBe(
      "0059_create_organization_signups.sql",
    );
  });
});

describe("the unattended screen's verdict and the attended list", () => {
  it("refuses every statement as one it does not recognise, so the file is attended", () => {
    const refusals = unattendedMigrationRefusals([migration]);

    expect(refusals).toHaveLength(statements.length);
    expect(
      refusals.every((refusal) => refusal.includes("does not recognise")),
    ).toBe(true);
  });

  it("lists it, and the pipeline's list rule agrees with the whole checkout", () => {
    expect(ATTENDED_MIGRATIONS).toContain(FILE_NAME);
    expect(unattendedPipelineRefusals(migrations, ATTENDED_MIGRATIONS)).toEqual(
      [],
    );
  });

  it("is held back by the list rule the moment it is unlisted", () => {
    const withoutIt = ATTENDED_MIGRATIONS.filter((name) => name !== FILE_NAME);

    const refusals = unattendedPipelineRefusals(migrations, withoutIt);

    expect(refusals.length).toBeGreaterThan(0);
    expect(refusals.every((refusal) => refusal.includes(FILE_NAME))).toBe(true);
  });
});

describe("how the screen and the runner read the file", () => {
  it("lexes with no construct the screen cannot model: the only dollar quote is the bare pair of the function", () => {
    expect(unmodelledConstructsOf(rawSql)).toEqual([]);
    expect(rawSql.match(/\$/g)).toHaveLength(4);
    expect(rawSql.match(/\$\$/g)).toHaveLength(2);
  });

  it("holds no comment marker inside the function body, which PL/pgSQL would strip and the screen would not", () => {
    expect(functionBody).not.toBe("");
    expect(functionBody).not.toContain("--");
    expect(functionBody).not.toContain("/*");
  });

  it("is eleven statements: the function, then one trigger for each of ten tables", () => {
    expect(statements).toHaveLength(11);
    expect(functionStatement).toMatch(/^create or replace function /);
    expect(
      triggerStatements.every((statement) =>
        statement.startsWith("create or replace trigger "),
      ),
    ).toBe(true);
  });

  it("is a file `executableStatementsOf` and the migration reader agree on, so no table is silently missed", () => {
    expect(() => shippedMigrationText()).not.toThrow();
  });

  it("holds no hole in the isolation rule of 0054, which reads each statement for a table without its policy", () => {
    expect(laterMigrationIsolationFindings([migration], 54)).toEqual([]);
  });
});

describe("the function", () => {
  it("is declared as a trigger function, in PL/pgSQL, SECURITY INVOKER, with an empty search path", () => {
    expect(functionStatement).toMatch(
      new RegExp(
        `^create or replace function ${FUNCTION_NAME.replace(".", "\\.")}\\(\\) returns trigger language plpgsql ` +
          `security invoker set search_path = '' as \\$\\$ `,
      ),
    );
    expect(functionStatement).not.toContain("security definer");
  });

  it("returns the row at once unless current_user is exactly the literal app_provisioning, which is the first thing it does", () => {
    expect(functionBody).toMatch(
      /^begin if current_user <> 'app_provisioning' then return new; end if; /,
    );
  });

  it("names the role by that one literal, never by a role clause, a grant or a lookup of the role", () => {
    expect(statements.join(" ").match(/app_provisioning/g)).toHaveLength(1);
    expect(statements.join(" ")).not.toMatch(
      /\bto app_provisioning\b|\bgrant\b|\brevoke\b|\bcreate role\b|\balter role\b|\bpg_roles\b/,
    );
  });

  it("refuses unless an organizations row has this id, was written by this transaction and was created at its instant", () => {
    expect(functionBody).toMatch(
      /if not exists \( select 1 from public\.organizations as organization_made_here where .* \) then raise exception /,
    );
    expect(conditionsOf(functionBody)).toEqual({
      isTheOrganization: true,
      isWrittenByThisTransaction: true,
      isCreatedAtThisInstant: true,
    });
  });

  it("refuses a null organization_id by the same condition, because an id compared with null matches nothing", () => {
    expect(functionBody).toContain("= new.organization_id");
    expect(functionBody).not.toMatch(/new\.organization_id is not null/);
    expect(functionBody).not.toMatch(/coalesce|is distinct from/);
  });

  it("raises P0001, in a message that names the rule and no value, then returns the row", () => {
    const raise =
      /raise exception (?<message>.*?) using errcode = 'p0001';/.exec(
        functionBody,
      );

    expect(raise?.groups?.["message"]).toContain(
      "created in this same transaction",
    );
    expect(raise?.groups?.["message"]).not.toMatch(/%|\bnew\b|format|\|\|/);
    expect(functionBody).toMatch(/end if; return new; end$/);
  });

  it("qualifies every table, function and type it uses, so an empty search path leaves nothing to resolve", () => {
    const tables = [...functionBody.matchAll(/\bfrom (\S+)/g)].map(
      ([, name]) => name,
    );
    const calls = [...functionBody.matchAll(/([a-z_][a-z0-9_.]*)\(/g)]
      .map(([, name]) => name)
      .filter((name) => name !== "exists");
    const casts = [...functionBody.matchAll(/::([a-z_][a-z0-9_.]*)/g)].map(
      ([, name]) => name,
    );

    expect(tables).toEqual(["public.organizations"]);
    expect(calls.sort()).toEqual([
      "pg_catalog.now",
      "pg_catalog.pg_current_xact_id",
    ]);
    expect(casts).toEqual(["pg_catalog.xid"]);
  });

  it("touches no row but the one organization it reads: it writes nothing and builds no statement", () => {
    expect(functionBody).not.toMatch(
      /\b(insert|update|delete|truncate|execute|perform|format)\b/,
    );
  });

  it("would be seen to lose a condition: the check above is red for the text without the xmin line or the created_at line", () => {
    const withoutXmin = functionBody.replace(
      / and organization_made_here\.xmin = pg_catalog\.pg_current_xact_id\(\)::pg_catalog\.xid/,
      "",
    );
    const withoutCreatedAt = functionBody.replace(
      / and organization_made_here\.created_at = pg_catalog\.now\(\)/,
      "",
    );

    expect(withoutXmin).not.toBe(functionBody);
    expect(withoutCreatedAt).not.toBe(functionBody);
    expect(conditionsOf(withoutXmin).isWrittenByThisTransaction).toBe(false);
    expect(conditionsOf(withoutCreatedAt).isCreatedAtThisInstant).toBe(false);
  });
});

describe("the triggers", () => {
  const triggerOf = (table: string): string | undefined =>
    triggerStatements.find((statement) =>
      statement.includes(`public.${table} `),
    );

  it("are on exactly the ten tables the role may insert into that carry an organization_id, each once", () => {
    const tables = triggerStatements.map(
      (statement) => /before insert on public\.(\w+) /.exec(statement)?.[1],
    );

    expect([...tables].sort()).toEqual([...GUARDED_TABLES].sort());
    expect(new Set(tables).size).toBe(GUARDED_TABLES.length);
  });

  it.each(GUARDED_TABLES)(
    "%s: a before-insert, for-each-row trigger that runs the guard function, nothing more",
    (table) => {
      expect(triggerOf(table)).toBe(
        `create or replace trigger ${TRIGGER_NAME} before insert on public.${table} for each row ` +
          `execute function ${FUNCTION_NAME}()`,
      );
    },
  );

  it("are not on organizations, which has no organization_id, nor on organization_signups, where the role may not insert", () => {
    expect(triggerOf("organizations")).toBeUndefined();
    expect(triggerOf("organization_signups")).toBeUndefined();
    expect(statements.join(" ")).not.toMatch(
      /on public\.(organizations|organization_signups) /,
    );
  });

  it("are `create or replace` and nothing is dropped, so the file applies again and changes nothing", () => {
    expect(statements.join(" ")).not.toMatch(/\bdrop\b|\bdisable trigger\b/);
    expect(
      statements.every((statement) =>
        statement.startsWith("create or replace "),
      ),
    ).toBe(true);
  });
});

describe("the header", () => {
  it("says why: the role chooses its own organization, so row security accepts any it names", () => {
    expect(header).toContain("ADR 0201 decision 5");
    expect(header).toContain("chooses the `app.org_id` it runs under");
  });

  it("says why xmin as well as created_at, and that the ADR's rejection of it is withdrawn by its own note", () => {
    expect(header).toContain("Why `xmin` as well as `created_at`");
    expect(header).toContain(
      "two transactions that start at one instant share it",
    );
    expect(header).toContain(
      "its dated note of 2026-12-23 says that sentence was wrong",
    );
  });

  it("says an organization made inside a savepoint is not recognised, and that this errs on the safe side", () => {
    expect(header).toContain(
      "An organization made inside a savepoint is not recognised",
    );
    expect(header).toContain("the refusal is in the safe direction");
  });

  it("says what it does not protect, in the words of the ADR's list", () => {
    expect(header).toContain("What this does not protect");
    expect(header).toContain("create any number of new organizations");
    expect(header).toContain("read and alter every pending sign-up");
    expect(header).toContain(
      "map a host that nobody has mapped yet to an organization it has just created",
    );
    expect(header).toContain("forging a session for an existing administrator");
    expect(header).toContain("It does not make a compromised process safe.");
  });

  it("says to apply it before the variable is set, and that every host is mapped before that, too", () => {
    expect(header).toContain(
      "APPLY THIS BEFORE `PROVISIONING_DATABASE_URL` IS SET ON ANY DEPLOYMENT.",
    );
    expect(header).toContain(
      "Every host Lemnaria serves is mapped before that variable is set, too",
    );
  });

  it("says M20 extends the function by a new migration, never by editing this one", () => {
    expect(header).toContain("M20 W6");
    expect(header).toContain(
      "in a migration of its own that replaces the function",
    );
    expect(header).toContain("this file is not edited");
  });

  it("says it is attended, the first function and trigger of the repository, and frozen once applied", () => {
    expect(header).toContain("Attended (ADR 0096 decision 5)");
    expect(header).toContain("first function and first trigger");
    expect(header).toContain(
      "Frozen once applied anywhere, comments included: the ledger checksums the whole file. A change is a new migration.",
    );
  });

  it("says it grants nothing and applies on a database where the role does not exist", () => {
    expect(header).toContain("it grants nothing");
    expect(header).toContain(
      "so the file applies on a database where the role does not exist",
    );
  });
});
