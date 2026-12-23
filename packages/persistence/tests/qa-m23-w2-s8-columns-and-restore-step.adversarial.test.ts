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
  STEP,
  filledRestoreStep,
  lexedSql,
  restoreOutcome,
  statementsOf,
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

  it("takes the record's whole line once, as one literal cast to jsonb before its member is taken", () => {
    expect(STEP).toContain(
      "from (select '<record line, single quotes doubled>'::jsonb -> 'row' as saved) as file",
    );
    expect(STEP.match(/<[^<>]+>/g)).toEqual([
      ORGANIZATION_PLACEHOLDER,
      LINE_PLACEHOLDER,
      ORGANIZATION_PLACEHOLDER,
      ORGANIZATION_PLACEHOLDER,
    ]);
  });

  it("compares the record's own organization, as text, beside the key, in the one where", () => {
    expect(STEP.match(/\bwhere\b/g)).toHaveLength(1);
    expect(STEP).toMatch(
      / where organization_id = <organization id> and jsonb_typeof\(file\.saved -> 'notification_address'\) is not null and file\.saved ->> 'organization_id' = '<organization id>';$/,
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
    expect(SECTION).toContain("with every single quote doubled");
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

describe("the restore step, filled in as the runbook tells an operator to", () => {
  it("keeps a hostile record line inside one literal, so the block stays begin, context, update, over 400 records", () => {
    fc.assert(
      fc.property(
        hostileText,
        fc.option(hostileText, { nil: null }),
        (displayName, address) => {
          const line = lineOf({
            ...GOOD_BODY,
            display_name: displayName,
            notification_address: address,
          });

          const filled = filledRestoreStep(line, 3);
          const { literals, outside, isTerminated } = lexedSql(filled);

          expect(isTerminated).toBe(true);
          expect(literals.filter((literal) => literal === line)).toHaveLength(
            1,
          );
          expect(statementsOf(filled)).toHaveLength(3);
          expect(outside).not.toMatch(/--|\/\*/);
        },
      ),
      { seed: 23_080_011, numRuns: 400 },
    );
  });

  it("is a longer program when one single quote is left single, which is why the rule is load-bearing", () => {
    const line = lineOf({
      ...GOOD_BODY,
      display_name: "x'; delete from organization_settings; --",
    });

    expect(statementsOf(filledRestoreStep(line, 3))).toHaveLength(3);
    expect(
      statementsOf(filledRestoreStep(line, 3, (value) => value)).length,
    ).toBeGreaterThan(3);
  });

  it("keeps a backslash as the line spells it only while standard_conforming_strings is on, which Neon's default is", () => {
    const line = lineOf({ ...GOOD_BODY, display_name: 'back\\slash "quoted"' });
    const filled = filledRestoreStep(line, 3);

    expect(lexedSql(filled).literals).toContain(line);
    expect(lexedSql(filled, true).literals).not.toContain(line);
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
