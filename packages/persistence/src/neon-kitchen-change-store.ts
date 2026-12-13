import {
  DIGEST_STOPPING_STATUSES,
  DIGEST_WINDOW_MS,
} from "@lemnaria/configurator-domain";

import {
  isCalendarDay,
  isStorableInstant,
  isStorableDesignRevision,
} from "./dashboard-store-shapes.js";
import {
  ALREADY_CLAIMED,
  DISPLAYED_REVISION_AHEAD,
  DashboardStoreError,
} from "./m10-ports.js";
import type {
  ClaimDigestDayResult,
  DashboardStoreOperation,
  DigestDayKey,
  DigestEligibleKitchen,
  DigestedKitchen,
  KitchenChangeStore,
  MarkKitchenSeenRequest,
  MarkKitchenSeenResult,
} from "./m10-ports.js";
import {
  claimDigestDayStatement,
  claimedDayStatement,
  listDigestEligibleStatement,
  markSeenStatement,
  recordDigestedStatement,
} from "./kitchen-change-statements.js";
import {
  failureFrom,
  instantFrom,
  nullableText,
  onlyRow,
  prepareDashboardAudit,
  requiredBoolean,
  requiredCount,
  requiredText,
  unexpectedAnswer,
} from "./neon-dashboard-store-support.js";
import type { ReducedCause } from "./migration-errors.js";
import type { Row } from "./neon-row-guards.js";
import { ScopedExecutorError } from "./scoped-executor.js";
import type {
  ExecutionOptions,
  NeonStatement,
  ScopedExecutor,
  StatementListBuilder,
} from "./scoped-executor.js";
import { isActionableDesignId } from "./staff-kitchen-actions-store.js";

/** Every write is one send: a repeat after a lost reply could write twice. */
const WRITE_ONCE: ExecutionOptions = { repeat: "never" };

/**
 * The claim's read-back must see what a concurrent winner committed, which only READ COMMITTED gives: the next
 * statement of the transaction takes a new snapshot.
 */
const CLAIM_ONCE_READ_COMMITTED: ExecutionOptions = {
  repeat: "never",
  isolation: "ReadCommitted",
};

const UNIQUE_VIOLATION = "23505";

/**
 * `0045`'s per-organization unique index over `(organization_id, day_key)`. It exists in this module only for the
 * expand window: until `0052` the claim's conflict target is the old key `(day_key)`, so this index is not the arbiter,
 * and two runs of one organization racing for a day meet it as a plain 23505 instead of the `do nothing`. The claim
 * sends again once, and the read-back then settles it. W8a's `0052` removes this constant and its use, and switches the
 * statement's target to `(organization_id, day_key)`.
 */
const EXPAND_WINDOW_NON_ARBITER_NAME =
  "staff_change_digest_rounds_organization_day_key_unique";

/** What a claim that lost a same-day race to a concurrent run of its organization answers, so it is sent once more. */
class LostSameDayRace {
  readonly failure: unknown;

  constructor(failure: unknown) {
    this.failure = failure;
  }
}

type ClaimReplies = readonly (readonly Row[])[];

const MARK_SEEN = "mark a kitchen as seen";
const CLAIM_DAY = "claim a digest day";
const LIST_DIGEST = "list the kitchens a digest holds";
const RECORD_DIGEST = "record a digest";

/**
 * `KitchenChangeStore` on Neon Postgres (migrations `0026` and `0027`, ADR 0178 A-12 and A-13), for the one
 * organization its executor is bound to (ADR 0197): a kitchen, a seen mark, a round and an entry of another
 * organization are not found, marked, claimed or counted. Every write is one executor transaction and is never retried,
 * so a repeat after a lost reply cannot write twice (the one send again of a claim that met the expand window's
 * non-arbiter index follows a rolled-back transaction, not a lost reply); the digest list is a read, repeated on a
 * transient failure by the executor's default policy. A revision is opaque text: it is compared only in SQL, and the
 * answers that depend on a comparison (`changedAfterSeen`, the digest's membership) come back from the statement as
 * booleans and as rows.
 *
 * The mark's actor is the staff member behind a live session, whatever their role (the route has judged
 * `contact.read`), as the staff kitchen actions' statements take it. The digest is a system action: it has no actor and
 * writes no audit row.
 */
export class NeonKitchenChangeStore implements KitchenChangeStore {
  private readonly executor: ScopedExecutor<NeonStatement>;

  constructor(executor: ScopedExecutor<NeonStatement>) {
    this.executor = executor;
  }

