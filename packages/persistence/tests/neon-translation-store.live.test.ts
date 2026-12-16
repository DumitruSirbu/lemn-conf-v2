import type { Client } from "@neondatabase/serverless";
import { nanoid } from "nanoid";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { appendTranslationVersionForTests } from "../src/append-translation-version-for-tests.js";
import { readMigrationFiles } from "../src/migration-files.js";
import { NeonTranslationStore } from "../src/neon-translation-store.js";
import { openDatabaseSession } from "../src/open-database.js";
import { createNeonPriceDashboardRowSource } from "../src/price-dashboard-row-source.js";
import {
  openScopedExecutor,
  ScopedExecutorError,
} from "../src/scoped-executor.js";
import { LEMNARIA_ORGANIZATION } from "./support/lemnaria-organization.js";
import { rowsOf } from "./support/rows-of.js";
import type { Row } from "./support/rows-of.js";
import {
  CHANGED_MEANWHILE,
  MAX_TRANSLATION_SEQUENCE_NUMBER,
  TRANSLATION_AUDIT_ACTIONS,
  TRANSLATION_VERSION_ONE_ID,
} from "../src/translation-store.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { createNeonDashboardStaffWorld } from "./support/neon-dashboard-world.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";
import {
  describeTranslationStoreContract,
  translationAuditOf,
} from "./support/translation-store-contract.js";
import type { TranslationWorld } from "./support/translation-store-contract.js";

// Exclusive: the contract asserts over organization 2's singletons (its draft and its newest version), and every publish leaves a
// version that no test can remove: versions are append-only, and the application role has no DELETE (M14 W2 item 4).
holdExclusiveTestSchemaLock();

const SUITE_NAME = "NeonTranslationStore (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

const SEQUENCE_KEY = "translation_versions_organization_sequence_number_unique";
// The owner's transaction holds a version uncommitted for this long; the publish starts after the head start, so its
// snapshot cannot see that version and only the key stops it.
const HOLD_SECONDS = 4;
const HEAD_START_MS = 1_000;

const INSERT_WITH_NO_AUDIT_ROW = `insert into translation_versions
  (id, sequence_number, texts, reviews, change_count, published_by_account_id, organization_id)
  values ($1, $2, '{}'::jsonb, '{}'::jsonb, 0, $3, ${String(LEMNARIA_ORGANIZATION)})`;

/** What the seed run again left behind, read in the transaction that ran it, and the column's default around it. */
interface SeedRerun {
  readonly rowCount: number | null;
  readonly versionOneBefore: Row[];
  readonly versionOneAfter: Row[];
  readonly tableBefore: string;
  readonly tableAfter: string;
  readonly defaultBefore: string | null;
  readonly defaultAfterRollback: string | null;
}

/**
 * Runs `seed` once in a transaction in which the owner first gives `translation_versions.organization_id` the default
 * Lemnaria's id, then rolls it back. A Neon HTTP statement commits, so this is the one place in this file that needs a
 * session; the default it sets never outlives the transaction, and the answer says so by reading it before and after.
 */
async function runSeedWhereTheDefaultIsBack(seed: string): Promise<SeedRerun> {
  const session = openDatabaseSession(liveTestDatabaseUrl, "TEST_DATABASE_URL");
  session.on("error", () => undefined);
  await session.connect();
  try {
    const defaultBefore = await organizationDefaultOf(session);
    const inTransaction = await inRolledBackTransaction(session, async () => {
      await session.query(
        `alter table translation_versions alter column organization_id set default ${String(LEMNARIA_ORGANIZATION)}`,
      );
      const versionOneBefore = await versionOneOf(session);
      const tableBefore = await wholeTableAsJson(session);
      const { rowCount } = await session.query(seed);
      return {
        rowCount,
        versionOneBefore,
        versionOneAfter: await versionOneOf(session),
        tableBefore,
        tableAfter: await wholeTableAsJson(session),
      };
    });
    return {
      ...inTransaction,
      defaultBefore,
      defaultAfterRollback: await organizationDefaultOf(session),
    };
  } finally {
    await session.end().catch(() => undefined);
  }
}

async function inRolledBackTransaction<Result>(
  session: Client,
  work: () => Promise<Result>,
): Promise<Result> {
  await session.query("begin");
  try {
    await session.query("set local lock_timeout = '20s'");
    return await work();
  } finally {
    await session.query("rollback");
  }
}

async function organizationDefaultOf(session: Client): Promise<string | null> {
  const rows = await rowsOf(
    session,
    `select pg_get_expr(d.adbin, d.adrelid) as default_expression
     from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
     where a.attrelid = 'public.translation_versions'::regclass and a.attname = 'organization_id'`,
  );
  return (rows[0]?.["default_expression"] as string | null) ?? null;
}

async function versionOneOf(session: Client): Promise<Row[]> {
  return rowsOf(
    session,
    `select id, texts, reviews, change_count, published_by_account_id
     from translation_versions
     where sequence_number = 1`,
  );
}

