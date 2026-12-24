import { neon } from "@neondatabase/serverless";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { openJobScopedExecutor } from "../src/job-scoped-executor.js";
import { runMigrations } from "../src/migrate.js";
import { createNeonPresetRowSource } from "../src/preset-row-source.js";
import type { PresetRowSource } from "../src/preset-row-source.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { readAllPresetRows } from "./support/read-all-preset-rows.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file writes only presets under ids it mints for organizations it creates, asserts no whole-table figure and needs the schema intact.
holdSharedTestSchemaLock();

const SUITE_NAME =
  "the presets job's read path over the job executor (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * M18 W7 C1.4 [N], presets (slice B1). The job's export reads `presets` one page at a time through a row source built
 * over `openJobScopedExecutor`; this file walks exactly that read path against the test database, at a page size that
 * gives several pages and a short one, and compares each organization's walk with the owner's `count(id)` of its rows.
 * The owner count is the oracle (the job cannot read as owner) and is asserted greater than 0 before any comparison,
 * since a count read under no context is 0 and would equal an empty walk. **What this does not run:** `backupPresets`'
 * own counter and the cron route, which are `apps/web` code and which the web tests cover on fakes and at the job wire;
 * `apps/web` has no live harness (no schema lock, no census). A preset row carries its organization (M18 W7 B2), so the
 * walk is compared by the ids planted for each organization and by the stamp on every row. Every row names one of two
 * organizations this file creates (ids from 3, never organization 2); `afterAll` removes those and nothing else
 * (ADR 0151).
 */
const SLUG_MARKER = "w7-presets-job-counts-live-";
const PAGE_SIZE = 2;
const ROWS_OF_FIRST = 5;
const ROWS_OF_SECOND = 3;
const SCHEMA_VERSION = 1;
/** A preset id is exactly 21 characters of `[A-Za-z0-9_-]` (`0011`): 16 of prefix, 1 of organization, 4 of index. */
const ID_RANDOM_BYTES = 6;
const INDEX_DIGITS = 4;
const SHAPE = "linear";
const WALL_A_MM = 3200;
const HEIGHT_MM = 2600;
/** Any non-empty bytes pass the table's size check; the image's own checks are the application's. */
const THUMBNAIL_HEX = "89504e47";
const THUMBNAIL_TYPE = "image/png";

type Which = keyof TestOrganizationPair;

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let organizations: TestOrganizationPair;
  let idPrefix: string;
  const planted: Record<Which, string[]> = { a: [], b: [] };
  const sql = () => neon(liveTestDatabaseUrl);

  const jobSourceOf = (organization: Which): PresetRowSource =>
    createNeonPresetRowSource(
      openJobScopedExecutor(organizations[organization], liveTestDatabaseUrl),
    );

  async function plantRows(organization: Which, count: number): Promise<void> {
    for (let index = 0; index < count; index += 1) {
      const id = `${idPrefix}${organization}${String(index).padStart(INDEX_DIGITS, "0")}`;
      await sql()`
        insert into presets (id, organization_id, shape, wall_a_mm, height_mm, schema_version, design_document,
                             thumbnail, thumbnail_type)
        values (${id}, ${organizations[organization]}::bigint, ${SHAPE}, ${WALL_A_MM}, ${HEIGHT_MM}, ${SCHEMA_VERSION},
                '{}'::jsonb, decode(${THUMBNAIL_HEX}, 'hex'), ${THUMBNAIL_TYPE})
      `;
      planted[organization].push(id);
    }
  }

  /** The owner's count of an organization's rows: the oracle, read outside any job executor. */
  async function ownerCountOf(organization: Which): Promise<number> {
    const [row] = (await sql()`
      select count(id)::int as total from presets where organization_id = ${organizations[organization]}::bigint
    `) as { total: number }[];
    return row?.total ?? 0;
  }

  const walkOf = (source: PresetRowSource) =>
    readAllPresetRows(source, PAGE_SIZE);

  /** The walk the job's export makes, as the ids of the rows it answered. */
  const walkedIdsOf = async (source: PresetRowSource): Promise<string[]> =>
    (await walkOf(source)).map((row) => row.id);

  /**
   * The comparison of C1.4: the oracle is non-zero, and the walk holds exactly that many rows, every one of them an id
   * planted for the organization and stamped with that organization's id. Returns whether the walk matched, so a
   * sabotaged source can be shown to fail it.
   */
  async function walkMatchesOwner(
    organization: Which,
    source: PresetRowSource,
  ): Promise<boolean> {
    const owner = await ownerCountOf(organization);
    expect(owner).toBeGreaterThan(0);
    const rows = await walkOf(source);
    const isOwn = rows.every(
      (row) =>
        planted[organization].includes(row.id) &&
        row.organization_id === String(organizations[organization]),
    );
    return isOwn && rows.length === owner;
  }

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    organizations = await createTestOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
    );
    idPrefix = `w7pc${randomBytes(ID_RANDOM_BYTES).toString("hex")}`;
    await plantRows("a", ROWS_OF_FIRST);
    await plantRows("b", ROWS_OF_SECOND);
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await removeMarkedOrganizations(liveTestDatabaseUrl, SLUG_MARKER, [
      "presets",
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
      expect(await walkedIdsOf(jobSourceOf(organization))).toEqual(
        [...planted[organization]].sort(),
      );
    },
  );

  it("reads two organizations' jobs side by side, each its own count, whichever runs first", async () => {
    const [second, first] = await Promise.all([
      walkedIdsOf(jobSourceOf("b")),
      walkedIdsOf(jobSourceOf("a")),
    ]);

    expect(first).toEqual([...planted.a].sort());
    expect(second).toEqual([...planted.b].sort());
  });

  describe("the comparison turns red for a read path that is wrong", () => {
    it("drops the last page of a walk", async () => {
      const skipsLastPage = (organization: Which): PresetRowSource => {
        const honest = jobSourceOf(organization);
        return {
          async fetchPresetPage(query) {
            const page = await honest.fetchPresetPage(query);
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
      const firstPageOnly = (organization: Which): PresetRowSource => {
        const honest = jobSourceOf(organization);
        return {
          fetchPresetPage: (query) =>
            query.afterId === undefined
              ? honest.fetchPresetPage(query)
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
      update presets set organization_id = ${organizations.b}::bigint where id = ${movedId}
    `;
    planted.a.pop();
    planted.b.push(movedId);

    const after = { a: await ownerCountOf("a"), b: await ownerCountOf("b") };
    expect(after).toEqual({ a: before.a - 1, b: before.b + 1 });
    expect(await walkMatchesOwner("a", jobSourceOf("a"))).toBe(true);
    expect(await walkMatchesOwner("b", jobSourceOf("b"))).toBe(true);
    expect(await walkedIdsOf(jobSourceOf("b"))).toContain(movedId);
  });
});
