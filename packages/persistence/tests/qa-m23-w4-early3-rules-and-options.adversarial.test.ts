import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { inspect } from "node:util";

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { FakeProvisioningDatabase } from "../src/fake-provisioning-database.js";
import { FakeProvisioningStore } from "../src/fake-provisioning-store.js";
import { readMigrationFiles } from "../src/migration-files.js";
import { readableSettingsOf } from "../src/organization-settings.js";
import { provisioningStatements } from "../src/provisioning-batch.js";
import type { ProvisioningInput } from "../src/provisioning-batch.js";
import {
  LONGEST_TENANT_APEX,
  requireTenantApexShape,
} from "../src/tenant-apex-shape.js";
import { holdNameStatements } from "../src/provisioning-sign-up-store-statements.js";
import { SignUpStoreError } from "../src/provisioning-sign-up-store.js";
import type { NewSignUp } from "../src/provisioning-sign-up-store.js";
import { PROVISIONING_STEPS } from "../src/provisioning-batch.js";
import {
  PASSWORD_HASH_PATTERN,
  processRulesBrokenBy,
  tableRulesBrokenBy,
} from "../src/sign-up-row-rules.js";
import {
  NEW_ORGANIZATION,
  VALID_INPUT,
  theBatchFor,
} from "./support/qa-m23-w4-early-support.js";
import {
  PHC_PASSWORD_HASH,
  tokenHashOf,
  worldWith,
} from "./support/qa-m23-w4-early2-support.js";
import {
  recordedStatement,
  statementsBuiltUnder,
} from "./support/recording-scoped-executor.js";

/**
 * M23 W4 early stores, adversarial, third pass: the rows a hold accepts against the tables' own checks (read from the
 * migrations' text, as written, not from the rules module that states them), the one batch and its consume, a sign-up
 * store's failure with hostile contents, and the two hosts a provisioning store is built on.
 */
const MIGRATIONS = readMigrationFiles()
  .map(({ sql }) => sql)
  .join(";\n");

/** The body of a named check as the migration writes it, in the case it is written in. */
function rawCheck(name: string): string {
  const start = MIGRATIONS.indexOf(`constraint ${name} check (`);
  if (start === -1) throw new Error(`no check ${name}`);
  let depth = 0;
  const from = MIGRATIONS.indexOf("(", start);
  for (let at = from; at < MIGRATIONS.length; at += 1) {
    const character = MIGRATIONS[at];
    if (character === "(") depth += 1;
    if (character === ")") depth -= 1;
    if (depth === 0) return MIGRATIONS.slice(from + 1, at).replace(/\s+/g, " ");
  }
  throw new Error(`unterminated check ${name}`);
}

function patternOf(name: string): RegExp {
  const found = /~ '((?:[^']|'')*)'/.exec(rawCheck(name));
  if (found?.[1] === undefined) throw new Error(`${name} holds no pattern`);
  return new RegExp(found[1]);
}

function rangeOf(name: string): readonly [number, number] {
  const found = /between (\d+) and (\d+)/.exec(rawCheck(name));
  if (found?.[1] === undefined || found[2] === undefined) {
    throw new Error(`${name} holds no range`);
  }
  return [Number(found[1]), Number(found[2])];
}

const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** Text a `text` column can hold: no code zero (the documentation), and a UTF-8 form, which a lone surrogate has none of. */
function isStorable(text: string): boolean {
  return !text.includes("\u0000") && !LONE_SURROGATE.test(text);
}

function within(text: string, [least, most]: readonly [number, number]) {
  const count = Array.from(text).length;
  return count >= least && count <= most;
}

function isStorableRow(row: NewSignUp): boolean {
  return [
    row.slug,
    row.displayName,
    row.email,
    row.emailNormalForm,
    row.passwordHash,
    row.defaultLocale,
    row.consentVersion,
    ...row.locales,
  ].every(isStorable);
}

