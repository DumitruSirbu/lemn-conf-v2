import { NeonDbError } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";

import { parseOrganizationId } from "../src/organization-directory.js";
import type {
  StatementListBuilder,
  StatementScope,
} from "../src/scoped-executor.js";
import {
  issueStatementsByAccount,
  issueStatementsByWriteToken,
  loadSharedStatement,
  revokeByAccountStatement,
  revokeByWriteTokenStatement,
  statusByAccountStatement,
  statusByWriteTokenStatement,
} from "../src/share-link-statements.js";
import {
  newRecordingExecutor,
  statementsBuiltUnder,
} from "./support/recording-scoped-executor.js";
import type {
  RecordedStatement,
  RecordedTransaction,
} from "./support/recording-scoped-executor.js";
import { readOrganizationRule } from "./support/statement-organization-rule.js";

/**
 * A-2 (M18 W4a plan, section 6): every statement the share-link repository sends names the executor's organization on
 * every reference to `designs` and to `design_share_links`, through the alias that reference is read under, on both
 * sides of a join. The id is one no other value of a statement can equal, so a predicate bound to some other parameter
 * cannot pass for it. The number of references is pinned per statement, so a reference a pattern fails to find cannot
 * make a rule vacuously hold.
 */
const ORGANIZATION = parseOrganizationId(73_151);
const ANOTHER_ORGANIZATION = parseOrganizationId(73_152);
const TABLES = ["designs", "design_share_links"] as const;
const COLD_START = new NeonDbError(
  '{"message":"endpoint is suspended","neon:retryable":true}',
);

const WRITE_TOKEN_HASH = "a".repeat(64);
const VISITOR_HASH = "b".repeat(64);
const TOKEN_HASH = "c".repeat(64);
const ACCOUNT = "A".repeat(21);
const DESIGN_ID = "design-under-test";

const WRITE_TOKEN = {
  kind: "write-token",
  writeTokenHash: WRITE_TOKEN_HASH,
  visitorHash: VISITOR_HASH,
} as const;
const ACCOUNT_CREDENTIAL = { kind: "account", accountId: ACCOUNT } as const;
const BY_WRITE_TOKEN = { designId: DESIGN_ID, credential: WRITE_TOKEN };
const BY_ACCOUNT = { designId: DESIGN_ID, credential: ACCOUNT_CREDENTIAL };

type Scope = StatementScope<RecordedStatement>;
type Build = StatementListBuilder<RecordedStatement>;

const ISSUE_BY_WRITE_TOKEN = (scope: Scope) =>
  issueStatementsByWriteToken(scope, {
    ...BY_WRITE_TOKEN,
    tokenHash: TOKEN_HASH,
  });
const ISSUE_BY_ACCOUNT = (scope: Scope) =>
  issueStatementsByAccount(scope, { ...BY_ACCOUNT, tokenHash: TOKEN_HASH });

/** The statements `build` makes on a first attempt, and again on the repeat of an attempt that failed transiently. */
async function builtOnFirstAttemptAndOnRepeat(
  build: Build,
): Promise<{ first: RecordedStatement[]; repeat: RecordedStatement[] }> {
  let hasFailed = false;
  const { executor, transactions } = newRecordingExecutor(
    ORGANIZATION,
    (statements) => {
      if (!hasFailed) {
        hasFailed = true;
        throw COLD_START;
      }
      return statements.map(() => []);
    },
  );
  await executor.queryAll(build);
  const [first, repeat] = transactions.map(statementsAfterContext);
  if (first === undefined || repeat === undefined) {
    throw new Error("the failure was not repeated");
  }
  return { first, repeat };
}

function statementsAfterContext(
  transaction: RecordedTransaction,
): RecordedStatement[] {
  return transaction.statements.slice(1);
}

function readingsOf(statements: readonly RecordedStatement[]) {
  return statements.map((statement) =>
    readOrganizationRule(statement, ORGANIZATION, TABLES),
  );
}

function referenceCountsOf(statements: readonly RecordedStatement[]) {
  return readingsOf(statements).map(({ referenceCount }) => referenceCount);
}

