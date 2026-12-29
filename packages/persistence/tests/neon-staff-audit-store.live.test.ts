import { neon } from "@neondatabase/serverless";
import { nanoid } from "nanoid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { OrganizationId } from "../src/organization-directory.js";
import {
  ScopedExecutorError,
  openScopedExecutor,
} from "../src/scoped-executor.js";
import type { NeonStatement, StatementScope } from "../src/scoped-executor.js";
import {
  NeonStaffAuditStore,
  requireOneAuditRowInserted,
  staffAuditInsertStatement,
  staffAuditStoreErrorFrom,
} from "../src/neon-staff-audit-store.js";
import { prepareStaffAuditRecord } from "../src/staff-audit-store.js";
import type { StaffAuditRecord } from "../src/staff-audit-store.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  ORGANIZATION_ROW_TABLES,
  plantAccountIn,
  plantAuditEventIn,
  plantDesignIn,
  plantPresetIn,
  plantSessionIn,
  readAuditEventsIn,
} from "./support/contact-and-staff-organization-rows.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  describeStaffAuditStoreContract,
  describeStaffAuditStoreTwoOrganizationContract,
} from "./support/staff-audit-store-contract.js";
import type {
  ClientAccount,
  Kitchen,
  OrganizationAuditWorld,
  StaffMember,
} from "./support/staff-audit-store-contract.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";

// Shared: this file writes rows under ids only it makes and needs the schema intact while it does.
holdSharedTestSchemaLock();

const SUITE_NAME = "NeonStaffAuditStore (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * `NeonStaffAuditStore` against the test database, with the contract the fake also passes. The store runs over the test
 * database's **owner** credential, which holds every privilege; what this file proves is what the statements do with
 * rows, and not what the application role is granted (the privilege test reads that from the catalog).
 *
 * A Neon HTTP statement commits, so nothing here can be rolled back. Every row this file writes belongs to one of two
 * organizations this file makes for itself (ids from 3, never organization 2) and carries that organization's id, and
 * `afterAll` deletes those organizations' rows and the organizations themselves, on the test database alone (ADR 0151).
 */
