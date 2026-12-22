import { fc, test as propertyTest } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { ATTENDED_MIGRATIONS } from "../src/attended-migrations.js";
import { readMigrationFiles } from "../src/migration-files.js";
import {
  executableStatementsOf,
  unattendedMigrationRefusals,
  unattendedPipelineRefusals,
} from "../src/migration-safety.js";
import { isStoredHostShape } from "../src/organization-directory.js";

/**
 * Migration `0056` read as text, with no database (M23 W1 S1, backlog 384): its statements, the unattended screen's
 * verdict, that it is not attended, and the idempotent form. That the table then refuses the hosts and ids named in the
 * plan's section 9 is `migration-0056.live.test.ts`'s; nothing here shows a constraint working in a database.
 */
const FILE_NAME = "0056_organization_host_and_id_checks.sql";

const migrations = readMigrationFiles();
const migration = migrations.find((found) => found.fileName === FILE_NAME);
const rawSql = migration?.sql ?? "";
const statements = executableStatementsOf(rawSql);

const HOST_CHECK = /check \(host ~ '(\^\[a-z0-9_\.-\]\+\$)'\)/;
const LONGEST_HOST_LENGTH = 253;

describe("the file follows 0055 without a gap", () => {
  it("is version 56, directly after 0055_organization_has_no_default.sql", () => {
    expect(migration?.version).toBe(56);
    expect(migrations.find((found) => found.version === 55)?.fileName).toBe(
      "0055_organization_has_no_default.sql",
    );
  });
});

describe("the unattended screen's verdict", () => {
  it("clears the file: no refusal, which is what makes it unattended", () => {
    expect(migration).toBeDefined();
    expect(unattendedMigrationRefusals(migration ? [migration] : [])).toEqual(
      [],
    );
  });

  it("is not in ATTENDED_MIGRATIONS, and the pipeline's list rule agrees with the whole checkout", () => {
    expect(ATTENDED_MIGRATIONS).not.toContain(FILE_NAME);
    expect(unattendedPipelineRefusals(migrations, ATTENDED_MIGRATIONS)).toEqual(
      [],
    );
  });
});

describe("the statements", () => {
  it("are three: a guarded host check, a guarded id check, and the canonical index, in that order", () => {
    expect(statements).toEqual([
      expect.stringMatching(
        /^do \$\$ begin if not exists \( select 1 from pg_constraint where conname = 'organization_domains_host_alphabet' and conrelid = 'organization_domains'::regclass \) then alter table organization_domains add constraint organization_domains_host_alphabet check \(host ~ '\^\[a-z0-9_\.-\]\+\$'\); end if; end \$\$$/,
      ),
      expect.stringMatching(
        /^do \$\$ begin if not exists \( select 1 from pg_constraint where conname = 'organizations_id_is_positive' and conrelid = 'organizations'::regclass \) then alter table organizations add constraint organizations_id_is_positive check \(id >= 1\); end if; end \$\$$/,
      ),
      "create unique index if not exists organization_domains_one_canonical on organization_domains (organization_id) where is_canonical",
    ]);
  });

  it("names only the two platform tables and writes no data, grant, drop or alteration but the two guarded constraint adds", () => {
    const text = statements.join("\n");

    expect(text).not.toMatch(
      /\b(?:insert|update|delete|grant|revoke|truncate|drop|policy|not null|default)\b/,
    );
    expect(text.match(/\balter table (\w+)/g)).toEqual([
      "alter table organization_domains",
      "alter table organizations",
    ]);
    expect(rawSql.match(/\bpublic\./g)).toBeNull();
  });

  it("holds no comment inside a `do` body, where the screen refuses one", () => {
    const bodies = rawSql.match(/do \$\$[\s\S]*?end \$\$;/g) ?? [];

    expect(bodies).toHaveLength(2);
    for (const body of bodies) expect(body).not.toMatch(/--|\/\*/);
  });
});

describe("the idempotent form", () => {
  it("guards each constraint on its own name and table in pg_constraint, so a second run adds nothing and a missing ledger row changes nothing", () => {
    for (const [name, table] of [
      ["organization_domains_host_alphabet", "organization_domains"],
      ["organizations_id_is_positive", "organizations"],
    ] as const) {
      const guarded = new RegExp(
        `if not exists \\( select 1 from pg_constraint where conname = '${name}' and conrelid = '${table}'::regclass \\) then alter table ${table} add constraint ${name} check`,
      );
      expect(
        statements.filter((statement) => guarded.test(statement)),
      ).toHaveLength(1);
    }
  });

  it("creates its index only if it is not there", () => {
    expect(
      statements.filter((statement) =>
        statement.startsWith("create unique index if not exists "),
      ),
    ).toHaveLength(1);
  });

  it("says in its header that it is unattended, that it is frozen once applied, and what to read before applying", () => {
    const header = rawSql
      .split("\n")
      .filter((line) => line.startsWith("--"))
      .join("\n");

    expect(header).toContain("Unattended");
    expect(header).toContain(
      "Frozen once applied anywhere, comments included.",
    );
    expect(header).toContain("Before applying, read on each database");
  });
});

describe("the host check and the directory agree on which hosts exist", () => {
  const hostCheck = new RegExp(HOST_CHECK.exec(rawSql)?.[1] ?? "(?!)");

  it("reads the check's expression out of the file, and as the plan's section 5 gives it", () => {
    expect(hostCheck.source).toBe("^[a-z0-9_.-]+$");
  });

  it.each([
    ["a space", "north example"],
    ["a slash", "north/example"],
    ["an at sign", "user@north.example"],
    ["a non-ASCII letter", "nörth.example"],
    ["a trailing newline", "north.example\n"],
    ["an embedded newline", "north\n.example"],
    ["a NUL", "north\0.example"],
    ["a colon", "north.example:443"],
    ["upper case", "North.example"],
  ])(
    "refuses %s, as the directory's lookup cannot match it either",
    (_name, host) => {
      expect(hostCheck.test(host)).toBe(false);
      expect(isStoredHostShape(host)).toBe(false);
    },
  );

  it.each([
    ["a plain name", "north.example"],
    ["underscore and hyphen", "a_b-c.example"],
    ["digits only", "127"],
  ])("admits %s, which the directory matches", (_name, host) => {
    expect(hostCheck.test(host)).toBe(true);
    expect(isStoredHostShape(host)).toBe(true);
  });

  propertyTest.prop([
    fc.oneof(
      fc.string({ unit: "binary", maxLength: 300 }),
      fc.stringMatching(/^[a-z0-9_.-]{0,300}$/),
    ),
  ])(
    "admits a host exactly when 0036's other checks and this one admit it, as isStoredHostShape does (an emulation in JavaScript: the database's own answer is the live file's)",
    (host) => {
      const isAdmittedByTheTable =
        host.length >= 1 &&
        host.length <= LONGEST_HOST_LENGTH &&
        !host.endsWith(".") &&
        hostCheck.test(host);

      expect(isStoredHostShape(host)).toBe(isAdmittedByTheTable);
    },
  );
});