/** What the tables the batch copies a row into would accept of it, from the checks' own text. */
function tablesAccept(row: NewSignUp): boolean {
  const joined = row.locales.join(",");
  const [leastLocales, mostLocales] = [1, 8];
  return (
    isStorableRow(row) &&
    patternOf("organizations_slug_is_a_dns_label").test(row.slug) &&
    within(row.displayName, rangeOf("organizations_display_name_length")) &&
    within(
      row.displayName,
      rangeOf("organization_settings_display_name_length"),
    ) &&
    within(row.email, rangeOf("accounts_email_length")) &&
    within(row.emailNormalForm, rangeOf("accounts_email_normal_form_length")) &&
    within(
      row.email,
      rangeOf("organization_settings_notification_address_length"),
    ) &&
    patternOf("accounts_password_hash_is_phc").test(row.passwordHash) &&
    patternOf("accounts_locale_shape").test(row.defaultLocale) &&
    patternOf("accounts_privacy_notice_version_shape").test(
      row.consentVersion,
    ) &&
    row.locales.length >= leastLocales &&
    row.locales.length <= mostLocales &&
    /^[a-z]{2}(,[a-z]{2})*$/.test(joined) &&
    row.locales.includes(row.defaultLocale)
  );
}

let sequence = 0;

function validRow(overrides: Partial<NewSignUp> = {}): NewSignUp {
  sequence += 1;
  const tag = String(sequence).padStart(6, "0");
  return {
    id: `qaE3Row${tag}`.padEnd(21, "0").slice(0, 21),
    tokenHash: tokenHashOf(`rules-${tag}`),
    slug: `rules${tag}`,
    displayName: "Acme Kitchens",
    email: "owner@acme.example.test",
    emailNormalForm: "owner@acme.example.test",
    passwordHash: PHC_PASSWORD_HASH,
    locales: ["ro", "ru"],
    defaultLocale: "ro",
    consentVersion: "1.0",
    ...overrides,
  };
}

async function holdOutcomeOf(row: NewSignUp): Promise<"held" | "refused"> {
  const world = await worldWith();
  try {
    await world.signUps.holdName(row);
    return "held";
  } catch (failure) {
    if (failure instanceof SignUpStoreError) return "refused";
    throw failure;
  }
}

function builderAccepts(row: NewSignUp): boolean {
  try {
    holdNameStatements(recordedStatement, row);
    return true;
  } catch (failure) {
    if (failure instanceof RangeError) return false;
    throw failure;
  }
}

const NAMES = [
  "Acme Kitchens",
  "",
  " ",
  "x".repeat(120),
  "x".repeat(121),
  "\u{1f373}".repeat(120),
  "\u{1f373}".repeat(121),
  "Ac\u0000me",
  "Acme\ud800",
  "\udc00",
  "Ac\u200bme",
  "Cafe\u0301",
];
const SLUGS = [
  "acme",
  "abc",
  "ab",
  "ACME",
  "acme-",
  "-acme",
  "ab--cd",
  "xn--acme",
  "admin",
  "ro",
  "a".repeat(40),
  "a".repeat(41),
  "a".repeat(63),
  "acme.kitchens",
  "acme\n",
];
const ADDRESSES = [
  "owner@acme.example.test",
  "a@b",
  "ab",
  "",
  `${"a".repeat(240)}@acme.example.test`,
  `${"a".repeat(250)}@acme.example.test`,
  "owner\u0000@acme.example.test",
  "ow\ud800ner@acme.example.test",
];
const HASHES = [
  PHC_PASSWORD_HASH,
  "$argon2id$v=19$m=1,t=1,p=1$cWEyc2VudGluZWxzYWx0MDAwMQ$cWEyc2VudGluZWxoYXNoMDAwMDE\n",
  "$argon2id$v=19$m=1,t=1,p=1\n$cWEyc2VudGluZWxzYWx0MDAwMQ$cWEyc2VudGluZWxoYXNoMDAwMDE",
  "$argon2id$v=19$m=1,t=1,p=1\u0000$cWEyc2VudGluZWxzYWx0MDAwMQ$cWEyc2VudGluZWxoYXNoMDAwMDE",
  "$argon2id$v=19$m=1,t=1,p=1\ud800$cWEyc2VudGluZWxzYWx0MDAwMQ$cWEyc2VudGluZWxoYXNoMDAwMDE",
  "$argon2id$v=19$m=1,t=1,p=1$short$cWEyc2VudGluZWxoYXNoMDAwMDE",
  "$ARGON2ID$v=19$m=1,t=1,p=1$cWEyc2VudGluZWxzYWx0MDAwMQ$cWEyc2VudGluZWxoYXNoMDAwMDE",
  "hash",
  "",
];
const LOCALE_LISTS: readonly (readonly [readonly string[], string])[] = [
  [["ro", "ru"], "ro"],
  [["ru"], "ru"],
  [["ro"], "ru"],
  [[], "ro"],
  [["RO"], "RO"],
  [["ro", "ro"], "ro"],
  [["ro", "ru", "en", "de", "fr", "it", "es", "pl", "pt"], "ro"],
  [["ro-md"], "ro-md"],
  [["ro", "ru"], "ro-md"],
  [["ro\u0000"], "ro\u0000"],
];
const VERSIONS = [
  "1.0",
  "",
  "version 1",
  "a".repeat(32),
  "a".repeat(33),
  "1.0\n",
];
const TOKENS = [
  tokenHashOf("a"),
  "a".repeat(63),
  "A".repeat(64),
  "g".repeat(64),
  `${tokenHashOf("a")}\n`,
];

