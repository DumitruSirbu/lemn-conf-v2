import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { DashboardStoreError } from "../src/m10-ports.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { createNeonPriceDashboardRowSource } from "../src/price-dashboard-row-source.js";
import { organizationSettingsExportStatement } from "../src/price-dashboard-row-statements.js";
import {
  CHANGE_COLUMNS,
  DEFAULTS_COLUMNS,
  HEAD_COLUMNS,
  VERSION_COLUMNS,
} from "./support/price-dashboard-export-columns.js";
import {
  collapseWhitespace,
  readRepositoryFile,
  repositoryFileExists,
} from "./support/m18-runbook-text.js";
import {
  LINE_PLACEHOLDER,
  ORGANIZATION_PLACEHOLDER,
  SECTION,
  SETTINGS_TABLE,
  STEP,
  base64Of,
  filledRestoreStep,
  filledWithLiteral,
  lexedSql,
  ranRunbookCommandsOn,
  restoreOutcome,
  restoreOutcomeOfLiteral,
  statementsOf,
  textOfBase64Literal,
} from "./support/qa-m23-w2-s8-restore-step.js";
import {
  asNeonExecutor,
  newRecordingExecutor,
  statementsBuiltUnder,
} from "./support/recording-scoped-executor.js";
import { storeAcceptsRow } from "./support/qa-m23-w2-s2-row-model.js";
import { rejectionOf } from "./support/rejection-of.js";

/**
 * M23 W2 S8, adversarial: the export's seven columns read against the table's own specification (§5's SQL, or the
 * migration once `0057` exists), the runbook's restore step read as an operator fills it in at night, and what the
 * thrown refusal of a wrong row count may say. Nothing here runs SQL: the engine is not available offline, so what a
 * statement does to a row is argued from the text and labelled as such in the report.
 */
const PLAN_PATH = "docs/milestones/M23-W2-settings-and-languages-plan.md";
const MIGRATION_PATH =
  "packages/persistence/src/migrations/0057_create_organization_settings.sql";
const ORGANIZATION = parseOrganizationId(11);

const COLUMN_TYPES = ["bigint", "text[]", "text", "boolean"] as const;

interface SpecifiedColumn {
  readonly name: string;
  readonly type: (typeof COLUMN_TYPES)[number];
  readonly isNullable: boolean;
  readonly isPrimaryKey: boolean;
}

/** The `create table` of the specification: the migration when it exists, else the plan's §5 block. */
function createTableSql(): string {
  const source = repositoryFileExists(MIGRATION_PATH)
    ? readRepositoryFile(MIGRATION_PATH)
    : readRepositoryFile(PLAN_PATH);
  const begin = "create table if not exists organization_settings (";
  const start = source.indexOf(begin);
  if (start === -1) throw new Error("no create table found for the settings");
  const stop = source.indexOf("\n);", start);
  return source.slice(start + begin.length, stop);
}

function specifiedColumns(): SpecifiedColumn[] {
  return createTableSql()
    .split("\n")
    .flatMap((line) => {
      const match = /^ {2}([a-z_]+) (bigint|text\[\]|text\b|boolean)(.*)$/.exec(
        line,
      );
      const [, name = "", typeText = "", rest = ""] = match ?? [];
      const type = COLUMN_TYPES.find((known) => known === typeText);
      if (type === undefined) return [];
      return [
        {
          name,
          type,
          isNullable: !rest.includes("not null"),
          isPrimaryKey: rest.includes("primary key"),
        },
      ];
    });
}

/** The select list of a statement, split at its top-level commas, each item reduced to the name it answers under. */
function selectedItemsOf(text: string): { expression: string; name: string }[] {
  const body = /\bselect\b([\s\S]*?)\bfrom\b/i.exec(text)?.[1] ?? "";
  const items: string[] = [];
  let depth = 0;
  let current = "";
  for (const character of body) {
    if (character === "(") depth += 1;
    if (character === ")") depth -= 1;
    if (character === "," && depth === 0) {
      items.push(current);
      current = "";
    } else {
      current += character;
    }
  }
  items.push(current);
  return items.map((item) => {
    const expression = collapseWhitespace(item);
    const alias = /\bas ([a-z_]+)$/.exec(expression)?.[1];
    const bare = /\.([a-z_]+)$/.exec(expression)?.[1];
    return { expression, name: alias ?? bare ?? expression };
  });
}

async function exportStatementText(): Promise<string> {
  const [statement] = await statementsBuiltUnder(ORGANIZATION, (scope) => [
    organizationSettingsExportStatement(scope),
  ]);
  return statement?.text ?? "";
}

describe("the export's columns, read against the table's specification", () => {
  it("parses the table the way §5 prints it: eight columns, one primary key, one nullable column", () => {
    const columns = specifiedColumns();

    expect(columns.map(({ name }) => name)).toEqual([
      "organization_id",
      "locales",
      "default_locale",
      "display_name",
      "notification_address",
      "uses_deployment_notification_address",
      "uses_deployment_shop_phone",
      "uses_deployment_origin",
    ]);
    expect(columns.map(({ type }) => type)).toEqual([
      "bigint",
      "text[]",
      "text",
      "text",
      "text",
      "boolean",
      "boolean",
      "boolean",
    ]);
    expect(columns.filter(({ isPrimaryKey }) => isPrimaryKey)).toHaveLength(1);
    expect(
      columns.filter(({ isNullable }) => isNullable).map(({ name }) => name),
    ).toEqual(["notification_address"]);
  });

  it("selects every column the table has, once each, in the table's own order", async () => {
    const selected = selectedItemsOf(await exportStatementText());

    expect(selected.map(({ name }) => name)).toEqual(
      specifiedColumns().map(({ name }) => name),
    );
  });

  it("converts by type and nothing else: a bigint to text, an array to jsonb, every other column as it is stored", async () => {
    const selected = selectedItemsOf(await exportStatementText());

    for (const column of specifiedColumns()) {
      const item = selected.find(({ name }) => name === column.name);
      const expectedExpression = {
        bigint: `s.${column.name}::text as ${column.name}`,
        "text[]": `to_jsonb(s.${column.name}) as ${column.name}`,
        text: `s.${column.name}`,
        boolean: `s.${column.name}`,
      }[column.type];
      expect(item?.expression, column.name).toBe(expectedExpression);
    }
  });

  it("is read by the organization's own scope alone: the one bound value, and no other table", async () => {
    const [statement] = await statementsBuiltUnder(ORGANIZATION, (scope) => [
      organizationSettingsExportStatement(scope),
    ]);

    expect(statement?.values).toEqual([ORGANIZATION]);
    expect(collapseWhitespace(statement?.text ?? "")).not.toMatch(
      /\b(join|union|with|or)\b/i,
    );
  });
});

