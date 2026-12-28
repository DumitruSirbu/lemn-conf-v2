import { FakeDailyAllowanceStore } from "@lemnaria/persistence";
import type {
  FakeDailyAllowanceTables,
  OrganizationId,
} from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { vi } from "vitest";

/** What the daily-allowance prune route's suites share: the request, the planted rows and the console spies. */
export const PRUNE_DAILY_ALLOWANCE_URL =
  "https://example.test/api/cron/prune-daily-allowance";

const PLANTED_FIGURE = 5;

export function authorizedRequestWith(
  secret: string,
  url = PRUNE_DAILY_ALLOWANCE_URL,
  headers: Record<string, string> = {},
): NextRequest {
  return new NextRequest(url, {
    headers: { authorization: `Bearer ${secret}`, ...headers },
  });
}

/** One spend of `accountId` on each of `days`, in `organization`'s own rows. */
export async function plantUsage(
  tables: FakeDailyAllowanceTables,
  organization: OrganizationId,
  days: readonly string[],
  accountId: string,
): Promise<void> {
  const store = new FakeDailyAllowanceStore(organization, tables);
  for (const day of days) {
    await store.spendOne({ accountId, day, figure: PLANTED_FIGURE });
  }
}

export function usageRowCountOf(
  tables: FakeDailyAllowanceTables,
  organization: OrganizationId,
): number {
  return [...tables.rowsByKey.values()].filter(
    ({ organizationId }) => organizationId === organization,
  ).length;
}

export function spiesOnTheConsole() {
  return {
    info: vi.spyOn(console, "info").mockImplementation(() => undefined),
    error: vi.spyOn(console, "error").mockImplementation(() => undefined),
    warn: vi.spyOn(console, "warn").mockImplementation(() => undefined),
    log: vi.spyOn(console, "log").mockImplementation(() => undefined),
  };
}
