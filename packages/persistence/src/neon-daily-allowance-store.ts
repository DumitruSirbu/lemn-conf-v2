import {
  DailyAllowanceStoreError,
  requireAllowanceDay,
  requireDayRequest,
  requireSpendRequest,
} from "./daily-allowance-store.js";
import type {
  AllowanceDay,
  AllowanceSpend,
  AllowanceSpendRequest,
  DailyAllowanceOperation,
  DailyAllowanceStore,
} from "./daily-allowance-store.js";
import {
  pruneDaysBeforeStatement,
  spendOneStatement,
  usedOnStatement,
} from "./daily-allowance-statements.js";
import { isCount } from "./neon-row-guards.js";
import type { Row } from "./neon-row-guards.js";
import { failureFactsOf } from "./scoped-failure-facts.js";
import type { NeonStatement, ScopedExecutor } from "./scoped-executor.js";

const FIRST_SPEND = 1;

/**
 * `DailyAllowanceStore` on Neon Postgres, counting in `daily_allowance_usage` for the one organization its executor is
 * bound to: its spends, reads and prune never read or change another organization's row.
 */
export class NeonDailyAllowanceStore implements DailyAllowanceStore {
  private readonly executor: ScopedExecutor<NeonStatement>;

  constructor(executor: ScopedExecutor<NeonStatement>) {
    this.executor = executor;
  }

  /**
   * Repeated after a cold-start refusal, never after an empty reply: that follows a reply that began well, so the spend
   * most likely landed (ADR 0149). `ReadCommitted` is named because a stricter level raises on a concurrent conflict.
   */
  async spendOne(request: AllowanceSpendRequest): Promise<AllowanceSpend> {
    // One copy of the fields: a caller may change `request` while a retry waits, and what is validated is what is sent
    // and what the reply is judged by.
    const { accountId, day, figure } = request;
    const spend = { accountId, day, figure };
    requireSpendRequest(spend);

    const rows = await this.rowsOf("spend an allowance", () =>
      this.executor.queryOne((scope) => spendOneStatement(scope, spend), {
        repeat: "cold-start-only",
        isolation: "ReadCommitted",
      }),
    );

    return spendFrom(rows, spend.figure);
  }

  async usedOn(request: AllowanceDay): Promise<number> {
    // One copy of the fields, as in `spendOne`.
    const { accountId, day } = request;
    const dayOfAccount = { accountId, day };
    requireDayRequest(dayOfAccount);

    const rows = await this.rowsOf("read the day's use", () =>
      this.executor.queryOne((scope) => usedOnStatement(scope, dayOfAccount)),
    );

    return usedFrom(rows);
  }

  /** A delete run twice ends the same, so any transient failure is repeated. */
  async pruneDaysBefore(firstKeptDay: string): Promise<number> {
    requireAllowanceDay(firstKeptDay, "prune ended days");

    const rows = await this.rowsOf("prune ended days", () =>
      this.executor.queryOne((scope) =>
        pruneDaysBeforeStatement(scope, firstKeptDay),
      ),
    );

    return removedFrom(rows);
  }

  /** The rows of a statement, or the typed error: every failure leaves as a store error holding a built cause (ADR 0146). */
  private async rowsOf(
    operation: DailyAllowanceOperation,
    send: () => Promise<readonly Row[]>,
  ): Promise<readonly Row[]> {
    try {
      return await send();
    } catch (failure) {
      throw storeFailureFrom(operation, failure);
    }
  }
}

function storeFailureFrom(
  operation: DailyAllowanceOperation,
  failure: unknown,
): DailyAllowanceStoreError {
  return new DailyAllowanceStoreError(operation, {
    cause: failureFactsOf(failure).cause,
  });
}

/** No row is a refusal; one row is a spend whose count lies between the first and the figure; anything else is no answer. */
function spendFrom(rows: readonly Row[], figure: number): AllowanceSpend {
  if (rows.length === 0) return { kind: "refused" };
  const used = rows.length === 1 ? rows[0]?.["used"] : undefined;
  if (!isCount(used) || used < FIRST_SPEND || used > figure) {
    throw new DailyAllowanceStoreError("spend an allowance");
  }
  return { kind: "spent", usedToday: used };
}

/** No row is a day with no spend. The count is not held to a figure: the figure may have been lowered since. */
function usedFrom(rows: readonly Row[]): number {
  if (rows.length === 0) return 0;
  const used = rows.length === 1 ? rows[0]?.["used"] : undefined;
  if (!isCount(used) || used < FIRST_SPEND) {
    throw new DailyAllowanceStoreError("read the day's use");
  }
  return used;
}

function removedFrom(rows: readonly Row[]): number {
  const removed = rows.length === 1 ? rows[0]?.["removed"] : undefined;
  if (!isCount(removed)) throw new DailyAllowanceStoreError("prune ended days");
  return removed;
}
