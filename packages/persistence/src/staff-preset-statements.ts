import type { PresetAuditEntry } from "@lemnaria/configurator-domain";

import type { StatementTag } from "./preset-statements.js";
import { sessionStatementInputOf } from "./staff-kitchen-actions-statements.js";
import type { StaffActingSession } from "./staff-kitchen-actions-store.js";
import { STAFF_PRESET_LIST_CEILING } from "./staff-preset-store.js";

/**
 * The staff preset store's statements, written once, here: the Neon store sends them and the privilege test plans them.
 *
 * **The live predicate.** A preset is live while it is published or hidden. A tagged template turns a `${...}` into a
 * bound value, so this constant cannot be interpolated: each statement writes the same words in its own text, and a
 * statements test fails the moment one drifts from it or omits it. Every statement of this module names it, so a
 * widening or narrowing of what staff see is one constant and one test.
 */
export const PRESET_IS_LIVE_SQL = "status in ('published','hidden')";

/** One more than the list answers, so a library past `STAFF_PRESET_LIST_CEILING` is told from one that fills it. */
export const STAFF_PRESET_LIST_LIMIT = STAFF_PRESET_LIST_CEILING + 1;

/** What a statement needs to write one audit row beside its change: the row's id, and the entry the domain read. */
export interface PresetAuditInput {
  readonly eventId: string;
  readonly entry: PresetAuditEntry;
}

export interface SetVisibilityStatementInput {
  readonly session: StaffActingSession;
  readonly presetId: string;
  readonly status: "published" | "hidden";
  readonly audit: PresetAuditInput;
}

export interface MoveStatementInput {
  readonly session: StaffActingSession;
  /** Every live id in the order the person saw. */
  readonly expectedOrder: readonly string[];
  /** The same ids in the order asked for. */
  readonly nextOrder: readonly string[];
  readonly audit: PresetAuditInput;
}

export interface MoveSettleStatementInput {
  readonly session: StaffActingSession;
  readonly nextOrder: readonly string[];
  /** The id of the audit row the first pass writes. */
  readonly eventId: string;
}

/**
 * The list: every live preset in the one order Step 1 uses, `PRESET_ORDER_SQL`, so a row's place here is its `#n`. It
 * selects neither the document nor the image bytes.
 */
export function listLiveStatement<Statement>(
  sql: StatementTag<Statement>,
): Statement {
  return sql`
    select id, shape, wall_a_mm, wall_b_mm, wall_c_mm, height_mm, typed_name, thumbnail_type, status
    from presets
    where status in ('published','hidden')
    order by sort_position asc nulls last, created_at desc, id
    limit ${STAFF_PRESET_LIST_LIMIT}::integer
  `;
}

/** The image alone, of a published or a hidden preset. It is a read, so it writes no audit row. */
export function loadLiveImageStatement<Statement>(
  sql: StatementTag<Statement>,
  presetId: string,
): Statement {
  return sql`
    select encode(thumbnail, 'hex') as thumbnail_hex, thumbnail_type
    from presets
    where id = ${presetId} and status in ('published','hidden')
  `;
}

/**
 * First of a move: waits for and takes the row lock of every live preset, in `id` order, so two movers cannot deadlock.
 * The statements after it, in the same transaction, then start from the order the last mover committed: under READ
 * COMMITTED a statement reads the rows as of its own start, which is after this one's lock was granted. It writes
 * nothing, so it is not gated on the session, and `select ... for update` needs only the column grant `UPDATE` gives.
 */
export function lockLivePresetsStatement<Statement>(
  sql: StatementTag<Statement>,
): Statement {
  return sql`
    select id
    from presets
    where status in ('published','hidden')
    order by id
    for update
  `;
}

/**
 * Hides or shows one preset, with the audit row in the same statement. The actor is the account of the live session the
 * hash names (the audit store's own predicate, written out because a tagged template cannot be interpolated into
 * another; a statements test compares the copies word for word). The update names `status` alone, and only when it
 * changes it, on a live preset, for a live session.
 *
 * A call that changes nothing inserts nothing. The final select raises 22012 when no live session stands behind the
 * call, wherever the preset is, and when the number of rows changed is not the number of audit rows written, so a change
 * cannot commit without its row.
 */
export function setVisibilityStatement<Statement>(
  sql: StatementTag<Statement>,
  input: SetVisibilityStatementInput,
): Statement {
  const { presetId, status, audit } = input;
  const { sessionTokenHash, lifetimes } = sessionStatementInputOf(
    input.session,
  );
  const detail = JSON.stringify(audit.entry.detail);
  return sql`
    with actor as (
      select s.account_id
      from account_sessions s
      join accounts a on a.id = s.account_id
      where s.token_hash = ${sessionTokenHash}
        and s.revoked_at is null
        and s.absolute_expires_at > now()
        and s.created_at >= a.password_changed_at
        and s.last_seen_at
          + ((${lifetimes}::jsonb ->> a.role)::double precision * interval '1 second') > now()
    ),
    changed as (
      update presets
      set status = ${status}::text
      where id = ${presetId}
        and status <> ${status}::text
        and status in ('published','hidden')
        and exists (select 1 from actor)
      returning id
    ),
    inserted as (
      insert into staff_audit_events (id, actor_account_id, action, design_id, subject_account_id, detail)
      select ${audit.eventId}::text, a.account_id, ${audit.entry.action}::text, null::text, null::text, ${detail}::jsonb
      from actor a
      where exists (select 1 from changed)
      returning id
    )
    select
      (select count(*) from changed)::int as changed_count,
      exists (select 1 from presets where id = ${presetId} and status in ('published','hidden')) as is_present,
      1 / (case when exists (select 1 from actor) then 1 else 0 end) as session_live,
      1 / (case when (select count(*) from changed) = (select count(*) from inserted) then 1 else 0 end) as audited
  `;
}

