import { includesUnsentKitchens } from "@lemnaria/configurator-domain";
import type {
  RequestStatus,
  StaffKitchenVisibility,
} from "@lemnaria/configurator-domain";

import type { StatementScope } from "./scoped-executor.js";
import { liveSessionPredicate } from "./session-statements.js";
import { sqlFragment, statementFrom } from "./sql-fragment.js";
import type { StaffActingSession } from "./staff-kitchen-actions-store.js";

/**
 * The staff kitchen actions store's four statements, written once, here, in the pattern of
 * `staff-kitchen-statements.ts`: the Neon store sends them and a test hands them to a recorder or to the server. Each
 * write statement repeats the reader's visibility test (`STAFF_VISIBLE_PREDICATE`), and the note write, the status write
 * and the status read splice in `NeonSessionStore.findLive`'s liveness test, `liveSessionPredicate` (the unhide names no
 * account and needs none); statements tests compare each statement with `findLive`'s text.
 *
 * Every builder is handed the executor's scope and writes for its organization alone (ADR 0197 decision 7). The
 * organization is a conjunct beside the shared texts, never inside them: the kitchen is looked up with it in `where`, a
 * session counts as live only when it and its account belong to it, and a join to `accounts` or
 * `design_request_states` carries it in its `on` so the join stays a left join and another organization's row of the
 * same id resolves to nothing. The two inserts stamp it, and the status upsert's `do update` is guarded by it: the
 * conflict target is `design_id`, which is unique across organizations, so a row of another organization is left alone
 * and the save finds the status moved.
 *
 * **Which kitchens (M20 Q5)** is one more conjunct beside the visibility test, `(d.sent_at is not null or
 * ${includesUnsent}::boolean)`, in every statement that looks the kitchen up (the unhide update has it bare). Under
 * the consumer organization's `sent-only` visibility an unsent kitchen is `kitchen-not-found` to every write.
 */

/**
 * What a write raises, on purpose, when it changes nothing. A batch cannot branch on a row count, and the audit insert
 * is unconditional on the caller's write, so each write divides, overflows or takes a logarithm of a count it reads
 * from its own result: the batch aborts and the audit row goes with it. The SQLSTATEs are chosen so that no other
 * statement of the batch can raise them (the audit statement raises 22012 alone, and its text casts nothing that fails
 * to 22P02): a raise is read by the store before `staffAuditStoreErrorFrom` reads 22012 as `not-recorded`.
 * - 22003 (integer out of range): the kitchen is not one staff can see. The statements add 1 to 2147483647, the
 *   largest 4-byte integer, so the sum overflows exactly when the refusal case is taken.
 * - 2201E (logarithm of zero): the kitchen is visible but not in the state the action needs (not sent, not hidden).
 * - 2201F (zero to a negative power): the stored status is no longer the one the save was decided against.
 * - 22012 (division by zero): no live session stands behind the call, as the audit statement reads it.
 */
export const KITCHEN_NOT_VISIBLE = "22003";
export const KITCHEN_NOT_IN_STATE = "2201E";
export const STATUS_MOVED = "2201F";

/** What a statement needs of the session: the hash and the idle lifetimes as the JSON text the statements bind. */
export interface SessionStatementInput {
  readonly sessionTokenHash: string;
  readonly lifetimes: string;
}

export function sessionStatementInputOf(
  session: StaffActingSession,
): SessionStatementInput {
  return {
    sessionTokenHash: session.sessionTokenHash,
    lifetimes: JSON.stringify(session.idleLifetimeSeconds),
  };
}

/**
 * The actor test is `NeonSessionStore.findLive`'s, `liveSessionPredicate`, spliced into each statement that needs it as a
 * fragment, so the statements cannot drift from it (a statements test compares them with `findLive`'s text).
 * A statement that found no live session writes nothing and raises 22012 in `session_live`.
 */
