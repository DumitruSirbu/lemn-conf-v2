import { CURRENT_SCHEMA_VERSION } from "@lemnaria/configurator-domain";
import type { PresetAuditEntry } from "@lemnaria/configurator-domain";

import type { PresetToRecord } from "./preset-repository.js";
import { PRESET_LIBRARY_BOUND } from "./preset-statements.js";
import type { StatementScope } from "./scoped-executor.js";
import { sessionStatementInputOf } from "./staff-kitchen-actions-statements.js";
import type { StaffActingSession } from "./staff-kitchen-actions-store.js";
import { STAFF_PRESET_LIST_CEILING } from "./staff-preset-store.js";
import type {
  KitchenOfAPreset,
  PlannedReplacement,
} from "./staff-preset-store.js";

/**
 * The staff preset store's statements, written once, here: the Neon store sends them and the privilege test plans them.
 *
 * **The live predicate.** A preset is live while it is published or hidden. A tagged template turns a `${...}` into a
 * bound value, so this constant cannot be interpolated: each statement writes the same words in its own text, and a
 * statements test fails the moment one drifts from it or omits it. Every statement of this module names it, so a
 * widening or narrowing of what staff see is one constant and one test.
 *
 * **The organization (ADR 0197 decision 7).** Every builder takes the `StatementScope` an executor hands it, and names the
 * scope's organization on every tenant table it reads or writes: the presets and bindings, the audit rows, and the
 * session and account the actor is taken from (the liveness test is `NeonSessionStore.findLive`'s, then `and
 * s.organization_id = $org and a.organization_id = $org`, so a session of another organization is not live here). An
 * audit row names it as its last column. `id` and `design_id` are still global keys until the contract migration. Both
 * inserts say `on conflict do nothing` with no target, so a collision on any unique key reads as a row that was not
 * written, and what they read back names the organization, so another organization's row is never read as this one's.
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

export interface DeleteStatementInput {
  readonly session: StaffActingSession;
  readonly presetId: string;
  /** Every live id in the order the person saw, the preset included. */
  readonly expectedOrder: readonly string[];
  /** `expectedOrder` without the preset: the rows whose positions are cleared. */
  readonly remaining: readonly string[];
  readonly audit: PresetAuditInput;
}

export interface MoveSettleStatementInput {
  readonly session: StaffActingSession;
  /** The ids to place 1..n, in order: a move's new order, or a delete's `remaining`. */
  readonly nextOrder: readonly string[];
  /** The id of the audit row the first pass writes. */
  readonly eventId: string;
}

/**
 * The list: every live preset in the one order Step 1 uses, `PRESET_ORDER_SQL`, so a row's place here is its `#n`. It
 * selects neither the document nor the image bytes. It does select `finish` (`0032`), the copy of the finish the
 * generated name carries, so the card names a preset as Step 1 does without the document.
 */
export function listLiveStatement<Statement>(
  scope: StatementScope<Statement>,
): Statement {
  const { sql, organizationId } = scope;
  return sql`
    select id, shape, wall_a_mm, wall_b_mm, wall_c_mm, height_mm, typed_name, thumbnail_type, status, finish
    from presets
    where status in ('published','hidden') and organization_id = ${organizationId}::bigint
    order by sort_position asc nulls last, created_at desc, id
    limit ${STAFF_PRESET_LIST_LIMIT}::integer
  `;
}

/** The image alone, of a published or a hidden preset. It is a read, so it writes no audit row. */
export function loadLiveImageStatement<Statement>(
  scope: StatementScope<Statement>,
  presetId: string,
): Statement {
  const { sql, organizationId } = scope;
  return sql`
    select encode(thumbnail, 'hex') as thumbnail_hex, thumbnail_type
    from presets
    where id = ${presetId} and status in ('published','hidden') and organization_id = ${organizationId}::bigint
  `;
}

/**
 * One live preset's document, revision, `#n` and name from a single SELECT, so the revision an update is held to is the
 * revision of the document it was compared against. `position` is the rank in the list's own order over every live
 * preset (`listLiveStatement`'s), ranked by id alone; the document is read for the one row. A read: no audit row.
 */
export function loadLiveContentStatement<Statement>(
  scope: StatementScope<Statement>,
  presetId: string,
): Statement {
  const { sql, organizationId } = scope;
  return sql`
    select ranked.position, p.typed_name, p.content_revision, p.schema_version, p.design_document
    from (
      select id, row_number() over (order by sort_position asc nulls last, created_at desc, id)::int as position
      from presets
      where status in ('published','hidden') and organization_id = ${organizationId}::bigint
    ) as ranked
    join presets p on p.id = ranked.id and p.organization_id = ${organizationId}::bigint
    where ranked.id = ${presetId}
  `;
}

