import { randomBytes } from "node:crypto";

import { DIGEST_STOPPING_STATUSES } from "@lemnaria/configurator-domain";
import { neon } from "@neondatabase/serverless";
import { nanoid } from "nanoid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DashboardStoreError } from "../src/m10-ports.js";
import { runMigrations } from "../src/migrate.js";
import { NeonContactSubmissionStore } from "../src/neon-contact-submission-store.js";
import { NeonKitchenChangeStore } from "../src/neon-kitchen-change-store.js";
import { NeonStaffAuditStore } from "../src/neon-staff-audit-store.js";
import { NeonStaffKitchenActionsStore } from "../src/neon-staff-kitchen-actions-store.js";
import { NeonStaffKitchenReader } from "../src/neon-staff-kitchen-reader.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import { StaffAuditStoreError } from "../src/staff-audit-store.js";
import { StaffKitchenActionError } from "../src/staff-kitchen-actions-store.js";
import {
  plantAccountIn,
  plantKitchenIn,
  plantSessionIn,
} from "./support/contact-and-staff-organization-rows.js";
import {
  KITCHEN_SEEN,
  auditRecordOf,
  dashboardFailureOf,
} from "./support/dashboard-contract-support.js";
import {
  aCallbackSubmission,
  aDesignSubmissionNaming,
} from "./support/contact-submission-fixtures.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { aDayNobodyClaimed } from "./support/kitchen-change-store-contract.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: every row is under an id this file mints and one of two organizations it creates (ids from 3); the digest
// days are random years in 3000-8999, and no assertion is a whole-table figure.
holdSharedTestSchemaLock();

const SUITE_NAME =
  "M18 W5 cross-linked rows, mixed sessions and races (live test database)";
const SLUG_MARKER = "qa-m18-w5-live-";
const ROW_TABLES = [
  "staff_change_digest_entries",
  "staff_change_digest_rounds",
  "design_staff_seen",
  "staff_audit_events",
  "design_notes",
  "design_request_states",
  "contact_submissions",
  "account_sessions",
  "designs",
  "accounts",
];
const LIFETIMES = {
  client: 2_592_000,
  operator: 43_200,
  administrator: 43_200,
};
const A_DAY_LATER = new Date("2026-10-03T09:00:00.000Z");
const FIRST_REQUEST_AT = "2026-10-02T09:00:01.000Z";
const SECOND_REQUEST_AT = "2026-10-02T09:00:02.000Z";
const RACERS = 8;

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

