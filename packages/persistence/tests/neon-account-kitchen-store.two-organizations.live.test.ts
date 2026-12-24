import { nanoid } from "nanoid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runMigrations } from "../src/migrate.js";
import type { OrganizationId } from "../src/organization-directory.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  KITCHEN_SUITE_TABLES,
  kitchenStoreOf,
  plantKitchen,
  plantNote,
  plantShareLink,
  plantThumbnail,
  sentMarkStoreOf,
  snapshotOfOrganization,
  storedKitchen,
} from "./support/neon-account-kitchen-world.js";
import type { KitchenSuiteRows } from "./support/neon-account-kitchen-world.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file writes rows under ids only it makes, asserts no whole-table figure and needs the schema intact.
holdSharedTestSchemaLock();

const SUITE_NAME =
  "NeonAccountKitchenStore and NeonSentMarkStore across two organizations (live test database)";
const SLUG_MARKER = "w4b-kitchen-two-orgs-live-";
const FOREIGN_KEY_VIOLATION = "23503";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * The two-organization contract of the account kitchens (M18 W4b-6), against the test database, as the owner and with no
 * policy: only the statements' own `organization_id` keeps organization B out of organization A's answers.
 *
 * Organization B is planted first, in every table the stores touch: kitchens (sent, draft, hidden), an active share link,
 * a card thumbnail and a note. Each case then hands A's store B's real identifiers (B's account id and B's design ids)
 * and asserts three things: A's ordinary answer, B's rows byte-identical to a snapshot read before (as `to_jsonb` of every
 * column, after a non-zero count), and, for what A writes, that the row carries A's id. No row of B reuses a key A holds:
 * ids, token hashes and account ids are global keys, so each is minted afresh.
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let rows: KitchenSuiteRows;
  const organizationA = () => rows.organizations.a;
  const organizationB = () => rows.organizations.b;
  const storeOfA = () => kitchenStoreOf(rows, organizationA());
  const storeOfB = () => kitchenStoreOf(rows, organizationB());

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

  interface PlantedOrganization {
    readonly accountId: string;
    readonly sent: string;
    readonly draft: string;
    readonly hidden: string;
    readonly shareToken: string;
  }

  /** One organization's kitchens of one account, each sent or draft kitchen with its picture, and the sent one linked. */
  async function plantOrganization(
    organizationId: OrganizationId,
  ): Promise<PlantedOrganization> {
    const accountId = nanoid();
    const sent = await plantKitchen(rows, organizationId, {
      accountId,
      isSent: true,
      name: "sent",
    });
    const draft = await plantKitchen(rows, organizationId, {
      accountId,
      name: "draft",
    });
    const hidden = await plantKitchen(rows, organizationId, {
      accountId,
      isSent: true,
      isHidden: true,
    });
    await plantThumbnail(rows, organizationId, sent);
    await plantThumbnail(rows, organizationId, draft);
    await plantNote(rows, organizationId, sent);
    const shareToken = await plantShareLink(rows, organizationId, sent);
    return { accountId, sent, draft, hidden, shareToken };
  }

  function hasField(row: unknown, field: string, value: string): boolean {
    return (row as Record<string, unknown>)[field] === value;
  }

  /** B's snapshot, after proof that it holds a row of each kind: a read-back of nothing proves nothing. */
  async function nonEmptySnapshotOfB() {
    const snapshot = await snapshotOfOrganization(rows, organizationB());
    expect(snapshot.designs.length).toBeGreaterThanOrEqual(3);
    expect(snapshot.shareLinks.length).toBeGreaterThanOrEqual(1);
    expect(snapshot.thumbnails.length).toBeGreaterThanOrEqual(2);
    return snapshot;
  }

  it("lists, counts, measures and exports only its own organization's kitchens, and answers B's account id with none", async () => {
    const a = await plantOrganization(organizationA());
    const b = await plantOrganization(organizationB());
    const before = await nonEmptySnapshotOfB();

    const ownPage = await storeOfA().listPage({
      accountId: a.accountId,
      limit: 10,
    });
    const foreignPage = await storeOfA().listPage({
      accountId: b.accountId,
      limit: 10,
    });

    expect(ownPage.kitchens.map(({ id }) => id).sort()).toEqual(
      [a.sent, a.draft].sort(),
    );
    expect(ownPage.total).toBe(2);
    expect(foreignPage).toEqual({
      kitchens: [],
      nextCursor: null,
      total: 0,
      skippedCount: 0,
    });
    expect(await storeOfA().countListed(b.accountId)).toBe(0);
    expect(await storeOfA().measureExport(b.accountId)).toEqual({
      kind: "within-bound",
    });
    expect(await storeOfA().exportAll(b.accountId)).toEqual({
      kind: "exported",
      kitchens: [],
    });
    expect(await storeOfA().exportNotes(b.accountId, [b.sent])).toEqual(
      new Map(),
    );
    expect(await storeOfB().countListed(b.accountId)).toBe(2);
    expect(await snapshotOfOrganization(rows, organizationB())).toEqual(before);
  });

  it("hides A's sent kitchen and revokes A's link, leaving B's designs, share links and thumbnails byte-identical", async () => {
    const a = await plantOrganization(organizationA());
    await plantOrganization(organizationB());
    const before = await nonEmptySnapshotOfB();

    const outcome = await storeOfA().hide({
      accountId: a.accountId,
      designId: a.sent,
    });

    expect(outcome).toEqual({ kind: "hidden" });
    const own = await snapshotOfOrganization(rows, organizationA());
    expect(
      own.shareLinks.filter((link) =>
        hasField(link, "token_hash", a.shareToken),
      ),
    ).toEqual([
      expect.objectContaining({ revoked_at: expect.any(String) as unknown }),
    ]);
    expect(
      own.thumbnails.filter((picture) =>
        [a.sent, a.draft].some((id) => hasField(picture, "design_id", id)),
      ),
    ).toHaveLength(2);
    expect(await snapshotOfOrganization(rows, organizationB())).toEqual(before);
  });

  it("deletes A's draft with its thumbnail, leaving B's designs, share links and thumbnails byte-identical", async () => {
    const a = await plantOrganization(organizationA());
    await plantOrganization(organizationB());
    const before = await nonEmptySnapshotOfB();

    const outcome = await storeOfA().markDeleted({
      accountId: a.accountId,
      designId: a.draft,
    });

    expect(outcome).toEqual({ kind: "deleted" });
    const own = await snapshotOfOrganization(rows, organizationA());
    expect(
      own.thumbnails.filter((picture) =>
        [a.sent, a.draft].some((id) => hasField(picture, "design_id", id)),
      ),
    ).toEqual([expect.objectContaining({ design_id: a.sent })]);
    expect(await snapshotOfOrganization(rows, organizationB())).toEqual(before);
  });

  // Since 0051 `design_share_links` and `design_thumbnails` reference the design by `(organization_id, design_id)`, so B
  // can no longer hold a row that names A's kitchen (D12). The plant is refused by the database, and what these cases
  // keep is that A's mark then moves nothing of B's. A write of A's that reached a row of B's by the design id alone
  // can no longer be shown live: the statements' own `organization_id` is pinned by their text.
  it("refuses a share link of B that names A's kitchen (23503), and hiding A's kitchen then leaves B's rows byte-identical", async () => {
    const accountId = nanoid();
    const sent = await plantKitchen(rows, organizationA(), {
      accountId,
      isSent: true,
    });
    await plantOrganization(organizationB());
    const before = await nonEmptySnapshotOfB();

    const refusal = await rejectionOf(
      plantShareLink(rows, organizationB(), sent),
    );
    const outcome = await storeOfA().hide({ accountId, designId: sent });

    expect(refusal).toMatchObject({
      code: FOREIGN_KEY_VIOLATION,
      constraint: "design_share_links_organization_design_fkey",
    });
    expect(outcome).toEqual({ kind: "hidden" });
    const after = await snapshotOfOrganization(rows, organizationB());
    expect(after).toEqual(before);
    expect(
      after.shareLinks.filter((link) => hasField(link, "design_id", sent)),
    ).toEqual([]);
  });

  it("refuses a thumbnail of B that names A's kitchen (23503), and deleting A's draft then leaves B's rows byte-identical", async () => {
    const accountId = nanoid();
    const draft = await plantKitchen(rows, organizationA(), { accountId });
    await plantOrganization(organizationB());
    const before = await nonEmptySnapshotOfB();

    const refusal = await rejectionOf(
      plantThumbnail(rows, organizationB(), draft),
    );
    const outcome = await storeOfA().markDeleted({
      accountId,
      designId: draft,
    });

    expect(refusal).toMatchObject({
      code: FOREIGN_KEY_VIOLATION,
      constraint: "design_thumbnails_organization_design_fkey",
    });
    expect(outcome).toEqual({ kind: "deleted" });
    const after = await snapshotOfOrganization(rows, organizationB());
    expect(after).toEqual(before);
    expect(
      after.thumbnails.filter((picture) =>
        hasField(picture, "design_id", draft),
      ),
    ).toEqual([]);
  });

  it("answers none to B's design id on every write, under B's account id and under A's own, leaving B byte-identical", async () => {
    const a = await plantOrganization(organizationA());
    const b = await plantOrganization(organizationB());
    const before = await nonEmptySnapshotOfB();
    const stranger = storeOfA();
    const answers = [];

    for (const accountId of [b.accountId, a.accountId]) {
      answers.push(
        await stranger.hide({ accountId, designId: b.sent }),
        await stranger.markDeleted({ accountId, designId: b.draft }),
        await stranger.rename({ accountId, designId: b.draft, name: "Taken" }),
        await stranger.duplicate({
          accountId,
          designId: b.draft,
          name: "Copy",
        }),
      );
    }

    expect(answers).toEqual(Array(8).fill({ kind: "none" }));
    expect(await snapshotOfOrganization(rows, organizationB())).toEqual(before);
  });

  it("writes what A renames and duplicates under A's id, and leaves B's rows alone", async () => {
    const a = await plantOrganization(organizationA());
    await plantOrganization(organizationB());
    const before = await nonEmptySnapshotOfB();

    const renamed = await storeOfA().rename({
      accountId: a.accountId,
      designId: a.draft,
      name: "Renamed",
    });
    const duplicated = await storeOfA().duplicate({
      accountId: a.accountId,
      designId: a.sent,
      name: "Copy",
    });

    expect(renamed).toEqual({ kind: "renamed" });
    expect(duplicated.kind).toBe("duplicated");
    if (duplicated.kind !== "duplicated") return;
    const copy = await storedKitchen(rows, duplicated.id);
    expect(copy).toMatchObject({
      organization_id: Number(organizationA()),
      account_id: a.accountId,
      name: "Copy",
    });
    expect(await storedKitchen(rows, a.draft)).toMatchObject({
      organization_id: Number(organizationA()),
      name: "Renamed",
    });
    expect(await snapshotOfOrganization(rows, organizationB())).toEqual(before);
  });

  it("marks A's draft sent and not B's, whose id A hands it", async () => {
    const a = await plantOrganization(organizationA());
    const b = await plantOrganization(organizationB());
    const before = await nonEmptySnapshotOfB();

    await sentMarkStoreOf(rows, organizationA()).markSent(b.draft);
    expect(await snapshotOfOrganization(rows, organizationB())).toEqual(before);

    await sentMarkStoreOf(rows, organizationA()).markSent(a.draft);
    expect(await storedKitchen(rows, a.draft)).toMatchObject({
      organization_id: Number(organizationA()),
      sent_at: expect.any(String) as unknown,
    });
    expect(await snapshotOfOrganization(rows, organizationB())).toEqual(before);
  });
});
