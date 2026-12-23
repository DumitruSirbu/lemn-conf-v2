import { judgeSubdomain } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import { executableStatementsOf } from "../src/migration-safety.js";
import {
  holdNameStatements,
  INSERT_COLUMNS,
  isNameHeldStatement,
  pruneExpiredSignUpsStatement,
} from "../src/provisioning-sign-up-store-statements.js";
import { SIGN_UP_LIFETIME_HOURS } from "../src/provisioning-sign-up-store.js";
import type { NewSignUp } from "../src/provisioning-sign-up-store.js";
import { LOCALE_COUNT } from "../src/organization-field-bounds.js";
import {
  LANGUAGES_ONCE_SOURCE,
  PROCESS_ROW_RULES,
  TABLE_ROW_RULES,
  TOKEN_HASH_PATTERN,
} from "../src/sign-up-row-rules.js";
import { recordedStatement } from "./support/recording-scoped-executor.js";
import {
  adr0201Text,
  COLUMNS_THE_NOTES_REMOVE,
  flat,
  grantsOfDecisionTwo,
  parseInsert,
  splitAtTopLevelCommas,
  theBatchFor,
} from "./support/qa-m23-w4-early-support.js";
import { shippedMigrationText } from "./support/provisioning-migration-text.js";

/**
 * How `organization_signups` (migration `0059`) agrees with what is written against it, read from the migrations' text
 * and the statements, with no database: `INSERT_COLUMNS`, the provisioning statements, the grants of ADR 0201 and the
 * rules of `sign-up-row-rules.ts`. The copied columns are not retyped here: they are read from the batch's own inserts,
 * and each check of the three target tables that a copied value meets is read from the migrations and held against the
 * table's own check. A check the target gains later, or a copy the batch gains, turns a test here red.
 */
const SIGN_UPS = "organization_signups";
const TARGET_TABLES = ["organizations", "accounts", "organization_settings"];
const COLUMNS_NOT_WRITTEN_BY_THE_FORM = [
  "created_at",
  "consumed_at",
  "organization_id",
];

const text = shippedMigrationText();
const executable = readMigrationFiles()
  .flatMap(({ sql }) => executableStatementsOf(sql))
  .join("\n");
const signUpColumns = [...text.columnsOf(SIGN_UPS)];

function flatExpression(expression: string | undefined): string {
  return (expression ?? "").replace(/\s+/g, " ").trim();
}

/** The names of the named checks of a table, in the order the migrations first state them. */
function namedChecksOf(table: string): string[] {
  const found = executable.matchAll(
    new RegExp(`constraint (${table}_[a-z0-9_]+)\\s+check\\s*\\(`, "g"),
  );
  return [...new Set([...found].map((match) => match[1] ?? ""))].filter(
    (name) => text.checkExpression(name) !== undefined,
  );
}

function mentions(expression: string, column: string): boolean {
  return new RegExp(`\\b${column}\\b`).test(expression);
}

/** The expression with each copied column of the target named as the sign-up table names it. */
function asTheSignUpTableNamesIt(
  expression: string,
  columnMap: ReadonlyMap<string, string>,
): string {
  let renamed = ` ${flatExpression(expression)} `;
  for (const [targetColumn, signUpColumn] of columnMap) {
    renamed = renamed.replace(
      new RegExp(`\\b${targetColumn}\\b`, "g"),
      `\u0000${signUpColumn}`,
    );
  }
  return renamed.replaceAll("\u0000", "").trim();
}

interface Copy {
  readonly table: string;
  readonly targetColumn: string;
  readonly signUpColumn: string;
}

/** Every column the batch fills with a bare `s.<column>` of the sign-up row, read from the batch's own inserts. */
async function copiesOfTheBatch(): Promise<Copy[]> {
  const copies: Copy[] = [];
  for (const statement of await theBatchFor()) {
    const insert = parseInsert(flat(statement));
    if (insert?.source !== "select") continue;
    const list = insert.text
      .slice(insert.text.indexOf(" select ") + " select ".length)
      .split(` from ${SIGN_UPS} s`)[0];
    for (const [index, expression] of splitAtTopLevelCommas(
      list ?? "",
    ).entries()) {
      const signUpColumn = /^s\.(\w+)$/.exec(expression)?.[1];
      const targetColumn = insert.columns[index];
      if (signUpColumn !== undefined && targetColumn !== undefined) {
        copies.push({ table: insert.table, targetColumn, signUpColumn });
      }
    }
  }
  return copies;
}

