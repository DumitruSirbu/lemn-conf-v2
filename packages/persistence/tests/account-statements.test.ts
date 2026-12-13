import { describe, expect, it } from "vitest";

import {
  changePasswordStatements,
  completeResetStatements,
  confirmEmailStatement,
  createUnverifiedStatement,
  fillProfileBlanksStatement,
  findByIdStatement,
  findByLiveTokenStatement,
  findByNormalFormStatement,
  findProfileStatement,
  issueTokenStatement,
  replacePasswordHashStatement,
  replaceUnverifiedRegistrationStatement,
  updateProfileStatement,
} from "../src/account-statements.js";
import type { StatementListBuilder } from "../src/scoped-executor.js";
import { builtOnAttempt } from "./support/built-statements.js";
import { FAKE_ORGANIZATION_A } from "./support/fake-organizations.js";
import {
  everyOrganizationParameterIs,
  normalisedText,
  unscopedReferencesIn,
} from "./support/organization-scoping.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";

/**
 * `NeonAccountStore`'s statements as builders read through an executor's scope: what each says about its organization
 * (ADR 0197 decision 2: every insert column list, `where`, sub-select, join and retry arm), and what the rest of its
 * text leaves alone. No database: the text is the claim.
 */
const ORGANIZATION = FAKE_ORGANIZATION_A;
const ACCOUNT_ID = "A".repeat(21);
const TOKEN_HASH = "c".repeat(64);
const PASSWORD_HASH = `$argon2id$v=19$m=19456,t=2,p=1$${"A".repeat(22)}$${"B".repeat(43)}`;
const NEW_PASSWORD_HASH = `$argon2id$v=19$m=19456,t=2,p=1$${"C".repeat(22)}$${"D".repeat(43)}`;
const EMAIL_NORMAL_FORM = "ana@example.md";
const EXPIRES_AT = new Date("2030-01-01T00:00:00.000Z");
const REVERT_PURPOSE = "email-change-revert";

const NEW_ACCOUNT = {
  email: "Ana@Example.md",
  emailNormalForm: EMAIL_NORMAL_FORM,
  phone: { entered: "069 000 111", normalForm: "+37369000111" },
  locale: "ro",
  privacyNoticeVersion: "2026-10-draft",
  passwordHash: PASSWORD_HASH,
} as const;

interface Case {
  readonly name: string;
  readonly build: StatementListBuilder<RecordedStatement>;
}

const SINGLE_STATEMENT_CASES: readonly Case[] = [
  {
    name: "findByNormalForm",
    build: (scope) => [findByNormalFormStatement(scope, EMAIL_NORMAL_FORM)],
  },
  {
    name: "findById",
    build: (scope) => [findByIdStatement(scope, ACCOUNT_ID)],
  },
  {
    name: "findProfile",
    build: (scope) => [findProfileStatement(scope, ACCOUNT_ID)],
  },
  {
    name: "updateProfile",
    build: (scope) => [
      updateProfileStatement(scope, {
        accountId: ACCOUNT_ID,
        changes: { name: "Ana" },
      }),
    ],
  },
  {
    name: "fillProfileBlanks",
    build: (scope) => [
      fillProfileBlanksStatement(scope, {
        accountId: ACCOUNT_ID,
        fill: {
          name: "Ana",
          address: "Chisinau",
          phone: { entered: "069 000 111", normalForm: "+37369000111" },
        },
      }),
    ],
  },
  {
    name: "findByLiveToken",
    build: (scope) => [
      findByLiveTokenStatement(scope, {
        tokenHash: TOKEN_HASH,
        purpose: "reset-password",
      }),
    ],
  },
  {
    name: "createUnverified",
    build: (scope) => [
      createUnverifiedStatement(scope, {
        account: NEW_ACCOUNT,
        accountId: ACCOUNT_ID,
      }),
    ],
  },
  {
    name: "replaceUnverifiedRegistration",
    build: (scope) => [
      replaceUnverifiedRegistrationStatement(scope, {
        emailNormalForm: EMAIL_NORMAL_FORM,
        phone: undefined,
        locale: "ro",
        privacyNoticeVersion: "2026-10-draft",
        passwordHash: PASSWORD_HASH,
      }),
    ],
  },
  {
    name: "issueToken",
    build: (scope) => [
      issueTokenStatement(scope, {
        accountId: ACCOUNT_ID,
        purpose: "reset-password",
        tokenHash: TOKEN_HASH,
        expiresAt: EXPIRES_AT,
        holdingEmailNormalForm: EMAIL_NORMAL_FORM,
      }),
    ],
  },
  {
    name: "confirmEmail",
    build: (scope) => [
      confirmEmailStatement(scope, {
        tokenHash: TOKEN_HASH,
        accountId: ACCOUNT_ID,
        verifiedPasswordHash: PASSWORD_HASH,
      }),
    ],
  },
  {
    name: "replacePasswordHash",
    build: (scope) => [
      replacePasswordHashStatement(scope, {
        accountId: ACCOUNT_ID,
        expectedPasswordHash: PASSWORD_HASH,
        passwordHash: NEW_PASSWORD_HASH,
      }),
    ],
  },
];