  /**
   * The order of refusals matches the fake's: a revision that is not a digit string is `invalid-request`; an id that
   * cannot be a design's is `not-found` without a statement; then the audit entry; then, in the statement, the live
   * session (`not-recorded`), the kitchen's visibility (`not-found`) and a displayed revision ahead of the kitchen's.
   */
  async markSeen(
    request: MarkKitchenSeenRequest,
  ): Promise<MarkKitchenSeenResult> {
    const { designId, displayedRevision, audit: record } = request;
    if (!isStorableDesignRevision(displayedRevision)) {
      throw new DashboardStoreError(MARK_SEEN, "invalid-request");
    }
    if (!isActionableDesignId(designId)) return { kind: "not-found" };
    const audit = prepareDashboardAudit({
      operation: MARK_SEEN,
      session: record.session,
      action: record.entry.action,
      detail: record.entry.detail,
      accepts: ["kitchen-seen"],
      designId,
    });
    const [rows] = await this.send(
      MARK_SEEN,
      (scope) => [
        markSeenStatement(scope, { designId, displayedRevision, audit }),
      ],
      WRITE_ONCE,
    );
    return markSeenResultFrom(onlyRow(rows ?? [], MARK_SEEN));
  }

  /**
   * The claim and its read-back are one transaction: the insert answers a day this organization just claimed, and the
   * read-back, which sees what a concurrent winner committed, says whether the round the insert did not write is this
   * organization's. The insert's conflict target is the old key (expand window), so a round of another organization
   * makes it write nothing too, and that is a failure here and never `already-claimed`. Two runs of this organization
   * racing meet the non-arbiter per-organization index (expand window): the claim is sent once more, and the read-back
   * of that second send settles it.
   */
  async claimDigestDay(dayKey: DigestDayKey): Promise<ClaimDigestDayResult> {
    if (!isCalendarDay(dayKey)) {
      throw new DashboardStoreError(CLAIM_DAY, "invalid-request");
    }
    let outcome = await this.sendClaim(dayKey);
    if (outcome instanceof LostSameDayRace) {
      outcome = await this.sendClaim(dayKey);
    }
    if (outcome instanceof LostSameDayRace) {
      throw failureFrom(CLAIM_DAY, outcome.failure);
    }
    return claimResultFrom(dayKey, outcome);
  }

  async listDigestEligible(
    now: Date,
  ): Promise<readonly DigestEligibleKitchen[]> {
    if (!isStorableInstant(now)) {
      throw new DashboardStoreError(LIST_DIGEST, "invalid-request");
    }
    const [rows] = await this.send(LIST_DIGEST, (scope) => [
      listDigestEligibleStatement(scope, {
        nowIso: now.toISOString(),
        windowMilliseconds: DIGEST_WINDOW_MS,
        stoppingStatuses: DIGEST_STOPPING_STATUSES,
      }),
    ]);
    return (rows ?? []).flatMap((row) => digestKitchenFrom(row) ?? []);
  }

  /** An entry for a round nobody claimed, or one that is not well formed, is `invalid-request` and writes nothing. */
  async recordDigested(
    roundId: string,
    entries: readonly DigestedKitchen[],
  ): Promise<void> {
    if (!isCalendarDay(roundId) || !entries.every(isRecordableEntry)) {
      throw new DashboardStoreError(RECORD_DIGEST, "invalid-request");
    }
    const [rows] = await this.send(
      RECORD_DIGEST,
      (scope) => [
        recordDigestedStatement(scope, {
          roundId,
          designIds: entries.map((entry) => entry.designId),
          revisions: entries.map((entry) => entry.revision),
        }),
      ],
      WRITE_ONCE,
    );
    const row = onlyRow(rows ?? [], RECORD_DIGEST);
    if (!requiredBoolean(row["is_claimed"], RECORD_DIGEST)) {
      throw new DashboardStoreError(RECORD_DIGEST, "invalid-request");
    }
    if (requiredCount(row["counted_rows"], RECORD_DIGEST) !== 1) {
      throw unexpectedAnswer(RECORD_DIGEST);
    }
    // Expand window only: W8a removes this check with the target switch.
    if (requiredCount(row["foreign_entries"], RECORD_DIGEST) > 0) {
      throw unexpectedAnswer(RECORD_DIGEST);
    }
  }

  /** One send of the claim: its replies, or the lost race as a value for `claimDigestDay` to act on. */
  private async sendClaim(
    dayKey: DigestDayKey,
  ): Promise<ClaimReplies | LostSameDayRace> {
    try {
      return await this.executor.queryAll(
        (scope) => [
          claimDigestDayStatement(scope, dayKey),
          claimedDayStatement(scope, dayKey),
        ],
        CLAIM_ONCE_READ_COMMITTED,
      );
    } catch (failure) {
      if (isLostSameDayRace(failure)) return new LostSameDayRace(failure);
      throw failureFrom(CLAIM_DAY, failure);
    }
  }

