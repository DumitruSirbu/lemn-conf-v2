import { nanoid } from "nanoid";
import { neon } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runMigrations } from "../src/migrate.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  KITCHEN_SUITE_TABLES,
  kitchenStoreOf,
  plantKitchen,
  plantThumbnail,
} from "./support/neon-account-kitchen-world.js";
import type {
  KitchenSuiteRows,
  PlantedKitchenSpec,
} from "./support/neon-account-kitchen-world.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file writes rows under ids only it makes, asserts no whole-table figure and needs the schema intact.
holdSharedTestSchemaLock();

const SUITE_NAME =
  "NeonAccountKitchenStore thumbnail delete (live test database)";
const SLUG_MARKER = "w4b-kitchen-thumbnail-live-";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * The client's delete of a kitchen removes its card thumbnail in the same statement, only for the design that statement
 * marked (ADR 0181 d9, W4a-6), against the test database. The store runs over the test database's **owner** credential;
 * the grant the application role needs for the delete is the privilege test's.
 *
 * Every kitchen carries a neighbour with a picture of its own, planted beside it, and every case ends by reading that
 * neighbour's row: a delete that named no design, or the wrong one, would take it too. Every row names an id this file
 * minted at random under one of two organizations it creates (ids from 3, never organization 2), and `afterAll` removes
 * those organizations' rows and then them (ADR 0151).
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  const sql = () => neon(liveTestDatabaseUrl);
  let rows: KitchenSuiteRows;
  const store = () => kitchenStoreOf(rows, rows.organizations.a);

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    rows = {
      connectionUrl: liveTestDatabaseUrl,
      organizations: await createTestOrganizations(
        liveTestDatabaseUrl,
        SLUG_MARKER,
      ),
    };
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await removeMarkedOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
      KITCHEN_SUITE_TABLES,
    );
  });

  /** A kitchen of organization A with a picture of its own, and the id it was planted under. */
  async function aKitchenWithAPicture(
    spec: PlantedKitchenSpec,
  ): Promise<string> {
    const id = await plantKitchen(rows, rows.organizations.a, spec);
    await plantThumbnail(rows, rows.organizations.a, id);
    return id;
  }

  async function hasAPicture(designId: string): Promise<boolean> {
    const found = await sql()`
      select 1 from design_thumbnails where design_id = ${designId}
    `;
    return found.length === 1;
  }

  async function isMarkedDeleted(designId: string): Promise<boolean> {
    const found = await sql()`
      select 1 from designs where id = ${designId} and deleted_by_client_at is not null
    `;
    return found.length === 1;
  }

  it("deletes the picture of the kitchen it marked, in that statement, and not its neighbour's", async () => {
    const accountId = nanoid();
    const kitchen = await aKitchenWithAPicture({ accountId });
    const neighbour = await aKitchenWithAPicture({ accountId });

    const outcome = await store().markDeleted({ accountId, designId: kitchen });

    expect(outcome).toEqual({ kind: "deleted" });
    expect(await isMarkedDeleted(kitchen)).toBe(true);
    expect(await hasAPicture(kitchen)).toBe(false);
    expect(await hasAPicture(neighbour)).toBe(true);
  });

  it("keeps the picture of a sent kitchen whose delete is refused", async () => {
    const accountId = nanoid();
    const sent = await aKitchenWithAPicture({ accountId, isSent: true });
    const neighbour = await aKitchenWithAPicture({ accountId });

    const outcome = await store().markDeleted({ accountId, designId: sent });

    expect(outcome).toEqual({ kind: "sent" });
    expect(await isMarkedDeleted(sent)).toBe(false);
    expect(await hasAPicture(sent)).toBe(true);
    expect(await hasAPicture(neighbour)).toBe(true);
  });

  it("keeps the picture of another account's kitchen, whose delete answers none", async () => {
    const owner = nanoid();
    const kitchen = await aKitchenWithAPicture({ accountId: owner });

    const outcome = await store().markDeleted({
      accountId: nanoid(),
      designId: kitchen,
    });

    expect(outcome).toEqual({ kind: "none" });
    expect(await hasAPicture(kitchen)).toBe(true);
  });

  it("keeps a picture that sits under a kitchen already deleted, because that delete marks nothing", async () => {
    const accountId = nanoid();
    const alreadyDeleted = await aKitchenWithAPicture({
      accountId,
      isDeleted: true,
    });

    const outcome = await store().markDeleted({
      accountId,
      designId: alreadyDeleted,
    });

    expect(outcome).toEqual({ kind: "none" });
    expect(await hasAPicture(alreadyDeleted)).toBe(true);
  });

  it("keeps the picture of a kitchen already hidden, whose delete answers none", async () => {
    const accountId = nanoid();
    const hidden = await aKitchenWithAPicture({
      accountId,
      isSent: true,
      isHidden: true,
    });

    const outcome = await store().markDeleted({ accountId, designId: hidden });

    expect(outcome).toEqual({ kind: "none" });
    expect(await hasAPicture(hidden)).toBe(true);
  });

  it("keeps the picture of a kitchen it hides", async () => {
    const accountId = nanoid();
    const sent = await aKitchenWithAPicture({ accountId, isSent: true });

    const outcome = await store().hide({ accountId, designId: sent });

    expect(outcome).toEqual({ kind: "hidden" });
    expect(await hasAPicture(sent)).toBe(true);
  });
});