function columnMapOf(
  copies: readonly Copy[],
  table: string,
): ReadonlyMap<string, string> {
  return new Map(
    copies
      .filter((copy) => copy.table === table)
      .map(({ targetColumn, signUpColumn }) => [targetColumn, signUpColumn]),
  );
}

/** The checks of a target table that a copied value meets, by name. */
function checksMeetingACopy(table: string, copies: readonly Copy[]): string[] {
  const copied = [...columnMapOf(copies, table).keys()];
  return namedChecksOf(table).filter((name) =>
    copied.some((column) =>
      mentions(flatExpression(text.checkExpression(name)), column),
    ),
  );
}

const SIGN_UP_CHECK_EXPRESSIONS = namedChecksOf(SIGN_UPS).map((name) =>
  flatExpression(text.checkExpression(name)),
);

describe("the values the batch copies from a sign-up row", () => {
  it("are these nine, read from the batch's own inserts and not retyped from the table", async () => {
    const copies = await copiesOfTheBatch();

    expect(
      copies.map(
        ({ table, targetColumn, signUpColumn }) =>
          `${signUpColumn} -> ${table}.${targetColumn}`,
      ),
    ).toEqual([
      "slug -> organizations.slug",
      "display_name -> organizations.display_name",
      "email -> accounts.email",
      "email_normal_form -> accounts.email_normal_form",
      "default_locale -> accounts.locale",
      "locales -> organization_settings.locales",
      "default_locale -> organization_settings.default_locale",
      "display_name -> organization_settings.display_name",
      "email -> organization_settings.notification_address",
    ]);
  });

  it("are all columns of the table", async () => {
    for (const { signUpColumn } of await copiesOfTheBatch()) {
      expect(signUpColumns).toContain(signUpColumn);
    }
  });
});