/** The first value, which is the plain one, most of the time; each of the others now and then. */
function mostlyThePlainOne<Value>(
  values: readonly Value[],
): fc.Arbitrary<Value> {
  const [plain, ...others] = values;
  return fc.oneof(
    { weight: 12, arbitrary: fc.constant(plain as Value) },
    { weight: 1, arbitrary: fc.constantFrom(...others) },
  );
}

const rowArbitrary = fc
  .record({
    slug: mostlyThePlainOne(SLUGS),
    displayName: mostlyThePlainOne(NAMES),
    email: mostlyThePlainOne(ADDRESSES),
    passwordHash: mostlyThePlainOne(HASHES),
    locales: mostlyThePlainOne(LOCALE_LISTS),
    consentVersion: mostlyThePlainOne(VERSIONS),
    tokenHash: mostlyThePlainOne(TOKENS),
  })
  .map(({ locales, ...rest }) =>
    validRow({
      ...rest,
      emailNormalForm: rest.email,
      locales: locales[0],
      defaultLocale: locales[1],
    }),
  );

describe("a row the hold accepts, against the tables' own checks (read from the migrations' text) and the settings reader", () => {
  it("is refused or held by the fake exactly as the builder and the tables allow it, over 4,000 generated rows", async () => {
    const accepted: string[] = [];
    const refusedWithoutReason: string[] = [];
    let held = 0;

    await fc.assert(
      fc.asyncProperty(rowArbitrary, async (row) => {
        const outcome = await holdOutcomeOf(row);
        const builder = builderAccepts(row);
        const tables = tablesAccept(row);

        // The fake and the builder refuse the same rows for the process's rules.
        if (!builder) expect(outcome).toBe("refused");
        // The fake never refuses a row both the builder and the tables accept.
        if (builder && tables) expect(outcome).toBe("held");
        // The fake never holds a row the builder refuses.
        if (outcome === "held") expect(builder).toBe(true);
        if (outcome === "held") held += 1;
        // A held row is one the tables accept, and the settings reader can read what the batch copies of it.
        // Text a column cannot hold is the next test's: here, every other check of the tables.
        if (outcome === "held" && !tables && isStorableRow(row)) {
          accepted.push(JSON.stringify(row).slice(0, 160));
        }
        if (outcome === "held") {
          expect(
            readableSettingsOf({
              locales: row.locales,
              defaultLocale: row.defaultLocale,
              displayName: row.displayName,
              notificationAddress: row.email,
              usesDeploymentNotificationAddress: false,
              usesDeploymentShopPhone: false,
              usesDeploymentOrigin: false,
            }),
          ).not.toBe("unreadable");
        }
        if (outcome === "refused" && builder && tables) {
          refusedWithoutReason.push(JSON.stringify(row).slice(0, 160));
        }
      }),
      { numRuns: 4_000, seed: 20_261_224 },
    );

    expect(held).toBeGreaterThan(100);
    expect(refusedWithoutReason).toEqual([]);
    expect(accepted).toEqual([]);
  });

  it.each([
    ["a name with a NUL", { displayName: "Ac\u0000me" }],
    [
      "an address with a NUL",
      {
        email: "ow\u0000ner@acme.example.test",
        emailNormalForm: "ow\u0000ner@acme.example.test",
      },
    ],
    [
      "an address with half a surrogate pair",
      {
        email: "ow\ud800ner@acme.example.test",
        emailNormalForm: "ow\ud800ner@acme.example.test",
      },
    ],
    [
      "a password hash with a NUL in its parameters",
      {
        passwordHash:
          "$argon2id$v=19$m=1,t=1,p=1\u0000$cWEyc2VudGluZWxzYWx0MDAwMQ$cWEyc2VudGluZWxoYXNoMDAwMDE",
      },
    ],
    [
      "a password hash with half a surrogate pair in its parameters",
      {
        passwordHash:
          "$argon2id$v=19$m=1,t=1,p=1\ud800$cWEyc2VudGluZWxzYWx0MDAwMQ$cWEyc2VudGluZWxoYXNoMDAwMDE",
      },
    ],
  ] as const)(
    "refuses %s, which a text column cannot hold (the documentation: code zero cannot be stored; a lone surrogate has no UTF-8 form)",
    async (_name, overrides) => {
      const row = validRow(overrides);

      expect(tablesAccept(row)).toBe(false);
      expect(await holdOutcomeOf(row)).toBe("refused");
    },
  );

  it("is a row both the builder and the fake accept, for each row of the plain case, and the settings reader reads it", async () => {
    const row = validRow();

    expect(tablesAccept(row)).toBe(true);
    expect(builderAccepts(row)).toBe(true);
    expect(await holdOutcomeOf(row)).toBe("held");
    expect(processRulesBrokenBy(row)).toEqual([]);
    expect(tableRulesBrokenBy(row)).toEqual([]);
  });
});

