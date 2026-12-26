import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { parseOrganizationId } from "../src/organization-directory.js";
import {
  PROVISIONING_STEP_ORDER,
  PROVISIONING_STEPS,
  provisioningStatements,
} from "../src/provisioning-batch.js";
import type { ProvisioningInput } from "../src/provisioning-batch.js";
import { referencesWithoutAnOrganizationPredicate } from "./support/organization-predicate-census.js";
import {
  newRecordingExecutor,
  statementsBuiltUnder,
} from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";

/**
 * The batch's order and shape as text (ADR 0201 decision 3): one list, the guard first, inserts only after it, every
 * value that varies bound and not composed, no update, delete, conflict clause or `returning`. It is a reading of text.
 * That the guard aborts the batch is probe P6 and is not shown here.
 */
const ORGANIZATION = parseOrganizationId(424_242);
const INPUT: ProvisioningInput = {
  signUpId: "SIGNUP-ID-SENTINEL-01",
  accountId: "ACCOUNT-ID-SENTINEL-1",
  passwordHash:
    "$argon2id$v=19$m=1,t=1,p=1$SENTINELSALTSENTINEL$SENTINELHASHSENTINELHASH",
  consentVersion: "consent-sentinel.1",
  versionId: "VERSION-ID-SENTINEL-1",
  tenantApex: "apex-sentinel.example.test",
};

const EXPECTED_ORDER = [
  "guard",
  "organization",
  "canonical-domain",
  "administrator",
  "settings",
  "csp-report-cursor",
  "catalogue-availability-head",
  "kitchen-defaults",
  "translation-version-one",
  "price-book-version-one",
  "translation-draft",
  "price-book-draft",
];

async function theBatch(): Promise<readonly RecordedStatement[]> {
  return statementsBuiltUnder(ORGANIZATION, (scope) => [
    ...provisioningStatements(scope, INPUT),
  ]);
}

function statementOf(
  statement: RecordedStatement | undefined,
): RecordedStatement {
  if (statement === undefined) throw new Error("the batch built no statement");
  return statement;
}

function flat(statement: RecordedStatement): string {
  return statement.text.replace(/\s+/g, " ").trim().toLowerCase();
}

function writesTheSignUpTable({ text }: RecordedStatement): boolean {
  return /\b(update|insert into|delete from) organization_signups\b/.test(
    text.toLowerCase(),
  );
}

describe("the order of the batch", () => {
  it("is ADR 0201 decision 3's, as one list the statements are built from", async () => {
    expect(PROVISIONING_STEP_ORDER).toEqual(EXPECTED_ORDER);
    expect(await theBatch()).toHaveLength(EXPECTED_ORDER.length + 1);
  });

  it("ends with the statement that consumes the sign-up row, which no step of the list builds", async () => {
    const statements = (await theBatch()).map(flat);

    expect(statements.at(-1)).toMatch(/^update organization_signups set /);
    expect(
      statements.slice(0, -1).filter((text) => text.startsWith("update")),
    ).toEqual([]);
  });

  it("sends the guard first, and nothing is inserted before it", async () => {
    const statements = (await theBatch()).map(flat);

    expect(PROVISIONING_STEPS[0]?.kind).toBe("guard");
    const firstInsert = statements.findIndex((text) =>
      text.startsWith("insert into"),
    );
    const guardAt = statements.findIndex((text) =>
      text.includes("power(case when"),
    );
    expect(guardAt).toBe(0);
    expect(firstInsert).toBeGreaterThan(guardAt);
    expect(statements.slice(0, firstInsert)).toHaveLength(1);
  });

  it("writes the administrator before the price book version that names it, and the version before the draft that points at it", () => {
    const at = (name: string) => PROVISIONING_STEP_ORDER.indexOf(name as never);

    expect(at("administrator")).toBeLessThan(at("price-book-version-one"));
    expect(at("price-book-version-one")).toBeLessThan(at("price-book-draft"));
    expect(at("organization")).toBeLessThan(at("administrator"));
  });

  it("reaches the executor after its own context statement, in order, on a send that is never repeated", async () => {
    const { executor, transactions } = newRecordingExecutor(ORGANIZATION);

    await executor.queryAll(
      (scope) => [...provisioningStatements(scope, INPUT)],
      {
        repeat: "never",
      },
    );

    const [transaction] = transactions;
    expect(transaction?.statements).toHaveLength(EXPECTED_ORDER.length + 2);
    expect(transaction?.statements[0]?.text).toMatch(/set_config/);
    expect(transaction?.statements.slice(1).map(flat)).toEqual(
      (await theBatch()).map(flat),
    );
  });
});