function violationsOf(statements: readonly RecordedStatement[]) {
  return readingsOf(statements).flatMap(({ violations }) => violations);
}

function builtUnderTheOrganization(build: Build): Promise<RecordedStatement[]> {
  return statementsBuiltUnder(ORGANIZATION, build);
}

/** Every alias a statement reads, updates or inserts-from `table` under, in order. */
function aliasesOf(table: string, statement: RecordedStatement): string[] {
  return [
    ...statement.text
      .replace(/\s+/g, " ")
      .matchAll(
        new RegExp(
          `\\b(?:from|join|update) ${table} (?!set\\b|where\\b|for\\b|on\\b)(\\w+)`,
          "g",
        ),
      ),
  ].map(([, alias = ""]) => alias);
}

describe("the share-link statements, under one organization", () => {
  it.each([
    [
      "issue by write token: lock, revoke, insert, read-back",
      ISSUE_BY_WRITE_TOKEN,
      [1, 3, 2, 2],
    ],
    [
      "issue by account: lock, revoke, insert, read-back",
      ISSUE_BY_ACCOUNT,
      [1, 3, 2, 2],
    ],
  ])(
    "names the organization on every reference of %s",
    async (_name, build, counts) => {
      const statements = await builtUnderTheOrganization(build);

      expect(referenceCountsOf(statements)).toEqual(counts);
      expect(violationsOf(statements)).toEqual([]);
    },
  );

  it.each([
    [
      "revoke by write token",
      (scope: Scope) => revokeByWriteTokenStatement(scope, BY_WRITE_TOKEN),
      2,
    ],
    [
      "revoke by account",
      (scope: Scope) => revokeByAccountStatement(scope, BY_ACCOUNT),
      2,
    ],
    [
      "status by write token, whose two checks each name it",
      (scope: Scope) => statusByWriteTokenStatement(scope, BY_WRITE_TOKEN),
      3,
    ],
    [
      "status by account, whose two checks each name it",
      (scope: Scope) => statusByAccountStatement(scope, BY_ACCOUNT),
      3,
    ],
    [
      "the public read, which names it on both sides of its join",
      (scope: Scope) => loadSharedStatement(scope, TOKEN_HASH),
      2,
    ],
  ])(
    "names the organization on every reference of %s",
    async (_name, statementOf, references) => {
      const statements = await builtUnderTheOrganization((scope) => [
        statementOf(scope),
      ]);

      expect(referenceCountsOf(statements)).toEqual([references]);
      expect(violationsOf(statements)).toEqual([]);
    },
  );

  it("reads each reference to a table under an alias of its own, which the rule's per-alias check needs", async () => {
    const statements = await builtUnderTheOrganization((scope) => [
      ...ISSUE_BY_WRITE_TOKEN(scope),
      ...ISSUE_BY_ACCOUNT(scope),
      revokeByWriteTokenStatement(scope, BY_WRITE_TOKEN),
      revokeByAccountStatement(scope, BY_ACCOUNT),
      statusByWriteTokenStatement(scope, BY_WRITE_TOKEN),
      statusByAccountStatement(scope, BY_ACCOUNT),
      loadSharedStatement(scope, TOKEN_HASH),
    ]);

    for (const statement of statements) {
      for (const table of TABLES) {
        const aliases = aliasesOf(table, statement);
        expect(new Set(aliases).size).toBe(aliases.length);
      }
    }
    expect(
      statements.flatMap((statement) => aliasesOf("designs", statement)),
    ).toEqual(expect.arrayContaining(["l", "a", "i", "d"]));
    expect(
      statements.flatMap((statement) =>
        aliasesOf("design_share_links", statement),
      ),
    ).toEqual(expect.arrayContaining(["u", "t", "s"]));
  });

  it("binds the executor's id and no other, whichever organization the executor is", async () => {
    const { executor, transactions } =
      newRecordingExecutor(ANOTHER_ORGANIZATION);
    await executor.queryAll((scope) => [
      ...ISSUE_BY_WRITE_TOKEN(scope),
      ...ISSUE_BY_ACCOUNT(scope),
      revokeByWriteTokenStatement(scope, BY_WRITE_TOKEN),
      statusByAccountStatement(scope, BY_ACCOUNT),
      loadSharedStatement(scope, TOKEN_HASH),
    ]);

    const statements = transactions.flatMap(statementsAfterContext);
    expect(statements).toHaveLength(11);
    for (const { values } of statements) {
      expect(values).not.toContain(ORGANIZATION);
      expect(values).toContain(ANOTHER_ORGANIZATION);
    }
  });

  it("inserts the link with the executor's organization in `organization_id`, and never through the column default", async () => {
    const statements = await builtUnderTheOrganization((scope) => [
      ...ISSUE_BY_WRITE_TOKEN(scope),
      ...ISSUE_BY_ACCOUNT(scope),
    ]);

    const inserts = statements.filter(({ text }) =>
      text.includes("insert into design_share_links"),
    );
    expect(inserts).toHaveLength(2);
    for (const insert of inserts) {
      expect(insert.text).toMatch(
        /insert into design_share_links \(organization_id, token_hash, design_id\)/,
      );
      expect(
        readOrganizationRule(insert, ORGANIZATION, TABLES).violations,
      ).toEqual([]);
    }
  });

  it("scopes the revoking statement's `not exists` sub-select to the organization, as R5 pins", async () => {
    const [, revoke] = await builtUnderTheOrganization(ISSUE_BY_WRITE_TOKEN);

    const text = (revoke?.numberedText ?? "").replace(/\s+/g, " ");
    expect(text).toMatch(
      /not exists \( select 1 from design_share_links t where t\.organization_id = \$\d+::bigint and t\.token_hash = \$\d+ \)/,
    );
  });

  it("names no table but designs and design_share_links, and no delete", async () => {
    const statements = await builtUnderTheOrganization((scope) => [
      ...ISSUE_BY_WRITE_TOKEN(scope),
      ...ISSUE_BY_ACCOUNT(scope),
      revokeByAccountStatement(scope, BY_ACCOUNT),
      loadSharedStatement(scope, TOKEN_HASH),
    ]);

    for (const { text } of statements) {
      expect(text).not.toMatch(
        /\b(contact_submissions|contact_submission_views|design_thumbnails)\b/,
      );
      expect(text).not.toMatch(/\b(delete|truncate|drop)\b/);
    }
  });
});

