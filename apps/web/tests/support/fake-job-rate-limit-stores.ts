import type { OrganizationId } from "@lemnaria/persistence";

import { getRateLimitStore } from "@/lib/server/rate-limit/rate-limit-store-instance";

/**
 * The persistence package with the job executor and the rate-limit store replaced by the test world's fakes, so a route
 * that builds its store over `openJobScopedExecutor` prunes the same tables the test plants into through
 * `getRateLimitStore`. It imports no persistence code at runtime: the mock of that package loads this module, so doing
 * so would wait on itself. The executor is only a carrier of its organization; the echo is the persistence package's own
 * test, and the wire tests of the jobs run the real one.
 */
export function withFakeJobRateLimitStores<Package extends object>(
  original: Package,
): Package {
  // A constructor that answers the world's fake store, so `new NeonRateLimitStore(executor)` yields the planted one.
  function FakeJobRateLimitStore(executor: {
    readonly organizationId: OrganizationId;
  }) {
    return getRateLimitStore(executor.organizationId);
  }
  return {
    ...original,
    openJobScopedExecutor: (organizationId: OrganizationId) => ({
      organizationId,
    }),
    NeonRateLimitStore: FakeJobRateLimitStore,
  };
}
