import { neon } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  CHANGED_MEANWHILE,
  TRANSLATION_AUDIT_ACTIONS,
  TRANSLATION_VERSION_ONE_ID,
  TranslationStoreError,
} from "../src/translation-store.js";
import type { DashboardStaffMember } from "./support/dashboard-contract-support.js";
import { LEMNARIA_ORGANIZATION } from "./support/lemnaria-organization.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  newNeonTranslationOrganizationWorld,
  removeSuiteRows,
  suiteRowsLeftOver,
} from "./support/neon-translation-organization-world.js";
import type { TranslationSuiteRows } from "./support/neon-translation-organization-world.js";
import { createTestOrganizations } from "./support/test-organizations.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";
import { describeTranslationCrossOrganizationContract } from "./support/translation-cross-organization-contract.js";
import type { TranslationOrganizationWorld } from "./support/translation-cross-organization-contract.js";
import { translationAuditOf } from "./support/translation-store-contract.js";

// Exclusive: it reads organization 2's draft and newest version to assert they are unchanged, so no publish of
// organization 2 may run meanwhile.
holdExclusiveTestSchemaLock();

const SUITE_NAME =
  "NeonTranslationStore, two organizations (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * M18 W6b-7, W6b-2 and W6b-8 on the test database, over the **owner** credential: the privilege test reads what the
 * application role is granted. Every row names one of two organizations this file creates (ids from 3, never
 * organization 2), and each case's world deletes what it planted, by the ids it made, before the case ends; `afterAll`
 * asserts no row of the suite's tables names either organization before they go, because a row naming a removed
 * organization would fail `0051`'s foreign key. A draft is one row per organization (`0050`), and an organization holds
 * one only when the owner planted it, as onboarding will seed it: W6b-8 asks what an organization with no draft can do
 * to organization 2's, and W8a-18 and W8a-19 plant a seed version and a draft for each of the two and ask what one's
 * writes do to the other's.
 */
