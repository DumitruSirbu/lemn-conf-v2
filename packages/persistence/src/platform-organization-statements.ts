import type { StatementTag } from "./preset-statements.js";
import { pruneExpiredSignUpsStatement } from "./provisioning-sign-up-store-statements.js";

/**
 * The owner's statements of `platform:org`, as text. They run over `MIGRATION_DATABASE_URL`, the owner's credential, and
 * touch `organizations` (migration `0036`) and, for the prune, `organization_signups` (migration `0059`). Each carries the
 * database name its run reached as a condition of its own text, because a separate question and a later write are two
 * HTTP requests that nothing makes one connection: the answer to the first says nothing of where the second lands.
 *
 * `current_database()` is compared as text with the name the connection string gave, so a statement that reaches
 * another database reads as a mismatch and writes nothing.
 */

/** What a status change is, and what it may and may not touch. Only `status` is ever written. */
export interface StatusRule {
  /** The one status the change starts from. A row in any other status but `to` is refused. */
  readonly from: string;
  readonly to: string;
  readonly isFallbackRefused: boolean;
  readonly isNonManufacturerRefused: boolean;
}

/** Suspension refuses the fallback (so no deployment serves nobody) and anything that is not a manufacturer (ADR 0197). */
export const SUSPENSION: StatusRule = {
  from: "active",
  to: "suspended",
  isFallbackRefused: true,
  isNonManufacturerRefused: true,
};

/** Reactivation may repair a fallback that was suspended by hand, so it refuses neither. */
export const REACTIVATION: StatusRule = {
  from: "suspended",
  to: "active",
  isFallbackRefused: false,
  isNonManufacturerRefused: false,
};

/** The outcomes `changeStatusStatement` answers, as the closed text it writes in its `outcome` column. */
export const STATUS_OUTCOMES = [
  "change",
  "already",
  "refused-fallback",
  "refused-kind",
  "refused-status",
] as const;

export interface StatusChange {
  readonly expectedDatabase: string;
  readonly slug: string;
  readonly rule: StatusRule;
}

/**
 * Every organization, in id order, with its fallback flag. The database condition is in the join, so one row with a
 * false `is_expected_database` and no organization is a mismatch, and no row at all is not a reply this statement gives.
 */
export function listOrganizationsStatement<Statement>(
  sql: StatementTag<Statement>,
  expectedDatabase: string,
): Statement {
  return sql`
    select (current_database()::text = ${expectedDatabase}::text) as is_expected_database,
      o.id::text as id, o.slug, o.kind, o.display_name, o.status, o.is_fallback_for_unmapped_hosts as is_fallback
    from (select 1) as one
    left join organizations o on current_database()::text = ${expectedDatabase}::text
    order by o.id
  `;
}

/**
 * Locks the organization of the slug, decides, writes its status and answers one row: the row before, the status after,
 * and why. One statement, so a reader between a decision and a write cannot exist, and two commands at once are
 * serialised by the row lock: the second finds what the first left. The answer is always exactly one row.
 *
 * - `is_expected_database` false: the server is not the database the run named; the locked row is empty and nothing is
 *   written.
 * - `outcome` null with `is_expected_database` true: no organization has the slug.
 * - `status_before` is read from the locked row and `status_after` from the update's `returning`. Neither is read from
 *   `organizations` again, and the update does not test `status`: under READ COMMITTED a second read or a second
 *   predicate would see the statement's older snapshot, not what the lock waited for.
 *
 * The refusals come before `already`, so a fallback that is suspended is still refused a suspension.
 */
export function changeStatusStatement<Statement>(
  sql: StatementTag<Statement>,
  { expectedDatabase, slug, rule }: StatusChange,
): Statement {
  return sql`
    with target as (
      select id, slug, kind, display_name, status, is_fallback_for_unmapped_hosts
      from organizations
      where slug = ${slug}::text and current_database()::text = ${expectedDatabase}::text
      for update
    ), decided as (
      select t.*, case
        when ${rule.isFallbackRefused}::boolean and t.is_fallback_for_unmapped_hosts then 'refused-fallback'
        when ${rule.isNonManufacturerRefused}::boolean and t.kind <> 'manufacturer' then 'refused-kind'
        when t.status = ${rule.to}::text then 'already'
        when t.status = ${rule.from}::text then 'change'
        else 'refused-status'
      end as outcome
      from target t
    ), changed as (
      update organizations o set status = ${rule.to}::text
      from decided d
      where o.id = d.id and d.outcome = 'change'
      returning o.id, o.status
    )
    select (current_database()::text = ${expectedDatabase}::text) as is_expected_database,
      d.id::text as id, d.slug, d.kind, d.display_name, d.status as status_before,
      coalesce(c.status, d.status) as status_after, d.outcome
    from (select 1) as one
    left join decided d on true
    left join changed c on c.id = d.id
  `;
}

/** How many rows of `organization_signups` are live, expired and unconsumed, and consumed. Counts, never a row. */
function countSignUpsStatement<Statement>(
  sql: StatementTag<Statement>,
): Statement {
  return sql`
    select
      count(*) filter (where consumed_at is null and expires_at > now())::int as live,
      count(*) filter (where consumed_at is null and expires_at <= now())::int as expired,
      count(*) filter (where consumed_at is not null)::int as consumed
    from organization_signups
  `;
}

/** Raises SQLSTATE 2201F unless the server is the database the run named: the repository's abort (ADR 0201 decision 3). */
function requireExpectedDatabaseStatement<Statement>(
  sql: StatementTag<Statement>,
  expectedDatabase: string,
): Statement {
  return sql`
    select power(case when current_database()::text = ${expectedDatabase}::text then 1 else 0 end, -1)
      as is_expected_database
  `;
}

/** The position of each statement of `expireSignUpsStatements` in the reply of the transaction that carries them. */
export const EXPIRE_REPLY = {
  guard: 0,
  before: 1,
  prune: 2,
  after: 3,
} as const;

/**
 * The guard, the counts before, the nightly prune's own statement and the counts after, for one transaction. A
 * mismatch raises in the guard, which rolls the transaction back before the delete.
 */
export function expireSignUpsStatements<Statement>(
  sql: StatementTag<Statement>,
  expectedDatabase: string,
): readonly [Statement, Statement, Statement, Statement] {
  return [
    requireExpectedDatabaseStatement(sql, expectedDatabase),
    countSignUpsStatement(sql),
    pruneExpiredSignUpsStatement(sql),
    countSignUpsStatement(sql),
  ];
}

/** SQLSTATE of the guard's abort: `power(0, -1)`. */
export const EXPECTED_DATABASE_ABORT_CODE = "2201F";
