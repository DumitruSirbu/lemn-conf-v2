import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { appendTranslationVersionStatement } from "../src/append-translation-version-for-tests.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { writeDraftStatement as priceWriteDraftStatement } from "../src/price-book-statements.js";
import type { StatementBuilder } from "../src/scoped-executor.js";
import {
  publishStatement,
  restoreToDraftStatement,
  writeDraftStatement,
} from "../src/translation-statements.js";
import type { DashboardStaffMember } from "./support/dashboard-contract-support.js";
import { builtStatement } from "./support/preset-library-bound-support.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";
import { IDLE_LIFETIMES } from "./support/staff-preset-fixtures.js";
import { translationAuditOf } from "./support/translation-store-contract.js";

/**
 * QA for M18 W6b-10 and D10 on the translation statements, aimed at what `organization-predicate-check.ts` cannot see:
 * that an insert's column list names `organization_id` while its *value* list puts something else there (the check reads
 * only the column list), and the actor's text, pinned as D10 words it, independent of the price book's builder (which
 * writes it from the same fragment, so a comparison with it alone could not tell a change to both).
 */
const SEED = 20261215;
/** Above any count or revision a statement binds beside it, so equality of values tells the organization apart. */
const anyOrganization = fc
  .integer({ min: 10_000, max: 2 ** 31 })
  .map(parseOrganizationId);
const ORGANIZATION = parseOrganizationId(424242);
const STAFF: DashboardStaffMember = {
  accountId: "S".repeat(21),
  session: {
    sessionTokenHash: "c".repeat(64),
    idleLifetimeSeconds: IDLE_LIFETIMES,
  },
};
const VERSION_ID = "V".repeat(21);
const PUBLISHER_ID = "P".repeat(21);

interface InsertedRow {
  readonly table: string;
  readonly columns: readonly string[];
  readonly items: readonly string[];
}

function lowered(statement: RecordedStatement): string {
  return statement.numberedText.toLowerCase().replace(/\s+/g, " ");
}

/** The items between the parenthesis at `open` and its partner, split at the commas of that level alone. */
function topLevelItemsFrom(
  text: string,
  start: number,
  stop: RegExp,
): string[] {
  const items: string[] = [];
  let depth = 0;
  let current = "";
  for (let index = start; index < text.length; index += 1) {
    const character = text[index] ?? "";
    if (depth === 0 && stop.test(text.slice(index))) break;
    if (character === "(") depth += 1;
    if (character === ")") {
      if (depth === 0) break;
      depth -= 1;
    }
    if (character === "," && depth === 0) {
      items.push(current.trim());
      current = "";
    } else {
      current += character;
    }
  }
  items.push(current.trim());
  return items;
}

function insertsOf(statement: RecordedStatement): InsertedRow[] {
  const text = lowered(statement);
  const pattern = /insert into (\w+)\s*\(([^)]*)\)\s*(select|values)\s*/g;
  return [...text.matchAll(pattern)].map((match) => {
    const bodyStart = match.index + match[0].length;
    const isValues = match[3] === "values";
    const items = isValues
      ? topLevelItemsFrom(text, bodyStart + 1, /^$/)
      : topLevelItemsFrom(text, bodyStart, /^ (from|returning) /);
    return {
      table: match[1] ?? "",
      columns: (match[2] ?? "").split(",").map((column) => column.trim()),
      items,
    };
  });
}

function boundValueOf(
  item: string | undefined,
  statement: RecordedStatement,
): unknown {
  const parameter = /^\$(\d+)::\w+/.exec(item ?? "");
  return parameter === null
    ? undefined
    : statement.values[Number(parameter[1]) - 1];
}

function itemOf(row: InsertedRow, column: string): string | undefined {
  return row.items[row.columns.indexOf(column)];
}

const draftAudit = translationAuditOf(STAFF, "translation-draft-changed", {
  locale: "ro",
});
const publishAudit = translationAuditOf(STAFF, "translation-published", {});
const restoreAudit = translationAuditOf(
  STAFF,
  "translation-restored-to-draft",
  {},
);

