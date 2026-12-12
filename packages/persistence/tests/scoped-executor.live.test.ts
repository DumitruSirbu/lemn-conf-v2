import {
  CURRENT_SCHEMA_VERSION,
  KITCHEN_L_DESIGN,
} from "@lemnaria/configurator-domain";
import { neon } from "@neondatabase/serverless";
import { nanoid } from "nanoid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runMigrations } from "../src/migrate.js";
import {
  openScopedExecutor,
  ScopedExecutorError,
} from "../src/scoped-executor.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file writes designs under ids only it makes, asserts no whole-table figure and needs the schema intact.
holdSharedTestSchemaLock();

const SUITE_NAME = "the scoped executor (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * The executor against the test database, which holds the M18 columns: what a fake driver cannot show. The context it
 * sets is the one the statements after it read, it ends with the transaction, two organizations running at once never
 * read each other's, and a transaction that fails part-way leaves nothing. Every row names one of two organizations this
 * file creates (ids from 3, never organization 2) and a design id it minted; `afterAll` removes those and nothing else
 * (ADR 0151).
 */
const SLUG_MARKER = "w3-executor-live-";
const CONCURRENT_TRANSACTIONS = 24;
const DIVISION_BY_ZERO = "22012";

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let organizations: TestOrganizationPair;
  const designIds: string[] = [];
  const sql = () => neon(liveTestDatabaseUrl);
  const executorOf = (organization: keyof TestOrganizationPair) =>
    openScopedExecutor(organizations[organization], liveTestDatabaseUrl);

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    organizations = await createTestOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
    );
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await sql()`delete from designs where id = any(${designIds})`;
    await removeMarkedOrganizations(liveTestDatabaseUrl, SLUG_MARKER, [
      "designs",
    ]);
  });

  it("sets the organization for every statement of the transaction, and returns their rows without the set_config's", async () => {
    const results = await executorOf("a").queryAll((scope) => [
      scope.sql`select current_setting('app.org_id', true) as org`,
      scope.sql`select 1 as one`,
      scope.sql`select current_setting('app.org_id', true) as org, ${scope.organizationId}::bigint::text as named`,
    ]);

    const id = String(organizations.a);
    expect(results).toEqual([
      [{ org: id }],
      [{ one: 1 }],
      [{ org: id, named: id }],
    ]);
  });

  it("is a transaction-local setting: a bare read afterwards, on the same connection string, sees no organization", async () => {
    await executorOf("a").queryOne((scope) => scope.sql`select 1`);

    const [row] =
      await sql()`select nullif(current_setting('app.org_id', true), '') as org`;

    expect(row).toEqual({ org: null });
  });

  it("keeps two organizations apart across concurrent transactions", async () => {
    const calls = Array.from<unknown, keyof TestOrganizationPair>(
      { length: CONCURRENT_TRANSACTIONS },
      (_, index) => (index % 2 === 0 ? "a" : "b"),
    );

    const answers = await Promise.all(
      calls.map(async (organization) => {
        const [row] = await executorOf(organization).queryOne(
          (scope) =>
            scope.sql`select current_setting('app.org_id', true) as org`,
        );
        return { organization, org: row?.["org"] };
      }),
    );

    expect(answers).toHaveLength(CONCURRENT_TRANSACTIONS);
    for (const { organization, org } of answers) {
      expect(org).toBe(String(organizations[organization]));
    }
  });

  it("writes under the executor's organization and leaves nothing of a transaction one of whose statements fails", async () => {
    const designId = nanoid();
    designIds.push(designId);
    const insertThenFail = executorOf("a").queryAll((scope) => [
      scope.sql`
        insert into designs (organization_id, id, schema_version, document, write_token_hash, revision)
        values (${scope.organizationId}::bigint, ${designId}, ${CURRENT_SCHEMA_VERSION},
          ${JSON.stringify(KITCHEN_L_DESIGN)}::jsonb, ${"0".repeat(64)}, 1)`,
      scope.sql`select 1 / 0`,
    ]);

    const failure = await rejectionOf(insertThenFail);

    expect(failure).toBeInstanceOf(ScopedExecutorError);
    expect(failure).toMatchObject({
      failure: "database",
      cause: { code: DIVISION_BY_ZERO },
    });
    const left = await sql()`select 1 from designs where id = ${designId}`;
    expect(left).toHaveLength(0);
  });

  it("reads a missing table as unavailable, with no driver text in the error", async () => {
    const failure = await rejectionOf(
      executorOf("a").queryOne(
        (scope) => scope.sql`select 1 from no_such_table_w3`,
      ),
    );

    expect(failure).toMatchObject({ failure: "unavailable" });
    expect(
      JSON.stringify([(failure as Error).message, (failure as Error).cause]),
    ).not.toContain("no_such_table_w3");
  });
});