describe("the retry-only relaxation of issue's read-back (ADR 0145)", () => {
  it("binds the repeat flag false on a first attempt and true on the repeat, in the write-token arm's last statement", async () => {
    const { first, repeat } = await builtOnFirstAttemptAndOnRepeat((scope) =>
      ISSUE_BY_WRITE_TOKEN(scope),
    );

    expect(referenceCountsOf(first)).toEqual([1, 3, 2, 2]);
    expect(violationsOf(first)).toEqual([]);
    expect(violationsOf(repeat)).toEqual([]);
    expect(first.at(-1)?.values).toContain(false);
    expect(first.at(-1)?.values).not.toContain(true);
    expect(repeat.at(-1)?.values).toContain(true);
    expect(repeat.at(-1)?.values).not.toContain(false);
  });

  it("binds the flag in the last statement only: the lock, the revoke and the insert are the same on a repeat", async () => {
    const { first, repeat } = await builtOnFirstAttemptAndOnRepeat((scope) =>
      ISSUE_BY_WRITE_TOKEN(scope),
    );

    expect(repeat.slice(0, 3)).toEqual(first.slice(0, 3));
  });

  it("has no relaxation in the account arm: nothing it sends differs on a repeat", async () => {
    const { first, repeat } = await builtOnFirstAttemptAndOnRepeat((scope) =>
      ISSUE_BY_ACCOUNT(scope),
    );

    expect(repeat).toEqual(first);
    for (const { values } of first) {
      expect(values).not.toContain(true);
      expect(values).not.toContain(false);
    }
  });
});