/**
 * Second of a move, and the first of its two renumbering passes (the position index is unique and cannot be deferred, so
 * a single update that swaps two positions would collide halfway). Compares the live order with the order the person
 * saw, in SQL, because the rows it reads are those of its own start, after the lock. Only on a match it sets the
 * `sort_position` of every listed preset to null, which the index ignores, and writes the audit row. There is no offset to
 * add, so no stray position can overflow it, and the next move heals one.
 *
 * It writes nothing when the order is not the one seen, when the move changes nothing, and when no live session stands
 * behind the call. Its final select raises 22012 when there is no live session, when the rows cleared are not all the
 * listed ones exactly when the order matched, and when something was cleared without exactly one audit row.
 */
export function moveShiftStatement<Statement>(
  sql: StatementTag<Statement>,
  input: MoveStatementInput,
): Statement {
  const { expectedOrder, nextOrder, audit } = input;
  const { sessionTokenHash, lifetimes } = sessionStatementInputOf(
    input.session,
  );
  const detail = JSON.stringify(audit.entry.detail);
  return sql`
    with actor as (
      select s.account_id
      from account_sessions s
      join accounts a on a.id = s.account_id
      where s.token_hash = ${sessionTokenHash}
        and s.revoked_at is null
        and s.absolute_expires_at > now()
        and s.created_at >= a.password_changed_at
        and s.last_seen_at
          + ((${lifetimes}::jsonb ->> a.role)::double precision * interval '1 second') > now()
    ),
    live_order as (
      select coalesce(array_agg(id order by sort_position asc nulls last, created_at desc, id), '{}'::text[]) as ids
      from presets
      where status in ('published','hidden')
    ),
    verdict as (
      select l.ids = ${expectedOrder}::text[] as is_current,
        ${expectedOrder}::text[] is distinct from ${nextOrder}::text[] as is_move
      from live_order l
    ),
    shifted as (
      update presets
      set sort_position = null
      from verdict v
      where id = any(${nextOrder}::text[])
        and status in ('published','hidden')
        and v.is_current
        and v.is_move
        and exists (select 1 from actor)
      returning id
    ),
    inserted as (
      insert into staff_audit_events (id, actor_account_id, action, design_id, subject_account_id, detail)
      select ${audit.eventId}::text, a.account_id, ${audit.entry.action}::text, null::text, null::text, ${detail}::jsonb
      from actor a
      where exists (select 1 from shifted)
      returning id
    )
    select v.is_current, v.is_move, (select count(*) from shifted)::int as shifted_count,
      1 / (case when exists (select 1 from actor) then 1 else 0 end) as session_live,
      1 / (case
        when (select count(*) from shifted) = (case when v.is_current and v.is_move then cardinality(${nextOrder}::text[]) else 0 end)
          and (case when exists (select 1 from shifted) then 1 else 0 end) = (select count(*) from inserted)
        then 1 else 0
      end) as audited
    from verdict v
  `;
}

/**
 * Last of a move: puts every listed preset on its place, 1..n. It acts only when the audit row of the first pass is
 * there and a live session stands behind the call. That row is written if and only if the first pass cleared the
 * positions, so it carries that verdict across statements that share no value. The row must be this transaction's own:
 * a row of that id written by another transaction would pass a test on the id alone, so the gate also compares the
 * row's `xmin` with `pg_current_xact_id()`.
 *
 * It raises 22012 when the row is there and the rows were not all placed. A session revoked between the passes
 * therefore rolls the first pass and its audit row back with the batch.
 */
export function moveSettleStatement<Statement>(
  sql: StatementTag<Statement>,
  input: MoveSettleStatementInput,
): Statement {
  const { nextOrder, eventId } = input;
  const { sessionTokenHash, lifetimes } = sessionStatementInputOf(
    input.session,
  );
  return sql`
    with actor as (
      select s.account_id
      from account_sessions s
      join accounts a on a.id = s.account_id
      where s.token_hash = ${sessionTokenHash}
        and s.revoked_at is null
        and s.absolute_expires_at > now()
        and s.created_at >= a.password_changed_at
        and s.last_seen_at
          + ((${lifetimes}::jsonb ->> a.role)::double precision * interval '1 second') > now()
    ),
    first_pass as (
      select exists (
        select 1 from staff_audit_events where id = ${eventId}::text and xmin = pg_current_xact_id()::xid
      ) as has_landed
    ),
    settled as (
      update presets
      set sort_position = array_position(${nextOrder}::text[], id)
      where id = any(${nextOrder}::text[])
        and status in ('published','hidden')
        and (select has_landed from first_pass)
        and exists (select 1 from actor)
      returning id
    )
    select (select count(*) from settled)::int as settled_count,
      1 / (case
        when not (select has_landed from first_pass)
          or (select count(*) from settled) = cardinality(${nextOrder}::text[])
        then 1 else 0
      end) as settled_all
  `;
}
