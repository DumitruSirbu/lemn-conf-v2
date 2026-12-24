import { readFileSync } from "node:fs";
import { join } from "node:path";

import { isSubdomainShape } from "@lemnaria/configurator-domain";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import { readableSettingsOf } from "../src/organization-settings.js";
import { INSERT_COLUMNS } from "../src/provisioning-sign-up-store-statements.js";
import { readingOfLink, settleLink } from "../src/provisioning-store.js";
import type {
  LinkReading,
  SettlementReads,
  SignUpRowState,
} from "../src/provisioning-store.js";
import {
  TOKEN_HASH_PATTERN,
  tableRulesBrokenBy,
} from "../src/sign-up-row-rules.js";
import type { NewSignUp } from "../src/provisioning-sign-up-store.js";
import {
  foreignKeyCensusFindings,
  type ConstraintRow,
} from "./support/m18-contract-catalogue.js";
import {
  adr0201Text,
  COLUMNS_THE_NOTES_REMOVE,
} from "./support/qa-m23-w4-early-support.js";
import { shippedMigrationText } from "./support/provisioning-migration-text.js";

/**
 * M23 W4, migration `0059` (the sign-up table), adversarial. Nothing here opens a database, so every statement about
 * what PostgreSQL does is an INFERENCE from its documented semantics, and is marked so: a check passes a row when it is
 * true or unknown; AND and OR are three-valued; a CHECK's top-level conjuncts are tried in the order written and stop at
 * the first false; the checks of a table are tried in the alphabetical order of their names; `.` matches a newline and
 * `$` only the end of the string in the default regex mode.
 *
 * The checks are READ FROM THE MIGRATION'S TEXT and evaluated by a small model of those semantics (`evaluate`), which
 * throws on any form it does not model, so a new form in the file is not passed by being unread. Four things follow:
 * the table against the code that writes it and the tables it feeds, swept; each case of the live file against the check
 * it names, offline; the live file's names against the migration's; and `readingOfLink` read directly.
 */
const FILE_NAME = "0059_create_organization_signups.sql";
const text = shippedMigrationText();
const migrationSql = (() => {
  const found = readMigrationFiles().find(
    (migration) => migration.fileName === FILE_NAME,
  );
  if (found === undefined) throw new Error(`no migration named ${FILE_NAME}`);
  return found.sql;
})();

// ---------------------------------------------------------------------------------------------------------------------
// A model of the semantics a CHECK expression of this file meets
// ---------------------------------------------------------------------------------------------------------------------

type Truth = boolean | null;

interface SqlArray {
  readonly elements: readonly (string | null)[];
  /** `array_ndims`: 1 or more; an empty array has none. */
  readonly dimensions: number;
  /** `array_lower(a, 1)`, 1 unless the literal says otherwise (`[0:1]={ro,ru}`); an empty array has none. */
  readonly lowerBound?: number;
}

type SqlValue = string | SqlArray | null;
type Environment = Readonly<Record<string, SqlValue>>;

function listOf(...elements: (string | null)[]): SqlArray {
  return { elements, dimensions: elements.length === 0 ? 0 : 1 };
}

function anyOf(values: readonly Truth[]): Truth {
  if (values.includes(true)) return true;
  return values.includes(null) ? null : false;
}

/** Whether a check refuses: only a false does; an unknown passes the row. */
function refuses(expression: string, environment: Environment): boolean {
  return evaluate(expression, environment) === false;
}

function evaluate(expression: string, environment: Environment): Truth {
  const flat = expression
    .replace(/\s+/g, " ")
    .trim()
    .replace(/between (\d+) and (\d+)/g, "between $1 .. $2");
  return truthOf(flat, environment);
}

function truthOf(expression: string, environment: Environment): Truth {
  const inner = withoutOuterParentheses(expression);
  if (inner !== expression) return truthOf(inner, environment);
  const alternatives = splitAtTopLevel(expression, "or");
  if (alternatives.length > 1) {
    return anyOf(alternatives.map((part) => truthOf(part, environment)));
  }
  const conjuncts = splitAtTopLevel(expression, "and");
  if (conjuncts.length > 1) return conjunction(conjuncts, environment);
  return atomTruth(expression, environment);
}

/** Left to right, and the first false ends it: a later conjunct that would raise is never reached. */
function conjunction(
  conjuncts: readonly string[],
  environment: Environment,
): Truth {
  let isUnknown = false;
  for (const conjunct of conjuncts) {
    const truth = truthOf(conjunct, environment);
    if (truth === false) return false;
    if (truth === null) isUnknown = true;
  }
  return isUnknown ? null : true;
}

function withoutOuterParentheses(expression: string): string {
  if (!expression.startsWith("(")) return expression;
  let depth = 0;
  let isQuoted = false;
  for (let index = 0; index < expression.length; index += 1) {
    const character = expression.charAt(index);
    if (character === "'") isQuoted = !isQuoted;
    if (isQuoted) continue;
    if (character === "(") depth += 1;
    if (character === ")") depth -= 1;
    if (depth === 0) {
      return index === expression.length - 1
        ? expression.slice(1, -1).trim()
        : expression;
    }
  }
  return expression;
}

function splitAtTopLevel(expression: string, word: "and" | "or"): string[] {
  const parts: string[] = [];
  let depth = 0;
  let isQuoted = false;
  let start = 0;
  for (let index = 0; index < expression.length; index += 1) {
    const character = expression.charAt(index);
    if (character === "'") isQuoted = !isQuoted;
    if (isQuoted) continue;
    if (character === "(") depth += 1;
    if (character === ")") depth -= 1;
    if (depth === 0 && expression.startsWith(` ${word} `, index)) {
      parts.push(expression.slice(start, index).trim());
      start = index + word.length + 2;
    }
  }
  parts.push(expression.slice(start).trim());
  return parts;
}

function arrayNamed(name: string, environment: Environment): SqlArray | null {
  const value = environment[name];
  if (value === undefined) throw new Error(`no column ${name} in the row`);
  if (value === null) return null;
  if (typeof value === "string") throw new Error(`${name} is not an array`);
  return value;
}

/** A text operand: a column, or `array_to_string(column, ',')`, which skips a null element. */
function textOf(operand: string, environment: Environment): string | null {
  const joined = /^array_to_string\((\w+), ','\)$/.exec(operand);
  if (joined?.[1] !== undefined) {
    const array = arrayNamed(joined[1], environment);
    return array === null
      ? null
      : array.elements.filter((element) => element !== null).join(",");
  }
  const value = environment[operand];
  if (value === undefined) throw new Error(`no column ${operand} in the row`);
  if (typeof value === "object" && value !== null) {
    throw new Error(`${operand} is an array, not text`);
  }
  return value;
}