const RESET = { tokenHash: TOKEN_HASH, passwordHash: NEW_PASSWORD_HASH };
const CHANGE = {
  accountId: ACCOUNT_ID,
  expectedPasswordHash: PASSWORD_HASH,
  passwordHash: NEW_PASSWORD_HASH,
};

const TRANSACTION_CASES: readonly Case[] = [
  {
    name: "completeReset",
    build: (scope) => completeResetStatements(scope, RESET),
  },
  {
    name: "changePassword",
    build: (scope) => changePasswordStatements(scope, CHANGE),
  },
];

const ALL_CASES = [...SINGLE_STATEMENT_CASES, ...TRANSACTION_CASES];

async function firstSendOf(build: Case["build"]): Promise<RecordedStatement[]> {
  const { statements } = await builtOnAttempt(ORGANIZATION, build, {
    isRetry: false,
  });
  return [...statements];
}

async function onlyStatementOf(
  build: Case["build"],
  isRetry = false,
): Promise<RecordedStatement> {
  const { statements } = await builtOnAttempt(ORGANIZATION, build, { isRetry });
  const [statement, ...others] = statements;
  if (statement === undefined || others.length > 0) {
    throw new Error("expected exactly one statement");
  }
  return statement;
}

/** The statement a destructured send held at that place, which a test that reads it has already counted. */
function present(statement: RecordedStatement | undefined): RecordedStatement {
  if (statement === undefined) throw new Error("no such statement");
  return statement;
}

function findCase(name: string): Case {
  const found = ALL_CASES.find((candidate) => candidate.name === name);
  if (found === undefined) throw new Error(`no case ${name}`);
  return found;
}

describe("every account statement names its organization (ADR 0197 decision 2)", () => {
  it.each(ALL_CASES.map(({ name }) => name))(
    "%s scopes every reference to a tenant table, on a first send and on a repeat",
    async (name) => {
      const { build } = findCase(name);

      for (const isRetry of [false, true]) {
        const built = await builtOnAttempt(ORGANIZATION, build, { isRetry });

        expect(built.statements.length).toBeGreaterThan(0);
        for (const statement of built.statements) {
          expect(unscopedReferencesIn(statement)).toEqual([]);
          expect(everyOrganizationParameterIs(statement, ORGANIZATION)).toBe(
            true,
          );
        }
      }
    },
  );

  it.each(ALL_CASES.map(({ name }) => name))(
    "%s never writes `do update` (W4b-5: no upsert over a global key is introduced)",
    async (name) => {
      const statements = await firstSendOf(findCase(name).build);

      for (const statement of statements) {
        expect(normalisedText(statement)).not.toContain("do update");
      }
    },
  );

  it("the scoping check fails a statement that leaves one reference unscoped", () => {
    const unscoped: RecordedStatement = {
      text: "select 1 from accounts a where a.organization_id = ?::bigint and exists (select 1 from account_email_tokens t where t.token_hash = ?)",
      numberedText: "",
      values: [ORGANIZATION, TOKEN_HASH],
    };

    expect(unscopedReferencesIn(unscoped)).toEqual([
      "t: 1 references, 0 scoped",
    ]);
  });
});