describe("PASSWORD_HASH_PATTERN against the check of the migration, and PostgreSQL's reading of it", () => {
  const migrationPattern = (() => {
    const found =
      /accounts_password_hash_is_phc check \(\s*password_hash ~ '([^']*)'/.exec(
        MIGRATIONS,
      );
    if (found?.[1] === undefined) throw new Error("no hash check");
    return found[1];
  })();

  it("is the same text, character for character, as the migration's pattern", () => {
    expect(PASSWORD_HASH_PATTERN.source).toBe(migrationPattern);
    expect(PASSWORD_HASH_PATTERN.flags).toBe("");
  });

  it("reads the cases where JavaScript and PostgreSQL could differ as PostgreSQL's default matching does: `$` is the end of the text only, and a bracket expression with `^` takes a newline", () => {
    const SALT = "cWEyc2VudGluZWxzYWx0MDAwMQ";
    const HASH = "cWEyc2VudGluZWxoYXNoMDAwMDE";
    const accepted = (parameters: string, tail = ""): boolean =>
      PASSWORD_HASH_PATTERN.test(
        `$argon2id$v=19$${parameters}$${SALT}$${HASH}${tail}`,
      );

    expect(accepted("m=1,t=1,p=1")).toBe(true);
    expect(accepted("m=1,t=1,p=1", "\n")).toBe(false);
    expect(accepted("m=1,\nt=1,p=1")).toBe(true);
    expect(accepted("\n")).toBe(true);
    expect(accepted("")).toBe(false);
    expect(accepted("a$b")).toBe(false);
    expect(accepted("m=1,t=1,p=1", "$")).toBe(false);
  });

  it("holds the salt and the hash to sixteen characters from the base-64 alphabet, and the algorithm to lower case", () => {
    const base = (salt: string, hash: string, algorithm = "argon2id") =>
      `$${algorithm}$v=19$m=1,t=1,p=1$${salt}$${hash}`;

    expect(
      PASSWORD_HASH_PATTERN.test(base("a".repeat(16), "b".repeat(16))),
    ).toBe(true);
    expect(
      PASSWORD_HASH_PATTERN.test(base("a".repeat(15), "b".repeat(16))),
    ).toBe(false);
    expect(
      PASSWORD_HASH_PATTERN.test(base("a".repeat(16), "b".repeat(15))),
    ).toBe(false);
    expect(
      PASSWORD_HASH_PATTERN.test(base("a".repeat(16), "b".repeat(15) + "=")),
    ).toBe(false);
    expect(
      PASSWORD_HASH_PATTERN.test(
        base("a".repeat(16), "b".repeat(16), "ARGON2ID"),
      ),
    ).toBe(false);
    expect(
      PASSWORD_HASH_PATTERN.test(
        base("a".repeat(16), "b".repeat(16), "a".repeat(33)),
      ),
    ).toBe(false);
    expect(
      PASSWORD_HASH_PATTERN.test(base("\u00e4".repeat(16), "b".repeat(16))),
    ).toBe(false);
  });

  it("is checked by the rules module against the same text, so the check the row rules state is the check the table makes", () => {
    const source = readFileSync(
      join(import.meta.dirname, "..", "src", "sign-up-row-rules.ts"),
      "utf8",
    );

    expect(source).toContain("accounts_password_hash_is_phc");
  });
});