function charactersIn(value: string): number {
  return Array.from(value).length;
}

function isBetween(count: number | null, least: string, most: string): Truth {
  if (count === null) return null;
  return count >= Number(least) && count <= Number(most);
}

function atomTruth(atom: string, environment: Environment): Truth {
  const nullTest = /^(\w+) is (not )?null$/.exec(atom);
  if (nullTest?.[1] !== undefined) {
    const value = environment[nullTest[1]];
    if (value === undefined) throw new Error(`no column ${nullTest[1]}`);
    return nullTest[2] === undefined ? value === null : value !== null;
  }
  const noNullElement = /^array_position\((\w+), null\) is null$/.exec(atom);
  if (noNullElement?.[1] !== undefined) {
    const array = arrayNamed(noNullElement[1], environment);
    if (array === null) return true;
    if (array.dimensions > 1) {
      throw new Error("0A000: searching in a multidimensional array");
    }
    return !array.elements.includes(null);
  }
  const matches = /^(.+?) (!~|~) '((?:[^']|'')*)'$/.exec(atom);
  if (matches?.[1] !== undefined && matches[3] !== undefined) {
    return patternTruth(
      matches[1],
      matches[2] === "~",
      matches[3],
      environment,
    );
  }
  return arithmeticTruth(atom, environment);
}

function patternTruth(
  operand: string,
  isPositive: boolean,
  quotedPattern: string,
  environment: Environment,
): Truth {
  const subject = textOf(operand, environment);
  if (subject === null) return null;
  const isMatch = new RegExp(quotedPattern.replaceAll("''", "'"), "s").test(
    subject,
  );
  return isPositive ? isMatch : !isMatch;
}

/**
 * The distinct-languages check's two forms (INFERENCE from the documented semantics of array subscripts): the lower
 * bound is stated, and `locales[i] = any (locales[a:b])` is false against an empty slice (a range past the end), unknown
 * for a null left side against a non-empty one, and, for an array of more than one dimension, unknown: a single
 * subscript of it is null.
 */
function distinctnessTruth(
  atom: string,
  environment: Environment,
): Truth | undefined {
  const lower = /^array_lower\((\w+), 1\) = 1$/.exec(atom);
  if (lower?.[1] !== undefined) {
    const array = arrayNamed(lower[1], environment);
    if (array === null || array.dimensions === 0) return null;
    return (array.lowerBound ?? 1) === 1;
  }
  const negated = /^not \((\w+)\[(\d+)\] = any \(\1\[(\d+):(\d+)\]\)\)$/.exec(
    atom,
  );
  if (negated?.[1] === undefined) return undefined;
  const array = arrayNamed(negated[1], environment);
  if (array === null) return null;
  const [position, from, to] = [negated[2], negated[3], negated[4]].map(Number);
  if (array.dimensions > 1) return null;
  const slice = array.elements.slice((from ?? 1) - 1, to);
  if (slice.length === 0) return true;
  const element = array.elements[(position ?? 1) - 1] ?? null;
  const isAmong = equalsAnyElement(element, { ...array, elements: slice });
  return isAmong === null ? null : !isAmong;
}

function arithmeticTruth(atom: string, environment: Environment): Truth {
  const distinctness = distinctnessTruth(atom, environment);
  if (distinctness !== undefined) return distinctness;
  const length = /^char_length\((.+)\) between (\d+) \.\. (\d+)$/.exec(atom);
  if (length?.[1] !== undefined) {
    const subject = textOf(length[1], environment);
    return isBetween(
      subject === null ? null : charactersIn(subject),
      length[2] ?? "",
      length[3] ?? "",
    );
  }
  const count = /^cardinality\((\w+)\) between (\d+) \.\. (\d+)$/.exec(atom);
  if (count?.[1] !== undefined) {
    const array = arrayNamed(count[1], environment);
    return isBetween(
      array === null ? null : array.elements.length,
      count[2] ?? "",
      count[3] ?? "",
    );
  }
  const dimensions = /^array_ndims\((\w+)\) = 1$/.exec(atom);
  if (dimensions?.[1] !== undefined) {
    const array = arrayNamed(dimensions[1], environment);
    return array === null || array.dimensions === 0
      ? null
      : array.dimensions === 1;
  }
  const joinedLength =
    /^char_length\(array_to_string\((\w+), ','\)\) = 3 \* cardinality\(\1\) - 1$/.exec(
      atom,
    );
  if (joinedLength?.[1] !== undefined) {
    const array = arrayNamed(joinedLength[1], environment);
    if (array === null) return null;
    const joined = textOf(
      `array_to_string(${joinedLength[1]}, ',')`,
      environment,
    );
    return charactersIn(joined ?? "") === 3 * array.elements.length - 1;
  }
  const anyElement = /^(\w+) = any \((\w+)\)$/.exec(atom);
  if (anyElement?.[1] !== undefined && anyElement[2] !== undefined) {
    return equalsAnyElement(
      textOf(anyElement[1], environment),
      arrayNamed(anyElement[2], environment),
    );
  }
  const withinInterval = /^(\w+) <= (\w+) \+ interval '(\d+) hours'$/.exec(
    atom,
  );
  if (withinInterval !== null) {
    return withinIntervalTruth(withinInterval, environment);
  }
  throw new Error(`a check form this model does not read: ${atom}`);
}

const MS_PER_HOUR = 3_600_000;

/** A timestamptz operand as milliseconds; `infinity` is greater than every instant; null is unknown. */
function instantOf(name: string, environment: Environment): number | null {
  const value = environment[name];
  if (value === undefined) throw new Error(`no column ${name} in the row`);
  if (value === null) return null;
  if (typeof value !== "string") throw new Error(`${name} is not a timestamp`);
  return value === "infinity" ? Number.POSITIVE_INFINITY : Date.parse(value);
}

/** `later <= earlier + interval 'n hours'`: unknown when either column is null (INFERENCE: null arithmetic is null). */
function withinIntervalTruth(
  found: RegExpExecArray,
  environment: Environment,
): Truth {
  const [, later = "", earlier = "", hours = ""] = found;
  const laterMs = instantOf(later, environment);
  const earlierMs = instantOf(earlier, environment);
  if (laterMs === null || earlierMs === null) return null;
  return laterMs <= earlierMs + Number(hours) * MS_PER_HOUR;
}