interface Staff {
  readonly accountId: string;
  readonly session: {
    readonly sessionTokenHash: string;
    readonly idleLifetimeSeconds: typeof LIFETIMES;
  };
}

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  const sql = () => neon(liveTestDatabaseUrl);
  let organizations: TestOrganizationPair;

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    organizations = await createTestOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
    );
  });

  afterAll(async () => {
    await removeMarkedOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
      ROW_TABLES,
    );
  });

  let pairCount = 0;

  /** An empty pair of organizations of its own, whose marker starts with the file's so `afterAll` sweeps it too. */
  async function aFreshPair(): Promise<TestOrganizationPair> {
    pairCount += 1;
    return createTestOrganizations(
      liveTestDatabaseUrl,
      `${SLUG_MARKER}pair${String(pairCount)}-`,
    );
  }

  const executorOf = (organization: OrganizationId) =>
    openScopedExecutor(organization, liveTestDatabaseUrl);
  const changeStoreOf = (organization: OrganizationId) =>
    new NeonKitchenChangeStore(executorOf(organization));
  const readerOf = (organization: OrganizationId) =>
    new NeonStaffKitchenReader(executorOf(organization));

  async function aStaffMemberIn(organization: OrganizationId): Promise<Staff> {
    const { accountId } = await plantAccountIn(
      liveTestDatabaseUrl,
      organization,
      {
        role: "operator",
        name: null,
      },
    );
    const sessionTokenHash = await plantSessionIn(
      liveTestDatabaseUrl,
      organization,
      accountId,
    );
    return {
      accountId,
      session: { sessionTokenHash, idleLifetimeSeconds: LIFETIMES },
    };
  }

  /** A sent kitchen of a named client at `revision`, with a request of its own at `requestRevision` if given. */
  async function aKitchenIn(
    organization: OrganizationId,
    revision: number,
    requestRevision?: number,
  ): Promise<string> {
    const { accountId } = await plantAccountIn(
      liveTestDatabaseUrl,
      organization,
      {
        role: "client",
        name: "Qa Client",
      },
    );
    const designId = await plantKitchenIn(liveTestDatabaseUrl, organization, {
      accountId,
      isSent: true,
      isHidden: false,
      isDeletedByClient: false,
    });
    await sql()`update designs set revision = ${revision}::bigint where id = ${designId}`;
    if (requestRevision !== undefined) {
      await aRequestIn(
        organization,
        designId,
        requestRevision,
        FIRST_REQUEST_AT,
      );
    }
    return designId;
  }

  async function aRequestIn(
    organization: OrganizationId,
    designId: string,
    revision: number,
    createdAt: string,
    isNotified = false,
  ): Promise<string> {
    const clientRequestId = nanoid();
    const reference = `QA-${randomBytes(6).toString("hex").toUpperCase()}`;
    await sql()`
      insert into contact_submissions (client_request_id, reference, design_id, design_revision, payload_digest,
        created_at, notified_at, name, phone, phone_normal_form, locality, channel, consent_text_version, locale,
        design_document, priced, organization_id)
      values (${clientRequestId}, ${reference}, ${designId}, ${revision}::bigint, ${randomBytes(32).toString("hex")},
        ${createdAt}::timestamptz, case when ${isNotified}::boolean then now() end, 'Qa Name', '+37360000001',
        '+37360000001', 'Chisinau', 'phone', '1', 'ro', '{}'::jsonb, '{}'::jsonb, ${organization}::bigint)
    `;
    return reference;
  }

  async function auditRowCount(organization: OrganizationId): Promise<number> {
    const rows = await sql()`
      select id from staff_audit_events where organization_id = ${organization}::bigint
    `;
    return rows.length;
  }

  describe("a row of B's that names a design of A's", () => {
    it("moves nothing in A's changed badge, count, list, reading, seen mark or digest: B's request at the design's own revision does not make it read as unchanged", async () => {
      const { a, b } = await aFreshPair();
      const staffA = await aStaffMemberIn(a);
      const designId = await aKitchenIn(a, 5, 2);
      await aRequestIn(b, designId, 5, SECOND_REQUEST_AT, true);
      const reader = readerOf(a);

      expect(await reader.countChanged()).toBe(1);
      const listed = await reader.listPage({
        segment: "sent",
        status: null,
        search: null,
        page: 1,
      });
      expect(listed.changedCount).toBe(1);
      expect(
        listed.kitchens.map((kitchen) => [
          kitchen.id,
          kitchen.isChangedSinceSeen,
        ]),
      ).toEqual([[designId, true]]);
      const reading = await reader.readOne(designId);
      expect(
        reading.kind === "found" && reading.kitchen.isChangedSinceSeen,
      ).toBe(true);
      const digest = await changeStoreOf(a).listDigestEligible(A_DAY_LATER);
      expect(digest.map((row) => row.designId)).toEqual([designId]);
      const marked = await changeStoreOf(a).markSeen({
        designId,
        displayedRevision: "3",
        audit: auditRecordOf(staffA, KITCHEN_SEEN),
      });
      expect(marked).toEqual({ kind: "ok", changedAfterSeen: true });
    });

    it("is not read by B either: the design is not B's, so B's reader finds nothing, counts nothing and lists nothing", async () => {
      const { a, b } = await aFreshPair();
      const designId = await aKitchenIn(a, 4, 1);
      await aRequestIn(b, designId, 4, SECOND_REQUEST_AT, true);
      const reader = readerOf(b);

      expect(await reader.readOne(designId)).toEqual({ kind: "none" });
      expect(await changeStoreOf(b).listDigestEligible(A_DAY_LATER)).toEqual(
        [],
      );
      const listed = await reader.listPage({
        segment: "all",
        status: null,
        search: null,
        page: 1,
      });
      expect(listed.kitchens.map((kitchen) => kitchen.id)).not.toContain(
        designId,
      );
    });

    it("answers none for A's sent reference of the design at B's revision, and A's own for A's", async () => {
      const { a, b } = await aFreshPair();
      const designId = await aKitchenIn(a, 7);
      const referenceOfA = await aRequestIn(
        a,
        designId,
        6,
        FIRST_REQUEST_AT,
        true,
      );
      const referenceOfB = await aRequestIn(
        b,
        designId,
        7,
        SECOND_REQUEST_AT,
        true,
      );
      const storeOfA = new NeonContactSubmissionStore(executorOf(a));
      const storeOfB = new NeonContactSubmissionStore(executorOf(b));

      expect(
        await storeOfA.findSentReference({ designId, revision: "7" }),
      ).toEqual({ kind: "none" });
      expect(
        await storeOfA.findSentReference({ designId, revision: "6" }),
      ).toEqual({
        kind: "sent",
        reference: referenceOfA,
      });
      expect(
        await storeOfB.findSentReference({ designId, revision: "7" }),
      ).toEqual({
        kind: "sent",
        reference: referenceOfB,
      });
      expect(
        await storeOfB.findSentReference({ designId, revision: "6" }),
      ).toEqual({ kind: "none" });
    });

    it("does not let B's seen mark or B's stopping status under the design silence it: A's digest, count, list and reading still show it changed and open", async () => {
      const { a, b } = await aFreshPair();
      const designId = await aKitchenIn(a, 5, 2);
      const staffOfB = await aStaffMemberIn(b);
      const [stoppingStatus] = DIGEST_STOPPING_STATUSES;
      await sql()`
        insert into design_staff_seen (design_id, seen_revision, seen_by_account_id, organization_id)
        values (${designId}, 5::bigint, ${staffOfB.accountId}, ${b}::bigint)
      `;
      await sql()`
        insert into design_request_states (design_id, status, changed_by_account_id, organization_id)
        values (${designId}, ${stoppingStatus}, ${staffOfB.accountId}, ${b}::bigint)
      `;
      const reader = readerOf(a);

      const digest = await changeStoreOf(a).listDigestEligible(A_DAY_LATER);

      expect(digest.map((row) => row.designId)).toEqual([designId]);
      expect(await reader.countChanged()).toBe(1);
      const listed = await reader.listPage({
        segment: "sent",
        status: null,
        search: null,
        page: 1,
      });
      expect(
        listed.kitchens.map((kitchen) => [
          kitchen.isChangedSinceSeen,
          kitchen.requestStatus,
        ]),
      ).toEqual([[true, "new"]]);
    });

    it("does not let an entry B holds under the design hold it back from A's digest", async () => {
      const { a, b } = await aFreshPair();
      const designId = await aKitchenIn(a, 5, 2);
      const day = aDayNobodyClaimed();
      await changeStoreOf(b).claimDigestDay(day);
      await changeStoreOf(b).recordDigested(day, [{ designId, revision: "5" }]);

      const digest = await changeStoreOf(a).listDigestEligible(A_DAY_LATER);

      expect(digest.map((row) => row.designId)).toContain(designId);
    });

    // EXPAND WINDOW: B's entry hangs on A's round because the entries' foreign key names the day alone until W8a.
    it("counts only A's entries into the round's sent_count when B holds an entry under the same day key (expand window)", async () => {
      const { a, b } = await aFreshPair();
      const [first, second] = [
        await aKitchenIn(a, 5, 2),
        await aKitchenIn(a, 5, 2),
      ];
      const strayOfB = await aKitchenIn(b, 3, 1);
      const day = aDayNobodyClaimed();
      const store = changeStoreOf(a);

      expect(await store.claimDigestDay(day)).toEqual({
        kind: "claimed",
        roundId: day,
      });
      // The foreign key of an entry names the day alone (the old global key), so B's row can hang on A's round.
      await sql()`
        insert into staff_change_digest_entries (day_key, design_id, revision, organization_id)
        values (${day}, ${strayOfB}, 3::bigint, ${b}::bigint)
      `;
      await store.recordDigested(day, [{ designId: first, revision: "5" }]);
      await store.recordDigested(day, [
        { designId: first, revision: "5" },
        { designId: second, revision: "5" },
      ]);

      const rounds = await sql()`
        select sent_count from staff_change_digest_rounds
        where day_key = ${day} and organization_id = ${a}::bigint
      `;
      expect(rounds).toEqual([{ sent_count: 2 }]);
      const entriesOfB = await sql()`
        select design_id from staff_change_digest_entries
        where day_key = ${day} and organization_id = ${b}::bigint
      `;
      expect(entriesOfB).toEqual([{ design_id: strayOfB }]);
    });
  });

  // EXPAND WINDOW: `account_sessions` has a foreign key to `accounts (id)` alone until W8a's `0051` makes it
  // `(organization_id, id)`. Then this row cannot be planted (23503), the plant below fails at setup, and W8a turns the
  // arm into a refused plant by design.
  describe("a session whose organization and whose account's organization differ (expand window; turns red at W8a by design)", () => {
    async function aMixedSession(
      sessionOrganization: OrganizationId,
      accountOrganization: OrganizationId,
    ): Promise<Staff> {
      const { accountId } = await plantAccountIn(
        liveTestDatabaseUrl,
        accountOrganization,
        {
          role: "operator",
          name: null,
        },
      );
      const sessionTokenHash = await plantSessionIn(
        liveTestDatabaseUrl,
        sessionOrganization,
        accountId,
      );
      return {
        accountId,
        session: { sessionTokenHash, idleLifetimeSeconds: LIFETIMES },
      };
    }

    /** Every store of the organization answers `not-recorded` to the mixed session. */
    async function expectEveryStoreRefuses(
      organization: OrganizationId,
      designId: string,
      mixed: Staff,
    ): Promise<void> {
      const seen = changeStoreOf(organization).markSeen({
        designId,
        displayedRevision: "3",
        audit: auditRecordOf(mixed, KITCHEN_SEEN),
      });
      await dashboardFailureOf(seen, "not-recorded");
      const note = await new NeonStaffKitchenActionsStore(
        executorOf(organization),
      )
        .addNote({ session: mixed.session, designId, text: "a note" })
        .catch((failure: unknown) => failure);
      expect(note).toBeInstanceOf(StaffKitchenActionError);
      expect((note as StaffKitchenActionError).failure).toBe("not-recorded");
      const status = await new NeonStaffKitchenActionsStore(
        executorOf(organization),
      )
        .setStatus({
          session: mixed.session,
          designId,
          status: "contacted",
          seenStatus: "new",
        })
        .catch((failure: unknown) => failure);
      expect(status).toBeInstanceOf(StaffKitchenActionError);
      expect((status as StaffKitchenActionError).failure).toBe("not-recorded");
      const audit = await new NeonStaffAuditStore(executorOf(organization))
        .record({
          sessionTokenHash: mixed.session.sessionTokenHash,
          idleLifetimeSeconds: LIFETIMES,
          entry: { action: "kitchen-opened", detail: null },
          designId,
          subjectAccountId: null,
        })
        .catch((failure: unknown) => failure);
      expect(audit).toBeInstanceOf(StaffAuditStoreError);
      expect((audit as StaffAuditStoreError).failure).toBe("not-recorded");
    }

    it.each([
      ["a session of A over an account of B", "a", "b"],
      ["a session of B over an account of A", "b", "a"],
    ] as const)(
      "is live in neither organization's stores for %s, and every store writes nothing",
      async (_label, sessionSide, accountSide) => {
        const pair = await aFreshPair();
        const mixed = await aMixedSession(pair[sessionSide], pair[accountSide]);
        const { a, b } = pair;
        const designOfA = await aKitchenIn(a, 3, 1);
        const designOfB = await aKitchenIn(b, 3, 1);
        const before = [await auditRowCount(a), await auditRowCount(b)];

        await expectEveryStoreRefuses(a, designOfA, mixed);
        await expectEveryStoreRefuses(b, designOfB, mixed);

        expect([await auditRowCount(a), await auditRowCount(b)]).toEqual(
          before,
        );
      },
    );
  });

  describe("racing calls", () => {
    it("lets exactly one of eight claims of one organization's day win it, over twelve days, and answers the rest already-claimed", async () => {
      const store = changeStoreOf(organizations.a);

      for (let attempt = 0; attempt < 12; attempt += 1) {
        const day = aDayNobodyClaimed();
        const settled = await Promise.allSettled(
          Array.from({ length: RACERS }, () => store.claimDigestDay(day)),
        );

        const kinds = settled.map((result) =>
          result.status === "fulfilled" ? result.value.kind : "rejected",
        );
        expect(kinds.filter((kind) => kind === "claimed")).toHaveLength(1);
        expect(kinds.filter((kind) => kind === "already-claimed")).toHaveLength(
          RACERS - 1,
        );
      }
    });

    // EXPAND WINDOW: `staff_change_digest_rounds` is keyed by `day_key` alone until W8a's `0052`, which turns this arm
    // red by design, as plan D-2 says of its own.
    it("lets one organization hold a day two organizations race for (expand window; turns red at W8a): every claim of the other rejects, none answers already-claimed or claimed", async () => {
      const { a, b } = organizations;
      const storeOfA = changeStoreOf(a);
      const storeOfB = changeStoreOf(b);

      for (let attempt = 0; attempt < 6; attempt += 1) {
        const day = aDayNobodyClaimed();
        const settled = await Promise.allSettled([
          ...Array.from({ length: 4 }, () => storeOfA.claimDigestDay(day)),
          ...Array.from({ length: 4 }, () => storeOfB.claimDigestDay(day)),
        ]);

        const rows = await sql()`
          select organization_id::text as organization_id from staff_change_digest_rounds where day_key = ${day}
        `;
        expect(rows).toHaveLength(1);
        const holder = (rows[0] as { organization_id: string }).organization_id;
        const winner = holder === String(a) ? "a" : "b";
        settled.forEach((result, index) => {
          const side = index < 4 ? "a" : "b";
          if (side === winner) {
            expect(result.status).toBe("fulfilled");
            return;
          }
          expect(result.status).toBe("rejected");
          expect((result as PromiseRejectedResult).reason).toBeInstanceOf(
            DashboardStoreError,
          );
        });
        const claimed = settled.filter(
          (result) =>
            result.status === "fulfilled" && result.value.kind === "claimed",
        );
        expect(claimed).toHaveLength(1);
      }
    });

    it("stores one row for eight records of one request id racing in one organization, answers every one stored, and marks exactly one new", async () => {
      const store = new NeonContactSubmissionStore(executorOf(organizations.a));
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const clientRequestId = nanoid();
        const settled = await Promise.allSettled(
          Array.from({ length: RACERS }, () =>
            store.record(aCallbackSubmission(clientRequestId)),
          ),
        );

        const answers = settled.map((result) =>
          result.status === "fulfilled"
            ? result.value
            : (result.reason as unknown),
        );
        for (const answer of answers) {
          expect(answer).not.toBeInstanceOf(Error);
          expect((answer as { kind: string }).kind).toBe("stored");
        }
        expect(
          answers.filter((answer) => (answer as { isNew: boolean }).isNew),
        ).toHaveLength(1);
        const rows = await sql()`
          select reference from contact_submissions
          where client_request_id = ${clientRequestId} and organization_id = ${organizations.a}::bigint
        `;
        expect(rows).toHaveLength(1);
        expect(
          new Set(
            answers.map(
              (answer) => (answer as { reference: string }).reference,
            ),
          ),
        ).toEqual(new Set([(rows[0] as { reference: string }).reference]));
      }
    });

    it("answers two staff members' marks of one kitchen at one revision ok, each with an audit row of its own, and keeps the first one's seen account", async () => {
      const { a } = organizations;
      const [first, second] = [
        await aStaffMemberIn(a),
        await aStaffMemberIn(a),
      ];
      const designId = await aKitchenIn(a, 5, 2);
      const store = changeStoreOf(a);

      const settled = await Promise.all(
        [first, second].map((staff) =>
          store.markSeen({
            designId,
            displayedRevision: "4",
            audit: auditRecordOf(staff, KITCHEN_SEEN),
          }),
        ),
      );

      expect(settled).toEqual([
        { kind: "ok", changedAfterSeen: true },
        { kind: "ok", changedAfterSeen: true },
      ]);
      const audit = await sql()`
        select actor_account_id from staff_audit_events
        where design_id = ${designId} and organization_id = ${a}::bigint order by actor_account_id
      `;
      expect(
        audit.map((row) => row["actor_account_id"] as string).sort(),
      ).toEqual([first.accountId, second.accountId].sort());
      const seenRows = await sql()`
        select seen_by_account_id, seen_revision::text as seen_revision from design_staff_seen
        where design_id = ${designId} and organization_id = ${a}::bigint
      `;
      expect(seenRows).toHaveLength(1);
      const [held] = seenRows as {
        seen_by_account_id: string;
        seen_revision: string;
      }[];
      expect(held?.seen_revision).toBe("4");
      expect([first.accountId, second.accountId]).toContain(
        held?.seen_by_account_id,
      );
      const other =
        held?.seen_by_account_id === first.accountId ? second : first;
      await store.markSeen({
        designId,
        displayedRevision: "4",
        audit: auditRecordOf(other, KITCHEN_SEEN),
      });
      const afterOther = await sql()`
        select seen_by_account_id from design_staff_seen where design_id = ${designId}
      `;
      expect(afterOther).toEqual([
        { seen_by_account_id: held?.seen_by_account_id },
      ]);
    });
  });

  describe("a request for a design of another organization", () => {
    it("is stored under the organization of the store, since no key joins a request to a design, and leaves B's changed badge as it was", async () => {
      const { a, b } = await aFreshPair();
      const designOfB = await aKitchenIn(b, 2, 1);
      const store = new NeonContactSubmissionStore(executorOf(a));
      const clientRequestId = nanoid();
      const countBefore = await readerOf(b).countChanged();

      const recorded = await store.record(
        aDesignSubmissionNaming(clientRequestId, {
          id: designOfB,
          revision: "2",
        }),
      );

      expect(recorded).toMatchObject({ kind: "stored", isNew: true });
      expect(countBefore).toBe(1);
      expect(await readerOf(b).countChanged()).toBe(1);
      const rows = await sql()`
        select organization_id::text as organization_id from contact_submissions
        where client_request_id = ${clientRequestId}
      `;
      expect(rows).toEqual([{ organization_id: String(a) }]);
    });
  });
});
