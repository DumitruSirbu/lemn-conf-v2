import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { appendTranslationVersionStatement } from "../src/append-translation-version-for-tests.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import type { OrganizationId } from "../src/organization-directory.js";
import type { StatementBuilder } from "../src/scoped-executor.js";
import {
  listVersionsStatement,
  publishStatement,
  readDraftStatement,
  readNewestVersionIdStatement,
  readReviewsStatement,
  readTextsStatement,
  readVersionStatement,
  restoreToDraftStatement,
  writeDraftStatement,
} from "../src/translation-statements.js";
import {
  tenantReferenceCount,
  tenantTablesWithoutOrganization,
} from "./support/organization-predicate-check.js";
import type { DashboardStaffMember } from "./support/dashboard-contract-support.js";
import { builtStatement } from "./support/preset-library-bound-support.js";
import { validId } from "./support/qa-m13-w5c-id-candidates.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";
import { IDLE_LIFETIMES } from "./support/staff-preset-fixtures.js";
import { translationAuditOf } from "./support/translation-store-contract.js";

/**
 * M18 W6b-10 for the translation builders and the test-only appender's: whatever the inputs and whatever the executor's
 * organization, every tenant table a statement names (the versions, the draft, the audit rows, and the session and
 * account the actor is taken from) is tied to that organization by a parameter that holds it. The check is read off the
 * statement's text by `organization-predicate-check.ts`; the last block shows it can fail, on a builder planted without
 * one predicate and on these statements' own words.
 */
const SEED = 20261214;
const RUNS = 120;
const THE_BIGGEST_ORGANIZATION_ID = 2 ** 31;

const anyOrganization = fc
  .integer({ min: 1, max: THE_BIGGEST_ORGANIZATION_ID })
  .map(parseOrganizationId);
const HEX_DIGITS = "0123456789abcdef".split("");
const anyStaff = fc
  .array(fc.constantFrom(...HEX_DIGITS), { minLength: 64, maxLength: 64 })
  .map((digits) => ({
    accountId: "S".repeat(21),
    session: {
      sessionTokenHash: digits.join(""),
      idleLifetimeSeconds: IDLE_LIFETIMES,
    },
  }));
const anyRevision = fc.nat().map(String);
const anyPage = fc.record({
  offset: fc.nat({ max: 10_000 }),
  limit: fc.integer({ min: 1, max: 100 }),
});

const draftAuditOf = (staff: DashboardStaffMember) =>
  translationAuditOf(staff, "translation-draft-changed", { locale: "ro" });
const publishAuditOf = (staff: DashboardStaffMember) =>
  translationAuditOf(staff, "translation-published", {});
const restoreAuditOf = (staff: DashboardStaffMember) =>
  translationAuditOf(staff, "translation-restored-to-draft", {});

interface TranslationBuilder {
  readonly name: string;
  readonly inputs: fc.Arbitrary<StatementBuilder<RecordedStatement>>;
  /** The tenant table references the statement is known to hold, so a check that finds none cannot pass. */
  readonly referenceCount: number;
}

const BUILDERS: readonly TranslationBuilder[] = [
  {
    name: "readNewestVersionIdStatement",
    referenceCount: 1,
    inputs: fc.constant((scope) => readNewestVersionIdStatement(scope)),
  },
  {
    name: "readTextsStatement",
    referenceCount: 1,
    inputs: validId.map((id) => (scope) => readTextsStatement(scope, id)),
  },
  {
    name: "readReviewsStatement",
    referenceCount: 1,
    inputs: validId.map((id) => (scope) => readReviewsStatement(scope, id)),
  },
  {
    name: "readVersionStatement",
    referenceCount: 2,
    inputs: validId.map((id) => (scope) => readVersionStatement(scope, id)),
  },
  {
    name: "listVersionsStatement",
    referenceCount: 3,
    inputs: anyPage.map(
      (page) => (scope) => listVersionsStatement(scope, page),
    ),
  },
  {
    name: "readDraftStatement",
    referenceCount: 1,
    inputs: fc.constant((scope) => readDraftStatement(scope)),
  },
  {
    name: "writeDraftStatement",
    referenceCount: 4,
    inputs: fc.record({ staff: anyStaff, revision: anyRevision }).map(
      ({ staff, revision }) =>
        (scope) =>
          writeDraftStatement(scope, {
            expectedRevision: revision,
            changesJson: "{}",
            detailJson: "{}",
            audit: draftAuditOf(staff),
          }),
    ),
  },
  {
    name: "publishStatement",
    referenceCount: 6,
    inputs: fc
      .record({
        staff: anyStaff,
        revision: anyRevision,
        sequence: anyRevision,
        versionId: validId,
      })
      .map(
        ({ staff, revision, sequence, versionId }) =>
          (scope) =>
            publishStatement(scope, {
              expectedDraftRevision: revision,
              expectedSequenceNumber: sequence,
              versionId,
              textsJson: "{}",
              reviewsJson: "{}",
              changeCount: 1,
              detailJson: "{}",
              audit: publishAuditOf(staff),
            }),
      ),
  },
  {
    name: "restoreToDraftStatement",
    referenceCount: 5,
    inputs: fc
      .record({
        staff: anyStaff,
        revision: anyRevision,
        sequence: anyRevision,
      })
      .map(
        ({ staff, revision, sequence }) =>
          (scope) =>
            restoreToDraftStatement(scope, {
              expectedDraftRevision: revision,
              expectedNewestSequenceNumber: sequence,
              changesJson: "{}",
              detailJson: "{}",
              audit: restoreAuditOf(staff),
            }),
      ),
  },
  {
    name: "appendTranslationVersionStatement",
    referenceCount: 1,
    inputs: fc
      .record({
        versionId: validId,
        sequenceNumber: fc.integer({ min: 1, max: 999_999 }),
        publishedByAccountId: validId,
      })
      .map(
        (input) => (scope) =>
          appendTranslationVersionStatement(scope, {
            ...input,
            textsJson: "{}",
            reviewsJson: "{}",
          }),
      ),
  },
];

