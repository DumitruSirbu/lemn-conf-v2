import {
  CURRENT_SCHEMA_VERSION,
  KITCHEN_L_DESIGN,
} from "@lemnaria/configurator-domain";
import { neon } from "@neondatabase/serverless";
import { nanoid } from "nanoid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  jobFailureCauseOf,
  openJobScopedExecutor,
  withContextEcho,
} from "../src/job-scoped-executor.js";
import { runMigrations } from "../src/migrate.js";
import { ScopedExecutor } from "../src/scoped-executor.js";
import type {
  NeonStatement,
  ScopedDriver,
  StatementBuilder,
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

// Shared: this file writes only designs under ids it mints for organizations it creates, asserts no whole-table figure and needs the schema intact.
holdSharedTestSchemaLock();

const SUITE_NAME = "the job executor's echo (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * The job executor against the test database (M18 W7 C1.3): the guard lets a matching context through, raises in
 * Postgres on a missing or foreign one, and a write placed after it in that transaction leaves no row. The echo reads
 * the organization back for two organizations running at once. Every row names one of two organizations this file
 * creates (ids from 3, never organization 2) and a design id it minted; `afterAll` removes those and nothing else
 * (ADR 0151).
 */
const SLUG_MARKER = "w7-job-echo-live-";
const INTERLEAVED_JOBS = 24;

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let organizations: TestOrganizationPair;
  const designIds: string[] = [];
  const sql = () => neon(liveTestDatabaseUrl);
  const executorOf = (organization: keyof TestOrganizationPair) =>
    openJobScopedExecutor(organizations[organization], liveTestDatabaseUrl);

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

  it("returns the builder's rows without the echo's, and the context the statements read is the job's organization", async () => {
    const results = await executorOf("a").queryAll((scope) => [
      scope.sql`select current_setting('app.org_id', true) as org`,
      scope.sql`select 1 as one`,
    ]);

    expect(results).toEqual([[{ org: String(organizations.a) }], [{ one: 1 }]]);
  });

  it("confirms each organization's own id while two organizations' jobs interleave", async () => {
    const jobs = Array.from<unknown, keyof TestOrganizationPair>(
      { length: INTERLEAVED_JOBS },
      (_, index) => (index % 2 === 0 ? "a" : "b"),
    );

    const answers = await Promise.all(
      jobs.map(async (organization) => {
        const [row] = await executorOf(organization).queryOne(
          (scope) =>
            scope.sql`select current_setting('app.org_id', true) as org`,
        );
        return { organization, org: row?.["org"] };
      }),
    );

    for (const { organization, org } of answers) {
      expect(org).toBe(String(organizations[organization]));
    }
  });

  /**
   * An executor for `organization` whose driver sends `held` in place of the context statement: none, or another of
   * this file's organizations.
   */
  function executorHoldingContextOf(
    organization: keyof TestOrganizationPair,
    held: keyof TestOrganizationPair | null,
  ): ScopedExecutor<NeonStatement> {
    const query = sql();
    const replacement = () =>
      held === null
        ? query`select 1`
        : query`select set_config('app.org_id', ${String(organizations[held])}::text, true)`;
    const driver: ScopedDriver<NeonStatement> = {
      sql: (strings, ...values) => query(strings, ...values),
      transaction: (statements, mode) =>
        query.transaction([replacement(), ...statements.slice(1)], mode),
    };
    return new ScopedExecutor(
      organizations[organization],
      withContextEcho(organizations[organization], driver),
    );
  }

  function insertDesignAfterTheGuard(
    organization: keyof TestOrganizationPair,
    designId: string,
  ): StatementBuilder<NeonStatement> {
    return (scope) =>
      scope.sql`
        insert into designs (organization_id, id, schema_version, document, write_token_hash, revision)
        values (${organizations[organization]}::bigint, ${designId}, ${CURRENT_SCHEMA_VERSION},
          ${JSON.stringify(KITCHEN_L_DESIGN)}::jsonb, ${"0".repeat(64)}, 1)`;
  }

  it("applies a write after the guard when the context is the job's, so the absence below is the guard's doing", async () => {
    const designId = nanoid();
    designIds.push(designId);

    await executorOf("a").queryOne(insertDesignAfterTheGuard("a", designId));

    const written = await sql()`select 1 from designs where id = ${designId}`;
    expect(written).toHaveLength(1);
  });

  it.each([
    ["no context, as when the set_config was dropped", null],
    ["another organization's context", "b"],
  ] as const)(
    "raises in Postgres on %s, maps it to the cause, and leaves no row from a write placed after the guard",
    async (_name, held) => {
      const designId = nanoid();
      designIds.push(designId);
      const executor = executorHoldingContextOf("a", held);

      const failure = await rejectionOf(
        executor.queryOne(insertDesignAfterTheGuard("a", designId)),
      );

      expect(jobFailureCauseOf(failure)).toBe("context-mismatch");
      const left = await sql()`select 1 from designs where id = ${designId}`;
      expect(left).toHaveLength(0);
    },
  );

  it("sends nothing more through an executor whose guard raised", async () => {
    const executor = executorHoldingContextOf("a", null);
    await rejectionOf(executor.queryOne((scope) => scope.sql`select 1`));
    const designId = nanoid();
    designIds.push(designId);

    const failure = await rejectionOf(
      executor.queryOne(insertDesignAfterTheGuard("a", designId)),
    );

    expect(jobFailureCauseOf(failure)).toBe("context-mismatch");
    const left = await sql()`select 1 from designs where id = ${designId}`;
    expect(left).toHaveLength(0);
  });
});