function equalsAnyElement(value: string | null, array: SqlArray | null): Truth {
  if (value === null || array === null) return null;
  if (array.elements.includes(value)) return true;
  return array.elements.includes(null) ? null : false;
}

// ---------------------------------------------------------------------------------------------------------------------
// The sign-up table's checks, as the file writes them
// ---------------------------------------------------------------------------------------------------------------------

const SIGN_UP_CHECK_NAMES: readonly string[] = [
  ...migrationSql.matchAll(/constraint (organization_signups_\w+)\s+check\b/g),
]
  .map((found) => found[1] ?? "")
  .sort();

const expressionsByName = new Map<string, string>();

function expressionOf(name: string): string {
  const known = expressionsByName.get(name);
  if (known !== undefined) return known;
  const expression = text.checkExpression(name);
  if (expression === undefined) throw new Error(`no check named ${name}`);
  expressionsByName.set(name, expression);
  return expression;
}

/** The names of the checks that refuse a row, in the order PostgreSQL tries them (alphabetical; INFERENCE). */
function refusingChecks(environment: Environment): string[] {
  return SIGN_UP_CHECK_NAMES.filter((name) =>
    refuses(expressionOf(name), environment),
  );
}

interface Row {
  readonly slug: string;
  readonly displayName: string;
  readonly email: string | null;
  readonly emailNormalForm: string | null;
  readonly locales: SqlArray;
  readonly defaultLocale: string;
  readonly tokenHash: string;
  readonly consumedAt: string | null;
  readonly organizationId: string | null;
  readonly createdAt: string;
  readonly expiresAt: string;
}

const ADDRESS = "owner@acme.example.test";
const A_TOKEN_HASH = "0123456789abcdef".repeat(4);

const PLAIN_ROW: Row = {
  slug: "acme",
  displayName: "Acme",
  email: ADDRESS,
  emailNormalForm: ADDRESS,
  locales: listOf("ro", "ru"),
  defaultLocale: "ro",
  tokenHash: A_TOKEN_HASH,
  consumedAt: null,
  organizationId: null,
  createdAt: "2026-12-24T10:00:00Z",
  expiresAt: "2026-12-25T10:00:00Z",
};

function environmentOf(row: Row): Environment {
  return {
    id: "a".repeat(21),
    token_hash: row.tokenHash,
    slug: row.slug,
    display_name: row.displayName,
    email: row.email,
    email_normal_form: row.emailNormalForm,
    locales: row.locales,
    default_locale: row.defaultLocale,
    consumed_at: row.consumedAt,
    organization_id: row.organizationId,
    created_at: row.createdAt,
    expires_at: row.expiresAt,
  };
}

const CHECK = {
  tokenHash: "organization_signups_token_hash_is_sha256",
  slugLabel: "organization_signups_slug_is_a_dns_label",
  slugLength: "organization_signups_slug_length",
  slugMarker: "organization_signups_slug_has_no_label_marker",
  displayName: "organization_signups_display_name_length",
  email: "organization_signups_email_length",
  emailNormalForm: "organization_signups_email_normal_form_length",
  locales: "organization_signups_locales_shape",
  localesDistinct: "organization_signups_locales_are_distinct",
  defaultLocale: "organization_signups_default_locale_shape",
  defaultOffered: "organization_signups_default_is_offered",
  expiresWithinAWeek: "organization_signups_expires_within_a_week",
  twoWay: "organization_signups_consumption_is_two_way",
} as const;

