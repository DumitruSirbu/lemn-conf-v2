import { judgeAccountEmail } from "@lemnaria/configurator-domain";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { judgeSignUp } from "@/signup/signup-form-model";
import type { AcceptedSignUp, SignUpFields } from "@/signup/signup-form-model";

// eslint-disable-next-line no-restricted-imports -- the rules are persistence's, not exported from its entry point; this test holds the form to them.
import {
  SIGN_UP_ROW_RULES,
  processRulesBrokenBy,
  rulesBrokenBy,
  tableRulesBrokenBy,
} from "../../../../packages/persistence/src/sign-up-row-rules";
// eslint-disable-next-line no-restricted-imports -- the settings reader's own rule, not exported from persistence's entry point.
import { readableSettingsOf } from "../../../../packages/persistence/src/organization-settings";
// eslint-disable-next-line no-restricted-imports -- a type of persistence's, not exported from its entry point.
import type { NewSignUp } from "../../../../packages/persistence/src/provisioning-sign-up-store";

/**
 * M23 W5 early, adversarial: what the form accepts, held against what the sign-up row's rules (`sign-up-row-rules.ts`, each
 * taken from a check of `organizations`, `accounts` or `organization_settings`) accept. A value the form accepts and the
 * table refuses is a visitor who passes the form, waits for a mail, and is told "try again" until the day ends; a value the
 * table accepts and the form refuses is a stricter form, which is allowed and is listed here so that a change shows.
 */
const VALID: SignUpFields = {
  companyName: "Acme Kitchens",
  subdomain: "acme",
  email: "owner@acme.example.test",
  password: "a long enough password",
  languages: ["ro", "ru"],
  defaultLanguage: "ro",
  hasConsented: true,
};

const ID = "abcdefghijklmnopqrstu";
// The shapes the row's rules now ask: a token hash is 64 lower-case hex characters, a password hash is a PHC string whose
// salt and hash are each at least 16 characters.
const TOKEN_HASH = "0123456789abcdef".repeat(4);
const PHC_PASSWORD_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHRzYWx0c2FsdA$aGFzaGhhc2hoYXNoaGFzaA";

function rowOf(accepted: AcceptedSignUp): NewSignUp {
  const email = judgeAccountEmail(accepted.email);
  if (!email.ok) throw new Error("an accepted address is an address");
  return {
    id: ID,
    tokenHash: TOKEN_HASH,
    slug: accepted.subdomain,
    displayName: accepted.companyName,
    email: email.email,
    emailNormalForm: email.emailNormalForm,
    passwordHash: PHC_PASSWORD_HASH,
    locales: accepted.languages,
    defaultLocale: accepted.defaultLanguage,
    consentVersion: "1.0",
  };
}

function asRow(row: Partial<NewSignUp>): NewSignUp {
  return { ...rowOf(acceptedOf(VALID)), ...row };
}

function acceptedOf(fields: SignUpFields): AcceptedSignUp {
  const judgement = judgeSignUp(fields);
  if (judgement.kind !== "accepted") throw new Error("expected acceptance");
  return judgement.signUp;
}

const AROUND_THE_BOUNDS = fc.constantFrom(0, 1, 2, 3, 39, 40, 41, 62, 63, 64);

const names = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9 .&'-]{0,118}$/),
  },
  { weight: 2, arbitrary: fc.string({ unit: "binary", maxLength: 130 }) },
  {
    weight: 2,
    arbitrary: fc
      .array(fc.constantFrom("\u00e9", "e\u0301", "\u{1f373}", "\u05d0", "a"), {
        minLength: 1,
        maxLength: 130,
      })
      .map((parts) => parts.join("")),
  },
);
const subdomains = fc.oneof(
  { weight: 8, arbitrary: fc.stringMatching(/^[a-z][a-z0-9]{2,38}[a-z0-9]$/) },
  { weight: 2, arbitrary: fc.stringMatching(/^[a-z0-9-]{0,45}$/) },
  { weight: 1, arbitrary: AROUND_THE_BOUNDS.map((n) => "a".repeat(n)) },
  { weight: 1, arbitrary: fc.string({ maxLength: 45 }) },
);
const emails = fc.oneof(
  {
    weight: 8,
    arbitrary: fc.stringMatching(/^[a-z0-9]{1,20}@[a-z]{2,10}\.[a-z]{2,4}$/),
  },
  {
    weight: 2,
    arbitrary: fc
      .tuple(fc.integer({ min: 0, max: 260 }), fc.constantFrom("", " ", "  "))
      .map(([n, pad]) => `${pad}${"a".repeat(n)}@acme.example.test${pad}`),
  },
  { weight: 1, arbitrary: fc.string({ unit: "binary", maxLength: 40 }) },
);
const passwords = fc.oneof(
  { weight: 8, arbitrary: fc.string({ minLength: 12, maxLength: 40 }) },
  { weight: 1, arbitrary: fc.string({ unit: "binary", maxLength: 140 }) },
);
const languageLists = fc.oneof(
  { weight: 8, arbitrary: fc.subarray(["ro", "ru"], { minLength: 1 }) },
  {
    weight: 2,
    arbitrary: fc.subarray(["ro", "ru", "en", ""], { maxLength: 4 }),
  },
);
const fieldsArbitrary = fc.record({
  companyName: names,
  subdomain: subdomains,
  email: emails,
  password: passwords,
  languages: languageLists,
  defaultLanguage: fc.constantFrom("ro", "ro", "ro", "ru", "en", ""),
  hasConsented: fc.constant(true),
});

