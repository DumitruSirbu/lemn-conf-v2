import { describe, expect, it } from "vitest";

import type { NewSignUp } from "../src/provisioning-sign-up-store.js";
import {
  ADDRESS_LENGTH,
  DISPLAY_NAME_LENGTH,
  LOCALE_COUNT,
} from "../src/organization-field-bounds.js";
import type { ValueRange } from "../src/organization-field-bounds.js";
import {
  CONSENT_VERSION_PATTERN,
  LOCALES_JOINED_PATTERN,
  LOCALE_PATTERN,
  LANGUAGES_ONCE_SOURCE,
  MINTED_ID_SOURCE,
  PASSWORD_HASH_PATTERN,
  PROCESS_ROW_RULES,
  SIGN_UP_ROW_RULES,
  SLUG_JUDGEMENT_SOURCE,
  SLUG_PATTERN,
  STORABLE_TEXT_SOURCE,
  TOKEN_HASH_SOURCE,
  processRulesBrokenBy,
  rulesBrokenBy,
  tableRulesBrokenBy,
} from "../src/sign-up-row-rules.js";
import {
  MigrationText,
  shippedMigrationText,
} from "./support/provisioning-migration-text.js";

/**
 * The rules a sign-up row is held to (`sign-up-row-rules.ts`) against the checks of the tables the batch copies it into,
 * as the shipped migrations' text states them. A check that a later migration changes turns a test here red, so the
 * rules cannot drift from the tables by a change that nobody sees.
 */
const migrations = shippedMigrationText();

function flat(expression: string): string {
  return expression.replace(/\s+/g, " ").trim();
}

function between(column: string, range: ValueRange): string {
  return `char_length(${column}) between ${String(range.least)} and ${String(range.most)}`;
}

/** The check each rule is taken from, as its figures say it, written the way the migrations write a check. */
const EXPECTED_CHECKS: Readonly<Record<string, string>> = {
  organizations_slug_is_a_dns_label: `slug ~ '${SLUG_PATTERN.source}'`,
  organizations_display_name_length: between(
    "display_name",
    DISPLAY_NAME_LENGTH,
  ),
  organization_settings_display_name_length: between(
    "display_name",
    DISPLAY_NAME_LENGTH,
  ),
  accounts_email_length: between("email", ADDRESS_LENGTH),
  accounts_email_normal_form_length: between(
    "email_normal_form",
    ADDRESS_LENGTH,
  ),
  organization_settings_notification_address_length: between(
    "notification_address",
    ADDRESS_LENGTH,
  ),
  accounts_password_hash_is_phc: `password_hash ~ '${PASSWORD_HASH_PATTERN.source}'`,
  accounts_locale_shape: `locale ~ '${LOCALE_PATTERN.source}'`,
  accounts_privacy_notice_version_shape: `privacy_notice_version ~ '${CONSENT_VERSION_PATTERN.source}'`,
  organization_settings_locales_shape: [
    `cardinality(locales) between ${String(LOCALE_COUNT.least)} and ${String(LOCALE_COUNT.most)}`,
    "and array_ndims(locales) = 1",
    "and array_position(locales, null) is null",
    `and array_to_string(locales, ',') ~ '${LOCALES_JOINED_PATTERN.source}'`,
    "and char_length(array_to_string(locales, ',')) = 3 * cardinality(locales) - 1",
  ].join(" "),
  organization_settings_default_is_offered: "default_locale = any (locales)",
};

const RULES_OF_A_TABLE = SIGN_UP_ROW_RULES.filter(
  ({ source }) => source in EXPECTED_CHECKS,
);

describe("the rules are the checks of the tables the batch copies a row into", () => {
  it("has a rule for each check the table of this list states, and no rule that names a check it does not list", () => {
    expect(RULES_OF_A_TABLE.map(({ source }) => source).sort()).toEqual(
      Object.keys(EXPECTED_CHECKS).sort(),
    );
    expect(
      SIGN_UP_ROW_RULES.filter(({ source }) => !(source in EXPECTED_CHECKS)),
    ).toEqual(PROCESS_ROW_RULES);
  });

  it.each(Object.entries(EXPECTED_CHECKS))(
    "%s: the migrations state the check the rule's figures give",
    (constraint, expected) => {
      const stated = migrations.checkExpression(constraint);

      expect(stated, `no migration states ${constraint}`).toBeDefined();
      expect(flat(stated ?? "")).toBe(expected);
    },
  );

  it("turns red when a check changes: the same reading of a migration that loosens one differs from the rule", () => {
    const loosened = new MigrationText([
      {
        version: 1,
        sql: "create table organizations (slug text constraint organizations_slug_is_a_dns_label check (slug ~ '^[a-zA-Z0-9]+$'));",
      },
    ]);

    expect(
      flat(loosened.checkExpression("organizations_slug_is_a_dns_label") ?? ""),
    ).not.toBe(EXPECTED_CHECKS["organizations_slug_is_a_dns_label"]);
  });
});

