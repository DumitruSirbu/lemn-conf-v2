import { requireAccountIdShape } from "./account-id-shape.js";
import type { Row } from "./neon-row-guards.js";
import { expiryOfStatement } from "./premium-pass-statements.js";
import {
  NO_PREMIUM_PASS,
  PremiumPassStoreError,
} from "./premium-pass-store.js";
import type {
  PremiumPassReading,
  PremiumPassStore,
} from "./premium-pass-store.js";
import { failureFactsOf } from "./scoped-failure-facts.js";
import type { NeonStatement, ScopedExecutor } from "./scoped-executor.js";

/**
 * `PremiumPassStore` on Neon Postgres, reading `account_premium_passes` for the one organization its executor is bound
 * to. A read, so any transient failure is repeated.
 */
export class NeonPremiumPassStore implements PremiumPassStore {
  private readonly executor: ScopedExecutor<NeonStatement>;

  constructor(executor: ScopedExecutor<NeonStatement>) {
    this.executor = executor;
  }

  async expiryOf(accountId: string): Promise<PremiumPassReading> {
    requireAccountIdShape(accountId, "read a premium pass");

    const rows = await this.rowsOf(accountId);

    return readingFrom(rows);
  }

  /** The rows of the statement, or the typed error: every failure leaves as a store error holding a built cause (ADR 0146). */
  private async rowsOf(accountId: string): Promise<readonly Row[]> {
    try {
      return await this.executor.queryOne((scope) =>
        expiryOfStatement(scope, accountId),
      );
    } catch (failure) {
      throw storeFailureFrom(failure);
    }
  }
}

function storeFailureFrom(failure: unknown): PremiumPassStoreError {
  return new PremiumPassStoreError("read a premium pass", {
    cause: failureFactsOf(failure).cause,
  });
}

/** No row is no pass; one row is a pass whose instant is a valid date; anything else is no answer. */
function readingFrom(rows: readonly Row[]): PremiumPassReading {
  if (rows.length === 0) return NO_PREMIUM_PASS;
  const stored = rows.length === 1 ? rows[0]?.["expires_at"] : undefined;
  const expiresAt = instantOf(stored);
  if (expiresAt === undefined) {
    throw new PremiumPassStoreError("read a premium pass");
  }
  return { kind: "expires", expiresAt };
}

/** The driver hands a `timestamptz` back as a `Date`, or as text for a connection that does not parse it. */
function instantOf(stored: unknown): Date | undefined {
  if (!(stored instanceof Date) && typeof stored !== "string") return undefined;
  const instant = new Date(stored);
  return Number.isNaN(instant.getTime()) ? undefined : instant;
}
