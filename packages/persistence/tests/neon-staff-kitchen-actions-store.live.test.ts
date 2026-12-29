import { neon } from "@neondatabase/serverless";
import { nanoid } from "nanoid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { NeonStaffKitchenActionsStore } from "../src/neon-staff-kitchen-actions-store.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  addNoteStatement,
  saveStatusStatement,
  unhideStatement,
} from "../src/staff-kitchen-actions-statements.js";
import { staffAuditInsertStatement } from "../src/neon-staff-audit-store.js";
import { prepareStaffAuditRecord } from "../src/staff-audit-store.js";
import type { PreparedStaffAuditRecord } from "../src/staff-audit-store.js";
import {
  ACTIONS_ROW_TABLES,
  plantAccountIn,
  plantKitchenIn,
  plantRequestStateIn,
  plantSessionIn,
  plantShareLinkIn,
  readActionRowsIn,
} from "./support/contact-and-staff-organization-rows.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  describeStaffKitchenActionsStoreContract,
  describeStaffKitchenActionsStoreTwoOrganizationContract,
} from "./support/staff-kitchen-actions-store-contract.js";
import type {
  ActionsWorld,
  ClientAccount,
  OrganizationActionsWorld,
  StaffMember,
} from "./support/staff-kitchen-actions-store-contract.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file writes rows under ids only it makes and needs the schema intact while it does.
holdSharedTestSchemaLock();

const SUITE_NAME = "NeonStaffKitchenActionsStore (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * `NeonStaffKitchenActionsStore` against the test database, with the contract the fake also passes. The store runs over
 * the test database's **owner** credential, which holds every privilege; what this file proves is what the statements
 * do with rows, and not what the application role is granted (the privilege test reads that from the catalog).
 *
 * A Neon HTTP statement commits, so nothing here can be rolled back by the file. Every row this file writes belongs to
 * one of two organizations it makes for itself (ids from 3, never organization 2) and carries that organization's id,
 * and `afterAll` deletes those organizations' rows and the organizations themselves, on the test database alone
 * (ADR 0151). The audit rows are found by their actor, who is always one of those organizations' accounts.
 */
