import { describe, expect, it } from "vitest";

import { parseOrganizationId } from "../src/organization-directory.js";
import { consumeSignUpStatement } from "../src/provisioning-consume-statement.js";
import { PROVISIONING_STEPS } from "../src/provisioning-batch.js";
import {
  INSERT_COLUMNS,
  holdNameStatements,
  isNameHeldStatement,
  pruneExpiredSignUpsStatement,
} from "../src/provisioning-sign-up-store-statements.js";
import {
  CONSUMED_SIGN_UP_KEPT_HOURS,
  SIGN_UP_LIFETIME_HOURS,
} from "../src/provisioning-sign-up-store.js";
import type { NewSignUp } from "../src/provisioning-sign-up-store.js";
import {
  PROVISIONING_SEND_OPTIONS,
  settledOutcomeOf,
} from "../src/provisioning-store.js";
import type { SignUpState } from "../src/provisioning-store.js";
import {
  recordedStatement,
  statementsBuiltUnder,
} from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";

/**
 * The sign-up row's statements as text, held to the grants the design gives each role (the table's migration does not
 * exist yet, so the grants are the reference), and the table of answers after a failed or lost send.
 */
const ORGANIZATION = parseOrganizationId(424_242);
const SIGN_UP: NewSignUp = {
  id: "SIGNUP-ID-SENTINEL-01",
  tokenHash: "feedface".repeat(8),
  slug: "slug-sentinel",
  displayName: "DISPLAY-SENTINEL",
  email: "email-sentinel@example.test",
  emailNormalForm: "email-normal-sentinel@example.test",
  locales: ["ro", "ru"],
  defaultLocale: "ro",
  consentVersion: "CONSENT-SENTINEL",
};

function flat(statement: RecordedStatement): string {
  return statement.text.replace(/\s+/g, " ").trim().toLowerCase();
}

/** What the application's role may read of the sign-up table, and the columns it may not. */
const READABLE = ["slug", "expires_at", "consumed_at"];
const NOT_READABLE = [
  "id",
  "token_hash",
  "display_name",
  "email",
  "email_normal_form",
  "password_hash",
  "locales",
  "default_locale",
  "consent_version",
  "organization_id",
  "created_at",
];

function wordsOf(text: string): Set<string> {
  return new Set(text.match(/[a-z_]+/g) ?? []);
}

describe("the consume-and-erase statement", () => {
  async function consume(): Promise<RecordedStatement> {
    const [statement] = await statementsBuiltUnder(ORGANIZATION, (scope) => [
      consumeSignUpStatement(scope, { signUpId: SIGN_UP.id }),
    ]);
    if (statement === undefined)
      throw new Error("the builder made no statement");
    return statement;
  }

  it("sets only the columns the provisioning role may update, and erases the address", async () => {
    const text = flat(await consume());

    const assigned = [
      ...text.matchAll(/(\w+) = (?:now\(\)|null|\?::bigint)/g),
    ].map((match) => match[1]);
    expect(assigned).toEqual([
      "consumed_at",
      "organization_id",
      "email",
      "email_normal_form",
    ]);
    expect(text).toContain("email = null");
    expect(text).toContain("email_normal_form = null");
    expect(text).not.toContain("password_hash");
  });

  it("is one update of one row by its id, binds the organization and the row, and returns nothing", async () => {
    const statement = await consume();

    expect(flat(statement)).toMatch(/^update organization_signups set /);
    expect(flat(statement)).toContain(
      "where id = ?::text and consumed_at is null",
    );
    expect(flat(statement)).not.toMatch(
      /\b(returning|delete|insert|on conflict)\b/,
    );
    expect(statement.values).toEqual([ORGANIZATION, SIGN_UP.id]);
  });

  it("is not one of the batch's steps, which stay the guard and the inserts", () => {
    expect(PROVISIONING_STEPS.map(({ name }) => name)).not.toContain(
      "consume-and-erase",
    );
    expect(new Set(PROVISIONING_STEPS.map(({ kind }) => kind))).toEqual(
      new Set(["guard", "insert"]),
    );
  });
});