const PHC_HASH =
  "$argon2id$v=19$m=1,t=1,p=1$c2VudGluZWxzYWx0c2VudGluZWw$c2VudGluZWxoYXNobmV2ZXJyZXR1cm5lZA";

const ACCEPTED: NewSignUp = {
  id: "signUpRowRules0000001",
  tokenHash: "0123456789abcdef".repeat(4),
  slug: "acme",
  displayName: "Acme",
  email: "owner@acme.example.test",
  emailNormalForm: "owner@acme.example.test",
  passwordHash: PHC_HASH,
  locales: ["ro", "ru"],
  defaultLocale: "ro",
  consentVersion: "1.0",
};

function row(overrides: Partial<NewSignUp>): NewSignUp {
  return { ...ACCEPTED, ...overrides };
}

const ofLength = (length: number, character = "a") => character.repeat(length);

describe("the rules refuse what the table would, and nothing it would accept", () => {
  it("accepts a row the table accepts, at the edge of every figure", () => {
    const edges: Partial<NewSignUp>[] = [
      {},
      { slug: "a" },
      { slug: ofLength(63) },
      { slug: "a-b" },
      { displayName: "x" },
      { displayName: ofLength(120) },
      { displayName: "😀".repeat(120) },
      { email: "a@b", emailNormalForm: "a@b" },
      { email: ofLength(254), emailNormalForm: ofLength(254) },
      { locales: ["ro"], defaultLocale: "ro" },
      { defaultLocale: "ru", locales: ["ro", "ru"] },
      { consentVersion: "a" },
      { consentVersion: ofLength(32) },
      {
        locales: ["aa", "ab", "ac", "ad", "ae", "af", "ag", "ah"],
        defaultLocale: "ah",
      },
    ];

    for (const overrides of edges) {
      expect(
        tableRulesBrokenBy(row(overrides)),
        JSON.stringify(overrides),
      ).toEqual([]);
    }
  });

  it("holds a row the process accepts, at the edge of its own figures", () => {
    const edges: Partial<NewSignUp>[] = [
      {},
      { slug: "abc" },
      { slug: ofLength(40) },
      { slug: "a-b-c" },
      { slug: "ab-cd" },
      { tokenHash: "f".repeat(64) },
      { locales: ["ro"], defaultLocale: "ro" },
    ];

    for (const overrides of edges) {
      expect(rulesBrokenBy(row(overrides)), JSON.stringify(overrides)).toEqual(
        [],
      );
    }
  });

  const REFUSED: readonly (readonly [string, Partial<NewSignUp>, string])[] = [
    [
      "a slug in capitals",
      { slug: "Acme" },
      "organizations_slug_is_a_dns_label",
    ],
    [
      "a slug of 64 characters",
      { slug: ofLength(64) },
      "organizations_slug_is_a_dns_label",
    ],
    [
      "a slug that ends in a hyphen",
      { slug: "acme-" },
      "organizations_slug_is_a_dns_label",
    ],
    [
      "a slug that starts with a hyphen",
      { slug: "-acme" },
      "organizations_slug_is_a_dns_label",
    ],
    ["an empty slug", { slug: "" }, "organizations_slug_is_a_dns_label"],
    ["a slug with a dot", { slug: "a.b" }, "organizations_slug_is_a_dns_label"],
    [
      "a slug with a line break at the end",
      { slug: "acme\n" },
      "organizations_slug_is_a_dns_label",
    ],
    [
      "an empty display name",
      { displayName: "" },
      "organizations_display_name_length",
    ],
    [
      "a display name of 121 characters",
      { displayName: ofLength(121) },
      "organizations_display_name_length",
    ],
    [
      "a display name of 121 characters outside the basic plane",
      { displayName: "😀".repeat(121) },
      "organizations_display_name_length",
    ],
    [
      "a display name with half of a surrogate pair, which PostgreSQL cannot hold",
      { displayName: "Acme\ud800" },
      "organizations_display_name_length",
    ],
    [
      "a display name with half of a surrogate pair, for the settings table too",
      { displayName: "\udc00Acme" },
      "organization_settings_display_name_length",
    ],
    ["an address of two characters", { email: "a@" }, "accounts_email_length"],
    [
      "an address of 255 characters",
      { email: ofLength(255) },
      "accounts_email_length",
    ],
    [
      "a normal form of two characters",
      { emailNormalForm: "a@" },
      "accounts_email_normal_form_length",
    ],
    [
      "a normal form of 255 characters",
      { emailNormalForm: ofLength(255) },
      "accounts_email_normal_form_length",
    ],
    [
      "a default language in capitals",
      { defaultLocale: "RO", locales: ["RO"] },
      "accounts_locale_shape",
    ],
    [
      "a consent version with a space",
      { consentVersion: "version 1" },
      "accounts_privacy_notice_version_shape",
    ],
    [
      "an empty consent version",
      { consentVersion: "" },
      "accounts_privacy_notice_version_shape",
    ],
    [
      "a consent version of 33 characters",
      { consentVersion: ofLength(33) },
      "accounts_privacy_notice_version_shape",
    ],
    [
      "a default language the organization does not offer",
      { locales: ["ru"], defaultLocale: "ro" },
      "organization_settings_default_is_offered",
    ],
    [
      "no language at all",
      { locales: [] },
      "organization_settings_locales_shape",
    ],
    [
      "nine languages",
      {
        locales: ["aa", "ab", "ac", "ad", "ae", "af", "ag", "ah", "ai"],
        defaultLocale: "aa",
      },
      "organization_settings_locales_shape",
    ],
    [
      "a language of three letters",
      { locales: ["ron"], defaultLocale: "ron" },
      "organization_settings_locales_shape",
    ],
    [
      "a language with a regional part",
      { locales: ["ro-md"], defaultLocale: "ro-md" },
      "organization_settings_locales_shape",
    ],
    [
      "a language with a comma in it",
      { locales: ["ro,ru"], defaultLocale: "ro" },
      "organization_settings_locales_shape",
    ],
    [
      "a password hash that is not in the PHC form",
      { passwordHash: "hash" },
      "accounts_password_hash_is_phc",
    ],
    [
      "a password hash with a short salt",
      {
        passwordHash:
          "$argon2id$v=19$m=1,t=1,p=1$c2FsdA$c2VudGluZWxoYXNobmV2ZXJyZXR1cm5lZA",
      },
      "accounts_password_hash_is_phc",
    ],
  ];

  it.each(REFUSED)("refuses %s", (_name, overrides, source) => {
    expect(tableRulesBrokenBy(row(overrides))).toContain(source);
    expect(rulesBrokenBy(row(overrides))).toContain(source);
  });

  const REFUSED_BY_THE_PROCESS: readonly (readonly [
    string,
    Partial<NewSignUp>,
    string,
  ])[] = [
    ["an id that is not 21 characters", { id: "short" }, MINTED_ID_SOURCE],
    [
      "a token hash of 63 hexadecimal characters",
      { tokenHash: "a".repeat(63) },
      TOKEN_HASH_SOURCE,
    ],
    [
      "a token hash of 65 hexadecimal characters",
      { tokenHash: "a".repeat(65) },
      TOKEN_HASH_SOURCE,
    ],
    [
      "a token hash in capitals",
      { tokenHash: "A".repeat(64) },
      TOKEN_HASH_SOURCE,
    ],
    [
      "a token hash with a letter outside hexadecimal",
      { tokenHash: `${"a".repeat(63)}g` },
      TOKEN_HASH_SOURCE,
    ],
    [
      "a token hash with a line break at the end",
      { tokenHash: `${"a".repeat(64)}\n` },
      TOKEN_HASH_SOURCE,
    ],
    ["a reserved slug", { slug: "admin" }, SLUG_JUDGEMENT_SOURCE],
    ["a reserved slug in capitals", { slug: "WWW" }, SLUG_JUDGEMENT_SOURCE],
    ["a slug of two characters", { slug: "ab" }, SLUG_JUDGEMENT_SOURCE],
    ["a slug of 41 characters", { slug: ofLength(41) }, SLUG_JUDGEMENT_SOURCE],
    [
      "a slug with two hyphens at its third and fourth places",
      { slug: "ab--cd" },
      SLUG_JUDGEMENT_SOURCE,
    ],
    [
      "a language listed twice",
      { locales: ["ro", "ru", "ro"] },
      LANGUAGES_ONCE_SOURCE,
    ],
    ["a NUL in the name", { displayName: "Ac\u0000me" }, STORABLE_TEXT_SOURCE],
    [
      "a NUL in the address",
      { email: "ow\u0000ner@acme.example.test" },
      STORABLE_TEXT_SOURCE,
    ],
    [
      "half a surrogate pair in the address",
      { email: "ow\ud800ner@acme.example.test" },
      STORABLE_TEXT_SOURCE,
    ],
    [
      "half a surrogate pair in the password hash",
      { passwordHash: `${PHC_HASH}\udc00` },
      STORABLE_TEXT_SOURCE,
    ],
    [
      "a NUL in the password hash",
      { passwordHash: PHC_HASH.replace("m=1", "m=1\u0000") },
      STORABLE_TEXT_SOURCE,
    ],
    ["a NUL in the language", { locales: ["ro\u0000"] }, STORABLE_TEXT_SOURCE],
  ];

  it.each(REFUSED_BY_THE_PROCESS)(
    "refuses %s before it is sent, whatever the table would say",
    (_name, overrides, source) => {
      expect(processRulesBrokenBy(row(overrides))).toContain(source);
    },
  );
});