export interface ReplaceContentStatementInput {
  readonly plan: PlannedReplacement;
  readonly audit: PresetAuditInput;
}

/**
 * Replaces a preset's content in place, with the audit row in the same statement (ADR 0186 decision 7, plan P-12a and
 * P-12b). The update is the only thing that writes, and its `WHERE` is the whole gate:
 * - the preset is live, and its room columns are the document's own room (`is not distinct from` for walls B and C, which
 *   are null for a shape without them), so a room that differs changes no row;
 * - its `content_revision` is the one the editor was built from, so a stale edit changes no row;
 * - a live session stands behind the call, whose account is the audit row's actor.
 *
 * It sets the revision to one more, the typed name to what was sent (null clears it, `coalesce` would keep the old one),
 * and never a room column, `id`, `created_at`, `status` or `sort_position`. The final select names what a route needs to
 * tell the refusals apart, read as of the statement's start: a preset that is not live, a revision that is not the
 * expected one, a room that is not the document's. When none of the three is true and nothing changed, another edit
 * committed while this one waited on the row, and the store reads that as a changed revision. It raises 22012 when no
 * live session stands behind the call, and when the rows changed are not the audit rows written, so a change cannot commit
 * without its row.
 */
export function replaceContentStatement<Statement>(
  scope: StatementScope<Statement>,
  input: ReplaceContentStatementInput,
): Statement {
  const { sql, organizationId } = scope;
  const { plan, audit } = input;
  const { presetId, expectedRevision, room, thumbnailType } = plan;
  const { aMm, bMm, cMm } = room.walls;
  const { sessionTokenHash, lifetimes } = sessionStatementInputOf(plan.session);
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
        and s.organization_id = ${organizationId}::bigint and a.organization_id = ${organizationId}::bigint
    ),
    changed as (
      update presets
      set design_document = ${plan.documentJson}::jsonb,
        schema_version = ${CURRENT_SCHEMA_VERSION}::integer,
        typed_name = ${plan.typedName}::text,
        thumbnail = decode(${plan.thumbnailHex}::text, 'hex'),
        thumbnail_type = ${thumbnailType}::text,
        finish = ${plan.finishJson}::jsonb,
        content_revision = content_revision + 1
      where id = ${presetId}
        and status in ('published','hidden')
        and organization_id = ${organizationId}::bigint
        and shape = ${room.shape}::text
        and wall_a_mm = ${aMm}::integer
        and wall_b_mm is not distinct from ${bMm ?? null}::integer
        and wall_c_mm is not distinct from ${cMm ?? null}::integer
        and height_mm = ${room.heightMm}::integer
        and content_revision = ${expectedRevision}::integer
        and exists (select 1 from actor)
      returning content_revision
    ),
    inserted as (
      insert into staff_audit_events (id, actor_account_id, action, design_id, subject_account_id, detail, organization_id)
      select ${audit.eventId}::text, a.account_id, ${audit.entry.action}::text, null::text, null::text, ${detail}::jsonb,
        ${organizationId}::bigint
      from actor a
      where exists (select 1 from changed)
      returning id
    )
    select
      (select count(*) from changed)::int as changed_count,
      (select max(content_revision) from changed) as new_revision,
      exists (
        select 1 from presets
        where id = ${presetId} and status in ('published','hidden') and organization_id = ${organizationId}::bigint
      ) as is_present,
      exists (
        select 1 from presets
        where id = ${presetId} and status in ('published','hidden') and content_revision = ${expectedRevision}::integer
          and organization_id = ${organizationId}::bigint
      ) as is_revision_current,
      exists (
        select 1 from presets
        where id = ${presetId}
          and status in ('published','hidden')
          and shape = ${room.shape}::text
          and wall_a_mm = ${aMm}::integer
          and wall_b_mm is not distinct from ${bMm ?? null}::integer
          and wall_c_mm is not distinct from ${cMm ?? null}::integer
          and height_mm = ${room.heightMm}::integer
          and organization_id = ${organizationId}::bigint
      ) as is_room_the_documents,
      1 / (case when exists (select 1 from actor) then 1 else 0 end) as session_live,
      1 / (case when (select count(*) from changed) = (select count(*) from inserted) then 1 else 0 end) as audited
  `;
}

export interface RecordFromKitchenStatementInput {
  readonly session: StaffActingSession;
  /** The new preset's id, made once by the caller. */
  readonly presetId: string;
  readonly preset: PresetToRecord;
  readonly documentJson: string;
  /** `storedFinishJsonOf`'s value: the finish as JSON text, `null` for none. */
  readonly finishJson: string | null;
  readonly kitchen: KitchenOfAPreset;
  readonly audit: PresetAuditInput;
}

/**
 * Inserts a preset made from a customer's kitchen and its audit row in one statement (ADR 0186 decision 13, ADR 0173
 * P-L3-3). The insert is `insertUnlessHeldStatement`'s (`preset-statements.ts`), with its library bound and its words
 * (`has_room` counts live presets as `PRESET_IS_LIVE_SQL` does), and is gated on a live session as well: the actor test
 * is `NeonSessionStore.findLive`'s, written out. The audit row's actor is the account of that session, its `design_id`
 * the kitchen and its subject the kitchen's client, and it is written only for an inserted row. The final select
 * raises 22012 when no live session stands behind the call, and when the rows inserted are not the audit rows
 * written, so a preset cannot commit without its row. `is_library_full` is read as of the statement's start: no
 * room, nothing inserted, nothing audited and no raise. An id already held inserts nothing and is not the library
 * being full: the store reads it as an answer it cannot give, and never repeats the batch.
 */
export function recordFromKitchenStatement<Statement>(
  scope: StatementScope<Statement>,
  input: RecordFromKitchenStatementInput,
): Statement {
  const { sql, organizationId } = scope;
  const { presetId, preset, documentJson, finishJson, kitchen, audit } = input;
  const { shape, walls, heightMm, typedName, thumbnail, thumbnailType } =
    preset;
  const { sessionTokenHash, lifetimes } = sessionStatementInputOf(
    input.session,
  );
  const thumbnailHex = Buffer.from(thumbnail).toString("hex");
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
        and s.organization_id = ${organizationId}::bigint and a.organization_id = ${organizationId}::bigint
    ),
    room as (
      select count(*) < ${PRESET_LIBRARY_BOUND}::integer as has_room
      from presets
      where status in ('published','hidden') and organization_id = ${organizationId}::bigint
    ),
    inserted as (
      insert into presets (
        organization_id, id, shape, wall_a_mm, wall_b_mm, wall_c_mm, height_mm, schema_version, design_document,
        typed_name, thumbnail, thumbnail_type, finish
      )
      select
        ${organizationId}::bigint, ${presetId}, ${shape}, ${walls.aMm}::integer, ${walls.bMm ?? null}::integer,
        ${walls.cMm ?? null}::integer, ${heightMm}::integer, ${CURRENT_SCHEMA_VERSION}::integer, ${documentJson}::jsonb,
        ${typedName ?? null}::text, decode(${thumbnailHex}::text, 'hex'), ${thumbnailType},
        ${finishJson}::jsonb
      from room
      where room.has_room and exists (select 1 from actor)
      on conflict do nothing
      returning id
    ),
    audited as (
      insert into staff_audit_events (id, actor_account_id, action, design_id, subject_account_id, detail, organization_id)
      select ${audit.eventId}::text, a.account_id, ${audit.entry.action}::text, ${kitchen.designId}::text,
        ${kitchen.subjectAccountId}::text, ${detail}::jsonb,
        ${organizationId}::bigint
      from actor a
      where exists (select 1 from inserted)
      returning id
    )
    select
      (select count(*) from inserted)::int as inserted_count,
      (select count(*) from audited)::int as audited_count,
      (
        not (select has_room from room)
        and not exists (
          select 1 from presets where organization_id = ${organizationId}::bigint and id = ${presetId}
        )
      ) as is_library_full,
      1 / (case when exists (select 1 from actor) then 1 else 0 end) as session_live,
      1 / (case when (select count(*) from inserted) = (select count(*) from audited) then 1 else 0 end) as audited
  `;
}

