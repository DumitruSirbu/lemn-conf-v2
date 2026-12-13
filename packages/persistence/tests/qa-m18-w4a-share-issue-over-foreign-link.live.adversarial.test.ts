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
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file writes rows under ids only it makes, asserts no whole-table figure and needs the schema intact.
holdSharedTestSchemaLock();

const SUITE_NAME =
  "NeonShareLinkRepository.issue over a link another organization stamped (live test database)";
const SLUG_MARKER = "w4a-share-issue-foreign-link-live-";
const ORGANIZATION_TABLES = [
  "design_share_links",
  "design_thumbnails",
  "contact_submission_views",
  "designs",
] as const;

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * `0006`'s one-active-link index is on `design_id` alone, and `design_id` is a global key until `0051`, so a link row
 * stamped B and active under A's design (the state plan R6 plants) also blocks A's own `issue`: its insert collides on
 * that index, not on `token_hash`. The invariant pinned is the one that matters across organizations, whichever way the
 * call ends: B's link row stays byte-identical and active, A's statement (2) does not revoke it, and A is left with
 * no link of its own on the design. Every row here is one of two organizations this file creates (ids from 3, never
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

  /** The call's answer, or "failed" when it rejects: this file pins what the rows hold, whichever way the call ends. */
  async function settled(pending: Promise<string>): Promise<string> {
    try {
      return await pending;
    } catch {
      return "failed";
    }
  }

  async function linksOf(designId: DesignId) {
    return (await sql()`
      select l.organization_id::text as organization_id, l.token_hash, to_jsonb(l) as held
      from design_share_links l where l.design_id = ${designId} order by l.token_hash
    `) as { organization_id: string; token_hash: string; held: unknown }[];
  }

  it.each(["write-token", "account"] as const)(
    "leaves B's active link on A's design untouched and gives A no link of its own, under A's %s credential",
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
      const tokenOfB = randomBytes(32).toString("hex");
      await sql()`
        insert into design_share_links (organization_id, token_hash, design_id)
        values (${organizations.b}::bigint, ${tokenOfB}, ${designId})
      `;
      const before = await linksOf(designId);
      expect(before, "B's link is planted").toHaveLength(1);

      const outcome = await settled(
        new NeonShareLinkRepository(
          openScopedExecutor(organizations.a, liveTestDatabaseUrl),
        ).issue({
          designId,
          tokenHash: randomBytes(32).toString("hex"),
          credential:
            kind === "write-token"
              ? { kind, writeTokenHash, visitorHash }
              : { kind, accountId },
        }),
      );

      expect(
        outcome,
        "A's issue is refused or fails: it never reports a link A does not hold",
      ).not.toBe("issued");
      expect(await linksOf(designId)).toEqual(before);
    },
  );
});
