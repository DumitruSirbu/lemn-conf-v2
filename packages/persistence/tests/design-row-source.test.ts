import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import type { DesignId } from "@lemnaria/configurator-domain";
import { neon } from "@neondatabase/serverless";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { createNeonDesignRowSource } from "../src/design-row-source.js";
import type { DesignRowSource } from "../src/design-row-source.js";
import { runMigrations } from "../src/migrate.js";
import { NeonConfigurationRepository } from "../src/neon-configuration-repository.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { readAllDesignRows } from "./support/read-all-design-rows.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file mints rows and needs the schema intact, but tolerates other shared runs
// (M7 wave 7T, T-J5).
holdSharedTestSchemaLock();

const SUITE_NAME = "createNeonDesignRowSource (live test database)";

const hasLiveDatabase = isLiveTestDatabaseConfigured;
const testDatabaseUrl = liveTestDatabaseUrl;
if (!hasLiveDatabase) announceSkippedLiveSuite(SUITE_NAME);

const SLUG_MARKER = "w4a-design-row-source-";
const ORGANIZATION_TABLES = [
  "design_share_links",
  "design_thumbnails",
  "contact_submission_views",
  "designs",
] as const;

const WRITE_TOKEN_HASH = "e".repeat(64);

/** This file is about the row source's export, not visitor identity, so every mint needs one
 *  well-formed visitor hash and nothing more. */
const VISITOR_HASH = "f".repeat(64);

/** Two full pages and a short one: the walk must resume twice and stop on the short page. */
const PAGING_ROW_COUNT = 5;
const SMALL_PAGE_SIZE = 2;

/**
 * Narrows the production source to the rows whose id starts with `prefix`, so a walk at a tiny page
 * size costs a few round trips instead of one per two rows of the whole shared table. The paging
 * itself stays production's: the first page starts after `prefix` (which sorts before every id
 * extending it), every later `afterId` is the walk's own, and the first row past the prefix ends
 * the walk with a short page.
 */
function scopedToIdPrefix(
  source: DesignRowSource,
  prefix: string,
): DesignRowSource {
  return {
    async fetchDesignPage({ afterId, pageSize }) {
      const page = await source.fetchDesignPage({
        afterId: afterId ?? prefix,
        pageSize,
      });
      return page.filter((row) => row.id.startsWith(prefix));
    },
  };
}

/**
 * The backup export exists to make a restore possible, and after ADR 0019 a design's
 * `write_token_hash` *is* its edit access. A backup that omits it restores every design readable
 * and permanently unwritable — the link still works, so nothing looks broken until a customer tries
 * to save and is refused. These tests are what stop that column being dropped again.
 */
