import { describe, expect, it } from "vitest";

import {
  collapseWhitespace,
  fencedBlocksOf,
  readRepositoryFile,
  sorted,
  tablesForcedBy0054,
  textBetween,
  valuesListOf,
} from "./support/m18-runbook-text.js";
import { TENANT_TABLES } from "./support/tenant-tables.js";

/**
 * The break-glass runbook read as text, with no database (M18 W8b, W8b-15). The generator's STOP compares the catalogue
 * with the generator's own literal list, so that list is checked against two sources that are not the runbook: the
 * tables `0054`'s SQL file forces, and the hand-written `TENANT_TABLES`. What the generator emits on a real catalogue
 * is the coordinator's live run, and the disable itself is the W8-5 drill's.
 */
const RUNBOOK_PATH = "docs/runbooks/m18-break-glass.md";

const runbook = readRepositoryFile(RUNBOOK_PATH);
const flatRunbook = collapseWhitespace(runbook);

const BEFORE_0055 = generatorOf("before-0055");
const AFTER_0055 = generatorOf("after-0055");

const NO_FORCE = "no force row level security";
const DISABLE = "disable row level security";
const SET_DEFAULT_2 = "alter column organization_id set default 2";

const RECORD_ENTRY_FIELDS = [
  "Ticket",
  "Date",
  "Operator",
  "Reason",
  "Statements",
];

function generatorOf(form: "before-0055" | "after-0055"): string {
  return textBetween(
    runbook,
    `-- begin break-glass-generator ${form}`,
    `-- end break-glass-generator ${form}`,
  );
}

/** The `### Entries` section: every entry, to the end of the file. */
function entriesOf(record: string): string {
  return record.slice(record.indexOf("### Entries") + "### Entries".length);
}

/** What an entry must never hold: an e-mail character, a single-line quoted literal, a URL separator. */
function forbiddenInEntry(entries: string): string[] {
  const found: string[] = [];
  if (entries.includes("@")) found.push("@");
  if (/'[^'\n]*'/.test(entries)) found.push("a quoted literal");
  if (entries.includes("://")) found.push("://");
  return found;
}

function sqlBlocksHolding(fragment: string): string[] {
  return fencedBlocksOf(runbook).filter((block) => block.includes(fragment));
}