describe("findByNormalForm, findById and findProfile read one organization's account", () => {
  it("finds an account by its normal form within the organization", async () => {
    const statement = await onlyStatementOf(findCase("findByNormalForm").build);

    expect(normalisedText(statement)).toBe(
      "select a.id, a.email, a.password_hash, a.role, a.locale, (a.email_verified_at is not null) as is_email_verified from accounts a where a.organization_id = ?::bigint and a.email_normal_form = ?",
    );
    expect(statement.values).toEqual([ORGANIZATION, EMAIL_NORMAL_FORM]);
  });

  it("finds an account by its id within the organization", async () => {
    const statement = await onlyStatementOf(findCase("findById").build);

    expect(normalisedText(statement)).toMatch(
      /from accounts a where a\.organization_id = \?::bigint and a\.id = \?$/,
    );
    expect(statement.values).toEqual([ORGANIZATION, ACCOUNT_ID]);
  });

  it("reads the three profile columns and nothing else of the row", async () => {
    const statement = await onlyStatementOf(findCase("findProfile").build);

    expect(normalisedText(statement)).toBe(
      "select a.name, a.address, a.phone from accounts a where a.organization_id = ?::bigint and a.id = ?",
    );
    expect(statement.values).toEqual([ORGANIZATION, ACCOUNT_ID]);
  });
});

describe("updateProfile writes the four profile columns and updated_at, in one organization, and nothing else", () => {
  function updateOf(
    changes: Parameters<typeof updateProfileStatement>[1]["changes"],
  ): Promise<RecordedStatement> {
    return onlyStatementOf((scope) => [
      updateProfileStatement(scope, { accountId: ACCOUNT_ID, changes }),
    ]);
  }

  it("sets each column only when its flag is true, otherwise to itself, for the organization's account", async () => {
    const text = normalisedText(await updateOf({ name: "Ana" }));

    expect(text).toContain(
      "set name = case when ?::boolean then ?::text else name end",
    );
    expect(text).toContain(
      "phone_normal_form = case when ?::boolean then ?::text else phone_normal_form end",
    );
    expect(text).toMatch(
      /updated_at = now\(\) where organization_id = \?::bigint and id = \? returning id$/,
    );
  });

  it("assigns exactly name, address, phone, phone_normal_form and updated_at", async () => {
    const text = normalisedText(await updateOf({ name: "Ana" }));
    const assigned = [...text.matchAll(/(?:\bset |, )([a-z_]+) = /g)].map(
      (match) => match[1],
    );

    expect(assigned).toEqual([
      "name",
      "address",
      "phone",
      "phone_normal_form",
      "updated_at",
    ]);
  });

  it("flags an absent member false and binds it null; the organization and the account come last", async () => {
    const statement = await updateOf({ name: "Ana" });

    expect(statement.values).toEqual([
      true,
      "Ana",
      false,
      null,
      false,
      null,
      false,
      null,
      ORGANIZATION,
      ACCOUNT_ID,
    ]);
  });

  it("flags an empty text true and binds it null, which clears the column", async () => {
    const statement = await updateOf({ name: "", address: "" });

    expect(statement.values.slice(0, 8)).toEqual([
      true,
      null,
      true,
      null,
      false,
      null,
      false,
      null,
    ]);
  });

  it("flags the phone pair together, set or cleared", async () => {
    const set = await updateOf({
      phone: { phone: "079 123 456", phoneNormalForm: "+37379123456" },
    });
    const cleared = await updateOf({
      phone: { phone: null, phoneNormalForm: null },
    });

    expect(set.values.slice(4, 8)).toEqual([
      true,
      "079 123 456",
      true,
      "+37379123456",
    ]);
    expect(cleared.values.slice(4, 8)).toEqual([true, null, true, null]);
  });

  it("never names the address, the password, the role or the verification", async () => {
    const words = new Set(
      normalisedText(await updateOf({ name: "Ana" })).match(
        /[a-z_][a-z0-9_]*/g,
      ),
    );

    for (const column of [
      "email",
      "email_normal_form",
      "password_hash",
      "role",
      "email_verified_at",
      "password_changed_at",
    ]) {
      expect(words.has(column)).toBe(false);
    }
  });
});

