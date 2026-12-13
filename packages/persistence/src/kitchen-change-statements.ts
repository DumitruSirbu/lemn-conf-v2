import type { StatementScope } from "./scoped-executor.js";
import type { PreparedStaffAuditRecord } from "./staff-audit-store.js";

/**
 * `NeonKitchenChangeStore`'s statements (ADR 0178 A-12 and A-13; migrations `0026` and `0027`). A revision is an opaque
 * digit string that is only ever compared here, in SQL: no statement hands one to code that orders it. The visibility
 * test of a kitchen is `STAFF_VISIBLE_PREDICATE` (`staff-kitchen-statements.ts`), repeated as text because a tagged
 * template cannot interpolate SQL; a statements test compares the copy word for word.
 *
 * **Every statement is for the one organization of its scope** (ADR 0197 decision 7). The organization is a conjunct of
 * the `where` of each table a statement reads, of the `on` of every join to another table (so a left join stays a left
 * join) and of every insert, always beside the shared texts and never inside them. The `on conflict` of the seen mark
 * (K1) names `(design_id)`, which is `design_staff_seen`'s key **permanently**: no per-organization key exists for that
 * table, so its target and its `do update` guard stay. The other two name the OLD key that still exists until `0052`:
 * **expand window: W8a's `0052` switches the claim's (K2) and the entries' (K4) target to the per-organization key.**
 * Until then a conflict with another organization's row must write nothing and must never read as success, which the
 * seen mark's `do update` guard, the claim's read-back and the entries' foreign count each make so.
 */

export interface MarkSeenStatementInput {
  readonly designId: string;
  /** A revision's digit shape that fits a `bigint`, judged by the store before the statement. */
  readonly displayedRevision: string;
  /** The `kitchen-seen` entry, which names the design and holds no detail. */
  readonly audit: PreparedStaffAuditRecord;
}

/**
 * One mark, in one statement: the actor of the live session, the kitchen if staff can see it, the upsert of the seen
 * revision, and the audit row, the last two both conditional on the same admission (a live session, a visible kitchen,
 * a displayed revision not ahead of the kitchen's). Nothing is written otherwise, and the reply says which of the three
 * refused. The audit insert is part of the statement, so a mark whose audit row cannot be written is not made.
 *
 * The upsert never lowers the stored revision: `greatest(held, displayed)`. The account and the instant change only
 * when the displayed revision is strictly greater than the one held, evaluated on the locked row, so of two marks
 * racing at different revisions the greater is the one kept, in either order. `changed_after_seen` is judged against
 * the revision the upsert **returned**, so it describes the row as it stands after this mark; and only for a kitchen
 * that was sent, because an account-held draft never shows the badge (A-12).
 *
 * PERMANENT, not an expand-window device: `design_staff_seen` is keyed by `design_id` alone and `0045` adds no
 * per-organization key for it, so the conflict target `(design_id)` and the guard stay after `0052`. The `do update` is
 * guarded by the organization, so a seen row of another organization under this design id is left as it is and returns
 * no row. The audit insert
 * then also writes nothing (`where exists (select 1 from marked)`; its actor is still the session's, taken from
 * `admitted`, because `marked` returns only the revision and `seen_by_account_id` keeps the earlier account when the
 * displayed revision is not greater), and the store answers `not-found`.
 */
