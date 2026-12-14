import { randomBytes } from "node:crypto";

import { neon } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { generateSubmissionReference } from "../src/generate-submission-reference.js";
import { runMigrations } from "../src/migrate.js";
import { NeonContactSubmissionStore } from "../src/neon-contact-submission-store.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  DIGEST_A,
  FAKE_DESIGN_ID,
  FAKE_DOCUMENT_MARKER,
  FAKE_EMAIL,
  FAKE_LOCALITY,
  FAKE_NAME,
  FAKE_PHONE,
  FAKE_PHONE_NORMAL_FORM,
  aCallbackSubmission,
  aDesignSubmission,
} from "./support/contact-submission-fixtures.js";
import {
  describeContactSubmissionStoreContract,
  describeContactSubmissionStoreTwoOrganizationContract,
  proposing,
} from "./support/contact-submission-store-contract.js";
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

// Shared: this file writes rows under ids only it makes and needs the schema intact while it does.
holdSharedTestSchemaLock();

const SUITE_NAME = "NeonContactSubmissionStore (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * The marker only tests write, at the start of every client request id this file makes, and the slug marker of the
 * organizations it makes for itself (ids from 3, never organization 2): the rows it deletes are the rows of those
 * organizations, and the organizations themselves, on the test database alone (ADR 0151). A real request id is a
 * browser's random token.
 */
const SLUG_MARKER = "w5-contact-live-";
const TEST_ID_MARKER = "contact-live-test-";
const LARGEST_REVISION = "9223372036854775807";

function newClientRequestId(): string {
  return `${TEST_ID_MARKER}${randomBytes(8).toString("hex")}`;
}

interface OwnerView {
  readonly design_document_type: string | null;
  readonly priced_type: string | null;
  readonly design_document_marker: string | null;
  readonly design_id: string | null;
  readonly design_revision: string | null;
  readonly intent: string | null;
  readonly name: string;
  readonly phone: string;
  readonly phone_normal_form: string;
  readonly locality: string;
  readonly channel: string;
  readonly email: string | null;
  readonly consent_text_version: string;
  readonly locale: string;
  readonly is_document_sql_null: boolean;
  readonly is_priced_sql_null: boolean;
  readonly organization_id: string;
}

/** What the table holds for an id, read with the test database's owner credential: the application role cannot. */
async function rowHeldFor(clientRequestId: string): Promise<OwnerView[]> {
  return (await neon(liveTestDatabaseUrl)`
    select
      jsonb_typeof(design_document) as design_document_type,
      jsonb_typeof(priced) as priced_type,
      design_document ->> 'marker' as design_document_marker,
      design_id, design_revision::text as design_revision, intent,
      name, phone, phone_normal_form, locality, channel, email, consent_text_version, locale,
      (design_document is null) as is_document_sql_null,
      (priced is null) as is_priced_sql_null,
      organization_id::text as organization_id
    from contact_submissions
    where client_request_id = ${clientRequestId}
  `) as OwnerView[];
}

/** Every column of the organization's row for an id as its owner holds it, the instants included. */
async function wholeRowFor(
  clientRequestId: string,
  organization: OrganizationId,
): Promise<unknown[]> {
  const rows = (await neon(liveTestDatabaseUrl)`
    select to_jsonb(submission) as held
    from contact_submissions as submission
    where client_request_id = ${clientRequestId} and organization_id = ${organization}::bigint
  `) as { held: unknown }[];
  return rows.map((row) => row.held);
}