const writeBuilders: readonly (readonly [
  string,
  StatementBuilder<RecordedStatement>,
  string,
])[] = [
  [
    "writeDraftStatement",
    (scope) =>
      writeDraftStatement(scope, {
        expectedRevision: "3",
        changesJson: "{}",
        detailJson: "{}",
        audit: draftAudit,
      }),
    draftAudit.id,
  ],
  [
    "publishStatement",
    (scope) =>
      publishStatement(scope, {
        expectedDraftRevision: "3",
        expectedSequenceNumber: "7",
        versionId: VERSION_ID,
        textsJson: "{}",
        reviewsJson: "{}",
        changeCount: 1,
        detailJson: "{}",
        audit: publishAudit,
      }),
    publishAudit.id,
  ],
  [
    "restoreToDraftStatement",
    (scope) =>
      restoreToDraftStatement(scope, {
        expectedDraftRevision: "3",
        expectedNewestSequenceNumber: "7",
        changesJson: "{}",
        detailJson: "{}",
        audit: restoreAudit,
      }),
    restoreAudit.id,
  ],
];

describe.each(writeBuilders)("%s's audit insert", (_name, build, auditId) => {
  it("puts the executor's organization in the value of the organization_id column, and the audit id in the id column, for any organization", async () => {
    await fc.assert(
      fc.asyncProperty(anyOrganization, async (organization) => {
        const statement = await builtStatement(build, organization);
        const audit = insertsOf(statement).find(
          (row) => row.table === "staff_audit_events",
        );

        expect(audit).toBeDefined();
        if (audit === undefined) return;
        expect(audit.items).toHaveLength(audit.columns.length);
        expect(boundValueOf(itemOf(audit, "organization_id"), statement)).toBe(
          organization,
        );
        expect(boundValueOf(itemOf(audit, "id"), statement)).toBe(auditId);
        expect(itemOf(audit, "actor_account_id")).toBe("a.account_id");
        expect(itemOf(audit, "organization_id")).toMatch(/^\$\d+::bigint$/);
      }),
      { seed: SEED, numRuns: 60 },
    );
  });
});

describe("the version insert of a publish", () => {
  it("aligns every column with its own value, the organization first and the actor as publisher, for any organization", async () => {
    await fc.assert(
      fc.asyncProperty(anyOrganization, async (organization) => {
        const statement = await builtStatement(
          (scope) =>
            publishStatement(scope, {
              expectedDraftRevision: "3",
              expectedSequenceNumber: "7",
              versionId: VERSION_ID,
              textsJson: '{"t":1}',
              reviewsJson: '{"r":1}',
              changeCount: 5,
              detailJson: "{}",
              audit: publishAudit,
            }),
          organization,
        );
        const version = insertsOf(statement).find(
          (row) => row.table === "translation_versions",
        );

        expect(version).toBeDefined();
        if (version === undefined) return;
        expect(version.items).toHaveLength(version.columns.length);
        expect(
          boundValueOf(itemOf(version, "organization_id"), statement),
        ).toBe(organization);
        expect(boundValueOf(itemOf(version, "id"), statement)).toBe(VERSION_ID);
        expect(
          boundValueOf(itemOf(version, "sequence_number"), statement),
        ).toBe("7");
        expect(itemOf(version, "sequence_number")).toMatch(/\+ 1$/);
        expect(boundValueOf(itemOf(version, "texts"), statement)).toBe(
          '{"t":1}',
        );
        expect(boundValueOf(itemOf(version, "reviews"), statement)).toBe(
          '{"r":1}',
        );
        expect(boundValueOf(itemOf(version, "change_count"), statement)).toBe(
          5,
        );
        expect(itemOf(version, "published_by_account_id")).toBe("a.account_id");
      }),
      { seed: SEED, numRuns: 60 },
    );
  });
});

describe("the test appender's insert", () => {
  it("binds the organization to the organization_id column and the publisher to its own, for any organization", async () => {
    await fc.assert(
      fc.asyncProperty(anyOrganization, async (organization) => {
        const statement = await builtStatement(
          (scope) =>
            appendTranslationVersionStatement(scope, {
              versionId: VERSION_ID,
              sequenceNumber: 500_123,
              textsJson: "{}",
              reviewsJson: "{}",
              publishedByAccountId: PUBLISHER_ID,
            }),
          organization,
        );
        const [version, ...others] = insertsOf(statement);

        expect(others).toEqual([]);
        expect(version?.table).toBe("translation_versions");
        if (version === undefined) return;
        expect(version.items).toHaveLength(version.columns.length);
        expect(
          boundValueOf(itemOf(version, "organization_id"), statement),
        ).toBe(organization);
        expect(boundValueOf(itemOf(version, "id"), statement)).toBe(VERSION_ID);
        expect(
          boundValueOf(itemOf(version, "sequence_number"), statement),
        ).toBe(500_123);
        expect(
          boundValueOf(itemOf(version, "published_by_account_id"), statement),
        ).toBe(PUBLISHER_ID);
      }),
      { seed: SEED, numRuns: 60 },
    );
  });
});

