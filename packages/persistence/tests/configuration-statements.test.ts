import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import { NeonDbError } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";

import {
  claimVisitorDesignsStatement,
  countClaimableStatement,
  loadAuthorizedStatement,
  loadDesignStatement,
  loadEditableByAccountStatement,
  loadEditableByWriteTokenStatement,
  loadOwnedStatement,
  mintStatements,
  resumeStatement,
  saveByAccountStatement,
  saveByWriteTokenStatement,
} from "../src/configuration-statements.js";
import type { MintedRow } from "../src/configuration-statements.js";
import type {
  StatementListBuilder,
  StatementScope,
} from "../src/scoped-executor.js";
import type { AuthorizedSave } from "../src/neon-configuration-repository.js";
import { parseOrganizationId } from "../src/organization-directory.js";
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
 * A-2 (M18 W4a plan, section 6): every statement the configuration repository sends names the executor's organization on
 * every reference to `designs`, through the alias that reference is read under. The id is one no other value of a
 * statement can equal, so a predicate bound to some other parameter cannot pass for it. The number of references is
 * pinned per statement, so a reference a pattern fails to find cannot make a rule vacuously hold.
 */
const ORGANIZATION = parseOrganizationId(73_141);
const ANOTHER_ORGANIZATION = parseOrganizationId(73_142);
const TABLES = ["designs"] as const;
const COLD_START = new NeonDbError(
  '{"message":"endpoint is suspended","neon:retryable":true}',
);

const VISITOR = "a".repeat(64);
const PREVIOUS_VISITOR = "b".repeat(64);
const TOKEN = "c".repeat(64);
const ACCOUNT = "A".repeat(21);
const ID = "design-under-test";

const SAVE: AuthorizedSave = {
  id: ID,
  design: KITCHEN_L_DESIGN,
  credential: { kind: "write-token", hash: TOKEN },
  expectedRevision: "1",
  requestVisitor: { kind: "present", visitorHash: VISITOR },
};
const MINTED: MintedRow = {
  id: ID,
  design: KITCHEN_L_DESIGN,
  writeTokenHash: TOKEN,
  visitor: { kind: "fresh", visitorHash: VISITOR },
  accountId: undefined,
};

type Scope = StatementScope<RecordedStatement>;
type Build = StatementListBuilder<RecordedStatement>;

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

/** Every alias a statement reads or updates `designs` under, in order. */
function aliasesOfDesignsIn(statement: RecordedStatement): string[] {
  return [
    ...statement.text
      .replace(/\s+/g, " ")
      .matchAll(/\b(?:from|join|update) designs (?!set\b|where\b)(\w+)/g),
  ].map(([, alias = ""]) => alias);
}

