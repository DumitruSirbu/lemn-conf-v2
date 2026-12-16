import { randomBytes } from "node:crypto";

import type { NeonQueryFunction } from "@neondatabase/serverless";
import { nanoid } from "nanoid";

import { NeonStaffPresetStore } from "../../src/neon-staff-preset-store.js";
import { parseOrganizationId } from "../../src/organization-directory.js";
import type { OrganizationId } from "../../src/organization-directory.js";
import { openScopedExecutor } from "../../src/scoped-executor.js";
import type { StaffPresetStore } from "../../src/staff-preset-store.js";
import { PRESET_ORDER_SQL } from "../../src/preset-statements.js";
import { PRESET_IS_LIVE_SQL } from "../../src/staff-preset-statements.js";
import { capturedScopeOf } from "./captured-scope.js";
import { liveTestDatabaseUrl } from "./live-test-database.js";
import type { DeadSessionKind } from "./qa-m13-w1b-attack-contract.js";
import { rejectionOf } from "./rejection-of.js";
import {
  A_PNG_HEX,
  IDLE_LIFETIMES,
  PASSWORD_HASH,
  createdAtOfRank,
  wallColumnsOf,
} from "./staff-preset-fixtures.js";
import type { PresetSpec, StaffMember } from "./staff-preset-store-contract.js";
import type { KitchenPresetWorld } from "./staff-kitchen-preset-contract.js";

export const LIVE_TEST_TIMEOUT_MS = 180_000;
const POLL_INTERVAL_MS = 100;
const POLL_ATTEMPTS = 150;

export type LiveSql = () => NeonQueryFunction<false, false>;

/** Lemnaria, organization 2: the organization this world's inserts name, as the column has no default since `0055`. */
export const LEMNARIA_ORGANIZATION_ID = parseOrganizationId(2);

/** An executor over the live test database for Lemnaria's rows, which every pre-M18 live suite reads and writes. */
export function lemnariaStaffExecutor() {
  return openScopedExecutor(LEMNARIA_ORGANIZATION_ID, liveTestDatabaseUrl);
}

/** The staff preset store of Lemnaria over the live test database's owner credential. */
export function lemnariaStaffPresetStore(): NeonStaffPresetStore {
  return new NeonStaffPresetStore(lemnariaStaffExecutor());
}

/** The scope of an executor of Lemnaria, for a test that carries a builder's statements into a transaction of its own. */
export function liveScope() {
  return capturedScopeOf(lemnariaStaffExecutor());
}

export interface LivePresetsWorld extends KitchenPresetWorld {
  readonly organizationId: OrganizationId;
  readonly accountIds: readonly string[];
  readonly presetIds: string[];
}

export interface LiveWorldOptions {
  /** The test database's owner credential, opened per use. */
  readonly sql: LiveSql;
  readonly store: () => StaffPresetStore;
  /** Names the accounts this world makes, so a stray row is traceable to its file. */
  readonly emailPrefix: string;
  /** The organization every row this world makes names, and every read of it is of: Lemnaria's unless a test says. */
  readonly organizationId?: OrganizationId;
}

/**
 * A world over the test database. A Neon HTTP statement commits, so nothing can be rolled back: every preset, account,
 * session and audit row is made under an id minted here and `dispose` deletes them by those ids.
 */