describe("the insert parser can fail (so the alignment checks above are not vacuous)", () => {
  it("reads a swapped value list as misaligned", async () => {
    const statement = await builtStatement(
      (scope) =>
        scope.sql`
          insert into staff_audit_events (organization_id, id, actor_account_id)
          select ${"an-audit-id"}::text, ${scope.organizationId}::bigint, a.account_id from actor a
        `,
      ORGANIZATION,
    );
    const [audit] = insertsOf(statement);

    expect(audit?.columns).toEqual([
      "organization_id",
      "id",
      "actor_account_id",
    ]);
    expect(
      boundValueOf(
        audit === undefined ? undefined : itemOf(audit, "organization_id"),
        statement,
      ),
    ).not.toBe(ORGANIZATION);
  });
});

// ---------------------------------------------------------------------------------------------------------------------

/** The actor CTE as D10 words it: today's text, then exactly the two organization predicates, then the role. */
const D10_ACTOR =
  "actor as ( select s.account_id from account_sessions s join accounts a on a.id = s.account_id " +
  "where s.token_hash = $ and s.revoked_at is null and s.absolute_expires_at > now() " +
  "and s.created_at >= a.password_changed_at " +
  "and s.last_seen_at + (($::jsonb ->> a.role)::double precision * interval '1 second') > now() " +
  "and s.organization_id = $::bigint and a.organization_id = $::bigint and a.role = 'administrator' )";

/** The actor CTE as written, its parameters still numbered, up to the parenthesis that closes it. */
function numberedActorOf(statement: RecordedStatement): string {
  const text = lowered(statement);
  const start = text.indexOf("actor as (");
  let depth = 0;
  for (let index = start; index < text.length; index += 1) {
    if (text[index] === "(") depth += 1;
    if (text[index] === ")") {
      depth -= 1;
      if (depth === 0) return text.slice(start, index + 1);
    }
  }
  throw new Error("the statement holds no actor to read");
}

function actorOf(statement: RecordedStatement): string {
  return numberedActorOf(statement).replace(/\$\d+/g, "$");
}

describe("the actor of every translation write (D10)", () => {
  it.each(writeBuilders)(
    "%s carries the actor test as D10 words it, the organization predicates between the liveness test and the role",
    async (_name, build) => {
      const statement = await builtStatement(build, ORGANIZATION);

      expect(actorOf(statement)).toBe(D10_ACTOR);
    },
  );

  it("is the price book's, word for word, in all three writes", async () => {
    const price = await builtStatement(
      (scope) =>
        priceWriteDraftStatement(scope, {
          expectedRevision: "0",
          changesJson: "[]",
          detailJson: "{}",
          audit: draftAudit,
        }),
      ORGANIZATION,
    );

    for (const [, build] of writeBuilders) {
      expect(actorOf(await builtStatement(build, ORGANIZATION))).toBe(
        actorOf(price),
      );
    }
    expect(actorOf(price)).toBe(D10_ACTOR);
  });

  it("binds the session's token hash, the lifetimes and the organization twice to the values the audit and the executor hold", async () => {
    for (const [, build] of writeBuilders) {
      const statement = await builtStatement(build, ORGANIZATION);
      const indices = [...numberedActorOf(statement).matchAll(/\$(\d+)/g)].map(
        ([, n]) => Number(n) - 1,
      );
      const bound = indices.map((index) => statement.values[index]);

      expect(bound).toEqual([
        STAFF.session.sessionTokenHash,
        JSON.stringify(STAFF.session.idleLifetimeSeconds),
        ORGANIZATION,
        ORGANIZATION,
      ]);
    }
  });
});

describe("organization ids that are not the scope's are never bound by a translation statement", () => {
  const OTHER = parseOrganizationId(777);

  /** The session, the account, the draft update and (publish, restore) the newest-number read: each its own site. */
  const EQUALITY_SITES: Readonly<Record<string, number>> = {
    writeDraftStatement: 3,
    publishStatement: 4,
    restoreToDraftStatement: 4,
  };

  it.each(writeBuilders)(
    "%s binds the executor's organization at every organization_id site, never another",
    async (name, build) => {
      const statement = await builtStatement(build, ORGANIZATION);
      const text = lowered(statement);
      const sites = [...text.matchAll(/organization_id = \$(\d+)/g)].map(
        ([, n]) => statement.values[Number(n) - 1],
      );

      expect(sites).toHaveLength(EQUALITY_SITES[name] ?? -1);
      expect(sites.every((value) => value === ORGANIZATION)).toBe(true);
      expect(statement.values).not.toContain(OTHER);
    },
  );
});