const RESTORED_COLUMNS = specifiedColumns().filter(
  ({ isPrimaryKey }) => !isPrimaryKey,
);

function expectedAssignment({ name, type }: SpecifiedColumn): string {
  const member = `file.saved ->> '${name}'`;
  return {
    bigint: "",
    "text[]": `array(select jsonb_array_elements_text(file.saved -> '${name}'))`,
    text: member,
    boolean: `(${member})::boolean`,
  }[type];
}

describe("the restore step's text, read against the specification", () => {
  it("is begin, the context, one update, in that order, and the block itself commits nothing", () => {
    const statements = statementsOf(STEP);

    expect(statements).toHaveLength(3);
    expect(statements[0]).toBe("begin");
    expect(statements[1]).toMatch(/^select set_config\('', '', true\)$/);
    expect(statements[2]).toMatch(/^update organization_settings set /);
    expect(STEP).not.toMatch(
      /\b(commit|rollback|end|savepoint|insert|delete|truncate|drop|alter)\b/i,
    );
  });

  it("sets app.org_id for the organization as text, local to the transaction, before it touches the table", () => {
    expect(STEP).toContain(
      "select set_config('app.org_id', '<organization id>', true);",
    );
    expect(STEP.indexOf("set_config(")).toBeLessThan(
      STEP.indexOf("update organization_settings"),
    );
    expect(STEP.indexOf("begin;")).toBeLessThan(STEP.indexOf("set_config("));
  });

  it("writes each non-key column once, in the table's order, from the key of its own name, cast for its type", () => {
    const setClause = STEP.slice(
      STEP.indexOf(" set ") + " set ".length,
      STEP.indexOf(" from (select "),
    );
    const assignments = setClause
      .split(/,\s(?=[a-z_]+ = )/)
      .map((assignment) => {
        const [name = "", ...expression] = assignment.split(" = ");
        return { name, expression: expression.join(" = ") };
      });

    expect(assignments).toEqual(
      RESTORED_COLUMNS.map((column) => ({
        name: column.name,
        expression: expectedAssignment(column),
      })),
    );
  });

  it("takes the record's whole line once, as one base64 literal decoded to bytes, read as UTF-8 text, cast to jsonb, and only then its table and row members taken", () => {
    expect(STEP).toContain(
      "from (select line ->> 'table' as source_table, line -> 'row' as saved from (select convert_from(decode('<record line as base64>', 'base64'), 'UTF8')::jsonb as line) as decoded) as file",
    );
    expect(STEP.match(/<[^<>]+>/g)).toEqual([
      ORGANIZATION_PLACEHOLDER,
      LINE_PLACEHOLDER,
    ]);
  });

  it("compares the record's own table and organization, as text, with the row being updated and not a typed value, in the one where", () => {
    expect(STEP.match(/\bwhere\b/g)).toHaveLength(1);
    expect(STEP).toMatch(
      / where organization_settings\.organization_id = current_setting\('app\.org_id'\)::bigint and file\.source_table = 'organization_settings' and jsonb_typeof\(file\.saved -> 'notification_address'\) is not null and file\.saved ->> 'organization_id' = organization_settings\.organization_id::text;$/,
    );
  });

  it("types the organization id once, in the context line, and compares the record with the row's own column, never with a second typed value", () => {
    expect(STEP.match(new RegExp(ORGANIZATION_PLACEHOLDER, "g"))).toHaveLength(
      1,
    );
    expect(STEP).toContain(
      "where organization_settings.organization_id = current_setting('app.org_id')::bigint",
    );
    expect(STEP).toContain(
      "file.saved ->> 'organization_id' = organization_settings.organization_id::text",
    );
    expect(STEP).not.toMatch(/'organization_id' = '/);
    expect(
      filledRestoreStep(JSON.stringify({ table: SETTINGS_TABLE }), 3).match(
        /\b3\b/g,
      ),
    ).toHaveLength(1);
  });

  it("says in prose that the id is typed once, that a record of another organization updates nothing, and that the filled file is deleted after the transaction ends", () => {
    expect(SECTION).toContain("the organization id, **once**");
    expect(SECTION).toContain(
      "the context line, the one place the organization id is typed",
    );
    expect(SECTION).toContain(
      "a record of another organization updates nothing, so no other organization's row can be written",
    );
    expect(SECTION).toContain(
      "**delete it as soon as the transaction has ended, whether it was committed or rolled back**",
    );
    expect(SECTION).toContain(
      "block with the context line left out stops with an error",
    );
  });

  it("never lets :: bind to a key literal: every cast of a member sits outside its own parentheses", () => {
    // `::` binds tighter than `->>`, and `->>` binds tighter than `=`: `a ->> 'k'::boolean` would cast the literal.
    expect(STEP).not.toMatch(/->>? '[a-z_]+'::/);
    expect(STEP.match(/\(file\.saved ->> '[a-z_]+'\)::boolean/g)).toHaveLength(
      3,
    );
  });

  it("says in prose what the block does not: the owner role, the whole file refused, the commit rule and the three readings of zero rows", () => {
    expect(SECTION).toContain("Run as the owner role");
    expect(SECTION).toContain("Refuse the **whole file** first");
    expect(SECTION).toContain("line **as base64**, once");
    expect(SECTION).toContain("never paste the line itself");
    expect(SECTION).not.toContain("single quote doubled");
    expect(SECTION).not.toContain("every single quote doubled");
    expect(SECTION).toContain(
      "`commit;` only when the update reports exactly one row",
    );
    expect(SECTION).toContain("`BYPASSRLS`");
    expect(
      SECTION.includes(
        "its settings are created by provisioning and are in no export",
      ),
    ).toBe(false);
  });
});

describe("the restore step's guard on the address", () => {
  it("guards the presence of the notification_address key, because ->> answers NULL for a missing key as for a JSON null", () => {
    // Unguarded, a record that lacks the key (a hand-edited line) sets the address to NULL: a silent erase. A JSON null is
    // a recorded value and must still be restored, so the guard is on the key's presence: `jsonb_typeof` of a JSON null
    // is the text 'null', and of a missing key it is SQL NULL.
    expect(STEP).toMatch(
      / and jsonb_typeof\(file\.saved -> 'notification_address'\) is not null and /,
    );
  });
});

const hostileText = fc
  .oneof(
    fc.string({ minLength: 1, maxLength: 100 }),
    fc.stringMatching(/^[A-Za-z' ;\-\\*/"$]{1,40}$/),
    fc.constantFrom(
      "O'Brien Kitchens",
      "x'; delete from organization_settings; --",
      "''",
      "'",
      "end\\",
      "a\\'b",
      "a'/*b*/'c",
      "line\nbreak",
      "\\u0000 spelled out",
      "\u0131\u0307 \ud83d\ude00 kitchens",
    ),
  )
  .filter((text) => !text.includes("\u0000"));

interface RecordBody {
  organization_id?: unknown;
  locales?: unknown;
  default_locale?: unknown;
  display_name?: unknown;
  notification_address?: unknown;
  uses_deployment_notification_address?: unknown;
  uses_deployment_shop_phone?: unknown;
  uses_deployment_origin?: unknown;
}

const GOOD_BODY: RecordBody = {
  organization_id: "3",
  locales: ["ro", "ru"],
  default_locale: "ro",
  display_name: "Acme Kitchens",
  notification_address: "orders@acme.example",
  uses_deployment_notification_address: false,
  uses_deployment_shop_phone: true,
  uses_deployment_origin: false,
};

const lineOf = (body: RecordBody, table = "organization_settings"): string =>
  JSON.stringify({ table, row: body });

const BASE64_ALPHABET = /^[A-Za-z0-9+/]*={0,2}$/;

/** What a stranger can type into the name and the address, and the other text the line can hold. */
/* eslint-disable no-restricted-syntax -- allow-list: names a stranger can type, beyond ASCII; codepoints, not wording. */
const HOSTILE_NAMES = [
  "O'Brien Kitchens",
  "x'; delete from organization_settings; --",
  "'",
  "''",
  "end\\",
  "a\\'b",
  "a'/*b*/'c",
  "line\nbreak and\r\nCRLF and\ttab",
  '$$ ; $tag$ " ` ; \\\\ %s %%',
  "\\u0000 spelled out",
  `{"table":"organization_settings","row":{"organization_id":"9"}}`,
  `x\n{"table":"organization_settings","row":{"organization_id":"3"}}`,
  "Bucătării Șurubelniță ăîșțâ",
  "日本語のキッチン",
  "emoji \u{1F600}\u{1F3E0} and e\u0301 combining and \u0131\u0307",
  "line\u2028separator\u2029paragraph and \u0085 next-line \u00a0 nbsp \ufeff bom",
];
/* eslint-enable no-restricted-syntax */

const settingsLineOf = (displayName: string, address: string | null = null) =>
  lineOf({
    ...GOOD_BODY,
    display_name: displayName,
    notification_address: address,
  });

/** A line of the other six tables, as the exporter writes it: the table first, then the row. */
const otherLinesOf = (changes: unknown): string[] =>
  [
    "price_book_versions",
    "catalogue_availability_changes",
    "catalogue_availability_head",
    "kitchen_defaults",
    "translation_draft",
    "translation_versions",
  ].map((table) =>
    JSON.stringify({ table, row: { organization_id: "3", changes } }),
  );

const fileOf = (lines: readonly string[]): string =>
  lines.map((line) => `${line}\n`).join("");

/** The line breaks GNU `base64` puts every 76 characters, which `tr -d` removes in the runbook's pipeline. */
const wrappedAt76 = (text: string, lineBreak = "\n"): string =>
  `${(text.match(/.{1,76}/g) ?? []).join(lineBreak)}${lineBreak}`;

describe("the restore step, filled in as the runbook tells an operator to: the line as base64", () => {
  it("keeps the whole literal inside its quotes whatever bytes the line holds: every byte value at each of the three alignments, and 500 random byte strings", () => {
    const check = (bytes: Uint8Array): void => {
      const literal = Buffer.from(bytes).toString("base64");
      const filled = filledWithLiteral(literal, 3);
      const { literals, outside, isTerminated } = lexedSql(filled);

      expect(literal).toMatch(BASE64_ALPHABET);
      expect(isTerminated).toBe(true);
      expect(literals).toContain(literal);
      expect(
        literals.filter((candidate) => candidate === literal),
      ).toHaveLength(1);
      expect(statementsOf(filled)).toHaveLength(3);
      expect(outside).not.toMatch(/--|\/\*/);
      expect(lexedSql(filled, true).literals).toEqual(literals);
    };

    for (let value = 0; value < 256; value += 1) {
      for (const prefix of [[], [value], [value, value]]) {
        check(Uint8Array.from([...prefix, value]));
      }
    }
    fc.assert(fc.property(fc.uint8Array({ maxLength: 400 }), check), {
      seed: 23_080_021,
      numRuns: 500,
    });
  });

  it("has the same statements as the unfilled block whatever the line holds, for every hostile name and address, over 300 random ones besides", () => {
    const shapeOf = (filled: string): string[] =>
      statementsOf(filled).map((statement) =>
        statement.replace(/'[^']*'/g, "''"),
      );
    const unfilled = shapeOf(filledWithLiteral("", 3));
    const check = (name: string, address: string | null): void => {
      const line = settingsLineOf(name, address);
      const filled = filledRestoreStep(line, 3);

      expect(shapeOf(filled)).toEqual(unfilled);
      expect(lexedSql(filled).isTerminated).toBe(true);
      expect(restoreOutcomeOfLiteral(base64Of(line), 3)).toMatchObject({
        kind: "updated",
        row: { displayName: name, notificationAddress: address },
      });
    };

    for (const name of HOSTILE_NAMES) {
      for (const address of [null, name.padEnd(3, "x")]) check(name, address);
    }
    fc.assert(
      fc.property(
        hostileText.filter((text) => text.length <= 100),
        fc.option(
          hostileText.filter((text) => text.length >= 3 && text.length <= 100),
          { nil: null },
        ),
        check,
      ),
      { seed: 23_080_022, numRuns: 300 },
    );
  });

  it("is a longer program when the line itself is pasted with one quote left single, which is why the rule is to paste base64 only", () => {
    const line = settingsLineOf("x'; delete from organization_settings; --");

    expect(statementsOf(filledRestoreStep(line, 3))).toHaveLength(3);
    expect(
      statementsOf(filledRestoreStep(line, 3, (value) => value)).length,
    ).toBeGreaterThan(3);
  });

  it("does not depend on standard_conforming_strings or on the quote rule, since the literal holds no quote and no backslash", () => {
    const filled = filledRestoreStep(
      settingsLineOf("back\\slash \"q\" 's'"),
      3,
    );

    expect(lexedSql(filled, true)).toEqual(lexedSql(filled, false));
  });

  it("refuses, before any row is touched, an unfilled placeholder, an empty paste and a paste of only white space", () => {
    for (const literal of [LINE_PLACEHOLDER, "", " ", "\n", "\r\n\t "]) {
      expect(restoreOutcomeOfLiteral(literal, 3).kind, literal).toBe("error");
    }
  });

  it("reads the same line however the operator's base64 breaks it: unbroken (macOS), every 76 characters with LF or CRLF (GNU), with spaces and tabs, and a trailing break", () => {
    const line = settingsLineOf(
      // eslint-disable-next-line no-restricted-syntax -- a name beyond ASCII to encode, not wording.
      "Bucătării Șurubelniță \u{1F3E0}",
      "orders@acme.example",
    );
    const unbroken = base64Of(line);
    const expected = restoreOutcomeOfLiteral(unbroken, 3);

    expect(expected.kind).toBe("updated");
    expect(unbroken.length).toBeGreaterThan(76);
    for (const literal of [
      wrappedAt76(unbroken),
      wrappedAt76(unbroken, "\r\n"),
      `${unbroken}\n`,
      `\n${unbroken}`,
      unbroken.replace(/(.{10})/g, "$1 \t"),
      unbroken.replace(/(.{4})/g, "$1\n"),
    ]) {
      expect(restoreOutcomeOfLiteral(literal, 3)).toEqual(expected);
    }
  });

  it.each([
    ["no padding where one is owed", (text: string) => text.replace(/=+$/, "")],
    ["a third padding sign", (text: string) => `${text}=`],
    ["data after the padding", (text: string) => `${text}AAAA`],
    ["a stray quote", (text: string) => `${text.slice(0, 8)}'${text.slice(8)}`],
    ["a stray dash", (text: string) => `${text.slice(0, 8)}-${text.slice(8)}`],
    [
      "a stray underscore",
      (text: string) => `${text.slice(0, 8)}_${text.slice(8)}`,
    ],
    ["a cut mid-group", (text: string) => text.slice(0, text.length - 5)],
  ])("applies nothing for base64 with %s", (_label, damage) => {
    const base = settingsLineOf("Acme", "a@b.example");
    const line = `${base}${" ".repeat((4 - (Buffer.byteLength(base) % 3)) % 3 || 1)}`;
    const encoded = base64Of(line);

    expect(encoded).toMatch(/==$/);
    expect(restoreOutcomeOfLiteral(encoded, 3).kind).toBe("updated");
    expect(textOfBase64Literal(damage(encoded)).kind).toBe("error");
    expect(restoreOutcomeOfLiteral(damage(encoded), 3).kind).toBe("error");
  });

  it("applies nothing for a line cut short, however the cut falls, and for a cut inside a multi-byte character", () => {
    // eslint-disable-next-line no-restricted-syntax -- a name beyond ASCII to cut inside a character, not wording.
    const line = settingsLineOf("Șurubelniță \u{1F3E0} 日本語", "a@b.example");
    const bytes = Buffer.from(line, "utf8");

    for (let length = 0; length < bytes.length; length += 1) {
      const outcome = restoreOutcomeOfLiteral(
        bytes.subarray(0, length).toString("base64"),
        3,
      );

      expect(
        outcome.kind,
        `cut at ${String(length)} of ${String(bytes.length)}`,
      ).not.toBe("updated");
    }
    expect(restoreOutcomeOfLiteral(bytes.toString("base64"), 3).kind).toBe(
      "updated",
    );
  });

  it("refuses bytes that are not UTF-8, a NUL byte, and a leading byte-order mark, none of which the exporter writes", () => {
    const good = Buffer.from(settingsLineOf("Acme"), "utf8");
    const withBytes = (bytes: number[]): string =>
      Buffer.concat([Buffer.from(bytes), good]).toString("base64");

    expect(restoreOutcomeOfLiteral(withBytes([0xff]), 3).kind).toBe("error");
    expect(restoreOutcomeOfLiteral(withBytes([0xc0, 0x80]), 3).kind).toBe(
      "error",
    );
    expect(restoreOutcomeOfLiteral(withBytes([0x00]), 3).kind).toBe("error");
    expect(restoreOutcomeOfLiteral(withBytes([0xef, 0xbb, 0xbf]), 3).kind).toBe(
      "error",
    );
    expect(restoreOutcomeOfLiteral(withBytes([]), 3).kind).toBe("updated");
  });

  it("refuses a name that holds a lone surrogate escape, which jsonb cannot store", () => {
    const line = lineOf(GOOD_BODY).replace(
      "Acme Kitchens",
      "Acme\\ud800Kitchens",
    );

    expect(line).toContain("\\ud800");
    expect(restoreOutcomeOfLiteral(base64Of(line), 3).kind).toBe("error");
  });
});

describe("the restore step's table check: the line must be the settings' own", () => {
  const completeRow = { ...GOOD_BODY };

  it.each([
    ["another table's name", "kitchen_defaults"],
    ["the name in another case", "Organization_Settings"],
    ["the name with a trailing space", "organization_settings "],
    ["the name with a prefix", "x_organization_settings"],
    ["an empty name", ""],
  ])(
    "writes nothing for a record that is a whole settings row under %s",
    (_label, table) => {
      expect(
        restoreOutcome(JSON.stringify({ table, row: completeRow }), 3).kind,
      ).toBe("zero-rows");
    },
  );

  it.each([
    ["no table member", JSON.stringify({ row: completeRow })],
    ["a null table", JSON.stringify({ table: null, row: completeRow })],
    [
      "a list as the table",
      JSON.stringify({ table: [SETTINGS_TABLE], row: completeRow }),
    ],
    [
      "an object as the table",
      JSON.stringify({ table: { name: SETTINGS_TABLE }, row: completeRow }),
    ],
    ["the row as the whole line", JSON.stringify(completeRow)],
    [
      "a list as the line",
      JSON.stringify([{ table: SETTINGS_TABLE, row: completeRow }]),
    ],
  ])("writes nothing for %s", (_label, line) => {
    expect(restoreOutcome(line, 3).kind).toBe("zero-rows");
  });

  it("writes the row for the settings' own table, and the table check is independent of the key guard and the organization check", () => {
    expect(
      restoreOutcome(
        JSON.stringify({ table: SETTINGS_TABLE, row: completeRow }),
        3,
      ).kind,
    ).toBe("updated");
    expect(
      restoreOutcome(
        JSON.stringify({
          table: SETTINGS_TABLE,
          row: { ...completeRow, organization_id: "4" },
        }),
        3,
      ).kind,
    ).toBe("zero-rows");
  });

  it("is refused for every other table's line even when that line is made to carry a whole settings row, over the six tables", () => {
    for (const line of otherLinesOf(null)) {
      const table = (JSON.parse(line) as { table: string }).table;

      expect(
        restoreOutcome(JSON.stringify({ table, row: completeRow }), 3).kind,
        table,
      ).toBe("zero-rows");
    }
  });
});

describe("the runbook's two commands, run as written on a file the exporter's shape produces", () => {
  const settings = settingsLineOf("Acme Kitchens", "orders@acme.example");

  it("counts the one settings line, and prints its base64 on one line with only the alphabet, which decodes to that line and is applied", () => {
    const { count, encoded } = ranRunbookCommandsOn(
      fileOf([...otherLinesOf({ owner: 3 }), settings]),
    );

    expect(count).toBe("1");
    expect(encoded).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    expect(encoded).not.toMatch(/\s/);
    expect(textOfBase64Literal(encoded)).toEqual({
      kind: "text",
      text: settings,
    });
    expect(restoreOutcomeOfLiteral(encoded, 3).kind).toBe("updated");
  });

  it("holds for every hostile name and address, and for a file whose last line has no line break or ends in CRLF", () => {
    for (const name of HOSTILE_NAMES) {
      const address = name.padEnd(3, "x");
      const line = settingsLineOf(name, address);
      for (const locale of [undefined, "C"])
        for (const file of [
          fileOf([...otherLinesOf(null), line]),
          `${fileOf(otherLinesOf(null))}${line}`,
          fileOf([...otherLinesOf(null), line]).replaceAll("\n", "\r\n"),
        ]) {
          const { count, encoded } = ranRunbookCommandsOn(file, locale);

          expect(count, name).toBe("1");
          expect(encoded, name).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
          expect(restoreOutcomeOfLiteral(encoded, 3), name).toMatchObject({
            kind: "updated",
            row: { displayName: name, notificationAddress: address },
          });
        }
    }
  });

  it("counts a stranger's text that holds the anchor as nothing: in a name, with or without a break, and nested in another table's value", () => {
    const forged = `{"table":"organization_settings","row":{"organization_id":"3"}}`;
    const nested = otherLinesOf({ table: SETTINGS_TABLE, note: forged });
    const hostile = settingsLineOf(`x\n${forged}`, forged);
    const file = fileOf([...nested, hostile]);

    const { count, encoded } = ranRunbookCommandsOn(file);

    expect(
      file
        .split("\n")
        .filter((line) => line.includes('{"table":"organization_settings"')),
    ).toHaveLength(nested.length + 1);
    expect(count).toBe("1");
    expect(textOfBase64Literal(encoded)).toEqual({
      kind: "text",
      text: hostile,
    });
    expect(restoreOutcomeOfLiteral(encoded, 3)).toMatchObject({
      kind: "updated",
      row: { displayName: `x\n${forged}` },
    });
  });

  it("counts 2 for two settings lines, and then prints a literal the step refuses: the count is the check, and a missed count still fails closed", () => {
    const { count, encoded } = ranRunbookCommandsOn(
      fileOf([...otherLinesOf(null), settings, settings]),
    );

    expect(count).toBe("2");
    expect(textOfBase64Literal(encoded)).toEqual({
      kind: "text",
      text: `${settings}${settings}`,
    });
    expect(restoreOutcomeOfLiteral(encoded, 3).kind).toBe("error");
  });

  it("counts 0 and prints nothing for a file written before the settings were exported, and the empty paste is refused", () => {
    const { count, encoded } = ranRunbookCommandsOn(fileOf(otherLinesOf(null)));

    expect(count).toBe("0");
    expect(encoded).toBe("");
    expect(restoreOutcomeOfLiteral(encoded, 3).kind).toBe("error");
  });

  it("counts a line that holds the table's name later, or after a space, or under another key order, as not the settings' line", () => {
    const reordered = JSON.stringify({ row: GOOD_BODY, table: SETTINGS_TABLE });
    const spaced = `{"table": "organization_settings","row":${JSON.stringify(GOOD_BODY)}}`;
    const { count } = ranRunbookCommandsOn(fileOf([reordered, spaced]));

    expect(count).toBe("0");
  });
});

describe("the restore step's query, read against the documented behaviour of Postgres (inferred: no engine offline)", () => {
  const RESERVED = [
    "all",
    "analyse",
    "analyze",
    "and",
    "any",
    "array",
    "as",
    "asc",
    "asymmetric",
    "both",
    "case",
    "cast",
    "check",
    "collate",
    "column",
    "constraint",
    "create",
    "current_catalog",
    "current_date",
    "current_role",
    "current_time",
    "current_timestamp",
    "current_user",
    "default",
    "deferrable",
    "desc",
    "distinct",
    "do",
    "else",
    "end",
    "except",
    "false",
    "fetch",
    "for",
    "foreign",
    "from",
    "grant",
    "group",
    "having",
    "in",
    "initially",
    "intersect",
    "into",
    "lateral",
    "leading",
    "limit",
    "localtime",
    "localtimestamp",
    "not",
    "null",
    "offset",
    "on",
    "only",
    "or",
    "order",
    "placing",
    "primary",
    "references",
    "returning",
    "select",
    "session_user",
    "some",
    "symmetric",
    "table",
    "then",
    "to",
    "trailing",
    "true",
    "union",
    "unique",
    "user",
    "using",
    "variadic",
    "when",
    "where",
    "window",
    "with",
  ];

  it("gives every subquery in from an alias, as a from item requires one", () => {
    expect(STEP).toMatch(/\) as decoded\) as file where /);
    expect(STEP.match(/\bfrom \(select /g)).toHaveLength(2);
    expect(STEP.match(/\(select /g)).toHaveLength(3);
  });

  it("uses an introduced name only where the documentation lets it be seen: file in set and where, line inside file's select, decoded nowhere", () => {
    const fromAt = STEP.indexOf(" from (select ");
    const whereAt = STEP.indexOf(" where ");
    const setClause = STEP.slice(0, fromAt);
    const fromItem = STEP.slice(fromAt, whereAt);
    const whereClause = STEP.slice(whereAt);

    expect(
      [...STEP.matchAll(/\bfile\.([a-z_]+)/g)].map((match) => match[1]),
    ).toSatisfy((names: (string | undefined)[]) =>
      names.every((name) => name === "saved" || name === "source_table"),
    );
    expect(fromItem).not.toMatch(/\bfile\./);
    expect(setClause + whereClause).not.toMatch(/\b(decoded|line)\b/);
    // the column read twice, the alias it is introduced under, and the words of the placeholder's own name
    expect(fromItem.match(/\bline\b/g)).toHaveLength(4);
  });

  it("introduces no name that is a reserved word, and every name it introduces is lower case and not the table's own column", () => {
    const introduced = [...STEP.matchAll(/\bas ([a-z_]+)\b/g)].map(
      (match) => match[1] ?? "",
    );

    expect(introduced.sort()).toEqual([
      "decoded",
      "file",
      "line",
      "saved",
      "source_table",
    ]);
    for (const name of introduced) expect(RESERVED, name).not.toContain(name);
    for (const column of [
      "organization_id",
      "locales",
      "default_locale",
      "display_name",
      "notification_address",
    ]) {
      expect(introduced, column).not.toContain(column);
    }
  });

  it("calls the functions with the documented signatures: decode(text, 'base64') gives bytea, convert_from(bytea, name) gives text, and ::jsonb is applied to the text", () => {
    expect(STEP).toContain(
      "convert_from(decode('<record line as base64>', 'base64'), 'UTF8')::jsonb as line",
    );
    expect(STEP.match(/\bdecode\(/g)).toHaveLength(1);
    expect(STEP.match(/\bconvert_from\(/g)).toHaveLength(1);
    // the one `::text` is the row's own organization, compared with the record's text; none touches the decoded bytes
    expect(
      STEP.replace("organization_settings.organization_id::text", ""),
    ).not.toMatch(/::bytea|::text|encode\(/);
  });

  it("takes -> 'row' and ->> 'table' of the jsonb line, so an array, a scalar or a missing key answers SQL NULL and no row matches", () => {
    expect(STEP).toContain(
      "line ->> 'table' as source_table, line -> 'row' as saved",
    );
    expect(STEP).toContain("file.source_table = 'organization_settings'");
  });

  it("holds the organization id once and the record line once, and the same statement count as before: begin, the context, one update", () => {
    expect(statementsOf(STEP)).toHaveLength(3);
    expect(STEP.match(/<[^<>]+>/g)).toEqual([
      ORGANIZATION_PLACEHOLDER,
      LINE_PLACEHOLDER,
    ]);
  });
});

describe("the restore step, as Postgres would evaluate it for a record line (a model, not an engine)", () => {
  const without = (body: RecordBody, key: keyof RecordBody): RecordBody =>
    Object.fromEntries(Object.entries(body).filter(([name]) => name !== key));
  const withNull = (body: RecordBody, key: keyof RecordBody): RecordBody => ({
    ...body,
    [key]: null,
  });

  it("applies a good record exactly as written", () => {
    expect(restoreOutcome(lineOf(GOOD_BODY), 3)).toEqual({
      kind: "updated",
      row: {
        locales: ["ro", "ru"],
        defaultLocale: "ro",
        displayName: "Acme Kitchens",
        notificationAddress: "orders@acme.example",
        usesDeploymentNotificationAddress: false,
        usesDeploymentShopPhone: true,
        usesDeploymentOrigin: false,
      },
    });
  });

  it.each([
    ["organization_id", "zero-rows"],
    ["locales", "error"],
    ["default_locale", "error"],
    ["display_name", "error"],
    ["uses_deployment_notification_address", "error"],
    ["uses_deployment_shop_phone", "error"],
    ["uses_deployment_origin", "error"],
  ] as const)(
    "gives %s the same outcome, %s, whether the key is missing or a JSON null",
    (key, outcome) => {
      expect(restoreOutcome(lineOf(without(GOOD_BODY, key)), 3).kind).toBe(
        outcome,
      );
      expect(restoreOutcome(lineOf(withNull(GOOD_BODY, key)), 3).kind).toBe(
        outcome,
      );
    },
  );

  it("restores a recorded null address, and writes nothing for a line that lacks the key", () => {
    const missing = restoreOutcome(
      lineOf(without(GOOD_BODY, "notification_address")),
      3,
    );
    const jsonNull = restoreOutcome(
      lineOf(withNull(GOOD_BODY, "notification_address")),
      3,
    );

    expect(missing.kind).toBe("zero-rows");
    expect(
      jsonNull.kind === "updated" && jsonNull.row.notificationAddress,
    ).toBe(null);
  });

  it("writes nothing for another organization's record, whatever shape its organization_id takes", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.integer({ min: -5, max: 99 }),
          fc.string({ maxLength: 6 }),
          fc.constant(null),
          fc.constant([3]),
          fc.constant({ id: 3 }),
          fc.boolean(),
        ),
        (organizationId) => {
          fc.pre(
            typeof organizationId !== "object" || organizationId === null
              ? String(organizationId) !== "3"
              : true,
          );

          expect(
            restoreOutcome(
              lineOf({ ...GOOD_BODY, organization_id: organizationId }),
              3,
            ).kind,
          ).toBe("zero-rows");
        },
      ),
      { seed: 23_080_012, numRuns: 300 },
    );
  });

  it("writes nothing for a record of another table pasted by mistake, whichever of the six it is, even with the right organization", () => {
    const organization_id = "3";
    const lists: Record<string, readonly string[]> = {
      price_book_versions: VERSION_COLUMNS,
      catalogue_availability_changes: CHANGE_COLUMNS,
      catalogue_availability_head: HEAD_COLUMNS,
      kitchen_defaults: DEFAULTS_COLUMNS,
      translation_draft: [
        "organization_id",
        "revision",
        "changes",
        "base_sequence_number",
        "updated_at",
        "updated_by_account_id",
      ],
      translation_versions: [
        "id",
        "organization_id",
        "sequence_number",
        "texts",
        "reviews",
        "change_count",
        "published_at",
        "published_by_account_id",
      ],
    };

    for (const [table, columns] of Object.entries(lists)) {
      const row = Object.fromEntries(
        columns.map((column) => [
          column,
          column === "organization_id" ? organization_id : "value",
        ]),
      );
      const outcome = restoreOutcome(JSON.stringify({ table, row }), 3);

      expect(outcome.kind, table).toBe("zero-rows");
    }
  });

  it.each([
    ["two lines pasted together", `${lineOf(GOOD_BODY)}\n${lineOf(GOOD_BODY)}`],
    ["a line cut short", lineOf(GOOD_BODY).slice(0, -3)],
    ["no row member", JSON.stringify({ table: "organization_settings" })],
    ["a row that is a list", JSON.stringify({ row: [GOOD_BODY] })],
  ])("applies nothing for %s", (_label, line) => {
    expect(restoreOutcome(line, 3).kind).not.toBe("updated");
  });

  it("refuses a line holding a \\u0000 escape, and accepts the same characters written as an escaped backslash", () => {
    const withNul = lineOf(GOOD_BODY).replace(
      "Acme Kitchens",
      "Acme\\u0000Kitchens",
    );
    const spelledOut = lineOf({
      ...GOOD_BODY,
      display_name: "Acme\\u0000Kitchens",
    });

    expect(withNul).toContain("Acme\\u0000Kitchens");
    expect(restoreOutcome(withNul, 3).kind).toBe("error");
    expect(restoreOutcome(spelledOut, 3)).toMatchObject({
      kind: "updated",
      row: { displayName: "Acme\\u0000Kitchens" },
    });
  });

  it("decodes every name and address exactly, over arbitrary quotes, backslashes, newlines and emoji", () => {
    fc.assert(
      fc.property(
        hostileText.filter((text) => text.length <= 100),
        hostileText.filter((text) => text.length >= 3 && text.length <= 100),
        (displayName, address) => {
          const outcome = restoreOutcome(
            lineOf({
              ...GOOD_BODY,
              display_name: displayName,
              notification_address: address,
            }),
            3,
          );

          expect(outcome).toMatchObject({
            kind: "updated",
            row: { displayName, notificationAddress: address },
          });
        },
      ),
      { seed: 23_080_013, numRuns: 300 },
    );
  });

  it("tolerates, from a hand-edited line, a flag spelled 'yes' or 1 and a number as the address, and refuses a flag spelled 'maybe'", () => {
    const edited = restoreOutcome(
      lineOf({
        ...GOOD_BODY,
        uses_deployment_shop_phone: "yes",
        uses_deployment_origin: 1,
        notification_address: 12345,
      }),
      3,
    );

    expect(edited).toMatchObject({
      kind: "updated",
      row: {
        usesDeploymentShopPhone: true,
        usesDeploymentOrigin: true,
        notificationAddress: "12345",
      },
    });
    expect(
      restoreOutcome(
        lineOf({ ...GOOD_BODY, uses_deployment_origin: "maybe" }),
        3,
      ).kind,
    ).toBe("error");
  });

  const jsonElement = fc.oneof(
    fc.constantFrom("ro", "ru", "xx", "RO", "r", "ron", "ro,ru", ""),
    fc.integer({ min: -5, max: 99 }),
    fc.boolean(),
    fc.constant(null),
    fc.constant(["ro"]),
    fc.constant({ code: "ro" }),
  );

  it("never writes a locale that is not a two-letter string, over arrays of 0 to 10 elements, a scalar or an object", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.array(jsonElement, { maxLength: 10 }),
          fc.constantFrom("ro", 7, null, true, { ro: "ro" }),
        ),
        (locales) => {
          const outcome = restoreOutcome(lineOf({ ...GOOD_BODY, locales }), 3);

          if (outcome.kind === "updated") {
            expect(
              outcome.row.locales.every(
                (code) => code !== null && /^[a-z]{2}$/.test(code),
              ),
            ).toBe(true);
            expect(outcome.row.locales).toContain(outcome.row.defaultLocale);
          }
        },
      ),
      { seed: 23_080_014, numRuns: 500 },
    );
  });

  it("does write, from a hand-edited line, the two things section 5 leaves open: a duplicated locale and the text 'null' as an address", () => {
    const duplicated = restoreOutcome(
      lineOf({ ...GOOD_BODY, locales: ["ro", "ro"] }),
      3,
    );
    const textNull = restoreOutcome(
      lineOf({ ...GOOD_BODY, notification_address: "null" }),
      3,
    );

    expect(duplicated.kind).toBe("updated");
    expect(
      storeAcceptsRow({
        locales: ["ro", "ro"],
        defaultLocale: "ro",
        displayName: "Acme",
        notificationAddress: null,
        usesDeploymentNotificationAddress: false,
        usesDeploymentShopPhone: false,
        usesDeploymentOrigin: false,
      }),
    ).toBe(false);
    expect(textNull).toMatchObject({
      kind: "updated",
      row: { notificationAddress: "null" },
    });
  });
});