describe("the batch, its consume, and the ways to build one", () => {
  const sentinelOrganization = NEW_ORGANIZATION;

  it("ends with the consume, once, for the sign-up the guard locks, whatever the input", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ unit: "binary", minLength: 1, maxLength: 40 }),
        async (signUpId) => {
          const input: ProvisioningInput = { ...VALID_INPUT, signUpId };
          const batch = await statementsBuiltUnder(
            sentinelOrganization,
            (scope) => [...provisioningStatements(scope, input)],
          );
          const text = batch.map(({ text: sql }) =>
            sql.replace(/\s+/g, " ").trim().toLowerCase(),
          );
          const consumes = text.flatMap((sql, index) =>
            sql.startsWith("update organization_signups") ? [index] : [],
          );

          expect(batch).toHaveLength(PROVISIONING_STEPS.length + 1);
          expect(consumes).toEqual([batch.length - 1]);
          expect(text.filter((sql) => /\bupdate\b/.test(sql)).length).toBe(2);
          expect(batch.at(-1)?.values).toContain(signUpId);
          expect(batch.at(-1)?.values).toContain(Number(sentinelOrganization));
          expect(batch[0]?.values).toContain(signUpId);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("names the one sign-up in the guard, in the four copies and in the consume, and in nothing else", async () => {
    const batch = await theBatchFor({
      ...VALID_INPUT,
      signUpId: "SIGN-UP-SENTINEL-0002",
    });

    const naming = batch.flatMap(({ values }, index) =>
      values.includes("SIGN-UP-SENTINEL-0002") ? [index] : [],
    );

    expect(naming).toEqual([0, 1, 2, 3, 4, batch.length - 1]);
  });

  it("has no export of the package, and no module but the batch's own, that builds one step of it", () => {
    const sourceDirectory = join(import.meta.dirname, "..", "src");
    const stepModules = [
      "provisioning-sign-up-statements",
      "provisioning-seed-statements",
      "provisioning-consume-statement",
    ];
    const importers = readdirSync(sourceDirectory)
      .filter((file) => file.endsWith(".ts"))
      .flatMap((file) => {
        const text = readFileSync(join(sourceDirectory, file), "utf8");
        return stepModules
          .filter((module) =>
            new RegExp(`from "\\./${module}\\.js"`).test(text),
          )
          .map((module) => `${file} -> ${module}`);
      })
      .sort();

    expect(
      importers.filter((line) => !line.startsWith("provisioning-batch.ts")),
    ).toEqual([]);
    expect(
      importers.filter((line) => line.startsWith("provisioning-batch.ts")),
    ).toHaveLength(3);
    const index = readFileSync(join(sourceDirectory, "index.ts"), "utf8");
    for (const module of [...stepModules, "provisioning-batch"]) {
      expect(index, module).not.toContain(module);
    }
  });

  it("is the same length as the fake's list of statements, which the contract counts", async () => {
    const world = await worldWith();

    expect((await theBatchFor()).length).toBe(world.statementsPerBatch);
  });
});