  /** The replies of the statements `build` makes, or the store error of the executor's failure. */
  private async send(
    operation: DashboardStoreOperation,
    build: StatementListBuilder<NeonStatement>,
    options?: ExecutionOptions,
  ): Promise<readonly (readonly Row[])[]> {
    try {
      return await this.executor.queryAll(build, options);
    } catch (failure) {
      throw failureFrom(operation, failure);
    }
  }
}

/** Whether a failure is the non-arbiter per-organization index met by a concurrent claim of the same day. */
function isLostSameDayRace(failure: unknown): boolean {
  return (
    failure instanceof ScopedExecutorError &&
    failure.failure === "database" &&
    (failure.cause as ReducedCause | undefined)?.code === UNIQUE_VIOLATION &&
    failure.constraint === EXPAND_WINDOW_NON_ARBITER_NAME
  );
}

/**
 * The insert's rows and the read-back's, told together. A day is claimed when the insert wrote it. It is already
 * claimed only when the read-back holds a round of this organization that the insert did not write. A read-back without
 * one means another organization holds the day (the old key is global until `0052`): the claim did not happen, and the
 * answer is a failure so that the run cannot take it for a day this organization sent already.
 */
function claimResultFrom(
  dayKey: DigestDayKey,
  replies: ClaimReplies,
): ClaimDigestDayResult {
  const [inserted, held, ...rest] = replies;
  if (inserted === undefined || held === undefined || rest.length > 0) {
    throw unexpectedAnswer(CLAIM_DAY);
  }
  if (onlyRow(held, CLAIM_DAY)["day_key"] !== dayKey) {
    throw unexpectedAnswer(CLAIM_DAY);
  }
  if (inserted.length === 0) return ALREADY_CLAIMED;
  if (onlyRow(inserted, CLAIM_DAY)["day_key"] !== dayKey) {
    throw unexpectedAnswer(CLAIM_DAY);
  }
  return { kind: "claimed", roundId: dayKey };
}

function isRecordableEntry(entry: DigestedKitchen): boolean {
  return (
    isActionableDesignId(entry.designId) &&
    isStorableDesignRevision(entry.revision)
  );
}

function markSeenResultFrom(row: Row): MarkKitchenSeenResult {
  if (!requiredBoolean(row["is_session_live"], MARK_SEEN)) {
    throw new DashboardStoreError(MARK_SEEN, "not-recorded");
  }
  if (!requiredBoolean(row["is_kitchen_visible"], MARK_SEEN)) {
    return { kind: "not-found" };
  }
  if (requiredBoolean(row["is_displayed_ahead"], MARK_SEEN)) {
    return DISPLAYED_REVISION_AHEAD;
  }
  const markedRows = requiredCount(row["marked_rows"], MARK_SEEN);
  const auditedRows = requiredCount(row["audited_rows"], MARK_SEEN);
  if (markedRows === 0 && auditedRows === 0) return { kind: "not-found" };
  if (markedRows !== 1 || auditedRows !== 1) throw unexpectedAnswer(MARK_SEEN);
  return {
    kind: "ok",
    changedAfterSeen: requiredBoolean(row["is_changed_after_seen"], MARK_SEEN),
  };
}

/**
 * The name is `accounts.name` as `btrim` left it, else the request's reference. A row with neither has nothing to
 * print, and the statement already leaves it out, so one that arrives is skipped and never aborts the day's digest.
 */
function digestKitchenFrom(row: Row): DigestEligibleKitchen | undefined {
  const revision = requiredText(row["revision"], LIST_DIGEST);
  if (!isStorableDesignRevision(revision)) throw unexpectedAnswer(LIST_DIGEST);
  const kitchenName = nullableText(row["kitchen_name"], LIST_DIGEST);
  const kitchen = {
    designId: requiredText(row["design_id"], LIST_DIGEST),
    ...(kitchenName === null ? {} : { kitchenName }),
    sentAt: instantFrom(row["sent_ms"], LIST_DIGEST),
    updatedAt: instantFrom(row["updated_ms"], LIST_DIGEST),
    revision,
  };
  const customerName = nullableText(row["customer_name"], LIST_DIGEST);
  if (customerName !== null) return { ...kitchen, customerName };
  const reference = nullableText(row["reference"], LIST_DIGEST);
  return reference === null ? undefined : { ...kitchen, reference };
}