describe("what the refusal of a wrong row count may say", () => {
  const ADDRESS = "owner.of.the.shop@private-mail.example";
  const NAME = "Kitchens Of Somebody";

  function row(address: string | null): Record<string, unknown> {
    return {
      organization_id: String(ORGANIZATION),
      locales: ["ro", "ru"],
      default_locale: "ro",
      display_name: NAME,
      notification_address: address,
      uses_deployment_notification_address: false,
      uses_deployment_shop_phone: false,
      uses_deployment_origin: false,
    };
  }

  function sourceAnswering(rows: readonly unknown[]) {
    const { executor } = newRecordingExecutor(ORGANIZATION, (statements) =>
      statements.map((_statement, index) => (index === 0 ? [] : rows)),
    );
    return createNeonPriceDashboardRowSource(asNeonExecutor(executor));
  }

  it("reads the one row it is given, and hands back the address untouched", async () => {
    expect(
      await sourceAnswering([row(ADDRESS)]).fetchOrganizationSettings(),
    ).toEqual(row(ADDRESS));
  });

  it.each([
    ["none", []],
    ["two", [row(ADDRESS), row("second@private-mail.example")]],
    ["three", [row(ADDRESS), row(null), row(ADDRESS)]],
  ])(
    "names the table and the count for %s rows, and not one value of any row it was handed",
    async (_label, rows) => {
      const failure = await rejectionOf(
        sourceAnswering(rows).fetchOrganizationSettings(),
      );

      if (!(failure instanceof Error)) throw new Error("not an error");
      const printed = `${String(failure)} ${JSON.stringify(failure)} ${failure.stack ?? ""}`;
      expect(printed).toContain("organization_settings");
      for (const secret of [ADDRESS, NAME, "private-mail"]) {
        expect(printed, secret).not.toContain(secret);
      }
      expect(failure.cause).toBeUndefined();
    },
  );

  it("refuses a reply whose one row is undefined as an unexpected answer, never as a row of undefined", async () => {
    const failure = await rejectionOf(
      sourceAnswering([undefined]).fetchOrganizationSettings(),
    );

    expect(failure).toBeInstanceOf(DashboardStoreError);
    expect(failure).toMatchObject({ failure: "unexpected-answer" });
  });
});
