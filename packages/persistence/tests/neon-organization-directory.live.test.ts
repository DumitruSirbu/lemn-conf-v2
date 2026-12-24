import { neon } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runMigrations } from "../src/migrate.js";
import { NeonOrganizationDirectory } from "../src/neon-organization-directory.js";
import { EVERY } from "../src/organization-directory.js";
import { LEMNARIA_ORGANIZATION } from "./support/lemnaria-organization.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file adds two organizations of its own marker and asserts on those and on ids 1 and 2 only, never on a
// whole-table count.
holdSharedTestSchemaLock();

const SUITE_NAME = "organization directory listing (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

const SLUG_MARKER = "w1b-list-live-";
const CONSUMER_ORGANIZATION_ID = 1;
const OTHER_STATUS = "suspended";

/**
 * `listOrganizations` against the test database: what a fake and a mocked driver cannot show, that the statement's
 * array parameters and flags select the rows the filter names. Two organizations are made here (ids from 3); the
 * second is given another status. Nothing else is written, and `afterAll` removes those two (ADR 0151).
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let organizations: TestOrganizationPair;
  const directory = () => new NeonOrganizationDirectory(liveTestDatabaseUrl);
  const idsListed = async (
    filter: Parameters<NeonOrganizationDirectory["listOrganizations"]>[0],
  ) => (await directory().listOrganizations(filter)).map(({ id }) => id);

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    organizations = await createTestOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
    );
    await neon(liveTestDatabaseUrl)`
      update organizations set status = ${OTHER_STATUS} where id = ${organizations.b}
    `;
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await removeMarkedOrganizations(liveTestDatabaseUrl, SLUG_MARKER);
  });

  it("lists every organization, the consumer platform and a suspended one included, in id order, under EVERY", async () => {
    const ids = await idsListed({ kinds: EVERY, statuses: EVERY });

    expect(ids).toEqual([...ids].sort((left, right) => left - right));
    expect(ids).toEqual(
      expect.arrayContaining([
        CONSUMER_ORGANIZATION_ID,
        LEMNARIA_ORGANIZATION,
        organizations.a,
        organizations.b,
      ]),
    );
  });

  it("names kinds: manufacturers include organization 2 and the test pair, and not the consumer platform", async () => {
    const ids = await idsListed({ kinds: ["manufacturer"], statuses: EVERY });

    expect(ids).toEqual(
      expect.arrayContaining([
        LEMNARIA_ORGANIZATION,
        organizations.a,
        organizations.b,
      ]),
    );
    expect(ids).not.toContain(CONSUMER_ORGANIZATION_ID);
  });

  it("names statuses: the suspended test organization is listed when its status is named and not otherwise", async () => {
    const suspended = await idsListed({
      kinds: EVERY,
      statuses: [OTHER_STATUS],
    });
    const active = await idsListed({ kinds: EVERY, statuses: ["active"] });

    expect(suspended).toContain(organizations.b);
    expect(suspended).not.toContain(organizations.a);
    expect(active).toContain(organizations.a);
    expect(active).not.toContain(organizations.b);
  });

  it("answers nothing for an empty list, never everything", async () => {
    expect(await idsListed({ kinds: [], statuses: EVERY })).toEqual([]);
    expect(await idsListed({ kinds: EVERY, statuses: [] })).toEqual([]);
  });

  it("answers the fields of a row as the table holds them", async () => {
    const listed = await directory().listOrganizations({
      kinds: EVERY,
      statuses: [OTHER_STATUS],
    });

    expect(listed.find(({ id }) => id === organizations.b)).toMatchObject({
      kind: "manufacturer",
      displayName: "M18 live test",
      status: OTHER_STATUS,
    });
  });
});