export interface BindWorkingCopyStatementInput {
  readonly session: StaffActingSession;
  /** The design the server just minted for the preset. */
  readonly designId: string;
  readonly presetId: string;
}

/**
 * Binds a design to a live preset, under the account of the live session the hash names (the input has no account).
 * `on conflict do nothing` (no target) leaves a design's first binding. `is_preset_live` is read as of the statement's
 * start and `bound_count` is what the insert wrote, so a binding another call committed while this one waited on the key
 * reads as a count of zero with a live preset: already bound. The final select raises 22012 with no live session.
 */
export function bindWorkingCopyStatement<Statement>(
  scope: StatementScope<Statement>,
  input: BindWorkingCopyStatementInput,
): Statement {
  const { sql, organizationId } = scope;
  const { designId, presetId } = input;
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
        and s.organization_id = ${organizationId}::bigint and a.organization_id = ${organizationId}::bigint
    ),
    bound as (
      insert into preset_working_copies (organization_id, design_id, preset_id, created_by_account_id)
      select ${organizationId}::bigint, ${designId}::text, p.id, a.account_id
      from actor a
      join presets p on p.id = ${presetId} and p.status in ('published','hidden')
        and p.organization_id = ${organizationId}::bigint
      on conflict do nothing
      returning design_id
    )
    select
      (select count(*) from bound)::int as bound_count,
      exists (
        select 1 from presets
        where id = ${presetId} and status in ('published','hidden') and organization_id = ${organizationId}::bigint
      ) as is_preset_live,
      1 / (case when exists (select 1 from actor) then 1 else 0 end) as session_live
  `;
}

/**
 * The preset a design is the working copy of, when that preset is live: none for a design with no binding, and none for a
 * binding whose preset has since been deleted (the table has no foreign key, so the join is what makes it so). It is a
 * read, so it writes no audit row and asks no session.
 */
export function bindingOfStatement<Statement>(
  scope: StatementScope<Statement>,
  designId: string,
): Statement {
  const { sql, organizationId } = scope;
  return sql`
    select b.preset_id
    from preset_working_copies b
    join presets p on p.id = b.preset_id and p.status in ('published','hidden')
      and p.organization_id = ${organizationId}::bigint
    where b.design_id = ${designId} and b.organization_id = ${organizationId}::bigint
  `;
}

/**
 * First of a move: waits for and takes the row lock of every live preset, in `id` order, so two movers cannot deadlock.
 * The statements after it, in the same transaction, then start from the order the last mover committed: under READ
 * COMMITTED a statement reads the rows as of its own start, which is after this one's lock was granted. It writes
 * nothing, so it is not gated on the session, and `select ... for update` needs only the column grant `UPDATE` gives.
 */
export function lockLivePresetsStatement<Statement>(
  scope: StatementScope<Statement>,
): Statement {
  const { sql, organizationId } = scope;
  return sql`
    select id
    from presets
    where status in ('published','hidden') and organization_id = ${organizationId}::bigint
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
  scope: StatementScope<Statement>,
  input: SetVisibilityStatementInput,
): Statement {
  const { sql, organizationId } = scope;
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
        and s.organization_id = ${organizationId}::bigint and a.organization_id = ${organizationId}::bigint
    ),
    changed as (
      update presets
      set status = ${status}::text
      where id = ${presetId}
        and status <> ${status}::text
        and status in ('published','hidden')
        and organization_id = ${organizationId}::bigint
        and exists (select 1 from actor)
      returning id
    ),
    inserted as (
      insert into staff_audit_events (id, actor_account_id, action, design_id, subject_account_id, detail, organization_id)
      select ${audit.eventId}::text, a.account_id, ${audit.entry.action}::text, null::text, null::text, ${detail}::jsonb,
        ${organizationId}::bigint
      from actor a
      where exists (select 1 from changed)
      returning id
    )
    select
      (select count(*) from changed)::int as changed_count,
      exists (
        select 1 from presets
        where id = ${presetId} and status in ('published','hidden') and organization_id = ${organizationId}::bigint
      ) as is_present,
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
  scope: StatementScope<Statement>,
  input: MoveStatementInput,
): Statement {
  const { sql, organizationId } = scope;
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
        and s.organization_id = ${organizationId}::bigint and a.organization_id = ${organizationId}::bigint
    ),
    live_order as (
      select coalesce(array_agg(id order by sort_position asc nulls last, created_at desc, id), '{}'::text[]) as ids
      from presets
      where status in ('published','hidden') and organization_id = ${organizationId}::bigint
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
        and organization_id = ${organizationId}::bigint
        and v.is_current
        and v.is_move
        and exists (select 1 from actor)
      returning id
    ),
    inserted as (
      insert into staff_audit_events (id, actor_account_id, action, design_id, subject_account_id, detail, organization_id)
      select ${audit.eventId}::text, a.account_id, ${audit.entry.action}::text, null::text, null::text, ${detail}::jsonb,
        ${organizationId}::bigint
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
 * Second of a delete (after the lock, before `moveSettleStatement` with `remaining`): on a match of the live order with
 * the order seen it removes the one row, clears the others' positions and audits. `is_present` and `is_current` are read
 * at the statement's start, so a row it removes is still present to it. The `1 / 0` terms roll the batch back when no
 * session is live or the removed, cleared and audited counts are not 1, `remaining`'s length and 1 (0, 0 and 0 on no
 * match). No binding is deleted. For one preset, a session revoked between this statement and the settle still commits,
 * because this one already authorised and audited it.
 */
