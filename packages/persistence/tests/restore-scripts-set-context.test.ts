import { CURRENT_SCHEMA_VERSION } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { recordingNeon } from "./support/recording-neon.js";
import type { RecordedStatement, Reply } from "./support/recording-neon.js";
import { readRestoreRunbook } from "./support/runbook-file-refusal.js";
import {
  blockStartingAt,
  declarationsOf,
  evaluatedIn,
  scriptTextOf,
} from "./support/runbook-script-code.js";
import type { RunbookScript } from "./support/runbook-script-code.js";

/**
 * M18 W8b (D11, W8b-19, W8b-20). The restore scripts of `docs/runbooks/design-db-restore.md` are text an operator runs,
 * and an owner-run round trip passes whether or not they set the row-level-security context, because the owner bypasses
 * the policy. So the proof is the shape of what they send: each tenant statement goes out as element 1 of a
 * `sql.transaction([...])` whose element 0 is `select set_config('app.org_id', <organization>, true)`. A `set_config`
 * awaited on its own is its own HTTP transaction and scopes nothing (ADR 0197, W0 note, S0.2), so it counts as a
 * failure here. The functions are taken out of the markdown and evaluated as written, against a driver that records.
 */
const ORGANIZATION = "17";
const CONTEXT_TEXT = "select set_config('app.org_id', ?::text, true)";
const DESIGNS_SCRIPT: RunbookScript = "restore-designs-from-backup.mts";
const PRESETS_SCRIPT: RunbookScript = "restore-presets-from-backup.mts";

/** What is wrong with how a restore function sent its statements; empty when each ran behind the context. */
function contextProblemsOf(
  driver: { transactions: RecordedStatement[][]; bare: RecordedStatement[] },
  tenantStatementStarts: readonly string[],
): string[] {
  const problems: string[] = driver.bare.map(
    ({ text }) => `a statement went out on its own: ${firstWordsOf(text)}`,
  );
  if (driver.transactions.length !== tenantStatementStarts.length) {
    problems.push(
      `${String(driver.transactions.length)} transactions, ${String(tenantStatementStarts.length)} expected`,
    );
  }
  for (const [index, statements] of driver.transactions.entries()) {
    const [context, tenant] = statements;
    if (statements.length !== 2)
      problems.push(
        `transaction ${String(index)} does not hold exactly two statements`,
      );
    if (context?.text !== CONTEXT_TEXT) {
      problems.push(
        `transaction ${String(index)} does not start with the context statement`,
      );
    }
    if (JSON.stringify(context?.values) !== JSON.stringify([ORGANIZATION])) {
      problems.push(
        `transaction ${String(index)} does not bind the organization argument`,
      );
    }
    if (!normalised(tenant).startsWith(tenantStatementStarts[index] ?? "")) {
      problems.push(
        `transaction ${String(index)} does not hold the tenant statement as element 1`,
      );
    }
  }
  return problems;
}

/** Fails with the problems named, so that a red run says which part of the shape is wrong. */
function expectNoContextProblems(
  driver: { transactions: RecordedStatement[][]; bare: RecordedStatement[] },
  tenantStatementStarts: readonly string[],
): void {
  expect(contextProblemsOf(driver, tenantStatementStarts).join("; ")).toBe("");
}

function normalised(statement: RecordedStatement | undefined): string {
  return (statement?.text ?? "").replace(/\s+/g, " ").trim();
}

function firstWordsOf(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, 40);
}

const CONTEXT_ELEMENT =
  /sql`select set_config\('app\.org_id', \$\{organization\}::text, true\)`/;