export function addNoteStatement<Statement>(
  scope: StatementScope<Statement>,
  input: {
    readonly noteId: string;
    readonly designId: string;
    readonly text: string;
    readonly session: StaffActingSession;
    readonly visibility: StaffKitchenVisibility;
  },
): Statement {
  const { noteId, designId, text } = input;
  const { organizationId } = scope;
  const includesUnsent = includesUnsentKitchens(input.visibility);
  const { sessionTokenHash, lifetimes } = sessionStatementInputOf(
    input.session,
  );
  return statementFrom(
    scope.sql,
    sqlFragment`
    with actor as (
      select s.account_id
      from account_sessions s
      join accounts a on a.id = s.account_id
      where s.token_hash = ${sessionTokenHash}
        and ${liveSessionPredicate(organizationId, lifetimes)}
    ),
    kitchen as (
      select d.id
      from designs d
      where d.id = ${designId}
        and d.organization_id = ${organizationId}::bigint
        and d.deleted_by_client_at is null
        and (d.sent_at is not null or d.account_id is not null)
        and (d.sent_at is not null or ${includesUnsent}::boolean)
    ),
    inserted as (
      insert into design_notes (id, design_id, author_account_id, body, organization_id)
      select ${noteId}::text, k.id, a.account_id, ${text}::text, ${organizationId}::bigint
      from kitchen k
      cross join actor a
      returning id, body, author_account_id, created_at
    ),
    refusal as (
      select case
        when not exists (select 1 from actor) then 'session'
        when not exists (select 1 from kitchen) then 'kitchen'
      end as reason
    )
    select n.id, n.body, n.author_account_id,
      floor(extract(epoch from n.created_at) * 1000)::bigint::text as created_ms,
      author.email as author_email, author.name as author_name,
      1 / (case when (select reason from refusal) = 'session' then 0 else 1 end) as session_live,
      2147483647 + (case when (select reason from refusal) = 'kitchen' then 1 else 0 end) as kitchen_visible
    from (select 1) one
    left join inserted n on true
    left join accounts author on author.id = n.author_account_id
      and author.organization_id = ${organizationId}::bigint
  `,
  );
}

/**
 * The upsert. `changed_at` is the literal `now()`, never a bound value, and `changed_by_account_id` the session's
 * account. The `on conflict` branch updates only a row still holding the status the caller read (`expectedStored`;
 * `null` matches no row, so a row that appeared meanwhile is not overwritten), and a save that updates nothing raises
 * 2201F in `status_unmoved`.
 */
export function saveStatusStatement<Statement>(
  scope: StatementScope<Statement>,
  input: {
    readonly designId: string;
    readonly status: RequestStatus;
    readonly expectedStored: RequestStatus | null;
    readonly session: StaffActingSession;
    readonly visibility: StaffKitchenVisibility;
  },
): Statement {
  const { designId, status, expectedStored } = input;
  const { organizationId } = scope;
  const includesUnsent = includesUnsentKitchens(input.visibility);
  const { sessionTokenHash, lifetimes } = sessionStatementInputOf(
    input.session,
  );
  return statementFrom(
    scope.sql,
    sqlFragment`
    with actor as (
      select s.account_id
      from account_sessions s
      join accounts a on a.id = s.account_id
      where s.token_hash = ${sessionTokenHash}
        and ${liveSessionPredicate(organizationId, lifetimes)}
    ),
    kitchen as (
      select d.id, (d.sent_at is not null) as is_sent
      from designs d
      where d.id = ${designId}
        and d.organization_id = ${organizationId}::bigint
        and d.deleted_by_client_at is null
        and (d.sent_at is not null or d.account_id is not null)
        and (d.sent_at is not null or ${includesUnsent}::boolean)
    ),
    upserted as (
      insert into design_request_states (design_id, status, changed_by_account_id, organization_id)
      select k.id, ${status}::text, a.account_id, ${organizationId}::bigint
      from kitchen k
      cross join actor a
      where k.is_sent
      on conflict (design_id) do update
        set status = excluded.status,
          changed_by_account_id = excluded.changed_by_account_id,
          changed_at = now()
        where design_request_states.status = ${expectedStored}::text
          and design_request_states.organization_id = excluded.organization_id
      returning design_id, status, changed_by_account_id, changed_at
    ),
    refusal as (
      select case
        when not exists (select 1 from actor) then 'session'
        when not exists (select 1 from kitchen) then 'kitchen'
        when not exists (select 1 from kitchen where is_sent) then 'state'
        when not exists (select 1 from upserted) then 'moved'
      end as reason
    )
    select u.status, u.changed_by_account_id,
      floor(extract(epoch from u.changed_at) * 1000)::bigint::text as changed_ms,
      changer.email as changed_by_email, changer.name as changed_by_name,
      1 / (case when (select reason from refusal) = 'session' then 0 else 1 end) as session_live,
      2147483647 + (case when (select reason from refusal) = 'kitchen' then 1 else 0 end) as kitchen_visible,
      ln(case when (select reason from refusal) = 'state' then 0 else 1 end) as kitchen_sent,
      power(case when (select reason from refusal) = 'moved' then 0 else 1 end, -1) as status_unmoved
    from (select 1) one
    left join upserted u on true
    left join accounts changer on changer.id = u.changed_by_account_id
      and changer.organization_id = ${organizationId}::bigint
  `,
  );
}