describe.each(BUILDERS)("$name", ({ inputs, referenceCount }) => {
  it("names the executor's organization on every tenant table it reads or writes, for any input and any organization", async () => {
    await fc.assert(
      fc.asyncProperty(anyOrganization, inputs, async (organization, build) => {
        const statement = await builtStatement(build, organization);

        expect(tenantReferenceCount(statement)).toBe(referenceCount);
        expect(
          tenantTablesWithoutOrganization(statement, organization),
        ).toEqual([]);
        expect(statement.values).toContain(organization);
      }),
      { seed: SEED, numRuns: RUNS },
    );
  });
});

describe("the organization check can fail on the translation statements", () => {
  const ORGANIZATION = parseOrganizationId(7);
  const OTHER_ORGANIZATION = parseOrganizationId(8);
  const VERSION_ID = "V".repeat(21);
  const STAFF: DashboardStaffMember = {
    accountId: "S".repeat(21),
    session: {
      sessionTokenHash: "a".repeat(64),
      idleLifetimeSeconds: IDLE_LIFETIMES,
    },
  };

  async function problemsOf(
    build: StatementBuilder<RecordedStatement>,
    organization: OrganizationId = ORGANIZATION,
  ): Promise<string[]> {
    return tenantTablesWithoutOrganization(
      await builtStatement(build, organization),
      organization,
    );
  }

  async function publishWith(
    edit: (numberedText: string) => string,
  ): Promise<RecordedStatement> {
    const statement = await builtStatement(
      (scope) =>
        publishStatement(scope, {
          expectedDraftRevision: "3",
          expectedSequenceNumber: "1",
          versionId: VERSION_ID,
          textsJson: "{}",
          reviewsJson: "{}",
          changeCount: 1,
          detailJson: "{}",
          audit: publishAuditOf(STAFF),
        }),
      ORGANIZATION,
    );
    const numbered = edit(statement.numberedText);
    expect(numbered).not.toBe(statement.numberedText);
    return { ...statement, numberedText: numbered };
  }

  function publishWithout(
    removed: string | RegExp,
  ): Promise<RecordedStatement> {
    return publishWith((numberedText) => numberedText.replace(removed, ""));
  }

  it("finds nothing wrong with the reads and the appender as written", async () => {
    expect(
      await problemsOf((scope) => readTextsStatement(scope, VERSION_ID)),
    ).toEqual([]);
    expect(await problemsOf((scope) => readDraftStatement(scope))).toEqual([]);
  });

  it("names a planted builder that leaves the organization out of its version read", async () => {
    const planted: StatementBuilder<RecordedStatement> = (scope) =>
      scope.sql`
        select v.texts
        from translation_versions v
        where v.id = ${VERSION_ID}::text
      `;

    expect(await problemsOf(planted)).toEqual(["from translation_versions v"]);
  });

  it("names a planted builder whose predicate holds another organization than the executor's", async () => {
    const planted: StatementBuilder<RecordedStatement> = (scope) =>
      scope.sql`
        select v.texts
        from translation_versions v
        where v.organization_id = ${OTHER_ORGANIZATION}::bigint and v.id = ${VERSION_ID}::text
      `;

    expect(await problemsOf(planted)).toEqual(["from translation_versions v"]);
  });

  it("names the draft read when its predicate is taken out", async () => {
    const statement = await builtStatement(
      (scope) => readDraftStatement(scope),
      ORGANIZATION,
    );
    const withoutPredicate = {
      ...statement,
      numberedText: statement.numberedText.replace(
        /where organization_id = \$\d+::bigint/,
        "",
      ),
    };

    expect(withoutPredicate.numberedText).not.toBe(statement.numberedText);
    expect(
      tenantTablesWithoutOrganization(withoutPredicate, ORGANIZATION),
    ).toEqual(["from translation_draft"]);
  });

  it("names the session of the actor when its predicate is taken out", async () => {
    const statement = await publishWithout("and s.organization_id = $");

    expect(tenantTablesWithoutOrganization(statement, ORGANIZATION)).toContain(
      "from account_sessions s",
    );
  });

  it("names the account of the actor when only its predicate is taken out", async () => {
    const statement = await publishWithout("and a.organization_id = $");
    const problems = tenantTablesWithoutOrganization(statement, ORGANIZATION);

    expect(problems).toContain("join accounts a");
    expect(problems).not.toContain("from account_sessions s");
  });

  it("names the newest-number read of the publish when its predicate is taken out", async () => {
    const statement = await publishWithout(
      /\s+where v\.organization_id = \$\d+::bigint\s+\) = /,
    );

    expect(tenantTablesWithoutOrganization(statement, ORGANIZATION)).toContain(
      "from translation_versions v",
    );
  });

  it("names the draft update of the publish when its predicate is taken out", async () => {
    const statement = await publishWithout(
      /and organization_id = \$\d+::bigint\s+and exists/,
    );

    expect(tenantTablesWithoutOrganization(statement, ORGANIZATION)).toContain(
      "update translation_draft",
    );
  });

  it("names the version insert and the audit insert whose column lists leave the organization out", async () => {
    const statement = await publishWith((numberedText) =>
      numberedText.replaceAll("(organization_id, id,", "(id,"),
    );

    expect(tenantTablesWithoutOrganization(statement, ORGANIZATION)).toEqual([
      "into translation_versions",
      "into staff_audit_events",
    ]);
  });
});