const SLUG_MARKER = "w5-actions-live-";
const IDLE_LIFETIMES = {
  client: 2_592_000,
  operator: 43_200,
  administrator: 43_200,
};
const DIVISION_BY_ZERO = "22012";
const INTEGER_OUT_OF_RANGE = "22003";
const LOGARITHM_OF_ZERO = "2201E";
const ZERO_TO_A_NEGATIVE_POWER = "2201F";

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  /** The test database's owner credential, opened per use: a skipped describe still runs this body. */
  const sql = () => neon(liveTestDatabaseUrl);
  let organizations: TestOrganizationPair;
  const executorOf = (organization: OrganizationId) =>
    openScopedExecutor(organization, liveTestDatabaseUrl);
  const executor = () => executorOf(organizations.a);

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
      ACTIONS_ROW_TABLES,
    );
  });

  async function insertAccount(
    organization: OrganizationId,
    role: "client" | "operator",
  ): Promise<{ accountId: string; email: string }> {
    return plantAccountIn(liveTestDatabaseUrl, organization, {
      role,
      name: null,
    });
  }

  async function signIn(organization: OrganizationId): Promise<StaffMember> {
    const { accountId, email } = await insertAccount(organization, "operator");
    const sessionTokenHash = await plantSessionIn(
      liveTestDatabaseUrl,
      organization,
      accountId,
    );
    return {
      accountId,
      email,
      session: { sessionTokenHash, idleLifetimeSeconds: IDLE_LIFETIMES },
    };
  }

  function worldOf(organization: OrganizationId): OrganizationActionsWorld {
    const signInHere = () => signIn(organization);
    return {
      store: new NeonStaffKitchenActionsStore(executorOf(organization)),
      aStaffMember: signInHere,
      async aStaffMemberWhoseSessionIsRevoked() {
        const member = await signInHere();
        await sql()`update account_sessions set revoked_at = now() where token_hash = ${member.session.sessionTokenHash}`;
        return member;
      },
      async aClient(): Promise<ClientAccount> {
        return insertAccount(organization, "client");
      },
      aKitchen: (spec) =>
        plantKitchenIn(liveTestDatabaseUrl, organization, {
          accountId: spec.client?.accountId ?? null,
          isSent: spec.isSent ?? false,
          isHidden: spec.isHidden ?? false,
          isDeletedByClient: spec.isDeletedByClient ?? false,
        }),
      aStoredStatus: ({ designId, status, changedBy }) =>
        plantRequestStateIn(liveTestDatabaseUrl, organization, {
          designId,
          status,
          changedByAccountId: changedBy.accountId,
        }),
      async notesOf(designId) {
        const rows = await sql()`
          select id, author_account_id, body from design_notes
          where design_id = ${designId} and organization_id = ${organization}::bigint
          order by created_at desc, id desc
        `;
        return rows.map((row) => ({
          id: row["id"] as string,
          authorAccountId: row["author_account_id"] as string,
          text: row["body"] as string,
        }));
      },
      async statusRowOf(designId) {
        const rows = await sql()`
          select status, changed_by_account_id,
            floor(extract(epoch from changed_at) * 1000)::bigint::text as changed_ms
          from design_request_states where design_id = ${designId} and organization_id = ${organization}::bigint
        `;
        const [row] = rows;
        return row === undefined
          ? null
          : {
              status: row["status"] as string,
              changedByAccountId: row["changed_by_account_id"] as string,
              changedAtMs: Number(row["changed_ms"]),
            };
      },
      async isHidden(designId) {
        const rows =
          await sql()`select (hidden_by_client_at is not null) as is_hidden from designs where id = ${designId} and organization_id = ${organization}::bigint`;
        return rows[0]?.["is_hidden"] === true;
      },
      async updatedAtMsOf(designId) {
        const rows = await sql()`
          select floor(extract(epoch from updated_at) * 1000)::bigint::text as updated_ms from designs
          where id = ${designId} and organization_id = ${organization}::bigint
        `;
        return Number(rows[0]?.["updated_ms"]);
      },
      async auditEventsOf(actorAccountId) {
        const rows = await sql()`
          select action, design_id, (detail is null) as is_detail_sql_null, detail
          from staff_audit_events
          where actor_account_id = ${actorAccountId} and organization_id = ${organization}::bigint
          order by occurred_at, id
        `;
        return rows.map((row) => ({
          action: row["action"] as string,
          designId: row["design_id"] as string | null,
          isDetailSqlNull: row["is_detail_sql_null"] as boolean,
          detail: row["detail"] as unknown,
        }));
      },
      everyStoredRow: () => readActionRowsIn(liveTestDatabaseUrl, organization),
    };
  }

  const newWorld = (): Promise<ActionsWorld> =>
    Promise.resolve(worldOf(organizations.a));
  const signInA = () => signIn(organizations.a);

  describeStaffKitchenActionsStoreContract(
    "NeonStaffKitchenActionsStore",
    newWorld,
  );

  describeStaffKitchenActionsStoreTwoOrganizationContract(
    "NeonStaffKitchenActionsStore",
    () =>
      Promise.resolve({
        a: worldOf(organizations.a),
        b: worldOf(organizations.b),
      }),
  );

  describe("what only the database can show", () => {
    function preparedSessionOf(
      member: StaffMember,
      designId: string,
    ): PreparedStaffAuditRecord {
      return prepareStaffAuditRecord({
        sessionTokenHash: member.session.sessionTokenHash,
        idleLifetimeSeconds: member.session.idleLifetimeSeconds,
        entry: { action: "note-added", detail: null },
        designId,
        subjectAccountId: null,
      });
    }

    /** The SQLSTATE the executor kept in its error's `cause` (ADR 0146). */
    async function sqlstateOf(pending: PromiseLike<unknown>): Promise<unknown> {
      const failure = await rejectionOf(pending);
      return (failure as { cause?: { code?: unknown } }).cause?.code;
    }

    it("stamps a note with the database's clock and a status with the literal now()", async () => {
      const world = await newWorld();
      const staff = await signInA();
      const designId = await world.aKitchen({
        client: await world.aClient(),
        isSent: true,
      });

      await world.store.addNote({
        session: staff.session,
        designId,
        text: "n",
        visibility: "sent-or-owned",
      });
      await world.store.setStatus({
        session: staff.session,
        designId,
        status: "contacted",
        seenStatus: "new",
        visibility: "sent-or-owned",
      });

      const rows = await sql()`
        select
          (select created_at between now() - interval '2 minutes' and now() from design_notes where design_id = ${designId}) as is_note_just_now,
          (select changed_at between now() - interval '2 minutes' and now() from design_request_states where design_id = ${designId}) as is_status_just_now
      `;
      expect(rows).toEqual([
        { is_note_just_now: true, is_status_just_now: true },
      ]);
    });

    it("restamps the status row on a later change, with the database's clock", async () => {
      const world = await newWorld();
      const staff = await signInA();
      const designId = await world.aKitchen({
        client: await world.aClient(),
        isSent: true,
      });
      await world.aStoredStatus({
        designId,
        status: "new",
        changedBy: staff,
      });
      await sql()`update design_request_states set changed_at = '2000-01-01T00:00:00Z' where design_id = ${designId}`;

      await world.store.setStatus({
        session: staff.session,
        designId,
        status: "closed",
        seenStatus: "new",
        visibility: "sent-or-owned",
      });

      const rows = await sql()`
        select changed_at > now() - interval '2 minutes' as is_just_now from design_request_states where design_id = ${designId}
      `;
      expect(rows).toEqual([{ is_just_now: true }]);
    });

    it.each([
      ["infinity", 8.64e15],
      ["-infinity", -8.64e15],
      ["1900-01-01T00:00:00Z", Date.UTC(1900, 0, 1)],
    ])(
      "reads a status stamped %s, which a script around the store could write, as an instant and does not fail",
      async (stamp, expectedMs) => {
        const world = await newWorld();
        const staff = await signInA();
        const designId = await world.aKitchen({
          client: await world.aClient(),
          isSent: true,
        });
        await world.aStoredStatus({
          designId,
          status: "closed",
          changedBy: staff,
        });
        await sql()`update design_request_states set changed_at = ${stamp}::timestamptz where design_id = ${designId}`;

        const result = await world.store.setStatus({
          session: staff.session,
          designId,
          status: "closed",
          seenStatus: "closed",
          visibility: "sent-or-owned",
        });

        expect(result).toMatchObject({
          kind: "unchanged",
          current: { at: new Date(expectedMs) },
        });
      },
    );

    it("leaves an active share link on a hidden kitchen active after the unhide: the unhide writes the kitchen's hide alone", async () => {
      const world = await newWorld();
      const staff = await signInA();
      const designId = await world.aKitchen({
        client: await world.aClient(),
        isSent: true,
        isHidden: true,
      });
      const tokenHash = await plantShareLinkIn(
        liveTestDatabaseUrl,
        organizations.a,
        designId,
      );

      const result = await world.store.unhide({
        session: staff.session,
        designId,
        visibility: "sent-or-owned",
      });

      const links = await sql()`
        select (revoked_at is null) as is_active from design_share_links where token_hash = ${tokenHash}
      `;
      expect(result).toEqual({ kind: "unhidden" });
      expect(links).toEqual([{ is_active: true }]);
    });

    it("rolls the caller's write back when the audit statement raises, so a note never outlives its audit row", async () => {
      const world = await newWorld();
      const staff = await signInA();
      const gone = await signInA();
      await sql()`update account_sessions set revoked_at = now() where token_hash = ${gone.session.sessionTokenHash}`;
      const designId = await world.aKitchen({
        client: await world.aClient(),
        isSent: true,
      });

      const code = await sqlstateOf(
        executor().queryAll((scope) => [
          addNoteStatement(scope, {
            noteId: nanoid(),
            designId,
            text: "orphan",
            session: preparedSessionOf(staff, designId),
            visibility: "sent-or-owned",
          }),
          staffAuditInsertStatement(scope, preparedSessionOf(gone, designId)),
        ]),
      );

      expect(code).toBe(DIVISION_BY_ZERO);
      expect(await world.notesOf(designId)).toEqual([]);
    });

    it("raises the dedicated SQLSTATE of each reason a write changes nothing, and none on the call that changes something", async () => {
      const world = await newWorld();
      const staff = await signInA();
      const client = await world.aClient();
      const hidden = await world.aKitchen({
        client,
        isSent: true,
        isHidden: true,
      });
      const run = executor();

      const first = await run.queryAll((scope) => [
        unhideStatement(scope, hidden, "sent-or-owned"),
      ]);
      const second = await sqlstateOf(
        run.queryAll((scope) => [
          unhideStatement(scope, hidden, "sent-or-owned"),
        ]),
      );
      const unknown = await sqlstateOf(
        run.queryAll((scope) => [
          unhideStatement(scope, nanoid(), "sent-or-owned"),
        ]),
      );
      const draft = await world.aKitchen({ client, isSent: false });
      const unsent = await sqlstateOf(
        run.queryAll((scope) => [
          saveStatusStatement(scope, {
            designId: draft,
            status: "contacted",
            expectedStored: null,
            session: preparedSessionOf(staff, draft),
            visibility: "sent-or-owned",
          }),
        ]),
      );
      const sent = await world.aKitchen({ client, isSent: true });
      await world.aStoredStatus({
        designId: sent,
        status: "closed",
        changedBy: staff,
      });
      const moved = await sqlstateOf(
        run.queryAll((scope) => [
          saveStatusStatement(scope, {
            designId: sent,
            status: "contacted",
            expectedStored: "new",
            session: preparedSessionOf(staff, sent),
            visibility: "sent-or-owned",
          }),
        ]),
      );
      const insertMoved = await sqlstateOf(
        run.queryAll((scope) => [
          saveStatusStatement(scope, {
            designId: sent,
            status: "contacted",
            expectedStored: null,
            session: preparedSessionOf(staff, sent),
            visibility: "sent-or-owned",
          }),
        ]),
      );

      expect(first).toHaveLength(1);
      expect([second, unknown, unsent, moved, insertMoved]).toEqual([
        LOGARITHM_OF_ZERO,
        INTEGER_OUT_OF_RANGE,
        LOGARITHM_OF_ZERO,
        ZERO_TO_A_NEGATIVE_POWER,
        ZERO_TO_A_NEGATIVE_POWER,
      ]);
      expect(await world.statusRowOf(sent)).toMatchObject({ status: "closed" });
    });

    it("leaves a status the caller did not read alone: a row that appeared meanwhile is not overwritten", async () => {
      const world = await newWorld();
      const staff = await signInA();
      const designId = await world.aKitchen({
        client: await world.aClient(),
        isSent: true,
      });
      await world.aStoredStatus({
        designId,
        status: "contacted",
        changedBy: staff,
      });

      const code = await sqlstateOf(
        executor().queryAll((scope) => [
          saveStatusStatement(scope, {
            designId,
            status: "closed",
            expectedStored: null,
            session: preparedSessionOf(staff, designId),
            visibility: "sent-or-owned",
          }),
        ]),
      );

      expect(code).toBe(ZERO_TO_A_NEGATIVE_POWER);
      expect(await world.statusRowOf(designId)).toMatchObject({
        status: "contacted",
      });
    });
  });
});
