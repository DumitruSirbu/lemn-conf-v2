import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { runMigrations } from "../src/migrate.js";
import { createNeonPresetRowSource } from "../src/preset-row-source.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import { forcedEventId } from "./support/forced-event-id.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  clearPresetSuiteRows,
  newNeonPresetWorld,
  presetsLeftOver,
  removePresetSuiteRows,
} from "./support/neon-preset-world.js";
import type { PresetSuiteRows } from "./support/neon-preset-world.js";
import { describePresetLibraryContract } from "./support/preset-library-contract.js";
import type { PresetWorld } from "./support/preset-library-contract.js";
import { createTestOrganizations } from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file writes presets under two organizations it creates (ids from 3), at no position, removes them by
// organization and asserts no whole-table figure.
holdSharedTestSchemaLock();

vi.mock("nanoid", async (importOriginal) =>
  (await import("./support/forced-event-id.js")).passingThrough(
    await importOriginal<typeof import("nanoid")>(),
  ),
);

const SUITE_NAME =
  "NeonPresetRepository, two organizations (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * M18 W6b-1 (public reads and the backup walk), W6b-4 (`record`) and W6b-6 on the test database, over the **owner**
 * credential: the privilege test reads what the application role is granted. Every row names one of two organizations
 * this file creates (ids from 3, never organization 2). Each case removes what it planted, and `afterAll` asserts none is
 * left before the organizations go: a row naming a removed organization would fail `0051`'s foreign key. Planted
 * presets take no `sort_position`, so no still-global key is touched.
 */
const SLUG_MARKER = "w6b-presets-live-";
const TEST_TIMEOUT_MS = 120_000;
const BACKUP_PAGE_SIZE = 2;

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let rows: PresetSuiteRows;
  const newWorld = (): Promise<PresetWorld> =>
    Promise.resolve(newNeonPresetWorld(rows, rows.organizations.a));

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    await removePresetSuiteRows(liveTestDatabaseUrl, SLUG_MARKER);
    rows = {
      connectionUrl: liveTestDatabaseUrl,
      organizations: await createTestOrganizations(
        liveTestDatabaseUrl,
        SLUG_MARKER,
      ),
    };
  }, TEST_TIMEOUT_MS);

  afterEach(async () => {
    forcedEventId.next = undefined;
    await clearPresetSuiteRows(rows);
  }, TEST_TIMEOUT_MS);

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    const leftOver = await presetsLeftOver(rows);
    await removePresetSuiteRows(rows.connectionUrl, SLUG_MARKER);
    expect(leftOver).toBe(0);
  }, TEST_TIMEOUT_MS);

  describePresetLibraryContract("NeonPresetRepository", newWorld, {
    timeoutMs: TEST_TIMEOUT_MS,
  });

  describe("the nightly backup's walk", () => {
    async function idsWalkedFor(world: PresetWorld): Promise<string[]> {
      const source = createNeonPresetRowSource(
        openScopedExecutor(world.organizationId, liveTestDatabaseUrl),
      );
      const walked: string[] = [];
      for (let afterId: string | undefined; ; ) {
        const page = await source.fetchPresetPage(
          afterId === undefined
            ? { pageSize: BACKUP_PAGE_SIZE }
            : { afterId, pageSize: BACKUP_PAGE_SIZE },
        );
        walked.push(...page.map((row) => row.id));
        const last = page.at(-1);
        if (last === undefined || page.length < BACKUP_PAGE_SIZE) return walked;
        afterId = last.id;
      }
    }

    it(
      "exports its own organization's rows, hidden ones included, and none of the other organization's",
      async () => {
        const worldA = await newWorld();
        const worldB = worldA.rival();
        const ownIds = await worldA.plant(3, { hidden: 1 });
        const rivalIds = await worldB.plant(5);
        expect(ownIds).toHaveLength(3);
        expect(rivalIds).toHaveLength(5);

        const walkedByA = await idsWalkedFor(worldA);
        const walkedByB = await idsWalkedFor(worldB);

        expect(walkedByA).toEqual([...ownIds].sort());
        expect(walkedByB).toEqual([...rivalIds].sort());
      },
      TEST_TIMEOUT_MS,
    );
  });
});
