import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import type { MigrationFile } from "../src/migration-files.js";
import {
  executableStatementsOf,
  unattendedMigrationRefusals,
} from "../src/migration-safety.js";
import {
  MAX_TRANSLATION_SEQUENCE_NUMBER,
  TRANSLATION_VERSION_ONE_ID,
} from "../src/translation-store.js";
import { privilegeStatementsOf } from "./support/privilege-statements.js";

/** Migrations `0034` and `0035` read as text, with no database: what the unattended screen says, and the grants their headers
 *  and the runbook prescribe (M14 W2, A2-1; security notes S4, S7, N4). */
const migrations = readMigrationFiles();

function migrationStarting(prefix: string): MigrationFile {
  const found = migrations.find((migration) =>
    migration.fileName.startsWith(prefix),
  );
  if (found === undefined)
    throw new Error(`no migration starts with ${prefix}`);
  return found;
}

const VERSIONS = migrationStarting("0034_");
const DRAFT = migrationStarting("0035_");

const withoutComments = (sql: string) =>
  sql
    .split("\n")
    .filter((line) => !line.startsWith("--"))
    .join("\n");

const VERSIONS_TEXT = withoutComments(VERSIONS.sql);
const DRAFT_TEXT = withoutComments(DRAFT.sql);

const VERSIONS_GRANTS = [
  "GRANT SELECT ON TABLE public.translation_versions TO app_designs;",
  "GRANT INSERT (id, sequence_number, texts, reviews, change_count, published_by_account_id) ON TABLE public.translation_versions TO app_designs;",
];
const DRAFT_GRANTS = [
  "GRANT SELECT ON TABLE public.translation_draft TO app_designs;",
  "GRANT UPDATE (revision, changes, base_sequence_number, updated_at, updated_by_account_id) ON TABLE public.translation_draft TO app_designs;",
];

const FOUR_MIB = "4194304";

describe("0034 and 0035 are the next versions of the ledger", () => {
  it("follow 0033 without a gap, under the name of what they create", () => {
    expect([VERSIONS.version, DRAFT.version]).toEqual([34, 35]);
    // Three entries from 0033's position: later migrations may follow 0035, so the slice is not open-ended.
    expect(
      migrations.map((migration) => migration.version).slice(32, 35),
    ).toEqual([33, 34, 35]);
    expect(VERSIONS.fileName).toBe("0034_create_translation_versions.sql");
    expect(DRAFT.fileName).toBe("0035_create_translation_draft.sql");
  });
});

describe("the unattended screen accepts both files, and neither carries a grant (A2-1)", () => {
  it("refuses nothing in either file, the seeded insert of version 1 and of the draft included", () => {
    expect(unattendedMigrationRefusals([VERSIONS, DRAFT])).toEqual([]);
  });

  it("is a create table and a seed, one each, with no grant, revoke, drop, truncate, update, delete or alter in either", () => {
    for (const [file, table] of [
      [VERSIONS, "translation_versions"],
      [DRAFT, "translation_draft"],
    ] as const) {
      const statements = executableStatementsOf(file.sql);

      expect(statements).toHaveLength(2);
      expect(statements[0]).toMatch(
        new RegExp(`^create table if not exists ${table} \\(`),
      );
      expect(statements[1]).toMatch(new RegExp(`^insert into ${table} \\(`));
      expect(statements.join("\n")).not.toMatch(
        /\b(?:grant|revoke|drop|truncate|update|delete|alter)\b/,
      );
      expect(file.sql).not.toMatch(/^\s*grant\b/im);
    }
  });

  it("seeds version 1 empty with no publisher, in the shape the screen accepts, under the id the code names", () => {
    const seed = VERSIONS_TEXT.slice(VERSIONS_TEXT.indexOf("insert into"));

    expect(TRANSLATION_VERSION_ONE_ID).toMatch(/^[A-Za-z0-9_-]{21}$/);
    expect(seed.trim()).toBe(
      "insert into translation_versions (id, sequence_number, texts, reviews, change_count, published_by_account_id) " +
        `values ('${TRANSLATION_VERSION_ONE_ID}', 1, '{}', '{}', 0, null) on conflict do nothing;`,
    );
  });

  it("seeds the draft as the one row of a singleton at revision 0 holding nothing", () => {
    const seed = DRAFT_TEXT.slice(DRAFT_TEXT.indexOf("insert into"));

    expect(seed.trim()).toBe(
      "insert into translation_draft (singleton, revision, changes) values (true, 0, '{}') on conflict do nothing;",
    );
  });
});