export function deleteAndClearStatement<Statement>(
  scope: StatementScope<Statement>,
  input: DeleteStatementInput,
): Statement {
  const { sql, organizationId } = scope;
  const { presetId, expectedOrder, remaining, audit } = input;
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
        and s.organization_id = ${organizationId}::bigint and a.organization_id = ${organizationId}::bigint
    ),
    live_order as (
      select coalesce(array_agg(id order by sort_position asc nulls last, created_at desc, id), '{}'::text[]) as ids
      from presets
      where status in ('published','hidden') and organization_id = ${organizationId}::bigint
    ),
    verdict as (
      select l.ids = ${expectedOrder}::text[] as is_current
      from live_order l
    ),
    removed as (
      delete from presets
      using verdict v
      where id = ${presetId}
        and status in ('published','hidden')
        and organization_id = ${organizationId}::bigint
        and v.is_current
        and exists (select 1 from actor)
      returning id
    ),
    cleared as (
      update presets
      set sort_position = null
      from verdict v
      where id = any(${remaining}::text[])
        and status in ('published','hidden')
        and organization_id = ${organizationId}::bigint
        and v.is_current
        and exists (select 1 from actor)
      returning id
    ),
    inserted as (
      insert into staff_audit_events (id, actor_account_id, action, design_id, subject_account_id, detail, organization_id)
      select ${audit.eventId}::text, a.account_id, ${audit.entry.action}::text, null::text, null::text, ${detail}::jsonb,
        ${organizationId}::bigint
      from actor a
      where exists (select 1 from removed)
      returning id
    )
    select v.is_current,
      exists (
        select 1 from presets
        where id = ${presetId} and status in ('published','hidden') and organization_id = ${organizationId}::bigint
      ) as is_present,
      (select count(*) from removed)::int as deleted_count,
      (select count(*) from cleared)::int as cleared_count,
      (select count(*) from inserted)::int as audited_count,
      1 / (case when exists (select 1 from actor) then 1 else 0 end) as session_live,
      1 / (case
        when (select count(*) from removed) = (case when v.is_current then 1 else 0 end)
          and (select count(*) from cleared) = (case when v.is_current then cardinality(${remaining}::text[]) else 0 end)
          and (select count(*) from inserted) = (case when v.is_current then 1 else 0 end)
        then 1 else 0
      end) as audited
    from verdict v
  `;
}

/**
 * Last of a move, and of a delete (with the delete's `remaining`): puts every listed preset on its place, 1..n. It acts
 * only when the audit row of the first pass is there and a live session stands behind the call. That row is written if
 * and only if the first pass cleared the positions, so it carries that verdict across statements that share no value.
 * The row must be this transaction's own: a row of that id written by another transaction would pass a test on the id
 * alone, so the gate also compares the row's `xmin` with `pg_current_xact_id()`.
 *
 * It raises 22012 when the row is there and the rows were not all placed. A session revoked between the passes
 * therefore rolls the first pass and its audit row back with the batch.
 */
export function moveSettleStatement<Statement>(
  scope: StatementScope<Statement>,
  input: MoveSettleStatementInput,
): Statement {
  const { sql, organizationId } = scope;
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
        and s.organization_id = ${organizationId}::bigint and a.organization_id = ${organizationId}::bigint
    ),
    first_pass as (
      select exists (
        select 1 from staff_audit_events
        where id = ${eventId}::text and xmin = pg_current_xact_id()::xid and organization_id = ${organizationId}::bigint
      ) as has_landed
    ),
    settled as (
      update presets
      set sort_position = array_position(${nextOrder}::text[], id)
      where id = any(${nextOrder}::text[])
        and status in ('published','hidden')
        and organization_id = ${organizationId}::bigint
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
