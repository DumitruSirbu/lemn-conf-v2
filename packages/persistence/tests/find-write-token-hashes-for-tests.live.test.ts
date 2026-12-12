import { randomBytes } from "node:crypto";

import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { deleteDesignsForTests } from "../src/delete-designs-for-tests.js";
import { findWriteTokenHashesForTests } from "../src/find-write-token-hashes-for-tests.js";
import { runMigrations } from "../src/migrate.js";
import { NeonConfigurationRepository } from "../src/neon-configuration-repository.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file mints designs under hashes of its own and needs the schema intact while it does.
holdSharedTestSchemaLock();

const SUITE_NAME = "findWriteTokenHashesForTests (live test database)";
if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

const SLUG_MARKER = "w4a-find-hashes-";
const ORGANIZATION_TABLES = [
  "design_share_links",
  "design_thumbnails",
  "contact_submission_views",
  "designs",
] as const;

const mintedIds: string[] = [];

function newHash(): string {
  return randomBytes(32).toString("hex");
}

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let organization: OrganizationId;
  let anotherOrganization: OrganizationId;
  const repositoryOf = (of: OrganizationId) =>
    new NeonConfigurationRepository(
      openScopedExecutor(of, liveTestDatabaseUrl),
    );
  const repository = () => repositoryOf(organization);

  async function mintUnder(
    writeTokenHash: string,
    of: OrganizationId = organization,
  ): Promise<string> {
    const minted = await repositoryOf(of).mint({
      design: KITCHEN_L_DESIGN,
      writeTokenHash,
      visitor: { kind: "fresh", visitorHash: newHash() },
    });
    mintedIds.push(minted.id);
    return minted.id;
  }

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    await removeMarkedOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
      ORGANIZATION_TABLES,
    );
    ({ a: organization, b: anotherOrganization } =
      await createTestOrganizations(liveTestDatabaseUrl, SLUG_MARKER));
  });

  afterAll(async () => {
    await deleteDesignsForTests(organization, mintedIds);
    await deleteDesignsForTests(anotherOrganization, mintedIds);
    await removeMarkedOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
      ORGANIZATION_TABLES,
    );
  });

  it("answers the hash of each design it is handed, and of no design it is not", async () => {
    const [handedHash, otherHandedHash, bystanderHash] = [
      newHash(),
      newHash(),
      newHash(),
    ];
    const handed = await mintUnder(handedHash);
    const otherHanded = await mintUnder(otherHandedHash);
    await mintUnder(bystanderHash);

    const answered = await findWriteTokenHashesForTests(organization, [
      handed,
      otherHanded,
    ]);

    expect([...answered].sort()).toEqual([handedHash, otherHandedHash].sort());
    expect(answered).not.toContain(bystanderHash);
  });

  it("answers nothing for an id that has no design", async () => {
    expect(
      await findWriteTokenHashesForTests(organization, [
        `no-such-design-${newHash().slice(0, 8)}`,
      ]),
    ).toEqual([]);
  });

  it("answers nothing for another organization's design and deletes none, until it is handed that organization", async () => {
    const hash = newHash();
    const idOfAnother = await mintUnder(hash, anotherOrganization);

    const asked = await findWriteTokenHashesForTests(organization, [
      idOfAnother,
    ]);
    await deleteDesignsForTests(organization, [idOfAnother]);

    expect(asked).toEqual([]);
    expect(
      await findWriteTokenHashesForTests(anotherOrganization, [idOfAnother]),
    ).toEqual([hash]);
    await deleteDesignsForTests(anotherOrganization, [idOfAnother]);
    expect(
      await findWriteTokenHashesForTests(anotherOrganization, [idOfAnother]),
    ).toEqual([]);
  });

  it("changes no row: the same read twice answers the same, and the designs are as they were", async () => {
    const hash = newHash();
    const id = await mintUnder(hash);

    const first = await findWriteTokenHashesForTests(organization, [id]);
    const second = await findWriteTokenHashesForTests(organization, [id]);
    const loaded = await repository().load(id);

    expect([first, second]).toEqual([[hash], [hash]]);
    expect(loaded.design).toEqual(KITCHEN_L_DESIGN);
  });
});
