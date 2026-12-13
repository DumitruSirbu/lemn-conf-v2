import { neon } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe } from "vitest";

import { NeonAccountStore } from "../src/neon-account-store.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import { describeAccountTwoOrganizationContract } from "./support/account-two-organization-contract.js";
import type { AccountTwoOrganizationWorld } from "./support/account-two-organization-contract.js";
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

// Shared: every row is minted under a random id in an organization this file creates, and no assertion reads a
// whole-table figure.
holdSharedTestSchemaLock();

const SUITE_NAME = "NeonAccountStore, two organizations (live test database)";
const SLUG_MARKER = "w4b-accounts-live-";
const MARKED_TABLES = ["account_sessions", "account_email_tokens", "accounts"];

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * `NeonAccountStore` for two organizations of one database, with the contract the fake also passes. It runs over the test
 * database's **owner** credential and no policy exists yet, so what is shown is the application scoping of ADR 0197
 * decision 2 alone. Every row names one of two organizations this file creates (ids from 3, never organization 2), and
 * `afterAll` removes those rows and those organizations only (ADR 0151). B's rows are read back by the owner under B's
 * own id, after a count that is not zero.
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  const sql = () => neon(liveTestDatabaseUrl);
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
      MARKED_TABLES,
    );
  });

  async function textOfRows(statement: string, organizationId: OrganizationId) {
    const rows = await sql().query(statement, [organizationId]);
    const [row] = rows as { rows: string }[];
    return row?.rows ?? "[]";
  }

  async function organizationOf(
    statement: string,
    key: string,
  ): Promise<OrganizationId | undefined> {
    const rows = (await sql().query(statement, [key])) as {
      organization_id: unknown;
    }[];
    const held = rows[0]?.organization_id;
    return held === undefined ? undefined : parseOrganizationId(held);
  }

  const aWorld = (): Promise<AccountTwoOrganizationWorld> =>
    Promise.resolve({
      a: new NeonAccountStore(
        openScopedExecutor(organizations.a, liveTestDatabaseUrl),
      ),
      b: new NeonAccountStore(
        openScopedExecutor(organizations.b, liveTestDatabaseUrl),
      ),
      organizationA: organizations.a,
      organizationB: organizations.b,
      snapshotOfB: async () => {
        const accounts = await textOfRows(
          "select coalesce(jsonb_agg(to_jsonb(a) order by a.id), '[]'::jsonb)::text as rows from accounts a where a.organization_id = $1::bigint",
          organizations.b,
        );
        const tokens = await textOfRows(
          "select coalesce(jsonb_agg(to_jsonb(t) order by t.token_hash), '[]'::jsonb)::text as rows from account_email_tokens t where t.organization_id = $1::bigint",
          organizations.b,
        );
        return `${accounts}\n${tokens}`;
      },
      organizationOfAccount: (accountId) =>
        organizationOf(
          "select organization_id from accounts where id = $1",
          accountId,
        ),
      organizationOfToken: (tokenHash) =>
        organizationOf(
          "select organization_id from account_email_tokens where token_hash = $1",
          tokenHash,
        ),
    });

  describeAccountTwoOrganizationContract("the contract", aWorld);
});