async function wholeTableAsJson(session: Client): Promise<string> {
  const rows = await rowsOf(
    session,
    `select coalesce(json_agg(row_to_json(t) order by t.organization_id, t.sequence_number), '[]'::json)::text as rows
     from translation_versions t`,
  );
  return String(rows[0]?.["rows"]);
}

/**
 * `NeonTranslationStore` against the test database, with the contract the fake also passes, and what only a database can
 * show: the seed and what the tables refuse (A2-2, A2-9). **It never runs a migration**: `0034` and `0035` are the owner's to
 * apply (the plan's approval step), so a database without them fails `beforeAll` and says why. The stores run over the test
 * database's **owner** credential, which holds every privilege; the privilege proof as `app_designs` runs on preview
 * (S7), and this file proves nothing about grants.
 *
 * A Neon HTTP statement commits, so nothing here can be rolled back by the file, but for the seed's re-run, which has its own
 * session (`runSeedWhereTheDefaultIsBack`). Every account names an id this file
 * minted at random and `afterAll` deletes by those ids only, on the test database alone (ADR 0151). Versions are append-only
 * and stay: `afterAll` appends an **empty** version, so the files are what a later reader renders, and empties the draft
 * through the store's own `writeDraft`. Version 1 is never touched. The one sequence key is fired below (W8a-13), after
 * `0050` dropped `0034`'s global one.
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  const staff = createNeonDashboardStaffWorld(liveTestDatabaseUrl);
  // Opened on first use: a skipped suite's `describe` body still runs, and an executor opens its connection when built.
  // Lemnaria's own, organization 2: the organization whose draft and version 1 the migrations seeded (M18 W6b, D11).
  let openedStore: NeonTranslationStore | undefined;
  const theStore = () =>
    (openedStore ??= new NeonTranslationStore(
      openScopedExecutor(LEMNARIA_ORGANIZATION, liveTestDatabaseUrl),
    ));

  /** An empty version after the organization's newest, as a test that appended one with no audit row needs. */
  async function appendEmptyVersionAfterTheNewest(
    publishedByAccountId: string,
  ) {
    const newest = await theStore().readNewestVersionId();
    return appendTranslationVersionForTests(LEMNARIA_ORGANIZATION, {
      sequenceNumber: newest.sequenceNumber + 1,
      texts: {},
      reviews: {},
      publishedByAccountId,
    });
  }

  beforeAll(async () => {
    const [probe] = await staff.sql()`
      select to_regclass('public.translation_versions') is not null as has_versions,
        to_regclass('public.translation_draft') is not null as has_draft
    `;
    if (probe?.["has_versions"] !== true || probe["has_draft"] !== true) {
      throw new Error(
        "Migrations 0034 and 0035 are not on the test database. The owner applies them first " +
          "(docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md); this suite never migrates.",
      );
    }
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    const member = await staff.world.aStaffMember();
    const store = theStore();
    const draft = await store.readDraft();
    await store.writeDraft({
      expectedDraftRevision: draft.draftRevision,
      changes: {},
      audit: translationAuditOf(member, "translation-draft-changed", {
        locale: "ro",
        kind: "reset",
        key: "contract.never.a.deployed.key",
      }),
    });
    await appendEmptyVersionAfterTheNewest(member.accountId);
    await staff.removeTheRowsItMinted();
  });

  function newWorld(): Promise<TranslationWorld> {
    return Promise.resolve({ ...staff.world, store: theStore() });
  }

  describeTranslationStoreContract("NeonTranslationStore", newWorld);

  describe("what the tables hold and refuse (A2-2, A2-9)", () => {
    async function refusalOf(
      text: string,
      values: readonly unknown[],
    ): Promise<{ code?: string; constraint?: string }> {
      const failure = await Promise.resolve(
        staff.sql().query(text, [...values]),
      ).then(
        () => undefined,
        (rejection: unknown) => rejection,
      );
      expect(failure).toBeDefined();
      return failure as { code?: string; constraint?: string };
    }

    it("holds version 1 once, empty, with no publisher, and the seed run again changes nothing", async () => {
      const migration = readMigrationFiles().find(
        (file) => file.version === 34,
      );
      const withoutComments = (migration?.sql ?? "")
        .split("\n")
        .filter((line) => !line.startsWith("--"))
        .join("\n");
      const seed = withoutComments.slice(
        withoutComments.indexOf("insert into"),
      );
      expect(seed).toMatch(/^insert into translation_versions/);
      const expectedVersionOne = [
        {
          id: TRANSLATION_VERSION_ONE_ID,
          texts: {},
          reviews: {},
          change_count: 0,
          published_by_account_id: null,
        },
      ];

      // 0034's real text names no organization, and since 0055 the column has no default, so the seed only runs where the
      // owner has put the default back: break-glass's statement, scoped to this table, inside a transaction that is rolled
      // back (docs/runbooks/m18-break-glass.md).
      const rerun = await runSeedWhereTheDefaultIsBack(seed);

      expect(rerun.versionOneBefore).toEqual(expectedVersionOne);
      expect(rerun.rowCount).toBe(0);
      expect(rerun.versionOneAfter).toEqual(expectedVersionOne);
      expect(rerun.tableAfter).toBe(rerun.tableBefore);
      expect(rerun.defaultAfterRollback).toBe(rerun.defaultBefore);
    });

    it("refuses a second row at sequence 1, and a null publisher after it", async () => {
      const member = await staff.world.aStaffMember();
      const [sequence] = (await staff.sql()`
        select (max(sequence_number) + 1)::text as next from translation_versions
      `) as { next: string }[];

      expect(
        await refusalOf(INSERT_WITH_NO_AUDIT_ROW, [
          nanoid(),
          1,
          member.accountId,
        ]),
      ).toMatchObject({
        code: "23505",
        constraint: SEQUENCE_KEY,
      });
      expect(
        await refusalOf(INSERT_WITH_NO_AUDIT_ROW, [
          nanoid(),
          Number(sequence?.next),
          null,
        ]),
      ).toMatchObject({
        code: "23514",
        constraint: "translation_versions_publisher_is_set_after_version_1",
      });
    });

    it("refuses a sequence number above the bound (N4)", async () => {
      const member = await staff.world.aStaffMember();

      expect(
        await refusalOf(INSERT_WITH_NO_AUDIT_ROW, [
          nanoid(),
          MAX_TRANSLATION_SEQUENCE_NUMBER + 1,
          member.accountId,
        ]),
      ).toMatchObject({
        code: "23514",
        constraint: "translation_versions_sequence_number_upper_bound",
      });
    });

    it("has the export's cross-check name a version appended with no audit row, never version 1, and never one a publish wrote", async () => {
      const member = await staff.world.aStaffMember();
      const store = theStore();
      const newest = await store.readNewestVersionId();
      const published = await store.publish({
        expectedDraftRevision: (await store.readDraft()).draftRevision,
        expectedSequenceNumber: newest.sequenceNumber,
        texts: {},
        reviews: {},
        changeCount: 2,
        audit: translationAuditOf(member, "translation-published", {
          sequenceNumber: newest.sequenceNumber + 1,
          changeCount: 2,
        }),
      });
      const appended = await appendEmptyVersionAfterTheNewest(member.accountId);

      const unaudited = await createNeonPriceDashboardRowSource(
        openScopedExecutor(LEMNARIA_ORGANIZATION, liveTestDatabaseUrl),
      ).findUnauditedTranslationVersions();

      expect(published.kind).toBe("ok");
      expect(unaudited).toContain(String(appended.sequenceNumber));
      expect(unaudited).not.toContain("1");
      if (published.kind === "ok") {
        expect(unaudited).not.toContain(String(published.sequenceNumber));
      }
    });
  });
  describe("a publish that meets a version another writer of the same organization took first (W8a-13)", () => {
    it("is stopped by the database on the one per-organization key, and answers changed-meanwhile with nothing written", async () => {
      const member = await staff.world.aStaffMember();
      const [before, draftBefore] = await Promise.all([
        theStore().readNewestVersionId(),
        theStore().readDraft(),
      ]);
      const contested = before.sequenceNumber + 1;
      const executor = openScopedExecutor(
        LEMNARIA_ORGANIZATION,
        liveTestDatabaseUrl,
      );
      const sent = vi.spyOn(executor, "queryAll");
      const owner = staff.sql();

      const taking = owner.transaction([
        owner`insert into translation_versions
          (organization_id, id, sequence_number, texts, reviews, change_count, published_by_account_id)
          values (${LEMNARIA_ORGANIZATION}::bigint, ${nanoid()}, ${contested}::bigint, '{}'::jsonb, '{}'::jsonb, 0,
            ${member.accountId})`,
        owner`select pg_sleep(${HOLD_SECONDS})`,
      ]);
      await new Promise((resolve) => setTimeout(resolve, HEAD_START_MS));
      const answer = await new NeonTranslationStore(executor).publish({
        expectedDraftRevision: draftBefore.draftRevision,
        expectedSequenceNumber: before.sequenceNumber,
        texts: {},
        reviews: {},
        changeCount: 1,
        audit: translationAuditOf(member, TRANSLATION_AUDIT_ACTIONS.published, {
          sequenceNumber: contested,
          changeCount: 1,
        }),
      });
      await taking;

      const raised = await (
        sent.mock.results[0]?.value as Promise<unknown>
      ).then(
        () => undefined,
        (failure: unknown) => failure,
      );
      const audited = (
        await staff.world.auditEventsOf(member.accountId)
      ).filter((event) => event.action === TRANSLATION_AUDIT_ACTIONS.published);
      expect(sent).toHaveBeenCalledTimes(1);
      expect(raised).toBeInstanceOf(ScopedExecutorError);
      expect(raised).toMatchObject({ constraint: SEQUENCE_KEY });
      expect(answer).toBe(CHANGED_MEANWHILE);
      expect(await theStore().readDraft()).toEqual(draftBefore);
      expect((await theStore().readNewestVersionId()).sequenceNumber).toBe(
        contested,
      );
      expect(audited).toEqual([]);
    });
  });
});