/**
 * Clears `hidden_by_client_at` and nothing else (not `updated_at`, so the kitchen keeps its place in the client's and
 * the staff lists), only on a kitchen that is hidden, not client-deleted and visible to staff. A statement that cleared
 * nothing raises, so the audit row of the same batch does not commit: 22003 when no such kitchen is visible, 2201E when
 * it is visible but not hidden (a second call).
 */
export function unhideStatement<Statement>(
  scope: StatementScope<Statement>,
  designId: string,
  visibility: StaffKitchenVisibility,
): Statement {
  const { organizationId } = scope;
  const includesUnsent = includesUnsentKitchens(visibility);
  return scope.sql`
    with kitchen as (
      select d.id
      from designs d
      where d.id = ${designId}
        and d.organization_id = ${organizationId}::bigint
        and d.deleted_by_client_at is null
        and (d.sent_at is not null or d.account_id is not null)
        and (d.sent_at is not null or ${includesUnsent}::boolean)
    ),
    unhidden as (
      update designs
      set hidden_by_client_at = null
      where id = ${designId}
        and organization_id = ${organizationId}::bigint
        and hidden_by_client_at is not null
        and deleted_by_client_at is null
        and (sent_at is not null or account_id is not null)
        and (sent_at is not null or ${includesUnsent}::boolean)
      returning id
    ),
    refusal as (
      select case
        when not exists (select 1 from kitchen) then 'kitchen'
        when not exists (select 1 from unhidden) then 'state'
      end as reason
    )
    select u.id,
      2147483647 + (case when (select reason from refusal) = 'kitchen' then 1 else 0 end) as kitchen_visible,
      ln(case when (select reason from refusal) = 'state' then 0 else 1 end) as kitchen_hidden
    from (select 1) one
    left join unhidden u on true
  `;
}

/**
 * The status a save is decided on, with the session test of the writes: one row always, so a missing kitchen and a dead
 * session are told apart. `is_sent` is null when staff cannot see the kitchen. The stamp of a saved status is read clamped
 * to what a `Date` holds, because the grant lets a credential write `infinity` or a year before 1970 into it (ADR 0173
 * residual F1) and a save on that kitchen must still answer.
 */
export function statusFactsStatement<Statement>(
  scope: StatementScope<Statement>,
  designId: string,
  { sessionTokenHash, lifetimes }: SessionStatementInput,
  visibility: StaffKitchenVisibility,
): Statement {
  const { organizationId } = scope;
  const includesUnsent = includesUnsentKitchens(visibility);
  return statementFrom(
    scope.sql,
    sqlFragment`
    select exists (
      select 1
      from account_sessions s
      join accounts a on a.id = s.account_id
      where s.token_hash = ${sessionTokenHash}
        and ${liveSessionPredicate(organizationId, lifetimes)}
    ) as is_session_live,
    k.is_sent, k.stored_status, k.changed_by_account_id, k.changed_ms, k.changed_by_email, k.changed_by_name
    from (select 1) one
    left join (
      select (d.sent_at is not null) as is_sent, s.status as stored_status, s.changed_by_account_id,
        case when s.changed_at is null then null
          else floor(least(
            greatest(extract(epoch from s.changed_at) * 1000, -8640000000000000),
            8640000000000000
          ))::bigint::text end as changed_ms,
        changer.email as changed_by_email, changer.name as changed_by_name
      from designs d
      left join design_request_states s on s.design_id = d.id
        and s.organization_id = ${organizationId}::bigint
      left join accounts changer on changer.id = s.changed_by_account_id
        and changer.organization_id = ${organizationId}::bigint
      where d.id = ${designId}
        and d.organization_id = ${organizationId}::bigint
        and d.deleted_by_client_at is null
        and (d.sent_at is not null or d.account_id is not null)
        and (d.sent_at is not null or ${includesUnsent}::boolean)
    ) k on true
  `,
  );
}
