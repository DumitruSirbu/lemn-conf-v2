import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import { neon } from "@neondatabase/serverless";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createNeonDesignRowSource } from "../src/design-row-source.js";
import type { DesignRowSource } from "../src/design-row-source.js";
import { openJobScopedExecutor } from "../src/job-scoped-executor.js";
import { runMigrations } from "../src/migrate.js";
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
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file writes only designs under ids it mints for organizations it creates, asserts no whole-table figure and needs the schema intact.
holdSharedTestSchemaLock();

const SUITE_NAME =
  "the designs job's read path over the job executor (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * M18 W7 C1.4 [N], designs (slice A2). The job's export reads `designs` one page at a time through a row source built
 * over `openJobScopedExecutor`; this file walks exactly that read path against the test database, at a page size that
 * gives several pages and a short one, and compares each organization's walk with the owner's `count(*)` of its rows.
 * The owner count is the oracle (the job cannot read as owner) and is asserted greater than 0 before any comparison, since a
 * count read under no context is 0 and would equal an empty walk. **What this does not run:** `backupDesigns`' own
 * counter and the cron route, which are `apps/web` code and which the web tests cover on fakes and at the job wire;
 * `apps/web` has no live harness (no schema lock, no census). Every row names one of two organizations this file
 * creates (ids from 3, never organization 2); `afterAll` removes those and nothing else (ADR 0151).
 */
const SLUG_MARKER = "w7-designs-job-counts-live-";
const PAGE_SIZE = 2;
const ROWS_OF_FIRST = 5;
const ROWS_OF_SECOND = 3;
const SCHEMA_VERSION = 1;
const ID_RANDOM_BYTES = 6;

type Which = keyof TestOrganizationPair;

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let organizations: TestOrganizationPair;
  let idPrefix: string;
  const planted: Record<Which, string[]> = { a: [], b: [] };
  const sql = () => neon(liveTestDatabaseUrl);

  const jobSourceOf = (organization: Which): DesignRowSource =>
    createNeonDesignRowSource(
      openJobScopedExecutor(organizations[organization], liveTestDatabaseUrl),
    );

  async function plantRows(organization: Which, count: number): Promise<void> {
    for (let index = 0; index < count; index += 1) {
      const id = `${idPrefix}${organization}${String(index)}`;
      await sql()`
        insert into designs (organization_id, id, schema_version, document)
        values (${organizations[organization]}::bigint, ${id}, ${SCHEMA_VERSION}, ${KITCHEN_L_DESIGN})
      `;
      planted[organization].push(id);
    }
  }

  /** The owner's count of an organization's rows: the oracle, read outside any job executor. */
  async function ownerCountOf(organization: Which): Promise<number> {
    const [row] = (await sql()`
      select count(id)::int as total from designs where organization_id = ${organizations[organization]}::bigint
    `) as { total: number }[];
    return row?.total ?? 0;
  }

  /** The walk the job's export makes, as a list of the rows it answered. */
  const walkOf = (source: DesignRowSource) =>
    readAllDesignRows(source, PAGE_SIZE);

  /**
   * The comparison of C1.4: the oracle is non-zero, and the walk holds exactly that many rows, each stamped with the
   * organization it was read for. Returns whether the walk matched, so a sabotaged source can be shown to fail it.
   */
  async function walkMatchesOwner(
    organization: Which,
    source: DesignRowSource,
  ): Promise<boolean> {
    const owner = await ownerCountOf(organization);
    expect(owner).toBeGreaterThan(0);
    const rows = await walkOf(source);
    const isStamped = rows.every(
      (row) => row.organization_id === String(organizations[organization]),
    );
    return isStamped && rows.length === owner;
  }

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    organizations = await createTestOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
    );
    idPrefix = `w7jc${randomBytes(ID_RANDOM_BYTES).toString("hex")}`;
    await plantRows("a", ROWS_OF_FIRST);
    await plantRows("b", ROWS_OF_SECOND);
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await removeMarkedOrganizations(liveTestDatabaseUrl, SLUG_MARKER, [
      "designs",
    ]);
  });

  it("plants a non-zero number of rows for each organization, and a different one for each, which the owner reads back", async () => {
    expect(await ownerCountOf("a")).toBe(ROWS_OF_FIRST);
    expect(await ownerCountOf("b")).toBe(ROWS_OF_SECOND);
  });

  it.each(["a", "b"] as const)(
    "walks every one of organization %s's rows over its job executor, page by page, and no other organization's",
    async (organization) => {
      expect(
        await walkMatchesOwner(organization, jobSourceOf(organization)),
      ).toBe(true);
      const walked = (await walkOf(jobSourceOf(organization))).map(
        (row) => row.id,
      );
      expect(walked).toEqual([...planted[organization]].sort());
    },
  );

  it("reads two organizations' jobs side by side, each its own count, whichever runs first", async () => {
    const [second, first] = await Promise.all([
      walkOf(jobSourceOf("b")),
      walkOf(jobSourceOf("a")),
    ]);

    expect(first.map((row) => row.id)).toEqual([...planted.a].sort());
    expect(second.map((row) => row.id)).toEqual([...planted.b].sort());
  });

  describe("the comparison turns red for a read path that is wrong", () => {
    it("drops the last page of a walk", async () => {
      const skipsLastPage = (organization: Which): DesignRowSource => {
        const honest = jobSourceOf(organization);
        return {
          async fetchDesignPage(query) {
            const page = await honest.fetchDesignPage(query);
            return page.length < query.pageSize ? [] : page;
          },
        };
      };

      expect(await walkMatchesOwner("a", skipsLastPage("a"))).toBe(false);
    });

    it("reads the other organization's rows: a store wired to the wrong organization", async () => {
      expect(await walkMatchesOwner("a", jobSourceOf("b"))).toBe(false);
    });

    it("stops after the first page", async () => {
      const firstPageOnly = (organization: Which): DesignRowSource => {
        const honest = jobSourceOf(organization);
        return {
          fetchDesignPage: (query) =>
            query.afterId === undefined
              ? honest.fetchDesignPage(query)
              : Promise.resolve([]),
        };
      };

      expect(await walkMatchesOwner("a", firstPageOnly("a"))).toBe(false);
    });
  });

  it("changes both counts, and still equals each owner count, when one planted row moves from the first organization to the second", async () => {
    const movedId = planted.a.at(-1) ?? "";
    const before = { a: await ownerCountOf("a"), b: await ownerCountOf("b") };
    expect(movedId).not.toBe("");

    await sql()`
      update designs set organization_id = ${organizations.b}::bigint where id = ${movedId}
    `;
    planted.a.pop();
    planted.b.push(movedId);

    const after = { a: await ownerCountOf("a"), b: await ownerCountOf("b") };
    expect(after).toEqual({ a: before.a - 1, b: before.b + 1 });
    expect(await walkMatchesOwner("a", jobSourceOf("a"))).toBe(true);
    expect(await walkMatchesOwner("b", jobSourceOf("b"))).toBe(true);
    expect((await walkOf(jobSourceOf("b"))).map((row) => row.id)).toContain(
      movedId,
    );
  });
});