/** A planted copy in which the context is awaited on its own before the transaction, as it was never meant to be. */
function withSeparateContextCall(script: string): string {
  return script.replace(
    /const \[, (\w+)\] = await sql\.transaction\(\[\n( *)(sql`select set_config\([^`]*\)`),\n/g,
    (_match, name: string, indent: string, context: string) =>
      `await ${context};\n${indent}const [${name}] = await sql.transaction([\n`,
  );
}

/** A planted copy whose context is not a transaction-local one. */
function withSessionContext(script: string): string {
  return script.replaceAll("::text, true)", "::text, false)");
}

/** A planted copy whose context comes after the tenant statement instead of before it. */
function withContextLast(script: string): string {
  return script.replace(
    /(sql`select set_config\([^`]*\)`),\n( *)(\w+),\n/g,
    (_match, context: string, indent: string, tenant: string) =>
      `${tenant},\n${indent}${context},\n`,
  );
}

type InsertDesign = (
  row: Record<string, unknown>,
  design: unknown,
) => Promise<void>;

function insertDesignOf(script: string, replies: readonly Reply[]) {
  const driver = recordingNeon(replies);
  const source = `function build(sql, organization) { ${blockStartingAt(script, "async function insertDesign(")}\nreturn insertDesign; }`;
  const build = evaluatedIn(source, "build", { CURRENT_SCHEMA_VERSION }) as (
    sql: unknown,
    organization: string,
  ) => InsertDesign;
  return { insertDesign: build(driver.sql, ORGANIZATION), driver };
}

type InsertPreset = (row: Record<string, unknown>) => Promise<boolean>;

function insertPresetOf(script: string, replies: readonly Reply[]) {
  const driver = recordingNeon(replies);
  const source = [
    blockStartingAt(script, "class PresetOfAnotherOrganizationError"),
    `function build(sql, organization) { ${blockStartingAt(script, "async function insertPreset(")}\nreturn insertPreset; }`,
  ].join("\n");
  const build = evaluatedIn(source, "build") as (
    sql: unknown,
    organization: string,
  ) => InsertPreset;
  return { insertPreset: build(driver.sql, ORGANIZATION), driver };
}

const A_DESIGN_LINE = {
  id: "design-1",
  schema_version: 3,
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-02T00:00:00.000Z",
};

const A_PRESET_LINE = {
  id: "preset-1",
  shape: "L",
  wall_a_mm: 3000,
  wall_b_mm: 2000,
  wall_c_mm: null,
  height_mm: 2400,
  schema_version: 3,
  design_document: { a: 1 },
  typed_name: null,
  thumbnail_hex: "00ff",
  thumbnail_type: "image/png",
  status: "hidden",
  created_at: "2026-12-01T00:00:00.000Z",
};

const INSERT_DESIGN_START = "insert into designs";
const INSERT_PRESET_START = "insert into presets";
const HOLDER_LOOKUP_START =
  "select organization_id::text as organization_id from presets";

const runbook = readRestoreRunbook();
const designsScript = scriptTextOf(runbook, DESIGNS_SCRIPT);
const presetsScript = scriptTextOf(runbook, PRESETS_SCRIPT);

describe.each([
  ["designs", designsScript],
  ["presets", presetsScript],
] as const)("the %s restore script's text", (_name, script) => {
  it("awaits no statement on its own: every tenant statement is part of a transaction array", () => {
    expect(script).not.toMatch(/await sql`/);
    expect(script).not.toMatch(/await sql\(/);
  });

  it("opens every transaction array with the context statement", () => {
    const transactions = script.match(/sql\.transaction\(\[/g) ?? [];
    const opening = new RegExp(
      `sql\\.transaction\\(\\[\\n *${CONTEXT_ELEMENT.source},\\n`,
      "g",
    );

    expect(transactions.length).toBeGreaterThan(0);
    expect(script.match(opening) ?? []).toHaveLength(transactions.length);
  });
});

describe("the schema version the designs restore stamps (ADR 0013, 2026-12-23)", () => {
  it("is imported from the domain, with no number of the script's own", () => {
    expect(designsScript).toMatch(
      /^import \{[^}]*\bCURRENT_SCHEMA_VERSION\b[^}]*\} from "@lemnaria\/configurator-domain";$/m,
    );
    expect(runbook).not.toMatch(/CURRENT_SCHEMA_VERSION\s*=/);
  });

  it("is the version the row is written with, whatever version the backup line carries", async () => {
    const { insertDesign, driver } = insertDesignOf(designsScript, [
      [{ id: "design-1" }],
    ]);

    await insertDesign({ ...A_DESIGN_LINE, schema_version: 2 }, {});

    expect(driver.transactions[0]?.[1]?.values.slice(0, 3)).toEqual([
      ORGANIZATION,
      "design-1",
      CURRENT_SCHEMA_VERSION,
    ]);
  });
});

describe("the designs restore's insertDesign, run as written (W8b-19)", () => {
  it("sends the insert as element 1 of a transaction whose element 0 sets the organization argument's context", async () => {
    const { insertDesign, driver } = insertDesignOf(designsScript, [
      [{ id: "design-1" }],
    ]);

    await insertDesign(A_DESIGN_LINE, { design: true });

    expectNoContextProblems(driver, [INSERT_DESIGN_START]);
    expect(driver.transactions[0]?.[1]?.values[0]).toBe(ORGANIZATION);
  });

  it("still sets the context for a row another organization holds, which the insert writes nothing for", async () => {
    const { insertDesign, driver } = insertDesignOf(designsScript, [[]]);

    await expect(insertDesign(A_DESIGN_LINE, {})).rejects.toThrow(
      "the id already belongs to another organization in the target",
    );

    expectNoContextProblems(driver, [INSERT_DESIGN_START]);
  });

  it.each([
    [
      "a context awaited on its own",
      withSeparateContextCall,
      "went out on its own",
    ],
    [
      "a session-wide context",
      withSessionContext,
      "does not start with the context statement",
    ],
    [
      "the context after the insert",
      withContextLast,
      "does not start with the context statement",
    ],
  ] as const)(
    "is red for a planted copy with %s",
    async (_name, plant, problem) => {
      const planted = plant(designsScript);
      expect(planted).not.toBe(designsScript);
      const { insertDesign, driver } = insertDesignOf(planted, [
        [{ id: "design-1" }],
      ]);

      await insertDesign(A_DESIGN_LINE, {});

      expect(
        contextProblemsOf(driver, [INSERT_DESIGN_START]).join("\n"),
      ).toContain(problem);
    },
  );
});

describe("the presets restore's insertPreset, run as written (W8b-19)", () => {
  it("sends the insert behind the context, in the same transaction, for a row that is new", async () => {
    const { insertPreset, driver } = insertPresetOf(presetsScript, [
      [{ id: "preset-1" }],
    ]);

    await expect(insertPreset(A_PRESET_LINE)).resolves.toBe(true);

    expectNoContextProblems(driver, [INSERT_PRESET_START]);
  });

  it("sends the holder lookup behind the context too, in a transaction of its own", async () => {
    const { insertPreset, driver } = insertPresetOf(presetsScript, [
      [],
      [{ organization_id: ORGANIZATION }],
    ]);

    await expect(insertPreset(A_PRESET_LINE)).resolves.toBe(false);

    expectNoContextProblems(driver, [INSERT_PRESET_START, HOLDER_LOOKUP_START]);
    expect(driver.transactions[1]?.[1]?.values).toEqual(["preset-1"]);
  });

  it("still refuses an id another organization holds, and sets the context before it asks who holds it", async () => {
    const { insertPreset, driver } = insertPresetOf(presetsScript, [[], []]);

    await expect(insertPreset(A_PRESET_LINE)).rejects.toMatchObject({
      name: "PresetOfAnotherOrganizationError",
    });

    expectNoContextProblems(driver, [INSERT_PRESET_START, HOLDER_LOOKUP_START]);
  });

  it.each([
    [
      "a context awaited on its own",
      withSeparateContextCall,
      "went out on its own",
    ],
    [
      "a session-wide context",
      withSessionContext,
      "does not start with the context statement",
    ],
    [
      "the context after the statement",
      withContextLast,
      "does not start with the context statement",
    ],
  ] as const)(
    "is red for a planted copy with %s",
    async (_name, plant, problem) => {
      const planted = plant(presetsScript);
      expect(planted).not.toBe(presetsScript);
      const { insertPreset, driver } = insertPresetOf(planted, [
        [{ id: "preset-1" }],
      ]);

      await insertPreset(A_PRESET_LINE);

      expect(
        contextProblemsOf(driver, [INSERT_PRESET_START]).join("\n"),
      ).toContain(problem);
    },
  );
});

describe("the counts script's identity check, run as written (W8b-20)", () => {
  const countsScript = scriptTextOf(runbook, "drill-counts.mts");

  interface Identity {
    role_name: string;
    bypasses_row_security: boolean;
    tables_with_row_security: number;
  }

  type PrintResults = (
    sql: { query(statement: string): Promise<unknown> },
    mode: string,
  ) => Promise<void>;

  function printResultsOf(script: string, identity: Identity | undefined) {
    const sent: string[] = [];
    const printed: unknown[] = [];
    const sql = {
      query: (statement: string) => {
        sent.push(statement);
        const isIdentity = statement.includes("current_user");
        return Promise.resolve(
          isIdentity
            ? identity === undefined
              ? []
              : [identity]
            : [{ answer: 1 }],
        );
      },
    };
    const evaluated = evaluatedIn(
      declarationsOf(script),
      "({ printResultsOf, DrillRefusal })",
      {
        console: { table: (rows: unknown) => printed.push(rows) },
      },
    ) as {
      printResultsOf: PrintResults;
      DrillRefusal: new () => Error;
    };
    return { ...evaluated, sql, sent, printed };
  }

  const BOUND = {
    role_name: "app",
    bypasses_row_security: false,
    tables_with_row_security: 27,
  };
  const BYPASSING = {
    role_name: "owner",
    bypasses_row_security: true,
    tables_with_row_security: 27,
  };
  const BEFORE_ROW_SECURITY = {
    role_name: "app",
    bypasses_row_security: false,
    tables_with_row_security: 0,
  };
  const COUNTING_MODES = ["counts", "presets-counts"] as const;

  it.each(COUNTING_MODES)(
    "refuses %s for a role that does not bypass row security, and runs no count",
    async (mode) => {
      const {
        printResultsOf: run,
        DrillRefusal,
        sql,
        sent,
        printed,
      } = printResultsOf(countsScript, BOUND);

      const failure: unknown = await run(sql, mode).catch(
        (error: unknown) => error,
      );

      expect(failure).toBeInstanceOf(DrillRefusal);
      expect((failure as Error).message).toContain(
        "does not bypass row security",
      );
      expect(sent).toHaveLength(1);
      expect(sent[0]).toContain("rolbypassrls");
      expect(printed).toEqual([[BOUND]]);
    },
  );

  it.each(COUNTING_MODES)(
    "prints the identity and then both counts of %s for a role that bypasses",
    async (mode) => {
      const {
        printResultsOf: run,
        sql,
        sent,
        printed,
      } = printResultsOf(countsScript, BYPASSING);

      await run(sql, mode);

      expect(sent).toHaveLength(3);
      expect(printed).toEqual([[BYPASSING], [{ answer: 1 }], [{ answer: 1 }]]);
    },
  );

  it("counts for a role that does not bypass when no table has row security yet", async () => {
    const {
      printResultsOf: run,
      sql,
      sent,
    } = printResultsOf(countsScript, BEFORE_ROW_SECURITY);

    await run(sql, "counts");

    expect(sent).toHaveLength(3);
  });

  it("refuses when the identity query answers no row", async () => {
    const {
      printResultsOf: run,
      sql,
      sent,
    } = printResultsOf(countsScript, undefined);

    await expect(run(sql, "counts")).rejects.toThrow(
      "The identity check returned no row",
    );

    expect(sent).toHaveLength(1);
  });

  it("does not check the role for a mode that counts nothing", async () => {
    const {
      printResultsOf: run,
      sql,
      sent,
    } = printResultsOf(countsScript, BOUND);

    await run(sql, "table");

    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("to_regclass");
  });

  it("is red for a planted copy that counts without checking the role", async () => {
    const planted = countsScript.replace(
      "if (COUNTING_MODES.includes(mode)) await refuseUnlessRoleBypassesRowSecurity(sql);",
      "",
    );
    expect(planted).not.toBe(countsScript);
    const { printResultsOf: run, sql, sent } = printResultsOf(planted, BOUND);

    await run(sql, "counts");

    expect(sent).toHaveLength(2);
    expect(sent.join("\n")).not.toContain("rolbypassrls");
  });
});