describe("the generator select compares the catalogue with 0054's list (W8b-15)", () => {
  const generators = [
    ["before 0055", BEFORE_0055],
    ["after 0055", AFTER_0055],
  ] as const;

  it.each(generators)(
    "%s: its literal list is the tables 0054's SQL file forces, both ways",
    (_form, generator) => {
      const listed = valuesListOf(generator);

      expect(tablesForcedBy0054()).toHaveLength(27);
      expect(sorted(listed)).toEqual(sorted(tablesForcedBy0054()));
      expect(sorted(listed)).toEqual(sorted(TENANT_TABLES));
    },
  );

  it.each(generators)(
    "%s: STOP fires for a table in the catalogue and not in the list, and for the reverse",
    (_form, generator) => {
      const flat = collapseWhitespace(generator);

      expect(flat).toContain(
        "where a.table_name not in (select table_name from expected)",
      );
      expect(flat).toContain(
        "where e.table_name not in (select table_name from actual)",
      );
      expect(flat).toContain("'STOP: '");
      expect(flat).toContain(
        "'STOP: ' || a.table_name || ' has no organization_id column'",
      );
    },
  );

  it.each(generators)(
    "%s: the catalogue side is every public table with row security enabled or forced",
    (_form, generator) => {
      const flat = collapseWhitespace(generator);

      expect(flat).toContain("n.nspname = 'public'");
      expect(flat).toContain("(c.relrowsecurity or c.relforcerowsecurity)");
      expect(flat).toContain("a.attname = 'organization_id'");
    },
  );

  it.each(generators)(
    "%s: no statement is emitted while any STOP line exists",
    (_form, generator) => {
      const flat = collapseWhitespace(generator);
      const emittingSelects =
        flat.match(
          /from actual a where not exists \(select 1 from mismatch\)/g,
        ) ?? [];
      const emittedStatements = flat.match(/format\('alter table/g) ?? [];

      expect(emittedStatements.length).toBeGreaterThan(0);
      expect(emittingSelects).toHaveLength(emittedStatements.length);
    },
  );
});

describe("the disable covers no force, disable and set default (W8b-15)", () => {
  it("emits no force, then disable, per table, before 0055", () => {
    expect(BEFORE_0055).toContain(NO_FORCE);
    expect(BEFORE_0055).toContain(DISABLE);
    expect(BEFORE_0055.indexOf(NO_FORCE)).toBeLessThan(
      BEFORE_0055.indexOf(DISABLE),
    );
  });

  it("emits no force, disable and set default 2, in that order, after 0055", () => {
    const positions = [NO_FORCE, DISABLE, SET_DEFAULT_2].map((statement) =>
      AFTER_0055.indexOf(statement),
    );

    expect(positions.every((position) => position !== -1)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it("names set default 2 nowhere but the after-0055 generator", () => {
    const outsideAfter0055 = runbook.replace(AFTER_0055, "");

    expect(AFTER_0055).toContain(SET_DEFAULT_2);
    expect(outsideAfter0055).not.toMatch(/set default 2/i);
  });

  it("leaves the policies in place and never touches the ledger", () => {
    expect(runbook).not.toMatch(/drop policy/i);
    expect(runbook).not.toMatch(/insert into schema_migrations/i);
    expect(flatRunbook).toContain("Policies are **left in place**");
    expect(flatRunbook).toContain("Never insert into `schema_migrations`");
  });

  it("re-enables by executing 0054's file text, and 0055's after W9", () => {
    expect(runbook).toContain(
      "packages/persistence/src/migrations/0054_enable_row_level_security.sql",
    );
    expect(flatRunbook).toContain("also paste `0055`'s file text");
  });

  it("wraps the direct execution of 0054's text as begin, the file text, commit, in one default-search_path session", () => {
    const reEnable = collapseWhitespace(
      textBetween(runbook, "### Re-enable:", "## Break-glass record"),
    );
    const wrapperBlock = sqlBlocksHolding("-- 0054's file text, unedited");

    expect(wrapperBlock).toHaveLength(1);
    const statements = (wrapperBlock[0] ?? "")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "");
    expect(statements).toEqual([
      "begin;",
      "set local application_name = 'break-glass:<ticket>';",
      "-- 0054's file text, unedited",
      "commit;",
    ]);
    expect(reEnable).toContain(
      "**Wrap the file text as `begin;` then the text then `commit;`, in one session, with the default `search_path`**",
    );
    expect(reEnable).toContain(
      "a guard that raises at table N would otherwise leave tables 1 to N-1 forced and the rest not",
    );
    expect(runbook).not.toMatch(/--single-transaction|psql "/);
  });

  it("allows direct execution only to re-enable once the ledger holds 0054; the first apply is the runner", () => {
    expect(flatRunbook).toContain(
      "**Direct execution is only for re-enabling once the ledger already holds `0054`.**",
    );
    expect(flatRunbook).toContain(
      "The first apply of `0054` is always the migration runner, in one invocation",
    );
  });

  it("quotes the coordinator's live runs in place of a not-run mark", () => {
    const measured = collapseWhitespace(
      textBetween(
        runbook,
        "#### Measured output of the generator",
        "### Run the emitted",
      ),
    );

    expect(flatRunbook).not.toContain("NOT RUN");
    expect(measured).toContain(
      "Measured on `lemn_conf_m18_w8a` on 2026-12-15 by the W8b coordinator session",
    );
    expect(measured).toContain("`rolbypassrls` true");
    expect(measured).toContain(
      "it emitted 54 lines (27 `no force`, 27 `disable`) and no `STOP:` line",
    );
    expect(measured).toContain("passed 21 of 21");
  });
});

describe("every session is one explicit transaction (D9, Q5)", () => {
  const sessionBlocks = sqlBlocksHolding("set local application_name");

  it("has the wrapper, both branches of procedure (a), and procedure (b)'s session", () => {
    expect(sessionBlocks.length).toBeGreaterThanOrEqual(4);
  });

  it.each(sessionBlocks.map((block, index) => [index, block] as const))(
    "block %i: begin; first, set local application_name as the first statement, commit; last",
    (_index, block) => {
      const statements = block
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "" && !line.startsWith("--"));

      expect(statements[0]).toBe("begin;");
      expect(statements[1]).toBe(
        "set local application_name = 'break-glass:<ticket>';",
      );
      expect(statements.at(-1)).toBe("commit;");
    },
  );

  it("says that set local takes effect only inside a transaction", () => {
    expect(flatRunbook).toContain(
      "`set local` takes effect only inside a transaction",
    );
  });

  it("stops when the owner does not bypass row security, before any cross-organization work", () => {
    expect(flatRunbook).toContain("**Stop** if `rolbypassrls` is false");
    expect(flatRunbook).toContain("select current_user, r.rolbypassrls,");
  });

  it("stops when the generator emits a STOP line, and never emits a statement then", () => {
    expect(flatRunbook).toContain(
      "**Stop** if the generator emits any line beginning `STOP:`",
    );
  });
});

describe("procedure (a): a bypassing role is not confined by set_config, and (a2) fails loudly (S1.2, S1.3)", () => {
  const branchA1 = collapseWhitespace(
    textBetween(runbook, "### (a1)", "### (a2)"),
  );
  const branchA2Text = textBetween(runbook, "### (a2)", "### (a) After");
  const statementsOf = (block: string): string[] =>
    block
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "" && !line.startsWith("--"));

  it("(a1) says plainly that with a BYPASSRLS credential set_config confines nothing", () => {
    expect(branchA1).toContain(
      "**With a `BYPASSRLS` credential, `set_config` confines nothing**",
    );
  });

  it("(a1) requires organization_id = $org in every where, or in the insert column list, after the identity row", () => {
    expect(branchA1).toContain("read the identity row first");
    expect(branchA1).toContain(
      "**every (a1) statement names `organization_id = $org` in its `where`, or `organization_id` in its insert column list**",
    );
    expect(branchA1).toContain(
      "-- each statement: organization_id = $org in its where, or organization_id in its insert column list",
    );
  });

  it("(a2) sets row_security off right after the application name, and in no other block", () => {
    const withRowSecurityOff = sqlBlocksHolding(
      "set local row_security = off;",
    );
    const a2Block = fencedBlocksOf(branchA2Text)[0] ?? "";

    expect(withRowSecurityOff).toHaveLength(1);
    expect(statementsOf(a2Block)).toEqual([
      "begin;",
      "set local application_name = 'break-glass:<ticket>';",
      "set local row_security = off;",
      "commit;",
    ]);
  });

  it("(a2) explains that PostgreSQL then raises instead of filtering when the role does not bypass", () => {
    expect(collapseWhitespace(branchA2Text)).toContain(
      "PostgreSQL then raises an error, instead of filtering to nothing, when the role does not bypass row security",
    );
  });
});

describe("after 0055 the re-enable checks that organization_id has no default again (R1.5)", () => {
  const reEnable = textBetween(
    runbook,
    "### Re-enable:",
    "## Break-glass record",
  );
  const noDefaultQuery = collapseWhitespace(
    fencedBlocksOf(reEnable).at(-1) ?? "",
  );

  it("runs the catalogue query of pg_attrdef and expects no rows", () => {
    expect(collapseWhitespace(reEnable)).toContain(
      "also run this read-only post-check. It must return **no rows**: every tenant `organization_id` column has no default again.",
    );
    expect(noDefaultQuery).toBe(
      "select c.relname, pg_get_expr(d.adbin, d.adrelid) as column_default from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where n.nspname = 'public' and c.relkind in ('r', 'p') and a.attname = 'organization_id' and not a.attisdropped and c.relname <> 'organization_domains' and pg_get_expr(d.adbin, d.adrelid) is not null",
    );
  });
});

describe("the Break-glass record (D9, Q5)", () => {
  const record = runbook.slice(runbook.indexOf("## Break-glass record"));
  const template = fencedBlocksOf(
    textBetween(record, "### Entry template", "### Entries"),
  ).join("\n");

  it("has a template whose only fields are ticket, date, operator, reason and statements", () => {
    const fields = [...template.matchAll(/^- \*\*(.+?):\*\*/gm)].map(
      (match) => match[1] ?? "",
    );

    expect(fields).toEqual(RECORD_ENTRY_FIELDS);
  });

  it("forbids row data, personal data and URLs in an entry", () => {
    const flatRecord = collapseWhitespace(record);

    expect(flatRecord).toContain(
      "**Never put row data, personal data, a URL or a connection string in an entry.**",
    );
  });

  it("holds statements with $n placeholders and no literal value, naming ids by kind and count (S1.1)", () => {
    const flatRecord = collapseWhitespace(record);

    expect(flatRecord).toContain("`$n` placeholders and **no literal value**");
    expect(flatRecord).toContain(
      "an id is named only by its kind and count, for example 1 accounts row by id",
    );
    expect(collapseWhitespace(template)).toContain(
      "with `$n` placeholders and no literal value; ids named by kind and count only",
    );
  });

  it("holds the W8b-16 drill as its first entry, in the template's fields, with its timings", () => {
    const entries = entriesOf(record);
    const firstEntry = collapseWhitespace(entries);

    expect(firstEntry).toMatch(/^### 2026-12-15: W8b-16-drill /);
    expect(firstEntry).toContain("- **Ticket:** W8b-16-drill");
    expect(firstEntry).toContain("- **Operator:** M18 W8b coordinator session");
    expect(firstEntry).toContain("W8-5 drill on the W8b development database");
    expect(firstEntry).toContain("54 statements in one transaction, 211 ms");
    expect(firstEntry).toContain(
      "the application role with no context counted 1320 `price_book_versions` and 83 `translation_versions` (0 before)",
    );
    expect(firstEntry).toContain("8 files, 94 of 94");
    expect(firstEntry).toContain("441 ms");
    expect(firstEntry).toContain("27 of 27 tables were enabled and forced");
    expect(firstEntry).toContain("821b91108848b98a");
    expect(firstEntry).toContain("9 of 9");
    expect(firstEntry).toContain("86 of 86");
    expect(
      [...entries.matchAll(/^- \*\*(.+?):\*\*/gm)].map((match) => match[1]),
    ).toEqual(RECORD_ENTRY_FIELDS);
  });

  it("keeps every entry free of an e-mail address, a quoted literal and a URL (S1.1)", () => {
    expect(forbiddenInEntry(entriesOf(record))).toEqual([]);
  });

  it.each([
    ["an e-mail address", "- **Reason:** asked by a@b.example", "@"],
    [
      "a quoted literal",
      "- **Statements:** `update accounts set phone = 'x' where id = $1`",
      "a quoted literal",
    ],
    ["a URL", "- **Reason:** see the console at https://host/path", "://"],
  ] as const)(
    "the entry scan flags %s planted in an entry",
    (_name, planted, expectedHit) => {
      const entries = `### Entries\n\n### 2026-01-01: t\n\n${planted}\n`;

      expect(forbiddenInEntry(entries)).toContain(expectedHit);
    },
  );

  it("sits after procedure (b), so a session is recorded last", () => {
    expect(runbook.indexOf("## Procedure (b)")).toBeLessThan(
      runbook.indexOf("## Break-glass record"),
    );
  });
});

describe("what no runbook may hold", () => {
  it("holds no URL or connection string", () => {
    expect(runbook).not.toContain("://");
  });
});
