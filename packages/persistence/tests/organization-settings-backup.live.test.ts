import type { Client } from "@neondatabase/serverless";
import { neon } from "@neondatabase/serverless";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { openJobScopedExecutor } from "../src/job-scoped-executor.js";
import { runMigrations } from "../src/migrate.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { openDatabaseSession } from "../src/open-database.js";
import { createNeonPriceDashboardRowSource } from "../src/price-dashboard-row-source.js";
import type { OrganizationSettingsBackupRow } from "../src/price-dashboard-row-source.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { filledRestoreStep } from "./support/qa-m23-w2-s8-restore-step.js";
import {
  createTestOrganizations,
  insertOrganization,
  randomSlugSuffix,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file writes settings rows of three organizations it creates (ids from 3) and only reads organization 2's.
holdSharedTestSchemaLock();

const SUITE_NAME =
  "the organization-settings backup read and the runbook's restore step (live test database)";
const SLUG_MARKER = "m23w2-backup-live-";
const LEMNARIA = parseOrganizationId(2);

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * W2-7 against the test database (M23 W2, the plan's section 10 and I's item 9): the price-dashboard backup's seventh
 * table, read through a row source over the **job executor** as the nightly job reads it, and the restore step of
 * `docs/runbooks/design-db-restore.md` run as written, as the owner, on the row the backup recorded.
 *
 * Two organizations hold a row of their own and each backup holds only its own; a third has none and its backup fails
 * naming the table, which is what makes a database without `0057`'s seed fail the night's export instead of skipping a
 * table. The restore arm fills the runbook's block exactly as an operator does (the organization id once, the
 * record's line as base64, once) and sends it as one script. A script that leaves a transaction open is rolled back by
 * this file, as the runbook's last line says to do for anything but `UPDATE 1`.
 *
 * This proves the step on a database, not a restore from a file the nightly job wrote: the runbook still owes that drill.
 */
interface PlantedRow {
  readonly locales: readonly string[];
  readonly defaultLocale: string;
  readonly displayName: string;
  readonly notificationAddress: string | null;
  readonly flags: readonly [boolean, boolean, boolean];
}

const ROW_OF_A: PlantedRow = {
  locales: ["ro", "ru"],
  defaultLocale: "ro",
  displayName: "Backup A",
  notificationAddress: "a-orders@acme.example",
  flags: [false, true, false],
};

const ROW_OF_B: PlantedRow = {
  locales: ["ru"],
  defaultLocale: "ru",
  displayName: "Backup B",
  notificationAddress: null,
  flags: [true, false, true],
};

const CHANGED_ROW: PlantedRow = {
  locales: ["ru"],
  defaultLocale: "ru",
  displayName: "Changed after the backup",
  notificationAddress: "someone-else@acme.example",
  flags: [true, true, true],
};

interface ScriptResult {
  readonly command: string;
  readonly rowCount: number | null;
}

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let organizations: TestOrganizationPair;
  let withoutRow: OrganizationId;

  const backupOf = (organization: OrganizationId) =>
    createNeonPriceDashboardRowSource(
      openJobScopedExecutor(organization, liveTestDatabaseUrl),
    ).fetchOrganizationSettings();

  /** The owner's write of one row, in the organization's context, replacing any row there is. */
  async function plantRow(
    organization: OrganizationId,
    row: PlantedRow,
  ): Promise<void> {
    await neon(liveTestDatabaseUrl).transaction((transaction) => [
      transaction.query("select set_config('app.org_id', $1::text, true)", [
        String(organization),
      ]),
      transaction.query(
        "delete from organization_settings where organization_id = $1::bigint",
        [organization],
      ),
      transaction.query(
        `insert into organization_settings (organization_id, locales, default_locale, display_name,
           notification_address, uses_deployment_notification_address, uses_deployment_shop_phone, uses_deployment_origin)
         values ($1::bigint, $2::text[], $3, $4, $5, $6, $7, $8)`,
        [
          organization,
          [...row.locales],
          row.defaultLocale,
          row.displayName,
          row.notificationAddress,
          ...row.flags,
        ],
      ),
    ]);
  }

  async function removeRowOf(organization: OrganizationId): Promise<void> {
    await neon(liveTestDatabaseUrl).transaction((transaction) => [
      transaction.query("select set_config('app.org_id', $1::text, true)", [
        String(organization),
      ]),
      transaction.query(
        "delete from organization_settings where organization_id = $1::bigint",
        [organization],
      ),
    ]);
  }

  /** The record as the export writes it: one line, the table's name and the row the source answered. */
  const recordLineOf = (row: OrganizationSettingsBackupRow): string =>
    JSON.stringify({ table: "organization_settings", row });

  /**
   * The runbook's block, filled and sent as one script by the owner on its own session. The session is left in the
   * state the script left it, read by `afterScript`, and rolled back, whatever it holds: nothing the script wrote stays.
   */
  async function runningTheStep<Result>(
    line: string,
    organization: OrganizationId,
    afterScript: (
      client: Client,
      updates: readonly ScriptResult[],
    ) => Promise<Result>,
  ): Promise<Result> {
    const client = openDatabaseSession(
      liveTestDatabaseUrl,
      "TEST_DATABASE_URL",
    );
    client.on("error", () => undefined);
    await client.connect();
    try {
      const reply: unknown = await client.query(
        filledRestoreStep(line, organization),
      );
      const results = (
        Array.isArray(reply) ? reply : [reply]
      ) as ScriptResult[];
      return await afterScript(
        client,
        results.filter((result) => result.command === "UPDATE"),
      );
    } finally {
      await client.query("rollback").catch(() => undefined);
      await client.end().catch(() => undefined);
    }
  }

  async function rowOf(client: Client, organization: OrganizationId) {
    const { rows } = await client.query<{
      locales: string[];
      default_locale: string;
      display_name: string;
      notification_address: string | null;
      uses_deployment_notification_address: boolean;
      uses_deployment_shop_phone: boolean;
      uses_deployment_origin: boolean;
    }>(
      `select locales, default_locale, display_name, notification_address, uses_deployment_notification_address,
         uses_deployment_shop_phone, uses_deployment_origin
       from organization_settings where organization_id = ${String(organization)}`,
    );
    return rows;
  }

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    organizations = await createTestOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
    );
    withoutRow = await insertOrganization(
      liveTestDatabaseUrl,
      `${SLUG_MARKER}${randomSlugSuffix()}-c`,
    );
  });

  // Every test starts from the two rows it names and from no row for the third: a test that planted a changed row for
  // one organization must not decide what the next test's record or target holds.
  beforeEach(async () => {
    await plantRow(organizations.a, ROW_OF_A);
    await plantRow(organizations.b, ROW_OF_B);
    await removeRowOf(withoutRow);
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await removeMarkedOrganizations(liveTestDatabaseUrl, SLUG_MARKER);
  });

  describe("the backup read", () => {
    it("answers each organization its own row, every column, with the organization stamped on it", async () => {
      expect(await backupOf(organizations.a)).toEqual({
        organization_id: String(organizations.a),
        locales: ["ro", "ru"],
        default_locale: "ro",
        display_name: "Backup A",
        notification_address: "a-orders@acme.example",
        uses_deployment_notification_address: false,
        uses_deployment_shop_phone: true,
        uses_deployment_origin: false,
      });
      expect(await backupOf(organizations.b)).toEqual({
        organization_id: String(organizations.b),
        locales: ["ru"],
        default_locale: "ru",
        display_name: "Backup B",
        notification_address: null,
        uses_deployment_notification_address: true,
        uses_deployment_shop_phone: false,
        uses_deployment_origin: true,
      });
    });

    it("holds Lemnaria's row as 0057 seeded it, with the display name exactly Lemnaria, and no row of another organization", async () => {
      const row = await backupOf(LEMNARIA);

      expect(row.organization_id).toBe("2");
      expect(row.display_name).toBe("Lemnaria");
    });

    it("fails an organization that has no row, naming the table, and not the one beside it", async () => {
      await expect(backupOf(withoutRow)).rejects.toThrow(
        /organization_settings found 0 rows, expected exactly one/,
      );

      expect((await backupOf(organizations.a)).display_name).toBe("Backup A");
    });
  });

  describe("the restore step of design-db-restore.md, run as written as the owner", () => {
    it("puts a changed row back to the row the backup recorded, in one update, and reads it back equal", async () => {
      const recorded = await backupOf(organizations.a);
      await plantRow(organizations.a, CHANGED_ROW);

      await runningTheStep(
        recordLineOf(recorded),
        organizations.a,
        async (client, updates) => {
          expect(updates.map(({ rowCount }) => rowCount)).toEqual([1]);
          expect(await rowOf(client, organizations.a)).toEqual([
            {
              locales: recorded.locales,
              default_locale: recorded.default_locale,
              display_name: recorded.display_name,
              notification_address: recorded.notification_address,
              uses_deployment_notification_address:
                recorded.uses_deployment_notification_address,
              uses_deployment_shop_phone: recorded.uses_deployment_shop_phone,
              uses_deployment_origin: recorded.uses_deployment_origin,
            },
          ]);
        },
      );
    });

    it("restores a recorded null address as a cleared one", async () => {
      const recorded = await backupOf(organizations.b);
      await plantRow(organizations.b, {
        ...CHANGED_ROW,
        notificationAddress: "to-be-cleared@acme.example",
      });

      await runningTheStep(
        recordLineOf(recorded),
        organizations.b,
        async (client, updates) => {
          expect(updates.map(({ rowCount }) => rowCount)).toEqual([1]);
          expect(
            (await rowOf(client, organizations.b))[0]?.notification_address,
          ).toBeNull();
        },
      );
    });

    it("writes nothing when the record is another organization's: zero rows, and the target is as it was", async () => {
      const recordOfB = await backupOf(organizations.b);
      await plantRow(organizations.a, CHANGED_ROW);

      await runningTheStep(
        recordLineOf(recordOfB),
        organizations.a,
        async (client, updates) => {
          expect(updates.map(({ rowCount }) => rowCount)).toEqual([0]);
          expect((await rowOf(client, organizations.a))[0]?.display_name).toBe(
            CHANGED_ROW.displayName,
          );
        },
      );
    });

    it("writes nothing for another table's line, and for a record with no notification_address, so a missing key cannot clear the address", async () => {
      const recorded = await backupOf(organizations.a);
      await plantRow(organizations.a, CHANGED_ROW);
      const withoutAddress = Object.fromEntries(
        Object.entries(recorded).filter(
          ([key]) => key !== "notification_address",
        ),
      );
      const otherTable = JSON.stringify({
        table: "kitchen_defaults",
        row: recorded,
      });
      const wholeButAddress = JSON.stringify({
        table: "organization_settings",
        row: withoutAddress,
      });

      for (const line of [otherTable, wholeButAddress]) {
        await runningTheStep(line, organizations.a, async (client, updates) => {
          expect(updates.map(({ rowCount }) => rowCount)).toEqual([0]);
          expect(
            (await rowOf(client, organizations.a))[0]?.notification_address,
          ).toBe(CHANGED_ROW.notificationAddress);
        });
      }
    });

    it("stops with an error, and writes nothing, when the context line is left out: the where clause reads the context", async () => {
      const recorded = await backupOf(organizations.a);
      await plantRow(organizations.a, CHANGED_ROW);
      const withoutContext = filledRestoreStep(
        recordLineOf(recorded),
        organizations.a,
      ).replace(/select set_config\([^;]*;/, "");
      const client = openDatabaseSession(
        liveTestDatabaseUrl,
        "TEST_DATABASE_URL",
      );
      client.on("error", () => undefined);
      await client.connect();

      try {
        expect(withoutContext).not.toContain("set_config");
        await expect(client.query(withoutContext)).rejects.toThrow();
      } finally {
        await client.query("rollback").catch(() => undefined);
        await client.end().catch(() => undefined);
      }

      expect((await backupOf(organizations.a)).display_name).toBe(
        CHANGED_ROW.displayName,
      );
    });

    it("writes nothing to an organization that has no row: the step updates and never inserts", async () => {
      const recorded = await backupOf(organizations.a);

      await runningTheStep(
        recordLineOf({ ...recorded, organization_id: String(withoutRow) }),
        withoutRow,
        async (client, updates) => {
          expect(updates.map(({ rowCount }) => rowCount)).toEqual([0]);
          expect(await rowOf(client, withoutRow)).toEqual([]);
        },
      );
    });
  });
});