describe("0034's table", () => {
  it("is append-only by construction: no state column, one unique positive sequence number, no foreign key", () => {
    expect(VERSIONS_TEXT).not.toMatch(/\b(?:state|status)\b/);
    expect(VERSIONS_TEXT).toContain(
      "constraint translation_versions_sequence_number_is_unique unique",
    );
    expect(VERSIONS_TEXT).toContain("check (sequence_number > 0)");
    expect(VERSIONS_TEXT).not.toMatch(/\b(?:references|foreign)\b|_fkey\b/);
  });

  it("states the upper bound of the sequence number, which the code names and a number holds exactly (N4)", () => {
    const bound = /check \(sequence_number <= (\d+)\)/.exec(VERSIONS_TEXT);

    expect(bound?.[1]).toBe(String(MAX_TRANSLATION_SEQUENCE_NUMBER));
    expect(MAX_TRANSLATION_SEQUENCE_NUMBER).toBeLessThan(
      Number.MAX_SAFE_INTEGER,
    );
  });

  it("bounds each document to 4 MiB of jsonb text and makes each an object", () => {
    for (const column of ["texts", "reviews"]) {
      expect(VERSIONS_TEXT).toContain(
        `check (jsonb_typeof(${column}) = 'object')`,
      );
      expect(VERSIONS_TEXT).toContain(
        `check (octet_length(${column}::text) <= ${FOUR_MIB})`,
      );
    }
  });

  it("allows a null publisher at sequence 1 alone, and stamps published_at with now()", () => {
    expect(VERSIONS_TEXT).toContain(
      "check (published_by_account_id is not null or sequence_number = 1)",
    );
    expect(VERSIONS_TEXT).toContain(
      "published_at timestamptz not null default now()",
    );
    expect(VERSIONS_TEXT).toContain("published_by_account_id text\n");
  });

  it("states the 21-character shape of an id on id and on the publisher", () => {
    expect(VERSIONS_TEXT).toContain("check (id ~ '^[A-Za-z0-9_-]{21}$')");
    expect(VERSIONS_TEXT).toContain(
      "check (published_by_account_id ~ '^[A-Za-z0-9_-]{21}$')",
    );
  });
});

describe("0035's table", () => {
  it("is a singleton that cannot hold a second row, a revision that starts at 0 and never goes below it", () => {
    expect(DRAFT_TEXT).toContain("singleton boolean primary key default true");
    expect(DRAFT_TEXT).toContain("check (singleton)");
    expect(DRAFT_TEXT).toContain("check (revision >= 0)");
  });

  it("makes the changes an object bounded to 4 MiB of jsonb text, and keeps the base and the author optional and shaped", () => {
    expect(DRAFT_TEXT).toContain("check (jsonb_typeof(changes) = 'object')");
    expect(DRAFT_TEXT).toContain(
      `check (octet_length(changes::text) <= ${FOUR_MIB})`,
    );
    expect(DRAFT_TEXT).toContain("check (base_sequence_number > 0)");
    expect(DRAFT_TEXT).toContain(
      "check (updated_by_account_id ~ '^[A-Za-z0-9_-]{21}$')",
    );
    expect(DRAFT_TEXT).not.toMatch(/\b(?:references|foreign)\b|_fkey\b/);
  });
});