describe("the reading of the statement rule, over share-link statements that break it", () => {
  async function readingOfTheFirst(build: Build) {
    const [statement] = await builtUnderTheOrganization(build);
    if (statement === undefined)
      throw new Error("the builder made no statement");
    return readOrganizationRule(statement, ORGANIZATION, TABLES);
  }

  it("is red for a join that names the organization on its link side only", async () => {
    const reading = await readingOfTheFirst((scope) => [
      scope.sql`
        select d.document from design_share_links s join designs d on d.id = s.design_id
        where s.organization_id = ${scope.organizationId}::bigint and s.token_hash = ${TOKEN_HASH}
      `,
    ]);

    expect(reading.referenceCount).toBe(2);
    expect(reading.violations).toHaveLength(1);
  });

  it("is red for a join that names the organization on its design side only", async () => {
    const reading = await readingOfTheFirst((scope) => [
      scope.sql`
        select d.document from design_share_links s join designs d on d.id = s.design_id
        where d.organization_id = ${scope.organizationId}::bigint and s.token_hash = ${TOKEN_HASH}
      `,
    ]);

    expect(reading.referenceCount).toBe(2);
    expect(reading.violations).toHaveLength(1);
  });

  it("is red for a `not exists` sub-select that reads every organization's links", async () => {
    const reading = await readingOfTheFirst((scope) => [
      scope.sql`
        update design_share_links u set revoked_at = now()
        where u.organization_id = ${scope.organizationId}::bigint
          and not exists (select 1 from design_share_links t where t.token_hash = ${TOKEN_HASH})
      `,
    ]);

    expect(reading.referenceCount).toBe(2);
    expect(reading.violations).toHaveLength(1);
  });

  it("is red for a predicate bound to a value that is not the executor's organization", async () => {
    const reading = await readingOfTheFirst((scope) => [
      scope.sql`
        select s.token_hash from design_share_links s
        where s.organization_id = ${ANOTHER_ORGANIZATION}::bigint and s.token_hash = ${TOKEN_HASH}
        and ${scope.organizationId}::bigint is not null
      `,
    ]);

    expect(reading.violations).toHaveLength(1);
  });

  it("is red for an `insert ... select` whose column list omits the organization", async () => {
    const reading = await readingOfTheFirst((scope) => [
      scope.sql`
        insert into design_share_links (token_hash, design_id)
        select ${TOKEN_HASH}, i.id from designs i where i.organization_id = ${scope.organizationId}::bigint
      `,
    ]);

    expect(reading.violations).toHaveLength(1);
  });

  it("is red for an `insert ... select` that puts the organization in another column's slot", async () => {
    const reading = await readingOfTheFirst((scope) => [
      scope.sql`
        insert into design_share_links (organization_id, token_hash, design_id)
        select ${TOKEN_HASH}, ${scope.organizationId}::bigint, i.id from designs i
        where i.organization_id = ${scope.organizationId}::bigint
      `,
    ]);

    expect(reading.violations).toHaveLength(1);
  });

  it("is red for an `insert ... select` that puts another organization's id in the slot", async () => {
    const reading = await readingOfTheFirst((scope) => [
      scope.sql`
        insert into design_share_links (organization_id, token_hash, design_id)
        select ${ANOTHER_ORGANIZATION}::bigint, ${TOKEN_HASH}, i.id from designs i
        where i.organization_id = ${scope.organizationId}::bigint
      `,
    ]);

    expect(reading.violations).toHaveLength(1);
  });

  it("is green for an `insert ... select` that puts the organization in its slot", async () => {
    const reading = await readingOfTheFirst((scope) => [
      scope.sql`
        insert into design_share_links (organization_id, token_hash, design_id)
        select ${scope.organizationId}::bigint, ${TOKEN_HASH}, i.id from designs i
        where i.organization_id = ${scope.organizationId}::bigint
      `,
    ]);

    expect(reading.referenceCount).toBe(2);
    expect(reading.violations).toEqual([]);
  });
});
