import { neon } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runMigrations } from "../src/migrate.js";
import { NeonOrganizationSettingsStore } from "../src/neon-organization-settings-store.js";
import { OrganizationSettingsStoreError } from "../src/organization-settings.js";
import type { OrganizationSettings } from "../src/organization-settings.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  LEMNARIA_STYLE_SETTINGS,
  describeOrganizationSettingsStoreContract,
} from "./support/organization-settings-store-contract.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  createTestOrganizations,
  insertOrganization,
  randomSlugSuffix,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file writes settings rows of three organizations it creates (ids from 3) and reads the two seeded rows of
// organizations 1 and 2 without writing them. It asserts on those five and never on a whole-table figure.
holdSharedTestSchemaLock();

const SUITE_NAME = "NeonOrganizationSettingsStore (live test database)";
const SLUG_MARKER = "m23w2-settings-live-";
const PLATFORM_ORGANIZATION = parseOrganizationId(1);
const LEMNARIA = parseOrganizationId(2);

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * `NeonOrganizationSettingsStore` against the test database, with the contract the fake and the modelled table also pass
 * (F-1: one organization's row and no other, a typed refusal and never a `null`), and what only a database shows: the
 * rows `0057` seeded, a row the table accepts and the store refuses (a language named twice), and a row of two letters
 * the platform does not serve, which the store reads and the reader filters. The store runs over the test database's
 * **owner** credential; what the application role may do is `application-role-privileges.test.ts`'s and the
 * `rls-*.application-role` files'.
 *
 * Every row is planted by the owner in the organization's own context, so the file passes whether or not the owner
 * bypasses row security. `afterAll` removes the three organizations and their rows by the marker (ADR 0151).
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let organizations: TestOrganizationPair;
  let withoutRow: OrganizationId;

  const storeOf = (organization: OrganizationId) =>
    new NeonOrganizationSettingsStore(
      openScopedExecutor(organization, liveTestDatabaseUrl),
    );

  /** The owner's write of one row, in the organization's context, replacing any row a case before left. */
  async function plantRow(
    organization: OrganizationId,
    settings: {
      readonly locales: readonly string[];
      readonly defaultLocale: string;
      readonly displayName: string;
      readonly notificationAddress: string | null;
      readonly usesDeploymentNotificationAddress: boolean;
      readonly usesDeploymentShopPhone: boolean;
      readonly usesDeploymentOrigin: boolean;
    },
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
          [...settings.locales],
          settings.defaultLocale,
          settings.displayName,
          settings.notificationAddress,
          settings.usesDeploymentNotificationAddress,
          settings.usesDeploymentShopPhone,
          settings.usesDeploymentOrigin,
        ],
      ),
    ]);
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

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await removeMarkedOrganizations(liveTestDatabaseUrl, SLUG_MARKER);
  });

  describeOrganizationSettingsStoreContract({
    // Read when a case runs, not when the file is collected: the organizations are made in `beforeAll`.
    organizations: {
      get a() {
        return organizations.a;
      },
      get b() {
        return organizations.b;
      },
      get withoutRow() {
        return withoutRow;
      },
    },
    createWorld: () => ({
      storeOf,
      plant: plantRow,
    }),
  });

  describe("the rows 0057 seeded, read as the store reads them", () => {
    it("gives Lemnaria both languages, Romanian by default, the display name exactly Lemnaria and all three deployment flags", async () => {
      const settings = await storeOf(LEMNARIA).read();

      expect(settings).toMatchObject({
        locales: LEMNARIA_STYLE_SETTINGS.locales,
        defaultLocale: LEMNARIA_STYLE_SETTINGS.defaultLocale,
        displayName: "Lemnaria",
        usesDeploymentNotificationAddress: true,
        usesDeploymentShopPhone: true,
        usesDeploymentOrigin: true,
      });
    });

    it("gives the platform organization its own name and none of the deployment's flags, and not Lemnaria's row", async () => {
      const settings = await storeOf(PLATFORM_ORGANIZATION).read();

      expect(settings).toMatchObject({
        displayName: "Consumer platform",
        usesDeploymentNotificationAddress: false,
        usesDeploymentShopPhone: false,
        usesDeploymentOrigin: false,
      });
      expect(settings.displayName).not.toBe(
        (await storeOf(LEMNARIA).read()).displayName,
      );
    });
  });

  describe("a row the table accepts and the store cannot read", () => {
    const BASE: OrganizationSettings = {
      locales: ["ro", "ru"],
      defaultLocale: "ro",
      displayName: "Duplicates",
      notificationAddress: null,
      usesDeploymentNotificationAddress: false,
      usesDeploymentShopPhone: false,
      usesDeploymentOrigin: false,
    };

    it("is a language named twice: the table stores it and the store answers unreadable, with no cause, and the organization beside it still reads", async () => {
      await plantRow(organizations.a, { ...BASE, locales: ["ro", "ro"] });
      await plantRow(organizations.b, { ...BASE, displayName: "Beside" });

      const refusal = await rejectionOf(storeOf(organizations.a).read());

      expect(refusal).toBeInstanceOf(OrganizationSettingsStoreError);
      expect((refusal as OrganizationSettingsStoreError).failure).toBe(
        "unreadable",
      );
      expect((await storeOf(organizations.b).read()).displayName).toBe(
        "Beside",
      );
    });

    it("is read as it is stored when it holds two letters the platform does not serve: that filter is the reader's", async () => {
      await plantRow(organizations.a, {
        ...BASE,
        locales: ["ro", "xx"],
        defaultLocale: "xx",
      });

      expect(await storeOf(organizations.a).read()).toMatchObject({
        locales: ["ro", "xx"],
        defaultLocale: "xx",
      });
    });

    it("keeps the order of the languages as the row states them, and answers a notification address and the flags as stored", async () => {
      await plantRow(organizations.a, {
        ...BASE,
        locales: ["ru", "ro"],
        defaultLocale: "ru",
        notificationAddress: "orders@acme.example",
        usesDeploymentShopPhone: true,
      });

      expect(await storeOf(organizations.a).read()).toEqual({
        locales: ["ru", "ro"],
        defaultLocale: "ru",
        displayName: "Duplicates",
        notificationAddress: "orders@acme.example",
        usesDeploymentNotificationAddress: false,
        usesDeploymentShopPhone: true,
        usesDeploymentOrigin: false,
      });
    });
  });
});