describe(SUITE_NAME, () => {
  const mintedIds: DesignId[] = [];
  let organization: OrganizationId;
  let anotherOrganization: OrganizationId;
  const rowSourceOf = (owner: OrganizationId) =>
    createNeonDesignRowSource(openScopedExecutor(owner, testDatabaseUrl));
  const configurations = () =>
    new NeonConfigurationRepository(
      openScopedExecutor(organization, testDatabaseUrl),
    );

  async function mintTrackingId(hash = WRITE_TOKEN_HASH): Promise<DesignId> {
    const { id } = await configurations().mint({
      design: KITCHEN_L_DESIGN,
      writeTokenHash: hash,
      visitor: { kind: "fresh", visitorHash: VISITOR_HASH },
    });
    mintedIds.push(id);
    return id;
  }

  /** Inserts rows whose ids share `prefix` and end in one digit, so their `id` order is the
   *  insertion order under any collation. Returns the ids in that order. */
  async function insertRowsUnderPrefix(
    prefix: string,
    count: number,
    owner: OrganizationId = organization,
  ): Promise<DesignId[]> {
    const sql = neon(testDatabaseUrl);
    const ids = Array.from(
      { length: count },
      (_, index) => `${prefix}${String(index)}`,
    );
    for (const id of ids) {
      mintedIds.push(id);
      await sql`
        insert into designs (organization_id, id, schema_version, document)
        values (${owner}, ${id}, 1, ${KITCHEN_L_DESIGN})
      `;
    }
    return ids;
  }

  async function exportedRowFor(id: DesignId) {
    const rows = await readAllDesignRows(rowSourceOf(organization));
    return rows.find((row) => row.id === id);
  }

  beforeAll(async () => {
    if (!hasLiveDatabase) return;
    await runMigrations(testDatabaseUrl);
    await removeMarkedOrganizations(
      testDatabaseUrl,
      SLUG_MARKER,
      ORGANIZATION_TABLES,
    );
    ({ a: organization, b: anotherOrganization } =
      await createTestOrganizations(testDatabaseUrl, SLUG_MARKER));
  });

  afterAll(async () => {
    if (!hasLiveDatabase) return;
    await removeMarkedOrganizations(
      testDatabaseUrl,
      SLUG_MARKER,
      ORGANIZATION_TABLES,
    );
  });

  afterEach(async () => {
    if (!hasLiveDatabase || mintedIds.length === 0) return;
    const ids = mintedIds.splice(0, mintedIds.length);
    await neon(testDatabaseUrl)`delete from designs where id = any(${ids})`;
  });

  it.skipIf(!hasLiveDatabase)(
    "exports each design's write-token hash",
    async () => {
      const id = await mintTrackingId();

      expect((await exportedRowFor(id))?.write_token_hash).toBe(
        WRITE_TOKEN_HASH,
      );
    },
  );

  it.skipIf(!hasLiveDatabase)(
    "walks the table in id order, resuming from the last id without repeating or skipping a row",
    async () => {
      const ids = [
        await mintTrackingId(),
        await mintTrackingId(),
        await mintTrackingId(),
      ];
      const source = rowSourceOf(organization);

      const firstPage = await source.fetchDesignPage({ pageSize: 1 });
      const secondPage = await source.fetchDesignPage({
        afterId: firstPage[0]?.id ?? "",
        pageSize: 1,
      });

      // The bound is honoured, and the second page starts strictly after the first ends — the
      // property a whole-table read never had to have (finding DB-002).
      expect(firstPage).toHaveLength(1);
      expect(secondPage).toHaveLength(1);
      const firstId = firstPage[0]?.id ?? "";
      const secondId = secondPage[0]?.id ?? "";
      expect(secondId > firstId).toBe(true);

      const walkedIds = (await readAllDesignRows(source)).map((row) => row.id);
      for (const id of ids) {
        expect(walkedIds.filter((walked) => walked === id)).toEqual([id]);
      }
    },
  );

  it.skipIf(!hasLiveDatabase)(
    "resumes a small-page walk from each page's last id, returning every row once and in order",
    async () => {
      const prefix = `qapaging${String(Date.now())}`;
      const ids = await insertRowsUnderPrefix(prefix, PAGING_ROW_COUNT);

      const walked = await readAllDesignRows(
        scopedToIdPrefix(rowSourceOf(organization), prefix),
        SMALL_PAGE_SIZE,
      );

      expect(walked.map((row) => row.id)).toEqual(ids);
    },
  );

  it.skipIf(!hasLiveDatabase)(
    "walks one organization's rows only, each stamped with that organization's id as text (R10, A-23)",
    async () => {
      const prefix = `qaorgs${String(Date.now())}`;
      const ownIds = await insertRowsUnderPrefix(
        `${prefix}a`,
        PAGING_ROW_COUNT,
      );
      const foreignIds = await insertRowsUnderPrefix(
        `${prefix}b`,
        PAGING_ROW_COUNT,
        anotherOrganization,
      );
      // An owner read-back first proves both sets were planted, so an empty walk cannot pass for isolation.
      expect(ownIds).toHaveLength(PAGING_ROW_COUNT);
      expect(foreignIds).toHaveLength(PAGING_ROW_COUNT);

      const own = await readAllDesignRows(
        scopedToIdPrefix(rowSourceOf(organization), prefix),
        SMALL_PAGE_SIZE,
      );
      const foreign = await readAllDesignRows(
        scopedToIdPrefix(rowSourceOf(anotherOrganization), prefix),
        SMALL_PAGE_SIZE,
      );

      expect(own.map((row) => row.id)).toEqual(ownIds);
      expect(own.map((row) => row.organization_id)).toEqual(
        ownIds.map(() => String(organization)),
      );
      expect(foreign.map((row) => row.id)).toEqual(foreignIds);
      expect(foreign.map((row) => row.organization_id)).toEqual(
        foreignIds.map(() => String(anotherOrganization)),
      );
    },
    60_000,
  );

  it.skipIf(!hasLiveDatabase)(
    "round-trips through a restore with the design still writable afterwards",
    async () => {
      const repository = configurations();
      const id = await mintTrackingId();
      const exported = await exportedRowFor(id);
      if (!exported) throw new Error(`design ${id} was not in the export`);

      // The restore runbook's insert, in the shape it actually uses. Losing the design first is the
      // point: this is the recovery path, not an update.
      const sql = neon(testDatabaseUrl);
      await sql`delete from designs where id = ${id}`;
      await sql`
        insert into designs (organization_id, id, schema_version, document, created_at, updated_at, write_token_hash)
        values (${organization}, ${exported.id}, ${exported.schema_version}, ${exported.document},
                ${exported.created_at}, ${exported.updated_at}, ${exported.write_token_hash})
      `;

      await expect(
        repository.saveAuthorized({
          id,
          design: { ...KITCHEN_L_DESIGN, presetId: "edited-after-restore" },
          credential: { kind: "write-token", hash: WRITE_TOKEN_HASH },
          // A restored row carries whatever revision the dump held; this suite restores rows the
          // export wrote before the column existed, so the migration's backfill is the revision.
          expectedRevision: "1",
          requestVisitor: { kind: "absent" },
        }),
      ).resolves.toEqual({ id, revision: "2", ownsVisitor: false });
    },
  );
});
