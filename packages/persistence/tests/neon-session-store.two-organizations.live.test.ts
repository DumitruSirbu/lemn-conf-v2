import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { newTwoOrganizationNeonSessionWorld } from "./support/neon-session-world.js";
import {
  IDLE_LIFETIMES,
  describeSessionTwoOrganizationContract,
} from "./support/session-two-organizations-contract.js";
import type { TwoOrganizationSessionWorld } from "./support/session-two-organizations-contract.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file writes rows under ids and organizations only it makes, and asserts no whole-table figure.
holdSharedTestSchemaLock();

const SUITE_NAME = "NeonSessionStore, two organizations (live test database)";
if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * `NeonSessionStore` against the test database, with the two-organization contract the fake also passes (M18 W4b-6).
 * The store runs over the test database's **owner** credential, with no policy: what keeps A out of B's rows here is the
 * statements' own `organization_id`. Every row names one of two organizations this file creates (ids from 3, never
 * organization 2), and `afterAll` removes the rows of those organizations and then the organizations (ADR 0151).
 */
const SLUG_MARKER = "w4b-session-live-";
const TENANT_TABLES = ["account_sessions", "accounts"] as const;

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let organizations: TestOrganizationPair;

  beforeAll(async () => {
    organizations = await createTestOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
    );
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await removeMarkedOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
      TENANT_TABLES,
    );
  });

  const newWorld = (): Promise<TwoOrganizationSessionWorld> =>
    Promise.resolve(
      newTwoOrganizationNeonSessionWorld(liveTestDatabaseUrl, organizations),
    );

  describeSessionTwoOrganizationContract(
    "NeonSessionStore",
    newWorld,
    "is-refused",
  );

  describe("what only a database shows", () => {
    it("reads a planted live session of its own organization, so the contract's none is not a broken plant", async () => {
      const { a } = await newWorld();
      const account = await a.plantAccount();
      const tokenHash = await a.plantSession(account.accountId);

      const lookup = await a.sessions.findLive({
        tokenHash,
        idleLifetimeSeconds: IDLE_LIFETIMES,
      });

      expect(lookup.kind).toBe("live");
    });
  });
});