describe("the model of a check reads the file's own forms, and nothing it does not model", () => {
  it("reads every one of the thirteen checks of the file", () => {
    expect(SIGN_UP_CHECK_NAMES).toEqual(Object.values(CHECK).sort());
    for (const name of SIGN_UP_CHECK_NAMES) {
      expect(
        () => evaluate(expressionOf(name), environmentOf(PLAIN_ROW)),
        name,
      ).not.toThrow();
    }
  });

  it("passes the plain row on every check, and a null is unknown, which passes", () => {
    expect(refusingChecks(environmentOf(PLAIN_ROW))).toEqual([]);
    expect(
      evaluate("char_length(email) between 3 and 254", { email: null }),
    ).toBeNull();
    expect(
      refuses("char_length(email) between 3 and 254", { email: null }),
    ).toBe(false);
  });

  it("refuses a form it does not model, so a new form in the file cannot pass by not being read", () => {
    expect(() => evaluate("email ilike 'a%'", { email: "a" })).toThrow(
      /does not read/,
    );
  });

  it("ends a conjunction at the first false: a later search of a multidimensional array is never reached (INFERENCE)", () => {
    const twoDimensional = {
      elements: ["ro", "ru", "ro", "ru"],
      dimensions: 2,
    };
    const wrongOrder =
      "array_position(locales, null) is null and array_ndims(locales) = 1";

    expect(
      evaluate(expressionOf(CHECK.locales), {
        locales: twoDimensional,
      }),
    ).toBe(false);
    expect(() => evaluate(wrongOrder, { locales: twoDimensional })).toThrow(
      /0A000/,
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The cases of the live file, read against the checks they name, with no database
// ---------------------------------------------------------------------------------------------------------------------

describe("each case of migration-0059.live.test.ts, offline: the row breaks the checks its title names and no other (INFERENCE: Postgres fires them alphabetically)", () => {
  const SLUG_OF_63 = "a".repeat(63);
  const CASES: readonly (readonly [string, Partial<Row>, readonly string[]])[] =
    [
      ["upper-case hex", { tokenHash: "A".repeat(64) }, [CHECK.tokenHash]],
      ["63 hex", { tokenHash: "a".repeat(63) }, [CHECK.tokenHash]],
      ["65 hex", { tokenHash: "a".repeat(65) }, [CHECK.tokenHash]],
      ["empty hash", { tokenHash: "" }, [CHECK.tokenHash]],
      ["a raw token", { tokenHash: "203.0.113.7" }, [CHECK.tokenHash]],
      [
        "a letter outside hex",
        { tokenHash: `${"a".repeat(63)}g` },
        [CHECK.tokenHash],
      ],
      ["slug: leading hyphen", { slug: "-abc" }, [CHECK.slugLabel]],
      ["slug: trailing hyphen", { slug: "abc-" }, [CHECK.slugLabel]],
      ["slug: capitals", { slug: "ABC" }, [CHECK.slugLabel]],
      ["slug: underscore", { slug: "a_b" }, [CHECK.slugLabel]],
      ["slug: dot", { slug: "a.b" }, [CHECK.slugLabel]],
      ["slug: space", { slug: "ab c" }, [CHECK.slugLabel]],
      ["slug: one character", { slug: "a" }, [CHECK.slugLength]],
      ["slug: two characters", { slug: "ab" }, [CHECK.slugLength]],
      ["slug: 41 characters", { slug: "a".repeat(41) }, [CHECK.slugLength]],
      ["slug: 63 characters", { slug: SLUG_OF_63 }, [CHECK.slugLength]],
      ["slug: hyphen pair at 3 and 4", { slug: "ab--cd" }, [CHECK.slugMarker]],
      ["slug: punycode prefix", { slug: "xn--abc" }, [CHECK.slugMarker]],
      [
        "expiry: exactly 168 hours after creation is accepted by the check, so the row breaks nothing",
        { expiresAt: "2026-12-31T10:00:00Z" },
        [],
      ],
      [
        "expiry: one second past 168 hours",
        { expiresAt: "2026-12-31T10:00:01Z" },
        [CHECK.expiresWithinAWeek],
      ],
      [
        "expiry: infinity",
        { expiresAt: "infinity" },
        [CHECK.expiresWithinAWeek],
      ],
      ["name: empty", { displayName: "" }, [CHECK.displayName]],
      ["name: 121", { displayName: "n".repeat(121) }, [CHECK.displayName]],
      ["address: 2", { email: "a@" }, [CHECK.email]],
      [
        "address: 255",
        { email: `${"a".repeat(244)}@example.xx` },
        [CHECK.email],
      ],
      ["normal form: 2", { emailNormalForm: "a@" }, [CHECK.emailNormalForm]],
      [
        "normal form: 255",
        { emailNormalForm: `${"a".repeat(244)}@example.xx` },
        [CHECK.emailNormalForm],
      ],
      [
        "nine languages",
        {
          locales: listOf(..."aa ab ac ad ae af ag ah ai".split(" ")),
          defaultLocale: "aa",
        },
        [CHECK.locales],
      ],
      [
        "a language with a region",
        { locales: listOf("ro-md"), defaultLocale: "ro-md" },
        [CHECK.locales],
      ],
      ["a null element", { locales: listOf("ro", null) }, [CHECK.locales]],
      [
        "a two-dimensional array",
        {
          locales: { elements: ["ro", "ru", "en", "de"], dimensions: 2 },
        },
        [CHECK.locales],
      ],
      [
        "no languages at all",
        { locales: listOf() },
        [CHECK.defaultOffered, CHECK.locales],
      ],
      [
        "a default that is not offered",
        { locales: listOf("ru"), defaultLocale: "ro" },
        [CHECK.defaultOffered],
      ],
      [
        "default RO, every check in place: its own check is reached first, with the languages check beside it",
        { locales: listOf("RO"), defaultLocale: "RO" },
        [CHECK.defaultLocale, CHECK.locales],
      ],
      [
        "default r",
        { locales: listOf("r"), defaultLocale: "r" },
        [CHECK.defaultLocale, CHECK.locales],
      ],
      [
        "default ro-",
        { locales: listOf("ro-"), defaultLocale: "ro-" },
        [CHECK.defaultLocale, CHECK.locales],
      ],
      [
        "default ro-MD",
        { locales: listOf("ro-MD"), defaultLocale: "ro-MD" },
        [CHECK.defaultLocale, CHECK.locales],
      ],
      [
        "default ro_md",
        { locales: listOf("ro_md"), defaultLocale: "ro_md" },
        [CHECK.defaultLocale, CHECK.locales],
      ],
    ];

  it.each(CASES)("%s", (_title, overrides, expected) => {
    const failing = refusingChecks(
      environmentOf({ ...PLAIN_ROW, ...overrides }),
    );

    expect(failing).toEqual([...expected].sort());
  });

  it("the languages check alone stays when the two checks a default shape is implied by are dropped, and then the default's own check is the only one (the live file's second step)", () => {
    for (const defaultLocale of ["RO", "r", "ro-", "ro-MD", "ro_md"]) {
      const row = { ...PLAIN_ROW, locales: listOf("ro"), defaultLocale };
      const remaining = refusingChecks(environmentOf(row)).filter(
        (name) => name !== CHECK.defaultOffered && name !== CHECK.locales,
      );

      expect(remaining, defaultLocale).toEqual([CHECK.defaultLocale]);
    }
  });

  it("the default check is implied: a row the other two accept never breaks it, over every pair of two-letter and region forms", () => {
    const defaults = ["ro", "RO", "r", "ro-md", "ro-", "ro_md", "", "ro\n"];
    for (const defaultLocale of defaults) {
      const row = {
        ...PLAIN_ROW,
        locales: listOf(defaultLocale),
        defaultLocale,
      };
      const failing = refusingChecks(environmentOf(row));

      if (
        !failing.includes(CHECK.locales) &&
        !failing.includes(CHECK.defaultOffered)
      ) {
        expect(failing, defaultLocale).not.toContain(CHECK.defaultLocale);
      }
    }
  });

  it("the two-way rule accepts exactly the two whole shapes, over all sixteen combinations of the four nullable columns", () => {
    const accepted: string[] = [];
    for (const hasConsumedAt of [false, true]) {
      for (const hasOrganization of [false, true]) {
        for (const hasEmail of [false, true]) {
          for (const hasNormalForm of [false, true]) {
            const row: Row = {
              ...PLAIN_ROW,
              consumedAt: hasConsumedAt ? "2026-12-23" : null,
              organizationId: hasOrganization ? "2" : null,
              email: hasEmail ? ADDRESS : null,
              emailNormalForm: hasNormalForm ? ADDRESS : null,
            };
            const isRefused = refusingChecks(environmentOf(row)).includes(
              CHECK.twoWay,
            );
            if (!isRefused) {
              accepted.push(
                [hasConsumedAt, hasOrganization, hasEmail, hasNormalForm]
                  .map(Number)
                  .join(""),
              );
            }
          }
        }
      }
    }

    expect(accepted.sort()).toEqual(["0011", "1100"]);
  });

  it("a trailing newline is no part of a hash or a slug: the end of the string is the end (INFERENCE: `$` without the newline-sensitive flag)", () => {
    for (const [overrides, name] of [
      [{ tokenHash: `${A_TOKEN_HASH}\n` }, CHECK.tokenHash],
      [{ slug: "acme\n" }, CHECK.slugLabel],
    ] as const) {
      expect(
        refusingChecks(environmentOf({ ...PLAIN_ROW, ...overrides })),
        name,
      ).toContain(name);
    }
  });

  describe("cases the live file does not have, which the model says it should (to add there)", () => {
    const PROPOSED: readonly (readonly [
      string,
      Partial<Row>,
      readonly string[],
    ])[] = [
      [
        "120 astral characters are accepted",
        { displayName: "\u{1f373}".repeat(120) },
        [],
      ],
      [
        "121 astral characters are refused, by the name's own check",
        { displayName: "\u{1f373}".repeat(121) },
        [CHECK.displayName],
      ],
      [
        "254 astral characters are accepted as an address",
        {
          email: "\u{1f373}".repeat(254),
          emailNormalForm: "\u{1f373}".repeat(254),
        },
        [],
      ],
      [
        "255 astral characters are refused as an address",
        { email: "\u{1f373}".repeat(255) },
        [CHECK.email],
      ],
      [
        "a comma inside one language smuggles no second one",
        { locales: listOf("ro,ru", "ro"), defaultLocale: "ro" },
        [CHECK.locales],
      ],
      [
        "a null element beside a default that matches nothing else is unknown for the default's check, so the languages check is the one that refuses",
        { locales: listOf("ru", null), defaultLocale: "ro" },
        [CHECK.locales],
      ],
      [
        "an empty-string language",
        { locales: listOf("", "ro"), defaultLocale: "ro" },
        [CHECK.locales],
      ],
      ["a trailing newline on the slug", { slug: "acme\n" }, [CHECK.slugLabel]],
      [
        "a trailing newline on the hash",
        { tokenHash: `${A_TOKEN_HASH}\n` },
        [CHECK.tokenHash],
      ],
      [
        "a list that starts at 0 is refused by the distinct check alone, though organization_settings accepts it",
        { locales: { elements: ["ro", "ru"], dimensions: 1, lowerBound: 0 } },
        [CHECK.localesDistinct],
      ],
      [
        "the same language twice is refused by the distinct check alone",
        { locales: listOf("ro", "ro") },
        [CHECK.localesDistinct],
      ],
    ];

    it.each(PROPOSED)("%s", (_title, overrides, expected) => {
      expect(
        refusingChecks(environmentOf({ ...PLAIN_ROW, ...overrides })),
      ).toEqual([...expected].sort());
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The table against the code that writes it and the tables it feeds, swept
// ---------------------------------------------------------------------------------------------------------------------

const SLUG_EDGES = [
  "acme",
  "abc",
  "ab",
  "a",
  "",
  "a".repeat(40),
  "a".repeat(41),
  "a".repeat(63),
  "a".repeat(64),
  "a-b-c",
  "ab--cd",
  "a--bcd",
  "xn--abc",
  "-abc",
  "abc-",
  "ACME",
  "a_b",
  "a.b",
  "acme\n",
  "0123456789",
  "admin",
];

const slugs = fc.oneof(
  { weight: 4, arbitrary: fc.constantFrom(...SLUG_EDGES) },
  {
    weight: 4,
    arbitrary: fc.stringMatching(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/),
  },
  { weight: 2, arbitrary: fc.stringMatching(/^[a-z]{2}-{1,2}[a-z0-9-]{0,6}$/) },
  { weight: 2, arbitrary: fc.stringMatching(/^[a-zA-Z0-9_.-]{0,45}$/) },
  { weight: 2, arbitrary: fc.nat({ max: 66 }).map((n) => "a".repeat(n)) },
);

const names = fc.oneof(
  { weight: 2, arbitrary: fc.constantFrom("Acme", "", " ", "Cafe\u0301") },
  {
    weight: 3,
    arbitrary: fc.nat({ max: 125 }).map((n) => "\u{1f373}".repeat(n)),
  },
  { weight: 3, arbitrary: fc.nat({ max: 125 }).map((n) => "\u00e9".repeat(n)) },
);

const addresses = fc.oneof(
  { weight: 2, arbitrary: fc.constantFrom(ADDRESS, "a@b", "ab", "", "a@") },
  { weight: 3, arbitrary: fc.nat({ max: 260 }).map((n) => "x".repeat(n)) },
  {
    weight: 3,
    arbitrary: fc.nat({ max: 260 }).map((n) => "\u{1f373}".repeat(n)),
  },
);

const VALID_LANGUAGES = ["ro", "ru", "en", "de", "fr", "it", "es", "pl", "pt"];
const ANY_LANGUAGE = [
  ...VALID_LANGUAGES,
  "RO",
  "r",
  "ro-md",
  "",
  "ro,ru",
  "ro\n",
  "abc",
];

const languageLists = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.uniqueArray(fc.constantFrom(...VALID_LANGUAGES), {
      maxLength: 9,
    }),
  },
  {
    weight: 3,
    arbitrary: fc.array(fc.constantFrom(...VALID_LANGUAGES), { maxLength: 9 }),
  },
  {
    weight: 2,
    arbitrary: fc.array(fc.constantFrom(...ANY_LANGUAGE), { maxLength: 10 }),
  },
);

const tokenHashes = fc.oneof(
  { weight: 4, arbitrary: fc.constant(A_TOKEN_HASH) },
  {
    weight: 1,
    arbitrary: fc.constantFrom(
      "A".repeat(64),
      "a".repeat(63),
      `${A_TOKEN_HASH}\n`,
    ),
  },
);

/** How long after `created_at` a generated row expires: the code's day mostly, and the edges of the week's bound. */
const EXPIRY_AFTER_CREATION: Readonly<Record<string, string>> = {
  day: "2026-12-25T10:00:00Z",
  week: "2026-12-31T10:00:00Z",
  weekAndASecond: "2026-12-31T10:00:01Z",
  infinity: "infinity",
};

const rows: fc.Arbitrary<Row> = fc
  .record({
    slug: slugs,
    displayName: names,
    email: addresses,
    emailNormalForm: addresses,
    languages: languageLists,
    which: fc.nat({ max: 20 }),
    isDefaultOffered: fc.boolean(),
    tokenHash: tokenHashes,
    expiry: fc.constantFrom(
      "day",
      "day",
      "day",
      "week",
      "weekAndASecond",
      "infinity",
    ),
  })
  .map(({ languages, which, isDefaultOffered, expiry, ...rest }) => ({
    ...rest,
    createdAt: PLAIN_ROW.createdAt,
    expiresAt: EXPIRY_AFTER_CREATION[expiry] ?? PLAIN_ROW.expiresAt,
    locales: listOf(...languages),
    defaultLocale:
      isDefaultOffered && languages.length > 0
        ? (languages[which % languages.length] ?? "ro")
        : (["ro", "RO", "ro-md", ""][which % 4] ?? "ro"),
    consumedAt: null,
    organizationId: null,
  }));

function asNewSignUp(row: Row): NewSignUp {
  return {
    id: "qaW40059Row0000000001",
    tokenHash: row.tokenHash,
    slug: row.slug,
    displayName: row.displayName,
    email: row.email ?? "",
    emailNormalForm: row.emailNormalForm ?? "",
    locales: row.locales.elements.map((element) => element ?? ""),
    defaultLocale: row.defaultLocale,
  };
}

/** The week's bound, which the table states and no code rule does (the code's own lifetime is a day). */
function isHeldWithinAWeek(row: Row): boolean {
  const week = 168 * MS_PER_HOUR;
  return Date.parse(row.expiresAt) <= Date.parse(row.createdAt) + week;
}

/** What the code's rules say the table is for: the form's slug rule, and every check of a table the batch copies into. */
function codeAcceptsRow(row: Row): boolean {
  const signUp = asNewSignUp(row);
  return (
    isSubdomainShape(signUp.slug) &&
    TOKEN_HASH_PATTERN.test(signUp.tokenHash) &&
    new Set(signUp.locales).size === signUp.locales.length &&
    tableRulesBrokenBy(signUp).length === 0 &&
    isHeldWithinAWeek(row)
  );
}

/** The checks of the three tables the batch copies a row into, each fed the value the batch copies. */
function targetChecksRefusing(row: Row): string[] {
  const targets: readonly (readonly [string, Environment])[] = [
    ["organizations_slug_is_a_dns_label", { slug: row.slug }],
    ["organizations_display_name_length", { display_name: row.displayName }],
    [
      "organization_settings_display_name_length",
      { display_name: row.displayName },
    ],
    ["accounts_email_length", { email: row.email }],
    [
      "accounts_email_normal_form_length",
      { email_normal_form: row.emailNormalForm },
    ],
    [
      "organization_settings_notification_address_length",
      { notification_address: row.email },
    ],
    ["accounts_locale_shape", { locale: row.defaultLocale }],
    ["organization_settings_locales_shape", { locales: row.locales }],
    [
      "organization_settings_default_is_offered",
      { default_locale: row.defaultLocale, locales: row.locales },
    ],
  ];
  return targets
    .filter(([name, environment]) => refuses(expressionOf(name), environment))
    .map(([name]) => name);
}

describe("the table's checks, swept against the code's rules and the tables the batch copies into", () => {
  const RUNS = { numRuns: 6_000, seed: 20_261_223 } as const;

  it("accepts exactly the rows the code's rules call acceptable, a repeated language included, with a floor on each arm and on each check", () => {
    const firstBreaks = new Map<string, number>();
    let accepted = 0;
    let refused = 0;

    fc.assert(
      fc.property(rows, (row) => {
        const failing = refusingChecks(environmentOf(row));
        const isAcceptedByTable = failing.length === 0;

        expect(isAcceptedByTable, JSON.stringify(row)).toBe(
          codeAcceptsRow(row),
        );
        if (isAcceptedByTable) accepted += 1;
        else refused += 1;
        for (const name of failing) {
          firstBreaks.set(name, (firstBreaks.get(name) ?? 0) + 1);
        }
      }),
      RUNS,
    );

    expect(accepted).toBeGreaterThan(150);
    expect(refused).toBeGreaterThan(5_000);
    const unreached = SIGN_UP_CHECK_NAMES.filter(
      (name) => name !== CHECK.twoWay && (firstBreaks.get(name) ?? 0) < 20,
    );
    expect(unreached).toEqual([]);
  });

  it("is at least as strict as each check of a table a value is copied into: no row it accepts is refused by organizations, accounts or organization_settings", () => {
    let accepted = 0;

    fc.assert(
      fc.property(rows, (row) => {
        if (refusingChecks(environmentOf(row)).length > 0) return;
        accepted += 1;

        expect(targetChecksRefusing(row), JSON.stringify(row)).toEqual([]);
      }),
      RUNS,
    );

    expect(accepted).toBeGreaterThan(150);
  });

  it("is stricter than the targets on the product's own limits alone: a row a target accepts and the table refuses breaks the slug's length or label marker, the hash's shape, the week's bound on expiry, or names a language twice", () => {
    const differences = new Set<string>();

    fc.assert(
      fc.property(rows, (row) => {
        const isRefusedByTable = refusingChecks(environmentOf(row)).length > 0;
        if (!isRefusedByTable || targetChecksRefusing(row).length > 0) return;
        for (const name of refusingChecks(environmentOf(row))) {
          differences.add(name);
        }
      }),
      RUNS,
    );

    expect([...differences].sort()).toEqual(
      [
        CHECK.expiresWithinAWeek,
        CHECK.localesDistinct,
        CHECK.slugLength,
        CHECK.slugMarker,
        CHECK.tokenHash,
      ].sort(),
    );
  });

  it("is closed: accepts no row whose settings the reader refuses, so a repeated language is never held, provisioned, and then unreadable", () => {
    fc.assert(
      fc.property(rows, (row) => {
        if (refusingChecks(environmentOf(row)).length > 0) return;

        expect(
          readableSettingsOf({
            locales: row.locales.elements,
            defaultLocale: row.defaultLocale,
            displayName: row.displayName,
            notificationAddress: row.email,
            usesDeploymentNotificationAddress: false,
            usesDeploymentShopPhone: false,
            usesDeploymentOrigin: false,
          }),
          JSON.stringify(row.locales.elements),
        ).not.toBe("unreadable");
      }),
      RUNS,
    );
  });

  it("refuses a repeated language, and only that, in every list of up to eight languages (the check's eight is the languages check's)", () => {
    const lists = fc.array(fc.constantFrom(...VALID_LANGUAGES), {
      maxLength: 8,
    });

    fc.assert(
      fc.property(lists, (languages) => {
        const hasRepeat = new Set(languages).size !== languages.length;

        expect(
          refuses(
            expressionOf(CHECK.localesDistinct),
            environmentOf({ ...PLAIN_ROW, locales: listOf(...languages) }),
          ),
          languages.join(","),
        ).toBe(hasRepeat);
      }),
      { numRuns: 3_000, seed: 20_261_223 },
    );
  });
});

describe("the slug the form judges, against the table's three slug checks, in both directions", () => {
  const slugChecks = [CHECK.slugLabel, CHECK.slugLength, CHECK.slugMarker];

  it("agree on every slug, and the only slugs the table takes that the form refuses are none (reserved words are the form's alone)", () => {
    let accepted = 0;
    let refused = 0;

    fc.assert(
      fc.property(slugs, (slug) => {
        const isTableAccepting = !slugChecks.some((name) =>
          refuses(expressionOf(name), { slug }),
        );

        expect(isTableAccepting, JSON.stringify(slug)).toBe(
          isSubdomainShape(slug),
        );
        if (isTableAccepting) accepted += 1;
        else refused += 1;
      }),
      { numRuns: 10_000, seed: 20_261_223 },
    );

    expect(accepted).toBeGreaterThan(1_000);
    expect(refused).toBeGreaterThan(1_000);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The live file's names against the migration's
// ---------------------------------------------------------------------------------------------------------------------

describe("migration-0059.live.test.ts names exactly what the migration creates", () => {
  const liveText = readFileSync(
    join(import.meta.dirname, "migration-0059.live.test.ts"),
    "utf8",
  );
  const namesInLiveFile = new Set(
    [...liveText.matchAll(/"(organization_signups_[a-z0-9_]+)"/g)].map(
      (found) => found[1] ?? "",
    ),
  );
  const createdNames = new Set([
    ...SIGN_UP_CHECK_NAMES,
    "organization_signups_token_hash_is_unique",
    "organization_signups_one_unconsumed_per_slug",
    "organization_signups_pkey",
    "organization_signups_organization_id_fkey",
  ]);

  it("spells no constraint or index that the file does not create: a typo would fail a case for the wrong reason", () => {
    expect(
      [...namesInLiveFile].filter((name) => !createdNames.has(name)),
    ).toEqual([]);
  });

  it("names every constraint and index the file creates, so each one has a case that expects it", () => {
    expect(
      [...createdNames].filter((name) => !namesInLiveFile.has(name)),
    ).toEqual([]);
  });

  it("counts sixteen constraints: thirteen checks, the primary key, the unique token hash and the foreign key", () => {
    expect(SIGN_UP_CHECK_NAMES).toHaveLength(13);
    expect(liveText).toContain("toBe(16)");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The catalogue census: a misnamed key on the sign-up table is reported
// ---------------------------------------------------------------------------------------------------------------------

describe("the foreign key census, for a platform table with a plain key of its own", () => {
  function keyOf(table: string, name: string): ConstraintRow {
    return {
      table,
      name,
      type: "f",
      columns: "organization_id",
      referencedTable: "organizations",
      referencedColumns: "id",
      onDelete: "a",
      isValidated: true,
      supportingIndex: null,
    };
  }

  it("reports a key of the sign-up table that is not named for it (the case the lists test's title promises and its body lacks)", () => {
    const snapshot = {
      constraints: [
        keyOf("presets", "presets_organization_id_fkey"),
        keyOf(
          "organization_domains",
          "organization_domains_organization_id_fkey",
        ),
        keyOf("organization_signups", "organization_signups_org_fkey"),
      ],
      indexes: [],
      notNullColumns: [],
      tablesWithOrganizationId: [
        "presets",
        "organization_domains",
        "organization_signups",
      ],
    };

    expect(
      foreignKeyCensusFindings(snapshot, ["presets"], ["organization_signups"]),
    ).toContain(
      "organization foreign key of organization_signups is named organization_signups_org_fkey",
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The runbook's grants, against decision 6 of the ADR without the password, and against the table
// ---------------------------------------------------------------------------------------------------------------------

describe("the grants section of the runbook for 0059", () => {
  const RUNBOOK = join(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "docs",
    "runbooks",
    "applying-a-table-migration-and-its-application-role-grant.md",
  );
  const runbook = readFileSync(RUNBOOK, "utf8");

  function sectionOf(document: string): string {
    const start = document.indexOf(
      "## For `0059_create_organization_signups.sql`",
    );
    if (start === -1) throw new Error("no 0059 section in the runbook");
    const end = document.indexOf("\n## ", start);
    return end === -1 ? document.slice(start) : document.slice(start, end);
  }

  interface Grant {
    readonly privilege: string;
    readonly columns: readonly string[];
    readonly role: string;
  }

  function grantsOf(section: string): Grant[] {
    return [
      ...section.matchAll(
        /^GRANT (INSERT|SELECT|UPDATE|DELETE)(?: \(([^)]*)\))? ON TABLE public\.organization_signups TO (\w+);$/gm,
      ),
    ].map((found) => ({
      privilege: found[1] ?? "",
      columns: (found[2] ?? "")
        .split(",")
        .map((column) => column.trim())
        .filter(Boolean),
      role: found[3] ?? "",
    }));
  }

  /** The application's list in decision 6, from the ADR's text, less the column the Q15 note removes. */
  function decisionSixList(privilege: "INSERT" | "SELECT"): string[] {
    const adr = adr0201Text().replace(/\s+/g, " ");
    const start = adr.indexOf("**`app_designs` on `organization_signups`:**");
    const end = adr.indexOf("### Dated note, 2026-12-23: Q15");
    const list = new RegExp(`\`${privilege} \\(([^)]*)\\)`).exec(
      adr.slice(start, end),
    )?.[1];
    if (list === undefined)
      throw new Error(`no ${privilege} list in decision 6`);
    return list
      .split(",")
      .map((column) => column.trim())
      .filter((column) => !COLUMNS_THE_NOTES_REMOVE.includes(column));
  }

  function findingsOf(section: string): string[] {
    const grants = grantsOf(section);
    const of = (privilege: string): Grant | undefined =>
      grants.find((grant) => grant.privilege === privilege);
    return [
      ...(grants.length === 3
        ? []
        : [`${String(grants.length)} grants, not 3`]),
      ...grants
        .filter(({ role }) => role !== "app_designs")
        .map(({ role }) => `a grant to ${role}`),
      ...(JSON.stringify(of("INSERT")?.columns) ===
      JSON.stringify(decisionSixList("INSERT"))
        ? []
        : ["INSERT differs from decision 6"]),
      ...(JSON.stringify(of("SELECT")?.columns) ===
      JSON.stringify(decisionSixList("SELECT"))
        ? []
        : ["SELECT differs from decision 6"]),
      ...(of("DELETE")?.columns.length === 0
        ? []
        : ["DELETE is not table-wide"]),
      ...(of("UPDATE") === undefined ? [] : ["an UPDATE grant"]),
      ...(/password/i.test(grants.map(({ columns }) => columns.join()).join())
        ? ["a grant names a password"]
        : []),
      ...(/consent/i.test(grants.map(({ columns }) => columns.join()).join())
        ? ["a grant names a terms version"]
        : []),
    ];
  }

  it("holds three grants to app_designs and no other, equal to decision 6 minus the columns its dated notes remove, column by column", () => {
    expect(findingsOf(sectionOf(runbook))).toEqual([]);
  });

  it("grants the INSERT columns the store writes, in the table's order, and the SELECT columns the form reads", () => {
    const grants = grantsOf(sectionOf(runbook));

    expect(
      grants.find(({ privilege }) => privilege === "INSERT")?.columns,
    ).toEqual([...INSERT_COLUMNS]);
    expect(
      grants.find(({ privilege }) => privilege === "SELECT")?.columns,
    ).toEqual(["slug", "expires_at", "consumed_at"]);
  });

  it("can fail: a widened SELECT, an UPDATE, a grant to the provisioning role or one that names a password is each found", () => {
    const section = sectionOf(runbook);
    const widened = section.replace(
      "SELECT (slug, expires_at, consumed_at)",
      "SELECT (slug, email, expires_at, consumed_at)",
    );
    const withUpdate = `${section}\nGRANT UPDATE (consumed_at) ON TABLE public.organization_signups TO app_designs;\n`;
    const toProvisioning = `${section}\nGRANT SELECT (id) ON TABLE public.organization_signups TO app_provisioning;\n`;
    const withPassword = section.replace(
      "INSERT (id,",
      "INSERT (password_hash, id,",
    );
    const withConsent = section.replace(
      "INSERT (id,",
      "INSERT (consent_version, id,",
    );

    expect(findingsOf(widened)).toContain("SELECT differs from decision 6");
    expect(findingsOf(withUpdate)).toContain("an UPDATE grant");
    expect(findingsOf(toProvisioning)).toContain("a grant to app_provisioning");
    expect(findingsOf(withPassword)).toContain("a grant names a password");
    expect(findingsOf(withConsent)).toContain("a grant names a terms version");
  });

  it("states the counts of its read-back as the file has them: twelve columns, thirteen checks, sixteen constraints", () => {
    const section = sectionOf(runbook);

    expect([...text.columnsOf("organization_signups")]).toHaveLength(12);
    expect(SIGN_UP_CHECK_NAMES).toHaveLength(13);
    expect(section).toContain("Twelve columns");
    expect(section).toContain("Expect 12 rows");
    expect(section).toContain(
      "Sixteen constraints (thirteen checks, the primary key, the unique token hash and the key to organizations)",
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// readLink, through readingOfLink: the reads, directly
// ---------------------------------------------------------------------------------------------------------------------

describe("readingOfLink, read directly over stubbed reads", () => {
  const APEX = "tenants.example.test";
  const LIVE: SignUpRowState = {
    kind: "live",
    slug: "acme",
    email: ADDRESS,
    displayName: "Acme",
  };
  const ROWS: readonly (readonly [string, SignUpRowState])[] = [
    ["an absent row", { kind: "absent" }],
    ["an expired row", { kind: "expired" }],
    ["a consumed row", { kind: "consumed", slug: "acme", defaultLocale: "ru" }],
    ["a live row", LIVE],
  ];

  interface Stub {
    readonly reads: SettlementReads;
    readonly calls: string[];
  }

  function stub(
    slug: string | undefined,
    directoryHolds: boolean,
    row: SignUpRowState,
    failure?: {
      readonly at: "slug" | "directory" | "row";
      readonly error: Error;
    },
  ): Stub {
    const calls: string[] = [];
    const answer = <Value>(at: "slug" | "directory" | "row", value: Value) => {
      calls.push(at);
      return failure?.at === at
        ? Promise.reject(failure.error)
        : Promise.resolve(value);
    };
    return {
      calls,
      reads: {
        slugOfLink: () => answer("slug", slug),
        directoryHolds: () => answer("directory", directoryHolds),
        signUpRow: () => answer("row", row),
      },
    };
  }

  const matrix = ROWS.flatMap(([label, row]) =>
    [true, false].flatMap((holds) =>
      ["acme", undefined].map((slug) => [label, holds, slug, row] as const),
    ),
  );

  it.each(matrix)(
    "for %s, the directory holding the name being %s and the link's slug being %s: ready only for a live row of a free name, and otherwise the settlement's own answer",
    async (_label, holds, slug, row) => {
      const reading = await readingOfLink(stub(slug, holds, row).reads, APEX);
      const settlement = await settleLink(stub(slug, holds, row).reads, APEX);
      const isReady = slug !== undefined && !holds && row.kind === "live";

      expect(reading.kind === "ready").toBe(isReady);
      expect(reading.kind).not.toBe("try-again");
      if (isReady) expect(settlement.kind).toBe("try-again");
      else expect(reading).toEqual(settlement);
    },
  );

  it("answers a ready link with its address, name and host, and nothing else", async () => {
    const reading = await readingOfLink(stub("acme", false, LIVE).reads, APEX);

    expect(reading).toEqual({
      kind: "ready",
      email: ADDRESS,
      displayName: "Acme",
      host: `acme.${APEX}`,
    });
    expect(Object.keys(reading).sort()).toEqual([
      "displayName",
      "email",
      "host",
      "kind",
    ]);
  });

  it("reads the slug, then the directory, then the row; and an unknown link reads the slug alone", async () => {
    const known = stub("acme", false, LIVE);
    const unknown = stub(undefined, false, LIVE);

    await readingOfLink(known.reads, APEX);
    await readingOfLink(unknown.reads, APEX);

    expect(known.calls).toEqual(["slug", "directory", "row"]);
    expect(unknown.calls).toEqual(["slug"]);
  });

  it.each([
    ["the slug", "slug", ["slug"]],
    ["the directory", "directory", ["slug", "directory"]],
    ["the row", "row", ["slug", "directory", "row"]],
  ] as const)(
    "rejects with the error of a failed read of %s, makes no read after it, and answers no state",
    async (_label, at, expectedCalls) => {
      const error = new Error("the read failed");
      const failing = stub("acme", false, LIVE, { at, error });

      const outcome: LinkReading | Error = await readingOfLink(
        failing.reads,
        APEX,
      ).catch((failure: unknown) => failure as Error);

      expect(outcome).toBe(error);
      expect(failing.calls).toEqual(expectedCalls);
    },
  );

  it("is never ready for a link whose row became consumed, expired or absent between the directory read and the row read", async () => {
    for (const [label, row] of ROWS) {
      if (row.kind === "live") continue;
      const reading = await readingOfLink(stub("acme", false, row).reads, APEX);

      expect(reading.kind, label).not.toBe("ready");
    }
  });
});