describe("a form the model accepts, as a sign-up row", () => {
  it("meets every rule of the row and the settings reader's own rule, for generated fields (and some of them are accepted, so the property is not empty)", () => {
    let acceptedCount = 0;
    const broken: string[] = [];

    fc.assert(
      fc.property(fieldsArbitrary, (fields) => {
        const judgement = judgeSignUp(fields);
        if (judgement.kind !== "accepted") return;
        acceptedCount += 1;
        const row = rowOf(judgement.signUp);
        const settings = readableSettingsOf({
          locales: row.locales,
          defaultLocale: row.defaultLocale,
          displayName: row.displayName,
          notificationAddress: row.email,
          usesDeploymentNotificationAddress: false,
          usesDeploymentShopPhone: false,
          usesDeploymentOrigin: false,
        });
        if (settings === "unreadable") {
          broken.push(
            `organization-settings reader: ${JSON.stringify(fields)}`,
          );
        }
        for (const source of rulesBrokenBy(row)) {
          broken.push(`${source}: ${JSON.stringify(fields)}`);
        }
      }),
      { numRuns: 4_000, seed: 20_261_223 },
    );

    expect(acceptedCount).toBeGreaterThan(150);
    expect(broken).toEqual([]);
  });

  it("meets them at each bound the rules state: 120 characters of name, 254 of address, 40 of subdomain, every served language", () => {
    const fields: SignUpFields = {
      ...VALID,
      companyName: "\u{1f373}".repeat(120),
      subdomain: "a".repeat(40),
      email: `${"a".repeat(254 - "@acme.example.test".length)}@acme.example.test`,
    };

    const row = rowOf(acceptedOf(fields));

    expect(Array.from(row.displayName)).toHaveLength(120);
    expect(Array.from(row.email)).toHaveLength(254);
    expect(rulesBrokenBy(row)).toEqual([]);
  });

  it("meets the row's rules as a whole: the rules are the ones listed, so a rule added to the row is run here too", () => {
    expect(SIGN_UP_ROW_RULES.map(({ source }) => source)).toEqual([
      "the id the process mints: 21 URL-safe characters",
      "the token hash: 64 lower-case hex characters",
      "the sign-up form's slug rule (`judgeSubdomain`)",
      "every text a column of the row holds: no NUL and no half of a surrogate pair",
      "each language named once (the settings reader refuses a repeat)",
      "organizations_slug_is_a_dns_label",
      "organizations_display_name_length",
      "organization_settings_display_name_length",
      "accounts_email_length",
      "accounts_email_normal_form_length",
      "organization_settings_notification_address_length",
      "accounts_password_hash_is_phc",
      "accounts_locale_shape",
      "accounts_privacy_notice_version_shape",
      "organization_settings_locales_shape",
      "organization_settings_default_is_offered",
    ]);
  });
});

