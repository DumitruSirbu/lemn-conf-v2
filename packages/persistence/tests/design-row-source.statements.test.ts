import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createNeonDesignRowSource } from "../src/design-row-source.js";
import { designPageStatement } from "../src/design-row-statements.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  answerQueryWith,
  failQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import { statementsBuiltUnder } from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";
import { readOrganizationRule } from "./support/statement-organization-rule.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * What the scheduled backup reads out of `designs`, as the text that leaves for the database, with no database. A
 * restore can only bring back what was exported, so the column list is the contract: the access-control marks of `0015`
 * and `0016` are in it (a restore without them reopens every kitchen a client hid or deleted), and so are `account_id`
 * and `name` (owner ruling O21, 2026-10-20, reversing ADR 0172 D10: a full-loss restore without them brings every
 * claimed kitchen back unclaimed and unnamed). So is `organization_id` (M18 W4a R10), as text, so a file says whose
 * rows it holds.
 */
const RESTORED_COLUMNS = [
  "id",
  "organization_id",
  "schema_version",
  "document",
  "created_at",
  "updated_at",
  "write_token_hash",
  "visitor_hash",
  "sent_at",
  "hidden_by_client_at",
  "deleted_by_client_at",
  "account_id",
  "name",
];
/** The runbook's restore names `organization_id` itself, bound from the operator's argument (M18 W7 D4), so the list
 *  the backup exports and the list the restore inserts are one. */
const EXPORTED_COLUMNS = RESTORED_COLUMNS;
const COLUMNS_ADDED_BY_LOT_2 = [
  "sent_at",
  "hidden_by_client_at",
  "deleted_by_client_at",
];
const COLUMNS_KEPT_BY_COALESCE_ON_RE_RUN = [...COLUMNS_ADDED_BY_LOT_2, "name"];
const COLUMNS_ADDED_BY_O21 = ["account_id", "name"];
const A_COLUMN_THAT_STAYS_OUT = "revision";
const PAGE_SIZE = 7;
const AFTER_ID = "an-id-from-the-previous-page";
/** An id no other value of a statement can equal, so a predicate bound to some other parameter cannot pass for it. */
const ORGANIZATION = parseOrganizationId(73_151);
const ANOTHER_ORGANIZATION = parseOrganizationId(73_152);
const RUNBOOK = join(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "docs",
  "runbooks",
  "design-db-restore.md",
);

function normalised(statement: RecordedStatement): string {
  return statement.text.replace(/\s+/g, " ").trim().toLowerCase();
}

/** The name each selected column goes out under: its `as` alias, else the column without its table alias. */
function exportedColumnsOf(statement: RecordedStatement): string[] {
  const text = normalised(statement);
  const listed = text.slice("select ".length, text.indexOf(" from designs"));
  return listed
    .split(",")
    .map((column) => column.trim())
    .map((column) => column.split(" as ").at(-1) ?? column)
    .map((column) => column.replace(/^d\./, ""));
}

async function pageStatementOf(
  organization: typeof ORGANIZATION,
  query: { afterId?: string; pageSize: number },
): Promise<RecordedStatement> {
  const [statement] = await statementsBuiltUnder(organization, (scope) => [
    designPageStatement(scope, query),
  ]);
  if (statement === undefined) throw new Error("the builder made no statement");
  return statement;
}

const firstPageStatement = () =>
  pageStatementOf(ORGANIZATION, { pageSize: PAGE_SIZE });
const laterPageStatement = () =>
  pageStatementOf(ORGANIZATION, { afterId: AFTER_ID, pageSize: PAGE_SIZE });

async function bothPageStatements(): Promise<RecordedStatement[]> {
  return [await firstPageStatement(), await laterPageStatement()];
}

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

