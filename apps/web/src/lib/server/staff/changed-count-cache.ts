import "server-only";

import type { OrganizationId, StaffKitchenReader } from "@lemnaria/persistence";

import { CHANGED_COUNT_POLL_INTERVAL_SECONDS } from "@/staff/changed-count-poll-interval";

// The count ranks every submission of one organization, so one read serves every poll of that organization for one
// interval. The bound is per server instance and the count can trail a seen mark by up to the interval (ADR 0178 A-12).

const INTERVAL_MS = CHANGED_COUNT_POLL_INTERVAL_SECONDS * 1000;

interface SharedCount {
  readonly startedAtMs: number;
  readonly count: Promise<number>;
  readonly reader: StaffKitchenReader;
}

/** What one poll is asked of: whose count, and the reader of that organization that reads it. */
export interface ChangedCountSource {
  readonly organization: OrganizationId;
  readonly reader: StaffKitchenReader;
}

/**
 * Keyed by the organization, so one organization's count never answers another's. The `held.reader === reader` match
 * exists only for test worlds that build their own reader per organization, so a fresh world never answers from the
 * last one's count. In production it is a no-op: the getter memoises one reader per organization, so the match always
 * holds.
 */
const sharedCounts = new Map<OrganizationId, SharedCount>();

/** The organization's changed count, read at most once per poll interval. A failed read is never kept. */
export function readSharedChangedCount(
  { organization, reader }: ChangedCountSource,
  nowMs: number,
): Promise<number> {
  const held = sharedCounts.get(organization);
  if (held !== undefined && held.reader === reader && isFresh(held, nowMs)) {
    return held.count;
  }
  const count = reader.countChanged();
  const shared: SharedCount = { startedAtMs: nowMs, count, reader };
  sharedCounts.set(organization, shared);
  count.catch(() => {
    if (sharedCounts.get(organization) === shared) {
      sharedCounts.delete(organization);
    }
  });
  return count;
}

/** A clock that stepped back makes the held count stale, not fresh for longer. */
function isFresh({ startedAtMs }: SharedCount, nowMs: number): boolean {
  const ageMs = nowMs - startedAtMs;
  return ageMs >= 0 && ageMs < INTERVAL_MS;
}
