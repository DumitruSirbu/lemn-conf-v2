import { randomBytes } from "node:crypto";

import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { countContactSubmissionsForTests } from "../src/count-contact-submissions-for-tests.js";
import { runMigrations } from "../src/migrate.js";
import { NeonContactSubmissionStore } from "../src/neon-contact-submission-store.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import { aCallbackSubmission } from "./support/contact-submission-fixtures.js";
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

// Shared: this file writes synthetic contact rows under ids only it makes and needs the schema intact while it does.
holdSharedTestSchemaLock();

const SUITE_NAME = "countContactSubmissionsForTests (live test database)";
if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * The marker only this file writes at the start of every id it makes, and the slug marker of the two organizations it
 * makes for itself (ids from 3, never organization 2): `afterAll` removes those organizations' rows and the
 * organizations.
 */
const TEST_ID_MARKER = "contact-count-live-";
const SLUG_MARKER = "w5-contact-count-live-";

function newId(): string {
  return `${TEST_ID_MARKER}${randomBytes(8).toString("hex")}`;
}

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  // Opened in `beforeAll`: a skipped suite's body still runs, and with no database configured the URL is empty.
  let sql: NeonQueryFunction<false, false>;
  let organizations: TestOrganizationPair;

  async function plant(
    id: string,
    organization: OrganizationId = organizations.a,
  ): Promise<void> {
    const recorded = await new NeonContactSubmissionStore(
      openScopedExecutor(organization, liveTestDatabaseUrl),
    ).record(aCallbackSubmission(id));
    expect(recorded.kind).toBe("stored");
  }

  beforeAll(async () => {
    sql = neon(liveTestDatabaseUrl);
    await runMigrations(liveTestDatabaseUrl);
    organizations = await createTestOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
    );
  });

  afterAll(async () => {
    await removeMarkedOrganizations(liveTestDatabaseUrl, SLUG_MARKER, [
      "contact_submissions",
    ]);
  });

  it("counts the rows of the ids it is handed and no others, planted beside them", async () => {
    const handed = [newId(), newId()];
    const beside = newId();
    for (const id of [...handed, beside]) await plant(id);

    expect(await countContactSubmissionsForTests(organizations.a, handed)).toBe(
      2,
    );
    expect(
      await countContactSubmissionsForTests(organizations.a, [beside]),
    ).toBe(1);
    expect(
      await countContactSubmissionsForTests(organizations.a, [
        ...handed,
        beside,
      ]),
    ).toBe(3);
  });

  it("counts none for an id with no row, and one for one stored once however often it was recorded", async () => {
    const absent = newId();
    const stored = newId();
    await plant(stored);
    await plant(stored);

    expect(
      await countContactSubmissionsForTests(organizations.a, [absent]),
    ).toBe(0);
    expect(
      await countContactSubmissionsForTests(organizations.a, [stored]),
    ).toBe(1);
  });

  it("changes nothing: the rows are the same after it counts them", async () => {
    const id = newId();
    await plant(id);

    await countContactSubmissionsForTests(organizations.a, [id]);
    await countContactSubmissionsForTests(organizations.a, [id]);

    const after = await sql`
      select client_request_id from contact_submissions where client_request_id = ${id}
    `;
    expect(after).toHaveLength(1);
  });

  it("sends nothing for an id that is not of the shape", async () => {
    await expect(
      countContactSubmissionsForTests(organizations.a, [`${TEST_ID_MARKER}%`]),
    ).rejects.toThrow(/Refusing to count contact requests/);
  });

  it("counts none of another organization's rows, even for an id it is handed", async () => {
    const id = newId();
    await plant(id, organizations.b);

    expect(await countContactSubmissionsForTests(organizations.a, [id])).toBe(
      0,
    );
    expect(await countContactSubmissionsForTests(organizations.b, [id])).toBe(
      1,
    );
  });
});