describe("a sign-up store's error made from a hostile failure", () => {
  const SECRET = "SECRET-ADDRESS-owner@acme.example.test";
  const secretCarrier = (): Error =>
    Object.assign(new Error(SECRET), {
      code: "23514",
      detail: SECRET,
      query: SECRET,
    });

  function everywayToReadIt(error: SignUpStoreError): string {
    return [
      error.message,
      String(error.stack),
      JSON.stringify(error),
      JSON.stringify(error.cause),
      inspect(error, { depth: null, showHidden: true }),
      Object.getOwnPropertyNames(error).join(","),
    ].join("\n");
  }

  const nestedCause = Object.assign(new Error("outer"), {
    cause: Object.assign(new Error(SECRET), { cause: secretCarrier() }),
  });
  const aggregate = new AggregateError([secretCarrier(), SECRET], SECRET);
  const throwingGetters = Object.create(Error.prototype, {
    name: {
      get() {
        throw new Error(SECRET);
      },
    },
    code: {
      get() {
        throw new Error(SECRET);
      },
    },
    message: {
      get() {
        throw new Error(SECRET);
      },
    },
    cause: {
      get() {
        throw new Error(SECRET);
      },
    },
  }) as unknown;
  const refusingProxy = new Proxy(secretCarrier(), {
    get() {
      throw new Error(SECRET);
    },
    getPrototypeOf() {
      throw new Error(SECRET);
    },
    has() {
      throw new Error(SECRET);
    },
    ownKeys() {
      throw new Error(SECRET);
    },
  });
  const revoked = (() => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    return proxy;
  })();
  const nameIsSecret = Object.assign(new Error("x"), {
    name: SECRET,
    code: SECRET,
  });
  const nameLooksSafe = Object.assign(new Error("x"), {
    name: `Secret${"A".repeat(58)}`,
    code: "SECRETCODE",
  });

  const FAILURES: readonly (readonly [string, unknown])[] = [
    ["an error with a nested cause", nestedCause],
    ["an AggregateError", aggregate],
    ["an error whose every getter throws", throwingGetters],
    ["a proxy that refuses every trap", refusingProxy],
    ["a revoked proxy", revoked],
    ["an error whose name and code are the secret", nameIsSecret],
    ["a text", SECRET],
    ["null", null],
    ["a number", 42],
    ["a symbol", Symbol(SECRET)],
    ["a bigint", 10n],
    ["a function", () => SECRET],
    [
      "an object whose text is the secret",
      { toString: () => SECRET, code: SECRET },
    ],
    ["an array holding the secret", [SECRET]],
    ["an error with a long safe-looking name", nameLooksSafe],
  ];

  it.each(FAILURES)(
    "is made from %s without throwing, and holds the secret nowhere",
    (_name, failure) => {
      const error = new SignUpStoreError("hold a name", failure);

      expect(error.message).toBe("The sign-up store could not hold a name.");
      expect(everywayToReadIt(error)).not.toContain("SECRET-ADDRESS");
      expect(everywayToReadIt(error)).not.toContain(SECRET);
    },
  );

  it.each(
    FAILURES.filter(
      ([name]) =>
        name !== "an error with a long safe-looking name" &&
        !name.includes("proxy"),
    ),
  )(
    "keeps from %s no more than a short type name and a code of the shape a driver gives",
    (_name, failure) => {
      const error = new SignUpStoreError("hold a name", failure);
      const cause = error.cause as { name: string; code?: string };

      expect(Object.keys(cause).sort()).toEqual(
        cause.code === undefined ? ["name"] : ["code", "name"],
      );
      expect(cause.name).toMatch(/^[A-Za-z][A-Za-z0-9]{0,63}$/);
      if (cause.code !== undefined) {
        expect(cause.code).toMatch(/^(?:[0-9A-Z]{5}|[A-Z][A-Z0-9_]{1,63})$/);
      }
    },
  );

  it("keeps the type and the SQLSTATE of an honest driver failure, and of an AggregateError its own name and no member", () => {
    expect(new SignUpStoreError("hold a name", secretCarrier()).cause).toEqual({
      name: "Error",
      code: "23514",
    });
    expect(new SignUpStoreError("hold a name", aggregate).cause).toEqual({
      name: "AggregateError",
    });
  });

  it("keeps a name a driver would never give, when it is shaped like an identifier: the pattern is a shape and not a list, so a failure whose name or code carries text keeps up to 64 characters of it", () => {
    const error = new SignUpStoreError("hold a name", nameLooksSafe);

    expect((error.cause as { name: string }).name).toBe(nameLooksSafe.name);
    expect((error.cause as { code?: string }).code).toBe("SECRETCODE");
  });
});