export function newLivePresetsWorld({
  sql,
  store,
  emailPrefix,
  organizationId = LEMNARIA_ORGANIZATION_ID,
}: LiveWorldOptions): LivePresetsWorld {
  const accountIds: string[] = [];
  const presetIds: string[] = [];
  const designIds: string[] = [];
  let nextAgeRank = 0;

  async function signIn(): Promise<StaffMember> {
    const accountId = nanoid();
    accountIds.push(accountId);
    const email = `${emailPrefix}-${accountId.toLowerCase()}@example.invalid`;
    await sql()`
      insert into accounts (organization_id, id, email, email_normal_form, password_hash, role, locale,
        privacy_notice_version)
      values (${organizationId}::bigint, ${accountId}, ${email}, ${email}, ${PASSWORD_HASH}, 'operator', 'ro', '1')
    `;
    const sessionTokenHash = randomBytes(32).toString("hex");
    await sql()`
      insert into account_sessions (organization_id, token_hash, account_id, absolute_expires_at)
      values (${organizationId}::bigint, ${sessionTokenHash}, ${accountId}, now() + interval '30 days')
    `;
    return {
      accountId,
      session: { sessionTokenHash, idleLifetimeSeconds: IDLE_LIFETIMES },
    };
  }

  async function aDeadMember(kind: DeadSessionKind): Promise<StaffMember> {
    const member = await signIn();
    const { sessionTokenHash } = member.session;
    if (kind === "expired") {
      await sql()`update account_sessions set absolute_expires_at = now() - interval '1 second' where token_hash = ${sessionTokenHash}`;
    } else if (kind === "idle") {
      await sql()`update account_sessions set last_seen_at = now() - interval '13 hours' where token_hash = ${sessionTokenHash}`;
    } else {
      await sql()`update accounts set password_changed_at = now() + interval '1 minute' where id = ${member.accountId}`;
    }
    return member;
  }

  const world: LivePresetsWorld = {
    organizationId,
    accountIds,
    presetIds,
    store: store(),
    anotherStore: store,
    aStaffMember: signIn,
    aStaffMemberWhoseSessionIs: aDeadMember,
    async aStaffMemberWhoseSessionIsRevoked() {
      const member = await signIn();
      await world.revoke(member);
      return member;
    },
    async revoke(member) {
      await sql()`update account_sessions set revoked_at = now() where token_hash = ${member.session.sessionTokenHash}`;
    },
    async aPreset(spec: PresetSpec = {}) {
      const id = nanoid();
      presetIds.push(id);
      nextAgeRank += 1;
      const shape = spec.shape ?? "L";
      const [wallA, wallB, wallC] = wallColumnsOf(shape);
      const createdAt = createdAtOfRank(spec.ageRank ?? nextAgeRank);
      await sql()`
        insert into presets (organization_id, id, shape, wall_a_mm, wall_b_mm, wall_c_mm, height_mm, schema_version,
          design_document, typed_name, thumbnail, thumbnail_type, status, sort_position, created_at)
        values (${organizationId}::bigint, ${id}, ${shape}, ${wallA}::integer, ${wallB}::integer, ${wallC}::integer, 2600, 1, '{}'::jsonb,
          ${spec.typedName ?? null}::text, decode(${A_PNG_HEX}::text, 'hex'), 'image/png',
          ${spec.status ?? "published"}::text, ${spec.sortPosition ?? null}::integer, ${createdAt.toISOString()}::timestamptz)
      `;
      return id;
    },
    async storedPositions() {
      const rows = await sql().query(
        `select id, sort_position from presets where ${PRESET_IS_LIVE_SQL}`,
      );
      return new Map(
        rows.map((row) => [
          row["id"] as string,
          row["sort_position"] as number | null,
        ]),
      );
    },
    async untouchedColumns() {
      const rows = await sql().query(
        `select id, (to_jsonb(p) - 'status' - 'sort_position')::text as rest from presets p order by id`,
      );
      return new Map(
        rows.map((row) => [row["id"] as string, row["rest"] as string]),
      );
    },
    async statusOf(presetId) {
      const rows =
        await sql()`select status from presets where id = ${presetId}`;
      return rows[0]?.["status"] as "published" | "hidden" | undefined;
    },
    async contentOf(presetId) {
      const rows = await sql()`
        select content_revision, typed_name, thumbnail_type, encode(thumbnail, 'hex') as thumbnail_hex, finish,
          design_document #>> '{room,shape}' as document_shape
        from presets where id = ${presetId}
      `;
      const [row] = rows;
      if (row === undefined) return undefined;
      return {
        revision: row["content_revision"] as number,
        typedName: row["typed_name"] as string | null,
        thumbnailHex: row["thumbnail_hex"] as string,
        thumbnailType: row["thumbnail_type"] as string,
        finish: row["finish"] as unknown,
        documentShape: row["document_shape"] as string | null,
      };
    },
    async roomAndIdentityOf(presetId) {
      const rows = await sql()`
        select jsonb_build_object('id', id, 'shape', shape, 'a', wall_a_mm, 'b', wall_b_mm, 'c', wall_c_mm,
          'height', height_mm, 'createdAt', created_at)::text as columns
        from presets where id = ${presetId}
      `;
      return rows[0]?.["columns"] as string | undefined;
    },
    aDesignId() {
      const id = nanoid();
      designIds.push(id);
      return id;
    },
    async bindingRowsOf(designId) {
      const rows = await sql()`
        select preset_id, created_by_account_id from preset_working_copies where design_id = ${designId}
      `;
      return rows.map((row) => ({
        presetId: row["preset_id"] as string,
        createdByAccountId: row["created_by_account_id"] as string,
      }));
    },
    async removePreset(presetId) {
      await sql()`delete from presets where id = ${presetId}`;
    },
    async auditEventsOf(actorAccountId) {
      const rows = await sql()`
        select action, design_id, detail from staff_audit_events where actor_account_id = ${actorAccountId}
        order by occurred_at, id
      `;
      return rows.map((row) => ({
        action: row["action"] as string,
        designId: row["design_id"] as string | null,
        detail: row["detail"] as unknown,
      }));
    },
    async kitchenAuditRowsOf(designId) {
      const rows = await sql()`
        select actor_account_id, action, subject_account_id, detail from staff_audit_events
        where design_id = ${designId} order by occurred_at, id
      `;
      return rows.map((row) => ({
        actorAccountId: row["actor_account_id"] as string,
        action: row["action"] as string,
        subjectAccountId: row["subject_account_id"] as string | null,
        detail: row["detail"] as unknown,
      }));
    },
    keepForCleanup(presetId) {
      presetIds.push(presetId);
    },
    async dispose() {
      if (designIds.length > 0) {
        await sql()`delete from preset_working_copies where design_id = any(${designIds})`;
      }
      await sql()`delete from staff_audit_events where actor_account_id = any(${accountIds})`;
      await sql()`delete from presets where id = any(${presetIds})`;
      await sql()`delete from account_sessions where account_id = any(${accountIds})`;
      await sql()`delete from accounts where id = any(${accountIds})`;
    },
  };
  return world;
}

