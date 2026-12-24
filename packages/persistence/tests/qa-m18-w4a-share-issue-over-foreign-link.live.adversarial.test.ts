import { randomBytes } from "node:crypto";

import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import type { DesignId } from "@lemnaria/configurator-domain";
import { neon } from "@neondatabase/serverless";
import { nanoid } from "nanoid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runMigrations } from "../src/migrate.js";
import { NeonConfigurationRepository } from "../src/neon-configuration-repository.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import { NeonShareLinkRepository } from "../src/share-link-repository.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { expectPlantRefusedBy } from "./support/refused-plant.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file writes rows under ids only it makes, asserts no whole-table figure and needs the schema intact.
holdSharedTestSchemaLock();

const SUITE_NAME =
  "NeonShareLinkRepository.issue beside a link another organization cannot stamp (live test database)";
const SLUG_MARKER = "w4a-share-issue-foreign-link-live-";
const ORGANIZATION_TABLES = [
  "design_share_links",
  "design_thumbnails",
  "contact_submission_views",
  "designs",
] as const;

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * `0006`'s one-active-link index is on `design_id` alone, so a link row stamped B and active under A's design (the
 * state plan R6 planted) would have blocked A's own `issue`: its insert collided on that index, not on `token_hash`.
 * Since `0051` the state cannot exist (D12): `design_share_links` references the design by
 * `(organization_id, design_id)`, so the plant of B's link is refused with 23503, and A's `issue` is no longer
 * blocked. The invariants pinned are that the refused plant leaves no row, and that A's issue then answers `issued`
 * with one active link of A's own. Every row here is one of two organizations this file creates (ids from 3, never
 * organization 2).
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  const sql = () => neon(liveTestDatabaseUrl);
  const mintedIds: DesignId[] = [];
  let organizations: TestOrganizationPair;

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    organizations = await createTestOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
    );
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await sql()`delete from designs where id = any(${mintedIds})`;
    await removeMarkedOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
      ORGANIZATION_TABLES,
    );
  });

  async function linksOf(designId: DesignId) {
    return (await sql()`
      select l.organization_id::text as organization_id, l.token_hash, (l.revoked_at is null) as is_active
      from design_share_links l where l.design_id = ${designId} order by l.token_hash
    `) as { organization_id: string; token_hash: string; is_active: boolean }[];
  }

  it.each(["write-token", "account"] as const)(
    "refuses B's link on A's design (23503), and then issues A's own link under A's %s credential, the only link of the design",
    async (kind) => {
      const writeTokenHash = randomBytes(32).toString("hex");
      const visitorHash = randomBytes(32).toString("hex");
      const accountId = nanoid();
      const { id: designId } = await new NeonConfigurationRepository(
        openScopedExecutor(organizations.a, liveTestDatabaseUrl),
      ).mint({
        design: KITCHEN_L_DESIGN,
        writeTokenHash,
        visitor: { kind: "fresh", visitorHash },
        accountId,
      });
      mintedIds.push(designId);

      await expectPlantRefusedBy(
        sql()`
          insert into design_share_links (organization_id, token_hash, design_id)
          values (${organizations.b}::bigint, ${randomBytes(32).toString("hex")}, ${designId})
        `,
        "design_share_links_organization_design_fkey",
      );
      expect(await linksOf(designId), "the refused plant left no row").toEqual(
        [],
      );
      const tokenHash = randomBytes(32).toString("hex");

      const outcome = await new NeonShareLinkRepository(
        openScopedExecutor(organizations.a, liveTestDatabaseUrl),
      ).issue({
        designId,
        tokenHash,
        credential:
          kind === "write-token"
            ? { kind, writeTokenHash, visitorHash }
            : { kind, accountId },
      });

      expect(outcome).toBe("issued");
      expect(await linksOf(designId)).toEqual([
        {
          organization_id: String(organizations.a),
          token_hash: tokenHash,
          is_active: true,
        },
      ]);
    },
  );
});
