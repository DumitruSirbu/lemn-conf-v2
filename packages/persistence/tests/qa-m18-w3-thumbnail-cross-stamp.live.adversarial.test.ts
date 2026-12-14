import { afterAll, beforeAll, describe } from "vitest";

import { runMigrations } from "../src/migrate.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  newNeonThumbnailWorld,
  removeThumbnailSuiteRows,
} from "./support/neon-thumbnail-world.js";
import type { ThumbnailSuiteRows } from "./support/neon-thumbnail-world.js";
import { describeCrossStampedThumbnailsOfTheDatabase } from "./support/qa-m18-w3-cross-stamp-contract.js";
import { createTestOrganizations } from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file writes rows under ids only it makes, asserts no whole-table figure and needs the schema intact.
holdSharedTestSchemaLock();

const SUITE_NAME =
  "NeonDesignThumbnailStore, cross-stamped rows (live test database)";
const SLUG_MARKER = "w3-cross-stamp-live-";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * Ruling (e) over the database, which refuses the plant of B's picture under A's design id (0051, plan D12), where
 * `qa-m18-w3-thumbnail-cross-stamp.adversarial.test.ts` keeps it in the fake. The outsider cases are the same. Every
 * row names a design id this file minted and one of two organizations it creates (ids from 3, never organization 2);
 * `afterAll` removes those and nothing else (ADR 0151).
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let rows: ThumbnailSuiteRows;

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    rows = {
      connectionUrl: liveTestDatabaseUrl,
      organizations: await createTestOrganizations(
        liveTestDatabaseUrl,
        SLUG_MARKER,
      ),
      designIds: [],
    };
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await removeThumbnailSuiteRows(rows, SLUG_MARKER);
  });

  describeCrossStampedThumbnailsOfTheDatabase("NeonDesignThumbnailStore", () =>
    Promise.resolve(newNeonThumbnailWorld(rows, rows.organizations.a)),
  );
});