describe("the configuration statements, under one organization", () => {
  it.each([
    [
      "a fresh mint without an account: the insert and the read-back",
      MINTED,
      [1, 1],
    ],
    [
      "a fresh mint with an account: the insert and the read-back",
      { ...MINTED, accountId: ACCOUNT },
      [1, 1],
    ],
    [
      "a rotating mint: the rotate, the insert and the read-back",
      {
        ...MINTED,
        visitor: {
          kind: "rotate",
          visitorHash: VISITOR,
          fromVisitorHash: PREVIOUS_VISITOR,
        },
      } satisfies MintedRow,
      [1, 1, 1],
    ],
    [
      "a rotating mint with an account",
      {
        ...MINTED,
        accountId: ACCOUNT,
        visitor: {
          kind: "rotate",
          visitorHash: VISITOR,
          fromVisitorHash: PREVIOUS_VISITOR,
        },
      } satisfies MintedRow,
      [1, 1, 1],
    ],
  ])(
    "names the organization in every statement of %s",
    async (_name, row, counts) => {
      const statements = await builtUnderTheOrganization((scope) =>
        mintStatements(scope, row),
      );

      expect(referenceCountsOf(statements)).toEqual(counts);
      expect(violationsOf(statements)).toEqual([]);
    },
  );

  it.each([
    [
      "the write-token save",
      (scope: Scope) => saveByWriteTokenStatement(scope, SAVE, TOKEN),
    ],
    [
      "the account save",
      (scope: Scope) => saveByAccountStatement(scope, SAVE, ACCOUNT),
    ],
  ])(
    "names the organization on all three references of %s, on a first attempt and on a repeat",
    async (_name, statementOf) => {
      const { first, repeat } = await builtOnFirstAttemptAndOnRepeat(
        (scope) => [statementOf(scope)],
      );

      for (const statements of [first, repeat]) {
        expect(referenceCountsOf(statements)).toEqual([3]);
        expect(violationsOf(statements)).toEqual([]);
      }
      expect(first[0]?.values).toContain(false);
      expect(first[0]?.values).not.toContain(true);
      expect(repeat[0]?.values).toContain(true);
      expect(repeat[0]?.values).not.toContain(false);
    },
  );

  it.each([
    ["the ungated load", (scope: Scope) => loadDesignStatement(scope, ID), 1],
    [
      "the owned read",
      (scope: Scope) =>
        loadOwnedStatement(scope, {
          id: ID,
          visitorHash: VISITOR,
          accountId: ACCOUNT,
        }),
      1,
    ],
    [
      "the authorised read",
      (scope: Scope) =>
        loadAuthorizedStatement(scope, {
          id: ID,
          writeTokenHash: TOKEN,
          visitorHash: VISITOR,
        }),
      1,
    ],
    [
      "the editable read by write token",
      (scope: Scope) =>
        loadEditableByWriteTokenStatement(scope, {
          id: ID,
          writeTokenHash: TOKEN,
        }),
      1,
    ],
    [
      "the editable read by account",
      (scope: Scope) =>
        loadEditableByAccountStatement(scope, { id: ID, accountId: ACCOUNT }),
      1,
    ],
    [
      "the resume, whose two candidates each name it",
      (scope: Scope) =>
        resumeStatement(scope, { visitorHash: VISITOR, accountId: ACCOUNT }),
      2,
    ],
    [
      "the claimable count",
      (scope: Scope) => countClaimableStatement(scope, VISITOR),
      1,
    ],
    [
      "the claim",
      (scope: Scope) =>
        claimVisitorDesignsStatement(scope, {
          visitorHash: VISITOR,
          accountId: ACCOUNT,
        }),
      1,
    ],
  ])("names the organization in %s", async (_name, statementOf, references) => {
    const statements = await builtUnderTheOrganization((scope) => [
      statementOf(scope),
    ]);

    expect(referenceCountsOf(statements)).toEqual([references]);
    expect(violationsOf(statements)).toEqual([]);
  });

  it("binds the executor's id and no other, whichever organization the executor is", async () => {
    const { executor, transactions } =
      newRecordingExecutor(ANOTHER_ORGANIZATION);
    await executor.queryAll((scope) => [
      ...mintStatements(scope, MINTED),
      saveByAccountStatement(scope, SAVE, ACCOUNT),
      loadOwnedStatement(scope, {
        id: ID,
        visitorHash: VISITOR,
        accountId: ACCOUNT,
      }),
    ]);

    const statements = transactions.flatMap(statementsAfterContext);
    for (const { values } of statements) {
      expect(values).not.toContain(ORGANIZATION);
      expect(values).toContain(ANOTHER_ORGANIZATION);
    }
  });

  it("reads each reference to designs under an alias of its own, which the rule's per-alias check needs", async () => {
    const statements = await builtUnderTheOrganization((scope) => [
      ...mintStatements(scope, {
        ...MINTED,
        visitor: {
          kind: "rotate",
          visitorHash: VISITOR,
          fromVisitorHash: PREVIOUS_VISITOR,
        },
      }),
      saveByWriteTokenStatement(scope, SAVE, TOKEN),
      saveByAccountStatement(scope, SAVE, ACCOUNT),
      resumeStatement(scope, { visitorHash: VISITOR, accountId: ACCOUNT }),
    ]);

    for (const statement of statements) {
      const aliases = aliasesOfDesignsIn(statement);
      expect(new Set(aliases).size).toBe(aliases.length);
    }
    expect(statements.flatMap(aliasesOfDesignsIn)).toEqual(
      expect.arrayContaining(["a", "u", "l", "dv", "da"]),
    );
  });

  it("skips a conflicting mint insert on every unique index: targetless `on conflict do nothing`, with and without an account", async () => {
    const statements = await builtUnderTheOrganization((scope) => [
      ...mintStatements(scope, MINTED),
      ...mintStatements(scope, { ...MINTED, accountId: ACCOUNT }),
    ]);

    const inserts = statements.filter(({ text }) =>
      text.includes("insert into designs"),
    );
    expect(inserts).toHaveLength(2);
    for (const { text } of inserts) {
      expect(text).toContain("on conflict do nothing");
      expect(text).not.toMatch(/on conflict\s*\(/);
    }
  });

  it("names no table but designs", async () => {
    const statements = await builtUnderTheOrganization((scope) => [
      ...mintStatements(scope, MINTED),
      saveByWriteTokenStatement(scope, SAVE, TOKEN),
      claimVisitorDesignsStatement(scope, {
        visitorHash: VISITOR,
        accountId: ACCOUNT,
      }),
    ]);

    for (const { text } of statements) {
      expect(text).not.toMatch(
        /\b(contact_submissions|contact_submission_views|design_share_links|design_thumbnails)\b/,
      );
      expect(text).not.toMatch(/\b(delete|truncate|drop)\b/);
    }
  });
});

describe("the reading of the statement rule, over designs statements that break it", () => {
  async function readingOfTheFirst(build: Build) {
    const [statement] = await builtUnderTheOrganization(build);
    if (statement === undefined)
      throw new Error("the builder made no statement");
    return readOrganizationRule(statement, ORGANIZATION, TABLES);
  }

  it("is red for a read that drops its predicate", async () => {
    const reading = await readingOfTheFirst((scope) => [
      scope.sql`select d.document from designs d where d.id = ${ID}`,
    ]);

    expect(reading.referenceCount).toBe(1);
    expect(reading.violations).toHaveLength(1);
  });

  it("is red for the `landed` read of a save that names the organization on its other two references only", async () => {
    const reading = await readingOfTheFirst((scope) => [
      scope.sql`
        with authorised as (
          select 1 from designs a where a.organization_id = ${scope.organizationId}::bigint and a.id = ${ID}
        ), updated as (
          update designs u set revision = u.revision + 1
          where u.organization_id = ${scope.organizationId}::bigint and u.id = ${ID}
        ), landed as (
          select l.revision from designs l where ${scope.isRetry} and l.id = ${ID}
        )
        select 1
      `,
    ]);

    expect(reading.referenceCount).toBe(3);
    expect(reading.violations).toHaveLength(1);
  });

  it("is red for a rotate that moves every organization's rows under a visitor hash", async () => {
    const reading = await readingOfTheFirst((scope) => [
      scope.sql`update designs r set visitor_hash = ${VISITOR} where r.visitor_hash = ${PREVIOUS_VISITOR}`,
    ]);

    expect(reading.violations).toHaveLength(1);
  });

  it("is red for an insert whose column list omits the organization", async () => {
    const reading = await readingOfTheFirst((scope) => [
      scope.sql`insert into designs (id, schema_version) values (${ID}, ${scope.organizationId})`,
    ]);

    expect(reading.violations).toHaveLength(1);
  });
});