describe("the apex, at the edge of what a host column holds", () => {
  const labelsOfLength = (length: number): string => {
    const labels: string[] = [];
    let remaining = length;
    while (remaining > 0) {
      const label = Math.min(63, remaining);
      labels.push("a".repeat(label));
      remaining -= label + 1;
    }
    return labels.join(".");
  };

  it.each([188, 189, 190])(
    "an apex of %i characters is judged by the one bound, 189",
    (length) => {
      const apex = labelsOfLength(length);

      expect(apex).toHaveLength(length);
      if (length <= LONGEST_TENANT_APEX) {
        expect(() => {
          requireTenantApexShape(apex);
        }).not.toThrow();
      } else {
        expect(() => {
          requireTenantApexShape(apex);
        }).toThrow(RangeError);
      }
    },
  );

  it("builds a canonical host of exactly 253 characters from a 63-character slug and the longest apex, and the batch of 190 is never built", async () => {
    const longest = labelsOfLength(LONGEST_TENANT_APEX);
    const batch = await theBatchFor({ ...VALID_INPUT, tenantApex: longest });
    const domain = batch.find(({ text }) =>
      text.includes("into organization_domains"),
    );

    expect(domain?.values).toContain(longest);
    expect(`${"s".repeat(63)}.${longest}`).toHaveLength(253);
    await expect(
      theBatchFor({
        ...VALID_INPUT,
        tenantApex: labelsOfLength(LONGEST_TENANT_APEX + 1),
      }),
    ).rejects.toThrow();
  });

  it("is a bound the environment reader shares: an apex it calls configured is one the batch can build on (the reader's own limit for an apex is the batch's)", () => {
    const reader = readFileSync(
      join(
        import.meta.dirname,
        "..",
        "..",
        "..",
        "apps",
        "web",
        "src",
        "lib",
        "server",
        "organization",
        "platform-host-variables.ts",
      ),
      "utf8",
    );
    const found = /LONGEST_TENANT_APEX_LENGTH\s*=\s*(\d+)/.exec(reader);

    expect(found?.[1]).toBeDefined();
    expect(Number(found?.[1])).toBeLessThanOrEqual(LONGEST_TENANT_APEX);
  });
});

describe("a provisioning store built on hosts that are not plain lower-case hosts", () => {
  const DATABASE = () =>
    new FakeProvisioningDatabase(() => Date.UTC(2026, 11, 23));
  const MINT = () => "mintedId0000000000001";
  const GOOD = {
    tenantApex: "tenants.example.test",
    platformSignUpHost: "join.tenants.example.test",
    mintId: MINT,
  };

  const MALFORMED_SIGN_UP_HOSTS = [
    ["upper case", "JOIN.tenants.example.test"],
    ["a trailing dot", "join.tenants.example.test."],
    ["a port", "join.tenants.example.test:3000"],
    ["a scheme", "https://join.tenants.example.test"],
    ["a space", " join.tenants.example.test"],
    ["empty", ""],
  ] as const;

  it("refuses each sign-up host that is not a plain lower-case host when the store is built, because it would silently protect nothing", () => {
    const accepted = MALFORMED_SIGN_UP_HOSTS.filter(
      ([, platformSignUpHost]) => {
        try {
          new FakeProvisioningStore(DATABASE(), {
            ...GOOD,
            platformSignUpHost,
          });
          return true;
        } catch {
          return false;
        }
      },
    ).map(([name]) => name);

    expect(accepted).toEqual([]);
  });

  it("names the option it refuses and never its value", () => {
    const build = (): FakeProvisioningStore =>
      new FakeProvisioningStore(DATABASE(), {
        ...GOOD,
        platformSignUpHost: "JOIN.hostile-value.example.test",
      });

    expect(build).toThrow(RangeError);
    expect(build).toThrow(/sign-up host/);
    expect(build).not.toThrow(/hostile-value/);
  });

  it("refuses each apex the batch's own builder refuses when the store is built", () => {
    const accepted = [
      ["upper case", "Tenants.example.test"],
      ["a port", "tenants.example.test:8080"],
      ["190 characters", labelsOfApex(190)],
    ]
      .filter(([, tenantApex]) => {
        expect(() => {
          requireTenantApexShape(tenantApex ?? "");
        }).toThrow(RangeError);
        try {
          new FakeProvisioningStore(DATABASE(), {
            ...GOOD,
            tenantApex: tenantApex ?? "",
          });
          return true;
        } catch {
          return false;
        }
      })
      .map(([name]) => name);

    expect(accepted).toEqual([]);
  });
});

function labelsOfApex(length: number): string {
  const labels: string[] = [];
  let remaining = length;
  while (remaining > 0) {
    const label = Math.min(63, remaining);
    labels.push("a".repeat(label));
    remaining -= label + 1;
  }
  return labels.join(".");
}