describe("each check of a target table that a copied value meets is also a check of the sign-up table, as strict", () => {
  it("finds the nine checks that the three target tables hold on those values", async () => {
    const copies = await copiesOfTheBatch();

    expect(
      TARGET_TABLES.flatMap((table) => checksMeetingACopy(table, copies)),
    ).toEqual([
      "organizations_slug_is_a_dns_label",
      "organizations_display_name_length",
      "accounts_email_length",
      "accounts_email_normal_form_length",
      "accounts_locale_shape",
      "organization_settings_locales_shape",
      "organization_settings_display_name_length",
      "organization_settings_notification_address_length",
      "organization_settings_default_is_offered",
    ]);
  });

  it("holds each one's expression, with the copied columns renamed, among the sign-up table's own checks", async () => {
    const copies = await copiesOfTheBatch();
    const missing: string[] = [];

    for (const table of TARGET_TABLES) {
      const map = columnMapOf(copies, table);
      for (const name of checksMeetingACopy(table, copies)) {
        const expected = asTheSignUpTableNamesIt(
          text.checkExpression(name) ?? "",
          map,
        );
        if (!SIGN_UP_CHECK_EXPRESSIONS.includes(expected)) {
          missing.push(`${name}: ${expected}`);
        }
      }
    }

    expect(missing).toEqual([]);
  });

  it("can fail: a target check that loosens, or gains a bound, no longer has its twin", () => {
    const loosened = asTheSignUpTableNamesIt(
      "char_length(email) between 3 and 255",
      new Map([["email", "email"]]),
    );

    expect(SIGN_UP_CHECK_EXPRESSIONS).not.toContain(loosened);
    expect(SIGN_UP_CHECK_EXPRESSIONS).toContain(
      asTheSignUpTableNamesIt(
        "char_length(notification_address) between 3 and 254",
        new Map([["notification_address", "email"]]),
      ),
    );
  });

  it("counts the checks of each target table by name only: no check of these tables is written without a constraint name", () => {
    for (const table of TARGET_TABLES) {
      const statementsOfTable = executableStatementsOf(
        readMigrationFiles()
          .map(({ sql }) => sql)
          .join("\n"),
      ).filter((statement) =>
        new RegExp(
          `^(?:create table (?:if not exists )?|alter table )${table}\\b`,
        ).test(statement),
      );
      const all = statementsOfTable.join(" ").match(/\bcheck\s*\(/g) ?? [];
      const named =
        statementsOfTable.join(" ").match(/constraint \w+\s+check\s*\(/g) ?? [];

      expect(all.length, table).toBe(named.length);
    }
  });
});

describe("the checks of the sign-up table that no target table has", () => {
  it("are the product's own limits, the token hash, the week's bound on the expiry, the two-way rule and the distinct languages: each is stricter than the targets, and none is a copy of one", async () => {
    const copies = await copiesOfTheBatch();
    const twinned = new Set<string>();
    for (const table of TARGET_TABLES) {
      const map = columnMapOf(copies, table);
      for (const name of checksMeetingACopy(table, copies)) {
        twinned.add(
          asTheSignUpTableNamesIt(text.checkExpression(name) ?? "", map),
        );
      }
    }

    expect(
      namedChecksOf(SIGN_UPS).filter(
        (name) => !twinned.has(flatExpression(text.checkExpression(name))),
      ),
    ).toEqual([
      "organization_signups_token_hash_is_sha256",
      "organization_signups_slug_length",
      "organization_signups_slug_has_no_label_marker",
      "organization_signups_locales_are_distinct",
      "organization_signups_expires_within_a_week",
      "organization_signups_consumption_is_two_way",
    ]);
  });

  it("bound the expiry by a week that the code's own lifetime stays within, so a change of the lifetime up to the week needs no migration", () => {
    const expression = flatExpression(
      text.checkExpression("organization_signups_expires_within_a_week"),
    );
    const hours = /^expires_at <= created_at \+ interval '(\d+) hours'$/.exec(
      expression,
    )?.[1];

    expect(hours, expression).toBeDefined();
    expect(SIGN_UP_LIFETIME_HOURS).toBeGreaterThan(0);
    expect(SIGN_UP_LIFETIME_HOURS).toBeLessThanOrEqual(Number(hours));
  });

  it("refuse, in the distinct-languages check, exactly the lists the process rule refuses: a language named twice, for every list the languages check allows", () => {
    const distinct = flatExpression(
      text.checkExpression("organization_signups_locales_are_distinct"),
    );
    const languages = ["ro", "ru", "en", "de", "fr", "it", "es", "pl"];
    const most = LOCALE_COUNT.most;
    const lists = [
      ["ro"],
      ["ro", "ro"],
      ["ro", "ru"],
      ["ro", "ru", "ro"],
      ["ro", "ru", "en", "ro"],
      ["ru", "ro", "ro", "en"],
      languages,
      [...languages.slice(0, most - 1), "ro"],
      [languages[0] ?? "", ...languages.slice(1, most - 1), languages[0] ?? ""],
    ];

    expect(most).toBe(languages.length);
    for (const list of lists) {
      const hasRepeat = new Set(list).size !== list.length;
      const isRefused = !isDistinctByCheck(distinct, list);

      expect(isRefused, list.join(",")).toBe(hasRepeat);
      expect(
        PROCESS_ROW_RULES.find(
          ({ source }) => source === LANGUAGES_ONCE_SOURCE,
        )?.isMetBy({ ...aSignUp(), locales: list }),
        list.join(","),
      ).toBe(!hasRepeat);
    }
  });
});

/**
 * The check's own comparisons, read from its text and applied to a list that starts at 1: each `not (locales[i] = any
 * (locales[a:b]))` is false when the i-th language is among positions a to b, and a slice past the end is empty.
 */
function isDistinctByCheck(
  expression: string,
  list: readonly string[],
): boolean {
  return [
    ...expression.matchAll(
      /not \(locales\[(\d+)\] = any \(locales\[(\d+):(\d+)\]\)\)/g,
    ),
  ].every((found) => {
    const [position, from, to] = [found[1], found[2], found[3]].map(Number);
    const slice = list.slice((from ?? 1) - 1, to);
    const element = list[(position ?? 1) - 1];
    return element === undefined || !slice.includes(element);
  });
}

describe("the columns the form writes", () => {
  it("are INSERT_COLUMNS: the table's columns but created_at, consumed_at and organization_id, in the table's order", () => {
    expect([...INSERT_COLUMNS]).toEqual(
      signUpColumns.filter(
        (column) => !COLUMNS_NOT_WRITTEN_BY_THE_FORM.includes(column),
      ),
    );
  });

  it("are the INSERT grant of ADR 0201 decision 6 without the columns its dated notes remove", () => {
    expect(
      listedBy(decisionSixText(), "INSERT").filter(
        (column) => !COLUMNS_THE_NOTES_REMOVE.includes(column),
      ),
    ).toEqual([...INSERT_COLUMNS]);
    expect(adr0201Text()).toContain("has no `password_hash` column");
  });

  it("are written by the hold's insert and by no other statement of the form", () => {
    const written = allStatementsOfTheForm()
      .map(flatText)
      .flatMap((statement) =>
        [
          ...statement.matchAll(
            /insert into organization_signups \(([^)]*)\)/g,
          ),
        ].map((match) =>
          (match[1] ?? "").split(",").map((column) => column.trim()),
        ),
      );

    expect(written).toEqual([[...INSERT_COLUMNS]]);
  });

  it("are NewSignUp's fields, less the expiry the store computes, and each field has its column", () => {
    const fields = Object.keys(aSignUp()).map(toSnakeCase);

    expect(fields).toEqual(
      signUpColumns.filter(
        (column) =>
          ![...COLUMNS_NOT_WRITTEN_BY_THE_FORM, "expires_at"].includes(column),
      ),
    );
    expect(INSERT_COLUMNS).toEqual([...fields, "expires_at"]);
  });
});

describe("the columns the form reads, against the SELECT grant of decision 6", () => {
  it("are slug, expires_at and consumed_at, and the grant lists exactly those three", () => {
    expect(listedBy(decisionSixText(), "SELECT")).toEqual([
      "slug",
      "expires_at",
      "consumed_at",
    ]);
    expect(readColumnsOfTheForm().sort()).toEqual(
      ["consumed_at", "expires_at", "slug"].sort(),
    );
  });

  it("are all columns of the table", () => {
    for (const column of listedBy(decisionSixText(), "SELECT")) {
      expect(signUpColumns).toContain(column);
    }
  });

  it("never include an address, a token hash or an id: the form cannot read back what it wrote", () => {
    const readable = listedBy(decisionSixText(), "SELECT");

    for (const column of ["email", "email_normal_form", "token_hash", "id"]) {
      expect(readable).not.toContain(column);
    }
  });
});

describe("the provisioning statements, against decision 2's grants for the table", () => {
  const grants = grantsOfDecisionTwo().get(SIGN_UPS);

  it("are held to a SELECT list and an UPDATE list that name only columns of the table, and no password or terms version", () => {
    const selectable = grants?.get("SELECT") ?? [];
    const updatable = grants?.get("UPDATE") ?? [];

    expect(selectable.length).toBeGreaterThan(0);
    for (const column of [...selectable, ...updatable]) {
      expect(signUpColumns, column).toContain(column);
    }
    expect(
      [...selectable, ...updatable].filter((column) =>
        /password|consent/.test(column),
      ),
    ).toEqual([]);
  });

  it("copy and guard only columns the role may select, and update only columns it may update", async () => {
    const statements = (await theBatchFor()).map(flat);
    const selectable = grants?.get("SELECT") ?? [];
    const updatable = grants?.get("UPDATE") ?? [];
    const consume = statements.at(-1) ?? "";
    const updated = [
      ...(/ set (.*) where /.exec(consume)?.[1] ?? "").matchAll(
        /(?:^|, )(\w+) =/g,
      ),
    ].map((match) => match[1] ?? "");
    const read = statements
      .filter((statement) => statement.includes(SIGN_UPS))
      .flatMap((statement) => columnsReadIn(statement));

    expect(consume).toMatch(/^update organization_signups set /);
    expect(updated.sort()).toEqual(
      ["consumed_at", "email", "email_normal_form", "organization_id"].sort(),
    );
    expect(updated.filter((column) => !updatable.includes(column))).toEqual([]);
    expect(
      [...new Set(read)].filter((column) => !selectable.includes(column)),
    ).toEqual([]);
  });
});

describe("the rules of sign-up-row-rules.ts, against the table", () => {
  it("are, for the table rules, exactly the checks of the target tables that a copied value meets", async () => {
    const copies = await copiesOfTheBatch();
    const met = TARGET_TABLES.flatMap((table) =>
      checksMeetingACopy(table, copies),
    );

    expect(TABLE_ROW_RULES.map(({ source }) => source).sort()).toEqual(
      [...met].sort(),
    );
  });

  it("hold, for the token hash, the pattern the table checks", () => {
    expect(
      flatExpression(
        text.checkExpression("organization_signups_token_hash_is_sha256"),
      ),
    ).toBe(`token_hash ~ '${TOKEN_HASH_PATTERN.source}'`);
    expect(PROCESS_ROW_RULES.map(({ source }) => source)).toContain(
      "the token hash: 64 lower-case hex characters",
    );
  });

  it.each([
    "acme",
    "abc",
    "ab",
    "a",
    "a".repeat(40),
    "a".repeat(41),
    "a-b-c",
    "ab--cd",
    "a--bcd",
    "xn--abc",
    "-abc",
    "abc-",
    "ACME",
    "a_b",
    "a.b",
    "",
    "0123456789",
    "a".repeat(63),
  ])(
    "accepts no slug the form's judgement accepts and the table's three slug checks refuse: %j",
    (slug) => {
      const isJudgedAcceptable = judgeSubdomain(slug).ok;

      expect(isJudgedAcceptable ? tableAcceptsSlug(slug) : true).toBe(true);
    },
  );
});

function tableAcceptsSlug(slug: string): boolean {
  const label = patternOf("organization_signups_slug_is_a_dns_label");
  const marker = patternOf("organization_signups_slug_has_no_label_marker");
  const [least, most] = [
    ...flatExpression(
      text.checkExpression("organization_signups_slug_length"),
    ).matchAll(/\d+/g),
  ].map((match) => Number(match[0]));
  const length = Array.from(slug).length;
  return (
    label.test(slug) &&
    !marker.test(slug) &&
    length >= (least ?? 0) &&
    length <= (most ?? 0)
  );
}

function patternOf(constraint: string): RegExp {
  const source = /'([^']*)'/.exec(text.checkExpression(constraint) ?? "")?.[1];
  if (source === undefined) throw new Error(`${constraint} holds no pattern`);
  return new RegExp(source);
}