describe("the backup row source's statements", () => {
  it("selects exactly the backup columns, on the first page and on every later page", async () => {
    for (const statement of await bothPageStatements()) {
      expect(exportedColumnsOf(statement)).toEqual(EXPORTED_COLUMNS);
    }
  });

  it("selects the organization as text, so the file says whose rows it holds", async () => {
    for (const statement of await bothPageStatements()) {
      expect(normalised(statement)).toContain(
        "d.organization_id::text as organization_id",
      );
    }
  });

  it("adds sent_at, hidden_by_client_at and deleted_by_client_at, so a restore does not reopen a hidden or deleted kitchen", async () => {
    for (const statement of await bothPageStatements()) {
      const columns = exportedColumnsOf(statement);
      for (const column of COLUMNS_ADDED_BY_LOT_2)
        expect(columns).toContain(column);
    }
  });

  it("adds account_id and name, so a full-loss restore does not bring every claimed kitchen back unclaimed and unnamed", async () => {
    for (const statement of await bothPageStatements()) {
      const columns = exportedColumnsOf(statement);
      for (const column of COLUMNS_ADDED_BY_O21)
        expect(columns).toContain(column);
    }
  });

  it("selects no column the export does not name, revision for one", async () => {
    for (const statement of await bothPageStatements()) {
      const words = new Set(normalised(statement).match(/[a-z_][a-z0-9_]*/g));
      expect(words.has(A_COLUMN_THAT_STAYS_OUT)).toBe(false);
    }
  });

  it("names its columns: no star, and no call but the organization's text cast", async () => {
    for (const statement of await bothPageStatements()) {
      expect(statement.text).not.toContain("*");
      expect(normalised(statement)).not.toMatch(/\w\(/);
    }
  });

  it("reads every row of the organization, hidden, deleted and unclaimed ones included: no predicate on a mark, no account, no sent state", async () => {
    for (const statement of await bothPageStatements()) {
      const text = normalised(statement);
      const [, predicate = ""] = /\bwhere\b(.*)\border by\b/.exec(text) ?? [];
      expect(text).not.toMatch(/\bis (?:not )?null\b/);
      expect(predicate.replace(/\s+/g, " ").trim()).toMatch(
        /^d\.organization_id = \?::bigint(?: and d\.id > \?)?$/,
      );
    }
  });

  it("pages by keyset on id within the organization: the first page has no lower bound, a later one starts after the last id", async () => {
    const first = await firstPageStatement();
    const later = await laterPageStatement();

    expect(normalised(first)).toMatch(
      / from designs d where d\.organization_id = \?::bigint order by d\.id limit \?$/,
    );
    expect(first.values).toEqual([ORGANIZATION, PAGE_SIZE]);
    expect(normalised(later)).toMatch(
      / from designs d where d\.organization_id = \?::bigint and d\.id > \? order by d\.id limit \?$/,
    );
    expect(later.values).toEqual([ORGANIZATION, AFTER_ID, PAGE_SIZE]);
  });

  it("reads only the designs table", async () => {
    for (const statement of await bothPageStatements()) {
      expect(normalised(statement).match(/\b(?:from|join) ([a-z_]+)/g)).toEqual(
        ["from designs"],
      );
    }
  });

  it("binds the executor's id and no other, whichever organization the executor is", async () => {
    const statement = await pageStatementOf(ANOTHER_ORGANIZATION, {
      afterId: AFTER_ID,
      pageSize: PAGE_SIZE,
    });

    expect(statement.values).toEqual([
      ANOTHER_ORGANIZATION,
      AFTER_ID,
      PAGE_SIZE,
    ]);
  });
});

/** A-2 (M18 W4a plan, section 6): the statement rule at text level for the one table the export reads. */
describe("the row source's statements against the statement rule", () => {
  it("names the organization on the one reference to designs, on every page", async () => {
    for (const statement of await bothPageStatements()) {
      expect(
        readOrganizationRule(statement, ORGANIZATION, ["designs"]),
      ).toEqual({ referenceCount: 1, violations: [] });
    }
  });

  it("is red for a page that drops its organization predicate (a planted builder, not production code)", async () => {
    const [dropped] = await statementsBuiltUnder(ORGANIZATION, (scope) => [
      scope.sql`select d.id from designs d where d.id > ${AFTER_ID} order by d.id limit ${PAGE_SIZE}`,
    ]);
    if (dropped === undefined) throw new Error("the builder made no statement");

    const reading = readOrganizationRule(dropped, ORGANIZATION, ["designs"]);

    expect(reading.referenceCount).toBe(1);
    expect(reading.violations).toHaveLength(1);
  });

  it("is red for a predicate bound to another organization's id", async () => {
    const [other] = await statementsBuiltUnder(ORGANIZATION, (scope) => [
      scope.sql`select d.id from designs d where d.organization_id = ${ANOTHER_ORGANIZATION}::bigint`,
    ]);
    if (other === undefined) throw new Error("the builder made no statement");

    expect(
      readOrganizationRule(other, ORGANIZATION, ["designs"]).violations,
    ).toHaveLength(1);
  });
});

describe("the row source over the executor", () => {
  function aSource() {
    return createNeonDesignRowSource(
      openScopedExecutor(ORGANIZATION, WELL_FORMED_UNREACHABLE_VALUE),
    );
  }

  it("sends the statement its statements module builds, after the executor's context statement", async () => {
    answerQueryWith([]);
    const built = await laterPageStatement();

    await aSource().fetchDesignPage({ afterId: AFTER_ID, pageSize: PAGE_SIZE });

    const [context, sent, ...rest] =
      queryDriver.transactions[0]?.statements ?? [];
    expect(queryDriver.transactions).toHaveLength(1);
    expect(context?.values).toEqual([ORGANIZATION]);
    expect(rest).toEqual([]);
    expect(sent?.text).toBe(built.text);
    expect(sent?.values).toEqual(built.values);
  });

  it("repeats a page after a transient failure: a page is a read", async () => {
    failQueryWith(new SyntaxError("Unexpected end of JSON input"));
    answerQueryWith([]);

    await aSource().fetchDesignPage({ pageSize: PAGE_SIZE });

    expect(queryDriver.transactions).toHaveLength(2);
  });

  it("hands the rows back as the database gave them, nulls included", async () => {
    const row = {
      id: "a",
      organization_id: "3",
      schema_version: 5,
      document: { any: "thing" },
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-02T00:00:00.000Z",
      write_token_hash: null,
      visitor_hash: null,
      sent_at: "2026-01-03T00:00:00.000Z",
      hidden_by_client_at: null,
      deleted_by_client_at: null,
      account_id: null,
      name: null,
    };
    answerQueryWith([row]);

    const page = await aSource().fetchDesignPage({ pageSize: 1 });

    expect(page).toEqual([row]);
    expect(Object.keys(page[0] ?? {})).toEqual(EXPORTED_COLUMNS);
  });
});

/** What is wrong with the restore statement in a copy of the runbook: empty when it restores what the backup exports. */
function problemsInRestoreOf(markdown: string): string[] {
  const restore = /insert into designs \(([^)]*)\)([\s\S]*?)`;/.exec(markdown);
  if (restore === null) return ["no restore statement found"];
  const inserted = (restore[1] ?? "").split(",").map((column) => column.trim());
  const conflictClause = restore[2] ?? "";
  return [
    ...RESTORED_COLUMNS.filter((column) => !inserted.includes(column)).map(
      (column) => `does not insert ${column}`,
    ),
    ...inserted
      .filter((column) => !RESTORED_COLUMNS.includes(column))
      .map((column) => `inserts ${column}, which is not exported`),
    ...COLUMNS_KEPT_BY_COALESCE_ON_RE_RUN.filter(
      (column) =>
        !conflictClause.includes(
          `${column} = coalesce(designs.${column}, excluded.${column})`,
        ),
    ).map((column) => `a re-run can overwrite ${column}`),
    ...(/\baccount_id\s*=/.test(conflictClause)
      ? ["a re-run can move or grant a claim"]
      : []),
    ...["write_token_hash", "visitor_hash"]
      .filter(
        (column) => !conflictClause.includes(`${column} = excluded.${column}`),
      )
      .map((column) => `a re-run does not restore ${column}`),
    ...problemsInOrganizationOf(conflictClause),
    ...(markdown.includes("if (written.length === 0) throw new Error")
      ? []
      : ["a row the guard left unwritten is not counted as skipped"]),
  ];
}

/** What is wrong with how the restore statement names the organization (M18 W7 D4): it binds the operator's argument,
 *  never the line's own field and never a column default, and a re-run can neither move a row between organizations nor
 *  overwrite one that another organization holds under the same id. */
function problemsInOrganizationOf(afterTheColumns: string): string[] {
  const [insertValues = "", conflict = ""] =
    afterTheColumns.split(/\bon conflict\b/);
  const [assignments = ""] = conflict.split(/\bwhere\b/);
  return [
    ...(insertValues.includes("values (${organization}::bigint, ")
      ? []
      : ["organization_id is not bound from the organization argument"]),
    ...(/\borganization_id\s*=/.test(assignments)
      ? ["a re-run can move a row between organizations"]
      : []),
    ...(conflict.includes(
      "where designs.organization_id = excluded.organization_id",
    )
      ? []
      : ["a re-run can overwrite another organization's row"]),
    ...(/\breturning id\b/.test(conflict)
      ? []
      : ["a row left unwritten by the guard is counted as restored"]),
  ];
}

describe("the restore runbook restores every column the backup exports", () => {
  const runbook = readFileSync(RUNBOOK, "utf8");

  it("inserts every backup column and nothing else, and keeps a mark already set on a re-run", () => {
    expect(problemsInRestoreOf(runbook)).toEqual([]);
  });

  describe("and the check can fail", () => {
    it("when a mark is not inserted", () => {
      expect(
        problemsInRestoreOf(
          runbook.replace(
            "sent_at, hidden_by_client_at, deleted_by_client_at,",
            "hidden_by_client_at, deleted_by_client_at,",
          ),
        ),
      ).toContain("does not insert sent_at");
    });

    it("when a re-run overwrites a mark with the dump's value", () => {
      expect(
        problemsInRestoreOf(
          runbook.replace(
            "hidden_by_client_at = coalesce(designs.hidden_by_client_at, excluded.hidden_by_client_at)",
            "hidden_by_client_at = excluded.hidden_by_client_at",
          ),
        ),
      ).toEqual(["a re-run can overwrite hidden_by_client_at"]);
    });

    it("when the restore inserts a column the backup does not export", () => {
      expect(
        problemsInRestoreOf(
          runbook.replace(
            "account_id, name)\n",
            "account_id, name, revision)\n",
          ),
        ),
      ).toContain("inserts revision, which is not exported");
    });

    it("when account_id or name is not inserted", () => {
      const problems = problemsInRestoreOf(
        runbook.replace("account_id, name)\n", "deleted_by_client_at)\n"),
      );

      expect(problems).toContain("does not insert account_id");
      expect(problems).toContain("does not insert name");
    });

    it("when a re-run overwrites the live name with the dump's", () => {
      expect(
        problemsInRestoreOf(
          runbook.replace(
            "name = coalesce(designs.name, excluded.name)",
            "name = excluded.name",
          ),
        ),
      ).toEqual(["a re-run can overwrite name"]);
    });

    it("when the organization is taken from the line instead of the operator's argument", () => {
      expect(
        problemsInRestoreOf(
          runbook.replace(
            "values (${organization}::bigint, ",
            "values (${row.organization_id}::bigint, ",
          ),
        ),
      ).toEqual([
        "organization_id is not bound from the organization argument",
      ]);
    });

    it("when the restore does not insert organization_id and leaves it to a default", () => {
      const problems = problemsInRestoreOf(
        runbook.replace(
          "insert into designs (organization_id, id,",
          "insert into designs (id,",
        ),
      );

      expect(problems).toContain("does not insert organization_id");
    });

    it("when a re-run moves a row to the organization of the dump", () => {
      expect(
        problemsInRestoreOf(
          runbook.replace(
            "name = coalesce(designs.name, excluded.name)\n",
            "name = coalesce(designs.name, excluded.name),\n              organization_id = excluded.organization_id\n",
          ),
        ),
      ).toEqual(["a re-run can move a row between organizations"]);
    });

    it("when a re-run overwrites a row another organization holds under the same id", () => {
      expect(
        problemsInRestoreOf(
          runbook.replace(
            "          where designs.organization_id = excluded.organization_id\n",
            "",
          ),
        ),
      ).toEqual(["a re-run can overwrite another organization's row"]);
    });

    it("when a row the guard left unwritten is counted as restored", () => {
      expect(
        problemsInRestoreOf(runbook.replace("        returning id\n", "")),
      ).toEqual(["a row left unwritten by the guard is counted as restored"]);
    });

    it("when a row the guard left unwritten is not counted as skipped", () => {
      expect(
        problemsInRestoreOf(
          runbook.replace(
            "if (written.length === 0) throw",
            "if (written.length < 0) throw",
          ),
        ),
      ).toEqual(["a row the guard left unwritten is not counted as skipped"]);
    });

    it("when a re-run moves a claim to the dump's account", () => {
      expect(
        problemsInRestoreOf(
          runbook.replace(
            "name = coalesce(designs.name, excluded.name)",
            "name = coalesce(designs.name, excluded.name),\n              account_id = excluded.account_id",
          ),
        ),
      ).toEqual(["a re-run can move or grant a claim"]);
    });
  });
});