describe("the public side's statements on the sign-up table", () => {
  const hold = holdNameStatements(recordedStatement, SIGN_UP).map(flat);
  const [deleteExpired, insert] = hold;
  const others = [
    flat(isNameHeldStatement(recordedStatement, SIGN_UP.slug)),
    flat(pruneExpiredSignUpsStatement(recordedStatement)),
  ];

  it("a hold is two statements in one batch: the expired row of the slug is deleted first, then the row is stored", () => {
    expect(hold).toHaveLength(2);
    expect(deleteExpired).toBe(
      "delete from organization_signups where slug = ?::text and consumed_at is null and expires_at <= now()",
    );
    expect(insert).toMatch(
      /^with stored as \( insert into organization_signups \(/,
    );
  });

  it("the insert lists exactly the columns the application's role may insert, and not the three it may not", () => {
    const listed = /insert into organization_signups \(([^)]*)\)/.exec(
      insert ?? "",
    )?.[1];

    expect(listed?.split(",").map((column) => column.trim())).toEqual([
      ...INSERT_COLUMNS,
    ]);
    for (const column of ["consumed_at", "organization_id", "created_at"]) {
      expect(INSERT_COLUMNS).not.toContain(column);
    }
  });

  it("outside the insert's column list, no statement names a column the role may not read", () => {
    const withoutColumnList = (insert ?? "").replace(
      /insert into organization_signups \([^)]*\)/,
      "insert into organization_signups",
    );

    for (const text of [deleteExpired ?? "", withoutColumnList, ...others]) {
      const words = wordsOf(text);
      for (const column of NOT_READABLE)
        expect(words.has(column), `${column} in ${text}`).toBe(false);
    }
    expect(wordsOf(others.join(" ")).has("slug")).toBe(true);
    for (const column of READABLE)
      expect(wordsOf(`${insert ?? ""} ${others.join(" ")}`).has(column)).toBe(
        true,
      );
  });

  it("no statement of the public side reads a row back but its slug, or its count", () => {
    expect(insert).toContain("returning slug");
    expect(others[1]).toContain("returning slug");
    expect(others[0]).toMatch(/^select exists \(/);
    for (const text of [...hold, ...others]) {
      expect(text).not.toMatch(/select \*|returning \*/);
    }
  });

  it.each([
    [
      "a token hash that is not 64 lower-case hexadecimal characters",
      { tokenHash: "TOKEN-HASH" },
    ],
    ["a reserved slug", { slug: "admin" }],
    ["a slug of two characters", { slug: "ab" }],
    [
      "a slug with two hyphens at its third and fourth places",
      { slug: "ab--cd" },
    ],
    ["a language listed twice", { locales: ["ro", "ro"] }],
    ["an id of the wrong shape", { id: "short" }],
  ] as const)(
    "builds nothing for %s, and names no value in the refusal",
    (_what, change) => {
      expect(() =>
        holdNameStatements(recordedStatement, { ...SIGN_UP, ...change }),
      ).toThrow(/^(?!.*(SENTINEL|feedface)).*process's rules/s);
    },
  );

  it("binds every value of the row and writes none into the text", () => {
    const statements = holdNameStatements(recordedStatement, SIGN_UP);

    const bound = statements.flatMap(({ values }) => values);
    for (const sentinel of [
      SIGN_UP.id,
      SIGN_UP.tokenHash,
      SIGN_UP.slug,
      SIGN_UP.displayName,
      SIGN_UP.email,
      SIGN_UP.emailNormalForm,
      SIGN_UP.consentVersion,
    ]) {
      expect(bound).toContain(sentinel);
      for (const { text } of statements) expect(text).not.toContain(sentinel);
    }
    expect(bound).toContainEqual(["ro", "ru"]);
  });

  it("a live row keeps its name: only an expired, unconsumed row is deleted, and the insert waits for no live holder", () => {
    expect(deleteExpired).toContain(
      "consumed_at is null and expires_at <= now()",
    );
    expect(insert).toContain(
      "where not exists ( select 1 from organization_signups where slug = ?::text and consumed_at is null and expires_at > now() )",
    );
  });

  it("the lifetime and the hours a consumed row is kept are bound figures, never written into the text", () => {
    const [, insertStatement] = holdNameStatements(recordedStatement, SIGN_UP);
    const prune = pruneExpiredSignUpsStatement(recordedStatement);

    expect(insertStatement.values).toContain(SIGN_UP_LIFETIME_HOURS);
    expect(prune.values).toEqual([CONSUMED_SIGN_UP_KEPT_HOURS]);
  });

  it("counts every lifetime in hours: no statement says `interval '1 day'`, which is a calendar day in the session's time zone", () => {
    const [deleteExpired, insertStatement] = holdNameStatements(
      recordedStatement,
      SIGN_UP,
    );
    const prune = pruneExpiredSignUpsStatement(recordedStatement);

    expect(CONSUMED_SIGN_UP_KEPT_HOURS).toBe(7 * 24);
    for (const statement of [deleteExpired, insertStatement, prune]) {
      expect(statement.text).not.toContain("1 day");
    }
    expect(prune.text).toContain("interval '1 hour'");
  });

  it("the prune deletes unconsumed rows past their time and consumed rows past their days, and nothing else", () => {
    expect(others[1]).toContain(
      "delete from organization_signups where (consumed_at is null and expires_at <= now())",
    );
    expect(others[1]).toContain(
      "or (consumed_at is not null and consumed_at <= now() - (?::int * interval '1 hour'))",
    );
  });

  it("refuses an id that is not the 21 characters a row is given, before building anything", () => {
    expect(() =>
      holdNameStatements(recordedStatement, { ...SIGN_UP, id: "short" }),
    ).toThrow(RangeError);
  });
});

describe("the answer after an attempt, by what the sign-up row says", () => {
  const apex = "tenants.example.test";
  const CASES: readonly (readonly [string, SignUpState, unknown])[] = [
    [
      "consumed, with an organization",
      { kind: "consumed", slug: "acme", defaultLocale: "ru" },
      { kind: "go-to-login", host: `acme.${apex}`, locale: "ru" },
    ],
    [
      "live, and the name exists elsewhere",
      {
        kind: "live",
        slug: "acme",
        email: "owner@acme.example.test",
        displayName: "Acme",
        nameExistsInDirectory: true,
      },
      { kind: "address-taken" },
    ],
    [
      "live, and it does not",
      {
        kind: "live",
        slug: "acme",
        email: "owner@acme.example.test",
        displayName: "Acme",
        nameExistsInDirectory: false,
      },
      { kind: "try-again" },
    ],
    ["expired", { kind: "expired" }, { kind: "link-expired" }],
    ["absent", { kind: "absent" }, { kind: "link-expired" }],
  ];

  it.each(CASES)("%s", (_row, state, expected) => {
    expect(settledOutcomeOf(state, apex)).toEqual(expected);
  });

  it("holds no secret and no constraint name in any answer", () => {
    const text = JSON.stringify(
      CASES.map(([, state]) => settledOutcomeOf(state, apex)),
    );

    expect(text).not.toMatch(
      /token|hash|email|constraint|violation|2201f|23505/i,
    );
  });

  it("is sent once and never repeated", () => {
    expect(PROVISIONING_SEND_OPTIONS).toEqual({ repeat: "never" });
  });
});