describe("the guard", () => {
  it("locks the live sign-up row and raises unless there is exactly one, as the ADR states it", async () => {
    const [guard] = await theBatch();
    const text = flat(statementOf(guard));

    expect(text).toBe(
      "with live as ( select id from organization_signups " +
        "where id = ?::text and consumed_at is null and expires_at > now() for update ) " +
        "select power(case when (select count(*) from live) = 1 then 1 else 0 end, -1) as is_sign_up_live".replace(
          /\s+/g,
          " ",
        ),
    );
    expect(guard?.values).toEqual([INPUT.signUpId]);
  });
});

describe("what the statements are not", () => {
  it("write nothing but inserts after the guard: no update, delete, conflict clause, returning or select list of a tenant table", async () => {
    const [, ...afterTheGuardAndConsume] = (await theBatch()).map(flat);
    const afterTheGuard = afterTheGuardAndConsume.slice(0, -1);

    expect(afterTheGuard).toHaveLength(EXPECTED_ORDER.length - 1);
    for (const text of afterTheGuard) {
      expect(text).toMatch(/^insert into /);
      expect(text).not.toMatch(
        /\b(update|delete|truncate|returning|on conflict|do nothing|merge)\b/,
      );
    }
  });

  it("is a guard that reads and locks, and writes nothing", async () => {
    const [guard] = (await theBatch()).map(flat);

    expect(guard).not.toMatch(
      /\b(insert|delete|truncate|returning|on conflict)\b/,
    );
  });
});

describe("what varies is bound, and what is written is the new organization's", () => {
  it("holds no value of the input in any statement's text, and each is among the bound values", async () => {
    const statements = await theBatch();
    const everyValue = statements.flatMap(({ values }) => values);

    for (const sentinel of Object.values(INPUT)) {
      for (const { text } of statements) expect(text).not.toContain(sentinel);
      expect(everyValue).toContain(sentinel);
    }
    expect(everyValue.map(String).join("\n")).not.toContain("undefined");
  });

  it("binds the organization's id as the scope's, and never writes a digit of it into a text", async () => {
    const statements = await theBatch();
    const inserts = statements.filter(({ text }) =>
      /organization_id|insert into organizations/.test(text),
    );

    expect(inserts.length).toBe(EXPECTED_ORDER.length);
    for (const { text, values } of inserts) {
      expect(text).not.toContain(String(ORGANIZATION));
      expect(values).toContain(ORGANIZATION);
    }
  });

  it("copies the e-mail and the address from the sign-up row and never binds them", async () => {
    const statements = (await theBatch()).slice(0, -1);
    const fromTheRow = statements.filter(({ text }) => text.includes("email"));

    expect(fromTheRow.length).toBeGreaterThan(0);
    for (const { text, values } of fromTheRow) {
      const bound = values.filter((value) => value !== INPUT.passwordHash);
      expect(text).toContain("from organization_signups s");
      expect(bound.map(String).join("\n")).not.toMatch(/\$|@/);
    }
  });

  it("binds the consent version once, in the accounts insert, and no statement reads or writes it on the sign-up table", async () => {
    const statements = await theBatch();

    const bindingTheVersion = statements.filter(({ values }) =>
      values.includes(INPUT.consentVersion),
    );
    expect(bindingTheVersion.map(flat)).toEqual([
      expect.stringContaining("insert into accounts"),
    ]);
    expect(
      statements
        .flatMap(({ values }) => values)
        .filter((value) => value === INPUT.consentVersion),
    ).toHaveLength(1);
    for (const statement of statements) {
      expect(flat(statement)).not.toContain("s.consent_version");
    }
    for (const statement of statements.filter(writesTheSignUpTable)) {
      expect(flat(statement)).not.toMatch(/consent|privacy/);
    }
  });

  it("binds the password hash once, in the accounts insert, and no statement reads or writes it on the sign-up table", async () => {
    const statements = await theBatch();

    const bindingTheHash = statements.filter(({ values }) =>
      values.includes(INPUT.passwordHash),
    );
    expect(bindingTheHash.map(flat)).toEqual([
      expect.stringContaining("insert into accounts"),
    ]);
    expect(
      statements
        .flatMap(({ values }) => values)
        .filter((value) => value === INPUT.passwordHash),
    ).toHaveLength(1);
    for (const statement of statements) {
      expect(flat(statement)).not.toContain("s.password_hash");
    }
    for (const statement of statements.filter(writesTheSignUpTable)) {
      expect(flat(statement)).not.toContain("password_hash");
    }
  });

  it("writes a host that is the slug and the apex, joined by a dot, in one canonical row", async () => {
    const [domain] = (await theBatch()).filter(({ text }) =>
      text.includes("insert into organization_domains"),
    );

    expect(flat(statementOf(domain))).toContain(
      "select s.slug || '.' || ?::text, ?::bigint, 'subdomain', now(), true",
    );
    expect(domain?.values).toEqual([
      INPUT.tenantApex,
      ORGANIZATION,
      INPUT.signUpId,
    ]);
  });
});