const SLUG_MARKER = "w6b-translations-live-";
const LIVE_TEST_TIMEOUT_MS = 180_000;

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let rows: TranslationSuiteRows;
  const sql = () => neon(liveTestDatabaseUrl);
  const newWorld = (): Promise<TranslationOrganizationWorld> =>
    Promise.resolve(
      newNeonTranslationOrganizationWorld(rows, rows.organizations.a),
    );

  beforeAll(async () => {
    const [probe] = await sql()`
      select to_regclass('public.translation_versions') is not null as has_versions,
        to_regclass('public.translation_draft') is not null as has_draft
    `;
    if (probe?.["has_versions"] !== true || probe["has_draft"] !== true) {
      throw new Error(
        "Migrations 0034 and 0035 are not on the test database. The owner applies them first; this suite never migrates.",
      );
    }
    await removeSuiteRows(liveTestDatabaseUrl, SLUG_MARKER);
    rows = {
      connectionUrl: liveTestDatabaseUrl,
      organizations: await createTestOrganizations(
        liveTestDatabaseUrl,
        SLUG_MARKER,
      ),
    };
  }, LIVE_TEST_TIMEOUT_MS);

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    const leftOver = await suiteRowsLeftOver(rows);
    await removeSuiteRows(liveTestDatabaseUrl, SLUG_MARKER);
    expect(leftOver).toBe(0);
  }, LIVE_TEST_TIMEOUT_MS);

  describeTranslationCrossOrganizationContract(
    "NeonTranslationStore",
    newWorld,
  );

  describe("each organization holds its own seed version and its own draft (W8a-18, W8a-19)", () => {
    const suiteOrganizations = () => [
      rows.organizations.a,
      rows.organizations.b,
    ];

    async function plantSeedVersionAndDraft(
      organization: number,
    ): Promise<void> {
      await sql()`
        insert into translation_versions
          (organization_id, id, sequence_number, texts, reviews, change_count, published_by_account_id)
        values (${organization}::bigint, ${TRANSLATION_VERSION_ONE_ID}, 1, '{}'::jsonb, '{}'::jsonb, 0, null)
      `;
      await sql()`
        insert into translation_draft (organization_id, singleton, revision, changes)
        values (${organization}::bigint, true, 0, '{}'::jsonb)
      `;
    }

    async function removeSeedVersionsAndDrafts(): Promise<void> {
      const organizations = suiteOrganizations();
      await sql()`delete from translation_versions where organization_id = any(${organizations}::bigint[])`;
      await sql()`delete from translation_draft where organization_id = any(${organizations}::bigint[])`;
    }

    /** Every column of an organization's versions and of its draft, as one text two readings compare byte for byte. */
    async function overlayOf(organization: number): Promise<string> {
      const [versions] = await sql()`
        select coalesce(string_agg(row_to_json(v)::text, '|' order by v.sequence_number), '') as text
        from translation_versions v where v.organization_id = ${organization}::bigint
      `;
      const [draft] = await sql()`
        select coalesce(string_agg(row_to_json(d)::text, '|'), '') as text
        from translation_draft d where d.organization_id = ${organization}::bigint
      `;
      return `${versions?.["text"] as string}#${draft?.["text"] as string}`;
    }

    async function countOf(
      table: "translation_versions" | "translation_draft",
      organizations: readonly number[],
    ): Promise<number> {
      const [row] = await sql().query(
        `select count(*)::int as total from ${table} where organization_id = any($1::bigint[])`,
        [organizations],
      );
      return row?.["total"] as number;
    }

    async function writeAndPublishOnce(
      world: TranslationOrganizationWorld,
    ): Promise<number> {
      const staffMember = await world.aStaffMember();
      const draft = await world.store.readDraft();
      const written = await world.store.writeDraft({
        expectedDraftRevision: draft.draftRevision,
        changes: {},
        audit: translationAuditOf(
          staffMember,
          TRANSLATION_AUDIT_ACTIONS.draftChanged,
          { locale: "ro", kind: "set", key: "contract.labelled.key" },
        ),
      });
      expect(written.kind).toBe("ok");
      const published = await world.store.publish({
        expectedDraftRevision:
          written.kind === "ok" ? written.draftRevision : "",
        expectedSequenceNumber: 1,
        texts: {},
        reviews: {},
        changeCount: 1,
        audit: translationAuditOf(
          staffMember,
          TRANSLATION_AUDIT_ACTIONS.published,
          { sequenceNumber: 2, changeCount: 1 },
        ),
      });
      if (published.kind !== "ok") throw new Error("the publish was refused");
      return published.sequenceNumber;
    }

    it(
      "holds sequence 1 and the seed id in both, and what one writes and publishes leaves the other's and organization 2's rows byte-identical",
      async () => {
        const own = await newWorld();
        const rival = own.rival();
        try {
          await plantSeedVersionAndDraft(rows.organizations.a);
          await plantSeedVersionAndDraft(rows.organizations.b);
          expect(
            await countOf("translation_versions", suiteOrganizations()),
          ).toBe(2);
          expect(await countOf("translation_draft", suiteOrganizations())).toBe(
            2,
          );
          const [ownVersionOne, rivalVersionOne] = await Promise.all([
            own.store.readNewestVersionId(),
            rival.store.readNewestVersionId(),
          ]);
          expect(ownVersionOne).toEqual({
            versionId: TRANSLATION_VERSION_ONE_ID,
            sequenceNumber: 1,
          });
          expect(rivalVersionOne).toEqual(ownVersionOne);
          const lemnariaBefore = await overlayOf(LEMNARIA_ORGANIZATION);
          const rivalBefore = await overlayOf(rows.organizations.b);
          expect(lemnariaBefore).not.toBe("#");
          expect(rivalBefore).not.toBe("#");

          const ownPublished = await writeAndPublishOnce(own);

          expect(ownPublished).toBe(2);
          expect(await overlayOf(rows.organizations.b)).toBe(rivalBefore);
          expect(await overlayOf(LEMNARIA_ORGANIZATION)).toBe(lemnariaBefore);

          const ownAfterItsPublish = await overlayOf(rows.organizations.a);
          const rivalPublished = await writeAndPublishOnce(rival);

          expect(rivalPublished).toBe(2);
          expect(await overlayOf(rows.organizations.a)).toBe(
            ownAfterItsPublish,
          );
          expect(await overlayOf(LEMNARIA_ORGANIZATION)).toBe(lemnariaBefore);
        } finally {
          await rival.dispose();
          await own.dispose();
          await removeSeedVersionsAndDrafts();
        }
      },
      LIVE_TEST_TIMEOUT_MS,
    );
  });

  describe("organization 2's draft, which an organization without one cannot reach (W6b-8)", () => {
    interface LemnariaFacts {
      /** The draft row as the database holds it, every column. */
      readonly draftRow: string;
      readonly draftRevision: string;
      readonly newestSequenceNumber: number;
      readonly versionCount: number;
    }

    async function lemnariaFacts(): Promise<LemnariaFacts> {
      const [draft] = await sql()`
        select row_to_json(d)::text as draft_row, d.revision::text as revision
        from translation_draft d where d.organization_id = ${LEMNARIA_ORGANIZATION}::bigint
      `;
      const [versions] = await sql()`
        select coalesce(max(sequence_number), 0)::text as newest, count(*)::int as total
        from translation_versions where organization_id = ${LEMNARIA_ORGANIZATION}::bigint
      `;
      expect(draft).toBeDefined();
      return {
        draftRow: draft?.["draft_row"] as string,
        draftRevision: draft?.["revision"] as string,
        newestSequenceNumber: Number(versions?.["newest"]),
        versionCount: versions?.["total"] as number,
      };
    }

    async function rowsOfTheOrganization(
      table: "translation_versions" | "staff_audit_events",
      organizationId: number,
    ): Promise<number> {
      const [row] = await sql().query(
        `select count(*)::int as total from ${table} where organization_id = $1::bigint`,
        [organizationId],
      );
      return row?.["total"] as number;
    }

    interface WriteContext {
      readonly staffMember: DashboardStaffMember;
      /** Organization 2's own revision and newest number, which the call holds as its expectations. */
      readonly lemnaria: LemnariaFacts;
    }

    type Write = (
      world: TranslationOrganizationWorld,
      context: WriteContext,
    ) => Promise<unknown>;

    const WRITES: readonly (readonly [string, Write])[] = [
      [
        "writeDraft",
        (world, { staffMember, lemnaria }) =>
          world.store.writeDraft({
            expectedDraftRevision: lemnaria.draftRevision,
            changes: {},
            audit: translationAuditOf(
              staffMember,
              "translation-draft-changed",
              {
                locale: "ro",
                kind: "set",
                key: "contract.labelled.key",
              },
            ),
          }),
      ],
      [
        "publish",
        (world, { staffMember, lemnaria }) =>
          world.store.publish({
            expectedDraftRevision: lemnaria.draftRevision,
            expectedSequenceNumber: lemnaria.newestSequenceNumber,
            texts: {},
            reviews: {},
            changeCount: 1,
            audit: translationAuditOf(staffMember, "translation-published", {
              sequenceNumber: lemnaria.newestSequenceNumber + 1,
              changeCount: 1,
            }),
          }),
      ],
      [
        "restoreToDraft",
        (world, { staffMember, lemnaria }) =>
          world.store.restoreToDraft({
            expectedDraftRevision: lemnaria.draftRevision,
            expectedNewestSequenceNumber: lemnaria.newestSequenceNumber,
            changes: {},
            audit: translationAuditOf(
              staffMember,
              "translation-restored-to-draft",
              { fromSequenceNumber: 1 },
            ),
          }),
      ],
    ];

    it.each(WRITES)(
      "%s under a live administrator of an organization with no draft, holding organization 2's own revision and newest number, answers changed-meanwhile and leaves organization 2 as it was",
      async (_name, write) => {
        const world = await newWorld();
        try {
          const staffMember = await world.aStaffMember();
          const lemnaria = await lemnariaFacts();
          const organization = world.organizationId;

          const answer = await write(world, { staffMember, lemnaria });

          expect(answer).toBe(CHANGED_MEANWHILE);
          expect(await lemnariaFacts()).toEqual(lemnaria);
          expect(
            await rowsOfTheOrganization("translation_versions", organization),
          ).toBe(0);
          expect(
            await rowsOfTheOrganization("staff_audit_events", organization),
          ).toBe(0);
          expect(await world.auditEventsOf(staffMember.accountId)).toEqual([]);
        } finally {
          await world.dispose();
        }
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    it(
      "reads no draft for an organization that holds none, never organization 2's",
      async () => {
        const world = await newWorld();
        try {
          const error = await world.store.readDraft().then(
            () => undefined,
            (rejection: unknown) => rejection,
          );

          expect(error).toBeInstanceOf(TranslationStoreError);
          expect((error as TranslationStoreError).failure).toBe(
            "unexpected-answer",
          );
        } finally {
          await world.dispose();
        }
      },
      LIVE_TEST_TIMEOUT_MS,
    );
  });
});
