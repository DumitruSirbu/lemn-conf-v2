import { randomBytes } from "node:crypto";

import { neon } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { describeEmailChangeTwoOrganizationContract } from "./support/account-email-change-contract.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { newNeonEmailChangeWorld } from "./support/neon-email-change-world.js";
import type { EmailChangeSuiteRows } from "./support/neon-email-change-world.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: every row is minted under a random id of this file's own organizations, and no assertion reads a whole-table figure.
holdSharedTestSchemaLock();

const SUITE_NAME =
  "The e-mail change under two organizations (live test database)";
const SLUG_MARKER = "w4b-email-change-live-";
const SUITE_TABLES = [
  "account_sessions",
  "account_email_tokens",
  "accounts",
] as const;
const ONE_HOUR_MS = 3_600_000;
const HASH_BYTES = 32;
const ADDRESS_BYTES = 6;

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * `neon-account-email-change.ts` against the test database, as the **owner** credential (no policy), with the contract
 * the fake also passes, and what only a database shows: the sessions of B left live by A's sweep. Every row names one of
 * the two organizations this file creates (ids from 3, never organization 2), and `afterAll` removes those rows and the
 * organizations (ADR 0151). The live firing of the `0044` index's name is W8a's, after `0048`.
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let rows: EmailChangeSuiteRows;
  const newWorld = () => Promise.resolve(newNeonEmailChangeWorld(rows));
  const anAddress = () =>
    `w4b-${randomBytes(ADDRESS_BYTES).toString("hex")}@example.invalid`;

  beforeAll(async () => {
    rows = {
      connectionUrl: liveTestDatabaseUrl,
      organizations: await createTestOrganizations(
        liveTestDatabaseUrl,
        SLUG_MARKER,
      ),
      accountIds: [],
    };
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await removeMarkedOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
      SUITE_TABLES,
    );
  });

  describeEmailChangeTwoOrganizationContract("NeonEmailChange", newWorld);

  describe("sessions", () => {
    it("revokes A's sessions on a confirmed change and leaves B's live", async () => {
      const world = await newWorld();
      const a = await world.plantAccount("a", anAddress());
      const b = await world.plantAccount("b", anAddress());
      const operations = world.operations("a");
      const tokenHash = randomBytes(HASH_BYTES).toString("hex");
      const newEmail = anAddress();
      await operations.issueEmailChangeToken({
        accountId: a.accountId,
        verifiedPasswordHash: a.passwordHash,
        newEmail,
        newEmailNormalForm: newEmail,
        tokenHash,
        expiresAt: new Date(Date.now() + ONE_HOUR_MS),
      });

      const outcome = await operations.confirmEmailChange({
        tokenHash,
        revertTokenHash: randomBytes(HASH_BYTES).toString("hex"),
        revertExpiresAt: new Date(Date.now() + ONE_HOUR_MS),
      });

      const live = (await neon(liveTestDatabaseUrl)`
        select account_id, count(account_id)::int as live from account_sessions
        where account_id = any(${[a.accountId, b.accountId]}) and revoked_at is null
        group by account_id
      `) as { account_id: string; live: number }[];
      expect(outcome).toMatchObject({ kind: "changed" });
      expect(live).toEqual([{ account_id: b.accountId, live: 1 }]);
    });
  });
});
