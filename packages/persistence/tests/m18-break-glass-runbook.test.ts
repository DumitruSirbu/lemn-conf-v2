import { readdirSync } from "node:fs";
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
import { M18_TENANT_TABLES } from "./support/m18-tables.js";

const LEMNARIA_WINDOW_COUNT_HEADING =
  "#### After the after-`0055` form: what landed in Lemnaria during the window";

/**
 * The break-glass runbook read as text, with no database (M18 W8b, W8b-15). The generator's STOP compares the catalogue
 * with the generator's own literal list, so that list is checked against two sources that are not the runbook: the
 * tables `0054`'s SQL file forces, and the hand-written `M18_TENANT_TABLES`. What the generator emits on a real catalogue
 * is the coordinator's live run, and the disable itself is the W8-5 drill's.
 */
const RUNBOOK_PATH = "docs/runbooks/m18-break-glass.md";

const runbook = readRepositoryFile(RUNBOOK_PATH);
const flatRunbook = collapseWhitespace(runbook);

const BEFORE_0055 = generatorOf("before-0055");
const AFTER_0055 = generatorOf("after-0055");

const STOP_WITHOUT_BYPASSRLS =
  /\*\*Stop\*\*\s+if\s+`rolbypassrls`\s+is\s+false/;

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
/** The record's entries, one string each, from its `### <date>: <ticket>` heading to the next. */
function entriesIn(recordText: string): string[] {
  return entriesOf(recordText)
    .split(/^(?=### \d{4}-\d{2}-\d{2}: )/m)
    .filter((entry) => entry.startsWith("### "));
}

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

const CURRENT_FORM_HEADING =
  "#### After `0055`: the current form, for a database whose ledger holds `0055`";
const BEFORE_FORM_HEADING =
  "#### Before `0055`: only for a database whose ledger ends at `0054`";
const CURRENT_RE_ENABLE_HEADING =
  "#### Ledger holds `0055` (the current form): `0054`'s text, then `0055`'s, in one transaction";
const OLD_RE_ENABLE_HEADING =
  "#### Ledger ends at `0054` (the form before `0055`)";

const MIGRATION_0054_FILE =
  "packages/persistence/src/migrations/0054_enable_row_level_security.sql";
const MIGRATION_0055_FILE =
  "packages/persistence/src/migrations/0055_organization_has_no_default.sql";

function nonBlankLines(block: string): string[] {
  return block
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

/** The statements of the one fenced block under a heading, up to the next heading of the same depth or higher. */
function blockStatementsUnder(
  text: string,
  heading: string,
  nextHeading: string,
): string[] {
  const blocks = fencedBlocksOf(textBetween(text, heading, nextHeading));
  if (blocks.length !== 1) {
    throw new Error(
      `${heading} holds ${String(blocks.length)} blocks, expected 1`,
    );
  }
  return nonBlankLines(blocks[0] ?? "");
}

/** The generator forms in the order the runbook shows them: the current form must come first. */
function formsInOrderOf(text: string): string[] {
  return [...text.matchAll(/-- begin break-glass-generator (\S+)/g)].map(
    (match) => match[1] ?? "",
  );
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
      expect(sorted(listed)).toEqual(sorted(M18_TENANT_TABLES));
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

  it("shows the after-0055 form first and marks it current; the before-0055 form is for a ledger that ends at 0054", () => {
    expect(runbook).toContain(CURRENT_FORM_HEADING);
    expect(runbook).toContain(BEFORE_FORM_HEADING);
    expect(formsInOrderOf(runbook)).toEqual(["after-0055", "before-0055"]);
    expect(flatRunbook).toContain(
      "after the merge, the ledger on every M18 database holds `0055`",
    );
    expect(flatRunbook).toContain(
      "This form is for a database that has not yet applied `0055`: its ledger ends at `0054`",
    );
  });

  it("the form-order check bites: swapping the two forms is reported", () => {
    const swapped = runbook
      .replaceAll(
        "break-glass-generator after-0055",
        "break-glass-generator TMP",
      )
      .replaceAll(
        "break-glass-generator before-0055",
        "break-glass-generator after-0055",
      )
      .replaceAll(
        "break-glass-generator TMP",
        "break-glass-generator before-0055",
      );

    expect(formsInOrderOf(swapped)).not.toEqual(["after-0055", "before-0055"]);
  });

  it("says that after the disable the default 2 lets M18 code and pre-M18-era statements both work, on application scoping alone", () => {
    const afterForm = collapseWhitespace(
      textBetween(runbook, CURRENT_FORM_HEADING, "```sql"),
    );

    expect(afterForm).toContain(
      "the default `2` is what lets two kinds of statement both work: M18 code, which names its organization, and pre-M18-era statements, which do not and land in Lemnaria",
    );
    expect(afterForm).toContain("application scoping alone");
  });

  it("leaves the policies in place and never touches the ledger", () => {
    expect(runbook).not.toMatch(/drop policy/i);
    expect(runbook).not.toMatch(/insert into schema_migrations/i);
    expect(flatRunbook).toContain("Policies are **left in place**");
    expect(flatRunbook).toContain("Never insert into `schema_migrations`");
  });

  it("names both migration files by path, so the re-enable has two texts to paste", () => {
    expect(runbook).toContain(MIGRATION_0054_FILE);
    expect(runbook).toContain(MIGRATION_0055_FILE);
  });

  it("re-enables, once the ledger holds 0055, with 0054's text then 0055's in one begin ... commit transaction", () => {
    const current = blockStatementsUnder(
      runbook,
      CURRENT_RE_ENABLE_HEADING,
      OLD_RE_ENABLE_HEADING,
    );

    expect(current).toEqual([
      "begin;",
      "set local application_name = 'break-glass:<ticket>';",
      "-- 0054's file text, unedited",
      "-- 0055's file text, unedited",
      "commit;",
    ]);
    expect(flatRunbook).toContain(
      "Paste `0054`'s text, then `0055`'s, between the same `begin;` and `commit;`",
    );
  });

  it("the current re-enable check bites: a block that drops 0055's text, or reverses the two, is not the current form", () => {
    const withoutZero055 = runbook.replace(
      "-- 0055's file text, unedited\n",
      "",
    );
    const reversed = runbook.replace(
      "-- 0054's file text, unedited\n-- 0055's file text, unedited\n",
      "-- 0055's file text, unedited\n-- 0054's file text, unedited\n",
    );

    for (const sabotaged of [withoutZero055, reversed]) {
      expect(
        blockStatementsUnder(
          sabotaged,
          CURRENT_RE_ENABLE_HEADING,
          OLD_RE_ENABLE_HEADING,
        ),
      ).not.toEqual([
        "begin;",
        "set local application_name = 'break-glass:<ticket>';",
        "-- 0054's file text, unedited",
        "-- 0055's file text, unedited",
        "commit;",
      ]);
    }
  });

  it("keeps the 0054-only re-enable, labelled for a ledger that ends at 0054, as begin, the file text, commit, in one default-search_path session", () => {
    const reEnable = collapseWhitespace(
      textBetween(runbook, "### Re-enable:", "## Break-glass record"),
    );
    const statements = blockStatementsUnder(
      runbook,
      OLD_RE_ENABLE_HEADING,
      "#### Post-checks",
    );

    expect(sqlBlocksHolding("-- 0054's file text, unedited")).toHaveLength(2);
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

  it("gives the identity row that shows whether the owner bypasses row security", () => {
    expect(flatRunbook).toContain("select current_user, r.rolbypassrls,");
  });

  it("(a2) stops when the owner does not bypass row security, before its first SQL block", () => {
    const branchA2 = textBetween(runbook, "### (a2)", "### (a) After");
    const stopSentenceAt = branchA2.search(STOP_WITHOUT_BYPASSRLS);
    const firstSqlBlockAt = branchA2.indexOf("```sql");

    expect(stopSentenceAt).toBeGreaterThanOrEqual(0);
    expect(firstSqlBlockAt).toBeGreaterThanOrEqual(0);
    expect(stopSentenceAt).toBeLessThan(firstSqlBlockAt);
  });

  it("tells the operator to stop, and to run nothing the generator emitted, when it emits a STOP line", () => {
    expect(flatRunbook).toContain(
      "**Stop** if the generator emits any line beginning `STOP:`",
    );
    expect(flatRunbook).toContain(
      "Run nothing it emitted, and tell the owner.",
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

describe("once the ledger holds 0055 the re-enable checks that organization_id has no default again (R1.5, W9-8)", () => {
  const reEnable = textBetween(
    runbook,
    "### Re-enable:",
    LEMNARIA_WINDOW_COUNT_HEADING,
  );
  const noDefaultQuery = collapseWhitespace(
    fencedBlocksOf(reEnable).at(-1) ?? "",
  );

  it("runs the catalogue query of pg_attrdef and expects no rows", () => {
    expect(collapseWhitespace(reEnable)).toContain(
      "When the ledger holds `0055`, also run this read-only post-check. It must return **no rows**: every tenant `organization_id` default is null again, so no column has a default.",
    );
    expect(noDefaultQuery).toBe(
      "select c.relname, pg_get_expr(d.adbin, d.adrelid) as column_default from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where n.nspname = 'public' and c.relkind in ('r', 'p') and a.attname = 'organization_id' and not a.attisdropped and c.relname <> 'organization_domains' and pg_get_expr(d.adbin, d.adrelid) is not null",
    );
  });
});

describe("after the after-0055 form, Lemnaria's row count is taken before the disable and after the re-enable (W9 security SF-1)", () => {
  const countSection = textBetween(
    runbook,
    LEMNARIA_WINDOW_COUNT_HEADING,
    "## Break-glass record",
  );
  const countQuery = collapseWhitespace(
    fencedBlocksOf(countSection).at(-1) ?? "",
  );

  it("says to run the read-only count twice, before the disable and after the re-enable post-checks", () => {
    expect(collapseWhitespace(countSection)).toContain(
      "Run this read-only count as the owner **twice**: just before the disable and again after the re-enable post-checks pass.",
    );
  });

  it("counts organization 2's rows in every public table with an organization_id column except organization_domains", () => {
    expect(countQuery).toContain(
      "format('select count(*) as n from public.%I where organization_id = 2', c.relname)",
    );
    expect(countQuery).toContain(
      "where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relname <> 'organization_domains'",
    );
    expect(countQuery).not.toMatch(/\b(insert|update|delete|alter|drop)\b/i);
  });

  it("records each grown table and its increase, never the rows", () => {
    expect(collapseWhitespace(countSection)).toContain(
      "Name each such table and its increase in the record's reason, never the rows, and tell the owner.",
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
    const [entries = ""] = entriesIn(record);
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

  it("holds the W9-7 drill after 0055 as its second entry, in the template's fields, with its timings", () => {
    const [, entry = ""] = entriesIn(record);
    const secondEntry = collapseWhitespace(entry);

    expect(secondEntry).toMatch(/^### 2026-12-16: W9-7-drill /);
    expect(secondEntry).toContain("- **Ticket:** W9-7-drill");
    expect(secondEntry).toContain("- **Operator:** M18 W9 coordinator session");
    expect(secondEntry).toContain("81 statements in one transaction, 4121 ms");
    expect(secondEntry).toContain(
      "all 27 tenant `organization_id` columns had the default `2`",
    );
    expect(secondEntry).toContain(
      "the text of `0054` then the text of `0055` in one transaction, 293 ms",
    );
    expect(secondEntry).toContain("the defaults post-check returned 0 rows");
    expect(secondEntry).toContain("ecaac46d0cfbc920");
    expect(
      [...entry.matchAll(/^- \*\*(.+?):\*\*/gm)].map((match) => match[1]),
    ).toEqual(RECORD_ENTRY_FIELDS);
  });

  it("splits the record into exactly its dated entries, so each one's fields are checked alone", () => {
    expect(entriesIn(record).map((entry) => entry.split("\n")[0])).toEqual([
      "### 2026-12-15: W8b-16-drill",
      "### 2026-12-16: W9-7-drill",
    ]);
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

const LATER_TABLES_BY_FILE = [
  ["0057", "organization_settings"],
  ["0061", "daily_allowance_usage"],
  ["0062", "account_premium_passes"],
  ["0064", "credit_ledger_entries"],
  ["0065", "credit_balances"],
  ["0066", "payment_intents"],
  ["0067", "provider_events"],
] as const;
const LATER_FILES_DIRECTORY = "packages/persistence/src/migrations";
const REPOSITORY_ROOT = new URL("../../../", import.meta.url);

/** Every table a migration after `0054` forces, read from the files themselves and not from a list a test wrote. */
function tablesForcedAfter0054(): string[] {
  return readdirSync(new URL(LATER_FILES_DIRECTORY, REPOSITORY_ROOT))
    .filter((name) => /^00(5[5-9]|[6-9]\d)_.*\.sql$/.test(name))
    .flatMap((name) =>
      [
        ...readRepositoryFile(`${LATER_FILES_DIRECTORY}/${name}`).matchAll(
          /^alter table (\w+) force row level security;$/gm,
        ),
      ].map((match) => match[1] ?? ""),
    );
}

/** The names in the generator's `expected_later` list. */
function expectedLaterOf(generator: string): string[] {
  const list =
    /expected_later\(table_name\) as \(\s*values([\s\S]*?)\)\s*,\s*actual/.exec(
      generator,
    )?.[1];
  if (list === undefined) throw new Error("no expected_later list");
  return [...list.matchAll(/\(\s*'([^']+)'\s*\)/g)].map((m) => m[1] ?? "");
}

describe("the later tables: what the generator expects, and the one transaction that restores each (M21 W3, M22 W2-B)", () => {
  const section = textBetween(
    runbook,
    "#### The later tables, when the ledger holds their files",
    CURRENT_RE_ENABLE_HEADING,
  );

  it("lists in expected_later, in both forms, exactly the tables the migrations after 0054 force", () => {
    expect(sorted(tablesForcedAfter0054())).toEqual(
      sorted(LATER_TABLES_BY_FILE.map(([, table]) => table)),
    );
    for (const generator of [BEFORE_0055, AFTER_0055]) {
      expect(sorted(expectedLaterOf(generator))).toEqual(
        sorted(tablesForcedAfter0054()),
      );
    }
  });

  it("gives each later file its own begin ... commit block and its own one-row post-check, in the order of the files", () => {
    const blocks = fencedBlocksOf(section).map((block) => nonBlankLines(block));

    expect(blocks).toHaveLength(LATER_TABLES_BY_FILE.length * 2);
    LATER_TABLES_BY_FILE.forEach(([file, table], index) => {
      expect(blocks[index * 2]).toEqual([
        "begin;",
        "set local application_name = 'break-glass:<ticket>';",
        `-- ${file}'s file text, unedited`,
        "commit;",
      ]);
      expect(blocks[index * 2 + 1]?.join(" ")).toContain(
        `c.relname = '${table}'`,
      );
    });
    expect(section.indexOf("`0057`")).toBeLessThan(section.indexOf("`0061`"));
    expect(section.indexOf("`0061`")).toBeLessThan(section.indexOf("`0062`"));
    expect(section.indexOf("`0062`")).toBeLessThan(section.indexOf("`0064`"));
    expect(section.indexOf("`0064`")).toBeLessThan(section.indexOf("`0065`"));
    expect(section.indexOf("`0065`")).toBeLessThan(section.indexOf("`0066`"));
    expect(section.indexOf("`0066`")).toBeLessThan(section.indexOf("`0067`"));
  });

  it("names each later file by path, and never runs one the ledger does not hold", () => {
    for (const [file] of LATER_TABLES_BY_FILE) {
      expect(section).toMatch(
        new RegExp(`${LATER_FILES_DIRECTORY}/${file}_[a-z_]+\\.sql`),
      );
    }
    expect(collapseWhitespace(section)).toContain(
      "**Never run a file the ledger does not hold.**",
    );
  });

  it("says a file that raises leaves its own table open and no other, and that the others are still run", () => {
    expect(collapseWhitespace(section)).toContain(
      "row security is then still off on its table only",
    );
    expect(collapseWhitespace(section)).toContain(
      "Run the remaining files anyway",
    );
  });

  it("says how the generator behaves at ledger 60, 62 and 64 to 67", () => {
    const generatorSection = collapseWhitespace(
      textBetween(
        runbook,
        "**At each ledger level**",
        "**Stop** if the generator emits",
      ),
    );

    expect(generatorSection).toContain(
      "| 57 to 60 (M23 without M21), after-`0055` form | `organization_settings` | 28 | 83 |",
    );
    expect(generatorSection).toContain(
      "| 62 (M21 applied), after-`0055` form | all three | 30 | 87 |",
    );
    expect(generatorSection).toContain(
      "| 54, before-`0055` form | none | 27 | 54 |",
    );
    expect(generatorSection).toContain(
      "| 64 (a failed apply of `0065`), after-`0055` form | and `credit_ledger_entries` | 31 | 89 |",
    );
    expect(generatorSection).toContain(
      "| 65 (a failed apply of `0066`), after-`0055` form | and `credit_balances` | 32 | 91 |",
    );
    expect(generatorSection).toContain(
      "| 66 (a failed apply of `0067`), after-`0055` form | and `payment_intents` | 33 | 93 |",
    );
    expect(generatorSection).toContain(
      "| 67 or later (M22 W2-D applied), after-`0055` form | all seven | 34 | 95 |",
    );
  });
});

describe("what no runbook may hold", () => {
  it("holds no URL or connection string", () => {
    expect(runbook).not.toContain("://");
  });
});