function aSignUp(): NewSignUp {
  return {
    id: "signUpTableAgreement1",
    tokenHash: "0123456789abcdef".repeat(4),
    slug: "acme",
    displayName: "Acme",
    email: "owner@acme.example.test",
    emailNormalForm: "owner@acme.example.test",
    locales: ["ro", "ru"],
    defaultLocale: "ro",
  };
}

function toSnakeCase(name: string): string {
  return name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

function flatText(statement: { readonly text: string }): string {
  return statement.text.replace(/\s+/g, " ").trim().toLowerCase();
}

/** The form's own statements, built with the recording tag and no database. */
function holdStatementsOfTheForm(): readonly [
  { readonly text: string },
  { readonly text: string },
] {
  return holdNameStatements(recordedStatement, aSignUp());
}

function allStatementsOfTheForm(): { readonly text: string }[] {
  return [
    ...holdStatementsOfTheForm(),
    isNameHeldStatement(recordedStatement, "acme"),
    pruneExpiredSignUpsStatement(recordedStatement),
  ];
}

/** The columns a statement reads outside the list an insert names: its where, returning and select parts. */
function columnsReadIn(statement: string): string[] {
  const withoutInsertList = statement.replace(
    /insert into \w+ \([^)]*\)/,
    "insert into",
  );
  return signUpColumns.filter((column) => mentions(withoutInsertList, column));
}

function readColumnsOfTheForm(): string[] {
  return [
    ...new Set(
      allStatementsOfTheForm().flatMap((statement) =>
        columnsReadIn(flatText(statement)),
      ),
    ),
  ];
}

/** The text of decision 6's `app_designs` list: from its heading to the dated note on the password. */
function decisionSixText(): string {
  const adr = adr0201Text().replace(/\s+/g, " ");
  const start = adr.indexOf("**`app_designs` on `organization_signups`:**");
  const end = adr.indexOf("### Dated note, 2026-12-23: Q15");
  if (start === -1 || end === -1) throw new Error("decision 6 not found");
  return adr.slice(start, end);
}

function listedBy(section: string, privilege: "INSERT" | "SELECT"): string[] {
  const list = new RegExp(`\`${privilege} \\(([^)]*)\\)`).exec(section)?.[1];
  if (list === undefined) throw new Error(`no ${privilege} list in decision 6`);
  return list.split(",").map((column) => column.trim());
}