const SLUG_MARKER = "w5-audit-live-";
const IDLE_LIFETIMES = {
  client: 2_592_000,
  operator: 43_200,
  administrator: 43_200,
};
const OPERATOR_IDLE_SECONDS = 43_200;
const ADDRESS_MARKER = "Strada Secreta 17, ap. 4 (audit live marker)";
const PHONE_MARKER = "+37360999888";
const DIVISION_BY_ZERO = "22012";

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  /** The test database's owner credential, opened per use: a skipped describe still runs this body. */
  const sql = () => neon(liveTestDatabaseUrl);
  let organizations: TestOrganizationPair;
  const organizationA = () => organizations.a;
  const storeOf = (organization: OrganizationId) =>
    new NeonStaffAuditStore(
      openScopedExecutor(organization, liveTestDatabaseUrl),
    );
  const store = () => storeOf(organizationA());
  const executor = () =>
    openScopedExecutor(organizationA(), liveTestDatabaseUrl);

  beforeAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    organizations = await createTestOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
    );
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await removeMarkedOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
      ORGANIZATION_ROW_TABLES,
    );
  });

  async function insertAccount(
    organization: OrganizationId,
    spec: {
      readonly role: "client" | "operator";
      readonly name: string | null;
    },
  ): Promise<{ accountId: string; email: string }> {
    const planted = await plantAccountIn(
      liveTestDatabaseUrl,
      organization,
      spec,
    );
    await sql()`
      update accounts set phone = ${PHONE_MARKER}, phone_normal_form = ${PHONE_MARKER}, address = ${ADDRESS_MARKER}
      where id = ${planted.accountId}
    `;
    return planted;
  }

  async function signIn(organization: OrganizationId): Promise<StaffMember> {
    const { accountId, email } = await insertAccount(organization, {
      role: "operator",
      name: "Staff Name",
    });
    const sessionTokenHash = await plantSessionIn(
      liveTestDatabaseUrl,
      organization,
      accountId,
    );
    return {
      accountId,
      email,
      name: "Staff Name",
      sessionTokenHash,
      idleLifetimeSeconds: IDLE_LIFETIMES,
    };
  }

  function worldOf(organization: OrganizationId): OrganizationAuditWorld {
    return {
      store: storeOf(organization),
      aStaffMember: () => signIn(organization),
      async aStaffMemberWhoseSessionIsRevoked() {
        const member = await signIn(organization);
        await sql()`update account_sessions set revoked_at = now() where token_hash = ${member.sessionTokenHash}`;
        return member;
      },
      async aClient(): Promise<ClientAccount> {
        return insertAccount(organization, { role: "client", name: null });
      },
      async aKitchen({
        client,
        name,
        isDeletedByClient = false,
        isSent = false,
      }): Promise<Kitchen> {
        const designId = await plantDesignIn(
          liveTestDatabaseUrl,
          organization,
          {
            accountId: client?.accountId ?? null,
            name,
            isDeletedByClient,
            isSent,
          },
        );
        return { designId, name, client };
      },
      aPreset: (typedName) =>
        plantPresetIn(liveTestDatabaseUrl, organization, typedName),
      plantEvent(event) {
        return plantAuditEventIn(liveTestDatabaseUrl, organization, {
          ...(event.id === undefined ? {} : { id: event.id }),
          occurredAt: event.occurredAt,
          actorAccountId: event.actorAccountId,
          action: event.action,
          designId: event.designId ?? null,
          subjectAccountId: event.subjectAccountId ?? null,
          detail: event.detail ?? null,
        });
      },
      everyStoredEvent: () =>
        readAuditEventsIn(liveTestDatabaseUrl, organization),
      async storedEventsOf(actorAccountId) {
        const rows = await sql()`
          select id, actor_account_id, action, design_id, subject_account_id,
            (detail is null) as is_detail_sql_null, detail
          from staff_audit_events where actor_account_id = ${actorAccountId} order by id
        `;
        return rows.map((row) => ({
          id: row["id"] as string,
          actorAccountId: row["actor_account_id"] as string,
          action: row["action"] as string,
          designId: row["design_id"] as string | null,
          subjectAccountId: row["subject_account_id"] as string | null,
          isDetailSqlNull: row["is_detail_sql_null"] as boolean,
          detail: row["detail"] as unknown,
        }));
      },
      async removeAccount(accountId) {
        await sql()`delete from accounts where id = ${accountId}`;
      },
    };
  }

  const newWorld = () => Promise.resolve(worldOf(organizationA()));

  describeStaffAuditStoreContract("NeonStaffAuditStore", newWorld);

  describeStaffAuditStoreTwoOrganizationContract("NeonStaffAuditStore", () =>
    Promise.resolve({
      a: worldOf(organizations.a),
      b: worldOf(organizations.b),
    }),
  );

  describe("what only the database can show", () => {
    function recordFor(
      member: StaffMember,
      designId = nanoid(),
    ): StaffAuditRecord {
      return {
        sessionTokenHash: member.sessionTokenHash,
        idleLifetimeSeconds: member.idleLifetimeSeconds,
        entry: { action: "kitchen-opened", detail: null },
        designId,
        subjectAccountId: null,
      };
    }

    it("stamps occurred_at with the database's clock, which the insert never names", async () => {
      const member = await signIn(organizationA());
      await store().record(recordFor(member));

      const rows = await sql()`
        select (occurred_at between now() - interval '2 minutes' and now()) as is_just_now
        from staff_audit_events where actor_account_id = ${member.accountId}
      `;

      expect(rows).toEqual([{ is_just_now: true }]);
    });

    it("stores the status change's detail as a JSON object of its two codes", async () => {
      const member = await signIn(organizationA());
      await store().record({
        ...recordFor(member),
        entry: {
          action: "status-changed",
          detail: { from: "new", to: "offer-sent" },
        },
      });

      const rows = await sql()`
        select jsonb_typeof(detail) as kind, detail ->> 'from' as from_code, detail ->> 'to' as to_code,
          (select array_agg(key order by key) from jsonb_object_keys(detail) as key) as keys
        from staff_audit_events where actor_account_id = ${member.accountId}
      `;

      expect(rows).toEqual([
        {
          kind: "object",
          from_code: "new",
          to_code: "offer-sent",
          keys: ["from", "to"],
        },
      ]);
    });

    describe("a session that is not live by one of the four conditions writes no row", () => {
      const NOT_LIVE: readonly (readonly [
        string,
        (tokenHash: string, accountId: string) => Promise<unknown>,
      ])[] = [
        [
          "its absolute expiry has passed",
          (tokenHash) =>
            sql()`update account_sessions set absolute_expires_at = now() - interval '1 second' where token_hash = ${tokenHash}`,
        ],
        [
          "it was last seen longer ago than the operator's idle lifetime",
          (tokenHash) =>
            sql()`update account_sessions set last_seen_at = now() - ${OPERATOR_IDLE_SECONDS + 60} * interval '1 second' where token_hash = ${tokenHash}`,
        ],
        [
          "the account changed its password after the session was created",
          (_tokenHash, accountId) =>
            sql()`update accounts set password_changed_at = now() + interval '1 minute' where id = ${accountId}`,
        ],
      ];

      it.each(NOT_LIVE)("when %s", async (_label, spoil) => {
        const member = await signIn(organizationA());
        await spoil(member.sessionTokenHash, member.accountId);

        const failure = await rejectionOf(store().record(recordFor(member)));

        expect(failure).toMatchObject({ failure: "not-recorded" });
        const rows =
          await sql()`select id from staff_audit_events where actor_account_id = ${member.accountId}`;
        expect(rows).toHaveLength(0);
      });

      it("while a session just inside its idle lifetime still writes", async () => {
        const member = await signIn(organizationA());
        await sql()`update account_sessions set last_seen_at = now() - ${OPERATOR_IDLE_SECONDS - 60} * interval '1 second' where token_hash = ${member.sessionTokenHash}`;

        await store().record(recordFor(member));

        const rows =
          await sql()`select id from staff_audit_events where actor_account_id = ${member.accountId}`;
        expect(rows).toHaveLength(1);
      });
    });

    describe("inside a caller's batch", () => {
      it("rolls the caller's write back when the session is not live, with the statement's own SQLSTATE", async () => {
        const member = await signIn(organizationA());
        const { build, siblingId } = batchOf(member, "0".repeat(64));

        const failure = await rejectionOf(
          executor().queryAll(build, { repeat: "never" }),
        );

        expect(failure).toBeInstanceOf(ScopedExecutorError);
        expect((failure as ScopedExecutorError).cause).toMatchObject({
          code: DIVISION_BY_ZERO,
        });
        expect(
          staffAuditStoreErrorFrom("record a staff audit event", failure)
            .failure,
        ).toBe("not-recorded");
        const rows =
          await sql()`select id from staff_audit_events where id = ${siblingId}`;
        expect(rows).toHaveLength(0);
      });

      it("commits the caller's write and exactly one audit row, stamped with the executor's organization, when the session is live", async () => {
        const member = await signIn(organizationA());
        const { build, siblingId } = batchOf(member, member.sessionTokenHash);

        const results = await executor().queryAll(build, { repeat: "never" });

        requireOneAuditRowInserted(results[1]);
        const rows = await sql()`
          select organization_id::text as organization_id from staff_audit_events where id = ${siblingId}
        `;
        expect(rows).toEqual([{ organization_id: String(organizationA()) }]);
        const audit = await sql()`
          select action, organization_id::text as organization_id
          from staff_audit_events where actor_account_id = ${member.accountId} and id <> ${siblingId}
        `;
        expect(audit).toEqual([
          {
            action: "kitchen-opened",
            organization_id: String(organizationA()),
          },
        ]);
      });

      it("is not live for a session of another organization: the batch aborts and the caller's write is not made", async () => {
        const member = await signIn(organizations.b);
        const { build, siblingId } = batchOf(member, member.sessionTokenHash);

        const failure = await rejectionOf(
          executor().queryAll(build, { repeat: "never" }),
        );

        expect(
          staffAuditStoreErrorFrom("record a staff audit event", failure)
            .failure,
        ).toBe("not-recorded");
        const rows =
          await sql()`select id from staff_audit_events where id = ${siblingId}`;
        expect(rows).toHaveLength(0);
      });

      /** A caller's write (a plain event row stands in for a note) followed by the audit statement, in one batch. */
      function batchOf(member: StaffMember, sessionTokenHash: string) {
        const siblingId = nanoid();
        const prepared = prepareStaffAuditRecord({
          ...recordFor(member),
          sessionTokenHash,
        });
        return {
          siblingId,
          build: (scope: StatementScope<NeonStatement>) => [
            scope.sql`
              insert into staff_audit_events (id, actor_account_id, action, design_id, organization_id)
              values (${siblingId}, ${member.accountId}, 'note-added', ${nanoid()}, ${scope.organizationId}::bigint)
            `,
            staffAuditInsertStatement(scope, prepared),
          ],
        };
      }
    });

    describe("a row stamped infinity or -infinity (a script around the store could write one)", () => {
      it("is listed, as the latest or earliest instant a Date holds, and the page does not fail", async () => {
        const member = await signIn(organizationA());
        const plantedAt = async (stamp: string) => {
          const id = nanoid();
          await sql()`
            insert into staff_audit_events (id, occurred_at, actor_account_id, action, organization_id)
            values (${id}, ${stamp}::timestamptz, ${member.accountId}, 'kitchen-opened', ${organizationA()}::bigint)
          `;
          return id;
        };
        const latest = await plantedAt("infinity");
        const earliest = await plantedAt("-infinity");

        const page = await store().page(
          {
            actorAccountId: member.accountId,
            action: null,
            occurredFrom: null,
            occurredBefore: null,
            page: 1,
          },
          "sent-or-owned",
        );

        expect(page.total).toBe(2);
        expect(
          page.events.map(({ id, occurredAt }) => [id, occurredAt.getTime()]),
        ).toEqual([
          [latest, 8.64e15],
          [earliest, -8.64e15],
        ]);
      });
    });

    describe("a finite stamp past what a Date holds (the server holds years up to 294276)", () => {
      it("is listed as the latest instant a Date holds, and does not fail page 1 or read as an Invalid Date", async () => {
        const member = await signIn(organizationA());
        const id = nanoid();
        await sql()`
          insert into staff_audit_events (id, occurred_at, actor_account_id, action, organization_id)
          values (${id}, '290000-01-01 00:00:00+00'::timestamptz, ${member.accountId}, 'kitchen-opened',
            ${organizationA()}::bigint)
        `;

        const page = await store().page(
          {
            actorAccountId: member.accountId,
            action: null,
            occurredFrom: null,
            occurredBefore: null,
            page: 1,
          },
          "sent-or-owned",
        );

        expect(
          page.events.map((event) => [event.id, event.occurredAt.getTime()]),
        ).toEqual([[id, 8.64e15]]);
      });
    });

    describe("the page does not carry what the client keeps private", () => {
      it("reads neither the client's postal address nor phone", async () => {
        const world = await newWorld();
        const actor = await world.aStaffMember();
        const client = await world.aClient();
        const kitchen = await world.aKitchen({ client, name: "Casa" });
        await world.plantEvent({
          occurredAt: new Date(),
          actorAccountId: actor.accountId,
          action: "kitchen-opened",
          designId: kitchen.designId,
          subjectAccountId: client.accountId,
        });

        const page = await store().page(
          {
            actorAccountId: actor.accountId,
            action: null,
            occurredFrom: null,
            occurredBefore: null,
            page: 1,
          },
          "sent-or-owned",
        );

        const text = JSON.stringify(page);
        expect(text).toContain(client.email);
        expect(text).not.toContain(ADDRESS_MARKER);
        expect(text).not.toContain(PHONE_MARKER);
      });
    });
  });
});