/** The organizations that hold a row for the reference, as a set: two organizations are made in no fixed id order. */
async function organizationsHoldingReference(
  reference: string,
): Promise<Set<string>> {
  const rows = (await neon(liveTestDatabaseUrl)`
    select organization_id::text as organization_id from contact_submissions where reference = ${reference}
  `) as { organization_id: string }[];
  expect(rows, "one row per organization").toHaveLength(
    new Set(rows.map((row) => row.organization_id)).size,
  );
  return new Set(rows.map((row) => row.organization_id));
}

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let organizations: TestOrganizationPair;
  let pairCount = 0;

  const storeIn = (
    organization: OrganizationId,
    options?: { readonly proposeReference?: () => string },
  ) =>
    new NeonContactSubmissionStore(
      openScopedExecutor(organization, liveTestDatabaseUrl),
      options,
    );

  /** An empty pair of organizations of its own, whose marker starts with the file's so `afterAll` sweeps it too. */
  async function aFreshPair(): Promise<TestOrganizationPair> {
    pairCount += 1;
    return createTestOrganizations(
      liveTestDatabaseUrl,
      `${SLUG_MARKER}pair${String(pairCount)}-`,
    );
  }

  beforeAll(async () => {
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

  describeContactSubmissionStoreContract({
    createStore: (options) => storeIn(organizations.a, options),
    newClientRequestId,
  });

  describeContactSubmissionStoreTwoOrganizationContract(
    "NeonContactSubmissionStore (live test database)",
    async () => {
      const pair = await aFreshPair();
      return { a: storeIn(pair.a), b: storeIn(pair.b) };
    },
    newClientRequestId,
  );

  describe("what only the real table shows of two organizations", () => {
    it("stores a reference the other organization holds as a new request, with no second draw: a reference is unique within an organization (0052)", async () => {
      const pair = await aFreshPair();
      const shared = generateSubmissionReference();
      const free = generateSubmissionReference();
      await storeIn(pair.a, { proposeReference: proposing(shared) }).record(
        aDesignSubmission(newClientRequestId()),
      );

      const recording = await storeIn(pair.b, {
        proposeReference: proposing(shared, free),
      }).record(aDesignSubmission(newClientRequestId()));

      expect(recording).toEqual({
        kind: "stored",
        reference: shared,
        isNew: true,
        isNotified: false,
      });
      expect(await organizationsHoldingReference(shared)).toEqual(
        new Set([String(pair.a), String(pair.b)]),
      );
    });

    it("stores A's record of a request id B holds as A's own row, new and then not new, and leaves B's row byte for byte as it was", async () => {
      const pair = await aFreshPair();
      const id = newClientRequestId();
      const holder = storeIn(pair.b);
      await holder.record(aDesignSubmission(id));
      await holder.markNotified(id);
      const before = await wholeRowFor(id, pair.b);
      const lookedUpBefore = await holder.lookUp({
        clientRequestId: id,
        payloadDigest: DIGEST_A,
      });
      expect(before, "B's row is held").toHaveLength(1);

      const first = await storeIn(pair.a).record(aDesignSubmission(id));
      const repeat = await storeIn(pair.a).record(aDesignSubmission(id));

      expect(first).toMatchObject({ kind: "stored", isNew: true });
      expect(repeat).toMatchObject({
        kind: "stored",
        isNew: false,
        isNotified: false,
      });
      expect(await wholeRowFor(id, pair.a)).toHaveLength(1);
      expect(await wholeRowFor(id, pair.b)).toEqual(before);
      expect(
        await holder.lookUp({ clientRequestId: id, payloadDigest: DIGEST_A }),
      ).toEqual(lookedUpBefore);
    });
  });

  describe("what the table holds, read as its owner", () => {
    it("holds both snapshots as JSON objects for a design, the document as the object it was and not as text", async () => {
      const id = newClientRequestId();
      await storeIn(organizations.a).record(aDesignSubmission(id));

      const [row] = await rowHeldFor(id);

      expect(row).toMatchObject({
        organization_id: String(organizations.a),
        design_document_type: "object",
        priced_type: "object",
        design_document_marker: FAKE_DOCUMENT_MARKER,
        design_id: FAKE_DESIGN_ID,
        design_revision: "7",
        intent: null,
      });
    });

    it("holds SQL null, and not a JSON null, in both snapshots and the design columns for a callback", async () => {
      const id = newClientRequestId();
      await storeIn(organizations.a).record(aCallbackSubmission(id));

      const [row] = await rowHeldFor(id);

      expect(row).toMatchObject({
        is_document_sql_null: true,
        is_priced_sql_null: true,
        design_id: null,
        design_revision: null,
        intent: "callback",
        email: null,
      });
    });

    it("holds every contact field as the request carried it", async () => {
      const id = newClientRequestId();
      await storeIn(organizations.a).record(aDesignSubmission(id));

      const [row] = await rowHeldFor(id);

      expect(row).toMatchObject({
        name: FAKE_NAME,
        phone: FAKE_PHONE,
        phone_normal_form: FAKE_PHONE_NORMAL_FORM,
        locality: FAKE_LOCALITY,
        channel: "email",
        email: FAKE_EMAIL,
        consent_text_version: "placeholder",
        locale: "ro",
      });
    });

    it("holds the widest revision a bigint can, which the domain's shape admits", async () => {
      const id = newClientRequestId();
      const submission = aDesignSubmission(id);
      await storeIn(organizations.a).record({
        ...submission,
        target: {
          kind: "design",
          design: { id: FAKE_DESIGN_ID, revision: LARGEST_REVISION },
        },
      });

      const [row] = await rowHeldFor(id);

      expect(row?.design_revision).toBe(LARGEST_REVISION);
    });

    it("holds one row for a request recorded twice", async () => {
      const id = newClientRequestId();
      const store = storeIn(organizations.a);
      await store.record(aDesignSubmission(id));
      await store.record(aDesignSubmission(id));

      expect(await rowHeldFor(id)).toHaveLength(1);
    });
  });
});