describe("a value the table accepts and the form refuses (the form is the stricter one, in each of these)", () => {
  const STRICTER: readonly (readonly [string, Partial<NewSignUp>, string])[] = [
    ["a slug of two characters", { slug: "ab" }, "subdomain:INVALID"],
    ["a slug of one character", { slug: "a" }, "subdomain:INVALID"],
    ["a slug of 41 characters", { slug: "a".repeat(41) }, "subdomain:INVALID"],
    ["a slug of 63 characters", { slug: "a".repeat(63) }, "subdomain:INVALID"],
    ["a punycode slug", { slug: "xn--acme" }, "subdomain:INVALID"],
    [
      "a slug with the marker in 3 and 4",
      { slug: "ab--cd" },
      "subdomain:INVALID",
    ],
    ["a reserved slug", { slug: "admin" }, "subdomain:RESERVED"],
    ["a slug that is a locale code", { slug: "ro" }, "subdomain:RESERVED"],
    [
      "a name with a zero-width space",
      { displayName: "Ac\u200bme" },
      "companyName:NOT_USABLE",
    ],
    [
      "a name with a newline",
      { displayName: "Acme\nKitchens" },
      "companyName:NOT_USABLE",
    ],
    ["a name of spaces", { displayName: "   " }, "companyName:NOT_USABLE"],
    [
      "a name with an encoded-word opener",
      { displayName: "=?x?q?y?=" },
      "companyName:NOT_USABLE",
    ],
    [
      "an address with a space",
      {
        email: "a b@acme.example.test",
        emailNormalForm: "a b@acme.example.test",
      },
      "email:MALFORMED",
    ],
    [
      "an address with no dot in its host",
      { email: "a@localhost", emailNormalForm: "a@localhost" },
      "email:MALFORMED",
    ],
    [
      "an address of three characters",
      { email: "a@b", emailNormalForm: "a@b" },
      "email:MALFORMED",
    ],
    [
      "a language the platform does not serve",
      { locales: ["en"], defaultLocale: "en" },
      "languages:NOT_SERVED",
    ],
  ];

  it.each(STRICTER)("%s", (_name, change, expected) => {
    const row = asRow(change);
    const judgement = judgeSignUp({
      companyName: row.displayName,
      subdomain: row.slug,
      email: row.email,
      password: VALID.password,
      languages: row.locales,
      defaultLanguage: row.defaultLocale,
      hasConsented: true,
    });

    expect(tableRulesBrokenBy(row)).toEqual([]);
    expect(processRulesBrokenBy(row)).toEqual(
      expected.startsWith("subdomain:")
        ? ["the sign-up form's slug rule (`judgeSubdomain`)"]
        : [],
    );
    expect(judgement.kind).toBe("refused");
    const first =
      judgement.kind === "refused" ? judgement.issues[0] : undefined;
    const brief =
      first?.kind === "own"
        ? `${first.field}:${first.reason}`
        : first === undefined
          ? ""
          : `${first.issue.field}:${first.issue.code}`;
    expect(brief).toBe(expected);
  });
});

describe("text with half a surrogate pair, which no table can hold", () => {
  const ILL_FORMED = ["Acme\ud800", "\udc00Acme", "Ac\ud83dme", "\ud83d"];

  it.each(ILL_FORMED)(
    "a name with half a surrogate pair (%j) is not accepted: UTF-8 cannot carry it, so what is stored is not what was typed (or the statement is refused)",
    (name) => {
      const judgement = judgeSignUp({ ...VALID, companyName: name });
      const roundTrip = (text: string): boolean => {
        try {
          return (
            new TextDecoder("utf-8", { fatal: true }).decode(
              new TextEncoder().encode(text),
            ) === text
          );
        } catch {
          return false;
        }
      };

      expect(roundTrip(name)).toBe(false);
      expect(judgement.kind).toBe("refused");
    },
  );

  it("breaks the row's two display-name rules and the storable-text rule too, though it is within their length: the form and the row agree", () => {
    const wellFormed = rulesBrokenBy(asRow({ displayName: "Acme" }));
    const broken = rulesBrokenBy(asRow({ displayName: "Acme\ud800" }));

    expect(wellFormed).toEqual([]);
    expect(broken).toEqual([
      "every text a column of the row holds: no NUL and no half of a surrogate pair",
      "organizations_display_name_length",
      "organization_settings_display_name_length",
    ]);
  });

  it("an address with half a surrogate pair is refused, which is how the account forms keep text well-formed", () => {
    const judgement = judgeSignUp({
      ...VALID,
      email: "ow\ud800ner@acme.example.test",
    });

    expect(judgement.kind).toBe("refused");
  });

  it("a password with half a surrogate pair is accepted, and two such passwords reach the hasher as one (UTF-8 turns each half into U+FFFD)", () => {
    const first = "\ud800aaaaaaaaaaaa";
    const second = "\ud801aaaaaaaaaaaa";

    expect(judgeSignUp({ ...VALID, password: first }).kind).toBe("accepted");
    expect(judgeSignUp({ ...VALID, password: second }).kind).toBe("accepted");
    expect(Buffer.from(first, "utf8").equals(Buffer.from(second, "utf8"))).toBe(
      true,
    );
  });
});

describe("the default language and the languages, against the settings row", () => {
  it("never accepts a default that is not among the languages, and never more languages than the row holds", () => {
    fc.assert(
      fc.property(
        fc.subarray(["ro", "ru", "en", "", "RO", "ro "], { maxLength: 6 }),
        fc.constantFrom("ro", "ru", "en", "", "RO", "ro "),
        (languages, defaultLanguage) => {
          const judgement = judgeSignUp({
            ...VALID,
            languages,
            defaultLanguage,
          });
          if (judgement.kind !== "accepted") return;

          expect(judgement.signUp.languages).toContain(
            judgement.signUp.defaultLanguage,
          );
          expect(judgement.signUp.languages.length).toBeLessThanOrEqual(8);
          expect(new Set(judgement.signUp.languages).size).toBe(
            judgement.signUp.languages.length,
          );
        },
      ),
      { numRuns: 500 },
    );
  });
});