describe("what each header states", () => {
  it.each([
    [VERSIONS.fileName, VERSIONS, VERSIONS_GRANTS],
    [DRAFT.fileName, DRAFT, DRAFT_GRANTS],
  ] as const)(
    "%s: the grants, each on a line of its own for the owner to copy, then what is never granted",
    (_name, file, grants) => {
      expect(privilegeStatementsOf(file.sql)).toEqual(grants);
      for (const grant of grants) {
        expect(file.sql).toContain(`\n--   ${grant}\n`);
      }
      expect(file.sql).toMatch(
        /No UPDATE, no DELETE, no TRUNCATE, no ALL, no WITH GRANT OPTION, nothing to PUBLIC|No INSERT, no DELETE, no TRUNCATE, no ALL, no WITH GRANT OPTION, nothing to PUBLIC/,
      );
    },
  );

  it.each([
    [VERSIONS.fileName, VERSIONS, "1-33", "1-34"],
    [DRAFT.fileName, DRAFT, "1-34", "1-35"],
  ] as const)(
    "%s: the 4 MiB reason, the frozen-bytes warning, deploy.yml and the ledger",
    (_name, file, before, after) => {
      const header = file.sql
        .split("\n")
        .filter((line) => line.startsWith("--"))
        .join("\n")
        .replace(/--\s*/g, " ")
        .replace(/\s+/g, " ");

      expect(header).toContain("4 MiB of `jsonb` text (4194304 bytes)");
      expect(header).toContain(
        "Once this file has been applied anywhere, its bytes are frozen, comments included.",
      );
      expect(header).toContain("MigrationChecksumMismatchError");
      expect(header).toContain("deploy.yml");
      expect(header).toContain(
        `ledger reads ${before} before running, and ${after} after`,
      );
    },
  );

  it("0034 names the accepted residual, the cross-check and the bound's residual", () => {
    const header = VERSIONS.sql.replace(/--\s*/g, " ").replace(/\s+/g, " ");

    expect(header).toContain("translation-published");
    expect(header).toContain("cross-check");
    expect(header).toContain(
      "a forged row AT the bound blocks every later append",
    );
  });
});

describe("the owner's runbook for 0034 and 0035", () => {
  const RUNBOOK = readFileSync(
    new URL(
      "../../../docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md",
      import.meta.url,
    ),
    "utf8",
  );
  const SECTION_OPENING =
    "## For `0034_create_translation_versions.sql` and `0035_create_translation_draft.sql`";

  function section(): string {
    const start = RUNBOOK.indexOf(SECTION_OPENING);
    expect(
      start,
      "the runbook has a section for 0034 and 0035",
    ).toBeGreaterThan(-1);
    const end = RUNBOOK.indexOf("\n## ", start + 1);
    return RUNBOOK.slice(start, end === -1 ? undefined : end);
  }

  it("prescribes the grants of the two headers, word for word, in order, and nothing else", () => {
    expect(privilegeStatementsOf(section())).toEqual([
      ...VERSIONS_GRANTS,
      ...DRAFT_GRANTS,
    ]);
  });

  it("keeps the rollout order: test database, preview before any push, the migrations and the grants before the code, and never deploy.yml", () => {
    const text = section().replace(/\s+/g, " ");

    expect(text).toContain("the test database, then preview, then production");
    expect(text).toContain("the whole export answers `export-failed`");
    expect(text).toContain("a **prerequisite of merging W2**");
    expect(text).toContain("preview before any push");
    expect(text).toContain("production before the merge");
    expect(text).toContain(
      "Do not use `.github/workflows/deploy.yml` for this rollout",
    );
    expect(text).toContain(
      "the migrations, then the grants, then the privilege proof as `app_designs`",
    );
  });

  it("runs the privilege proof as app_designs on preview and quotes the run's own line (S7)", () => {
    const text = section().replace(/\s+/g, " ");

    expect(text).toContain("as `app_designs`, on preview, before any push");
    expect(text).toContain('`reached database "…" as role "…"`');
    expect(text).toContain("run and passed, not skipped");
  });

  it("names the owner's recovery path in four steps, and the gap it leaves in the cross-check (S4)", () => {
    const text = section().replace(/\s+/g, " ");

    expect(text).toContain("The owner's recovery path");
    expect(text).toContain("End every staff session");
    expect(text).toContain("Append a version that puts the right texts live");
    expect(text).toContain("Record the gap this leaves");
    expect(text).toContain("A forged row at the bound");
    expect(text).toContain("only the owner credential can remove that one row");
  });

  it("gives the cross-check by hand, for every version after the first with an equal change count, and says the nightly job runs it (S5)", () => {
    const text = section();

    expect(text).toContain("where v.sequence_number > 1");
    expect(text).toContain("e.action = 'translation-published'");
    expect(text).toContain("e.detail ->> 'changeCount' = v.change_count::text");
    expect(text).toContain("TRANSLATION_AUDIT_MISMATCH");
  });
});
