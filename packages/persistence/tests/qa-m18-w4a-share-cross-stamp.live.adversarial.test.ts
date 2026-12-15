import { randomBytes } from "node:crypto";

import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import type { DesignId } from "@lemnaria/configurator-domain";
import { neon } from "@neondatabase/serverless";
import { nanoid } from "nanoid";
import { afterAll, beforeAll, describe } from "vitest";

import { runMigrations } from "../src/migrate.js";
import { NeonConfigurationRepository } from "../src/neon-configuration-repository.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import { NeonShareLinkRepository } from "../src/share-link-repository.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { describeCrossStampedShareLinksRefused } from "./support/qa-m18-w4a-share-cross-stamp-contract.js";
import type {
  DesignOfA,
  RawLinkRow,
  ShareCrossStampWorld,
} from "./support/qa-m18-w4a-share-cross-stamp-contract.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file writes rows under ids only it makes, asserts no whole-table figure and needs the schema intact.
holdSharedTestSchemaLock();

const SUITE_NAME =
  "NeonShareLinkRepository, cross-stamped links (live test database)";
const SLUG_MARKER = "w4a-share-cross-stamp-live-";
const ORGANIZATION_TABLES = [
  "design_share_links",
  "design_thumbnails",
  "contact_submission_views",
  "designs",
] as const;

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * A-10 over the database: the owner credential tries to plant a link stamped with organization B under a design A
 * minted, and the database refuses it (R6, `0051`). Every
 * row names a design id this file minted and one of two organizations it creates (ids from 3, never organization 2);
 * `afterAll` removes the designs by id (the links go with them), then every row of its two organizations, then them
 * (ADR 0151).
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

  const sharesOf = (organization: OrganizationId) =>
    new NeonShareLinkRepository(
      openScopedExecutor(organization, liveTestDatabaseUrl),
    );

  async function aDesignOfA() {
    const writeTokenHash = randomBytes(32).toString("hex");
    const visitorHash = randomBytes(32).toString("hex");
    const accountId = nanoid();
    const { id } = await new NeonConfigurationRepository(
      openScopedExecutor(organizations.a, liveTestDatabaseUrl),
    ).mint({
      design: KITCHEN_L_DESIGN,
      writeTokenHash,
      visitor: { kind: "fresh", visitorHash },
      accountId,
    });
    mintedIds.push(id);
    return {
      designId: id,
      credentials: [
        { kind: "write-token", writeTokenHash, visitorHash },
        { kind: "account", accountId },
      ],
    } satisfies DesignOfA;
  }

  async function plantLinkOfBUnder(
    designId: DesignId,
    tokenHash: string,
  ): Promise<void> {
    await sql()`
      insert into design_share_links (organization_id, token_hash, design_id)
      values (${organizations.b}::bigint, ${tokenHash}, ${designId})
    `;
  }

  async function rawLinks(designId: DesignId): Promise<RawLinkRow[]> {
    const rows = (await sql()`
      select l.organization_id::text as organization_id, (l.revoked_at is null) as is_active, to_jsonb(l) as held
      from design_share_links l where l.design_id = ${designId} order by l.token_hash
    `) as { organization_id: string; is_active: boolean; held: unknown }[];
    return rows.map((row) => ({
      organizationId: parseOrganizationId(row.organization_id),
      isActive: row.is_active,
      held: row.held,
    }));
  }

  const newWorld = (): Promise<ShareCrossStampWorld> =>
    Promise.resolve({
      organizationOfA: organizations.a,
      organizationOfB: organizations.b,
      repositoryOfA: sharesOf(organizations.a),
      repositoryOfB: sharesOf(organizations.b),
      aDesignOfA,
      plantLinkOfBUnder,
      rawLinks,
    });

  describeCrossStampedShareLinksRefused("NeonShareLinkRepository", newWorld);
});
