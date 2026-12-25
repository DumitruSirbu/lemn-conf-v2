import {
  requireAllowanceDay,
  requireDayRequest,
  requireSpendRequest,
} from "./daily-allowance-store.js";
import type {
  AllowanceDay,
  AllowanceSpend,
  AllowanceSpendRequest,
  DailyAllowanceStore,
} from "./daily-allowance-store.js";
import type { OrganizationId } from "./organization-directory.js";

interface UsageRow {
  readonly organizationId: OrganizationId;
  readonly day: string;
  readonly used: number;
}

/**
 * `daily_allowance_usage`: one row per organization, account and day, as the table's primary key has it. Stores over
 * one instance share one database.
 */
export class FakeDailyAllowanceTables {
  readonly rowsByKey = new Map<string, UsageRow>();
}

/**
 * In-memory `DailyAllowanceStore` for tests that need the port's contract without a database, for one organization.
 * It judges as the statement does: a spend lands only while the day's count is below the figure, so a figure of 0
 * refuses the day's first spend too, and a refusal writes nothing.
 */
export class FakeDailyAllowanceStore implements DailyAllowanceStore {
  readonly organizationId: OrganizationId;
  private readonly tables: FakeDailyAllowanceTables;

  /** Pass another store's `tables` to be a second organization of the same database. */
  constructor(
    organizationId: OrganizationId,
    tables: FakeDailyAllowanceTables = new FakeDailyAllowanceTables(),
  ) {
    this.organizationId = organizationId;
    this.tables = tables;
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- a rejected promise for a refusal, as the Neon store gives.
  async spendOne(request: AllowanceSpendRequest): Promise<AllowanceSpend> {
    requireSpendRequest(request);
    const key = this.keyOf(request);
    const used = this.tables.rowsByKey.get(key)?.used ?? 0;
    if (used >= request.figure) return { kind: "refused" };
    const usedToday = used + 1;
    this.tables.rowsByKey.set(key, {
      organizationId: this.organizationId,
      day: request.day,
      used: usedToday,
    });
    return { kind: "spent", usedToday };
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see spendOne.
  async usedOn(request: AllowanceDay): Promise<number> {
    requireDayRequest(request);
    return this.tables.rowsByKey.get(this.keyOf(request))?.used ?? 0;
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see spendOne.
  async pruneDaysBefore(firstKeptDay: string): Promise<number> {
    requireAllowanceDay(firstKeptDay, "prune ended days");
    const ended = [...this.tables.rowsByKey].filter(
      ([, row]) =>
        row.organizationId === this.organizationId && row.day < firstKeptDay,
    );
    for (const [key] of ended) this.tables.rowsByKey.delete(key);
    return ended.length;
  }

  private keyOf({ accountId, day }: AllowanceDay): string {
    return JSON.stringify([this.organizationId, accountId, day]);
  }
}