/** Every position the table holds, so a file can put back what its moves renumbered in rows it does not own. */
export async function positionsHeldBy(sql: LiveSql): Promise<{
  ids: string[];
  positions: number[];
}> {
  const rows =
    await sql()`select id, sort_position from presets where sort_position is not null`;
  return {
    ids: rows.map((row) => row["id"] as string),
    positions: rows.map((row) => row["sort_position"] as number),
  };
}

export async function restorePositions(
  sql: LiveSql,
  held: { ids: string[]; positions: number[] },
): Promise<void> {
  await sql()`update presets set sort_position = null where sort_position is not null`;
  await sql().query(
    `update presets set sort_position = held.place
     from unnest($1::text[], $2::integer[]) as held(id, place)
     where presets.id = held.id`,
    [held.ids, held.positions],
  );
}

/** The live presets' ids as the database orders them, which is the order Step 1 reads. */
export async function liveIdsInTheDatabasesOrder(
  sql: LiveSql,
  organizationId: OrganizationId = LEMNARIA_ORGANIZATION_ID,
): Promise<string[]> {
  const rows = await sql().query(
    `select id from presets where ${PRESET_IS_LIVE_SQL} and organization_id = $1::bigint order by ${PRESET_ORDER_SQL}`,
    [organizationId],
  );
  return rows.map((row) => row["id"] as string);
}

/** A staff member and `size` unplaced published presets, oldest first, with the order the database lists them in. */
export async function aLibraryInTheDatabase(
  sql: LiveSql,
  world: LivePresetsWorld,
  size: number,
) {
  const staff = await world.aStaffMember();
  const ids: string[] = [];
  for (let index = 0; index < size; index += 1) {
    ids.push(await world.aPreset({ ageRank: index }));
  }
  return {
    staff,
    ids,
    order: await liveIdsInTheDatabasesOrder(sql, world.organizationId),
  };
}

export function movedAudit(
  eventId: string,
  presetId: string,
  from: number,
  to: number,
) {
  return {
    eventId,
    entry: {
      action: "preset-moved" as const,
      detail: { presetId, from, to },
    },
  };
}

export async function sqlstateOf(
  pending: PromiseLike<unknown>,
): Promise<unknown> {
  return ((await rejectionOf(pending)) as { code?: unknown }).code;
}

/**
 * Waits until at least `count` sessions of the database wait on a lock, only those whose query matches `queryLike` when
 * it is given (another file queued on the schema lock waits too, so a caller that must see its own statement blocked
 * names it).
 */
export async function waitForBlockedWriters(
  sql: LiveSql,
  count: number,
  queryLike = "%",
): Promise<void> {
  for (let attempt = 0; attempt < POLL_ATTEMPTS; attempt += 1) {
    const waiting = await sql()`
      select count(*)::int as blocked from pg_stat_activity
      where datname = current_database() and wait_event_type = 'Lock' and pid <> pg_backend_pid()
        and query ilike ${queryLike}
    `;
    if ((waiting[0]?.["blocked"] as number) >= count) return;
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
  throw new Error("the writers never queued behind the lock");
}