export function markSeenStatement<Statement>(
  scope: StatementScope<Statement>,
  input: MarkSeenStatementInput,
): Statement {
  const { audit } = input;
  const { organizationId } = scope;
  const lifetimes = JSON.stringify(audit.idleLifetimeSeconds);
  return scope.sql`
    with actor as (
      select s.account_id
      from account_sessions s
      join accounts a on a.id = s.account_id
      where s.token_hash = ${audit.sessionTokenHash}
        and s.revoked_at is null
        and s.absolute_expires_at > now()
        and s.created_at >= a.password_changed_at
        and s.last_seen_at
          + ((${lifetimes}::jsonb ->> a.role)::double precision * interval '1 second') > now()
        and s.organization_id = ${organizationId}::bigint and a.organization_id = ${organizationId}::bigint
        and a.role in ('operator', 'administrator')
    ),
    kitchen as (
      select d.id, d.revision, d.sent_at
      from designs d
      where d.id = ${input.designId}
        and d.organization_id = ${organizationId}::bigint
        and d.deleted_by_client_at is null and (d.sent_at is not null or d.account_id is not null)
    ),
    latest as (
      select cs.design_revision
      from contact_submissions cs
      join kitchen k on k.id = cs.design_id
      where cs.organization_id = ${organizationId}::bigint
      order by cs.created_at desc, cs.client_request_id desc
      limit 1
    ),
    admitted as (
      select k.id, a.account_id
      from kitchen k
      cross join actor a
      where ${input.displayedRevision}::bigint <= k.revision
    ),
    marked as (
      insert into design_staff_seen as seen (design_id, seen_revision, seen_by_account_id, organization_id)
      select m.id, ${input.displayedRevision}::bigint, m.account_id, ${organizationId}::bigint
      from admitted m
      on conflict (design_id) do update
      set seen_revision = greatest(seen.seen_revision, excluded.seen_revision),
        seen_by_account_id = case when excluded.seen_revision > seen.seen_revision
          then excluded.seen_by_account_id else seen.seen_by_account_id end,
        seen_at = case when excluded.seen_revision > seen.seen_revision
          then now() else seen.seen_at end
      where seen.organization_id = excluded.organization_id
      returning seen.seen_revision
    ),
    audited as (
      insert into staff_audit_events (id, actor_account_id, action, design_id, subject_account_id, detail,
        organization_id)
      select ${audit.id}::text, m.account_id, ${audit.entry.action}::text, m.id, null, '{}'::jsonb,
        ${organizationId}::bigint
      from admitted m
      where exists (select 1 from marked)
      returning id
    )
    select exists (select 1 from actor) as is_session_live,
      exists (select 1 from kitchen) as is_kitchen_visible,
      exists (select 1 from kitchen k where ${input.displayedRevision}::bigint > k.revision) as is_displayed_ahead,
      (select count(*) from marked)::int as marked_rows,
      (select count(*) from audited)::int as audited_rows,
      (select d.sent_at is not null
          and d.revision <> greatest(case when seen.seen_revision <= d.revision then seen.seen_revision end, latest.design_revision)
        from kitchen d
        cross join marked seen
        left join latest on true) as is_changed_after_seen
  `;
}

/**
 * The claim of a day: one row inserted with `on conflict do nothing`, so of two runs for one day exactly one gets the
 * row back and the other none (ADR 0178 A-13). The insert names the organization and `day_key`; the table stamps
 * `claimed_at`.
 *
 * EXPAND WINDOW ONLY: the conflict target is the old key `(day_key)`, which is unique across organizations until
 * `0052`; W8a's `0052` switches the target to `(organization_id, day_key)`. A claim that conflicts with another
 * organization's round therefore returns no row exactly as a claim that conflicts with this organization's own does,
 * so the store follows it with {@link claimedDayStatement} and answers `already-claimed` only for a round of its own.
 * The target stays named: a targetless `do nothing` would make that collision a silent skip.
 */
export function claimDigestDayStatement<Statement>(
  scope: StatementScope<Statement>,
  dayKey: string,
): Statement {
  return scope.sql`
    insert into staff_change_digest_rounds (organization_id, day_key)
    values (${scope.organizationId}::bigint, ${dayKey})
    on conflict (day_key) do nothing
    returning day_key
  `;
}

/**
 * The read-back that follows the claim in the same transaction: the day's round **of this organization**, if there is
 * one. It is a statement of its own because a statement does not see what its own insert, or a concurrent winner that
 * committed meanwhile, wrote; the next statement of a READ COMMITTED transaction does.
 */
export function claimedDayStatement<Statement>(
  scope: StatementScope<Statement>,
  dayKey: string,
): Statement {
  return scope.sql`
    select r.day_key
    from staff_change_digest_rounds r
    where r.organization_id = ${scope.organizationId}::bigint and r.day_key = ${dayKey}
  `;
}

export interface ListDigestEligibleStatementInput {
  /** The instant the digest runs at, as an ISO-8601 text. The statement never reads the database's clock. */
  readonly nowIso: string;
  /** `DIGEST_WINDOW_MS`: an exact duration in milliseconds, so a clock change inside it cannot move the edge. */
  readonly windowMilliseconds: number;
  /** `DIGEST_STOPPING_STATUSES`: the digest stops at these. */
  readonly stoppingStatuses: readonly string[];
}

/**
 * The kitchens the digest lists (ADR 0178 A-13), one row each, with nothing a person typed beyond the kitchen's name
 * and the account's name: no e-mail, no phone, no address, and no column of `contact_submissions` but the reference and
 * the design revision. The clauses:
 * - changed: the revision differs from the effective seen revision (`EFFECTIVE_SEEN_REVISION`): the greater of the seen
 *   mark, unless it is above the kitchen's own revision, and the **one** latest submission's revision (a lateral with `limit 1`,
 *   never a join over submissions), so a stale first mark below the revision a kitchen was sent at cannot make it read
 *   as changed;
 * - not held: no digest **entry** for the design above that effective seen revision and not above the kitchen's own;
 * - in the window: first sent, truncated to the milliseconds a `Date` holds, after `$now` less the window, exclusive at
 *   the edge;
 * - not stopped: the stored status (or `new` where none is stored) is not one the digest stops at;
 * - visible and sent: not deleted by the client, `sent_at` set;
 * - printable: an account name or a request reference to name the customer by, so one row without either cannot abort
 *   the day's digest.
 * The name is `nullif(btrim(accounts.name), '')`: `btrim` strips spaces only.
 */