describe("fillProfileBlanks writes the four profile columns only where a column is null, in one organization", () => {
  it("is one update that sets each column from the request only while the column is null, and names no other table", async () => {
    const statement = await onlyStatementOf(
      findCase("fillProfileBlanks").build,
    );
    const text = normalisedText(statement);

    expect(text).toMatch(
      /^update accounts set name = case when name is null then \?::text else name end/,
    );
    expect(text).toContain(
      "phone_normal_form = case when phone is null then ?::text else phone_normal_form end",
    );
    expect(text).toMatch(
      /updated_at = now\(\) where organization_id = \?::bigint and id = \? and \(name is null or phone is null or \(address is null and \?::text is not null\)\) returning id$/,
    );
    expect(new Set(text.match(/[a-z_][a-z0-9_]*/g)).has("select")).toBe(false);
  });

  it("binds the request's values in their forms, then the organization and the account, then the locality again", async () => {
    const statement = await onlyStatementOf(
      findCase("fillProfileBlanks").build,
    );

    expect(statement.values).toEqual([
      "Ana",
      "Chisinau",
      "069 000 111",
      "+37369000111",
      ORGANIZATION,
      ACCOUNT_ID,
      "Chisinau",
    ]);
  });

  it("binds an absent locality as null in both places", async () => {
    const statement = await onlyStatementOf((scope) => [
      fillProfileBlanksStatement(scope, {
        accountId: ACCOUNT_ID,
        fill: {
          name: "Ana",
          address: undefined,
          phone: { entered: "069 000 111", normalForm: "+37369000111" },
        },
      }),
    ]);

    expect(statement.values).toEqual([
      "Ana",
      null,
      "069 000 111",
      "+37369000111",
      ORGANIZATION,
      ACCOUNT_ID,
      null,
    ]);
  });
});

describe("findByLiveToken", () => {
  it("scopes the token, the joined account and the newer-token sub-select", async () => {
    const statement = await onlyStatementOf(findCase("findByLiveToken").build);
    const text = normalisedText(statement);

    expect(text).toContain(
      "join accounts a on a.id = t.account_id and a.organization_id = ?::bigint where t.organization_id = ?::bigint and t.token_hash = ?",
    );
    expect(text).toContain(
      "select 1 from account_email_tokens newer where newer.organization_id = ?::bigint and newer.account_id = t.account_id",
    );
    expect(statement.values).toEqual([
      ORGANIZATION,
      ORGANIZATION,
      TOKEN_HASH,
      "reset-password",
      ORGANIZATION,
    ]);
  });
});