describe("a batch whose guard was dropped creates nothing", () => {
  const LIVE_ROW = "s.consumed_at is null and s.expires_at > now()";

  it("asks for a live sign-up row in every statement that copies from it, and the consume for an unconsumed one", async () => {
    const statements = (await theBatch()).map(flat);
    const copies = statements.filter((text) =>
      text.includes("from organization_signups s"),
    );

    expect(copies).toHaveLength(4);
    for (const text of copies) {
      expect(text).toContain(`where s.id = ?::text and ${LIVE_ROW}`);
    }
    expect(statements.at(-1)).toContain(
      "where id = ?::text and consumed_at is null",
    );
  });
});

describe("the batch has one builder, and a settlement one reader of the state", () => {
  const SOURCE_FOLDER = join(import.meta.dirname, "..", "src");
  const STEP_MODULES = [
    "provisioning-sign-up-statements",
    "provisioning-seed-statements",
    "provisioning-consume-statement",
  ];

  it("is the only module of the package that imports a module a step is built in", () => {
    const importers = readdirSync(SOURCE_FOLDER)
      .filter((file) => file.endsWith(".ts"))
      .filter((file) => {
        const text = readFileSync(join(SOURCE_FOLDER, file), "utf8");
        return STEP_MODULES.some((module) => text.includes(`/${module}.js"`));
      });

    expect(importers).toEqual(["provisioning-batch.ts"]);
  });

  it("is the only module of the package that names `settledOutcomeOf`, so no store settles from reads it ordered itself", () => {
    const namers = readdirSync(SOURCE_FOLDER)
      .filter((file) => file.endsWith(".ts"))
      .filter((file) =>
        readFileSync(join(SOURCE_FOLDER, file), "utf8").includes(
          "settledOutcomeOf",
        ),
      );

    expect(namers).toEqual(["provisioning-store.ts"]);
  });

  it("does not export the steps' builders, only their names, kinds and tables", () => {
    for (const step of PROVISIONING_STEPS) {
      expect(Object.keys(step).sort()).toEqual(["kind", "name", "table"]);
    }
  });
});

describe("the statement rule of M18 W6a", () => {
  it("accepts every statement of the batch: each tenant insert lists organization_id first, and no tenant table is read unfiltered", async () => {
    for (const statement of await theBatch()) {
      expect(referencesWithoutAnOrganizationPredicate(statement.text)).toEqual(
        [],
      );
    }
  });
});

describe("what the builders refuse", () => {
  it.each([
    ["an account id of the wrong shape", { accountId: "short" }],
    ["a version id of the wrong shape", { versionId: "bad id with spaces!" }],
    ["a password hash that is not in the PHC form", { passwordHash: "hash" }],
    ["a consent version with a space", { consentVersion: "version 1" }],
    ["an empty consent version", { consentVersion: "" }],
    [
      "a bcrypt-shaped password hash",
      {
        passwordHash:
          "$2b$12$abcdefghijklmnopqrstuvABCDEFGHIJKLMNOPQRSTUVWXYZ01234",
      },
    ],
    [
      "a scrypt-shaped password hash",
      {
        passwordHash:
          "$scrypt$ln=16,r=8,p=1$c2VudGluZWxzYWx0bmV2ZXJyZXR1cm5lZA$c2VudGluZWxoYXNobmV2ZXJyZXR1cm5lZA",
      },
    ],
    [
      "a password hash with a trailing newline",
      { passwordHash: `${INPUT.passwordHash}\n` },
    ],
    [
      "a password hash with a NUL in it",
      { passwordHash: INPUT.passwordHash.replace("m=1", "m=1\u0000") },
    ],
  ])("%s, before any statement is sent", async (_case, change) => {
    await expect(
      statementsBuiltUnder(ORGANIZATION, (scope) => [
        ...provisioningStatements(scope, { ...INPUT, ...change }),
      ]),
    ).rejects.toThrow();
  });
});