export function listDigestEligibleStatement<Statement>(
  scope: StatementScope<Statement>,
  input: ListDigestEligibleStatementInput,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select d.id as design_id, d.name as kitchen_name, nullif(btrim(a.name), '') as customer_name,
      latest.reference,
      floor(least(
        greatest(extract(epoch from d.sent_at) * 1000, -8640000000000000),
        8640000000000000
      ))::bigint::text as sent_ms,
      floor(least(
        greatest(extract(epoch from d.updated_at) * 1000, -8640000000000000),
        8640000000000000
      ))::bigint::text as updated_ms,
      d.revision::text as revision
    from designs d
    left join accounts a on a.organization_id = ${organizationId}::bigint and a.id = d.account_id
    left join design_request_states s on s.organization_id = ${organizationId}::bigint and s.design_id = d.id
    left join design_staff_seen seen on seen.organization_id = ${organizationId}::bigint and seen.design_id = d.id
    left join lateral (
      select cs.reference, cs.design_revision
      from contact_submissions cs
      where cs.organization_id = ${organizationId}::bigint and cs.design_id = d.id
      order by cs.created_at desc, cs.client_request_id desc
      limit 1
    ) latest on true
    cross join lateral (
      select greatest(case when seen.seen_revision <= d.revision then seen.seen_revision end, latest.design_revision) as effective_seen
    ) basis
    where d.organization_id = ${organizationId}::bigint
      and d.deleted_by_client_at is null and d.sent_at is not null
      and date_trunc('milliseconds', d.sent_at) > ${input.nowIso}::timestamptz
        - (${input.windowMilliseconds}::double precision * interval '1 millisecond')
      and coalesce(s.status, 'new') <> all(${input.stoppingStatuses}::text[])
      and (nullif(btrim(a.name), '') is not null or latest.reference is not null)
      and d.revision <> basis.effective_seen
      and not exists (
        select 1
        from staff_change_digest_entries entry
        where entry.organization_id = ${organizationId}::bigint
          and entry.design_id = d.id
          and entry.revision > basis.effective_seen
          and entry.revision <= d.revision
      )
    order by d.sent_at asc, d.id asc
  `;
}

export interface RecordDigestedStatementInput {
  readonly roundId: string;
  /** Parallel arrays, one position per kitchen listed: its id and the revision it was listed at. */
  readonly designIds: readonly string[];
  readonly revisions: readonly string[];
}

/**
 * The entries of a round, inserted and never updated (`on conflict do nothing` keeps the first revision recorded for a
 * kitchen in a round), and the round's `sent_count` set to the number of entries it then holds. An empty list inserts
 * nothing and still answers whether the round was claimed, because an entry for a day nobody claimed is refused by the
 * statement (nothing is selected from a missing round) and by the table's key.
 *
 * EXPAND WINDOW ONLY: the conflict target is the old key `(day_key, design_id)`, which is unique across organizations
 * until `0052`; W8a's `0052` switches the target to the per-organization key. An entry that conflicts with another
 * organization's would be skipped exactly as a repeated one of this organization's is, so the reply counts the
 * requested entries that another organization holds (`foreign_entries`), and the store refuses a round that has any:
 * a skipped entry never reads as recorded. The `foreign_entries` check is expand window only: W8a removes it with the
 * target switch.
 */
export function recordDigestedStatement<Statement>(
  scope: StatementScope<Statement>,
  input: RecordDigestedStatementInput,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    with round as (
      select r.day_key
      from staff_change_digest_rounds r
      where r.organization_id = ${organizationId}::bigint and r.day_key = ${input.roundId}
    ),
    listed as (
      insert into staff_change_digest_entries (organization_id, day_key, design_id, revision)
      select ${organizationId}::bigint, r.day_key, e.design_id, e.revision::bigint
      from round r
      cross join unnest(${input.designIds}::text[], ${input.revisions}::text[]) as e(design_id, revision)
      on conflict (day_key, design_id) do nothing
      returning design_id
    ),
    counted as (
      update staff_change_digest_rounds r
      set sent_count = (
          select count(*)
          from staff_change_digest_entries held
          where held.organization_id = r.organization_id and held.day_key = r.day_key
        )
        + (select count(*) from listed)
      where r.organization_id = ${organizationId}::bigint and r.day_key = ${input.roundId}
      returning r.sent_count
    )
    select exists (select 1 from round) as is_claimed,
      (select count(*) from listed)::int as listed_rows,
      (select count(*) from counted)::int as counted_rows,
      (select count(*)
        from unnest(${input.designIds}::text[]) as f(design_id)
        join staff_change_digest_entries x on x.day_key = ${input.roundId} and x.design_id = f.design_id
        where x.organization_id <> ${organizationId}::bigint)::int as foreign_entries
  `;
}