describe("createUnverified: one statement, the address refused when held or reserved, per organization", () => {
  async function createStatement(): Promise<RecordedStatement> {
    return onlyStatementOf(findCase("createUnverified").build);
  }

  it("lists organization_id first in the insert's columns and selects it first", async () => {
    const text = normalisedText(await createStatement());

    expect(text).toContain(
      "insert into accounts ( organization_id, id, email, email_normal_form, password_hash, locale, phone, phone_normal_form, privacy_notice_version ) select ?::bigint, ?, ?, ?, ?, ?, ?::text, ?::text, ?",
    );
  });

  it("holds both predicates over the statement's one snapshot, each read of accounts and tokens scoped", async () => {
    const text = normalisedText(await createStatement());

    expect(text).toContain(
      "where not exists ( select 1 from accounts holder where holder.organization_id = ?::bigint and holder.email_normal_form = ? ) and not (select is_live from reservation) on conflict do nothing",
    );
    expect(text).toContain(
      "from account_email_tokens r where r.organization_id = ?::bigint and r.purpose = ?",
    );
    expect(text.split("holder.organization_id = ?::bigint").length - 1).toBe(2);
  });

  it("reads the reservation once, in a materialized CTE, and no other part of the statement touches the token table", async () => {
    const text = normalisedText(await createStatement());

    expect(text).toMatch(/^with reservation as materialized \(/);
    expect(text.split("account_email_tokens").length - 1).toBe(1);
  });

  it("keeps on conflict do nothing without a target, as the backstop, and never `do update`", async () => {
    const text = normalisedText(await createStatement());

    expect(text).toContain("on conflict do nothing returning id");
    expect(text).not.toContain("do update");
  });

  it("finds a retry's own landed row by this call's id within the organization", async () => {
    const text = normalisedText(await createStatement());

    expect(text).toContain(
      "(select a.id from accounts a where a.organization_id = ?::bigint and a.id = ? and a.email_normal_form = ?)",
    );
  });

  it("binds the undo purpose as a value, never in the text", async () => {
    const statement = await createStatement();

    expect(statement.values).toContain(REVERT_PURPOSE);
    expect(normalisedText(statement)).not.toContain(REVERT_PURPOSE);
  });
});

describe("replaceUnverifiedRegistration", () => {
  it("replaces only an unverified account of the organization holding the address", async () => {
    const statement = await onlyStatementOf(
      findCase("replaceUnverifiedRegistration").build,
    );

    expect(normalisedText(statement)).toMatch(
      /where organization_id = \?::bigint and email_normal_form = \? and email_verified_at is null returning id$/,
    );
    expect(statement.values.slice(-2)).toEqual([
      ORGANIZATION,
      EMAIL_NORMAL_FORM,
    ]);
  });
});

describe("issueToken", () => {
  async function issueStatement(
    holdingEmailNormalForm: string | undefined,
  ): Promise<RecordedStatement> {
    return onlyStatementOf((scope) => [
      issueTokenStatement(scope, {
        accountId: ACCOUNT_ID,
        purpose: "reset-password",
        tokenHash: TOKEN_HASH,
        expiresAt: EXPIRES_AT,
        ...(holdingEmailNormalForm === undefined
          ? {}
          : { holdingEmailNormalForm }),
      }),
    ]);
  }

  it("inserts the organization with the token, from a select of the organization's account locked for share", async () => {
    const text = normalisedText(await issueStatement(EMAIL_NORMAL_FORM));

    expect(text).toContain(
      "insert into account_email_tokens (organization_id, token_hash, account_id, purpose, expires_at) select ?::bigint, ?, a.id, ?, ?::timestamptz from accounts a where a.organization_id = ?::bigint and a.id = ?",
    );
  });

  it("puts the address predicate on the locked row, and locks it for share before the conflict clause", async () => {
    const text = normalisedText(await issueStatement(EMAIL_NORMAL_FORM));

    expect(text).toContain(
      "and (?::text is null or a.email_normal_form = ?::text) for share of a on conflict (token_hash) do nothing",
    );
  });

  it("finds an earlier attempt's row only in the organization, under the same account and purpose", async () => {
    const text = normalisedText(await issueStatement(undefined));

    expect(text).toContain(
      "select t.token_hash from account_email_tokens t where t.organization_id = ?::bigint and t.token_hash = ? and t.account_id = ? and t.purpose = ?",
    );
  });

  it("binds the address to both of its places, and null to both when the caller names none", async () => {
    const named = await issueStatement(EMAIL_NORMAL_FORM);
    const unnamed = await issueStatement(undefined);

    expect(named.values).toEqual([
      ORGANIZATION,
      TOKEN_HASH,
      "reset-password",
      EXPIRES_AT.toISOString(),
      ORGANIZATION,
      ACCOUNT_ID,
      EMAIL_NORMAL_FORM,
      EMAIL_NORMAL_FORM,
      ORGANIZATION,
      TOKEN_HASH,
      ACCOUNT_ID,
      "reset-password",
    ]);
    expect(unnamed.values.slice(6, 8)).toEqual([null, null]);
  });
});

describe("confirmEmail", () => {
  function confirmationOn(isRetry: boolean): Promise<RecordedStatement> {
    return onlyStatementOf(findCase("confirmEmail").build, isRetry);
  }

  it("locks the organization's account for update and consumes the newest live token of that account", async () => {
    const text = normalisedText(await confirmationOn(false));

    expect(text).toContain(
      "select l.id from accounts l where l.organization_id = ?::bigint and l.id = ? and l.password_hash = ? for update",
    );
    expect(text).toContain(
      "update account_email_tokens t set used_at = now() where t.organization_id = ?::bigint and t.token_hash = ? and t.account_id in (select id from locked)",
    );
    expect(text).toContain(
      "update account_email_tokens s set used_at = now() where s.organization_id = ?::bigint and s.account_id in (select account_id from consumed)",
    );
    expect(text).toContain(
      "update accounts c set email_verified_at = coalesce(c.email_verified_at, now()), updated_at = now() where c.organization_id = ?::bigint and c.id in (select account_id from consumed)",
    );
  });

  it.each([false, true])(
    "binds the retry flag %s, and scopes the retry arm's token and account on both",
    async (isRetry) => {
      const statement = await confirmationOn(isRetry);
      const text = normalisedText(statement);
      const arm = text.slice(text.indexOf("?::boolean and exists"));

      expect(statement.values).toContain(isRetry);
      expect(arm).toContain(
        "join accounts a on a.id = t.account_id and a.organization_id = ?::bigint",
      );
      expect(arm).toContain(
        "where t.organization_id = ?::bigint and t.token_hash = ?",
      );
    },
  );
});

describe("completeReset: two statements in one READ COMMITTED transaction", () => {
  const completeReset: StatementListBuilder<RecordedStatement> = (scope) =>
    completeResetStatements(scope, RESET);

  it("names its isolation as the executor's option, so the repeatable snapshot of the context never replaces the fresh one", async () => {
    const sent = await builtOnAttempt(ORGANIZATION, completeReset, {
      isRetry: false,
      options: { isolation: "ReadCommitted" },
    });

    expect(sent.mode).toEqual({ isolationLevel: "ReadCommitted" });
    expect(sent.statements).toHaveLength(2);
  });

  it("consumes the token only for a verified account of the organization, issued no earlier than its last password change", async () => {
    const [consume] = await firstSendOf(completeReset);
    const text = normalisedText(present(consume));

    expect(text).toContain(
      "exists ( select 1 from accounts a where a.organization_id = ?::bigint and a.id = t.account_id and a.email_verified_at is not null and t.created_at >= a.password_changed_at )",
    );
  });

  it("retires every other unused token but the undo link, bound and not inlined", async () => {
    const [consume] = await firstSendOf(completeReset);
    const statement = present(consume);

    expect(normalisedText(statement)).toContain(
      "and s.token_hash <> ? and s.purpose <> ? returning s.token_hash",
    );
    expect(statement.values).toContain(REVERT_PURPOSE);
    expect(normalisedText(statement)).not.toContain(REVERT_PURPOSE);
  });

  it("stamps password_changed_at with the wall clock, not the transaction's now()", async () => {
    const [consume] = await firstSendOf(completeReset);
    const text = normalisedText(present(consume));

    expect(text).toContain("password_changed_at = clock_timestamp()");
    expect(text).not.toMatch(/password_changed_at = now\(\)/);
  });

  it.each([false, true])(
    "binds the retry flag %s in the first statement, with the arm scoped on both tables",
    async (isRetry) => {
      const { statements } = await builtOnAttempt(ORGANIZATION, completeReset, {
        isRetry,
      });
      const consume = present(statements[0]);
      const text = normalisedText(consume);
      const arm = text.slice(text.indexOf("?::boolean and exists"));

      expect(consume.values).toContain(isRetry);
      expect(arm).toContain(
        "join accounts a on a.id = t.account_id and a.organization_id = ?::bigint",
      );
      expect(arm).toContain(
        "where t.organization_id = ?::bigint and t.token_hash = ?",
      );
    },
  );

  it("revokes the account's sessions of the organization, for a token this transaction used", async () => {
    const [, revoke] = await firstSendOf(completeReset);

    expect(normalisedText(present(revoke))).toBe(
      "update account_sessions set revoked_at = now() where organization_id = ?::bigint and revoked_at is null and account_id in ( select t.account_id from account_email_tokens t where t.organization_id = ?::bigint and t.token_hash = ? and t.purpose = ? and t.used_at = now() ) returning token_hash",
    );
  });
});

describe("replacePasswordHash", () => {
  it.each([false, true])(
    "compare-and-sets the hash in the organization, and binds the retry flag %s over a scoped arm",
    async (isRetry) => {
      const statement = await onlyStatementOf(
        findCase("replacePasswordHash").build,
        isRetry,
      );
      const text = normalisedText(statement);

      expect(text).toContain(
        "update accounts set password_hash = ?, updated_at = now() where organization_id = ?::bigint and id = ? and password_hash = ? returning id",
      );
      expect(text).toContain(
        "?::boolean and exists ( select 1 from accounts a where a.organization_id = ?::bigint and a.id = ? and a.password_hash = ? )",
      );
      expect(statement.values).toEqual([
        NEW_PASSWORD_HASH,
        ORGANIZATION,
        ACCOUNT_ID,
        PASSWORD_HASH,
        isRetry,
        ORGANIZATION,
        ACCOUNT_ID,
        NEW_PASSWORD_HASH,
      ]);
    },
  );

  it("leaves password_changed_at alone, because the password did not change", async () => {
    const statement = await onlyStatementOf(
      findCase("replacePasswordHash").build,
    );

    expect(normalisedText(statement)).not.toContain("password_changed_at");
  });
});

describe("changePassword: three statements in one READ COMMITTED transaction", () => {
  const changePassword: StatementListBuilder<RecordedStatement> = (scope) =>
    changePasswordStatements(scope, CHANGE);

  it("names its isolation as the executor's option", async () => {
    const sent = await builtOnAttempt(ORGANIZATION, changePassword, {
      isRetry: false,
      options: { isolation: "ReadCommitted" },
    });

    expect(sent.mode).toEqual({ isolationLevel: "ReadCommitted" });
  });

  it("compare-and-sets the hash, then revokes the sessions, then retires the tokens, in that order", async () => {
    const [change, revoke, retire] = (await firstSendOf(changePassword)).map(
      normalisedText,
    );

    expect(change).toMatch(/^with changed as \( update accounts set /);
    expect(revoke).toMatch(/^update account_sessions set revoked_at = now\(\)/);
    expect(retire).toMatch(
      /^update account_email_tokens set used_at = now\(\)/,
    );
  });

  it("the first statement stamps the change with the wall clock", async () => {
    const [change] = await firstSendOf(changePassword);

    expect(normalisedText(present(change))).toContain(
      "set password_hash = ?, password_changed_at = clock_timestamp(), updated_at = now() where organization_id = ?::bigint and id = ? and password_hash = ? returning id",
    );
  });

  it.each([false, true])(
    "the first statement binds the retry flag %s, and its arm reads the account of the organization",
    async (isRetry) => {
      const { statements } = await builtOnAttempt(
        ORGANIZATION,
        changePassword,
        {
          isRetry,
        },
      );
      const [change] = statements;

      expect(change?.values).toEqual([
        NEW_PASSWORD_HASH,
        ORGANIZATION,
        ACCOUNT_ID,
        PASSWORD_HASH,
        isRetry,
        ORGANIZATION,
        ACCOUNT_ID,
        NEW_PASSWORD_HASH,
      ]);
      expect(normalisedText(present(change))).toContain(
        "?::boolean and exists ( select 1 from accounts a where a.organization_id = ?::bigint and a.id = ? and a.password_hash = ? )",
      );
    },
  );

  it("revokes only the organization's account's unrevoked sessions, and only when this transaction changed the hash", async () => {
    const [, revoke] = await firstSendOf(changePassword);

    expect(normalisedText(present(revoke))).toBe(
      "update account_sessions set revoked_at = now() where organization_id = ?::bigint and revoked_at is null and account_id = ? and exists ( select 1 from accounts a where a.organization_id = ?::bigint and a.id = ? and a.password_hash = ? and a.updated_at = now() )",
    );
    expect(present(revoke).values).toEqual([
      ORGANIZATION,
      ACCOUNT_ID,
      ORGANIZATION,
      ACCOUNT_ID,
      NEW_PASSWORD_HASH,
    ]);
  });

  it("retires every unused token but the undo link under the same condition, the purpose bound and not inlined", async () => {
    const [, , retire] = await firstSendOf(changePassword);

    expect(normalisedText(present(retire))).toBe(
      "update account_email_tokens set used_at = now() where organization_id = ?::bigint and used_at is null and purpose <> ? and account_id = ? and exists ( select 1 from accounts a where a.organization_id = ?::bigint and a.id = ? and a.password_hash = ? and a.updated_at = now() )",
    );
    expect(present(retire).values).toEqual([
      ORGANIZATION,
      REVERT_PURPOSE,
      ACCOUNT_ID,
      ORGANIZATION,
      ACCOUNT_ID,
      NEW_PASSWORD_HASH,
    ]);
  });
});
